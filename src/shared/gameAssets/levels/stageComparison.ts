import { ensure } from '../simulation/numeric'
import { prepareStage, type StageJob, type StagePolicy, type StageStatus } from './stage'

type Counts = { clear: number; failed: number; limit: number }
export interface StageSource {
  source: string
  draws: number
  missed: number
  empty: number
  skipped: number
  offers: number
  picks: number
  refreshes: number
}
export interface StageSample {
  seed: number
  status: Exclude<StageStatus, 'pending'>
  last: string
  picks: number
  refreshes: number
  spent: number
  hit?: boolean
}
export interface StageScore extends Counts {
  policy: StagePolicy
  rate: number
  low: number
  high: number
  gained: number
  lost: number
  meanPicks: number
  meanSpent: number
  meanRefreshes: number
  targetHits?: number
  steps: (Counts & { id: string; reached: number })[]
  sources: StageSource[]
  samples: StageSample[]
}
export interface StageComparison {
  stage: string
  loadout?: string
  seed: number
  samples: number
  partial: string[]
  rows: StageScore[]
}

const counts = () => ({ clear: 0, failed: 0, limit: 0 })
export const maxStageSamples = 4096
/** Wilson interval and paired switch counts vs. the same seeds with no rewards. */
export function compareStages(
  job: StageJob & { samples: number },
  progress?: (done: number, total: number) => void
): StageComparison {
  const { samples, level } = job
  ensure(
    Number.isInteger(samples) && samples > 0 && samples <= maxStageSamples,
    'Invalid stage sample size'
  )
  const { stage, loadout, seed, partial, play, policies, work } = prepareStage(job)
  const total = samples * policies.length
  ensure(work * total <= 40_000_000, 'Stage comparison too large. Reduce samples or step limits.')
  const rows = policies.map((policy): StageScore => ({
    ...counts(),
    policy,
    rate: 0,
    low: 0,
    high: 0,
    gained: 0,
    lost: 0,
    meanPicks: 0,
    meanSpent: 0,
    meanRefreshes: 0,
    samples: [],
    sources: [],
    steps: level.simulation!.steps.map(({ id }) => ({ id, reached: 0, ...counts() }))
  }))
  let done = 0
  for (const row of rows) {
    const sources = new Map<string, StageSource>()
    function sourceStats(source: string) {
      const summary = sources.get(source) ?? {
        source,
        draws: 0,
        missed: 0,
        empty: 0,
        skipped: 0,
        offers: 0,
        picks: 0,
        refreshes: 0
      }
      sources.set(source, summary)
      return summary
    }
    for (let i = 0; i < samples; i++) {
      const sampleSeed = ((seed >>> 0) + 7919 * i) >>> 0
      try {
        const { status, frames, draft } = play(row.policy, sampleSeed, { compact: true })
        ensure(status !== 'pending', 'Unfinished automatic stage')
        row[status]++
        row.samples.push({
          seed: sampleSeed,
          status,
          last: frames.at(-1)!.id,
          picks: draft?.selected.length ?? 0,
          refreshes: draft?.refreshes ?? 0,
          spent: draft?.spent ?? 0,
          hit: draft?.hit
        })
        for (const [n, frame] of frames.entries()) {
          ensure(frame.status !== 'pending', 'Unfinished automatic step')
          const step = row.steps[n]!
          step.reached++
          step[frame.status]++
          for (const missing of frame.missed ?? []) sourceStats(missing.source).missed++
        }
        for (const decision of draft?.steps ?? []) {
          const summary = sourceStats(decision.source!)
          summary.draws++
          summary.offers +=
            decision.offer.length + decision.history.reduce((sum, x) => sum + x.length, 0)
          if (!decision.offer.length) summary.empty++
          else if (!decision.selected.length) summary.skipped++
          summary.picks += decision.selected.length
          summary.refreshes += decision.refresh
        }
        const base = rows[0]!.samples[i]!.status
        if (base !== 'clear' && status === 'clear') row.gained++
        if (base === 'clear' && status !== 'clear') row.lost++
      } catch (e) {
        throw new Error([stage, row.policy, sampleSeed, String(e)].join(' · '))
      }
      done++
      if (done % Math.ceil(total / 100) === 0 || done === total) progress?.(done, total)
    }
    row.sources = [...sources.values()]
    row.meanPicks = row.samples.reduce((n, s) => n + s.picks, 0) / samples
    row.meanRefreshes = row.samples.reduce((n, s) => n + s.refreshes, 0) / samples
    row.meanSpent = row.samples.reduce((n, s) => n + s.spent, 0) / samples
    if (job.run?.target) row.targetHits = row.samples.filter((s) => s.hit).length
    const p = (row.rate = row.clear / samples)
    const z = 1.96,
      scale = 1 + (z * z) / samples,
      center = p + (z * z) / (2 * samples),
      width = z * Math.sqrt((p * (1 - p)) / samples + (z * z) / (4 * samples * samples))
    row.low = Math.max(0, (center - width) / scale)
    row.high = Math.min(1, (center + width) / scale)
  }
  return { stage, seed, loadout, samples, partial, rows }
}

/** Give offline clients a replayable success and failure (when present) per
 * strategy. The bulk comparison itself retains compact records only. */
export function compareStageWithReplays(job: StageJob & { samples: number }) {
  const report = compareStages(job)
  const { play } = prepareStage(job)
  const replays = report.rows.flatMap(({ policy, samples }) => {
    const seen = new Set<StageSample['status']>()
    return samples.flatMap(({ status, seed }) => {
      if (seen.has(status)) return []
      seen.add(status)
      const replay = play(policy, seed)
      ensure(replay.status === status, 'Stage replay mismatch')
      return [replay]
    })
  })
  return { ...report, replays }
}
