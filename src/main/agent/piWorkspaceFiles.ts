import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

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
