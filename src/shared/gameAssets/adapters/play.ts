import type { AnalysisProject } from '../analysis/project'
import type { BuildKernel } from '../build/kernel'
import type { DraftConfig, DraftSimulation } from '../draft/types'
import type { LevelTrial, TrialProject, TrialSupport } from '../levels/trials'
import type { Level, LevelSet } from '../levels/types'
import type { Values } from '../simulation/numeric'
import type { draftLimits } from '../draft/validate'
import type { DraftComparison } from '../draft/analysis'
import {
  intlPlay,
  type IntlEncounter,
  type IntlTrialStats,
  type IntlDraftStats
} from '../intl/play'

// Known wire formats are composed here. Keep old project files and report readers
// compatible without teaching the draft or level kernel their field names.
export type AdapterEncounter = IntlEncounter
export type AdapterTrialStats = IntlTrialStats
export type AdapterDraftStats = IntlDraftStats

export interface DraftSourceSupport {
  draftLimits: typeof draftLimits
  validateDraft(value: DraftConfig): void
}

export interface DraftRules {
  allowZero?: boolean
  defaultSlots?: Readonly<Record<string, number>>
  unlockSlot?: string
  seedMask?: number
}

export interface PlayAdapter {
  id: string
  rules?: DraftRules
  levels?(p: AnalysisProject): Promise<LevelSet | undefined>
  draft?(p: AnalysisProject, support: DraftSourceSupport): Promise<DraftConfig | undefined>
  draftTarget?(p: TrialProject, level: Level): DraftSimulation & { overrides: Values }
  draftResult?(value: DraftComparison): AdapterDraftStats
  excludeDuelEconomy?(economy: string): boolean
  trial?: {
    kind: AdapterEncounter['kind']
    valid(value: AdapterEncounter): boolean
    model: string
    process: string
    available(level: Level): boolean
    excludesEconomy(level: Level, economy: string): boolean
    run(
      p: TrialProject,
      level: Level,
      own: ReturnType<BuildKernel['resolve']> | undefined,
      support: TrialSupport
    ): LevelTrial
  }
}

// Only trusted, bundled adapters run code. A project can select a registered ID
// but cannot supply a module name, a callback or an executable expression.
export function createPlayRegistry(...adapters: PlayAdapter[]) {
  const generic: PlayAdapter = { id: 'generic', rules: {} }
  const modes = new Map([[generic.id, generic]])
  const trials = new Map<string, NonNullable<PlayAdapter['trial']>>()
  const valid = (key: string) =>
    /^[a-z][a-z0-9_-]{0,47}$/.test(key) &&
    !Object.hasOwn(Object.prototype, key) &&
    key !== 'prototype'
  for (const adapter of adapters) {
    const { id, trial } = adapter
    if (!valid(id) || modes.has(id)) throw Error('Invalid or duplicate play adapter · ' + id)
    modes.set(id, adapter)
    if (trial) {
      const kind: string = trial.kind
      if (!valid(kind) || kind === 'duel' || trials.has(kind))
        throw Error('Invalid or duplicate trial · ' + kind)
      trials.set(kind, trial)
    }
  }
  return {
    playAdapters: Object.freeze(adapters),
    playAdapter: (mode: string = 'generic') => modes.get(mode),
    trialAdapter: (kind?: string) => (kind === undefined ? undefined : trials.get(kind))
  }
}

export const { playAdapters, playAdapter, trialAdapter } = createPlayRegistry(intlPlay)
