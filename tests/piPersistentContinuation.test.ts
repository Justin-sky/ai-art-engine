import { Agent } from '@earendil-works/pi-agent-core'
import { createAssistantMessageEventStream, type AssistantMessage } from '@earendil-works/pi-ai'
import { describe, expect, it, vi } from 'vitest'
import type { HarnessGoalView } from '../src/shared/ipc'
import {
  createPiFinishTurnController,
  runPiAgentWithSelfHealing
} from '../src/main/agent/piSelfHealing'

const tool = (name: string, value = ''): Partial<AssistantMessage> => ({
  stopReason: 'toolUse',
  content: [{ type: 'toolCall', id: 'call', name, arguments: { value } }]
})
const stop = (text: string): Partial<AssistantMessage> => ({
  stopReason: 'stop',
  content: [{ type: 'text', text }]
})

// 只模拟模型回复。由 SDK 真正执行工具、消费 steer 队列并决定是否再次请求。
function scenario(replies: Partial<AssistantMessage>[], persistent = true) {
  let goal: HarnessGoalView = {
    objective: '检查所有输出',
    persistent,
    phase: 'active',
    activation: 'armed',
    round: 1,
    maxRounds: 8
  }
  const onGoalUpdated = vi.fn()
  const controller = createPiFinishTurnController({
    getAgent: () => agent,
    getMode: () => 'craft',
    getGoal: () => goal,
    setGoal: (next) => {
      goal = next!
    },
    onGoalUpdated,
    initialTodosActivated: persistent,
    getTodos: () => [{ content: '待验证', status: 'pending' }],
    maxLengthContinuations: 1
  })
  let calls = 0
  const agent = new Agent({
    initialState: {
      tools: ['step', 'goal_manage', 'ask_user', 'denied'].map((name) => ({
        name,
        label: name,
        description: name,
        parameters: { type: 'object', properties: { value: { type: 'string' } } },
        execute: async (_id, { value }) => {
          if (name === 'goal_manage') goal = { ...goal, phase: 'completed', activation: 'disarmed' }
          if (name === 'ask_user') controller.markBlockingInteraction()
          return {
            isError: name === 'denied',
            details: name === 'ask_user' ? { answer: value, cancelled: !value } : {},
            content: [{ type: 'text', text: name === 'denied' ? '用户已拒绝本次权限请求' : 'ok' }]
          }
        }
      }))
    },
    finishTurn: controller.finishTurn,
    streamFn: () => {
      const reply = replies[calls++]
      if (!reply) throw new Error('Unexpected extra request')
      const message: AssistantMessage = {
        api: 'openai-completions',
        provider: 'test',
        model: 'test',
        role: 'assistant',
        content: [],
        stopReason: 'stop',
        timestamp: Date.now(),
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
        },
        ...reply
      }
      const stream = createAssistantMessageEventStream()
      const reason = message.stopReason
      if (reason === 'error' || reason === 'aborted')
        stream.push({ type: 'error', reason, error: message })
      else stream.push({ type: 'done', reason, message })
      return stream
    }
  })
  return { agent, onGoalUpdated, getGoal: () => goal, calls: () => calls }
}

describe('Pi 持续模式的续跑与暂停', () => {
  it('有效工具进展可超过八轮，完成工具后立即结束，即使仍有待办', async () => {
    const turns = Array.from({ length: 10 }, (_, i) => [
      tool('step', String(i)),
      stop('继续验证')
    ]).flat()
    const run = scenario([...turns, tool('goal_manage')])
    await run.agent.prompt('开始')
    expect(run.agent.state.errorMessage).toBeUndefined()
    expect(run.calls()).toBe(21)
    expect(run.getGoal()).toMatchObject({ round: 11, phase: 'completed' })
    expect(run.onGoalUpdated).toHaveBeenCalledTimes(10)
  })

  it.each([
    ['提问', [stop('选择哪个版本？')], 'input'],
    ['硬阻塞', [stop('Cannot proceed without a valid API key.')], 'input'],
    ['取消回答', [tool('ask_user')], 'input'],
    ['拒绝审批', [tool('denied')], 'permission'],
    ['空转', Array(3).fill(stop('接下来执行。')), 'stalled'],
    ['相同工具结果', Array(4).fill(tool('step')), 'stalled'],
    ['连续截断', Array(2).fill({ stopReason: 'length' }), 'length'],
    ['工具参数截断', Array(2).fill({ ...tool('step'), stopReason: 'length' }), 'length']
  ] as const)('%s 后阻塞并保留可恢复的目标', async (_name, replies, reason) => {
    const run = scenario([...replies])
    await run.agent.prompt('开始')
    expect(run.calls()).toBe(replies.length)
    expect(run.getGoal()).toMatchObject({
      phase: 'blocked',
      activation: 'paused',
      blockedReason: { code: `pi.goal.${reason}`, message: expect.stringMatching(/\S/) }
    })
    expect(run.onGoalUpdated).toHaveBeenLastCalledWith(run.getGoal())
    expect(run.agent.hasQueuedMessages()).toBe(false)
  })

  it('已回答的提问交给模型继续处理，手动暂停能立即停止工具循环', async () => {
    const run = scenario([tool('ask_user', '继续'), tool('step')])
    run.agent.subscribe((event) => {
      if (event.type === 'tool_execution_end' && event.toolName === 'step') {
        run.getGoal().phase = 'paused'
      }
    })
    await run.agent.prompt('开始')
    expect(run.calls()).toBe(2)
    expect(run.getGoal().phase).toBe('paused')
    expect(run.agent.hasQueuedMessages()).toBe(false)
  })

  it('用户已追加消息时优先处理，不再注入自动提示', async () => {
    const run = scenario([stop('选择哪个版本？'), tool('goal_manage')])
    run.agent.subscribe((event) => {
      if (event.type === 'message_end' && event.message.role === 'assistant' && run.calls() === 1) {
        run.agent.steer({ role: 'user', content: '使用第二版', timestamp: Date.now() })
      }
    })
    await run.agent.prompt('开始')
    expect(run.getGoal()).toMatchObject({ phase: 'completed', round: 1 })
    expect(run.onGoalUpdated).not.toHaveBeenCalled()
  })

  it('中止帧不再触发目标推进或待办接力', async () => {
    const run = scenario([{ stopReason: 'aborted' }])
    await runPiAgentWithSelfHealing({ agent: run.agent, prompt: '开始' })
    expect(run.calls()).toBe(1)
    expect(run.agent.hasQueuedMessages()).toBe(false)
    expect(run.onGoalUpdated).not.toHaveBeenCalled()
  })

  it('错误帧不会插入续轮消息，退避期间暂停可及时取消恢复', async () => {
    const run = scenario([{ stopReason: 'error', errorMessage: '503 unavailable' }])
    const waiting = Promise.withResolvers<void>()
    const job = runPiAgentWithSelfHealing({
      agent: run.agent,
      prompt: '开始',
      retryDelaysMs: [60_000],
      canRetry: () => run.getGoal().phase === 'active',
      onStatus: () => waiting.resolve()
    })
    await waiting.promise
    run.getGoal().phase = 'paused'
    await job
    expect(run.calls()).toBe(1)
    expect(run.agent.hasQueuedMessages()).toBe(false)
    expect(run.onGoalUpdated).not.toHaveBeenCalled()
  })

  it('手动 /goal 保留默认八轮上限', async () => {
    const run = scenario(Array(8).fill(stop('继续')), false)
    await run.agent.prompt('开始')
    expect(run.getGoal()).toMatchObject({ round: 8, phase: 'ended' })
    expect(run.calls()).toBe(8)
  })
})
