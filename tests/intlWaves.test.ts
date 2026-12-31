import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { compileIntlWaves } from '../scripts/lib/intlWaves'
import {
  dependentPart,
  waveDropParts,
  pickIntlWave,
  validateIntlCampaign,
  positionAt,
  partPositionAt,
  type IntlCampaign
} from '../src/shared/gameAssets/intl/waves'

/** Tiny synthetic two-phase fixture. No real game files or local paths required. */
function fixture(unsafeName = false, probe?: 'valid' | 'stale', dependent = false) {
  const previous = process.env.INTL_STATIC_BOUNDS
  const temp = mkdtempSync(join(tmpdir(), 'intl-stages-'))
  const base = join(temp, 'Assets', 'BundleAssets')
  const tables: Record<string, Record<string, unknown>[]> = {
    stage_config: [
      {
        id: '10001',
        waveId: [501, 502],
        waveCount: 2,
        recommendCombatPower: 80,
        powerImpactThreshold: [25]
      },
      { id: 90001 }
    ],
    stage_wave_config: [
      {
        id: '501',
        unitsLevel: 6,
        waveType: 0,
        finishWay: 0,
        finishDelay: 3,
        batchTriggerWeight: [
          { group: 1, weight: 1 },
          { group: 2, weight: 3 }
        ],
        batchTrigger: [
          { groupID: 301, weightGroup: 1, time: 0 },
          { groupID: 302, weightGroup: 2, time: 0 },
          { groupID: 888, weightGroup: 3, time: 0 }
        ],
        eBatchTriggerWeight: [{ group: 1, weight: 1 }],
        eBatchTrigger: [{ groupID: 303, weightGroup: 1, time: 0 }]
      },
      { id: '502', unitsLevel: 7, waveType: 3, finishWay: 0 }
    ],
    batch_group_config: [
      { id: 301, batchIDs: [71, 72], batchTime: [1, 0], batchAttributes: [{ bulletNumP: 1 }, {}] },
      { id: 302, batchIDs: [72], batchTime: [0] },
      { id: 303, batchIDs: [73], batchTime: [2], batchTypes: [2] }
    ],
    batch_factory: [
      {
        id: 71,
        unitBranches: [2, 3],
        unitName: unsafeName ? '../outside' : 'Test',
        unitAI: 9,
        pathRes: 'Straight',
        unitDuring: -1,
        unitCount: 2,
        interval: 0.5,
        unitReentryTime: 2,
        elementType: 1,
        atkElementType: 2
      },
      {
        id: 72,
        unitName: 'Test',
        unitAI: 9,
        unitDuring: -1,
        unitCount: 1,
        interval: 0,
        unitReentryTime: 0,
        elementType: 2,
        atkElementType: 0,
        singletonId: 99
      }
    ],
    unit_ai: [{ id: 9, walkCD: [0, 0], walkPathRes: 'Straight', walkType: 2 }],
    virus_batch: [{ id: 73, spawnSource: 99, elementType: 2, nodeId: 80 }],
    virus_relation: [
      { id: 80, unitName: 'Test', hpRatio: 1, atkRatio: 1, children: [81, 81] },
      { id: 81, unitName: 'Test', hpRatio: 0.25, atkRatio: 1 }
    ],
    entity_property_levels: [
      { id: 21, levelValue: 6, hpMAX: 80, atk: 3, def: 4 },
      { id: 21, levelValue: 6, hpMAX: 50, atk: 1, def: 1 }
    ]
  }
  try {
    for (const dir of ['BattleUnits', 'DanmakuData', 'PathData'])
      mkdirSync(join(base, dir), { recursive: true })
    writeFileSync(
      join(base, 'PathData', 'Straight.asset'),
      `    points:
    - {x: 0, y: 0, z: 9}
    - {x: 0, y: 0, z: 8}
    - {x: 0, y: 0, z: 7}
    - {x: 0, y: 0, z: 6}
    isClosed: 0
`
    )
    const guid = 'abc1'.repeat(8)
    writeFileSync(join(base, 'DanmakuData', 'Pair.asset.meta'), 'guid: ' + guid + '\n')
    const queue = `  - m_emitParam:
      m_bulletNum: 2
      m_bulletSpeed: 3
      m_angle: 0
      m_betweenDelay: 0.5
      m_multiWay: 1
      m_wayNum: 3
      m_betweenAngle: 8
      m_aimTarget: 1
      m_aimingPlayer: 1
    m_afterDelay: 2
`
    writeFileSync(
      join(base, 'DanmakuData', 'Pair.asset'),
      `  m_atkAddition: 0.5
  m_startDelay: 1
  m_loop: 1
  m_emitterQueues:
` +
        queue +
        queue
    )
    writeFileSync(
      join(base, 'BattleUnits', 'Test.prefab'),
      `--- !u!114 &13
MonoBehaviour:
  m_GameObject: {fileID: 1}
  m_MoveSpeed: 1
  m_UnitSteps:
  - m_Name: A
    m_Entities:
    - {fileID: 9007199254740993}
${dependent ? '    - {fileID: 911}\n' : ''}  - m_Name: B
    m_Entities:
    - {fileID: 9007199254740992}
--- !u!114 &9007199254740992
MonoBehaviour:
  m_GameObject: {fileID: 2}
  m_PropertyId: 22
  m_Crashable: 0
  m_SelfDestruct: 1
  m_SelfDestructDuration: 3
  m_EmittingSysList: []
--- !u!114 &911
MonoBehaviour:
  m_GameObject: {fileID: 12}
  m_PropertyId: 21
  m_Crashable: 0
  m_EmittingSysList: []
--- !u!114 &912
MonoBehaviour:
  m_GameObject: {fileID: 12}
  m_Enabled: 1
  m_DestroyWay: 1
  m_OtherBattleEntities:
  - {fileID: 9007199254740993}
--- !u!114 &9007199254740993
MonoBehaviour:
  m_GameObject: {fileID: 1}
  m_PropertyId: 21
  m_Crashable: 1
  m_EmittingSysList:
  - {fileID: 88}
--- !u!114 &88
MonoBehaviour:
  m_preset: {fileID: 11400000, guid: ${guid}, type: 2}
--- !u!4 &3
Transform:
  m_GameObject: {fileID: 1}
  m_LocalPosition: {x: 0, y: 0, z: 0}
  m_LocalScale: {x: 2, y: 1, z: 1}
--- !u!65 &4
BoxCollider:
  m_GameObject: {fileID: 1}
  m_Enabled: 1
  m_Size: {x: 0.2, y: 0.1, z: 0.2}
  m_Center: {x: 0, y: 0, z: 0}
`
    )
    if (probe) {
      const file = join(base, 'BattleUnits', 'Test.prefab')
      const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex')
      const bounds = join(temp, 'static-bounds.json')
      writeFileSync(
        bounds,
        JSON.stringify({
          schema: 'intl-static@1',
          entries: [
            {
              name: 'Test',
              sha256: probe === 'valid' ? sha256 : 'stale',
              parts: [
                { id: 21, bounds: [0, 0, 0, 9, 9] },
                { id: 22, bounds: [0, 0, 0, 0.25, 0.5] }
              ]
            }
          ]
        })
      )
      process.env.INTL_STATIC_BOUNDS = bounds
    } else delete process.env.INTL_STATIC_BOUNDS
    const c = compileIntlWaves(temp, (n) => tables[n]!)
    const w = c.stages[0]!.waves[0]!
    return { c, w }
  } finally {
    if (previous === undefined) delete process.env.INTL_STATIC_BOUNDS
    else process.env.INTL_STATIC_BOUNDS = previous
    rmSync(temp, { recursive: true, force: true })
  }
}

describe('INTL campaign import and deterministic schedule', () => {
  it('distributes loot in batch order, without enhanced units or virus trees', () => {
    const { c, w } = fixture()
    c.groups[301] = [
      [72, 1.2],
      [71, 1],
      [73, 0.1]
    ]
    c.groups[303] = [[72, 1.3]]
    const pending = pickIntlWave(c, w, () => 0)
    expect(pending.map((u) => u.batch)).toEqual([73, 71, 72, 72, 71])
    expect(pending.map((u) => u.dropOrder)).toEqual([undefined, 0, 2, undefined, 1])
    const eligible = waveDropParts(pending)
    expect(eligible).toHaveLength(6)
    expect(eligible[2]).toBe(pending[4]!.parts[0])
    expect(eligible[4]).toBe(pending[2]!.parts[0])
  })
  it('resolves dependent emitters by exact step-local object reference despite a shared property ID', () => {
    const { c, w } = fixture(false, 'valid', true)
    const unit = pickIntlWave(c, w, () => 0)[1]!
    expect(unit.branches).toEqual([2, 3])
    const targets = unit.parts
      .filter((p) => p.step === 0)
      .map((source) => ({ source, hp: source.hp }))
    expect(targets[1]!.source.destroyAfter).toEqual([0])
    expect(targets[1]!.source.bounds).toBeUndefined()
    expect(dependentPart(targets)).toBeUndefined()
    targets[0]!.hp = 0
    expect(dependentPart(targets)).toBe(targets[1])
    targets[1]!.hp = -1
    expect(dependentPart(targets)).toBeUndefined()
    c.units.Test![1]!.destroyAfter = [1]
    expect(() => validateIntlCampaign(c)).toThrow(/destroy dependencies/)
  })
  it('uses a matching local probe only for absent transforms and rejects stale geometry', () => {
    const { c } = fixture(false, 'valid')
    expect(c.units.Test![0]!.bounds).toEqual([0, 0, 0, 0.2, 0.1])
    expect(c.units.Test![1]!).toMatchObject({ unityBounds: true, bounds: [0, 0, 0, 0.25, 0.5] })
    expect(() => fixture(false, 'stale')).toThrow(/stale collider probe/)
  })
  it('uses reachable weighted triggers, handles real batch timing and surprise waves', () => {
    const { c, w } = fixture()
    expect(c.stages).toHaveLength(1)
    expect(c.stages[0]).toMatchObject({ id: 10001, power: 80, threshold: 25 })
    expect(w.delay).toBe(3)
    expect(w.choices).toEqual([
      [1, 301],
      [3, 302]
    ])
    expect(pickIntlWave(c, w, () => 0.249).map((u) => [u.batch, u.at])).toEqual([
      [72, 0],
      [71, 1],
      [71, 1.5],
      [73, 2]
    ])
    expect(pickIntlWave(c, w, () => 0.25, false).map((u) => u.batch)).toEqual([72])
    expect(pickIntlWave(c, c.stages[0]!.waves[1]!, () => 0)).toEqual([])
    expect(() => pickIntlWave(c, w, () => 1)).toThrow(/random/)
  })
  it('preserves long prefab references, phase order, explicit fallback and fire queues', () => {
    const { c, w } = fixture()
    const unit = pickIntlWave(c, w, () => 0)[1]!
    expect(unit.attackElement).toBe(2)
    expect(unit.parts.map((p) => p.id)).toEqual([21, 22])
    expect(unit.parts[0]).toMatchObject({ step: 0, hp: 80, atk: 3, def: 4, crash: true })
    expect(unit.parts[1]).toMatchObject({
      step: 1,
      hp: 999,
      atk: 1,
      def: 0,
      fallback: true,
      selfDestruct: 3
    })
    expect(w.gap).toContain('22')
    const q = unit.parts[0]!.shots
    expect(q.map((s) => s.start)).toEqual([1, 3])
    expect(q[0]).toMatchObject({
      aim: true,
      speed: 3,
      count: 4,
      ways: 3,
      spread: 8,
      interval: 0.5,
      cycle: 4,
      multiplier: 0.5
    })
    q[0]!.count = 17
    expect(pickIntlWave(c, w, () => 0)[1]!.parts[0]!.shots[0]!.count).toBe(4)
  })
  it('attaches secondary enemies by parent death and the controlling singleton', () => {
    const { c, w } = fixture()
    const [source, root] = pickIntlWave(c, w, () => 0.75)
    expect(root!.source).toBe(source!.singleton)
    expect(root!.children?.map((child) => [child.at, child.parts[0]!.hp, child.source])).toEqual([
      [0, 20, undefined],
      [0, 20, undefined]
    ])
  })
  it('projects collider envelopes, waits offscreen on reentry and holds stopped patrols', () => {
    const { c, w } = fixture()
    const [anchor, path] = pickIntlWave(c, w, () => 0)
    expect(positionAt(path!, 1)).toEqual({ x: 0, z: 8 })
    expect(positionAt(path!, 4)).toBeUndefined()
    expect(positionAt(path!, 5)).toEqual({ x: 0, z: 9 })
    expect(positionAt(anchor!, 20)).toEqual({ x: 0, z: 6 })
    expect(partPositionAt(path!, path!.parts[0]!, 1)).toEqual({
      x: 0,
      z: 8,
      halfWidth: 0.2,
      halfDepth: 0.1
    })
    expect(partPositionAt(path!, path!.parts[1]!, 1)).toBeUndefined()
    const motion = anchor!.motion!
    motion.mode = 0
    expect(positionAt(anchor!, 4)).toEqual({ x: 0, z: 8 })
    motion.mode = 1
    expect(positionAt(anchor!, 4)).toEqual({ x: 0, z: 7 })
  })
  it('rejects path escapes, missing links, invalid clocks and excessive expansion', () => {
    expect(() => fixture(true)).toThrow(/unsafe asset/)
    const { c } = fixture()
    validateIntlCampaign(JSON.parse(JSON.stringify(c)))
    function reject(change: (v: IntlCampaign) => void) {
      const v = structuredClone(c)
      change(v)
      expect(() => validateIntlCampaign(v)).toThrow(/INTL/)
    }
    reject((v) => {
      delete v.stats['6/21']
    })
    reject((v) => {
      v.batches[71]!.branches = [100]
    })
    reject((v) => {
      v.batches[71]!.count = 1000
    })
    reject((v) => {
      v.groups[301]![0]![1] = NaN
    })
    reject((v) => {
      v.units.Test![0]!.shots[0]!.cycle = 0.000001
    })
    reject((v) => {
      v.units.Test![0]!.bounds![3] = -1
    })
    reject((v) => {
      v.paths!.Straight![1]![0] = 0
    })
    reject((v) => {
      const t = v.batches[73]!.split!
      t.children.push(t)
    })
  })
})
