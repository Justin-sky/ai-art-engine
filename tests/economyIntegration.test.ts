import { describe, expect, it } from 'vitest'
import { computed } from 'vue'
import { createModelStore } from '../src/renderer/src/components/dive/machinations/economy/modelStore'
import { economyBrief } from '../src/shared/gameAssets/economy/brief'
import { createMxTemplate } from '../src/shared/gameAssets/machinationsV2'
import { unwrapEconomyBundleForNarrative } from '../src/shared/gameAssets/gameNumericalWorkbench'
import {
  createNodeFromType,
  executeGameEconomyNode,
  executeGameEconomyModelNode,
  executeGameNumericalNode,
  optimizeNovelChapterPassthroughEdges,
  applyGraphEditOps,
  getNodeType,
  type GraphDocument,
  type NodeExecuteContext
} from '../src/shared/graph'
import { economyTemplate } from '../src/shared/gameAssets/economy/templates'
import { nativePlan } from '../src/shared/gameAssets/economy/native'
import { parseEconomyModel } from '../src/shared/gameAssets/economy/node'
import { mergeSmartNodeParams } from '../src/shared/graph/smartPatch'
import { economyOperation } from '../src/shared/gameAssets/economy/operations'
import { experiment, simulateEconomy } from '../src/shared/gameAssets/economy/experiment'
import { sweep } from '../src/shared/gameAssets/economy/sweep'
import {
  boundaryPorts,
  connections,
  moduleFlows,
  valueBreakdown,
  journalCsv,
  traceEntries
} from '../src/shared/gameAssets/economy/analysis'

describe('economy reporting and MCP interface', () => {
  it('preserves a wired chapter source when independent models share the canvas', () => {
    const mech = createNodeFromType('game.economy', 0, 0)
    const other = createNodeFromType('game.economyModel', 0, 0)
    const chosen = createNodeFromType('game.economyModel', 0, 0)
    const chapters = [1, 2].map((i) => {
      const chapter = createNodeFromType('asset.novel', 200 * i, 0)
      chapter.params.novelCurrentChapter = i
      chapter.params.novelNodeMode = 'chapter'
      return chapter
    })
    const edge = (source: string, index: number) => ({
      id: source + '_' + index,
      source,
      sourcePort: 'out-text',
      target: chapters[index]!.id,
      targetPort: 'in-economy'
    })
    for (const upstream of [mech, chosen]) {
      const edges = optimizeNovelChapterPassthroughEdges(
        [other, mech, chosen, ...chapters],
        [edge(upstream.id, 0), edge(upstream.id, 1)]
      )
      expect(edges.filter((e) => e.targetPort === 'in-economy').map((e) => e.source)).toEqual([
        upstream.id,
        chapters[0]!.id
      ])
    }
    const separate = optimizeNovelChapterPassthroughEdges(
      [mech, chosen, ...chapters],
      [edge(mech.id, 0), edge(chosen.id, 1)]
    )
    expect(separate.filter((e) => e.targetPort === 'in-economy').map((e) => e.source)).toEqual([
      mech.id,
      chosen.id
    ])
    expect(optimizeNovelChapterPassthroughEdges([other, ...chapters], [])).toEqual([])
  })
  it('passes connected model balances through numerical output without applying an implicit multiplier', async () => {
    const p = economyTemplate('factory')
    const text = JSON.stringify({ kind: 'economy_model_bundle', plan: p, economy: experiment(p) })
    const run = async (connected: boolean) => {
      const node = createNodeFromType('game.numerical', 0, 0)
      node.params.gameEconomyMonteCarloRuns = 5
      const out = await executeGameNumericalNode({
        node,
        inputs: connected ? { 'in-economy': [{ kind: 'text', text }] } : {},
        abortSignal: new AbortController().signal
      } as unknown as NodeExecuteContext)
      return (out['out-text'] as { text: string }).text
    }
    const standalone = JSON.parse(await run(false))
    const raw = await run(true)
    const linked = JSON.parse(raw)
    expect(standalone.economyModelBrief).toBeUndefined()
    expect(linked.economyModelBrief).toMatch(/\[cash\].+275/)
    expect(linked.forecast).toBeUndefined()
    expect(linked.kind).toBe('numerical_bundle')
    expect(linked.document.schema).toBe('numerical@1')
    expect(linked.document).not.toHaveProperty('workbench')
    expect(linked.sample).toEqual(standalone.sample)
    expect(unwrapEconomyBundleForNarrative(raw)).toContain('[cash]')
  })
  it('isolates editor history, normal save echoes and external reloads from mechanics', () => {
    const doc = createMxTemplate('simple_faucet_sink')
    const original = JSON.stringify(doc)
    const writes: string[] = []
    const native = computed(() => doc)
    const a = createModelStore('', native, (p) => writes.push(p ? JSON.stringify(p) : ''))
    const b = createModelStore('', native, () => {
      throw new Error('unrelated store')
    })
    const factory = economyTemplate('factory')
    a.update(factory)
    a.hydrate(writes.at(-1)!)
    expect(a.canUndo.value).toBe(true)
    a.undo()
    expect(a.model.value).toBeUndefined()
    expect(a.canRedo.value).toBe(true)
    a.redo()
    expect(a.model.value).toEqual(factory)
    expect(b.model.value).toBeUndefined()
    expect(b.canUndo.value || b.canRedo.value).toBe(false)
    a.hydrate(JSON.stringify(economyTemplate('market')))
    expect(a.model.value?.id).toBe('market')
    expect(a.canUndo.value || a.canRedo.value).toBe(false)
    a.hydrate('{')
    expect(a.problem.value).toBeTruthy()
    expect(writes).toEqual([JSON.stringify(factory), '', JSON.stringify(factory)])
    expect(JSON.stringify(doc)).toBe(original)
  })
  it('rejects cross-type upserts before title, position, settings or topology change', () => {
    const graph = { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } } as GraphDocument
    const doc = createMxTemplate('simple_faucet_sink')
    const model = economyTemplate('factory')
    const original = applyGraphEditOps(graph, [
      {
        op: 'node_upsert',
        nodeId: 'legacy',
        typeId: 'game.economy',
        title: 'Play',
        params: { gameEconomyDiagramJson: JSON.stringify(doc) }
      },
      {
        op: 'node_upsert',
        nodeId: 'model',
        typeId: 'game.economyModel',
        title: 'Inventory',
        params: { economyPlan: model }
      }
    ]).graph
    const before = JSON.stringify(original.nodes)
    const edited = applyGraphEditOps(original, [
      {
        op: 'node_upsert',
        nodeId: 'legacy',
        typeId: 'game.economyModel',
        title: 'Replaced',
        x: 509,
        params: { economyPlan: model }
      },
      {
        op: 'node_upsert',
        nodeId: 'model',
        typeId: 'game.economy',
        title: 'Replaced',
        x: 4,
        params: { gameEconomyDiagramJson: JSON.stringify(doc) }
      }
    ])
    expect(edited.warnings.filter((w) => w.includes('distinct node ID'))).toHaveLength(2)
    expect(JSON.stringify(edited.graph.nodes)).toBe(before)
    const [legacy, modern] = original.nodes
    for (const mistyped of [
      model,
      JSON.stringify(model),
      { kind: 'economy_model_bundle', plan: model }
    ]) {
      expect(() => mergeSmartNodeParams(legacy!, { gameEconomyDiagramJson: mistyped })).toThrow(
        'game.economyModel'
      )
    }
    for (const key of ['diagram', 'machinations', 'gameEconomyDiagramJson', 'mxDocJson']) {
      expect(() => mergeSmartNodeParams(modern!, { [key]: doc })).toThrow('game.economy')
    }
    expect(JSON.stringify(original.nodes)).toBe(before)
  })
  it('supplies unit-labelled balances to downstream narrative nodes', () => {
    const plan = economyTemplate('factory')
    const doc = createMxTemplate('roguelike_run')
    doc.economy = plan
    const bundle = JSON.stringify({
      kind: 'machinations_economy_bundle',
      document: doc,
      economy: experiment(plan)
    })
    expect(economyBrief({ ...doc })).toBe('')
    expect(economyBrief({ kind: 'machinations_economy_bundle', document: doc })).toBe('')
    for (const unwrap of [unwrapEconomyBundleForNarrative]) {
      const published = unwrap(bundle)
      expect(published).toContain(plan.title)
      expect(published).toMatch(/\[cash\].+275/)
      expect(published).not.toContain('journal')
      const unpublished = unwrap(JSON.stringify(plan))
      expect(unpublished).toContain('[cash]')
      expect(unpublished).not.toContain('275')
      expect(unwrap(JSON.stringify(doc))).not.toContain('[cash]')
    }
  })
  it('shows eligibility reads without charging inventory or duplicating state updates', () => {
    const plan = economyTemplate('factory')
    plan.rules[0]!.when = 'batches>=0 && cash>=0'
    expect(connections(plan, 'root', 'cash')).toContainEqual({
      from: 'store',
      to: 'mine',
      signals: [{ key: 'cash', kind: 'resource' }]
    })
    expect(boundaryPorts(plan, 'mine')).toContainEqual({
      key: 'batches',
      kind: 'attribute',
      direction: 'in'
    })
    expect(boundaryPorts(plan, 'factory')).toContainEqual({
      key: 'batches',
      kind: 'attribute',
      direction: 'out'
    })
    const sample = simulateEconomy(plan)
    expect(sample.balances.find((b) => b.resource === 'cash')).toMatchObject({
      consumed: 0,
      closing: 275
    })
  })
  it('exports the source without a simulation and fetches a single trace regardless of the batch size', () => {
    const plan = economyTemplate('factory')
    plan.settings.ticks = 200
    plan.settings.runs = 5000
    const args = { economyPlan: plan }
    const doc = economyOperation({
      ...args,
      op: 'economy_export',
      economyFormat: 'plan_json'
    }).reply
    expect(JSON.parse(String(doc.content))).toEqual(plan)
    const page = economyOperation({ ...args, op: 'economy_trace', limit: 1 }).reply
    expect(page.entries).toHaveLength(1)
    expect(() => economyOperation({ ...args, op: 'economy_run' })).toThrow(
      'Interactive request too large'
    )
  })
  it('switches between explicit overview links and complete dependencies without changing settlement', () => {
    const p = economyTemplate('factory')
    const original = simulateEconomy(p)
    p.overview = [
      { from: 'mine', to: 'factory', keys: ['ore'], kind: 'resource', label: 'Raw materials' }
    ]
    expect(connections(p, 'root')).toHaveLength(1)
    expect(connections(p, 'root', undefined, true)).toHaveLength(2)
    expect(connections(p, 'root', 'part')[0]!.from).toBe('factory')
    expect(simulateEconomy(p)).toEqual(original)
  })
  it('presents only external ports while a subsystem is folded', () => {
    const p = economyTemplate('factory')
    const boundary = boundaryPorts(p, 'factory')
    expect(boundary.find((x) => x.key === 'ore')?.direction).toBe('in')
    expect(boundary.some((x) => x.key === 'ingot')).toBe(false)
    expect(boundary.some((x) => x.key === 'smelted')).toBe(false)
    expect(connections(p, 'root', 'part')).toEqual([
      { from: 'factory', to: 'store', signals: [{ kind: 'resource', key: 'part' }] }
    ])
    const result = simulateEconomy(p)
    const flows = moduleFlows(p, result, 'factory')
    expect(flows.find((r) => r.resource === 'ingot')).toMatchObject({
      issued: 22,
      consumed: 22,
      closing: 0
    })
    expect(moduleFlows(p, result, 'root').find((r) => r.resource === 'cash')?.issued).toBe(275)
  })
  it('groups money only by user-defined valuation basis and quotes spreadsheet formulas', () => {
    const p = economyTemplate('factory')
    Object.assign(p.resources[0]!, { price: { basis: 'USD', value: 1 }, name: '=bad,"item"' })
    p.resources[1]!.price = { basis: 'coins', value: 10 }
    const sample = simulateEconomy(p)
    const audit = valueBreakdown(p, sample)
    expect(audit.unpriced).toEqual(['part', 'cash'])
    expect(audit.totals.map((x) => x.issued)).toEqual([33, 220])
    expect(journalCsv(p, sample)).toContain('"\'=bad,""item"""')
    const trace = traceEntries(p, sample, { resource: 'part', module: 'store', related: true })
    expect(trace).toHaveLength(22)
    expect(trace[1]!.resource).toBe('cash')
  })
  it('samples real end-of-step balances even with zero audit rows and scans against paired seeds', () => {
    const p = economyTemplate('factory')
    const result = experiment(p, { limit: 0 })
    expect(result.sample.journal).toHaveLength(0)
    expect(result.timeline?.steps[0]).toBe(0)
    expect(result.timeline?.values[6]?.mean).toBe(25)
    expect(result.timeline?.values.at(-1)?.p50).toEqual(result.resources.cash!.closing.p50)
    const test = sweep(p, {
      key: 'unitPrice',
      values: [10, 20, 30],
      target: { kind: 'balance', key: 'cash', goal: 220 }
    })
    expect(test.closest).toEqual({ value: 20, error: 0, mean: 220 })
    expect(p.params.find((t) => t.key === 'unitPrice')!.value).toBe(25)
  })
  it('defaults to pure requests without a project, validates imports and returns paginated entries', () => {
    const query = { economyTemplate: 'defense', scenarioId: 'replay' }
    expect(economyOperation({ ...query, op: 'economy_attach' }).reply.applied).toBe(false)
    expect(
      economyOperation({ op: 'economy_validate', economyPlan: { schema: 'bad' } }).reply.ok
    ).toBe(false)
    const data = economyOperation({
      ...query,
      op: 'economy_trace',
      resourceId: 'flowers',
      offset: 2,
      limit: 2
    }).reply
    expect(data.total).toBe(6)
    expect(data.entries).toMatchObject([{ delta: 5 }, { delta: 5 }])
    const op = economyOperation({ ...query, op: 'economy_run' }).reply
    expect(op.summary).toMatchObject({ scenario: 'replay', balanced: true })
    expect(economyOperation({ ...query, op: 'economy_export' }).reply.content).toContain('flowers')
    expect(
      economyOperation({ ...query, op: 'economy_compare', scenarioIds: ['baseline', 'pack'] }).reply
        .comparisons
    ).toHaveLength(2)
  })
  it('keeps mechanics simulation primary even if an mx@2 import carries an economic model', async () => {
    const doc = createMxTemplate('simple_faucet_sink')
    doc.economy = economyTemplate('factory')
    const node = createNodeFromType('game.economy', 0, 0)
    node.params.gameEconomyDiagramJson = JSON.stringify(doc)
    node.params.gameEconomySteps = 8
    node.params.gameEconomyMonteCarloRuns = 2
    const out = await executeGameEconomyNode({
      node,
      inputs: {},
      abortSignal: new AbortController().signal
    } as unknown as NodeExecuteContext)
    const bundle = JSON.parse((out['out-text'] as { text: string }).text)
    expect(bundle.kind).toBe('machinations_economy_bundle')
    expect(bundle.economy).toBeUndefined()
    expect(bundle.play.stepsRun).toBeGreaterThan(0)
    expect(bundle.workbenchReport).toBeDefined()
    expect(bundle.document.economy).toEqual(doc.economy)
    expect(node.params.gameEconomyModelJson).toBeUndefined()
    expect(() => mergeSmartNodeParams(node, { gameEconomyModelJson: doc.economy })).toThrow(
      'game.economyModel'
    )
  })
  it('creates and connects separate mechanism, economy model and narrative nodes through graph_edit', () => {
    const graph = { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } } as GraphDocument
    const p = economyTemplate('factory')
    const edited = applyGraphEditOps(graph, [
      { op: 'node_upsert', nodeId: 'mech', typeId: 'game.economy' },
      {
        op: 'node_upsert',
        nodeId: 'model',
        typeId: 'game.economyModel',
        params: { gameEconomyModelJson: p }
      },
      { op: 'node_upsert', nodeId: 'design', typeId: 'asset.novel' },
      { op: 'edge_add', from: 'mech', to: 'model' },
      { op: 'edge_add', from: 'model', to: 'design' }
    ])
    expect(edited.graph.nodes.map((n) => n.typeId)).toEqual([
      'game.economy',
      'game.economyModel',
      'asset.novel'
    ])
    expect(edited.graph.edges.map((e) => [e.sourcePort, e.targetPort])).toEqual([
      ['out-text', 'in'],
      ['out-text', 'in-economy']
    ])
    const model = edited.graph.nodes.find((n) => n.id === 'model')!
    expect(parseEconomyModel(model.params.gameEconomyModelJson)).toEqual(p)
    expect(getNodeType('game.economy')?.label).toBe('游戏机制')
    expect(getNodeType('game.economyModel')?.label).toBe('经济模型')
    const revised = mergeSmartNodeParams(model, { 'gameEconomyModelJson.settings.seed': 94 })
    expect(parseEconomyModel(revised.gameEconomyModelJson).settings.seed).toBe(94)
    const preset = mergeSmartNodeParams(model, { preset: 'market' })
    expect(parseEconomyModel(preset.gameEconomyModelJson).id).toBe('market')
    expect(() => mergeSmartNodeParams(model, { gameEconomyDiagramJson: '{}' })).toThrow(
      'game.economy'
    )
    expect(model.params.gameEconomyDiagramJson).toBeUndefined()
  })
  it('only reads an upstream diagram for a native mapping and preserves the original', async () => {
    const doc = createMxTemplate('simple_faucet_sink')
    const plan = nativePlan(doc)
    plan.settings.runs = 1
    const node = createNodeFromType('game.economyModel', 0, 0)
    node.params.gameEconomyModelJson = JSON.stringify(plan)
    const run = (inputs: NodeExecuteContext['inputs']) =>
      executeGameEconomyModelNode({
        node,
        inputs,
        abortSignal: new AbortController().signal
      } as unknown as NodeExecuteContext)
    await expect(run({})).rejects.toThrow('linked mechanics')
    const payload = JSON.stringify({ kind: 'machinations_economy_bundle', document: doc })
    const out = await run({ in: [{ kind: 'text', text: payload }] })
    const bundle = JSON.parse((out['out-text'] as { text: string }).text)
    expect(bundle.plan).toEqual(plan)
    expect(bundle.economy.sample.balances).toEqual(simulateEconomy(plan, { native: doc }).balances)
    expect(node.params.gameEconomyDiagramJson).toBeUndefined()
  })
  it('ships the independent plan and results without a native workbench', async () => {
    const doc = createMxTemplate('roguelike_run')
    doc.economy = economyTemplate('defense')
    doc.economy.settings.scenario = 'growth'
    doc.economy.settings.seed = 0
    const node = createNodeFromType('game.economyModel', { x: 0, y: 0 })
    node.params.gameEconomyModelJson = JSON.stringify(doc.economy)
    const out = await executeGameEconomyModelNode({
      node,
      inputs: {},
      abortSignal: new AbortController().signal
    } as unknown as NodeExecuteContext)
    expect(out.out?.kind).toBe('image')
    const bundle = JSON.parse((out['out-text'] as { text: string }).text)
    expect(bundle.economy.scenario).toBe('growth')
    expect(bundle.economy.resources.flowers.issued.p50).toEqual(30)
    expect(bundle.economy.resources.flowers.closing.p50).toEqual(0)
    expect(bundle.forecast.sourceSinkRatio).toBeNull()
    expect(bundle.kind).toBe('economy_model_bundle')
    expect(bundle.document).toBeUndefined()
    expect(bundle.plan).toEqual(doc.economy)
    expect(parseEconomyModel(bundle)).toEqual(doc.economy)
    expect(unwrapEconomyBundleForNarrative(JSON.stringify(bundle))).toContain('[flowers]')
    expect(bundle.economy.seed).toBe(0)
    expect(bundle.economy.sample.balances).toEqual(simulateEconomy(doc.economy).balances)
  })
})
