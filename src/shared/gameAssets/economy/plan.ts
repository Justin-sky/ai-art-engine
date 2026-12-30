import { validateMxFormula } from '../machinationsV2'
import { validateProfile } from '../simulation/validate'
import { assertReference } from './catalog'
import {
  scaledUnits,
  scopes,
  type EconomyModule,
  type EconomyPlan,
  type EconomyRule,
  type Port,
  type Scenario
} from './model'

export const validKey = (id: string) =>
  typeof id === 'string' &&
  /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(id) &&
  !Object.hasOwn(Object.prototype, id)
const driverParts = {
  defense: ['entry', 'shop', 'battle', 'rewards', 'rank', 'offers'],
  market: ['trade'],
  draft: ['draw', 'return'],
  mx: []
} as const
const requiredFields = {
  defense: {
    resources: ['free', 'tiger', 'benchKey', 'pill', 'stone', 'rewind', 'fruit', 'energy'],
    params: [
      'refreshCost',
      'victoryFruit',
      'candidates',
      'boardSize',
      'peachEvery',
      'risk',
      'difficulty',
      'bossRisk',
      'refreshes',
      'reserve',
      'target',
      'maxTries',
      'useRewindAt',
      'packCost'
    ]
  },
  market: { resources: ['goods', 'gold'], params: ['volume', 'unitPrice', 'taxPct'] },
  draft: { resources: ['stock', 'held', 'gold'], params: ['cost', 'eliminateEvery'] },
  mx: { resources: [], params: [] }
} as const
export function modulePath(plan: EconomyPlan, id: string): EconomyModule[] {
  const list: EconomyModule[] = []
  const byId = new Map(plan.modules.map((m) => [m.id, m]))
  let current = byId.get(id)
  while (current) {
    if (list.includes(current)) throw new Error('Module parent cycle: ' + id)
    list.unshift(current)
    current = current.parent ? byId.get(current.parent) : undefined
  }
  return list
}
export function subtree(plan: EconomyPlan, id: string): Set<string> {
  const result = new Set<string>([id])
  for (let i = 0; i < plan.modules.length; i++) {
    const before = result.size
    for (const m of plan.modules) if (m.parent && result.has(m.parent)) result.add(m.id)
    if (before === result.size) break
  }
  return result
}
export function enabledModules(plan: EconomyPlan): Set<string> {
  const result = new Set(plan.modules.map((m) => m.id))
  for (const m of plan.modules)
    if (m.enabled === false) for (const id of subtree(plan, m.id)) result.delete(id)
  return result
}
export function port(
  direction: Port['direction'],
  key: string,
  kind: Port['kind'] = 'resource'
): Port {
  return { direction, key, kind }
}
/** Known sign of a literal or bounded parameter. A complex expression may
 * use both sides of an account, so show both ports conservatively. */
export function postingPorts(
  plan: EconomyPlan,
  line: EconomyPlan['rules'][number]['postings'][number]
) {
  if (line.recipient) return [port('in', line.resource), port('out', line.resource)]
  const n = Number(line.amount)
  if (Number.isFinite(n)) return n ? [port(n > 0 ? 'out' : 'in', line.resource)] : []
  const text = String(line.amount).trim()
  const param = plan.params.find((p) => p.key === text.replace(/^[-+]/, ''))
  if (param && (param.min ?? -1) >= 0)
    return [port(text.startsWith('-') ? 'in' : 'out', line.resource)]
  return [port('in', line.resource), port('out', line.resource)]
}
// Cache syntax only. A plan may add or remove variables between edits.
const validatedExpressions = new Map<string, ReturnType<typeof validateMxFormula>>()
function expressionInfo(src: string) {
  const found = validatedExpressions.get(src)
  if (found) return found
  const parsed = validateMxFormula(src, 'register', true)
  if (validatedExpressions.size >= 4000) validatedExpressions.clear()
  validatedExpressions.set(src, parsed)
  return parsed
}
/** Eligibility checks and formulas read inputs even when they never consume
 * them. Keep those dependencies visible separately from the actual journal. */
export function rulePorts(plan: EconomyPlan, rule: EconomyRule): Port[] {
  const ports = rule.postings.flatMap((line) => postingPorts(plan, line))
  for (const effect of rule.effects ?? []) ports.push(port('out', effect.state, 'attribute'))
  if (rule.on) ports.push(port('in', rule.on, 'event'))
  if (rule.emit) ports.push(port('out', rule.emit, 'event'))
  const reads = [
    rule.when,
    ...rule.postings.map((p) => p.amount),
    ...(rule.effects ?? []).map((s) => s.value)
  ]
  const sim = plan.simulation
  for (const d of sim?.drops ?? [])
    if (d.rule === rule.id) {
      if (d.pity) reads.push(d.pity.rate)
      for (const p of d.prizes) {
        reads.push(p.weight, ...Object.values(p.grants))
        for (const key of Object.keys(p.grants)) ports.push(port('out', key))
        if (p.emit) ports.push(port('out', p.emit, 'event'))
      }
    }
  for (const d of sim?.policies ?? [])
    for (const x of d.options)
      if (x.rule === rule.id) {
        reads.push(x.score, x.budgetCost)
        ports.push(port('in', d.id, 'policy'))
      }
  for (const link of sim?.processes ?? [])
    if (link.rule === rule.id) {
      reads.push(...Object.values(link.inputs ?? {}), ...Object.values(link.opponent?.inputs ?? {}))
      ports.push(port('in', link.process, 'attribute'))
      for (const key of Object.keys(link.record ?? {})) ports.push(port('out', key, 'attribute'))
      if (link.failure) ports.push(port('out', link.failure, 'event'))
    }
  for (const formula of reads) {
    if (typeof formula !== 'string') continue
    for (const key of expressionInfo(formula).referencedVars) {
      if (plan.states?.some((s) => s.id === key) || Object.hasOwn(sim?.outputs ?? {}, key))
        ports.push(port('in', key, 'attribute'))
      if (plan.resources.some((r) => r.id === key)) ports.push(port('in', key))
    }
  }
  return ports
}
export function modulePorts(plan: EconomyPlan, mod: EconomyModule): Port[] {
  const s = plan.simulation
  if (!s) return mod.ports
  const ports = [...mod.ports]
  if (s.mechanics?.module === mod.id) {
    for (const id of Object.values(s.mechanics.pools)) ports.push(port('in', id), port('out', id))
    for (const x of s.mechanics.observations ?? []) {
      ports.push(port('out', x.state, 'attribute'))
      if (x.emit) ports.push(port('out', x.emit, 'event'))
    }
  }
  for (const x of s.processes ?? [])
    if (x.check === mod.id) {
      ports.push(port('in', x.process, 'attribute'))
      for (const id of Object.keys(x.record ?? {})) ports.push(port('out', id, 'attribute'))
      if (x.failure) ports.push(port('out', x.failure, 'event'))
    }
  return ports
}
export function collectPorts(plan: EconomyPlan, id: string): Port[] {
  const children = subtree(plan, id)
  const ports = new Map<string, Port>()
  const add = (p: Port) => ports.set([p.kind, p.direction, p.key].join(':'), p)
  for (const m of plan.modules) if (children.has(m.id)) for (const p of modulePorts(plan, m)) add(p)
  for (const rule of plan.rules)
    if (children.has(rule.module)) for (const p of rulePorts(plan, rule)) add(p)
  return [...ports.values()]
}

export function parameters(plan: EconomyPlan, scenario?: Scenario) {
  return Object.fromEntries(plan.params.map((p) => [p.key, scenario?.params[p.key] ?? p.value]))
}

export function validatePlan(plan: EconomyPlan): string[] {
  try {
    return validateDocument(plan)
  } catch {
    return ['Malformed economy@1 document. Check lists, settings and references.']
  }
}

function validateDocument(plan: EconomyPlan): string[] {
  const errors: string[] = []
  const check = (ok: unknown, issue: string) => {
    if (!ok) errors.push(issue)
  }
  if (
    !plan ||
    plan.schema !== 'economy@1' ||
    !plan.settings ||
    (plan.states != null && !Array.isArray(plan.states)) ||
    (plan.overview != null && !Array.isArray(plan.overview)) ||
    ![
      plan.params,
      plan.rules,
      plan.modules,
      plan.resources,
      plan.scenarios,
      plan.milestones,
      plan.drivers
    ].every(Array.isArray)
  )
    return ['Invalid economy@1 document']
  const indexes = (keys: string[], name: string) => {
    const ids = new Set<string>()
    for (const key of keys) {
      check(validKey(key), `${name}: invalid id ${key}`)
      check(!ids.has(key), `${name}: duplicate ${key}`)
      ids.add(key)
    }
    return ids
  }
  if (
    plan.modules.length > 500 ||
    plan.resources.length > 2000 ||
    plan.rules.length > 5000 ||
    plan.scenarios.length > 100 ||
    plan.drivers.length > 100 ||
    plan.milestones.length > 5000 ||
    plan.params.length > 2000 ||
    (plan.states?.length ?? 0) > 2000
  )
    return ['Economy document too large']
  const label = (v: unknown) => typeof v === 'string' && v.trim().length > 0
  const source = (v: unknown) =>
    typeof v === 'string' && ['configured', 'observed', 'assumed'].includes(v)
  check(
    validKey(plan.id) && label(plan.title) && label(plan.revision),
    'Invalid plan id, title or revision'
  )
  if (plan.eventNames !== undefined) {
    const labels = plan.eventNames
    check(
      !!labels &&
        typeof labels === 'object' &&
        !Array.isArray(labels) &&
        Object.entries(labels).every(([id, value]) => validKey(id) && label(value)),
      'Invalid event names'
    )
  }
  const states = indexes(
    (plan.states ?? []).map((s) => s.id),
    'states'
  )
  for (const state of plan.states ?? []) {
    check(
      ['flag', 'attribute', 'counter', 'record'].includes(state.kind) &&
        scopes.includes(state.scope) &&
        label(state.name) &&
        Number.isFinite(state.initial) &&
        (state.kind !== 'flag' || [0, 1].includes(state.initial)),
      'Invalid state: ' + state.id
    )
  }
  const mIds = indexes(
    plan.modules.map((m) => m.id),
    'modules'
  )
  const catalog = indexes(
    plan.resources.map((r) => r.id),
    'resources'
  )
  const scales = new Map(plan.resources.map((r) => [r.id, 10 ** (r.precision ?? 0)]))
  const precise = (key: string, amount: number) =>
    scaledUnits(amount, scales.get(key) ?? 1) !== undefined
  const params = indexes(
    plan.params.map((p) => p.key),
    'parameters'
  )
  indexes(
    plan.rules.map((r) => r.id),
    'rules'
  )
  indexes(
    plan.scenarios.map((s) => s.id),
    'scenarios'
  )
  indexes(
    plan.milestones.map((s) => s.id),
    'milestones'
  )
  const { ticks, ticksPerDay, daysPerPeriod, players, runs, seed } = plan.settings
  check(!plan.settings.track || catalog.has(plan.settings.track), 'Unknown chart resource')
  check(
    !plan.settings.scenario ||
      plan.settings.scenario === 'baseline' ||
      plan.scenarios.some((s) => s.id === plan.settings.scenario),
    'Unknown active scenario'
  )
  for (const [field, n] of Object.entries({ ticks, ticksPerDay, daysPerPeriod, players, runs }))
    check(Number.isSafeInteger(n) && n > 0, field + ': expected a positive integer')
  check(Number.isSafeInteger(seed), 'Invalid seed')
  check(Number.isSafeInteger(ticksPerDay * daysPerPeriod), 'Invalid period size')
  check(
    players <= 5000 && ticks <= 100000 && runs <= 10000 && players * ticks * runs <= 2000000,
    'Batch too large. Reduce players, ticks or runs.'
  )
  check(plan.modules.filter((m) => !m.parent).length === 1, 'Exactly one root module is required')
  const indexed = new Set<string>()
  for (const m of plan.modules) {
    check(
      (m.references == null || Array.isArray(m.references)) &&
        (m.nodes == null || (Array.isArray(m.nodes) && m.nodes.every(label))),
      'Invalid module references: ' + m.id
    )
    for (const ref of m.references ?? []) {
      check(
        label(ref.id) &&
          label(ref.name) &&
          label(ref.source) &&
          ['rule', 'group', 'reference'].includes(ref.coverage) &&
          !indexed.has(ref.id),
        'Invalid or duplicate reference: ' + ref.id
      )
      indexed.add(ref.id)
    }
    check(
      (m.enabled == null || typeof m.enabled === 'boolean') &&
        [m.x, m.y].every((v) => v == null || Number.isFinite(v)) &&
        Array.isArray(m.ports),
      'Invalid module: ' + m.id
    )
    check(!m.parent || mIds.has(m.parent), 'Unknown parent for ' + m.id)
    check(typeof m.name === 'string' && !!m.name.trim(), 'Missing name: ' + m.id)
    try {
      modulePath(plan, m.id)
    } catch {
      errors.push('Module parent cycle: ' + m.id)
      break
    }
    for (const p of m.ports) {
      check(
        ['resource', 'event', 'metric', 'attribute', 'policy', 'config'].includes(p.kind) &&
          ['in', 'out'].includes(p.direction) &&
          validKey(p.key),
        'Invalid port: ' + m.id
      )
      if (p.kind === 'resource') check(catalog.has(p.key), 'Unbound port: ' + p.key)
    }
  }
  const seenLinks = new Set<string>()
  for (const link of plan.overview ?? []) {
    const a = plan.modules.find((m) => m.id === link.from),
      b = plan.modules.find((m) => m.id === link.to)
    const pair = link.from + ':' + link.to
    check(
      a &&
        b &&
        a !== b &&
        a.parent === b.parent &&
        label(link.label) &&
        !seenLinks.has(pair) &&
        ['resource', 'event', 'metric', 'attribute', 'policy', 'config'].includes(link.kind) &&
        Array.isArray(link.keys) &&
        !!link.keys.length,
      'Invalid overview link: ' + pair
    )
    seenLinks.add(pair)
    for (const k of link.keys)
      check(validKey(k) && (link.kind !== 'resource' || catalog.has(k)), 'Unknown link key: ' + k)
  }
  const allowed = new Set(['tick', 'day', 'period', 'owner', 'run', 'wave', 'battle', 'players'])
  for (const id of [...catalog, ...params, ...states]) {
    check(
      !allowed.has(id) && !['pi', 'e', 'true', 'false'].includes(id.toLowerCase()),
      'Name conflict: ' + id
    )
    allowed.add(id)
  }
  for (const r of plan.resources) {
    check(
      source(r.evidence) &&
        (r.externalId == null || label(r.externalId)) &&
        (r.source == null || label(r.source)) &&
        (!r.overflow || ['reject', 'clip'].includes(r.overflow)),
      'Invalid source or overflow: ' + r.id
    )
    const precision = r.precision ?? 0
    const exact = (n: number) => n >= 0 && precise(r.id, n)
    check(
      typeof r.name === 'string' &&
        !!r.name.trim() &&
        typeof r.unit === 'string' &&
        !!r.unit.trim() &&
        scopes.includes(r.scope) &&
        ['currency', 'item', 'energy', 'quota', 'material'].includes(r.kind),
      'Invalid resource: ' + r.id
    )
    check(
      Number.isInteger(precision) && precision >= 0 && precision <= 6 && exact(r.initial),
      'Invalid initial quantity or precision: ' + r.id
    )
    check(
      r.capacity == null || (exact(r.capacity) && r.capacity >= r.initial),
      'Invalid capacity: ' + r.id
    )
    check(
      !r.price || (label(r.price.basis) && Number.isFinite(r.price.value) && r.price.value >= 0),
      'Invalid valuation: ' + r.id
    )
  }
  for (const p of plan.params) {
    check(
      label(p.name) &&
        source(p.evidence) &&
        [p.min, p.max, p.step].every((n) => n == null || Number.isFinite(n)) &&
        (p.step == null || p.step > 0),
      'Invalid parameter: ' + p.key
    )
    const valid = (v: number) =>
      Number.isFinite(v) && v >= (p.min ?? -Infinity) && v <= (p.max ?? Infinity)
    check(valid(p.value), 'Parameter out of bounds: ' + p.key)
    for (const s of plan.scenarios)
      if (Object.hasOwn(s.params, p.key))
        check(valid(s.params[p.key]!), s.id + ': invalid ' + p.key)
  }
  for (const s of plan.scenarios) {
    check(
      label(s.name) &&
        s.id !== 'baseline' &&
        typeof s.params === 'object' &&
        !Array.isArray(s.params),
      'Invalid scenario: ' + s.id
    )
    if (s.cohorts) {
      check(
        !s.replay &&
          s.budget == null &&
          !Object.keys(s.params).length &&
          s.cohorts.length > 0 &&
          s.cohorts.every(
            (c) =>
              Number.isSafeInteger(c.players) &&
              c.players > 0 &&
              (c.scenario === 'baseline' ||
                plan.scenarios.some((x) => x.id === c.scenario && !x.cohorts))
          ) &&
          s.cohorts.reduce((n, g) => n + g.players, 0) === players,
        'Invalid player cohorts: ' + s.id
      )
    }
    check(
      s.budget == null || (Number.isFinite(s.budget) && s.budget >= 0),
      'Invalid budget: ' + s.id
    )
    for (const id of Object.keys(s.params)) check(params.has(id), 'Unknown parameter: ' + id)
    if (s.replay != null)
      check(
        Array.isArray(s.replay) &&
          s.replay.length <= 200 &&
          s.replay.every((w) => Number.isInteger(w) && w >= 0 && w <= 1000),
        'Invalid replay: ' + s.id
      )
  }

  try {
    if (plan.catalog !== undefined) assertReference(plan.catalog)
    validateProfile(plan, allowed)
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error))
  }
  const validateFormula = (value: number | string, id: string) => {
    if (typeof value === 'number') {
      check(Number.isFinite(value), id + ': invalid number')
      return
    }
    if (typeof value !== 'string' || !value.trim() || value.length > 512) {
      errors.push(id + ': invalid expression')
      return
    }
    const parsed = expressionInfo(value)
    check(parsed.valid, id + ': ' + (parsed.error ?? 'invalid formula'))
    for (const v of parsed.referencedVars)
      check(
        allowed.has(v) || ['pi', 'true', 'false', 'e'].includes(v.toLowerCase()),
        id + ': unknown variable ' + v
      )
  }
  for (const r of plan.rules) {
    check(
      (!r.evidence || source(r.evidence)) && (!r.source || label(r.source)),
      'Invalid source: ' + r.id
    )
    check(
      label(r.name) &&
        Array.isArray(r.postings) &&
        r.postings.length <= 1000 &&
        !(r.every && r.on) &&
        (r.effects == null || Array.isArray(r.effects)) &&
        (r.when == null || typeof r.when === 'string'),
      'Invalid rule: ' + r.id
    )
    for (const effect of r.effects ?? []) {
      check(
        states.has(effect.state) && ['set', 'add', 'max'].includes(effect.op),
        'Invalid state update: ' + r.id
      )
      validateFormula(effect.value, r.id)
    }
    check(mIds.has(r.module), 'Unbound rule: ' + r.id)
    check(
      Number.isSafeInteger(r.at) &&
        r.at >= 0 &&
        [r.every, r.delay].every((n) => n == null || (Number.isSafeInteger(n) && n > 0)) &&
        (r.until == null || (Number.isSafeInteger(r.until) && r.until >= r.at)),
      'Invalid timing: ' + r.id
    )
    check(
      r.chance == null || (Number.isFinite(r.chance) && r.chance >= 0 && r.chance <= 1),
      'Invalid chance: ' + r.id
    )
    check(
      (!r.on || validKey(r.on)) &&
        (!r.emit || validKey(r.emit)) &&
        (!r.oneOff || scopes.includes(r.oneOff)),
      'Invalid event: ' + r.id
    )
    if (r.when) validateFormula(r.when, r.id)
    for (const item of r.postings) {
      check(catalog.has(item.resource), 'Unbound posting: ' + item.resource)
      validateFormula(item.amount, r.id)
      if (typeof item.amount === 'number')
        check(
          precise(item.resource, item.amount),
          r.id + ': invalid quantity precision for ' + item.resource
        )
      if (item.recipient)
        check(
          !r.delay &&
            players > 1 &&
            ['next', 'previous'].includes(item.recipient) &&
            plan.resources.find((a) => a.id === item.resource)?.scope !== 'world',
          'Invalid transfer: ' + r.id
        )
    }
  }
  for (const m of plan.milestones) {
    check(
      !m.track || ['pass', 'premium', 'achievement', 'rank'].includes(m.track),
      'Unknown reward track: ' + m.id
    )
    check(Number.isSafeInteger(m.threshold) && m.threshold >= 0, 'Invalid threshold: ' + m.id)
    check(
      m.grants && typeof m.grants === 'object' && !Array.isArray(m.grants),
      'Invalid grant list: ' + m.id
    )
    for (const [id, n] of Object.entries(m.grants))
      check(
        catalog.has(id) && Number.isFinite(n) && n >= 0 && precise(id, n),
        'Invalid grant: ' + id
      )
  }
  const installed = new Set<string>()
  for (const d of plan.drivers) {
    if (!Object.hasOwn(driverParts, d.kind)) {
      errors.push('Unknown simulator: ' + d.kind)
      continue
    }
    check(mIds.has(d.module), 'Missing module: ' + d.module)
    check(!installed.has(d.kind), 'Duplicate simulator: ' + d.kind)
    installed.add(d.kind)
    if (d.kind === 'market') check(players >= 2, 'Market requires at least two participants')
    for (const id of requiredFields[d.kind].resources) {
      const r = plan.resources.find((r) => r.id === id)
      check(
        r && (id === 'stock' ? r.scope === 'world' : r.scope !== 'world'),
        'Missing or invalid account: ' + id
      )
    }
    for (const id of requiredFields[d.kind].params)
      check(params.has(id), 'Missing driver parameter: ' + id)
    const limits: Record<string, [number, number]> =
      d.kind === 'defense'
        ? {
            candidates: [1, 100],
            boardSize: [1, 200],
            peachEvery: [1, 10000],
            target: [1, 10000],
            maxTries: [1, 10000],
            refreshes: [0, 100],
            packCost: [0, 1000000],
            reserve: [0, 1000000],
            victoryFruit: [0, 1000000],
            refreshCost: [1, 1000000]
          }
        : d.kind === 'market'
          ? { volume: [1, 100000], taxPct: [0, 100], unitPrice: [0, 1000000] }
          : d.kind === 'draft'
            ? { cost: [0, 1000000], eliminateEvery: [1, 1000000] }
            : {}
    for (const [key, [min, max]] of Object.entries(limits)) {
      const v = plan.params.find((p) => p.key === key)?.value
      for (const n of [v, ...plan.scenarios.map((s) => s.params[key] ?? v)])
        check(
          n != null &&
            (Number.isInteger(n) || ['unitPrice', 'taxPct', 'packCost'].includes(key)) &&
            n >= min &&
            n <= max,
          'Invalid driver value: ' + key
        )
    }
    for (const part of driverParts[d.kind])
      check(
        subtree(plan, d.module).has(d.module + '_' + part),
        'Missing module: ' + d.module + '_' + part
      )
    if (d.kind === 'mx') {
      check(
        d.pools &&
          typeof d.pools === 'object' &&
          !Array.isArray(d.pools) &&
          new Set(Object.values(d.pools)).size === Object.keys(d.pools).length,
        'Native pools require unique accounts'
      )
      for (const r of Object.values(d.pools)) check(catalog.has(r), 'Invalid native pool: ' + r)
    }
  }
  return errors
}

export function assertPlan(plan: EconomyPlan): void {
  const errors = validatePlan(plan)
  if (errors.length) throw new Error(errors.slice(0, 6).join(' · '))
}
