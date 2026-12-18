import { Readable } from 'node:stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyModalityMap, type ModelProviderInstance } from '../src/shared/modelProvider'

const getMock = vi.fn()
const postMock = vi.fn()

vi.mock('axios', () => ({
  default: {
    create: () => ({
      get: getMock,
      post: postMock,
      interceptors: { request: { use: () => undefined } }
    }),
    isAxiosError: (err: unknown) =>
      Boolean(err && typeof err === 'object' && (err as { isAxiosError?: boolean }).isAxiosError)
  }
}))

import { generateOpenAiCompatibleText } from '../src/main/services/modelProviders/openaiCompat'

function provider(): ModelProviderInstance {
  return {
    id: 'custom-1',
    providerKind: 'custom',
    apiStyle: 'openai',
    label: 'Demo Gateway',
    apiKey: 'k',
    baseUrl: 'https://gateway.example/v1',
    enabled: true,
    modalities: createEmptyModalityMap()
  }
}

describe('generateOpenAiCompatibleText · stream requirement fallback', () => {
  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
  })

  it('does not log request details or echo a gateway key on failure', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const instance = {
      ...provider(),
      apiKey: 'private-api-key',
      baseUrl: 'https://gateway.example/v1?token=private-token'
    }
    postMock.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 400,
        data: { error: { message: 'invalid key private-api-key' }, prompt: 'private-prompt' }
      }
    })
    try {
      await expect(
        generateOpenAiCompatibleText(instance, 'm1', { prompt: 'private-prompt' }, { retries: 0 })
      ).rejects.toThrow(/invalid key \*\*\*/)
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/private-(api-key|token|prompt)/)
    } finally {
      log.mockRestore()
    }
  })

  it('retries with stream=true and parses SSE when the gateway requires streaming', async () => {
    const streamRequiredError = {
      isAxiosError: true,
      message: 'Request failed with status code 400',
      response: {
        status: 400,
        data: { error: { message: 'stream must be set to true' } }
      }
    }
    postMock.mockRejectedValueOnce(streamRequiredError).mockResolvedValueOnce({
      data: Readable.from([
        'data: {"model":"m1","choices":[{"delta":{"content":"streamed ok"}}]}\n\n',
        'data: [DONE]\n\n'
      ])
    })

    const result = await generateOpenAiCompatibleText(provider(), 'm1', { prompt: 'hi' })
    expect(result.text).toBe('streamed ok')
    expect(result.model).toBe('m1')
    expect(postMock).toHaveBeenCalledTimes(2)
    const [path, body, config] = postMock.mock.calls[1] as [
      string,
      Record<string, unknown>,
      { responseType?: string }
    ]
    expect(path).toBe('/chat/completions')
    expect(body.stream).toBe(true)
    expect(config.responseType).toBe('stream')
  })
})
