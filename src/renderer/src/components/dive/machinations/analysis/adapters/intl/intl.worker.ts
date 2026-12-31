import { prepareCampaign, type Options } from '@shared/gameAssets/intl/battle'
import type { Movement } from '@shared/gameAssets/intl/model'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'

type Job = {
  project: AnalysisProject
  compare: boolean
  recordWave?: number
  landDrops?: Options['landDrops']
  settlement?: Options['settlement']
  extraRevival?: Options['extraRevival']
  path?: Movement[]
  resolved?: Record<number, number[]>
}
export interface Score {
  id: string
  name: string
  complete: number
  dead: number
  limited: number
  seconds: number
  waves: number
  min: number
  max: number
}
self.onmessage = ({ data }: { data: Job }) => {
  try {
    const { project, path, resolved, landDrops, settlement, extraRevival } = data
    const inputs = { path, resolved, landDrops, settlement, extraRevival }
    const run = prepareCampaign(project)
    if (!data.compare) {
      self.postMessage({ result: run({ record: true, recordWave: data.recordWave, ...inputs }) })
      return
    }
    const scores: Score[] = []
    const samples = 8
    const loadouts = project.build!.loadouts
    if (loadouts.length > 64) throw Error('Compare up to 64 loadouts')
    for (const l of loadouts) {
      const score: Score = {
        id: l.id,
        name: l.name,
        complete: 0,
        dead: 0,
        limited: 0,
        seconds: 0,
        waves: 0,
        min: 0,
        max: 0
      }
      for (let i = 0; i < samples; i++) {
        const report = run({ loadout: l.id, seed: (project.seed + i) >>> 0, ...inputs })
        if (report.status === 'dead') score.dead++
        else if (report.status === 'limit') score.limited++
        else score.complete++
        score.seconds += report.seconds / samples
        score.waves += report.waves.filter((w) => w.status === 'clear').length / samples
      }
      const p = score.complete / samples,
        z = 1.96
      const base = p + (z * z) / (2 * samples),
        half = z * Math.sqrt((p * (1 - p)) / samples + (z * z) / (4 * samples * samples))
      score.min = Math.max(0, (base - half) / (1 + (z * z) / samples))
      score.max = Math.min(1, (base + half) / (1 + (z * z) / samples))
      scores.push(score)
      self.postMessage({ done: scores.length, total: loadouts.length })
    }
    self.postMessage({
      scores: scores.sort(
        (a, b) => b.complete - a.complete || b.waves - a.waves || a.seconds - b.seconds
      )
    })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) })
  }
}
