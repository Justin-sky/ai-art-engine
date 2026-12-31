import type { EconomyPlan, QuantityKind } from '../../src/shared/gameAssets/economy/model'
import { blankEconomy } from '../../src/shared/gameAssets/economy/templates'
import type { Prize } from '../../src/shared/gameAssets/simulation/types'
import type { FlightTables } from './flightNumerical'

type Row = Record<string, unknown>

function check(condition: unknown, field: string): asserts condition {
  if (!condition) throw new Error('INTL / ' + field + ' 缺失或与战役首关结构不符')
}
function count(x: unknown, field: string, min = 1) {
  const n = Number(x)
  check(x != null && x !== '' && Number.isSafeInteger(n) && n >= min, field)
  return n
}

function isRow(value: unknown): value is Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function records(value: unknown, field: string): Row[] {
  check(Array.isArray(value) && value.every(isRow), field)
  return value
}

/** Import only the first campaign's economy. item_drop_def.itemId points to
 * item_def.id. Costs and stage_rewards, in contrast, already use item_def.type. */
export function createFlightEconomy(read: FlightTables): EconomyPlan {
  const index = (table: string) => {
    const rows = new Map(read(table).map((row) => [Number(row.id), row]))
    return (id: unknown) => {
      const row = rows.get(Number(id))
      check(row, table + '#' + id)
      return row
    }
  }
  const base = read('game_base_config')[0]
  check(base, 'game_base_config')
  const energyLimit = count(base.playerEnergyLimit, 'playerEnergyLimit')
  const stage = index('stage_config')(10001)
  const wave = index('stage_wave_reward')
  const group = index('item_drop_group')
  const drop = index('item_drop_def')
  const item = index('item_def')
  const interval = count(base.playerEnergyRecoverInterval, 'playerEnergyRecoverInterval')
  const consume = stage.runConsume
  check(isRow(consume), 'stage_config.runConsume')
  const entry = count(consume.itemCount, 'stage_config.runConsume')
  check(
    consume.itemType === 2 && entry <= energyLimit && 86400 % interval === 0,
    'runConsume.itemType / playerEnergyRecoverInterval'
  )
  const waves = stage.waveId
  check(
    Array.isArray(waves) && waves.length === 30 && new Set(waves).size === 30 && waves[29] === 1030,
    'stage_config.waveId'
  )

  const plan = blankEconomy('zh')
  plan.id = 'flightEconomy'
  plan.title = 'INTL · 战役 10001 体力、掉落与装备成长试算'
  plan.settings = {
    ticks: 36,
    ticksPerDay: 86400 / interval,
    daysPerPeriod: 7,
    players: 1,
    seed: 2026,
    runs: 12,
    track: 'stars'
  }
  plan.notes = [
    '依据 Res/Config/INTL/*.txt 明文配置。假设每步 ' +
      interval +
      ' 秒，回复一点体力，有足够体力就挑战，失败仍扣体力。',
    '用末波 1030 的单部位 210101 击破代理整关通关，未逐波模拟战斗。胜利才结算全部波次，首次通关合并领取各档奖励。未计失败保底、离线、广告和其他额外掉落。',
    '每波按表内数量区间均匀抽取星币并全额拾取。材料组每波独立判定一次，再按权重抽一种。仅计星币、经验和装备模块，排除战斗道具与整件装备。',
    '累计经验达到 user_level_config 第 1 行门槛时一次性领取该行模块奖励，未外推后续等级、体力与其他奖励。',
    '以品阶 1 的主武器和装甲为基线，按装备初值区分普通与套装成长。每步挑战前各自至多升级一次，仅模拟首段。按当前等级扣费，本步获得的材料从下一步可用。回复量和升级开关为试算参数。'
  ].join('\n')
  for (const [id, name] of Object.entries({
    supply: '体力恢复',
    campaign: '首关挑战',
    waves: '逐波结算',
    claims: '首次奖励',
    growth: '装备升级'
  })) {
    plan.modules.push({ id, name, parent: 'root', ports: [] })
  }
  const resources = new Map<number, string>()
  function resource(type: number, id: string, name: string, kind: QuantityKind, initial?: number) {
    const configured = initial != null
    resources.set(type, id)
    plan.resources.push({
      id,
      name,
      kind,
      unit: kind === 'energy' || id === 'xp' ? '点' : '个',
      scope: 'player',
      externalId: String(type),
      initial: initial ?? 0,
      evidence: configured ? 'configured' : 'assumed',
      source: (configured ? 'game_base_config · ' : '假设初始为零 · ') + 'item_def.type=' + type,
      ...(kind === 'energy'
        ? {
            capacity: energyLimit,
            overflow: 'clip' as const
          }
        : {})
    })
  }
  resource(2, 'energy', '体力', 'energy', count(base.playerEnergyInit, 'playerEnergyInit', 0))
  resource(1, 'stars', '星币', 'currency', count(base.playerStarInit, 'playerStarInit', 0))
  resource(
    14,
    'diamonds',
    '钻石',
    'currency',
    count(base.playerDiamondInit, 'playerDiamondInit', 0)
  )
  resource(25, 'keys', '宝箱钥匙', 'item')
  resource(6, 'xp', '累计经验', 'item')
  resource(8, 'weaponParts', '主武器模块', 'material')
  resource(9, 'assistParts', '副炮模块', 'material')
  resource(10, 'missileParts', '导弹模块', 'material')
  resource(11, 'armorParts', '装甲模块', 'material')
  resource(15, 'relicParts', '圣杯模块', 'material')
  plan.states = [
    { id: 'clears', name: '通关次数（代理）', scope: 'player', kind: 'counter', initial: 0 },
    { id: 'lastHp', name: '上次剩余生命', scope: 'player', kind: 'record', initial: 0 },
    { id: 'bossHp', name: '上次目标剩余生命', scope: 'player', kind: 'record', initial: 0 }
  ]
  plan.params = [
    {
      key: 'recovery',
      name: '每步体力回复',
      value: 1,
      min: 0,
      max: entry,
      step: 1,
      evidence: 'assumed'
    },
    {
      key: 'upgrade',
      name: '自动升级（开关）',
      value: 1,
      min: 0,
      max: 1,
      step: 1,
      evidence: 'assumed'
    }
  ]
  plan.scenarios = [
    { id: 'fixedGear', name: '关闭自动升级', params: { upgrade: 0 } },
    { id: 'fastRecovery', name: '双倍体力回复', params: { recovery: 2 } }
  ]
  plan.eventNames = { flightClear: '击破目标，按整关结算' }
  plan.rules = [
    {
      id: 'refill',
      module: 'supply',
      name: '自然恢复',
      at: 1,
      every: 1,
      postings: [{ resource: 'energy', amount: 'floor(recovery)' }],
      evidence: 'assumed',
      source: 'game_base_config.playerEnergyRecoverInterval'
    }
  ]
  const drops: NonNullable<EconomyPlan['simulation']>['drops'] = []
  plan.simulation = {
    schema: 'simulation@1',
    inputs: { upgradeAtk: 'weaponGain', upgradeHp: 'armorGain', stagePassed: 'min(1,clears)' },
    outputs: { weaponBase: 'equipAtk', armorBase: 'equipHp' },
    processes: [
      { rule: 'flightAttempt', process: 'flight', record: { lastHp: 'hpA', bossHp: 'hpB' } }
    ],
    drops,
    track: [
      'energy',
      'stars',
      'xp',
      'clears',
      'weaponLevel',
      'armorLevel',
      'weaponGain',
      'armorGain',
      'lastHp',
      'bossHp'
    ]
  }
  // One successful clear emits one settlement per configured wave. Keep the
  // probability of no module distinct from the relative weights of actual drops.
  for (const id of waves) {
    const w = wave(id)
    const stars: string[] = []
    let xp = 0
    const prizes: Prize[] = []
    check(Array.isArray(w.waveDropIds) && Array.isArray(w.waveRewardIds), 'stage_wave_reward#' + id)
    const ids: number[] = [...w.waveDropIds, ...w.waveRewardIds]
    for (const gid of ids) {
      const g = group(gid)
      check(Array.isArray(g.DropID) && g.DropID.length, 'item_drop_group.DropID#' + gid)
      const defs: Row[] = g.DropID.map(drop)
      const type = Number(item(defs[0]!.itemId).type)
      if (type === 1 || type === 6) {
        check(g.dropProb === 1 && defs.length === 1, 'item_drop_group#' + gid)
        const def = defs[0]!
        const lo = count(def.countMin, 'countMin')
        const hi = count(def.countMax, 'countMax', lo)
        if (type === 1) {
          const value = count(item(def.itemId).value, 'item_def.value')
          stars.push(value + '*randint(' + lo + ',' + hi + ')')
        } else {
          check(lo === hi, '经验数量')
          xp += lo
        }
      } else if (resources.get(type)?.endsWith('Parts')) {
        const p = Number(g.dropProb)
        check(!prizes.length && p > 0 && p <= 1, 'item_drop_group.dropProb#' + gid)
        let total = 0
        for (const def of defs) {
          const key = resources.get(Number(item(def.itemId).type))
          check(
            key && key.endsWith('Parts') && def.countMin === def.countMax,
            'item_drop_def#' + def.id
          )
          const weight = count(def.dropWeight, 'dropWeight')
          total += weight
          prizes.push({
            id: 'module' + def.id,
            weight: p * weight,
            grants: { [key]: count(def.countMin, '模块数量') }
          })
        }
        if (p < 1) prizes.push({ id: 'noModule', weight: (1 - p) * total, grants: {} })
      }
    }
    check(stars.length && xp && prizes.length, 'stage_wave_reward#' + id)
    const rule = 'wave' + id
    plan.rules.push({
      id: rule,
      module: 'waves',
      name: '波次 ' + id + ' · 星币、经验与模块',
      at: 0,
      on: 'flightClear',
      postings: [
        { resource: 'stars', amount: stars.join('+') },
        { resource: 'xp', amount: xp }
      ],
      source:
        'stage_wave_reward#' +
        id +
        ' → item_drop_group#' +
        ids.join(',') +
        ' → item_drop_def → item_def',
      evidence: 'assumed'
    })
    drops.push({ rule, prizes })
  }

  function grants(rows: Row[]) {
    return rows.map((r) => {
      const key = resources.get(Number(r.itemType))
      check(key, '未知奖励 itemType=' + r.itemType)
      return { resource: key, amount: count(r.itemCount, 'itemCount') }
    })
  }
  const rewards = read('stage_rewards').filter((r) => Number(r.stageId) === 10001)
  check(rewards.length === 3, 'stage_rewards#10001')
  for (const row of rewards) {
    check(waves.includes(row.waveId), 'stage_rewards.waveId')
    plan.rules.push({
      id: 'claim' + row.waveId,
      name: '首通 · 波次 ' + row.waveId + ' 奖励',
      module: 'claims',
      at: 0,
      on: 'flightClear',
      oneOff: 'player',
      postings: grants(records(row.rewards, 'stage_rewards.rewards')),
      evidence: 'assumed',
      source: 'stage_rewards#' + row.id + '.rewards'
    })
  }
  const level = read('user_level_config').find((r) => r.level === 1)
  check(level, 'user_level_config#1')
  plan.rules.push({
    id: 'levelReward',
    name: '首次经验达标 · 模块奖励',
    module: 'claims',
    at: 0,
    on: 'flightClear',
    oneOff: 'player',
    when: 'xp>=' + count(level.requiredExp, 'requiredExp'),
    postings: grants(
      records(level.rewards, 'user_level_config.rewards').filter(
        (r) => r.itemType === 8 || r.itemType === 9
      )
    ),
    evidence: 'assumed',
    source: 'user_level_config#1.requiredExp / rewards'
  })

  const grades = read('equip_stage')
  const costs = read('equip_attr_levels')
  for (const [slot, name, groupId, type, attribute] of [
    ['weapon', '主武器', 101, 8, 'levelAtk'],
    ['armor', '装甲', 105, 11, 'levelHp']
  ] as const) {
    const grade = grades.find((r) => r.group === groupId && r.grade === 1)
    const plain = grades.find((r) => r.group === groupId - 100 && r.grade === 1)
    check(grade && plain, 'equip_stage.group=' + groupId)
    check(
      Array.isArray(grade.levelStage) && Array.isArray(plain.levelStage),
      'equip_stage.levelStage'
    )
    const cap = count(grade.levelStage[0], 'levelStage', 2)
    check(
      cap <= Number(grade.maxLevel) && cap <= 30 && cap === plain.levelStage[0],
      'equip_stage.maxLevel'
    )
    const field = slot === 'weapon' ? 'initialAtk' : 'initialHp'
    const base = slot + 'Base'
    const suitValue = count(grade[field], field)
    const plainValue = count(plain[field], field)
    const gains = grade[attribute]
    const plainGains = plain[attribute]
    check(Array.isArray(gains) && Array.isArray(plainGains), 'equip_stage.' + attribute)
    const gain =
      'if(' +
      base +
      '==' +
      suitValue +
      ',' +
      count(gains[0], attribute) +
      ',' +
      count(plainGains[0], attribute) +
      ')'
    const level = slot + 'Level'
    const parts = resources.get(type)!
    const rows = costs
      .filter((r) => r.group === groupId && Number(r.levelValue) < cap)
      .sort((a, b) => Number(a.levelValue) - Number(b.levelValue))
    const plainRows = costs
      .filter((r) => r.group === groupId - 100 && Number(r.levelValue) < cap)
      .sort((a, b) => Number(a.levelValue) - Number(b.levelValue))
    check(
      rows.length === cap - 1 &&
        rows.length === plainRows.length &&
        rows.every(
          (r, i) =>
            r.levelValue === i + 1 &&
            r.requiredPlayerLevel === 1 &&
            records(r.updConsumeItems, 'updConsumeItems').length === 2 &&
            plainRows[i]!.levelValue === i + 1 &&
            plainRows[i]!.requiredPlayerLevel === 1 &&
            JSON.stringify(r.updConsumeItems) === JSON.stringify(plainRows[i]!.updConsumeItems)
        ),
      'equip_attr_levels.group=' + groupId
    )
    function price(itemType: number) {
      const values = rows.map((r) =>
        count(
          records(r.updConsumeItems, 'updConsumeItems').find((v) => v.itemType === itemType)
            ?.itemCount,
          'updConsumeItems#' + itemType
        )
      )
      return 'lookup(' + level + ',' + values.join(',') + ')'
    }
    const starsCost = price(1)
    const partsCost = price(type)
    plan.states.push(
      { id: level, name: name + '等级', kind: 'counter', scope: 'player', initial: 1 },
      {
        id: slot + 'Gain',
        name: slot === 'weapon' ? '升级增加攻击' : '升级增加生命',
        kind: 'attribute',
        scope: 'player',
        initial: 0
      }
    )
    plan.rules.push({
      id: slot + 'Upgrade',
      module: 'growth',
      name: name + '升级至 ' + cap + ' 级',
      at: 0,
      every: 1,
      when:
        'upgrade>=1 && (' +
        base +
        '==' +
        plainValue +
        ' || ' +
        base +
        '==' +
        suitValue +
        ') && ' +
        level +
        '<' +
        cap +
        ' && stars>=' +
        starsCost +
        ' && ' +
        parts +
        '>=' +
        partsCost,
      postings: [
        { resource: 'stars', amount: '-' + starsCost },
        { resource: parts, amount: '-' + partsCost }
      ],
      effects: [
        { state: level, op: 'add', value: 1 },
        { state: slot + 'Gain', op: 'add', value: gain }
      ],
      evidence: 'assumed',
      source:
        'equip_attr_levels.group=' +
        (groupId - 100) +
        '/' +
        groupId +
        ' · updConsumeItems → equip_stage.grade=1.' +
        attribute +
        '[0]'
    })
  }
  // Periodic rules execute in declaration order. Spend last tick's loot before
  // the next encounter, then deliver wave payouts and the XP claim in that order.
  plan.rules.push({
    id: 'flightAttempt',
    module: 'campaign',
    name: '挑战 10001 末波部位',
    at: 0,
    every: 1,
    when: 'energy>=' + entry,
    postings: [{ resource: 'energy', amount: -entry }],
    effects: [{ state: 'clears', op: 'add', value: 1 }],
    emit: 'flightClear',
    evidence: 'assumed',
    source: 'stage_config#10001.runConsume · flight'
  })
  return plan
}
