import { clamp, type WorldRuntime } from './worldRuntime'
import { along, clear, contact, distance, route, wallTime } from './worldSpace'
import type { WorldPoint, WorldSkill, WorldState, WorldUnit, WorldShot } from './worldTypes'

interface Fighter {
  a: WorldState
  stats: WorldUnit
  skills: WorldSkill[]
  buffs: Map<string, { skill: WorldSkill; owner: Fighter; stacks: number; until: number }>
  ready: Map<string, number>
  previous: WorldPoint
}
interface Missile extends WorldShot {
  owner: Fighter
  source: string
  target: Fighter
  velocity: WorldPoint
  left: number
  amount: number
  accuracy: number
}
interface Trigger {
  actor: Fighter
  kind: WorldSkill['trigger']
  source?: Fighter
}
type Stat = 'speed' | 'damage' | 'armor' | 'accuracy' | 'stun'

/** Movement in stable initiative order, then swept contacts, then basic attacks. */
export function runBattle(w: WorldRuntime) {
  const { cfg, params } = w
  const player = cfg.units[0]!.team
  const catalog = new Map(cfg.skills.map((s) => [s.id, s]))
  const fighters: Fighter[] = cfg.units.map((u, i) => {
    const a = w.actors[i]!,
      stats = { ...u }
    const seat = u.team === player ? params : w.opponent
    for (const key of ['damage', 'speed', 'armor', 'accuracy', 'range'] as const)
      stats[key] = seat[key] ?? u[key]
    a.hp = a.maxHp = seat.health ?? u.hp
    return {
      a,
      stats,
      skills: u.skills.map((id) => catalog.get(id)!),
      ready: new Map(),
      buffs: new Map(),
      previous: { x: a.x, y: a.y }
    }
  })
  const shots: Missile[] = []
  const reactions: Trigger[] = []
  let serial = 0
  const metric = { score: 0, damage: 0, healing: 0, kills: 0, accuracy: 0, survivors: 0 }
  let attempts = 0,
    hits = 0
  const friendly = (f: Fighter) => f.stats.team === player
  function stat(f: Fighter, name: Stat) {
    let value = name === 'stun' ? 0 : f.stats[name]
    w.charge(f.buffs.size)
    for (const { skill, stacks } of f.buffs.values()) {
      if (skill.buff!.stat === name) value += name === 'stun' ? 1 : skill.amount * stacks
    }
    return Math.max(0, value)
  }
  function enemy(f: Fighter) {
    w.charge(fighters.length)
    const options = fighters.filter((t) => t.a.hp > 0 && t.stats.team !== f.stats.team)
    if (f.stats.ai === 'random') return options[Math.floor(w.random() * options.length)]
    const value = (t: Fighter) =>
      f.stats.ai === 'weakest'
        ? t.a.hp
        : f.stats.ai === 'strongest'
          ? -stat(t, 'damage')
          : distance(f.a, t.a)
    let best: Fighter | undefined
    let cost = Infinity
    for (const target of options) {
      const current = value(target)
      if (current < cost) {
        best = target
        cost = current
      }
    }
    return best
  }
  const within = (f: Fighter, t: Fighter, range: number) =>
    distance(f.a, t.a) <= range + f.stats.radius + t.stats.radius + 1e-6 && clear(w, f.a, t.a)
  function heal(f: Fighter, t: Fighter, source: string, value: number) {
    if (!t.a.hp) return
    const amount = Math.min(value, t.a.maxHp - t.a.hp)
    if (!amount) return
    t.a.hp += amount
    if (friendly(f)) metric.healing += amount
    w.event('heal', f.a, { target: t.a.id, source, amount })
  }
  function harm(
    f: Fighter,
    t: Fighter,
    source: string,
    value: number,
    accuracy: number,
    periodic = false
  ) {
    if (!t.a.hp) return
    const detail = { target: t.a.id, source, x: t.a.x, y: t.a.y }
    if (!periodic && w.random() * 100 >= accuracy) {
      w.event('miss', f.a, detail)
      return
    }
    if (!periodic && friendly(f)) hits++
    const amount = Math.min(t.a.hp, periodic ? value : Math.max(0, value - stat(t, 'armor')))
    t.a.hp -= amount
    if (f.stats.team !== t.stats.team) {
      f.a.score += amount
      if (friendly(f)) metric.damage += amount
    }
    w.event('hit', f.a, { ...detail, amount })
    if (!periodic) reactions.push({ actor: f, kind: 'hit', source: t })
    if (!t.a.hp) {
      if (friendly(f) && !friendly(t)) metric.kills++
      w.event('death', f.a, detail)
      reactions.push({ actor: f, kind: 'kill', source: t }, { actor: t, kind: 'death', source: f })
    } else if (amount) reactions.push({ actor: t, kind: 'hurt', source: f })
  }
  function strike(
    f: Fighter,
    t: Fighter,
    source: string,
    amount: number,
    v: number,
    range: number
  ) {
    if (friendly(f)) attempts++
    const d = distance(f.a, t.a)
    const accuracy = clamp(stat(f, 'accuracy'))
    if (!v || d < 1e-6) {
      harm(f, t, source, amount, accuracy)
      return
    }
    if (shots.length >= 256) throw new Error('World projectile limit exceeded')
    const id = 'shot' + ++serial
    shots.push({
      id,
      actor: f.a.id,
      owner: f,
      target: t,
      x: f.a.x,
      y: f.a.y,
      velocity: { x: ((t.a.x - f.a.x) * v) / d, y: ((t.a.y - f.a.y) * v) / d },
      left: range + f.stats.radius + t.stats.radius,
      source,
      amount,
      accuracy
    })
    w.event('shoot', f.a, { source, target: t.a.id, amount: v })
  }
  function resolveReactions() {
    // Cooldowns are reserved before a cast. Even mutually triggered skills cannot recurse.
    for (let i = 0; i < reactions.length; i++) {
      const { actor: f, kind, source } = reactions[i]!
      w.charge(f.skills.length + 1)
      if (kind !== 'death' && (!f.a.hp || stat(f, 'stun'))) continue
      for (const s of f.skills) {
        if (s.trigger !== kind || (f.ready.get(s.id) ?? 0) > w.tick) continue
        let t: Fighter | undefined
        if (s.target === 'self') t = f
        else if (s.target === 'source') t = source
        else if (s.target === 'ally')
          t = fighters
            .filter((o) => o.stats.team === f.stats.team && o.a.hp > 0 && within(f, o, s.range))
            .sort((a, b) => a.a.hp / a.a.maxHp - b.a.hp / b.a.maxHp)[0]
        else t = enemy(f)
        if (!t?.a.hp || !within(f, t, s.range) || (s.effect === 'heal' && t.a.hp >= t.a.maxHp))
          continue
        if (w.random() * 100 >= s.chance) continue
        f.ready.set(s.id, w.tick + s.cooldown)
        w.event('cast', f.a, { source: s.id, target: t.a.id })
        if (s.effect === 'damage') strike(f, t, s.id, s.amount, s.projectileSpeed ?? 0, s.range)
        else if (s.effect === 'heal') heal(f, t, s.id, s.amount)
        else {
          const key = s.id + '/' + f.a.id
          const stacks = Math.min(s.buff!.stacks, (t.buffs.get(key)?.stacks ?? 0) + 1)
          if (!t.buffs.has(key) && t.buffs.size >= 64)
            throw new Error('World status limit exceeded')
          t.buffs.set(key, { owner: f, skill: s, stacks, until: w.tick + s.buff!.duration })
          w.event('buff', f.a, { source: s.id, target: t.a.id, amount: stacks })
        }
      }
    }
    reactions.length = 0
  }
  function move(f: Fighter) {
    const a = f.a,
      t = enemy(f)
    if (a.target !== t?.a.id) {
      a.path = []
      a.target = t?.a.id
      if (t) w.event('decision', a, { target: a.target })
    }
    if (!t || within(f, t, f.stats.range)) {
      a.path = []
      return
    }
    let budget = stat(f, 'speed')
    if (!budget) return
    if (!a.path.length || distance(a.path.at(-1)!, t.a) > 1e-6)
      a.path = route(w, a, t.a, f.stats.radius)
    if (!a.path.length) {
      w.event('blocked', a, { target: t.a.id })
      return
    }
    let travel = 0
    while (budget > 0 && a.path.length) {
      const to = a.path[0]!,
        d = distance(a, to)
      if (d < 1e-6) {
        a.path.shift()
        continue
      }
      const stopAt = a.path.length === 1 ? f.stats.range + f.stats.radius + t.stats.radius : 0
      const step = Math.min(budget, Math.max(0, d - stopAt))
      if (!step) break
      Object.assign(a, along(a, to, step / d))
      travel += step
      budget -= step
      // A partial leg spent the movement budget or reached attack range. Do not feed
      // sub-pixel rounding residues into a second iteration of the same segment.
      if (d <= step) a.path.shift()
      else break
    }
    if (travel) w.event('move', a, { target: t.a.id, amount: travel })
  }
  function advanceShots() {
    let keep = 0
    for (const shot of shots) {
      w.charge(fighters.length + cfg.walls.length)
      const v = Math.hypot(shot.velocity.x, shot.velocity.y)
      const dt = Math.min(1, shot.left / v)
      const end = { x: shot.x + shot.velocity.x * dt, y: shot.y + shot.velocity.y * dt }
      let first = Infinity,
        target: Fighter | undefined
      for (const wall of cfg.walls) first = Math.min(first, wallTime(shot, end, wall))
      for (const t of fighters) {
        if (!t.a.hp || t === shot.owner) continue
        if (t !== shot.target && t.stats.team === shot.owner.stats.team) continue
        const time = contact(shot, end, t.previous, along(t.previous, t.a, dt), t.stats.radius)
        if (time < first) {
          first = time
          target = t
        }
      }
      if (target) harm(shot.owner, target, shot.source, shot.amount, shot.accuracy)
      else if (first !== Infinity || dt < 1 || shot.left <= v) {
        const at = along(shot, end, Math.min(1, first))
        w.event(first === Infinity ? 'miss' : 'blocked', shot.owner.a, {
          source: shot.source,
          target: shot.target.a.id,
          ...at
        })
      } else {
        shot.x = end.x
        shot.y = end.y
        shot.left -= v
        shots[keep++] = shot
      }
    }
    shots.length = keep
  }
  w.frame()
  while (w.tick < cfg.ticks) {
    w.tick++
    w.charge(fighters.length ** 2)
    for (const f of fighters) {
      f.previous = { x: f.a.x, y: f.a.y }
      for (const [key, b] of f.buffs) {
        const amount = b.skill.amount * b.stacks
        if (b.skill.buff!.stat === 'burn') harm(b.owner, f, b.skill.id, amount, 100, true)
        if (b.skill.buff!.stat === 'regen') heal(b.owner, f, b.skill.id, amount)
        if (w.tick >= b.until) {
          f.buffs.delete(key)
          w.event('expire', b.owner.a, { source: b.skill.id, target: f.a.id })
        }
      }
      if (w.tick === 1) reactions.push({ actor: f, kind: 'start' })
      reactions.push({ actor: f, kind: 'tick' })
    }
    resolveReactions()
    for (const f of fighters) if (f.a.hp && !stat(f, 'stun')) move(f)
    advanceShots()
    resolveReactions()
    for (const f of fighters) {
      if (!f.a.hp || stat(f, 'stun') || (f.ready.get('basic') ?? 0) > w.tick) continue
      const t = fighters.find((o) => o.a.id === f.a.target)
      if (!t?.a.hp || !within(f, t, f.stats.range)) continue
      f.ready.set('basic', w.tick + f.stats.period)
      w.event('attack', f.a, { source: 'basic', target: t.a.id })
      strike(f, t, 'basic', stat(f, 'damage'), f.stats.projectileSpeed, f.stats.range)
      resolveReactions()
    }
    for (const f of fighters) {
      f.a.statuses = [...f.buffs.values()].map(
        (b) => b.skill.name + ' ×' + b.stacks + ' (' + (b.until - w.tick) + ')'
      )
      f.a.cooldowns = Object.fromEntries(
        [...f.ready]
          .filter(([, until]) => until > w.tick)
          .map(([id, until]) => [id, until - w.tick])
      )
    }
    w.frame(shots)
    if (new Set(fighters.filter((f) => f.a.hp).map((f) => f.stats.team)).size <= 1 && !shots.length)
      break
  }
  metric.accuracy = attempts ? (hits * 100) / attempts : 0
  metric.survivors = fighters.filter((f) => friendly(f) && f.a.hp).length
  metric.score = metric.damage + fighters.filter(friendly).reduce((n, f) => n + f.a.hp, 0)
  w.result.metrics = metric
}
