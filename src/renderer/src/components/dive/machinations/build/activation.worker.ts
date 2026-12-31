import { activationPaths, type ActivationQuery } from '@shared/gameAssets/build/activation'

self.onmessage = ({ data }: MessageEvent<ActivationQuery>) => {
  try {
    self.postMessage({ report: activationPaths(data) })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
