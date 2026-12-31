/** Only a host reference and an immutable directory grant enter chat history.
 * A renderer cannot turn an arbitrary SSH URL into a writable workspace. */
export type SshAuth = 'agent' | 'key' | 'password'

export interface SshHostDraft {
  id?: string
  alias: string
  host: string
  port: number
  username: string
  auth: SshAuth
  identityFile?: string
  /** Write-only. Password or key passphrase, never returned to the renderer. */
  secret?: string
  clearSecret?: boolean
}

export interface SshHost extends Omit<SshHostDraft, 'secret' | 'clearSecret'> {
  id: string
  hasSecret: boolean
}

export interface SshDirectory {
  /** Unique even for differently cased paths or different permissions on the same host. */
  workspace: string
  hostId: string
  alias: string
  path: string
  writable: boolean
}

export interface SshFolderList {
  path: string
  folders: string[]
}

export interface SshCatalog {
  hosts: SshHost[]
  directories: SshDirectory[]
}

export type SshRequest =
  | { action: 'catalog' }
  | { action: 'import'; pickFile?: boolean }
  | { action: 'pick-key' }
  | { action: 'test' | 'save'; draft: SshHostDraft }
  | { action: 'delete'; hostId: string }
  | { action: 'browse'; hostId: string; path?: string }
  | { action: 'bind'; hostId: string; path: string; writable: boolean }

export interface SshResult extends Partial<SshCatalog> {
  error?: string
  cancelled?: boolean
  host?: SshHost
  imported?: SshHostDraft[]
  keyPath?: string
  folder?: SshFolderList
  directory?: SshDirectory
}

/** Include malformed references in this check so they cannot fall back to local paths. */
export function isSshWorkspace(value?: unknown): value is `ssh:${string}` {
  return typeof value === 'string' && /^ssh:/i.test(value.trim())
}

export function sshFolderLabel(dir: SshDirectory): string {
  return dir.alias + ' · ' + (dir.path.split('/').at(-1) || '/')
}
