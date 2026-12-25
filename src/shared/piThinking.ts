import type { OpenRouterTextModel } from './modelProvider'
import {
  doesOpenAiModelSupportReasoningNone,
  normalizeOpenAiTextModelId
} from './modelProviders/openai/modelCapabilities'

const levels = ['auto', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh'] as const
export type PiThinkingLevel = (typeof levels)[number]
type EffortMap = Partial<Record<Exclude<PiThinkingLevel, 'auto'>, string>>

/** 旧目录没有 reasoning 对象时才回退到模型名和 supported_parameters。 */
export function openRouterThinkingMap(
  capabilities?: Record<string, unknown>
): EffortMap | undefined {
  const info = capabilities?.reasoning
  if (!info || typeof info !== 'object') return undefined
  const { mandatory, supported_efforts: efforts } = info as NonNullable<
    OpenRouterTextModel['reasoning']
  >
  const map: EffortMap = {}
  for (const level of levels) {
    if (level === 'auto' || (mandatory && level === 'off')) continue
    const effort = level === 'off' ? 'none' : level
    if (efforts === null || (Array.isArray(efforts) && efforts.includes(effort))) {
      map[level] = effort
    }
  }
  // Pi 的最高档为 xhigh，部分端点只接受 max。
  if (!map.xhigh && Array.isArray(efforts) && efforts.includes('max')) map.xhigh = 'max'
  return map
}

/** 同一份能力表用于界面选项与主进程校验。auto 沿用原有协议、模型和默认强度。 */
export function getPiThinkingLevels(
  modelId: string,
  capabilities?: Record<string, unknown>,
  providerKind?: string
): PiThinkingLevel[] {
  const id = modelId.trim().toLowerCase().split('/').pop()?.split(':')[0] ?? ''
  if (!id || capabilities?.reasoning === false) return ['auto']

  const routerMap = providerKind === 'openrouter' ? openRouterThinkingMap(capabilities) : undefined
  if (routerMap) return levels.filter((level) => level === 'auto' || level in routerMap)

  const declared = capabilities?.supported_reasoning_efforts ?? capabilities?.reasoning_efforts
  if (Array.isArray(declared)) {
    return levels.filter(
      (level) =>
        level === 'auto' ||
        declared.includes(level) ||
        (level === 'off' && declared.includes('none'))
    )
  }

  const standard: PiThinkingLevel[] = ['auto', 'low', 'medium', 'high']
  if (/^gemini-/.test(id) && !/image|audio|embedding/.test(id)) {
    // Gemini 的 OpenAI 兼容层用 reasoning_effort，3 系列起不支持关闭。
    if (/^gemini-2\.5-flash/.test(id)) return ['auto', 'off', 'low', 'medium', 'high']
    if (/^gemini-(?:flash(?:-lite)?|pro)-latest$/.test(id)) return standard
    if (/^gemini-2\.5-pro/.test(id)) return standard
    if (/^gemini-3-pro/.test(id)) return ['auto', 'low', 'high']
    if (/^gemini-3(?:\.[1-6])?-flash/.test(id)) return ['auto', 'minimal', 'low', 'medium', 'high']
    if (/^gemini-4-(?:neon|hydrogen)\b/.test(id)) return [...standard, 'xhigh']
    if (/^gemini-[34]\b/.test(id)) return standard
  }
  if (/^deepseek-(?:flash|v4(?:\.\d+)?-flash)\b/.test(id)) {
    return ['auto', 'off', 'low', 'high', 'xhigh']
  }
  if (/^deepseek-v4-pro\b/.test(id)) return ['auto', 'off', 'high', 'xhigh']

  const gpt = normalizeOpenAiTextModelId(id).replace(/-\d{4}-\d{2}-\d{2}$/, '')
  if (/^gpt-5(?:-mini|-nano)?$/.test(gpt)) return ['auto', 'minimal', 'low', 'medium', 'high']
  if (gpt === 'gpt-5-pro') return ['auto', 'high']
  if (/^gpt-5\.\d+-pro$/.test(gpt)) return ['auto', 'medium', 'high', 'xhigh']
  if (/^gpt-(?:5\.[1-9]|6|daybreak)\b/.test(gpt) && !/chat-latest/.test(gpt)) {
    if (doesOpenAiModelSupportReasoningNone(gpt)) standard.splice(1, 0, 'off')
    if (!/^gpt-5\.1\b/.test(gpt)) standard.push('xhigh')
    return standard
  }
  if (/^o(?:1|3|4)\b/.test(gpt) && !/^o1-(?:mini|preview)/.test(gpt)) return standard
  if (/^claude-(?:3-7|(?:opus|sonnet|haiku|fable)-[45])\b/.test(id)) {
    if (!/^claude-(?:fable-|.*-5[.-]5)/.test(id)) standard.splice(1, 0, 'off')
    if (/^claude-(?:opus-4[.-][78]|\w+-5)\b/.test(id)) standard.push('xhigh')
    return standard
  }

  const params = capabilities?.supported_parameters
  if (
    Array.isArray(params) &&
    (params.includes('reasoning_effort') ||
      (providerKind === 'openrouter' && params.includes('reasoning')))
  ) {
    return standard
  }
  return ['auto']
}
