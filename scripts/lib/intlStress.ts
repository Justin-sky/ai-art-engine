import { parentPort, workerData } from 'node:worker_threads'
import { readFileSync } from 'node:fs'
import { deepStrictEqual, ok } from 'node:assert/strict'
import { prepareCampaign } from '../../src/shared/gameAssets/intl/battle'
import { parseProject } from '../../src/shared/gameAssets/analysis/project'

const project = parseProject(readFileSync(workerData.file, 'utf8'))
const trial = prepareCampaign(project)
let peak = 0
const rows = []
for (const task of workerData.jobs) {
  const { loadout, stage, start, seed, pilot } = task
  const settings = { ...project.intl!.settings, stage, start, ...(pilot ? { pilot } : {}) }
  const opt = { settings, seed, loadout, singleWave: task.kind === 'probe' }
  const t = performance.now()
  try {
    const result = trial(opt)
    const ms = Math.round((performance.now() - t) * 100) / 100
    const {
      waves,
      stats,
      hp,
      max,
      status,
      seconds,
      shots,
      bullets,
      parts,
      contacts,
      inventory,
      unapplied
    } = result
    ok(
      waves.length > 0 &&
        waves[0]!.index === start &&
        hp >= 0 &&
        hp <= max &&
        Number.isFinite(seconds)
    )
    ok((status === 'dead') === (hp === 0))
    ok(start === 1 || status !== 'clear')
    ok(
      status !== 'clear' ||
        waves.length === project.intl!.campaign.stages.find((s) => s.id === stage)!.waves.length
    )
    ok(
      waves.every(
        (w, i) =>
          w.hp >= 0 &&
          w.hp <= w.max &&
          Number.isFinite(w.output) &&
          w.index === i + start &&
          (i === waves.length - 1 || w.status === 'clear') &&
          (!i || w.startHp === waves[i - 1]!.hp)
      )
    )
    ok(
      waves.reduce((n, w) => n + w.output, 0) ===
        Object.values(stats).reduce((n, s) => n + s.damage, 0)
    )
    for (const [key, count] of Object.entries(inventory)) {
      ok(count >= 0 && Number.isFinite(count))
      ok(count === waves.reduce((n, w) => n + (w.items[Number(key)] ?? 0), 0))
    }
    const { spawned, collected, lost, pending } = result.pickups
    ok(spawned === collected + lost + pending && result.landKills <= result.landSpawns)
    ok(waves.reduce((n, w) => n + (w.landKills ?? 0), 0) === result.landKills)
    ok(result.surprise === waves.filter((w) => w.type === 3).length)
    ok(status === 'clear' || !Object.keys(result.settlement?.fixed ?? {}).length)
    if (task.replay) deepStrictEqual(result, trial(opt))
    peak = Math.max(peak, Math.ceil(process.memoryUsage.rss() / 1048576))
    rows.push({
      ...task,
      ms,
      status,
      seen: waves.length,
      end: waves.at(-1)!.id,
      hp,
      max,
      seconds,
      shots,
      bullets,
      parts,
      contacts,
      land: result.landSpawns,
      landKills: result.landKills,
      spawned,
      collected,
      lost,
      pending,
      surprise: result.surprise,
      revivals: result.revivals,
      unapplied
    })
    if (rows.length % 250 === 0)
      parentPort!.postMessage({ done: rows.length, total: workerData.jobs.length })
  } catch (e) {
    throw new Error(JSON.stringify(task) + ' · ' + String(e), { cause: e })
  }
}
parentPort!.postMessage({ rows, peak })
