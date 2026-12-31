import { gzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { createAnalysis, parseProject } from '../src/shared/gameAssets/analysis/project'
import { recognizeGame } from '../src/shared/gameAssets/analysis/catalog'
import { unpackTable, type DataBlock } from '../src/shared/gameAssets/analysis/datasets'
import { runAnalysis } from '../src/shared/gameAssets/analysis/experiment'
import { scanRepository } from '../src/shared/gameAssets/analysis/repository'
function dataset() {
  const source = Buffer.from(
    JSON.stringify({
      fields: ['price', 'id'],
      rows: [['1', 0, [0, '20%', 1, '62500000000000000']]]
    })
  )
  const d: DataBlock = {
    name: 'shop',
    layer: 'config',
    sha: 'test',
    source: 'config/shop.json',
    rows: 1,
    columns: 2,
    total: 2,
    strings: 2,
    skipped: 0,
    flags: 0,
    formulas: 0,
    expanded: source.length,
    packed: gzipSync(source).toString('base64'),
    warning: ''
  }
  return d
}
it('preserves raw numeric strings, checks bounded expansion and rejects mismatched lengths', async () => {
  const d = dataset()
  expect((await unpackTable(d)).rows[0]![2]).toEqual([0, '20%', 1, '62500000000000000'])
  await expect(unpackTable({ ...d, expanded: 2 })).rejects.toThrow()
  await expect(unpackTable({ ...d, total: 1 })).rejects.toThrow()
  const p = createAnalysis(recognizeGame('Demo', 'en'), 'en')
  expect(() => parseProject(JSON.stringify({ ...p, datasets: [{ ...d, rows: 300001 }] }))).toThrow()
})
it('re-evaluates a row sweep with current user inputs and leaves the baseline unchanged', () => {
  const p = createAnalysis(recognizeGame('Demo', 'en'), 'en')
  p.numerical.tables.push({
    id: 'inputsA',
    name: 'Curve',
    columns: [
      { name: 'ID', id: 'key' },
      { name: 'Price', id: 'price' }
    ],
    rows: [
      { key: 1, price: 11 },
      { key: 2, price: 13 }
    ]
  })
  p.sweep = {
    key: 'key',
    inputs: ['price'],
    outputs: ['margin'],
    table: 'inputsA',
    description: 'Test'
  }
  const a = runAnalysis(p)
  expect(a.sweep?.rows.map((v) => v.values[0])).toEqual([4, 6])
  p.numerical.inputs.find((x) => x.id === 'cost')!.value = 10
  expect(runAnalysis(p).sweep?.rows.map((v) => v.values[0])).toEqual([1, 3])
  expect(p.numerical.inputs.find((x) => x.id === 'price')?.value).toBe(15)
  p.sweep.inputs = ['missing']
  expect(() => runAnalysis(p)).toThrow()
})
it('reads plaintext txt in config folders, skipping binary payloads and unrelated text', async () => {
  const files = ['Res/Config/INTL/values.txt', 'readme.txt', 'Assets/Config/packed.txt'].map(
    (path, i) => ({
      path,
      size: 18,
      read: async () => new TextEncoder().encode(i === 2 ? 'ENCODE16opaque' : '{"hp":100}')
    })
  )
  const inventory = await scanRepository('offline', files)
  expect(inventory.facts.map((x) => x.value)).toEqual([100])
  expect(inventory.files.filter((x) => x.status === 'unsupported')).toHaveLength(2)
})
it('selects a compatible native model pair when documents match a request', async () => {
  const p = createAnalysis(recognizeGame('TFT', 'en'), 'en')
  const files = Object.entries({ build: p.build, numerical: p.numerical }).map(([key, doc]) => ({
    path: 'example.' + key + '.json',
    size: 8000,
    read: async () => new TextEncoder().encode(JSON.stringify(doc))
  }))
  const inventory = await scanRepository('game', files)
  const model = createAnalysis(p.profile, p.lang, inventory)
  expect(model.modelFiles).toEqual(['example.numerical.json', 'example.build.json'])
  expect(model.build?.active).toBe(p.build!.active)
  expect(runAnalysis(model).processes).toEqual(runAnalysis(p).processes)
})
