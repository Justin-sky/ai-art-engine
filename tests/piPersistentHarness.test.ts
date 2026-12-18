import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HarnessEvent, HarnessRunInput } from '../src/shared/ipc'
import { loadPiSession, savePiSession } from '../src/main/agent/piSessionStore'

// 保留实际 Pi SDK、工具执行、会话落盘与调度逻辑，只隔离桌面服务及外部网络。
const desktop = vi.hoisted(() => ({
  home: '',
  events: [] as HarnessEvent[],
  quit: () => {}
}))
vi.mock('electron', () => ({
  app: {
    getPath: () => desktop.home,
    on: (name: string, callback: () => void) => {
      if (name === 'will-quit') desktop.quit = callback
    }
  },
  nativeImage: undefined
}))
vi.mock('../src/main/broadcast', () => ({
  broadcastToAllWindows: (_channel: string, event: HarnessEvent) => desktop.events.push(event)
}))
vi.mock('../src/main/services/dshPaths', () => ({
  dshHome: () => desktop.home,
  dshSkillsDir: () => join(desktop.home, 'skills')
}))
vi.mock('../src/main/services/claudeSkillRuntime', () => ({
  cleanupLegacyDshSkills: vi.fn(),
  preprocessSkillInvocation: ({ taskText }: { taskText: string }) => ({ taskText })
}))
vi.mock('../src/main/services/githubSkillInstaller', () => ({}))
vi.mock('../src/main/services/webArticleExtractService', () => ({}))
vi.mock('../src/main/services/webSearchService', () => ({}))
vi.mock('../src/main/services/projectService', () => ({
  projectService: { isOpen: () => false, getOpenProjectState: () => null }
}))
vi.mock('../src/main/services/settingsService', () => ({
  settingsService: {
    get: () => ({
      models: {
        providers: [
          {
            id: 'test-provider',
            providerKind: 'openai',
            enabled: true,
            apiKey: 'test-key',
            baseUrl: 'https://provider.invalid/v1',
            modalities: { text: { selectedModelIds: ['gpt-4o'] } }
          }
        ]
      }
    })
  }
}))
vi.mock('../src/main/services/mcpServerService', () => ({
  getMcpServerInfo: () => ({ running: true }),
  listConfiguredExternalMcpServers: () => [],
  listInProcessStudioAndBlenderTools: () => [],
  registerHarnessRunAccess: vi.fn(),
  releaseHarnessRunAccess: vi.fn(),
  setActiveHarnessRun: vi.fn(),
  clearActiveHarnessRun: vi.fn(),
  setWorkerSlotActiveHarnessRun: vi.fn(),
  clearWorkerSlotActiveHarnessRun: vi.fn(),
  abortActiveMcpCanvasRuns: vi.fn(),
  syncActiveCanvasFromWorkspaceContext: vi.fn(),
  setCanvasTaskSettledHook: vi.fn(),
  setMcpToolSettledHook: vi.fn(),
  setHarnessScheduleHandlers: vi.fn()
}))

const sessionId = 'persistent-run'
const start: HarnessRunInput = {
  sessionId,
  task: '检查交付物',
  mode: 'craft',
  persistentMode: true,
  providerId: 'test-provider',
  model: 'gpt-4o'
}
const request = vi.fn<typeof fetch>()
let service: typeof import('../src/main/agent/piHarnessService')

function goalCall(action: 'update' | 'complete', summary: string) {
  const tool = {
    index: 0,
    id: `call_${action}`,
    type: 'function',
    function: { name: 'goal_manage', arguments: JSON.stringify({ action, summary }) }
  }
  const choices = [{ delta: { tool_calls: [tool] }, finish_reason: 'tool_calls' }]
  return new Response(`data: ${JSON.stringify({ choices })}\n\ndata: [DONE]\n\n`, {
    headers: { 'Content-Type': 'text/event-stream' }
  })
}

function waitForIdle() {
  return vi.waitFor(async () => expect((await service.getHarnessStatus()).running).toBe(false), {
    timeout: 5_000
  })
}

beforeEach(async () => {
  desktop.home = mkdtempSync(join(tmpdir(), 'pi-harness-'))
  desktop.events.length = 0
  request.mockReset().mockResolvedValueOnce(goalCall('update', '已核对目录'))
  vi.stubGlobal('fetch', request)
  vi.resetModules()
  service = await import('../src/main/agent/piHarnessService')
})

afterEach(async () => {
  service.abortHarnessTask(sessionId)
  await waitForIdle()
  vi.unstubAllGlobals()
  rmSync(desktop.home, { recursive: true, force: true })
})

describe('Pi 持续模式主进程', () => {
  it('关闭开关后保留已暂停的目标，普通对话不会擅自恢复', async () => {
    const goal = {
      id: 'paused',
      objective: '检查工程',
      phase: 'paused',
      activation: 'paused',
      persistent: true
    } as const
    savePiSession(desktop.home, { sessionId, goal, messages: [] })
    request
      .mockReset()
      .mockResolvedValueOnce(
        new Response(
          'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } }
        )
      )
    await service.runHarnessTask({ ...start, persistentMode: false })
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(1)
    expect(String(request.mock.calls[0][1]?.body)).not.toContain('[Persistent mode]')
    expect(loadPiSession(desktop.home, sessionId)?.goal).toMatchObject(goal)
  })

  it('当前会话与分叉回退后不再带着旧的持续目标自动启动', async () => {
    const goal = {
      id: 'active',
      objective: '检查工程',
      phase: 'active',
      activation: 'armed',
      persistent: true
    } as const
    savePiSession(desktop.home, {
      sessionId,
      goal,
      messages: [{ role: 'user', content: 'first', timestamp: 10 }]
    })
    expect((await service.controlHarnessGoal({ sessionId, action: 'status' })).goal).toMatchObject(
      goal
    )
    await service.rewindHarnessSession({ sessionId, forkSessionId: 'fork', keepTurns: 1 })
    expect(loadPiSession(desktop.home, 'fork')?.goal).toBeNull()
    expect(loadPiSession(desktop.home, sessionId)?.goal).toMatchObject(goal)
    await service.rewindHarnessSession({ sessionId, keepTurns: 1 })
    expect((await service.controlHarnessGoal({ sessionId, action: 'status' })).goal).toBeNull()
    expect(request).not.toHaveBeenCalled()
  })
  it('每轮请求前已保存完整工具对，完成后回传摘要且不再调用模型', async () => {
    let checkpoint: ReturnType<typeof loadPiSession> = null
    request.mockImplementationOnce(async () => {
      checkpoint = loadPiSession(desktop.home, sessionId)
      return goalCall('complete', '验证通过')
    })
    expect((await service.runHarnessTask(start)).started).toBe(true)
    await waitForIdle()

    expect(checkpoint).toMatchObject({
      goal: { persistent: true, phase: 'active', summary: '已核对目录' },
      messages: [
        { role: 'user' },
        { role: 'assistant', content: [{ type: 'toolCall', id: 'call_update' }] },
        { role: 'toolResult', toolCallId: 'call_update' }
      ]
    })
    expect(loadPiSession(desktop.home, sessionId)?.goal).toMatchObject({
      phase: 'completed',
      activation: 'disarmed',
      summary: '验证通过'
    })
    expect(desktop.events).toContainEqual(
      expect.objectContaining({ type: 'final', text: '验证通过' })
    )
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each(['pause', 'abort', 'quit'] as const)('请求中断后从检查点继续（%s）', async (action) => {
    request.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        })
    )
    await service.runHarnessTask(start)
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2), { timeout: 5_000 })
    const goalId = loadPiSession(desktop.home, sessionId)?.goal?.id
    expect(goalId).toBeTruthy()
    if (action === 'pause') {
      await service.controlHarnessGoal({ sessionId, goalId, action: 'pause' })
    } else if (action === 'abort') {
      service.abortHarnessTask(sessionId)
    } else {
      desktop.quit()
    }
    await waitForIdle()
    expect(loadPiSession(desktop.home, sessionId)?.goal).toMatchObject({
      id: goalId,
      phase: action === 'quit' ? 'active' : 'paused',
      summary: '已核对目录'
    })

    request.mockResolvedValueOnce(goalCall('complete', '恢复后已验证'))
    if (action !== 'quit') {
      const result = await service.controlHarnessGoal({ sessionId, goalId, action: 'resume' })
      expect(result.ok).toBe(true)
    } else {
      vi.resetModules()
      service = await import('../src/main/agent/piHarnessService')
      const resume = {
        ...start,
        task: '',
        persistentResume: 'auto' as const,
        persistentGoalId: goalId
      }
      expect((await service.runHarnessTask(resume)).started).toBe(true)
      expect((await service.runHarnessTask(resume)).started).toBe(false)
    }
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(3)
    const body = JSON.parse(String(request.mock.lastCall?.[1]?.body))
    expect(body.messages.slice(-3)).toMatchObject([
      { role: 'assistant', tool_calls: [{ id: 'call_update' }] },
      { role: 'tool', tool_call_id: 'call_update' },
      { role: 'user', content: [{ text: expect.stringContaining('已核对目录') }] }
    ])
    expect(loadPiSession(desktop.home, sessionId)?.goal).toMatchObject({
      id: goalId,
      phase: 'completed',
      summary: '恢复后已验证'
    })
  })
})
