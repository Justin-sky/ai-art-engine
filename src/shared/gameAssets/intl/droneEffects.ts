import { rollChance } from './droneTrigger'
import { weaponDamage, type IntlShot } from './weapons'

type Values = Record<string, number>
const f = Math.fround
const kinds = [
  'electric',
  'critical',
  'haste',
  'stackBonus',
  'burningBonus',
  'burnBonus',
  'rampCrit',
  'hp',
  'defense',
  'physicRed',
  'energyRed',
  'shock',
  'flammable',
  'burn',
  'reflection',
  'unknownReflectionKey',
  'missingDispelCommand',
  'wrongAddBuffCommand',
  'unboundReflection'
] as const
export interface DroneAction {
  // id is always the drone_skill reference. child is the hit-time battle_buff.
  id: number
  child?: number
  group: number
  max: number
  rule: number
  scope: 'self' | 'striker' | 'fleet' | 'all'
  kind: (typeof kinds)[number]
  value: number
  extra: number
  duration: number
  interval: number
  chance: number
}

export interface DronePlan {
  tag: number
  actions: DroneAction[]
}

type Channel = {
  slot: string
  type: number
  skill: { dronePlan?: DronePlan }
  attr: Values
}

export function validateDronePlan(plan: DronePlan, effects: number[]) {
  const valid = (n: number, max: number) => Number.isFinite(n) && n >= 0 && n <= max
  const id = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= 1e9
  if (
    !plan ||
    ![64, 128, 129, 137].includes(plan.tag) ||
    !Array.isArray(plan.actions) ||
    plan.actions.length > 16 ||
    !plan.actions.every(
      (a) =>
        a &&
        id(a.id) &&
        id(a.group) &&
        (a.child === undefined || id(a.child)) &&
        effects.includes(a.id) &&
        id(a.max) &&
        a.max <= 16 &&
        [0, 2].includes(a.rule) &&
        ['self', 'striker', 'all', 'fleet'].includes(a.scope) &&
        kinds.includes(a.kind) &&
        valid(a.duration, 3600) &&
        valid(a.interval, 3600) &&
        valid(a.chance, 1) &&
        valid(a.value, 1e6) &&
        valid(a.extra, 1e6) &&
        (a.kind !== 'burn' || (a.group === 90712 && a.interval === 1)) &&
        (a.kind !== 'rampCrit' || a.interval === 1) &&
        (!['shock', 'flammable'].includes(a.kind) || a.duration > 0)
    ) ||
    !effects.every((n) => plan.actions.some((a) => a.id === n))
  )
    throw new Error('Invalid INTL drone plan')
}

function add(v: Values, k: string, n: number) {
  if (n) v[k] = f(f(v[k] ?? 0) + f(n))
}

function stack<T extends { group: number; max: number; rule: number }>(list: T[], entry: T) {
  const same = list.filter((a) => a.group === entry.group)
  if (same.length >= entry.max) {
    if (entry.rule === 2) return
    list.splice(list.indexOf(same[0]!), 1)
  }
  list.push(entry)
}

// DroneDataProvider installs one skill per owner. BuffDomain controls which
// ES receives the buff. Its AttrDomain selector is a separate decision.
// The source slot is taken from the affected ES, not the original sender.
// Keep the resolved copy on a private channel, never mutate the model.
export function applyDronePlans(weapons: Channel[], bonus: Values) {
  const active = weapons.filter((w) => w.slot === 'droneActive')
  const fleet: DroneAction[] = []
  const actions = active.map((): DroneAction[] => [])
  for (const owner of active) {
    for (const a of owner.skill.dronePlan?.actions ?? []) {
      if (a.scope === 'fleet') {
        stack(fleet, a)
        continue
      }
      for (const [i, w] of active.entries()) {
        if (a.scope === 'self' && w !== owner) continue
        if (a.scope === 'striker' && w.type !== 1) continue
        // Different HitEntity commands can send multiple children on one
        // contact. Their stackGroup applies to the enemy at hit time.
        if (a.child) actions[i]!.push(a)
        else stack(actions[i]!, a)
      }
    }
  }
  for (const a of fleet) {
    if (a.kind === 'hp') add(bonus, 'hpP', a.value)
    if (a.kind === 'defense') {
      add(bonus, 'physicDef', a.value)
      add(bonus, 'energyDef', a.extra)
    }
  }
  for (const [i, w] of active.entries()) {
    const plan = w.skill.dronePlan
    if (!plan) continue
    const accepted = actions[i]!
    for (const a of accepted)
      if (a.kind === 'haste') {
        add(w.attr, 'firingIntRate', a.value)
        add(w.attr, 'emitterIntRate', a.extra)
      }
    w.skill = { ...w.skill, dronePlan: { tag: plan.tag, actions: [...accepted, ...fleet] } }
  }
}

export function droneShot(w: Channel, shot: IntlShot) {
  const plan = w.skill.dronePlan
  if (!plan) return {}
  const element = shot.element === 1 ? w.attr.physicAtk : shot.element === 2 ? w.attr.energyAtk : 0
  return {
    dronePlan: plan,
    elementBonus: shot.elementBonus + (element ?? 0),
    // Drone crit goes through the normal resistance, transfer and cap path
    // in DamageCalculator, never the post-cap additive shortcut.
    droneCrit: shot.critBonus,
    critBonus: 0
  }
}

interface Mark extends DroneAction {
  expires: number
}
type Burning = { damage: number[]; next: number }
type State = { marks: Mark[]; burning?: Burning }

function effect(state: State | undefined, kind: 'shock' | 'flammable', now: number) {
  let sum = 0
  for (const a of state?.marks ?? [])
    if (a.kind === kind && a.expires > now + 1e-8) sum = f(sum + f(a.value))
  return sum
}

// DamageCalculator.IndirectDamage inherits the original hit's attack,
// critical and random rolls. Only the type and vulnerability are replaced.
// The additive stack term must be divided by this emitter's own coefficient.
function burnDamage(
  shot: IntlShot,
  v: Values,
  rate: number,
  critical: boolean,
  bonus: number,
  vulnerability: number,
  ratio: number
) {
  const type = f((v.indirectTypeDmgInc ?? 0) + bonus)
  const status = f((v.indirectStatusDmgInc ?? 0) + vulnerability)
  const boosted = v.boostedIncRatio !== undefined && v.boostedIncRatio === v.dmgIncRatio
  const additive = (boosted ? v.boostedBonus : v.additiveBonus) ?? 1
  const dmgIncRatio = f(f(additive * f(1 + type)) * f(1 + status))
  return weaponDamage(
    rate === 1 ? shot : { ...shot, scale: shot.scale * rate },
    { ...v, typeDmgInc: type, statusDmgInc: status, dmgIncRatio },
    critical,
    ratio
  )
}

export function createDroneEffects<T extends object>(weapons: Channel[], rng: () => number) {
  const states = new Map<T, State>()
  const reductions: Values = {}
  for (const a of weapons.find((w) => w.slot === 'droneActive')?.skill.dronePlan?.actions ?? []) {
    if (a.kind === 'physicRed') add(reductions, '1', a.value)
    if (a.kind === 'energyRed') add(reductions, '2', a.value)
  }
  return {
    inputs(target: T, shot: IntlShot | undefined, element: number, now: number) {
      if (!shot) {
        const reduction = reductions[String(element)]
        return reduction ? ({ elementRed: reduction } as Values) : undefined
      }
      const plan = shot.dronePlan
      if (!plan) return
      const state = states.get(target)
      const n = state?.burning?.damage.length ?? 0
      const v: Values = {}
      add(v, 'crit', shot.droneCrit ?? 0)
      // ValueSet.CalcByDamageType uses bit inclusion, not equality.
      if (plan.tag & 8) add(v, 'statusDmgInc', effect(state, 'shock', now))
      for (const a of plan.actions) {
        switch (a.kind) {
          case 'electric':
            if (plan.tag & 1) add(v, 'typeDmgInc', a.value)
            break
          case 'critical':
            if (plan.tag & 1) {
              add(v, 'typeCrit', a.value)
              add(v, 'typeCritDmg', a.extra)
            }
            break
          case 'stackBonus':
            add(v, 'stackDmgInc', n * a.value)
            break
          case 'burningBonus':
            if (n) add(v, 'inStatusDmgInc', a.value)
            break
          case 'rampCrit':
            // EotBehav triggers once per interval. maxStack caps copies
            // of the buff, not the number of executions of its command.
            add(v, 'crit', Math.min(1, Math.floor((now + 1e-8) / a.interval) * a.value))
            break
        }
      }
      return v
    },
    hit(
      target: T,
      shot: IntlShot,
      values: Values,
      rate: number,
      now: number,
      critical = false,
      dodged = false
    ) {
      const plan = shot.dronePlan
      if (!plan || !plan.actions.some((a) => !!a.child)) return
      let state = states.get(target)
      if (!state) {
        state = { marks: [] }
        states.set(target, state)
      }
      const vulnerability = effect(state, 'flammable', now)
      let bonus = shot.burnDmgInc ?? 0
      for (const a of plan.actions) if (a.kind === 'burnBonus') bonus = f(bonus + f(a.value))
      for (const a of plan.actions) {
        if (a.kind === 'shock' || a.kind === 'flammable') {
          state.marks = state.marks.filter((m) => m.expires > now + 1e-8)
          for (const m of state.marks) if (m.child === a.child) m.expires = now + a.duration
          stack(state.marks, { ...a, expires: now + a.duration })
        } else if (a.kind === 'burn') {
          // ObjBuffManager.AddStack evicts before AddStack rolls. The normal
          // and extra burns share a group but check their own 6/9 caps.
          const burn = (state.burning ??= { damage: [], next: now + a.interval })
          if (burn.damage.length >= a.max) burn.damage.shift()
          if (!rollChance(a.chance, rng)) continue
          const amount = dodged
            ? 0
            : burnDamage(shot, values, rate, critical, bonus, vulnerability, a.value)
          if (!Number.isSafeInteger(amount) || amount < 0)
            throw new Error('Invalid INTL burn damage')
          burn.damage.push(amount)
        }
      }
    },
    tick(
      now: number,
      deal: (target: T, damage: number) => void,
      valid: (target: T) => boolean = () => true
    ) {
      if (!states.size) return
      if (!Number.isFinite(now) || now < 0 || now > 86400)
        throw new Error('Invalid INTL drone time')
      for (const [target, state] of states) {
        if (!valid(target)) {
          states.delete(target)
          continue
        }
        const burn = state.burning
        // EotBehavBuff.Update returns early for isMemberOfComp. Only
        // BuffComposition.Update advances that clock. It does not consume
        // the configured duration. End on entity removal or replacement.
        if (burn) {
          while (burn.next <= now + 1e-8) {
            burn.next += 1
            let sum = 0
            for (const v of burn.damage) sum = f(sum + f(v))
            if (sum > 0) deal(target, Math.trunc(sum))
            if (!valid(target)) {
              states.delete(target)
              break
            }
          }
        } else if (state.marks.every((m) => m.expires <= now + 1e-8)) states.delete(target)
      }
    }
  }
}
