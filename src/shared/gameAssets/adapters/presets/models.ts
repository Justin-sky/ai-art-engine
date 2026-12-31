import { blankNumerical } from '../../simulation/numeric'
import { blankEconomy } from '../../economy/templates'
import type { Formula } from '../../economy/model'
import type { NumberProcess, NumberInput } from '../../simulation/types'
import type { AnalysisModels, Lang, Recognition, WorldKind } from '../../analysis/contract'
import { genreLabel } from '../../analysis/catalog'
import { combatModels } from './modelsCombat'
import { activityModels } from './modelsActivity'
import labels from './modelsLabels.json'

export type Label = keyof typeof labels.zh

function editor(r: Recognition, lang: Lang) {
  const genre = r.genres[0] ?? 'general'
  const name = genreLabel(genre, lang)
  const t = labels[lang]
  const heading = r.title.trim().slice(0, 128) + ' · ' + name
  const notes = [t.assumed, ...r.mechanics].join(' · ')
  const numerical = blankNumerical(heading + ' · ' + t.numbers)
  Object.assign(numerical, { id: 'sim_' + genre, runs: 64, notes })
  const economy = blankEconomy(lang)
  Object.assign(economy, { id: 'loop_' + genre, title: heading + ' · ' + t.economy, notes })
  const bindings: Record<string, string> = {}
  const process: NumberProcess = {
    id: 'play_' + genre,
    name,
    evidence: 'assumed',
    locals: [],
    steps: [],
    maxIterations: 12,
    until: 0,
    success: 0
  }
  numerical.processes.push(process)
  const named = (key: Label, side = '', label: Label = key) => ({
    id: key + side,
    name: (side ? (side === 'A' ? t.self : t.other) + ' · ' : '') + t[label],
    evidence: 'assumed' as const
  })
  function input(
    key: Label,
    value: number,
    max: number,
    unit = '',
    min = 0,
    label: Label = key,
    side = ''
  ): NumberInput {
    const row = { ...named(key, side, label), value, min, max, unit }
    numerical.inputs.push(row)
    return row
  }
  function formula(key: Label, formula: Formula, side = '', label: Label = key) {
    numerical.formulas.push({ ...named(key, side, label), formula })
  }
  function local(key: Label, initial: Formula = 0, side = '', label: Label = key) {
    process.locals.push({ ...named(key, side, label), initial })
  }
  function step(name: Label, set: Record<string, Formula>, when?: Formula) {
    process.steps.push({ name: t[name], set, ...(when != null ? { when } : {}) })
  }
  function finish(kind: WorldKind, keys: string[], limit: number, success: string, stop?: string) {
    for (const key of keys) bindings[key] = key
    process.maxIterations = limit
    process.success = success
    process.until = (stop ? '(' + stop + ') || ' : '') + 'iteration>=' + limit
    return kind
  }
  return {
    genre,
    r,
    name,
    heading,
    notes,
    t,
    numerical,
    economy,
    bindings,
    process,
    input,
    formula,
    local,
    step,
    finish
  }
}
export type ModelEditor = ReturnType<typeof editor>

/** Effects and positive grants only commit on success. Losing an attempt still costs one ticket. */
function progression({ economy, t, process }: ModelEditor, models: AnalysisModels) {
  const first = process.locals[0]!
  economy.settings = {
    ticks: 12,
    ticksPerDay: 4,
    daysPerPeriod: 3,
    players: 1,
    seed: 2026,
    runs: 12,
    track: 'tokens'
  }
  economy.resources = [
    {
      id: 'tickets',
      name: t.tickets,
      unit: t.attempts,
      scope: 'player',
      kind: 'energy',
      initial: 2,
      capacity: 6,
      overflow: 'clip',
      evidence: 'assumed'
    },
    {
      id: 'tokens',
      name: t.tokens,
      unit: t.points,
      scope: 'player',
      kind: 'currency',
      initial: 0,
      evidence: 'assumed'
    }
  ]
  economy.states = [
    { id: 'upgrades', name: t.research, kind: 'counter', scope: 'player', initial: 0 },
    {
      id: 'outcome',
      name: t.last + ' · ' + first.name,
      kind: 'record',
      scope: 'player',
      initial: 0
    }
  ]
  economy.modules.push(
    ...[
      ['supply', t.refill],
      ['activity', process.name],
      ['redeem', t.exchange]
    ].map(([id, name]) => ({ id: id!, name: name!, parent: 'root', ports: [] }))
  )
  economy.params = [
    { key: 'stamina', name: t.stamina, value: 3, min: 1, max: 6, step: 1, evidence: 'assumed' },
    { key: 'reward', name: t.reward, value: 10, min: 1, max: 100, step: 1, evidence: 'assumed' },
    { key: 'expense', name: t.expense, value: 24, min: 1, max: 100, step: 1, evidence: 'assumed' }
  ]
  economy.rules = [
    {
      id: 'refill',
      name: t.refill,
      module: 'supply',
      at: 0,
      every: 4,
      postings: [{ resource: 'tickets', amount: 'floor(stamina)' }]
    },
    {
      id: 'attempt',
      name: process.name,
      module: 'activity',
      at: 0,
      every: 1,
      when: 'tickets>=1',
      postings: [
        { resource: 'tickets', amount: -1 },
        { resource: 'tokens', amount: 'floor(reward + upgrades)' }
      ]
    },
    {
      id: 'exchange',
      name: t.bonusGoal,
      module: 'redeem',
      at: 0,
      every: 1,
      when: 'tokens>=floor(expense)',
      postings: [{ resource: 'tokens', amount: '-floor(expense)' }],
      effects: [{ state: 'upgrades', op: 'add', value: 1 }]
    }
  ]
  for (const rule of economy.rules) rule.evidence = 'assumed'
  economy.scenarios = [
    { id: 'tight', name: t.pressure, params: { stamina: 2, expense: 32 } },
    { id: 'fast', name: t.growth, params: { stamina: 4, reward: 14 } }
  ]
  economy.simulation = {
    schema: 'simulation@1',
    ...(models.build ? { build: { opponent: models.build.loadouts[1]!.id } } : {}),
    processes: [{ rule: 'attempt', process: process.id, record: { outcome: first.id } }],
    track: ['tickets', 'tokens', 'upgrades', 'outcome']
  }
}

/** Produces regular editable documents. The recognition profile is never consulted by execution. */
export function createModels(recognition: Recognition, lang: Lang): AnalysisModels {
  const ctx = editor(recognition, lang)
  const { numerical, economy, bindings } = ctx
  const activity = activityModels(ctx)
  const models: AnalysisModels = {
    numerical,
    economy,
    bindings,
    ...(activity ? { worldKind: activity } : combatModels(ctx))
  }
  progression(ctx, models)
  if (recognition.genres.includes('idle')) {
    ctx.input('perHour', 1, 100)
    ctx.input('offlineHours', 4, 48, 'h')
    ctx.input('offlineCap', 8, 48, 'h')
    ctx.formula('idleYield', 'floor(perHour*min(offlineHours,offlineCap))')
    economy.simulation!.outputs = { offlineGrant: 'idleYield' }
    economy.rules.unshift({
      id: 'offline',
      name: ctx.t.idleYield,
      module: 'supply',
      at: 0,
      every: 4,
      evidence: 'assumed',
      postings: [{ resource: 'tokens', amount: 'offlineGrant' }]
    })
  }
  return models
}
