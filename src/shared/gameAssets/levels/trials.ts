import { trialAdapter, playAdapters, type AdapterTrialStats } from '../adapters/play'
import type { AnalysisProject } from '../analysis/project'
import { compareLoadouts } from '../build/analyze'
import { classifyLoadouts } from '../build/archetypes'
import { BuildKernel, mapBuildInputs, selectLoadout, validateBindings } from '../build/kernel'
import { simulateEconomy } from '../economy/experiment'
import { createMxRng } from '../machinationsV2'
import { ensure, NumericalKernel, processSeed, type Values } from '../simulation/numeric'
import { dependencyKeys, processReferences } from '../simulation/probe'
import type { Level, LevelSet } from './types'
import { freeProcessInputs, processFields, type ProcessMapping } from './processInputs'

export type TrialProject = Pick<
  AnalysisProject,
  'lang' | 'numerical' | 'build' | 'economy' | 'seed'
>

export interface LevelTrial extends AdapterTrialStats {
  kind: NonNullable<Level['trial']>['kind']
  levelId: string
  loadout: string
  opponent: string
  seed: number
  process: string
  games: number
  wins: number
  draws: number
  losses: number
  timeouts: number
  /** Win frequency, with no partial credit for a draw. */
  rate: number
  meanSteps: number
  maxSteps: number
  notes: string[]
  economy?: {
    ticks: number
    attempts: number
    wins: number
    balances: {
      id: string
      name: string
      opening: number
      issued: number
      consumed: number
      closing: number
    }[]
  }
}

/** Saved builds are independent sparring opponents. Their order carries no progression semantics. */
export function duelLevels(p: AnalysisProject): LevelSet | undefined {
  const { build, numerical } = p
  const process = numerical.processes.find((x) => x.id === build?.bindings.process)
  if (
    !build ||
    !process ||
    !Object.keys(build.bindings.self).length ||
    !Object.keys(build.bindings.other).length
  )
    return
  validateBindings(build, numerical)
  const engine = new BuildKernel(build)
  const zh = p.lang === 'zh'
  return {
    schema: 'levels@1',
    evidence: 'synthetic',
    name: zh ? '构筑对练' : 'Loadout matchups', // cjk-ok
    source: build.title + ' · ' + numerical.title + ' / ' + process.id,
    notes: [
      zh
        ? '每套已保存的构筑都是独立对手。对练顺序和胜率仅用于模型比较，不代表正式关卡或实测结果。' // cjk-ok
        : 'Each saved loadout is an independent opponent. These matchups and simulated rates do not describe live levels or measured results.'
    ],
    levels: classifyLoadouts(build).map(({ loadout, assignment }): Level => {
      const { id, name } = loadout
      const { attributes, issues } = engine.resolve(loadout, false)
      const base = { id, name, kind: assignment?.name, source: build.id + '.loadouts / ' + id }
      if (issues.length) return { ...base, warnings: issues.map((v) => v.code + ' · ' + v.id) }
      return {
        ...base,
        goal: process.name + ' · ' + process.success,
        hp: attributes.life ?? attributes.health ?? attributes.hp,
        attack: attributes.atk ?? attributes.attack,
        defense: attributes.def ?? attributes.defense ?? attributes.armor,
        trial: { kind: 'duel', opponent: id }
      }
    })
  }
}

/** Run the linked single-player economy once. Its clock, resource rules, and random
 * streams are independent of the mirrored comparison or fixed-panel battle sample. */
function economyTrial(p: TrialProject, report: LevelTrial, opponent?: string) {
  const { economy, numerical, build } = p
  const s = economy.simulation
  const links = s?.processes?.filter((x) => x.process === report.process)
  if (!s || economy.settings.players !== 1 || links?.length !== 1 || !links[0]?.rule) return
  if (opponent && playAdapters.some((adapter) => adapter.excludeDuelEconomy?.(economy.id))) return
  if (!build && s.snapshot?.build) return
  const key = 'process.' + links[0].rule
  const zh = p.lang === 'zh'
  try {
    const plan = { ...economy, simulation: { ...s, build: opponent ? { opponent } : undefined } }
    const { metrics, balances } = simulateEconomy(plan, {
      numerical,
      build,
      seed: p.seed,
      limit: 0
    })
    const names = new Map(economy.resources.map((x) => [x.id, x.name]))
    report.economy = {
      ticks: economy.settings.ticks,
      attempts: metrics[key + '.attempts'] ?? 0,
      wins: metrics[key + '.success'] ?? 0,
      balances: balances.map(({ resource: id, opening, issued, consumed, closing }) => ({
        id,
        name: names.get(id) ?? id,
        opening,
        issued,
        consumed,
        closing
      }))
    }
    report.notes.push(
      zh
        ? '资源收支来自一次独立的经济循环，按模型规则结算，未将对战胜率直接换算成收益。' // cjk-ok
        : 'Balances come from one independent economy run using its own settlement rules.'
    )
  } catch (e) {
    report.notes.push((zh ? '经济联动失败' : 'Economy run failed') + ' · ' + String(e)) // cjk-ok
  }
}

/** An explicit input override runs only the selected model process. No stage completion
 * or payout can be inferred from the outcome of an arbitrary process. */
export function runLevelProcess(
  p: TrialProject,
  level: Level,
  id: string,
  mapping: ProcessMapping[]
) {
  const { numerical, build, seed } = p
  const kernel = new NumericalKernel(numerical)
  const process = kernel.processes.get(id)
  ensure(process, 'Unknown process · ' + id)
  const free = new Set(freeProcessInputs(p, id).map((v) => v.id))
  const references = dependencyKeys(numerical, processReferences(process))
  ensure(mapping.length, 'Missing input mapping')
  const overrides: Values = Object.create(null)
  const applied = mapping.map(({ field, input }) => {
    ensure(
      processFields.includes(field) && Number.isFinite(level[field]),
      'Missing level field · ' + field
    )
    ensure(free.delete(input), 'Unknown, bound or duplicate input · ' + input)
    const value = level[field]!
    overrides[input] = value
    return { field, input, value, referenced: references.has(input) }
  })
  const engine = build && new BuildKernel(build)
  const own = engine?.resolve(undefined, false)
  const target = p.economy.simulation?.build?.opponent
  const other =
    engine && target ? engine.resolve(selectLoadout(engine.doc, target), false) : undefined
  if (build && own) {
    validateBindings(build, numerical)
    ensure(!own.issues.length && !other?.issues.length, 'Invalid loadout')
    Object.assign(overrides, mapBuildInputs(build, own, other))
  }
  const values = kernel.evaluate(overrides)
  return {
    process: id,
    seed,
    loadout: own?.name,
    opponent: other?.name,
    applied,
    ...sampleProcess(kernel, values, id, seed)
  }
}

function sampleProcess(
  kernel: NumericalKernel,
  values: Values,
  id: string,
  seed: number,
  timedOut?: (values: Values) => boolean
) {
  const process = kernel.processes.get(id)!
  const games = kernel.document.runs
  const stream = processSeed(seed, id)
  let wins = 0,
    steps = 0,
    timeouts = 0
  for (let i = 0; i < games; i++) {
    const r = kernel.run(id, values, createMxRng((stream + 7919 * i) >>> 0))
    wins += Number(r.success)
    steps += r.iterations
    if (!r.stopped || (r.iterations === process.maxIterations && timedOut?.(r.values))) timeouts++
  }
  return {
    games,
    wins,
    timeouts,
    rate: wins / games,
    meanSteps: steps / games,
    maxSteps: process.maxIterations
  }
}

/** A single comparison is cheap enough for an interactive request. Never run the
 * entire matchup matrix or search a build space when changing the selected level. */
export function runLevelTrial(p: TrialProject, level: Level, loadout?: string): LevelTrial {
  const { numerical, seed } = p
  const { trial, id: levelId } = level
  const zh = p.lang === 'zh'
  ensure(trial, 'No linked encounter · ' + levelId)
  ensure(!loadout || p.build, 'Missing build model')
  const build = p.build && { ...p.build, active: loadout ?? p.build.active }
  const engine = build && new BuildKernel(build)
  const own = engine?.resolve(undefined, false)
  if (own) ensure(!own.issues.length, 'Invalid loadout · ' + own.id)
  if (trial.kind === 'duel') {
    ensure(build && engine && own, 'Missing duel loadouts')
    const other = engine.resolve(selectLoadout(build, trial.opponent), false)
    ensure(!other.issues.length, 'Invalid opponent · ' + other.id)
    const [cell] = compareLoadouts({ ...build, settings: { ...build.settings, seed } }, numerical, [
      own,
      other
    ])
    ensure(cell, 'Missing duel sample')
    const process = numerical.processes.find((x) => x.id === build.bindings.process)!
    const report: LevelTrial = {
      kind: 'duel',
      levelId,
      seed,
      loadout: own.name,
      opponent: other.name,
      process: process.id,
      maxSteps: process.maxIterations,
      games: cell.games,
      wins: cell.wins,
      draws: cell.draws,
      losses: cell.losses,
      timeouts: cell.timeouts,
      rate: cell.rate,
      meanSteps: cell.meanSteps,
      notes: [
        zh
          ? '每个种子交换双方位置各战一次。胜率按胜场除以总场次计算，平局计入总场次。' // cjk-ok
          : 'Both seats are played for each seed. Wins are divided by all games, including draws.'
      ]
    }
    if (own.id === other.id)
      report.notes.push(zh ? '双方使用同一套构筑。' : 'Both sides use the same loadout.') // cjk-ok
    economyTrial({ ...p, build }, report, other.id)
    return report
  }

  const adapter = trialAdapter(trial.kind)
  ensure(
    adapter && adapter.model === numerical.id && adapter.valid(trial),
    'Missing encounter model · ' + numerical.id
  )
  return adapter.run({ ...p, build }, level, own, { sampleProcess, economyTrial })
}

export interface TrialSupport {
  sampleProcess: typeof sampleProcess
  economyTrial: typeof economyTrial
}
