import { unpackTable, type DataBlock } from '../analysis/datasets'
import { readRows } from '../analysis/tables'
import { ensure } from '../simulation/numeric'
import type { NumericTable } from '../simulation/types'
import type { Level, LevelSet } from './types'
import { validateLevels } from './validate'

/** Aliases match whole field names. A unit level, for example, is not a level ID. */
const aliases = {
  id: 'stageid levelid missionid id 关卡id 关卡编号 关卡号 关卡 level', // cjk-ok
  name: 'stagename levelname name title 关卡名称 关卡名 名称', // cjk-ok
  chapter: 'chapter chapterid chaptername worldid 章节 章节id', // cjk-ok
  kind: 'kind stagetype leveltype mode 关卡类型 模式', // cjk-ok
  requires:
    'requires prerequisites previd prevstageid prevlevelid previousid parentid 前置关卡 前置id 前置', // cjk-ok
  goal: 'goal objective wincondition targetdescription 目标 胜利条件 通关条件', // cjk-ok
  unlock: 'unlock unlockplayerlevel unlocklevel requiredlevel 解锁等级 需求等级', // cjk-ok
  power:
    'recommendcombatpower recommendedpower recommendpower requiredpower power 推荐战力 需求战力 战力', // cjk-ok
  waveCount: 'wavecount totalwaves waveamount 波次数 波数 波次总数', // cjk-ok
  cost: 'cost runcost runconsume energycost staminacost 消耗 体力消耗 入场消耗', // cjk-ok
  rewards: 'rewards reward clearrewards 奖励 通关奖励', // cjk-ok
  hp: 'enemyhp bosshp hpmax hp health 敌人生命 生命值 生命', // cjk-ok
  attack: 'enemyatk enemyattack attack atk 敌人攻击 攻击力 攻击', // cjk-ok
  defense: 'enemydef enemydefense defense def 敌人防御 防御力 防御', // cjk-ok
  threshold: 'threshold powerthreshold 压制阈值 战力阈值', // cjk-ok
  events: 'events waveids waveid eventids 波次id 事件id', // cjk-ok
  map: 'grid maprows 地图网格' // cjk-ok
}
export type LevelField = keyof typeof aliases
export const levelFields = Object.keys(aliases) as LevelField[]
export type LevelMapping = Partial<Record<LevelField, string>>
export interface LevelTable {
  name: string
  source: string
  evidence: LevelSet['evidence']
  columns: { id: string; name: string }[]
  rows: Record<string, unknown>[]
  lines?: number[]
}
export const levelFileLimit = 64 * 1024 * 1024
const maxRows = 20000
const checkRows = (length: number) =>
  ensure(length > 0 && length <= maxRows, 'Expected 1–20,000 levels')

export function numericLevelTable(table: NumericTable): LevelTable {
  checkRows(table.rows.length)
  return {
    name: table.name,
    source: table.source || table.id,
    evidence: table.evidence === 'configured' ? 'configured' : 'assumed',
    columns: table.columns,
    rows: table.rows
  }
}

/** Only unpack the selected sheet. Keep sparse cells missing and IDs as source strings. */
export async function datasetLevelTable(block: DataBlock): Promise<LevelTable> {
  checkRows(block.rows)
  const data = await unpackTable(block)
  const rows = data.rows.map(([, , cells]) => {
    const row: Record<string, unknown> = Object.create(null)
    for (let i = 0; i < cells.length; i += 2) {
      row[data.fields[cells[i] as number]!] = cells[i + 1]
    }
    return row
  })
  return tableFromRows(
    block.name,
    block.source,
    rows,
    data.rows.map(([, line]) => line)
  )
}

function tableFromRows(name: string, source: string, rows: unknown, lines?: number[]): LevelTable {
  ensure(Array.isArray(rows), 'Expected an array of rows')
  checkRows(rows.length)
  const fields = new Set<string>()
  for (const row of rows) {
    ensure(row && typeof row === 'object' && !Array.isArray(row), 'Expected row objects')
    for (const key of Object.keys(row)) {
      if (key.trim()) fields.add(key)
      ensure(fields.size <= 512, 'Too many columns (512 maximum)')
    }
  }
  ensure(fields.size > 0, 'No columns')
  return {
    name,
    source,
    evidence: 'configured',
    columns: [...fields].map((id) => ({ id, name: id })),
    rows,
    lines
  }
}

function validProperty(key: string, value: unknown) {
  ensure(!['__proto__', 'prototype', 'constructor'].includes(key), 'Invalid JSON property')
  return value
}

export function parseLevelFile(name: string, content: string): LevelTable | LevelSet {
  ensure(content.length <= levelFileLimit, 'Level file exceeds 64 MiB')
  const text = content.replace(/^\uFEFF/, '')
  if (/\.(csv|tsv)$/i.test(name)) {
    const first = text.split(/\r?\n/, 1)[0] ?? ''
    const sep =
      /\.tsv$/i.test(name) || first.includes('\t')
        ? '\t'
        : first.includes(';') && !first.includes(',')
          ? ';'
          : ','
    const [header, ...lines] = readRows(text, sep)
    checkRows(lines.length)
    ensure(
      header?.length && header.every(Boolean) && new Set(header).size === header.length,
      'Expected unique non-empty headers'
    )
    const rows = lines.map((row, i) => {
      ensure(row.length <= header.length, 'Extra columns · ' + (i + 2))
      return Object.fromEntries(row.map((value, j) => [header[j]!, value]))
    })
    return tableFromRows(
      name,
      name,
      rows,
      lines.map((_, i) => i + 2)
    )
  }
  const obj = JSON.parse(text, validProperty)
  if (obj?.schema !== undefined) {
    validateLevels(obj)
    return obj
  }
  return tableFromRows(
    name,
    name,
    Array.isArray(obj) ? obj : (obj?.levels ?? obj?.stages ?? obj?.array ?? obj?.rows)
  )
}

export function guessLevelColumns(table: LevelTable): LevelMapping {
  const names = new Map<string, string>()
  for (const col of table.columns) {
    for (const name of [col.id, col.name]) {
      const key = name.toLowerCase().replace(/[\s._-]+/g, '')
      if (!names.has(key)) names.set(key, col.id)
    }
  }
  const mapping: LevelMapping = {}
  for (const field of levelFields) {
    for (const alias of aliases[field].toLowerCase().split(' ')) {
      const key = names.get(alias)
      if (key) {
        mapping[field] = key
        break
      }
    }
  }
  return mapping
}

function identifier(value: unknown, context: string) {
  ensure(
    (typeof value === 'string' && value.trim()) || Number.isSafeInteger(value),
    'Invalid ID · ' + context
  )
  return String(value).trim()
}

function display(value: unknown) {
  return typeof value === 'object' ? JSON.stringify(value) : String(value).trim()
}

function items(value: unknown) {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string') return [value]
  if (value.trim().startsWith('[')) {
    const list = JSON.parse(value, validProperty)
    ensure(Array.isArray(list), 'Expected list')
    return list
  }
  return value
    .split(/[,;|]/)
    .map((v) => v.trim())
    .filter(Boolean)
}

/** A referenced zero is a root marker only when the table has no actual level "0". */
export function zeroIsRoot(table: LevelTable, { id, requires }: LevelMapping) {
  return !!(
    id &&
    requires &&
    !table.rows.some((row) => String(row[id]).trim() === '0') &&
    table.rows.some((row) => String(row[requires]).trim() === '0')
  )
}

export function mapLevelTable(
  table: LevelTable,
  mapping: LevelMapping,
  ignoreZero = zeroIsRoot(table, mapping)
): LevelSet {
  checkRows(table.rows.length)
  const id = mapping.id
  ensure(id, 'Map a level ID')
  const columns = new Set(table.columns.map((c) => c.id))
  const fields = levelFields.filter((field) => mapping[field])
  for (const key of fields) ensure(columns.has(mapping[key]!), 'Unknown column · ' + mapping[key])
  const levels = table.rows.map((row, i) => {
    const line = '#' + (table.lines?.[i] ?? i + 1)
    const level: Level = {
      id: identifier(Object.hasOwn(row, id) ? row[id] : undefined, line),
      source: table.source + ' · ' + line
    }
    for (const field of fields) {
      const col = mapping[field]!
      if (field === 'id' || !Object.hasOwn(row, col)) continue
      const v = row[col]
      if (v == null || (typeof v === 'string' && !v.trim())) continue
      const context = line + ' · ' + col
      switch (field) {
        case 'requires':
          level.requires = items(v)
            .map((x) => identifier(x, context))
            .filter((x) => !ignoreZero || x !== '0')
          break
        case 'rewards':
          level.rewards = items(v).map(display)
          break
        case 'events':
          level.events = items(v).map((x) =>
            typeof x === 'object' && x !== null
              ? { ...x, id: identifier(x.id, context) }
              : { id: identifier(x, context) }
          )
          break
        case 'map':
          level.map = { rows: Array.isArray(v) ? v : String(v).split(/\r?\n|\|/) }
          break
        case 'name':
        case 'chapter':
        case 'kind':
        case 'goal':
        case 'cost':
          level[field] = display(v)
          break
        default: {
          const value = Number(v)
          ensure(
            (typeof v === 'string' || typeof v === 'number') && Number.isFinite(value),
            'Invalid number · ' + context
          )
          level[field] = value
        }
      }
    }
    return level
  })
  const set: LevelSet = {
    schema: 'levels@1',
    name: table.name,
    source: table.source,
    evidence: table.evidence,
    levels
  }
  validateLevels(set)
  return set
}
