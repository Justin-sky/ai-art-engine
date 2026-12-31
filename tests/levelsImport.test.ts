import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { recognizeGame } from '../src/shared/gameAssets/analysis/catalog'
import { createAnalysis } from '../src/shared/gameAssets/analysis/project'
import { gridPath, inspectLevels } from '../src/shared/gameAssets/levels/analyze'
import { resolveLevels } from '../src/shared/gameAssets/levels/resolve'
import {
  datasetLevelTable,
  guessLevelColumns,
  mapLevelTable,
  numericLevelTable,
  parseLevelFile
} from '../src/shared/gameAssets/levels/importer'
import type { LevelSet } from '../src/shared/gameAssets/levels/types'

function readTable(name: string, source: string) {
  const table = parseLevelFile(name, source)
  if ('schema' in table) throw new Error('Expected unbound table')
  return table
}

describe('level import', () => {
  it('imports the synthetic branch fixture and diagnoses its intended power jump and sealed exit', () => {
    const file = 'examples/game-build/branch.levels.json'
    const sample = parseLevelFile(file, readFileSync(file, 'utf8'))
    if (!('schema' in sample)) throw new Error('Expected a complete level set')
    expect(sample.evidence).toBe('synthetic')
    const { next, prev, issues } = inspectLevels(sample)
    expect(next[0]).toEqual([1, 2])
    expect(prev[3]).toEqual([1, 2])
    expect(gridPath(sample.levels[0]!.map!).length).toBeGreaterThan(1)
    expect(sample.levels[1]!.events?.[1]?.groups?.[0]?.batches[0]?.count).toBe(5)
    expect(issues).toMatchObject([
      { at: 3, code: 'jump' },
      { at: 4, code: 'wall' }
    ])
  })
  it('keeps CSV text IDs, sparse values and list columns while allowing manual overrides', () => {
    const table = readTable(
      'campaign.csv',
      '\uFEFF关卡ID,Name,chapter_id,prevID,推荐战力,cost,rewards,wave_count,foo,goal\r\n001,"A, B",1,0,0,3,Coin|Star,2,12,Escape\r\n002,C,1,"001,100",,,,3,20,Survive'
    )
    const mapping = guessLevelColumns(table)
    expect(mapping).toMatchObject({
      id: '关卡ID',
      chapter: 'chapter_id',
      power: '推荐战力',
      requires: 'prevID'
    })
    expect(mapLevelTable(table, mapping, false).levels[0]?.requires).toEqual(['0'])
    const result = mapLevelTable(table, { ...mapping, hp: 'foo' }, true)
    expect(result.levels[0]).toMatchObject({
      id: '001',
      name: 'A, B',
      chapter: '1',
      requires: [],
      power: 0,
      cost: '3',
      hp: 12,
      rewards: ['Coin', 'Star'],
      waveCount: 2,
      goal: 'Escape',
      source: 'campaign.csv · #2'
    })
    expect(result.levels[1]).toMatchObject({
      id: '002',
      requires: ['001', '100'],
      waveCount: 3,
      hp: 20
    })
    expect(result.levels[1]).not.toHaveProperty('power')
    expect(result.levels[1]).not.toHaveProperty('cost')
    expect(result.levels[1]).not.toHaveProperty('rewards')
  })
  it('uses the same zero-root rule in automatic and manual mappings and preserves real level zero', async () => {
    const project = createAnalysis(recognizeGame('Sample', 'en'), 'en')
    const table = {
      id: 'stageConfig',
      name: 'stages',
      columns: [
        { id: 'id', name: 'ID' },
        { id: 'prevID', name: 'Previous' }
      ],
      rows: [
        { id: 1, prevID: 0 },
        { id: 2, prevID: 1 }
      ]
    }
    project.numerical.tables = [table]
    const manual = () => {
      const source = numericLevelTable(table)
      return mapLevelTable(source, guessLevelColumns(source))
    }
    expect(await resolveLevels(project)).toEqual(manual())
    expect(manual().levels[0]?.requires).toEqual([])
    table.rows.push({ id: 0, prevID: 2 })
    expect(await resolveLevels(project)).toEqual(manual())
    expect(manual().levels[0]?.requires).toEqual(['0'])
  })
  it('binds TSV map rows and JSON event arrays without inferring a timeline from a wave count', () => {
    const map = readTable('map.tsv', 'id\tgrid\twaveCount\na\tS.#|..E\t5')
    const level = mapLevelTable(map, guessLevelColumns(map)).levels[0]
    expect(level?.map?.rows).toEqual(['S.#', '..E'])
    expect(level?.events).toBeUndefined()
    const rows = readTable(
      'level.txt',
      JSON.stringify({
        array: [
          { id: 9, waveId: [11, 12], recommendCombatPower: 500 },
          { id: 10, waveId: [{ id: 't', time: 4 }], prevID: 9 }
        ]
      })
    )
    const result = mapLevelTable(rows, guessLevelColumns(rows))
    expect(result.levels).toMatchObject([
      { id: '9', power: 500, events: [{ id: '11' }, { id: '12' }] },
      { id: '10', requires: ['9'], events: [{ id: 't', time: 4 }] }
    ])
    expect(result.levels[1]).not.toHaveProperty('power')
  })
  it('preserves explicit schema, trial labels, group timing, grid and evidence', () => {
    const set: LevelSet = {
      schema: 'levels@1',
      name: 'Example',
      source: 'sample.json',
      evidence: 'synthetic',
      levels: [
        {
          id: 'A',
          map: { rows: ['SE'] },
          trial: { kind: 'duel', opponent: 'B' },
          events: [
            {
              id: 'ab',
              groups: [{ id: 'g', time: 1, batches: [{ id: 'x', count: 5, interval: 0.5 }] }]
            }
          ]
        }
      ]
    }
    expect(parseLevelFile('full.json', JSON.stringify(set))).toEqual(set)
    expect(() =>
      parseLevelFile(
        'broken.json',
        JSON.stringify({ ...set, levels: [{ id: 'x', map: { rows: ['.#'] } }] })
      )
    ).toThrow()
  })
  it('maps table column names to keys without mutating model inputs', () => {
    const source = {
      id: 'test',
      name: 'Power',
      evidence: 'assumed' as const,
      columns: [
        { id: 'c1', name: '关卡' },
        { id: 'other', name: '推荐战力' }
      ],
      rows: [{ c1: 43, other: 500 }]
    }
    const table = numericLevelTable(source)
    const result = mapLevelTable(table, guessLevelColumns(table))
    expect(result.evidence).toBe('assumed')
    expect(result.levels[0]).toMatchObject({ id: '43', power: 500 })
    expect(source.rows).toEqual([{ c1: 43, other: 500 }])
  })
  it('unpacks a selected sparse dataset with source row numbers', async () => {
    const data = JSON.stringify({
      fields: ['stageId', 'hp'],
      rows: [
        ['001', 0, [0, '001', 1, 0]],
        ['002', 3, [0, '002']]
      ]
    })
    const source = await datasetLevelTable({
      name: 'Stages',
      layer: 'config',
      source: 'data.txt',
      sha: 'a',
      rows: 2,
      columns: 2,
      total: 3,
      skipped: 0,
      strings: 2,
      flags: 0,
      formulas: 0,
      warning: '',
      packed: gzipSync(data).toString('base64'),
      expanded: Buffer.byteLength(data)
    })
    const result = mapLevelTable(source, guessLevelColumns(source))
    expect(result.levels).toEqual([
      { id: '001', hp: 0, source: 'data.txt · #0' },
      { id: '002', source: 'data.txt · #3' }
    ])
  })
  it('rejects unsafe or ambiguous source data, missing keys and invalid numeric values', () => {
    expect(() => readTable('a.csv', 'id,id\n1,2')).toThrow()
    expect(() => readTable('a.csv', 'id\n1,2')).toThrow()
    expect(() => readTable('a.json', '[{"id":1,"__proto__":{}}]')).toThrow()
    const mixed = readTable('bad.csv', 'id,foo\n1,unknown')
    expect(() => mapLevelTable(mixed, {})).toThrow()
    expect(() => mapLevelTable(mixed, { id: 'id', power: 'foo' })).toThrow(/foo/)
    expect(() => mapLevelTable(mixed, { id: 'name' })).toThrow(/name/)
    expect(() => mapLevelTable(readTable('bad.csv', 'id,foo\n,unknown'), { id: 'id' })).toThrow(
      /#2/
    )
    expect(() =>
      mapLevelTable(readTable('huge.json', '[{"id":9007199254740993}]'), { id: 'id' })
    ).toThrow()
  })
})
