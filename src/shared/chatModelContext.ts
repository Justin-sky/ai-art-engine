import { ANTHROPIC_MODELS } from '@earendil-works/pi-ai/providers/anthropic.models'
import { DEEPSEEK_MODELS } from '@earendil-works/pi-ai/providers/deepseek.models'
import { GOOGLE_MODELS } from '@earendil-works/pi-ai/providers/google.models'
import { MINIMAX_MODELS } from '@earendil-works/pi-ai/providers/minimax.models'
import { MOONSHOTAI_MODELS } from '@earendil-works/pi-ai/providers/moonshotai.models'
import { OPENAI_MODELS } from '@earendil-works/pi-ai/providers/openai.models'
import { OPENROUTER_MODELS } from '@earendil-works/pi-ai/providers/openrouter.models'
import { XAI_MODELS } from '@earendil-works/pi-ai/providers/xai.models'
import { ZAI_MODELS } from '@earendil-works/pi-ai/providers/zai.models'
import type { ModelProviderInstance, SavedCatalogModelEntry } from './modelProvider'
import { readContextWindow } from './contextMetadata'
import { normalizeDeepSeekOfficialModelId } from './modelProviders/deepseek/modelCapabilities'
import { resolveGoogleChatModelId } from './modelProviders/google/modelCapabilities'
import { normalizeOpenAiTextModelId } from './modelProviders/openai/modelCapabilities'

type Provider = Pick<ModelProviderInstance, 'providerKind'>

/** 只加载 Pi 的模型数据，不把请求客户端和密钥管理代码引入渲染进程。 */
function windows(...catalogs: Record<string, { id: string; contextWindow: number }>[]) {
  const result = new Map<string, number>()
  for (const catalog of catalogs) {
    for (const { id, contextWindow } of Object.values(catalog)) {
      if (contextWindow > 0) result.set(id.toLowerCase(), contextWindow)
    }
  }
  return result
}

const routed = windows(OPENROUTER_MODELS)
const known = windows(
  OPENAI_MODELS,
  GOOGLE_MODELS,
  ANTHROPIC_MODELS,
  DEEPSEEK_MODELS,
  XAI_MODELS,
  MOONSHOTAI_MODELS,
  ZAI_MODELS,
  MINIMAX_MODELS
)

// Pi 的部分 OpenAI 条目使用默认工作窗口。这里使用 API 规格，不能把 272K 计费分界当上限。
// https://developers.openai.com/api/docs/models/gpt-5.4
for (const id of [
  'gpt-5.4',
  'gpt-5.5',
  'gpt-5.6-sol',
  'gpt-5.6-luna',
  'gpt-5.6-terra',
  'gpt-6-astra',
  'gpt-6-luna',
  'gpt-6-sol',
  'gpt-6.1-sol',
  'gpt-6.1-terra',
  'gpt-6.2-astra',
  'gpt-6.2-sol'
]) {
  known.set(id, 1_050_000)
}

// https://docs.cloud.google.com/gemini/platform/models/start/get-started-with-gemini-4
// https://api-docs.deepseek.com/zh-cn/api/list-models/
for (const id of [
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-4-hydrogen',
  'gemini-4-argon',
  'deepseek-flash',
  'deepseek-v4-pro'
]) {
  known.set(id, 1_048_576)
}

// 补齐旧版已支持、当前 SDK 目录中未列出的型号。未知变体不能套用整个系列的容量。
const legacy: Record<string, number> = {
  'gpt-5-codex': 400_000,
  'chatgpt-4o-latest': 128_000,
  'codex-mini-latest': 200_000,
  'deepseek-chat': 131_072,
  'deepseek-reasoner': 131_072,
  'kimi-k2': 131_072,
  'kimi-k2-turbo': 131_072,
  'kimi-k2.5': 262_144,
  'moonshot-v1-8k': 8_192,
  'moonshot-v1-32k': 32_768,
  'moonshot-v1-128k': 131_072,
  'glm-5.1': 200_000,
  'glm-5': 200_000,
  'glm-4': 131_072,
  'glm-4-plus': 131_072,
  'glm-4-flash': 131_072,
  'grok-3': 131_072,
  'grok-3-mini': 131_072,
  'grok-4': 131_072,
  'claude-sonnet-4': 200_000,
  'claude-opus-4': 200_000,
  'qwen3.7-max': 1_000_000,
  'qwen3.7-plus': 1_000_000,
  'qwen-max': 32_768,
  'qwen-plus': 131_072,
  'qwen-turbo': 1_000_000,
  'qwen-long': 10_000_000
}
for (const [id, size] of Object.entries(legacy)) if (!known.has(id)) known.set(id, size)

function bareName(modelId: string) {
  return modelId
    .trim()
    .toLowerCase()
    .replace(/^.*\//, '')
    .replace(/:(free|nitro|floor|online|batch)$/, '')
}

function canonicalName(modelId: string) {
  const bare = bareName(modelId)
    .replace(/-\d{4}-?\d{2}-?\d{2}$/, '')
    .replace(/^(claude-[a-z]+-\d+)\.(\d+)/, '$1-$2')
  return bare.startsWith('gpt-') ? normalizeOpenAiTextModelId(bare) : bare
}

/** 保留网关对版本快照的限制，回退到其他型号时只读取目标型号的目录。 */
export function catalogContextWindow(
  catalog: Record<string, SavedCatalogModelEntry> | undefined,
  requested: string,
  resolved: string,
  actual = resolved
) {
  const direct = readContextWindow(catalog?.[actual])
  if (direct) return direct
  const name = canonicalName(actual)
  if (name !== canonicalName(resolved) && name !== canonicalName(requested)) return undefined
  return readContextWindow(catalog?.[resolved]) ?? readContextWindow(catalog?.[requested])
}

/** 服务商返回的数值优先于内置规格。没有依据时不向用户展示运行时的保守预算。 */
export function getChatContextWindow(
  modelId: string,
  provider?: Provider,
  capabilities?: unknown
): number | undefined {
  const explicit = readContextWindow(capabilities)
  if (explicit) return explicit
  const id = modelId
    .trim()
    .toLowerCase()
    .replace(/^models\//, '')
  if (!id) return
  const route = id.replace(/:(free|nitro|floor|online|batch)$/, '')
  if (provider?.providerKind === 'deepseek') {
    const official = known.get(normalizeDeepSeekOfficialModelId(route))
    if (official) return official
  }
  if (provider?.providerKind === 'openrouter' || id.includes('/')) {
    const value = routed.get(id) ?? routed.get(route)
    if (value) return value
  }
  const bare = bareName(route)
  const name = canonicalName(bare)
  const vendor = name.startsWith('gpt-') ? 'openai' : /^(deepseek|qwen|mistralai)-/.exec(name)?.[1]
  return (
    known.get(bare) ?? known.get(name) ?? (vendor ? routed.get(`${vendor}/${name}`) : undefined)
  )
}

/** 请求和模型选择器共用相同的别名与工具兼容映射。 */
export function chatModelRoute(
  rawModelId: string,
  provider: Provider,
  rawBaseUrl: string,
  useToolAlias: boolean
) {
  const isGoogle =
    provider.providerKind === 'google' || /generativelanguage\.googleapis\.com/i.test(rawBaseUrl)
  const isOpenRouter =
    provider.providerKind === 'openrouter' || /\bopenrouter\.ai\b/i.test(rawBaseUrl)
  const isOfficialOpenAi =
    provider.providerKind === 'openai' && (!rawBaseUrl || /\bapi\.openai\.com\b/i.test(rawBaseUrl))
  const isOpenAiGpt5PlusFamily =
    !isGoogle &&
    !isOpenRouter &&
    provider.providerKind !== 'deepseek' &&
    /^(?:openai\/)?gpt-(?:[5-9]|\d{2,})(?:[-.]|$)/i.test(rawModelId)
  const resolvedModelId = isGoogle
    ? resolveGoogleChatModelId(rawModelId)
    : isOfficialOpenAi || isOpenAiGpt5PlusFamily
      ? normalizeOpenAiTextModelId(rawModelId, { hasTools: useToolAlias })
      : rawModelId
  return { resolvedModelId, isGoogle, isOpenRouter, isOfficialOpenAi, isOpenAiGpt5PlusFamily }
}
