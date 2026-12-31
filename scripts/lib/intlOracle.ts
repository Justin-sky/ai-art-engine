import { spawnSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { createMxRng } from '../../src/shared/gameAssets/machinationsV2'
import { NumericalKernel, type Values } from '../../src/shared/gameAssets/simulation/numeric'
import { createFlightNumbers, flightScenarioInputs, type FlightTables } from './flightNumerical'

const repo = process.argv[2]!
const dll = process.argv[3]!
const count = Number(process.argv[4])
const tables = new Map<string, ReturnType<FlightTables>>()
const read: FlightTables = (name) => {
  if (!tables.has(name)) {
    const path = join(repo, 'Res', 'Config', 'INTL', name + '.txt')
    if (realpathSync(path) !== path) throw Error('Unexpected source link: ' + name)
    tables.set(name, JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')).array)
  }
  return tables.get(name)!
}
const kernel = new NumericalKernel(createFlightNumbers(read))
const stages = read('stage_config')
  .map((s) => Number(s.id))
  .filter((id) => id >= 10001 && id <= 10999)
  .sort((a, b) => a - b)
const panels = stages.map((stageId) => flightScenarioInputs(read, { stageId }))
const seed = 20261230
const random = createMxRng(seed)
const n = (limit: number) => Math.floor(random() * limit)
const nominal = () => n(101) / 100
const keys = kernel.document.inputs
  .map((x) => x.id)
  .concat('rollCrit', 'rollBoost', 'droneFamily', 'member')
const mismatched: Record<string, number> = {}
const examples: { index: number; field: string; actual: number; expected: number }[] = []
let fields: string[] = []
let mismatches = 0
function vector(i: number) {
  const panel = panels[i % panels.length]!
  // Preserve one full pass of unchanged INTL panels before varying parameters.
  const changes: Values = {}
  if (i >= panels.length) {
    const member = n(4)
    Object.assign(changes, {
      fighterAtk: n(100000),
      fighterHp: n(500000),
      equipAtk: n(20000),
      equipHp: n(20000),
      suitAtkP: nominal(),
      transformAtkP: nominal(),
      presetMultiplier: (n(200) + 1) / 100,
      upgradeAtk: n(1000),
      upgradeHp: n(1000),
      atk: n(800),
      hp: n(1500),
      atkP: n(601) / 100,
      hpP: n(401) / 100,
      fighterAtkP: nominal(),
      fighterHpP: nominal(),
      equipAtkP: nominal(),
      equipHpP: nominal(),
      aviatorAtk: n(2000),
      aviatorHp: n(6000),
      aviatorAtkP: nominal(),
      aviatorHpP: nominal(),
      aceAtk: n(2000),
      aceHp: n(6000),
      aceAtkP: nominal(),
      aceHpP: nominal(),
      mothershipAtk: n(750),
      mothershipHp: n(4000),
      mothershipAtkP: nominal(),
      mothershipHpP: nominal(),
      droneAtk: n(400),
      droneHp: n(2000),
      campAtk: n(500),
      campHp: n(2000),
      rankAtk: n(500),
      rankHp: n(1000),
      chipAtk: n(200),
      chipHp: n(1000),
      enemyAtk: n(50000),
      enemyDef: n(15000),
      def: n(10000),
      physicAtk: n(3000),
      physicDef: n(3000),
      enemyPhysicDef: n(3000),
      enemyPhysicAtk: n(3000),
      enemyEnergyAtk: n(3000),
      enemyEnergyDef: n(3000),
      energyAtk: n(3000),
      energyDef: n(3000),
      elementType: n(4),
      enemyElementType: n(4),
      branchAtk: n(200),
      branchAtkP: nominal(),
      wayAtkP: nominal(),
      dmAtkAddn: (n(200) + 1) / 100,
      enemyDmAtkAddn: (n(200) + 1) / 100,
      enemyDodge: nominal(),
      dodge: nominal(),
      forceDodge: nominal(),
      enemyForceDodge: nominal(),
      accuracy: nominal(),
      enemyAccuracy: nominal(),
      advantage: nominal(),
      enemyAdvantage: nominal(),
      resistance: nominal(),
      enemyResistance: nominal(),
      enemyAdvDown: nominal(),
      enemyResistDown: nominal(),
      targetAdvDown: nominal(),
      targetResistDown: nominal(),
      crit: nominal(),
      critResist: nominal(),
      critDmg: 1 + nominal() * 4,
      critDmgRed: nominal(),
      enemyCrit: nominal(),
      enemyCritDmg: 1 + nominal() * 4,
      enemyCritResist: nominal(),
      enemyCritDmgRed: nominal(),
      typeCrit: nominal(),
      typeCritDmg: nominal(),
      useTransCrit: n(2),
      critTransSrc: nominal(),
      critTransRatio: nominal(),
      critDmgTransSrc: nominal() * 5,
      critDmgTransRatio: nominal(),
      dmgInc: nominal(),
      dmgRed: nominal(),
      enemyDmgInc: nominal(),
      enemyDmgRed: nominal(),
      finalDmgInc: nominal() * 2,
      finalDmgRed: nominal() * 2,
      enemyFinalDmgInc: nominal() * 2,
      enemyFinalDmgRed: nominal() * 2,
      droneSlot: Number(member === 1),
      guardSlot: Number(member === 2),
      intellTag: Number(member === 3),
      droneTypeUp: nominal(),
      enemyDroneTypeDown: nominal(),
      guardUp: nominal(),
      enemyGuardDown: nominal(),
      stackDmgInc: nominal(),
      inStatusDmgInc: nominal(),
      conditionDmgInc: nominal(),
      statusDmgInc: nominal(),
      elementDmgInc: nominal(),
      typeDmgInc: nominal(),
      branchDmgInc: nominal(),
      enemyBranchRed1: nominal(),
      enemyBranchRed2: nominal(),
      enemyElementRed: nominal(),
      branchRed1: nominal(),
      branchRed2: nominal(),
      elementRed: nominal(),
      rndDmgInc: nominal(),
      rndDmgIncProb: nominal(),
      forceRndDmg: n(2),
      forceCritType: n(3),
      enemyForceCritType: n(3),
      indirectRatio: nominal(),
      indirectTypeDmgInc: nominal(),
      indirectStatusDmgInc: nominal(),
      cardCount: n(55),
      damageByCards: n(2),
      lifeMultiplier: nominal() * 2,
      consumed: nominal(),
      fieldBonus: nominal(),
      stagePassed: n(2),
      totalCombatPower: n(30000000),
      recommendCombatPower: n(30000000),
      powerImpactThreshold: n(1000000) + 10000
    })
  }
  const v = kernel.evaluate({ ...panel.values, ...changes })
  v.rollCrit = Math.fround(random())
  v.rollBoost = Math.fround(random())
  v.droneFamily = n(3)
  v.member = v.droneSlot ? 1 : v.guardSlot ? 2 : v.intellTag ? 3 : 0
  const crit = v.rollCrit < v.critRate!
  v.sample = (
    v.rollBoost < v.randomRate!
      ? crit
        ? v.boostedCriticalDamage
        : v.boostedDamage
      : crit
        ? v.criticalDamage
        : v.damage
  )!
  v.enemySample = (v.rollCrit < v.enemyCritRate! ? v.receivedCriticalDamage : v.receivedDamage)!
  return v
}
for (let start = 0; start < count; start += 1024) {
  const vectors = Array.from({ length: Math.min(1024, count - start) }, (_, i) => vector(i + start))
  const data =
    [keys.join('\t'), ...vectors.map((v) => keys.map((k) => v[k]).join('\t'))].join('\n') + '\n'
  const r = spawnSync('dotnet', [dll], {
    input: data,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
    timeout: 60000,
    windowsHide: true
  })
  if (r.error) throw r.error
  if (r.status !== 0) throw Error(r.stderr)
  const lines = r.stdout.trim().split(/\r?\n/)
  const header = lines.shift()!.split('\t')
  if (
    lines.length !== vectors.length ||
    !header.length ||
    new Set(header).size !== header.length ||
    (fields.length && fields.join() !== header.join())
  )
    throw Error('Invalid oracle response')
  fields = header
  for (const [i, line] of lines.entries()) {
    const values = line.split('\t').map((word) => {
      if (!/^[\dA-F]{16}$/.test(word)) throw Error('Invalid C# output word')
      return Buffer.from(word, 'hex').readDoubleBE()
    })
    if (values.length !== fields.length) throw Error('Incomplete oracle row')
    for (const [j, field] of fields.entries()) {
      const actual = vectors[i]![field]!,
        expected = values[j]!
      if (!Number.isFinite(actual) || !Number.isFinite(expected) || actual !== expected) {
        mismatches++
        mismatched[field] = (mismatched[field] ?? 0) + 1
        if (examples.length < 10) examples.push({ index: start + i, field, actual, expected })
      }
    }
  }
}
console.log(
  JSON.stringify({
    seed,
    count,
    unchanged: Math.min(count, panels.length),
    clientFallback: panels.slice(0, count).filter((p) => p.fallback).length,
    fields,
    comparisons: count * fields.length,
    mismatches,
    mismatched,
    examples
  })
)
