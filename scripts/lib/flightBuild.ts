import type {
  BuildDocument,
  Component,
  Loadout,
  Modifier
} from '../../src/shared/gameAssets/build/types'
import type { IntlWeapons } from '../../src/shared/gameAssets/intl/weapons'

type Row = Record<string, unknown>
type FlightTables = (table: string) => Row[]
const source = (table: string, key: number | string) => 'Res/Config/INTL/' + table + '.txt · ' + key
const rules =
  'Assets/LuaScripts/ConfigTable/EquipSuitConfig.lua · GetBelongedSuit / GetExtraSkillIds'

// Display names only, from column E of Assets/ExcelConfig/INTL/language.xlsx.
// Numeric attributes and suit membership are always read from the plaintext JSON export.
const fighters: Record<number, string> = {
  1: '红色魅影',
  2: '赤麟',
  3: '致命胡蜂',
  4: '地狱火',
  5: '幻影',
  6: '冰河',
  7: '女妖',
  8: '风洞',
  9: '雷电',
  10: '图腾',
  11: '夜翼',
  12: '巨石',
  13: '响尾蛇',
  14: '箭头',
  16: '乌鸦',
  17: '焚风',
  18: '闪光',
  19: '末日',
  20: '硬石',
  21: '瘟疫领主',
  22: '红蜘蛛',
  23: '天火',
  101: '征服者',
  102: '雷神',
  103: '毁灭者战机',
  104: '擎天柱',
  105: '威震天'
}
const equipment: Record<number, string> = {
  100: '速射主炮',
  101: '激光主炮',
  102: '电磁主炮',
  103: '蝠型镖',
  104: '霰弹炮',
  110: '加农副炮',
  111: '闪电副炮',
  112: '喷火副炮',
  113: '光棱副炮',
  114: '月镰副炮',
  120: '标准导弹',
  121: '高爆导弹',
  122: '闪电导弹',
  123: '聚能导弹',
  130: '硬化装甲',
  131: '电场装甲',
  132: '力场装甲',
  133: '回复生命装甲',
  134: '震荡装甲',
  140: '机炮无人机',
  141: '激光无人机',
  142: '导弹无人机',
  151: '必杀-超级激光',
  152: '必杀-超级炸弹'
}
const suitNames = ['征服者', '雷神', '毁灭者', '擎天柱', '威震天']
for (const [i, name] of suitNames.entries())
  for (const [j, slot] of ['主炮', '副炮', '导弹', i < 3 ? '装甲' : '护甲'].entries())
    equipment[2001 + i + j * 100] = name + slot

const positions = [
  ['main', '主炮'],
  ['sub', '副炮'],
  ['missile', '导弹'],
  ['armor', '装甲'],
  ['droneLeft', '左无人机'],
  ['droneRight', '右无人机'],
  ['ultimate', '必杀']
] as const
const stats: Record<number, string> = {
  1: 'equipAtk',
  2: 'subAtk',
  3: 'missileAtk',
  4: 'droneAtk',
  5: 'equipHp',
  6: 'ultimateAtk'
}
const labels = {
  fighterAtk: '机体攻击',
  fighterHp: '机体生命',
  crit: '暴击率',
  critDmg: '暴击倍率',
  equipAtk: '主炮攻击',
  equipHp: '装甲生命',
  elementType: '主炮类型（1 物理 / 2 能量）',
  subAtk: '副炮攻击',
  missileAtk: '导弹攻击',
  droneAtk: '无人机合计攻击',
  ultimateAtk: '必杀攻击',
  equipAtkP: '主炮攻击加成',
  suitAtkP: '套装全局攻击加成',
  presetMultiplier: '初始主炮发射倍率',
  subAtkP: '副炮攻击加成',
  missileAtkP: '导弹攻击加成',
  transformAtkP: '变身攻击加成',
  transformCD: '变身冷却',
  transformDuration: '变身持续',
  transformImmune: '变形期间普通免伤',
  mirrorHp: '镜像生命',
  mirrorBaseAtk: '镜像通用加成基数',
  mirrorAtk: '镜像常态主炮攻击'
}
const linkedKeys = [
  'fighterAtk',
  'fighterHp',
  'crit',
  'critDmg',
  'equipAtk',
  'equipHp',
  'elementType',
  'equipAtkP',
  'suitAtkP',
  'presetMultiplier',
  'transformAtkP',
  'transformCD',
  'transformImmune',
  'transformDuration'
]
const add = (target: string, amount: number): Modifier => ({ target, op: 'add', amount })
function field(row: Row, key: string) {
  const v = row[key]
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
  throw new Error('Invalid flight field ' + key + ' · ' + (row.id ?? row.group ?? 'attrs'))
}
function attr(row: Row, key: string) {
  if (!row.attrs || typeof row.attrs !== 'object')
    throw new Error('Missing flight attributes · ' + (row.id ?? row.group))
  return field(row.attrs as Row, key)
}
function indexed(rows: Row[], key: string, table: string) {
  const map = new Map<number, Row>()
  for (const row of rows) {
    const id = field(row, key)
    if (map.has(id)) throw new Error('Duplicate ' + source(table, id))
    map.set(id, row)
  }
  return (id: number) => {
    const row = map.get(id)
    if (!row) throw new Error('Missing ' + source(table, id))
    return row
  }
}

/** Construct a reproducible base-equipment snapshot from public INTL fighters and gear. */
export function createFlightBuild(read: FlightTables, weapons?: IntlWeapons): BuildDocument {
  const place = indexed(read('equip_place_def'), 'id', 'equip_place_def')
  const stage = indexed(
    read('equip_stage').filter((s) => field(s, 'grade') === 1),
    'group',
    'equip_stage'
  )
  const skill = indexed(read('fighter_extra_skill'), 'id', 'fighter_extra_skill')
  const catalog = new Map<string, Component>()
  const slotsByType = new Map<number, string[]>()
  const doc: BuildDocument = {
    schema: 'build@1',
    id: 'flightIntl',
    title: '飞行射击 · INTL 机体与套装',
    revision: '1',
    notes: [
      '配置来自 Res/Config/INTL，中文名按 Assets/ExcelConfig/INTL/language.xlsx 的 E 列匹配。机体与装备各自编号，排除 999999 占位项。',
      '采用机体基础 attrs 和装备 1 阶初始属性，不含升级、升星、词条、所有权和活动开放限制。四个主装备位必选，无人机和必杀选配。',
      '套装按在用部件计数，3 件与 5 件叠加。5 件主动技的释放时序由数值过程模拟。流派按 3 件成套优先，再按主炮类型分类。',
      '单发战斗仅传主炮、装甲和机体。副炮、导弹、无人机及必杀独立列示，未并入主炮伤害。加成为小数，0.15 表示 15%。',
      '搜索默认锁定机体、无人机和必杀，按常态主炮攻击、期望暴击倍率、平均变身增益与生命的乘积排序。该指标仅用于筛选。',
      '默认使用关卡敌人。显式指定构筑对手才启用同频对练，映射对方主炮攻击、生命、元素、暴击与变身。该对练为比较假设。',
      '套装三件效果使用 attrs2 的全局攻击加成。单部位取首个主炮预设，战役按各发射器分别结算。',
      '收集羁绊仅用于检查集齐门槛。默认无历史收藏，按方案手动添加，未读取账号状态。哨卫按曾拥有计，智能还需逐级激活。未将配置中的潜在收益计入战斗。'
    ].join('\n'),
    attributes: Object.entries(labels).map(([id, name]) => ({
      id,
      name,
      value: 0,
      min: 0,
      evidence: 'assumed',
      source: id.startsWith('mirror')
        ? '镜像对手投影，按基础机体与装备推算'
        : '零起点，由所选机体、装备和套装写入'
    })),
    slots: [
      {
        id: 'fighter',
        name: '战机',
        min: 1,
        capacity: 1,
        source: source('equip_suit', 'compFighter'),
        evidence: 'configured'
      }
    ],
    components: [],
    synergies: [],
    archetypes: [],
    loadouts: [],
    active: 'suit1',
    bindings: {
      self: Object.fromEntries(linkedKeys.map((id) => [id, id])),
      other: {
        opponentHp: 'mirrorHp',
        opponentAtk: 'mirrorAtk',
        opponentBaseAtk: 'mirrorBaseAtk',
        opponentElementType: 'elementType',
        opponentCrit: 'crit',
        opponentCritDmg: 'critDmg',
        opponentTransformAtkP: 'transformAtkP',
        opponentTransformImmune: 'transformImmune',
        opponentTransformDuration: 'transformDuration',
        opponentTransformCD: 'transformCD'
      },
      process: 'flight',
      draw: '(hpA<=0 && hpB<=0) || (hpA>0 && hpB>0)'
    },
    score:
      '(mirrorAtk+mirrorBaseAtk*transformAtkP*transformDuration/max(1,transformCD))*(1+crit*(critDmg-1))*mirrorHp',
    settings: {
      seed: 2026,
      runs: 16,
      limit: 10000,
      top: 10,
      alertRate: 0.7,
      alertFactor: 8,
      locked: ['fighter', 'droneLeft', 'droneRight', 'ultimate']
    }
  }
  for (const [i, [id, name]] of positions.entries()) {
    const type = field(place(i + 1), 'canEquipped')
    const slots = slotsByType.get(type) ?? []
    slots.push(id)
    slotsByType.set(type, slots)
    doc.slots.push({
      id,
      name,
      min: i < 4 ? 1 : 0,
      capacity: 1,
      evidence: 'configured',
      source: source('equip_place_def', i + 1)
    })
  }
  function insert(item: Component) {
    if (catalog.has(item.id)) throw new Error('Duplicate flight part ' + item.id)
    catalog.set(item.id, item)
    doc.components.push(item)
  }
  for (const f of read('fighter_def')) {
    const id = field(f, 'id')
    if (id === 999999 || !f.isOpen) continue
    insert({
      id: 'f' + id,
      name: (fighters[id] ?? String(f.name)) + ' · ' + id,
      slots: ['fighter'],
      tags: ['战机'],
      cost: 0,
      limit: 1,
      evidence: 'configured',
      source: source('fighter_def', id) + ' · attrs',
      effects: [
        add('fighterAtk', attr(f, 'atk#fighter')),
        add('fighterHp', attr(f, 'hpMAX#fighter')),
        add('crit', attr(f, 'crit#total')),
        add('critDmg', attr(f, 'critDamage#total')),
        { target: 'mirrorHp', op: 'set', amount: 'floor(fighterHp+equipHp)', priority: 100 },
        add('transformImmune', Number(f.rarity) === 4 ? 1 : 0),
        {
          target: 'mirrorBaseAtk',
          op: 'set',
          amount: 'f32((fighterAtk+equipAtk)*presetMultiplier)',
          priority: 100
        },
        {
          target: 'mirrorAtk',
          op: 'set',
          amount: 'f32(((fighterAtk+equipAtk)*(1+suitAtkP)+equipAtk*equipAtkP)*presetMultiplier)',
          priority: 100
        }
      ]
    })
  }
  for (const part of read('equip_comp_def')) {
    const id = field(part, 'id')
    if (id === 999999) continue
    const type = field(part, 'compType'),
      group = field(part, 'group')
    const slots = slotsByType.get(type),
      target = stats[type]
    if (!slots?.length || !target) throw new Error('Unknown equipment type ' + type)
    const base = stage(group),
      stat = String(base.growAttrType)
    const effects = [add(target, attr(base, stat))]
    const tags: string[] = [positions.find(([slot]) => slot === slots[0])![1]]
    if (type === 1) {
      const element = field(part, 'atkType')
      if (element !== 1 && element !== 2) throw new Error('Unknown main gun type ' + element)
      effects.push({ target: 'elementType', op: 'set', amount: element })
      const preset = weapons?.gear.find((g) => g.id === id)?.presets[0]
      const scale = weapons?.presets.find((p) => p.name === preset)?.scale
      if (weapons && !scale) throw Error('Unknown main gun preset · ' + id)
      effects.push({ target: 'presetMultiplier', op: 'set', amount: scale ?? 1 })
      tags.push(element === 1 ? '物理主炮' : '能量主炮')
    }
    insert({
      id: 'e' + id,
      name: (equipment[id] ?? String(part.name)) + ' · ' + id,
      slots: [...slots],
      tags,
      cost: 0,
      limit: slots.length,
      effects,
      evidence: 'configured',
      source:
        source('equip_comp_def', id) +
        ' → ' +
        source('equip_stage', 'group=' + group + ' · grade=1 · ' + stat)
    })
  }
  const comparisons: Loadout[] = []
  for (const suit of read('equip_suit')) {
    const id = field(suit, 'id'),
      aircraft = field(suit, 'compFighter')
    const name = suitNames[id - 1] ?? fighters[aircraft] ?? String(suit.nameKey)
    const tag = name + '套装'
    const picks = {
      fighter: ['f' + aircraft],
      main: ['e' + field(suit, 'compMainGun')],
      sub: ['e' + field(suit, 'compAssistantGun')],
      missile: ['e' + field(suit, 'compMissile')],
      armor: ['e' + field(suit, 'compArmor')]
    }
    // Numeric IDs are shared by unrelated aircraft and weapons, e.g. 102.
    const members = Object.values(picks).flat()
    for (const [slot, [member]] of Object.entries(picks)) {
      const part = catalog.get(member!)
      if (!part?.slots.includes(slot))
        throw new Error('Invalid suit member ' + member + ' · ' + source('equip_suit', id))
      part.tags.push(tag)
    }
    const three = skill(field(suit, 'suit3')),
      five = skill(field(suit, 'suit5'))
    const globalBonus = (item: Row) => {
      const effects = item.attrs2 as { battleAttrTarget: number; battleAttrs: Row[] }[]
      const bonus = effects.find((e) => e.battleAttrTarget === 999)?.battleAttrs[0]
      if (!bonus) throw Error('Missing global suit buff ' + item.id)
      return field(bonus, 'atkP')
    }
    const origin = source('equip_suit', id)
    doc.synergies.push({
      id: 'set' + id,
      name: tag,
      members,
      tags: [],
      match: 'any',
      scope: 'selected',
      stack: 'all',
      evidence: 'configured',
      source:
        origin + ' → ' + source('fighter_extra_skill', three.id + ' / ' + five.id) + ' · ' + rules,
      tiers: [
        {
          count: 3,
          effects: [add('suitAtkP', globalBonus(three))]
        },
        {
          count: 5,
          effects: [
            add('transformAtkP', globalBonus(five)),
            add('transformCD', field(five, 'skillCD')),
            add('transformDuration', field(five, 'duration'))
          ]
        }
      ]
    })
    doc.archetypes!.push({
      id: 'family' + id,
      name: name + '系',
      tags: [tag],
      match: 'any',
      min: 3,
      evidence: 'assumed',
      source: origin + ' · 按 3 件激活归类'
    })
    doc.loadouts.push({
      id: 'suit' + id,
      name: name + ' · 5 件',
      picks,
      evidence: 'configured',
      source: origin
    })
    comparisons.push({
      id: 'mixed' + id,
      name: name + ' · 3 件',
      evidence: 'assumed',
      source: origin + ' · 导弹及装甲换成普通件',
      picks: {
        fighter: [...picks.fighter],
        main: [...picks.main],
        sub: [...picks.sub],
        missile: ['e120'],
        armor: ['e130']
      }
    })
  }
  doc.loadouts.push(...comparisons)
  for (const [id, name, main] of [
    ['physical', '物理主炮', 'e100'],
    ['energy', '能量主炮', 'e101']
  ] as const) {
    doc.archetypes!.push({
      id,
      name,
      tags: [name],
      match: 'any',
      min: 1,
      evidence: 'assumed',
      source: source('equip_comp_def', 'atkType')
    })
    doc.loadouts.push({
      id: 'base' + id,
      name: '红色魅影 · ' + name,
      evidence: 'assumed',
      source: '普通 1 阶部件对照组',
      picks: { fighter: ['f1'], main: [main], sub: ['e110'], missile: ['e120'], armor: ['e130'] }
    })
  }
  addCollections(doc, read)
  if (weapons)
    for (const [index, ultimate] of [151, 152].entries()) {
      const base = doc.loadouts[index]!
      doc.loadouts.push({
        id: 'wing' + (index + 1),
        name: base.name + ' · 双机与必杀',
        evidence: 'assumed',
        source: '双无人机与必杀的全槽对照方案，未绑定账号',
        picks: {
          ...base.picks,
          droneLeft: ['e140'],
          droneRight: ['e' + (141 + index)],
          ultimate: ['e' + ultimate]
        }
      })
    }
  return doc
}

const albumNames = {
  guard: {
    label: '哨卫',
    items:
      '裂爪 突袭 重铠 迅羽 轰煞 穹仪 怒炎 磐石 旋刃 流影 弧光 龙牙 苍翼 圣盾 影卫 幻星 棘锋 蛮甲 闪击 岚翅 矩星'.split(
        ' '
      ),
    sets: '钢铁苍穹 星穹巡游 渊狱龙息 双星脉冲 幻光壁垒 裂空龙息 影袭协奏 量子怒炎 终焉序曲'.split(
      ' '
    ),
    rule: 'Assets/Scripts/FSCore/Data/Guard/GuardModel.cs · SyncFetters / ContainsOwnedGuard · 历史集齐全部成员'
  },
  intelligence: {
    label: '智能',
    items:
      '幻灵犬 龙帝 战姬 水灵 炎刺 仙灵 星使 黯月 魔铠 金翼 雪女 暴龙 蛙皇 翼龙 魔眼 章鱼 血蝠 钢爪 狂龙 咆哮 暗鸦 刃翅 黯鹤 猎豹 蜻蜓 海豚 狂狼 犀牛 猛犸象 羚羊 巨神兵 尖刺 灯笼 赤影 火蜥 毒蝎 瓢虫 战鹰 青鸾 黑曜石 布丁 星瞳 团子 火球 咕噜'.split(
        ' '
      ),
    sets: '量子穿梭 湮灭 电能激荡 焦土协议 反射力场 结构加固 过载协议 智能维修 守护 物理强化 能量强化 物理抵抗 能量抵抗 等离子护盾'.split(
      ' '
    ),
    rule: 'Assets/Scripts/FSCore/Data/Intelligence/IntelligenceModel.cs · GetFetterActiveRedDot / GetFetterLevelUpCount · 集齐可激活，升级要求全员达标'
  }
}

// A player inventory does not establish whether a passive is enabled or a particular
// level has been earned. Only count completed groups, never grant the listed rewards.
function addCollections(doc: BuildDocument, read: FlightTables) {
  const levels = read('intelligence_fetters_level')
  for (const kind of ['guard', 'intelligence'] as const) {
    const { items, sets, label, rule } = albumNames[kind]
    const counter = kind + 'Sets'
    doc.attributes.push({
      id: counter,
      name: label + '集齐组数（门槛参考）',
      min: 0,
      value: 0,
      evidence: 'assumed',
      source: rule + ' · 不计入战斗'
    })
    const available = new Set<string>()
    for (const item of read(kind + '_main')) {
      const id = field(item, 'id')
      const key = kind + id
      available.add(key)
      doc.components.push({
        id: key,
        name: label + ' · ' + (items[id - 1] ?? String(item.nameKey)) + ' ' + id,
        tags: [label],
        collectionOnly: true,
        slots: [],
        cost: 0,
        limit: 1,
        effects: [],
        evidence: 'configured',
        source: source(kind + '_main', id) + ' · ' + item.nameKey
      })
    }
    for (const set of read(kind + '_fetters')) {
      const id = field(set, 'id'),
        origin = source(kind + '_fetters', id)
      const ids = set[kind + 'Id']
      if (!Array.isArray(ids) || !ids.length) throw new Error('Missing members · ' + origin)
      const members = ids.map((n) => kind + n)
      if (members.some((key) => !available.has(key)) || new Set(members).size !== ids.length)
        throw new Error('Invalid members · ' + origin)
      let reference: string
      if (kind === 'guard') reference = JSON.stringify(set.attrs)
      else {
        const group = field(set, 'levelGroup')
        const upgrades = levels
          .filter((v) => field(v, 'fettersGroup') === group)
          .sort((a, b) => field(a, 'level') - field(b, 'level'))
        if (!upgrades.length) throw new Error('Missing collection progression · ' + origin)
        const first = upgrades[0]!,
          last = upgrades.at(-1)!
        reference =
          source('intelligence_fetters_level', 'fettersGroup=' + group) +
          ' · ' +
          upgrades.length +
          ' 级 · 全员等级 ' +
          field(first, 'intelligenceLevel') +
          ' 至 ' +
          field(last, 'intelligenceLevel') +
          ' · ' +
          JSON.stringify(first.attrs) +
          ' 至 ' +
          JSON.stringify(last.attrs)
      }
      doc.synergies.push({
        id: kind + 'Set' + id,
        name: label + ' · ' + (sets[id - 1] ?? String(set.nameKey ?? set.name)) + '（门槛）',
        members,
        tags: [],
        scope: 'collection',
        match: 'any',
        stack: 'highest',
        evidence: 'configured',
        source: origin + ' · ' + rule + ' · 收益仅供查表，未计入战斗 · ' + reference,
        tiers: [{ count: members.length, effects: [add(counter, 1)] }]
      })
    }
  }
}
