import type { HarnessEvent } from '@shared/ipc'
import { extractMcpToolStepsFromArgs } from '@shared/mcpToolOperationSummary'
import type { ChatMsg } from '../../composables/useChatHistory'

type ShellEvent = Extract<HarnessEvent, { type: 'shell_progress' }>
export type LiveShell = Pick<ShellEvent, 'command' | 'progress'>

export function toolCallKey(
  event: Extract<HarnessEvent, { type: 'tool' | 'shell_progress' }>
): string {
  const id = event.type === 'tool' ? (event.id ?? event.name) : event.id
  return `tool:${event.parentId ? event.parentId + '/' : ''}${id}`
}

/** Keep frequent updates out of chat history. Call IDs may be reused after a tool settles. */
export function updateLiveShells(shells: Map<string, LiveShell>, event: HarnessEvent): void {
  if (event.type === 'shell_progress') {
    const key = toolCallKey(event)
    const last = shells.get(key)
    shells.set(key, {
      command: event.command ?? last?.command,
      progress: event.progress ?? last?.progress
    })
  } else if (event.type === 'tool') {
    shells.delete(toolCallKey(event))
  } else if (event.type === 'done' || event.type === 'error' || event.type === 'final') {
    shells.clear()
  }
}

/** 主会话和后台会话共用更新逻辑。结果事件通常不再携带开始事件中的参数。 */
export function applyChatToolEvent(
  list: ChatMsg[],
  from: number,
  event: Extract<HarnessEvent, { type: 'tool' }>,
  stageTitle?: string
): void {
  const key = toolCallKey(event)
  for (let i = list.length - 1; i >= from; i--) {
    const card = list[i]
    if (card?.kind !== 'tool' || card.key !== key) continue
    // 部分网关每步都从 call_0 开始编号，保留上一轮已经完成的输出。
    if (event.state === 'start' && card.state !== 'start' && event.id) break
    if (event.state === 'start' && card.state !== 'start') card.startedAt = Date.now()
    card.state = event.state
    if (event.subagentSessionId) card.subagentSessionId = event.subagentSessionId
    if (event.state !== 'start') card.finishedAt = Date.now()
    else if (card.finishedAt !== undefined) delete card.finishedAt
    if (event.shellTermination) card.shellTermination = event.shellTermination
    else if (card.shellTermination) delete card.shellTermination
    if (event.detail !== undefined) card.detail = event.detail
    if (event.steps?.length) card.steps = event.steps
    if (event.args !== undefined) card.args = event.args
    if (event.output !== undefined) card.output = event.output
    return
  }
  const steps = event.steps?.length
    ? event.steps
    : extractMcpToolStepsFromArgs(event.name, event.args)
  list.push({
    kind: 'tool',
    key,
    name: event.name,
    ...(stageTitle ? { stageTitle } : {}),
    id: event.id,
    parentId: event.parentId,
    ...(event.subagentSessionId ? { subagentSessionId: event.subagentSessionId } : {}),
    state: event.state,
    ...(event.shellTermination ? { shellTermination: event.shellTermination } : {}),
    ...(event.state === 'start' ? { startedAt: Date.now() } : { finishedAt: Date.now() }),
    detail: event.detail,
    args: event.args,
    output: event.output,
    ...(steps.length ? { steps } : {})
  })
}
