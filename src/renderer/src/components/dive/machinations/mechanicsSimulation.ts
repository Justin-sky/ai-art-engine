import type { GraphNodeParams } from '@shared/graph/types'
import {
  resolveGameSimulationSettings,
  type GameSimulationSettings
} from '@shared/gameAssets/gameSimulationSettings'
import {
  createMxFromTemplate,
  normalizeMxDocument,
  runMxSimulation,
  type MxDocument
} from '@shared/gameAssets/machinationsV2'
import type { MxStudioStore } from './mxStudioStore'

export function readMechanicsDocument(params: GraphNodeParams): MxDocument {
  const raw = params.gameEconomyDiagramJson?.trim()
  const doc = raw
    ? normalizeMxDocument(JSON.parse(raw))
    : createMxFromTemplate(params.gameEconomyPreset ?? 'roguelike_run')
  Object.assign(doc.settings, resolveGameSimulationSettings(params, doc.settings))
  return doc
}

type SimulationKey = keyof GameSimulationSettings

export function normalizeSimulationInput(key: SimulationKey, raw: number, current: number): number {
  if (!Number.isFinite(raw)) return current
  return key === 'seed' ? Math.floor(raw) : Math.min(500, Math.max(1, Math.round(raw)))
}

/** Mirror sidebar edits without normalizing away any extra diagram metadata. */
export function simulationParamPatch(
  params: GraphNodeParams,
  key: SimulationKey,
  next: number
): Partial<GraphNodeParams> {
  const fields = {
    steps: 'gameEconomySteps',
    runs: 'gameEconomyMonteCarloRuns',
    seed: 'gameEconomySeed'
  }
  const patch: Partial<GraphNodeParams> = { [fields[key]]: next }
  const raw = params.gameEconomyDiagramJson?.trim()
  // An explicit 20 must survive the legacy duration fallback on template nodes.
  if (!raw && !(key === 'steps' && next === 20)) return patch
  try {
    const doc = raw ? JSON.parse(raw) : readMechanicsDocument(params)
    if (Array.isArray(doc?.nodes)) {
      doc.settings = { ...doc.settings, [key]: next }
      patch.gameEconomyDiagramJson = JSON.stringify(doc)
    }
  } catch {
    // Let the diagram editor report malformed input. Never reset it from the sidebar.
  }
  return patch
}

/** Commit on blur/Enter so typing 100 never runs three increasingly large forecasts. */
export function commitSimulationSetting(
  store: MxStudioStore,
  key: SimulationKey,
  input: HTMLInputElement
): void {
  const raw = input.valueAsNumber
  const current = store.doc.value.settings[key]
  const next = normalizeSimulationInput(key, raw, current)
  input.value = String(next)
  if (next === current) return
  store.mutate((doc) => {
    doc.settings[key] = next
  }, key)
  store.forecast.value = null
  if (key === 'runs') {
    store.forecastRuns.value = next
    return
  }
  const run = store.activeRun.value
  if (store.mode.value === 'scenarios') {
    store.runAllScenariosCompare()
  } else if (run) {
    // Keep the selected run and seed stable while varying the simulation horizon.
    const updated = runMxSimulation(store.doc.value, {
      seed: key === 'seed' ? next : run.seed,
      scenarioId: run.scenarioId,
      name: run.name
    })
    updated.id = run.id
    store.runs.value = store.runs.value.map((r) => (r.id === run.id ? updated : r))
    store.playStep.value = updated.stepsRun
  } else {
    store.resetPlayback()
  }
}
