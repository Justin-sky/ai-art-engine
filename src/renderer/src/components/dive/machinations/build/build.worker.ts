import { analyzeBuild, measureImpact, traceDuel } from '@shared/gameAssets/build/analyze'
import type { BuildDocument } from '@shared/gameAssets/build/types'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'
const worker = self as unknown as {
  onmessage: (
    ev: MessageEvent<
      | { doc: BuildDocument; numerical: NumericalDocument; opponent: string }
      | {
          doc: BuildDocument
          numerical: NumericalDocument
          row: string
          column: string
          seed: number
        }
      | {
          doc: BuildDocument
          numerical?: NumericalDocument
          search: boolean
          matrix: boolean
        }
    >
  ) => void
  postMessage: (msg: unknown) => void
}
worker.onmessage = ({ data }) => {
  let last = ''
  try {
    if ('row' in data) {
      worker.postMessage({
        trace: traceDuel(data.doc, data.numerical, data.row, data.column, data.seed)
      })
      return
    }
    if ('opponent' in data) {
      worker.postMessage({ sample: measureImpact(data.doc, data.numerical, data.opponent) })
      return
    }
    const { doc, numerical, search, matrix } = data
    const report = analyzeBuild(doc, {
      numerical,
      search,
      matrix,
      progress(phase, done, total) {
        const progress = Math.floor((100 * done) / Math.max(1, total))
        if (last !== phase + progress) {
          last = phase + progress
          worker.postMessage({ phase, progress })
        }
      }
    })
    worker.postMessage({ report })
  } catch (e) {
    worker.postMessage({ error: e instanceof Error ? e.message : String(e) })
  }
}
