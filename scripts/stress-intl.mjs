/** Offline campaign coverage. A scan from a later wave is never counted as a victory. */
import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
import { Worker } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
const [file, dest] = process.argv.slice(2)
if (!dest) throw Error('node scripts/stress-intl.mjs <project> <new report.json>')
const start = performance.now(),
  parallel = Math.min(4, availableParallelism())
const binary = readFileSync(file)
const project = JSON.parse(binary)
const { outputFiles } = await build({
  entryPoints: ['scripts/lib/intlStress.ts'],
  write: false,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  tsconfig: 'tsconfig.node.json'
})
const jobs = []
for (const stage of project.intl.campaign.stages) {
  for (const l of project.build.loadouts)
    jobs.push({ stage: stage.id, loadout: l.id, start: 1, seed: 2026, kind: 'matrix' })
  for (let i = 0; i < stage.waves.length; i++)
    jobs.push({ stage: stage.id, loadout: 'suit1', start: i + 1, seed: 2027, kind: 'probe' })
}
for (const loadout of project.build.loadouts)
  for (const pilot of ['fixed', 'track', 'weave'])
    for (let i = 0; i < 12; i++)
      jobs.push({
        stage: 10001,
        loadout: loadout.id,
        start: 1,
        seed: 2026 + i,
        kind: 'first',
        pilot,
        replay: i === 0
      })
const reports = await Promise.all(
  Array.from(
    { length: parallel },
    (_, i) =>
      new Promise((yes, no) => {
        const w = new Worker(outputFiles[0].text, {
          eval: true,
          workerData: { file: resolve(file), jobs: jobs.filter((_, j) => j % parallel === i) }
        })
        let report
        w.on('message', (m) => {
          if (m.rows) report = m
          else console.log(i, m.done, m.total)
        })
        w.on('error', no)
        w.on('exit', (code) => {
          if (code || !report) no(Error('Worker ' + i + ' failed'))
          else yes(report)
        })
      })
  )
)
const rows = reports.flatMap((r) => r.rows)
if (rows.length !== jobs.length) throw Error('Missing jobs')
const summary = {}
for (const kind of ['matrix', 'probe', 'first']) {
  const set = rows.filter((r) => r.kind === kind)
  const values = set.map((r) => r.ms).sort((a, b) => a - b)
  summary[kind] = {
    runs: set.length,
    waves: set.reduce((n, v) => n + v.seen, 0),
    elapsedMsP95: values[Math.floor(0.95 * values.length)],
    statuses: Object.fromEntries(
      ['clear', 'segment', 'dead', 'limit'].map((k) => [
        k,
        set.filter((r) => r.status === k).length
      ])
    )
  }
}
const stats = {
  workers: parallel,
  peakProcessMiB: Math.max(...reports.map((r) => r.peak)),
  seconds: (performance.now() - start) / 1000,
  jobs: rows.length,
  shots: rows.reduce((n, r) => n + r.shots, 0),
  bullets: rows.reduce((n, r) => n + r.bullets, 0),
  replays: rows.filter((r) => r.replay).length,
  summary,
  sha256: createHash('sha256').update(binary).digest('hex')
}
writeFileSync(dest, JSON.stringify({ ...stats, rows }), { flag: 'wx' })
console.log(JSON.stringify(stats))
