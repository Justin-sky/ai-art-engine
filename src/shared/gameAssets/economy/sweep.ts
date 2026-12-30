import { experiment, type RunRequest } from './experiment'
import type { EconomyPlan, Distribution } from './model'

export interface SweepRequest {
  key: string
  values: number[]
  /** Resource closing distribution, or a metric such as clearRate. */
  target: { kind: 'balance' | 'metric'; key: string; goal?: number }
}
export interface SweepReport {
  key: string
  target: SweepRequest['target']
  points: { value: number; stats: Distribution }[]
  closest?: { value: number; mean: number; error: number }
}
export function sweep(plan: EconomyPlan, scan: SweepRequest, req: RunRequest = {}): SweepReport {
  const variable = plan.params.find((p) => p.key === scan.key)
  if (!variable) throw new Error('Unknown experiment parameter: ' + scan.key)
  const values = [...new Set(scan.values)]
  const { runs, ticks, players } = plan.settings
  if (values.length < 2 || values.length > 30 || values.length * runs * ticks * players > 4000000)
    throw new Error('Expected 2–30 values within the experiment budget')
  const id = req.scenario ?? plan.settings.scenario ?? 'baseline'
  const scenario = plan.scenarios.find((s) => s.id === id)
  if (scenario?.cohorts) throw new Error('Choose a single policy before scanning')
  const result: SweepReport = { key: scan.key, target: scan.target, points: [] }
  const goal = scan.target.goal
  if (goal != null && !Number.isFinite(goal)) throw new Error('Invalid goal')
  for (const [i, value] of values.entries()) {
    const adjusted: EconomyPlan = {
      ...plan,
      params: plan.params.map((p) => (p === variable ? { ...p, value } : p)),
      scenarios: plan.scenarios.map((s) =>
        s === scenario ? { ...s, params: { ...s.params, [scan.key]: value } } : s
      )
    }
    const run = experiment(adjusted, {
      ...req,
      limit: 0,
      onProgress: (done, total) => req.onProgress?.(i * total + done, values.length * total)
    })
    const d =
      scan.target.kind === 'balance'
        ? run.resources[scan.target.key]?.closing
        : run.metrics[scan.target.key]
    if (!d || typeof d.mean !== 'number')
      throw new Error('Unknown experiment output: ' + scan.target.key)
    result.points.push({ value, stats: d })
    if (goal != null) {
      const error = Math.abs(d.mean - goal)
      if (!result.closest || error < result.closest.error)
        result.closest = { value, mean: d.mean, error }
    }
  }
  return result
}
