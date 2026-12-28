import axios, { type AxiosInstance } from 'axios'
import type {
  CatalogModel,
  GenerateImageInput,
  GenerateImageResult,
  GenerateVideoInput,
  GenerateVideoJob,
  ModelModality,
  ModelProviderInstance
} from '@shared/modelProvider'
import { HARYAI_DEFAULT_BASE_URL } from '@shared/modelProvider'
import { defErr, defErrSimple, fail, isAppError } from '@shared/errors/appError'
import { supportsNativeTransparentImageModel } from '@shared/graph/userPromptSchemes'
import { rewriteAtMentionsForImagePrompt } from '@shared/modelProviders/imagePromptMentions'
import type { ModelProviderAdapter, VideoPollResult } from '../types'
import {
  createProviderHttpClient,
  LONG_GENERATE_TIMEOUT_MS,
  readHttpError,
  trimBaseUrl
} from '../http'
import { PROVIDER_ERRORS } from '../catalog'
import { parseGeneratedImages, referenceToBlob } from '../openaiCompat'
import { buildVolcengineArkVideoContent } from '../volcengineArk/adapter'
import { SINGLE_ATTEMPT_REQUEST } from '../../systemProxyTransport'

type HaryAiModel = {
  id: string
  display_name?: string
  model_type?: string
  /** 视频模型的协议：ark（方舟格式）或 dashscope */
  api?: string
  sizes?: string[]
  resolutions?: string[]
  seconds?: { min?: number; max?: number }
  references?: { image?: number; video?: number; audio?: number }
}

type HaryAiVideoTask = {
  id?: string
  status?: string
  content?: { video_url?: string }
  error?: { code?: string; message?: string }
}

const NAME = { zh: 'HaryAI', en: 'HaryAI' }
/** 视频任务与图片接口同一主机、不同版本路径（方舟格式） */
const VIDEO_TASKS_URL = 'https://api.haryai.com/api/v3/contents/generations/tasks'
const DEFAULT_VIDEO_SECONDS = 5
// 模型目录来自外部，过大的区间不展开为逐秒下拉选项。
const MAX_CATALOG_SECONDS = 3600
const IMAGE_ASPECT_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9']
const VIDEO_ASPECT_RATIOS = ['adaptive', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
/** 分辨率档位 → 总像素；Seedream 与 GPT-Image 按像素宽高指定尺寸 */
const TIER_PIXELS: Readonly<Record<string, number>> = {
  '1K': 1024 * 1024,
  '1.5K': 1536 * 1536,
  '2K': 2048 * 2048,
  '4K': 3840 * 2160
}
const MAX_IMAGE_SIDE = 3840

// ── 本文件错误条目（catalog 未覆盖的个性文案）──
const E_BASE_URL = defErrSimple(
  'provider.haryai.base-url',
  `HaryAI 的 Base URL 只能是 ${HARYAI_DEFAULT_BASE_URL}，API Key 不会发往其他地址`,
  `The HaryAI Base URL must be ${HARYAI_DEFAULT_BASE_URL}; the API key is not sent anywhere else`
)

const E_SUBMIT_UNCLEAR = defErr<{ detail: string }>(
  'provider.haryai.submit-unclear',
  ({ detail }) =>
    `没有收到 HaryAI 的明确答复，任务可能已经开始生成并计费，请先到 https://haryai.com/zh/dashboard 确认再重新生成：${detail}`,
  ({ detail }) =>
    `No clear answer from HaryAI: the task may have started and be charged. Check https://haryai.com/en/dashboard before generating again: ${detail}`
)

function createHaryAiHttpClient(
  provider: ModelProviderInstance,
  timeoutMs?: number
): AxiosInstance {
  if (trimBaseUrl(provider.baseUrl) !== HARYAI_DEFAULT_BASE_URL) throw fail(E_BASE_URL)
  return createProviderHttpClient(provider, timeoutMs)
}

const isGptImage = (modelId: string): boolean => modelId.startsWith('gpt-image-')
const isNanoBanana = (modelId: string): boolean => modelId.startsWith('gemini-')
const isKling = (modelId: string): boolean => modelId.startsWith('kling-')

function toCatalogModel(model: HaryAiModel): CatalogModel {
  const base = { id: model.id, name: model.display_name ?? model.id }
  const refs = model.references ?? {}
  if (model.model_type === 'image') {
    return {
      ...base,
      modality: 'image',
      capabilities: {
        supported_parameters: {
          aspect_ratio: { values: IMAGE_ASPECT_RATIOS },
          resolution: { values: model.sizes ?? [] },
          ...(isGptImage(model.id) ? { quality: { values: ['low', 'medium', 'high'] } } : {}),
          // Nano Banana 每次请求只出一张（n 大于 1 会被拒绝）
          n: { min: 1, max: isNanoBanana(model.id) ? 1 : 4 },
          input_references: { max: refs.image ?? 0 }
        }
      }
    }
  }
  const { min = 1, max = 0 } = model.seconds ?? {}
  const validRange =
    Number.isSafeInteger(min) &&
    Number.isSafeInteger(max) &&
    min > 0 &&
    min <= max &&
    max <= MAX_CATALOG_SECONDS
  return {
    ...base,
    modality: 'video',
    capabilities: {
      supported_resolutions: model.resolutions ?? [],
      supported_aspect_ratios: VIDEO_ASPECT_RATIOS,
      supported_durations: validRange
        ? Array.from({ length: max - min + 1 }, (_, i) => min + i)
        : [],
      supported_frame_images: ['first_frame', 'last_frame'],
      // 可灵始终带声音，不提供开关
      generate_audio: !isKling(model.id),
      max_input_images: refs.image ?? 0,
      max_input_videos: refs.video ?? 0,
      max_input_audios: refs.audio ?? 0
    }
  }
}

/** 分辨率档位 + 宽高比 → 像素宽高（16 的倍数，单边不超过 3840）；已是像素宽高时原样返回 */
export function resolveHaryAiPixelSize(
  resolution: string | undefined,
  aspectRatio: string | undefined
): string | undefined {
  const tier = resolution?.trim().toUpperCase() ?? ''
  if (/^\d+X\d+$/.test(tier)) return tier.toLowerCase()
  const ratio = /^([1-9]\d*):([1-9]\d*)$/.exec(aspectRatio?.trim() ?? '')
  if (!ratio && !TIER_PIXELS[tier]) return undefined
  const aspect = ratio ? Number(ratio[1]) / Number(ratio[2]) : 1
  const width = Math.sqrt((TIER_PIXELS[tier] ?? TIER_PIXELS['1K']!) * aspect)
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, width / aspect))
  const side = (px: number): number => Math.max(16, Math.floor(Math.round(px * scale) / 16) * 16)
  return `${side(width)}x${side(width / aspect)}`
}

function buildImageFields(
  modelId: string,
  input: GenerateImageInput
): Record<string, string | number> {
  const fields: Record<string, string | number> = {
    model: modelId,
    prompt: rewriteAtMentionsForImagePrompt(input.prompt)
  }
  if (isNanoBanana(modelId)) {
    if (input.aspectRatio) fields.aspect_ratio = input.aspectRatio
    if (input.resolution) fields.image_size = input.resolution.toUpperCase()
  } else {
    const size = resolveHaryAiPixelSize(input.resolution, input.aspectRatio)
    if (size) fields.size = size
    if (input.n && input.n > 1) fields.n = Math.floor(input.n)
  }
  if (!isGptImage(modelId)) {
    fields.response_format = 'url'
    return fields
  }
  if (input.quality && input.quality !== 'auto') fields.quality = input.quality
  if (input.transparentBackground && supportsNativeTransparentImageModel(modelId)) {
    fields.background = 'transparent'
  }
  return fields
}

/** 与方舟相同的请求体；有首帧或尾帧时画幅跟随首帧，只能传 adaptive。时长始终明确发送 */
export function buildHaryAiVideoBody(
  modelId: string,
  input: GenerateVideoInput
): Record<string, unknown> {
  const hasFrame = Boolean(input.firstFrameImageUrl?.trim() || input.lastFrameImageUrl?.trim())
  const ratio = hasFrame ? 'adaptive' : input.aspectRatio
  return {
    model: modelId,
    content: buildVolcengineArkVideoContent(input),
    duration: Math.round(input.duration ?? DEFAULT_VIDEO_SECONDS),
    ...(input.resolution ? { resolution: input.resolution.toLowerCase() } : {}),
    ...(ratio ? { ratio } : {}),
    ...(input.generateAudio != null ? { generate_audio: input.generateAudio } : {}),
    // 可灵不接受 seed
    ...(input.seed != null && !isKling(modelId) ? { seed: Math.floor(input.seed) } : {})
  }
}

/** 上游明确拒绝（带错误说明）即未受理；断线、超时和网关页面说明不了任务是否已创建 */
function isRefusal(err: unknown): boolean {
  if (!axios.isAxiosError(err) || !err.response) return false
  const { status } = err.response
  if (status < 400 || status >= 500 || status === 408) return false
  const data = err.response.data as { error?: { message?: string }; message?: string } | undefined
  return Boolean(data?.error?.message || data?.message)
}

function mapVideoStatus(status: string | undefined): VideoPollResult['status'] {
  if (status === 'succeeded') return 'completed'
  if (status === 'failed') return 'failed'
  return status === 'running' ? 'in_progress' : 'pending'
}

export const haryAiAdapter: ModelProviderAdapter = {
  kind: 'haryai',

  async assertAuth(provider) {
    if (!provider.apiKey.trim()) throw fail(PROVIDER_ERRORS.missingApiKey)
    const client = createHaryAiHttpClient(provider)
    try {
      await client.get('/models', { timeout: 20_000 })
    } catch (err) {
      throw fail(PROVIDER_ERRORS.connectionTestFailed, { detail: await readHttpError(err) })
    }
  },

  async fetchCatalog(provider, modality: ModelModality): Promise<CatalogModel[]> {
    if (modality !== 'image' && modality !== 'video') return []
    const client = createHaryAiHttpClient(provider)
    try {
      const { data } = await client.get<{ data?: HaryAiModel[] }>('/models')
      return (data.data ?? [])
        .filter(
          (model) => model.model_type === modality && (modality === 'image' || model.api === 'ark')
        )
        .map(toCatalogModel)
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'listModels',
        detail: await readHttpError(err)
      })
    }
  },

  async generateImage(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateImageInput
  ): Promise<GenerateImageResult> {
    const client = createHaryAiHttpClient(provider, LONG_GENERATE_TIMEOUT_MS)
    const fields = buildImageFields(modelId, input)
    const refs = (input.inputReferences ?? []).map((ref) => ref.trim()).filter(Boolean)
    let submitted = false
    try {
      if (!refs.length) {
        submitted = true
        const { data } = await client.post('/images/generations', fields, SINGLE_ATTEMPT_REQUEST)
        return parseGeneratedImages(data, modelId)
      }
      const form = new FormData()
      for (const [name, value] of Object.entries(fields)) form.append(name, String(value))
      for (const ref of refs) {
        const { blob, filename } = await referenceToBlob(ref)
        form.append(isGptImage(modelId) ? 'image[]' : 'image', blob, filename)
      }
      // 只有 GPT-Image 支持蒙版，其他模型由上游拒绝并说明（不计费）
      if (input.mask?.trim()) {
        const { blob, filename } = await referenceToBlob(input.mask)
        form.append('mask', blob, filename.replace(/^reference-/, 'mask-'))
      }
      submitted = true
      const { data } = await client.post('/images/edits', form, {
        ...SINGLE_ATTEMPT_REQUEST,
        headers: { 'Content-Type': undefined }
      })
      return parseGeneratedImages(data, modelId)
    } catch (err) {
      if (submitted && !isRefusal(err))
        throw fail(E_SUBMIT_UNCLEAR, { detail: await readHttpError(err) })
      if (isAppError(err)) throw err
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
    const client = createHaryAiHttpClient(provider, LONG_GENERATE_TIMEOUT_MS)
    const body = buildHaryAiVideoBody(modelId, input)
    // 只提交一次：接口没有幂等键，结果不明时重发可能多生成一条
    let task: HaryAiVideoTask
    try {
      task = (await client.post<HaryAiVideoTask>(VIDEO_TASKS_URL, body, SINGLE_ATTEMPT_REQUEST))
        .data
    } catch (err) {
      const detail = await readHttpError(err)
      if (!isRefusal(err)) throw fail(E_SUBMIT_UNCLEAR, { detail })
      throw fail(PROVIDER_ERRORS.actionFailed, { action: 'videoSubmit', detail })
    }
    const id = typeof task?.id === 'string' ? task.id.trim() : ''
    if (!id) {
      throw fail(E_SUBMIT_UNCLEAR, { detail: fail(PROVIDER_ERRORS.noVideoTaskId).message })
    }
    return {
      jobId: id,
      pollingUrl: `${VIDEO_TASKS_URL}/${encodeURIComponent(id)}`,
      status: task.status ?? 'queued',
      model: modelId
    }
  },

  async pollVideo(
    provider: ModelProviderInstance,
    job: { jobId: string; pollingUrl: string }
  ): Promise<VideoPollResult> {
    const client = createHaryAiHttpClient(provider)
    try {
      const { data } = await client.get<HaryAiVideoTask>(
        `${VIDEO_TASKS_URL}/${encodeURIComponent(job.jobId)}`
      )
      const status = mapVideoStatus(data.status)
      return {
        status,
        progress: status === 'pending' ? 15 : status === 'in_progress' ? 55 : 100,
        error: data.error?.message,
        downloadUrl: data.content?.video_url,
        // 下载失败时凭它重新取一次地址，不必重新生成
        resourceId: status === 'completed' ? job.jobId : undefined
      }
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'videoPolling',
        detail: `${job.jobId}: ${await readHttpError(err)}`
      })
    }
  },

  async generateText() {
    throw fail(PROVIDER_ERRORS.unsupportedModality, { kind: 'text', name: NAME })
  },

  async generateSpeech() {
    throw fail(PROVIDER_ERRORS.unsupportedModality, { kind: 'speech', name: NAME })
  },

  async submitModel3d() {
    throw fail(PROVIDER_ERRORS.unsupported3d)
  },

  async pollModel3d() {
    throw fail(PROVIDER_ERRORS.unsupported3d)
  }
}
