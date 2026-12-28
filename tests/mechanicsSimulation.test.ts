import { describe, expect, it } from 'vitest'
import { createMxStudioStore } from '../src/renderer/src/components/dive/machinations/mxStudioStore'
import {
  commitSimulationSetting,
  readMechanicsDocument,
  simulationParamPatch
} from '../src/renderer/src/components/dive/machinations/mechanicsSimulation'

function input(value: number) {
  return { valueAsNumber: value, value: String(value) } as HTMLInputElement
}

describe('Mechanics studio simulation controls', () => {
  it('round-trips sidebar edits and preserves custom metadata and broken diagrams', () => {
    const params = { gameEconomySteps: 48 }
    const explicit = simulationParamPatch(params, 'steps', 20)
    expect(readMechanicsDocument({ ...params, ...explicit }).settings.steps).toBe(20)
    const doc = { ...readMechanicsDocument(params), extra: 'keep' }
    const patch = simulationParamPatch({ gameEconomyDiagramJson: JSON.stringify(doc) }, 'seed', 0)
    expect(patch.gameEconomySeed).toBe(0)
    expect(JSON.parse(patch.gameEconomyDiagramJson!)).toMatchObject({
      extra: 'keep',
      settings: { seed: 0 }
    })
    expect(simulationParamPatch({ gameEconomyDiagramJson: '{' }, 'runs', 32)).toEqual({
      gameEconomyMonteCarloRuns: 32
    })
  })

  it('matches graph overrides, preserves zero seeds and honors a custom duration under the legacy default', () => {
    const doc = readMechanicsDocument({ gameEconomyPreset: 'simple_faucet_sink' })
    doc.settings.steps = 83
    const restored = readMechanicsDocument({
      gameEconomyDiagramJson: JSON.stringify(doc),
      gameEconomySteps: 20,
      gameEconomySeed: 0,
      gameEconomyMonteCarloRuns: 3
    })
    expect(restored.settings).toMatchObject({ steps: 83, seed: 0, runs: 3 })
    expect(restored.nodes.map((n) => n.id)).toEqual(doc.nodes.map((n) => n.id))
  })

  it('updates the selected simulation in place and invalidates a previous forecast', () => {
    const store = createMxStudioStore(
      readMechanicsDocument({ gameEconomyPreset: 'simple_faucet_sink' })
    )
    store.playAgain()
    const id = store.activeRunId.value
    commitSimulationSetting(store, 'runs', input(2))
    expect(store.doc.value.settings.runs).toBe(2)
    store.runForecast()
    expect(store.forecast.value?.runs).toBe(2)
    commitSimulationSetting(store, 'seed', input(0))
    commitSimulationSetting(store, 'steps', input(16))
    expect(store.activeRun.value).toMatchObject({ id, seed: 0, stepsRequested: 16 })
    expect(store.forecast.value).toBeNull()
    expect(store.runs.value).toHaveLength(1)
    expect(store.playStep.value).toBe(16)
  })

  it('leaves an idle graph idle, restores empty fields and clamps counts', () => {
    const store = createMxStudioStore(readMechanicsDocument({ gameEconomySeed: 19 }))
    const empty = input(NaN)
    commitSimulationSetting(store, 'seed', empty)
    expect(empty.value).toBe('19')
    commitSimulationSetting(store, 'steps', input(900))
    commitSimulationSetting(store, 'runs', input(-2))
    expect(store.doc.value.settings).toMatchObject({ steps: 500, runs: 1, seed: 19 })
    expect(store.runs.value).toHaveLength(0)
  })

  it('uses the same seed and duration when comparing scenarios', () => {
    const store = createMxStudioStore(
      readMechanicsDocument({ gameEconomyPreset: 'simple_faucet_sink' })
    )
    store.enterScenariosMode()
    commitSimulationSetting(store, 'steps', input(42))
    commitSimulationSetting(store, 'seed', input(97))
    expect(store.runs.value.length).toBeGreaterThan(1)
    expect(store.runs.value.every((run) => run.stepsRequested === 42 && run.seed === 97)).toBe(true)
  })
})
