import type { EconomyPlan, Posting } from './model'
import { blankNumerical, assertNumerical, ensure, isKey } from '../simulation/numeric'

/** Scalar cells keep identifiers and compound strings lossless, without forcing large source
 * tables into the simulation workspace. Only explicit projections become executable. */
export type Cell = string | number | boolean | null
export type DataRole =
  | 'value'
  | 'key'
  | 'name'
  | 'cost'
  | 'grant'
  | 'weight'
  | 'limit'
  | 'condition'
  | 'resource'
  | 'text'
export interface CatalogTable {
  id: string
  title: string
  group: string
  source?: string
  description?: string
  columns: string[]
  roles?: Record<string, DataRole>
  rows: Cell[][]
}
export interface DataCatalog {
  schema: 'catalog@1'
  id: string
  revision: string
  title: string
  tables: CatalogTable[]
  /** The table and columns containing external resource IDs and display labels. */
  resources?: { table: string; key: string; name: string }
}
export interface CatalogLink {
  table: string
  field: string
  /** Explicit source key, or an indexed range described in the column label. */
  row?: string
  /** Projected table columns that supply the value and original primary key.
   * The latter can be a foreign key for a joined projection. */
  projection?: { key: string; columns: string[] }
  kind: 'parameter' | 'rule' | 'resource' | 'curve' | 'input' | 'module' | 'state' | 'drop'
  target: string
  note?: string
}
export interface CatalogRef {
  id: string
  revision: string
  title: string
  links: CatalogLink[]
  /** Optional portable copy. Ordinary references keep using the local library. */
  embedded?: DataCatalog
}
export const catalogKey = (x: Pick<DataCatalog, 'id' | 'revision'>) =>
  JSON.stringify([x.id, x.revision])
export const reference = (c: DataCatalog): CatalogRef => ({
  id: c.id,
  title: c.title,
  revision: c.revision,
  links: []
})
const label = (x: unknown) => typeof x === 'string' && !!x.trim() && x.length <= 512
const roles = new Set([
  'value',
  'key',
  'name',
  'cost',
  'grant',
  'weight',
  'limit',
  'condition',
  'resource',
  'text'
])
const linkKinds = new Set([
  'parameter',
  'rule',
  'resource',
  'curve',
  'input',
  'module',
  'state',
  'drop'
])
function meta(c: DataCatalog | CatalogRef) {
  ensure(c && isKey(c.id) && label(c.title) && label(c.revision), 'Invalid catalog identity')
}
export function embeddedCatalog(ref: CatalogRef): DataCatalog | undefined {
  if (ref.embedded === undefined) return undefined
  const value = parseCatalog(ref.embedded)
  ensure(catalogKey(value) === catalogKey(ref), 'Embedded catalog does not match its reference')
  return value
}
export function assertReference(ref: CatalogRef) {
  meta(ref)
  embeddedCatalog(ref)
  ensure(Array.isArray(ref.links) && ref.links.length <= 25000, 'Invalid catalog links')
  for (const v of ref.links)
    ensure(
      v &&
        label(v.table) &&
        label(v.field) &&
        linkKinds.has(v.kind) &&
        label(v.target) &&
        (v.row === undefined || label(v.row)) &&
        (v.projection === undefined ||
          (v.kind === 'curve' &&
            v.row === undefined &&
            v.projection &&
            isKey(v.projection.key) &&
            Array.isArray(v.projection.columns) &&
            v.projection.columns.length > 0 &&
            v.projection.columns.length <= 128 &&
            v.projection.columns.every(isKey))) &&
        (v.note === undefined || label(v.note)),
      'Invalid catalog link'
    )
}
export function parseCatalog(raw: unknown): DataCatalog {
  const c: DataCatalog = typeof raw === 'string' ? JSON.parse(raw) : (raw as DataCatalog)
  ensure(
    c?.schema === 'catalog@1' &&
      Array.isArray(c.tables) &&
      c.tables.length > 0 &&
      c.tables.length <= 2000,
    'Expected catalog@1 with tables'
  )
  meta(c)
  const ids = new Set<string>()
  let cells = 0
  for (const t of c.tables) {
    ensure(
      t && label(t.id) && !ids.has(t.id) && label(t.title) && label(t.group),
      'Invalid or duplicate table'
    )
    ids.add(t.id)
    ensure(
      Array.isArray(t.columns) &&
        t.columns.length > 0 &&
        t.columns.length <= 1024 &&
        new Set(t.columns).size === t.columns.length &&
        t.columns.every(label),
      t.id + ': invalid columns'
    )
    ensure(
      t.roles == null ||
        (typeof t.roles === 'object' &&
          !Array.isArray(t.roles) &&
          Object.entries(t.roles).every(([k, v]) => t.columns.includes(k) && roles.has(v))),
      t.id + ': invalid column roles'
    )
    ensure(Array.isArray(t.rows), t.id + ': missing rows')
    cells += t.columns.length * t.rows.length
    ensure(cells <= 20000000, 'Catalog too large')
    for (const r of t.rows)
      ensure(
        Array.isArray(r) &&
          r.length === t.columns.length &&
          r.every(
            (v) =>
              v === null || typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)
          ),
        t.id + ': invalid row'
      )
  }
  if (c.resources) {
    const d = c.resources,
      t = c.tables.find((t) => t.id === d.table)
    ensure(
      t && t.columns.includes(d.key) && t.columns.includes(d.name),
      'Unknown resource dictionary'
    )
  }
  return c
}
export function dictionary(c: DataCatalog) {
  const d = c.resources,
    t = d && c.tables.find((t) => t.id === d.table)
  const out = new Map<string, string>()
  if (d && t) {
    const id = t.columns.indexOf(d.key),
      name = t.columns.indexOf(d.name)
    for (const r of t.rows) if (r[id] != null) out.set(String(r[id]), String(r[name] ?? r[id]))
  }
  return out
}
export const cellNumber = (v: Cell | undefined) => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (
    typeof v === 'string' &&
    /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(v.trim()) &&
    Number.isFinite(Number(v))
  )
    return Number(v)
  return undefined
}
/** Exact list of id=amount terms. Never guess prices, choice branches or probability syntax. */
export function amounts(value: Cell | undefined) {
  if (typeof value !== 'string' || !value.trim()) return []
  const out: { id: string; quantity: number }[] = []
  for (const item of value.split('|')) {
    const m = /^([\w.:-]+)=(\d+(?:\.\d{1,6})?)$/.exec(item.trim())
    if (!m || Number(m[2]) <= 0 || !Number.isSafeInteger(Number(m[2]!.replace('.', '')))) return []
    out.push({ id: m[1]!, quantity: Number(m[2]) })
  }
  return out
}
export function rowKey(t: CatalogTable, i: number) {
  const j = t.columns.findIndex((c) => t.roles?.[c] === 'key')
  return String((j < 0 ? undefined : t.rows[i]?.[j]) ?? i + 1)
}
export function sourceLabel(c: DataCatalog, t: CatalogTable, row: number, field: string) {
  return `${c.id}/${t.id}[${rowKey(t, row)}].${field}`
}
export function numericExtract(c: DataCatalog, t: CatalogTable, fields: string[], rows: number[]) {
  ensure(
    fields.length &&
      rows.length &&
      fields.length <= 128 &&
      rows.length <= 50000 &&
      fields.length * rows.length <= 500000,
    'Select 1–128 numeric columns and up to 50,000 rows (500,000 cells)'
  )
  const ids = new Set<string>()
  const columns = fields.map((name, i) => {
    let id = isKey(name) ? name : 'column' + (i + 1)
    while (ids.has(id)) id += '_'
    ids.add(id)
    return { id, name }
  })
  const values = rows.map((i) =>
    Object.fromEntries(
      columns.map(({ id, name }) => {
        const v = cellNumber(t.rows[i]?.[t.columns.indexOf(name)])
        ensure(v !== undefined, t.id + '[' + rowKey(t, i) + '].' + name + ' is not numeric')
        return [id, v]
      })
    )
  )
  const d = blankNumerical(t.title)
  d.tables = [
    {
      id: isKey(t.id) ? t.id : 'table1',
      name: t.title,
      columns,
      rows: values,
      source: c.id + '/' + t.id + ' · ' + c.revision,
      evidence: 'configured'
    }
  ]
  assertNumerical(d)
  return d
}
export function searchCatalog(t: CatalogTable, query: string, field?: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const col = field ? t.columns.indexOf(field) : -1
  const rows: number[] = []
  t.rows.forEach((r, i) => {
    if (!terms.length) {
      rows.push(i)
      return
    }
    const v = (col < 0 ? r.join('\t') : String(r[col] ?? '')).toLowerCase()
    if (terms.every((s) => v.includes(s))) rows.push(i)
  })
  return rows
}
function available(p: EconomyPlan, c: DataCatalog) {
  if (!p.catalog) p.catalog = reference(c)
  ensure(catalogKey(p.catalog) === catalogKey(c), 'Different catalog version')
  return p.catalog
}
function distinct(base: string, keys: string[]) {
  const ids = new Set(keys)
  let id = base,
    i = 1
  while (ids.has(id)) id = base + '_' + i++
  return id
}
function reserve(p: EconomyPlan, base: string) {
  return distinct(base, [
    ...p.resources.map((r) => r.id),
    ...p.params.map((x) => x.key),
    ...(p.states?.map((v) => v.id) ?? []),
    ...Object.keys(p.simulation?.outputs ?? {})
  ])
}
export function importParameter(
  p: EconomyPlan,
  c: DataCatalog,
  t: CatalogTable,
  i: number,
  field: string,
  name: string
) {
  const v = cellNumber(t.rows[i]?.[t.columns.indexOf(field)])
  ensure(v !== undefined && name.trim(), 'Select a numeric cell')
  const ref = available(p, c)
  const key = reserve(p, 'configValue')
  p.params.push({ key, name, value: v, evidence: 'configured' })
  ref.links.push({ table: t.id, row: rowKey(t, i), field, kind: 'parameter', target: key })
  return key
}
export interface CatalogAction {
  row: number
  module: string
  name: string
  grants?: string
  costs?: string
  at: number
  when?: string
}
export function importAction(p: EconomyPlan, c: DataCatalog, t: CatalogTable, x: CatalogAction) {
  const fields = [
    { field: x.costs, sign: -1 },
    { field: x.grants, sign: 1 }
  ].filter((v) => v.field)
  ensure(
    fields.length &&
      x.name.trim() &&
      p.modules.some((m) => m.id === x.module) &&
      x.at >= 0 &&
      Number.isSafeInteger(x.at),
    'Invalid rule details'
  )
  const rows = fields.map(({ field, sign }) => {
    const list = amounts(t.rows[x.row]?.[t.columns.indexOf(field!)])
    ensure(list.length, 'Expected id=amount list: ' + field)
    return { field: field!, list, sign }
  })
  ensure(x.costs !== x.grants, 'Choose different columns for costs and grants')
  const ref = available(p, c)
  const names = dictionary(c)
  const postings: Posting[] = []
  const id = distinct(
    'configRule',
    p.rules.map((r) => r.id)
  )
  for (const { field, list, sign } of rows) {
    for (const { id: externalId, quantity } of list) {
      const resource = p.resources.find((v) => v.externalId === externalId)
      let key = resource?.id
      if (!key) {
        key = reserve(p, 'item_' + externalId.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 45))
        p.resources.push({
          id: key,
          externalId,
          name: names.get(externalId) ?? externalId,
          scope: 'player',
          unit: '×',
          kind: 'item',
          evidence: 'configured',
          initial: 0,
          precision: 6,
          source: sourceLabel(c, t, x.row, field)
        })
      }
      postings.push({ resource: key, amount: sign * quantity })
    }
    ref.links.push({ table: t.id, row: rowKey(t, x.row), field, kind: 'rule', target: id })
  }
  p.rules.push({
    id,
    module: x.module,
    name: x.name,
    at: x.at,
    when: x.when?.trim() || undefined,
    postings,
    evidence: 'configured',
    source: sourceLabel(c, t, x.row, rows.map((v) => v.field).join('+'))
  })
  return id
}
