import { describe, expect, it } from 'vitest'
import { compileDroneCommands } from '../scripts/lib/intlDroneEffects'
import {
  createDroneEffects,
  applyDronePlans,
  validateDronePlan,
  droneShot,
  type DroneAction,
  type DronePlan
} from '../src/shared/gameAssets/intl/droneEffects'
import { weaponDamage, type IntlShot } from '../src/shared/gameAssets/intl/weapons'
import { projectiles } from '../src/shared/gameAssets/intl/projectiles'

function action(kind: DroneAction['kind'], other: Partial<DroneAction> = {}): DroneAction {
  return {
    id: 1,
    scope: 'self',
    max: 1,
    rule: 0,
    duration: 0,
    group: 1,
    interval: 0,
    kind,
    value: 1,
    extra: 0,
    chance: 1,
    ...other
  }
}
const dot = (extra: Partial<DroneAction> = {}) =>
  action('burn', {
    group: 90712,
    child: 90712,
    interval: 1,
    duration: 5,
    value: 0.7,
    max: 6,
    ...extra
  })
function shot(actions: DroneAction[], tag = 128): IntlShot {
  return {
    slot: 'droneActive',
    atk: 100,
    at: 0,
    scale: 1,
    field: 0,
    critBonus: 0,
    element: 0,
    elementBonus: 0,
    dronePlan: { tag, actions }
  } as IntlShot
}
function channel(type: number, tag: number, actions: DroneAction[] = []) {
  return {
    slot: 'droneActive',
    type,
    skill: { dronePlan: { tag, actions } as DronePlan },
    attr: {} as Record<string, number>
  }
}
function cmd(cmdType: number, p: Record<string, unknown>) {
  const out: Record<string, unknown> = { cmdType }
  Object.entries(p).forEach(([k, v], i) => {
    out['cmdParamKey' + (i + 1)] = k
    out['cmdParamVal' + (i + 1)] = v
  })
  return out
}
function root(id: number, b: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return {
    id,
    type: 'CommonBehav',
    behavs: [b],
    activeProb: 1,
    maxStack: 1,
    stackGroup: id,
    stackRule: 0,
    ...extra
  }
}

describe('INTL drone behaviour compilation', () => {
  it('distinguishes a fleet pair, drone group selector and second-level shared bonus', () => {
    const lookup = new Map([
      [10, root(10, cmd(1, { attrDomain: 99900, hpMAXP: 0.05 }))],
      [11, root(11, cmd(4, { attrDomain: 99900, elemDmgRed: '[1]=0.1' }))],
      [12, root(12, cmd(4, { attrDomain: 1001002, droneId: -1, dTypeDmgInc: '[1]=0.45' }))],
      [13, root(13, cmd(4, { attrDomain: 1001002, dTypeDmgInc: '[6]=0.15' }))]
    ])
    const parsed = compileDroneCommands(
      {
        dTypeTag: 129,
        behavs: [
          cmd(15, { buffDomain: 100, buffIds: '10,11' }),
          cmd(15, { buffDomain: 1001002, droneType: 1, buffIds: 12 }),
          cmd(15, { buffDomain: 1001002, droneId: -1, buffIds: 13 })
        ]
      },
      lookup
    )
    expect(parsed.dronePlan!.actions.map((a) => [a.kind, a.scope])).toEqual([
      ['hp', 'fleet'],
      ['physicRed', 'fleet'],
      ['electric', 'striker'],
      ['burnBonus', 'all']
    ])
  })
  it('retains a sibling burn when the other child depends on an unbound condition', () => {
    const behavior = cmd(40, { attrDomain: 99900, dType: 6, dmgRatio: 0.7 })
    const params = {
      type: 'EotBehav',
      eotInterval: 1,
      cooldown: 1,
      rfDuration: 1,
      duration: 5,
      stackGroup: 90712
    }
    const lookup = new Map([
      [2, root(2, cmd(15, { buffDomain: 200, camp: 1, buffIds: '3,4' }), { trigType: 3 })],
      [3, root(3, behavior, params)],
      [4, root(4, behavior, { ...params, activeConds: 'InDmgRefStatus==1' })]
    ])
    const plan = compileDroneCommands(
      { dTypeTag: 128, behavs: [cmd(15, { buffDomain: 1001002, droneId: -1, buffIds: 2 })] },
      lookup
    ).dronePlan!
    expect(plan.actions.map((a) => [a.id, a.child, a.kind])).toEqual([
      [2, 3, 'burn'],
      [2, 4, 'unboundReflection']
    ])
  })
  it('rejects a missing child, unrecognized attribute, invalid tag and unbounded timer', () => {
    const skill = {
      dTypeTag: 128,
      behavs: [cmd(15, { buffDomain: 1001002, droneId: -1, buffIds: 2 })]
    }
    expect(() => compileDroneCommands(skill, new Map())).toThrow('buff #2')
    const invalid = root(2, cmd(4, { attrDomain: 1001002, droneId: -1, dTypeDmgInc: '[1]=bad' }))
    expect(() => compileDroneCommands(skill, new Map([[2, invalid]]))).toThrow('attribute')
    for (const plan of [
      { tag: 99, actions: [] },
      { tag: 128, actions: [dot({ interval: 0 })] },
      { tag: 128, actions: [dot({ chance: 2 })] },
      { tag: 128, actions: [dot({ max: 999999 })] }
    ])
      expect(() => validateDronePlan(plan, [1])).toThrow('drone plan')
  })
  it('never silently converts cmd1 with buffIds or the absent cmd50 into an effect', () => {
    const lookup = new Map([
      [11, root(11, cmd(4, { attrDomain: 1001002, droneId: -1, pvpDmgInc: 0.5 }))],
      [12, root(12, cmd(50, { attrDomain: 1099900, droneId: -1, disperse_group: '[90611]' }))]
    ])
    const parsed = compileDroneCommands(
      {
        dTypeTag: 129,
        behavs: [
          cmd(1, { attrDomain: 1001002, droneId: -1, buffIds: 11 }),
          cmd(15, { buffDomain: 1001002, droneId: -1, buffIds: 12 })
        ]
      },
      lookup
    )
    expect(parsed.dronePlan!.actions.map((a) => a.kind)).toEqual([
      'wrongAddBuffCommand',
      'missingDispelCommand'
    ])
  })
})
describe('INTL drone selection, elemental tags and collision effects', () => {
  it('expands the persistent drone sphere, excludes diagonal corners and delivers one buff event per compressed volley', () => {
    const near = { x: 0, z: 1.5, hw: 0.1, hd: 0.1, hp: 10 }
    const diagonal = { ...near, x: 1.8, z: 1.8 }
    const out = { ...near, z: 4.5 }
    const contacts: [number, boolean][] = []
    const rounds = projectiles(
      () => 0,
      1,
      [near, diagonal, out],
      (target, _s, _rate, last) => contacts.push([target.z, !!last]),
      () => {}
    )
    rounds.fire(
      {
        ...shot([dot()]),
        speed: 0,
        acceleration: 0,
        angle: 0,
        lifetime: 2,
        radius: 0.5,
        ringRadius: 4,
        equalTo: 2
      },
      0,
      0
    )
    rounds.move(0, 1)
    expect(contacts).toEqual([
      [1.5, false],
      [1.5, true]
    ])
    rounds.move(1, 1)
    expect(contacts).toEqual([
      [1.5, false],
      [1.5, true],
      [1.8, false],
      [1.8, true]
    ])
  })
  it('applies haste to all active channels and electric bonuses to strikers only, without mutating the source', () => {
    const source = channel(1, 129, [action('electric', { scope: 'striker', value: 0.45 })])
    const sibling = channel(1, 137)
    const other = channel(3, 128, [
      action('haste', { scope: 'all', group: 2, value: 0.1, extra: 0.15 })
    ])
    const basic = { ...channel(1, 64), slot: 'droneBase' }
    const saved = source.skill
    applyDronePlans([basic, source, sibling, other], {})
    expect(saved.dronePlan.actions).toHaveLength(1)
    expect(basic.attr).toEqual({})
    for (const w of [source, sibling, other]) {
      expect(w.attr.firingIntRate).toBeCloseTo(0.1)
      expect(w.attr.emitterIntRate).toBeCloseTo(0.15)
      const x = { ...shot([]), ...droneShot(w, shot([])) }
      const v = createDroneEffects([], () => 0).inputs({}, x, 0, 0)
      expect(v?.typeDmgInc ?? 0).toBeCloseTo(w.type === 1 ? 0.45 : 0)
    }
  })
  it('uses latest group member for elemental reduction and preserves separate fleet defense terms', () => {
    const one = channel(2, 128, [
      action('physicRed', { scope: 'fleet', value: 0.2 }),
      action('defense', { scope: 'fleet', group: 2, value: 100, extra: 50 })
    ])
    const two = channel(2, 128, [
      action('physicRed', { scope: 'fleet', value: 0.1 }),
      action('hp', { scope: 'fleet', group: 3, value: 0.05 })
    ])
    const bonus: Record<string, number> = {}
    applyDronePlans([one, two], bonus)
    const runtime = createDroneEffects([one, two], () => 0)
    expect(runtime.inputs({}, undefined, 1, 0)?.elementRed).toBeCloseTo(0.1)
    expect(runtime.inputs({}, undefined, 2, 0)).toBeUndefined()
    expect(bonus).toMatchObject({ physicDef: 100, energyDef: 50 })
    expect(bonus.hpP).toBeCloseTo(0.05)
  })
  it('applies each elemental bonus only to the matching shot and folds crit in before resistance', () => {
    const c = channel(1, 129)
    c.attr = { physicAtk: 100, energyAtk: 250 }
    for (const [element, value] of [
      [0, 0],
      [1, 100],
      [2, 250],
      [3, 0]
    ] as const) {
      const x = droneShot(c, { ...shot([]), element, critBonus: 0.25 })
      expect(x).toMatchObject({ elementBonus: value, critBonus: 0, droneCrit: 0.25 })
    }
  })
  it('refreshes a shock stack as a group and requires tag bit 8 separately from electric bit 1', () => {
    const x = shot([action('shock', { child: 2, value: 0.9, max: 3, duration: 5 })], 137)
    const runtime = createDroneEffects([], () => 0)
    const target = {}
    for (let n = 0; n < 4; n++) runtime.hit(target, x, {}, 1, n)
    expect(runtime.inputs(target, x, 1, 7.99)?.statusDmgInc).toBeCloseTo(2.7)
    expect(runtime.inputs(target, shot([], 129), 1, 7.99)?.statusDmgInc).toBeUndefined()
    expect(runtime.inputs({}, x, 1, 7.99)?.statusDmgInc).toBeUndefined()
    expect(runtime.inputs(target, x, 1, 8)?.statusDmgInc).toBeUndefined()
  })
  it('merges old and new snapshots, applies only preexisting vulnerability, and does not reroll crit', () => {
    const x = shot([dot(), action('flammable', { child: 3, value: 0.25, max: 6, duration: 5 })])
    const runtime = createDroneEffects([], () => 0)
    const target = {},
      values = {
        critMultiplier: 2,
        additiveBonus: 1,
        boostedBonus: 1.5,
        boostedIncRatio: 1.5,
        dmgIncRatio: 1.5
      }
    runtime.hit(target, x, values, 1, 0, true)
    runtime.hit(target, x, { additiveBonus: 1 }, 1, 0.5)
    const damage: number[] = []
    runtime.tick(0.99, () => expect.fail())
    runtime.tick(1, (_, d) => damage.push(d))
    expect(damage).toEqual([210 + 87])
    runtime.tick(
      2,
      () => expect.fail(),
      () => false
    )
    runtime.tick(3, () => expect.fail())
  })
  it('preserves the fractional hit until the final indirect multiplier', () => {
    const x = { ...shot([]), atk: 2.9 }
    expect(weaponDamage(x, {}, false)).toBe(2)
    expect(weaponDamage(x, {}, false, 0.7)).toBe(2)
  })
  it('counts zero-damage dodge snapshots, isolates targets and replaces the oldest stack before a failed probability roll', () => {
    const x = shot([
      dot({ max: 2 }),
      action('stackBonus', { value: 0.05 }),
      action('burningBonus', { value: 0.15 })
    ])
    const runtime = createDroneEffects([], () => 0.21),
      target = {}
    runtime.hit(target, x, {}, 1, 0)
    runtime.hit(target, x, {}, 1, 0, false, true)
    expect(runtime.inputs(target, x, 0, 0)?.stackDmgInc).toBeCloseTo(0.1)
    expect(runtime.inputs(target, x, 0, 0)?.inStatusDmgInc).toBeCloseTo(0.15)
    expect(runtime.inputs({}, x, 0, 0)).toEqual({})
    runtime.hit(target, shot([dot({ max: 2, chance: 0.2 })]), {}, 1, 0)
    expect(runtime.inputs(target, x, 0, 0)?.stackDmgInc).toBeCloseTo(0.05)
    runtime.tick(1, () => expect.fail())
  })
  it('accepts the roll at 20 of 100 and applies shared burn bonuses and same-type support buffs once', () => {
    const runtime = createDroneEffects([], () => 0.2),
      target = {}
    const x = {
      ...shot([dot({ chance: 0.2 }), action('burnBonus', { value: 0.25 })]),
      burnDmgInc: 0.25
    }
    runtime.hit(target, x, {}, 1, 0)
    const damage: number[] = []
    runtime.tick(6, (_, n) => damage.push(n))
    expect(damage).toEqual(Array(6).fill(105))
  })
})
