import { SettlementProbe, type Explanation } from '../simulation/probe'
import type { MxRunResult } from '../machinationsV2'
import type { SimulationInputs } from '../simulation/types'
import type { Ledger } from './ledger'
import { installDefense } from './defense'
import { installDraft, installMarket } from './market'
import { installNative } from './native'
import { assertPlan } from './plan'
import { EconomyRuntime } from './runtime'
import { explainLookups } from '../simulation/probe'
import type { EconomyPlan, EconomyResult, Experiment, Distribution, Scenario } from './model'

export interface RunRequest extends SimulationInputs {
  scenario?: string
  seed?: number
  /** Keep totals accurate without storing all traces for each Monte Carlo sample. */
  limit?: number
  nativeRun?: MxRunResult
  track?: string
  onProgress?: (completed: number, total: number) => void
}
const baseline: Scenario = { id: 'baseline', name: 'Baseline', params: {} }
function execute(
  plan: EconomyPlan,
  request: RunRequest,
  observe?: (step: number, ledger: Ledger) => void,
  probe?: SettlementProbe
) {
  const active = request.scenario ?? plan.settings.scenario
  if (request.build && !plan.simulation) throw new Error('Enable joint simulation to bind a build.')
  const variant =
    active && active !== 'baseline' ? plan.scenarios.find((s) => s.id === active) : baseline
  if (!variant) throw new Error('Unknown scenario: ' + active)
  if (!Number.isSafeInteger(request.seed ?? plan.settings.seed))
    throw new Error('Invalid experiment seed')
  if (
    request.limit != null &&
    (!Number.isInteger(request.limit) || request.limit < 0 || request.limit > 100000)
  )
    throw new Error('Invalid detail limit')
  const runtime = new EconomyRuntime(
    plan,
    variant,
    request.seed ?? plan.settings.seed,
    request.limit ?? 20000,
    request,
    probe
  )
  for (const d of plan.drivers) {
    if (!runtime.active.has(d.module)) continue
    switch (d.kind) {
      case 'market':
        installMarket(runtime, d.module)
        break
      case 'draft':
        installDraft(runtime, d.module)
        break
      case 'defense':
        installDefense(runtime, d.module)
        break
      case 'mx':
        if (!request.native) throw new Error('A linked mechanics document is required')
        installNative(runtime, d, request.native, request.nativeRun)
        break
    }
  }
  return runtime.run(observe)
}

export function explainTransaction(
  plan: EconomyPlan,
  transaction: string,
  request: RunRequest = {}
): Explanation {
  assertPlan(plan)
  if (!/^[1-9][0-9]*$/.test(transaction)) throw new Error('Invalid transaction ID')
  const probe = new SettlementProbe(
    transaction,
    request.seed ?? plan.settings.seed,
    request.scenario ?? plan.settings.scenario ?? 'baseline'
  )
  execute(plan, { ...request, limit: 0 }, undefined, probe)
  if (!probe.result) throw new Error('Transaction not found in this run: ' + transaction)
  const d = request.numerical ?? plan.simulation?.snapshot?.numerical
  if (d && probe.result.frame)
    probe.result.frame.lookups = explainLookups(plan, d, probe.result.frame)
  return probe.result
}

export function simulateEconomy(
  plan: EconomyPlan,
  request: RunRequest = {},
  observe?: (step: number, ledger: Ledger) => void
): EconomyResult {
  assertPlan(plan)
  return execute(plan, request, observe)
}

/** Quantiles are interpolated between order statistics. No cross-unit summation. */
export function distribution(values: number[]): Distribution {
  if (!values.length) throw new Error('Empty distribution')
  const samples = values.slice().sort((a, b) => a - b)
  const q = (p: number) => {
    const k = p * (samples.length - 1),
      lo = Math.floor(k),
      hi = Math.ceil(k)
    return samples[lo]! + (samples[hi]! - samples[lo]!) * (k - lo)
  }
  return {
    mean: samples.reduce((a, b) => a + b, 0) / samples.length,
    p10: q(0.1),
    p50: q(0.5),
    p90: q(0.9),
    min: samples[0]!,
    max: samples[samples.length - 1]!
  }
}

export function experiment(plan: EconomyPlan, request: RunRequest = {}): Experiment {
  assertPlan(plan)
  const { runs, players } = plan.settings
  const seed = request.seed ?? plan.settings.seed
  const resource = request.track ?? plan.settings.track
  const count = Math.min(plan.settings.ticks, 250, Math.max(2, Math.floor(500000 / runs)))
  const series = new Map<number, number[]>()
  for (let i = 0; i <= count; i++) series.set(Math.round((i * plan.settings.ticks) / count), [])
  const observe = resource
    ? (step: number, ledger: Ledger) => series.get(step)?.push(ledger.total(resource))
    : undefined
  const sample = execute(plan, request, observe)
  const metrics: Record<string, number>[] = []
  const rows = plan.resources.map(() => ({
    issued: [] as number[],
    consumed: [] as number[],
    closing: [] as number[]
  }))
  for (let i = 0; i < runs; i++) {
    const result =
      i === 0
        ? sample
        : execute(
            plan,
            { ...request, nativeRun: undefined, limit: 0, seed: seed + i * 7919 },
            observe
          )
    metrics.push(result.metrics)
    result.balances.forEach((b, j) => {
      if (b.difference) throw new Error('Unbalanced account: ' + b.resource)
      rows[j]!.issued.push(b.issued)
      rows[j]!.consumed.push(b.consumed)
      rows[j]!.closing.push(b.closing)
    })
    request.onProgress?.(i + 1, runs)
  }
  const keys = new Set(metrics.flatMap((m) => Object.keys(m)))
  return {
    scenario: sample.scenario,
    runs,
    seed,
    players,
    sample,
    ...(resource
      ? {
          timeline: {
            resource,
            steps: [...series.keys()],
            values: [...series.values()].map(distribution)
          }
        }
      : {}),
    metrics: Object.fromEntries(
      [...keys].map((key) => [key, distribution(metrics.map((m) => m[key] ?? 0))])
    ),
    resources: Object.fromEntries(
      plan.resources.map((r, j) => {
        const d = rows[j]!
        return [
          r.id,
          {
            issued: distribution(d.issued),
            consumed: distribution(d.consumed),
            closing: distribution(d.closing)
          }
        ]
      })
    )
  }
}

export function compareEconomies(
  plan: EconomyPlan,
  ids: string[],
  request: RunRequest = {}
): Experiment[] {
  // Use identical seeds and player counts, then isolate rules, inventory and progress per variant.
  const scenarios = [...new Set(ids)]
  const { runs, players, ticks } = plan.settings
  if (
    !scenarios.length ||
    scenarios.length > 32 ||
    scenarios.length * players * runs * ticks > 4000000
  )
    throw new Error('Select 1–32 scenarios and reduce experiment size')
  return scenarios.map((scenario, index) =>
    experiment(plan, {
      ...request,
      scenario,
      onProgress: (done, total) =>
        request.onProgress?.(total * index + done, total * scenarios.length)
    })
  )
}
