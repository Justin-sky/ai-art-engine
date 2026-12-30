import type { EconomyPlan, Distribution } from '../economy/model'
import { distribution, simulateEconomy, type RunRequest } from '../economy/experiment'
import { assertPlan } from '../economy/plan'
import { applyParameters } from './optimize'
import { ensure, type Values } from './numeric'

export interface BalanceSpec {
  params: Values
  resource: string
  /** The selected player's wallet, or the aggregate across wallets. */
  owner?: number
  target: number
}
export interface PairedMetric {
  key: string
  a: Distribution
  b: Distribution
  difference: Distribution
  increased: number
  decreased: number
  unchanged: number
}
export interface BalanceReport {
  spec: BalanceSpec
  scenario: string
  seed: number
  runs: number
  ticks: number
  players: number
  timeline: { step: number; a: Distribution; b: Distribution }[]
  reached: {
    a: number
    b: number
    both: number
    onlyA: number
    onlyB: number
    neither: number
    firstA?: Distribution
    firstB?: Distribution
    paired?: Distribution
  }
  closing: PairedMetric
  emptyFraction: PairedMetric
  totals: PairedMetric[]
  issued: PairedMetric[]
  consumed: PairedMetric[]
  expired: PairedMetric[]
  metrics: PairedMetric[]
}
function pair(key: string, a: number[], b: number[]): PairedMetric {
  const delta = b.map((x, i) => x - a[i]!)
  const increased = delta.filter((v) => v > 0).length,
    decreased = delta.filter((v) => v < 0).length
  return {
    key,
    a: distribution(a),
    b: distribution(b),
    difference: distribution(delta),
    increased,
    decreased,
    unchanged: a.length - increased - decreased
  }
}
const dist = (values: number[]) => (values.length ? distribution(values) : undefined)
/** Two immutable plans share each random seed. First passage is sampled at the opening
 * and after each full tick. Unreached runs remain censored and never become zero times. */
export function compareBalance(
  plan: EconomyPlan,
  spec: BalanceSpec,
  req: RunRequest = {}
): BalanceReport {
  assertPlan(plan)
  const { runs, ticks, players } = plan.settings
  const seed = req.seed ?? plan.settings.seed
  const scenario = req.scenario ?? plan.settings.scenario ?? 'baseline'
  const r = plan.resources.find((r) => r.id === spec?.resource)
  ensure(
    r && Number.isFinite(spec.target) && spec.target > 0,
    'Choose a known resource and a positive target'
  )
  ensure(
    spec.owner == null ||
      (Number.isSafeInteger(spec.owner) &&
        spec.owner >= 1 &&
        spec.owner <= players &&
        r.scope !== 'world'),
    'Invalid wallet for the selected resource'
  )
  ensure(
    spec.params &&
      typeof spec.params === 'object' &&
      !Array.isArray(spec.params) &&
      Object.keys(spec.params).length,
    'Choose at least one parameter'
  )
  ensure(
    2 * ticks * players * runs <= 4000000 && 2 * runs * plan.resources.length <= 2000000,
    'Balance experiment too large'
  )
  const variant = applyParameters(plan, scenario, spec.params)
  const count = Math.min(ticks, 180, Math.max(2, Math.floor(200000 / runs)))
  const steps = new Set(
    Array.from({ length: count + 1 }, (_, i) => Math.round((i * ticks) / count))
  )
  const series = new Map([...steps].map((n) => [n, { a: [] as number[], b: [] as number[] }]))
  function batch(p: EconomyPlan, side: 'a' | 'b') {
    const hits: (number | undefined)[] = [],
      final: number[] = [],
      empty: number[] = [],
      metrics: Values[] = []
    const seriesByResource = () => p.resources.map(() => [] as number[])
    const balances = seriesByResource(),
      issued = seriesByResource(),
      consumed = seriesByResource(),
      expired = seriesByResource()
    for (let i = 0; i < runs; i++) {
      let first: number | undefined,
        zeros = 0,
        last = 0
      const result = simulateEconomy(
        p,
        { ...req, seed: seed + i * 7919, scenario, limit: 0, nativeRun: undefined },
        (step, ledger) => {
          last = spec.owner
            ? ledger.balance(spec.owner, spec.resource)
            : ledger.total(spec.resource)
          if (first === undefined && last >= spec.target) first = step
          if (step && last === 0) zeros++
          series.get(step)?.[side].push(last)
        }
      )
      hits.push(first)
      final.push(last)
      empty.push(zeros / ticks)
      metrics.push(result.metrics)
      result.balances.forEach((b, j) => {
        ensure(!b.difference, 'Unbalanced: ' + b.resource)
        balances[j]!.push(b.closing)
        issued[j]!.push(b.issued)
        consumed[j]!.push(b.consumed)
        expired[j]!.push(b.expired)
      })
      req.onProgress?.((side === 'b' ? runs : 0) + i + 1, 2 * runs)
    }
    return { hits, final, empty, metrics, balances, issued, consumed, expired }
  }
  const a = batch(plan, 'a'),
    b = batch(variant, 'b')
  const tA: number[] = [],
    tB: number[] = [],
    both: number[] = []
  for (let i = 0; i < runs; i++) {
    const x = a.hits[i],
      y = b.hits[i]
    if (x !== undefined) tA.push(x)
    if (y !== undefined) tB.push(y)
    if (x !== undefined && y !== undefined) both.push(y - x)
  }
  const keys = [...new Set([...a.metrics, ...b.metrics].flatMap((x) => Object.keys(x)))]
  const metrics = keys.map((key) =>
    pair(
      key,
      a.metrics.map((x) => x[key] ?? 0),
      b.metrics.map((x) => x[key] ?? 0)
    )
  )
  const aggregate = (field: 'balances' | 'issued' | 'consumed' | 'expired') =>
    plan.resources.map((q, j) => pair(q.id, a[field][j]!, b[field][j]!)).sort(byChange)
  const byChange = (u: PairedMetric, v: PairedMetric) =>
    Math.abs(v.difference.mean) / Math.max(1, Math.abs(v.a.mean)) -
    Math.abs(u.difference.mean) / Math.max(1, Math.abs(u.a.mean))
  return {
    spec,
    scenario,
    seed,
    runs,
    ticks,
    players,
    metrics: metrics.sort(byChange),
    totals: aggregate('balances'),
    issued: aggregate('issued'),
    consumed: aggregate('consumed'),
    expired: aggregate('expired'),
    timeline: [...series].map(([step, x]) => ({
      step,
      a: distribution(x.a),
      b: distribution(x.b)
    })),
    reached: {
      a: tA.length,
      b: tB.length,
      both: both.length,
      onlyA: tA.length - both.length,
      onlyB: tB.length - both.length,
      neither: runs - tA.length - tB.length + both.length,
      firstA: dist(tA),
      firstB: dist(tB),
      paired: dist(both)
    },
    closing: pair(r.id, a.final, b.final),
    emptyFraction: pair(r.id, a.empty, b.empty)
  }
}
