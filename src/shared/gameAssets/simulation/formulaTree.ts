import { parseMxExpression, evaluateMxExpression, createMxRng } from '../machinationsV2'
import { expression, NumericalKernel, valueOf, type Values } from './numeric'
import type { NumericalDocument, NumberProcess } from './types'

export type Term = NonNullable<ReturnType<typeof parseMxExpression>>
export type FormulaVariable = { id: string; name: string; value: number }

export function children(term: Term): Term[] {
  switch (term.t) {
    case 'arr':
      return term.items
    case 'idx':
      return [term.target, ...term.indices]
    case 'un':
      return [term.a]
    case 'bin':
      return [term.a, term.b]
    case 'tern':
      return [term.cond, term.a, term.b]
    case 'call':
      return term.args
    default:
      return []
  }
}
// The expression grammar accepts plain decimal numbers only.
export function decimal(n: number) {
  if (!Number.isFinite(n)) throw new Error('Non-finite constant')
  const [m, e] = String(Math.abs(n)).split('e')
  if (!e) return String(n)
  const digits = m!.replace('.', '')
  const at = Number(e) + 1
  return (
    (n < 0 ? '-' : '') +
    (at <= 0
      ? '0.' + '0'.repeat(-at) + digits
      : at >= digits.length
        ? digits + '0'.repeat(at - digits.length)
        : digits.slice(0, at) + '.' + digits.slice(at))
  )
}
export function formulaText(t: Term): string {
  const args = children(t).map(formulaText)
  switch (t.t) {
    case 'num':
      return decimal(t.v)
    case 'id':
      return t.name
    case 'dice':
      return t.count + 'D' + t.sides
    case 'arr':
      return '[' + args.join(',') + ']'
    case 'idx':
      return args[0] + '[' + args.slice(1).join(',') + ']'
    case 'un':
      return t.op + '(' + args[0] + ')'
    case 'bin':
      return '(' + args[0] + t.op + args[1] + ')'
    case 'tern':
      return '(' + args[0] + '?' + args[1] + ':' + args[2] + ')'
    case 'call':
      return t.fn + '(' + args.join(',') + ')'
  }
}
export function withTerms(t: Term, args: Term[]): Term {
  switch (t.t) {
    case 'arr':
      return { ...t, items: args }
    case 'idx':
      return { ...t, target: args[0]!, indices: args.slice(1) }
    case 'un':
      return { ...t, a: args[0]! }
    case 'bin':
      return { ...t, a: args[0]!, b: args[1]! }
    case 'tern':
      return { ...t, cond: args[0]!, a: args[1]!, b: args[2]! }
    case 'call':
      return { ...t, args }
    default:
      return t
  }
}
/** Never mutate a cached parser node. */
export function replaceTerm(root: Term, path: number[], next: Term): Term {
  if (!path.length) return next
  const i = path[0]!,
    args = children(root).slice()
  if (!args[i]) throw new Error('Invalid term path')
  args[i] = replaceTerm(args[i]!, path.slice(1), next)
  return withTerms(root, args)
}
export function inspectFormula(src: string, vars: Values, random = false, seed = 2026, offset = 0) {
  const trace = new Map<Readonly<Term>, number>()
  const root = src.length <= 512 ? parseMxExpression(src) : null
  try {
    expression(src, new Set(Object.keys(vars)), 'ƒ', random)
    const rng = createMxRng(seed)
    for (let i = 0; i < offset; i++) rng()
    const value = evaluateMxExpression(src, { vars, rng, observe: (n, v) => trace.set(n, v) }, NaN)
    if (!Number.isFinite(value)) throw new Error('Non-finite result')
    if (root) trace.set(root, value)
    return { root, value, trace, error: '' }
  } catch (err) {
    return {
      root,
      value: undefined,
      trace,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}
/** Evaluate only the already-defined prefix. A broken expression must still be editable. */
export function formulaPreview(
  doc: NumericalDocument,
  index?: number,
  p?: NumberProcess,
  local?: number,
  step?: number,
  assignment?: string
) {
  const formulas = doc.formulas.slice(0, index ?? doc.formulas.length)
  const prefix = p
    ? {
        ...p,
        locals: p.locals.slice(0, local ?? p.locals.length),
        steps: p.steps.slice(0, local != null ? 0 : (step ?? p.steps.length)),
        until: 1,
        success: 1,
        maxIterations: 1
      }
    : undefined
  const kernel = new NumericalKernel({
    ...doc,
    formulas,
    runs: 1,
    processes: prefix ? [prefix] : []
  })
  const vars = kernel.evaluate()
  let seed = doc.seed,
    offset = 0,
    inactive = false
  if (prefix) {
    let stream = doc.seed | 0
    for (const c of prefix.id) stream = Math.imul(stream ^ c.charCodeAt(0), 16777619)
    seed = stream >>> 0
    const next = createMxRng(seed)
    const rng = () => {
      offset++
      return next()
    }
    Object.assign(vars, kernel.run(prefix.id, vars, rng).values, {
      iteration: local == null ? 1 : 0
    })
    const owner = step == null ? undefined : p?.steps[step]
    if (assignment && owner) {
      inactive = owner.when != null && !valueOf(owner.when, vars, rng)
      // Writes in a step are simultaneous. Advance the stream without applying sibling writes.
      if (!inactive)
        for (const [key, expr] of Object.entries(owner.set)) {
          if (key === assignment) break
          valueOf(expr, vars, rng)
        }
    }
  }
  const variables: FormulaVariable[] = [
    ...doc.inputs,
    ...formulas,
    ...(prefix ? [{ id: 'iteration', name: 'iteration' }, ...prefix.locals] : [])
  ].map((q) => ({ id: q.id, name: q.name, value: vars[q.id]! }))
  return { variables, seed, offset, inactive }
}
export function formulaScope(
  doc: NumericalDocument,
  index?: number,
  p?: NumberProcess,
  local?: number,
  step?: number
) {
  return formulaPreview(doc, index, p, local, step).variables
}
