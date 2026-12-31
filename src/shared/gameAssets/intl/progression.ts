import { ensure } from '../simulation/numeric'

export interface Card {
  id: number
  kind: number
  main: boolean
  consumable?: boolean
  locked: boolean
  need: number[]
  unlock: number[]
  fighter: number[]
  equip: number[]
  level: number
  bonus: Record<string, number>
  rank: number
  power: number
  children: number[]
  suction?: number
  special: boolean
}
export type Drop = [
  id: number,
  weight: number,
  type: number,
  count: number,
  value: number,
  gear: number
]
export type Grant = [type: number, count: number]
export interface Progression {
  levels: [xp: number, hp: number, atk: number, def: number, pet: number][]
  stages: Record<
    number,
    {
      pool: number
      entry: number
      victory?: Grant[]
      cap: Record<number, number>
      first: Record<number, Grant[]>
    }
  >
  waveDrops: Record<number, [number[], number[]]>
  weights: Record<number, number>
  drops: Record<number, [number, Drop[]]>
  cards: Record<number, Card>
  groups: Record<number, [number, number][]>
  pools: Record<number, Record<number, number>>
  /** battle_skill_pool.envGroup, keyed by skill pool. Absent in older snapshots. */
  envGroups?: Record<number, number>
  inherent?: Record<number, [suction: number, shield: number]>
  bodies: Record<number, Hull>
}
export type Hull = [
  radius: number,
  half: number,
  center: number,
  width: number,
  length: number,
  offset: number
]
export function validateProgression(r: Progression) {
  const numeric = (x: number) => Number.isFinite(x) && x >= 0 && x <= 1e12
  const arr = (xs: number[]) => Array.isArray(xs) && xs.length <= 100 && xs.every(numeric)
  ensure(
    r.levels.length > 0 &&
      r.levels.length <= 100 &&
      r.levels.every((l) => arr(l) && l.length === 5),
    'Invalid levels'
  )
  for (const body of Object.values(r.bodies))
    ensure(arr(body.map(Math.abs)) && body.length === 6 && body[0] > 0, 'Invalid hull')
  for (const s of Object.values(r.stages)) {
    ensure(
      numeric(s.entry) && r.pools[s.pool] && Object.values(s.cap).every(numeric),
      'Invalid stage rules'
    )
    for (const g of [...Object.values(s.first), s.victory ?? []])
      ensure(Array.isArray(g) && g.every((a) => arr(a) && a.length === 2), 'Invalid rewards')
  }
  for (const [prob, defs] of Object.values(r.drops)) {
    ensure(
      numeric(prob) &&
        prob <= 1 &&
        Array.isArray(defs) &&
        defs.length > 0 &&
        defs.length <= 512 &&
        defs.every((d) => arr(d) && d.length === 6),
      'Invalid drop'
    )
  }
  for (const [a, b] of Object.values(r.waveDrops))
    ensure(arr(a) && arr(b) && [...a, ...b].every((i) => r.drops[i]), 'Invalid wave rewards')
  for (const group of Object.values(r.groups))
    ensure(
      Array.isArray(group) &&
        group.length <= 2048 &&
        group.every((pair) => arr(pair) && pair.length === 2 && r.cards[pair[0]]),
      'Invalid skill group'
    )
  if (r.envGroups !== undefined) {
    ensure(
      r.envGroups && typeof r.envGroups === 'object' && !Array.isArray(r.envGroups),
      'Invalid surprise groups'
    )
    for (const [pool, group] of Object.entries(r.envGroups))
      ensure(
        Object.hasOwn(r.pools, pool) &&
          Number.isSafeInteger(group) &&
          group > 0 &&
          Object.hasOwn(r.groups, group) &&
          r.groups[group]!.length > 0,
        'Invalid surprise group · ' + pool
      )
  }
  for (const pair of Object.values(r.inherent ?? {}))
    ensure(arr(pair) && pair.length === 2 && pair.every((n) => n <= 100), 'Invalid inherent stats')
  for (const c of Object.values(r.cards)) {
    ensure(
      arr([c.id, c.kind, c.rank, c.level, c.power, c.suction ?? 0]) &&
        (c.consumable === undefined || typeof c.consumable === 'boolean') &&
        [c.equip, c.fighter, c.need, c.unlock, c.children].every((l) => arr(l.map(Math.abs))) &&
        Object.keys(c.bonus).every(
          (k) =>
            ['atk', 'atkP', 'hpP', 'crit', 'critDmg', 'dmgRed'].includes(k) &&
            Number.isFinite(c.bonus[k])
        ),
      'Invalid skill'
    )
  }
  ensure(Object.values(r.weights).every(numeric), 'Invalid item weights')
}

type Random = () => number
function weighted<T>(items: T[], weight: (t: T) => number, rand: Random) {
  const total = items.reduce((s, v) => s + weight(v), 0)
  if (!total) return Math.floor(rand() * items.length)
  let n = rand() * total
  for (let i = 0; i < items.length; i++) if ((n -= weight(items[i]!)) < 0) return i
  return items.length - 1
}

// MathUtil.DistributeToInt rounds down, randomises ties, then gives the
// remaining units to the largest weights (not to the largest fractions).
export function distribute(total: number, weights: number[], rand: Random) {
  const sum = weights.reduce((a, b) => a + b, 0)
  if (!sum) return weights.map(() => 0)
  const result = weights.map((w) => Math.floor(Math.fround(Math.fround(total * w) / sum)))
  const left = total - result.reduce((a, b) => a + b, 0)
  if (left) {
    const order = weights.map((_, i) => i)
    for (let n = order.length; n > 1; n--) {
      const i = Math.floor(rand() * n)
      ;[order[n - 1], order[i]] = [order[i]!, order[n - 1]!]
    }
    order.sort((a, b) => weights[b]! - weights[a]!)
    for (let i = 0; i < left; i++) result[order[i]!]!++
  }
  return result
}

export type SkillPolicy = 'priority' | 'random' | 'off'
export function createProgression(
  r: Progression,
  stageId: number,
  picks: Record<string, string[]>,
  rand: Random,
  draw: Random
) {
  const stage = r.stages[stageId]!
  const used = new Set<number>(),
    main = new Set<number>(),
    sub = new Set<number>()
  const equip = Object.values(picks)
    .flat()
    .filter((id) => /^e\d+$/.test(id))
    .map((id) => Number(id.slice(1)))
  const pilot = Number(picks.fighter?.[0]?.slice(1))
  const matches = (ids: number[], own: number[]) =>
    !ids.length || ids.includes(-1) || ids.some((i) => own.includes(i))
  const eligible = Object.values(r.cards).filter(
    (c) => matches(c.equip, equip) && matches(c.fighter, [pilot])
  )
  const allowed = new Set(eligible.map((c) => c.id))
  const unlock = new Map<number, number>()
  for (const card of eligible)
    if (!card.main && !card.consumable) for (const slot of card.unlock) unlock.set(slot, card.kind)
  const spent: Record<number, number> = {}
  const inventory: Record<number, number> = {}
  const gear: Record<number, number> = {}
  let level = 1,
    xp = 0
  function grant(type: number, count: number, id = 0) {
    inventory[type] = (inventory[type] ?? 0) + count
    if (type === 7 && id) gear[id] = (gear[id] ?? 0) + count
    if (type === 36) {
      xp += count
      while (
        level < r.levels.length &&
        r.levels[level - 1]![0] > 0 &&
        xp >= r.levels[level - 1]![0]
      ) {
        xp -= r.levels[level - 1]![0]
        level++
      }
    }
  }
  function choose(policy: SkillPolicy, group = r.pools[stage.pool]?.[level], count = 3) {
    if (policy === 'off' || !group) return
    const options: { card: Card; weight: number }[] = []
    const seen = new Set<number>()
    for (const [id, weight] of r.groups[group] ?? []) {
      const c = r.cards[id]!
      if (!allowed.has(id) || used.has(id) || seen.has(c.kind)) continue
      const active = c.main ? main : sub
      if (!c.consumable && active.size >= 5 && !active.has(c.kind)) continue
      if (c.locked && !c.need.some((i) => sub.has(unlock.get(i) ?? -1))) continue
      seen.add(c.kind)
      options.push({ card: c, weight })
    }
    const offer: Card[] = []
    while (options.length && offer.length < count)
      offer.push(
        options.splice(
          weighted(options, (v) => v.weight, draw),
          1
        )[0]!.card
      )
    if (!offer.length) return
    const selected =
      policy === 'random'
        ? offer[Math.floor(draw() * offer.length)]!
        : offer.reduce((a, b) => (b.rank > a.rank ? b : a))
    if (!selected.consumable) {
      used.add(selected.id)
      ;(selected.main ? main : sub).add(selected.kind)
    }
    return { offer: offer.map((c) => c.id), selected }
  }
  function resolve(ids: number[], actual: number[]) {
    const available = [...ids]
    ensure(Array.isArray(actual) && actual.length <= ids.length, 'Unexpected drop IDs')
    return actual.map((id) => {
      const i = available.findIndex((g) => r.drops[g]![1].some((d) => d[0] === id))
      ensure(i >= 0, 'Unexpected drop ID ' + id)
      const g = available.splice(i, 1)[0]!
      const [prob, list] = r.drops[g]!
      ensure(prob >= 1 || (spent[g] ?? 0) < (stage.cap[g] ?? Infinity), 'Excess drop ID ' + id)
      spent[g] = (spent[g] ?? 0) + 1
      return list.find((d) => d[0] === id)!
    })
  }
  function roll(ids: number[]) {
    const result: Drop[] = []
    for (const id of ids) {
      const [prob, defs] = r.drops[id]!
      if (
        prob < 1 &&
        (prob <= 0 || rand() > prob || (spent[id] ?? 0) >= (stage.cap[id] ?? Infinity))
      )
        continue
      spent[id] = (spent[id] ?? 0) + 1
      result.push(defs[weighted(defs, (d) => d[1], rand)]!)
    }
    return result
  }
  return {
    stage,
    inventory,
    gear,
    grant,
    choose,
    roll,
    resolve,
    get level() {
      return level
    },
    get xp() {
      return xp
    },
    get stats() {
      return r.levels[level - 1]!
    }
  }
}
