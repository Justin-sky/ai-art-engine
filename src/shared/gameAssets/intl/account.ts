import type { NumericalDocument } from '../simulation/types'
import { calcChance, isChanceExpression, rollChance } from './droneTrigger'
import { createAuxEmitter, type IntlShot, type IntlWeapons } from './weapons'
import { bindTransfer, transferInputs, validRootCommand, type RootCommand } from './rootEffects'
import { applyDronePlans, droneShot, validateDronePlan, type DronePlan } from './droneEffects'

type Values = Record<string, number>
type Stats = Record<number, Values>
type Entry = { id: number; level: number }
type Pet = Entry & { star: number }
export interface AccountProfile {
  /** Missing sections mean no ownership or unlock has been attested. */
  drones?: (Pet & { passive?: number[] })[]
  droneBonds?: Entry[]
  guard?: Pet & { passive?: Entry[] }
  guardHistory?: number[]
  guardBonds?: number[]
  intelligence?: (Entry & { deployed?: boolean })[]
  intelligenceBonds?: Entry[]
  talents?: Entry[]
  rank?: number
}

type Skill = {
  id: number
  cd: number
  first: number
  scale: number
  effects: number[]
  attr?: Values
  pending?: boolean
  dronePlan?: DronePlan
}
type Buff = {
  id: number
  command?: RootCommand
  first?: 'crit' | 'dodge'
  threshold?: number
  chance?: string
  drone?: number
  guardHit?: boolean
  speed?: number
  sibling?: number
  disabled?: boolean
  condition?: 'EnemyHpPct>0.6' | 'EnemyHpPct<0.35'
  immediate: number
  trigger: 'start' | 'guard' | 'interval'
  delay: number
  interval: number
  duration: number
  max: number
  attrs: Values
  pending: boolean
}
type Bond = { id: number; members: number[]; levels: Stats; threshold: Values }
type Guard = {
  id: number
  bullet: number
  group: number
  starGroup: number
  passive: number
  preset: string
  pve: number
  skills: Entry[]
}
type Drone = {
  id: number
  type: number
  group: number
  preset: string
  active: string
  skill: number
  stars: Record<number, { atk: number; hp: number; skill: number; cells: number }>
}
type Passive = {
  id: number
  rarity: number
  category: number
  base: Values
  active: Values
  pending: boolean
}
type Intel = { id: number; levels: Stats; skills: Values }
export interface IntlAccountData {
  schema: 'intl-account@1'
  profile: AccountProfile
  /** A deliberate example must never be presented as a synced account. */
  mode: 'empty' | 'example' | 'manual'
  weights: number[]
  intelligencePve: number
  hpRatio: number
  atkRatio: number
  drones: Drone[]
  droneLevels: Record<number, Stats>
  droneSkills: Skill[]
  dronePassives: Passive[]
  droneBonds: Bond[]
  guards: Guard[]
  guardLevels: Record<number, Stats>
  guardStars: Record<number, Stats>
  guardPassives: Record<number, Stats>
  guardBonds: Bond[]
  intelligence: Intel[]
  intelligenceBonds: Bond[]
  skills: Skill[]
  effects: Buff[]
  rank: Stats
  talents: Record<number, Stats>
  sources: { file: string; sha256: string }[]
}

export function exampleAccount(): AccountProfile {
  return {
    drones: [
      { id: 1, level: 1, star: 1, passive: [11301] },
      { id: 2, level: 1, star: 1 },
      { id: 3, level: 1, star: 1 }
    ],
    droneBonds: [{ id: 1, level: 1 }],
    guard: { id: 1, level: 1, star: 0, passive: [{ id: 10103, level: 1 }] },
    guardHistory: [6, 13],
    guardBonds: [5],
    intelligence: [
      { id: 1, level: 1 },
      { id: 6, level: 1 },
      { id: 15, level: 1 },
      { id: 34, level: 1, deployed: true },
      { id: 40, level: 1, deployed: true }
    ],
    intelligenceBonds: [{ id: 1, level: 1 }],
    talents: [
      { id: 1, level: 1 },
      { id: 2, level: 1 }
    ],
    rank: 1
  }
}

function check(v: unknown, why: string): asserts v {
  if (!v) throw new Error('INTL account · ' + why)
}
const f = Math.fround
function num(n: number, min = 0, max = 1e9) {
  return Number.isFinite(n) && n >= min && n <= max
}
function id(n: number, min = 1) {
  return Number.isInteger(n) && num(n, min)
}
function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
function keys(v: unknown, allowed: string[]) {
  check(
    record(v) && Object.keys(v).every((k) => allowed.includes(k)),
    'unknown field / ' + allowed.join(', ')
  )
}
function levels(v: Stats, label: string) {
  check(record(v) && Object.keys(v).length > 0 && Object.keys(v).length <= 1000, label)
  for (const [k, row] of Object.entries(v)) {
    check(String(Number(k)) === k && id(Number(k), 0), label + ' level')
    attrs(row)
  }
}
function attrs(v: Values) {
  check(
    record(v) &&
      Object.keys(v).length <= 64 &&
      Object.entries(v).every(([k, n]) => /^[a-zA-Z][a-zA-Z0-9_#]{0,70}$/.test(k) && num(n, -1e9)),
    'attributes'
  )
}
function unique(items: number[], limit: number, label: string) {
  check(
    Array.isArray(items) &&
      items.length <= limit &&
      items.every((n) => id(n)) &&
      new Set(items).size === items.length,
    label
  )
}
function byId<T extends { id: number }>(items: T[], limit: number, label: string) {
  check(Array.isArray(items) && items.length <= limit, label)
  unique(
    items.map((e) => e.id),
    limit,
    label
  )
  return new Map(items.map((e) => [e.id, e]))
}
function row<T>(records: Record<number, T> | undefined, n: number, label: string): T {
  const v = records?.[n]
  check(id(n, 0) && v !== undefined, label + ' #' + n)
  return v
}

export function validateIntlAccount(value: unknown): asserts value is IntlAccountData {
  const a = value as IntlAccountData
  check(a?.schema === 'intl-account@1' && ['manual', 'example', 'empty'].includes(a.mode), 'schema')
  check(
    num(a.intelligencePve) &&
      Array.isArray(a.weights) &&
      a.weights.length === 4 &&
      a.weights.every((w) => num(w, 0, 10)) &&
      num(a.hpRatio, 0, 10) &&
      num(a.atkRatio, 0, 10),
    'drone_conf'
  )
  check(
    Array.isArray(a.sources) &&
      a.sources.length > 0 &&
      a.sources.length <= 64 &&
      a.sources.every(
        (x) =>
          /^Res\/Config\/INTL\/[A-Za-z0-9_]+\.txt$/.test(x.file) && /^[a-f0-9]{64}$/.test(x.sha256)
      ),
    'INTL sources'
  )
  for (const group of [a.droneLevels, a.guardLevels, a.guardStars, a.guardPassives, a.talents]) {
    check(record(group) && Object.keys(group).length <= 128, 'progression')
    for (const [k, v] of Object.entries(group)) {
      check(id(Number(k)) && String(Number(k)) === k, 'progression #' + k)
      levels(v, k)
    }
  }
  levels(a.rank, 'rank')
  const effects = byId(a.effects, 2048, 'battle_buff')
  for (const b of a.effects) {
    check(
      num(b.immediate) &&
        validRootCommand(b) &&
        (b.first === undefined ||
          ((b.first === 'crit' || b.first === 'dodge') && b.trigger === 'interval')) &&
        (b.threshold === undefined || num(b.threshold, 0.001, 1)) &&
        (b.chance === undefined || isChanceExpression(b.chance)) &&
        (b.drone === undefined || (id(b.drone) && b.drone <= 3)) &&
        (b.guardHit === undefined || b.guardHit === true) &&
        (b.speed === undefined || (b.drone !== undefined && num(b.speed, 0, 10))) &&
        (b.sibling === undefined || b.sibling === 99996) &&
        (b.disabled === undefined ||
          (b.disabled === true && !b.immediate && !Object.keys(b.attrs).length)) &&
        (b.condition === undefined ||
          b.condition === 'EnemyHpPct>0.6' ||
          b.condition === 'EnemyHpPct<0.35') &&
        ['start', 'guard', 'interval'].includes(b.trigger) &&
        num(b.delay) &&
        num(b.duration) &&
        num(b.interval, b.trigger === 'interval' ? 0.03 : 0) &&
        id(b.max) &&
        b.max <= 100 &&
        typeof b.pending === 'boolean',
      'battle_buff #' + b.id
    )
    attrs(b.attrs)
  }
  const skills = byId(a.skills, 2048, 'skill'),
    droneSkills = byId(a.droneSkills, 512, 'drone_skill')
  for (const s of [...a.skills, ...a.droneSkills]) {
    if (s.attr !== undefined) attrs(s.attr)
    if (s.dronePlan !== undefined) {
      check(droneSkills.get(s.id) === s, 'drone plan #' + s.id)
      validateDronePlan(s.dronePlan, s.effects)
    }
    check(
      num(s.cd) &&
        num(s.first) &&
        num(s.scale) &&
        Array.isArray(s.effects) &&
        s.effects.length <= 10 &&
        (s.effects.every((n) => effects.has(n)) ||
          (droneSkills.get(s.id) === s && s.effects.every((n) => id(n)))),
      'skill #' + s.id
    )
  }
  const validEmitter = (s?: Skill) => s && s.cd >= 0.03 && s.scale > 0
  const preset = (v: string) => typeof v === 'string' && /^[a-zA-Z0-9_+.-]{1,96}$/.test(v)
  byId(a.dronePassives, 2048, 'passives')
  for (const p of a.dronePassives) {
    check(id(p.rarity) && id(p.category) && typeof p.pending === 'boolean', 'drone passive')
    attrs(p.base)
    attrs(p.active)
  }
  const drones = byId(a.drones, 128, 'drone_base'),
    guards = byId(a.guards, 128, 'guard_main'),
    intel = byId(a.intelligence, 128, 'intelligence_main')
  for (const group of Object.values(a.droneLevels))
    for (const row of Object.values(group)) check(num(row.atk!) && num(row.hp!), 'droneLevelUp')
  for (const d of a.drones) {
    check(
      id(d.type) &&
        d.type <= 3 &&
        id(d.group) &&
        a.droneLevels[d.group] &&
        preset(d.preset) &&
        preset(d.active) &&
        validEmitter(droneSkills.get(d.skill)) &&
        record(d.stars) &&
        Object.keys(d.stars).length > 0 &&
        Object.keys(d.stars).length <= 128,
      'drone #' + d.id
    )
    for (const [n, s] of Object.entries(d.stars))
      check(
        id(Number(n)) &&
          num(s.atk) &&
          num(s.hp) &&
          validEmitter(droneSkills.get(s.skill)) &&
          id(s.cells, 0) &&
          s.cells <= 20,
        'star ' + n
      )
  }
  for (const g of a.guards) {
    check(
      id(g.bullet) &&
        preset(g.preset) &&
        num(g.pve) &&
        id(g.passive, 0) &&
        g.passive <= 12 &&
        id(g.group) &&
        a.guardLevels[g.group] &&
        id(g.starGroup) &&
        a.guardStars[g.starGroup] &&
        Array.isArray(g.skills) &&
        g.skills.length > 0 &&
        g.skills.length <= 50 &&
        g.skills.every((s) => id(s.level) && validEmitter(skills.get(s.id))),
      'guard #' + g.id
    )
  }
  for (const v of a.intelligence) {
    levels(v.levels, 'intelligence #' + v.id)
    check(
      record(v.skills) && Object.keys(v.levels).every((k) => skills.has(v.skills[k]!)),
      'intelligence skills'
    )
  }
  for (const [groups, available] of [
    [a.droneBonds, drones],
    [a.guardBonds, guards],
    [a.intelligenceBonds, intel]
  ] as const) {
    byId(groups, 128, 'bonds')
    for (const b of groups) {
      unique(b.members, 32, 'bond members')
      check(b.members.length > 0 && b.members.every((m) => available.has(m)), 'bond #' + b.id)
      levels(b.levels, 'bond #' + b.id)
      check(
        record(b.threshold) && Object.keys(b.levels).every((k) => id(b.threshold[k]!, 0)),
        'bond threshold'
      )
    }
  }
  check(record(a.profile) && (a.mode !== 'empty' || !Object.keys(a.profile).length), 'profile')
  resolveAccount(a)
}

type SupportWeapon = {
  slot: 'guard' | 'droneBase' | 'droneActive'
  preset: string
  type: number
  pve: number
  skill: Skill
  attr: Values
}
export type AccountResult = {
  intelligencePve: number
  weights: number[]
  bonus: Values
  pending: string[]
  weapons: SupportWeapon[]
  buffs: Buff[]
  conditional: Buff[]
  disabled: number[]
  ignored: string[]
  contextual: { label: string; key: string; amount: number; timed: boolean; reason: Gate }[]
  branches: Values
  series: Values
  active: string[]
}
const aliases: Record<string, string> = {
  'atk#tgt70': 'chipAtk',
  'hpMAX#tgt70': 'chipHp',
  'atk#tgt60': 'rankAtk',
  'hpMAX#tgt60': 'rankHp',
  'atk#total': 'atk',
  'hpMAX#total': 'hp',
  'guardUp#fleet': 'guardUp',
  'dodgeProb#total': 'dodge',
  'critDamage#total': 'critDmg',
  'crit#total': 'crit',
  'critResist#total': 'critResist',
  'critDmgRed#total': 'critDmgRed',
  'physicAtk#fighter': 'physicAtk',
  'energyAtk#fighter': 'energyAtk',
  'physicDef#fighter': 'physicDef',
  'energyDef#fighter': 'energyDef',
  'accuracy#total': 'accuracy',
  'dmgInc#fleet': 'dmgInc',
  'finalDmgRed#fleet': 'finalDmgRed',
  'finalDmgInc#fleet': 'finalDmgInc',
  'resistance#fleet': 'resistance'
}
const series = ['', 'elecUp#fleet', 'refUp#fleet', 'burnUp#fleet']
type Gate = 'requiresHeal' | 'requiresDrone' | 'requiresGuard' | 'requiresPvp'
// BattleEntity.CreateBulletFeature assigns hostile slots only to Drone and Guard,
// never to a PVE prefab that happens to have a similar display name.
export function accountGate(k: string): Gate | undefined {
  switch (k) {
    case 'elecDown#fleet':
    case 'refDown#fleet':
    case 'burnDown#fleet':
      return 'requiresDrone'
    case 'guardDown#fleet':
      return 'requiresGuard'
    case 'cureUp#fleet':
    case 'cureDown#fleet':
      return 'requiresHeal'
    case 'PVPDamageAdd#total':
      return 'requiresPvp'
    default:
      return undefined
  }
}
function add(v: Values, k: string, n: number) {
  if (n) v[k] = f(f(v[k] ?? 0) + f(n))
}

export function resolveAccount(
  a: IntlAccountData | undefined,
  owned: string[] = []
): AccountResult {
  const result: AccountResult = {
    intelligencePve: a?.intelligencePve ?? 0,
    weights: a?.weights ?? [0, 0, 0, 0],
    bonus: {},
    pending: [],
    weapons: [],
    buffs: [],
    conditional: [],
    disabled: [],
    ignored: [],
    contextual: [],
    branches: {},
    series: {},
    active: []
  }
  if (!a) return result
  const p = a.profile
  keys(p, [
    'drones',
    'droneBonds',
    'guard',
    'guardHistory',
    'guardBonds',
    'intelligence',
    'intelligenceBonds',
    'talents',
    'rank'
  ])
  const { bonus, pending, weapons, buffs, active } = result
  function assign(src: Values, label: string, timed = false) {
    const attrs: Values = {}
    for (const [k, n] of Object.entries(src)) {
      if (!n) continue
      const reason = accountGate(k)
      if (reason) {
        result.contextual.push({ label, key: k, amount: n, timed, reason })
        if (timed) add(attrs, k, n)
      } else if (series.includes(k)) add(timed ? attrs : result.series, k, n)
      else if (!timed && /^(dmgInc|dmgRed)#unitBranch[1-5]$/.test(k)) add(result.branches, k, n)
      else if (Object.hasOwn(aliases, k)) add(timed ? attrs : bonus, aliases[k]!, n)
      else pending.push(label + ' · ' + k)
    }
    return attrs
  }
  function skill(id: number) {
    const skill = a!.skills.find((s) => s.id === id)
    check(skill, 'skill #' + id)
    for (const n of skill.effects) {
      const effect = a!.effects.find((e) => e.id === n)
      check(effect, 'battle_buff #' + n)
      const timed =
        effect.trigger !== 'start' ||
        effect.duration > 0 ||
        effect.delay > 0 ||
        !!effect.threshold ||
        !!effect.drone
      const label = 'battle_buff #' + effect.id
      if (effect.command?.kind === 'ignored') {
        const origin = effect.sibling ? label + ' → #' + effect.sibling : label
        result.ignored.push(origin + ' · cmd' + effect.command.cmd)
      }
      if (effect.disabled) {
        result.disabled.push(effect.id)
        continue
      }
      if (effect.condition) {
        result.conditional.push(effect)
        continue
      }
      const attrs = assign(effect.attrs, label, timed)
      if (
        effect.immediate > 0 ||
        effect.guardHit ||
        effect.speed ||
        (effect.command && effect.command.kind !== 'ignored') ||
        (timed && Object.keys(attrs).length)
      )
        buffs.push({ ...effect, attrs })
      if (effect.pending)
        pending.push(effect.sibling ? label + ' → #' + effect.sibling + ' · cmd50' : label)
    }
    return skill
  }
  function entries(
    list: Entry[] | undefined,
    limit: number,
    label: string,
    fields = ['id', 'level']
  ) {
    if (list === undefined) return []
    byId(list, limit, label)
    for (const v of list) {
      keys(v, fields)
      check(id(v.level, 0), label + ' level')
    }
    return list
  }
  if (p.rank !== undefined) assign(row(a.rank, p.rank, 'military_rank_lvup'), 'rank')
  for (const v of entries(p.talents, 12, 'talents'))
    assign(row(a.talents[v.id], v.level, 'talent #' + v.id), 'talent #' + v.id)
  const droneBonuses: Values = {}
  for (const v of entries(p.droneBonds, 9, 'droneBonds')) {
    const group = a.droneBonds.find((g) => g.id === v.id)
    check(group, 'drone bond #' + v.id)
    // Composition is persisted independently of the three currently deployed drones.
    const attrs = row(group.levels, v.level, 'drone bond #' + v.id)
    const label = 'drone_combine #' + v.id
    for (const [k, n] of Object.entries(attrs)) {
      if (k === 'atkP#drone' || k === 'hpMAXP#drone') add(droneBonuses, k, n)
      else assign({ [k]: n }, label)
    }
    active.push(label + ' Lv.' + v.level)
  }
  entries(p.drones, 3, 'drones', ['id', 'level', 'star', 'passive'])
  let atk = 0,
    hp = 0
  for (const v of p.drones ?? []) {
    const d = a.drones.find((d) => d.id === v.id)
    check(d, 'drone #' + v.id)
    const level = row(a.droneLevels[d.group], v.level, 'drone level')
    const star = row(d.stars, v.star, 'drone star')
    const stat = (base: number, ratio: number, k: string) =>
      Math.trunc(f(f(base) * f(f(1 + f(ratio)) + f(droneBonuses[k] ?? 0))))
    atk += stat(level.atk!, star.atk, 'atkP#drone')
    hp += stat(level.hp!, star.hp, 'hpMAXP#drone')
    unique(v.passive ?? [], star.cells, 'drone passive slots')
    const best = new Map<number, Passive>()
    for (const skill of v.passive ?? []) {
      const item = a.dronePassives.find((p) => p.id === skill)
      check(item, 'drone passive #' + skill)
      if ((best.get(item.category)?.rarity ?? 0) < item.rarity) best.set(item.category, item)
    }
    for (const passive of best.values())
      if (passive.pending) pending.push('drone_skill #' + passive.id)
    for (const base of [true, false]) {
      const skill = a.droneSkills.find((s) => s.id === (base ? d.skill : star.skill))
      check(skill, 'drone skill #' + d.id)
      const attr: Values = { ...skill.attr }
      for (const passive of best.values())
        for (const [k, n] of Object.entries(base ? passive.base : passive.active)) add(attr, k, n)
      weapons.push({
        slot: base ? 'droneBase' : 'droneActive',
        preset: base ? d.preset : d.active,
        type: d.type,
        pve: 1,
        skill,
        attr
      })
      if (skill.effects.length && !skill.dronePlan)
        pending.push('drone_skill #' + skill.id + ' · ' + skill.effects.join(', '))
      if (skill.pending) pending.push('drone_skill #' + skill.id)
    }
  }
  add(bonus, 'droneAtk', Math.trunc(f(f(atk) * f(a.atkRatio))))
  add(bonus, 'droneHp', Math.trunc(f(f(hp) * f(a.hpRatio))))
  applyDronePlans(weapons, bonus)
  const history = new Set(owned)
  unique(p.guardHistory ?? [], a.guards.length, 'guard history')
  for (const n of p.guardHistory ?? []) {
    check(
      a.guards.some((g) => g.id === n),
      'guard history #' + n
    )
    history.add('guard' + n)
  }
  if (p.guard !== undefined) {
    const v = p.guard
    keys(v, ['id', 'level', 'star', 'passive'])
    const g = a.guards.find((g) => g.id === v.id)
    check(g, 'guard #' + v.id)
    history.add('guard' + v.id)
    assign(row(a.guardLevels[g.group], v.level, 'guard level'), 'guard_level')
    assign(row(a.guardStars[g.starGroup], v.star, 'guard star'), 'guard_star')
    for (const x of entries(v.passive, g.passive, 'guard passive'))
      assign(
        row(a.guardPassives[x.id], x.level, 'passive #' + x.id),
        'guard_passive_skill_level #' + x.id
      )
    const unlock = g.skills.filter((s) => s.level <= v.level).sort((a, b) => b.level - a.level)[0]
    check(unlock, 'guard_unlock_skill')
    weapons.push({
      slot: 'guard',
      preset: g.preset,
      type: 0,
      pve: g.pve,
      skill: skill(unlock.id),
      attr: { bulletPrefabIdx: g.bullet }
    })
  }
  unique(p.guardBonds ?? [], a.guardBonds.length, 'guard bonds')
  for (const n of p.guardBonds ?? []) {
    const b = a.guardBonds.find((b) => b.id === n)
    check(b, 'guard bond #' + n)
    const label = 'guardSet' + n
    if (!b.members.every((id) => history.has('guard' + id))) {
      pending.push(label + ' · ' + b.members.join(', '))
      continue
    }
    assign(b.levels[1]!, label)
    active.push(label)
  }
  entries(p.intelligence, a.intelligence.length, 'intelligence', ['id', 'level', 'deployed'])
  const intel = new Map<number, number>()
  let deployed = 0
  for (const v of p.intelligence ?? []) {
    const i = a.intelligence.find((i) => i.id === v.id)
    check(
      i && (v.deployed === undefined || typeof v.deployed === 'boolean'),
      'intelligence #' + v.id
    )
    assign(row(i.levels, v.level, 'intelligence level'), 'intelligence #' + v.id)
    intel.set(v.id, v.level)
    if (v.deployed) {
      check(++deployed <= 3, 'intelligence slots')
      skill(i.skills[v.level]!)
    }
  }
  for (const v of entries(p.intelligenceBonds, a.intelligenceBonds.length, 'intelligenceBonds')) {
    const group = a.intelligenceBonds.find((g) => g.id === v.id)
    check(group, 'intelligence bond #' + v.id)
    const threshold = row(group.threshold, v.level, 'intelligence bond level')
    const label = 'intelligenceSet' + v.id + ' Lv.' + v.level
    if (!group.members.every((id) => (intel.get(id) ?? -1) >= threshold)) {
      pending.push(label + ' · ' + group.members.join(', ') + ' ≥ ' + threshold)
      continue
    }
    assign(row(group.levels, v.level, label), label)
    active.push(label)
  }
  result.pending = [...new Set(pending)]
  return result
}

/** DamageCalculator evaluates EnemyHpPct for every impact, before subtracting that hit. */
export function accountDamageBonus(account: AccountResult, hpRatio: number) {
  let total = 0
  for (const b of account.conditional) {
    const active = b.condition === 'EnemyHpPct>0.6' ? f(hpRatio) > f(0.6) : f(hpRatio) < f(0.35)
    if (active) total = f(total + f(b.attrs['dmgInc#fleet'] ?? 0))
  }
  return total
}

export function applyIntlAccount(
  data: IntlAccountData | undefined,
  overrides: Values,
  numerical: NumericalDocument,
  owned?: string[]
) {
  const result = resolveAccount(data, owned)
  for (const [k, v] of Object.entries(result.bonus)) {
    const base = overrides[k] ?? numerical.inputs.find((i) => i.id === k)?.value
    check(base !== undefined, 'numerical input ' + k)
    overrides[k] = f(f(base) + v)
  }
  return result
}

/** Emits an immediate command into the same damage path. No projectile time or collision roll. */
function immediate(at: number, id: number, atk: number, scale: number, element: number): IntlShot {
  return {
    slot: 'intelligence',
    preset: 'battle_buff#' + id,
    at,
    transformed: false,
    element,
    speed: 0,
    acceleration: 0,
    angle: 0,
    homing: false,
    homingTurn: 0,
    offset: 0,
    lifetime: 0,
    pierce: 0,
    bounce: 0,
    blast: 0,
    blastScale: 0,
    blastCount: 0,
    blastDelay: 0,
    blastOnEnd: false,
    blastPierce: 0,
    wallBounceDuration: 0,
    ignoreCreatorHit: false,
    dot: false,
    tick: 0,
    critBonus: 0,
    byCards: true,
    atk,
    scale,
    field: 0,
    elementBonus: 0
  }
}

export function createAccountFire(
  account: AccountResult,
  data: IntlWeapons,
  rng: () => number,
  fighterElement = 0
) {
  const transfer = account.buffs
    .map((b) => b.command)
    .find((c): c is Extract<RootCommand, { kind: 'transfer' }> => c?.kind === 'transfer')
  const branch = account.branches
  const byBranch = Object.keys(branch).length > 0
  // AttrDomain 1001002 is active emitter 2 of the drone fleet. The [6] bonus
  // applies to Burn | Indirect ticks only, never to direct projectile damage.
  let burn = f(transfer?.bonus ?? 0)
  const enemies = new WeakMap<object, Values>()
  const channels = account.weapons.map((w) => {
    const emitter = createAuxEmitter(data, rng)
    // The INTL queues already include their own start offset. The override
    // replaces the per-bullet interval, it does not delay the first volley.
    const attr: Values = { ...w.attr, ovrdFiringInt: w.skill.cd }
    // PlayerCommandSender.SetElemDmgTag takes the fighter's element, not its main gun.
    emitter.begin(w.slot, w.preset, 0, Infinity, 0, fighterElement, attr)
    return { w, emitter, attr }
  })
  const state = account.buffs
    .filter((b) => b.command?.kind !== 'transfer')
    .map((b) => ({
      b,
      target: undefined as object | undefined,
      first: undefined as boolean | undefined,
      crossed: false,
      count: 0,
      elapsed: 0,
      remaining: 0,
      expires: Infinity,
      next:
        b.trigger === 'guard' || b.drone || b.threshold
          ? Infinity
          : b.delay + (b.trigger === 'interval' ? b.interval : 0)
    }))
  const modifiers = { ...account.series }
  const contextual: Values = {}
  for (const entry of account.contextual) if (!entry.timed) add(contextual, entry.key, entry.amount)
  const cast: Values = {},
    deployed: Values = {}
  for (const { w } of channels) if (w.slot === 'droneActive') add(deployed, String(w.type), 1)
  const guard = account.weapons.find((w) => w.slot === 'guard')
  const firstDodge = state.filter((s) => s.b.first === 'dodge')
  const firstCrit = state.filter((s) => s.b.first === 'crit')
  const thresholds = state.filter((s) => s.b.threshold)
  let minimum = 1
  let clock = 0
  return {
    get contextual(): Readonly<Values> {
      return { ...contextual }
    },
    bindShot(shot: IntlShot, panel: Values, source?: () => [number, number]) {
      bindTransfer(shot, panel, transfer, source)
    },
    // Cure and electric modifiers remain entity-scoped even in campaigns
    // without enemy healing or hostile electric drones.
    enemyModifiers(target: object): Readonly<Values> | undefined {
      return enemies.get(target)
    },
    inputs(
      shot: IntlShot | undefined,
      target: object,
      base: Values,
      branches?: number[]
    ): Values | undefined {
      let inputs = shot && transferInputs(shot)
      const enemy = shot ? undefined : enemies.get(target)
      if (enemy?.dmgInc)
        inputs = { enemyDmgInc: Math.max(-1, f((base.enemyDmgInc ?? 0) + enemy.dmgInc)) }
      if (byBranch && branches?.length) {
        // ValueSetExt.CalcByBranch adds both tags. CalcRedByBranch caps and
        // multiplies each reduction separately in the numerical kernel.
        const [first, second] = branches
        if (shot) {
          const added = f(
            (branch['dmgInc#unitBranch' + first] ?? 0) + (branch['dmgInc#unitBranch' + second] ?? 0)
          )
          if (added) (inputs ??= {}).branchDmgInc = f((base.branchDmgInc ?? 0) + added)
        } else {
          const one = branch['dmgRed#unitBranch' + first],
            two = branch['dmgRed#unitBranch' + second]
          if (one) (inputs ??= {}).branchRed1 = Math.min(1, f((base.branchRed1 ?? 0) + one))
          if (two) (inputs ??= {}).branchRed2 = Math.min(1, f((base.branchRed2 ?? 0) + two))
        }
      }
      return inputs
    },
    // BehavBuff counts the first *attempt*, including a failed hit. Each
    // EotBehavBuff clears its own record at the end of every interval.
    incoming(dodged: boolean) {
      for (const s of firstDodge) s.first ??= dodged
    },
    outgoing(slot: IntlShot['slot'], critical: boolean) {
      if (
        !firstCrit.length ||
        slot === 'droneBase' ||
        slot === 'droneActive' ||
        slot === 'intelligence' ||
        slot === 'guard'
      )
        return
      for (const s of firstCrit) s.first ??= critical
    },
    // OwnerFirstHpPercentProvider requires a new low and isTriggered=false.
    health(ratio: number) {
      if (!thresholds.length || f(ratio) >= minimum) return
      minimum = f(ratio)
      for (const s of thresholds)
        if (!s.crossed && minimum < f(s.b.threshold!)) {
          s.crossed = true
          s.next = clock + s.b.delay
        }
    },
    advance(
      to: number,
      attack: number,
      fire: (shot: IntlShot) => void,
      update?: (delta: Values) => void,
      enemy: Values | null = {},
      selectTarget?: () => object | undefined,
      step?: { dt: number; phase: 'buffs' | 'shots' }
    ) {
      check(num(to, clock, 86400) && num(attack, 0, 1e16), 'support clock / atk')
      if (step)
        check(
          num(step.dt, 1e-7, 1) &&
            (step.phase === 'buffs'
              ? Math.abs(to - clock - step.dt) < 1e-6
              : step.phase === 'shots' && to === clock),
          'support frame'
        )
      clock = to
      if (!channels.length && !state.length) return
      const weighted = (ratio: number) => Math.trunc(f(f(attack) * f(ratio)))
      function modify(b: Buff, n: number) {
        const delta: Values = {}
        if (b.speed)
          for (const { w, attr } of channels)
            if (w.slot === 'droneActive' && w.type === b.drone) {
              add(attr, 'firingIntRate', b.speed * n)
              add(attr, 'emitterIntRate', b.speed * n)
            }
        for (const [k, v] of Object.entries(b.attrs))
          add(series.includes(k) ? modifiers : accountGate(k) ? contextual : delta, k, v * n)
        if (Object.keys(delta).length) update?.(delta)
      }
      function detach(s: (typeof state)[number]) {
        if (s.target) enemies.delete(s.target)
        s.target = undefined
      }
      function trigger(s: (typeof state)[number], time: number) {
        const b = s.b
        if (b.first && !s.first) return
        const command = b.command
        // ObjBuffManager removes the oldest Time stack *before* AddStack's
        // probability roll. A failed refresh therefore leaves one fewer stack.
        if (command?.kind === 'burn' && s.count === b.max) {
          burn = f(burn - f(command.bonus))
          s.count--
        }
        if (b.chance && !rollChance(calcChance(modifiers, b.chance, enemy), rng)) return
        if (command?.kind === 'burn') burn = f(burn + f(command.bonus))
        if (command?.kind === 'enemy') {
          // Guard occupies one slot. A refreshed stack rolls back the prior
          // entity even if the next GetAttackTarget call finds no live enemy.
          detach(s)
          s.target = selectTarget ? selectTarget() : (enemy ?? undefined)
          if (s.target) enemies.set(s.target, { [command.attr]: f(command.amount) })
        }
        if (b.immediate > 0 && enemy !== null)
          fire(
            immediate(time, b.id, weighted(account.intelligencePve), b.immediate, fighterElement)
          )
        if (b.guardHit && guard && enemy !== null)
          fire({
            ...immediate(time, b.id, weighted(guard.pve), guard.skill.scale, fighterElement),
            slot: 'guard'
          })
        if (s.count < b.max) {
          modify(b, 1)
          s.count++
        }
        if (b.duration) {
          s.expires = time + b.duration
          s.remaining = f(b.duration)
        }
      }
      function expire(s: (typeof state)[number]) {
        detach(s)
        modify(s.b, -s.count)
        s.count = 0
        s.expires = Infinity
      }
      if (step?.phase === 'buffs') {
        // GameTimer.OnUpdate runs unit updates before bullet travel, then
        // UpdateShots. BattleBuff.Update discards eot overshoot on each tick.
        const dt = f(step.dt),
          time = to - step.dt
        for (let i = state.length - 1; i >= 0; --i) {
          const s = state[i]!,
            b = s.b
          if (s.next === 0 && b.trigger === 'start') {
            trigger(s, time)
            s.next = Infinity
          }
          if (s.expires !== Infinity) {
            s.remaining = f(s.remaining - dt)
            if (s.remaining <= 0) expire(s)
          }
          if (s.next === Infinity) continue
          s.elapsed = f(s.elapsed + dt)
          const periodic = b.trigger === 'interval'
          if (s.elapsed >= f(periodic ? b.interval : b.delay)) {
            trigger(s, time)
            s.first = undefined
            s.elapsed = 0
            if (!periodic) s.next = Infinity
          }
        }
        return
      }
      if (step) {
        for (const s of thresholds)
          if (s.next !== Infinity && !s.b.delay) {
            trigger(s, to - step.dt)
            s.next = Infinity
          }
      }
      let budget = 100000
      function timers(end: number) {
        while (state.length) {
          let current: (typeof state)[number] | undefined
          let time = end
          for (const s of state) {
            const next = Math.min(s.next, s.expires)
            if (next < time) {
              current = s
              time = next
            }
          }
          if (!current) return
          check(--budget > 0, 'buff event limit')
          if (current.expires === time) expire(current)
          else {
            trigger(current, time)
            current.first = undefined
            current.next = current.b.trigger === 'interval' ? time + current.b.interval : Infinity
          }
        }
      }
      const events: { time: number; guard?: boolean; drone?: number; run: () => void }[] = []
      for (const { w, emitter } of channels)
        emitter.advance(
          to,
          (shot) => {
            events.push({
              time: shot.at,
              guard: w.slot === 'guard' && shot.tick === 0,
              drone: w.slot === 'droneActive' && shot.tick === 0 ? w.type : 0,
              run: () => {
                fire({
                  ...shot,
                  ...droneShot(w, shot),
                  droneType: w.type,
                  ...(w.type === 3 && w.slot === 'droneActive' && burn ? { burnDmgInc: burn } : {}),
                  atk: weighted(w.pve) + (w.attr.atk ?? 0),
                  scale: w.attr.ovrdAtkAddition ?? w.skill.scale,
                  byCards: true,
                  droneTypeUp: modifiers[series[w.type]!] ?? 0
                })
              }
            })
          },
          step
        )
      events.sort((a, b) => a.time - b.time)
      for (const event of events) {
        if (!step) timers(event.time + 1e-8)
        event.run()
        if (event.guard) for (const s of state) if (s.b.trigger === 'guard') trigger(s, event.time)
        if (event.drone) {
          const type = event.drone
          cast[type] = (cast[type] ?? 0) + 1
          if ((deployed[type] ?? 0) >= 3 && cast[type]! % 3 === 0)
            for (const s of state) if (s.b.drone === type) trigger(s, event.time)
        }
      }
      if (!step) timers(to - 1e-8)
    }
  }
}
