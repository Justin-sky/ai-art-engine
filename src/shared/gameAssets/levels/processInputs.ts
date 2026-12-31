import type { Level } from './types'
import type { TrialProject } from './trials'

export const processFields = [
  'hp',
  'attack',
  'defense',
  'power',
  'waveCount',
  'unlock',
  'threshold'
] as const
export type ProcessField = (typeof processFields)[number]
export interface ProcessMapping {
  field: ProcessField
  input: string
}
export function freeProcessInputs(p: TrialProject, process: string) {
  const s = p.economy.simulation
  const bindings = [
    p.build?.bindings.self,
    p.build?.bindings.other,
    s?.inputs,
    ...(s?.processes ?? [])
      .filter((link) => link.process === process)
      .flatMap((link) => [link.inputs, link.opponent?.inputs, link.payload])
  ]
  const reserved = new Set(bindings.flatMap((x) => Object.keys(x ?? {})))
  return p.numerical.inputs.filter((x) => !reserved.has(x.id))
}

export function levelValues(level: Level) {
  return Object.fromEntries(
    processFields.filter((k) => Number.isFinite(level[k])).map((k) => [k, level[k]])
  )
}

/** Transport only tables referenced by formula lookups, omitting inventories and archives. */
export function trialProject(p: TrialProject, lang: TrialProject['lang']): TrialProject {
  const { numerical, economy, seed, build } = p
  const referenced = new Set(numerical.formulas.map((f) => f.curve?.table))
  const tables = numerical.tables.filter((table) => referenced.has(table.id))
  return { numerical: { ...numerical, tables }, economy, build, seed, lang }
}
