import axios from 'axios'
import type {
  GenerateImageInput,
  GenerateImageResult,
  GenerateModel3dInput,
  GenerateModel3dJob,
  GenerateSpeechInput,
  GenerateSpeechResult,
  GenerateTextInput,
  GenerateTextResult,
  GenerateVideoInput,
  GenerateVideoJob,
  ModelProviderInstance
} from '@shared/modelProvider'
import {
  classifyVolcengineArkModelModality,
  normalizeVideoInputReference
} from '@shared/modelProvider'
import {
  isOpaqueVolcengineArkEndpointId,
  resolveVolcengineArkModelCapabilities,
  resolveVolcengineArkCapabilityProfileId
} from '@shared/modelProviders/volcengineArk/modelCapabilities'
import {
  SEEDREAM_MIN_PIXELS,
  assertSeedreamResolutionSupported,
  resolveSeedreamImageSize
} from '@shared/modelProviders/volcengineArk/imageSize'
import { rewriteAtMentionsForVolcengineArkImagePrompt } from '@shared/modelProviders/volcengineArk/imagePromptMentions'
import { parseVolcengineArkImageLayers } from '@shared/modelProviders/volcengineArk/layerDecomposition'
import { isNativeLayerDecompositionModel } from '@shared/graph/imageLayerSplit'
import { rewriteAtMentionsForVolcengineArkVideoPrompt } from '@shared/modelProviders/volcengineArk/videoPromptMentions'
import { fail, defErr } from '@shared/errors/appError'
import { PROVIDER_ERRORS } from '../catalog'
import { withTextContext } from '../textCatalog'
import type { ModelProviderAdapter, VideoPollResult } from '../types'
import {
  createProviderHttpClient,
  formatAuthError,
  isAuthFailure,
  LONG_GENERATE_TIMEOUT_MS,
  readHttpError,
  trimBaseUrl
} from '../http'

/** 本地双语文案：拉取方舟模型列表失败（上游响应原文作为 detail 原样嵌入） */
const E_ARK_LIST_MODELS_FAILED = defErr<{ detail: string }>(
  'provider.volcengine.listModelsFailed',
  ({ detail }) => `拉取火山方舟模型列表失败: ${detail}`,
  ({ detail }) => `Failed to fetch Volcengine Ark model list: ${detail}`
)
import { generateOpenAiCompatibleText } from '../openaiCompat'
import { generateVolcengineOpenspeechSpeech } from './openspeech'

/** 组装方舟视频 content：图片/视频/音频项必须带 role */
export function buildVolcengineArkVideoContent(
  input: GenerateVideoInput
): Array<Record<string, unknown>> {
  const hasFirstFrame = Boolean(input.firstFrameImageUrl?.trim())
  const hasLastFrame = Boolean(input.lastFrameImageUrl?.trim())
  const mentionRefs: Array<{ kind: 'image_url' | 'video_url' | 'audio_url'; url: string }> = []
  const content: Array<Record<string, unknown>> = []

  if (hasFirstFrame) {
    content.push({
      type: 'image_url',
      image_url: { url: input.firstFrameImageUrl!.trim() },
      role: 'first_frame'
    })
  }
  if (hasLastFrame) {
    content.push({
      type: 'image_url',
      image_url: { url: input.lastFrameImageUrl!.trim() },
      role: 'last_frame'
    })
  }
  for (const ref of input.inputReferences ?? []) {
    const normalized = normalizeVideoInputReference(ref)
    const url = normalized.url.trim()
    if (!url) continue
    // 方舟：last_frame 不可与 reference_image / draft_task 混用
    if (normalized.kind === 'image_url') {
      if (hasLastFrame) continue
      mentionRefs.push({ kind: 'image_url', url })
      content.push({
        type: 'image_url',
        image_url: { url },
        role: 'reference_image'
      })
    } else if (normalized.kind === 'video_url') {
      mentionRefs.push({ kind: 'video_url', url })
      content.push({
        type: 'video_url',
        video_url: { url },
        role: 'reference_video'
      })
    } else if (normalized.kind === 'audio_url') {
      mentionRefs.push({ kind: 'audio_url', url })
      content.push({
        type: 'audio_url',
        audio_url: { url },
        role: 'reference_audio'
      })
    }
  }

  content.unshift({
    type: 'text',
    text: rewriteAtMentionsForVolcengineArkVideoPrompt(input.prompt, {
      inputReferences: mentionRefs,
      hasFirstFrame,
      hasLastFrame
    })
  })
  return content
}

export const volcengineArkAdapter: ModelProviderAdapter = {
  kind: 'volcengine-ark',

  async assertAuth(provider) {
    if (!provider.apiKey.trim()) throw fail(PROVIDER_ERRORS.missingApiKey)
    const client = createProviderHttpClient(provider)
    try {
      await client.get('/models', { timeout: 20_000 })
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined
      const raw = await readHttpError(err)
      if (isAuthFailure(status, raw)) {
        throw fail(PROVIDER_ERRORS.invalidApiKeyListModels, {
          detail: formatAuthError(raw, provider)
        })
      }
      throw fail(PROVIDER_ERRORS.connectionTestFailed, { detail: formatAuthError(raw, provider) })
    }
  },

  async fetchCatalog(provider, modality) {
    // 声音：不拉取模型，仅设置页手填已购 speaker_id
    if (modality === 'audio') {
      return []
    }

    const client = createProviderHttpClient(provider)
    try {
      const { data } = await client.get<{
        data?: Array<{ id?: string; name?: string; object?: string; owned_by?: string }>
      }>('/models')
      const rows = data.data ?? []
      return rows
        .filter((m) => m.id)
        .map((m) => {
          const id = String(m.id)
          const name = (m.name && String(m.name)) || id
          let modelModality = classifyVolcengineArkModelModality({ id, name })
          // ep-* 接入点无法从名称判断模态：归入当前正在拉取的图片/视频页签
          if (
            modelModality === 'text' &&
            isOpaqueVolcengineArkEndpointId(id) &&
            (modality === 'image' || modality === 'video')
          ) {
            modelModality = modality
          }
          const capabilities =
            resolveVolcengineArkModelCapabilities(id, name, modality) ?? undefined
          return withTextContext(
            {
              id,
              name,
              description: m.owned_by ? `owned_by: ${m.owned_by}` : undefined,
              modality: modelModality,
              ...(capabilities ? { capabilities } : {})
            },
            m
          )
        })
        .filter((m) => m.modality === modality)
    } catch (err) {
      throw fail(E_ARK_LIST_MODELS_FAILED, { detail: await readHttpError(err) })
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
    const prompt = rewriteAtMentionsForVolcengineArkImagePrompt(input.prompt)
    const body: Record<string, unknown> = {
      model: modelId,
      response_format: 'url',
      watermark: false
    }
    if (prompt.trim() || !input.layerDecomposition) body.prompt = prompt
    // 显式分辨率档位校验：模型不认识的档位（如 512 / low）直接报错并列出可选值，
    // 避免静默按 2K 出图造成「要求最低分辨率却得到 2048×2048」的误导。
    const profileId = resolveVolcengineArkCapabilityProfileId(modelId)
    const caps = resolveVolcengineArkModelCapabilities(modelId)
    const allowedResolutions = (
      caps as { supported_parameters?: { resolution?: { values?: string[] } } } | null
    )?.supported_parameters?.resolution?.values
    // Seedream Pro（5.0 / 5.5+）或未显式命中旧代的 ep-* 接入点原生支持 layer_decomposition
    const useNativeLayerDecomposition =
      Boolean(input.layerDecomposition) &&
      (profileId === 'seedream-5' ||
        isNativeLayerDecompositionModel(modelId) ||
        profileId === null ||
        isOpaqueVolcengineArkEndpointId(modelId))
    if (useNativeLayerDecomposition) {
      body.layer_decomposition = true
      if (input.layerDecompositionMaxImages && input.layerDecompositionMaxImages >= 2) {
        const cap = /seedream[-_.\s]*v?5[-_.\s]*0/i.test(modelId) ? 16 : 100
        body.layer_decomposition_options = {
          max_images: Math.max(2, Math.min(cap, Math.round(input.layerDecompositionMaxImages)))
        }
      }
      const size = input.resolution?.trim()
      if (size) body.size = size
    } else {
      const normalizedRes =
        input.layerDecomposition &&
        (input.resolution?.trim().toUpperCase() === '1.5K' ||
          input.resolution?.trim().toLowerCase() === 'auto')
          ? '2K'
          : input.resolution
      assertSeedreamResolutionSupported(modelId, normalizedRes, allowedResolutions)
      if (input.n && input.n >= 1) body.n = Math.floor(input.n)
      // Seedream size 只接受分辨率关键字或像素宽高；把 resolution + aspectRatio
      // 合并成像素值，避免传 16:9 被接口忽略、或传 2K 时模型自行决定比例。
      // 4.5 / 5 等模型要求总像素 ≥ 3686400：不足时按比例放大，避免接口直接拒绝。
      const minPixels = profileId === 'seedream-3' ? undefined : SEEDREAM_MIN_PIXELS
      const size = resolveSeedreamImageSize(normalizedRes, input.aspectRatio, minPixels)
      if (size) body.size = size
    }
    if (input.seed != null) body.seed = input.seed
    if (input.inputReferences?.length) {
      const refs = input.inputReferences.map((url) => url.trim()).filter(Boolean)
      body.image = refs.length === 1 ? refs[0] : refs
    }

    try {
      const { data } = await client.post<{
        data?: Array<{
          b64_json?: string
          url?: string
          size?: string
          output_format?: string
          z_index?: number
          bounding_box?: { absolute?: number[]; normalized?: number[] }
          name?: string
          description?: string
        }>
        model?: string
      }>('/images/generations', body)

      const parsed = parseVolcengineArkImageLayers(data.data)
      if (!parsed.images.length) throw fail(PROVIDER_ERRORS.noImageResult)
      return {
        images: parsed.images,
        model: data.model ?? modelId,
        ...(useNativeLayerDecomposition && parsed.layers.length > 1
          ? { layers: parsed.layers }
          : {})
      }
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'imageGenerate',
        detail: formatAuthError(await readHttpError(err), provider)
      })
    }
  },

  async submitVideo(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateVideoInput
  ): Promise<GenerateVideoJob> {
    const client = createProviderHttpClient(provider)
    const content = buildVolcengineArkVideoContent(input)

    const body: Record<string, unknown> = {
      model: modelId,
      content,
      watermark: false
    }
    if (input.duration != null) body.duration = Math.round(input.duration)
    if (input.resolution) body.resolution = input.resolution
    if (input.aspectRatio) body.ratio = input.aspectRatio
    if (input.generateAudio != null) body.generate_audio = input.generateAudio
    if (input.seed != null) body.seed = input.seed

    try {
      const { data } = await client.post<{ id?: string; status?: string }>(
        '/contents/generations/tasks',
        body
      )
      if (!data?.id) throw fail(PROVIDER_ERRORS.noVideoTaskId)
      return {
        jobId: data.id,
        pollingUrl: `${trimBaseUrl(provider.baseUrl)}/contents/generations/tasks/${data.id}`,
        status: data.status ?? 'queued',
        model: modelId
      }
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'videoSubmit',
        detail: formatAuthError(await readHttpError(err), provider)
      })
    }
  },

  async pollVideo(
    provider: ModelProviderInstance,
    job: { jobId: string; pollingUrl: string }
  ): Promise<VideoPollResult> {
    const client = createProviderHttpClient(provider)
    try {
      const path = job.pollingUrl.startsWith('http')
        ? job.pollingUrl
        : `/contents/generations/tasks/${job.jobId}`
      const { data } = await client.get<{
        status?: string
        error?: string | { message?: string; code?: string }
        content?: { video_url?: string } | Array<{ type?: string; video_url?: string }>
      }>(path)

      const raw = (data.status ?? 'queued').toLowerCase()
      let status: VideoPollResult['status'] = 'pending'
      if (raw === 'running' || raw === 'processing' || raw === 'in_progress') status = 'in_progress'
      else if (raw === 'succeeded' || raw === 'success' || raw === 'completed') status = 'completed'
      else if (raw === 'failed' || raw === 'expired' || raw === 'cancelled' || raw === 'canceled') {
        status = 'failed'
      } else if (raw === 'queued' || raw === 'pending') status = 'pending'

      const error =
        typeof data.error === 'string'
          ? data.error
          : data.error && typeof data.error === 'object'
            ? data.error.message
            : undefined

      let downloadUrl: string | undefined
      if (data.content && !Array.isArray(data.content)) {
        downloadUrl = data.content.video_url
      } else if (Array.isArray(data.content)) {
        downloadUrl = data.content.find((item) => item.video_url)?.video_url
      }

      let progress = 15
      if (status === 'in_progress') progress = 55
      if (status === 'completed' || status === 'failed') progress = 100

      return { status, progress, error, downloadUrl }
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'videoPolling',
        detail: formatAuthError(await readHttpError(err), provider)
      })
    }
  },

  /**
   * 豆包 openspeech 声音设计（voice_design）；speaker_id 为设置中手填的已购声音。
   */
  generateSpeech(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateSpeechInput
  ): Promise<GenerateSpeechResult> {
    return generateVolcengineOpenspeechSpeech(provider, modelId, input)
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
