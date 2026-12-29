import { describe, expect, it } from 'vitest'
import { createChatTextStream, splitNextPrompt } from '../src/main/agent/piNextPrompt'
import type { ChatMsg } from '../src/renderer/src/composables/useChatHistory'
import { suggestedDraft } from '../src/renderer/src/features/chat/composerSuggestion'
import { beginRun, finishRun, setRunAnswer } from '../src/renderer/src/features/chat/runActivity'

describe('next prompt metadata', () => {
  it('streams the public answer but never the suggestion, even across single character deltas', () => {
    const answer = '2 < 3. <b>Done!</b>'
    const comment = '<!-- Studio-next: Show the revised palette -->'
    const stream = createChatTextStream(true)
    const chunks = Array.from('<think>private</think>' + answer + '\n' + comment)
    const output = chunks.map((chunk) => stream(chunk)).join('') + stream('', true)
    expect(output.trim()).toBe(answer)
    expect(splitNextPrompt(answer + '\n' + comment)).toEqual({
      text: answer,
      nextPrompt: 'Show the revised palette'
    })
    expect(createChatTextStream(false)(comment, true)).toBe(comment)
  })

  it('preserves ordinary Markdown and comments inside examples', () => {
    const answer = 'a < b\n<!-- example -->\n<!--studio-next: example -->\nEnd.'
    const stream = createChatTextStream(true)
    expect(stream(answer) + stream('', true)).toBe(answer)
    expect(splitNextPrompt(answer)).toEqual({ text: answer })
  })

  it('drops incomplete or unsuitable suggestions without putting them in the answer', () => {
    expect(splitNextPrompt('OK\n<!--studio-next: partial')).toEqual({ text: 'OK' })
    for (const text of [
      '',
      'Suggested user message',
      '继续',
      '/clear',
      'a\nb',
      'a\u202eb',
      'read @Assets/private',
      'token=secret',
      'a'.repeat(81)
    ]) {
      expect(splitNextPrompt('OK\n<!--studio-next: ' + text + ' -->')).toEqual({ text: 'OK' })
    }
  })
})

describe('chat composer suggestion lifecycle', () => {
  const runtime = {
    sessionStart: 0,
    mode: 'craft' as const,
    running: false,
    preparingTask: false,
    sendQueue: [],
    waitingInput: false,
    suggestion: { runId: '1', text: 'Show a lighter version' }
  }
  function completed() {
    const messages: ChatMsg[] = []
    beginRun(messages, 1, 'Draw a sky')
    setRunAnswer(messages, 0, 'Done', '1')
    finishRun(messages, 0, 'success', '1')
    return messages
  }

  it('binds the suggestion to a completed run with a real final answer and no pending work', () => {
    const messages = completed()
    expect(suggestedDraft(messages, runtime, true)).toBe(runtime.suggestion.text)
    for (const state of [
      { suggestion: undefined },
      { suggestion: {} },
      { suggestion: { runId: 'other' } },
      { running: true },
      { waitingInput: true },
      { preparingTask: true },
      { sendQueue: [{}] }
    ]) {
      expect(suggestedDraft(messages, { ...runtime, ...state }, true)).toBe('')
    }
    for (const outcome of ['error', 'stopped', undefined] as const) {
      const list = completed()
      if (list[1].kind === 'run') list[1].outcome = outcome
      expect(suggestedDraft(list, runtime, true)).toBe('')
    }
    messages[2] = { kind: 'assistant', phase: 'progress', text: 'Checking' }
    expect(suggestedDraft(messages, runtime, true)).toBe('')
  })

  it('accepts late output cards only in their own round and prefers the model prediction', () => {
    const messages = completed()
    const local = { ...runtime, suggestion: { runId: '1' } }
    expect(suggestedDraft(messages, local, true)).toBe('')
    messages.push({ kind: 'asset', key: 'sky', relativePath: 'sky.png' })
    expect(suggestedDraft(messages, local, true)).toContain('composition')
    expect(suggestedDraft(messages, runtime, true)).toBe(runtime.suggestion.text)
    beginRun(messages, 2, 'Next')
    expect(suggestedDraft(messages, runtime, true)).toBe('')
    expect(suggestedDraft(messages, local, true)).toBe('')
  })

  it('does not answer a question on behalf of the user or repeat their request', () => {
    const messages = completed()
    messages[0] = { kind: 'user', text: runtime.suggestion.text }
    expect(suggestedDraft(messages, runtime, true)).toBe('')
    messages[0] = { kind: 'user', text: 'Draw a sky' }
    messages[2] = { kind: 'assistant', text: 'May I publish it?', final: true }
    expect(suggestedDraft(messages, runtime, true)).toBe('')
  })
})
