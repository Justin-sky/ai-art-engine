import type { MxDomainDataTable } from '@shared/gameAssets'

/** A spreadsheet paste is a single undoable edit. Never truncate columns or overwrite filtered rows. */
export function planNumericalPaste(
  table: MxDomainDataTable,
  firstRow: number,
  firstCol: number,
  text: string,
  filtered: boolean
) {
  const raw = text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  if (!/[\t\n]/.test(raw)) return null
  if (filtered) return 'filtered'
  // Inputs are single-line. Decline multi-line quoted spreadsheet cells instead of shifting data.
  if (/(?:^|[\t\n])"(?:[^"]|"")*[\t\n](?:[^"]|"")*"(?=[\t\n]|$)/.test(raw)) return 'multiline'
  const block = raw.split('\n').map((line) => line.split('\t'))
  if (block.some((row) => row.length > table.columns.length - firstCol)) return 'tooWide'
  const rows = table.rows.slice()
  for (const [offset, values] of block.entries()) {
    const index = firstRow + offset
    const row = rows[index]
      ? { ...rows[index] }
      : Object.fromEntries(table.columns.map((col) => [col.key, '']))
    for (const [col, value] of values.entries()) {
      const column = table.columns[firstCol + col]!
      row[column.key] = value
    }
    rows[index] = row
  }
  return { rows, count: block.length }
}
