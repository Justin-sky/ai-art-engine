import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelProviderInstance } from '../src/shared/modelProvider'
import { createEmptyModalityMap } from '../src/shared/modelProvider'

const getMock = vi.fn()
const postMock = vi.fn()
const createMock = vi.fn((_config?: { baseURL?: string; headers?: Record<string, string> }) => ({
  get: getMock,
  post: postMock
}))

vi.mock('axios', () => ({
  default: {
    create: (config?: { baseURL?: string; headers?: Record<string, string> }) => createMock(config),
    isAxiosError: (err: unknown) =>
      Boolean(err && typeof err === 'object' && (err as { isAxiosError?: boolean }).isAxiosError)
  }
}))

import { aiApiNetworkAdapter } from '../src/main/services/modelProviders/aiapiNetwork/adapter'

const PNG_DATA_URL = 'data:image/png;base64,aGVsbG8='

function provider(overrides?: Partial<ModelProviderInstance>): ModelProviderInstance {
  return {
    id: 'aiapi-network-1',
    providerKind: 'aiapi-network',
    label: 'AI API (aiapi.network)',
    apiKey: 'aiapi_test',
    baseUrl: 'https://api.aiapi.network/v1',
    enabled: true,
    modalities: createEmptyModalityMap(),
    ...overrides
  }
}

function httpError(status: number, data: unknown) {
  return { isAxiosError: true, message: `status code ${status}`, response: { status, data } }
}

const invalidKey = httpError(401, {
  error: { type: 'authentication_error', code: 'invalid_api_key', message: 'Not a valid key.' }
})

describe('aiApiNetworkAdapter', () => {
  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
    createMock.mockClear()
  })

  it('splits the shared model list by type', async () => {
    getMock.mockResolvedValue({
      data: {
        data: [
          { id: 'glm-5.3-flash', name: 'GLM 5.3 Flash', type: 'text', context_length: 1048576 },
          { id: 'flux.2-klein-4b', name: 'FLUX.2 Klein 4B', type: 'image' },
          { id: 'text-embedding-3-small', type: 'embeddings' }
        ]
      }
    })
    expect(await aiApiNetworkAdapter.fetchCatalog(provider(), 'text')).toEqual([
      expect.objectContaining({
        id: 'glm-5.3-flash',
        modality: 'text',
        capabilities: { context_length: 1048576 }
      })
    ])
    expect(await aiApiNetworkAdapter.fetchCatalog(provider(), 'image')).toEqual([
      { id: 'flux.2-klein-4b', name: 'FLUX.2 Klein 4B', modality: 'image' }
    ])
    expect(await aiApiNetworkAdapter.fetchCatalog(provider(), 'video')).toEqual([])
    expect(createMock.mock.calls[0]![0]).toMatchObject({
      baseURL: 'https://api.aiapi.network/v1',
      headers: { Authorization: 'Bearer aiapi_test' }
    })
  })

  it('reports a refused key', async () => {
    getMock.mockRejectedValue(invalidKey)
    await expect(aiApiNetworkAdapter.assertAuth(provider())).rejects.toThrow('Not a valid key.')
    await expect(aiApiNetworkAdapter.assertAuth(provider({ apiKey: ' ' }))).rejects.toThrow()
    expect(getMock).toHaveBeenCalledTimes(1)
  })

  it('makes an image from text and edits reference images', async () => {
    postMock.mockResolvedValue({ data: { data: [{ b64_json: 'iVBORw0KGgo=' }] } })
    const result = await aiApiNetworkAdapter.generateImage(provider(), 'flux.2-klein-4b', {
      prompt: 'a lighthouse',
      aspectRatio: '16:9',
      n: 2
    })
    expect(result.images).toEqual(['data:image/png;base64,iVBORw0KGgo='])
    expect(postMock.mock.calls[0]!.slice(0, 2)).toEqual([
      '/images/generations',
      {
        model: 'flux.2-klein-4b',
        prompt: 'a lighthouse',
        response_format: 'b64_json',
        aspect_ratio: '16:9',
        n: 2
      }
    ])

    await aiApiNetworkAdapter.generateImage(provider(), 'nano-banana-2-edit', {
      prompt: 'make it night',
      inputReferences: [PNG_DATA_URL],
      n: 2
    })
    expect(postMock.mock.calls[1]!.slice(0, 2)).toEqual([
      '/images/edits',
      {
        model: 'nano-banana-2-edit',
        prompt: 'make it night',
        response_format: 'b64_json',
        image: [PNG_DATA_URL]
      }
    ])
  })

  it('tells a refusal from an unclear answer', async () => {
    const generate = () =>
      aiApiNetworkAdapter.generateImage(provider(), 'flux.2-klein-4b', { prompt: 'a cat' })
    postMock.mockRejectedValueOnce(invalidKey)
    await expect(generate()).rejects.not.toMatchObject({
      code: 'provider.aiapi-network.submit-unclear'
    })
    postMock.mockRejectedValueOnce(httpError(502, '<html>Bad gateway</html>'))
    await expect(generate()).rejects.toMatchObject({
      code: 'provider.aiapi-network.submit-unclear'
    })
  })

  it('sends the key only to api.aiapi.network', async () => {
    const other = provider({ baseUrl: 'https://example.com/v1' })
    const code = { code: 'provider.aiapi-network.base-url' }
    await expect(aiApiNetworkAdapter.fetchCatalog(other, 'text')).rejects.toMatchObject(code)
    await expect(
      aiApiNetworkAdapter.generateText(other, 'glm-5.3-flash', { prompt: 'hi' })
    ).rejects.toMatchObject(code)
    await expect(
      aiApiNetworkAdapter.generateImage(other, 'flux.2-klein-4b', { prompt: 'hi' })
    ).rejects.toMatchObject(code)
    expect(createMock).not.toHaveBeenCalled()
  })
})
