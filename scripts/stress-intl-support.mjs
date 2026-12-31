// Local account, revival and late-wave sensitivity runs. No network or saved accounts.
import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
const [model, out] = process.argv.slice(2)
if (!out) throw Error('node scripts/stress-intl-support.mjs <INTL.analysis.json> <output>')
const bundle = await build({
  stdin: {
    contents:
      "export {prepareCampaign} from './src/shared/gameAssets/intl/battle';export {exampleAccount} from './src/shared/gameAssets/intl/account'; export {parseProject} from './src/shared/gameAssets/analysis/project'",
    resolveDir: process.cwd()
  },
  platform: 'node',
  format: 'esm',
  bundle: true,
  write: false
})
const { prepareCampaign, exampleAccount, parseProject } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const raw = readFileSync(model)
const project = parseProject(raw.toString('utf8')),
  example = exampleAccount()
const hash = createHash('sha256').update(raw).digest('hex')
const jobs = [],
  start = performance.now()
let replays = 0
for (const synthetic of [false, true]) {
  const p = synthetic
    ? {
        ...project,
        intl: {
          ...project.intl,
          account: { ...project.intl.account, profile: example, mode: 'example' }
        }
      }
    : project
  const run = prepareCampaign(p)
  for (const { id: loadout } of p.build.loadouts) {
    for (const stage of [10001, 10002, 10099])
      for (const fighterStar of [0, 8, 20])
        for (const revive of [false, true]) {
          const seed = 2026
          const options = {
            loadout,
            seed,
            settings: { ...p.intl.settings, stage, fighterStar, revive }
          }
          let r
          try {
            r = run(options)
            if (stage === 10001 && fighterStar === 0 && !revive) {
              assert.deepEqual(r, run(options))
              replays++
            }
          } catch (error) {
            console.error(options, synthetic, error.message)
            process.exit(1)
          }
          assert(r.revivals <= Number(revive))
          assert(r.burnDamage >= 0 && r.burnDamage <= (r.stats.droneActive?.damage ?? 0))
          assert(r.waves.every((w, i) => i === 0 || w.startHp === r.waves[i - 1].hp))
          assert.equal(
            r.waves.reduce((n, w) => n + w.output, 0),
            Object.values(r.stats).reduce((n, v) => n + v.damage, 0)
          )
          assert.equal(r.pickups.spawned, r.pickups.collected + r.pickups.lost + r.pickups.pending)
          if (synthetic) assert(r.stats.droneActive?.shots > 0 && r.activeAccount.length > 0)
          jobs.push({
            synthetic,
            stage,
            seed,
            loadout,
            fighterStar,
            revive,
            revivals: r.revivals,
            hp: r.hp,
            max: r.max,
            seconds: r.seconds,
            shots: r.shots,
            parts: r.parts,
            contacts: r.contacts,
            stageResult: r.status,
            accountPending: r.pendingAccount,
            active: r.activeAccount,
            stats: r.stats,
            burnDamage: r.burnDamage,
            land: r.landSpawns
          })
        }
    console.log(synthetic, loadout, jobs.length)
  }
}
assert.equal(jobs.length, 504)
const count = (k) => jobs.filter((j) => j.stageResult === k).length
const summary = {
  hash,
  jobs: jobs.length,
  replays,
  seconds: (performance.now() - start) / 1000,
  revived: jobs.filter((j) => j.revivals).length,
  clear: count('clear'),
  limit: count('limit'),
  dead: count('dead'),
  burn: jobs.filter((j) => j.burnDamage).length,
  pending: [...new Set(jobs.flatMap((j) => j.accountPending))]
}
assert.equal(summary.clear + summary.limit + summary.dead, jobs.length)
writeFileSync(join(out, 'INTL.support.json'), JSON.stringify({ summary, example, jobs }), {
  flag: 'wx'
})
console.log(summary)
const limits = []
const baseline = prepareCampaign(project)
for (const pilot of ['weave', 'fixed', 'track'])
  for (const limit of [120, 300]) {
    const settings = { ...project.intl.settings, stage: 10121, start: 40, pilot, limit }
    const r = baseline({ settings, singleWave: true, loadout: 'suit1', seed: 2027 })
    limits.push({
      settings,
      seed: r.seed,
      status: r.status,
      seconds: r.seconds,
      output: r.waves[0].output,
      parts: r.parts,
      shots: r.shots,
      hp: r.hp,
      group: r.waves[0].group,
      wave: r.waves[0].id
    })
  }
writeFileSync(join(out, 'INTL.limits.json'), JSON.stringify(limits, null, 2), { flag: 'wx' })
