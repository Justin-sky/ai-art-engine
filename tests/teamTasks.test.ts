import { LiveSteering } from '../src/main/agent/liveSteering'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { defaultRsiConfig } from '../src/shared/rsi'
import { validAgentPlan, type AgentPlan } from '../src/shared/agents'
import type { WorkflowWorker } from '../src/shared/agentWorkflow'
import { prepareTeam, runTeamTask, type TeamContext } from '../src/main/agent/teamTasks'
import { runRsiLoop } from '../src/main/agent/rsiLoop'
import { WorkflowReports } from '../src/main/agent/workflowReports'
import { runExternal, hasAgent } from '../src/main/agent/externalTransport'

vi.mock('../src/main/agent/externalTransport', () => ({ runExternal: vi.fn(), hasAgent: vi.fn() }))
const external = vi.mocked(runExternal)
let root: string
let workspace: string
let ctx: TeamContext
const approve = vi.fn(async () => true)
const objective = 'Fix the typo'
const write = {
  actions: [{ op: 'write', path: 'file.txt', content: 'fixed' }],
  answer: 'lead draft'
}
const answer = (value: object, input = 120) => ({ text: JSON.stringify(value), input, output: 30 })
const grade = { score: 95, pass: true, reason: 'passed' }
const single: AgentPlan = { mode: 'single', members: [{ id: 'codex' }], allowEdits: true }
const multi: AgentPlan = {
  mode: 'multi',
  members: [{ id: 'codex' }, { id: 'claude' }],
  allowEdits: true
}
const team: AgentPlan = {
  mode: 'multi-rsi',
  members: [{ id: 'codex' }, { id: 'claude' }, { id: 'opencode' }]
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'team-test-'))
  workspace = join(root, 'project')
  mkdirSync(workspace)
  writeFileSync(join(workspace, 'file.txt'), 'typo')
  ctx = { signal: new AbortController().signal, plan: single, event: vi.fn() }
  approve.mockReset().mockResolvedValue(true)
  external.mockReset()
  vi.mocked(hasAgent).mockResolvedValue(true)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))
const run = () => runTeamTask({ ...ctx, workspace, approve, objective })
const notes = () =>
  vi.mocked(ctx.event).mock.calls.flatMap(([e]) => (e.type === 'progress_note' ? [e.text] : []))
function projectReference(prompt: string) {
  const payload = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1))
  expect(payload.workspace.folder).toBe('project')
  expect(payload.workspace.root).toBeTruthy()
  expect(prompt).toContain('temporary scratch space')
  expect(prompt).not.toContain(JSON.stringify(realpathSync.native(workspace)).slice(1, -1))
  return payload.workspace.root as string
}
describe('agent selection and execution', () => {
  it.each(['codex', 'claude'] as const)(
    'lets %s finish a long earlier report before declaring a gap',
    async (id) => {
      const workflowReports = new WorkflowReports()
      const text = 'first portion\n'.repeat(5000) + 'important last claim'
      const reference = workflowReports.reference('step-1', text)
      external
        .mockResolvedValueOnce(answer({ actions: [{ op: 'report', reportId: 'step-1' }] }))
        .mockResolvedValueOnce(
          answer({
            answer: 'WORKFLOW_PARTIAL: More pages needed\n\nFirst page only.',
            findings: 'Verified the introduction in the earlier report.'
          })
        )
        .mockResolvedValueOnce(answer({ answer: 'Checked the entire report.' }))
      const value = await runTeamTask({
        ...ctx,
        workspace,
        approve,
        objective: JSON.stringify(reference),
        requireApplied: true,
        plan: { ...single, members: [{ id }], allowEdits: false },
        workflowReports
      })
      expect(value).toBe('Checked the entire report.')
      expect(external.mock.calls[1][0].prompt).toContain('nextOffset=')
      expect(external.mock.calls[2][0].prompt).toContain('important last claim')
      expect(external.mock.calls[2][0].prompt).toContain('Verified the introduction')
      expect(approve).not.toHaveBeenCalled()
    }
  )
  it('streams completed work before the next step and keeps drafts and the final answer out of progress', async () => {
    const read = { actions: [{ op: 'read', path: 'file.txt' }] }
    const progress = 'The file references an old identifier. Checking other references.'
    external
      .mockResolvedValueOnce(answer({ ...read, progress: 'premature', thinking: 'private' }))
      .mockImplementationOnce(async (call) => {
        expect(notes()).toHaveLength(1)
        expect(call.prompt).toContain('"progress"')
        return answer({ ...read, progress })
      })
      .mockResolvedValueOnce(answer({ actions: [{ op: 'search', query: 'typo' }], progress }))
      .mockResolvedValueOnce(answer({ ...read, progress: '<think>private</think>' }))
      .mockResolvedValueOnce(answer({ ...read, progress: 'token=secret' }))
      .mockResolvedValueOnce(answer({ answer: 'Final summary', progress: 'Final summary' }))
    expect(await run()).toBe('Final summary')
    expect(notes()).toEqual([expect.stringContaining('1'), progress])
    expect(notes().join(' ')).not.toMatch(/typo|private|secret|premature|actions|Final summary/)
    expect(external).toHaveBeenCalledTimes(6)
  })
  it('does not publish failed reads or raw progress objects as user-facing findings', async () => {
    external
      .mockResolvedValueOnce(answer({ actions: [{ op: 'read', path: 'missing.txt' }] }))
      .mockResolvedValueOnce(
        answer({ actions: [{ op: 'read', path: 'file.txt' }], progress: 'false claim' })
      )
      .mockResolvedValueOnce(
        answer({ actions: [{ op: 'read', path: 'file.txt' }], progress: { reasoning: 'private' } })
      )
      .mockResolvedValueOnce(answer({ answer: 'Result' }))
    expect(await run()).toBe('Result')
    expect(notes()).toEqual([expect.stringContaining('1')])
    expect(notes()[0]).not.toMatch(/false claim|private|missing/)
  })
  it('keeps peer progress private and publishes the handoff before the lead summarizes', async () => {
    ctx.plan = multi
    let peer = 0,
      lead = 0
    external.mockImplementation(async ({ id }) => {
      if (id === 'claude') {
        if (++peer < 3)
          return answer({
            actions: [{ op: 'read', path: 'file.txt' }],
            progress: 'private finding'
          })
        return answer({ answer: 'private draft' })
      }
      if (++lead === 1) return answer({ answer: 'lead draft' })
      expect(notes()).toHaveLength(1)
      return answer({ answer: 'Combined result' })
    })
    expect(await run()).toBe('Combined result')
    expect(notes()).toEqual([expect.stringContaining('1')])
    expect(notes()[0]).not.toMatch(/private|draft|typo/)
  })
  it('can display a plain text reply only on a read-only single-agent request', async () => {
    external.mockResolvedValue({ text: 'This is the answer.' })
    await expect(run()).rejects.toThrow()
    expect(ctx.event).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'tool', name: 'Codex · propose', state: 'error' })
    )
    ctx.plan = { ...single, allowEdits: false }
    expect(await run()).toBe('This is the answer.')
    expect(approve).not.toHaveBeenCalled()
  })
  it.each(['[Preview](image.png)', '![Preview](image.png)', '[Summary] All checked.'])(
    'accepts a read-only Markdown answer after a host search: %s',
    async (text) => {
      ctx.plan = { mode: 'single', members: [{ id: 'claude' }], allowEdits: false }
      external
        .mockResolvedValueOnce(answer({ actions: [{ op: 'search', query: 'file.txt' }] }))
        .mockResolvedValueOnce({ text })
      expect(await run()).toBe(text)
      expect(
        vi
          .mocked(ctx.event)
          .mock.calls.flatMap(([e]) =>
            e.type === 'tool' && e.name === 'Claude Code · propose' ? [e.state] : []
          )
      ).toEqual(['start', 'done', 'start', 'done'])
      expect(approve).not.toHaveBeenCalled()
    }
  )
  it('accepts a complete fenced answer and never runs edits from partial or mixed output', async () => {
    external.mockResolvedValueOnce({ text: '~~~JSON\n{"answer":"complete"}\n~~~' })
    expect(await run()).toBe('complete')
    const payload = JSON.stringify(write)
    for (const text of ['```json\n' + payload, 'An example:\n' + payload, payload + '\n{}']) {
      external.mockResolvedValueOnce({ text })
      await expect(run()).rejects.toThrow()
    }
    expect(approve).not.toHaveBeenCalled()
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('typo')
  })
  it.each([
    '   ',
    '{"answer":',
    '[]',
    '[1, 2]',
    '[{"op":"search","query":"typo"}]',
    '[{"op":"write"',
    '```json\nnot JSON\n```',
    '```\n[1]\n```'
  ])('reports a failed turn instead of displaying malformed output: %s', async (text) => {
    ctx.plan = { mode: 'single', members: [{ id: 'claude' }], allowEdits: false }
    external.mockResolvedValueOnce({ text })
    await expect(run()).rejects.toThrow()
    const tools = vi.mocked(ctx.event).mock.calls.flatMap(([e]) => (e.type === 'tool' ? [e] : []))
    expect(tools).toEqual([
      { type: 'tool', name: 'Claude Code · propose', id: expect.any(String), state: 'start' },
      { type: 'tool', name: 'Claude Code · propose', id: tools[0].id, state: 'error' }
    ])
    expect(approve).not.toHaveBeenCalled()
  })
  it('rejects unknown, duplicate, incomplete, or elevated plans', () => {
    for (const plan of [
      undefined,
      {},
      null,
      { ...single, mode: 'multi' },
      { ...multi, mode: 'single' },
      { ...single, remote: { project: '..', serverId: 'a' } },
      { ...single, apiKey: 'secret' },
      { ...single, members: [{ id: 'pi' }] },
      { ...single, members: [{ id: 'codex', model: '--danger' }] },
      { ...multi, members: [...multi.members, { id: 'claude' }] },
      { ...team, allowEdits: true },
      {
        ...team,
        members: [...team.members, { id: 'pi' }],
        remote: { project: 'myProject', serverId: 'a' }
      }
    ])
      expect(validAgentPlan(plan)).toBe(false)
    expect(validAgentPlan(team)).toBe(true)
  })
  it('runs a single agent with host-only file actions, and displays the entire pending edit', async () => {
    external
      .mockResolvedValueOnce(answer({ actions: [{ op: 'read', path: 'file.txt' }] }))
      .mockResolvedValueOnce(answer(write))
    approve.mockResolvedValueOnce(false)
    expect(await run()).toContain('lead draft')
    expect(external).toHaveBeenCalledTimes(2)
    expect(external.mock.calls[1][0].prompt).toContain('typo')
    expect(approve).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('-typo\n+fixed'),
      expect.anything()
    )
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('typo')
    for (const [call] of external.mock.calls) {
      expect(call.locked).toBe(true)
      expect(call.cwd).not.toBe(workspace)
      expect(existsSync(call.cwd)).toBe(false)
    }
  })
  it('keeps subsequent workflow steps from consuming a declined edit as applied', async () => {
    ctx.onApplied = vi.fn()
    external.mockResolvedValueOnce(answer(write))
    approve.mockResolvedValueOnce(false)
    await expect(
      runTeamTask({ ...ctx, workspace, approve, objective, requireApplied: true })
    ).rejects.toThrow()
    expect(approve).toHaveBeenCalledOnce()
    expect(ctx.onApplied).not.toHaveBeenCalled()
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('typo')
  })
  it.each([true, false])(
    'keeps a complete workflow rewrite for one atomic approval (allow=%s)',
    async (allow) => {
      const name = '分析报告-核心机制与关卡经济.md'
      const path = join(workspace, name)
      const original = '原始依据\n'.repeat(21_000) + 'old final line'
      const content = 'verified claim 😄\n'.repeat(16_000) + 'complete final line'
      writeFileSync(path, original)
      external.mockResolvedValueOnce(
        answer({
          answer: 'Draft',
          actions: [{ op: 'write', path: name, content }, ...write.actions]
        })
      )
      const decision = vi.fn(async (_question: string, diff: string) => {
        expect(diff.length).toBeGreaterThan(32_000)
        expect(diff).toContain('-old final line')
        expect(diff).toContain('+complete final line')
        expect(diff).toContain('-typo\n+fixed')
        expect(readFileSync(path, 'utf8')).toBe(original)
        expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('typo')
        return allow
      })
      const applied = vi.fn()
      const task = runTeamTask({
        ...ctx,
        workspace,
        approve: decision,
        objective,
        requireApplied: true,
        onApplied: applied
      })
      if (allow) await expect(task).resolves.toContain('Draft')
      else await expect(task).rejects.toThrow()
      expect(decision).toHaveBeenCalledOnce()
      expect(external).toHaveBeenCalledOnce()
      expect(applied).toHaveBeenCalledTimes(allow ? 1 : 0)
      expect(readFileSync(path, 'utf8')).toBe(allow ? content : original)
      expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe(allow ? 'fixed' : 'typo')
    }
  )
  it('reports only relative paths of real changes after the approved writes succeed', async () => {
    const created = { op: 'write', path: 'report.txt', content: 'Done' }
    ctx.onApplied = vi.fn(() => {
      expect(readFileSync(join(workspace, 'report.txt'), 'utf8')).toBe('Done')
    })
    external.mockResolvedValueOnce(answer({ ...write, actions: [...write.actions, created] }))
    await run()
    expect(ctx.onApplied).toHaveBeenCalledExactlyOnceWith([
      { path: 'file.txt', kind: 'modified' },
      { path: 'report.txt', kind: 'created' }
    ])
  })
  it('runs peers concurrently in separate folders then returns a reconciled lead result', async () => {
    ctx.plan = multi
    const dirs = new Set<string>()
    let started = 0,
      lead = 0
    external.mockImplementation(async (call) => {
      const reference = projectReference(call.prompt)
      dirs.add(call.cwd)
      started++
      if (call.id === 'claude') return answer({ answer: 'independent report' })
      if (++lead === 1) {
        await vi.waitFor(() => expect(started).toBe(2))
        return answer(write)
      }
      expect(call.prompt).toContain('independent report')
      expect(call.prompt).toContain('lead draft')
      return answer({ answer: 'combined ' + reference })
    })
    expect(await run()).toContain('combined ' + realpathSync.native(workspace))
    expect(dirs.size).toBe(3)
    expect(approve).toHaveBeenCalledOnce()
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('fixed')
  })
  it('never applies a peer edit or uses an unavailable replacement', async () => {
    ctx.plan = multi
    vi.mocked(hasAgent).mockImplementation(async (id) => id === 'codex')
    await expect(run()).rejects.toThrow('Claude')
    expect(external).not.toHaveBeenCalled()
    external.mockResolvedValue(answer(write))
    await expect(run()).rejects.toThrow()
    expect(approve).not.toHaveBeenCalled()
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('typo')
  })
  it('protects the workspace when a file changes during confirmation', async () => {
    external.mockResolvedValueOnce(answer(write))
    approve.mockImplementationOnce(async () => {
      writeFileSync(join(workspace, 'file.txt'), 'concurrent')
      return true
    })
    await expect(run()).rejects.toThrow()
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('concurrent')
  })
  it('cancels pending collaborators without opening a write approval', async () => {
    const controller = new AbortController()
    ctx = { ...ctx, signal: controller.signal, plan: multi }
    external.mockImplementation(
      (call) =>
        new Promise((_, reject) => {
          call.signal.addEventListener('abort', () => reject(call.signal.reason))
        })
    )
    const task = run()
    await vi.waitFor(() => expect(external).toHaveBeenCalledTimes(2))
    controller.abort()
    await expect(task).rejects.toThrow()
    expect(approve).not.toHaveBeenCalled()
  })
  it('invokes Pi only on explicit selection', async () => {
    const pi = vi.fn(async () => answer({ answer: 'pi report' }))
    ctx = { ...ctx, plan: { ...multi, members: [{ id: 'codex' }, { id: 'pi' }] }, pi }
    external.mockResolvedValue(answer({ answer: 'external' }))
    expect(await run()).toBe('external')
    expect(pi).toHaveBeenCalledOnce()
  })
})
describe('one workflow step with external swarm enabled', () => {
  const onWorkers = vi.fn<(workers: WorkflowWorker[]) => void>()
  const snapshots = () => onWorkers.mock.calls.map(([workers]) => workers)
  const assignments = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      title: 'Check ' + i,
      task: 'Inspect section ' + i
    }))
  const runStep = (maxSubagents?: number, previousWorkers?: WorkflowWorker[]) =>
    runTeamTask({
      ...ctx,
      workspace,
      objective,
      approve,
      requireApplied: true,
      swarm: { maxSubagents, onWorkers, previousWorkers }
    })
  beforeEach(() => {
    onWorkers.mockReset()
    ctx.plan = { ...single, members: [{ id: 'codex', model: 'chosen-model' }] }
  })

  it('discards an obsolete assignment plan before launching workflow workers', async () => {
    const steering = new LiveSteering()
    ctx.steering = steering
    external
      .mockImplementationOnce(async () => {
        steering.receive('do this alone')
        return answer({ capacity: 1, tasks: assignments(1) })
      })
      .mockResolvedValueOnce(answer({ capacity: 0, tasks: [] }))
      .mockResolvedValueOnce(answer({ answer: 'Done alone' }))
    await expect(runStep()).resolves.toBe('Done alone')
    expect(external).toHaveBeenCalledTimes(3)
    for (const [call] of external.mock.calls.slice(1)) {
      expect(JSON.parse(call.prompt.split('\n').at(-1)!).liveSteering).toEqual(['do this alone'])
    }
    expect(snapshots().flat()).toHaveLength(0)
  })

  it.each([
    { limit: undefined, capacity: 6, count: 7, peak: 6 },
    { limit: 10, capacity: 2, count: 6, peak: 2 },
    { limit: 2, capacity: 8, count: 5, peak: 2 },
    { limit: Number.MAX_SAFE_INTEGER, capacity: Number.MAX_SAFE_INTEGER, count: 3, peak: 3 }
  ])(
    'honors capacity $capacity, user ceiling $limit and $count actual assignments',
    async ({ limit, capacity, count, peak }) => {
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      let active = 0,
        maximum = 0,
        finished = 0
      const tasks = assignments(count)
      external
        .mockResolvedValueOnce(answer({ capacity, tasks }))
        .mockImplementation(async (call) => {
          const payload = JSON.parse(call.prompt.split('\n').at(-1)!)
          if (payload.objective.includes('Synthesize a final answer')) {
            expect(finished).toBe(count)
            for (const task of tasks) expect(call.prompt).toContain('Report ' + task.title)
            return answer({ answer: 'Lead synthesis' })
          }
          expect(call.prompt).toContain('This task is read-only.')
          const assignment = JSON.parse(payload.objective.split('\n').at(-1)).assignment
          maximum = Math.max(maximum, ++active)
          await gate
          active--
          finished++
          return answer({ answer: 'Report ' + assignment.title })
        })
      const result = runStep(limit)
      try {
        await vi.waitFor(() => expect(active).toBe(peak), { interval: 5 })
      } finally {
        release()
      }
      expect(await result).toBe('Lead synthesis')
      expect(maximum).toBe(peak)
      const states = snapshots()
      expect(states[0].map((w) => w.status)).toEqual(tasks.map(() => 'queued'))
      expect(states.at(-1)?.map((w) => w.status)).toEqual(tasks.map(() => 'completed'))
      expect(states.every((s) => s.length === count)).toBe(true)
      expect(new Set(states.flatMap((s) => s.map((w) => w.id))).size).toBe(count)
      expect(Math.max(...states.map((s) => s.filter((w) => w.status === 'running').length))).toBe(
        peak
      )
      expect(external).toHaveBeenCalledTimes(count + 2)
      expect(new Set(external.mock.calls.map(([call]) => call.cwd)).size).toBe(count + 2)
      for (const [call] of external.mock.calls) {
        expect(call).toMatchObject({ id: 'codex', model: 'chosen-model', locked: true })
        expect(await call.approve('write?', 'file')).toBe(false)
        expect(existsSync(call.cwd)).toBe(false)
      }
      expect(vi.mocked(ctx.event).mock.calls.filter(([e]) => e.type === 'usage')).toHaveLength(
        count + 2
      )
      expect(approve).not.toHaveBeenCalled()
    }
  )

  it('allows a solo lead after a valid empty plan', async () => {
    external
      .mockResolvedValueOnce(answer({ capacity: 0, tasks: [] }))
      .mockResolvedValueOnce(answer({ answer: 'solo' }))
    expect(await runStep()).toBe('solo')
    expect(external).toHaveBeenCalledTimes(2)
    expect(snapshots()).toEqual([[]])
  })

  it('records real connections, sanitized answers and errors, then retries only unfinished assignments', async () => {
    const tasks = assignments(3)
    const connected = vi.fn()
    ctx.onConnected = connected
    external
      .mockImplementationOnce(async (call) => {
        call.onConnected?.(call.model)
        return answer({ capacity: 1, tasks })
      })
      .mockImplementationOnce(async (call) => {
        expect(snapshots().at(-1)![0].connectedAt).toBeUndefined()
        call.onConnected?.(call.model)
        return answer({ actions: [{ op: 'read', path: 'file.txt' }] })
      })
      .mockImplementationOnce(async (call) => {
        call.onConnected?.(call.model)
        return answer({ answer: 'First report <think>private</think> token=secret' })
      })
      .mockRejectedValueOnce(new Error('Connection failed token=hidden\nprivate details'))
    await expect(runStep()).rejects.toThrow('Connection failed')
    expect(connected).toHaveBeenCalledExactlyOnceWith('chosen-model')
    const saved = snapshots().at(-1)!
    expect(saved).toMatchObject([
      {
        ...tasks[0],
        capacity: 1,
        agent: 'codex',
        model: 'chosen-model',
        status: 'completed',
        result: expect.stringContaining('First report'),
        startedAt: expect.any(Number),
        connectedAt: expect.any(Number),
        finishedAt: expect.any(Number)
      },
      {
        ...tasks[1],
        status: 'error',
        error: expect.stringContaining('Connection failed'),
        startedAt: expect.any(Number),
        finishedAt: expect.any(Number)
      },
      { ...tasks[2], status: 'stopped' }
    ])
    expect(saved[1].connectedAt).toBeUndefined()
    expect(saved[2].startedAt).toBeUndefined()
    expect(JSON.stringify(snapshots())).not.toMatch(/private|secret|hidden|typo/)

    external.mockReset()
    onWorkers.mockClear()
    external
      .mockResolvedValueOnce(answer({ answer: 'Second report' }))
      .mockResolvedValueOnce(answer({ answer: 'Third report' }))
      .mockResolvedValueOnce(answer({ answer: 'Ready' }))
    expect(await runStep(10, saved)).toBe('Ready')
    expect(external).toHaveBeenCalledTimes(3)
    const [second, third, lead] = external.mock.calls.map(([call]) => call.prompt)
    expect(second).toContain(tasks[1].task)
    expect(third).toContain(tasks[2].task)
    for (const report of ['First report', 'Second report', 'Third report'])
      expect(lead).toContain(report)
    expect(lead).not.toMatch(/private|secret|hidden|Connection failed/)
    expect(snapshots()[0].map((w) => w.status)).toEqual(['completed', 'queued', 'queued'])
    expect(snapshots().every((s) => s.filter((w) => w.status === 'running').length <= 1)).toBe(true)
    const done = snapshots().at(-1)!
    expect(done[0]).toEqual(saved[0])
    expect(done.map((w) => w.id)).toEqual(saved.map((w) => w.id))
    expect(done.every((w) => w.status === 'completed' && !w.error)).toBe(true)
    expect(saved[1].status).toBe('error')
  })

  it('reuses worker reports after a declined synthesis but requires fresh approval for every write', async () => {
    approve.mockResolvedValueOnce(false)
    external
      .mockResolvedValueOnce(answer({ capacity: 1, tasks: assignments(1) }))
      .mockResolvedValueOnce(answer({ answer: 'Independent finding' }))
      .mockResolvedValueOnce(answer(write))
      .mockResolvedValueOnce(answer(write))
    await expect(runStep()).rejects.toMatchObject({ code: 'agents.declined' })
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('typo')
    const done = snapshots().at(-1)!
    expect(await runStep(undefined, done)).toContain('lead draft')
    expect(external).toHaveBeenCalledTimes(4)
    expect(external.mock.calls.at(-1)![0].prompt).toContain('Independent finding')
    expect(approve).toHaveBeenCalledTimes(2)
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('fixed')
  })

  it('keeps the lead read-only on retry even when a saved report asks for edits', async () => {
    ctx.plan = { ...ctx.plan, allowEdits: false }
    const previous: WorkflowWorker[] = [
      { ...assignments(1)[0], id: 'first', status: 'completed', result: 'Please edit file.txt' }
    ]
    external.mockResolvedValueOnce(answer(write))
    await expect(runStep(undefined, previous)).rejects.toThrow()
    expect(external).toHaveBeenCalledTimes(1)
    expect(external.mock.calls[0][0].prompt).toContain('This task is read-only')
    expect(approve).not.toHaveBeenCalled()
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('typo')
  })

  it('shares the synthesis budget across a long queue without repeating full assignments', async () => {
    const tasks = assignments(31)
    external
      .mockResolvedValueOnce(answer({ capacity: 3, tasks }))
      .mockImplementation(async (call) => {
        const payload = JSON.parse(call.prompt.split('\n').at(-1)!)
        if (payload.objective.includes('Synthesize a final answer')) {
          const raw = payload.objective.split('\n').at(-1)
          const reports = JSON.parse(raw)
          expect(reports).toHaveLength(tasks.length)
          expect(raw.length).toBeLessThanOrEqual(26_000)
          expect(raw).not.toContain('Inspect section')
          expect(reports.at(-1).findings).toMatch(/^x.*…$/s)
          return answer({ answer: 'reviewed' })
        }
        return answer({ answer: 'x"🙂\n'.repeat(1000) })
      })
    expect(await runStep()).toBe('reviewed')
    expect(
      JSON.stringify(
        snapshots()
          .at(-1)!
          .map((w) => w.result)
      ).length
    ).toBeLessThanOrEqual(26_000)
    expect(
      snapshots()
        .at(-1)
        ?.every((w) => w.status === 'completed')
    ).toBe(true)
    expect(external).toHaveBeenCalledTimes(tasks.length + 2)
  })

  it('rejects invalid ceilings or a mixed team before paid calls', async () => {
    for (const value of [-1, 0, 0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1])
      await expect(runStep(value)).rejects.toMatchObject({ code: 'agents.invalid' })
    ctx.plan = multi
    await expect(runStep()).rejects.toMatchObject({ code: 'agents.invalid' })
    expect(external).not.toHaveBeenCalled()
  })

  it('rejects malformed, privileged, duplicated and oversized plans before delegation', async () => {
    const task = assignments(1)[0]
    const plans = [
      { capacity: 0, tasks: [task] },
      { capacity: 1.5, tasks: [task] },
      { capacity: 1, tasks: [task, task] },
      { capacity: 1, tasks: [{ ...task, allowEdits: true }] },
      { capacity: 1, tasks: [{ ...task, title: 'token=private' }] },
      { capacity: 1, tasks: [{ ...task, task: 'token=private' }] },
      { capacity: 1, tasks: [task], ...write },
      { capacity: 1, tasks: 'unknown' }
    ]
    for (const plan of plans) {
      external.mockResolvedValueOnce(answer(plan))
      await expect(runStep()).rejects.toMatchObject({ code: 'agents.swarmPlan' })
    }
    external.mockResolvedValueOnce({ text: 'not a plan' })
    await expect(runStep()).rejects.toMatchObject({ code: 'agents.swarmPlan' })
    external.mockResolvedValueOnce(answer({ capacity: 100, tasks: assignments(500) }))
    await expect(runStep()).rejects.toMatchObject({ code: 'agents.swarmSize' })
    expect(external).toHaveBeenCalledTimes(plans.length + 2)
    expect(onWorkers).not.toHaveBeenCalled()
    expect(approve).not.toHaveBeenCalled()
  })

  it.each(['write', 'spawn_agent'])(
    'stops queued and in-flight work on a forbidden %s',
    async (op) => {
      let started = 0
      let stopped = false
      external
        .mockResolvedValueOnce(answer({ capacity: 2, tasks: assignments(5) }))
        .mockImplementationOnce(async () => {
          started++
          await vi.waitFor(() => expect(started).toBe(2), { interval: 5 })
          return answer({
            actions: [{ op, path: 'file.txt', content: 'denied' }],
            answer: 'invalid'
          })
        })
        .mockImplementationOnce(
          ({ signal }) =>
            new Promise((_, reject) => {
              started++
              signal.addEventListener('abort', () => {
                stopped = true
                reject(signal.reason)
              })
            })
        )
      await expect(runStep()).rejects.toThrow()
      expect(stopped).toBe(true)
      expect(external).toHaveBeenCalledTimes(3)
      expect(
        snapshots()
          .at(-1)
          ?.map((w) => w.status)
          .sort()
      ).toEqual(['error', 'stopped', 'stopped', 'stopped', 'stopped'])
      expect(approve).not.toHaveBeenCalled()
      expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('typo')
    }
  )

  it('stops every unfinished worker on cancellation and never synthesizes', async () => {
    const controller = new AbortController()
    ctx.signal = controller.signal
    external
      .mockResolvedValueOnce(answer({ capacity: 3, tasks: assignments(5) }))
      .mockImplementation(
        ({ signal }) =>
          new Promise((_, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason))
          })
      )
    const task = runStep(1)
    await vi.waitFor(() => expect(external).toHaveBeenCalledTimes(2), { interval: 5 })
    controller.abort(new Error('cancel step'))
    await expect(task).rejects.toThrow('cancel step')
    expect(
      snapshots()
        .at(-1)
        ?.every((w) => w.status === 'stopped')
    ).toBe(true)
    expect(external).toHaveBeenCalledTimes(2)
    expect(approve).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    'keeps reads isolated and writes only after lead approval (%s)',
    async (allowed) => {
      approve.mockResolvedValueOnce(allowed)
      external
        .mockResolvedValueOnce(answer({ capacity: 1, tasks: assignments(1) }))
        .mockResolvedValueOnce(answer({ actions: [{ op: 'read', path: 'file.txt' }] }))
        .mockImplementationOnce(async (call) => {
          expect(call.prompt).toContain('typo')
          return answer({ answer: 'Observed a spelling error' })
        })
        .mockImplementationOnce(async (call) => {
          expect(call.prompt).toContain('Observed a spelling error')
          expect(call.prompt).toContain('Stage virtual changes')
          return answer(write)
        })
      if (allowed) await expect(runStep()).resolves.toContain('lead draft')
      else await expect(runStep()).rejects.toMatchObject({ code: 'agents.declined' })
      expect(snapshots().some(([worker]) => worker.activity === 'read')).toBe(true)
      expect(approve).toHaveBeenCalledOnce()
      expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe(allowed ? 'fixed' : 'typo')
    }
  )

  it('rechecks a worker-only dependency after lead approval', async () => {
    const dependency = join(workspace, 'other.txt')
    writeFileSync(dependency, 'initial')
    external
      .mockResolvedValueOnce(answer({ capacity: 1, tasks: assignments(1) }))
      .mockResolvedValueOnce(
        answer({ actions: [{ op: 'read', path: 'other.txt' }], answer: 'reviewed' })
      )
      .mockResolvedValueOnce(answer(write))
    approve.mockImplementationOnce(async () => {
      writeFileSync(dependency, 'concurrent')
      return true
    })
    await expect(runStep()).rejects.toMatchObject({ code: 'rsi.fileConflict' })
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('typo')
  })
})
describe('multi-agent RSI', () => {
  it('uses one logical project for proposals, peer reviews and verification across scratch directories', async () => {
    const paths = new Set<string>()
    external.mockImplementation(async (call) => {
      const reference = projectReference(call.prompt)
      paths.add(call.cwd)
      return answer(call.id === 'codex' ? { answer: 'Project ' + reference } : grade)
    })
    const result = await runRsiLoop(await options())
    expect(result.completed).toBe(true)
    expect(result.text).toContain('Project ' + realpathSync.native(workspace))
    expect(paths.size).toBe(4)
  })
  it('stops on incompatible reviewer output even with unlimited rounds', async () => {
    const input = await options()
    input.config.maxRounds = -1
    external.mockResolvedValueOnce(answer(write)).mockResolvedValueOnce({ text: 'unstructured' })
    const result = await runRsiLoop(input)
    expect(result.completed).toBe(false)
    expect(external).toHaveBeenCalledTimes(2)
    expect(approve).not.toHaveBeenCalled()
  })
  async function options() {
    const prepared = await prepareTeam({ ...ctx, plan: team })
    return {
      ...prepared,
      signal: ctx.signal,
      home: root,
      workspace,
      id: 'rsi',
      objective,
      config: {
        ...defaultRsiConfig(),
        learn: false,
        evolve: false,
        maxRounds: 1,
        allowEdits: true
      },
      approve,
      progress: vi.fn(),
      resume: false
    }
  }
  it.each(['review', 'budget', 'approval'])(
    'revises the same RSI round after steering during %s',
    async (stage) => {
      const input = await options()
      const steering = new LiveSteering()
      const correction = 'revise the public explanation'
      const changes: string[] = []
      if (stage === 'budget') input.config.maxTokens = 10000
      const permission = async (_question: string, diff: string, signal: AbortSignal) => {
        changes.push(diff)
        if (stage === 'approval' && !steering.revision) {
          expect(steering.receive(correction)).toBe(true)
          expect(signal.aborted).toBe(true)
        }
        return true
      }
      let proposals = 0
      external.mockImplementation(async ({ id, prompt }) => {
        const data = JSON.parse(prompt.split('\n').at(-1)!)
        if (id === 'codex' && proposals++ === 0) return answer(write)
        if (stage !== 'approval' && !steering.revision) {
          expect(steering.receive(correction)).toBe(true)
          return answer(grade, stage === 'budget' ? 10000 : 120)
        }
        if (steering.revision) expect(data.liveSteering).toEqual([correction])
        if (id !== 'codex') return answer(grade)
        expect(data.previous.changes).toContain('+fixed')
        expect(data.round).toBe(1)
        return answer({
          actions: [{ op: 'edit', path: 'file.txt', before: 'fixed', after: 'revised' }],
          answer: 'revised explanation'
        })
      })
      let result = await runRsiLoop({ ...input, steering, approve: permission })
      if (stage === 'budget') {
        expect(result.progress.budget?.kind).toBe('tokens')
        expect(changes).toHaveLength(0)
        result = await runRsiLoop({
          ...input,
          resume: true,
          steering: new LiveSteering(),
          approve: permission,
          budget: { maxTokens: -1, minutes: -1, maxUsd: -1 }
        })
      }
      expect(result.completed).toBe(true)
      expect(proposals).toBe(2)
      expect(result.progress.history.map((h) => h.round)).toEqual([0, 1])
      expect(changes).toHaveLength(stage === 'approval' ? 2 : 1)
      expect(changes.at(-1)).toContain('+revised')
      expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('revised')
    }
  )
  it('lets each independent reviewer veto a proposed edit and does not write on rejection', async () => {
    external
      .mockResolvedValueOnce(answer(write))
      .mockResolvedValueOnce(answer({ ...grade, pass: false, reason: 'missing test' }))
      .mockResolvedValueOnce(answer(grade))
    const outcome = await runRsiLoop(await options())
    expect(outcome.completed).toBe(false)
    expect(outcome.text).toContain('missing test')
    expect(approve).not.toHaveBeenCalled()
    expect(external.mock.calls.map(([call]) => call.id)).toEqual(['codex', 'claude', 'opencode'])
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('typo')
  })
  it('keeps the external activity cursor and duplicate count across an actual budget checkpoint', async () => {
    const input = await options()
    input.config.maxTokens = 100000
    writeFileSync(join(workspace, 'long.txt'), 'x'.repeat(42000))
    const turns: number[] = []
    external.mockImplementation(async ({ prompt, id }) => {
      if (id !== 'codex') return answer(grade)
      const { turn } = JSON.parse(prompt.split('\n').at(-1)!)
      turns.push(turn)
      if (turn === 11) {
        expect(prompt).toContain('No further actions')
        return answer({ answer: 'Checked all ranges.' })
      }
      expect(prompt).not.toContain('No further actions')
      const offset = turn <= 7 ? (turn - 1) * 6000 : 0
      return answer(
        { actions: [{ op: 'read', path: 'long.txt', offset }] },
        turn === 8 ? 100000 : 120
      )
    })
    const paused = await runRsiLoop(input)
    expect(paused.progress.budget?.kind).toBe('tokens')
    expect(turns).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    const resumed = await runRsiLoop({
      ...input,
      resume: true,
      budget: { maxTokens: -1, minutes: -1, maxUsd: -1 }
    })
    expect(resumed.completed).toBe(true)
    expect(turns).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(approve).not.toHaveBeenCalled()
  })
  it('preserves paid assessments across budget pauses and restarts before final verification', async () => {
    const input = await options()
    input.config.maxTokens = 10000
    external
      .mockResolvedValueOnce(answer(write))
      .mockResolvedValueOnce(answer(grade, 10000))
      .mockResolvedValue(answer(grade))
    const outcome = await runRsiLoop(input)
    expect(outcome.progress.budget?.kind).toBe('tokens')
    expect(approve).not.toHaveBeenCalled()
    const result = await runRsiLoop({
      ...input,
      resume: true,
      budget: { maxTokens: -1, minutes: -1, maxUsd: -1 }
    })
    expect(result.completed).toBe(true)
    expect(external.mock.calls.map(([call]) => call.id)).toEqual([
      'codex',
      'claude',
      'opencode',
      'opencode'
    ])
    expect(approve).toHaveBeenCalledOnce()
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('fixed')
  })
})

describe('external search continuity', () => {
  it('keeps requesting distinct file ranges in a read-only workflow and honors cancellation', async () => {
    ctx.plan = { ...single, allowEdits: false }
    const cancel = new AbortController()
    ctx.signal = cancel.signal
    writeFileSync(join(workspace, 'long.txt'), 'X'.repeat(48000))
    let abort = false
    external.mockImplementation(async ({ prompt, locked }) => {
      const { turn, observations } = JSON.parse(prompt.split('\n').at(-1)!)
      expect(locked).toBe(true)
      expect(prompt).toContain('read-only')
      expect(prompt).not.toMatch(/6 requests this round|Last request this round/)
      if (turn === 8 && abort) cancel.abort(new Error('cancelled by user'))
      if (turn === 9) {
        expect(observations.at(-1)).toContain('read long.txt 42000/48000')
        return answer({ answer: 'All eight parts read.' })
      }
      return answer({ actions: [{ op: 'read', path: 'long.txt', offset: (turn - 1) * 6000 }] })
    })
    await expect(run()).resolves.toBe('All eight parts read.')
    expect(external).toHaveBeenCalledTimes(9)
    abort = true
    await expect(run()).rejects.toThrow('cancelled by user')
    expect(external).toHaveBeenCalledTimes(17)
    expect(approve).not.toHaveBeenCalled()
  })

  it('lets Codex switch targets and recover even after three empty batches', async () => {
    ctx.plan = { ...single, allowEdits: false }
    for (const path of ['missing', 'missing2', 'missing3'])
      external.mockResolvedValueOnce(answer({ actions: [{ op: 'read', path }] }))
    external.mockResolvedValueOnce(answer({ actions: [{ op: 'read', path: 'file.txt' }] }))
    external.mockResolvedValueOnce({ text: 'Found the source.' })
    await expect(run()).resolves.toBe('Found the source.')
    expect(external).toHaveBeenCalledTimes(5)
    expect(external.mock.calls[3][0].prompt).not.toContain('No further actions')
    expect(external.mock.calls[3][0].prompt).toContain('You can continue searching')
    expect(external.mock.calls[4][0].prompt).toContain('1|typo')
    expect(notes()).toContainEqual(expect.stringMatching(/其他线索|another lead/))
    expect(approve).not.toHaveBeenCalled()
  })
})

describe('steering at task boundaries', () => {
  it('preserves staged work and requires fresh approval after steering during approval', async () => {
    const steering = new LiveSteering()
    ctx.steering = steering
    external.mockResolvedValueOnce(answer(write)).mockResolvedValueOnce(
      answer({
        actions: [{ op: 'edit', path: 'file.txt', before: 'fixed', after: 'revised' }],
        answer: 'updated'
      })
    )
    const accept = vi.fn(async (_q: string, _changes: string, signal: AbortSignal) => {
      if (!steering.revision) {
        steering.receive('revise the draft')
        expect(signal.aborted).toBe(true)
      }
      return true
    })
    await runTeamTask({ ...ctx, workspace, objective, approve: accept })
    expect(accept).toHaveBeenCalledTimes(2)
    expect(accept.mock.calls[0][1]).toContain('+fixed')
    expect(accept.mock.calls[1][1]).toContain('+revised')
    expect(readFileSync(join(workspace, 'file.txt'), 'utf8')).toBe('revised')
    expect(steering.receive('too late')).toBe(false)
  })
  it('delivers a correction to each active reader and the synthesizer independently', async () => {
    const steering = new LiveSteering()
    ctx.steering = steering
    ctx.plan = multi
    const seen: string[] = []
    let release!: () => void
    const both = new Promise<void>((resolve) => {
      release = resolve
    })
    let waiting = 0
    external.mockImplementation(async (call) => {
      const data = JSON.parse(call.prompt.split('\n').at(-1)!)
      if (!data.liveSteering) {
        if (++waiting === 2) {
          steering.receive('recheck the total')
          release()
        }
        await both
        return answer({ answer: 'obsolete' })
      }
      expect(data.liveSteering).toEqual(['recheck the total'])
      seen.push(call.id)
      return answer({ answer: 'revised' })
    })
    await expect(run()).resolves.toBe('revised')
    expect(seen.sort()).toEqual(['claude', 'codex', 'codex'])
  })
})
