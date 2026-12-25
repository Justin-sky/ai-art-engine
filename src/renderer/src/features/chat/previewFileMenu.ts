import type { HarnessFileEntry } from '@shared/ipc'

export type FileMenuTarget = HarnessFileEntry & { expanded?: boolean }

export function fileMenuActions(target: FileMenuTarget) {
  const folderAction = target.expanded ? 'collapse' : 'expand'
  return [
    target.isDirectory ? 'openFolder' : 'reveal',
    !target.path ? 'refresh' : target.isDirectory ? folderAction : 'preview',
    'copyAbsolute',
    'copyRelative'
  ] as const
}

/** Keep the original case and project path style when copying a tree entry. */
export function fileMenuPath(workspace: string, path: string, relative: boolean): string {
  if (relative) return path || '.'
  if (!path) return workspace
  const separator = workspace.includes('\\') ? '\\' : '/'
  return workspace.replace(/[/\\]+$/, '') + separator + path.replaceAll('/', separator)
}
