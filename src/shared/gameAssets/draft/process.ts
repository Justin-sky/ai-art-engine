import { freeProcessInputs, processFields } from '../levels/processInputs'
import type { TrialProject } from '../levels/trials'
import type { Level } from '../levels/types'
import { ensure, type Values } from '../simulation/numeric'
import { dependencyKeys, processReferences } from '../simulation/probe'
import type { DraftSimulation } from './types'

/** Both the editor and simulation use the process's transitive dependencies.
 * Card effects add to the active build. Level fields may only replace free inputs. */
export function draftInputChoices(project: TrialProject, id: string) {
  const { numerical, build } = project
  const process = numerical.processes.find((v) => v.id === id)
  if (!process) return
  const referenced = dependencyKeys(numerical, processReferences(process))
  const free = new Set(freeProcessInputs(project, id).map((v) => v.id))
  const inputs = numerical.inputs.filter(
    (v) => referenced.has(v.id) && !Object.hasOwn(build?.bindings.other ?? {}, v.id)
  )
  return { process, inputs, level: inputs.filter((v) => free.has(v.id)) }
}

export function mappedTarget(
  { project, level }: { project: TrialProject; level: Level },
  mapping: DraftSimulation,
  runs: number
) {
  const { numerical } = project
  const choices = draftInputChoices(project, mapping.process)
  ensure(choices, 'Unknown draft process · ' + mapping.process)
  const { process } = choices
  const work =
    numerical.inputs.length +
    numerical.formulas.length +
    process.maxIterations *
      (1 + process.steps.reduce((n, step) => n + 1 + Object.keys(step.set).length, 0))
  ensure(work * runs <= 10_000_000, 'Draft process batch too large')
  const inputs = new Set(choices.inputs.map((v) => v.id))
  const free = new Set(choices.level.map((v) => v.id))
  for (const input of Object.values(mapping.inputs))
    ensure(inputs.has(input), 'Unknown, unused or opponent input · ' + input)
  const overrides: Values = Object.create(null)
  for (const field of processFields) {
    const input = mapping.level?.[field]
    if (!input) continue
    ensure(free.has(input), 'Unknown, unused or bound level input · ' + input)
    ensure(Number.isFinite(level[field]), 'Missing level field · ' + field)
    overrides[input] = level[field]!
  }
  const opponent =
    level.trial?.kind === 'duel'
      ? level.trial.opponent
      : project.economy.simulation?.build?.opponent
  return { ...mapping, overrides, opponent }
}
