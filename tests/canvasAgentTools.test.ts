import { describe, expect, it, vi } from 'vitest'
import { canvasAgentTools, resolveCanvasAgentTurn } from '../src/main/agent/canvasAgentTools'
import type { PiAskUserBroker } from '../src/main/agent/piGovernance'
import type { McpToolCallOutcome } from '../src/shared/mcpProtocol'

const target = { assetId: 'canvas-a', projectRoot: '/studio' }
const turn = { ...target, task: 'Add a title', id: 'codex' as const }
const op = { op: 'node_upsert', nodeId: 'title', typeId: 'text.plain', params: { text: 'Title' } }

function setup() {
  const controller = new AbortController()
  const ctx = { sessionId: 'owner', runId: 'run', signal: controller.signal }
  const ask = vi.fn<PiAskUserBroker['ask']>(async ({ options }) => ({
    requestId: '1',
    answer: options![1]
  }))
  const invoke = vi
    .fn<() => Promise<McpToolCallOutcome>>()
    .mockResolvedValue({ result: { assetId: target.assetId } })
  const approvals = new Set<string>()
  const next = (overrides: Partial<Parameters<typeof canvasAgentTools>[0]> = {}) =>
    canvasAgentTools({ ...turn, ...overrides }, ctx, { ask }, invoke, approvals)
  return { controller, ask, invoke, next, ...next() }
}

describe('canvas agent scope', () => {
  it('requires the same project and a concrete target when starting a turn', () => {
    const input = {
      sessionId: 'owner',
      mode: 'craft' as const,
      task: '@codex Add a title',
      canvasAgent: target
    }
    expect(resolveCanvasAgentTurn(input, '/studio')).toEqual(turn)
    expect(resolveCanvasAgentTurn(input, '/elsewhere')).toBeUndefined()
    expect(resolveCanvasAgentTurn({ ...input, workspace: '/elsewhere' }, '/studio')).toBeUndefined()
    expect(
      resolveCanvasAgentTurn({ ...input, canvasAgent: { ...target, assetId: 'active' } }, '/studio')
    ).toBeUndefined()
    expect(
      resolveCanvasAgentTurn({ ...input, canvasAgent: { ...target, projectRoot: '' } }, '')
    ).toBeUndefined()
  })
  it.each([
    ['project_open', { path: '/elsewhere' }],
    ['studio__graph_edit', { ops: [op] }],
    ['graph_read', { assetId: 'canvas-b' }],
    ['graph_edit', { ops: [op], hostId: 'asset:canvas-b' }],
    ['graph_edit', { ops: [op, { op: 'project_update' }] }],
    ['graph_edit', { ops: [{ ...op, openDive: true }] }],
    ['graph_edit', { ops: [{ ...op, params: { 'foo.__proto__.bar': true } }] }],
    ['graph_edit', { ops: [{ op: 'node_update', params: { title: 'implicit selection' } }] }],
    ['task_run', { nodeIds: [] }],
    ['task_run', { nodeIds: ['title', ''] }],
    ['task_run', { nodeId: 'title', assetId: 'canvas-b' }],
    ['task_status', { mcpTaskId: 'other' }]
  ] as const)('blocks unscoped %s before approval or dispatch', async (name, args) => {
    const { call, ask, invoke } = setup()
    await expect(call(name, args)).rejects.toMatchObject({ code: 'agents.canvasTool' })
    expect(ask).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
  })
  it('pins the target even when reading and strips media and secrets from tool results', async () => {
    const { call, ask, invoke } = setup()
    invoke.mockResolvedValueOnce({
      result: {
        assetId: target.assetId,
        selectedNodeId: 'title',
        params: {
          text: 'hello',
          api_key: 'secret',
          password: 'secret',
          image: 'data:image/png;base64,secret'
        }
      }
    })
    const read = await call('graph_read', {
      assetId: 'current',
      nodeId: 'title',
      includeParams: true
    })
    expect(JSON.parse(read)).toEqual({
      assetId: 'canvas-a',
      selectedNodeId: 'title',
      params: { text: 'hello' }
    })
    expect(invoke).toHaveBeenCalledWith(
      'graph_read',
      { assetId: 'canvas-a', nodeId: 'title', includeParams: true },
      expect.objectContaining({ canvasAgentRoot: '/studio', sessionId: 'owner' })
    )
    expect(ask).not.toHaveBeenCalled()
  })
  it('uses the exact approved batch, waits for the selected nodes and only follows its own runs', async () => {
    const { call, ask, invoke } = setup()
    const ops = [
      op,
      { op: 'node_upsert', nodeId: 'img', typeId: 'asset.image' },
      {
        op: 'edge_connect',
        fromNodeId: 'title',
        toNodeId: 'img',
        fromPort: 'out',
        toPort: 'in-text'
      }
    ]
    await call('graph_edit', { ops, autoLayout: true })
    expect(JSON.parse(ask.mock.calls[0][0].hint!)).toMatchObject({ ops, autoLayout: true })
    expect(invoke).toHaveBeenCalledWith(
      'graph_edit',
      { assetId: 'canvas-a', ops, autoLayout: true },
      expect.anything()
    )
    invoke.mockResolvedValueOnce({ result: { assetId: 'canvas-a', mcpTaskId: 'owned' } })
    await call('task_run', { nodeId: 'img', wait: false })
    expect(invoke).toHaveBeenCalledWith(
      'task_run',
      { assetId: 'canvas-a', nodeIds: ['img'], wait: true },
      expect.anything()
    )
    await call('task_status', { mcpTaskId: 'owned' })
    await expect(call('task_status', { mcpTaskId: 'other' })).rejects.toThrow()
    expect(ask).toHaveBeenCalledTimes(2)
    expect(invoke).toHaveBeenCalledTimes(3)
  })
  it('can grant both operations from a run and still checks every target and argument', async () => {
    const { call, ask, invoke, next } = setup()
    ask.mockImplementationOnce(async ({ options }) => {
      expect(options).toEqual(['拒绝', '允许一次', '本次对话始终允许'])
      return { requestId: '1', answer: options![2] }
    })
    await call('task_run', { nodeId: 'title' })
    await call('graph_edit', { ops: [op] })
    await next().call('task_run', { nodeId: 'title' })
    await expect(call('graph_edit', { assetId: 'other', ops: [op] })).rejects.toThrow()
    await expect(call('task_run', { nodeIds: [] })).rejects.toThrow()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledTimes(3)

    for (const scope of [
      { id: 'claude' as const },
      { assetId: 'other' },
      { projectRoot: '/other' }
    ]) {
      ask.mockResolvedValueOnce({ requestId: '2', answer: null })
      await expect(next(scope).call('graph_edit', { ops: [op] })).rejects.toMatchObject({
        code: 'agents.canvasDeclined'
      })
    }
    expect(ask).toHaveBeenCalledTimes(4)
    expect(invoke).toHaveBeenCalledTimes(3)
  })
  it('does not remember custom answers, failed edits or a stale canvas', async () => {
    const { call, ask, invoke, next } = setup()
    ask.mockImplementation(async ({ options }) => ({
      requestId: '1',
      answer: options![2]
    }))
    ask.mockResolvedValueOnce({ requestId: '1', answer: '本次对话始终允许', fromCustom: true })
    await expect(call('graph_edit', { ops: [op] })).rejects.toMatchObject({
      code: 'agents.canvasDeclined'
    })
    expect(invoke).not.toHaveBeenCalled()
    invoke.mockResolvedValueOnce({ error: 'failed' })
    await expect(call('graph_edit', { ops: [op] })).rejects.toThrow('failed')
    invoke.mockResolvedValueOnce({ result: { assetId: 'other' } })
    await expect(call('graph_edit', { ops: [op] })).rejects.toMatchObject({
      code: 'agents.canvasTool'
    })
    await next().call('task_run', { nodeId: 'title' })
    expect(ask).toHaveBeenCalledTimes(4)
  })
  it('ignores typed confirmations and stops if the turn is aborted while awaiting permission', async () => {
    const { controller, call, ask, invoke } = setup()
    ask.mockImplementationOnce(async ({ options }) => ({
      requestId: '1',
      answer: options![1],
      fromCustom: true
    }))
    await expect(call('graph_edit', { ops: [op] })).rejects.toMatchObject({
      code: 'agents.canvasDeclined'
    })
    const pending = call('task_run', { nodeId: 'title' })
    controller.abort()
    await expect(pending).rejects.toThrow()
    expect(invoke).not.toHaveBeenCalled()
  })
})
