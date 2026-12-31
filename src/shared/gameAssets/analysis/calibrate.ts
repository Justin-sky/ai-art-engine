import { ensure, isFormulaKey, NumericalKernel } from '../simulation/numeric'
import type { NumericalDocument } from '../simulation/types'
import { readRows } from './tables'

export interface Observation {
  x: number
  y: number
}
export type CurveOrder = 1 | 2
export interface Calibration {
  order: CurveOrder
  center: number
  scale: number
  low: number
  high: number
  coefficients: number[]
  rows: (Observation & { predicted: number; error: number; heldOut: boolean })[]
  training: number
  heldOut: number
  mae: number
  rmse: number
  maxError: number
}
export const calibrationFileLimit = 1024 * 1024
const sampleLimit = 10000
function numeric(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e12
}
function observation(x: unknown, y: unknown, line: number) {
  ensure(numeric(x) && numeric(y), 'Invalid x or y at observation ' + line)
  return { x, y }
}

/** Read x,y CSV/TSV, JSON objects or numeric pairs. Never coerce a blank field into zero. */
export function readCalibration(text: string): Observation[] {
  ensure(
    typeof text === 'string' &&
      text.length <= calibrationFileLimit &&
      new TextEncoder().encode(text).length <= calibrationFileLimit,
    'Sample file exceeds 1 MiB'
  )
  const raw = text.trim()
  if (raw.startsWith('[')) {
    const rows = JSON.parse(raw)
    ensure(Array.isArray(rows) && rows.length <= sampleLimit, 'Expected at most 10000 observations')
    return rows.map((row, i) =>
      Array.isArray(row) && row.length === 2
        ? observation(row[0], row[1], i + 1)
        : observation(row?.x, row?.y, i + 1)
    )
  }
  const rows = readRows(raw, raw.split(/\r?\n/, 1)[0]!.includes('\t') ? '\t' : ',')
  if (rows[0]?.length === 2 && rows[0].map((s) => s.toLowerCase()).join(',') === 'x,y') rows.shift()
  ensure(rows.length <= sampleLimit, 'Expected at most 10000 observations')
  const number = (cell: string | undefined) =>
    cell && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(cell) ? Number(cell) : NaN
  return rows.map((pair, i) => {
    ensure(pair.length === 2, 'Expected two columns at observation ' + (i + 1))
    return observation(number(pair[0]), number(pair[1]), i + 1)
  })
}

/** Solve least squares with modified Gram-Schmidt on centered and scaled features.
 * Keep the normalized polynomial in the saved expression to avoid subtracting large powers. */
function solve(features: number[], response: number[], order: CurveOrder) {
  const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i]!, 0)
  const basis: number[][] = [],
    r: number[][] = [],
    result: number[] = []
  for (let j = 0; j <= order; j++) {
    const v = features.map((x) => x ** j)
    const column: number[] = []
    for (const q of basis) {
      const projection = dot(q, v)
      column.push(projection)
      for (let i = 0; i < v.length; i++) v[i] = v[i]! - projection * q[i]!
    }
    const norm = Math.sqrt(dot(v, v))
    ensure(norm > Math.sqrt(v.length) * 1e-10, 'Insufficient variation in training inputs')
    const q = v.map((x) => x / norm)
    basis.push(q)
    column.push(norm)
    r.push(column)
    result.push(dot(q, response))
  }
  for (let i = order; i >= 0; i--) {
    let value = result[i]!
    for (let j = i + 1; j <= order; j++) value -= result[j]! * r[j]![i]!
    result[i] = value / r[i]![i]!
  }
  return result
}

export function predictCurve(
  curve: Pick<Calibration, 'low' | 'high' | 'center' | 'scale' | 'coefficients'>,
  x: number
) {
  ensure(Number.isFinite(x), 'Invalid input')
  const t = (Math.max(curve.low, Math.min(curve.high, x)) - curve.center) / curve.scale
  return curve.coefficients.reduceRight((sum, c) => sum * t + c, 0)
}

export function fitCalibration(observations: Observation[], order: CurveOrder): Calibration {
  ensure(order === 1 || order === 2, 'Expected linear or quadratic regression')
  ensure(observations.length <= sampleLimit, 'Expected at most 10000 observations')
  const rows = observations.map((o, i) => observation(o.x, o.y, i + 1)).sort((a, b) => a.x - b.x)
  const xs = [...new Set(rows.map((r) => r.x))]
  ensure(xs.length >= order + 2, 'Need at least ' + (order + 2) + ' distinct x values')
  // Hold out complete x groups, never individual duplicates. Keep both endpoints in training.
  const count = Math.max(1, Math.round(xs.length / 5))
  const hold = new Set(
    Array.from({ length: count }, (_, i) => xs[Math.floor(((i + 0.5) * xs.length) / count)]!)
  )
  const train = rows.filter((o) => !hold.has(o.x))
  const low = xs[0]!,
    high = xs.at(-1)!,
    scale = (high - low) / 2,
    center = low + scale
  ensure(scale > 0 && Number.isFinite(scale), 'Input range is too small')
  const coefficients = solve(
    train.map((o) => (o.x - center) / scale),
    train.map((o) => o.y),
    order
  )
  const curve = { low, high, center, scale, coefficients }
  let squares = 0,
    absolute = 0,
    maxError = 0
  const samples = rows.map((row) => {
    const predicted = predictCurve(curve, row.x)
    const error = predicted - row.y
    const heldOut = hold.has(row.x)
    if (heldOut) {
      squares += error ** 2
      absolute += Math.abs(error)
      maxError = Math.max(maxError, Math.abs(error))
    }
    return { ...row, predicted, error, heldOut }
  })
  const heldOut = rows.length - train.length
  return {
    ...curve,
    order,
    rows: samples,
    training: train.length,
    heldOut,
    mae: absolute / heldOut,
    rmse: Math.sqrt(squares / heldOut),
    maxError
  }
}

// The numerical editor accepts decimal literals but has no exponent syntax.
function decimal(n: number) {
  ensure(Number.isFinite(n), 'Invalid coefficient')
  const [mantissa, exponent] = Math.abs(n).toString().split('e')
  if (!exponent) return String(n)
  const digits = mantissa!.replace('.', '')
  const pos = 1 + Number(exponent)
  const body =
    pos <= 0
      ? '0.' + '0'.repeat(-pos) + digits
      : pos >= digits.length
        ? digits.padEnd(pos, '0')
        : digits.slice(0, pos) + '.' + digits.slice(pos)
  return (n < 0 ? '-' : '') + body
}
export function calibrationFormula(curve: Calibration, input: string) {
  ensure(isFormulaKey(input) && input !== 'iteration', 'Invalid input ID')
  const x = 'max(' + decimal(curve.low) + ',min(' + decimal(curve.high) + ',' + input + '))'
  const t = '((' + x + '-(' + decimal(curve.center) + '))/' + decimal(curve.scale) + ')'
  const formula = curve.coefficients
    .map(decimal)
    .reduceRight((expr, c) => '(' + expr + '*' + t + '+(' + c + '))')
  ensure(formula.length <= 512, 'Fitted expression exceeds 512 characters')
  return formula
}
export function appendCalibration(
  doc: NumericalDocument,
  curve: Calibration,
  input: string,
  id: string,
  name: string,
  source: string
) {
  ensure(isFormulaKey(id) && id !== 'iteration', 'Invalid formula ID')
  ensure(
    name.trim() && name.length <= 128 && source.trim() && source.length <= 256,
    'Require a name and source'
  )
  const inputs = doc.inputs.length
    ? doc.inputs
    : [
        {
          id: input,
          name: input,
          value: curve.center,
          min: curve.low,
          max: curve.high,
          evidence: 'assumed' as const
        }
      ]
  ensure(
    inputs.some((i) => i.id === input),
    'Select an existing numerical input'
  )
  const formula = calibrationFormula(curve, input)
  const updated: NumericalDocument = {
    ...doc,
    inputs,
    formulas: [
      ...doc.formulas,
      {
        id,
        name: name.trim(),
        formula,
        evidence: 'assumed',
        source:
          source.trim() +
          ' · OLS(' +
          curve.order +
          ') · n=' +
          curve.training +
          '+' +
          curve.heldOut +
          ' · holdout RMSE=' +
          curve.rmse.toPrecision(6) +
          ' · x∈[' +
          curve.low +
          ', ' +
          curve.high +
          ']'
      }
    ]
  }
  new NumericalKernel(updated).evaluate()
  return updated
}
