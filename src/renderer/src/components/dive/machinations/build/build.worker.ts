import { analyzeBuild } from '@shared/gameAssets/build/analyze'
import type { BuildDocument } from '@shared/gameAssets/build/types'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'
const worker = self as unknown as {
  onmessage: (
    ev: MessageEvent<{
      doc: BuildDocument
      numerical?: NumericalDocument
      search: boolean
      matrix: boolean
    }>
  ) => void
  postMessage: (msg: unknown) => void
}
worker.onmessage = ({ data: { doc, numerical, search, matrix } }) => {
  let last = ''
  try {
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
