import { reactive } from 'vue'
import type { HarnessEvent } from '@shared/ipc'
import {
  completeWishShrineSession,
  reconcileWishShrineRunningSessions,
  startWishShrineSession
} from '../graph/model/wishShrineBridge'
import {
  notifyWeatherTaskComplete,
  notifyWeatherTaskPulse,
  notifyWeatherTaskStart
} from '../../graph/vfx/canvasWeatherEngine'

type SessionMeta = { sessionTitle: string; promptText: string; activityText: string }

export function createChatCanvasEffects(describeSession: (id: string) => SessionMeta) {
  const active = reactive(new Set<string>())

  // Tool calls (including workflows) may be read-only. Wait for a real canvas operation.
  function onEvent(event: HarnessEvent): void {
    if (event.type !== 'canvas-operation') return
    const id = event.sessionId.trim()
    if (!id) return
    if (!active.has(id)) {
      active.add(id)
      notifyWeatherTaskStart(`ai-chat:${id}`)
      startWishShrineSession({ sessionId: id, ...describeSession(id) })
    }
    notifyWeatherTaskPulse({ preferLightning: true })
  }

  function finish(id: string, outcome: 'success' | 'error' | 'aborted'): void {
    if (!active.delete(id)) return
    notifyWeatherTaskComplete(`ai-chat:${id}`)
    completeWishShrineSession(id, outcome, describeSession(id).sessionTitle)
  }

  // Polling can retire stale effects, but a running chat alone must never start them.
  function reconcile(running: ReadonlySet<string>): void {
    for (const id of active) {
      if (running.has(id)) continue
      active.delete(id)
      notifyWeatherTaskComplete(`ai-chat:${id}`)
    }
    reconcileWishShrineRunningSessions([...active])
  }

  function dispose(): void {
    for (const id of active) finish(id, 'aborted')
  }

  return { onEvent, finish, reconcile, dispose, isActive: (id: string) => active.has(id) }
}
