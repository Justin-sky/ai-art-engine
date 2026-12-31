import { playAdapter, type AdapterDraftStats } from '../adapters/play'
import { mappedTarget } from './process'
import { BuildKernel, mapBuildInputs, selectLoadout, validateBindings } from '../build/kernel'
import { createMxRng } from '../machinationsV2'
import { NumericalKernel, processSeed, ensure, type Values } from '../simulation/numeric'
import type { TrialProject } from '../levels/trials'
import type { Level } from '../levels/types'
import { simulateDraft, type DraftStats } from './kernel'
import type { DraftConfig, DraftPolicy, DraftRun, DraftSimulation } from './types'

export interface DraftJob {
  draft: DraftConfig
  run: DraftRun
  samples: number
  battle?: { project: TrialProject; level: Level }
}
export interface DraftComparison {
  baseline: number
  wins: Partial<Record<DraftPolicy, number>>
}
export interface DraftReport extends AdapterDraftStats {
  stats: DraftStats[]
  comparison?: DraftComparison
  warning?: string
}

type Battle = NonNullable<DraftJob['battle']>

// Common random numbers across policies, independent of the stream generating offers.
function prepareComparison(
  { project: p }: Battle,
  {
    process,
    inputs: bindings,
    overrides,
    opponent
  }: DraftSimulation & { overrides: Values; opponent?: string },
  seed: number
) {
  const { numerical, build } = p
  const kernel = new NumericalKernel(numerical)
  ensure(kernel.processes.has(process), 'Missing process · ' + process)
  if (build) validateBindings(build, numerical)
  const engine = build && new BuildKernel(build)
  const resolved = engine?.resolve(undefined, false)
  if (resolved) ensure(!resolved.issues.length, 'Invalid loadout · ' + resolved.id)
  const other =
    build && engine && opponent && Object.keys(build.bindings.other).length
      ? engine.resolve(selectLoadout(build, opponent), false)
      : undefined
  if (other) ensure(!other.issues.length, 'Invalid opponent · ' + other.id)
  const own = build && resolved ? mapBuildInputs(build, resolved, other) : {}
  const inputs: Values = { ...own, ...overrides }
  const base = kernel.evaluate(inputs)
  const stream = processSeed(seed, process)
  const entries = Object.entries(bindings)
  return (index: number, effects?: Values) => {
    let values = base
    if (effects) {
      const updated = { ...inputs }
      for (const [key, input] of entries) {
        if (effects[key]) updated[input] = base[input]! + effects[key]!
      }
      values = kernel.evaluate(updated)
    }
    return Number(kernel.run(process, values, createMxRng((stream + 7919 * index) >>> 0)).success)
  }
}

export function analyzeDraft(
  { draft, run, samples, battle }: DraftJob,
  progress?: (done: number, total: number) => void
): DraftReport {
  const report: DraftReport = { stats: [] }
  let test: ReturnType<typeof prepareComparison> | undefined
  function skip(e: unknown) {
    test = undefined
    delete report.comparison
    report.warning = String(e).slice(0, 500)
  }
  const adapter = playAdapter(draft.mode)
  const target = adapter?.draftTarget
  if (battle && (target || draft.simulation)) {
    try {
      const mapping = target
        ? target(battle.project, battle.level)
        : mappedTarget(battle, draft.simulation!, samples * (run.tag ? 4 : 3))
      test = prepareComparison(battle, mapping, run.seed)
      report.comparison = { baseline: 0, wins: {} }
    } catch (e) {
      skip(e)
    }
  }
  const policies: DraftPolicy[] = run.tag ? ['priority', 'random', 'tag'] : ['priority', 'random']
  report.stats = simulateDraft(
    draft,
    run,
    policies,
    samples,
    progress,
    (policy, index, effects) => {
      const comparison = report.comparison
      if (!test || !comparison) return
      try {
        if (policy === policies[0]) comparison.baseline += test(index)
        comparison.wins[policy] = (comparison.wins[policy] ?? 0) + test(index, effects)
      } catch (e) {
        skip(e)
      }
    }
  )
  if (report.comparison && adapter?.draftResult)
    Object.assign(report, adapter.draftResult(report.comparison))
  return report
}
