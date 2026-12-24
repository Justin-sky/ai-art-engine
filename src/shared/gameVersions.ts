import type { GamePlayJobSnapshot } from './gamePlayJob'

export interface GameVersion {
  id: string
  createdAt: string
  label: string
  status: 'checkpoint' | 'passed' | 'failed'
  /** A standalone HTML file is available only after a successful smoke test. */
  entry?: string
  files: number
  bytes: number
  report?: GamePlayJobSnapshot
}

export interface GameVersionChange {
  path: string
  kind: 'added' | 'modified' | 'deleted'
  beforeBytes: number
  afterBytes: number
  /** Bounded plain text hunk. Binary files have only the size and change type. */
  diff?: string
}

export interface GameVersionInput {
  workspace: string
  projectRelativeDir: string
  action: 'list' | 'checkpoint' | 'diff' | 'restore' | 'export'
  label?: string
  versionId?: string
  /** Compare versionId against compareTo, or the working tree if unspecified. */
  compareTo?: string
}

export interface GameVersionResult {
  projectRelativeDir: string
  versions: GameVersion[]
  /** Version backing dist/single.html. May differ from the last attempt or editable source. */
  currentId?: string
  changes?: GameVersionChange[]
  exported?: boolean
}
