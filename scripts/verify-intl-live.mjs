// Keep the local client read-only. Build the input independently from its Unity YAML.
import fs from 'node:fs'
import { resolve, join } from 'node:path'
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { load } from 'js-yaml'
import { build } from 'esbuild'
const [mode, root, model, dir, out] = process.argv.slice(2)
if (!['prepare', 'check'].includes(mode) || !dir)
  throw Error(
    'prepare|check <clientdev_2021> <analysis.json> <isolated Unity directory> [output folder]'
  )
const read = (f) => fs.readFileSync(f, 'utf8')
const sha = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const work = resolve(dir)
const file = (k) => join(work, k)
const source = new URL('./intl-live.cs', import.meta.url)
const pickupSource = join(
  root,
  'Assets/Scripts/BattleModule/Runtime/MonoObjects/PhysicsItemMovement.cs'
)
const pickupFile = file('Assets/Editor/PhysicsItemMovement.cs')
const editor = file('Assets/Editor/IntlLive.cs')
const project = JSON.parse(read(model))
const sources = {}
const core = 'Library/ScriptAssemblies/FlightShooting.BattleCore'
for (const path of [
  core + '.dll',
  core + '.Data.dll',
  'Assets/Scripts/BattleModule/Runtime/Core/GameTimer.cs',
  'Assets/Scripts/BattleModule/Runtime/Core/StandardEmitter.cs',
  'Assets/Scripts/BattleModule/Runtime/MonoObjects/PhysicsItemMovement.cs'
])
  sources[path] = sha(join(root, path))
const inputs = []
const selected = []
for (const preset of project.intl.weapons.presets) {
  if (!/^Player(Main|Assist|main)/.test(preset.name) || !/^[A-Za-z0-9_]+$/.test(preset.name))
    continue
  const path = 'Assets/BundleAssets/DanmakuData/' + preset.name + '.asset'
  const text = read(join(root, path))
  const obj = load(text.slice(text.indexOf('MonoBehaviour:'))).MonoBehaviour
  const q = obj.m_emitterQueues?.[0]?.m_emitParam
  if (
    !obj.m_loop ||
    obj.m_startDelay ||
    obj.m_emitterQueues.length !== 1 ||
    !q ||
    q.m_bulletNum !== -1 ||
    q.m_lifeWay ||
    q.m_atRandom ||
    q.m_aimTarget ||
    q.m_useRestriction ||
    q.m_useShift ||
    q.m_useTurn ||
    q.m_useProbShot ||
    q.m_useMaxActiveNum ||
    !q.m_bulletSpeed ||
    q.m_angle ||
    q.m_accelerationSpeed
  )
    continue
  const prop = (data, names) => Object.fromEntries(names.map((k) => [k, data[k]]))
  sources[path] = sha(join(root, path))
  selected.push(preset)
  inputs.push(
    JSON.stringify({
      ...prop(obj, ['m_Name', 'm_loop', 'm_inheritAngle', 'm_axisMove', 'm_atkAddition']),
      m_fireEffect: {},
      m_emitterQueues: [
        {
          m_afterDelay: obj.m_emitterQueues[0].m_afterDelay,
          m_emitParam: {
            ...prop(q, [
              'm_emitRoot',
              'm_bulletNum',
              'm_bulletSpeed',
              'm_angle',
              'm_pos',
              'm_betweenDelay',
              'm_multiWay',
              'm_wayNum',
              'm_distParam'
            ]),
            m_warningParam: {}
          }
        }
      ]
    })
  )
}
assert(selected.length >= 3)
// Reconstruct the first air wave from the INTL client tables, independently
// from the analysis model's group decoder and baked movement curves.
function table(name) {
  const path = 'Res/Config/INTL/' + name + '.txt'
  sources[path] = sha(join(root, path))
  return JSON.parse(read(join(root, path)).replace(/^\uFEFF/, '')).array
}
sources['Library/ScriptAssemblies/PathCreator.dll'] = sha(
  join(root, 'Library/ScriptAssemblies/PathCreator.dll')
)
const wave = table('stage_wave_config').find((w) => +w.id === 1001)
const groups = table('batch_group_config')
const factories = table('batch_factory')
const enemy = table('entity_property_levels').find(
  (e) => +e.id === 1201 && e.levelValue === wave.unitsLevel
)
const scenarios = wave.batchTrigger.map(({ groupID }) => {
  const g = groups.find((g) => +g.id === groupID)
  const batches = g.batchIDs.map((id, k) => {
    const b = factories.find((f) => +f.id === id)
    assert.equal(b.unitName, 'base_small')
    assert.match(b.pathRes, /^SmallPlane_001(_flip)?$/)
    const path = 'Assets/BundleAssets/PathData/' + b.pathRes + '.asset'
    sources[path] = sha(join(root, path))
    const raw = read(join(root, path))
    const curve = load(raw.slice(raw.indexOf('MonoBehaviour:'))).MonoBehaviour.pathData
    for (const key of ['isClosed', 'isReverse', 'boundsUpToDate', 'flipNormals'])
      curve[key] = !!curve[key]
    return {
      count: b.unitCount,
      start: g.batchTime[k],
      interval: b.interval,
      speed: 2,
      reentry: b.unitReentryTime,
      curve: JSON.stringify(curve)
    }
  })
  return { group: groupID, batches, hp: enemy.hpMAX, def: enemy.def }
})
const artifacts = {
  'wave1001.jsonl': scenarios.map((row) => JSON.stringify(row)).join('\n'),
  'root.txt': resolve(root),
  'presets.jsonl': inputs.join('\n'),
  'sources.json': JSON.stringify(sources)
}
if (mode === 'prepare') {
  fs.mkdirSync(work)
  for (const k of ['Assets/Editor', 'ProjectSettings', 'Packages'])
    fs.mkdirSync(file(k), { recursive: true })
  fs.writeFileSync(
    file('Packages/manifest.json'),
    JSON.stringify({ dependencies: { 'com.unity.modules.physics': '1.0.0' } })
  )
  fs.writeFileSync(file('ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.60f1c1\n')
  fs.copyFileSync(source, editor)
  fs.copyFileSync(pickupSource, pickupFile)
  for (const [k, v] of Object.entries(artifacts)) fs.writeFileSync(file(k), v)
  console.log(
    'INTL isolated presets',
    selected.map((x) => x.name)
  )
  process.exit(0)
}
for (const [k, v] of Object.entries(artifacts)) assert.equal(read(file(k)), v, k)
assert.equal(sha(pickupSource), sha(pickupFile))
assert.equal(sha(source), sha(editor))
assert.match(read(file('live.log')), /INTLTR completed 2022\.3\.60f1c1/)
const bundle = await build({
  stdin: {
    contents:
      "export * from './src/shared/gameAssets/intl/weapons';export * from './src/shared/gameAssets/intl/projectiles';export * from './src/shared/gameAssets/intl/pickups';export {pickIntlWave,partPositionAt} from './src/shared/gameAssets/intl/waves'",
    resolveDir: process.cwd()
  },
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false
})
const {
  pickIntlWave,
  partPositionAt,
  magnet,
  moveItem,
  fastCollect,
  createAuxEmitter,
  weaponDamage,
  projectiles
} = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const csv = (name) =>
  read(file(name + '.csv'))
    .trim()
    .split(/\r?\n/)
    .map((x) => x.split(','))
const panels = []
const items = csv('items')
const shots = csv('shots')
const results = {
  scope:
    'Isolated Unity client components. Controlled straight-fire encounters, neutral IBattleEntity and scripted aim, no SDK, live player, stage animation, server rolls or real-match evidence.',
  components: [
    'BattleCore.dll: EmittingUpdater.UpdateShots, StandardEmitter, BulletUpdater.UpdateBullets, BattleBullet.UpdateMove, DamageCalculator.InternalDamage',
    'PhysicsItemMovement.cs compiled unchanged by Unity',
    'PhysX box sweep against part 1201 dimensions, projectile half extent 0.055, fixed target at (0,5.43), ATK 100, DEF 15, HP 1000000, no buffs or secondary effects'
  ],
  unity: '2022.3.60f1c1',
  modelSha256: sha(model),
  sources,
  probe: sha(editor),
  inputs: sha(file('presets.jsonl')),
  encounters: [],
  encounterErrors: 0,
  encounterFrames: 0,
  traces: {
    wave1001: sha(file('wave1001.csv')),
    shots: sha(file('shots.csv')),
    items: sha(file('items.csv'))
  },
  tolerance: 0.0001,
  view: 'Pair simultaneous XZ positions at z <= 10 one to one by nearest position. Off-screen culling is outside the tested region. Compare shot count, hit multiplicity and HP on every frame.',
  itemFrames: items.length,
  itemMismatches: 0,
  maxItemError: 0,
  shotFrames: shots.length,
  framesWithErrors: 0,
  shotCount: 0,
  hits: 0,
  positions: 0,
  maxPositionError: 0,
  continuousScheduleDiffs: 0,
  rows: [],
  failures: []
}
const fail = (data) => {
  if (results.failures.length < 8) results.failures.push(data)
}
assert.equal(items.length, 36 * 180)
for (let id = 0; id < 36; id++) {
  const frames = []
  panels.push({
    kind: 'item',
    name: '拾取 ' + String(id + 1).padStart(2, '0'),
    hz: 30,
    mass: 1 + (id % 3),
    range: 3.6 + 1.5 * Math.floor(id / 12),
    fast: !!(id % 2),
    frames
  })
  const test = magnet(0.9, 2 + (id % 6), -1.2, 1.6, 1 + (id % 3))
  let range = 3.6 + 1.5 * Math.floor(id / 12)
  for (let i = 0; i < 180; i++) {
    if (i === 105 && id % 2) {
      fastCollect(test)
      range = 99999
    }
    moveItem(test, 0, 1, range, 1 / 30)
    const [k, frame, x, z] = items[id * 180 + i].map(Number)
    assert(k === id && frame === i && Number.isFinite(x + z + test.x + test.z))
    const error = Math.hypot(x - test.x, z - test.z)
    frames.push([[[x, z]], [[test.x, test.z]], error])
    results.maxItemError = Math.max(error, results.maxItemError)
    if (error > results.tolerance) {
      results.itemMismatches++
      fail({ id, i, error, x, z, test: { ...test } })
    }
  }
}
let cursor = 0
const ordered = (pts) =>
  pts.filter((p) => p[1] <= 10 + 1e-5).sort((a, b) => a[1] - b[1] || a[0] - b[0])
for (const preset of selected)
  for (const hz of [30, 60]) {
    const t = { x: 0, z: 5.43, hw: 0.1952846448, hd: 0.1813357416, hp: 1000000 }
    const profile = {
      ...preset,
      queues: preset.queues.map(
        ({ child: _child, variants: _variants, radius: _radius, ...q }) => q
      )
    }
    const emitter = createAuxEmitter({ presets: [profile] }, () => 0.5)
    emitter.begin('main', preset.name, 0, Infinity, 100, 1)
    const row = {
      name: preset.name,
      hz,
      frames: 12 * hz,
      shotCount: 0,
      hits: 0,
      errors: 0,
      emissionErrors: 0,
      contactErrors: 0,
      hpErrors: 0,
      positionErrors: 0
    }
    const frames = []
    panels.push({ kind: 'shot', name: preset.name, hz, frames })
    results.rows.push(row)
    let hits = 0
    const rounds = projectiles(
      () => 0.5,
      1,
      [t],
      (target, s, scale) => {
        assert.equal(scale, 1)
        hits++
        target.hp -= weaponDamage(s, { enemyDef: 15 }, false)
      },
      () => {}
    )
    const dt = 1 / hz
    for (let i = 0; i < row.frames; i++) {
      const [name, rate, frame, born, contact, hp, ...cells] = shots[cursor++]
      assert(
        name === preset.name &&
          Number(rate) === hz &&
          Number(frame) === i &&
          cells.length % 3 === 0 &&
          cells.every((v) => Number.isFinite(+v))
      )
      const actual = []
      for (let k = 0; k < cells.length; k += 3) actual.push([+cells[k], +cells[k + 1]])
      let fired = 0
      hits = 0
      rounds.move(i * dt, dt)
      emitter.advance(
        (i + 1) * dt,
        (s) => {
          fired++
          rounds.fire(s, ((Math.floor((i * 17) / hz) % 9) - 4) * 0.043, 1)
        },
        { dt }
      )
      const a = ordered(actual),
        b = ordered(rounds.points((i + 1) * dt, true))
      let diff = 0
      // PhysX can return 1.00000024 and 1.0 for a single fan. A strict depth sort
      // permutes its lanes. Consume each point once, preserving cardinality.
      const available = [...b]
      for (const [x, z] of a) {
        if (!available.length) break
        const distances = available.map(([u, v]) => Math.hypot(x - u, z - v))
        const best = Math.min(...distances)
        diff = Math.max(diff, best)
        available.splice(distances.indexOf(best), 1)
      }
      assert(Number.isFinite(diff))
      results.maxPositionError = Math.max(diff, results.maxPositionError)
      results.positions += a.length
      results.shotCount += +born
      row.shotCount += +born
      results.hits += +contact
      row.hits += +contact
      const q = profile.queues[0]
      const due = (t) => Math.ceil((t - 1e-8) / q.delay) * q.ways
      if (due((i + 1) * dt) - due(i * dt) !== +born) results.continuousScheduleDiffs++
      frames.push([
        a,
        b,
        diff,
        +born,
        fired,
        +contact,
        hits,
        +hp,
        t.hp,
        due((i + 1) * dt) - due(i * dt)
      ])
      const badPositions = diff > results.tolerance || a.length !== b.length
      if (badPositions) row.positionErrors++
      if (fired !== +born) row.emissionErrors++
      if (hits !== +contact) row.contactErrors++
      if (t.hp !== +hp) row.hpErrors++
      if (fired !== +born || hits !== +contact || t.hp !== +hp || badPositions) {
        row.errors++
        results.framesWithErrors++
        fail({ name, hz, i, actual: [+born, +contact, +hp, a], simulated: [fired, hits, t.hp, b] })
      }
    }
    assert(row.shotCount > 0 && row.hits > 0)
  }
assert.equal(cursor, shots.length)
// Independent sequence read from two real air batches. Count each enemy's HP
// even before its spawn so identity swaps and missed kills cannot cancel out.
const airTrace = csv('wave1001').map((row) => row.map(Number))
const campaign = project.intl.campaign
const opening = campaign.stages.find((s) => s.id === 10001).waves[0]
const prefab = join(root, 'Assets/BundleAssets/BattleUnits/base_small.prefab')
assert.match(read(prefab), /m_MoveSpeed: 2\s/)
results.openingInput = {
  stage: 10001,
  wave: 1001,
  airOnly: true,
  gun: 'PlayerMain_1',
  atk: 300,
  pilot: 'fixed',
  ground: false,
  critical: false,
  proc: false,
  projectileHalfExtent: 0.055,
  prefabSha256: sha(prefab),
  waveInputHash: sha(file('wave1001.jsonl'))
}
assert.equal(opening.id, 1001)
let consumed = 0
for (const { group } of scenarios)
  for (const hz of [30, 60]) {
    const units = pickIntlWave(campaign, opening, () => (group === 10011 ? 0 : 0.9999), false)
    assert(units.length === 10 && units.every((u) => u.group === group && u.name === 'base_small'))
    const targets = units.map((s) => ({ hp: s.parts[0].hp, x: 0, z: 0, hw: 0, hd: 0 }))
    const dt = 1 / hz,
      valid = []
    const emitter = createAuxEmitter(
      { presets: [selected.find((p) => p.name === 'PlayerMain_1')] },
      () => 0.5
    )
    emitter.begin('main', 'PlayerMain_1', 0, Infinity, 300, 1)
    let hits = 0,
      born = 0
    const rounds = projectiles(
      () => 0.5,
      1,
      valid,
      (t, s) => {
        hits++
        t.hp = Math.max(0, t.hp - weaponDamage(s, { enemyDef: 0 }, false))
      },
      () => {}
    )
    const frames = []
    const record = { group, hz, hitFrames: [], frames: 0, errors: 0 }
    results.encounters.push(record)
    panels.push({ kind: 'wave', name: '10001 / 1001 · ' + group, hz, frames })
    let ended = false
    for (let i = 0; i < 30 * hz; i++) {
      const [g, rate, index, count, contacts, ...health] = airTrace[consumed++]
      assert(g === group && rate === hz && index === i && health.length === 10)
      hits = 0
      born = 0
      valid.length = 0
      for (const [j, spec] of units.entries()) {
        const t = targets[j]
        const p = partPositionAt(spec, spec.parts[0], i * dt - spec.at)
        if (!p || t.hp <= 0 || Math.abs(p.x) >= 4 || p.z < 0 || p.z >= 10) continue
        t.x = p.x
        t.z = p.z
        t.hw = p.halfWidth
        t.hd = p.halfDepth
        valid.push(t)
      }
      valid.sort((a, b) => a.z + Math.abs(a.x) - (b.z + Math.abs(b.x)))
      rounds.move(i * dt, dt)
      emitter.advance(
        (i + 1) * dt,
        (s) => {
          born++
          rounds.fire(s, 0, 1)
        },
        { dt }
      )
      const predicted = targets.map((t) => t.hp)
      const mismatch =
        count !== born || contacts !== hits || health.some((v, k) => v !== predicted[k])
      if (mismatch) {
        results.encounterErrors++
        record.errors++
        fail({ group, hz, i, count, born, contacts, hits, health, predicted })
      }
      if (contacts) record.hitFrames.push(i)
      record.frames++
      frames.push([
        health,
        predicted,
        Number(mismatch),
        count,
        born,
        contacts,
        hits,
        health.reduce((a, b) => a + b),
        predicted.reduce((a, b) => a + b)
      ])
      if (health.every((h) => !h)) {
        ended = true
        break
      }
    }
    assert(ended && record.hitFrames.length)
  }
assert.equal(consumed, airTrace.length)
results.encounterFrames = consumed
const { sources: _, rows, failures, ...summary } = results
console.log(summary, rows.filter((r) => r.errors).slice(0, 3), JSON.stringify(failures[0]))
if (out) {
  const page = read(new URL('./intl-frames.html', import.meta.url))
  const json = JSON.stringify({ panels, summary }).replaceAll('<', '\\u003c')
  fs.writeFileSync(
    join(out, 'INTL.frames.html'),
    page.replace('/*DATA*/null', () => json),
    { flag: 'wx' }
  )
  for (const k of ['items', 'shots', 'wave1001'])
    fs.copyFileSync(file(k + '.csv'), join(out, 'INTL.' + k + '.csv'), fs.constants.COPYFILE_EXCL)
  fs.writeFileSync(join(out, 'INTL.frames.json'), JSON.stringify(results, null, 2), { flag: 'wx' })
}
assert.equal(results.framesWithErrors + results.itemMismatches + results.encounterErrors, 0)
