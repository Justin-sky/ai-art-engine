import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelProviderInstance } from '../src/shared/modelProvider'
import { createEmptyModalityMap } from '../src/shared/modelProvider'

const getMock = vi.fn()
const postMock = vi.fn()
const createMock = vi.fn()

vi.mock('axios', () => ({
  default: {
    create: (options: unknown) => {
      createMock(options)
      return {
        get: getMock,
        post: postMock,
        interceptors: {
          request: { use: () => undefined }
        }
      }
    },
    isAxiosError: (err: unknown) =>
      Boolean(err && typeof err === 'object' && (err as { isAxiosError?: boolean }).isAxiosError)
  }
}))

vi.mock('../src/main/services/modelProviders/openaiCompat', () => ({
  generateOpenAiCompatibleText: vi.fn(async (_p, modelId: string, input: { prompt: string }) => ({
    text: `echo:${input.prompt}`,
    model: modelId
  }))
}))

import {
  googleAdapter,
  resetGoogleTextModelCooldownsForTest
} from '../src/main/services/modelProviders/google/adapter'
import { generateOpenAiCompatibleText } from '../src/main/services/modelProviders/openaiCompat'

function provider(overrides?: Partial<ModelProviderInstance>): ModelProviderInstance {
  return {
    id: 'gg-1',
    providerKind: 'google',
    label: 'Google（Gemini）',
    apiKey: 'ai-test',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    enabled: true,
    modalities: createEmptyModalityMap(),
    ...overrides
  }
}

describe('googleAdapter', () => {
  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
    createMock.mockReset()
    resetGoogleTextModelCooldownsForTest()
    vi.mocked(generateOpenAiCompatibleText).mockReset()
    vi.mocked(generateOpenAiCompatibleText).mockImplementation(
      async (_p, modelId: string, input: { prompt: string }) => ({
        text: `echo:${input.prompt}`,
        model: modelId
      })
    )
  })

  it('fetches and filters Gemini text catalog from GET /models (both bare and models/ prefixed IDs)', async () => {
    getMock.mockResolvedValueOnce({
      data: {
        data: [
          { id: 'models/gemini-2.5-flash' },
          { id: 'models/gemini-2.5-pro' },
          { id: 'gemini-3-pro-preview' },
          { id: 'models/gemini-2.5-flash-image' },
          { id: 'models/veo-3.1-generate-001' },
          { id: 'models/gemini-embedding-001' },
          { id: 'models/aqa' },
          { id: 'some-other-model' }
        ]
      }
    })
    const models = await googleAdapter.fetchCatalog(provider(), 'text')
    expect(models.map((m) => m.id).sort()).toEqual([
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-3-pro-preview'
    ])
    expect(getMock).toHaveBeenCalledWith('/models')
  })

  it('supports native Gemini /v1beta/models payload ({ models: [{ name: "models/..." }] })', async () => {
    getMock.mockResolvedValueOnce({
      data: {
        models: [
          {
            name: 'models/gemini-2.5-flash',
            inputTokenLimit: 1048576,
            supportedGenerationMethods: ['generateContent', 'countTokens']
          },
          {
            name: 'models/gemini-2.5-pro',
            supportedGenerationMethods: ['generateContent']
          },
          {
            name: 'models/gemini-embedding-001',
            supportedGenerationMethods: ['embedContent']
          }
        ]
      }
    })
    const models = await googleAdapter.fetchCatalog(provider(), 'text')
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        headers: expect.objectContaining({ 'x-goog-api-key': 'ai-test' })
      })
    )
    expect(models[0].capabilities?.context_length).toBe(1_048_576)
    expect(models.map((m) => m.id).sort()).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro'])
  })

  it('reads native image models across pages, deduplicates and ignores vision-only text models', async () => {
    getMock
      .mockResolvedValueOnce({
        data: {
          models: [
            {
              name: 'models/gemini-3.1-pro',
              inputModalities: ['IMAGE'],
              outputModalities: ['TEXT']
            },
            {
              name: 'models/gemini-3.1-flash-image',
              supportedGenerationMethods: ['generateContent']
            },
            { name: 'models/gemini-3-embedding', supportedGenerationMethods: ['embedContent'] },
            { name: 'models/veo-3.1-generate-preview' }
          ],
          nextPageToken: 'next+/='
        }
      })
      .mockResolvedValueOnce({
        data: {
          models: [
            {
              name: 'models/gemini-nano-banana-3',
              supportedGenerationMethods: ['generateContent']
            },
            { name: 'models/gemini-nano-banana-2.1' },
            { name: 'gemini-3.1-flash-image' },
            { name: 'models/gemini-new-image-preview', displayName: 'New Image' },
            { name: 'models/gemini-new-output', outputModalities: ['IMAGE'] },
            { name: 'models/imagen-4.0-generate-001', supportedGenerationMethods: ['predict'] },
            { name: 'models/gemini-example-image', supportedGenerationMethods: ['embedContent'] }
          ],
          nextPageToken: 'next+/='
        }
      })
    const models = await googleAdapter.fetchCatalog(provider(), 'image')
    expect(getMock).toHaveBeenCalledTimes(2)
    expect(getMock).toHaveBeenLastCalledWith('/models', { params: { pageToken: 'next+/=' } })
    const config = createMock.mock.calls[0][0]
    expect(config.baseURL).toBe('https://generativelanguage.googleapis.com/v1beta')
    expect(config.headers['x-goog-api-key']).toBe('ai-test')
    expect(config.headers).not.toHaveProperty('Authorization')
    expect(models.map((m) => m.id)).toEqual([
      'gemini-3.1-flash-image',
      'gemini-nano-banana-3',
      'gemini-nano-banana-2.1',
      'gemini-new-image-preview',
      'gemini-new-output',
      'imagen-4.0-generate-001'
    ])
    expect(models[0]?.name).toContain('Nano Banana 2')
    expect(models[1]?.capabilities?.supported_parameters).toMatchObject({
      resolution: { values: ['1K', '2K', '4K', '8K'] },
      input_references: { max: 14 }
    })
    expect(models[2]?.capabilities?.supported_parameters).toMatchObject({
      resolution: { values: ['1K', '2K', '4K'] }
    })
    expect(models[3]?.name).toBe('New Image')
  })

  it('keeps Gemini Nano Banana out of the chat picker, including metadata-only matches', async () => {
    getMock.mockResolvedValueOnce({
      data: {
        data: [
          { id: 'gemini-nano-banana-3' },
          { id: 'models/gemini-nano-banana-2.1' },
          { id: 'gemini-future', architecture: { output_modalities: ['text', 'image'] } },
          { id: 'gemini-3.1-flash' }
        ]
      }
    })
    const models = await googleAdapter.fetchCatalog(provider(), 'text')
    expect(models.map((m) => m.id)).toEqual(['gemini-3.1-flash'])
  })

  it('falls back to a configured compatible catalog only when the native endpoint is unavailable', async () => {
    getMock
      .mockRejectedValueOnce({ isAxiosError: true, response: { status: 404 } })
      .mockResolvedValueOnce({ data: { data: [{ id: 'nano-banana-3' }, { id: 'gemini-3-pro' }] } })
    const models = await googleAdapter.fetchCatalog(
      provider({
        nativeBaseUrl: 'https://native.example/v1beta',
        baseUrl: 'https://relay.example/v1'
      }),
      'image'
    )
    expect(createMock.mock.calls.map(([config]) => config.baseURL)).toEqual([
      'https://native.example/v1beta',
      'https://relay.example/v1'
    ])
    expect(models.map((m) => m.id)).toEqual(['nano-banana-3'])
  })

  it.each([401, 403, 429])('never hides HTTP %i behind a local image list', async (status) => {
    getMock.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status, data: { error: { message: 'denied' } } }
    })
    await expect(googleAdapter.fetchCatalog(provider(), 'image')).rejects.toThrow('denied')
    expect(getMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the built-in image catalog for endpoints without image rows and the static video catalog', async () => {
    getMock.mockResolvedValue({ data: { models: [{ name: 'models/gemini-3.1-pro' }] } })
    const images = await googleAdapter.fetchCatalog(provider(), 'image')
    expect(images.map((m) => m.id)).toEqual(
      expect.arrayContaining(['gemini-nano-banana-3', 'gemini-nano-banana-2.1'])
    )
    expect(images.map((m) => m.id)).toContain('gemini-2.5-flash-image')
    const image = images.find((m) => m.id === 'gemini-2.5-flash-image')
    expect(image?.capabilities?.supported_parameters).toBeTruthy()

    const videos = await googleAdapter.fetchCatalog(provider(), 'video')
    expect(videos.map((m) => m.id)).toContain('veo-3.1-generate-001')
    const video = videos.find((m) => m.id === 'veo-3.1-generate-001')
    expect(video?.capabilities?.supported_resolutions).toContain('4K')
    expect(video?.capabilities?.supported_durations).toContain(8)
    expect(await googleAdapter.fetchCatalog(provider(), 'audio')).toEqual([])
  })

  it('passes Nano Banana 3 through the native image endpoint with 8K image size', async () => {
    postMock.mockResolvedValueOnce({
      data: {
        candidates: [
          { content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } }] } }
        ]
      }
    })
    await googleAdapter.generateImage(provider(), 'models/gemini-nano-banana-3', {
      prompt: 'a cat',
      resolution: '8K'
    })
    expect(postMock).toHaveBeenCalledWith(
      '/models/gemini-nano-banana-3:generateContent',
      expect.objectContaining({
        generationConfig: expect.objectContaining({ imageConfig: { imageSize: '8K' } })
      })
    )
  })

  it('delegates text generation to OpenAI compatible client and strips models/ prefix', async () => {
    const result = await googleAdapter.generateText(provider(), 'models/gemini-2.5-flash', {
      prompt: 'hi'
    })
    expect(result.text).toBe('echo:hi')
    expect(result.model).toBe('gemini-2.5-flash')
  })

  it('automatically falls back to the next Gemini Flash model when primary model hits 429 quota limit', async () => {
    vi.mocked(generateOpenAiCompatibleText).mockImplementation(
      async (_p, modelId: string, input: { prompt: string }) => {
        if (modelId === 'gemini-3.8-flash') {
          throw new Error(
            '文本生成失败: You exceeded your current quota, please check your plan and billing details. * Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash'
          )
        }
        return {
          text: `ok:${input.prompt}`,
          model: modelId
        }
      }
    )
    const result = await googleAdapter.generateText(provider(), 'models/gemini-3.8-live', {
      prompt: 'split ui'
    })
    expect(result.text).toBe('ok:split ui')
    expect(result.model).toBe('gemini-3.6-flash')
  })

  it('generates Gemini / Nano Banana images via native /models/{model}:generateContent with imageConfig', async () => {
    postMock.mockResolvedValueOnce({
      data: {
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'image/png',
                    data: 'aGVsbG8='
                  }
                }
              ]
            }
          }
        ]
      }
    })
    const result = await googleAdapter.generateImage(provider(), 'models/gemini-3.1-flash-image', {
      prompt: 'a cat',
      aspectRatio: '16:9',
      resolution: '2K',
      n: 1
    })
    expect(postMock).toHaveBeenCalledWith('/models/gemini-3.1-flash-image:generateContent', {
      contents: [
        {
          role: 'user',
          parts: [{ text: 'a cat' }]
        }
      ],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE'],
        imageConfig: {
          aspectRatio: '16:9',
          imageSize: '2K'
        }
      }
    })
    expect(result.images[0]).toBe('data:image/png;base64,aGVsbG8=')
    expect(result.model).toBe('gemini-3.1-flash-image')
  })

  it('passes reference images as inlineData parts in :generateContent', async () => {
    postMock.mockResolvedValueOnce({
      data: {
        candidates: [
          {
            content: {
              parts: [
                {
                  inline_data: {
                    mime_type: 'image/png',
                    data: 'b3V0'
                  }
                }
              ]
            }
          }
        ]
      }
    })
    const result = await googleAdapter.generateImage(provider(), 'gemini-3-pro-image-preview', {
      prompt: 'give @1 a hat like @2',
      inputReferences: ['data:image/png;base64,cmVmMQ==', 'data:image/jpeg;base64,cmVmMg==']
    })
    expect(postMock).toHaveBeenCalledWith('/models/gemini-3-pro-image-preview:generateContent', {
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: 'image/png', data: 'cmVmMQ==' } },
            { inlineData: { mimeType: 'image/jpeg', data: 'cmVmMg==' } },
            { text: 'give 图1 a hat like 图2' }
          ]
        }
      ],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE']
      }
    })
    expect(result.images[0]).toBe('data:image/png;base64,b3V0')
  })

  it('falls back to /images/generations on third-party relays and strips unknown resolution field if rejected', async () => {
    postMock
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 404, data: { error: { message: 'Not Found' } } }
      })
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 400,
          data: {
            error: {
              message:
                'Invalid JSON payload received. Unknown name "resolution": Cannot find field.'
            }
          }
        }
      })
      .mockResolvedValueOnce({
        data: { data: [{ b64_json: 'aGVsbG8=' }] }
      })

    const relayProvider = provider({ baseUrl: 'https://relay.example.com/v1' })
    const result = await googleAdapter.generateImage(relayProvider, 'gemini-2.5-flash-image', {
      prompt: 'a cat',
      aspectRatio: '16:9',
      resolution: '1K'
    })
    expect(postMock).toHaveBeenNthCalledWith(3, '/images/generations', {
      model: 'gemini-2.5-flash-image',
      prompt: 'a cat',
      response_format: 'b64_json'
    })
    expect(result.images[0]).toBe('data:image/png;base64,aGVsbG8=')
  })

  it('explains Google AI Studio Free Tier 0-quota error clearly when limit: 0 is returned', async () => {
    postMock.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 429,
        data: {
          error: {
            message:
              'You exceeded your current quota. * Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-3.1-flash-image'
          }
        }
      }
    })

    await expect(
      googleAdapter.generateImage(provider(), 'gemini-3.1-flash-image', {
        prompt: 'a cat',
        aspectRatio: '1:1',
        resolution: '1K'
      })
    ).rejects.toThrow(/Free Tier|免费配额为 0|Paid Tier 1/)
  })

  it('submits video to /videos with duration_seconds (snapped to 4/6/8) and lowercase resolution', async () => {
    postMock.mockResolvedValueOnce({ data: { id: 'video-123' } })
    const job = await googleAdapter.submitVideo(provider(), 'models/veo-3.1-generate-preview', {
      prompt: 'ocean waves',
      duration: 5,
      resolution: '4K',
      aspectRatio: '1:1',
      firstFrameImageUrl: 'data:image/png;base64,Zmlyc3Q='
    })
    expect(postMock).toHaveBeenCalledWith('/videos', {
      model: 'veo-3.1-generate-preview',
      prompt: 'ocean waves',
      duration_seconds: 6,
      resolution: '4k',
      aspect_ratio: '16:9',
      image: 'data:image/png;base64,Zmlyc3Q='
    })
    expect(job.jobId).toBe('video-123')
    expect(job.pollingUrl).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/videos/video-123'
    )
  })

  it('explains Google AI Studio Free Tier video quota error clearly', async () => {
    postMock.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 429,
        data: {
          error: {
            message:
              'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits.'
          }
        }
      }
    })

    await expect(
      googleAdapter.submitVideo(provider(), 'veo-3.1-generate-preview', {
        prompt: 'ocean waves',
        duration: 5,
        resolution: '720p',
        aspectRatio: '16:9'
      })
    ).rejects.toThrow(/Free Tier|无免费配额|Paid Tier 1/)
  })

  it('polls video until done and extracts video_url as download address', async () => {
    getMock.mockResolvedValueOnce({
      data: {
        id: 'video-123',
        status: 'completed',
        video_url: 'https://example.com/v.mp4'
      }
    })
    const result = await googleAdapter.pollVideo(provider(), {
      jobId: 'video-123',
      pollingUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/videos/video-123'
    })
    expect(result.status).toBe('completed')
    expect(result.progress).toBe(100)
    expect(result.downloadUrl).toBe('https://example.com/v.mp4')
  })

  it('maps queued / failed video job statuses', async () => {
    getMock.mockResolvedValueOnce({
      data: { id: 'video-123', status: 'queued' }
    })
    const queued = await googleAdapter.pollVideo(provider(), {
      jobId: 'video-123',
      pollingUrl: '/videos/video-123'
    })
    expect(queued.status).toBe('pending')

    getMock.mockResolvedValueOnce({
      data: { id: 'video-123', status: 'failed', error: { message: 'boom' } }
    })
    const failed = await googleAdapter.pollVideo(provider(), {
      jobId: 'video-123',
      pollingUrl: '/videos/video-123'
    })
    expect(failed.status).toBe('failed')
    expect(failed.error).toBe('boom')
    expect(failed.downloadUrl).toBeUndefined()
  })

  it('rejects speech with a clear message', async () => {
    await expect(
      googleAdapter.generateSpeech(provider(), 'tts-1', { input: 'hi' })
    ).rejects.toThrow(/仅支持文本/)
  })
})
