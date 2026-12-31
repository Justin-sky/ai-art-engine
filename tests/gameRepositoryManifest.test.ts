import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { recognizeGame } from '../src/shared/gameAssets/analysis/catalog'
import { genres } from '../src/shared/gameAssets/analysis/contract'
import fieldSignals from '../src/shared/gameAssets/analysis/fieldSignals.json'
import { adapterName } from '../src/shared/gameAssets/analysis/manifest'
import {
  archiveFiles,
  scanRepository,
  type RepositoryFile,
  type Inventory
} from '../src/shared/gameAssets/analysis/repository'
import {
  createAnalysis,
  inferRepository,
  targets,
  parseProject,
  reconcileLinks,
  bindFact,
  changeValue,
  getFrame
} from '../src/shared/gameAssets/analysis/project'
import { runAnalysis } from '../src/shared/gameAssets/analysis/experiment'

function file(path: string, data: unknown): RepositoryFile {
  const bytes =
    data instanceof Uint8Array
      ? data
      : new TextEncoder().encode(typeof data === 'string' ? data : JSON.stringify(data))
  return { path, size: bytes.length, read: async () => bytes }
}
const manifest = (settings: Record<string, unknown>) =>
  file(adapterName, { schema: 'game-adapter@1', ...settings })
function make(a: Inventory) {
  return createAnalysis(inferRepository('', 'en', '', a), 'en', a)
}
const example = {
  title: 'Aurora',
  genres: ['turn'],
  bindings: [
    {
      target: 'attr.power',
      file: 'data/units.json',
      aliases: ['hero-force', 'baseDamage'],
      scale: 0.01
    },
    { target: 'attr.health', file: 'data/units.json', path: '$/hero/maxLife' },
    { target: 'attr.accuracy', field: 'precision', scale: 0.5 }
  ]
}
const data = {
  hero: { hero_force: 3500, maxLife: 240, precision: '80%', defense: 6 },
  enemy: { maxLife: 110 }
}
describe('game.adapter.json', () => {
  it('gives explicit settings precedence and preserves scaled provenance through edit, rebind and save', async () => {
    const a = await scanRepository('Directory', [
      file('data/units.json', data),
      manifest(example),
      file('other.json', { heroForce: 11 })
    ])
    expect(a.files[0]).toMatchObject({ path: adapterName, count: 0 })
    expect(a.facts).toHaveLength(6)
    expect(inferRepository('User', 'en', '', a, ['racing'])).toMatchObject({
      title: 'User',
      genres: ['racing'],
      source: 'manual'
    })
    expect(inferRepository('', 'en', 'card', a)).toMatchObject({
      title: 'Aurora',
      genres: ['turn']
    })
    const p = make(a)
    expect(p.inventory?.mapping?.issues).toEqual([])
    expect(a.mapping).toBeUndefined()
    expect(Object.keys(p.links)).toEqual(['attr.power', 'attr.health', 'attr.accuracy'])
    expect(Object.fromEntries(targets(p).map((t) => [t.key, t.value]))).toMatchObject({
      'attr.power': 35,
      'attr.health': 240,
      'attr.accuracy': 40
    })
    const saved = parseProject(JSON.stringify(p))
    expect(reconcileLinks(saved).links).toEqual(p.links)
    const edited = changeValue(saved, 'attr.power', 40)
    expect(edited.links['attr.power']).toBeUndefined()
    const restored = bindFact(edited, p.links['attr.power']!, 'attr.power')
    expect(targets(restored).find((t) => t.key === 'attr.power')?.value).toBe(35)
    expect(
      targets(
        bindFact(
          restored,
          a.facts.findIndex((f) => f.value === 11),
          'attr.power'
        )
      ).find((t) => t.key === 'attr.power')?.value
    ).toBe(11)
    expect(make(a).links).toEqual(p.links)
  })

  it('handles a single ZIP wrapper and ignores nested manifests and their numeric constants', async () => {
    const zip = new JSZip()
    zip.file('release/' + adapterName, JSON.stringify({ schema: 'game-adapter@1', ...example }))
    zip.file('release/data/units.json', JSON.stringify(data))
    zip.file('release/nested/' + adapterName, '{"scale":900}')
    const a = await scanRepository(
      'bundle',
      await archiveFiles(await zip.generateAsync({ type: 'uint8array' }))
    )
    expect(a.adapter?.root).toBe('release/')
    expect(a.facts.map((f) => f.value)).not.toContain(900)
    expect(make(a).inventory?.mapping?.issues).toEqual([])
    const directory = await scanRepository('bundle', [
      file('nested/' + adapterName, { scale: 900 })
    ])
    expect(directory.adapter).toBeUndefined()
    expect(directory.facts).toEqual([])
  })

  it('records missing, ambiguous, invalid, candidate and unknown sources without guessing alternative fields', async () => {
    const a = await scanRepository('X', [
      manifest({
        genres: ['turn'],
        autoBind: true,
        bindings: [
          { target: 'attr.health', file: 'missing.json', field: 'hp' },
          { target: 'attr.power', field: 'force', scale: 0.1 },
          { target: 'attr.absent', field: 'atk' },
          { target: 'attr.accuracy', field: 'ratio' }
        ]
      }),
      file('game.json', { hp: 100, atk: 70, force: [250, 260], defense: 10, ratio: 101 }),
      file('code.cs', 'public const float speed = 2f;')
    ])
    const p = make(a)
    const report = p.inventory!.mapping!
    expect(Object.fromEntries(report.rows.map((r) => [r.target, r.status]))).toMatchObject({
      'attr.health': 'missing',
      'attr.power': 'ambiguous',
      'attr.absent': 'unknown',
      'attr.accuracy': 'invalid',
      'attr.armor': 'bound',
      'attr.speed': 'candidate'
    })
    expect(report.issues).toHaveLength(5)
    expect(Object.keys(p.links)).toEqual(['attr.armor'])
    const source = report.rows.find((r) => r.target === 'attr.power')!.examples[1]!
    expect(
      targets(bindFact(p, source, 'attr.power')).find((t) => t.key === 'attr.power')?.value
    ).toBe(26)
    expect(parseProject(JSON.stringify(p)).links).toEqual(p.links)
  })

  it.each([
    '../data.json',
    'a/../../data.json',
    'D:/game.json',
    '/etc/game.json',
    'http://host/a.json',
    'a\\b.json',
    'a//b.json',
    '.git/config.json',
    'Secrets.json',
    'run.ts',
    'run.lua',
    'entry.json:stream'
  ])('rejects an unsafe or executable source %s', async (path) => {
    await expect(
      scanRepository('X', [
        manifest({ bindings: [{ target: 'attr.health', file: path, field: 'hp' }] })
      ])
    ).rejects.toThrow(adapterName)
  })
  it.each([
    { scripts: ['fetch()'] },
    { genres: ['bogus'] },
    { models: { numerical: 'n.json', load: 'hook' } },
    { worldBindings: { damage: 'pow(9)' } },
    { bindings: [{ target: 'attr.power', field: 'x', transform: 'eval' }] },
    { bindings: [{ target: 'attr.power', field: 'x', scale: 0 }] },
    {
      bindings: [
        { target: 'attr.power', field: 'x' },
        { target: 'attr.power', field: 'y' }
      ]
    }
  ])('rejects malformed or ambiguous manifest %#', async (m) => {
    await expect(scanRepository('X', [manifest(m)])).rejects.toThrow(adapterName)
  })
  it('rejects a swapped source index even when both records are in range and have unit scale', async () => {
    const p = make(await scanRepository('X', [manifest(example), file('data/units.json', data)]))
    const row = p.inventory!.mapping!.rows.find((r) => r.target === 'attr.health')!
    row.index = p.inventory!.facts.findIndex((f) => f.path === '$/enemy/maxLife')
    row.examples = [row.index]
    expect(() => parseProject(JSON.stringify(p))).toThrow(/mapping/)
  })
  it('rejects duplicates, invalid JSON, oversized descriptors and altered saved evidence', async () => {
    await expect(scanRepository('X', [manifest(example), manifest(example)])).rejects.toThrow(
      adapterName
    )
    await expect(scanRepository('X', [file(adapterName, '{')])).rejects.toThrow(adapterName)
    await expect(scanRepository('X', [{ ...manifest(example), size: 300000 }])).rejects.toThrow(
      adapterName
    )
    const p = make(await scanRepository('X', [manifest(example), file('data/units.json', data)]))
    const row = p.inventory!.mapping!.rows[0]!
    row.scale = 4
    expect(() => parseProject(JSON.stringify(p))).toThrow(/mapping/)
    row.scale = 0.01
    row.examples = [-1]
    expect(() => parseProject(JSON.stringify(p))).toThrow(/mapping/)
    p.inventory!.adapter!.manifest.bindings![0]!.file = '../a.json'
    expect(() => parseProject(JSON.stringify(p))).toThrow(adapterName)
  })

  it('checks coupled inputs atomically and falls back to independently valid edits without losing provenance', async () => {
    const template = createAnalysis(recognizeGame('X', 'en', '', ['turn']), 'en')
    const custom = {
      ...template.numerical,
      inputs: [
        { id: 'left', name: 'Left', value: 10 },
        { id: 'right', name: 'Right', value: 10 }
      ],
      formulas: [{ id: 'accuracy', name: 'Accuracy', formula: 'left-right+50' }],
      tables: [],
      processes: []
    }
    const settings = {
      genres: ['turn'],
      models: { numerical: 'custom.json' },
      bindings: ['left', 'right'].map((id) => ({
        target: 'input.' + id,
        file: 'tune.json',
        field: id
      }))
    }
    const load = async (right: number) =>
      make(
        await scanRepository('X', [
          manifest(settings),
          file('custom.json', custom),
          file('tune.json', { left: 210, right })
        ])
      )
    const coupled = await load(180)
    expect(getFrame(coupled).inputs.accuracy).toBe(80)
    expect(coupled.inventory?.mapping?.issues).toHaveLength(0)
    expect(coupled.numerical.inputs.map((t) => t.source)).toEqual([
      'tune.json · $/left',
      'tune.json · $/right'
    ])
    const partial = await load(20)
    expect(getFrame(partial).inputs.accuracy).toBe(40)
    expect(partial.inventory?.mapping?.issues).toHaveLength(1)
    expect(partial.numerical.inputs[1]?.source).toBe('tune.json · $/right')
    expect(parseProject(JSON.stringify(partial)).links).toEqual(partial.links)
  })
  it('selects exact native documents with unrelated stems and wires custom formula IDs into both world teams', async () => {
    const template = createAnalysis(recognizeGame('Demo', 'en', '', ['turn']), 'en')
    const docs = [
      file('units/build.json', template.build),
      file('calc/model.json', template.numerical),
      file('alt.json', template.numerical)
    ]
    const a = await scanRepository('X', [
      manifest({
        genres: ['turn'],
        models: { numerical: 'calc/model.json', build: 'units/build.json' }
      }),
      ...docs
    ])
    const p = make(a)
    expect(p.modelFiles).toEqual(['calc/model.json', 'units/build.json'])
    expect(parseProject(JSON.stringify(p)).modelFiles).toEqual(p.modelFiles)
    const custom = {
      ...template.numerical,
      inputs: [
        { id: 'force', name: 'Force', value: 4 },
        { id: 'foe', name: 'Opponent', value: 8 }
      ],
      formulas: [{ id: 'result', name: 'Result', formula: 'force*2' }],
      tables: [],
      processes: []
    }
    const settings = {
      genres: ['turn'],
      models: { numerical: 'custom.json' },
      worldBindings: { damage: 'result' },
      opponentBindings: { damage: 'foe' },
      bindings: [{ target: 'input.force', file: 'tune.json', field: 'base' }]
    }
    const files = [file('custom.json', custom), file('tune.json', { base: 18 })]
    const model = make(await scanRepository('X', [manifest(settings), ...files]))
    expect(getFrame(model)).toMatchObject({ inputs: { damage: 36 }, opponentInputs: { damage: 8 } })
    expect(runAnalysis(parseProject(JSON.stringify(model))).frame.inputs.damage).toBe(36)
    for (const patch of [
      { models: { numerical: 'oops.json' } },
      { worldBindings: { damage: 'oops' } },
      { worldBindings: { bad: 'result' } },
      { opponentBindings: { health: 'missing' } },
      { genres: ['racing'] }
    ]) {
      const scan = await scanRepository('X', [manifest({ ...settings, ...patch }), ...files])
      expect(() => make(scan)).toThrow()
    }
    const range = await scanRepository('X', [
      manifest({ ...settings, worldBindings: { accuracy: 'result' } }),
      files[0]!,
      file('tune.json', { base: 51 })
    ])
    expect(() => make(range)).toThrow()
  })
})

describe('zero-config repository inference', () => {
  it('recognizes every configured genre signature without a catalog title', async () => {
    expect(Object.keys(fieldSignals).sort()).toEqual(genres.filter((g) => g !== 'general').sort())
    for (const [genre, [a, b]] of Object.entries(fieldSignals)) {
      const scan = await scanRepository('X', [file('data.json', { [a![0]!]: 10, [b![0]!]: 15 })])
      expect(inferRepository('', 'en', '', scan).genres[0]).toBe(genre)
    }
  })
  it.each([
    [{ hp: 110, attack: 32, drawCount: 4, mana: 5 }, 'card'],
    [{ hitWindow: 90, timingOffset: 15 }, 'rhythm'],
    [{ handling: 75, speed: 9 }, 'racing'],
    [{ waveCount: 6, towerRange: 9 }, 'tower'],
    [{ offlineCap: 60, offlineIncome: 30 }, 'idle'],
    [{ reloadTime: 3, magazineSize: 12 }, 'shooter'],
    [{ marchTime: 3, troopCount: 57 }, 'strategy']
  ] as const)('infers signals from %j', async (settings, genre) => {
    const a = await scanRepository('X', [file('data.json', settings)])
    expect(inferRepository('', 'en', '', a).genres[0]).toBe(genre)
  })
  it('reads key/value field names in multilingual CSV, XLSX and JSON and excludes secrets', async () => {
    const book = new JSZip()
    book.file(
      'xl/worksheets/sheet1.xml',
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>参数名</t></is></c><c r="B1" t="inlineStr"><is><t>数值</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>本金</t></is></c><c r="B2"><v>100</v></c></row></sheetData></worksheet>'
    )
    const a = await scanRepository('X', [
      file('stats.csv', '属性,值\n成本,5\napi_key,998'),
      file('units.json', [{ 属性: '售价', 数值: 12 }]),
      file('budget.xlsx', await book.generateAsync({ type: 'uint8array' }))
    ])
    expect(a.facts.map((f) => f.value).sort((a, b) => a - b)).toEqual([5, 12, 100])
    expect(make(a).profile.genres[0]).toBe('management')
    expect(Object.keys(make(a).links).sort()).toEqual([
      'input.capital',
      'input.cost',
      'input.price'
    ])
  })
  it('keeps conflict examples bounded, even for large repeated tables', async () => {
    const a = await scanRepository('X', [
      file('data.json', { price: Array.from({ length: 5000 }, (_, i) => i), cost: 6 })
    ])
    const row = make(a).inventory?.mapping?.rows.find((r) => r.target === 'input.price')
    expect(row).toMatchObject({ count: 5000, status: 'ambiguous' })
    expect(row?.examples).toHaveLength(8)
  })
  it('shares bounded samples across 512 valid targets and 198,000 matching numeric cells', async () => {
    const template = createAnalysis(recognizeGame('X', 'en'), 'en')
    const inputs = Array.from({ length: 512 }, (_, i) => ({
      id: 'slot' + i,
      name: 'Slot ' + i,
      value: 1
    }))
    const numerical = { ...template.numerical, inputs, formulas: [], tables: [], processes: [] }
    const bindings = inputs.map(({ id }) => ({
      target: 'input.' + id,
      file: 'bulk.csv',
      aliases: ['weight', 'weight_b', 'WEIGHT-B']
    }))
    const a = await scanRepository('X', [
      manifest({ models: { numerical: 'a.json' }, bindings }),
      file('a.json', numerical),
      file('bulk.csv', 'weight,weightB\n' + '1,2\n'.repeat(99000))
    ])
    const p = make(a)
    expect(p.inventory?.mapping?.rows).toHaveLength(512)
    expect(
      p.inventory?.mapping?.rows.every(
        (r) => r.count === 198000 && r.status === 'ambiguous' && r.examples.length === 8
      )
    ).toBe(true)
    expect(JSON.stringify(p.inventory?.mapping).length).toBeLessThan(256 * 1024)
    expect(JSON.stringify(p).length).toBeLessThan(96 * 1024 * 1024)
  }, 25000)
})
