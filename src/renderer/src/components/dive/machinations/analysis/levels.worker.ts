import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import { resolveLevels } from '@shared/gameAssets/levels/resolve'

self.onmessage = async ({ data }: MessageEvent<AnalysisProject>) => {
  try {
    self.postMessage({ levels: await resolveLevels(data) })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
