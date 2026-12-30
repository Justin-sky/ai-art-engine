import { describe, it, expect } from 'vitest'
import { createEmptyMxDocument, createMxNode } from '../src/shared/gameAssets/machinationsV2'
import { economyTemplate } from '../src/shared/gameAssets/economy/templates'
import {
  simulateEconomy,
  experiment,
  compareEconomies
} from '../src/shared/gameAssets/economy/experiment'
import { collectPorts, validatePlan } from '../src/shared/gameAssets/economy/plan'
import { replayLedger } from '../src/shared/gameAssets/economy/ledger'
import {
  blankNumerical,
  parseNumerical,
  sampleNumerical
} from '../src/shared/gameAssets/simulation/numeric'
import { optimize, applyParameters } from '../src/shared/gameAssets/simulation/optimize'

function custom() {
  const d = blankNumerical('Custom')
  d.inputs = [
    { id: 'signal', name: 'Signal', value: 2, min: 0 },
    { id: 'bound', name: 'Threshold', value: 5 }
  ]
  d.tables = [
    {
      id: 'knots',
      name: 'Data',
      columns: [
        { id: 'x', name: 'X' },
        { id: 'y', name: 'Y' }
      ],
      rows: [
        { x: 0, y: 0 },
        { x: 4, y: 12 }
      ]
    }
  ]
  d.formulas = [
    {
      id: 'gain',
      name: 'Signal gain',
      formula: 'signal',
      curve: { table: 'knots', x: 'x', y: 'y', mode: 'linear' }
    }
  ]
  d.processes = [
    {
      id: 'integrate',
      name: 'Accumulate',
      locals: [
        { id: 'sum', name: 'Sum', initial: 0 },
        { id: 'prior', name: 'Prior', initial: 0 }
      ],
      steps: [
        { name: 'Advance', set: { sum: 'sum+gain', prior: 'sum' } },
        { name: 'Adjust', when: 'iteration>1', set: { sum: 'sum+1' } }
      ],
      until: 'sum>=bound',
      success: 'sum>=bound',
      maxIterations: 2
    }
  ]
  return d
}
function plan() {
  const p = economyTemplate('empty')
  p.settings = { ...p.settings, ticks: 3, runs: 1 }
  p.resources[0]!.initial = 2
  p.params = [
    { key: 'factor', name: 'Scaling', value: 1, min: 0, max: 5, evidence: 'assumed' },
    { key: 'extra', name: 'Extra', value: 0, min: 0, max: 4, evidence: 'configured' }
  ]
  p.states = [{ id: 'last', name: 'Last', kind: 'attribute', scope: 'player', initial: 0 }]
  p.rules = [
    {
      id: 'use',
      name: 'Use',
      module: 'sink',
      at: 0,
      every: 1,
      postings: [
        { resource: 'gold', amount: -1 },
        { resource: 'gold', amount: 'power' }
      ]
    }
  ]
  p.simulation = {
    schema: 'simulation@1',
    inputs: { signal: 'gold*factor+extra' },
    outputs: { power: 'gain' },
    processes: [{ rule: 'use', process: 'integrate', record: { last: 'sum' } }],
    track: ['power', 'last']
  }
  return p
}
function native() {
  const d = createEmptyMxDocument()
  const a = createMxNode('source', 0, 0),
    b = createMxNode('pool', 100, 0)
  a.id = 'src'
  b.id = 'pool'
  b.initial = 100
  d.params = [{ id: 'inflow', name: 'inflow', value: 2 }]
  d.nodes = [a, b]
  d.edges = [{ id: 'flow', from: 'src', to: 'pool', kind: 'resource', formula: 'inflow' }]
  return d
}

describe('user-defined numerical documents', () => {
  it('starts empty with no genre, rejects preset documents and validates dependencies and bounds', () => {
    expect(sampleNumerical(blankNumerical()).results).toEqual([])
    expect(() => parseNumerical({ preset: 'deckbuilder' })).toThrow('numerical@1')
    expect(() => parseNumerical({ ...custom(), preset: 'none' })).toThrow()
    const d = custom()
    expect(() => sampleNumerical(d, { signal: -1 })).toThrow('range')
    d.formulas[0]!.formula = 'undefinedVar+1'
    expect(() => parseNumerical(d)).toThrow('undefinedVar')
    d.formulas[0]!.formula = 'signal'
    d.tables[0]!.rows.reverse()
    expect(() => parseNumerical(d)).toThrow('increase')
  })
  it('supports interpolation, clamps endpoints, reads simultaneous assignments and runs ordered steps', () => {
    const d = custom()
    expect(sampleNumerical(d).values.gain).toBe(6)
    expect(sampleNumerical(d, { signal: 7 }).values.gain).toBe(12)
    const result = sampleNumerical(d, { signal: 1 }, 2).results[0]!
    expect(result.sample).toMatchObject({
      values: { sum: 7, prior: 3 },
      stopped: true,
      iterations: 2,
      truncated: true
    })
    d.formulas[0]!.curve!.mode = 'step'
    expect(sampleNumerical(d).results[0]!.rate).toBe(0)
  })
  it('keeps randomness reproducible and local to process execution', () => {
    const d = custom()
    d.processes[0]!.steps[0]!.set.sum = 'random(0,6)'
    d.runs = 40
    const a = sampleNumerical(d)
    expect(a).toEqual(sampleNumerical(d))
    d.seed++
    expect(sampleNumerical(d).results).not.toEqual(a.results)
    d.formulas[0]!.formula = 'random(0,2)'
    expect(() => parseNumerical(d)).toThrow()
  })
})
describe('single clock and transaction log', () => {
  it('feeds live account changes back into numerical expressions and uses pinned sources only when disconnected', () => {
    const p = plan()
    expect(() => simulateEconomy(p)).toThrow('numerical@1')
    p.simulation!.snapshot = { numerical: custom() }
    const result = simulateEconomy(p)
    expect(result.actors[0]!.inventory.gold).toBe(29)
    expect(result.simulation!.players[0]!.stats).toEqual({ power: 12, last: 12 })
    expect(result.simulation!.sources.numerical).toBe('snapshot')
    expect(result.metrics['process.use.rate']).toBe(1)
    expect(result.simulation!.events.map((e) => e.transaction)).toEqual(['1', '2', '3'])
    expect(replayLedger(p, result.journal)[1]).toEqual(result.actors[0]!.inventory)
    const live = custom()
    live.inputs[1]!.value = 100
    const x = simulateEconomy(p, { numerical: live })
    expect(x.simulation!.sources.numerical).toBe('linked')
    expect(x.metrics['process.use.attempts']).toBe(2)
    expect(x.metrics.blocked).toBe(1)
    expect(x.actors[0]!.inventory.gold).toBe(0)
    expect(x.balances[0]!.difference).toBe(0)
  })
  it('charges a failed attempt without granting rewards, effects or an entitlement and retries only until success', () => {
    const p = plan()
    p.rules[0]!.oneOff = 'player'
    p.rules[0]!.effects = [{ state: 'last', op: 'add', value: 1 }]
    p.simulation!.processes![0]!.inputs = { bound: '100-100*tick' }
    p.simulation!.processes![0]!.failure = 'again'
    p.rules.push({
      id: 'retry',
      name: 'Retry',
      at: 0,
      on: 'again',
      module: 'source',
      postings: [{ resource: 'gold', amount: 1 }]
    })
    const x = simulateEconomy(p, { numerical: custom() })
    expect(x.actors[0]!.state.last).toBe(7)
    expect(x.metrics['process.use.attempts']).toBe(2)
    expect(x.actors[0]!.inventory.gold).toBe(7)
    expect(x.events.at(-1)!.outcome).toBe('duplicate')
  })
  it('does not publish state when a credit is rejected, and bounds retained traces independently', () => {
    const p = plan()
    p.resources[0]!.capacity = 3
    p.resources[0]!.overflow = 'reject'
    const x = simulateEconomy(p, { numerical: custom() })
    expect(x.simulation!.events).toHaveLength(0)
    expect(x.actors[0]!.state.last).toBe(0)
    const y = simulateEconomy(plan(), { numerical: custom(), limit: 1 })
    expect(y.simulation).toMatchObject({ count: 3, truncated: true })
    expect(y.simulation!.events).toHaveLength(1)
    expect(y.actors[0]!.inventory.gold).toBe(29)
  })
  it('connects actual peer inputs, cohorts and deterministic common seeds', () => {
    const p = plan()
    p.settings.players = 2
    p.settings.runs = 3
    p.scenarios = [
      { id: 'slow', name: 'Slow', params: { factor: 0 } },
      {
        id: 'pair',
        name: 'Pair',
        params: {},
        cohorts: [
          { scenario: 'baseline', players: 1 },
          { scenario: 'slow', players: 1 }
        ]
      }
    ]
    p.simulation!.processes![0]!.opponent = { owner: 'next', inputs: { bound: 'power+2' } }
    const req = { numerical: custom() }
    const runs = compareEconomies(p, ['pair', 'baseline'], req)
    expect(runs[0]!.sample.simulation!.events[0]!.detail.opponent).toBe(2)
    expect(runs[0]!.sample.actors.map((x) => x.inventory.gold)).toEqual([29, 0])
    expect(runs[1]).toEqual(experiment(p, req))
  })
  it('steps native mechanics before each rule with feedback and isolated wallet openings', () => {
    const p = plan()
    p.simulation!.mechanics = {
      module: 'source',
      pools: { pool: 'gold' },
      params: { inflow: 'power' },
      observations: [{ kind: 'flow', id: 'flow', state: 'last' }]
    }
    p.rules[0]!.postings = [{ resource: 'gold', amount: -1 }]
    p.simulation!.processes = []
    const d = native()
    const result = simulateEconomy(p, { numerical: custom(), native: d })
    expect(result.actors[0]!.inventory.gold).toBe(29)
    expect(result.actors[0]!.state.last).toBe(12)
    expect(result.simulation!.events.map((e) => e.tick)).toEqual([0, 1, 2])
    expect(result.metrics['mechanics.steps']).toBe(3)
    expect(result.journal.map((x) => x.delta)).toEqual([6, -1, 12, -1, 12, -1])
    expect(d.nodes[1]!.initial).toBe(100)
    expect(collectPorts(p, 'source')).toContainEqual({
      kind: 'attribute',
      key: 'last',
      direction: 'out'
    })
  })
  it('retains gross production and consumption within one native step and rolls back rejected steps', () => {
    const p = plan()
    p.rules = []
    p.simulation = {
      schema: 'simulation@1',
      mechanics: { module: 'source', pools: { pool: 'gold' } }
    }
    const d = native()
    const c = createMxNode('drain', 200, 0)
    c.id = 'end'
    c.trigger = 'automatic'
    d.nodes.push(c)
    d.edges.push({ id: 'exit', from: 'pool', to: 'end', kind: 'resource', formula: '2' })
    const r = simulateEconomy(p, { native: d })
    expect(r.balances[0]).toMatchObject({ issued: 6, consumed: 6, closing: 2, difference: 0 })
    expect(replayLedger(p, r.journal)[1]!.gold).toBe(2)
    p.resources[0]!.capacity = 2
    d.edges.pop()
    const rejected = simulateEconomy(p, { native: d })
    expect(rejected.metrics['mechanics.blocked']).toBe(3)
    expect(rejected.simulation!.events.map((e) => e.detail.step)).toEqual([1, 1, 1])
    expect(rejected.journal).toHaveLength(0)
  })
  it('handles weighted draws, scope resets and hard guarantees only on accepted draws', () => {
    const p = plan()
    p.settings.ticks = 5
    p.settings.ticksPerDay = 3
    p.rules[0]!.postings = [{ resource: 'gold', amount: -1 }]
    p.simulation = {
      schema: 'simulation@1',
      drops: [
        {
          rule: 'use',
          reset: 'day',
          prizes: [
            { id: 'normal', weight: 1, grants: { gold: 1 } },
            { id: 'special', weight: 1, rare: true, grants: { gold: 2 } }
          ],
          pity: { hard: 2, rate: 0 }
        }
      ]
    }
    const r = simulateEconomy(p)
    expect(r.simulation!.events.map((e) => e.outcome)).toEqual([
      'normal',
      'special',
      'normal',
      'normal',
      'special'
    ])
    expect(r.actors[0]!.inventory.gold).toBe(4)
    p.resources[0]!.capacity = 2
    const blocked = simulateEconomy(p)
    expect(blocked.simulation!.players[0]!.pity.use!.misses).toBe(1)
    expect(blocked.metrics['drop.use.count']).toBe(2)
  })
  it('respects windows, cooldown and remaining budgets without double executing policy choices', () => {
    const p = plan()
    p.settings.ticks = 5
    p.scenarios = [{ id: 'limited', name: 'Limited', budget: 2, params: {} }]
    p.rules[0]!.postings = [{ resource: 'gold', amount: 10 }]
    p.rules.push({
      id: 'fallback',
      name: 'Other',
      at: 1,
      every: 1,
      module: 'sink',
      postings: [{ resource: 'gold', amount: 1 }]
    })
    p.simulation = {
      schema: 'simulation@1',
      policies: [
        {
          id: 'choice',
          mode: 'best',
          options: [
            { rule: 'use', score: 2, budgetCost: 1, cooldown: 2 },
            { rule: 'fallback', score: 1, dailyLimit: 2 }
          ]
        }
      ]
    }
    const r = simulateEconomy(p, { scenario: 'limited' })
    expect(r.actors[0]!.inventory.gold).toBe(24)
    expect(r.simulation!.players[0]!).toMatchObject({
      budgetSpent: 2,
      decisions: { use: 2, fallback: 2 }
    })
    expect(r.metrics['policy.choice.idle']).toBe(1)
  })
  it('validates input cycles, overlapping policies and unknown live references', () => {
    const p = plan()
    p.simulation!.inputs!.signal = 'power'
    expect(validatePlan(p).join()).toContain('power')
    p.simulation!.inputs!.signal = 'extra'
    p.simulation!.policies = [
      {
        id: 'bad',
        mode: 'first',
        options: [
          { rule: 'use', score: 1 },
          { rule: 'use', score: 1 }
        ]
      }
    ]
    expect(validatePlan(p).join()).toContain('use')
    delete p.simulation!.policies
    p.simulation!.outputs!.power = 'bad'
    expect(() => simulateEconomy(p, { numerical: custom() })).toThrow('bad')
  })
  it('finds a constrained multi-axis solution and never mutates the input plan', () => {
    const p = plan()
    const before = JSON.stringify(p)
    const r = optimize(
      p,
      {
        axes: [
          { key: 'factor', values: [0, 1, 2] },
          { key: 'extra', values: [0, 1] }
        ],
        goals: [
          { kind: 'balance', key: 'gold', target: 29, stat: 'p50' },
          { kind: 'metric', key: 'process.use.rate', target: 1, min: 1 }
        ]
      },
      { numerical: custom() }
    )
    expect(r.points).toHaveLength(6)
    expect(r.points[0]).toMatchObject({ params: { factor: 1, extra: 0 }, feasible: true, loss: 0 })
    expect(r.points.at(-1)!.feasible).toBe(false)
    expect(JSON.stringify(p)).toBe(before)
    expect(() => applyParameters(p, 'baseline', { extra: 100 })).toThrow()
  })
})
