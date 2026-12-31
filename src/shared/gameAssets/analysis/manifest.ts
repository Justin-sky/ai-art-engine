import { ensure, isKey } from '../simulation/numeric'
import { genres, type Genre } from './contract'

export const adapterName = 'game.adapter.json'
export const maxAdapterBytes = 256 * 1024
const ignored =
  /(^|\/)(?:\.[^/]+|node_modules|vendor|dist|coverage|Library|Temp|TempFiles|obj|bin|__pycache__|Pods|target|logs?|DerivedDataCache|Intermediate|Binaries|Saved|\.git)(?:\/|$)|(?:^|\/)(?:package(?:-lock)?\.json|yarn\.lock|(?:pnpm-lock|pubspec)\.yaml|.*\.min\.js)$/i
export const secret =
  /(?:password|passwd|privatekey|private_key|credentials?|api[-_]?key|access[-_]?token|secrets?|connectionstring|id_rsa|signingkey|keystore|authorization|\.env\b)/i
export const config =
  /^(?:json5?|jsonc|ndjson|jsonl|csv|tsv|ya?ml|xml|xlsx|plist|asset|prefab|unity|ini|cfg|conf|toml|properties|tres|tscn|godot)$/i

export function excludedRepositoryPath(path: string) {
  return (
    !path ||
    path.length > 1024 ||
    /[\\:\u0000-\u001F]|(?:^|\/)(?:\.{0,2})(?:\/|$)/.test(path) ||
    ignored.test(path) ||
    secret.test(path)
  )
}

export interface AdapterBinding {
  target: string
  file?: string
  path?: string
  field?: string
  aliases?: string[]
  scale?: number
}
export interface GameAdapter {
  schema: 'game-adapter@1'
  title?: string
  genres?: Genre[]
  models?: { numerical: string; build?: string; economy?: string; levels?: string; draft?: string }
  worldBindings?: Record<string, string>
  opponentBindings?: Record<string, string>
  autoBind?: boolean
  bindings?: AdapterBinding[]
}
export interface AdapterSource {
  manifest: GameAdapter
  file: number
  root: string
}

export interface MappingRow {
  target: string
  source: 'manifest' | 'inferred' | 'native'
  status: 'bound' | 'ambiguous' | 'missing' | 'invalid' | 'candidate' | 'unknown'
  count: number
  examples: number[]
  index?: number
  scale: number
  reason?: string
}
export interface Mapping {
  manifest?: string
  rows: MappingRow[]
  issues: string[]
}
export function normalizedField(s: string) {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s._-]/g, '')
}
export function isTarget(key: unknown): key is string {
  return (
    typeof key === 'string' &&
    /^(?:input|attr|param)\./.test(key) &&
    isKey(key.slice(key.indexOf('.') + 1))
  )
}
function validText(s: unknown, max: number): s is string {
  return typeof s === 'string' && !!s.trim() && s.length <= max && !/[\u0000-\u001F]/.test(s)
}
function shape(v: unknown, keys: string[]) {
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).every((k) => keys.includes(k))
  )
}
function validFile(path: string) {
  return (
    validText(path, 1024) &&
    !excludedRepositoryPath(path) &&
    !/(?:^|\/)game\.adapter\.json$/i.test(path) &&
    ((path.includes('.') && config.test(path.split('.').pop()!)) ||
      /(^|\/)configs?\/.*\.txt$/i.test(path))
  )
}
function validField(field: string) {
  return validText(field, 160) && !secret.test(field) && !!normalizedField(field)
}

// The same checks apply to manifests embedded in a saved analysis. No plugin loading or evaluation.
export function validateAdapter(m: GameAdapter) {
  const invalid = 'Invalid ' + adapterName + ' · '
  ensure(
    shape(m, [
      'schema',
      'title',
      'genres',
      'models',
      'autoBind',
      'bindings',
      'worldBindings',
      'opponentBindings'
    ]) && m.schema === 'game-adapter@1',
    invalid + 'schema or unknown property'
  )
  ensure(m.title === undefined || validText(m.title, 128), invalid + 'title')
  ensure(m.autoBind === undefined || typeof m.autoBind === 'boolean', invalid + 'autoBind')
  ensure(
    m.genres === undefined ||
      (Array.isArray(m.genres) &&
        m.genres.length > 0 &&
        m.genres.length <= genres.length &&
        m.genres.every((g) => genres.includes(g)) &&
        new Set(m.genres).size === m.genres.length),
    invalid + 'genres'
  )
  if (m.models !== undefined) {
    ensure(
      shape(m.models, ['numerical', 'build', 'economy', 'levels', 'draft']) &&
        (m.models.draft === undefined || !!m.models.levels) &&
        typeof m.models.numerical === 'string' &&
        Object.values(m.models).every((p) => validFile(p) && /\.json[c5]?$/i.test(p)),
      invalid + 'models'
    )
  }
  for (const field of ['worldBindings', 'opponentBindings'] as const) {
    const entries = m[field]
    if (entries === undefined) continue
    ensure(
      entries &&
        typeof entries === 'object' &&
        !Array.isArray(entries) &&
        Object.keys(entries).length <= 32 &&
        Object.entries(entries).every(([key, value]) => isKey(key) && isKey(value)),
      invalid + field
    )
  }
  if (m.bindings === undefined) return
  ensure(Array.isArray(m.bindings) && m.bindings.length <= 512, invalid + 'bindings')
  const targets = new Set<string>()
  for (const b of m.bindings) {
    ensure(
      shape(b, ['target', 'file', 'path', 'field', 'aliases', 'scale']) &&
        isTarget(b.target) &&
        !targets.has(b.target),
      invalid + 'binding target or duplicate'
    )
    targets.add(b.target)
    const error = invalid + b.target + ' · '
    ensure(b.file === undefined || validFile(b.file), error + 'file')
    ensure(
      b.scale === undefined || (Number.isFinite(b.scale) && b.scale >= 1e-12 && b.scale <= 1e12),
      error + 'scale'
    )
    ensure(b.path === undefined || (validText(b.path, 512) && !secret.test(b.path)), error + 'path')
    ensure(b.field === undefined || validField(b.field), error + 'field')
    ensure(
      b.aliases === undefined ||
        (Array.isArray(b.aliases) &&
          b.aliases.length > 0 &&
          b.aliases.length <= 32 &&
          b.aliases.every(validField)),
      error + 'aliases'
    )
    ensure(b.path || b.field || b.aliases, error + 'expected path, field or aliases')
  }
}
