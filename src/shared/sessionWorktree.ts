/** Identity always uses the selected project, never a renderer-supplied checkout path. */
export interface SessionWorktreeInput {
  action: 'status' | 'prepare' | 'preview' | 'merge'
  workspace: string
  sessionId: string
  /** Required to merge exactly the snapshots inspected by preview. */
  revision?: string
}

export interface SessionWorktreeState {
  status: 'local' | 'ready' | 'isolated' | 'conflict' | 'merged' | 'error'
  source: string
  workspace: string
  files: string[]
  conflicts: string[]
  revision?: string
  message?: string
}
