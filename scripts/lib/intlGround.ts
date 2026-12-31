import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { assets, branches, samplePath } from './intlWaves'
import type { FlightTables } from './flightNumerical'
import {
  validateGround,
  type GroundPlace,
  type GroundTile,
  type IntlGround
} from '../../src/shared/gameAssets/intl/ground'

type XYZ = [number, number, number]
type Row = Record<string, unknown>
function check(v: unknown, reason: string): asserts v {
  if (!v) throw Error('INTL ground import · ' + reason)
}
function num(v: unknown) {
  check(
    ((typeof v === 'string' && v.trim()) || typeof v === 'number') && Number.isFinite(Number(v)),
    'number'
  )
  return Number(v)
}
function name(v: unknown) {
  check(
    typeof v === 'string' && /^[a-zA-Z0-9_]{1,80}$/.test(v) && !Object.hasOwn(Object.prototype, v),
    'asset name'
  )
  return v
}
function arr(v: unknown): unknown[] {
  if (v == null) return []
  check(Array.isArray(v), 'list')
  return v
}
function field(s: string, k: string) {
  const m = new RegExp('^ +' + k + ': (.+)$', 'm').exec(s)
  check(m, k)
  return m[1]!
}
function ref(s: string, k: string) {
  const id = /^\{fileID: (-?\d+)\}/.exec(field(s, k))?.[1]
  check(id, k)
  return id
}
function vec(s: string, k: string): XYZ
function vec(s: string, k: string, n: 4): [number, number, number, number]
function vec(s: string, k: string, n = 3): number[] {
  const v = field(s, k)
    .slice(1, -1)
    .split(',')
    .map((a) => num(a.split(':')[1]))
  check(v.length === n && v.every((x) => Math.abs(x) < 100000), 'vector ' + k)
  return v
}
function transform(s: string) {
  const [tx, ty, tz] = vec(s, 'm_LocalPosition')
  const [sx, sy, sz] = vec(s, 'm_LocalScale')
  const [x, y, z, w] = vec(s, 'm_LocalRotation', 4)
  return ([u, v, r]: XYZ): XYZ => {
    const a = u * sx,
      b = v * sy,
      c = r * sz
    const l = 2 * (y * c - z * b),
      m = 2 * (z * a - x * c),
      n = 2 * (x * b - y * a)
    return [
      tx + a + w * l + y * n - z * m,
      ty + b + w * m + z * l - x * n,
      tz + c + w * n + x * m - y * l
    ]
  }
}

/** Read the two unweighted Hermite keys used by BackgroundManager.UpdateSpeed.
 * Reject changed key layouts instead of interpreting them as linear curves. */
export function readScrollCurves(text: string) {
  function curve(key: string, first: number): [number, number] {
    const block = text.split('  ' + key + ':\n')[1]?.split('    m_PreInfinity:')[0]
    check(block, key)
    const keys = block.split('    - serializedVersion: 3\n').slice(1)
    check(
      keys.length === 2 &&
        keys.every(
          (k, i) =>
            num(field(k, 'time')) === i &&
            num(field(k, 'value')) === (i ? 1 - first : first) &&
            num(field(k, 'weightedMode')) === 0
        ),
      key + ' keys'
    )
    return [num(field(keys[0]!, 'outSlope')), num(field(keys[1]!, 'inSlope'))]
  }
  return { accel: curve('accelSpeedCurve', 0), decel: curve('decelSpeedCurve', 1) }
}

/** BattleUnitBase.GetBounds uses the four XZ corners of an explicitly linked
 * disabled BoxCollider. These corners affect entry/removal, never damage. */
export function readGroundHull(prefab: string): XYZ[] | undefined {
  const link = /^  m_BoundsCollider: \{fileID: (-?\d+)\}/m.exec(prefab)?.[1]
  if (!link || link === '0') return
  const blocks = new Map<string, string>(),
    owners = new Map<string, string>()
  for (const m of prefab.matchAll(/^--- !u!(4|65) &(-?\d+)\n([\s\S]*?)(?=^--- |(?![\s\S]))/gm)) {
    blocks.set(m[2]!, m[3]!)
    if (m[1] === '4') owners.set(ref(m[3]!, 'm_GameObject'), m[2]!)
  }
  const box = blocks.get(link)
  check(box?.startsWith('BoxCollider:'), 'unit bounds')
  const [x, , z] = vec(box!, 'm_Center'),
    [w, , d] = vec(box!, 'm_Size')
  let id = owners.get(ref(box!, 'm_GameObject'))
  const chain: ReturnType<typeof transform>[] = []
  while (true) {
    const body = id && blocks.get(id)
    check(body && chain.length < 48, 'unit hull transform')
    id = ref(body, 'm_Father')
    if (id === '0') break
    chain.push(transform(body))
  }
  const corners: XYZ[] = []
  for (const u of [x - w / 2, x + w / 2])
    for (const v of [z - d / 2, z + d / 2])
      corners.push(chain.reduce<XYZ>((p, fn) => fn(p), [u, 0, v]))
  return corners
}

/** Read scene-local IDs as strings. Unity fileIDs often exceed Number.MAX_SAFE_INTEGER.
 * There is no external prefab traversal, symlink following or execution of game code. */
function sceneData(text: string, crossTile: WeakSet<GroundPlace>) {
  const go = new Map<string, string>(),
    transforms = new Map<string, string>(),
    owner = new Map<string, string>()
  const mono = new Map<string, string>()
  for (const m of text.matchAll(/^--- !u!(1|4|114) &(-?\d+)\n([\s\S]*?)(?=^--- |(?![\s\S]))/gm)) {
    const id = m[2]!,
      body = m[3]!
    if (m[1] === '1') go.set(id, body)
    else if (m[1] === '4') {
      transforms.set(id, body)
      owner.set(ref(body, 'm_GameObject'), id)
    } else if (/^(?:  isInitTile:|  m_PlaceId:|    _bezierPath:)/m.test(body)) mono.set(id, body)
  }
  const tileById = new Map<string, GroundTile>()
  const containers = new Map<string, string>()
  let root = ''
  for (const body of mono.values()) {
    if (!body.includes('isInitTile:')) continue
    const obj = ref(body, 'm_GameObject'),
      id = owner.get(obj)!
    const parent = ref(transforms.get(id)!, 'm_Father')
    check(!root || root === parent, 'tile parent')
    root = parent
    const role = num(field(body, 'isInitTile'))
      ? 'init'
      : num(field(body, 'isBossEnterTile'))
        ? 'enter'
        : num(field(body, 'isBossLoopTile'))
          ? 'loop'
          : 'normal'
    const tile: GroundTile = {
      role,
      name: name(field(go.get(obj)!, 'm_Name')),
      size: num(field(body, 'tileSize')),
      offset: num(field(body, 'tileOffset')),
      weight: num(field(body, 'randomWeight')),
      places: []
    }
    tileById.set(id, tile)
    containers.set(id, ref(body, 'unitPlacesCont'))
  }
  const base = transforms.get(root)
  check(base, 'tile root')
  const y = vec(base, 'm_LocalPosition')[1]
  const tiles = [...base.matchAll(/^  - \{fileID: (-?\d+)\}$/gm)].flatMap(
    (m) => tileById.get(m[1]!) ?? []
  )
  check(tiles.length === tileById.size, 'tile hierarchy')
  const cache = new Map<string, ReturnType<typeof transform>>()
  const order = new WeakMap<GroundPlace, string>()
  const sibling = new Map<string, string>()
  for (const transform of transforms.values()) {
    const children = /^  m_Children: *\n((?:  - \{fileID: -?\d+\}\n)+)/m.exec(transform)?.[1]
    if (!children) continue
    let index = 0
    for (const child of children.matchAll(/fileID: (-?\d+)/g))
      sibling.set(child[1]!, String(index++).padStart(6, '0'))
  }
  function locate(body: string) {
    let id = owner.get(ref(body, 'm_GameObject'))!
    const chain: string[] = []
    while (!tileById.has(id)) {
      const block = transforms.get(id)
      check(block && chain.length < 48, 'place transform')
      chain.push(id)
      if (!cache.has(id)) cache.set(id, transform(block))
      id = ref(block, 'm_Father')
    }
    // BackgroundManager.AddTile replaces the tile's authored translation
    // with its cumulative mileage. Retain all child transforms below it.
    return {
      tile: tileById.get(id)!,
      local: transforms.get(chain[0]!)!,
      // GetComponentsInChildren(true) walks the hierarchy, not the YAML file IDs.
      order: [...chain]
        .reverse()
        .map((t) => {
          check(sibling.has(t), 'place hierarchy')
          return sibling.get(t)!
        })
        .join('/'),
      underContainer: chain.includes(containers.get(id)!),
      point: (pt: XYZ): XYZ => {
        const [x, h, z] = chain.reduce((p, t) => cache.get(t)!(p), pt)
        return [x, h + y, z]
      }
    }
  }
  for (const body of mono.values()) {
    if (!body.includes('m_PlaceId:')) continue
    const pos = locate(body)
    if (!pos.underContainer) continue
    const place: GroundPlace = { id: num(field(body, 'm_PlaceId')), point: pos.point([0, 0, 0]) }
    order.set(place, pos.order)
    const [x, y, z] = place.point
    const front = pos.point([0, 0, 1])
    const yaw = Math.atan2(front[0] - x, front[2] - z)
    const scale = vec(pos.local, 'm_LocalScale')
    if (num(field(body, 'm_BattleUnitParent'))) {
      // Parent placements use unit local scale one and inherit the entire chain.
      for (let i = 0; i < 3; i++) {
        const axis: XYZ = [0, 0, 0]
        axis[i] = 1
        const p = pos.point(axis)
        scale[i] = Math.hypot(p[0] - x, p[1] - y, p[2] - z)
      }
    }
    if (yaw || scale.some((s) => s !== 1)) place.pose = [...scale, yaw]
    const refs = [...body.matchAll(/^    - \{fileID: (-?\d+)\}$/gm)]
      .map((m) => m[1]!)
      .filter((s) => s !== '0')
    check(refs.length <= 1, 'multiple ground routes')
    if (refs.length) {
      const source = mono.get(refs[0]!)
      check(
        source &&
          num(field(source, 'isClosed')) === 0 &&
          num(field(source, 'isReverse')) === 0 &&
          num(field(source, 'vertexPathMaxAngleError')) === 0.3 &&
          num(field(source, 'vertexPathMinVertexSpacing')) === 0.01,
        'path settings'
      )
      const origin = locate(source)
      // A cross-tile path is serialized on a turret-only placement in INTL.
      // Keep it out of the motion catalog unless a moving batch needs it.
      if (origin.tile !== pos.tile) {
        crossTile.add(place)
        pos.tile.places.push(place)
        continue
      }
      const points = [
        ...source.matchAll(/^      - \{x: ([-+eE.\d]+), y: ([-+eE.\d]+), z: ([-+eE.\d]+)\}$/gm)
      ].map((m) => m.slice(1).map(num) as XYZ)
      check(
        points.length >= 4 &&
          points.length <= 100 &&
          points.length % 3 === 1 &&
          points.every((p) => p.every((a) => Math.abs(a) <= 200)),
        'path points'
      )
      const route = samplePath(points)
      if (route.length > 1)
        place.path = route.map(([d, x, h, z]) => [d, ...origin.point([x, h, z])])
    }
    pos.tile.places.push(place)
  }
  for (const tile of tiles)
    tile.places.sort((a, b) =>
      order.get(a)! < order.get(b)! ? -1 : order.get(a)! > order.get(b)! ? 1 : 0
    )
  // BackgroundTile.GetUnitPlaces() walks the serialized Transform reference,
  // which is not necessarily below this tile. Desert14.sky04 points to sky01.
  // Do not bind the 22 unreferenced markers parented below sky04 instead.
  for (const [tileId, container] of containers) {
    if (container === '0') continue
    let id = container
    for (let depth = 0; !tileById.has(id); depth++) {
      const node = transforms.get(id)
      check(node && depth < 48, 'place container hierarchy')
      id = ref(node, 'm_Father')
    }
    if (id === tileId) continue
    const source = tileById.get(id)!,
      tile = tileById.get(tileId)!
    check(
      containers.get(id) === container && source.role === 'init' && !tile.places.length,
      'shared placements'
    )
    tile.sharedPlaces = source.name
    tile.places = source.places
  }
  return { y, tiles }
}

/** Resolve the nested ship gun only if the serialized instance and its
 * stripped GameObject/Transform both refer to the verified attachment root.
 * Unity's stripped IDs cannot be joined by entity property ID: the other
 * colliders on the same ship share that ID. */
export function resolveShipGun(prefab: string, source: string, guid: string) {
  check(/^[a-f0-9]{32}$/.test(guid), 'gun GUID')
  const root = /^--- !u!4 &(-?\d+)\n(Transform:\n[\s\S]*?)(?=^--- |(?![\s\S]))/m.exec(source)
  check(root && ref(root[2]!, 'm_Father') === '0', 'gun root')
  const object = ref(root[2]!, 'm_GameObject')
  const entries = new Map<string, { obj?: string; transform?: string; body?: string }>()
  function entry(id: string) {
    if (!entries.has(id)) entries.set(id, {})
    return entries.get(id)!
  }
  for (const m of prefab.matchAll(
    /^--- !u!(1|4|1001) &(-?\d+)( stripped)?\n([\s\S]*?)(?=^--- |(?![\s\S]))/gm
  )) {
    const body = m[4]!
    if (m[1] === '1001') {
      if (field(body, 'm_SourcePrefab').includes('guid: ' + guid)) entry(m[2]!).body = body
    } else if (m[3]) {
      const id = m[1] === '1' ? object : root[1]!
      if (!body.includes('m_CorrespondingSourceObject: {fileID: ' + id + ', guid: ' + guid))
        continue
      const item = entry(ref(body, 'm_PrefabInstance'))
      if (m[1] === '1') item.obj = m[2]!
      else item.transform = m[2]!
    }
  }
  check(entries.size > 0 && entries.size <= 16, 'gun instances')
  const blocks = [prefab]
  for (const { obj, transform, body } of entries.values()) {
    check(obj && transform && body, 'gun linkage')
    const parent = ref(body, 'm_TransformParent')
    const overrides = new Map<string, number>()
    for (const m of body.matchAll(
      /- target: \{fileID: (-?\d+), guid: ([a-f0-9]+),\s+type: 3\}\s+propertyPath: (m_Local(?:Rotation|Scale|Position)\.[xyzw])\s+value: ([-+\deE.]+)/g
    )) {
      if (m[1] === root[1] && m[2] === guid) overrides.set(m[3]!, num(m[4]))
    }
    const lines = [
      '--- !u!4 &' + transform,
      'Transform:',
      '  m_GameObject: {fileID: ' + obj + '}',
      '  m_Father: {fileID: ' + parent + '}'
    ]
    for (const k of ['m_LocalPosition', 'm_LocalScale', 'm_LocalRotation']) {
      const axes = k === 'm_LocalRotation' ? 'xyzw' : 'xyz'
      const values = [...axes].map((a) => a + ': ' + num(overrides.get(k + '.' + a)))
      lines.push('  ' + k + ': {' + values.join(', ') + '}')
    }
    blocks.push(...lines)
  }
  return blocks.join('\n')
}

export function compileIntlGround(root: string, read: FlightTables): IntlGround {
  const assetRoot = join(realpathSync(root), 'Assets')
  const dir = join(assetRoot, 'BundleStageScenes')
  check(realpathSync(dir) === dir, 'scene root')
  let bytes = 0
  function readScene(scene: string) {
    const file = join(dir, name(scene) + '.unity')
    const st = lstatSync(file)
    check(
      st.isFile() &&
        st.size <= 16000000 &&
        (bytes += st.size) <= 128000000 &&
        realpathSync(file) === file,
      'scene ' + scene
    )
    return readFileSync(file, 'utf8').replace(/\r/g, '')
  }
  const main = readScene('Main')
  const d: IntlGround = {
    speed: num(field(main, 'm_tileMoveSpeed')),
    curves: readScrollCurves(main),
    scenes: {},
    stages: {},
    waves: {},
    units: {},
    stats: {},
    batches: {},
    drops: {},
    coverage: { waves: 0, surprise: 0, events: 0, parkour: 0, unmatched: 0 }
  }
  const { profile } = assets(root)
  function shipGun(prefab: string) {
    function file(ext: string) {
      const file = join(assetRoot, 'Res', 'FBX', 'Airplane_paoguan', 'top.prefab' + ext)
      const stat = lstatSync(file)
      check(stat.isFile() && stat.size < 1000000 && realpathSync(file) === file, 'ship gun asset')
      return readFileSync(file, 'utf8').replace(/\r/g, '')
    }
    const guid = /^guid: ([a-f0-9]{32})$/m.exec(file('.meta'))?.[1]
    check(guid, 'ship gun metadata')
    return resolveShipGun(prefab, file(''), guid)
  }
  function table(k: string) {
    const rows = new Map<number, Row>()
    for (const r of read(k)) {
      const id = num(r.id)
      check(!rows.has(id), 'duplicate ' + k + ' ' + id)
      rows.set(id, r)
    }
    return (id: number) => {
      const r = rows.get(id)
      check(r, k + ' ' + id)
      return r
    }
  }
  const getWave = table('stage_wave_config'),
    getReward = table('stage_wave_reward'),
    getBatch = table('batch_land_factory')
  const group = table('item_drop_group'),
    def = table('item_drop_def'),
    item = table('item_def')
  const levels = new Set<number>()
  const crossTile = new WeakSet<GroundPlace>()
  for (const row of read('stage_config')) {
    const stage = num(row.id)
    if (stage < 10001 || stage > 10999) continue
    const scene = name(row.mapSceneName)
    d.scenes[scene] ??= sceneData(readScene(scene), crossTile)
    d.stages[stage] = {
      scene,
      boss: !!row.useBossSpecialTile,
      reset: !!row.isNeedResetCameraCulling,
      groups: {}
    }
    for (const v of arr(row.waveId)) {
      const id = num(v),
        w = getWave(id)
      d.coverage.waves++
      if (w.waveType === 3) d.coverage.surprise++
      if (w.event_id != null) d.coverage.events++
      if (arr(w.parkourBatchTriggerWeight).length) d.coverage.parkour++
      check(
        [0, 1, 2, 3].includes(num(w.waveType)) && !d.coverage.events && !d.coverage.parkour,
        'unsupported campaign event ' + id
      )
      levels.add(num(w.unitsLevel))
      if (d.waves[id]) continue
      const reward = getReward(id),
        ids = arr(reward.landsDropIds),
        caps = arr(reward.landsDroptimes)
      check(ids.length === caps.length, 'drop limits ' + id)
      d.waves[id] = {
        forbid: num(w.landForbidTime),
        weights: (arr(w.landBatchTriggerWeight) as Row[]).map((g) => [num(g.weight), num(g.group)]),
        local: ids.map((k, i) => {
          const g = group(num(k)),
            choices = arr(g.DropID)
          check(choices.length === 1, 'land drop group ' + k)
          const v = num(choices[0]),
            a = def(v),
            t = item(num(a.itemId))
          d.drops[v] ??= {
            min: num(a.countMin),
            drop: [
              v,
              num(a.dropWeight),
              num(t.type),
              num(a.countMax),
              num(t.value ?? 1),
              num(a.equipId ?? 0)
            ]
          }
          return { v, mt: num(caps[i]), p: num(g.dropProb) }
        })
      }
    }
  }
  // Two scenes have a repeated *unused* place ID. Reject ambiguous live
  // bindings, retain one copy of each unused marker for scene inspection.
  const ambiguous = new WeakSet<GroundPlace>()
  for (const scene of Object.values(d.scenes))
    for (const tile of scene.tiles) {
      const seen = new Map<number, GroundPlace>()
      tile.places = tile.places.filter((p) => {
        const other = seen.get(p.id)
        if (other) {
          ambiguous.add(other)
          return false
        }
        seen.set(p.id, p)
        return true
      })
    }
  for (const row of read('batch_trigger_land_config')) {
    const stage = d.stages[num(row.ownerStage)]
    if (!stage) continue
    check(row.placeAttribute == null, 'place attributes')
    const tileName = name(row.mapTile)
    const tile = d.scenes[stage.scene]!.tiles.find((t) => t.name === tileName)
    if (!tile) {
      if (row.unitPlace != null && row.batchIDs != null) d.coverage.unmatched++
      continue
    }
    const groups = (stage.groups[tile.name] ??= {})
    const slots = (groups[num(row.weightGroup)] ??= {})
    if (row.unitPlace == null) continue
    const id = num(row.unitPlace)
    const place = tile.places.find((p) => p.id === id)
    if (!place) {
      if (row.batchIDs != null) d.coverage.unmatched++
      continue
    }
    check(
      row.batchIDs != null && !ambiguous.has(place),
      'missing or ambiguous batch at active place'
    )
    const batch = num(arr(row.batchIDs)[0])
    if (slots[id]) continue
    slots[id] = batch
    const factory = getBatch(batch)
    check(factory.isStay || !crossTile.has(place), 'moving unit on a cross-tile path')
    if (d.batches[batch]) continue
    check(!factory.danmakuRes, 'land emitter override')
    const unit = name(factory.unitName)
    let hull: XYZ[] | undefined
    const { parts, speed, autoOrientation } = profile(
      unit,
      (prefab) => {
        hull = readGroundHull(prefab)
        return /^Warship_Mid_[24]$/.test(unit) ? shipGun(prefab) : prefab
      },
      true
    )
    check(
      parts.every((part) => part.bounds),
      'unresolved ground collider ' + unit
    )
    for (const part of parts)
      for (const shot of part.shots) {
        // Emitter.m_bulletNum maps negatives to int.MaxValue. EmittingSystem
        // skips an already-running emitter on later passes of the preset.
        // Represent each unshifted infinite stream as one volley per interval.
        if (shot.count < 0) {
          check(!shot.shift && !shot.speedShift && shot.interval > 0, 'continuous emitter ' + unit)
          shot.count = shot.ways
          shot.cycle = shot.interval
        }
      }
    d.units[unit] = parts
    d.batches[batch] = {
      name: unit,
      speed: factory.isStay ? 0 : speed,
      branches: branches(factory.unitBranches),
      ...(autoOrientation ? { orient: true } : {}),
      ...(hull ? { hull } : {}),
      element: num(factory.elementType)
    }
  }
  const properties = new Set(Object.values(d.units).flatMap((parts) => parts.map((p) => p.id)))
  for (const r of read('entity_property_levels')) {
    const prop = num(r.id),
      level = num(r.levelValue)
    if (properties.has(prop) && levels.has(level))
      d.stats[level + '/' + prop] ??= [num(r.hpMAX), num(r.atk), num(r.def)]
  }
  validateGround(d)
  for (const level of levels)
    for (const prop of properties)
      check(d.stats[level + '/' + prop], 'missing property ' + level + '/' + prop)
  return d
}
