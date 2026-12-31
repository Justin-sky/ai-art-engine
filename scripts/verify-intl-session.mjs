// Full, contiguous INTL wave sequence with per-frame cross-checks, local files only.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { resolve, join, relative, isAbsolute } from 'node:path'
import { build } from 'esbuild'
const [op, root, model, dir, out, native] = process.argv.slice(2)
if (!dir || !['prepare', 'check'].includes(op))
  throw Error('prepare|check <client> <INTL model> <isolated Unity project> [output]')
const game = fs.realpathSync(root),
  work = resolve(dir)
const ref = relative(game, fs.realpathSync(op === 'prepare' ? resolve(work, '..') : work))
assert(isAbsolute(ref) || ref === '..' || ref.startsWith('../') || ref.startsWith('..\\'))
const src = new URL('intl-session.cs', import.meta.url)
const path = (k) => join(work, k)
const read = (f) => fs.readFileSync(f, 'utf8')
const sha = (v) => createHash('sha256').update(v).digest('hex')
const hash = (f) => sha(fs.readFileSync(f))
const bin = await build({
  entryPoints: ['src/shared/gameAssets/intl/battle.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false
})
const { prepareCampaign } = await import(
  'data:text/javascript;base64,' + Buffer.from(bin.outputFiles[0].contents).toString('base64')
)
const p = JSON.parse(read(model))
const loadout = 'suit1',
  stage = 10001,
  seed = 2026
const sources = Object.fromEntries(
  [
    'Library/ScriptAssemblies/FlightShooting.BattleCore.dll',
    'Library/ScriptAssemblies/FlightShooting.BattleCore.Data.dll',
    'Res/Config/INTL/stage_config.txt',
    'Res/Config/INTL/stage_wave_config.txt',
    'Assets/Scripts/BattleModule/Runtime/Managers/StageController.cs',
    'Assets/Scripts/BattleModule/Runtime/Data/DamageCalculator.cs',
    'Assets/Scripts/BattleModule/Runtime/Commands/BattleCommandArgsGenerator.cs'
  ].map((k) => [k, hash(join(game, k))])
)
const table = (k) =>
  JSON.parse(read(join(game, 'Res/Config/INTL/' + k + '.txt')).replace(/^\uFEFF/, '')).array
const waves = table('stage_config').find((s) => +s.id === stage).waveId
const rows = table('stage_wave_config')
const catalog = waves.map((id) => {
  const w = rows.find((x) => +x.id === +id)
  assert(!w.playerBuffs && !w.event_id && !w.timeLimit && !w.finishWay)
  return [id, w.waveType, w.finishWay, w.finishDelay ?? 0, w.duration ?? 0, w.timeLimit ?? 0].join(
    ','
  )
})
const hull =
  p.intl.rules.bodies[
    Number(p.build.loadouts.find((x) => x.id === loadout).picks.fighter[0].slice(1))
  ]
const expected = [],
  queries = [],
  ids = new WeakMap()
let serial = 0
const query = (...fields) => {
  assert(fields.slice(1).every(Number.isFinite))
  return fields.map((v, i) => (i && v % 1 ? Math.fround(v) : v)).join(',')
}
const add = (...fields) => queries.push(query(...fields))
// Paired sensitivity run: retain the standalone baseline, replay only previously
// measured geometry, then re-check every query (including new branches) in Unity.
const cache = new Map()
if (native) {
  const recorded = JSON.parse(read(native))
  assert.equal(recorded.model, hash(model))
  assert.equal(recorded.script, hash(src))
  assert.deepEqual(recorded.sources, sources)
  assert.equal(recorded.nativeReplay, false)
  for (const row of recorded.physics) {
    assert.match(row.q, /^O,/)
    assert.match(row.actual, /^[01]$/)
    cache.set(row.q, row.actual === '1')
  }
}
let reused = 0
const next = () => ({ sweeps: '', kind: '', hits: [] })
let f = next()
const trace = (kind, hit, ...params) => {
  add(kind, ...params)
  f.kind += kind
  f.sweeps += Number(hit)
}
const run = prepareCampaign(p)
const views = []
const mini = (n) => Math.round(n * 1000) / 1000
const coords = (points) => points.map(([x, z]) => [mini(x), mini(z)])
const settings = { ...p.intl.settings, stage, start: 1 }
const result = run({
  loadout,
  settings,
  seed,
  observe: {
    snapshot:
      op === 'check' && !native
        ? (frame) =>
            views.push([
              frame.targets.map(([x, z, id, hp, max, , hw, hd, land]) => [
                mini(x),
                mini(z),
                id,
                hp,
                max,
                mini(hw),
                mini(hd),
                land
              ]),
              coords(frame.outgoing),
              coords(frame.bullets),
              coords(frame.items),
              frame.trails.map((t) => t.map(mini))
            ])
        : undefined,
    query: native
      ? (t, x, z, dx, dz, r) => {
          const hit = cache.get(query('O', x - t.x, z - t.z, dx, dz, r, t.hw, t.hd))
          if (hit !== undefined) reused++
          return hit
        }
      : undefined,
    incoming: (x, z, dx, dz, r, hit) => trace('I', hit, x, z, dx, dz, r),
    outgoing: (t, x, z, dx, dz, r, hit) => trace('O', hit, x - t.x, z - t.z, dx, dz, r, t.hw, t.hd),
    damage(t, hp, shield, s, v, crit, raw, dealt) {
      if (!ids.has(t)) ids.set(t, ++serial)
      const phys = s.element === 1,
        en = s.element === 2
      const elem = phys
        ? (v.physicAtk ?? 0) + s.elementBonus
        : en
          ? (v.energyAtk ?? 0) + s.elementBonus
          : 0
      const def = phys ? v.enemyPhysicDef : en ? v.enemyEnergyDef : 0
      const tag =
        v.droneSlot || v.guardSlot || v.intellTag ? 2 : s.byCards || v.damageByCards ? 1 : 0
      add(
        'D',
        ids.get(t),
        hp,
        shield,
        s.atk,
        s.scale,
        s.slot === 'main' ? v.dmAtkAddn : 1,
        v.branchAtk ?? 0,
        v.branchAtkP ?? 0,
        v.wayAtkP ?? 0,
        elem,
        def ?? 0,
        v.enemyDef,
        +crit,
        v.critMultiplier,
        v.dmgIncRatio,
        v.dmgRedRatio,
        v.lifeMultiplier ?? 1,
        s.field + (v.fieldBonus ?? 0),
        Math.floor(v.cardCount ?? 0),
        tag,
        v.powerDmgRatio ?? 1,
        v.consumed ?? 0,
        v.droneTypeRatio ?? 1,
        v.finalRatio ?? 1,
        v.stackDmgInc ?? 0,
        v.effectiveDmAtkAddn ?? v.dmAtkAddn ?? 1,
        v.typeDmgInc ?? 0,
        v.statusDmgInc ?? 0
      )
      f.hits.push(raw + ':' + dealt)
    },
    frame(step, wave, left, killed, hp, shots, parts, total, x, z) {
      add('F', left + killed, killed)
      expected.push({ ...f, type: 'F', wave, step, hp, shots, parts, total, x, z, done: false })
      f = next()
    },
    end(w) {
      assert.equal(w.status, 'clear')
      if (w.type !== 3) expected.at(-1).done = true
      add('Z')
      expected.push({
        type: 'Z',
        wave: w.id,
        total: w.output,
        step: w.index - 1,
        last: w.index === waves.length
      })
    }
  }
})
assert.equal(result.status, 'clear')
assert.deepEqual(
  result.waves.map((w) => w.id),
  waves
)
assert.equal(expected.length, result.waves.length + Math.round(result.seconds * 30))
const project = {
  'waves.csv': catalog.join('\n'),
  'root.txt': game,
  'queries.csv': queries.join('\n'),
  'hull.csv': hull.join(','),
  'hashes.json': JSON.stringify({
    sources,
    model: hash(model),
    script: hash(src),
    expected: sha(JSON.stringify(expected))
  })
}
if (op === 'prepare') {
  fs.mkdirSync(work)
  for (const k of ['Assets', 'ProjectSettings', 'Packages']) fs.mkdirSync(path(k))
  fs.writeFileSync(
    path('Packages/manifest.json'),
    JSON.stringify({ dependencies: { 'com.unity.modules.physics': '1.0.0' } })
  )
  fs.writeFileSync(path('ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.60f1c1\n')
  fs.copyFileSync(src, path('Assets/IntlSession.cs'))
  for (const [k, v] of Object.entries(project)) fs.writeFileSync(path(k), v)
  console.log(expected.length, queries.length, result.seconds, serial)
  process.exit(0)
}
for (const [k, v] of Object.entries(project)) assert.equal(hash(path(k)), sha(v), k)
assert.equal(hash(src), hash(path('Assets/IntlSession.cs')))
const fields = read(path('answers.csv'))
  .trim()
  .split(/\r?\n/)
  .map((x) => x.split(','))
const commands = Object.fromEntries(
  read(path('commands.csv'))
    .trim()
    .split(/\r?\n/)
    .map((x) => x.split(','))
)
assert.deepEqual(commands, { 50: 'null', 52: 'null', 53: 'null' })
assert.equal(fields.length, expected.length)
assert.match(read(path('live.log')), /INTL session completed 2022\.3\.60f1c1/)
const report = {
  scope:
    'INTL 10001, isolated Unity Play Mode. Shared model inputs for entity lifecycles, attacks, relative sweeps, proc rolls, skills, drops and movement. Native stage predicates, progression, physics and damage helpers. No live account or network.',
  fullClient: false,
  server: false,
  settings,
  seed,
  loadout,
  sources,
  model: hash(model),
  script: hash(src),
  queries: hash(path('queries.csv')),
  answers: hash(path('answers.csv')),
  commands,
  steps: 0,
  waves: [],
  incoming: 0,
  outgoing: 0,
  damage: 0,
  incomingDiff: 0,
  outgoingDiff: 0,
  damageDiff: 0,
  hpDiff: 0,
  finishDiff: 0,
  frameDiff: 0,
  first: [],
  comparedTargets: serial
}
Object.assign(report, {
  nativeReplay: !!native,
  reused,
  physics: [],
  baselineHash: native ? hash(native) : undefined,
  status: result.status,
  hp: result.hp,
  shots: result.shots,
  parts: result.parts,
  landKills: result.landKills,
  seconds: result.seconds,
  pickups: result.pickups,
  scene: result.scene
})
const csv = [
  'step,wave,unityFrame,x,z,playerHpInput,shotsInput,partsInput,damageModel,damageUnity,attacks,outgoing,incoming,contactsModel,contactsUnity,finishModel,finishUnity,sweepDiff,damageDiff'
]
let prev = -1,
  queryIndex = 0
for (const [i, e] of expected.entries()) {
  const [type, index, wave, a, b, c, d, h] = fields[i]
  assert.equal(type, e.type)
  assert.equal(+wave, e.wave)
  assert.equal(+index, e.step)
  if (type === 'Z') {
    assert.equal(+a, +e.last)
    report.waves.push({ id: +wave, delayFrames: +b, model: e.total, unity: +c })
    if (+b) report.finishDiff++
    assert.equal(queries[queryIndex++], 'Z')
    continue
  }
  assert(prev === -1 || +a === prev + 1)
  prev = +a
  assert.equal(d.length, e.sweeps.length)
  const hits = h ? h.split('|') : []
  assert.equal(hits.length, e.hits.length)
  let io = 0,
    oo = 0,
    di = 0,
    ds = 0,
    j = 0,
    l = 0
  while (!queries[queryIndex].startsWith('F,')) {
    const q = queries[queryIndex++]
    if (q.startsWith('D,')) {
      if (hits[l] !== e.hits[l]) {
        di++
        if (report.first.length < 24)
          report.first.push({ step: e.step, wave: e.wave, q, actual: hits[l], expected: e.hits[l] })
      }
      l++
    } else {
      const kind = e.kind[j] === 'I' ? 'incoming' : 'outgoing'
      if (kind === 'incoming') io++
      else oo++
      if (d[j] !== e.sweeps[j]) {
        ds++
        report[kind + 'Diff']++
        if (kind === 'outgoing')
          report.physics.push({
            step: e.step,
            wave: e.wave,
            q,
            actual: d[j],
            expected: e.sweeps[j]
          })
        if (report.first.length < 24)
          report.first.push({ step: e.step, wave: e.wave, q, actual: d[j], expected: e.sweeps[j] })
      }
      j++
    }
  }
  queryIndex++
  const finish = +b !== +e.done
  if (finish) report.finishDiff++
  if (+c !== e.total) report.hpDiff++
  if (ds || di || finish || +c !== e.total) report.frameDiff++
  report.damageDiff += di
  report.steps++
  report.incoming += io
  report.outgoing += oo
  report.damage += hits.length
  csv.push(
    [
      index,
      wave,
      a,
      e.x,
      e.z,
      e.hp,
      e.shots,
      e.parts,
      e.total,
      c,
      hits.length,
      oo,
      io,
      e.sweeps.split('1').length - 1,
      d.split('1').length - 1,
      +e.done,
      b,
      ds,
      di
    ].join(',')
  )
}
assert.equal(queries.length, queryIndex)
assert(
  report.steps > 0 &&
    report.incoming &&
    report.outgoing &&
    report.damage &&
    report.waves.length === 30
)
console.log(
  JSON.stringify({
    ...report,
    waves: report.waves.filter((w) => w.delayFrames),
    sources: undefined,
    first: report.first.slice(0, 4)
  })
)
const tag = native ? 'INTL.native' : 'INTL.session'
if (!native) {
  assert.equal(views.length, report.steps)
  const data = JSON.stringify({
    report,
    rows: csv.slice(1).map((line) => line.split(',').map(Number)),
    views
  }).replaceAll('<', '\\u003c')
  const page = read(new URL('intl-session.html', import.meta.url)).replace(
    '/*DATA*/null',
    () => data
  )
  fs.writeFileSync(join(out, tag + '.html'), page, { flag: 'wx' })
}
for (const [k, v] of Object.entries({
  [tag + '.json']: JSON.stringify(report, null, 2),
  [tag + '.csv']: csv.join('\n'),
  [tag + '.battle.json']: JSON.stringify(result, null, 2)
}))
  fs.writeFileSync(join(out, k), v, { flag: 'wx' })
assert.equal(
  report.finishDiff + report.damageDiff + report.hpDiff,
  0,
  'Unresolved numerical or stage timing error'
)
assert.equal(
  report.frameDiff,
  0,
  native ? 'Unresolved divergence following native sweeps' : 'Unresolved independent frame mismatch'
)
