import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createAnalysis } from '../src/shared/gameAssets/analysis/project'
import { recognizeGame } from '../src/shared/gameAssets/analysis/catalog'
import type { DataBlock, TableData } from '../src/shared/gameAssets/analysis/datasets'
import { intlLevels } from '../src/shared/gameAssets/intl/levels'
import { validateLevels } from '../src/shared/gameAssets/levels/validate'

function block(name: string, values: Record<string, number | string>[]): DataBlock {
  const fields = [...new Set(values.flatMap((r) => Object.keys(r)))]
  const rows: TableData['rows'] = values.map((r, i) => [
    String(r.id),
    i,
    Object.entries(r).flatMap(([k, v]) => [fields.indexOf(k), v])
  ])
  const data = Buffer.from(JSON.stringify({ fields, rows }))
  return {
    name,
    layer: 'config',
    source: 'Res/Config/INTL/' + name + '.txt',
    rows: rows.length,
    columns: fields.length,
    total: rows.reduce((n, r) => n + r[2].length / 2, 0),
    expanded: data.length,
    packed: gzipSync(data).toString('base64'),
    skipped: 0,
    strings: 0,
    flags: 0,
    formulas: 0,
    warning: '',
    sha: ''
  }
}

function project() {
  const datasets: DataBlock[] = [
    { ...block('stage_config', [{ id: 999 }]), layer: 'design' },
    block('stage_config', [
      {
        id: '10001',
        stageServerType: 1,
        waveCount: 2,
        'waveId[1]': 12,
        'waveId[0]': 11,
        prevID: 0,
        recommendCombatPower: 700,
        'runConsume.itemType': 2,
        'runConsume.itemCount': 5
      },
      {
        id: 30001,
        stageServerType: 9,
        waveCount: 1,
        'waveId[0]': 12,
        prevID: 10001,
        waveCount_v141: 2
      },
      { id: 10002, stageServerType: 1, waveCount: 1, 'waveId[0]': 13 }
    ]),
    block('stage_wave_config', [
      { id: 11, unitsLevel: 1, 'batchTrigger[0].groupID': 14 },
      {
        id: 12,
        unitsLevel: 3,
        waveType: 2,
        'waveDropIds[0]': 450,
        'batchTrigger[1].groupID': 15,
        'batchTrigger[1].weightGroup': 2,
        'batchTrigger[0].groupID': 14,
        'batchTrigger[0].weightGroup': 1,
        'batchTrigger[0].time': 0,
        'eBatchTrigger[0].groupID': 499
      }
    ]),
    block('batch_group_config', [
      { id: 14, 'batchIDs[1]': 16, 'batchTime[1]': 3, 'batchIDs[0]': 17, 'batchTime[0]': 0 },
      { id: 15, 'batchIDs[0]': 16 }
    ]),
    block('batch_factory', [
      { id: 16, unitCount: 5, interval: 0.5 },
      { id: 17, unitCount: 1, interval: 0 }
    ]),
    block('stage_rewards', [
      { id: 1, stageId: 10001, waveId: 12, 'rewards[0].itemType': 25, 'rewards[0].itemCount': 1 }
    ])
  ]
  const part = {
    stageId: 10001,
    waveId: 12,
    groupId: 14,
    batchId: 17,
    propertyId: 44,
    level: 3,
    recommendCombatPower: 700,
    enemyHp: 123,
    enemyAtk: 4,
    enemyDef: 0,
    enemyElementType: 2
  }
  const tables = [
    { id: 'flightCampaign', rows: [part] },
    { id: 'flightThresholds', rows: [{ stageId: 10001, threshold: 400 }] },
    { id: 'flightBench', rows: [{ stageId: 10001, contacts: 15 }] }
  ]
  const p = createAnalysis(recognizeGame('Test', 'en'), 'en')
  p.datasets = datasets
  p.numerical.tables = tables.map(({ id, rows }) => ({
    id,
    name: id,
    columns: Object.keys(rows[0]!).map((id) => ({ id, name: id })),
    rows
  }))
  return p
}

describe('INTL stage configuration', () => {
  it('joins ordered candidates, batches and per-stage rewards without summing alternatives', async () => {
    const data = await intlLevels(project())
    validateLevels(data)
    expect(data.levels).toHaveLength(3)
    const [campaign, other, gap] = data.levels
    expect(campaign).toMatchObject({
      id: '10001',
      chapter: 'Campaign',
      cost: 'item 2 × 5',
      power: 700,
      requires: [],
      threshold: 400,
      hp: 123,
      attack: 4,
      defense: 0,
      trial: { kind: 'part', property: 44, element: 2, contacts: 15 }
    })
    expect(campaign!.events!.map((e) => e.id)).toEqual(['11', '12'])
    expect(campaign!.events![1]).toMatchObject({
      level: 3,
      rewards: ['item 25 × 1'],
      drops: ['450'],
      groups: [
        {
          id: '14',
          time: 0,
          weightGroup: '1',
          batches: [
            { id: '17', time: 0, count: 1, interval: 0 },
            { id: '16', time: 3, count: 5, interval: 0.5 }
          ]
        },
        { id: '15', weightGroup: '2', batches: [{ id: '16' }] }
      ]
    })
    expect(other!.requires).toEqual(['10001'])
    expect(other!.chapter).not.toBe(campaign!.chapter)
    expect(other!.events![0]!.rewards).toBeUndefined()
    expect(other!.warnings!.join(' ')).toContain('waveCount_v141')
    expect(gap!.events![0]!.id).toBe('13')
    expect(gap!.hp).toBeUndefined()
    expect(gap!.warnings!.join(' ')).toContain('stage_wave_config [13]')
    expect(data.notes!.join(' ')).toContain('1 repeated references')
  })

  it('rejects a mismatched representative part and reports incomplete references', async () => {
    const p = project()
    p.numerical.tables[0]!.rows[0]!.batchId = 16
    const data = await intlLevels(p)
    expect(data!.levels[0]!.trial).toBeUndefined()
    expect(data!.levels[0]!.warnings!.join(' ')).toContain('flightCampaign')
    p.datasets = p.datasets!.filter((d) => d.name !== 'batch_factory')
    const incomplete = await intlLevels(p)
    expect(incomplete!.levels[0]!.warnings!.join(' ')).toContain('batch_factory [17]')
    expect(incomplete!.levels[0]!.events![0]!.groups![0]!.batches[0]!.count).toBeUndefined()
  })

  it('supports a campaign-only snapshot without fabricating preceding waves', async () => {
    const p = project()
    delete p.datasets
    const data = await intlLevels(p)
    validateLevels(data)
    expect(data.levels).toHaveLength(1)
    expect(data.levels[0]!.events).toHaveLength(1)
    expect(data.levels[0]!.trial).toMatchObject({ kind: 'part', property: 44 })
    expect(data.levels[0]!.waveCount).toBeUndefined()
    expect(data.notes![0]).toContain('Only representative final waves')
  })

  it('leaves unrelated projects for the generic importer', async () => {
    const p = project()
    p.numerical.tables = []
    expect((await intlLevels(p))!.levels).toHaveLength(3)
    p.datasets!.forEach((d) => (d.source = 'Other/' + d.name + '.txt'))
    expect(await intlLevels(p)).toBeUndefined()
    p.datasets = [block('stage_config', [{ id: 1 }])]
    expect(await intlLevels(p)).toBeUndefined()
  })
})
