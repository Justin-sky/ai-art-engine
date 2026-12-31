import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  opendirSync,
  openSync,
  readSync,
  realpathSync,
  writeFileSync,
  type BigIntStats
} from 'node:fs'
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { genreLabel, recognizeGame } from '../../src/shared/gameAssets/analysis/catalog'
import { genres, type Genre } from '../../src/shared/gameAssets/analysis/contract'
import { previewImpact, type ImpactSpec } from '../../src/shared/gameAssets/analysis/impact'
import { tuneBalance, type BalanceSpec } from '../../src/shared/gameAssets/analysis/balance'
import { runAnalysis } from '../../src/shared/gameAssets/analysis/experiment'
import {
  createAnalysis,
  inferRepository,
  maxProjectSize,
  parseProject
} from '../../src/shared/gameAssets/analysis/project'
import {
  archiveFiles,
  excludedRepositoryPath,
  limits,
  scanRepository,
  type Inventory,
  type RepositoryFile
} from '../../src/shared/gameAssets/analysis/repository'
import { ensure } from '../../src/shared/gameAssets/simulation/numeric'

const usage =
  'npm run analyze:game -- [--repo DIR|FILE.zip] [--title NAME] [--genre ID[,ID]] [--lang zh|en] [--impact KEY=NUMBER] [--loadout ID] [--balance JSON] [--out NEW.analysis.json]\n' +
  genres.join(', ')
const stat = (path: string) => lstatSync(path, { bigint: true })
function localPath(path: string) {
  ensure(path.trim(), 'Expected a non-empty path')
  const full = resolve(path)
  if (process.platform === 'win32') {
    ensure(/^[a-z]:\\/i.test(full) && !full.slice(2).includes(':'), 'Expected a local disk path')
    ensure(
      !/(?:^|\\)(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|\\|$)/i.test(full),
      'Invalid device name'
    )
  }
  return full
}

// Reject linked ancestors as well as linked leaves, including Windows junctions.
function checked(path: string) {
  const root = parse(path).root
  let current = root
  let entry = stat(root)
  for (const part of path.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, part)
    entry = stat(current)
    ensure(!entry.isSymbolicLink(), 'Linked paths are not supported')
  }
  return entry
}
function same(a: BigIntStats, b: BigIntStats) {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs
}
function safeRead(file: string, expected: BigIntStats, limit: number) {
  const now = checked(file)
  ensure(
    same(now, expected) && now.isFile() && now.nlink === 1n && now.size <= limit,
    'File changed or exceeds the input limit'
  )
  const fd = openSync(
    file,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  try {
    const opened = fstatSync(fd, { bigint: true })
    ensure(
      same(opened, expected) && opened.isFile() && opened.nlink === 1n,
      'File changed during open'
    )
    const data = Buffer.alloc(Number(opened.size))
    let n = 0
    while (n < data.length) {
      const count = readSync(fd, data, n, data.length - n, n)
      ensure(count > 0, 'Unexpected end of file')
      n += count
    }
    ensure(same(fstatSync(fd, { bigint: true }), opened), 'File changed during read')
    return data
  } finally {
    closeSync(fd)
  }
}
function directoryFiles(root: string) {
  const files: RepositoryFile[] = []
  const pending = ['']
  let visits = 0,
    skippedDirectories = 0,
    cutoff = false
  const maxVisits = limits.files * 2
  while (pending.length && !cutoff) {
    const dir = pending.pop()!
    const full = join(root, dir)
    ensure(checked(full).isDirectory(), 'Input directory changed')
    const handle = opendirSync(full)
    try {
      for (let item = handle.readSync(); item; item = handle.readSync()) {
        if (++visits > maxVisits || files.length >= limits.files) {
          cutoff = true
          break
        }
        const path = dir ? dir + '/' + item.name : item.name
        const file = join(root, path)
        const info = stat(file)
        if (info.isDirectory()) {
          if (excludedRepositoryPath(path) || path.split('/').length > 64) skippedDirectories++
          else pending.push(path)
          continue
        }
        const excluded = !info.isFile() || info.nlink !== 1n
        files.push({
          path,
          size: Number(info.size),
          excluded,
          read: async () => safeRead(file, info, limits.file)
        })
      }
    } finally {
      handle.closeSync()
    }
  }
  return { files, skippedDirectories, cutoff }
}
function verifyOutput(file: string, source?: string) {
  const parent = dirname(file)
  ensure(checked(parent).isDirectory(), 'Output directory missing')
  if (source) {
    const rel = relative(realpathSync.native(source), realpathSync.native(parent))
    ensure(
      isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep),
      'Output must be outside the source directory'
    )
  }
  ensure(!lstatSync(file, { throwIfNoEntry: false }), 'Refusing to overwrite an existing output')
}

export async function analyzeGameCli(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      repo: { type: 'string' },
      title: { type: 'string' },
      genre: { type: 'string' },
      lang: { type: 'string', default: 'zh' },
      out: { type: 'string' },
      impact: { type: 'string', multiple: true },
      loadout: { type: 'string' },
      balance: { type: 'string' },
      help: { type: 'boolean', short: 'h' }
    }
  })
  if (values.help) return usage
  const title = values.title?.trim() ?? ''
  const lang = values.lang
  ensure(lang === 'zh' || lang === 'en', 'Expected --lang zh or en')
  ensure(title || values.repo?.trim(), usage)
  const override = values.genre?.split(/[,，]/).map((g) => g.trim().toLowerCase() as Genre)
  ensure(!override || override.every((g) => genres.includes(g)), 'Unknown --genre. ' + usage)
  const input = values.repo === undefined ? undefined : localPath(values.repo)
  const output = values.out === undefined ? undefined : localPath(values.out)
  const entry = input ? checked(input) : undefined
  const folder = input && entry && entry.isDirectory() ? input : undefined
  if (output) verifyOutput(output, folder)
  let inventory: Inventory | undefined
  let cutoff = false,
    skippedDirectories = 0
  if (input && entry) {
    let files: RepositoryFile[]
    if (folder) {
      const scan = directoryFiles(folder)
      files = scan.files
      skippedDirectories = scan.skippedDirectories
      cutoff = scan.cutoff
    } else {
      ensure(entry.isFile() && /\.zip$/i.test(input), 'Expected a project directory or ZIP file')
      files = await archiveFiles(safeRead(input, entry, limits.bytes))
    }
    inventory = await scanRepository(
      folder ? basename(folder) : basename(input).slice(0, -4),
      files
    )
    // Omitted is a lower bound when directory enumeration stopped early.
    if (cutoff) inventory.omitted++
  }
  const profile = inventory
    ? inferRepository(title, lang, '', inventory, override)
    : recognizeGame(title, lang, '', override)
  const project = createAnalysis(profile, lang, inventory)
  const run = runAnalysis(project)
  let impact, balance
  if (values.impact || values.loadout !== undefined) {
    const spec: ImpactSpec = { values: {}, loadout: values.loadout }
    ensure((values.impact?.length ?? 0) <= 32, 'Too many --impact parameters')
    for (const item of values.impact ?? []) {
      const [key, raw, ...extra] = item.split('=')
      ensure(
        key &&
          /^(attr|input|param)\./.test(key) &&
          !Object.hasOwn(spec.values, key) &&
          raw?.trim() &&
          !extra.length &&
          Number.isFinite(Number(raw)),
        'Expected --impact KEY=NUMBER'
      )
      spec.values[key] = Number(raw)
    }
    impact = previewImpact(project, spec)
  }
  if (values.balance !== undefined) {
    ensure(values.balance.length <= 8192, 'Balance request too large')
    const request = JSON.parse(values.balance) as BalanceSpec
    ensure(request && typeof request === 'object', 'Expected --balance JSON')
    const result = tuneBalance(project, request)
    balance = {
      spec: result.spec,
      baseline: result.baseline,
      validationBaseline: result.validationBaseline,
      evaluated: result.evaluated,
      rejected: result.rejected.length,
      best: result.best ?? null,
      validationOffset: result.validationOffset
    }
  }
  if (output) {
    const json = JSON.stringify(project)
    ensure(Buffer.byteLength(json) <= maxProjectSize, 'Project exceeds export limit')
    parseProject(json)
    verifyOutput(output, folder)
    writeFileSync(output, json, { flag: 'wx', mode: 0o600 })
  }
  const counts = { read: 0, excluded: 0, unsupported: 0, error: 0, limit: 0, oversize: 0 }
  let unresolved = 0
  for (const f of inventory?.files ?? []) {
    counts[f.status]++
    unresolved += f.unresolved
  }
  const { world, processes, economy } = run
  return {
    profile,
    labels: profile.genres.map((g) => genreLabel(g, lang)),
    assumptions: project.numerical.notes,
    inventory: inventory
      ? {
          files: inventory.files.length,
          counts,
          bytes: inventory.bytes,
          omitted: inventory.omitted,
          cutoff,
          skippedDirectories,
          facts: inventory.facts.length,
          candidates: inventory.facts.filter((f) => f.candidate).length,
          unresolved,
          partial: Boolean(
            cutoff ||
            skippedDirectories ||
            inventory.omitted ||
            unresolved ||
            counts.read !== inventory.files.length
          )
        }
      : undefined,
    mapping: project.inventory?.mapping && {
      manifest: project.inventory.mapping.manifest,
      issues: project.inventory.mapping.issues.slice(0, 100),
      issueCount: project.inventory.mapping.issues.length,
      rows: project.inventory.mapping.rows.slice(0, 200),
      total: project.inventory.mapping.rows.length
    },
    impact,
    balance,
    linkedParameters: Object.keys(project.links),
    modelFiles: project.modelFiles,
    simulation: {
      seed: project.seed,
      runs: run.runs,
      processes,
      world: {
        kind: world.kind,
        metrics: world.metrics,
        eventCount: world.eventCount,
        truncated: world.truncated
      },
      loadout: run.frame.own?.id,
      economy: {
        scenario: economy.scenario,
        counts: economy.counts,
        metrics: economy.metrics,
        balances: economy.balances
      }
    },
    output: output ?? null
  }
}
