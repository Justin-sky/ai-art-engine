import { createMxRng } from '../machinationsV2'
import { needsNumbers } from '../simulation/types'
import { distribution, simulateEconomy } from '../economy/experiment'
import type { Distribution } from '../economy/model'
import { ensure, NumericalKernel, processSeed, sampleNumerical } from '../simulation/numeric'
import { changeValue, getFrame, type AnalysisProject } from './project'
import { runWorld } from './world'

function economy(p: AnalysisProject, seed: number) {
  const { numerical, build } = p
  return simulateEconomy(p.economy, {
    numerical,
    build: needsNumbers(p.economy.simulation) ? build : undefined,
    limit: 0,
    seed
  })
}
export function runAnalysis(p: AnalysisProject) {
  const frame = getFrame(p)
  const world = runWorld(p.world, p.seed, frame.inputs, p.lang, frame.opponentInputs)
  const { results, runs } = sampleNumerical({ ...p.numerical, seed: p.seed }, frame.overrides, 0)
  const { balances, metrics, counts, scenario } = economy(p, p.seed)
  const measures: Record<string, number> = {}
  for (const [k, v] of Object.entries(world.metrics)) measures['world.' + k] = v
  for (const f of p.numerical.formulas) measures['formula.' + f.id] = frame.values[f.id]!
  for (const r of results) measures['rate.' + r.id] = r.rate * 100
  for (const r of balances) measures['balance.' + r.resource] = r.closing
  return {
    sweep: p.sweep ? compareRows(p, frame.overrides) : undefined,
    frame,
    world,
    runs,
    measures,
    processes: results.map((x) => ({ id: x.id, rate: x.rate, steps: x.meanSteps })),
    economy: { balances, metrics, counts, scenario }
  }
}
export type AnalysisResult = ReturnType<typeof runAnalysis>
function compareRows(p: AnalysisProject, overrides: Record<string, number>) {
  const spec = p.sweep!
  const table = p.numerical.tables.find((t) => t.id === spec.table)
  ensure(
    table &&
      table.rows.length <= 1000 &&
      typeof spec.description === 'string' &&
      Array.isArray(spec.inputs) &&
      Array.isArray(spec.outputs) &&
      spec.outputs.length > 0 &&
      spec.outputs.length <= 24,
    'Invalid comparison table'
  )
  const vars = [...p.numerical.inputs, ...p.numerical.formulas]
  const kernel = new NumericalKernel(p.numerical)
  const labels = spec.outputs.map((id) => {
    const variable = vars.find((v) => v.id === id)
    ensure(variable, 'Unknown comparison output · ' + id)
    return variable.name
  })
  ensure(
    table.columns.some((c) => c.id === spec.key) &&
      spec.inputs.length <= 64 &&
      spec.inputs.every(
        (k) => p.numerical.inputs.some((v) => v.id === k) && table.columns.some((c) => c.id === k)
      ),
    'Invalid comparison columns'
  )
  const rows = table.rows.map((row) => {
    const inputs = Object.fromEntries(spec.inputs.map((k) => [k, row[k]!]))
    const values = kernel.evaluate({ ...overrides, ...inputs })
    return { key: row[spec.key]!, values: spec.outputs.map((k) => values[k]!) }
  })
  return { name: table.name, description: spec.description, labels, rows }
}
export interface TuningSpec {
  key: string
  metric: string
  goal: number
  min: number
  max: number
  steps: number
  samples: number
  integer: boolean
}
/** Resolve all metrics against the same frame and trial stream. A nonzero offset
 * starts a disjoint block for validation without changing the input project. */
export function measureMetrics(
  p: AnalysisProject,
  metrics: string[],
  samples: number,
  offset = 0
): Record<string, Distribution> {
  ensure(
    Number.isInteger(samples) &&
      samples > 0 &&
      samples <= 500 &&
      Number.isInteger(offset) &&
      offset >= 0 &&
      offset <= 500 &&
      metrics.length > 0 &&
      metrics.length <= 5 &&
      new Set(metrics).size === metrics.length,
    'Invalid metrics or sampling block'
  )
  const frame = getFrame(p)
  const series = metrics.map((metric) => {
    const [kind, id, ...extra] = metric.split('.')
    ensure(kind && id && !extra.length, 'Invalid metric · ' + metric)
    if (kind === 'formula')
      ensure(
        p.numerical.formulas.some((f) => f.id === id),
        'Unknown formula · ' + id
      )
    return { metric, kind, id, stream: processSeed(p.seed, id), observations: [] as number[] }
  })
  const kernel = series.some((s) => s.kind === 'rate')
    ? new NumericalKernel(p.numerical)
    : undefined
  for (let i = offset; i < offset + samples; i++) {
    const seed = ((p.seed >>> 0) + i * 7919) >>> 0
    let world: ReturnType<typeof runWorld> | undefined
    let plan: ReturnType<typeof economy> | undefined
    for (const { kind, id, stream, observations, metric } of series) {
      let y: number | undefined
      if (kind === 'rate') {
        const rng = createMxRng((stream + i * 7919) >>> 0)
        y = Number(kernel!.run(id, frame.values, rng, 0).success) * 100
      } else if (kind === 'formula') y = frame.values[id]
      else if (kind === 'world') {
        world ??= runWorld(p.world, seed, frame.inputs, p.lang, frame.opponentInputs)
        y = world.metrics[id]
      } else if (kind === 'balance') {
        plan ??= economy(p, seed)
        y = plan.balances.find((b) => b.resource === id)?.closing
      }
      ensure(typeof y === 'number' && Number.isFinite(y), 'Invalid metric · ' + metric)
      observations.push(y)
    }
  }
  return Object.fromEntries(
    series.map(({ metric, observations }) => {
      // Constant decimal inputs must remain exactly on an inclusive guard bound.
      const first = observations[0]!
      const d = distribution(observations.every((n) => n === first) ? [first] : observations)
      ensure(Object.values(d).every(Number.isFinite), 'Non-finite distribution · ' + metric)
      return [metric, d]
    })
  )
}
function measure(p: AnalysisProject, s: TuningSpec) {
  return measureMetrics(p, [s.metric], s.samples)[s.metric]!
}
export function tuneAnalysis(
  p: AnalysisProject,
  s: TuningSpec,
  progress?: (done: number, total: number) => void
) {
  ensure(
    [s.min, s.max, s.goal].every(Number.isFinite) &&
      s.max > s.min &&
      Number.isFinite(s.max - s.min) &&
      Number.isInteger(s.steps) &&
      s.steps >= 2 &&
      s.steps <= 101 &&
      Number.isInteger(s.samples) &&
      s.samples > 0 &&
      s.samples <= 500 &&
      s.samples * s.steps <= 3000,
    'Invalid search range or sampling budget'
  )
  const old =
    p.build?.attributes.find((v) => 'attr.' + v.id === s.key) ??
    p.numerical.inputs.find((v) => 'input.' + v.id === s.key) ??
    p.economy.params.find((v) => 'param.' + v.key === s.key)
  ensure(old, 'Unknown parameter')
  const baseline = { value: old.value, ...measure(p, s) }
  const points: (typeof baseline)[] = []
  const rejected: { value: number; error: string }[] = []
  const seen = new Set<number>()
  for (let i = 0; i < s.steps; i++) {
    const n = i === s.steps - 1 ? s.max : s.min + (i / (s.steps - 1)) * (s.max - s.min)
    const value = s.integer
      ? Math.round(n)
      : i === 0 || i === s.steps - 1
        ? n
        : Number(n.toPrecision(15))
    if (value < s.min || value > s.max || seen.has(value)) continue
    seen.add(value)
    try {
      const next = changeValue(p, s.key, value)
      const d = measure(next, s)
      points.push({ value, ...d })
    } catch (err) {
      rejected.push({ value, error: String(err) })
    }
    progress?.(i + 1, s.steps)
  }
  ensure(points.length >= 2, rejected[0]?.error ?? 'At least two distinct valid values required')
  const best = points
    .slice()
    .sort(
      (a, b) =>
        Math.abs(a.mean - s.goal) - Math.abs(b.mean - s.goal) ||
        Math.abs(a.value - old.value) - Math.abs(b.value - old.value)
    )[0]!
  return {
    spec: s,
    points,
    baseline,
    best,
    rejected,
    flat: points.every((pt) => pt.mean === points[0]!.mean),
    improved: Math.abs(best.mean - s.goal) < Math.abs(baseline.mean - s.goal)
  }
}
export type TuningReport = ReturnType<typeof tuneAnalysis>
