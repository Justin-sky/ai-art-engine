import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNodeFromType, type GraphDocument } from '@shared/graph'
import type { AssetInfo } from '@shared/domain'
import { useDraftStore } from '../src/renderer/src/stores/drafts'
import { useWorkspaceStore } from '../src/renderer/src/stores/workspace'
import { useProjectStore } from '../src/renderer/src/stores/project'
import { useGraphTaskStore } from '../src/renderer/src/stores/graphTasks'
import { graphEditorHosts } from '../src/renderer/src/features/graph/model/graphEditorHosts'
import { graphRunHosts } from '../src/renderer/src/features/graph/model/graphRunHosts'
import { activeAgentCanvas } from '../src/renderer/src/features/mcp/activeAgentCanvas'
import { handleGraphEdit, handleTaskRun } from '../src/renderer/src/features/mcp/mcpTaskRunner'

const studio = {
  reportMcpGraphEdit: vi.fn(),
  reportMcpTask: vi.fn(),
  updateAsset: vi.fn(async (asset: AssetInfo) => asset)
}
const scope = { assetId: 'draft:live', canvasAgentRoot: '' }

function mountDraft() {
  const { assetId } = scope
  const drafts = useDraftStore()
  drafts.ensureDraftWithId(assetId, 'canvas')
  drafts.updateDraft(assetId, { name: 'Live board' })
  const workspace = useWorkspaceStore()
  workspace.openCanvasEditor(assetId)
  workspace.setActiveDiveRootKey('canvas-editor-' + assetId)
  const text = createNodeFromType('text.plain', { x: 10, y: 20 }, { id: 'a' })
  Object.assign(text.params, {
    text: 'unsaved text',
    apiKey: 'not-for-sharing',
    nested: { password: 'not-for-sharing' },
    previewDataUrl: 'data:image/png;base64,secret'
  })
  let graph: GraphDocument = {
    nodes: [text, createNodeFromType('asset.image', { x: 40, y: 20 }, { id: 'b' })],
    edges: [{ id: 'e', source: 'a', target: 'b', sourcePort: 'out', targetPort: 'in-text' }],
    viewport: { x: 0, y: 0, zoom: 1 }
  }
  const apply = vi.fn((next: GraphDocument) => {
    graph = next
  })
  const hostId = 'asset:' + assetId
  graphEditorHosts.register(hostId, {
    getNode: (id) => graph.nodes.find((node) => node.id === id) ?? null,
    getDocument: () => graph,
    updateNode: vi.fn(),
    setNodeAsset: vi.fn(),
    applyExternalGraph: apply,
    flush: vi.fn()
  })
  workspace.selectGraphNode('a', hostId)
  return { apply, workspace, drafts }
}

describe('live @agent canvas operations', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('window', { studio, setTimeout, clearTimeout, setInterval, clearInterval })
  })

  afterEach(() => {
    graphEditorHosts.reset()
    graphRunHosts.reset()
    vi.restoreAllMocks()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
  })

  it('reads unsaved draft nodes and selection, then reflects live edits without saving a project', async () => {
    const { apply } = mountDraft()
    expect(activeAgentCanvas()).toEqual({ assetId: scope.assetId, name: 'Live board' })
    await handleGraphEdit({
      ...scope,
      requestId: 'read',
      ops: [],
      readGraph: { includeParams: true, nodeIds: ['a'] }
    })
    const result = studio.reportMcpGraphEdit.mock.calls[0][0]
    expect(result).toMatchObject({
      ok: true,
      graph: {
        assetName: 'Live board',
        selectedNodeId: 'a',
        nodeCount: 2,
        nodes: [{ id: 'a', params: { text: 'unsaved text' } }],
        edges: [{ from: 'a', to: 'b' }]
      }
    })
    expect(JSON.stringify(result)).not.toMatch(/not-for-sharing|base64/)
    expect(apply).not.toHaveBeenCalled()
    await handleGraphEdit({
      ...scope,
      requestId: 'edit',
      ops: [{ op: 'node_update', nodeId: 'a', title: 'Changed' }]
    })
    expect(apply).toHaveBeenCalledTimes(1)
    await handleGraphEdit({
      ...scope,
      requestId: 'reread',
      ops: [],
      readGraph: { includeParams: false, nodeIds: [] }
    })
    const { graph } = studio.reportMcpGraphEdit.mock.calls[2][0]
    expect(graph.nodes[0].title).toBe('Changed')
    expect(graph.nodes[0]).not.toHaveProperty('params')
  })

  it('adds and connects nodes on the live saved canvas and runs only the requested text node', async () => {
    const project = useProjectStore()
    const assetId = 'saved'
    const canvasAgentRoot = '/studio'
    const hostId = 'asset:' + assetId
    project.rootPath = canvasAgentRoot
    let graph: GraphDocument = { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
    project.assets = [
      {
        id: assetId,
        type: 'canvas',
        name: 'Poster',
        genParams: { graphJson: graph }
      } as AssetInfo
    ]
    const workspace = useWorkspaceStore()
    workspace.openCanvasEditor(assetId)
    workspace.setActiveDiveRootKey('canvas-editor-' + assetId)
    graphEditorHosts.register(hostId, {
      getNode: (id) => graph.nodes.find((node) => node.id === id) ?? null,
      getDocument: () => graph,
      updateNode: vi.fn(),
      setNodeAsset: vi.fn(),
      applyExternalGraph: (next) => {
        graph = next
      },
      flush: vi.fn()
    })
    await handleGraphEdit({
      assetId,
      canvasAgentRoot,
      requestId: 'add-and-connect',
      ops: [
        {
          op: 'node_upsert',
          nodeId: 'caption',
          typeId: 'text.plain',
          params: { text: 'Lighthouse' }
        },
        { op: 'node_upsert', nodeId: 'poster', typeId: 'asset.image' },
        {
          op: 'edge_connect',
          fromNodeId: 'caption',
          fromPort: 'out',
          toNodeId: 'poster',
          toPort: 'in-text'
        }
      ]
    })
    expect(studio.reportMcpGraphEdit).toHaveBeenCalledWith(
      expect.objectContaining({ ok: true, assetId })
    )
    expect(graph.edges).toMatchObject([{ source: 'caption', target: 'poster' }])
    graphRunHosts.register(hostId, {
      runStates: {},
      isRunning: ref(false),
      runningTargetNodeId: ref(null),
      blockedNodeIds: ref(new Set<string>()),
      activeRunNodeIds: ref(new Set<string>()),
      runToNode: vi.fn(),
      stopWorkflow: vi.fn(),
      toggleNodeRun: vi.fn()
    })
    const queue = useGraphTaskStore()
    const enqueue = vi.spyOn(queue, 'enqueueWorkflow')
    await handleTaskRun({
      assetId,
      canvasAgentRoot,
      sessionId: 'owner',
      mcpTaskId: 'run-caption',
      nodeIds: ['caption']
    })
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { kind: 'asset', assetId, hostId },
        targetNodeIds: ['caption'],
        liveCanvasSync: true
      })
    )
    await vi.waitFor(
      () =>
        expect(studio.reportMcpTask).toHaveBeenCalledWith(
          expect.objectContaining({ mcpTaskId: 'run-caption', phase: 'finished', status: 'done' })
        ),
      { timeout: 3000 }
    )
    expect(studio.updateAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        id: assetId,
        genParams: expect.objectContaining({
          graphJson: expect.objectContaining({
            runStates: expect.objectContaining({
              caption: expect.objectContaining({ status: 'done' })
            })
          })
        })
      })
    )
  })

  it.each(['project', 'tab', 'closed'])(
    'rejects stale %s without opening or recreating anything',
    async (change) => {
      const { apply, workspace, drafts } = mountDraft()
      if (change === 'project') useProjectStore().rootPath = '/new'
      if (change === 'tab') workspace.setActiveDiveRootKey('file-editor-other')
      if (change === 'closed') drafts.removeDraft(scope.assetId)
      await handleGraphEdit({
        ...scope,
        requestId: change,
        ops: [{ op: 'node_delete', nodeId: 'a' }]
      })
      await handleTaskRun({ ...scope, mcpTaskId: change, nodeIds: ['a'] })
      expect(studio.reportMcpGraphEdit).toHaveBeenCalledWith(expect.objectContaining({ ok: false }))
      expect(studio.reportMcpTask).toHaveBeenCalledWith(
        expect.objectContaining({ phase: 'failed' })
      )
      expect(apply).not.toHaveBeenCalled()
      if (change === 'closed') expect(drafts.getDraft(scope.assetId)).toBeNull()
    }
  )

  it('rejects nested stage operations and missing execution nodes without any fallback', async () => {
    const { apply } = mountDraft()
    await handleGraphEdit({
      ...scope,
      requestId: 'stage',
      ops: [
        { op: 'node_update', nodeId: 'a', params: { directorStageOps: [{ op: 'select_scene' }] } }
      ]
    })
    expect(studio.reportMcpGraphEdit).toHaveBeenCalledWith(expect.objectContaining({ ok: false }))
    expect(apply).not.toHaveBeenCalled()
    const enqueue = vi.spyOn(useGraphTaskStore(), 'enqueueWorkflow')
    await handleTaskRun({ ...scope, mcpTaskId: 'missing-node', nodeIds: ['missing'] })
    expect(studio.reportMcpTask).toHaveBeenCalledWith(expect.objectContaining({ phase: 'failed' }))
    expect(enqueue).not.toHaveBeenCalled()
  })
})
