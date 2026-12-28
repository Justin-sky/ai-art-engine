import { EventEmitter } from 'node:events'
import { join, win32 } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Keep client discovery, account data, process I/O and the scratch directory in memory.
const mocks = vi.hoisted(() => ({
  installed: new Set<string>(),
  execFile: vi.fn(),
  spawn: vi.fn(),
  readFile: vi.fn(),
  mkdtemp: vi.fn(),
  rm: vi.fn()
}))
vi.mock('node:child_process', () => ({ execFile: mocks.execFile, spawn: mocks.spawn }))
vi.mock('node:fs/promises', () => ({
  access: async (file: string) => {
    if (!mocks.installed.has(file)) throw new Error('ENOENT')
  },
  stat: async (file: string) => ({ isFile: () => mocks.installed.has(file), size: 500 }),
  readFile: mocks.readFile,
  mkdtemp: mocks.mkdtemp,
  rm: mocks.rm
}))

const bin = join(process.cwd(), 'test-bin')
const cwd = join(process.cwd(), 'scratch')
const cache = join(bin, 'models_cache.json')
const exe = (name: string) => join(bin, name + (process.platform === 'win32' ? '.exe' : ''))
class Client extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  messages: Record<string, unknown>[] = []
  constructor() {
    super()
    this.stdin.on('data', (line) => this.messages.push(JSON.parse(line.toString())))
  }
  reply(id: number, result: object) {
    this.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\r\n')
  }
}
let client: Client
let listAgentModels: typeof import('../src/main/agent/agentModelCatalog').listAgentModels
beforeEach(async () => {
  vi.resetModules()
  vi.resetAllMocks()
  vi.stubEnv('PATH', bin)
  vi.stubEnv('CODEX_HOME', bin)
  vi.stubEnv('NODE_OPTIONS', '--require=private')
  vi.stubEnv('WORKER_BEARER_TOKEN', 'private')
  mocks.installed.clear()
  mocks.mkdtemp.mockResolvedValue(cwd)
  client = new Client()
  mocks.spawn.mockReturnValue(client)
  listAgentModels = (await import('../src/main/agent/agentModelCatalog')).listAgentModels
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

async function started() {
  await vi.waitFor(() => expect(client.messages).toHaveLength(1), { interval: 5 })
}

describe('Windows Store Codex discovery', () => {
  const system = 'C:\\Windows'
  const programs = 'D:\\Program Files'
  const pathBin = 'C:\\tools'
  const home = 'C:\\user\\.codex'
  const modelCache = win32.join(home, 'models_cache.json')
  const registry = win32.join(system, 'System32', 'reg.exe')
  const packages =
    'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages'
  const pkg = 'OpenAI.Codex_26.10.1.0_x64__2p2nqsd0c76g0'
  const cli = (name: string) =>
    win32.join(programs, 'WindowsApps', name, 'app', 'resources', 'codex.exe')
  const output = (...names: string[]) => names.map((name) => packages + '\\' + name).join('\r\n')
  const request = () => ({
    id: 'codex' as const,
    cwd: 'C:\\scratch',
    locked: true,
    signal: new AbortController().signal
  })
  let transport: typeof import('../src/main/agent/externalTransportProcess')

  beforeEach(async () => {
    // Exercise the Windows branch on Linux CI too. The platform flag is captured at import.
    vi.resetModules()
    vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' } }))
    vi.doMock('node:path', () => win32)
    try {
      transport = await import('../src/main/agent/externalTransportProcess')
      listAgentModels = (await import('../src/main/agent/agentModelCatalog')).listAgentModels
    } finally {
      vi.doUnmock('node:path')
      vi.unstubAllGlobals()
    }
    vi.stubEnv('PATH', pathBin)
    vi.stubEnv('SystemRoot', system)
    vi.stubEnv('ProgramW6432', programs)
    vi.stubEnv('ProgramFiles', 'D:\\Program Files (x86)')
    vi.stubEnv('CODEX_HOME', home)
    mocks.installed.add(registry)
    mocks.installed.add(modelCache)
    mocks.readFile.mockResolvedValue('{"models":[{"slug":"store-model","visibility":"list"}]}')
    mocks.execFile.mockImplementation((_file, _args, _options, done) => done(null, output(pkg)))
  })

  it('lists from cache and launches the newest installed, trusted package CLI', async () => {
    const older = pkg.replace('26.10', '26.9')
    const missing = pkg.replace('26.10', '26.11')
    mocks.installed.add(cli(older))
    mocks.installed.add(cli(pkg))
    mocks.execFile.mockImplementation((_file, _args, _options, done) =>
      done(null, output(older, missing, pkg))
    )
    const models = await listAgentModels('codex')
    expect(models).toEqual(['store-model'])
    expect(mocks.readFile).toHaveBeenCalledWith(modelCache, 'utf8')
    expect(mocks.spawn).not.toHaveBeenCalled()
    expect(mocks.execFile).toHaveBeenCalledWith(
      registry,
      ['query', packages, '/f', 'OpenAI.Codex_*', '/k'],
      expect.objectContaining({ shell: false, windowsHide: true, timeout: 1500 }),
      expect.any(Function)
    )
    const result = await transport.launch({ ...request(), model: models[0] })
    expect(result.transport).toBe('cli')
    expect(mocks.spawn).toHaveBeenCalledWith(
      cli(pkg),
      expect.arrayContaining(['exec', '--sandbox', 'read-only', '--model', models[0]]),
      expect.objectContaining({ shell: false, windowsHide: true })
    )
  })

  it.each(['cli', 'acp'])(
    'prefers PATH %s over the bundled client for discovery and launch',
    async (mode) => {
      const file = win32.join(pathBin, mode === 'cli' ? 'codex.exe' : 'codex-acp.exe')
      mocks.installed.add(cli(pkg))
      mocks.installed.add(win32.join(pathBin, 'codex.exe'))
      mocks.installed.add(file)
      const result = listAgentModels('codex')
      if (mode === 'acp') {
        await started()
        client.reply(1, { protocolVersion: 1 })
        client.reply(2, { sessionId: 'session', models: { currentModelId: 'adapter-model' } })
      }
      expect(await result).toEqual([mode === 'cli' ? 'store-model' : 'adapter-model'])
      expect((await transport.launch(request())).transport).toBe(mode)
      expect(mocks.spawn.mock.calls.at(-1)?.[0]).toBe(file)
      expect(mocks.execFile).not.toHaveBeenCalled()
    }
  )

  it.each(['registry error', 'unknown publisher', 'malformed version', 'missing CLI'])(
    'treats a %s as unavailable despite a model cache and desktop app',
    async (reason) => {
      const name =
        reason === 'unknown publisher'
          ? pkg.replace('2p2nqsd0c76g0', 'untrusted')
          : reason === 'malformed version'
            ? pkg.replace('26.10', 'preview')
            : pkg
      const error = reason === 'registry error' ? new Error('access denied') : null
      mocks.execFile.mockImplementation((_file, _args, _options, done) => done(error, output(name)))
      mocks.installed.add(win32.join(programs, 'WindowsApps', name, 'app', 'Codex.exe'))
      if (reason !== 'missing CLI') mocks.installed.add(cli(name))
      expect(await listAgentModels('codex')).toEqual([])
      expect(await transport.hasAgent('codex')).toBe(false)
      await expect(transport.launch(request())).rejects.toThrow('not installed')
      expect(mocks.execFile).toHaveBeenCalled()
      expect(mocks.readFile).not.toHaveBeenCalled()
      expect(mocks.spawn).not.toHaveBeenCalled()
    }
  )

  it('shares overlapping lookups and rechecks the registered version after an update', async () => {
    vi.stubEnv('ProgramW6432', undefined)
    vi.stubEnv('ProgramFiles', programs)
    mocks.installed.add(cli(pkg))
    let reply!: (err: null, result: string) => void
    mocks.execFile.mockImplementationOnce((_file, _args, _options, done) => {
      reply = done
    })
    const pending = Promise.all([transport.hasAgent('codex'), transport.hasAgent('codex')])
    await vi.waitFor(() => expect(mocks.execFile).toHaveBeenCalledOnce(), { interval: 5 })
    reply(null, output(pkg))
    expect(await pending).toEqual([true, true])
    expect(mocks.execFile).toHaveBeenCalledOnce()
    const updated = 'OpenAI.Codex_27.1.0.0_arm64__2p2nqsd0c76g0'
    mocks.installed.add(cli(updated))
    mocks.execFile.mockImplementationOnce((_file, _args, _options, done) =>
      done(null, output(updated))
    )
    await transport.launch(request())
    expect(mocks.spawn.mock.calls[0][0]).toBe(cli(updated))
  })
})

describe('local external agent model catalog', () => {
  it('does not probe an absent or unknown client, even with a stale cache', async () => {
    mocks.installed.add(cache)
    expect(await listAgentModels('codex')).toEqual([])
    expect(await listAgentModels('other' as 'codex')).toEqual([])
    expect(mocks.readFile).not.toHaveBeenCalled()
    expect(mocks.spawn).not.toHaveBeenCalled()
  })

  it('reads only visible Codex model slugs without starting a prompt CLI', async () => {
    vi.useFakeTimers()
    mocks.installed.add(exe('codex'))
    mocks.installed.add(cache)
    mocks.readFile.mockResolvedValueOnce('invalid').mockResolvedValueOnce(
      JSON.stringify({
        identity: 'private',
        models: [
          { slug: 'model-a', visibility: 'list' },
          { slug: 'model-b', visibility: 'hide' },
          { slug: 'model-a' },
          { slug: 'model-c' },
          { slug: 'https://user:password@example.com' },
          { slug: 'sk-12345678901234567890' },
          { slug: '--unsafe' },
          { slug: 'org/../escape' }
        ]
      })
    )
    expect(await listAgentModels('codex')).toEqual([])
    expect(await listAgentModels('codex')).toEqual(['model-a', 'model-c'])
    mocks.readFile.mockResolvedValueOnce('{"models":[{"slug":"new-model"}]}')
    expect(await listAgentModels('codex')).toEqual(['model-a', 'model-c'])
    await vi.advanceTimersByTimeAsync(61_000)
    expect(await listAgentModels('codex')).toEqual(['new-model'])
    expect(mocks.readFile).toHaveBeenCalledWith(cache, 'utf8')
    expect(mocks.spawn).not.toHaveBeenCalled()
    expect(mocks.mkdtemp).not.toHaveBeenCalled()
  })

  it('uses Claude control initialization alone and filters unrelated frames and labels', async () => {
    mocks.installed.add(exe('claude'))
    const result = listAgentModels('claude')
    await started()
    const [file, args, options] = mocks.spawn.mock.calls[0]
    expect(file).toBe(exe('claude'))
    expect(args.slice(-2)).toEqual(['--input-format', 'stream-json'])
    expect(args).toEqual(expect.arrayContaining(['--safe-mode', '--strict-mcp-config']))
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(options).toMatchObject({ cwd, shell: false, windowsHide: true })
    expect(options.env).not.toHaveProperty('WORKER_BEARER_TOKEN')
    expect(options.env).not.toHaveProperty('NODE_OPTIONS')
    expect(client.messages).toEqual([
      { type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } }
    ])
    client.stderr.write('private diagnostic')
    client.stdout.write('{"type":"control_response","response":{"request_id":"other"}}\n')
    const reply = JSON.stringify({
      type: 'control_response',
      response: {
        request_id: 'models',
        subtype: 'success',
        response: {
          account: 'private',
          models: [{ value: 'default' }, { value: 'alias', displayName: 'private' }]
        }
      }
    })
    client.stdout.write(reply.slice(0, 10))
    client.stdout.write(reply.slice(10) + '\n')
    expect(await result).toEqual(['alias'])
    expect(client.messages).toHaveLength(1)
    expect(client.stdin.writableEnded).toBe(true)
    expect(mocks.rm).toHaveBeenCalledWith(cwd, expect.objectContaining({ recursive: true }))
  })

  it.each([
    ['codex', 'codex-acp'],
    ['claude', 'claude-agent-acp'],
    ['antigravity', 'agy'],
    ['opencode', 'opencode']
  ] as const)(
    'shares one %s ACP handshake across nodes and accepts grouped choices',
    async (id, command) => {
      mocks.installed.add(exe(command))
      mocks.installed.add(exe(id))
      const a = listAgentModels(id)
      const b = listAgentModels(id)
      await started()
      expect(mocks.spawn.mock.calls[0][0]).toBe(exe(command))
      expect(mocks.spawn.mock.calls[0][1]).toEqual(command.endsWith('-acp') ? [] : ['acp'])
      expect(client.messages[0]).toMatchObject({
        method: 'initialize',
        params: { clientCapabilities: {}, protocolVersion: 1 }
      })
      client.reply(1, { protocolVersion: 1 })
      expect(client.messages[1]).toMatchObject({
        method: 'session/new',
        params: { cwd, mcpServers: [] }
      })
      client.stdout.write('{"jsonrpc":"2.0","id":2,"method":"session/request_permission"}\n')
      expect(client.messages[2]).toMatchObject({ id: 2, error: { code: -32601 } })
      client.reply(2, {
        sessionId: 'session',
        configOptions: [
          { category: 'mode', options: [{ value: 'auto' }] },
          {
            category: 'model',
            id: 'select-model',
            options: [
              { value: 'org/a' },
              { group: 'other', options: [{ value: 'org/b' }, { value: 'org/a' }] }
            ]
          }
        ],
        models: { availableModels: [{ modelId: 'legacy' }] }
      })
      const first = await a
      expect(first).toEqual(['org/a', 'org/b'])
      first.pop()
      expect(await b).toEqual(['org/a', 'org/b'])
      expect(await listAgentModels(id)).toEqual(['org/a', 'org/b'])
      expect(mocks.spawn).toHaveBeenCalledOnce()
      expect(client.messages).toHaveLength(3)
      expect(mocks.readFile).not.toHaveBeenCalled()
    }
  )

  it('accepts legacy ACP availableModels without exposing a display name', async () => {
    mocks.installed.add(exe('opencode'))
    const result = listAgentModels('opencode')
    await started()
    client.reply(1, { protocolVersion: 1 })
    client.reply(2, {
      sessionId: 'session',
      models: { availableModels: [{ modelId: 'org/model', name: 'private' }] }
    })
    expect(await result).toEqual(['org/model'])
  })

  it('does not launch a late client after the filesystem lookup expires', async () => {
    vi.useFakeTimers()
    mocks.installed.add(exe('agy'))
    let finishLookup!: (cwd: string) => void
    mocks.mkdtemp.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        finishLookup = resolve
      })
    )
    const result = listAgentModels('antigravity')
    await vi.advanceTimersByTimeAsync(9_000)
    expect(await result).toEqual([])
    finishLookup(cwd)
    await vi.advanceTimersByTimeAsync(1)
    expect(mocks.spawn).not.toHaveBeenCalled()
    expect(mocks.rm).toHaveBeenCalledWith(cwd, expect.objectContaining({ recursive: true }))
  })

  it.each(['timeout', 'auth', 'malformed', 'exit', 'oversized', 'version', 'io'])(
    'closes on %s without sending a prompt',
    async (failure) => {
      vi.useFakeTimers()
      mocks.installed.add(exe('agy'))
      const result = listAgentModels('antigravity')
      await started()
      if (failure === 'timeout') await vi.advanceTimersByTimeAsync(10_000)
      if (failure === 'auth')
        client.stdout.write(
          '{"jsonrpc":"2.0","id":1,"error":{"code":-32000,"message":"private"}}\n'
        )
      if (failure === 'malformed') client.stdout.write('diagnostic\n')
      if (failure === 'exit') client.emit('close', 1)
      if (failure === 'version') client.reply(1, { protocolVersion: 2 })
      if (failure === 'io') client.stderr.emit('error', new Error('private'))
      if (failure === 'oversized') client.stdout.write('x'.repeat(4 * 1024 * 1024 + 1))
      expect(await result).toEqual([])
      expect(client.stdin.writableEnded).toBe(true)
      expect(client.messages).toHaveLength(1)
      expect(mocks.rm).toHaveBeenCalledOnce()
    }
  )
})
