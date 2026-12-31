import { validateMxFormula } from '../machinationsV2'
import { ensure } from '../simulation/numeric'
import { measureMetrics, runAnalysis } from './experiment'
import { previewImpact } from './impact'
import { changeValues, targets, type AnalysisProject, type Target } from './project'

export type BalanceVariable = { key: string; min: number; max: number; integer?: boolean }
export type BalanceGuard = { metric: string; min?: number; max?: number }
export interface BalanceSpec {
  variables: BalanceVariable[]
  metric: string
  goal: number
  /** Bounds apply to the metric's sample mean. */
  guards?: BalanceGuard[]
  /** Unique candidate vectors; the baseline and shortlist validation are separate. */
  budget: number
  samples: number
  validationSamples?: number
}
type Metrics = ReturnType<typeof measureMetrics>
type Vector = Record<string, number>
export interface BalanceOption {
  values: Vector
  metrics: Metrics
  validation?: Metrics
  distance: number
  movement: number
  /** Guard violations on training; constraints take priority over the target. */
  violations: string[]
  validationViolations?: string[]
  eligible: boolean
  error?: string
}
export interface BalanceReport {
  seed: number
  spec: BalanceSpec
  evaluated: number
  baseline: Metrics
  baselineValues: Vector
  validationBaseline: Metrics
  options: BalanceOption[]
  best?: BalanceOption
  rejected: { values: Vector; error: string }[]
  trainingOffset: number
  validationOffset: number
  validationSamples: number
}
export const balanceLimits = {
  variables: 4,
  guards: 4,
  budget: 160,
  samples: 256,
  trials: 5000,
  finalists: 3
}
const finalistCount = balanceLimits.finalists
export function balanceTrials(s: Pick<BalanceSpec, 'budget' | 'samples' | 'validationSamples'>) {
  return (s.budget + 1) * s.samples + (finalistCount + 1) * (s.validationSamples ?? s.samples)
}
export function balanceRange(t: Target): BalanceVariable {
  const radius = Math.max(1, Math.abs(t.value) * 0.5)
  const min = Math.max(t.min ?? -Infinity, Math.floor(t.value - radius))
  const max = Math.min(t.max ?? Infinity, Math.ceil(t.value + radius))
  return {
    key: t.key,
    min,
    max,
    integer: [min, max, t.value].every(Number.isSafeInteger) && max - min >= 2
  }
}
/** Suggest a starting point from formula dependencies and build bindings.
 * It is a convenience for the editor, not a claim that either input has an effect. */
export function balanceDefaults(p: AnalysisProject) {
  const candidates = targets(p).filter((t) => t.min == null || t.max == null || t.min < t.max)
  const byKey = new Map(candidates.map((t) => [t.key, t]))
  const deps = new Map<string, string[]>()
  for (const v of p.numerical.inputs) {
    const attr = p.build?.bindings.self[v.id] ?? p.build?.bindings.other[v.id]
    const key = attr ? 'attr.' + attr : 'input.' + v.id
    if (byKey.has(key)) deps.set(v.id, [key])
  }
  let metric = 'world.score'
  let selected: string[] = []
  for (const f of p.numerical.formulas) {
    if (typeof f.formula !== 'string') continue
    const vars = validateMxFormula(f.formula, 'register', true).referencedVars
    const groups = Array.from(vars, (id) => deps.get(id) ?? [])
    const keys = [
      ...new Set([...groups.map((x) => x[0]).filter((k): k is string => !!k), ...groups.flat()])
    ]
    deps.set(f.id, keys)
    if (keys.length > selected.length) {
      metric = 'formula.' + f.id
      selected = keys
    }
  }
  const keys = [...new Set([...selected, ...byKey.keys()])].slice(0, 2)
  return { metric, variables: keys.map((key) => balanceRange(byKey.get(key)!)) }
}
function integer(n: number, max: number) {
  return Number.isInteger(n) && n > 0 && n <= max
}
function prepare(p: AnalysisProject, s: BalanceSpec) {
  const limits = balanceLimits
  const checks = s.guards ?? []
  const validationSamples = s.validationSamples ?? s.samples
  ensure(Number.isSafeInteger(p.seed) && Number.isFinite(s.goal), 'Invalid seed or goal')
  ensure(
    Array.isArray(s.variables) &&
      integer(s.variables.length, limits.variables) &&
      Array.isArray(checks) &&
      checks.length <= limits.guards,
    'Invalid parameter or guard count'
  )
  ensure(
    integer(s.budget, limits.budget) &&
      integer(s.samples, limits.samples) &&
      integer(validationSamples, limits.samples) &&
      balanceTrials(s) <= limits.trials,
    'Invalid trial budget'
  )
  const all = new Map(targets(p).map((t) => [t.key, t]))
  const baselineValues: Vector = {}
  for (const v of s.variables) {
    const t = all.get(v.key)
    ensure(t && !Object.hasOwn(baselineValues, v.key), 'Unknown or duplicate parameter · ' + v.key)
    ensure(
      Number.isFinite(v.min) &&
        Number.isFinite(v.max) &&
        v.min < v.max &&
        Number.isFinite(v.max - v.min) &&
        v.min >= (t.min ?? -Infinity) &&
        v.max <= (t.max ?? Infinity) &&
        (v.integer === undefined || typeof v.integer === 'boolean') &&
        (!v.integer || (Number.isSafeInteger(v.min) && Number.isSafeInteger(v.max))),
      'Invalid parameter bounds · ' + v.key
    )
    baselineValues[v.key] = t.value
  }
  for (const g of checks) {
    ensure(
      (g.min !== undefined || g.max !== undefined) &&
        (g.min === undefined || Number.isFinite(g.min)) &&
        (g.max === undefined || Number.isFinite(g.max)) &&
        (g.min ?? -Infinity) <= (g.max ?? Infinity),
      'Invalid guard · ' + g.metric
    )
  }
  const names = [s.metric, ...checks.map((g) => g.metric)]
  ensure(
    names.every((n) => typeof n === 'string') && new Set(names).size === names.length,
    'Invalid or duplicate metrics'
  )
  return { baselineValues, checks, names, validationSamples }
}
const missed = (guards: BalanceGuard[], metrics: Metrics) =>
  guards
    .filter((g) => {
      const y = metrics[g.metric]!.mean
      return y < (g.min ?? -Infinity) || y > (g.max ?? Infinity)
    })
    .map((g) => g.metric)
function distance(s: BalanceSpec, m: Metrics) {
  const delta = Math.abs(m[s.metric]!.mean - s.goal)
  ensure(Number.isFinite(delta), 'Invalid target distance')
  return delta
}
function rank(a: BalanceOption, b: BalanceOption) {
  return (
    a.violations.length - b.violations.length || a.distance - b.distance || a.movement - b.movement
  )
}

// Use an exact grid when the full integer search fits. Otherwise seed with
// coordinate extremes, then alternate Halton points and shrinking local steps.
function* proposals(s: BalanceSpec, base: Vector, leader: () => Vector) {
  const vars = s.variables
  const combinations = vars.reduce((n, v) => (v.integer ? n * (v.max - v.min + 1) : Infinity), 1)
  if (combinations <= s.budget) {
    for (let i = 0; i < combinations; i++) {
      let remainder = i
      yield Object.fromEntries(
        vars.map((v) => {
          const size = v.max - v.min + 1,
            key = remainder % size
          remainder = Math.floor(remainder / size)
          return [v.key, v.min + key]
        })
      )
    }
    return
  }
  function clamp(v: BalanceVariable, n: number) {
    return Math.min(v.max, Math.max(v.min, v.integer ? Math.round(n) : n))
  }
  const vector = (fn: (v: BalanceVariable, i: number) => number) =>
    Object.fromEntries(vars.map((v, i) => [v.key, clamp(v, fn(v, i))])) as Vector
  const center = vector((v) => base[v.key]!)
  yield center
  yield vector((v) => v.min + (v.max - v.min) / 2)
  for (const v of vars) {
    yield { ...center, [v.key]: v.min }
    yield { ...center, [v.key]: v.max }
  }
  for (let bits = 0; bits < 1 << vars.length; bits++)
    yield vector((v, i) => (bits & (1 << i) ? v.max : v.min))
  const primes = [2, 3, 5, 7]
  for (let n = 1; n <= s.budget * 8; n++) {
    yield vector((v, i) => {
      const radix = primes[i]!
      let k = n,
        frac = 0
      for (let step = 1 / radix; k > 0; step /= radix) {
        frac += (k % radix) * step
        k = Math.floor(k / radix)
      }
      return v.min + frac * (v.max - v.min)
    })
    const current = leader()
    const best = vector((v) => current[v.key]!),
      v = vars[(n - 1) % vars.length]!
    const power = Math.min(24, 2 + Math.floor((n - 1) / vars.length))
    const delta = Math.max(v.integer ? 1 : 0, (v.max - v.min) * 2 ** -power)
    for (const sign of [-1, 1]) yield { ...best, [v.key]: clamp(v, best[v.key]! + sign * delta) }
  }
}

/** Search only the training block. The shortlist is fixed before checking any
 * candidate on the next block; do not use validation values to guide proposals. */
export function tuneBalance(
  p: AnalysisProject,
  request: BalanceSpec,
  progress?: (done: number, total: number) => void
): BalanceReport {
  const s = {
    ...request,
    variables: request.variables.map((v) => ({ ...v })),
    guards: request.guards?.map((g) => ({ ...g }))
  }
  const { baselineValues, checks, names, validationSamples } = prepare(p, s)
  const baseline = measureMetrics(p, names, s.samples)
  const validationBaseline = measureMetrics(p, names, validationSamples, s.samples)
  const threshold = distance(s, baseline)
  const confirmation = distance(s, validationBaseline)
  const options: BalanceOption[] = []
  const rejected: BalanceReport['rejected'] = []
  const key = (values: Vector) => s.variables.map((v) => values[v.key]).join('|')
  const seen = new Set([key(baselineValues)])
  const total = s.budget + finalistCount
  let first: BalanceOption | undefined
  let evaluated = 0
  for (const values of proposals(s, baselineValues, () => first?.values ?? baselineValues)) {
    const signature = key(values)
    if (seen.has(signature)) continue
    seen.add(signature)
    try {
      const trial = changeValues(p, values)
      const metrics = measureMetrics(trial, names, s.samples)
      const movement =
        s.variables.reduce(
          (n, v) => n + Math.abs(values[v.key]! - baselineValues[v.key]!) / (v.max - v.min),
          0
        ) / s.variables.length
      ensure(Number.isFinite(movement), 'Invalid parameter movement')
      const option: BalanceOption = {
        values,
        metrics,
        distance: distance(s, metrics),
        movement,
        violations: missed(checks, metrics),
        eligible: false
      }
      options.push(option)
      if (!first || rank(option, first) < 0) first = option
    } catch (e) {
      rejected.push({ values, error: String(e) })
    }
    evaluated++
    progress?.(evaluated, total)
    if (evaluated === s.budget) break
  }
  options.sort(rank)
  const shortlist = options
    .filter((o) => !o.violations.length && o.distance < threshold)
    .slice(0, finalistCount)
  for (const [i, option] of shortlist.entries()) {
    try {
      const trial = changeValues(p, option.values)
      option.validation = measureMetrics(trial, names, validationSamples, s.samples)
      option.validationViolations = missed(checks, option.validation)
      option.eligible =
        !option.validationViolations.length && distance(s, option.validation) < confirmation
    } catch (e) {
      option.error = String(e)
    }
    if (i + 1 < finalistCount) progress?.(s.budget + i + 1, total)
  }
  progress?.(total, total)
  return {
    seed: p.seed,
    spec: s,
    baselineValues,
    baseline,
    validationBaseline,
    trainingOffset: 0,
    validationOffset: s.samples,
    validationSamples,
    evaluated,
    options,
    rejected,
    best: shortlist.find((o) => o.eligible)
  }
}

function same(names: string[], a: Metrics, b: Metrics) {
  return names.every((name) =>
    Object.entries(a[name]!).every(([key, n]) => b[name]?.[key as keyof Metrics[string]] === n)
  )
}
/** Verify the selection against the current inputs and both disjoint sample
 * blocks; no repository values, links or original model objects are mutated. */
function verifiedBalance(p: AnalysisProject, report: BalanceReport, choice = report.best) {
  const s = report.spec
  const { baselineValues, names, checks, validationSamples } = prepare(p, s)
  ensure(
    report.seed === p.seed &&
      s.variables.every((v) => baselineValues[v.key] === report.baselineValues[v.key]),
    'Stale project'
  )
  ensure(
    choice?.eligible &&
      choice.validation &&
      Object.keys(choice.values).length === s.variables.length &&
      s.variables.every((v) => {
        const x = choice.values[v.key]!
        return (
          Number.isFinite(x) && x >= v.min && x <= v.max && (!v.integer || Number.isSafeInteger(x))
        )
      }) &&
      report.options.some(
        (o) => o.eligible && s.variables.every((v) => o.values[v.key] === choice.values[v.key])
      ),
    'Select a validated option'
  )
  const next = changeValues(p, choice.values)
  for (const [before, after, n, offset] of [
    [report.baseline, choice.metrics, s.samples, 0],
    [report.validationBaseline, choice.validation, validationSamples, s.samples]
  ] as const) {
    const current = measureMetrics(p, names, n, offset)
    const test = measureMetrics(next, names, n, offset)
    ensure(same(names, current, before) && same(names, test, after), 'Stale recommendation')
    ensure(
      !missed(checks, test).length && distance(s, test) < distance(s, current),
      'No verified improvement'
    )
  }
  return { next, values: choice.values }
}
export function applyBalance(p: AnalysisProject, report: BalanceReport, choice = report.best) {
  const { next } = verifiedBalance(p, report, choice)
  // Also check downstream model paths outside the search metrics before forking.
  runAnalysis(next)
  return next
}
export function previewBalance(p: AnalysisProject, report: BalanceReport, choice: BalanceOption) {
  const { values } = verifiedBalance(p, report, choice)
  return previewImpact(p, { values })
}
