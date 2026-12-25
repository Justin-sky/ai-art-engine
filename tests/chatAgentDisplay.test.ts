import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { useChatHistory, type ChatMsg } from '../src/renderer/src/composables/useChatHistory'
import {
  useSessionModels,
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

describe('会话模型与推理强度', () => {
  const first: ChatModelChoice = {
    key: 'p1::model',
    providerId: 'p1',
    id: 'model',
    label: 'Model',
    providerLabel: 'Provider',
    levels: ['auto', 'low', 'high']
  }
  const second = { ...first, providerId: 'p2', key: 'p2::model' }
  const other = { ...second, id: 'other', key: 'p2::other' }

  function openChat(defaultKey = '') {
    const history = useChatHistory()
    history.setWorkspaceScope('studio', 'F:\\Studio')
    history.load('studio')
    const choices = ref<ChatModelChoice[]>([first, second, other])
    const models = useSessionModels(
      history.activeSession,
      choices,
      ref(defaultKey),
      history.persist
    )
    return { ...history, ...models, choices }
  }

  it('同名模型按服务商分别保留强度，选择自动后重启仍生效', () => {
    const chat = openChat()
    chat.selectLevel('high')
    chat.selectModel(second.key)
    expect(chat.thinkingLevel.value).toBe('auto')
    chat.selectLevel('low')
    chat.selectModel(other.key)
    expect(chat.thinkingLevel.value).toBe('auto')
    chat.selectModel(first.key)
    expect(chat.thinkingLevel.value).toBe('high')
    expect(openChat().thinkingLevel.value).toBe('high')
    chat.selectLevel('auto')
    expect(openChat().thinkingLevel.value).toBe('auto')
    chat.selectModel(second.key)
    expect(chat.thinkingLevel.value).toBe('low')
  })

  it('关闭再打开面板后，两个会话各自恢复供应商、模型和强度', () => {
    const chat = openChat()
    const a = chat.activeId.value
    chat.selectLevel('high')
    const b = chat.createWorkspaceSession().id
    expect(chat.thinkingLevel.value).toBe('high')
    chat.selectLevel('low')
    chat.selectModel(other.key)
    chat.selectLevel('low')

    const reopened = openChat()
    expect(reopened.activeId.value).toBe(b)
    expect(reopened.currentModel.value?.key).toBe(other.key)
    expect(reopened.thinkingLevel.value).toBe('low')
    reopened.activate(a)
    expect(reopened.currentModel.value?.key).toBe(first.key)
    expect(reopened.thinkingLevel.value).toBe('high')
    reopened.activate(b)
    reopened.selectModel(first.key)
    expect(reopened.thinkingLevel.value).toBe('low')
    reopened.selectLevel('auto')
    reopened.activate(a)
    expect(reopened.thinkingLevel.value).toBe('high')
  })

  it('跨工程发送与定时任务覆盖使用独立快照，不随前台会话变化', () => {
    const chat = openChat()
    const main = chat.activeId.value
    chat.selectModel(second.key)
    chat.selectLevel('high')
    const queued = chat.modelForRun(chat.activeSession.value)
    chat.addExternalProject('D:\\Games\\Client')
    chat.selectModel(other.key)
    chat.selectLevel('low')
    expect(chat.modelForRun(chat.getSessionById(main))).toEqual({
      providerId: 'p2',
      model: 'model',
      thinkingLevel: 'high'
    })
    expect(chat.modelForRun(chat.activeSession.value, first.key)).toEqual({
      providerId: 'p1',
      model: 'model'
    })
    expect(chat.currentModel.value?.key).toBe(other.key)
    expect(chat.thinkingLevel.value).toBe('low')
    chat.activateProjectSession('studio', main)
    chat.selectLevel('auto')
    expect(queued).toEqual({ providerId: 'p2', model: 'model', thinkingLevel: 'high' })
    expect(chat.modelForRun(chat.activeSession.value)).toEqual({ providerId: 'p2', model: 'model' })
  })

  it('旧会话优先沿用自身的请求模型，缺失时只读取旧版全局偏好', async () => {
    localStorage.setItem('studio.chat.model', second.key)
    localStorage.setItem('studio.chat.thinking.' + second.key, 'high')
    const old = useChatHistory()
    old.load('studio')
    const a = old.activeId.value
    old.commitContextUsed(200, a, { providerId: 'p2', requestedModelId: 'other', modelId: 'other' })
    old.create()
    const chat = openChat(first.key)
    expect(chat.currentModel.value?.key).toBe(second.key)
    expect(chat.thinkingLevel.value).toBe('high')
    chat.selectLevel('auto')
    expect(openChat().thinkingLevel.value).toBe('auto')
    chat.selectModel(first.key)
    chat.activate(a)
    await nextTick()
    expect(chat.currentModel.value?.key).toBe(other.key)
    expect(localStorage.getItem('studio.chat.model')).toBe(second.key)
    expect(localStorage.getItem('studio.chat.thinking.' + second.key)).toBe('high')
  })

  it('模型目录变化时只临时回退，刷新后恢复原选择和强度', async () => {
    const chat = openChat(second.key)
    expect(chat.currentModel.value?.key).toBe(second.key)
    chat.selectModel(first.key)
    chat.selectLevel('high')
    chat.choices.value = [{ ...first, levels: ['auto'] }]
    expect(chat.thinkingLevel.value).toBe('auto')
    chat.selectLevel('low')
    chat.choices.value = []
    expect(chat.currentModel.value).toBeUndefined()
    expect(chat.thinkingLevel.value).toBe('auto')
    chat.choices.value = [other, second]
    await nextTick()
    expect(chat.currentModel.value?.key).toBe(second.key)
    chat.choices.value = [first, second]
    expect(chat.currentModel.value?.key).toBe(first.key)
    expect(chat.thinkingLevel.value).toBe('high')
  })

  it('分叉与清空沿用之前的选择，但调整强度不影响原会话', () => {
    const chat = openChat()
    const original = chat.activeId.value
    chat.selectModel(other.key)
    chat.selectLevel('high')
    chat.forkSession('branch', [])
    expect(chat.currentModel.value?.key).toBe(other.key)
    chat.selectLevel('low')
    chat.rotateActive()
    expect(chat.currentModel.value?.key).toBe(other.key)
    expect(chat.thinkingLevel.value).toBe('low')
    chat.activate(original)
    expect(chat.thinkingLevel.value).toBe('high')
  })
})
