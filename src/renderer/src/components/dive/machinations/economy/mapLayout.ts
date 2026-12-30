import type { Connection } from '@shared/gameAssets/economy/analysis'
import type { EconomyModule } from '@shared/gameAssets/economy/model'

export interface Point {
  x: number
  y: number
}
export const cardWidth = 192
export const cardHeight = 122
/** Remove one vertex at a time, preferring sources and then the smallest
 * incoming degree. Back edges are routed separately, not unrolled as copies. */
export function layoutModules(items: EconomyModule[], links: Connection[]) {
  const live = new Set(items.map((item) => item.id))
  const incoming = new Map(items.map((m) => [m.id, 0]))
  const edges = new Map<string, string[]>()
  const rank = new Map<string, number>()
  for (const { from, to } of links) {
    if (!live.has(from) || !live.has(to)) continue
    incoming.set(to, (incoming.get(to) ?? 0) + 1)
    const list = edges.get(from) ?? []
    list.push(to)
    edges.set(from, list)
  }
  const columns: EconomyModule[][] = []
  while (live.size) {
    let choice: EconomyModule | undefined
    for (const m of items)
      if (live.has(m.id) && (!choice || incoming.get(m.id)! < incoming.get(choice.id)!)) choice = m
    if (!choice) break
    const id = choice.id
    live.delete(id)
    const depth = rank.get(id) ?? 0
    const col = columns[depth] ?? []
    col.push(choice)
    columns[depth] = col
    for (const to of edges.get(id) ?? []) {
      if (!live.has(to)) continue
      incoming.set(to, incoming.get(to)! - 1)
      rank.set(to, Math.max(depth + 1, rank.get(to) ?? 0))
    }
  }
  const rows = Math.max(1, ...columns.map((col) => col.length))
  const isolated = links.length === 0
  const result = new Map<string, Point>()
  columns.forEach((col, i) =>
    col.forEach((m, j) => {
      const x = isolated ? (j % 3) * 256 : i * 304
      const y = isolated ? Math.floor(j / 3) * 184 : ((rows - col.length) / 2 + j) * 194
      result.set(m.id, { x: m.x ?? x + 42, y: m.y ?? y + 60 })
    })
  )
  return result
}

export function routeLink(a: Point, b: Point, index: number, parallel = false) {
  const { x: ax, y: ay } = a
  const { x: bx, y: by } = b
  const centerA = ay + cardHeight / 2,
    centerB = by + cardHeight / 2
  const span = Math.abs(bx - ax)
  if (span >= cardWidth + 20 && span < 2 * cardWidth + 100) {
    const right = bx > ax
    const x = ax + (right ? cardWidth : 0)
    const end = bx + (right ? 0 : cardWidth)
    const mid = (x + end) / 2
    const offset = parallel ? (right ? -15 : 15) : 0
    // Separate approaches from the rows above and below a common port.
    const bend = Math.sign(by - ay) * Math.min(34, Math.abs(by - ay) / 4)
    const start = { x, y: centerA + offset + bend }
    const finish = { x: end + (right ? -5 : 5), y: centerB + offset - bend }
    return {
      start,
      end: finish,
      d: `M${x},${start.y} C${mid},${start.y} ${mid},${finish.y} ${finish.x},${finish.y}`,
      x: mid,
      y:
        (centerA + centerB) / 2 +
        offset +
        (Math.abs(ay - by) < 60 ? (parallel && !right ? 18 : -18) : 0)
    }
  }
  if (span >= 2 * cardWidth + 100 && Math.abs(ay - by) < cardHeight + 12) {
    const x1 = ax + cardWidth / 2,
      x2 = bx + cardWidth / 2
    const lane =
      Math.max(ay, by) + cardHeight + (parallel ? (ax > bx ? 50 : 21) : 32 + (index % 3) * 10)
    return {
      start: { x: x1, y: ay + cardHeight },
      end: { x: x2, y: by + cardHeight + 5 },
      d: `M${x1},${ay + cardHeight} L${x1},${lane} L${x2},${lane} L${x2},${by + cardHeight + 5}`,
      x: (x1 + x2) / 2,
      y: lane
    }
  }
  const down = by >= ay
  const y1 = ay + (down ? cardHeight : 0),
    y2 = by + (down ? -5 : cardHeight + 5)
  const mid = (y1 + y2) / 2
  const offset = parallel ? (down ? 51 : -51) : 0
  const x1 = ax + cardWidth / 2 + offset,
    x2 = bx + cardWidth / 2 + offset
  if (span >= 2 * cardWidth + 100) {
    const lane = mid + (parallel ? (down ? 14 : -14) : 0)
    return {
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      d: `M${x1},${y1} L${x1},${lane} L${x2},${lane} L${x2},${y2}`,
      x: (x1 + x2) / 2,
      y: lane
    }
  }
  return {
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    d: `M${x1},${y1} C${x1},${mid} ${x2},${mid} ${x2},${y2}`,
    x: (x1 + x2) / 2,
    y: mid
  }
}
