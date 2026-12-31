import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { parseProject } from '../../src/shared/gameAssets/analysis/project'
import { prepareCampaign } from '../../src/shared/gameAssets/intl/battle'
import { createAccountFire, resolveAccount } from '../../src/shared/gameAssets/intl/account'
import { createDroneEffects, type DroneAction } from '../../src/shared/gameAssets/intl/droneEffects'
import type { IntlShot } from '../../src/shared/gameAssets/intl/weapons'

const [, , input, output] = process.argv
assert(
  input && output,
  'node scripts/check-intl-drones.mjs <project.analysis.json> <new report.json>'
)
const raw = readFileSync(input)
const project = parseProject(raw.toString('utf8'))
const d = project.intl
assert(d?.account, 'INTL account model required')
const data = d.account
const trial = prepareCampaign(project)
const rings = d.weapons.presets.flatMap((g) =>
  g.queues.filter((q) => q.ringRadius).map((q) => [g.name, q.ringRadius])
)
assert.equal(rings.length, 3, 'Rebuild with drone ring colliders')
const runScenario = (stage: number, start: number, singleWave = false) => {
  const options = {
    seed: 2026,
    loadout: 'suit1',
    singleWave,
    settings: { ...d.settings, stage, start, pilot: 'track' as const, revive: false }
  }
  const result = trial(options)
  assert.deepEqual(result, trial(options), 'Non-deterministic INTL drone replay')
  const { waves, status, hp, seconds, stats, burnDamage, parts } = result
  assert(result.pendingAccount.length === 0 && Number.isFinite(seconds) && hp >= 0)
  assert.equal(
    waves.reduce((s, w) => s + w.output, 0),
    Object.values(stats).reduce((s, e) => s + e.damage, 0)
  )
  const active = stats.droneActive
  assert(active && active.shots > 0 && active.damage >= burnDamage && burnDamage >= 0)
  return {
    stage,
    start,
    wave: waves[0]!.id,
    count: waves.length,
    status,
    hp,
    seconds,
    parts,
    active,
    burnDamage
  }
}
const explanations: Partial<Record<DroneAction['kind'], string>> = {
  reflection:
    '反伤标记仅匹配无人机技能 128。主线敌弹无此标签，未找到本地伤害路径读取 dTypeDmgRef 结算反伤。',
  unknownReflectionKey: 'dtypedmgrefinc 未注册为 DmgDecorAttrKey。未将描述值直接计入伤害。',
  missingDispelCommand:
    '命令 50 虽有枚举，BattleCommandArgsGenerator 中未找到对应处理。保留编号，不额外结算驱散。',
  wrongAddBuffCommand:
    '技能使用命令 1，buffIds 不属于属性。客户端此路径不派发命令 15，未计入 PvP 增伤。',
  unboundReflection:
    '91812 依赖 InDmgRefStatus==1，BattleBuff.BindVariable 未绑定该条件，主线未确认触发。保留 90712 常规燃烧。'
}
// This script targets the historical, explicit set. A missing / duplicated
// row must fail, even if another valid skill was added to the table.
const families = [
  901, 902, 903, 904, 905, 906, 907, 908, 909, 910, 911, 912, 913, 914, 915, 916, 917, 918, 921,
  922, 923, 924, 925, 926, 927, 928
]
const expected = families.flatMap((n) => Array.from({ length: 8 }, (_, j) => n * 10 + j + 1))
const near = (value: number | undefined, reference: number) =>
  assert(
    Math.abs((value ?? 0) - reference) < 0.00001,
    'expected ' + reference + ' but got ' + value
  )
const rows = expected.map((id) => {
  const skill = data.droneSkills.find((s) => s.id === id)
  assert(skill && !skill.pending && skill.dronePlan, 'Missing drone plan #' + id)
  const family = Math.floor(id / 10)
  const drone = data.drones.find((d) => Object.values(d.stars).some((star) => star.skill === id))
  assert(drone)
  const star = Number(Object.keys(drone.stars).find((k) => drone.stars[Number(k)]!.skill === id))
  const pilot = { id: drone.id, level: 1, star }
  d.account = { ...data, mode: 'manual', profile: { drones: [pilot] } }
  const account = resolveAccount(d.account)
  assert.equal(account.pending.length, 0)
  const weapon = account.weapons.find((w) => w.slot === 'droneActive')
  assert.equal(weapon?.skill.id, id)
  const plan = skill.dronePlan
  function probe(element: number) {
    const shots: IntlShot[] = []
    const fire = createAccountFire(account, d!.weapons, () => 0.5, element)
    for (let i = 1; i <= 180; i++)
      fire.advance(i / 30, 1000, (s) => {
        if (s.slot === 'droneActive') shots.push(s)
      })
    const s = shots[0]
    assert(s?.dronePlan && shots.length > 0 && s.element === element && s.scale === skill!.scale)
    return { s, shots: shots.length }
  }
  const { s, shots } = probe(1)
  const energy = probe(2).s
  const target = {}
  const mods = createDroneEffects(account.weapons, () => 0.2)
  const clean = mods.inputs(target, s, 1, 0) ?? {}
  const incoming = [1, 2].map((k) => mods.inputs(target, undefined, k, 0)?.elementRed ?? 0)
  // Control the impact, never feed primary hit damage back as a burn base.
  const fields = { additiveBonus: 1, critMultiplier: 2 }
  mods.hit(target, s, fields, 1, 0)
  const after = mods.inputs(target, s, 1, 1) ?? {}
  const timeline: number[] = []
  mods.tick(1, (_, d) => timeline.push(d))
  mods.hit(target, s, fields, 1, 1)
  mods.tick(2, (_, d) => timeline.push(d))
  const another = mods.inputs({}, s, 1, 2)
  assert(!another?.statusDmgInc && !another?.stackDmgInc && !another?.inStatusDmgInc)
  assert(timeline.every((n) => Number.isSafeInteger(n) && n > 0))
  if (plan.actions.some((a) => a.kind === 'burn')) assert.equal(timeline.length, 2)
  else assert.equal(timeline.length, 0)
  near(s.elementBonus, family === 921 ? 100 : 0)
  near(energy.elementBonus, family === 922 ? 100 : 0)
  const variations: Record<string, number> = {}
  switch (family) {
    case 901:
      near(clean.statusDmgInc, 0)
      near(after.statusDmgInc, 0.9)
      near(mods.inputs(target, s, 1, 5.9)?.statusDmgInc, 1.8)
      near(mods.inputs(target, s, 1, 6)?.statusDmgInc, 0)
      break
    case 902:
    case 910:
      near(clean.typeDmgInc, family === 902 ? 0.45 : 0.15)
      break
    case 903:
      near(clean.typeCrit, 0.25)
      near(clean.typeCritDmg, 0.5)
      break
    case 904:
    case 911:
    case 913:
    case 923:
      assert.deepEqual(aftersWithoutZeroes(after), {})
      assert.deepEqual(incoming, [0, 0])
      break
    case 905:
      near(account.bonus.hpP, 0.05)
      break
    case 906:
      near(account.bonus.physicDef, 100)
      near(account.bonus.energyDef, 100)
      break
    case 907:
      assert(timeline[1]! > 2 * timeline[0]!)
      break
    case 908:
    case 917:
      near(after.stackDmgInc, family === 908 ? 0.05 : 0.035)
      break
    case 909:
      near(weapon?.attr.firingIntRate, 0.1)
      near(weapon?.attr.emitterIntRate, 0.1)
      break
    case 912: {
      const source = data.droneSkills.find((s) => s.id === 9071)!
      mods.hit(target, { ...s, dronePlan: source.dronePlan }, fields, 1, 2)
      variations.afterBurn = mods.inputs(target, s, 1, 3)?.inStatusDmgInc ?? 0
      near(variations.afterBurn, 0.15)
      break
    }
    case 914:
    case 924:
      near(incoming[0], family === 914 ? 0.2 : 0.1)
      near(incoming[1], 0)
      break
    case 915:
    case 925:
      near(incoming[1], family === 915 ? 0.2 : 0.1)
      near(incoming[0], 0)
      break
    case 916:
    case 918:
    case 927: {
      const control = createDroneEffects(account.weapons, () => 0.21)
      control.hit(
        target,
        {
          ...s,
          dronePlan: { tag: 128, actions: plan.actions.filter((a) => a.kind !== 'burnBonus') }
        },
        fields,
        1,
        0
      )
      control.tick(1, (_, d) => {
        variations.control = d
      })
      assert(variations.control! > 0)
      if (family === 918) assert.equal(timeline[0], variations.control)
      else assert(timeline[0]! > variations.control!)
      break
    }
    case 921:
    case 922:
      break
    case 926:
      assert(s.atk > 1000 && s.atk === 1000 + skill.attr!.atk!)
      break
    case 928:
      near(clean.crit, 0)
      near(after.crit, 0.1)
      break
    default:
      assert.fail('Missing probe ' + id)
  }
  const exclusions = plan.actions.filter((a) => explanations[a.kind]).map((a) => a.kind)
  const executable =
    !!Object.keys(skill.attr ?? {}).length || plan.actions.some((a) => !explanations[a.kind])
  const first = runScenario(10001, 1)
  assert(first.active.hits > 0, 'No first-stage contact #' + id)
  const boss = plan.actions.some((a) => a.kind === 'burn')
    ? runScenario(10002, 50, true)
    : undefined
  return {
    id,
    drone: pilot,
    first,
    boss,
    tag: plan.tag,
    rootIds: skill.effects,
    actions: plan.actions,
    attr: skill.attr,
    outcome: !executable ? 'primaryOnly' : exclusions.length ? 'withExclusions' : 'applied',
    exclusions,
    sample: {
      shots,
      atk: s.atk,
      scale: s.scale,
      physicalBonus: s.elementBonus,
      energyBonus: energy.elementBonus,
      bonus: account.bonus,
      clean,
      after,
      incoming,
      timeline,
      variations
    }
  }
})
function aftersWithoutZeroes(v: Record<string, number>) {
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== 0))
}
assert.equal(rows.length, 208)
assert(
  rows.some((row) => row.boss?.burnDamage),
  'No burn on high-health boss probes'
)
const count = {
  skills: rows.length,
  probes: rows.length * 2,
  firstStages: rows.length,
  firstCleared: rows.filter((row) => row.first.status === 'clear').length,
  bossProbes: rows.filter((row) => row.boss).length,
  bossWithBurn: rows.filter((row) => row.boss?.burnDamage).length,
  replays: rows.length + rows.filter((row) => row.boss).length,
  applied: rows.filter((r) => r.outcome === 'applied').length,
  withExclusions: rows.filter((r) => r.outcome === 'withExclusions').length,
  primaryOnly: rows.filter((r) => r.outcome === 'primaryOnly').length,
  roots: new Set(rows.flatMap((r) => r.rootIds)).size,
  children: new Set(rows.flatMap((r) => r.actions.map((a) => a.child)).filter(Boolean)).size
}
const report = {
  region: 'INTL',
  sha256: createHash('sha256').update(raw).digest('hex'),
  clientSessionVerified: false,
  rings,
  campaign:
    '首关完整模拟与 10002 关第 50 波高血量片段分开起算。均为 suit1，跟随目标，种子 2026，不复活，独立无人机等级 1。所有样本同输入复测一次，核对波次伤害与武器统计。燃烧间伤计入主动技能伤害，片段不视作通关。',
  scope:
    'INTL 主线 PvE。按技能编号和可解锁星级创建合成账号，攻击 1000，物理/能量主机各 6 秒，30 Hz。第一发主动技受控命中同一模拟目标两次，时间为 0 秒和 1 秒。timeline 为第 1 和 2 秒的合并燃烧伤害。额外燃烧取掷点 20，927 对照取 21。未使用真实账号或服务端响应。',
  evidence: [
    'DroneDataProvider.GatherBattleCommandArgs',
    'PlayerCommandSender.SetElemDmgTag',
    'BattleCommandArgsGenerator.ToBattleCommandArgs',
    'BattleBuff.BindVariable',
    'ObjBuffManager.AddStack',
    'CollisionHandler',
    'BuffComposition.Update',
    'DamageCalculator.IndirectDamage'
  ],
  caveat:
    '燃烧按 EotBehavBuff.Update 中组合分支处理，组内计时由 BuffComposition 接手，未观察到组合分支倒计时移除。普通易伤按持续时间刷新。行为依据本地源码及配置推演，仍需原版整局逐技能复核。',
  count,
  explanations,
  rows
}
writeFileSync(output, JSON.stringify(report, null, 2), { flag: 'wx' })
console.log(count)
