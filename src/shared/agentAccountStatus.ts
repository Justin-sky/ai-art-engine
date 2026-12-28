// Gemini CLI can be inspected without being enabled as a workflow executor.
export const accountAgentIds = ['codex', 'claude', 'antigravity', 'gemini', 'opencode'] as const
export type AccountAgentId = (typeof accountAgentIds)[number]

/** The terminal lifecycle alone cannot establish account identity or authorization. */
export type AgentLoginResult = 'closed' | 'opened' | 'unavailable' | 'failed'

export interface AgentQuotaWindow {
  group?: string
  windowMinutes?: number
  /** Used percentage, 0–100. Count-only quotas do not imply a percentage. */
  usedPercent?: number
  remaining?: number
  /** Unix milliseconds, omitted when the window has not started. */
  resetsAt?: number
}

/** Display-only metadata. Never send credentials, account identifiers or raw CLI output. */
export interface AgentAccountStatus {
  id: AccountAgentId
  available: boolean
  version?: string
  transport?: 'cli' | 'acp'
  auth: 'signed-in' | 'signed-out' | 'unknown'
  plan?: string
  models: string[]
  quota: 'available' | 'unsupported' | 'ineligible' | 'unavailable' | 'timeout'
  windows: AgentQuotaWindow[]
  checkedAt: number
}
