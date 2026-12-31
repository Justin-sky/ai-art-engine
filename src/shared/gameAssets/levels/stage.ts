import { BuildKernel, mapBuildInputs, selectLoadout, validateBindings } from '../build/kernel'
import { prepareDraftSequence, type DraftTrace } from '../draft/kernel'
import type { DraftConfig, DraftMove, DraftPolicy, DraftRun } from '../draft/types'
import { createMxRng } from '../machinationsV2'
import {
  ensure,
  expression,
  NumericalKernel,
  processSeed,
  valueOf,
  type Values
} from '../simulation/numeric'
import { dependencyKeys, processReferences } from '../simulation/probe'
import type { TrialProject } from './trials'
import type { Level, LevelStep } from './types'
import { validateLevelSimulation } from './validate'

export type StagePolicy = DraftPolicy | 'off'
export type StageDefaults = Pick<DraftRun, 'tag' | 'target' | 'refresh'> & {
  stage: string
  samples: number
}
export type StageStatus = 'clear' | 'failed' | 'limit' | 'pending'
export interface StageJob {
  project: Pick<TrialProject, 'numerical' | 'build' | 'seed'>
  level: Level
  loadout?: string
  draft?: DraftConfig
  run?: DraftRun
}
export interface StageFrame {
  id: string
  name?: string
  event?: string
  process?: string
  seed?: number
  status: StageStatus
  iterations?: number
  inputs?: Values
  outputs?: Values
  carried?: Values
  missed?: { source: string; phase: 'before' | 'after'; when: string | number; seed: number }[]
  /** Indices into the single draft trace, including the pending decision. */
  before: number[]
  after: number[]
}
export interface StageReplay {
  stage: string
  seed: number
  policy: StagePolicy | 'manual'
  status: StageStatus
  frames: StageFrame[]
  draft?: DraftTrace
  state: Values
}
export interface StageOptions {
  moves?: DraftMove[]
  refresh?: number
  /** Omit bulky frame snapshots for batch runs. */
  compact?: boolean
}
export function stageHasDraws(level: Level) {
  return !!level.simulation?.steps.some((s) => s.before?.length || s.after?.length)
}

function bindings({ project: { build, numerical }, loadout, level }: StageJob) {
  const opponent = level.simulation?.opponent
  if (!build) {
    ensure(!loadout && !opponent, 'Missing build model')
    return {}
  }
  validateBindings(build, numerical)
  const engine = new BuildKernel(build)
  const own = engine.resolve(selectLoadout(build, loadout), false)
  const other = opponent ? engine.resolve(selectLoadout(build, opponent), false) : undefined
  ensure(!own.issues.length && !other?.issues.length, 'Invalid stage loadout')
  return mapBuildInputs(build, own, other)
}

/** Only the ordered plan defines completion. Labels, genre, wave counts, and
 * independent trial results never supply an implicit win condition. */
export function prepareStage(job: StageJob) {
  const { project, level, draft } = job
  const count = validateLevelSimulation(level)
  const model = level.simulation!
  const kernel = new NumericalKernel(project.numerical)
  const defaults = new Map(project.numerical.inputs.map((i) => [i.id, i]))
  const initial: Values = { ...bindings(job) }
  const persistent = new Set(Object.keys(initial))
  function checkInput(key: string, value?: number) {
    const input = defaults.get(key)
    ensure(input, 'Unknown stage input · ' + key)
    if (value !== undefined)
      ensure(
        Number.isFinite(value) &&
          value >= (input.min ?? -Infinity) &&
          value <= (input.max ?? Infinity),
        'Stage input out of range · ' + key
      )
  }
  function initialize(key: string, value: number) {
    checkInput(key, value)
    ensure(!persistent.has(key), 'Input already bound · ' + key)
    initial[key] = value
    persistent.add(key)
  }
  for (const [k, v] of Object.entries(model.initial ?? {})) initialize(k, v)
  for (const [k, field] of Object.entries(model.fromLevel ?? {})) initialize(k, level[field]!)
  for (const input of Object.values(model.effects ?? {})) checkInput(input)
  const seed = job.run?.seed ?? project.seed
  ensure(Number.isSafeInteger(seed), 'Invalid stage seed')
  const loadout = job.loadout ?? project.build?.active
  const picks = project.build ? selectLoadout(project.build, loadout).picks : {}
  const pool =
    draft?.stagePools && Object.hasOwn(draft.stagePools, level.id)
      ? draft.stagePools[level.id]
      : draft?.defaultPool
  const run: DraftRun = {
    pool: pool ?? '',
    seed,
    fighter: picks.fighter?.[0],
    equipment: Object.values(picks).flat(),
    ...job.run
  }
  ensure(!count || draft, 'This stage needs a draft')
  const variables = [...defaults.keys(), ...project.numerical.formulas.map((f) => f.id)]
  const rules = model.steps
    .flatMap((s) => [...(s.before ?? []), ...(s.after ?? [])])
    .map((choice) => {
      const { when, ...rule } = choice
      if (when !== undefined) expression(when, new Set(variables), 'Draw · ' + choice.source, true)
      return rule
    })
  const sequence = count && draft ? prepareDraftSequence(draft, run, rules) : undefined
  const cards = new Map(draft?.cards.map((c) => [c.id, c]))
  const effectMap = { ...draft?.simulation?.inputs, ...model.effects }
  const effectInput = (key: string) => (Object.hasOwn(effectMap, key) ? effectMap[key]! : key)
  const partial = new Set<string>()
  const effectKeys = new Set<string>()
  const groups = new Set(
    sequence?.plan.flatMap(({ group, refreshGroup }) =>
      refreshGroup ? [group, refreshGroup] : [group]
    )
  )
  const inspected = new Set<string>()
  for (const group of groups) {
    for (const [id] of draft!.groups[group]!) {
      if (inspected.has(id)) continue
      inspected.add(id)
      const card = cards.get(id)!
      if (card.partial) partial.add(id)
      for (const effect of Object.keys(card.effects ?? {})) {
        const key = effectInput(effect)
        checkInput(key)
        persistent.add(key)
        effectKeys.add(key)
      }
    }
  }
  const events = new Map(level.events?.map((event) => [event.id, event]))
  const used = new Set<string>()
  let work = count
  const plan = model.steps.map((step) => {
    for (const { when } of [...(step.before ?? []), ...(step.after ?? [])]) {
      if (when === undefined) continue
      work += variables.length + 1
      const refs = dependencyKeys(
        project.numerical,
        String(when).match(/[A-Za-z_][A-Za-z_0-9]*/g) ?? []
      )
      for (const key of refs) used.add(key)
    }
    const process = step.process && kernel.processes.get(step.process)
    const name = step.name ?? (step.event ? events.get(step.event)?.name : undefined)
    if (!step.process) return { step, name, reads: [] as string[], stream: '' }
    ensure(process, 'Unknown stage process · ' + step.process)
    const refs = dependencyKeys(project.numerical, processReferences(process))
    const reads = [...refs].filter((k) => defaults.has(k))
    for (const key of reads) used.add(key)
    for (const [key, local] of Object.entries(step.carry ?? {})) {
      checkInput(key)
      ensure(
        process.locals.some((v) => v.id === local),
        'Unknown carry local · ' + local
      )
      persistent.add(key)
    }
    for (const [key, v] of Object.entries(step.inputs ?? {})) {
      checkInput(key, v)
      ensure(refs.has(key), 'Unused step input · ' + key)
    }
    work +=
      defaults.size +
      project.numerical.formulas.length +
      process.locals.length +
      process.maxIterations *
        (1 + process.steps.reduce((n, s) => n + 1 + Object.keys(s.set).length, 0))
    const stream = JSON.stringify([level.id, step.id, step.process])
    return { step, name, reads, stream }
  })
  for (const { step } of plan)
    for (const k of Object.keys(step.inputs ?? {}))
      ensure(!persistent.has(k), 'Step would replace persistent input · ' + k)
  for (const key of effectKeys) ensure(used.has(key), 'Unused card input · ' + key)
  ensure(work <= 10_000_000, 'Stage simulation too large')
  const policies: StagePolicy[] = ['off']
  if (sequence) {
    policies.push('priority', 'random')
    if (run.tag) {
      ensure(
        draft!.cards.some((c) => c.tags?.includes(run.tag!)),
        'Unknown draft tag'
      )
      policies.push('tag')
    }
  }

  function play(
    policy: StagePolicy | 'manual',
    sampleSeed = seed,
    options: StageOptions = {}
  ): StageReplay {
    ensure(Number.isSafeInteger(sampleSeed), 'Invalid stage seed')
    ensure(
      policy === 'manual' ? sequence : policies.includes(policy),
      'Unavailable stage policy · ' + policy
    )
    const { moves = [], refresh = 0, compact = false } = options
    ensure(
      Array.isArray(moves) &&
        moves.length <= count &&
        (policy === 'manual' || (!moves.length && !refresh)),
      'Unexpected stage choices'
    )
    const session = policy === 'off' ? undefined : sequence!.begin(sampleSeed, policy, !compact)
    const state = { ...initial }
    const result: StageReplay = {
      stage: level.id,
      seed: sampleSeed,
      policy,
      status: 'clear',
      frames: [],
      draft: session?.trace,
      state
    }
    let cursor = 0
    function draw(frame: StageFrame, step: LevelStep, phase: 'before' | 'after') {
      if (!session) return true
      const choices = step[phase] ?? []
      for (const [i, { when, source }] of choices.entries()) {
        if (when !== undefined) {
          const eventSeed = processSeed(sampleSeed, JSON.stringify([level.id, step.id, phase, i]))
          const values = kernel.evaluate({ ...state, ...step.inputs })
          if (!valueOf(when, values, createMxRng(eventSeed))) {
            session.miss()
            const missed = (frame.missed ??= [])
            missed.push({ source, phase, when, seed: eventSeed })
            continue
          }
        }
        frame[phase].push(cursor)
        const move = moves[cursor]
        ensure(cursor >= moves.length || move, 'Missing stage choice')
        const decision = session.draw(move, move ? 0 : refresh)
        if (session.trace.current) return false
        cursor++
        // The trace contains cumulative totals. Apply only this decision's deltas
        // so carrying a resource forward never grants an earlier reward twice.
        for (const id of decision.selected) {
          for (const [effect, delta] of Object.entries(cards.get(id)!.effects ?? {})) {
            const key = effectInput(effect)
            state[key] = (state[key] ?? defaults.get(key)!.value) + delta
            checkInput(key, state[key])
          }
        }
      }
      return true
    }
    for (const { step, name, reads, stream } of plan) {
      const frame: StageFrame = {
        id: step.id,
        name,
        event: step.event,
        process: step.process,
        status: 'clear',
        before: [],
        after: []
      }
      result.frames.push(frame)
      if (!draw(frame, step, 'before')) frame.status = 'pending'
      else if (step.process) {
        const values = kernel.evaluate({ ...state, ...step.inputs })
        // No draft or earlier process can consume another step's random numbers.
        frame.seed = processSeed(sampleSeed, stream)
        const r = kernel.run(step.process, values, createMxRng(frame.seed))
        frame.iterations = r.iterations
        frame.status = !r.stopped ? 'limit' : r.success ? 'clear' : 'failed'
        if (!compact) {
          frame.inputs = Object.fromEntries(reads.map((key) => [key, values[key]!]))
          frame.outputs = r.values
        }
        if (frame.status === 'clear') {
          for (const [key, local] of Object.entries(step.carry ?? {})) {
            checkInput(key, r.values[local]!)
            state[key] = r.values[local]!
            if (!compact) (frame.carried ??= {})[key] = state[key]!
          }
        }
      }
      if (frame.status === 'clear' && !draw(frame, step, 'after')) frame.status = 'pending'
      if (frame.status !== 'clear') {
        result.status = frame.status
        break
      }
    }
    ensure(
      cursor >= moves.length && (!refresh || result.status === 'pending'),
      'Choices beyond stage end'
    )
    return result
  }
  return {
    stage: level.id,
    seed,
    loadout,
    policies,
    work,
    play,
    partial: [...partial],
    run: sequence ? run : undefined
  }
}
