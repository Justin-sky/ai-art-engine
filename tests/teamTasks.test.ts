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
import { prepareTeam, runTeamTask, type TeamContext } from '../src/main/agent/teamTasks'
import { runRsiLoop } from '../src/main/agent/rsiLoop'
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
      .mockResolvedValueOnce(answer({ ...read, progress }))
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
