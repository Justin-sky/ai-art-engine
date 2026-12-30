import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IpcChannels } from '@shared/ipc'
import { broadcastToAllWindows } from '../src/main/broadcast'
import {
  abortActiveMcpCanvasRuns,
  callInProcessMcpTool
} from '../src/main/services/mcpServerService'

const state = vi.hoisted(() => ({ root: '', send: vi.fn() }))
vi.mock('electron', () => ({ app: {}, ipcMain: {} }))
vi.mock('../src/main/broadcast', () => ({ broadcastToAllWindows: vi.fn() }))
vi.mock('../src/main/mainWindowRef', () => ({
  getMainWindowRef: () => ({ webContents: { send: state.send } })
}))
vi.mock('../src/main/services/modelProviders', () => ({ modelProviderFacade: {} }))
vi.mock('../src/main/services/videoJobService', () => ({ videoJobService: {} }))
vi.mock('../src/main/services/claudeSkillRuntime', () => ({
  discoverInstalledClaudeSkills: () => []
}))
vi.mock('../src/main/services/projectService', () => ({
  projectService: {
    isOpen: () => Boolean(state.root),
    getRoot: () => state.root,
    listAssets: () => []
  }
}))

const ctx = { canvasAgentRoot: '', sessionId: 'agent-owner', workerSlot: 'pi-slot-1' }
const assetId = 'draft:live'
const edit = { assetId, ops: [{ op: 'node_select', nodeId: 'a' }] }
const broadcasts = vi.mocked(broadcastToAllWindows)

describe('scoped canvas MCP calls', () => {
  beforeEach(() => {
    broadcasts.mockClear()
    state.send.mockClear()
    state.root = ''
    vi.useFakeTimers()
  })

  afterEach(() => {
    abortActiveMcpCanvasRuns()
    vi.useRealTimers()
  })

  it('reads a projectless draft via live IPC and cancels without an edit event', async () => {
    const controller = new AbortController()
    const read = callInProcessMcpTool(
      'graph_read',
      { assetId, nodeId: 'a', includeParams: true },
      { ...ctx, signal: controller.signal }
    )
    expect(state.send).toHaveBeenCalledWith(
      IpcChannels.MCP_GRAPH_EDIT,
      expect.objectContaining({
        assetId,
        canvasAgentRoot: '',
        ops: [],
        readGraph: { includeParams: true, nodeIds: ['a'] }
      })
    )
    expect(broadcasts).not.toHaveBeenCalled()
    controller.abort()
    await vi.advanceTimersByTimeAsync(100)
    expect((await read).error).toBeTruthy()
  })

  it.each(['abort', 'switch'])('rechecks %s after waiting in the edit queue', async (change) => {
    const first = callInProcessMcpTool('graph_edit', edit, ctx)
    await vi.advanceTimersByTimeAsync(0)
    const controller = new AbortController()
    const queued = callInProcessMcpTool('graph_edit', edit, { ...ctx, signal: controller.signal })
    if (change === 'abort') controller.abort()
    else state.root = '/another'
    await vi.runAllTimersAsync()
    await first
    expect((await queued).error).toBeTruthy()
    expect(state.send).toHaveBeenCalledTimes(1)
  })

  it('refuses ambiguous targets and passes the project pin to the run queue', async () => {
    expect(
      (await callInProcessMcpTool('graph_edit', { ...edit, assetId: 'current' }, ctx)).error
    ).toBeTruthy()
    expect((await callInProcessMcpTool('task_run', { assetId }, ctx)).error).toBeTruthy()
    expect(broadcasts).not.toHaveBeenCalled()
    expect(state.send).not.toHaveBeenCalled()
    const run = callInProcessMcpTool('task_run', { assetId, nodeId: 'a' }, ctx)
    await vi.advanceTimersByTimeAsync(0)
    expect(state.send).toHaveBeenCalledWith(
      IpcChannels.MCP_TASK_RUN,
      expect.objectContaining({
        assetId,
        nodeIds: ['a'],
        sessionId: ctx.sessionId,
        canvasAgentRoot: ''
      })
    )
    await vi.runAllTimersAsync()
    await run
  })

  it('releases the canvas if the renderer disappears during dispatch', async () => {
    state.send.mockImplementationOnce(() => {
      throw new Error('Window closed')
    })
    const args = { assetId, nodeId: 'a' }
    expect((await callInProcessMcpTool('task_run', args, ctx)).error).toContain('Window closed')
    const next = callInProcessMcpTool('task_run', args, ctx)
    await vi.runAllTimersAsync()
    expect((await next).error).toBeUndefined()
    expect(state.send).toHaveBeenCalledTimes(2)
  })
})
