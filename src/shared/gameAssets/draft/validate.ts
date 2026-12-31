import { playAdapter } from '../adapters/play'
import { processFields } from '../levels/processInputs'
import type { DraftConfig, DraftDraw } from './types'

export const draftLimits = {
  bytes: 16 * 1024 * 1024,
  cards: 4096,
  groups: 2048,
  entries: 200000,
  pools: 512,
  rounds: 200,
  pickLimit: 1000000,
  offer: 12,
  refreshes: 20
} as const

function check(condition: unknown, field: string, reason = 'Invalid value'): asserts condition {
  if (!condition) throw new Error(reason + ' · ' + field)
}
function text(value: unknown, path: string, max = 256) {
  check(
    typeof value === 'string' && value.trim() && value.length <= max,
    path,
    'Expected non-empty text'
  )
}
function key(value: string, path: string) {
  text(value, path)
  check(
    value.trim() === value && !Object.hasOwn(Object.prototype, value) && value !== 'prototype',
    path,
    'Invalid key'
  )
}
function whole(value: number, path: string, min: number, max: number) {
  check(
    Number.isSafeInteger(value) && value >= min && value <= max,
    path,
    'Expected an integer in ' + min + '–' + max
  )
}
function amount(value: number, path: string, min = 0) {
  check(Number.isFinite(value) && value >= min && value <= Number.MAX_SAFE_INTEGER, path)
}
function array<T>(values: T[], path: string, max: number, min = 0) {
  check(
    Array.isArray(values) && values.length >= min && values.length <= max,
    path,
    'Expected ' + min + '–' + max + ' entries'
  )
  return values
}
function entries<T>(value: Record<string, T>, path: string, max: number, min = 0) {
  check(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null),
    path,
    'Expected object'
  )
  const pairs = Object.entries(value)
  check(
    pairs.length >= min && pairs.length <= max,
    path,
    'Expected ' + min + '–' + max + ' entries'
  )
  for (const [id] of pairs) key(id, path + '.' + id)
  return pairs
}
function fields(value: object, path: string, allowed: string[]) {
  for (const [id] of entries(value as Record<string, unknown>, path, allowed.length))
    check(allowed.includes(id), path + '.' + id, 'Unknown field')
}
function references(values: string[] | undefined, path: string, known?: Set<string>) {
  if (values === undefined) return
  const seen = new Set<string>()
  for (const v of array(values, path, 512)) {
    key(v, path)
    check(!seen.has(v), path + ' · ' + v, 'Duplicate reference')
    check(!known || known.has(v), path + ' · ' + v, 'Unknown reference')
    seen.add(v)
  }
}

export function validateDraw(draw: DraftDraw) {
  fields(draw, 'draw', ['source', 'group', 'refreshGroup', 'offer', 'take', 'refreshes'])
  text(draw.source, 'draw.source')
  for (const group of [draw.group, draw.refreshGroup])
    if (group !== undefined) key(group, 'draw.group')
  if (draw.offer !== undefined) whole(draw.offer, 'draw.offer', 1, draftLimits.offer)
  if (draw.take !== undefined) whole(draw.take, 'draw.take', 1, draw.offer ?? draftLimits.offer)
  if (draw.refreshes !== undefined)
    whole(draw.refreshes, 'draw.refreshes', 0, draftLimits.refreshes)
}

/** Keep file import, project loading, worker execution and form validation consistent. */
export function validateDraft(value: unknown): asserts value is DraftConfig {
  const d = value as DraftConfig
  check(d?.schema === 'draft@1', 'draft@1', 'Invalid schema')
  fields(d, 'draft', [
    'schema',
    'name',
    'source',
    'evidence',
    'notes',
    'offer',
    'take',
    'refreshes',
    'cost',
    'budget',
    'slots',
    'cards',
    'groups',
    'pools',
    'surpriseGroups',
    'defaultPool',
    'stagePools',
    'mode',
    'simulation'
  ])
  text(d.name, 'name')
  text(d.source, 'source', 4096)
  check(['configured', 'assumed', 'synthetic'].includes(d.evidence), 'evidence')
  const adapter = playAdapter(d.mode)
  check(adapter, 'mode')
  if (d.notes !== undefined)
    for (const note of array(d.notes, 'notes', 1024)) text(note, 'notes', 4096)
  whole(d.offer, 'offer', 1, draftLimits.offer)
  whole(d.take, 'take', 1, d.offer)
  whole(d.refreshes, 'refreshes', 0, draftLimits.refreshes)
  amount(d.cost, 'cost')
  amount(d.budget, 'budget')
  const cards = new Set<string>()
  for (const [i, c] of array(d.cards, 'cards', draftLimits.cards, 1).entries()) {
    const path = 'cards[' + i + ']'
    fields(c, path, [
      'id',
      'name',
      'kind',
      'slot',
      'tags',
      'level',
      'rank',
      'limit',
      'requires',
      'excludes',
      'anyKinds',
      'fighters',
      'equipment',
      'effects',
      'partial',
      'locked',
      'need',
      'unlock'
    ])
    key(c.id, path + '.id')
    check(!cards.has(c.id), path + '.id · ' + c.id, 'Duplicate card')
    cards.add(c.id)
    if (c.name !== undefined) text(c.name, path + '.name')
    if (c.kind !== undefined) key(c.kind, path + '.kind')
    if (c.slot !== undefined) key(c.slot, path + '.slot')
    if (c.limit !== undefined) whole(c.limit, path + '.limit', 1, draftLimits.pickLimit)
    if (c.level !== undefined) whole(c.level, path + '.level', 0, 1000000)
    if (c.rank !== undefined) amount(c.rank, path + '.rank', -Number.MAX_SAFE_INTEGER)
    for (const k of ['locked', 'partial'] as const)
      check(c[k] === undefined || typeof c[k] === 'boolean', path + '.' + k)
    for (const k of ['tags', 'fighters', 'equipment', 'need', 'unlock'] as const)
      references(c[k], path + '.' + k)
    if (c.effects !== undefined)
      for (const [k, v] of entries(c.effects, path + '.effects', 256))
        amount(v, path + '.effects.' + k, -Number.MAX_SAFE_INTEGER)
  }
  if (d.simulation !== undefined) {
    check(!adapter.draftTarget, 'simulation', 'Ruleset already defines a simulation')
    const binding = d.simulation
    fields(binding, 'simulation', ['process', 'inputs', 'level'])
    key(binding.process, 'simulation.process')
    const known = new Set(d.cards.flatMap((card) => Object.keys(card.effects ?? {})))
    const used = new Set<string>()
    function bind(input: string, path: string) {
      key(input, path)
      check(!used.has(input), path, 'Duplicate target input')
      used.add(input)
    }
    for (const [effect, input] of entries(binding.inputs, 'simulation.inputs', 512, 1)) {
      check(known.has(effect), 'simulation.inputs.' + effect, 'Unknown effect')
      bind(input, 'simulation.inputs.' + effect)
    }
    if (binding.level !== undefined) {
      for (const [field, input] of entries(
        binding.level,
        'simulation.level',
        processFields.length
      )) {
        check(
          processFields.some((v) => v === field),
          'simulation.level.' + field,
          'Unknown level field'
        )
        bind(input, 'simulation.level.' + field)
      }
    }
  }
  const kinds = new Set(d.cards.map((c) => c.kind ?? c.id))
  for (const c of d.cards) {
    references(c.anyKinds, c.id + '.anyKinds', kinds)
    references(c.requires, c.id + '.requires', cards)
    references(c.excludes, c.id + '.excludes', cards)
    const excluded = new Set(c.excludes)
    for (const id of c.requires ?? [])
      check(
        !excluded.has(id) && id !== c.id,
        c.id + '.requires · ' + id,
        'Conflicting prerequisite'
      )
  }
  if (d.slots !== undefined)
    for (const [k, v] of entries(d.slots, 'slots', draftLimits.cards))
      whole(v, 'slots.' + k, 0, 1000000)
  let count = 0
  for (const [group, rows] of entries(d.groups, 'groups', draftLimits.groups, 1)) {
    const path = 'groups.' + group
    const seen = new Set<string>()
    let positive = false
    for (const [i, row] of array(rows, path, draftLimits.cards, 1).entries()) {
      check(++count <= draftLimits.entries, 'groups', 'Too many group entries')
      array(row, path + '[' + i + ']', 2, 2)
      const [id, weight] = row
      check(cards.has(id), path + '[' + i + ']', 'Unknown card')
      check(!seen.has(id), path + ' · ' + id, 'Duplicate group entry')
      seen.add(id)
      amount(weight, path + ' · ' + id)
      positive ||= weight > 0
    }
    check(positive || adapter.rules?.allowZero, path, 'No positive weights')
  }
  for (const [pool, rounds] of entries(d.pools, 'pools', draftLimits.pools, 1)) {
    for (const [i, r] of array(rounds, 'pools.' + pool, draftLimits.rounds, 1).entries()) {
      const path = 'pools.' + pool + '[' + i + ']'
      fields(r, path, ['group', 'refreshGroup', 'level', 'xp'])
      for (const k of ['group', 'refreshGroup'] as const) {
        const v = r[k]
        if (k === 'refreshGroup' && v === undefined) continue
        check(typeof v === 'string' && Object.hasOwn(d.groups, v), path + '.' + k, 'Unknown group')
      }
      if (r.level !== undefined) whole(r.level, path + '.level', 0, 1000000)
      if (r.xp !== undefined) amount(r.xp, path + '.xp')
    }
  }
  if (d.surpriseGroups !== undefined)
    for (const [pool, group] of entries(d.surpriseGroups, 'surpriseGroups', draftLimits.pools)) {
      const path = 'surpriseGroups.' + pool
      check(Object.hasOwn(d.pools, pool), path, 'Unknown pool')
      check(typeof group === 'string' && Object.hasOwn(d.groups, group), path, 'Unknown group')
    }
  if (d.defaultPool !== undefined)
    check(
      typeof d.defaultPool === 'string' && Object.hasOwn(d.pools, d.defaultPool),
      'defaultPool',
      'Unknown pool'
    )
  if (d.stagePools !== undefined)
    for (const [stage, pool] of entries(d.stagePools, 'stagePools', 100000))
      check(
        typeof pool === 'string' && Object.hasOwn(d.pools, pool),
        'stagePools.' + stage,
        'Unknown pool'
      )
  check(
    new TextEncoder().encode(JSON.stringify(d)).length <= draftLimits.bytes,
    'draft@1',
    'File exceeds 16 MiB'
  )
}

export function parseDraft(text: string): DraftConfig {
  check(
    text.length <= draftLimits.bytes && new TextEncoder().encode(text).length <= draftLimits.bytes,
    'draft@1',
    'File exceeds 16 MiB'
  )
  const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''))
  validateDraft(data)
  return data
}
