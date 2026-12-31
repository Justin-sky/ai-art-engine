import type { ProcessField } from '../levels/processInputs'

/** Bind picked totals as additive changes to numerical inputs. Optional level fields
 * set the encounter's starting inputs. A process is run once per policy and seed. */
export interface DraftSimulation {
  process: string
  inputs: Record<string, string>
  level?: Partial<Record<ProcessField, string>>
}

export interface DraftCard {
  id: string
  name?: string
  kind?: string
  level?: number
  slot?: string
  rank?: number
  tags?: string[]
  limit?: number
  /** All prerequisites are card IDs. One of anyKinds also suffices for a locked type. */
  requires?: string[]
  excludes?: string[]
  anyKinds?: string[]
  fighters?: string[]
  equipment?: string[]
  effects?: Record<string, number>
  partial?: boolean
  /** Optional grant-based slot gates. */
  locked?: boolean
  need?: string[]
  unlock?: string[]
}
export interface DraftRound {
  group: string
  level?: number
  xp?: number
  refreshGroup?: string
}
/** Omitting group consumes the next pool round. An explicit group is an independent
 * offer in the same run, regardless of how the game names the reward. */
export interface DraftDraw {
  source: string
  group?: string
  refreshGroup?: string
  offer?: number
  take?: number
  refreshes?: number
}
export interface DraftConfig {
  schema: 'draft@1'
  name: string
  source: string
  evidence: 'configured' | 'assumed' | 'synthetic'
  notes?: string[]
  offer: number
  take: number
  refreshes: number
  cost: number
  budget: number
  slots?: Record<string, number>
  cards: DraftCard[]
  groups: Record<string, [id: string, weight: number][]>
  pools: Record<string, DraftRound[]>
  /** Pool to group for extra surprise draws. These do not consume an upgrade round. */
  surpriseGroups?: Record<string, string>
  defaultPool?: string
  stagePools?: Record<string, string>
  /** Registered ruleset. Absence selects generic rules. */
  mode?: string
  simulation?: DraftSimulation
}
export type DraftPolicy = 'priority' | 'random' | 'tag'
export interface DraftRun {
  pool: string
  seed: number
  fighter?: string
  equipment?: string[]
  start?: number
  rounds?: number
  tag?: string
  target?: string
  /** Automatic refreshes only. Each round shares the same run budget. */
  refresh?: 'never' | 'tag' | 'target'
}
export interface DraftMove {
  refresh: number
  selected: string[]
  random?: true
}
