import type { Formula } from '../economy/model'
import type { NumberInput, Quantity } from '../simulation/types'
import type { ProcessResult, Values } from '../simulation/numeric'

/** IDs are stable keys. Display names and tag values are free-form. */
export interface Slot extends Quantity {
  min: number
  capacity: number
}
export interface Modifier {
  target: string
  op: 'add' | 'multiply' | 'percent' | 'set' | 'min' | 'max'
  amount: Formula
  when?: Formula
  priority?: number
}
export interface Component extends Quantity {
  /** Eligible for collection rules only. */
  collectionOnly?: boolean
  slots: string[]
  tags: string[]
  cost: number
  limit: number
  requires?: string[]
  excludes?: string[]
  exclusive?: string
  effects: Modifier[]
}
export interface Tier {
  count: number
  effects: Modifier[]
}
export interface Synergy extends Quantity {
  /** Member ids and components matching the tag filter form a union. A copy only counts once. */
  members: string[]
  tags: string[]
  match: 'any' | 'all'
  scope: 'selected' | 'collection'
  duplicates?: boolean
  stack: 'highest' | 'all'
  tiers: Tier[]
}
export interface Archetype extends Quantity {
  /** Empty tags disable automatic assignment. Match per distinct equipped component. */
  tags: string[]
  match: 'any' | 'all'
  min: number
}
export interface Loadout extends Quantity {
  picks: Record<string, string[]>
  /** Explicit assignment wins over tag rules. Omit to follow rule priority. */
  archetype?: string
  /** Extra unlocked components. These never apply their individual effects or occupy slots. */
  owned?: string[]
}
export interface BuildBindings {
  /** Numeric input id → resolved attribute id. */
  self: Record<string, string>
  other: Record<string, string>
  process?: string
  /** Optional draw predicate on numerical outputs, process locals and iteration. */
  draw?: Formula
}
export interface BuildDocument {
  schema: 'build@1'
  id: string
  title: string
  revision: string
  notes?: string
  attributes: NumberInput[]
  slots: Slot[]
  components: Component[]
  synergies: Synergy[]
  archetypes?: Archetype[]
  loadouts: Loadout[]
  active: string
  budget?: number
  /** Deterministic ranking only. Matrix outcomes always use the linked numerical process. */
  score: Formula
  bindings: BuildBindings
  settings: {
    seed: number
    runs: number
    limit: number
    top: number
    alertRate: number
    alertFactor: number
    /** Keep these slots as equipped in the active loadout when enumerating. */
    locked?: string[]
  }
}

export type IssueCode =
  'missing' | 'capacity' | 'slot' | 'limit' | 'requires' | 'excludes' | 'exclusive' | 'budget'
export interface BuildIssue {
  code: IssueCode
  id: string
  detail?: string | number
}
export interface Contribution {
  source: string
  kind: 'component' | 'synergy' | 'bound'
  target: string
  tier: number
  before: number
  after: number
  amount: number
  op: Modifier['op']
  applied: boolean
}
export interface Match {
  id: string
  members: string[]
  count: number
  tiers: number[]
  next?: number
}
export interface ResolvedBuild {
  id: string
  name: string
  selected: string[]
  spent: number
  issues: BuildIssue[]
  matches: Match[]
  attributes: Values
  changes: Contribution[]
  score: number
}
export interface Finding {
  code:
    | 'invalid'
    | 'inactive'
    | 'dominant'
    | 'weak'
    | 'common'
    | 'bound'
    | 'amplified'
    | 'draws'
    | 'timeout'
    | 'stalemate'
    | 'capped'
    | 'empty'
    | 'unlinked'
    | 'duplicate'
    | 'flat'
  id: string
  value?: number
  detail?: string
}
export interface Candidate {
  score: number
  spent: number
  picks: Record<string, string[]>
}
export interface SearchResult {
  checked: number
  valid: number
  invalid: number
  rejected: Partial<Record<IssueCode, number>>
  truncated: boolean
  best: Candidate[]
  worst?: Candidate
  common: { id: string; rate: number }[]
  reached: Record<string, number>
}
export interface DuelCell {
  row: string
  column: string
  wins: number
  losses: number
  draws: number
  games: number
  meanSteps: number
  timeouts: number
  /** Victory frequency, distinct from half-credit draw score. */
  rate: number
  points: number
}
export interface DuelTrace {
  inputs: Values
  result: ProcessResult
  draw: boolean
  seed: number
}
export interface ArchetypeRecord {
  wins: number
  draws: number
  losses: number
  games: number
  points?: number
}
export interface ArchetypeRow extends ArchetypeRecord {
  id: string
  name: string
  members: string[]
  valid: string[]
  meanScore?: number
  opponents: (ArchetypeRecord & { id: string })[]
}
export interface ArchetypeSnapshot {
  revision: string
  rows: ArchetypeRow[]
  unassigned: string[]
}
export interface BuildReport {
  active: ResolvedBuild
  loadouts: ResolvedBuild[]
  search?: SearchResult
  matrix: DuelCell[]
  /** Capture the grouping at simulation time so later rule edits cannot rewrite history. */
  archetypes?: ArchetypeSnapshot
  findings: Finding[]
  seed: number
  runs: number
}
