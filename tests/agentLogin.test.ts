import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loginAgent } from '../src/main/agent/agentLogin'
import { prepareAccountLogin } from '../src/main/agent/externalTransportProcess'

// No real terminal, account files, browser, or vendor client is touched.
const mock = vi.hoisted(() => ({
  files: new Set<string>(),
  spawn: vi.fn(),
  clean: vi.fn(),
  invalidate: vi.fn(),
  models: vi.fn()
}))
vi.mock('node:child_process', () => ({ spawn: mock.spawn, execFile: vi.fn() }))
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  existsSync: (path: string) => mock.files.has(path)
}))
vi.mock('node:fs/promises', () => ({
  access: async (path: string) => {
    if (!mock.files.has(path)) throw new Error('ENOENT')
  },
  stat: async (path: string) => ({ isFile: () => mock.files.has(path) }),
  mkdtemp: async () => 'isolated-login-directory',
  rmdir: mock.clean
}))
vi.mock('../src/main/agent/agentAccountStatus', () => ({
  invalidateAgentAccountStatus: mock.invalidate
}))
vi.mock('../src/main/agent/agentModelCatalog', () => ({ invalidateAgentModels: mock.models }))

const bin = join(process.cwd(), "user's cli & tools")
const suffix = process.platform === 'win32' ? '.exe' : ''
const exe = (name: string) => join(bin, name + suffix)
const asPlatform = (platform: NodeJS.Platform) =>
  vi.stubGlobal('process', Object.create(process, { platform: { value: platform } }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('PATH', bin)
  vi.stubEnv('CODEX_HOME', bin)
  for (const key of ['NODE_OPTIONS', 'WORKER_BEARER_TOKEN', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY'])
    vi.stubEnv(key, 'private')
  mock.files.clear()
  mock.clean.mockResolvedValue(undefined)
  mock.spawn.mockImplementation(() => {
    const proc = Object.assign(new EventEmitter(), { unref: vi.fn() })
    queueMicrotask(() => proc.emit('close', 0))
    return proc
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('interactive agent authorization', () => {
  it.each([
    ['codex', 'codex', ['login']],
    ['claude', 'claude', ['auth', 'login']],
    ['antigravity', 'agy', ['login']],
    ['opencode', 'opencode', ['auth', 'login']],
    ['gemini', 'gemini', []]
  ] as const)('resolves %s to the native CLI and fixed arguments', async (id, name, args) => {
    mock.files.add(exe('claude-agent-acp'))
    mock.files.add(exe('codex-acp'))
    mock.files.add(exe(name))
    const result = await prepareAccountLogin(id)
    expect(result).toMatchObject({ file: exe(name), args })
    expect(Object.values(result!.env)).not.toContain('private')
    expect(mock.spawn).not.toHaveBeenCalled()
  })

  it('refuses untrusted input and an adapter without a native client', async () => {
    mock.files.add(exe('claude-agent-acp'))
    for (const id of ['claude', 'codex login', '__proto__', {}, null]) {
      expect(await loginAgent(id as 'claude')).toBe('unavailable')
    }
    expect(mock.spawn).not.toHaveBeenCalled()
  })

  it('coalesces clicks and isolates interactive Windows launches from the renderer and project', async () => {
    asPlatform('win32')
    mock.files.add(exe('codex'))
    const pending = loginAgent('codex')
    expect(loginAgent('codex')).toBe(pending)
    expect(await pending).toBe('closed')
    expect(mock.spawn).toHaveBeenCalledOnce()
    const [, args, options] = mock.spawn.mock.calls[0]
    expect(args).toContain('-NoProfile')
    expect(args.join(' ')).not.toContain(bin)
    expect(options).toMatchObject({
      cwd: 'isolated-login-directory',
      stdio: 'ignore',
      shell: false,
      windowsHide: true,
      env: { AIAE_LOGIN_FILE: exe('codex'), AIAE_LOGIN_ARGS: '"login"', CODEX_HOME: bin }
    })
    expect(mock.invalidate.mock.calls).toEqual([['codex'], ['codex']])
    expect(mock.models.mock.calls).toEqual([['codex'], ['codex']])
    expect(mock.clean).toHaveBeenCalledWith('isolated-login-directory')
    expect(await loginAgent('codex')).toBe('closed')
    expect(mock.spawn).toHaveBeenCalledTimes(2)
  })

  it.runIf(suffix)(
    'keeps the npm entry path a single argument without executing a batch file',
    async () => {
      asPlatform('win32')
      const entry = join(bin, 'node_modules', '@openai/codex/bin/codex.js')
      for (const file of [join(bin, 'codex.cmd'), entry, exe('node')]) mock.files.add(file)
      expect(await loginAgent('codex')).toBe('closed')
      expect(mock.spawn.mock.calls[0][2].env).toMatchObject({
        AIAE_LOGIN_FILE: exe('node'),
        AIAE_LOGIN_ARGS: '"' + entry + '" "login"'
      })
    }
  )

  it('passes macOS paths as separate script arguments', async () => {
    asPlatform('darwin')
    mock.files.add(exe('agy'))
    expect(await loginAgent('antigravity')).toBe('closed')
    const [file, args] = mock.spawn.mock.calls[0]
    expect(file).toBe('/usr/bin/osascript')
    expect(args[1]).not.toContain(bin)
    expect(args.slice(-3)).toEqual(['isolated-login-directory', exe('agy'), 'login'])
  })

  it('distinguishes a Linux launcher that may detach from a finished CLI', async () => {
    asPlatform('linux')
    mock.files.add(exe('gemini'))
    expect(await loginAgent('gemini')).toBe('failed')
    mock.files.add('/usr/bin/x-terminal-emulator')
    expect(await loginAgent('gemini')).toBe('opened')
    expect(mock.spawn.mock.calls[0][1]).toEqual(['-e', exe('gemini')])
    expect(mock.models).not.toHaveBeenCalled()
    mock.files.add('/usr/bin/gnome-terminal')
    expect(await loginAgent('gemini')).toBe('closed')
    expect(mock.spawn.mock.calls[1][1]).toEqual(['--wait', '--', exe('gemini')])
  })

  it('suppresses launcher errors and allows retry after cancellation', async () => {
    asPlatform('win32')
    mock.files.add(exe('opencode'))
    mock.spawn.mockImplementationOnce(() => {
      throw new Error('private')
    })
    mock.spawn.mockImplementationOnce(() => {
      const proc = Object.assign(new EventEmitter(), { unref: vi.fn() })
      queueMicrotask(() => proc.emit('close', 1))
      return proc
    })
    expect(await loginAgent('opencode')).toBe('failed')
    expect(await loginAgent('opencode')).toBe('failed')
    expect(await loginAgent('opencode')).toBe('closed')
  })
})
