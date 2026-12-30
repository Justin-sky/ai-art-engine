import { isDraftAssetId } from '@shared/domain'
import type { McpGraphEditPayload } from '@shared/ipc'
import { stringifyToolCardArgs } from '@shared/piToolCard'
import { parseEditorPanelId } from '../../editor/workbench/editorPanelIcon'
import { draftToAssetInfo, useDraftStore } from '../../stores/drafts'
import { useProjectStore } from '../../stores/project'
import { useWorkspaceStore } from '../../stores/workspace'
import { graphEditorHosts } from '../graph/model/graphEditorHosts'
import { sanitizeNodeParamsForContext } from './buildActiveWorkspaceContext'

/** Never fall back to a previously selected asset, a hidden editor or an on-disk copy. */
export function activeAgentCanvas(): { assetId: string; name: string } | undefined {
  const workspace = useWorkspaceStore()
  const key = workspace.activeDiveRootKey
  if (!key) return
  const panel = parseEditorPanelId(key)
  if (!panel || panel.kind === 'file') return
  const stack = workspace.editorDives[key] ?? []
  const assetId = stack.filter((frame) => frame.type === 'asset').at(-1)?.assetId ?? panel.assetId
  if (!graphEditorHosts.get(`asset:${assetId}`)?.getDocument) return
  if (isDraftAssetId(assetId)) {
    const draft = useDraftStore().getDraft(assetId)
    if (draft) return { assetId, name: draftToAssetInfo(draft).name }
    return
  }
  const asset = useProjectStore().assets.find((item) => item.id === assetId)
  return asset ? { assetId, name: asset.name } : undefined
}

export function matchesAgentCanvas(assetId: string, root: string): boolean {
  return (useProjectStore().rootPath ?? '') === root && activeAgentCanvas()?.assetId === assetId
}

export function readAgentCanvas(
  assetId: string,
  read: NonNullable<McpGraphEditPayload['readGraph']>
): Record<string, unknown> {
  const canvas = activeAgentCanvas()
  const doc = graphEditorHosts.getLiveAssetDocument(assetId)
  if (!doc || canvas?.assetId !== assetId) throw new Error('Canvas no longer available')
  const workspace = useWorkspaceStore()
  const selectedNodeId =
    workspace.selectedGraphHostId === `asset:${assetId}` ? workspace.selectedGraphNodeId : null
  const ids = new Set(read.nodeIds)
  // Drop nested credential fields and inline media, and detach Vue proxies before IPC.
  return JSON.parse(
    stringifyToolCardArgs({
      assetId,
      assetName: canvas.name,
      selectedNodeId,
      nodeCount: doc.nodes.length,
      edgeCount: doc.edges.length,
      nodes: doc.nodes
        .filter((node) => !ids.size || ids.has(node.id))
        .map(({ id, typeId, title, locked, position, params }) => ({
          id,
          typeId,
          title,
          locked,
          position,
          ...(read.includeParams
            ? { params: sanitizeNodeParamsForContext(params as Record<string, unknown>) }
            : {})
        })),
      edges: doc.edges.map(({ source, target, sourcePort, targetPort }) => ({
        from: source,
        to: target,
        sourcePort,
        targetPort
      }))
    })
  )
}
