import { randomUUID } from 'crypto'
import axios, { type AxiosInstance } from 'axios'
import type {
  CatalogModel,
  GenerateImageInput,
  GenerateImageResult,
  GenerateTextInput,
  GenerateTextResult,
  GenerateVideoInput,
  GenerateVideoJob,
  ModelModality,
  ModelProviderInstance
} from '@shared/modelProvider'
import { MARTLLM_DEFAULT_BASE_URL, normalizeVideoInputReference } from '@shared/modelProvider'
import { defErr, defErrSimple, fail, isAppError } from '@shared/errors/appError'
import { rewriteAtMentionsForImagePrompt } from '@shared/modelProviders/imagePromptMentions'
import type { ModelProviderAdapter, VideoPollResult } from '../types'
import {
  createProviderHttpClient,
  formatAuthError,
  LONG_GENERATE_TIMEOUT_MS,
  readHttpError,
  sleep,
  trimBaseUrl
} from '../http'
import { PROVIDER_ERRORS } from '../catalog'
import { textCatalogRows } from '../textCatalog'
import { generateOpenAiCompatibleText, parseGeneratedImages } from '../openaiCompat'
import { SINGLE_ATTEMPT_REQUEST } from '../../systemProxyTransport'

/** One row of GET /v1/models?type=image|video (public, no key needed) */
type MartLlmModel = {
  id: string
  display_name?: string
  available?: boolean
  nsfw?: boolean
  endpoints?: string[]
  media_options?: { features?: string[] }
  pricing?: { resolutions?: Array<{ resolution?: string }> }
}

/** GET /v1/video/generations/{id} (media.job) */
type MartLlmJob = {
  id?: string
  status?: string
  progress?: number
  results?: Array<{ url?: string }>
  error?: { message?: string }
}

const SUBMIT_MAX_ATTEMPTS = 3
const SUBMIT_RETRY_DELAY_MS = 2_000
const ERROR_MAX_CHARS = 500
const ACTIVITY_URL = 'https://martllm.com/dashboard/activity'

// Video models that change a video you already have (upscale, lip sync, extend, avatars) need a
// source clip or a recording the video node does not send; the catalog keeps the clip makers.
const VIDEO_MAKES = ['text-to-video', 'image-to-video', 'reference_images', 'reference_videos']
const VIDEO_TOOLS = [
  'video-tool',
  'video-extend',
  'video-upscale',
  'talking-avatar',
  'lip-sync',
  'motion-control'
]
const IMAGE_TAKES_PICTURES = [
  'image-to-image',
  'image_edit',
  'reference_images',
  'multi-image',
  'picture-tool'
]

// ── Errors this provider adds to the shared catalog ──
const E_BASE_URL = defErrSimple(
  'provider.martllm.base-url',
  `MartLLM 的 Base URL 只能是 ${MARTLLM_DEFAULT_BASE_URL}，API Key 不会发往其他地址`,
  `The MartLLM Base URL must be ${MARTLLM_DEFAULT_BASE_URL}; the API key is not sent anywhere else`
)

const E_SUBMIT_UNCLEAR = defErr<{ detail: string }>(
  'provider.martllm.submit-unclear',
  ({ detail }) =>
    `没有收到 MartLLM 的明确答复，任务可能已经开始并计费，请先到 ${ACTIVITY_URL} 确认再重新生成：${detail}`,
  ({ detail }) =>
    `No clear answer from MartLLM: the task may have started and be charged. Check ${ACTIVITY_URL} before generating again: ${detail}`
)

const E_NO_SPEECH = defErrSimple(
  'provider.martllm.unsupported-speech',
  'MartLLM 提供商在本应用中接入文本 / 图片 / 视频',
  'The MartLLM provider in this app covers text, images and video'
)

/** Unclear submits: request content → Idempotency-Key, reused by the next identical submit */
const unclearSubmits = new Map<string, string>()

function createMartLlmHttpClient(
  provider: ModelProviderInstance,
  timeoutMs?: number
): AxiosInstance {
  assertBaseUrl(provider)
  return createProviderHttpClient(provider, timeoutMs)
}

function assertBaseUrl(provider: ModelProviderInstance): void {
  if (trimBaseUrl(provider.baseUrl) !== MARTLLM_DEFAULT_BASE_URL) throw fail(E_BASE_URL)
}

async function readMartLlmError(err: unknown): Promise<string> {
  return (await readHttpError(err)).slice(0, ERROR_MAX_CHARS)
}

/**
 * MartLLM's own error body ({"error": {"code", "message", "type"}}) means the request was refused
 * and not billed. A 409 (same Idempotency-Key still running), a 500, a gateway page or a lost
 * connection say nothing about whether the job was created.
 */
function isFinalRefusal(err: unknown): boolean {
  if (!axios.isAxiosError(err) || !err.response) return false
  const { status, data } = err.response
  return Boolean(data?.error?.type && data.error.message) && status !== 409 && status !== 500
}

const hasAny = (features: readonly string[], wanted: readonly string[]): boolean =>
  wanted.some((feature) => features.includes(feature))

function resolutionsOf(model: MartLlmModel): string[] {
  return (model.pricing?.resolutions ?? [])
    .map((row) => row.resolution?.trim() ?? '')
    .filter(Boolean)
}

/**
 * Clip lengths and shapes differ per model and live in GET /v1/models/{id}; the list does not carry
 * them, so they are left out here. A length or shape that is set is sent, and MartLLM moves it to
 * the nearest one the model makes (listed in the reply's `corrected`); left out = model default.
 */
export function toMartLlmVideoModel(model: MartLlmModel): CatalogModel {
  const features = model.media_options?.features ?? []
  const frames = features.includes('image-to-video')
    ? ['first_frame', ...(features.includes('end_image') ? ['last_frame'] : [])]
    : []
  return {
    id: model.id,
    name: model.display_name ?? model.id,
    modality: 'video',
    capabilities: {
      supported_resolutions: resolutionsOf(model),
      supported_frame_images: frames,
      generate_audio: features.includes('audio'),
      // Left undeclared where the model takes references: MartLLM checks the count per model
      ...(features.includes('reference_images') || features.includes('multi-image')
        ? {}
        : { max_input_images: 0 }),
      ...(features.includes('reference_videos') ? {} : { max_input_videos: 0 }),
      max_input_audios: 0
    }
  }
}

export function toMartLlmImageModel(model: MartLlmModel): CatalogModel {
  const features = model.media_options?.features ?? []
  const resolutions = resolutionsOf(model)
  return {
    id: model.id,
    name: model.display_name ?? model.id,
    modality: 'image',
    capabilities: {
      supported_parameters: {
        ...(resolutions.length ? { resolution: { values: resolutions } } : {}),
        ...(hasAny(features, IMAGE_TAKES_PICTURES) ? {} : { input_references: { max: 0 } })
      }
    }
  }
}

function isVideoMaker(model: MartLlmModel): boolean {
  const features = model.media_options?.features ?? []
  return (
    Boolean(model.endpoints?.includes('/v1/video/generations')) &&
    hasAny(features, VIDEO_MAKES) &&
    !hasAny(features, VIDEO_TOOLS)
  )
}

/** Field names as MartLLM's VideoRequest schema names them; links and data: URIs are taken as is */
export function buildMartLlmVideoBody(
  modelId: string,
  input: GenerateVideoInput
): Record<string, unknown> {
  const body: Record<string, unknown> = { model: modelId, prompt: input.prompt }
  if (input.resolution) body.resolution = input.resolution.toLowerCase()
  if (input.aspectRatio) body.aspect_ratio = input.aspectRatio
  if (input.duration != null) body.duration_seconds = Math.round(input.duration)
  if (input.generateAudio != null) body.audio = input.generateAudio
  if (input.seed != null) body.seed = Math.floor(input.seed)
  if (input.firstFrameImageUrl?.trim()) body.image_url = input.firstFrameImageUrl.trim()
  if (input.lastFrameImageUrl?.trim()) body.end_image_url = input.lastFrameImageUrl.trim()
  const field = {
    image_url: 'input_images',
    video_url: 'reference_video_urls',
    audio_url: 'audio_url'
  }
  for (const item of input.inputReferences ?? []) {
    const { kind, url } = normalizeVideoInputReference(item)
    if (!url.trim()) continue
    ;((body[field[kind]] ??= []) as string[]).push(url.trim())
  }
  return body
}

export function buildMartLlmImageBody(
  modelId: string,
  input: GenerateImageInput
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: modelId,
    prompt: rewriteAtMentionsForImagePrompt(input.prompt),
    // Picture links need the key to download; the picture inside the answer needs nothing more
    response_format: 'b64_json'
  }
  if (input.aspectRatio) body.aspect_ratio = input.aspectRatio
  if (input.resolution) body.resolution = input.resolution
  if (input.n && input.n > 1) body.n = Math.floor(input.n)
  if (input.seed != null) body.seed = Math.floor(input.seed)
  if (input.quality && input.quality !== 'auto') body.quality = input.quality
  const refs = (input.inputReferences ?? []).map((ref) => ref.trim()).filter(Boolean)
  if (refs.length) body.input_images = refs
  return body
}

/** One Idempotency-Key per video: an unclear answer is resent with it, never as a second clip */
async function createJob(
  client: AxiosInstance,
  provider: ModelProviderInstance,
  body: Record<string, unknown>
): Promise<MartLlmJob & { id: string }> {
  const content = JSON.stringify([provider.id, body])
  const earlierKey = unclearSubmits.get(content)
  unclearSubmits.delete(content)
  const key = earlierKey ?? randomUUID()
  let unclear = Boolean(earlierKey)
  let detail = ''

  for (let attempt = 1; attempt <= SUBMIT_MAX_ATTEMPTS; attempt++) {
    if (attempt > 1) await sleep(SUBMIT_RETRY_DELAY_MS)
    try {
      const { data } = await client.post<MartLlmJob>('/video/generations', body, {
        headers: { 'Idempotency-Key': key }
      })
      if (data?.id) return { ...data, id: data.id }
      throw fail(PROVIDER_ERRORS.noVideoTaskId)
    } catch (err) {
      detail = await readMartLlmError(err)
      if (isFinalRefusal(err)) {
        if (!unclear) throw fail(PROVIDER_ERRORS.actionFailed, { action: 'videoSubmit', detail })
        break
      }
      unclear = true
    }
  }
  unclearSubmits.set(content, key)
  throw fail(E_SUBMIT_UNCLEAR, { detail })
}

function mapVideoStatus(status: string | undefined): VideoPollResult['status'] {
  if (status === 'succeeded') return 'completed'
  if (status === 'failed' || status === 'canceled' || status === 'expired') return 'failed'
  return status === 'running' ? 'in_progress' : 'pending'
}

export const martLlmAdapter: ModelProviderAdapter = {
  kind: 'martllm',

  async assertAuth(provider) {
    if (!provider.apiKey.trim()) throw fail(PROVIDER_ERRORS.missingApiKey)
    const client = createMartLlmHttpClient(provider)
    try {
      // The model list is public; /me is the call that reads the key
      await client.get('/me', { timeout: 20_000 })
    } catch (err) {
      const detail = formatAuthError(await readMartLlmError(err), provider)
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        throw fail(PROVIDER_ERRORS.invalidApiKeyListModels, { detail })
      }
      throw fail(PROVIDER_ERRORS.connectionTestFailed, { detail })
    }
  },

  async fetchCatalog(provider, modality: ModelModality): Promise<CatalogModel[]> {
    if (modality !== 'text' && modality !== 'image' && modality !== 'video') return []
    const client = createMartLlmHttpClient(provider)
    try {
      if (modality === 'text') {
        const { data } = await client.get<{ data?: Array<{ id?: string }> }>('/models')
        return textCatalogRows(data.data ?? [])
      }
      const { data } = await client.get<{ data?: MartLlmModel[] }>('/models', {
        params: { type: modality }
      })
      // Adult models stay out of the default list, as on martllm.com
      const rows = (data.data ?? []).filter((model) => model.available !== false && !model.nsfw)
      if (modality === 'image') {
        return rows
          .filter((model) => model.endpoints?.includes('/v1/images/generations'))
          .map(toMartLlmImageModel)
      }
      return rows.filter(isVideoMaker).map(toMartLlmVideoModel)
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'listModels',
        detail: await readMartLlmError(err)
      })
    }
  },

  generateText(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateTextInput
  ): Promise<GenerateTextResult> {
    assertBaseUrl(provider)
    return generateOpenAiCompatibleText(provider, modelId, input)
  },

  async generateImage(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateImageInput
  ): Promise<GenerateImageResult> {
    const client = createMartLlmHttpClient(provider, LONG_GENERATE_TIMEOUT_MS)
    const body = buildMartLlmImageBody(modelId, input)
    try {
      // With or without a source picture: /images/generations, the source in input_images
      const { data } = await client.post('/images/generations', body, {
        ...SINGLE_ATTEMPT_REQUEST,
        headers: { 'Idempotency-Key': randomUUID() }
      })
      return parseGeneratedImages(data, modelId)
    } catch (err) {
      if (isAppError(err)) throw err
      const detail = await readMartLlmError(err)
      if (!isFinalRefusal(err)) throw fail(E_SUBMIT_UNCLEAR, { detail })
      throw fail(PROVIDER_ERRORS.actionFailed, { action: 'imageGenerate', detail })
    }
  },

  async submitVideo(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateVideoInput
  ): Promise<GenerateVideoJob> {
    const client = createMartLlmHttpClient(provider)
    const { id, status } = await createJob(client, provider, buildMartLlmVideoBody(modelId, input))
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
    const client = createMartLlmHttpClient(provider)
    try {
      const { data } = await client.get<MartLlmJob>(
        `/video/generations/${encodeURIComponent(job.jobId)}`
      )
      const status = mapVideoStatus(data.status)
      const progress =
        typeof data.progress === 'number' ? Math.round(data.progress * 100) : undefined
      return {
        status,
        progress: status === 'completed' || status === 'failed' ? 100 : (progress ?? 15),
        error: data.error?.message?.slice(0, ERROR_MAX_CHARS),
        // api.martllm.com/v1/media/artifacts/<id>/0: downloaded with the same key
        downloadUrl: data.results?.[0]?.url,
        // A failed download asks for the link again instead of making the clip again
        resourceId: status === 'completed' ? job.jobId : undefined
      }
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'videoPolling',
        detail: `${job.jobId}: ${await readMartLlmError(err)}`
      })
    }
  },

  async generateSpeech() {
    throw fail(E_NO_SPEECH)
  },

  async submitModel3d() {
    throw fail(PROVIDER_ERRORS.unsupported3d)
  },

  async pollModel3d() {
    throw fail(PROVIDER_ERRORS.unsupported3d)
  }
}
