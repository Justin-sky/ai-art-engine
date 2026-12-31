// Offline INTL checks. Read game files strictly as text, without running Unity
// scripts. Verify exact scene bindings independently of the importer.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
const [root, model, destination] = process.argv.slice(2)
if (!destination)
  throw Error(
    'node scripts/verify-intl-scene.mjs <clientdev_2021> <analysis.json> <new scene report.json>'
  )
const source = realpathSync(root)
const sha = (data) => createHash('sha256').update(data).digest('hex')
const sources = {}
function read(name) {
  const file = join(source, name)
  const stat = lstatSync(file)
  assert(stat.isFile() && stat.size <= 128_000_000 && realpathSync(file) === file, name)
  const bytes = readFileSync(file)
  sources[name] = sha(bytes)
  return bytes
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r/g, '')
}
const config = (key) => JSON.parse(read('Res/Config/INTL/' + key + '.txt')).array
const bytes = readFileSync(model)
const {
  intl: { campaign, ground }
} = JSON.parse(bytes)
const bundle = await build({
  stdin: {
    contents:
      "export * from './src/shared/gameAssets/intl/ground'; export * from './src/shared/gameAssets/intl/waves'",
    resolveDir: process.cwd()
  },
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false
})
const {
  validateIntlCampaign,
  validateGround,
  createGround,
  partPositionAt,
  dependentPart,
  pickIntlWave
} = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
validateIntlCampaign(campaign)
validateGround(ground, campaign)
assert(ground.curves, 'regenerate with Main.unity scroll curves')
const loader = read('Assets/Scripts/BattleImpl/Configs/StageConfigLoader.cs')
assert.match(loader, /undefinedEntityLevel\s*=\s*new\(\)\s*{\s*atk\s*=\s*1,\s*hpMAX\s*=\s*999\s*}/)
for (const name of [
  'Core/BattleUnitBase',
  'Core/BattleEntity',
  'MonoObjects/BattleEntityDestroyer',
  'MonoObjects/BackgroundTile',
  'Managers/StageController',
  'Managers/BackgroundManager',
  'Managers/LandUnitFactory',
  'Managers/BattleUnitManager'
]) {
  read('Assets/Scripts/BattleModule/Runtime/' + name + '.cs')
}
read('Assets/BundleStageScenes/Main.unity')

// Check every used level/property pair and all reachable choices. A missing
// source row remains an explicit gap even when the fallback is known.
const levels = new Map()
for (const r of config('entity_property_levels')) {
  const key = r.levelValue + '/' + r.id
  if (!levels.has(key)) levels.set(key, [Number(r.hpMAX), Number(r.atk), Number(r.def)])
}
for (const table of [campaign.stats, ground.stats])
  for (const [key, value] of Object.entries(table)) {
    assert.deepEqual(value, levels.get(key) ?? null, 'entity level ' + key)
  }
const fallback = []
const fallbackKeys = new Set()
for (const stage of campaign.stages)
  for (const wave of stage.waves) {
    if (!wave.gap) continue
    const missing = new Map()
    for (const choice of [...wave.choices, ...wave.enhanced]) {
      const queue = pickIntlWave(campaign, { ...wave, choices: [choice], enhanced: [] }, () => 0)
      for (const u of queue) {
        if (u.children) queue.push(...u.children)
        for (const p of u.parts) {
          if (!p.fallback) continue
          const key = wave.level + '/' + p.id
          assert(!levels.has(key))
          assert.deepEqual([p.hp, p.atk, p.def], [999, 1, 0], key)
          fallbackKeys.add(key)
          missing.set(key, { unit: u.name, property: p.id, step: p.step })
        }
      }
    }
    assert(missing.size, 'unreachable gap ' + wave.id)
    fallback.push({
      stage: stage.id,
      wave: wave.id,
      level: wave.level,
      missing: [...missing.values()]
    })
  }
assert.equal(fallbackKeys.size, Object.values(campaign.stats).filter((s) => !s).length)

function blocks(text) {
  const docs = new Map()
  for (const match of text.matchAll(
    /^--- !u!(\d+) &(-?\d+)(?: stripped)?\n([\s\S]+?)(?=^--- |(?![\s\S]))/gm
  )) {
    docs.set(match[2], match[3])
  }
  return docs
}
function ref(text, key) {
  const id = new RegExp('^  ' + key + ': \\{fileID: (-?\\d+)\\}', 'm').exec(text)?.[1]
  assert(id, 'missing ' + key)
  return id
}
function owner(text) {
  return ref(text, 'm_GameObject')
}
function name(text) {
  return /^  m_Name: (.+)$/m.exec(text)?.[1]
}
const nonColliders = []
for (const [unit, parts] of Object.entries(campaign.units)) {
  if (parts.every((p) => p.bounds)) continue
  const docs = blocks(read('Assets/BundleAssets/BattleUnits/' + unit + '.prefab'))
  const root = [...docs.values()].find((b) => b.includes('m_UnitSteps:'))
  const steps = [...root.matchAll(/^    m_Entities: *\n((?:    - \{fileID: -?\d+\}\n)+)/gm)]
  for (const [step, list] of steps.entries()) {
    const targets = parts.filter((p) => p.step === step).map((source) => ({ source, hp: 1 }))
    const refs = [...list[1].matchAll(/fileID: (-?\d+)/g)].map((m) => m[1])
    assert.equal(refs.length, targets.length)
    for (const [slot, t] of targets.entries()) {
      const p = t.source
      if (p.bounds) continue
      const entity = docs.get(refs[slot])
      const go = owner(entity)
      const obj = docs.get(go)
      const components = [...obj.matchAll(/component: \{fileID: (-?\d+)\}/g)].map((m) =>
        docs.get(m[1])
      )
      assert(
        components.every((b) => b && !/^\w*Collider:/.test(b)),
        unit + ' collider'
      )
      assert.equal(Number(/^  m_PropertyId: (\d+)$/m.exec(entity)?.[1]), p.id)
      const entry = {
        unit,
        step,
        slot,
        property: p.id,
        object: name(obj),
        fileID: refs[slot],
        collider: false
      }
      if (p.selfDestruct) {
        assert.match(entity, /^  m_SelfDestruct: 1$/m)
        assert.equal(Number(/^  m_SelfDestructDuration: (.+)$/m.exec(entity)?.[1]), p.selfDestruct)
        nonColliders.push({ ...entry, selfDestructSeconds: p.selfDestruct })
      } else {
        const destroyer = components.find((b) => /^  m_DestroyWay: 1$/m.test(b))
        assert(destroyer, 'unexpected absent collider: ' + unit)
        const dependencies = [
          ...destroyer.split('  m_OtherBattleEntities:')[1].matchAll(/fileID: (-?\d+)/g)
        ].map((m) => refs.indexOf(m[1]))
        assert.deepEqual(p.destroyAfter, dependencies)
        for (const i of dependencies) {
          assert.equal(dependentPart(targets), undefined)
          targets[i].hp = 0
        }
        assert.equal(dependentPart(targets), t)
        nonColliders.push({
          ...entry,
          destroyAfter: dependencies,
          properties: dependencies.map((i) => targets[i].source.id)
        })
      }
    }
  }
}

// Reconstruct Unity GetComponentsInChildren(true) by following m_Children
// downwards. The importer uses parent references in the opposite direction.
const sceneMap = new Map()
const sceneReferences = []
for (const [key, scene] of Object.entries(ground.scenes)) {
  const docs = blocks(read('Assets/BundleStageScenes/' + key + '.unity'))
  const tiles = new Map(),
    byObject = new Map(),
    markers = new Map()
  for (const [id, body] of docs) {
    if (body.startsWith('Transform:') && body.includes('m_GameObject:'))
      byObject.set(owner(body), id)
    const m = /^  m_PlaceId: (\d+)$/m.exec(body)
    if (m) markers.set(owner(body), Number(m[1]))
    if (body.includes('  isInitTile:'))
      tiles.set(name(docs.get(owner(body))), {
        obj: owner(body),
        container: ref(body, 'unitPlacesCont')
      })
  }
  const references = []
  const parents = new Map([...tiles].map(([tile, b]) => [byObject.get(b.obj), tile]))
  for (const [tile, value] of tiles) {
    const ids = []
    function walk(id, depth = 0) {
      assert(depth < 48, 'cyclic scene')
      const t = docs.get(id)
      if (!t?.includes('m_GameObject:')) return
      const marker = markers.get(owner(t))
      if (marker) ids.push(marker)
      const children = /^  m_Children: *\n((?:  - \{fileID: -?\d+\}\n)+)/m.exec(t)
      if (children) for (const m of children[1].matchAll(/fileID: (-?\d+)/g)) walk(m[1], depth + 1)
    }
    let parent = value.container
    if (parent !== '0') {
      walk(parent)
      for (let i = 0; !parents.has(parent); i++) {
        assert(i < 48, 'tile parent')
        parent = ref(docs.get(parent), 'm_Father')
      }
    }
    value.ids = new Set(ids)
    value.host = parents.get(parent)
    const compiled = scene.tiles.find((t) => t.name === tile)
    assert(compiled, key + '/' + tile)
    assert.deepEqual(
      compiled.places.map((p) => p.id),
      [...value.ids],
      key + '/' + tile + ' marker order'
    )
    assert.equal(compiled.sharedPlaces, value.host === tile ? undefined : value.host)
    references.push({ tile, container: value.container, host: value.host, points: ids })
  }
  assert.equal(tiles.size, scene.tiles.length)
  sceneReferences.push({ scene: key, references })
  sceneMap.set(key, tiles)
}
const outcomes = {}
const exceptional = []
const bindings = new Map()
const waveWeights = new Map(
  campaign.stages.map((s) => [
    s.id,
    new Set(s.waves.flatMap((w) => ground.waves[w.id].weights.map((p) => p[1])))
  ])
)
for (const [n, row] of config('batch_trigger_land_config').entries()) {
  const stage = ground.stages[row.ownerStage]
  if (!stage) continue
  const tile = sceneMap.get(stage.scene).get(row.mapTile)
  const batch = row.batchIDs?.[0]
  const key = [row.ownerStage, row.mapTile, row.weightGroup, row.unitPlace].join('/')
  const first = bindings.get(key)
  const outcome =
    row.unitPlace == null || batch == null
      ? 'empty'
      : !tile
        ? 'missingTile'
        : tile.container === '0'
          ? 'missingContainer'
          : !tile.ids.has(row.unitPlace)
            ? 'missingPlace'
            : first
              ? 'duplicate'
              : tile.host !== row.mapTile
                ? 'sharedContainer'
                : 'matched'
  const compiled = stage.groups[row.mapTile]?.[row.weightGroup]
  if (tile) assert(compiled, 'missing selectable weight ' + key)
  if (outcome === 'sharedContainer' || outcome === 'matched') {
    assert.equal(compiled[row.unitPlace], batch, key)
    bindings.set(key, { record: n + 1, batch })
  } else if (outcome === 'duplicate') assert.equal(compiled[row.unitPlace], first.batch)
  else if (outcome !== 'empty') assert.equal(compiled?.[row.unitPlace], undefined)
  outcomes[outcome] = (outcomes[outcome] ?? 0) + 1
  if (outcome !== 'matched' && outcome !== 'empty') {
    exceptional.push({
      record: n + 1,
      stage: row.ownerStage,
      scene: stage.scene,
      tile: row.mapTile,
      group: row.weightGroup,
      place: row.unitPlace,
      batch,
      outcome,
      container: tile?.container,
      sourceTile: tile?.host,
      hasGroupInStage: waveWeights.get(row.ownerStage).has(row.weightGroup),
      ...(first ? { firstRecord: first.record, firstBatch: first.batch } : {})
    })
  }
}
const unmatched = ['missingTile', 'missingContainer', 'missingPlace'].reduce(
  (n, k) => n + (outcomes[k] ?? 0),
  0
)
assert.equal(unmatched, ground.coverage.unmatched)
let indexed = 0
for (const s of Object.values(ground.stages))
  for (const weights of Object.values(s.groups))
    for (const slots of Object.values(weights)) indexed += Object.keys(slots).length
assert.equal(bindings.size, indexed)
const table = (key) => new Map(config(key).map((b) => [Number(b.id), b]))
const batches = table('batch_factory'),
  virus = table('virus_batch'),
  land = table('batch_land_factory')
for (const [k, b] of Object.entries(campaign.batches))
  assert.deepEqual(b.branches, (b.split ? virus : batches).get(Number(k)).unitBranches ?? [])
for (const [k, b] of Object.entries(ground.batches))
  assert.deepEqual(b.branches, land.get(Number(k)).unitBranches ?? [])

// Synthetic fixed-length waves keep the map moving even on stages where an
// unlevelled pilot dies early. This is not a recording of a client session.
function simulate(stage, hz, initialSeed = 2026) {
  let seed = initialSeed
  const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const g = createGround(ground, stage.id, rng)
  let spawns = 0,
    frames = 0
  const dt = 1 / hz,
    sightings = new Set(),
    hash = createHash('sha256')
  for (const wave of stage.waves) {
    g.enter(wave, [], 1, dt)
    if (wave.type === 3) continue
    for (let frame = 0; frame < 12 * hz; frame++) {
      frames++
      for (const u of g.tick(dt)) {
        assert(g.has(u) && !u.counted && u.travel >= 0 && Number.isFinite(u.travel))
        assert.deepEqual(u.branches, ground.batches[u.batch].branches)
        assert(u.parts.length > 0)
        for (const p of u.parts) {
          for (const t of [0, u.travel / 2, u.travel]) {
            const b = partPositionAt(u, p, t)
            assert(
              b && Object.values(b).every(Number.isFinite) && b.halfWidth > 0 && b.halfDepth > 0,
              stage.id + '/' + wave.id + '/' + u.name
            )
          }
        }
        spawns++
        sightings.add(u.batch)
        hash.update(
          JSON.stringify([wave.id, frame, u.batch, u.group, u.travel, u.parts.map((p) => p.hp)])
        )
      }
    }
  }
  const state = g.state()
  assert(Number.isFinite(state.mileage))
  return {
    stage: stage.id,
    seed: initialSeed,
    hz,
    frames,
    spawns,
    batches: [...sightings].sort((a, b) => a - b),
    ...state,
    trace: hash.digest('hex')
  }
}
const rows = []
for (const stage of campaign.stages)
  for (const hz of [30, 60]) {
    const trial = simulate(stage, hz)
    assert.deepEqual(trial, simulate(stage, hz), 'terrain replay ' + stage.id + '/' + hz)
    rows.push(trial)
  }
// Keep the fixed baseline unchanged. Search only stages referencing an
// unseen batch and retain every attempted seed, including unsuccessful ones.
const observed = new Set(rows.flatMap((r) => r.batches))
const directed = []
for (const stage of campaign.stages) {
  const stageBatches = new Set(
    Object.values(ground.stages[stage.id].groups).flatMap((groups) =>
      Object.values(groups).flatMap((slots) => Object.values(slots))
    )
  )
  const missing = () => [...stageBatches].filter((id) => !observed.has(id))
  for (let seed = 2027; seed <= 2058 && missing().length && directed.length < 256; seed++) {
    for (const hz of [30, 60]) {
      const trial = simulate(stage, hz, seed)
      assert.deepEqual(
        trial,
        simulate(stage, hz, seed),
        'directed replay ' + stage.id + '/' + seed + '/' + hz
      )
      const newlySeen = trial.batches.filter((id) => !observed.has(id))
      for (const id of newlySeen) observed.add(id)
      directed.push({ ...trial, newlySeen })
    }
  }
}
const summary = {
  stageCount: campaign.stages.length,
  scenes: sceneReferences.length,
  tiles: sceneReferences.reduce((n, x) => n + x.references.length, 0),
  fallbackWaves: fallback.length,
  missingLevelKeys: fallbackKeys.size,
  colliderParts: Object.values(campaign.units)
    .flat()
    .filter((p) => p.bounds).length,
  nonColliderParts: nonColliders.length,
  landColliders: Object.values(ground.units)
    .flat()
    .filter((p) => p.bounds).length,
  landHulls: Object.values(ground.batches).filter((p) => p.hull).length,
  indexed,
  unmatched,
  outcomes,
  replayPairs: rows.length,
  frames: rows.reduce((n, r) => n + r.frames, 0),
  spawns: rows.reduce((n, r) => n + r.spawns, 0),
  distinctBatches: new Set(rows.flatMap((r) => r.batches)).size,
  directed: {
    replayPairs: directed.length,
    frames: directed.reduce((total, r) => total + r.frames, 0),
    spawns: directed.reduce((total, r) => total + r.spawns, 0),
    newBatches: directed.flatMap((r) => r.newlySeen),
    totalBatchesObserved: observed.size,
    unobserved: Object.keys(ground.batches)
      .map(Number)
      .filter((id) => !observed.has(id))
  }
}
const report = {
  region: 'INTL',
  sha256: sha(bytes),
  sources,
  summary,
  evidence:
    'Offline configuration and C# inspection, deterministic synthetic ground replays. No full Unity session, server response or inferred replacement for missing source data.',
  levelPolicy: 'StageConfigLoader.GetEntityLevel -> undefinedEntityLevel (HP 999, ATK 1, DEF 0)',
  fallback,
  nonColliders,
  recordNumbering:
    '1-based index in batch_trigger_land_config.txt array. Duplicate key uses first match. A binding does not guarantee entry into the viewport.',
  exceptional,
  sceneReferences,
  workload:
    '12s per non-surprise wave, 30 and 60Hz, seed 2026, player Z=1. Time spent on map transitions is reported separately. First run in each equal replay pair counted once.',
  rows,
  directed
}
writeFileSync(destination, JSON.stringify(report, null, 2), { flag: 'wx' })
console.log(JSON.stringify(summary))
