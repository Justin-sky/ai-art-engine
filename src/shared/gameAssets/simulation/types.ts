import type { BuildDocument } from '../build/types'
import type { Formula, Time, Evidence } from '../economy/model'
import type { MxDocument } from '../machinationsV2'

/** No preset or genre identifier participates in evaluation. */
export interface Quantity {
  id: string
  name: string
  unit?: string
  evidence?: Evidence
  source?: string
}
export interface NumberInput extends Quantity {
  value: number
  min?: number
  max?: number
}
export interface NumericTable extends Quantity {
  columns: Quantity[]
  rows: Record<string, number>[]
}
export interface Calculation extends Quantity {
  formula: Formula
  /** Use the formula as the x coordinate. Values outside the table are clamped. */
  curve?: { table: string; x: string; y: string; mode: 'step' | 'linear' }
}
export interface ProcessStep {
  name: string
  when?: Formula
  /** Assignments inside one step read the same state. Steps themselves run in order. */
  set: Record<string, Formula>
}
export interface NumberProcess extends Quantity {
  locals: (Quantity & { initial: Formula })[]
  steps: ProcessStep[]
  maxIterations: number
  until: Formula
  success: Formula
}
export interface NumericalDocument {
  schema: 'numerical@1'
  id: string
  title: string
  revision: string
  inputs: NumberInput[]
  tables: NumericTable[]
  formulas: Calculation[]
  processes: NumberProcess[]
  seed: number
  runs: number
  notes?: string
}
export interface SimulationInputs {
  build?: BuildDocument
  native?: MxDocument
  numerical?: NumericalDocument
}
export interface ProcessLink {
  /** A rule, or a named check requested by a module during an existing event. */
  rule?: string
  check?: string
  process: string
  /** Numeric input overrides, evaluated on the participant at the current tick. */
  inputs?: Record<string, Formula>
  /** Values bound from the event payload. Keys are numeric input IDs. */
  payload?: Record<string, string>
  opponent?: { owner: 'next' | 'previous'; inputs: Record<string, Formula> }
  /** Copy process outputs to state only after the transaction succeeds. */
  record?: Record<string, string>
  failure?: string
}
export interface Prize {
  id: string
  weight: Formula
  rare?: boolean
  featured?: boolean
  grants: Record<string, Formula>
  emit?: string
}
export interface DropPool {
  rule: string
  prizes: Prize[]
  pity?: {
    rate: Formula
    hard: number
    soft?: number
    increment?: number
    guaranteedFeatured?: boolean
  }
  reset?: 'player' | 'period' | 'day'
}
export interface Decision {
  id: string
  mode: 'best' | 'weighted' | 'first'
  /** Candidates keep their individual availability windows, conditions, costs and receipts. */
  options: {
    rule: string
    score: Formula
    cooldown?: number
    dailyLimit?: number
    budgetCost?: Formula
  }[]
}
export interface MechanismLink {
  module: string
  at?: number
  every?: number
  pools: Record<string, string>
  params?: Record<string, Formula>
  observations?: { kind: 'value' | 'flow' | 'fired'; id: string; state: string; emit?: string }[]
  interactions?: { node: string; when: Formula }[]
}
export interface SimulationProfile {
  schema: 'simulation@1'
  /** Per-player assignments repeat in order. Omit for the active loadout. */
  build?: { players?: string[]; opponent?: string }
  /** Numeric input identifier → expression in player, wallet, world, parameter and clock values. */
  inputs?: Record<string, Formula>
  /** Identifier visible to economic rules → output of the numerical node. */
  outputs?: Record<string, string>
  mechanics?: MechanismLink
  processes?: ProcessLink[]
  drops?: DropPool[]
  policies?: Decision[]
  track?: string[]
  /** Explicitly pinned sources allow portable, offline runs. Live sources take precedence. */
  snapshot?: SimulationInputs
}
export interface SimulationEvent extends Time {
  owner: number
  module: string
  action: string
  kind: 'mechanics' | 'process' | 'drop' | 'decision'
  outcome: string
  transaction?: string
  detail: Record<string, string | number>
}
export interface SimulationReport {
  events: SimulationEvent[]
  count: number
  truncated: boolean
  players: {
    owner: number
    loadout?: string
    stats: Record<string, number>
    decisions: Record<string, number>
    budgetSpent: number
    pity: Record<string, { misses: number; guaranteed: boolean }>
  }[]
  sources: {
    mechanics: 'linked' | 'snapshot' | 'off'
    build?: 'linked' | 'snapshot'
    numerical: 'linked' | 'snapshot' | 'off'
  }
}
export function needsNumbers(s?: SimulationProfile): boolean {
  return (
    !!s &&
    (!!s.processes?.length ||
      !!Object.keys(s.inputs ?? {}).length ||
      !!Object.keys(s.outputs ?? {}).length)
  )
}
