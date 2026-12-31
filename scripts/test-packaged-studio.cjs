/** Launch the actual file:// workers from app.asar with an isolated Electron renderer. */
const { app, BrowserWindow } = require('electron')
const { mkdirSync, readdirSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const profile = resolve(__dirname, '../.aiartengine-tmp/game-studio-test/packaged-profile')
mkdirSync(profile, { recursive: true })
app.setPath('userData', profile)
app.disableHardwareAcceleration()

// Use external QA documents. The package is tested without adding a preset to the application.
async function verifyXddq(run) {
  const original = require('../examples/game-build/xddq.build.json')
  const numerical = require('../examples/game-build/xddq.numerical.json')
  const opponent = 'evade1'
  const matrix = async (doc) =>
    (await run('build', { doc, numerical, matrix: true, search: false })).report
  const report = await matrix(original)
  assert.equal(report.matrix.length, 56)
  assert.deepEqual(
    report.archetypes.rows.map((r) => r.valid.length),
    [2, 2, 2, 2]
  )
  const paths = await run('activation', { doc: original, id: 'azureLine', threshold: 4 })
  const path = paths.report.paths.find((p) => p.plan.picks.blood.every((id) => id === 'azure'))
  assert(path, 'No path to the fourth bloodline bonus')
  const results = []
  for (const blood of [false, true]) {
    for (const mount of [false, true]) {
      const doc = structuredClone(original)
      if (blood) doc.loadouts[0] = structuredClone(path.plan)
      if (mount) doc.loadouts[0].picks.mount = ['resistEvade']
      const { sample } = await run('build', { doc, numerical, opponent })
      if (!blood && !mount)
        assert.deepEqual(
          sample.cell,
          report.matrix.find((c) => c.row === doc.active && c.column === opponent)
        )
      const trial = sample.trace
      const { result } = await run('replay', {
        doc: numerical,
        seed: trial.seed,
        values: trial.inputs
      })
      assert.deepEqual(result, trial.result)
      const { critA, comboA, antiEvadeA, pCritA, pComboA, pEvadeB } = trial.inputs
      assert.equal(critA, blood ? 48 : 39)
      assert.equal(comboA, blood ? 48 : 41)
      assert.equal(pEvadeB, mount ? 14 : 46)
      doc.settings.runs = 5000
      const extra = (await run('build', { doc, numerical, opponent })).sample
      assert.equal(extra.cell.games, 10000)
      assert.deepEqual(extra.trace, trial)
      results.push({
        blood,
        mount,
        critA,
        comboA,
        antiEvadeA,
        pCritA,
        pComboA,
        pEvadeB,
        sample: sample.cell,
        expanded: extra.cell
      })
    }
  }
  const tuned = structuredClone(original)
  tuned.loadouts[0] = structuredClone(path.plan)
  tuned.loadouts[0].picks.mount = ['resistEvade']
  const changed = await matrix(tuned)
  const tradeoffs = report.matrix
    .filter((m) => m.row === original.active)
    .map((cell) => {
      const after = changed.matrix.find((m) => m.row === cell.row && m.column === cell.column)
      assert(after)
      if (cell.column === opponent) assert.deepEqual(after, results[3].sample)
      return { opponent: cell.column, before: cell, after }
    })
  const pair = changed.archetypes.rows
    .find((g) => g.id === 'burst')
    .opponents.find((g) => g.id === 'evade')
  assert.deepEqual([pair.wins, pair.draws, pair.losses], [770, 130, 124])
  // Eight permutations of mounts, beasts and support for each saved loadout.
  const large = structuredClone(original)
  large.settings.runs = 8
  large.loadouts = original.loadouts.flatMap((plan) =>
    Array.from({ length: 8 }, (_, i) => {
      const p = structuredClone(plan)
      p.id += 'Variant' + i
      p.name += ' ' + i
      if (i & 1) p.picks.mount = [p.picks.mount[0] === 'resistEvade' ? 'resistStun' : 'resistEvade']
      if (i & 2) p.picks.beast = [p.picks.beast[0] === 'falcon' ? 'tortoise' : 'falcon']
      if (i & 4) p.picks.spirit = [p.picks.spirit[0] === 'sage' ? 'lamp' : 'sage']
      return p
    })
  )
  large.active = large.loadouts[0].id
  const start = performance.now()
  const stress = await matrix(large)
  const elapsedMs = Math.round(performance.now() - start)
  assert.equal(stress.matrix.length, 4032)
  assert.deepEqual(
    stress.archetypes.rows.map((r) => r.valid.length),
    [16, 16, 16, 16]
  )
  const lookup = new Map(stress.matrix.map((cell) => [cell.row + '/' + cell.column, cell]))
  for (const cell of stress.matrix) {
    const other = lookup.get(cell.column + '/' + cell.row)
    assert.equal(cell.games, 16)
    assert.equal(cell.wins + cell.draws + cell.losses, cell.games)
    assert.equal(cell.wins, other.losses)
    assert.equal(cell.draws, other.draws)
    assert.equal(cell.timeouts, 0)
  }
  const games = stress.matrix.reduce((n, cell) => n + cell.games, 0) / 2
  const record = {
    model: 'Public mechanics reference, synthetic assumptions. No production combat logs.',
    seed: original.settings.seed,
    opponent,
    results,
    path: path.steps,
    groups: report.archetypes.rows,
    tunedGroups: changed.archetypes.rows,
    tradeoffs,
    stress: { plans: large.loadouts.length, cells: stress.matrix.length, games, elapsedMs }
  }
  writeFileSync(join(profile, '..', 'xddq-package.json'), JSON.stringify(record, null, 2))
  console.table(
    results.map((r) => ({
      blood: r.blood,
      mount: r.mount,
      pEvadeB: r.pEvadeB,
      wins: r.sample.wins,
      winsOf10k: r.expanded.wins,
      drawsOf10k: r.expanded.draws
    }))
  )
  console.log('XDDQ packaged checks passed', record.stress)
}

async function main() {
  await app.whenReady()
  const assets = join(resolve(process.argv[2]), 'out', 'renderer', 'assets')
  const probe = join(profile, 'probe.html')
  writeFileSync(probe, '<!DOCTYPE html><title>Local worker check</title>')
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      partition: 'packaged-probe',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  await win.loadFile(probe)
  function run(name, message) {
    const file = readdirSync(assets).find(
      (f) => f.startsWith(name + '.worker-') && f.endsWith('.js')
    )
    assert(file, 'Missing worker ' + name)
    const url = pathToFileURL(join(assets, file)).href
    function request(workerUrl, data) {
      return new Promise((resolve, reject) => {
        const worker = new Worker(workerUrl, { type: 'module' })
        worker.onmessage = (event) => {
          if (event.data.phase || event.data.progress) return
          worker.terminate()
          if (event.data.error) reject(new Error(event.data.error))
          else resolve(event.data)
        }
        worker.onerror = (event) => {
          worker.terminate()
          reject(new Error(event.message || 'Cannot load worker ' + workerUrl))
        }
        worker.postMessage(data)
      })
    }
    return win.webContents.executeJavaScript(
      '(' + request.toString() + ')(' + JSON.stringify(url) + ',' + JSON.stringify(message) + ')'
    )
  }
  if (process.argv.includes('--xddq')) return verifyXddq(run)
  const doc = require('../examples/game-build/arena.build.json')
  const numerical = require('../examples/game-build/arena.numerical.json')
  const { sample } = await run('build', { doc, numerical, opponent: 'wall' })
  assert.equal(sample.cell.wins, 47)
  const { result } = await run('replay', {
    doc: numerical,
    seed: sample.trace.seed,
    values: sample.trace.inputs
  })
  assert.deepEqual(result, sample.trace.result)
  const baseline = await run('numerical', numerical)
  assert.equal(baseline.result.results[0].sample.process, doc.bindings.process)
  doc.loadouts[0].picks.relic[1] = 'wing'
  const { report } = await run('build', { doc, numerical, search: false, matrix: true })
  assert.equal(report.matrix.find((c) => c.row === doc.active && c.column === 'wall').wins, 100)
  assert.equal(report.archetypes.rows.length, 3)
  assert.deepEqual(report.active.matches.find((m) => m.id === 'emberBond').tiers, [2])
  const paths = await run('activation', { doc, id: 'emberBond', threshold: 3 })
  assert(paths.report.paths.length > 0)
  const { project } = await run('analysis', {
    op: 'scan',
    lang: 'en',
    title: 'Forza',
    description: '',
    root: 'Forza',
    files: [],
    zip: false
  })
  assert.equal(project.world.kind, 'race')
  const scene = await run('analysis', { op: 'run', project })
  assert.equal(typeof scene.result.world.metrics.score, 'number')
  console.log('Packaged workers: numerical, replay, build, activation, analysis passed')
}
setTimeout(() => app.exit(1), 90000).unref()
main().then(
  () => app.exit(0),
  (error) => {
    console.error(error)
    app.exit(1)
  }
)
