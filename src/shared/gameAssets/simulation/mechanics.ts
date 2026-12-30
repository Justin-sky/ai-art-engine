import {
  createMxInitialState,
  getMxSimulationDoc,
  stepMxSimulation,
  type MxDocument,
  type MxRuntimeState
} from '../machinationsV2'
import type { Actor, EconomyRuntime } from '../economy/runtime'
import { frame, recordReads } from './probe'
import { ensure, valueOf } from './numeric'
import type { MechanismLink, SimulationEvent } from './types'

/** All mapped pools read from the same wallet snapshot before a native step.
 * Keep native registers, timers, quotas, buffers and token colours between steps. */
export class LiveMechanics {
  private states = new Map<number, MxRuntimeState>()
  private graph: MxDocument
  private mapped: {
    pool: string
    resource: string
    capacity: number
    color: string
    incoming: string[]
    outgoing: string[]
  }[]
  private work = 0
  constructor(
    private env: EconomyRuntime,
    private link: MechanismLink,
    doc: MxDocument
  ) {
    this.graph = getMxSimulationDoc(doc)
    this.mapped = Object.entries(link.pools).map(([pool, resource]) => {
      const node = this.graph.nodes.find((n) => n.id === pool)!
      const edges = this.graph.edges.filter((e) => e.kind === 'resource')
      return {
        pool,
        resource,
        capacity: node.capacity && node.capacity > 0 ? node.capacity : Infinity,
        color: node.resourceId || 'default',
        incoming: edges.filter((e) => e.to === pool).map((e) => e.id),
        outgoing: edges.filter((e) => e.from === pool).map((e) => e.id)
      }
    })
  }
  step(actor: Actor): SimulationEvent | undefined {
    const { link, env } = this
    const { module, at = 0, every = 1 } = link
    if (!env.active.has(module) || env.tick < at || (env.tick - at) % every) return
    const owner = actor.id
    const seed = (env.seed + Math.imul(owner - 1, 7919)) >>> 0
    const prev = this.states.get(owner) ?? createMxInitialState(this.graph, { seed })
    if (prev.ended) return
    this.work += 1 + this.graph.nodes.length + this.graph.edges.length
    ensure(this.work <= 50000000, 'Live mechanism work limit exceeded')
    const audit = env.probe?.capture(env.ledger.counts.transactions + 1)
      ? frame('mechanics.step', env.tick, owner)
      : undefined
    const vars = recordReads(env.variables(actor), audit)
    const params = { ...prev.runtimeParams }
    for (const [key, formula] of Object.entries(link.params ?? {})) {
      params[key] = valueOf(formula, vars)
      audit?.expressions.push({ kind: 'parameter', key, formula, value: params[key]! })
    }
    const interactions = link.interactions?.filter((e) => valueOf(e.when, vars)).map((e) => e.node)
    const values = { ...prev.values }
    const poolTokens = prev.poolTokens ? { ...prev.poolTokens } : undefined
    for (const m of this.mapped) {
      const opening = env.ledger.balance(owner, m.resource)
      ensure(opening <= m.capacity, 'Wallet exceeds mapped pool capacity: ' + m.resource)
      values[m.pool] = opening
      if (poolTokens) {
        const stack = (poolTokens[m.pool] ?? []).map((t) => ({ ...t }))
        let diff = opening - stack.reduce((s, v) => s + v.count, 0)
        while (diff < 0 && stack.length) {
          const top = stack[stack.length - 1]!
          const remove = Math.min(top.count, -diff)
          top.count -= remove
          diff += remove
          if (top.count <= 1e-9) stack.pop()
        }
        if (diff > 0) stack.push({ resId: m.color, count: diff })
        poolTokens[m.pool] = stack
      }
    }
    const { state } = stepMxSimulation(
      this.graph,
      { ...prev, values, poolTokens },
      { seed, params, interactions }
    )
    const sum = (ids: string[]) => ids.reduce((n, id) => n + (state.edgeFlows[id] ?? 0), 0)
    const pools = this.mapped.map((m) => ({
      resource: m.resource,
      closing: state.values[m.pool]!,
      incoming: sum(m.incoming),
      outgoing: sum(m.outgoing)
    }))
    const action = 'mechanics.step'
    if (audit) {
      audit.mechanics = {
        params,
        flows: { ...state.edgeFlows },
        fired: Object.keys(state.fired).filter((k) => state.fired[k])
      }
      env.joint?.explainValues(actor, audit)
    }
    const ctx = { ...env.ctx(actor, module, action), frame: audit }
    const moved = pools.some(
      (p) => p.incoming || p.outgoing || p.closing !== env.ledger.balance(owner, p.resource)
    )
    const event: SimulationEvent = {
      ...ctx.time,
      action,
      module,
      owner,
      kind: 'mechanics',
      outcome: 'step',
      detail: { step: state.step }
    }
    if (moved) {
      if (env.ledger.settlePools(ctx, pools) !== 'accepted') {
        env.inc('mechanics.blocked')
        event.outcome = 'blocked'
        return event
      }
      event.transaction = String(env.ledger.counts.transactions)
    }
    this.states.set(owner, state)
    for (const p of pools) event.detail['pool.' + p.resource] = p.closing
    for (const o of link.observations ?? []) {
      const value =
        (o.kind === 'value'
          ? state.values[o.id]
          : o.kind === 'flow'
            ? state.edgeFlows[o.id]
            : Number(!!state.fired[o.id])) ?? 0
      env.setState(actor, o.state, value, 'set', audit)
      event.detail[o.state] = value
      if (value && o.emit) env.emit(actor, o.emit, event.transaction)
    }
    env.inc('mechanics.steps')
    if (state.ended) event.outcome = 'end'
    return event
  }
}
