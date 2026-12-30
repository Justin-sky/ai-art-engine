import { economyLabels } from '../../i18n/locales/economy'
import type { EconomyPlan, Experiment } from './model'
import { connections } from './analysis'
import { subtree } from './plan'

// The shared graph runner is also compiled for Node without ambient DOM types.
interface DrawSurface {
  fillStyle: string
  strokeStyle: string
  lineWidth: number
  textAlign: 'left' | 'right' | 'center'
  font: string
  fillRect(x: number, y: number, w: number, h: number): void
  beginPath(): void
  roundRect(x: number, y: number, w: number, h: number, r: number): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  stroke(): void
  closePath(): void
  fill(): void
  setLineDash(dash: number[]): void
  fillText(text: string, x: number, y: number): void
  measureText(text: string): { width: number }
  getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray }
}
type SurfaceConstructor = new (
  w: number,
  h: number
) => { getContext(type: '2d'): DrawSurface | null }

/** A bounded canvas thumbnail. Cards follow the ordering in the layered map.
 * Links describe dependencies. Quantile curves use their actual sample steps. */
export function renderEconomyPreview(p: EconomyPlan, run: Experiment, balanced: boolean) {
  const Canvas = (globalThis as unknown as { OffscreenCanvas?: SurfaceConstructor }).OffscreenCanvas
  if (!Canvas) return
  const width = 960,
    height = 600
  const surface = new Canvas(width, height)
  const ctx = surface.getContext('2d')
  if (!ctx || typeof ctx.roundRect !== 'function') return
  const c = ctx
  const zh = /[\u3400-\u9fff]/.test(p.title + p.modules[0]?.name)
  const L = economyLabels(zh ? 'zh' : 'en')
  const ink = '#132c35',
    green = '#078676',
    muted = '#536c73',
    blue = '#4a76aa'
  const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 4 })
  const label = (
    s: string,
    x: number,
    y: number,
    size: number,
    color: string,
    weight = 500,
    align: 'left' | 'center' | 'right' = 'left',
    maxWidth = width
  ) => {
    c.font = weight + ' ' + size + 'px "Segoe UI","Microsoft YaHei",sans-serif'
    c.fillStyle = color
    c.textAlign = align
    let txt = s.replace(/[\r\n]+/g, ' ').slice(0, 128)
    if (c.measureText(txt).width > maxWidth) {
      while (txt.length > 1 && c.measureText(txt + '…').width > maxWidth) txt = txt.slice(0, -1)
      txt += '…'
    }
    c.fillText(txt, x, y)
  }
  const box = (x: number, y: number, w: number, h: number, r: number, color: string) => {
    c.fillStyle = color
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fill()
  }
  c.fillStyle = '#f1f6f5'
  c.fillRect(0, 0, width, height)
  box(27, 22, zh ? 117 : 169, 41, 10, '#d5efe8')
  label(L.modelTitle, zh ? 85 : 111, 50, 21, green, 700, 'center')
  label(p.title, zh ? 164 : 214, 53, 29, ink, 700, 'left', zh ? 595 : 535)
  label(
    balanced ? '✓ ' + L.previewBalanced : L.previewCheck,
    926,
    51,
    20,
    balanced ? green : '#bf542b',
    650,
    'right',
    164
  )
  const settings = p.settings
  const scenario = p.scenarios.find((s) => s.id === run.scenario)?.name ?? run.scenario
  const counts = [
    p.modules.length + ' ' + L.previewModules,
    p.resources.length + ' ' + L.previewResources,
    p.rules.length + ' ' + L.previewRules
  ]
  label(counts.join('  ·  '), 32, 94, 18, muted, 500, 'left', 524)
  label(scenario + '  /  ' + run.runs + ' ' + L.previewRuns, 927, 94, 18, muted, 500, 'right', 374)

  let parent = p.modules.find((m) => !m.parent)!
  let siblings = p.modules.filter((m) => m.parent === parent.id)
  while (siblings.length === 1) {
    parent = siblings[0]!
    siblings = p.modules.filter((m) => m.parent === parent.id)
  }
  if (!siblings.length) siblings = [parent]
  // Keep authored rows in visually adjacent cells, even after rearrangement.
  if (siblings.every((m) => m.x != null && m.y != null))
    siblings.sort((a, b) => a.y! - b.y! || a.x! - b.x!)
  const shown = siblings.slice(0, 9)
  const cols = shown.length < 4 ? shown.length : shown.length === 4 ? 2 : 3
  const rows = Math.ceil(shown.length / cols),
    stepX = 936 / cols,
    stepY = 274 / rows
  const w = Math.min(260, stepX - 64),
    h = Math.min(96, stepY - 26)
  const points = new Map(
    shown.map((m, i) => [
      m.id,
      { x: 12 + ((i % cols) + 0.5) * stepX, y: 110 + (Math.floor(i / cols) + 0.5) * stepY }
    ])
  )
  const links = connections(p, parent.id)
  for (const a of links.slice(0, 30)) {
    const start = points.get(a.from),
      end = points.get(a.to)
    if (!start || !end || start === end) continue
    const dx = end.x - start.x,
      dy = end.y - start.y
    if (Math.abs(dx) > stepX + 1 || Math.abs(dy) > stepY + 1) continue
    const resource = a.signals.some((s) => s.kind === 'resource')
    const pct = Math.min(
      dx ? (w / 2 + 3) / Math.abs(dx) : Infinity,
      dy ? (h / 2 + 3) / Math.abs(dy) : Infinity
    )
    const angle = Math.atan2(dy, dx),
      x = end.x - pct * dx,
      y = end.y - pct * dy
    const color = resource ? green : blue
    c.beginPath()
    c.moveTo(start.x + pct * dx, start.y + pct * dy)
    c.lineTo(x, y)
    c.setLineDash(resource ? [] : [5, 4])
    c.strokeStyle = color
    c.lineWidth = 2.6
    c.stroke()
    c.setLineDash([])
    c.beginPath()
    c.moveTo(x, y)
    for (const sign of [-1, 1])
      c.lineTo(x - 11 * Math.cos(angle + sign * 0.53), y - 11 * Math.sin(angle + sign * 0.53))
    c.closePath()
    c.fillStyle = color
    c.fill()
  }
  for (const [i, m] of shown.entries()) {
    const { x, y } = points.get(m.id)!
    const children = subtree(p, m.id)
    const n = p.rules.filter((r) => children.has(r.module)).length
    box(x - w / 2 - 1, y - h / 2 - 1, w + 2, h + 2, 15, '#ccdedc')
    box(x - w / 2, y - h / 2, w, h, 14, '#ffffff')
    label(('0' + (i + 1)).slice(-2), x - w / 2 + 16, y + 6, 17, green, 700)
    label(m.name, x - w / 2 + 50, y - 2, rows > 2 ? 19 : 22, ink, 700, 'left', w - 61)
    const line =
      (children.size - 1 > 0 ? children.size - 1 + ' ' + L.previewModules + '  ·  ' : '') +
      n +
      ' ' +
      L.previewRules
    label(line, x - w / 2 + 50, y + (rows > 2 ? 19 : 25), 15, muted, 500, 'left', w - 61)
  }
  const t = run.timeline,
    r = p.resources.find((v) => v.id === t?.resource)
  box(27, 397, 906, 179, 18, '#102f36')
  if (t && r) {
    const last = t.values.at(-1)!
    label(r.name, 50, 437, 23, '#f4fffa', 650, 'left', 310)
    label('P50   ' + fmt(last.p50) + ' ' + r.unit, 50, 490, 30, '#88ead1', 700, 'left', 306)
    label(
      'P10   ' + fmt(last.p10) + '    /    P90   ' + fmt(last.p90),
      51,
      542,
      17,
      '#b9d4d2',
      500,
      'left',
      303
    )
    const max = Math.max(0.000001, ...t.values.map((v) => v.p90))
    const xy = (i: number, v: number) =>
      [375 + (t.steps[i]! / settings.ticks) * 524, 526 - (98 * v) / max] as const
    c.fillStyle = '#2b5659'
    for (const y of [428, 477, 526]) c.fillRect(375, y, 524, 1)
    c.beginPath()
    for (let i = 0; i < t.values.length; i++) {
      const [x, y] = xy(i, t.values[i]!.p90)
      if (i) c.lineTo(x, y)
      else c.moveTo(x, y)
    }
    for (let i = t.values.length - 1; i >= 0; i--) c.lineTo(...xy(i, t.values[i]!.p10))
    c.closePath()
    c.fillStyle = '#27605d'
    c.fill()
    c.beginPath()
    for (let i = 0; i < t.values.length; i++) {
      const [x, y] = xy(i, t.values[i]!.p50)
      if (i) c.lineTo(x, y)
      else c.moveTo(x, y)
    }
    c.strokeStyle = '#6ae4c1'
    c.lineWidth = 3.5
    c.stroke()
    const [x0, y0] = xy(t.values.length - 1, last.p50)
    box(x0 - 4, y0 - 4, 9, 9, 4, '#baf7e5')
    label(L.previewFirst, 375, 554, 15, '#bad4d1')
    label(
      fmt(settings.ticks / settings.ticksPerDay) + ' ' + L.previewDay,
      637,
      554,
      15,
      '#bad4d1',
      500,
      'center'
    )
    label(L.previewLast, 900, 554, 15, '#bad4d1', 500, 'right')
  } else {
    label(p.title, 52, 500, 26, '#ecfffa', 600)
  }
  return { width, height, data: c.getImageData(0, 0, width, height).data }
}
