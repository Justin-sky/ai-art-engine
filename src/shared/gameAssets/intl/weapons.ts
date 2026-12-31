// Data-only format. No Unity assets, script text or executable expressions are embedded.
import type { DronePlan } from './droneEffects'

type Stats = Record<string, number>
export type WeaponSlot =
  | 'main'
  | 'sub'
  | 'missile'
  | 'droneLeft'
  | 'droneRight'
  | 'ultimate'
  | 'transform'
  | 'armor'
  | 'fighter'
  | 'guard'
  | 'droneBase'
  | 'droneActive'
  | 'intelligence'

type Point = { x: number; z: number }
type Motion = {
  maxSpeed?: number
  angularSpeed?: number
  waveRange?: number
  waveSpeed?: number
  targeted?: boolean
}
type Blade = {
  unit: string
  count: number
  speed: number
  renew: number
  radius: number
  span: number
  center: Point
}
type PetLevel = { star: number; count: number; atk: number; interval: number; duration: number }
type EmitterContext = { presets: Map<string, IntlPreset>; effects: Map<string, Stats> }

export type IntlShot = {
  slot: WeaponSlot
  preset: string
  at: number
  transformed: boolean
  element: number
  speed: number
  acceleration: number
  angle: number
  homing: boolean
  homingTurn: number
  offset: number
  lifetime: number
  /** Max extra distinct contacts, excluding the first one. */
  pierce: number
  bounce: number
  /** Chance to create a secondary emitter, child-to-parent coefficient, first volley size and delay. */
  blast: number
  blastScale: number
  blastCount: number
  blastDelay: number
  blastOnEnd: boolean
  blastPierce: number
  blastQueue?: IntlQueue
  secondary?: { config: NonNullable<IntlQueue['child']>; context: EmitterContext }
  origin?: Point
  blade?: { spec: Blade; angle: number; owner: Point }
  bullet?: string
  wallBounceDuration: number
  ignoreCreatorHit: boolean
  dot: boolean
  tick: number
  critBonus: number
  byCards: boolean
  atk: number
  scale: number
  field: number
  elementBonus: number
  droneTypeUp?: number
  droneType?: number
  dronePlan?: DronePlan
  droneCrit?: number
  burnDmgInc?: number
  transCrit?: [number, number, number, number]
  equalTo?: number
  radius?: number
  ringRadius?: number
  motion?: Motion
}

export type IntlQueue = {
  count: number
  ways: number
  delay: number
  after: number
  speed: number
  acceleration: number
  angle: number
  spread: number
  offset: number
  spacing: number
  homingTurn: number
  homing: boolean
  chance: number
  life: number
  persistent: boolean
  jitter?: number[]
  bullet?: string
  motion?: Motion
  radius?: number
  /** Radius at the end of a linear, persistent drone expansion. */
  ringRadius?: number
  variants?: { bullet: string; child?: IntlQueue['child']; radius?: number }[]
  child?: {
    name: string
    unit: string
    events: number
    gated: boolean
    ignore: boolean
    passive: boolean
    limit?: number
    duration?: number
    follow?: number
    remove?: number
    ignoreTarget?: boolean
    inherent?: Stats
  }
}

export type IntlPreset = {
  name: string
  scale: number
  inherit: boolean
  realtime: boolean
  start: number
  loop: boolean
  queues: IntlQueue[]
}

export type IntlGear = {
  id: number
  element: number
  type: number
  atk: number
  presets: string[]
  attr: Stats
  limit: number
  duration: number
}
export type IntlFighter = {
  id: number
  rarity: number
  element: number
  skill: number
  required: number[]
  attr: Stats
  part: number
  preset: string
  cd: number
  duration: number
  pet?: {
    hornet: boolean
    levels: PetLevel[]
    anchors: Point[]
    follow?: { preset: string; speed: number; attr: Stats }
  }
  suit?: { ids: number[]; cd: number; duration: number; atk: number; preset: string; blade?: Blade }
}
export type IntlCard = {
  id: number
  gear: number[]
  parts: { index: number; preset: string; attr: Stats }[]
  secondary: { unit: string; attr: Stats }[]
  recover: number
  extra: number
}
export type IntlWeapons = {
  schema: 'intl-weapons@1'
  gear: IntlGear[]
  fighters: IntlFighter[]
  cards: IntlCard[]
  presets: IntlPreset[]
  /** Relative, allowlisted INTL configuration and resource fingerprints. */
  sources: { file: string; sha256: string }[]
  notes: string[]
}

function check(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error('Invalid INTL weapons · ' + label)
}
function num(v: number, max = 1e8, min = 0, integer = false) {
  return Number.isFinite(v) && v >= min && v <= max && (!integer || Number.isInteger(v))
}
function index(v: number) {
  return num(v, 99999999, 1, true)
}
function list(v: unknown, max: number) {
  return Array.isArray(v) && v.length <= max
}
function validAttr(v: Stats) {
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length <= 64 &&
    Object.entries(v).every(
      ([k, n]) =>
        /^[a-zA-Z][\w]{0,39}$/.test(k) && !Object.hasOwn(Object.prototype, k) && num(n, 1e6, -1e4)
    )
  )
}
function validName(v: string) {
  return typeof v === 'string' && /^[\w.+() -]{1,120}$/.test(v)
}
function validPoint(v: Point) {
  return v && num(v.x, 100, -100) && num(v.z, 100, -100)
}
export function validateIntlWeapons(value: unknown): asserts value is IntlWeapons {
  const data = value as IntlWeapons
  check(
    data?.schema === 'intl-weapons@1' &&
      list(data.gear, 256) &&
      list(data.fighters, 128) &&
      list(data.cards, 2000) &&
      list(data.presets, 1000) &&
      list(data.sources, 4000) &&
      list(data.notes, 64),
    'limits'
  )
  check(data.gear.length && data.fighters.length && data.presets.length, 'empty')
  check(
    data.notes.every((t) => typeof t === 'string' && t.length <= 1000) &&
      data.sources.every(
        (s) =>
          s &&
          typeof s.file === 'string' &&
          s.file.length <= 240 &&
          /^(?:Assets\/BundleAssets\/(?:DanmakuData|BattleUnits|IsolatedEmitters|BattleBullets)\/[\w.()+ -]+\.(?:prefab|asset)(?:\.meta)?|Res\/Config\/INTL\/\w+\.txt)$/.test(
            s.file
          ) &&
          typeof s.sha256 === 'string' &&
          /^[0-9a-f]{64}$/.test(s.sha256)
      ),
    'sources'
  )
  const known = new Set<string>()
  for (const p of data.presets) {
    check(
      p &&
        typeof p.name === 'string' &&
        /^[\w.+() -]{1,120}$/.test(p.name) &&
        !known.has(p.name) &&
        num(p.scale, 1e5, 1e-8) &&
        num(p.start, 3600) &&
        typeof p.loop === 'boolean' &&
        typeof p.inherit === 'boolean' &&
        typeof p.realtime === 'boolean' &&
        list(p.queues, 24) &&
        p.queues.length,
      'preset'
    )
    known.add(p.name)
    for (const q of p.queues) {
      check(
        q &&
          (q.count === -1 || num(q.count, 1e9, 1, true)) &&
          num(q.ways, 128, 1, true) &&
          num(q.delay, 1e13) &&
          num(q.after, 1e13) &&
          num(q.speed, 1e4, -1e4) &&
          num(q.acceleration, 1e4, -1e4) &&
          num(q.angle, 3600, -3600) &&
          num(q.spread, 360) &&
          num(q.life, 3600) &&
          num(q.offset, 100, -100) &&
          num(q.spacing, 100, -100) &&
          num(q.homingTurn, 36000) &&
          typeof q.homing === 'boolean' &&
          typeof q.persistent === 'boolean' &&
          num(q.chance, 1),
        'queue · ' + p.name
      )
      if (q.jitter !== undefined)
        check(
          list(q.jitter, 6) && q.jitter.length === 6 && q.jitter.every((v) => num(v, 1e4, -1e4)),
          'jitter'
        )
    }
    if (p.loop)
      check(
        p.queues.some((q) => q.after > 0),
        'loop'
      )
  }
  for (const p of data.presets)
    for (const q of p.queues) {
      check(q.bullet === undefined || validName(q.bullet), 'bullet')
      check(q.radius === undefined || num(q.radius, 100, 1e-6), 'radius')
      check(
        q.ringRadius === undefined ||
          (num(q.ringRadius, 100, 1e-6) && q.radius && !q.speed && !q.acceleration && q.life > 0),
        'drone ring'
      )
      if (q.motion !== undefined) {
        const m = q.motion
        check(
          m &&
            typeof m === 'object' &&
            !Array.isArray(m) &&
            (m.maxSpeed === undefined || num(m.maxSpeed, 1e4, -1e4)) &&
            (m.angularSpeed === undefined || num(m.angularSpeed, 36000, -36000)) &&
            (m.waveRange === undefined || num(m.waveRange, 3600, -3600)) &&
            (m.waveSpeed === undefined || num(m.waveSpeed, 36000)) &&
            (m.targeted === undefined || typeof m.targeted === 'boolean'),
          'motion'
        )
      }
      check(
        q.variants === undefined ||
          (list(q.variants, 128) &&
            q.variants.every(
              (v) =>
                v && validName(v.bullet) && (v.radius === undefined || num(v.radius, 100, 1e-6))
            )),
        'variants'
      )
      for (const c of [q.child, ...(q.variants ?? []).map((v) => v.child)])
        if (c !== undefined) {
          check(
            c &&
              known.has(c.name) &&
              typeof c.unit === 'string' &&
              /^[\w.+() -]{1,120}$/.test(c.unit) &&
              num(c.events, 63, 0, true) &&
              (c.limit === undefined || num(c.limit, 32767, 0, true)) &&
              (c.duration === undefined || num(c.duration, 600)) &&
              (c.follow === undefined || num(c.follow, 2, 0, true)) &&
              (c.remove === undefined || num(c.remove, 2, 0, true)) &&
              (c.ignoreTarget === undefined || typeof c.ignoreTarget === 'boolean') &&
              (c.inherent === undefined || validAttr(c.inherent)) &&
              typeof c.ignore === 'boolean' &&
              typeof c.passive === 'boolean' &&
              typeof c.gated === 'boolean',
            'child'
          )
        }
    }
  const ok = (name: string) => name === '' || known.has(name)
  for (const rows of [data.gear, data.fighters, data.cards]) {
    const ids = new Set<number>()
    for (const row of rows) {
      check(row && index(row.id) && !ids.has(row.id), 'id')
      ids.add(row.id)
    }
  }
  for (const g of data.gear) {
    check(
      num(g.element, 3, 0, true) &&
        num(g.type, 6, 1, true) &&
        num(g.atk) &&
        list(g.presets, 2) &&
        g.presets.every(ok) &&
        validAttr(g.attr) &&
        num(g.limit, 1e4) &&
        num(g.duration, 600),
      'equipment'
    )
    if (g.type !== 5) check(g.presets[0], 'missing emitter')
    if (g.type === 6)
      check(g.limit >= 100 && g.duration > 0 && [8, 9].includes(g.attr.ultimatePart!), 'ultimate')
  }
  for (const f of data.fighters) {
    check(
      num(f.rarity, 20, 0, true) &&
        num(f.element, 3, 0, true) &&
        index(f.skill) &&
        list(f.required, 24) &&
        f.required.every(index) &&
        validAttr(f.attr) &&
        num(f.part, 13, 0, true) &&
        ok(f.preset) &&
        num(f.cd, 7200) &&
        num(f.duration, 3600) &&
        (!f.attr.formCd || num(f.attr.formCd, 7200, 1)) &&
        (!f.attr.hpLosePerSec || num(f.attr.hpLosePerSec, 1, 1e-6)) &&
        (!f.attr.petSpawnInt || num(f.attr.petSpawnInt, 7200, 1)) &&
        (!f.attr.petCount || num(f.attr.petCount, 10, 1, true)),
      'fighter'
    )
    if (f.pet !== undefined) {
      const pet = f.pet
      check(
        pet &&
          (pet.follow === undefined
            ? f.part === 13 && f.preset
            : pet.follow &&
              !pet.hornet &&
              known.has(pet.follow.preset) &&
              num(pet.follow.speed, 1000, 0.001) &&
              validAttr(pet.follow.attr)) &&
          typeof pet.hornet === 'boolean' &&
          list(pet.anchors, 16) &&
          pet.anchors.every(validPoint) &&
          list(pet.levels, 21) &&
          pet.levels.length &&
          pet.levels.every(
            (l, i) =>
              l &&
              num(l.star, 20, 0, true) &&
              (!i ? pet.follow !== undefined || l.star === 0 : l.star > pet.levels[i - 1]!.star) &&
              num(l.count, Math.min(8, pet.anchors.length), pet.hornet ? 2 : 1, true) &&
              num(l.atk) &&
              num(l.interval, 7200, pet.hornet ? 0 : 1) &&
              num(l.duration, 600, pet.hornet ? 0 : 0.01)
          ),
        'pets'
      )
    }
    if (f.suit?.blade !== undefined) {
      const b = f.suit.blade
      check(
        b &&
          validName(b.unit) &&
          num(b.count, 32, 1, true) &&
          num(b.speed, 10000) &&
          num(b.renew, 600) &&
          num(b.radius, 100, 0.001) &&
          num(b.span, 100) &&
          validPoint(b.center),
        'blade'
      )
    }
    if (f.suit !== undefined)
      check(
        f.suit &&
          list(f.suit.ids, 4) &&
          f.suit.ids.length === 4 &&
          f.suit.ids.every((id, i) =>
            data.gear.some((g) => g.id === id && g.type === [1, 2, 3, 5][i])
          ) &&
          num(f.suit.cd, 7200, 1) &&
          num(f.suit.duration, 3600, 0.01) &&
          num(f.suit.atk, 100) &&
          ok(f.suit.preset),
        'suit'
      )
  }
  for (const c of data.cards) {
    check(
      list(c.gear, 64) &&
        c.gear.every(index) &&
        list(c.parts, 14) &&
        num(c.recover, 100) &&
        num(c.extra, 10, 0, true),
      'card'
    )
    for (const p of c.parts)
      check(p && num(p.index, 13, 0, true) && ok(p.preset) && validAttr(p.attr), 'card emitter')
    check(
      list(c.secondary, 14) &&
        c.secondary.every(
          (x) =>
            x &&
            typeof x.unit === 'string' &&
            /^[\w.+() -]{1,120}$/.test(x.unit) &&
            validAttr(x.attr)
        ),
      'card secondary'
    )
  }
}

const slots: WeaponSlot[] = [
  'main',
  'main',
  'sub',
  'missile',
  'main',
  'droneLeft',
  'droneRight',
  'armor',
  'ultimate',
  'ultimate',
  'fighter',
  'fighter',
  'transform',
  'fighter'
]
const clamp = (n: number, cap = 1) => Math.max(0, Math.min(cap, n))
const eps = 1e-8
function addStats(target: Stats, src: Stats) {
  for (const [k, v] of Object.entries(src)) {
    if (k === 'bulletPrefabIdxPrio' || k === 'bulletPrefabIdx') continue
    target[k] = k === 'types' ? v : (target[k] ?? 0) + v
  }
  if (src.bulletPrefabIdx && (src.bulletPrefabIdxPrio ?? 0) >= (target.bulletPrefabIdxPrio ?? 0)) {
    target.bulletPrefabIdx = src.bulletPrefabIdx
    target.bulletPrefabIdxPrio = src.bulletPrefabIdxPrio ?? 0
  }
}
type Output = {
  slot: WeaponSlot
  atk: number
  element: number
  elementBonus: number
  transformed: boolean
  field: number
  origin?: Point
  rotation?: number
  duration?: number
  scale?: number
  offset?: number
}
type FrameSequence = {
  channels: Stream[]
  startDelay: number
  cursor: number
  after: number
  elapsed: number
  offset: number
  loopDelay: number
  equal: number
  equalCount: number
  to: number
}
type Stream = {
  sequence: FrameSequence
  after: number
  pet?: Point & { angle?: number }
  created: number
  frame?: {
    timer: number
    offset: number
    interval: number
    multiplier: number
    equal: number
    to: number
    enabled: boolean
  }
  emitter?: { output: Output; attr: Stats }
  index: number
  preset: IntlPreset
  q: IntlQueue
  start: number
  next: number
  end: number
  period: number
  remaining: number
  ways: number
  original: number
}
type Tick = {
  at: number
  next: number
  end: number
  interval: number
  shot: IntlShot
  stream: Stream
}

function startStreams(
  streams: Stream[],
  presets: Map<string, IntlPreset>,
  index: number,
  name: string,
  start: number,
  end: number,
  a: Stats,
  emitter?: Stream['emitter']
) {
  const preset = presets.get(name)
  check(preset, 'unknown preset ' + name)
  const rate = Math.max(0.01, 1 + (a.emitterIntRate ?? 0))
  const delay = (q: IntlQueue) =>
    Math.max(0, (a.ovrdEmitterInt ?? q.after) + (a.emitterInt ?? 0)) / rate
  const loop = preset.loop
    ? Math.max(
        0.0166,
        preset.queues.reduce((sum, q) => sum + delay(q), 0)
      )
    : Infinity
  const sequence: FrameSequence = {
    channels: [],
    startDelay: Math.fround(preset.start),
    cursor: 0,
    after: 0,
    elapsed: 0,
    offset: 0,
    loopDelay: Math.fround(loop),
    equal: 1,
    equalCount: 0,
    to: -1
  }
  let t = start + preset.start
  for (const q of preset.queues) {
    const count =
      q.count === -1
        ? Infinity
        : Math.max(
            1,
            Math.floor((q.count + (a.bulletNum ?? 0)) * (1 + Math.max(0, a.bulletNumP ?? 0)))
          )
    const ways =
      q.ways === 1
        ? 1
        : Math.max(
            1,
            Math.min(
              128,
              Math.floor((q.ways + (a.bulletWayNum ?? 0)) * (1 + Math.max(0, a.bulletWayNumP ?? 0)))
            )
          )
    if (t < end) {
      streams.push({
        sequence,
        after: Math.fround(delay(q)),
        index,
        emitter,
        created: start,
        preset,
        q,
        start: t,
        next: t,
        end,
        period: loop,
        remaining: count,
        ways,
        original: count
      })
      sequence.channels.push(streams[streams.length - 1]!)
    }
    t += delay(q)
  }
  check(streams.length <= 256, 'active streams')
}

// EmittingSystem.UpdateShot and StandardEmitter.Update use distinct timers.
// A frame that exactly reaches zero still waits. Negative residuals accumulate
// into equalTo on the next volley rather than spawning duplicate objects.
function frameStreams(streams: Stream[], clock: number, to: number, dt: number) {
  check(num(dt, 1, 1e-7), 'frame delta')
  const f = Math.fround
  for (const stream of streams) {
    const sequence = stream.sequence
    if (sequence.to === to || stream.created + eps >= to) continue
    sequence.to = to
    // UpdateShot can start multiple different emitters on the same frame
    // when their afterDelay is zero. An already shooting queue never resets.
    if (sequence.startDelay > 0) sequence.startDelay = f(sequence.startDelay - f(dt))
    else
      for (let k = 0; k <= sequence.channels.length && sequence.cursor >= 0; k++) {
        if (sequence.elapsed < sequence.after) {
          sequence.elapsed = f(sequence.elapsed + f(dt))
          break
        }
        sequence.offset = f(sequence.offset + f(sequence.after - sequence.elapsed))
        sequence.elapsed = 0
        const s = sequence.channels[sequence.cursor]!
        if (!s.frame?.enabled && s.next !== Infinity) {
          if (
            !sequence.equalCount &&
            sequence.loopDelay > 0 &&
            -sequence.offset > sequence.loopDelay
          ) {
            sequence.equal += Math.trunc(f(-sequence.offset / sequence.loopDelay))
            sequence.offset = f(sequence.offset % sequence.loopDelay)
          }
          s.frame = {
            enabled: true,
            timer: 0,
            offset: 0,
            interval: 0,
            equal: 1,
            multiplier: sequence.equal,
            to
          }
          if (sequence.equal > 1 && ++sequence.equalCount >= sequence.channels.length) {
            sequence.equal = 1
            sequence.equalCount = 0
          }
        }
        sequence.after = s.after
        sequence.cursor++
        if (sequence.cursor === sequence.channels.length) sequence.cursor = s.preset.loop ? 0 : -1
        if (sequence.after > 0) {
          sequence.elapsed = f(dt)
          break
        }
      }
    for (const s of sequence.channels) {
      if (s.next === Infinity) continue
      s.next = to
      const m = s.frame
      if (!m?.enabled) continue
      m.to = to
      m.timer = f(m.timer - f(dt))
      if (m.timer >= 0) continue
      m.equal = m.multiplier
      if (m.interval > 0) {
        m.offset = f(m.offset + m.timer)
        if (-m.offset >= m.interval) {
          m.equal += m.multiplier * Math.trunc(f(-m.offset / m.interval))
          m.offset = f(m.offset % m.interval)
        }
      }
      s.next = Math.max(clock, s.created)
    }
  }
}

function fireVolley(
  s: Stream,
  fire: (shot: IntlShot) => void,
  rng: () => number,
  ctx: EmitterContext,
  a: Stats,
  output: Output,
  dots: Tick[]
) {
  const { slot, atk, element, elementBonus, transformed, field, origin, rotation, duration } =
    output
  function random(a: number, b: number) {
    return a === b ? a : a + (b - a) * rng()
  }
  const { q, preset } = s
  const t = s.next
  const count = Math.min(s.remaining, s.ways)
  const variant = q.variants?.[(a.bulletPrefabIdx ?? 0) - 1]
  const child = variant ? variant.child : q.child
  const sub = child && ctx.presets.get(child.name)
  const extra = child && ctx.effects.get(child.unit)
  const childQueue = sub?.queues[0]
  const hasBlast = child && (!child.passive || a.createIe || a.bulletBlastProb) && child.events & 38
  const scale = output.scale ?? preset.scale
  const dot = a.dot ? Math.max(0.03, a.dotCooldown ?? 0) : 0
  const lifetime = duration ?? (q.life > 0 ? q.life + (a.bulletLifeValue ?? 0) : 0)
  const skipped = q.chance < 1 && rng() > q.chance + (a.shotProb ?? 0)
  for (let w = 0; !skipped && w < count; w++) {
    const offset = (w % 2 === 0 ? -w / 2 : Math.ceil(w / 2)) - (s.ways % 2 === 0 ? 0.5 : 0)
    const j = q.jitter
    const shot: IntlShot = {
      slot,
      equalTo: s.frame ? Math.min((s.remaining - w) * s.frame.multiplier, s.frame.equal) : 1,
      bullet: variant?.bullet ?? q.bullet,
      motion: q.motion,
      radius: variant ? variant.radius : q.radius,
      ringRadius: variant ? undefined : q.ringRadius,
      origin,
      secondary: hasBlast && child ? { config: child, context: ctx } : undefined,
      preset: preset.name,
      at: t,
      transformed,
      element,
      elementBonus,
      speed:
        q.speed * (1 + Math.max(0, a.bulletSpeedP ?? 0)) +
        (a.bulletSpeed ?? 0) +
        (j ? random(j[0]!, j[1]!) : 0),
      acceleration: q.acceleration,
      angle: (rotation ?? 0) + q.angle + q.spread * offset + (j ? random(j[2]!, j[3]!) : 0),
      homing: q.homing || !!a.seekDis || !!q.motion?.targeted,
      lifetime,
      offset: (output.offset ?? 0) + q.offset - q.spacing * offset,
      homingTurn: q.homingTurn,
      pierce:
        a.bulletPierceProb && (a.bulletPierceProb >= 1 || rng() < a.bulletPierceProb)
          ? Math.floor(clamp(a.bulletPierceCount ?? 0, 100))
          : 0,
      bounce:
        a.refractProb && (a.refractProb >= 1 || rng() < a.refractProb)
          ? Math.floor(clamp(a.refractCount ?? 0, 100))
          : 0,
      blast: hasBlast ? (child!.gated ? clamp(a.bulletBlastProb ?? 0) : 1) : 0,
      blastScale: sub ? (sub.inherit ? 1 : sub.scale / scale) : 0,
      blastDelay: sub?.start ?? 0,
      blastCount: childQueue
        ? Math.floor(
            clamp(
              Math.min(
                childQueue.ways + (extra?.bulletWayNum ?? 0),
                childQueue.count < 0 ? Infinity : childQueue.count + (extra?.bulletNum ?? 0)
              ),
              128
            )
          )
        : 0,
      blastPierce: extra?.bulletPierceProb
        ? Math.floor(clamp(extra.bulletPierceCount ?? 0, 100))
        : 0,
      blastQueue: childQueue,
      wallBounceDuration: a.bulletBounce ? Math.max(0, a.bounceDur ?? 0) : 0,
      blastOnEnd: !!child && !!(child.events & 4),
      ignoreCreatorHit: !!child?.ignore,
      dot: dot > 0,
      tick: 0,
      critBonus: a.crit ?? 0,
      byCards: !!a.damageByCardCount,
      atk,
      scale,
      field
    }
    fire(shot)
    // DamageHandler tracks cooldown by bullet id. This enumerates possible contacts
    // while alive. Collision, contact duration and target selection remain external.
    const end = q.persistent ? s.end : Math.min(s.end, t + lifetime)
    if (dot && t + dot + eps < end) {
      check(dots.length < 1024, 'DOT capacity')
      dots.push({ at: t, next: t + dot, end, interval: dot, shot, stream: s })
    }
  }
  if (!skipped || s.ways === 1) s.remaining -= count
  if (q.persistent) s.next = Infinity
  else if (s.remaining > 0) {
    const j = q.jitter
    const jitter = j && s.ways === 1 ? random(j[4]!, j[5]!) : 0
    const delay = (a.ovrdFiringInt ?? q.delay + jitter) + (a.firingInt ?? 0)
    const ratio = Math.max(0.01, 1 + (a.firingIntRate ?? 0))
    if (s.frame) {
      const f = Math.fround
      const interval = delay > 0 ? f(1 / f(f(1 / f(delay)) * f(ratio))) : 0
      s.frame.timer = s.frame.interval = Math.max(f(0.033), interval)
      s.next = s.frame.to
    } else s.next = t + Math.max(0.033, delay / ratio)
  } else if (s.frame) {
    s.frame.enabled = false
    s.next = s.preset.loop ? s.frame.to : Infinity
    s.remaining = s.original
  } else {
    // A queue already firing ignores overlapping starts until its next loop.
    s.start = Number.isFinite(s.period)
      ? s.start + Math.max(1, Math.ceil((t - s.start - eps) / s.period)) * s.period
      : Infinity
    s.next = s.start
    s.remaining = s.original
  }
}

// The same emitter timing, prefab selection and DOT expansion drives player,
// support and isolated emitters. Each group owns a monotonic local clock.
function emitterGroup(context: EmitterContext, rng: () => number) {
  const streams: Stream[] = [],
    dots: Tick[] = []
  let clock = 0
  return {
    start(name: string, start: number, end: number, output: Output, attr: Stats) {
      check(num(start, 86400, clock) && end > start, 'emitter window')
      startStreams(streams, context.presets, -1, name, start, end, attr, { output, attr })
    },
    get active() {
      return streams.length > 0 || dots.length > 0
    },
    advance(to: number, fire: (shot: IntlShot) => void, options?: { dt?: number }) {
      check(num(to, 86400, clock), 'emitter clock')
      if (options?.dt !== undefined && to > clock) frameStreams(streams, clock, to, options.dt)
      let budget = 250000
      while (streams.length || dots.length) {
        let due = to,
          i = -1,
          j = -1
        for (let k = 0; k < streams.length; k++)
          if (streams[k]!.next < due) {
            i = k
            due = streams[k]!.next
          }
        for (let k = 0; k < dots.length; k++)
          if (dots[k]!.next < due) {
            j = k
            due = dots[k]!.next
          }
        if (due + eps >= to) break
        check(--budget > 0, 'emitter shot budget')
        if (j >= 0) {
          const d = dots[j]!
          d.shot = { ...d.shot, at: due, tick: d.shot.tick + 1 }
          fire(d.shot)
          d.next = d.at + (d.shot.tick + 1) * d.interval
          if (d.next + eps >= d.end) dots.splice(j, 1)
        } else {
          const s = streams[i]!,
            { attr, output } = s.emitter!
          if (s.next + eps < s.end) fireVolley(s, fire, rng, context, attr, output, dots)
          if (s.next + eps >= s.end) streams.splice(i, 1)
        }
      }
      clock = to
    }
  }
}
export function createAuxEmitter(data: Pick<IntlWeapons, 'presets'>, rng: () => number) {
  const group = emitterGroup(
    { presets: new Map(data.presets.map((p) => [p.name, p])), effects: new Map() },
    rng
  )
  return {
    begin(
      slot: WeaponSlot,
      preset: string,
      start: number,
      end: number,
      atk: number,
      element: number,
      attr: Stats = {},
      offset = 0
    ) {
      group.start(
        preset,
        start,
        end,
        { slot, atk, element, offset, elementBonus: 0, transformed: false, field: 0 },
        attr
      )
    },
    advance: group.advance
  }
}
export function createSecondaryEmitter(parent: IntlShot, start: number, rng: () => number) {
  const { config, context } = parent.secondary!
  const preset = context.presets.get(config.name)!
  const group = emitterGroup(context, rng)
  const { slot, atk, element, elementBonus, transformed, field } = parent
  const attr = { ...config.inherent }
  const extra = context.effects.get(config.unit)
  if (extra) addStats(attr, extra)
  const output = {
    slot,
    atk,
    element,
    elementBonus,
    transformed,
    field,
    scale: preset.inherit ? parent.scale : preset.scale
  }
  if (config.duration !== 0)
    group.start(config.name, start, start + (config.duration ?? 1), output, attr)
  return group
}

// Planar HornetPetController.Update. SmoothDamp uses the Unity cubic
// approximation to the damped spring and the controller's per-frame bounds.
function damp(
  p: Point & { vx: number; vz: number },
  x: number,
  z: number,
  time: number,
  dt: number,
  speed = Infinity
) {
  const w = 2 / Math.max(0.0001, time),
    k = w * dt
  const decay = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k)
  const limit = Math.min(1, (speed * time) / (Math.hypot(p.x - x, p.z - z) || 1))
  const dx = (p.x - x) * limit,
    dz = (p.z - z) * limit
  const tx = (p.vx + w * dx) * dt,
    tz = (p.vz + w * dz) * dt
  p.vx = (p.vx - w * tx) * decay
  p.vz = (p.vz - w * tz) * decay
  const x0 = p.x,
    z0 = p.z
  p.x = x0 - dx + (dx + tx) * decay
  p.z = z0 - dz + (dz + tz) * decay
  if ((x - x0) * (p.x - x) + (z - z0) * (p.z - z) > 0) {
    p.x = x
    p.z = z
    p.vx = p.vz = 0
  }
  return Math.hypot(p.x - x0, p.z - z0)
}

function hornetFormation(anchors: Point[], count: number, rng: () => number) {
  const pets = Array.from({ length: count }, (_, i) => ({
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    angle: 0,
    firing: false,
    home: anchors[
      i < Math.floor(count / 2) ? i : Math.floor(anchors.length / 2) + i - Math.floor(count / 2)
    ]!,
    offset: { x: 0, z: 0 }
  }))
  type Pet = (typeof pets)[number]
  let state: 'ready' | 'exit' | 'battle' | 'track' | 'idle' | 'back' | 'enter' = 'ready'
  let timer = 0,
    travel = 0,
    distance = 0
  const anchor = { x: 0, z: 0, angle: 0 }
  function turn(from: number, to: number, step: number) {
    const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from))
    return from + Math.max(-step, Math.min(step, delta))
  }
  return (owner: Point, target: Point | undefined, dt: number, onChange: (pet: Pet) => void) => {
    const step = ((500 * Math.PI) / 180) * dt
    function set(p: Pet, firing: boolean) {
      if (p.firing === firing) return
      p.firing = firing
      onChange(p)
    }
    function resetTravel() {
      travel = 0
      distance = pets.reduce(
        (d, p) => d + Math.hypot(p.x - owner.x - p.home.x, p.z - owner.z - p.home.z),
        0
      )
    }
    function track() {
      const pool = Array.from({ length: 8 }, (_, i) => ({
        x: (i % 4) * 0.2 + (i >= 4 ? 0.1 : 0) - 0.4,
        z: i >= 4 ? 0 : -0.3
      }))
      for (const p of pets) {
        p.offset = pool.splice(Math.min(pool.length - 1, Math.floor(rng() * pool.length)), 1)[0]!
        set(p, false)
      }
      state = 'track'
    }
    if (state === 'ready') {
      for (const p of pets) {
        p.x = owner.x
        p.z = owner.z
      }
      if (target) {
        resetTravel()
        state = 'exit'
      }
    } else if (state === 'track') {
      if (!target) {
        timer = 1
        state = 'idle'
        return
      }
      const x = target.x - anchor.x,
        z = target.z - anchor.z
      const length = Math.hypot(x, z)
      anchor.angle = turn(anchor.angle, Math.atan2(x, z), step)
      if (length > 1.5) {
        anchor.x = target.x - (1.5 * x) / length
        anchor.z = target.z - (1.5 * z) / length
      }
      const sin = Math.sin(anchor.angle),
        cos = Math.cos(anchor.angle)
      for (const p of pets) {
        p.angle = turn(p.angle, Math.atan2(target.x - p.x, target.z - p.z), step)
        travel += damp(
          p,
          anchor.x + p.offset.x * cos + p.offset.z * sin,
          anchor.z - p.offset.x * sin + p.offset.z * cos,
          dt * 45,
          dt,
          3
        )
        set(p, Math.hypot(p.x - anchor.x, p.z - anchor.z) < 1.8)
      }
    } else if (state === 'idle') {
      if (target) track()
      else if ((timer -= dt) <= 0) {
        for (const p of pets) set(p, false)
        resetTravel()
        state = 'back'
      }
    } else if (state === 'back' && target) track()
    else {
      const entering = state === 'enter',
        fast = state === 'exit' || entering
      pets.forEach((p, i) => {
        const x = owner.x + (entering ? 0 : p.home.x),
          z = owner.z + (entering ? 0 : p.home.z)
        if (state === 'battle') p.angle = turn(p.angle, 0, step)
        if (state === 'back') p.angle = turn(p.angle, Math.atan2(x - p.x, z - p.z), step)
        travel += damp(
          p,
          x,
          z,
          dt * (fast ? 3 : 30) + (i % Math.floor(count / 2)) * 0.05,
          dt,
          fast ? Infinity : 5
        )
      })
      if (entering) {
        if (pets.every((p) => Math.hypot(p.x - owner.x, p.z - owner.z) < 0.05)) {
          for (const p of pets) p.angle = 0
          state = 'ready'
        }
      } else if (state === 'battle') {
        if (target) track()
        else if ((timer -= dt) <= 0) state = 'enter'
      } else if (
        travel > distance - 0.1 ||
        pets.reduce((v, p) => v + Math.hypot(p.vx, p.vz), 0) < 0.8
      ) {
        state = 'battle'
        timer = 0.5
      }
    }
  }
}

// StandardEmitter.UpdateForMultiWay consumes bulletNum across all lanes.
// EmittingSystem.UpdateShot advances the queue independently of active emitters.
export function createFireControl(
  data: IntlWeapons,
  picks: Record<string, string[]>,
  initial: Stats,
  rng: () => number = () => 0.5
) {
  // Validate once on project import, not on every combat trial.
  const presets = new Map(data.presets.map((p) => [p.name, p]))
  const getId = (slot: string) => Number(picks[slot]?.[0]?.slice(1))
  const fighter = data.fighters.find((f) => f.id === getId('fighter'))
  check(fighter, 'missing fighter')
  const gear = new Map<number, IntlGear>()
  const names = new Map<number, string>()
  const effects = Array.from({ length: 14 }, () => Object.create(null) as Stats)
  const ids = new Set<number>()
  const sources: string[] = [
    'fighter_def #' + fighter.id + ' · fighter_extra_skill #' + fighter.skill
  ]
  const equip = (index: number, type: number) => {
    const slot = slots[index]!
    const id = getId(slot)
    if (!id && (index === 5 || index === 6 || index === 8)) return
    const g = data.gear.find((g) => g.id === id && g.type === type)
    check(g, slot + ' equipment #' + id)
    ids.add(g.id)
    gear.set(index, g)
    addStats(effects[index]!, g.attr)
    if (g.presets[0]) names.set(index, g.presets[0])
    if (index === 0) {
      gear.set(1, g)
      addStats(effects[1]!, g.attr)
      if (g.presets[1]) names.set(1, g.presets[1])
    }
    sources.push('equip_comp_def #' + id + ' · ' + (g.presets.join(' + ') || 'attrs2'))
  }
  equip(0, 1)
  equip(2, 2)
  equip(3, 3)
  equip(5, 4)
  equip(6, 4)
  equip(7, 5)
  equip(8, 6)
  const ultimate = gear.get(8)
  const uIndex = ultimate?.attr.ultimatePart ?? 8
  if (uIndex === 9 && ultimate) {
    gear.delete(8)
    gear.set(9, ultimate)
    effects[9] = effects[8]!
    names.delete(8)
    names.set(9, ultimate.presets[0]!)
  }
  const armor = effects[7]!
  const suit = fighter.suit?.ids.every((id) => ids.has(id)) ? fighter.suit : undefined
  const owner = { x: 0, z: 0 }
  const star = initial.fighterStar ?? 0
  check(num(star, 20, 0, true), 'fighter star')
  const pet = fighter.pet
  const level = pet?.levels.filter((l) => l.star <= star).at(-1)
  const hornets = pet?.hornet && level ? hornetFormation(pet.anchors, level.count, rng) : undefined
  const petPreset = pet?.follow?.preset ?? fighter.preset
  const followers =
    pet?.follow && level
      ? pet.anchors.slice(0, level.count).map((pos) => ({ ...pos, vx: 0, vz: 0 }))
      : undefined
  if (pet?.follow && level) addStats(effects[13]!, pet.follow.attr)
  if (level) sources.push('PetVirtual · ' + petPreset + ' × ' + level.count + ' · star ' + star)
  if (suit?.blade) sources.push('ChainBlade · ' + suit.blade.unit + ' × ' + suit.blade.count)
  const f = fighter.attr
  const valid = !fighter.required.length || fighter.required.some((id) => ids.has(id))
  if (valid) {
    if (fighter.part === 11 && fighter.preset) names.set(11, fighter.preset)
    addStats(effects[fighter.part]!, f)
    if (fighter.part === 0) addStats(effects[1]!, f)
  }
  const transform =
    suit ??
    (fighter.part === 12 && f.transformAtkP
      ? { cd: fighter.cd, duration: fighter.duration, atk: f.transformAtkP, preset: fighter.preset }
      : undefined)
  const transformCD = transform
    ? Math.max(1, suit ? (initial.transformCD ?? transform.cd) : transform.cd)
    : Infinity
  const transformDur = transform
    ? Math.min(
        transformCD,
        suit ? (initial.transformDuration ?? transform.duration) : transform.duration
      )
    : 0
  if (transform?.preset) sources.push('transform · ' + transform.preset)
  if (f.cardsTransform) effects[12]!.damageByCardCount = 1
  let panel = initial
  let clock = 0,
    power = 0,
    casts = 0,
    extraLimit = 0,
    recover = 0
  let ultimateStart = -Infinity,
    ultimateEnd = -Infinity
  let nextTransform = transformDur > 0 ? transformCD : Infinity
  let nextActive =
    valid && fighter.part === 10 && fighter.preset && fighter.cd > 0 ? fighter.cd : Infinity
  // SpawningPetController.Ready sets its timer to spawnInt, so the first pair is immediate.
  let nextPet =
    valid && (followers || (fighter.part === 13 && fighter.preset && f.petSpawnInt)) ? 0 : Infinity
  let nextPhantom = f.phantomAtkRatio ? fighter.cd : Infinity
  const streams: Stream[] = []
  const dots: Tick[] = []
  const learned = new Set<number>()
  const subEffects = new Map<string, Stats>()
  const context = { presets, effects: subEffects }
  let hpDrain = 0,
    berserker = 0
  const berserkAt = (t: number) =>
    !!f.formCd && f.formCd > 0 && Math.floor((t + eps) / f.formCd) % 2 === 1
  function tickHp(t: number, hp: number, max: number) {
    if (!f.formCd || !f.hpLosePerSec || !max) return hp
    const seconds = Math.floor(t + eps)
    // The Banshee's forced HP drain cannot kill it or be absorbed by a shield.
    if (berserkAt(t) && seconds > hpDrain && seconds % f.formCd !== 0 && hp > 1)
      hp = Math.max(1, hp - Math.floor(max / Math.ceil(1 / f.hpLosePerSec)))
    hpDrain = seconds
    berserker = berserkAt(t) ? (1 - hp / max) * 100 * (f.attBuffPerPct ?? 0) : 0
    return hp
  }
  function onKill(t: number, max: number) {
    return berserkAt(t) ? 0 : Math.floor(max * (f.hpSuckRatio ?? 0))
  }
  function isTransformed(t: number) {
    return transformDur > 0 && t + eps >= transformCD && (t + eps) % transformCD < transformDur
  }
  function isImmune(t: number) {
    return fighter!.rarity === 4 && isTransformed(t)
  }
  function isUltimate(t: number) {
    return t >= ultimateStart && t < ultimateEnd
  }
  function begin(index: number, name: string, start: number, end = Infinity, pet?: Stream['pet']) {
    const first = streams.length
    startStreams(streams, presets, index, name, start, end, effects[index]!)
    if (pet) for (let i = first; i < streams.length; i++) streams[i]!.pet = pet
  }
  function restart(index: number) {
    for (let i = streams.length - 1; i >= 0; i--)
      if (streams[i]!.index === index) streams.splice(i, 1)
    for (let i = dots.length - 1; i >= 0; i--)
      if (dots[i]!.shot.slot === slots[index]) dots.splice(i, 1)
    const name = names.get(index)
    if (name && index !== uIndex) begin(index, name, clock)
  }
  for (const index of names.keys()) restart(index)
  function learn(id: number) {
    const card = data.cards.find((c) => c.id === id)
    if (!card || learned.has(id) || (card.gear.length && !card.gear.some((g) => ids.has(g))))
      return false
    let changed = false
    for (const part of card.parts) {
      const index = part.index
      if (!gear.has(index)) continue
      if (Object.keys(part.attr).length) {
        addStats(effects[index]!, part.attr)
        changed = true
      }
      if (part.preset) names.set(index, part.preset)
      if (
        part.preset ||
        part.attr.firingIntRate ||
        part.attr.emitterIntRate ||
        part.attr.bulletNum ||
        part.attr.bulletWayNum
      ) {
        restart(index)
        changed = true
      }
    }
    if (ultimate && (card.extra || card.recover)) {
      recover += card.recover
      extraLimit += card.extra
      changed = true
    }
    for (const s of card.secondary) {
      if (!subEffects.has(s.unit)) subEffects.set(s.unit, Object.create(null))
      addStats(subEffects.get(s.unit)!, s.attr)
      changed = true
    }
    learned.add(id)
    return changed
  }
  const droneCount = Number(gear.has(5)) + Number(gear.has(6))
  function attack(index: number, transformed: boolean) {
    const l = panel
    const attr = effects[index]!
    if (index === 7)
      return Math.floor((l.combinedHp ?? 0) * (armor.shockAtkRate ?? armor.elecApsRate ?? 0))
    const main = l.gearAtk ?? (l.equipAtk ?? 0) + (l.upgradeAtk ?? 0)
    const g = gear.get(index)
    const drone = l.gearDroneAtk ?? (l.droneAtk ?? 0) - (l.accountDroneAtk ?? 0)
    const part =
      index < 2
        ? main
        : index === 2
          ? l.subAtk
          : index === 3
            ? l.missileAtk
            : index === 5 || index === 6
              ? drone
                ? drone / droneCount
                : undefined
              : index === 8 || index === 9
                ? l.ultimateAtk
                : index === 13
                  ? (level?.atk ?? 0)
                  : 0
    const base = (l.baseAtk ?? (l.fighterAtk ?? 0) + main) - main + (part ?? g?.atk ?? 0)
    const gearP =
      index < 2
        ? (l.equipAtkP ?? 0)
        : index === 2
          ? (l.subAtkP ?? 0)
          : index === 3
            ? (l.missileAtkP ?? 0)
            : 0
    // Preserve user-edited global formula output. Replace only the gear component.
    const common =
      (l.combinedAtk ?? l.baseAtk ?? (l.fighterAtk ?? 0) + main) -
      main * (1 + (l.atkP ?? 0) + (l.equipAtkP ?? 0) + (l.suitAtkP ?? 0))
    const trans = transformed ? (suit ? (l.transformAtkP ?? suit.atk) : (transform?.atk ?? 0)) : 0
    return Math.max(
      0,
      common -
        (index > 3 ? (l.accountDroneAtk ?? 0) : 0) +
        (part ?? g?.atk ?? 0) * (1 + (l.atkP ?? 0) + (l.suitAtkP ?? 0) + gearP) +
        base * ((attr.atkP ?? 0) + trans + berserker)
    )
  }
  function fireStream(s: Stream, fire: (shot: IntlShot) => void) {
    const { index } = s
    const transformed = isTransformed(s.next)
    const t = s.next
    const field =
      f.fieldCd && f.fieldDur && t + eps >= f.fieldCd && (t + eps) % f.fieldCd < f.fieldDur
        ? (f.fieldRatio ?? 0)
        : 0
    const element = gear.get(index)?.element ?? fighter!.element
    const boxes =
      f.boxCd && f.boxCd > 0 && (t + eps) % f.boxCd < (f.boxDuration ?? 0)
        ? Math.min(
            Math.floor((t + eps) / f.boxCd),
            (f.boxDuration ?? 0) > f.boxCd ? (f.boxMax ?? 1) : 1
          )
        : 0

    const send = (shot: IntlShot) => {
      fire(shot)
      if (
        t >= fighter!.cd &&
        f.phantomAtkRatio &&
        t < nextPhantom - fighter!.cd + fighter!.duration &&
        index <= 3
      )
        fire({ ...shot, slot: 'fighter', atk: shot.atk * f.phantomAtkRatio })
    }
    fireVolley(
      s,
      send,
      rng,
      context,
      effects[index]!,
      {
        slot: slots[index]!,
        atk: attack(index, transformed),
        element,
        transformed,
        field,
        origin: s.pet ? { x: s.pet.x, z: s.pet.z } : undefined,
        rotation: s.pet?.angle === undefined ? 0 : (-s.pet.angle * 180) / Math.PI,
        elementBonus: boxes * ((element === 1 ? f.boxPhysic : f.boxEnergy) ?? 0),
        duration: index === uIndex ? ultimate?.duration : undefined
      },
      dots
    )
  }
  function advance(
    to: number,
    fire: (shot: IntlShot) => void,
    options?: { dt?: number; x?: number; z?: number; target?: Point }
  ) {
    check(num(to, 86400, clock), 'clock')
    if (to === clock) return
    owner.x = options?.x ?? 0
    owner.z = options?.z ?? 0
    if (followers && pet?.follow)
      for (const [i, p] of followers.entries()) {
        const offset = pet.anchors[i]!
        const x = owner.x + offset.x,
          z = owner.z + offset.z
        if (clock === 0) {
          p.x = x
          p.z = z
        }
        damp(p, x, z, 0.1, to - clock, pet.follow.speed)
      }
    if (valid && hornets)
      hornets(owner, options?.target, to - clock, (p) => {
        if (p.firing) begin(13, fighter!.preset, clock, Infinity, p)
        else
          for (let j = streams.length - 1; j >= 0; j--)
            if (streams[j]!.pet === p) streams.splice(j, 1)
      })
    if (options?.dt !== undefined) frameStreams(streams, clock, to, options.dt)
    const startFrame = (index: number, name: string, start: number, end: number, p?: Point) => {
      const first = streams.length
      begin(index, name, start, end, p)
      if (options?.dt !== undefined && streams[first])
        frameStreams([streams[first]!], start, to, options.dt)
    }
    let budget = 250000
    for (;;) {
      let due = Math.min(nextTransform, nextPet, nextPhantom, nextActive)
      if (ultimate && power >= ultimate.limit) due = Math.min(due, Math.max(clock, ultimateEnd))
      let i = -1,
        j = -1
      for (let k = 0; k < streams.length; k++) {
        const s = streams[k]!
        if (s.next < due) {
          due = s.next
          i = k
        }
      }
      for (let k = 0; k < dots.length; k++) {
        if (dots[k]!.next < due) {
          due = dots[k]!.next
          j = k
        }
      }
      if (due + eps >= to) break
      check(--budget > 0, 'shot budget')
      clock = due
      if (j !== -1) {
        const d = dots[j]!
        const tick = d.shot.tick + 1
        d.shot = { ...d.shot, at: due, tick }
        if (d.stream.preset.realtime) {
          d.shot.transformed = isTransformed(due)
          d.shot.atk = attack(d.stream.index, d.shot.transformed)
        }
        fire(d.shot)
        d.next = d.at + (tick + 1) * d.interval
        if (d.next + eps >= d.end) dots.splice(j, 1)
      } else if (i !== -1) {
        const s = streams[i]!
        if (due + eps < s.end) fireStream(s, fire)
        if (s.next + eps >= s.end) streams.splice(i, 1)
      } else if (due === nextTransform) {
        if (transform?.preset) startFrame(12, transform.preset, due, due + transformDur)
        const blade = suit?.blade
        if (blade)
          for (let k = 0; k < blade.count; k++) {
            // ChainBlade.GenerateBullet bypasses EmittingSystem.Shot. The null
            // preset defaults to a 1x multiplier in GetPresetDmAtkAddn.
            fire({
              slot: 'transform',
              preset: blade.unit,
              at: due,
              transformed: true,
              blade: { spec: blade, angle: (360 * k) / blade.count, owner },
              element: fighter!.element,
              elementBonus: 0,
              atk: attack(12, true),
              scale: 1,
              field: 0,
              byCards: !!f.damageByCardCount,
              critBonus: 0,
              dot: false,
              tick: 0,
              speed: 0,
              acceleration: 0,
              angle: 0,
              offset: 0,
              lifetime: transformDur,
              homing: false,
              homingTurn: 0,
              pierce: 0,
              bounce: 0,
              wallBounceDuration: 0,
              blast: 0,
              blastScale: 0,
              blastCount: 0,
              blastDelay: 0,
              blastPierce: 0,
              blastOnEnd: false,
              ignoreCreatorHit: false
            })
          }
        nextTransform += transformCD
      } else if (due === nextPet) {
        for (let k = 0; k < Math.min(10, level?.count ?? f.petCount ?? 1); k++) {
          const pos = pet?.anchors[k]
          startFrame(
            13,
            petPreset,
            due,
            due + (level?.duration ?? fighter!.duration),
            followers?.[k] ?? (pos ? { x: owner.x + pos.x, z: owner.z + pos.z } : undefined)
          )
        }
        nextPet += Math.max(1, level?.interval ?? f.petSpawnInt!)
      } else if (due === nextActive) {
        startFrame(10, fighter!.preset, due, due + (fighter!.duration || fighter!.cd))
        nextActive += Math.max(0.25, fighter!.cd)
      } else if (due === nextPhantom) nextPhantom += Math.max(0.25, fighter!.cd)
      else if (ultimate) {
        ultimateStart = due
        ultimateEnd = due + ultimate.duration
        power -= ultimate.limit
        casts++
        startFrame(uIndex, names.get(uIndex)!, due, ultimateEnd)
      }
    }
    clock = to
  }
  let shieldCycle = 0,
    shield = 0
  const satellites = Array.from(
    { length: Math.floor(clamp(armor.satBulletCount ?? 0, 32)) },
    () => 0
  )
  function defend(at: number, damage: number, satelliteContact = false, forced = false) {
    if (forced || damage <= 0) return damage
    if (isImmune(at)) return 0
    if (armor.esCd && armor.esCd > 0) {
      const cycle = Math.floor(at / armor.esCd)
      const hp = panel.combinedHp ?? 0
      if (cycle > shieldCycle) {
        shieldCycle = cycle
        shield = Math.floor(hp * Math.min(armor.esHpMaxRate ?? 0, armor.esHpGotRate ?? 0))
      }
      if (shield > 0 && at - cycle * armor.esCd < (armor.esDur ?? 0)) {
        shield = Math.max(0, shield - damage)
        return 0 // CollisionHandler skips owner hits while the separate shield entity is alive.
      }
    }
    if (satelliteContact) {
      const i = satellites.findIndex((ready) => ready <= at)
      if (i >= 0) {
        satellites[i] = at + Math.max(0, armor.satBulletRenewCd ?? 0)
        return 0
      }
    }
    return damage
  }
  return {
    advance,
    // DamageCalculator.SetBulletProperties uses Main, Assist and Missile.
    // The second main emitter (index 1) does not contribute a fourth value.
    critSource(): [number, number] {
      const f32 = Math.fround
      function average(name: string, base: number) {
        let sum = 0
        for (const i of [0, 2, 3]) sum = f32(sum + f32(f32(base) + f32(effects[i]![name] ?? 0)))
        return f32(sum / 3)
      }
      return [average('crit', panel.crit ?? 0), average('critDamage', panel.critDmg ?? 2)]
    },
    supportAtk(weights: number[]) {
      check(weights.length === 4 && weights.every((v) => num(v, 1e6)), 'drone weights')
      const f32 = Math.fround
      const transformed = isTransformed(clock)
      let total = 0
      for (const [i, part] of [11, 0, 2, 3].entries())
        total = f32(total + f32(f32(attack(part, transformed)) * f32(weights[i]!)))
      return total
    },
    learn,
    defend,
    isImmune,
    isTransformed,
    isUltimate,
    sources,
    tickHp,
    onKill,
    get energy() {
      return power
    },
    get casts() {
      return casts
    },
    get dodgeBonus() {
      return armor.forceDodgeProb ?? 0
    },
    get recoveryBonus() {
      return armor.itemRecoveryAdd ?? 0
    },
    get hpBonus() {
      return valid ? (f.hpMAXP ?? 0) : 0
    },
    slowFactor(at: number) {
      const dur = armor.slowZoneDur ?? 0
      return dur > 0 && at % (dur + Math.max(0, armor.slowZoneCd ?? 0)) < dur
        ? (armor.slowZoneFactor ?? 1)
        : 1
    },
    charge(points: number, percent = false) {
      check(num(points, 1e7), 'charge')
      if (ultimate)
        power = Math.min(
          ultimate.limit * (1 + extraLimit),
          power + (percent ? points : Math.ceil(points * 10 * (1 + recover) - eps) / 10)
        )
    },
    update(values: Stats) {
      panel = values
    }
  }
}

/** DamageCalculator.CalculateDamage: per-preset coefficient multiplies combined attack
 * before flat defense. Shared panel ratios come from the selected stage and build. */
export function weaponDamage(shot: IntlShot, v: Stats, critical: boolean, indirectRatio = 1) {
  const f = Math.fround
  const dm = f(f(shot.scale) * f(shot.slot === 'main' ? (v.dmAtkAddn ?? 1) : 1))
  const flat = f(f(f(shot.atk) * dm) + f(v.branchAtk ?? 0))
  const atk = f(f(flat * f(1 + f(v.branchAtkP ?? 0))) * f(1 + f(v.wayAtkP ?? 0)))
  const gap =
    shot.element === 1
      ? (v.physicAtk ?? 0) + shot.elementBonus - (v.enemyPhysicDef ?? 0)
      : shot.element === 2
        ? (v.energyAtk ?? 0) + shot.elementBonus - (v.enemyEnergyDef ?? 0)
        : 0
  const ratio = f(gap >= 0 ? 1 + f(gap * f(0.001)) : 1000 / f(1000 - gap))
  const base = Math.max(1, f(f(atk - f(v.enemyDef ?? 0)) * ratio))
  const n = Math.floor(v.cardCount ?? 0)
  const cards =
    v.droneSlot || v.guardSlot || v.intellTag
      ? Math.min(360, f(f(1 + f(f(n * n * n) / 250)) + f((n * n) / 4)))
      : shot.byCards || v.damageByCards
        ? Math.min(60, f(f(1 + f(f(n * n * n) / 1250)) + f((n * n) / 25)))
        : 1
  const stack = v.stackDmgInc ?? 0
  // The shared frame already includes the selected main gun coefficient.
  // Remove its stack correction before inserting this emitter's coefficient.
  const bonus = f(
    (v.dmgIncRatio ?? 1) +
      (stack
        ? stack *
          (1 / dm - 1 / (v.effectiveDmAtkAddn ?? v.dmAtkAddn ?? 1)) *
          (1 + (v.typeDmgInc ?? 0)) *
          (1 + (v.statusDmgInc ?? 0))
        : 0)
  )
  const byLifetime = f(
    f(v.lifeMultiplier ?? 1) * f(1 + Math.max(0, f(shot.field + (v.fieldBonus ?? 0))))
  )
  const dynamic = f(f(f(byLifetime * cards) * f(v.powerDmgRatio ?? 1)) * f(1 - f(v.consumed ?? 0)))
  let d = critical ? f(base * f(v.critMultiplier ?? 1)) : base
  d = f(d * bonus)
  d = f(d * f(v.dmgRedRatio ?? 1))
  d = f(d * dynamic)
  d = f(d * f(v.droneTypeRatio ?? 1))
  // DamageCalculator.IndirectDamage keeps the hit snapshot in float until
  // the burn coefficient is applied. Truncating before it loses whole points.
  return Math.floor(f(f(d * f(v.finalRatio ?? 1)) * f(indirectRatio)))
}
