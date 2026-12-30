import type { GraphNode, GraphNodeParams, GraphEdge } from '../../graph/types'
import type { NumericalDocument } from '../simulation/types'
import type { BuildDocument, BuildReport } from './types'
import { blankBuild, parseBuild } from './kernel'
import { analyzeBuild } from './analyze'

export function buildFromParams(params: GraphNodeParams, title?: string): BuildDocument {
  const raw = params.gameBuildJson
  return raw && (typeof raw !== 'string' || raw.trim())
    ? parseBuild(raw)
    : blankBuild(title?.trim() || undefined)
}
export function buildPatch(doc: BuildDocument) {
  return {
    gameBuildJson: JSON.stringify(doc),
    gameBuildReport: '',
    text: '',
    previewRelativePath: '',
    generatedImages: [],
    imagePath: '',
    selectedImageId: ''
  }
}
export function linkedBuild(
  target: string,
  edges: readonly GraphEdge[],
  lookup: (id: string) => GraphNode | null | undefined
) {
  for (const edge of edges) {
    if (
      edge.target !== target ||
      edge.targetPort !== 'in-build' ||
      (edge.sourcePort && edge.sourcePort !== 'out-text')
    )
      continue
    const source = lookup(edge.source)
    if (source?.typeId === 'game.build') return source
  }
  return undefined
}
export function buildInput(source?: GraphNode) {
  return source?.typeId === 'game.build' ? buildFromParams(source.params, source.title) : undefined
}

/** A compact preview of the active tiers and the real mirrored matchup matrix. */
function renderBuildPreview(b: BuildReport) {
  const width = 640,
    height = 360,
    data = new Uint8ClampedArray(width * height * 4)
  function rect(x: number, y: number, w: number, h: number, rgb: number[]) {
    for (let j = Math.round(y); j < Math.min(height, Math.round(y + h)); j++)
      for (let i = Math.round(x); i < Math.min(width, Math.round(x + w)); i++)
        data.set([...rgb, 255], (j * width + i) * 4)
  }
  rect(0, 0, width, height, [22, 27, 32])
  const rows = b.loadouts.filter((l) => !l.issues.length)
  const n = rows.length,
    size = 288 / Math.max(n, 1),
    gray = [49, 61, 70],
    teal = [53, 192, 174]
  const map = new Map(b.matrix.map((c) => [c.row + ':' + c.column, c.points]))
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const v = map.get(rows[i]!.id + ':' + rows[j]!.id)
      rect(
        320 + j * size,
        36 + i * size,
        size - 2,
        size - 2,
        v == null
          ? gray
          : v >= 0.5
            ? [50, 111 + 160 * (v - 0.5), 135 + 112 * (v - 0.5)]
            : [231 - 180 * v, 111, 85]
      )
    }
  const matches = b.active.matches
    .filter((m) => m.count)
    .sort((a, c) => c.tiers.length - a.tiers.length)
  const bars = matches.length
    ? matches.map((m) => m.count / (m.next ?? m.count))
    : rows.map((r) => Math.abs(r.score) / Math.max(1, ...rows.map((v) => Math.abs(v.score))))
  bars.slice(0, 12).forEach((v, i) => {
    rect(32, 41 + 24 * i, 248, 12, gray)
    rect(
      32,
      41 + 24 * i,
      248 * v,
      12,
      matches.length && !matches[i]?.tiers.length ? [101, 144, 210] : teal
    )
  })
  return { width, height, data }
}
export function buildSystemOutput(document: BuildDocument, numerical?: NumericalDocument) {
  const result = analyzeBuild(document, { numerical })
  const report = [
    document.title,
    result.active.name,
    document.components.length + ' ◇',
    result.active.matches.filter((m) => m.tiers.length).length +
      '/' +
      document.synergies.length +
      ' ✧',
    result.search?.valid + ' / ' + result.search?.checked + (result.search?.truncated ? '…' : ''),
    result.matrix.length / 2 + ' × ' + result.runs * 2,
    result.findings.length + ' ⚑'
  ].join(' · ')
  return {
    rendered: renderBuildPreview(result),
    report,
    steps: result.search?.checked ?? 1,
    seed: result.seed,
    runs: result.runs,
    economyPayloadJson: JSON.stringify({ kind: 'build_bundle', schemaVersion: 1, document, result })
  }
}
