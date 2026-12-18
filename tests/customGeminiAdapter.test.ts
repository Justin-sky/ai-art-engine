import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createEmptyModalityMap,
  GOOGLE_DEFAULT_BASE_URL,
  type ModelProviderInstance
} from '../src/shared/modelProvider'
import { customAdapter } from '../src/main/services/modelProviders/custom/adapter'

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('axios', () => ({
  default: {
    create: () => ({ get, post, interceptors: { request: { use: vi.fn() } } }),
    isAxiosError: () => false
  }
}))

function provider(overrides?: Partial<ModelProviderInstance>): ModelProviderInstance {
  return {
    id: 'custom-gemini',
    providerKind: 'custom',
    apiStyle: 'gemini',
    label: 'Custom Gemini',
    apiKey: 'test-key',
    baseUrl: 'https://relay.example/v1',
    enabled: true,
    modalities: createEmptyModalityMap(),
    ...overrides
  }
}

beforeEach(() => {
  get.mockReset()
  post.mockReset()
})

const imageId = 'gemini-2.5-flash-image'
const remoteIds = ['gemini-2.5-flash', 'relay-chat', imageId, 'nano-banana-3']

describe('custom Gemini catalog', () => {
  it.each([
    ['OpenAI', { data: remoteIds.map((id) => ({ id })) }],
    ['native', { models: remoteIds.map((id) => ({ name: `models/${id}` })) }]
  ])('separates %s image and text rows without adding built-in models', async (_, data) => {
    get.mockResolvedValue({ data })
    const images = await customAdapter.fetchCatalog(provider(), 'image')
    expect(images.map((row) => row.id).sort()).toEqual([imageId, 'nano-banana-3'])
    expect(images.every((row) => row.modality === 'image')).toBe(true)
    const text = await customAdapter.fetchCatalog(provider(), 'text')
    expect(text.map((row) => row.id)).toEqual(['gemini-2.5-flash', 'relay-chat'])
  })

  it('reads image models beyond the first native page', async () => {
    get
      .mockResolvedValueOnce({
        data: { models: [{ name: 'models/gemini-2.5-flash' }], nextPageToken: 'page2' }
      })
      .mockResolvedValueOnce({ data: { models: [{ name: `models/${imageId}` }] } })
    const images = await customAdapter.fetchCatalog(provider(), 'image')
    expect(images.map((row) => row.id)).toEqual([imageId])
    expect(get).toHaveBeenNthCalledWith(2, '/models', { params: { pageToken: 'page2' } })
  })

  it('excludes explicitly declared image outputs from paginated text results', async () => {
    get
      .mockResolvedValueOnce({
        data: {
          models: [
            { name: 'models/gemini-art', outputModalities: ['IMAGE'] },
            { name: 'models/relay-chat' }
          ],
          nextPageToken: 'page2'
        }
      })
      .mockResolvedValueOnce({
        data: {
          data: [
            { id: 'gemini-art-pro', architecture: { output_modalities: ['image'] } },
            { id: 'relay-chat' },
            { id: 'gemini-2.5-flash' }
          ]
        }
      })
    const text = await customAdapter.fetchCatalog(provider(), 'text')
    expect(text.map((row) => row.id)).toEqual(['relay-chat', 'gemini-2.5-flash'])
  })

  it('returns no built-in image models for a text-only relay', async () => {
    get.mockResolvedValue({ data: { data: [{ id: 'gemini-2.5-flash' }] } })
    expect(await customAdapter.fetchCatalog(provider(), 'image')).toEqual([])
  })

  it('points to the Image tab if the endpoint has no text rows', async () => {
    get.mockResolvedValue({ data: { data: [{ id: imageId }] } })
    await expect(customAdapter.fetchCatalog(provider(), 'text')).rejects.toMatchObject({
      code: 'provider.custom.gemini-image-only-catalog'
    })
  })

  it('checks the custom endpoint and key before requesting images', async () => {
    await expect(
      customAdapter.fetchCatalog(provider({ baseUrl: ' ' }), 'image')
    ).rejects.toMatchObject({
      code: 'provider.custom.missing-base-url'
    })
    await expect(
      customAdapter.fetchCatalog(provider({ apiKey: ' ' }), 'image')
    ).rejects.toMatchObject({
      code: 'provider.missingApiKey'
    })
    expect(get).not.toHaveBeenCalled()
  })

  it('leaves other custom catalogs unchanged', async () => {
    for (const apiStyle of ['openai', 'anthropic'] as const) {
      expect(await customAdapter.fetchCatalog(provider({ apiStyle }), 'image')).toEqual([])
    }
    expect(await customAdapter.fetchCatalog(provider(), 'audio')).toEqual([])
    expect(get).not.toHaveBeenCalled()
    get.mockResolvedValue({ data: { data: [{ id: 'models/relay-chat' }, { id: 'gpt-image-1' }] } })
    const text = await customAdapter.fetchCatalog(provider({ apiStyle: 'openai' }), 'text')
    expect(text.map((row) => row.id)).toEqual(['models/relay-chat'])
  })
})

describe('custom Gemini image generation', () => {
  it.each([
    { baseUrl: GOOGLE_DEFAULT_BASE_URL },
    { nativeBaseUrl: 'https://native.example/v1beta' }
  ])('uses generateContent on official or explicit native endpoints (%o)', async (overrides) => {
    const parts = [{ inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } }]
    post.mockResolvedValue({ data: { candidates: [{ content: { parts } }] } })
    await customAdapter.generateImage(provider(overrides), `models/${imageId}`, { prompt: 'a cat' })
    expect(post.mock.calls[0][0]).toBe(`/models/${imageId}:generateContent`)
  })

  it.each([
    [provider(), imageId],
    [provider({ baseUrl: 'https://generativelanguage.googleapis.com.example/v1' }), imageId],
    [provider({ baseUrl: GOOGLE_DEFAULT_BASE_URL, apiStyle: 'openai' }), imageId],
    [provider({ nativeBaseUrl: 'https://native.example/v1beta' }), 'imagen-4.0-generate-001'],
    [provider({ nativeBaseUrl: 'https://native.example/v1beta' }), 'gemini-2.5-flash']
  ])('keeps the compatible protocol for $1 on $0.baseUrl', async (instance, modelId) => {
    post.mockResolvedValue({ data: { data: [{ url: 'https://relay.example/image.png' }] } })
    await customAdapter.generateImage(instance, modelId, { prompt: 'a cat' })
    expect(post).toHaveBeenCalledWith('/images/generations', { model: modelId, prompt: 'a cat' })
  })
})
