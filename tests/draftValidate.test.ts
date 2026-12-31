import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { autoDraft } from '../src/shared/gameAssets/draft/kernel'
import type { DraftConfig } from '../src/shared/gameAssets/draft/types'
import { parseDraft, validateDraft } from '../src/shared/gameAssets/draft/validate'

const raw = readFileSync('examples/game-build/choices.draft.json', 'utf8')
const example = () => parseDraft(raw)

describe('draft@1 configuration boundary', () => {
  it('imports, runs and round-trips the synthetic 4-pick-2 example', () => {
    const config = parseDraft('\uFEFF' + raw)
    expect(config).toMatchObject({ evidence: 'synthetic', offer: 4, take: 2 })
    const run = autoDraft(config, { seed: 2026, pool: 'cruise' }, 'priority')
    expect(run.steps).toHaveLength(4)
    expect(run.steps[0]?.offer).toHaveLength(4)
    expect(run.steps[0]?.selected).toHaveLength(2)
    expect(run.selected.includes('pierce') && run.selected.includes('spread')).toBe(false)
    expect(parseDraft(JSON.stringify(config))).toEqual(JSON.parse(raw))
  })
  it('rejects invalid rules and bounds round, slot and per-card limits', () => {
    const config = example()
    for (const patch of [
      { offer: 0 },
      { offer: 13 },
      { take: 5 },
      { take: 0.5 },
      { budget: -1 },
      { refreshes: 21 },
      { cost: Infinity },
      { name: '' },
      { schema: 'draft@2' },
      { mode: 'unknown' },
      { slots: { a: -1 } },
      { pools: { cruise: [] } },
      { pools: { cruise: Array(201).fill({ group: 'harbor' }) } }
    ])
      expect(() => validateDraft({ ...config, ...patch })).toThrow()
    config.cards[0]!.limit = 0
    expect(() => validateDraft(config)).toThrow(/limit/)
  })
  it('checks group, pool, kind and prerequisite references before simulation', () => {
    const edits: ((d: DraftConfig) => unknown)[] = [
      (d) => d.cards.push(d.cards[0]!),
      (d) => d.groups.harbor!.push(['pierce', 2]),
      (d) => d.groups.harbor!.push(['other', 1]),
      (d) => d.groups.harbor!.push(['guide', -1]),
      (d) => (d.defaultPool = 'other'),
      (d) => (d.stagePools = { '1': 'other' }),
      (d) => (d.surpriseGroups = { other: 'harbor' }),
      (d) => (d.surpriseGroups = { cruise: 'missing' }),
      (d) => (d.surpriseGroups = { cruise: 'constructor' }),
      (d) => (d.pools.cruise![1]!.refreshGroup = 'missing'),
      (d) => (d.pools.cruise![0]!.group = 'missing'),
      (d) => (d.cards[0]!.requires = ['pierce']),
      (d) => (d.cards[0]!.requires = ['spread']),
      (d) => (d.cards[0]!.excludes = ['other']),
      (d) => (d.cards[0]!.anyKinds = ['other']),
      (d) => (d.cards[0]!.effects = { hp: NaN }),
      (d) => (d.cards[0]!.tags = ['hp', 'hp'])
    ]
    for (const edit of edits) {
      const d = example()
      edit(d)
      expect(() => validateDraft(d)).toThrow()
    }
  })
  it('allows all-zero weights only for the INTL fallback', () => {
    const config = example()
    config.groups.harbor = [['pierce', 0]]
    expect(() => validateDraft(config)).toThrow(/weight/)
    config.mode = 'intl'
    expect(() => validateDraft(config)).not.toThrow()
  })
  it('does not accept prototype keys or unrecognized fields', () => {
    const config = example()
    config.cards[0]!.effects = JSON.parse('{"__proto__":2}')
    expect(() => parseDraft(JSON.stringify(config))).toThrow()
    expect(() => validateDraft({ ...example(), takeCount: 2 })).toThrow()
    expect(() => validateDraft({ ...example(), slots: { constructor: 1 } })).toThrow()
    expect(() => parseDraft('not JSON')).toThrow()
  })
})
