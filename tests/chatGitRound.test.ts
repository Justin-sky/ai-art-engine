import { expect, it } from 'vitest'
import type { ChatMsg } from '../src/renderer/src/composables/useChatHistory'
import { insertRoundChanges } from '../src/renderer/src/features/chat/gitRound'
import { beginRun } from '../src/renderer/src/features/chat/runActivity'

it('inserts late file lists after the matching reply and before the next task, exactly once', () => {
  const list: ChatMsg[] = []
  beginRun(list, 42, 'edit')
  list.push({ kind: 'assistant', text: 'done', final: true })
  beginRun(list, 51, 'follow up')
  const files = [
    { path: 'src/main.ts', hash: 'abc', additions: 2, deletions: 1, status: 'modified' as const }
  ]
  expect(insertRoundChanges(list, 42, files, 'main')).toBe(true)
  expect(list.map((m) => m.kind)).toEqual(['user', 'run', 'assistant', 'changes', 'user', 'run'])
  expect(list[3]).toMatchObject({ branch: 'main', files })
  expect(insertRoundChanges(list, 42, files, 'main')).toBe(false)
  expect(insertRoundChanges(list, 99, files, 'main')).toBe(false)
  expect(insertRoundChanges(list, 51, [], 'main')).toBe(false)
  expect(list).toHaveLength(6)
})
