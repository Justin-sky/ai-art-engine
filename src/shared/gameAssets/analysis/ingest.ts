import { ensure } from '../simulation/numeric'
import { recognizeGame } from './catalog'
import type { Genre, Lang } from './contract'
import { extractTables } from './dataTables'
import fieldNames from './fieldNames.json'
import fieldSignals from './fieldSignals.json'
import {
  adapterName,
  excludedRepositoryPath,
  isTarget,
  normalizedField,
  validateAdapter,
  type AdapterBinding,
  type Mapping,
  type MappingRow
} from './manifest'
import { loadModel } from './native'
import type {
  AnalysisProject,
  targets,
  bindFact,
  Target,
  factValue,
  getFrame,
  opponentBindings
} from './project'
import type { Inventory } from './repository'

// A pair of signals is required. A party's generic HP/attack pair comes last.
const signatures = Object.entries(fieldSignals).map(
  ([key, [left, right]]) => [key as Genre, left!, right!] as const
)
const signals = new Set(signatures.flatMap(([, a, b]) => [...a, ...b]))
const aliasesById = new Map(Object.entries(fieldNames))
const canonical = new Map<string, string>()
for (const [id, aliases] of aliasesById)
  for (const name of aliases) canonical.set(normalizedField(name), id)
export function inferInventory(
  title: string,
  lang: Lang,
  description: string,
  a: Inventory,
  override?: Genre[]
) {
  const manifest = a.adapter?.manifest
  const name = title.trim() || manifest?.title || a.root
  if (override?.length) return recognizeGame(name, lang, description, override)
  if (manifest?.genres) {
    const profile = recognizeGame(name, lang, '', manifest.genres)
    profile.reason = adapterName + ' · ' + profile.genres.join(' / ')
    return profile
  }
  const samples = new Set<string>()
  for (const f of a.files) {
    if (f.count)
      samples.add(
        f.path
          .split('/')
          .pop()!
          .replace(/\.[^.]+$/, '')
      )
    if (samples.size >= 75) break
  }
  const fields = new Set<string>()
  for (const f of a.facts) {
    if (f.candidate) continue
    if (samples.size < 130) samples.add(f.field)
    const field = normalizedField(f.field)
    const key = canonical.get(field) ?? field
    if (signals.has(key)) fields.add(key)
  }
  const hints = description + ' ' + [...samples].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2')
  const profile = recognizeGame(name, lang, hints)
  if (profile.source !== 'unknown') return profile
  for (const [genre, a, b] of signatures) {
    const first = a.find((k) => fields.has(k)),
      second = b.find((k) => fields.has(k))
    if (!first || !second) continue
    const inferred = recognizeGame(name, lang, '', [genre])
    inferred.source = 'keywords'
    const note =
      lang === 'zh' ? '根据字段组合推测，请核实' : 'Inferred from fields · review required' // cjk-ok
    inferred.reason = note + ' · ' + first + ' + ' + second
    return inferred
  }
  return profile
}

function bindingFields(rule: AdapterBinding) {
  return new Set(
    [...(rule.field ? [rule.field] : []), ...(rule.aliases ?? [])].map(normalizedField)
  )
}
function matchesSource(
  a: Inventory,
  rule: AdapterBinding,
  index: number,
  fields = bindingFields(rule)
) {
  const fact = a.facts[index]!
  return (
    (!rule.file || a.files[fact.file]?.path === a.adapter!.root + rule.file) &&
    (!rule.path || fact.path === rule.path) &&
    (!fields.size || fields.has(normalizedField(fact.field)))
  )
}

// Manual rebinding and editor reconciliation use the same unit conversion as import.
// Selecting a different source for the same target must not inherit its configured scale.
export function mappedScale(a: Inventory | undefined, key: string, index: number) {
  const adapter = a?.adapter,
    fact = a?.facts[index]
  if (!a || !adapter || !fact || fact.candidate) return 1
  const rule = adapter.manifest.bindings?.find((b) => b.target === key)
  return rule?.scale && matchesSource(a, rule, index) ? rule.scale : 1
}

type Hooks = {
  targets: typeof targets
  bindFact: typeof bindFact
  patchValue: (
    p: AnalysisProject,
    key: string,
    value: number,
    source: string,
    evidence: 'configured',
    t: Target
  ) => AnalysisProject
  factValue: typeof factValue
  getFrame: typeof getFrame
  opponentBindings: typeof opponentBindings
}
type Match = {
  row: MappingRow
  file?: string
  groups: Group[]
}
type Group = { count: number; examples: number[]; candidate: boolean; inferred: number }
type Slots = Map<string | undefined, Group>
type Scope = Map<string | undefined, Slots>
const sampleSize = 8
function record(row: Group | undefined, index: number, candidate: boolean) {
  if (!row || (candidate && !row.candidate && row.count)) return
  if (!candidate && row.candidate) {
    row.count = 0
    row.examples = []
  }
  row.candidate = candidate
  row.count++
  if (row.examples.length < sampleSize) row.examples.push(index)
}
function aggregate(row: MappingRow, groups: Group[]) {
  const candidate = !groups.some((g) => g.count && !g.candidate)
  const matching = groups.filter((g) => g.count && g.candidate === candidate)
  row.count = matching.reduce((sum, g) => sum + g.count, 0)
  if (!row.count) return
  row.examples = matching
    .flatMap((g) => g.examples)
    .sort((a, b) => a - b)
    .slice(0, sampleSize)
  row.status = candidate
    ? 'candidate'
    : row.count > 1 || (row.source === 'inferred' && matching.some((g) => g.inferred > 1))
      ? 'ambiguous'
      : 'bound'
}

// Validate interdependent inputs in their final state. Bad scalar values only reject
// their own row. If the combined model fails, recheck each edit through the manual API.
function bindRows(
  p: AnalysisProject,
  rows: MappingRow[],
  targets: Map<string, Target>,
  hooks: Hooks
) {
  let next = p
  const invalid = (row: MappingRow) => {
    delete row.index
    row.status = 'invalid'
    row.reason = 'Outside target or model limits'
  }
  const a = p.inventory!
  for (const row of rows) {
    if (row.status !== 'bound' || row.source === 'native') continue
    const i = row.examples[0]!,
      t = targets.get(row.target)!,
      fact = a.facts[i]!
    const source = a.files[fact.file]!.path + ' · ' + fact.path
    try {
      next = hooks.patchValue(
        next,
        row.target,
        hooks.factValue(t, fact) * row.scale,
        source,
        'configured',
        t
      )
      next.links[row.target] = i
      row.index = i
    } catch {
      invalid(row)
    }
  }
  if (next === p) return p
  try {
    hooks.getFrame(next)
    return next
  } catch {
    next = p
    for (const row of rows) {
      if (row.index === undefined || row.source === 'native') continue
      try {
        next = hooks.bindFact(next, row.index, row.target)
      } catch {
        invalid(row)
      }
    }
    return next
  }
}

export function mapInventory(project: AnalysisProject, inventory: Inventory, hooks: Hooks) {
  const adapter = inventory.adapter
  const mapping: Mapping = { rows: [], issues: [] }
  if (adapter) mapping.manifest = inventory.files[adapter.file]!.path
  const a = { ...inventory, mapping }
  const base = { ...project, inventory: a }
  const native = loadModel(base, a, mapping.issues)
  let p: AnalysisProject = native ?? base
  const targets = hooks.targets(p)
  const keys = new Map(targets.map((t) => [t.key, t]))
  const rules = adapter?.manifest.bindings ?? []
  const explicit = new Set(rules.map((b) => b.target))
  if (native) {
    for (const [target, index] of Object.entries(p.links)) {
      if (explicit.has(target)) continue
      mapping.rows.push({
        target,
        index,
        examples: [index],
        scale: 1,
        count: 1,
        status: 'bound',
        source: 'native'
      })
    }
  }
  const pending: Match[] = []
  // Rules share a bounded counter for each distinct file/path/field selector. A common
  // column matched by hundreds of targets still costs at most eight lookups per fact.
  const index = new Map<string | undefined, Scope>()
  function register(target: string, fields: Set<string>, rule?: AdapterBinding) {
    const row: MappingRow = {
      target,
      source: rule ? 'manifest' : 'inferred',
      status: 'missing',
      examples: [],
      count: 0,
      scale: rule?.scale ?? 1
    }
    const file = rule?.file && adapter!.root + rule.file
    if (!index.has(file)) index.set(file, new Map())
    const scope = index.get(file)!
    if (!scope.has(rule?.path)) scope.set(rule?.path, new Map())
    const slots = scope.get(rule?.path)!
    const groups: Group[] = []
    for (const field of fields.size ? fields : [undefined]) {
      if (!slots.has(field))
        slots.set(field, { count: 0, examples: [], candidate: false, inferred: 0 })
      const group = slots.get(field)!
      if (!rule) group.inferred++
      groups.push(group)
    }
    pending.push({ row, file, groups })
  }
  for (const rule of rules) register(rule.target, bindingFields(rule), rule)
  if ((!adapter && !native) || adapter?.manifest.autoBind) {
    for (const t of targets) {
      if (explicit.has(t.key) || Object.hasOwn(p.links, t.key)) continue
      register(t.key, new Set([t.id, ...(aliasesById.get(t.id) ?? [])].map(normalizedField)))
    }
  }
  const paths = new Map<string, string>()
  for (const f of a.files) paths.set(f.path, paths.has(f.path) ? 'duplicate' : f.status)
  const incomplete =
    a.omitted > 0 || a.files.some((f) => f.status === 'limit' || f.status === 'oversize')
  function match(slots: Slots | undefined, field: string, i: number, candidate: boolean) {
    if (!slots) return
    record(slots.get(undefined), i, candidate)
    record(slots.get(field), i, candidate)
  }
  const global = index.get(undefined)
  if (index.size)
    a.facts.forEach((f, i) => {
      const scoped = index.get(a.files[f.file]!.path)
      if (!global && !scoped) return
      const field = normalizedField(f.field),
        candidate = !!f.candidate
      if (global) {
        match(global.get(undefined), field, i, candidate)
        match(global.get(f.path), field, i, candidate)
      }
      if (scoped) {
        match(scoped.get(undefined), field, i, candidate)
        match(scoped.get(f.path), field, i, candidate)
      }
    })
  for (const { row, file, groups } of pending) {
    aggregate(row, groups)
    if (!row.count && row.source === 'inferred') continue
    if (!keys.has(row.target)) row.status = 'unknown'
    else if (file && paths.get(file) !== 'read') {
      row.status = paths.has(file) ? 'invalid' : 'missing'
      row.reason = file + ' · ' + (paths.get(file) ?? 'missing')
    } else if (row.status === 'bound' && !file && incomplete) {
      row.status = 'invalid'
      row.reason = 'Incomplete inventory'
    }
    mapping.rows.push(row)
  }
  p = bindRows(p, mapping.rows, keys, hooks)
  for (const row of mapping.rows) {
    if (row.status !== 'bound')
      mapping.issues.push([row.target, row.status, row.reason ?? row.count].join(' · '))
  }
  // Generated models have no references to repository tables yet. Attach them after
  // binding so each input edit need not validate all imported cells again.
  if (!native) p.numerical.tables.push(...extractTables(a))
  const { worldBindings, opponentBindings } = adapter?.manifest ?? {}
  if (worldBindings) p = { ...p, bindings: { ...p.bindings, ...worldBindings } }
  if (opponentBindings) {
    ensure(
      p.world.kind === 'battle' || p.world.kind === 'cards',
      'Unsupported opponentBindings · ' + p.world.kind
    )
    p = { ...p, opponentBindings: { ...hooks.opponentBindings(p), ...opponentBindings } }
  }
  if (worldBindings || opponentBindings) hooks.getFrame(p)
  return p
}

export function validateMapping(a: Inventory) {
  const { adapter, mapping } = a
  const error = 'Invalid repository mapping'
  if (adapter !== undefined) {
    ensure(
      adapter &&
        Number.isInteger(adapter.file) &&
        typeof adapter.root === 'string' &&
        (!adapter.root || /^[^/]+\/$/.test(adapter.root)),
      error
    )
    const file = a.files[adapter.file]
    ensure(
      file?.status === 'read' &&
        !excludedRepositoryPath(file.path) &&
        file.path.toLowerCase() === (adapter.root + adapterName).toLowerCase(),
      error
    )
    validateAdapter(adapter.manifest)
  }
  if (mapping === undefined) return
  ensure(
    mapping &&
      mapping.manifest === (adapter ? a.files[adapter.file]!.path : undefined) &&
      Array.isArray(mapping.rows) &&
      mapping.rows.length <= 4096 &&
      Array.isArray(mapping.issues) &&
      mapping.issues.length <= 4096 &&
      mapping.issues.every((s) => typeof s === 'string' && s.length <= 4096),
    error
  )
  const seen = new Set<string>()
  const rules = new Map(adapter?.manifest.bindings?.map((b) => [b.target, b]))
  for (const r of mapping.rows) {
    ensure(
      r &&
        isTarget(r.target) &&
        !seen.has(r.target) &&
        ['native', 'manifest', 'inferred'].includes(r.source) &&
        ['bound', 'ambiguous', 'missing', 'invalid', 'candidate', 'unknown'].includes(r.status) &&
        (r.reason === undefined || (typeof r.reason === 'string' && r.reason.length <= 2048)) &&
        (r.source === 'manifest') === rules.has(r.target) &&
        r.scale === (rules.get(r.target)?.scale ?? 1) &&
        Number.isInteger(r.count) &&
        r.count >= 0 &&
        r.count <= a.facts.length &&
        Array.isArray(r.examples) &&
        r.examples.length === Math.min(sampleSize, r.count) &&
        r.examples.every((i) => Number.isInteger(i) && a.facts[i]) &&
        new Set(r.examples).size === r.examples.length &&
        (r.status === 'bound'
          ? r.count === 1 &&
            r.index === r.examples[0] &&
            !a.facts[r.index!]!.candidate &&
            a.files[a.facts[r.index!]!.file]!.status === 'read'
          : r.index === undefined),
      error
    )
    const rule = rules.get(r.target)
    if (rule) {
      const fields = bindingFields(rule)
      ensure(
        r.examples.every((i) => matchesSource(a, rule, i, fields)),
        error
      )
    }
    seen.add(r.target)
  }
  for (const key of rules.keys()) ensure(seen.has(key), error)
}
