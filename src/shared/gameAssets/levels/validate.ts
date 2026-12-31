import { trialAdapter } from '../adapters/play'
import { ensure, entries, isKey } from '../simulation/numeric'
import { draftLimits, validateDraft, validateDraw } from '../draft/validate'
import { processFields } from './processInputs'
import type { Level, LevelSet } from './types'

function array<T>(a: T[] | undefined, max: number): T[] {
  if (a === undefined) return []
  ensure(Array.isArray(a) && a.length <= max, 'Invalid level list or limit exceeded')
  return a
}
function str(v: unknown, max = 4096) {
  ensure(typeof v === 'string' && v.length <= max, 'Invalid level text')
}
function id(v: string) {
  str(v, 256)
  ensure(v.trim(), 'Missing level key')
}
function numbers(...values: unknown[]) {
  ensure(
    values.every((v) => v === undefined || Number.isFinite(v)),
    'Invalid level number'
  )
}
function texts(...values: unknown[]) {
  for (const v of values) if (v !== undefined) str(v)
}
function strings(values: string[] | undefined) {
  for (const value of array(values, 20000)) str(value)
}

function fields(record: object, allowed: string[]) {
  ensure(
    record &&
      typeof record === 'object' &&
      !Array.isArray(record) &&
      Object.keys(record).every((k) => allowed.includes(k)),
    'Invalid stage simulation fields'
  )
}
export function validateLevelSimulation(level: Level) {
  const model = level.simulation
  ensure(model, 'Missing stage simulation · ' + level.id)
  fields(model, ['initial', 'fromLevel', 'effects', 'opponent', 'evidence', 'steps'])
  ensure(
    model.evidence === undefined || ['configured', 'synthetic', 'assumed'].includes(model.evidence),
    'Invalid simulation evidence'
  )
  if (model.opponent !== undefined) id(model.opponent)
  for (const [key, value] of entries(model.initial, 'initial', 512))
    ensure(Number.isFinite(value), 'Invalid initial input · ' + key)
  for (const [key, field] of entries(model.fromLevel, 'fromLevel', 512))
    ensure(
      processFields.includes(field) &&
        Number.isFinite(level[field]) &&
        !Object.hasOwn(model.initial ?? {}, key),
      'Missing or ambiguous level input · ' + key
    )
  if (model.effects !== undefined) {
    const effects = model.effects
    ensure(
      effects &&
        typeof effects === 'object' &&
        !Array.isArray(effects) &&
        Object.keys(effects).length <= 4096,
      'Invalid stage effects'
    )
    for (const [key, input] of Object.entries(effects)) {
      id(key)
      ensure(
        !Object.hasOwn(Object.prototype, key) && key !== 'prototype' && isKey(input),
        'Invalid effect input · ' + key
      )
    }
  }
  const events = new Map<string, number>()
  for (const e of array(level.events, 100000)) events.set(e.id, (events.get(e.id) ?? 0) + 1)
  const ids = new Set<string>()
  let draws = 0
  for (const step of array(model.steps, 512)) {
    fields(step, ['id', 'name', 'event', 'before', 'process', 'inputs', 'carry', 'after'])
    id(step.id)
    ensure(!ids.has(step.id), 'Duplicate simulation step · ' + step.id)
    ids.add(step.id)
    texts(step.name)
    if (step.event !== undefined) {
      id(step.event)
      ensure(events.get(step.event) === 1, 'Missing or ambiguous event · ' + step.event)
    }
    const rules = [...array(step.before, 64), ...array(step.after, 64)]
    for (const draw of rules) {
      ensure(draw && typeof draw === 'object' && !Array.isArray(draw), 'Invalid stage draw')
      const { when, ...rule } = draw
      validateDraw(rule)
      ensure(
        when === undefined ||
          Number.isFinite(when) ||
          (typeof when === 'string' && when.trim() && when.length <= 512),
        'Invalid draw condition · ' + rule.source
      )
    }
    draws += rules.length
    ensure(draws <= draftLimits.rounds * 2, 'Too many draws')
    if (step.process === undefined)
      ensure(
        rules.length && step.inputs === undefined && step.carry === undefined,
        'Missing step process · ' + step.id
      )
    else ensure(isKey(step.process), 'Invalid step process · ' + step.id)
    for (const [key, value] of entries(step.inputs, 'inputs', 512))
      ensure(Number.isFinite(value), 'Invalid step input · ' + key)
    for (const [key, local] of entries(step.carry, 'carry', 512))
      ensure(isKey(local), 'Invalid carry local · ' + key)
  }
  ensure(
    model.steps?.some((step) => step.process),
    'Stage requires a process with a success condition'
  )
  return draws
}

/** Validate the same shape at the file, project and canvas boundaries. */
export function validateLevels(value: unknown): asserts value is LevelSet {
  const data = value as LevelSet
  ensure(
    data?.schema === 'levels@1' && ['configured', 'assumed', 'synthetic'].includes(data.evidence),
    'Invalid levels@1'
  )
  str(data.name)
  str(data.source)
  strings(data.notes)
  if (data.draft !== undefined) validateDraft(data.draft)
  let events = 0,
    edges = 0,
    items = 0,
    cells = 0
  ensure(Array.isArray(data.levels) && data.levels.length, 'Empty level set')
  for (const l of array(data.levels, 20000)) {
    id(l.id)
    texts(l.name, l.chapter, l.kind, l.source, l.goal, l.cost)
    numbers(l.power, l.hp, l.attack, l.defense, l.threshold, l.unlock, l.waveCount)
    if (l.waveCount !== undefined)
      ensure(Number.isSafeInteger(l.waveCount) && l.waveCount >= 0, 'Invalid wave count')
    strings(l.rewards)
    strings(l.warnings)
    if (l.simulation !== undefined) items += validateLevelSimulation(l) + l.simulation.steps.length
    for (const from of array(l.requires, 20000)) {
      id(from)
      edges++
    }
    if (l.trial !== undefined) {
      const t = l.trial
      ensure(t && typeof t === 'object' && !Array.isArray(t), 'Invalid level trial')
      if (t.kind === 'duel') id(t.opponent)
      else ensure(trialAdapter(t.kind)?.valid(t), 'Invalid level trial')
    }
    if (l.map !== undefined) {
      const rows = array(l.map.rows, 512)
      ensure(
        rows.length &&
          rows[0] &&
          rows.every(
            (s) =>
              typeof s === 'string' &&
              s.length === rows[0]!.length &&
              s.length <= 512 &&
              /^[#.SE]+$/.test(s)
          ),
        'Invalid level grid'
      )
      const all = rows.join('')
      ensure(
        all.split('S').length === 2 && all.split('E').length === 2,
        'Grid requires one S and one E'
      )
      cells += all.length
    }
    for (const e of array(l.events, 100000)) {
      events++
      id(e.id)
      texts(e.name, e.kind, e.source)
      numbers(e.time, e.level)
      strings(e.rewards)
      strings(e.drops)
      for (const g of array(e.groups, 10000)) {
        items++
        id(g.id)
        texts(g.weightGroup)
        numbers(g.time)
        ensure(Array.isArray(g.batches), 'Missing batches')
        for (const b of array(g.batches, 10000)) {
          items++
          id(b.id)
          numbers(b.time, b.count, b.interval)
        }
      }
    }
    ensure(
      events <= 100000 && edges <= 200000 && items <= 500000 && cells <= 4000000,
      'Level limit exceeded'
    )
  }
  ensure(
    new TextEncoder().encode(JSON.stringify(data)).length <= 64 * 1024 * 1024,
    'Levels > 64 MiB'
  )
}
