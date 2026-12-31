import {
  previewBalance,
  tuneBalance,
  type BalanceSpec,
  type BalanceReport
} from '@shared/gameAssets/analysis/balance'
import type { ImpactReport } from '@shared/gameAssets/analysis/impact'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'

export type BalanceJob =
  | { op: 'search'; project: AnalysisProject; spec: BalanceSpec }
  | { op: 'preview'; project: AnalysisProject; report: BalanceReport; index: number }
export type BalanceMessage =
  | { progress: [number, number] }
  | { report: BalanceReport }
  | { impact: ImpactReport }
  | { error: string }

const send = (message: BalanceMessage) => self.postMessage(message)
self.onmessage = ({ data: job }: MessageEvent<BalanceJob>) => {
  try {
    if (job.op === 'search') {
      const report = tuneBalance(job.project, job.spec, (done, total) =>
        send({ progress: [done, total] })
      )
      send({ report })
    } else {
      const option = job.report.options[job.index]
      if (!option) throw new Error('Unknown option')
      send({ impact: previewBalance(job.project, job.report, option) })
    }
  } catch (e) {
    send({ error: String(e) })
  }
}
