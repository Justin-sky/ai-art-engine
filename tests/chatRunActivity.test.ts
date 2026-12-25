import { describe, expect, it } from 'vitest'
import type { ChatMsg } from '../src/renderer/src/composables/useChatHistory'
import { isBareContinuation } from '../src/shared/chatContinuation'
import {
  appendRunDelta,
  beginRun,
  chatRows,
  currentTool,
  finishRun,
  recordProgress,
  runDuration,
  setRunAnswer,
  visibleContinuation
} from '../src/renderer/src/features/chat/runActivity'
import { applyChatToolEvent } from '../src/renderer/src/features/chat/toolEvent'

describe('继续当前会话的任务', () => {
  it('只识别独立的续发，不覆盖带有新目标的消息', () => {
    for (const prompt of ['继续', ' 继续执行！', '接着做', '继续吧。', 'Continue', 'keep going']) {
      expect(isBareContinuation(prompt)).toBe(true)
    }
    for (const prompt of [
      '继续修复按钮',
      'continue with another task',
      '/goal resume',
      '不要继续',
      ''
    ]) {
      expect(isBareContinuation(prompt)).toBe(false)
    }
  })

  it('跳过连续续发的错误答复、草稿及私有字段，只返回最近明确任务的公开进度', () => {
    const history: ChatMsg[] = [
      { kind: 'user', text: '旧设计稿' },
      { kind: 'user', text: '检查构建日志' },
      { kind: 'run', startedAt: 1, outcome: 'error' },
      { kind: 'assistant', text: '已找到失败行', phase: 'progress', reasoning: 'private' },
      { kind: 'assistant', text: '草稿', phase: 'stream' },
      { kind: 'status', text: '连接失败' },
      { kind: 'user', text: '继续' },
      { kind: 'assistant', text: '误选旧画布', phase: 'progress' }
    ]
    expect(visibleContinuation('a', history)).toEqual({
      sessionId: 'a',
      task: '检查构建日志',
      progress: '已找到失败行'
    })
    expect(visibleContinuation('b', [{ kind: 'user', text: '继续' }])).toBeUndefined()
  })
})

function liveTool(messages: ChatMsg[]) {
  const rows = chatRows(messages, true).map((r) => r.msg)
  expect(rows.filter((m) => m.kind === 'activity')).toHaveLength(1)
  expect(rows.some((m) => m.kind === 'assistant' || m.kind === 'tool')).toBe(false)
  const activity = rows.find((m) => m.kind === 'activity')!
  expect(activity.state).toBe('running')
  return currentTool(activity.tools)?.id
}

describe('对话中的单行运行状态', () => {
  it('按原顺序逐步展示公开说明、折叠操作和唯一总结，重新加载仍可回看', () => {
    const list: ChatMsg[] = []
    beginRun(list, 10, 'Task')
    const display = (live = true) =>
      chatRows(JSON.parse(JSON.stringify(list)), live).map((r) => r.msg)
    appendRunDelta(list, 'First ')
    appendRunDelta(list, 'check')
    expect(display()[1]).toMatchObject({ text: 'First check', phase: 'stream' })
    recordProgress(list, 0, 'First check', 'a')
    for (const id of ['a1', 'a2']) {
      applyChatToolEvent(list, 0, { type: 'tool', name: 'read', id, state: 'start' }, 'Inspect')
      applyChatToolEvent(list, 0, { type: 'tool', name: 'read', id, state: 'done' })
    }
    recordProgress(list, 0, 'Checked both files', 'a')
    recordProgress(list, 0, 'Checked both files', 'a')
    expect(display().map((m) => m.kind)).toEqual([
      'user',
      'assistant',
      'stage',
      'assistant',
      'activity'
    ])
    expect(display()[2]).toMatchObject({ title: 'Inspect', tools: [{ id: 'a1' }, { id: 'a2' }] })
    appendRunDelta(list, 'Partial')
    setRunAnswer(list, 0, 'Summary', 'a')
    finishRun(list, 0, 'success', 'a', undefined, 5010)
    recordProgress(list, 0, 'late note', 'a')
    expect(display(false)).toMatchObject([
      { kind: 'user' },
      { text: 'First check', phase: 'progress' },
      { kind: 'stage' },
      { text: 'Checked both files', phase: 'progress' },
      { kind: 'activity', elapsedMs: 5000, state: 'success' },
      { text: 'Summary', final: true }
    ])
  })
  it('重试清除未确认片段，停止后不保留半截答案，续跑不接收上一轮说明', () => {
    const list: ChatMsg[] = []
    beginRun(list, 0, 'Task')
    recordProgress(list, 0, 'First', 'a')
    appendRunDelta(list, 'Interrupted')
    list.push({ kind: 'user', steered: true, text: 'Next' })
    appendRunDelta(list, ' draft')
    recordProgress(list, 0, '', 'a')
    expect(list.map((m) => m.kind)).toEqual(['user', 'run', 'assistant', 'user'])
    appendRunDelta(list, 'Unfinished')
    finishRun(list, 0, 'stopped', 'a')
    beginRun(list, 5)
    recordProgress(list, 0, 'Second', 'b')
    recordProgress(list, 0, 'Stale', 'a')
    setRunAnswer(list, 0, 'Second', 'b')
    finishRun(list, 0, 'success', 'b')
    expect(
      chatRows(list, false)
        .map((r) => r.msg)
        .filter((m) => m.kind === 'assistant')
    ).toMatchObject([{ text: 'First' }, { text: 'Second', final: true }])
  })
  it('没有阶段文案也可按清单步骤回看长任务的实际操作', () => {
    const list: ChatMsg[] = []
    beginRun(list, 0, 'Task')
    for (const [index, title] of ['Check', 'Fix', 'Fix'].entries())
      applyChatToolEvent(
        list,
        0,
        { type: 'tool', name: 'edit', id: String(index), state: 'done' },
        title
      )
    setRunAnswer(list, 0, 'Done', 'r')
    finishRun(list, 0, 'success', 'r')
    expect(chatRows(list, false).map((r) => r.msg)).toMatchObject([
      { kind: 'user' },
      { kind: 'stage', title: 'Check' },
      { kind: 'stage', title: 'Fix' },
      { kind: 'activity' },
      { kind: 'assistant', text: 'Done' }
    ])
  })
  it('未调用工具时显示思考，交叠操作只展示最近仍在执行的一项', () => {
    const list: ChatMsg[] = []
    beginRun(list, 100, 'search')
    const event = (name: string, state: 'start' | 'done', id?: string) =>
      applyChatToolEvent(list, 0, { type: 'tool', name, state, id })
    event('pi-agent', 'start')
    list.push({ kind: 'assistant', text: 'starting' })
    expect(liveTool(list)).toBeUndefined()
    event('search', 'start', '1')
    event('read', 'start', '2')
    expect(liveTool(list)).toBe('2')
    event('read', 'done', '2')
    expect(liveTool(list)).toBe('1')
    event('search', 'done', '1')
    expect(liveTool(list)).toBeUndefined()
    event('pi-agent', 'done')
    list.push({ kind: 'assistant', text: 'partial' })
    setRunAnswer(list, 0, 'final reply', 'a')
    expect(liveTool(list)).toBeUndefined()
    finishRun(list, 0, 'success', 'a', undefined, 125_100)
    const rows = chatRows(JSON.parse(JSON.stringify(list)), false)
    expect(rows.map((r) => r.msg.kind)).toEqual(['user', 'activity', 'assistant'])
    expect(rows[1].msg).toMatchObject({
      state: 'success',
      elapsedMs: 125000,
      tools: [{ id: '1' }, { id: '2' }]
    })
    expect(rows[2]).toMatchObject({ i: list.length - 1, msg: { text: 'final reply', final: true } })
    expect(list.filter((m) => m.kind === 'tool')).toHaveLength(3)
  })

  it('追加指令、交互和交付文件保留，纯工具任务不展示中间发言', () => {
    const list: ChatMsg[] = []
    beginRun(list, 10, 'task')
    list.push(
      { kind: 'assistant', text: 'will check' },
      { kind: 'prompt', requestId: 'q', question: 'which?' },
      { kind: 'user', text: 'this one', steered: true },
      { kind: 'present', key: 'p', callId: 'p', turn: 1, files: [] }
    )
    expect(chatRows(list, true).map((r) => r.msg.kind)).toEqual([
      'user',
      'prompt',
      'user',
      'present',
      'activity'
    ])
    setRunAnswer(list, 0, '', 'a')
    finishRun(list, 0, 'success', 'a')
    expect(chatRows(list, false).map((r) => r.msg.kind)).toEqual([
      'user',
      'prompt',
      'user',
      'activity',
      'present'
    ])
  })

  it('同一会话的续跑单独计时，不覆盖之前的结果，重发仍用原始消息下标', () => {
    const list: ChatMsg[] = []
    beginRun(list, 10, 'task')
    setRunAnswer(list, 0, 'one', 'a')
    finishRun(list, 0, 'success', 'a', undefined, 2010)
    beginRun(list, 3000)
    setRunAnswer(list, 0, 'two', 'b')
    setRunAnswer(list, 0, 'late', 'a')
    finishRun(list, 0, 'success', 'b', undefined, 7000)
    const next = list.length
    beginRun(list, 9000, 'follow up')
    const rows = chatRows(list, true)
    expect(rows.map((r) => r.msg.kind)).toEqual([
      'user',
      'activity',
      'assistant',
      'activity',
      'assistant',
      'user',
      'activity'
    ])
    expect(rows[1].msg).toMatchObject({ elapsedMs: 2000 })
    expect(rows[2].msg).toMatchObject({ text: 'one' })
    expect(rows[3].msg).toMatchObject({ elapsedMs: 4000 })
    expect(rows[4].msg).toMatchObject({ text: 'two' })
    expect(rows[5].i).toBe(next)
  })

  it('失败和手动停止后收到 done 不覆盖终态，错误原因保留在正文', () => {
    const list: ChatMsg[] = []
    beginRun(list, 0, 'task')
    finishRun(list, 0, 'error', 'a', 'quota exceeded', 5000)
    finishRun(list, 0, 'success', 'a', undefined, 5100)
    beginRun(list, 6000, 'again')
    finishRun(list, 0, 'stopped', undefined, undefined, 7000)
    finishRun(list, 0, 'success', 'b', undefined, 10000)
    const rows = chatRows(list, false)
    expect(rows[1].msg).toMatchObject({ state: 'error', elapsedMs: 5000 })
    expect(rows[2].msg).toMatchObject({ kind: 'status', text: 'quota exceeded' })
    expect(rows.at(-1)?.msg).toMatchObject({ state: 'stopped', elapsedMs: 1000 })
  })

  it('旧会话没有时间时保留最后一条答案和操作记录，不编造耗时', () => {
    const list: ChatMsg[] = [
      { kind: 'user', text: 'legacy' },
      { kind: 'assistant', text: 'interim' },
      { kind: 'tool', name: 'read', key: 'tool:r', state: 'done' },
      { kind: 'assistant', text: 'answer', final: true },
      { kind: 'user', text: 'plain' },
      { kind: 'assistant', text: 'hello' }
    ]
    const rows = chatRows(list, false)
    expect(rows.map((r) => r.msg.kind)).toEqual([
      'user',
      'activity',
      'assistant',
      'user',
      'assistant'
    ])
    expect(rows[1].msg).toMatchObject({ state: 'success', elapsedMs: undefined })
    expect(rows[2].msg).toMatchObject({ text: 'answer' })
  })

  it('按完整秒计时，秒数补零，跨小时保留总分钟数', () => {
    expect(runDuration(999)).toEqual({ minutes: 0, seconds: '00' })
    expect(runDuration(60_001)).toEqual({ minutes: 1, seconds: '00' })
    expect(runDuration(3_725_999)).toEqual({ minutes: 62, seconds: '05' })
  })
})
