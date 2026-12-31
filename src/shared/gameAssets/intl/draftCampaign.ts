import type { AnalysisProject } from '../analysis/project'
import { selectLoadout } from '../build/kernel'
import { prepareCampaign, type BattleReport } from './battle'
import { checkSettings, type BattleChoice, type BattleSettings, type Stats } from './model'
import { ensure, type Values } from '../simulation/numeric'
import { prepareDraftSession, type DraftStep } from '../draft/kernel'
import type { DraftConfig, DraftMove, DraftPolicy, DraftRun } from '../draft/types'
import { validateDraft } from '../draft/validate'

export type BattlePolicy = DraftPolicy | 'off'
export type ReplayPolicy = BattlePolicy | 'manual'
export interface BattleMove extends DraftMove {
  /** Plain moves from the standalone editor apply only to upgrades. */
  source?: BattleChoice['source']
  level?: number
}
export interface DraftBattleJob {
  project: Pick<AnalysisProject, 'numerical' | 'build' | 'intl' | 'seed'>
  draft: DraftConfig
  run: DraftRun
  stage: string
  loadout: string
  samples: number
  moves?: BattleMove[]
}
export interface WaveScore {
  id: number
  reached: number
  clear: number
  dead: number
  limit: number
  bullets: number
  taken: number
  picks: number
}
export interface BattleSample {
  seed: number
  status: 'clear' | 'dead' | 'limit'
  cleared: number
  seconds: number
  hp: number
  max: number
  picks: number
  upgrades: number
  surprises: number
  surprisePicks: number
  refreshes: number
  spent: number
  casts: number
  shots: number
  bullets: number
  contacts: number
  hits: number
  weapons: number
  target: boolean
}
export interface BattleScore {
  policy: BattlePolicy
  clear: number
  dead: number
  limit: number
  rate: number
  low: number
  high: number
  gained: number
  lost: number
  samples: BattleSample[]
  waves: WaveScore[]
  stats: Record<string, Stats>
  unresolved: number[]
}
export interface DraftBattleReport {
  stage: string
  loadout: string
  settings: BattleSettings
  samples: number
  rows: BattleScore[]
  gaps: number[]
}
function event(step: DraftStep, level: number): BattleChoice {
  return {
    source: step.surprise ? 'surprise' : 'upgrade',
    group: step.group,
    ...(step.random ? { random: true as const } : {}),
    level,
    offer: step.offer.map(Number),
    selected: step.selected.map(Number),
    refresh: step.refresh,
    spent: step.spent,
    history: step.history.map((list) => list.map(Number))
  }
}
/** Preserve the RNG draws used by random choices as well as paid refreshes. */
export function battleMoves(report: BattleReport): BattleMove[] {
  return report.waves.flatMap((w) =>
    (w.drafts ?? []).map((d) => ({
      source: d.source,
      level: d.level,
      refresh: d.refresh,
      selected: d.selected.map(String),
      ...(d.random ? { random: true as const } : {})
    }))
  )
}

// Keep the original fire-control sequence for unedited skills, including charging
// for each child. Only the modeled global bonuses may be replaced by draft edits.
function effectOverrides(job: DraftBattleJob) {
  const { draft, project } = job
  const cards = project.intl!.rules.cards
  const overrides = new Map<number, Values>()
  for (const c of draft.cards) {
    const id = Number(c.id),
      native = cards[id]
    ensure(
      Number.isSafeInteger(id) && String(id) === c.id && native,
      'Unknown INTL skill · ' + c.id
    )
    if (!c.effects) continue
    const base: Values = {}
    for (const key of [id, ...native.children]) {
      const child = cards[key]
      if (!child) continue
      for (const [k, v] of Object.entries(child.bonus)) base[k] = (base[k] ?? 0) + v
      if (child.power) base.power = (base.power ?? 0) + child.power
    }
    for (const k of Object.keys(c.effects))
      ensure(
        ['atk', 'atkP', 'hpP', 'crit', 'critDmg', 'dmgRed', 'power'].includes(k),
        'Unsupported INTL effect · ' + k
      )
    ensure((c.effects.power ?? 0) >= 0, 'Invalid charge · ' + c.id)
    if (
      [...new Set([...Object.keys(base), ...Object.keys(c.effects)])].some(
        (k) => (base[k] ?? 0) !== (c.effects![k] ?? 0)
      )
    )
      overrides.set(id, c.effects)
  }
  return overrides
}
export function prepareDraftBattle(job: DraftBattleJob) {
  const { project, draft, loadout } = job
  const { intl, build } = project
  ensure(
    intl && build && draft.mode === 'intl' && project.numerical.id === 'flight_main_gun',
    'Missing INTL battle model'
  )
  validateDraft(draft)
  const picks = selectLoadout(build, loadout).picks
  const run: DraftRun = {
    ...job.run,
    fighter: picks.fighter?.[0],
    equipment: Object.values(picks)
      .flat()
      .filter((id) => /^e\d+$/.test(id))
  }
  const settings = { ...intl.settings, stage: Number(job.stage), start: 1 }
  const stage = checkSettings(intl, settings)
  ensure(
    String(stage.id) === job.stage && stage.waves.length && intl.rules.stages[stage.id],
    'Missing campaign stage · ' + job.stage
  )
  const campaign = prepareCampaign(project)
  const overrides = effectOverrides(job)
  const sessions = new Map<DraftPolicy | 'manual', ReturnType<typeof prepareDraftSession>>()
  const rules = intl.rules
  const nativePool = String(rules.stages[stage.id]!.pool)
  const envGroup = rules.envGroups?.[Number(run.pool)]
  const configured =
    draft.surpriseGroups?.[run.pool] ?? (envGroup == null ? undefined : String(envGroup))
  const pool = draft.pools[run.pool]
  function surpriseGroup(level: number) {
    // Old snapshots may lack envGroup. Preserve the historical group in that case,
    // still drawing from the same inventory as the ordinary upgrades.
    const fallback = run.pool === nativePool ? rules.pools[Number(nativePool)]?.[level] : undefined
    return (
      configured ??
      pool?.find((r) => r.level === level)?.group ??
      (fallback ? String(fallback) : undefined)
    )
  }
  return (policy: ReplayPolicy, seed: number, record = false): BattleReport => {
    ensure(Number.isSafeInteger(seed), 'Invalid battle seed')
    const moves = policy === 'manual' ? job.moves : undefined
    const options = {
      loadout,
      seed,
      record,
      settings: {
        ...settings,
        policy:
          policy === 'random' || (moves?.length && moves.every((m) => m.random))
            ? ('random' as const)
            : policy === 'off'
              ? ('off' as const)
              : ('priority' as const)
      }
    }
    if (policy === 'off') return campaign(options)
    const recorded = moves?.some((m) => m.source !== undefined)
    if (policy === 'manual') {
      ensure(
        Array.isArray(moves) && moves.length && seed === run.seed,
        'Manual choices require the original seed and at least one confirmed round'
      )
      const rounds = run.rounds ?? (pool?.length ?? 0) - (run.start ?? 0)
      ensure(
        moves.length <= rounds + (recorded ? stage.waves.filter((w) => w.type === 3).length : 0),
        'Too many manual choices'
      )
      ensure(
        !recorded || moves.every((m) => m.source === 'upgrade' || m.source === 'surprise'),
        'Missing manual choice source'
      )
    }
    ensure(policy !== 'tag' || run.tag, 'Missing preferred tag')
    if (!sessions.has(policy)) sessions.set(policy, prepareDraftSession(draft, run, policy))
    const session = sessions.get(policy)!(seed)
    let cursor = 0
    return campaign({
      ...options,
      draft: {
        overrides,
        pick(level, source) {
          const extra = source === 'surprise'
          const move = extra && !recorded ? undefined : moves?.[cursor]
          const group = extra ? surpriseGroup(level) : undefined
          if (extra && !group) return
          const step = group ? session.surprise(level, group, move) : session.pick(level, move)
          if (step && move) {
            ensure(
              (!move.source || move.source === source) &&
                (move.level == null || move.level === level),
              'Manual draft events must follow battle order'
            )
            cursor++
          }
          return step && event(step, level)
        }
      }
    })
  }
}

function observe(row: BattleScore, b: BattleReport, target: string | undefined) {
  ensure(
    b.status !== 'segment' && b.settings.start === 1 && b.waves.length > 0,
    'A segment cannot count as a full stage'
  )
  const waves = row.waves
  if (b.status === 'clear')
    ensure(
      b.waves.length === waves.length && b.waves.every((w) => w.status === 'clear'),
      'Incomplete campaign'
    )
  row[b.status]++
  const sample: BattleSample = {
    seed: b.seed,
    status: b.status,
    cleared: 0,
    seconds: b.seconds,
    hp: b.hp,
    max: b.max,
    picks: 0,
    upgrades: 0,
    surprises: 0,
    surprisePicks: 0,
    refreshes: 0,
    spent: 0,
    casts: b.casts,
    shots: b.shots,
    bullets: b.bullets,
    contacts: b.contacts,
    hits: 0,
    weapons: 0,
    target: false
  }
  const unresolved = new Set([...row.unresolved, ...b.unapplied])
  for (const w of b.waves) {
    const wave = waves[w.index - 1]!
    wave.reached++
    wave[w.status]++
    wave.taken += w.taken
    wave.bullets += w.bullets ?? 0
    wave.picks += w.cards.length
    if (w.status === 'clear') sample.cleared++
    sample.hits += w.hits
    sample.picks += w.cards.length
    for (const c of w.cards) {
      if (String(c.selected) === target) sample.target = true
      if (c.weapon) sample.weapons++
      if (!c.applied) unresolved.add(c.selected)
    }
    for (const choice of w.drafts ?? []) {
      if (choice.source === 'surprise') {
        sample.surprises++
        sample.surprisePicks += choice.selected.length
      } else sample.upgrades++
      sample.refreshes += choice.refresh
      sample.spent = choice.spent
    }
  }
  row.unresolved = [...unresolved]
  for (const [slot, s] of Object.entries(b.stats)) {
    const dst = (row.stats[slot] ??= { shots: 0, hits: 0, damage: 0, critical: 0 })
    dst.shots += s.shots
    dst.hits += s.hits
    dst.critical += s.critical
    dst.damage += s.damage
  }
  row.samples.push(sample)
}
export function compareDraftBattle(
  job: DraftBattleJob,
  progress?: (done: number, total: number) => void
): DraftBattleReport {
  const { samples, stage, loadout } = job
  ensure(
    Number.isInteger(samples) &&
      samples >= 1 &&
      samples <= 128 &&
      Number.isSafeInteger(job.run.seed),
    'Invalid battle sample size or seed'
  )
  const simulate = prepareDraftBattle(job)
  const intl = job.project.intl!
  const spec = intl.campaign.stages.find((s) => String(s.id) === stage)!
  const policies: BattlePolicy[] = job.run.tag
    ? ['off', 'priority', 'random', 'tag']
    : ['off', 'priority', 'random']
  const rows: BattleScore[] = policies.map((policy) => ({
    policy,
    clear: 0,
    dead: 0,
    limit: 0,
    rate: 0,
    low: 0,
    high: 0,
    gained: 0,
    lost: 0,
    samples: [],
    unresolved: [],
    stats: {},
    waves: spec.waves.map((w) => ({
      id: w.id,
      reached: 0,
      clear: 0,
      dead: 0,
      limit: 0,
      bullets: 0,
      taken: 0,
      picks: 0
    }))
  }))
  let done = 0
  for (let i = 0; i < samples; i++) {
    const seed = ((job.run.seed >>> 0) + 7919 * i) >>> 0
    for (const row of rows) {
      try {
        const b = simulate(row.policy, seed)
        observe(row, b, job.run.target)
        const base = rows[0]!.samples[i]!.status
        if (base !== 'clear' && b.status === 'clear') row.gained++
        if (base === 'clear' && b.status !== 'clear') row.lost++
      } catch (e) {
        throw new Error([stage, row.policy, seed, String(e)].join(' · '))
      }
      progress?.(++done, rows.length * samples)
    }
  }
  for (const row of rows) {
    const p = (row.rate = row.clear / samples)
    const z = 1.96,
      center = p + (z * z) / (2 * samples),
      width = z * Math.sqrt((p * (1 - p)) / samples + (z * z) / (4 * samples * samples)),
      scale = 1 + (z * z) / samples
    row.low = Math.max(0, (center - width) / scale)
    row.high = Math.min(1, (center + width) / scale)
  }
  return {
    stage,
    loadout,
    samples,
    rows,
    settings: { ...intl.settings, start: 1, stage: spec.id },
    gaps: spec.waves.filter((w) => w.gap).map((w) => w.id)
  }
}
