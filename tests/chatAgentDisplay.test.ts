import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { useChatHistory, type ChatMsg } from '../src/renderer/src/composables/useChatHistory'
import {
  useModelThinking,
  type ChatModelChoice
} from '../src/renderer/src/features/chat/modelThinking'
import { applyChatToolEvent } from '../src/renderer/src/features/chat/toolEvent'

beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size
    }
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('对话工具记录', () => {
  const call = { type: 'tool', id: 'call_0', name: 'read' } as const
  const args = '{"path":"index.ts"}'

  it('按父调用分开合并结果，保留参数、步骤和同一轮复用 ID 的前一次输出', () => {
    const list: ChatMsg[] = []
    applyChatToolEvent(list, 0, { ...call, state: 'start', args, steps: ['Read index.ts'] })
    applyChatToolEvent(list, 0, { ...call, state: 'start', parentId: 'child', args })
    applyChatToolEvent(list, 0, { ...call, state: 'done', output: 'first' })
    applyChatToolEvent(list, 0, { ...call, state: 'error', parentId: 'child', output: 'failed' })
    applyChatToolEvent(list, 0, { ...call, state: 'start', args: '{"path":"next.ts"}' })
    applyChatToolEvent(list, 0, { ...call, state: 'done', output: 'next' })
    expect(list).toMatchObject([
      { state: 'done', output: 'first', args, steps: ['Read index.ts'] },
      { state: 'error', output: 'failed', parentId: 'child', args },
      { state: 'done', output: 'next', args: '{"path":"next.ts"}' }
    ])
    applyChatToolEvent(list, list.length, { ...call, state: 'done', output: 'another turn' })
    expect(list).toHaveLength(4)
  })

  it.each([false, true])(
    '重开会话后能读回结果，存储空间不足时保留对话和工具参数（超限 %s）',
    (full) => {
      const history = useChatHistory()
      history.load()
      const list: ChatMsg[] = [{ kind: 'user', text: 'Read index.ts' }]
      applyChatToolEvent(list, 1, { ...call, state: 'start', args })
      applyChatToolEvent(list, 1, { ...call, state: 'done', output: 'test output' })
      if (full) {
        const write = localStorage.setItem
        localStorage.setItem = (key, value) => {
          if (value.includes('test output')) throw new Error('QuotaExceededError')
          write(key, value)
        }
      }
      history.commitMessages(list)
      history.persist()
      const restored = useChatHistory()
      restored.load()
      const saved = restored.activeSession.value?.messages
      expect(saved).toMatchObject([list[0], { kind: 'tool', state: 'done', args }])
      if (full) expect(saved?.[1]).not.toHaveProperty('output')
      else expect(saved?.[1]).toHaveProperty('output', 'test output')
      expect(list[1]).toHaveProperty('output', 'test output')
    }
  )
})

describe('推理强度菜单', () => {
  const first: ChatModelChoice = {
    key: 'p1::model',
    label: 'Model',
    providerLabel: 'Provider',
    levels: ['auto', 'low', 'high']
  }

  it('按服务商和模型分别保存，恢复自动后清除偏好', () => {
    const model = ref<ChatModelChoice>(first)
    const current = computed(() => model.value)
    const { level, selectLevel } = useModelThinking(current)
    selectLevel('high')
    model.value = { ...first, key: 'p2::model' }
    expect(level.value).toBe('auto')
    selectLevel('low')
    model.value = { ...first, key: 'p2::model2' }
    expect(level.value).toBe('auto')
    model.value = first
    expect(level.value).toBe('high')
    expect(useModelThinking(current).level.value).toBe('high')
    selectLevel('auto')
    expect(useModelThinking(current).level.value).toBe('auto')
    model.value = { ...first, key: 'p2::model' }
    expect(level.value).toBe('low')
  })

  it('新目录撤掉强度或当前没有模型时不使用之前的选择', () => {
    const model = ref<ChatModelChoice | undefined>(first)
    const { level, selectLevel } = useModelThinking(computed(() => model.value))
    selectLevel('high')
    model.value = { ...first, levels: ['auto'] }
    expect(level.value).toBe('auto')
    selectLevel('low')
    expect(level.value).toBe('auto')
    model.value = undefined
    expect(level.value).toBe('auto')
  })
})
