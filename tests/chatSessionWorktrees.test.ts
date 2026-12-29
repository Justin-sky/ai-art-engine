import { describe, expect, it, vi } from 'vitest'
import type { SessionWorktreeInput, SessionWorktreeState } from '../src/shared/sessionWorktree'
import {
  canMergeWorktree,
  createSessionWorktrees,
  editorWorktreePath
} from '../src/renderer/src/features/chat/sessionWorktrees'

const source = '/project'
const owner = { workspace: source, sessionId: 'a' }
const isolated: SessionWorktreeState = {
  source,
  status: 'isolated',
  workspace: '/trees/a',
  files: ['src/a.ts'],
  conflicts: [],
  revision: 'before'
}

describe('chat worktree state', () => {
  it('maps a preview opened before isolation to its own writable checkout', () => {
    const path = (file: string) => editorWorktreePath(file, 'D:/Repo', 'C:/Trees/A')
    expect(path('d:\\repo\\src\\File.ts')).toBe('C:/Trees/A/src/File.ts')
    expect(path('C:/Trees/A/src/File.ts')).toBe('C:/Trees/A/src/File.ts')
    expect(path('D:/Repo-copy/code.ts')).toBeUndefined()
    expect(path('C:/Trees/B/src/File.ts')).toBeUndefined()
    expect(path('D:/Repo/../other/code.ts')).toBeUndefined()
    expect(path('D:/Repo/.git/config')).toBeUndefined()
  })

  it('orders late status checks and task preparation only for their own session and project', async () => {
    const { promise, resolve } = Promise.withResolvers<SessionWorktreeState>()
    const invoke = vi.fn(async (input: SessionWorktreeInput) => {
      if (input.action === 'status') return promise
      return { ...isolated, source: input.workspace, workspace: '/trees/' + input.sessionId }
    })
    const trees = createSessionWorktrees(invoke)
    const restored = trees.request({ ...owner, action: 'status' })
    const prepared = trees.request({ ...owner, action: 'prepare' })
    await trees.request({ ...owner, sessionId: 'b', action: 'prepare' })
    await trees.request({ ...owner, workspace: '/other', action: 'prepare' })
    expect(trees.busy(owner.sessionId, source)).toBe(true)
    expect(invoke).toHaveBeenCalledTimes(3)
    expect(trees.state('b', source)?.workspace).toBe('/trees/b')
    expect(trees.state('a', '/other')?.source).toBe('/other')
    resolve({ status: 'ready', source, workspace: source, files: [], conflicts: [] })
    await Promise.all([restored, prepared])
    expect(trees.state('a', source)).toEqual(isolated)
    expect(trees.busy('a', source)).toBe(false)
  })

  it('keeps previews in their checkout after an outdated merge or a disconnected bridge', async () => {
    const invoke = vi
      .fn<Parameters<typeof createSessionWorktrees>[0]>()
      .mockResolvedValueOnce(isolated)
      .mockResolvedValueOnce({
        status: 'error',
        source,
        workspace: source,
        message: 'outdated',
        files: [],
        conflicts: []
      })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ...isolated, revision: 'after' })
    const trees = createSessionWorktrees(invoke)
    const preview = await trees.request({ ...owner, action: 'preview' })
    const merged = await trees.request({ ...owner, action: 'merge', revision: preview.revision })
    expect(merged.workspace).toBe(isolated.workspace)
    expect(canMergeWorktree(merged, false)).toBe(false)
    const failed = await trees.request({ ...owner, action: 'preview' })
    expect(failed.workspace).toBe(isolated.workspace)
    expect(failed.message).toBe('offline')
    const latest = await trees.request({ ...owner, action: 'preview' })
    expect(latest.revision).toBe('after')
    expect(canMergeWorktree(latest, false)).toBe(true)
  })

  it('only enables merge for a current, non-empty, conflict-free preview while idle', () => {
    expect(canMergeWorktree(isolated, false)).toBe(true)
    expect(canMergeWorktree(isolated, true)).toBe(false)
    for (const change of [
      { status: 'conflict' },
      { status: 'error' },
      { status: 'merged' },
      { status: 'ready' },
      { status: 'local' },
      { conflicts: ['src/a.ts'] },
      { files: [] },
      { revision: undefined },
      { workspace: source }
    ] satisfies Partial<SessionWorktreeState>[]) {
      expect(canMergeWorktree({ ...isolated, ...change }, false)).toBe(false)
    }
  })
})
