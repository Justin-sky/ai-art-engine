import type { Action } from '../economy/ledger'
import type { EconomyPlan, Formula, LedgerEntry, Owner } from '../economy/model'
import type { ProcessResult, Values } from './numeric'
import type { SimulationEvent, NumericalDocument, NumberProcess } from './types'
import { curveSpan, valueOf } from './numeric'

export interface LookupRead {
  table: string
  column: string
  formula: string
  scope: 'rule' | 'process'
  key: number
  result: number
  points: { index: number; x: number; y: number }[]
  sources: { table: string; row: string; field: string }[]
}

export interface ExecutionFrame {
  action: string
  tick: number
  owner: Owner
  parent?: string
  expressions: {
    kind:
      | 'when'
      | 'amount'
      | 'effect'
      | 'chance'
      | 'score'
      | 'parameter'
      | 'weight'
      | 'probability'
      | 'reward'
    key: string
    formula: Formula
    value: number
  }[]
  reads: Values
  draws: { stream: string; value: number }[]
  states: { key: string; before: number; after: number }[]
  lookups?: LookupRead[]
  opponent?: { owner: Owner; reads: Values }
  numerical?: Values
  build?: { own: string; other?: string; inputs: Values }
  process?: ProcessResult
  processValues?: Values
  mechanics?: { params: Values; flows: Values; fired: string[] }
  truncated?: boolean
}
export interface Explanation {
  transaction: string
  module: string
  action: string
  owner: Owner
  tick: number
  seed: number
  scenario: string
  frame?: ExecutionFrame
  entries: LedgerEntry[]
  events: SimulationEvent[]
  previous: LedgerEntry[]
  next: LedgerEntry[]
  children: string[]
}
export function frame(action: string, tick: number, owner: Owner, parent?: string): ExecutionFrame {
  return {
    action,
    tick,
    owner,
    parent,
    reads: Object.create(null),
    expressions: [],
    draws: [],
    states: []
  }
}
export function recordReads(vars: Values, d?: Pick<ExecutionFrame, 'reads'>) {
  if (!d) return vars
  return new Proxy(vars, {
    get: (target, k) => {
      const v = Reflect.get(target, k)
      if (typeof k === 'string' && typeof v === 'number') d.reads[k] = v
      return v
    }
  })
}
export function draw(d: ExecutionFrame | undefined, stream: string, value: number) {
  if (d) {
    if (d.draws.length < 256) d.draws.push({ stream, value })
    else d.truncated = true
  }
  return value
}
/** Replay a single seed on demand. Never add random calls, change settlement order or
 * infer a causal link just because another transaction later touches the same wallet. */
export class SettlementProbe {
  result?: Explanation
  private last = new Map<string, LedgerEntry>()
  private pending = new Set<string>()
  private check?: { module: string; frame: ExecutionFrame; battle: number; run: number }
  constructor(
    readonly transaction: string,
    readonly seed: number,
    readonly scenario: string
  ) {}
  capture(next: number) {
    return String(next) === this.transaction
  }
  rememberCheck(module: string, battle: number, run: number, d: ExecutionFrame) {
    this.check = { module, battle, run, frame: d }
  }
  committed(tx: string, ctx: Action, changes: { entry: LedgerEntry }[]) {
    if (
      (ctx.parentTransaction ?? ctx.frame?.parent) === this.transaction &&
      this.result &&
      this.result.children.length < 100
    )
      this.result.children.push(tx)
    const hit = tx === this.transaction
    if (hit) {
      const c = this.check
      const related =
        c &&
        ctx.module === c.module &&
        ctx.owner === c.frame.owner &&
        ctx.time.tick === c.frame.tick &&
        ctx.time.battle === c.battle &&
        ctx.time.run === c.run &&
        ['victory', 'use.rewind'].includes(ctx.action)
      this.result = {
        transaction: tx,
        module: ctx.module,
        action: ctx.action,
        tick: ctx.time.tick,
        owner: ctx.owner,
        seed: this.seed,
        scenario: this.scenario,
        frame: ctx.frame ?? (related ? c.frame : undefined),
        entries: changes.map((x) => x.entry),
        events: [],
        previous: [],
        next: [],
        children: []
      }
    }
    for (const { entry } of changes) {
      const key = entry.owner + '/' + entry.scopeId + '/' + entry.resource
      if (hit) {
        const prior = this.last.get(key)
        if (prior && !this.pending.has(key)) this.result!.previous.push(prior)
        this.pending.add(key)
      } else if (!this.result) this.last.set(key, entry)
      else if (this.pending.delete(key)) this.result.next.push(entry)
    }
  }
  event(x: SimulationEvent) {
    if (this.result && x.transaction === this.transaction) this.result.events.push(x)
  }
}
const refs = (formula?: Formula) =>
  typeof formula === 'string' ? (formula.match(/[A-Za-z_][A-Za-z_0-9]*/g) ?? []) : []
export function processReferences(p: NumberProcess) {
  return [
    p.until,
    p.success,
    ...p.locals.map((v) => v.initial),
    ...p.steps.flatMap((x) => [x.when, ...Object.values(x.set)])
  ].flatMap(refs)
}
export function dependencyKeys(doc: NumericalDocument, keys: string[]) {
  const wanted = new Set(keys)
  for (let i = doc.formulas.length - 1; i >= 0; i--) {
    const q = doc.formulas[i]!
    if (wanted.has(q.id)) for (const k of refs(q.formula)) wanted.add(k)
  }
  return wanted
}
/** Resolve table reads from the same pre-settlement values and lookup used by the kernel.
 * Never guess a source row from its position, a rounded query, or the name of a column. */
export function explainLookups(plan: EconomyPlan, doc: NumericalDocument, frame: ExecutionFrame) {
  const out: LookupRead[] = []
  function collect(scope: LookupRead['scope'], values: Values, keys: string[]) {
    const wanted = dependencyKeys(doc, keys)
    for (const q of doc.formulas) {
      const c = q.curve
      if (!c || !wanted.has(q.id)) continue
      const t = doc.tables.find((x) => x.id === c.table)!
      const key = valueOf(q.formula, values),
        { lo, hi } = curveSpan(t, c, key)
      const chosen = lo === hi ? [lo] : [lo, hi]
      const points = chosen.map((i) => ({ index: i, x: t.rows[i]![c.x]!, y: t.rows[i]![c.y]! }))
      const sources: LookupRead['sources'] = []
      for (const src of plan.catalog?.links ?? []) {
        if (
          src.kind !== 'curve' ||
          src.target !== c.table ||
          !src.projection?.columns.includes(c.y)
        )
          continue
        for (const i of chosen) {
          const origin = t.rows[i]![src.projection.key]
          if (Number.isSafeInteger(origin))
            sources.push({ table: src.table, row: String(origin), field: src.field })
        }
      }
      out.push({
        table: t.id,
        column: c.y,
        formula: q.id,
        scope,
        key,
        result: values[q.id]!,
        points,
        sources
      })
    }
  }
  if (frame.numerical)
    collect(
      'rule',
      frame.numerical,
      Object.keys(frame.reads).flatMap((k) => plan.simulation?.outputs?.[k] ?? [])
    )
  const process = doc.processes.find((p) => p.id === frame.process?.process)
  if (process && frame.processValues)
    collect('process', frame.processValues, processReferences(process))
  return out
}
/** Summarize the linked chain in dependency order, including table projections. */
export function numericalDependencies(
  plan: EconomyPlan,
  doc: NumericalDocument,
  values: Values,
  keys: string[]
) {
  const wanted = dependencyKeys(doc, keys)
  return [
    ...doc.inputs
      .filter((v) => wanted.has(v.id))
      .map((v) => ({
        id: v.id,
        name: v.name,
        value: values[v.id],
        formula: plan.simulation?.inputs?.[v.id] ?? v.value,
        source: v.source,
        table: undefined as string | undefined
      })),
    ...doc.formulas
      .filter((v) => wanted.has(v.id))
      .map((v) => ({
        id: v.id,
        name: v.name,
        value: values[v.id],
        formula: v.formula,
        source: v.source ?? doc.tables.find((t) => t.id === v.curve?.table)?.source,
        table: v.curve ? v.curve.table + '.' + v.curve.y : undefined
      }))
  ]
}
