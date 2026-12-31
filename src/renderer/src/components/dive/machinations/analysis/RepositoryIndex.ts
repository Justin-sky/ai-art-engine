import type { Inventory, FileStatus } from '@shared/gameAssets/analysis/repository'

export type FactFilter = 'all' | 'candidate' | 'mapped' | 'unmapped' | 'percent'
export type FileFilter = 'all' | 'unresolved' | FileStatus

/** Project inventories are immutable. Build the aggregates once per import; never
 * construct 200,000 Vue proxies or clone source rows when changing the selection. */
export function summarizeInventory(input: Inventory) {
  const statuses: Record<FileStatus, number> = {
    read: 0,
    excluded: 0,
    oversize: 0,
    unsupported: 0,
    limit: 0,
    error: 0
  }
  let unresolved = 0
  const paths = input.files.map((f) => {
    statuses[f.status]++
    unresolved += f.unresolved
    return f.path.toLowerCase()
  })
  const fields = new Map<string, number>()
  let candidates = 0
  for (const fact of input.facts) {
    fields.set(fact.field, (fields.get(fact.field) ?? 0) + 1)
    if (fact.candidate) candidates++
  }
  const top: { field: string; count: number }[] = []
  for (const [field, count] of fields) {
    if (top.length === 8 && count <= top[7]!.count) continue
    top.push({ field, count })
    top.sort((a, b) => b.count - a.count)
    if (top.length > 8) top.pop()
  }
  return { paths, top, fields: fields.size, candidates, unresolved, statuses }
}

export function findFacts(
  input: Inventory,
  paths: string[],
  filter: FactFilter,
  links: ReadonlyMap<number, string[]>,
  query: string,
  file?: number,
  field?: string
) {
  const term = query.trim().toLowerCase()
  const hits: number[] = []
  const files = term ? paths.map((path) => path.includes(term)) : []
  for (let i = 0; i < input.facts.length; i++) {
    const fact = input.facts[i]!
    if (file != null && fact.file !== file) continue
    if (field != null && fact.field !== field) continue
    if (filter === 'candidate' && !fact.candidate) continue
    if (filter === 'mapped' && !links.has(i)) continue
    if (filter === 'unmapped' && links.has(i)) continue
    if (filter === 'percent' && !fact.percent) continue
    if (
      term &&
      !files[fact.file] &&
      !fact.field.toLowerCase().includes(term) &&
      !fact.path.toLowerCase().includes(term) &&
      !String(fact.value).includes(term)
    )
      continue
    hits.push(i)
  }
  return hits
}

/** Histogram over comparable values for a single field. Keep full source precision. */
export function distribution(input: Inventory, hits: readonly number[]) {
  if (!hits.length) return
  let min = Infinity,
    max = -Infinity,
    mean = 0
  for (let i = 0; i < hits.length; i++) {
    const value = input.facts[hits[i]!]!.value
    min = Math.min(value, min)
    max = Math.max(value, max)
    const delta = value - mean
    // Imported JSON can contain finite values whose difference overflows.
    mean = Number.isFinite(delta) ? mean + delta / (i + 1) : mean * (i / (i + 1)) + value / (i + 1)
  }
  const bins = new Array<number>(min === max ? 1 : 12).fill(0)
  const scale = Number.isFinite(max - min) ? 1 : 0.5
  const width = max * scale - min * scale
  for (const i of hits) {
    const v = input.facts[i]!.value
    const index =
      min === max
        ? 0
        : Math.min(11, Math.max(0, Math.floor(((v * scale - min * scale) / width) * 12)))
    bins[index] = bins[index]! + 1
  }
  return { min, max, mean, bins, peak: Math.max(...bins) }
}
