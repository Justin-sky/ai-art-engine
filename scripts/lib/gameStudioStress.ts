import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { activationPaths } from '../../src/shared/gameAssets/build/activation'
import {
  analyzeBuild,
  compareLoadouts,
  measureImpact,
  traceDuel
} from '../../src/shared/gameAssets/build/analyze'
import { BuildKernel, isMember, parseBuild } from '../../src/shared/gameAssets/build/kernel'
import { networkRules, relatedRules } from '../../src/shared/gameAssets/build/synergyNetwork'
import type { BuildDocument, BuildReport } from '../../src/shared/gameAssets/build/types'
import { parseNumerical } from '../../src/shared/gameAssets/simulation/numeric'
import type { NumericalDocument } from '../../src/shared/gameAssets/simulation/types'
import {
  dependencyLayout,
  formulaDependencies,
  replayState
} from '../../src/renderer/src/components/dive/machinations/simulation/inspection'
import { largeFixture } from './gameStudioFixture'

const [, , root, repeat, buildPath, numericalPath] = process.argv
const example = join(root!, 'examples', 'game-build', 'arena')
const read = (file: string) => {
  const info = statSync(file)
  assert(info.isFile() && info.size <= 64 * 1024 * 1024, 'Expected a file of at most 64 MiB')
  return readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
}

function verifyMatrix(report: BuildReport) {
  const valid = report.loadouts.filter((p) => !p.issues.length).length
  assert(valid >= 2 && !report.active.issues.length, 'Need a valid active plan and opponent')
  const cells = new Map(report.matrix.map((m) => [m.row + '/' + m.column, m]))
  assert.equal(cells.size, valid * (valid - 1))
  assert.equal(cells.size, report.matrix.length)
  let games = 0
  for (const m of report.matrix) {
    const reverse = cells.get(m.column + '/' + m.row)!
    assert.notEqual(m.row, m.column)
    assert.equal(m.games, 2 * report.runs)
    assert.equal(m.wins + m.draws + m.losses, m.games)
    assert.equal(m.wins, reverse.losses)
    assert.equal(m.draws, reverse.draws)
    assert.equal(m.points, (m.wins + m.draws * 0.5) / m.games)
    if (m.row < m.column) games += m.games
  }
  for (const group of report.archetypes?.rows ?? []) {
    let total = 0
    for (const opponent of report.archetypes!.rows) {
      if (group === opponent || !group.valid.length || !opponent.valid.length) continue
      const pair = group.opponents.find((p) => p.id === opponent.id)!
      let wins = 0,
        draws = 0
      for (const a of group.valid)
        for (const b of opponent.valid) {
          const m = cells.get(a + '/' + b)!
          wins += m.wins
          draws += m.draws
        }
      assert.equal(pair.wins, wins)
      assert.equal(pair.draws, draws)
      assert.equal(pair.games, group.valid.length * opponent.valid.length * 2 * report.runs)
      total += pair.games
    }
    assert.equal(group.games, total)
  }
  return { games, valid }
}

function run(
  source: 'example' | 'synthetic' | 'provided',
  doc: BuildDocument,
  numerical: NumericalDocument
) {
  const start = performance.now()
  const timings: Record<string, number> = {}
  function measure<T>(name: string, fn: () => T): T {
    const then = performance.now()
    const value = fn()
    timings[name] = Math.round((performance.now() - then) * 100) / 100
    return value
  }
  assert(doc.bindings.process, 'A linked combat process is required')
  const kernel = measure('buildIndex', () => new BuildKernel(doc))
  const resolved = measure('resolveActive', () => kernel.resolve())
  const rules = measure('synergyGraph', () => networkRules(kernel, resolved))
  const focus = rules.find((r) => r.match.next !== undefined)
  const routes = focus
    ? measure('activationPaths', () =>
        activationPaths({
          doc,
          id: focus.rule.id,
          threshold: focus.match.next!
        })
      )
    : undefined
  for (const path of routes?.paths ?? []) {
    const trial = kernel.resolve(path.plan)
    assert.deepEqual(trial.issues, [])
    assert.equal(trial.score, path.score)
    assert.deepEqual(trial.attributes, path.attributes)
    assert(trial.matches.find((m) => m.id === focus!.rule.id)!.count >= focus!.match.next!)
  }
  for (const row of rules.slice(0, 16)) {
    const expected = doc.components.filter((c) => isMember(c, row.rule)).map((c) => c.id)
    assert.deepEqual(row.members, new Set(expected))
  }
  const neighbors = measure('synergyNeighbors', () =>
    rules.length ? relatedRules(rules[0]!, rules, kernel.components).length : 0
  )
  const graph = measure('formulaGraph', () => formulaDependencies(numerical))
  const last = numerical.formulas.at(-1)
  if (last) {
    const node = graph.nodes.get(last.id)!
    const layout = dependencyLayout(graph, node)
    assert(layout.positions.has(node.key))
    assert(node.parents.every((p) => layout.positions.has(p)))
  }
  const report = measure('fullAnalysis', () => analyzeBuild(doc, { numerical }))
  const { games, valid } = verifyMatrix(report)
  const search = report.search!
  assert(search.checked <= doc.settings.limit)
  assert.equal(search.checked, search.valid + search.invalid)
  const opponent = report.matrix.find((m) => m.row === doc.active)!
  const impact = measure('liveMatch', () => measureImpact(doc, numerical, opponent.column))
  assert.deepEqual(impact.cell, opponent)
  const replay = measure('replay', () => traceDuel(doc, numerical, doc.active, opponent.column))
  assert.deepEqual(replay, impact.trace)
  const result = replay.result
  assert(result.trace.length <= 1500)
  if (!result.truncated && result.trace.length) {
    assert.deepEqual(replayState(result, result.trace.length - 1).after, result.values)
  }
  if (source === 'example') {
    assert.equal(opponent.wins, 47)
    const edited = structuredClone(doc)
    edited.loadouts[0]!.picks.relic![1] = 'wing'
    const changed = measureImpact(edited, numerical, opponent.column)
    assert.equal(changed.cell.wins, 100)
    assert.notEqual(replay.inputs.powerA, changed.trace.inputs.powerA)
  }
  if (source === 'synthetic') {
    assert.equal(games, 16128)
    assert.equal(graph.nodes.size, 521)
    assert.equal(report.archetypes!.rows.filter((r) => r.valid.length === 1).length, 64)
    // The kernel's work budget can stop enumeration before the configured candidate limit.
    assert(search.valid > 0 && search.best.length === doc.settings.top)
    assert(search.truncated && routes?.paths.length)
    const plan = routes.paths[0]!
    const updated = { ...doc, loadouts: [plan.plan, ...doc.loadouts.slice(1)] }
    const next = measure('applyPath', () => measureImpact(updated, numerical, opponent.column))
    for (const [input, attribute] of Object.entries(doc.bindings.self)) {
      assert.equal(next.trace.inputs[input], plan.attributes[attribute])
    }
    assert.notDeepEqual(next.trace.inputs, replay.inputs)
    for (const side of ['A', 'B']) {
      const delta = replay.inputs['tuned' + side + '253']! - replay.inputs['damage' + side]!
      assert(Math.abs(delta - 0.253) < 1e-8)
    }
    const over = { ...doc, settings: { ...doc.settings, runs: 5000 } }
    assert.throws(() => compareLoadouts(over, numerical, report.loadouts), /Matrix work limit/)
  }
  return {
    source,
    resultDigest: createHash('sha256')
      .update(JSON.stringify([report.matrix, report.archetypes, search.best, replay]))
      .digest('hex'),
    counts: {
      components: doc.components.length,
      synergies: rules.length,
      neighbors,
      archetypes: doc.archetypes?.length ?? 0,
      loadouts: doc.loadouts.length,
      valid,
      formulas: numerical.formulas.length,
      graphEdges: graph.count,
      tableRows: numerical.tables.reduce((n, t) => n + t.rows.length, 0),
      games,
      runsPerSeat: report.runs,
      seed: report.seed,
      candidates: search.checked,
      searchCapped: search.truncated,
      pathsChecked: routes?.checked ?? 0,
      pathsValidated: routes?.paths.length ?? 0,
      replayFrames: result.trace.length,
      replayCapped: result.truncated
    },
    milliseconds: { ...timings, totalWithAssertions: Math.round(performance.now() - start) }
  }
}

const doc = parseBuild(read(buildPath ?? example + '.build.json'))
const numerical = parseNumerical(read(numericalPath ?? example + '.numerical.json'))
const exampleReport = buildPath === undefined ? run('example', doc, numerical) : undefined
const large = exampleReport ? largeFixture(doc, numerical) : undefined
const reports: (ReturnType<typeof run> & { iteration: number; postGcHeapMiB?: number })[] = []
for (let iteration = 1; iteration <= Number(repeat); iteration++) {
  const report = large
    ? run('synthetic', large.doc, large.numerical)
    : run('provided', doc, numerical)
  if (iteration > 1)
    assert.equal(report.resultDigest, reports[0]!.resultDigest, 'Non-repeatable result')
  global.gc?.()
  reports.push({
    ...report,
    iteration,
    postGcHeapMiB: Math.round(process.memoryUsage().heapUsed / 1048576)
  })
}
if (exampleReport) reports.unshift({ ...exampleReport, iteration: 1 })
console.log(
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform + '-' + process.arch,
      reports,
      processPeakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024)
    },
    null,
    2
  )
)
