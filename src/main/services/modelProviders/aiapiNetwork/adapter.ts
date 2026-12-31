import axios, { type AxiosInstance } from 'axios'
import type { CatalogModel, GenerateImageInput, ModelProviderInstance } from '@shared/modelProvider'
import { AIAPI_NETWORK_DEFAULT_BASE_URL } from '@shared/modelProvider'
import { defErr, defErrSimple, fail, isAppError } from '@shared/errors/appError'
import { rewriteAtMentionsForImagePrompt } from '@shared/modelProviders/imagePromptMentions'
import type { ModelProviderAdapter } from '../types'
import {
  createProviderHttpClient,
  formatAuthError,
  LONG_GENERATE_TIMEOUT_MS,
  readHttpError,
  trimBaseUrl
} from '../http'
import { PROVIDER_ERRORS } from '../catalog'
import { textCatalogRows } from '../textCatalog'
import { generateOpenAiCompatibleText, parseGeneratedImages } from '../openaiCompat'
import { SINGLE_ATTEMPT_REQUEST } from '../../systemProxyTransport'

/** GET /v1/models lists every kind of model the key can use; `type` tells them apart */
type AiApiModel = { id: string; name?: string; type?: string }

const E_BASE_URL = defErrSimple(
  'provider.aiapi-network.base-url',
  `AI API 的 Base URL 只能是 ${AIAPI_NETWORK_DEFAULT_BASE_URL}，API Key 不会发往其他地址`,
  `The AI API Base URL must be ${AIAPI_NETWORK_DEFAULT_BASE_URL}; the API key is not sent anywhere else`
)
const E_SUBMIT_UNCLEAR = defErr<{ detail: string }>(
  'provider.aiapi-network.submit-unclear',
  ({ detail }) =>
    `没有收到 AI API 的明确答复，图片可能已经生成并计费，请先在 AI API 控制台的日志中确认再重新生成：${detail}`,
  ({ detail }) =>
    `No clear answer from AI API: the image may have been made and charged. Check the logs in your AI API account before generating again: ${detail}`
)
const E_UNSUPPORTED = defErrSimple(
  'provider.aiapi-network.unsupported-modality',
  'AI API 提供商在本应用中接入文本 / 图片',
  'The AI API provider in this app covers text and images'
)

function assertBaseUrl(provider: ModelProviderInstance): void {
  if (trimBaseUrl(provider.baseUrl) !== AIAPI_NETWORK_DEFAULT_BASE_URL) throw fail(E_BASE_URL)
}

function createClient(provider: ModelProviderInstance, timeoutMs?: number): AxiosInstance {
  assertBaseUrl(provider)
  return createProviderHttpClient(provider, timeoutMs)
}

/** An error body in the API's own shape is a clear refusal; a lost connection or a gateway page is not */
function isClearRefusal(err: unknown): boolean {
  return axios.isAxiosError(err) && Boolean(err.response?.data?.error?.type)
}

export function buildAiApiImageBody(
  modelId: string,
  input: GenerateImageInput
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: modelId,
    prompt: rewriteAtMentionsForImagePrompt(input.prompt),
    response_format: 'b64_json'
  }
  if (input.aspectRatio) body.aspect_ratio = input.aspectRatio
  if (input.resolution) body.resolution = input.resolution
  if (input.quality && input.quality !== 'auto') body.quality = input.quality
  if (input.outputFormat) body.output_format = input.outputFormat.trim().toLowerCase()
  const refs = (input.inputReferences ?? []).map((ref) => ref.trim()).filter(Boolean)
  if (refs.length) body.image = refs
  else if (input.n && input.n > 1) body.n = Math.floor(input.n)
  return body
}

export const aiApiNetworkAdapter: ModelProviderAdapter = {
  kind: 'aiapi-network',

  async assertAuth(provider) {
    if (!provider.apiKey.trim()) throw fail(PROVIDER_ERRORS.missingApiKey)
    const client = createClient(provider)
    try {
      await client.get('/models', { timeout: 20_000 })
    } catch (err) {
      const detail = formatAuthError(await readHttpError(err), provider)
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        throw fail(PROVIDER_ERRORS.invalidApiKeyListModels, { detail })
      }
      throw fail(PROVIDER_ERRORS.connectionTestFailed, { detail })
    }
  },

  async fetchCatalog(provider, modality): Promise<CatalogModel[]> {
    if (modality !== 'text' && modality !== 'image') return []
    const client = createClient(provider)
    try {
      const { data } = await client.get<{ data?: AiApiModel[] }>('/models')
      const rows = (data.data ?? []).filter((model) => model.type === modality)
      if (modality === 'text') return textCatalogRows(rows)
      return rows.map(({ id, name }) => ({ id, name: name ?? id, modality }))
    } catch (err) {
      throw fail(PROVIDER_ERRORS.actionFailed, {
        action: 'listModels',
        detail: formatAuthError(await readHttpError(err), provider)
      })
    }
  },

  async generateText(provider, modelId, input) {
    assertBaseUrl(provider)
    return generateOpenAiCompatibleText(provider, modelId, input)
  },

  async generateImage(provider, modelId, input) {
    const client = createClient(provider, LONG_GENERATE_TIMEOUT_MS)
    const body = buildAiApiImageBody(modelId, input)
    try {
      const { data } = await client.post(
        body.image ? '/images/edits' : '/images/generations',
        body,
        SINGLE_ATTEMPT_REQUEST
      )
      return parseGeneratedImages(data, modelId)
    } catch (err) {
      if (isAppError(err)) throw err
      const detail = formatAuthError(await readHttpError(err), provider)
      if (!isClearRefusal(err)) throw fail(E_SUBMIT_UNCLEAR, { detail })
      throw fail(PROVIDER_ERRORS.actionFailed, { action: 'imageGenerate', detail })
    }
  },

  async submitVideo() {
    throw fail(E_UNSUPPORTED)
  },

  async pollVideo() {
    throw fail(E_UNSUPPORTED)
  },

  async generateSpeech() {
    throw fail(E_UNSUPPORTED)
  },

  async submitModel3d() {
    throw fail(PROVIDER_ERRORS.unsupported3d)
  },

  async pollModel3d() {
    throw fail(PROVIDER_ERRORS.unsupported3d)
  }
}
