import { describe, expect, it } from 'vitest'
import { analyzeBuild } from '../src/shared/gameAssets/build/analyze'
import {
  analyzeArchetypes,
  classifyLoadout,
  classifyLoadouts,
  comparableArchetypes
} from '../src/shared/gameAssets/build/archetypes'
import { blankBuild, parseBuild } from '../src/shared/gameAssets/build/kernel'
import { blankNumerical } from '../src/shared/gameAssets/simulation/numeric'

function fixture() {
  const d = blankBuild('Test')
  d.attributes = [{ id: 'signal', name: 'Signal', value: 0 }]
  d.score = 'signal'
  d.slots = [{ id: 'slot', name: 'Slot', min: 1, capacity: 2 }]
  d.components = ['a', 'b', 'c', 'd'].map((id, i) => ({
    id,
    name: id,
    cost: 0,
    limit: 2,
    tags: [['red', 'rare'], ['red'], ['blue', 'rare'], []][i]!,
    slots: [],
    effects: [{ target: 'signal', op: 'add', amount: [3, 1, 1, 10][i]! }]
  }))
  d.archetypes = [
    { id: 'red', name: 'Red', tags: ['red'], match: 'any', min: 1 },
    { id: 'blue', name: 'Blue', tags: ['blue', 'rare'], match: 'all', min: 1 },
    { id: 'custom', name: 'Custom', tags: [], match: 'all', min: 1 }
  ]
  d.loadouts = d.components.map(({ id }) => ({ id, name: id, picks: { slot: [id] } }))
  d.active = 'a'
  d.settings.runs = 2
  d.bindings = {
    self: { left: 'signal' },
    other: { right: 'signal' },
    process: 'compare',
    draw: 'left == right'
  }
  const n = blankNumerical()
  n.inputs = ['left', 'right'].map((id) => ({ id, name: id, value: 0 }))
  n.processes = [
    {
      id: 'compare',
      name: 'Compare',
      maxIterations: 1,
      locals: [],
      steps: [],
      until: 1,
      success: 'left > right'
    }
  ]
  return { d, n }
}

describe('custom loadout archetypes', () => {
  it('leaves existing documents unchanged and validates optional rules and references', () => {
    const legacy = blankBuild()
    expect(parseBuild(JSON.stringify(legacy))).toEqual(legacy)
    expect(analyzeBuild(legacy)).not.toHaveProperty('archetypes')
    expect(classifyLoadout(legacy, legacy.loadouts[0]!)).toBeUndefined()
    const { d } = fixture()
    const rule = d.archetypes![0]!
    expect(() => parseBuild({ ...d, archetypes: [rule, rule] })).toThrow('duplicate archetype')
    for (const input of [{ min: 0 }, { min: 129 }, { match: 'none' }, { tags: ['a', 'a'] }])
      expect(() => parseBuild({ ...d, archetypes: [{ ...rule, ...input }] })).toThrow()
    d.loadouts[0]!.archetype = 'missing'
    expect(() => parseBuild(d)).toThrow('Unknown archetype')
  })

  it('uses distinct equipped components, per-component tag conjunctions and rule priority', () => {
    const { d } = fixture()
    d.archetypes!.unshift({ id: 'both', name: 'Both', tags: ['red', 'rare'], match: 'any', min: 2 })
    d.archetypes!.push({ id: 'one', name: 'One', tags: ['red', 'rare'], match: 'all', min: 1 })
    const p = d.loadouts[0]!
    p.picks.slot = ['b', 'b']
    p.owned = ['a']
    expect(classifyLoadouts(d)[0]!.candidates.map((r) => r.id)).toEqual(['red'])
    p.picks.slot = ['b', 'c']
    const result = classifyLoadouts(d)[0]!
    expect(result.candidates.map((r) => r.id)).toEqual(['both', 'red', 'blue'])
    expect(result.assignment?.id).toBe('both')
    d.archetypes!.reverse()
    expect(classifyLoadout(d, p)?.id).toBe('blue')
    p.archetype = 'custom'
    expect(classifyLoadout(d, p)).toEqual({ id: 'custom', name: 'Custom', manual: true })
    expect(classifyLoadout(d, d.loadouts[3]!)).toBeUndefined()
  })

  it('derives game-weighted points from actual mirrored outcomes, excluding invalid, internal and unassigned games', () => {
    const { d, n } = fixture()
    d.loadouts.push({ id: 'invalid', name: 'Invalid', picks: {}, archetype: 'red' })
    const doc = JSON.stringify(d)
    const report = analyzeBuild(d, { numerical: n })
    expect(JSON.stringify(d)).toBe(doc)
    const snapshot = report.archetypes!
    expect(snapshot.unassigned).toEqual(['d'])
    expect(snapshot.rows[0]).toMatchObject({
      members: ['a', 'b', 'invalid'],
      valid: ['a', 'b'],
      meanScore: 2,
      wins: 4,
      draws: 4,
      losses: 0,
      games: 8,
      points: 0.75,
      opponents: [{ id: 'blue', points: 0.75, games: 8 }]
    })
    expect(snapshot.rows[1]).toMatchObject({ wins: 0, draws: 4, losses: 4, games: 8, points: 0.25 })
    expect(snapshot.rows[2]!.points).toBeUndefined()
    expect(snapshot.rows[2]!.meanScore).toBeUndefined()
    expect(analyzeArchetypes(d).rows[0]!.members).toHaveLength(3)
    const noMatrix = analyzeBuild(d, { matrix: false })
    expect(noMatrix.archetypes!.rows[0]!.games).toBe(0)
    expect(noMatrix.archetypes!.rows[0]!.points).toBeUndefined()
  })

  it('freezes baseline membership and rejects incompatible samples, run counts and seeds', () => {
    const { d, n } = fixture()
    const run = () => analyzeBuild(d, { numerical: n })
    const baseline = run()
    d.revision = '2'
    d.components[1]!.effects[0]!.amount = 5
    d.loadouts.reverse()
    expect(comparableArchetypes(run(), baseline)).toBe(true)
    expect(baseline.archetypes!.revision).toBe('1')
    expect(baseline.archetypes!.rows[0]!.points).toBe(0.75)
    expect(run().archetypes!.rows[0]!.points).toBe(1)
    expect(comparableArchetypes({ ...run(), seed: 7 }, baseline)).toBe(false)
    expect(comparableArchetypes({ ...run(), runs: 10 }, baseline)).toBe(false)
    d.loadouts.find((p) => p.id === 'b')!.archetype = 'blue'
    expect(comparableArchetypes(run(), baseline)).toBe(false)
    expect(baseline.archetypes!.rows[0]!.members).toEqual(['a', 'b'])
  })
})
