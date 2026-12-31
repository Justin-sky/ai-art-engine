import { playAdapter } from '../adapters/play'
import { createMxRng } from '../machinationsV2'
import { ensure } from '../simulation/numeric'
import type { DraftCard, DraftConfig, DraftDraw, DraftMove, DraftPolicy, DraftRun } from './types'
import { draftLimits, validateDraft, validateDraw } from './validate'

export type DraftBlock =
  | 'fighter'
  | 'equipment'
  | 'limit'
  | 'kind'
  | 'slot'
  | 'requires'
  | 'excludes'
  | 'locked'
  | 'weight'

export interface DraftStep extends DraftMove {
  /** Zero-based pool index, or -1 for a draw from an explicit group. */
  index: number
  surprise?: true
  source?: string
  group: string
  level?: number
  xp?: number
  history: string[][]
  canRefresh: boolean
  eligible: number
  filtered: { id: string; reason: DraftBlock }[]
  offer: string[]
  /** Number of picks required unless skipping the entire offer. */
  required: number
  /** Cumulative values after this step, including refresh charges. */
  effects: Record<string, number>
  spent: number
  remaining: number
}
export interface DraftTrace {
  seed: number
  pool: string
  steps: DraftStep[]
  /** Absent after finishing the pool. */
  current?: DraftStep
  selected: string[]
  effects: Record<string, number>
  spent: number
  remaining: number
  refreshes: number
  skipped: number
  hit?: boolean
}
/** Both event types share inventory, effects, refresh budget and a single random stream. */
export interface DraftSession {
  pick(level: number, move?: DraftMove): DraftStep | undefined
  surprise(level: number, group: string, move?: DraftMove): DraftStep | undefined
  trace: DraftTrace
}
export interface DraftFrequency {
  id: string
  /** Totals across all runs, including discarded offers. */
  offers: number
  picks: number
  /** Fraction of runs where the card was seen / acquired at least once. */
  appearanceRate: number
  pickRate: number
  /** Fraction of appearances converted into picks. */
  conversion?: number
  /** Runs that acquired both this card and the configured target, counting each run once. */
  together?: number
}
export interface DraftStats {
  policy: DraftPolicy
  runs: number
  cards: DraftFrequency[]
  /** Arithmetic means per run, with absent effects contributing zero. */
  effects: Record<string, number>
  meanPicks: number
  meanSkipped: number
  meanRefreshes: number
  meanSpent: number
  targetRate?: number
  targetHits?: number
}

type Entry = { card: DraftCard; weight: number }
type Random = () => number
const kind = (card: DraftCard) => card.kind ?? card.id
const matches = (ids: string[] | undefined, owned: Set<string>) =>
  !ids?.length || ids.includes('-1') || ids.some((id) => owned.has(id))

function compile(config: DraftConfig, run: DraftRun) {
  validateDraft(config)
  ensure(run && typeof run.pool === 'string', 'Invalid draft run')
  const pool = Object.hasOwn(config.pools, run.pool) && config.pools[run.pool]
  ensure(pool, 'Unknown draft pool · ' + run.pool)
  const { start = 0, rounds: count = pool.length - start, refresh = 'never' } = run
  ensure(
    Number.isSafeInteger(run.seed) &&
      Number.isInteger(start) &&
      start >= 0 &&
      Number.isInteger(count) &&
      count > 0 &&
      start + count <= pool.length,
    'Invalid draft seed or range'
  )
  ensure(
    [run.fighter, run.tag, run.target].every((v) => v === undefined || typeof v === 'string') &&
      (run.equipment === undefined ||
        (Array.isArray(run.equipment) && run.equipment.every((v) => typeof v === 'string'))),
    'Invalid draft filters'
  )
  ensure(['never', 'target', 'tag'].includes(refresh), 'Unknown refresh policy')
  ensure(refresh === 'never' || run[refresh], 'Missing draft refresh criterion')
  const cards = new Map(config.cards.map((v) => [v.id, v]))
  ensure(!run.target || cards.has(run.target), 'Unknown target · ' + run.target)
  const rules = playAdapter(config.mode)?.rules
  const pilot = new Set(run.fighter ? [run.fighter] : [])
  const equipment = new Set(run.equipment)
  const unavailable = new Map<string, DraftBlock>()
  const unlock = new Map<string, string>()
  for (const card of config.cards) {
    if (!matches(card.fighters, pilot)) unavailable.set(card.id, 'fighter')
    else if (!matches(card.equipment, equipment)) unavailable.set(card.id, 'equipment')
    else if (rules?.unlockSlot && card.slot === rules.unlockSlot)
      for (const key of card.unlock ?? []) unlock.set(key, kind(card))
  }
  const rounds = pool.slice(start, start + count)
  const groups = new Map<string, Entry[]>()
  function entries(key: string) {
    let rows = groups.get(key)
    if (!rows) {
      ensure(Object.hasOwn(config.groups, key), 'Unknown draft group · ' + key)
      rows = config.groups[key]!.map(([id, weight]) => ({ card: cards.get(id)!, weight }))
      groups.set(key, rows)
    }
    return rows
  }
  // Shared by all runs of one comparison, including retries and constrained M-pick searches.
  let work = 0
  function charge(amount: number) {
    work += amount
    ensure(work <= 80_000_000, 'Draft work limit exceeded. Reduce samples or rounds.')
  }
  return { config, rules, run, start, rounds, cards, entries, unavailable, unlock, charge }
}
type Context = ReturnType<typeof compile>

function inventory() {
  return {
    counts: new Map<string, number>(),
    kinds: new Set<string>(),
    blocked: new Set<string>(),
    slots: new Map<string, Set<string>>(),
    grants: new Set<string>()
  }
}
type Inventory = ReturnType<typeof inventory>
function acquire(s: Inventory, c: DraftCard) {
  s.counts.set(c.id, (s.counts.get(c.id) ?? 0) + 1)
  s.kinds.add(kind(c))
  for (const id of c.excludes ?? []) s.blocked.add(id)
  for (const key of c.unlock ?? []) s.grants.add(key)
  if (c.slot) {
    if (!s.slots.has(c.slot)) s.slots.set(c.slot, new Set())
    s.slots.get(c.slot)!.add(kind(c))
  }
}
function capacity(d: DraftConfig, slot: string) {
  if (d.slots && Object.hasOwn(d.slots, slot)) return d.slots[slot]!
  const slots = playAdapter(d.mode)?.rules?.defaultSlots
  return slots && Object.hasOwn(slots, slot) ? slots[slot]! : Infinity
}
function blocked(ctx: Context, s: Inventory, e: Entry, seen: Set<string>): DraftBlock | undefined {
  const { card: c, weight } = e
  const { config: d, unavailable, unlock } = ctx
  const gate = unavailable.get(c.id)
  if (gate) return gate
  if ((s.counts.get(c.id) ?? 0) >= (c.limit ?? 1)) return 'limit'
  if (seen.has(kind(c))) return 'kind'
  if (!weight && !ctx.rules?.allowZero) return 'weight'
  if (c.slot) {
    const slot = s.slots.get(c.slot)
    if ((slot?.size ?? 0) >= capacity(d, c.slot) && !slot?.has(kind(c))) return 'slot'
  }
  if (c.requires?.some((id) => !s.counts.has(id))) return 'requires'
  if (s.blocked.has(c.id) || c.excludes?.some((id) => s.counts.has(id))) return 'excludes'
  if (c.anyKinds?.length && !c.anyKinds.some((key) => s.kinds.has(key))) return 'locked'
  if (c.locked) {
    const slot = ctx.rules?.unlockSlot
    const open = slot
      ? c.need?.some((key) => s.slots.get(slot)?.has(unlock.get(key) ?? '-1'))
      : c.anyKinds?.length || c.need?.some((key) => s.grants.has(key))
    if (!open) return 'locked'
  }
  return undefined
}

/** Weight is applied to the first eligible card of each kind, preserving group order. */
function candidates(ctx: Context, s: Inventory, key: string, trace: boolean) {
  const entries = ctx.entries(key)
  ctx.charge(entries.length + 1)
  const options: Entry[] = [],
    filtered: DraftStep['filtered'] = []
  const seen = new Set<string>()
  for (const e of entries) {
    const reason = blocked(ctx, s, e, seen)
    if (reason) {
      if (trace) filtered.push({ id: e.card.id, reason })
    } else {
      options.push(e)
      seen.add(kind(e.card))
    }
  }
  return { options, filtered }
}
function offerCards(ctx: Context, source: Entry[], random: Random) {
  const available = source.slice(),
    offer: DraftCard[] = []
  while (available.length && offer.length < ctx.config.offer) {
    ctx.charge(available.length)
    const total = available.reduce((n, e) => n + e.weight, 0)
    let i = 0
    if (!total) i = Math.floor(random() * available.length)
    else {
      let roll = random() * total
      while (i < available.length - 1 && (roll -= available[i]!.weight) >= 0) i++
    }
    offer.push(available.splice(i, 1)[0]!.card)
  }
  return offer
}

// Eligibility was evaluated before the draft. Only exclusions and the combined
// slot occupancy can change while filling one offer, which has unique kinds.
function compatible(d: DraftConfig, s: Inventory, chosen: DraftCard[], c: DraftCard) {
  const slot = c.slot && s.slots.get(c.slot)
  let add = 0
  for (const other of chosen) {
    if (other === c || other.excludes?.includes(c.id) || c.excludes?.includes(other.id))
      return false
    if (c.slot && other.slot === c.slot && (!slot || !slot.has(kind(other)))) add++
  }
  return (
    !c.slot || (slot && slot.has(kind(c))) || (slot ? slot.size : 0) + add < capacity(d, c.slot)
  )
}
/** Avoid a greedy first pick that leaves no legal completion, even with negative ranks. */
function canComplete(
  d: DraftConfig,
  s: Inventory,
  offer: DraftCard[],
  chosen: DraftCard[],
  at = 0,
  charge?: (n: number) => void
): boolean {
  const left = Math.min(d.take, offer.length) - chosen.length
  if (left <= 0) return left === 0
  for (let i = at; i <= offer.length - left; i++) {
    charge?.(1)
    const next = offer[i]!
    if (
      compatible(d, s, chosen, next) &&
      canComplete(d, s, offer, [...chosen, next], i + 1, charge)
    )
      return true
  }
  return false
}
export function canPick(
  config: DraftConfig,
  trace: DraftTrace,
  selected: string[],
  candidate: string
): boolean {
  const step = trace.current
  if (!step || selected.length >= step.required) return false
  const cards = new Map(config.cards.map((v) => [v.id, v]))
  const s = inventory()
  for (const id of trace.selected) acquire(s, cards.get(id)!)
  const chosen: DraftCard[] = []
  for (const id of [...selected, candidate]) {
    const c = cards.get(id)
    if (!c || !step.offer.includes(id) || !compatible(config, s, chosen, c)) return false
    chosen.push(c)
  }
  return canComplete(
    { ...config, take: step.required },
    s,
    step.offer.map((id) => cards.get(id)!),
    chosen
  )
}

function choose(
  ctx: Context,
  s: Inventory,
  offer: DraftCard[],
  policy: DraftPolicy,
  random: Random
) {
  const selected: DraftCard[] = []
  const tagged = (c: DraftCard) => !!(ctx.run.tag && c.tags?.includes(ctx.run.tag))
  while (selected.length < Math.min(ctx.config.take, offer.length)) {
    const possible = offer.filter(
      (c) =>
        compatible(ctx.config, s, selected, c) &&
        canComplete(ctx.config, s, offer, [...selected, c], 0, ctx.charge)
    )
    if (!possible.length) return []
    const next =
      policy === 'random'
        ? possible[Math.floor(random() * possible.length)]!
        : possible.reduce((a, b) => {
            if (policy === 'tag' && tagged(a) !== tagged(b)) return tagged(b) ? b : a
            return (b.rank ?? 0) > (a.rank ?? 0) ? b : a
          })
    selected.push(next)
  }
  return selected
}

// Manual replay, automatic simulation and live battles advance the same state machine.
function beginDraft(
  ctx: Context,
  seed: number,
  policy?: DraftPolicy,
  stats?: Map<string, DraftFrequency>,
  includeFilters = !stats
) {
  const { config, run, rounds } = ctx
  const random = createMxRng(ctx.rules?.seedMask === undefined ? seed : seed ^ ctx.rules.seedMask)
  const s = inventory()
  const seen = stats && new Set<string>()
  const out: DraftTrace = {
    seed,
    pool: run.pool,
    steps: [],
    selected: [],
    effects: Object.create(null),
    spent: 0,
    remaining: config.budget,
    refreshes: 0,
    skipped: 0,
    ...(run.target ? { hit: false } : {})
  }
  // Permit decimal rounding such as 3 × 0.1, but keep integer budgets exact.
  const tolerance = Number.isInteger(config.cost) ? 0 : Number.EPSILON * config.budget
  const canPay = (n: number) => n * config.cost <= config.budget + tolerance
  function advance(
    i: number,
    move?: DraftMove,
    refresh = 0,
    level?: number,
    rule?: DraftDraw,
    surprise = false
  ) {
    const round = i < 0 ? { group: rule!.group!, level } : rounds[i]!
    const d = rule
      ? {
          ...config,
          offer: rule.offer ?? config.offer,
          take: rule.take ?? config.take,
          refreshes: rule.refreshes ?? config.refreshes
        }
      : config
    const draw = rule ? { ...ctx, config: d } : ctx
    const auto = surprise && !move ? (policy === 'random' ? 'random' : 'priority') : policy
    if (move) ensure(move.random === undefined || move.random === true, 'Invalid draft move')
    const count = move ? move.refresh : refresh
    ensure(
      Number.isInteger(count) &&
        count >= 0 &&
        count <= d.refreshes &&
        canPay(out.refreshes + count),
      'Invalid draft refresh or insufficient budget'
    )
    let group = round.group
    let pool = candidates(ctx, s, group, includeFilters)
    const history: string[][] = []
    const reroll = rule?.refreshGroup ?? round.refreshGroup ?? group
    const wanted =
      run.refresh === 'target' && run.target && !s.counts.has(run.target)
        ? (c: DraftCard) => c.id === run.target
        : run.refresh === 'tag' && run.tag
          ? (c: DraftCard) => c.tags?.includes(run.tag!)
          : undefined
    let offer: DraftCard[],
      retries = 0
    for (;;) {
      offer = offerCards(draw, pool.options, random)
      if (stats)
        for (const c of offer) {
          stats.get(c.id)!.offers++
          seen!.add(c.id)
        }
      if (auto) {
        if (!wanted || offer.some(wanted) || retries >= d.refreshes || !canPay(out.refreshes + 1))
          break
        const replacement = reroll === group ? pool : candidates(ctx, s, reroll, includeFilters)
        if (!replacement.options.some((e) => wanted(e.card))) break
        pool = replacement
      } else {
        if (retries >= count) break
        if (group !== reroll) pool = candidates(ctx, s, reroll, includeFilters)
      }
      if (!stats) history.push(offer.map((c) => c.id))
      group = reroll
      retries++
      out.refreshes++
    }
    out.spent = Math.min(d.budget, out.refreshes * d.cost)
    out.remaining = d.budget - out.spent
    const required = Math.min(d.take, offer.length)
    const sample = auto === 'random' || move?.random
    const chosen = auto || sample ? choose(draw, s, offer, auto ?? 'random', random) : []
    if (move) {
      ensure(
        Array.isArray(move.selected) &&
          (!move.selected.length || move.selected.length === required),
        'Invalid draft pick count'
      )
      if (sample)
        ensure(
          chosen.length === move.selected.length &&
            chosen.every((c, k) => move.selected[k] === c.id),
          'Random pick mismatch'
        )
      else
        for (const id of move.selected) {
          const card = offer.find((c) => c.id === id)
          ensure(
            card && compatible(d, s, chosen, card),
            'Unavailable or conflicting draft pick · ' + id
          )
          chosen.push(card)
        }
    }
    for (const c of chosen) {
      acquire(s, c)
      out.selected.push(c.id)
      if (c.id === run.target) out.hit = true
      if (stats) stats.get(c.id)!.picks++
      for (const [k, n] of Object.entries(c.effects ?? {})) {
        out.effects[k] = (out.effects[k] ?? 0) + n
        ensure(Number.isFinite(out.effects[k]), 'Draft effect overflow · ' + k)
      }
    }
    if ((auto || move) && !chosen.length) out.skipped++
    if (stats) return
    const step: DraftStep = {
      index: i < 0 ? -1 : ctx.start + i,
      ...(surprise ? { surprise: true as const } : rule ? { source: rule.source } : {}),
      group,
      level: level ?? round.level,
      xp: round.xp,
      history,
      refresh: retries,
      canRefresh: retries < d.refreshes && canPay(out.refreshes + 1),
      eligible: pool.options.length,
      filtered: pool.filtered,
      offer: offer.map((v) => v.id),
      required,
      selected: chosen.map((v) => v.id),
      ...(sample ? { random: true as const } : {}),
      effects: { ...out.effects },
      spent: out.spent,
      remaining: out.remaining
    }
    if (!auto && !move) out.current = step
    else out.steps.push(step)
    return step
  }
  function finish() {
    if (!stats) return
    for (const id of seen!) stats.get(id)!.appearanceRate++
    for (const id of s.counts.keys()) {
      const row = stats.get(id)!
      row.pickRate++
      if (out.hit) row.together!++
    }
  }
  return { trace: out, advance, finish }
}

function play(
  ctx: Context,
  seed: number,
  policy?: DraftPolicy,
  moves: DraftMove[] = [],
  refresh = 0,
  stats?: Map<string, DraftFrequency>
): DraftTrace {
  ensure(
    Array.isArray(moves) &&
      moves.length <= ctx.rounds.length &&
      (moves.length < ctx.rounds.length || refresh === 0),
    'Draft has ended'
  )
  const { trace, advance, finish } = beginDraft(ctx, seed, policy, stats)
  for (let i = 0; i < ctx.rounds.length; i++) {
    const move = moves[i]
    if (i < moves.length)
      ensure(move && (move.random === undefined || move.random === true), 'Invalid draft move')
    advance(i, move, refresh)
    if (trace.current) break
  }
  finish()
  return trace
}

/** Compile once per comparison. Each battle gets fresh inventory, budget and random state. */
export function prepareDraftSession(
  config: DraftConfig,
  run: DraftRun,
  policy: DraftPolicy | 'manual'
): (seed: number) => DraftSession {
  ensure(['priority', 'random', 'tag', 'manual'].includes(policy), 'Unknown draft policy')
  const ctx = compile(config, run)
  const levels = new Map<number, number>()
  const sequential: number[] = []
  for (const [index, { level }] of ctx.rounds.entries()) {
    if (level === undefined) sequential.push(index)
    else {
      ensure(!levels.has(level), 'Duplicate draft level · ' + level)
      levels.set(level, index)
    }
  }
  return (seed) => {
    ensure(Number.isSafeInteger(seed), 'Invalid draft seed')
    const { trace, advance } = beginDraft(
      ctx,
      seed,
      policy === 'manual' ? undefined : policy,
      undefined,
      false
    )
    let cursor = 0,
      lastLevel = -1
    return {
      trace,
      surprise(level, group, move) {
        ensure(Number.isSafeInteger(level) && level >= 0, 'Invalid surprise level')
        ensure(!move || policy === 'manual', 'Unexpected draft move')
        return advance(
          -1,
          move,
          0,
          level,
          {
            source: 'surprise',
            group,
            offer: 2,
            take: 1,
            refreshes: 0
          },
          true
        )
      },
      pick(level, move) {
        ensure(Number.isSafeInteger(level) && level >= 0, 'Invalid draft level')
        ensure(!move || policy === 'manual', 'Unexpected draft move')
        // Battle level-ups are monotonic. Never draw for missed or repeated events.
        if (level <= lastLevel) return
        lastLevel = level
        const i = levels.get(level) ?? sequential[cursor++]
        if (i !== undefined && (policy !== 'manual' || move)) return advance(i, move, 0, level)
        return undefined
      }
    }
  }
}
export function createDraftSession(config: DraftConfig, run: DraftRun, policy: DraftPolicy) {
  return prepareDraftSession(config, run, policy)(run.seed)
}

/** The plan, not the source label, determines which round is consumed. Each run
 * gets one inventory and one refresh wallet across all sources. */
export function prepareDraftSequence(config: DraftConfig, run: DraftRun, rules: DraftDraw[]) {
  const ctx = compile(config, run)
  ensure(rules.length <= draftLimits.rounds * 2, 'Too many draws')
  let next = 0
  const plan = rules.map((rule) => {
    validateDraw(rule)
    ensure(
      (rule.take ?? config.take) <= (rule.offer ?? config.offer),
      'Invalid draw size · ' + rule.source
    )
    const index = rule.group === undefined ? next++ : -1
    ensure(index < ctx.rounds.length, 'Missing draft round · ' + rule.source)
    const group = rule.group ?? ctx.rounds[index]!.group
    const refreshGroup = rule.refreshGroup ?? ctx.rounds[index]?.refreshGroup
    ctx.entries(group)
    if (refreshGroup) ctx.entries(refreshGroup)
    return { index, rule, group, refreshGroup }
  })
  return {
    plan,
    begin(seed: number, policy: DraftPolicy | 'manual', detailed = false) {
      ensure(Number.isSafeInteger(seed), 'Invalid draft seed')
      ensure(['priority', 'random', 'tag', 'manual'].includes(policy), 'Unknown draft policy')
      const { trace, advance } = beginDraft(
        ctx,
        seed,
        policy === 'manual' ? undefined : policy,
        undefined,
        detailed
      )
      let cursor = 0
      return {
        trace,
        /** A missed trigger consumes its scheduled position, never inventory,
         * budget or a random draw. Later rounds keep their configured groups. */
        miss() {
          ensure(!trace.current && cursor < plan.length, 'No pending draw')
          cursor++
        },
        draw(move?: DraftMove, refresh = 0) {
          ensure(!trace.current && cursor < plan.length, 'No pending draw')
          ensure((!move && !refresh) || policy === 'manual', 'Unexpected draft move')
          const { index, rule } = plan[cursor++]!
          return advance(index, move, refresh, undefined, rule)!
        }
      }
    }
  }
}

export function draftTrace(
  config: DraftConfig,
  run: DraftRun,
  moves: DraftMove[] = [],
  refresh = 0
) {
  return play(compile(config, run), run.seed, undefined, moves, refresh)
}
export function autoDraft(config: DraftConfig, run: DraftRun, policy: DraftPolicy) {
  ensure(['priority', 'random', 'tag'].includes(policy), 'Unknown draft policy')
  return play(compile(config, run), run.seed, policy)
}
export function simulateDraft(
  config: DraftConfig,
  run: DraftRun,
  policies: DraftPolicy[] = ['priority', 'random', 'tag'],
  samples = 128,
  progress?: (done: number, total: number) => void,
  observe?: (policy: DraftPolicy, index: number, effects: Record<string, number>) => void
): DraftStats[] {
  const ctx = compile(config, run)
  ensure(
    Number.isInteger(samples) && samples >= 1 && samples <= 10000,
    'Invalid draft sample count'
  )
  ensure(
    Array.isArray(policies) &&
      policies.length &&
      policies.length === new Set(policies).size &&
      policies.every((v) => ['priority', 'random', 'tag'].includes(v)),
    'Invalid draft policies'
  )
  const total = policies.length * samples
  let done = 0
  return policies.map((policy) => {
    const cards = new Map<string, DraftFrequency>(
      config.cards.map(({ id }) => [
        id,
        {
          id,
          offers: 0,
          picks: 0,
          appearanceRate: 0,
          pickRate: 0,
          ...(run.target ? { together: 0 } : {})
        }
      ])
    )
    const effects: Record<string, number> = Object.create(null)
    let hits = 0,
      picks = 0,
      spent = 0,
      skipped = 0,
      refreshes = 0
    for (let i = 0; i < samples; i++) {
      const result = play(ctx, ((run.seed >>> 0) + i * 7919) >>> 0, policy, [], 0, cards)
      if (result.hit) hits++
      picks += result.selected.length
      spent += result.spent
      skipped += result.skipped
      refreshes += result.refreshes
      for (const [key, v] of Object.entries(result.effects)) effects[key] = (effects[key] ?? 0) + v
      observe?.(policy, i, result.effects)
      if (++done % 32 === 0 || done === total) progress?.(done, total)
    }
    for (const k of Object.keys(effects)) effects[k]! /= samples
    for (const row of cards.values()) {
      row.appearanceRate /= samples
      row.pickRate /= samples
      if (row.offers) row.conversion = row.picks / row.offers
    }
    return {
      policy,
      runs: samples,
      cards: [...cards.values()],
      effects,
      meanPicks: picks / samples,
      meanSpent: spent / samples,
      meanRefreshes: refreshes / samples,
      meanSkipped: skipped / samples,
      ...(run.target ? { targetHits: hits, targetRate: hits / samples } : {})
    }
  })
}
