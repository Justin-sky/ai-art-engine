import type { EconomyPlan, Distribution } from '../economy/model'
import { experiment, type RunRequest } from '../economy/experiment'
import { ensure, list, type Values } from './numeric'

export interface SearchAxis {
  key: string
  values: number[]
}
export interface SearchGoal {
  kind: 'balance' | 'issued' | 'consumed' | 'metric'
  key: string
  stat?: keyof Distribution
  target: number
  weight?: number
  scale?: number
  /** Hard feasible interval for the selected statistic. */
  min?: number
  max?: number
}
export interface SearchSpec {
  axes: SearchAxis[]
  goals: SearchGoal[]
}
export interface SearchPoint {
  params: Values
  values: number[]
  loss: number
  feasible: boolean
}
export interface SearchReport {
  scenario: string
  spec: SearchSpec
  points: SearchPoint[]
}

/** Parameters of a named policy are local overrides. Baseline participants use defaults. */
export function applyParameters(plan: EconomyPlan, scenario: string, values: Values): EconomyPlan {
  const s = plan.scenarios.find((x) => x.id === scenario)
  ensure(scenario === 'baseline' || s, 'Unknown scenario: ' + scenario)
  const targets = new Set(s?.cohorts?.map((x) => x.scenario) ?? [scenario])
  for (const [key, value] of Object.entries(values)) {
    const p = plan.params.find((x) => x.key === key)
    ensure(
      p && Number.isFinite(value) && value >= (p.min ?? -Infinity) && value <= (p.max ?? Infinity),
      'Parameter outside range: ' + key
    )
  }
  return {
    ...plan,
    params: plan.params.map((p) =>
      targets.has('baseline') && Object.hasOwn(values, p.key) ? { ...p, value: values[p.key]! } : p
    ),
    scenarios: plan.scenarios.map((v) =>
      targets.has(v.id) ? { ...v, params: { ...v.params, ...values } } : v
    )
  }
}
/** Bounded Cartesian search, common random numbers, deterministic tie order.
 * Only store the goal values. The original plan is never changed. */
export function optimize(
  plan: EconomyPlan,
  spec: SearchSpec,
  request: RunRequest = {}
): SearchReport {
  ensure(
    list(spec.axes, 4, 'axes').length && list(spec.goals, 16, 'goals').length,
    'Missing axes or goals'
  )
  const axes = spec.axes.map((a) => ({
    key: a.key,
    values: [...new Set(list(a.values, 128, a.key))]
  }))
  ensure(new Set(axes.map((a) => a.key)).size === axes.length, 'Duplicate axis')
  const count = axes.reduce((n, a) => n * a.values.length, 1)
  const { players, ticks, runs } = plan.settings
  ensure(
    count > 0 && count <= 256 && count * players * ticks * runs <= 4000000,
    'Search too large or empty'
  )
  const scenario = request.scenario ?? plan.settings.scenario ?? 'baseline'
  for (const axis of axes)
    for (const value of axis.values) applyParameters(plan, scenario, { [axis.key]: value })
  for (const g of spec.goals) {
    ensure(
      ['balance', 'issued', 'consumed', 'metric'].includes(g.kind) &&
        ['mean', 'min', 'max', 'p10', 'p50', 'p90'].includes(g.stat ?? 'mean') &&
        Number.isFinite(g.target) &&
        [g.weight ?? 1, g.scale ?? 1].every((n) => Number.isFinite(n) && n > 0) &&
        [g.min, g.max].every((n) => n === undefined || Number.isFinite(n)) &&
        (g.min ?? -Infinity) <= (g.max ?? Infinity),
      'Invalid goal: ' + g.key
    )
  }
  const points: SearchPoint[] = []
  function search(i: number, params: Values) {
    const axis = axes[i]
    if (axis) {
      for (const value of axis.values) search(i + 1, { ...params, [axis.key]: value })
      return
    }
    const experimentPlan = applyParameters(plan, scenario, params)
    const result = experiment(experimentPlan, {
      ...request,
      scenario,
      limit: 0,
      onProgress: (n, total) => request.onProgress?.(points.length * total + n, count * total)
    })
    let loss = 0,
      feasible = true
    const values = spec.goals.map((g) => {
      const distribution =
        g.kind === 'metric'
          ? result.metrics[g.key]
          : result.resources[g.key]?.[g.kind === 'balance' ? 'closing' : g.kind]
      const value = distribution?.[g.stat ?? 'mean']
      ensure(
        typeof value === 'number' && Number.isFinite(value),
        'Unknown or non-finite result: ' + g.key
      )
      if (value < (g.min ?? -Infinity) || value > (g.max ?? Infinity)) feasible = false
      loss +=
        (g.weight ?? 1) * ((value - g.target) / (g.scale ?? Math.max(1, Math.abs(g.target)))) ** 2
      return value
    })
    ensure(Number.isFinite(loss), 'Loss overflow')
    points.push({ params, values, loss, feasible })
  }
  search(0, {})
  points.sort((a, b) => Number(b.feasible) - Number(a.feasible) || a.loss - b.loss)
  return { scenario, spec, points }
}
