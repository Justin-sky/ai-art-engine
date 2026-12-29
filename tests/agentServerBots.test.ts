import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAgentServer } from '../packages/agent-server/server.mjs'
import { provision } from '../packages/agent-server/provision.mjs'
import { defaultRsiConfig } from '../src/shared/rsi'

const channel = {
  id: 'ops',
  name: 'Team alerts',
  platform: 'webhook',
  enabled: true,
  events: ['approval', 'paused', 'completed', 'failed', 'cancelled'],
  endpoint: 'https://hooks.example.org/private-endpoint',
  secret: 'private-token'
}
const task = {
  task: 'private prompt',
  project: 'demo',
  agents: { mode: 'single', members: [{ id: 'codex' }] }
}
const result = { type: 'result', text: 'public summary' }
const deliver = vi.fn(
  async (_url: string, _init: RequestInit) => new Response(null, { status: 204 })
)
const runner = vi.fn()
let root: string
let filename: string
let alice: string
let bob: string
let origin: string
let server: Awaited<ReturnType<typeof createAgentServer>> | undefined

async function open(bots: unknown = [channel]) {
  const config = JSON.parse(readFileSync(filename, 'utf8'))
  config.users[0].bots = bots
  config.users[0].allowEdits = true
  config.origin = 'https://console.example.org'
  writeFileSync(filename, JSON.stringify(config))
  server = await createAgentServer(filename, { runner, fetch: deliver })
  origin = await server.listen(0)
}
function call(route: string, body?: object, token = alice) {
  return fetch(origin + '/api/' + route, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
}
async function api(route: string, body?: object, token = alice) {
  const response = await call(route, body, token)
  expect(response.status).toBe(200)
  return response.json()
}
function messages() {
  return deliver.mock.calls.map(([, init]) => JSON.parse(String(init.body)))
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'agent-bots-'))
  filename = join(root, 'server.json')
  alice = provision(filename, 'create', 'alice', ['demo'])
  bob = provision(filename, 'create', 'bob', ['demo'])
  deliver.mockReset()
  runner.mockReset().mockResolvedValue(result)
})
afterEach(async () => {
  await server?.close()
  server = undefined
  rmSync(root, { recursive: true, force: true })
})

describe('Agent console bot channels', () => {
  it('rejects malformed private configuration without printing secrets', async () => {
    await expect(
      open([{ ...channel, endpoint: 'http://example.org/private-endpoint' }])
    ).rejects.toThrow(/^Invalid bot configuration for alice$/)
  })

  it('only tests an existing channel for its authenticated owner and redacts transport errors', async () => {
    await open([channel, { ...channel, id: 'disabled', enabled: false }])
    expect((await api('catalog')).bots).toEqual([
      { id: 'ops', name: channel.name, platform: 'webhook', enabled: true },
      { id: 'disabled', name: channel.name, platform: 'webhook', enabled: false }
    ])
    expect((await api('catalog', undefined, bob)).bots).toEqual([])
    const path = 'bots/test'
    const input = { id: 'ops' }
    expect((await call(path, input, 'bad')).status).toBe(401)
    expect((await call(path, input, bob)).status).toBe(404)
    expect((await call(path, { ...input, endpoint: 'https://other.invalid' })).status).toBe(400)
    expect(deliver).not.toHaveBeenCalled()
    await api(path, { id: 'disabled' })
    expect(deliver.mock.calls[0][0]).toBe(channel.endpoint)
    expect((await call(path, { id: 'disabled' })).status).toBe(429)
    deliver.mockRejectedValueOnce(new Error(channel.secret))
    const failure = await call(path, input)
    expect(failure.status).toBe(502)
    expect(await failure.json()).toEqual({ error: 'Bot test failed' })
  })

  it('routes approval and completion without sharing prompts, diffs or delivery credentials', async () => {
    await open([
      channel,
      { ...channel, id: 'preview', events: ['completed'], includePreview: true }
    ])
    await api('jobs', task, bob)
    expect(deliver).not.toHaveBeenCalled()
    runner.mockImplementationOnce(async ({ receive }) => {
      await receive({
        type: 'approval',
        id: 'worker',
        question: 'private question',
        detail: '--- a\n+++ b\nprivate patch'
      })
      return result
    })
    const { id } = await api('jobs', { ...task, agents: { ...task.agents, allowEdits: true } })
    const path = 'jobs/' + id
    const { approval } = await api(path)
    await api(path + '/approval', { id: approval.id, allow: true })
    await vi.waitFor(() => expect(deliver).toHaveBeenCalledTimes(3))
    const sent = messages()
    expect(sent[0]).toMatchObject({
      event: 'approval',
      project: 'demo',
      jobId: id,
      url: 'https://console.example.org/#job=' + id
    })
    expect(sent.filter((m) => m.event === 'completed')).toHaveLength(2)
    expect(sent.filter((m) => m.preview === result.text)).toHaveLength(1)
    expect(sent.filter((m) => m.text.includes(result.text))).toHaveLength(1)
    expect(JSON.stringify(sent)).not.toMatch(/private|worker/)
    expect(JSON.stringify(sent)).not.toContain(alice)
    expect(JSON.stringify(runner.mock.calls)).not.toMatch(/private-token|private-endpoint/)
    expect(readFileSync(join(root, 'history', 'alice.json'), 'utf8')).not.toContain(channel.secret)
  })

  it('does not replay a queued cancellation and keeps a delivery failure separate from job status', async () => {
    await open()
    runner.mockImplementationOnce(
      ({ signal }) =>
        new Promise((resolve) => signal.addEventListener('abort', () => resolve(result)))
    )
    const first = await api('jobs', task)
    const queued = await api('jobs', task)
    await api('jobs/' + queued.id + '/cancel', {})
    await api('jobs/' + queued.id + '/cancel', {})
    await api('jobs/' + first.id + '/cancel', {})
    await vi.waitFor(() =>
      expect(messages().map((m) => m.event)).toEqual(['cancelled', 'cancelled'])
    )
    runner.mockResolvedValueOnce({ type: 'error', error: 'private worker error' })
    const failed = await api('jobs', task)
    await vi.waitFor(() =>
      expect(messages()[2]).toMatchObject({ jobId: failed.id, event: 'failed' })
    )
    expect(JSON.stringify(messages())).not.toContain('private')
    deliver.mockRejectedValueOnce(new Error('network unavailable'))
    const completed = await api('jobs', task)
    await vi.waitFor(async () =>
      expect((await api('jobs/' + completed.id)).status).toBe('completed')
    )
    expect(deliver).toHaveBeenCalledTimes(4)
  })

  it('notifies once on budget pause, keeping partial results private', async () => {
    await open([{ ...channel, includePreview: true }])
    runner.mockImplementationOnce(async ({ receive }) => {
      await receive({
        type: 'event',
        event: {
          type: 'progress',
          progress: {
            stage: 'verify',
            budget: { kind: 'tokens', required: 1100 },
            tokens: 1000,
            elapsedMs: 200
          }
        }
      })
      return { ...result, paused: true }
    })
    await api('jobs', {
      ...task,
      agents: { mode: 'multi-rsi', members: [{ id: 'codex' }, { id: 'claude' }] },
      rsi: { ...defaultRsiConfig(), maxTokens: 1000 }
    })
    await vi.waitFor(() => expect(messages().map((m) => m.event)).toEqual(['paused']))
    expect(JSON.stringify(messages())).not.toContain(result.text)
  })
})
