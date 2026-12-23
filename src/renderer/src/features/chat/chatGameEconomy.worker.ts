import { simulateEconomy, type EconomyRequest } from './chatGameEconomy'

self.onmessage = ({ data }: MessageEvent<EconomyRequest>) => {
  try {
    self.postMessage(simulateEconomy(data))
  } catch {
    self.postMessage(null)
  }
}
