import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref } from 'vue'
import type { ChatMsg } from '../src/renderer/src/composables/useChatHistory'
import { useLiveTool, type ToolPreview } from '../src/renderer/src/features/chat/liveTool'
import { chatRows } from '../src/renderer/src/features/chat/runActivity'
import { applyChatToolEvent, toolCallKey } from '../src/renderer/src/features/chat/toolEvent'

function fixture() {
  const scope = effectScope()
  const messages = reactive<ChatMsg[]>([])
  const live = ref(true)
  const waiting = ref(false)
  const preview = ref<ToolPreview>()
  const visible = scope.run(() =>
    useLiveTool(
      () => {
        const row = chatRows(messages, live.value).at(-1)?.msg
        return row?.kind === 'activity' && live.value && !waiting.value ? row.tools : []
      },
      () => preview.value
    )
  )!
  function event(id: string, state: 'start' | 'done' | 'error', name = 'read') {
    applyChatToolEvent(messages, 0, {
      type: 'tool',
      id,
      name,
      state,
      ...(state === 'start' ? { args: JSON.stringify({ path: id + '.ts' }) } : {})
    })
  }
  return { visible, event, preview, waiting, live, scope }
}

describe('单行操作提示', () => {
  it('matches progress to the correct active tool when parent and child reuse a call ID', () => {
    const messages: ChatMsg[] = []
    const tool = { type: 'tool', name: 'bash', id: 'call_0', state: 'start' } as const
    applyChatToolEvent(messages, 0, tool)
    applyChatToolEvent(messages, 0, { ...tool, parentId: 'child' })
    const update = { type: 'shell_progress', id: 'call_0', command: 'npm test' } as const
    const child = toolCallKey({ ...update, parentId: 'child' })
    expect(child).not.toBe(toolCallKey(update))
    expect(messages).toMatchObject([{ key: toolCallKey(update) }, { key: child }])
  })

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('即使一次渲染前已读完文件，也能看到文件名，短暂保留后恢复空闲', async () => {
    const { event, visible, scope } = fixture()
    event('pi', 'start', 'pi-agent')
    event('source', 'start')
    event('source', 'done')
    await nextTick()
    expect(visible.value).toMatchObject({ name: 'read', args: '{"path":"source.ts"}' })
    vi.advanceTimersByTime(1499)
    expect(visible.value?.name).toBe('read')
    vi.advanceTimersByTime(1)
    expect(visible.value).toBeUndefined()
    scope.stop()
  })

  it('新操作马上取代旧提示，先前的计时器不会抹掉正在执行的操作', async () => {
    const { event, visible, preview, scope } = fixture()
    event('one', 'start')
    event('one', 'done')
    await nextTick()
    vi.advanceTimersByTime(250)
    preview.value = { type: 'tool_preview', name: 'edit', args: '{"path":"two.ts"}' }
    await nextTick()
    expect(visible.value).toBe(preview.value)
    event('two', 'start', 'edit')
    await nextTick()
    expect(visible.value).toMatchObject({ kind: 'tool', name: 'edit', state: 'start' })
    preview.value = undefined
    vi.advanceTimersByTime(5000)
    expect(visible.value?.name).toBe('edit')
    event('two', 'done', 'edit')
    await nextTick()
    expect(visible.value).toBeUndefined()
    scope.stop()
  })

  it('并发工具结束时先显示仍在执行的操作，等待确认和任务完成立即让位', async () => {
    const { event, visible, waiting, live, scope } = fixture()
    event('one', 'start')
    event('two', 'start', 'edit')
    await nextTick()
    expect(visible.value?.name).toBe('edit')
    event('two', 'done', 'edit')
    await nextTick()
    expect(visible.value?.name).toBe('read')
    waiting.value = true
    await nextTick()
    expect(visible.value).toBeUndefined()
    waiting.value = false
    event('one', 'done')
    await nextTick()
    live.value = false
    await nextTick()
    expect(visible.value).toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)
    scope.stop()
  })

  it('失败不会继续显示执行中，离开会话会清理计时器', async () => {
    const { event, visible, scope } = fixture()
    event('one', 'start')
    event('one', 'error')
    await nextTick()
    expect(visible.value).toBeUndefined()
    event('two', 'start')
    event('two', 'done')
    await nextTick()
    expect(vi.getTimerCount()).toBe(1)
    scope.stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})
