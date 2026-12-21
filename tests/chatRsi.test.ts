import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import type { HarnessGoalView } from '../src/shared/ipc'
import { defaultRsiConfig, validRsiExtension, type RsiProgress } from '../src/shared/rsi'
import {
  canAutoResume,
  budgetCaps,
  executionMode,
  executionOptions,
  isApprovalDiff,
  isRsiApproval,
  pausedRsiBudget,
  unlimited,
  rsiCost
} from '../src/renderer/src/features/chat/rsi'

describe('chat RSI execution', () => {
  const persistent = { persistentMode: true }
  const rsi = { ...persistent, rsi: defaultRsiConfig() }
  const goal: HarnessGoalView = {
    persistent: true,
    objective: 'review',
    phase: 'active',
    activation: 'armed'
  }
  it('keeps previous session choices and restricts autonomous requests to Craft', () => {
    expect(executionMode(null)).toBe('normal')
    expect(executionMode(persistent)).toBe('persistent')
    expect(executionMode(rsi)).toBe('rsi')
    expect(executionOptions(persistent, 'craft')).toEqual(persistent)
    expect(executionOptions(rsi, 'craft')).toEqual(rsi)
    expect(executionOptions({ ...rsi, persistentMode: false }, 'craft')).toEqual({})
    expect(executionOptions(rsi, 'ask')).toEqual({})
    expect(executionOptions(rsi, 'plan')).toEqual({})
  })
  it('sends independent IPC-safe checks from reactive session data', () => {
    const config = reactive({
      ...defaultRsiConfig(),
      checks: [{ kind: 'includes' as const, path: 'index.js', value: '<main>' }]
    })
    const input = executionOptions({ ...persistent, rsi: config }, 'craft')
    expect(structuredClone(input)).toEqual({ ...persistent, rsi: config })
    config.checks[0].path = 'other.js'
    expect(input?.rsi?.checks?.[0].path).toBe('index.js')
    expect(input?.rsi?.allowEdits).toBe(false)
  })
  it('leaves scheduled tasks out of RSI without altering subsequent manual runs', () => {
    expect(executionOptions(rsi, 'craft', true)).toEqual({})
    expect(executionOptions(persistent, 'craft', true)).toEqual(persistent)
    expect(executionOptions(rsi, 'craft')).toEqual(rsi)
  })
  it('rejects invalid stored settings without a regular tool fallback', () => {
    const broken = { ...rsi, rsi: { ...rsi.rsi, maxRounds: 0 } }
    expect(executionOptions(broken, 'craft')).toBeNull()
  })
  it('keeps unlimited defaults and accepts positive values above previous UI limits', () => {
    const conf = defaultRsiConfig()
    expect([conf.maxTokens, conf.minutes, conf.maxRounds, conf.maxStalls, conf.maxUsd]).toEqual([
      -1, -1, -1, -1, -1
    ])
    expect(unlimited(undefined)).toBe(true)
    expect(unlimited(-1)).toBe(true)
    expect(unlimited(100000)).toBe(false)
    const explicit = { ...conf, maxTokens: 3000000, minutes: 720, maxRounds: 100, maxStalls: 31 }
    expect(executionOptions({ ...persistent, rsi: explicit }, 'craft')?.rsi).toEqual(explicit)
  })
  it('offers extension only for a paused goal with an explicit budget reason and a locked config', () => {
    const progress: RsiProgress = {
      stage: 'propose',
      round: 2,
      score: 71,
      stalls: 0,
      tokens: 100262,
      elapsedMs: 55000,
      history: [],
      files: [],
      budget: { kind: 'tokens', required: 105000 }
    }
    const config = { ...defaultRsiConfig(), maxTokens: 100000, minutes: 30, maxUsd: undefined }
    const paused: HarnessGoalView = {
      ...goal,
      id: 'goal1',
      phase: 'paused',
      activation: 'paused',
      rsi: progress,
      resumeOptions: { rsi: config }
    }
    const pause = pausedRsiBudget(paused)
    expect(pause?.limit).toEqual(progress.budget)
    expect(pausedRsiBudget({ ...paused, phase: 'ended' })).toBeUndefined()
    expect(pausedRsiBudget({ ...paused, activation: 'armed' })).toBeUndefined()
    expect(pausedRsiBudget({ ...paused, rsi: { ...progress, stage: 'done' } })).toBeUndefined()
    expect(pausedRsiBudget({ ...paused, phase: 'completed' })).toBeUndefined()
    expect(pausedRsiBudget({ ...paused, rsi: { ...progress, budget: undefined } })).toBeUndefined()
    expect(pausedRsiBudget({ ...paused, resumeOptions: undefined })).toBeUndefined()
    expect(canAutoResume(rsi, paused)).toBe(false)
    const draft = budgetCaps(reactive(config))
    expect(structuredClone(draft)).toEqual({ maxTokens: 100000, minutes: 30 })
    expect(validRsiExtension(config, progress, draft)).toBe(false)
    draft.maxTokens = 105000
    expect(validRsiExtension(config, progress, draft)).toBe(true)
    expect(validRsiExtension(config, progress, { ...draft, minutes: 29 })).toBe(false)
    expect(validRsiExtension(config, progress, { ...draft, maxTokens: -1 })).toBe(true)
    expect(config.maxTokens).toBe(100000)
  })
  it('requires manual resume for RSI, including restored goals and old session metadata', () => {
    expect(canAutoResume(persistent, goal)).toBe(true)
    expect(canAutoResume(persistent, { ...goal, activation: 'paused' })).toBe(false)
    expect(canAutoResume(rsi, goal)).toBe(false)
    expect(canAutoResume(persistent, { ...goal, resumeOptions: { rsi: rsi.rsi } })).toBe(false)
    expect(
      canAutoResume(persistent, {
        ...goal,
        rsi: {
          stage: 'learn',
          score: 90,
          round: 2,
          stalls: 0,
          tokens: 900,
          elapsedMs: 5000,
          files: [],
          history: []
        }
      })
    ).toBe(false)
  })
  it('preserves nonzero costs below a cent', () => {
    expect(rsiCost(0)).toBe('$0.00')
    expect(rsiCost(0.00001)).toBe('<$0.0001')
    expect(rsiCost(0.0025)).toBe('$0.0025')
  })
  it('identifies literal diffs and limits fixed write-back options to RSI approvals', () => {
    const hint = '--- index.md\n+++ index.md\n+![icon](./icon.png)\n'
    const question = 'RSI verification passed. Apply these changes?'
    expect(isApprovalDiff(hint)).toBe(true)
    expect(isApprovalDiff('--- index.md')).toBe(false)
    expect(isApprovalDiff('other\n' + hint)).toBe(false)
    expect(isRsiApproval({ question, hint })).toBe(true)
    expect(isRsiApproval({ question: 'Continue?', hint })).toBe(false)
    expect(isRsiApproval({ question })).toBe(false)
  })
})
