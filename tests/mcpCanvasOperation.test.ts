import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IpcChannels } from '@shared/ipc'
import {
  clearActiveHarnessRunState,
  setActiveHarnessRunState
} from '@shared/harnessActiveRunAccess'
import { broadcastToAllWindows } from '../src/main/broadcast'
import {
  abortActiveMcpCanvasRuns,
  callInProcessMcpTool
} from '../src/main/services/mcpServerService'

vi.mock('electron', () => ({ app: {}, ipcMain: {} }))
vi.mock('../src/main/broadcast', () => ({ broadcastToAllWindows: vi.fn() }))
vi.mock('../src/main/services/modelProviders', () => ({ modelProviderFacade: {} }))
vi.mock('../src/main/services/videoJobService', () => ({ videoJobService: {} }))
vi.mock('../src/main/services/claudeSkillRuntime', () => ({
  discoverInstalledClaudeSkills: () => []
}))
vi.mock('../src/main/services/skillMarketService', () => ({
  readInstalledWorkflowPlan: (id: string) => ({
    ok: true,
    bundle: { id, plan: { nodes: [{ key: 'text', typeId: 'text.plain' }], edges: [] } }
  })
}))
vi.mock('../src/main/services/projectService', () => ({
  projectService: {
    isOpen: () => true,
    getRoot: () => '/mock/workspace',
    listAssets: () => [
      {
        id: 'board',
        name: 'Board',
        type: 'canvas',
        genParams: { graphJson: { nodes: [], edges: [] } }
      }
    ],
    createAsset: ({ type }: { type: string }) => ({ id: 'new', name: 'New', type })
  }
}))

const owner = { sessionId: 'chat-a', runId: 'run-a' }
const operation = { type: 'canvas-operation', ...owner }
const broadcasts = vi.mocked(broadcastToAllWindows)

function harnessEvents() {
  return broadcasts.mock.calls
    .filter(([channel]) => channel === IpcChannels.HARNESS_EVENT)
    .map(([, payload]) => payload)
}

describe('canvas operations from in-process MCP calls', () => {
  beforeEach(() => {
    broadcasts.mockClear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    clearActiveHarnessRunState()
    abortActiveMcpCanvasRuns()
    vi.useRealTimers()
  })

  it.each(['canvas', 'subgraph'])('reports a successful %s creation to its owner', async (type) => {
    const result = await callInProcessMcpTool('asset_create', { type }, owner)
    expect(result).toMatchObject({ result: { assetId: 'new', type } })
    expect(harnessEvents()).toEqual([operation])
  })

  it.each([
    {
      tool: 'mcp__studio__graph_edit',
      args: { assetId: 'board', ops: [{ op: 'auto_layout' }] },
      channel: IpcChannels.MCP_GRAPH_EDIT
    },
    {
      tool: 'workflow_use_installed',
      args: { id: 'sample', assetId: 'board', mode: 'merge' },
      channel: IpcChannels.MCP_GRAPH_EDIT
    },
    {
      tool: 'task_run',
      args: { assetId: 'board', wait: false },
      channel: IpcChannels.MCP_TASK_RUN
    },
    {
      tool: 'graph_icon_refine',
      args: { assetId: 'board', splitNodeId: 'split', cellKey: '1' },
      channel: IpcChannels.MCP_GRAPH_ICON_REFINE
    }
  ])('signals $tool at dispatch, before any renderer reply', async ({ tool, args, channel }) => {
    const result = callInProcessMcpTool(tool, args, owner)
    await vi.advanceTimersByTimeAsync(0)
    expect(broadcasts).toHaveBeenCalledWith(channel, expect.objectContaining({ assetId: 'board' }))
    expect(harnessEvents()).toEqual([operation])
    // No renderer is attached. Drain the reply timeouts without waiting in real time.
    await vi.runAllTimersAsync()
    await result
    expect(harnessEvents()).toEqual([operation])
  })

  it('does not signal when a workflow only returns its blueprint', async () => {
    const result = await callInProcessMcpTool(
      'workflow_use_installed',
      { id: 'sample', mode: 'blueprint' },
      owner
    )
    expect(result).toMatchObject({ result: { mode: 'blueprint' } })
    expect(broadcasts).not.toHaveBeenCalledWith(IpcChannels.MCP_GRAPH_EDIT, expect.anything())
    expect(harnessEvents()).toEqual([])
  })

  it('ignores graph reads, unrelated writes and edits rejected before dispatch', async () => {
    const read = await callInProcessMcpTool('graph_read', { assetId: 'board' }, owner)
    expect(read).toMatchObject({ result: { assetId: 'board' } })
    const image = await callInProcessMcpTool('asset_create', { type: 'image' }, owner)
    expect(image).toMatchObject({ result: { type: 'image' } })
    const invalid = await callInProcessMcpTool('graph_edit', { ops: [] }, owner)
    expect(invalid.error).toBeTruthy()
    expect(broadcasts).not.toHaveBeenCalledWith(IpcChannels.MCP_GRAPH_EDIT, expect.anything())
    expect(harnessEvents()).toEqual([])
  })

  it('does not attribute an external canvas creation to the foreground chat', async () => {
    setActiveHarnessRunState('other-run', 'craft', 'foreground')
    const result = await callInProcessMcpTool('asset_create', { type: 'canvas' })
    expect(result).toMatchObject({ result: { type: 'canvas' } })
    expect(harnessEvents()).toEqual([])
  })

  it('keeps the background owner even while another chat is active', async () => {
    setActiveHarnessRunState('other-run', 'craft', 'foreground')
    await callInProcessMcpTool('asset_create', { type: 'canvas' }, owner)
    expect(harnessEvents()).toEqual([operation])
  })
})
