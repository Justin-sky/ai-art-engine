import { LiveSteering } from '../src/main/agent/liveSteering'
import { existsSync, readdirSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runCanvasAgent } from '../src/main/agent/canvasAgent'
import { runExternal } from '../src/main/agent/externalTransport'
import type { TeamEvent } from '../src/main/agent/teamTasks'
import { externalIds } from '../src/shared/agents'

vi.mock('../src/main/agent/externalTransport', () => ({ runExternal: vi.fn() }))
const external = vi.mocked(runExternal)
const reply = (value: object) => ({ text: JSON.stringify(value), input: 123, output: 12 })
const edit = { tool: 'graph_edit', args: { ops: [{ op: 'node_add', typeId: 'text.plain' }] } }
const run = { tool: 'task_run', args: { nodeIds: ['new-node'] } }
const done = reply({ answer: 'Added and ran the requested node.' })
function setup() {
  const controller = new AbortController()
  const event = vi.fn<(event: TeamEvent) => void>()
  const call = vi.fn(async (name: string, _args: Record<string, unknown>) => name + ' result')
  const tools = ['graph_read', 'graph_node_types', 'graph_edit', 'task_run', 'task_status'].map(
    (name) => ({ name, description: name, inputSchema: { type: 'object' } })
  )
  const input = {
    id: 'codex' as const,
    signal: controller.signal,
    objective: 'Add and run a node',
    event,
    tools,
    call
  }
  return { input, call, event, controller }
}
beforeEach(() => {
  external.mockReset()
})

describe('external canvas agent', () => {
  it.each(externalIds)('delegates one locked decision per turn to %s', async (id) => {
    const { input, call, event } = setup()
    const lookup = { tool: 'graph_node_types', args: { typeId: 'text.plain' } }
    const status = { tool: 'task_status', args: { mcpTaskId: 'task-1' } }
    const actions = [lookup, edit, run, status]
    const dirs = new Set<string>()
    external.mockImplementation(async (request) => {
      expect(request.id).toBe(id)
      expect(request.locked).toBe(true)
      expect(await request.approve('request', 'detail')).toBe(false)
      expect(readdirSync(request.cwd)).toEqual([])
      dirs.add(request.cwd)
      request.onText('private text')
      request.onTool({ id: 'private', name: 'private', state: 'start' })
      const step = dirs.size - 1
      expect(request.prompt).toContain(input.objective)
      expect(request.prompt).toContain(call.mock.calls[step][0] + ' result')
      return actions[step] ? reply(actions[step]) : done
    })
    await expect(runCanvasAgent({ ...input, id })).resolves.toBe(
      'Added and ran the requested node.'
    )
    expect(dirs.size).toBe(5)
    for (const cwd of dirs) expect(existsSync(cwd)).toBe(false)
    expect(call.mock.calls).toEqual([
      ['graph_read', {}],
      ...actions.map((action) => [action.tool, action.args])
    ])
    const events = event.mock.calls.map(([e]) => e)
    expect(events.filter((e) => e.type === 'usage')).toHaveLength(5)
    expect(events.filter((e) => e.type === 'progress_note')).toHaveLength(2)
    expect(JSON.stringify(events)).not.toMatch(/private|ops|graph_read result/)
  })

  it('repairs one malformed decision without executing embedded actions', async () => {
    const { input, call } = setup()
    external
      .mockResolvedValueOnce({ text: 'I will now call ' + reply(edit).text })
      .mockResolvedValueOnce(reply({ answer: '<analysis>private</analysis>No action taken' }))
    await expect(runCanvasAgent(input)).resolves.toBe('No action taken')
    expect(external.mock.calls[1][0].prompt).toContain('Invalid reply')
    expect(call.mock.calls).toEqual([['graph_read', {}]])
  })

  it.each([
    { tool: 'shell', args: {} },
    { tool: 'task_run', args: [] },
    { ...edit, answer: 'done' },
    { tool: 'graph_edit', args: {} }
  ])('refuses invalid or unavailable requests %j', async (action) => {
    const { input, call } = setup()
    input.tools = input.tools.filter((t) => t.name !== 'graph_edit')
    input.tools.push({ name: 'shell', description: 'unsafe-tool', inputSchema: { type: 'object' } })
    external.mockResolvedValue(reply(action))
    await expect(runCanvasAgent(input)).rejects.toMatchObject({ code: 'agents.canvasInvalid' })
    expect(call.mock.calls).toEqual([['graph_read', {}]])
    expect(external).toHaveBeenCalledTimes(2)
    expect(external.mock.calls[0][0].prompt).not.toContain('unsafe-tool')
  })

  it('limits repeated reads, history growth and writes on the final turn', async () => {
    const { input, call } = setup()
    call.mockResolvedValue('x'.repeat(150_000))
    external.mockImplementation(async ({ prompt }) => {
      expect(prompt.length).toBeLessThan(50_000)
      expect(prompt).toContain('[truncated]')
      return reply(prompt.includes('Final turn') ? edit : { tool: 'graph_read', args: {} })
    })
    await expect(runCanvasAgent(input)).rejects.toMatchObject({ code: 'agents.canvasLimit' })
    expect(external).toHaveBeenCalledTimes(8)
    expect(call.mock.calls.every(([name]) => name === 'graph_read')).toBe(true)
  })

  it('does not retry or swallow a denied write even after a successful edit', async () => {
    const { input, call, event } = setup()
    const error = new Error('declined')
    call.mockResolvedValueOnce('snapshot').mockResolvedValueOnce('edited').mockRejectedValue(error)
    external.mockResolvedValueOnce(reply(edit)).mockResolvedValue(reply(run))
    await expect(runCanvasAgent(input)).rejects.toBe(error)
    expect(external).toHaveBeenCalledTimes(2)
    expect(call).toHaveBeenCalledTimes(3)
    expect(event).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'task_run', state: 'error' })
    )
    expect(event.mock.calls.filter(([e]) => e.type === 'progress_note')).toHaveLength(1)
  })

  it('prevents replaying a successful run with reordered arguments', async () => {
    const { input, call } = setup()
    const args = { ...run.args, wait: true }
    external
      .mockResolvedValueOnce(reply({ ...run, args }))
      .mockResolvedValue(reply({ ...run, args: { wait: true, ...run.args } }))
    await expect(runCanvasAgent(input)).rejects.toMatchObject({ code: 'agents.canvasInvalid' })
    expect(call.mock.calls).toEqual([
      ['graph_read', {}],
      ['task_run', args]
    ])
  })

  it('never requests a decision without a permitted initial canvas read', async () => {
    const { input, call } = setup()
    await expect(runCanvasAgent({ ...input, tools: [] })).rejects.toMatchObject({
      code: 'agents.canvasInvalid'
    })
    expect(call).not.toHaveBeenCalled()
    call.mockRejectedValueOnce(new Error('canvas not available'))
    await expect(runCanvasAgent(input)).rejects.toThrow('canvas not available')
    expect(external).not.toHaveBeenCalled()
  })

  it('preserves the confirmed edit if the final model request fails', async () => {
    const { input, event } = setup()
    external
      .mockResolvedValueOnce(reply(edit))
      .mockRejectedValue(new Error('transport disconnected'))
    const answer = await runCanvasAgent(input)
    const note = event.mock.calls.flatMap(([e]) => (e.type === 'progress_note' ? [e.text] : []))
    expect(note).toHaveLength(1)
    expect(answer).toContain(note[0])
    expect(answer).not.toContain('transport disconnected')
    expect(existsSync(external.mock.calls[1][0].cwd)).toBe(false)
  })

  it('does not act on a late response or convert cancellation into a partial success', async () => {
    const { input, controller, call } = setup()
    const cancelled = new Error('cancelled')
    external.mockResolvedValueOnce(reply(edit)).mockImplementationOnce(async () => {
      controller.abort(cancelled)
      return reply(run)
    })
    await expect(runCanvasAgent(input)).rejects.toBe(cancelled)
    expect(call.mock.calls).toEqual([
      ['graph_read', {}],
      ['graph_edit', edit.args]
    ])
    expect(existsSync(external.mock.calls[1][0].cwd)).toBe(false)
  })
})

it('retains canvas edits and does not dispatch a stale generation when steered', async () => {
  const steering = new LiveSteering()
  const { input, call } = setup()
  external
    .mockResolvedValueOnce(reply(edit))
    .mockImplementationOnce(async () => {
      steering.receive('stop after editing')
      return reply(run)
    })
    .mockResolvedValueOnce(done)
  await runCanvasAgent({ ...input, steering })
  expect(call.mock.calls.map(([name]) => name)).toEqual(['graph_read', 'graph_edit'])
  expect(external.mock.calls[2][0].prompt).toContain('stop after editing')
  expect(external.mock.calls[2][0].prompt).toContain('graph_edit result')
})
