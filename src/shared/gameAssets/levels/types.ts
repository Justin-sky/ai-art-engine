import type { AdapterEncounter } from '../adapters/play'
import type { DraftConfig, DraftDraw } from '../draft/types'
import type { Formula } from '../economy/model'
import type { Values } from '../simulation/numeric'
import type { ProcessField } from './processInputs'

/** Stable string IDs preserve leading zeroes and non-numeric source keys. */
export interface LevelSet {
  schema: 'levels@1'
  name: string
  source: string
  evidence: 'configured' | 'synthetic' | 'assumed'
  levels: Level[]
  draft?: DraftConfig
  notes?: string[]
}
export interface Level {
  id: string
  name?: string
  chapter?: string
  kind?: string
  source?: string
  requires?: string[]
  goal?: string
  unlock?: number
  cost?: string
  rewards?: string[]
  power?: number
  hp?: number
  attack?: number
  defense?: number
  threshold?: number
  waveCount?: number
  events?: LevelEvent[]
  /** Explicit, ordered full-stage rules. Display events alone do not imply success. */
  simulation?: LevelSimulation
  map?: LevelMap
  warnings?: string[]
  /** A model-specific comparison, not a measured result. */
  trial?: { kind: 'duel'; opponent: string } | AdapterEncounter
}
export interface LevelSimulation {
  evidence?: LevelSet['evidence']
  initial?: Values
  /** Numerical input -> field on the selected level. */
  fromLevel?: Record<string, ProcessField>
  /** Card effect -> numerical input. Exact input IDs need no alias. */
  effects?: Record<string, string>
  opponent?: string
  steps: LevelStep[]
}
export interface LevelDraw extends DraftDraw {
  /** Evaluate at the event, after any previous grants, using its own random stream. */
  when?: Formula
}
export interface LevelStep {
  id: string
  name?: string
  /** Optional link to an existing display event. */
  event?: string
  before?: LevelDraw[]
  /** An omitted process represents a reward-only step. */
  process?: string
  /** Values local to this process invocation. */
  inputs?: Values
  /** State input -> successful process local. */
  carry?: Record<string, string>
  after?: LevelDraw[]
}
export interface LevelEvent {
  id: string
  name?: string
  kind?: string
  time?: number
  level?: number
  groups?: LevelGroup[]
  rewards?: string[]
  drops?: string[]
  source?: string
}
export interface LevelGroup {
  id: string
  time?: number
  weightGroup?: string
  batches: { id: string; time?: number; count?: number; interval?: number }[]
}
/** Optional orthogonal grid. # wall, . open, S start, E exit. */
export interface LevelMap {
  rows: string[]
}
