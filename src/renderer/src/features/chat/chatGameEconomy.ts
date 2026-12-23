import type { AssetInfo } from '@shared/domain'
import type { GraphDocument } from '@shared/graph/types'
import {
  createMxFromTemplate,
  MX_TEMPLATES,
  mxSeriesFromRun,
  mxTrackedNodes,
  parseMxDocumentJson,
  runMxSimulation,
  type MxTemplateId
} from '@shared/gameAssets/machinationsV2'

export type EconomySource =
  | { kind: 'template'; template: MxTemplateId }
  | {
      kind: 'canvas'
      assetId: string
      nodeId: string
      name: string
      diagram: string
      template?: MxTemplateId
      steps?: number
      seed?: number
    }

export interface EconomyRequest {
  source: EconomySource
  steps: number
}

export function canvasEconomies(
  asset: Pick<AssetInfo, 'id' | 'name' | 'genParams'>,
  live: GraphDocument | null
): Extract<EconomySource, { kind: 'canvas' }>[] {
  const graph = live ?? (asset.genParams?.graphJson as GraphDocument | undefined)
  if (!Array.isArray(graph?.nodes)) return []
  return graph.nodes.flatMap((node) => {
    if (node?.typeId !== 'game.economy' || !node.params) return []
    const params = node.params
    if (params.gameEconomyDiagramJson != null && typeof params.gameEconomyDiagramJson !== 'string')
      return []
    const diagram = params.gameEconomyDiagramJson?.trim() ?? ''
    const template = MX_TEMPLATES.find((item) => item.id === params.gameEconomyPreset)?.id
    if (!diagram && !template) return []
    return [
      {
        kind: 'canvas' as const,
        assetId: asset.id,
        nodeId: node.id,
        name: `${asset.name} / ${node.title || node.id}`,
        diagram,
        template,
        steps: params.gameEconomySteps,
        seed: params.gameEconomySeed
      }
    ]
  })
}

function simulationDocument(source: EconomySource) {
  if (source.kind === 'canvas' && source.diagram) {
    // parseMxDocumentJson falls back to a template on invalid input. A canvas
    // result must never silently use demo data.
    const raw = JSON.parse(source.diagram)
    if (!Array.isArray(raw?.nodes) || !Array.isArray(raw?.edges)) throw new Error('BAD_DIAGRAM')
    const doc = parseMxDocumentJson(raw)
    if (!doc.nodes.length) throw new Error('EMPTY_DIAGRAM')
    return doc
  }
  if (!source.template) throw new Error('NO_TEMPLATE')
  return createMxFromTemplate(source.template)
}

export function simulateEconomy({ source, steps }: EconomyRequest) {
  const doc = simulationDocument(source)
  const run = runMxSimulation(doc, {
    steps,
    seed:
      source.kind === 'canvas' && Number.isFinite(source.seed) ? source.seed : doc.settings.seed,
    scenarioId: doc.activeScenarioId,
    skipTokenHistory: true
  })
  const tracked = mxTrackedNodes(doc)
  const nodes = tracked.length
    ? tracked
    : doc.nodes.filter((n) => n.kind === 'pool' || n.kind === 'register')
  const series = nodes.map((node) => {
    const values = mxSeriesFromRun(run, node.id)
    if (values.some((value) => !Number.isFinite(value))) throw new Error('NON_FINITE')
    return {
      id: node.id,
      label: node.label || node.id,
      start: values[0]!,
      end: values[values.length - 1]!,
      min: Math.min(...values),
      max: Math.max(...values),
      values
    }
  })
  const {
    stepsRequested,
    stepsRun,
    seed,
    ended,
    endReason,
    totalProduced,
    totalConsumed,
    scenarioId
  } = run
  return {
    stepsRequested,
    stepsRun,
    seed,
    ended,
    endReason,
    totalProduced,
    totalConsumed,
    scenarioId,
    series
  }
}

export type EconomyResult = ReturnType<typeof simulateEconomy>

/** Preserve the selected resource when limiting chat context for a large diagram. */
export function economyReport(source: EconomySource, result: EconomyResult, focus: number): string {
  const { series, endReason, ...stats } = result
  const selected = series[focus]
  const ordered = selected ? [selected, ...series.filter((s) => s !== selected)] : series
  return JSON.stringify({
    source:
      source.kind === 'template'
        ? source
        : {
            kind: 'canvas',
            assetId: source.assetId,
            nodeId: source.nodeId,
            name: source.name.slice(0, 150),
            preset: source.diagram ? undefined : source.template
          },
    ...stats,
    endReason: endReason?.slice(0, 200),
    resourceCount: series.length,
    resources: ordered.slice(0, 20).map(({ id, label, start, end, min, max }) => ({
      id: id.slice(0, 100),
      label: label.slice(0, 80),
      start,
      end,
      min,
      max
    }))
  })
}

export function chartPoints(row: EconomyResult['series'][number]): string {
  const range = row.max - row.min
  return row.values
    .map((value, i) => {
      const x = (100 * i) / Math.max(1, row.values.length - 1)
      const y = range ? 46 - ((value - row.min) / range) * 42 : 25
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')
}
