import type { GraphNodeParams } from '../graph/types'
import type { MxSettings, MxDocument } from './machinationsV2'

export type GameSimulationSettings = Pick<MxSettings, 'steps' | 'runs' | 'seed'>

/** The node field is authoritative. Older Studio bridge versions only wrote mxDocJson. */
export function readMxDiagramJson(
  params?: { gameEconomyDiagramJson?: unknown; mxDocJson?: unknown } | null
): string {
  for (const field of [params?.gameEconomyDiagramJson, params?.mxDocJson]) {
    if (typeof field === 'string' && field.trim()) return field.trim()
    if (field && typeof field === 'object' && !Array.isArray(field)) return JSON.stringify(field)
  }
  return ''
}

export function mxDocumentPatch(doc: MxDocument, serialized = JSON.stringify(doc)) {
  return {
    gameEconomyDiagramJson: serialized,
    gameEconomySteps: doc.settings.steps,
    gameEconomyMonteCarloRuns: doc.settings.runs,
    gameEconomySeed: doc.settings.seed
  }
}

/** The graph runner, canvas inspector and mechanics editor share the same limits.
 * Older nodes store 20 even when their template sets a different duration.
 * When the user edits the duration, write it into the diagram as well.
 */
export function resolveGameSimulationSettings(
  params: GraphNodeParams,
  settings?: Partial<GameSimulationSettings>
): GameSimulationSettings {
  const count = (n: number, fallback: number) =>
    Number.isFinite(n) ? Math.max(1, Math.min(500, Math.round(n))) : fallback
  const steps = Number(params.gameEconomySteps)
  const runs = Number(params.gameEconomyMonteCarloRuns ?? settings?.runs)
  const seed = Number(params.gameEconomySeed ?? settings?.seed)
  return {
    steps: count(steps > 0 && steps !== 20 ? steps : Number(settings?.steps), 20),
    runs: count(runs, 50),
    seed: Number.isFinite(seed) ? Math.floor(seed) : 2026
  }
}
