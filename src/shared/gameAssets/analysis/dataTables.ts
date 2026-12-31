import type { Inventory, NumericFact } from './repository'
import type { NumericTable } from '../simulation/types'
import { isKey } from '../simulation/numeric'

// Preserve row identity and only promote rectangular blocks. Missing cells never become zeros.
function coordinates(v: NumericFact) {
  const csv = v.path.match(/^\[(\d+),(\d+)\]\//)
  if (csv) return ['csv', csv[1]!, csv[2]!]
  const sheet = v.path.match(/^(.*)!([A-Z]+)(\d+)\//)
  if (sheet) return [sheet[1]!, sheet[3]!, sheet[2]!]
  const arr = v.path.match(/^(.*)\[(\d+)\](\/.*)?$/)
  if (arr) return [arr[1]!, arr[2]!, arr[3] ?? 'value']
  return undefined
}
export function extractTables(a: Inventory) {
  const tables: NumericTable[] = []
  const blocks = new Map<
    string,
    { file: number; path: string; rows: Map<string, Map<string, NumericFact>> }
  >()
  for (const v of a.facts) {
    if (v.candidate) continue
    const coords = coordinates(v)
    if (!coords) continue
    const [path, row, col] = coords as [string, string, string]
    const id = v.file + '#' + path
    if (!blocks.has(id)) {
      if (blocks.size >= 2000) continue
      blocks.set(id, { file: v.file, path, rows: new Map() })
    }
    const block = blocks.get(id)!
    if (!block.rows.has(row)) block.rows.set(row, new Map())
    block.rows.get(row)!.set(col, v)
  }
  for (const { file, path, rows } of blocks.values()) {
    if (tables.length >= 200) break
    if (rows.size < 2 || rows.size > 50000) continue
    const lines = Array.from(rows.values())
    const first = lines[0]!
    const all = Array.from(first.keys())
    if (
      !all.length ||
      all.length > 128 ||
      !lines.every((r) => r.size === all.length && all.every((key) => r.has(key)))
    )
      continue
    const used = new Set<string>()
    const source = a.files[file]!.path + ' · ' + path
    const columns = all.map((key, i) => {
      const field = first.get(key)!.field
      let id = isKey(field) ? field : 'c' + (i + 1)
      while (used.has(id)) id = 'x' + id.slice(0, 65) + '_' + (i + 1)
      used.add(id)
      return { id, name: field.trim() || id, evidence: 'configured' as const, source }
    })
    tables.push({
      id: 'source' + (tables.length + 1),
      name: source,
      source,
      evidence: 'configured',
      columns,
      rows: lines.map((line) =>
        Object.fromEntries(all.map((key, i) => [columns[i]!.id, line.get(key)!.value]))
      )
    })
  }
  return tables
}
