import { describe, expect, it } from 'vitest'
import {
  calcChance,
  isChanceExpression,
  rollChance
} from '../src/shared/gameAssets/intl/droneTrigger'

const series = { 'burnUp#fleet': 0.9, 'elecUp#fleet': 0.6, 'refUp#fleet': 0.4 }
const burn = 'clamp(Method_burnUp_burnDown*1,0,1.00)'
const pulse = 'clamp(Method_burnUp_burnDown*0.8,0,0.8)'
const shock = 'clamp(Method_elecUp_elecDown*0.8,0,0.8)'
const rate = 'clamp(Method_elecUp_elecDown*1.0,0,1.0)'

describe('INTL BattleBuff.CalcActiveProb', () => {
  it('covers the two burn and two electric expressions, including interval buff 30025', () => {
    const f = Math.fround
    expect(calcChance(series, burn)).toBe(f(0.9))
    expect(calcChance(series, pulse, { burnDown: 0.2 })).toBe(f(f(f(0.9) - f(0.2)) * 0.8))
    expect(calcChance(series, shock, { elecDown: 0.3 })).toBe(f(f(f(0.6) - f(0.3)) * 0.8))
    expect(calcChance(series, rate, { elecDown: 0.3 })).toBe(f(f(0.6) - f(0.3)))
    expect(calcChance(series, rate, { elecDown: 2 })).toBe(0)
    expect(calcChance(series, burn, null)).toBe(0)
    expect(calcChance({}, pulse)).toBe(0)
    expect(calcChance({ 'elecUp#fleet': 2 }, shock)).toBe(f(0.8))
  })

  it('recognizes all 13 exact Guardian multiplier and cap pairs', () => {
    const caps = [
      '0.15',
      '0.18',
      '0.21',
      '0.24',
      '0.27',
      '0.30',
      '0.33',
      '0.36',
      '0.39',
      '0.42',
      '0.45',
      '0.48',
      '0.51'
    ]
    for (const [i, cap] of caps.entries()) {
      const factor = i < 6 ? 0.3 : i < 8 ? 0.35 : i < 10 ? 0.4 : i === 10 ? 0.45 : 0.5
      const exp = `clamp(Method_refUp_refDown*${factor},0,${cap})`
      expect(isChanceExpression(exp)).toBe(true)
      expect(calcChance({ 'refUp#fleet': 10 }, exp)).toBe(Math.fround(Number(cap)))
      expect(calcChance(series, exp, { refDown: 0.3 })).toBeCloseTo(0.1 * factor, 6)
    }
  })

  it('rejects any other expression or nonfinite input', () => {
    for (const expression of [
      burn + '\n',
      burn + '+1',
      shock.replace('elecDown', 'burnDown'),
      'clamp(Method_refUp_refDown*0.3,0,0.51)'
    ]) {
      expect(isChanceExpression(expression)).toBe(false)
      expect(() => calcChance(series, expression)).toThrow(/activeProbExp/)
    }
    expect(isChanceExpression(null)).toBe(false)
    expect(() => calcChance({ 'burnUp#fleet': Infinity }, burn)).toThrow(/series/)
  })

  it('matches the inclusive integer roll and skips RNG for guaranteed effects', () => {
    const successes = (chance: number) =>
      Array.from({ length: 100 }, (_, i) => rollChance(chance, () => (i + 0.5) / 100)).filter(
        Boolean
      ).length
    expect(successes(0)).toBe(1)
    expect(successes(0.15)).toBe(16)
    expect(successes(0.8)).toBe(81)
    expect(
      rollChance(1, () => {
        throw new Error('unexpected RNG')
      })
    ).toBe(true)
    expect(() => rollChance(-0.1, () => 0)).toThrow(/probability/)
    expect(() => rollChance(0.5, () => 1)).toThrow(/sample/)
  })
})
