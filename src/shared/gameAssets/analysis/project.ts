import { classifyLoadout } from '../build/archetypes'
import { BuildKernel, mapBuildInputs, selectLoadout, validateBindings } from '../build/kernel'
import { assertPlan } from '../economy/plan'
import { assertNumerical, ensure, NumericalKernel, numericLimits } from '../simulation/numeric'
import type { NumberInput } from '../simulation/types'
import { recognizeGame } from './catalog'
import { genres, type Genre, type Lang, type Recognition, type AnalysisModels } from './contract'
import { createModels } from './models'
import type { Inventory, NumericFact } from './repository'
import { defaultWorld, validateWorld, worldInputs, type WorldConfig } from './world'
import { validateInputs } from './worldConfig'
import { inferInventory, mapInventory, mappedScale, validateMapping } from './ingest'
import { validateBlocks, type DataBlock } from './datasets'
import { validateLevels } from '../levels/validate'
import { projectPacks, type ProjectExtensions } from '../adapters/projects'

export interface AnalysisProject extends AnalysisModels, ProjectExtensions {
  sweep?: { table: string; key: string; inputs: string[]; outputs: string[]; description: string }
  schema: 'analysis@1'
  profile: Recognition
  lang: Lang
  world: WorldConfig
  seed: number
  inventory?: Inventory
  modelFiles?: string[]
  datasets?: DataBlock[]
  opponentBindings?: Record<string, string>
  scope?: string[]
  links: Record<string, number>
}
export interface Target extends NumberInput {
  key: string
}
export function targets(p: AnalysisProject): Target[] {
  const bound = new Set([
    ...Object.keys(p.build?.bindings.self ?? {}),
    ...Object.keys(p.build?.bindings.other ?? {})
  ])
  return [
    ...(p.build?.attributes ?? []).map((v) => ({ ...v, key: 'attr.' + v.id })),
    ...p.numerical.inputs
      .filter((v) => !bound.has(v.id))
      .map((v) => ({ ...v, key: 'input.' + v.id })),
    ...p.economy.params.map((v) => ({ ...v, id: v.key, key: 'param.' + v.key }))
  ]
}
export function getFrame(p: AnalysisProject) {
  const { build, numerical, economy } = p
  const kernel = new NumericalKernel(numerical)
  const builder = build && new BuildKernel(build)
  if (build) validateBindings(build, numerical)
  const active = build && selectLoadout(build)
  const own = builder?.resolve(active)
  const opponent = economy.simulation?.build?.opponent
  const other =
    builder && build && opponent
      ? builder.resolve(selectLoadout(build, opponent), false)
      : undefined
  if (own?.issues.length || other?.issues.length)
    throw new Error('Invalid loadout · ' + (own?.issues[0] ?? other?.issues[0])?.id)
  const overrides = build && own ? mapBuildInputs(build, own, other) : {}
  const values = kernel.evaluate(overrides)
  const inputs: Record<string, number> = {}
  const available = worldInputs(p.world.kind)
  for (const [key, id] of Object.entries(p.bindings)) {
    ensure(
      available.includes(key) && typeof id === 'string' && Object.hasOwn(values, id),
      'Unknown world binding · ' + key + ' → ' + id
    )
    inputs[key] = values[id]!
  }
  validateInputs(p.world.kind, inputs)
  const opponentInputs: Record<string, number> = {}
  for (const [key, id] of Object.entries(opponentBindings(p))) {
    ensure(
      available.includes(key) && typeof id === 'string' && Object.hasOwn(values, id),
      'Unknown opponent binding · ' + key + ' → ' + id
    )
    opponentInputs[key] = values[id]!
  }
  validateInputs(p.world.kind, opponentInputs)
  return {
    inputs,
    opponentInputs,
    values,
    overrides,
    own,
    archetype: active && build ? classifyLoadout(build, active) : undefined
  }
}
export function opponentBindings(p: AnalysisProject) {
  if (p.opponentBindings) return p.opponentBindings
  if (
    !p.build ||
    !p.economy.simulation?.build?.opponent ||
    !['battle', 'cards'].includes(p.world.kind)
  )
    return {}
  const ids = new Set([...p.numerical.inputs, ...p.numerical.formulas].map((v) => v.id))
  const pairs: Record<string, string> = {}
  for (const [k, id] of Object.entries(p.bindings)) {
    const other = id.slice(0, -1) + 'B'
    if (id.endsWith('A') && ids.has(other)) pairs[k] = other
  }
  return pairs
}
export const maxProjectSize = 96 * 1024 * 1024
export function parseProject(text: string): AnalysisProject {
  ensure(text.length <= maxProjectSize, 'Project too large')
  const p = JSON.parse(text, (key, v) => {
    ensure(
      key !== '__proto__' && key !== 'prototype' && key !== 'constructor',
      'Invalid project key'
    )
    return v
  }) as AnalysisProject
  const r = p?.profile
  ensure(
    p?.schema === 'analysis@1' &&
      ['zh', 'en'].includes(p.lang) &&
      Number.isSafeInteger(p.seed) &&
      p.world?.kind === p.worldKind,
    'Invalid analysis@1'
  )
  ensure(
    typeof r?.title === 'string' &&
      r.title.trim() &&
      typeof r.reason === 'string' &&
      Array.isArray(r.genres) &&
      r.genres.length > 0 &&
      r.genres.every((g) => genres.includes(g)) &&
      Array.isArray(r.mechanics) &&
      r.mechanics.every((s) => typeof s === 'string') &&
      ['unknown', 'manual', 'catalog', 'keywords', 'model'].includes(r.source),
    'Invalid profile'
  )
  validateWorld(p.world)
  assertPlan(p.economy)
  ensure(
    p.bindings &&
      typeof p.bindings === 'object' &&
      !Array.isArray(p.bindings) &&
      p.links &&
      typeof p.links === 'object' &&
      !Array.isArray(p.links),
    'Invalid links'
  )
  getFrame(p)
  const a = p.inventory
  if (p.datasets !== undefined) validateBlocks(p.datasets)
  if (p.levels !== undefined) validateLevels(p.levels)
  projectPacks.validate(p)
  if (p.scope !== undefined)
    ensure(
      Array.isArray(p.scope) && p.scope.every((v) => typeof v === 'string'),
      'Invalid project notes'
    )
  if (p.opponentBindings !== undefined)
    ensure(
      p.opponentBindings &&
        typeof p.opponentBindings === 'object' &&
        !Array.isArray(p.opponentBindings) &&
        ['battle', 'cards'].includes(p.world.kind),
      'Invalid opponent bindings'
    )
  if (p.modelFiles)
    ensure(
      Array.isArray(p.modelFiles) && p.modelFiles.every((x) => typeof x === 'string'),
      'Invalid model paths'
    )
  if (a) {
    ensure(
      typeof a.root === 'string' &&
        Array.isArray(a.files) &&
        a.files.length <= 50000 &&
        Array.isArray(a.facts) &&
        a.facts.length <= 200000,
      'Invalid inventory'
    )
    for (const f of a.files)
      ensure(
        typeof f.path === 'string' &&
          Number.isInteger(f.count) &&
          Number.isInteger(f.unresolved) &&
          ['read', 'limit', 'unsupported', 'excluded', 'oversize', 'error'].includes(f.status),
        'Invalid file'
      )
    for (const v of a.facts)
      ensure(
        typeof v.path === 'string' &&
          typeof v.field === 'string' &&
          Number.isFinite(v.value) &&
          Number.isInteger(v.file) &&
          a.files[v.file],
        'Invalid fact'
      )
    validateMapping(a)
  }
  const keys = new Map(targets(p).map((t) => [t.key, t]))
  for (const [key, i] of Object.entries(p.links)) {
    const t = keys.get(key),
      fact = a?.facts[i]
    ensure(t && Number.isInteger(i) && fact, 'Invalid mapping · ' + key)
    if (a?.mapping)
      ensure(t.value === factValue(t, fact) * mappedScale(a, key, i), 'Stale mapping · ' + key)
  }
  return p
}
export function inferRepository(
  title: string,
  lang: Lang,
  description: string,
  a: Inventory,
  override?: Genre[]
) {
  return inferInventory(title, lang, description, a, override)
}
export function parseInference(title: string, text: string, lang: Lang) {
  ensure(text.length < 8192, 'Model response too long')
  const data = JSON.parse(
    text
      .trim()
      .replace(/^\x60{3}(?:json)?\s*/i, '')
      .replace(/\s*\x60{3}$/, '')
  )
  ensure(
    Array.isArray(data?.genres) &&
      data.genres.length &&
      data.genres.length <= 4 &&
      data.genres.every((s: Genre) => genres.includes(s)),
    'Invalid model genres'
  )
  ensure(
    Array.isArray(data.mechanics) &&
      data.mechanics.length <= 12 &&
      data.mechanics.every((v: unknown) => typeof v === 'string' && v.length <= 80),
    'Invalid model mechanics'
  )
  const r = recognizeGame(title, lang, '', data.genres)
  r.source = 'model'
  r.reason = lang === 'zh' ? '模型推断，需核实' : 'Model inference · review required' // cjk-ok
  r.mechanics = [...new Set<string>([...data.mechanics, ...r.mechanics])]
  return r
}
export function createAnalysis(
  profile: Recognition,
  lang: Lang,
  inventory?: Inventory
): AnalysisProject {
  if (inventory?.adapter && profile.source === 'unknown')
    profile = inferInventory(
      profile.title === inventory.root ? '' : profile.title,
      lang,
      '',
      inventory
    )
  const models = createModels(profile, lang)
  const world = defaultWorld(models.worldKind, profile.genres[0]!, lang)
  const p: AnalysisProject = {
    schema: 'analysis@1',
    profile,
    lang,
    world,
    ...models,
    links: {},
    seed: models.numerical.seed,
    inventory
  }
  if (inventory)
    return mapInventory(p, inventory, {
      targets,
      bindFact,
      patchValue,
      factValue,
      getFrame,
      opponentBindings
    })
  return p
}
export function changeValue(
  p: AnalysisProject,
  key: string,
  value: number,
  source?: string,
  evidence: 'configured' | 'assumed' = source ? 'configured' : 'assumed'
): AnalysisProject {
  const out = patchValue(p, key, value, source, evidence)
  getFrame(out)
  return out
}

/** A multi-input proposal must be checked in its final state. Intermediate
 * combinations can violate constraints that the full proposal satisfies. */
export function changeValues(p: AnalysisProject, values: Record<string, number>): AnalysisProject {
  const known = new Map(targets(p).map((t) => [t.key, t]))
  let out = p
  for (const [key, value] of Object.entries(values)) {
    const t = known.get(key)
    ensure(t && Number.isFinite(value), 'Invalid parameter value · ' + key)
    if (t.value !== value) out = patchValue(out, key, value, undefined, 'assumed', t)
  }
  getFrame(out)
  return out
}
function patchValue(
  p: AnalysisProject,
  key: string,
  value: number,
  source?: string,
  evidence: 'configured' | 'assumed' = source ? 'configured' : 'assumed',
  t = targets(p).find((x) => x.key === key)
) {
  ensure(
    t && Number.isFinite(value) && value >= (t.min ?? -Infinity) && value <= (t.max ?? Infinity),
    'Invalid parameter value · ' + key
  )
  const patch = { value, evidence, source }
  const update = (x: NumberInput) => (x.id === t.id ? { ...x, ...patch } : x)
  const links = { ...p.links }
  delete links[key]
  const out = { ...p, links }
  if (key.startsWith('attr.') && p.build)
    out.build = { ...p.build, attributes: p.build.attributes.map(update) }
  else if (key.startsWith('param.'))
    out.economy = {
      ...p.economy,
      params: p.economy.params.map((x) => (x.key === t.id ? { ...x, ...patch } : x))
    }
  else out.numerical = { ...p.numerical, inputs: p.numerical.inputs.map(update) }
  return out
}
export function factValue(target: Target, v: NumericFact) {
  return v.percent && target.unit === '%' ? v.value * 100 : v.value
}
export function bindFact(p: AnalysisProject, index: number, key: string) {
  const a = p.inventory
  const v = a?.facts[index]
  ensure(a && v, 'Unknown repository value')
  const source = a.files[v.file]!.path + ' · ' + v.path
  if (key === 'new') {
    ensure(p.numerical.inputs.length < numericLimits.inputs, 'Input limit reached')
    const ids = new Set([...p.numerical.inputs, ...p.numerical.formulas].map((x) => x.id))
    let id = 'repo' + (index + 1)
    while (ids.has(id)) id += '_'
    const row: NumberInput = {
      id,
      name: v.field || id,
      value: v.value,
      source,
      evidence: 'configured'
    }
    const numerical = { ...p.numerical, inputs: [...p.numerical.inputs, row] }
    assertNumerical(numerical)
    return { ...p, numerical, links: { ...p.links, ['input.' + id]: index } }
  }
  const t = targets(p).find((x) => x.key === key)
  ensure(t, 'Unknown parameter')
  const next = changeValue(p, key, factValue(t, v) * mappedScale(a, key, index), source)
  next.links[key] = index
  return next
}
/** Do not retain a provenance badge after editing, deleting or renaming the target in a sub-editor. */
export function reconcileLinks(p: AnalysisProject) {
  const map = new Map(targets(p).map((t) => [t.key, t]))
  const links = Object.fromEntries(
    Object.entries(p.links).filter(([key, i]) => {
      const t = map.get(key),
        fact = p.inventory?.facts[i]
      return t && fact && t.value === factValue(t, fact) * mappedScale(p.inventory, key, i)
    })
  )
  return { ...p, links }
}
