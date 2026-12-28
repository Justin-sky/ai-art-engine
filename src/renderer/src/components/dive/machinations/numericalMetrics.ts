import type { MxCombatKernelResult } from '@shared/gameAssets/gameNumericalWorkbench'

/** The simulation encodes a loss as maxTurns + 1, outside the observed horizon. */
export function combatTurnSummary(
  result: Pick<MxCombatKernelResult, 'turnSeries' | 'ttkP10' | 'ttkP50' | 'ttkP90'>,
  missed: string
) {
  const limit = result.turnSeries.length
  const observed = (turn: number) => turn > 0 && turn <= limit
  const median = observed(result.ttkP50) ? result.ttkP50 : null
  const range = observed(result.ttkP10)
    ? ` (${result.ttkP10}–${observed(result.ttkP90) ? result.ttkP90 : missed})`
    : ''
  return {
    median,
    label: median == null ? missed : String(median) + range,
    shortLabel: median == null ? missed : `${median}T`
  }
}
