import type {
  CatalogModel,
  CustomApiStyle,
  ModelModality,
  ModelProviderInstance
} from '../../modelProvider'
import { resolveCustomApiStyle } from '../../modelProvider'
import type { CustomHttpProfile } from './httpProfile'
import {
  listCustomHttpProfileModels,
  resolveCustomHttpProfileCapabilities,
  resolveCustomHttpProfileModalities
} from './httpProfile'

type CustomProviderConfig = Pick<ModelProviderInstance, 'apiStyle' | 'customHttp'>

export interface CustomProviderStaticContext {
  apiStyle?: CustomApiStyle
  customHttp?: CustomHttpProfile
}

/**
 * 自定义提供商在设置页和节点下拉里开放哪些模态。
 *
 * OpenAI 兼容 / Gemini 与官方 OpenAI 提供商对齐：文本、图片、语音
 * （`POST /audio/speech`）。视频不对齐：本应用的 OpenAI 适配器也没有接入 Sora。
 * Anthropic Messages API 只有文本。
 */
const CUSTOM_STYLE_MODALITIES: Record<
  CustomApiStyle,
  (provider: CustomProviderConfig) => ModelModality[]
> = {
  openai: () => ['text', 'image', 'audio'],
  gemini: () => ['text', 'image', 'audio'],
  anthropic: () => ['text'],
  http: (provider) => resolveCustomHttpProfileModalities(provider.customHttp)
}

export function customProviderModalities(provider: CustomProviderConfig): ModelModality[] {
  return CUSTOM_STYLE_MODALITIES[resolveCustomApiStyle(provider)](provider)
}

const CUSTOM_STYLE_MODALITY_HINT_GROUPS: Partial<Record<CustomApiStyle, string>> = {
  http: 'customHttpModalityHint'
}

export function customProviderModalityHintGroup(provider: CustomProviderConfig): string {
  return CUSTOM_STYLE_MODALITY_HINT_GROUPS[resolveCustomApiStyle(provider)] ?? 'customModalityHint'
}

export function customProviderSupportsModality(
  provider: CustomProviderConfig,
  modality: ModelModality
): boolean {
  return customProviderModalities(provider).includes(modality)
}

interface CustomStyleStaticAccessors {
  listModels(provider: CustomProviderConfig, modality: ModelModality): CatalogModel[]
  resolveCapabilities(
    provider: CustomProviderConfig,
    modelId: string,
    modality: ModelModality
  ): Record<string, unknown> | undefined
}

const CUSTOM_STYLE_STATIC_ACCESSORS: Partial<Record<CustomApiStyle, CustomStyleStaticAccessors>> = {
  http: {
    listModels: (provider, modality) => listCustomHttpProfileModels(provider.customHttp, modality),
    resolveCapabilities: (provider, modelId, modality) =>
      resolveCustomHttpProfileCapabilities(provider.customHttp, modelId, modality)
  }
}

export function listCustomProviderStaticModels(
  context: CustomProviderStaticContext | undefined,
  modality: ModelModality
): CatalogModel[] {
  if (!context) return []
  const accessors = CUSTOM_STYLE_STATIC_ACCESSORS[resolveCustomApiStyle(context)]
  return accessors?.listModels(context, modality) ?? []
}

export function resolveCustomProviderStaticCapabilities(
  context: CustomProviderStaticContext | undefined,
  modelId: string,
  modality: ModelModality
): Record<string, unknown> | undefined {
  if (!context) return undefined
  const accessors = CUSTOM_STYLE_STATIC_ACCESSORS[resolveCustomApiStyle(context)]
  return accessors?.resolveCapabilities(context, modelId, modality)
}

/**
 * 自定义提供商（自建 / 中转网关）的模型模态判定。
 *
 * 背景：自定义提供商的模型目录来自网关自己的 `GET /models`，而这类网关（NewAPI / one-api 等）
 * 会把**所有**渠道的模型倒进同一个列表——图片生成模型也会出现在里面。它们被当成文本模型
 * 显示在「文本」页签，用户勾选后拿去对话只会拿到 503 或一段 markdown 图片链接。
 * 官方 OpenAI 有同样的问题，做法是先例：`isOpenAiTextModelId`（openai/modelCapabilities.ts）。
 *
 * 与那边的差别：OpenAI 官方目录可以用 `^(gpt|o[0-9]|chatgpt)` 做白名单，因为官方命名可枚举；
 * 网关后面可能是任意厂商，只能反过来做黑名单——按 id 里的**图片生成**特征排除。
 *
 * 取舍：黑名单只覆盖「明确是图片生成」的命名，宁可漏掉个别多模态模型，也不误伤能对话的模型
 * （误伤的代价是用户在文本页签里找不到它，比多显示一个图片模型更难自查）。
 * 排除不掉的模型仍可由用户在「文本」页签手动填写 id 使用——手填路径不受这里影响。
 *
 * 注：内置 NewAPI 提供商（`newapi/modelCapabilities.ts`）有同一套命名词表，那边还会叠加
 * `/api/pricing` 的端点元数据；这里是拿不到元数据时的通用兜底。
 */

const IMAGE_MODEL_PATTERN =
  /(gpt-image|dall-?e|dalle|stable-?diffusion|sdxl|sd3|sd-?\d|flux|midjourney|\bmj\b|imagen|seedream|cogview|kolors|qwen-image|wanx|doubao-?seedream|nano-?banana|ideogram|recraft|photon|playground-v|firefly|t2i|text-?to-?image|image-?gen|drawing)/i

/** 该模型 id 是否明确属于「图片生成」模型（网关目录里需要从文本页签剔除的那些） */
export function isCustomImageModelId(modelId: string): boolean {
  return IMAGE_MODEL_PATTERN.test(modelId.trim())
}

/** 该模型 id 是否适合放进自定义提供商的「文本」页签 */
export function isCustomTextModelId(modelId: string): boolean {
  const id = modelId.trim()
  if (!id) return false
  return !isCustomImageModelId(id)
}
