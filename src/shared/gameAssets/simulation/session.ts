import { mapBuildInputs } from '../build/kernel'
import type { BuildDocument, ResolvedBuild } from '../build/types'
import type { Actor, EconomyRuntime } from '../economy/runtime'
import type { EconomyRule, Formula } from '../economy/model'
import { scopeKey, type Intent } from '../economy/ledger'
import { NumericalKernel, ensure, valueOf, type Values } from './numeric'
import {
  draw,
  frame,
  recordReads,
  dependencyKeys,
  processReferences,
  type ExecutionFrame
} from './probe'
import { LiveMechanics } from './mechanics'
import { resolveSources } from './validate'
import {
  needsNumbers,
  type Decision,
  type DropPool,
  type ProcessLink,
  type SimulationEvent,
  type SimulationInputs,
  type SimulationProfile,
  type SimulationReport
} from './types'

interface Prepared {
  success: boolean
  grants?: Intent[]
  committed: (tx?: string) => void
}
type Player = SimulationReport['players'][number]
interface Memory {
  player: Player
  day: Record<string, { date: number; last: number; count: number }>
  scope: Record<string, string>
}
function pick<T>(items: T[], weight: (item: T) => number, random: () => number) {
  const weights = items.map(weight)
  const sum = weights.reduce((n, x) => n + x, 0)
  ensure(
    sum > 0 && Number.isFinite(sum) && weights.every((x) => x >= 0),
    'No valid positive weights'
  )
  let v = random() * sum
  for (const [i, w] of weights.entries()) {
    if (v < w) return items[i]!
    v -= w
  }
  for (let i = weights.length - 1; i >= 0; i--) if (weights[i]! > 0) return items[i]!
  throw new Error('Missing weight')
}
function mapped(
  input: Record<string, Formula> | undefined,
  vars: Values,
  audit?: Pick<ExecutionFrame, 'reads'>,
  wanted?: Set<string>
) {
  const tracked = recordReads(vars, audit)
  const result: Values = Object.create(null)
  for (const [id, formula] of Object.entries(input ?? {}))
    result[id] = valueOf(formula, !wanted || wanted.has(id) ? tracked : vars)
  return result
}

/** One session per seed. No mutable state is attached to the documents or shared across runs. */
export class SimulationSession {
  private build?: BuildDocument
  private loadouts: Map<string, ResolvedBuild>
  private loadoutId(owner: number) {
    const ids = this.profile.build?.players
    return ids?.length ? ids[(owner - 1) % ids.length]! : this.build!.active
  }
  private buildInputs(a: Actor, other?: Actor, audit?: ExecutionFrame) {
    if (!this.build) return {}
    const self = this.loadoutId(a.id)
    const target = this.profile.build?.opponent ?? (other ? this.loadoutId(other.id) : undefined)
    const inputs = mapBuildInputs(
      this.build,
      this.loadouts.get(self)!,
      target ? this.loadouts.get(target) : undefined
    )
    if (audit && (other || !audit.build)) audit.build = { own: self, other: target, inputs }
    return inputs
  }
  private kernel?: NumericalKernel
  private mechanics?: LiveMechanics
  private cache = new WeakMap<Actor, { version: string; values: Values }>()
  private rules: Map<string, EconomyRule>
  private links = new Map<string, ProcessLink>()
  private checks = new Map<string, ProcessLink>()
  private drops = new Map<string, DropPool>()
  private policies = new Map<string, Decision>()
  private scheduled = new Map<string, number>()
  private memory: Memory[]
  private report: SimulationReport
  private work = 0
  constructor(
    private env: EconomyRuntime,
    private profile: SimulationProfile,
    inputs: SimulationInputs,
    private limit: number
  ) {
    const { numerical, native, sources, build, loadouts } = resolveSources(profile, inputs)
    this.build = build
    this.loadouts = loadouts
    if (needsNumbers(profile)) this.kernel = new NumericalKernel(numerical!)
    if (profile.mechanics) this.mechanics = new LiveMechanics(env, profile.mechanics, native!)
    this.rules = new Map(env.plan.rules.map((r) => [r.id, r]))
    for (const a of profile.processes ?? []) {
      if (a.rule) this.links.set(a.rule, a)
      if (a.check) this.checks.set(a.check, a)
    }
    for (const d of profile.drops ?? []) this.drops.set(d.rule, d)
    for (const decision of profile.policies ?? [])
      for (const o of decision.options) this.policies.set(o.rule, decision)
    this.memory = env.actors.map((a) => ({
      player: {
        owner: a.id,
        ...(build ? { loadout: this.loadoutId(a.id) } : {}),
        stats: {},
        budgetSpent: 0,
        decisions: {},
        pity: {}
      },
      scope: {},
      day: {}
    }))
    this.report = {
      count: 0,
      truncated: false,
      events: [],
      players: this.memory.map((m) => m.player),
      sources
    }
  }
  private log(e: SimulationEvent) {
    this.env.probe?.event(e)
    this.report.count++
    if (this.report.events.length < this.limit) this.report.events.push(e)
    else this.report.truncated = true
  }
  beforeTick() {
    for (const a of this.env.actors) {
      const m = this.memory[a.id - 1]!
      for (const [key, d] of this.drops) {
        if (!d.pity) continue
        const scope = scopeKey(d.reset ?? 'player', a.time)
        if (m.scope[key] !== scope) {
          m.scope[key] = scope
          m.player.pity[key] = { misses: 0, guaranteed: false }
        }
      }
      const event = this.mechanics?.step(a)
      if (event) this.log(event)
    }
  }
  private charge(work: number) {
    this.work += work
    ensure(this.work <= 50000000, 'Numerical simulation work limit exceeded')
  }
  outputs(a: Actor) {
    const env = this.env
    const version = [
      env.tick,
      a.time.run,
      a.time.wave,
      a.time.battle,
      env.stateVersion,
      env.ledger.counts.transactions
    ].join('/')
    const last = this.cache.get(a)
    if (last?.version === version) return last.values
    const vars = env.variables(a)
    this.charge(1 + this.kernel!.document.formulas.length)
    const values = this.kernel!.evaluate({
      ...this.buildInputs(a),
      ...mapped(this.profile.inputs, vars)
    })
    const result: Values = Object.create(null)
    for (const [key, output] of Object.entries(this.profile.outputs ?? {}))
      result[key] = values[output]!
    this.cache.set(a, { version, values: result })
    return result
  }
  explainValues(a: Actor, audit: ExecutionFrame) {
    if (
      !this.kernel ||
      !Object.keys(this.profile.outputs ?? {}).some((k) => Object.hasOwn(audit.reads, k))
    )
      return
    const keys = Object.keys(audit.reads).flatMap((k) => this.profile.outputs?.[k] ?? [])
    const wanted = dependencyKeys(this.kernel.document, keys)
    audit.numerical = this.kernel.evaluate({
      ...this.buildInputs(a, undefined, audit),
      ...mapped(this.profile.inputs, this.env.variables(a), audit, wanted)
    })
  }
  linked(id: string) {
    return this.links.has(id) || this.drops.has(id)
  }
  prepare(a: Actor, r: EconomyRule, audit?: ExecutionFrame): Prepared | undefined {
    const link = this.links.get(r.id)
    if (link) return this.run(a, link, r.module, r.id, {}, audit)
    const pool = this.drops.get(r.id)
    if (pool) return this.draw(a, r, pool, audit)
    return
  }
  check(a: Actor, module: string, payload: Values) {
    const link = this.checks.get(module)
    if (!link) return
    const probe = this.env.probe
    const next = this.env.ledger.counts.transactions + 1
    const audit =
      probe && (probe.capture(next) || probe.capture(next + 1))
        ? frame(module, this.env.tick, a.id)
        : undefined
    const r = this.run(a, link, module, module, payload, audit)
    if (audit) probe!.rememberCheck(module, a.time.battle, a.time.run, audit)
    r.committed()
    return r.success
  }
  private run(
    a: Actor,
    link: ProcessLink,
    module: string,
    action: string,
    payload: Values = {},
    audit?: ExecutionFrame
  ): Prepared {
    const { env, kernel } = this
    const vars = env.variables(a)
    const process = kernel!.processes.get(link.process)!
    const needed = audit ? dependencyKeys(kernel!.document, processReferences(process)) : undefined
    const common = needed ? new Set(needed) : undefined
    if (common)
      for (const map of [link.inputs, link.payload, link.opponent?.inputs])
        for (const key of Object.keys(map ?? {})) common.delete(key)
    const inputs = {
      ...mapped(this.profile.inputs, vars, audit, common),
      ...mapped(link.inputs, vars, audit, needed)
    }
    for (const [k, field] of Object.entries(link.payload ?? {})) {
      ensure(Object.hasOwn(payload, field), 'Missing event value: ' + field)
      inputs[k] = payload[field]!
    }
    let other: Actor | undefined
    if (link.opponent) {
      const n = env.actors.length
      other = env.actors[(a.id - 1 + (link.opponent.owner === 'next' ? 1 : n - 1)) % n]!
      if (audit) audit.opponent = { owner: other.id, reads: Object.create(null) }
      Object.assign(
        inputs,
        mapped(link.opponent.inputs, env.variables(other), audit?.opponent, needed)
      )
    }
    const rng = () => draw(audit, 'process/' + action, env.random(a.id, 'process/' + action))
    const p = process
    Object.assign(inputs, this.buildInputs(a, other, audit))
    const evaluated = kernel!.evaluate(inputs)
    const result = kernel!.run(link.process, evaluated, rng, audit ? 500 : 0)
    if (audit) {
      audit.processValues = evaluated
      audit.process = result
    }
    this.charge(
      kernel!.document.formulas.length +
        p.locals.length +
        result.iterations * (1 + p.steps.reduce((n, x) => n + 1 + Object.keys(x.set).length, 0))
    )
    const { success, iterations, values } = result
    return {
      success,
      committed: (transaction) => {
        for (const [state, key] of Object.entries(link.record ?? {}))
          env.setState(a, state, values[key]!, 'set', audit)
        if (!success && link.failure) env.emit(a, link.failure, transaction)
        const key = 'process.' + action
        env.inc(key + '.attempts')
        env.inc(key + '.success', Number(success))
        env.inc(key + '.iterations', iterations)
        env.inc(key + '.limit', Number(!result.stopped))
        this.log({
          ...a.time,
          owner: a.id,
          module,
          action,
          kind: 'process',
          outcome: success ? 'success' : 'failure',
          transaction,
          detail: {
            ...values,
            process: p.id,
            iterations,
            stopped: Number(result.stopped),
            ...(other ? { opponent: other.id } : {})
          }
        })
      }
    }
  }
  private draw(a: Actor, r: EconomyRule, d: DropPool, audit?: ExecutionFrame): Prepared {
    const { env } = this
    const vars = recordReads(env.variables(a), audit)
    const player = this.memory[a.id - 1]!.player
    const rng = () => draw(audit, 'drops/' + r.id, env.random(a.id, 'drops/' + r.id))
    const prev = player.pity[r.id] ?? { misses: 0, guaranteed: false }
    let prizes = d.prizes
    let hard = false
    if (d.pity) {
      const { rate, soft, increment } = d.pity
      const base = valueOf(rate, vars)
      ensure(base >= 0 && base <= 1, 'Invalid probability: ' + r.id)
      hard = prev.misses + 1 >= d.pity.hard
      const bonus = soft ? Math.max(0, prev.misses + 2 - soft) * (increment ?? 0) : 0
      const threshold = hard ? 1 : Math.min(1, base + bonus)
      audit?.expressions.push({ kind: 'probability', key: r.id, formula: rate, value: threshold })
      const rare = hard || rng() < threshold
      prizes = prizes.filter((p) => !!p.rare === rare && (!rare || !prev.guaranteed || p.featured))
    }
    const prize = pick(
      prizes,
      (p) => {
        const w = valueOf(p.weight, vars)
        audit?.expressions.push({ kind: 'weight', key: p.id, formula: p.weight, value: w })
        return w
      },
      rng
    )
    const amounts = mapped(prize.grants, vars)
    const grants = Object.entries(amounts).map(([resource, delta]) => {
      audit?.expressions.push({
        kind: 'reward',
        key: resource,
        formula: prize.grants[resource]!,
        value: delta
      })
      ensure(delta >= 0, 'Negative grant: ' + prize.id)
      return { owner: a.id, resource, delta }
    })
    return {
      success: true,
      grants,
      committed: (transaction) => {
        if (d.pity)
          player.pity[r.id] = prize.rare
            ? { misses: 0, guaranteed: !!d.pity.guaranteedFeatured && !prize.featured }
            : { misses: prev.misses + 1, guaranteed: prev.guaranteed }
        if (prize.emit) env.emit(a, prize.emit, transaction)
        const key = 'drop.' + r.id
        env.inc(key + '.count')
        env.inc(key + '.rare', Number(!!prize.rare))
        env.inc(key + '.hard', Number(hard))
        env.inc(key + '.prize.' + prize.id)
        this.log({
          ...a.time,
          owner: a.id,
          module: r.module,
          action: r.id,
          kind: 'drop',
          outcome: prize.id,
          transaction,
          detail: {
            ...amounts,
            hard: Number(hard),
            rare: Number(!!prize.rare),
            misses: player.pity[r.id]?.misses ?? 0
          }
        })
      }
    }
  }
  /** Insert one policy task at the position of its first due candidate. */
  scheduleDecision(rule: EconomyRule) {
    const policy = this.policies.get(rule.id)
    if (!policy) return false
    const { env } = this
    if (this.scheduled.get(policy.id) !== env.tick) {
      this.scheduled.set(policy.id, env.tick)
      for (const a of env.actors) env.schedule(env.tick, rule.module, () => this.decide(a, policy))
    }
    return true
  }
  private decide(a: Actor, p: Decision) {
    const { env } = this
    const { day, player } = this.memory[a.id - 1]!
    const vars = env.variables(a)
    const choices: { rule: EconomyRule; score: number; cost: number }[] = []
    for (const opt of p.options) {
      const rule = this.rules.get(opt.rule)!
      if (!env.due(rule) || env.ledger.received(env.ruleContext(a, rule))) continue
      const prev = day[rule.id]
      if (
        prev &&
        (env.tick - prev.last < (opt.cooldown ?? 0) ||
          (prev.date === a.time.day && prev.count >= (opt.dailyLimit ?? Infinity)))
      )
        continue
      const score = valueOf(opt.score, vars)
      if (score <= 0) continue
      const cost = valueOf(opt.budgetCost ?? 0, vars)
      ensure(cost >= 0, 'Negative policy cost: ' + rule.id)
      if (player.budgetSpent + cost > (a.policy.budget ?? Infinity) + 1e-9) continue
      choices.push({ rule, score, cost })
    }
    if (p.mode === 'best') choices.sort((x, y) => y.score - x.score)
    while (choices.length) {
      const item =
        p.mode === 'weighted'
          ? pick(
              choices,
              (x) => x.score,
              () => env.random(a.id, 'policy/' + p.id)
            )
          : choices[0]!
      choices.splice(choices.indexOf(item), 1)
      const { rule, cost, score } = item
      if (!env.apply(a, rule)) continue
      const prev = day[rule.id]
      day[rule.id] = {
        date: a.time.day,
        last: env.tick,
        count: prev?.date === a.time.day ? prev.count + 1 : 1
      }
      player.budgetSpent += cost
      player.decisions[rule.id] = (player.decisions[rule.id] ?? 0) + 1
      env.inc('policy.' + p.id + '.' + rule.id)
      env.inc('policy.budgetSpent', cost)
      this.log({
        ...a.time,
        owner: a.id,
        module: rule.module,
        action: p.id,
        kind: 'decision',
        outcome: rule.id,
        transaction: String(env.ledger.counts.transactions),
        detail: { cost, score, spent: player.budgetSpent }
      })
      return
    }
    env.inc('policy.' + p.id + '.idle')
  }
  finish() {
    const { env } = this
    for (const a of env.actors) {
      const vars = env.variables(a)
      const player = this.memory[a.id - 1]!.player
      for (const key of this.profile.track ?? []) {
        player.stats[key] = vars[key]!
        env.inc('stat.' + key, vars[key]! / env.actors.length)
      }
    }
    for (const link of this.profile.processes ?? []) {
      const key = 'process.' + (link.rule ?? link.check)
      const count = env.metrics[key + '.attempts'] ?? 0
      env.metrics[key + '.rate'] = count ? env.metrics[key + '.success']! / count : 0
    }
    return this.report
  }
}
