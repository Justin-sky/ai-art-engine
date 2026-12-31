import { describe, expect, it } from 'vitest'
import {
  autoDraft,
  canPick,
  createDraftSession,
  draftTrace,
  prepareDraftSession,
  simulateDraft
} from '@shared/gameAssets/draft/kernel'
import type { DraftCard, DraftConfig, DraftRun } from '@shared/gameAssets/draft/types'
import { createProgression, type Card, type Progression } from '@shared/gameAssets/intl/progression'
import { createMxRng } from '@shared/gameAssets/machinationsV2'

const run: DraftRun = { seed: 2026, pool: 'pool' }
function fixture(cards: DraftCard[], rounds = 1): DraftConfig {
  return {
    name: 'Test',
    source: 'Test',
    evidence: 'synthetic',
    schema: 'draft@1',
    offer: 3,
    take: 1,
    refreshes: 1,
    cost: 1,
    budget: 3,
    cards,
    groups: { g: cards.map((c) => [c.id, 1]) },
    pools: { pool: Array.from({ length: rounds }, (_, i) => ({ group: 'g', level: i + 2 })) }
  }
}

describe('draft eligibility and manual replay', () => {
  it('filters equipment and fighter restrictions, prerequisites, kinds, exclusions and slot upgrades', () => {
    const d = fixture(
      [
        {
          id: 'base',
          kind: 'gun',
          slot: 'main',
          equipment: ['e2001'],
          fighters: ['f101'],
          effects: { atk: 2 }
        },
        { id: 'next', kind: 'gun', slot: 'main', effects: { atk: 3 } },
        { id: 'other', slot: 'main' },
        { id: 'bad', excludes: ['base'] },
        { id: 'pro', requires: ['base', 'next'] },
        { id: 'passive', anyKinds: ['gun'] },
        { id: 'pilot', fighters: ['f301'] },
        { id: 'gear', equipment: ['e2002'] },
        { id: 'wild', fighters: ['-1'], equipment: ['-1'] }
      ],
      3
    )
    d.offer = 9
    d.slots = { main: 1 }
    const settings = { ...run, fighter: 'f101', equipment: ['e2001'] }
    const first = draftTrace(d, settings)
    expect(first.current!.offer.slice().sort()).toEqual(['bad', 'base', 'other', 'wild'])
    expect(first.current!.filtered).toEqual([
      { id: 'next', reason: 'kind' },
      { id: 'pro', reason: 'requires' },
      { id: 'passive', reason: 'locked' },
      { id: 'pilot', reason: 'fighter' },
      { id: 'gear', reason: 'equipment' }
    ])
    const pick = { refresh: 0, selected: ['base'] }
    const second = draftTrace(d, settings, [pick])
    expect(second.current!.offer.slice().sort()).toEqual(['next', 'passive', 'wild'])
    expect(second.current!.filtered).toEqual(
      expect.arrayContaining([
        { id: 'base', reason: 'limit' },
        { id: 'other', reason: 'slot' },
        { id: 'bad', reason: 'excludes' }
      ])
    )
    const third = draftTrace(d, settings, [pick, { refresh: 0, selected: ['next'] }])
    expect(third.current!.offer).toContain('pro')
    expect(third.steps.map((s) => s.effects.atk)).toEqual([2, 5])
    expect(third.effects).toEqual({ atk: 5 })
    expect(() => draftTrace(d, run, [pick])).toThrow(/Unavailable/)
  })

  it('requires legal M-picks, avoiding an unfinishable high-ranked choice and symmetric conflicts', () => {
    const d = fixture([
      { id: 'a', rank: 10, excludes: ['b', 'c'] },
      { id: 'b', slot: 'main' },
      { id: 'c', slot: 'sub' }
    ])
    d.take = 2
    const t = draftTrace(d, run)
    expect(canPick(d, t, [], 'a')).toBe(false)
    expect(canPick(d, t, ['b'], 'c')).toBe(true)
    expect(canPick(d, t, ['b'], 'b')).toBe(false)
    expect(autoDraft(d, run, 'priority').selected.slice().sort()).toEqual(['b', 'c'])
    for (const selected of [['b'], ['b', 'a'], ['b', 'b'], ['b', 'c', 'a']])
      expect(() => draftTrace(d, run, [{ refresh: 0, selected }])).toThrow(/pick/)
    expect(draftTrace(d, run, [{ refresh: 0, selected: [] }]).skipped).toBe(1)
    d.cards[2]!.slot = 'main'
    d.slots = { main: 1 }
    expect(autoDraft(d, run, 'priority').skipped).toBe(1)
    expect(() => draftTrace(d, run, [{ refresh: 0, selected: ['b', 'c'] }])).toThrow(/conflicting/)
  })

  it('supports smaller offers, explicit skips, empty rounds, repeat limits and zero-based subranges', () => {
    const d = fixture([{ id: 'one', limit: 2, effects: { hp: 10 } }], 5)
    d.take = 3
    const r = autoDraft(d, { ...run, start: 1, rounds: 3 }, 'priority')
    expect(r.steps.map((s) => [s.index, s.required, s.selected])).toEqual([
      [1, 1, ['one']],
      [2, 1, ['one']],
      [3, 0, []]
    ])
    expect(r.effects).toEqual({ hp: 20 })
    expect(r.skipped).toBe(1)
    expect(() => draftTrace(d, { ...run, start: 3, rounds: 3 })).toThrow(/range/)
    expect(() => draftTrace(d, { ...run, pool: 'missing' })).toThrow(/pool/)
    expect(() => simulateDraft(d, run, ['random'], 0)).toThrow(/sample/)
  })

  it('rejects malformed filter and replay values at the worker boundary', () => {
    const d = fixture([{ id: 'one', equipment: ['e'] }])
    for (const patch of [
      { equipment: 'e2001' },
      { fighter: 101 },
      { refresh: 'tag' },
      { refresh: 'target' },
      { refresh: 'bogus' },
      { start: null }
    ])
      expect(() => draftTrace(d, { ...run, ...patch } as DraftRun)).toThrow()
    expect(() => draftTrace(d, run, [null!])).toThrow(/move/)
    expect(() => draftTrace(d, run, [{ refresh: undefined!, selected: [] }])).toThrow(/refresh/)
    expect(() => simulateDraft(d, run, ['tag', 'tag'], 1)).toThrow(/policies/)
  })
})

describe('refresh and matched-seed simulations', () => {
  function refreshFixture() {
    const d = fixture(
      [
        { id: 'x', limit: 5, effects: { hp: 2 } },
        { id: 'y', tags: ['buff'], limit: 5, effects: { atk: 5 } }
      ],
      3
    )
    d.groups = { base: [['x', 1]], extra: [['y', 1]] }
    d.pools.pool = d.pools.pool!.map(() => ({ group: 'base', refreshGroup: 'extra' }))
    d.budget = 1
    return d
  }

  it('charges refreshes even when skipping, supports separate refresh groups and rejects overspending', () => {
    const d = refreshFixture()
    const t = draftTrace(d, run, [], 1)
    expect(t.current).toMatchObject({
      group: 'extra',
      offer: ['y'],
      history: [['x']],
      remaining: 0,
      canRefresh: false
    })
    const skip = { refresh: 1, selected: [] }
    expect(draftTrace(d, run, [skip])).toMatchObject({
      spent: 1,
      refreshes: 1,
      skipped: 1,
      current: { canRefresh: false }
    })
    expect(() => draftTrace(d, run, [skip], 1)).toThrow(/budget/)
    expect(() => draftTrace(d, run, [], 2)).toThrow(/refresh/)
    const r = autoDraft(d, { ...run, target: 'y', refresh: 'target' }, 'random')
    expect(r.selected).toEqual(['y', 'x', 'x'])
    expect(draftTrace(d, { ...run, target: 'y' }, r.steps)).toEqual(r)
    expect(autoDraft(d, { ...run, target: 'y' }, 'priority').refreshes).toBe(0)
  })

  it('respects integer budgets while allowing rounding of fractional refresh prices', () => {
    const d = refreshFixture()
    d.budget = 0.3
    d.cost = 0.1
    const t = autoDraft(d, { ...run, tag: 'buff', refresh: 'tag' }, 'priority')
    expect(t).toMatchObject({ refreshes: 3, remaining: 0, spent: 0.3 })
    d.budget = Number.MAX_SAFE_INTEGER - 1
    d.cost = Number.MAX_SAFE_INTEGER
    expect(draftTrace(d, run).current!.canRefresh).toBe(false)
    expect(() => draftTrace(d, run, [], 1)).toThrow(/budget/)
  })

  it('breaks ties by rank when a tag is absent, including missing tags arrays', () => {
    const d = fixture([{ id: 'a' }, { id: 'b' }, { id: 'c', tags: ['other'] }])
    const last = draftTrace(d, run).current!.offer.at(-1)!
    d.cards.find((c) => c.id === last)!.rank = 100
    expect(autoDraft(d, { ...run, tag: 'rare' }, 'tag').selected).toEqual([last])
  })

  it('separates per-run occurrence from counts and includes discarded offers in conversions', () => {
    const d = refreshFixture()
    const seen: string[] = []
    const progress: number[] = []
    const options = { ...run, target: 'y', tag: 'buff', refresh: 'tag' as const }
    const reports = simulateDraft(
      d,
      options,
      ['priority', 'tag'],
      32,
      (n) => progress.push(n),
      (p, i, effects) => seen.push([p, i, effects.atk, effects.hp].join('/'))
    )
    expect(progress.at(-1)).toBe(64)
    expect(seen[0]).toBe('priority/0/5/4')
    expect(seen.at(-1)).toBe('tag/31/5/4')
    for (const report of reports) {
      expect(report).toMatchObject({
        runs: 32,
        targetRate: 1,
        targetHits: 32,
        meanPicks: 3,
        meanSkipped: 0,
        meanRefreshes: 1,
        meanSpent: 1,
        effects: { hp: 4, atk: 5 }
      })
      expect(report.cards[0]).toMatchObject({
        offers: 96,
        picks: 64,
        together: 32,
        appearanceRate: 1,
        pickRate: 1,
        conversion: 2 / 3
      })
    }
  })

  it('samples by weight without replacement, skips generic zeroes and uses tag before rank', () => {
    const d = fixture([
      { id: 'a', tags: ['rare'] },
      { id: 'b', rank: 10 },
      { id: 'zero', rank: 100 }
    ])
    d.groups.g = [
      ['a', 1],
      ['b', 3],
      ['zero', 0]
    ]
    expect(autoDraft(d, run, 'priority').selected).toEqual(['b'])
    expect(autoDraft(d, { ...run, tag: 'rare' }, 'tag').selected).toEqual(['a'])
    d.offer = 1
    const saved = JSON.stringify(d)
    const [r] = simulateDraft(d, run, ['priority'], 2048)
    expect(r!.cards[1]!.pickRate).toBeGreaterThan(0.7)
    expect(r!.cards[1]!.pickRate).toBeLessThan(0.8)
    expect(r!.cards[2]!.offers).toBe(0)
    expect(r!.cards[2]!.conversion).toBeUndefined()
    expect(simulateDraft(d, run, ['priority'], 2048)).toEqual([r])
    expect(JSON.stringify(d)).toBe(saved)
  })
})

describe('battle level-up drafts', () => {
  it.each(['priority', 'random', 'tag'] as const)(
    'matches the %s policy across independent battles and variable stopping levels',
    (policy) => {
      const d = fixture(
        [
          { id: 'x', limit: 6, rank: 5, effects: { hp: 3 } },
          { id: 'y', limit: 6, tags: ['damage'], effects: { atk: 4 } },
          { id: 'z', limit: 6, rank: 20 },
          { id: 'blocked', fighters: ['f999'] }
        ],
        6
      )
      d.offer = d.take = 2
      d.groups.base = [
        ['x', 1],
        ['blocked', 1]
      ]
      for (const step of d.pools.pool!) {
        step.group = 'base'
        step.refreshGroup = 'g'
      }
      const options = { ...run, refresh: 'tag' as const, tag: 'damage', target: 'y' }
      const prepare = prepareDraftSession(d, options, policy)
      const first = prepare(42)
      const second = prepare(2026)
      expect(first.trace).toMatchObject({ selected: [], remaining: 3, hit: false })
      expect(first.pick(2)).toMatchObject({ index: 0, level: 2, history: [['x']], spent: 1 })
      expect(first.pick(2)).toBeUndefined()
      expect(second.trace.steps).toHaveLength(0)
      for (let level = 2; level < 8; level++) {
        const step = second.pick(level)!
        expect(step).toBe(second.trace.steps[level - 2])
        expect(step.filtered).toEqual([])
      }
      expect(second.pick(8)).toBeUndefined()
      first.pick(3)
      for (const session of [first, second]) {
        const expected = autoDraft(
          d,
          { ...options, seed: session.trace.seed, rounds: session.trace.steps.length },
          policy
        )
        expect(session.trace).toEqual({
          ...expected,
          steps: expected.steps.map((step) => ({ ...step, filtered: [] }))
        })
      }
    }
  )

  it('matches only triggered levels in the selected range, without advancing RNG or inventory for missing events', () => {
    const d = fixture([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], 6)
    d.pools.pool![2]!.level = 5
    d.pools.pool![3]!.level = 7
    const options = { ...run, start: 1, rounds: 3 }
    const session = createDraftSession(d, options, 'random')
    for (const level of [2, 4, 5, 5, 6, 7, 8]) session.pick(level)
    expect(session.trace.steps.map((step) => [step.index, step.level])).toEqual([
      [2, 5],
      [3, 7]
    ])
    const expected = autoDraft(d, { ...run, start: 2, rounds: 2 }, 'random')
    expect(session.trace.selected).toEqual(expected.selected)
    expect(session.trace.steps.map((step) => step.offer)).toEqual(
      expected.steps.map((step) => step.offer)
    )
  })

  it('uses explicit levels before unnumbered rounds and records empty offers once', () => {
    const d = fixture([{ id: 'one' }])
    d.pools.pool = [{ group: 'g' }, { group: 'g', level: 2 }, { group: 'g' }]
    const session = createDraftSession(d, run, 'priority')
    expect(session.pick(2)).toMatchObject({ index: 1, level: 2, selected: ['one'] })
    expect(session.pick(2)).toBeUndefined()
    expect(session.pick(3)).toMatchObject({ index: 0, level: 3, selected: [], offer: [] })
    expect(session.pick(9)).toMatchObject({ index: 2, level: 9, selected: [] })
    expect(session.pick(10)).toBeUndefined()
    expect(session.trace.skipped).toBe(2)
  })

  it('rejects ambiguous explicit levels and invalid inputs before drawing', () => {
    const d = fixture([{ id: 'one' }], 2)
    const prepare = prepareDraftSession(d, run, 'priority')
    expect(() => prepare(NaN)).toThrow(/seed/)
    const session = prepare(run.seed)
    expect(() => session.pick(2.5)).toThrow(/level/)
    expect(session.trace.steps).toEqual([])
    d.pools.pool![1]!.level = 2
    expect(() => createDraftSession(d, run, 'random')).toThrow(/Duplicate/)
  })

  it('draws extra rewards at the same level without using another round, refresh or slot', () => {
    const d = fixture(
      [
        { id: 'main', slot: 'gun', rank: 5, effects: { atk: 1 } },
        { id: 'next', slot: 'gun', kind: 'main', requires: ['main'], effects: { atk: 2 } },
        { id: 'blocked', slot: 'gun' },
        { id: 'bonus', rank: 9, effects: { atk: 4 } },
        { id: 'last', requires: ['bonus'], effects: { atk: 8 } }
      ],
      2
    )
    d.slots = { gun: 1 }
    d.groups.g = [
      ['main', 1],
      ['next', 1],
      ['last', 1]
    ]
    d.groups.bonus = [
      ['main', 1],
      ['blocked', 1],
      ['bonus', 1],
      ['next', 1]
    ]
    d.surpriseGroups = { pool: 'bonus' }
    const prepare = prepareDraftSession(
      d,
      { ...run, refresh: 'target', target: 'bonus' },
      'priority'
    )
    const a = prepare(17)
    expect(a.pick(2)?.selected).toEqual(['main'])
    const extra = a.surprise(2, 'bonus')!
    expect(extra).toMatchObject({
      surprise: true,
      level: 2,
      group: 'bonus',
      required: 1,
      refresh: 0,
      canRefresh: false,
      selected: ['bonus']
    })
    expect(extra.offer.sort()).toEqual(['bonus', 'next'])
    expect(a.trace.hit).toBe(true)
    expect(a.pick(2)).toBeUndefined()
    expect(a.surprise(2, 'bonus')).toMatchObject({ offer: ['next'], selected: ['next'] })
    expect(a.surprise(2, 'bonus')).toMatchObject({ offer: [], selected: [], required: 0 })
    expect(a.pick(3)).toMatchObject({ index: 1, level: 3, offer: ['last'], selected: ['last'] })
    expect(a.trace).toMatchObject({
      selected: ['main', 'bonus', 'next', 'last'],
      effects: { atk: 15 },
      remaining: 3,
      skipped: 1
    })
    expect(prepare(17).pick(2)?.selected).toEqual(['main'])
  })

  it('uses a fixed two-for-one reward even in a four-for-two run and honors authored repeat limits', () => {
    const d = fixture([
      { id: 'one', limit: 2, rank: 10 },
      { id: 'two' },
      { id: 'three' },
      { id: 'four' }
    ])
    d.offer = 4
    d.take = 2
    d.groups.s = [
      ['one', 1],
      ['two', 1]
    ]
    const prepare = prepareDraftSession(d, run, 'priority')
    const a = prepare(run.seed)
    expect(a.surprise(1, 's')).toMatchObject({ selected: ['one'], required: 1 })
    expect(a.surprise(1, 's')?.selected).toEqual(['one'])
    expect(a.pick(2)?.offer).not.toContain('one')
    expect(a.trace.steps.at(-1)?.selected).toHaveLength(2)
    expect(() => prepare(1).surprise(1, 'missing')).toThrow(/group/)
    expect(() => prepare(2).surprise(-1, 's')).toThrow(/level/)
    const manual = prepareDraftSession(d, run, 'manual')(run.seed)
    expect(() => manual.surprise(1, 's', { selected: ['one'], refresh: 1 })).toThrow(/refresh/)
    expect(() => manual.surprise(1, 's', { selected: ['one', 'two'], refresh: 0 })).toThrow(
      /pick count/
    )
  })
})

describe('INTL skill stream parity', () => {
  it.each(['priority', 'random'] as const)(
    'matches progression.choose for %s, including all-zero remainders and unlocks',
    (policy) => {
      const cards: Card[] = Array.from({ length: 14 }, (_, i) => ({
        id: i + 1,
        kind: i === 7 ? 1 : i + 1,
        main: i !== 0 && i !== 7,
        locked: i === 1,
        need: [9],
        unlock: i === 0 ? [9] : [],
        fighter: i === 12 ? [202] : [-1],
        equip: i === 13 ? [2002] : [-1],
        level: 1,
        bonus: {},
        rank: i === 0 ? 10 : i % 3,
        power: 0,
        children: [],
        special: false
      }))
      const rows: [number, number][] = cards.map((c) => [c.id, c.id < 5 ? c.id : 0])
      const rules: Progression = {
        cards: Object.fromEntries(cards.map((c) => [c.id, c])),
        groups: { 1: rows },
        pools: { 1: { 1: 1 } },
        stages: { 1: { pool: 1, entry: 0, cap: {}, first: {} } },
        levels: [[0, 0, 0, 0, 0]],
        waveDrops: {},
        weights: {},
        drops: {},
        bodies: {}
      }
      const d = fixture(
        cards.map((c) => ({
          id: String(c.id),
          kind: String(c.kind),
          slot: c.main ? 'main' : 'sub',
          rank: c.rank,
          locked: c.locked,
          need: c.need.map(String),
          unlock: c.unlock.map(String),
          fighters: c.fighter.map((id) => (id === -1 ? '-1' : 'f' + id)),
          equipment: c.equip.map((id) => (id === -1 ? '-1' : 'e' + id))
        })),
        10
      )
      d.mode = 'intl'
      d.groups.g = rows.map(([id, w]) => [String(id), w])
      for (const seed of [1, 2, 3, 19, 2026, 0xffffffff]) {
        const p = createProgression(
          rules,
          1,
          { fighter: ['f101'], gear: ['e2001'] },
          createMxRng(seed),
          createMxRng(seed ^ 0x555)
        )
        const opts = { ...run, seed, fighter: 'f101', equipment: ['e2001'] }
        const t = autoDraft(d, opts, policy)
        const session = createDraftSession(d, opts, policy)
        for (const step of t.steps) {
          const expected = p.choose(policy)
          expect(step.offer).toEqual(expected?.offer.map(String) ?? [])
          expect(step.selected).toEqual(expected ? [String(expected.selected.id)] : [])
          expect(session.pick(step.level!)).toEqual({ ...step, filtered: [] })
        }
        expect(draftTrace(d, opts, t.steps)).toEqual(t)
      }
    }
  )
})
