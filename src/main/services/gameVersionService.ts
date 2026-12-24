import { randomUUID } from 'node:crypto'
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, isAbsolute, join, parse, relative } from 'node:path'
import JSZip from 'jszip'
import { gamePlayJobError, gamePlayJobIdOf, type GamePlayJobSnapshot } from '@shared/gamePlayJob'
import type {
  GameVersion,
  GameVersionChange,
  GameVersionInput,
  GameVersionResult
} from '@shared/gameVersions'
import { projectService } from './projectService'
import { writeJsonAtomic } from '../repositories/jsonFile'
import {
  MAX_GAME_HTML,
  badGamePath,
  checkedBytes,
  checkManifest,
  digest,
  migrateLegacyGameProject,
  newProjectPath,
  readSourceFile,
  regularFile,
  safeDirectory,
  scanGameSource,
  type SourceFile
} from './gameProjectStorage'

export { migrateLegacyGameProject } from './gameProjectStorage'

interface Manifest {
  version: GameVersion
  sources: SourceFile[]
  htmlHash?: string
}

const validId = (id: unknown): id is string =>
  typeof id === 'string' && /^\d{13}-[0-9a-f-]{36}$/.test(id)
let lastTimestamp = 0

function locations(root: string, projectRelativeDir: string, create = false) {
  const id = gamePlayJobIdOf(projectRelativeDir)
  if (!id || projectRelativeDir !== newProjectPath(id)) badGamePath()
  const project = safeDirectory(realpathSync.native(root), projectRelativeDir)
  const base = dirname(project)
  const versions = safeDirectory(base, 'versions', create)
  const store = safeDirectory(versions, '.objects', create)
  return { id, project, versions, store, projectRelativeDir }
}

type Locations = ReturnType<typeof locations>

function readVersion(game: Locations, id: string): Manifest {
  if (!validId(id)) badGamePath()
  const dir = safeDirectory(game.versions, id)
  const raw = JSON.parse(checkedBytes(join(dir, 'manifest.json')).toString()) as Manifest
  checkManifest(raw.sources)
  const { version, htmlHash } = raw
  const report = version?.report
  const smoke = report?.smoke
  const lines = (value: unknown) =>
    Array.isArray(value) && value.every((v) => typeof v === 'string')
  if (
    version?.id !== id ||
    typeof version.label !== 'string' ||
    typeof version.createdAt !== 'string' ||
    !Number.isFinite(Date.parse(version.createdAt)) ||
    version.files !== raw.sources.length ||
    version.bytes !== raw.sources.reduce((total, file) => total + file.bytes, 0) ||
    !['passed', 'failed', 'checkpoint'].includes(version.status) ||
    (version.status === 'checkpoint') !== !report ||
    (report &&
      (report.projectRelativeDir !== game.projectRelativeDir ||
        report.jobId !== game.id ||
        report.status !== (version.status === 'passed' ? 'done' : 'error') ||
        !['2d', '3d', 'auto'].includes(report.mode) ||
        typeof report.updatedAt !== 'string' ||
        !lines(report.logs) ||
        (report.buildHtmlRelativePath !== undefined &&
          report.buildHtmlRelativePath !== game.projectRelativeDir + '/dist/single.html'))) ||
    (smoke && (!lines(smoke.errors) || !lines(smoke.warnings) || !smoke.metrics))
  )
    badGamePath()
  // An edited manifest cannot point the player at an arbitrary external path.
  delete version.entry
  if (version.status === 'passed') {
    if (
      smoke?.ok !== true ||
      typeof htmlHash !== 'string' ||
      !/^[0-9a-f]{64}$/.test(htmlHash) ||
      !regularFile(join(dir, 'single.html'))
    )
      throw new Error(gamePlayJobError('VERSION_CORRUPT'))
    version.entry =
      game.projectRelativeDir.slice(0, -'project'.length) + 'versions/' + id + '/single.html'
  }
  return raw
}

function readPlayable(game: Locations, version: Manifest) {
  if (!version.version.entry) return
  const dir = safeDirectory(game.versions, version.version.id)
  const html = checkedBytes(join(dir, 'single.html'), MAX_GAME_HTML)
  if (digest(html) !== version.htmlHash) throw new Error(gamePlayJobError('VERSION_CORRUPT'))
  return html
}

function playableHead(game: Locations): string | undefined {
  const file = join(game.versions, 'head.json')
  if (!regularFile(file)) return
  try {
    const head = JSON.parse(checkedBytes(file).toString())
    return validId(head.playableId) ? head.playableId : undefined
  } catch {
    // Recover the published version from the HTML hash if the pointer was damaged.
    return undefined
  }
}

function history(game: Locations): GameVersionResult {
  const out: GameVersion[] = []
  let currentId: string | undefined
  const head = playableHead(game)
  let currentHash: string | undefined
  if (lstatSync(join(game.project, 'dist'), { throwIfNoEntry: false })) {
    const file = join(safeDirectory(game.project, 'dist'), 'single.html')
    if (regularFile(file)) currentHash = digest(checkedBytes(file, MAX_GAME_HTML))
  }
  for (const name of readdirSync(game.versions).filter(validId).sort().reverse()) {
    try {
      const entry = readVersion(game, name)
      out.push(entry.version)
      if (
        entry.version.entry &&
        currentHash &&
        entry.htmlHash === currentHash &&
        (!currentId || name === head)
      )
        currentId = name
    } catch {
      // Other save points must remain accessible when one is incomplete.
    }
  }
  return { projectRelativeDir: game.projectRelativeDir, versions: out, currentId }
}

function persist(
  game: Locations,
  sources: SourceFile[],
  label: string,
  report?: GamePlayJobSnapshot,
  unpublishedHtml?: Buffer
): GameVersion {
  const now = Math.max(Date.now(), lastTimestamp + 1)
  lastTimestamp = now
  const id = now + '-' + randomUUID()
  const version: GameVersion = {
    id,
    label: label.trim().slice(0, 120),
    createdAt: new Date(now).toISOString(),
    status: !report
      ? 'checkpoint'
      : report.status === 'done' && report.smoke?.ok
        ? 'passed'
        : 'failed',
    files: sources.length,
    bytes: sources.reduce((n, f) => n + f.bytes, 0),
    report: report && { ...report, logs: report.logs.map((line) => line.slice(0, 2000)) }
  }
  const doc: Manifest = { version, sources }
  const temp = join(game.versions, '.pending-' + id)
  mkdirSync(temp)
  try {
    if (version.status === 'passed') {
      const html =
        unpublishedHtml ??
        checkedBytes(join(safeDirectory(game.project, 'dist'), 'single.html'), MAX_GAME_HTML)
      writeFileSync(join(temp, 'single.html'), html, { flag: 'wx' })
      doc.htmlHash = digest(html)
    }
    const json = JSON.stringify(doc)
    if (Buffer.byteLength(json) > 4 * 1024 * 1024)
      throw new Error(gamePlayJobError('SNAPSHOT_SIZE'))
    writeFileSync(join(temp, 'manifest.json'), json, { flag: 'wx' })
    // On Windows a background file indexer can briefly hold the new directory open.
    // Retry only this unique staging rename. Never replace an existing version.
    const destination = join(game.versions, id)
    for (let attempt = 0; ; attempt++) {
      try {
        renameSync(temp, destination)
        break
      } catch (error) {
        if (
          process.platform !== 'win32' ||
          attempt === 3 ||
          !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '') ||
          lstatSync(destination, { throwIfNoEntry: false })
        )
          throw error
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * (attempt + 1))
      }
    }
  } catch (error) {
    rmSync(temp, { recursive: true, force: true })
    throw error
  }
  if (report && !unpublishedHtml)
    writeJsonAtomic(join(game.versions, 'head.json'), {
      id,
      playableId: version.status === 'passed' ? id : playableHead(game)
    })
  return version
}

/** Freeze the inputs before npm runs, not after the user might have edited them.
 * Unchanged resources share the same immutable object across all snapshots. */
export function captureGameInputs(root: string, path: string): SourceFile[] {
  const game = locations(root, path, true)
  return scanGameSource(game.project, game.store)
}

export function verifyGameInputs(root: string, path: string, before: SourceFile[]): SourceFile[] {
  const after = captureGameInputs(root, path)
  const signature = (files: SourceFile[]) =>
    JSON.stringify(
      files.filter((file) => file.path !== 'package-lock.json' && file.path !== 'game-studio.json')
    )
  if (signature(before) !== signature(after)) throw new Error(gamePlayJobError('SOURCE_CHANGED'))
  return after
}

export function recordGameBuild(root: string, sources: SourceFile[], report: GamePlayJobSnapshot) {
  const game = locations(root, report.projectRelativeDir)
  return persist(game, sources, report.title || game.id, report)
}

export function latestGameBuild(root: string, jobId: string): GamePlayJobSnapshot | null {
  try {
    const game = locations(root, newProjectPath(jobId))
    const head = JSON.parse(checkedBytes(join(game.versions, 'head.json')).toString())
    return readVersion(game, head.id).version.report ?? null
  } catch {
    return null
  }
}

/** One plain-text hunk, bounded to keep large game data and binary assets out of IPC. */
function textDiff(before: Buffer, after: Buffer): string | undefined {
  if (before.includes(0) || after.includes(0)) return
  const decoder = new TextDecoder('utf8', { fatal: true })
  const lines = (bytes: Buffer) => (bytes.length ? decoder.decode(bytes).split(/\r?\n/) : [])
  try {
    const a = lines(before)
    const b = lines(after)
    let start = 0
    while (start < a.length && a[start] === b[start]) start++
    let endA = a.length
    let endB = b.length
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
      endA--
      endB--
    }
    const hunk = (items: string[], end: number, prefix: string) => [
      ...items.slice(start, Math.min(start + 50, end)).map((line) => prefix + line.slice(0, 160)),
      ...(end - start > 50 ? ['…'] : [])
    ]
    return [
      '@@ -' +
        (start + 1) +
        ',' +
        (endA - start) +
        ' +' +
        (start + 1) +
        ',' +
        (endB - start) +
        ' @@',
      ...hunk(a, endA, '-'),
      ...hunk(b, endB, '+')
    ].join('\n')
  } catch {
    return
  }
}

function compare(game: Locations, old: SourceFile[], other?: SourceFile[]): GameVersionChange[] {
  const before = new Map(old.map((f) => [f.path, f]))
  const after = new Map((other ?? scanGameSource(game.project)).map((f) => [f.path, f]))
  const changes: GameVersionChange[] = []
  let budget = 512 * 1024
  for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const a = before.get(path)
    const b = after.get(path)
    if (a?.hash === b?.hash) continue
    const change: GameVersionChange = {
      path,
      kind: !a ? 'added' : !b ? 'deleted' : 'modified',
      beforeBytes: a?.bytes ?? 0,
      afterBytes: b?.bytes ?? 0
    }
    if (budget > 0 && change.beforeBytes + change.afterBytes <= 256 * 1024) {
      const first = a ? readSourceFile(game.store, a) : Buffer.alloc(0)
      const second = !b
        ? Buffer.alloc(0)
        : other
          ? readSourceFile(game.store, b)
          : checkedBytes(join(game.project, path), b.bytes)
      change.diff = textDiff(first, second)
      budget -= change.diff?.length ?? 0
    }
    changes.push(change)
  }
  return changes
}

/** Preserve all work, including newly created files. Stage and validate every new
 * file before touching the working tree; leave dependency caches and dotfiles alone. */
function restore(game: Locations, target: Manifest, expected?: SourceFile[]) {
  const current = scanGameSource(game.project, game.store)
  if (expected && JSON.stringify(expected) !== JSON.stringify(current))
    throw new Error(gamePlayJobError('SOURCE_CHANGED'))
  const backup = persist(game, current, 'Before restore')
  const temp = join(game.versions, '.restore-' + randomUUID())
  mkdirSync(temp)
  const old = new Map(current.map((file) => [file.path, file]))
  const pending = new Set<string>()
  const moves: [string, string][] = []
  function move(from: string, to: string) {
    renameSync(from, to)
    moves.push([from, to])
  }
  let cleanup = true
  try {
    for (const file of target.sources) {
      if (old.get(file.path)?.hash === file.hash) {
        old.delete(file.path)
        continue
      }
      const dest = join(temp, 'next', file.path)
      mkdirSync(dirname(dest), { recursive: true })
      writeFileSync(dest, readSourceFile(game.store, file), { flag: 'wx' })
      pending.add(file.path)
    }
    const html = readPlayable(game, target)
    if (html) {
      const dest = join(temp, 'next', 'dist', 'single.html')
      mkdirSync(dirname(dest), { recursive: true })
      writeFileSync(dest, html, { flag: 'wx' })
      pending.add('dist/single.html')
    }
    for (const path of new Set([...old.keys(), ...pending])) {
      const parts = path.split('/')
      if (parts.length > 1) safeDirectory(game.project, parts.slice(0, -1).join('/'), true)
      const live = join(game.project, path)
      const previous = old.get(path)
      if (regularFile(live)) {
        if (
          path !== 'dist/single.html' &&
          (!previous || digest(checkedBytes(live, previous.bytes)) !== previous.hash)
        )
          throw new Error(gamePlayJobError('SOURCE_CHANGED'))
        const orig = join(temp, 'previous', path)
        mkdirSync(dirname(orig), { recursive: true })
        move(live, orig)
      }
      if (pending.has(path)) move(join(temp, 'next', path), live)
    }
    writeJsonAtomic(join(game.versions, 'head.json'), {
      id: target.version.id,
      backup: backup.id,
      playableId: html ? target.version.id : playableHead(game)
    })
  } catch (error) {
    cleanup = false
    for (const [from, to] of moves.reverse()) renameSync(to, from)
    cleanup = true
    throw error
  } finally {
    if (cleanup) rmSync(temp, { recursive: true, force: true })
  }
}

/** Candidates use the same immutable blobs, but never expose an untested version
 * in history. Only the explicit confirmation handler calls publish. */
export function candidateArchive(root: string, path: string, create = false) {
  const game = locations(root, path, create)
  return {
    store: game.store,
    project: game.project,
    baseline() {
      const sources = scanGameSource(game.project, game.store)
      const checkpoint = persist(game, sources, 'Candidate baseline')
      return { sources, id: checkpoint.id }
    },
    diff: (before: SourceFile[], after: SourceFile[]) => compare(game, before, after),
    publish(before: SourceFile[], after: SourceFile[], html: Buffer, report: GamePlayJobSnapshot) {
      if (
        !report.smoke?.ok ||
        report.status !== 'done' ||
        report.projectRelativeDir !== path ||
        report.jobId !== game.id ||
        !html.length ||
        html.length > MAX_GAME_HTML
      )
        badGamePath()
      checkManifest(after)
      const version = persist(game, after, report.title || game.id, report, html)
      try {
        const target = readVersion(game, version.id)
        if (
          target.htmlHash !== digest(html) ||
          JSON.stringify(target.sources) !== JSON.stringify(after)
        )
          badGamePath()
        restore(game, target, before)
      } catch (error) {
        // Do not advertise a candidate whose transaction failed.
        const dir = safeDirectory(game.versions, version.id)
        rmSync(join(dir, 'manifest.json'), { force: true })
        throw error
      }
      return version.id
    }
  }
}

async function exportVersion(game: Locations, target: Manifest) {
  const html = readPlayable(game, target)
  if (!html) throw new Error(gamePlayJobError('NO_BUILD'))
  const zip = new JSZip()
  for (const file of target.sources)
    zip.file('project/' + file.path, readSourceFile(game.store, file))
  zip.file('play/index.html', html)
  const { report, ...meta } = target.version
  // Never include npm logs, local workspace paths or provider credentials in exports.
  zip.file('version.json', JSON.stringify({ ...meta, smoke: report?.smoke?.status }, null, 2))
  const data = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  const { dialogService } = await import('./dialogService')
  if (
    !projectService.isOpen() ||
    relative(
      game.project,
      join(realpathSync.native(projectService.getRoot()), game.projectRelativeDir)
    )
  )
    throw new Error(gamePlayJobError('PROJECT_CHANGED'))
  return !!(await dialogService.saveBinaryFile({
    data,
    defaultPath: 'game-' + game.id + '-' + target.version.id.slice(0, 13) + '.zip',
    filters: [{ name: 'ZIP', extensions: ['zip'] }]
  }))
}

export async function manageGameVersions(input: GameVersionInput): Promise<GameVersionResult> {
  if (
    !input ||
    typeof input.workspace !== 'string' ||
    !isAbsolute(input.workspace) ||
    !projectService.isOpen() ||
    !['list', 'checkpoint', 'restore', 'diff', 'export'].includes(input.action)
  )
    badGamePath()
  const root = realpathSync.native(input.workspace)
  if (root === parse(root).root || relative(root, realpathSync.native(projectService.getRoot())))
    badGamePath()
  const path = migrateLegacyGameProject(root, input.projectRelativeDir)
  const dir = safeDirectory(root, path)
  if (
    input.action === 'list' &&
    !lstatSync(join(dirname(dir), 'versions'), { throwIfNoEntry: false })
  )
    return { projectRelativeDir: path, versions: [] }
  const game = locations(root, path, input.action === 'checkpoint')
  const result = history(game)
  if (input.action === 'list') return result
  if (input.action === 'checkpoint') {
    const label = typeof input.label === 'string' ? input.label : ''
    const item = persist(game, scanGameSource(game.project, game.store), label || 'Checkpoint')
    result.versions.unshift(item)
    return result
  }
  const id = input.versionId ?? (input.action === 'export' ? result.currentId : undefined)
  if (!id) throw new Error(gamePlayJobError('NO_BUILD'))
  const target = readVersion(game, id)
  if (input.action === 'diff') {
    result.changes = compare(
      game,
      target.sources,
      input.compareTo === undefined ? undefined : readVersion(game, input.compareTo).sources
    )
  } else if (input.action === 'restore') {
    const { getGamePlayJob, forgetGamePlayJob } = await import('./gamePlayJobService')
    if (!projectService.isOpen() || relative(root, realpathSync.native(projectService.getRoot())))
      badGamePath()
    if (getGamePlayJob(game.id)?.status === 'building')
      throw new Error(gamePlayJobError('BUILDING'))
    restore(locations(root, path), target)
    forgetGamePlayJob(game.id)
    return history(game)
  } else {
    result.exported = await exportVersion(game, target)
  }
  return result
}
