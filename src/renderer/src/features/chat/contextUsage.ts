import type { HarnessEventCore } from '@shared/ipc'
import type { ModelProviderKind, SavedCatalogModelEntry } from '@shared/modelProvider'
import {
  catalogContextWindow,
  chatModelRoute,
  getChatContextWindow
} from '@shared/chatModelContext'
import { readContextWindow } from '@shared/contextMetadata'

export type ContextSource = Omit<Extract<HarnessEventCore, { type: 'context' }>, 'type' | 'used'>

export interface ContextSelection {
  id: string
  providerId: string
  providerKind: ModelProviderKind
  baseUrl?: string
  catalog: Record<string, SavedCatalogModelEntry>
}

/** 只展示当前服务商和选中模型的上次用量。旧记录没有归属，按当前消息重新估算。 */
export function contextForSelection(
  selection: ContextSelection,
  useToolAlias: boolean,
  session?: { contextUsed?: number; contextSource?: ContextSource } | null
) {
  const { providerId, id, catalog } = selection
  const saved = session?.contextSource
  const { resolvedModelId } = chatModelRoute(id, selection, selection.baseUrl ?? '', useToolAlias)
  const source =
    saved?.providerId === providerId &&
    saved.requestedModelId === id &&
    (!saved.resolvedModelId || saved.resolvedModelId === resolvedModelId)
      ? saved
      : undefined
  const actual = (typeof source?.modelId === 'string' && source.modelId.trim()) || resolvedModelId
  const declared = catalogContextWindow(catalog, id, resolvedModelId, actual)
  const total = declared ?? readContextWindow(source) ?? getChatContextWindow(actual, selection)
  const used = source && Number.isFinite(session?.contextUsed) ? session?.contextUsed : undefined
  return {
    modelId: actual,
    total,
    used,
    estimated: used === undefined || source?.estimated === true
  }
}

/** 进度条只在画圆时封顶，超过容量时悬浮提示仍显示实际比例。 */
export function contextRatio(used: number, total?: number) {
  if (!total || !Number.isFinite(total) || total < 1 || !Number.isFinite(used)) return 0
  return Math.max(0, used) / total
}
