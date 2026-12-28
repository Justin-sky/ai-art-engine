import axios, { AxiosError, type AxiosAdapter } from 'axios'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { createProviderInstance } from '../src/shared/modelProvider'
import { createResilientAxiosAdapter } from '../src/main/services/systemProxyTransport'
import { haryAiAdapter } from '../src/main/services/modelProviders/haryai/adapter'
import { atlasCloudAdapter } from '../src/main/services/modelProviders/atlascloud/adapter'
import { martLlmAdapter } from '../src/main/services/modelProviders/martllm/adapter'
import { modelProviderFacade } from '../src/main/services/modelProviders/facade'
import * as registry from '../src/main/services/modelProviders/registry'
import { settingsService } from '../src/main/services/settingsService'

// Keep the real Axios config merge, request transforms, HTTP retry layer and wrapped fetch.
// Neither of the underlying network stacks can send a request.
const { nodeFetch, electronFetch, originalFetch } = vi.hoisted(() => {
  const originalFetch = globalThis.fetch
  const nodeFetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'))
  globalThis.fetch = nodeFetch
  return {
    nodeFetch,
    electronFetch: vi.fn().mockRejectedValue(new TypeError('fetch failed')),
    originalFetch
  }
})
vi.mock('electron', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  app: { isReady: () => true },
  net: { fetch: electronFetch }
}))

const originalAdapter = axios.defaults.adapter
const hary = createProviderInstance('haryai', { apiKey: 'fake' })
const atlas = createProviderInstance('atlascloud', { apiKey: 'fake' })
const input = { prompt: 'p' }

function mockTransport(proxy = 'PROXY proxy.invalid:80; DIRECT') {
  const send = vi
    .fn<AxiosAdapter>()
    .mockRejectedValue(new AxiosError('socket hang up', 'ECONNRESET'))
  axios.defaults.adapter = createResilientAxiosAdapter(send, {
    env: {},
    chromiumResolveProxy: async () => proxy,
    retryDelaysMs: [0, 0]
  })
  return send
}

afterEach(() => {
  axios.defaults.adapter = originalAdapter
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})
afterAll(() => {
  globalThis.fetch = originalFetch
})

describe('paid media submissions', () => {
  it.each([
    ['HaryAI video', () => haryAiAdapter.submitVideo(hary, 'm', input)],
    ['Atlas Cloud video', () => atlasCloudAdapter.submitVideo(atlas, 'm', input)],
    ['HaryAI image', () => haryAiAdapter.generateImage(hary, 'm', input)],
    [
      'HaryAI edit',
      () =>
        haryAiAdapter.generateImage(hary, 'm', {
          ...input,
          inputReferences: ['data:image/png;base64,QUJD']
        })
    ],
    ['Atlas Cloud image', () => atlasCloudAdapter.generateImage(atlas, 'm', input)]
  ] as const)('does not replay %s on a reset via a proxy, direct or fetch', async (_, submit) => {
    const send = mockTransport()
    await expect(submit()).rejects.toMatchObject({
      code: expect.stringMatching(/\.submit-unclear$/)
    })
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]![0]).toMatchObject({ method: 'post', maxRedirects: 0 })
    expect(nodeFetch).not.toHaveBeenCalled()
    expect(electronFetch).not.toHaveBeenCalled()
  })

  it('does not switch away from Electron fetch after a SOCKS failure', async () => {
    const send = mockTransport('SOCKS5 proxy.invalid:1080; DIRECT')
    await expect(haryAiAdapter.submitVideo(hary, 'm', input)).rejects.toMatchObject({
      code: 'provider.haryai.submit-unclear'
    })
    expect(electronFetch).toHaveBeenCalledTimes(1)
    expect(electronFetch.mock.calls[0]![0].redirect).toBe('error')
    expect(nodeFetch).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('keeps retries on polling and unrelated POSTs', async () => {
    const send = mockTransport('DIRECT')
    const success: AxiosAdapter = async (config) => ({
      config,
      data: { status: 'running' },
      status: 200,
      statusText: 'OK',
      headers: {}
    })
    send
      .mockRejectedValueOnce(new AxiosError('timeout', 'ETIMEDOUT'))
      .mockImplementationOnce(success)
    await expect(
      haryAiAdapter.pollVideo(hary, { jobId: 'abc', pollingUrl: '' })
    ).resolves.toMatchObject({ status: 'in_progress' })
    send
      .mockRejectedValueOnce(new AxiosError('timeout', 'ETIMEDOUT'))
      .mockImplementationOnce(success)
    await axios.post('https://unrelated.invalid/example', input)
    expect(send.mock.calls.map(([config]) => config.method)).toEqual(['get', 'get', 'post', 'post'])
  })

  it('retains the accepted Atlas prediction ID when result polling fails', async () => {
    vi.useFakeTimers()
    const send = mockTransport('DIRECT')
    send.mockImplementationOnce(async (config) => ({
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: { data: { id: 'pred-1' } }
    }))
    const result = expect(atlasCloudAdapter.generateImage(atlas, 'm', input)).rejects.toMatchObject(
      {
        code: 'provider.atlascloud.submit-unclear',
        message: expect.stringContaining('pred-1')
      }
    )
    await vi.runAllTimersAsync()
    await result
    expect(send.mock.calls.map(([config]) => config.method)).toEqual(['post', 'get', 'get', 'get'])
  })

  it.each(['haryai', 'atlascloud', 'martllm'] as const)(
    'does not bill an alternate image provider after an ambiguous %s result',
    async (kind) => {
      const send = mockTransport('DIRECT')
      const providers = [kind, 'openai' as const].map((id) =>
        createProviderInstance(id, {
          apiKey: 'fake',
          modalities: { image: { selectedModelIds: ['m'], defaultModelId: 'm' } }
        })
      )
      vi.spyOn(settingsService, 'get').mockReturnValue({ models: { providers } } as ReturnType<
        typeof settingsService.get
      >)
      const adapter = vi
        .spyOn(registry, 'getProviderAdapter')
        .mockReturnValue(
          { haryai: haryAiAdapter, atlascloud: atlasCloudAdapter, martllm: martLlmAdapter }[kind]
        )
      await expect(
        modelProviderFacade.generateImage({ ...input, model: 'm' })
      ).rejects.toMatchObject({
        code: `provider.${kind}.submit-unclear`,
        message: expect.stringContaining('ECONNRESET')
      })
      expect(adapter).toHaveBeenCalledTimes(1)
      expect(send).toHaveBeenCalledTimes(1)
    }
  )
})
