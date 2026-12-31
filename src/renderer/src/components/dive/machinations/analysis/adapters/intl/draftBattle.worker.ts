import {
  compareDraftBattle,
  prepareDraftBattle,
  type DraftBattleJob,
  type ReplayPolicy
} from '@shared/gameAssets/intl/draftCampaign'

export type BattleRequest = {
  battleJob: DraftBattleJob
  replay?: { policy: ReplayPolicy; seed: number }
}
self.onmessage = ({ data }: MessageEvent<BattleRequest>) => {
  try {
    const progress = (done: number, total: number) => self.postMessage({ done, total })
    const { battleJob, replay } = data
    if (replay)
      self.postMessage({
        replay: prepareDraftBattle(battleJob)(replay.policy, replay.seed, true)
      })
    else self.postMessage({ report: compareDraftBattle(battleJob, progress) })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
