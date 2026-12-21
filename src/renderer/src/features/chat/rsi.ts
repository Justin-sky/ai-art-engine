import type { ChatMode, HarnessGoalView, HarnessRunInput } from '@shared/ipc'
import {
  defaultRsiConfig,
  rsiCeiling,
  validateRsiConfig,
  type RsiConfig,
  type RsiBudget
} from '@shared/rsi'

export type ExecutionMode = 'normal' | 'persistent' | 'rsi'
export type RsiPage = 'settings' | 'progress' | 'library' | 'budget'
type SessionOptions = { persistentMode?: boolean; rsi?: RsiConfig }

export function executionMode(session?: SessionOptions | null): ExecutionMode {
  if (!session?.persistentMode) return 'normal'
  return session.rsi === undefined ? 'persistent' : 'rsi'
}

// Avoid sharing reactive proxies with the draft form or Electron's structured clone.
export function copyRsiConfig(config = defaultRsiConfig()): RsiConfig {
  return {
    ...config,
    ...(config.checks ? { checks: config.checks.map((check) => ({ ...check })) } : {})
  }
}

export function pausedRsiBudget(goal?: HarnessGoalView | null) {
  const config = goal?.resumeOptions?.rsi
  if (
    !goal?.persistent ||
    !goal.id ||
    goal.phase !== 'paused' ||
    goal.activation !== 'paused' ||
    !goal.rsi?.budget ||
    goal.rsi.stage === 'done' ||
    !config
  )
    return
  return { id: goal.id, config, progress: goal.rsi, limit: goal.rsi.budget }
}

export function budgetCaps({ maxTokens, minutes, maxUsd }: RsiBudget): RsiBudget {
  return { maxTokens, minutes, ...(maxUsd === undefined ? {} : { maxUsd }) }
}

export function unlimited(value?: number): boolean {
  return rsiCeiling(value) === Infinity
}

export function elapsedClock(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

export function executionOptions(
  session: SessionOptions | null | undefined,
  mode: ChatMode,
  automation = false
): Pick<HarnessRunInput, 'persistentMode' | 'rsi'> | null {
  if (mode !== 'craft' || !session?.persistentMode) return {}
  if (session.rsi === undefined) return { persistentMode: true }
  // Scheduled prompts predate RSI and have no explicit opt-in or independent budget.
  if (automation) return {}
  // Invalid stored settings must never silently fall back to a regular tool run.
  if (!validateRsiConfig(session.rsi)) return null
  return { persistentMode: true, rsi: copyRsiConfig(session.rsi) }
}

export function canAutoResume(session: SessionOptions | null, goal: HarnessGoalView): boolean {
  return (
    !!session?.persistentMode &&
    session.rsi === undefined &&
    !goal.rsi &&
    !goal.resumeOptions?.rsi &&
    goal.phase === 'active' &&
    goal.activation === 'armed'
  )
}

export function rsiCost(usd: number): string {
  return usd > 0 && usd < 0.0001 ? '<$0.0001' : '$' + usd.toFixed(4).replace(/0{1,2}$/, '')
}

export function isApprovalDiff(hint?: string): boolean {
  return !!hint?.startsWith('--- ') && hint.includes('\n+++ ')
}

export function isRsiApproval(prompt: { question: string; hint?: string }): boolean {
  return (
    /^(RSI |Agent |Apply these proposed agent changes)/.test(prompt.question) &&
    isApprovalDiff(prompt.hint)
  )
}
