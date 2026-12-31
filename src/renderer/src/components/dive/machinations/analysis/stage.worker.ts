import {
  prepareStage,
  type StageJob,
  type StageOptions,
  type StagePolicy
} from '@shared/gameAssets/levels/stage'
import { compareStages } from '@shared/gameAssets/levels/stageComparison'

export type StageRequest = { job: StageJob } & (
  { samples: number } | { policy: StagePolicy | 'manual'; seed: number; options?: StageOptions }
)
self.onmessage = ({ data }: MessageEvent<StageRequest>) => {
  try {
    if ('samples' in data) {
      const report = compareStages({ ...data.job, samples: data.samples }, (done, total) =>
        self.postMessage({ done, total })
      )
      const row = report.rows[1] ?? report.rows[0]!
      const replay = prepareStage(data.job).play(row.policy, row.samples[0]!.seed)
      self.postMessage({ report, replay })
    } else {
      const replay = prepareStage(data.job).play(data.policy, data.seed, data.options)
      self.postMessage({ replay })
    }
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
