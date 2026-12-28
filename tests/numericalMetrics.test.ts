import { expect, it } from 'vitest'
import { createMxWorkbenchPreset, runMxCombatKernelSimulation } from '../src/shared/gameAssets'
import { combatTurnSummary } from '../src/renderer/src/components/dive/machinations/numericalMetrics'

it('keeps failed encounters out of the displayed median and baseline deltas', () => {
  const cfg = createMxWorkbenchPreset('slay_the_spire_dbg').combatKernel
  const result = runMxCombatKernelSimulation({ ...cfg, maxTurns: 10, enemyHp: 999999 })
  expect(result.winRatePct).toBe(0)
  expect(combatTurnSummary(result, 'No kill')).toEqual({
    median: null,
    label: 'No kill',
    shortLabel: 'No kill'
  })
  const mixed = { ...result, ttkP10: 6, ttkP50: 7, ttkP90: 11 }
  expect(combatTurnSummary(mixed, 'No kill').label).toBe('7 (6–No kill)')
  expect(combatTurnSummary({ ...mixed, ttkP90: 10 }, 'No kill').label).toBe('7 (6–10)')
})
