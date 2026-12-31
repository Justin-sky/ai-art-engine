import { analyzeDraft, type DraftJob } from '@shared/gameAssets/draft/analysis'
self.onmessage = ({ data }: MessageEvent<DraftJob>) => {
  try {
    const progress = (done: number, total: number) => self.postMessage({ done, total })
    const report = analyzeDraft(data, progress)
    self.postMessage({ report })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
