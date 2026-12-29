import { shallowReactive } from 'vue'
import { isSafeRelativePath } from '@shared/git'
import type { SessionWorktreeInput, SessionWorktreeState } from '@shared/sessionWorktree'
import { fileKey } from './previewTabs'

type Invoke = (input: SessionWorktreeInput) => Promise<SessionWorktreeState>

// Keep project identity separate from the transient directory used by tools and previews.
// Serializing requests for one session prevents a late status response from undoing a
// prepare/merge. Other sessions still run in parallel, including in the same project.
export function createSessionWorktrees(invoke: Invoke) {
  const entries = shallowReactive(new Map<string, SessionWorktreeState>())
  const pending = shallowReactive(new Map<string, Promise<SessionWorktreeState>>())
  const key = (id: string, root: string) => JSON.stringify([id, root])
  const state = (id: string, root: string) => entries.get(key(id, root))
  const busy = (id: string, root: string) => pending.has(key(id, root))

  function request(input: SessionWorktreeInput): Promise<SessionWorktreeState> {
    const owner = key(input.sessionId, input.workspace)
    const next = Promise.resolve(pending.get(owner)).then(async () => {
      let result: SessionWorktreeState
      try {
        result = await invoke(input)
      } catch (err) {
        result = {
          status: 'error',
          source: input.workspace,
          workspace: '',
          message: err instanceof Error ? err.message : String(err),
          files: [],
          conflicts: []
        }
      }
      if (result.status === 'error') {
        // A failed preview must never send a file action back to the source checkout.
        const previous = entries.get(owner)
        if (previous?.workspace && previous.workspace !== previous.source)
          result = { ...result, workspace: previous.workspace }
      }
      entries.set(owner, result)
      if (pending.get(owner) === next) pending.delete(owner)
      return result
    })
    pending.set(owner, next)
    return next
  }

  return { state, busy, request }
}

export function canMergeWorktree(tree: SessionWorktreeState, busy: boolean): boolean {
  return (
    !busy &&
    tree.status === 'isolated' &&
    !!tree.workspace &&
    tree.workspace !== tree.source &&
    !!tree.revision &&
    tree.files.length > 0 &&
    tree.conflicts.length === 0
  )
}

/** A preview opened before prepare contains an absolute path in the original checkout.
 * Resolve it relative to this project before a writable editor gets the file. */
export function editorWorktreePath(path: string, source: string, workspace: string) {
  const normalized = path.replace(/\\/g, '/')
  for (const root of [workspace, source]) {
    const prefix = fileKey({ path: '', workspace: root })
    if (!prefix || !fileKey({ path: normalized }).startsWith(prefix)) continue
    const relative = normalized.slice(prefix.length)
    if (
      isSafeRelativePath(relative) &&
      !relative.split('/').some((part) => part.toLowerCase() === '.git')
    )
      return workspace.replace(/[\\/]+$/, '') + '/' + relative
  }
  return undefined
}
