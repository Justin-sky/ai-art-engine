/** Compare an unchanged, private V4 reference to the current bundled adapter.
 * Only aggregate counts are printed. No snapshot is included in the repository. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
const [file, stress] = process.argv.slice(2)
if (!file)
  throw Error(
    'Usage: node scripts/check-intl-regression.mjs project.analysis.json [new.stress.json]'
  )
const root = dirname(file)
const binary = readFileSync(file)
const hash = createHash('sha256').update(binary).digest('hex')
assert.equal(
  hash,
  '229c8fcee152f20c5c42914952ab91c57e9534f4bf1ecb4bfb10352ce8ad1c16',
  'Expected the frozen V4 model'
)
const { outputFiles } = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('../src/shared/gameAssets/', import.meta.url)),
    contents: `
export {parseProject} from './analysis/project'
export {runAnalysis} from './analysis/experiment'
export {prepareCampaign} from './intl/battle'
export {projectPacks} from './adapters/projects'
`
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm'
})
const { parseProject, runAnalysis, prepareCampaign, projectPacks } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
const p = parseProject(binary.toString('utf8'))
assert(projectPacks.enabled(p, 'intl'))
const old = JSON.parse(readFileSync(join(root, 'INTL.results.json'), 'utf8'))
const trial = prepareCampaign(p)()
const serializable = (value) => JSON.parse(JSON.stringify(value))
assert.deepEqual(serializable(trial), old.trial, 'Frozen campaign diverged')
const generic = runAnalysis(projectPacks.preview(p))
assert.deepEqual(serializable(generic.measures), old.measurements, 'Frozen metrics diverged')
let rows = 0
if (stress) {
  const ref = JSON.parse(readFileSync(join(root, 'INTL.stress.json'), 'utf8'))
  const now = JSON.parse(readFileSync(stress, 'utf8'))
  for (const batch of [ref, now]) {
    assert.equal(batch.sha256, hash)
    assert.equal(batch.rows.length, 8228)
  }
  const comparable = (report) =>
    report.rows
      .map((row) => {
        const copy = { ...row }
        delete copy.ms
        return JSON.stringify(copy)
      })
      .sort()
  const actual = comparable(now),
    baseline = comparable(ref)
  for (let i = 0; i < actual.length; i++)
    assert.equal(actual[i], baseline[i], 'Divergence at sorted row ' + i)
  rows = actual.length
}
console.log(
  JSON.stringify({
    hash,
    metrics: Object.keys(generic.measures).length,
    status: trial.status,
    waves: trial.waves.length,
    hp: trial.hp,
    seconds: trial.seconds,
    rows
  })
)
