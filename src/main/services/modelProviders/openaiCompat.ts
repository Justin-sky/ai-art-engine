import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { inspect } from 'util'
import type {
  GenerateImageInput,
  GenerateImageResult,
  GenerateMusicInput,
  GenerateMusicResult,
  GenerateSpeechInput,
  GenerateSpeechResult,
  GenerateTextInput,
  GenerateTextResult,
  GenerateTextToolCall,
  ModelProviderInstance
} from '@shared/modelProvider'
import { buildOpenRouterMusicInput } from '@shared/modelProviders/openrouter/music'
import { isVolcengineArkProvider } from '@shared/modelProvider'
import {
  isKnownVoicelessTtsModel,
  resolveOpenAiTtsVoice,
  supportsOpenAiTtsInstructions
} from '@shared/modelProviders/openai/ttsModels'
import { resolveOpenAiImageSize } from '@shared/modelProviders/openai/imageSize'
import {
  normalizeOpenAiTextModelId,
  OPENAI_CHAT_FALLBACK_MODELS
} from '@shared/modelProviders/openai/modelCapabilities'
import { b64JsonToImageDataUrl } from '@shared/media/imageMimeSniff'
import axios from 'axios'
import {
  authHeaders,
  createProviderHttpClient,
  formatAuthError,
  LONG_GENERATE_TIMEOUT_MS,
  readHttpError,
  sleep
} from './http'
import { PROVIDER_ERRORS } from './catalog'
import { fail, defErr, defErrSimple, formatBi } from '@shared/errors/appError'
import { rewriteAtMentionsForImagePrompt } from '@shared/modelProviders/imagePromptMentions'
import {
  parseVolcengineArkImageLayers,
  type VolcengineArkImageRow
} from '@shared/modelProviders/volcengineArk/layerDecomposition'
import { supportsNativeTransparentImageModel } from '@shared/graph/userPromptSchemes'
import { annotateProviderTarget } from '@shared/modelProviders/providerFailureDiagnostics'

// ── 本文件个性化错误条目 ──
/** 非 throw：多张参考图里有没发出去的，随结果回传给运行日志 */
const E_OPENAI_COMPAT_SINGLE_REFERENCE = defErr<{ model: string; dropped: number }>(
  'provider.openaiCompat.singleReference',
  ({ model, dropped }) =>
    `${model} 一次只提交 1 张参考图，另外 ${dropped} 张没有发送（提示词里 @2 及之后的指代不会被参考）`,
  ({ model, dropped }) =>
    `${model} accepts a single reference image per call; ${dropped} more were not sent (@2 and later references in the prompt have no effect)`
)

type ChatMessage = { role: string; content: unknown }

type ChatCompletionResponse = {
  choices?: Array<{
    finish_reason?: string | null
    message?: {
      content?: string | Array<{ type?: string; text?: string; content?: string }> | null
      reasoning_content?: string | null
      reasoning?: string | null
      refusal?: string | null
      tool_calls?: Array<{
        function?: { name?: string; arguments?: string | Record<string, unknown> }
      }>
    }
    /** 少数兼容实现把正文放在 choice.text */
    text?: string | null
  }>
  model?: string
}

type ChatCompletionStreamChunk = {
  model?: string
  choices?: Array<{
    finish_reason?: string | null
    delta?: {
      content?: string | null
      reasoning_content?: string | null
      reasoning?: string | null
      tool_calls?: Array<{
        index?: number
        id?: string
        type?: string
        function?: { name?: string; arguments?: string }
      }>
    }
    /** 部分兼容端点会把流式文本放在 choice.text */
    text?: string | null
  }>
}

// ── 本文件错误条目（catalog 未覆盖的个性文案）──
const E_EMPTY_CHAT_TEXT = defErrSimple(
  'provider.openai-compat.empty-chat-text',
  '模型未返回文本内容。可能原因：思考模型只产出了内部推理字段、响应走了 tool_calls、或 choices 为空。请换普通 chat 文本模型重试，并确认接入点支持 /chat/completions。',
  'The model returned no text content. Possible causes: a reasoning model only produced internal reasoning fields, the response took tool_calls, or choices was empty. Try a regular chat text model and confirm the endpoint supports /chat/completions.'
)

const E_CHAT_REFUSAL = defErr<{ refusal: string }>(
  'provider.openai-compat.chat-refused',
  ({ refusal }) => `模型拒绝回答：${refusal}`,
  ({ refusal }) => `The model refused to answer: ${refusal}`
)

const E_TOS_OPENROUTER_DENIED = defErrSimple(
  'provider.openai-compat.tos-openrouter-denied',
  'OpenRouter 拒绝了该请求（provider Terms of Service / 数据策略）。' +
    '常见原因：隐私设置未允许该上游供应商（如 OpenAI），或账号对 openai/* 路由受限。' +
    '请到 https://openrouter.ai/settings/privacy 调整 Provider 与数据策略后重试；' +
    '也可改用非 OpenAI 文本模型，或换用方舟 / 通义等国内文本接入点。',
  'OpenRouter rejected this request (provider Terms of Service / data policy). ' +
    'Common causes: privacy settings do not allow the upstream provider (e.g. OpenAI), or your account restricts openai/* routes. ' +
    'Adjust providers and data policy at https://openrouter.ai/settings/privacy and retry; ' +
    'or switch to a non-OpenAI text model or a domestic endpoint such as Volcengine Ark / Qwen.'
)

const E_TOS_UPSTREAM_DENIED = defErrSimple(
  'provider.openai-compat.tos-upstream-denied',
  '上游模型提供商拒绝了该请求（Terms of Service / 内容或路由策略）。' +
    '请换一个文本模型重试，或检查该提供商控制台的隐私、区域与模型访问权限。',
  'The upstream model provider rejected this request (Terms of Service / content or routing policy). ' +
    'Try another text model, or check privacy, region and model access settings in that provider console.'
)

const E_TEXT_REQUEST_TIMEOUT = defErr<{ sec: number }>(
  'provider.openai-compat.text-request-timeout',
  ({ sec }) => `请求超时（已等待 ${sec} 秒）。长输出可再试一次，或改用更快的文本模型`,
  ({ sec }) =>
    `Request timed out after ${sec}s. Retry for long outputs, or switch to a faster text model`
)

const E_TEXT_REQUEST_ABORTED = defErrSimple(
  'provider.openai-compat.text-request-aborted',
  '请求被中断（网络波动或连接被重置），请稍后重试',
  'Request was aborted (network fluctuation or connection reset); please retry'
)

const E_ARK_TEXT_INTERNAL = defErr<{ requestId?: string }>(
  'provider.openai-compat.ark-text-internal-error',
  ({ requestId }) =>
    `火山方舟服务端内部错误${requestId ? `（Request id: ${requestId}）` : ''}。` +
    `这通常是方舟侧瞬时故障或接入点异常，不是本地超时。` +
    `请稍后重试；若持续失败，到方舟控制台核对该文本模型接入点状态/余额，或换一个文本接入点`,
  ({ requestId }) =>
    `Volcengine Ark server-side internal error${requestId ? ` (Request id: ${requestId})` : ''}. ` +
    `This is usually a transient Ark-side failure or endpoint issue, not a local timeout. ` +
    `Retry later; if it persists, verify the text model endpoint status/balance in the Ark console or switch to another endpoint`
)

const E_TEXT_SERVER_INTERNAL = defErr<{ requestId?: string }>(
  'provider.openai-compat.text-server-internal-error',
  ({ requestId }) => `服务端内部错误${requestId ? `（Request id: ${requestId}）` : ''}，请稍后重试`,
  ({ requestId }) =>
    `Server-side internal error${requestId ? ` (Request id: ${requestId})` : ''}; please retry later`
)

/** 502/504：上游网关超时（OpenRouter / CDN / 反向代理常见），不是本地 axios 超时 */
const E_TEXT_GATEWAY_TIMEOUT = defErrSimple(
  'provider.openai-compat.text-gateway-timeout',
  '上游网关超时（HTTP 504/502）。常见于长提示词或慢模型（如复杂 SVG / 长文生成）。请缩短指令后重试，或换更快的文本模型；若频繁出现请检查 OpenRouter / 代理网络。',
  'Upstream gateway timeout (HTTP 504/502). Common with long prompts or slow models (e.g. complex SVG / long text). Shorten the instruction and retry, or switch to a faster text model; if it keeps happening, check OpenRouter / proxy network.'
)

const E_TEXT_GENERATE_FAILED = defErr<{ detail: string }>(
  'provider.openai-compat.text-generate-failed',
  ({ detail }) => `文本生成失败: ${detail}`,
  ({ detail }) => `Text generation failed: ${detail}`
)

const E_VOICE_GENERATE_FAILED = defErr<{ detail: string }>(
  'provider.openai-compat.voice-generate-failed',
  ({ detail }) => `语音生成失败: ${detail}`,
  ({ detail }) => `Voice generation failed: ${detail}`
)
/**
 * 目录没给音色、模型也不是「已知不接受 voice」时，不能把 voice 省掉再发给上游。
 * OpenRouter 对没有服务端默认音色的模型会直接拒：
 * `Required field is not filled in (body.voice)`。那是音色 ID，不是语音样本。
 */
const E_VOICE_ID_REQUIRED = defErr<{ model: string }>(
  'provider.openai-compat.voice-id-required',
  ({ model }) =>
    `模型「${model}」要求填写音色 ID（请求字段 voice）。这是音色 ID，不是语音样本。该模型没有公布音色列表，请在声音节点里填写音色 ID。`,
  ({ model }) =>
    `Model "${model}" requires a voice id (request field voice). That field is a voice id, not a voice sample. This model published no voice list, so type a voice id on the voice node.`
)
/** 音乐走同一个 /audio/speech 端点，但报错文案要说音乐，否则用户看不懂 */
const E_MUSIC_GENERATE_FAILED = defErr<{ detail: string }>(
  'provider.openai-compat.music-generate-failed',
  ({ detail }) => `音乐生成失败: ${detail}`,
  ({ detail }) => `Music generation failed: ${detail}`
)

function normalizeMessageContent(content: unknown): string {
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => {
      if (typeof part === 'string') return part
      if (!part || typeof part !== 'object') return ''
      const row = part as { text?: unknown; content?: unknown }
      if (typeof row.text === 'string') return row.text
      if (typeof row.content === 'string') return row.content
      return ''
    })
    .join('')
    .trim()
}

function collapseRunawayRepetition(text: string): string {
  const withoutThink = text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trim()
  const source = withoutThink || text.trim()
  const lines = source.split(/\r?\n/)
  const dedupedLines: string[] = []
  let lastNorm = ''
  let repeatCount = 0
  for (const line of lines) {
    const norm = line.trim()
    if (norm.length >= 8 && norm === lastNorm) {
      repeatCount += 1
      if (repeatCount >= 2) continue
    } else {
      lastNorm = norm
      repeatCount = 0
    }
    dedupedLines.push(line)
  }
  // 同时折叠单行内连续重复 3 次以上的相同短句（例如推理死循环）
  return dedupedLines
    .join('\n')
    .replace(/(.{12,120}?)(?:\s*\1){3,}/g, '$1')
    .trim()
}

/** 从 chat/completions 响应提取可展示/可解析的文本（供测试与生成共用） */
export function extractChatCompletionText(data: ChatCompletionResponse): string {
  const choice = data.choices?.[0]
  const message = choice?.message
  const fromContent = normalizeMessageContent(message?.content)
  if (fromContent) return collapseRunawayRepetition(fromContent)

  if (typeof choice?.text === 'string' && choice.text.trim()) {
    return collapseRunawayRepetition(choice.text.trim())
  }

  const reasoning =
    (typeof message?.reasoning_content === 'string' && message.reasoning_content.trim()) ||
    (typeof message?.reasoning === 'string' && message.reasoning.trim()) ||
    ''
  if (reasoning) return collapseRunawayRepetition(reasoning)

  // 部分模型只回 tool_calls；序列化为 JSON，供 AI 姿势等解析器使用
  const toolCall = message?.tool_calls?.[0]?.function
  if (toolCall?.name?.trim()) {
    let args: unknown = toolCall.arguments
    if (typeof args === 'string') {
      const trimmed = args.trim()
      try {
        args = JSON.parse(trimmed)
      } catch {
        args = trimmed
      }
    }
    return JSON.stringify({ name: toolCall.name.trim(), arguments: args ?? {} })
  }

  if (typeof message?.refusal === 'string' && message.refusal.trim()) {
    throw fail(E_CHAT_REFUSAL, { refusal: message.refusal.trim() })
  }

  return ''
}

export type GenerateTextRequestOptions = {
  /** 瞬时 5xx 重试次数（不含首次） */
  retries?: number
}

function buildChatMessages(input: GenerateTextInput): ChatMessage[] {
  const messages: ChatMessage[] = []
  if (input.system?.trim()) {
    messages.push({ role: 'system', content: input.system.trim() })
  }
  const imageUrls = (input.images ?? []).map((url) => url.trim()).filter(Boolean)
  if (imageUrls.length) {
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: input.prompt },
        ...imageUrls.map((url) => ({
          type: 'image_url',
          image_url: { url }
        }))
      ]
    })
  } else {
    messages.push({ role: 'user', content: input.prompt })
  }
  return messages
}

function isRetryableTextError(err: unknown): boolean {
  // 非 axios 错误：连接被中断（raw 'aborted' / DOMException AbortError 等）→ 值得重试
  if (!axios.isAxiosError(err)) {
    const message = err instanceof Error ? err.message.toLowerCase() : ''
    return message === 'aborted' || message.includes('abort')
  }
  const axiosErr = err
  const httpMessage = axiosErr.message.toLowerCase()
  if (
    axiosErr.code === 'ECONNRESET' ||
    axiosErr.code === 'ETIMEDOUT' ||
    axiosErr.code === 'EAI_AGAIN' ||
    axiosErr.code === 'ECONNABORTED' ||
    axiosErr.code === 'ERR_CANCELED' ||
    httpMessage === 'aborted' ||
    httpMessage.includes('abort')
  ) {
    return true
  }
  const status = axiosErr.response?.status
  // 504/502 多为网关空等上游超时，值得有限次重试
  if (status === 500 || status === 502 || status === 503 || status === 504 || status === 529)
    return true
  const raw = axiosErr.response?.data as
    { error?: { code?: string; message?: string } | string; message?: string } | undefined
  const code = raw?.error && typeof raw.error === 'object' ? String(raw.error.code ?? '') : ''
  const respMessage =
    (raw?.error && typeof raw.error === 'object' ? raw.error.message : undefined) ||
    (typeof raw?.error === 'string' ? raw.error : undefined) ||
    raw?.message ||
    ''
  return (
    /InternalServiceError/i.test(code) ||
    /internal\s*(service\s*)?error/i.test(respMessage) ||
    /overloaded|temporarily unavailable|try again later/i.test(respMessage)
  )
}

function extractRequestId(message: string): string | null {
  const match = message.match(/Request id:\s*([A-Za-z0-9_-]+)/i)
  return match?.[1] ?? null
}

/** OpenRouter / 上游 ToS、隐私策略拒绝时的可操作说明（供测试与错误格式化共用） */
export function explainProviderTosDenial(raw: string, baseUrl?: string): string | null {
  if (
    !/prohibited due to a violation of provider terms of service/i.test(raw) &&
    !(/terms of service/i.test(raw) && /forbidden|403/i.test(raw)) &&
    !/no endpoints found matching your data policy|data policy/i.test(raw)
  ) {
    return null
  }
  if (/openrouter\.ai/i.test(baseUrl || '')) {
    return fail(E_TOS_OPENROUTER_DENIED).message
  }
  return fail(E_TOS_UPSTREAM_DENIED).message
}

/**
 * 当 OpenRouter 因上游供应商 ToS / 隐私数据策略拒绝（常见于 `openai/*` 路由受限）时，
 * 自动挑选同一实例下已勾选的非受限供应商模型或 OpenRouter 通用高可用回退模型。
 */
export function buildOpenRouterTosFallbackModels(
  provider: ModelProviderInstance,
  failedModelId: string,
  hasImages: boolean
): string[] {
  const trimmedFailed = failedModelId.trim()
  const blockedVendorPrefix = trimmedFailed.includes('/')
    ? `${trimmedFailed.split('/')[0]!.toLowerCase()}/`
    : 'openai/'
  const selected = provider.modalities?.text?.selectedModelIds ?? []
  const candidates: string[] = []
  const pushUnique = (id: string): void => {
    const clean = id.trim()
    if (!clean || clean === trimmedFailed) return
    if (clean.toLowerCase().startsWith(blockedVendorPrefix)) return
    if (!candidates.includes(clean)) candidates.push(clean)
  }

  for (const id of selected) {
    pushUnique(id)
  }
  const builtins = hasImages
    ? ['google/gemini-2.5-flash', 'qwen/qwen-2.5-vl-72b-instruct', 'openrouter/auto']
    : [
        'deepseek/deepseek-chat',
        'google/gemini-2.5-flash',
        'qwen/qwen-2.5-72b-instruct',
        'openrouter/auto'
      ]
  for (const id of builtins) {
    pushUnique(id)
  }
  return candidates
}

function isStreamRequiredError(message: string): boolean {
  return /stream\s+must\s+be\s+set\s+to\s+true/i.test(message)
}

function truncateForLog(value: string, max = 4000): string {
  if (value.length <= max) return value
  return `${value.slice(0, max)}… [truncated ${value.length - max} chars]`
}

function isReadableLikeForLog(value: unknown): boolean {
  return Boolean(
    value &&
    typeof value === 'object' &&
    typeof (value as { on?: unknown }).on === 'function' &&
    typeof (value as { pipe?: unknown }).pipe === 'function'
  )
}

function stringifyForLog(value: unknown): string | undefined {
  if (value == null) return undefined
  if (typeof value === 'string') return truncateForLog(value)
  if (Buffer.isBuffer(value)) return truncateForLog(value.toString('utf8'))
  if (isReadableLikeForLog(value)) return '[stream response body; see rawMessage]'
  try {
    const json = JSON.stringify(value)
    if (json && json !== '{}') return truncateForLog(json)
  } catch {
    // fall through to inspect
  }
  return truncateForLog(inspect(value, { depth: 6, breakLength: 160 }))
}

function logOpenAiCompatTextError(
  provider: ModelProviderInstance,
  err: unknown,
  rawMessage: string,
  context?: { modelId?: string; streamFallback?: boolean }
): void {
  const axiosErr = axios.isAxiosError(err) ? err : null
  const responseData = axiosErr ? stringifyForLog(axiosErr.response?.data) : undefined
  // 仅打印请求元信息与上游错误体；不打印 Authorization / API Key / prompt / messages。
  console.error('[model-provider/openai-compat] text generation failed', {
    providerKind: provider.providerKind,
    providerLabel: provider.label,
    baseUrl: provider.baseUrl,
    modelId: context?.modelId,
    streamFallback: context?.streamFallback,
    status: axiosErr?.response?.status,
    axiosCode: axiosErr?.code,
    axiosMessage: axiosErr?.message,
    rawMessage: truncateForLog(rawMessage),
    responseData
  })
}

function normalizeStreamChunk(chunk: Buffer | string | Uint8Array): string {
  if (typeof chunk === 'string') return chunk
  return Buffer.from(chunk).toString('utf8')
}

function applyStreamDelta(
  chunk: ChatCompletionStreamChunk,
  state: {
    textParts: string[]
    reasoningParts: string[]
    toolCalls: Map<number, GenerateTextToolCall>
    model?: string
    finishReason?: string
  }
): void {
  if (chunk.model?.trim()) state.model = chunk.model.trim()
  const choice = chunk.choices?.[0]
  if (!choice) return
  if (choice.finish_reason) state.finishReason = choice.finish_reason
  if (typeof choice.text === 'string' && choice.text) state.textParts.push(choice.text)

  const delta = choice.delta
  if (!delta) return
  if (typeof delta.content === 'string' && delta.content) state.textParts.push(delta.content)
  if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
    state.reasoningParts.push(delta.reasoning_content)
  }
  if (typeof delta.reasoning === 'string' && delta.reasoning) {
    state.reasoningParts.push(delta.reasoning)
  }

  for (const call of delta.tool_calls ?? []) {
    const index = Number.isInteger(call.index) ? call.index! : state.toolCalls.size
    const existing = state.toolCalls.get(index) ?? {
      id: call.id?.trim() || `call_${index}`,
      type: 'function' as const,
      function: { name: '', arguments: '' }
    }
    if (call.id?.trim()) existing.id = call.id.trim()
    if (call.function?.name) existing.function.name += call.function.name
    if (call.function?.arguments) existing.function.arguments += call.function.arguments
    state.toolCalls.set(index, existing)
  }
}

export async function parseOpenAiChatCompletionStream(
  stream: AsyncIterable<Buffer | string | Uint8Array>,
  modelId: string
): Promise<GenerateTextResult> {
  const state: {
    textParts: string[]
    reasoningParts: string[]
    toolCalls: Map<number, GenerateTextToolCall>
    model?: string
    finishReason?: string
  } = { textParts: [], reasoningParts: [], toolCalls: new Map() }
  let buffer = ''
  let done = false

  const consumeEvent = (rawEvent: string): void => {
    const trimmedEvent = rawEvent.trim()
    if (!trimmedEvent || done) return
    const dataLines = rawEvent
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
    const payloads = dataLines.length ? dataLines : [trimmedEvent]
    for (const payload of payloads) {
      const trimmed = payload.trim()
      if (!trimmed) continue
      if (trimmed === '[DONE]') {
        done = true
        return
      }
      if (!trimmed.startsWith('{')) continue
      try {
        applyStreamDelta(JSON.parse(trimmed) as ChatCompletionStreamChunk, state)
      } catch {
        // ignore malformed SSE payload lines
      }
    }
  }

  for await (const chunk of stream) {
    buffer += normalizeStreamChunk(chunk)
    let idx: number
    while ((idx = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const event = buffer.slice(0, idx)
      buffer = buffer.slice(buffer[idx] === '\r' ? idx + 4 : idx + 2)
      consumeEvent(event)
      if (done) break
    }
    if (done) break
  }
  if (buffer.trim() && !done) consumeEvent(buffer)

  const text = state.textParts.join('').trim() || state.reasoningParts.join('').trim()
  const toolCalls = [...state.toolCalls.values()].filter((call) => call.function.name.trim())
  if (!text && !toolCalls.length) throw fail(E_EMPTY_CHAT_TEXT)
  return {
    text,
    model: state.model ?? modelId,
    toolCalls: toolCalls.length ? toolCalls : undefined,
    finishReason: state.finishReason
  }
}

async function generateOpenAiCompatibleTextStream(
  provider: ModelProviderInstance,
  modelId: string,
  body: Record<string, unknown>
): Promise<GenerateTextResult> {
  const client = createProviderHttpClient(provider, LONG_GENERATE_TIMEOUT_MS)
  const response = await client.post(
    '/chat/completions',
    { ...body, stream: true },
    {
      headers: authHeaders(provider.apiKey),
      responseType: 'stream'
    }
  )
  return parseOpenAiChatCompletionStream(
    response.data as AsyncIterable<Buffer | string | Uint8Array>,
    modelId
  )
}

async function formatTextGenerateFailure(
  err: unknown,
  provider: ModelProviderInstance,
  context?: { modelId?: string; streamFallback?: boolean }
): Promise<string> {
  const rawMessage = err instanceof Error ? err.message : ''
  const lowerMessage = rawMessage.toLowerCase()
  if (
    lowerMessage === 'aborted' ||
    lowerMessage.includes('abort') ||
    (axios.isAxiosError(err) && err.code === 'ERR_CANCELED')
  ) {
    return fail(E_TEXT_REQUEST_ABORTED).message
  }

  if (axios.isAxiosError(err) && err.code === 'ECONNABORTED') {
    const sec = Math.round(LONG_GENERATE_TIMEOUT_MS / 1000)
    return fail(E_TEXT_REQUEST_TIMEOUT, { sec }).message
  }

  const raw = await readHttpError(err)
  logOpenAiCompatTextError(provider, err, raw, context)
  const requestId = extractRequestId(raw)
  const status = axios.isAxiosError(err) ? err.response?.status : undefined
  const data = axios.isAxiosError(err)
    ? (err.response?.data as { error?: { code?: string } } | undefined)
    : undefined
  const code = data?.error?.code ? String(data.error.code) : ''

  const tosHint = explainProviderTosDenial(raw, provider.baseUrl)
  if (tosHint) return tosHint

  // 某些中转站把上游流式 SSE 当 JSON 解析，会返回 bad_response_body；
  // 这类 500 的原始错误比统一「服务端内部错误」更有诊断价值。
  if (/bad_response_body|invalid character/i.test(raw)) return formatAuthError(raw, provider)

  if (status === 504 || status === 502) {
    return fail(E_TEXT_GATEWAY_TIMEOUT).message
  }

  if (
    status === 500 ||
    /InternalServiceError/i.test(code) ||
    /internal\s*(service\s*)?error/i.test(raw)
  ) {
    const idHint = requestId ?? undefined
    if (isVolcengineArkProvider(provider)) {
      return fail(E_ARK_TEXT_INTERNAL, { requestId: idHint }).message
    }
    return fail(E_TEXT_SERVER_INTERNAL, { requestId: idHint }).message
  }

  return formatAuthError(raw, provider)
}

export { normalizeOpenAiTextModelId }

function isModelNotFoundError(raw: string): boolean {
  return (
    /does not exist or you do not have access to it/i.test(raw) ||
    /model_not_found/i.test(raw) ||
    /model\s+[`'"][^`'"]+[`'"]\s+not found/i.test(raw) ||
    /Function tools with reasoning_effort are not supported/i.test(raw) ||
    /Unsupported value:\s*'none'\s*is not supported with the\s*'reasoning_effort'/i.test(raw)
  )
}

function buildOpenAiModelNotFoundFallbacks(
  provider: ModelProviderInstance,
  failedModelId: string,
  hasTools = false
): string[] {
  const candidates: string[] = []
  const pushUnique = (id: string): void => {
    const clean = normalizeOpenAiTextModelId(id, { hasTools })
    if (!clean || clean === failedModelId) return
    if (!candidates.includes(clean)) candidates.push(clean)
  }

  for (const id of provider.modalities?.text?.selectedModelIds ?? []) {
    pushUnique(id)
  }
  if (/^gpt-(?:[5-9]|\d{2,})/i.test(failedModelId)) {
    for (const id of OPENAI_CHAT_FALLBACK_MODELS) {
      pushUnique(id)
    }
  }
  return candidates
}

function buildChatCompletionBody(
  modelId: string,
  messages: ChatMessage[],
  input: GenerateTextInput,
  options: {
    reasoningEffortGuard?: boolean
    providerPatch?: Record<string, unknown>
  } = {}
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: modelId,
    messages,
    ...(options.providerPatch ?? {})
  }
  const hasTools = Boolean(input.tools && input.tools.length)
  if (hasTools && input.tools) {
    body.tools = input.tools.map((t) => ({ ...t }))
    body.tool_choice = input.toolChoice ?? 'auto'
    if (options.reasoningEffortGuard && /^gpt-(?:[5-9]|\d{2,})/i.test(modelId)) {
      body.reasoning_effort = 'none'
    }
  } else if (input.toolChoice) {
    body.tool_choice = input.toolChoice
  }
  return body
}

function toChatCompletionResult(
  data: ChatCompletionResponse,
  fallbackModelId: string
): GenerateTextResult | null {
  const text = extractChatCompletionText(data)
  const toolCalls = extractChatCompletionToolCalls(data)
  if (!text && !toolCalls.length) return null
  return {
    text,
    model: data.model ?? fallbackModelId,
    toolCalls: toolCalls.length ? toolCalls : undefined,
    finishReason: data.choices?.[0]?.finish_reason ?? undefined
  }
}

type StreamFallbackOutcome =
  | { kind: 'not-required' }
  | { kind: 'succeeded'; result: GenerateTextResult }
  | { kind: 'failed'; error: unknown }

async function tryStreamRequiredFallback(
  provider: ModelProviderInstance,
  modelId: string,
  body: Record<string, unknown>,
  rawError: string
): Promise<StreamFallbackOutcome> {
  if (!isStreamRequiredError(rawError)) return { kind: 'not-required' }
  try {
    return {
      kind: 'succeeded',
      result: await generateOpenAiCompatibleTextStream(provider, modelId, body)
    }
  } catch (error) {
    return { kind: 'failed', error }
  }
}

/** OpenAI 兼容：POST /chat/completions（OpenRouter / 方舟文本共用） */
export async function generateOpenAiCompatibleText(
  provider: ModelProviderInstance,
  modelId: string,
  input: GenerateTextInput,
  options?: GenerateTextRequestOptions
): Promise<GenerateTextResult> {
  const hasTools = Boolean(input.tools && input.tools.length)
  const isOpenAiCompat = provider.providerKind === 'openai' || provider.providerKind === 'custom'
  const effectiveModelId = isOpenAiCompat
    ? normalizeOpenAiTextModelId(modelId, { hasTools })
    : modelId
  const client = createProviderHttpClient(provider, LONG_GENERATE_TIMEOUT_MS)
  const messages = buildChatMessages(input)
  // 默认重试 2 次：覆盖 OpenRouter 等网关的瞬时 502/504；方舟仍用同一套次数
  const retries = Math.max(0, options?.retries ?? 2)
  const ark = isVolcengineArkProvider(provider)

  let lastError: unknown
  let lastErrorFromStreamFallback = false
  for (let attempt = 0; attempt <= retries; attempt++) {
    // 方舟重试：部分 Seed 思考模型在重负载下易 500，第二次尝试关闭 thinking
    const body = buildChatCompletionBody(effectiveModelId, messages, input, {
      reasoningEffortGuard: isOpenAiCompat,
      providerPatch: ark && attempt > 0 ? { thinking: { type: 'disabled' } } : undefined
    })

    try {
      const { data } = await client.post<ChatCompletionResponse>('/chat/completions', body, {
        headers: authHeaders(provider.apiKey)
      })
      const result = toChatCompletionResult(data, effectiveModelId)
      if (!result) throw fail(E_EMPTY_CHAT_TEXT)
      return result
    } catch (err) {
      lastError = err
      lastErrorFromStreamFallback = false
      const raw = await readHttpError(err)
      const streamFallback = await tryStreamRequiredFallback(provider, effectiveModelId, body, raw)
      if (streamFallback.kind === 'succeeded') return streamFallback.result
      if (streamFallback.kind === 'failed') {
        lastError = streamFallback.error
        lastErrorFromStreamFallback = true
        break
      }
      // thinking.disabled 不被该模型接受时，去掉该字段再试一次（仍计在同一 attempt 的补救）
      if (
        ark &&
        attempt > 0 &&
        axios.isAxiosError(err) &&
        err.response?.status === 400 &&
        /thinking/i.test(raw)
      ) {
        try {
          const { data } = await client.post<ChatCompletionResponse>(
            '/chat/completions',
            buildChatCompletionBody(effectiveModelId, messages, input, {
              reasoningEffortGuard: isOpenAiCompat
            }),
            { headers: authHeaders(provider.apiKey) }
          )
          const result = toChatCompletionResult(data, effectiveModelId)
          if (!result) throw fail(E_EMPTY_CHAT_TEXT)
          return result
        } catch (retryErr) {
          lastError = retryErr
        }
      }

      if (attempt >= retries || !isRetryableTextError(err)) break
      await sleep(800 * (attempt + 1))
    }
  }

  // OpenAI / 自定义网关上若模型因账号 Tier 未解锁或旧别名（如 gpt-6.1 → gpt-6.1-sol）返回 model_not_found，自动尝试可用候选模型
  if (isOpenAiCompat && lastError) {
    const rawErrText = await readHttpError(lastError)
    if (isModelNotFoundError(rawErrText)) {
      const fallbackModels = buildOpenAiModelNotFoundFallbacks(provider, effectiveModelId, hasTools)
      for (const fallbackModel of fallbackModels) {
        const fbBody = buildChatCompletionBody(fallbackModel, messages, input, {
          reasoningEffortGuard: true
        })
        try {
          const { data } = await client.post<ChatCompletionResponse>('/chat/completions', fbBody, {
            headers: authHeaders(provider.apiKey)
          })
          const result = toChatCompletionResult(data, fallbackModel)
          if (result) return result
        } catch {
          // 继续尝试下一个候选模型
        }
      }
    }
  }

  // OpenRouter 上若因上游供应商（如 openai/*）ToS / 隐私数据策略拒绝，自动切换到非受限路由模型兜底
  const isOpenRouter =
    provider.providerKind === 'openrouter' || /openrouter\.ai/i.test(provider.baseUrl || '')
  if (isOpenRouter && lastError) {
    const rawErrText = await readHttpError(lastError)
    if (explainProviderTosDenial(rawErrText, provider.baseUrl)) {
      const fallbackModels = buildOpenRouterTosFallbackModels(
        provider,
        modelId,
        Boolean(input.images?.length)
      )
      for (const fallbackModel of fallbackModels) {
        const fbBody = buildChatCompletionBody(fallbackModel, messages, input, {
          providerPatch: { provider: { allow_fallbacks: true } }
        })
        try {
          const { data } = await client.post<ChatCompletionResponse>('/chat/completions', fbBody, {
            headers: authHeaders(provider.apiKey)
          })
          const result = toChatCompletionResult(data, fallbackModel)
          if (result) return result
        } catch {
          // 继续尝试下一个非受限候选模型
        }
      }
    }
  }

  throw fail(E_TEXT_GENERATE_FAILED, {
    detail: await formatTextGenerateFailure(lastError, provider, {
      modelId: effectiveModelId,
      streamFallback: lastErrorFromStreamFallback
    })
  })
}

/** 从 chat/completions 响应里提取 tool_calls；arguments 仍是 JSON 字符串（调用方按需 JSON.parse） */
export function extractChatCompletionToolCalls(data: ChatCompletionResponse): Array<{
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}> {
  const raw = data.choices?.[0]?.message?.tool_calls
  if (!Array.isArray(raw)) return []
  const out: Array<{
    id: string
    type: 'function'
    function: { name: string; arguments: string }
  }> = []
  for (const call of raw) {
    const fn = (call.function ?? {}) as { name?: unknown; arguments?: unknown }
    const name = typeof fn.name === 'string' ? fn.name.trim() : ''
    if (!name) continue
    const id =
      typeof (call as { id?: unknown }).id === 'string'
        ? (call as { id: string }).id
        : `call_${out.length}`
    let args = ''
    if (typeof fn.arguments === 'string') {
      args = fn.arguments
    } else if (fn.arguments && typeof fn.arguments === 'object') {
      args = JSON.stringify(fn.arguments)
    }
    out.push({ id, type: 'function', function: { name, arguments: args } })
  }
  return out
}

/**
 * OpenAI 兼容：POST /audio/speech
 *
 * 请求体形状（model + input + voice）就是 OpenAI 的 TTS 协议，聚合器（OpenRouter、
 * new-api、各类 OpenAI 兼容网关）通按这个对接。只写临时文件并返回路径：
 * 最终落盘目录与资产登记由 facade 的 generateSpeechAsset 统一处理
 * （`outputDir` 由此生效，也避免这里和 facade 各登记一次资产）。
 */
export async function generateOpenAiCompatibleSpeech(
  provider: ModelProviderInstance,
  modelId: string,
  input: GenerateSpeechInput,
  options?: { requireVoice?: boolean }
): Promise<GenerateSpeechResult> {
  const format = input.responseFormat ?? 'mp3'
  // KodikRouter 的 /audio/speech 在网关层就把 voice 当必填，省略会 400。
  // 这和 OpenRouter 上 seed-audio「靠提示词、必须省略 voice」是两份契约，
  // 所以这里照发用户填的音色 ID，没填就报错，不再走「已知无音色则省略」。
  const voice = options?.requireVoice
    ? input.voice?.trim() || undefined
    : resolveOpenAiTtsVoice(modelId, input.voice)
  if (!voice && (options?.requireVoice || !isKnownVoicelessTtsModel(modelId))) {
    // 不能省略 voice 再碰运气。OpenRouter 只在提供商自己声明了默认音色时才允许省略，
    // 否则回 `Required field is not filled in (body.voice)`。也不要猜 alloy：
    // 第三方 speaker 表不认这个名字（实测 `speaker alloy not found`）。
    throw fail(E_VOICE_ID_REQUIRED, { model: modelId })
  }
  if (!voice) {
    // 模型已知没有音色表（如 seed-audio-1-0，音色靠提示词描述）：
    // 发任何音色名都会 400，省略才是唯一可用的行为。
    console.warn(
      `[tts] omitting the voice field for model "${modelId}" so the upstream uses its own default`
    )
  }
  const client = createProviderHttpClient(provider)
  const rawInstructions = input.instructions?.trim()
  const instructions =
    rawInstructions && supportsOpenAiTtsInstructions(modelId) ? rawInstructions : undefined
  const speed =
    typeof input.speed === 'number' && Number.isFinite(input.speed) && input.speed > 0
      ? Math.min(4, Math.max(0.25, input.speed))
      : undefined

  try {
    const response = await client.post(
      '/audio/speech',
      {
        model: modelId,
        input: input.input,
        ...(voice ? { voice } : {}),
        response_format: format,
        ...(speed != null ? { speed } : {}),
        ...(instructions ? { instructions } : {})
      },
      { responseType: 'arraybuffer', timeout: 180_000 }
    )

    const buf = Buffer.from(response.data as ArrayBuffer)
    if (!buf.length) throw fail(PROVIDER_ERRORS.noAudioResult)

    const ext = format === 'pcm' ? 'pcm' : 'mp3'
    const stamp = Date.now()
    const tmpDir = join(process.cwd(), '.aiartengine-tmp', 'tts')
    if (!existsSync(tmpDir)) mkdirSync(tmpDir, { recursive: true })
    const filePath = join(tmpDir, `tts-${stamp}.${ext}`)
    writeFileSync(filePath, buf)
    // 上游用自己的默认音色时我们并不知道最终用的是哪个，如实留空
    return { model: modelId, voice: voice ?? '', format, filePath }
  } catch (err) {
    throw fail(E_VOICE_GENERATE_FAILED, { detail: await readHttpError(err) })
  }
}

/**
 * OpenRouter 音乐生成：与 TTS 共用 `POST /audio/speech`，但**不发 `voice`**。
 *
 * OpenRouter 没有 `/v1/music`（实测 `/audio/generations`、`/audio/music`、
 * `/v1/music` 全 404）；音乐模型（Google Lyria 3）挂在 `output_modalities=audio` 下，
 * 走的就是语音那个端点。它的 `supported_voices` 是 null —— 不吃音色。
 *
 * 为什么必须在这里显式挡掉 voice：`audio`（音乐）与 `speech`（TTS）同属音频域，
 * facade 的音色兜底会从**同一个 audio 模态**的目录里挑第一个音色
 * （往往是微软 TTS 的 `cs-CZ-...:MAI-Voice-2.1-Flash`），塞给音乐模型就是坏请求。
 * 实测给无音色模型发音色会回 `speaker ... not found in speaker_map`。
 *
 * 旋律描述就是 `input`；歌词拼在后面（OpenRouter 的音乐条目没有独立歌词字段）。
 */
export async function generateOpenAiCompatibleMusic(
  provider: ModelProviderInstance,
  modelId: string,
  input: GenerateMusicInput
): Promise<GenerateMusicResult> {
  const client = createProviderHttpClient(provider)
  const body = buildOpenRouterMusicInput({
    prompt: input.prompt,
    lyrics: input.lyrics,
    instrumental: input.instrumental
  })

  try {
    const response = await client.post(
      '/audio/speech',
      { model: modelId, input: body.input, response_format: 'mp3' },
      { responseType: 'arraybuffer', timeout: 300_000 }
    )

    const buf = Buffer.from(response.data as ArrayBuffer)
    if (!buf.length) throw fail(PROVIDER_ERRORS.noAudioResult)

    const tmpDir = join(process.cwd(), '.aiartengine-tmp', 'music')
    if (!existsSync(tmpDir)) mkdirSync(tmpDir, { recursive: true })
    const filePath = join(tmpDir, `music-${Date.now()}.mp3`)
    writeFileSync(filePath, buf)
    // 直接回音频字节、没有下载地址：走 filePath（facade 两种都支持）
    return { model: modelId, filePath }
  } catch (err) {
    throw fail(E_MUSIC_GENERATE_FAILED, { detail: await readHttpError(err) })
  }
}

/**
 * data URL / http(s) URL → Blob，供 /images/edits 的 multipart 表单使用
 */
async function referenceToBlob(ref: string): Promise<{ blob: Blob; filename: string }> {
  const dataUrl = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(ref.trim())
  if (dataUrl) {
    const mime = dataUrl[1] || 'image/png'
    const isBase64 = Boolean(dataUrl[2])
    const payload = dataUrl[3] ?? ''
    const buf = isBase64
      ? Buffer.from(payload, 'base64')
      : Buffer.from(decodeURIComponent(payload), 'utf8')
    const ext = mime.includes('webp')
      ? 'webp'
      : mime.includes('jpeg') || mime.includes('jpg')
        ? 'jpg'
        : 'png'
    return {
      blob: new Blob([new Uint8Array(buf)], { type: mime }),
      filename: `reference-${Date.now()}.${ext}`
    }
  }

  const { data } = await axios.get(ref.trim(), {
    responseType: 'arraybuffer',
    timeout: 60_000
  })
  return {
    blob: new Blob([new Uint8Array(Buffer.from(data as ArrayBuffer))], {
      type: 'image/png'
    }),
    filename: `reference-${Date.now()}.png`
  }
}

/**
 * 该模型是否支持一次提交多张参考图。
 *
 * `gpt-image` 系列（含中转网关的 `gpt-image-2.5-*` 这类别名）官方最多 16 张；
 * 老模型（`dall-e-2`）的 /images/edits 只吃 1 张，多传会被直接拒。
 */
function supportsMultipleEditImages(modelId: string): boolean {
  return /gpt-image|chatgpt-image/i.test(modelId)
}

function parseGeneratedImages(
  data: { data?: Array<{ b64_json?: string; url?: string }> },
  modelId: string
): GenerateImageResult {
  const images = (data.data ?? [])
    .map((row) => {
      if (row.b64_json) return b64JsonToImageDataUrl(row.b64_json)
      if (row.url) return row.url
      return ''
    })
    .filter(Boolean)
  if (!images.length) throw fail(PROVIDER_ERRORS.noImageResult)
  return { images, model: modelId }
}

function normalizeOpenAiImageQuality(
  rawQuality: string | undefined,
  modelId: string
): string | undefined {
  const q = rawQuality?.trim().toLowerCase()
  if (!q) return undefined
  if (/dall-?e-?3/i.test(modelId)) {
    if (q === 'high' || q === 'hd') return 'hd'
    if (q === 'low' || q === 'medium' || q === 'standard') return 'standard'
    return rawQuality?.trim()
  }
  if (/dall-?e-?2/i.test(modelId)) {
    return undefined
  }
  if (q === 'standard') return 'medium'
  if (q === 'hd') return 'high'
  return rawQuality?.trim()
}

/** OpenAI 兼容：POST /images/generations；有参考图时走 /images/edits（multipart） */
export async function generateOpenAiCompatibleImage(
  provider: ModelProviderInstance,
  modelId: string,
  input: GenerateImageInput
): Promise<GenerateImageResult> {
  const quality = normalizeOpenAiImageQuality(input.quality, modelId)
  // 模型不认 `@n`（那是应用内的编号约定），发出去之前转成「图n」与 image[] 顺序对齐；
  // 与火山方舟 / Gemini / OpenRouter 三条链路同一口径（见 shared/modelProviders/imagePromptMentions）
  const prompt = rewriteAtMentionsForImagePrompt(input.prompt)
  const outputFormat =
    input.outputFormat?.trim().toLowerCase() ||
    (/gpt-image-2\.6/i.test(modelId) && /动图|动态|gif|animated|animation|loop/i.test(prompt) // cjk-ok
      ? 'gif'
      : undefined)
  const size = resolveOpenAiImageSize(input.resolution, input.aspectRatio, modelId, outputFormat)

  try {
    if (input.layerDecomposition) {
      const client = createProviderHttpClient(provider, LONG_GENERATE_TIMEOUT_MS)
      const body: Record<string, unknown> = {
        model: modelId,
        response_format: 'url',
        watermark: false,
        layer_decomposition: true
      }
      if (input.layerDecompositionMaxImages && input.layerDecompositionMaxImages >= 2) {
        body.layer_decomposition_options = {
          max_images: Math.max(2, Math.min(100, Math.round(input.layerDecompositionMaxImages)))
        }
      }
      if (prompt.trim()) body.prompt = prompt
      const rawSize = input.resolution?.trim()
      if (rawSize) body.size = rawSize
      if (input.seed != null) body.seed = input.seed
      if (input.inputReferences?.length) {
        const refs = input.inputReferences.map((url) => url.trim()).filter(Boolean)
        if (refs.length) body.image = refs.length === 1 ? refs[0] : refs
      }
      const { data } = await client.post<{ data?: VolcengineArkImageRow[] }>(
        '/images/generations',
        body
      )
      const { images, layers } = parseVolcengineArkImageLayers(data.data)
      if (!images.length) throw fail(PROVIDER_ERRORS.noImageResult)
      return { images, layers, model: modelId }
    }

    if (input.inputReferences?.length) {
      const refs = input.inputReferences.map((ref) => ref.trim()).filter(Boolean)
      const multi = refs.length > 1 && supportsMultipleEditImages(modelId)
      const used = multi ? refs.slice(0, 16) : refs.slice(0, 1)

      const form = new FormData()
      form.append('model', modelId)
      form.append('prompt', prompt)
      for (const ref of used) {
        const { blob, filename } = await referenceToBlob(ref)
        // 单图用 `image`（各网关都认）；多图用官方约定的 `image[]` 重复字段
        form.append(multi ? 'image[]' : 'image', blob, filename)
      }
      if (input.mask?.trim()) {
        const { blob: maskBlob, filename: maskFilename } = await referenceToBlob(input.mask.trim())
        form.append('mask', maskBlob, maskFilename.replace(/^reference-/, 'mask-'))
      }
      if (quality) form.append('quality', quality)
      if (size) form.append('size', size)
      if (input.n && input.n >= 1) form.append('n', String(Math.floor(input.n)))
      if (input.transparentBackground && supportsNativeTransparentImageModel(modelId)) {
        form.append('background', 'transparent')
      }
      if (outputFormat) {
        if (outputFormat.toLowerCase() === 'svg') {
          throw fail(PROVIDER_ERRORS.actionFailed, {
            action: 'imageGenerate',
            detail:
              'OpenAI 的 SVG 矢量图格式仅支持纯文本生成（文生图 /images/generations），不支持带参考图的图像编辑（/images/edits）。请断开参考图输入或将输出格式切换为 PNG。' // cjk-ok
          })
        }
        form.append('output_format', outputFormat)
        if (outputFormat.toLowerCase() === 'gif' && size) form.set('size', '512x512')
      }

      const client = createProviderHttpClient(provider, LONG_GENERATE_TIMEOUT_MS)
      const { data } = await client.post<{
        data?: Array<{ b64_json?: string; url?: string }>
      }>('/images/edits', form, { headers: { 'Content-Type': undefined } })
      const result = parseGeneratedImages(data, modelId)
      // 多带的参考图没发出去就得说出来：否则用户看到的是「@2 完全没生效」而没有任何线索
      if (used.length < refs.length) {
        return {
          ...result,
          referenceNotes: [
            formatBi(E_OPENAI_COMPAT_SINGLE_REFERENCE, {
              model: modelId,
              dropped: refs.length - used.length
            })
          ]
        }
      }
      return result
    }

    const client = createProviderHttpClient(provider, LONG_GENERATE_TIMEOUT_MS)
    const body: Record<string, unknown> = {
      model: modelId,
      prompt
    }
    if (size) body.size = size
    if (quality) body.quality = quality
    if (input.n && input.n >= 1) body.n = Math.floor(input.n)
    if (input.transparentBackground && supportsNativeTransparentImageModel(modelId)) {
      body.background = 'transparent'
    }
    if (outputFormat) {
      body.output_format = outputFormat
      // OpenAI gpt-image 直出 GIF 内部由 9 帧拼合（3×3 序列图）。
      // 1024x1024 下拼合尺寸为 3072x3072，会报 "Requested resolution exceeds the current pixel budget"。
      // 因此输出格式为 gif 时，强制将 size 约束为 '512x512'。
      if (outputFormat.toLowerCase() === 'gif') {
        body.size = '512x512'
      } else if (outputFormat.toLowerCase() === 'svg') {
        // OpenAI gpt-image 系列生成 SVG 时需要指定矢量编写/推理模型 svg.model（官方推荐 gpt-6.1-sol）
        body.svg = { model: 'gpt-6.1-sol' }
      }
    }

    const { data } = await client.post<{
      data?: Array<{ b64_json?: string; url?: string }>
    }>('/images/generations', body)
    return parseGeneratedImages(data, modelId)
  } catch (err) {
    // 缀上「打到哪个网关的哪个端点」：同一张图在两个不同模型上都失败、且回同一段兜底文案时，
    // 「这两个模型是不是同一个网关」是判断方向的关键，而日志里原先只有 providerInstanceId。
    throw fail(PROVIDER_ERRORS.actionFailed, {
      action: 'imageGenerate',
      detail: annotateProviderTarget(
        formatAuthError(await readHttpError(err), provider),
        provider.baseUrl,
        input.inputReferences?.length ? '/images/edits' : '/images/generations'
      )
    })
  }
}
