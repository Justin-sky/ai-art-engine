import type { BuildDocument } from '../../src/shared/gameAssets/build/types'
import type { NumericalDocument } from '../../src/shared/gameAssets/simulation/types'

const list = <T>(size: number, fn: (i: number) => T) =>
  Array.from({ length: size }, (_, i) => fn(i))
const q = (id: string) => ({ id, name: id })
const family = (i: number) => 'family' + (i % 64)
const tag = (i: number) => 'set' + (i % 1024)

/** Synthetic data at the supported catalog limits. Keep the example's original combat mechanics. */
export function largeFixture(build: BuildDocument, numbers: NumericalDocument) {
  const doc: BuildDocument = {
    ...build,
    id: 'generated',
    title: 'Synthetic equipment catalog',
    active: 'plan0',
    budget: 80,
    slots: list(8, (i) => ({ ...q('slot' + i), min: 1, capacity: 1 })),
    components: list(4096, (i) => ({
      ...q('item' + i),
      tags: [family(i), ...list(11, (k) => tag(i + k * 17))],
      slots: ['slot' + (Math.floor(i / 64) % 8)],
      limit: 1,
      cost: 1 + (i % 10),
      effects: [{ target: build.attributes[i % 4]!.id, op: 'add', amount: 1 + (i % 3) }]
    })),
    archetypes: list(64, (i) => ({ ...q(family(i)), tags: [family(i)], match: 'any', min: 4 })),
    synergies: list(1024, (i) => ({
      ...q('bond' + i),
      tags: list(5, (j) => tag(i + j * 17)),
      members: i % 7 ? [] : ['item' + (1024 + i)],
      match: i % 2 ? 'all' : 'any',
      scope: i % 3 ? 'collection' : 'selected',
      stack: i % 5 ? 'highest' : 'all',
      tiers: [
        { count: 1, effects: [{ target: 'guard', op: 'add', amount: 0.01 }] },
        { count: 2, effects: [{ target: 'power', op: 'percent', amount: 'matched*0.8' }] },
        { count: 4, effects: [{ target: 'life', op: 'add', amount: 3, when: 'life>120' }] }
      ]
    })),
    loadouts: list(64, (i) => ({
      ...q('plan' + i),
      picks: Object.fromEntries(
        list(8, (s) => ['slot' + s, ['item' + (s * 64 + i + (i % 8) * 512)]])
      ),
      owned: list(8, (j) => 'item' + (3072 + i + j * 64))
    })),
    settings: { ...build.settings, runs: 4, limit: 4096 }
  }
  const numerical = structuredClone(numbers)
  numerical.tables.push({
    ...q('curve'),
    columns: [q('x'), q('y')],
    rows: list(50000, (x) => ({ x, y: x / 100 }))
  })
  // Both chains actually feed the damage step, so every matrix seat uses all 512 formulas.
  for (const side of ['A', 'B']) {
    const id = 'tuned' + side
    numerical.formulas.push({
      ...q(id + 0),
      formula: 'damage' + side + '*100',
      curve: { table: 'curve', x: 'x', y: 'y', mode: 'linear' }
    })
    for (let i = 1; i <= 253; i++)
      numerical.formulas.push({ ...q(id + i), formula: id + (i - 1) + '+0.001' })
    numerical.processes[0]!.steps[1]!.set['hit' + side] = 'round(' + id + '253*crit' + side + ')'
  }
  return { doc, numerical }
}
