import { emptySummary, reconcile } from './ledger'
import { collectPorts, subtree, rulePorts, modulePorts } from './plan'
import type {
  EconomyPlan,
  EconomyResult,
  ResourceSummary,
  LedgerEntry,
  Owner,
  Port,
  Experiment
} from './model'

/** Roll up posted deltas only. Parent summaries never generate a second posting. */
export function moduleFlows(
  plan: EconomyPlan,
  result: EconomyResult,
  id: string
): ResourceSummary[] {
  const ids = subtree(plan, id)
  const sums = new Map<string, ResourceSummary>()
  for (const entry of result.flows) {
    if (!ids.has(entry.module)) continue
    const row = sums.get(entry.resource) ?? emptySummary(entry.resource)
    for (const field of Object.keys(row) as (keyof ResourceSummary)[]) {
      if (field !== 'resource' && field !== 'difference') row[field] += entry[field]
    }
    sums.set(entry.resource, row)
  }
  return [...sums.values()].map(reconcile)
}

export interface Connection {
  label?: string
  from: string
  to: string
  signals: { key: string; kind: Port['kind'] }[]
}

/** These are dependency contracts, not evidence of a specific transaction.
 * Match sibling boundaries only and bundle simultaneous signals into one arrow. */
export function connections(
  plan: EconomyPlan,
  parent: string,
  filter?: string,
  showAll = false
): Connection[] {
  if (!showAll && !filter && plan.overview?.length) {
    const here = new Set(plan.modules.filter((m) => m.parent === parent).map((m) => m.id))
    const view = plan.overview.filter((link) => here.has(link.from) && here.has(link.to))
    if (view.length)
      return view.map((link) => ({
        from: link.from,
        to: link.to,
        label: link.label,
        signals: link.keys.map((key) => ({ key, kind: link.kind }))
      }))
  }
  const input = new Map<string, string[]>()
  const output = new Map<string, string[]>()
  const signals = new Map<string, Connection['signals'][number]>()
  for (const child of plan.modules.filter((m) => m.parent === parent)) {
    for (const p of collectPorts(plan, child.id)) {
      if (filter && (p.kind !== 'resource' || filter !== p.key)) continue
      const k = p.kind + ':' + p.key
      signals.set(k, { kind: p.kind, key: p.key })
      const index = p.direction === 'in' ? input : output
      const group = index.get(k) ?? []
      group.push(child.id)
      index.set(k, group)
    }
  }
  const pairs = new Map<string, Connection>()
  for (const [k, senders] of output)
    for (const from of senders)
      for (const to of input.get(k) ?? []) {
        if (from === to) continue
        const pair = from + ':' + to
        const entry = pairs.get(pair) ?? { from, to, signals: [] }
        entry.signals.push(signals.get(k)!)
        pairs.set(pair, entry)
      }
  return [...pairs.values()]
}

/** Identify which boundary ports point outside their own subsystem. */
export function boundaryPorts(plan: EconomyPlan, id: string): Port[] {
  const ids = subtree(plan, id)
  const inside = collectPorts(plan, id)
  const exported = new Set<string>()
  const group = plan.modules.find((m) => m.id === id)
  const direct = group ? modulePorts(plan, group) : []
  const key = (p: Port) => p.kind + ':' + p.key + ':' + p.direction
  for (const p of direct) exported.add(key(p))
  const exterior = new Set<string>()
  for (const m of plan.modules)
    if (!ids.has(m.id)) {
      for (const p of modulePorts(plan, m)) exterior.add(key(p))
    }
  for (const rule of plan.rules)
    if (!ids.has(rule.module)) for (const q of rulePorts(plan, rule)) exterior.add(key(q))
  const all = new Set(inside.map(key))
  return inside.filter((p) => {
    const pair = p.kind + ':' + p.key + ':' + (p.direction === 'in' ? 'out' : 'in')
    return exported.has(key(p)) || exterior.has(pair) || !all.has(pair)
  })
}

export interface TraceFilter {
  module?: string
  resource?: string
  owner?: Owner
  period?: number
  run?: number
  kind?: LedgerEntry['kind']
  transaction?: string
  related?: boolean
}
export function traceEntries(
  plan: EconomyPlan,
  sample: EconomyResult,
  filter: TraceFilter = {}
): LedgerEntry[] {
  const ids = filter.module ? subtree(plan, filter.module) : null
  const list = sample.journal.filter(
    (e) =>
      (!ids || ids.has(e.module)) &&
      (!filter.resource || e.resource === filter.resource) &&
      (filter.owner == null || e.owner === filter.owner) &&
      (filter.period == null || e.period === filter.period) &&
      (filter.run == null || e.run === filter.run) &&
      (!filter.kind || e.kind === filter.kind) &&
      (!filter.transaction || e.transaction === filter.transaction)
  )
  if (!filter.related) return list
  const tx = new Set(list.map((e) => e.transaction))
  return sample.journal.filter((e) => tx.has(e.transaction))
}

/** Valuation is opt-in, with no conversion between bases. */
export function valueBreakdown(plan: EconomyPlan, sample: EconomyResult) {
  const prices = new Map(plan.resources.map((r) => [r.id, r.price]))
  const unpriced: string[] = []
  const totals = new Map<
    string,
    {
      basis: string
      opening: number
      closing: number
      issued: number
      consumed: number
      expired: number
    }
  >()
  for (const row of sample.balances) {
    const price = prices.get(row.resource)
    if (!price) {
      unpriced.push(row.resource)
      continue
    }
    const sum = totals.get(price.basis) ?? {
      basis: price.basis,
      opening: 0,
      closing: 0,
      issued: 0,
      consumed: 0,
      expired: 0
    }
    for (const f of ['opening', 'closing', 'issued', 'consumed', 'expired'] as const)
      sum[f] += row[f] * price.value
    totals.set(price.basis, sum)
  }
  return { totals: [...totals.values()], unpriced }
}

export function summarizeExperiment(result: Experiment) {
  const { sample, ...rest } = result
  return {
    ...rest,
    counts: sample.counts,
    balances: sample.balances,
    flows: sample.flows,
    revision: sample.revision,
    truncated: sample.truncated,
    balanced: sample.balances.every((row) => row.difference === 0 && row.incoming === row.outgoing)
  }
}
function csv(rows: (string | number | undefined)[][]) {
  const quote = (v: string | number | undefined) => {
    if (typeof v === 'number') return String(v)
    const s = v ?? ''
    // Spreadsheet formula injection guards apply to text, not signed quantities.
    const prefix = /^[\s\uFEFF]*[=+@-]/.test(s) ? "'" : ''
    return '"' + prefix + s.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map((row) => row.map(quote).join(',')).join('\r\n') + '\r\n'
}
export function journalCsv(
  plan: EconomyPlan,
  sample: EconomyResult,
  filter: TraceFilter = {}
): string {
  const columns: (keyof LedgerEntry)[] = [
    'sequence',
    'transaction',
    'period',
    'day',
    'tick',
    'run',
    'battle',
    'wave',
    'owner',
    'module',
    'action',
    'scopeId',
    'resource',
    'kind',
    'before',
    'delta',
    'after',
    'lost',
    'counterpart'
  ]
  const resources = new Map(plan.resources.map((r) => [r.id, r]))
  return csv([
    ['plan', 'revision', 'scenario', 'seed', ...columns, 'name', 'unit', 'evidence', 'truncated'],
    ...traceEntries(plan, sample, filter).map((e) => {
      const r = resources.get(e.resource)!
      return [
        plan.id,
        sample.revision,
        sample.scenario,
        sample.seed,
        ...columns.map((c) => e[c]),
        r.name,
        r.unit,
        r.evidence,
        Number(sample.truncated)
      ]
    })
  ])
}
export function distributionCsv(plan: EconomyPlan, results: Experiment[]): string {
  const rows: (string | number)[][] = []
  for (const result of results) {
    const meta = [
      plan.id,
      result.sample.revision,
      result.scenario,
      result.seed,
      result.runs,
      result.players
    ]
    for (const r of plan.resources) {
      for (const [field, d] of Object.entries(result.resources[r.id]!)) {
        rows.push([...meta, r.id, r.name, r.unit, field, d.mean, d.p10, d.p50, d.p90, d.min, d.max])
      }
    }
    for (const [key, d] of Object.entries(result.metrics))
      rows.push([...meta, '', '', '', key, d.mean, d.p10, d.p50, d.p90, d.min, d.max])
  }
  return csv([
    [
      'plan',
      'revision',
      'scenario',
      'seed',
      'runs',
      'players',
      'resource',
      'name',
      'unit',
      'metric',
      'mean',
      'p10',
      'p50',
      'p90',
      'min',
      'max'
    ],
    ...rows
  ])
}
