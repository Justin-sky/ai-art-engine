import type { SimulationProfile, SimulationReport } from '../simulation/types'
import type { CatalogRef } from './catalog'

/**
 * A standalone economy@1 document. Stable module IDs identify subsystems.
 * Positions and collapsed views never participate in simulation. All modules
 * share one catalog. A native driver may read a separately linked mx@2 graph.
 */
export const scopes = ['world', 'player', 'period', 'day', 'run', 'battle'] as const
export type Scope = (typeof scopes)[number]
export type Evidence = 'configured' | 'observed' | 'assumed'
/** Optional source metadata, preserved by import, export, MCP and graph execution. */
export type Reference = {
  id: string
  name: string
  source: string
  /** Reference-only entries are indexed but deliberately have no simulated payouts. */
  coverage: 'rule' | 'group' | 'reference'
}
/** Ledger entries are serialized as integer units divided by scale. Multiplying
 * back can exceed a fixed floating-point tolerance for large balances. Accept
 * that exact round trip without allowing extra decimal places on large inputs. */
export function scaledUnits(amount: number, scale: number): number | undefined {
  if (!Number.isFinite(amount)) return undefined
  const scaled = amount * scale
  const rounded = Math.round(scaled)
  if (!Number.isSafeInteger(rounded)) return undefined
  return Math.abs(scaled - rounded) <= 1e-6 || rounded / scale === amount ? rounded : undefined
}

export type QuantityKind = 'currency' | 'item' | 'energy' | 'quota' | 'material'
export type Resource = {
  id: string
  name: string
  unit: string
  kind: QuantityKind
  scope: Scope
  initial: number
  precision?: number
  capacity?: number
  overflow?: 'reject' | 'clip'
  /** Optional shared valuation basis. Missing prices never mean free. */
  price?: { basis: string; value: number }
  evidence: Evidence
  color?: string
  externalId?: string
  source?: string
}

export type PortKind = 'resource' | 'event' | 'metric' | 'attribute' | 'policy' | 'config'
export interface Port {
  kind: PortKind
  /** Resource id or a typed signal name. Links match by kind AND key. */
  key: string
  direction: 'in' | 'out'
}

export interface EconomyModule {
  id: string
  parent?: string
  name: string
  description?: string
  x?: number
  y?: number
  enabled?: boolean
  ports: Port[]
  /** Optional projection of native pool/node ids. No clone of the graph is kept. */
  nodes?: string[]
  references?: Reference[]
}

export type Formula = string | number
export interface Posting {
  resource: string
  amount: Formula
  /** Positive issues, negative costs. Transfers have a single debit and a paired credit. */
  recipient?: 'next' | 'previous'
}

export interface EconomyRule {
  id: string
  module: string
  name: string
  source?: string
  evidence?: Evidence
  /** Zero-based integer ticks on the event clock. Every is omitted for a one-shot. */
  at: number
  every?: number
  until?: number
  when?: string
  /** All inputs are evaluated against the same pre-transaction state. */
  postings: Posting[]
  /** Delivery ticks later. Inputs are reserved immediately. */
  delay?: number
  /** Emit a signal to run a follow-up rule. */
  emit?: string
  on?: string
  chance?: number
  oneOff?: Scope
  /** Apply state transitions only when the exchange or delivery succeeds. */
  effects?: { state: string; op: 'set' | 'add' | 'max'; value: Formula }[]
}

/** A flag, record or attribute does not represent tradable inventory. */
export interface StateVariable {
  id: string
  name: string
  kind: 'flag' | 'attribute' | 'record' | 'counter'
  initial: number
  scope: Scope
}

export interface Parameter {
  key: string
  name: string
  value: number
  min?: number
  max?: number
  step?: number
  unit?: string
  evidence: Evidence
}
export interface Scenario {
  id: string
  name: string
  params: Record<string, number>
  /** Budget, not guaranteed revenue. Overrides are explicit and reproducible. */
  budget?: number
  /** Optional fixed outcomes for a policy-independent regression replay. */
  replay?: number[]
  /** Ordered, non-recursive policy assignments within the same world. */
  cohorts?: { scenario: string; players: number }[]
}
export interface Milestone {
  id: string
  threshold: number
  /** Incremental grants. Cumulative display totals are derived, never added again. */
  grants: Record<string, number>
  track?: string
}
export interface ClockConfig {
  ticks: number
  ticksPerDay: number
  daysPerPeriod: number
  players: number
  seed: number
  runs: number
  /** Defaults for graph execution and the Studio run button. */
  scenario?: string
  track?: string
}
export interface EconomyPlan {
  schema: 'economy@1'
  id: string
  title: string
  /** Pin a data version separately from the schema version. */
  revision: string
  resources: Resource[]
  modules: EconomyModule[]
  params: Parameter[]
  scenarios: Scenario[]
  settings: ClockConfig
  rules: EconomyRule[]
  /** Optional localized captions for named events shared by multiple rules. */
  eventNames?: Record<string, string>
  states?: StateVariable[]
  milestones: Milestone[]
  /** Built-in simulation drivers can be composed with ordinary transaction rules. */
  drivers: Driver[]
  /** Opt-in joint simulation. Plans without this field retain their original scheduling. */
  simulation?: SimulationProfile
  /** Provenance only. Simulations always use the visible materialized parameters and rules. */
  catalog?: CatalogRef
  /** Optional editorial view for dense dependency graphs. Filtering always
   * reveals every actual contract. These links never create inventory. */
  overview?: { from: string; to: string; label: string; kind: PortKind; keys: string[] }[]
  notes?: string
}
export type Driver =
  | { kind: 'defense'; module: string }
  | { kind: 'market'; module: string }
  | { kind: 'draft'; module: string }
  | { kind: 'mx'; module: string; pools: Record<string, string> }

export interface Time {
  tick: number
  period: number
  day: number
  run: number
  wave: number
  battle: number
}
export type Owner = number | 'world'
export type EntryKind = 'issue' | 'consume' | 'transfer' | 'expire' | 'reconcile'
export interface LedgerEntry extends Time {
  sequence: number
  transaction: string
  action: string
  module: string
  owner: Owner
  scopeId: string
  resource: string
  kind: EntryKind
  before: number
  delta: number
  after: number
  lost: number
  /** Non-null for each half of the transfer. */
  counterpart?: Owner
}
export interface TraceEvent extends Time {
  /** Present even when a transaction only changes state or emits an event. */
  transaction?: string
  parentTransaction?: string
  owner: Owner
  module: string
  action: string
  outcome: 'accepted' | 'blocked' | 'duplicate' | 'ignored'
  detail?: string
}
export interface Entity {
  id: string
  owner: Owner
  template: string
  level: number
  attributes: Record<string, number>
  cells: number[]
  state: 'board' | 'reserve' | 'offer'
}
export interface ResourceSummary {
  resource: string
  opening: number
  issued: number
  consumed: number
  incoming: number
  outgoing: number
  expired: number
  adjustments: number
  lost: number
  closing: number
  difference: number
}
export interface EconomyResult {
  simulation?: SimulationReport
  seed: number
  scenario: string
  revision: string
  journal: LedgerEntry[]
  events: TraceEvent[]
  balances: ResourceSummary[]
  /** Complete even when the detailed journal was clipped. One row per posting module. */
  flows: (ResourceSummary & { module: string })[]
  world: Record<string, number>
  worldState: Record<string, number>
  counts: { entries: number; events: number; transactions: number }
  metrics: Record<string, number>
  actors: {
    owner: number
    policy: string
    state: Record<string, number>
    progress: Record<string, number>
    rights: string[]
    inventory: Record<string, number>
  }[]
  standings: { owner: number; score: number; rank: number; period: number }[]
  entities: Entity[]
  /** True when a configured detail limit was reached. Totals always use every entry. */
  truncated: boolean
}
export interface Distribution {
  mean: number
  p10: number
  p50: number
  p90: number
  min: number
  max: number
}
export interface Experiment {
  scenario: string
  runs: number
  players: number
  seed: number
  sample: EconomyResult
  /** Index 0 is opening, subsequent points follow settlement of the indicated step. */
  timeline?: { resource: string; steps: number[]; values: Distribution[] }
  metrics: Record<string, Distribution>
  resources: Record<string, { issued: Distribution; consumed: Distribution; closing: Distribution }>
}
