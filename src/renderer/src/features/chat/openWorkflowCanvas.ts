import { nextTick, watch } from 'vue'
import type { AgentWorkflow } from '@shared/agentWorkflow'
import { isCanvasAsset, type AssetInfo } from '@shared/domain'
import type { GraphDocument, GraphNode } from '@shared/graph/types'
import {
  isWorkflowGameNode,
  workflowCanvasRequests,
  type WorkflowCanvasSource
} from '@shared/workflowCanvas'
import { useDraftStore } from '../../stores/drafts'
import { useProjectStore } from '../../stores/project'
import { useWorkspaceStore } from '../../stores/workspace'
import { graphEditorHosts } from '../graph/model/graphEditorHosts'
import { getRememberedCanvasForWorkspace } from '../graph/model/lastWorkspaceCanvas'
import { activeAgentCanvas } from '../mcp/activeAgentCanvas'

type Candidate = Pick<AssetInfo, 'id' | 'genParams'>
type OpenError =
  'canvasNotFound' | 'canvasAmbiguous' | 'canvasChanged' | 'canvasTimeout' | 'canvasMissingNodes'

/** Saved node IDs can locate an editor. Only the foreground live document can supply the payload. */
function nodesOf(asset: Candidate): readonly GraphNode[] {
  const hostId = 'asset:' + asset.id
  if (graphEditorHosts.get(hostId)) return graphEditorHosts.listNodes(hostId)
  const saved = asset.genParams?.graphJson as GraphDocument | undefined
  return Array.isArray(saved?.nodes) ? saved.nodes : []
}

function matches(asset: Candidate, ids: Set<string>): boolean {
  const nodes = nodesOf(asset)
  return [...ids].every((id) => nodes.some((n) => n.id === id && isWorkflowGameNode(n)))
}

async function focusCanvas(id: string, current: () => boolean): Promise<OpenError | undefined> {
  if (!current()) return 'canvasChanged'
  if (activeAgentCanvas()?.assetId === id) return
  const workspace = useWorkspaceStore()
  const key = 'canvas-editor-' + id
  // A previously opened tab may be showing a nested asset instead of its own graph.
  if (workspace.diveStack(key).some((frame) => frame.type === 'asset')) workspace.divePopTo(key, -1)
  workspace.openEditorForAssetId(id)
  await nextTick()
  // The panel opener selects the tab before the graph editor has finished mounting.
  const state = (): 'ready' | 'canvasChanged' | undefined => {
    if (!current() || workspace.activeDiveRootKey !== key) return 'canvasChanged'
    return activeAgentCanvas()?.assetId === id ? 'ready' : undefined
  }
  const initial = state()
  if (initial) return initial === 'ready' ? undefined : initial
  return new Promise((resolve) => {
    function finish(error?: OpenError) {
      stop()
      clearTimeout(timer)
      resolve(error)
    }
    const stop = watch(state, (value) => {
      if (value) finish(value === 'ready' ? undefined : value)
    })
    const timer = setTimeout(() => finish('canvasTimeout'), 5000)
  })
}

export async function openWorkflowCanvas(
  workflow: AgentWorkflow,
  sameWorkspace: boolean,
  current: () => boolean
): Promise<WorkflowCanvasSource | OpenError | undefined> {
  const project = useProjectStore()
  const epoch = project.sessionEpoch
  const valid = () => project.sessionEpoch === epoch && current()
  const active = activeAgentCanvas()
  const workspace = useWorkspaceStore()
  const references = workflowCanvasRequests(workflow).filter(
    (r) => r.ids.size || r.requested || r.assetIds.length
  )
  if (!references.length) return
  const canvases = [...project.assets, ...useDraftStore().drafts].filter((a) =>
    isCanvasAsset(a.type)
  )
  const assetIds = new Set<string>()
  const ids = new Set<string>()
  let implicit = false
  for (const ref of references) {
    const knownNode =
      ref.ids.size &&
      canvases.some((a) => nodesOf(a).some((n) => ref.ids.has(n.id) && isWorkflowGameNode(n)))
    const gameCanvas =
      !ref.ids.size &&
      canvases.some((a) => ref.assetIds.includes(a.id) && nodesOf(a).some(isWorkflowGameNode))
    if (!knownNode && !gameCanvas && !ref.game && !(ref.current && !ref.ids.size)) continue
    for (const id of ref.assetIds) assetIds.add(id)
    for (const id of ref.ids) ids.add(id)
    if (ref.requested) implicit = true
  }
  if (assetIds.size > 1) return 'canvasAmbiguous'
  let [target] = assetIds
  // Files restored outside Studio may not have triggered an asset notification. Discover
  // missing matches once, without replacing any existing (possibly unsaved) asset or draft.
  let refreshed = false
  async function discover(predicate: (asset: AssetInfo) => boolean): Promise<boolean> {
    if (refreshed || !project.rootPath || !window.studio?.listAssets) return valid()
    refreshed = true
    const tab = workspace.activeDiveRootKey
    const saved = await window.studio.listAssets().catch(() => [])
    if (!valid() || tab !== workspace.activeDiveRootKey) return false
    const existing = new Set(project.assets.map((asset) => asset.id))
    const added = saved.filter(
      (asset) => isCanvasAsset(asset.type) && !existing.has(asset.id) && predicate(asset)
    )
    if (added.length) {
      project.patchAssets(added)
      canvases.push(...added)
    }
    return true
  }

  if (target && !canvases.some((a) => a.id === target)) {
    if (!(await discover((a) => a.id === target || (ids.size > 0 && matches(a, ids)))))
      return 'canvasChanged'
    if (!canvases.some((a) => a.id === target)) return 'canvasNotFound'
  }
  if (!target && ids.size) {
    if (!canvases.some((a) => matches(a, ids)) && !(await discover((a) => matches(a, ids))))
      return 'canvasChanged'
    const found = canvases.filter((a) => matches(a, ids))
    if (found.length > 1) return 'canvasAmbiguous'
    if (!found.length) return 'canvasMissingNodes'
    target = found[0].id
  }
  if (!target && !active && implicit && sameWorkspace) {
    const remembered = getRememberedCanvasForWorkspace(project.rootPath)
    const last = canvases.find((a) => a.id === remembered)
    if (last && nodesOf(last).some(isWorkflowGameNode)) target = last.id
  }
  if (target) {
    const error = await focusCanvas(target, valid)
    if (error) return error
  }
  if (!valid()) return 'canvasChanged'
  const canvas = activeAgentCanvas()
  if (!canvas || (target && canvas.assetId !== target)) return target ? 'canvasChanged' : undefined
  const doc = graphEditorHosts.getLiveAssetDocument(canvas.assetId)
  if (!doc) return 'canvasTimeout'
  if (target && !ids.size && !doc.nodes.some(isWorkflowGameNode)) return 'canvasMissingNodes'
  if (
    !ids.size ||
    [...ids].every((id) => doc.nodes.some((n) => n.id === id && isWorkflowGameNode(n)))
  )
    return { ...canvas, doc, sameWorkspace }
  // Never replace a nonempty user's graph or resolve an unknown ID to a different project.
  // For a cleared canvas, offer a unique copy only when it contains every requested node.
  if (doc.nodes.length || !assetIds.size) return 'canvasMissingNodes'
  const isCopy = (a: AssetInfo) => a.id !== target && isCanvasAsset(a.type) && matches(a, ids)
  if (!project.assets.some(isCopy) && !(await discover(isCopy))) return 'canvasChanged'
  const copies = project.assets.filter(isCopy)
  if (copies.length > 1) return 'canvasAmbiguous'
  if (!copies.length) return 'canvasMissingNodes'
  const error = await focusCanvas(copies[0].id, valid)
  if (error) return error
  const copy = activeAgentCanvas()
  if (!valid() || copy?.assetId !== copies[0].id) return 'canvasChanged'
  const copyDoc = graphEditorHosts.getLiveAssetDocument(copy.assetId)
  if (!copyDoc || !matches(copies[0], ids)) return 'canvasMissingNodes'
  return { ...copy, doc: copyDoc, sameWorkspace, requestedAssetId: canvas.assetId }
}
