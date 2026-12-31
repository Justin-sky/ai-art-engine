import { applyIntlAccount, createAccountFire, accountDamageBonus } from './account'
import { createDroneEffects } from './droneEffects'
import { createGround, type LandDropRule } from './ground'
import { pickups } from './pickups'
import { createMxRng } from '../machinationsV2'
import { BuildKernel, mapBuildInputs, selectLoadout } from '../build/kernel'
import { ensure, NumericalKernel, type Values } from '../simulation/numeric'
import type { AnalysisProject } from '../analysis/project'
import { createFireControl, weaponDamage, type IntlShot } from './weapons'
import { projectiles, type SweepObserver, type SweepQuery } from './projectiles'
import {
  pickIntlWave,
  dependentPart,
  waveDropParts,
  positionAt,
  partPositionAt,
  type IntlPart,
  type IntlSpawn,
  type IntlShot as Pattern
} from './waves'
import { touches } from './contact'
import { createProgression, distribute, type Drop } from './progression'
import {
  checkSettings,
  checkPath,
  position,
  type BattleSettings,
  type BattleChoice,
  type WaveResult,
  type Frame,
  type Stats,
  type Movement
} from './model'

interface Target {
  source: IntlPart
  hw: number
  hd: number
  hp: number
  shield: number
  unit: Enemy
  x: number
  z: number
  shots: { pattern: Pattern; at: number; index: number }[]
}
interface Enemy {
  spec: IntlSpawn
  start: number
  since: number
  step: number
  alive: boolean
  targets: Target[]
  x: number
  z: number
  visible: boolean
  crashed: boolean
}
interface Bullet {
  increase: number
  x: number
  z: number
  dx: number
  dz: number
  end: number
  owner: Target
  scale: number
  accel: number
  turn: number
}
export interface Options {
  /** Synchronous, uncapped instrumentation. Never serialized in the editable model. */
  observe?: {
    query?: SweepQuery
    snapshot?: (view: Frame) => void
    outgoing: SweepObserver
    incoming: (x: number, z: number, dx: number, dz: number, radius: number, hit: boolean) => void
    damage: (
      target: object,
      hp: number,
      shield: number,
      shot: IntlShot,
      values: Values,
      critical: boolean,
      raw: number,
      dealt: number
    ) => void
    frame: (
      step: number,
      wave: number,
      remaining: number,
      killed: number,
      hp: number,
      shots: number,
      parts: number,
      damage: number,
      x: number,
      z: number
    ) => void
    end: (row: WaveResult) => void
  }
  singleWave?: boolean
  settings?: BattleSettings
  seed?: number
  loadout?: string
  record?: boolean
  recordWave?: number
  path?: Movement[]
  // Supply actual server drop group resolutions by wave ID if a local trace exists.
  resolved?: Record<number, number[]>
  settlement?: { starBonus?: number; eventStarBonus?: number; firstGuideEligible?: boolean }
  landDrops?: Record<number, LandDropRule[]>
  /** Additional revival rights from a captured build. No purchase is performed. */
  extraRevival?: { count: number; hpRatio: number }
  /** A linked draft owns all choices in the run, including same-level rewards. */
  draft?: {
    pick: (level: number, source: BattleChoice['source']) => BattleChoice | undefined
    /** Edited aggregate bonuses replace native parent + child bonuses, never the emitter logic. */
    overrides: ReadonlyMap<number, Values>
  }
}
const dt = 1 / 30
const rad = Math.PI / 180
const round = (n: number) => Math.round(n * 1000) / 1000
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))

/** A campaign trial shares the editable numerical kernel and the active build.
 * It has its own projectile clock; it never consumes the 320-shot proxy result. */
export function prepareCampaign(p: Pick<AnalysisProject, 'intl' | 'build' | 'numerical' | 'seed'>) {
  ensure(p.intl && p.build, 'Missing INTL data')
  const d = p.intl,
    build = p.build
  const kernel = new NumericalKernel(p.numerical),
    builder = new BuildKernel(build)
  return function run(opt: Options = {}) {
    const settings = opt.settings ?? d.settings
    const stage = checkSettings(d, settings)
    if (opt.recordWave !== undefined)
      ensure(
        stage.waves.slice(settings.start - 1).some((w) => w.id === opt.recordWave && w.type !== 3),
        'Invalid replay wave'
      )
    const seed = opt.seed ?? p.seed
    ensure(Number.isSafeInteger(seed), 'Invalid seed')
    const loadout = selectLoadout(build, opt.loadout ?? build.active)
    const own = builder.resolve(loadout)
    ensure(!own.issues.length, 'Invalid build')
    const rng = createMxRng(seed),
      group = createMxRng(seed ^ 0x311),
      loot = createMxRng(seed ^ 0x427),
      draw = createMxRng(seed ^ 0x555),
      aim = createMxRng(seed ^ 0x687),
      skillTarget = createMxRng(seed ^ 0x98f)
    const pilot = Number(loadout.picks.fighter?.[0]?.slice(1))
    const body = d.rules.bodies[pilot]
    ensure(body, 'Missing fighter collision profile')
    const path = opt.path ?? []
    checkPath(path)
    const progress = createProgression(d.rules, stage.id, loadout.picks, loot, draw)
    function playerContact(dx: number, dz: number, mx: number, mz: number, radius: number) {
      const hit = touches(body!, dx, dz, mx, mz, radius)
      opt.observe?.incoming(dx, dz, mx, mz, radius, hit)
      return hit
    }
    const overrides: Values = {
      ...mapBuildInputs(build, own),
      opponentHp: 0,
      recommendCombatPower: stage.power,
      powerImpactThreshold: stage.threshold
    }
    const account = applyIntlAccount(d.account, overrides, p.numerical, loadout.owned)
    const support = createAccountFire(
      account,
      d.weapons,
      createMxRng(seed ^ 0x956),
      d.weapons.fighters.find((f) => f.id === pilot)?.element ?? 0
    )
    const drones = createDroneEffects<Target>(account.weapons, createMxRng(seed ^ 0x952))
    const ground = createGround(
      d.ground,
      stage.id,
      createMxRng(seed ^ 0x843),
      createMxRng(seed ^ 0x851)
    )
    const items = pickups(createMxRng(seed ^ 0x967))
    const [range, revivalShield] = d.rules.inherent?.[pilot] ?? [3.6, 3]
    const extra = opt.extraRevival ?? { count: 0, hpRatio: 1 }
    ensure(
      Number.isSafeInteger(extra.count) &&
        extra.count >= 0 &&
        extra.count <= 10 &&
        Number.isFinite(extra.hpRatio) &&
        extra.hpRatio > 0 &&
        extra.hpRatio <= 1,
      'Invalid extra revival'
    )
    let suction = range,
      revivals = 0,
      invulnerableUntil = 0
    const equipped = {
      fighterStar: settings.fighterStar ?? 0,
      gearDroneAtk: own.attributes.droneAtk ?? 0,
      accountDroneAtk: account.bonus.droneAtk ?? 0
    }
    const initial = kernel.evaluate(overrides)
    let panel: Values = { ...own.attributes, ...initial, ...equipped }
    const guns = createFireControl(d.weapons, loadout.picks, panel, createMxRng(seed ^ 0x732))
    const buffs: Values = { hpP: guns.hpBonus, forceDodge: guns.dodgeBonus }
    const cache = new Map<string, Values>()
    let hp = initial.combinedHp!,
      max = hp,
      shield = initial.shieldPoint!
    function update() {
      cache.clear()
      const [, life, atk, def, pet] = progress.stats
      for (const [k, value] of Object.entries({
        ...buffs,
        hp: life + (buffs.hp ?? 0),
        atk: atk + (buffs.atk ?? 0),
        def: def + (buffs.def ?? 0)
      })) {
        overrides[k] = (initial[k] ?? 0) + value
      }
      panel = {
        ...own.attributes,
        ...kernel.evaluate(overrides),
        ...equipped,
        petAtkP: pet + (overrides.petAtkP ?? 0)
      }
      const next = panel.combinedHp!
      hp = Math.min(next, hp + Math.max(0, next - max))
      max = next
      guns.update(panel)
    }
    update()
    const frames: Frame[] = [],
      waves: WaveResult[] = []
    const stats: Record<string, Stats> = {}
    let clock = 0,
      step = 0,
      period = opt.recordWave === undefined ? 6 : 1,
      x = 0,
      z = 1,
      contacts = 0,
      blocks = 0,
      collisions = 0,
      parts = 0,
      bullets = 0,
      shots = 0,
      phase = 0,
      manual = 0,
      charges = 0
    const gaps: number[] = [],
      unapplied: number[] = []
    let budget = 12_000_000
    const cost = (n = 1) => {
      budget -= n
      ensure(budget >= 0, 'Campaign work limit')
    }
    const rewards: Record<number, number> = {}
    function values(t: Target, scale = 1, shot?: IntlShot, increase?: number) {
      const drone = shot?.slot.startsWith('drone'),
        guard = shot?.slot === 'guard',
        intelligence = shot?.slot === 'intelligence'
      const bonus = shot?.droneTypeUp ?? 0
      const part = t.source,
        element = t.unit.spec.attackElement
      const condition = shot ? accountDamageBonus(account, t.hp / Math.max(1, part.hp)) : 0
      const mods = drones.inputs(t, shot, element, clock)
      let attrs = support.inputs(shot, t, initial, t.unit.spec.branches)
      if (
        increase !== undefined &&
        (attrs?.enemyDmgInc !== undefined || increase !== initial.enemyDmgInc)
      )
        (attrs ??= {}).enemyDmgInc = increase
      if (shot?.dronePlan) attrs = { crit: 0, critDmg: 2, ...attrs }
      if (mods) {
        attrs ??= {}
        for (const [k, n] of Object.entries(mods)) {
          const added = Math.fround((attrs[k] ?? overrides[k] ?? initial[k] ?? 0) + n)
          attrs[k] = k === 'elementRed' ? Math.min(1, added) : added
        }
      }
      const key = [
        condition,
        part.id,
        part.hp,
        part.atk,
        part.def,
        element,
        scale,
        drone,
        guard,
        intelligence,
        bonus,
        attrs && JSON.stringify(attrs)
      ].join('/')
      let v = cache.get(key)
      if (!v) {
        v = kernel.evaluate({
          ...overrides,
          conditionDmgInc: (initial.conditionDmgInc ?? 0) + condition,
          enemyHp: Math.max(1, part.hp),
          enemyAtk: part.atk,
          enemyDef: part.def,
          enemyElementType: element,
          enemyDmAtkAddn: scale * initial.enemyDmAtkAddn!,
          droneSlot: drone ? 1 : initial.droneSlot!,
          guardSlot: guard ? 1 : initial.guardSlot!,
          intellTag: intelligence ? 1 : initial.intellTag!,
          droneTypeUp: (initial.droneTypeUp ?? 0) + bonus,
          ...attrs
        })
        cache.set(key, v)
      }
      return v
    }
    const air: Target[] = []
    // SetPlayerHomingTarget retains up to four live entities between frames.
    const focus: Target[] = []
    let land: Enemy[] = []
    let countedLand = 0,
      landKills = 0,
      surprise = 0
    let activeStrike: (t: Target, s: IntlShot, rate: number, last?: boolean) => void
    const makeRounds = () =>
      projectiles<Target>(
        aim,
        settings.aim,
        air,
        (...args) => activeStrike(...args),
        cost,
        opt.observe && { trace: opt.observe.outgoing, query: opt.observe.query }
      )
    let rounds = makeRounds()
    for (let wi = settings.start - 1; wi < stage.waves.length; wi++) {
      const w = stage.waves[wi]!
      ground.enter(w, opt.landDrops?.[w.id], z, dt)
      if (w.type !== 0) {
        land = []
        rounds = makeRounds()
      }
      const beforeBullets = bullets
      const before = Object.fromEntries(Object.entries(stats).map(([k, s]) => [k, { ...s }]))
      const pending = w.type === 3 ? [] : pickIntlWave(d.campaign, w, group, settings.enhanced)
      const row: WaveResult = {
        id: w.id,
        index: wi + 1,
        type: w.type,
        group: [...new Set(pending.map((u) => u.group))],
        seconds: 0,
        level: progress.level,
        kills: 0,
        parts: 0,
        hits: 0,
        taken: 0,
        output: 0,
        startHp: hp,
        hp,
        max,
        status: 'limit',
        fallback: !!w.gap,
        items: {},
        cards: []
      }
      if (w.gap) gaps.push(w.id)
      const start = clock
      const enemies: Enemy[] = land,
        shells: Bullet[] = []
      activeStrike = strike
      air.length = 0
      const trails: number[][] = []
      const [pool, win] = d.rules.waveDrops[w.id]!
      const resolved = opt.resolved?.[w.id]
      const drops =
        w.type === 3
          ? []
          : resolved === undefined
            ? progress.roll(pool)
            : progress.resolve(pool, resolved)
      const allParts = waveDropParts(pending)
      const weights = allParts.map((a) => d.rules.weights[a.id] ?? 1)
      const shares = new Map<IntlPart, [Drop, number][]>()
      for (const drop of drops) {
        const counts = distribute(drop[3], weights, loot)
        counts.forEach((n, i) => {
          if (!n) return
          const part = allParts[i]!
          if (!shares.has(part)) shares.set(part, [])
          shares.get(part)!.push([drop, n])
        })
      }
      function receive(drop: Drop, n: number) {
        const [, , type, , value, id] = drop
        const count = type === 1 ? n * value : n
        progress.grant(type, count, id)
        row.items[type] = (row.items[type] ?? 0) + count
        if (type === 16) {
          guns.charge(n / 10)
          charges += n
        }
        if (type === 13) hp = Math.min(max, hp + n * Math.floor(value + guns.recoveryBonus))
      }
      function applyCard(selected: number, offer: number[]) {
        const source = d.rules.cards[selected]
        ensure(source, 'Unknown campaign card · ' + selected)
        const override = opt.draft?.overrides.get(selected)
        buffs.cardCount = (buffs.cardCount ?? 0) + 1
        let applied = false,
          weapon = false
        for (const id of [selected, ...source.children]) {
          const c = d.rules.cards[id]
          if (!c) {
            unapplied.push(id)
            continue
          }
          if (c.suction) {
            suction += c.suction
            applied = true
          }
          const learned = guns.learn(id)
          if (c.special && !learned) unapplied.push(id)
          weapon ||= learned
          if (!override) {
            for (const [k, n] of Object.entries(c.bonus)) buffs[k] = (buffs[k] ?? 0) + n
            if (c.power) guns.charge(c.power / 10)
            applied ||= Object.keys(c.bonus).length > 0 || c.power > 0
          }
        }
        if (override) {
          for (const [k, n] of Object.entries(override)) {
            if (k === 'power') guns.charge(n / 10)
            else buffs[k] = (buffs[k] ?? 0) + n
            applied ||= n !== 0
          }
        }
        row.cards.push({
          offer,
          selected,
          applied: applied || weapon,
          ...(opt.draft ? { weapon } : {})
        })
      }
      function chooseSkill(level: number, source: BattleChoice['source']) {
        if (opt.draft) {
          const decision = opt.draft.pick(level, source)
          if (!decision) return
          ;(row.drafts ??= []).push(decision)
          for (const selected of decision.selected) applyCard(selected, decision.offer)
          return
        }
        const { pool } = progress.stage
        const surprise = source === 'surprise'
        const group =
          (surprise ? d.rules.envGroups?.[pool] : undefined) ?? d.rules.pools[pool]?.[level]
        const card = progress.choose(settings.policy, group ?? 0, surprise ? 2 : 3)
        if (card) applyCard(card.selected.id, card.offer)
      }
      function emitterOnly(t: Target) {
        if (t.source.destroyAfter) return true
        return (
          t.unit.spec.name === 'SubmarineBoss' &&
          t.source.id === 211101 &&
          !t.source.bounds &&
          t.source.shots.length > 0 &&
          t.source.shots.every((s) => s.manual)
        )
      }
      function activate(unit: Enemy) {
        unit.since = clock
        const profiles = unit.spec.parts.filter((a) => a.step === unit.step)
        unit.targets = profiles.map((a) => ({
          source: a,
          hw: 0.34,
          hd: 0.34,
          hp: a.hp,
          shield: initial.enemyShieldPoint!,
          unit,
          x: unit.x,
          z: unit.z,
          shots: a.shots
            .filter((s) => settings.manual || !s.manual)
            .map((pattern) => ({ pattern, at: clock + pattern.start, index: 0 }))
        }))
        phase++
      }
      function spawn(spec: IntlSpawn, baseX = 0, baseZ = 7) {
        if (spec.source && !enemies.some((e) => e.alive && e.spec.singleton === spec.source)) return
        const u: Enemy = {
          spec,
          start: clock,
          since: clock,
          step: 0,
          alive: true,
          visible: true,
          targets: [],
          x: baseX,
          z: baseZ,
          crashed: false
        }
        if (ground.has(spec)) countedLand++
        enemies.push(u)
        activate(u)
      }
      const weightRules = d.rules.weights
      function destroy(t: Target) {
        if (t.hp < 0) return
        t.hp = -1
        for (const [d, n] of shares.get(t.source) ?? [])
          items.drop(d, n, t.x, t.z, weightRules[t.source.id] ?? 1, receive)
        parts++
        row.parts++
        hp = Math.min(max, hp + guns.onKill(clock, max))
        const u = t.unit
        const dependent = dependentPart(u.targets)
        if (dependent) {
          destroy(dependent)
          return
        }
        if (u.targets.some((a) => a.hp > 0 && !emitterOnly(a))) return
        u.step++
        if (u.spec.parts.some((a) => a.step === u.step)) {
          activate(u)
          return
        }
        u.alive = false
        if (ground.has(u.spec)) {
          landKills++
          row.landKills = (row.landKills ?? 0) + 1
          for (const reward of ground.roll())
            items.drop(reward, reward[3], t.x, t.z, d.rules.weights[t.source.id] ?? 1, receive)
        }
        if (u.spec.counted) row.kills++
        for (const child of u.spec.children ?? []) spawn(child, u.x, u.z)
      }
      function take(t: Target, multiplier: number, crash = false, increase?: number) {
        if (hp <= 0) return
        if (clock < invulnerableUntil) return
        contacts++
        const v = values(t, multiplier, undefined, increase)
        const dodged = rng() * 100 >= v.enemyHitChance!
        support.incoming(dodged)
        if (dodged) return
        const raw = rng() < v.enemyCritRate! ? v.receivedCriticalDamage! : v.receivedDamage!
        const damage = guns.defend(clock, raw, !crash && Math.abs(t.x - x) < 0.18)
        const absorbed = Math.min(shield, damage)
        shield -= absorbed
        if (damage - absorbed <= 0) {
          blocks++
          return
        }
        const dealt = Math.min(hp, damage - absorbed)
        hp -= dealt
        support.health(hp / max)
        row.hits++
        row.taken += dealt
        if (hp <= 0 && revivals < extra.count + Number(!!settings.revive)) {
          const pct = revivals < extra.count ? extra.hpRatio : 1
          hp = Math.trunc(max * pct)
          revivals++
          row.revivals = (row.revivals ?? 0) + 1
          invulnerableUntil = clock + revivalShield
        }
      }
      const valid = (t: Target) =>
        t.hp > 0 && t.unit.visible && !t.source.selfDestruct && !emitterOnly(t)
      function strike(t: Target, shot: IntlShot, rate: number, last = true) {
        const v = values(t, 1, shot)
        if (rng() * 100 >= v.hitChance!) {
          support.outgoing(shot.slot, false)
          if (last && shot.dronePlan) drones.hit(t, shot, v, rate, clock, false, true)
          return
        }
        const critical =
          rng() <
          (v.forceCritType === 0 && !v.useTransCrit
            ? Math.min(0.8, v.critRate! + shot.critBonus)
            : v.critRate!)
        support.outgoing(shot.slot, critical)
        const hit =
          v.randomRate! > 0 && rng() < v.randomRate! ? { ...v, dmgIncRatio: v.boostedIncRatio! } : v
        const used = rate === 1 ? shot : { ...shot, scale: shot.scale * rate }
        const damage = Math.max(0, weaponDamage(used, hit, critical))
        ensure(Number.isFinite(damage), 'Invalid projectile damage')
        const absorbed = Math.min(t.shield, damage)
        t.shield -= absorbed
        const dealt = Math.min(t.hp, damage - absorbed)
        opt.observe?.damage(t, t.hp, t.shield + absorbed, used, hit, critical, damage, dealt)
        const bucket = stats[shot.slot]!
        bucket.hits++
        bucket.damage += dealt
        if (critical) bucket.critical++
        t.hp -= dealt
        row.output += dealt
        if ((opt.record || opt.observe?.snapshot) && trails.length < 18)
          trails.push([x, z, t.x, t.z, critical ? 1 : 0])
        if (!t.hp) destroy(t)
        else if (last && shot.dronePlan) drones.hit(t, shot, hit, rate, clock, critical)
      }
      function burn(t: Target, damage: number) {
        cost()
        const absorbed = Math.min(t.shield, damage)
        t.shield -= absorbed
        const dealt = Math.min(t.hp, damage - absorbed)
        const bucket = (stats.droneActive ??= { shots: 0, hits: 0, critical: 0, damage: 0 })
        bucket.hits++
        bucket.damage += dealt
        row.output += dealt
        row.burnDamage = (row.burnDamage ?? 0) + dealt
        t.hp -= dealt
        if (!t.hp) destroy(t)
      }
      function pickTarget() {
        const candidates = focus.filter(valid)
        return candidates[Math.floor(skillTarget() * candidates.length)]
      }
      function advanceSupport(phase: 'buffs' | 'shots') {
        support.advance(
          clock + dt,
          guns.supportAtk(account.weights),
          fire,
          (delta) => {
            for (const [k, n] of Object.entries(delta)) buffs[k] = (buffs[k] ?? 0) + n
            update()
          },
          focus.some(valid) ? {} : null,
          pickTarget,
          { dt, phase }
        )
      }
      function fire(shot: IntlShot) {
        cost()
        support.bindShot(shot, panel, guns.critSource)
        shots++
        const bucket = (stats[shot.slot] ??= { shots: 0, hits: 0, critical: 0, damage: 0 })
        bucket.shots++
        if (
          shot.slot === 'intelligence' ||
          (shot.slot === 'guard' && shot.preset.startsWith('battle_buff#'))
        ) {
          const t = pickTarget()
          if (t) strike(t, shot, 1)
        } else rounds.fire(shot, x, z)
      }
      function volley(t: Target) {
        for (const seq of t.shots) {
          const s = seq.pattern
          while (seq.at < clock + dt - 1e-7) {
            cost(s.ways)
            if (s.manual) manual++
            const base =
              (s.aim ? Math.atan2(x - t.x, t.z - z) : 0) +
              (s.angle + (s.shift ?? 0) * seq.index) * rad
            const speed = s.speed + (s.speedShift ?? 0) * seq.index
            const interval = Math.max(0.033, s.interval)
            const volleys = Math.ceil(s.count / s.ways)
            for (let k = 0; k < Math.min(s.ways, s.count - seq.index * s.ways); k++) {
              const a =
                base +
                ((k % 2 === 0 ? -k / 2 : Math.ceil(k / 2)) - (s.ways % 2 === 0 ? 0.5 : 0)) *
                  s.spread *
                  rad
              const dx = Math.sin(a),
                dz = -Math.cos(a)
              bullets++
              if (!speed && !s.acceleration) {
                if (playerContact(t.x - x, t.z - z, dx * 16, dz * 16, settings.radius))
                  take(t, s.multiplier)
              } else {
                ensure(shells.length < 20000, 'Projectile limit')
                shells.push({
                  increase:
                    support.inputs(undefined, t, initial)?.enemyDmgInc ?? initial.enemyDmgInc ?? 0,
                  x: t.x,
                  z: t.z,
                  dx: dx * speed,
                  dz: dz * speed,
                  end: clock + (s.life || 20),
                  owner: t,
                  scale: s.multiplier,
                  accel: s.acceleration ?? 0,
                  turn: s.homing ?? 0
                })
              }
            }
            seq.index++
            if (seq.index < volleys) seq.at += interval
            else {
              seq.index = 0
              seq.at =
                s.cycle > 0 ? seq.at + Math.max(dt, s.cycle - (volleys - 1) * interval) : Infinity
            }
          }
        }
      }
      let cursor = 0,
        clearDelay: number | undefined
      if (w.type === 3) {
        surprise++
        chooseSkill(progress.level, 'surprise')
        update()
        row.status = 'clear'
      }
      while (w.type !== 3 && clock - start < settings.limit && hp > 0) {
        cost(1 + enemies.length + shells.length + items.size)
        items.advance(x, z, suction, dt, receive)
        while (cursor < pending.length && pending[cursor]!.at <= clock - start + 1e-6)
          spawn(pending[cursor++]!)
        for (const spec of ground.tick(dt)) spawn(spec)
        air.length = 0
        for (const u of enemies) {
          if (!u.alive) continue
          const age = clock - u.start
          const spec = u.spec
          const isGround = ground.has(spec)
          if (isGround && age >= spec.travel) {
            u.alive = false
            continue
          }
          const travel = spec.travel
          const time = travel && spec.reentry ? age % (travel + spec.reentry) : age
          if (travel && spec.reentry && time >= travel) {
            u.visible = false
            u.crashed = false
            continue
          }
          u.visible = true
          const origin = positionAt(spec, age)
          if (origin) {
            u.x = origin.x
            u.z = !isGround && spec.parts.length > 1 ? clamp(origin.z, 2, 8.5) : origin.z
          }
          for (const [j, t] of u.targets.entries()) {
            if (t.hp <= 0) continue
            if (t.source.selfDestruct && clock - u.since >= t.source.selfDestruct) {
              destroy(t)
              continue
            }
            const bounds = partPositionAt(spec, t.source, age)
            if (bounds) {
              t.x = bounds.x
              t.z = bounds.z
              t.hw = bounds.halfWidth
              t.hd = bounds.halfDepth
            } else {
              t.x = u.x + (j - (u.targets.length - 1) / 2) * Math.min(0.7, 4 / u.targets.length)
              t.z = u.z
              if (spec.parts.length > 1) {
                t.hw = 0.65
                t.hd = 0.6
              }
            }
            if (!isGround && spec.parts.length > 1) {
              t.x = clamp(t.x, -2.6, 2.6)
              t.z = clamp(t.z, 2, 8.6)
            }
            if (valid(t) && Math.abs(t.x) < 4 && t.z >= 0 && t.z < 10) air.push(t)
            if (
              t.source.crash &&
              !u.crashed &&
              playerContact(t.x - x, t.z - z, 0, 0, Math.min(t.hw, t.hd))
            ) {
              take(t, 1, true)
              collisions++
              u.crashed = true
            }
          }
        }
        if (account.buffs.length) {
          for (let j = focus.length - 1; j >= 0; j--)
            if (!air.includes(focus[j]!)) focus.splice(j, 1)
          for (const target of air) {
            if (focus.length >= 4) break
            if (!focus.includes(target)) focus.push(target)
          }
        }
        air.sort((a, b) => a.z + Math.abs(a.x - x) - (b.z + Math.abs(b.x - x)))
        const oldX = x,
          oldZ = z
        if (path.length) {
          const next = position(path, clock + dt)
          x = next.x
          z = next.z
        } else if (settings.pilot !== 'fixed') {
          const desired =
            settings.pilot === 'track' ? (air[0]?.x ?? 0) : Math.sin(clock * 2.13) * 1.85
          x += clamp(desired - x, -settings.speed * dt, settings.speed * dt)
        }
        const slow = guns.slowFactor(clock)
        for (let i = shells.length - 1; i >= 0; i--) {
          const b = shells[i]!
          if (b.turn || b.accel) {
            let heading = Math.atan2(b.dx, -b.dz)
            const diff = Math.atan2(x - b.x, b.z - z) - heading,
              step = Math.abs(b.turn * rad * dt)
            if (b.turn) heading += clamp(Math.atan2(Math.sin(diff), Math.cos(diff)), -step, step)
            const speed = Math.max(0, Math.hypot(b.dx, b.dz) + b.accel * dt)
            b.dx = speed * Math.sin(heading)
            b.dz = -speed * Math.cos(heading)
          }
          const dx = b.dx * slow * dt,
            dz = b.dz * slow * dt
          const hit = playerContact(
            b.x - oldX,
            b.z - oldZ,
            dx - (x - oldX),
            dz - (z - oldZ),
            settings.radius
          )
          b.x += dx
          b.z += dz
          if (hit) take(b.owner, b.scale, false, b.increase)
          if (hit || b.end <= clock || Math.abs(b.x) > 10 || b.z < -3 || b.z > 16) {
            shells[i] = shells[shells.length - 1]!
            shells.pop()
          }
        }
        if (hp > 0) {
          hp = guns.tickHp(clock, hp, max)
          advanceSupport('buffs')
          drones.tick(clock, burn, (t) => t.hp > 0 && t.unit.alive && enemies.includes(t.unit))
          rounds.move(clock, dt)
          for (const u of enemies)
            if (u.alive && u.visible) for (const t of u.targets) if (t.hp > 0) volley(t)
        }
        if (hp > 0) {
          guns.advance(clock + dt, fire, { x, z, target: air.find(valid), dt })
          advanceSupport('shots')
        }
        const sampled =
          opt.record &&
          (opt.recordWave === undefined || opt.recordWave === w.id) &&
          (step % period === 0 || hp <= 0)
        if (sampled || opt.observe?.snapshot) {
          if (sampled && opt.recordWave === undefined && frames.length >= 3600) {
            const keep = frames.filter((_, i) => i % 2 === 0)
            frames.length = 0
            frames.push(...keep)
            period *= 2
          }
          const view: Frame = {
            time: round(clock),
            step,
            shots,
            hits: row.hits,
            damage: row.output,
            wave: w.id,
            hp,
            max,
            x,
            z,
            power: guns.energy,
            transformed: guns.isTransformed(clock),
            ultimate: guns.isUltimate(clock),
            targets: air
              .filter(valid)
              .slice(0, 48)
              .map((t) => [
                t.x,
                t.z,
                t.source.id,
                t.hp,
                t.source.hp,
                t.unit.step,
                t.hw,
                t.hd,
                ground.has(t.unit.spec) ? 1 : 0
              ]),
            outgoing: rounds.points(clock + dt),
            items: items.points(),
            bullets: shells.slice(0, 150).map((b) => [b.x, b.z]),
            trails: trails.splice(0)
          }
          opt.observe?.snapshot?.(view)
          if (sampled) frames.push(view)
        }
        if (opt.observe) {
          const remain =
            pending.length - cursor + enemies.filter((u) => u.alive && u.spec.counted).length
          opt.observe.frame(step, w.id, remain, row.kills, hp, shots, parts, row.output, x, z)
        }
        step++
        clock = step * dt
        if (hp <= 0) break
        if (cursor === pending.length && !enemies.some((u) => u.alive && u.spec.counted)) {
          // StageController.IsWaveFinished assigns a float on the first
          // cleared frame, then subtracts Time.deltaTime one frame at a time.
          clearDelay =
            clearDelay === undefined
              ? Math.fround(w.delay)
              : Math.fround(clearDelay - Math.fround(dt))
          if (clearDelay <= 0) {
            row.status = 'clear'
            break
          }
        } else clearDelay = undefined
      }
      land = enemies.filter((u) => u.alive && ground.has(u.spec))
      if (hp <= 0) row.status = 'dead'
      if (row.status === 'clear') {
        const nextWave = stage.waves[wi + 1]
        if (!nextWave || nextWave.type !== 0) items.clean(x, z, dt, receive)
        for (const reward of progress.roll(win)) receive(reward, reward[3])
        for (const [type, n] of progress.stage.first[w.id] ?? [])
          if (!initial.stagePassed && settings.start === 1) rewards[type] = (rewards[type] ?? 0) + n
        if (progress.level > row.level && wi < stage.waves.length - 1) {
          for (let l = row.level; l < progress.level; l++) chooseSkill(l + 1, 'upgrade')
          update()
        }
      }
      Object.assign(row, { seconds: round(clock - start), hp, max, level: progress.level })
      row.bullets = bullets - beforeBullets
      row.stats = {}
      for (const [slot, s] of Object.entries(stats)) {
        const prev = before[slot]
        const shots = s.shots - (prev?.shots ?? 0)
        const hits = s.hits - (prev?.hits ?? 0)
        if (shots || hits)
          row.stats[slot] = {
            shots,
            hits,
            critical: s.critical - (prev?.critical ?? 0),
            damage: s.damage - (prev?.damage ?? 0)
          }
      }
      waves.push(row)
      opt.observe?.end(row)
      if (row.status !== 'clear' || opt.singleWave) break
    }
    const last = waves.at(-1)!
    const status: WaveResult['status'] | 'segment' =
      last.status === 'clear' && (settings.start > 1 || opt.singleWave) ? 'segment' : last.status
    const settlement =
      status === 'clear' || (status === 'dead' && !opt.singleWave && settings.start === 1)
        ? settle(
            progress.inventory,
            progress.gear,
            stage.id,
            status === 'clear' ? (progress.stage.victory ?? []) : [],
            opt.settlement
          )
        : undefined
    return {
      settlement,
      seed,
      recordWave: opt.recordWave,
      settings,
      loadout: loadout.id,
      status,
      hp,
      max,
      shield,
      seconds: round(clock),
      waves,
      frames,
      stats,
      contacts,
      blocks,
      collisions,
      parts,
      bullets,
      shots,
      phase,
      manual,
      charges,
      casts: guns.casts,
      gaps,
      unapplied: [...new Set(unapplied)],
      pickups: items.summary(),
      suction,
      revivals,
      landSpawns: countedLand,
      landKills,
      surprise,
      scene: ground.state(),
      burnDamage: waves.reduce((sum, w) => sum + (w.burnDamage ?? 0), 0),
      pendingAccount: account.pending,
      activeAccount: account.active,
      remainingXp: progress.xp,
      inventory: progress.inventory,
      gear: progress.gear,
      first: rewards,
      entry: settings.start === 1 ? progress.stage.entry : 0
    }
  }
}
// BattleModel.SettleBattle keeps collected materials, player XP and gear on
// defeat. Never count run-only XP, health or power as persistent inventory.
export function settle(
  inventory: Record<number, number>,
  gear: Record<number, number>,
  stage: number,
  victory: [number, number][],
  input: Options['settlement'] = {}
) {
  const items: Record<number, number> = {}
  const fixed: Record<number, number> = {}
  const equipped = { ...gear }
  const stars = inventory[1] ?? 0
  let bonus = 0
  for (const rate of [input.starBonus ?? 0, input.eventStarBonus ?? 0]) {
    ensure(Number.isFinite(rate) && rate >= 0 && rate <= 100, 'Invalid star bonus')
    bonus += Math.floor(Math.fround(Math.fround(stars) * Math.fround(rate)))
  }
  ensure(
    input.firstGuideEligible === undefined || typeof input.firstGuideEligible === 'boolean',
    'Invalid guide state'
  )
  const guide = stage === 10001 && input.firstGuideEligible === true
  if (guide) equipped[120] = (equipped[120] ?? 0) + 1
  for (const [key, n] of Object.entries(inventory)) {
    const id = Number(key)
    if (![0, 4, 5, 6, 7, 13, 16, 26, 35, 36].includes(id)) items[id] = n
  }
  if (bonus) items[1] = stars + bonus
  for (const [id, n] of victory) fixed[id] = (fixed[id] ?? 0) + n
  return {
    items,
    playerXp: inventory[6] ?? 0,
    gear: equipped,
    guide,
    bonus,
    fixed,
    serverVerified: false
  }
}
export type BattleReport = ReturnType<ReturnType<typeof prepareCampaign>>
