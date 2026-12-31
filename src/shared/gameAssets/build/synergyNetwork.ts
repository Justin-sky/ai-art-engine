import type { BuildKernel } from './kernel'
import type { Component, Contribution, Match, ResolvedBuild, Synergy } from './types'

export interface SynergyTarget {
  id: string
  state: 'applied' | 'skipped' | 'inactive'
  changes: Contribution[]
}

/** Keep every possible target visible. Only executed effects illuminate an edge. */
export function synergyTargets(rule: Synergy, changes: Contribution[]) {
  const byId = new Map<string, SynergyTarget>()
  for (const tier of rule.tiers)
    for (const { target } of tier.effects)
      if (!byId.has(target)) byId.set(target, { id: target, state: 'inactive', changes: [] })
  for (const c of changes) {
    if (c.kind !== 'synergy' || c.source !== rule.id) continue
    const row = byId.get(c.target)
    if (!row) continue
    row.changes.push(c)
    if (c.applied) row.state = 'applied'
    else if (row.state !== 'applied') row.state = 'skipped'
  }
  return byId
}

export interface NetworkRule {
  rule: Synergy
  match: Match
  members: ReadonlySet<string>
  targets: Map<string, SynergyTarget>
}

export function networkRules(kernel: BuildKernel, resolved: ResolvedBuild): NetworkRule[] {
  const changes = new Map<string, Contribution[]>()
  for (const c of resolved.changes) {
    if (c.kind !== 'synergy') continue
    if (!changes.has(c.source)) changes.set(c.source, [])
    changes.get(c.source)!.push(c)
  }
  return kernel.doc.synergies.map((rule, i) => ({
    rule,
    match: resolved.matches[i]!,
    members: kernel.membersFor(rule.id),
    targets: synergyTargets(rule, changes.get(rule.id) ?? [])
  }))
}

export interface RuleLink {
  row: NetworkRule
  shared?: string
  target?: string
  conflict?: [string, string]
  requires?: [string, string]
}

/** Index the selected rule's neighbors, never the quadratic product of all rules. */
export function relatedRules(
  focus: NetworkRule,
  rows: NetworkRule[],
  components: ReadonlyMap<string, Component>
) {
  const conflicts = new Map<string, [string, string]>()
  const requires = new Map<string, [string, string]>()
  const collectionOnly = new Set<string>()
  const groups = new Map<string, string[]>()
  if (focus.rule.scope === 'selected') {
    for (const id of focus.members) {
      const c = components.get(id)!
      if (c.collectionOnly) continue
      for (const other of c.excludes ?? []) conflicts.set(other, [id, other])
      for (const other of c.requires ?? []) requires.set(other, [id, other])
      if (c.exclusive) {
        const group = groups.get(c.exclusive) ?? []
        if (group.length < 2) group.push(id)
        groups.set(c.exclusive, group)
      }
    }
    for (const c of components.values()) {
      if (c.collectionOnly) {
        collectionOnly.add(c.id)
        continue
      }
      const peer = c.exclusive && groups.get(c.exclusive)?.find((id) => id !== c.id)
      if (peer) conflicts.set(c.id, [peer, c.id])
      for (const id of c.excludes ?? [])
        if (focus.members.has(id) && !components.get(id)!.collectionOnly)
          conflicts.set(c.id, [id, c.id])
      for (const id of c.requires ?? [])
        if (focus.members.has(id) && !components.get(id)!.collectionOnly)
          requires.set(c.id, [c.id, id])
    }
  }
  const links: RuleLink[] = []
  for (const row of rows) {
    if (row.rule.id === focus.rule.id) continue
    const link: RuleLink = { row }
    const equipped = row.rule.scope === 'selected' && focus.rule.scope === 'selected'
    for (const id of row.members) {
      if (!link.shared && focus.members.has(id)) link.shared = id
      if (equipped && !collectionOnly.has(id)) {
        link.conflict ??= conflicts.get(id)
        link.requires ??= requires.get(id)
      }
      if (
        link.shared &&
        (!equipped || ((!conflicts.size || link.conflict) && (!requires.size || link.requires)))
      )
        break
    }
    for (const id of row.targets.keys()) {
      if (!focus.targets.has(id)) continue
      link.target = id
      break
    }
    if (link.shared || link.target || link.conflict || link.requires) links.push(link)
  }
  return links
}
