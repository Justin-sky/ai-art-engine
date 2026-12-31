import type { DraftConfig } from '../draft/types'
import type { LevelSet } from '../levels/types'
import { validateLevels } from '../levels/validate'
import { validateDraft } from '../draft/validate'
import { assertBuild, validateBindings } from '../build/kernel'
import type { BuildDocument } from '../build/types'
import { assertPlan } from '../economy/plan'
import { resolveSources } from '../simulation/validate'
import { assertNumerical, ensure, NumericalKernel } from '../simulation/numeric'
import type { NumericalDocument } from '../simulation/types'
import type { FileRecord, Inventory } from './repository'
import type { AnalysisProject } from './project'
import { defaultWorld, worldInputs, worldRanges } from './worldConfig'
import { needsNumbers } from '../simulation/types'
import type { EconomyPlan } from '../economy/model'

// Ephemeral: never include unrelated source documents in an inventory export or a worker message.
const known = new WeakMap<
  FileRecord,
  NumericalDocument | BuildDocument | EconomyPlan | LevelSet | DraftConfig
>()
export function rememberModel(record: FileRecord, data: unknown) {
  if (!data || typeof data !== 'object' || !('schema' in data)) return
  if (!['numerical@1', 'build@1', 'economy@1', 'draft@1', 'levels@1'].includes(String(data.schema)))
    return
  try {
    const d = JSON.parse(JSON.stringify(data), (k, v) => {
      if (['__proto__', 'constructor', 'prototype'].includes(k)) throw new Error('Invalid key')
      return v
    })
    if (d.schema === 'numerical@1') assertNumerical(d)
    else if (d.schema === 'build@1') assertBuild(d)
    else if (d.schema === 'draft@1') validateDraft(d)
    else if (d.schema === 'levels@1') validateLevels(d)
    else assertPlan(d)
    known.set(record, d)
  } catch {
    record.unresolved++
  }
}
const clean = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
const stem = (s: string) =>
  s.replace(/\.(?:numerical|build|economy|levels|draft)?\.?json[c5]?$/i, '')
function compatibleKeys(p: AnalysisProject) {
  const keys: Record<string, string> = {}
  const names: Record<string, string[]> = {
    damage: ['damageA', 'baseA', 'damage', 'atkA', 'powerA', 'atk', 'attack'],
    health: ['healthA', 'lifeA', 'hpA', 'health', 'life', 'hp'],
    armor: ['defA', 'guardA', 'armorA', 'def', 'armor', 'guard']
  }
  const vars = new NumericalKernel(p.numerical).evaluate()
  for (const key of worldInputs(p.worldKind)) {
    const [lo, hi] = worldRanges[key]!
    const id = (names[key] ?? [key + 'A', key]).find(
      (id) => vars[id] != null && vars[id]! >= lo && vars[id]! <= hi
    )
    if (id) keys[key] = id
  }
  return keys
}
export function loadModel(
  p: AnalysisProject,
  a: Inventory,
  issues: string[] = []
): AnalysisProject | undefined {
  const models = a.adapter?.manifest.models
  if (a.adapter && !models) return
  const root = a.adapter?.root ?? ''
  const options = a.files.flatMap((f, index) => {
    const doc = known.get(f)
    return doc && f.status === 'read' ? [{ doc, index, path: f.path }] : []
  })
  const nums = options.filter((x) => x.doc.schema === 'numerical@1')
  const title = clean(p.profile.title)
  const matches = models
    ? nums.filter((v) => v.path === root + models.numerical)
    : nums.length === 1
      ? nums
      : nums.filter(
          (v) =>
            title &&
            ((v.doc.schema === 'numerical@1' && clean(v.doc.title).includes(title)) ||
              clean(stem(v.path).split('/').pop()!) === title)
        )
  const n = matches[0]
  if (matches.length !== 1 || n?.doc.schema !== 'numerical@1') {
    ensure(!models, 'Missing, invalid or duplicate numerical@1 · ' + models?.numerical)
    if (nums.length)
      issues.push(
        'Ambiguous numerical@1 · ' +
          nums.length +
          ' · ' +
          nums
            .slice(0, 3)
            .map((v) => v.path)
            .join(' / ')
      )
    return
  }
  const numerical = n.doc
  const pair = (schema: string, path?: string) => {
    if (models && !path) return
    const pairs = options.filter(
      (v) =>
        v.doc.schema === schema && (path ? v.path === root + path : stem(v.path) === stem(n.path))
    )
    if (path) ensure(pairs.length === 1, 'Missing, invalid or duplicate ' + schema + ' · ' + path)
    if (pairs.length > 1) {
      issues.push(
        'Ambiguous ' +
          schema +
          ' · ' +
          pairs.length +
          ' · ' +
          pairs
            .slice(0, 3)
            .map((v) => v.path)
            .join(' / ')
      )
      return
    }
    return pairs[0]
  }
  const b = pair('build@1', models?.build)
  const build = b?.doc.schema === 'build@1' ? b.doc : undefined
  const e = pair('economy@1', models?.economy)
  const nativeEconomy = e?.doc.schema === 'economy@1' ? e.doc : undefined
  const next = fromDocuments(
    p,
    structuredClone(numerical),
    build && structuredClone(build),
    nativeEconomy && structuredClone(nativeEconomy)
  )
  next.modelFiles = [n.path, ...(b ? [b.path] : []), ...(e ? [e.path] : [])]
  const stages = pair('levels@1', models?.levels)
  if (stages?.doc.schema === 'levels@1') {
    const levels = structuredClone(stages.doc)
    next.modelFiles.push(stages.path)
    const pool = pair('draft@1', models?.draft)
    if (pool?.doc.schema === 'draft@1') {
      if (levels.draft) {
        ensure(!models?.draft, 'Duplicate embedded and standalone draft@1')
        issues.push('Ignored duplicate draft@1 · ' + pool.path)
      } else {
        levels.draft = structuredClone(pool.doc)
        next.modelFiles.push(pool.path)
      }
    }
    validateLevels(levels)
    next.levels = levels
  }
  bindInventory(next, a, n.index, b?.index, e?.index)
  return next
}

/** Use the same model wiring for canvas selections and local model files. */
export function fromDocuments(
  p: AnalysisProject,
  numerical: NumericalDocument,
  build?: BuildDocument,
  nativeEconomy?: EconomyPlan
) {
  if (build) validateBindings(build, numerical)
  const economy = nativeEconomy ?? structuredClone(p.economy)
  if (!nativeEconomy) {
    const process =
      numerical.processes.find((v) => v.id === build?.bindings.process) ?? numerical.processes[0]
    const output = numerical.formulas[0]?.id ?? numerical.inputs[0]?.id
    economy.rules = economy.rules.filter((r) => r.id !== 'offline')
    const first = process?.locals[0]
    economy.simulation = {
      schema: 'simulation@1',
      build: build
        ? { opponent: (build.loadouts.find((l) => l.id !== build.active) ?? build.loadouts[0])!.id }
        : undefined,
      processes: process
        ? [
            {
              rule: 'attempt',
              process: process.id,
              record: first ? { outcome: first.id } : undefined
            }
          ]
        : undefined,
      outputs: !process && output ? { projectOutput: output } : undefined
    }
    if (!process && output) {
      const grant = economy.rules
        .find((r) => r.id === 'attempt')!
        .postings.find((v) => v.resource === 'tokens')!
      grant.amount = 'min(1000000,max(0,floor(projectOutput)))'
    }
  }
  assertPlan(economy)
  if (economy.simulation)
    resolveSources(economy.simulation, {
      numerical,
      build: needsNumbers(economy.simulation) ? build : undefined
    })
  const kind =
    build && p.worldKind === 'economy' && p.profile.source === 'unknown' ? 'battle' : p.worldKind
  const next: AnalysisProject = {
    ...p,
    numerical,
    build,
    economy,
    seed: numerical.seed,
    worldKind: kind,
    world: defaultWorld(kind, p.profile.genres[0]!, p.lang),
    links: {}
  }
  next.bindings = compatibleKeys(next)
  return next
}
function bindInventory(next: AnalysisProject, a: Inventory, n: number, b?: number, e?: number) {
  const { build, numerical, economy } = next
  const bound = new Set([
    ...Object.keys(build?.bindings.self ?? {}),
    ...Object.keys(build?.bindings.other ?? {})
  ])
  a.facts.forEach((f, i) => {
    const match = /^\$\/(inputs|attributes|params)\[(\d+)\]\/value$/.exec(f.path)
    if (!match) return
    const k = Number(match[2])
    if (
      f.file === n &&
      match[1] === 'inputs' &&
      numerical.inputs[k] &&
      !bound.has(numerical.inputs[k]!.id)
    )
      next.links['input.' + numerical.inputs[k]!.id] = i
    if (f.file === b && match[1] === 'attributes' && build?.attributes[k])
      next.links['attr.' + build.attributes[k]!.id] = i
    if (f.file === e && match[1] === 'params' && economy.params[k])
      next.links['param.' + economy.params[k]!.key] = i
  })
}
