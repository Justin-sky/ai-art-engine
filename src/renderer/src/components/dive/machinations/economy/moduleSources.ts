import {
  amounts,
  rowKey,
  type CatalogLink,
  type CatalogTable
} from '@shared/gameAssets/economy/catalog'

export type ModuleSource = { id: string; keys?: Set<string> }

/** A whole-table binding supersedes any individual rows of the same table.
 * Links to different fields of a row are still a single record. */
export function moduleSources(links: CatalogLink[], id: string): ModuleSource[] {
  const byTable = new Map<string, ModuleSource>()
  for (const link of links) {
    if (link.kind !== 'module' || link.target !== id) continue
    const entry = byTable.get(link.table) ?? { id: link.table, keys: new Set<string>() }
    if (link.row == null) delete entry.keys
    else entry.keys?.add(link.row)
    byTable.set(link.table, entry)
  }
  return [...byTable.values()]
}

export function linkedRows(table: CatalogTable, keys?: Set<string>) {
  return table.rows.flatMap((_, i) => (!keys || keys.has(rowKey(table, i)) ? [i] : []))
}

export function displayCell(t: CatalogTable, i: number, j: number, names: Map<string, string>) {
  const value = t.rows[i]?.[j]
  if (value == null || value === '') return '—'
  const role = t.roles?.[t.columns[j]!]
  if (role === 'resource') return names.get(String(value)) ?? String(value)
  if (role === 'cost' || role === 'grant') {
    const items = amounts(value)
    if (items.length)
      return items.map(({ id, quantity }) => (names.get(id) ?? id) + ' × ' + quantity).join(' + ')
  }
  return String(value)
}

/** Only explicit row links identify a particular record. Table-level dependencies
 * are included in the module filter but must not be attributed to every row. */
export function sourceRules(links: CatalogLink[], sources: ModuleSource[]) {
  const bindings = new Map(sources.map((source) => [source.id, source]))
  const all = new Set<string>()
  const rows = new Map<string, Set<string>>()
  for (const link of links) {
    if (link.kind !== 'rule') continue
    const source = bindings.get(link.table)
    if (!source || (source.keys && (link.row == null || !source.keys.has(link.row)))) continue
    all.add(link.target)
    if (link.row == null || sources.length !== 1) continue
    const ids = rows.get(link.row) ?? new Set<string>()
    ids.add(link.target)
    rows.set(link.row, ids)
  }
  return { all, rows }
}
