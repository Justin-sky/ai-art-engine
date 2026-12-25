import axios from 'axios'
import type {
  DecisionRequestInput,
  DecisionResponse,
  GenerateImageInput,
  GenerateImageResult,
  GenerateModel3dInput,
  GenerateModel3dJob,
  GenerateMusicInput,
  GenerateMusicResult,
  GenerateSpeechInput,
  GenerateSpeechResult,
  GenerateTextInput,
  GenerateTextResult,
  GenerateVideoInput,
  GenerateVideoJob,
  ModelProviderInstance,
  OpenRouterImageModel,
  OpenRouterTextModel,
  OpenRouterVideoModel
} from '@shared/modelProvider'
import {
  isTextCatalogModel,
  resolveOpenRouterDecisionsUrl,
  toOpenRouterInputReferenceBody
} from '@shared/modelProvider'
import { rewriteAtMentionsForImagePrompt } from '@shared/modelProviders/imagePromptMentions'
import {
  parseVolcengineArkImageLayers,
  type VolcengineArkImageRow
} from '@shared/modelProviders/volcengineArk/layerDecomposition'
import { supportsNativeTransparentImageModel } from '@shared/graph/userPromptSchemes'
import { isOpenRouterMusicModel } from '@shared/modelProviders/openrouter/audioModality'
import type { ModelProviderAdapter, VideoPollResult } from '../types'
import { PROVIDER_ERRORS } from '../catalog'
import { readContextWindow } from '@shared/contextMetadata'
import { fail } from '@shared/errors/appError'
import {
  createProviderHttpClient,
  formatAuthError,
  isAuthFailure,
  LONG_GENERATE_TIMEOUT_MS,
  readHttpError,
  trimBaseUrl
} from '../http'
import {
  generateOpenAiCompatibleMusic,
  generateOpenAiCompatibleSpeech,
  generateOpenAiCompatibleText
} from '../openaiCompat'
import { normalizeDecisionResponse } from '../decisions'

/** OpenRouter 目录接口偶发返回裸数组或 { data / models }，统一拆成行列表 */
function asCatalogRows<T extends { id?: string }>(body: unknown): T[] {
  if (Array.isArray(body)) return body as T[]
  if (!body || typeof body !== 'object') return []
  const record = body as Record<string, unknown>
  if (Array.isArray(record.data)) return record.data as T[]
  if (Array.isArray(record.models)) return record.models as T[]
  return []
}

export const openRouterAdapter: ModelProviderAdapter = {
  kind: 'openrouter',

  async assertAuth(provider) {
    if (!provider.apiKey.trim()) throw fail(PROVIDER_ERRORS.missingApiKey)
    const client = createProviderHttpClient(provider)
    try {
      await client.get('/key', { timeout: 20_000 })
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined
      const raw = await readHttpError(err)

      if (status === 404) {
        try {
          await client.get('/models', { timeout: 20_000, params: { limit: 1 } })
          return
        } catch (probeErr) {
          const probeStatus = axios.isAxiosError(probeErr) ? probeErr.response?.status : undefined
          const probeRaw = await readHttpError(probeErr)
          if (isAuthFailure(probeStatus, probeRaw)) {
            throw fail(PROVIDER_ERRORS.invalidApiKeyListModels, {
              detail: formatAuthError(probeRaw, provider)
            })
          }
          throw fail(PROVIDER_ERRORS.connectionTestFailed, {
            detail: formatAuthError(probeRaw, provider)
          })
        }
      }

      if (isAuthFailure(status, raw)) {
        throw fail(PROVIDER_ERRORS.invalidApiKeyListModels, {
          detail: formatAuthError(raw, provider)
        })
      }
      throw fail(PROVIDER_ERRORS.connectionTestFailed, { detail: formatAuthError(raw, provider) })
    }
  },

  async fetchCatalog(provider, modality) {
    const client = createProviderHttpClient(provider)
    try {
      if (modality === 'image') {
        const { data } = await client.get('/images/models')
        return asCatalogRows<OpenRouterImageModel>(data).map((m) => ({
          id: m.id,
          name: m.name || m.id,
          description: m.description,
          modality: 'image' as const,
          capabilities: {
            supported_parameters: m.supported_parameters,
            architecture: m.architecture,
            supports_streaming: m.supports_streaming
          }
        }))
      }

      if (modality === 'video') {
        const { data } = await client.get('/videos/models')
        return asCatalogRows<OpenRouterVideoModel>(data).map((m) => ({
          id: m.id,
          name: m.name || m.id,
          description: m.description,
          modality: 'video' as const,
          capabilities: {
            supported_resolutions: m.supported_resolutions,
            supported_aspect_ratios: m.supported_aspect_ratios,
            supported_sizes: m.supported_sizes,
            supported_durations: m.supported_durations,
            supported_frame_images: m.supported_frame_images,
            generate_audio: m.generate_audio,
            seed: m.seed,
            allowed_passthrough_parameters: m.allowed_passthrough_parameters
          }
        }))
      }

      if (modality === 'audio') {
        const { data } = await client.get('/models', {
          params: { output_modalities: 'speech' }
        })
        return asCatalogRows<OpenRouterTextModel>(data).map((m) => ({
          id: m.id,
          name: m.name || m.id,
          description: m.description,
          modality: 'audio' as const,
          capabilities: {
            architecture: m.architecture,
            pricing: m.pricing,
            supported_voices: m.supported_voices,
            supported_parameters: m.supported_parameters
          }
        }))
      }

      /**
       * 音乐生成：OpenRouter 没有 `/v1/music`，音乐模型挂在
       * `output_modalities=audio`（**不是** `speech`）下 —— Google Lyria 3。
       * 该组还混着对话式音频模型（openai/gpt-audio），所以按 supported_parameters
       * 过滤（详见 shared/modelProviders/openrouter/audioModality.ts）。
       * 它们走的端点是 `POST /audio/speech`，与 TTS 相同。
       */
      if (modality === 'music') {
        const { data } = await client.get('/models', {
          params: { output_modalities: 'audio' }
        })
        return asCatalogRows<OpenRouterTextModel>(data)
          .filter((m) => isOpenRouterMusicModel(m))
          .map((m) => ({
            id: m.id,
            name: m.name || m.id,
            description: m.description,
            modality: 'music' as const,
            capabilities: {
              architecture: m.architecture,
              pricing: m.pricing,
              supported_parameters: m.supported_parameters
            }
          }))
      }

      if (modality === 'decisions') {
        // Decisions 模型（TypeSafe Jev / Liquid D1 等）：输出模态标为 decisions，
        // 与 output_modalities=text 的常规对话模型互不重叠。
        const { data } = await client.get('/models', {
          params: { output_modalities: 'decisions' }
        })
        return asCatalogRows<OpenRouterTextModel>(data).map((m) => ({
          id: m.id,
          name: m.name || m.id,
          description: m.description,
          modality: 'decisions' as const,
          capabilities: {
            architecture: m.architecture,
            context_length: m.context_length,
            pricing: m.pricing,
            supported_parameters: m.supported_parameters
          }
        }))
      }

      if (modality !== 'text') return []

      const { data } = await client.get('/models', {
        params: { output_modalities: 'text' }
      })
      const rows = asCatalogRows<OpenRouterTextModel>(data)
      return rows.filter(isTextCatalogModel).map((m) => ({
        id: m.id,
        name: m.name || m.id,
        description: m.description,
        modality: 'text' as const,
        capabilities: {
          architecture: m.architecture,
          context_length: readContextWindow(m),
          pricing: m.pricing,
          reasoning: m.reasoning,
          supported_parameters: m.supported_parameters
        }
      }))
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'listModels',
        detail: await readHttpError(err)
      })
    }
  },

  generateText(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateTextInput
  ): Promise<GenerateTextResult> {
    return generateOpenAiCompatibleText(provider, modelId, input)
  },

  async generateImage(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateImageInput
  ): Promise<GenerateImageResult> {
    const client = createProviderHttpClient(provider, LONG_GENERATE_TIMEOUT_MS)
    const rewrittenPrompt = rewriteAtMentionsForImagePrompt(input.prompt)
    const body: Record<string, unknown> = {
      model: modelId,
      // 多参考图（input_references）需用「图n」对齐；应用内统一 @n，此处转换。
      // OpenRouter `/images` 要求 prompt 非空（minLength: 1）。
      prompt:
        rewrittenPrompt.trim() ||
        (input.layerDecomposition
          ? 'Decompose this image into a clean base background and standalone transparent layers.'
          : rewrittenPrompt)
    }
    if (input.aspectRatio && !input.layerDecomposition) body.aspect_ratio = input.aspectRatio
    if (input.resolution) {
      const cleanRes = input.resolution.trim()
      if (!input.layerDecomposition || cleanRes.toLowerCase() !== 'auto') {
        body.resolution = cleanRes
      }
    }
    if (input.quality?.trim()) body.quality = input.quality.trim()
    if (!input.layerDecomposition && input.n && input.n >= 1) body.n = Math.floor(input.n)
    if (input.seed != null) body.seed = input.seed
    if (input.layerDecomposition) {
      // OpenRouter `/images` 要求将 Seedream 的 `layer_decomposition` 及必填的
      // `layer_decomposition_options.max_images`（范围 2~16）放在 `provider.options.seed` 下透传；
      // 写在顶层会被网关静默丢弃并退化为单张重绘。
      const maxImages =
        input.layerDecompositionMaxImages && input.layerDecompositionMaxImages >= 2
          ? Math.max(2, Math.min(16, Math.round(input.layerDecompositionMaxImages)))
          : 16
      body.provider = {
        only: ['seed'],
        options: {
          seed: {
            layer_decomposition: true,
            layer_decomposition_options: {
              max_images: maxImages
            }
          }
        }
      }
    }
    if (input.transparentBackground && supportsNativeTransparentImageModel(modelId)) {
      body.background = 'transparent'
    }
    const outputFormat =
      input.outputFormat?.trim().toLowerCase() ||
      (/gpt-image-2\.6/i.test(modelId) &&
      /动图|动态|gif|animated|animation|loop/i.test(input.prompt) // cjk-ok
        ? 'gif'
        : undefined)
    if (outputFormat) {
      body.output_format = outputFormat
      if (outputFormat === 'svg') {
        body.svg = { model: 'gpt-6.1-sol' }
      }
    }
    if (input.inputReferences?.length) {
      body.input_references = input.inputReferences.map((url) => ({
        type: 'image_url',
        image_url: { url }
      }))
    }

    try {
      const { data } = await client.post<{
        data?: Array<VolcengineArkImageRow & { image_url?: { url?: string } }>
        images?: Array<VolcengineArkImageRow & { image_url?: { url?: string } }>
        model?: string
      }>('/images', body)

      const rows = data.data ?? data.images ?? []
      if (input.layerDecomposition) {
        const normalizedRows: VolcengineArkImageRow[] = rows.map((row) => ({
          ...row,
          url: row.url || row.image_url?.url
        }))
        const parsed = parseVolcengineArkImageLayers(normalizedRows)
        if (!parsed.images.length) throw fail(PROVIDER_ERRORS.noImageResult)
        return {
          images: parsed.images,
          layers: parsed.layers,
          model: data.model ?? modelId
        }
      }
      const images = rows
        .map((row) => {
          if (row.b64_json) return `data:image/png;base64,${row.b64_json}`
          if (row.url) return row.url
          if (row.image_url?.url) return row.image_url.url
          return ''
        })
        .filter(Boolean)

      if (!images.length) throw fail(PROVIDER_ERRORS.noImageResult)
      return { images, model: data.model ?? modelId }
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'imageGenerate',
        detail: await readHttpError(err)
      })
    }
  },

  async submitVideo(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateVideoInput
  ): Promise<GenerateVideoJob> {
    const client = createProviderHttpClient(provider)
    const body: Record<string, unknown> = {
      model: modelId,
      prompt: input.prompt
    }
    if (input.duration != null) body.duration = Math.round(input.duration)
    if (input.resolution) body.resolution = input.resolution
    if (input.aspectRatio) body.aspect_ratio = input.aspectRatio
    if (input.size) body.size = input.size
    if (input.generateAudio != null) body.generate_audio = input.generateAudio
    if (input.seed != null) body.seed = input.seed

    const frameImages: Array<Record<string, unknown>> = []
    if (input.firstFrameImageUrl) {
      frameImages.push({
        type: 'image_url',
        image_url: { url: input.firstFrameImageUrl },
        frame_type: 'first_frame'
      })
    }
    if (input.lastFrameImageUrl) {
      frameImages.push({
        type: 'image_url',
        image_url: { url: input.lastFrameImageUrl },
        frame_type: 'last_frame'
      })
    }
    if (frameImages.length) body.frame_images = frameImages

    if (input.inputReferences?.length) {
      body.input_references = input.inputReferences.map((ref) =>
        toOpenRouterInputReferenceBody(ref)
      )
    }

    try {
      const { data } = await client.post<{
        id: string
        polling_url?: string
        status?: string
      }>('/videos', body, { validateStatus: (s) => s === 200 || s === 202 })

      if (!data?.id) throw fail(PROVIDER_ERRORS.noVideoTaskId)
      // 不落盘 vendor 的 polling_url：
      // - 相对路径常为 `/api/v1/videos/{id}`，拼到 baseUrl（已含 /api/v1）会双前缀 404
      // - 绝对 URL 指向 openrouter.ai，会绕过用户配置的代理 Base URL
      const pollingUrl = `${trimBaseUrl(provider.baseUrl)}/videos/${encodeURIComponent(data.id)}`
      return {
        jobId: data.id,
        pollingUrl,
        status: data.status ?? 'pending',
        model: modelId
      }
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'videoSubmit',
        detail: await readHttpError(err)
      })
    }
  },

  async pollVideo(
    provider: ModelProviderInstance,
    job: { jobId: string; pollingUrl: string }
  ): Promise<VideoPollResult> {
    const client = createProviderHttpClient(provider)
    const jobPath = `/videos/${encodeURIComponent(job.jobId)}`
    try {
      // 始终经配置的 baseUrl 查询，忽略可能绕过代理 / 双前缀的 pollingUrl
      const { data } = await client.get<{
        status?: string
        error?: string | { message?: string }
        unsigned_urls?: string[]
      }>(jobPath)

      const raw = String(data.status ?? 'pending').toLowerCase()
      let status: VideoPollResult['status'] = 'pending'
      if (raw === 'in_progress' || raw === 'processing' || raw === 'running') {
        status = 'in_progress'
      } else if (raw === 'completed' || raw === 'succeeded' || raw === 'success') {
        status = 'completed'
      } else if (
        raw === 'failed' ||
        raw === 'cancelled' ||
        raw === 'canceled' ||
        raw === 'expired'
      ) {
        status = 'failed'
      }

      const error =
        typeof data.error === 'string'
          ? data.error
          : data.error && typeof data.error === 'object'
            ? data.error.message
            : undefined

      let progress = 15
      if (status === 'in_progress') progress = 55
      if (status === 'completed' || status === 'failed') progress = 100

      // 优先相对 content（带鉴权走 baseUrl）。unsigned_urls 若是第三方 CDN 可作备选。
      let downloadUrl: string | undefined
      if (status === 'completed') {
        const unsigned = data.unsigned_urls?.[0]?.trim()
        const looksOpenRouterContent =
          !unsigned ||
          /openrouter\.ai\/api\/v1\/videos\//i.test(unsigned) ||
          /\/videos\/[^/]+\/content/i.test(unsigned)
        downloadUrl = looksOpenRouterContent ? `${jobPath}/content` : unsigned
      }

      return {
        status,
        progress,
        error,
        downloadUrl
      }
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'videoPolling',
        detail: await readHttpError(err)
      })
    }
  },

  generateSpeech(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateSpeechInput
  ): Promise<GenerateSpeechResult> {
    return generateOpenAiCompatibleSpeech(provider, modelId, input)
  },

  /**
   * 音乐生成：OpenRouter 把音乐模型（Google Lyria 3）挂在 `output_modalities=audio`
   * 下，但**端点与 TTS 相同** —— `POST /audio/speech`（实测 `/audio/generations`
   * 与 `/music` 都是 404）。所以这里复用同一套 OpenAI 兼容语音请求。
   *
   * **不发 voice**：Lyria 的 `supported_voices` 是 null，它不吃音色；
   * 而 `audio` 与 `speech` 两个目录同属音频域，facade 的默认音色兜底可能
   * 从目录里挑到微软 TTS 的音色名塞进来 —— 对音乐模型就是坏请求。
   */
  generateMusic(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateMusicInput
  ): Promise<GenerateMusicResult> {
    return generateOpenAiCompatibleMusic(provider, modelId, input)
  },

  /**
   * Decisions API（`POST https://openrouter.ai/api/alpha/decisions`）。
   * 不走 /chat/completions：决策模型返回 typed answer，没有文本可解析。
   * 端点不在 /v1 下，因此这里用绝对 URL（见 resolveOpenRouterDecisionsUrl）。
   */
  async generateDecisions(
    provider: ModelProviderInstance,
    modelId: string,
    input: DecisionRequestInput
  ): Promise<DecisionResponse> {
    const client = createProviderHttpClient(provider)
    const body: Record<string, unknown> = {
      model: modelId,
      state: input.state,
      questions: input.questions
    }
    if (input.sessionId) body.session_id = input.sessionId
    if (input.user) body.user = input.user

    try {
      const { data } = await client.post<unknown>(
        resolveOpenRouterDecisionsUrl(provider.baseUrl),
        body
      )
      return normalizeDecisionResponse(data, modelId)
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'decisionsGenerate',
        detail: await readHttpError(err)
      })
    }
  },

  submitModel3d(
    _provider: ModelProviderInstance,
    _modelId: string,
    _input: GenerateModel3dInput
  ): Promise<GenerateModel3dJob> {
    throw fail(PROVIDER_ERRORS.unsupported3d)
  },

  pollModel3d(
    _provider: ModelProviderInstance,
    _job: { jobId: string; pollingUrl: string }
  ): Promise<VideoPollResult> {
    throw fail(PROVIDER_ERRORS.unsupported3d)
  }
}
