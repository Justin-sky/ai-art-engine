import axios from 'axios'
import type {
  CatalogModel,
  GenerateImageInput,
  GenerateImageResult,
  ModelModality,
  ModelProviderInstance
} from '@shared/modelProvider'
import type {
  CustomHttpFieldSource,
  CustomHttpFieldSpec,
  CustomHttpProfile,
  CustomHttpRequestSpec,
  CustomHttpResponseSpec
} from '@shared/modelProviders/custom/httpProfile'
import { listCustomHttpProfileModels } from '@shared/modelProviders/custom/httpProfile'
import { defErrSimple, fail, isAppError } from '@shared/errors/appError'
import { PROVIDER_ERRORS } from '../catalog'
import {
  formatAuthError,
  LONG_GENERATE_TIMEOUT_MS,
  readHttpError,
  sleep,
  trimBaseUrl
} from '../http'

type FieldVariables = Partial<Record<CustomHttpFieldSource, unknown>>

const E_INVALID_REQUEST_PATH = defErrSimple(
  'provider.customHttp.invalidRequestPath',
  '请为提交和轮询请求填写相对于 Base URL 的路径，不要填写完整网址。',
  'Use paths relative to the Base URL for both submit and polling requests.'
)

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim())
}

function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === 'string') return !value.trim()
  if (Array.isArray(value)) return value.length === 0
  return false
}

function resolveFieldRawValue(spec: CustomHttpFieldSpec, vars: FieldVariables): unknown {
  if (spec.literal !== undefined) return spec.literal
  let raw = spec.from ? vars[spec.from] : undefined
  if (isEmptyValue(raw) && spec.default !== undefined) raw = spec.default
  return raw
}

function matchesOmitValue(
  value: unknown,
  values: NonNullable<CustomHttpFieldSpec['omitIfValues']>
): boolean {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    return false
  }
  return values.some((item) => String(item) === String(value))
}

/**
 * Build request fields from a configured template.
 * Exported for unit tests; values stay primitive/array until encoding.
 */
function buildCustomHttpFields(
  spec: CustomHttpRequestSpec | undefined,
  vars: FieldVariables
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [name, field] of Object.entries(spec?.fields ?? {})) {
    let raw = resolveFieldRawValue(field, vars)
    if (field.omitIfEmpty && isEmptyValue(raw)) continue
    if (field.omitIfValues?.length && matchesOmitValue(raw, field.omitIfValues)) continue
    if (raw === undefined || raw === null) continue

    if (field.onlyHttpUrls) {
      const urls = Array.isArray(raw) ? raw : [raw]
      if (urls.some((url) => typeof url !== 'string' || !isHttpUrl(url))) {
        throw fail(PROVIDER_ERRORS.customHttpReferenceUnsupported)
      }
    }

    if (field.transform && typeof raw === 'string') {
      raw = field.transform === 'lowercase' ? raw.toLowerCase() : raw.toUpperCase()
    }

    if (field.encode === 'json') {
      out[name] = JSON.stringify(raw)
    } else if (Array.isArray(raw)) {
      out[name] = raw.map((item) => String(item)).join(',')
    } else {
      out[name] = raw
    }
  }
  return out
}

function readCustomHttpPath(payload: unknown, path: string): unknown {
  if (!path.trim()) return payload
  let current: unknown = payload
  for (const segment of path.split('.')) {
    if (current === null || current === undefined) return undefined
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(segment)) return undefined
      current = current[Number(segment)]
      continue
    }
    if (typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

function toDisplayText(value: unknown, key: string): string {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')
    return ''
  // Never serialize the entire response. An upstream error may echo request credentials.
  const text = String(value).trim()
  return (key ? text.split(key).join('***') : text)
    .replace(/\b(?:Bearer|Basic)\s+\S+/gi, '***')
    .replace(/([?&](?:key|api[_-]?key|token|access_token)=)[^&\s]+/gi, '$1***')
    .slice(0, 512)
}

function assertCustomHttpSuccess(
  payload: unknown,
  key: string,
  response?: CustomHttpResponseSpec
): void {
  if (!response?.successPath) return
  const value = readCustomHttpPath(payload, response.successPath)
  if (
    response.successValue !== undefined &&
    (value === undefined || String(value) !== String(response.successValue))
  ) {
    const code =
      (response.errorCodePath &&
        toDisplayText(readCustomHttpPath(payload, response.errorCodePath), key)) ||
      toDisplayText(value, key) ||
      'unknown'
    const message =
      (response.errorMessagePath &&
        toDisplayText(readCustomHttpPath(payload, response.errorMessagePath), key)) ||
      'unknown error'
    throw fail(PROVIDER_ERRORS.customHttpApiError, { code, message })
  }
}

function buildAuthHeaders(
  provider: ModelProviderInstance,
  profile: CustomHttpProfile,
  encoding: 'json' | 'form'
): Record<string, string> {
  const headerName = profile.auth?.header?.trim() || 'Authorization'
  const scheme = profile.auth?.scheme !== undefined ? profile.auth.scheme.trim() : 'Bearer'
  const key = provider.apiKey.trim()
  const token = scheme ? `${scheme} ${key}` : key
  return {
    [headerName]: token,
    'Content-Type': encoding === 'form' ? 'application/x-www-form-urlencoded' : 'application/json'
  }
}

function requireValidBaseUrl(provider: ModelProviderInstance): string {
  const base = provider.baseUrl.trim()
  if (!base) throw fail(PROVIDER_ERRORS.customHttpMissingBaseUrl)
  try {
    const parsed = new URL(base)
    if (!isHttpUrl(base) || parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error('invalid base URL')
    }
    return trimBaseUrl(parsed.href)
  } catch {
    throw fail(PROVIDER_ERRORS.customHttpInvalidBaseUrl, { url: '***' })
  }
}

function validateCustomHttpEndpoint(provider: ModelProviderInstance) {
  const baseURL = requireValidBaseUrl(provider)
  const key = provider.apiKey.trim()
  if (!key) throw fail(PROVIDER_ERRORS.missingApiKey)
  const profile = provider.customHttp
  if (!profile) throw fail(PROVIDER_ERRORS.customHttpMissingProfile)
  const image = profile.image
  if (!image) throw fail(PROVIDER_ERRORS.customHttpMissingImageConfig)
  // Check both paths before submitting a billable job, including profiles pasted as JSON.
  for (const { path } of [image.submit, image.query]) {
    if (
      !path ||
      path !== path.trim() ||
      /^[a-z][a-z\d+.-]*:/i.test(path) ||
      path.startsWith('//') ||
      /[\\\p{Cc}]/u.test(path) ||
      new URL(path, baseURL).origin !== new URL(baseURL).origin
    ) {
      throw fail(E_INVALID_REQUEST_PATH)
    }
  }
  return { baseURL, key, profile, image }
}

export async function assertCustomHttpAuth(provider: ModelProviderInstance): Promise<void> {
  validateCustomHttpEndpoint(provider)
}

export async function listCustomHttpCatalogModels(
  provider: ModelProviderInstance,
  modality: ModelModality
): Promise<CatalogModel[]> {
  if (modality !== 'image') return []
  return listCustomHttpProfileModels(provider.customHttp, modality)
}

async function sendCustomHttpStep(
  client: ReturnType<typeof axios.create>,
  provider: ModelProviderInstance,
  profile: CustomHttpProfile,
  spec: CustomHttpRequestSpec,
  vars: FieldVariables
): Promise<unknown> {
  const method = spec.method ?? 'POST'
  const encoding = spec.encoding ?? 'json'
  const fields = buildCustomHttpFields(spec, vars)
  const headers = buildAuthHeaders(provider, profile, encoding)

  if (method === 'GET') {
    const { data } = await client.get(spec.path, { params: fields, headers })
    return data
  }

  let body: unknown = fields
  if (encoding === 'form') {
    const form = new URLSearchParams()
    for (const [key, value] of Object.entries(fields)) {
      form.set(key, typeof value === 'string' ? value : String(value))
    }
    body = form.toString()
  }
  const { data } = await client.post(spec.path, body, { headers })
  return data
}

function normalizeResultUrls(raw: unknown): string[] {
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    return trimmed ? [trimmed] : []
  }
  if (!Array.isArray(raw)) return []
  return raw.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
}

async function executeCustomHttpImage(
  provider: ModelProviderInstance,
  modelId: string,
  input: GenerateImageInput
): Promise<GenerateImageResult> {
  const { baseURL, key, profile, image } = validateCustomHttpEndpoint(provider)
  const client = axios.create({
    baseURL,
    allowAbsoluteUrls: false,
    // Custom authentication headers may otherwise be forwarded to a redirect target.
    maxRedirects: 0,
    timeout: LONG_GENERATE_TIMEOUT_MS
  })
  const vars: FieldVariables = {
    prompt: input.prompt.trim(),
    model: modelId,
    resolution: input.resolution,
    aspectRatio: input.aspectRatio,
    quality: input.quality,
    outputFormat: input.outputFormat,
    n: input.n,
    seed: input.seed,
    inputReferences: input.inputReferences
  }

  const submitPayload = await sendCustomHttpStep(client, provider, profile, image.submit, vars)
  assertCustomHttpSuccess(submitPayload, key, profile.response)
  const taskIdRaw = readCustomHttpPath(submitPayload, image.taskIdPath)
  const taskId =
    typeof taskIdRaw === 'string' || typeof taskIdRaw === 'number' ? String(taskIdRaw).trim() : ''
  if (!taskId) throw fail(PROVIDER_ERRORS.noImageTaskId)

  const pollIntervalMs = image.pollIntervalMs ?? 2_000
  const maxAttempts = image.maxAttempts ?? 300
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await sleep(pollIntervalMs)
    const queryPayload = await sendCustomHttpStep(client, provider, profile, image.query, {
      ...vars,
      taskId
    })
    assertCustomHttpSuccess(queryPayload, key, profile.response)
    const urls = normalizeResultUrls(readCustomHttpPath(queryPayload, image.resultUrlsPath))
    if (urls.length) return { images: urls, model: modelId }
  }
  throw fail(PROVIDER_ERRORS.imageTimeout)
}

export async function generateCustomHttpImage(
  provider: ModelProviderInstance,
  modelId: string,
  input: GenerateImageInput
): Promise<GenerateImageResult> {
  try {
    return await executeCustomHttpImage(provider, modelId, input)
  } catch (err) {
    if (isAppError(err)) throw err
    throw fail(PROVIDER_ERRORS.actionFailed, {
      action: 'imageGenerate',
      detail: formatAuthError(
        toDisplayText(await readHttpError(err), provider.apiKey.trim()),
        provider
      )
    })
  }
}
