import type { CatalogModel, ModelModality } from '../../modelProvider'

/**
 * Data-driven HTTP profile for the generic "http" custom provider style.
 *
 * The whole protocol lives in the persisted provider config (`provider.customHttp`):
 * request paths/methods/encodings/field mappings, response extraction paths,
 * polling settings and the static model catalog. No vendor-specific endpoint,
 * field name or model id belongs in source code.
 */

export type CustomHttpFieldSource =
  | 'prompt'
  | 'model'
  | 'resolution'
  | 'aspectRatio'
  | 'quality'
  | 'outputFormat'
  | 'n'
  | 'seed'
  | 'taskId'
  | 'inputReferences'

const FIELD_SOURCES: ReadonlySet<string> = new Set([
  'prompt',
  'model',
  'resolution',
  'aspectRatio',
  'quality',
  'outputFormat',
  'n',
  'seed',
  'taskId',
  'inputReferences'
])

export type CustomHttpPrimitive = string | number | boolean

export interface CustomHttpFieldSpec {
  from?: CustomHttpFieldSource
  literal?: CustomHttpPrimitive
  default?: CustomHttpPrimitive
  encode?: 'plain' | 'json'
  transform?: 'lowercase' | 'uppercase'
  omitIfEmpty?: boolean
  omitIfValues?: CustomHttpPrimitive[]
  onlyHttpUrls?: boolean
}

export interface CustomHttpRequestSpec {
  method?: 'GET' | 'POST'
  path: string
  encoding?: 'json' | 'form'
  fields?: Record<string, CustomHttpFieldSpec>
}

export interface CustomHttpResponseSpec {
  successPath?: string
  successValue?: CustomHttpPrimitive
  errorCodePath?: string
  errorMessagePath?: string
}

export interface CustomHttpImageSpec {
  submit: CustomHttpRequestSpec
  query: CustomHttpRequestSpec
  taskIdPath: string
  resultUrlsPath: string
  pollIntervalMs?: number
  maxAttempts?: number
}

export interface CustomHttpProfileModel {
  id: string
  name?: string
  capabilities?: Record<string, unknown>
}

export interface CustomHttpProfile {
  modalities?: ModelModality[]
  models?: CustomHttpProfileModel[]
  auth?: {
    header?: string
    scheme?: string
  }
  response?: CustomHttpResponseSpec
  image?: CustomHttpImageSpec
}

const SUPPORTED_MODALITIES: ReadonlySet<string> = new Set(['image'])

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function asPrimitive(value: unknown): CustomHttpPrimitive | undefined {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  return undefined
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed || undefined
}

function asPositiveInt(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n <= 0) return undefined
  return Math.floor(n)
}

function normalizeFieldSpec(raw: unknown): CustomHttpFieldSpec | null {
  const obj = asRecord(raw)
  if (!obj) return null
  const spec: CustomHttpFieldSpec = {}
  if (typeof obj.from === 'string' && FIELD_SOURCES.has(obj.from)) {
    spec.from = obj.from as CustomHttpFieldSource
  }
  const literal = asPrimitive(obj.literal)
  if (literal !== undefined) spec.literal = literal
  const defaultValue = asPrimitive(obj.default)
  if (defaultValue !== undefined) spec.default = defaultValue
  if (obj.encode === 'json' || obj.encode === 'plain') spec.encode = obj.encode
  if (obj.transform === 'lowercase' || obj.transform === 'uppercase') {
    spec.transform = obj.transform
  }
  if (obj.omitIfEmpty === true) spec.omitIfEmpty = true
  if (Array.isArray(obj.omitIfValues)) {
    const values = obj.omitIfValues
      .map(asPrimitive)
      .filter((v): v is CustomHttpPrimitive => v !== undefined)
    if (values.length) spec.omitIfValues = values
  }
  if (obj.onlyHttpUrls === true) spec.onlyHttpUrls = true
  return Object.keys(spec).length ? spec : null
}

function normalizeFields(raw: unknown): Record<string, CustomHttpFieldSpec> | undefined {
  const obj = asRecord(raw)
  if (!obj) return undefined
  const out: Record<string, CustomHttpFieldSpec> = {}
  for (const [key, value] of Object.entries(obj)) {
    const name = key.trim()
    if (!name) continue
    const spec = normalizeFieldSpec(value)
    if (spec) out[name] = spec
  }
  return Object.keys(out).length ? out : undefined
}

function normalizeRequestSpec(raw: unknown): CustomHttpRequestSpec | null {
  const obj = asRecord(raw)
  if (!obj) return null
  const path = asNonEmptyString(obj.path)
  if (!path) return null
  const methodRaw = typeof obj.method === 'string' ? obj.method.trim().toUpperCase() : ''
  const method: 'GET' | 'POST' = methodRaw === 'GET' ? 'GET' : 'POST'
  const encoding: 'json' | 'form' = obj.encoding === 'form' ? 'form' : 'json'
  const fields = normalizeFields(obj.fields)
  return {
    method,
    path,
    encoding,
    ...(fields ? { fields } : {})
  }
}

function normalizeResponseSpec(raw: unknown): CustomHttpResponseSpec | undefined {
  const obj = asRecord(raw)
  if (!obj) return undefined
  const out: CustomHttpResponseSpec = {}
  const successPath = asNonEmptyString(obj.successPath)
  if (successPath) out.successPath = successPath
  const successValue = asPrimitive(obj.successValue)
  if (successValue !== undefined) out.successValue = successValue
  const errorCodePath = asNonEmptyString(obj.errorCodePath)
  if (errorCodePath) out.errorCodePath = errorCodePath
  const errorMessagePath = asNonEmptyString(obj.errorMessagePath)
  if (errorMessagePath) out.errorMessagePath = errorMessagePath
  return Object.keys(out).length ? out : undefined
}

function normalizeImageSpec(raw: unknown): CustomHttpImageSpec | undefined {
  const obj = asRecord(raw)
  if (!obj) return undefined
  const submit = normalizeRequestSpec(obj.submit)
  const query = normalizeRequestSpec(obj.query)
  const taskIdPath = asNonEmptyString(obj.taskIdPath)
  const resultUrlsPath = asNonEmptyString(obj.resultUrlsPath)
  if (!submit || !query || !taskIdPath || !resultUrlsPath) return undefined
  const pollIntervalMs = asPositiveInt(obj.pollIntervalMs)
  const maxAttempts = asPositiveInt(obj.maxAttempts)
  return {
    submit,
    query,
    taskIdPath,
    resultUrlsPath,
    ...(pollIntervalMs ? { pollIntervalMs } : {}),
    ...(maxAttempts ? { maxAttempts } : {})
  }
}

function normalizeModels(raw: unknown): CustomHttpProfileModel[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const models: CustomHttpProfileModel[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const obj = asRecord(item)
    if (!obj) continue
    const id = asNonEmptyString(obj.id)
    if (!id || seen.has(id)) continue
    seen.add(id)
    const name = asNonEmptyString(obj.name) ?? id
    const caps = asRecord(obj.capabilities)
    models.push({
      id,
      name,
      ...(caps ? { capabilities: { ...caps } } : {})
    })
  }
  return models.length ? models : undefined
}

export function normalizeCustomHttpProfile(raw: unknown): CustomHttpProfile | undefined {
  const obj = asRecord(raw)
  if (!obj) return undefined
  const out: CustomHttpProfile = {}

  if (Array.isArray(obj.modalities)) {
    const modalities: ModelModality[] = []
    for (const item of obj.modalities) {
      if (
        typeof item === 'string' &&
        SUPPORTED_MODALITIES.has(item) &&
        !modalities.includes(item as ModelModality)
      ) {
        modalities.push(item as ModelModality)
      }
    }
    out.modalities = modalities
  }

  const models = normalizeModels(obj.models)
  if (models) out.models = models

  const auth = asRecord(obj.auth)
  if (auth) {
    const normalizedAuth: NonNullable<CustomHttpProfile['auth']> = {}
    const header = asNonEmptyString(auth.header)
    if (header) normalizedAuth.header = header
    if (typeof auth.scheme === 'string') normalizedAuth.scheme = auth.scheme.trim()
    if (Object.keys(normalizedAuth).length) out.auth = normalizedAuth
  }

  const response = normalizeResponseSpec(obj.response)
  if (response) out.response = response

  const image = normalizeImageSpec(obj.image)
  if (image) out.image = image

  return Object.keys(out).length ? out : undefined
}

export function resolveCustomHttpProfileModalities(profile?: CustomHttpProfile): ModelModality[] {
  if (!profile) return ['image']
  if (!profile.modalities) return ['image']
  return profile.modalities.filter((m) => SUPPORTED_MODALITIES.has(m))
}

export function listCustomHttpProfileModels(
  profile: CustomHttpProfile | undefined,
  modality: ModelModality
): CatalogModel[] {
  if (modality !== 'image' || !profile?.models?.length) return []
  return profile.models.map((model) => ({
    id: model.id,
    name: model.name?.trim() || model.id,
    modality,
    ...(model.capabilities ? { capabilities: { ...model.capabilities } } : {})
  }))
}

export function resolveCustomHttpProfileCapabilities(
  profile: CustomHttpProfile | undefined,
  modelId: string,
  modality: ModelModality
): Record<string, unknown> | undefined {
  if (modality !== 'image' || !profile?.models?.length) return undefined
  const id = modelId.trim()
  const entry = profile.models.find((model) => model.id === id)
  return entry?.capabilities ? { ...entry.capabilities } : undefined
}
