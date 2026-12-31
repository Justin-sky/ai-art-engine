import type { ProposalProgress } from './proposalProgress'
import type { RsiFiles, RsiWorkspace } from './rsiWorkspace'

export type InspectionAction = Record<string, unknown>
type Source = Awaited<ReturnType<RsiWorkspace['source']>>
type Span = [number, number]
interface Coverage {
  path: string
  spans: Span[]
  lines: string
  next?: number
}
interface Search {
  label: string
  request: InspectionAction
  file: number
  offset: number
  line: number
  matches: number
  done: boolean
}

const sourceFile =
  /\.(?:cs|ts|tsx|js|jsx|mjs|lua|cpp|cc|c|h|hpp|gd|rs|py|java|kt|swift|go|shader|hlsl|usf|verse)$/i
const sourceDir = /(?:^|\/)(?:src|sources?|scripts?|code|gameplay)(?:\/|$)/i
const rank = (path: string) => Number(!sourceFile.test(path)) * 2 + Number(!sourceDir.test(path))
const normalized = (path: string) => path.replace(/\\/g, '/').replace(/^\.\//, '')
const key = (path: string) =>
  process.platform === 'win32' ? normalized(path).toLowerCase() : normalized(path)
const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

function lineOffset(text: string, line: number) {
  let at = 0
  for (let i = 1; i < line; i++) {
    const nl = text.indexOf('\n', at)
    if (nl < 0) return text.length
    at = nl + 1
  }
  return at
}

function lineNumber(text: string, offset: number) {
  let line = 1
  for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1)) line++
  return line
}

function gap(spans: Span[], length: number) {
  const next = spans[0]?.[0] === 0 ? spans[0][1] : 0
  return next < length ? next : undefined
}

/** Transient, checkout-local inventory and cursors. Only the current batch and a
 * small cache of validated sources are resident. Eviction never removes coverage. */
export class ProjectSources {
  private inventory?: string[]
  private cache = new Map<string, Source>()
  private cachedChars = 0
  private overlay?: RsiFiles
  private targets = new Map<string, { path: string; line: number; offset: number }>()
  readonly coverage = new Map<string, Coverage>()
  readonly searches = new Map<string, Search>()

  constructor(
    private readonly ws: RsiWorkspace,
    private readonly signal: AbortSignal,
    private readonly activity: ProposalProgress
  ) {}

  private sync(files: RsiFiles) {
    if (this.overlay === files) return
    if (this.overlay) {
      for (const path of new Set([...Object.keys(this.overlay), ...Object.keys(files)])) {
        if (this.overlay[path] === files[path]) continue
        this.coverage.delete(key(path))
        this.targets.delete(key(path))
        this.cachedChars -= this.cache.get(key(path))?.text.length ?? 0
        this.cache.delete(key(path))
      }
      this.searches.clear()
    }
    this.overlay = files
  }

  private async load(path: string, files: RsiFiles) {
    this.signal.throwIfAborted()
    const id = key(path)
    const existing = this.cache.get(id)
    if (existing) return existing
    const source = await this.ws.source(path, files, this.signal)
    const capacity = 24 * 1024 * 1024
    if (source.text.length <= capacity) {
      for (const [name, cached] of this.cache) {
        if (this.cachedChars + source.text.length <= capacity) break
        this.cachedChars -= cached.text.length
        this.cache.delete(name)
      }
      this.cache.set(id, source)
      this.cachedChars += source.text.length
    }
    return source
  }

  async read(raw: string, action: InspectionAction, files: RsiFiles, room: number) {
    this.sync(files)
    const { path, text, observe } = await this.load(raw, files)
    const prior = this.coverage.get(key(path))
    let start = positive(action.startLine)
      ? lineOffset(text, action.startLine)
      : positive(action.offset)
        ? action.offset
        : 0
    // A repeated unqualified read continues into the first gap. Explicit line
    // requests always refer to the requested source, including deliberate rereads.
    if (!positive(action.startLine) && action.offset === undefined && prior) {
      if (prior.next === undefined)
        return `read ${path} — already covered lines ${prior.lines}. Specify startLine to revisit.`
      start = prior.next
    }
    const until = positive(action.endLine) ? lineOffset(text, action.endLine + 1) : text.length
    if (start >= until) return `read ${path} ${start}/${text.length} (empty range)`
    if (/[\uDC00-\uDFFF]/.test(text[start])) start--
    const first = lineNumber(text, start)
    let end = start
    let last = first
    let numbered = ''
    // Count line prefixes in the page so short lines can never evict the entire
    // response. Keep whole lines except when a single line exceeds a page.
    while (end < until) {
      const nl = text.indexOf('\n', end)
      let stop = nl === -1 ? until : Math.min(until, nl + 1)
      const prefix = `${last}|`
      const available = room - numbered.length - prefix.length
      if (stop - end > available) {
        if (end !== start) break
        stop = end + available
        if (/[\uD800-\uDBFF]/.test(text[stop - 1])) stop--
      }
      numbered += prefix + text.slice(end, stop)
      end = stop
      if (text[end - 1] !== '\n') break
      last++
    }
    observe()
    const spans = this.activity.read(path, text, start, end - start)
    const next = gap(spans, text.length)
    const lines = spans
      .map(([a, b]) => `${lineNumber(text, a)}-${lineNumber(text, b - 1)}`)
      .join(', ')
    this.coverage.set(key(path), { path, spans, next, lines })
    if (numbered.endsWith('\n')) last--
    const paging = end < until ? ` nextOffset=${end}` : ''
    return `read ${path} ${start}/${text.length} lines ${first}-${last}${paging}\n${numbered}`
  }

  private async candidates(
    needle: string,
    scope: string,
    ext: string,
    names: boolean,
    files: RsiFiles
  ) {
    if (!this.inventory) {
      const paths = await this.ws.sourcePaths(this.signal)
      this.inventory = paths.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    }
    const token = /^(?:class|struct|interface|enum|function|def)\s+(\w+)/.exec(needle)?.[1]
    const targeted: string[] = []
    const rest: string[] = []
    const staged = new Set(Object.keys(files).map(key))
    const add = (path: string) => {
      const lower = path.toLowerCase()
      if (scope && lower !== scope && !lower.startsWith(scope + '/')) return
      if (ext && !lower.endsWith(ext)) return
      if (lower.endsWith('.meta') && ![needle, scope, ext].some((v) => v.includes('.meta'))) return
      if (
        lower.includes(needle) ||
        (token &&
          lower
            .split('/')
            .at(-1)
            ?.startsWith(token + '.'))
      )
        targeted.push(path)
      else if (!names) rest.push(path)
    }
    for (const path of Object.keys(files)) add(path)
    for (const path of this.inventory) if (!staged.has(key(path))) add(path)
    return targeted.concat(rest)
  }

  async search(query: string, action: InspectionAction, files: RsiFiles, room: number) {
    this.sync(files)
    const needle = query.trim().toLowerCase()
    const names = action.filesOnly === true
    const scope =
      typeof action.path === 'string'
        ? normalized(action.path).replace(/\/$/, '').toLowerCase()
        : ''
    const ext = typeof action.ext === 'string' ? action.ext.replace(/^\.?/, '.').toLowerCase() : ''
    if (
      !needle ||
      needle.length > 256 ||
      scope.length > 1024 ||
      ext.length > 32 ||
      /[\r\n\0]/.test(needle + scope + ext)
    )
      throw new Error('Invalid project search')
    const id = JSON.stringify([needle, scope, ext, names])
    let cursor = this.searches.get(id)
    if (!cursor) {
      const label = [query, scope, ext, names ? 'names only' : ''].filter(Boolean).join(' · ')
      const request = { op: 'search', query, path: scope, ext: ext || undefined, filesOnly: names }
      cursor = { label, request, file: 0, offset: 0, line: 1, matches: 0, done: false }
      this.searches.set(id, cursor)
    }
    if (cursor.done) return `search ${cursor.label} — exhausted (${cursor.matches} matches)`
    const paths = await this.candidates(needle.replace(/\\/g, '/'), scope, ext, names, files)
    const hits: string[] = []
    let used = 0
    while (cursor.file < paths.length && used < room) {
      this.signal.throwIfAborted()
      const path = paths[cursor.file]
      const source = await this.load(path, files).catch(() => undefined)
      this.signal.throwIfAborted()
      if (source) {
        const { text } = source
        let observed = false
        const add = (offset: number, line: number, snippet: string) => {
          if (!observed) source.observe()
          observed = true
          const hit = `${path}:${line}: ${snippet}`
          hits.push(hit)
          used += hit.length + 1
          cursor.matches++
          if (!this.targets.has(key(path))) this.targets.set(key(path), { path, line, offset })
        }
        if (names) add(0, 1, '[filename]')
        else {
          if (text.toLowerCase().includes(needle)) {
            while (cursor.offset < text.length && used < room) {
              const start = cursor.offset
              const nl = text.indexOf('\n', start)
              cursor.offset = nl < 0 ? text.length : nl + 1
              const line = text.slice(start, nl < 0 ? text.length : nl)
              const at = line.toLowerCase().indexOf(needle)
              if (at >= 0)
                add(
                  start + at,
                  cursor.line,
                  line.slice(Math.max(0, at - 88), at + needle.length + 144)
                )
              cursor.line++
            }
            if (cursor.offset < text.length) break
          }
          if (
            !observed &&
            cursor.line === 1 &&
            path.toLowerCase().includes(needle.replace(/\\/g, '/'))
          )
            add(0, 1, text.slice(0, 200).split('\n')[0])
        }
      }
      cursor.file++
      cursor.offset = 0
      cursor.line = 1
    }
    cursor.done = cursor.file >= paths.length
    this.activity.search(hits.join('\n'))
    return `search ${cursor.label} — ${cursor.done ? 'end' : 'repeat for next page'} (${cursor.matches} matches)\n${hits.join('\n')}`
  }

  /** Prefer unopened search hits to continuing a long, already inspected file. */
  nextInspection() {
    for (const [id, hit] of this.targets) {
      this.targets.delete(id)
      if (this.coverage.get(id)?.spans.some(([a, b]) => a <= hit.offset && b > hit.offset)) continue
      return {
        op: 'read',
        path: hit.path,
        startLine: Math.max(1, hit.line - 8),
        endLine: hit.line + 60
      }
    }
    for (const { path, next } of this.coverage.values()) {
      if (next !== undefined) return { op: 'read', path, offset: next }
    }
    // Search may have stopped at a page boundary even if every hit seen so far was read.
    for (const cursor of this.searches.values()) if (!cursor.done) return cursor.request
    return undefined
  }
}
