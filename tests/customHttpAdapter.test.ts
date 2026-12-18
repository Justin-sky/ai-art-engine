import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyModalityMap, type ModelProviderInstance } from '../src/shared/modelProvider'
import type { CustomHttpProfile } from '../src/shared/modelProviders/custom/httpProfile'

const getMock = vi.fn()
const postMock = vi.fn()
const clientOptions = vi.fn()

vi.mock('axios', () => ({
  default: {
    create: (options: unknown) => {
      clientOptions(options)
      return {
        get: getMock,
        post: postMock,
        request: vi.fn(),
        interceptors: { request: { use: () => undefined } }
      }
    },
    isAxiosError: (err: unknown) =>
      Boolean(err && typeof err === 'object' && (err as { isAxiosError?: boolean }).isAxiosError)
  }
}))

import { customAdapter } from '../src/main/services/modelProviders/custom/adapter'

const PROFILE: CustomHttpProfile = {
  modalities: ['image'],
  models: [{ id: 'demo-image', name: 'Demo Image' }],
  response: {
    successPath: 'code',
    successValue: 0,
    errorCodePath: 'code',
    errorMessagePath: 'message'
  },
  image: {
    submit: {
      method: 'POST',
      path: '/jobs',
      encoding: 'form',
      fields: {
        model: { from: 'model' },
        prompt: { from: 'prompt' },
        size: { from: 'resolution', default: '1K', transform: 'lowercase' },
        ratio: { from: 'aspectRatio', default: '1:1', omitIfValues: ['Auto'] },
        refs: { from: 'inputReferences', encode: 'json', omitIfEmpty: true, onlyHttpUrls: true }
      }
    },
    query: {
      method: 'POST',
      path: '/jobs/status',
      encoding: 'form',
      fields: {
        model: { from: 'model' },
        job_id: { from: 'taskId' }
      }
    },
    taskIdPath: 'data.id',
    resultUrlsPath: 'data.results',
    pollIntervalMs: 1,
    maxAttempts: 3
  }
}

function provider(overrides?: Partial<ModelProviderInstance>): ModelProviderInstance {
  return {
    id: 'custom-http-1',
    providerKind: 'custom',
    apiStyle: 'http',
    label: 'Demo Endpoint',
    apiKey: 'secret-key',
    baseUrl: 'https://endpoint.example',
    enabled: true,
    modalities: createEmptyModalityMap(),
    customHttp: PROFILE,
    ...overrides
  }
}

describe('customAdapter · http profile', () => {
  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
    clientOptions.mockReset()
  })

  it('submits a form task, polls it, and returns result URLs', async () => {
    postMock
      .mockResolvedValueOnce({ data: { code: 0, data: { id: 'job-1' } } })
      .mockResolvedValueOnce({ data: { code: 0, data: { results: [] } } })
      .mockResolvedValueOnce({
        data: { code: 0, data: { results: ['https://cdn.example/a.png'] } }
      })

    const result = await customAdapter.generateImage(provider(), 'demo-image', {
      prompt: 'a sunny field',
      resolution: '2K',
      aspectRatio: 'Auto',
      inputReferences: ['https://cdn.example/ref.png']
    })

    expect(result).toEqual({
      images: ['https://cdn.example/a.png'],
      model: 'demo-image'
    })
    expect(postMock).toHaveBeenCalledTimes(3)

    const [submitPath, submitBody, submitConfig] = postMock.mock.calls[0] as [
      string,
      string,
      { headers: Record<string, string> }
    ]
    expect(submitPath).toBe('/jobs')
    expect(submitConfig.headers['Content-Type']).toBe('application/x-www-form-urlencoded')
    expect(submitConfig.headers.Authorization).toBe('Bearer secret-key')
    const submitForm = new URLSearchParams(submitBody)
    expect(submitForm.get('model')).toBe('demo-image')
    expect(submitForm.get('prompt')).toBe('a sunny field')
    expect(submitForm.get('size')).toBe('2k')
    expect(submitForm.get('ratio')).toBeNull()
    expect(submitForm.get('refs')).toBe(JSON.stringify(['https://cdn.example/ref.png']))

    const [queryPath, queryBody] = postMock.mock.calls[1] as [string, string]
    expect(queryPath).toBe('/jobs/status')
    expect(new URLSearchParams(queryBody).get('job_id')).toBe('job-1')
  })

  it('uses configured auth header/scheme and json encoding', async () => {
    postMock
      .mockResolvedValueOnce({ data: { code: 0, data: { id: 'job-2' } } })
      .mockResolvedValueOnce({
        data: { code: 0, data: { results: ['https://cdn.example/b.png'] } }
      })
    const profile: CustomHttpProfile = {
      ...PROFILE,
      auth: { header: 'X-Token', scheme: '' },
      image: {
        ...PROFILE.image!,
        submit: {
          ...PROFILE.image!.submit,
          encoding: 'json',
          fields: { model: { from: 'model' }, prompt: { from: 'prompt' } }
        }
      }
    }
    await customAdapter.generateImage(
      provider({ customHttp: profile, apiKey: 'k' }),
      'demo-image',
      {
        prompt: 'hello'
      }
    )
    const [, body, config] = postMock.mock.calls[0] as [
      string,
      Record<string, unknown>,
      { headers: Record<string, string> }
    ]
    expect(config.headers['X-Token']).toBe('k')
    expect(clientOptions).toHaveBeenCalledWith(
      expect.objectContaining({ allowAbsoluteUrls: false, maxRedirects: 0 })
    )
    expect(config.headers['Content-Type']).toBe('application/json')
    expect(body).toEqual({ model: 'demo-image', prompt: 'hello' })
  })

  it('rejects non-http reference images before sending', async () => {
    await expect(
      customAdapter.generateImage(provider(), 'demo-image', {
        prompt: 'x',
        inputReferences: ['data:image/png;base64,abc']
      })
    ).rejects.toThrow(/http\(s\) URL/)
    expect(postMock).not.toHaveBeenCalled()
  })

  it.each([
    ['submit', 'https://other.example/jobs'],
    ['query', '//other.example/jobs'],
    ['query', '/\\other.example/jobs'],
    ['submit', '/\n/other.example/jobs']
  ] as const)('checks %s path %j before submitting a job', async (step, path) => {
    const image = PROFILE.image!
    const instance = provider({
      customHttp: { ...PROFILE, image: { ...image, [step]: { ...image[step], path } } }
    })
    const error = { code: 'provider.customHttp.invalidRequestPath' }
    await expect(customAdapter.assertAuth(instance)).rejects.toMatchObject(error)
    await expect(
      customAdapter.generateImage(instance, 'demo-image', { prompt: 'x' })
    ).rejects.toMatchObject(error)
    expect(getMock).not.toHaveBeenCalled()
    expect(postMock).not.toHaveBeenCalled()
  })

  it('rejects embedded credentials without displaying the URL', async () => {
    const instance = provider({ baseUrl: 'https://user:passphrase@endpoint.example/' })
    await expect(customAdapter.assertAuth(instance)).rejects.toMatchObject({
      code: 'provider.customHttp.invalidBaseUrl',
      params: { url: '***' }
    })
  })

  it('omits response dumps and masks credentials in API and HTTP errors', async () => {
    postMock
      .mockResolvedValueOnce({ data: { code: 1001, message: { private: 'private-data' } } })
      .mockResolvedValueOnce({ data: { code: 1002, message: 'bad key secret-key' } })
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 400, data: { error: { message: 'bad key secret-key' } } }
      })
    const generate = () => customAdapter.generateImage(provider(), 'demo-image', { prompt: 'x' })
    await expect(generate()).rejects.toThrow(/1001: unknown error/)
    await expect(generate()).rejects.toThrow(/1002: bad key \*\*\*/)
    await expect(generate()).rejects.toThrow(/bad key \*\*\*/)
  })

  it('surfaces API error code/message from the response envelope', async () => {
    postMock.mockResolvedValueOnce({
      data: { code: 1001, message: 'bad request from upstream' }
    })
    await expect(
      customAdapter.generateImage(provider(), 'demo-image', { prompt: 'x' })
    ).rejects.toThrow(/1001: bad request from upstream/)
  })

  it('times out after maxAttempts without results', async () => {
    vi.useFakeTimers()
    try {
      postMock
        .mockResolvedValueOnce({ data: { code: 0, data: { id: 'job-3' } } })
        .mockResolvedValue({ data: { code: 0, data: { results: [] } } })
      const promise = customAdapter.generateImage(
        provider({ customHttp: { ...PROFILE, image: { ...PROFILE.image!, maxAttempts: 2 } } }),
        'demo-image',
        { prompt: 'x' }
      )
      const assertion = expect(promise).rejects.toThrow(/timed out|超时/i)
      await vi.runAllTimersAsync()
      await assertion
      expect(postMock).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('serves catalog from profile and validates auth without network calls', async () => {
    await expect(customAdapter.fetchCatalog(provider(), 'image')).resolves.toEqual([
      { id: 'demo-image', name: 'Demo Image', modality: 'image' }
    ])
    await expect(customAdapter.fetchCatalog(provider(), 'text')).resolves.toEqual([])
    await expect(customAdapter.assertAuth(provider())).resolves.toBeUndefined()
    expect(getMock).not.toHaveBeenCalled()
    await expect(customAdapter.assertAuth(provider({ customHttp: undefined }))).rejects.toThrow(
      /customHttp/
    )
  })
})
