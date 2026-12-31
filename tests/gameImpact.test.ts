import { it, expect, describe } from 'vitest'
import { analyzeGameCli } from '../scripts/lib/gameAnalysisCli'
import {
  createAnalysis,
  changeValues,
  getFrame,
  parseProject,
  targets,
  reconcileLinks
} from '../src/shared/gameAssets/analysis/project'
import { applyImpact, previewImpact } from '../src/shared/gameAssets/analysis/impact'
import { recognizeGame } from '../src/shared/gameAssets/analysis/catalog'
import { runAnalysis } from '../src/shared/gameAssets/analysis/experiment'
import { genres, type Genre } from '../src/shared/gameAssets/analysis/contract'
const sample = (genre: Genre) => createAnalysis(recognizeGame('Sample', 'en', '', [genre]), 'en')
describe('paired impact preview', () => {
  it.each(genres)('replays %s with zero drift and no changes to the source', (genre) => {
    const p = sample(genre)
    const before = JSON.stringify(p)
    const { rows } = previewImpact(p, { values: {} })
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((x) => !x.changed && x.delta === 0)).toBe(true)
    expect(JSON.stringify(p)).toBe(before)
  })
  it('tracks both sides, resolved effects and changed synergy tiers', () => {
    const p = sample('turn')
    const spec = { values: { 'attr.power': 37 }, loadout: 'wallSet' }
    const report = previewImpact(p, spec)
    expect(report.baseline?.style).not.toBe(report.candidate?.style)
    expect(report.baseline?.bonds).not.toEqual(report.candidate?.bonds)
    expect(report.candidate?.effects.some((x) => x.kind === 'synergy')).toBe(true)
    const after = runAnalysis(applyImpact(p, spec))
    for (const key of [
      'attributes.power',
      'inputs.powerA',
      'formula.damageA',
      'self.damage',
      'opponent.damage'
    ]) {
      const row = report.rows.find((x) => x.key === key)!
      expect(row.changed).toBe(true)
    }
    expect(report.rows.find((x) => x.key === 'self.damage')?.after).toBe(after.frame.values.damageA)
    expect(() => applyImpact(p, { values: {}, loadout: 'missing' })).toThrow()
  })
  it('never attributes an unlinked change to a scene or to the repository', () => {
    const p = sample('rhythm')
    p.numerical.inputs.push({ id: 'unused', name: 'Unlinked', value: 4 })
    const r = previewImpact(p, { values: { 'input.unused': 17 } })
    expect(r.rows.filter((x) => x.changed).map((x) => x.key)).toEqual(['inputs.unused'])
    expect(() => changeValues(p, { 'input.unused': 19, 'input.window': -3 })).toThrow()
    expect(p.numerical.inputs.at(-1)?.value).toBe(4)
    expect(() => changeValues(p, { 'input.unknown': 2 })).toThrow()
    expect(() => changeValues(p, { 'input.unused': Infinity })).toThrow()
  })
  it('checks a multi-variable edit after the last field and clears only changed links', () => {
    const p = sample('management')
    p.numerical.formulas.push({ id: 'profit', name: 'Profit', formula: '1/(price-cost)' })
    p.links = { 'input.price': 0, 'input.cost': 1, 'input.production': 2 }
    const out = changeValues(p, { 'input.price': 7, 'input.cost': 4, 'input.production': 6 })
    expect(getFrame(out).values.profit).toBe(1 / 3)
    expect(out.links).toEqual({ 'input.production': 2 })
    expect(p.links['input.price']).toBe(0)
    expect(targets(out).find((x) => x.key === 'input.price')?.evidence).toBe('assumed')
  })
  it('accepts a data-only adapter, scale, loadout comparison and audit via CLI', async () => {
    const args = [
      '--repo',
      'examples/game-adapters/cards',
      '--impact',
      'attr.power=16',
      '--loadout',
      'wallSet'
    ]
    const report = await analyzeGameCli(args)
    if (typeof report === 'string') throw Error('Missing CLI report')
    expect(report.mapping?.issueCount).toBe(0)
    expect(report.impact?.rows.find((r) => r.key === 'formula.damageA')?.changed).toBe(true)
    expect(report.impact?.candidate?.style).not.toBe(report.impact?.baseline?.style)
    await expect(analyzeGameCli([...args, '--impact', 'attr.power=14'])).rejects.toThrow()
  })
  it('exposes verified tuning separately from the input project', async () => {
    const spec = {
      variables: [
        { key: 'input.price', min: 13, max: 18, integer: true },
        { key: 'input.production', min: 4, max: 8, integer: true }
      ],
      metric: 'formula.gain',
      goal: 63,
      guards: [{ metric: 'formula.margin', min: 8 }],
      budget: 32,
      samples: 4,
      validationSamples: 8
    }
    const report = await analyzeGameCli([
      '--repo',
      'examples/game-adapters/shop',
      '--balance',
      JSON.stringify(spec)
    ])
    if (typeof report === 'string') throw Error('Missing CLI report')
    expect(report.balance?.best?.validation?.['formula.gain']?.mean).toBe(63)
    expect(report.balance?.baseline['formula.gain']?.mean).toBe(42)
  })
  it('keeps the source only while values agree', () => {
    const p = parseProject(JSON.stringify(sample('management')))
    p.inventory = {
      root: 'sample',
      files: [{ path: 'demo.json', count: 1, status: 'read', unresolved: 0 }],
      facts: [{ field: 'price', file: 0, path: '$/price', value: 15 }],
      bytes: 8,
      omitted: 0
    }
    p.links = { 'input.price': 0 }
    expect(reconcileLinks(p).links).toEqual(p.links)
    p.numerical.inputs.find((v) => v.id === 'price')!.value = 14
    expect(reconcileLinks(p).links).toEqual({})
    p.inventory!.mapping = { rows: [], issues: [] }
    expect(() => parseProject(JSON.stringify(p))).toThrow(/Stale mapping/)
  })
})
