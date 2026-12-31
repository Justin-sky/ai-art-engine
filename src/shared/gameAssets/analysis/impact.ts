import { ensure } from '../simulation/numeric'
import { changeValues, opponentBindings, type AnalysisProject } from './project'
import { runAnalysis, type AnalysisResult } from './experiment'
import { worldLabel } from './worldConfig'

export interface ImpactGoal {
  key: string
  value: number
  metric: string
  goal: number
}
export interface ImpactSpec {
  values: Record<string, number>
  loadout?: string
}
export function applyImpact(project: AnalysisProject, spec: ImpactSpec) {
  let p = project
  if (spec.loadout !== undefined) {
    ensure(p.build && p.build.loadouts.some((x) => x.id === spec.loadout), 'Invalid loadout')
    p = { ...p, build: { ...p.build, active: spec.loadout } }
  }
  return changeValues(p, spec.values)
}
function loadout(p: AnalysisProject, result: AnalysisResult) {
  const own = result.frame.own
  if (!own || !p.build) return
  const names = new Map(
    [...p.build.components, ...p.build.synergies, ...p.build.attributes].map((x) => [x.id, x.name])
  )
  const active = own.matches.filter((m) => m.tiers.length)
  const contributions = own.changes.filter((x) => x.applied && x.before !== x.after)
  return {
    name: own.name,
    style: result.frame.archetype?.name,
    bonds: active.map((x) => ({ name: names.get(x.id) ?? x.id, tiers: x.tiers })),
    effects: contributions.slice(0, 120).map((x) => ({
      ...x,
      source: names.get(x.source) ?? x.source,
      target: names.get(x.target) ?? x.target
    })),
    total: contributions.length
  }
}
export const impactGroups = [
  'attributes',
  'inputs',
  'formula',
  'self',
  'opponent',
  'world',
  'rate',
  'balance'
] as const
export type ImpactGroup = (typeof impactGroups)[number]
export interface ImpactRow {
  key: string
  name: string
  group: ImpactGroup
  detail?: string
  before: number | undefined
  after: number | undefined
  delta?: number
  changed: boolean
}
/** Compare two complete evaluations. Do not infer causality from an unchanged
 * outcome, or substitute zero for a metric absent from one of the traces. */
export function previewImpact(p: AnalysisProject, spec: ImpactSpec) {
  const q = applyImpact(p, spec)
  const a = runAnalysis(p),
    b = runAnalysis(q)
  const rows: ImpactRow[] = []
  function add(
    group: ImpactGroup,
    id: string,
    name: string,
    before?: number,
    after?: number,
    detail?: string
  ) {
    const delta = before != null && after != null ? after - before : undefined
    rows.push({
      group,
      key: group + '.' + id,
      name,
      before,
      after,
      detail,
      delta: Number.isFinite(delta) ? delta : undefined,
      changed: before !== after
    })
  }
  for (const v of p.build?.attributes ?? [])
    add(
      'attributes',
      v.id,
      v.name,
      a.frame.own?.attributes[v.id],
      b.frame.own?.attributes[v.id],
      v.id
    )
  const bindings = p.build?.bindings
  for (const v of p.numerical.inputs)
    add(
      'inputs',
      v.id,
      v.name,
      a.frame.values[v.id],
      b.frame.values[v.id],
      bindings?.self[v.id] ?? bindings?.other[v.id] ?? v.id
    )
  for (const v of p.numerical.formulas)
    add(
      'formula',
      v.id,
      v.name,
      a.frame.values[v.id],
      b.frame.values[v.id],
      v.id + ' = ' + v.formula
    )
  for (const [id, source] of Object.entries(p.bindings))
    add(
      'self',
      id,
      worldLabel(id, p.lang),
      a.frame.inputs[id],
      b.frame.inputs[id],
      source + ' → ' + id
    )
  for (const [id, source] of Object.entries(opponentBindings(p)))
    add(
      'opponent',
      id,
      worldLabel(id, p.lang),
      a.frame.opponentInputs[id],
      b.frame.opponentInputs[id],
      source + ' → ' + id
    )
  for (const key of new Set([...Object.keys(a.measures), ...Object.keys(b.measures)])) {
    const id = key.slice(key.indexOf('.') + 1)
    if (key.startsWith('world.'))
      add('world', id, worldLabel(id, p.lang), a.measures[key], b.measures[key], key)
    if (key.startsWith('rate.'))
      add(
        'rate',
        id,
        (p.numerical.processes.find((x) => x.id === id)?.name ?? id) + ' (%)',
        a.measures[key],
        b.measures[key],
        key
      )
    if (key.startsWith('balance.'))
      add(
        'balance',
        id,
        p.economy.resources.find((x) => x.id === id)?.name ?? id,
        a.measures[key],
        b.measures[key],
        key
      )
  }
  return {
    spec,
    seed: p.seed,
    runs: a.runs,
    baseline: loadout(p, a),
    candidate: loadout(q, b),
    rows
  }
}
export type ImpactReport = ReturnType<typeof previewImpact>
