import { describe, expect, it } from 'vitest'
import { getChatContextWindow } from '../src/shared/chatModelContext'
import { readContextWindow } from '../src/shared/contextMetadata'
import {
  contextForSelection,
  contextRatio,
  type ContextSelection
} from '../src/renderer/src/features/chat/contextUsage'

describe('模型窗口来源', () => {
  it('优先完整窗口，兼容目录的数字字符串、嵌套字段与输入上限', () => {
    expect(
      readContextWindow({
        inputTokenLimit: 100,
        capabilities: { top_provider: { context_length: ' 123456 ' } }
      })
    ).toBe(123456)
    expect(readContextWindow({ max_model_len: 2048 })).toBe(2048)
    expect(readContextWindow({ inputTokenLimit: '1048576', outputTokenLimit: 8192 })).toBe(1048576)
    expect(readContextWindow({ limits: { max_input_tokens: 64000 } })).toBe(64000)
    for (const context_length of [0, -1, 1.25, '32k', NaN, Infinity, true, undefined]) {
      expect(
        readContextWindow({
          context_length,
          max_tokens: 123,
          max_output_tokens: 123,
          outputTokenLimit: 123
        })
      ).toBeUndefined()
    }
  })

  it.each([
    ['gpt-5.4', 1_050_000],
    ['gpt-6.1-sol', 1_050_000],
    ['gpt-6.1-terra', 1_050_000],
    ['gpt-6.2-sol', 1_050_000],
    ['gpt-5.2-codex', 400_000],
    ['gpt-5.4-mini', 400_000],
    ['gpt-5.4-mini-2026-03-17', 400_000],
    ['openai/gpt-5.4-mini:free', 400_000],
    ['gpt-4.1', 1_047_576],
    ['GPT-4o', 128_000],
    ['models/gemini-3-flash-preview', 1_048_576],
    ['gemini-4-carbon', 1_048_576],
    ['gemini-4-neon', 1_048_576],
    ['deepseek-flash', 1_048_576],
    ['claude-sonnet-4.6', 1_000_000],
    ['deepseek/deepseek-v4.1-flash', 1_048_576],
    ['gpt-5.4-unknown', undefined],
    ['unknown', undefined]
  ])('精确匹配型号 %s', (id, size) => {
    expect(getChatContextWindow(id)).toBe(size)
  })

  it('DeepSeek 官方旧别名与 OpenRouter 路由分开解析', () => {
    const provider = { providerKind: 'deepseek' } as const
    expect(getChatContextWindow('deepseek-v4.1-flash', provider)).toBe(
      getChatContextWindow('deepseek-flash', provider)
    )
  })
})

describe('聊天上下文圆环', () => {
  const selection: ContextSelection = {
    id: 'gpt-4o',
    providerKind: 'openai',
    providerId: 'a',
    catalog: {}
  }
  const session = {
    contextUsed: 120_000,
    contextSource: {
      providerId: 'a',
      requestedModelId: 'gpt-4o',
      modelId: 'gpt-4o-2024-08-06',
      contextWindow: 128_000
    }
  }
  const catalog = {
    'gpt-4o': { id: 'gpt-4o', name: 'GPT', capabilities: { context_length: 16_384 } }
  }

  it('切换型号或同名模型的服务商后不沿用旧用量，切回可恢复', () => {
    expect(contextForSelection({ ...selection, id: 'gpt-5.4-mini' }, false, session)).toMatchObject(
      { total: 400_000, used: undefined, estimated: true }
    )
    expect(
      contextForSelection({ ...selection, providerId: 'b', catalog }, false, session)
    ).toMatchObject({ total: 16_384, used: undefined, estimated: true })
    expect(contextForSelection(selection, false, session)).toMatchObject({
      total: 128_000,
      used: 120_000,
      estimated: false
    })
  })

  it('服务商新声明的限制优先于之前上报的窗口，包括带日期的版本快照', () => {
    expect(contextForSelection({ ...selection, catalog }, false, session).total).toBe(16_384)
    const id = 'openai/gpt-4o:free'
    const routed = { ...selection, id, catalog: { [id]: { ...catalog['gpt-4o'], id } } }
    const contextSource = { ...session.contextSource, requestedModelId: id }
    expect(contextForSelection(routed, false, { ...session, contextSource }).total).toBe(16_384)
  })

  it('工具和推理设置改变请求型号时重新计算用量与窗口', () => {
    const id = 'gpt-5.6-cyber'
    const modelId = 'gpt-5.6-sol'
    const contextSource = {
      providerId: 'a',
      requestedModelId: id,
      resolvedModelId: modelId,
      modelId
    }
    const saved = { ...session, contextSource }
    expect(contextForSelection({ ...selection, id }, true, saved)).toMatchObject({
      total: 1_050_000,
      used: 120_000
    })
    expect(contextForSelection({ ...selection, id }, false, saved)).toMatchObject({
      total: 400_000,
      used: undefined
    })
  })

  it('运行中自动回退时使用实际模型的容量，不沿用原型号限额', () => {
    const contextSource = {
      ...session.contextSource,
      modelId: 'gpt-5.4-mini',
      contextWindow: undefined,
      estimated: true
    }
    expect(
      contextForSelection({ ...selection, catalog }, false, { ...session, contextSource })
    ).toMatchObject({ modelId: 'gpt-5.4-mini', total: 400_000, used: 120_000, estimated: true })
  })

  it('不把未标记的历史记录或默认运行预算当作实测值', () => {
    expect(
      contextForSelection({ ...selection, id: 'private' }, false, { contextUsed: 50_000 })
    ).toMatchObject({ total: undefined, used: undefined, estimated: true })
    expect(contextRatio(200_000, undefined)).toBe(0)
    expect(contextRatio(1000, 400_000)).toBe(0.0025)
    expect(contextRatio(150_000, 100_000)).toBe(1.5)
  })
})
