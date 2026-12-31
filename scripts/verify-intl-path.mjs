// Isolated Unity verification. Only reads the INTL campaign model and the
// underlying PathData assets; never launches the client project itself.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { load } from 'js-yaml'
import { build } from 'esbuild'

const [mode, client, model, directory, out] = process.argv.slice(2)
if (!['prepare', 'measure', 'check'].includes(mode) || !directory)
  throw Error(
    'prepare|measure|check <clientdev_2021> <analysis.json> <isolated Unity directory> [output directory]'
  )
const root = fs.realpathSync(client),
  work = resolve(directory)
const file = (name) => join(work, name)
const read = (f) => fs.readFileSync(f, 'utf8')
const hash = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const campaign = JSON.parse(read(model)).intl.campaign
const source = new URL('./intl-path.cs', import.meta.url)
const editor = file('Assets/Editor/IntlPathProbe.cs')
const evidence = {}
function input(path) {
  const f = join(root, path)
  const st = fs.lstatSync(f)
  assert(st.isFile() && st.size < 4_000_000 && fs.realpathSync(f) === f, path)
  evidence[path] = hash(f)
  return f
}
for (const k of [
  'Library/ScriptAssemblies/PathCreator.dll',
  'Assets/Scripts/BattleModule/Runtime/Managers/UnitPathManager.cs',
  'Assets/ScriptLibs/PathCreator/Core/Runtime/Utility/VertexPathUtility.cs'
])
  input(k)
const routes = [],
  seen = new Set()
for (const b of Object.values(campaign.batches)) {
  if (!b.motion) continue
  const { entry, walk, speed, mode } = b.motion
  for (const [name, behavior] of [
    [entry, 2],
    [walk, mode]
  ]) {
    if (!name) continue
    const key = [name, behavior, speed].join('/')
    if (seen.has(key)) continue
    seen.add(key)
    assert(
      /^[\w .()-]{1,128}$/.test(name) && [0, 1, 2].includes(behavior) && speed >= 0 && speed <= 100
    )
    const raw = read(input('Assets/BundleAssets/PathData/' + name + '.asset'))
    const curve = load(raw.slice(raw.indexOf('MonoBehaviour:'))).MonoBehaviour.pathData
    assert(curve.points.length >= 3 && curve.points.length <= 100)
    for (const k of ['isClosed', 'isReverse', 'boundsUpToDate', 'flipNormals'])
      curve[k] = !!curve[k]
    routes.push({ name, mode: behavior, speed, curve: JSON.stringify(curve) })
  }
}
assert(
  routes.length &&
    routes.length <= 1024 &&
    Object.keys(campaign.paths).length === new Set(routes.map((r) => r.name)).size
)
const artifacts = {
  'root.txt': root,
  'paths.jsonl': routes.map((r) => JSON.stringify(r)).join('\n'),
  'sources.json': JSON.stringify(evidence)
}
if (mode === 'prepare') {
  fs.mkdirSync(work)
  for (const k of ['Assets/Editor', 'ProjectSettings', 'Packages'])
    fs.mkdirSync(file(k), { recursive: true })
  fs.writeFileSync(file('Packages/manifest.json'), JSON.stringify({ dependencies: {} }))
  fs.writeFileSync(file('ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.60f1c1\n')
  fs.copyFileSync(source, editor)
  for (const [key, value] of Object.entries(artifacts)) fs.writeFileSync(file(key), value)
  console.log('INTL paths', Object.keys(campaign.paths).length, 'motion profiles', routes.length)
  process.exit(0)
}
for (const [key, value] of Object.entries(artifacts)) assert.equal(read(file(key)), value, key)
assert.equal(hash(source), hash(editor))
assert.match(read(file('path.log')), /INTL PathCreator completed 2022\.3\.60f1c1/)
const bundle = await build({
  stdin: {
    contents:
      "export {assets} from './scripts/lib/intlWaves'; export {positionAt} from './src/shared/gameAssets/intl/waves'",
    resolveDir: process.cwd()
  },
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false
})
const { assets, positionAt } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const compiler = assets(root)
const lines = (name) =>
  read(file(name + '.csv'))
    .trim()
    .split(/\r?\n/)
const points = lines('vertices'),
  samples = lines('samples')
let pv = 0,
  pf = 0
const unique = new Set()
const results = {
  paths: Object.keys(campaign.paths).length,
  profiles: routes.length,
  vertices: 0,
  frames: 0,
  vertexErrors: 0,
  frameErrors: 0,
  maxPositionError: 0,
  maxLengthError: 0,
  tolerance: 0.0001
}
const rows = []
for (const [index, r] of routes.entries()) {
  const key = compiler.route(r.name)
  const path = compiler.routes[key]
  if (mode === 'check')
    assert.deepEqual(path, campaign.paths[key], 'Regenerate analysis model for ' + key)
  const actual = []
  while (pv < points.length && Number(points[pv].split(',', 1)[0]) === index) {
    const [j, i, ...values] = points[pv++].split(',').map(Number)
    assert(
      j === index && i === actual.length && values.length === 4 && values.every(Number.isFinite)
    )
    // :R is round-trip decimal text for a Single, not a JS double.
    actual.push(values.map(Math.fround))
  }
  assert(actual.length >= 2)
  const lengthError = Math.abs(actual.at(-1)[0] - path.at(-1)[0])
  if (!unique.has(key)) {
    unique.add(key)
    results.vertices += actual.length
  }
  const mismatch =
    actual.length !== path.length || actual.some((p, i) => p.some((x, k) => x !== path[i][k]))
  if (mismatch) results.vertexErrors++
  results.maxLengthError = Math.max(results.maxLengthError, lengthError)
  const { name, speed, mode: behavior } = r
  const spec = { motion: { walk: path, speed, mode: behavior }, travel: 0, reentry: 0 }
  const row = {
    name,
    speed,
    behavior,
    vertexCount: actual.length,
    bakedCount: path.length,
    lengthError,
    mismatch,
    frameErrors: 0,
    maxPositionError: 0
  }
  for (const hz of [30, 60])
    for (let frame = 0; frame <= 12 * hz; frame++) {
      const [j, h, f, x, y, z] = samples[pf++].split(',').map(Number)
      assert(j === index && h === hz && f === frame)
      const p = positionAt(spec, frame / hz)
      const scale = 8.85 / (8.85 - y)
      const diff = Math.hypot(x * scale - p.x, z * scale - p.z)
      assert(Number.isFinite(diff))
      if (diff > results.tolerance) {
        row.frameErrors++
        results.frameErrors++
      }
      row.maxPositionError = Math.max(row.maxPositionError, diff)
      results.maxPositionError = Math.max(results.maxPositionError, diff)
      results.frames++
    }
  rows.push(row)
}
assert.equal(pv, points.length)
assert.equal(pf, samples.length)
console.log(results, rows.filter((r) => r.mismatch || r.frameErrors).slice(0, 3))
if (out) {
  const report = {
    ...results,
    mode,
    unity: '2022.3.60f1c1',
    rates: [30, 60],
    secondsPerProfile: 12,
    model: hash(model),
    rows,
    evidence,
    source: hash(source),
    samplesSHA256: hash(file('samples.csv')),
    verticesSHA256: hash(file('vertices.csv'))
  }
  fs.writeFileSync(join(out, 'INTL.path.json'), JSON.stringify(report, null, 2), { flag: 'wx' })
}
assert.equal(results.vertexErrors + results.frameErrors, 0)
