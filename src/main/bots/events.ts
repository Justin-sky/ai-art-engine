import type { HarnessEvent } from '@shared/ipc'
import type { BotNotification } from '../../../packages/bots/index.mjs'

type Publish = (event: BotNotification) => void
let publish: Publish | undefined
const pending = new Map<string, Pick<BotNotification, 'preview' | 'event'>>()

export function setBotPublisher(fn?: Publish) {
  pending.clear()
  publish = fn
}

export function notifyBotApproval(id: string) {
  publish?.({ event: 'approval', project: 'Desktop · Agent', jobId: id })
}

/** Consume the same public events as ChatPanel, after workflow step aggregation. */
export function notifyBotEvent(payload: HarnessEvent) {
  if (!publish) return
  if (payload.type === 'canvas-event') {
    const item = payload.event
    publish({
      event: item.kind === 'node_error' || item.error ? 'failed' : 'completed',
      project: 'Desktop · Canvas',
      jobId: item.id,
      preview: item.summary
    })
    return
  }
  const { runId, sessionId } = payload
  if (!sessionId || !runId) return
  const key = sessionId + '/' + runId
  if (payload.type === 'workflow-state' && payload.workflow.status === 'paused') {
    pending.set(key, { event: payload.workflow.reviewNodeId ? 'approval' : 'paused' })
  } else if (payload.type === 'goal' && payload.goal?.phase === 'paused') {
    pending.set(key, { event: 'paused' })
  } else if (payload.type === 'final' && !pending.has(key)) {
    pending.set(key, { event: 'completed', preview: payload.text.slice(0, 512) })
  } else if (payload.type === 'error' || payload.type === 'done') {
    const info = pending.get(key)
    pending.delete(key)
    const event =
      payload.type === 'error'
        ? 'failed'
        : payload.aborted
          ? 'cancelled'
          : (info?.event ?? 'completed')
    publish({ jobId: key, project: 'Desktop · Agent', event, preview: info?.preview })
  }
  if (pending.size > 128) pending.delete(pending.keys().next().value!)
}
