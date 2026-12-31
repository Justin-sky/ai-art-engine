import { mkdtempSync, readFileSync, rmSync, writeFileSync, renameSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAgentServer } from '../packages/agent-server/server.mjs'
import { provision } from '../packages/agent-server/provision.mjs'
import { dockerArgs } from '../packages/agent-server/docker.mjs'
import { defaultRsiConfig } from '../src/shared/rsi'

let dir: string
let file: string
let alice: string
let bob: string
let origin: string
let server: Awaited<ReturnType<typeof createAgentServer>> | undefined
const task = {
  project: 'Game.Core',
  task: 'Check the changelog',
  agents: { mode: 'single', members: [{ id: 'codex' }] }
}
const editable = { ...task, agents: { ...task.agents, allowEdits: true } }
const result = { type: 'result', text: 'All checked', usage: { input: 20, output: 10 } }
const diff = '--- a.txt\n+++ a.txt\n@@ -1 +1 @@\n-a\n+b'
type Run = {
  start: Record<string, unknown>
  owner: string
  attachInput: (send: (frame: { type: string; id: string; text: string }) => void) => void
  signal: AbortSignal
  receive: (frame: object) => Promise<unknown>
}
const runner = vi.fn(async (_context: Run): Promise<object> => result)
const cleanup = vi.fn()

function configure(changes: object) {
  const config = JSON.parse(readFileSync(file, 'utf8'))
  config.users[0].allowEdits = true
  config.users[1].agents = ['claude']
  writeFileSync(file, JSON.stringify({ ...config, ...changes }))
}

async function open() {
  server = await createAgentServer(file, { runner, cleanup })
  origin = await server.listen(0)
}
function call(path: string, body?: unknown, token = alice, headers: Record<string, string> = {}) {
  return fetch(origin + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      'Content-Type': 'application/json',
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
}
async function api(path: string, body?: unknown, token = alice) {
  const response = await call(path, body, token)
  const value = await response.json()
  expect(response.status, JSON.stringify(value)).toBe(200)
  return value
}
async function waitJob(id: string, status: string) {
  return vi.waitFor(
    async () => {
      const job = await api('jobs/' + id)
      expect(job.status).toBe(status)
      return job
    },
    { timeout: 4000, interval: 30 }
  )
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agent-server-'))
  file = join(dir, 'server.json')
  alice = provision(file, 'create', 'alice', ['Game.Core', 'demo'])
  bob = provision(file, 'create', 'bob', ['other', 'demo'])
  configure({})
  runner.mockReset().mockResolvedValue(result)
  cleanup.mockReset()
})
afterEach(async () => {
  await server?.close()
  server = undefined
  rmSync(dir, { recursive: true, force: true })
})

describe('Self-hosted agent server', () => {
  it('serves a phone-friendly login shell but authenticates all API reads and writes', async () => {
    await open()
    const shell = await fetch(origin)
    expect(shell.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    const html = await shell.text()
    expect(html).toContain('name="viewport"')
    expect(html).not.toContain(alice)
    expect((await fetch(origin + '/app.js')).status).toBe(200)
    expect((await call('catalog', undefined, '')).status).toBe(401)
    expect((await call('jobs', task, 'fake')).status).toBe(401)
    expect(
      (await call('catalog', undefined, alice, { Origin: 'https://evil.invalid' })).status
    ).toBe(403)
    expect(await api('catalog')).toMatchObject({
      projects: ['Game.Core', 'demo'],
      allowEdits: true
    })
    expect(await api('catalog', undefined, bob)).toMatchObject({
      projects: ['other', 'demo'],
      agents: [{ id: 'claude' }],
      allowEdits: false
    })
    expect(readFileSync(file, 'utf8')).not.toContain(alice)
    expect((await call('jobs', { ...task, project: 'other' })).status).toBe(403)
    expect((await call('jobs', { ...task, project: 'demo' }, bob)).status).toBe(403)
    expect(
      (
        await call(
          'jobs',
          { ...task, project: 'demo', agents: { ...editable.agents, members: [{ id: 'claude' }] } },
          bob
        )
      ).status
    ).toBe(403)
    expect(runner).not.toHaveBeenCalled()
  })

  it('rejects path, command, agent and permission overrides before launching a worker', async () => {
    await open()
    for (const override of [
      { workspace: dir },
      { command: 'shell' },
      { project: '../Game.Core' },
      { project: dir },
      { agents: { ...task.agents, argv: ['--help'] } },
      { agents: { ...task.agents, members: [{ id: 'codex', model: '--help' }] } },
      { agents: { ...task.agents, members: [{ id: 'codex', command: 'echo' }] } },
      { agents: { mode: 'multi', members: [{ id: 'claude' }, { id: 'claude' }] } },
      {
        agents: { mode: 'multi-rsi', members: [{ id: 'claude' }, { id: 'codex' }] },
        rsi: { ...defaultRsiConfig(), checks: [{ kind: 'json', path: '../server.json' }] }
      }
    ])
      expect((await call('jobs', { ...task, ...override })).ok).toBe(false)
    expect(runner).not.toHaveBeenCalled()
    expect(() => provision(file, 'grant', 'alice', ['..'])).toThrow()
  })

  it('mounts one private home and one authorized checkout, never the control plane or caller argv', async () => {
    await open()
    for (const [token, project, id] of [
      [alice, 'demo', 'codex'],
      [bob, 'demo', 'claude'],
      [alice, 'Game.Core', 'codex']
    ]) {
      await api('jobs', { ...task, project, agents: { mode: 'single', members: [{ id }] } }, token)
    }
    const [first, second, third] = runner.mock.calls.map((c) => c[0])
    expect(first.start.home).not.toEqual(third.start.home)
    expect(first.start.workspace).toBe('/workspace')
    expect(JSON.stringify(first.start)).not.toContain(dir)
    for (const context of [first, second, third]) {
      const args = dockerArgs(context)
      expect(args).toEqual(
        expect.arrayContaining([
          '--read-only',
          '--cap-drop=ALL',
          '--security-opt=no-new-privileges'
        ])
      )
      expect(args.join(' ')).not.toContain(task.task)
      expect(args.join(' ')).not.toContain('docker.sock')
      expect(args.join(' ')).not.toContain('server.json')
      expect(args.join(' ')).not.toContain(alice)
      const mounts = args.filter((arg: string) => arg.startsWith('type=bind'))
      expect(mounts).toHaveLength(2)
      expect(mounts[0]).toContain(join('data', context.owner, 'home'))
      expect(mounts[1]).toContain(join('data', context.owner, 'projects'))
      expect(mounts[1]).toContain('dst=/workspace,readonly')
    }
    const projectDir = join(dir, 'data', 'alice', 'projects', 'demo')
    renameSync(projectDir, projectDir + '-original')
    symlinkSync(join(dir, 'data', 'bob', 'home'), projectDir, 'junction')
    expect(() => dockerArgs(first)).toThrow()
  })

  it('ties a one-shot approval to its owner and job, streams cursors and charges totals only once', async () => {
    configure({ prices: { codex: { inputUsdPerMillion: 2, outputUsdPerMillion: 4 } } })
    let answer: unknown
    runner.mockImplementationOnce(async ({ receive }) => {
      await receive({ type: 'event', event: { type: 'status', text: 'reviewing' } })
      await receive({
        type: 'event',
        event: { type: 'usage', input: 20, output: 10, agent: 'codex' }
      })
      answer = await receive({
        type: 'approval',
        id: 'worker-id',
        question: 'Approve?',
        detail: diff
      })
      return result
    })
    await open()
    const { id } = await api('jobs', editable)
    const path = 'jobs/' + id
    const pending = await api(path + '?after=1')
    expect(pending.events).toMatchObject([{ seq: 2, event: { type: 'usage' } }])
    expect(pending.approval.detail).toBe(diff)
    expect(pending.approval.id).not.toBe('worker-id')
    const response = { id: pending.approval.id, allow: true }
    expect((await api('jobs', undefined, bob)).jobs).toHaveLength(0)
    for (const [route, body] of [
      [path, undefined],
      [path + '/cancel', {}],
      [path + '/approval', response]
    ] as const)
      expect((await call(route, body, bob)).status).toBe(404)
    expect((await call(path + '/approval', { ...response, allow: 'yes' })).ok).toBe(false)
    expect((await call(path + '/approval', { id: 'stale', allow: true })).status).toBe(409)
    expect(answer).toBeUndefined()
    await api(path + '/approval', response)
    const completed = await waitJob(id, 'completed')
    expect(answer).toEqual({ type: 'approval', id: 'worker-id', allow: true })
    expect(completed.usage).toEqual({ input: 20, output: 10, usd: 0.00008 })
    expect((await call(path + '/approval', response)).status).toBe(409)
    expect((await api('jobs')).daily).toMatchObject({ jobs: 1, input: 20, output: 10 })
    await server!.close()
    await open()
    expect((await api(path)).text).toBe(result.text)
    expect(runner).toHaveBeenCalledOnce()
  })

  it('cancels queued and approval-blocked work without replay or concurrent access to one home', async () => {
    configure({ limits: { maxQueued: 1 } })
    runner.mockImplementationOnce(async ({ receive }) => {
      await receive({ type: 'approval', id: 'q', question: 'Apply changes?', detail: diff })
      return result
    })
    await open()
    const a = await api('jobs', editable)
    const b = await api('jobs', task)
    expect((await api('jobs/' + b.id)).status).toBe('queued')
    expect((await call('jobs', task)).status).toBe(429)
    const approval = (await api('jobs/' + a.id)).approval
    await api('jobs/' + b.id + '/cancel', {})
    await api('jobs/' + a.id + '/cancel', {})
    expect(
      (await call('jobs/' + a.id + '/approval', { id: approval.id, allow: true })).status
    ).toBe(409)
    await waitJob(a.id, 'cancelled')
    await waitJob(b.id, 'cancelled')
    expect(runner).toHaveBeenCalledOnce()
    expect(runner.mock.calls[0][0].signal.aborted).toBe(true)
  })

  it('keeps an RSI budget pause resumable with its original project, members and permissions', async () => {
    const rsi = { ...defaultRsiConfig(), maxTokens: 1000, reviewBatchChars: 48_000 }
    const agents = { mode: 'multi-rsi', members: [{ id: 'claude' }, { id: 'codex' }] }
    runner.mockImplementationOnce(async ({ receive }) => {
      await receive({
        type: 'event',
        event: {
          type: 'progress',
          progress: {
            stage: 'verify',
            tokens: 900,
            elapsedMs: 1000,
            budget: { kind: 'tokens', required: 1200 }
          }
        }
      })
      return { ...result, paused: true }
    })
    await open()
    const { id } = await api('jobs', { ...task, agents, rsi })
    await waitJob(id, 'paused')
    const path = 'jobs/' + id + '/resume'
    const budget = { maxTokens: 2000, minutes: -1, maxUsd: -1 }
    expect((await call(path, { resume: true })).ok).toBe(false)
    expect((await call(path, { resume: true, budget: { ...budget, allowEdits: true } })).ok).toBe(
      false
    )
    expect((await call(path, { resume: true, budget: { ...budget, maxTokens: 1100 } })).ok).toBe(
      false
    )
    await api(path, { resume: true, budget })
    const final = await waitJob(id, 'completed')
    expect(final.usage).toEqual({ input: 40, output: 20 })
    expect(runner.mock.calls[1][0].start).toMatchObject({ id, agents, rsi, budget, resume: true })
    expect((await call(path, { resume: true, budget })).status).toBe(409)
  })

  it('enforces host accounting independently of worker-reported prices and user budget settings', async () => {
    configure({ limits: { maxUsd: 0.00001, dailyJobs: 1 } })
    await expect(open()).rejects.toThrow(/prices/)
    const price = { inputUsdPerMillion: 2, outputUsdPerMillion: 4 }
    configure({ prices: { codex: price, claude: price } })
    await open()
    const { id } = await api('jobs', task)
    expect((await waitJob(id, 'failed')).error).toMatch(/cost limit/i)
    expect((await call('jobs', task)).status).toBe(429)
  })

  it('counts missing usage without inventing prices; default application limits are unlimited', async () => {
    runner.mockResolvedValueOnce({ type: 'result', text: 'answer', usage: { input: 0, output: 0 } })
    await open()
    const { id } = await api('jobs', task)
    const { usage } = await waitJob(id, 'completed')
    expect(usage.input).toBeGreaterThan(0)
    expect(usage.output).toBeGreaterThan(0)
    expect(usage.usd).toBeUndefined()
    expect((await api('jobs')).limits).toMatchObject({ seconds: -1, maxTokens: -1, maxUsd: -1 })
  })

  it('stops a worker at the administrator deadline and releases its slot to a queued job', async () => {
    configure({ limits: { seconds: 1 } })
    runner.mockImplementationOnce(
      ({ signal }) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => resolve(result), { once: true })
        })
    )
    await open()
    const first = await api('jobs', task)
    const second = await api('jobs', task)
    expect((await waitJob(first.id, 'failed')).error).toMatch(/time limit/i)
    expect(runner.mock.calls[0][0].signal.aborted).toBe(true)
    expect((await waitJob(second.id, 'completed')).text).toBe(result.text)
  })

  it('aborts immediately on a streamed usage overrun; no stale approval can revive the job', async () => {
    configure({ limits: { maxTokens: 50, dailyTokens: 50 } })
    runner.mockImplementationOnce(async ({ receive }) => {
      await receive({
        type: 'event',
        event: { type: 'usage', agent: 'codex', input: 51, output: 1 }
      })
      await receive({ type: 'approval', id: 'q', question: 'Apply?', detail: diff })
      return result
    })
    await open()
    const { id } = await api('jobs', editable)
    const job = await waitJob(id, 'failed')
    expect(job.error).toMatch(/token limit/i)
    expect(job.approval).toBeUndefined()
    expect((await call('jobs', task)).status).toBe(429)
    expect((await api('jobs', undefined, bob)).daily.jobs).toBe(0)
  })

  it('invalidates rotated tokens and cleans up interrupted workers without replaying their jobs', async () => {
    await open()
    const { id } = await api('jobs', editable)
    await waitJob(id, 'completed')
    await server!.close()
    const history = join(dir, 'history', 'alice.json')
    const saved = JSON.parse(readFileSync(history, 'utf8'))
    saved.jobs[0].status = 'running'
    delete saved.jobs[0].text
    writeFileSync(history, JSON.stringify(saved))
    const fresh = provision(file, 'rotate', 'alice')
    await open()
    expect((await call('jobs')).status).toBe(401)
    expect((await api('jobs/' + id, undefined, fresh)).status).toBe('failed')
    expect(cleanup).toHaveBeenCalledWith(id)
    expect(runner).toHaveBeenCalledOnce()
  })
})

it('limits steering to the active job owner and waits for worker acceptance', async () => {
  let finish!: () => void
  const hold = new Promise<void>((r) => {
    finish = r
  })
  const delivery = vi.fn()
  runner.mockImplementationOnce(async ({ start, receive, attachInput }) => {
    expect(start.liveSteering).toBe(true)
    attachInput((frame) => {
      delivery(frame.text)
      void receive({ type: 'steered', id: frame.id, ok: frame.text === 'priority' })
    })
    await receive({ type: 'steering-ready' })
    await hold
    return result
  })
  await open()
  const { id } = await api('jobs', task)
  const route = 'jobs/' + id + '/steer'
  try {
    await waitJob(id, 'running')
    expect((await call(route, { text: 'other account' }, bob)).status).toBe(404)
    expect((await call(route, { text: ' ' })).ok).toBe(false)
    expect((await call(route, { text: 'wrong', allowEdits: true })).ok).toBe(false)
    expect(await api(route, { text: 'priority' })).toMatchObject({ ok: true, steered: true })
    expect(await api(route, { text: 'unavailable' })).toMatchObject({ ok: false, steered: false })
    expect(delivery.mock.calls).toEqual([['priority'], ['unavailable']])
    expect(JSON.stringify(await api('jobs/' + id))).not.toContain('priority')
  } finally {
    finish()
  }
  await waitJob(id, 'completed')
  expect((await call(route, { text: 'late' })).status).toBe(409)
})
