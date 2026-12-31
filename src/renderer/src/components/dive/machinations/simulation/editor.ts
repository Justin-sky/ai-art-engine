import { useI18n } from 'vue-i18n'
import { isFormulaKey, isKey } from '@shared/gameAssets/simulation/numeric'
import type {
  NumericalDocument,
  NumberProcess,
  NumericTable,
  Quantity
} from '@shared/gameAssets/simulation/types'
import type { Formula } from '@shared/gameAssets/economy/model'
export const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))
export function useSimText() {
  const { t } = useI18n()
  return (key: string, params: Record<string, string | number> = {}) => t('mx.sim.' + key, params)
}
export const input = (e: Event) => (e.target as HTMLInputElement).value
export const number = (e: Event) => (input(e).trim() ? Number(input(e)) : undefined)
export const fmt = (v?: number) =>
  v == null
    ? '—'
    : Number(v.toPrecision(8)).toLocaleString(undefined, { maximumSignificantDigits: 8 })
export function nextId(base: string, list: { id: string }[]) {
  const ids = new Set(list.map((v) => v.id))
  let i = 1
  while (ids.has(base + i)) i++
  return base + i
}
export function move<T>(list: T[], i: number, delta: number) {
  const j = i + delta
  if (i >= 0 && i < list.length && j >= 0 && j < list.length)
    list.splice(j, 0, ...list.splice(i, 1))
}
export function rename(
  doc: NumericalDocument,
  target: Quantity,
  key: string,
  parent?: NumericTable | NumberProcess
) {
  const old = target.id
  if (old === key) return true
  const own = parent
    ? 'columns' in parent
      ? parent.columns
      : parent.locals
    : [...doc.inputs, ...doc.formulas]
  const byGroup = doc.tables.some((i) => i === target)
    ? doc.tables
    : doc.processes.some((i) => i === target)
      ? doc.processes
      : own
  if (!isKey(key) || key === 'iteration' || byGroup.some((v) => v.id === key)) return false
  if (byGroup === own && !(parent && 'columns' in parent) && !isFormulaKey(key)) return false
  const change = (s: Formula): Formula =>
    typeof s === 'string' ? s.replace(new RegExp('\\b' + old + '\\b(?!\\s*\\()', 'g'), key) : s
  const renameProp = <T>(row: Record<string, T>) => {
    if (!Object.hasOwn(row, old)) return
    row[key] = row[old]!
    delete row[old]
  }
  if (parent && 'columns' in parent) {
    for (const r of parent.rows) renameProp(r)
    for (const f of doc.formulas)
      if (f.curve?.table === parent.id) {
        if (f.curve.x === old) f.curve.x = key
        if (f.curve.y === old) f.curve.y = key
      }
  } else if (doc.tables.some((i) => i === target)) {
    for (const f of doc.formulas) if (f.curve?.table === old) f.curve.table = key
  } else if (!doc.processes.some((i) => i === target)) {
    if (parent && [...doc.inputs, ...doc.formulas].some((v) => v.id === key)) return false
    if (!parent && doc.processes.some((p) => p.locals.some((v) => v.id === key))) return false
    if (!parent) for (const item of doc.formulas) item.formula = change(item.formula)
    for (const p of parent ? [parent] : doc.processes) {
      for (const v of p.locals) v.initial = change(v.initial)
      for (const s of p.steps) {
        if (s.when != null) s.when = change(s.when)
        // The kernel consumes random draws in assignment order. A rename must not reorder writes.
        if (parent && Object.hasOwn(s.set, old))
          s.set = Object.fromEntries(
            Object.entries(s.set).map(([id, value]) => [id === old ? key : id, value])
          )
        for (const k of Object.keys(s.set)) s.set[k] = change(s.set[k]!)
      }
      p.until = change(p.until)
      p.success = change(p.success)
    }
  }
  target.id = key
  return true
}
export function parseRows(t: NumericTable, text: string): NumericTable['rows'] {
  const keys = t.columns.map((c) => c.id)
  const lines = text
    .trim()
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((r) => r.split(/[\t,]/).map((v) => v.trim()))
  if (lines[0]?.join('\t') === keys.join('\t')) lines.shift()
  if (
    !lines.length ||
    lines.length > 50000 ||
    !keys.length ||
    lines.some(
      (row) => row.length !== keys.length || row.some((v) => !v || !Number.isFinite(Number(v)))
    )
  )
    throw new Error('invalid')
  return lines.map((row) => Object.fromEntries(keys.map((k, i) => [k, Number(row[i])])))
}
export function downloadFile(name: string, text: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(
    new Blob([text], {
      type: name.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'application/json'
    })
  )
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

/** Bound whole-document undo by both edit count and UTF-16 size. Keep at least one undo. */
export function pushHistory(
  past: string[],
  current: string,
  maxEntries: number,
  budget = 16 * 1024 * 1024
) {
  let start = past.length
  let used = current.length
  while (start > 0 && past.length - start + 1 < maxEntries) {
    const cost = past[start - 1]!.length
    if (used + cost > budget) break
    used += cost
    start--
  }
  return [...past.slice(start), current]
}
