import type { EconomyPlan } from '@shared/gameAssets/economy/model'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'

/** Keep identifiers stable in files, editor controls and formulas. Only labels
 * on the read-only map, its connections and trace are resolved here. */
export function labelIndex(plan: EconomyPlan, live?: NumericalDocument) {
  const doc = live ?? plan.simulation?.snapshot?.numerical
  const names = new Map<string, string>()
  const events = new Map<string, string>()
  const numbers = new Map<string, string>()
  for (const row of [...(doc?.inputs ?? []), ...(doc?.formulas ?? [])])
    numbers.set(row.id, row.name)
  for (const item of doc?.processes ?? []) names.set(item.id, item.name)
  for (const [alias, id] of Object.entries(plan.simulation?.outputs ?? {}))
    names.set(alias, numbers.get(id) || id)
  for (const p of plan.params) names.set(p.key, p.name)
  for (const state of plan.states ?? []) names.set(state.id, state.name)
  for (const item of plan.resources) names.set(item.id, item.name)
  for (const rule of plan.rules)
    if (rule.emit && !events.has(rule.emit)) events.set(rule.emit, rule.name)
  for (const [key, label] of Object.entries(plan.eventNames ?? {})) events.set(key, label)
  const label = (key: string, kind?: string) =>
    (kind === 'event' ? events.get(key) : names.get(key) || numbers.get(key)) || key
  function expression(value: string | number, word: (key: string) => string) {
    if (typeof value !== 'string') return String(value)
    return value.replace(/\b[A-Za-z_][A-Za-z_0-9]*\b/g, (key) => names.get(key) || word(key))
  }
  return { label, expression }
}

/** A directed edge is an output of the sender and an input of its recipient. */
export function wireDirection(from: string, to: string, selected: string) {
  return from === selected ? 'out' : to === selected ? 'in' : 'both'
}
