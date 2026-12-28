import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createChatCanvasEffects } from '../src/renderer/src/features/chat/canvasEffects'
import {
  resetWishShrineBridgeForTests,
  wishShrineChatBridge
} from '../src/renderer/src/features/graph/model/wishShrineBridge'
import * as weather from '../src/renderer/src/graph/vfx/canvasWeatherEngine'
import {
  setWeatherBgmEnabled,
  setWeatherSfxEnabled,
  setWeatherSystemEnabled
} from '../src/renderer/src/editor/preferences'

describe('chat canvas effects', () => {
  let effects: ReturnType<typeof createChatCanvasEffects>

  beforeEach(() => {
    vi.useFakeTimers()
    resetWishShrineBridgeForTests()
    setWeatherSystemEnabled(true)
    setWeatherSfxEnabled(false)
    setWeatherBgmEnabled(false)
    weather.setWeatherManualMode('auto')
    vi.spyOn(weather, 'notifyWeatherTaskPulse')
    effects = createChatCanvasEffects((id) => ({
      sessionTitle: id,
      promptText: 'canvas',
      activityText: ''
    }))
  })

  afterEach(() => {
    effects.dispose()
    weather.notifyWeatherTaskComplete('graph:manual')
    vi.advanceTimersByTime(weather.SUNNY_COMPLETE_DURATION_MS)
    resetWishShrineBridgeForTests()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  function ordinaryChat(sessionId: string) {
    effects.onEvent({ sessionId, type: 'assistant', text: 'How does graph_edit work?' })
    effects.onEvent({ sessionId, type: 'tool_preview', name: 'graph_edit' })
    for (const name of ['read', 'bash', 'graph_read', 'task_status', 'workflow_use_installed']) {
      effects.onEvent({ sessionId, type: 'tool', state: 'start', name })
    }
    effects.finish(sessionId, 'success')
  }

  it('keeps chat, status polling and read-only tools silent, including completion', () => {
    effects.reconcile(new Set(['front', 'back']))
    ordinaryChat('front')
    ordinaryChat('back')
    effects.reconcile(new Set())
    expect(weather.notifyWeatherTaskPulse).not.toHaveBeenCalled()
    expect(weather.canvasWeatherState.currentWeather.value).toBe('idle')
    expect(wishShrineChatBridge.running).toBe(false)
    expect(wishShrineChatBridge.waveCompletedCount).toBe(0)
  })

  it('does not pulse or end a manual graph run', () => {
    weather.notifyWeatherTaskStart('graph:manual')
    const manualWeather = weather.canvasWeatherState.currentWeather.value
    ordinaryChat('front')
    expect(weather.notifyWeatherTaskPulse).not.toHaveBeenCalled()
    expect(weather.canvasWeatherState.currentWeather.value).toBe(manualWeather)
    expect(wishShrineChatBridge.running).toBe(false)
  })

  it('keeps one effect per canvas session while ordinary chats come and go', () => {
    effects.onEvent({ type: 'canvas-operation', sessionId: 'back' })
    effects.onEvent({ type: 'canvas-operation', sessionId: 'back' })
    effects.reconcile(new Set(['front', 'back']))
    ordinaryChat('front')
    expect(weather.notifyWeatherTaskPulse).toHaveBeenCalledTimes(2)
    expect(wishShrineChatBridge.activeCount).toBe(1)
    expect(wishShrineChatBridge.sessionId).toBe('back')
    expect(wishShrineChatBridge.latestMilestone).toBeNull()
    effects.onEvent({ type: 'canvas-operation', sessionId: 'front' })
    effects.finish('back', 'success')
    expect(wishShrineChatBridge.activeCount).toBe(1)
    expect(wishShrineChatBridge.sessionId).toBe('front')
    expect(weather.canvasWeatherState.currentWeather.value).not.toBe('sunny')
    effects.finish('front', 'success')
    expect(weather.canvasWeatherState.currentWeather.value).toBe('sunny')
    expect(wishShrineChatBridge.waveCompletedCount).toBe(2)
    vi.advanceTimersByTime(weather.SUNNY_COMPLETE_DURATION_MS)
    ordinaryChat('back')
    expect(weather.canvasWeatherState.currentWeather.value).toBe('idle')
    expect(wishShrineChatBridge.running).toBe(false)
  })

  it('clears stale effects on status refresh and panel disposal', () => {
    effects.onEvent({ type: 'canvas-operation', sessionId: 'back' })
    effects.reconcile(new Set(['front']))
    expect(wishShrineChatBridge.running).toBe(false)
    expect(effects.isActive('back')).toBe(false)
    effects.onEvent({ type: 'canvas-operation', sessionId: 'front' })
    effects.dispose()
    expect(wishShrineChatBridge.running).toBe(false)
    expect(effects.isActive('front')).toBe(false)
  })
})
