import { describe, expect, it } from 'vitest'
import {
  catalogEntryFromModel,
  classifyVolcengineArkModelModality,
  createEmptyModalityMap,
  createEmptyModelsSettings,
  createProviderInstance,
  findProviderById,
  isKlingProvider,
  isMiniMaxProvider,
  isVolcengineArkProvider,
  DASHSCOPE_DEFAULT_BASE_URL,
  isDashScopeProvider,
  isModelScopeProvider,
  KLING_DEFAULT_BASE_URL,
  MINIMAX_DEFAULT_BASE_URL,
  MODELSCOPE_DEFAULT_BASE_URL,
  normalizeModelsSettings,
  pickActiveProvider,
  syncModalityCatalogEntries,
  VOLCENGINE_ARK_DEFAULT_BASE_URL,
  withSavedTextContext
} from '../src/shared/modelProvider'

describe('text model context snapshots', () => {
  const model = { id: 'chat', name: 'Chat', modality: 'text' } as const
  const saved = {
    id: model.id,
    name: model.name,
    capabilities: { context_length: 500_000, reasoning: true }
  }

  it('keeps the window when reselecting a static row or adding the same ID manually', () => {
    const restored = withSavedTextContext(model, saved)
    expect(catalogEntryFromModel(restored).capabilities).toEqual({ context_length: 500_000 })
    expect(catalogEntryFromModel(model, saved)).toEqual(catalogEntryFromModel(restored))
    expect(model).not.toHaveProperty('capabilities')
  })

  it('preserves missing windows and replaces them when a refresh supplies a new limit', () => {
    const provider = createProviderInstance('custom')
    const text = provider.modalities.text
    text.selectedModelIds = [model.id]
    text.catalog = { chat: saved }
    syncModalityCatalogEntries(text, [model])
    expect(text.catalog?.chat.capabilities).toEqual({ context_length: 500_000 })
    syncModalityCatalogEntries(text, [
      { ...model, capabilities: { context_length: 0, reasoning: false } }
    ])
    expect(text.catalog?.chat.capabilities).toEqual({ context_length: 500_000, reasoning: false })
    syncModalityCatalogEntries(text, [{ ...model, capabilities: { inputTokenLimit: '128000' } }])
    const restored = normalizeModelsSettings({ providers: [provider] }).providers[0].modalities.text
    expect(restored.catalog?.chat.capabilities?.context_length).toBe(128_000)
  })

  it('does not copy a window to another ID or to a non-text catalog', () => {
    expect(catalogEntryFromModel({ ...model, id: 'other' }, saved).capabilities).toBeUndefined()
    expect(
      catalogEntryFromModel({ ...model, modality: 'image' }, saved).capabilities
    ).toBeUndefined()
  })

  it('migrates an OpenAI text alias with its snapshot and prefers the canonical entry', () => {
    const provider = createProviderInstance('openai')
    const text = provider.modalities.text
    const alias = 'gpt-6.1'
    const id = 'gpt-6.1-sol'
    text.selectedModelIds = [alias]
    text.catalog = { [alias]: { ...saved, id: alias } }
    const reload = () =>
      normalizeModelsSettings({ providers: [provider] }).providers[0].modalities.text
    expect(reload().catalog?.[id]?.capabilities?.context_length).toBe(500_000)
    text.catalog[id] = { id, name: id, capabilities: { context_length: 272_000 } }
    expect(reload().catalog?.[id]?.capabilities?.context_length).toBe(272_000)
  })
})

describe('normalizeModelsSettings', () => {
  it('normalizes providers list', () => {
    const next = normalizeModelsSettings({
      providers: [
        {
          id: 'p1',
          providerKind: 'openrouter',
          label: 'OR',
          apiKey: 'sk-test',
          baseUrl: 'https://openrouter.ai/api/v1',
          enabled: true,
          modalities: {
            text: { selectedModelIds: ['a'], defaultModelId: 'a' },
            image: { selectedModelIds: [], defaultModelId: '' },
            video: { selectedModelIds: [], defaultModelId: '' },
            audio: { selectedModelIds: [], defaultModelId: '' }
          }
        }
      ]
    })
    expect(next.providers).toHaveLength(1)
    expect(next.providers[0].modalities.text.selectedModelIds).toEqual(['a'])
  })

  it('persists video catalog capabilities including supported_frame_images', () => {
    const next = normalizeModelsSettings({
      providers: [
        {
          id: 'p1',
          providerKind: 'openrouter',
          apiKey: 'sk',
          modalities: {
            video: {
              selectedModelIds: ['bytedance/seedance-2.0'],
              defaultModelId: 'bytedance/seedance-2.0',
              catalog: {
                'bytedance/seedance-2.0': {
                  id: 'bytedance/seedance-2.0',
                  name: 'Seedance 2.0',
                  capabilities: {
                    supported_resolutions: ['720p', '1080p'],
                    supported_frame_images: ['first_frame', 'last_frame']
                  }
                },
                orphan: {
                  id: 'orphan',
                  name: 'gone',
                  capabilities: { supported_resolutions: ['480p'] }
                }
              }
            }
          }
        }
      ]
    })
    const video = next.providers[0].modalities.video
    expect(video.catalog?.['bytedance/seedance-2.0']?.capabilities).toEqual({
      supported_resolutions: ['720p', '1080p'],
      supported_frame_images: ['first_frame', 'last_frame']
    })
    expect(video.catalog?.orphan).toBeUndefined()
  })

  it('keeps volcengine-ark provider kind and default base url', () => {
    const next = normalizeModelsSettings({
      providers: [
        {
          id: 'ark1',
          providerKind: 'volcengine-ark',
          label: '',
          apiKey: 'ark-key',
          baseUrl: '',
          enabled: true
        }
      ]
    })
    expect(next.providers[0].providerKind).toBe('volcengine-ark')
    expect(next.providers[0].label).toBe('火山方舟')
    expect(next.providers[0].baseUrl).toBe(VOLCENGINE_ARK_DEFAULT_BASE_URL)
  })

  it('keeps kling provider kind and default base url', () => {
    const next = normalizeModelsSettings({
      providers: [
        {
          id: 'kling1',
          providerKind: 'kling',
          label: '',
          apiKey: 'ak',
          baseUrl: '',
          enabled: true
        }
      ]
    })
    expect(next.providers[0].providerKind).toBe('kling')
    expect(next.providers[0].label).toBe('可灵')
    expect(next.providers[0].baseUrl).toBe(KLING_DEFAULT_BASE_URL)
    expect(isKlingProvider(next.providers[0])).toBe(true)
  })

  it('keeps minimax provider kind and default base url', () => {
    const next = normalizeModelsSettings({
      providers: [
        {
          id: 'mm1',
          providerKind: 'minimax',
          label: '',
          apiKey: 'mm-key',
          baseUrl: '',
          enabled: true
        }
      ]
    })
    expect(next.providers[0].providerKind).toBe('minimax')
    expect(next.providers[0].label).toBe('MiniMax')
    expect(next.providers[0].baseUrl).toBe(MINIMAX_DEFAULT_BASE_URL)
    expect(isMiniMaxProvider(next.providers[0])).toBe(true)
  })

  it('keeps dashscope provider kind and default base url', () => {
    const next = normalizeModelsSettings({
      providers: [
        {
          id: 'ds1',
          providerKind: 'dashscope',
          label: '',
          apiKey: 'sk-ds',
          baseUrl: '',
          enabled: true
        }
      ]
    })
    expect(next.providers[0].providerKind).toBe('dashscope')
    expect(next.providers[0].label).toBe('通义千问')
    expect(next.providers[0].baseUrl).toBe(DASHSCOPE_DEFAULT_BASE_URL)
    expect(isDashScopeProvider(next.providers[0])).toBe(true)
  })

  it('keeps modelscope provider kind and default base url', () => {
    const next = normalizeModelsSettings({
      providers: [
        {
          id: 'ms1',
          providerKind: 'modelscope',
          label: '',
          apiKey: 'ms-token',
          baseUrl: '',
          enabled: true
        }
      ]
    })
    expect(next.providers[0].providerKind).toBe('modelscope')
    expect(next.providers[0].label).toBe('魔塔')
    expect(next.providers[0].baseUrl).toBe(MODELSCOPE_DEFAULT_BASE_URL)
    expect(isModelScopeProvider(next.providers[0])).toBe(true)
  })

  it('drops unknown provider kinds and does not map aliases', () => {
    const next = normalizeModelsSettings({
      providers: [
        { id: 'a', providerKind: 'hailuo', apiKey: 'x' },
        { id: 'b', providerKind: 'qwen', apiKey: 'x' },
        { id: 'c', providerKind: '魔搭', apiKey: 'x' },
        { id: 'd', providerKind: 'minimax', apiKey: 'mm' }
      ]
    })
    expect(next.providers).toHaveLength(1)
    expect(next.providers[0].id).toBe('d')
    expect(next.providers[0].providerKind).toBe('minimax')
  })

  it('does not migrate modalities.voice into audio', () => {
    const next = normalizeModelsSettings({
      providers: [
        {
          id: 'p1',
          providerKind: 'openrouter',
          apiKey: 'sk',
          modalities: {
            voice: { selectedModelIds: ['old-voice'], defaultModelId: 'old-voice' }
          } as never
        }
      ]
    })
    expect(next.providers[0].modalities.audio.selectedModelIds).toEqual([])
  })

  it('drops unknown legacy shapes', () => {
    const next = normalizeModelsSettings({
      text: [{ id: 'old', apiKey: 'sk', selectedModelIds: ['x'] }],
      image: []
    })
    expect(next).toEqual(createEmptyModelsSettings())
  })

  it('keeps decisions selections across a settings round-trip', () => {
    const first = normalizeModelsSettings({
      providers: [
        {
          id: 'p1',
          providerKind: 'openrouter',
          apiKey: 'sk',
          modalities: {
            decisions: {
              selectedModelIds: ['typesafe/jev-1.13'],
              defaultModelId: 'typesafe/jev-1.13',
              catalog: {
                'typesafe/jev-1.13': {
                  id: 'typesafe/jev-1.13',
                  name: 'TypeSafe: Jev 1.13',
                  capabilities: { architecture: { output_modalities: ['decisions'] } }
                }
              }
            }
          } as never
        }
      ]
    })

    // 落盘 → 读回：normalizeModalityMap 必须逐键填充，否则 decisions 会被静默丢掉
    const second = normalizeModelsSettings(JSON.parse(JSON.stringify(first)))
    const decisions = second.providers[0].modalities.decisions
    expect(decisions.selectedModelIds).toEqual(['typesafe/jev-1.13'])
    expect(decisions.defaultModelId).toBe('typesafe/jev-1.13')
    expect(decisions.catalog?.['typesafe/jev-1.13']?.name).toBe('TypeSafe: Jev 1.13')
  })

  it('defaults every modality key including decisions', () => {
    const empty = createEmptyModalityMap()
    expect(Object.keys(empty).sort()).toEqual(
      // music / sfx 从 audio 里拆出来的独立模态（音乐生成 ≠ 语音合成 ≠ 音效）
      [
        'audio',
        'music',
        'sfx',
        'decisions',
        'image',
        'model3d',
        'text',
        'video',
        'spatialWorld'
      ].sort()
    )
    expect(empty.decisions).toEqual({ selectedModelIds: [], defaultModelId: '' })
    expect(empty.music).toEqual({ selectedModelIds: [], defaultModelId: '' })
    expect(empty.sfx).toEqual({ selectedModelIds: [], defaultModelId: '' })
  })
})

describe('volcengine ark helpers', () => {
  it('createProviderInstance defaults for ark', () => {
    const p = createProviderInstance('volcengine-ark')
    expect(isVolcengineArkProvider(p)).toBe(true)
    expect(p.baseUrl).toBe(VOLCENGINE_ARK_DEFAULT_BASE_URL)
  })

  it('classifies modality by model id', () => {
    expect(classifyVolcengineArkModelModality({ id: 'doubao-seed-1-8' })).toBe('text')
    expect(classifyVolcengineArkModelModality({ id: 'doubao-seedream-4-5' })).toBe('image')
    expect(classifyVolcengineArkModelModality({ id: 'doubao-seedance-2-0' })).toBe('video')
    expect(classifyVolcengineArkModelModality({ id: 'doubao-tts' })).toBe('audio')
    expect(classifyVolcengineArkModelModality({ id: 'seed-tts-2.0' })).toBe('audio')
  })
})

describe('pickActiveProvider', () => {
  const provider = createProviderInstance('openrouter', {
    id: 'p1',
    apiKey: 'sk',
    modalities: {
      text: { selectedModelIds: ['t1'], defaultModelId: 't1' },
      image: { selectedModelIds: ['i1'], defaultModelId: 'i1' },
      video: { selectedModelIds: [], defaultModelId: '' },
      audio: { selectedModelIds: [], defaultModelId: '' }
    }
  })

  it('finds by id', () => {
    expect(findProviderById([provider], 'p1')?.id).toBe('p1')
  })

  it('picks modality-specific model', () => {
    const picked = pickActiveProvider([provider], 'text')
    expect(picked?.modelId).toBe('t1')
  })

  it('picks kling with apiKey only', () => {
    const kling = createProviderInstance('kling', {
      id: 'k1',
      apiKey: '',
      modalities: {
        text: { selectedModelIds: [], defaultModelId: '' },
        image: { selectedModelIds: ['kling-v2'], defaultModelId: 'kling-v2' },
        video: { selectedModelIds: [], defaultModelId: '' },
        audio: { selectedModelIds: [], defaultModelId: '' }
      }
    })
    expect(pickActiveProvider([kling], 'image')).toBeNull()
    kling.apiKey = 'key'
    expect(pickActiveProvider([kling], 'image')?.modelId).toBe('kling-v2')
  })

  it('routes the decisions modality to the decisions selection only', () => {
    const p = createProviderInstance('openrouter', {
      id: 'p-dec',
      apiKey: 'sk',
      modalities: {
        text: { selectedModelIds: ['deepseek/deepseek-v4-flash'], defaultModelId: '' },
        decisions: {
          selectedModelIds: ['typesafe/jev-1.13'],
          defaultModelId: 'typesafe/jev-1.13'
        }
      }
    })
    expect(pickActiveProvider([p], 'decisions')?.modelId).toBe('typesafe/jev-1.13')
    // 文本路由不受 decisions 勾选影响
    expect(pickActiveProvider([p], 'text')?.modelId).toBe('deepseek/deepseek-v4-flash')
    // 只有 decisions 勾选时，文本模态不应命中该提供商
    const onlyDecisions = createProviderInstance('openrouter', {
      id: 'p-only-dec',
      apiKey: 'sk',
      modalities: { decisions: { selectedModelIds: ['liquid/d1'], defaultModelId: '' } }
    })
    expect(pickActiveProvider([onlyDecisions], 'text')).toBeNull()
    expect(pickActiveProvider([onlyDecisions], 'decisions')?.modelId).toBe('liquid/d1')
  })
})

describe('staticCatalogRegistry', () => {
  it('returns builtin static catalogs for text, image, audio, 3d, and world providers', async () => {
    const { getStaticCatalogForProvider, resolveStaticCapabilitiesForProvider } =
      await import('../src/shared/modelProviders/staticCatalogRegistry')
    expect(getStaticCatalogForProvider('openai', 'text').map((m) => m.id)).toContain('gpt-6.1-sol')
    expect(getStaticCatalogForProvider('anthropic', 'text').map((m) => m.id)).toContain(
      'claude-sonnet-4-6'
    )
    expect(getStaticCatalogForProvider('deepseek', 'text').map((m) => m.id)).toContain(
      'deepseek-flash'
    )
    expect(getStaticCatalogForProvider('moonshot', 'text').map((m) => m.id)).toContain('kimi-k2.5')
    expect(getStaticCatalogForProvider('elevenlabs', 'audio').map((m) => m.id)).toContain(
      'eleven_v3'
    )
    expect(getStaticCatalogForProvider('elevenlabs', 'music').map((m) => m.id)).toContain(
      'music_v2_5'
    )
    expect(getStaticCatalogForProvider('elevenlabs', 'sfx').map((m) => m.id)).toContain(
      'eleven_text_to_sound_v2'
    )
    expect(getStaticCatalogForProvider('tripo', 'model3d').map((m) => m.id)).toContain(
      'tripo-3d-v1'
    )
    expect(getStaticCatalogForProvider('worldlabs', 'spatialWorld').map((m) => m.id)).toContain(
      'marble-1.1'
    )

    const caps = resolveStaticCapabilitiesForProvider('openai', 'gpt-image-1.5', 'image')
    expect(
      (caps?.supported_parameters as { input_references?: { max?: number } } | undefined)
        ?.input_references?.max
    ).toBe(16)
  })
})
