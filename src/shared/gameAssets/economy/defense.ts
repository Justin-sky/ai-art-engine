import type { Entity, Milestone } from './model'
import type { Actor, EconomyRuntime } from './runtime'

/** This is a transparent, parameterized policy model, not the game's battle server. */
export function formationPower(team: Entity[], columns: number): number {
  const board = team.filter((n) => n.state === 'board')
  let power = 0
  for (const unit of board) {
    power += unit.level * (unit.attributes.power ?? 1)
    if (unit.template !== 'fox') continue
    for (const other of board) {
      if (unit === other) continue
      if (
        unit.cells.some((a) =>
          other.cells.some(
            (b) =>
              Math.abs((a % columns) - (b % columns)) +
                Math.abs(Math.floor(a / columns) - Math.floor(b / columns)) ===
              1
          )
        )
      )
        power += unit.level
    }
  }
  return power
}

const types = ['fox', 'peach', 'hawk', 'pig', 'panda', 'monkey', 'fish', 'mouse']
function recruit(env: EconomyRuntime, actor: Actor, id: string) {
  const { params: p } = actor
  const { ledger } = env
  const module = id + '_shop'
  if (!env.active.has(module)) return
  const { entities } = actor
  const own = (r: string) => ledger.balance(actor.id, r)
  const spend = (resource: string, cost = 1) =>
    ledger.commit(env.ctx(actor, module, 'use.' + resource), [
      { owner: actor.id, resource, delta: -cost }
    ]) === 'accepted'
  if (!actor.rights.has('bench') && own('benchKey') && spend('benchKey')) actor.rights.add('bench')
  for (let refresh = 0; refresh < p.refreshes; refresh++) {
    if (
      own('fruit') < p.refreshCost + (entities.length ? p.reserve : 0) ||
      !spend('fruit', p.refreshCost)
    )
      break
    env.inc('refreshes')
    const offers = Array.from(
      { length: p.candidates },
      () => types[Math.floor(env.random(actor.id, 'shop') * types.length)]!
    )
    const match = offers.find((t) => entities.some((e) => e.template === t && e.level === 1))
    const type =
      match ??
      offers.find((t) => t === 'peach' && !entities.some((e) => e.template === t)) ??
      offers[0]!
    const size = type === 'hawk' ? 2 : 1
    let incoming: Entity = {
      id: `${actor.id}/${actor.time.run}/${env.tick}/${refresh}`,
      owner: actor.id,
      template: type,
      level: 1,
      attributes: { power: size === 2 ? 2 : 1 },
      cells: [],
      state: 'offer'
    }
    // The offer is an option; only chosen units ever enter the player's inventory.
    let previous: Entity | undefined
    while (
      incoming.level < 6 &&
      (previous = entities.find(
        (e) => e !== incoming && e.template === type && e.level === incoming.level
      ))
    ) {
      const oldIndex = entities.indexOf(incoming)
      if (oldIndex !== -1) entities.splice(oldIndex, 1)
      previous.level++
      incoming = previous
      env.inc('merges')
    }
    if (incoming.state === 'offer') {
      if (actor.rights.has('bench') && !entities.some((e) => e.state === 'reserve'))
        incoming.state = 'reserve'
      const occupied = new Set(entities.flatMap((u) => u.cells))
      for (let cell = 0; cell <= p.boardSize - size; cell++) {
        if (occupied.has(cell) || (size === 2 && (cell % 4 === 3 || occupied.has(cell + 1))))
          continue
        incoming.state = 'board'
        incoming.cells = size === 2 ? [cell, cell + 1] : [cell]
        break
      }
      if (incoming.state !== 'offer') entities.push(incoming)
    }
    env.inc('unselected', p.candidates - (incoming.state === 'offer' ? 0 : 1))
  }
  const target = entities.find((u) => u.level <= 4 && u.state === 'board')
  if (target && own('pill') && spend('pill')) target.level++
}

function grant(
  env: EconomyRuntime,
  actor: Actor,
  module: string,
  tiers: Milestone[],
  track: string,
  score: number
) {
  if (!env.active.has(module)) return
  for (const tier of tiers) {
    if ((tier.track ?? 'achievement') !== track) continue
    if (track === 'rank' ? score > tier.threshold : score < tier.threshold) continue
    const receipt = `claim/${actor.time.period}/${track}/${tier.id}`
    if (actor.rights.has(receipt)) continue
    const status = env.ledger.commit(
      env.ctx(actor, module, 'grant.' + tier.id, receipt),
      Object.entries(tier.grants).map(([resource, amount]) => ({
        owner: actor.id,
        resource,
        delta: amount
      }))
    )
    if (status === 'accepted') {
      actor.rights.add(receipt)
      env.inc('claims')
      env.emit(actor, 'claimed')
    }
    if (track === 'rank') break
  }
}

function startAttempt(env: EconomyRuntime, a: Actor, id: string) {
  const { ledger } = env
  const { params: p, policy: scenario } = a
  const owner = a.id
  if (!env.active.has(id + '_entry') || !env.active.has(id + '_battle')) return false
  if (a.time.run >= p.maxTries || a.progress.bestWave >= p.target) return false
  if (scenario.replay && a.time.run >= scenario.replay.length) return false
  const resource = ledger.balance(owner, 'free') > 0 ? 'free' : 'tiger'
  if (!ledger.balance(owner, resource)) return false
  const previous = { ...a.time }
  const ctx = env.ctx(a, id + '_entry', 'start.' + resource)
  ctx.time.run++
  ctx.time.wave = ctx.time.battle = 0
  if (ledger.commit(ctx, [{ resource, owner, delta: -1 }]) !== 'accepted') return false
  a.time.run++
  a.time.wave = a.time.battle = 0
  env.reset(a, id + '_entry', 'battle', previous, false)
  env.reset(a, id + '_entry', 'run', previous)
  a.entities = []
  a.progress.running = 1
  a.progress.wins = 0
  a.progress.exp = 0
  a.progress.level = 1
  env.inc('attempts')
  return true
}

function fight(env: EconomyRuntime, a: Actor, id: string, tiers: Milestone[]) {
  const { ledger } = env
  const { params: p } = a
  const owner = a.id
  const module = id + '_battle'
  const previous = { ...a.time }
  const wave = a.progress.wins + 1
  a.time.battle++
  a.time.wave = wave
  const ctx = (action: string) => env.ctx(a, module, action)
  const own = (r: string) => ledger.balance(owner, r)
  env.reset(a, module, 'battle', previous)
  const action = (name: string, resource: string, delta: number) =>
    ledger.commit(ctx(name), [{ resource, owner, delta }]) === 'accepted'
  const board = a.entities.filter((n) => n.state === 'board')
  const openingEnergy = own('energy')
  const openingFruit = own('fruit')
  const power = formationPower(board, 4) + a.progress.level
  const boss = wave % 5 === 0
  const cap = ledger.definition('energy').capacity ?? 100
  if (boss && own('energy') < Math.min(50, cap) && own('stone') > 0)
    ledger.commit(ctx('use.stone'), [
      { resource: 'stone', owner, delta: -1 },
      { resource: 'energy', owner, delta: cap - own('energy') }
    ])
  const buff = boss && own('energy') >= 50 && action('burst', 'energy', -50)
  const chance = Math.max(
    0,
    Math.min(
      1,
      (p.risk + wave * p.difficulty + (boss ? p.bossRisk : 0) - power * 0.35 - (buff ? 8 : 0)) / 100
    )
  )
  const replay = a.policy.replay?.[a.time.run - 1]
  const won =
    replay != null
      ? wave <= replay
      : board.length > 0 &&
        (env.joint?.check(a, module, {
          formation: power,
          boss: Number(boss),
          boost: Number(buff),
          openingEnergy,
          openingFruit,
          units: board.length
        }) ??
          env.random(owner, 'combat') >= chance)
  env.inc('battles')
  if (wave % p.peachEvery === 0) {
    const production = board
      .filter((e) => e.template === 'peach')
      .reduce((total, unit) => total + unit.level, 0)
    if (production > 0) action('produce.peach', 'fruit', production)
  }
  if (!won) {
    env.inc('failures')
    ledger.trace(ctx('defeat'), 'accepted')
    env.emit(a, 'defeat')
    if (
      replay == null &&
      wave >= p.useRewindAt &&
      own('rewind') > 0 &&
      ledger.commit(ctx('use.rewind'), [
        { owner, resource: 'rewind', delta: -1 },
        { owner, resource: 'energy', delta: openingEnergy - own('energy'), kind: 'reconcile' },
        { owner, resource: 'fruit', delta: openingFruit - own('fruit'), kind: 'reconcile' },
        { owner, resource: 'fruit', delta: 60 }
      ]) === 'accepted'
    ) {
      env.inc('rewinds')
      return
    }
    a.progress.running = 0
    return
  }
  ledger.commit(ctx('victory'), [
    { resource: 'fruit', owner, delta: p.victoryFruit },
    { resource: 'energy', owner, delta: 10 }
  ])
  a.progress.wins = wave
  a.progress.exp += 10
  if (a.progress.exp >= 50) {
    a.progress.level++
    a.progress.exp = 0
  }
  a.progress.passPoints++
  if (wave > a.progress.bestWave) {
    a.progress.bestWave = wave
    a.progress.reached = env.tick
  }
  env.emit(a, 'victory')
  grant(env, a, id + '_rewards', tiers, 'achievement', a.progress.bestWave)
  grant(env, a, id + '_rewards', tiers, 'pass', a.progress.passPoints)
  if (a.rights.has('premium'))
    grant(env, a, id + '_rewards', tiers, 'premium', a.progress.passPoints)
  if (wave >= p.target) {
    a.progress.running = 0
    env.inc('clears')
  }
}

export function installDefense(env: EconomyRuntime, id: string) {
  const { actors, plan, ledger } = env
  const tiers = plan.milestones.slice().sort((a, b) => a.threshold - b.threshold)
  const initialQueue = (actor: Actor) => {
    const { policy: scenario, params: p } = actor
    Object.assign(actor.progress, { bestWave: 0, reached: 0, passPoints: 0, running: 0 })
    const owner = actor.id
    const pack = id + '_offers'
    // A replay provides outcomes and sufficient attempt tickets. Never bill the policy.
    if (scenario.replay) {
      const missing = Math.max(
        0,
        scenario.replay.length - ledger.balance(owner, 'free') - ledger.balance(owner, 'tiger')
      )
      if (missing && env.active.has(id + '_entry'))
        ledger.commit(env.ctx(actor, id + '_entry', 'replay.tickets'), [
          { resource: 'tiger', owner, delta: missing }
        ])
    } else if (env.active.has(pack) && (scenario.budget ?? 0) >= p.packCost) {
      const issued = ['tiger', 'benchKey', 'pill', 'rewind', 'stone'].map((resource) => ({
        owner,
        resource,
        delta: 1
      }))
      if (
        ledger.commit(env.ctx(actor, pack, 'pack', 'pack/' + actor.time.period), issued) ===
        'accepted'
      ) {
        env.inc('spend', p.packCost)
        actor.rights.add('premium')
      }
    }
    const period = actor.time.period
    const step = () => {
      if (period !== actor.time.period) return
      if (actor.progress.running || startAttempt(env, actor, id)) {
        if (!scenario.replay) recruit(env, actor, id)
        fight(env, actor, id, tiers)
      }
      if (actor.progress.bestWave >= p.target) return
      const next = env.tick + 1
      if (
        next < plan.settings.ticks &&
        next < period * plan.settings.ticksPerDay * plan.settings.daysPerPeriod
      )
        env.schedule(next, id, step)
    }
    env.schedule(env.tick, id, step)
  }
  env.eachPeriod(initialQueue, () => {
    const sorted = actors
      .filter((a) => a.time.run > 0)
      .sort(
        (a, b) =>
          b.progress.bestWave - a.progress.bestWave ||
          a.progress.reached - b.progress.reached ||
          a.id - b.id
      )
    env.inc('participants', sorted.length)
    for (const [index, actor] of sorted.entries()) {
      env.inc('bestWaveSum', actor.progress.bestWave)
      const periodLength = plan.settings.ticksPerDay * plan.settings.daysPerPeriod
      if (!env.active.has(id + '_rank') || (env.tick + 1) % periodLength !== 0) continue
      env.standings.push({
        owner: actor.id,
        score: actor.progress.bestWave,
        rank: index + 1,
        period: actor.time.period
      })
      grant(env, actor, id + '_rank', tiers, 'rank', index + 1)
    }
    env.metrics.clearRate = (env.metrics.clears ?? 0) / Math.max(1, env.metrics.participants)
    env.metrics.meanBestWave =
      (env.metrics.bestWaveSum ?? 0) / Math.max(1, env.metrics.participants)
  })
}
