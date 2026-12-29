import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  accountAgentIds,
  type AccountAgentId,
  type AgentAccountStatus,
  type AgentLoginResult
} from '@shared/agentAccountStatus'
import { useLocalAgentAccounts } from '@renderer/stores/localAgentAccounts'

const start = 1_800_000_000_000
const ttl = 5 * 60_000
function status(id: AccountAgentId, checkedAt = start): AgentAccountStatus {
  return {
    id,
    checkedAt,
    available: true,
    auth: 'signed-in',
    models: ['original'],
    quota: 'available',
    windows: []
  }
}

const get = vi.fn(async (id: AccountAgentId, _force?: boolean) => status(id))
const login = vi.fn<(id: AccountAgentId) => Promise<AgentLoginResult>>()
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))
const saved = new Map<string, string>()
function restart() {
  setActivePinia(createPinia())
  get.mockClear()
  return useLocalAgentAccounts()
}

beforeEach(() => {
  setActivePinia(createPinia())
  get.mockReset()
  login.mockReset()
  saved.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key)
  })
  vi.stubGlobal('window', { studio: { getAgentAccountStatus: get, loginAgent: login } })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('local Agent panel account cache', () => {
  it('hydrates before render, keeps the original expiry and saves late catalog results', async () => {
    const accounts = useLocalAgentAccounts()
    const row = {
      ...status('codex'),
      plan: 'Plus',
      models: [],
      windows: [{ usedPercent: 9, resetsAt: start + 86400000, raw: 'private-output' }],
      token: 'private-token',
      email: 'private-name@example.org'
    }
    get.mockResolvedValueOnce(row)
    accounts.refreshDue(start, true)
    await settle()
    accounts.rows.codex!.models = ['catalog/model-1']
    expect([...saved.values()].join('')).not.toContain('private-')
    const fresh = restart()
    expect(fresh.rows.codex).toMatchObject({
      auth: 'signed-in',
      plan: 'Plus',
      checkedAt: start,
      models: ['catalog/model-1'],
      windows: [{ usedPercent: 9 }]
    })
    fresh.refreshDue(start + ttl - 1, true)
    expect(get).not.toHaveBeenCalled()
    const expired = restart()
    get.mockImplementation(async (id) => ({ ...status(id, start + ttl), models: ['updated'] }))
    expired.refreshDue(start + ttl, true)
    expect(expired.rows.codex?.models).toEqual(['catalog/model-1'])
    expect(get.mock.calls).toEqual(accountAgentIds.map((id) => [id, true]))
    await settle()
    expect(restart().rows.codex?.models).toEqual(['updated'])
    expect(login).not.toHaveBeenCalled()
  })

  it('recovers missing, invalid and future-dated entries independently', async () => {
    useLocalAgentAccounts().refreshDue(start, true)
    await settle()
    for (const [key, raw] of saved) {
      const row = JSON.parse(raw)
      if (row.id === 'codex') saved.set(key, '{')
      if (row.id === 'claude') saved.set(key, JSON.stringify({ ...row, windows: [null] }))
      if (row.id === 'gemini') saved.delete(key)
      if (row.id === 'opencode') saved.set(key, JSON.stringify({ ...row, checkedAt: start + ttl }))
    }
    const accounts = restart()
    expect(accounts.rows.antigravity?.auth).toBe('signed-in')
    accounts.refreshDue(start, true)
    expect(get.mock.calls).toEqual([
      ['codex', false],
      ['claude', false],
      ['gemini', false],
      ['opencode', true]
    ])
    await settle()
    restart().refreshDue(start + 1000, true)
    expect(get).not.toHaveBeenCalled()
  })

  it('keeps the last snapshot if an expired refresh fails', async () => {
    useLocalAgentAccounts().refreshDue(start, true)
    await settle()
    const reopened = restart()
    get.mockRejectedValueOnce(new Error('offline'))
    reopened.refreshDue(start + ttl, true)
    await settle()
    expect(reopened.failed.has('codex')).toBe(true)
    expect(restart().rows.codex?.checkedAt).toBe(start)
  })

  it('uses memory alone when profile storage is blocked', async () => {
    const blocked = () => {
      throw new Error('unavailable')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    const accounts = useLocalAgentAccounts()
    accounts.refreshDue(start, true)
    await settle()
    accounts.refreshDue(start + 1000, true)
    expect(get).toHaveBeenCalledTimes(accountAgentIds.length)
    expect(accounts.failed.size).toBe(0)
    expect(accounts.rows.codex?.auth).toBe('signed-in')
  })

  it('invalidates only the switching client until a post-login result arrives', async () => {
    const accounts = useLocalAgentAccounts()
    accounts.refreshDue(start, true)
    await settle()
    const terminal = Promise.withResolvers<AgentLoginResult>()
    login.mockReturnValueOnce(terminal.promise)
    const switching = accounts.login('codex')
    accounts.rows.codex!.models = ['late']
    const interrupted = restart()
    expect(interrupted.rows.codex).toBeUndefined()
    expect(interrupted.rows.claude?.auth).toBe('signed-in')
    expect(interrupted.waitingForLogin('codex')).toBe(false)
    get.mockResolvedValueOnce({ ...status('codex', start + 1000), plan: 'Pro' })
    terminal.resolve('closed')
    await switching
    await settle()
    expect(restart().rows.codex?.plan).toBe('Pro')
  })

  it('shares pending and recent results across opens without probing or signing in again', async () => {
    const accounts = useLocalAgentAccounts()
    accounts.refreshDue(start, true)
    useLocalAgentAccounts().refreshDue(start, true)
    await settle()
    const reopened = useLocalAgentAccounts()
    reopened.refreshDue(start + ttl - 1, true)
    expect(get.mock.calls).toEqual(accountAgentIds.map((id) => [id, false]))
    expect(reopened.rows.codex?.auth).toBe('signed-in')
    expect(reopened.loading.size).toBe(0)
    expect(login).not.toHaveBeenCalled()
  })

  it('shows stale results during refresh and respects individual manual refresh times', async () => {
    const accounts = useLocalAgentAccounts()
    accounts.refreshDue(start, true)
    await settle()
    get.mockResolvedValueOnce(status('claude', start + 60_000))
    await accounts.load('claude')
    expect(get).toHaveBeenLastCalledWith('claude', true)
    get.mockClear()
    get.mockImplementation(async (id) => ({ ...status(id, start + ttl), models: ['new'] }))
    accounts.refreshDue(start + ttl, true)
    expect(accounts.rows.codex?.models).toEqual(['original'])
    expect(accounts.loading.has('codex')).toBe(true)
    expect(get.mock.calls).toEqual(
      accountAgentIds.filter((id) => id !== 'claude').map((id) => [id, true])
    )
    await settle()
    expect(accounts.rows.codex?.models).toEqual(['new'])
    expect(accounts.rows.claude?.models).toEqual(['original'])
  })

  it('refreshes only the client whose quota reset, once even when the CLI repeats the timestamp', async () => {
    const accounts = useLocalAgentAccounts()
    const reset = start + 10_000
    const windows = [{ resetsAt: reset }]
    get.mockResolvedValueOnce({ ...status('codex'), windows })
    accounts.refreshDue(start, true)
    await settle()
    const reopened = restart()
    get.mockResolvedValueOnce({ ...status('codex', reset), windows })
    reopened.refreshDue(reset, true)
    await settle()
    reopened.refreshDue(reset + 1000, true)
    expect(get.mock.calls).toEqual([['codex', true]])
  })

  it('keeps the previous result on failure without retrying on every tick', async () => {
    const accounts = useLocalAgentAccounts()
    accounts.refreshDue(start, true)
    await settle()
    get.mockClear()
    get.mockRejectedValueOnce(new Error('offline'))
    await accounts.load('codex')
    expect(accounts.failed.has('codex')).toBe(true)
    expect(accounts.rows.codex?.auth).toBe('signed-in')
    accounts.refreshDue(start + 1000)
    expect(get).toHaveBeenCalledTimes(1)
    accounts.refreshDue(start + 2000, true)
    await settle()
    expect(get.mock.calls).toEqual([
      ['codex', true],
      ['codex', true]
    ])
    expect(accounts.failed.has('codex')).toBe(false)
  })

  it('discards a pre-switch focus check and loads the new account even if the panel closed', async () => {
    const accounts = useLocalAgentAccounts()
    accounts.refreshDue(start, true)
    await settle()
    get.mockClear()
    const terminal = Promise.withResolvers<AgentLoginResult>()
    const previous = Promise.withResolvers<AgentAccountStatus>()
    login.mockReturnValueOnce(terminal.promise)
    get.mockReturnValueOnce(previous.promise)
    const switching = accounts.login('codex')
    const focus = accounts.load('codex')
    terminal.resolve('closed')
    await switching
    const next = Promise.withResolvers<AgentAccountStatus>()
    get.mockReturnValueOnce(next.promise)
    previous.resolve({ ...status('codex'), auth: 'signed-out' })
    await focus
    expect(accounts.rows.codex?.auth).toBe('signed-in')
    next.resolve({ ...status('codex', start + 1000), models: ['switched'] })
    await settle()
    const reopened = useLocalAgentAccounts()
    reopened.refreshDue(start + 2000, true)
    expect(reopened.rows.codex?.models).toEqual(['switched'])
    expect(reopened.logins.codex).toBeUndefined()
    expect(get.mock.calls).toEqual([
      ['codex', true],
      ['codex', true]
    ])
    expect(login.mock.calls).toEqual([['codex']])
  })
})
