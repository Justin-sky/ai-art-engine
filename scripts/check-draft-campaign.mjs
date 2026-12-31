/** Local INTL snapshot acceptance. Run with Node from any working directory. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const [file, destination] = process.argv.slice(2)
if (!file || process.argv.length > 4)
  throw Error('Usage: node scripts/check-draft-campaign.mjs <analysis.json> [new-report.json]')
if (destination && existsSync(destination)) throw Error('Report already exists: ' + destination)
const bytes = readFileSync(file)
const { outputFiles } = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('../src/shared/gameAssets/', import.meta.url)),
    contents: `
      export {parseProject} from './analysis/project'
      export {prepareCampaign} from './intl/battle'
      export {intlDraft} from './intl/draft'
      export {prepareDraftBattle, compareDraftBattle, battleMoves} from './intl/draftCampaign'
    `
  },
  platform: 'node',
  format: 'esm',
  bundle: true,
  write: false
})
const url = 'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
const {
  parseProject,
  prepareCampaign,
  intlDraft,
  prepareDraftBattle,
  compareDraftBattle,
  battleMoves
} = await import(url)
const project = parseProject(bytes.toString('utf8'))
assert(project.intl && project.build, 'Expected an INTL campaign snapshot with loadouts')
const draft = await intlDraft(project)
assert(draft?.mode === 'intl', 'Missing INTL skill pools')
assert.deepEqual([draft.offer, draft.take], [3, 1])
const seed = 2026
const native = prepareCampaign(project)
const policies = ['off', 'priority', 'random']
const total = (rows, field) => rows.reduce((n, row) => n + row[field], 0)

function job(stage, loadout = 'suit1') {
  const pool = draft.stagePools[stage]
  assert.equal(draft.pools[pool].length, 22)
  return {
    project,
    draft,
    stage: String(stage),
    loadout,
    samples: 8,
    run: { pool, seed, rounds: 22, tag: 'atkP', refresh: 'never' }
  }
}

function verifyFullRun(r, j, policy) {
  const { waves, stats, status, settings } = r
  const stage = project.intl.campaign.stages.find((s) => s.id === Number(j.stage))
  assert.equal(settings.stage, stage.id)
  assert.equal(settings.start, 1)
  assert.equal(r.seed, seed)
  assert.equal(r.loadout, j.loadout)
  assert(['clear', 'dead', 'limit'].includes(status))
  assert.equal(status, waves.at(-1).status)
  if (status === 'clear') assert.equal(waves.length, stage.waves.length)
  assert.equal(r.hp === 0, status === 'dead')
  assert.equal(total(waves, 'output'), total(Object.values(stats), 'damage'))
  assert.equal(total(waves, 'bullets'), r.bullets)
  assert.equal(total(Object.values(stats), 'shots'), r.shots)
  const decisions = waves.flatMap((w) => w.drafts ?? [])
  const cards = waves.flatMap((w) => w.cards)
  const limits = new Map(j.draft.cards.map((c) => [Number(c.id), c.limit ?? 1]))
  const owned = new Map()
  let spent = 0
  for (const [i, w] of waves.entries()) {
    assert.equal(w.id, stage.waves[i].id)
    assert.equal(w.index, i + 1)
    if (i) assert.equal(w.startHp, waves[i - 1].hp)
    if (i < waves.length - 1) assert.equal(w.status, 'clear')
    assert.deepEqual(
      (w.drafts ?? []).flatMap((d) => d.selected),
      w.cards.map((c) => c.selected)
    )
    const extra = (w.drafts ?? []).filter((d) => d.source === 'surprise')
    if (w.type === 3 && policy !== 'off' && j.draft.surpriseGroups?.[j.run.pool])
      assert.equal(extra.length, 1)
    else if (w.type !== 3 || policy === 'off') assert.equal(extra.length, 0)
    for (const d of w.drafts ?? []) {
      assert.equal(w.status, 'clear')
      assert(d.level <= w.level)
      if (d.source === 'surprise') {
        assert.equal(w.type, 3)
        assert.equal(d.level, waves[i - 1]?.level ?? 1)
        const group = j.draft.surpriseGroups?.[j.run.pool]
        if (group) assert.equal(d.group, group)
        assert(d.offer.length <= 2 && d.selected.length <= 1)
        assert.equal(d.refresh, 0)
      } else {
        assert.equal(d.source, 'upgrade')
        assert(i < stage.waves.length - 1 && d.level > (waves[i - 1]?.level ?? 1))
        assert(d.offer.length <= j.draft.offer && d.selected.length <= j.draft.take)
      }
      for (const id of d.offer)
        assert(
          (owned.get(id) ?? 0) < limits.get(id),
          'Re-offered capped card ' + id + ' at ' + w.id
        )
      for (const id of d.selected) owned.set(id, (owned.get(id) ?? 0) + 1)
      assert.equal(new Set(d.selected).size, d.selected.length)
      assert(d.selected.every((id) => d.offer.includes(id)))
      assert.equal(d.history.length, d.refresh)
      assert(d.refresh <= j.draft.refreshes)
      if (j.run.refresh === 'never') assert.equal(d.refresh, 0)
      spent += d.refresh * j.draft.cost
      assert.equal(d.spent, spent)
      assert(spent <= j.draft.budget)
    }
  }
  if (policy === 'off') assert.equal(cards.length, 0)
  else assert(cards.length && cards.some((c) => c.weapon))
  return {
    stage: stage.id,
    loadout: r.loadout,
    policy,
    status,
    waves: waves.length,
    end: waves.at(-1).id,
    seconds: r.seconds,
    hp: r.hp,
    max: r.max,
    shots: r.shots,
    bullets: r.bullets,
    casts: r.casts,
    damage: total(waves, 'output'),
    taken: total(waves, 'taken'),
    gaps: r.gaps,
    picks: cards.map((c) => c.selected),
    upgrades: decisions.filter((d) => d.source === 'upgrade').length,
    surprises: decisions.filter((d) => d.source === 'surprise').length,
    weaponPicks: cards.filter((c) => c.weapon).length,
    withoutAppliedEffect: cards.filter((c) => !c.applied).map((c) => c.selected),
    unapplied: r.unapplied,
    refreshes: total(decisions, 'refresh'),
    spent
  }
}

// The campaign hook adds per-choice history and a weapon flag. Every field
// shared with native execution, including per-wave offers, must stay identical.
function nativeParity(j, policy, run, record = false) {
  const settings = { ...project.intl.settings, start: 1, stage: Number(j.stage), policy }
  const expected = native({ loadout: j.loadout, seed, settings, record })
  const actual = run(policy, seed, record)
  const summary = verifyFullRun(actual, j, policy)
  if (record) {
    assert(actual.frames.length > 0)
    for (const w of actual.waves) assert.equal(total(Object.values(w.stats), 'damage'), w.output)
  }
  const waves = actual.waves.map((w) => {
    const cards = w.cards.map(({ offer, selected, applied }) => ({ offer, selected, applied }))
    const wave = { ...w, cards }
    delete wave.drafts
    return wave
  })
  assert.deepEqual(
    { ...actual, waves },
    expected,
    'Campaign mismatch · ' + [j.stage, j.loadout, policy].join(' / ')
  )
  return { ...summary, stats: actual.stats, frames: actual.frames.length }
}

const parity = []
for (const stage of [10001, 10002]) {
  const j = job(stage)
  const run = prepareDraftBattle(j)
  for (const policy of policies) parity.push(nativeParity(j, policy, run))
}
const wing = job(10001, 'wing1')
const wingRun = prepareDraftBattle(wing)
const wingResult = nativeParity(wing, 'priority', wingRun, true)
assert(wingResult.casts > 0)
for (const slot of ['droneLeft', 'droneRight', 'ultimate']) assert(wingResult.stats[slot].shots > 0)
parity.push(wingResult)

const first = job(10001)
const multi = { ...first, draft: { ...draft, offer: 4, take: 2 } }
const pairRun = prepareDraftBattle(multi)('priority', seed)
const pair = verifyFullRun(pairRun, multi, 'priority')
const decision = pairRun.waves
  .flatMap((w) => w.drafts ?? [])
  .find((d) => d.offer.length === 4 && d.selected.length === 2)
assert(decision, 'No 4-pick-2 decision reached in battle')
const tagged = { ...first, run: { ...first.run, refresh: 'tag' } }
const tagRun = prepareDraftBattle(tagged)('tag', seed)
const tag = verifyFullRun(tagRun, tagged, 'tag')
assert(tag.refreshes > 0, 'No paid tag refresh reached in battle')
const moves = battleMoves(tagRun)
const manual = prepareDraftBattle({ ...first, moves })('manual', seed)
assert.deepEqual(manual, tagRun, 'Manual replay of confirmed picks and refreshes diverged')
const randomRun = prepareDraftBattle(first)('random', seed, true)
assert.deepEqual(
  prepareDraftBattle({ ...first, moves: battleMoves(randomRun) })('manual', seed, true),
  randomRun,
  'Random replay including surprise draws diverged'
)
const priorityRun = prepareDraftBattle(first)('priority', seed)
const reward = priorityRun.waves.find((w) => w.id === 1010 && w.type === 3)
if (reward && draft.surpriseGroups?.[first.run.pool]) {
  assert.equal(reward.drafts[0].source, 'surprise')
  const prior = priorityRun.waves.find((w) => w.id === 1006)
  if (prior?.cards.some((c) => c.selected === 103051))
    assert(!reward.drafts[0].offer.includes(103051), 'Missile offered twice at 1010')
}

const samples = 32
const comparison = compareDraftBattle({ ...first, samples })
assert.equal(comparison.samples, samples)
assert.equal(comparison.stage, first.stage)
assert.equal(comparison.settings.start, 1)
assert.equal(comparison.loadout, first.loadout)
assert.deepEqual(comparison.rows.map((r) => r.policy).sort(), [...policies, 'tag'].sort())
const baseline = comparison.rows.find((r) => r.policy === 'off').samples
const waveIds = project.intl.campaign.stages
  .find((s) => String(s.id) === first.stage)
  .waves.map((w) => w.id)
for (const row of comparison.rows) {
  const { clear, dead, limit, rate, low, high, waves } = row
  assert([clear, dead, limit].every((n) => Number.isInteger(n) && n >= 0))
  assert.equal(clear + dead + limit, samples)
  assert.equal(rate, clear / samples)
  assert(low >= 0 && low <= rate + Number.EPSILON && high >= rate - Number.EPSILON && high <= 1)
  assert.equal(row.samples.length, samples)
  assert.equal(
    row.gained,
    row.samples.filter((s, i) => s.status === 'clear' && baseline[i].status !== 'clear').length
  )
  assert.equal(
    row.lost,
    row.samples.filter((s, i) => s.status !== 'clear' && baseline[i].status === 'clear').length
  )
  for (const [i, s] of row.samples.entries()) {
    assert.equal(s.seed, (seed + 7919 * i) >>> 0)
    assert.equal(s.spent, 0)
    assert.equal(s.refreshes, 0)
    assert(s.hp >= 0 && s.hp <= s.max && s.seconds > 0)
    assert.equal(s.cleared === waveIds.length, s.status === 'clear')
  }
  for (const key of ['clear', 'dead', 'limit'])
    assert.equal(row[key], row.samples.filter((s) => s.status === key).length)
  assert.deepEqual(
    waves.map((w) => w.id),
    waveIds
  )
  for (const [i, w] of waves.entries()) {
    assert.equal(w.reached, i === 0 ? samples : waves[i - 1].clear)
    assert.equal(w.reached, w.clear + w.dead + w.limit)
  }
  assert.equal(waves.at(-1).clear, clear)
  assert.equal(total(waves, 'picks'), total(row.samples, 'picks'))
  assert.equal(total(waves, 'bullets'), total(row.samples, 'bullets'))
  assert.equal(total(Object.values(row.stats), 'shots'), total(row.samples, 'shots'))
  const reference = parity.find(
    (r) => r.stage === Number(first.stage) && r.loadout === first.loadout && r.policy === row.policy
  )
  if (reference)
    for (const key of ['status', 'hp', 'shots', 'bullets', 'seconds', 'casts'])
      assert.equal(row.samples[0][key], reference[key])
}
const report = {
  source: basename(dirname(file)) + '/' + basename(file),
  sha256: createHash('sha256').update(bytes).digest('hex'),
  seed,
  parity,
  surprise: reward?.drafts?.[0],
  randomReplay: true,
  fourChooseTwo: { ...pair, decision },
  tagRefresh: { ...tag, manualReplay: true, moves },
  stage: first.stage,
  loadout: first.loadout,
  run: first.run,
  samples,
  comparison
}
const json = JSON.stringify(report, null, 2) + '\n'
if (destination) {
  writeFileSync(destination, json, { flag: 'wx' })
  console.log(
    'Verified',
    parity.length,
    'native matches and',
    samples,
    'runs per policy.',
    destination
  )
} else process.stdout.write(json)
