import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { provision } from '../packages/agent-server/provision.mjs'
import { createAgentServer } from '../packages/agent-server/server.mjs'
import {
  connection,
  runRemote,
  type RemoteTask,
  type RemoteCredentials
} from '../src/main/agent/teamRemote'
import { agentCatalog, remoteCredentials } from '../src/main/agent/teamConnection'

const desktop = vi.hoisted(() => ({ home: '', available: true }))
vi.mock('../src/main/services/dshPaths', () => ({ dshHome: () => desktop.home }))
vi.mock('../src/main/agent/externalTransport', () => ({ detectAgents: async () => [] }))
vi.mock('electron', () => ({
  safeStorage: {
    isAsyncEncryptionAvailable: async () => desktop.available,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptStringAsync: async (s: string) => Buffer.from(s).reverse(),
    decryptStringAsync: async (b: Buffer) => ({ result: b.reverse().toString() })
  }
}))
const runner = vi.fn()
let server: Awaited<ReturnType<typeof createAgentServer>>
let credentials: RemoteCredentials
let task: RemoteTask
let controller: AbortController
beforeEach(async () => {
  desktop.home = mkdtempSync(join(tmpdir(), 'aiart-remote-test-'))
  desktop.available = true
  const file = join(desktop.home, 'server.json')
  const token = provision(file, 'create', 'tester', ['demo'])
  const config = JSON.parse(readFileSync(file, 'utf8'))
  config.users[0].allowEdits = true
  writeFileSync(file, JSON.stringify(config))
  runner.mockReset()
  server = await createAgentServer(file, { runner })
  credentials = { url: await server.listen(0), token, serverId: 'server1' }
  controller = new AbortController()
  task = {
    plan: {
      mode: 'single',
      members: [{ id: 'claude' }],
      remote: { project: 'demo', serverId: 'server1' },
      allowEdits: true
    },
    objective: 'check file',
    signal: controller.signal,
    detaching: () => false,
    approve: vi.fn(async () => false),
    event: vi.fn()
  }
})
afterEach(async () => {
  controller.abort()
  await server.close()
  rmSync(desktop.home, { recursive: true, force: true })
})

describe('desktop remote job client and actual loopback server', () => {
  it('requires https outside loopback, rejects credentialed URLs, path and query strings', () => {
    for (const url of [
      'http://192.168.1.11/',
      'https://someone@host',
      'https://host/?token=something',
      'https://host/path',
      'file:///tmp/a'
    ]) {
      expect(() => connection({ ...credentials, url })).toThrow()
    }
    expect(connection({ ...credentials, url: 'https://example.org/' }).url).toBe(
      'https://example.org'
    )
  })
  it('stores only sealed credentials after authentication, never returns a token and invalidates the prior connection on replacement', async () => {
    const { url, token } = credentials
    const result = await agentCatalog({ url, token })
    expect(result.remote?.projects).toEqual(['demo'])
    expect(JSON.stringify(result)).not.toContain(token)
    expect(readFileSync(join(desktop.home, 'agent-connection.json'), 'utf8')).not.toContain(token)
    expect((await agentCatalog()).remote?.serverId).toEqual(result.remote?.serverId)
    expect(
      (await agentCatalog({ url, token: randomBytes(32).toString('base64url') })).error
    ).toBeTruthy()
    expect(await remoteCredentials()).toMatchObject({
      url,
      token,
      serverId: result.remote?.serverId
    })
    expect((await agentCatalog({ url, token })).remote?.serverId).not.toBe(result.remote?.serverId)
    await agentCatalog(null)
    await expect(remoteCredentials()).rejects.toThrow()
  })
  it('fails closed without OS encryption and rejects sending to a different server', async () => {
    desktop.available = false
    expect((await agentCatalog(credentials)).error).toBeTruthy()
    await expect(remoteCredentials()).rejects.toThrow()
    await expect(runRemote({ ...credentials, serverId: 'other' }, task)).rejects.toThrow()
    expect(runner).not.toHaveBeenCalled()
  })
  it('forwards user approval once and skips already displayed events', async () => {
    const diff = '--- file\n+++ file\n@@\n-old\n+new'
    runner.mockImplementationOnce(async ({ receive, start }) => {
      expect(start.agents.remote).toBeUndefined()
      expect(start.progressNotes).toBe(true)
      await receive({
        type: 'event',
        event: { type: 'progress_note', text: 'Checked the file.', reasoning: 'private' }
      })
      await receive({ type: 'event', event: { type: 'progress_note', text: '{"actions": []}' } })
      await receive({ type: 'event', event: { type: 'progress_note', text: 'token=private' } })
      await receive({
        type: 'event',
        event: { type: 'tool', id: '1', name: 'read', state: 'start' }
      })
      const decision = await receive({
        type: 'approval',
        id: 'a',
        question: 'confirm?',
        detail: diff
      })
      return { type: 'result', text: decision.allow ? 'approved' : 'declined' }
    })
    expect(await runRemote(credentials, task)).toBe('declined')
    expect(task.approve).toHaveBeenCalledOnce()
    expect(task.approve).toHaveBeenCalledWith(
      expect.stringContaining('demo'),
      diff,
      expect.anything()
    )
    expect(vi.mocked(task.event).mock.calls.filter(([e]) => e.type === 'tool')).toHaveLength(1)
    expect(vi.mocked(task.event).mock.calls.filter(([e]) => e.type === 'progress_note')).toEqual([
      [{ type: 'progress_note', text: 'Checked the file.' }]
    ])
  })
  it.each([false, true])(
    'distinguishes manual stop from closing the desktop (detach=%s)',
    async (detach) => {
      runner.mockImplementationOnce(
        async ({ signal }) =>
          new Promise<void>((resolve) => {
            signal.addEventListener('abort', () => resolve(), { once: true })
          })
      )
      task.detaching = () => detach
      task.event = (e) => {
        if (e.type === 'status') controller.abort()
      }
      await expect(runRemote(credentials, task)).rejects.toThrow()
      expect(runner).toHaveBeenCalledOnce()
      expect(runner.mock.calls[0][0].signal.aborted).toBe(!detach)
    }
  )
})

it('sends steering to the same active remote job without waiting for the next poll', async () => {
  let finish!: () => void
  const hold = new Promise<void>((r) => {
    finish = r
  })
  let send: ((text: string) => Promise<boolean>) | undefined
  const delivered: string[] = []
  runner.mockImplementationOnce(async ({ attachInput, receive }) => {
    attachInput((frame: { id: string; text: string }) => {
      delivered.push(frame.text)
      void receive({ type: 'steered', id: frame.id, ok: true })
    })
    await receive({ type: 'steering-ready' })
    await hold
    return { type: 'result', text: 'adjusted', usage: { input: 100, output: 10 } }
  })
  task.bindSteering = (handler) => {
    send = handler
  }
  const execution = runRemote(credentials, task)
  try {
    await vi.waitFor(() => expect(send).toBeTypeOf('function'))
    await expect(send!('keep completed work')).resolves.toBe(true)
    expect(delivered).toEqual(['keep completed work'])
    expect(runner).toHaveBeenCalledOnce()
  } finally {
    finish()
  }
  await expect(execution).resolves.toBe('adjusted')
  expect(send).toBeUndefined()
})
