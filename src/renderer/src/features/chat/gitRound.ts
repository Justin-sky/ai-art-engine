import type { GitChangeFile } from '@shared/git'
import type { ChatMsg } from '../../composables/useChatHistory'

/** A slow git scan can finish after a new message. Keep the card with its own run. */
export function insertRoundChanges(
  messages: ChatMsg[],
  startedAt: number,
  files: GitChangeFile[],
  branch: string
): boolean {
  const run = messages.findIndex((msg) => msg.kind === 'run' && msg.startedAt === startedAt)
  if (run < 0 || !files.length) return false
  let index = run + 1
  for (; index < messages.length; index++) {
    const msg = messages[index]
    if (msg.kind === 'changes') return false
    if (msg.kind === 'run' || (msg.kind === 'user' && !msg.steered)) break
  }
  messages.splice(index, 0, {
    kind: 'changes',
    key: `changes:${startedAt}`,
    files,
    at: Date.now(),
    ...(branch ? { branch } : {})
  })
  return true
}
