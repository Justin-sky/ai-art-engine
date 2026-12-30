import { describe, expect, it } from 'vitest'
import {
  analyzeMxEconomyHealth,
  createEmptyMxDocument,
  runMxForecast,
  createMxNode
} from '../src/shared/gameAssets/machinationsV2'
import {
  createMxTemplate,
  parseMxDocumentJson,
  runMxSimulation
} from '../src/shared/gameAssets/machinationsV2'
import { mxDocumentPatch, readMxDiagramJson } from '../src/shared/gameAssets/gameSimulationSettings'
import { economyTemplate, templateIds } from '../src/shared/gameAssets/economy/templates'
import {
  collectPorts,
  modulePath,
  subtree,
  validatePlan
} from '../src/shared/gameAssets/economy/plan'
import { Ledger, replayLedger, startTime, transfer } from '../src/shared/gameAssets/economy/ledger'
import {
  simulateEconomy,
  experiment,
  compareEconomies,
  distribution
} from '../src/shared/gameAssets/economy/experiment'
import { formationPower } from '../src/shared/gameAssets/economy/defense'
import { nativePlan } from '../src/shared/gameAssets/economy/native'
import type { EconomyResult, Entity } from '../src/shared/gameAssets/economy/model'

const row = (r: EconomyResult, id: string) => r.balances.find((b) => b.resource === id)!
const ctx = { owner: 1, time: startTime(), module: 'shop', action: 'buy', key: 'receipt-1' }
describe('hierarchical economy document', () => {
  it('validates the economy clock independently of implicit native identifiers', () => {
    const plan = economyTemplate('factory')
    plan.rules[0]!.when = 'self + t + step > 0'
    plan.rules[0]!.postings[0]!.amount = 0.1
    const errors = validatePlan(plan).join(' ')
    for (const key of ['self', 'step', 'unknown variable t', 'precision'])
      expect(errors).toContain(key)
    plan.rules[0]!.when = 'tick >= 0'
    plan.rules[0]!.postings[0]!.amount = 1
    expect(validatePlan(plan)).toEqual([])
    const activity = economyTemplate('defense')
    activity.milestones[0]!.grants.flowers = 0.5
    expect(validatePlan(activity).join()).toContain('Invalid grant')
  })
  it('replays large fixed-point balances and still rejects extra decimal places', () => {
    const plan = economyTemplate('empty')
    const amount = 131486.24454
    plan.resources = [
      {
        id: 'ore',
        name: 'Ore',
        unit: 't',
        scope: 'player',
        evidence: 'configured',
        kind: 'material',
        precision: 5,
        initial: amount,
        capacity: 2 * amount
      }
    ]
    plan.settings = { ticks: 1, ticksPerDay: 1, daysPerPeriod: 1, players: 1, runs: 1, seed: 7 }
    plan.rules = [
      {
        id: 'delivery',
        module: plan.modules[1]!.id,
        name: 'Delivery',
        at: 0,
        postings: [{ resource: 'ore', amount }]
      }
    ]
    expect(validatePlan(plan)).toEqual([])
    const result = simulateEconomy(plan)
    expect(replayLedger(plan, result.journal)[1]!.ore).toBe(2 * amount)
    const bad = amount + 0.000001
    plan.rules[0]!.postings[0]!.amount = bad
    expect(validatePlan(plan).join()).toContain('precision')
    const ledger = new Ledger(plan)
    for (const delta of [bad, -bad, Number.MAX_SAFE_INTEGER, Infinity, NaN])
      expect(() => ledger.commit(ctx, [{ owner: 1, resource: 'ore', delta }])).toThrow(
        /Invalid amount/
      )
    expect(ledger.balance(1, 'ore')).toBe(amount)
    expect(ledger.commit(ctx, [{ owner: 1, resource: 'ore', delta: -amount }])).toBe('accepted')
    expect(replayLedger(plan, ledger.journal)[1]!.ore).toBe(0)
  })
  it('handles a large shared catalog without stale reads after transactions and day changes', () => {
    const plan = economyTemplate('empty')
    plan.settings = { ticks: 6, ticksPerDay: 3, daysPerPeriod: 1, runs: 1, players: 2, seed: 7 }
    const module = plan.modules[1]!.id
    plan.resources = Array.from({ length: 151 }, (_, i) => ({
      id: 'sku' + i,
      name: 'Item ' + i,
      kind: 'material',
      unit: 'units',
      scope: i === 150 ? 'world' : 'player',
      initial: i === 150 ? 100 : 0,
      evidence: 'configured'
    }))
    plan.states = [{ id: 'visits', name: 'Visits', kind: 'counter', scope: 'day', initial: 0 }]
    plan.rules = [
      {
        id: 'claim',
        module,
        name: 'Claim',
        at: 0,
        every: 1,
        when: 'visits<2 && sku150>0',
        postings: [
          { resource: 'sku150', amount: -1 },
          { resource: 'sku149', amount: 'day+visits+sku149' }
        ],
        effects: [{ state: 'visits', op: 'add', value: 1 }]
      }
    ]
    const result = simulateEconomy(plan)
    expect(result.world.sku150).toBe(92)
    expect(result.actors.map((a) => a.inventory.sku149)).toEqual([23, 23])
    expect(result.balances.every((b) => !b.difference)).toBe(true)
    expect(replayLedger(plan, result.journal).world).toEqual(result.world)
  })
  it('reconciles a changed native opening without awarding it again', () => {
    const doc = createEmptyMxDocument('Linked pools')
    const node = createMxNode('pool', 50, 50, 'Bank')
    node.initial = 10
    doc.nodes.push(node)
    const plan = nativePlan(doc)
    node.initial = 25
    const result = simulateEconomy(plan, { native: doc })
    expect(row(result, 'pool_0')).toMatchObject({
      opening: 10,
      issued: 0,
      adjustments: 15,
      closing: 25,
      difference: 0
    })
    expect(result.journal.filter((e) => e.kind === 'reconcile')).toHaveLength(1)
  })
  it('keeps legacy diagnostics and parameter semantics even if a model is archived in the document', () => {
    const doc = createMxTemplate('roguelike_run')
    const other = createMxNode('pool', 0, 0)
    other.resourceId = 'other'
    doc.nodes.push(other)
    const before = runMxForecast(doc, { runs: 2, seed: 873 })
    const health = analyzeMxEconomyHealth(doc)
    expect(typeof before.sourceSinkRatio).toBe('number')
    expect(typeof health.netFlowPerStep).toBe('number')
    doc.economy = economyTemplate('market')
    expect(runMxForecast(doc, { runs: 2, seed: 873 })).toEqual(before)
    expect(analyzeMxEconomyHealth(doc)).toEqual(health)
  })
  it.each(templateIds)('runs %s from both locales and replays all entries', (id) => {
    const zh = economyTemplate(id)
    const en = economyTemplate(id, 'en')
    expect(validatePlan(zh)).toEqual([])
    const s = simulateEconomy(zh)
    expect(simulateEconomy(en)).toEqual(s)
    expect(s.truncated).toBe(false)
    const wallets = replayLedger(zh, s.journal)
    for (const actor of s.actors) expect(wallets[actor.owner]).toEqual(actor.inventory)
    for (const b of s.balances) expect(b.difference).toBe(0)
  })
  it('preserves one authoritative plan when loading, exporting or reading legacy MCP node parameters', () => {
    const doc = createMxTemplate('roguelike_run')
    const plain = JSON.stringify(doc)
    expect(parseMxDocumentJson(plain).economy).toBeUndefined()
    doc.economy = economyTemplate('factory')
    doc.settings.seed = 0
    const patch = mxDocumentPatch(doc)
    expect(patch.gameEconomySeed).toEqual(0)
    for (const value of [
      patch,
      { mxDocJson: doc },
      { ...patch, mxDocJson: plain },
      { gameEconomyDiagramJson: '', mxDocJson: doc }
    ]) {
      expect(parseMxDocumentJson(readMxDiagramJson(value)).economy).toEqual(doc.economy)
    }
  })
  it('projects subtree boundaries, uses stable identifiers and ignores geometry', () => {
    const p = economyTemplate('factory')
    expect(modulePath(p, 'furnace').map((m) => m.id)).toEqual(['root', 'factory', 'furnace'])
    expect(Array.from(subtree(p, 'factory'))).toEqual(['factory', 'furnace', 'workshop'])
    expect(collectPorts(p, 'factory')).toContainEqual({
      key: 'ore',
      kind: 'resource',
      direction: 'in'
    })
    const before = simulateEconomy(p)
    Object.assign(p.modules[2]!, { x: -8, y: 500, name: 'Plant' })
    expect(simulateEconomy(p)).toEqual(before)
    p.modules[2]!.enabled = false
    const after = simulateEconomy(p)
    expect(row(after, 'cash').closing).toBe(0)
    expect(row(after, 'ore').closing).toBe(33)
  })
  it('rejects loops, missing references, duplicate ids, typos and oversized batches', () => {
    const p = economyTemplate('factory')
    p.modules[2]!.parent = 'workshop'
    p.rules[0]!.postings[0]!.resource = 'missing'
    p.rules[0]!.when = 'typo>0'
    p.settings.runs = 1000000
    p.resources.push({ ...p.resources[0]! })
    const issues = validatePlan(p).join(' ')
    for (const fragment of ['cycle', 'duplicate', 'missing', 'typo', 'large'])
      expect(issues).toContain(fragment)
    expect(() => simulateEconomy(p)).toThrow()
  })
  it('mirrors pool movements from an existing mechanics diagram without copying the model', () => {
    const doc = createMxTemplate('roguelike_run')
    doc.settings.steps = 12
    const nativeRun = runMxSimulation(doc, { steps: 12, seed: doc.settings.seed })
    const p = nativePlan(doc)
    const driver = p.drivers[0]!
    if (driver.kind !== 'mx') throw new Error('Wrong binding')
    const snapshot = JSON.stringify(doc)
    const run = simulateEconomy(p, { native: doc, nativeRun })
    expect(Object.keys(driver.pools).length).toBeGreaterThan(0)
    for (const [node, id] of Object.entries(driver.pools)) {
      expect(row(run, id).closing).toBeCloseTo(nativeRun.snapshots.at(-1)![node]!, 5)
    }
    expect(JSON.stringify(doc)).toBe(snapshot)
  })
})
describe('auditable atomic settlement', () => {
  it('never spends a reward before paying, and failed attempts do not claim the receipt', () => {
    const p = economyTemplate('empty')
    const l = new Ledger(p)
    const gold = (delta: number) => ({ resource: 'gold', owner: 1, delta })
    expect(l.commit(ctx, [gold(6), gold(-4)])).toBe('blocked')
    expect(l.journal).toHaveLength(0)
    expect(l.commit({ ...ctx, key: undefined }, [gold(4)])).toBe('accepted')
    expect(l.commit(ctx, [gold(6), gold(-4)])).toBe('accepted')
    expect(l.commit(ctx, [gold(6), gold(-4)])).toBe('duplicate')
    expect(l.balance(1, 'gold')).toBe(6)
    expect(l.journal.map((j) => j.after)).toEqual([4, 0, 6])
    expect(() => replayLedger(p, l.journal.slice(1))).toThrow(/mismatch/)
  })
  it('rejects unbalanced transfers and subunit fractions and commits no partial rows', () => {
    const l = new Ledger(economyTemplate('market'))
    expect(() => l.commit(ctx, transfer('gold', 1, 1, 2).slice(0, 1))).toThrow(/transfer/)
    expect(() => l.commit(ctx, transfer('gold', 0.123, 1, 2))).toThrow(/amount/)
    expect(l.balance(1, 'gold')).toBe(100)
    expect(l.journal).toHaveLength(0)
    expect(l.commit(ctx, transfer('gold', 1.02, 1, 2))).toBe('accepted')
    expect(l.balance(1, 'gold')).toBe(98.98)
    expect(l.balance(2, 'gold')).toBe(101.02)
  })
  it('records clipping separately and treats server snapshots as corrections', () => {
    const p = economyTemplate('empty')
    Object.assign(p.resources[0]!, { capacity: 10, overflow: 'clip' })
    const l = new Ledger(p)
    l.commit(ctx, [{ owner: 1, resource: 'gold', delta: 15 }])
    l.snapshot({ ...ctx, key: undefined }, { gold: 4 })
    l.snapshot({ ...ctx, key: undefined }, { gold: 4 })
    expect(l.report()[0]).toMatchObject({
      issued: 10,
      lost: 5,
      closing: 4,
      adjustments: -6,
      difference: 0
    })
    expect(l.journal).toHaveLength(2)
  })
  it('keeps totals after truncation and counts resets separately from consumption', () => {
    const p = economyTemplate('empty')
    Object.assign(p.resources[0]!, { scope: 'day', initial: 2 })
    const s = simulateEconomy(p, { limit: 2 })
    expect(s.journal).toHaveLength(2)
    expect(s.truncated).toBe(true)
    expect(row(s, 'gold')).toMatchObject({
      opening: 2,
      issued: 34,
      consumed: 18,
      expired: 12,
      closing: 6,
      difference: 0
    })
  })
})
describe('policies, settlement and clocks', () => {
  it('restores the wave energy and credits 60 fruit on a failed wave when using the box', () => {
    const p = economyTemplate('defense')
    for (const param of p.params) if (param.key === 'useRewindAt') param.value = 1
    p.scenarios.push({ id: 'noTeam', name: 'No team', params: { refreshes: 0 }, budget: 6 })
    const result = simulateEconomy(p, { scenario: 'noTeam' })
    expect(result.metrics.rewinds).toBe(1)
    const tx = result.journal.filter((r) => r.action === 'use.rewind')
    expect(tx.map((r) => [r.resource, r.delta])).toEqual([
      ['rewind', -1],
      ['fruit', 60]
    ])
    const losses = result.events.filter((v) => v.action === 'defeat')
    expect(losses.slice(0, 2).map((v) => [v.run, v.wave])).toEqual([
      [1, 1],
      [1, 1]
    ])
    const safe = economyTemplate('defense')
    safe.scenarios.push({
      id: 'safe',
      name: 'Safe',
      budget: 6,
      params: { risk: 0, bossRisk: 0, difficulty: 0 }
    })
    const stone = simulateEconomy(safe, { scenario: 'safe' }).journal.find(
      (v) => v.action === 'use.stone' && v.resource === 'energy'
    )
    expect(stone?.after).toBe(100)
  })
  it('competes across heterogeneous player policies with one ranking and exact grants', () => {
    const p = economyTemplate('defense')
    p.settings.players = 4
    p.scenarios.push({
      id: 'cohort',
      name: 'Cohort',
      params: {},
      cohorts: [
        { players: 1, scenario: 'replay' },
        { players: 2, scenario: 'pack' },
        { players: 1, scenario: 'baseline' }
      ]
    })
    const s = simulateEconomy(p, { scenario: 'cohort' })
    expect(s.actors.map((a) => a.policy)).toEqual(['replay', 'pack', 'pack', 'baseline'])
    expect(s.standings.map((r) => r.rank)).toEqual([1, 2, 3, 4])
    expect(row(s, 'compass').issued).toBe(3)
    expect(s.metrics.spend).toBe(12)
    p.settings.ticks = 80
    expect(simulateEconomy(p, { scenario: 'cohort' }).standings).toHaveLength(0)
    p.settings.players = 5
    expect(validatePlan(p).join()).toContain('cohort')
  })
  it('tracks adjustable state, one world receipt and full flows independently of detail sampling', () => {
    const p = economyTemplate('factory')
    const s = simulateEconomy(p, { limit: 1 })
    expect(s.actors[0]!.state.batches).toBe(11)
    expect(s.counts.entries).toBeGreaterThan(1)
    expect(s.flows.find((r) => r.module === 'store' && r.resource === 'cash')?.issued).toBe(275)
    expect(s.flows).toEqual(simulateEconomy(p).flows)
    p.settings.players = 3
    p.rules[0]!.oneOff = 'world'
    expect(row(simulateEconomy(p), 'ore').issued).toBe(3)
  })
  it('credits only incremental tiers on a 45 / 40 / 50 replay, then consumes them separately', () => {
    const p = economyTemplate('defense')
    const replay = simulateEconomy(p, { scenario: 'replay' })
    expect(replay.metrics).toMatchObject({ attempts: 3, failures: 2, clears: 1, clearRate: 1 })
    expect(row(replay, 'flowers')).toMatchObject({ issued: 30, consumed: 0, closing: 30 })
    expect(replay.journal.filter((j) => j.resource === 'flowers').map((j) => j.delta)).toEqual([
      2, 3, 5, 5, 5, 10
    ])
    expect(replay.actors[0]!.progress).toMatchObject({ bestWave: 50, passPoints: 135 })
    expect(row(replay, 'free').consumed).toBe(2)
    expect(row(replay, 'tiger').consumed).toBe(1)
    expect(row(replay, 'fruit').expired).toBeGreaterThan(0)
    expect(row(simulateEconomy(p, { scenario: 'growth' }), 'flowers')).toMatchObject({
      issued: 30,
      consumed: 30,
      closing: 0
    })
  })
  it('opens period tickets and entitlements again but keeps permanent rewards', () => {
    const p = economyTemplate('defense')
    p.settings.ticks *= 2
    const s = simulateEconomy(p, { scenario: 'replay' })
    expect(s.standings.map((x) => x.period)).toEqual([1, 2])
    expect(row(s, 'flowers').closing).toBe(60)
    expect(s.metrics.attempts).toBe(6)
  })
  it('separates budget, premium entitlements and actual transactions', () => {
    const p = economyTemplate('defense')
    const scenario = p.scenarios.find((s) => s.id === 'pack')!
    const yes = simulateEconomy(p, { scenario: 'pack' })
    expect(yes.metrics.spend).toBe(6)
    expect(yes.actors[0]!.rights).toContain('premium')
    scenario.budget = 5
    const no = simulateEconomy(p, { scenario: 'pack' })
    expect(no.metrics.spend ?? 0).toBe(0)
    expect(no.actors[0]!.rights).not.toContain('premium')
  })
  it('uses occupancy, level and orthogonal adjacency instead of sorting entity names', () => {
    const u: Entity = {
      id: 'fox',
      template: 'fox',
      level: 1,
      owner: 1,
      state: 'board',
      attributes: { power: 1 },
      cells: [3]
    }
    const ally = { ...u, template: 'hawk', id: 'hawk', cells: [4, 5] }
    expect(formationPower([u, ally], 4)).toBe(2)
    ally.cells = [6, 7]
    expect(formationPower([u, ally], 4)).toBe(3)
    expect(formationPower([u, { ...ally, state: 'reserve' }], 4)).toBe(1)
  })
  it('delivers once per event in the right time order', () => {
    const p = economyTemplate('factory')
    const s = simulateEconomy(p)
    expect(row(s, 'ore')).toMatchObject({ issued: 33, consumed: 33, closing: 0 })
    expect(row(s, 'cash').closing).toBe(275)
    expect(s.journal.find((e) => e.resource === 'cash')!.tick).toBe(5)
    expect(row(simulateEconomy(p, { scenario: 'shortage' }), 'cash').closing).toBe(175)
  })
  it('does not carry a delayed grant across account lifetimes', () => {
    const p = economyTemplate('empty')
    p.resources[0]!.scope = 'day'
    p.rules = [{ ...p.rules[0]!, at: 9, delay: 2, every: undefined }]
    const s = simulateEconomy(p)
    expect(s.metrics.expiredDeliveries).toBe(1)
    expect(row(s, 'gold').closing).toBe(0)
  })
  it('separates gross transfers from net fees', () => {
    const p = economyTemplate('market')
    const s = simulateEconomy(p)
    const g = row(s, 'gold')
    expect(g.incoming).toEqual(g.outgoing)
    expect(g.consumed).toBe(s.metrics.fee)
    expect(g.closing).toEqual(400 - s.metrics.fee!)
    expect(row(simulateEconomy(p, { scenario: 'noTax' }), 'gold').closing).toBe(400)
  })
  it('draws from one finite world bag and recycles eliminations', () => {
    const s = simulateEconomy(economyTemplate('draft'))
    expect(s.metrics.returns).toBeGreaterThan(0)
    expect(s.metrics.inPool! + s.metrics.inHands!).toBe(12)
    expect(
      s.journal
        .filter((j) => j.resource === 'stock')
        .every((j) => j.owner === 'world' && j.after >= 0)
    ).toBe(true)
  })
  it('pairs deterministic Monte Carlo seeds, independent of scenario order', () => {
    const p = economyTemplate('defense')
    p.settings.runs = 4
    const [a, b] = compareEconomies(p, ['baseline', 'pack'], { seed: 0 })
    const [c, d] = compareEconomies(p, ['pack', 'baseline'], { seed: 0 })
    expect([a, b]).toEqual([d, c])
    expect(a).toEqual(experiment(p, { seed: 0 }))
    expect(a!.metrics.meanBestWave!.min).toBeLessThanOrEqual(a!.metrics.meanBestWave!.p10)
    expect(distribution([10, 0])).toEqual({ mean: 5, min: 0, p10: 1, p50: 5, p90: 9, max: 10 })
  })
})
