import { describe, expect, it } from 'vitest'
import { readGroundHull, readScrollCurves, resolveShipGun } from '../scripts/lib/intlGround'
import {
  createGround,
  scrollMap,
  validateGround,
  type IntlGround
} from '../src/shared/gameAssets/intl/ground'
import { partPositionAt, positionAt, type IntlWave } from '../src/shared/gameAssets/intl/waves'

function sample(): IntlGround {
  return {
    speed: 0.8,
    scenes: {
      Field: {
        y: -10,
        tiles: [
          {
            role: 'init',
            name: 'tile',
            weight: 1,
            size: 40,
            offset: 0,
            places: [
              { id: 1, point: [0, -10, 5] },
              {
                id: 2,
                point: [0, -10, 22],
                path: [
                  [0, -1, -10, 22],
                  [2, 1, -10, 22]
                ]
              },
              { id: 3, point: [2, -10, 25] }
            ]
          }
        ]
      }
    },
    stages: {
      10001: {
        scene: 'Field',
        boss: false,
        reset: false,
        groups: { tile: { 4: { 1: 11, 2: 11, 3: 12 } } }
      }
    },
    waves: {
      1: {
        forbid: 60,
        weights: [
          [999, 5],
          [1, 4]
        ],
        local: [{ v: 100, mt: 1, p: 0.2 }]
      },
      2: { forbid: 60, weights: [], local: [] }
    },
    units: { tank: [{ id: 11, step: 0, crash: false, bounds: [0, 0, 0, 0.5, 0.5], shots: [] }] },
    stats: { '10/11': [300, 20, 4], '20/11': [500, 35, 6] },
    batches: {
      11: { name: 'tank', element: 2, speed: 1 },
      12: { name: 'tank', element: 1, speed: 0 }
    },
    drops: { 100: { min: 1, drop: [100, 100, 1, 1, 1, 0] } },
    coverage: { waves: 2, surprise: 0, events: 0, parkour: 0, unmatched: 0 }
  }
}
const first: IntlWave = { id: 1, level: 10, type: 0, delay: 0, choices: [], enhanced: [] }
const next: IntlWave = { ...first, id: 2, level: 20 }
const advance = (g: ReturnType<typeof createGround>, seconds: number) =>
  Array.from({ length: seconds * 30 }, () => g.tick(1 / 30)).flat()

describe('INTL campaign ground', () => {
  it('reads a shared container at its source tile mileage, avoiding phantom spawns on the referring tile', () => {
    const d = sample()
    const tiles = d.scenes.Field!.tiles
    tiles.push({ ...tiles[0]!, role: 'normal', name: 'shared', sharedPlaces: 'tile' })
    d.stages[10001]!.groups = { shared: { 4: { 3: 12 } } }
    validateGround(d)
    const g = createGround(d, 10001, () => 0.95)
    g.enter(first)
    // The host marker has already scrolled below the top edge when tile 2 is added.
    expect(advance(g, 30)).toHaveLength(0)
    expect(g.state().tiles).toContain('shared')
    expect(g.state().queued).toBe(0)
    tiles[1]!.sharedPlaces = 'missing'
    expect(() => validateGround(d)).toThrow(/shared placements/)
  })
  it('separates the disabled viewport hull from physical damage colliders, respecting parent transforms', () => {
    const prefab = [
      '  m_BoundsCollider: {fileID: 99}',
      '--- !u!65 &99',
      'BoxCollider:',
      '  m_GameObject: {fileID: 31}',
      '  m_Enabled: 0',
      '  m_Size: {x: 2, y: 1, z: 6}',
      '  m_Center: {x: 0, y: 0.4, z: 1}',
      '--- !u!4 &32',
      'Transform:',
      '  m_GameObject: {fileID: 31}',
      '  m_Father: {fileID: 20}',
      '  m_LocalPosition: {x: 1, y: -1, z: 0}',
      '  m_LocalScale: {x: 2, y: 1, z: 2}',
      '  m_LocalRotation: {x: 0, y: 0, z: 0, w: 1}',
      '--- !u!4 &20',
      'Transform:',
      '  m_GameObject: {fileID: 12}',
      '  m_Father: {fileID: 0}'
    ].join('\n')
    expect(readGroundHull(prefab)).toEqual([
      [-1, -1, -4],
      [-1, -1, 8],
      [3, -1, -4],
      [3, -1, 8]
    ])
    expect(() => readGroundHull(prefab.replace('!u!65 &99', '!u!65 &7'))).toThrow(/bounds/)
  })
  it('uses the authored hull to launch earlier and remove later while rotating actual damage bounds', () => {
    const d = sample()
    const place = d.scenes.Field!.tiles[0]!.places[2]!
    place.pose = [0.5, 1, 0.25, Math.PI / 2]
    const b = d.batches[12]!
    b.branches = [2, 5]
    b.hull = [
      [-4, 0, -1],
      [-4, 0, 1],
      [4, 0, -1],
      [4, 0, 1]
    ]
    validateGround(d)
    const g = createGround(d, 10001, () => 0)
    g.enter(first)
    const ship = advance(g, 6).find((u) => u.batch === 12)!
    expect(ship.branches).toEqual([2, 5])
    expect(ship.at).toBeLessThan(6)
    expect(ship.travel).toBeGreaterThan(31)
    const box = partPositionAt(ship, ship.parts[0]!, 0)!
    expect(box.halfWidth).toBeCloseTo((0.125 * 8.85) / 18.85)
    expect(box.halfDepth).toBeCloseTo((0.25 * 8.85) / 18.85)
    expect(positionAt(ship, 0)!.z).toBeGreaterThan(10)
    place.pose[0] = 0
    expect(() => validateGround(d)).toThrow(/pose/)
  })
  it('preserves path orientation after the Stop point while the entire tile still scrolls', () => {
    const d = sample()
    d.batches[11]!.orient = true
    d.units.tank![0]!.bounds = [0, 0, 1, 0.1, 0.4]
    const g = createGround(d, 10001, () => 0)
    g.enter(first)
    const unit = advance(g, 5)[0]!
    for (const t of [0, 1, 2, 5]) {
      const box = partPositionAt(unit, unit.parts[0]!, t)!
      expect(box.x - positionAt(unit, t)!.x).toBeCloseTo(8.85 / 18.85)
      expect(box.halfWidth).toBeCloseTo((0.4 * 8.85) / 18.85)
    }
  })
  it('steps both halves of the surprise transition and uses the player Z for boss tile entry', () => {
    const curve = (name: string, initial: number) =>
      '  ' +
      name +
      ':\n' +
      [0, 1]
        .map(
          (i) =>
            '    - serializedVersion: 3\n      time: ' +
            i +
            '\n      value: ' +
            (i ? 1 - initial : initial) +
            '\n      inSlope: 0\n      outSlope: 0\n      weightedMode: 0\n'
        )
        .join('') +
      '    m_PreInfinity: 2\n'
    const text = curve('accelSpeedCurve', 0) + curve('decelSpeedCurve', 1)
    const curves = readScrollCurves(text)
    expect(() => readScrollCurves(text.replace('weightedMode: 0', 'weightedMode: 1'))).toThrow(
      /keys/
    )
    const d = sample()
    d.curves = curves
    d.stages[10001]!.boss = true
    d.scenes.Field!.tiles.push({
      name: 'boss',
      role: 'enter',
      offset: 0,
      size: 40,
      weight: 1,
      places: []
    })
    validateGround(d)
    const a = createGround(d, 10001, () => 0)
    a.enter({ ...first, type: 3 })
    const before = scrollMap(curves, 0.8, 15, 3, 1 / 30, () => {})
    const after = scrollMap(curves, 0.8, 18, 0.8, 1 / 30, () => {})
    expect(a.state().transitionFrames).toBe(before.frames + after.frames)
    expect(a.state().mileage).toBeCloseTo(
      before.distance + after.distance - 18.85 * Math.tan(Math.PI / 72),
      3
    )
    const boss = (z: number) => {
      const g = createGround(d, 10001, () => 0)
      g.enter({ ...first, type: 2 }, undefined, z, 1 / 60)
      return g.state()
    }
    expect(boss(2).tiles).toContain('boss')
    expect(boss(2).mileage).toBeLessThan(boss(0).mileage)
    expect(() => scrollMap(curves, 0.8, 15, 3, 0, () => {})).toThrow(/transition/)
  })
  it('links stripped ship gun transforms by instance, retaining file IDs wider than JS integers', () => {
    const guid = 'a'.repeat(32)
    const source = [
      '--- !u!4 &9007199254740993',
      'Transform:',
      '  m_GameObject: {fileID: 9007199254740992}',
      '  m_Father: {fileID: 0}'
    ].join('\n')
    const prefab = [
      '--- !u!1001 &1',
      'PrefabInstance:',
      '  m_TransformParent: {fileID: 15}',
      ...['Position', 'Rotation', 'Scale'].flatMap((k) =>
        [...(k === 'Rotation' ? 'xyzw' : 'xyz')].flatMap((axis, i) => [
          '    - target: {fileID: 9007199254740993, guid: ' + guid + ', type: 3}',
          '      propertyPath: m_Local' + k + '.' + axis,
          '      value: ' + (i + 1)
        ])
      ),
      '  m_SourcePrefab: {fileID: 1, guid: ' + guid + ', type: 3}',
      '--- !u!1 &20 stripped',
      'GameObject:',
      '  m_CorrespondingSourceObject: {fileID: 9007199254740992, guid: ' + guid + ', type: 3}',
      '  m_PrefabInstance: {fileID: 1}',
      '--- !u!4 &21 stripped',
      'Transform:',
      '  m_CorrespondingSourceObject: {fileID: 9007199254740993, guid: ' + guid + ', type: 3}',
      '  m_PrefabInstance: {fileID: 1}'
    ].join('\n')
    const expanded = resolveShipGun(prefab, source, guid)
    expect(expanded).toContain('  m_GameObject: {fileID: 20}\n  m_Father: {fileID: 15}')
    expect(expanded).toContain('  m_LocalRotation: {x: 1, y: 2, z: 3, w: 4}')
    expect(() => resolveShipGun(prefab, source, 'b'.repeat(32))).toThrow(/gun instances/)
    expect(() =>
      resolveShipGun(prefab.replace('m_LocalRotation.w', 'other'), source, guid)
    ).toThrow()
  })
  it('trims unavailable groups and launches only when an off-screen placement scrolls into view', () => {
    const data = sample()
    validateGround(data)
    const g = createGround(data, 10001, () => 0)
    g.enter(first)
    expect(advance(g, 2)).toHaveLength(0)
    const list = advance(g, 3)
    expect(list).toHaveLength(1)
    const unit = list[0]!
    expect(g.has(unit)).toBe(true)
    expect(unit).toMatchObject({ group: 4, batch: 11, element: 2, counted: false, reentry: 0 })
    expect(unit.parts[0]).toMatchObject({ hp: 300, atk: 20, def: 4 })
    const start = positionAt(unit, 0)!,
      end = positionAt(unit, 2)!
    expect(start.z).toBeCloseTo(9.65, 1)
    expect(start.x).toBeCloseTo(-8.85 / 18.85)
    expect(end.x).toBeCloseTo(-start.x)
    expect(positionAt(unit, 3)!.x).toBeCloseTo(end.x)
    expect(positionAt(unit, 3)!.z).toBeLessThan(end.z)
    expect(partPositionAt(unit, unit.parts[0]!, 2)!.halfWidth).toBeCloseTo((0.5 * 8.85) / 18.85)
    expect(positionAt(unit, unit.travel)!.z).toBeCloseTo(-0.7913)
  })
  it('preserves prepared batch level across normal waves but clears it before bosses', () => {
    const g = createGround(sample(), 10001, () => 0)
    g.enter(first)
    advance(g, 4)
    g.enter(next)
    const rest = advance(g, 6)
    expect(rest.map((u) => [u.batch, u.parts[0]!.hp])).toEqual([[12, 300]])
    const boss = createGround(sample(), 10001, () => 0)
    boss.enter(first)
    boss.enter({ ...next, type: 1 })
    expect(advance(boss, 10)).toHaveLength(0)
  })
  it('honors the per-wave forbid timer, selectable empty groups and cabin pause', () => {
    const data = sample()
    data.waves[1]!.forbid = 2
    const cutoff = createGround(data, 10001, () => 0)
    cutoff.enter(first)
    expect(advance(cutoff, 10)).toHaveLength(0)
    data.waves[1]!.forbid = -1
    data.stages[10001]!.groups.tile![5] = {}
    const empty = createGround(data, 10001, () => 0)
    empty.enter(first)
    expect(advance(empty, 10)).toHaveLength(0)
    const cabin = createGround(sample(), 10001, () => 0)
    cabin.enter({ ...first, type: 3 })
    expect(advance(cabin, 10)).toHaveLength(0)
  })
  it('caps successful drops per wave, preserves supplied rules and separates empty server data from local estimates', () => {
    const rolls = [0.21, 0.2]
    const g = createGround(
      sample(),
      10001,
      () => 0,
      () => rolls.shift()!
    )
    g.enter(first)
    expect(g.roll()).toEqual([])
    expect(g.roll()).toEqual([[100, 100, 1, 1, 1, 0]])
    expect(g.roll()).toEqual([])
    g.enter(first, [])
    expect(g.roll()).toEqual([])
    const remote = [{ v: 100, p: 1, mt: 2 }]
    g.enter(next, remote)
    expect([g.roll(), g.roll(), g.roll()].map((a) => a.length)).toEqual([1, 1, 0])
    expect(remote[0]!.mt).toBe(2)
    expect(() => g.enter(first, [{ v: 100, p: 2, mt: 1 }])).toThrow(/drop rule/)
    expect(() => g.enter(first, [{ v: 9, p: 1, mt: 1 }])).toThrow(/drop rule/)
  })
  it('accepts legacy projects and rejects invalid links, nonmonotonic paths, unsafe IDs and unsupported events', () => {
    validateGround(undefined)
    const legacy = createGround(undefined, 10001, () => 0)
    legacy.enter(first)
    expect(legacy.tick(1 / 30)).toEqual([])
    const data = sample()
    data.stages[10001]!.groups.tile![4]![1] = 99
    expect(() => validateGround(data)).toThrow(/placement/)
    const route = sample()
    route.scenes.Field!.tiles[0]!.places[1]!.path![1]![0] = 0
    expect(() => validateGround(route)).toThrow(/vertex/)
    const bad = sample()
    bad.stages[10001]!.scene = '__proto__'
    expect(() => validateGround(bad)).toThrow(/stage/)
    const event = sample()
    event.coverage.events = 1
    expect(() => validateGround(event)).toThrow(/event/)
  })
})
