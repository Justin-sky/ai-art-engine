import {
  asValue,
  unpackSmallTable,
  unpackTable,
  type DataBlock,
  type TableData
} from '../analysis/datasets'
import type { AnalysisProject } from '../analysis/project'
import type { Card, Progression } from './progression'
import { ensure } from '../simulation/numeric'
import type { DraftCard, DraftConfig, DraftRound } from '../draft/types'
import type { DraftSourceSupport } from '../adapters/play'

type Row = Record<string, number>
type Rules = Pick<Progression, 'cards' | 'groups' | 'pools' | 'envGroups'> & {
  stages: Record<number, { pool: number }>
  levels: number[][]
}
const mappingTables = ['stage_config', 'battle_skill_pool', 'battle_card_conf']
const fullTables = [...mappingTables, 'battle_skill_def', 'stage_level_config']

function numericRows(block: DataBlock, { fields, rows }: TableData) {
  return rows.map(([, , cells]) => {
    const r: Row = Object.create(null)
    for (let i = 0; i < cells.length; i += 2)
      r[fields[cells[i] as number]!] = asValue(cells[i + 1]!)
    ensure(Number.isSafeInteger(r.id), 'Invalid ID · ' + block.name)
    return r
  })
}

function groupRows(rows: Row[], cards: Rules['cards'], wanted?: Set<number>) {
  const groups: Rules['groups'] = {}
  for (const r of rows) {
    if (wanted && !wanted.has(r.group!)) continue
    const card = cards[r.skillId!]
    ensure(
      card && Number.isSafeInteger(card.kind) && (r.kindId == null || r.kindId === card.kind),
      'Unmatched skill · ' + r.skillId
    )
    ensure(Number.isSafeInteger(r.group), 'Missing card group · ' + r.id)
    ;(groups[r.group!] ??= []).push([card.id, r.weight!])
  }
  return groups
}

function surpriseGroups(rows: Row[]) {
  const mapped: Record<number, number> = {}
  for (const r of rows) {
    if (r.envGroup == null || r.envGroup === 0) continue
    ensure(
      Number.isSafeInteger(r.envGroup) && r.envGroup > 0 && !Object.hasOwn(mapped, r.id!),
      'Invalid envGroup · ' + r.id
    )
    mapped[r.id!] = r.envGroup
  }
  return mapped
}

/** Upgrade old intl@1 snapshots at load time, before workers discard their packed tables.
 * Compiled card definitions, edited weights and explicit mappings always take priority. */
export function restoreIntlSurprises(r: Progression, blocks: DataBlock[]) {
  if (r.envGroups != null) return
  const read = (name: string) => {
    const b = blocks.find((x) => x.layer === 'config' && x.name === name)
    return b && numericRows(b, unpackSmallTable(b))
  }
  try {
    const env = surpriseGroups(read('battle_skill_pool') ?? [])
    const needed = new Set(
      Object.keys(r.pools)
        .map(Number)
        .map((k) => env[k])
        .filter((g): g is number => g != null && !r.groups[g])
    )
    const groups = needed.size ? groupRows(read('battle_card_conf') ?? [], r.cards, needed) : {}
    const mapped: Record<number, number> = {}
    const extra: Rules['groups'] = {}
    for (const [key, id] of Object.entries(env)) {
      if (!Object.hasOwn(r.pools, key)) continue
      if (!r.groups[id]) {
        const rows = groups[id]
        if (
          !rows?.length ||
          rows.length > 2048 ||
          rows.some(([, w]) => !Number.isFinite(w) || w < 0 || w > 1e12) ||
          new Set(rows.map(([card]) => card)).size !== rows.length
        )
          continue
        extra[id] = rows
      }
      mapped[Number(key)] = id
    }
    if (Object.keys(mapped).length) {
      r.envGroups = mapped
      Object.assign(r.groups, extra)
    }
  } catch {
    // The optional configuration must not disable an otherwise playable compiled campaign.
  }
  try {
    for (const row of read('battle_skill_def') ?? []) {
      const c = r.cards[row.id!]
      if (row.primary === 3 && c && c.consumable == null) c.consumable = true
    }
  } catch {
    // Old compiled cards retain their original single-use restriction.
  }
}

function list(row: Row, key: string) {
  return Object.keys(row)
    .filter((k) => k.startsWith(key + '[') && k.endsWith(']'))
    .sort((a, b) => Number(a.slice(key.length + 1, -1)) - Number(b.slice(key.length + 1, -1)))
    .map((k) => row[k]!)
}

// Same target and stat names as scripts/lib/intlProgression.ts. A per-emitter attack
// modifier must not become a bonus to the entire fighter.
const globalStats = new Map(
  Object.entries({
    atk: 'atk',
    atkP: 'atkP',
    hpMAXP: 'hpP',
    crit: 'crit',
    critDamage: 'critDmg',
    dmgReductionP: 'dmgRed'
  })
)

function skill(row: Row): Card {
  const bonus: Row = {}
  let power = 0
  let special = false
  for (const [k, v] of Object.entries(row)) {
    const stat = /^(attrs2\[\d+\])\.battleAttrs\[\d+\]\.(.+)$/.exec(k)
    if (stat) {
      const name = globalStats.get(stat[2]!)
      if (name && row[stat[1] + '.battleAttrTarget'] === 999) bonus[name] = (bonus[name] ?? 0) + v
      else special = true
    }
    if (/^(?:unitSpecialAttr\.|behavs\[|emittingPreset|attrs2\[\d+\]\.emit)/.test(k)) special = true
    if (/^items\[\d+\]\.itemType$/.test(k)) {
      if (v === 16) power += row[k.replace('itemType', 'itemCount')] ?? 0
      else special = true
    }
  }
  return {
    id: row.id!,
    kind: row.kindId!,
    level: row.level!,
    main: row.primary === 1,
    ...(row.primary === 3 ? { consumable: true } : {}),
    locked: !!row.isLocked,
    need: list(row, 'emittingPart'),
    unlock: list(row, 'unlockEPs'),
    fighter: list(row, 'canUseFighterIds'),
    equip: list(row, 'canUseEquipIds'),
    rank: row.recommendedWeight ?? 0,
    children: list(row, 'childSkillIds'),
    bonus,
    power,
    special: special || list(row, 'type').includes(5)
  }
}

async function snapshot(blocks: DataBlock[], compiled?: Rules): Promise<Rules> {
  const read = async (name: string) => {
    const block = blocks.find((d) => d.name === name)!
    return numericRows(block, await unpackTable(block))
  }
  const stages: Rules['stages'] = {}
  const pools: Rules['pools'] = {}
  // The compiled catalog includes child skills and emitter owners outside campaign
  // groups. Never overwrite it or introduce a new owner from the numeric snapshot.
  const cards: Rules['cards'] = compiled?.cards ?? {}
  for (const r of await read('stage_config')) {
    ensure(Number.isSafeInteger(r.skillPool), 'Missing skillPool · ' + r.id)
    stages[r.id!] = { pool: r.skillPool! }
  }
  const poolRows = await read('battle_skill_pool')
  const envGroups = surpriseGroups(poolRows)
  for (const r of poolRows) {
    const byLevel: Record<number, number> = {}
    for (const key of Object.keys(r)) {
      if (!/^waveRestraint\[\d+\]\.level$/.test(key)) continue
      const level = r[key]!
      const group = r[key.replace('.level', '.groupId')]
      ensure(
        Number.isSafeInteger(group) && !Object.hasOwn(byLevel, level),
        'Invalid waveRestraint · ' + r.id
      )
      byLevel[level] = group!
    }
    pools[r.id!] = byLevel
  }
  if (!compiled) for (const r of await read('battle_skill_def')) cards[r.id!] = skill(r)
  // Keep source order. The first eligible card of each kind participates in the draw.
  const groups = groupRows(await read('battle_card_conf'), cards)
  if (compiled)
    return {
      stages: { ...stages, ...compiled.stages },
      pools: { ...pools, ...compiled.pools },
      envGroups: { ...envGroups, ...compiled.envGroups },
      groups: { ...groups, ...compiled.groups },
      levels: compiled.levels,
      cards
    }
  const levels = (await read('stage_level_config'))
    .filter((r) => r.id! >= 1001 && r.id! <= 1099)
    .sort((a, b) => a.id! - b.id!)
    .map((r, i) => {
      ensure(r.id === 1001 + i && r.expMax! >= 0, 'Invalid stage_level_config · ' + r.id)
      return [r.expMax!]
    })
  return { stages, pools, cards, groups, levels, envGroups }
}

function rounds(rules: Rules, pool: string, groups: Record<number, number>) {
  const result: DraftRound[] = []
  for (let level = 2; level <= rules.levels.length; level++) {
    const xp = rules.levels[level - 2]![0]!
    if (!xp) break
    const id = groups[level]
    ensure(id != null && rules.groups[id], 'Missing skill group · ' + pool + ' / ' + level)
    result.push({ level, xp, group: String(id) })
  }
  return result
}

function restrictions(ids: number[], prefix: string) {
  return ids.includes(-1) ? [] : [...new Set(ids.map((id) => prefix + id))]
}

export async function intlDraftSource(
  p: AnalysisProject,
  support: DraftSourceSupport
): Promise<DraftConfig | undefined> {
  const compiled = p.intl?.rules
  const names = compiled ? mappingTables : fullTables
  const blocks = p.datasets?.filter((b) => b.layer === 'config' && names.includes(b.name)) ?? []
  const complete = names.every((name) => blocks.some((b) => b.name === name))
  if (!compiled)
    return complete ? adaptRules(support, p, await snapshot(blocks), blocks) : undefined
  if (!complete) return adaptRules(support, p, compiled, [])
  try {
    return adaptRules(support, p, await snapshot(blocks, compiled), blocks)
  } catch {
    // Malformed optional tables must not disable the project's campaign rules.
    return adaptRules(support, p, compiled, [], true)
  }
}

function adaptRules(
  { draftLimits, validateDraft }: DraftSourceSupport,
  p: AnalysisProject,
  rules: Rules,
  blocks: DataBlock[],
  fallback = false
): DraftConfig {
  const pickBi = (zh: string, en: string) => (p.lang === 'zh' ? zh : en)
  const compiled = p.intl?.rules
  const equipmentNames = new Map(p.build?.components.map((c) => [c.id, c.name]))
  const labels: Record<string, string> = {
    atk: pickBi('攻击', 'Attack'),
    atkP: pickBi('攻击加成', 'Attack bonus'),
    hpP: pickBi('生命加成', 'Health bonus'),
    crit: pickBi('暴击', 'Critical chance'),
    critDmg: pickBi('暴伤', 'Critical damage'),
    dmgRed: pickBi('减伤', 'Damage reduction'),
    power: pickBi('充能道具', 'Charge item')
  }
  const drawIds = new Set(Object.values(rules.groups).flatMap((rows) => rows.map(([id]) => id)))
  function adapt(c: Card): DraftCard {
    const effects: Row = {}
    let partial = false
    // The campaign applies the chosen skill and its direct children exactly once per pick.
    for (const id of [c.id, ...c.children]) {
      const part = rules.cards[id]
      if (!part || part.special) partial = true
      if (!part) continue
      for (const [k, n] of Object.entries(part.bonus)) effects[k] = (effects[k] ?? 0) + n
      if (part.power) effects.power = (effects.power ?? 0) + part.power
    }
    const equipment = restrictions(c.equip, 'e')
    const keys = Object.keys(effects)
    const slot = c.consumable ? undefined : c.main ? 'main' : 'sub'
    const title = keys.length
      ? keys.map((k) => labels[k] ?? k).join(' / ')
      : (equipmentNames.get(equipment[0]!) ?? pickBi('技能类型 ', 'Skill kind ') + c.kind)
    return {
      id: String(c.id),
      name: title + ' · ' + c.id,
      kind: String(c.kind),
      level: c.level,
      slot,
      limit: c.consumable ? draftLimits.pickLimit : 1,
      rank: c.rank,
      tags: [slot ?? 'consumable', 'kind ' + c.kind, ...keys],
      fighters: restrictions(c.fighter, 'f'),
      equipment,
      locked: c.locked,
      need: c.need.map(String),
      unlock: c.unlock.map(String),
      effects,
      partial: partial || !keys.length
    }
  }
  const notes = [
    pickBi(
      '独立选卡按每升一级选一次推演，经验为升入该等级所需值。整关战斗按逐波结算触发，支持连升多级和提前结束。', // cjk-ok
      'Standalone drafts assume one choice per level. XP is the cost to reach that level. Full-stage battles use wave settlement, including multiple level gains and early endings.'
    ),
    pickBi(
      '每轮可在原组刷新一次，每次消耗 1 点，整局预算 3 点。该假设不使用广告组或实际货币。', // cjk-ok
      'Assumed refresh rules allow one same-group refresh per round for 1 point from a 3-point budget. Ad groups and currency costs are excluded.'
    ),
    pickBi(
      '按原表顺序每类保留首个可用技能，主副槽各限 5 类。剩余权重全为零时按等概率抽取。', // cjk-ok
      'Keep the first eligible skill per kind in table order. Each slot allows five kinds. An all-zero remainder is sampled uniformly.'
    ),
    pickBi(
      '独立选卡只累加技能及直接子技能的全局属性。power 是道具 16 的原始数量，每 10 个计 1 点基础充能。整关战斗另行计算已接入的发射口、武器和弹幕。', // cjk-ok
      'Standalone drafts sum global bonuses on a skill and its direct children. Power counts raw item 16 units, ten per base charge unit. Full-stage battles also simulate supported emitters, weapons and projectiles.'
    )
  ]
  if (!compiled)
    notes.push(
      pickBi(
        '数字快照可能缺失 isLocked 布尔值。仅对明确标记锁定的技能检查发射口前置，未还原技能原名。', // cjk-ok
        'Numeric snapshots may omit isLocked flags. Only explicitly locked skills require an unlocked emitter. Names are descriptive labels.'
      )
    )
  else if (blocks.length)
    notes.push(
      pickBi(
        '战役规则优先，其余关卡从客户端表补充技能池和权重，沿用战役技能限制与升级经验。', // cjk-ok
        'Campaign rules take priority. Other stages use client pool and weight tables with campaign skill restrictions and XP.'
      )
    )
  else if (fallback)
    notes.push(
      pickBi(
        '客户端补充表未通过读取或校验，仅使用战役规则。', // cjk-ok
        'Supplemental tables could not be read or validated. Only campaign rules are used.'
      )
    )
  const d: DraftConfig = {
    schema: 'draft@1',
    mode: 'intl',
    evidence: 'configured',
    name: pickBi('INTL 局内技能', 'INTL skills'),
    source: [...(compiled ? ['intl@1 · rules'] : []), ...blocks.map((d) => d.source)].join(' · '),
    notes,
    offer: 3,
    take: 1,
    refreshes: 1,
    cost: 1,
    budget: 3,
    slots: { main: 5, sub: 5 },
    // Slot ownership is built from every matching support skill, including a
    // potential later owner of the same slot that is not itself offered.
    cards: Object.values(rules.cards)
      .filter((c) => drawIds.has(c.id) || (!c.main && c.unlock.length > 0))
      .map(adapt),
    groups: Object.fromEntries(
      Object.entries(rules.groups).map(([key, list]) => [
        key,
        list.map(([id, weight]) => [String(id), weight])
      ])
    ),
    pools: Object.fromEntries(
      Object.entries(rules.pools).map(([pool, ids]) => [pool, rounds(rules, pool, ids)])
    ),
    ...(rules.envGroups && Object.keys(rules.envGroups).length
      ? {
          surpriseGroups: Object.fromEntries(
            Object.entries(rules.envGroups).map(([pool, group]) => [pool, String(group)])
          )
        }
      : {}),
    stagePools: Object.fromEntries(
      Object.entries(rules.stages).map(([id, r]) => [id, String(r.pool)])
    )
  }
  validateDraft(d)
  return d
}
