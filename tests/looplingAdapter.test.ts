import { Readable } from 'node:stream'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

import { modelProviderFacade } from '../src/main/services/modelProviders/facade'
import { looplingAdapter } from '../src/main/services/modelProviders/loopling/adapter'

const TASK_ID = 'vgen_0b7c6f1e-2d4a-4e8b-9c3f-5a1d7e2b8c40'
const FILE_ID = 'file_5b0e2c9d7a4f41e8b3c6d1a9f2e7b480'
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

/** 提交并跑完重试间隔 */
async function submit(input: Partial<GenerateVideoInput> & { prompt: string }) {
  const result = looplingAdapter
    .submitVideo(provider(), 'happywan', input)
    .then((job) => ({ job, error: '' }))
    .catch((err: Error) => ({ job: undefined, error: err.message }))
  await vi.runAllTimersAsync()
  return result
}

function submittedKeys(): string[] {
  return postMock.mock.calls
    .filter(([path]) => path === '/video/generations')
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
    expect(createMock).not.toHaveBeenCalled()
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
    ['a lost connection', lostConnection],
    ['a gateway page', gatewayPage],
    ['a 500', refusal(500, 'server_error', 'internal_error', 'Something went wrong.')],
    ['a 409', refusal(409, 'invalid_request_error', 'idempotency_conflict', 'Retry in a moment.')]
  ])('repeats the same request under the same key after %s', async (_name, failure) => {
    postMock.mockRejectedValueOnce(failure).mockResolvedValueOnce(accepted)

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

  it('does not call a refusal final once an earlier try was unclear', async () => {
    postMock
      .mockRejectedValueOnce(lostConnection)
      .mockRejectedValueOnce(refusal(429, 'rate_limit_error', 'rate_limit_exceeded', 'Slow down.'))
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
