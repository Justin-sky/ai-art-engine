import { sampleNumerical } from '@shared/gameAssets/simulation/numeric'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'
self.onmessage = (ev: MessageEvent<NumericalDocument>) => {
  try {
    self.postMessage({ result: sampleNumerical(ev.data) })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
