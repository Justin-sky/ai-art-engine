import { createMxRng, evaluateMxExpression, validateMxFormula } from '../machinationsV2'
import type { Formula } from '../economy/model'
import type { NumericalDocument, NumberProcess, NumericTable, Quantity, Calculation } from './types'

export type Values = Record<string, number>
export const numericLimits = { inputs: 512, formulas: 512, tables: 200, processes: 100 } as const
export const isKey = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(v) &&
  !Object.hasOwn(Object.prototype, v) &&
  !/^(true|false|pi|e)$/i.test(v)
/** D6 and d20 are dice literals. Non-expression identities (table IDs, slots…) can still use them. */
export const isFormulaKey = (v: unknown): v is string => isKey(v) && !/^d\d+$/i.test(v)
export function ensure(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
export function list<T>(items: T[], max: number, id: string): T[] {
  ensure(Array.isArray(items) && items.length <= max, 'Invalid or oversized list: ' + id)
  return items
}
export function entries<T>(value: Record<string, T> | undefined, path: string, max = 256) {
  if (value === undefined) return []
  ensure(value && typeof value === 'object' && !Array.isArray(value), 'Expected mapping: ' + path)
  const pairs = Object.entries(value)
  ensure(pairs.length <= max && pairs.every(([key]) => isKey(key)), 'Invalid mapping: ' + path)
  return pairs
}
export function expression(f: Formula, names: Set<string>, id: string, random = false) {
  if (typeof f === 'number') {
    ensure(Number.isFinite(f), 'Invalid number: ' + id)
    return
  }
  ensure(typeof f === 'string' && f.trim() && f.length <= 512, 'Invalid expression: ' + id)
  const info = validateMxFormula(f, 'register', true)
  ensure(info.valid, id + ': ' + (info.error || 'invalid expression'))
  for (const v of info.referencedVars)
    ensure(names.has(v) || /^(true|false|pi|e)$/i.test(v), id + ': unknown variable ' + v)
  if (!random)
    ensure(
      !/\b(?:random|randint|randomint|rand|pick|pickrandom|norm|normal|gaussian|choose|dice|shuffle)\s*\(|\b\d*[dD]\d+\b|\.\./i.test(
        f
      ),
      'Random expressions belong in process steps: ' + id
    )
}
export const midpoint = () => 0.5
export function valueOf(f: Formula, vars: Values, rng: () => number = midpoint) {
  const result = typeof f === 'number' ? f : evaluateMxExpression(f, { vars, rng }, NaN)
  ensure(Number.isFinite(result), 'Non-finite expression: ' + String(f))
  return result
}
export function blankNumerical(title = 'Untitled'): NumericalDocument {
  return {
    schema: 'numerical@1',
    id: 'custom',
    title,
    revision: '1',
    seed: 2026,
    runs: 1,
    inputs: [],
    tables: [],
    formulas: [],
    processes: []
  }
}
function addItem(q: Quantity, names: Set<string>) {
  ensure(
    q && isKey(q.id) && !names.has(q.id) && typeof q.name === 'string' && q.name.trim(),
    'Invalid or duplicate identifier: ' + q?.id
  )
  ensure(
    (q.unit == null || typeof q.unit === 'string') &&
      (q.source == null || typeof q.source === 'string') &&
      (!q.evidence || ['assumed', 'observed', 'configured'].includes(q.evidence)),
    'Invalid metadata: ' + q.id
  )
  names.add(q.id)
}
function addVariable(q: Quantity, names: Set<string>) {
  addItem(q, names)
  ensure(isFormulaKey(q.id), 'Variable ID reserved for dice: ' + q.id)
}
function validateTable(t: NumericTable) {
  const columns = new Set<string>()
  for (const c of list(t.columns, 128, t.id)) addItem(c, columns)
  ensure(columns.size > 0, 'Missing columns: ' + t.id)
  for (const row of list(t.rows, 50000, t.id)) {
    ensure(
      row && !Array.isArray(row) && Object.keys(row).length === columns.size,
      'Invalid table row: ' + t.id
    )
    for (const c of columns)
      ensure(Number.isFinite(row[c]), 'Missing numeric column: ' + t.id + '.' + c)
  }
}
function validateProcess(p: NumberProcess, names: Set<string>) {
  const local = new Set(names)
  for (const item of list(p.locals, 128, p.id)) {
    expression(item.initial, local, p.id + '.' + item.id, true)
    addVariable(item, local)
  }
  ensure(
    Number.isInteger(p.maxIterations) && p.maxIterations >= 1 && p.maxIterations <= 4096,
    'Invalid iteration limit: ' + p.id
  )
  for (const step of list(p.steps, 128, p.id)) {
    ensure(typeof step.name === 'string' && step.name.trim() && step.set, 'Invalid step: ' + p.id)
    if (step.when != null) expression(step.when, local, p.id, true)
    for (const [key, formula] of entries(step.set, p.id)) {
      ensure(local.has(key) && !names.has(key), 'Only a process local is writable: ' + key)
      expression(formula, local, p.id + '.' + key, true)
    }
  }
  expression(p.until, local, p.id + '.until')
  expression(p.success, local, p.id + '.success')
}
export function assertNumerical(d: NumericalDocument) {
  ensure(
    d && d.schema === 'numerical@1',
    'Expected numerical@1. The previous workbench format is not supported.'
  )
  ensure(!('preset' in d) && !('workbench' in d) && !('genre' in d), 'Unexpected preset data')
  ensure(
    isKey(d.id) &&
      typeof d.title === 'string' &&
      d.title.trim() &&
      typeof d.revision === 'string' &&
      d.revision.trim(),
    'Invalid numerical document'
  )
  ensure(
    Number.isSafeInteger(d.seed) && Number.isInteger(d.runs) && d.runs >= 1 && d.runs <= 10000,
    'Invalid seed or runs'
  )
  const names = new Set<string>()
  const tableIds = new Set<string>()
  let cells = 0
  for (const t of list(d.tables, numericLimits.tables, 'tables')) {
    addItem(t, tableIds)
    validateTable(t)
    cells += t.rows.length * t.columns.length
    ensure(cells <= 500000, 'Table cell limit exceeded')
  }
  for (const item of list(d.inputs, numericLimits.inputs, 'inputs')) {
    addVariable(item, names)
    ensure(item.id !== 'iteration', 'Invalid or duplicate identifier: iteration')
    ensure(
      Number.isFinite(item.value) &&
        (item.min == null || (Number.isFinite(item.min) && item.min <= item.value)) &&
        (item.max == null || (Number.isFinite(item.max) && item.max >= item.value)),
      'Invalid input range: ' + item.id
    )
  }
  for (const f of list(d.formulas, numericLimits.formulas, 'formulas')) {
    expression(f.formula, names, f.id)
    if (f.curve) {
      const { table, x, y, mode } = f.curve
      const t = d.tables.find((t) => t.id === table)
      ensure(
        t &&
          t.rows.length > 0 &&
          t.columns.some((c) => c.id === x) &&
          t.columns.some((c) => c.id === y) &&
          (mode === 'linear' || mode === 'step'),
        'Invalid curve columns: ' + f.id
      )
      ensure(
        t.rows.every((r, i) => i === 0 || r[x]! > t.rows[i - 1]![x]!),
        'Curve keys must increase: ' + f.id
      )
    }
    addVariable(f, names)
    ensure(f.id !== 'iteration', 'Invalid or duplicate identifier: iteration')
  }
  names.add('iteration')
  const processes = new Set<string>()
  let work = d.inputs.length + d.formulas.length
  for (const p of list(d.processes, numericLimits.processes, 'processes')) {
    addItem(p, processes)
    validateProcess(p, names)
    work += p.maxIterations * (1 + p.steps.reduce((n, s) => n + 1 + Object.keys(s.set).length, 0))
  }
  ensure(work * d.runs <= 10000000, 'Numerical batch too large')
}
export function parseNumerical(raw: unknown): NumericalDocument {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw
  const d = data?.kind === 'numerical_bundle' ? data.document : data
  assertNumerical(d)
  return d
}
export function curveSpan(
  table: NumericTable,
  curve: NonNullable<Calculation['curve']>,
  key: number
) {
  const { x, mode } = curve,
    rows = table.rows
  let lo = 0,
    hi = rows.length - 1
  if (key <= rows[0]![x]!) return { lo: 0, hi: 0 }
  if (key >= rows[hi]![x]!) return { lo: hi, hi }
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (rows[mid]![x]! <= key) lo = mid
    else hi = mid
  }
  return { lo, hi: mode === 'step' || rows[lo]![x] === key ? lo : hi }
}
function lookup(table: NumericTable, curve: NonNullable<Calculation['curve']>, key: number) {
  const { x, y } = curve,
    rows = table.rows
  const { lo, hi } = curveSpan(table, curve, key)
  const a = rows[lo]!,
    b = rows[hi]!
  return lo === hi ? a[y]! : a[y]! + (b[y]! - a[y]!) * ((key - a[x]!) / (b[x]! - a[x]!))
}
export interface ProcessResult {
  process: string
  success: boolean
  iterations: number
  stopped: boolean
  values: Values
  /** Only recorded for traced runs. Replay reconstructs each frame from the initial state and patches. */
  initial?: Values
  trace: {
    iteration: number
    step: string
    values: Values
    index?: number
    skipped?: boolean
    /** Number of random draws before evaluating the condition. */
    offset?: number
  }[]
  truncated: boolean
}
/** Compiled once per experiment. Every invocation gets isolated locals and a deterministic stream. */
export class NumericalKernel {
  private readonly tables: Map<string, NumericTable>
  readonly processes: Map<string, NumberProcess>
  private readonly inputs: Set<string>
  constructor(readonly document: NumericalDocument) {
    assertNumerical(document)
    this.tables = new Map(document.tables.map((t) => [t.id, t]))
    this.processes = new Map(document.processes.map((p) => [p.id, p]))
    this.inputs = new Set(document.inputs.map((p) => p.id))
  }
  evaluate(overrides: Values = {}): Values {
    const vars: Values = Object.create(null)
    for (const key of Object.keys(overrides)) ensure(this.inputs.has(key), 'Unknown input: ' + key)
    for (const f of this.document.inputs) {
      const value = Object.hasOwn(overrides, f.id) ? overrides[f.id]! : f.value
      ensure(
        Number.isFinite(value) && value >= (f.min ?? -Infinity) && value <= (f.max ?? Infinity),
        'Input out of range: ' + f.id
      )
      vars[f.id] = value
    }
    for (const f of this.document.formulas) {
      const x = valueOf(f.formula, vars)
      vars[f.id] = f.curve ? lookup(this.tables.get(f.curve.table)!, f.curve, x) : x
      ensure(Number.isFinite(vars[f.id]), 'Non-finite table value: ' + f.id)
    }
    return vars
  }
  run(id: string, values: Values, rng: () => number, limit = 0): ProcessResult {
    const p = this.processes.get(id)
    ensure(p, 'Unknown process: ' + id)
    // evaluate() produces a null-prototype dictionary shared by every trial of one seat.
    // Validated identifiers use exact lookup through `in`. Only iteration and locals are writable.
    // Preserve own-property snapshot semantics for caller-supplied or frozen dictionaries.
    const local: Values =
      Object.getPrototypeOf(values) === null && Object.isExtensible(values)
        ? Object.create(values)
        : Object.assign(Object.create(null), values)
    local.iteration = 0
    let offset = 0
    const draw =
      limit > 0
        ? () => {
            offset++
            return rng()
          }
        : rng
    for (const v of p.locals) local[v.id] = valueOf(v.initial, local, draw)
    const initial =
      limit > 0 ? Object.fromEntries(p.locals.map((q) => [q.id, local[q.id]!])) : undefined
    const trace: ProcessResult['trace'] = []
    let iterations = 0,
      stopped = false,
      truncated = false
    for (let i = 1; i <= p.maxIterations; i++) {
      iterations = local.iteration = i
      for (let index = 0; index < p.steps.length; index++) {
        const step = p.steps[index]!
        const before = offset
        const skipped = step.when != null && !valueOf(step.when, local, draw)
        if (skipped && !limit) continue
        const patch: Values = {}
        if (!skipped) {
          for (const [k, v] of Object.entries(step.set)) patch[k] = valueOf(v, local, draw)
          Object.assign(local, patch)
        }
        if (trace.length < limit)
          trace.push({
            iteration: i,
            step: step.name,
            values: patch,
            index,
            skipped,
            offset: before
          })
        else if (limit > 0) truncated = true
      }
      if (valueOf(p.until, local)) {
        stopped = true
        break
      }
    }
    return {
      process: id,
      success: !!valueOf(p.success, local),
      iterations,
      stopped,
      initial,
      values: Object.fromEntries(p.locals.map((q) => [q.id, local[q.id]!])),
      trace,
      truncated
    }
  }
}
export function processSeed(seed: number, process: string) {
  let stream = seed | 0
  for (const c of process) stream = Math.imul(stream ^ c.charCodeAt(0), 16777619)
  return stream >>> 0
}
export function sampleNumerical(doc: NumericalDocument, inputs: Values = {}, traceLimit = 500) {
  const kernel = new NumericalKernel(doc),
    values = kernel.evaluate(inputs)
  const results = doc.processes.map((p) => {
    let wins = 0,
      steps = 0
    const sums: Values = Object.create(null)
    let sample: ProcessResult | undefined
    const stream = processSeed(doc.seed, p.id)
    for (let i = 0; i < doc.runs; i++) {
      const r = kernel.run(p.id, values, createMxRng((stream + i * 7919) >>> 0), i ? 0 : traceLimit)
      sample ??= r
      wins += Number(r.success)
      steps += r.iterations
      for (const [k, v] of Object.entries(r.values)) sums[k] = (sums[k] ?? 0) + v / doc.runs
    }
    return {
      id: p.id,
      rate: wins / doc.runs,
      meanSteps: steps / doc.runs,
      means: { ...sums },
      sample: sample!
    }
  })
  return { values: { ...values }, results, runs: doc.runs, seed: doc.seed }
}
