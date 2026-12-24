import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { runGameAgentPlay as play } from '../src/main/services/gameAgentPlayService'
import type { GameAgentPlayInput } from '../src/shared/gameAgentPlay'

const created = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({
  BrowserWindow: class {
    constructor(options: unknown) {
      return created(options)
    }
  }
}))

function sandbox(seed = 'known', score = 1) {
  const session = Object.assign(new EventEmitter(), {
    protocol: { handle: vi.fn(), unhandle: vi.fn() },
    webRequest: { onBeforeRequest: vi.fn() },
    setPermissionCheckHandler: vi.fn(),
    setPermissionRequestHandler: vi.fn(),
    setDevicePermissionHandler: vi.fn(),
    setDisplayMediaRequestHandler: vi.fn()
  })
  const image = {
    isEmpty: () => false,
    resize: () => image,
    toBitmap: () => Buffer.from([17, 27, 33, 255]),
    toJPEG: () => Buffer.from(seed)
  }
  let moved = false
  const wc = Object.assign(new EventEmitter(), {
    session,
    setWebRTCIPHandlingPolicy: vi.fn(),
    setWindowOpenHandler: vi.fn(),
    setAudioMuted: vi.fn(),
    capturePage: vi.fn(async () => image),
    executeJavaScriptInIsolatedWorld: vi.fn(async () => ({ frames: 4, fps: 55 })),
    executeJavaScript: vi.fn(async (script: string) => {
      if (script.includes('api.reset(')) return true
      if (script.includes('api.run(')) {
        moved = true
        return undefined
      }
      wc.emit('console-message', { level: 'info', message: 'seed ' + seed })
      return JSON.stringify({
        seed,
        frame: moved ? 4 : 0,
        score: moved ? score : 0,
        collisions: [{ frame: 3, a: 'player', b: seed }, null, { frame: 1, a: 1, b: 'wrong' }]
      })
    })
  })
  return {
    webContents: wc,
    loadURL: vi.fn(async (_url: string) => {}),
    isDestroyed: () => false,
    destroy: vi.fn()
  }
}
const input = (): GameAgentPlayInput => ({
  html: '<title>untrusted content</title>',
  plan: {
    seed: 'known',
    steps: [{ code: 'ArrowLeft', frames: 4 }],
    assertions: [{ path: 'score', op: 'gte', value: 1 }]
  },
  trusted: true
})

let win: ReturnType<typeof sandbox>
beforeEach(() => {
  win = sandbox()
  created.mockReset().mockReturnValue(win)
})
afterEach(() => vi.useRealTimers())

it('separates the candidate document from all host protocols, permissions and navigation', async () => {
  const args = input()
  const pending = play(args)
  const wc = win.webContents
  const { session } = wc
  expect(created).toHaveBeenCalledWith(
    expect.objectContaining({
      show: false,
      webPreferences: expect.objectContaining({
        partition: expect.stringMatching(/^agent-play-studio-/),
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        contextIsolation: true,
        webviewTag: false,
        disableDialogs: true
      })
    })
  )
  const entry = win.loadURL.mock.calls[0][0]
  const request = session.webRequest.onBeforeRequest.mock.calls[0][0]
  for (const [resourceType, url, cancel] of [
    ['mainFrame', entry, false],
    ['subFrame', entry, true],
    ['xhr', 'https://example.invalid/', true],
    ['image', 'file:///work/file.png', true],
    ['media', 'studio-media://private/file.mp4', true],
    ['script', 'blob:injected', true],
    ['image', 'data:image/png;base64,abc', false]
  ]) {
    const respond = vi.fn()
    request({ resourceType, url }, respond)
    expect(respond).toHaveBeenCalledWith({ cancel })
  }
  const handler = session.protocol.handle.mock.calls[0][1]
  const response = handler(new Request(entry))
  expect(response.headers.get('Content-Security-Policy')).toContain("connect-src 'none'")
  expect(response.headers.get('Content-Security-Policy')).toContain('sandbox allow-scripts')
  expect(handler(new Request(entry)).status).toBe(403)
  expect(session.setPermissionCheckHandler.mock.calls[0][0]()).toBe(false)
  expect(session.setDevicePermissionHandler.mock.calls[0][0]()).toBe(false)
  const grant = vi.fn()
  session.setPermissionRequestHandler.mock.calls[0][0](wc, 'media', grant)
  expect(grant).toHaveBeenCalledWith(false)
  const preventDefault = vi.fn()
  wc.emit('will-frame-navigate', { preventDefault })
  session.emit('will-download', { preventDefault })
  expect(preventDefault).toHaveBeenCalledTimes(2)
  expect(wc.setWindowOpenHandler.mock.calls[0][0]()).toEqual({ action: 'deny' })
  expect((await pending).status).toBe('fail')
  expect(await response.text()).toBe(args.html)
  expect(session.protocol.unhandle).toHaveBeenCalledWith('studio-gameplay')
  expect(win.destroy).toHaveBeenCalledOnce()
})

it('holds the assertions and seeds fixed and suppresses any hidden-run content', async () => {
  const next = sandbox('withheld-seed', 0)
  created.mockReturnValueOnce(win).mockReturnValueOnce(next)
  const args = { ...input(), seeds: ['known', 'withheld-seed'] }
  const pending = play(args)
  args.seeds[1] = 'changed'
  args.plan!.assertions![0].value = 0
  args.plan!.steps![0].frames = 13
  const result = await pending
  expect(result.status).toBe('fail')
  expect(result.deterministic).toBe(true)
  expect(result.runs[0]).toMatchObject({
    seed: 'known',
    status: 'pass',
    frames: 4,
    fps: 55,
    collisions: [{ frame: 3, a: 'player', b: 'known' }]
  })
  expect(result.runs[1]).toMatchObject({
    seed: '',
    status: 'fail',
    heldOut: true,
    before: '',
    after: '',
    diagnostics: [],
    collisions: [],
    logs: [],
    steps: []
  })
  expect(result.errors).toEqual(['GAME_PLAY_HELD_OUT_FAILED'])
  expect(JSON.stringify(result)).not.toContain('withheld-seed')
  expect(result.screenshot).toBe(
    'data:image/jpeg;base64,' + Buffer.from('known').toString('base64')
  )
  expect(created.mock.calls[0][0].webPreferences.partition).not.toBe(
    created.mock.calls[1][0].webPreferences.partition
  )
  for (const player of [win, next]) {
    const code = JSON.stringify(player.webContents.executeJavaScript.mock.calls)
    expect(code).not.toContain('assertions')
    expect(code).not.toContain('score')
    expect(code).not.toContain(args.html)
    expect(player.destroy).toHaveBeenCalledOnce()
  }
})

it('never treats a generic page or observation as a passing bridge', async () => {
  const result = await play({ ...input(), trusted: false, screenshot: false })
  expect(result).toMatchObject({ status: 'manual', deterministic: false })
  expect(result.screenshot).toBeUndefined()
  expect(result.runs[0]).toMatchObject({ input: 'browser', checks: [], seed: '' })
  expect(JSON.stringify(win.webContents.executeJavaScript.mock.calls)).not.toContain('api.reset')
  const observation = await play({ ...input(), mode: 'observe' })
  expect(observation.runs[0]).toMatchObject({ input: 'observe', checks: [], status: 'manual' })
})

it('records browser errors as failures even if every assertion passes', async () => {
  const pending = play(input())
  win.webContents.emit('console-message', { level: 'error', message: 'runtime exception' })
  const result = await pending
  expect(result.status).toBe('fail')
  expect(result.errors).toEqual(['runtime exception'])
  expect(result.runs[0].checks.every((c) => c.passed)).toBe(true)
})

it('cannot verify missing observations', async () => {
  const args = input()
  args.plan!.assertions![0].path = 'absent'
  const result = await play(args)
  expect(result.status).toBe('manual')
  expect(result.runs[0].checks.at(-1)?.passed).toBeNull()
})

it.each([
  { html: '' },
  { plan: { steps: [{ code: 'eval', frames: 3 }] } },
  { seeds: [] },
  { seeds: ['a', 'a'] },
  { seeds: ['  '] },
  { seeds: Array.from({ length: 13 }, (_, i) => String(i)) }
])('rejects malformed input %j before opening a browser', async (invalid) => {
  const result = await play({ ...input(), ...invalid })
  expect(result.status).toBe('fail')
  expect(created).not.toHaveBeenCalled()
})

it('handles cancellation before launch and during an unresponsive load', async () => {
  const controller = new AbortController()
  win.loadURL.mockReturnValue(new Promise(() => {}))
  const pending = play(input(), controller.signal)
  controller.abort()
  expect((await pending).status).toBe('cancelled')
  expect(win.destroy).toHaveBeenCalledOnce()
  expect((await play(input(), controller.signal)).status).toBe('cancelled')
  expect(created).toHaveBeenCalledOnce()
})

it('bounds renderer stalls from the main process', async () => {
  vi.useFakeTimers()
  win.webContents.capturePage.mockReturnValue(new Promise(() => {}))
  const pending = play(input())
  await vi.advanceTimersByTimeAsync(20000)
  const result = await pending
  expect(result.status).toBe('fail')
  expect(result.errors).toContain('GAME_PLAY_STALLED')
  expect(win.destroy).toHaveBeenCalledOnce()
})
