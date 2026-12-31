import { DOMParser } from '@xmldom/xmldom'
import JSZip from 'jszip'
import { ensure } from '../simulation/numeric'

export function readRows(text: string, separator = ',') {
  const rows: string[][] = []
  let row: string[] = [],
    cell = '',
    quote = false,
    closed = false,
    count = 0
  text = text.replace(/^\uFEFF/, '')
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i] ?? '\n'
    if (quote) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') {
        cell += '"'
        i++
      } else {
        quote = false
        closed = true
      }
    } else if (ch === separator || ch === '\n' || ch === '\r') {
      ensure(++count <= 1000000, 'Table too large')
      row.push(cell.trim())
      cell = ''
      closed = false
      if (ch !== separator) {
        if (row.some(Boolean)) rows.push(row)
        row = []
        if (ch === '\r' && text[i + 1] === '\n') i++
      }
    } else if (ch === '"' && !cell && !closed) quote = true
    else if (!closed) cell += ch
    else ensure(!ch.trim(), 'Unexpected character after quote')
  }
  ensure(!quote, 'Unclosed quoted cell')
  return rows
}
export function parseXml(text: string) {
  ensure(!/<!\s*(?:DOCTYPE|ENTITY)/i.test(text), 'Unsupported XML declarations')
  const doc = new DOMParser({
    errorHandler: () => {
      throw new Error('Malformed XML')
    }
  }).parseFromString(text, 'application/xml')
  ensure(doc?.documentElement, 'Missing XML root')
  return doc
}
export function readZipEntry(file: JSZip.JSZipObject, limit: number) {
  // Limit actual decompressed bytes, including archives with invalid size headers.
  return new Promise<Uint8Array>((resolve, reject) => {
    const stream = (
      file as JSZip.JSZipObject & {
        internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>
      }
    ).internalStream('uint8array')
    const chunks: Uint8Array[] = []
    let size = 0
    stream
      .on('error', reject)
      .on('data', (chunk) => {
        size += chunk.byteLength
        if (size > limit) {
          stream.pause()
          reject(new Error('Archive entry too large'))
          return
        }
        chunks.push(chunk)
      })
      .on('end', () => {
        const data = new Uint8Array(size)
        let offset = 0
        for (const chunk of chunks) {
          data.set(chunk, offset)
          offset += chunk.length
        }
        resolve(data)
      })
      .resume()
  })
}
export async function readWorkbook(
  data: Uint8Array,
  row: (name: string, line: number, values: Map<string, string>) => void,
  unresolved: () => void
) {
  const zip = await JSZip.loadAsync(data)
  let remaining = 32 * 1024 * 1024
  const parse = async (file: JSZip.JSZipObject) => {
    const bytes = await readZipEntry(file, Math.min(remaining, 12 * 1024 * 1024))
    remaining -= bytes.byteLength
    return parseXml(new TextDecoder().decode(bytes))
  }
  const strings = zip.file('xl/sharedStrings.xml')
  const shared = strings
    ? Array.from((await parse(strings)).getElementsByTagName('si'), (i) => i.textContent ?? '')
    : []
  const sheets = zip.file(/^xl\/worksheets\/[^/]+\.xml$/)
  ensure(sheets.length > 0 && sheets.length <= 256, 'Invalid worksheets')
  for (const sheet of sheets) {
    const xml = await parse(sheet)
    for (const [i, r] of Array.from(xml.getElementsByTagName('row')).entries()) {
      const values = new Map<string, string>()
      for (const c of Array.from(r.getElementsByTagName('c'))) {
        const k = c.getAttribute('r')?.match(/^[A-Z]+/)?.[0] ?? String(values.size)
        if (c.getElementsByTagName('f').length) {
          unresolved()
          continue
        }
        const type = c.getAttribute('t')
        if (type === 'b' || type === 'e' || type === 'd') continue
        const v = c.getElementsByTagName('v')[0]?.textContent ?? ''
        values.set(
          k,
          type === 's'
            ? (shared[Number(v)] ?? '')
            : type === 'inlineStr'
              ? (c.textContent ?? '')
              : v
        )
      }
      if (values.size)
        row(sheet.name.split('/').pop()!, Number(r.getAttribute('r')) || i + 1, values)
    }
  }
}
