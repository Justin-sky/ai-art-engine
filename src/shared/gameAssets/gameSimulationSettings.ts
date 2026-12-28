import type { GraphNodeParams } from '../graph/types'
import type { MxSettings } from './machinationsV2'

export type GameSimulationSettings = Pick<MxSettings, 'steps' | 'runs' | 'seed'>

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
