import { describe, expect, it } from 'vitest'
import { blankBuild, BuildKernel } from '../src/shared/gameAssets/build/kernel'
import { networkRules, relatedRules } from '../src/shared/gameAssets/build/synergyNetwork'
import { activationPaths } from '../src/shared/gameAssets/build/activation'

function fixture() {
  const doc = blankBuild()
  doc.attributes = [
    { id: 'signal', name: 'Signal', value: 2 },
    { id: 'guard', name: 'Guard', value: 0 }
  ]
  doc.slots = [{ id: 'tray', name: 'Tray', capacity: 2, min: 1 }]
  doc.components = ['a', 'b', 'c', 'd'].map((id, i) => ({
    id,
    name: 'Item ' + id,
    tags: i < 2 ? ['pair'] : [],
    slots: ['tray'],
    cost: 1,
    limit: 1,
    effects: []
  }))
  doc.synergies = [
    {
      id: 'signal',
      name: 'Twin',
      tags: ['pair'],
      members: ['a'],
      match: 'all',
      scope: 'selected',
      stack: 'highest',
      tiers: [
        { count: 1, effects: [{ target: 'signal', op: 'multiply', amount: 2 }] },
        { count: 2, effects: [{ target: 'guard', op: 'add', amount: 42 }] }
      ]
    }
  ]
  doc.loadouts[0]!.picks = { tray: ['a'] }
  doc.score = 'signal+guard-spent'
  return doc
}

describe('synergy network', () => {
  it('indexes any/all tags in catalog order, keeps explicit members first and handles absent tags', () => {
    const d = fixture()
    d.components[0]!.tags.push('oak')
    d.components[2]!.tags = ['oak']
    const rule = d.synergies[0]!
    d.synergies = [
      { ...rule, id: 'union', match: 'any', members: ['d', 'b'], tags: ['oak', 'pair'] },
      { ...rule, id: 'intersect', members: ['c'], tags: ['pair', 'oak'] },
      { ...rule, id: 'missing', members: [], tags: ['pair', 'unknown'] },
      { ...rule, id: 'explicit', members: ['d', 'a'], tags: [] },
      { ...rule, id: 'unionAgain', match: 'any', members: [], tags: ['oak', 'pair'] }
    ]
    const k = new BuildKernel(d)
    expect([...k.membersFor('union')]).toEqual(['d', 'b', 'a', 'c'])
    expect([...k.membersFor('intersect')]).toEqual(['c', 'a'])
    expect(k.membersFor('missing').size).toBe(0)
    expect([...k.membersFor('explicit')]).toEqual(['d', 'a'])
    expect([...k.membersFor('unionAgain')]).toEqual(['a', 'b', 'c'])
  })
  it('handles a 4096-component dependency chain and identifies a cycle at its tail', () => {
    const d = blankBuild()
    d.components = Array.from({ length: 4096 }, (_, i) => ({
      id: 'c' + i,
      name: 'item',
      limit: 1,
      slots: [],
      tags: [],
      cost: 0,
      effects: [],
      requires: i < 4095 ? ['c' + (i + 1)] : []
    }))
    expect(new BuildKernel(d).components.size).toBe(4096)
    d.components[4095]!.requires = ['c4093']
    expect(() => new BuildKernel(d)).toThrow('Requirement cycle: c4093')
  })
  it('can inspect only a requested effect while applying all earlier effects', () => {
    const d = fixture()
    const target = d.synergies[0]!.tiers[0]!.effects[0]!
    d.components[0]!.effects = [{ target: 'signal', op: 'add', amount: 3 }]
    const seen: number[] = []
    const r = new BuildKernel(d).resolve(
      undefined,
      true,
      (_, values) => seen.push(values.signal!),
      new Set([target])
    )
    expect(seen).toEqual([5])
    expect(r.attributes.signal).toBe(10)
  })
  it('distinguishes targets on inactive tiers, skipped effects and applied effects', () => {
    const doc = fixture()
    const states = () => {
      const kernel = new BuildKernel(doc)
      const [row] = networkRules(kernel, kernel.resolve())
      return [...row!.targets.values()].map((t) => t.state)
    }
    expect(states()).toEqual(['applied', 'inactive'])
    doc.loadouts[0]!.picks.tray!.push('b')
    expect(states()).toEqual(['inactive', 'applied'])
    const rule = doc.synergies[0]!
    rule.tiers[1]!.effects[0]!.when = 0
    expect(states()).toEqual(['inactive', 'skipped'])
    rule.stack = 'all'
    expect(states()).toEqual(['applied', 'skipped'])
    rule.tiers[1]!.effects.push({ target: 'guard', op: 'add', amount: 0 })
    expect(states()).toEqual(['applied', 'applied'])
  })
  it('uses tag membership, explicit dependencies, reverse exclusions and exclusive groups', () => {
    const doc = fixture()
    const other = {
      ...doc.synergies[0]!,
      id: 'second',
      name: 'Second',
      members: ['a', 'c', 'd'],
      tags: []
    }
    doc.synergies.push(other)
    doc.components[1]!.requires = ['d']
    doc.components[2]!.excludes = ['b']
    const links = () => {
      const kernel = new BuildKernel(doc)
      const rows = networkRules(kernel, kernel.resolve())
      expect([...rows[0]!.members]).toEqual(['a', 'b'])
      return relatedRules(rows[0]!, rows, kernel.components)
    }
    expect(links()[0]).toMatchObject({
      shared: 'a',
      target: 'signal',
      requires: ['b', 'd'],
      conflict: ['b', 'c']
    })
    doc.components[2]!.excludes = []
    doc.components[0]!.exclusive = doc.components[2]!.exclusive = 'same'
    expect(links()[0]?.conflict).toEqual(['a', 'c'])
    other.scope = 'collection'
    expect(links()[0]?.conflict).toBeUndefined()
    expect(links()[0]?.requires).toBeUndefined()
  })
})

describe('local activation paths', () => {
  it('previews highest-tier changes with the real kernel and leaves the loadout untouched', () => {
    const doc = fixture()
    doc.loadouts[0]!.picks.tray!.push('c')
    const before = JSON.stringify(doc)
    const report = activationPaths({ doc, id: 'signal', threshold: 2 })
    expect(report.paths).toHaveLength(1)
    const result = report.paths[0]!
    expect(result).toMatchObject({
      steps: [{ slot: 'tray', remove: 'c', add: 'b' }],
      score: 42,
      cost: 2,
      attributes: { signal: 2, guard: 42 },
      tiers: [{ id: 'signal', before: [1], after: [2] }]
    })
    const actual = new BuildKernel(doc).resolve(result.plan)
    expect(actual.score).toBe(result.score)
    expect(actual.issues).toEqual([])
    expect(JSON.stringify(doc)).toBe(before)
    doc.settings.locked = ['tray']
    expect(activationPaths({ doc, id: 'signal', threshold: 2 }).paths).toEqual([])
  })
  it('adds prerequisites, checks budget and exclusions, and respects a requested member', () => {
    const doc = fixture()
    doc.components[1]!.requires = ['d']
    doc.slots[0]!.capacity = 3
    const run = () => activationPaths({ doc, id: 'signal', threshold: 2, member: 'b' })
    expect(run().paths[0]?.plan.picks.tray).toEqual(['a', 'b', 'd'])
    doc.budget = 2
    expect(run().blocked['issue.budget']).toBe(1)
    doc.components[3]!.excludes = ['a']
    expect(run().blocked['issue.excludes']).toBe(1)
    expect(run().paths).toEqual([])
  })
  it('handles multiple additions, copy limits and truncated searches', () => {
    const doc = fixture()
    doc.loadouts[0]!.picks.tray = []
    doc.synergies[0]!.duplicates = true
    doc.components[0]!.limit = 2
    const run = () => activationPaths({ doc, id: 'signal', threshold: 2 })
    expect(run().paths.map((p) => p.plan.picks.tray)).toEqual([
      ['a', 'a'],
      ['a', 'b']
    ])
    doc.settings.limit = 1
    expect(run()).toMatchObject({ truncated: true, checked: 1 })
  })
  it('completes a collection with no slot changes, costs or owned item effects', () => {
    const doc = fixture()
    doc.synergies[0]!.scope = 'collection'
    doc.components[1]!.collectionOnly = true
    doc.components[1]!.effects = [{ target: 'signal', op: 'add', amount: 1000 }]
    doc.settings.locked = ['tray']
    const report = activationPaths({ doc, id: 'signal', threshold: 2, member: 'b' })
    expect(report.paths[0]).toMatchObject({
      plan: { owned: ['b'], picks: { tray: ['a'] } },
      steps: [{ add: 'b' }],
      score: 43,
      cost: 1,
      attributes: { signal: 2, guard: 42 }
    })
    expect(doc.loadouts[0]!.owned).toBeUndefined()
  })
})
