import { readContextWindow } from '@shared/contextMetadata'
import type { CatalogModel } from '@shared/modelProvider'

/** 只从远端模型条目提取窗口大小，不把原始响应写入设置。 */
export function withTextContext(model: CatalogModel, row: unknown): CatalogModel {
  if (model.modality !== 'text') return model
  const context = readContextWindow(row)
  if (context === undefined) return model
  return { ...model, capabilities: { ...model.capabilities, context_length: context } }
}

/** 兼容 /models 的简单文本目录，过滤时仍保留对应的原始条目。 */
export function textCatalogRows(
  rows: readonly { id?: string }[],
  include?: (id: string) => boolean,
  displayName?: (id: string) => string
): CatalogModel[] {
  const models: CatalogModel[] = []
  for (const row of rows) {
    const id = String(row?.id ?? '').trim()
    if (!id || (include && !include(id))) continue
    models.push(withTextContext({ id, name: displayName?.(id) ?? id, modality: 'text' }, row))
  }
  return models
}
