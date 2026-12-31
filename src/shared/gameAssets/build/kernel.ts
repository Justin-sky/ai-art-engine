import type { NumericalDocument, Quantity } from '../simulation/types'
import { maxArchetypes } from './archetypes'
import {
  ensure,
  entries,
  expression,
  isFormulaKey,
  isKey,
  list,
  valueOf,
  type Values
} from '../simulation/numeric'
import type {
  BuildDocument,
  Component,
  Loadout,
  Modifier,
  ResolvedBuild,
  Synergy,
  Contribution,
  Match,
  BuildIssue
} from './types'

export const buildLimits = {
  attributes: 256,
  slots: 64,
  components: 4096,
  synergies: 1024,
  loadouts: 64,
  capacity: 128
} as const

export function blankBuild(title = 'Untitled', first = '1'): BuildDocument {
  return {
    schema: 'build@1',
    id: 'custom',
    title,
    revision: '1',
    attributes: [],
    slots: [],
    components: [],
    synergies: [],
    loadouts: [{ id: 'set1', name: first, picks: {} }],
    active: 'set1',
    score: 0,
    bindings: { self: {}, other: {} },
    settings: { seed: 2026, runs: 32, limit: 10000, top: 10, alertRate: 0.7, alertFactor: 8 }
  }
}
const whole = (v: number, min: number, max: number) =>
  Number.isSafeInteger(v) && v >= min && v <= max
const validName = (s: unknown) => typeof s === 'string' && s.trim() && s.length <= 256
const reserved = ['pieces', 'spent', 'copies', 'matched', 'tier', 'iteration']
export const isAttributeId = (id: string) => isFormulaKey(id) && !reserved.includes(id)
function catalog<T extends Quantity>(items: T[], size: number, name: string) {
  const ids = new Set<string>()
  for (const v of list(items, size, name)) {
    ensure(
      v && isKey(v.id) && !ids.has(v.id) && validName(v.name),
      'Invalid or duplicate ' + name + ': ' + v?.id
    )
    ensure(
      (v.source === undefined || typeof v.source === 'string') &&
        (!v.evidence || ['assumed', 'configured', 'observed'].includes(v.evidence)),
      'Invalid evidence: ' + v.id
    )
    ids.add(v.id)
  }
  return ids
}
function refs(
  arr: string[],
  set: Set<string> | undefined,
  limit: number,
  key: string,
  unique = true
) {
  list(arr, limit, key)
  ensure(
    arr.every((id) => validName(id) && (!set || set.has(id))) &&
      (!unique || new Set(arr).size === arr.length),
    'Unknown or duplicate reference: ' + key
  )
}
export function assertBuild(d: BuildDocument) {
  ensure(
    d?.schema === 'build@1' && isKey(d.id) && validName(d.title) && validName(d.revision),
    'Expected a build@1 document'
  )
  ensure(!('preset' in d) && !('genre' in d), 'Unexpected preset data')
  const attributes = catalog(d.attributes, buildLimits.attributes, 'attribute'),
    slots = catalog(d.slots, buildLimits.slots, 'slot'),
    components = catalog(d.components, buildLimits.components, 'component'),
    loadouts = catalog(d.loadouts, buildLimits.loadouts, 'loadout')
  catalog(d.synergies, buildLimits.synergies, 'synergy')
  const archetypes = catalog(
    d.archetypes === undefined ? [] : d.archetypes,
    maxArchetypes,
    'archetype'
  )
  for (const a of d.archetypes ?? []) {
    refs(a.tags, undefined, 64, a.id)
    ensure(
      (a.match === 'any' || a.match === 'all') && whole(a.min, 1, 128),
      'Invalid archetype rule: ' + a.id
    )
  }
  ensure(loadouts.has(d.active), 'Unknown active loadout: ' + d.active)
  const s = d.settings
  ensure(
    s &&
      Number.isSafeInteger(s.seed) &&
      whole(s.runs, 1, 5000) &&
      whole(s.limit, 1, 250000) &&
      whole(s.top, 1, 100) &&
      Number.isFinite(s.alertRate) &&
      s.alertRate > 0.5 &&
      s.alertRate <= 1 &&
      Number.isFinite(s.alertFactor) &&
      s.alertFactor > 1,
    'Invalid search or simulation settings'
  )
  refs(s.locked ?? [], slots, 64, 'locked')
  ensure(d.budget == null || (Number.isFinite(d.budget) && d.budget >= 0), 'Invalid budget')
  for (const a of d.attributes) {
    ensure(isFormulaKey(a.id), 'Attribute ID reserved for dice: ' + a.id)
    ensure(
      !reserved.includes(a.id) &&
        Number.isFinite(a.value) &&
        (a.min == null || (Number.isFinite(a.min) && a.min <= a.value)) &&
        (a.max == null || (Number.isFinite(a.max) && a.max >= a.value)),
      'Invalid attribute or range: ' + a.id
    )
  }
  let capacity = 0
  for (const a of d.slots) {
    ensure(whole(a.capacity, 1, 64) && whole(a.min, 0, a.capacity), 'Invalid slot size: ' + a.id)
    capacity += a.capacity
  }
  ensure(capacity <= buildLimits.capacity, 'Total slot capacity exceeds ' + buildLimits.capacity)
  const vars = new Set([...attributes, 'pieces', 'spent'])
  expression(d.score, vars, 'score')
  for (const v of ['copies', 'matched', 'tier']) vars.add(v)
  let effectCount = 0
  function effects(items: Modifier[], id: string) {
    for (const m of list(items, 128, id)) {
      ensure(
        m &&
          attributes.has(m.target) &&
          ['add', 'multiply', 'percent', 'set', 'min', 'max'].includes(m.op) &&
          Number.isSafeInteger(m.priority ?? 0),
        'Invalid effect: ' + id
      )
      expression(m.amount, vars, id + '.' + m.target)
      if (m.when != null) expression(m.when, vars, id + '.when')
      effectCount++
    }
  }
  for (const c of d.components) {
    ensure(
      (c.collectionOnly == null || typeof c.collectionOnly === 'boolean') &&
        Number.isFinite(c.cost) &&
        c.cost >= 0 &&
        whole(c.limit, 1, 128) &&
        (!c.exclusive || validName(c.exclusive)),
      'Invalid component: ' + c.id
    )
    refs(c.tags, undefined, 64, c.id)
    refs(c.slots, slots, 64, c.id)
    refs(c.requires ?? [], components, 128, c.id)
    refs(c.excludes ?? [], components, 128, c.id)
    ensure(
      !c.excludes?.includes(c.id) && !c.requires?.some((k) => c.excludes?.includes(k)),
      'Conflicting requirements: ' + c.id
    )
    effects(c.effects, c.id)
  }
  // A dependency cycle cannot be assembled in a defined unlocking order.
  const byId = new Map(d.components.map((c) => [c.id, c]))
  const done = new Set<string>(),
    pending = new Set<string>()
  // A valid imported chain may contain the entire catalog. Avoid depending on the
  // (different on each Electron platform) size of the JavaScript call stack.
  for (const root of d.components) {
    if (done.has(root.id)) continue
    const stack = [{ item: root, next: 0 }]
    pending.add(root.id)
    while (stack.length) {
      const frame = stack[stack.length - 1]!
      const child = frame.item.requires?.[frame.next++]
      if (child === undefined) {
        pending.delete(frame.item.id)
        done.add(frame.item.id)
        stack.pop()
      } else if (!done.has(child)) {
        ensure(!pending.has(child), 'Requirement cycle: ' + child)
        pending.add(child)
        stack.push({ item: byId.get(child)!, next: 0 })
      }
    }
  }
  for (const b of d.synergies) {
    refs(b.members, components, 4096, b.id)
    refs(b.tags, undefined, 64, b.id)
    ensure(
      b.members.length + b.tags.length > 0 &&
        ['any', 'all'].includes(b.match) &&
        ['selected', 'collection'].includes(b.scope) &&
        ['highest', 'all'].includes(b.stack) &&
        (b.duplicates == null || typeof b.duplicates === 'boolean'),
      'Invalid synergy: ' + b.id
    )
    let prev = 0
    for (const t of list(b.tiers, 64, b.id)) {
      ensure(whole(t.count, prev + 1, 4096), 'Thresholds must increase: ' + b.id)
      prev = t.count
      effects(t.effects, b.id)
    }
    ensure(prev > 0, 'Missing thresholds: ' + b.id)
  }
  ensure(effectCount <= 32768, 'Too many modifiers')
  for (const p of d.loadouts) {
    ensure(p.archetype === undefined || archetypes.has(p.archetype), 'Unknown archetype: ' + p.id)
    ensure(!!p.picks, 'Missing slots: ' + p.id)
    for (const [slot, picks] of entries(p.picks, p.id, 64)) {
      ensure(slots.has(slot), 'Unknown slot: ' + slot)
      refs(picks, components, 128, p.id, false)
    }
    refs(p.owned ?? [], components, 4096, p.id)
  }
  ensure(d.bindings?.self && d.bindings.other, 'Missing bindings')
  const targets = new Set<string>()
  for (const map of [d.bindings.self, d.bindings.other])
    for (const [k, v] of entries(map, 'bindings', 512)) {
      ensure(attributes.has(v) && !targets.has(k), 'Unknown attribute or duplicate input: ' + k)
      targets.add(k)
    }
  if (d.bindings.process != null) ensure(isKey(d.bindings.process), 'Invalid process identifier')
  if (d.bindings.draw != null) ensure(d.bindings.process, 'Missing process for draw expression')
}

export function parseBuild(raw: unknown): BuildDocument {
  const obj = typeof raw === 'string' ? JSON.parse(raw) : raw
  const d = obj?.kind === 'build_bundle' ? obj.document : obj
  assertBuild(d)
  return d
}
export function validateBindings(doc: BuildDocument, n: NumericalDocument) {
  const inputKeys = new Set(n.inputs.map((i) => i.id))
  for (const k of [...Object.keys(doc.bindings.self), ...Object.keys(doc.bindings.other)])
    ensure(inputKeys.has(k), 'Unknown numerical input: ' + k)
  const { process, draw } = doc.bindings
  if (process) {
    const p = n.processes.find((i) => i.id === process)
    ensure(p, 'Unknown numerical process: ' + process)
    if (draw != null)
      expression(
        draw,
        new Set([
          ...inputKeys,
          ...n.formulas.map((f) => f.id),
          ...p.locals.map((v) => v.id),
          'iteration'
        ]),
        'draw'
      )
  }
}
export function isMember(c: Component, b: Synergy) {
  return (
    b.members.includes(c.id) ||
    (b.tags.length > 0 &&
      (b.match === 'all'
        ? b.tags.every((v) => c.tags.includes(v))
        : b.tags.some((v) => c.tags.includes(v))))
  )
}
export function selectLoadout(doc: BuildDocument, id = doc.active) {
  const set = doc.loadouts.find((v) => v.id === id)
  ensure(set, 'Unknown loadout: ' + id)
  return set
}

type EffectSource = {
  key: string
  kind: 'component' | 'synergy'
  count: number
  tier: number
  effect: Modifier
}
function modify(n: number, op: Modifier['op'], amount: number) {
  switch (op) {
    case 'set':
      return amount
    case 'add':
      return n + amount
    case 'multiply':
      return n * amount
    case 'percent':
      return n * (1 + amount / 100)
    case 'min':
      return Math.min(n, amount)
    case 'max':
      return Math.max(n, amount)
  }
}
/** Compact, immutable lookup indices are shared by all candidates of one analysis. */
export class BuildKernel {
  readonly components: Map<string, Component>
  private readonly index: Map<string, number>
  private readonly memberIds: Map<string, Set<string>>
  constructor(readonly doc: BuildDocument) {
    assertBuild(doc)
    this.components = new Map(doc.components.map((c) => [c.id, c]))
    this.index = new Map(doc.components.map((c, i) => [c.id, i]))
    // Index only tags that rules actually query. Buckets follow catalog order.
    const byTag = new Map<string, Set<string>>()
    for (const rule of doc.synergies)
      for (const tag of rule.tags) if (!byTag.has(tag)) byTag.set(tag, new Set())
    if (byTag.size)
      for (const c of doc.components) for (const tag of c.tags) byTag.get(tag)?.add(c.id)
    const cache = new Map<string, Set<string>>()
    const tagged = (b: Synergy) => {
      if (b.tags.length === 1) return byTag.get(b.tags[0]!)!
      const key = b.match + JSON.stringify(b.tags)
      const hit = cache.get(key)
      if (hit) return hit
      const buckets = b.tags.map((tag) => byTag.get(tag)!)
      let ids: Set<string>
      if (b.match === 'all') {
        const first = buckets.reduce((a, v) => (v.size < a.size ? v : a))
        ids = new Set()
        for (const id of first) if (buckets.every((s) => s.has(id))) ids.add(id)
      } else {
        // Union in catalog order even when the tags were supplied in another order.
        const union = new Set<string>()
        for (const set of buckets) {
          for (const id of set) union.add(id)
          if (union.size === this.components.size) break
        }
        ids =
          union.size < this.components.size / 8
            ? new Set([...union].sort((a, b) => this.index.get(a)! - this.index.get(b)!))
            : new Set(doc.components.filter((c) => union.has(c.id)).map((c) => c.id))
      }
      cache.set(key, ids)
      return ids
    }
    this.memberIds = new Map()
    for (const b of doc.synergies) {
      const matches = b.tags.length ? tagged(b) : undefined
      if (matches && !b.members.length) this.memberIds.set(b.id, matches)
      else {
        const ids = new Set(b.members)
        if (matches) for (const id of matches) ids.add(id)
        this.memberIds.set(b.id, ids)
      }
    }
  }
  /** Membership includes both explicit IDs and tag matches, independent of the current loadout. */
  membersFor(synergyId: string): ReadonlySet<string> {
    const members = this.memberIds.get(synergyId)
    ensure(members, 'Unknown synergy: ' + synergyId)
    return members
  }
  resolve(
    p: Loadout = selectLoadout(this.doc),
    trace = true,
    inspect?: (effect: Modifier, values: Readonly<Values>) => void,
    inspectOnly?: ReadonlySet<Modifier>
  ): ResolvedBuild {
    const d = this.doc
    const selected: string[] = [],
      issues: BuildIssue[] = [],
      counts = new Map<string, number>(),
      groups = new Map<string, string>()
    let spent = 0
    for (const slot of d.slots) {
      const picks = p.picks[slot.id] ?? []
      if (picks.length < slot.min)
        issues.push({ code: 'missing', id: slot.id, detail: slot.min - picks.length })
      if (picks.length > slot.capacity)
        issues.push({ code: 'capacity', id: slot.id, detail: slot.capacity })
      for (const id of picks) {
        const c = this.components.get(id)
        ensure(c, 'Unknown component: ' + id)
        if (c.collectionOnly || (c.slots.length && !c.slots.includes(slot.id)))
          issues.push({ code: 'slot', id, detail: slot.id })
        counts.set(id, (counts.get(id) ?? 0) + 1)
        selected.push(id)
        spent += c.cost
      }
    }
    ensure(Number.isFinite(spent), 'Cost overflow')
    if (d.budget != null && spent > d.budget + 1e-9)
      issues.push({ code: 'budget', id: p.id, detail: d.budget })
    const effects: EffectSource[] = []
    // Selection order must never alter a tied priority. Use component catalog order, then tier order.
    const unique = [...counts.keys()].sort((a, b) => this.index.get(a)! - this.index.get(b)!)
    for (const id of unique) {
      const c = this.components.get(id)!,
        copies = counts.get(id)!
      if (copies > c.limit) issues.push({ code: 'limit', id, detail: c.limit })
      for (const key of c.requires ?? [])
        if (!counts.has(key)) issues.push({ code: 'requires', id, detail: key })
      for (const key of c.excludes ?? [])
        if (counts.has(key)) issues.push({ code: 'excludes', id, detail: key })
      if (c.exclusive) {
        const other = groups.get(c.exclusive)
        if (other) issues.push({ code: 'exclusive', id, detail: other })
        groups.set(c.exclusive, id)
      }
      for (let i = 0; i < copies; i++)
        for (const effect of c.effects)
          effects.push({ kind: 'component', key: id, count: i + 1, tier: 0, effect })
    }
    const collected = [...new Set([...unique, ...(p.owned ?? [])])]
    const matches: Match[] = []
    for (const b of d.synergies) {
      const candidates = b.scope === 'collection' ? collected : b.duplicates ? selected : unique
      const ids = this.memberIds.get(b.id)!
      const members = candidates.filter((id) => ids.has(id))
      const passed = b.tiers.filter((t) => t.count <= members.length)
      const active = b.stack === 'highest' ? passed.slice(-1) : passed
      for (const t of active)
        for (const effect of t.effects)
          effects.push({ kind: 'synergy', key: b.id, count: members.length, tier: t.count, effect })
      matches.push({
        id: b.id,
        members,
        count: members.length,
        tiers: active.map((v) => v.count),
        next: b.tiers[passed.length]?.count
      })
    }
    const changes: Contribution[] = [],
      vars: Values = { spent, pieces: selected.length },
      attributes: Values = {}
    for (const a of d.attributes) vars[a.id] = a.value
    effects.sort((a, b) => (a.effect.priority ?? 0) - (b.effect.priority ?? 0))
    for (const { kind, key, count, tier, effect } of effects) {
      const { target, op } = effect
      const before = vars[target]!
      vars.copies = kind === 'component' ? count : 0
      vars.matched = kind === 'synergy' ? count : 0
      vars.tier = tier
      if (inspect && (!inspectOnly || inspectOnly.has(effect))) inspect(effect, { ...vars })
      const applied = effect.when == null || !!valueOf(effect.when, vars)
      const amount = applied ? valueOf(effect.amount, vars) : 0
      const after = applied ? modify(before, op, amount) : before
      ensure(Number.isFinite(after), 'Modifier overflow: ' + key + '.' + target)
      vars[target] = after
      if (trace)
        changes.push({ kind, source: key, target, op, tier, before, amount, after, applied })
    }
    for (const a of d.attributes) {
      const before = vars[a.id]!
      const after = Math.max(a.min ?? -Infinity, Math.min(a.max ?? Infinity, before))
      if (trace && before !== after)
        changes.push({
          kind: 'bound',
          source: a.id,
          target: a.id,
          op: before > after ? 'min' : 'max',
          tier: 0,
          before,
          amount: after,
          after,
          applied: true
        })
      attributes[a.id] = vars[a.id] = after
    }
    return {
      id: p.id,
      name: p.name,
      selected,
      spent,
      issues,
      matches,
      attributes,
      changes,
      score: valueOf(d.score, vars)
    }
  }
}
export function mapBuildInputs(doc: BuildDocument, own: ResolvedBuild, other?: ResolvedBuild) {
  const result: Values = {}
  for (const [key, id] of Object.entries(doc.bindings.self)) result[key] = own.attributes[id]!
  if (other)
    for (const [key, id] of Object.entries(doc.bindings.other)) result[key] = other.attributes[id]!
  return result
}
