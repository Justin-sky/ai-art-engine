import type { WorldPoint, WorldWall } from './worldTypes'
import type { WorldRuntime } from './worldRuntime'

export const distance = (a: WorldPoint, b: WorldPoint) => Math.hypot(b.x - a.x, b.y - a.y)
export const along = (a: WorldPoint, b: WorldPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t
})

/** Earliest segment contact with a wall, including shots that cross it in one step. */
export function wallTime(a: WorldPoint, b: WorldPoint, wall: WorldWall, pad = 0) {
  let enter = 0,
    leave = 1
  for (const axis of ['x', 'y'] as const) {
    const v = b[axis] - a[axis]
    const min = wall[axis] - pad
    const max = wall[axis] + (axis === 'x' ? wall.width : wall.height) + pad
    if (!v) {
      if (a[axis] < min || a[axis] > max) return Infinity
    } else {
      const t0 = (min - a[axis]) / v,
        t1 = (max - a[axis]) / v
      enter = Math.max(enter, Math.min(t0, t1))
      leave = Math.min(leave, Math.max(t0, t1))
      if (enter > leave) return Infinity
    }
  }
  return enter
}

/** Sweep in relative coordinates so a moving unit can intercept a projectile mid-tick. */
export function contact(a: WorldPoint, b: WorldPoint, p: WorldPoint, q: WorldPoint, r: number) {
  const x = a.x - p.x,
    y = a.y - p.y,
    vx = b.x - a.x - q.x + p.x,
    vy = b.y - a.y - q.y + p.y
  const c = x * x + y * y - r * r
  if (c <= 0) return 0
  const speed = vx * vx + vy * vy,
    dot = x * vx + y * vy
  const disc = dot * dot - speed * c
  if (!speed || dot >= 0 || disc < 0) return Infinity
  const t = (-dot - Math.sqrt(disc)) / speed
  return t >= 0 && t <= 1 ? t : Infinity
}

export function clear(w: WorldRuntime, a: WorldPoint, b: WorldPoint, pad = 0) {
  w.charge(w.cfg.walls.length)
  return w.cfg.walls.every((wall) => wallTime(a, b, wall, pad) === Infinity)
}

/** Dijkstra over visible corners of the expanded obstacles. No diagonal wall clipping. */
export function route(
  w: WorldRuntime,
  start: WorldPoint,
  end: WorldPoint,
  radius: number
): WorldPoint[] {
  const pad = radius - 1e-6
  const { width, height, walls } = w.cfg
  const goal = {
    x: Math.min(width - radius, Math.max(radius, end.x)),
    y: Math.min(height - radius, Math.max(radius, end.y))
  }
  if (clear(w, start, goal, pad)) return [goal]
  const nodes: WorldPoint[] = [start, goal]
  for (const box of walls)
    for (const x of [box.x - radius, box.x + box.width + radius])
      for (const y of [box.y - radius, box.y + box.height + radius])
        if (x >= radius && y >= radius && x <= width - radius && y <= height - radius)
          nodes.push({ x, y })
  const cost = nodes.map((_, i) => (i === 0 ? 0 : Infinity)),
    parent = new Map<number, number>(),
    done = new Set<number>()
  while (true) {
    let here = -1
    for (let i = 0; i < nodes.length; i++)
      if (!done.has(i) && cost[i]! < (here === -1 ? Infinity : cost[here]!)) here = i
    if (here === -1) return []
    if (here === 1) break
    done.add(here)
    for (let i = 0; i < nodes.length; i++) {
      if (done.has(i)) continue
      const next = cost[here]! + distance(nodes[here]!, nodes[i]!)
      if (next < cost[i]! && clear(w, nodes[here]!, nodes[i]!, pad)) {
        cost[i] = next
        parent.set(i, here)
      }
    }
  }
  const path: WorldPoint[] = []
  for (let i = 1; i !== 0; i = parent.get(i)!) path.unshift(nodes[i]!)
  return path
}
