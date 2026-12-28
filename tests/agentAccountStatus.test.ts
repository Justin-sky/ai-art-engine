import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// No real clients, network, registry, credentials or account files are accessed.
const mocks = vi.hoisted(() => ({
  installed: new Set<string>(),
  spawn: vi.fn(),
  rm: vi.fn(),
  listAgentModels: vi.fn(),
  terminate: vi.fn()
}))
vi.mock('node:child_process', () => ({ spawn: mocks.spawn, execFile: vi.fn() }))
vi.mock('node:fs/promises', () => ({
  access: async (path: string) => {
    if (!mocks.installed.has(path)) throw new Error('ENOENT')
  },
  stat: async (path: string) => ({ isFile: () => mocks.installed.has(path) }),
  mkdtemp: async () => join(process.cwd(), 'empty'),
  rm: mocks.rm
}))
vi.mock('../src/main/agent/agentModelCatalog', () => ({ listAgentModels: mocks.listAgentModels }))
vi.mock('../src/main/agent/externalTransportProcess', async (original) => ({
  ...(await original<typeof import('../src/main/agent/externalTransportProcess')>()),
  terminate: mocks.terminate
}))

class Client extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  messages: { method?: string; id?: number; params?: object; request?: { subtype: string } }[] = []
  pid?: number
  exitCode: number | null = null
  signalCode = null
  constructor(
    readonly file: string,
    readonly args: string[]
  ) {
    super()
    this.stdin.on('data', (line) => this.messages.push(JSON.parse(line.toString())))
  }
  reply(method: string, result: object) {
    const msg = [...this.messages].reverse().find((m) => m.method === method)
    if (!msg) throw new Error('Unexpected method: ' + method)
    this.stdout.write(JSON.stringify({ id: msg.id, result }) + '\r\n')
  }
  control(request_id: string, response: object) {
    this.stdout.write(
      JSON.stringify({
        type: 'control_response',
        response: { request_id, subtype: 'success', response }
      }) + '\n'
    )
  }
  close(data: unknown, exit = 0) {
    this.stdout.write(typeof data === 'string' ? data : JSON.stringify(data))
    this.exitCode = exit
    this.emit('close', exit)
  }
}

const bin = join(process.cwd(), 'fake-bin')
const exe = (name: string) => join(bin, name + (process.platform === 'win32' ? '.exe' : ''))
const install = (...names: string[]) => names.forEach((name) => mocks.installed.add(exe(name)))
const clients: Client[] = []
let get: typeof import('../src/main/agent/agentAccountStatus').getAgentAccountStatus
let invalidate: typeof import('../src/main/agent/agentAccountStatus').invalidateAgentAccountStatus
let versionText: string
let agyExit: number
beforeEach(async () => {
  vi.resetModules()
  vi.resetAllMocks()
  vi.stubEnv('PATH', bin)
  vi.stubEnv('NODE_OPTIONS', 'private')
  vi.stubEnv('WORKER_BEARER_TOKEN', 'private')
  mocks.installed.clear()
  clients.length = 0
  versionText = 'client v1.6.4\n'
  agyExit = 2
  mocks.listAgentModels.mockResolvedValue(['provider/model'])
  mocks.spawn.mockImplementation((file, args) => {
    const child = new Client(file, args)
    if (args.includes('--version')) queueMicrotask(() => child.close(versionText))
    else if (args.includes('--status'))
      queueMicrotask(() => {
        child.stderr.write('private diagnostic')
        child.close('private@example.com status output', agyExit)
      })
    else clients.push(child)
    return child
  })
  const account = await import('../src/main/agent/agentAccountStatus')
  get = account.getAgentAccountStatus
  invalidate = account.invalidateAgentAccountStatus
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})
async function started(index = 0) {
  await vi.waitFor(() => expect(clients[index]).toBeDefined(), { interval: 5 })
  return clients[index]
}

describe('Codex account metadata over local stdio', () => {
  it('uses only read methods, even with an ACP adapter, and handles individual named windows', async () => {
    install('codex', 'codex-acp')
    const result = get('codex')
    const client = await started()
    expect(client.file).toBe(exe('codex'))
    expect(client.args).toEqual(['app-server', '--listen', 'stdio://'])
    expect(client.messages.map((m) => m.method)).toEqual(['initialize'])
    client.reply('initialize', { userAgent: 'private' })
    expect(client.messages[2]).toMatchObject({
      method: 'account/read',
      params: { refreshToken: false }
    })
    client.reply('account/read', {
      account: { type: 'chatgpt', planType: 'pro', email: 'private@example.com' }
    })
    client.stdout.write('{"method":"account/updated","params":{"planType":"private"}}\n')
    client.reply('model/list', {
      data: [
        { model: 'model-a' },
        { model: 'hidden', hidden: true },
        { id: 'sk-12345678901234567890' }
      ],
      nextCursor: 'page-2'
    })
    expect(client.messages.at(-1)?.params).toMatchObject({ cursor: 'page-2', includeHidden: false })
    client.reply('model/list', { data: [{ model: 'model-a' }, { id: 'model-b' }] })
    const primary = { usedPercent: 0, windowDurationMins: 300, resetsAt: 1800000000 }
    client.reply('account/rateLimits/read', {
      rateLimits: { primary },
      rateLimitsByLimitId: {
        codex: {
          primary,
          secondary: { usedPercent: 56, windowDurationMins: 10080, resetsAt: 1800000100 },
          credits: { balance: 'private' }
        },
        separate: {
          limitName: 'Other',
          primary: { usedPercent: 100 },
          secondary: { usedPercent: 103 }
        }
      }
    })
    const status = await result
    expect(status).toMatchObject({
      available: true,
      transport: 'acp',
      version: '1.6.4',
      auth: 'signed-in',
      plan: 'pro',
      quota: 'available',
      models: ['model-a', 'model-b'],
      windows: [
        { group: 'codex', usedPercent: 0, windowMinutes: 300, resetsAt: 1800000000000 },
        { group: 'codex', usedPercent: 56, windowMinutes: 10080, resetsAt: 1800000100000 },
        { group: 'Other', usedPercent: 100 }
      ]
    })
    expect(JSON.stringify(status)).not.toMatch(/private|example\.com|sk-/)
    expect(client.messages.map((m) => m.method)).toEqual([
      'initialize',
      'initialized',
      'account/read',
      'model/list',
      'account/rateLimits/read',
      'model/list'
    ])
    expect(client.stdin.writableEnded).toBe(true)
    expect(mocks.rm).toHaveBeenCalledOnce()
    expect(mocks.listAgentModels).not.toHaveBeenCalled()
    for (const [, , opts] of mocks.spawn.mock.calls) {
      expect(opts).toMatchObject({
        shell: false,
        windowsHide: true,
        cwd: join(process.cwd(), 'empty')
      })
      expect(opts.env).not.toHaveProperty('WORKER_BEARER_TOKEN')
      expect(opts.env).not.toHaveProperty('NODE_OPTIONS')
    }
  })

  it('keeps a single weekly window and falls back to the catalog on model-list failure', async () => {
    install('codex')
    const result = get('codex')
    const client = await started()
    client.reply('initialize', {})
    client.reply('account/read', { account: { type: 'chatgpt' } })
    client.stdout.write('{"id":3,"error":{"message":"private"}}\n')
    client.reply('account/rateLimits/read', {
      rateLimits: { primary: { windowDurationMins: 10080, usedPercent: 30 }, secondary: null }
    })
    expect(await result).toMatchObject({
      models: ['provider/model'],
      windows: [{ windowMinutes: 10080, usedPercent: 30 }]
    })
    expect(mocks.listAgentModels).toHaveBeenCalledWith('codex')
  })

  it.each([
    [null, 'signed-out', 'unavailable'],
    [{ type: 'apiKey' }, 'signed-in', 'unsupported']
  ] as const)('does not request ChatGPT limits for %j', async (account, auth, quota) => {
    install('codex')
    const result = get('codex')
    const client = await started()
    client.reply('initialize', {})
    client.reply('account/read', { account, requiresOpenaiAuth: true })
    client.reply('model/list', { data: [] })
    expect(await result).toMatchObject({ auth, quota, windows: [] })
    expect(client.messages.some((m) => m.method === 'account/rateLimits/read')).toBe(false)
  })
})

describe('Claude Code auth and control channel', () => {
  async function signedIn() {
    const auth = await started()
    expect(auth.args).toEqual(['auth', 'status', '--json'])
    auth.close({ loggedIn: true, email: 'private@example.com', orgId: 'private' })
    const client = await started(1)
    expect(client.args).toEqual(
      expect.arrayContaining(['--safe-mode', '--no-session-persistence', '--strict-mcp-config'])
    )
    expect(client.args[client.args.indexOf('--tools') + 1]).toBe('')
    expect(client.args.slice(-2)).toEqual(['--input-format', 'stream-json'])
    client.control('initialize', {
      account: 'private',
      models: [{ value: 'sonnet' }, { value: 'default' }]
    })
    expect(client.messages).toEqual(
      ['initialize', 'get_usage'].map((subtype) => ({
        type: 'control_request',
        request_id: subtype,
        request: { subtype }
      }))
    )
    return client
  }
  it('reads percentage units and model scopes without creating a turn or exposing identities', async () => {
    install('claude')
    const result = get('claude')
    const client = await signedIn()
    client.control('get_usage', {
      subscription_type: 'max',
      rate_limits_available: true,
      session: 'private',
      rate_limits: {
        five_hour: { utilization: 0.5, resets_at: '2026-01-01T00:00:00Z' },
        seven_day: { utilization: 91 },
        model_scoped: [{ display_name: 'Family', utilization: 42 }],
        extra_usage: { used_credits: 'private' }
      }
    })
    const status = await result
    expect(status).toMatchObject({
      auth: 'signed-in',
      plan: 'max',
      models: ['sonnet'],
      quota: 'available',
      windows: [
        { usedPercent: 0.5, windowMinutes: 300, resetsAt: Date.UTC(2026, 0, 1) },
        { usedPercent: 91, windowMinutes: 10080 },
        { usedPercent: 42, group: 'Family' }
      ]
    })
    expect(JSON.stringify(status)).not.toContain('private')
    expect(client.messages).toHaveLength(2)
    expect(mocks.listAgentModels).not.toHaveBeenCalled()
  })

  it.each(['unavailable', 'unsupported command'])(
    'degrades on %s without sending a prompt',
    async (reason) => {
      install('claude')
      const result = get('claude')
      const client = await signedIn()
      if (reason === 'unavailable') client.control('get_usage', { rate_limits_available: false })
      else
        client.stdout.write(
          '{"type":"control_response","response":{"request_id":"get_usage","subtype":"error","error":"Unknown control request"}}\n'
        )
      expect(await result).toMatchObject({
        auth: 'signed-in',
        quota: 'unsupported',
        models: ['sonnet'],
        windows: []
      })
      expect(client.messages).toHaveLength(2)
    }
  )

  it('never opens the SDK or starts login when the CLI reports signed out', async () => {
    install('claude')
    const result = get('claude')
    ;(await started()).close({ loggedIn: false }, 1)
    expect(await result).toMatchObject({ auth: 'signed-out', models: [] })
    expect(clients).toHaveLength(1)
    expect(mocks.listAgentModels).not.toHaveBeenCalled()
  })
})

describe('Google CLI diagnostics', () => {
  it.each([
    ['1.6.4', 0, 'signed-in', true],
    ['1.10.0', 1, 'signed-out', true],
    ['2.0.0', 2, 'unknown', true],
    ['1.6.3', 0, 'unknown', false],
    ['unrecognized', 0, 'unknown', false]
  ] as const)(
    'checks only the agy %s status exit code (%i) after a quota denial',
    async (version, exit, auth, supported) => {
      install('agy')
      versionText = version
      agyExit = exit
      const result = get('antigravity')
      const client = await started()
      client.close('Account is ineligible', 1)
      const status = await result
      expect(status).toMatchObject({ auth, quota: 'ineligible', windows: [] })
      expect(JSON.stringify(status)).not.toContain('private')
      expect(mocks.listAgentModels).not.toHaveBeenCalled()
      expect(
        mocks.spawn.mock.calls.filter(([, args]) => args.includes('login')).map(([, args]) => args)
      ).toEqual(supported ? [['login', '--status']] : [])
    }
  )
  it('does not request a second status if usage already established that agy is signed out', async () => {
    install('agy')
    agyExit = 0
    const result = get('antigravity')
    const client = await started()
    client.close('Not signed in', 1)
    expect(await result).toMatchObject({ auth: 'signed-out' })
    expect(mocks.spawn).toHaveBeenCalledTimes(2)
  })
  it('converts Antigravity fractions to usage, preserves counts and omits epoch reset placeholders', async () => {
    install('agy')
    const result = get('antigravity')
    const client = await started()
    expect(client.args).toEqual(['usage', '--json'])
    client.close({
      status: 'SUCCESS',
      command: {
        name: 'usage',
        data: {
          groups: [
            {
              name: 'Gemini',
              buckets: [
                { window: '5h', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
                { window: 'weekly', remaining_fraction: 0.433, reset_time: '2026-12-08T06:54:52Z' }
              ]
            },
            {
              name: 'Other models',
              buckets: [
                { window: '5h', remaining_fraction: 0 },
                { remaining_count: 12 },
                { remaining_fraction: 1.5 }
              ]
            }
          ]
        }
      }
    })
    expect(await result).toMatchObject({
      auth: 'signed-in',
      quota: 'available',
      models: ['provider/model'],
      windows: [
        { group: 'Gemini', windowMinutes: 300, usedPercent: 0, resetsAt: undefined },
        {
          group: 'Gemini',
          windowMinutes: 10080,
          usedPercent: 56.7,
          resetsAt: Date.UTC(2026, 11, 8, 6, 54, 52)
        },
        { group: 'Other models', windowMinutes: 300, usedPercent: 100 },
        { group: 'Other models', remaining: 12 }
      ]
    })
    expect(mocks.spawn).toHaveBeenCalledTimes(2)
  })
  it.each([
    [
      'Eligibility check failed: Your current account is not eligible for Antigravity.',
      'ineligible',
      'unknown'
    ],
    ['Please run agy login', 'unavailable', 'signed-out'],
    ['Usage is unavailable with a Gemini API key', 'unsupported', 'unknown'],
    ['Network timeout', 'unavailable', 'unknown']
  ])(
    'classifies %s without echoing the diagnostic or triggering login',
    async (message, quota, auth) => {
      install('agy')
      const result = get('antigravity')
      const client = await started()
      client.stderr.write(message + ' private')
      client.close('', 1)
      const status = await result
      expect(status).toMatchObject({ available: true, auth, quota, windows: [] })
      expect(JSON.stringify(status)).not.toContain('private')
      expect(mocks.listAgentModels).not.toHaveBeenCalled()
    }
  )
  it('uses the Gemini model listing without assuming authentication or deriving quota from tokens', async () => {
    install('gemini')
    const result = get('gemini')
    const client = await started()
    expect(client.args).toEqual(['--list-models', '--output-format', 'json'])
    client.close([{ modelId: 'gemini-a', contextLimits: { inputTokens: 10 } }, { id: 'gemini-b' }])
    expect(await result).toMatchObject({
      version: '1.6.4',
      models: ['gemini-a', 'gemini-b'],
      auth: 'unknown',
      quota: 'unsupported',
      windows: []
    })
  })
  it('keeps an administrator-managed plan separate from eligibility and connectivity errors', async () => {
    install('agy')
    const result = get('antigravity')
    const client = await started()
    client.close({
      status: 'SUCCESS',
      command: {
        name: 'usage',
        data: {
          groups: [{ description: 'Contact your administrator for usage details', buckets: [] }]
        }
      }
    })
    expect(await result).toMatchObject({ auth: 'signed-in', quota: 'unsupported', windows: [] })
    const refreshed = get('antigravity', true)
    const next = await started(1)
    next.close({ status: 'ERROR', error: 'Your current account is not eligible for Antigravity.' })
    expect(await refreshed).toMatchObject({ quota: 'ineligible', windows: [], models: [] })
  })
})

describe('account probe lifecycle', () => {
  it('expels a cached pre-login result without evicting other clients or assuming OpenCode authentication', async () => {
    install('opencode', 'claude')
    const other = await get('opencode')
    expect(other).toMatchObject({ models: ['provider/model'], auth: 'unknown' })
    const stale = get('claude')
    const before = await started()
    before.close({ loggedIn: false }, 1)
    expect((await stale).auth).toBe('signed-out')
    invalidate('claude')
    const current = get('claude')
    const after = await started(1)
    after.close({ loggedIn: true })
    const sdk = await started(2)
    sdk.control('initialize', { models: [{ value: 'new-model' }] })
    sdk.control('get_usage', { rate_limits_available: false })
    expect(await current).toMatchObject({ auth: 'signed-in', models: ['new-model'] })
    expect(await get('opencode')).toEqual(other)
    expect(mocks.listAgentModels).toHaveBeenCalledOnce()
  })
  it('detaches a pre-login probe without deleting a newer in-flight request or replacing its cached result', async () => {
    install('gemini')
    const previous = get('gemini')
    const stale = await started()
    invalidate('gemini')
    const current = get('gemini', true)
    await previous
    const fresh = await started(1)
    const coalesced = get('gemini', true)
    fresh.close([{ id: 'new' }])
    expect((await current).models).toEqual(['new'])
    expect((await coalesced).models).toEqual(['new'])
    stale.close([{ id: 'old' }])
    expect((await get('gemini')).models).toEqual(['new'])
    expect(clients).toHaveLength(2)
  })
  it('rejects unknown clients and does not start missing clients', async () => {
    await expect(get('other' as 'codex')).rejects.toThrow()
    expect(await get('codex')).toMatchObject({
      available: false,
      auth: 'unknown',
      windows: [],
      models: []
    })
    expect(mocks.spawn).not.toHaveBeenCalled()
  })
  it('coalesces requests and refreshes only the requested client, including after expiry', async () => {
    vi.useFakeTimers()
    install('opencode', 'gemini')
    const [first, second] = await Promise.all([get('opencode'), get('opencode', true)])
    first.models.pop()
    expect(second.models).toEqual(['provider/model'])
    expect((await get('opencode')).models).toEqual(['provider/model'])
    expect(mocks.spawn).toHaveBeenCalledOnce()
    await get('opencode', true)
    expect(mocks.spawn).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(61_000)
    await get('opencode')
    expect(mocks.spawn).toHaveBeenCalledTimes(3)
    expect(mocks.spawn.mock.calls.every(([file]) => file === exe('opencode'))).toBe(true)
  })
  it('times out, closes stdin and terminates a stuck client without processing late data', async () => {
    vi.useFakeTimers()
    install('codex')
    const result = get('codex')
    const client = await started()
    client.pid = 91
    await vi.advanceTimersByTimeAsync(17_000)
    expect(await result).toMatchObject({ quota: 'timeout', models: [], windows: [] })
    expect(client.stdin.writableEnded).toBe(true)
    expect(mocks.terminate).toHaveBeenCalledWith(client)
    expect(mocks.rm).toHaveBeenCalledOnce()
    client.reply('initialize', {})
    expect(client.messages).toHaveLength(1)
  })
  it.each(['malformed', 'oversized', 'stream error'])(
    'stops cleanly on %s output',
    async (failure) => {
      install('agy')
      const result = get('antigravity')
      const client = await started()
      if (failure === 'malformed') client.close('private diagnostic')
      if (failure === 'oversized') client.stdout.write('x'.repeat(2 * 1024 * 1024 + 1))
      if (failure === 'stream error') client.stderr.emit('error', new Error('private'))
      expect(await result).toMatchObject({ quota: 'unavailable', auth: 'unknown', windows: [] })
      expect(mocks.rm).toHaveBeenCalledOnce()
    }
  )
})
