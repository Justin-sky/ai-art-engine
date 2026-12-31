import { previewImpact, type ImpactSpec } from '@shared/gameAssets/analysis/impact'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'

self.onmessage = ({ data }: MessageEvent<{ project: AnalysisProject; spec: ImpactSpec }>) => {
  try {
    self.postMessage({ report: previewImpact(data.project, data.spec) })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
