import { describe, expect, it } from 'vitest'
import { recognizeGame } from '../src/shared/gameAssets/analysis/catalog'
import { genres, type Genre } from '../src/shared/gameAssets/analysis/contract'
import {
  changeValue,
  changeValues,
  createAnalysis,
  targets
} from '../src/shared/gameAssets/analysis/project'
import { measureMetrics, tuneAnalysis } from '../src/shared/gameAssets/analysis/experiment'
import {
  applyBalance,
  balanceDefaults,
  previewBalance,
  tuneBalance,
  type BalanceSpec
} from '../src/shared/gameAssets/analysis/balance'

const create = (g: Genre = 'management') =>
  createAnalysis(recognizeGame('Demo', 'en', '', [g]), 'en')
const price = { key: 'input.price', min: 13, max: 18, integer: true }
const production = { key: 'input.production', min: 4, max: 8, integer: true }
const spec: BalanceSpec = {
  variables: [price, production],
  metric: 'formula.gain',
  goal: 63,
  guards: [{ metric: 'formula.margin', min: 8 }],
  budget: 32,
  samples: 4,
  validationSamples: 8
}

describe('bounded balance search', () => {
  it('derives two adjustable parameters from formula dependencies across model families', () => {
    const management = balanceDefaults(create())
    expect(management.metric).toBe(spec.metric)
    expect(management.variables.map((v) => v.key)).toEqual([price.key, production.key])
    for (const genre of genres) {
      const project = create(genre)
      const d = balanceDefaults(project)
      expect(d.variables).toHaveLength(2)
      const before = measureMetrics(project, [d.metric], 1)[d.metric]!.mean
      const r = tuneBalance(project, {
        ...d,
        goal: before + Math.abs(before) * 0.1 || 1,
        budget: 32,
        samples: 2
      })
      expect(r.evaluated, genre).toBeGreaterThan(0)
      expect(r.best, genre).toBeDefined()
    }
  })
  it('solves a small integer grid, checks guardrails and preserves the original project', () => {
    const p = create()
    p.links = { 'input.price': 0, 'input.production': 1, 'input.cost': 2 }
    const before = JSON.stringify(p)
    const progress: number[] = []
    const a = tuneBalance(p, spec, (n, t) => progress.push(n / t))
    expect(progress.at(-1)).toBe(1)
    expect(progress).toEqual([...new Set(progress)].sort((a, b) => a - b))
    expect(a).toEqual(tuneBalance(p, spec))
    expect(a.evaluated).toBe(29)
    expect(a.baseline['formula.gain']!.mean).toBe(48)
    expect(a.best?.values).toEqual({ 'input.price': 16, 'input.production': 7 })
    expect(a.best?.validation?.['formula.gain']!.mean).toBe(63)
    expect(a.options.filter((o) => o.validation)).toHaveLength(3)
    expect(a.options.some((o) => o.violations.includes('formula.margin'))).toBe(true)
    expect(a.options.filter((o) => o.violations.length).some((o) => o.eligible)).toBe(false)
    const next = applyBalance(p, a)
    const impact = previewBalance(p, a, a.best!)
    expect(impact.rows.find((row) => row.key === 'formula.gain')).toMatchObject({
      before: 48,
      after: 63,
      changed: true
    })
    expect(next.links).toEqual({ 'input.cost': 2 })
    expect(JSON.stringify(p)).toEqual(before)
    expect(changeValues(p, { 'input.price': 15, 'input.production': 8 }).links).toEqual({
      'input.price': 0,
      'input.cost': 2
    })
  })
  it('counts invalid candidates against the budget and blocks invalid downstream analyses', () => {
    const p = create()
    p.bindings.price = 'margin'
    const r = tuneBalance(p, { ...spec, variables: [{ ...price, min: 5 }], guards: [] })
    expect(r.evaluated).toBe(r.options.length + r.rejected.length)
    expect(r.rejected.some((item) => item.values[price.key] === 5)).toBe(true)
    expect(r.best).toBeDefined()
    const broken = {
      ...p,
      sweep: { table: 'absent', key: 'x', inputs: [], outputs: ['gain'], description: '' }
    }
    expect(() => previewBalance(broken, r, r.best!)).toThrow(/comparison table/)
    expect(() => applyBalance(broken, r)).toThrow(/comparison table/)
    expect(targets(p).find((v) => v.key === price.key)?.value).toBe(15)
  })
  it('keeps constant decimal means exactly on inclusive bounds', () => {
    const p = create()
    p.numerical.formulas.push({ id: 'constant', name: 'Fixed', formula: 0.1, evidence: 'assumed' })
    const r = tuneBalance(p, {
      ...spec,
      samples: 7,
      validationSamples: 17,
      guards: [{ metric: 'formula.constant', min: 0.1, max: 0.1 }]
    })
    expect(r.best?.validation?.['formula.constant']?.mean).toBe(0.1)
  })
  it('rejects unsafe bounds, unavailable metrics, duplicate entries and excessive budgets', () => {
    for (const override of [
      { variables: [price, price] },
      { variables: [{ ...price, min: 0.1 }] },
      { variables: [{ ...price, max: 105 }] },
      { variables: [{ ...price, key: 'input.unknown' }] },
      { guards: [{ metric: 'formula.margin' }] },
      { guards: [{ metric: 'formula.gain', min: 0 }] },
      { guards: [{ metric: 'formula.margin', min: 5, max: 4 }] },
      { metric: 'formula.price' },
      { metric: 'world.unknown' },
      { goal: NaN },
      { budget: 0 },
      { samples: 256 },
      { validationSamples: 0 }
    ])
      expect(() => tuneBalance(create(), { ...spec, ...override })).toThrow()
  })
  it('never allows a stale, altered, ineligible or unvalidated choice', () => {
    const p = create()
    const a = tuneBalance(p, spec)
    expect(() => applyBalance(changeValue(p, 'input.cost', 6), a)).toThrow(/Stale/)
    expect(() => applyBalance(changeValue(p, 'input.price', 14), a)).toThrow(/Stale/)
    expect(() => applyBalance({ ...p, seed: p.seed + 1 }, a)).toThrow(/Stale/)
    expect(() => applyBalance(p, a, a.options.at(-1))).toThrow()
    const bad = structuredClone(a)
    bad.best!.values['input.price'] = 101
    expect(() => applyBalance(p, bad)).toThrow()
    const forged = structuredClone(a)
    forged.best!.validation!['formula.gain']!.mean = 700
    expect(() => applyBalance(p, forged)).toThrow(/Stale/)
    const impossible = tuneBalance(p, { ...spec, guards: [{ metric: 'formula.margin', min: 100 }] })
    expect(impossible.best).toBeUndefined()
    expect(() => applyBalance(p, impossible)).toThrow()
    expect(tuneBalance(p, { ...spec, goal: 48 }).best).toBeUndefined()
    expect(
      tuneBalance(p, { ...spec, variables: [{ key: 'input.capital', min: 60, max: 200 }] }).best
    ).toBeUndefined()
  })
  it('pairs all metrics with single-search seeds and disjoint validation seeds', () => {
    const p = create()
    const metric = 'rate.play_management'
    const metrics = [metric, 'formula.gain', 'world.score', 'balance.' + p.economy.resources[0]!.id]
    const combined = measureMetrics(p, metrics, 5, 3)
    for (const key of metrics) expect(combined[key]).toEqual(measureMetrics(p, [key], 5, 3)[key])
    const a = tuneBalance(p, {
      ...spec,
      metric,
      goal: 70,
      guards: [{ metric: 'formula.gain', min: 15 }],
      samples: 3,
      validationSamples: 5,
      budget: 9
    })
    const old = tuneAnalysis(p, { ...price, metric, goal: 70, steps: 6, samples: 3 })
    expect(old.baseline).toMatchObject(a.baseline[metric]!)
    expect(a.validationBaseline[metric]).toEqual(combined[metric])
    expect(a.validationOffset).toBe(3)
    expect(a.options[0]!.metrics[metric]).toEqual(
      measureMetrics(changeValues(p, a.options[0]!.values), [metric], 3)[metric]
    )
  })
  it('withholds suggestions when a lucky training result fails to replicate', () => {
    const p = create()
    const metric = 'rate.play_management'
    p.numerical.processes[0]!.success = 'price>15 && demand>=6'
    const request = {
      variables: [{ ...price, min: 15, max: 16 }],
      metric,
      goal: 100,
      samples: 1,
      validationSamples: 1,
      budget: 2
    }
    for (let seed = 1; seed <= 100; seed++) {
      const report = tuneBalance({ ...p, seed }, request)
      const o = report.options[0]!
      if (o.metrics[metric]?.mean === 100 && o.validation?.[metric]?.mean === 0) {
        expect(report.best).toBeUndefined()
        expect(o.eligible).toBe(false)
        expect(() => applyBalance({ ...p, seed }, report, o)).toThrow()
        return
      }
    }
    throw new Error('Expected a reproducible mismatch between seed blocks')
  })
  it.each([
    ['turn', 'formula.damageA', 'attr.power', 'attr.speed', 34],
    ['racing', 'formula.time', 'input.speed', 'input.length', 12],
    ['rhythm', 'formula.precision', 'input.window', 'input.reaction', 69],
    ['puzzle', 'formula.capacity', 'input.energy', 'input.trust', 12],
    ['idle', 'formula.gain', 'input.production', 'input.price', 54]
  ] as const)('adapts to %s without special-case objective logic', (genre, metric, a, b, goal) => {
    const p = create(genre)
    const variables = [a, b].map((key) => {
      const t = targets(p).find((x) => x.key === key)!
      return {
        key,
        min: Math.max(t.min ?? 0, t.value * 0.6),
        max: Math.min(t.max ?? 1e5, t.value * 1.4)
      }
    })
    const r = tuneBalance(p, {
      variables,
      metric,
      goal,
      budget: 28,
      samples: 3,
      validationSamples: 5
    })
    expect(r.evaluated).toBe(28)
    expect(new Set(r.options.map((o) => JSON.stringify(o.values))).size).toBe(r.evaluated)
    expect(r.best!.distance).toBeLessThan(Math.abs(r.baseline[metric]!.mean - goal))
    expect(applyBalance(p, r)).not.toBe(p)
  })
})
