import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { validateIntlAccount, type IntlAccountData } from '../../src/shared/gameAssets/intl/account'
import { isChanceExpression } from '../../src/shared/gameAssets/intl/droneTrigger'
import type { FlightTables } from './flightNumerical'
import { compileDroneCommands } from './intlDroneEffects'
import { compileRootCommand } from './intlRootEffects'

type Row = Record<string, unknown>
type Values = Record<string, number>
const number = Number
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v : [])
const ids = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number) : [])
function attrs(v: unknown): Values {
  return Object.fromEntries(Object.entries((v ?? {}) as Row).map(([k, n]) => [k, number(n)]))
}
function curve(a: Row[], level = 'level', value = (r: Row) => attrs(r.attr)) {
  const out: Record<number, Values> = {}
  for (const r of a) {
    const n = number(r[level])
    if (out[n]) throw new Error('Duplicate INTL account level ' + n)
    out[n] = value(r)
  }
  return out
}
function grouped(a: Row[], group: string, level = 'level', value = (r: Row) => attrs(r.attr)) {
  const keys = Array.from(new Set(a.map((r) => number(r[group]))))
  return Object.fromEntries(
    keys.map((k) => [
      k,
      curve(
        a.filter((r) => number(r[group]) === k),
        level,
        value
      )
    ])
  )
}

// Only explicit INTL trigger and command combinations are compiled.
// No condition strings or script bodies from the game are evaluated.
function buff(def: Row, lookup: Map<number, Row>): IntlAccountData['effects'][number] {
  const id = number(def.id)
  const interval = def.type === 'EotBehav' ? number(def.eotInterval) : 0
  const guard = def.trigType === 18
  const test = String(def.trigConds ?? '').trim()
  const first =
    interval > 0 && test === 'FighterFirstDodge>0'
      ? 'dodge'
      : interval > 0 && test === 'FighterFirstCrit>0'
        ? 'crit'
        : undefined
  const threshold = def.trigType === 20 ? Number(/^FirstHpPct<(0\.\d+)$/.exec(test)?.[1]) : 0
  const drone =
    def.trigType === 19
      ? Number(/^DroneType([123])Num>=3&&DroneType\1CastActiveSkill%3==0$/.exec(test)?.[1])
      : 0
  const condition =
    def.trigType === 2 &&
    !def.duration &&
    !def.trigDelay &&
    !def.buffs &&
    (def.trigConds === 'EnemyHpPct>0.6' || def.trigConds === 'EnemyHpPct<0.35')
      ? def.trigConds
      : undefined
  const trigger = guard ? 'guard' : interval > 0 ? 'interval' : 'start'
  const childIds = ids(def.buffs)
  // 30013 has a normal stat child plus a separate cmd50 sibling.
  const dual = childIds.length === 2 && childIds[1] === 99996 && first === 'crit'
  const child = childIds.length === 1 || dual ? lookup.get(childIds[0]!) : undefined
  const command = compileRootCommand(def, child, dual ? lookup.get(99996) : undefined)
  const applied = child ?? def
  const chance = isChanceExpression(child?.activeProbExp) ? child.activeProbExp : undefined
  const supported = (v: Row) =>
    v.activeProb === 1 &&
    (!v.activeProbExp || (v === child && chance !== undefined)) &&
    !v.activeConds &&
    !v.endConds &&
    !v.cooldown &&
    !v.trigCd
  const valid =
    supported(def) &&
    (!def.trigConds ||
      condition ||
      first ||
      threshold ||
      drone ||
      (command?.kind === 'ignored' && command.cmd === 53) ||
      (guard && def.trigConds === 'GuardSlot==1')) &&
    (guard || def.trigType === 2 || !def.trigType || threshold || drone) &&
    (childIds.length <= 1 || dual) &&
    (!childIds.length ||
      (child && supported(child) && !child.trigType && !child.trigConds && !child.buffs))
  const commands = [...rows(def.behavs), ...rows(child?.behavs)]
  const single = valid && commands.length === 1 ? commands[0] : undefined
  const guardHit =
    single?.cmdType === 47 && single.cmdParamKey1 === 'mbr' && single.cmdParamVal1 === 20
  const speed =
    single?.cmdType === 1 &&
    single.cmdParamVal1 === 1001002 &&
    single.cmdParamKey2 === 'droneType' &&
    single.cmdParamVal2 === drone &&
    single.cmdParamKey3 === 'firingIntRate' &&
    single.cmdParamKey4 === 'emitterIntRate'
      ? Number(single.cmdParamVal3)
      : 0
  // HpRegenCommand.Execute returns before touching HP in PvE. Only classify
  // pure heal commands as disabled. Mixed/unknown behavior stays unresolved.
  const disabled =
    commands.length > 0 &&
    commands.every((c) => c.cmdType === 45 || c.cmdType === 46) &&
    !def.attrs &&
    !child?.attrs &&
    !child?.buffs &&
    childIds.length <= 1
  const immediate =
    valid &&
    commands.length === 1 &&
    commands[0]!.cmdType === 44 &&
    commands[0]!.cmdParamKey1 === 'dpsRatio'
      ? number(commands[0]!.cmdParamVal1)
      : 0
  const result = valid ? attrs(applied.attrs) : {}
  return {
    id,
    trigger,
    interval,
    delay: number(def.trigDelay ?? 0),
    duration: number(applied.duration ?? 0),
    max: number(applied.maxStack ?? 1),
    attrs: result,
    ...(condition && valid ? { condition } : {}),
    ...(valid && first ? { first } : {}),
    ...(valid && threshold ? { threshold } : {}),
    ...(valid && drone ? { drone } : {}),
    ...(valid && chance ? { chance } : {}),
    ...(valid && command ? { command } : {}),
    ...(guardHit ? { guardHit } : {}),
    ...(speed ? { speed } : {}),
    ...(dual ? { sibling: 99996 } : {}),
    ...(disabled ? { disabled: true } : {}),
    immediate,
    pending:
      !disabled &&
      !(valid && command) &&
      (!valid ||
        dual ||
        ((!Object.keys(result).length || commands.length > 0) && !immediate && !guardHit && !speed))
  }
}
function passive(r: Row) {
  const base: Values = {},
    active: Values = {}
  let pending = false
  for (const b of rows(r.behavs)) {
    const key = String(b.cmdParamKey3),
      v = number(b.cmdParamVal3)
    if (b.cmdType === 9 && key === 'ovrdAtkAddition') base[key] = v
    else if (b.cmdType === 1 && ['firingIntRate', 'bulletWayNum', 'crit'].includes(key)) {
      if (b.cmdParamVal1 === 1001002) active[key] = v
      else if (b.cmdParamVal1 === 1001000) base[key] = v
      else pending = true
    } else pending = true
  }
  return {
    id: number(r.id),
    rarity: number(r.rarity),
    category: number(r.category),
    base,
    active,
    pending
  }
}

export function compileIntlAccount(root: string, read: FlightTables): IntlAccountData {
  root = realpathSync(root)
  const sources: IntlAccountData['sources'] = []
  function table(name: string) {
    const file = 'Res/Config/INTL/' + name + '.txt'
    const path = join(root, file)
    if (
      realpathSync(path) !== path ||
      !statSync(path).isFile() ||
      statSync(path).size > 32 * 1024 * 1024
    )
      throw new Error('Invalid INTL source ' + file)
    sources.push({ file, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') })
    return read(name)
  }
  const conf = table('drone_conf')
  const get = (key: string) => conf.find((v) => v.name === key)?.value
  const ratios = JSON.parse(String(get('atk_ratios'))) as number[]
  if (ratios.length !== 4 || ratios[0] !== 0 || ratios[1] !== ratios[2] || ratios[1] !== ratios[3])
    throw new Error('Unsupported INTL atk_ratios')
  const droneSkills = table('drone_skill')
  const combos = table('drone_combine')
  const guardSkills = table('guard_unlock_skill')
  const guardPassives = table('guard_passive_skill_level')
  const levels = table('intelligence_level')
  const intelSets = table('intelligence_fetters_level')
  const buffs = new Map(table('battle_buff').map((r) => [number(r.id), r]))
  const skills = table('skill').map((r) => ({
    id: number(r.id),
    cd: number(r.skillCD ?? 0),
    first: number(r.firstSkillCD ?? 0),
    scale: number(r.skillDamRate ?? 0),
    effects: ids(r.buffs)
  }))
  const effectIds = Array.from(new Set(skills.flatMap((s) => s.effects)))
  const result: IntlAccountData = {
    schema: 'intl-account@1',
    mode: 'empty',
    profile: {},
    sources,
    weights: JSON.parse(String(get('atk_weight'))),
    atkRatio: ratios[1]!,
    hpRatio: number(get('fight_hp_ratio')),
    intelligencePve: number(
      table('game_base_param').find((r) => r.codeId === 'common_pve_rate')?.config
    ),
    rank: curve(table('military_rank_lvup'), 'lv', (r) => attrs(r.attrs)),
    talents: Object.fromEntries(
      table('talent_skill_config').map((r) => [
        number(r.id),
        curve(rows(r.levels), 'levelValue', (l) => attrs(l.attrs))
      ])
    ),
    droneLevels: grouped(table('droneLevelUp'), 'group', 'level_Value', (r) => ({
      hp: number(r.hp),
      atk: number(r.atk)
    })),
    drones: table('drone_base').map((r) => ({
      id: number(r.id),
      group: number(r.level_group),
      type: number(r.type),
      preset: String(r.base_emit_preset),
      active: String(r.active_skill_emit_preset),
      skill: number(r.atk_skill_id),
      stars: Object.fromEntries(
        rows(r.droneStarUp).map((s) => [
          number(s.star),
          {
            hp: number(s.hp_ratio),
            atk: number(s.atk_ratio),
            skill: number(s.active_skill_id),
            cells: number(s.cell_num)
          }
        ])
      )
    })),
    droneSkills: droneSkills
      .filter((r) => r.type !== 2)
      .map((r) => ({
        id: number(r.id),
        cd: number(r.skillCD),
        first: 0,
        scale: number(r.ovrdAtkAddition),
        ...compileDroneCommands(r, buffs)
      })),
    dronePassives: droneSkills.filter((r) => r.type === 2).map(passive),
    droneBonds: Array.from(new Set(combos.map((c) => number(c.combine_id)))).map((id) => {
      const selected = combos.filter((c) => number(c.combine_id) === id)
      return {
        id,
        members: String(selected[0]!.drone_id).split(',').map(Number),
        levels: curve(selected, 'level', (r) => attrs(r.attrs)),
        threshold: Object.fromEntries(
          selected.map((r) => [number(r.level), number(r.drone_star_id)])
        )
      }
    }),
    guards: table('guard_main').map((r) => ({
      id: number(r.id),
      group: number(r.levelGroup),
      starGroup: number(r.starGroup),
      passive: number(r.passiveNum),
      preset: String(r.activeSkillEmitPreset),
      bullet: number(r.bulletIndex),
      pve: number(r.pveRate),
      skills: guardSkills
        .filter((s) => s.guardId === r.id)
        .map((s) => ({ id: number(s.id), level: number(s.needGuardLv) }))
    })),
    guardLevels: grouped(table('guard_level'), 'levelGroup'),
    guardStars: grouped(table('guard_star'), 'starGroup'),
    guardPassives: Object.fromEntries(
      table('guard_passive_skill').map((r) => [
        number(r.id),
        curve(guardPassives.filter((l) => l.quality === r.quality && l.levelGroup === r.levelGroup))
      ])
    ),
    guardBonds: table('guard_fetters').map((r) => ({
      id: number(r.id),
      members: ids(r.guardId),
      levels: { 1: attrs(r.attrs) },
      threshold: { 1: 0 }
    })),
    intelligence: table('intelligence_main').map((r) => {
      const selected = levels.filter((l) => l.levelGroup === r.levelGroup)
      return {
        id: number(r.id),
        levels: curve(selected),
        skills: Object.fromEntries(selected.map((v) => [number(v.level), number(v.skillId)]))
      }
    }),
    intelligenceBonds: table('intelligence_fetters').map((r) => {
      const selected = intelSets.filter((l) => l.fettersGroup === r.levelGroup)
      return {
        id: number(r.id),
        members: ids(r.intelligenceId),
        levels: curve(selected, 'level', (v) => attrs(v.attrs)),
        threshold: Object.fromEntries(
          selected.map((v) => [number(v.level), number(v.intelligenceLevel)])
        )
      }
    }),
    skills,
    effects: effectIds.map((id) => {
      const def = buffs.get(id)
      if (!def) throw new Error('Missing INTL battle_buff #' + id)
      return buff(def, buffs)
    })
  }
  validateIntlAccount(result)
  return result
}
