import { scanAssignments } from './scriptFacts'
import JSZip from 'jszip'
import JSON5 from 'json5'
import { rememberModel } from './native'
import { JSON_SCHEMA, loadAll } from 'js-yaml'
import { ensure } from '../simulation/numeric'
import { parseXml, readRows, readWorkbook, readZipEntry } from './tables'
import {
  adapterName,
  config,
  excludedRepositoryPath,
  maxAdapterBytes,
  secret,
  validateAdapter,
  type AdapterSource,
  type Mapping,
  type GameAdapter
} from './manifest'
export { excludedRepositoryPath } from './manifest'

export interface RepositoryFile {
  path: string
  size: number
  read: () => Promise<Uint8Array>
  excluded?: boolean
  archiveRoot?: string
}
export interface NumericFact {
  file: number
  path: string
  field: string
  value: number
  line?: number
  percent?: boolean
  candidate?: boolean
}
export type FileStatus = 'read' | 'excluded' | 'unsupported' | 'oversize' | 'limit' | 'error'
export interface FileRecord {
  path: string
  status: FileStatus
  count: number
  unresolved: number
  reason?: string
}
export interface Inventory {
  root: string
  files: FileRecord[]
  facts: NumericFact[]
  bytes: number
  omitted: number
  adapter?: AdapterSource
  mapping?: Mapping
}
export const limits = {
  files: 50000,
  facts: 200000,
  bytes: 256 * 1024 * 1024,
  file: 16 * 1024 * 1024,
  characters: 16000000
}
const code =
  /^(?:js|jsx|mjs|cjs|ts|tsx|cs|lua|py|gd|cpp|cc|hpp|c|h|java|kt|swift|go|rb|rs|php|as|dart|h[x]|gml)$/i
const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?%?$/i
const keyColumn = /^(?:key|name|parameter|attribute|stat|参数|键|参数名|字段|属性|属性名)$/i // cjk-ok
const valueColumn = /^(?:value|数值|值|默认值|参数值|属性值)$/i // cjk-ok
function decode(bytes: Uint8Array) {
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255
        ? 'utf-16be'
        : 'utf-8'
  let text: string
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('gb18030', { fatal: true }).decode(bytes)
  }
  ensure(!text.includes('\0'), 'Binary data')
  return text
}

async function extract(
  bytes: Uint8Array,
  ext: string,
  record: FileRecord,
  file: number,
  add: (fact: NumericFact) => void
) {
  const put = (path: string, field: string, raw: unknown, line?: number, candidate?: boolean) => {
    if (secret.test(path) || secret.test(field)) return
    const text = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : ''
    if (!number.test(text)) {
      if (text.startsWith('=')) record.unresolved++
      return
    }
    const percent = text.endsWith('%')
    const n = Number(percent ? text.slice(0, -1) : text)
    if (
      !Number.isFinite(n) ||
      (Number.isInteger(n) && !Number.isSafeInteger(n)) ||
      path.length > 512 ||
      field.length > 160
    ) {
      record.unresolved++
      return
    }
    add({
      file,
      path,
      field,
      value: percent ? n / 100 : n,
      ...(percent ? { percent: true } : {}),
      ...(line ? { line } : {}),
      ...(candidate ? { candidate: true } : {})
    })
  }
  let visits = 0
  const visit = (data: unknown, path: string, key: string, depth = 0) => {
    ensure(++visits <= 1500000 && depth < 80 && path.length < 1024, 'Document complexity limit')
    if (data && typeof data === 'object') {
      if (Array.isArray(data))
        data.forEach((v, i) => visit(v, path + '[' + i + ']', key, depth + 1))
      else {
        const object = data as Record<string, unknown>
        const entries = Object.entries(object)
        const keyName =
          object.key ?? object.name ?? entries.find(([k]) => keyColumn.test(k))?.[1] ?? object.id
        for (const [k, v] of entries)
          if (!secret.test(k))
            visit(
              v,
              path + '/' + k.replace(/~/g, '~0').replace(/\//g, '~1'),
              valueColumn.test(k) && typeof keyName === 'string' ? keyName : k,
              depth + 1
            )
      }
    } else put(path, key, data)
  }
  if (ext === 'xlsx') {
    const headers = new Map<string, { labels: Map<string, string>; key?: string }>()
    await readWorkbook(
      bytes,
      (name, i, row) => {
        if (!headers.has(name))
          headers.set(name, {
            labels: row,
            key: [...row].find(([, h]) => keyColumn.test(h.trim()))?.[0]
          })
        const header = headers.get(name)!
        const keyName = header.key && row.get(header.key)
        for (const [col, v] of row) {
          const h = header.labels.get(col)?.trim()
          const key = keyName && h && valueColumn.test(h) ? keyName : h && !number.test(h) ? h : col
          put(name + '!' + col + i + '/' + key, key, v, i)
        }
      },
      () => record.unresolved++
    )
    return
  }
  const text = decode(bytes)
  if (ext === 'json' || ext === 'json5' || ext === 'jsonc' || ext === 'txt') {
    if (ext === 'txt' && !/^\s*[\[{]/.test(text)) {
      record.status = 'unsupported'
      return
    }
    let data: unknown
    try {
      data = JSON.parse(text)
    } catch {
      data = JSON5.parse(text)
    }
    visit(data, '$', 'value')
    if (bytes.length <= 4 * 1024 * 1024) rememberModel(record, data)
  } else if (ext === 'ndjson' || ext === 'jsonl') {
    text.split(/\r?\n/).forEach((line, i) => {
      if (line.trim()) visit(JSON.parse(line), '$[' + i + ']', 'value')
    })
  } else if (ext === 'csv' || ext === 'tsv') {
    const sep =
      ext === 'tsv'
        ? '\t'
        : !text.split(/\r?\n/, 1)[0]?.includes(',') && text.split(/\r?\n/, 1)[0]?.includes(';')
          ? ';'
          : ','
    const rows = readRows(text, sep)
    const headers = (rows[0] ?? []).map((h) => h.trim())
    const keyCol = headers.findIndex((h) => keyColumn.test(h))
    rows.forEach((row, i) =>
      row.forEach((v, j) => {
        const h = headers[j]
        const k =
          keyCol >= 0 && valueColumn.test(h ?? '') && row[keyCol]
            ? row[keyCol]!
            : h && !number.test(h)
              ? h
              : 'c' + (j + 1)
        put('[' + (i + 1) + ',' + (j + 1) + ']/' + k, k, v, i + 1)
      })
    )
  } else if (/^(?:ya?ml|asset|prefab|unity)$/.test(ext)) {
    let i = 0
    loadAll(
      text.replace(/^%TAG !u!.*$/gm, '').replace(/^--- !u!\d+ &[^\r\n]+/gm, '---'),
      (obj) => visit(obj, '$[' + i++ + ']', 'value'),
      { schema: JSON_SCHEMA, maxAliasCount: 0 }
    )
  } else if (ext === 'xml' || ext === 'plist') {
    const walk = (e: Element, path: string, depth: number) => {
      ensure(depth < 80, 'XML depth limit')
      const keyName = e.getAttribute('key') || e.getAttribute('name')
      for (const a of Array.from(e.attributes))
        put(path + '/@' + a.name, a.name === 'value' && keyName ? keyName : a.name, a.value)
      let n = 0
      for (let c = e.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 1)
          walk(c as Element, path + '/' + c.nodeName + '[' + n++ + ']', depth + 1)
      }
      if (!n) put(path, e.tagName, e.textContent)
    }
    const e = parseXml(text).documentElement
    walk(e, '/' + e.tagName, 0)
  } else {
    const unresolved = scanAssignments(text, ext, code.test(ext), put)
    record.unresolved += unresolved
  }
}
export async function scanRepository(
  root: string,
  files: RepositoryFile[],
  progress?: (done: number, total: number) => void
): Promise<Inventory> {
  const result: Inventory = {
    root: root.slice(0, 160),
    files: [],
    facts: [],
    bytes: 0,
    omitted: Math.max(0, files.length - limits.files)
  }
  // Read only the top-level descriptor. A single wrapper folder is allowed for ZIP exports.
  const descriptors = files.filter(
    (f) =>
      f.path.replace(/\\/g, '/').toLowerCase() ===
      ((f.archiveRoot ?? '') + adapterName).toLowerCase()
  )
  ensure(descriptors.length <= 1, 'Duplicate ' + adapterName)
  const descriptor = descriptors[0]
  const preferred = new Set<string>()
  if (descriptor) {
    const prefix = descriptor.archiveRoot ?? ''
    const path = descriptor.path.replace(/\\/g, '/')
    ensure(
      !descriptor.excluded &&
        !excludedRepositoryPath(path) &&
        (!prefix || /^[^/]+\/$/.test(prefix)),
      'Unsafe ' + adapterName
    )
    ensure(descriptor.size <= maxAdapterBytes, 'Oversized ' + adapterName)
    let manifest: GameAdapter
    try {
      const bytes = await descriptor.read()
      ensure(bytes.length <= maxAdapterBytes, 'Manifest limit')
      result.bytes += bytes.length
      manifest = JSON.parse(decode(bytes))
    } catch {
      throw new Error('Cannot read ' + adapterName + ' · expected JSON up to 256 KiB')
    }
    validateAdapter(manifest)
    result.adapter = { manifest, root: prefix, file: 0 }
    for (const value of Object.values(manifest.models ?? {})) preferred.add(prefix + value)
    for (const rule of manifest.bindings ?? []) if (rule.file) preferred.add(prefix + rule.file)
  }
  let chars = 0
  const priority = (x: RepositoryFile) =>
    x === descriptor
      ? -2
      : preferred.has(x.path.replace(/\\/g, '/'))
        ? -1
        : config.test(x.path.split('.').pop()!)
          ? 0
          : code.test(x.path.split('.').pop()!)
            ? 1
            : 2
  const ordered = files
    .slice()
    .sort((a, b) => priority(a) - priority(b) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .slice(0, limits.files)
  for (const [index, item] of ordered.entries()) {
    if (index % 40 === 0) progress?.(index, ordered.length)
    const path = item.path.replace(/\\/g, '/')
    const record: FileRecord = {
      path: path.slice(0, 1024),
      status: 'read',
      count: 0,
      unresolved: 0
    }
    result.files.push(record)
    if (item === descriptor) continue
    const ext = path.split('.').pop()!.toLowerCase()
    if (item.excluded || excludedRepositoryPath(path) || /(^|\/)game\.adapter\.json$/i.test(path))
      record.status = 'excluded'
    else if (
      !code.test(ext) &&
      !config.test(ext) &&
      !(ext === 'txt' && /(^|\/)config(s)?\//i.test(path))
    )
      record.status = 'unsupported'
    else if (item.size > limits.file) record.status = 'oversize'
    else if (
      result.bytes + item.size > limits.bytes ||
      result.facts.length >= limits.facts ||
      chars >= limits.characters
    )
      record.status = 'limit'
    else {
      const offset = result.facts.length
      const before = chars
      try {
        const bytes = await item.read()
        result.bytes += bytes.length
        ensure(bytes.length <= limits.file && result.bytes <= limits.bytes, 'Read limit')
        await extract(bytes, ext, record, index, (f) => {
          chars += f.path.length + f.field.length
          if (result.facts.length >= limits.facts || chars > limits.characters) {
            record.status = 'limit'
            throw new Error('Inventory limit')
          }
          result.facts.push(f)
        })
      } catch {
        if ((record.status as FileStatus) !== 'limit') {
          record.status = 'error'
          result.facts.length = offset
          chars = before
        }
      }
      record.count = result.facts.length - offset
    }
  }
  progress?.(ordered.length, ordered.length)
  return result
}

export async function archiveFiles(data: Uint8Array): Promise<RepositoryFile[]> {
  ensure(data.byteLength <= limits.bytes, 'Archive too large')
  const zip = await JSZip.loadAsync(data)
  let budget = limits.bytes
  const entries = Object.values(zip.files).filter((f) => !f.dir)
  const paths = entries
    .map((f) => (f.unsafeOriginalName ?? f.name).replace(/\\/g, '/'))
    .filter((p) => !excludedRepositoryPath(p) && !p.startsWith('__MACOSX/'))
  const folder = paths[0]?.match(/^[^/]+\//)?.[0]
  const archiveRoot = folder && paths.every((p) => p.startsWith(folder)) ? folder : ''
  return entries.map((f) => ({
    path: f.unsafeOriginalName ?? f.name,
    archiveRoot,
    excluded: typeof f.unixPermissions === 'number' && (f.unixPermissions & 0o170000) === 0o120000,
    size: (f as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0,
    async read() {
      ensure(budget > 0, 'Archive budget exhausted')
      const limit = Math.min(limits.file, budget)
      try {
        const bytes = await readZipEntry(f, limit)
        budget -= bytes.length
        return bytes
      } catch {
        budget -= limit
        throw new Error('Invalid archive entry')
      }
    }
  }))
}
