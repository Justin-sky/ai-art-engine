import { prepareStage } from '../../src/shared/gameAssets/levels/stage'
import { reclassify } from '../../src/shared/gameAssets/analysis/reclassify'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { analyzeGameCli } from './gameAnalysisCli'
import { genres } from '../../src/shared/gameAssets/analysis/contract'
import { recognizeGame } from '../../src/shared/gameAssets/analysis/catalog'
import { createAnalysis, parseProject, targets } from '../../src/shared/gameAssets/analysis/project'
import { runAnalysis } from '../../src/shared/gameAssets/analysis/experiment'
import { previewImpact } from '../../src/shared/gameAssets/analysis/impact'
import { applyBalance, tuneBalance } from '../../src/shared/gameAssets/analysis/balance'

const cases = [
  ['cards', 'cards', 'attr.power', 12, 15, 'damageA'],
  ['squad', 'battle', 'attr.power', 34, 42, 'damageA'],
  ['shop', 'economy', 'input.price', 14, 17, 'gain'],
  ['beats', 'rhythm', 'input.reaction', 45, 70, 'precision'],
  ['track', 'race', 'input.speed', 18, 22, 'time'],
  ['tales', 'story', 'input.skill', 72, 80, 'precision'],
  ['foundry', 'economy', 'input.coal', 5, 7, 'net'],
  ['signals', 'battle', 'attr.power', 31, 43, 'damageA']
] as const

async function verify(temp: string) {
  const profiles = genres.map((genre, i) => {
    const lang = i % 2 ? 'en' : 'zh'
    const p = createAnalysis(recognizeGame('Sample ' + i, lang, '', [genre]), lang)
    const a = runAnalysis(p),
      b = runAnalysis(parseProject(JSON.stringify(p)))
    assert.deepEqual(a.measures, b.measures)
    assert.deepEqual(a.world, b.world)
    assert.deepEqual(a.economy, b.economy)
    assert(Object.values(a.measures).every(Number.isFinite))
    return { genre, kind: p.worldKind, runs: a.runs, metrics: Object.keys(a.measures).length }
  })
  const rows = []
  for (const [id, kind, key, old, value, formula] of cases) {
    const path = join('examples', 'game-adapters', id)
    const zip = new JSZip()
    for (const file of readdirSync(path, {
      recursive: true,
      encoding: 'utf8',
      withFileTypes: true
    })) {
      if (!file.isFile()) continue
      const name = join(file.parentPath, file.name)
      zip.file('envelope/' + name.slice(path.length + 1).replaceAll('\\', '/'), readFileSync(name))
    }
    const archive = join(temp, id + '.zip')
    writeFileSync(archive, await zip.generateAsync({ type: 'nodebuffer' }))
    const out = join(temp, id + '.json')
    const report = await analyzeGameCli(['--repo', path, '--out', out])
    const other = await analyzeGameCli(['--repo', archive])
    assert(typeof report !== 'string' && typeof other !== 'string')
    assert.deepEqual(report.simulation, other.simulation, id + ' ZIP')
    assert.deepEqual(
      report.linkedParameters.sort(),
      other.linkedParameters.sort(),
      id + ' mappings'
    )
    assert.equal(report.mapping?.issueCount, 0, id + ' mapping issues')
    assert.equal(report.inventory?.partial, false, id + ' partial')
    const p = parseProject(readFileSync(out, 'utf8'))
    assert.equal(p.world.kind, kind, id)
    assert(Object.hasOwn(p.links, key), id + ' · ' + key)
    assert.equal(targets(p).find((t) => t.key === key)?.value, old, id + ' value')
    if (id === 'foundry') {
      assert.equal(p.bindings.cost, 'netCost')
      const reopened = reclassify(p, 'idle', 'en')
      assert.equal(reopened.numerical.id, 'kiln')
      assert.equal(reopened.bindings.cost, 'netCost')
      assert.deepEqual(reopened.links, p.links)
      assert.deepEqual(reopened.levels, p.levels)
      assert.throws(() => reclassify(p, 'racing', 'en'), /binding/)
      assert.equal(p.levels?.draft?.simulation?.process, 'order')
      const stage = prepareStage({
        project: p,
        level: p.levels!.levels[0]!,
        draft: p.levels!.draft
      })
      const replay = stage.play('priority')
      assert.equal(replay.status, 'clear')
      assert.equal(replay.frames.length, 2)
      assert.deepEqual(stage.play('priority'), replay)
    }
    const before = JSON.stringify(p)
    const preview = previewImpact(p, { values: { [key]: value } })
    const row = preview.rows.find((r) => r.key === 'formula.' + formula)
    assert(row?.changed, id + ' impact')
    if (p.build) {
      const reverse = previewImpact(p, { values: {}, loadout: p.build.loadouts[1]!.id })
      assert.notEqual(reverse.baseline?.style, reverse.candidate?.style)
      assert.notDeepEqual(reverse.baseline?.bonds, reverse.candidate?.bonds)
    }
    const metric = 'formula.' + formula
    const extra = targets(p).find(
      (t) =>
        t.key !== key &&
        t.key.startsWith(p.build ? 'attr.' : 'input.') &&
        t.value >= (t.min ?? 0) + 1 &&
        t.value < (t.max ?? Infinity)
    )!
    const search = tuneBalance(p, {
      variables: [
        { key, min: Math.min(old, value), max: Math.max(old, value), integer: true },
        { key: extra.key, min: extra.value - 1, max: extra.value + 1, integer: true }
      ],
      metric,
      goal: row.after!,
      guards: [{ metric: 'balance.tokens', min: 0 }],
      budget: 80,
      samples: 3,
      validationSamples: 6
    })
    assert(search.best?.eligible, id + ' validated recommendation')
    const tuned = applyBalance(p, search)
    assert.equal(runAnalysis(tuned).measures[metric], row.after, id + ' target')
    assert.equal(JSON.stringify(p), before, id + ' mutation')
    rows.push({
      id,
      kind,
      genres: p.profile.genres,
      links: report.linkedParameters,
      selected: report.modelFiles,
      metric,
      baseline: row.before,
      goal: row.after,
      evaluated: search.evaluated,
      validated: search.best.validation?.[metric]?.mean,
      changed: preview.rows.filter((r) => r.changed).length
    })
  }
  assert.equal(new Set(rows.map((r) => r.kind)).size, 6)
  return { profiles, rows, archives: rows.length }
}
async function main() {
  const temp = mkdtempSync(join(tmpdir(), 'game-adapter-check-'))
  try {
    const report = await verify(temp)
    const file = process.argv[2]
    if (file) writeFileSync(file, JSON.stringify(report, null, 2), { flag: 'wx' })
    console.log(JSON.stringify(report))
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
