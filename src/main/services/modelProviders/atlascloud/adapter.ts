import axios, { type AxiosInstance } from 'axios'
import type {
  CatalogModel,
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
  ModelModality,
  ModelProviderInstance
} from '@shared/modelProvider'
import { ATLASCLOUD_DEFAULT_BASE_URL } from '@shared/modelProvider'
import { defErr, defErrSimple, fail, isAppError } from '@shared/errors/appError'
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
import { generateOpenAiCompatibleText } from '../openaiCompat'
import { SINGLE_ATTEMPT_REQUEST } from '../../systemProxyTransport'

type AtlasModelRow = { model?: string; type?: string; displayName?: string; profile?: string }

type AtlasPrediction = {
  id?: string
  status?: string
  outputs?: unknown[]
  error?: string
}

// 图片 / 视频的异步接口在 /api/v1/model 下（不在 /v1 下），任务 id 叫 prediction id
const API_PATH = '/api/v1'
const MEDIA_PATH = `${API_PATH}/model`
const IMAGE_POLL_INTERVAL_MS = 2_000
const IMAGE_POLL_TIMEOUT_MS = 600_000

// Atlas 目录里还有 3D、放大、抠图等任务；只收文生图 / 编辑与文生视频 / 图生视频
const IMAGE_MODEL_RE = /\/(text-to-image|edit|image-edit)$/
const VIDEO_MODEL_RE = /\/(text-to-video|image-to-video)$/

// ── 本文件错误条目（catalog 未覆盖的个性文案）──
const E_NOT_SUPPORTED = defErrSimple(
  'provider.atlascloud.unsupported-speech',
  'Atlas Cloud 提供商暂未接入语音合成，当前仅支持文本 / 图片 / 视频',
  'Atlas Cloud does not support speech synthesis yet; text, image and video only'
)

const E_IMAGE_TIMEOUT = defErrSimple(
  'provider.atlascloud.image-timeout',
  'Atlas Cloud 图片生成等待超时',
  'Timed out waiting for the Atlas Cloud image result'
)

const E_SUBMIT_UNCLEAR = defErr<{ detail: string }>(
  'provider.atlascloud.submit-unclear',
  ({ detail }) => `Atlas Cloud 任务可能已经计费，请先核对任务记录再重新生成：${detail}`,
  ({ detail }) =>
    `Atlas Cloud may already have charged for this task. Check your task history before generating again: ${detail}`
)

/** `https://api.atlascloud.ai/v1` → `https://api.atlascloud.ai`（媒体接口挂在根下） */
function atlasRoot(provider: ModelProviderInstance): string {
  return trimBaseUrl(provider.baseUrl || ATLASCLOUD_DEFAULT_BASE_URL).replace(/\/v1$/i, '')
}

function mapStatus(raw: string | undefined): VideoPollResult['status'] {
  const s = (raw ?? '').toLowerCase()
  if (s === 'completed' || s === 'succeeded') return 'completed'
  if (s === 'failed' || s === 'canceled' || s === 'cancelled') return 'failed'
  if (s === 'processing' || s === 'running') return 'in_progress'
  return 'pending'
}

function firstOutput(prediction: AtlasPrediction): string {
  const out = prediction.outputs?.find((o) => typeof o === 'string' && o.trim())
  return typeof out === 'string' ? out.trim() : ''
}

function numberOrUndefined(value: number | undefined): number | undefined {
  return value != null && Number.isFinite(value) ? Math.floor(value) : undefined
}

/** 把任务返回体拆成 prediction（接口外层包了 `{ code, data }`） */
function unwrap(payload: unknown): AtlasPrediction {
  const data = (payload as { data?: AtlasPrediction } | undefined)?.data
  return data ?? (payload as AtlasPrediction) ?? {}
}

export function buildAtlasImageBody(
  modelId: string,
  input: GenerateImageInput
): Record<string, unknown> {
  const body: Record<string, unknown> = { model: modelId, prompt: input.prompt }
  if (input.aspectRatio?.trim()) body.aspect_ratio = input.aspectRatio.trim()
  if (input.resolution?.trim()) body.resolution = input.resolution.trim().toLowerCase()
  const seed = numberOrUndefined(input.seed)
  if (seed != null) body.seed = seed
  const refs = (input.inputReferences ?? []).map((u) => u.trim()).filter(Boolean)
  // 编辑类模型（…/edit）用 images 数组收参考图
  if (refs.length) body.images = refs
  return body
}

export function buildAtlasVideoBody(
  modelId: string,
  input: GenerateVideoInput
): Record<string, unknown> {
  const body: Record<string, unknown> = { model: modelId, prompt: input.prompt }
  const duration = numberOrUndefined(input.duration)
  if (duration != null) body.duration = duration
  if (input.resolution?.trim()) body.resolution = input.resolution.trim().toLowerCase()
  if (input.aspectRatio?.trim()) body.aspect_ratio = input.aspectRatio.trim()
  if (input.generateAudio != null) body.generate_audio = input.generateAudio
  const seed = numberOrUndefined(input.seed)
  if (seed != null) body.seed = seed
  // 图生视频：首帧 image，尾帧 last_image
  if (input.firstFrameImageUrl?.trim()) body.image = input.firstFrameImageUrl.trim()
  if (input.lastFrameImageUrl?.trim()) body.last_image = input.lastFrameImageUrl.trim()
  return body
}

async function submitPrediction(
  client: AxiosInstance,
  provider: ModelProviderInstance,
  endpoint: 'generateImage' | 'generateVideo',
  body: Record<string, unknown>
): Promise<AtlasPrediction & { id: string }> {
  let prediction: AtlasPrediction
  try {
    const { data } = await client.post(
      `${atlasRoot(provider)}${MEDIA_PATH}/${endpoint}`,
      body,
      SINGLE_ATTEMPT_REQUEST
    )
    prediction = unwrap(data)
  } catch (err) {
    const status = axios.isAxiosError(err) ? err.response?.status : undefined
    if (status && status >= 400 && status < 500 && status !== 408) throw err
    throw fail(E_SUBMIT_UNCLEAR, { detail: await readHttpError(err) })
  }
  const id = typeof prediction.id === 'string' ? prediction.id.trim() : ''
  if (!id) throw fail(E_SUBMIT_UNCLEAR, { detail: fail(PROVIDER_ERRORS.noVideoTaskId).message })
  return { ...prediction, id }
}

async function getPrediction(
  client: AxiosInstance,
  provider: ModelProviderInstance,
  id: string
): Promise<AtlasPrediction> {
  const { data } = await client.get(
    `${atlasRoot(provider)}${MEDIA_PATH}/prediction/${encodeURIComponent(id)}`
  )
  return unwrap(data)
}

export const atlasCloudAdapter: ModelProviderAdapter = {
  kind: 'atlascloud',

  async assertAuth(provider) {
    if (!provider.apiKey.trim()) throw fail(PROVIDER_ERRORS.missingApiKey)
    const client = createProviderHttpClient(provider)
    try {
      // /v1/models 需要 Key（图片 / 视频目录是公开的，验不了 Key）
      await client.get('/models', { timeout: 20_000 })
    } catch (err) {
      const raw = await readHttpError(err)
      const status = axios.isAxiosError(err) ? err.response?.status : undefined
      if (status === 401 || status === 403) {
        throw fail(PROVIDER_ERRORS.invalidApiKeyListModels, {
          detail: formatAuthError(raw, provider)
        })
      }
      throw fail(PROVIDER_ERRORS.connectionTestFailed, { detail: formatAuthError(raw, provider) })
    }
  },

  async fetchCatalog(provider, modality: ModelModality): Promise<CatalogModel[]> {
    if (modality !== 'text' && modality !== 'image' && modality !== 'video') return []
    const client = createProviderHttpClient(provider)
    try {
      if (modality === 'text') {
        const { data } = await client.get<{ data?: Array<{ id?: string }> }>('/models')
        return textCatalogRows(data.data ?? [])
      }
      const { data } = await client.get<{ data?: AtlasModelRow[] }>(
        `${atlasRoot(provider)}${API_PATH}/models`
      )
      const wantType = modality === 'image' ? 'Image' : 'Video'
      const wantId = modality === 'image' ? IMAGE_MODEL_RE : VIDEO_MODEL_RE
      return (data.data ?? [])
        .filter((row) => row.type === wantType && row.model && wantId.test(row.model))
        .map((row) => ({
          id: row.model!,
          name: row.displayName?.trim() || row.model!,
          description: row.profile,
          modality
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
    try {
      const { id } = await submitPrediction(
        client,
        provider,
        'generateImage',
        buildAtlasImageBody(modelId, input)
      )
      const deadline = Date.now() + IMAGE_POLL_TIMEOUT_MS
      while (Date.now() < deadline) {
        await sleep(IMAGE_POLL_INTERVAL_MS)
        const prediction = await getPrediction(client, provider, id).catch(async (err) => {
          // 已拿到任务 ID，查询中断不能让图片容灾逻辑再创建一个付费任务。
          throw fail(E_SUBMIT_UNCLEAR, { detail: `${id}: ${await readHttpError(err)}` })
        })
        const status = mapStatus(prediction.status)
        if (status === 'failed') {
          throw fail(PROVIDER_ERRORS.actionFailed, {
            action: 'imageGenerate',
            detail: prediction.error?.trim() || id
          })
        }
        if (status === 'completed') {
          const images = (prediction.outputs ?? []).filter(
            (o): o is string => typeof o === 'string' && o.trim() !== ''
          )
          if (!images.length) throw fail(PROVIDER_ERRORS.noImageResult)
          return { images, model: modelId }
        }
      }
      throw fail(E_SUBMIT_UNCLEAR, { detail: `${id}: ${fail(E_IMAGE_TIMEOUT).message}` })
    } catch (err) {
      if (isAppError(err)) throw err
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
    const client = createProviderHttpClient(provider, LONG_GENERATE_TIMEOUT_MS)
    try {
      const { id, status } = await submitPrediction(
        client,
        provider,
        'generateVideo',
        buildAtlasVideoBody(modelId, input)
      )
      return {
        jobId: id,
        pollingUrl: `${MEDIA_PATH}/prediction/${encodeURIComponent(id)}`,
        status: status ?? 'processing',
        model: modelId
      }
    } catch (err) {
      if (isAppError(err)) throw err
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
      const prediction = await getPrediction(client, provider, job.jobId)
      const status = mapStatus(prediction.status)
      let downloadUrl: string | undefined
      if (status === 'completed') {
        downloadUrl = firstOutput(prediction)
        if (!downloadUrl) throw fail(PROVIDER_ERRORS.videoResultNoUrl)
      }
      return {
        status,
        progress:
          status === 'completed' || status === 'failed' ? 100 : status === 'in_progress' ? 55 : 15,
        error: status === 'failed' ? prediction.error?.trim() || job.jobId : undefined,
        downloadUrl
      }
    } catch (err) {
      if (isAppError(err)) throw err
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'videoPolling',
        detail: await readHttpError(err)
      })
    }
  },

  generateSpeech(
    _provider: ModelProviderInstance,
    _modelId: string,
    _input: GenerateSpeechInput
  ): Promise<GenerateSpeechResult> {
    return Promise.reject(fail(E_NOT_SUPPORTED))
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
