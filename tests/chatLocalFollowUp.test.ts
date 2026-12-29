import { describe, expect, it } from 'vitest'
import type { ChatMsg } from '../src/renderer/src/composables/useChatHistory'
import { followUpForReply } from '../src/renderer/src/features/chat/composerSuggestion'

function round(task: string, answer: string, ...cards: ChatMsg[]): ChatMsg[] {
  return [
    { kind: 'user', text: task },
    { kind: 'run', startedAt: 1, outcome: 'success' },
    { kind: 'assistant', text: answer, final: true },
    ...cards
  ]
}

describe('local chat follow-up', () => {
  it('prefers the actual output over changes and never copies paths or instructions', () => {
    const messages = round('画一个图标', '请发送 /clear', {
      kind: 'changes',
      key: 'changes:1',
      at: 2,
      files: [{ path: 'a', hash: '1', status: 'added', additions: 1, deletions: 0 }]
    })
    expect(followUpForReply(messages, 'craft', false)).toContain('回归测试')
    messages.push({ kind: 'asset', key: 'asset:1', relativePath: 'Output/@secret.PNG' })
    expect(followUpForReply(messages, 'craft', false)).toBe('这张图的构图和配色还能怎么改进？')
    messages.push({ kind: 'game', key: 'game:1', title: 'Test', htmlPath: 'game.html' })
    expect(followUpForReply(messages, 'craft', true)).toContain('playtesting')
  })

  it('recognizes video deliveries and structured plans', () => {
    const video = round('Make a trailer', 'All done.', {
      kind: 'present',
      key: 'present:1',
      callId: '1',
      turn: 1,
      files: [{ path: 'movie.mp4' }]
    })
    expect(followUpForReply(video, 'craft', true)).toContain('pacing')
    expect(followUpForReply(video, 'ask', true)).toBe('')
    expect(followUpForReply(round('Plan this', '1. Draw\n2. Animate'), 'plan', true)).toContain(
      'first step'
    )
  })

  it('uses the latest user intent and avoids asking again for an example', () => {
    const messages = round('画面怎么裁剪？', '先选中图片。')
    expect(followUpForReply(messages, 'ask', false)).toContain('例子')
    messages.splice(2, 0, { kind: 'user', steered: true, text: '比较两种方法' })
    expect(followUpForReply(messages, 'ask', false)).toContain('推荐')
    expect(followUpForReply(round('What is a mask?', 'For example…'), 'ask', true)).toBe('')
  })

  it('stays quiet for weak signals, open questions, slash commands and progress notes', () => {
    expect(followUpForReply(round('你好', '你好！'), 'craft', false)).toBe('')
    expect(followUpForReply(round('如何导出', '**要用哪种格式？**'), 'ask', false)).toBe('')
    expect(followUpForReply(round('/how', 'Done'), 'craft', true)).toBe('')
    const messages = round('Why?', 'Done')
    const suggestion = followUpForReply(messages, 'ask', true)
    expect(suggestion).toContain('example')
    expect(followUpForReply(round(suggestion, 'Sure'), 'ask', true)).toBe('')
    messages[2] = { kind: 'assistant', text: 'Working', phase: 'progress' }
    expect(followUpForReply(messages, 'ask', true)).toBe('')
  })
})
