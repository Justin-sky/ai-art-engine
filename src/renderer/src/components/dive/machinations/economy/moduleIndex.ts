import type { EconomyModule, EconomyPlan } from '@shared/gameAssets/economy/model'

export interface ModuleLine {
  node: EconomyModule
  depth: number
  count: number
  descendants: number
}

/** Index rules once per edit. Search must not lose the path to a nested match. */
export function moduleIndex(plan: EconomyPlan) {
  const groups = new Map<string, EconomyModule[]>()
  const text = new Map<string, string[]>()
  const labels = new Map(plan.resources.map((r) => [r.id, [r.name, r.externalId].join(' ')]))
  for (const node of plan.modules) {
    const parent = node.parent ?? ''
    const siblings = groups.get(parent) ?? []
    siblings.push(node)
    groups.set(parent, siblings)
    const words = [node.name, node.id]
    for (const ref of node.references ?? []) words.push(ref.id, ref.name)
    for (const port of node.ports) words.push(port.key, labels.get(port.key) ?? '')
    text.set(node.id, words)
  }
  for (const rule of plan.rules) {
    const words = text.get(rule.module)
    if (!words) continue
    words.push(rule.name, rule.id)
    for (const line of rule.postings) words.push(line.resource, labels.get(line.resource) ?? '')
  }
  const rows: ModuleLine[] = []
  const phrases = new Map<string, string>()
  function visit(node: EconomyModule, depth: number) {
    const direct = groups.get(node.id) ?? []
    const line = { node, depth, count: direct.length, descendants: 0 }
    const start = rows.push(line)
    phrases.set(node.id, text.get(node.id)!.join(' ').toLowerCase())
    for (const child of direct) visit(child, depth + 1)
    line.descendants = rows.length - start
  }
  for (const root of groups.get('') ?? []) visit(root, 0)
  const branches = rows.filter((line) => line.depth && line.count).map((line) => line.node.id)
  function visible(query: string, folded: ReadonlySet<string>) {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!terms.length) {
      const shown: ModuleLine[] = []
      for (let i = 0; i < rows.length; i++) {
        const line = rows[i]!
        shown.push(line)
        if (folded.has(line.node.id)) i += line.descendants
      }
      return shown
    }
    const keep = new Set<string>()
    for (let i = rows.length - 1; i >= 0; i--) {
      const { node } = rows[i]!
      if (!keep.has(node.id) && !terms.every((s) => phrases.get(node.id)!.includes(s))) continue
      keep.add(node.id)
      if (node.parent) keep.add(node.parent)
    }
    return rows.filter(({ node }) => keep.has(node.id))
  }
  return { visible, branches, children: (id: string) => groups.get(id) ?? [] }
}
