import { Script } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import {
  monitoredGameHtml,
  parsePlayerEvent,
  playerPort
} from '../src/renderer/src/features/chat/chatGamePlayer'

describe('game player sandbox', () => {
  it('starts monitoring before game scripts, even in a fragment, without rewriting game code', () => {
    const game = '<script>throw new Error("early")</script><canvas></canvas>'
    const page = monitoredGameHtml(game, 'run-32')
    expect(page.startsWith('<!doctype html>')).toBe(true)
    expect(page.endsWith(game)).toBe(true)
    const probe = page.match(/<script data-run="run-32">([\s\S]*?)<\/script>/)?.[1]
    expect(probe).toContain('new MessageChannel()')
    expect(() => new Script(probe!)).not.toThrow()
    expect(monitoredGameHtml('  <!DOCTYPE html>\n' + game, 'a').match(/<!doctype/gi)).toHaveLength(
      1
    )
    expect(() => monitoredGameHtml(game, '"><script>')).toThrow('Invalid run ID')
  })

  it('only allows embedded media, no connections, subframes or forms', () => {
    const page = monitoredGameHtml('<html><body>abc</body></html>', '42')
    const policy = page.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1]
    expect(policy).toContain('img-src data: blob:; media-src data: blob:')
    for (const rule of ['connect-src', 'frame-src', 'object-src', 'form-action', 'base-uri']) {
      expect(policy).toContain(rule + " 'none'")
    }
    expect(policy).not.toContain('studio-media:')
  })

  it('only simulates inputs on request and reads canvas pixels during a draw frame', async () => {
    const body = monitoredGameHtml('', 'a').match(/<script data-run="a">([\s\S]*?)<\/script>/)![1]
    const postMessage = vi.fn()
    const port1 = { postMessage, onmessage: async (_event: { data: string }) => {} }
    const keys: string[] = []
    let painting = false
    const getImageData = vi.fn(() => ({ data: [painting ? keys.length : 0] }))
    class Input {
      constructor(
        readonly type: string,
        readonly options: { code: string }
      ) {}
    }
    const target = {
      dispatchEvent(e: Input) {
        if (e.type === 'keydown') keys.push(e.options.code)
        if (e.type === 'click') keys.push('click')
      }
    }
    new Script(body).runInNewContext({
      MessageChannel: class {
        port1 = port1
        port2 = {}
      },
      parent: { postMessage: vi.fn() },
      window: { addEventListener: vi.fn(), __AIART_GAME_STATE__: () => ({ count: keys.length }) },
      document: {
        currentScript: { dataset: { run: 'a' }, textContent: body, remove: vi.fn() },
        addEventListener: vi.fn(),
        activeElement: target,
        elementFromPoint: () => target,
        querySelector: () => ({ width: 50, height: 50 }),
        createElement: () => ({ getContext: () => ({ drawImage: vi.fn(), getImageData }) })
      },
      performance: { now: () => 0 },
      requestAnimationFrame: (callback: (time: number) => void) => {
        if (callback.name === 'tick') return
        painting = true
        callback(0)
        painting = false
      },
      setTimeout: (callback: () => void) => callback(),
      innerWidth: 100,
      innerHeight: 100,
      HTMLElement: class {},
      PointerEvent: Input,
      MouseEvent: Input,
      KeyboardEvent: Input
    })
    await port1.onmessage({ data: 'other' })
    expect(keys).toHaveLength(0)
    expect(getImageData).not.toHaveBeenCalled()
    await port1.onmessage({ data: 'probe' })
    expect(keys).toEqual(['Enter', 'click', 'ArrowRight', 'Space'])
    expect(getImageData).toHaveBeenCalledTimes(2)
    expect(postMessage).toHaveBeenCalledWith({
      type: 'probe',
      before: '{"count":0}',
      after: '{"count":4}',
      changed: true,
      errors: 0
    })
  })

  it('accepts one port only from the current run in the exact sandboxed frame', () => {
    const frame = {} as Window
    const data = { type: 'studio-game-player', id: 'run1' }
    const port = {} as MessagePort
    const receive = (patch: Partial<MessageEvent> = {}) =>
      playerPort(
        { data, origin: 'null', source: frame, ports: [port], ...patch } as MessageEvent,
        frame,
        'run1'
      )
    expect(receive()).toBe(port)
    expect(receive({ origin: 'studio-gameplay://local' })).toBeUndefined()
    expect(receive({ source: {} as Window })).toBeUndefined()
    expect(receive({ data: { ...data, id: 'old' } })).toBeUndefined()
    expect(receive({ data: {} })).toBeUndefined()
    expect(receive({ ports: [port, port] })).toBeUndefined()
    expect(receive({ ports: [] })).toBeUndefined()
  })

  it('restricts messages to bounded telemetry and never accepts host actions or a win verdict', () => {
    const text = 'a'.repeat(3000)
    const probe = { type: 'probe', before: '', after: text, changed: null, errors: 0 }
    expect(parsePlayerEvent({ ...probe, won: true })).toEqual({
      ...probe,
      after: text.slice(0, 800)
    })
    expect(parsePlayerEvent({ type: 'log', level: 'warn', text })).toEqual({
      type: 'log',
      level: 'warn',
      text: text.slice(0, 800)
    })
    expect(parsePlayerEvent({ type: 'fps', value: 60 })).toEqual({ type: 'fps', value: 60 })
    for (const invalid of [
      null,
      false,
      { type: 'diagnose' },
      { type: 'fps', value: Infinity },
      { type: 'log', level: 'html', text },
      { type: 'log', level: 'error', text: 42 },
      { ...probe, changed: 'yes' },
      { ...probe, errors: -1 }
    ])
      expect(parsePlayerEvent(invalid)).toBeUndefined()
  })
})
