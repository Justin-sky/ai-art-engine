import type { GameAgentPlayReport } from './gameAgentPlay'
import type { GamePlaytestPlan } from './gameRuntime'
import type { GameVersionChange } from './gameVersions'

export interface GameCandidatePatch {
  /** Relative to the managed game, for example src/main.js. */
  path: string
  content?: string
  base64?: string
  delete?: boolean
}

export interface GameCandidateInput {
  workspace: string
  projectRelativeDir: string
  action: 'start' | 'status' | 'read' | 'patch' | 'verify' | 'preview' | 'accept' | 'discard'
  candidateId?: string
  objective?: string
  /** Additional coverage. Existing project assertions always remain locked. */
  plan?: GamePlaytestPlan
  /** Optional host-owned user input replay, in addition to all locked tests. */
  recordedPlan?: GamePlaytestPlan
  files?: GameCandidatePatch[]
  path?: string
  /** Apply this delta against the baseline instead of the previous draft. */
  reset?: boolean
  /** For the explicit user acceptance path. Must match the previewed revision. */
  revision?: string
}

export interface GameCandidateAttempt {
  at: string
  revision: string
  status: 'passed' | 'failed'
  error?: string
  report?: GameAgentPlayReport
  additionalReport?: GameAgentPlayReport
  recordedPlan?: GamePlaytestPlan
  recordedReport?: GameAgentPlayReport
}

export interface GameCandidate {
  id: string
  projectRelativeDir: string
  objective: string
  createdAt: string
  updatedAt: string
  baselineId: string
  /** Updated whenever the candidate is edited or a new run starts. */
  revision: string
  status: 'draft' | 'verifying' | 'failed' | 'passed' | 'accepted' | 'discarded'
  plan: GamePlaytestPlan
  additionalPlan?: GamePlaytestPlan
  /** Newest first. Results of a previous revision are historical only. */
  attempts: GameCandidateAttempt[]
  error?: string
  versionId?: string
}

export interface GameCandidateResult {
  candidate?: GameCandidate
  changes?: GameVersionChange[]
  /** Only the exact preview of the current successful verification. */
  html?: string
  content?: string
  files?: string[]
  versionId?: string
}
