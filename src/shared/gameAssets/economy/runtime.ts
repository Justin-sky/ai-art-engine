import { createMxRng, evaluateMxExpression } from '../machinationsV2'
import { Ledger, scopeKey, startTime, transfer, type Intent } from './ledger'
import { enabledModules, parameters } from './plan'
import {
  frame,
  recordReads,
  draw,
  type ExecutionFrame,
  type SettlementProbe
} from '../simulation/probe'
import { SimulationSession } from '../simulation/session'
import type { SimulationInputs } from '../simulation/types'
import type {
  EconomyPlan,
  EconomyResult,
  EconomyRule,
  Entity,
  Formula,
  Owner,
  Scenario,
  Scope,
  Time
} from './model'

export interface Actor {
  id: number
  policy: Scenario
  params: Record<string, number>
  variables: Record<string, number>
  time: Time
  progress: Record<string, number>
  rights: Set<string>
  entities: Entity[]
  /** A module can update its own ephemeral state, but never any wallet directly. */
  state: Map<string, unknown>
}
interface Task {
  module: string
  perform: () => void
}
export const timeFields = ['tick', 'day', 'period', 'run', 'wave', 'battle'] as const

/** Integer logical clock. Tasks scheduled at the same instant execute in insertion
 * order. A zero-delay event chain is bounded, including cycles in imported plans. */
export class EconomyRuntime {
  readonly joint?: SimulationSession
  stateVersion = 0
  readonly ledger: Ledger
  readonly actors: Actor[]
  readonly params: Record<string, number>
  readonly worldState: Record<string, number> = Object.create(null)
  readonly active: Set<string>
  readonly metrics: Record<string, number> = Object.create(null)
  readonly standings: EconomyResult['standings'] = []
  readonly pending = new Map<number, Task[]>()
  readonly routes = new Map<string, EconomyRule[]>()
  readonly modules: Map<string, EconomyPlan['modules'][number]>
  private streams = new Map<string, () => number>()
  private formulaScopes = new WeakMap<Actor, Record<string, number>>()
  private definitions = new Map<string, NonNullable<EconomyPlan['states']>[number]>()
  private phases: { start: ((actor: Actor) => void)[]; end: (() => void)[] } = {
    start: [],
    end: []
  }
  tick = 0
  private executions = 0
  private scheduled = 0
  constructor(
    readonly plan: EconomyPlan,
    readonly scenario: Scenario,
    readonly seed: number,
    limit: number,
    sources: SimulationInputs = {},
    readonly probe?: SettlementProbe
  ) {
    this.ledger = new Ledger(plan, limit, probe)
    const variants = new Map(plan.scenarios.map((s) => [s.id, s]))
    const policies = scenario.cohorts?.flatMap((group) => {
      const policy = variants.get(group.scenario) ?? {
        id: 'baseline',
        name: 'Baseline',
        params: {}
      }
      return Array<Scenario>(group.players).fill(policy)
    })
    this.actors = Array.from({ length: plan.settings.players }, (_, index) => {
      const policy = policies?.[index] ?? scenario
      return {
        id: index + 1,
        policy,
        params: parameters(plan, policy),
        variables: Object.create(null),
        time: startTime(),
        progress: Object.create(null),
        rights: new Set<string>(),
        entities: [],
        state: new Map()
      }
    })
    for (const def of plan.states ?? []) {
      this.definitions.set(def.id, def)
      if (def.scope === 'world') this.worldState[def.id] = def.initial
      else for (const actor of this.actors) actor.variables[def.id] = def.initial
    }
    this.modules = new Map(plan.modules.map((m) => [m.id, m]))
    this.params = parameters(plan, scenario)
    this.active = enabledModules(plan)
    if (plan.simulation) this.joint = new SimulationSession(this, plan.simulation, sources, limit)
    for (const r of plan.rules)
      if (r.on) {
        const group = this.routes.get(r.on) ?? []
        group.push(r)
        this.routes.set(r.on, group)
      }
  }

  /** Independent streams avoid changing every shop draw when another actor buys a pack. */
  random(owner: Owner, channel: string): number {
    const id = owner + ':' + channel
    let rng = this.streams.get(id)
    if (!rng) {
      let hash = this.seed | 0
      for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619)
      rng = createMxRng(hash >>> 0)
      this.streams.set(id, rng)
    }
    return rng()
  }
  inc(id: string, amount = 1) {
    this.metrics[id] = (this.metrics[id] ?? 0) + amount
  }
  ctx(actor: Actor, module: string, action: string, key?: string) {
    return { time: { ...actor.time }, owner: actor.id, module, action, key }
  }
  schedule(tick: number, module: string, perform: () => void) {
    if (!this.active.has(module)) return
    if (!Number.isSafeInteger(tick) || tick < this.tick) throw new Error('Invalid simulation time')
    if (tick >= this.plan.settings.ticks) {
      this.inc('pending')
      return
    }
    const queue = this.pending.get(tick) ?? []
    if (++this.scheduled > 5000000 || queue.length >= 100000)
      throw new Error('Too many events. Check for a signal cycle.')
    queue.push({ module, perform })
    this.pending.set(tick, queue)
  }
  eachPeriod(start: (actor: Actor) => void, end: () => void) {
    this.phases.start.push(start)
    this.phases.end.push(end)
  }
  emit(actor: Actor, name: string, parent?: string) {
    for (const rule of this.routes.get(name) ?? []) {
      if (this.tick < rule.at || (rule.until != null && this.tick > rule.until)) continue
      this.schedule(this.tick, rule.module, () => this.apply(actor, rule, parent))
    }
  }
  /** Reuse the variable namespace, never its values. Reading two inputs should
   * not copy every wallet and every counter on every tick. All expressions of a
   * rule are still evaluated synchronously before the first debit. */
  variables(actor: Actor) {
    const existing = this.formulaScopes.get(actor)
    if (existing) return existing
    const vars: Record<string, number> = Object.assign(Object.create(null), actor.params, {
      owner: actor.id,
      players: this.actors.length
    })
    for (const r of this.plan.resources)
      Object.defineProperty(vars, r.id, { get: () => this.ledger.balance(actor.id, r.id) })
    for (const key of timeFields) Object.defineProperty(vars, key, { get: () => actor.time[key] })
    for (const s of this.definitions.values()) {
      const source = s.scope === 'world' ? this.worldState : actor.variables
      Object.defineProperty(vars, s.id, { get: () => source[s.id] })
    }
    for (const key of Object.keys(this.plan.simulation?.outputs ?? {}))
      Object.defineProperty(vars, key, { get: () => this.joint!.outputs(actor)[key] })
    this.formulaScopes.set(actor, vars)
    return vars
  }
  setState(
    actor: Actor,
    key: string,
    value: number,
    op: 'set' | 'add' | 'max' = 'set',
    audit?: ExecutionFrame
  ) {
    const def = this.definitions.get(key)!
    const obj = def.scope === 'world' ? this.worldState : actor.variables
    const prev = obj[def.id]!
    const result = op === 'add' ? prev + value : op === 'max' ? Math.max(prev, value) : value
    if (!Number.isFinite(result)) throw new Error('State overflow: ' + def.id)
    obj[def.id] = def.kind === 'flag' ? Number(Boolean(result)) : result
    audit?.states.push({ key, before: prev, after: obj[def.id]! })
    this.stateVersion++
  }
  ruleContext(actor: Actor, rule: EconomyRule) {
    return {
      ...this.ctx(
        actor,
        rule.module,
        rule.id,
        rule.oneOff ? rule.id + '/' + scopeKey(rule.oneOff, actor.time) : undefined
      ),
      sharedKey: rule.oneOff === 'world'
    }
  }
  due(rule: EconomyRule) {
    return (
      this.active.has(rule.module) &&
      this.tick >= rule.at &&
      (rule.until == null || this.tick <= rule.until) &&
      (this.tick === rule.at || (!!rule.every && (this.tick - rule.at) % rule.every === 0))
    )
  }
  apply(actor: Actor, rule: EconomyRule, parent?: string): boolean {
    if (!this.active.has(rule.module)) return false
    const audit =
      this.probe &&
      ((rule.delay && !this.probe.result) ||
        this.probe.capture(this.ledger.counts.transactions + 1))
        ? frame(rule.id, this.tick, actor.id, parent)
        : undefined
    const ctx = { ...this.ruleContext(actor, rule), frame: audit, parentTransaction: parent }
    if (this.ledger.received(ctx)) {
      this.ledger.trace(ctx, 'duplicate', ctx.key)
      return false
    }
    const rng = () => draw(audit, rule.id, this.random(actor.id, rule.id))
    let vars: Record<string, number> | undefined
    const value = (formula: Formula, kind: 'when' | 'amount' | 'effect', key: string) => {
      if (typeof formula !== 'number') vars ??= recordReads(this.variables(actor), audit)
      const n =
        typeof formula === 'number'
          ? formula
          : evaluateMxExpression(formula, { vars: vars!, rng }, NaN)
      audit?.expressions.push({ formula, kind, key, value: n })
      if (!Number.isFinite(n)) throw new Error('Invalid rule value: ' + rule.id)
      return n
    }
    const permitted = !rule.when || !!value(rule.when, 'when', rule.id)
    const roll = permitted && rule.chance != null ? rng() : undefined
    if (roll !== undefined)
      audit?.expressions.push({ kind: 'chance', key: rule.id, formula: rule.chance!, value: roll })
    if (!permitted || (roll !== undefined && roll >= rule.chance!)) {
      this.ledger.trace(ctx, 'ignored')
      return false
    }
    const now: Intent[] = []
    const later: Intent[] = []
    for (const p of rule.postings) {
      const delta = value(p.amount, 'amount', p.resource)
      if (p.recipient) {
        const n = this.actors.length
        const recipient = ((actor.id - 1 + (p.recipient === 'next' ? 1 : n - 1)) % n) + 1
        now.push(...transfer(p.resource, delta, actor.id, recipient))
      } else {
        const group = delta > 0 && rule.delay ? later : now
        group.push({ owner: actor.id, resource: p.resource, delta })
      }
    }
    if (this.joint?.linked(rule.id) && !this.ledger.canPay(now)) {
      this.ledger.trace(ctx, 'blocked', 'insufficient')
      return false
    }
    const result = this.joint?.prepare(actor, rule, audit)
    const success = result?.success ?? true
    const effects = (success ? (rule.effects ?? []) : []).map((effect) => ({
      ...effect,
      amount: value(effect.value, 'effect', effect.state)
    }))
    if (audit) this.joint?.explainValues(actor, audit)
    const items = success ? now : now.filter((p) => p.delta < 0)
    if (result?.grants) items.push(...result.grants)
    if (
      this.ledger.commit(
        success ? ctx : { ...ctx, key: undefined, action: rule.id + '.failure' },
        items
      ) !== 'accepted'
    )
      return false
    const posted = String(this.ledger.counts.transactions)
    result?.committed(posted)
    if (!success) return true
    const deliver = () => {
      const scopes = later.map((l) => this.ledger.definition(l.resource).scope)
      for (const effect of effects) scopes.push(this.definitions.get(effect.state)!.scope)
      const stale = scopes.some((scope) => {
        return scopeKey(scope, ctx.time) !== scopeKey(scope, actor.time)
      })
      if (stale) {
        this.inc('expiredDeliveries')
        return
      }
      if (
        later.length &&
        this.ledger.commit(
          {
            ...this.ctx(actor, rule.module, rule.id + '.deliver'),
            frame: audit ? { ...audit, parent: posted } : undefined,
            parentTransaction: posted
          },
          later
        ) !== 'accepted'
      ) {
        this.inc('failedDeliveries')
        return
      }
      for (const effect of effects)
        this.setState(actor, effect.state, effect.amount, effect.op, audit)
      if (rule.emit)
        this.emit(actor, rule.emit, later.length ? String(this.ledger.counts.transactions) : posted)
    }
    if (rule.delay) this.schedule(this.tick + rule.delay, rule.module, deliver)
    else deliver()
    return true
  }

  reset(actor: Actor, module: string, scope: Scope, previous: Time, open = true) {
    this.stateVersion++
    this.ledger.reset(this.ctx(actor, module, 'reset'), scope, previous, open)
    for (const def of this.plan.states ?? [])
      if (def.scope === scope) actor.variables[def.id] = def.initial
  }
  private advance(actor: Actor, day: number, period: number) {
    const old = { ...actor.time }
    const changed = period !== old.period
    actor.time.tick = this.tick
    actor.time.day = day
    actor.time.period = period
    const root = this.plan.modules.find((m) => !m.parent)!.id
    if (changed) {
      actor.time.run = actor.time.wave = actor.time.battle = 0
      actor.entities = []
      actor.state.clear()
      actor.rights.clear()
      actor.progress = Object.create(null)
      for (const scope of ['battle', 'run', 'period'] as const)
        this.reset(actor, root, scope, old, scope === 'period')
    }
    if (old.day !== day) this.reset(actor, root, 'day', old)
    if (this.tick === 0 || changed) for (const begin of this.phases.start) begin(actor)
  }
  private drain() {
    const queue = this.pending.get(this.tick) ?? []
    for (let index = 0; index < queue.length; index++) {
      if (index >= 100000 || ++this.executions > 5000000)
        throw new Error('Too many events. Check for a signal cycle.')
      queue[index]!.perform()
    }
    this.pending.delete(this.tick)
  }
  run(observe?: (step: number, ledger: Ledger) => void): EconomyResult {
    const { ticks, ticksPerDay, daysPerPeriod } = this.plan.settings
    const periodTicks = ticksPerDay * daysPerPeriod
    const periodic = this.plan.rules.filter((r) => !r.on && this.active.has(r.module))
    observe?.(0, this.ledger)
    for (this.tick = 0; this.tick < ticks; this.tick++) {
      const day = 1 + Math.floor(this.tick / ticksPerDay)
      const period = 1 + Math.floor(this.tick / periodTicks)
      for (const actor of this.actors) this.advance(actor, day, period)
      this.joint?.beforeTick()
      for (const rule of periodic) {
        if (!this.due(rule)) continue
        if (this.joint?.scheduleDecision(rule)) continue
        for (const a of this.actors)
          this.schedule(this.tick, rule.module, () => this.apply(a, rule))
      }
      this.drain()
      if ((this.tick + 1) % periodTicks === 0 || this.tick === ticks - 1) {
        for (const close of this.phases.end) close()
        this.drain()
      }
      observe?.(this.tick + 1, this.ledger)
    }
    const simulation = this.joint?.finish()
    return {
      ...(simulation ? { simulation } : {}),
      seed: this.seed,
      scenario: this.scenario.id,
      revision: this.plan.revision,
      metrics: { ...this.metrics, blocked: this.ledger.blocked },
      actors: this.actors.map((a) => ({
        owner: a.id,
        policy: a.policy.id,
        state: { ...a.variables },
        progress: a.progress,
        rights: [...a.rights],
        inventory: this.ledger.inventory(a.id)
      })),
      standings: this.standings,
      entities: this.actors.flatMap((a) => a.entities),
      journal: this.ledger.journal,
      balances: this.ledger.report(),
      counts: this.ledger.counts,
      world: this.ledger.inventory('world'),
      worldState: { ...this.worldState },
      flows: this.ledger.flows(),
      events: this.ledger.events,
      truncated: this.ledger.truncated
    }
  }
}
