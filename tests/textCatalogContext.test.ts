import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createProviderInstance,
  normalizeModelsSettings,
  syncModalityCatalogEntries,
  type CustomApiStyle
} from '../src/shared/modelProvider'
import type { ModelProviderAdapter } from '../src/main/services/modelProviders/types'
import { anthropicAdapter } from '../src/main/services/modelProviders/anthropic/adapter'
import { customAdapter } from '../src/main/services/modelProviders/custom/adapter'
import { dashscopeAdapter } from '../src/main/services/modelProviders/dashscope/adapter'
import { deepSeekAdapter } from '../src/main/services/modelProviders/deepseek/adapter'
import { googleAdapter } from '../src/main/services/modelProviders/google/adapter'
import { vllmAdapter } from '../src/main/services/modelProviders/localOpenAi'
import { miniMaxAdapter } from '../src/main/services/modelProviders/minimax/adapter'
import { modelScopeAdapter } from '../src/main/services/modelProviders/modelscope/adapter'
import { moonshotAdapter } from '../src/main/services/modelProviders/moonshot/adapter'
import { newApiAdapter } from '../src/main/services/modelProviders/newapi/adapter'
import { openAiAdapter } from '../src/main/services/modelProviders/openai/adapter'
import { openRouterAdapter } from '../src/main/services/modelProviders/openrouter/adapter'
import { volcengineArkAdapter } from '../src/main/services/modelProviders/volcengineArk/adapter'
import { xaiAdapter } from '../src/main/services/modelProviders/xai/adapter'
import { zhipuAdapter } from '../src/main/services/modelProviders/zhipu/adapter'

const { get } = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('axios', () => ({
  default: {
    create: () => ({ get, interceptors: { request: { use: vi.fn() } } }),
    get: async () => ({ data: {} }), // NewAPI public endpoint metadata
    isAxiosError: () => false
  }
}))
vi.mock('../src/main/services/projectService', () => ({ projectService: { isOpen: () => false } }))

function provider(adapter: ModelProviderAdapter, apiStyle?: CustomApiStyle) {
  return createProviderInstance(adapter.kind, {
    apiStyle,
    apiKey: 'test',
    baseUrl: 'https://gateway.example/v1'
  })
}

describe('text catalog context windows', () => {
  beforeEach(() => get.mockReset())

  const cases: [ModelProviderAdapter, string, CustomApiStyle?][] = [
    [openAiAdapter, 'gpt-4o-mini'],
    [anthropicAdapter, 'claude-3-5-sonnet-20241022'],
    [customAdapter, 'relay-chat', 'openai'],
    [customAdapter, 'relay-claude', 'anthropic'],
    [customAdapter, 'relay-gemini', 'gemini'],
    [deepSeekAdapter, 'deepseek-chat'],
    [moonshotAdapter, 'moonshot-v1-8k'],
    [xaiAdapter, 'grok-4'],
    [zhipuAdapter, 'glm-4-plus'],
    [newApiAdapter, 'relay-text'],
    [dashscopeAdapter, 'qwen-plus'],
    [modelScopeAdapter, 'Qwen/Qwen3-32B'],
    [miniMaxAdapter, 'MiniMax-M2'],
    [volcengineArkAdapter, 'doubao-seed-1-6']
  ]
  it.each(cases)('retains the endpoint limit for $0.kind / $1', async (adapter, id, style) => {
    get.mockResolvedValueOnce({
      data: { data: [{ id, capabilities: { context_window: '98304' }, private: 'omit' }] }
    })
    const models = await adapter.fetchCatalog(provider(adapter, style), 'text')
    const caps = models.find((model) => model.id === id)?.capabilities
    expect(caps?.context_length).toBe(98_304)
    expect(caps).not.toHaveProperty('private')
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('retains distinct Google input limits after prefix removal and settings reload', async () => {
    const instance = provider(googleAdapter)
    get.mockResolvedValueOnce({
      data: {
        models: [
          { name: 'models/gemini-2.5-flash', inputTokenLimit: 120000, outputTokenLimit: 8192 },
          { name: 'models/gemini-2.5-pro', inputTokenLimit: 320000 }
        ]
      }
    })
    const models = await googleAdapter.fetchCatalog(instance, 'text')
    const config = instance.modalities.text
    config.selectedModelIds = ['gemini-2.5-flash', 'gemini-2.5-pro']
    syncModalityCatalogEntries(config, models)
    const settings = normalizeModelsSettings(JSON.parse(JSON.stringify({ providers: [instance] })))
    const saved = settings.providers[0].modalities.text.catalog
    expect(saved?.['gemini-2.5-flash']?.capabilities?.context_length).toBe(120000)
    expect(saved?.['gemini-2.5-pro']?.capabilities?.context_length).toBe(320000)
  })

  it('keeps OpenRouter capability fields when taking the top provider limit', async () => {
    const architecture = { output_modalities: ['text'] }
    const reasoning = { mandatory: true, supported_efforts: ['max', 'high', 'low'] }
    get.mockResolvedValueOnce({
      data: {
        data: [
          {
            id: 'relay/chat',
            architecture,
            reasoning,
            supported_parameters: ['reasoning'],
            top_provider: { context_length: 48000 }
          }
        ]
      }
    })
    const models = await openRouterAdapter.fetchCatalog(provider(openRouterAdapter), 'text')
    expect(models[0].capabilities).toMatchObject({
      architecture,
      reasoning,
      supported_parameters: ['reasoning'],
      context_length: 48000
    })
  })

  it('keeps vLLM max_model_len and does not infer a window from output limits', async () => {
    get.mockResolvedValueOnce({
      data: {
        data: [
          { id: 'local', max_model_len: 16384 },
          { id: 'other', max_tokens: 4096, max_output_tokens: 4096 }
        ]
      }
    })
    const rows = await vllmAdapter.fetchCatalog(provider(vllmAdapter), 'text')
    expect(rows[0].capabilities).toEqual({ context_length: 16384 })
    expect(rows[1].capabilities).toBeUndefined()
  })
})
