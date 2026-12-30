import { parseMxDocumentJson, type MxDocument } from '../machinationsV2'
import { readMxDiagramJson } from '../gameSimulationSettings'
import type { GraphNode, GraphNodeParams, GraphEdge } from '../../graph/types'
import type { EconomyPlan } from './model'
import { assertPlan } from './plan'

// A mechanics diagram is never a substitute for an independent economic model.
export function parseEconomyModel(value: unknown): EconomyPlan {
  const raw = typeof value === 'string' ? JSON.parse(value) : value
  const p =
    raw?.schema === 'economy@1'
      ? raw
      : raw?.kind === 'economy_model_bundle'
        ? raw.plan
        : raw?.schema === 'economy-project@1'
          ? raw.plan
          : undefined
  if (!p || p.schema !== 'economy@1') throw new Error('Expected an economy@1 model')
  assertPlan(p)
  return p
}

export function readEconomyModelJson(
  params?: Pick<GraphNodeParams, 'gameEconomyModelJson'>
): string {
  const raw: unknown = params?.gameEconomyModelJson
  return typeof raw === 'string'
    ? raw.trim()
    : raw && typeof raw === 'object'
      ? JSON.stringify(raw)
      : ''
}

export function economyModelPatch(plan: EconomyPlan | undefined) {
  return {
    gameEconomyModelJson: plan ? JSON.stringify(plan) : '',
    gameEconomyModelReport: '',
    previewRelativePath: '',
    text: '',
    selectedImageId: '',
    generatedImages: [],
    imagePath: ''
  }
}

/** Only read a mechanics node explicitly connected to this model's text port. */
export function linkedMechanics(
  target: string,
  edges: readonly GraphEdge[],
  lookup: (id: string) => GraphNode | null | undefined
): GraphNode | undefined {
  for (const edge of edges) {
    if (
      edge.target !== target ||
      (edge.targetPort && edge.targetPort !== 'in') ||
      (edge.sourcePort && edge.sourcePort !== 'out-text')
    )
      continue
    const source = lookup(edge.source)
    if (source?.typeId === 'game.economy') return source
  }
  return undefined
}

export function mechanicsInput(source?: GraphNode): MxDocument | undefined {
  if (source?.typeId !== 'game.economy') return undefined
  const diagram = readMxDiagramJson(source.params)
  const parsed = parseMxDocumentJson(
    diagram,
    source.params.gameEconomyPreset ?? 'roguelike_run',
    source.title
  )
  // Never re-use a data attachment on the source as the destination model.
  delete parsed.economy
  return parsed
}

export function mechanicsFromText(text: string): MxDocument | undefined {
  if (!text.includes('mx@2')) return undefined
  try {
    const data = JSON.parse(text)
    const doc = data?.kind === 'machinations_economy_bundle' ? data.document : data
    if (doc?.schema !== 'mx@2' || !Array.isArray(doc.nodes) || !Array.isArray(doc.edges))
      return undefined
    const parsed = parseMxDocumentJson(doc)
    delete parsed.economy
    return parsed
  } catch {
    return undefined
  }
}
