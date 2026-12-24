import type { GamePlaytestPlan, GamePlaytestResult } from './gameRuntime'

/** Internal host API. Never forward unvalidated tool or renderer arguments, in
 * particular the provenance decision and the held-out seeds. */
export interface GameAgentPlayInput {
  html: string
  plan?: GamePlaytestPlan
  /** First seed is public. Later seeds are run separately and return only metrics. */
  seeds?: string[]
  /** Set only by the host after verifying the managed project or candidate. */
  trusted?: boolean
  screenshot?: boolean
  mode?: 'observe' | 'play' | 'test'
}

export interface GameAgentPlayRun extends GamePlaytestResult {
  input: 'observe' | 'browser' | 'bridge'
  logs: string[]
  diagnostics: string[]
  /** Simulation frame, or the number of browser animation frames observed. */
  frames: number
  collisions: { frame: number; a: string; b: string }[]
  durationMs: number
  heldOut: boolean
}

export interface GameAgentPlayReport {
  status: GamePlaytestResult['status'] | 'cancelled'
  deterministic: boolean
  errors: string[]
  runs: GameAgentPlayRun[]
  durationMs: number
  /** JPEG data URL of the first run's final game frame. */
  screenshot?: string
}
