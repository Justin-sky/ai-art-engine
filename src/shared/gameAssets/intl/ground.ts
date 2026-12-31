import type { Drop } from './progression'
import {
  validBranches,
  validateProfiles,
  type IntlCampaign,
  type IntlChoice,
  type IntlPath,
  type IntlSpawn,
  type IntlWave
} from './waves'

/** ItemDataManager.GetLandItemDropBundlesFromRemote. A rule is a chance per
 * destroyed unit. Its cap counts successful drops, not attempts or items. */
export interface LandDropRule {
  v: number
  mt: number
  p: number
}
export interface GroundPlace {
  id: number
  point: [number, number, number]
  path?: IntlPath
  /** Scale and yaw around +Y in radians. */
  pose?: [number, number, number, number]
}
export interface GroundTile {
  name: string
  role: 'init' | 'normal' | 'enter' | 'loop'
  size: number
  offset: number
  weight: number
  places: GroundPlace[]
  /** unitPlacesCont references another tile's Transform. The named tile
   * owns the actual world coordinates, even after it leaves the viewport. */
  sharedPlaces?: string
}
export interface IntlGround extends Pick<IntlCampaign, 'units' | 'stats'> {
  speed: number
  curves?: { accel: [number, number]; decel: [number, number] }
  scenes: Record<string, { y: number; tiles: GroundTile[] }>
  stages: Record<
    number,
    {
      scene: string
      boss: boolean
      reset: boolean
      /** Tile → weight group → place ID → first LandBatch factory ID. Empty
       * groups are selectable; the client trims missing groups only. */
      groups: Record<string, Record<number, Record<number, number>>>
    }
  >
  waves: Record<number, { forbid: number; weights: IntlChoice[]; local: LandDropRule[] }>
  batches: Record<
    number,
    {
      name: string
      element: number
      speed: number
      branches?: number[]
      orient?: boolean
      hull?: [number, number, number][]
    }
  >
  drops: Record<number, { min: number; drop: Drop }>
  /** Counts include waves reused between stages. No unlinked event table is
   * synthesized into the normal INTL campaign. */
  coverage: { waves: number; surprise: number; events: number; parkour: number; unmatched: number }
}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error('Invalid INTL ground · ' + message)
}
const number = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max
const id = (v: number) => Number.isInteger(v) && number(v, 1, 2147483647)
const key = (v: string) => id(Number(v)) && String(Number(v)) === v
const safe = (v: string) =>
  typeof v === 'string' && /^[a-zA-Z0-9_]{1,80}$/.test(v) && !Object.hasOwn(Object.prototype, v)
const array = (v: unknown, max: number) => Array.isArray(v) && v.length <= max
const record = (v: unknown, max: number) =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= max
function rules(d: IntlGround, list: LandDropRule[]) {
  check(array(list, 16), 'drop rules')
  for (const r of list)
    check(
      r &&
        id(r.v) &&
        d.drops[r.v] &&
        Number.isInteger(r.mt) &&
        number(r.mt, 0, 10000) &&
        number(r.p, 0, 1),
      'drop rule'
    )
}
export function validateGround(
  data: unknown,
  campaign?: IntlCampaign
): asserts data is IntlGround | undefined {
  if (data === undefined) return
  const d = data as IntlGround
  check(
    d &&
      number(d.speed, 0.1, 10) &&
      record(d.units, 128) &&
      record(d.stats, 50000) &&
      record(d.batches, 256) &&
      record(d.scenes, 64) &&
      record(d.stages, 300) &&
      record(d.waves, 12000) &&
      record(d.drops, 128),
    'shape'
  )
  validateProfiles(d)
  if (d.curves !== undefined)
    check(
      d.curves &&
        [d.curves.accel, d.curves.decel].every(
          (v, i) =>
            array(v, 2) &&
            v.length === 2 &&
            v.every((x) => (i ? number(x, -3, 0) : number(x, 0, 3)))
        ),
      'scroll curves'
    )
  const props = new Set<number>()
  for (const [k, b] of Object.entries(d.batches)) {
    check(
      key(k) &&
        b &&
        safe(b.name) &&
        d.units[b.name] &&
        validBranches(b.branches) &&
        (b.orient === undefined || typeof b.orient === 'boolean') &&
        (b.hull === undefined ||
          (array(b.hull, 4) &&
            b.hull.length === 4 &&
            b.hull.every(
              (v) => array(v, 3) && v.length === 3 && v.every((x) => number(x, -100, 100))
            ))) &&
        (b.speed === 0 || number(b.speed, 0.01, 20)) &&
        Number.isInteger(b.element) &&
        number(b.element, 0, 32),
      'batch ' + k
    )
    for (const part of d.units[b.name]!) props.add(part.id)
  }
  check(props.size <= 64, 'property limit')
  for (const [k, item] of Object.entries(d.drops)) {
    check(
      key(k) &&
        item &&
        array(item.drop, 6) &&
        item.drop.length === 6 &&
        item.drop[0] === Number(k) &&
        item.drop.every((v) => Number.isSafeInteger(v) && v >= 0) &&
        id(item.min) &&
        number(item.drop[3], item.min, 10000) &&
        number(item.drop[4], 0, 1000000),
      'drop ' + k
    )
  }
  let vertices = 0,
    places = 0,
    refs = 0
  for (const [name, scene] of Object.entries(d.scenes)) {
    check(
      safe(name) &&
        scene &&
        number(scene.y, -40, 0) &&
        array(scene.tiles, 24) &&
        scene.tiles.filter((t) => t.role === 'init').length === 1,
      'scene ' + name
    )
    const names = new Set<string>()
    for (const t of scene.tiles) {
      check(
        safe(t.name) &&
          !names.has(t.name) &&
          ['init', 'normal', 'enter', 'loop'].includes(t.role) &&
          number(t.size, 10, 200) &&
          number(t.offset, -10, 100) &&
          id(t.weight) &&
          array(t.places, 128) &&
          (places += t.places.length) <= 8192,
        'tile ' + t.name
      )
      names.add(t.name)
      if (t.sharedPlaces !== undefined) {
        const source = scene.tiles.find((s) => s?.name === t.sharedPlaces)
        check(
          safe(t.sharedPlaces) &&
            source &&
            source !== t &&
            source.role === 'init' &&
            !source.sharedPlaces &&
            array(source.places, 128) &&
            t.places.length === source.places.length &&
            t.places.every((p, i) => p?.id === source.places[i]?.id),
          'shared placements'
        )
      }
      const ids = new Set<number>()
      for (const p of t.places) {
        check(
          p &&
            id(p.id) &&
            !ids.has(p.id) &&
            array(p.point, 3) &&
            p.point.length === 3 &&
            p.point.every((v) => number(v, -200, 200)) &&
            p.point[1] < 8,
          'place ' + t.name
        )
        ids.add(p.id)
        if (p.pose !== undefined)
          check(
            array(p.pose, 4) &&
              p.pose.length === 4 &&
              p.pose.every((s, i) =>
                i === 3 ? number(s, -Math.PI, Math.PI) : number(s, 0.001, 100)
              ),
            'placement pose'
          )
        if (p.path !== undefined) {
          check(
            array(p.path, 4096) && p.path.length >= 2 && (vertices += p.path.length) <= 250000,
            'path'
          )
          let prev = -1
          for (const pt of p.path) {
            check(
              array(pt, 4) &&
                pt.length === 4 &&
                pt.every((v) => number(v, -200, 200)) &&
                pt[2] < 8 &&
                (prev < 0 ? pt[0] === 0 : pt[0] > prev),
              'vertex'
            )
            prev = pt[0]
          }
        }
      }
    }
  }
  for (const [k, s] of Object.entries(d.stages)) {
    check(
      key(k) &&
        s &&
        safe(s.scene) &&
        d.scenes[s.scene] &&
        typeof s.boss === 'boolean' &&
        typeof s.reset === 'boolean' &&
        record(s.groups, 24),
      'stage ' + k
    )
    for (const [tile, groups] of Object.entries(s.groups)) {
      const t = d.scenes[s.scene]!.tiles.find((v) => v.name === tile)
      check(t && safe(tile) && record(groups, 64), 'tile groups')
      const valid = new Set(t.places.map((p) => p.id))
      for (const [g, placements] of Object.entries(groups)) {
        check(key(g) && record(placements, 128), 'group')
        for (const [p, b] of Object.entries(placements))
          check(
            key(p) && valid.has(Number(p)) && id(b) && d.batches[b] && ++refs <= 150000,
            'placement'
          )
      }
    }
  }
  for (const [k, w] of Object.entries(d.waves)) {
    check(key(k) && w && number(w.forbid, -1, 600) && array(w.weights, 32), 'wave ' + k)
    for (const pair of w.weights)
      check(array(pair, 2) && pair.length === 2 && pair.every(id), 'weight')
    rules(d, w.local)
  }
  const c = d.coverage
  check(
    c &&
      c.events === 0 &&
      c.parkour === 0 &&
      id(c.waves) &&
      Number.isInteger(c.surprise) &&
      number(c.surprise, 0, c.waves) &&
      Number.isInteger(c.unmatched) &&
      number(c.unmatched, 0, 150000),
    'event coverage'
  )
  if (campaign) {
    let count = 0,
      surprise = 0
    const levels = new Set<number>()
    for (const s of campaign.stages) {
      check(d.stages[s.id], 'unlinked stage ' + s.id)
      for (const w of s.waves) {
        check(d.waves[w.id], 'unlinked wave ' + w.id)
        count++
        if (w.type === 3) surprise++
        levels.add(w.level)
      }
    }
    check(c.waves === count && c.surprise === surprise, 'campaign coverage')
    for (const level of levels)
      for (const prop of props)
        check(d.stats[level + '/' + prop], 'missing entity ' + level + '/' + prop)
  }
}

// Main.unity: camera at Y=8.85, pitch 65°, vertical FOV 45°. IsBattleUnitInScreen
// ignores X for land activation. The removal rectangle extends 20% below view.
function edge(y: number, viewport: number) {
  const angle = Math.atan((2 * viewport - 1) * Math.tan(Math.PI / 8)) + (25 * Math.PI) / 180
  return (8.85 - y) * Math.tan(angle)
}
interface Pending {
  group: number
  batch: number
  level: number
  place: GroundPlace
  start: number
  tileStart: number
  at: number
  order: number
}

type Batch = IntlGround['batches'][number]
// Rotate by the unscrolled path tangent. The scrolling velocity must not
// make a forward-moving ship face backwards. Pitch/roll are not animated.
function heading(b: Batch, place: GroundPlace, index: number) {
  if (b.speed && b.orient && place.path) {
    const path = place.path
    const a = path[Math.max(0, index - 1)]!,
      z = path[Math.min(path.length - 1, index + 1)]!
    if (z[1] !== a[1] || z[3] !== a[3]) return Math.atan2(z[1] - a[1], z[3] - a[3])
  }
  return place.pose?.[3] ?? 0
}

/** Entry requires any projected point to have reached y=1. Removal requires
 * every point to have passed y=-0.2. Include the origin in both tests. */
function screenEdge(b: Batch, place: GroundPlace, y: number, angle: number, enter: boolean) {
  const v = enter ? 1 : -0.2
  let limit = edge(y, v)
  if (!b.hull) return limit
  const [sx, sy, sz] = place.pose ?? [1, 1, 1]
  const c = Math.cos(angle),
    s = Math.sin(angle)
  for (const [x, h, z] of b.hull) {
    const at = edge(y + h * sy, v) - (z * sz * c - x * sx * s)
    limit = enter ? Math.max(limit, at) : Math.min(limit, at)
  }
  return limit
}

/** Bake the moving tile and the local Stop path into a common time parameter.
 * positionAt and partPositionAt then apply the same perspective as the air units. */
function launch(d: IntlGround, p: Pending, mileage: number, time: number): IntlSpawn {
  const b = d.batches[p.batch]!
  const path: IntlPath = []
  const append = (t: number, x: number, y: number, z: number) => {
    path.push([t, x, y, p.start + z - mileage - t * d.speed])
  }
  if (b.speed && p.place.path) {
    for (const [dist, x, y, z] of p.place.path) append(dist / b.speed, x, y, z)
  } else append(0, ...p.place.point)
  const headings = path.map((_, i) => heading(b, p.place, i))
  const exit = (i: number) => screenEdge(b, p.place, path[i]![2], headings[i]!, false)
  let last = path.at(-1)!
  const end = exit(path.length - 1)
  // Continue scrolling after a mobile unit reaches the end of its authored path.
  path.push([
    last[0] + Math.max(0.01, (last[3] - end) / d.speed),
    last[1],
    last[2],
    Math.min(last[3] - 0.01 * d.speed, end)
  ])
  headings.push(headings.at(-1)!)
  let travel = path.at(-1)![0]
  last = path[0]!
  for (let i = 1; i < path.length; i++) {
    const next = path[i]!,
      gap = next[3] - exit(i)
    if (gap <= 0) {
      const prior = last[3] - exit(i - 1)
      travel = last[0] + (next[0] - last[0]) * (prior > 0 ? prior / (prior - gap) : 0)
      break
    }
    last = next
  }
  return {
    at: time,
    group: p.group,
    batch: p.batch,
    name: b.name,
    element: b.element,
    attackElement: b.element,
    ...(b.branches ? { branches: b.branches } : {}),
    counted: false,
    travel,
    reentry: 0,
    motion: { walk: path, speed: 1, mode: 2, ...(headings.some(Boolean) ? { headings } : {}) },
    parts: d.units[b.name]!.map((part) => {
      const [hp, atk, def] = d.stats[p.level + '/' + part.id]!
      const [sx, sy, sz] = p.place.pose ?? [1, 1, 1]
      const value = {
        ...part,
        hp: Math.trunc(Math.fround(hp)),
        atk: Math.trunc(Math.fround(atk)),
        def
      }
      if (part.bounds && p.place.pose) {
        const [x, y, z, hw, hd] = part.bounds
        value.bounds = [x * sx, y * sy, z * sz, hw * sx, hd * sz]
      }
      return value
    })
  }
}

const f = Math.fround
/** BackgroundManager.Scroll estimates braking at 0.0167s, then actually moves
 * once per player frame, including the callback ticks between speed states. */
export function scrollMap(
  curves: NonNullable<IntlGround['curves']>,
  speed: number,
  dist: number,
  decelDuration: number,
  deltaTime: number,
  move: (distance: number) => void
) {
  check(
    number(deltaTime, 1 / 240, 1) &&
      number(dist, -100, 1000) &&
      number(decelDuration, 0.01, 3) &&
      number(speed, 0, 10),
    'transition'
  )
  const dt = f(deltaTime),
    duration = f(decelDuration),
    slow = f(0.8)
  function evaluate(time: number, accelerating: boolean) {
    const [m0, m1] = accelerating ? curves.accel : curves.decel
    const t = Math.min(1, time),
      u = 1 - t
    const s = t * t * (3 - 2 * t)
    return f((accelerating ? s : 1 - s) + f(m0) * t * u * u - f(m1) * t * t * u)
  }
  function decel(from: number, t: number) {
    if (t >= duration) return f(slow - f(0.001))
    return f(from - f(f(from - slow) * f(1 - evaluate(f(t / duration), false))))
  }
  let brake = 0
  const estimate = f(0.0167)
  for (let t = estimate; ; t = f(t + estimate)) {
    const v = decel(8, t)
    brake = f(brake + f(estimate * v))
    if (v <= slow) break
  }
  const target = f(dist - brake),
    initial = f(speed)
  let v = initial,
    total = 0,
    frames = 0
  function tick() {
    check(++frames <= 100000, 'terrain transition limit')
    const dx = f(v * dt)
    move(dx)
    total = f(total + dx)
  }
  for (let t = dt; total < target; t = f(t + dt)) {
    v = v >= 8 ? 8 : f(initial + f(f(8 - initial) * evaluate(f(t / 1.5), true)))
    tick()
  }
  tick()
  const peak = v
  for (let t = dt; v > slow; t = f(t + dt)) {
    v = decel(peak, t)
    tick()
  }
  tick()
  return { frames, distance: total }
}

export function createGround(
  d: IntlGround | undefined,
  stageId: number,
  rng: () => number,
  loot = rng
) {
  const stage = d?.stages[stageId]
  const scene = stage && d!.scenes[stage.scene]
  const live = new WeakSet<IntlSpawn>()
  const active: { tile: GroundTile; start: number; prepared: boolean }[] = []
  const waiting: Pending[] = []
  const offsets = new Map<string, number>()
  let mileage = scene ? -edge(scene.y, 0) : 0
  let sequence = 0,
    transitionFrames = 0
  let length = 0,
    elapsed = 0,
    boss = false,
    entered = false,
    enabled = false
  let drops: LandDropRule[] = []
  let wave: IntlWave, config: IntlGround['waves'][number]
  function select<T>(list: T[], weight: (v: T) => number) {
    if (!list.length) return
    const draw = list.length === 1 ? 0 : rng()
    check(number(draw, 0, 1) && draw < 1, 'random value')
    let roll = draw * list.reduce((n, t) => n + weight(t), 0)
    return list.find((t) => (roll -= weight(t)) < 0)
  }
  function prepare(tile: GroundTile, tileStart: number) {
    const groups = stage!.groups[tile.name]
    if (!groups || !tile.places.length) return false
    const choice = select(
      config.weights.filter(([, g]) => groups[g]),
      (c) => c[0]
    )
    if (!choice) return false
    const group = choice[1],
      slots = groups[group]!
    const host = tile.sharedPlaces ? scene!.tiles.find((t) => t.name === tile.sharedPlaces)! : tile
    const start = offsets.get(host.name)!
    check(Number.isFinite(start), 'tile offset')
    for (const place of host.places) {
      const batch = slots[place.id]
      if (!batch) continue
      const b = d!.batches[batch]!
      const origin = b.speed && place.path?.[0]
      const z = start + (origin ? origin[3] : place.point[2])
      const y = origin ? origin[2] : place.point[1]
      // LandUnitFactory creates only units above the top edge. A unit
      // already on screen at the beginning of a new batch is not respawned.
      if (z - edge(y, 1) > mileage) {
        const at = z - screenEdge(b, place, y, heading(b, place, 0), true)
        waiting.push({
          batch,
          place,
          start,
          tileStart,
          at,
          group,
          level: wave.level,
          order: sequence++
        })
      }
    }
    waiting.sort((a, b) => b.at - a.at || b.order - a.order)
    return true
  }
  function prepareTiles() {
    if (!enabled) return
    for (const a of active) {
      if (a.prepared) continue
      a.prepared = true
      // LandUnitFactory.UpdateUnitPlaces returns early at the first empty
      // tile. A later tile-change event can still prepare its successors.
      if (!prepare(a.tile, a.start)) return
    }
  }
  function scroll(distance: number) {
    mileage = f(mileage + distance)
    // CalcMapWorldBounds always casts onto Y=-10, even for Desert17 at -12.
    if (active.length && active[0]!.start + active[0]!.tile.size < mileage + edge(-10, 0)) {
      const removed = active.shift()!
      for (let i = waiting.length - 1; i >= 0; i--)
        if (waiting[i]!.tileStart === removed.start) waiting.splice(i, 1)
      prepareTiles()
    }
    const last = active.at(-1)
    if (
      last &&
      length - Math.abs(mileage) + (stage!.reset ? 1 : 0) >
        edge(scene!.y, 1) - edge(scene!.y, 0) + 6 + last.tile.offset
    )
      return
    const tiles = scene!.tiles
    let tile: GroundTile | undefined
    if (!length) tile = tiles.find((t) => t.role === 'init')
    if (boss && !entered) {
      entered = true
      tile = tiles.find((t) => t.role === 'enter')
    }
    if (!tile) {
      const loop = boss ? tiles.filter((t) => t.role === 'loop') : []
      const pool = loop.length
        ? loop
        : tiles.filter((t) => t.role === 'init' || t.role === 'normal')
      tile = select(pool, (t) => t.weight)
    }
    // BackgroundManager retries on the next frame if the chosen tile is in use.
    if (!tile || active.some((a) => a.tile === tile)) return
    offsets.set(tile.name, length)
    active.push({ tile, start: length, prepared: false })
    prepareTiles()
    length = f(length + tile.size)
  }
  function enter(w: IntlWave, remote?: LandDropRule[], playerZ = 1, dt = 1 / 30) {
    if (!d || !stage || !scene) {
      check(!remote, 'ground rules unavailable')
      return
    }
    wave = w
    config = d.waves[w.id]!
    check(config, 'wave ' + w.id)
    elapsed = 0
    if (remote !== undefined) rules(d, remote)
    drops = (remote ?? config.local).map((r) => ({ ...r }))
    enabled = false
    if (!length) scroll(0)
    if (w.type !== 0) {
      waiting.length = 0
      for (const a of active) a.prepared = false
      boss =
        w.type === 2 &&
        stage.boss &&
        scene.tiles.some((t) => t.role === 'loop' || t.role === 'enter')
      const firstBoss = active.find((a) => a.tile.role === 'loop' || a.tile.role === 'enter')
      const distance = boss ? (firstBoss?.start ?? length) - mileage - playerZ : 15
      function transition(dist: number, duration: number) {
        if (d!.curves)
          transitionFrames += scrollMap(d!.curves, d!.speed, dist, duration, dt, scroll).frames
        else scroll(Math.max(0, dist)) // Legacy model without Main.unity curves.
      }
      transition(distance, w.type === 3 ? 3 : 0.8)
      if (w.type === 3) {
        transition(18, 0.8)
        return
      }
    }
    enabled = true
    prepareTiles()
  }
  function tick(dt: number): IntlSpawn[] {
    if (!scene || !d || !wave || wave.type === 3) return []
    check(number(dt, 0, 1), 'time step')
    elapsed = f(elapsed + f(dt))
    scroll(f(f(dt) * f(d.speed)))
    const result: IntlSpawn[] = []
    while (waiting.length && waiting.at(-1)!.at <= mileage + 1e-8) {
      const spec = launch(d, waiting.pop()!, mileage, elapsed)
      live.add(spec)
      result.push(spec)
    }
    if (enabled && config.forbid > 0 && elapsed + 1e-8 >= config.forbid) {
      enabled = false
      waiting.length = 0
      for (const a of active) a.prepared = false
    }
    return result
  }
  function roll(): Drop[] {
    const result: Drop[] = []
    for (const r of drops) {
      if (!r.mt) continue
      const { drop, min } = d!.drops[r.v]!
      const count = drop[3] === min ? min : min + Math.floor(loot() * (drop[3] - min + 1))
      if (r.p >= 1 || (r.p > 0 && loot() <= r.p)) {
        r.mt--
        result.push([drop[0], drop[1], drop[2], count, drop[4], drop[5]])
      }
    }
    return result
  }
  return {
    enter,
    tick,
    roll,
    has: (spec: IntlSpawn) => live.has(spec),
    state: () => ({
      mileage,
      transitionFrames,
      queued: waiting.length,
      tiles: active.map((a) => a.tile.name)
    })
  }
}
