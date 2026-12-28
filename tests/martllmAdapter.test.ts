import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GenerateVideoInput, ModelProviderInstance } from '../src/shared/modelProvider'
import { createEmptyModalityMap } from '../src/shared/modelProvider'

const getMock = vi.fn()
const postMock = vi.fn()
const createMock = vi.fn((_config?: { headers?: Record<string, string> }) => ({
  get: getMock,
  post: postMock
}))

vi.mock('axios', () => ({
  default: {
    create: (config?: { headers?: Record<string, string> }) => createMock(config),
    isAxiosError: (err: unknown) =>
      Boolean(err && typeof err === 'object' && (err as { isAxiosError?: boolean }).isAxiosError)
  }
}))

import {
  buildMartLlmImageBody,
  buildMartLlmVideoBody,
  martLlmAdapter
} from '../src/main/services/modelProviders/martllm/adapter'

const JOB_ID = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f'
const SEEDANCE = 'bytedance/seedance-2-0-text-to-video'
const PNG_DATA_URL = 'data:image/png;base64,aGVsbG8='

function provider(overrides?: Partial<ModelProviderInstance>): ModelProviderInstance {
  return {
    id: 'martllm-1',
    providerKind: 'martllm',
    label: 'MartLLM',
    apiKey: 'mart_test',
    baseUrl: 'https://api.martllm.com/v1',
    enabled: true,
    modalities: createEmptyModalityMap(),
    ...overrides
  }
}

function httpError(status: number, data: unknown) {
  return { isAxiosError: true, message: `status code ${status}`, response: { status, data } }
}

const refusal = httpError(400, {
  error: { code: 'invalid_request', type: 'invalid_request_error', message: 'prompt is required' }
})
const lostConnection = { isAxiosError: true, code: 'ECONNRESET', message: 'socket hang up' }
const submit = (input: Partial<GenerateVideoInput>) =>
  martLlmAdapter.submitVideo(provider(), SEEDANCE, { prompt: 'a cat', ...input })

describe('martLlmAdapter', () => {
  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
    createMock.mockClear()
  })

  it('lists video models that make a clip, with what the list says about each', async () => {
    getMock.mockResolvedValue({
      data: {
        data: [
          {
            id: 'bytedance/seedance-2-0-image-to-video',
            display_name: 'Seedance 2.0 Image-to-Video',
            available: true,
            endpoints: ['/v1/video/generations'],
            media_options: { features: ['audio', 'end_image', 'image-to-video'] },
            pricing: { resolutions: [{ resolution: '480p' }, { resolution: '720p' }] }
          },
          {
            id: 'bytedance/seedance-2-0-reference-to-video',
            available: true,
            endpoints: ['/v1/video/generations'],
            media_options: { features: ['reference_images', 'reference_videos'] }
          },
          {
            id: 'alibaba/happy-wan-prime-video-extend',
            available: true,
            endpoints: ['/v1/video/generations'],
            media_options: { features: ['video-extend', 'audio'] }
          },
          {
            id: 'adult/model',
            available: true,
            nsfw: true,
            endpoints: ['/v1/video/generations'],
            media_options: { features: ['text-to-video'] }
          },
          {
            id: 'resting/model',
            available: false,
            endpoints: ['/v1/video/generations'],
            media_options: { features: ['text-to-video'] }
          }
        ]
      }
    })
    const videos = await martLlmAdapter.fetchCatalog(provider(), 'video')
    expect(getMock).toHaveBeenCalledWith('/models', { params: { type: 'video' } })
    expect(videos.map((model) => model.id)).toEqual([
      'bytedance/seedance-2-0-image-to-video',
      'bytedance/seedance-2-0-reference-to-video'
    ])
    expect(videos[0]).toMatchObject({
      name: 'Seedance 2.0 Image-to-Video',
      capabilities: {
        supported_resolutions: ['480p', '720p'],
        supported_frame_images: ['first_frame', 'last_frame'],
        generate_audio: true,
        max_input_images: 0,
        max_input_videos: 0
      }
    })
    expect(videos[1]!.capabilities).not.toHaveProperty('max_input_images')
    expect(videos[1]!.capabilities).not.toHaveProperty('max_input_videos')
  })

  it('lists picture models and says which take no source picture', async () => {
    getMock.mockResolvedValue({
      data: {
        data: [
          {
            id: 'venice/z-image-turbo',
            endpoints: ['/v1/images/generations'],
            media_options: { features: ['aspect_ratio'] },
            pricing: { resolutions: [{ resolution: '1K' }, { resolution: '2K' }] }
          },
          {
            id: 'google/nano-banana-pro-edit',
            endpoints: ['/v1/images/generations', '/v1/images/edits'],
            media_options: { features: ['image_edit', 'multi-image'] }
          }
        ]
      }
    })
    const images = await martLlmAdapter.fetchCatalog(provider(), 'image')
    expect(images[0]!.capabilities).toEqual({
      supported_parameters: { resolution: { values: ['1K', '2K'] }, input_references: { max: 0 } }
    })
    expect(images[1]!.capabilities).toEqual({ supported_parameters: {} })
  })

  it('never sends the key to another address', async () => {
    await expect(
      martLlmAdapter.fetchCatalog(provider({ baseUrl: 'https://example.com/v1' }), 'video')
    ).rejects.toThrow(/api\.martllm\.com/)
    expect(createMock).not.toHaveBeenCalled()
  })

  it('builds the video request with MartLLM field names', () => {
    expect(
      buildMartLlmVideoBody(SEEDANCE, {
        prompt: 'a cat',
        resolution: '720P',
        aspectRatio: '16:9',
        duration: 5.4,
        generateAudio: false,
        seed: 7.8,
        firstFrameImageUrl: PNG_DATA_URL,
        lastFrameImageUrl: ' https://example.com/last.png ',
        inputReferences: [
          'https://example.com/a.png',
          { kind: 'video_url', url: 'https://example.com/a.mp4' },
          { kind: 'audio_url', url: 'https://example.com/a.mp3' }
        ]
      })
    ).toEqual({
      model: SEEDANCE,
      prompt: 'a cat',
      resolution: '720p',
      aspect_ratio: '16:9',
      duration_seconds: 5,
      audio: false,
      seed: 7,
      image_url: PNG_DATA_URL,
      end_image_url: 'https://example.com/last.png',
      input_images: ['https://example.com/a.png'],
      reference_video_urls: ['https://example.com/a.mp4'],
      audio_url: ['https://example.com/a.mp3']
    })
  })

  it('asks for the picture inside the answer and sends source pictures in input_images', () => {
    expect(
      buildMartLlmImageBody('google/nano-banana-pro-edit', {
        prompt: 'make it blue',
        aspectRatio: '1:1',
        resolution: '2K',
        n: 2,
        inputReferences: [PNG_DATA_URL, ' ']
      })
    ).toEqual({
      model: 'google/nano-banana-pro-edit',
      prompt: 'make it blue',
      response_format: 'b64_json',
      aspect_ratio: '1:1',
      resolution: '2K',
      n: 2,
      input_images: [PNG_DATA_URL]
    })
  })

  it('returns pictures from the answer', async () => {
    postMock.mockResolvedValueOnce({ data: { data: [{ b64_json: 'aGVsbG8=' }] } })
    const result = await martLlmAdapter.generateImage(provider(), 'venice/z-image-turbo', {
      prompt: 'an apple'
    })
    expect(postMock.mock.calls[0]![0]).toBe('/images/generations')
    expect(result.images).toHaveLength(1)
    expect(result.images[0]).toMatch(/^data:image\//)
  })

  it('submits a video once and polls it to the file link', async () => {
    postMock.mockResolvedValueOnce({ data: { id: JOB_ID, status: 'queued' } })
    const job = await submit({})
    expect(job).toMatchObject({ jobId: JOB_ID, status: 'queued' })
    expect(postMock.mock.calls[0]![0]).toBe('/video/generations')
    expect(postMock.mock.calls[0]![2].headers['Idempotency-Key']).toBeTruthy()

    const artifact = `https://api.martllm.com/v1/media/artifacts/${JOB_ID}/0`
    getMock.mockResolvedValueOnce({ data: { status: 'running', progress: 0.4 } })
    getMock.mockResolvedValueOnce({ data: { status: 'succeeded', results: [{ url: artifact }] } })
    getMock.mockResolvedValueOnce({ data: { status: 'expired', error: { message: 'gave up' } } })
    const poll = () => martLlmAdapter.pollVideo(provider(), job)
    expect(await poll()).toMatchObject({ status: 'in_progress', progress: 40 })
    expect(await poll()).toMatchObject({
      status: 'completed',
      downloadUrl: artifact,
      resourceId: JOB_ID
    })
    expect(await poll()).toMatchObject({ status: 'failed', error: 'gave up' })
    expect(getMock).toHaveBeenCalledWith(`/video/generations/${JOB_ID}`)
  })

  it('shows a refusal as it is and does not send it again', async () => {
    postMock.mockRejectedValueOnce(refusal)
    await expect(submit({ prompt: '' })).rejects.toThrow(/prompt is required/)
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('resends an unclear video with the same Idempotency-Key, so it is made once', async () => {
    postMock.mockRejectedValueOnce(lostConnection)
    postMock.mockResolvedValueOnce({ data: { id: JOB_ID, status: 'queued' } })
    await expect(submit({ prompt: 'a dog' })).resolves.toMatchObject({ jobId: JOB_ID })
    const keys = postMock.mock.calls.map((call) => call[2].headers['Idempotency-Key'])
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
  })
})
