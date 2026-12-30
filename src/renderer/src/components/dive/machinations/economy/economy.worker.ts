import { compareBalance } from '@shared/gameAssets/simulation/balance'
import {
  compareEconomies,
  experiment,
  explainTransaction
} from '@shared/gameAssets/economy/experiment'
import { optimize } from '@shared/gameAssets/simulation/optimize'
import { sweep } from '@shared/gameAssets/economy/sweep'
import type { WorkerInput, WorkerOutput } from './studio'

const worker = self as unknown as {
  onmessage: (e: MessageEvent<WorkerInput>) => void
  postMessage: (value: WorkerOutput) => void
}
worker.onmessage = ({ data }) => {
  try {
    const { plan, native, numerical, build, mode, scan, search } = data
    let previous = -1
    const onProgress = (done: number, total: number) => {
      const progress = Math.round((100 * done) / total)
      if (progress !== previous) {
        previous = progress
        worker.postMessage({ progress })
      }
    }
    if (data.inspect) {
      worker.postMessage({
        explanation: explainTransaction(plan, data.inspect.transaction, {
          native,
          numerical,
          build,
          seed: data.inspect.seed,
          scenario: data.inspect.scenario
        })
      })
      return
    }
    if (data.comparison) {
      worker.postMessage({
        comparison: compareBalance(plan, data.comparison, { native, numerical, build, onProgress })
      })
      return
    }
    if (search) {
      worker.postMessage({
        search: optimize(plan, search, { native, numerical, build, onProgress })
      })
      return
    }
    if (scan) {
      worker.postMessage({ report: sweep(plan, scan, { native, numerical, build, onProgress }) })
      return
    }
    const req = {
      native,
      numerical,
      build,
      onProgress,
      limit: mode === 'summary' ? 0 : mode === 'compare' ? 5000 : 20000
    }
    if (mode === 'single') plan.settings.runs = 1
    const results =
      mode === 'compare'
        ? compareEconomies(plan, ['baseline', ...plan.scenarios.map((s) => s.id)], req)
        : [experiment(plan, req)]
    worker.postMessage({ results })
  } catch (err) {
    worker.postMessage({ error: err instanceof Error ? err.message : String(err) })
  }
}
