import { lstat, opendir, readdir, realpath } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { HarnessFileEntry, ListHarnessFilesResult } from '@shared/ipc'

export const IGNORED_SEARCH_DIRS = new Set([
  '.git',
  'node_modules',
  'out',
  'dist',
  '.next',
  '.nuxt',
  '__pycache__',
  '.venv',
  'venv',
  'Library',
  'Temp',
  'Obj',
  'Logs'
])

const skip = new Set(
  [...IGNORED_SEARCH_DIRS, '.svn', '.hg', '.vs'].map((name) => name.toLowerCase())
)
const MAX_DIRS = 50_000
const MAX_ENTRIES = 1_000_000
const MAX_MATCHES = 200
const MAX_CHILDREN = 2_000
const fileOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function treeComponent(name: string, isDirectory: boolean): boolean {
  if (!name || name === '.' || name === '..' || /[\\/\0:]/.test(name)) return false
  if (process.platform === 'win32' && /[. ]$/.test(name)) return false
  const key = name.toLowerCase()
  return key !== '.git' && (!isDirectory || (!skip.has(key) && key !== '.aiartengine-tmp'))
}

/** Resolve an exact tree entry under a canonical workspace. Never follow nested links. */
export async function resolveWorkspaceTreeEntry(root: string, path: string) {
  if (path.length > 4096) return
  const parts = path.split('/')
  const name = parts.pop()!
  if (path && (!treeComponent(name, false) || !parts.every((part) => treeComponent(part, true))))
    return
  const absPath = join(root, path)
  if (relative(absPath, await realpath(absPath))) return
  const entry = await lstat(absPath)
  if (entry.isDirectory()) {
    if (path && !treeComponent(name, true)) return
  } else if (!path || !entry.isFile()) return
  return { absPath, isDirectory: entry.isDirectory() }
}

/** Read one level, or search file names under a canonical chat workspace without reading contents. */
export async function listWorkspaceEntries(
  root: string,
  directory = '',
  query = ''
): Promise<ListHarnessFilesResult> {
  const start = directory.replace(/\\/g, '/')
  const filter = query.trim().replace(/\\/g, '/').toLowerCase()
  if (
    start.length > 4096 ||
    filter.length > 1024 ||
    (start && !start.split('/').every((part) => treeComponent(part, true)))
  )
    throw new Error('Invalid workspace directory or filter')

  const dirs = [start]
  const entries: HarnessFileEntry[] = []
  const limit = filter ? MAX_MATCHES : MAX_CHILDREN
  const deadline = Date.now() + 3_000
  let scanned = 0
  let truncated = false
  // Stream even a single wide directory, so opening the tree never loads the whole project.
  scan: for (const dir of dirs) {
    if (Date.now() > deadline) {
      truncated = true
      break
    }
    try {
      const absolute = join(root, dir)
      // Check the complete path, including intermediate junctions passed in by the renderer.
      if (relative(absolute, await realpath(absolute))) throw new Error('Linked directory')
      const stream = await opendir(absolute, { bufferSize: 128 })
      for await (const item of stream) {
        if (++scanned > MAX_ENTRIES || Date.now() > deadline) {
          truncated = true
          break scan
        }
        const isDirectory = item.isDirectory()
        if ((!isDirectory && !item.isFile()) || !treeComponent(item.name, isDirectory)) continue
        const path = dir ? dir + '/' + item.name : item.name
        if (filter) {
          if (isDirectory) {
            if (dirs.length < MAX_DIRS) dirs.push(path)
            else truncated = true
            continue
          }
          if (!path.toLowerCase().includes(filter)) continue
        }
        if (entries.length === limit) {
          truncated = true
          break scan
        }
        entries.push({ name: item.name, path, isDirectory })
      }
    } catch (error) {
      if (dir === start) throw error
      // A child may have been removed or become inaccessible during a recursive search.
      truncated = true
    }
  }
  entries.sort(
    (a, b) => Number(b.isDirectory) - Number(a.isDirectory) || fileOrder.compare(a.path, b.path)
  )
  return { ok: true, entries, truncated }
}

function pathKey(path: string): string {
  return process.platform === 'win32' ? path.toLowerCase() : path
}

// A citation may skip intermediate folders. Require every named folder in order.
function containsFolders(parent: string, folders: string[]): boolean {
  let next = 0
  for (const part of pathKey(parent).split('/')) {
    if (part === folders[next]) next++
  }
  return next === folders.length
}

type PreviewMatches = { path: string } | { matches: string[] }

/**
 * Resolve a shortened chat citation under a verified workspace root. Search only
 * directory entries, without following links or interpreting the name as a glob.
 * Never treat a partial scan as proof that there is only one matching file.
 */
export async function findPreviewMatches(
  root: string,
  reference: string
): Promise<PreviewMatches | undefined> {
  const suffix = pathKey(reference.replace(/\\/g, '/').replace(/^(?:\.\/)+/, ''))
  const parts = suffix.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..') || /[:\0]/.test(suffix))
    return { matches: [] }
  const name = parts[parts.length - 1]
  const folders = parts.slice(0, -1)
  const suffixes: string[] = []
  const completions: string[] = []
  const suggestions: string[] = []
  const dirs = ['']
  let scanned = 0
  const deadline = Date.now() + 15_000
  // A small batch keeps the Electron main thread responsive in large Unity projects.
  for (let offset = 0; offset < dirs.length;) {
    if (Date.now() > deadline) return
    const batch = dirs.slice(offset, offset + 12)
    offset += batch.length
    const results = await Promise.all(
      batch.map(async (dir) => {
        try {
          return await readdir(join(root, dir), { withFileTypes: true })
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
          throw error
        }
      })
    )
    for (const [index, entries] of results.entries()) {
      scanned += entries.length
      if (scanned > MAX_ENTRIES) return
      const prefix = batch[index] ? batch[index] + '/' : ''
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue
        if (entry.isDirectory()) {
          if (skip.has(entry.name.toLowerCase())) continue
          if (dirs.length >= MAX_DIRS) return
          dirs.push(prefix + entry.name)
        } else if (entry.isFile() && pathKey(entry.name) === name) {
          const path = prefix + entry.name
          const key = pathKey(path)
          if (key === suffix || key.endsWith('/' + suffix)) {
            if (suffixes.length >= MAX_MATCHES) return
            suffixes.push(path)
          } else if (containsFolders(batch[index], folders)) {
            // Keep one extra to detect overflow. A better match may still appear.
            if (completions.length <= MAX_MATCHES) completions.push(path)
          } else if (suggestions.length <= MAX_MATCHES) {
            suggestions.push(path)
          }
        }
      }
    }
  }
  const matches = suffixes.length ? suffixes : completions
  if (matches.length === 1) return { path: matches[0] }
  // A conflicting directory requires explicit confirmation, even for one filename.
  const choices = matches.length ? matches : suggestions
  if (choices.length > MAX_MATCHES) return
  return { matches: choices.sort() }
}
