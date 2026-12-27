import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelProviderInstance } from '../src/shared/modelProvider'
import { createEmptyModalityMap, MODEL_PROVIDER_KINDS } from '../src/shared/modelProvider'

const getMock = vi.fn()
const postMock = vi.fn()

vi.mock('axios', () => ({
  default: {
    create: () => ({ get: getMock, post: postMock }),
    isAxiosError: (err: unknown) =>
      Boolean(err && typeof err === 'object' && (err as { isAxiosError?: boolean }).isAxiosError)
  }
}))

import {
  atlasCloudAdapter,
  buildAtlasImageBody,
  buildAtlasVideoBody
} from '../src/main/services/modelProviders/atlascloud/adapter'

function provider(): ModelProviderInstance {
  return {
    id: 'atlas-1',
    providerKind: 'atlascloud',
    label: 'Atlas Cloud',
    apiKey: 'test-key',
    baseUrl: 'https://api.atlascloud.ai/v1',
    enabled: true,
    modalities: createEmptyModalityMap()
  }
}

describe('atlasCloudAdapter', () => {
  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
  })

  it('registers a UTM-tagged key page', () => {
    const meta = MODEL_PROVIDER_KINDS.find((k) => k.id === 'atlascloud')
    expect(meta?.defaultBaseUrl).toBe('https://api.atlascloud.ai/v1')
    expect(meta?.credentialsUrl).toContain('utm_campaign=ai-art-engine')
  })

  it('lists only text-to-image / edit image models and text-to-video / image-to-video models', async () => {
    const rows = {
      data: {
        data: [
          {
            model: 'google/nano-banana-2/text-to-image',
            type: 'Image',
            displayName: 'Nano Banana 2'
          },
          { model: 'google/nano-banana-2/edit', type: 'Image' },
          { model: 'tripo-h3.1/text-to-3d', type: 'Image' },
          { model: 'atlascloud/image-upscaler', type: 'Image' },
          { model: 'bytedance/seedance-2.0/text-to-video', type: 'Video' },
          { model: 'bytedance/seedance-2.0/reference-to-video', type: 'Video' },
          { model: 'minimax/h3/image-to-video', type: 'Video' }
        ]
      }
    }
    getMock.mockResolvedValue(rows)
    const images = await atlasCloudAdapter.fetchCatalog(provider(), 'image')
    expect(images.map((m) => m.id)).toEqual([
      'google/nano-banana-2/text-to-image',
      'google/nano-banana-2/edit'
    ])
    expect(images[0]!.name).toBe('Nano Banana 2')
    const videos = await atlasCloudAdapter.fetchCatalog(provider(), 'video')
    expect(videos.map((m) => m.id)).toEqual([
      'bytedance/seedance-2.0/text-to-video',
      'minimax/h3/image-to-video'
    ])
    expect(getMock.mock.calls[0]![0]).toBe('https://api.atlascloud.ai/api/v1/models')
    expect(await atlasCloudAdapter.fetchCatalog(provider(), 'audio')).toEqual([])
  })

  it('lists text models from /v1/models', async () => {
    getMock.mockResolvedValueOnce({ data: { data: [{ id: 'deepseek-ai/deepseek-v4-flash' }] } })
    const models = await atlasCloudAdapter.fetchCatalog(provider(), 'text')
    expect(models.map((m) => m.id)).toEqual(['deepseek-ai/deepseek-v4-flash'])
    expect(getMock.mock.calls[0]![0]).toBe('/models')
  })

  it('builds image and video bodies with only the options that were set', () => {
    expect(
      buildAtlasImageBody('google/nano-banana-2/edit', {
        prompt: 'p',
        aspectRatio: '1:1',
        resolution: '2K',
        inputReferences: ['https://x/a.png', ' ']
      })
    ).toEqual({
      model: 'google/nano-banana-2/edit',
      prompt: 'p',
      aspect_ratio: '1:1',
      resolution: '2k',
      images: ['https://x/a.png']
    })
    expect(buildAtlasVideoBody('m', { prompt: 'p' })).toEqual({ model: 'm', prompt: 'p' })
    expect(
      buildAtlasVideoBody('m', {
        prompt: 'p',
        duration: 4.6,
        generateAudio: false,
        firstFrameImageUrl: 'https://x/f.png',
        lastFrameImageUrl: 'https://x/l.png'
      })
    ).toEqual({
      model: 'm',
      prompt: 'p',
      duration: 4,
      generate_audio: false,
      image: 'https://x/f.png',
      last_image: 'https://x/l.png'
    })
  })

  it('submits video to /api/v1/model/generateVideo and maps polling results', async () => {
    postMock.mockResolvedValueOnce({ data: { data: { id: 'pred-1', status: 'processing' } } })
    const job = await atlasCloudAdapter.submitVideo(provider(), 'm', { prompt: 'p' })
    expect(postMock.mock.calls[0]![0]).toBe('https://api.atlascloud.ai/api/v1/model/generateVideo')
    expect(job).toMatchObject({ jobId: 'pred-1', model: 'm' })

    getMock.mockResolvedValueOnce({
      data: { data: { id: 'pred-1', status: 'completed', outputs: ['https://cdn/x.mp4'] } }
    })
    expect(await atlasCloudAdapter.pollVideo(provider(), job)).toMatchObject({
      status: 'completed',
      downloadUrl: 'https://cdn/x.mp4'
    })
    expect(getMock.mock.calls[0]![0]).toBe(
      'https://api.atlascloud.ai/api/v1/model/prediction/pred-1'
    )

    getMock.mockResolvedValueOnce({
      data: { data: { id: 'pred-1', status: 'failed', error: 'bad prompt' } }
    })
    expect(await atlasCloudAdapter.pollVideo(provider(), job)).toMatchObject({
      status: 'failed',
      error: 'bad prompt'
    })
  })

  it('polls an image prediction until it completes', async () => {
    vi.useFakeTimers()
    postMock.mockResolvedValueOnce({ data: { data: { id: 'img-1', status: 'starting' } } })
    getMock
      .mockResolvedValueOnce({ data: { data: { id: 'img-1', status: 'processing' } } })
      .mockResolvedValueOnce({
        data: { data: { id: 'img-1', status: 'completed', outputs: ['https://cdn/a.png'] } }
      })
    const pending = atlasCloudAdapter.generateImage(provider(), 'm', { prompt: 'p' })
    await vi.runAllTimersAsync()
    expect(await pending).toEqual({ images: ['https://cdn/a.png'], model: 'm' })
    vi.useRealTimers()
  })
})
