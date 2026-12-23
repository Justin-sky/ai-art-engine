import { EventEmitter } from 'node:events'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runGamePlaySmokeTest } from '../src/main/services/gamePlaySmokeService'

const input = { htmlRelativePath: 'src/renderer/index.html', sampleCount: 1 }
function makeWindow() {
  const session = Object.assign(new EventEmitter(), {
    webRequest: { onBeforeRequest: vi.fn() },
    setPermissionCheckHandler: vi.fn(),
    setPermissionRequestHandler: vi.fn()
  })
  const webContents = Object.assign(new EventEmitter(), {
    session,
    setWindowOpenHandler: vi.fn(),
    setAudioMuted: vi.fn(),
    isCrashed: () => false,
    capturePage: vi.fn(async () => ({
      isEmpty: () => false,
      toBitmap: () => Buffer.from([120, 180, 230, 255])
    }))
  })
  return {
    webContents,
    loadFile: vi.fn(async (_path: string) => {}),
    destroy: vi.fn(),
    isDestroyed: () => false
  }
}
let win: ReturnType<typeof makeWindow>
const created = vi.fn()
vi.mock('../src/main/services/projectService', () => ({
  projectService: { getRoot: () => process.cwd() }
}))
vi.mock('electron', () => ({
  BrowserWindow: class {
    constructor(options: unknown) {
      created(options)
      return win
    }
  }
}))

describe('hidden game smoke window', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    win = makeWindow()
    created.mockClear()
  })
  afterEach(() => vi.useRealTimers())

  it('fails on a real Electron error even if a non-black frame was captured', async () => {
    const pending = runGamePlaySmokeTest(input)
    win.webContents.emit('console-message', { level: 'warning', message: 'unrelated warning' })
    win.webContents.emit('console-message', { level: 'error', message: 'Uncaught Error: startup' })
    await vi.runAllTimersAsync()
    const report = await pending
    expect(report.status).toBe('fail')
    expect(report.errors).toEqual(['Uncaught Error: startup'])
    expect(report.metrics.frames).toBe(1)
    expect(win.destroy).toHaveBeenCalledOnce()
  })

  it('isolates the session, denying navigation, popups and network or local-file requests', async () => {
    const pending = runGamePlaySmokeTest(input)
    expect(created).toHaveBeenCalledWith(
      expect.objectContaining({
        show: false,
        webPreferences: expect.objectContaining({
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          disableDialogs: true,
          partition: expect.stringMatching(/^game-smoke-/)
        })
      })
    )
    const { session, setWindowOpenHandler } = win.webContents
    const entry = pathToFileURL(win.loadFile.mock.calls[0][0]).href
    const request = session.webRequest.onBeforeRequest.mock.calls[0][0]
    for (const [resourceType, url, cancel] of [
      ['mainFrame', entry, false],
      ['image', 'data:image/png;base64,abc', false],
      ['worker', 'blob:null/uuid', false],
      ['xhr', 'https://example.invalid', true],
      ['subFrame', entry, true],
      ['image', 'file:///elsewhere.png', true]
    ]) {
      const respond = vi.fn()
      request({ resourceType, url }, respond)
      expect(respond).toHaveBeenCalledWith({ cancel })
    }
    expect(setWindowOpenHandler.mock.calls[0][0]()).toEqual({ action: 'deny' })
    const preventDefault = vi.fn()
    win.webContents.emit('will-frame-navigate', { preventDefault })
    session.emit('will-download', { preventDefault })
    expect(preventDefault).toHaveBeenCalledTimes(2)
    await vi.runAllTimersAsync()
    expect((await pending).ok).toBe(false)
  })

  it.each(['load', 'capture'])(
    'tears down a stalled %s without hanging the build',
    async (stage) => {
      const stalled = new Promise<never>(() => {})
      if (stage === 'load') win.loadFile.mockReturnValue(stalled)
      else win.webContents.capturePage.mockReturnValue(stalled)
      const pending = runGamePlaySmokeTest(input)
      await vi.advanceTimersByTimeAsync(12500)
      const report = await pending
      expect(report.status).toBe('fail')
      expect(report.errors.join(' ')).toContain('超时')
      expect(win.destroy).toHaveBeenCalledOnce()
    }
  )
})
