import { describe, expect, it } from 'vitest'
import { compileRootCommand } from '../scripts/lib/intlRootEffects'
import { createFlightNumbers } from '../scripts/lib/flightNumerical'
import { NumericalKernel } from '../src/shared/gameAssets/simulation/numeric'
import {
  accountGate,
  createAccountFire,
  resolveAccount,
  type AccountResult
} from '../src/shared/gameAssets/intl/account'
import { validRootCommand, type RootCommand } from '../src/shared/gameAssets/intl/rootEffects'
import {
  createFireControl,
  type IntlShot,
  type IntlWeapons
} from '../src/shared/gameAssets/intl/weapons'

const weapons: IntlWeapons = {
  schema: 'intl-weapons@1',
  sources: [],
  notes: [],
  cards: [],
  presets: [
    {
      name: 'test',
      scale: 1,
      inherit: false,
      realtime: false,
      start: 0,
      loop: true,
      queues: [
        {
          count: -1,
          ways: 1,
          delay: 1,
          after: 1000,
          speed: 8,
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
    }
  ],
  gear: [1, 2, 3, 5].map((type, i) => ({
    type,
    id: i + 1,
    atk: 100,
    element: 1,
    limit: 0,
    duration: 0,
    presets: i === 3 ? [] : ['test'],
    attr: { crit: [0, 0.03, 0.27, 0.4][i]!, critDamage: [0, 0.1, 0.2, 0.3][i]! }
  })),
  fighters: [
    {
      id: 1,
      rarity: 4,
      element: 1,
      skill: 1,
      required: [],
      attr: {},
      part: 11,
      preset: '',
      cd: 0,
      duration: 0
    }
  ]
}
type Buff = AccountResult['buffs'][number]
const make = (command: RootCommand, extra: Partial<Buff> = {}): Buff => ({
  id: 1,
  trigger: 'start',
  delay: 0,
  interval: 0,
  max: 1,
  duration: 0,
  immediate: 0,
  attrs: {},
  pending: false,
  command,
  ...extra
})
function support(
  buffs: Buff[],
  slots: ('guard' | 'droneActive' | 'droneBase')[],
  rng = () => 0.5,
  element = 0
) {
  const account = resolveAccount(undefined)
  account.buffs = buffs
  account.weapons = slots.map((slot) => ({
    slot,
    type: slot === 'guard' ? 0 : 3,
    preset: 'test',
    pve: 1,
    attr: {},
    skill: { id: 1, cd: 1, scale: 1, first: 0, effects: [] }
  }))
  account.series = { 'burnUp#fleet': 0.6 }
  return createAccountFire(account, weapons, rng, element)
}
function cmd(cmdType: number, data: Record<string, string | number>) {
  return {
    cmdType,
    ...Object.fromEntries(
      Object.entries(data).flatMap(([name, value], i) => [
        ['cmdParamKey' + (i + 1), name],
        ['cmdParamVal' + (i + 1), value]
      ])
    )
  }
}
const child = {
  id: 1,
  stackRule: 0,
  behavs: [cmd(1, { attrDomain: 1001002, droneType: 3, dTypeDmgInc: '[6]=0.25' })]
}
const transfer = make({ kind: 'transfer', rate: 0.5, damage: 0.4, bonus: 0.075 })
const kernel = new NumericalKernel(createFlightNumbers())

describe('INTL guard and intelligence command handling', () => {
  it('retains timed healing attributes with active siblings and never applies them to pickup healing', () => {
    const a = resolveAccount(undefined)
    a.contextual.push({
      label: 'guard',
      key: 'elecDown#fleet',
      amount: 0.2,
      timed: false,
      reason: 'requiresDrone'
    })
    a.buffs = [
      {
        ...transfer,
        command: undefined,
        trigger: 'interval',
        interval: 1,
        duration: 0.5,
        attrs: { 'cureUp#fleet': 0.2, dmgInc: 0.1 }
      }
    ]
    const s = createAccountFire(a, weapons, () => 0)
    expect(s.contextual['elecDown#fleet']).toBeCloseTo(0.2)
    expect(s.contextual['cureUp#fleet']).toBeUndefined()
    const updates: Record<string, number>[] = []
    s.advance(
      1.1,
      100,
      () => {},
      (delta) => updates.push(delta)
    )
    expect(s.contextual['cureUp#fleet']).toBeCloseTo(0.2)
    s.advance(
      1.8,
      100,
      () => {},
      (delta) => updates.push(delta)
    )
    expect(s.contextual['cureUp#fleet']).toBe(0)
    expect(updates).toEqual([{ dmgInc: Math.fround(0.1) }, { dmgInc: Math.fround(-0.1) }])
    expect(accountGate('refDown#fleet')).toBe('requiresDrone')
    expect(accountGate('guardDown#fleet')).toBe('requiresGuard')
    expect(accountGate('cureUp#fleet')).toBe('requiresHeal')
    expect(accountGate('unknown#fleet')).toBeUndefined()
  })
  it.each([
    { fps: 30, intervals: [60, 121], volleys: [0, 30, 60, 90, 120, 150], delayed: 120, expiry: 64 },
    {
      fps: 60,
      intervals: [120, 241],
      volleys: [0, 61, 122, 183, 244, 305],
      delayed: 240,
      expiry: 127
    }
  ])(
    'uses per-frame float timers at $fps Hz and keeps first attempts between ticks',
    ({ fps, intervals, volleys, delayed, expiry }) => {
      const dt = 1 / fps
      const r = support(
        [
          make(
            { kind: 'ignored', cmd: 50, group: 90712 },
            {
              trigger: 'interval',
              first: 'crit',
              sibling: 99996,
              attrs: { critDmg: 0.125 },
              max: 8,
              interval: 2
            }
          ),
          { ...transfer, id: 2, command: undefined, attrs: { physicAtk: 1 }, delay: 4 },
          { ...transfer, id: 3, command: undefined, attrs: { dodge: 0.25 }, duration: 2.1 },
          { ...transfer, id: 4, command: undefined, immediate: 1.5, threshold: 0.3 }
        ],
        ['guard'],
        () => 0.5,
        2
      )
      const crit: number[] = [],
        guard: number[] = [],
        time: number[] = [],
        dodge: number[] = [],
        hp: number[] = []
      for (let i = 0; i < fps * 6; ++i) {
        const step = (phase: 'buffs' | 'shots') =>
          r.advance(
            (i + 1) * dt,
            100,
            (shot) => {
              expect(shot.element).toEqual(2)
              if (shot.slot === 'guard') guard.push(i)
              else if (shot.slot === 'intelligence') hp.push(i)
            },
            (delta) => {
              if (delta.critDmg) crit.push(i)
              if (delta.physicAtk) time.push(i)
              if (delta.dodge) dodge.push(i)
            },
            {},
            undefined,
            { dt, phase }
          )
        step('buffs')
        if (i === 0 || i === intervals[0]) r.outgoing('main', true)
        if (i === 2) r.health(0.25)
        step('shots')
      }
      expect(crit).toEqual(intervals)
      expect(guard).toEqual(volleys)
      expect(time).toEqual([delayed])
      expect(dodge).toEqual([0, expiry - 1])
      expect(hp).toEqual([2])
    }
  )
  it('accepts only the reviewed transfer selector, damage type and command layout', () => {
    const a = {
      trigType: 2,
      behavs: [cmd(48, { attrDomain: 1099900, droneType: 3, transCrit: 0.5, transCritDam: 0.4 })]
    }
    expect(compileRootCommand(a, child, undefined)).toEqual({ ...transfer.command, bonus: 0.25 })
    for (const value of ['[2]=0.25', '[6]=NaN', '[6]=1+1', '[6]=0.25;[1]=0.1']) {
      const b = {
        ...child,
        behavs: [cmd(1, { attrDomain: 1001002, droneType: 3, dTypeDmgInc: value })]
      }
      expect(compileRootCommand(a, b, undefined)).toBeUndefined()
    }
    expect(validRootCommand(transfer)).toBe(true)
    expect(validRootCommand({ ...transfer, disabled: true })).toBe(false)
    expect(
      validRootCommand(make({ kind: 'transfer', rate: Infinity, damage: 0.4, bonus: 0.075 }))
    ).toBe(false)
  })
  it('isolates recognized null dispatches from unrecognized layouts', () => {
    const root = {
      trigType: 18,
      trigConds: 'EnemyInBurnStatus>0',
      behavs: [cmd(53, { dpsRatio: 0.3 })]
    }
    expect(compileRootCommand(root, undefined, undefined)).toEqual({
      kind: 'ignored',
      cmd: 53,
      ratio: 0.3
    })
    expect(
      compileRootCommand({ ...root, trigConds: 'unknown' }, undefined, undefined)
    ).toBeUndefined()
    const hp = { trigType: 2, behavs: [cmd(52, { hpMaxP: 0.035 })] }
    expect(compileRootCommand(hp, undefined, undefined)).toEqual({
      kind: 'ignored',
      cmd: 52,
      ratio: 0.035
    })
    expect(
      compileRootCommand({ ...hp, attrs: { 'atk#total': 1 } }, undefined, undefined)
    ).toBeUndefined()
    const sibling = {
      id: 99996,
      activeProb: 1,
      behavs: [
        cmd(50, { attrDomain: 99900, disperse_group: '[90712]', disperse_effect: '[1,3,1]' })
      ]
    }
    expect(compileRootCommand({}, { attrs: { 'critDamage#total': 0.075 } }, sibling)).toEqual({
      kind: 'ignored',
      cmd: 50,
      group: 90712
    })
    expect(
      compileRootCommand({}, { attrs: {} }, { ...sibling, behavs: [{ cmdType: 50 }] })
    ).toBeUndefined()
  })
  it('targets one entity per refresh, restores the previous entity and expires without negative clamping to zero', () => {
    const effect = make(
      { kind: 'enemy', attr: 'dmgInc', amount: -0.2 },
      { trigger: 'guard', duration: 1.5 }
    )
    const s = support([effect], ['guard'])
    const a = {},
      b = {}
    const fire = (to: number, entity?: object) =>
      s.advance(
        to,
        100,
        () => {},
        undefined,
        {},
        () => entity
      )
    fire(0.1, a)
    const inputs = s.inputs(undefined, a, {})
    expect(inputs?.enemyDmgInc).toBeCloseTo(-0.2)
    expect(kernel.evaluate({ ...inputs }).incomingIncRatio).toBeCloseTo(0.8)
    fire(1.1, b)
    expect(s.inputs(undefined, a, {})).toBeUndefined()
    expect(s.inputs(undefined, b, { enemyDmgInc: 0.5 })?.enemyDmgInc).toBeCloseTo(0.3)
    fire(2.1)
    expect(s.inputs(undefined, b, {})).toBeUndefined()
    const short = support([{ ...effect, duration: 0.25 }], ['guard'])
    short.advance(
      0.2,
      100,
      () => {},
      undefined,
      {},
      () => a
    )
    expect(short.enemyModifiers(a)?.dmgInc).toBeCloseTo(-0.2)
    short.advance(0.3, 100, () => {})
    expect(short.enemyModifiers(a)).toBeUndefined()
  })
  it('rolls back the oldest full Time stack before testing a failed probability roll', () => {
    const buff = make(
      { kind: 'burn', bonus: 0.25 },
      {
        drone: 3,
        max: 2,
        chance: 'clamp(Method_burnUp_burnDown*1,0,1.00)'
      }
    )
    const rolls = [0.2, 0.3, 0.91]
    const s = support(
      [buff, transfer],
      ['droneActive', 'droneActive', 'droneActive', 'droneBase'],
      () => rolls.shift() ?? 0.5
    )
    const shots: IntlShot[] = []
    s.advance(3.5, 100, (shot) => shots.push(shot))
    const bonuses = shots
      .filter((shot) => shot.slot === 'droneActive')
      .map((shot) => shot.burnDmgInc)
    expect(bonuses).toHaveLength(12)
    for (const [i, v] of bonuses.entries())
      expect(v).toBeCloseTo([0.075, 0.325, 0.575, 0.325][Math.floor(i / 3)]!)
    expect(shots.filter((s) => s.slot === 'droneBase').every((s) => !s.burnDmgInc)).toBe(true)
  })
  it('captures the average of main, assist and missile once and applies resistance before conversion', () => {
    const s = support([transfer], ['droneActive'])
    const guns = createFireControl(
      weapons,
      { fighter: ['f1'], main: ['e1'], sub: ['e2'], missile: ['e3'], armor: ['e4'] },
      { crit: 0.5, critDmg: 2.4 }
    )
    const shots: IntlShot[] = []
    s.advance(0.05, 100, (shot) => shots.push(shot))
    const shot = shots[0]!
    s.bindShot(shot, {}, guns.critSource)
    guns.update({ crit: 0.8, critDmg: 4 })
    s.bindShot(shot, {}, guns.critSource)
    const crit = s.inputs(shot, {}, {})
    expect(crit?.critTransSrc).toBeCloseTo(0.6)
    expect(crit?.critDmgTransSrc).toBeCloseTo(2.5)
    const v = kernel.evaluate({ ...crit, enemyCritResist: 0.1, enemyCritDmgRed: 0.25 })
    expect(v.critRate).toBeCloseTo(0.25)
    expect(v.critMultiplier).toBeCloseTo(2.1)
    for (const slot of ['main', 'droneBase', 'guard', 'intelligence'] as const) {
      const other = { ...shot, transCrit: undefined, slot, droneType: 1 } as IntlShot
      s.bindShot(other, {})
      const u = s.inputs(other, {}, {})
      if (slot === 'guard' || slot === 'intelligence') expect(u).toBeUndefined()
      else expect(kernel.evaluate({ ...u, advantage: 1 }).critRate).toBe(0)
    }
  })
  it('adds only matching branch offense and preserves both independently capped reductions', () => {
    const a = resolveAccount(undefined)
    a.branches = {
      'dmgInc#unitBranch3': 0.2,
      'dmgRed#unitBranch1': 0.25,
      'dmgRed#unitBranch3': 0.6
    }
    const s = createAccountFire(a, weapons, () => 0.5)
    const shot = { slot: 'main' } as IntlShot
    expect(s.inputs(shot, {}, {}, [1, 5])).toBeUndefined()
    expect(s.inputs(shot, {}, { branchDmgInc: 0.1 }, [2, 3])?.branchDmgInc).toBeCloseTo(0.3)
    const v = kernel.evaluate({ ...s.inputs(undefined, {}, {}, [1, 3]) })
    expect(v.incomingRedRatio).toBeCloseTo(0.375)
    expect(s.inputs(undefined, {}, {}, [2, 5])).toBeUndefined()
  })
})
