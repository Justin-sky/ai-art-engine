import {
  runLevelTrial,
  runLevelProcess,
  type LevelTrial,
  type TrialProject
} from '@shared/gameAssets/levels/trials'
import type { ProcessMapping } from '@shared/gameAssets/levels/processInputs'
import type { Level } from '@shared/gameAssets/levels/types'

export interface TrialJob {
  project: TrialProject
  level: Level
  loadouts: string[]
}
export type TrialReply = { id: string } & ({ result: LevelTrial } | { error: string })
export interface ProcessJob {
  project: TrialProject
  level: Level
  process: string
  mapping: ProcessMapping[]
}
export type ProcessResult = ReturnType<typeof runLevelProcess>

self.onmessage = ({ data }: MessageEvent<TrialJob | ProcessJob>) => {
  if ('mapping' in data) {
    try {
      self.postMessage({
        result: runLevelProcess(data.project, data.level, data.process, data.mapping)
      })
    } catch (e) {
      self.postMessage({ error: String(e) })
    }
    return
  }
  const { project, level, loadouts } = data
  for (const id of loadouts) {
    try {
      const result = runLevelTrial(project, level, id || undefined)
      self.postMessage({ id, result } satisfies TrialReply)
    } catch (e) {
      self.postMessage({ id, error: String(e) } satisfies TrialReply)
    }
  }
}
