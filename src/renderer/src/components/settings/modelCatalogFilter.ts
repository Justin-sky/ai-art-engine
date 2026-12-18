import type { CatalogModel, ModelModality, ModelProviderInstance } from '@shared/modelProvider'
import { normalizeGoogleModelId } from '@shared/modelProviders/google/modelCapabilities'

type CatalogProvider = Pick<ModelProviderInstance, 'providerKind' | 'apiStyle'>

export function usesGeminiImages(provider: CatalogProvider): boolean {
  return (
    provider.providerKind === 'google' ||
    (provider.providerKind === 'custom' && provider.apiStyle === 'gemini')
  )
}

/** 仅对检索词和展示字段做归一化，保留网关实际返回的 ID。 */
function geminiSearchKey(text: string): string {
  return normalizeGoogleModelId(text.normalize('NFKC'))
    .toLowerCase()
    .replace(/[\s._\p{Dash_Punctuation}]+/gu, '')
}

export function createModelMatcher(
  provider: CatalogProvider,
  modality: ModelModality,
  query = ''
): (model: Pick<CatalogModel, 'id' | 'name'>) => boolean {
  const q = query.trim().toLowerCase()
  const compact = modality === 'image' && usesGeminiImages(provider) ? geminiSearchKey(q) : ''
  return ({ id, name }) =>
    !q ||
    id.toLowerCase().includes(q) ||
    name.toLowerCase().includes(q) ||
    (!!compact &&
      (geminiSearchKey(id).includes(compact) || geminiSearchKey(name).includes(compact)))
}
