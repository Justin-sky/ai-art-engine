import { validateMxFormula } from '@shared/gameAssets/machinationsV2'
import type { ProcessResult } from '@shared/gameAssets/simulation/numeric'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'

export interface DependencyNode {
  key: string
  name: string
  kind: 'inputs' | 'tables' | 'formulas' | 'missing'
  index: number
  level: number
  parents: string[]
  users: string[]
}

/** Static dependencies include unchosen branches. Table and variable IDs live in separate namespaces. */
export function formulaDependencies(doc: NumericalDocument) {
  const nodes = new Map<string, DependencyNode>()
  const add = (kind: DependencyNode['kind'], index: number, key: string, name: string) => {
    const node: DependencyNode = { key, kind, index, name, level: 0, parents: [], users: [] }
    nodes.set(key, node)
    return node
  }
  doc.inputs.forEach((q, i) => add('inputs', i, q.id, q.name))
  doc.tables.forEach((q, i) => add('tables', i, '@' + q.id, q.name))
  doc.formulas.forEach((q, i) => add('formulas', i, q.id, q.name))
  let count = 0
  for (const q of doc.formulas) {
    const target = nodes.get(q.id)!
    const keys =
      typeof q.formula === 'string' && q.formula.length <= 512
        ? validateMxFormula(q.formula, 'register', true).referencedVars
        : []
    if (q.curve) keys.push('@' + q.curve.table)
    for (const key of keys) {
      const source = nodes.get(key) ?? add('missing', -1, key, key)
      source.users.push(q.id)
      target.parents.push(key)
      target.level = Math.max(target.level, source.level + 1)
      count++
    }
  }
  return { nodes, count }
}

/** Keep dense models navigable without rendering every edge on each selection. */
export function dependencyLayout(
  graph: ReturnType<typeof formulaDependencies>,
  focus: DependencyNode
) {
  const local = graph.nodes.size > 96 || graph.count > 240
  const related = new Set([...focus.parents, focus.key, ...focus.users])
  const levels = new Map<number, DependencyNode[]>()
  for (const q of graph.nodes.values()) {
    if (local && !related.has(q.key)) continue
    const level = local ? (q.key === focus.key ? 1 : q.level < focus.level ? 0 : 2) : q.level
    if (!levels.has(level)) levels.set(level, [])
    levels.get(level)!.push(q)
  }
  const rows = Math.max(1, ...[...levels.values()].map((col) => col.length))
  const positions = new Map<string, { node: DependencyNode; x: number; y: number }>()
  const columns = [...levels.keys()].sort((a, b) => a - b)
  columns.forEach((level, i) => {
    const col = levels.get(level)!
    col.forEach((node, j) =>
      positions.set(node.key, {
        node,
        x: 20 + 244 * i,
        y: 40 + (j + (rows - col.length) / 2) * 108
      })
    )
  })
  const wires: { path: string; active: boolean }[] = []
  for (const to of positions.values()) {
    for (const key of to.node.parents) {
      const from = positions.get(key)
      if (!from) continue
      const active = key === focus.key || to.node.key === focus.key
      if (local && !active) continue
      const x = from.x + 178,
        y = from.y + 40,
        end = to.x - 5,
        y2 = to.y + 40
      const path =
        end - x > 100
          ? 'M' + x + ' ' + y + 'h20 V18 H' + (end - 20) + ' V' + y2 + 'h20'
          : 'M' +
            x +
            ' ' +
            y +
            ' C' +
            (x + 32) +
            ' ' +
            y +
            ' ' +
            (end - 32) +
            ' ' +
            y2 +
            ' ' +
            end +
            ' ' +
            y2
      wires.push({ path, active })
    }
  }
  wires.sort((a, b) => +a.active - +b.active)
  return {
    positions,
    wires,
    related,
    local,
    width: 244 * columns.length - 26,
    height: rows * 108 + 30
  }
}

/** A step reads the state prior to all its writes, including those occurring earlier in the same object. */
export function replayState(result: ProcessResult, position: number) {
  const before = { ...result.initial }
  for (let i = 0; i < position && i < result.trace.length; i++)
    Object.assign(before, result.trace[i]!.values)
  const frame = result.trace[position]
  return { before, after: { ...before, ...frame?.values }, frame }
}
