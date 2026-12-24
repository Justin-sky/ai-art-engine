import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Script } from 'node:vm'
import { buildSync } from 'esbuild'
import { describe, expect, it, vi } from 'vitest'
import { writeNodeGamePlayScaffold } from '../src/main/services/gamePlayScaffold'
import { sampleScene } from '../src/main/services/gamePlayStudioTemplate'
import {
  normalizeGameScene,
  normalizeGamePlaytestPlan,
  normalizeGameRecording,
  requiresGameInputV2,
  evaluateGamePlaytest,
  type GamePlaytestResult,
  type GameScene,
  type GameSceneObject
} from '../src/shared/gameRuntime'
import {
  monitoredGameHtml,
  parsePlayerEvent
} from '../src/renderer/src/features/chat/chatGamePlayer'

describe('scene contract', () => {
  it('preserves both templates and strips commands and unknown fields', () => {
    for (const is3d of [false, true]) {
      const scene = sampleScene(is3d)
      const input = {
        objects: scene.objects.map((v) => ({ ...v, command: 'save' })),
        script: 'run'
      }
      expect(normalizeGameScene(input)).toEqual(scene)
      expect(parsePlayerEvent({ type: 'scene', scene: input })).toEqual({ type: 'scene', scene })
    }
    const object = sampleScene(false).objects[0]
    for (const objects of [
      [],
      [object, object],
      [{ ...object, x: NaN }],
      [{ ...object, range: -1 }],
      [{ ...object, texture: 'https://example.com/sprite.jpg' }],
      [{ ...object, texture: 'data:image/svg+xml;base64,1234' }],
      [{ ...object, texture: 'data:image/webp;base64,' + 'x'.repeat(400000) }],
      Array.from({ length: 9 }, (_, i) => ({
        ...object,
        id: 'unit-' + i,
        texture: 'data:image/png;base64,' + 'x'.repeat(250000)
      }))
    ])
      expect(normalizeGameScene({ objects })).toBeNull()
  })
  it('accepts bounded data from the current player and rejects executable or non-finite values', () => {
    expect(
      parsePlayerEvent({ type: 'drag', id: 'hero', x: -2, y: 0, z: 4, path: 'untrusted' })
    ).toEqual({ type: 'drag', id: 'hero', x: -2, y: 0, z: 4 })
    for (const e of [
      { type: 'select', id: '../../foo' },
      { type: 'drag', id: 'hero', x: 3, y: Infinity },
      { type: 'capture', request: 1, image: 'data:image/svg+xml;base64,abcd' },
      { type: 'capture', request: -1, image: null },
      { type: 'apply', object: sampleScene(true).objects[0] }
    ])
      expect(parsePlayerEvent(e)).toBeUndefined()
    const seed = '"></script><img onerror=alert(1)>'
    const page = monitoredGameHtml('', 'test', seed)
    expect(page).toContain('data-seed="' + encodeURIComponent(seed) + '"')
    expect(page).not.toContain(seed)
  })
})

describe('host gameplay assertions', () => {
  it('limits the protocol, input count, frame budget and assertion fields', () => {
    for (const plan of [
      { seed: '' },
      { steps: [] },
      { steps: [{ code: 'eval', frames: 2 }] },
      { steps: [{ code: 'KeyA', frames: 0 }] },
      { steps: Array(4).fill({ code: 'Wait', frames: 600 }) },
      { assertions: [{ path: 'position[0]', op: 'changed' }] },
      { assertions: [{ path: 'score', op: 'gte', value: '0' }] },
      { assertions: [{ path: 'won', op: 'eq' }] }
    ])
      expect(normalizeGamePlaytestPlan(plan as never)).toBeNull()
    expect(
      normalizeGamePlaytestPlan({
        steps: [{ code: 'Wait', frames: 1 }],
        assertions: [{ path: 'won', op: 'eq', value: true }]
      })
    ).toBeTruthy()
  })
  it('requires seed, frame count and independent state checks instead of accepting a changed canvas', () => {
    const sample = {
      before: JSON.stringify({ frame: 0, position: [1], score: 0, seed: 'seed-1' }),
      after: JSON.stringify({ frame: 48, position: [5], score: 1, seed: 'seed-1', won: true }),
      errors: 0,
      changed: true,
      deterministic: true
    }
    const plan = normalizeGamePlaytestPlan()!
    expect(evaluateGamePlaytest(plan, sample).status).toBe('pass')
    for (const override of [{ frame: 12 }, { seed: 'forged' }, { score: 0 }, { position: [1] }]) {
      const after = JSON.stringify({ ...JSON.parse(sample.after), ...override })
      expect(evaluateGamePlaytest(plan, { ...sample, after }).status).toBe('fail')
    }
    const custom = normalizeGamePlaytestPlan({
      assertions: [{ path: 'score', op: 'gte', value: 99 }]
    })!
    expect(evaluateGamePlaytest(custom, { ...sample, deterministic: false })).toMatchObject({
      status: 'manual',
      steps: [],
      checks: [],
      seed: ''
    })
    expect(evaluateGamePlaytest(plan, { ...sample, errors: 1 }).status).toBe('fail')
    expect(
      evaluateGamePlaytest({ ...plan, assertions: [{ path: 'missing', op: 'changed' }] }, sample)
        .status
    ).toBe('manual')
  })
})

// Execute the real, bundled template and monitor with a fake drawing surface.
// No GPU, network, Electron session or node_modules in the game project is required.
function preview(scene: GameScene) {
  const folder = mkdtempSync(join(tmpdir(), 'game-studio-'))
  let bundle: string
  try {
    writeNodeGamePlayScaffold(folder, '2d')
    writeFileSync(join(folder, 'src/scene.json'), JSON.stringify(scene))
    bundle = buildSync({
      entryPoints: [join(folder, 'src/main.js')],
      bundle: true,
      format: 'iife',
      write: false
    }).outputFiles[0].text
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
  const probe = monitoredGameHtml('', 'test').match(
    /<script data-run="test">([\s\S]*?)<\/script>/
  )![1]
  const messages: unknown[] = []
  const port = {
    postMessage: (m: unknown) => messages.push(structuredClone(m)),
    onmessage: async (_e: { data: unknown }) => {}
  }
  const ctx = new Proxy(
    {},
    {
      get: (_, key) =>
        key === 'createRadialGradient' ? () => ({ addColorStop: vi.fn() }) : () => undefined
    }
  )
  const handlers = new Map<string, ((e: unknown) => void)[]>()
  function listen(name: string, fn: (e: unknown) => void) {
    handlers.set(name, [...(handlers.get(name) ?? []), fn])
  }
  const canvas = {
    style: {},
    getContext: () => ctx,
    getBoundingClientRect: () => ({ width: 320, height: 240, left: 0, top: 0 }),
    setPointerCapture: vi.fn(),
    addEventListener: listen
  }
  let draw = () => {}
  let load = () => {}
  const win = {
    addEventListener: (name: string, fn: () => void) => {
      if (name === 'load') load = fn
      else listen(name, fn)
    },
    __AIART_GAME_STATE__: () => ({ frame: 0 })
  }
  new Script(probe + '\n;' + bundle).runInNewContext({
    MessageChannel: class {
      port1 = port
      port2 = {}
    },
    parent: { postMessage: vi.fn() },
    window: win,
    innerWidth: 320,
    innerHeight: 240,
    getComputedStyle: () => ({ objectFit: 'contain' }),
    performance: { now: () => 0 },
    requestAnimationFrame: (fn: () => void) => {
      if (fn.name !== 'tick') draw = fn
    },
    document: {
      currentScript: { dataset: { run: 'test' }, textContent: probe, remove: vi.fn() },
      getElementById: () => ({ appendChild: vi.fn() }),
      createElement: () => ({
        ...canvas,
        toDataURL: () => 'data:image/jpeg;base64,/9j/' + win.__AIART_GAME_STATE__().frame
      }),
      querySelector: () => ({ ...canvas, width: 640, height: 360 }),
      querySelectorAll: () => [],
      addEventListener: vi.fn()
    }
  })
  load()
  const send = (data: unknown) => port.onmessage({ data })
  const replay = async (seed: string) => {
    const plan = normalizeGamePlaytestPlan({ seed })!
    await send({ type: 'probe', request: 1, plan })
    const message = parsePlayerEvent(messages.at(-1))
    if (message?.type !== 'probe' || !message.deterministic)
      throw new Error(JSON.stringify(messages))
    return evaluateGamePlaytest(plan, { ...message, deterministic: true })
  }
  return {
    messages,
    send,
    draw: () => draw(),
    snapshot: () => win.__AIART_GAME_STATE__(),
    replay,
    edit: (object: GameSceneObject) => send({ type: 'apply', object }),
    key: (name: string, code: string) =>
      handlers.get(name)!.forEach((fn) => fn({ code, key: code })),
    pointer: (event: string, x: number, y: number, kind = 'mouse') =>
      handlers.get(event)!.forEach((fn) =>
        fn({
          type: event,
          clientX: x,
          clientY: y,
          pointerId: 1,
          button: 0,
          buttons: event === 'pointerup' ? 0 : 1,
          pointerType: kind
        })
      )
  }
}

describe('real 2D game and monitor', () => {
  it('records key chords, restart, touch and pointer frames then replays the exact same final state', async () => {
    const game = preview(sampleScene(false))
    game.draw()
    const live = game.snapshot()
    await game.send({ type: 'perform', request: 9, seed: 'trace-1' })
    game.key('keydown', 'KeyW')
    game.key('keydown', 'ArrowRight')
    for (let i = 0; i < 4; i++) game.draw()
    game.key('keyup', 'KeyW')
    game.key('keyup', 'ArrowRight')
    game.key('keydown', 'KeyR')
    game.draw()
    game.pointer('pointerdown', 125, 120, 'touch')
    for (let i = 0; i < 47; i++) game.draw()
    game.pointer('pointerup', 125, 120, 'touch')
    game.draw()
    game.pointer('pointerdown', 245, 120)
    game.draw()
    await game.send({ type: 'feedback', request: 12 })
    const stage = parsePlayerEvent(game.messages.at(-1))
    if (stage?.type !== 'feedback') throw Error('Feedback not available')
    expect(stage.recording?.frames).toBe(54)
    expect(JSON.parse(stage.state)).toMatchObject({
      score: 1,
      collisions: [{ a: 'player', b: 'target' }]
    })
    await game.send({ type: 'finish', request: 9 })
    const done = parsePlayerEvent(game.messages.at(-1))
    if (done?.type !== 'finished' || !done.recording) throw Error('Missing recording')
    expect(game.snapshot()).toEqual(live)
    const recording = done.recording
    expect(recording).toEqual(stage.recording)
    expect(recording.steps).toMatchObject([
      { code: 'ArrowRight', held: ['KeyW'], frames: 4 },
      { code: 'Restart', frames: 1 },
      { pointer: { kind: 'touch', down: true, y: 0.5 }, frames: 47 },
      { pointer: { kind: 'touch', down: false } },
      { pointer: { kind: 'mouse', down: true } }
    ])
    expect(requiresGameInputV2(recording.steps)).toBe(true)
    const plan = normalizeGamePlaytestPlan({
      ...recording,
      assertions: [{ path: 'score', op: 'eq', value: 1 }]
    })!
    await game.send({ type: 'probe', request: 10, plan })
    const fast = parsePlayerEvent(game.messages.at(-1))
    if (fast?.type !== 'probe') throw Error('Missing fast replay')
    expect(fast.after).toBe(recording.after)
    expect(evaluateGamePlaytest(plan, { ...fast, deterministic: true }).status).toBe('pass')
    await game.send({ type: 'perform', request: 11, ...recording })
    for (let i = 0; i < recording.frames; i++) game.draw()
    expect(parsePlayerEvent(game.messages.at(-1))).toMatchObject({
      type: 'finished',
      request: 11,
      after: recording.after,
      complete: true
    })
    expect(game.snapshot()).toEqual(live)
  })
  it('guards imported steps, clips untrusted feedback and rejects off-canvas markers', async () => {
    const game = preview(sampleScene(false))
    await game.send({ type: 'feedback', request: 2, point: { x: 0.5, y: 0.01 } })
    expect(parsePlayerEvent(game.messages.at(-1))).toEqual({ type: 'outside', request: 2 })
    await game.send({ type: 'feedback', request: 3, point: { x: 88 / 640, y: 0.5 } })
    expect(parsePlayerEvent(game.messages.at(-1))).toMatchObject({
      type: 'feedback',
      request: 3,
      point: { x: 88 / 640, y: 0.5 },
      object: { id: 'player' }
    })
    const source = { seed: 's', after: '{}', frames: 1, truncated: false }
    const step = { code: 'KeyW', frames: 1 }
    expect(normalizeGameRecording({ ...source, steps: [step] })).toEqual({
      ...source,
      steps: [step]
    })
    for (const patch of [
      { code: 'Control' },
      { held: ['eval'] },
      { pointer: null },
      { pointer: { x: 2, y: 1, kind: 'touch', down: true } },
      { frames: 2 }
    ])
      expect(normalizeGameRecording({ ...source, steps: [{ ...step, ...patch }] })).toBeNull()
    expect(
      parsePlayerEvent({
        type: 'feedback',
        request: 3,
        state: '',
        image: 'data:image/svg+xml;base64,x'
      })
    ).toBeUndefined()
  })
  it('reads persisted edits, repeats scenarios, verifies a changed range and restores live progress', async () => {
    const scene = sampleScene(false)
    scene.objects[0].range = 0
    const game = preview(scene)
    expect(game.messages.at(-1)).toEqual({ type: 'scene', scene })
    game.draw()
    const live = game.snapshot()
    expect(live).toMatchObject({ frame: 1, score: 0 })
    expect((await game.replay('run-1')).status).toBe('fail')
    expect(game.snapshot()).toEqual(live)
    await game.edit({ ...scene.objects[0], range: 16 })
    const a: GamePlaytestResult = await game.replay('run-1')
    expect(a.status).toBe('pass')
    expect(JSON.parse(a.after)).toMatchObject({ frame: 48, score: 1, playerRange: 16 })
    expect((await game.replay('run-1')).after).toEqual(a.after)
    const b = await game.replay('run-1-validation')
    expect(JSON.parse(b.after).target).not.toEqual(JSON.parse(a.after).target)
    expect(game.snapshot()).toMatchObject({ frame: 1, score: 0, playerRange: 16 })
    await game.send({ type: 'capture', source: 'replay', request: 2 })
    expect(parsePlayerEvent(game.messages.at(-1))).toEqual({
      type: 'capture',
      request: 2,
      image: 'data:image/jpeg;base64,/9j/48'
    })
  })
  it('freezes during editing and suspension and translates letterboxed drag coordinates', async () => {
    const game = preview(sampleScene(false))
    const edit = { type: 'configure', active: true, editing: true, selected: 'player', debug: true }
    await game.send(edit)
    game.pointer('pointerdown', 44, 120)
    game.pointer('pointermove', 54, 125)
    game.pointer('pointerup', 54, 125)
    game.draw()
    expect(game.messages.slice(-2)).toEqual([
      { type: 'select', id: 'player' },
      { type: 'drag', id: 'player', x: 108, y: 190, z: undefined }
    ])
    await game.send({ ...edit, editing: false, active: false })
    game.draw()
    expect(game.snapshot().frame).toBe(0)
    await game.send({ ...edit, editing: false })
    game.draw()
    expect(game.snapshot().frame).toBe(1)
  })
})
