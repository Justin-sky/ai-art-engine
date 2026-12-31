import type {
  ArchetypeRecord,
  ArchetypeRow,
  ArchetypeSnapshot,
  BuildDocument,
  BuildReport,
  Loadout
} from './types'

export const maxArchetypes = 64

function classifier(doc: BuildDocument) {
  const rules = doc.archetypes ?? []
  const components = new Map(doc.components.map((c) => [c.id, c.tags]))
  // A component can appear in many saved loadouts. Check its tags against the rules only once.
  const cache = new Map<string, string[]>()
  function matches(id: string) {
    const old = cache.get(id)
    if (old) return old
    const tags = new Set(components.get(id))
    const hits = rules
      .filter((a) =>
        a.match === 'all'
          ? a.tags.length > 0 && a.tags.every((t) => tags.has(t))
          : a.tags.some((t) => tags.has(t))
      )
      .map((a) => a.id)
    cache.set(id, hits)
    return hits
  }
  return (loadout: Loadout) => {
    const counts = new Map<string, number>()
    for (const id of new Set(Object.values(loadout.picks).flat()))
      for (const key of matches(id)) counts.set(key, (counts.get(key) ?? 0) + 1)
    const candidates = rules.filter((r) => (counts.get(r.id) ?? 0) >= r.min)
    const manual = rules.find((a) => a.id === loadout.archetype)
    const rule = manual ?? candidates[0]
    const assignment = rule ? { id: rule.id, name: rule.name, manual: !!manual } : undefined
    return { loadout, assignment, candidates, counts }
  }
}

export function classifyLoadout(doc: BuildDocument, loadout: Loadout) {
  if (!doc.archetypes?.length) return undefined
  return classifier(doc)(loadout).assignment
}

export function classifyLoadouts(doc: BuildDocument) {
  return doc.loadouts.map(classifier(doc))
}

function totals(): ArchetypeRecord {
  return { wins: 0, draws: 0, losses: 0, games: 0 }
}
function add(target: ArchetypeRecord, cell: ArchetypeRecord) {
  target.games += cell.games
  target.wins += cell.wins
  target.draws += cell.draws
  target.losses += cell.losses
  target.points = (target.wins + target.draws / 2) / target.games
}

/** A directional matrix cell already contains both seat orders. Never add its mirror twice. */
export function analyzeArchetypes(
  doc: BuildDocument,
  report?: Pick<BuildReport, 'loadouts' | 'matrix'>,
  assignments = classifyLoadouts(doc)
): ArchetypeSnapshot {
  const groups = new Map<string, ArchetypeRow>()
  for (const { id, name } of doc.archetypes ?? [])
    groups.set(id, { id, name, members: [], valid: [], opponents: [], ...totals() })
  const scores = new Map(
    report?.loadouts.filter((r) => !r.issues.length).map((r) => [r.id, r.score])
  )
  const unassigned: string[] = []
  const valid = new Map<string, ArchetypeRow>()
  for (const { loadout, assignment } of assignments) {
    const group = assignment && groups.get(assignment.id)
    if (!group) {
      unassigned.push(loadout.id)
      continue
    }
    group.members.push(loadout.id)
    if (scores.has(loadout.id)) {
      group.valid.push(loadout.id)
      valid.set(loadout.id, group)
    }
  }
  const pairs = new Map<string, ArchetypeRecord>()
  for (const cell of report?.matrix ?? []) {
    const a = valid.get(cell.row)
    const b = valid.get(cell.column)
    if (!a || !b || a === b || !cell.games) continue
    const key = a.id + '/' + b.id
    let pair = pairs.get(key)
    if (!pair) {
      const record = { id: b.id, ...totals() }
      a.opponents.push(record)
      pair = record
      pairs.set(key, pair)
    }
    add(pair, cell)
    add(a, cell)
  }
  const rows = [...groups.values()]
  for (const r of rows) {
    if (r.valid.length)
      r.meanScore = r.valid.reduce((n, id) => n + scores.get(id)! / r.valid.length, 0)
    r.opponents.sort((a, b) => b.points! - a.points!)
  }
  return { revision: doc.revision, rows, unassigned }
}

/** A different sample or a different seed can masquerade as a tuning improvement. */
export function comparableArchetypes(current: BuildReport, baseline: BuildReport) {
  if (
    !current.archetypes ||
    !baseline.archetypes ||
    !current.matrix.length ||
    !baseline.matrix.length
  )
    return false
  if (current.runs !== baseline.runs || current.seed !== baseline.seed) return false
  const membership = (s: ArchetypeSnapshot) =>
    s.rows
      .flatMap((r) => r.valid.map((id) => r.id + '/' + id))
      .sort()
      .join(',')
  return membership(current.archetypes) === membership(baseline.archetypes)
}
