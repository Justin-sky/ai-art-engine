import { createMxRng } from '@shared/gameAssets/machinationsV2'
import { NumericalKernel, type Values } from '@shared/gameAssets/simulation/numeric'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'

self.onmessage = (ev: MessageEvent<{ doc: NumericalDocument; values?: Values; seed: number }>) => {
  try {
    const { doc, seed } = ev.data
    const kernel = new NumericalKernel(doc)
    const values = kernel.evaluate(
      Object.fromEntries(doc.inputs.map((q) => [q.id, ev.data.values?.[q.id] ?? q.value]))
    )
    const result = kernel.run(doc.processes[0]!.id, values, createMxRng(seed), 1500)
    self.postMessage({ result, values })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
