import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { activationPaths } from '@shared/gameAssets/build/activation'
import { analyzeBuild, measureImpact, traceDuel } from '@shared/gameAssets/build/analyze'
import { classifyLoadouts } from '@shared/gameAssets/build/archetypes'
import { BuildKernel, parseBuild, selectLoadout } from '@shared/gameAssets/build/kernel'
import { networkRules } from '@shared/gameAssets/build/synergyNetwork'
import { createMxRng } from '@shared/gameAssets/machinationsV2'
import { NumericalKernel, parseNumerical, type Values } from '@shared/gameAssets/simulation/numeric'
import {
  compareImpact,
  impactKey,
  snapshotImpact
} from '@renderer/components/dive/machinations/build/impact'
import { replayState } from '@renderer/components/dive/machinations/simulation/inspection'

function fixture() {
  const read = (kind: string) =>
    readFileSync(new URL('../examples/game-build/xddq.' + kind + '.json', import.meta.url), 'utf8')
  return { doc: parseBuild(read('build')), numerical: parseNumerical(read('numerical')) }
}

const sides = ['A', 'B'] as const
type Side = (typeof sides)[number]
const checks = ['Crit', 'Combo', 'Evade', 'Counter', 'Stun'] as const

function both(step: (side: Side, other: Side) => Values) {
  const values: Values = {}
  for (const side of sides)
    for (const [key, value] of Object.entries(step(side, side === 'A' ? 'B' : 'A')))
      values[key + side] = value
  return values
}

// Independent arithmetic for this synthetic QA model. Only the seeded random stream is shared.
function reference(input: Values, seed: number) {
  const random = createMxRng(seed)
  const formulas = both((me, foe) => {
    const rates: Values = { base: Math.max(1, input['atk' + me]! - input['def' + foe]!) }
    for (const check of checks) {
      const net = input[check.toLowerCase() + me]! - input['anti' + check + foe]!
      rates['p' + check] = Math.min(100, Math.max(0, net))
    }
    return rates
  })
  const state = both((me) => ({ hp: input['life' + me]!, lock: 0, used: 0 }))
  const frames: { iteration: number; index: number; offset: number; values: Values }[] = []
  let offset = 0
  for (let iteration = 1; iteration <= 15; iteration++) {
    function step(index: number, fn: (side: Side, other: Side) => Values) {
      const before = offset
      const values = both(fn)
      frames.push({ iteration, index, offset: before, values })
      Object.assign(state, values)
    }
    step(0, (me) => {
      const rolls: Values = { act: 1 - state['lock' + me]! }
      for (const check of checks) {
        const draw = Math.floor(random() * 100) + 1
        rolls[check.toLowerCase() + 'Roll'] = Number(draw <= formulas['p' + check + me]!)
        offset++
      }
      return rolls
    })
    step(1, (me, foe) => ({
      landed: state['act' + me]! * (1 - state['evadeRoll' + foe]!),
      petHit: iteration % 3 ? 0 : Math.round((formulas['base' + me]! * input['pet' + me]!) / 100)
    }))
    step(2, (me, foe) => ({
      hit: Math.round(
        formulas['base' + me]! *
          state['landed' + me]! *
          (state['critRoll' + me] ? 1.6 : 1) *
          (state['comboRoll' + me] ? 1.7 : 1)
      ),
      reply: Math.round(
        formulas['base' + me]! *
          0.7 *
          state['act' + me]! *
          state['landed' + foe]! *
          state['counterRoll' + me]!
      ),
      lock: state['landed' + foe]! * state['stunRoll' + foe]!
    }))
    step(3, (me, foe) => ({
      hp: Math.max(
        0,
        state['hp' + me]! - state['hit' + foe]! - state['reply' + foe]! - state['petHit' + foe]!
      )
    }))
    step(4, (me) => {
      const hp = state['hp' + me]!
      const life = input['life' + me]!
      return {
        restore:
          hp > 0 && hp < life * 0.3 && !state['used' + me]
            ? Math.round((life * input['heal' + me]!) / 100)
            : 0
      }
    })
    step(5, (me) => ({
      hp: Math.min(input['life' + me]!, state['hp' + me]! + state['restore' + me]!),
      used: Number(!!state['used' + me] || state['restore' + me]! > 0)
    }))
    if (!state.hpA || !state.hpB) break
  }
  return {
    formulas,
    state,
    frames,
    draw: state.hpA === state.hpB,
    success: state.hpA! > state.hpB!
  }
}

function referenceMatch(input: Values, seed: number, runs: number) {
  const swapped = Object.fromEntries(
    Object.entries(input).map(([k, v]) => [k.slice(0, -1) + (k.endsWith('A') ? 'B' : 'A'), v])
  )
  let wins = 0,
    draws = 0,
    rounds = 0
  for (let i = 0; i < runs; i++) {
    const key = (seed + 7919 * i) >>> 0
    for (const [seat, values] of [input, swapped].entries()) {
      const trial = reference(values, key)
      rounds += trial.frames.length / 6
      if (trial.draw) draws++
      else if (trial.success === (seat === 0)) wins++
    }
  }
  const games = runs * 2
  return { games, wins, draws, losses: games - wins - draws, meanSteps: rounds / games }
}

describe('XDDQ-inspired synthetic balance fixture', () => {
  it('agrees with independent arithmetic for every simultaneous action and replay frame', () => {
    const { doc, numerical } = fixture()
    const groups = classifyLoadouts(doc)
    expect(new Set(groups.map((r) => r.assignment?.id))).toEqual(
      new Set(['burst', 'evade', 'counter', 'stun'])
    )
    const ids = ['burst', 'evade', 'counter', 'stun'].map(
      (id) => groups.find((g) => g.assignment?.id === id)!.loadout.id
    )
    for (const [i, row] of ids.entries()) {
      const trace = traceDuel(doc, numerical, row, ids[(i + 1) % ids.length]!)
      const expected = reference(trace.inputs, trace.seed)
      expect(trace.inputs).toMatchObject(expected.formulas)
      expect(trace.result.truncated).toBe(false)
      expect(
        trace.result.trace.map(({ iteration, index, offset, values }) => ({
          iteration,
          index,
          offset,
          values
        }))
      ).toEqual(expected.frames)
      expect(trace.result.values).toEqual(expected.state)
      expect(trace.result.success).toBe(expected.success)
      expect(trace.draw).toBe(expected.draw)
      for (let j = 5; j < expected.frames.length; j += 6) {
        const round = replayState(trace.result, j)
        expect(round.before).toMatchObject(expected.frames[j - 2]!.values)
        expect(round.after).toMatchObject(expected.frames[j]!.values)
      }
    }
  })

  it('heals once strictly below 30%, never at zero or after simultaneous lethal damage', () => {
    const { numerical } = fixture()
    const engine = new NumericalKernel(numerical)
    const stats = { lifeA: 100, healA: 18, defA: 0, atkB: 10, lifeB: 1000, atkA: 10, defB: 0 }
    const play = (values: Values) => engine.run('duel', engine.evaluate(values), () => 0.9999, 90)
    const run = play(stats)
    expect(replayState(run, 6 * 7 - 1).after).toMatchObject({ hpA: 30, restoreA: 0, usedA: 0 })
    expect(replayState(run, 6 * 8 - 1).after).toMatchObject({ hpA: 38, restoreA: 18, usedA: 1 })
    expect(replayState(run, 6 * 9 - 1).after).toMatchObject({ hpA: 28, restoreA: 0, usedA: 1 })
    const lethal = play({ ...stats, lifeA: 10, lifeB: 10, healA: 100, healB: 100 })
    expect(lethal.iterations).toBe(1)
    expect(lethal.values).toMatchObject({
      hpA: 0,
      hpB: 0,
      usedA: 0,
      usedB: 0,
      restoreA: 0,
      restoreB: 0
    })
  })

  it('blocks attacks and counters during stun while preserving independent pet turns and the round cap', () => {
    const { numerical } = fixture()
    const engine = new NumericalKernel(numerical)
    const stats = engine.evaluate({
      stunB: 100,
      antiStunA: 0,
      counterA: 100,
      antiCounterB: 0,
      petA: 100,
      defA: 999,
      atkB: 1,
      atkA: 10,
      defB: 0
    })
    expect(stats.baseB).toBe(1)
    const run = engine.run('duel', stats, () => 0.9999, 90)
    expect(run).toMatchObject({ iterations: 15, stopped: true, truncated: false })
    expect(replayState(run, 5).after).toMatchObject({
      actA: 1,
      lockA: 1,
      hitA: 10,
      replyA: 7,
      petHitA: 0
    })
    expect(replayState(run, 11).after).toMatchObject({ actA: 0, hitA: 0, replyA: 0, petHitA: 0 })
    expect(replayState(run, 17).after).toMatchObject({ actA: 0, hitA: 0, replyA: 0, petHitA: 10 })
  })

  it('applies each resistance to the opposite seat and clamps probabilities at their limits', () => {
    const { numerical } = fixture()
    const engine = new NumericalKernel(numerical)
    for (const key of checks) {
      const field = key.toLowerCase()
      for (const [stat, resist, expected] of [
        [49, 50, 0],
        [50, 50, 0],
        [51, 50, 1],
        [100, 0, 100]
      ] as const) {
        const values = engine.evaluate({
          [field + 'A']: stat,
          ['anti' + key + 'B']: resist,
          [field + 'B']: 75,
          ['anti' + key + 'A']: 10
        })
        expect(values['p' + key + 'A']).toBe(expected)
        expect(values['p' + key + 'B']).toBe(65)
      }
    }
  })

  it('carries mount resistance and the highest four-piece bloodline into the linked matchup', () => {
    const { doc, numerical } = fixture()
    const plan = selectLoadout(doc)
    expect(plan.id).toBe('burst1')
    expect(plan.picks.mount).toEqual(['resistCounter'])
    const before = new BuildKernel(doc).resolve()
    const first = measureImpact(doc, numerical, 'evade1')
    expect(first.trace.inputs).toMatchObject({
      healA: 0,
      healB: 18,
      antiEvadeA: 5,
      antiCounterA: 37,
      pEvadeB: 46,
      pCounterB: 0,
      pCritA: 1,
      pComboA: 36
    })
    const pin = snapshotImpact(impactKey(doc, numerical, 'evade1'), before, first)
    expect(pin.tiers.azureLine).toEqual([2])
    const solo = structuredClone(doc)
    selectLoadout(solo).picks.blood![3] = 'azure'
    const blood = measureImpact(solo, numerical, 'evade1')
    expect(blood.trace.inputs).toMatchObject({ pEvadeB: 46, pCounterB: 0, pCritA: 10, pComboA: 43 })
    plan.picks.mount = ['resistEvade']
    const mount = measureImpact(doc, numerical, 'evade1')
    expect(mount.trace.inputs).toMatchObject({
      antiEvadeA: 37,
      antiCounterA: 5,
      pEvadeB: 14,
      pCounterB: 2,
      pCritA: 1,
      pComboA: 36
    })
    expect(mount.trace.inputs.pEvadeA).toBe(first.trace.inputs.pEvadeA)
    const path = activationPaths({ doc, id: 'azureLine', threshold: 4 }).paths[0]!
    expect(path.steps).toEqual([{ slot: 'blood', remove: 'tiger', add: 'azure' }])
    expect(path.tiers).toContainEqual({ id: 'azureLine', before: [2], after: [4] })
    expect(plan.picks.blood).toEqual(['azure', 'azure', 'azure', 'tiger'])
    plan.picks = path.plan.picks
    const kernel = new BuildKernel(doc)
    const after = kernel.resolve()
    expect(after.issues).toEqual([])
    expect(after.attributes).toEqual(path.attributes)
    const rule = networkRules(kernel, after).find((r) => r.rule.id === 'azureLine')!
    expect(rule.match).toMatchObject({ count: 4, tiers: [4] })
    expect(rule.targets.get('crit')).toMatchObject({
      state: 'applied',
      changes: [{ tier: 4, amount: 15 }]
    })
    expect(rule.targets.get('combo')).toMatchObject({
      state: 'applied',
      changes: [{ tier: 4, amount: 12 }]
    })
    const next = measureImpact(doc, numerical, 'evade1')
    expect(next.trace.inputs).toMatchObject({ pEvadeB: 14, pCritA: 10, pComboA: 43 })
    const samples = [first, blood, mount, next]
    for (const sample of samples) {
      expect(sample.cell).toMatchObject(
        referenceMatch(sample.trace.inputs, doc.settings.seed, doc.settings.runs)
      )
    }
    expect(samples.map(({ cell }) => [cell.wins, cell.draws, cell.losses])).toEqual([
      [2, 5, 249],
      [4, 15, 237],
      [63, 87, 106],
      [125, 63, 68]
    ])
    expect(next.trace.inputs.critA).toBe(after.attributes.crit)
    expect(next.trace.inputs.comboA).toBe(after.attributes.combo)
    const changes = compareImpact(pin, next, numerical, numerical.processes[0]!)
    expect(changes.map((c) => c.id)).toEqual(
      expect.arrayContaining([
        'antiEvadeA',
        'antiCounterA',
        'pEvadeB',
        'pCounterB',
        'critA',
        'comboA'
      ])
    )
    expect(pin.tiers.azureLine).toEqual([2])
    doc.active = 'evade1'
    expect(impactKey(doc, numerical, 'burst1')).not.toBe(pin.key)
  })

  it('toggles the equipped spirit heal independently of owned collection effects', () => {
    const { doc, numerical } = fixture()
    const plan = selectLoadout(doc)
    const equip = (spirit: string) => {
      plan.picks.spirit = [spirit]
      const resolved = new BuildKernel(doc).resolve()
      expect(resolved.issues).toEqual([])
      const bonuses = resolved.changes
        .filter(
          (c) => c.kind === 'synergy' && c.applied && ['vineBonus', 'lampBonus'].includes(c.source)
        )
        .map((c) => [c.source, c.target, c.after - c.before])
      expect(bonuses).toEqual([
        ['vineBonus', 'life', 65],
        ['lampBonus', 'atk', 4]
      ])
      return traceDuel(doc, numerical, plan.id, 'evade1')
    }
    const on = equip('sage')
    expect(on.inputs).toMatchObject({ healA: 18, lifeA: 1155, atkA: 146 })
    expect(on.result.trace.filter((f) => (f.values.restoreA ?? 0) > 0)).toMatchObject([
      { iteration: 8, values: { restoreA: 208 } }
    ])
    const off = equip('lamp')
    expect(off.inputs).toMatchObject({ healA: 0, lifeA: 1155, atkA: 154 })
    expect(off.result.trace.some((f) => (f.values.restoreA ?? 0) > 0)).toBe(false)
    expect(equip('sage')).toEqual(on)
  })

  it('keeps collection bonuses when the equipped beast changes', () => {
    const { doc } = fixture()
    const plan = selectLoadout(doc)
    const seal = () => new BuildKernel(doc).resolve().matches.find((m) => m.id === 'spiritSeal')!
    const active = seal()
    expect(active.tiers.length).toBeGreaterThan(0)
    const alternative = doc.loadouts.find((p) => p.picks.beast?.[0] !== plan.picks.beast?.[0])!
    plan.picks.beast = [...alternative.picks.beast!]
    expect(seal()).toEqual(active)
    plan.owned = []
    expect(seal().tiers).toEqual([])
  })

  it('repeats the win matrix, including swapped seats and wraparound seeds', () => {
    const { doc, numerical } = fixture()
    doc.settings.seed = 0xfffffffe
    doc.settings.runs = 8
    const options = { numerical, search: false }
    const report = analyzeBuild(doc, options)
    expect(report.matrix).toHaveLength(doc.loadouts.length * (doc.loadouts.length - 1))
    expect(analyzeBuild(doc, options).matrix).toEqual(report.matrix)
    const forward = measureImpact(doc, numerical, 'evade1')
    doc.active = 'evade1'
    const reverse = measureImpact(doc, numerical, 'burst1')
    expect(report.matrix).toContainEqual(forward.cell)
    expect(report.matrix).toContainEqual(reverse.cell)
    const { wins, draws, losses } = referenceMatch(
      forward.trace.inputs,
      doc.settings.seed,
      doc.settings.runs
    )
    expect(forward.cell).toMatchObject({ wins, draws, losses })
    expect(reverse.cell).toMatchObject({ wins: losses, draws, losses: wins })
  })
})
