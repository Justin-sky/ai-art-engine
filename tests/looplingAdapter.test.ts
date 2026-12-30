import { Readable } from 'node:stream'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GenerateVideoInput, ModelProviderInstance } from '../src/shared/modelProvider'
import { createEmptyModalityMap } from '../src/shared/modelProvider'
import { parseImageGenerateCapabilities } from '../src/shared/graph/imageGenerateParams'

type ClientConfig = { baseURL?: string; timeout?: number; headers?: Record<string, string> }

const getMock = vi.fn()
const postMock = vi.fn()
const createMock = vi.fn((_config?: ClientConfig) => ({
  get: getMock,
  post: postMock
}))

vi.mock('axios', () => ({
  default: {
    create: (config?: ClientConfig) => createMock(config),
    isAxiosError: (err: unknown) =>
      Boolean(err && typeof err === 'object' && (err as { isAxiosError?: boolean }).isAxiosError)
  }
}))

import { modelProviderFacade } from '../src/main/services/modelProviders/facade'
import { looplingAdapter } from '../src/main/services/modelProviders/loopling/adapter'
import * as registry from '../src/main/services/modelProviders/registry'
import { settingsService } from '../src/main/services/settingsService'

const TASK_ID = 'vgen_0b7c6f1e-2d4a-4e8b-9c3f-5a1d7e2b8c40'
const FILE_ID = 'file_5b0e2c9d7a4f41e8b3c6d1a9f2e7b480'
const IMAGE_ID = 'img_3f1c9a52-7b0e-4d6a-8e21-c94d5a7f0b36'
const IMAGE_URL = 'https://media.example.com/boat.png?signature=1'
const PNG_DATA_URL = 'data:image/png;base64,aGVsbG8='

function provider(overrides?: Partial<ModelProviderInstance>): ModelProviderInstance {
  return {
    id: 'loopling-1',
    providerKind: 'loopling',
    label: 'loopling',
    apiKey: 'test-key',
    baseUrl: 'https://loopling.ai/v1',
    enabled: true,
    modalities: createEmptyModalityMap(),
    ...overrides
  }
}

const accepted = {
  data: {
    id: TASK_ID,
    object: 'video.generation',
    status: 'queued',
    model: 'happywan',
    created_at: '2026-12-23T16:00:00.000Z',
    seed: 7,
    request: { resolution: '480p', duration: 2, metadata: { client: 'ai-art-engine' } }
  }
}

function httpError(status: number, data: unknown) {
  return { isAxiosError: true, message: `status code ${status}`, response: { status, data } }
}

function refusal(status: number, type: string, code: string, message: string) {
  return httpError(status, { error: { type, code, message, request_id: 'r-1' } })
}

const lostConnection = { isAxiosError: true, code: 'ECONNRESET', message: 'socket hang up' }
const gatewayPage = httpError(502, '<html><body>Bad Gateway</body></html>')
const notReady = refusal(
  504,
  'provider_error',
  'generation_not_ready',
  `The picture is still being made: ${IMAGE_ID}. Send the same request again within 15 minutes to get it.`
)
const withKey = { headers: { 'Idempotency-Key': expect.stringMatching(/^[0-9a-f-]{36}$/) } }

/** 提交并跑完重试间隔 */
async function submit(input: Partial<GenerateVideoInput> & { prompt: string }) {
  const result = looplingAdapter
    .submitVideo(provider(), 'happywan', input)
    .then((job) => ({ job, error: '' }))
    .catch((err: Error) => ({ job: undefined, error: err.message }))
  await vi.runAllTimersAsync()
  return result
}

/** 生成图片并跑完重试间隔 */
async function generateImage(prompt: string) {
  const result = looplingAdapter
    .generateImage(provider(), 'seedream-5.0-flash', { prompt })
    .then(({ images }) => ({ images, error: '' }))
    .catch((err: Error) => ({ images: undefined, error: err.message }))
  await vi.runAllTimersAsync()
  return result
}

function submittedKeys(path = '/video/generations'): string[] {
  return postMock.mock.calls
    .filter(([called]) => called === path)
    .map(([, , config]) => config.headers['Idempotency-Key'])
}

describe('looplingAdapter', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    getMock.mockReset()
    postMock.mockReset()
    createMock.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('lists only the video models and resolutions on sale', async () => {
    const constraints = {
      resolutions: ['480p', '1080p'],
      aspect_ratios: ['16:9', '9:16'],
      duration_seconds: { min: 4, max: 6 },
      references: { total: 5, images: 3, videos: 1, audio: 1 },
      frames: true,
      sound_always: false
    }
    getMock.mockResolvedValueOnce({
      data: {
        object: 'list',
        data: [
          {
            id: 'happywan',
            type: 'video',
            label: 'HappyWan',
            available: true,
            availability: { resolutions: { '480p': true, '1080p': false } },
            constraints
          },
          {
            id: 'pixverse-v7',
            type: 'video',
            available: true,
            constraints: { ...constraints, last_frame: false }
          },
          {
            id: 'magi-2',
            type: 'video',
            available: true,
            constraints: { ...constraints, frames: false, sound_always: true }
          },
          { id: 'paused', type: 'video', available: false, constraints },
          { id: 'nano-banana-3', type: 'image', available: true }
        ]
      }
    })

    const models = await looplingAdapter.fetchCatalog(provider(), 'video')

    expect(models.map((model) => model.id)).toEqual(['happywan', 'pixverse-v7', 'magi-2'])
    expect(models[0]).toEqual({
      id: 'happywan',
      name: 'HappyWan',
      modality: 'video',
      capabilities: {
        supported_resolutions: ['480p'],
        supported_aspect_ratios: ['16:9', '9:16'],
        supported_durations: [4, 5, 6],
        supported_frame_images: ['first_frame', 'last_frame'],
        generate_audio: true,
        max_input_images: 3,
        max_input_videos: 1,
        max_input_audios: 1
      }
    })
    expect(models[1]!.capabilities!.supported_frame_images).toEqual(['first_frame'])
    expect(models[2]!.capabilities).toMatchObject({
      supported_frame_images: [],
      generate_audio: false
    })
    expect(await looplingAdapter.fetchCatalog(provider(), 'text')).toEqual([])
  })

  it('lists the image models with the sizes, ratios and references each one takes', async () => {
    getMock.mockResolvedValueOnce({
      data: {
        object: 'list',
        data: [
          {
            id: 'seedream-5.0-flash',
            type: 'image',
            label: 'Seedream 5.0 Flash',
            available: true,
            constraints: {
              sizes: ['1.5K', '2K'],
              aspect_ratios: ['1:1', '16:9'],
              max_reference_images: 10
            }
          },
          { id: 'paused', type: 'image', available: false },
          { id: 'happywan', type: 'video', available: true }
        ]
      }
    })

    const models = await looplingAdapter.fetchCatalog(provider(), 'image')

    expect(models).toHaveLength(1)
    expect(models[0]).toMatchObject({
      id: 'seedream-5.0-flash',
      name: 'Seedream 5.0 Flash',
      modality: 'image'
    })
    expect(parseImageGenerateCapabilities(models[0]!.capabilities!.supported_parameters)).toEqual({
      aspectRatios: ['1:1', '16:9'],
      resolutions: ['1.5K', '2K'],
      qualities: [],
      outputFormats: [],
      counts: [1, 2, 4],
      maxInputReferences: 10
    })
  })

  it('checks the key against the account, because the model list is public', async () => {
    getMock.mockRejectedValueOnce(
      refusal(401, 'authentication_error', 'invalid_api_key', 'The API key is invalid.')
    )
    await expect(looplingAdapter.assertAuth(provider())).rejects.toThrow('The API key is invalid.')
    expect(getMock.mock.calls[0]![0]).toBe('/me')
  })

  it('never sends the key to another address', async () => {
    const other = provider({ baseUrl: 'https://loopling.ai.example.com/v1' })
    await expect(looplingAdapter.assertAuth(other)).rejects.toThrow('https://loopling.ai/v1')
    await expect(
      looplingAdapter.submitVideo(other, 'happywan', { prompt: 'a paper boat' })
    ).rejects.toThrow('https://loopling.ai/v1')
    await expect(
      looplingAdapter.generateImage(other, 'seedream-5.0-flash', { prompt: 'a paper boat' })
    ).rejects.toThrow('https://loopling.ai/v1')
    expect(createMock).not.toHaveBeenCalled()
  })

  it('generates an image from text', async () => {
    postMock.mockResolvedValueOnce({ data: { data: [{ id: IMAGE_ID, url: IMAGE_URL }] } })

    const result = await looplingAdapter.generateImage(provider(), 'seedream-5.0-flash', {
      prompt: 'a paper boat',
      resolution: '1.5K',
      aspectRatio: '16:9',
      quality: 'medium',
      n: 1,
      seed: 7
    })

    expect(result).toEqual({ images: [IMAGE_URL], model: 'seedream-5.0-flash' })
    expect(postMock.mock.calls).toEqual([
      [
        '/images/generations',
        {
          model: 'seedream-5.0-flash',
          prompt: 'a paper boat',
          response_format: 'url',
          size: '1.5K',
          aspect_ratio: '16:9',
          n: 1
        },
        withKey
      ]
    ])
    // 图片最长要等 200 秒才有答复
    expect(createMock.mock.calls[0]![0]!.timeout).toBeGreaterThan(200_000)
  })

  it('sends every reference image in order', async () => {
    postMock.mockResolvedValueOnce({ data: { data: [{ id: IMAGE_ID, url: IMAGE_URL }] } })

    await looplingAdapter.generateImage(provider(), 'nano-banana-3', {
      prompt: 'the boat of @1 on the lake of @2',
      inputReferences: [PNG_DATA_URL, 'https://example.com/lake.png']
    })

    expect(postMock.mock.calls).toEqual([
      [
        '/images/edits',
        {
          model: 'nano-banana-3',
          prompt: 'the boat of 图1 on the lake of 图2',
          response_format: 'url',
          image: [PNG_DATA_URL, 'https://example.com/lake.png']
        },
        withKey
      ]
    ])
  })

  it.each([
    ['a lost connection', () => Promise.reject(lostConnection)],
    ['200 seconds without an image', () => Promise.reject(notReady)],
    ['an answer without an image', async () => ({ data: { id: IMAGE_ID, status: 'queued' } })]
  ])('asks for the same image under the same key after %s', async (_name, unclear) => {
    postMock
      .mockImplementationOnce(unclear)
      .mockResolvedValueOnce({ data: { data: [{ id: IMAGE_ID, url: IMAGE_URL }] } })

    expect((await generateImage('a paper boat')).images).toEqual([IMAGE_URL])
    const [first, second] = postMock.mock.calls
    expect(second).toEqual(first)
    expect(first![2]).toEqual(withKey)
  })

  it('takes a failed image as final, also after an unclear try, and starts over with a new key', async () => {
    postMock
      .mockRejectedValueOnce(lostConnection)
      .mockRejectedValue(refusal(503, 'provider_error', 'provider_failed', 'The model is busy.'))
    const { error } = await generateImage('a paper boat')
    expect(error).toContain('The model is busy.')
    expect(error).not.toContain('developers/usage')
    await generateImage('a paper boat')

    const [lost, failed, next] = submittedKeys('/images/generations')
    expect(failed).toBe(lost)
    expect(next).not.toBe(lost)
    expect(postMock).toHaveBeenCalledTimes(3)
  })

  it('never orders an unclear image again at another provider', async () => {
    const image = {
      ...createEmptyModalityMap(),
      image: { selectedModelIds: ['seedream-5.0-flash'], defaultModelId: 'seedream-5.0-flash' }
    }
    vi.spyOn(settingsService, 'get').mockReturnValue({
      models: {
        providers: ['loopling-1', 'loopling-2'].map((id) => provider({ id, modalities: image }))
      }
    } as ReturnType<typeof settingsService.get>)
    vi.spyOn(registry, 'getProviderAdapter').mockReturnValue(looplingAdapter)
    postMock.mockRejectedValue(lostConnection)

    const outcome = expect(
      modelProviderFacade.generateImage({ prompt: 'a paper boat', model: 'seedream-5.0-flash' })
    ).rejects.toMatchObject({
      code: 'provider.loopling.submit-unclear',
      message: expect.stringContaining('socket hang up')
    })
    await vi.runAllTimersAsync()
    await outcome

    expect(postMock).toHaveBeenCalledTimes(3)
    expect(new Set(submittedKeys('/images/generations')).size).toBe(1)
  })

  it('keeps the selected Loopling instance when Ark also offers Seedream Pro', async () => {
    const image = (model: string) => ({
      ...createEmptyModalityMap(),
      image: { selectedModelIds: [model], defaultModelId: model }
    })
    const ark = provider({
      id: 'ark-1',
      providerKind: 'volcengine-ark',
      modalities: image('doubao-seedream-5-0-pro')
    })
    const model = 'seedream-5.0-pro'
    const loopling = provider({ modalities: image(model) })
    vi.spyOn(settingsService, 'get').mockReturnValue({
      models: { providers: [ark, loopling] }
    } as ReturnType<typeof settingsService.get>)
    const generateImage = vi.fn(async () => ({ images: [IMAGE_URL], model }))
    vi.spyOn(registry, 'getProviderAdapter').mockReturnValue({ ...looplingAdapter, generateImage })
    const result = await modelProviderFacade.generateImage({
      prompt: 'a paper boat',
      providerInstanceId: loopling.id
    })

    expect(generateImage).toHaveBeenCalledOnce()
    expect(generateImage).toHaveBeenCalledWith(
      loopling,
      model,
      expect.objectContaining({ prompt: 'a paper boat' })
    )
    expect(result.images).toEqual([IMAGE_URL])
  })

  it('submits text to video', async () => {
    postMock.mockResolvedValueOnce(accepted)

    const { job } = await submit({
      prompt: 'a paper boat',
      duration: 2,
      resolution: '480P',
      aspectRatio: '16:9',
      generateAudio: false,
      seed: 7
    })

    expect(job).toEqual({
      jobId: TASK_ID,
      pollingUrl: `/video/generations/${TASK_ID}`,
      status: 'queued',
      model: 'happywan'
    })
    expect(postMock.mock.calls[0]!.slice(0, 2)).toEqual([
      '/video/generations',
      {
        model: 'happywan',
        prompt: 'a paper boat',
        duration: 2,
        resolution: '480p',
        aspect_ratio: '16:9',
        generate_audio: false,
        seed: 7,
        metadata: { client: 'ai-art-engine' }
      }
    ])
    expect(submittedKeys()[0]).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('uploads local images first and leaves web addresses alone', async () => {
    postMock.mockResolvedValueOnce({ data: { id: FILE_ID, object: 'file', kind: 'image' } })
    postMock.mockResolvedValueOnce(accepted)

    await submit({
      prompt: 'a paper boat',
      firstFrameImageUrl: PNG_DATA_URL,
      lastFrameImageUrl: 'https://example.com/last.png'
    })

    const [path, form] = postMock.mock.calls[0]!
    expect(path).toBe('/files')
    expect(await ((form as FormData).get('file') as Blob).text()).toBe('hello')
    expect(postMock.mock.calls[1]![1]).toMatchObject({
      first_frame_url: FILE_ID,
      last_frame_url: 'https://example.com/last.png'
    })
  })

  it('submits nothing when an upload gives no file id', async () => {
    postMock.mockResolvedValueOnce({ data: '<html>Welcome</html>' })
    const { error } = await submit({ prompt: 'a paper boat', firstFrameImageUrl: PNG_DATA_URL })
    expect(error).toContain('file id')
    expect(submittedKeys()).toEqual([])
  })

  it('sorts references by kind', async () => {
    postMock.mockResolvedValueOnce(accepted)
    await submit({
      prompt: 'a paper boat',
      inputReferences: [
        'https://example.com/a.png',
        { kind: 'image_url', url: 'https://example.com/b.png' },
        { kind: 'video_url', url: 'https://example.com/c.mp4' },
        { kind: 'audio_url', url: 'https://example.com/d.mp3' }
      ]
    })
    expect(postMock.mock.calls[0]![1]).toMatchObject({
      reference_image_urls: ['https://example.com/a.png', 'https://example.com/b.png'],
      reference_video_urls: ['https://example.com/c.mp4'],
      reference_audio_urls: ['https://example.com/d.mp3']
    })
  })

  it.each([
    ['a lost connection', () => Promise.reject(lostConnection)],
    ['a gateway page', () => Promise.reject(gatewayPage)],
    ['a 500', () => Promise.reject(refusal(500, 'server_error', 'internal_error', 'Oops.'))],
    [
      'a 409',
      () => Promise.reject(refusal(409, 'invalid_request_error', 'idempotency_conflict', 'Retry.'))
    ],
    ['an answer without an id', async () => ({ data: '<html>Welcome</html>' })]
  ])('repeats the same request under the same key after %s', async (_name, unclear) => {
    postMock.mockImplementationOnce(unclear).mockResolvedValueOnce(accepted)

    const { job } = await submit({ prompt: 'a paper boat' })

    expect(job?.jobId).toBe(TASK_ID)
    const [first, second] = postMock.mock.calls
    expect(second).toEqual(first)
    expect(submittedKeys()).toHaveLength(2)
  })

  it('keeps the key of an unclear submit for the next identical one', async () => {
    postMock.mockRejectedValue(lostConnection)
    const { error } = await submit({ prompt: 'an unclear boat' })
    expect(error).toContain('https://loopling.ai/developers/usage')
    expect(error).toContain('socket hang up')
    const [unclearKey] = submittedKeys()

    postMock.mockReset().mockResolvedValue(accepted)
    await submit({ prompt: 'another boat' })
    await submit({ prompt: 'an unclear boat' })
    await submit({ prompt: 'an unclear boat' })

    const [other, repeated, afterwards] = submittedKeys()
    expect(repeated).toBe(unclearKey)
    expect(other).not.toBe(unclearKey)
    expect(afterwards).not.toBe(unclearKey)
  })

  it('takes a refusal as final and starts over with a new key', async () => {
    postMock.mockRejectedValue(
      refusal(402, 'insufficient_ink_error', 'insufficient_ink', `Add funds. ${'x'.repeat(2000)}`)
    )
    const { error } = await submit({ prompt: 'a paper boat' })
    expect(error).toContain('Add funds.')
    expect(error).not.toContain('developers/usage')
    expect(error.length).toBeLessThan(600)
    await submit({ prompt: 'a paper boat' })
    expect(new Set(submittedKeys()).size).toBe(2)
  })

  it('takes a rate limit as final, but not once an earlier try was unclear', async () => {
    postMock.mockRejectedValue(
      refusal(429, 'rate_limit_error', 'rate_limit_exceeded', 'Slow down.')
    )
    const { error: refused } = await submit({ prompt: 'a paper boat' })
    expect(refused).toContain('Slow down.')
    expect(refused).not.toContain('developers/usage')

    postMock.mockRejectedValueOnce(lostConnection)
    const { error } = await submit({ prompt: 'a paper boat' })
    expect(error).toContain('developers/usage')
    expect(error).toContain('Slow down.')
  })

  it('maps the states of a generation', async () => {
    const poll = async (data: Record<string, unknown>) => {
      getMock.mockResolvedValueOnce({ data: { id: TASK_ID, ...data } })
      return looplingAdapter.pollVideo(provider(), { jobId: TASK_ID, pollingUrl: '' })
    }

    expect(await poll({ status: 'queued' })).toMatchObject({ status: 'pending', progress: 15 })
    expect(await poll({ status: 'running', progress: 40 })).toMatchObject({
      status: 'in_progress',
      progress: 40
    })
    const url = 'https://media.example.com/clip.mp4?signature=1'
    expect(await poll({ status: 'succeeded', video: { url } })).toMatchObject({
      status: 'completed',
      progress: 100,
      downloadUrl: url,
      resourceId: TASK_ID
    })
    expect(
      await poll({ status: 'failed', error: { code: 'content_rejected', message: 'Rejected.' } })
    ).toMatchObject({ status: 'failed', error: 'Rejected.', resourceId: undefined })
    expect(await poll({ status: 'cancelled' })).toMatchObject({ status: 'failed' })
    expect(getMock.mock.calls[0]![0]).toBe(`/video/generations/${TASK_ID}`)

    getMock.mockRejectedValueOnce(lostConnection)
    await expect(
      looplingAdapter.pollVideo(provider(), { jobId: TASK_ID, pollingUrl: '' })
    ).rejects.toThrow(TASK_ID)
  })

  it('downloads the video without the API key', async () => {
    vi.useRealTimers()
    getMock.mockResolvedValueOnce({ data: Readable.from(['clip']) })
    const file = join(mkdtempSync(join(tmpdir(), 'aae-loopling-')), 'clip.mp4')
    createMock.mockClear()

    await modelProviderFacade.downloadVideoToFile(
      provider(),
      'https://media.example.com/clip.mp4?signature=1',
      file
    )

    expect(readFileSync(file, 'utf8')).toBe('clip')
    expect(createMock.mock.calls.map(([config]) => config?.headers?.Authorization)).toEqual([
      undefined
    ])
  })
})
