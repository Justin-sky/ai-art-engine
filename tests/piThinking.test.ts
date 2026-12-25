import { Agent } from '@earendil-works/pi-agent-core'
import { describe, expect, it, vi } from 'vitest'
import { createProviderInstance, type ModelProviderKind } from '../src/shared/modelProvider'
import { getPiThinkingLevels, type PiThinkingLevel } from '../src/shared/piThinking'
import { runPiAgentWithSelfHealing } from '../src/main/agent/piSelfHealing'
import {
  enforceOpenAiToolsLimitPayload,
  piMultiApiStreamFn,
  resolvePiModelFromProviders
} from '../src/main/agent/piModelResolver'

// 走真实的 Agent、Pi 流适配和 onPayload 守卫，仅截获最终 HTTP 请求。
function createTestAgent(
  providerKind: ModelProviderKind,
  modelId: string,
  thinkingLevel: PiThinkingLevel | undefined,
  options: { hasTools?: boolean; capabilities?: Record<string, unknown>; baseUrl?: string } = {}
) {
  const { hasTools = true, capabilities, baseUrl } = options
  const provider = createProviderInstance(providerKind, { apiKey: 'test-key' })
  if (baseUrl) provider.baseUrl = baseUrl
  if (capabilities) {
    provider.modalities.text.catalog = { [modelId]: { id: modelId, name: modelId, capabilities } }
  }
  const resolved = resolvePiModelFromProviders([provider], {
    providerId: provider.id,
    modelId,
    thinkingLevel,
    hasTools
  })!
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(
      new Response('data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    )
  const agent = new Agent({
    initialState: {
      model: resolved.model,
      thinkingLevel: resolved.thinkingLevel,
      tools: hasTools
        ? [
            {
              name: 'app_status',
              label: 'status',
              description: 'status',
              parameters: { type: 'object', properties: {} },
              execute: async () => ({ content: [], details: {} })
            }
          ]
        : []
    },
    getApiKey: () => resolved.apiKey,
    streamFn: (model, context, options) =>
      piMultiApiStreamFn(model, context, { ...options, fetch }),
    onPayload: (payload, model) => enforceOpenAiToolsLimitPayload(payload, 128, 4096, model)
  })
  return { agent, fetch }
}

async function request(...args: Parameters<typeof createTestAgent>) {
  const { agent, fetch } = createTestAgent(...args)
  await agent.prompt('检查应用状态')
  expect(fetch, agent.state.errorMessage).toHaveBeenCalledOnce()
  const [url, init] = fetch.mock.calls[0]
  const body = JSON.parse(String(init?.body))
  if (agent.state.tools.length) expect(body.tools).toHaveLength(1)
  return { url: String(url), body }
}

describe('Pi 推理强度', () => {
  it('只提供模型支持的强度，优先使用供应商目录', () => {
    expect(getPiThinkingLevels('unlisted-model')).toEqual(['auto'])
    expect(getPiThinkingLevels('gpt-4o')).toEqual(['auto'])
    expect(getPiThinkingLevels('models/gemini-3.1-pro-preview')).toEqual([
      'auto',
      'low',
      'medium',
      'high'
    ])
    expect(getPiThinkingLevels('google/gemini-3-flash-preview')).toContain('minimal')
    expect(getPiThinkingLevels('gemini-flash-latest')).toContain('high')
    expect(getPiThinkingLevels('gpt-5.1')).not.toContain('xhigh')
    expect(getPiThinkingLevels('gpt-5-mini')).not.toContain('off')
    expect(getPiThinkingLevels('gpt-5.4', { reasoning: false })).toEqual(['auto'])
    expect(
      getPiThinkingLevels('my-model', { supported_reasoning_efforts: ['none', 'high'] })
    ).toEqual(['auto', 'off', 'high'])
  })

  it('Gemini 兼容层传递指定强度，自动与不支持的选项保持默认行为', async () => {
    const id = 'models/gemini-3-flash-preview'
    expect((await request('google', id, 'minimal')).body.reasoning_effort).toBe('minimal')
    expect((await request('google', 'gemini-2.5-flash', 'off')).body.reasoning_effort).toBe('none')
    for (const level of ['auto', 'off', 'xhigh'] as const) {
      expect((await request('google', id, level)).body).not.toHaveProperty('reasoning_effort')
    }
  })

  it('官方 GPT 带工具时用 Responses 保留所选模型与强度，自动模式沿用原兼容策略', async () => {
    const explicit = await request('openai', 'gpt-6.1-sol', 'xhigh')
    expect(explicit.url).toMatch(/\/responses$/)
    expect(explicit.body).toMatchObject({ model: 'gpt-6.1-sol', reasoning: { effort: 'xhigh' } })
    expect(explicit.body).not.toHaveProperty('reasoning_effort')
    const auto = await request('openai', 'gpt-6.1-sol', 'auto')
    expect(auto.url).toMatch(/\/chat\/completions$/)
    expect(auto.body).toMatchObject({ model: 'gpt-6.1-terra', reasoning_effort: 'none' })
    expect((await request('openai', 'gpt-5-mini', 'minimal')).body.reasoning.effort).toBe('minimal')
    expect(
      (await request('openai', 'gpt-5.4', 'off', { hasTools: false })).body.reasoning_effort
    ).toBe('none')
  })

  it('兼容代理保留显式强度，OpenRouter 使用嵌套参数', async () => {
    const relay = await request('custom', 'gpt-5.4', 'medium')
    expect(relay.body.reasoning_effort).toBe('medium')
    const router = await request('openrouter', 'openai/gpt-5.4', 'high')
    expect(router.body.reasoning.effort).toBe('high')
    expect(router.body).not.toHaveProperty('reasoning_effort')
  })

  it.each([
    { id: 'z-ai/glm-5.4', efforts: ['max', 'high', 'low'], top: 'max' },
    { id: 'minimax/minimax-m4', efforts: ['max', 'xhigh', 'high', 'medium', 'low'], top: 'xhigh' }
  ])('OpenRouter $id 保留自动推理，按目录校验手动强度', async ({ id, efforts, top }) => {
    const capabilities = {
      supported_parameters: ['reasoning', 'tools'],
      reasoning: { mandatory: true, supported_efforts: efforts }
    }
    const levels = getPiThinkingLevels(id, capabilities, 'openrouter')
    expect(levels).not.toContain('off')
    expect(levels.includes('medium')).toBe(efforts.includes('medium'))
    // 界面选择自动时省略强度，旧会话可能仍传来模型不支持的 off。
    for (const level of [undefined, 'auto', 'off'] as const) {
      const { body } = await request('openrouter', id, level, { capabilities })
      expect(body.model).toBe(id)
      expect(body).not.toHaveProperty('reasoning')
      expect(body).not.toHaveProperty('reasoning_effort')
    }
    const high = await request('openrouter', id, 'high', { capabilities })
    expect(high.body.reasoning).toEqual({ effort: 'high' })
    const medium = await request('openrouter', id, 'medium', { capabilities })
    expect(medium.body.reasoning).toEqual(
      efforts.includes('medium') ? { effort: 'medium' } : undefined
    )
    const xhigh = await request('openrouter', id, 'xhigh', { capabilities })
    expect(xhigh.body.reasoning).toEqual({ effort: top })
  })

  it('OpenRouter 旧目录只有 supported_parameters 时，无工具的自动请求也不关闭推理', async () => {
    const { body } = await request('openrouter', 'minimax/minimax-m3', 'auto', {
      hasTools: false,
      capabilities: { supported_parameters: ['reasoning'] }
    })
    expect(body).not.toHaveProperty('reasoning')
    expect(body).not.toHaveProperty('reasoning_effort')
  })

  it('OpenRouter 强制推理优先于模型名和冲突的档位，区分未声明与不限档位', () => {
    const levels = (reasoning: Record<string, unknown>) =>
      getPiThinkingLevels('openai/gpt-5.4', { reasoning }, 'openrouter')
    expect(levels({ mandatory: true, supported_efforts: ['none', 'high'] })).toEqual([
      'auto',
      'high'
    ])
    expect(levels({ mandatory: true })).toEqual(['auto'])
    expect(levels({ mandatory: true, supported_efforts: null })).not.toContain('off')
    expect(levels({ mandatory: true, supported_efforts: null })).toContain('medium')
  })

  it('OpenRouter 在模型支持关闭且用户明确选择关闭时才发送 none', async () => {
    const capabilities = {
      supported_parameters: ['reasoning'],
      reasoning: { mandatory: false, supported_efforts: ['none', 'high'] }
    }
    const id = 'vendor/optional-reasoning'
    expect((await request('openrouter', id, 'auto', { capabilities })).body).not.toHaveProperty(
      'reasoning'
    )
    expect((await request('openrouter', id, 'off', { capabilities })).body.reasoning).toEqual({
      effort: 'none'
    })
  })

  const autoRoutes: [ModelProviderKind, string, string?][] = [
    ['anthropic', 'claude-sonnet-4-6'],
    ['deepseek', 'deepseek-v4-pro'],
    ['zhipu', 'glm-5.4'],
    ['google', 'gemini-3-flash-preview'],
    ['openai', 'gpt-5-mini'],
    ['openrouter', 'z-ai/glm-5.4'],
    ['moonshot', 'kimi-k2.5'],
    ['xai', 'grok-4'],
    ['volcengine-ark', 'doubao-seed'],
    ['minimax', 'MiniMax-M3'],
    ['dashscope', 'qwen3-32b'],
    ['modelscope', 'Qwen/Qwen3-32B'],
    ['magicrouter', 'glm-5.4'],
    ['newapi', 'glm-5.4', 'https://gateway.example/v1'],
    ['ollama', 'qwen3:14b'],
    ['vllm', 'Qwen/Qwen3-32B'],
    ['lmstudio', 'qwen3'],
    ['custom', 'glm-5.4', 'https://api.z.ai/api/paas/v4'],
    ['custom', 'minimax/minimax-m4', 'https://openrouter.ai/api/v1'],
    ['custom', 'deepseek-v4-pro', 'https://api.deepseek.com/anthropic'],
    ['custom', 'qwen3', 'https://api.together.xyz/v1']
  ]
  it.each(autoRoutes)('%s %s 自动模式不会主动要求关闭推理', async (kind, id, baseUrl) => {
    // 分别验证只知道模型名、目录明确启用 SDK 推理分支的情况。
    for (const capabilities of [undefined, { supported_parameters: ['reasoning'] }]) {
      for (const hasTools of [false, true]) {
        const { body } = await request(kind, id, undefined, { baseUrl, capabilities, hasTools })
        expect(body.thinking?.type).not.toBe('disabled')
        expect(body.enable_thinking).not.toBe(false)
        expect(body.reasoning?.enabled).not.toBe(false)
        expect(body.reasoning?.effort).not.toBe('none')
        expect(body.reasoning_effort).not.toBe('none')
      }
    }
  })

  it('MiniMax 直连的默认地址和自填 /v1 地址只拼接一次版本号', async () => {
    const direct = await request('minimax', 'MiniMax-M3', 'auto')
    expect(direct.url).toBe('https://api.minimaxi.com/v1/chat/completions')
    const versioned = await request('minimax', 'MiniMax-M3', 'auto', {
      baseUrl: 'https://api.minimax.io/v1/'
    })
    expect(versioned.url).toBe('https://api.minimax.io/v1/chat/completions')
  })

  it('代理切换到 Responses 时保留 minimal，仅在两种协议均不支持时提示降级', async () => {
    const { agent, fetch } = createTestAgent('custom', 'gpt-5-mini', 'minimal')
    fetch
      .mockResolvedValueOnce(
        new Response('Function tools with reasoning_effort are not supported', { status: 400 })
      )
      .mockResolvedValueOnce(new Response('Not found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
          {
            headers: { 'Content-Type': 'text/event-stream' }
          }
        )
      )
    const onStatus = vi.fn()
    await runPiAgentWithSelfHealing({ agent, prompt: '检查状态', onStatus, maxTransientRetries: 0 })
    expect(agent.state.errorMessage).toBeUndefined()
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
    expect(bodies[0].reasoning_effort).toBe('minimal')
    expect(bodies[1].reasoning.effort).toBe('minimal')
    expect(bodies[2].reasoning_effort).toBe('none')
    expect(onStatus).toHaveBeenCalledWith(expect.stringContaining('本次已关闭推理'), 'warn')
  })

  it('DeepSeek 区分开关及强度，Claude 新版使用自适应推理', async () => {
    const deep = await request('deepseek', 'deepseek-flash', 'xhigh')
    expect(deep.body).toMatchObject({ thinking: { type: 'enabled' }, reasoning_effort: 'max' })
    const off = await request('deepseek', 'deepseek-v4-pro', 'off')
    expect(off.body.thinking).toEqual({ type: 'disabled' })
    expect(off.body).not.toHaveProperty('reasoning_effort')
    const claude = await request('anthropic', 'claude-sonnet-4-6', 'medium')
    expect(claude.body).toMatchObject({
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' }
    })
    const claudeOff = await request('anthropic', 'claude-sonnet-4-6', 'off')
    expect(claudeOff.body.thinking).toEqual({ type: 'disabled' })
  })
})
