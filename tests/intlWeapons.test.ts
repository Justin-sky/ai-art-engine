import { describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compileIntlWeapons } from '../scripts/lib/intlWeapons'
import { projectiles, type HitTarget } from '../src/shared/gameAssets/intl/projectiles'
import {
  createAuxEmitter,
  createFireControl,
  validateIntlWeapons,
  weaponDamage,
  type IntlWeapons,
  type IntlQueue,
  type IntlShot
} from '../src/shared/gameAssets/intl/weapons'
import { NumericalKernel } from '../src/shared/gameAssets/simulation/numeric'
import { createFlightNumbers } from '../scripts/lib/flightNumerical'

const queue = (q: Partial<IntlQueue> = {}): IntlQueue => ({
  count: -1,
  ways: 1,
  delay: 0.2,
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
  life: 0,
  persistent: false,
  ...q
})
const picks = { fighter: ['f10'], main: ['e1'], sub: ['e2'], missile: ['e3'], armor: ['e4'] }
const panel = { combinedHp: 1000, gearAtk: 100, baseAtk: 350, combinedAtk: 402.5, suitAtkP: 0.15 }
function fixture(): IntlWeapons {
  const data: IntlWeapons = {
    schema: 'intl-weapons@1',
    sources: [],
    notes: [],
    presets: [
      { name: 'main', scale: 0.75, queues: [queue()] },
      { name: 'sub', scale: 5.2, queues: [queue({ ways: 2, spacing: 0.45, delay: 1.6 })] },
      {
        name: 'missile',
        scale: 1.8,
        queues: [
          queue({
            count: 1,
            after: 4,
            life: 0.7,
            child: {
              name: 'burst',
              unit: 'split',
              gated: true,
              ignore: true,
              events: 6,
              passive: false
            }
          })
        ]
      },
      {
        name: 'burst',
        scale: 1,
        inherit: true,
        start: 0.18,
        queues: [queue({ count: 12, ways: 12, spread: 30 })]
      },
      { name: 'transform', scale: 0.45, queues: [queue({ delay: 0.05 })] },
      {
        name: 'beam',
        scale: 13,
        loop: false,
        queues: [queue({ count: 1, delay: 0.01, speed: 0, life: 1 })]
      },
      { name: 'drone', scale: 0.8, start: 0.5, queues: [queue({ delay: 1 })] }
    ].map((p) => ({ inherit: false, start: 0, loop: true, realtime: false, ...p })),
    gear: [1, 2, 3, 5, 6, 4].map((type, i): IntlWeapons['gear'][number] => ({
      id: i + 1,
      type,
      atk: 100,
      element: 1,
      limit: type === 6 ? 100 : 0,
      duration: type === 6 ? 2 : 0,
      presets: [['main'], ['sub'], ['missile'], [], ['beam'], ['drone']][i]!,
      attr:
        type === 3
          ? { bulletBlastProb: 1 }
          : type === 6
            ? { dot: 1, dotCooldown: 0.2, ultimatePart: 8 }
            : {}
    })),
    fighters: [
      {
        id: 10,
        rarity: 4,
        element: 1,
        skill: 1,
        required: [],
        attr: {},
        part: 11,
        preset: '',
        cd: 0,
        duration: 0,
        suit: { ids: [1, 2, 3, 4], cd: 120, duration: 20, atk: 0.3, preset: 'transform' }
      }
    ],
    cards: [
      {
        id: 100,
        gear: [1],
        parts: [{ index: 0, attr: { firingIntRate: 1 }, preset: '' }],
        secondary: [],
        recover: 0,
        extra: 0
      },
      {
        id: 101,
        gear: [3],
        parts: [],
        secondary: [{ unit: 'split', attr: { bulletNum: 1, bulletWayNum: 1 } }],
        recover: 0,
        extra: 0
      },
      { id: 102, gear: [5], parts: [], secondary: [], recover: 0.25, extra: 1 },
      {
        id: 103,
        gear: [2],
        parts: [{ index: 2, preset: 'main', attr: { crit: 0.1 } }],
        secondary: [],
        recover: 0,
        extra: 0
      }
    ]
  }
  validateIntlWeapons(data)
  return data
}
function shots(control: ReturnType<typeof createFireControl>, to: number) {
  const out: IntlShot[] = []
  control.advance(to, (s) => out.push(s))
  return out
}
describe('INTL weapon config compiler', () => {
  it('resolves GUID-linked preset chains locally and rejects unresolved preset names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'intl-weapons-'))
    try {
      const root = join(dir, 'Assets/BundleAssets')
      mkdirSync(join(dir, 'Res/Config/INTL'), { recursive: true })
      for (const folder of ['BattleUnits', 'BattleBullets', 'IsolatedEmitters', 'DanmakuData'])
        mkdirSync(join(root, folder), { recursive: true })
      const gun = { id: 1, group: 1, compType: 1, atkType: 1, defaultEmittingPresets: ['main'] }
      const tables: Record<string, Record<string, unknown>[]> = {
        equip_place_def: [{ id: 1, canEquipped: 1, affectedShooters: [0] }],
        equip_stage: [{ group: 1, grade: 1, initialAtk: 32 }],
        equip_comp_def: [gun],
        equip_extra_skill: [],
        equip_suit: [],
        ultimate_skill_def: [],
        fighter_extra_skill: [{ id: 72 }],
        fighter_def: [{ id: 7, isOpen: true, atkType: 1, extraSkillId: 72, rarity: 2 }],
        battle_skill_def: [],
        item_drop_group: [],
        item_drop_def: [],
        item_def: [],
        battle_buff: []
      }
      for (const [name, array] of Object.entries(tables))
        writeFileSync(join(dir, 'Res/Config/INTL', name + '.txt'), JSON.stringify({ array }))
      const file = (name: string, lines: string[]) =>
        writeFileSync(join(root, name), lines.join('\r\n'))
      const q = [
        '  m_loop: 1',
        '  m_emitterQueues:',
        '  - m_emitParam:',
        '      m_bulletNum: 2',
        '      m_bulletSpeed: 4',
        '      m_betweenDelay: 0.4'
      ]
      file('DanmakuData/main.asset.meta', ['guid: a1'])
      file('DanmakuData/main.asset', [
        '  m_atkAddition: 0.8',
        ...q,
        '      m_bulletPrefab: {fileID: 1, guid: b1, type: 3}',
        '    m_afterDelay: 3'
      ])
      file('BattleBullets/bolt.prefab.meta', ['guid: b1'])
      file('BattleBullets/bolt.prefab', [
        '  createEmitterUnit: 1',
        '  m_createEmitterParam:',
        '    bulletEvent: 2',
        '    newEmitterUnit: split'
      ])
      file('IsolatedEmitters/split.prefab', ['  m_preset: {fileID: 1, guid: c1, type: 2}'])
      file('DanmakuData/secondary.asset.meta', ['guid: c1'])
      file('DanmakuData/secondary.asset', [
        '  m_atkAddition: 1',
        '  m_inheritParentAtkAddition: 1',
        ...q,
        '    m_afterDelay: 1'
      ])
      const run = () => compileIntlWeapons(dir, (name) => tables[name]!)
      const data = run()
      expect(data.gear[0]?.atk).toBe(32)
      expect(data.presets[0]?.queues[0]?.child).toMatchObject({ name: 'secondary', events: 2 })
      expect(data.presets[1]?.inherit).toBe(true)
      expect(data.sources.every((s) => s.sha256.length === 64)).toBe(true)
      expect(() => validateIntlWeapons(JSON.parse(JSON.stringify(data)))).not.toThrow()
      gun.defaultEmittingPresets = ['../not-a-preset']
      expect(run).toThrow(/missing INTL preset/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('INTL time-continuous emitters', () => {
  it('emits a reproducible half-open interval across waves, using both lanes and child refs', () => {
    const data = fixture()
    const all = shots(createFireControl(data, picks, panel), 4)
    const c = createFireControl(data, picks, panel)
    expect([...shots(c, 1), ...shots(c, 4)]).toEqual(all)
    expect(all.filter((s) => s.slot === 'main')).toHaveLength(20)
    const sub = all.filter((s) => s.slot === 'sub')
    expect(sub).toHaveLength(6)
    expect(sub.slice(0, 2).map((x) => x.offset)).toEqual([0.225, -0.225])
    expect(all.find((s) => s.slot === 'missile')).toMatchObject({
      blast: 1,
      blastScale: 1,
      blastDelay: 0.18,
      blastCount: 12,
      blastOnEnd: true,
      ignoreCreatorHit: true
    })
    expect(() => shots(c, 3.9)).toThrow(/clock/)
  })
  it('uses bulletNum as total projectiles, not per lane, and overlaps queue starts', () => {
    const d = fixture()
    d.presets[0]!.queues = [
      queue({ count: 5, ways: 2, delay: 0.1, after: 0.01, spread: 20 }),
      queue({ count: 1, after: 0.99, speed: 5 })
    ]
    const main = shots(createFireControl(d, picks, panel), 1).filter((s) => s.slot === 'main')
    expect(main.map((s) => s.at)).toEqual([0, 0, 0.01, 0.1, 0.1, 0.2])
    expect(main.map((s) => s.angle)).toEqual([-10, 10, 0, -10, 10, -10])
  })
  it('matches the numerical main gun across the same binary32 multipliers', () => {
    const d = fixture()
    const kernel = new NumericalKernel(createFlightNumbers())
    const cases: Record<string, number>[] = [
      {},
      { droneSlot: 1, droneTypeUp: 0.38, cardCount: 7, enemyElementRed: 0.03 },
      {
        critDmg: 3,
        enemyDef: 54,
        branchAtk: 14,
        branchAtkP: 0.4,
        physicAtk: 48,
        enemyPhysicDef: 84,
        enemyDmgRed: 0.15,
        dmgInc: 0.11,
        dmAtkAddn: 3.125,
        damageByCards: 1,
        cardCount: 20,
        lifeMultiplier: 0.8,
        fieldBonus: 0.05,
        stackDmgInc: 2,
        finalDmgInc: 0.35
      }
    ]
    for (const cfg of cases) {
      const values = kernel.evaluate({ presetMultiplier: 0.75, suitAtkP: 0.15, ...cfg })
      const main = shots(createFireControl(d, picks, values), 0.01)[0]!
      expect(weaponDamage(main, values, false)).toBe(values.damage)
      expect(weaponDamage(main, values, true)).toBe(values.criticalDamage)
    }
  })
  it('isolates rechargeable ultimate, active time and left/right ports', () => {
    const c = createFireControl(
      fixture(),
      { ...picks, ultimate: ['e5'], droneLeft: ['e6'], droneRight: ['e6'] },
      panel
    )
    c.charge(80)
    expect(shots(c, 0.5).some((s) => s.slot === 'ultimate')).toBe(false)
    expect(c.learn(102)).toBe(true)
    c.charge(96)
    const row = shots(c, 4.5)
    expect(row.filter((s) => s.slot === 'ultimate')).toHaveLength(20)
    expect(row.filter((s) => s.slot === 'droneLeft')).toHaveLength(4)
    expect(row.filter((s) => s.slot === 'droneRight')).toHaveLength(4)
    expect([c.casts, c.energy]).toEqual([2, 0])
    expect(c.isUltimate(4.4)).toBe(true)
    expect(c.isUltimate(4.5)).toBe(false)
  })
  it('keeps one persistent DOT beam, reevaluates real-time attack and handles cooldown boundaries', () => {
    const d = fixture()
    d.gear[0]!.attr = { dot: 1, dotCooldown: 0.2 }
    d.presets[0]!.queues = [queue({ count: 1, persistent: true, after: 1 })]
    d.presets[0]!.realtime = true
    const c = createFireControl(d, picks, panel)
    expect(
      shots(c, 1)
        .filter((s) => s.slot === 'main')
        .map((s) => s.tick)
    ).toEqual([0, 1, 2, 3, 4])
    c.update({ ...panel, combinedAtk: 551 })
    const row = shots(c, 2).filter((s) => s.slot === 'main')
    expect(row).toHaveLength(5)
    expect(row[0]).toMatchObject({ atk: 551, tick: 5 })
  })
  it('requires a full suit and a rarity-4 pilot to ignore non-forced hits during robot form', () => {
    const d = fixture()
    const c = createFireControl(d, picks, panel)
    expect(c.defend(119.99, 77)).toBe(77)
    expect(c.defend(120, 77)).toBe(0)
    expect(c.defend(120, 77, false, true)).toBe(77)
    expect(c.defend(140, 77)).toBe(77)
    expect(c.defend(240, 77)).toBe(0)
    const row = shots(c, 141).filter((s) => s.slot === 'transform')
    expect(row).toHaveLength(400)
    d.fighters[0]!.rarity = 3
    expect(createFireControl(d, picks, panel).defend(120, 77)).toBe(77)
    d.fighters[0]!.suit!.ids[0] = 99
    expect(createFireControl(d, picks, panel).isTransformed(121)).toBe(false)
  })
  it('stacks port-specific cards and scoped split-emitter upgrades once', () => {
    const c = createFireControl(fixture(), picks, panel)
    expect(c.learn(100)).toBe(true)
    expect(c.learn(100)).toBe(false)
    expect(c.learn(101)).toBe(true)
    expect(c.learn(102)).toBe(false)
    expect(c.learn(103)).toBe(true)
    expect(c.learn(111)).toBe(false)
    const row = shots(c, 1)
    expect(row.filter((s) => s.slot === 'main')).toHaveLength(10)
    expect(row.find((s) => s.slot === 'sub')).toMatchObject({ critBonus: 0.1, preset: 'main' })
    expect(row.find((s) => s.slot === 'missile')?.blastCount).toBe(13)
  })
  it('absorbs a hit only while the separate shield entity lives, and recharges on schedule', () => {
    const d = fixture()
    d.gear[3]!.attr = { esCd: 20, esDur: 10, esHpMaxRate: 0.02, esHpGotRate: 0.02 }
    const c = createFireControl(d, picks, panel)
    expect(c.defend(19, 15)).toBe(15)
    expect(c.defend(21, 15)).toBe(0)
    expect(c.defend(22, 15)).toBe(0)
    expect(c.defend(23, 15)).toBe(15)
    expect(c.defend(40, 1)).toBe(0)
    expect(c.defend(50, 1)).toBe(1)
  })
  it('never applies satellite interception without a contact and tracks each renew cooldown', () => {
    const d = fixture()
    d.gear[3]!.attr = { satBulletCount: 2, satBulletRenewCd: 10 }
    const c = createFireControl(d, picks, panel)
    expect(c.defend(1, 15)).toBe(15)
    expect(c.defend(2, 15, true)).toBe(0)
    expect(c.defend(3, 15, true)).toBe(0)
    expect(c.defend(4, 15, true)).toBe(15)
    expect(c.defend(12, 15, true)).toBe(0)
  })
  it('respects lifesteal and the nonlethal HP floor on alternating forms', () => {
    const d = fixture()
    d.fighters[0]!.attr = {
      formCd: 20,
      hpSuckRatio: 0.01,
      hpLosePerSec: 0.01,
      attBuffPerPct: 0.005
    }
    const c = createFireControl(d, picks, panel)
    expect(c.onKill(19, 1000)).toBe(10)
    expect(c.onKill(20, 1000)).toBe(0)
    expect(c.tickHp(20, 80, 1000)).toBe(80)
    expect(c.tickHp(21, 80, 1000)).toBe(70)
    expect(c.tickHp(21.5, 70, 1000)).toBe(70)
    expect(c.tickHp(22, 3, 1000)).toBe(1)
    expect(c.onKill(40, 1000)).toBe(10)
  })
  it('rejects malformed imported queues, non-INTL paths, dangling references and duplicate rows', () => {
    const d = fixture()
    const invalid = (edit: (x: IntlWeapons) => void) => {
      const broken = structuredClone(d)
      edit(broken)
      expect(() => validateIntlWeapons(broken)).toThrow(/INTL weapons/)
    }
    invalid((x) => (x.presets[0]!.queues[0]!.ways = 10000))
    invalid((x) => (x.presets[0]!.queues[0]!.after = 0))
    invalid((x) => (x.presets[0]!.queues[0]!.delay = NaN))
    invalid((x) => (x.gear[0]!.presets = ['unknown']))
    invalid((x) => x.cards.push(x.cards[0]!))
    invalid(
      (x) =>
        (x.presets[0]!.queues[0]!.variants = [
          { bullet: 'skin', child: { ...x.presets[2]!.queues[0]!.child!, name: 'unknown' } }
        ])
    )
    invalid((x) => (x.presets[2]!.queues[0]!.child!.duration = Infinity))
    invalid((x) => (x.presets[2]!.queues[0]!.child!.limit = -1))
    invalid((x) =>
      x.sources.push({ file: 'Res/Config/outside/example.txt', sha256: '0'.repeat(64) })
    )
  })
})

describe('INTL client frame timing', () => {
  it('matches the local BattleCore StandardEmitter 80-frame trace (8 units/s, delay 0.2, 30 Hz)', () => {
    const dt = 1 / 30
    const emit = createAuxEmitter(fixture(), () => 0.5)
    emit.begin('main', 'main', 0, Infinity, 100, 1)
    const pool = projectiles(
      () => 0.5,
      1,
      [],
      () => {},
      () => {},
      { cull: false }
    )
    const count: number[] = [],
      distance: number[] = []
    for (let frame = 0; frame < 80; frame++) {
      const to = (frame + 1) * dt
      pool.move(frame * dt, dt)
      emit.advance(to, (s) => pool.fire(s, 0, 0), { dt })
      if (frame % 10 === 0) {
        const points = pool.points(to, true)
        count.push(points.length)
        distance.push(points[0]![1]!)
      }
    }
    expect(count).toEqual([1, 2, 3, 5, 6, 8, 9, 11])
    const expected = [0, 2.666667, 5.333334, 8.000003, 10.66667, 13.33333, 16, 18.66666]
    expect(Math.max(...distance.map((d, i) => Math.abs(d - expected[i]!)))).toBeLessThan(0.00001)
  })
  it('combines lagged rounds into one physical shot and strikes at most until the target dies', () => {
    const d = fixture()
    d.presets[0]!.queues = [queue({ delay: 0.05, acceleration: 10 })]
    const emit = createAuxEmitter(d, () => 0.5)
    emit.begin('main', 'main', 0, Infinity, 100, 1)
    const out: IntlShot[] = []
    for (let frame = 0; frame < 2; frame++)
      emit.advance((frame + 1) * 0.2, (s) => out.push(s), { dt: 0.2 })
    expect(out.map((s) => s.equalTo)).toEqual([1, 4])
    const enemy = { x: 0, z: 2, hp: 3, hw: 0.02, hd: 0.02 }
    const hits: number[] = []
    const pool = projectiles(
      () => 0,
      1,
      [enemy],
      (t) => hits.push(--t.hp),
      () => {}
    )
    pool.fire(out[1]!, 0, 0)
    pool.move(0.2, 0.2)
    expect(hits).toEqual([2, 1, 0])
    expect(pool.points(1, true)).toHaveLength(0)
  })
  it('weights support attack in binary32 without reusing the global drone contribution on all slots', () => {
    const c = createFireControl(fixture(), picks, { ...panel, accountDroneAtk: 12, droneAtk: 12 })
    expect(c.supportAtk([1, 0, 0, 0])).toBeCloseTo(275.5)
    expect(c.supportAtk([0, 0.33, 0.33, 0.33])).toBeCloseTo(402.5 * 0.99, 3)
    expect(() => c.supportAtk([0, 1])).toThrow(/weights/)
  })
  it('keeps the queue after-delay independent from a continuing multi-frame volley', () => {
    const d = fixture()
    d.presets[0]!.queues = [
      queue({ count: 1, after: 0 }),
      queue({ speed: 5, count: 1, after: 0.2 })
    ]
    const emit = createAuxEmitter(d, () => 0.5)
    emit.begin('main', 'main', 0, Infinity, 1, 1)
    const out: number[][] = []
    for (let i = 0; i <= 18; i++)
      emit.advance((i + 1) / 30, (s) => out.push([i, s.speed]), { dt: 1 / 30 })
    expect(out).toEqual(
      [0, 6, 12, 18].flatMap((i) => [
        [i, 8],
        [i, 5]
      ])
    )
  })
  it('rotates after translating and caps acceleration at the prefab speed limit', () => {
    const d = fixture()
    d.presets[0]!.queues = [
      queue({ speed: 2, acceleration: 10, motion: { maxSpeed: 3, angularSpeed: 90 } })
    ]
    validateIntlWeapons(d)
    const pool = projectiles(
      () => 0,
      1,
      [],
      () => {},
      () => {}
    )
    pool.fire(shots(createFireControl(d, picks, panel), 0.01)[0]!, 0, 0)
    pool.move(0, 1)
    expect(pool.points(1)).toEqual([[0, 3]])
    pool.move(1, 1)
    expect(pool.points(2)).toEqual([[-3, 3]])
  })
})

describe('INTL derived projectiles', () => {
  it('selects a one-based bullet variant, schedules all child queues and follows a second generation', () => {
    const d = fixture()
    const link = {
      ...d.presets[2]!.queues[0]!.child!,
      events: 32,
      limit: 1,
      duration: 1,
      ignore: false,
      gated: false
    }
    d.presets[0]!.queues = [
      queue({ count: 1, after: 99, bullet: 'base', variants: [{ bullet: 'variant', child: link }] })
    ]
    const child = d.presets[3]!
    child.loop = false
    child.start = 0
    child.queues = [
      queue({ count: 2, delay: 0.1, after: 0.25, child: { ...link, name: 'beam' } }),
      queue({ count: 1 })
    ]
    d.gear[0]!.attr.bulletPrefabIdx = 1
    validateIntlWeapons(d)
    const shot = shots(createFireControl(d, picks, panel), 0.05).find((s) => s.slot === 'main')!
    expect(shot.bullet).toBe('variant')
    const target: HitTarget = { x: 0, z: 0.2, hp: 99, hw: 0.1, hd: 0.1 }
    const fired: [string, number, number][] = []
    const pool = projectiles(
      () => 0,
      1,
      [target],
      (_, s) => fired.push([s.preset, s.at, s.scale]),
      () => {}
    )
    pool.fire(shot, 0, 0)
    for (let i = 0; i < 12; i++) pool.move(i * 0.05, 0.05)
    expect(fired.filter((s) => s[0] === 'burst')).toEqual([
      ['burst', 0, 0.75],
      ['burst', 0.1, 0.75],
      ['burst', 0.25, 0.75]
    ])
    expect(fired.filter((s) => s[0] === 'beam')).toEqual([
      ['beam', 0, 13],
      ['beam', 0.1, 13]
    ])
    d.gear[0]!.attr.bulletPrefabIdx = 2
    expect(shots(createFireControl(d, picks, panel), 0.05)[0]).toMatchObject({
      bullet: 'base',
      blast: 0
    })
  })
  it('consumes a single OnHit or OnLifeEnd trigger even when both occur on the same frame', () => {
    const d = fixture()
    const q = d.presets[2]!.queues[0]!
    q.child = { ...q.child!, limit: 1, ignore: false }
    d.presets[3]!.queues = [queue({ count: 1 })]
    const s = shots(createFireControl(d, picks, panel), 0.05).find((s) => s.slot === 'missile')!
    const hits: string[] = []
    const pool = projectiles(
      () => 0,
      1,
      [{ x: 0, z: 0.2, hp: 9, hw: 0.1, hd: 0.1 }],
      (_, s) => hits.push(s.preset),
      () => {}
    )
    pool.fire(s, 0, 0)
    for (let i = 0; i < 12; i++) pool.move(i * 0.05, 0.05)
    expect(hits).toEqual(['missile', 'burst'])
  })
  it('keeps a stationary secondary DOT local to its collider instead of hitting distant targets', () => {
    const d = fixture(),
      q = d.presets[2]!.queues[0]!
    q.child = { ...q.child!, limit: 1, ignore: false, inherent: { dot: 1, dotCooldown: 0.2 } }
    const burst = d.presets[3]!
    burst.start = 0
    burst.queues = [queue({ count: 1, speed: 0, life: 0.6, radius: 0.5 })]
    validateIntlWeapons(d)
    const s = shots(createFireControl(d, picks, panel), 0.05).find((s) => s.slot === 'missile')!
    const hits: number[] = []
    const pool = projectiles(
      () => 0,
      1,
      [0.2, 3].map((z) => ({ x: 0, z, hp: 9, hw: 0.1, hd: 0.1 })),
      (t, s) => {
        if (s.preset === 'burst') hits.push(t.z)
      },
      () => {}
    )
    pool.fire(s, 0, 0)
    for (let i = 0; i < 20; i++) pool.move(i * 0.05, 0.05)
    expect(hits).toEqual([0.2, 0.2, 0.2])
  })
})

describe('INTL fighter extras', () => {
  it('unlocks a following escort at its threshold without replacing the fighter emitter', () => {
    const d = fixture(),
      f = d.fighters[0]!
    f.preset = 'transform'
    f.pet = {
      hornet: false,
      anchors: [{ x: -0.53, z: -0.24 }],
      levels: [{ star: 8, count: 1, duration: 3, interval: 18, atk: 0 }],
      follow: { preset: 'main', speed: 12.15, attr: { damageByCardCount: 1 } }
    }
    validateIntlWeapons(d)
    const selected = (star: number) =>
      shots(createFireControl(d, picks, { ...panel, fighterStar: star }), 18.1).filter(
        (s) => s.slot === 'fighter'
      )
    expect(selected(7).every((s) => s.preset === 'transform')).toBe(true)
    const scheduled = selected(8)
    expect(scheduled.some((s) => s.preset === 'transform')).toBe(true)
    const escort = scheduled.filter((s) => s.preset === 'main')
    expect(escort).toHaveLength(16)
    expect(escort[0]).toMatchObject({ origin: { x: -0.53, z: -0.24 }, byCards: true, at: 0 })
    expect(escort.at(-1)!.at).toBe(18)
  })
  it('keeps Hornets in the cabin without a target, tracks a live target and recalls them after one idle second', () => {
    const d = fixture(),
      f = d.fighters[0]!
    f.part = 13
    f.preset = 'main'
    f.pet = {
      hornet: true,
      anchors: [
        { x: -0.5, z: 0 },
        { x: 0.5, z: 0 }
      ],
      levels: [{ star: 0, count: 2, atk: 80, duration: 0, interval: 0 }]
    }
    validateIntlWeapons(d)
    const c = createFireControl(d, picks, panel)
    const out: IntlShot[] = []
    for (let i = 0; i < 150; i++)
      c.advance(
        (i + 1) / 30,
        (s) => {
          if (s.slot === 'fighter') out.push(s)
        },
        {
          x: 0,
          z: 0,
          target: i >= 30 && i < 90 ? { x: 0, z: 3 } : undefined,
          dt: 1 / 30
        }
      )
    expect(out.length).toBeGreaterThan(10)
    expect(out[0]!.at).toBeGreaterThan(1)
    expect(out[0]!.origin!.x).toBeLessThan(0)
    expect(out[1]!.origin!.x).toBeGreaterThan(0)
    expect(out[0]!.atk).toBeCloseTo((250 + 80) * 1.15)
    expect(out.at(-1)!.at).toBeLessThan(4.1)
    expect(out.at(-1)!.at).toBeGreaterThan(3)
  })
  it('allows overlapping summon lifetimes after a star upgrade, preserving each spawn position', () => {
    const d = fixture(),
      f = d.fighters[0]!
    f.part = 13
    f.preset = 'main'
    f.attr = { petCount: 1, petSpawnInt: 12 }
    f.pet = {
      hornet: false,
      anchors: [
        { x: -0.15, z: 0.7 },
        { x: 0.15, z: 0.7 }
      ],
      levels: [
        { star: 0, count: 1, atk: 0, duration: 5, interval: 12 },
        { star: 20, count: 2, atk: 0, duration: 10, interval: 6 }
      ]
    }
    validateIntlWeapons(d)
    const c = createFireControl(d, picks, { ...panel, fighterStar: 20 })
    c.advance(6, () => {}, { x: 1, z: 0 })
    const out: IntlShot[] = []
    c.advance(
      6.1,
      (s) => {
        if (s.slot === 'fighter') out.push(s)
      },
      { x: 2, z: 0 }
    )
    expect(out.map((s) => s.origin!.x).sort((a, b) => a - b)).toEqual([0.85, 1.15, 1.85, 2.15])
    expect(() => createFireControl(d, picks, { ...panel, fighterStar: 21 })).toThrow(/star/)
  })
  it('uses the rotating capsule during a full suit transform and requires reentry for a second hit', () => {
    const d = fixture(),
      suit = d.fighters[0]!.suit!
    suit.preset = ''
    suit.blade = {
      unit: 'Chain_blade',
      count: 3,
      speed: 600,
      radius: 0.13,
      span: 0.39,
      center: { x: -1.05, z: -0.05 },
      renew: 1
    }
    validateIntlWeapons(d)
    const c = createFireControl(d, picks, { ...panel, transformCD: 2, transformDuration: 1 })
    const blades = shots(c, 2.01).filter((s) => s.blade)
    expect(blades.map((s) => s.blade?.angle)).toEqual([0, 120, 240])
    const hits: number[] = []
    const pool = projectiles(
      () => 0,
      1,
      [{ x: -1.05, z: 0, hp: 9, hw: 0.01, hd: 0.01 }],
      (_, s) => hits.push(s.scale),
      () => {}
    )
    pool.fire(blades[0]!, 0, 0)
    for (let frame = 0; frame < 66; frame++) pool.move(2 + frame / 60, 1 / 60)
    expect(hits).toEqual([1, 1])
    expect(pool.points(3.1)).toEqual([])
  })
})
