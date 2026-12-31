import { deepStrictEqual } from 'node:assert/strict'
import { BuildKernel } from '../../src/shared/gameAssets/build/kernel'
import { simulateEconomy } from '../../src/shared/gameAssets/economy/experiment'
import type { EconomyResult } from '../../src/shared/gameAssets/economy/model'
import { createFlightBuild } from './flightBuild'
import { createFlightEconomy } from './flightEconomy'
import { createFlightNumbers, type FlightTables } from './flightNumerical'
import type { IntlWeapons } from '../../src/shared/gameAssets/intl/weapons'

type Totals = { runs: number; attempts: number; wins: number; entries: number }
const empty = (): Totals => ({ runs: 0, attempts: 0, wins: 0, entries: 0 })
const summary = (row: Totals) => ({ ...row, winRate: row.wins / row.attempts })

// Independent regression oracle for the INTL first campaign, not a generic
// validator. A changed economy snapshot should be reviewed, not auto-approved.
function verify(result: EconomyResult, id: string, attackStep: number, hpStep: number) {
  const { scenario, seed, actors, journal, simulation } = result
  function check(ok: unknown, label: string): asserts ok {
    if (!ok) throw new Error([id, scenario, seed, label].join(' / '))
  }
  check(simulation && !simulation.truncated && !result.truncated, 'trace incomplete')
  check(simulation.players[0]?.loadout === id, 'active loadout')
  check(
    result.balances.every((r) => r.difference === 0 && r.closing >= 0),
    'resource balance'
  )
  check(
    journal.length === result.counts.entries &&
      journal.every((j) => j.before + j.delta === j.after && j.after >= 0),
    'ledger'
  )
  const { state: s, inventory: v } = actors[0]!
  const fights = simulation.events.filter((e) => e.kind === 'process')
  const attempts = fights.length
  const wins = fights.filter((e) => e.outcome === 'success').length
  check(attempts === (scenario === 'fastRecovery' ? 18 : 11) && v.energy === 0, 'stamina')
  check(
    s.clears === wins && result.metrics['process.flightAttempt.success'] === wins,
    'clear count'
  )
  for (const e of fights) {
    const success = e.outcome === 'success'
    check(
      success === (Number(e.detail.hpA) > 0 && Number(e.detail.hpB) === 0),
      'HP at tick ' + e.tick
    )
    const rows = journal.filter((r) => r.tick === e.tick)
    check(
      rows.some(
        (r) => r.transaction === e.transaction && r.resource === 'energy' && r.delta === -5
      ),
      'entry cost'
    )
    const loot = rows.filter((r) => r.module === 'waves')
    const xp = loot.filter((r) => r.resource === 'xp')
    const stars = loot.reduce((n, r) => n + (r.resource === 'stars' ? r.delta : 0), 0)
    check(
      success
        ? xp.length === 30 && xp.every((r) => r.delta === 100) && stars >= 1613 && stars <= 1908
        : loot.length === 0,
      'wave payouts at tick ' + e.tick
    )
  }
  check(
    v.xp === 3000 * wins && v.diamonds === (wins ? 90 : 0) && v.keys === (wins ? 2 : 0),
    'XP or first clear'
  )
  const expectedLevels = [s.weaponLevel!, s.armorLevel!]
  check(
    expectedLevels.every((n) => Number.isInteger(n) && n >= 1 && n <= 10),
    'equipment levels'
  )
  const [a, h] = [s.weaponLevel! - 1, s.armorLevel! - 1] as const
  check(s.weaponGain === a * attackStep && s.armorGain === h * hpStep, 'equipment scaling')
  check(scenario !== 'fixedGear' || a + h === 0, 'upgrade switch')
  const used = (key: string) => result.balances.find((r) => r.resource === key)!.consumed
  check(used('stars') === a * (90 + 10 * a) + h * (90 + 10 * h), 'upgrade prices')
  check(
    used('weaponParts') === a + Math.max(0, a - 5) && used('armorParts') === h + Math.max(0, h - 5),
    'upgrade materials'
  )
  const earned = journal
    .filter((r) => r.module === 'claims' && r.resource === 'stars')
    .reduce((n, r) => n + r.delta, 0)
  check(earned === (wins ? 2000 : 0), 'first clear stars')
  return { wins, attempts, entries: journal.length }
}

/** Full cross-product of the available INTL presets, scenarios and six seeds.
 * Rates use [0,1]. Replays are checked separately and excluded from all totals. */
export function flightAudit(read: FlightTables, weapons?: IntlWeapons) {
  const build = createFlightBuild(read, weapons)
  const kernel = new BuildKernel(build)
  const numerical = createFlightNumbers(read)
  const plan = createFlightEconomy(read)
  const seeds = Array.from({ length: 6 }, (_, i) => 2026 + i)
  const scenarios = ['baseline', 'fixedGear', 'fastRecovery']
  const total = empty()
  const policy = Object.fromEntries(scenarios.map((k) => [k, empty()]))
  let replays = 0
  const loadouts = build.loadouts.map((loadout) => {
    const row = empty()
    const { attributes } = kernel.resolve(loadout, false)
    const request = { numerical, build: { ...build, active: loadout.id } }
    for (const scenario of scenarios)
      for (const seed of seeds) {
        const req = { ...request, scenario, seed }
        const result = simulateEconomy(plan, req)
        const r = verify(
          result,
          loadout.id,
          (attributes.equipAtk! / 50) * 3,
          (attributes.equipHp! / 200) * 12
        )
        if (seed === seeds[0]) {
          deepStrictEqual(simulateEconomy(plan, req), result)
          replays++
        }
        for (const metric of [total, row, policy[scenario]!]) {
          metric.runs++
          metric.wins += r.wins
          metric.attempts += r.attempts
          metric.entries += r.entries
        }
      }
    return { id: loadout.id, ...summary(row) }
  })
  const rates = loadouts.map((r) => r.winRate)
  return {
    model: 'INTL 10001 / 1030 / 210101 · 单部位击破代理整关，非线上胜率',
    seeds,
    ...summary(total),
    replays,
    verifiedRuns: total.runs,
    meanLoadoutWinRate: rates.reduce((n, r) => n + r, 0) / rates.length,
    minLoadoutWinRate: Math.min(...rates),
    maxLoadoutWinRate: Math.max(...rates),
    scenarios: scenarios.map((id) => ({ id, ...summary(policy[id]!) })),
    loadouts
  }
}
