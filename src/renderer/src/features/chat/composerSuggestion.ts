import type { ChatMode } from '@shared/ipc'
import type { ChatMsg } from '../../composables/useChatHistory'
import { followUpLabels } from '../../i18n/locales/localFollowUp'
import { chatPreviewKind } from '../media/chatPreviewKind'

/** Transient, owned by one interactive run. Only a successful done event supplies the ID. */
export interface ComposerSuggestion {
  runId?: string
  text?: string
}

export function suggestedDraft(
  messages: readonly ChatMsg[],
  runtime: {
    suggestion?: ComposerSuggestion
    sessionStart: number
    mode: ChatMode
    running: boolean
    preparingTask: boolean
    waitingInput: boolean
    sendQueue: readonly unknown[]
  },
  english: boolean
): string {
  const { suggestion, sessionStart, mode } = runtime
  if (
    !suggestion?.runId ||
    runtime.running ||
    runtime.preparingTask ||
    runtime.waitingInput ||
    runtime.sendQueue.length
  )
    return ''

  // A late asset or git card can follow the final answer. Never walk back into another turn.
  const run = messages[sessionStart + 1]
  if (
    messages[sessionStart]?.kind !== 'user' ||
    run?.kind !== 'run' ||
    run.outcome !== 'success' ||
    run.runId !== suggestion.runId
  )
    return ''
  for (let i = messages.length - 1; i > sessionStart + 1; i--) {
    const m = messages[i]
    if (m.kind === 'run' || (m.kind === 'user' && !m.steered)) return ''
  }
  return followUpForReply(messages.slice(sessionStart), mode, english, suggestion.text)
}

export function followUpForReply(
  round: readonly ChatMsg[],
  mode: ChatMode,
  english: boolean,
  prediction?: string
): string {
  const user = round.findLast((m) => m.kind === 'user')
  const final = round.findLast((m) => m.kind === 'assistant' && m.final)
  if (!user || final?.kind !== 'assistant') return ''
  const task = user.text.trim()
  const answer = final.text.trim()
  if (!task || task.startsWith('/') || !answer || /[?？][*_"”]*$/.test(answer)) return ''
  if (prediction && prediction !== task && prediction !== answer) return prediction

  // When the model omits a suggestion, use fixed questions. Never copy file paths or
  // instructions from the answer into the editor.
  const labels = followUpLabels(english)
  if (Object.values(labels).includes(task)) return ''
  if (mode !== 'ask') {
    if (round.some((m) => m.kind === 'game')) return labels.game
    for (let i = round.length - 1; i >= 0; i--) {
      const msg = round[i]
      const path =
        msg.kind === 'asset' || (msg.kind === 'tool' && msg.state === 'done')
          ? msg.relativePath
          : msg.kind === 'present' && msg.files.length === 1
            ? msg.files[0].path
            : undefined
      if (!path) continue
      const kind = chatPreviewKind(path)
      if (kind === 'image' || kind === 'video') return labels[kind]
    }
    if (round.some((m) => m.kind === 'changes' && m.files.length)) return labels.changes
    if (mode === 'plan' && /第一步|step 1\b|^1[.)、]\s/im.test(answer)) return labels.plan // cjk-ok
  }
  if (/区别|对比|比较|\b(compare|differences?|versus|vs)\b/i.test(task)) return labels.compare // cjk-ok
  if (
    /如何|怎么|为什么|什么是|\b(how|why|what is)\b/i.test(task) && // cjk-ok
    !/举例|例如|示例|例子|\bexamples?\b/i.test(answer) // cjk-ok
  )
    return labels.example
  return ''
}
