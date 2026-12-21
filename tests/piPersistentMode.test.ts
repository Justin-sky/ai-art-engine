import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { HarnessGoalView, HarnessRunInput } from '../src/shared/ipc'
import { defaultRsiConfig, type RsiBudget } from '../src/shared/rsi'
import {
  buildPersistentContinuationPrompt,
  buildPersistentStartPrompt,
  isActivePersistentGoal,
  makePersistentGoal,
  resolvePersistentResume
} from '../src/main/agent/piPersistentMode'
import { loadPiSession, savePiSession } from '../src/main/agent/piSessionStore'

const workspace = join(tmpdir(), 'pi-demo')
const original: HarnessRunInput = {
  sessionId: 'saved-goal',
  task: '生成海报并核对尺寸',
  mode: 'craft',
  model: 'gemini-3-flash-preview',
  providerId: 'google-1',
  thinkingLevel: 'high',
  sandboxMode: 'workspace-write',
  persistentMode: true,
  canvasContext: 'large canvas payload'
}

function resume(goal: HarnessGoalView, overrides: Partial<HarnessRunInput> = {}) {
  return resolvePersistentResume(
    goal,
    { ...original, task: '', persistentResume: 'auto', persistentGoalId: goal.id, ...overrides },
    workspace
  )
}

describe('Pi 持续模式', () => {
  it('首次保留完整请求，持久化只保存有限目标和明确允许的恢复字段', () => {
    const input = { ...original, task: '目标'.repeat(2_000), apiKey: 'must-not-be-saved' }
    const goal = makePersistentGoal(input, workspace, input.task)
    expect(isActivePersistentGoal(goal)).toBe(true)
    expect(goal.round).toBe(1)
    expect(goal.maxRounds).toBeUndefined()
    expect(goal.id).toBeTruthy()
    expect(goal.id).not.toBe(makePersistentGoal(input, workspace, input.task).id)
    expect(goal.objective.length).toBeLessThanOrEqual(2_000)
    expect(goal.resumeOptions).toEqual({
      providerId: original.providerId,
      model: original.model,
      thinkingLevel: original.thinkingLevel,
      workspace,
      sandboxMode: 'workspace-write'
    })
    const start = buildPersistentStartPrompt(input.task)
    expect(start.startsWith(input.task)).toBe(true)
    expect(start).toContain('goal_manage({ action: "complete"')
    expect(start).toContain('ask_user')
  })

  it('跨进程从 Pi 会话 JSON 续接同一轮，不重放面板任务或切换模型', () => {
    const home = mkdtempSync(join(tmpdir(), 'pi-persistent-'))
    try {
      const goal = {
        ...makePersistentGoal(original, workspace, original.task),
        round: 38,
        summary: '海报已生成，待核对尺寸'
      }
      savePiSession(home, {
        sessionId: original.sessionId!,
        cwd: workspace,
        goal,
        messages: [{ role: 'user', content: original.task, timestamp: 1 }],
        todos: [{ id: 'check', content: '核对尺寸', status: 'pending' }]
      })
      const session = loadPiSession(home, original.sessionId!)
      expect(session?.goal).toEqual(goal)
      expect(session?.todos[0].status).toBe('pending')
      const result = resume(session!.goal!, {
        task: '/install ignored',
        model: 'new-selection',
        providerId: 'new-provider',
        thinkingLevel: 'low'
      })
      expect(result.ok).toBe(true)
      if (!result.ok) throw new Error(result.message)
      expect(result.goal).toEqual(goal)
      expect(result.input).toMatchObject(goal.resumeOptions!)
      expect(result.input.canvasContext).toBeUndefined()
      expect(result.input.task).toBe(buildPersistentContinuationPrompt(goal))
      expect(result.input.task).toContain(goal.summary)
      expect(result.input.task).not.toContain('/install ignored')
      expect(result.input.task).toContain('verify whether it already took effect')
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  it.each(['paused', 'blocked'] as const)('仅允许手动恢复 %s，保留用户补充', (phase) => {
    const goal: HarnessGoalView = {
      ...makePersistentGoal(original, workspace, original.task),
      phase,
      activation: 'disarmed',
      blockedReason: { code: 'input', message: '请选择尺寸' }
    }
    expect(resume(goal).ok).toBe(false)
    const result = resume(goal, { persistentResume: 'manual', task: '请使用 16:9' })
    if (!result.ok) throw new Error(result.message)
    expect(isActivePersistentGoal(result.goal)).toBe(true)
    expect(result.goal.blockedReason).toBeUndefined()
    expect(result.input.task.endsWith('请使用 16:9')).toBe(true)
    expect(goal.phase).toBe(phase)
    expect(goal.blockedReason).toBeDefined()
  })

  it('拒绝过期、普通目标、终态、缺失配置、错误工作区与非 Craft 恢复', () => {
    const goal = makePersistentGoal(original, workspace, original.task)
    for (const phase of ['complete', 'completed', 'ended'] as const) {
      expect(resume({ ...goal, phase }, { persistentResume: 'manual' }).ok).toBe(false)
    }
    expect(resume({ ...goal, persistent: false }).ok).toBe(false)
    expect(resume({ ...goal, activation: 'idle' }).ok).toBe(false)
    expect(resume({ ...goal, resumeOptions: { workspace } }).ok).toBe(false)
    expect(resume(goal, { persistentGoalId: 'stale' }).ok).toBe(false)
    expect(resume(goal, { mode: 'ask' }).ok).toBe(false)
    expect(resume(goal, { mode: 'plan' }).ok).toBe(false)
    expect(resume(goal, { workspace: join(workspace, 'another') }).ok).toBe(false)
    const request = { ...original, persistentGoalId: goal.id, persistentResume: 'auto' as const }
    expect(resolvePersistentResume(goal, request, tmpdir()).ok).toBe(false)
  })

  it('恢复权限取保存值与当前值中更受限的一项，未声明时默认受限', () => {
    for (const saved of ['workspace-write', 'danger-full-access'] as const) {
      const input = { ...original, sandboxMode: saved }
      const goal = makePersistentGoal(input, workspace, original.task)
      for (const current of [undefined, 'workspace-write', 'danger-full-access'] as const) {
        const result = resume(goal, { sandboxMode: current })
        if (!result.ok) throw new Error(result.message)
        const full = saved === 'danger-full-access' && current === 'danger-full-access'
        expect(result.input.sandboxMode).toBe(full ? 'danger-full-access' : 'workspace-write')
        expect(result.goal.resumeOptions?.sandboxMode).toBe(result.input.sandboxMode)
        expect(goal.resumeOptions?.sandboxMode).toBe(saved)
      }
    }
  })

  it('预算不足只接受当前暂停目标的完整手动增额，不预先改动锁定配置', () => {
    const config = {
      ...defaultRsiConfig(),
      maxTokens: 10000,
      minutes: 30,
      maxUsd: 2,
      inputUsdPerMillion: 1,
      outputUsdPerMillion: 5
    }
    const goal: HarnessGoalView = {
      ...makePersistentGoal({ ...original, rsi: config }, workspace, original.task),
      phase: 'paused',
      activation: 'paused',
      rsi: {
        stage: 'verify',
        score: 80,
        round: 2,
        stalls: 0,
        tokens: 9900,
        usd: 0.5,
        elapsedMs: 1000,
        files: [],
        history: [],
        budget: { kind: 'tokens', required: 12000 }
      }
    }
    const budget = { maxTokens: 12000, minutes: 30, maxUsd: 2 }
    const manual = { persistentResume: 'manual' as const, rsiBudget: budget }
    const result = resume(goal, { ...manual, rsi: structuredClone(config) })
    if (!result.ok) throw new Error(result.message)
    expect(result.input.rsiBudget).toEqual(budget)
    expect(result.input.rsiBudget).not.toBe(budget)
    expect(result.input.rsi).toEqual(config)
    expect(result.goal.resumeOptions?.rsi).toEqual(config)
    expect(result.goal.rsi?.budget).toEqual(goal.rsi?.budget)
    expect(goal.phase).toBe('paused')
    expect(
      resume(goal, { ...manual, rsiBudget: { maxTokens: -1, minutes: -1, maxUsd: -1 } }).ok
    ).toBe(true)
    for (const patch of [
      { persistentResume: 'auto' as const },
      { task: 'another objective' },
      { persistentGoalId: 'old' },
      { rsi: { ...config, allowEdits: true } },
      { rsi: { ...config, inputUsdPerMillion: 0.001 } },
      { rsiBudget: undefined },
      { rsiBudget: { ...budget, maxTokens: 11999 } },
      { rsiBudget: { ...budget, minutes: 29 } },
      { rsiBudget: { ...budget, maxUsd: undefined } },
      { rsiBudget: { maxTokens: 12000, maxUsd: 2 } as RsiBudget },
      { rsiBudget: { ...budget, allowEdits: true } }
    ]) {
      expect(resume(goal, { ...manual, ...patch }).ok).toBe(false)
    }
    expect(resume({ ...goal, rsi: undefined }, manual).ok).toBe(false)
    expect(resume({ ...goal, phase: 'ended' }, manual).ok).toBe(false)
    expect(resume(makePersistentGoal(original, workspace, original.task), manual).ok).toBe(false)
  })
})
