/** All file and project paths are slash-separated and relative to the chat workspace. */
export type GameWorkspaceKind =
  'studio' | 'unity' | 'godot' | 'cocos' | 'unreal' | 'phaser' | 'three' | 'html5' | 'folder'

export interface GameWorkspaceEntry {
  path: string
  modifiedAt: number
  size: number
  projectRelativeDir?: string
}

export interface GameWorkspaceProject {
  /** "." denotes a project located at the workspace root. */
  path: string
  kind: GameWorkspaceKind
  title?: string
  entry?: string
  buildable: boolean
}

export interface GameWorkspaceInfo {
  workspace: string
  kind: GameWorkspaceKind
  kinds: GameWorkspaceKind[]
  /** True only for the current Studio project, not arbitrary directories containing its files. */
  isStudio: boolean
  projects: GameWorkspaceProject[]
  entries: GameWorkspaceEntry[]
  documents: string[]
  assets?: string[]
  truncated: boolean
}

export interface GameWorkspaceFile {
  workspace: string
  path: string
}

export interface GameWorkspaceHtml {
  fingerprint: string
  /** Omitted when the client already holds the current file. */
  html?: string
}

export interface CreateGameWorkspaceInput {
  workspace: string
  mode: '2d' | '3d'
  title: string
}

export interface GameWorkspaceJobInput {
  workspace: string
  projectRelativeDir: string
  sessionId?: string
}
