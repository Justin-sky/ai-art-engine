import { readFileSync, realpathSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  validateProgression,
  type Progression,
  type Drop,
  type Grant,
  type Hull
} from '../../src/shared/gameAssets/intl/progression'
import type { FlightTables } from './flightNumerical'

type Row = Record<string, unknown>
function records(v: unknown): Row[] {
  return Array.isArray(v) ? v : []
}
function ids(v: unknown): number[] {
  return Array.isArray(v) ? v.map(Number) : []
}
function grants(v: unknown): Grant[] {
  return records(v).map((x) => [Number(x.itemType), Number(x.itemCount)])
}

// Keep the XZ section of the player entity trigger pair, not its rendered dimensions.
function hull(root: string, unit: string): Hull | undefined {
  if (!/^[a-zA-Z0-9_-]+$/.test(unit)) throw Error('Invalid fighter unit')
  const path = join(root, 'Assets/BundleAssets/BattleUnits', unit + '.prefab')
  if (!existsSync(path)) return
  if (realpathSync(path) !== path) throw Error('Linked player prefab')
  const docs = readFileSync(path, 'utf8').split(/^--- !u!/m)
  const game = (d: string) => d.match(/m_GameObject: \{fileID: (-?\d+)/)?.[1]
  const field = (d: string, k: string) =>
    d.match(new RegExp('  ' + k + ': ([^\\r\\n]+)'))?.[1] ?? ''
  const axis = (d: string, k: string, a: string) =>
    Number(field(d, k).match(new RegExp(a + ': ([-+\\d.eE]+)'))?.[1])
  for (const d of docs.filter(
    (t) =>
      t.startsWith('136 ') && field(t, 'm_IsTrigger') === '1' && field(t, 'm_Direction') === '2'
  )) {
    const box = docs.find((t) => t.startsWith('65 ') && game(t) === game(d))
    const tr = docs.find((t) => t.startsWith('4 ') && game(t) === game(d))
    if (!box || !tr) continue
    const scale = axis(tr, 'm_LocalScale', 'x')
    const radius = Number(field(d, 'm_Radius')) * scale
    return [
      radius,
      Math.max(0, (Number(field(d, 'm_Height')) * scale) / 2 - radius),
      axis(d, 'm_Center', 'z') * scale,
      (axis(box, 'm_Size', 'x') * scale) / 2,
      (axis(box, 'm_Size', 'z') * scale) / 2,
      axis(box, 'm_Center', 'z') * scale
    ]
  }
}
export function compileIntlProgression(root: string, read: FlightTables) {
  const byId = (key: string) => new Map(read(key).map((v) => [Number(v.id), v]))
  const levels = read('stage_level_config').filter(
    (s) => Number(s.id) >= 1001 && Number(s.id) <= 1099
  )
  const r: Progression = {
    stages: {},
    waveDrops: {},
    weights: {},
    drops: {},
    cards: {},
    groups: {},
    pools: {},
    envGroups: {},
    bodies: {},
    inherent: {},
    levels: levels.map((s, i) => {
      if (Number(s.id) !== 1001 + i) throw Error('Unordered level')
      return [Number(s.expMax), Number(s.hpMAX), Number(s.atk), Number(s.def), Number(s.petAtkP)]
    })
  }
  for (const f of read('fighter_def')) {
    if (Number(f.id) === 999999) continue
    const body = hull(root, String(f.unitName))
    const inherent = f.inherentSpecialAttr as Row | undefined
    r.inherent![Number(f.id)] = [
      Number(inherent?.suctionRange ?? 0) * 1.8,
      Number(inherent?.revivalShieldDur ?? 0)
    ]
    if (body) r.bodies[Number(f.id)] = body
  }
  for (const part of read('entity_property')) r.weights[Number(part.id)] = Number(part.dropWeight)
  const waves = byId('stage_wave_reward'),
    group = byId('item_drop_group'),
    defs = byId('item_drop_def'),
    items = byId('item_def'),
    pools = byId('battle_skill_pool')
  for (const s of read('stage_config')) {
    const id = Number(s.id)
    if (id < 10001 || id > 10999) continue
    const pool = Number(s.skillPool)
    const entry = s.runConsume as Row
    if (entry?.itemType !== 2) throw Error('Missing energy cost ' + id)
    r.stages[id] = {
      pool,
      entry: Number(entry.itemCount),
      first: {},
      victory: grants(s.drop_item),
      cap: Object.fromEntries(records(s.dropsume).map((d) => [Number(d.dropId), Number(d.count)]))
    }
    const poolConfig = pools.get(pool)!
    if (poolConfig.envGroup != null && Number(poolConfig.envGroup) !== 0)
      r.envGroups![pool] = Number(poolConfig.envGroup)
    r.pools[pool] ??= Object.fromEntries(
      records(poolConfig.waveRestraint).map((t) => [Number(t.level), Number(t.groupId)])
    )
    for (const wid of ids(s.waveId)) {
      const config = waves.get(wid)!
      const drops = ids(config.waveDropIds),
        reward = ids(config.waveRewardIds)
      r.waveDrops[wid] = [drops, reward]
      for (const gid of [...drops, ...reward]) {
        if (r.drops[gid]) continue
        const g = group.get(gid)!
        const list: Drop[] = ids(g.DropID).map((id) => {
          const d = defs.get(id)!,
            item = items.get(Number(d.itemId))!
          return [
            id,
            Number(d.dropWeight),
            Number(item.type),
            Number(d.countMax),
            Number(item.value ?? 1),
            Number(d.equipId ?? 0)
          ]
        })
        r.drops[gid] = [Number(g.dropProb), list]
      }
    }
  }
  for (const row of read('stage_rewards')) {
    const s = r.stages[Number(row.stageId)]
    if (s) s.first[Number(row.waveId)] = grants(row.rewards)
  }
  const groups = new Set(Object.values(r.pools).flatMap((p) => Object.values(p)))
  for (const group of Object.values(r.envGroups!)) groups.add(group)
  const mapped: Record<string, string> = {
    atk: 'atk',
    atkP: 'atkP',
    hpMAXP: 'hpP',
    crit: 'crit',
    critDamage: 'critDmg',
    dmgReductionP: 'dmgRed'
  }
  for (const c of read('battle_skill_def')) {
    const bonus: Record<string, number> = {}
    for (const part of records(c.attrs2)) {
      if (part.battleAttrTarget !== 999) continue
      for (const entry of records(part.battleAttrs))
        for (const [k, n] of Object.entries(entry)) {
          if (!mapped[k]) throw Error('Unknown global buff: ' + k)
          const key = mapped[k]!
          bonus[key] = (bonus[key] ?? 0) + Number(n)
        }
    }
    const id = Number(c.id)
    r.cards[id] = {
      id,
      kind: Number(c.kindId),
      level: Number(c.level),
      main: c.primary === 1,
      ...(c.primary === 3 ? { consumable: true } : {}),
      locked: !!c.isLocked,
      need: ids(c.emittingPart),
      unlock: ids(c.unlockEPs),
      fighter: ids(c.canUseFighterIds),
      equip: ids(c.canUseEquipIds),
      bonus,
      rank: Number(c.recommendedWeight ?? 0),
      power: grants(c.items).reduce((s, [type, count]) => s + (type === 16 ? count : 0), 0),
      children: ids(c.childSkillIds),
      suction: Number((c.unitSpecialAttr as Row | undefined)?.suctionRange ?? 0),
      special:
        !!c.emittingPreset ||
        (!!c.unitSpecialAttr && !(c.unitSpecialAttr as Row).suctionRange) ||
        records(c.attrs2).some((e) => e.battleAttrTarget !== 999)
    }
  }
  for (const row of read('battle_card_conf')) {
    const gid = Number(row.group)
    if (groups.has(gid)) (r.groups[gid] ??= []).push([Number(row.skillId), Number(row.weight)])
  }
  validateProgression(r)
  return r
}
