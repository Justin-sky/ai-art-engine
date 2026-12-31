import type { NumericTable } from '../../src/shared/gameAssets/simulation/types'
import { NumericalKernel } from '../../src/shared/gameAssets/simulation/numeric'
import {
  createFlightNumbers,
  flightScenarioInputs,
  type FlightInputs,
  type FlightTables
} from './flightNumerical'

function table(
  id: string,
  name: string,
  labels: Record<string, string>,
  source: string,
  estimate = false
): NumericTable {
  return {
    id,
    name,
    source,
    evidence: estimate ? 'assumed' : 'configured',
    columns: Object.entries(labels).map(([id, name]) => ({ id, name })),
    rows: []
  }
}

/** Snapshot at import time. Only settings common to all stages can be overridden.
 * Absent entity rows, null thresholds and unkillable targets do not become numeric zeroes. */
export function flightCampaign(read: FlightTables, loadout: FlightInputs = {}): NumericTable[] {
  const cache = new Map<string, ReturnType<FlightTables>>()
  const cached: FlightTables = (name) => {
    if (!cache.has(name)) cache.set(name, read(name))
    return cache.get(name)!
  }
  const stages = cached('stage_config')
    .filter((s) => Number.isInteger(Number(s.id)) && Number(s.id) >= 10001 && Number(s.id) <= 10999)
    .sort((a, b) => Number(a.id) - Number(b.id))
  const foes = table(
    'flightCampaign',
    '战役尾波 · 单部位配置',
    {
      stageId: '关卡',
      waveId: '末波',
      groupId: '首组',
      batchId: '首批',
      level: '单位等级',
      propertyId: '部位编号',
      recommendCombatPower: '推荐战力',
      powerImpactThreshold: '关卡战力阈值首项',
      enemyHp: '部位生命',
      enemyAtk: '攻击',
      enemyDef: '防御',
      enemyElementType: '攻击元素'
    },
    'Res/Config/INTL/stage_config.txt → stage_wave_config → batch_group_config → batch_factory → BattleUnits/*.prefab.m_PropertyId → entity_property_levels。每关选首个触发组的首批代表部位。'
  )
  const thresholds = table(
    'flightThresholds',
    '战役压制 · 有效战力阈值',
    {
      stageId: '关卡',
      threshold: '压制阈值首项'
    },
    'Res/Config/INTL/stage_config.txt · powerImpactThreshold[0]。仅收录正数。空值和非正数按 PlayerUtil.CalcPowerRatio 关闭压制。'
  )
  const estimates = table(
    'flightBench',
    '战役尾波 · 常态主炮估算快照',
    {
      stageId: '关卡',
      totalCombatPower: '面板战力',
      totalAtk: '单发总攻',
      powerDmgRatio: '战力倍率',
      damage: '未暴击伤害',
      criticalDamage: '暴击伤害',
      expectedDamage: '每次接触期望',
      contacts: '预计击破发数',
      receivedDamage: '普通敌弹伤害',
      enemyContactChance: '反击命中率(%)'
    },
    '生成时的主炮与机体面板，以首通条件逐关计算。常态主炮预计发数为部位生命除以每次接触期望伤害后向上取整，未计变形、其他发射口或生存限制。编辑参数后请重新生成快照。',
    true
  )
  // Reuse one kernel across all levels. Per-stage values replace the defaults from the
  // standalone document. This also avoids treating one incomplete stage as a missing campaign.
  const kernel = new NumericalKernel(createFlightNumbers())
  const missing: string[] = []
  const noEstimate: string[] = []
  for (const stage of stages) {
    const stageId = Number(stage.id)
    const threshold: unknown = Array.isArray(stage.powerImpactThreshold)
      ? stage.powerImpactThreshold[0]
      : undefined
    if (typeof threshold === 'number' && Number.isFinite(threshold) && threshold > 0)
      thresholds.rows.push({ stageId, threshold })
    let matched: ReturnType<typeof flightScenarioInputs>
    try {
      matched = flightScenarioInputs(cached, { stageId })
    } catch (error) {
      missing.push(stageId + ' · ' + (error instanceof Error ? error.message : String(error)))
      continue
    }
    if (matched.fallback)
      foes.source += ' ' + stageId + ' · StageConfigLoader.undefinedEntityLevel (999 / 1 / 0)'
    const { values, coordinates } = matched
    const {
      recommendCombatPower,
      enemyHp,
      enemyAtk,
      enemyDef,
      enemyElementType,
      powerImpactThreshold
    } = values
    foes.rows.push({
      stageId,
      ...coordinates,
      recommendCombatPower: recommendCombatPower!,
      powerImpactThreshold: powerImpactThreshold!,
      enemyHp: enemyHp!,
      enemyAtk: enemyAtk!,
      enemyDef: enemyDef!,
      enemyElementType: enemyElementType!
    })
    const v = kernel.evaluate({
      ...values,
      ...loadout,
      recommendCombatPower: recommendCombatPower!,
      powerImpactThreshold: powerImpactThreshold!,
      enemyHp: enemyHp!,
      enemyAtk: enemyAtk!,
      enemyDef: enemyDef!,
      enemyElementType: enemyElementType!,
      opponentHp: 0,
      stagePassed: 0
    })
    if (v.expectedDamage! <= 0) {
      noEstimate.push(String(stageId))
      continue
    }
    estimates.rows.push({
      stageId,
      totalCombatPower: v.totalCombatPower!,
      totalAtk: v.totalAtk!,
      powerDmgRatio: v.powerDmgRatio!,
      damage: v.damage!,
      criticalDamage: v.criticalDamage!,
      expectedDamage: v.expectedDamage!,
      contacts: Math.ceil(v.targetHp! / v.expectedDamage!),
      receivedDamage: v.receivedDamage!,
      enemyContactChance: v.enemyContactChance!
    })
  }
  if (missing.length) {
    const gaps = ' 未匹配的关卡为 ' + missing.join('、') + '。'
    foes.source += gaps
    estimates.source += gaps
  }
  if (noEstimate.length) estimates.source += ' 期望伤害为零，未估算 ' + noEstimate.join('、') + '。'
  return [foes, thresholds, estimates]
}
