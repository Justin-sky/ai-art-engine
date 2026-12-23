import { describe, expect, it } from 'vitest'
import type { GraphDocument } from '../src/shared/graph/types'
import {
  MX_TEMPLATES,
  createMxFromTemplate,
  mxSeriesFromRun,
  runMxSimulation
} from '../src/shared/gameAssets/machinationsV2'
import {
  canvasEconomies,
  chartPoints,
  economyReport,
  simulateEconomy,
  type EconomySource
} from '../src/renderer/src/features/chat/chatGameEconomy'

const template = 'simple_faucet_sink' as const

describe('chat economy simulation', () => {
  it('runs the built-in model with its real seed, steps and snapshots', () => {
    const source = { kind: 'template' as const, template }
    const result = simulateEconomy({ source, steps: 16 })
    const reference = runMxSimulation(createMxFromTemplate(template), {
      steps: 16,
      seed: result.seed
    })
    expect(result.stepsRun).toBe(16)
    expect(result.totalProduced).toBe(reference.totalProduced)
    expect(result.totalConsumed).toBe(reference.totalConsumed)
    expect(result.series[0]?.values).toEqual(mxSeriesFromRun(reference, 'wallet'))
    expect(result.series[0]?.start).toBe(20)
    expect(JSON.parse(economyReport(source, result, 0)).source).toEqual(source)
  })

  it('can use every listed example', () => {
    for (const { id } of MX_TEMPLATES) {
      const result = simulateEconomy({ source: { kind: 'template', template: id }, steps: 2 })
      expect(result.stepsRun, id).toBeGreaterThan(0)
      expect(result.series.length, id).toBeGreaterThan(0)
    }
  })

  it('prefers live canvas values to the saved preset and ignores unrelated nodes', () => {
    const doc = createMxFromTemplate(template)
    doc.nodes.find((node) => node.id === 'wallet')!.initial = 123
    const diagram = JSON.stringify(doc)
    const node = {
      id: 'eco',
      title: 'Wallet',
      typeId: 'game.economy',
      params: { gameEconomyPreset: template }
    }
    const asset = { id: 'canvas1', name: 'Town', genParams: { graphJson: { nodes: [node] } } }
    const live = {
      nodes: [
        { ...node, typeId: 'asset.image' },
        {
          ...node,
          params: { gameEconomyDiagramJson: diagram, gameEconomySeed: 221, gameEconomySteps: 12 }
        }
      ],
      edges: []
    } as unknown as GraphDocument
    const [saved] = canvasEconomies(asset, null)
    expect(saved?.template).toBe(template)
    const sources = canvasEconomies(asset, live)
    expect(sources).toHaveLength(1)
    const source = sources[0]!
    expect(source.steps).toBe(12)
    const result = simulateEconomy({ source, steps: source.steps! })
    expect(result.series[0]?.start).toBe(123)
    expect(result.seed).toBe(221)
    expect(source.diagram).toBe(diagram)
    const report = JSON.parse(economyReport(source, result, 0))
    expect(report.source).toEqual({
      kind: 'canvas',
      assetId: 'canvas1',
      nodeId: 'eco',
      name: 'Town / Wallet'
    })
    expect(report.resources[0].values).toBeUndefined()
  })

  it('never substitutes example data for a broken canvas diagram', () => {
    const source: EconomySource = {
      kind: 'canvas',
      assetId: 'a',
      nodeId: 'b',
      name: 'Broken',
      template,
      diagram: '{}'
    }
    expect(() => simulateEconomy({ source, steps: 10 })).toThrow('BAD_DIAGRAM')
  })

  it('draws constant resources and keeps the selected resource in a compact prompt', () => {
    const source: EconomySource = { kind: 'template', template }
    const result = simulateEconomy({ source, steps: 4 })
    const row = { ...result.series[0]!, start: 4, min: 4, max: 4, end: 4, values: [4, 4] }
    expect(chartPoints(row)).toBe('0.00,25.00 100.00,25.00')
    result.series = Array.from({ length: 40 }, (_, i) => ({ ...row, id: String(i) }))
    const report = JSON.parse(economyReport(source, result, 39))
    expect(report.resources).toHaveLength(20)
    expect(report.resourceCount).toBe(40)
    expect(report.resources[0].id).toBe('39')
  })
})
