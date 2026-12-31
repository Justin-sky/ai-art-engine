import type { Lang } from './contract'
import type { WorldConfig, WorldResult } from './worldTypes'
import { validateWorld, validateInputs } from './worldConfig'
import { WorldRuntime } from './worldRuntime'
import { runBattle } from './worldBattle'
import { runScenario } from './worldScenario'

export * from './worldTypes'
export { defaultWorld, validateWorld, worldInputs, worldLabel, worldRanges } from './worldConfig'

/** Run in memory. The result includes a tick-zero snapshot and a bounded event log. */
export function runWorld(
  config: WorldConfig,
  seed: number,
  inputs: Record<string, number>,
  lang: Lang,
  opponentInputs: Record<string, number> = {}
): WorldResult {
  validateWorld(config)
  validateInputs(config.kind, inputs)
  validateInputs(config.kind, opponentInputs)
  if (config.kind !== 'battle' && config.kind !== 'cards' && Object.keys(opponentInputs).length)
    throw new Error('Opponent inputs require a battle or card world')
  if (!Number.isSafeInteger(seed)) throw new Error('Invalid world seed')
  const world = new WorldRuntime(config, seed, inputs, lang, opponentInputs)
  if (config.kind === 'battle') runBattle(world)
  else runScenario(world)
  return world.result
}
