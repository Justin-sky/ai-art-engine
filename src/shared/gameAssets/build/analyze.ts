import { createMxRng } from '../machinationsV2'
import { NumericalKernel, ensure, valueOf } from '../simulation/numeric'
import type { NumericalDocument } from '../simulation/types'
import { BuildKernel, mapBuildInputs, selectLoadout, validateBindings } from './kernel'
import { analyzeArchetypes } from './archetypes'
import type {
  BuildDocument,
  BuildReport,
  Candidate,
  DuelCell,
  DuelTrace,
  Finding,
  ResolvedBuild,
  SearchResult
} from './types'

export type Progress = (phase: 'search' | 'matrix', done: number, total: number) => void
export interface BuildOptions {
  numerical?: NumericalDocument
  search?: boolean
  matrix?: boolean
  progress?: Progress
}
/** Lexicographic multiset enumeration. A partial frontier is explicitly marked, never called exhaustive. */
export function searchBuilds(kernel: BuildKernel, progress?: Progress): SearchResult {
  const d = kernel.doc,
    active = selectLoadout(d),
    { top, limit, locked = [] } = d.settings
  const picks: Record<string, string[]> = {}
  const result: SearchResult = {
    checked: 0,
    valid: 0,
    invalid: 0,
    truncated: false,
    rejected: {},
    best: [],
    common: [],
    reached: {}
  }
  const slots = d.slots.map((s) => ({
    slot: s,
    items: locked.includes(s.id)
      ? []
      : d.components.filter((c) => !c.collectionOnly && (!c.slots.length || c.slots.includes(s.id)))
  }))
  let visits = 0,
    work = 0
  const weight =
    1 +
    d.attributes.length +
    d.synergies.length * (1 + (active.owned?.length ?? 0)) +
    d.slots.reduce((n, s) => n + s.capacity, 0)
  const snapshot = () => Object.fromEntries(Object.entries(picks).map(([k, v]) => [k, [...v]]))
  const rank = (a: Candidate, b: Candidate) => b.score - a.score || a.spent - b.spent
  function check() {
    if (result.checked >= limit || (work += weight) > 30000000) {
      result.truncated = true
      return
    }
    const r = kernel.resolve({ ...active, picks }, false)
    result.checked++
    if (result.checked % 128 === 0) progress?.('search', result.checked, limit)
    if (r.issues.length) {
      result.invalid++
      for (const code of new Set(r.issues.map((i) => i.code)))
        result.rejected[code] = (result.rejected[code] ?? 0) + 1
      return
    }
    result.valid++
    for (const m of r.matches)
      if (m.tiers.length) result.reached[m.id] = Math.max(result.reached[m.id] ?? 0, m.count)
    const next = { score: r.score, spent: r.spent, picks }
    if (!result.worst || rank(next, result.worst) > 0) result.worst = { ...next, picks: snapshot() }
    if (result.best.length < top || rank(next, result.best.at(-1)!) < 0) {
      result.best.push({ ...next, picks: snapshot() })
      result.best.sort(rank)
      if (result.best.length > top) result.best.pop()
    }
  }
  function visit(i: number) {
    if (result.truncated) return
    if (++visits > 2000000) {
      result.truncated = true
      return
    }
    if (i === slots.length) {
      check()
      return
    }
    const { slot, items } = slots[i]!
    if (locked.includes(slot.id)) {
      picks[slot.id] = active.picks[slot.id] ?? []
      visit(i + 1)
      return
    }
    const bucket: string[] = []
    picks[slot.id] = bucket
    function choose(start: number, n: number) {
      if (++visits > 2000000) {
        result.truncated = true
        return
      }
      if (n === 0) {
        visit(i + 1)
        return
      }
      for (let j = start; j < items.length && !result.truncated; j++) {
        const c = items[j]!
        bucket.push(c.id)
        choose(c.limit === 1 ? j + 1 : j, n - 1)
        bucket.pop()
      }
    }
    for (let n = slot.min; n <= slot.capacity && !result.truncated; n++) choose(0, n)
  }
  visit(0)
  const picked = new Map<string, number>()
  for (const p of result.best)
    for (const id of new Set(
      Object.entries(p.picks).flatMap(([k, v]) => (locked.includes(k) ? [] : v))
    ))
      picked.set(id, (picked.get(id) ?? 0) + 1)
  result.common = Array.from(picked, ([id, n]) => ({ id, rate: n / result.best.length })).sort(
    (a, b) => b.rate - a.rate
  )
  progress?.('search', result.checked, result.checked)
  return result
}

function requireValid(row: ResolvedBuild) {
  ensure(!row.issues.length, 'Invalid loadout: ' + row.id + ' ' + row.issues[0]?.code)
}
function duelRunner(d: BuildDocument, kernel: NumericalKernel, a: ResolvedBuild, b: ResolvedBuild) {
  const process = d.bindings.process
  ensure(process, 'Select a numerical process')
  requireValid(a)
  requireValid(b)
  const inputs = kernel.evaluate(mapBuildInputs(d, a, b))
  return (seed: number, limit = 0): DuelTrace => {
    const result = kernel.run(process, inputs, createMxRng(seed), limit)
    const draw =
      d.bindings.draw != null &&
      !!valueOf(
        d.bindings.draw,
        Object.assign(Object.create(inputs), result.values, { iteration: result.iterations })
      )
    return { seed, inputs, result, draw }
  }
}
export function traceDuel(
  doc: BuildDocument,
  n: NumericalDocument,
  row: string,
  column: string,
  seed = doc.settings.seed
) {
  const k = new BuildKernel(doc)
  const numerical = new NumericalKernel(n)
  validateBindings(doc, n)
  ensure(Number.isSafeInteger(seed), 'Invalid seed')
  return duelRunner(
    doc,
    numerical,
    k.resolve(selectLoadout(doc, row)),
    k.resolve(selectLoadout(doc, column))
  )(seed >>> 0, 1500)
}
export function compareLoadouts(
  d: BuildDocument,
  n: NumericalDocument,
  rows: ResolvedBuild[],
  progress?: Progress,
  firstTrace?: (trace: DuelTrace) => void
) {
  const kernel = new NumericalKernel(n)
  validateBindings(d, n)
  const { runs, seed } = d.settings
  const p = kernel.processes.get(d.bindings.process ?? '')
  ensure(p, 'Select a numerical process')
  ensure(
    Object.keys(d.bindings.self).length && Object.keys(d.bindings.other).length,
    'Bind both sides of the comparison'
  )
  const all = rows.filter((r) => !r.issues.length)
  const total = all.length * (all.length - 1) * runs
  const cost =
    p.locals.length +
    p.maxIterations * (1 + p.steps.reduce((v, s) => v + 1 + Object.keys(s.set).length, 0))
  ensure(total * cost <= 160000000, 'Matrix work limit exceeded. Reduce runs, steps or loadouts.')
  const matrix: DuelCell[] = []
  let count = 0
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i]!,
        b = all[j]!
      const pair = [duelRunner(d, kernel, a, b), duelRunner(d, kernel, b, a)]
      let wins = 0,
        draws = 0,
        timeouts = 0,
        steps = 0
      for (let r = 0; r < runs; r++) {
        // Reuse the random stream on the other side and in every later tuning pass.
        const key = ((seed >>> 0) + Math.imul(r, 7919)) >>> 0
        for (let side = 0; side < 2; side++) {
          const capture = firstTrace && !count
          const trial = pair[side]!(key, capture ? 1500 : 0)
          if (capture) firstTrace(trial)
          const { result, draw } = trial
          steps += result.iterations
          if (!result.stopped) timeouts++
          if (draw) draws++
          else if (result.success === (side === 0)) wins++
          if (++count % 64 === 0) progress?.('matrix', count, total)
        }
      }
      const games = runs * 2,
        losses = games - wins - draws
      function cell(row: string, column: string, w: number, l: number): DuelCell {
        return {
          row,
          column,
          wins: w,
          losses: l,
          draws,
          games,
          timeouts,
          meanSteps: steps / games,
          rate: w / games,
          points: (w + draws / 2) / games
        }
      }
      matrix.push(cell(a.id, b.id, wins, losses), cell(b.id, a.id, losses, wins))
    }
  progress?.('matrix', total, total)
  return matrix
}

/** Sample the exact first seat of the same mirrored trials used for matrix win rates. */
export function measureImpact(doc: BuildDocument, numerical: NumericalDocument, opponent: string) {
  ensure(opponent !== doc.active, 'Select a different opponent')
  const kernel = new BuildKernel(doc)
  const row = kernel.resolve(selectLoadout(doc), false)
  const column = kernel.resolve(selectLoadout(doc, opponent), false)
  requireValid(row)
  requireValid(column)
  let trace!: DuelTrace
  const [cell] = compareLoadouts(doc, numerical, [row, column], undefined, (sample) => {
    trace = sample
  })
  ensure(cell && trace, 'Missing matchup sample')
  return { cell, trace }
}
export type ImpactSample = ReturnType<typeof measureImpact>
export function analyzeBuild(doc: BuildDocument, options: BuildOptions = {}): BuildReport {
  const kernel = new BuildKernel(doc)
  const loadouts = doc.loadouts.map((l) => kernel.resolve(l))
  const active = loadouts.find((r) => r.id === doc.active)!
  const { seed, runs, alertFactor, alertRate } = doc.settings
  const findings: Finding[] = []
  const n = options.numerical
  if (n) validateBindings(doc, n)
  const search = options.search === false ? undefined : searchBuilds(kernel, options.progress)
  const matrix =
    options.matrix !== false && n && doc.bindings.process
      ? compareLoadouts(doc, n, loadouts, options.progress)
      : []
  if (options.matrix !== false && doc.bindings.process && !n)
    findings.push({ code: 'unlinked', id: doc.bindings.process })
  const seen = new Map<string, string>()
  for (const row of loadouts) {
    if (row.issues.length) {
      findings.push({ code: 'invalid', id: row.id, value: row.issues.length })
      continue
    }
    const stats = JSON.stringify(row.attributes)
    if (seen.has(stats)) findings.push({ code: 'duplicate', id: row.id, detail: seen.get(stats) })
    else seen.set(stats, row.id)
    for (const c of row.changes)
      if (c.kind === 'bound')
        findings.push({ code: 'bound', id: row.id, detail: c.target, value: c.before })
    for (const q of doc.attributes) {
      const factor = Math.abs(row.attributes[q.id]! / q.value)
      if (q.value !== 0 && factor > alertFactor)
        findings.push({ code: 'amplified', id: row.id, detail: q.id, value: factor })
    }
    const cells = matrix.filter((v) => v.row === row.id)
    if (cells.length) {
      const avg = cells.reduce((s, v) => s + v.points, 0) / cells.length
      if (avg >= alertRate || avg <= 1 - alertRate)
        findings.push({ code: avg >= alertRate ? 'dominant' : 'weak', id: row.id, value: avg })
      const draws = cells.reduce((s, v) => s + v.draws / v.games, 0) / cells.length
      if (draws >= 0.5) findings.push({ code: 'draws', id: row.id, value: draws })
      const timeouts = cells.reduce((s, v) => s + v.timeouts, 0)
      if (timeouts) findings.push({ code: 'timeout', id: row.id, value: timeouts })
    }
  }
  for (const cell of matrix)
    if (cell.row < cell.column && cell.draws / cell.games >= 0.5)
      findings.push({
        code: 'stalemate',
        id: cell.row,
        detail: cell.column,
        value: cell.draws / cell.games
      })
  if (search) {
    if (search.truncated) findings.push({ code: 'capped', id: doc.id, value: search.checked })
    if (!search.valid) findings.push({ code: 'empty', id: doc.id })
    if (search.valid > 1 && search.best[0]!.score === search.worst!.score)
      findings.push({ code: 'flat', id: doc.id, value: search.worst!.score })
    else if (search.best.length >= 3 && search.valid > search.best.length)
      for (const item of search.common)
        if (item.rate >= alertRate) findings.push({ code: 'common', id: item.id, value: item.rate })
    if (!search.truncated && search.valid)
      for (const b of doc.synergies) {
        const count = search.reached[b.id] ?? 0
        if (b.tiers.some((t) => t.count > count))
          findings.push({
            code: 'inactive',
            id: b.id,
            value: b.tiers.find((t) => t.count > count)!.count
          })
      }
  }
  const report: BuildReport = { active, loadouts, findings, matrix, search, seed, runs }
  if (doc.archetypes?.length) report.archetypes = analyzeArchetypes(doc, report)
  return report
}
