import { BuildKernel, assertBuild, selectLoadout, validateBindings } from '../build/kernel'
import type { ResolvedBuild } from '../build/types'
import { getMxSimulationDoc, mxIdentifier } from '../machinationsV2'
import type { EconomyPlan, Formula } from '../economy/model'
import { assertNumerical, ensure, entries, expression, isKey, list } from './numeric'
import { needsNumbers, type SimulationInputs, type SimulationProfile } from './types'

const whole = (n: number, min = 0) => Number.isSafeInteger(n) && n >= min
const unit = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1
const allow = (flag: unknown, id: string) => ensure(flag, 'Invalid simulation binding: ' + id)
const add = (keys: Set<string>, id: string) => {
  ensure(isKey(id) && !keys.has(id), 'Duplicate or invalid simulation identifier: ' + id)
  keys.add(id)
}
export function validateProfile(plan: EconomyPlan, allowed: Set<string>) {
  const s = plan.simulation
  if (s === undefined) return
  ensure(s && s.schema === 'simulation@1', 'Expected simulation@1')
  const modules = new Set(plan.modules.map((m) => m.id))
  const states = new Set(plan.states?.map((v) => v.id))
  const resources = new Set(plan.resources.map((v) => v.id))
  const rules = new Map(plan.rules.map((r) => [r.id, r]))
  const inputNames = new Set(allowed)
  const f = (formula: Formula, id: string) => expression(formula, allowed, id)
  for (const [key, formula] of entries(s.inputs, 'inputs', 512))
    expression(formula, inputNames, key)
  for (const [out, key] of entries(s.outputs, 'outputs', 512)) {
    add(allowed, out)
    allow(isKey(key), out)
  }
  for (const key of list(s.track ?? [], 256, 'track')) allow(allowed.has(key), key)
  ensure(new Set(s.track).size === (s.track?.length ?? 0), 'Duplicate tracking key')
  const actions = new Set<string>()
  function action(id: string) {
    const r = rules.get(id)
    ensure(
      r && !r.delay && !r.postings.some((p) => p.recipient),
      'Link an immediate, non-transfer rule: ' + id
    )
    add(actions, id)
  }
  const checks = new Set<string>()
  for (const a of list(s.processes ?? [], 500, 'processes')) {
    allow(isKey(a.process) && !!a.rule !== !!a.check, String(a.process))
    if (a.rule) action(a.rule)
    if (a.check) {
      add(checks, a.check)
      allow(modules.has(a.check), a.check)
    }
    if (a.failure) allow(isKey(a.failure), a.failure)
    const keyset = new Set<string>()
    for (const [k, v] of entries(a.inputs, 'process inputs')) {
      add(keyset, k)
      f(v, a.process)
    }
    for (const [k, key] of entries(a.payload, 'process payload')) {
      add(keyset, k)
      allow(!!a.check && isKey(key), key)
    }
    if (a.opponent) {
      allow(
        plan.settings.players >= 2 && ['next', 'previous'].includes(a.opponent.owner),
        a.process
      )
      for (const [k, v] of entries(a.opponent.inputs, 'opponent')) {
        add(keyset, k)
        f(v, a.process)
      }
    }
    for (const [key, local] of entries(a.record, 'process state'))
      allow(states.has(key) && isKey(local), key)
  }
  for (const d of list(s.drops ?? [], 500, 'drops')) {
    action(d.rule)
    allow(d.reset === undefined || ['player', 'day', 'period'].includes(d.reset), d.rule)
    ensure(list(d.prizes, 1000, 'prizes').length, 'Missing prizes: ' + d.rule)
    const ids = new Set<string>()
    for (const row of d.prizes) {
      add(ids, row.id)
      f(row.weight, row.id)
      if (row.emit) allow(isKey(row.emit), row.id)
      if (row.featured) allow(row.rare, row.id)
      ensure(row.grants, 'Missing grants: ' + row.id)
      for (const [id, amount] of entries(row.grants, row.id)) {
        allow(resources.has(id), id)
        f(amount, row.id)
        if (typeof amount === 'number') allow(amount >= 0, row.id)
      }
    }
    if (d.pity) {
      const { hard, rate, soft, increment, guaranteedFeatured } = d.pity
      f(rate, d.rule)
      if (typeof rate === 'number') allow(unit(rate), d.rule)
      allow(
        whole(hard, 1) &&
          (soft === undefined || (whole(soft, 1) && soft <= hard)) &&
          unit(increment ?? 0),
        d.rule
      )
      allow(d.prizes.some((x) => x.rare) && d.prizes.some((x) => !x.rare), d.rule)
      if (guaranteedFeatured)
        allow(
          d.prizes.some((x) => x.featured),
          d.rule
        )
    }
  }
  const decisions = new Set<string>(),
    choices = new Set<string>()
  for (const p of list(s.policies ?? [], 200, 'policies')) {
    add(decisions, p.id)
    allow(
      ['first', 'best', 'weighted'].includes(p.mode) && list(p.options, 100, 'options').length,
      p.id
    )
    for (const item of p.options) {
      const rule = rules.get(item.rule)
      ensure(
        rule && !rule.on && !rule.delay,
        'Policy requires a scheduled, immediate rule: ' + item.rule
      )
      add(choices, item.rule)
      f(item.score, p.id)
      if (item.budgetCost != null) f(item.budgetCost, p.id)
      allow(whole(item.cooldown ?? 0) && whole(item.dailyLimit ?? 1, 1), p.id)
    }
  }
  if (s.mechanics) {
    const m = s.mechanics
    ensure(
      !plan.drivers.some((d) => d.kind === 'mx'),
      'Use either live mechanics or a snapshot driver, never both'
    )
    allow(modules.has(m.module) && whole(m.at ?? 0) && whole(m.every ?? 1, 1), m.module)
    const mapped = new Set<string>()
    ensure(m.pools, 'Missing pool mapping')
    for (const [key, id] of Object.entries(m.pools)) {
      const r = plan.resources.find((x) => x.id === id)
      allow(r && key && (r.scope !== 'world' || plan.settings.players === 1), key)
      add(mapped, id)
    }
    for (const [k, v] of entries(m.params, 'live params')) f(v, k)
    const observed = new Set<string>()
    for (const x of list(m.observations ?? [], 500, 'observations')) {
      allow(
        ['flow', 'value', 'fired'].includes(x.kind) &&
          states.has(x.state) &&
          x.id &&
          (!x.emit || isKey(x.emit)),
        x.id
      )
      add(observed, x.state)
    }
    for (const x of list(m.interactions ?? [], 500, 'interactions')) {
      allow(x.node, m.module)
      f(x.when, x.node)
    }
  }
  if (s.build != null) {
    ensure(
      s.build && typeof s.build === 'object' && !Array.isArray(s.build),
      'Invalid build bindings'
    )
    for (const id of list(s.build.players ?? [], 1024, 'build.players')) allow(isKey(id), id)
    if (s.build.opponent != null) allow(isKey(s.build.opponent), 'build.opponent')
  }
  if (s.snapshot?.build) assertBuild(s.snapshot.build)
  if (s.snapshot?.numerical) assertNumerical(s.snapshot.numerical)
  if (s.snapshot?.native)
    ensure(
      s.snapshot.native.schema === 'mx@2' && !s.snapshot.native.economy,
      'Only independent mx@2 snapshots are supported'
    )
}

export function resolveSources(profile: SimulationProfile, inputs: SimulationInputs) {
  const build = inputs.build ?? profile.snapshot?.build
  if (profile.build) ensure(build, 'Connect a build@1 document or pin its snapshot.')
  const loadouts = new Map<string, ResolvedBuild>()
  const numerical = inputs.numerical ?? profile.snapshot?.numerical
  const native = inputs.native ?? profile.snapshot?.native
  const source = (need: boolean, live: unknown) =>
    need ? (live ? ('linked' as const) : ('snapshot' as const)) : ('off' as const)
  const sources = {
    numerical: source(needsNumbers(profile), inputs.numerical),
    ...(build ? { build: inputs.build ? ('linked' as const) : ('snapshot' as const) } : {}),
    mechanics: source(!!profile.mechanics, inputs.native)
  }
  if (needsNumbers(profile)) {
    ensure(numerical, 'Connect a numerical@1 document or pin its snapshot.')
    assertNumerical(numerical)
    const inputKeys = new Set(numerical.inputs.map((v) => v.id))
    const outputs = new Set([...inputKeys, ...numerical.formulas.map((v) => v.id)])
    const checkInputs = (map?: Record<string, unknown>) => {
      for (const k of Object.keys(map ?? {}))
        ensure(inputKeys.has(k), 'Unknown numerical input: ' + k)
    }
    checkInputs(profile.inputs)
    for (const id of Object.values(profile.outputs ?? {}))
      ensure(outputs.has(id), 'Unknown numerical output: ' + id)
    for (const process of profile.processes ?? []) {
      checkInputs(process.inputs)
      checkInputs(process.payload)
      checkInputs(process.opponent?.inputs)
      const p = numerical.processes.find((x) => x.id === process.process)
      ensure(p, 'Unknown process: ' + process.process)
      for (const local of Object.values(process.record ?? {}))
        ensure(
          p.locals.some((x) => x.id === local),
          'Unknown process result: ' + local
        )
    }
  }
  if (build) {
    ensure(
      numerical && needsNumbers(profile),
      'Configure numerical inputs, outputs or processes before linking a build.'
    )
    const engine = new BuildKernel(build)
    validateBindings(build, numerical)
    const assigned = profile.build?.players
    const ids = new Set(assigned?.length ? assigned : [build.active])
    if (profile.build?.opponent) ids.add(profile.build.opponent)
    for (const id of ids) {
      const result = engine.resolve(selectLoadout(build, id), false)
      ensure(!result.issues.length, 'Invalid loadout: ' + id + ' ' + result.issues[0]?.code)
      loadouts.set(id, result)
    }
    const keys = [...Object.keys(build.bindings.self), ...Object.keys(build.bindings.other)]
    ensure(
      Object.keys(build.bindings.self).length,
      'Bind at least one build attribute to a numerical input.'
    )
    for (const key of keys) {
      const collision = [
        profile.inputs,
        ...(profile.processes ?? []).flatMap((p) => [p.inputs, p.payload, p.opponent?.inputs])
      ].some((v) => v && Object.hasOwn(v, key))
      ensure(!collision, 'Numerical input already bound by the economic model: ' + key)
    }
  }
  if (profile.mechanics) {
    ensure(native?.schema === 'mx@2', 'Connect an mx@2 mechanism or pin its snapshot.')
    const graph = getMxSimulationDoc(native)
    const m = profile.mechanics
    const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
    for (const key of Object.keys(m.pools))
      ensure(nodes.get(key)?.kind === 'pool', 'Unknown mechanics pool: ' + key)
    for (const obs of m.observations ?? []) {
      ensure(
        obs.kind === 'flow' ? graph.edges.some((e) => e.id === obs.id) : nodes.has(obs.id),
        'Unknown mechanics signal: ' + obs.id
      )
    }
    for (const item of m.interactions ?? [])
      ensure(nodes.has(item.node), 'Unknown interaction: ' + item.node)
    for (const key of Object.keys(m.params ?? {}))
      ensure(
        graph.params.some((p) => mxIdentifier(p.name) === key && p.updateMode !== 'each_step'),
        'A live parameter must be a declared, non-resampling parameter: ' + key
      )
  }
  return { numerical, native, sources, build, loadouts }
}
