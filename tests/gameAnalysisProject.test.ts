import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { genres } from '../src/shared/gameAssets/analysis/contract'
import { recognizeGame } from '../src/shared/gameAssets/analysis/catalog'
import {
  scanRepository,
  archiveFiles,
  type RepositoryFile
} from '../src/shared/gameAssets/analysis/repository'
import {
  bindFact,
  changeValue,
  createAnalysis,
  parseProject,
  parseInference,
  inferRepository,
  targets
} from '../src/shared/gameAssets/analysis/project'
import { runAnalysis, tuneAnalysis } from '../src/shared/gameAssets/analysis/experiment'
const mock = (path: string, data: string | Uint8Array): RepositoryFile => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  return { path, size: bytes.length, read: async () => bytes }
}
describe('local repository to analysis', () => {
  it('reads structured config, code constants, localized fields, percentages and exposes gaps', async () => {
    const a = await scanRepository('寻道大千', [
      mock(
        'data.json',
        '{"attack":32,"命中率":"77%","secret":{"id":5},"nested":[{"lv":1,"atk2":9},{"lv":2,"atk2":11}]}'
      ),
      mock('config.toml', '[combat]\nrange = 40\n'),
      mock('x.xml', '<catalog><config defense="4"><speed>4</speed></config></catalog>'),
      mock('b.yml', 'baseHp: 231\n'),
      mock('stats.csv', '\uFEFFlevel,"gold, cost"\r\n1,3\r\n2,"4"'),
      mock('battle.cs', '// int hp=20;\npublic const float Attack = 44f;\nfloat x = level * 42;\n'),
      mock('.env', 'x=1'),
      mock('node_modules/test/a.json', '[4]'),
      mock('invalid.json', '{'),
      mock('models/a.fbx', '1'),
      mock(
        'game.asset',
        '%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n--- !u!114 &432\nMonoBehaviour:\n  damage: 46\n'
      )
    ])
    expect(a.files.filter((f) => f.status === 'excluded')).toHaveLength(2)
    expect(a.files.filter((f) => f.status === 'error').map((f) => f.path)).toEqual(['invalid.json'])
    expect(a.facts.filter((f) => f.candidate).map((v) => v.value)).toEqual([44])
    expect(a.facts.map((v) => v.value)).not.toContain(5)
    expect(a.facts.map((v) => v.value)).toContain(46)
    const p = createAnalysis(inferRepository('', 'zh', '', a), 'zh', a)
    expect(p.numerical.tables).toHaveLength(2)
    expect(targets(p).map((t) => [t.id, t.value])).toEqual(
      expect.arrayContaining([
        ['accuracy', 77],
        ['power', 32],
        ['armor', 4],
        ['speed', 4],
        ['range', 40],
        ['health', 231]
      ])
    )
    expect(Object.keys(p.links)).toHaveLength(6)
    expect(runAnalysis(parseProject(JSON.stringify(p))).frame.inputs.health).toBe(231)
    const y = bindFact(
      p,
      a.facts.findIndex((v) => v.value === 44),
      'attr.power'
    )
    expect(runAnalysis(y).frame.inputs.damage).toBeGreaterThan(runAnalysis(p).frame.inputs.damage!)
    expect(p.build?.attributes[0]?.value).toBe(32)
    expect(changeValue(p, 'attr.power', 27).links).not.toHaveProperty(['attr.power'])
  })
  it('does not guess conflicting names, execute code, or parse sensitive artifacts', async () => {
    const a = await scanRepository('Test', [
      mock('balance.json5', '{price: 3, levels: [{price:6}], apiKey: 440}'),
      mock('secret.json', '[44]'),
      mock('npc.lua', 'local cost = getCost(9999)')
    ])
    const p = createAnalysis(recognizeGame('test', 'en'), 'en', a)
    expect(a.facts.map((v) => v.value)).toEqual([3, 6])
    expect(p.links).toEqual({})
    expect(bindFact(p, 0, 'new').numerical.inputs.at(-1)).toMatchObject({
      value: 3,
      source: 'balance.json5 · $/price'
    })
    expect(() => bindFact(p, 5, 'input.price')).toThrow()
  })
  it('reads a zipped workbook with shared strings, skips formulas and reports malformed data', async () => {
    const sheet = new JSZip()
    sheet.file('xl/sharedStrings.xml', '<sst><si><t>capital</t></si></sst>')
    sheet.file(
      'xl/worksheets/sheet1.xml',
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2"><v>42</v></c><c r="B2"><f>A2*2</f><v>84</v></c></row></sheetData></worksheet>'
    )
    const zip = new JSZip()
    zip.file('config.xlsx', await sheet.generateAsync({ type: 'uint8array' }))
    zip.file('bad.xml', '<!DOCTYPE foo><foo>12</foo>')
    zip.file('../outside.csv', 'key,value\nx,4')
    const a = await scanRepository(
      'Game',
      await archiveFiles(await zip.generateAsync({ type: 'uint8array' }))
    )
    expect(a.facts).toMatchObject([{ field: 'capital', value: 42 }])
    expect(a.files.find((f) => f.path === 'config.xlsx')?.unresolved).toBe(1)
    expect(a.files.map((f) => f.status)).toContain('excluded')
  })
  it('records cutoffs for oversized files and the inventory cap', async () => {
    const f = mock('tooBig.txt', '')
    const a = await scanRepository('stress', [
      {
        ...f,
        path: 'huge.csv',
        size: 20000000,
        read: () => {
          throw Error()
        }
      },
      mock(
        'data.csv',
        'level,hp,cost,power,speed\n' +
          Array.from({ length: 40100 }, (_, i) => i + ',10,12,7,6').join('\n')
      )
    ])
    expect(a.facts.length).toBe(200000)
    expect(a.files.map((f) => f.status)).toEqual(['limit', 'oversize'])
    const p = createAnalysis(recognizeGame('test', 'en'), 'en', a)
    expect(p.numerical.tables[0]?.rows.length).toBe(40000)
    expect(JSON.stringify(p).length).toBeLessThan(96000000)
  }, 25000)
})
describe('project integration', () => {
  it.each(genres)('%s runs an editable round trip', (g) => {
    const p = createAnalysis(recognizeGame('Demo', 'en', '', [g]), 'en')
    const a = runAnalysis(parseProject(JSON.stringify(p)))
    expect(a.measures).toEqual(runAnalysis(p).measures)
    expect(a.measures['world.score']).toBeTypeOf('number')
    expect(a.economy.balances.every((x) => x.difference === 0)).toBe(true)
  })
  it('constrains model output and rejects poisoned project or missing bindings', () => {
    expect(parseInference('Test', '{"genres":["rts"],"mechanics":["test"]}', 'en').source).toBe(
      'model'
    )
    expect(() => parseInference('Test', '{"genres":["evil"],"mechanics":[]}', 'en')).toThrow()
    expect(() => parseProject('{"__proto__":true}')).toThrow()
    const p = createAnalysis(recognizeGame('Test', 'en'), 'en')
    p.bindings.price = 'not_here'
    expect(() => parseProject(JSON.stringify(p))).toThrow()
  })
  it('uses paired seeds for each metric, preserves baseline and rejects invalid search budgets', () => {
    const p = createAnalysis(recognizeGame('寻道大千', 'zh'), 'zh')
    const original = JSON.stringify(p)
    const spec = {
      key: 'attr.power',
      metric: 'formula.damageA',
      min: 10,
      max: 50,
      goal: 42,
      steps: 7,
      samples: 4,
      integer: true
    }
    for (const metric of ['world.score', 'balance.tokens', 'rate.play_idle', spec.metric]) {
      const a = tuneAnalysis(p, { ...spec, metric })
      expect(a.points).toHaveLength(7)
      expect(a).toEqual(tuneAnalysis(p, { ...spec, metric }))
      if (metric === spec.metric) expect(a.improved).toBe(true)
    }
    expect(JSON.stringify(p)).toBe(original)
    expect(() => tuneAnalysis(p, { ...spec, steps: 50000 })).toThrow()
  })
})
