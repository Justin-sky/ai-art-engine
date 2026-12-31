import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { compileIntlAccount } from '../scripts/lib/intlAccount'
import {
  accountDamageBonus,
  applyIntlAccount,
  createAccountFire,
  resolveAccount,
  validateIntlAccount,
  type AccountProfile
} from '../src/shared/gameAssets/intl/account'
import { blankNumerical } from '../src/shared/gameAssets/simulation/numeric'
import type { IntlShot, IntlWeapons } from '../src/shared/gameAssets/intl/weapons'

// Small synthetic INTL exports. Tests require neither Unity nor a private checkout.
function catalog() {
  const root = mkdtempSync(join(tmpdir(), 'intl-account-'))
  const tables: Record<string, object[]> = {
    drone_conf: [
      { name: 'atk_ratios', value: '[0,1,1,1]' },
      { name: 'fight_hp_ratio', value: 1 },
      { name: 'atk_weight', value: '[0,0.33,0.33,0.33]' }
    ],
    game_base_param: [{ codeId: 'common_pve_rate', config: 1.875 }],
    drone_base: [1, 2, 3].map((id) => ({
      id,
      level_group: 1,
      type: 1,
      base_emit_preset: 'base',
      active_skill_emit_preset: 'active',
      atk_skill_id: 1,
      droneStarUp: [{ star: 1, cell_num: 2, atk_ratio: 0.1, hp_ratio: 0.1, active_skill_id: 2 }]
    })),
    droneLevelUp: [{ group: 1, level_Value: 1, hp: 31, atk: 17 }],
    drone_skill: [
      { id: 1, type: 0, skillCD: 1, ovrdAtkAddition: 1 },
      {
        id: 2,
        type: 1,
        skillCD: 3,
        ovrdAtkAddition: 2,
        behavs: [{ cmdParamKey3: 'buffIds', cmdParamVal3: 55 }]
      },
      ...[1, 2].map((n) => ({
        id: 2 + n,
        type: 2,
        rarity: n,
        category: 1,
        behavs: [{ cmdType: 1, cmdParamVal1: 1001000, cmdParamKey3: 'crit', cmdParamVal3: n / 10 }]
      }))
    ],
    drone_combine: [
      { combine_id: 1, drone_id: '1,2', level: 1, drone_star_id: 1, attrs: { 'atkP#drone': 0.01 } }
    ],
    guard_main: [1, 2].map((id) => ({
      id,
      levelGroup: 1,
      starGroup: 1,
      passiveNum: 1,
      activeSkillEmitPreset: 'guard',
      bulletIndex: 1,
      pveRate: 1.875
    })),
    guard_level: [
      { levelGroup: 1, level: 1, attr: { 'atk#tgt70': 100 } },
      { levelGroup: 1, level: 20, attr: { 'atk#tgt70': 200 } }
    ],
    guard_star: [{ starGroup: 1, level: 0, attr: { 'hpMAX#tgt70': 200 } }],
    guard_passive_skill: [{ id: 3, quality: 4, levelGroup: 1 }],
    guard_passive_skill_level: [
      { quality: 4, levelGroup: 1, level: 1, attr: { 'crit#total': 0.05 } }
    ],
    guard_unlock_skill: [1, 2].flatMap((guardId) => [
      { guardId, id: 100, needGuardLv: 1 },
      { guardId, id: 101, needGuardLv: 20 }
    ]),
    guard_fetters: [{ id: 1, guardId: [1, 2], attrs: { 'crit#total': 0.2 } }],
    intelligence_main: [1, 2, 3, 4, 5].map((id) => ({ id, levelGroup: id })),
    intelligence_level: [1, 2, 3, 4, 5].flatMap((id) =>
      [0, 1].map((level) => ({
        level,
        levelGroup: id,
        skillId: id + 200,
        attr: { 'dodgeProb#total': 0.01 * level }
      }))
    ),
    intelligence_fetters: [{ id: 1, intelligenceId: [1, 2], levelGroup: 1 }],
    intelligence_fetters_level: [
      { fettersGroup: 1, level: 1, intelligenceLevel: 1, attrs: { 'guardUp#fleet': 0.2 } }
    ],
    skill: [100, 101].map((id) => ({
      id,
      skillCD: 2,
      firstSkillCD: 2,
      skillDamRate: id - 99,
      buffs: [1]
    })),
    battle_buff: [
      {
        id: 11,
        type: 'EotBehav',
        activeProb: 1,
        eotInterval: 2,
        trigConds: 'FighterFirstCrit>0 ',
        buffs: [12, 99996]
      },
      { id: 12, activeProb: 1, maxStack: 3, attrs: { 'critDamage#total': 0.2 } },
      { id: 99996, activeProb: 1, behavs: [{ cmdType: 50 }] },
      {
        id: 13,
        type: 'EotBehav',
        activeProb: 1,
        eotInterval: 2,
        trigConds: 'FighterFirstDodge>0',
        behavs: [{ cmdType: 44, cmdParamKey1: 'dpsRatio', cmdParamVal1: 2.9 }]
      },
      { id: 14, activeProb: 1, trigType: 20, trigConds: 'FirstHpPct<0.3', buffs: [15] },
      { id: 15, activeProb: 1, duration: 1, attrs: { 'dmgInc#fleet': 0.125 } },
      {
        id: 16,
        activeProb: 1,
        trigType: 19,
        trigConds: 'DroneType1Num>=3&&DroneType1CastActiveSkill%3==0',
        buffs: [17]
      },
      {
        id: 17,
        activeProb: 1,
        activeProbExp: 'clamp(Method_elecUp_elecDown*0.8,0,0.8)',
        behavs: [{ cmdType: 44, cmdParamKey1: 'dpsRatio', cmdParamVal1: 2.9 }]
      },
      { id: 18, activeProb: 1, trigType: 2, attrs: { 'elecUp#fleet': 1 } },
      { id: 19, activeProb: 1, type: 'EotBehav', eotInterval: 2, trigType: 2, buffs: [20] },
      {
        id: 20,
        activeProb: 1,
        activeProbExp: 'clamp(Method_burnUp_burnDown*0.8,0,0.8)',
        behavs: [{ cmdType: 47, cmdParamKey1: 'mbr', cmdParamVal1: 20 }]
      },
      {
        id: 8,
        trigType: 20,
        activeProb: 1,
        trigConds: 'FirstHpPct<0.3',
        behavs: [{ cmdType: 46 }]
      },
      { id: 9, trigType: 2, activeProb: 1, buffs: [10] },
      { id: 10, activeProb: 0.3, behavs: [{ cmdType: 45 }] },
      { id: 7, trigType: 2, activeProb: 1, trigConds: 'Unknown', attrs: { 'dmgInc#fleet': 9 } },
      { id: 1, trigType: 18, activeProb: 1, buffs: [2] },
      { id: 2, activeProb: 1, attrs: { 'crit#total': 0.1 }, maxStack: 2 },
      { id: 3, trigType: 2, activeProb: 1, attrs: { 'dmgInc#fleet': 0.2 } },
      {
        id: 4,
        trigType: 2,
        activeProb: 1,
        attrs: { 'dodgeProb#total': 0.3 },
        trigDelay: 1,
        duration: 2
      },
      {
        id: 5,
        trigType: 2,
        activeProb: 1,
        trigConds: 'EnemyHpPct>0.6',
        attrs: { 'dmgInc#fleet': 1 }
      },
      {
        id: 6,
        type: 'EotBehav',
        trigType: 2,
        activeProb: 1,
        eotInterval: 2,
        behavs: [{ cmdType: 44, cmdParamKey1: 'dpsRatio', cmdParamVal1: 3 }]
      }
    ],
    military_rank_lvup: [{ lv: 1, attrs: { 'atk#tgt60': 12 } }],
    talent_skill_config: [{ id: 1, levels: [{ levelValue: 1, attrs: { 'hpMAX#total': 10 } }] }]
  }
  tables.skill!.push(
    { id: 201, buffs: [3] },
    { id: 202, buffs: [4, 5, 7] },
    { id: 203, buffs: [6, 8, 9] },
    { id: 204, buffs: [11, 13, 14] },
    { id: 205, buffs: [16, 18, 19] }
  )
  try {
    const dir = join(root, 'Res', 'Config', 'INTL')
    mkdirSync(dir, { recursive: true })
    for (const [k, array] of Object.entries(tables))
      writeFileSync(join(dir, k + '.txt'), JSON.stringify({ array }))
    return compileIntlAccount(
      root,
      (k) => JSON.parse(readFileSync(join(dir, k + '.txt'), 'utf8')).array
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
const data = catalog()
function manual(profile: AccountProfile) {
  return { ...data, mode: 'manual' as const, profile }
}
const weapons: IntlWeapons = {
  schema: 'intl-weapons@1',
  fighters: [],
  gear: [],
  cards: [],
  notes: [],
  sources: [],
  presets: ['base', 'active', 'guard'].map((name) => ({
    name,
    scale: 9,
    inherit: false,
    realtime: false,
    start: name === 'guard' ? 0 : 0.5,
    loop: true,
    queues: [
      {
        count: -1,
        ways: 1,
        delay: 1,
        after: 10000,
        speed: 10,
        acceleration: 0,
        angle: 0,
        spread: 0,
        offset: 0,
        spacing: 0,
        homingTurn: 0,
        homing: false,
        chance: 1,
        life: 1,
        persistent: false
      }
    ]
  }))
}
const pet = { id: 1, level: 1, star: 1 }
const guard = { id: 1, level: 1, star: 0 }
describe('INTL account / local client', () => {
  it('has no implied ownership, upgrades or server-side rewards', () => {
    expect(data.sources).toHaveLength(21)
    expect(data.sources.every((s) => s.file.startsWith('Res/Config/INTL/'))).toBe(true)
    expect(resolveAccount(data, ['guard1', 'guard2'])).toMatchObject({
      bonus: {},
      pending: [],
      active: [],
      weapons: []
    })
    expect(resolveAccount(undefined).weights).toEqual([0, 0, 0, 0])
    expect(() => validateIntlAccount(JSON.parse(JSON.stringify(data)))).not.toThrow()
  })
  it('truncates each drone separately, resolves duplicate passive categories by rarity, and reports unmodeled buff IDs', () => {
    const result = resolveAccount(
      manual({
        drones: [
          { ...pet, passive: [3, 4] },
          { ...pet, id: 2 }
        ],
        droneBonds: [{ id: 1, level: 1 }]
      })
    )
    expect(result.bonus).toEqual({ droneAtk: 36, droneHp: 68 })
    expect(result.weapons[0]!.attr.crit).toBeCloseTo(0.2)
    expect(result.pending).toEqual(['drone_skill #2 · 55'])
  })
  it('separates guard history from deployment, maps chip stats and requires explicit bond activation', () => {
    const profile = {
      guard: { ...guard, level: 20, passive: [{ id: 3, level: 1 }] },
      guardBonds: [1]
    }
    const r = resolveAccount(manual(profile))
    expect(r.bonus).toMatchObject({ chipHp: 200, chipAtk: 200 })
    expect(r.bonus.crit).toBeCloseTo(0.05)
    expect(r.weapons[0]!.skill.id).toBe(101)
    expect(r.active).toHaveLength(0)
    expect(resolveAccount(manual(profile), ['guard2']).bonus.crit).toBeCloseTo(0.25)
    expect(resolveAccount(manual({ guardHistory: [1, 2], guardBonds: [1] })).weapons).toHaveLength(
      0
    )
  })
  it('requires all intelligence levels for bonds, only equips chosen skills and skips unknown conditions', () => {
    const p = {
      intelligence: [
        { id: 1, level: 1, deployed: false },
        { id: 2, level: 0, deployed: true }
      ],
      intelligenceBonds: [{ id: 1, level: 1 }]
    }
    const r = resolveAccount(manual(p))
    expect(r.bonus.dodge).toBeCloseTo(0.01)
    expect(r.bonus.dmgInc).toBeUndefined()
    expect(r.active).toHaveLength(0)
    expect(r.pending).toContain('battle_buff #7')
    expect(accountDamageBonus(r, 0.6)).toBe(0)
    expect(accountDamageBonus(r, 0.61)).toBe(1)
    p.intelligence[1]!.level = 1
    p.intelligence[0]!.deployed = true
    const ready = resolveAccount(manual(p))
    expect(ready.bonus.guardUp).toBeCloseTo(0.2)
    expect(ready.bonus.dmgInc).toBeCloseTo(0.2)
  })
  it('marks direct and nested PvE HpRegen commands as client-disabled, without granting healing', () => {
    const r = resolveAccount(manual({ intelligence: [{ id: 3, level: 0, deployed: true }] }))
    expect(r.disabled).toEqual([8, 9])
    expect(r.pending).toEqual([])
    expect(r.buffs.map((b) => b.id)).toEqual([6])
    expect(r.bonus).toEqual({})
  })
  it('uses the first attempt of each interval and preserves the stat child alongside unsupported dispel', () => {
    const r = resolveAccount(manual({ intelligence: [{ id: 4, level: 0, deployed: true }] }))
    expect(r.pending).toContain('battle_buff #11 → #99996 · cmd50')
    const run = createAccountFire(r, weapons, () => 0.5)
    const shots: IntlShot[] = [],
      changes: Record<string, number>[] = []
    const tick = (to: number) =>
      run.advance(
        to,
        100,
        (s) => shots.push(s),
        (d) => changes.push(d)
      )
    run.incoming(false)
    run.incoming(true)
    run.outgoing('main', false)
    run.outgoing('main', true)
    run.health(0.3)
    tick(2.1)
    expect(changes).toHaveLength(0)
    expect(shots).toHaveLength(0)
    run.incoming(true)
    run.outgoing('guard', false)
    run.outgoing('main', true)
    run.health(0.29)
    tick(4.1)
    expect(shots.map((s) => s.at)).toEqual([4])
    expect(changes.map((v) => v.dmgInc ?? v.critDmg)).toEqual([0.125, -0.125, Math.fround(0.2)])
    run.health(0.1)
    tick(6.1)
    expect(changes).toHaveLength(3)
    expect(shots).toHaveLength(1)
  })
  it('triggers each third active projectile for a matching trio with a live target, and requires a guard for cmd47', () => {
    const drones = [1, 2, 3].map((id) => ({ ...pet, id }))
    function check(n: number, enemy: Record<string, number> | null, includeGuard = false) {
      const r = resolveAccount(
        manual({
          guard: includeGuard ? guard : undefined,
          drones: drones.slice(0, n),
          intelligence: [{ id: 5, level: 0, deployed: true }]
        })
      )
      const run = createAccountFire(r, weapons, () => (includeGuard ? 0 : 0.5))
      const shots: IntlShot[] = []
      run.advance(4, 100, (s) => shots.push(s), undefined, enemy)
      return shots.filter((s) => s.preset.startsWith('battle_buff')).map((s) => s.slot)
    }
    expect(check(2, {})).toEqual([])
    expect(check(3, { elecDown: 1 })).toEqual([])
    expect(check(3, null)).toEqual([])
    expect(check(3, {})).toEqual(['intelligence', 'intelligence'])
    expect(check(3, {}, true)).toEqual(['intelligence', 'guard', 'intelligence'])
  })
  it('adds to numerical defaults and build overrides without modifying the source document', () => {
    const doc = blankNumerical()
    doc.inputs = [
      { id: 'hp', name: 'hp', value: 11 },
      { id: 'rankAtk', name: 'rank', value: 17 }
    ]
    const values = { hp: 21 }
    applyIntlAccount(manual({ rank: 1, talents: [{ id: 1, level: 1 }] }), values, doc)
    expect(values).toEqual({ hp: 31, rankAtk: 29 })
    expect(doc.inputs[0]!.value).toBe(11)
  })
  it('shares projectile timing, overrides preset damage, caps guard stacks, and expires timed effects', () => {
    const profile = manual({
      drones: [pet],
      guard,
      intelligence: [
        { id: 2, level: 1, deployed: true },
        { id: 3, level: 1, deployed: true }
      ]
    })
    const result = resolveAccount(profile)
    const run = createAccountFire(result, weapons, () => 0.5)
    const shots: IntlShot[] = []
    const changes: Record<string, number>[] = []
    const tick = (to: number) =>
      run.advance(
        to,
        100,
        (s) => shots.push(s),
        (d) => changes.push(d)
      )
    tick(1)
    expect(changes).toHaveLength(1)
    expect(shots[0]).toMatchObject({ slot: 'guard', atk: 187, scale: 1, at: 0 })
    tick(5)
    expect(shots.filter((s) => s.slot === 'droneActive').map((s) => s.at)).toEqual([0.5, 3.5])
    expect(shots.filter((s) => s.slot === 'intelligence').map((s) => s.at)).toEqual([2, 4])
    expect(changes.filter((d) => d.crit)).toHaveLength(2)
    expect(changes.filter((d) => d.dodge).map((d) => Math.sign(d.dodge!))).toEqual([1, -1])
    expect(() => tick(1)).toThrow()
  })
  it('rejects unknown profiles, duplicate members, invalid progression, invalid skill references and malformed clocks', () => {
    for (const bad of [
      { rank: 0 },
      { drones: [pet, pet] },
      { drones: [{ ...pet, star: 9 }] },
      { guardBonds: [1, 1] },
      { guard: { ...guard, parallel: true } },
      { intelligence: [{ id: 1, level: 2 }] }
    ])
      expect(() => validateIntlAccount(manual(bad))).toThrow()
    expect(() => validateIntlAccount({ ...data, skills: [] })).toThrow()
    expect(() => validateIntlAccount({ ...data, weights: [1, 2, 3, Infinity] })).toThrow()
    expect(() =>
      validateIntlAccount({
        ...data,
        effects: [{ ...data.effects[0], trigger: 'interval', interval: 0 }]
      })
    ).toThrow()
  })
})
