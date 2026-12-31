import { BuildKernel, selectLoadout } from './kernel'
import type { BuildDocument, Component, Loadout } from './types'

export interface ActivationStep {
  add: string
  slot?: string
  remove?: string
}
export interface ActivationPath {
  plan: Loadout
  steps: ActivationStep[]
  score: number
  cost: number
  attributes: Record<string, number>
  tiers: { id: string; before: number[]; after: number[] }[]
}
export interface ActivationQuery {
  doc: BuildDocument
  id: string
  threshold: number
  member?: string
}
export interface ActivationReport {
  paths: ActivationPath[]
  truncated: boolean
  checked: number
  blocked: Record<string, number>
}

/** Local changes only. Every returned path is validated by the same kernel as the loadout. */
export function activationPaths({ doc, id, threshold, member }: ActivationQuery): ActivationReport {
  const kernel = new BuildKernel(doc)
  const plan = selectLoadout(doc)
  const base = kernel.resolve(plan)
  const members = kernel.membersFor(id)
  const index = doc.synergies.findIndex((b) => b.id === id)
  const rule = doc.synergies[index]!
  const match = base.matches[index]!
  const report: ActivationReport = { paths: [], checked: 0, truncated: false, blocked: {} }
  const gap = threshold - match.count
  if (gap <= 0 || !rule.tiers.some((t) => t.count === threshold)) return report
  const collection = rule.scope === 'collection'
  const counted = new Set(match.members)
  const locked = new Set(doc.settings.locked)
  const slots = doc.slots.filter((s) => !locked.has(s.id))
  const choices = doc.components.filter(
    (c) =>
      members.has(c.id) &&
      (collection || !c.collectionOnly) &&
      (!counted.has(c.id) || (!collection && rule.duplicates))
  )
  const counts = new Map<string, number>()
  for (const c of base.selected) counts.set(c, (counts.get(c) ?? 0) + 1)
  const steps: ActivationStep[] = []
  const picks = Object.fromEntries(doc.slots.map((s) => [s.id, [...(plan.picks[s.id] ?? [])]]))
  const extra: string[] = []
  const seen = new Set<string>()
  const work =
    1 + doc.attributes.length + doc.synergies.length * (1 + (plan.owned?.length ?? 0) + gap)
  const maxChecks = Math.min(doc.settings.limit, 1500, Math.max(1, Math.floor(2000000 / work)))
  let visits = 0
  function stop() {
    if (++visits > 30000 || report.checked >= maxChecks) report.truncated = true
    return report.truncated
  }
  function blocked(key: string) {
    report.blocked[key] = (report.blocked[key] ?? 0) + 1
  }
  function evaluate() {
    if (!collection) {
      const key = JSON.stringify(Object.values(picks).map((p) => [...p].sort()))
      if (seen.has(key)) return
      seen.add(key)
    }
    report.checked++
    const candidate = {
      ...plan,
      picks,
      ...(collection ? { owned: [...(plan.owned ?? []), ...extra] } : {})
    }
    let resolved
    try {
      resolved = kernel.resolve(candidate, false)
    } catch {
      blocked('invalidFormula')
      return
    }
    if (resolved.issues.length) {
      for (const code of new Set(resolved.issues.map((i) => i.code))) blocked('issue.' + code)
      return
    }
    if (resolved.matches[index]!.count < threshold) return
    report.paths.push({
      plan: {
        ...candidate,
        picks: Object.fromEntries(Object.entries(picks).map(([k, v]) => [k, [...v]]))
      },
      steps: [...steps],
      score: resolved.score,
      cost: resolved.spent,
      attributes: resolved.attributes,
      tiers: resolved.matches.flatMap((m, i) => {
        const before = base.matches[i]!.tiers
        return before.join() === m.tiers.join() ? [] : [{ id: m.id, before, after: m.tiers }]
      })
    })
    const changes = (p: ActivationPath) => p.steps.reduce((n, t) => n + (t.remove ? 2 : 1), 0)
    report.paths.sort((a, b) => changes(a) - changes(b) || b.score - a.score || a.cost - b.cost)
    if (report.paths.length > 5) report.paths.pop()
  }
  if (member && !choices.some((c) => c.id === member)) {
    blocked('issue.limit')
    return report
  }
  if (member) choices.sort((a, b) => Number(b.id === member) - Number(a.id === member))
  if (collection) {
    // Iterative combinations also work for collections with thousands of required items.
    if (gap > choices.length || gap + (plan.owned?.length ?? 0) > 4096) {
      blocked('issue.limit')
      return report
    }
    const indices = Array.from({ length: gap }, (_, i) => i)
    while (!stop()) {
      for (const i of indices) {
        const add = choices[i]!.id
        extra.push(add)
        steps.push({ add })
      }
      evaluate()
      extra.length = steps.length = 0
      let i = gap - 1
      while (i >= 0 && indices[i] === choices.length - gap + i) i--
      if (i < (member ? 1 : 0)) break
      indices[i]!++
      for (let j = i + 1; j < gap; j++) indices[j] = indices[j - 1]! + 1
    }
    return report
  }
  const available = slots.reduce(
    (n, s) => n + s.capacity - picks[s.id]!.filter((k) => members.has(k)).length,
    0
  )
  if (gap > available) {
    blocked('issue.capacity')
    return report
  }
  const protectedIds = new Set<string>()
  function place(c: Component, next: () => void) {
    const count = counts.get(c.id) ?? 0
    if (count >= c.limit) return blocked('issue.limit')
    if (c.collectionOnly) return blocked('issue.slot')
    let possible = false
    const wasProtected = protectedIds.has(c.id)
    protectedIds.add(c.id)
    for (const replacing of [false, true]) {
      for (const s of slots) {
        if (stop()) return
        if (c.slots.length && !c.slots.includes(s.id)) continue
        const list = picks[s.id]!
        if (!replacing && list.length >= s.capacity) continue
        const start = replacing ? 0 : list.length
        const end = replacing ? list.length : list.length + 1
        for (let i = start; i < end; i++) {
          const remove = list[i]
          if (remove && (members.has(remove) || protectedIds.has(remove))) continue
          if (stop()) return
          possible = true
          if (remove) counts.set(remove, counts.get(remove)! - 1)
          list[i] = c.id
          counts.set(c.id, count + 1)
          steps.push({ slot: s.id, add: c.id, remove })
          next()
          steps.pop()
          counts.set(c.id, count)
          if (remove) {
            list[i] = remove
            counts.set(remove, counts.get(remove)! + 1)
          } else list.pop()
        }
      }
    }
    if (!wasProtected) protectedIds.delete(c.id)
    if (!possible) blocked('issue.slot')
  }
  function prerequisites() {
    if (stop()) return
    for (const step of steps) {
      for (const id of kernel.components.get(step.add)!.requires ?? []) {
        if (!counts.get(id)) {
          place(kernel.components.get(id)!, prerequisites)
          return
        }
      }
    }
    evaluate()
  }
  function choose(start: number, remaining: number) {
    if (!remaining) return prerequisites()
    for (let i = start; i < choices.length; i++) {
      if (stop()) return
      const c = choices[i]!
      place(c, () => choose(rule.duplicates ? i : i + 1, remaining - 1))
      if (member && remaining === gap) break
    }
  }
  if (!choices.length || (!rule.duplicates && choices.length < gap)) blocked('issue.limit')
  else choose(0, gap)
  return report
}
