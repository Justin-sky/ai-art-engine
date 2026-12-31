import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DockviewApi } from 'dockview-vue'
import { createAgentWorkflow } from '@shared/agentWorkflow'
import type { AssetInfo } from '@shared/domain'
import type { GraphDocument } from '@shared/graph/types'
import { selectWorkflowCanvas, workflowCanvasKey } from '@shared/workflowCanvas'
import { useEditorPanelOpener } from '@renderer/editor/workbench/useEditorPanelOpener'
import { openWorkflowCanvas } from '@renderer/features/chat/openWorkflowCanvas'
import { graphEditorHosts } from '@renderer/features/graph/model/graphEditorHosts'
import { rememberLastCanvasForWorkspace } from '@renderer/features/graph/model/lastWorkspaceCanvas'
import { useDraftStore } from '@renderer/stores/drafts'
import { useProjectStore } from '@renderer/stores/project'
import { useWorkspaceStore } from '@renderer/stores/workspace'

const id = crypto.randomUUID()
const other = crypto.randomUUID()
const node = 'node-' + crypto.randomUUID()
const retry = (task = '核对画布 ' + id + ' 的经济模型 ' + node) => {
  const workflow = createAgentWorkflow({
    title: 'Review',
    nodes: [{ title: 'Verify', task, agent: 'codex' }]
  })!
  workflow.status = 'failed'
  workflow.nodes[0].status = 'failed'
  return workflow
}
const graph = (amount?: number): GraphDocument => ({
  nodes:
    amount === undefined
      ? []
      : [
          {
            id: node,
            typeId: 'game.economyModel',
            category: 'asset',
            position: { x: 0, y: 0 },
            params: { gameEconomyModelJson: JSON.stringify({ schema: 'economy@1', amount }) }
          }
        ],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 }
})
function canvas(id: string, amount?: number): AssetInfo {
  return {
    id,
    type: 'canvas',
    name: 'Asset ' + id,
    relativePath: '',
    version: 1,
    createdAt: '',
    updatedAt: '',
    genParams: { graphJson: graph(amount) }
  }
}
function register(id: string, doc: GraphDocument) {
  graphEditorHosts.register('asset:' + id, {
    getDocument: () => doc,
    getNode: () => null,
    updateNode: vi.fn(),
    setNodeAsset: vi.fn(),
    flush: vi.fn()
  })
}
const current = () => true
let scope: EffectScope
const setActive = vi.fn()
const addPanel = vi.fn(({ id }: { id: string }) => ({ id, api: { setActive } }))

describe('workflow canvas preflight', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, v: string) => storage.set(key, v)
    })
    vi.stubGlobal('window', { studio: {}, setTimeout, clearTimeout })
    useProjectStore().rootPath = 'C:/studio'
    useProjectStore().assets = [canvas(id, 1)]
    scope = effectScope()
    scope.run(() =>
      useEditorPanelOpener({
        dockApi: shallowRef({ getPanel: () => undefined, addPanel } as unknown as DockviewApi),
        centerReferenceId: () => 'main',
        title: () => 'Canvas'
      })
    )
  })
  afterEach(() => {
    scope.stop()
    graphEditorHosts.reset()
    vi.useRealTimers()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
  })

  it('opens the requested editor on retry and waits for the live document, even with another chat root', async () => {
    const flow = retry()
    useWorkspaceStore().setActiveDiveRootKey('file-editor-other')
    const loading = openWorkflowCanvas(flow, false, current)
    await nextTick()
    expect(addPanel).toHaveBeenCalledWith(expect.objectContaining({ id: 'canvas-editor-' + id }))
    expect(setActive).toHaveBeenCalledOnce()
    register(id, graph(5000))
    const source = await loading
    if (!source || typeof source === 'string') throw Error(String(source))
    const selection = selectWorkflowCanvas(flow, source)
    if (!selection || typeof selection === 'string') throw Error(String(selection))
    const snapshot = JSON.parse(selection.data[workflowCanvasKey(flow.nodes[0])])
    expect(snapshot.nodes[0].params.gameEconomyModelJson.amount).toBe(5000)
    expect(snapshot.assetId).toBe(id)
    await openWorkflowCanvas(flow, false, current)
    expect(addPanel).toHaveBeenCalledOnce()
  })
  it('opens a unique graph by node ID and refuses ambiguous matches', async () => {
    const flow = retry('Inspect ' + node)
    register(id, graph(2))
    expect(await openWorkflowCanvas(flow, true, current)).toMatchObject({ assetId: id })
    useProjectStore().assets.push(canvas(other, 4))
    expect(await openWorkflowCanvas(flow, true, current)).toBe('canvasAmbiguous')
    expect(addPanel).toHaveBeenCalledOnce()
  })
  it('only offers a unique matching copy for an existing empty canvas and identifies both IDs', async () => {
    const flow = retry()
    const original = graph()
    useProjectStore().assets = [canvas(id), canvas(other, 5000)]
    register(id, original)
    register(other, graph(5000))
    const source = await openWorkflowCanvas(flow, false, current)
    if (!source || typeof source === 'string') throw Error(String(source))
    expect(source).toMatchObject({ assetId: other, requestedAssetId: id })
    const selection = selectWorkflowCanvas(flow, source)
    if (!selection || typeof selection === 'string') throw Error(String(selection))
    expect(JSON.parse(selection.data[workflowCanvasKey(flow.nodes[0])])).toMatchObject({
      assetId: other,
      requestedAssetId: id
    })
    expect(original.nodes).toEqual([])
    expect(addPanel).toHaveBeenCalledTimes(2)
  })
  it('does not substitute an unknown canvas, an incomplete graph or a missing node', async () => {
    useProjectStore().assets = [canvas(other, 5000)]
    expect(await openWorkflowCanvas(retry(), true, current)).toBe('canvasNotFound')
    expect(addPanel).not.toHaveBeenCalled()
    useProjectStore().assets.push(canvas(id))
    const incomplete = graph(1)
    incomplete.nodes[0].id = 'node-other'
    register(id, incomplete)
    expect(await openWorkflowCanvas(retry(), true, current)).toBe('canvasMissingNodes')
    expect(addPanel).toHaveBeenCalledOnce()
  })
  it('reports an empty canvas when the task does not specify which nodes to recover', async () => {
    useProjectStore().assets = [canvas(id), canvas(other, 5000)]
    register(id, graph())
    const flow = retry('检查画布 ' + id + ' 的经济模型')
    expect(await openWorkflowCanvas(flow, true, current)).toBe('canvasMissingNodes')
    expect(addPanel).toHaveBeenCalledOnce()
  })
  it('refuses two matching copies of the empty original', async () => {
    useProjectStore().assets = [canvas(id), canvas(other, 5), canvas(crypto.randomUUID(), 8)]
    register(id, graph())
    expect(await openWorkflowCanvas(retry(), false, current)).toBe('canvasAmbiguous')
    expect(addPanel).toHaveBeenCalledOnce()
  })
  it('opens a remembered game canvas in the same workspace only', async () => {
    const flow = retry('检查当前画布的经济模型')
    rememberLastCanvasForWorkspace('C:/studio', id)
    register(id, graph(2))
    expect(await openWorkflowCanvas(flow, false, current)).toBeUndefined()
    expect(addPanel).not.toHaveBeenCalled()
    expect(await openWorkflowCanvas(flow, true, current)).toMatchObject({ assetId: id })
  })
  it('reopens a named live draft without creating a new one', async () => {
    const draftId = 'draft:' + crypto.randomUUID()
    useDraftStore().ensureDraftWithId(draftId, 'canvas')
    register(draftId, graph(6))
    expect(
      await openWorkflowCanvas(retry('Read economy model on canvas ' + draftId), true, current)
    ).toMatchObject({ assetId: draftId })
    expect(useDraftStore().drafts).toHaveLength(1)
  })
  it('finds newly restored assets without refreshing over unsaved edits', async () => {
    useProjectStore().assets = [canvas(id)]
    const saved = vi.fn(async () => [
      canvas(id, 42),
      canvas(other, 5000),
      canvas(crypto.randomUUID())
    ])
    Object.assign(window.studio, { listAssets: saved })
    register(id, graph())
    register(other, graph(5000))
    const selected = await openWorkflowCanvas(retry(), false, current)
    expect(selected).toMatchObject({ assetId: other, requestedAssetId: id })
    expect(saved).toHaveBeenCalledOnce()
    expect(useProjectStore().assets).toEqual([canvas(id), canvas(other, 5000)])
  })
  it('abandons discovery if the project changes before the reply', async () => {
    useProjectStore().assets = []
    Object.assign(window.studio, {
      listAssets: async () => {
        useProjectStore().sessionEpoch++
        return [canvas(id, 5)]
      }
    })
    expect(await openWorkflowCanvas(retry(), true, current)).toBe('canvasChanged')
    expect(useProjectStore().assets).toEqual([])
    expect(addPanel).not.toHaveBeenCalled()
  })
  it('recognizes short Studio draft IDs and does not open an unrelated remembered asset', async () => {
    const draftId = 'draft:live'
    useDraftStore().ensureDraftWithId(draftId, 'canvas')
    register(draftId, graph(7))
    expect(
      await openWorkflowCanvas(retry('Inspect numerical canvas draft:live'), false, current)
    ).toMatchObject({ assetId: draftId })
  })
  it('leaves unrelated and completed steps alone', async () => {
    const flow = retry()
    flow.nodes[0].status = 'completed'
    await openWorkflowCanvas(flow, true, current)
    await openWorkflowCanvas(retry('Run unit tests'), true, current)
    await openWorkflowCanvas(retry('Edit current canvas node-poster'), true, current)
    expect(addPanel).not.toHaveBeenCalled()
  })
  it('cancels when the user switches tabs before registration', async () => {
    const pending = openWorkflowCanvas(retry(), true, current)
    await nextTick()
    useWorkspaceStore().setActiveDiveRootKey('file-editor-other')
    register(id, graph(123))
    expect(await pending).toBe('canvasChanged')
  })
  it('times out instead of sending a saved document for an unmounted editor', async () => {
    vi.useFakeTimers()
    const pending = openWorkflowCanvas(retry(), true, current)
    await nextTick()
    await vi.advanceTimersByTimeAsync(5100)
    expect(await pending).toBe('canvasTimeout')
  })
})
