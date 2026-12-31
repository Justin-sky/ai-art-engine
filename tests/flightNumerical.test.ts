import { describe, expect, it } from 'vitest'
import {
  createFlightNumbers,
  flightScenarioInputs,
  type FlightTables
} from '../scripts/lib/flightNumerical'
import { flightCampaign } from '../scripts/lib/flightCampaign'
import { NumericalKernel } from '../src/shared/gameAssets/simulation/numeric'
import { evaluateMxExpression, validateMxFormula } from '../src/shared/gameAssets/machinationsV2'

// Minimal, synthetic INTL-shaped data. No dependency on the source Unity project.
const tables: Record<string, ReturnType<FlightTables>> = {
  fighter_def: [
    {
      id: '101',
      atkType: 2,
      attrs: { 'atk#fighter': 200, 'hpMAX#fighter': 400, 'crit#total': 0.1, 'critDamage#total': 2 }
    }
  ],
  equip_comp_def: [
    { id: '2001', group: 101, atkType: 1 },
    { id: '2301', group: 105 }
  ],
  equip_stage: [
    { group: 101, grade: 1, attrs: { 'atk#tgt10_emit0': 50 } },
    { group: 105, grade: 1, attrs: { 'hpMAX#tgt10_emit7': 100 } }
  ],
  stage_config: [
    { id: '10001', waveId: [1, 2], recommendCombatPower: 3000, powerImpactThreshold: null },
    { id: '10003', waveId: [3], recommendCombatPower: 4000, powerImpactThreshold: [1000] },
    { id: '10099', waveId: [4], recommendCombatPower: 4200, powerImpactThreshold: [1200] },
    { id: '11100', waveId: [4] }
  ],
  stage_wave_config: [1, 2, 3, 4].map((id) => ({
    id,
    unitsLevel: id,
    batchTrigger: [{ groupID: id * 10 }]
  })),
  batch_group_config: [1, 2, 3, 4].map((id) => ({ id: id * 10, batchIDs: [id * 100] })),
  batch_factory: [1, 2, 3, 4].map((id) => ({
    id: id * 100,
    unitName: id === 1 ? 'base_small' : 'tankBOSS',
    atkElementType: 0,
    elementType: 2
  })),
  entity_property_levels: [
    { id: 1201, levelValue: 1, hpMAX: 10, atk: 2, def: 1 },
    { id: 210101, levelValue: 2, hpMAX: 1100, atk: 50, def: 0 },
    { id: 210101, levelValue: 3, hpMAX: 2200, atk: 60, def: 0 },
    { id: 1201, levelValue: 4, hpMAX: 3300, atk: 70, def: 0 }
  ]
}
const read: FlightTables = (table) => tables[table] ?? []

describe('INTL main gun model', () => {
  const kernel = new NumericalKernel(createFlightNumbers())
  it('matches the two worked damage log examples in DamageCalculator.cs:235–299', () => {
    const v = kernel.evaluate({
      fighterAtk: 2025,
      aceAtk: 2281,
      equipAtk: 69,
      atk: 275,
      atkP: 2.54,
      mothershipAtk: 10,
      rankAtk: 5,
      chipAtk: 5,
      dmAtkAddn: 1.5,
      physicAtk: 50,
      crit: 0.5,
      critDmg: 2.4,
      enemyAtk: 300,
      enemyElementType: 0,
      energyDef: 50,
      critResist: 0.05
    })
    expect(v).toMatchObject({
      combinedAtk: 16481,
      totalAtk: 24721.5,
      elementRatio: Math.fround(1.05),
      critRate: 0.5,
      criticalDamage: 62298,
      enemyCritRate: 0,
      enemyElementRatio: 1,
      receivedDamage: 300
    })
  })
  it('separates player base values, equipment bonuses and post-bonus sources', () => {
    const v = kernel.evaluate({
      fighterAtk: 100,
      fighterAtkP: 0.2,
      equipAtk: 50,
      equipAtkP: 0.1,
      upgradeAtk: 10,
      atkP: 0.5,
      mothershipAtk: 100,
      mothershipAtkP: 1,
      rankAtk: 1
    })
    expect(v).toMatchObject({ baseAtk: 160, extraAtk: 26, combinedAtk: 467 })
  })
  it('caps crit, dodge and reduction independently and keeps final truncation after the base minimum', () => {
    const v = kernel.evaluate({
      crit: 2,
      enemyCritResist: 0.3,
      enemyDodge: 1,
      critDmg: 1.2,
      enemyCritDmgRed: 1,
      enemyDef: 2000,
      enemyDmgRed: 0.8,
      enemyPhysicDef: 1000,
      enemyFinalDmgRed: 8
    })
    expect(v).toMatchObject({
      hitChance: 50,
      critRate: Math.fround(0.8),
      critMultiplier: 1,
      dmgRedRatio: 0.5,
      elementRatio: 0.5,
      baseDamage: 1,
      finalRatio: 0.5,
      damage: 0
    })
    const boost = kernel.evaluate({
      damageByCards: 1,
      cardCount: 100,
      finalDmgInc: 9,
      enemyBranchRed1: 1,
      enemyBranchRed2: 1,
      enemyElementRed: 1
    })
    expect(boost).toMatchObject({ cardMultiplier: 60, finalRatio: 2, dmgRedRatio: 0.125 })
  })
  it('waives a first-clear penalty without discarding an over-power advantage', () => {
    const gap = { powerImpactThreshold: 1000, recommendCombatPower: 4000 }
    expect(kernel.evaluate(gap)).toMatchObject({
      powerRatio: 0.5,
      powerDmgRatio: 0.5,
      enemyPowerRatio: 2
    })
    expect(kernel.evaluate({ ...gap, stagePassed: 1 })).toMatchObject({
      powerRatio: 1,
      powerDmgRatio: 1,
      enemyPowerRatio: 1
    })
    expect(kernel.evaluate({ ...gap, totalCombatPower: 4000 })).toMatchObject({ powerRatio: 1 })
    expect(kernel.evaluate({ ...gap, totalCombatPower: 7000, stagePassed: 1 })).toMatchObject({
      powerRatio: -0.25,
      powerDmgRatio: 2,
      enemyPowerRatio: 0.5
    })
  })
  it('tracks active windows and clips overkill to remaining hit points', () => {
    const result = kernel.run(
      'flight',
      kernel.evaluate({
        transformAtkP: 1,
        transformDuration: 1,
        transformCD: 2,
        shotsPerSecond: 1,
        enemyHp: 1400
      }),
      () => 0.5,
      100
    )
    expect(result.trace.map((r) => r.values.strike).filter((x) => x != null)).toEqual([
      350, 350, 700
    ])
    expect(result.success).toBe(true)
    expect(result.values).toMatchObject({ hpB: 0, dealt: 1400, taken: 0 })
  })
  it('waits for cooldown and protects both combatants before consuming shields', () => {
    const state = kernel.evaluate({
      transformCD: 2,
      transformDuration: 1,
      transformImmune: 1,
      shotsPerSecond: 1,
      opponentTransformCD: 2,
      opponentTransformDuration: 1,
      opponentTransformImmune: 1,
      shieldPoint: 400,
      opponentHp: 1200,
      opponentAtk: 150
    })
    const result = kernel.run('flight', state, () => 0.5, 100)
    const history = (id: string) =>
      result.trace.map((frame) => frame.values[id]).filter((v) => v != null)
    expect(history('strike')).toEqual([350, 350, 0, 350, 0, 350])
    expect(history('counter')).toEqual([150, 150, 0, 150, 0, 150])
    expect(history('shieldA')).toEqual([250, 100, 100, 0, 0, 0])
    expect(result.values).toMatchObject({ hpA: 1200, hpB: 0, taken: 200, dealt: 1200 })
  })
  it('uses equal contact timing and no stage strength or defense effects for opponent comparisons', () => {
    const v = kernel.evaluate({
      enemyDef: 999,
      enemyDodge: 1,
      enemyDmgRed: 0.8,
      powerImpactThreshold: 1000,
      recommendCombatPower: 4000,
      opponentHp: 1400,
      opponentAtk: 350,
      opponentCrit: 0.1,
      opponentCritDmg: 2
    })
    expect(v).toMatchObject({
      powerRatio: 1,
      targetInterval: 1,
      enemyContactChance: 100,
      expectedDamage: 385,
      expectedReceived: 385
    })
    expect(kernel.run('flight', v, () => 0.5).values).toMatchObject({
      hpA: 0,
      hpB: 0,
      taken: 1400,
      dealt: 1400
    })
  })
  it('joins by wave level AND verified part, preserving provenance through overrides', () => {
    const doc = createFlightNumbers(
      read,
      { totalCombatPower: 3100, enemyDef: 5 },
      { totalCombatPower: 'fixture.csv#1' },
      { waveId: 1 }
    )
    expect(new NumericalKernel(doc).evaluate()).toMatchObject({
      enemyHp: 10,
      totalAtk: 250,
      combinedHp: 500,
      enemyElementType: 2,
      elementType: 1
    })
    expect(doc.inputs.find((x) => x.id === 'totalCombatPower')).toMatchObject({
      source: 'fixture.csv#1',
      evidence: 'configured'
    })
    expect(doc.inputs.find((x) => x.id === 'enemyDef')?.evidence).toBe('assumed')
    expect(doc.notes).toContain('base_small.prefab:173')
    expect(() => createFlightNumbers(read, {}, {}, { waveId: 4 })).toThrow(/Unknown INTL wave/)
    expect(() => createFlightNumbers(read, {}, {}, { stageId: 10099 })).toThrow(
      /210101,levelValue=4/
    )
  })
  it('omits incomplete rows and null thresholds while computing estimates from a loadout', () => {
    const doc = createFlightNumbers(read)
    doc.tables = flightCampaign(read, { equipAtkP: 1 })
    expect(() => new NumericalKernel(doc)).not.toThrow()
    const [foes, thresholds, estimates] = doc.tables
    expect(foes!.source).toContain('10099')
    expect(foes!.rows.map((r) => r.stageId)).toEqual([10001, 10003])
    expect(thresholds!.rows).toEqual([
      { stageId: 10003, threshold: 1000 },
      { stageId: 10099, threshold: 1200 }
    ])
    expect(estimates!.rows[0]).toMatchObject({
      totalAtk: 300,
      expectedDamage: 330,
      contacts: 4
    })
    expect(estimates!.rows[1]).toMatchObject({
      powerDmgRatio: 0.5,
      expectedDamage: 165,
      contacts: 14
    })
    expect(flightCampaign(read, { consumed: 1 })[2]!.rows).toEqual([])
  })
  it('scopes float32 to the wrapped subtree, including intermediate operations', () => {
    const ctx = { vars: { a: 16777216 }, rng: () => 0.5 }
    expect(validateMxFormula('f32(a+1-a)').valid).toBe(true)
    expect(evaluateMxExpression('f32(a+1-a)', ctx)).toBe(0)
    expect(evaluateMxExpression('f32(a+1-a)+(a+1-a)', ctx)).toBe(1)
    expect(evaluateMxExpression('a+1-a', ctx)).toBe(1)
    expect(evaluateMxExpression('f32(0.1)', ctx)).toBe(Math.fround(0.1))
    expect(kernel.evaluate({ fighterAtk: 10, equipAtk: 0, dmAtkAddn: 0.7 })).toMatchObject({
      damage: 7
    })
  })
  it('separates suit-wide scaling from the firing preset and compensates indirect stacks once', () => {
    const v = kernel.evaluate({
      suitAtkP: 0.15,
      presetMultiplier: 0.75,
      transformAtkP: 0.5,
      stackDmgInc: 0.375
    })
    expect(v).toMatchObject({
      combinedAtk: 402.5,
      totalAtk: 301.875,
      transformedAtk: 433.125,
      additiveBonus: 1.5,
      damage: 452
    })
    expect(kernel.evaluate({ suitAtkP: 0.15, presetMultiplier: 0.75 })).toMatchObject({
      damage: 301
    })
  })
  it('applies transferred crit after resistance and respects forced hit, crit and random damage', () => {
    const shot = {
      useTransCrit: 1,
      critTransSrc: 0.75,
      critTransRatio: 0.5,
      enemyCritResist: 0.25,
      critDmgTransSrc: 4,
      critDmgTransRatio: 0.5,
      enemyForceDodge: 1,
      rndDmgInc: 0.5,
      rndDmgIncProb: 0.5
    }
    expect(kernel.evaluate(shot)).toMatchObject({
      rawCritRate: 0.25,
      critRate: 0.25,
      critMultiplier: 3,
      hitChance: 50,
      damage: 350,
      criticalDamage: 1050,
      boostedDamage: 525,
      boostedCriticalDamage: 1575,
      expectedDamage: 328.125
    })
    const forced = kernel.evaluate({
      ...shot,
      forceHit: 1,
      forceCritType: 1,
      forceRndDmg: 1,
      enemyHp: 1575
    })
    expect(forced).toMatchObject({
      critRate: 1,
      hitChance: 100,
      randomRate: 1,
      expectedDamage: 1575
    })
    expect(kernel.run('flight', forced, () => 0.99).iterations).toBe(1)
    expect(kernel.evaluate({ ...shot, forceCritType: 2 })).toMatchObject({ critRate: 0 })
  })
  it('distinguishes guard, drone and intelligence cards from normal shots and snapshots indirect damage', () => {
    const state = {
      cardCount: 100,
      droneTypeUp: 2,
      guardUp: 1,
      enemyGuardDown: 0.25,
      indirectRatio: 0.5
    }
    expect(kernel.evaluate(state)).toMatchObject({
      cardMultiplier: 1,
      damage: 350,
      indirectDamage: 0
    })
    expect(kernel.evaluate({ ...state, droneSlot: 1 })).toMatchObject({
      cardMultiplier: 360,
      droneTypeRatio: 2,
      damage: 252000,
      indirectDamage: 126000
    })
    expect(kernel.evaluate({ ...state, guardSlot: 1 })).toMatchObject({
      cardMultiplier: 360,
      damage: 189000,
      indirectDamage: 0
    })
    expect(kernel.evaluate({ ...state, intellTag: 1 })).toMatchObject({
      cardMultiplier: 360,
      damage: 126000
    })
    expect(kernel.evaluate({ ...state, damageByCards: 1 })).toMatchObject({
      cardMultiplier: 60,
      damage: 21000
    })
  })
  it('clips partial shield overflow, keeps strict HP deltas and applies independent incoming reductions', () => {
    const v = kernel.evaluate({
      crit: 0,
      enemyHp: 400,
      shieldPoint: 80,
      enemyShieldPoint: 100,
      retaliationContact: 1,
      retaliationEvery: 1,
      enemyAtk: 200,
      branchRed1: 0.5,
      elementRed: 0.5,
      enemyForceHit: 1,
      enemyForceCritType: 1,
      forceDodge: 1
    })
    expect(v).toMatchObject({
      enemyHitChance: 100,
      enemyCritRate: 1,
      receivedDamage: 50,
      receivedCriticalDamage: 100
    })
    const run = kernel.run('flight', v, () => 0.7)
    expect(run.iterations).toBe(2)
    expect(run.values).toMatchObject({
      shieldA: 0,
      shieldB: 0,
      hpA: 1280,
      hpB: 0,
      taken: 120,
      dealt: 400
    })
  })
  it('reproduces the client fallback only for the exact audited FaceBoss omission and prefers real rows', () => {
    const extra: Record<string, ReturnType<FlightTables>> = {
      stage_config: [{ id: 10099, waveId: [99050], recommendCombatPower: 4000 }],
      stage_wave_config: [{ id: 99050, unitsLevel: 9914, batchTrigger: [{ groupID: 40 }] }],
      batch_factory: [{ id: 400, unitName: 'FaceBoss', atkElementType: 1 }],
      entity_property_levels: []
    }
    const fixture: FlightTables = (name) => extra[name] ?? read(name)
    const scenario = { stageId: 10099 }
    const missing = flightScenarioInputs(fixture, scenario)
    expect(missing).toMatchObject({
      fallback: true,
      values: { enemyHp: 999, enemyAtk: 1, enemyDef: 0 }
    })
    expect(missing.sources.enemyHp).toContain('StageConfigLoader.cs')
    extra.entity_property_levels!.push({
      id: 211202,
      levelValue: 9914,
      hpMAX: 700,
      atk: 17,
      def: 1
    })
    expect(flightScenarioInputs(fixture, scenario)).toMatchObject({
      fallback: false,
      values: { enemyHp: 700, enemyAtk: 17, enemyDef: 1 }
    })
    extra.stage_wave_config![0]!.unitsLevel = 9915
    expect(() => flightScenarioInputs(fixture, scenario)).toThrow(/211202,levelValue=9915/)
  })
})
