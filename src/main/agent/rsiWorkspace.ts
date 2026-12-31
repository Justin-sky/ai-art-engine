import { createHash } from 'node:crypto'
import { lstatSync, realpathSync, type Stats } from 'node:fs'
import {
  lstat,
  mkdir,
  open,
  opendir,
  realpath,
  rmdir,
  unlink,
  type FileHandle
} from 'node:fs/promises'
import { isAbsolute, join, parse, resolve } from 'node:path'
import { defErrSimple, fail } from '@shared/errors/appError'
import { IGNORED_SEARCH_DIRS } from './piWorkspaceFiles'

export type RsiFiles = Record<string, string>
type Originals = Record<string, string | null>

/** Remote workspaces use the same validation, staged changes, and approval as
 * a local project. Only the backing directory operations are different. */
export interface RemoteProjectFiles {
  readonly root: string
  readonly writable: boolean
  assertRoot(): Promise<void>
  entries(
    path: string
  ): Promise<
    { name: string; isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean }[]
  >
  read(path: string, budget?: { remaining: number }): Promise<string | undefined>
  commit(
    files: RsiFiles,
    originals: Originals,
    verify: () => Promise<void>,
    signal?: AbortSignal
  ): Promise<void>
}

const MAX_FILE = 256 * 1024
// Bound reads of unknown files before allocating buffers for UTF-8 and secret checks.
// An already supplied, paged text proposal has a known size and is verified against it.
const MAX_SOURCE = 32 * 1024 * 1024
const MAX_TOTAL = 2 * 1024 * 1024
const MAX_FILES = 64
const MAX_DEPENDENCIES = 512
const MAX_PATH = 1024
const MAX_DEPTH = 64
// NUL is forbidden in source text, so the journal can distinguish digests from original content.
const DIGEST_PREFIX = '\0sha256:'
function digest(text: string): string {
  return DIGEST_PREFIX + createHash('sha256').update(text).digest('hex')
}
const skipped = new Set([...IGNORED_SEARCH_DIRS].map((name) => name.toLowerCase()))
const invalid = defErrSimple(
  'rsi.invalidPath',
  '仅支持工作区内普通、非敏感的 UTF-8 文本文件。',
  'Only non-sensitive, regular UTF-8 text files in this workspace are allowed.'
)
const limit = defErrSimple(
  'rsi.fileLimit',
  '文件数量或内容超出候选工作区限制。',
  'The candidate exceeds the file count or size limit.'
)
const conflict = defErrSimple(
  'rsi.fileConflict',
  '文件与原始快照不符，已停止应用。请重新检查工作区。',
  'Files no longer match the original snapshot. Review the workspace before applying.'
)
const incomplete = defErrSimple(
  'rsi.rollback',
  '应用失败且部分文件无法安全还原，请检查工作区。',
  'Could not safely undo all changes. Check the workspace before continuing.'
)

function key(path: string): string {
  return process.platform === 'win32' ? path.toLowerCase() : path
}

function allowedPart(part: string): boolean {
  return (
    !!part &&
    part.length <= 255 &&
    part.trim() === part &&
    !part.startsWith('.') &&
    !part.endsWith('.') &&
    !skipped.has(part.toLowerCase()) &&
    !/[<>:"|?*\\/\p{Cc}\p{Cs}]|~\d/u.test(part) &&
    !/^(?:con|aux|prn|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(?:\.|$)/i.test(part) &&
    !/^(?:__proto__|constructor|prototype)$/i.test(part) &&
    !/(?:^|[._-])(?:env|secrets?|credentials?|passwords?|tokens?|api[_-]?keys?|private[_-]?keys?|service[_-]?account|id_(?:rsa|dsa|ed25519|ecdsa)|kubeconfig|keystore)(?:$|[._-])/i.test(
      part
    ) &&
    !/\.(?:pem|key|crt|csr|pfx|p12|jks|der|kdbx|exe|dll|bin|wasm|zip|gz|rar|7z|pdf|db|sqlite3?|png|gif|jpe?g|webp|bmp|ico|mp[34]|mov|wav|ogg|ttf|woff2?|glb|fbx|psd|lnk)$/i.test(
      part
    )
  )
}

function normalize(path: string): string {
  if (typeof path !== 'string' || path.length > MAX_PATH) throw fail(invalid)
  const normalized = path.replace(/\\/g, '/').replace(/^\.\//, '')
  const parts = normalized.split('/')
  if (parts.length > MAX_DEPTH || !parts.every(allowedPart)) throw fail(invalid)
  return normalized
}

export function checkProjectText(value: string): number {
  return validateText(value, MAX_FILE)
}

function validateText(value: string, maxBytes: number): number {
  if (typeof value !== 'string') throw fail(invalid)
  if (value.length > maxBytes || Buffer.byteLength(value) > maxBytes) throw fail(limit)
  if (
    /[\p{Cs}]|[^\P{Cc}\t\r\n]/u.test(value) ||
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[\w-]{16,}|gh[pousr]_[\w]{20,}|AIza[\w-]{35}|AKIA[A-Z0-9]{16})\b/.test(
      value
    ) ||
    /(?:\b|_)(?:api[_-]?key|access[_-]?key(?:[_-]?id)?|access[_-]?token|secret[_-]?key|client[_-]?secret|password|passwd|authorization|token|secret)["']?[ \t]*[:=][ \t]*(?:["'][^"'\s]|[\w+./-]{8,})/i.test(
      value
    ) ||
    /\bBearer[ \t]+[\w.+/=-]{8,}/i.test(value)
  )
    throw fail(invalid)
  return Buffer.byteLength(value)
}

function validate(files: Originals, snapshot: boolean, pathKey: typeof key, paged: boolean): void {
  if (!files || typeof files !== 'object' || Array.isArray(files)) throw fail(invalid)
  const multiplier = snapshot ? 2 : 1
  const paths = Object.keys(files)
  if (paths.length > MAX_FILES * multiplier) throw fail(limit)
  const names = new Set(paths.map(pathKey))
  if (names.size !== paths.length) throw fail(invalid)
  let size = 0
  for (const path of paths) {
    if (normalize(path) !== path) throw fail(invalid)
    if (
      !snapshot &&
      path
        .split('/')
        .some((_, i, parts) => i > 0 && names.has(pathKey(parts.slice(0, i).join('/'))))
    )
      throw fail(invalid)
    const content = files[path]
    if (snapshot && content === null) continue
    if (content === null) throw fail(invalid)
    size += validateText(content, paged ? (snapshot ? MAX_SOURCE : Infinity) : MAX_FILE)
    if (!paged && size > MAX_TOTAL * multiplier) throw fail(limit)
  }
}

function sameFile(a: Stats, b: Stats | undefined): boolean {
  return !!b && a.dev === b.dev && a.ino === b.ino
}

async function bytes(
  handle: FileHandle,
  maxBytes = MAX_FILE,
  signal?: AbortSignal
): Promise<Buffer> {
  const stat = await handle.stat()
  if (!stat.isFile() || stat.nlink !== 1) throw fail(invalid)
  if (stat.size > maxBytes) throw fail(limit)
  const buffer = Buffer.alloc(stat.size + 1)
  let offset = 0
  while (offset < buffer.length) {
    signal?.throwIfAborted()
    const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset)
    if (!bytesRead) break
    offset += bytesRead
  }
  if (stat.size !== offset) throw fail(conflict)
  return buffer.subarray(0, offset)
}

// Keep the exact bytes we wrote, including partial writes, to avoid undoing another writer's changes.
async function replace(
  handle: FileHandle,
  current: { data: Buffer; size: number },
  next: Buffer,
  signal?: AbortSignal
): Promise<void> {
  let offset = 0
  while (offset < next.length) {
    signal?.throwIfAborted()
    const { bytesWritten } = await handle.write(next, offset, next.length - offset, offset)
    if (!bytesWritten) throw fail(conflict)
    next.copy(current.data, offset, offset, offset + bytesWritten)
    offset += bytesWritten
    current.size = Math.max(current.size, offset)
  }
  signal?.throwIfAborted()
  await handle.truncate(next.length)
  current.size = next.length
  signal?.throwIfAborted()
}

// Candidate branches are immutable overlays. Only commit() opens writable file descriptors.
export class RsiWorkspace {
  readonly root: string
  private readonly rootStat?: Stats
  private readonly pathKey: (path: string) => string
  private originals: Originals = {}
  private observed = new Map<string, { path: string; hash: string }>()
  private committing = false
  private readonly paged: boolean

  constructor(
    root: string,
    private readonly remote?: RemoteProjectFiles,
    options: { pagedReview?: boolean } = {}
  ) {
    this.paged = !remote && options.pagedReview === true
    this.pathKey = remote ? (path) => path : key
    if (remote) {
      this.root = remote.root
      return
    }
    if (
      !isAbsolute(root) ||
      /^[/\\]{2}/.test(root) ||
      (process.platform === 'win32' && !/^[a-z]:[/\\]/i.test(root)) ||
      !lstatSync(resolve(root)).isDirectory()
    )
      throw fail(invalid)
    this.root = realpathSync.native(root)
    if (
      this.root === parse(this.root).root ||
      this.root
        .split(/[/\\]/)
        .some((part) => /^\.(?:git|hg|svn|ssh|aws|azure|gnupg|kube)$/i.test(part))
    )
      throw fail(invalid)
    this.rootStat = lstatSync(this.root)
  }

  dump(): Originals {
    const saved = { ...this.originals }
    for (const { path, hash } of this.observed.values()) saved[path] = hash
    return saved
  }

  restore(saved: Originals): void {
    if (this.committing) throw fail(conflict)
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw fail(invalid)
    const originals: Originals = {}
    const observed = new Map<string, { path: string; hash: string }>()
    const paths = Object.keys(saved)
    if (paths.length > MAX_DEPENDENCIES + MAX_FILES * 2) throw fail(limit)
    if (new Set(paths.map(this.pathKey)).size !== paths.length) throw fail(invalid)
    for (const path of paths) {
      if (normalize(path) !== path) throw fail(invalid)
      const value = saved[path]
      if (typeof value === 'string' && value.startsWith(DIGEST_PREFIX)) {
        if (!/^[a-f0-9]{64}$/.test(value.slice(DIGEST_PREFIX.length))) throw fail(invalid)
        observed.set(this.pathKey(path), { path, hash: value })
      } else originals[path] = value
    }
    if (observed.size > MAX_DEPENDENCIES) throw fail(limit)
    validate(originals, true, this.pathKey, this.paged)
    this.originals = originals
    this.observed = observed
  }

  private path(raw: string): string {
    const path = normalize(raw)
    return (
      this.observed.get(this.pathKey(path))?.path ??
      Object.keys(this.originals).find((p) => this.pathKey(p) === this.pathKey(path)) ??
      path
    )
  }

  // Recheck every component, including existing parents of a proposed new file. Never mkdir recursively.
  private async inspect(
    path: string,
    directory = false,
    created?: Map<string, Stats>
  ): Promise<Stats | undefined> {
    if (!this.rootStat) throw fail(invalid)
    const root = await lstat(this.root)
    if (!root.isDirectory() || !sameFile(this.rootStat, root)) throw fail(conflict)
    if (!path) return root
    let prefix = ''
    for (const part of path.split('/')) {
      prefix = prefix ? prefix + '/' + part : part
      const absolute = join(this.root, prefix)
      const wantDir = directory || prefix !== path
      let stat: Stats
      try {
        stat = await lstat(absolute)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        if (!created || !wantDir) return
        await mkdir(absolute)
        stat = await lstat(absolute)
        created.set(prefix, stat)
      }
      if (
        stat.isSymbolicLink() ||
        (wantDir ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)
      )
        throw fail(invalid)
      if (key(await realpath(absolute)) !== key(absolute)) throw fail(invalid)
      if (prefix === path) return stat
    }
    return undefined
  }

  private async disk(
    path: string,
    budget?: { remaining: number },
    maxBytes = MAX_FILE,
    signal?: AbortSignal
  ): Promise<string | undefined> {
    signal?.throwIfAborted()
    if (this.remote) return this.remote.read(path, budget)
    const stat = await this.inspect(path)
    if (!stat) return undefined
    if (stat.size > maxBytes) throw fail(limit)
    if (budget) {
      budget.remaining -= stat.size
      if (budget.remaining < 0) return undefined
    }
    const handle = await open(join(this.root, path), 'r')
    try {
      if (!sameFile(stat, await handle.stat())) throw fail(conflict)
      const data = await bytes(handle, maxBytes, signal)
      signal?.throwIfAborted()
      const text = data.toString('utf8')
      if (!Buffer.from(text).equals(data)) throw fail(invalid)
      validateText(text, maxBytes)
      return text
    } finally {
      await handle.close()
    }
  }

  private observe(path: string, text: string | undefined, inspection = false): void {
    if (Object.hasOwn(this.originals, path)) return
    const previous = this.observed.get(this.pathKey(path))
    if (text === undefined) {
      if (previous) throw fail(conflict)
      if (Object.keys(this.originals).length >= MAX_FILES * 2) throw fail(limit)
      this.originals[path] = null
      return
    }
    const hash = digest(text)
    if (previous && previous.hash !== hash) throw fail(conflict)
    if (!inspection && !previous && this.observed.size >= MAX_DEPENDENCIES) throw fail(limit)
    this.observed.set(this.pathKey(path), { path, hash })
  }

  /** One inventory per local analysis. Paths are only candidates until validated by source(). */
  async sourcePaths(signal: AbortSignal): Promise<string[]> {
    const paths: string[] = []
    const dirs = ['']
    while (dirs.length) {
      signal.throwIfAborted()
      const dir = dirs.pop()!
      try {
        if (!(await this.inspect(dir, true))) continue
        for await (const entry of await opendir(join(this.root, dir))) {
          signal.throwIfAborted()
          if (entry.isSymbolicLink() || !allowedPart(entry.name)) continue
          const path = dir ? dir + '/' + entry.name : entry.name
          if (path.length > MAX_PATH || path.split('/').length > MAX_DEPTH) continue
          if (entry.isDirectory()) dirs.push(path)
          else if (entry.isFile()) paths.push(path)
        }
      } catch (error) {
        signal.throwIfAborted()
        if (!dir) throw error
        // Disappearing or inaccessible subdirectories are not search results.
      }
    }
    return paths
  }

  /** Only sources shown to the agent become dependencies of a transient analysis.
   * A later write must still go through the normal stage and approval path. */
  async source(raw: string, files: RsiFiles, signal: AbortSignal) {
    const path = this.path(raw)
    signal.throwIfAborted()
    if (Object.hasOwn(files, path)) {
      validateText(files[path], this.paged ? Infinity : MAX_FILE)
      return { path, text: files[path], observe: () => {} }
    }
    const text = await this.disk(path, undefined, MAX_SOURCE, signal)
    if (text === undefined) throw fail(invalid)
    return { path, text, observe: () => this.observe(path, text, true) }
  }

  async original(raw: string): Promise<string | undefined> {
    const path = this.path(raw)
    if (Object.hasOwn(this.originals, path)) return this.originals[path] ?? undefined
    const text = await this.disk(path, undefined, this.paged ? MAX_SOURCE : MAX_FILE)
    this.observe(path, text)
    return text
  }

  async read(raw: string, files: RsiFiles): Promise<string> {
    const path = this.path(raw)
    if (Object.hasOwn(files, path)) {
      validateText(files[path], this.paged ? Infinity : MAX_FILE)
      return files[path]
    }
    const value = await this.original(path)
    if (value === undefined) throw fail(invalid)
    return value
  }

  async stage(files: RsiFiles, raw: string, content: string): Promise<RsiFiles> {
    if (this.committing) throw fail(conflict)
    const path = this.path(raw)
    validateText(content, this.paged ? Infinity : MAX_FILE)
    const before = await this.original(path)
    const next = { ...files }
    if (before === content) delete next[path]
    else next[path] = content
    validate(next, false, this.pathKey, this.paged)
    if (before !== content && !Object.hasOwn(this.originals, path)) {
      const originals = { ...this.originals, [path]: before ?? null }
      validate(originals, true, this.pathKey, this.paged)
      this.originals = originals
      this.observed.delete(this.pathKey(path))
    }
    return next
  }

  async search(query: string, files: RsiFiles, signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted()
    validate(files, false, this.pathKey, this.paged)
    const needle = query.trim().toLowerCase()
    const pathNeedle = needle.replace(/\\/g, '/')
    if (!needle || needle.length > 256) throw fail(invalid)
    const hits: string[] = []
    const seen = new Set<string>()
    const budget = { remaining: 8 * 1024 * 1024 }
    let entries = 0
    // A remote read can require several SFTP round trips per path component.
    const deadline = Date.now() + (this.remote ? 30000 : 5000)
    const full = () =>
      signal?.aborted || hits.length >= 40 || budget.remaining <= 0 || Date.now() > deadline
    const scan = (path: string, text: string): void => {
      const lines = text.split(/\r?\n/)
      const matches: string[] = []
      for (let i = 0; i < lines.length && matches.length < 5; i++) {
        const at = lines[i].toLowerCase().indexOf(needle)
        if (at < 0) continue
        matches.push(
          `${path}:${i + 1}: ${lines[i].slice(Math.max(0, at - 80), at + needle.length + 120)}`
        )
      }
      if (!matches.length && path.toLowerCase().includes(pathNeedle))
        matches.push(`${path}:1: ${lines[0].slice(0, 200)}`)
      if (matches.length) {
        if (!Object.hasOwn(files, path)) this.observe(path, text)
        hits.push(...matches)
      }
    }
    for (const [path, text] of Object.entries({ ...this.originals, ...files })) {
      seen.add(this.pathKey(path))
      if (text !== null) scan(path, text)
      if (full()) break
    }
    // Walk the requested subtree and source directories first. Shallow asset metadata
    // must not fill the discovery or file-read budget before we reach the source.
    const dirs = ['']
    let next = 0
    const targeted: string[] = []
    const sources: string[] = []
    const candidates: { path: string; rank: number }[] = []
    const sourceDir = /(?:^|\/)(?:src|sources?|scripts?|code)(?:\/|$)/i
    const symbol = /^(?:class|struct|interface|enum|function|def)\s+(\w+)/.exec(needle)?.[1]
    const searchRank = (path: string, name: string) => {
      if (path === pathNeedle || path.endsWith('/' + pathNeedle)) return 0
      if (name.endsWith('.meta') && !pathNeedle.includes('.meta')) return 5
      if (path.includes(pathNeedle)) return 1
      if (symbol && name.startsWith(symbol + '.')) return 2
      return sourceDir.test(path) ? 3 : 4
    }
    // Keep most of the SSH budget for validated text reads.
    const discoverBy = deadline - (this.remote ? 20000 : 2000)
    const discover = () => !full() && entries < 12000 && Date.now() <= discoverBy
    while (discover()) {
      const dir = targeted.pop() ?? sources.pop() ?? dirs[next++]
      if (dir === undefined) break
      try {
        if (!this.remote && !(await this.inspect(dir, true))) continue
        const children = this.remote
          ? await this.remote.entries(dir)
          : await opendir(join(this.root, dir))
        for await (const entry of children) {
          if (!discover()) break
          entries++
          if (entry.isSymbolicLink() || !allowedPart(entry.name)) continue
          const path = dir ? dir + '/' + entry.name : entry.name
          if (
            path.length > MAX_PATH ||
            path.split('/').length > MAX_DEPTH ||
            seen.has(this.pathKey(path))
          )
            continue
          const lower = path.toLowerCase()
          if (entry.isDirectory()) {
            if (pathNeedle.startsWith(lower + '/') || lower.includes(pathNeedle))
              targeted.push(path)
            else if (sourceDir.test(path)) sources.push(path)
            else dirs.push(path)
          } else if (entry.isFile()) {
            candidates.push({ path, rank: searchRank(lower, entry.name.toLowerCase()) })
          }
        }
      } catch (error) {
        if (this.remote && !dir) throw error
        // An unreadable or concurrently removed directory is not a search result.
      }
    }
    candidates.sort((a, b) => a.rank - b.rank)
    const width = this.remote ? 6 : 1
    const count = Math.min(candidates.length, 1000)
    for (let i = 0; i < count && !full(); i += width) {
      const batch = candidates.slice(i, Math.min(i + width, count))
      const texts = await Promise.all(
        batch.map(({ path }) => this.disk(path, budget).catch(() => undefined))
      )
      for (const [j, text] of texts.entries()) {
        if (text !== undefined) scan(batch[j].path, text)
      }
    }
    signal?.throwIfAborted()
    // A lost connection or revoked host must not masquerade as an empty result.
    if (this.remote) await this.remote.assertRoot()
    return hits.slice(0, 40).join('\n').slice(0, 12000)
  }

  async assertFresh(files: RsiFiles, signal?: AbortSignal): Promise<void> {
    validate(files, false, this.pathKey, this.paged)
    await this.verify(files, false, signal)
  }

  private async verify(files: RsiFiles, applied: boolean, signal?: AbortSignal): Promise<void> {
    for (const path of Object.keys(files)) {
      if (!Object.hasOwn(this.originals, path)) throw fail(conflict)
    }
    if (this.remote) await this.remote.assertRoot()
    else await this.inspect('')
    for (const { path, hash } of this.observed.values()) {
      signal?.throwIfAborted()
      const value = await this.disk(path, undefined, MAX_SOURCE, signal)
      if (value === undefined || digest(value) !== hash) throw fail(conflict)
    }
    for (const [path, original] of Object.entries(this.originals)) {
      signal?.throwIfAborted()
      const expected = applied && Object.hasOwn(files, path) ? files[path] : original
      const bound =
        this.paged && expected ? Math.max(MAX_FILE, Buffer.byteLength(expected)) : MAX_FILE
      if (((await this.disk(path, undefined, bound, signal)) ?? null) !== expected)
        throw fail(conflict)
    }
    signal?.throwIfAborted()
  }

  async commit(files: RsiFiles, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted()
    if (this.committing) throw fail(conflict)
    validate(files, false, this.pathKey, this.paged)
    const selected = { ...files }
    const handles: FileHandle[] = []
    const undo: Array<() => Promise<void>> = []
    const created = new Map<string, Stats>()
    this.committing = true
    try {
      await this.verify(selected, false, signal)
      if (this.remote) {
        await this.remote.commit(
          selected,
          this.originals,
          () => this.verify(selected, true, signal),
          signal
        )
        return
      }
      for (const [path, text] of Object.entries(selected)) {
        signal?.throwIfAborted()
        const before = this.originals[path]
        const absolute = join(this.root, path)
        const stat = await this.inspect(path, false, created)
        signal?.throwIfAborted()
        if (!!stat !== (before !== null)) throw fail(conflict)
        const handle = await open(absolute, stat ? 'r+' : 'wx+', 0o600)
        handles.push(handle)
        const identity = await handle.stat()
        if ((stat && !sameFile(identity, stat)) || !sameFile(identity, await this.inspect(path)))
          throw fail(conflict)
        const previous = Buffer.from(before ?? '')
        const next = Buffer.from(text)
        const current = {
          data: Buffer.alloc(Math.max(previous.length, next.length)),
          size: previous.length
        }
        previous.copy(current.data)
        // A newly created file must be in the undo journal before observing cancellation.
        if (!(await bytes(handle, Math.max(MAX_FILE, previous.length))).equals(previous))
          throw fail(conflict)
        undo.push(async () => {
          if (!sameFile(identity, await this.inspect(path))) throw fail(conflict)
          const actual = await bytes(handle, Math.max(MAX_FILE, current.size))
          if (!actual.equals(current.data.subarray(0, current.size))) throw fail(conflict)
          if (before === null) await unlink(absolute)
          else if (!actual.equals(previous)) await replace(handle, current, previous)
        })
        await replace(handle, current, next, signal)
      }
      await this.verify(selected, true, signal)
      signal?.throwIfAborted()
    } catch (error) {
      let failed = false
      for (const revert of undo.reverse()) {
        try {
          await revert()
        } catch {
          failed = true
        }
      }
      await Promise.allSettled(handles.splice(0).map((handle) => handle.close()))
      for (const [path, stat] of [...created].reverse()) {
        try {
          if (sameFile(stat, await this.inspect(path, true))) await rmdir(join(this.root, path))
        } catch {
          // A concurrent writer may now own the directory. Never remove its contents.
        }
      }
      if (failed) throw fail(incomplete)
      if (['EEXIST', 'ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException)?.code ?? ''))
        throw fail(conflict)
      throw error
    } finally {
      await Promise.allSettled(handles.map((handle) => handle.close()))
      this.committing = false
    }
  }
}
