import { describe, expect, it } from 'vitest'
import { recognizeGame } from '@shared/gameAssets/analysis/catalog'
import { createAnalysis } from '@shared/gameAssets/analysis/project'
import { blankBuild } from '@shared/gameAssets/build/kernel'
import {
  battleMoves,
  compareDraftBattle,
  prepareDraftBattle
} from '@shared/gameAssets/intl/draftCampaign'
import { intlDraft } from '@shared/gameAssets/intl/draft'
import { moveItem, magnet, fastCollect, pickups } from '@shared/gameAssets/intl/pickups'
import { prepareCampaign, settle } from '@shared/gameAssets/intl/battle'
import { checkIntl, defaults, position, type IntlData } from '@shared/gameAssets/intl/model'
import {
  createProgression,
  distribute,
  type Card,
  type Progression
} from '@shared/gameAssets/intl/progression'
import { intersects, projectiles, type HitTarget } from '@shared/gameAssets/intl/projectiles'
import { createFireControl, type IntlShot, type IntlWeapons } from '@shared/gameAssets/intl/weapons'
import { createMxRng } from '@shared/gameAssets/machinationsV2'
import { createFlightNumbers } from '../scripts/lib/flightNumerical'

// Fully synthetic, no Unity installation or game data required. A beam aimed at
// stationary targets gives us exact shot counts independent of movement RNG.
function card(id: number, bonus: Record<string, number>): Card {
  return {
    id,
    kind: id,
    main: true,
    locked: false,
    need: [],
    unlock: [],
    fighter: [],
    equip: [],
    level: 1,
    bonus,
    rank: id,
    power: 0,
    children: [],
    special: false
  }
}
function rules(): Progression {
  return {
    levels: [
      [10, 0, 0, 0, 0],
      [30, 60, 25, 0, 0],
      [0, 120, 30, 5, 0]
    ],
    weights: { 11: 1, 12: 2 },
    bodies: { 1: [0.1, 0.1, 0, 0.1, 0.1, 0] },
    stages: { 10001: { entry: 5, pool: 1, cap: { 3: 1 }, first: { 2: [[14, 9]] } } },
    drops: {
      1: [1, [[41, 1, 1, 3, 5, 0]]],
      2: [1, [[42, 1, 36, 10, 1, 0]]],
      3: [
        0.9,
        [
          [43, 1, 7, 1, 1, 13],
          [44, 1, 7, 1, 1, 14]
        ]
      ]
    },
    waveDrops: { 1: [[1], [2]], 2: [[1], []] },
    cards: { 1: card(1, { atk: 1 }), 2: card(2, { atk: 2 }), 3: card(3, { atk: 100 }) },
    groups: {
      1: [
        [1, 1],
        [2, 1],
        [3, 1]
      ]
    },
    pools: { 1: { 2: 1, 3: 1 } }
  }
}
function weapons(): IntlWeapons {
  const data: IntlWeapons = {
    schema: 'intl-weapons@1',
    notes: [],
    sources: [],
    cards: [],
    fighters: [
      {
        id: 1,
        rarity: 1,
        element: 1,
        skill: 1,
        required: [],
        attr: {},
        part: 0,
        preset: '',
        cd: 0,
        duration: 0
      }
    ],
    gear: [1, 2, 3, 5, 1].map((type, i) => ({
      id: i + 1,
      type,
      element: 1,
      attr: {},
      limit: 0,
      duration: 0,
      atk: 0,
      presets: type === 1 ? ['beam'] : type === 5 ? [] : ['delayed']
    })),
    presets: [
      {
        name: 'beam',
        scale: 1,
        inherit: false,
        realtime: true,
        start: 0,
        loop: true,
        queues: [
          {
            count: 1,
            ways: 1,
            delay: 0,
            after: 0.2,
            speed: 0,
            acceleration: 0,
            angle: 0,
            spread: 0,
            homing: false,
            homingTurn: 0,
            spacing: 0,
            offset: 0,
            chance: 1,
            life: 0.5,
            persistent: false
          }
        ]
      }
    ]
  }
  // Auxiliary emitters are equipped, but their first volley falls outside these trials.
  data.presets.push({ ...data.presets[0]!, name: 'delayed', start: 600 })
  return data
}
const picks = { fighter: ['f1'], main: ['e1'], sub: ['e2'], missile: ['e3'], armor: ['e4'] }
function fixture() {
  const project = createAnalysis(recognizeGame('fixture', 'en', '', ['shooter']), 'en')
  const build = blankBuild()
  build.attributes.push({ id: 'gun', name: 'Gun', value: 100 })
  build.bindings.self.equipAtk = 'gun'
  for (const [slot, [id]] of Object.entries(picks)) {
    build.slots.push({ id: slot, name: slot, min: 1, capacity: 1 })
    build.components.push({
      id: id!,
      name: id!,
      tags: [],
      slots: [slot],
      limit: 1,
      cost: 0,
      effects: []
    })
  }
  build.components.push({
    id: 'e5',
    name: 'Upgraded',
    tags: [],
    slots: ['main'],
    limit: 1,
    cost: 0,
    effects: [{ target: 'gun', op: 'add', amount: 1000 }]
  })
  build.loadouts[0]!.picks = structuredClone(picks)
  build.loadouts.push({
    id: 'strong',
    name: 'Strong',
    picks: { ...structuredClone(picks), main: ['e5'] }
  })
  const intl: IntlData = {
    schema: 'intl@1',
    settings: { ...defaults, aim: 1, pilot: 'fixed', limit: 3 },
    rules: rules(),
    weapons: weapons(),
    campaign: {
      stages: [
        {
          id: 10001,
          power: 100,
          threshold: 0,
          waves: [
            { id: 1, level: 1, type: 0, delay: 0.2, choices: [[1, 1]], enhanced: [] },
            { id: 2, level: 2, type: 2, delay: 0, choices: [[1, 2]], enhanced: [] }
          ]
        }
      ],
      units: { target: [{ id: 11, step: 0, crash: false, shots: [] }] },
      stats: { '1/11': [100, 5, 0], '2/11': [900, 7, 0] },
      groups: { 1: [[1, 0]], 2: [[1, 0]] },
      batches: {
        1: {
          name: 'target',
          count: 1,
          interval: 0,
          reentry: 0,
          travel: 0,
          element: 1,
          attackElement: 1,
          counted: true
        }
      }
    }
  }
  checkIntl(intl)
  return { ...project, build, intl, numerical: createFlightNumbers(undefined, { crit: 0 }) }
}

describe('INTL campaign clock and settlement', () => {
  it('destroys a dependent emitter without a phantom hit and releases its independent share', () => {
    const p = fixture()
    p.intl.campaign.units.target!.push({
      id: 11,
      step: 0,
      crash: false,
      shots: [],
      destroyAfter: [0]
    })
    checkIntl(p.intl)
    const report = prepareCampaign(p)()
    expect(report).toMatchObject({ status: 'clear', parts: 4, inventory: { 1: 30, 36: 10 } })
    expect(report.waves.map((w) => [w.kills, w.parts, w.output])).toEqual([
      [1, 2, 100],
      [1, 2, 900]
    ])
    expect(report.stats.main).toMatchObject({ hits: 3, damage: 1000 })
  })
  it('keeps normal loot intact when an enhanced spawn requires an absent owner', () => {
    const p = fixture()
    const c = p.intl.campaign
    c.batches[2] = { ...c.batches[1]!, source: 989 }
    c.groups[3] = [[2, 0]]
    c.stages[0]!.waves[0]!.enhanced = [[1, 3]]
    p.intl.settings.enhanced = true
    checkIntl(p.intl)
    const report = prepareCampaign(p)()
    expect(report.waves[0]!.group).toEqual([1, 3])
    expect(report.waves[0]!.items).toEqual({ 1: 15, 36: 10 })
    expect(report).toMatchObject({ status: 'clear', parts: 2, inventory: { 1: 30, 36: 10 } })
  })
  it('waits for the clear delay and grants kill loot, XP, card, and first rewards once', () => {
    const run = prepareCampaign(fixture())
    const r = run({ record: true })
    expect(r).toMatchObject({
      status: 'clear',
      parts: 2,
      entry: 5,
      inventory: { 1: 30, 36: 10 },
      first: { 14: 9 },
      remainingXp: 0,
      hp: 1460
    })
    expect(r.waves[0]).toMatchObject({
      id: 1,
      status: 'clear',
      // Two frames to contact, then seven float32 subtractions for a 0.2s delay.
      seconds: 0.3,
      kills: 1,
      output: 100,
      level: 2,
      items: { 1: 15, 36: 10 }
    })
    expect(r.waves[0]!.cards[0]).toMatchObject({ selected: 3, applied: true })
    expect(r.waves[1]).toMatchObject({
      id: 2,
      status: 'clear',
      kills: 1,
      output: 900,
      startHp: 1460,
      items: { 1: 15 }
    })
    expect(r.stats.main).toMatchObject({ hits: 3, damage: 1000 })
    expect(r.frames.length).toBeGreaterThan(1)
    expect(r.frames.some((f) => f.wave === 2)).toBe(true)
  })
  it('never awards a complete clear for a segment, timeout, or death', () => {
    const p = fixture(),
      settings = p.intl.settings
    const run = prepareCampaign(p)
    expect(run({ settings: { ...settings, start: 2 } })).toMatchObject({
      status: 'segment',
      first: {},
      entry: 0,
      inventory: { 1: 15 }
    })
    const limit = run({ settings: { ...settings, limit: 1, aim: 0 } })
    expect(limit).toMatchObject({ status: 'limit', entry: 5, first: {}, inventory: {}, parts: 0 })
    expect(limit.waves).toHaveLength(1)
    expect(limit.waves[0]).toMatchObject({ seconds: 1, status: 'limit', cards: [] })
    const lethal = fixture()
    lethal.intl.campaign.units.target![0]!.shots.push({
      preset: 'lethal',
      start: 0,
      interval: 0,
      count: 1,
      ways: 1,
      angle: 0,
      spread: 0,
      speed: 0,
      aim: true,
      multiplier: 1,
      cycle: 0
    })
    lethal.intl.campaign.stats['1/11'] = [100, 5000, 0]
    checkIntl(lethal.intl)
    const dead = prepareCampaign(lethal)()
    expect(dead).toMatchObject({
      status: 'dead',
      hp: 0,
      entry: 5,
      inventory: {},
      first: {},
      parts: 0,
      shots: 0
    })
    expect(dead.waves).toHaveLength(1)
    expect(dead.waves[0]).toMatchObject({
      status: 'dead',
      taken: 1400,
      hits: 1,
      output: 0,
      cards: []
    })
  })
  it('applies optional revival rights with truncated HP, a temporary shield and no automatic payment', () => {
    const p = fixture()
    p.intl.campaign.units.target![0]!.shots.push({
      preset: 'lethal',
      start: 0,
      interval: 0,
      count: 1,
      ways: 1,
      angle: 0,
      spread: 0,
      speed: 0,
      aim: true,
      multiplier: 1,
      cycle: 0.2
    })
    p.intl.campaign.stats['1/11'] = [100, 5000, 0]
    const trial = prepareCampaign(p)
    expect(trial().status).toBe('dead')
    expect(trial({ settings: { ...p.intl.settings, revive: true } })).toMatchObject({
      status: 'clear',
      revivals: 1,
      hp: 1460
    })
    expect(trial({ extraRevival: { count: 1, hpRatio: 0.5001 } })).toMatchObject({
      status: 'clear',
      revivals: 1,
      hp: 760
    })
    expect(() => trial({ extraRevival: { count: -1, hpRatio: 1 } })).toThrow()
  })
  it('records every step in a selected wave without altering the result', () => {
    const trial = prepareCampaign(fixture())
    const r = trial({ record: true, recordWave: 2 })
    expect(r.waves).toEqual(trial().waves)
    expect(r.frames.length).toBeGreaterThan(1)
    expect(r.frames.every((f, i) => f.wave === 2 && f.step === r.frames[0]!.step! + i)).toBe(true)
    expect(() => trial({ recordWave: 3 })).toThrow()
  })
  it('treats a surprise as a two-choice offer without firing or awarding enemy loot', () => {
    const p = fixture()
    const w = p.intl.campaign.stages[0]!.waves[0]!
    p.intl.campaign.stages[0]!.waves.splice(1, 0, { ...w, id: 3, type: 3, choices: [] })
    p.intl.rules.waveDrops[3] = [[1], []]
    const r = prepareCampaign(p)()
    expect(r.surprise).toBe(1)
    expect(r.waves[1]).toMatchObject({
      status: 'clear',
      seconds: 0,
      parts: 0,
      items: {},
      stats: {}
    })
    expect(r.waves[1]!.cards[0]!.offer).toHaveLength(2)
  })
  it('separates collected, run-only, guide and fixed clear grants', () => {
    const a = settle({ 1: 31, 6: 10, 7: 1, 13: 5, 16: 2, 36: 12 }, { 33: 1 }, 10001, [], {
      starBonus: 0.1,
      eventStarBonus: 0.2,
      firstGuideEligible: true
    })
    expect(a).toEqual({
      items: { 1: 40 },
      bonus: 9,
      playerXp: 10,
      gear: { 33: 1, 120: 1 },
      fixed: {},
      guide: true,
      serverVerified: false
    })
    const p = fixture()
    p.intl.rules.stages[10001]!.victory = [[156, 740]]
    const trial = prepareCampaign(p)
    expect(trial().settlement?.fixed).toEqual({ 156: 740 })
    expect(trial({ singleWave: true }).settlement).toBeUndefined()
    expect(trial({ settings: { ...p.intl.settings, aim: 0 } }).settlement).toBeUndefined()
  })
  it('applies each suction card once without multiplying its range by the stage multiplier', () => {
    const p = fixture()
    p.intl.rules.inherent = { 1: [3.6, 3] }
    p.intl.rules.cards[3]!.suction = 1.5
    expect(prepareCampaign(p)().suction).toBeCloseTo(5.1)
    const state = magnet(0.9, 5, -1.2, 1.6, 1)
    for (let i = 0; i < 30; i++) moveItem(state, 0, 1, 3.6, 1 / 30)
    expect(state.z).toBeGreaterThan(4)
    fastCollect(state)
    for (let i = 0; i < 30; i++) moveItem(state, 0, 1, 99999, 1 / 30)
    expect(state.z).toBeCloseTo(1)
    const objects = pickups(() => 0.5)
    let actual = 0
    const credit = (_: unknown, n: number) => {
      actual += n
    }
    objects.drop([1, 1, 1, 3, 5, 0], 3, 0, 8, 5, credit)
    expect(actual).toBe(0)
    objects.clean(0, 1, 1 / 30, credit)
    expect(objects.summary()).toEqual({ spawned: 3, pending: 0, lost: 0, collected: 3 })
    expect(actual).toBe(3)
  })
  it('waits for delayed batches and every phase before counting a kill', () => {
    const p = fixture()
    p.intl.campaign.groups[1] = [
      [1, 0],
      [1, 0.7]
    ]
    p.intl.campaign.units.target!.push({ id: 12, step: 1, crash: false, shots: [] })
    p.intl.campaign.stats['1/12'] = [30, 1, 0]
    p.intl.campaign.stats['2/12'] = [30, 1, 0]
    checkIntl(p.intl)
    const r = prepareCampaign(p)()
    expect(r.waves[0]).toMatchObject({ kills: 2, parts: 4, output: 260, items: { 1: 15 } })
    expect(r.waves[0]!.seconds).toBeGreaterThan(0.9)
    expect(r.waves[1]).toMatchObject({ kills: 1, parts: 2, output: 930 })
    expect(r).toMatchObject({ parts: 6, phase: 6, inventory: { 1: 30 } })
  })
  it('separates loadouts, seeded choices, recordings and repeated campaigns', () => {
    const p = fixture()
    p.intl.settings.policy = 'random'
    p.intl.rules.waveDrops[1]![0].push(3)
    const before = JSON.stringify(p),
      run = prepareCampaign(p)
    const original = run({ seed: 37, record: true })
    const strong = run({ seed: 37, loadout: 'strong' })
    expect(strong.stats.main!.hits).toBeLessThan(original.stats.main!.hits)
    expect(strong.waves[0]!.cards).toEqual(original.waves[0]!.cards)
    expect(strong.inventory).toEqual(original.inventory)
    expect(run({ seed: 37 })).toEqual({ ...original, frames: [] })
    expect(run({ seed: 37, record: true })).toEqual(original)
    expect(JSON.stringify(p)).toBe(before)
    const chosen = new Set(
      Array.from({ length: 12 }, (_, seed) => run({ seed }).waves[0]!.cards[0]!.selected)
    )
    expect(chosen.size).toBeGreaterThan(1)
  })
  it('keeps replay-resolved drops local and rejects bad references or parameters', () => {
    const p = fixture(),
      settings = p.intl.settings
    const run = prepareCampaign(p)
    expect(run({ resolved: { 1: [] } }).inventory).toEqual({ 1: 15, 36: 10 })
    expect(run({ resolved: { 1: [41] } }).inventory).toEqual({ 1: 30, 36: 10 })
    expect(() => run({ resolved: { 1: [42] } })).toThrow(/drop/i)
    expect(() => run({ resolved: { 1: [41, 41] } })).toThrow(/drop/i)
    expect(() => run({ seed: Infinity })).toThrow(/seed/i)
    expect(() => run({ loadout: 'absent' })).toThrow(/loadout/i)
    expect(() =>
      run({
        path: [
          [0, 0, 1],
          [0, 0, 2]
        ]
      })
    ).toThrow(/path/i)
    for (const changes of [
      { start: 0 },
      { start: 3 },
      { limit: 0 },
      { stage: 999 },
      { aim: 1.1 },
      { radius: NaN }
    ]) {
      expect(() => run({ settings: { ...settings, ...changes } })).toThrow()
    }
    expect(
      position(
        [
          [0, 0, 1],
          [2, 2, 3]
        ],
        1
      )
    ).toEqual({ x: 1, z: 2 })
    delete p.intl.rules.waveDrops[2]
    expect(() => checkIntl(p.intl)).toThrow(/campaign rules/i)
  })
  it('draws separately for each crossed level and counts only cards actually selected', () => {
    const p = fixture()
    p.intl.rules.drops[2]![1][0]![3] = 45
    p.intl.rules.pools[1]![3] = 2
    p.intl.rules.groups = { 1: [[1, 1]], 2: [[2, 1]] }
    p.intl.campaign.stats['2/11'] = [840, 1, 0]
    p.numerical.inputs.find((v) => v.id === 'damageByCards')!.value = 1
    checkIntl(p.intl)
    const run = prepareCampaign(p)
    const r = run()
    expect(r.waves[0]!.cards.map((c) => c.selected)).toEqual([1, 2])
    expect(r.waves[0]!.level).toBe(3)
    expect(r.remainingXp).toBe(5)
    // 383 attack after two upgrades. One card still takes three contacts.
    // Two cards yield 446 damage per contact and take just two.
    expect(r.stats.main!.hits).toBe(3)
    const off = run({ settings: { ...p.intl.settings, policy: 'off' } })
    expect(off.waves[0]!.cards).toEqual([])
    expect(off.stats.main!.hits).toBe(4)
  })
  it('distinguishes prior clear from full and segment attempts', () => {
    const p = fixture()
    p.numerical.inputs.find((v) => v.id === 'stagePassed')!.value = 1
    const r = prepareCampaign(p)()
    expect(r).toMatchObject({ status: 'clear', entry: 5, first: {}, inventory: { 1: 30, 36: 10 } })
  })
})
describe('INTL progression and card restrictions', () => {
  it('consumes resolved drops only from the requested groups and shares caps with local rolls', () => {
    const r = rules()
    r.stages[10001]!.cap[1] = 0
    const make = () =>
      createProgression(
        r,
        10001,
        picks,
        () => 0.1,
        () => 0.1
      )
    expect(() => make().resolve([1, 3], [41, 41])).toThrow(/drop/i)
    const p = make()
    expect(p.resolve([1, 3], [44])).toEqual([[44, 1, 7, 1, 1, 14]])
    expect(p.roll([3])).toEqual([])
    expect(() => p.resolve([3], [43])).toThrow(/drop/i)
    expect(p.roll([1, 1])).toHaveLength(2)
  })
  it('conserves weighted drops and attributes equipment and multi-level XP precisely', () => {
    const rng = createMxRng(123)
    for (let i = 0; i < 500; i++) {
      const shares = distribute(i, [1, 0, 3, 3], rng)
      expect(shares.reduce((a, b) => a + b, 0)).toBe(i)
      expect(shares[1]).toBe(0)
    }
    const s = createProgression(rules(), 10001, picks, () => 0.25, rng)
    expect(s.roll([3, 3, 3])).toHaveLength(1)
    s.grant(7, 2, 13)
    s.grant(7, 1, 14)
    s.grant(36, 45)
    expect(s.gear).toEqual({ 13: 2, 14: 1 })
    expect(s.inventory).toEqual({ 7: 3, 36: 45 })
    expect(s.level).toBe(3)
    expect(s.xp).toBe(5)
  })
  it('enforces fighter, equipment, unlock and usage dependencies', () => {
    const r = rules()
    Object.assign(r.cards[1]!, { main: false, unlock: [99] })
    Object.assign(r.cards[2]!, { locked: true, need: [99] })
    Object.assign(r.cards[3]!, { fighter: [99] })
    r.cards[4] = { ...card(4, {}), equip: [99] }
    r.groups[1]!.push([4, 1])
    const p = createProgression(
      r,
      10001,
      picks,
      () => 0,
      () => 0
    )
    expect(p.choose('off', 1)).toBeUndefined()
    expect(p.choose('priority', 1)?.offer).toEqual([1])
    expect(p.choose('priority', 1)?.offer).toEqual([2])
    expect(p.choose('priority', 1)).toBeUndefined()
  })
})
function shot(): IntlShot {
  const c = createFireControl(weapons(), picks, { equipAtk: 100, combinedAtk: 350 })
  const events: IntlShot[] = []
  c.advance(0.1, (s) => events.push(s))
  return events[0]!
}
describe('INTL projectile sweeps', () => {
  const target = (x: number, z: number): HitTarget => ({ x, z, hw: 0.1, hd: 0.1, hp: 100 })
  it('detects tunneling and rejects misses behind or alongside a shot', () => {
    const t = target(0, 4)
    expect(intersects(t, 0, 0, 0, 12, 0)).toBe(true)
    expect(intersects(t, 0, 6, 0, 12, 0)).toBe(false)
    expect(intersects(t, 0, 0, 1, 12, 0)).toBe(false)
    expect(intersects(t, 0, 4, 0, 0, 0)).toBe(true)
  })
  it('hits distinct contacts up to pierce capacity exactly once and preserves inactive projectiles', () => {
    const targets = [target(0, 2), target(0, 4), target(0, 7)]
    const hits: number[] = []
    const pool = projectiles(
      () => 0,
      1,
      targets,
      (t) => hits.push(t.z),
      () => {}
    )
    pool.fire({ ...shot(), at: 1, speed: 120, pierce: 1 }, 0, 0)
    pool.move(0, 0.1)
    expect(hits).toEqual([])
    expect(pool.points(0.5)).toEqual([])
    pool.move(1, 0.1)
    pool.move(1.1, 0.1)
    expect(hits).toEqual([2, 4])
    expect(pool.points(2)).toEqual([])
  })
  it('delays secondary emission, excludes the creator and never recursively re-emits', () => {
    const hits: number[][] = []
    const pool = projectiles(
      () => 0,
      1,
      [target(0, 2), target(0, 4)],
      (t, _s, k) => hits.push([t.z, k]),
      () => {}
    )
    pool.fire(
      {
        ...shot(),
        blast: 1,
        blastDelay: 0.2,
        blastScale: 0.25,
        blastCount: 1,
        ignoreCreatorHit: true
      },
      0,
      0
    )
    pool.move(0, 0.1)
    pool.move(0.1, 0.1)
    expect(hits).toEqual([[2, 1]])
    pool.move(0.3, 0.1)
    pool.move(0.4, 0.1)
    expect(hits).toEqual([
      [2, 1],
      [4, 0.25]
    ])
    expect(pool.points(1)).toEqual([])
  })
})

async function draftJob(project = fixture()) {
  return {
    project,
    draft: (await intlDraft(project))!,
    stage: '10001',
    loadout: project.build.active,
    run: { seed: 2026, rounds: 2, pool: '1', tag: 'atk' },
    samples: 4
  }
}

describe('INTL full campaign with configurable draft choices', () => {
  function withSurprises() {
    const p = fixture()
    const { rules, campaign } = p.intl
    const waves = campaign.stages[0]!.waves
    const surprises = [3, 4, 5].map((id) => ({ ...waves[0]!, id, type: 3 as const, choices: [] }))
    waves.splice(1, 0, ...surprises)
    rules.levels[1]![0] = 10
    rules.envGroups = { 1: 9 }
    rules.cards[4] = card(4, { atk: 4 })
    rules.cards[4]!.kind = 3
    rules.groups[9] = [
      [3, 99],
      [4, 1],
      [2, 2]
    ]
    rules.waveDrops[3] = [[], [2]]
    rules.waveDrops[4] = [[], []]
    rules.waveDrops[5] = [[], []]
    checkIntl(p.intl)
    return p
  }

  it('shares offers in both directions, including XP earned on a surprise and an exhausted group', async () => {
    const p = withSurprises()
    const job = await draftJob(p)
    const expected = prepareCampaign(p)()
    const run = prepareDraftBattle(job)
    const a = run('priority', 2026, true)
    expect(a.waves.flatMap((w) => w.cards.map((c) => c.selected))).toEqual([3, 4, 2])
    expect(a.waves[1]!.drafts).toMatchObject([
      { source: 'surprise', group: '9', level: 2, selected: [4], refresh: 0 },
      { source: 'upgrade', group: '1', level: 3, selected: [2] }
    ])
    expect(a.waves[1]!.drafts![0]!.offer.sort()).toEqual([2, 4])
    expect(a.waves[1]!.drafts![1]!.offer).not.toContain(3)
    for (const w of a.waves.slice(2, 4))
      expect(w.drafts).toMatchObject([
        { source: 'surprise', level: 3, group: '9', offer: [], selected: [] }
      ])
    expect(a.waves.map((w) => w.cards.map((c) => c.selected))).toEqual(
      expected.waves.map((w) => w.cards.map((c) => c.selected))
    )
    expect(run('off', 2026).waves.every((w) => !w.cards.length && !w.drafts?.length)).toBe(true)
    const compare = compareDraftBattle(job).rows.find((r) => r.policy === 'priority')!
    expect(compare.samples[0]).toMatchObject({
      upgrades: 2,
      surprises: 3,
      surprisePicks: 1,
      picks: 3
    })
    expect(compare.waves.map((w) => w.picks)).toEqual([job.samples, 2 * job.samples, 0, 0, 0])
  })

  it.each(['priority', 'random', 'tag'] as const)(
    'replays every %s event with its live RNG and inventory',
    async (policy) => {
      const job = await draftJob(withSurprises())
      const simulate = prepareDraftBattle(job)
      for (const seed of [2026, 17864, 0]) {
        const automatic = simulate(policy, seed, true)
        const moves = battleMoves(automatic)
        const manual = prepareDraftBattle({ ...job, run: { ...job.run, seed }, moves })
        expect(manual('manual', seed, true)).toEqual(automatic)
        expect(simulate(policy, seed, true)).toEqual(automatic)
        const seen = new Set<number>()
        for (const c of automatic.waves.flatMap((w) => w.drafts ?? [])) {
          expect(c.offer.some((id) => seen.has(id))).toBe(false)
          for (const id of c.selected) seen.add(id)
        }
      }
    }
  )

  it('keeps bonus draws outside the configured upgrade cap and refuses stale manual choices', async () => {
    const job = await draftJob(withSurprises())
    const j = { ...job, run: { ...job.run, rounds: 1 } }
    const report = prepareDraftBattle(j)('priority', 2026)
    expect(report.waves.flatMap((w) => w.drafts ?? []).map((d) => d.source)).toEqual([
      'upgrade',
      'surprise',
      'surprise',
      'surprise'
    ])
    expect(report.waves.flatMap((w) => w.cards.map((c) => c.selected))).toEqual([3, 4, 2])
    const moves = battleMoves(report)
    moves[1]!.selected = ['3']
    expect(() => prepareDraftBattle({ ...j, moves })('manual', 2026)).toThrow(/Unavailable/)
    const replay = prepareDraftBattle({
      ...job,
      moves: [
        { refresh: 0, selected: ['3'] },
        { refresh: 0, selected: ['1'] }
      ]
    })('manual', 2026)
    expect(replay.waves[1]!.cards.map((c) => c.selected)).toEqual([4, 1])
    expect(replay.waves[2]!.cards.map((c) => c.selected)).toEqual([2])
  })

  it('falls back to the level group with the same held inventory on older projects', async () => {
    const p = withSurprises()
    delete p.intl.rules.envGroups
    const job = await draftJob(p)
    job.draft.take = 2
    const report = prepareDraftBattle(job)('priority', 2026)
    expect(report.waves[0]!.drafts![0]!.selected).toEqual([3, 2])
    expect(report.waves[1]!.drafts![0]).toMatchObject({
      source: 'surprise',
      group: '1',
      selected: [1]
    })
    expect(report.waves.flatMap((w) => w.cards.map((c) => c.selected))).toEqual([3, 2, 1])
  })

  it('permits consumables to recur but keeps ordinary cards unique', async () => {
    const p = withSurprises()
    p.intl.rules.cards[4]!.consumable = true
    p.intl.rules.groups[9] = [[4, 1]]
    const job = await draftJob(p)
    expect(job.draft.cards.find((x) => x.id === '4')?.slot).toBeUndefined()
    const run = prepareDraftBattle(job)('priority', 2026)
    const native = prepareCampaign(p)()
    for (const b of [run, native])
      expect(b.waves.flatMap((w) => w.cards.map((c) => c.selected))).toEqual([3, 4, 2, 4, 4])
  })

  it('rejects compiled surprise groups with missing pools or candidates', () => {
    const p = withSurprises()
    p.intl.rules.envGroups = { 2: 9 }
    expect(() => checkIntl(p.intl)).toThrow(/surprise group/)
    p.intl.rules.envGroups = { 1: 123 }
    expect(() => checkIntl(p.intl)).toThrow(/surprise group/)
  })

  it('starts at wave one and draws on earned XP only, excluding XP from the last wave', async () => {
    const p = fixture()
    p.intl.settings.start = 2
    p.intl.rules.levels[1]![0] = 10
    p.intl.rules.waveDrops[2]![1].push(2)
    const job = await draftJob(p)
    const saved = JSON.stringify(job)
    const run = prepareDraftBattle(job)
    const report = run('priority', 2026, true)
    expect(report).toMatchObject({
      status: 'clear',
      settings: { start: 1 },
      entry: 5,
      inventory: { 36: 20 }
    })
    expect(report.waves).toHaveLength(2)
    expect(report.waves[0]).toMatchObject({
      level: 2,
      drafts: [{ level: 2, selected: [3] }],
      stats: { main: { damage: 100, hits: 1 } }
    })
    expect(report.waves[1]).toMatchObject({
      level: 3,
      cards: [],
      stats: { main: { damage: 900, hits: 2 } }
    })
    expect(report.waves[1]!.drafts ?? []).toEqual([])
    expect(report.frames.length).toBeGreaterThan(0)
    expect(run('priority', 2026)).toEqual({ ...report, frames: [] })
    expect(JSON.stringify(job)).toBe(saved)
    const noXp = fixture()
    noXp.intl.rules.waveDrops[1]![1] = []
    const noCards = prepareDraftBattle(await draftJob(noXp))('priority', 2026)
    expect(noCards.waves.flatMap((w) => w.cards)).toEqual([])
    expect(noCards.waves.flatMap((w) => w.drafts ?? [])).toEqual([])
  })

  it('matches native seeded draws across multiple levels in one wave and respects the round cap', async () => {
    const p = fixture()
    p.intl.rules.drops[2]![1][0]![3] = 45
    p.intl.settings.policy = 'random'
    const job = await draftJob(p)
    const native = prepareCampaign(p)
    const run = prepareDraftBattle(job)
    const sequences = new Set<string>()
    for (const seed of [2026, 2, 4, 15, 99, 2026]) {
      const report = run('random', seed)
      const baseline = native({ seed })
      const wave = report.waves[0]!
      expect(wave.drafts?.map((choice) => choice.level)).toEqual([2, 3])
      expect(wave.cards.map(({ offer, selected }) => ({ offer, selected }))).toEqual(
        baseline.waves[0]!.cards.map(({ offer, selected }) => ({ offer, selected }))
      )
      expect(report.stats).toEqual(baseline.stats)
      expect(report.inventory).toEqual(baseline.inventory)
      expect(run('random', seed)).toEqual(report)
      sequences.add(wave.cards.map((c) => c.selected).join('/'))
    }
    expect(sequences.size).toBeGreaterThan(1)
    const limited = prepareDraftBattle({ ...job, run: { ...job.run, rounds: 1 } })('priority', 2026)
    expect(limited.waves[0]!.level).toBe(3)
    expect(limited.waves[0]!.cards.map((c) => c.selected)).toEqual([3])
  })

  it('applies both global and weapon-specific picks once, starting with the next wave', async () => {
    const p = fixture()
    p.intl.campaign.stats['2/11']![0] = 1250
    p.intl.rules.cards[2] = { ...card(2, {}), special: true }
    p.intl.weapons.cards.push({
      id: 2,
      gear: [1],
      parts: [{ index: 0, preset: '', attr: { atkP: 2 } }],
      secondary: [],
      recover: 0,
      extra: 0
    })
    checkIntl(p.intl)
    const job = await draftJob(p)
    job.draft.take = 2
    const report = prepareDraftBattle(job)('priority', 2026)
    expect(report.waves[0]!.drafts).toMatchObject([{ selected: [3, 2] }])
    expect(report.waves[0]!.cards).toMatchObject([
      { selected: 3, applied: true, weapon: false },
      { selected: 2, applied: true, weapon: true }
    ])
    expect(report.unapplied).toEqual([])
    // At level 2, (375 + 100) × 3 clears 1250 HP in one hit. Neither card does that alone.
    expect(report.waves[1]!.stats!.main).toMatchObject({ hits: 1, damage: 1250 })
    for (const selected of [
      ['3', '1'],
      ['2', '1']
    ]) {
      const manual = prepareDraftBattle({ ...job, moves: [{ refresh: 0, selected }] })(
        'manual',
        2026
      )
      expect(manual.waves[1]!.stats!.main!.hits).toBeGreaterThan(1)
    }
    job.draft.cards.find((c) => c.id === '3')!.effects = { atk: 0 }
    const edited = prepareDraftBattle(job)('priority', 2026)
    expect(edited.waves[1]!.stats!.main!.hits).toBe(2)
    expect(edited.waves[0]!.cards[1]?.weapon).toBe(true)
  })

  it('replays manual refreshes, selections and skips without falling back to priority', async () => {
    const job = await draftJob()
    const run = prepareDraftBattle({ ...job, moves: [{ refresh: 1, selected: ['1'] }] })
    const wave = run('manual', 2026).waves[0]!
    expect(wave.drafts).toMatchObject([{ level: 2, selected: [1], refresh: 1, spent: 1 }])
    expect(wave.drafts![0]!.history).toHaveLength(1)
    expect(wave.cards.map((c) => c.selected)).toEqual([1])
    expect(() => run('manual', 2027)).toThrow(/seed/i)
    const skip = prepareDraftBattle({ ...job, moves: [{ refresh: 0, selected: [] }] })
    expect(skip('manual', 2026).waves[0]).toMatchObject({ cards: [], drafts: [{ selected: [] }] })
    expect(skip('manual', 2026).stats).toEqual(skip('off', 2026).stats)
    expect(() =>
      prepareDraftBattle({ ...job, moves: [{ refresh: 0, selected: ['999'] }] })('manual', 2026)
    ).toThrow()
  })

  it('counts only full clears and keeps unvisited waves out of death and timeout totals', async () => {
    const clear = compareDraftBattle(await draftJob())
    expect(clear.rows.map((r) => r.policy)).toEqual(
      expect.arrayContaining(['off', 'priority', 'random', 'tag'])
    )
    for (const row of clear.rows) {
      expect(row).toMatchObject({ clear: 4, dead: 0, limit: 0, rate: 1 })
      expect(row.waves).toHaveLength(2)
      for (const wave of row.waves)
        expect(wave).toMatchObject({ reached: 4, clear: 4, dead: 0, limit: 0 })
      expect(row.samples.map((s) => s.seed)).toEqual(clear.rows[0]!.samples.map((s) => s.seed))
    }
    for (const status of ['limit', 'dead'] as const) {
      const p = fixture()
      p.intl.settings.start = 2
      if (status === 'limit') Object.assign(p.intl.settings, { aim: 0, limit: 1 })
      else {
        p.intl.campaign.units.target![0]!.shots.push({
          preset: 'lethal',
          start: 0,
          interval: 0,
          count: 1,
          ways: 1,
          angle: 0,
          spread: 0,
          speed: 0,
          aim: true,
          multiplier: 1,
          cycle: 0
        })
        p.intl.campaign.stats['1/11']![1] = 5000
      }
      const failed = compareDraftBattle(await draftJob(p))
      expect(failed.rows).toHaveLength(clear.rows.length)
      for (const row of failed.rows) {
        expect(row).toMatchObject({ clear: 0, [status]: 4, rate: 0 })
        expect(row.waves[0]).toMatchObject({ reached: 4, clear: 0, [status]: 4 })
        expect(row.waves[1]).toMatchObject({ reached: 0, clear: 0, dead: 0, limit: 0 })
      }
    }
  })

  it('pairs each policy with the same baseline seed and counts only outcomes that change', async () => {
    const p = fixture()
    p.intl.settings.limit = 1
    p.intl.campaign.stats['2/11']![0] = 2100
    const job = await draftJob(p)
    const progress: number[][] = []
    const report = compareDraftBattle({ ...job, run: { ...job.run, target: '3' } }, (done, total) =>
      progress.push([done, total])
    )
    expect(progress.at(-1)).toEqual([16, 16])
    const base = report.rows.find((r) => r.policy === 'off')!
    const priority = report.rows.find((r) => r.policy === 'priority')!
    expect(base).toMatchObject({ clear: 0, limit: 4, dead: 0, gained: 0, lost: 0 })
    expect(base.waves[1]).toMatchObject({ reached: 4, clear: 0, limit: 4 })
    expect(priority).toMatchObject({ clear: 4, limit: 0, dead: 0, gained: 4, lost: 0 })
    expect(priority.waves[0]).toMatchObject({ reached: 4, clear: 4, picks: 4 })
    expect(priority.stats.main!.damage).toBe(4 * (100 + 2100))
    expect(new Set(base.samples.map((s) => s.seed)).size).toBe(job.samples)
    for (const row of report.rows) {
      expect(row.samples.map((s) => s.seed)).toEqual(base.samples.map((s) => s.seed))
      expect(row.gained).toBe(row.clear)
      expect(row.rate).toBe(row.clear / job.samples)
      expect(row.samples.filter((s) => s.target)).toHaveLength(row.clear)
    }
  })

  it('rejects missing campaign data, unknown stages and unknown draft cards', async () => {
    const job = await draftJob()
    expect(() =>
      prepareDraftBattle({ ...job, project: { ...job.project, intl: undefined } })('priority', 2026)
    ).toThrow()
    expect(() => prepareDraftBattle({ ...job, stage: '99999' })('priority', 2026)).toThrow()
    job.draft.cards.push({ id: '999', rank: 999, effects: { atk: 999 } })
    job.draft.groups['1'] = [['999', 1]]
    expect(() => prepareDraftBattle(job)('priority', 2026)).toThrow()
  })
})
