import { describe, it, expect } from 'vitest'
import { blankNumerical } from '../src/shared/gameAssets/simulation/numeric'
import { economyTemplate } from '../src/shared/gameAssets/economy/templates'
import { economyOperation } from '../src/shared/gameAssets/economy/operations'
import { createMxNode, createEmptyMxDocument } from '../src/shared/gameAssets/machinationsV2'
import {
  applyGraphEditOps,
  createNodeFromType,
  executeGameEconomyModelNode,
  executeGameNumericalNode,
  type GraphDocument,
  type NodeExecuteContext
} from '../src/shared/graph'
import { mergeSmartNodeParams } from '../src/shared/graph/smartPatch'

function fixture() {
  const d = blankNumerical()
  d.inputs.push({ id: 'size', name: 'Size', value: 2 })
  d.formulas.push({ id: 'total', name: 'Total', formula: 'size*2' })
  const p = economyTemplate('empty')
  p.settings.runs = 1
  p.params = [{ key: 'amount', name: 'Amount', value: 2, evidence: 'assumed' }]
  p.rules = [
    {
      id: 'add',
      name: 'Add',
      module: 'source',
      at: 0,
      postings: [{ resource: 'gold', amount: 'output' }]
    }
  ]
  p.simulation = {
    schema: 'simulation@1',
    inputs: { size: 'amount' },
    outputs: { output: 'total' },
    track: ['output']
  }
  const m = createEmptyMxDocument()
  const bank = createMxNode('pool', 0, 0)
  bank.id = 'bank'
  m.nodes = [bank]
  return { d, p, m }
}
describe('node and MCP routes', () => {
  it('keeps the three documents independent and uses the exact nodes linked to each input', async () => {
    const { d, p, m } = fixture()
    p.simulation!.mechanics = { module: 'sink', pools: { bank: 'gold' } }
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
          nodeId: 'n',
          typeId: 'game.numerical',
          params: { gameNumericalJson: d }
        },
        {
          op: 'node_upsert',
          nodeId: 'eco',
          typeId: 'game.economyModel',
          params: { economyPlan: p }
        },
        { op: 'edge_add', from: 'mx', to: 'eco' },
        { op: 'edge_add', from: 'n', to: 'eco' }
      ]
    ).graph
    expect(graph.edges.map((e) => [e.sourcePort, e.targetPort])).toEqual([
      ['out-text', 'in'],
      ['out-text', 'in-numerical']
    ])
    const n = graph.nodes.find((x) => x.id === 'n')!
    expect(n.params).not.toHaveProperty('gameNumericalPreset')
    expect(JSON.parse(n.params.gameNumericalJson!)).toEqual(d)
    const output = await executeGameEconomyModelNode({
      document: graph,
      node: graph.nodes.find((x) => x.id === 'eco'),
      inputs: {}
    } as NodeExecuteContext)
    const result = JSON.parse((output['out-text'] as { text: string }).text).economy.sample
    expect(result.simulation.sources).toEqual({ mechanics: 'linked', numerical: 'linked' })
    expect(result.balances[0].closing).toBe(4)
    expect(result.metrics['mechanics.steps']).toBe(p.settings.ticks)
    const changed = mergeSmartNodeParams(n, { 'gameNumericalJson.inputs[0].value': 7 })
    expect(JSON.parse(changed.gameNumericalJson!).inputs[0].value).toBe(7)
    expect(changed.gameNumericalReport).toBe('')
  })
  it('does not infer or adapt obsolete numerical formats', async () => {
    const n = createNodeFromType('game.numerical', 0, 0)
    expect(() => mergeSmartNodeParams(n, { preset: 'unsupported' })).toThrow()
    expect(() => mergeSmartNodeParams(n, { gameNumericalWorkbenchJson: '{}' })).toThrow()
    n.title = 'Genre keywords do not select numerical values'
    Object.assign(n.params, { gameNumericalPreset: 'unsupported' })
    await expect(
      executeGameNumericalNode({ node: n, inputs: {} } as NodeExecuteContext)
    ).rejects.toThrow('Unsupported')
  })
  it('validates live documents, runs a named sample and searches over linked metrics', () => {
    const { d, p } = fixture()
    expect(economyOperation({ op: 'economy_validate', economyPlan: p }).reply.ok).toBe(false)
    expect(
      economyOperation({ op: 'numerical_validate', numericalDocument: { schema: 'mx@2' } }).reply.ok
    ).toBe(false)
    expect(
      economyOperation({ op: 'numerical_run', numericalDocument: d, numericalInputs: { size: 5 } })
        .reply
    ).toMatchObject({ sample: { values: { total: 10 } } })
    expect(
      economyOperation({ op: 'economy_run', economyPlan: p, numericalDocument: d }).reply
    ).toMatchObject({ metrics: { 'stat.output': { mean: 4 } } })
    const search = {
      axes: [{ key: 'amount', values: [1, 2, 3] }],
      goals: [{ kind: 'balance', key: 'gold', target: 6 }]
    }
    expect(
      economyOperation({ op: 'economy_optimize', economyPlan: p, search }, undefined, d).reply
        .search
    ).toMatchObject({
      points: expect.arrayContaining([
        { loss: 0, feasible: true, params: { amount: 3 }, values: [6] }
      ])
    })
    p.simulation!.policies = [{ id: 'choice', mode: 'first', options: [{ rule: 'add', score: 1 }] }]
    expect(
      economyOperation(
        { op: 'economy_simulation_trace', economyPlan: p, eventKind: 'decision', owner: 1 },
        undefined,
        d
      ).reply
    ).toMatchObject({ total: 1, entries: [{ action: 'choice', transaction: '1' }] })
  })
})
