import { describe, expect, it } from 'vitest'
import {
  blankBuild,
  BuildKernel,
  parseBuild,
  selectLoadout
} from '../src/shared/gameAssets/build/kernel'
import { analyzeBuild, searchBuilds, traceDuel } from '../src/shared/gameAssets/build/analyze'
import { buildSystemOutput } from '../src/shared/gameAssets/build/node'
import {
  createEmptyMxDocument,
  createMxNode,
  parseMxExpression
} from '../src/shared/gameAssets/machinationsV2'
import { economyTemplate } from '../src/shared/gameAssets/economy/templates'
import { economyOperation } from '../src/shared/gameAssets/economy/operations'
import { simulateEconomy, explainTransaction } from '../src/shared/gameAssets/economy/experiment'
import { blankNumerical, sampleNumerical } from '../src/shared/gameAssets/simulation/numeric'
import {
  formulaText,
  inspectFormula,
  replaceTerm,
  formulaScope,
  formulaPreview
} from '../src/shared/gameAssets/simulation/formulaTree'
import {
  applyGraphEditOps,
  createNodeFromType,
  executeGameBuildNode,
  executeGameEconomyModelNode,
  type GraphDocument,
  type NodeExecuteContext
} from '../src/shared/graph'
import { mergeSmartNodeParams } from '../src/shared/graph/smartPatch'

function fixture() {
  const d = blankBuild('Network')
  d.attributes = [{ id: 'signal', name: 'Signal', value: 2, min: 0, max: 100 }]
  d.slots = [{ id: 'tray', name: 'Tray', capacity: 2, min: 1 }]
  d.components = ['red', 'blue', 'green'].map((id, i) => ({
    id,
    name: id,
    limit: 1,
    slots: ['tray'],
    cost: i + 1,
    tags: i < 2 ? ['tag', 'solid'] : [],
    effects: [{ op: 'add', target: 'signal', amount: i + 1 }]
  }))
  d.synergies = [
    {
      id: 'link',
      name: 'Link',
      members: ['red'],
      tags: ['tag', 'solid'],
      scope: 'selected',
      match: 'all',
      stack: 'highest',
      tiers: [
        { count: 1, effects: [{ op: 'add', target: 'signal', amount: '2*matched' }] },
        { count: 2, effects: [{ op: 'multiply', target: 'signal', amount: 'tier' }] }
      ]
    }
  ]
  d.loadouts = [
    { id: 'one', name: 'One', picks: { tray: ['red', 'blue'] } },
    { id: 'two', name: 'Two', picks: { tray: ['green'] } }
  ]
  d.active = 'one'
  d.bindings = {
    self: { left: 'signal' },
    other: { right: 'signal' },
    process: 'check',
    draw: 'difference==0'
  }
  d.score = 'signal-spent'
  d.settings.runs = 4
  const n = blankNumerical()
  n.inputs = [
    { id: 'left', name: 'Left', value: 1 },
    { id: 'right', name: 'Right', value: 1 }
  ]
  n.formulas = [{ id: 'net', name: 'Net', formula: 'left*2' }]
  n.processes = [
    {
      id: 'check',
      name: 'Check',
      locals: [{ id: 'difference', name: 'Difference', initial: 0 }],
      steps: [{ name: 'Compare', set: { difference: 'left-right' } }],
      until: 1,
      success: 'difference>0',
      maxIterations: 1
    }
  ]
  return { d, n }
}
describe('custom build resolution and enumeration', () => {
  it('starts empty, applies a stable priority and never infers a genre', () => {
    expect(analyzeBuild(blankBuild('Anything')).matrix).toEqual([])
    const { d } = fixture()
    const original = JSON.stringify(d)
    const r = new BuildKernel(d).resolve()
    expect(r).toMatchObject({
      spent: 3,
      score: 7,
      attributes: { signal: 10 },
      matches: [{ count: 2, tiers: [2] }]
    })
    expect(r.changes.map((t) => t.after)).toEqual([3, 5, 10])
    expect(JSON.stringify(d)).toBe(original)
    d.loadouts[0]!.picks.tray!.reverse()
    d.components[0]!.effects.push({ target: 'signal', op: 'percent', amount: 50, priority: 1 })
    d.components[1]!.effects.push({ target: 'signal', op: 'set', amount: 999, when: 'pieces>2' })
    expect(new BuildKernel(d).resolve().attributes.signal).toBe(15)
    d.synergies[0]!.stack = 'all'
    expect(new BuildKernel(d).resolve().attributes.signal).toBe(27)
    d.attributes[0]!.max = 20
    expect(new BuildKernel(d).resolve().changes.at(-1)).toMatchObject({
      kind: 'bound',
      before: 27,
      after: 20
    })
  })
  it('previews the first application with the exact attributes before the effect and keeps copies isolated', () => {
    const { d } = fixture()
    const observed: Readonly<Record<string, number>>[] = []
    const x = new BuildKernel(d).resolve(undefined, false, (_m, v) => observed.push(v))
    expect(observed.map((v) => [v.signal, v.matched, v.copies, v.tier])).toEqual([
      [2, 0, 1, 0],
      [3, 0, 1, 0],
      [5, 2, 0, 2]
    ])
    expect(x.attributes.signal).toBe(10)
    expect(x.changes).toHaveLength(0)
  })
  it('counts collection members independently from equipped effects and duplicates', () => {
    const { d } = fixture()
    d.loadouts[0]!.owned = ['red', 'blue']
    d.loadouts[0]!.picks.tray = ['red', 'red']
    d.components[0]!.limit = 2
    expect(new BuildKernel(d).resolve().matches[0]!.count).toBe(1)
    d.synergies[0]!.duplicates = true
    expect(new BuildKernel(d).resolve().matches[0]!.count).toBe(2)
    d.synergies[0]!.scope = 'collection'
    d.loadouts[0]!.picks.tray = ['green']
    expect(new BuildKernel(d).resolve()).toMatchObject({
      attributes: { signal: 10 },
      matches: [{ count: 2 }]
    })
  })
  it('detects missing prerequisites, conflicts, overspending and cyclic dependencies', () => {
    const { d } = fixture()
    d.budget = 2
    d.components[0]!.requires = ['green']
    d.components[1]!.excludes = ['red']
    const a = analyzeBuild(d)
    expect(a.active.issues.map((v) => v.code)).toEqual(['budget', 'requires', 'excludes'])
    expect(a.search).toMatchObject({ checked: 6, valid: 1, invalid: 5 })
    d.components[2]!.requires = ['red']
    expect(() => new BuildKernel(d)).toThrow(/cycle/)
  })
  it('searches unordered multisets, displays truncation and honors locked slots', () => {
    const { d } = fixture()
    d.slots[0]!.min = 0
    const first = searchBuilds(new BuildKernel(d))
    expect(first).toMatchObject({ checked: 7, truncated: false, valid: 7 })
    expect(first.best[0]!.score).toBe(7)
    d.settings.limit = 4
    expect(searchBuilds(new BuildKernel(d))).toMatchObject({ checked: 4, truncated: true })
    d.settings.locked = ['tray']
    expect(searchBuilds(new BuildKernel(d))).toMatchObject({ checked: 1, truncated: false })
    d.components[1]!.limit = 2
    d.settings.locked = []
    d.settings.limit = 8
    expect(searchBuilds(new BuildKernel(d))).toMatchObject({ checked: 8, truncated: false })
  })
  it('rejects unsupported documents, random deterministic effects, duplicate input targets and invalid numbers', () => {
    const { d } = fixture()
    for (const bad of [
      { genre: 'test' },
      { schema: 'numerical@1' },
      { active: 'absent' },
      { score: 'random()' },
      { score: 'pickrandom(1,2)' },
      { score: 'unbound' },
      { score: '1..2' },
      { score: 'normal(0,1)' },
      { budget: -4 },
      { bindings: { self: { left: 'signal' }, other: { left: 'signal' } } }
    ])
      expect(() => parseBuild({ ...d, ...bad })).toThrow()
    d.components[0]!.effects[0]!.amount = 'pow(10,999)'
    expect(() => new BuildKernel(d).resolve()).toThrow(/finite/)
  })
})
describe('mirrored process experiments', () => {
  it('uses the linked process, reverses seats and keeps draws separate', () => {
    const { d, n } = fixture()
    const first = analyzeBuild(d, { numerical: n })
    expect(first.matrix[0]).toMatchObject({ wins: 8, games: 8, rate: 1 })
    expect(first.matrix[1]).toMatchObject({ losses: 8, rate: 0 })
    expect(traceDuel(d, n, 'one', 'two').result.trace[0]!.values).toEqual({ difference: 5 })
    n.processes[0]!.steps[0]!.set.difference = 0
    expect(analyzeBuild(d, { numerical: n }).matrix[0]).toMatchObject({
      draws: 8,
      rate: 0,
      points: 0.5
    })
    n.processes[0]!.steps[0]!.set.difference = 1
    expect(analyzeBuild(d, { numerical: n }).matrix[0]!.rate).toBe(0.5)
    n.processes[0]!.steps[0]!.set.difference = 'random()-0.5'
    expect(analyzeBuild(d, { numerical: n })).toEqual(analyzeBuild(d, { numerical: n }))
    expect(analyzeBuild(d).matrix).toHaveLength(0)
    expect(analyzeBuild(d).findings).toContainEqual({ code: 'unlinked', id: 'check' })
    expect(selectLoadout(d).id).toBe('one')
    expect(parseBuild(buildSystemOutput(d, n).economyPayloadJson)).toEqual(d)
  })
  it('exposes read-only validation, search and trace via the same MCP operations', () => {
    const { d, n } = fixture()
    expect(economyOperation({ op: 'build_validate', buildDocument: {} }).reply.ok).toBe(false)
    expect(
      economyOperation({ op: 'build_run', buildDocument: d, numericalDocument: n }).reply
    ).toMatchObject({ result: { active: { score: 7 }, search: { checked: 6 } } })
    expect(
      economyOperation({ op: 'build_trace', row: 'one', column: 'two' }, undefined, n, d).reply
    ).toMatchObject({ trace: { result: { success: true } } })
  })
})

function scene() {
  const { d, n } = fixture()
  const m = createEmptyMxDocument()
  const bank = createMxNode('pool', 0, 0)
  bank.id = 'bank'
  m.nodes = [bank]
  const p = economyTemplate('empty')
  p.settings = { ...p.settings, ticks: 3, runs: 1, players: 2 }
  p.rules = [
    {
      id: 'settle',
      name: 'Settle',
      module: 'source',
      at: 0,
      postings: [{ resource: 'gold', amount: 'reward' }]
    }
  ]
  p.simulation = {
    schema: 'simulation@1',
    build: { players: ['one', 'two'] },
    outputs: { reward: 'net' },
    track: ['reward'],
    processes: [{ rule: 'settle', process: 'check', opponent: { owner: 'next', inputs: {} } }],
    mechanics: { module: 'sink', pools: { bank: 'gold' } }
  }
  return { d, n, m, p }
}
describe('end to end graph integration', () => {
  it('preserves all three existing nodes and sends only the linked loadout through its own text input', async () => {
    const { d, n, m, p } = scene()
    const graph = applyGraphEditOps(
      { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } } as GraphDocument,
      [
        {
          op: 'node_upsert',
          nodeId: 'mx',
          typeId: 'game.economy',
          params: { gameEconomyDiagramJson: JSON.stringify(m) }
        },
        {
          op: 'node_upsert',
          nodeId: 'num',
          typeId: 'game.numerical',
          params: { gameNumericalJson: n }
        },
        { op: 'node_upsert', nodeId: 'b', typeId: 'game.build', params: { gameBuildJson: d } },
        {
          op: 'node_upsert',
          nodeId: 'model',
          typeId: 'game.economyModel',
          params: { economyPlan: p }
        },
        { op: 'edge_add', from: 'mx', to: 'model' },
        { op: 'edge_add', from: 'num', to: 'model' },
        { op: 'edge_add', from: 'num', to: 'b' },
        { op: 'edge_add', from: 'b', to: 'model' }
      ]
    ).graph
    expect(graph.edges.map((v) => [v.sourcePort, v.targetPort])).toEqual([
      ['out-text', 'in'],
      ['out-text', 'in-numerical'],
      ['out-text', 'in-numerical'],
      ['out-text', 'in-build']
    ])
    const b = graph.nodes.find((q) => q.id === 'b')!
    const output = await executeGameBuildNode({
      document: graph,
      node: b,
      inputs: {}
    } as NodeExecuteContext)
    expect(parseBuild((output['out-text'] as { text: string }).text)).toEqual(d)
    const result = await executeGameEconomyModelNode({
      document: graph,
      node: graph.nodes.find((q) => q.id === 'model')!,
      inputs: {}
    } as NodeExecuteContext)
    const sample = JSON.parse((result['out-text'] as { text: string }).text).economy.sample
    expect(sample.simulation.sources).toEqual({
      mechanics: 'linked',
      numerical: 'linked',
      build: 'linked'
    })
    expect(sample.simulation.players.map((x: { loadout: string }) => x.loadout)).toEqual([
      'one',
      'two'
    ])
    expect(sample.balances[0].closing).toBe(20)
    expect(sample.metrics['mechanics.steps']).toBe(6)
    const changed = mergeSmartNodeParams(b, { 'gameBuildJson.attributes[0].value': 9 })
    expect(parseBuild(changed.gameBuildJson).attributes[0]!.value).toBe(9)
    expect(changed.gameBuildReport).toBe('')
    expect(() =>
      mergeSmartNodeParams(createNodeFromType('game.numerical', 0, 0), { gameBuildJson: d })
    ).toThrow()
  })
  it('explains actor inputs, validates conflicts and replays pinned snapshots', () => {
    const { d, n, m, p } = scene()
    p.simulation!.snapshot = { build: d, numerical: n, native: m }
    const sample = simulateEconomy(p)
    expect(sample.simulation?.sources.build).toBe('snapshot')
    expect(sample.balances[0]!.closing).toBe(20)
    expect(explainTransaction(p, '1').frame?.build).toMatchObject({
      own: 'one',
      other: 'two',
      inputs: { left: 10, right: 5 }
    })
    const altered = structuredClone(d)
    altered.attributes[0]!.value = 3
    expect(simulateEconomy(p, { build: altered }).balances[0]!.closing).toBe(24)
    expect(d.attributes[0]!.value).toBe(2)
    p.simulation!.inputs = { left: 0 }
    expect(() => simulateEconomy(p)).toThrow(/already bound/)
  })
})
describe('visual formula editing', () => {
  it.each([
    'a+(b*c)',
    'a>b?max(1,b):c',
    'if(a,2D6,random())',
    '[1,2,3][1]',
    '-2^3^4',
    '0.00000001+1',
    'a&&(b||c)'
  ])('preserves parser structure: %s', (text) => {
    const ast = parseMxExpression(text)!
    expect(parseMxExpression(formulaText(ast))).toEqual(ast)
  })
  it('matches the process random stream after locals, conditions, previous steps and simultaneous assignments', () => {
    const { n } = fixture()
    const p = n.processes[0]!
    p.locals = [
      { id: 'difference', name: 'Value', initial: 'random()' },
      { id: 'earlier', name: 'Other', initial: 2 }
    ]
    p.steps = [
      { name: 'First', set: { difference: 'difference+random()' } },
      {
        name: 'Next',
        when: 'random()>=0',
        set: { earlier: 'random()', difference: 'earlier+random()' }
      }
    ]
    const saved = sampleNumerical(n).results[0]!.sample
    const x = formulaPreview(n, undefined, p, undefined, 1, 'difference')
    expect(x.offset).toBe(4)
    const scope = Object.fromEntries(x.variables.map((v) => [v.id, v.value]))
    expect(scope.earlier).toBe(2)
    expect(inspectFormula('earlier+random()', scope, true, x.seed, x.offset).value).toBe(
      saved.values.difference
    )
    p.steps[1]!.when = 0
    expect(formulaPreview(n, undefined, p, undefined, 1, 'difference').inactive).toBe(true)
  })
  it('previews only executed branches and never mutates the parser cache', () => {
    const t = inspectFormula('left>0?left*3:right', { left: 2, right: 7 })
    expect(t.value).toBe(6)
    expect([...t.trace.values()]).not.toContain(7)
    const next = replaceTerm(t.root!, [1, 1], { t: 'num', v: 4 })
    expect(inspectFormula(formulaText(next), { left: 2, right: 7 }).value).toBe(8)
    expect(inspectFormula('left>0?left*3:right', { left: 2, right: 7 }).value).toBe(6)
    expect(inspectFormula('unknown+1', {}).error).toMatch(/unknown/)
    const { n } = fixture()
    const proc = n.processes[0]!
    expect(formulaScope(n, 0).map((q) => q.id)).toEqual(['left', 'right'])
    expect(formulaScope(n, undefined, proc, 0).map((q) => q.id)).not.toContain('difference')
    expect(formulaScope(n, undefined, proc, undefined, 0).at(-1)?.id).toBe('difference')
  })
})
