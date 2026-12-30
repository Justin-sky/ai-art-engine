import { scaledUnits } from './model'
import type { ExecutionFrame, SettlementProbe } from '../simulation/probe'
import type {
  EconomyPlan,
  EntryKind,
  LedgerEntry,
  Owner,
  Resource,
  ResourceSummary,
  Scope,
  Time,
  TraceEvent
} from './model'

export interface Intent {
  owner: Owner
  resource: string
  delta: number
  kind?: EntryKind
  counterpart?: Owner
}
export interface Action {
  module: string
  owner: Owner
  action: string
  time: Time
  /** Idempotency key within an owner/module. A failed attempt doesn't claim it. */
  key?: string
  sharedKey?: boolean
  frame?: ExecutionFrame
  parentTransaction?: string
}
export type Outcome = 'accepted' | 'blocked' | 'duplicate'

export const startTime = (): Time => ({ tick: 0, period: 1, day: 1, run: 0, battle: 0, wave: 0 })

export function scopeKey(scope: Scope, time: Time): string {
  switch (scope) {
    case 'world':
    case 'player':
      return scope
    case 'period':
      return `period/${time.period}`
    case 'day':
      return `day/${time.day}`
    case 'run':
      return `period/${time.period}/run/${time.run}`
    case 'battle':
      return `period/${time.period}/run/${time.run}/battle/${time.battle}`
  }
}

export function emptySummary(resource: string, opening = 0): ResourceSummary {
  return {
    resource,
    opening,
    issued: 0,
    consumed: 0,
    incoming: 0,
    outgoing: 0,
    expired: 0,
    adjustments: 0,
    lost: 0,
    closing: opening,
    difference: 0
  }
}
export function postToSummary(row: ResourceSummary, e: LedgerEntry): void {
  if (e.kind === 'expire') row.expired -= e.delta
  else if (e.kind === 'reconcile') row.adjustments += e.delta
  else if (e.kind === 'transfer') {
    if (e.delta > 0) row.incoming += e.delta
    else row.outgoing -= e.delta
  } else if (e.delta > 0) row.issued += e.delta
  else row.consumed -= e.delta
  row.lost += e.lost
}
export function reconcile(row: ResourceSummary): ResourceSummary {
  const expected =
    row.opening +
    row.issued -
    row.consumed +
    row.incoming -
    row.outgoing -
    row.expired +
    row.adjustments
  const rounded = { ...row, difference: row.closing - expected }
  for (const key of Object.keys(rounded) as (keyof ResourceSummary)[]) {
    if (key !== 'resource') rounded[key] = Number(rounded[key].toFixed(8)) || 0
  }
  return rounded
}

function quantities(row: ResourceSummary, precision = 0): ResourceSummary {
  const result = { ...row }
  for (const k of Object.keys(result) as (keyof ResourceSummary)[]) {
    if (k === 'resource') continue
    if (!Number.isSafeInteger(result[k])) throw new Error('Aggregate overflow: ' + row.resource)
    result[k] /= 10 ** precision
  }
  return result
}

function units(resource: Resource, n: number): number {
  const value = scaledUnits(n, 10 ** (resource.precision ?? 0))
  if (value === undefined) throw new Error(`Invalid amount for ${resource.id}: ${n}`)
  return value
}

/** All writes go through one atomic journal. Internally keep integer units. */
export class Ledger {
  readonly journal: LedgerEntry[] = []
  readonly events: TraceEvent[] = []
  readonly catalog: Map<string, Resource>
  readonly players: number
  private accounts = new Map<Owner, Map<string, number>>()
  private totals = new Map<string, ResourceSummary>()
  private byModule = new Map<string, Map<string, ResourceSummary>>()
  private receipts = new Set<string>()
  private nextTx = 0
  private nextSeq = 0
  private eventCount = 0
  get counts() {
    return { transactions: this.nextTx, events: this.eventCount, entries: this.nextSeq }
  }
  blocked = 0
  truncated = false
  constructor(
    plan: Pick<EconomyPlan, 'resources' | 'settings'>,
    private readonly detailLimit = 20000,
    private readonly probe?: SettlementProbe
  ) {
    this.players = plan.settings.players
    this.catalog = new Map(plan.resources.map((r) => [r.id, r]))
    this.accounts.set('world', new Map())
    for (let i = 1; i <= this.players; i++) this.accounts.set(i, new Map())
    for (const r of plan.resources) {
      const initial = r.scope === 'run' || r.scope === 'battle' ? 0 : r.initial
      this.totals.set(
        r.id,
        emptySummary(r.id, units(r, initial) * (r.scope === 'world' ? 1 : this.players))
      )
      for (const [owner, wallet] of this.accounts) {
        if ((owner === 'world') === (r.scope === 'world')) wallet.set(r.id, units(r, initial))
      }
    }
  }

  definition(resource: string): Resource {
    const r = this.catalog.get(resource)
    if (!r) throw new Error(`Unknown resource: ${resource}`)
    return r
  }
  private account(owner: Owner, r: Resource) {
    const target = r.scope === 'world' ? 'world' : owner
    const wallet = this.accounts.get(target)
    if (!wallet?.has(r.id)) throw new Error(`No ${r.id} account for ${target}`)
    return { wallet, owner: target }
  }
  balance(owner: Owner, resource: string): number {
    const r = this.definition(resource)
    return this.account(owner, r).wallet.get(resource)! / 10 ** (r.precision ?? 0)
  }
  total(resource: string) {
    const def = this.definition(resource)
    let sum = 0
    for (const wallet of this.accounts.values()) sum += wallet.get(resource) ?? 0
    return sum / 10 ** (def.precision ?? 0)
  }
  inventory(owner: Owner): Record<string, number> {
    const wallet = this.accounts.get(owner)
    if (!wallet) throw new Error(`Unknown actor ${owner}`)
    return Object.fromEntries(Array.from(wallet.keys(), (id) => [id, this.balance(owner, id)]))
  }
  trace(ctx: Action, outcome: TraceEvent['outcome'], detail?: string, transaction?: string) {
    this.eventCount++
    if (outcome === 'blocked') this.blocked++
    if (this.events.length >= this.detailLimit) {
      if (this.detailLimit > 0) this.truncated = true
      return
    }
    this.events.push({
      ...ctx.time,
      module: ctx.module,
      owner: ctx.owner,
      action: ctx.action,
      outcome,
      ...(transaction ? { transaction } : {}),
      ...(ctx.parentTransaction ? { parentTransaction: ctx.parentTransaction } : {}),
      detail
    })
  }
  private receipt(ctx: Action) {
    return ctx.key
      ? JSON.stringify([ctx.module, ctx.sharedKey ? 'world' : ctx.owner, ctx.key])
      : undefined
  }
  received(ctx: Action) {
    const key = this.receipt(ctx)
    return key !== undefined && this.receipts.has(key)
  }
  canPay(costs: Intent[]) {
    const totals = new Map<string, number>()
    for (const item of costs) {
      if (item.delta >= 0) continue
      const r = this.definition(item.resource)
      const { wallet, owner } = this.account(item.owner, r)
      const key = owner + ':' + r.id
      const next = (totals.get(key) ?? wallet.get(r.id)!) + units(r, item.delta)
      if (next < 0) return false
      totals.set(key, next)
    }
    return true
  }
  commit(ctx: Action, intents: Intent[]): Outcome {
    // Debits precede credits, so a reward cannot finance its own cost.
    return this.post(
      ctx,
      [...intents].sort((a, b) => Number(a.delta >= 0) - Number(b.delta >= 0))
    )
  }
  /** Preserve actual throughput even if a mapped pool fills and empties in one step.
   * Its start and end balances are authoritative. No clipping or partial updates. */
  settlePools(
    ctx: Action,
    pools: { resource: string; closing: number; incoming: number; outgoing: number }[]
  ): Outcome {
    const intents: Intent[] = []
    for (const p of pools) {
      const r = this.definition(p.resource)
      const scale = 10 ** (r.precision ?? 0)
      let current = units(r, this.balance(ctx.owner, p.resource))
      const target = units(r, p.closing)
      const cap = r.capacity == null ? Number.MAX_SAFE_INTEGER : units(r, r.capacity)
      if (target < 0 || target > cap) {
        this.trace(ctx, 'blocked', p.resource + ':capacity')
        return 'blocked'
      }
      const grossIn = units(r, p.incoming),
        grossOut = units(r, p.outgoing)
      if (grossIn < 0 || grossOut < 0) throw new Error('Negative pool throughput')
      // Native state modifiers may change the pool independently of its edges.
      let credit = Math.max(grossIn, grossOut + target - current)
      let debit = credit + current - target
      const move = (delta: number) => {
        if (!delta) return
        intents.push({ resource: r.id, owner: ctx.owner, delta: delta / scale })
        current += delta
      }
      while (credit || debit) {
        const use = Math.min(current, debit)
        move(-use)
        debit -= use
        const add = Math.min(credit, cap - current)
        move(add)
        credit -= add
        if ((!use && !add) || intents.length > 100000)
          throw new Error('Unrepresentable pool movements: ' + r.id)
      }
    }
    return this.post(ctx, intents)
  }
  private post(ctx: Action, ordered: Intent[]): Outcome {
    const receipt = this.receipt(ctx)
    if (receipt && this.receipts.has(receipt)) {
      this.trace(ctx, 'duplicate', ctx.key)
      return 'duplicate'
    }
    const pending = new Map<string, number>()
    const changes: { entry: LedgerEntry; wallet: Map<string, number>; next: number }[] = []
    const tx = String(this.nextTx + 1)
    const transfers = new Map<string, number>()
    for (const item of ordered) {
      if (item.delta === 0) continue
      const r = this.definition(item.resource)
      const { wallet, owner } = this.account(item.owner, r)
      const accountId = `${owner}:${r.id}`
      const scale = 10 ** (r.precision ?? 0)
      const before = pending.get(accountId) ?? wallet.get(r.id)!
      const change = units(r, item.delta)
      const requested = before + change
      if (!Number.isSafeInteger(requested)) throw new Error(`Balance overflow: ${r.id}`)
      const cap = r.capacity == null ? Number.MAX_SAFE_INTEGER : units(r, r.capacity)
      if (
        requested < 0 ||
        (requested > cap && (r.overflow !== 'clip' || item.kind === 'transfer'))
      ) {
        this.trace(ctx, 'blocked', `${r.id}:${requested < 0 ? 'insufficient' : 'capacity'}`)
        return 'blocked'
      }
      const next = Math.min(cap, requested)
      const kind = item.kind ?? (change > 0 ? 'issue' : 'consume')
      if (
        (kind === 'issue' && change < 0) ||
        ((kind === 'consume' || kind === 'expire') && change > 0)
      )
        throw new Error(`Wrong sign for ${kind}`)
      if (kind === 'transfer') {
        if (item.counterpart == null || owner === item.counterpart || r.scope === 'world')
          throw new Error('Invalid transfer owner')
        const pair = `${r.id}:${change < 0 ? owner : item.counterpart}:${change < 0 ? item.counterpart : owner}`
        transfers.set(pair, (transfers.get(pair) ?? 0) + change)
      }
      pending.set(accountId, next)
      changes.push({
        wallet,
        next,
        entry: {
          ...ctx.time,
          sequence: this.nextSeq + changes.length + 1,
          transaction: tx,
          action: ctx.action,
          module: ctx.module,
          owner,
          scopeId: scopeKey(r.scope, ctx.time),
          resource: r.id,
          kind,
          before: before / scale,
          delta: (next - before) / scale,
          after: next / scale,
          lost: (requested - next) / scale,
          ...(item.counterpart != null ? { counterpart: item.counterpart } : {})
        }
      })
    }
    if ([...transfers.values()].some((v) => v !== 0)) throw new Error('Unbalanced transfer')
    for (const { entry, wallet, next } of changes) {
      wallet.set(entry.resource, next)
      const r = this.definition(entry.resource)
      const scaled = { ...entry, delta: units(r, entry.delta), lost: units(r, entry.lost) }
      postToSummary(this.totals.get(entry.resource)!, scaled)
      const group = this.byModule.get(entry.module) ?? new Map<string, ResourceSummary>()
      const flow = group.get(entry.resource) ?? emptySummary(entry.resource)
      postToSummary(flow, scaled)
      flow.closing += scaled.delta
      group.set(entry.resource, flow)
      this.byModule.set(entry.module, group)
      this.nextSeq++
      if (this.journal.length < this.detailLimit) this.journal.push(entry)
      else if (this.detailLimit > 0) this.truncated = true
    }
    this.nextTx++
    this.probe?.committed(tx, ctx, changes)
    if (receipt) this.receipts.add(receipt)
    this.trace(ctx, 'accepted', ctx.key, tx)
    return 'accepted'
  }

  /** End the old scope before initialising the new one. Never clear player balances on retry. */
  reset(ctx: Action, scope: Scope, previous: Time, open = true): void {
    if (scope === 'player' || scope === 'world') throw new Error('Permanent accounts cannot expire')
    const changes: Intent[] = []
    const fresh: Intent[] = []
    for (const r of this.catalog.values()) {
      if (r.scope !== scope) continue
      const quantity = this.balance(ctx.owner, r.id)
      if (quantity)
        changes.push({ owner: ctx.owner, resource: r.id, delta: -quantity, kind: 'expire' })
      if (open && r.initial) fresh.push({ owner: ctx.owner, resource: r.id, delta: r.initial })
    }
    if (changes.length)
      this.commit(
        {
          ...ctx,
          key: undefined,
          time: { ...previous, tick: ctx.time.tick },
          action: 'expire.' + scope
        },
        changes
      )
    if (fresh.length) this.commit({ ...ctx, key: undefined, action: 'open.' + scope }, fresh)
  }
  /** Server responses are absolute snapshots, not another reward. */
  snapshot(ctx: Action, balances: Record<string, number>): Outcome {
    return this.commit(
      ctx,
      Object.entries(balances).map(([id, amount]) => ({
        owner: ctx.owner,
        resource: id,
        delta: amount - this.balance(ctx.owner, id),
        kind: 'reconcile'
      }))
    )
  }
  report(): ResourceSummary[] {
    return [...this.catalog.values()].map((r) => {
      let closing = 0
      for (const wallet of this.accounts.values()) closing += wallet.get(r.id) ?? 0
      return quantities(reconcile({ ...this.totals.get(r.id)!, closing }), r.precision)
    })
  }
  flows() {
    return Array.from(this.byModule, ([module, group]) =>
      Array.from(group.values(), (row) => ({
        module,
        ...quantities(reconcile(row), this.definition(row.resource).precision)
      }))
    ).flat()
  }
}

export function transfer(resource: string, amount: number, from: Owner, to: Owner): Intent[] {
  if (amount < 0 || from === to)
    throw new Error('Transfer needs positive amount and distinct owners')
  return [
    { owner: from, resource, delta: -amount, kind: 'transfer', counterpart: to },
    { owner: to, resource, delta: amount, kind: 'transfer', counterpart: from }
  ]
}

/** Replay detects missing, duplicated or re-ordered postings before comparing with the live state. */
export function replayLedger(
  plan: EconomyPlan,
  entries: LedgerEntry[]
): Record<string, Record<string, number>> {
  const base = new Ledger(plan, 0)
  const state: Record<string, Record<string, number>> = { world: base.inventory('world') }
  for (let i = 1; i <= plan.settings.players; i++) state[i] = base.inventory(i)
  for (const [index, e] of entries.entries()) {
    const r = base.definition(e.resource)
    if (
      e.sequence !== index + 1 ||
      state[e.owner]?.[r.id] !== e.before ||
      units(r, e.after) !== units(r, e.before) + units(r, e.delta) ||
      e.after < 0 ||
      (r.capacity != null && e.after > r.capacity)
    )
      throw new Error(`Journal mismatch at ${index + 1}`)
    state[e.owner]![e.resource] = e.after
  }
  return state
}
