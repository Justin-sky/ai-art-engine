import { readFileSync, readdirSync, realpathSync, lstatSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import {
  validateIntlCampaign,
  type IntlCampaign,
  type IntlShot,
  type IntlSplit,
  type IntlBatch,
  type IntlBatchRef,
  type IntlChoice,
  type IntlWave,
  type IntlPath
} from '../../src/shared/gameAssets/intl/waves'
import type { FlightTables } from './flightNumerical'

type Row = Record<string, unknown>
function check(x: unknown, key: string): asserts x {
  if (!x) throw new Error('INTL wave import · ' + key)
}
function num(x: unknown, field: string) {
  const n = Number(x)
  check(
    (typeof x === 'number' || (typeof x === 'string' && x.trim() !== '')) && Number.isFinite(n),
    field
  )
  return n
}
/** StageRunData passes unitBranches, even for viruses whose legacy unitBranch
 * scalar is still serialized. It never substitutes the obsolete scalar. */
export function branches(value: unknown) {
  if (value == null) return []
  check(Array.isArray(value), 'unitBranches')
  return value.map((v) => num(v, 'unit branch'))
}
function rows(x: unknown, key: string): Row[] {
  check(
    Array.isArray(x) && x.every((r) => r !== null && typeof r === 'object' && !Array.isArray(r)),
    key
  )
  return x
}
function index(read: FlightTables, table: string) {
  const ids = new Map<number, Row>()
  for (const r of read(table)) {
    const id = num(r.id, table)
    check(!ids.has(id), table + ' duplicate #' + id)
    ids.set(id, r)
  }
  return (id: number) => {
    const r = ids.get(id)
    check(r, table + ' #' + id)
    return r
  }
}
function field(s: string, k: string, d?: number) {
  const v = new RegExp('^ +' + k + ': ([-+eE.0-9]+) *$', 'm').exec(s)?.[1]
  return num(v ?? d, k)
}
function ids(s: string) {
  return [...s.matchAll(/\{fileID: (-?\d+)\}/g)].map((x) => x[1]!)
}

type Box = [number, number, number, number, number]
// An optional, local Unity probe can supply resolved bounds of nested FBX
// transforms. Never read paths from an imported project or game config.
function staticBounds() {
  const input = process.env.INTL_STATIC_BOUNDS
  const entries = new Map<string, { sha256: string; parts: Map<number, Box> }>()
  if (input) {
    const path = resolve(input)
    check(!/^[\\/]{2}/.test(path) && path.endsWith('.json'), 'local bounds path')
    const st = lstatSync(path)
    check(st.isFile() && st.size <= 256_000 && realpathSync(path) === path, 'static bounds file')
    const source = JSON.parse(readFileSync(path, 'utf8'))
    check(source?.schema === 'intl-static@1', 'static bounds schema')
    for (const item of rows(source.entries, 'entries')) {
      const { name, sha256 } = item
      check(
        typeof name === 'string' && typeof sha256 === 'string' && !entries.has(name),
        'static unit'
      )
      const parts = new Map<number, Box>()
      for (const record of rows(item.parts, 'parts')) {
        const id = num(record.id, 'entity id')
        const b = record.bounds
        check(
          !parts.has(id) &&
            Array.isArray(b) &&
            b.length === 5 &&
            b.every((v) => Number.isFinite(v) && Math.abs(v) < 100) &&
            b[3] > 0 &&
            b[4] > 0,
          'static bounds'
        )
        parts.set(id, b as Box)
      }
      entries.set(name, { sha256, parts })
    }
  }
  return (name: string, prefab: string) => {
    const entry = entries.get(name)
    if (!entry) return
    check(
      createHash('sha256').update(prefab).digest('hex') === entry.sha256,
      'stale collider probe ' + name
    )
    return entry.parts
  }
}
type XYZ = [number, number, number]
function vector(body: string, key: string) {
  const line = new RegExp('^ +' + key + ': \\{([^}]+)\\}', 'm').exec(body)?.[1]
  check(line, key)
  return line.split(',').map((x) => num(x.split(':')[1], key))
}
function colliderProfiles(prefab: string, unit: string) {
  const objectId = (body: string) => /m_GameObject: \{fileID: (-?\d+)\}/.exec(body)?.[1]
  const root = objectId(unit)
  const transforms = new Map<string, string>(),
    owners = new Map<string, string>(),
    cols = new Map<string, string[]>()
  const pivots = new Set<string>()
  for (const m of prefab.matchAll(
    /^--- !u!(1|4|65|135|136) &(-?\d+)\n([\s\S]*?)(?=^--- |(?![\s\S]))/gm
  )) {
    const s = m[3]!
    if (m[1] === '1') {
      if (/^  m_Name: (?:AnimRoot\d*|AnimationPivot) *$/m.test(s)) pivots.add(m[2]!)
      continue
    }
    const id = objectId(s)
    if (!id) continue
    if (m[1] === '4') {
      transforms.set(id, s)
      owners.set(m[2]!, id)
    } else if (field(s, 'm_Enabled') === 1) {
      if (!cols.has(id)) cols.set(id, [])
      cols.get(id)!.push(s)
    }
  }
  return (part: string): Box | undefined => {
    const id = objectId(part)
    check(id, 'entity collider id')
    const shapes = cols.get(id)
    if (!shapes) return
    // Retain child transforms, but not the entry animation's off-screen
    // pivot transform. Static envelopes are not sampled animation poses.
    const chain: ((p: XYZ) => XYZ)[] = []
    for (let obj: string | undefined = id; obj;) {
      const s = transforms.get(obj)
      // A stripped transform belongs to an external nested prefab and is
      // not expressible as a world-space envelope from this file alone.
      if (!s) return
      check(chain.length < 64, 'collider parent')
      const pivot = pivots.has(obj)
      const [tx, ty, tz] = (obj === root || pivot ? [0, 0, 0] : vector(s, 'm_LocalPosition')) as XYZ
      const [sx, sy, sz] = vector(s, 'm_LocalScale') as XYZ
      const [x, y, z, w] = (
        obj === root || pivot ? [0, 0, 0, 1] : vector(s, 'm_LocalRotation')
      ) as [number, number, number, number]
      chain.push(([vx, vy, vz]) => {
        const a = vx * sx,
          b = vy * sy,
          c = vz * sz
        const l = 2 * (y * c - z * b),
          m = 2 * (z * a - x * c),
          n = 2 * (x * b - y * a)
        return [
          tx + a + w * l + y * n - z * m,
          ty + b + w * m + z * l - x * n,
          tz + c + w * n + x * m - y * l
        ]
      })
      if (obj === root) break
      obj = owners.get(/m_Father: \{fileID: (-?\d+)\}/.exec(s)?.[1] ?? '')
      if (!obj) return
    }
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity,
      ySum = 0
    for (const s of shapes) {
      const [x, y, z] = vector(s, 'm_Center') as XYZ
      let dims: XYZ
      if (s.startsWith('BoxCollider:')) dims = vector(s, 'm_Size').map((v) => v / 2) as XYZ
      else {
        const r = field(s, 'm_Radius')
        dims = [r, r, r]
        if (s.startsWith('CapsuleCollider:'))
          dims[field(s, 'm_Direction')] = Math.max(r, field(s, 'm_Height') / 2)
      }
      for (const dx of [-dims[0], dims[0]])
        for (const dy of [-dims[1], dims[1]])
          for (const dz of [-dims[2], dims[2]]) {
            const p = chain.reduce<XYZ>((v, fn) => fn(v), [x + dx, y + dy, z + dz])
            x0 = Math.min(x0, p[0])
            x1 = Math.max(x1, p[0])
            z0 = Math.min(z0, p[2])
            z1 = Math.max(z1, p[2])
            ySum += p[1]
          }
    }
    return [(x0 + x1) / 2, ySum / (8 * shapes.length), (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2]
  }
}

function centerPhases(parts: { step: number; bounds?: Box }[]) {
  const phases = new Map<number, Box[]>()
  for (const p of parts)
    if (p.bounds) {
      if (!phases.has(p.step)) phases.set(p.step, [])
      phases.get(p.step)!.push(p.bounds)
    }
  for (const boxes of phases.values()) {
    for (const axis of [0, 1, 2] as const) {
      const center = boxes.reduce((s, b) => s + b[axis], 0) / boxes.length
      for (const box of boxes) box[axis] -= center
    }
  }
}

/** Follow only plain assets in the three named shared asset directories. The names
 * from batch_factory are untrusted. Never treat them as relative paths. */
export function assets(root: string) {
  const resolved = staticBounds()
  const base = join(realpathSync(root), 'Assets', 'BundleAssets')
  function folder(dir: string) {
    const full = join(base, dir)
    check(realpathSync(full) === full, dir)
    return full
  }
  const units = folder('BattleUnits'),
    paths = folder('PathData'),
    presets = folder('DanmakuData')
  function file(dir: string, n: string, ext: string, max = 32_000_000) {
    check(/^[\w .()-]{1,128}$/.test(n) && !Object.hasOwn(Object.prototype, n), 'unsafe asset name')
    const path = join(dir, n + ext)
    const stat = lstatSync(path)
    check(stat.isFile() && stat.size <= max && realpathSync(path) === path, n + ext)
    return readFileSync(path, 'utf8').replace(/\r/g, '')
  }
  const byGuid = new Map<string, string>()
  for (const entry of readdirSync(presets, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.asset.meta')) continue
    const n = entry.name.slice(0, -11)
    if (!/^[\w .()-]{1,128}$/.test(n)) continue
    const guid = /^guid: ([a-f\d]{32})$/m.exec(file(presets, n, '.asset.meta', 64_000))?.[1]
    if (guid) {
      check(!byGuid.has(guid), 'duplicate emitter guid')
      byGuid.set(guid, n)
    }
  }

  const shotCache = new Map<string, IntlShot[]>()
  function shots(emitter: string, look: boolean) {
    const guid = /m_preset: \{fileID: \d+, guid: ([a-f\d]{32})/.exec(emitter)?.[1]
    const preset = guid && byGuid.get(guid)
    check(preset, 'unknown emitter preset ' + guid)
    if (!shotCache.has(guid)) {
      const body = file(presets, preset, '.asset', 2_000_000)
      const parts = body.split(/^  - m_emitParam:/m)
      const head = parts.shift()!
      check(parts.length > 0 && field(head, 'm_atRandom', 0) === 0, 'unsupported emitter ' + preset)
      const cycle = field(head, 'm_loop')
        ? parts.reduce((a, p) => a + field(p, 'm_afterDelay'), 0)
        : 0
      // EmittingSystem.StartShotRoutine rejects looping presets with all delays zero.
      if (field(head, 'm_loop') && cycle === 0) {
        shotCache.set(guid, [])
        return []
      }
      let start = field(head, 'm_startDelay')
      const multiplier = field(head, 'm_atkAddition')
      const values = parts.map((p) => {
        const ways = field(p, 'm_multiWay') ? field(p, 'm_wayNum') : 1
        const shot: IntlShot = {
          preset,
          start,
          cycle,
          multiplier,
          ways,
          angle: field(p, 'm_angle'),
          spread: ways > 1 ? field(p, 'm_betweenAngle') : 0,
          speed: field(p, 'm_bulletSpeed'),
          aim: Boolean(field(p, 'm_aimTarget') && field(p, 'm_aimingPlayer')),
          interval: field(p, 'm_betweenDelay'),
          count: field(p, 'm_bulletNum')
        }
        if (field(p, 'm_useShift', 0)) {
          const shift = p.slice(p.indexOf('m_shiftParam:'))
          shot.shift = field(shift, 'm_angle', 0)
          shot.speedShift = field(shift, 'm_speed', 0)
        }
        const acceleration = field(p, 'm_accelerationSpeed', 0)
        if (acceleration) shot.acceleration = acceleration
        if (field(p, 'm_useAutoRelease', 0)) shot.life = field(p, 'm_autoReleaseTime')
        if (field(p, 'm_useTurn', 0)) {
          const turn = p.slice(p.indexOf('m_turnParam:'))
          if (field(turn, 'm_speedPattern', 0) === 1)
            shot.homing = field(turn, 'm_homingAngleSpeed')
        }
        start += field(p, 'm_afterDelay')
        return shot
      })
      shotCache.set(guid, values)
    }
    const manual = field(emitter, 'm_manualShot', 0) === 1
    return shotCache
      .get(guid)!
      .map((s) => ({ ...s, aim: s.aim || look, ...(manual ? { manual: true } : {}) }))
  }

  function profile(name: string, resolveAttachments?: (prefab: string) => string, ground = false) {
    const prefab = file(units, name, '.prefab')
    const probed = resolved(name, prefab)
    // Parse the exact serialized steps. Scanning every m_PropertyId would also
    // count detached effect entities, and lose repeated and ordered phases.
    const components = new Map<string, string>()
    const dependencies = new Map<string, string[]>()
    for (const match of prefab.matchAll(/^--- !u!114 &(-?\d+)\n([\s\S]*?)(?=^--- |(?![\s\S]))/gm)) {
      const body = match[2]!
      if (body.includes('m_OtherBattleEntities:') && field(body, 'm_Enabled')) {
        const object = ids(body.match(/^  m_GameObject: .+$/m)?.[0] ?? '')[0]
        const linked = ids(
          body.match(/^  m_OtherBattleEntities: *\n((?:  - \{fileID: -?\d+\}\n?)+)/m)?.[1] ?? ''
        )
        check(
          object && !dependencies.has(object) && linked.length && field(body, 'm_DestroyWay') === 1,
          name + ' destroyer'
        )
        dependencies.set(object, linked)
      }
      if (
        body.includes('m_UnitSteps:') ||
        body.includes('m_PropertyId:') ||
        body.includes('m_preset:')
      )
        components.set(match[1]!, body)
    }
    const rootUnits = [...components.values()].filter((x) => x.includes('m_UnitSteps:'))
    check(rootUnits.length === 1, name + ' unit root')
    const unit = rootUnits[0]!
    // Attachment overrides affect the static pose only. Verify the local probe
    // against the unchanged serialized prefab above, before resolving them.
    const bounds = colliderProfiles(resolveAttachments?.(prefab) ?? prefab, unit)
    check(
      !field(unit, 'm_Invincible', 0) && !/^    m_Type: [1-9]/m.test(unit),
      name + ' unsupported phase'
    )
    const speed = field(unit, 'm_MoveSpeed')
    const steps = [...unit.matchAll(/^    m_Entities: *\n((?:    - \{fileID: -?\d+\}\n)+)/gm)]
    check(
      steps.length > 0 && steps.length === (unit.match(/^    m_Entities:/gm) ?? []).length,
      name + ' steps'
    )
    const parts = steps.flatMap((m, step) =>
      ids(m[1]!).map((fid, _, siblings) => {
        const part = components.get(fid)
        check(part, name + ' entity ' + fid)
        const list = /^  m_EmittingSysList: *\n((?:  - \{fileID: -?\d+\}\n)+)/m.exec(part)?.[1]
        check(list || /^  m_EmittingSysList: \[\]/m.test(part), name + ' emitters')
        const look = Boolean(field(part, 'm_LookAtPlayer', 0))
        const id = field(part, 'm_PropertyId')
        const object = ids(part.match(/^  m_GameObject: .+$/m)?.[0] ?? '')[0]
        check(object, name + ' entity object')
        const destroyAfter = dependencies.get(object)?.map((target) => siblings.indexOf(target))
        // A manual missile shares property 211101 with a real gun on SubmarineBoss.
        // Property ID alone must never give the missile a copy of that collider.
        const imported = destroyAfter ? undefined : probed?.get(id)
        const box = bounds(part)
        return {
          id,
          step,
          crash: Boolean(field(part, 'm_Crashable')),
          bounds: box ?? imported,
          ...(destroyAfter ? { destroyAfter } : {}),
          ...(!box && imported ? { unityBounds: true } : {}),
          ...(field(part, 'm_SelfDestruct', 0)
            ? { selfDestruct: field(part, 'm_SelfDestructDuration') }
            : {}),
          shots: ids(list ?? '')
            .filter((i) => i !== '0')
            .flatMap((i) => {
              const emitter = components.get(i)
              check(emitter, name + ' emitter ' + i)
              return shots(emitter, look)
            })
        }
      })
    )
    if (parts.length > 1 && !ground) centerPhases(parts)
    return { speed, parts, autoOrientation: Boolean(field(unit, 'm_AutoOrientation', 0)) }
  }
  const routes: Record<string, IntlPath> = Object.create(null)
  function route(path: unknown) {
    if (!path) return undefined
    check(typeof path === 'string', 'pathRes')
    if (!routes[path]) {
      const s = file(paths, path, '.asset', 1_000_000)
      const text = /^    points:\n([\s\S]+?)^    isClosed:/m.exec(s)?.[1]
      check(text, path + ' points')
      const pts = [
        ...text.matchAll(/- \{x: ([-+eE.\d]+), y: ([-+eE.\d]+), z: ([-+eE.\d]+)\}/g)
      ].map((x) => x.slice(1).map(Number))
      if (field(s, 'isClosed')) pts.push(pts[0]!)
      check(
        pts.length >= 4 &&
          pts.length <= 100 &&
          pts.length % 3 === 1 &&
          pts.every((p) => p.every((v) => Number.isFinite(v) && Math.abs(v) < 100)) &&
          !field(s, 'isReverse', 0),
        path + ' cubic'
      )
      routes[path] = samplePath(pts)
    }
    return path
  }
  return { profile, route, routes }
}

// UnitPathManager uses PathCreatorData with an angular tolerance of 0.3°,
// a spacing of 0.01 and ten candidate vertices per estimated distance unit.
// Keep 3D distances until projection, especially on the negative-Y boss paths.
export function samplePath(pts: number[][]): IntlPath {
  // Mono rounds float storage, Vector3 operator results and method arguments.
  // Rounding inside the scalar Bernstein coefficients, or retaining double
  // precision across vector operations, can flip the 0.3° inclusion decision.
  const f = Math.fround
  pts = pts.map((p) => p.map(f))
  const delta = (a: number[], b: number[]): XYZ => [
    f(a[0]! - b[0]!),
    f(a[1]! - b[1]!),
    f(a[2]! - b[2]!)
  ]
  const dot = (a: XYZ, b: XYZ) => f(a[0] * b[0] + a[1] * b[1] + a[2] * b[2])
  const dist = (a: number[], b: number[]) => {
    const v = delta(a, b)
    return f(Math.hypot(...v))
  }
  function bend(a: number[], b: number[], c: number[]) {
    const u = delta(a, b),
      v = delta(c, b)
    const len = f(Math.sqrt(dot(u, u) * dot(v, v)))
    if (len < 1e-15) return true
    const cosine = Math.min(1, Math.max(-1, f(dot(u, v) / len)))
    const angle = f(f(Math.acos(cosine)) * f(180 / Math.PI))
    return f(180 - angle) > f(0.3)
  }
  let d = 0,
    last = pts[0]!,
    prev = last,
    since = 0
  const samples: IntlPath = [[0, last[0]!, last[1]!, last[2]!]]
  for (let i = 0; i < pts.length - 1; i += 3) {
    const a = pts[i]!,
      b = pts[i + 1]!,
      c = pts[i + 2]!,
      e = pts[i + 3]!
    const length = f(dist(a, e) + f(f(dist(a, b) + dist(b, c)) + dist(c, e)) / 2)
    const step = f(1 / Math.max(1, Math.ceil(f(length * 10))))
    const point = (t: number) => {
      const u = 1 - t
      const ca = f(u * u * u),
        cb = f(3 * u * u * t),
        cc = f(3 * u * t * t),
        ce = f(t * t * t)
      return a.map((v, k) => f(f(f(f(ca * v) + f(cb * b[k]!)) + f(cc * c[k]!)) + f(ce * e[k]!)))
    }
    for (let t = step; t <= 1; t = Math.fround(t + step)) {
      const next = Math.fround(t + step)
      const end = t + step > 1 && i + 3 === pts.length - 1
      const p = point(end ? 1 : t),
        q = point(Math.min(1, next))
      if (end || (since >= f(0.01) && (bend(prev, p, q) || bend(last, p, q)))) {
        d = f(d + dist(last, p))
        if (d > samples.at(-1)![0]) samples.push([d, p[0]!, p[1]!, p[2]!])
        last = p
        since = 0
      } else since = f(since + dist(prev, p))
      prev = p
    }
  }
  return samples
}

export function compileIntlWaves(root: string, read: FlightTables): IntlCampaign {
  const { profile, route, routes } = assets(root)
  const ai = index(read, 'unit_ai')
  const getWave = index(read, 'stage_wave_config')
  const getGroup = index(read, 'batch_group_config')
  const getBatch = index(read, 'batch_factory')
  const getVirus = index(read, 'virus_batch')
  const getNode = index(read, 'virus_relation')
  const stats = new Map<string, Row>()
  for (const row of read('entity_property_levels')) {
    const key = row.levelValue + '/' + row.id
    // StageConfigLoader.GetEntityLevel returns the first match, never the last.
    if (!stats.has(key)) stats.set(key, row)
  }
  const c: IntlCampaign = {
    stages: [],
    paths: routes,
    units: Object.create(null),
    batches: Object.create(null),
    groups: Object.create(null),
    stats: Object.create(null)
  }
  const speeds = new Map<string, number>()

  function unit(name: unknown) {
    check(typeof name === 'string', 'unitName')
    if (!speeds.has(name)) {
      const data = profile(name)
      c.units[name] = data.parts
      speeds.set(name, data.speed)
    }
    return name
  }
  function split(id: number, depth = 0, budget = { left: 64 }): IntlSplit {
    check(depth < 5 && --budget.left >= 0, 'virus_relation cycle or size')
    const node = getNode(id)
    const children = node.children ?? []
    check(Array.isArray(children), 'virus_relation children')
    return {
      name: unit(node.unitName),
      hpRatio: num(node.hpRatio, 'hpRatio'),
      atkRatio: num(node.atkRatio, 'atkRatio'),
      children: children.map((x) => split(num(x, 'child'), depth + 1, budget))
    }
  }
  function batch(id: number, virus: boolean): IntlBatch {
    const b = virus ? getVirus(id) : getBatch(id)
    const tree = virus ? split(num(b.nodeId, 'nodeId')) : undefined
    const name = tree?.name ?? unit(b.unitName)
    const element = num(b.elementType, 'elementType')
    check(virus || (b.unitDuring === -1 && !b.loopAttr && !b.danmakuRes), 'unsupported batch ' + id)
    const unitAI = virus ? undefined : ai(num(b.unitAI, 'unitAI'))
    const entry = route(b.pathRes),
      walk = route(unitAI?.walkPathRes),
      speed = speeds.get(name)!
    if (unitAI)
      check(
        Array.isArray(unitAI.walkCD) && unitAI.walkCD.every((cd) => cd === 0) && walk,
        'unit_ai ' + unitAI.id
      )
    return {
      name,
      count: virus ? 1 : num(b.unitCount, 'unitCount'),
      interval: virus ? 0 : num(b.interval, 'interval'),
      reentry: virus ? 0 : num(b.unitReentryTime, 'unitReentryTime'),
      travel: entry && speed > 0 ? routes[entry]!.at(-1)![0] / speed : 0,
      ...(unitAI ? { motion: { speed, entry, walk, mode: num(unitAI.walkType, 'walkType') } } : {}),
      element,
      attackElement: num(b.atkElementType || element, 'atkElementType'),
      branches: branches(b.unitBranches),
      counted: !b.notCounted,
      ...(b.singletonId ? { singleton: num(b.singletonId, 'singletonId') } : {}),
      ...(b.spawnSource ? { source: num(b.spawnSource, 'spawnSource') } : {}),
      ...(tree ? { split: tree } : {})
    }
  }

  function group(id: number) {
    if (c.groups[id]) return
    const g = getGroup(id)
    const times = g.batchTime,
      types = g.batchTypes,
      attrs = rows(g.batchAttributes ?? [], 'batchAttributes')
    check(
      Array.isArray(g.batchIDs) &&
        Array.isArray(times) &&
        times.length === g.batchIDs.length &&
        (types == null || Array.isArray(types)),
      'batch_group_config ' + id
    )
    c.groups[id] = g.batchIDs.map((key, i): IntlBatchRef => {
      const bid = num(key, 'batchID')
      const virus = Boolean(types && types[i] === 2)
      c.batches[bid] ??= batch(bid, virus)
      const at = num(times[i], 'batch time')
      return attrs[i]?.bulletNumP ? [bid, at, num(attrs[i]!.bulletNumP, 'bulletNumP')] : [bid, at]
    })
  }

  function choices(w: Row, enhanced: boolean): IntlChoice[] {
    const key = enhanced ? 'eBatchTrigger' : 'batchTrigger'
    const triggers = rows(w[key] ?? [], key)
    const weights = rows(w[key + 'Weight'] ?? [], key + 'Weight')
    // This campaign has one trigger per selected weight group at t=0. A few
    // waves list additional groups not present in the weight table. Ignore them.
    return weights.map((r) => {
      const matches = triggers.filter((t) => t.weightGroup === r.group)
      check(matches.length === 1 && matches[0]!.time === 0, 'unsupported trigger ' + w.id)
      const id = num(matches[0]!.groupID, 'groupID')
      group(id)
      return [num(r.weight, 'weight'), id]
    })
  }

  function wave(id: number): IntlWave {
    const w = getWave(id),
      level = num(w.unitsLevel, 'unitsLevel'),
      type = num(w.waveType, 'waveType')
    check(
      w.finishWay === 0 && !w.timeLimit && !w.duration && !w.waveAttribute && !w.playerBuffs,
      'unsupported wave ' + id
    )
    const spec: IntlWave = {
      id,
      level,
      type,
      delay: num(w.finishDelay ?? 0, 'finishDelay'),
      choices: type === 3 ? [] : choices(w, false),
      enhanced: type === 3 ? [] : choices(w, true)
    }
    const missing = new Set<number>()
    function collect(name: string, tree?: IntlSplit) {
      for (const part of c.units[name]!) {
        const key = level + '/' + part.id
        if (!Object.hasOwn(c.stats, key)) {
          const row = stats.get(key)
          c.stats[key] = row ? [num(row.hpMAX, key), num(row.atk, key), num(row.def, key)] : null
        }
        if (c.stats[key] === null) missing.add(part.id)
      }
      for (const child of tree?.children ?? []) collect(child.name, child)
    }
    for (const [, groupId] of [...spec.choices, ...spec.enhanced]) {
      for (const [bid] of c.groups[groupId]!) {
        const b = c.batches[bid]!
        collect(b.name, b.split)
      }
    }
    if (missing.size)
      spec.gap =
        'entity_property_levels · ' +
        level +
        ' / ' +
        [...missing].join(', ') +
        ' → StageConfigLoader.undefinedEntityLevel'
    return spec
  }

  for (const s of read('stage_config')) {
    const id = Number(s.id)
    if (!Number.isInteger(id) || id < 10001 || id > 10999) continue
    check(
      Array.isArray(s.waveId) &&
        s.waveId.length === s.waveCount &&
        !s.monsterBuffs &&
        !s.battleAttr,
      'stage_config ' + id
    )
    c.stages.push({
      id,
      power: num(s.recommendCombatPower, 'recommendCombatPower'),
      threshold: Array.isArray(s.powerImpactThreshold)
        ? num(s.powerImpactThreshold[0] ?? 0, 'threshold')
        : 0,
      waves: s.waveId.map((x) => wave(num(x, 'waveId')))
    })
  }
  c.stages.sort((a, b) => a.id - b.id)
  validateIntlCampaign(c)
  return c
}
