import { gunzipSync } from 'fflate'
import { ensure } from '../simulation/numeric'
export interface DataBlock {
  cached?: number
  exact?: number
  normalized?: { cell: string; original: string; normalized: string }[]
  source: string
  name: string
  layer: 'config' | 'design'
  sha: string
  rows: number
  columns: number
  total: number
  skipped: number
  strings: number
  flags: number
  formulas: number
  warning: string
  expanded: number
  packed: string
  records?: number
}
export interface TableData {
  fields: string[]
  /** Label, source row number and alternating field index / original value pairs. */
  rows: [string, number, (number | string)[]][]
}
export function validateBlocks(data: DataBlock[]) {
  ensure(Array.isArray(data) && data.length <= 4000, 'Invalid dataset count')
  let size = 0
  for (const x of data) {
    if (x?.normalized !== undefined)
      ensure(
        Array.isArray(x.normalized) &&
          x.normalized.every(
            (v) =>
              typeof v.cell === 'string' &&
              typeof v.original === 'string' &&
              typeof v.normalized === 'string'
          ),
        'Invalid cell metadata'
      )
    ensure(
      x &&
        typeof x.source === 'string' &&
        typeof x.name === 'string' &&
        typeof x.sha === 'string' &&
        typeof x.warning === 'string' &&
        ['config', 'design'].includes(x.layer) &&
        typeof x.packed === 'string',
      'Invalid dataset'
    )
    for (const k of [
      'rows',
      'columns',
      'total',
      'skipped',
      'strings',
      'flags',
      'formulas',
      'expanded'
    ] as const)
      ensure(Number.isInteger(x[k]) && x[k] >= 0, 'Invalid dataset statistics')
    size += x.packed.length
    ensure(
      x.expanded <= 32 * 1024 * 1024 &&
        size <= 80 * 1024 * 1024 &&
        x.rows <= 300000 &&
        x.columns <= 500000,
      'Dataset exceeds limit'
    )
  }
}
export function asValue(x: number | string) {
  return typeof x === 'string' && x.endsWith('%') ? Number(x.slice(0, -1)) / 100 : Number(x)
}
function compressed(d: DataBlock) {
  validateBlocks([d])
  const bin = atob(d.packed)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}
/** Small legacy configuration tables needed before the synchronous campaign can start. */
export function unpackSmallTable(d: DataBlock): TableData {
  ensure(d.expanded <= 2 * 1024 * 1024 && d.packed.length <= 3 * 1024 * 1024, 'Config too large')
  // Bound inflation independently of the gzip trailer. Reserve a byte to detect overflow.
  const body = gunzipSync(compressed(d), { out: new Uint8Array(d.expanded + 1) })
  ensure(body.length === d.expanded, 'Dataset length mismatch')
  return decodeTable(d, body)
}
export async function unpackTable(d: DataBlock): Promise<TableData> {
  const bytes = compressed(d)
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const body = new Uint8Array(d.expanded)
  let offset = 0
  for (;;) {
    const { done, value } = await stream.read()
    if (done) break
    if (offset + value.length > d.expanded) {
      await stream.cancel()
      throw new Error('Dataset length exceeded')
    }
    body.set(value, offset)
    offset += value.length
  }
  ensure(offset === d.expanded, 'Dataset length mismatch')
  return decodeTable(d, body)
}
function decodeTable(d: DataBlock, body: Uint8Array): TableData {
  const data = JSON.parse(new TextDecoder().decode(body)) as TableData
  ensure(
    Array.isArray(data.fields) &&
      data.fields.length === d.columns &&
      data.fields.every((v) => typeof v === 'string') &&
      Array.isArray(data.rows) &&
      data.rows.length === d.rows,
    'Invalid table shape'
  )
  let total = 0
  for (const row of data.rows) {
    ensure(
      Array.isArray(row) &&
        row.length === 3 &&
        typeof row[0] === 'string' &&
        Number.isInteger(row[1]) &&
        Array.isArray(row[2]) &&
        row[2].length % 2 === 0,
      'Invalid row'
    )
    const cells = row[2]
    for (let j = 0; j < cells.length; j += 2) {
      const index = cells[j],
        v = cells[j + 1]
      ensure(
        typeof index === 'number' &&
          Number.isInteger(index) &&
          index >= 0 &&
          index < d.columns &&
          (typeof v === 'number' || (typeof v === 'string' && v.trim())) &&
          Number.isFinite(asValue(v)),
        'Invalid cell'
      )
      total++
    }
  }
  ensure(total === d.total, 'Incorrect total')
  return data
}
