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

const MAX_FILE = 256 * 1024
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
  if (typeof value !== 'string') throw fail(invalid)
  if (value.length > MAX_FILE || Buffer.byteLength(value) > MAX_FILE) throw fail(limit)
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

function validate(files: Originals, snapshot = false): void {
  if (!files || typeof files !== 'object' || Array.isArray(files)) throw fail(invalid)
  const multiplier = snapshot ? 2 : 1
  const paths = Object.keys(files)
  if (paths.length > MAX_FILES * multiplier) throw fail(limit)
  const names = new Set(paths.map(key))
  if (names.size !== paths.length) throw fail(invalid)
  let size = 0
  for (const path of paths) {
    if (normalize(path) !== path) throw fail(invalid)
    if (
      !snapshot &&
      path.split('/').some((_, i, parts) => i > 0 && names.has(key(parts.slice(0, i).join('/'))))
    )
      throw fail(invalid)
    const content = files[path]
    if (snapshot && content === null) continue
    if (content === null) throw fail(invalid)
    size += checkProjectText(content)
    if (size > MAX_TOTAL * multiplier) throw fail(limit)
  }
}

function sameFile(a: Stats, b: Stats | undefined): boolean {
  return !!b && a.dev === b.dev && a.ino === b.ino
}

async function bytes(handle: FileHandle): Promise<Buffer> {
  const stat = await handle.stat()
  if (!stat.isFile() || stat.nlink !== 1) throw fail(invalid)
  if (stat.size > MAX_FILE) throw fail(limit)
  const buffer = Buffer.alloc(stat.size + 1)
  let offset = 0
  while (offset < buffer.length) {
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
  private readonly rootStat: Stats
  private originals: Originals = {}
  private observed = new Map<string, { path: string; hash: string }>()
  private committing = false

  constructor(root: string) {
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
    if (new Set(paths.map(key)).size !== paths.length) throw fail(invalid)
    for (const path of paths) {
      if (normalize(path) !== path) throw fail(invalid)
      const value = saved[path]
      if (typeof value === 'string' && value.startsWith(DIGEST_PREFIX)) {
        if (!/^[a-f0-9]{64}$/.test(value.slice(DIGEST_PREFIX.length))) throw fail(invalid)
        observed.set(key(path), { path, hash: value })
      } else originals[path] = value
    }
    if (observed.size > MAX_DEPENDENCIES) throw fail(limit)
    validate(originals, true)
    this.originals = originals
    this.observed = observed
  }

  private path(raw: string): string {
    const path = normalize(raw)
    return (
      this.observed.get(key(path))?.path ??
      Object.keys(this.originals).find((p) => key(p) === key(path)) ??
      path
    )
  }

  // Recheck every component, including existing parents of a proposed new file. Never mkdir recursively.
  private async inspect(
    path: string,
    directory = false,
    created?: Map<string, Stats>
  ): Promise<Stats | undefined> {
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

  private async disk(path: string, budget?: { remaining: number }): Promise<string | undefined> {
    const stat = await this.inspect(path)
    if (!stat) return undefined
    if (stat.size > MAX_FILE) throw fail(limit)
    if (budget) {
      budget.remaining -= stat.size
      if (budget.remaining < 0) return undefined
    }
    const handle = await open(join(this.root, path), 'r')
    try {
      if (!sameFile(stat, await handle.stat())) throw fail(conflict)
      const data = await bytes(handle)
      const text = data.toString('utf8')
      if (!Buffer.from(text).equals(data)) throw fail(invalid)
      checkProjectText(text)
      return text
    } finally {
      await handle.close()
    }
  }

  private observe(path: string, text: string | undefined): void {
    if (Object.hasOwn(this.originals, path)) return
    const previous = this.observed.get(key(path))
    if (text === undefined) {
      if (previous) throw fail(conflict)
      if (Object.keys(this.originals).length >= MAX_FILES * 2) throw fail(limit)
      this.originals[path] = null
      return
    }
    const hash = digest(text)
    if (previous && previous.hash !== hash) throw fail(conflict)
    if (!previous && this.observed.size >= MAX_DEPENDENCIES) throw fail(limit)
    this.observed.set(key(path), { path, hash })
  }

  async original(raw: string): Promise<string | undefined> {
    const path = this.path(raw)
    if (Object.hasOwn(this.originals, path)) return this.originals[path] ?? undefined
    const text = await this.disk(path)
    this.observe(path, text)
    return text
  }

  async read(raw: string, files: RsiFiles): Promise<string> {
    const path = this.path(raw)
    if (Object.hasOwn(files, path)) {
      checkProjectText(files[path])
      return files[path]
    }
    const value = await this.original(path)
    if (value === undefined) throw fail(invalid)
    return value
  }

  async stage(files: RsiFiles, raw: string, content: string): Promise<RsiFiles> {
    if (this.committing) throw fail(conflict)
    const path = this.path(raw)
    checkProjectText(content)
    const before = await this.original(path)
    const next = { ...files }
    if (before === content) delete next[path]
    else next[path] = content
    validate(next)
    if (before !== content && !Object.hasOwn(this.originals, path)) {
      const originals = { ...this.originals, [path]: before ?? null }
      validate(originals, true)
      this.originals = originals
      this.observed.delete(key(path))
    }
    return next
  }

  async search(query: string, files: RsiFiles): Promise<string> {
    validate(files)
    const needle = query.trim().toLowerCase()
    const pathNeedle = needle.replace(/\\/g, '/')
    if (!needle || needle.length > 256) throw fail(invalid)
    const hits: string[] = []
    const seen = new Set<string>()
    const budget = { remaining: 8 * 1024 * 1024 }
    let entries = 0
    const deadline = Date.now() + 5000
    const full = () => hits.length >= 40 || budget.remaining <= 0 || Date.now() > deadline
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
      seen.add(key(path))
      if (text !== null) scan(path, text)
      if (full()) break
    }
    // Discover names first so a deep source file can be found even after 1,000 shallow files.
    const dirs = ['']
    const byName: string[] = []
    const byContent: string[] = []
    // Reserve time for actual text reads even in projects with many subdirectories.
    const foundEnough = () =>
      entries >= 12000 || byName.length >= 1000 || Date.now() > deadline - 2000
    for (const dir of dirs) {
      if (full() || foundEnough()) break
      try {
        if (!(await this.inspect(dir, true))) continue
        for await (const entry of await opendir(join(this.root, dir))) {
          if (full() || foundEnough()) break
          entries++
          if (entry.isSymbolicLink() || !allowedPart(entry.name)) continue
          const path = dir ? dir + '/' + entry.name : entry.name
          if (path.length > MAX_PATH || path.split('/').length > MAX_DEPTH || seen.has(key(path)))
            continue
          if (entry.isDirectory()) dirs.push(path)
          else if (entry.isFile()) {
            if (path.toLowerCase().includes(pathNeedle)) byName.push(path)
            else if (byContent.length < 1000) byContent.push(path)
          }
        }
      } catch {
        // An unreadable or concurrently removed directory is not a search result.
      }
    }
    for (const path of [...byName, ...byContent].slice(0, 1000)) {
      if (full()) break
      const text = await this.disk(path, budget).catch(() => undefined)
      if (text !== undefined) scan(path, text)
    }
    return hits.slice(0, 40).join('\n').slice(0, 12000)
  }

  async assertFresh(files: RsiFiles): Promise<void> {
    validate(files)
    await this.verify(files, false)
  }

  private async verify(files: RsiFiles, applied: boolean, signal?: AbortSignal): Promise<void> {
    for (const path of Object.keys(files)) {
      if (!Object.hasOwn(this.originals, path)) throw fail(conflict)
    }
    await this.inspect('')
    for (const { path, hash } of this.observed.values()) {
      signal?.throwIfAborted()
      const value = await this.disk(path)
      if (value === undefined || digest(value) !== hash) throw fail(conflict)
    }
    for (const [path, original] of Object.entries(this.originals)) {
      signal?.throwIfAborted()
      const expected = applied && Object.hasOwn(files, path) ? files[path] : original
      if (((await this.disk(path)) ?? null) !== expected) throw fail(conflict)
    }
    signal?.throwIfAborted()
  }

  async commit(files: RsiFiles, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted()
    if (this.committing) throw fail(conflict)
    validate(files)
    const selected = { ...files }
    const handles: FileHandle[] = []
    const undo: Array<() => Promise<void>> = []
    const created = new Map<string, Stats>()
    this.committing = true
    try {
      await this.verify(selected, false, signal)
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
        if (!(await bytes(handle)).equals(previous)) throw fail(conflict)
        undo.push(async () => {
          if (!sameFile(identity, await this.inspect(path))) throw fail(conflict)
          const actual = await bytes(handle)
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
