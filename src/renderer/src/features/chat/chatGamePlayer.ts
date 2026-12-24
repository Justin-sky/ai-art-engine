import probe from './gamePlayerProbe.js?raw'
import {
  normalizeGameObject,
  normalizeGamePoint,
  normalizeGameRecording,
  normalizeGameScene,
  validGameObjectId,
  type GamePoint,
  type GameRecording,
  type GameScene,
  type GameSceneObject
} from '@shared/gameRuntime'

type PlayerLog = { type: 'log'; level: 'log' | 'info' | 'warn' | 'error'; text: string }
type PlayerSample = {
  type: 'probe'
  before: string
  after: string
  changed: boolean | null
  errors: number
  request?: number
  deterministic?: boolean
}
export type GamePlayerEvent =
  | PlayerLog
  | PlayerSample
  | { type: 'ready' }
  | { type: 'recorder' }
  | { type: 'outside'; request: number }
  | {
      type: 'feedback'
      request: number
      state: string
      image: string | null
      object?: GameSceneObject
      point?: GamePoint
      recording?: GameRecording
    }
  | { type: 'progress'; request: number; frames: number }
  | {
      type: 'finished'
      request: number
      after?: string
      complete: boolean
      recording?: GameRecording
    }
  | { type: 'fps'; value: number }
  | { type: 'scene'; scene: GameScene | null }
  | { type: 'select'; id: string }
  | { type: 'drag'; id: string; x: number; y: number; z?: number }
  | { type: 'capture'; request: number; image: string | null }

// The parent CSP forbids inline scripts and srcdoc. The existing studio-gameplay scheme
// issues its own stricter response headers; this narrows media to self-contained data.
export function monitoredGameHtml(html: string, id: string, seed?: string): string {
  if (!/^[a-z0-9-]{1,64}$/i.test(id)) throw new Error('Invalid run ID')
  const policy =
    "img-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'"
  const bootstrap =
    '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '">' +
    '<script data-run="' +
    id +
    '"' +
    (seed && seed.length <= 80 ? ' data-seed="' + encodeURIComponent(seed) + '"' : '') +
    '>' +
    probe +
    '</script>\n'
  const prefix = html.match(/^\s*<!doctype\s+html\s*>/i)?.[0] ?? ''
  return (prefix || '<!doctype html>') + bootstrap + html.slice(prefix.length)
}

export function playerPort(
  event: MessageEvent,
  frame: Window | null,
  id: string
): MessagePort | undefined {
  if (
    !frame ||
    !id ||
    event.source !== frame ||
    event.origin !== 'null' ||
    event.data?.type !== 'studio-game-player' ||
    event.data.id !== id ||
    event.ports.length !== 1
  )
    return
  return event.ports[0]
}

// Never use event data as commands, markup or IPC arguments.
export function parsePlayerEvent(input: unknown): GamePlayerEvent | undefined {
  if (!input || typeof input !== 'object') return
  const m = input as Record<string, unknown>
  if (m.type === 'ready') return { type: 'ready' }
  if (m.type === 'recorder') return { type: 'recorder' }
  if (m.type === 'scene') {
    const scene = normalizeGameScene(m.scene)
    if (m.scene === null || scene) return { type: 'scene', scene }
  }
  if (m.type === 'select' && validGameObjectId(m.id)) return { type: 'select', id: m.id }
  if (m.type === 'drag' && validGameObjectId(m.id)) {
    const point = (n: unknown): n is number =>
      typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 100000
    if (point(m.x) && point(m.y) && (m.z === undefined || point(m.z)))
      return { type: 'drag', id: m.id, x: m.x, y: m.y, ...(m.z !== undefined ? { z: m.z } : {}) }
  }
  const request =
    typeof m.request === 'number' && Number.isSafeInteger(m.request) && m.request > 0
      ? m.request
      : undefined
  if (m.type === 'outside' && request) return { type: 'outside', request }
  if (
    m.type === 'progress' &&
    request &&
    typeof m.frames === 'number' &&
    Number.isInteger(m.frames) &&
    m.frames >= 0 &&
    m.frames <= 1800
  )
    return { type: 'progress', request, frames: m.frames }
  if (m.type === 'finished' && request) {
    const recording = normalizeGameRecording(m.recording)
    if (m.recording !== undefined && !recording)
      return { type: 'finished', request, complete: false }
    return {
      type: 'finished',
      request,
      complete: m.complete === true,
      ...(typeof m.after === 'string' ? { after: m.after.slice(0, 800) } : {}),
      ...(recording ? { recording } : {})
    }
  }
  if ((m.type === 'capture' || m.type === 'feedback') && request) {
    if (
      m.image !== null &&
      (typeof m.image !== 'string' ||
        m.image.length > (m.type === 'feedback' ? 700000 : 128000) ||
        !/^data:image\/jpeg;base64,\/9j\/[a-z0-9+/]+={0,2}$/i.test(m.image))
    )
      return
    if (m.type === 'capture') return { type: 'capture', request, image: m.image }
    const object = normalizeGameObject(m.object)
    const point = normalizeGamePoint(m.point)
    if (typeof m.state !== 'string' || (m.point !== undefined && !point)) return
    if (object) delete object.texture
    const recording = normalizeGameRecording(m.recording)
    return {
      type: 'feedback',
      request,
      image: m.image,
      state: m.state.slice(0, 800),
      ...(point ? { point } : {}),
      ...(object ? { object } : {}),
      ...(recording ? { recording } : {})
    }
  }
  if (
    m.type === 'fps' &&
    typeof m.value === 'number' &&
    Number.isInteger(m.value) &&
    m.value >= 0 &&
    m.value <= 1000
  ) {
    return { type: 'fps', value: m.value }
  }
  if (
    m.type === 'log' &&
    typeof m.text === 'string' &&
    (m.level === 'log' || m.level === 'info' || m.level === 'warn' || m.level === 'error')
  ) {
    return { type: 'log', level: m.level, text: m.text.slice(0, 800) }
  }
  if (
    m.type === 'probe' &&
    typeof m.before === 'string' &&
    typeof m.after === 'string' &&
    (typeof m.changed === 'boolean' || m.changed === null) &&
    typeof m.errors === 'number' &&
    Number.isSafeInteger(m.errors) &&
    m.errors >= 0
  ) {
    return {
      type: 'probe',
      ...(request ? { request, deterministic: m.deterministic === true } : {}),
      before: m.before.slice(0, 800),
      after: m.after.slice(0, 800),
      changed: m.changed,
      errors: m.errors
    }
  }
  return undefined
}
