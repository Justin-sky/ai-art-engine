import { Readable } from 'node:stream'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

import { modelProviderFacade } from '../src/main/services/modelProviders/facade'
import {
  buildHaryAiVideoBody,
  haryAiAdapter,
  resolveHaryAiPixelSize
} from '../src/main/services/modelProviders/haryai/adapter'

const TASKS_URL = 'https://api.haryai.com/api/v3/contents/generations/tasks'
const TASK_ID = 'task_0b7c6f1e2d4a'
const SEEDANCE = 'doubao-seedance-2-6-261215'
const SEEDREAM = 'dola-seedream-5-5-261028'
const NANO_BANANA = 'gemini-nano-banana-3'
const GPT_IMAGE = 'gpt-image-2.6-sunburst'
const PNG_DATA_URL = 'data:image/png;base64,aGVsbG8='

function provider(overrides?: Partial<ModelProviderInstance>): ModelProviderInstance {
  return {
    id: 'haryai-1',
    providerKind: 'haryai',
    label: 'HaryAI',
    apiKey: 'test-key',
    baseUrl: 'https://api.haryai.com/v1',
    enabled: true,
    modalities: createEmptyModalityMap(),
    ...overrides
  }
}

function httpError(status: number, data: unknown) {
  return { isAxiosError: true, message: `status code ${status}`, response: { status, data } }
}

const lostConnection = { isAxiosError: true, code: 'ECONNRESET', message: 'socket hang up' }
const poll = () => haryAiAdapter.pollVideo(provider(), { jobId: TASK_ID, pollingUrl: '' })
const submit = (input: Partial<GenerateVideoInput>) =>
  haryAiAdapter.submitVideo(provider(), SEEDANCE, { prompt: 'a cat', ...input })

describe('haryAiAdapter', () => {
  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
    createMock.mockClear()
  })

  it('lists image models and Ark-format video models with their limits', async () => {
    const data = {
      object: 'list',
      data: [
        {
          id: SEEDANCE,
          display_name: 'Seedance 2.6',
          model_type: 'video',
          api: 'ark',
          resolutions: ['720p', '1080p'],
          seconds: { min: 4, max: 6 },
          references: { audio: 10, image: 30, seconds: 30, video: 10 }
        },
        {
          id: 'kling-4.5-preview-cn',
          model_type: 'video',
          api: 'ark',
          resolutions: ['480p', '1080p'],
          seconds: { min: 3, max: 5 },
          references: { audio: 0, image: 0, seconds: 0, video: 0 }
        },
        { id: 'happywan', model_type: 'video', api: 'dashscope' },
        {
          id: NANO_BANANA,
          model_type: 'image',
          sizes: ['1K', '2K', '4K'],
          references: { image: 14 }
        },
        { id: 'deepseek-flash', model_type: 'text' }
      ]
    }
    getMock.mockResolvedValue({ data })
    const videos = await haryAiAdapter.fetchCatalog(provider(), 'video')
    expect(videos.map((model) => model.id)).toEqual([SEEDANCE, 'kling-4.5-preview-cn'])
    expect(videos[0]).toMatchObject({
      name: 'Seedance 2.6',
      capabilities: {
        supported_resolutions: ['720p', '1080p'],
        supported_durations: [4, 5, 6],
        generate_audio: true,
        max_input_images: 30,
        max_input_videos: 10,
        max_input_audios: 10
      }
    })
    expect(videos[1]!.capabilities).toMatchObject({ generate_audio: false, max_input_images: 0 })

    const images = await haryAiAdapter.fetchCatalog(provider(), 'image')
    expect(images.map((model) => model.id)).toEqual([NANO_BANANA])
    expect(images[0]!.capabilities).toMatchObject({
      supported_parameters: {
        resolution: { values: ['1K', '2K', '4K'] },
        n: { min: 1, max: 1 },
        input_references: { max: 14 }
      }
    })
    expect(await haryAiAdapter.fetchCatalog(provider(), 'text')).toEqual([])
  })

  it('does not expand untrusted duration ranges into unbounded arrays', async () => {
    const ranges = [
      { min: 4, max: 4 },
      { min: 1, max: 100_000 },
      { min: -5, max: 8 },
      { min: 3, max: 2 },
      { min: 2.5, max: 4 },
      { min: 1, max: '8' }
    ]
    getMock.mockResolvedValueOnce({
      data: {
        data: ranges.map((seconds) => ({ id: SEEDANCE, model_type: 'video', api: 'ark', seconds }))
      }
    })
    const rows = await haryAiAdapter.fetchCatalog(provider(), 'video')
    expect(rows.map((row) => row.capabilities?.supported_durations)).toEqual([
      [4],
      [],
      [],
      [],
      [],
      []
    ])
  })

  it('sends the key to the official address only', async () => {
    const other = provider({ baseUrl: 'https://relay.example.com/v1' })
    await expect(haryAiAdapter.assertAuth(other)).rejects.toThrow('https://api.haryai.com/v1')
    await expect(haryAiAdapter.submitVideo(other, SEEDANCE, { prompt: 'a cat' })).rejects.toThrow(
      'https://api.haryai.com/v1'
    )
    expect(createMock).not.toHaveBeenCalled()
  })

  it('submits a video in the Ark format and always sends the duration', async () => {
    postMock.mockResolvedValueOnce({ data: { id: TASK_ID } })
    const job = await submit({
      resolution: '720P',
      aspectRatio: '16:9',
      generateAudio: false,
      seed: 7
    })
    expect(job).toEqual({
      jobId: TASK_ID,
      pollingUrl: `${TASKS_URL}/${TASK_ID}`,
      status: 'queued',
      model: SEEDANCE
    })
    expect(postMock.mock.calls).toEqual([
      [
        TASKS_URL,
        {
          model: SEEDANCE,
          content: [{ type: 'text', text: 'a cat' }],
          duration: 5,
          resolution: '720p',
          ratio: '16:9',
          generate_audio: false,
          seed: 7
        },
        expect.objectContaining({ maxRedirects: 0 })
      ]
    ])
  })

  it('gives frames and references their roles; a frame sets the ratio', () => {
    const frames = buildHaryAiVideoBody('kling-4.5-preview', {
      prompt: 'a cat',
      aspectRatio: '16:9',
      duration: 8,
      seed: 7,
      firstFrameImageUrl: PNG_DATA_URL,
      lastFrameImageUrl: 'https://cdn.example.com/end.png'
    })
    expect(frames).toEqual({
      model: 'kling-4.5-preview',
      content: [
        { type: 'text', text: 'a cat' },
        { type: 'image_url', image_url: { url: PNG_DATA_URL }, role: 'first_frame' },
        {
          type: 'image_url',
          image_url: { url: 'https://cdn.example.com/end.png' },
          role: 'last_frame'
        }
      ],
      duration: 8,
      ratio: 'adaptive'
    })
    const references = buildHaryAiVideoBody(SEEDANCE, {
      prompt: '@1 walks like @2',
      aspectRatio: '9:16',
      inputReferences: [
        'https://cdn.example.com/a.png',
        { kind: 'video_url', url: 'https://cdn.example.com/b.mp4' },
        { kind: 'audio_url', url: 'https://cdn.example.com/c.mp3' }
      ]
    })
    expect(references.ratio).toBe('9:16')
    expect((references.content as Array<{ role?: string }>).map((item) => item.role)).toEqual([
      undefined,
      'reference_image',
      'reference_video',
      'reference_audio'
    ])
  })

  it.each([
    ['a lost connection', () => Promise.reject(lostConnection)],
    ['a gateway page', () => Promise.reject(httpError(502, '<html>Bad Gateway</html>'))],
    ['a gateway error', () => Promise.reject(httpError(504, { message: 'upstream timeout' }))],
    ['a reply without a task id', () => Promise.resolve({ data: {} })],
    ['a blank task id', () => Promise.resolve({ data: { id: '  ' } })]
  ])('never submits twice after %s and says the video may be charged', async (_name, reply) => {
    postMock.mockImplementationOnce(reply)
    await expect(submit({})).rejects.toThrow('haryai.com')
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('shows a refusal as it is', async () => {
    const message = `${SEEDANCE} resolution must be one of 720p, 1080p`
    postMock.mockRejectedValueOnce(httpError(400, { error: { code: 'InvalidParameter', message } }))
    const error = await submit({ resolution: '480p' }).catch((err: Error) => err.message)
    expect(error).toContain(message)
    expect(error).not.toContain('haryai.com')
  })

  it('polls the saved task and returns its id for a later download', async () => {
    getMock.mockResolvedValueOnce({ data: { id: TASK_ID, status: 'queued' } })
    expect(await poll()).toMatchObject({ status: 'pending', resourceId: undefined })
    getMock.mockResolvedValueOnce({ data: { id: TASK_ID, status: 'running' } })
    expect(await poll()).toMatchObject({ status: 'in_progress', progress: 55 })
    getMock.mockResolvedValueOnce({
      data: {
        id: TASK_ID,
        status: 'succeeded',
        content: { video_url: 'https://api.haryai.com/v/clip.mp4' },
        usage: { completion_tokens: 108900, total_tokens: 108900 }
      }
    })
    expect(await poll()).toMatchObject({
      status: 'completed',
      downloadUrl: 'https://api.haryai.com/v/clip.mp4',
      resourceId: TASK_ID
    })
    getMock.mockResolvedValueOnce({
      data: { id: TASK_ID, status: 'failed', error: { code: 'x', message: 'refused' } }
    })
    expect(await poll()).toMatchObject({ status: 'failed', error: 'refused' })
    expect(getMock.mock.calls.map(([url]) => url)).toEqual(Array(4).fill(`${TASKS_URL}/${TASK_ID}`))
    expect(postMock).not.toHaveBeenCalled()
  })

  it('throws on a failed poll so the job service asks again', async () => {
    getMock.mockRejectedValueOnce(lostConnection)
    await expect(poll()).rejects.toThrow(TASK_ID)
  })

  it('turns resolution and ratio into what each image model takes', async () => {
    expect(resolveHaryAiPixelSize('1K', '1:1')).toBe('1024x1024')
    expect(resolveHaryAiPixelSize('1.5K', '16:9')).toBe('2048x1152')
    expect(resolveHaryAiPixelSize('4K', '16:9')).toBe('3840x2160')
    expect(resolveHaryAiPixelSize('4K', '21:9')).toBe('3840x1632')
    expect(resolveHaryAiPixelSize('1536x1024', '1:1')).toBe('1536x1024')
    expect(resolveHaryAiPixelSize(undefined, undefined)).toBeUndefined()

    postMock.mockResolvedValue({ data: { data: [{ url: 'https://cdn.example.com/1.png' }] } })
    const input = { prompt: 'a cat', resolution: '2K', aspectRatio: '1:1', quality: 'high', n: 2 }
    await haryAiAdapter.generateImage(provider(), SEEDREAM, input)
    await haryAiAdapter.generateImage(provider(), NANO_BANANA, input)
    await haryAiAdapter.generateImage(provider(), GPT_IMAGE, input)
    const prompt = 'a cat'
    expect(postMock.mock.calls.map(([path, body]) => [path, body])).toEqual([
      [
        '/images/generations',
        { model: SEEDREAM, prompt, size: '2048x2048', n: 2, response_format: 'url' }
      ],
      [
        '/images/generations',
        {
          model: NANO_BANANA,
          prompt,
          aspect_ratio: '1:1',
          image_size: '2K',
          response_format: 'url'
        }
      ],
      [
        '/images/generations',
        { model: GPT_IMAGE, prompt, size: '2048x2048', n: 2, quality: 'high' }
      ]
    ])
  })

  it('uploads reference images to /images/edits and accepts url, data URL and base64 results', async () => {
    postMock.mockResolvedValueOnce({
      data: { data: [{ url: PNG_DATA_URL }, { b64_json: 'iVBORw0KGgo=' }] }
    })
    const input = { prompt: 'red', inputReferences: [PNG_DATA_URL, PNG_DATA_URL] }
    const { images } = await haryAiAdapter.generateImage(provider(), GPT_IMAGE, input)
    expect(images).toEqual([PNG_DATA_URL, 'data:image/png;base64,iVBORw0KGgo='])
    postMock.mockResolvedValueOnce({ data: { data: [{ url: 'https://cdn.example.com/1.png' }] } })
    await haryAiAdapter.generateImage(provider(), SEEDREAM, input)

    const forms = postMock.mock.calls.map(([path, form]) => [path, [...(form as FormData).keys()]])
    expect(forms).toEqual([
      ['/images/edits', ['model', 'prompt', 'image[]', 'image[]']],
      ['/images/edits', ['model', 'prompt', 'response_format', 'image', 'image']]
    ])
  })

  it('downloads the video without the API key', async () => {
    getMock.mockResolvedValueOnce({ data: Readable.from(['clip']) })
    const file = join(mkdtempSync(join(tmpdir(), 'aae-haryai-')), 'clip.mp4')
    await modelProviderFacade.downloadVideoToFile(
      provider(),
      'https://api.haryai.com/v/clip.mp4',
      file
    )
    expect(readFileSync(file, 'utf8')).toBe('clip')
    expect(createMock.mock.calls.map(([config]) => config?.headers?.Authorization)).toEqual([
      undefined
    ])
  })
})
