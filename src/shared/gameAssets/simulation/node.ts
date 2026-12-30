import type { GraphEdge, GraphNode, GraphNodeParams } from '../../graph/types'
import type { NumericalDocument } from './types'
import { blankNumerical, parseNumerical, ensure } from './numeric'

export function numericalFromParams(params: GraphNodeParams, title?: string): NumericalDocument {
  const raw = params.gameNumericalJson
  if (raw && (typeof raw !== 'string' || raw.trim())) return parseNumerical(raw)
  ensure(
    !('gameNumericalPreset' in params) &&
      !('gameNumericalWorkbenchJson' in params) &&
      !('gameNumericalSpecJson' in params),
    'Unsupported numerical document. Create a new numerical@1 document.'
  )
  return blankNumerical(title?.trim() || undefined)
}
export function numericalPatch(doc: NumericalDocument) {
  return {
    gameNumericalJson: JSON.stringify(doc),
    gameNumericalReport: '',
    text: '',
    previewRelativePath: '',
    generatedImages: [],
    imagePath: '',
    selectedImageId: ''
  }
}
export function linkedNumerical(
  target: string,
  edges: readonly GraphEdge[],
  lookup: (id: string) => GraphNode | null | undefined
) {
  for (const edge of edges) {
    if (
      edge.target !== target ||
      edge.targetPort !== 'in-numerical' ||
      (edge.sourcePort && edge.sourcePort !== 'out-text')
    )
      continue
    const source = lookup(edge.source)
    if (source?.typeId === 'game.numerical') return source
  }
  return undefined
}
export function numericalInput(source?: GraphNode) {
  return source?.typeId === 'game.numerical'
    ? numericalFromParams(source.params, source.title)
    : undefined
}
