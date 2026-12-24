import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, relative } from 'node:path'
import {
  GAME_PLAY_PROJECT_ROOT,
  LEGACY_GAME_PLAY_PROJECT_ROOT,
  gamePlayJobError,
  gamePlayJobIdOf
} from '@shared/gamePlayJob'

const MAX_FILES = 8192
const MAX_BYTES = 256 * 1024 * 1024
const MAX_METADATA = 4 * 1024 * 1024
const ignore = new Set(['node_modules', 'dist', 'coverage'])
export const MAX_GAME_HTML = 8 * 1024 * 1024

export interface SourceFile {
  path: string
  bytes: number
  hash: string
}

export function badGamePath(): never {
  throw new Error(gamePlayJobError('BAD_PROJECT'))
}

function validPart(name: string) {
  return (
    name &&
    !/[\\/:\0]/.test(name) &&
    !/[. ]$/.test(name) &&
    !/^(?:con|aux|prn|nul|(?:com|lpt)\d)(?:\.|$)/i.test(name)
  )
}

function included(part: string) {
  return !part.startsWith('.') && !ignore.has(part.toLowerCase())
}

/** root is canonical. Check every directory, including Windows junctions, before writing. */
export function safeDirectory(root: string, path: string, create = false): string {
  let dir = root
  for (const part of path.split('/')) {
    if (!validPart(part)) badGamePath()
    dir = join(dir, part)
    if (create && !lstatSync(dir, { throwIfNoEntry: false })) mkdirSync(dir)
    if (!lstatSync(dir).isDirectory() || relative(dir, realpathSync.native(dir))) badGamePath()
  }
  return dir
}

export function regularFile(file: string) {
  const info = lstatSync(file, { throwIfNoEntry: false })
  if (info && (!info.isFile() || info.nlink !== 1 || relative(file, realpathSync.native(file))))
    badGamePath()
  return info
}

export function checkedBytes(file: string, max = MAX_METADATA): Buffer {
  const info = regularFile(file)
  if (!info) badGamePath()
  if (info.size > max) throw new Error(gamePlayJobError('SNAPSHOT_SIZE'))
  const fd = openSync(file, 'r')
  try {
    const check = fstatSync(fd)
    if (
      check.dev !== info.dev ||
      check.ino !== info.ino ||
      check.size !== info.size ||
      check.nlink !== 1
    )
      badGamePath()
    const bytes = readFileSync(fd)
    if (bytes.length !== info.size || fstatSync(fd).mtimeMs !== check.mtimeMs)
      throw new Error(gamePlayJobError('SOURCE_CHANGED'))
    return bytes
  } finally {
    closeSync(fd)
  }
}

export function digest(data: Buffer) {
  return createHash('sha256').update(data).digest('hex')
}

/** Immutable content-addressed object used by both checkpoints and unpublished edits. */
export function storeGameObject(store: string, bytes: Buffer) {
  const hash = digest(bytes)
  const file = join(store, hash)
  if (!regularFile(file)) writeFileSync(file, bytes, { flag: 'wx' })
  else if (digest(checkedBytes(file, bytes.length)) !== hash) badGamePath()
  return hash
}

/** All game-owned files, including nested art, scripts, design and balancing data.
 * Package caches, build output and private dotfiles (.env, .git, .npmrc) stay local. */
export function scanGameSource(project: string, store?: string): SourceFile[] {
  const files: SourceFile[] = []
  let remaining = MAX_BYTES
  let visits = 0
  function walk(dir: string, prefix: string, depth: number): void {
    if (depth > 48) badGamePath()
    for (const child of readdirSync(dir, { withFileTypes: true })) {
      const name = child.name
      if (!included(name)) continue
      if (!validPart(name) || child.isSymbolicLink()) badGamePath()
      if (++visits > MAX_FILES) throw new Error(gamePlayJobError('SNAPSHOT_SIZE'))
      const path = prefix + name
      if (child.isDirectory()) {
        walk(safeDirectory(dir, name), path + '/', depth + 1)
        continue
      }
      if (!child.isFile()) badGamePath()
      const bytes = checkedBytes(join(dir, name), remaining)
      remaining -= bytes.length
      const hash = store ? storeGameObject(store, bytes) : digest(bytes)
      files.push({ path, bytes: bytes.length, hash })
    }
  }
  walk(project, '', 0)
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

export function checkManifest(files: SourceFile[]): void {
  if (!Array.isArray(files) || files.length > MAX_FILES) badGamePath()
  let remaining = MAX_BYTES
  const names = new Set<string>()
  for (const file of files) {
    if (
      !file ||
      typeof file.path !== 'string' ||
      file.path.length > 4096 ||
      !file.path.split('/').every((part) => validPart(part) && included(part)) ||
      typeof file.hash !== 'string' ||
      !/^[0-9a-f]{64}$/.test(file.hash) ||
      !Number.isSafeInteger(file.bytes) ||
      file.bytes < 0 ||
      file.bytes > remaining
    )
      badGamePath()
    remaining -= file.bytes
    const key = process.platform === 'win32' ? file.path.toLowerCase() : file.path
    if (names.has(key)) badGamePath()
    names.add(key)
  }
}

export function readSourceFile(store: string, source: SourceFile) {
  if (!/^[0-9a-f]{64}$/.test(source.hash)) badGamePath()
  const bytes = checkedBytes(join(store, source.hash), source.bytes)
  if (bytes.length !== source.bytes || digest(bytes) !== source.hash)
    throw new Error(gamePlayJobError('VERSION_CORRUPT'))
  return bytes
}

export function newProjectPath(id: string): string {
  return GAME_PLAY_PROJECT_ROOT + '/' + id + '/project'
}

/** Copy once into a fresh sibling. Never move/delete the legacy tree or merge with
 * an existing game. npm will reinstall dependencies from the preserved lockfile. */
export function migrateLegacyGameProject(workspace: string, projectRelativeDir: string): string {
  const id = gamePlayJobIdOf(projectRelativeDir)
  if (!id) badGamePath()
  const path = newProjectPath(id)
  if (projectRelativeDir === path) return path
  if (projectRelativeDir !== LEGACY_GAME_PLAY_PROJECT_ROOT + '/' + id + '/project') badGamePath()
  const root = realpathSync.native(workspace)
  const games = safeDirectory(root, GAME_PLAY_PROJECT_ROOT, true)
  const target = join(games, id)
  if (lstatSync(target, { throwIfNoEntry: false })) {
    safeDirectory(root, path)
    if (checkedBytes(join(target, '.migrated-from')).toString() !== projectRelativeDir)
      badGamePath()
    return path
  }
  const legacy = safeDirectory(root, projectRelativeDir)
  if (!regularFile(join(legacy, 'src/main.js')) || !regularFile(join(legacy, 'package.json')))
    badGamePath()
  // Do not silently change npm install behavior for customized legacy projects.
  if (regularFile(join(legacy, '.npmrc'))) badGamePath()
  const staged = join(games, '.migrate-' + randomUUID())
  mkdirSync(staged)
  try {
    const project = safeDirectory(staged, 'project', true)
    for (const file of scanGameSource(legacy)) {
      const dest = join(project, file.path)
      mkdirSync(dirname(dest), { recursive: true })
      const bytes = checkedBytes(join(legacy, file.path), file.bytes)
      if (digest(bytes) !== file.hash) throw new Error(gamePlayJobError('SOURCE_CHANGED'))
      writeFileSync(dest, bytes, { flag: 'wx' })
    }
    const metadata = join(dirname(legacy), 'mode.json')
    if (regularFile(metadata)) writeFileSync(join(staged, 'mode.json'), checkedBytes(metadata))
    if (lstatSync(join(legacy, 'dist'), { throwIfNoEntry: false })) {
      const playable = join(safeDirectory(legacy, 'dist'), 'single.html')
      if (regularFile(playable)) {
        writeFileSync(
          join(safeDirectory(project, 'dist', true), 'single.html'),
          checkedBytes(playable, MAX_GAME_HTML)
        )
      }
    }
    writeFileSync(join(staged, '.migrated-from'), projectRelativeDir)
    if (lstatSync(target, { throwIfNoEntry: false })) badGamePath()
    renameSync(staged, target)
    return path
  } catch (error) {
    rmSync(staged, { recursive: true, force: true })
    throw error
  }
}
