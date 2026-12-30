import { createHash, randomUUID } from 'crypto'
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
import { LOOPLING_DEFAULT_BASE_URL, normalizeVideoInputReference } from '@shared/modelProvider'
import { rewriteAtMentionsForImagePrompt } from '@shared/modelProviders/imagePromptMentions'
import { defErr, defErrSimple, fail } from '@shared/errors/appError'
import { dataUrlToBytes } from '@shared/media/gifDecode'
import type { ModelProviderAdapter, VideoPollResult } from '../types'
import {
  createProviderHttpClient,
  LONG_GENERATE_TIMEOUT_MS,
  readHttpError,
  sleep,
  trimBaseUrl
} from '../http'
import { PROVIDER_ERRORS } from '../catalog'

type LooplingModel = {
  id: string
  type?: string
  label?: string
  available?: boolean
  availability?: { resolutions?: Record<string, boolean> }
  constraints?: {
    resolutions?: string[]
    aspect_ratios?: string[]
    duration_seconds?: { min: number; max: number }
    references?: { images?: number; videos?: number; audio?: number }
    frames?: boolean
    last_frame?: boolean
    sound_always?: boolean
    /** 仅图片模型 */
    sizes?: string[]
    max_reference_images?: number
  }
}

type LooplingGeneration = {
  id?: string
  status?: string
  progress?: number
  video?: { url?: string }
  error?: { message?: string }
}

const NAME = { zh: 'loopling', en: 'loopling' }
const SUBMIT_MAX_ATTEMPTS = 3
const SUBMIT_RETRY_DELAY_MS = 2_000
const ERROR_MAX_CHARS = 500

// ── 本文件错误条目（catalog 未覆盖的个性文案）──
const E_BASE_URL = defErrSimple(
  'provider.loopling.base-url',
  `loopling 的 Base URL 只能是 ${LOOPLING_DEFAULT_BASE_URL}，API Key 不会发往其他地址`,
  `The loopling Base URL must be ${LOOPLING_DEFAULT_BASE_URL}; the API key is not sent anywhere else`
)

const E_NO_FILE_ID = defErrSimple(
  'provider.loopling.no-file-id',
  '素材上传后没有返回 file id',
  'The upload returned no file id'
)

const E_SUBMIT_UNCLEAR = defErr<{ detail: string }>(
  'provider.loopling.submit-unclear',
  ({ detail }) =>
    `没有收到 loopling 的明确答复，这次生成可能已经开始并计费，请先到 https://loopling.ai/developers/usage 确认再重新生成：${detail}`,
  ({ detail }) =>
    `No clear answer from loopling: this generation may have started and be charged. Check https://loopling.ai/developers/usage before generating again: ${detail}`
)

/** 结果不明的提交：内容摘要 → Idempotency-Key。再次提交同样内容时沿用，取回原任务而不是再生成一份 */
const unclearSubmits = new Map<string, string>()

function createLooplingHttpClient(
  provider: ModelProviderInstance,
  timeoutMs?: number
): AxiosInstance {
  if (trimBaseUrl(provider.baseUrl) !== LOOPLING_DEFAULT_BASE_URL) throw fail(E_BASE_URL)
  return createProviderHttpClient(provider, timeoutMs)
}

async function readLooplingError(err: unknown): Promise<string> {
  return (await readHttpError(err)).slice(0, ERROR_MAX_CHARS)
}

/** loopling 自己的错误体即最终结果（未计费）；409、504（图片还没做完）、server_error、网关页面和断线都不是 */
function isFinalRefusal(err: unknown, unclear: boolean): boolean {
  if (!axios.isAxiosError(err) || !err.response) return false
  const { status, data } = err.response
  const { type, message } = data?.error ?? {}
  if (!type || !message || type === 'server_error') return false
  // 前一次结果不明时，401 / 403 / 429 也不算：它们在查 Idempotency-Key 之前就返回了
  return ![409, 504, ...(unclear ? [401, 403, 429] : [])].includes(status)
}

function toImageCatalogModel(model: LooplingModel): CatalogModel {
  const limits = model.constraints ?? {}
  return {
    id: model.id,
    name: model.label ?? model.id,
    modality: 'image',
    capabilities: {
      supported_parameters: {
        resolution: { values: limits.sizes ?? [] },
        aspect_ratio: { values: limits.aspect_ratios ?? [] },
        n: { min: 1, max: 4 },
        input_references: { max: limits.max_reference_images ?? 0 }
      }
    }
  }
}

function toVideoCatalogModel(model: LooplingModel): CatalogModel {
  const limits = model.constraints ?? {}
  const { min, max } = limits.duration_seconds ?? { min: 1, max: 0 }
  return {
    id: model.id,
    name: model.label ?? model.id,
    modality: 'video',
    capabilities: {
      supported_resolutions: (limits.resolutions ?? []).filter(
        (resolution) => model.availability?.resolutions?.[resolution] !== false
      ),
      supported_aspect_ratios: limits.aspect_ratios ?? [],
      supported_durations: Array.from({ length: max - min + 1 }, (_, i) => min + i),
      supported_frame_images: limits.frames
        ? ['first_frame', ...(limits.last_frame === false ? [] : ['last_frame'])]
        : [],
      // 始终带声音的模型不提供开关（传 false 会被拒绝）
      generate_audio: !limits.sound_always,
      max_input_images: limits.references?.images ?? 0,
      max_input_videos: limits.references?.videos ?? 0,
      max_input_audios: limits.references?.audio ?? 0
    }
  }
}

/** 本地素材（data URL）先传到 /files 换成 file id；http(s) 地址原样使用 */
async function toLooplingMedia(client: AxiosInstance, url: string): Promise<string> {
  const source = url.trim()
  if (!source.startsWith('data:')) return source
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(dataUrlToBytes(source))]), 'reference')
  const { data } = await client.post<{ id?: string }>('/files', form, {
    headers: { 'Content-Type': undefined }
  })
  // 没有 id 就停下：少了首帧仍会照常生成并计费
  if (!data?.id) throw fail(E_NO_FILE_ID)
  return data.id
}

async function buildVideoBody(
  client: AxiosInstance,
  modelId: string,
  input: GenerateVideoInput
): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> = {
    model: modelId,
    prompt: input.prompt,
    metadata: { client: 'ai-art-engine' }
  }
  if (input.resolution) body.resolution = input.resolution.toLowerCase()
  if (input.aspectRatio) body.aspect_ratio = input.aspectRatio
  if (input.duration != null) body.duration = Math.round(input.duration)
  if (input.generateAudio != null) body.generate_audio = input.generateAudio
  if (input.seed != null) body.seed = Math.floor(input.seed)
  if (input.firstFrameImageUrl?.trim()) {
    body.first_frame_url = await toLooplingMedia(client, input.firstFrameImageUrl)
  }
  if (input.lastFrameImageUrl?.trim()) {
    body.last_frame_url = await toLooplingMedia(client, input.lastFrameImageUrl)
  }
  const references: Record<string, string[]> = {}
  for (const item of input.inputReferences ?? []) {
    const { kind, url } = normalizeVideoInputReference(item)
    if (!url.trim()) continue
    // image_url → reference_image_urls，video_url / audio_url 同理
    ;(references[`reference_${kind}s`] ??= []).push(await toLooplingMedia(client, url))
  }
  return { ...body, ...references }
}

/** 一次生成只用一个 Idempotency-Key：结果不明时带着它重发同一请求，不会多生成一份 */
async function createGeneration<T, R>(
  client: AxiosInstance,
  provider: ModelProviderInstance,
  action: 'videoSubmit' | 'imageGenerate',
  path: string,
  body: Record<string, unknown>,
  read: (data: T) => R
): Promise<R> {
  // 参考图会以 data URL 放进 body，只记摘要
  const content = createHash('sha256')
    .update(JSON.stringify([provider.id, body]))
    .digest('hex')
  const earlierKey = unclearSubmits.get(content)
  unclearSubmits.delete(content)
  const key = earlierKey ?? randomUUID()
  let unclear = Boolean(earlierKey)
  let detail = ''

  for (let attempt = 1; attempt <= SUBMIT_MAX_ATTEMPTS; attempt++) {
    if (attempt > 1) await sleep(SUBMIT_RETRY_DELAY_MS)
    try {
      const { data } = await client.post<T>(path, body, { headers: { 'Idempotency-Key': key } })
      return read(data)
    } catch (err) {
      detail = await readLooplingError(err)
      if (isFinalRefusal(err, unclear)) throw fail(PROVIDER_ERRORS.actionFailed, { action, detail })
      unclear = true
    }
  }
  unclearSubmits.set(content, key)
  throw fail(E_SUBMIT_UNCLEAR, { detail })
}

function mapVideoStatus(status: string | undefined): VideoPollResult['status'] {
  if (status === 'succeeded') return 'completed'
  if (status === 'failed' || status === 'cancelled') return 'failed'
  return status === 'running' ? 'in_progress' : 'pending'
}

export const looplingAdapter: ModelProviderAdapter = {
  kind: 'loopling',

  async assertAuth(provider) {
    if (!provider.apiKey.trim()) throw fail(PROVIDER_ERRORS.missingApiKey)
    const client = createLooplingHttpClient(provider)
    try {
      // 模型目录是公开的，验证 Key 要读账户接口
      await client.get('/me', { timeout: 20_000 })
    } catch (err) {
      throw fail(PROVIDER_ERRORS.connectionTestFailed, { detail: await readLooplingError(err) })
    }
  },

  async fetchCatalog(provider, modality: ModelModality): Promise<CatalogModel[]> {
    if (modality !== 'image' && modality !== 'video') return []
    const client = createLooplingHttpClient(provider)
    try {
      const { data } = await client.get<{ data?: LooplingModel[] }>('/models')
      return (data.data ?? [])
        .filter((model) => model.type === modality && model.available !== false)
        .map(modality === 'image' ? toImageCatalogModel : toVideoCatalogModel)
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'listModels',
        detail: await readLooplingError(err)
      })
    }
  },

  async submitVideo(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateVideoInput
  ): Promise<GenerateVideoJob> {
    const client = createLooplingHttpClient(provider)
    let body: Record<string, unknown>
    try {
      body = await buildVideoBody(client, modelId, input)
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'videoSubmit',
        detail: await readLooplingError(err)
      })
    }
    const { id, status } = await createGeneration(
      client,
      provider,
      'videoSubmit',
      '/video/generations',
      body,
      (data: LooplingGeneration) => {
        if (!data?.id) throw fail(PROVIDER_ERRORS.noVideoTaskId)
        return { ...data, id: data.id }
      }
    )
    return {
      jobId: id,
      pollingUrl: `/video/generations/${encodeURIComponent(id)}`,
      status: status ?? 'queued',
      model: modelId
    }
  },

  async pollVideo(
    provider: ModelProviderInstance,
    job: { jobId: string; pollingUrl: string }
  ): Promise<VideoPollResult> {
    const client = createLooplingHttpClient(provider)
    try {
      const { data } = await client.get<LooplingGeneration>(
        `/video/generations/${encodeURIComponent(job.jobId)}`
      )
      const status = mapVideoStatus(data.status)
      return {
        status,
        progress: status === 'completed' || status === 'failed' ? 100 : (data.progress ?? 15),
        error: data.error?.message?.slice(0, ERROR_MAX_CHARS),
        downloadUrl: data.video?.url,
        // 下载失败时凭它重新取一次地址，不必重新生成
        resourceId: status === 'completed' ? job.jobId : undefined
      }
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'videoPolling',
        detail: `${job.jobId}: ${await readLooplingError(err)}`
      })
    }
  },

  async generateText() {
    throw fail(PROVIDER_ERRORS.unsupportedModality, { kind: 'text', name: NAME })
  },

  async generateImage(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateImageInput
  ): Promise<GenerateImageResult> {
    const client = createLooplingHttpClient(provider, LONG_GENERATE_TIMEOUT_MS)
    const references = (input.inputReferences ?? []).map((url) => url.trim()).filter(Boolean)
    const body: Record<string, unknown> = {
      model: modelId,
      prompt: rewriteAtMentionsForImagePrompt(input.prompt),
      response_format: 'url'
    }
    if (input.resolution) body.size = input.resolution
    if (input.aspectRatio) body.aspect_ratio = input.aspectRatio
    if (input.n && input.n >= 1) body.n = Math.floor(input.n)
    if (references.length) body.image = references

    return createGeneration(
      client,
      provider,
      'imageGenerate',
      references.length ? '/images/edits' : '/images/generations',
      body,
      (data: { data?: Array<{ url?: string }> }) => {
        const images = (data?.data ?? []).map((image) => image.url?.trim() ?? '').filter(Boolean)
        if (!images.length) throw fail(PROVIDER_ERRORS.noImageResult)
        return { images, model: modelId }
      }
    )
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
