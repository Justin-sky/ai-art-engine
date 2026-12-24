export const gameNativeActions = {
  unity: ['compile', 'editMode', 'playMode'],
  godot: ['import', 'exportDebug'],
  cocos: ['buildWeb'],
  unreal: ['validate']
} as const

export type GameNativeEngine = keyof typeof gameNativeActions
export type GameNativeAction = (typeof gameNativeActions)[GameNativeEngine][number]

export interface GameNativeTarget {
  workspace: string
  /** Workspace-relative project folder, "." for the root. */
  path: string
  engine: GameNativeEngine
}

export type GameNativeRequest = GameNativeTarget &
  (
    | { operation: 'inspect' | 'choose' }
    | { operation: 'run'; action: GameNativeAction; preset?: string }
  )

export interface GameNativeTests {
  total: number
  passed: number
  failed: number
  skipped: number
  failures: string[]
}

export interface GameNativeRun {
  id: string
  action: GameNativeAction
  status: 'running' | 'passed' | 'failed' | 'cancelled' | 'unverified'
  startedAt: number
  finishedAt?: number
  code?: number
  log: string
  reportDir: string
  reportUnsaved?: boolean
  locations: { path: string; line: number }[]
  tests?: GameNativeTests
  reason?:
    'emptySuite' | 'missingReport' | 'missingBuild' | 'projectOpen' | 'editorError' | 'missingLog'
}

export interface GameNativeStatus {
  editor?: string
  version?: string
  presets: string[]
  run?: GameNativeRun
}

export interface GameNativeJobRequest {
  id: string
  operation: 'status' | 'cancel' | 'reveal'
}
