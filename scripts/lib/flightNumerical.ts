import { blankNumerical, ensure } from '../../src/shared/gameAssets/simulation/numeric'
import type { NumericalDocument, NumberProcess } from '../../src/shared/gameAssets/simulation/types'

export type FlightTables = (table: string) => Record<string, unknown>[]
export interface FlightScenario {
  /** Main campaign stage. Omit waveId to select its final wave. */
  stageId?: number
  waveId?: number
  /** The first configured trigger and first batch are selected by default, not sampled. */
  groupId?: number
  batchId?: number
}

// [display name, default, max, min, unit]. Defaults are explicitly assumed unless
// replaced by an INTL configuration value or an override with recorded provenance.
type Spec = [string, number?, number?, number?, string?]
const inputs = {
  fighterAtk: ['战机攻击', 250],
  fighterHp: ['战机生命', 1000],
  equipAtk: ['主炮攻击', 100],
  equipHp: ['机体装甲生命', 400],
  equipAtkP: ['装备攻击额外比例', 0, 20],
  upgradeAtk: ['主炮强化增量'],
  upgradeHp: ['装甲强化增量'],
  atk: ['通用攻击加值'],
  atkP: ['通用攻击加成', 0, 100],
  suitAtkP: ['套装通用攻击加成', 0, 100],
  hp: ['通用生命加值'],
  hpP: ['通用生命加成', 0, 100],
  def: ['机体防御'],
  crit: ['主炮暴击率', 0.1, 10],
  critDmg: ['基础暴伤倍率', 2, 100],
  dmgInc: ['通用增伤', 0, 100],
  dmgRed: ['机体通用减伤', 0, 1],
  dmAtkAddn: ['弹道攻击倍率调整', 1, 1000, 0.0001],
  presetMultiplier: ['发射口预设攻击倍率', 1, 1000, 0.0001],
  transformAtkP: ['变形期间攻击加成', 0, 20],
  transformCD: ['变形启动周期', 0, 3600, 0, 's'],
  transformDuration: ['变形持续时间', 0, 3600, 0, 's'],
  transformImmune: ['变形免疫非强制伤害 · 稀有度 4', 0, 1],
  enemyHp: ['目标部位生命', 49800, 1e15, 1],
  enemyAtk: ['目标基础攻击', 236, 1e12],
  enemyDef: ['目标防御'],
  enemyDmgRed: ['目标通用减伤', 0, 1],
  totalCombatPower: ['当前总战力 · 外部面板', 3000, 1e15],
  recommendCombatPower: ['关卡推荐战力', 3000, 1e15],
  powerImpactThreshold: ['关卡战力阈值首项 · 0 关闭', 0, 1e15],
  stagePassed: ['是否已通关 · 1 是', 0, 1],
  shotsPerSecond: ['每秒主炮接触次数', 4, 100, 0.01],
  retaliationEvery: ['反击间隔 · 主炮接触次数', 15, 4096, 1],
  retaliationContact: ['反击弹接触概率', 0.7, 1],
  fighterAtkP: ['战机攻击额外比例', 0, 20],
  fighterHpP: ['战机生命额外比例', 0, 20],
  aviatorAtk: ['飞行员攻击'],
  aviatorHp: ['飞行员生命'],
  aviatorAtkP: ['飞行员攻击额外比例', 0, 20],
  aviatorHpP: ['飞行员生命额外比例', 0, 20],
  aceAtk: ['指挥官攻击'],
  aceHp: ['指挥官生命'],
  aceAtkP: ['指挥官攻击额外比例', 0, 20],
  aceHpP: ['指挥官生命额外比例', 0, 20],
  equipHpP: ['装备生命额外比例', 0, 20],
  droneAtk: ['无人机贡献攻击'],
  droneHp: ['无人机贡献生命'],
  campAtk: ['势力攻击'],
  campHp: ['势力生命'],
  mothershipAtk: ['母舰攻击'],
  mothershipHp: ['母舰生命'],
  mothershipAtkP: ['母舰攻击额外比例', 0, 20],
  mothershipHpP: ['母舰生命额外比例', 0, 20],
  rankAtk: ['军衔攻击'],
  rankHp: ['军衔生命'],
  chipAtk: ['芯片引擎攻击'],
  chipHp: ['芯片引擎生命'],
  elementType: ['主炮元素 · 0 默认 1 物理 2 能量 3 无', 1, 3],
  enemyElementType: ['敌弹元素 · 0 默认 1 物理 2 能量 3 无', 2, 3],
  physicAtk: ['物理攻击'],
  physicDef: ['物理防御'],
  energyAtk: ['能量攻击'],
  energyDef: ['能量防御'],
  enemyPhysicAtk: ['敌方物理攻击'],
  enemyPhysicDef: ['敌方物理防御'],
  enemyEnergyAtk: ['敌方能量攻击'],
  enemyEnergyDef: ['敌方能量防御'],
  branchAtk: ['对目标两类兵种合计攻击'],
  branchAtkP: ['对兵种合计攻击加成', 0, 20],
  wayAtkP: ['弹道攻击加成', 0, 20],
  accuracy: ['主炮命中修正', 0, 10],
  dodge: ['机体闪避率', 0, 10],
  advantage: ['我方优势', 0, 10],
  resistance: ['我方抵抗', 0, 10],
  targetAdvDown: ['我方削减敌方优势', 0, 10],
  targetResistDown: ['我方削减敌方抵抗', 0, 10],
  enemyAccuracy: ['敌弹命中修正', 0, 10],
  enemyDodge: ['目标闪避率', 0, 10],
  enemyAdvantage: ['敌方优势', 0, 10],
  enemyResistance: ['敌方抵抗', 0, 10],
  enemyAdvDown: ['敌方削减我方优势', 0, 10],
  enemyResistDown: ['敌方削减我方抵抗', 0, 10],
  critResist: ['机体暴击抵抗', 0, 10],
  enemyCritResist: ['目标暴击抵抗', 0, 10],
  enemyCrit: ['敌弹暴击率', 0, 10],
  enemyCritDmg: ['敌弹暴伤倍率', 2, 100],
  enemyCritDmgRed: ['敌方暴伤减免', 0, 1],
  critDmgRed: ['机体暴伤减免', 0, 1],
  typeCrit: ['伤害类型暴击加成', 0, 10],
  typeCritDmg: ['伤害类型暴伤加成', 0, 10],
  forceHit: ['强制命中 · 1 开启', 0, 1],
  forceCritType: ['暴击规则 · 0 常规 1 必暴 2 禁暴', 0, 2],
  forceDodge: ['力场护甲额外闪避 · 已生效', 0, 10],
  enemyForceDodge: ['目标力场护甲额外闪避 · 已生效', 0, 10],
  useTransCrit: ['启用转暴 · 1 开启', 0, 1],
  critTransSrc: ['转暴来源暴击率 · 三发射口均值', 0, 10],
  critDmgTransSrc: ['转暴来源暴伤 · 三发射口均值', 2, 100],
  critTransRatio: ['暴击率转化倍率', 1, 100],
  critDmgTransRatio: ['暴伤转化倍率', 1, 100],
  rndDmgInc: ['随机增伤幅度', 0, 100],
  rndDmgIncProb: ['随机增伤概率', 0, 1],
  forceRndDmg: ['强制触发随机增伤 · 1 开启', 0, 1],
  droneSlot: ['无人机弹 · 1 开启', 0, 1],
  guardSlot: ['哨卫弹 · 1 开启', 0, 1],
  intellTag: ['智能弹 · 1 开启', 0, 1],
  guardUp: ['哨卫增伤', 0, 100],
  enemyGuardDown: ['目标对哨卫减伤', 0, 1],
  droneTypeUp: ['无人机系别增伤 · 电击、折射或燃烧', 0, 100],
  enemyDroneTypeDown: ['目标对相应无人机系别减伤', 0, 100],
  inStatusDmgInc: ['目标处于间伤状态时增伤', 0, 100],
  indirectTypeDmgInc: ['间接伤害类型增伤', 0, 100],
  indirectStatusDmgInc: ['间接伤害易伤', 0, 100],
  indirectRatio: ['间伤单次结算倍率', 0, 100],
  shieldPoint: ['初始护盾值', 0, 1e15],
  enemyShieldPoint: ['目标初始护盾值', 0, 1e15],
  branchRed1: ['我方对敌第一兵种减伤', 0, 1],
  branchRed2: ['我方对敌第二兵种减伤', 0, 1],
  elementRed: ['我方对敌弹元素减伤', 0, 1],
  enemyDmgInc: ['敌弹通用增伤 · 含哨卫减益', 0, 100, -1],
  enemyDmAtkAddn: ['敌弹攻击倍率', 1, 1000],
  enemyForceHit: ['敌弹强制命中 · 1 开启', 0, 1],
  enemyForceCritType: ['敌弹暴击规则 · 0 常规 1 必暴 2 禁暴', 0, 2],
  branchDmgInc: ['对兵种合计增伤', 0, 100],
  elementDmgInc: ['当前元素增伤', 0, 100],
  stackDmgInc: ['间接伤害层数合计增伤', 0, 100],
  conditionDmgInc: ['条件已触发增伤 · 不含间伤状态', 0, 100],
  typeDmgInc: ['当前伤害类型增伤', 0, 100],
  statusDmgInc: ['目标易伤', 0, 100],
  enemyBranchRed1: ['对我方第一兵种减伤', 0, 1],
  enemyBranchRed2: ['对我方第二兵种减伤', 0, 1],
  enemyElementRed: ['目标对当前元素减伤', 0, 1],
  lifeMultiplier: ['当前弹龄倍率', 1, 100],
  fieldBonus: ['当前能力场加成', 0, 100],
  consumed: ['穿透已消耗比例', 0, 1],
  cardCount: ['已使用的技能牌次数', 0, 1000],
  damageByCards: ['启用普通弹技能牌增伤 · 1 是', 0, 1],
  finalDmgInc: ['我方最终增伤', 0, 100],
  finalDmgRed: ['我方最终减伤', 0, 100],
  enemyFinalDmgInc: ['敌方最终增伤', 0, 100],
  enemyFinalDmgRed: ['敌方最终减伤', 0, 100],
  opponentHp: ['对手生命 · 0 使用关卡敌人', 0, 1e15],
  opponentAtk: ['对手常态主炮总攻', 0, 1e12],
  opponentBaseAtk: ['对手通用加成基数', 0, 1e12],
  opponentElementType: ['对手主炮元素', 0, 3],
  opponentCrit: ['对手主炮暴击率', 0, 10],
  opponentCritDmg: ['对手主炮基础暴伤', 0, 100],
  opponentTransformAtkP: ['对手变形加成', 0, 20],
  opponentTransformDuration: ['对手变形时长', 0, 3600, 0, 's'],
  opponentTransformImmune: ['对手变形免疫非强制伤害', 0, 1],
  opponentTransformCD: ['对手变形启动周期', 0, 3600, 0, 's']
} satisfies Record<string, Spec>
type Input = keyof typeof inputs
export type FlightInputs = Partial<Record<Input, number>>
export type FlightSources = Partial<Record<Input, string>>

// Confirmed m_PropertyId and line in Assets/BundleAssets/BattleUnits/{unitName}.prefab.
// One part per unit, not the entire boss. Never interpolate a config value into a filesystem read.
const partIds = new Map<string, [number, number]>([
  ['base_small', [1201, 173]],
  ['base_small_yellow', [1201, 565]],
  ['base_small_green', [1201, 700]],
  ['EnemyPlaneWhite', [1201, 167]],
  ['helicopter_small', [1301, 446]],
  ['helicopter', [1401, 17805]],
  ['helicopter_01', [1401, 18518]],
  ['changyifeiji', [1301, 120]],
  ['syzsj', [1401, 7559]],
  ['GhostFighter', [1501, 537]],
  ['CloudMaster', [1501, 5070]],
  ['Sboss_helicopter_small_difficult', [1501, 27142]],
  ['Sboss_helicopter_small_difficult_1', [1501, 17212]],
  ['Sboss_helicopter_small_crazy', [1501, 17536]],
  ['Sboss_helicopter_difficult', [1501, 17807]],
  ['Sboss_helicopter_crazy', [1501, 3067]],
  ['Sboss_helicopter_difficult_1', [1501, 10817]],
  ['Sboss_helicopter_crazy_2', [1501, 4844]],
  ['Sboss_helicopter_01', [1501, 14533]],
  ['tankBOSS', [210101, 20860]],
  ['hyzhishengjiBOSS', [210504, 15135]],
  ['helicopter_boss', [211505, 35022]],
  ['Boss_Airplane_Big', [210303, 34183]],
  ['TankBOSS_Heavy', [210605, 82216]],
  ['TrainBoss', [210408, 68668]],
  ['OceanBOSS', [210710, 88517]],
  ['Boss_Spider', [210807, 494096]],
  ['GeminiBoss', [210910, 29203]],
  ['SubmarineBoss', [211105, 9958]],
  ['FaceBoss', [211202, 82695]]
])

const configPath = 'Res/Config/INTL/'
export function flightScenarioInputs(read: FlightTables, scenario: FlightScenario) {
  const values: FlightInputs = {}
  const sources: FlightSources = {}
  const set = (id: Input, v: unknown, path: string) => {
    ensure(typeof v === 'number' && Number.isFinite(v), 'Missing INTL number · ' + path)
    values[id] = v
    sources[id] = configPath + path
  }
  function row(table: string, id: number) {
    const found = read(table).find((r) => String(r.id) === String(id))
    ensure(found, 'Missing INTL row · ' + table + '#' + id)
    return found
  }
  function attr(attrs: unknown, field: string) {
    ensure(
      attrs && typeof attrs === 'object' && Object.hasOwn(attrs, field),
      'Missing INTL attribute · ' + field
    )
    return (attrs as Record<string, unknown>)[field]
  }
  const fighter = row('fighter_def', 101)
  for (const [id, field] of [
    ['fighterAtk', 'atk#fighter'],
    ['fighterHp', 'hpMAX#fighter'],
    ['crit', 'crit#total'],
    ['critDmg', 'critDamage#total']
  ] as const)
    set(id, attr(fighter.attrs, field), 'fighter_def.txt [101].attrs.' + field)
  // PlayerCommandSender.cs:178 and UserEquippedData.cs:212–217 use emitter equipment here.
  const weapon = row('equip_comp_def', 2001)
  const armor = row('equip_comp_def', 2301)
  set('elementType', weapon.atkType, 'equip_comp_def.txt [2001].atkType')
  const equipment = read('equip_stage')
  for (const [id, group, field] of [
    ['equipAtk', Number(weapon.group), 'atk#tgt10_emit0'],
    ['equipHp', Number(armor.group), 'hpMAX#tgt10_emit7']
  ] as const) {
    const item = equipment.find((r) => Number(r.group) === group && Number(r.grade) === 1)
    set(
      id,
      attr(item?.attrs, field),
      'equip_stage.txt [group=' + group + ',grade=1].attrs.' + field
    )
  }
  const stage = row('stage_config', scenario.stageId ?? 10001)
  const path = 'stage_config.txt [' + stage.id + ']'
  set('recommendCombatPower', stage.recommendCombatPower, path + '.recommendCombatPower')
  const threshold = stage.powerImpactThreshold
  ensure(threshold == null || Array.isArray(threshold), 'Invalid INTL powerImpactThreshold')
  set('powerImpactThreshold', threshold?.[0] ?? 0, path + '.powerImpactThreshold[0] · 空值按 0')
  ensure(Array.isArray(stage.waveId), 'Invalid INTL wave list · ' + path)
  const waves: number[] = stage.waveId.map(Number)
  const waveId = scenario.waveId ?? waves?.at(-1)
  ensure(waveId && waves?.includes(waveId), 'Unknown INTL wave for ' + path)
  const wave = row('stage_wave_config', waveId)
  ensure(Array.isArray(wave.batchTrigger), 'Missing batch triggers · ' + waveId)
  const triggers = wave.batchTrigger.map((r) => Number(r?.groupID))
  const groupId = scenario.groupId ?? triggers[0]
  ensure(groupId && triggers.includes(groupId), 'Unknown batch group · ' + waveId)
  const group = row('batch_group_config', groupId)
  ensure(Array.isArray(group.batchIDs), 'Missing batch IDs · ' + groupId)
  const batches = group.batchIDs.map(Number)
  const batchId = scenario.batchId ?? batches[0]
  ensure(batchId && batches.includes(batchId), 'Unknown batch · ' + groupId)
  const batch = row('batch_factory', batchId)
  const part = typeof batch.unitName === 'string' && partIds.get(batch.unitName)
  ensure(part, 'Unverified battle unit · ' + batch.unitName)
  const [propertyId, line] = part
  const level = Number(wave.unitsLevel)
  ensure(Number.isSafeInteger(level) && level > 0, 'Invalid unit level · ' + waveId)
  const configured = read('entity_property_levels').find(
    (r) => Number(r.id) === propertyId && Number(r.levelValue) === level
  )
  // Match the one audited omission only. Unexpected holes still fail loudly.
  const fallback =
    !configured &&
    Number(stage.id) === 10099 &&
    waveId === 99050 &&
    propertyId === 211202 &&
    level === 9914
  const target = configured ?? (fallback ? { atk: 1, hpMAX: 999, def: 0 } : undefined)
  const enemy =
    'entity_property_levels.txt [id=' +
    propertyId +
    ',levelValue=' +
    level +
    ']' +
    (fallback
      ? ' 缺失 → Assets/Scripts/BattleImpl/Configs/StageConfigLoader.cs:57,580–596 · 客户端缺省值'
      : '')
  ensure(target, '波次 ' + waveId + ' · ' + batch.unitName + ' 缺少 ' + enemy)
  set('enemyHp', target?.hpMAX, enemy + '.hpMAX')
  set('enemyAtk', target?.atk, enemy + '.atk')
  set('enemyDef', target?.def, enemy + '.def')
  set(
    'enemyElementType',
    batch.atkElementType === 0 ? batch.elementType : batch.atkElementType,
    'batch_factory.txt [' +
      batchId +
      '].atkElementType · 0 使用 elementType (BattleUnitCommon.cs:279)'
  )
  const selector =
    '关卡 ' + stage.id + ' · 波次 ' + waveId + ' · ' + batch.unitName + ' / ' + propertyId
  const chain =
    configPath +
    path +
    ' → stage_wave_config.txt [' +
    waveId +
    '] → batch_group_config.txt [' +
    groupId +
    '] → batch_factory.txt [' +
    batchId +
    '] → Assets/BundleAssets/BattleUnits/' +
    batch.unitName +
    '.prefab:' +
    line +
    ' → ' +
    enemy
  return {
    values,
    fallback,
    sources,
    selector,
    chain,
    coordinates: {
      waveId,
      groupId: Number(groupId),
      batchId: Number(batchId),
      propertyId,
      level: Number(level)
    }
  }
}

const scripts = 'Assets/Scripts/'
const damagePath = scripts + 'BattleModule/Runtime/Data/DamageCalculator.cs:'
const assumptions = '试算假设 · 需用对应配装和实战记录校准'

function addCalculations(doc: NumericalDocument) {
  function formula(
    id: string,
    name: string,
    formula: string,
    ref: string,
    assumed = false,
    unit = ''
  ) {
    doc.formulas.push({
      id,
      name,
      formula,
      unit,
      source: /^\d/.test(ref) ? damagePath + ref : ref,
      evidence: assumed ? 'assumed' : 'configured'
    })
  }
  const combined = scripts + 'BattleModuleData/CombinedValues.cs:13,18'
  for (const stat of ['Atk', 'Hp'] as const) {
    const life = stat === 'Hp'
    const label = life ? '生命' : '攻击'
    const all = life ? 'hp' : 'atk'
    const make = (s: string) => s.replaceAll('@', stat)
    formula('gear' + stat, '强化后装备' + label, make('equip@+upgrade@'), assumptions, true)
    formula(
      'base' + stat,
      '通用加成基数 · ' + label,
      life
        ? make('fighter@+aviator@+ace@+gear@+') + all
        : 'f32(fighterAtk+aviatorAtk+aceAtk+gearAtk+atk)',
      combined
    )
    formula(
      'extra' + stat,
      '分项加成 · ' + label,
      make('f32(fighter@*fighter@P+aviator@*aviator@P+ace@*ace@P+gear@*equip@P)'),
      combined
    )
    const full = make(
      'f32(extra@+base@*(1+' +
        (life ? 'hpP' : '(atkP+suitAtkP)') +
        ')+drone@+camp@+mothership@*(1+mothership@P)+rank@+chip@)'
    )
    formula('combined' + stat, '合成' + label, life ? 'floor(' + full + ')' : full, combined)
  }
  formula('effectiveDmAtkAddn', '弹道实际攻击倍率', 'f32(dmAtkAddn*presetMultiplier)', '463–467')
  formula(
    'totalAtk',
    '主炮单发总攻',
    'f32((combinedAtk*effectiveDmAtkAddn+branchAtk)*(1+branchAtkP)*(1+wayAtkP))',
    '463–467'
  )
  formula(
    'transformCombinedAtk',
    '变形时合成攻击',
    'f32(extraAtk+baseAtk*(1+(atkP+suitAtkP+transformAtkP))+droneAtk+campAtk+mothershipAtk*(1+mothershipAtkP)+rankAtk+chipAtk)',
    combined
  )
  formula(
    'transformedAtk',
    '变形时总攻',
    'f32((transformCombinedAtk*effectiveDmAtkAddn+branchAtk)*(1+branchAtkP)*(1+wayAtkP))',
    assumptions,
    true
  )
  formula('duel', '构筑对练 · 1 启用', 'opponentHp>0', assumptions, true)
  formula('targetHp', '实战目标生命', 'if(duel,opponentHp,enemyHp)', assumptions, true)
  formula(
    'targetAtk',
    '实战目标攻击',
    'if(duel,opponentAtk,f32(enemyAtk*enemyDmAtkAddn))',
    assumptions,
    true
  )
  formula('targetDef', '实战目标防御', 'if(duel,0,enemyDef)', assumptions, true)
  formula('targetContact', '实战反击接触率', 'if(duel,1,retaliationContact)', assumptions, true)
  formula('targetInterval', '实战反击间隔', 'if(duel,1,floor(retaliationEvery))', assumptions, true)
  formula('powerGap', '战力差 · 推荐减当前', 'recommendCombatPower-totalCombatPower', '390–395')
  // Mathf.Sign(0) returns +1. Passed campaign stages waive only the under-power penalty.
  formula(
    'powerRatio',
    '战力系数 · 负值为我方占优',
    'if(duel || powerImpactThreshold<=0 || (stagePassed>0 && powerGap>=0),1,f32(if(powerGap>=0,1,-1)*powerImpactThreshold/(powerImpactThreshold+abs(powerGap))))',
    scripts + 'BattleModule/Runtime/Utils/PlayerUtil.cs:173–206 · ' + damagePath + '390–395'
  )
  formula(
    'powerDmgRatio',
    '战力倍率 · 我方',
    'f32(min(2,if(powerRatio>=0,powerRatio,1/abs(powerRatio))))',
    '352–387'
  )
  formula(
    'enemyPowerRatio',
    '战力倍率 · 敌方',
    'f32(max(0.5,if(powerRatio>=0,1/abs(powerRatio),-powerRatio)))',
    '352–387'
  )
  for (const incoming of [false, true]) {
    const src = (id: string) => (incoming ? 'enemy' + id[0]!.toUpperCase() + id.slice(1) : id)
    // A build comparison has no stage-specific modifiers. Only explicitly mapped opponent
    // fields can enter the mirror encounter. PVE keeps the actual target inputs intact.
    const input = (id: string, fromEnemy: boolean) => {
      if (!fromEnemy) return id
      if (id === 'def') return 'targetDef'
      const field = id[0]!.toUpperCase() + id.slice(1)
      const enemy = 'enemy' + field
      if (!Object.hasOwn(inputs, enemy)) return enemy
      const mirror = 'opponent' + field
      return 'if(duel,' + (Object.hasOwn(inputs, mirror) ? mirror : '0') + ',' + enemy + ')'
    }
    const field = (id: string, name: string, expression: string, ref: string, unit = '') =>
      formula(
        src(id),
        (incoming ? '敌弹 · ' : '主炮 · ') + name,
        expression.replace(/([@#])(\w+)/g, (_match, sign, key) =>
          input(key, sign === '@' ? incoming : !incoming)
        ),
        ref,
        false,
        unit
      )
    const adv = incoming ? input('advDown', true) : 'targetAdvDown'
    const res = incoming ? input('resistDown', true) : 'targetResistDown'
    const antiAdv = incoming ? 'targetAdvDown' : input('advDown', true)
    const antiRes = incoming ? 'targetResistDown' : input('resistDown', true)
    field(
      'dodgeProb',
      '目标闪避概率 · 强制命中前',
      'f32(min(0.5,max(0,#dodge+#forceDodge+#advantage-' +
        adv +
        '-(@accuracy+@resistance-' +
        antiRes +
        '))))',
      '749–765 · UnitAttrsData.cs:1316–1329'
    )
    field(
      'hitChance',
      '接触后命中率',
      'if(@forceHit>0,100,100*(1-@dodgeProb))',
      scripts + 'BattleModule/Runtime/Core/DamageHandler.cs:174–177',
      '%'
    )
    field(
      'rawCritRate',
      '暴击概率 · 强制判定前',
      'f32(min(0.8,max(0,(max(0,' +
        (incoming
          ? '@crit+(@advantage'
          : 'if(useTransCrit>0,critTransSrc,crit)+(@advantage+typeCrit') +
        '-' +
        antiAdv +
        '))-max(0,#critResist+#resistance-' +
        res +
        '))' +
        (incoming ? '' : '*if(useTransCrit>0,critTransRatio,1)') +
        ')))',
      '427–455'
    )
    field(
      'critRate',
      '有效暴击概率',
      'if(@forceCritType==1,1,if(@forceCritType==2,0,@rawCritRate))',
      '331–349'
    )
    field(
      'critMultiplier',
      '生效暴伤倍率',
      incoming
        ? 'f32(max(1,@critDmg-min(0.5,#critDmgRed)))'
        : 'f32(max(1,if(useTransCrit>0,(critDmgTransSrc+typeCritDmg-min(0.5,#critDmgRed)-2)*critDmgTransRatio+2,critDmg+typeCritDmg-min(0.5,#critDmgRed))))',
      '331–349,482–489'
    )
    field(
      'elementGap',
      '所选元素攻防差',
      'f32(if(@elementType==1,@physicAtk-#physicDef,if(@elementType==2,@energyAtk-#energyDef,0)))',
      '500–512'
    )
    field(
      'elementRatio',
      '元素倍率',
      'f32(if(@elementGap>=0,1+@elementGap*0.001,1000/(1000+abs(@elementGap))))',
      '416–425'
    )
    field(
      'baseDamage',
      '基础伤害 · 未暴击',
      'f32(max(1,(' + (incoming ? 'targetAtk' : 'totalAtk') + '-#def)*@elementRatio))',
      '326–329'
    )
    field('finalGap', '最终增减伤净差', 'f32(@finalDmgInc-#finalDmgRed)', '683–687')
    field(
      'finalRatio',
      '最终倍率',
      'f32(min(2,max(0.5,if(@finalGap>0,1+@finalGap,1-abs(@finalGap)/(abs(@finalGap)+1)))))',
      '683–687'
    )
  }
  formula(
    'randomRate',
    '随机增伤生效率',
    'if(forceRndDmg>0,1,if(rndDmgInc>0,f32(rndDmgIncProb),0))',
    '528–537'
  )
  for (const boosted of [false, true]) {
    const group = boosted ? 'boostedBonus' : 'additiveBonus'
    const label = boosted ? '随机增伤触发 · ' : ''
    formula(
      group,
      label + '增伤加法组',
      'f32(1+dmgInc+branchDmgInc+' +
        (boosted ? 'rndDmgInc+' : '') +
        'elementDmgInc+stackDmgInc/effectiveDmAtkAddn+inStatusDmgInc+if(guardSlot>0,guardUp,0)+conditionDmgInc)',
      '528–567'
    )
    formula(
      boosted ? 'boostedIncRatio' : 'dmgIncRatio',
      label + '总增伤倍率',
      'f32(' + group + '*(1+typeDmgInc)*(1+statusDmgInc))',
      '566–571'
    )
  }
  const reduction = (prefix: string) => {
    const red = (key: string) =>
      '(1-min(0.5,' + (prefix ? prefix + key : key[0]!.toLowerCase() + key.slice(1)) + '))'
    return (
      red('DmgRed') + '*(' + red('BranchRed1') + '*' + red('BranchRed2') + ')*' + red('ElementRed')
    )
  }
  formula(
    'dmgRedRatio',
    '目标减伤后保留倍率',
    'if(duel,1,f32(' + reduction('enemy') + '*if(guardSlot>0,1-min(0.5,enemyGuardDown),1)))',
    scripts + 'BattleModuleData/ValueSet.cs:1011–1025 · ' + damagePath + '587–598'
  )
  formula(
    'cardMultiplier',
    '技能牌倍率 · 按子弹标签',
    'f32(if(droneSlot || guardSlot || intellTag,min(360,1+floor(cardCount)^3/250+floor(cardCount)^2/4),if(damageByCards>0,min(60,1+floor(cardCount)^3/1250+floor(cardCount)^2/25),1)))',
    '397–414,617–626'
  )
  formula(
    'dynamicRatio',
    '动态倍率',
    'f32(lifeMultiplier*(1+max(0,fieldBonus))*cardMultiplier*powerDmgRatio*(1-consumed))',
    '608–639'
  )
  formula(
    'droneTypeRatio',
    '无人机系别倍率',
    'if(droneSlot>0,f32(1+max(0,min(1,max(0,droneTypeUp+advantage-if(duel,0,enemyAdvDown))-max(0,if(duel,0,enemyDroneTypeDown+enemyResistance)-targetResistDown)))),1)',
    '647–681'
  )
  formula(
    'outgoingRatio',
    '主炮合计倍率 · 未触发随机增伤',
    'f32(dmgIncRatio*dmgRedRatio*dynamicRatio*droneTypeRatio*finalRatio)',
    '566–696'
  )
  formula(
    'transformDamage',
    '变形基础伤害',
    'f32(max(1,(transformedAtk-targetDef)*elementRatio))',
    assumptions,
    true
  )
  formula(
    'opponentTransformDamage',
    '对手变形基础伤害',
    'f32(max(1,(opponentAtk+if(opponentBaseAtk>0,opponentBaseAtk,opponentAtk)*opponentTransformAtkP-def)*enemyElementRatio))',
    assumptions,
    true
  )
  // Preserve the actual multiply order. Pre-multiplying the ratios changes the
  // single-precision value by an ulp, sometimes across the integer boundary.
  for (const [id, label, base, ratio] of [
    ['damage', '普通', 'baseDamage', 'dmgIncRatio'],
    ['criticalDamage', '暴击', 'baseDamage*critMultiplier', 'dmgIncRatio'],
    ['boostedDamage', '随机增伤', 'baseDamage', 'boostedIncRatio'],
    ['boostedCriticalDamage', '随机增伤与暴击', 'baseDamage*critMultiplier', 'boostedIncRatio']
  ] as const)
    formula(
      id,
      '命中 · ' + label + '伤害',
      'floor(f32(' + base + '*' + ratio + '*dmgRedRatio*dynamicRatio*droneTypeRatio*finalRatio))',
      '326–349,566–696'
    )
  // DamageArgs is a struct and dtDmgRatio stays zero for non-drone bullets.
  // Preserve that guard in the isolated IndirectDamage snapshot.
  formula(
    'indirectDamage',
    '间伤单次 · 普通弹命中快照',
    'if(droneSlot>0,floor(f32(baseDamage*(additiveBonus*(1+indirectTypeDmgInc)*(1+indirectStatusDmgInc))*dmgRedRatio*dynamicRatio*droneTypeRatio*finalRatio*indirectRatio)),0)',
    '709–733'
  )
  formula(
    'averageHitDamage',
    '命中平均伤害 · 含暴击与随机增伤',
    'f32((damage+(criticalDamage-damage)*critRate)*(1-randomRate)+(boostedDamage+(boostedCriticalDamage-boostedDamage)*critRate)*randomRate)',
    assumptions,
    true
  )
  formula(
    'expectedDamage',
    '每次接触期望伤害 · 含闪避',
    'averageHitDamage*hitChance/100',
    assumptions,
    true
  )
  formula('incomingIncRatio', '敌弹增伤倍率', 'if(duel,1,f32(1+enemyDmgInc))', '566–571')
  formula('incomingRedRatio', '机体减伤后保留倍率', 'f32(' + reduction('') + ')', '587–598')
  formula(
    'incomingRatio',
    '敌弹倍率 · 普通弹',
    'f32(incomingIncRatio*incomingRedRatio*enemyPowerRatio*enemyFinalRatio)',
    '587–598,628–638,683–696'
  )
  formula(
    'receivedDamage',
    '敌弹命中 · 普通伤害',
    'floor(f32(enemyBaseDamage*incomingIncRatio*incomingRedRatio*enemyPowerRatio*enemyFinalRatio))',
    '326–349,696'
  )
  formula(
    'receivedCriticalDamage',
    '敌弹命中 · 暴击伤害',
    'floor(f32(enemyBaseDamage*enemyCritMultiplier*incomingIncRatio*incomingRedRatio*enemyPowerRatio*enemyFinalRatio))',
    '326–349,696'
  )
  formula(
    'enemyAverageHitDamage',
    '敌弹命中平均伤害 · 含暴击',
    'f32(receivedDamage+(receivedCriticalDamage-receivedDamage)*enemyCritRate)',
    assumptions,
    true
  )
  formula(
    'enemyContactChance',
    '反击综合命中率 · 含接触概率',
    'enemyHitChance*targetContact',
    assumptions,
    true,
    '%'
  )
  formula(
    'expectedReceived',
    '每次反击期望承伤 · 含接触概率',
    'enemyAverageHitDamage*enemyContactChance/100',
    assumptions,
    true
  )
}

function encounter(): NumberProcess {
  const process: NumberProcess = {
    id: 'flight',
    name: '主炮对单部位 · 限次击破',
    evidence: 'assumed',
    source: assumptions,
    maxIterations: 320,
    locals: [
      { id: 'hpA', name: '机体剩余生命', initial: 'combinedHp' },
      { id: 'hpB', name: '目标剩余生命', initial: 'targetHp' },
      { id: 'shieldA', name: '机体剩余护盾', initial: 'shieldPoint' },
      { id: 'shieldB', name: '目标剩余护盾', initial: 'if(duel,0,enemyShieldPoint)' },
      { id: 'elapsed', name: '射击时刻', unit: 's', initial: 0 },
      { id: 'transformed', name: '变形生效', initial: 0 },
      { id: 'opponentTransformed', name: '对手变形生效', initial: 0 },
      { id: 'hit', name: '主炮命中', initial: 0 },
      { id: 'critical', name: '本次暴击', initial: 0 },
      { id: 'boosted', name: '随机增伤生效', initial: 0 },
      { id: 'retaliate', name: '反击弹命中', initial: 0 },
      { id: 'strike', name: '主炮伤害', initial: 0 },
      { id: 'counter', name: '敌弹伤害', initial: 0 },
      { id: 'dealt', name: '累计有效输出', initial: 0 },
      { id: 'taken', name: '累计实际承伤', initial: 0 }
    ],
    steps: [
      {
        name: '主炮接触与闪避',
        set: {
          elapsed: '(iteration-1)/shotsPerSecond',
          hit: 'random()<hitChance/100',
          retaliate: 'iteration%targetInterval==0 && random()<enemyContactChance/100'
        }
      },
      {
        name: '判定变形窗口与暴击',
        set: {
          transformed:
            'transformCD>0 && elapsed>=transformCD && (elapsed-transformCD)%max(transformDuration,transformCD)<transformDuration',
          opponentTransformed:
            'duel && opponentTransformCD>0 && elapsed>=opponentTransformCD && (elapsed-opponentTransformCD)%max(opponentTransformDuration,opponentTransformCD)<opponentTransformDuration',
          critical: 'hit && random()<critRate',
          boosted: 'hit && randomRate>0 && random()<randomRate'
        }
      },
      {
        name: '主炮与敌弹分别结算',
        set: {
          strike:
            'hit*if(opponentTransformed && opponentTransformImmune,0,if(transformed,floor(f32(transformDamage*if(critical,critMultiplier,1)*if(boosted,boostedIncRatio,dmgIncRatio)*dmgRedRatio*dynamicRatio*droneTypeRatio*finalRatio)),if(boosted,if(critical,boostedCriticalDamage,boostedDamage),if(critical,criticalDamage,damage))))',
          counter:
            'retaliate*if(transformed && transformImmune,0,floor(f32(if(opponentTransformed,opponentTransformDamage,enemyBaseDamage)*if(random()<enemyCritRate,enemyCritMultiplier,1)*incomingIncRatio*incomingRedRatio*enemyPowerRatio*enemyFinalRatio)))'
        }
      },
      {
        name: '护盾吸收后同步扣血 · 溢出伤害不计入累计',
        set: {
          dealt: 'dealt+min(hpB,max(0,strike-shieldB))',
          taken: 'taken+min(hpA,max(0,counter-shieldA))',
          hpA: 'max(0,hpA-max(0,counter-shieldA))',
          hpB: 'max(0,hpB-max(0,strike-shieldB))',
          shieldA: 'max(0,shieldA-counter)',
          shieldB: 'max(0,shieldB-strike)'
        }
      }
    ],
    until: 'hpA<=0 || hpB<=0 || iteration>=320',
    success: 'hpA>0 && hpB<=0'
  }
  return process
}

/** Only data is consumed. No calls into Unity, Lua, config expressions or the source project's runtime. */
export function createFlightNumbers(
  read?: FlightTables,
  values: FlightInputs = {},
  sources: FlightSources = {},
  scenario: FlightScenario = {}
): NumericalDocument {
  ensure(read || !Object.keys(scenario).length, 'INTL tables required for stage selection')
  const config = read && flightScenarioInputs(read, scenario)
  const doc = blankNumerical('飞行射击 · ' + (config?.selector ?? '离线示例 · 未读取配置'))
  doc.id = 'flight_main_gun'
  doc.runs = 64
  doc.notes = [
    config?.chain ?? '未连接 INTL，以下输入均按示例处理。',
    '仅试算选定批次的单部位。未抽取整波、复现弹幕轨迹、阶段切换或整关奖励条件。属性按主炮发射口与机体分开合成。加成用小数表示，0.1 为 10%。',
    '每次仅计算一个发射口。转暴、强制命中与暴击、随机增伤、哨卫、无人机、力场闪避、护盾默认关闭。技能、兵种、层数和条件加成需填入命中时的有效值。间伤展示普通命中快照，未在单部位过程自动叠层。战力使用外部面板。',
    '假设从零冷却开始计时，可用即释放变形，变形加成计入通用攻击。稀有度 4 机体在变形中免疫非强制伤害，见 SkillExtensions.cs:275–278 和 PlayerAircraft.cs:1471–1475。未模拟动画帧延迟、续局或缩减冷却。双方同时扣血，同归于尽或超过 320 发视为未击破。期望伤害以非变形状态计算。',
    '对练时对手生命大于 0，采用对手常态主炮、元素、暴击及变形面板，同频接触。未绑定的敌方属性、关卡战力压制与反击节奏停用。对练只用于配装比较。',
    '代码依据为 Assets/Scripts/BattleModule/Runtime/Data/DamageCalculator.cs、Core/DamageHandler.cs 与 BattleModuleData/CombinedValues.cs、BattleConst.cs。f32 表示表达式内逐步单精度计算。伤害最终截断，平均命中伤害以单精度加权。随机序列未与 Unity 同步。'
  ].join('\n')
  for (const id of Object.keys(inputs) as Input[]) {
    const [name, initial = 0, max = 1e9, min = 0, unit = '']: Spec = inputs[id]
    const value = values[id] ?? config?.values[id] ?? initial
    const source = values[id] == null ? config?.sources[id] : sources[id]
    ensure(Number.isFinite(value) && value >= min && value <= max, 'Out of range · ' + id)
    doc.inputs.push({
      id,
      name,
      min,
      max,
      unit,
      value,
      source: source ?? assumptions,
      evidence: source ? 'configured' : 'assumed'
    })
  }
  addCalculations(doc)
  doc.processes.push(encounter())
  return doc
}
