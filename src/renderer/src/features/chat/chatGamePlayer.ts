import probe from './gamePlayerProbe.js?raw'

type PlayerLog = { type: 'log'; level: 'log' | 'info' | 'warn' | 'error'; text: string }
type PlayerSample = {
  type: 'probe'
  before: string
  after: string
  changed: boolean | null
  errors: number
}
export type GamePlayerEvent =
  PlayerLog | PlayerSample | { type: 'ready' } | { type: 'fps'; value: number }

// The parent CSP forbids inline scripts and srcdoc. The existing studio-gameplay scheme
// issues its own stricter response headers; this narrows media to self-contained data.
export function monitoredGameHtml(html: string, id: string): string {
  if (!/^[a-z0-9-]{1,64}$/i.test(id)) throw new Error('Invalid run ID')
  const policy =
    "img-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'"
  const bootstrap =
    '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '">' +
    '<script data-run="' +
    id +
    '">' +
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
      before: m.before.slice(0, 800),
      after: m.after.slice(0, 800),
      changed: m.changed,
      errors: m.errors
    }
  }
  return undefined
}
