import type {
  CustomHttpFieldSource,
  CustomHttpFieldSpec,
  CustomHttpImageSpec,
  CustomHttpPrimitive,
  CustomHttpProfile,
  CustomHttpProfileModel,
  CustomHttpRequestSpec,
  CustomHttpResponseSpec
} from './httpProfile'
import { normalizeCustomHttpProfile } from './httpProfile'

/**
 * Form-friendly representation of the generic HTTP custom profile.
 *
 * The editor keeps a local draft and only persists a normalized, complete
 * profile on save. Helpers here are pure so they can be unit-tested without
 * mounting the renderer component.
 */

export const CUSTOM_HTTP_FIELD_SOURCES: readonly CustomHttpFieldSource[] = [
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
]

export interface CustomHttpFieldDraft {
  key: string
  name: string
  from: CustomHttpFieldSource | ''
  literalText: string
  defaultText: string
  encode: 'plain' | 'json' | ''
  transform: 'lowercase' | 'uppercase' | ''
  omitIfEmpty: boolean
  omitIfValuesText: string
  onlyHttpUrls: boolean
}

export interface CustomHttpRequestDraft {
  method: 'GET' | 'POST'
  path: string
  encoding: 'json' | 'form'
  fields: CustomHttpFieldDraft[]
}

export interface CustomHttpModelDraft {
  key: string
  id: string
  name: string
  capabilitiesJson: string
}

export interface CustomHttpProfileDraft {
  imageEnabled: boolean
  authHeader: string
  authScheme: string
  successPath: string
  successValueText: string
  errorCodePath: string
  errorMessagePath: string
  submit: CustomHttpRequestDraft
  query: CustomHttpRequestDraft
  taskIdPath: string
  resultUrlsPath: string
  pollIntervalMsText: string
  maxAttemptsText: string
  models: CustomHttpModelDraft[]
}

export type CustomHttpDraftIssueCode =
  | 'missingSubmitPath'
  | 'missingQueryPath'
  | 'missingTaskIdPath'
  | 'missingResultUrlsPath'
  | 'missingFieldName'
  | 'fieldSourceConflict'
  | 'fieldEmpty'
  | 'missingModelId'
  | 'duplicateModelId'
  | 'invalidCapabilities'
  | 'invalidPollInterval'
  | 'invalidMaxAttempts'
  | 'invalidProfile'

export interface CustomHttpDraftIssue {
  code: CustomHttpDraftIssueCode
  section?: 'submit' | 'query'
  params?: Record<string, string | number>
}

export interface CustomHttpDraftBuildResult {
  profile?: CustomHttpProfile
  payload: CustomHttpProfile
  issues: CustomHttpDraftIssue[]
}

let rowKeySeq = 0

function nextRowKey(prefix: string): string {
  rowKeySeq += 1
  return `${prefix}-${rowKeySeq}`
}

export function parseCustomHttpPrimitiveInput(text: string): CustomHttpPrimitive | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed)
    if (Number.isFinite(n)) return n
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (typeof parsed === 'string') return parsed
    } catch {
      /* fall through to plain text */
    }
  }
  return trimmed
}

export function formatCustomHttpPrimitiveInput(value: CustomHttpPrimitive | undefined): string {
  if (value === undefined) return ''
  if (typeof value === 'string') {
    return parseCustomHttpPrimitiveInput(value) === value ? value : JSON.stringify(value)
  }
  return String(value)
}

export function parseCustomHttpPrimitiveListInput(text: string): CustomHttpPrimitive[] {
  const trimmed = text.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is CustomHttpPrimitive =>
            typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
        )
      }
    } catch {
      /* fall through to comma-separated parsing */
    }
  }
  return trimmed
    .split(',')
    .map((item) => parseCustomHttpPrimitiveInput(item))
    .filter((item): item is CustomHttpPrimitive => item !== undefined)
}

export function formatCustomHttpPrimitiveListInput(
  values: CustomHttpPrimitive[] | undefined
): string {
  if (!values?.length) return ''
  const needsJson = values.some(
    (item) =>
      typeof item === 'string' && (item.includes(',') || item.includes('[') || item !== item.trim())
  )
  if (needsJson) return JSON.stringify(values)
  return values.map((item) => formatCustomHttpPrimitiveInput(item)).join(', ')
}

function parsePositiveIntegerText(text: string): number | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  if (!/^\d+$/.test(trimmed)) return undefined
  const n = Number(trimmed)
  if (!Number.isFinite(n) || n <= 0) return undefined
  return Math.floor(n)
}

function requestDraftFromSpec(spec: CustomHttpRequestSpec | undefined): CustomHttpRequestDraft {
  const fields: CustomHttpFieldDraft[] = Object.entries(spec?.fields ?? {}).map(
    ([name, field]) => ({
      key: nextRowKey('field'),
      name,
      from: field.from ?? '',
      literalText: formatCustomHttpPrimitiveInput(field.literal),
      defaultText: formatCustomHttpPrimitiveInput(field.default),
      encode: field.encode ?? '',
      transform: field.transform ?? '',
      omitIfEmpty: field.omitIfEmpty === true,
      omitIfValuesText: formatCustomHttpPrimitiveListInput(field.omitIfValues),
      onlyHttpUrls: field.onlyHttpUrls === true
    })
  )
  return {
    method: spec?.method ?? 'POST',
    path: spec?.path ?? '',
    encoding: spec?.encoding ?? 'json',
    fields
  }
}

export function createCustomHttpProfileDraft(profile?: CustomHttpProfile): CustomHttpProfileDraft {
  const response = profile?.response
  const image = profile?.image
  return {
    imageEnabled: profile?.modalities ? profile.modalities.includes('image') : true,
    authHeader: profile?.auth?.header ?? 'Authorization',
    authScheme: profile?.auth?.scheme !== undefined ? profile.auth.scheme : 'Bearer',
    successPath: response?.successPath ?? '',
    successValueText: formatCustomHttpPrimitiveInput(response?.successValue),
    errorCodePath: response?.errorCodePath ?? '',
    errorMessagePath: response?.errorMessagePath ?? '',
    submit: requestDraftFromSpec(image?.submit),
    query: requestDraftFromSpec(image?.query),
    taskIdPath: image?.taskIdPath ?? '',
    resultUrlsPath: image?.resultUrlsPath ?? '',
    pollIntervalMsText: image?.pollIntervalMs !== undefined ? String(image.pollIntervalMs) : '',
    maxAttemptsText: image?.maxAttempts !== undefined ? String(image.maxAttempts) : '',
    models: (profile?.models ?? []).map((model) => ({
      key: nextRowKey('model'),
      id: model.id,
      name: model.name && model.name !== model.id ? model.name : '',
      capabilitiesJson: model.capabilities ? JSON.stringify(model.capabilities, null, 2) : ''
    }))
  }
}

export function createEmptyCustomHttpFieldDraft(): CustomHttpFieldDraft {
  return {
    key: nextRowKey('field'),
    name: '',
    from: '',
    literalText: '',
    defaultText: '',
    encode: '',
    transform: '',
    omitIfEmpty: false,
    omitIfValuesText: '',
    onlyHttpUrls: false
  }
}

export function createEmptyCustomHttpModelDraft(): CustomHttpModelDraft {
  return {
    key: nextRowKey('model'),
    id: '',
    name: '',
    capabilitiesJson: ''
  }
}

function fieldDraftToSpec(field: CustomHttpFieldDraft): CustomHttpFieldSpec {
  const spec: CustomHttpFieldSpec = {}
  if (field.from) spec.from = field.from
  const literal = parseCustomHttpPrimitiveInput(field.literalText)
  if (literal !== undefined) spec.literal = literal
  const defaultValue = parseCustomHttpPrimitiveInput(field.defaultText)
  if (defaultValue !== undefined) spec.default = defaultValue
  if (field.encode) spec.encode = field.encode
  if (field.transform) spec.transform = field.transform
  if (field.omitIfEmpty) spec.omitIfEmpty = true
  const omitIfValues = parseCustomHttpPrimitiveListInput(field.omitIfValuesText)
  if (omitIfValues.length) spec.omitIfValues = omitIfValues
  if (field.onlyHttpUrls) spec.onlyHttpUrls = true
  return spec
}

function requestDraftToSpec(request: CustomHttpRequestDraft): CustomHttpRequestSpec {
  const fields: Record<string, CustomHttpFieldSpec> = {}
  for (const field of request.fields) {
    const name = field.name.trim()
    if (!name) continue
    fields[name] = fieldDraftToSpec(field)
  }
  return {
    method: request.method,
    path: request.path.trim(),
    encoding: request.encoding,
    fields
  }
}

function parseCapabilitiesJson(text: string): {
  capabilities?: Record<string, unknown>
  invalid: boolean
} {
  const trimmed = text.trim()
  if (!trimmed) return { invalid: false }
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { invalid: true }
    }
    return { capabilities: parsed as Record<string, unknown>, invalid: false }
  } catch {
    return { invalid: true }
  }
}

function modelsDraftToPayload(models: CustomHttpModelDraft[]): CustomHttpProfileModel[] {
  const out: CustomHttpProfileModel[] = []
  const seen = new Set<string>()
  for (const model of models) {
    const id = model.id.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    const name = model.name.trim() || id
    const caps = parseCapabilitiesJson(model.capabilitiesJson)
    out.push({
      id,
      name,
      ...(caps.capabilities ? { capabilities: caps.capabilities } : {})
    })
  }
  return out
}

/**
 * Best-effort profile payload used for JSON mode and the request preview.
 * It keeps incomplete values so the JSON view can still be edited; saving
 * runs `buildCustomHttpProfileFromDraft` instead.
 */
export function customHttpDraftToPayload(draft: CustomHttpProfileDraft): CustomHttpProfile {
  const header = draft.authHeader.trim()
  const scheme = draft.authScheme.trim()
  const auth: NonNullable<CustomHttpProfile['auth']> = {}
  if (header) auth.header = header
  auth.scheme = scheme

  const response: CustomHttpResponseSpec = {}
  const successPath = draft.successPath.trim()
  if (successPath) response.successPath = successPath
  const successValue = parseCustomHttpPrimitiveInput(draft.successValueText)
  if (successValue !== undefined) response.successValue = successValue
  const errorCodePath = draft.errorCodePath.trim()
  if (errorCodePath) response.errorCodePath = errorCodePath
  const errorMessagePath = draft.errorMessagePath.trim()
  if (errorMessagePath) response.errorMessagePath = errorMessagePath

  const image: CustomHttpImageSpec = {
    submit: requestDraftToSpec(draft.submit),
    query: requestDraftToSpec(draft.query),
    taskIdPath: draft.taskIdPath.trim(),
    resultUrlsPath: draft.resultUrlsPath.trim()
  }
  const pollIntervalMs = parsePositiveIntegerText(draft.pollIntervalMsText)
  if (pollIntervalMs !== undefined) image.pollIntervalMs = pollIntervalMs
  const maxAttempts = parsePositiveIntegerText(draft.maxAttemptsText)
  if (maxAttempts !== undefined) image.maxAttempts = maxAttempts

  const models = modelsDraftToPayload(draft.models)

  return {
    modalities: draft.imageEnabled ? ['image'] : [],
    ...(models.length ? { models } : {}),
    ...(header || scheme ? { auth } : {}),
    ...(Object.keys(response).length ? { response } : {}),
    image
  }
}

function validateRequestFields(
  request: CustomHttpRequestDraft,
  section: 'submit' | 'query',
  issues: CustomHttpDraftIssue[]
): void {
  request.fields.forEach((field, index) => {
    const name = field.name.trim()
    const row = index + 1
    if (!name) {
      issues.push({ code: 'missingFieldName', section, params: { row } })
      return
    }
    const literal = parseCustomHttpPrimitiveInput(field.literalText)
    const defaultValue = parseCustomHttpPrimitiveInput(field.defaultText)
    if (field.from && literal !== undefined) {
      issues.push({
        code: 'fieldSourceConflict',
        section,
        params: { name, row }
      })
    } else if (!field.from && literal === undefined && defaultValue === undefined) {
      issues.push({ code: 'fieldEmpty', section, params: { name, row } })
    }
  })
}

export function buildCustomHttpProfileFromDraft(
  draft: CustomHttpProfileDraft
): CustomHttpDraftBuildResult {
  const issues: CustomHttpDraftIssue[] = []
  if (!draft.submit.path.trim()) issues.push({ code: 'missingSubmitPath' })
  if (!draft.query.path.trim()) issues.push({ code: 'missingQueryPath' })
  if (!draft.taskIdPath.trim()) issues.push({ code: 'missingTaskIdPath' })
  if (!draft.resultUrlsPath.trim()) issues.push({ code: 'missingResultUrlsPath' })

  validateRequestFields(draft.submit, 'submit', issues)
  validateRequestFields(draft.query, 'query', issues)

  if (draft.pollIntervalMsText.trim() && !parsePositiveIntegerText(draft.pollIntervalMsText)) {
    issues.push({ code: 'invalidPollInterval' })
  }
  if (draft.maxAttemptsText.trim() && !parsePositiveIntegerText(draft.maxAttemptsText)) {
    issues.push({ code: 'invalidMaxAttempts' })
  }

  const seenModelIds = new Set<string>()
  draft.models.forEach((model, index) => {
    const id = model.id.trim()
    const row = index + 1
    if (!id) {
      issues.push({ code: 'missingModelId', params: { row } })
      return
    }
    if (seenModelIds.has(id)) {
      issues.push({ code: 'duplicateModelId', params: { id } })
      return
    }
    seenModelIds.add(id)
    if (parseCapabilitiesJson(model.capabilitiesJson).invalid) {
      issues.push({ code: 'invalidCapabilities', params: { id } })
    }
  })

  const payload = customHttpDraftToPayload(draft)
  const normalized = normalizeCustomHttpProfile(payload)
  if (!normalized?.image && issues.length === 0) {
    issues.push({ code: 'invalidProfile' })
  }
  return {
    payload,
    issues,
    ...(issues.length === 0 && normalized ? { profile: normalized } : {})
  }
}

export function customHttpProfileToJson(profile: CustomHttpProfile): string {
  return JSON.stringify(profile, null, 2)
}

export interface CustomHttpProfileJsonParseResult {
  profile?: CustomHttpProfile
  error?: 'invalidJson' | 'invalidProfile'
  detail?: string
}

export function parseCustomHttpProfileJson(text: string): CustomHttpProfileJsonParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    return { error: 'invalidJson', detail: err instanceof Error ? err.message : String(err) }
  }
  const normalized = normalizeCustomHttpProfile(raw)
  if (!normalized?.image) return { error: 'invalidProfile' }
  return { profile: normalized }
}

export const CUSTOM_HTTP_SAMPLE_VARIABLES: Record<CustomHttpFieldSource, unknown> = {
  prompt: 'A cat sitting on a windowsill',
  model: 'demo-model',
  resolution: '1024x1024',
  aspectRatio: '1:1',
  quality: 'standard',
  outputFormat: 'png',
  n: 1,
  seed: 42,
  taskId: 'task-demo-123',
  inputReferences: ['https://example.com/reference.png']
}

function isEmptyPreviewValue(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === 'string') return !value.trim()
  if (Array.isArray(value)) return value.length === 0
  return false
}

/** Mirrors the engine's field mapping for an offline request preview. */
export function previewCustomHttpRequestFields(
  request: CustomHttpRequestSpec | undefined,
  variables: Partial<Record<CustomHttpFieldSource, unknown>> = CUSTOM_HTTP_SAMPLE_VARIABLES
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [name, field] of Object.entries(request?.fields ?? {})) {
    let raw: unknown
    if (field.literal !== undefined) raw = field.literal
    else {
      raw = field.from ? variables[field.from] : undefined
      if (isEmptyPreviewValue(raw) && field.default !== undefined) raw = field.default
    }
    if (field.omitIfEmpty && isEmptyPreviewValue(raw)) continue
    if (
      field.omitIfValues?.length &&
      (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') &&
      field.omitIfValues.some((item) => String(item) === String(raw))
    ) {
      continue
    }
    if (raw === undefined || raw === null) continue
    if (field.transform && typeof raw === 'string') {
      raw = field.transform === 'lowercase' ? raw.toLowerCase() : raw.toUpperCase()
    }
    if (field.encode === 'json') out[name] = JSON.stringify(raw)
    else if (Array.isArray(raw)) out[name] = raw.map((item) => String(item)).join(',')
    else out[name] = raw
  }
  return out
}

export interface CustomHttpProfileSummary {
  configured: boolean
  submitMethod: string
  submitPath: string
  queryMethod: string
  queryPath: string
  modelCount: number
}

export function summarizeCustomHttpProfile(
  profile: CustomHttpProfile | undefined
): CustomHttpProfileSummary {
  const submit = profile?.image?.submit
  const query = profile?.image?.query
  return {
    configured: Boolean(profile?.image),
    submitMethod: submit?.method ?? 'POST',
    submitPath: submit?.path ?? '',
    queryMethod: query?.method ?? 'POST',
    queryPath: query?.path ?? '',
    modelCount: profile?.models?.length ?? 0
  }
}
