import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { recognizeGame } from '../src/shared/gameAssets/analysis/catalog'
import type { DataBlock, TableData } from '../src/shared/gameAssets/analysis/datasets'
import { createAnalysis } from '../src/shared/gameAssets/analysis/project'
import { intlDraft, restoreIntlSurprises } from '../src/shared/gameAssets/intl/draft'
import { autoDraft, draftTrace } from '../src/shared/gameAssets/draft/kernel'
import type { IntlData } from '../src/shared/gameAssets/intl/model'
import {
  type Card,
  createProgression,
  type Progression
} from '../src/shared/gameAssets/intl/progression'
import { createMxRng } from '../src/shared/gameAssets/machinationsV2'

function block(name: string, data: Record<string, string | number>[]): DataBlock {
  const fields = [...new Set(data.flatMap((r) => Object.keys(r)))]
  const rows: TableData['rows'] = data.map((r, i) => [
    String(r.id),
    i,
    Object.entries(r).flatMap(([key, v]) => [fields.indexOf(key), v])
  ])
  const raw = Buffer.from(JSON.stringify({ fields, rows }))
  return {
    name,
    source: 'Res/Config/INTL/' + name + '.txt',
    layer: 'config',
    sha: '',
    flags: 0,
    rows: rows.length,
    columns: fields.length,
    total: rows.reduce((s, r) => s + r[2].length / 2, 0),
    skipped: 0,
    strings: 0,
    formulas: 0,
    warning: '',
    expanded: raw.length,
    packed: gzipSync(raw).toString('base64')
  }
}

function project() {
  const p = createAnalysis(recognizeGame('Example', 'en'), 'en')
  p.datasets = [
    { ...block('stage_config', [{ id: 10001, skillPool: 4 }]), layer: 'design' },
    block('stage_config', [
      { id: '10001', skillPool: 1002 },
      { id: 90001, skillPool: 1002 }
    ]),
    block('stage_level_config', [
      { id: 1002, expMax: 150 },
      { id: 1001, expMax: 100 },
      { id: 1003, expMax: 0 }
    ]),
    block('battle_skill_pool', [
      {
        id: 1002,
        normalGroup: 91,
        afterAdsGroup: 92,
        'waveRestraint[2].groupId': 106,
        'waveRestraint[2].level': 3,
        'waveRestraint[1].groupId': 105,
        'waveRestraint[1].level': 2
      }
    ]),
    block('battle_skill_def', [
      {
        id: '11',
        kindId: 1,
        primary: 1,
        level: 1,
        recommendedWeight: 40,
        'canUseFighterIds[0]': 101,
        'canUseEquipIds[0]': 2001,
        'childSkillIds[0]': 30,
        'attrs2[0].battleAttrTarget': 999,
        'attrs2[0].battleAttrs[0].critDamage': 0.1,
        'attrs2[1].battleAttrTarget': 20,
        'attrs2[1].battleAttrs[0].atkP': 20
      },
      {
        id: 12,
        kindId: 1,
        primary: 1,
        level: 2,
        'canUseFighterIds[0]': -1,
        'canUseEquipIds[0]': -1
      },
      { id: 20, kindId: 2, primary: 2, level: 1, 'unlockEPs[0]': 0 },
      {
        id: 30,
        'attrs2[0].battleAttrTarget': 999,
        'attrs2[0].battleAttrs[0].critDamage': 0.4,
        'items[0].itemType': 16,
        'items[0].itemCount': 500
      }
    ]),
    block('battle_card_conf', [
      { id: 3, group: 105, skillId: 11, weight: 3000 },
      { id: 1, group: 105, skillId: 12, weight: 10000 },
      { id: 2, group: 106, skillId: 20, weight: 0 }
    ])
  ]
  return p
}

describe('INTL skill offers', () => {
  it('preserves per-pool surprise groups, including those not used by upgrades', async () => {
    const p = project()
    const pools = p.datasets!.find((t) => t.name === 'battle_skill_pool')!
    Object.assign(
      pools,
      block('battle_skill_pool', [
        {
          id: 1002,
          envGroup: 77,
          'waveRestraint[1].level': 2,
          'waveRestraint[1].groupId': 105,
          'waveRestraint[2].level': 3,
          'waveRestraint[2].groupId': 105
        }
      ])
    )
    const cards = p.datasets!.find((t) => t.name === 'battle_card_conf')!
    Object.assign(
      cards,
      block('battle_card_conf', [
        { id: 1, group: 105, skillId: 11, weight: 7 },
        { id: 2, group: 77, skillId: 20, weight: 11 }
      ])
    )
    const d = (await intlDraft(p))!
    expect(d.surpriseGroups).toEqual({ 1002: '77' })
    expect(d.groups['77']).toEqual([['20', 11]])
    const rules = {
      pools: { 1002: { 2: 105, 3: 105 } },
      groups: { 105: [[11, 5]] },
      cards: { 11: { kind: 1, id: 11 }, 20: { kind: 2, id: 20 } }
    } as unknown as Progression
    const old = structuredClone(rules)
    restoreIntlSurprises(rules, p.datasets!)
    expect(rules.envGroups).toEqual({ 1002: 77 })
    expect(rules.groups).toEqual({ 105: [[11, 5]], 77: [[20, 11]] })
    rules.envGroups![1002] = 105
    restoreIntlSurprises(rules, p.datasets!)
    expect(rules.envGroups).toEqual({ 1002: 105 })
    cards.packed = 'broken'
    restoreIntlSurprises(old, p.datasets!)
    expect(old.envGroups).toBeUndefined()
    expect(old.groups).toEqual({ 105: [[11, 5]] })
  })

  it('validates envGroup against real selectable groups in table-only projects', async () => {
    const p = project()
    const b = p.datasets!.find((t) => t.name === 'battle_skill_pool')!
    Object.assign(
      b,
      block('battle_skill_pool', [
        {
          id: 1002,
          envGroup: 77,
          'waveRestraint[1].level': 2,
          'waveRestraint[1].groupId': 105,
          'waveRestraint[2].level': 3,
          'waveRestraint[2].groupId': 106
        }
      ])
    )
    await expect(intlDraft(p)).rejects.toThrow(/Unknown group/)
  })
  it('uses configured level transitions, explicit stage pools and global direct-child effects', async () => {
    const d = (await intlDraft(project()))!
    expect(d.stagePools).toEqual({ 10001: '1002', 90001: '1002' })
    expect(d.defaultPool).toBeUndefined()
    expect(d.pools['1002']).toEqual([
      { level: 2, xp: 100, group: '105' },
      { level: 3, xp: 150, group: '106' }
    ])
    expect(d.groups['105']).toEqual([
      ['11', 3000],
      ['12', 10000]
    ])
    expect(d.cards.map((c) => c.id)).toEqual(['11', '12', '20'])
    expect(d.cards[0]).toMatchObject({
      equipment: ['e2001'],
      fighters: ['f101'],
      slot: 'main',
      rank: 40,
      effects: { critDmg: 0.5, power: 500 },
      partial: true
    })
    expect(d.cards[0]!.effects).not.toHaveProperty('atkP')
    expect(d.cards[2]).toMatchObject({ slot: 'sub', unlock: ['0'] })
    expect(d.notes!.join(' ')).toContain('isLocked')
  })

  it('respects loadouts before kind deduplication and keeps the all-zero fallback', async () => {
    const d = (await intlDraft(project()))!
    const run = { pool: '1002', seed: 2026, fighter: 'f101', equipment: ['e2001'] }
    const result = autoDraft(d, run, 'priority')
    expect(result.selected).toEqual(['11', '20'])
    expect(result.steps[0]!.filtered).toContainEqual({ id: '12', reason: 'kind' })
    expect(draftTrace(d, { ...run, equipment: [] }).current!.offer).toEqual(['12'])
    expect(draftTrace(d, { ...run, fighter: 'f1' }).current!.offer).toEqual(['12'])
  })

  it('prefers compiled locks and reproduces the seeded progression draw stream', async () => {
    const p = project()
    delete p.datasets
    const make = (id: number, overrides: Partial<Card> = {}): Card => ({
      id,
      kind: id,
      level: 1,
      main: true,
      rank: id,
      locked: false,
      need: [],
      unlock: [],
      fighter: [],
      equip: [],
      bonus: {},
      power: 0,
      children: [],
      special: false,
      ...overrides
    })
    const rules: Progression = {
      levels: [
        [100, 0, 0, 0, 0],
        [100, 0, 0, 0, 0],
        [100, 0, 0, 0, 0],
        [0, 0, 0, 0, 0]
      ],
      stages: { 10001: { pool: 9, entry: 0, first: {}, cap: {} } },
      cards: {
        1: make(1, { locked: true, need: [0] }),
        2: make(2, { main: false, unlock: [0] }),
        3: make(3),
        4: make(4),
        5: make(5),
        6: make(6)
      },
      pools: { 9: { 2: 100, 3: 101, 4: 101 } },
      groups: {
        100: [
          [1, 10],
          [2, 1]
        ],
        101: [
          [1, 5],
          [2, 1],
          [3, 2],
          [4, 3],
          [5, 4],
          [6, 5]
        ]
      },
      waveDrops: {},
      weights: {},
      drops: {},
      bodies: {}
    }
    p.intl = { rules } as IntlData
    const d = (await intlDraft(p))!
    expect(d.stagePools).toEqual({ 10001: '9' })
    for (const policy of ['priority', 'random'] as const) {
      const seed = 2026
      const model = createProgression(
        rules,
        10001,
        {},
        createMxRng(seed ^ 0x427),
        createMxRng(seed ^ 0x555)
      )
      const trace = autoDraft(d, { pool: '9', seed }, policy)
      expect(trace.steps[0]!.filtered).toContainEqual({ id: '1', reason: 'locked' })
      expect(trace.steps[1]!.filtered).not.toContainEqual({ id: '1', reason: 'locked' })
      expect(trace.steps).toHaveLength(3)
      for (const step of trace.steps) {
        model.grant(36, 100)
        const choice = model.choose(policy)!
        expect(step.offer).toEqual(choice.offer.map(String))
        expect(step.selected).toEqual([String(choice.selected.id)])
      }
    }
  })

  it('extends compiled stages without changing campaign cards, groups, XP or unlock owners', async () => {
    const p = project()
    const card: Card = {
      id: 11,
      kind: 1,
      level: 1,
      main: true,
      locked: true,
      need: [2],
      unlock: [],
      fighter: [],
      equip: [],
      bonus: { atk: 99 },
      rank: 1,
      power: 0,
      children: [],
      special: false
    }
    const rules: Progression = {
      levels: [
        [200, 0, 0, 0, 0],
        [220, 0, 0, 0, 0],
        [0, 0, 0, 0, 0]
      ],
      stages: { 10001: { pool: 9, entry: 0, first: {}, cap: {} } },
      cards: {
        11: card,
        12: { ...card, id: 12, locked: false },
        20: { ...card, id: 20, kind: 2, main: false, locked: false, unlock: [2] }
      },
      pools: { 9: { 2: 105, 3: 105 } },
      groups: {
        105: [
          [11, 1],
          [20, 2]
        ]
      },
      waveDrops: {},
      weights: {},
      drops: {},
      bodies: {}
    }
    p.intl = { rules } as IntlData
    const baseline = (await intlDraft({ ...p, datasets: [] }))!
    const d = (await intlDraft(p))!
    expect(d.stagePools).toEqual({ 10001: '9', 90001: '1002' })
    expect(d.pools['1002']).toEqual([
      { level: 2, xp: 200, group: '105' },
      { level: 3, xp: 220, group: '106' }
    ])
    expect(d.groups['105']).toEqual(baseline.groups['105'])
    expect(d.cards).toEqual(baseline.cards)
    expect(d.cards[0]).toMatchObject({ locked: true, effects: { atk: 99 } })
    const run = { pool: '9', seed: 2026 }
    const trace = autoDraft(d, run, 'priority')
    expect(trace.selected).toEqual(['20', '11'])
    expect(trace).toEqual(autoDraft(baseline, run, 'priority'))
    expect(d.source).toContain('battle_skill_pool')

    p.datasets!.pop()
    p.datasets!.push(block('battle_card_conf', [{ id: 1, group: 106, skillId: 11, weight: -2 }]))
    const invalid = (await intlDraft(p))!
    expect(invalid.stagePools).toEqual(baseline.stagePools)
    expect(invalid.notes!.join(' ')).toContain('Only campaign rules')
    p.datasets!.at(-1)!.packed = 'broken'
    expect((await intlDraft(p))!.cards).toEqual(baseline.cards)
  })

  it('ignores incomplete sources and does not substitute another group for broken references', async () => {
    const p = project()
    p.datasets!.pop()
    expect(await intlDraft(p)).toBeUndefined()
    p.datasets!.push(block('battle_card_conf', [{ id: 1, group: 105, skillId: 11, weight: 1 }]))
    await expect(intlDraft(p)).rejects.toThrow('Missing skill group')
    delete p.datasets
    expect(await intlDraft(p)).toBeUndefined()
  })
})
