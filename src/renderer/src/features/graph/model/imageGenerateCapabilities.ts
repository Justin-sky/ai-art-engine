import {
  DEFAULT_IMAGE_GENERATE_CAPABILITIES,
  hasAnyImageGenerateCapability,
  parseImageGenerateCapabilities,
  type ImageGenerateParamCapabilities
} from '@shared/graph'
import { getSavedModelCatalogEntry, type ModelProviderKind } from '@shared/modelProvider'
import {
  resolveStaticCapabilitiesForProvider,
  type StaticProviderContext
} from '@shared/modelProviders/staticCatalogRegistry'
import { resolveVolcengineArkModelCapabilities } from '@shared/modelProviders/volcengineArk/modelCapabilities'
import { modelKey, parseModelKey } from './generateModelOptions'

const cache = new Map<string, ImageGenerateParamCapabilities>()

function mergeImageGenerateCapabilities(
  parsed: ImageGenerateParamCapabilities,
  modelId?: string
): ImageGenerateParamCapabilities {
  const base = hasAnyImageGenerateCapability(parsed) ? parsed : DEFAULT_IMAGE_GENERATE_CAPABILITIES
  const outputFormats = [...(base.outputFormats ?? [])]
  if (modelId && /gpt-image-2\.6/i.test(modelId)) {
    if (!outputFormats.includes('png')) outputFormats.unshift('png')
    if (!outputFormats.includes('svg')) outputFormats.push('svg')
    if (!outputFormats.includes('gif')) outputFormats.push('gif')
  }
  return {
    ...base,
    outputFormats,
    // 未声明时保留 undefined，端口角标显示 *；执行侧仍会回退默认上限
    ...(parsed.maxInputReferences != null
      ? { maxInputReferences: parsed.maxInputReferences }
      : { maxInputReferences: undefined })
  }
}

async function resolveSupportedParameters(
  providerInstanceId: string,
  modelId: string
): Promise<unknown> {
  let catalogName: string | undefined
  let providerKind: ModelProviderKind | undefined
  let providerContext: StaticProviderContext | undefined
  try {
    const settings = await window.studio.getSettings()
    const provider = settings.models?.providers?.find((p) => p.id === providerInstanceId)
    providerKind = provider?.providerKind
    providerContext = provider
    const saved = getSavedModelCatalogEntry(
      settings.models?.providers,
      providerInstanceId,
      'image',
      modelId
    )
    if (saved?.name) catalogName = saved.name
    const savedSp = saved?.capabilities?.supported_parameters
    if (savedSp && typeof savedSp === 'object') return savedSp
  } catch {
    // ignore
  }

  try {
    const list = await window.studio.listModels({
      modality: 'image',
      providerInstanceId
    })
    const model = list.find((m) => m.id === modelId)
    catalogName = model?.name ?? catalogName
    const fromApi = model?.capabilities?.supported_parameters
    if (fromApi && typeof fromApi === 'object') return fromApi
  } catch {
    // 继续走本地静态配置 / 默认能力
  }

  if (providerKind) {
    const local = resolveStaticCapabilitiesForProvider(
      providerKind,
      modelId,
      'image',
      catalogName,
      providerContext
    )
    if (local?.supported_parameters) return local.supported_parameters
    if (providerKind !== 'openrouter' && providerKind !== 'custom' && providerKind !== 'newapi') {
      return undefined
    }
  }

  const fallback = resolveVolcengineArkModelCapabilities(modelId, catalogName)
  return fallback?.supported_parameters
}

/** 同步读取已缓存的图片模型能力（未加载过则返回 null） */
export function getCachedImageGenerateCapabilities(
  key: string
): ImageGenerateParamCapabilities | null {
  return cache.get(key) ?? null
}

/** 按 provider + model 拉取图片模型 supported_parameters */
export async function loadImageGenerateCapabilities(
  key: string
): Promise<ImageGenerateParamCapabilities> {
  const parsedKey = parseModelKey(key)
  if (!parsedKey) {
    return { aspectRatios: [], resolutions: [], qualities: [], counts: [] }
  }

  const cached = cache.get(key)
  if (cached) return cached

  const supported = await resolveSupportedParameters(parsedKey.providerInstanceId, parsedKey.model)
  const caps = parseImageGenerateCapabilities(supported)
  const resolved = mergeImageGenerateCapabilities(caps, parsedKey.model)
  cache.set(key, resolved)
  return resolved
}

/** 图执行：按节点选中的图片模型解析能力（含参考图上限） */
export async function resolveImageGenerateCapabilitiesForRun(input: {
  model?: string
  providerInstanceId?: string
}): Promise<ImageGenerateParamCapabilities> {
  const providerInstanceId = input.providerInstanceId?.trim()
  const model = input.model?.trim()
  if (!providerInstanceId || !model) {
    return DEFAULT_IMAGE_GENERATE_CAPABILITIES
  }
  return loadImageGenerateCapabilities(modelKey(providerInstanceId, model))
}

export function clearImageGenerateCapabilitiesCache(): void {
  cache.clear()
}
