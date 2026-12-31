import { describe, expect, it } from 'vitest'
import {
  defaultWorld,
  runWorld,
  validateWorld,
  worldInputs,
  type WorldConfig,
  type WorldSkill
} from '@shared/gameAssets/analysis/world'
import { contact, wallTime } from '@shared/gameAssets/analysis/worldSpace'

function duel() {
  const d = defaultWorld('battle', 'fighter', 'en')
  d.ticks = 8
  d.skills = []
  for (const [i, u] of d.units.entries())
    Object.assign(u, {
      x: i ? 40 : 10,
      y: 36,
      speed: 0,
      range: i ? 0 : 50,
      armor: 0,
      damage: 10,
      hp: 100,
      accuracy: 100,
      period: 1,
      skills: []
    })
  return d
}
function withSkill(d: WorldConfig, actor: number, skill: WorldSkill) {
  d.skills.push(skill)
  d.units[actor]!.skills.push(skill.id)
}
function run(d: WorldConfig, params: Record<string, number> = {}) {
  return runWorld(d, 2026, params, 'en')
}

describe('seeded world simulation', () => {
  it('overrides only the specified fields on every opposing unit and the second card seat', () => {
    const d = duel()
    d.ticks = 1
    d.units.push({ ...d.units[1]!, id: 'guard', hp: 300, x: 45 })
    const battle = runWorld(d, 1, { health: 125 }, 'en', {
      armor: 4,
      range: 50,
      damage: 8,
      health: 160
    })
    expect(battle.frames[1]!.units.map((u) => u.hp)).toEqual([109, 154, 160])
    expect(d.units.map((u) => u.hp)).toEqual([100, 100, 300])
    d.units[2]!.team = 'green'
    expect(runWorld(d, 1, {}, 'en', { health: 160 }).frames[0]!.units.map((u) => u.hp)).toEqual([
      100, 160, 160
    ])
    expect(() => runWorld(d, 1, {}, 'en', { health: -1 })).toThrow(/health/)
    const cards = defaultWorld('cards', 'card', 'en')
    cards.ticks = 2
    cards.cards!.deck = [{ id: 'punch', name: 'Punch', cost: 2, power: 100, heal: 0, block: 0 }]
    const duel2 = runWorld(cards, 1, { damage: 4 }, 'en', { damage: 25, health: 60 })
    expect(duel2.frames[2]!.units.map((u) => u.hp)).toEqual([55, 56])
    for (const overrides of [{ draw: 0 }, { energy: 1 }])
      expect(runWorld(cards, 1, {}, 'en', overrides).metrics.health).toBe(80)
  })
  it('uses short hurdles, a gated puzzle, and separately accounted salvage in related genres', () => {
    const sprint = run(defaultWorld('race', 'sports', 'en'))
    expect(sprint.metrics.distance).toBe(110)
    expect(sprint.byUnit.u1!.turn).toBe(10)
    const puzzle = defaultWorld('story', 'puzzle', 'en')
    expect(run(puzzle, { skill: 100, energy: 3 }).metrics.completed).toBe(0)
    expect(run(puzzle, { skill: 100, energy: 10 }).metrics.completed).toBe(1)
    for (const genre of ['sandbox', 'survival'] as const) {
      const d = defaultWorld('economy', genre, 'en')
      const result = run(d)
      const sums = result.byUnit.u1!
      expect(sums.grant).toBe(d.ticks)
      expect(result.metrics.cash).toBeCloseTo(
        d.params.capital! +
          sums.grantAmount! -
          (sums.upkeepAmount ?? 0) -
          sums.produceAmount! * d.params.cost! +
          sums.saleAmount! * d.params.price!
      )
      expect(run(d, { cost: 70 }).metrics.sold).toBeLessThan(result.metrics.sold!)
    }
  })
  it.each(['battle', 'race', 'rhythm', 'economy', 'story', 'cards'] as const)(
    'replays %s without mutating a saved configuration',
    (kind) => {
      const d = defaultWorld(kind, 'rts', 'en')
      const saved = structuredClone(d)
      const report = run(d)
      expect(d).toEqual(saved)
      expect(run(d)).toEqual(report)
      expect(worldInputs(kind).length).toBeGreaterThanOrEqual(3)
      expect(Object.values(report.metrics).every(Number.isFinite)).toBe(true)
      expect(report.frames.length).toBe(report.ticks + 1)
      expect(report.eventCount).toBeGreaterThan(0)
      expect(report.events.length).toBe(report.eventCount)
      expect(runWorld(d, 2026, {}, 'zh').metrics).toEqual(report.metrics)
    }
  )

  it('tracks attacks, triggers, cooldowns, stacks, refresh and expiration independently', () => {
    const d = duel()
    d.units[1]!.hp = 9999
    withSkill(d, 0, {
      id: 'fury',
      name: 'Fury',
      trigger: 'tick',
      target: 'self',
      cooldown: 2,
      chance: 100,
      range: 0,
      effect: 'buff',
      amount: 3,
      buff: { stat: 'damage', duration: 3, stacks: 2 }
    })
    withSkill(d, 1, {
      id: 'retaliate',
      name: 'Reply',
      trigger: 'hurt',
      target: 'source',
      cooldown: 3,
      chance: 100,
      range: 50,
      effect: 'damage',
      amount: 4
    })
    withSkill(d, 0, {
      id: 'slow',
      name: 'Slow',
      trigger: 'start',
      target: 'enemy',
      cooldown: 1,
      chance: 100,
      range: 50,
      effect: 'buff',
      amount: -5,
      buff: { stat: 'speed', duration: 2, stacks: 1 }
    })
    const result = run(d)
    expect(result.bySource.fury).toMatchObject({ cast: 4, buff: 4 })
    expect(result.frames[1]!.units[0]!.cooldowns.fury).toBe(2)
    expect(result.frames[2]!.units[0]!.cooldowns.fury).toBe(1)
    expect(result.frames[7]!.units[0]!.statuses).toEqual(['Fury ×2 (3)'])
    expect(
      result.events.filter((e) => e.source === 'retaliate' && e.type === 'hit').map((e) => e.tick)
    ).toEqual([1, 4, 7])
    expect(result.events.find((e) => e.source === 'slow' && e.type === 'expire')?.tick).toBe(3)
    expect(result.byUnit.u1!.hitAmount).toBe(13 * 2 + 16 * 6)
    expect(result.metrics.damage).toBe(result.bySource.basic!.hitAmount)
    expect(result.frames.at(-1)!.units[0]!.hp).toBe(88)
  })

  it('does not resurrect a defeated caster and attributes delayed damage even after death', () => {
    const d = duel()
    d.units[1]!.hp = 10
    withSkill(d, 1, {
      id: 'last',
      name: 'Last',
      trigger: 'death',
      target: 'source',
      cooldown: 1,
      range: 50,
      chance: 100,
      effect: 'damage',
      amount: 50
    })
    const result = run(d)
    expect(result.ticks).toBe(1)
    expect(result.bySource.last!.hitAmount).toBe(50)
    expect(result.metrics).toMatchObject({ damage: 10, kills: 1, survivors: 1 })
  })

  it('selects an AI target but resolves the nearest actual projectile collision', () => {
    const d = duel()
    d.ticks = 2
    d.units[0]!.projectileSpeed = 100
    d.units[0]!.ai = 'weakest'
    d.units.push({ ...d.units[1]!, id: 'shield', hp: 200, x: 25 })
    const r = run(d)
    expect(r.frames[1]!.units[0]!.target).toBe('u2')
    expect(r.frames[1]!.shots[0]?.id).toBeTruthy()
    expect(r.events.find((e) => e.type === 'hit')).toMatchObject({
      target: 'shield',
      amount: 10,
      tick: 2
    })
    expect(r.frames[2]!.units.map((u) => u.hp)).toEqual([100, 100, 190])
    expect(run(d, { accuracy: 0 }).metrics.damage).toBe(0)
    expect(run(d, { damage: 18 }).metrics.damage).toBe(18)
    expect(run(d, { range: 3 }).metrics.damage).toBe(0)
    expect(
      contact({ x: 0, y: 5 }, { x: 10, y: 5 }, { x: 5, y: 0 }, { x: 5, y: 10 }, 1)
    ).toBeCloseTo(0.42929)
    expect(
      wallTime({ x: 0, y: 2 }, { x: 10, y: 2 }, { x: 3, y: 1, width: 1, height: 2 })
    ).toBeCloseTo(0.3)
  })

  it('routes around solid walls without crossing them and stops at a fully blocked passage', () => {
    const d = duel()
    d.ticks = 18
    d.walls = [{ x: 18, y: 30, width: 6, height: 12 }]
    const r = run(d, { speed: 3, range: 2 })
    expect(r.frames[1]!.units[0]!.path.length).toBeGreaterThan(1)
    expect(r.metrics.damage).toBeGreaterThan(0)
    for (const f of r.frames) {
      const { x, y } = f.units[0]!
      expect(x > 16 && x < 26 && y > 28 && y < 44).toBe(false)
    }
    d.walls = [{ x: 18, y: 0, width: 6, height: 72 }]
    const blocked = run(d, { speed: 4, range: 2 })
    expect(blocked.metrics.damage).toBe(0)
    expect(blocked.byUnit.u1!.blocked).toBeGreaterThan(0)
  })

  it('resolves high-speed corner crossings, rhythm windows and delayed inventory transactions', () => {
    const race = defaultWorld('race', 'racing', 'en')
    const fast = run(race, { speed: 500, acceleration: 500, handling: 100 })
    expect(fast.metrics.finishTime).toBe(1)
    expect(fast.byUnit.u1!.turn).toBe(3)
    expect(
      run(race, { speed: 500, acceleration: 500, handling: 0 }).metrics.finishTime
    ).toBeGreaterThan(1)
    const chart = defaultWorld('rhythm', 'rhythm', 'en')
    expect(run(chart, { reaction: 100, accuracy: 100 }).metrics).toMatchObject({
      hits: 32,
      combo: 32,
      accuracy: 100
    })
    expect(run(chart, { reaction: 101, accuracy: 100 }).metrics).toMatchObject({
      misses: 32,
      score: 0
    })
    const shop = defaultWorld('economy', 'management', 'en')
    shop.ticks = 4
    shop.economy = { capacity: 3, demand: [2], lead: 2, upkeep: 0 }
    const r = run(shop, { price: 7, capital: 6, cost: 2, production: 3 })
    expect(r.metrics).toMatchObject({ sold: 3, cash: 21, profit: 15 })
    expect(r.events.find((e) => e.type === 'supply')?.tick).toBe(3)
    expect(run(shop, { capital: 0 }).metrics.sold).toBe(0)
  })

  it('branches by resources and trust and cannot loop beyond the configured story horizon', () => {
    const d = defaultWorld('story', 'story', 'en')
    expect(run(d, { energy: 0 }).metrics).toMatchObject({ choices: 0, completed: 0 })
    expect(run(d, { energy: 10, skill: 100 }).metrics.completed).toBe(1)
    const n = d.story!.nodes[0]!
    for (const c of n.choices) {
      c.to = n.id
      c.failure = n.id
      c.cost = 0
    }
    expect(run(d).metrics).toMatchObject({ choices: d.ticks, completed: 0 })
  })

  it('reshuffles only discarded cards and spends energy before applying block and damage', () => {
    const d = defaultWorld('cards', 'card', 'en')
    d.ticks = 3
    d.cards!.deck = [{ id: 'punch', name: 'Punch', cost: 2, power: 100, heal: 0, block: 4 }]
    const r = run(d, { damage: 10, energy: 2 })
    expect(r.byUnit.u1!.shuffle).toBe(2)
    expect(r.metrics).toMatchObject({ played: 2, damage: 16, health: 75 })
    expect(run(d, { energy: 1 }).metrics).toMatchObject({ played: 0, damage: 0, hand: 1 })
  })

  it('rejects invalid parameters and bounds output without losing aggregate totals', () => {
    const d = duel()
    expect(() => run(d, { missing: 1 })).toThrow(/input/)
    expect(() => run(d, { speed: Infinity })).toThrow(/speed/)
    expect(() => runWorld(d, NaN, {}, 'en')).toThrow(/seed/)
    expect(() => validateWorld({ ...d, ticks: 601 })).toThrow(/ticks/)
    expect(() => validateWorld({ ...d, units: [...d.units, d.units[0]!] })).toThrow(/unit/)
    d.ticks = 600
    d.units[1]!.hp = 1e8
    for (let i = 0; i < 5; i++) d.units.push({ ...d.units[0]!, id: 'extra' + i })
    const r = run(d)
    expect(r.truncated).toBe(true)
    expect(r.events.length).toBe(5000)
    expect(r.bySource.basic!.hit).toBe(3600)
    expect(r.metrics.damage).toBe(36000)
  })
})
