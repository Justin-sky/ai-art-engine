import { describe, it, expect } from 'vitest'
import {
  readCalibration,
  fitCalibration,
  calibrationFormula,
  predictCurve,
  appendCalibration,
  calibrationFileLimit
} from '@shared/gameAssets/analysis/calibrate'
import { blankNumerical, NumericalKernel } from '@shared/gameAssets/simulation/numeric'

describe('calibrated numerical formulas', () => {
  it('accepts measured pairs in CSV, TSV and both JSON forms while refusing partial rows', () => {
    const rows = [
      { x: 1, y: 2 },
      { x: 3, y: 4 }
    ]
    for (const data of [
      '\uFEFFx,y\r\n1,"2"\r\n3,4',
      '1\t2\n3\t4',
      '[[1,2],[3,4]]',
      JSON.stringify(rows)
    ])
      expect(readCalibration(data)).toEqual(rows)
    for (const invalid of [
      '1,2,3',
      '1,',
      '1,Infinity',
      'x,y\n1,NaN',
      '[[1,2,3]]',
      '[{"x":1,"y":null}]',
      '1,=1+2',
      '1,"2',
      ' '.repeat(calibrationFileLimit + 1)
    ])
      expect(() => readCalibration(invalid)).toThrow()
  })
  it('fits an exact line without leaking repeated held-out x values into training', () => {
    const sample = [
      { x: 1, y: 5 },
      { x: 2, y: 13 },
      { x: 2, y: 7 },
      { x: 3, y: 9 }
    ]
    const curve = fitCalibration(sample, 1)
    expect(curve.training).toBe(2)
    expect(curve.heldOut).toBe(2)
    expect(curve.mae).toBeCloseTo(3)
    expect(curve.rmse).toBeCloseTo(Math.sqrt(18))
    expect(curve.maxError).toBeCloseTo(6)
    expect(predictCurve(curve, 2)).toBeCloseTo(7)
    expect(predictCurve(curve, -999)).toBeCloseTo(5)
    expect(predictCurve(curve, 999)).toBeCloseTo(9)
    expect(() => fitCalibration(sample, 2)).toThrow(/distinct/)
  })
  it('writes a normalized quadratic with source, boundary protection and an independent numeric round trip', () => {
    const target = (x: number) => 1e-7 * (x - 1e9) ** 2 + 2 * (x - 1e9) - 12
    const data = Array.from({ length: 20 }, (_, i) => ({ x: 1e9 + i, y: target(1e9 + i) }))
    const fit = fitCalibration(data, 2)
    expect(fit.rmse).toBeLessThan(1e-10)
    const original = blankNumerical()
    original.inputs.push({ id: 'stat', name: 'Stat', value: 1e9 })
    original.formulas.push({ id: 'old', name: 'Original', formula: 'stat+1' })
    const next = appendCalibration(original, fit, 'stat', 'estimate', 'Estimate', 'Build 12')
    expect(original.formulas).toHaveLength(1)
    expect(next.formulas[1]).toMatchObject({
      id: 'estimate',
      source: expect.stringContaining('Build 12'),
      evidence: 'assumed'
    })
    const numbers = new NumericalKernel(next)
    for (const delta of [-1, 0, 13.5, 19, 90]) {
      const x = 1e9 + delta
      expect(numbers.evaluate({ stat: x }).estimate).toBeCloseTo(
        target(1e9 + Math.min(19, Math.max(0, delta))),
        8
      )
    }
    expect(() => appendCalibration(next, fit, 'stat', 'old', 'Duplicate', 'Build 12')).toThrow(
      /duplicate/
    )
    expect(() => appendCalibration(next, fit, 'stat', 'D6', 'Dice', 'Build 12')).toThrow(
      /formula ID/
    )
    expect(() => calibrationFormula(fit, 'x)+random(')).toThrow()
  })
  it('creates a bounded input for an empty model and handles tiny coefficients without exponent syntax', () => {
    const line = fitCalibration(
      [0, 1, 2, 3, 4].map((x) => ({ x, y: (x - 2) * 1e-10 })),
      1
    )
    const doc = appendCalibration(blankNumerical(), line, 'signal', 'estimate', 'Estimate', 'CSV')
    expect(doc.inputs[0]).toMatchObject({ id: 'signal', min: 0, max: 4 })
    expect(doc.formulas[0]!.formula).not.toMatch(/\de[+-]/i)
    expect(new NumericalKernel(doc).evaluate({ signal: 4 }).estimate).toBeCloseTo(2e-10, 16)
    expect(() =>
      fitCalibration(
        [
          { x: 1, y: 2 },
          { x: 2, y: NaN },
          { x: 3, y: 4 }
        ],
        1
      )
    ).toThrow()
  })
})
