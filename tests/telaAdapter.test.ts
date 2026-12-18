import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelProviderInstance } from '../src/shared/modelProvider'
import { createEmptyModalityMap } from '../src/shared/modelProvider'

const getMock = vi.fn()
const postMock = vi.fn()

vi.mock('axios', () => ({
  default: {
    create: () => ({
      get: getMock,
      post: postMock
    }),
    isAxiosError: (err: unknown) =>
      Boolean(err && typeof err === 'object' && (err as { isAxiosError?: boolean }).isAxiosError)
  }
}))

import { telaAdapter } from '../src/main/services/modelProviders/tela/adapter'

const PNG_DATA_URL = 'data:image/png;base64,aGVsbG8='
const IMAGE_CKPT = 'minimax-h3-image-int4.safetensors'
const VIDEO_CKPT = 'minimax_h3_fl2va_pruned_int8_convrot.safetensors'

function rpc(result: Record<string, unknown>) {
  return {
    data: {
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: JSON.stringify(result) }] }
    }
  }
}

function rpcError(message: string) {
  return { data: { jsonrpc: '2.0', id: 1, error: { code: -32000, message } } }
}

type ToolHandler =
  Record<string, unknown> | ((args: Record<string, unknown>) => Record<string, unknown>)

function toolRouter(handlers: Record<string, ToolHandler>) {
  postMock.mockImplementation(
    async (
      _url: string,
      body: { params: { name: string; arguments: Record<string, unknown> } }
    ) => {
      const { name, arguments: args } = body.params
      const handler = handlers[name]
      if (handler === undefined) throw new Error(`unexpected tool ${name}`)
      const result = typeof handler === 'function' ? handler(args) : handler
      return rpc(result)
    }
  )
}

function provider(overrides?: Partial<ModelProviderInstance>): ModelProviderInstance {
  return {
    id: 'tela-1',
    providerKind: 'tela',
    label: 'Tela',
    apiKey: 'test-token',
    baseUrl: 'http://127.0.0.1:17890',
    enabled: true,
    modalities: createEmptyModalityMap(),
    ...overrides
  }
}

function pngArtifact() {
  return { data: new Uint8Array([137, 80, 78, 71]) }
}

describe('telaAdapter', () => {
  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
  })

  it('assertAuth passes when get_capabilities responds', async () => {
    toolRouter({ get_capabilities: { ready_for_image: true } })
    await expect(telaAdapter.assertAuth(provider())).resolves.toBeUndefined()
  })

  it('assertAuth surfaces rpc errors', async () => {
    postMock.mockResolvedValueOnce(rpcError('bad token'))
    await expect(telaAdapter.assertAuth(provider())).rejects.toThrow(/bad token/)
  })

  it('fetchCatalog splits image and video checkpoints', async () => {
    toolRouter({
      get_capabilities: {
        has_h3_image_dit: true,
        ready_for_image: true,
        ready_for_video: true,
        checkpoints: [IMAGE_CKPT, VIDEO_CKPT]
      }
    })
    const images = await telaAdapter.fetchCatalog(provider(), 'image')
    expect(images.map((m) => m.id)).toEqual([IMAGE_CKPT])
    expect(images[0]!.modality).toBe('image')
    const videos = await telaAdapter.fetchCatalog(provider(), 'video')
    expect(videos.map((m) => m.id)).toEqual([VIDEO_CKPT])
    expect(videos[0]!.modality).toBe('video')
    expect(await telaAdapter.fetchCatalog(provider(), 'text')).toEqual([])
  })

  it('fetchCatalog returns empty when node cannot serve the modality', async () => {
    toolRouter({
      get_capabilities: {
        has_h3_image_dit: false,
        ready_for_image: true,
        ready_for_video: false,
        checkpoints: [IMAGE_CKPT]
      }
    })
    expect(await telaAdapter.fetchCatalog(provider(), 'image')).toEqual([])
    expect(await telaAdapter.fetchCatalog(provider(), 'video')).toEqual([])
  })

  it('generateImage uploads refs, submits geometry, polls and downloads artifacts', async () => {
    const submitted: Array<Record<string, unknown>> = []
    toolRouter({
      upload_media: { media_id: 'upload:abc.png' },
      submit_image: (args) => {
        submitted.push(args)
        return { ok: true, queued: true, task_ids: ['t-1', 't-2'] }
      },
      get_task_status: { status: 'done', artifact_path: '/artifacts/image/t-1.png' }
    })
    getMock.mockResolvedValue(pngArtifact())
    const result = await telaAdapter.generateImage(provider(), IMAGE_CKPT, {
      prompt: 'a cat',
      aspectRatio: '9:16',
      resolution: '1080p',
      n: 2,
      seed: 42,
      inputReferences: [PNG_DATA_URL]
    })
    expect(submitted[0]).toMatchObject({
      prompt: 'a cat',
      aspect: '9:16',
      megapixels: '8mp',
      ref_media_ids: ['upload:abc.png'],
      count: 2,
      seed: 42,
      seed_mode: 'same',
      checkpoint: IMAGE_CKPT
    })
    expect(result.images).toHaveLength(2)
    expect(result.images[0]).toMatch(/^data:image\/png;base64,/)
    expect(result.model).toBe(IMAGE_CKPT)
    expect(getMock).toHaveBeenCalledWith('http://127.0.0.1:17890/artifacts/image/t-1.png', {
      responseType: 'arraybuffer',
      maxRedirects: 0
    })
  })

  it.each([
    '//cdn.example/a.png',
    '@cdn.example/a.png',
    'https://cdn.example/a.png',
    '/artifacts/%2e%2e/private'
  ])('rejects unsafe image and video artifact paths: %s', async (artifact) => {
    toolRouter({
      submit_image: { task_ids: ['t-1'] },
      get_task_status: { status: 'done', artifact_path: artifact }
    })
    await expect(
      telaAdapter.generateImage(provider(), IMAGE_CKPT, { prompt: 'x' })
    ).rejects.toThrow()
    await expect(
      telaAdapter.pollVideo(provider(), { jobId: 'v-1', pollingUrl: 'v-1' })
    ).rejects.toThrow()
    expect(getMock).not.toHaveBeenCalled()
  })

  it('preserves the proxy prefix and artifact query exactly once', async () => {
    const node = provider({ baseUrl: 'https://node.example/proxy/' })
    toolRouter({
      submit_image: { task_ids: ['t-1'] },
      get_task_status: { status: 'done', artifact_path: '/artifacts/image/a.png?sig=test' }
    })
    getMock.mockResolvedValue(pngArtifact())
    await telaAdapter.generateImage(node, IMAGE_CKPT, { prompt: 'x' })
    expect(getMock).toHaveBeenCalledWith(
      'https://node.example/proxy/artifacts/image/a.png?sig=test',
      expect.objectContaining({ maxRedirects: 0 })
    )
  })

  it('generateImage maps non-standard aspect to 32-aligned custom size', async () => {
    const submitted: Array<Record<string, unknown>> = []
    toolRouter({
      submit_image: (args) => {
        submitted.push(args)
        return { task_ids: ['t-1'] }
      },
      get_task_status: { status: 'done', artifact_path: '/artifacts/image/t-1.png' }
    })
    getMock.mockResolvedValue(pngArtifact())
    await telaAdapter.generateImage(provider(), IMAGE_CKPT, {
      prompt: 'x',
      aspectRatio: '2:3'
    })
    const args = submitted[0]!
    expect(args.aspect).toBe('custom')
    expect(args.megapixels).toBeUndefined()
    const [w, h] = String(args.size).split('x').map(Number)
    expect(w! % 32).toBe(0)
    expect(h! % 32).toBe(0)
  })

  it('generateImage uses inpaint submode with canvas and mask', async () => {
    const submitted: Array<Record<string, unknown>> = []
    toolRouter({
      upload_media: { media_id: 'upload:m.png' },
      submit_image: (args) => {
        submitted.push(args)
        return { task_ids: ['t-1'] }
      },
      get_task_status: { status: 'done', artifact_path: '/artifacts/image/t-1.png' }
    })
    getMock.mockResolvedValue(pngArtifact())
    await telaAdapter.generateImage(provider(), IMAGE_CKPT, {
      prompt: 'fix',
      mask: PNG_DATA_URL,
      inputReferences: [PNG_DATA_URL, PNG_DATA_URL]
    })
    expect(submitted[0]).toMatchObject({
      submode: 'inpaint',
      canvas_media_id: 'upload:m.png',
      mask_media_id: 'upload:m.png',
      ref_media_ids: ['upload:m.png']
    })
  })

  it('generateImage returns partial successes when some tasks fail', async () => {
    toolRouter({
      submit_image: { task_ids: ['t-1', 't-2'] },
      get_task_status: (args) =>
        args.task_id === 't-2'
          ? { status: 'failed', error: 'nsfw' }
          : { status: 'done', artifact_path: '/artifacts/image/t-1.png' }
    })
    getMock.mockResolvedValue(pngArtifact())
    const result = await telaAdapter.generateImage(provider(), IMAGE_CKPT, { prompt: 'x' })
    expect(result.images).toHaveLength(1)
  })

  it('generateImage throws aggregated error when all tasks fail', async () => {
    toolRouter({
      submit_image: { task_ids: ['t-1'] },
      get_task_status: { status: 'failed', error: 'oom' }
    })
    await expect(
      telaAdapter.generateImage(provider(), IMAGE_CKPT, { prompt: 'x' })
    ).rejects.toThrow(/oom/)
  })

  it('submitVideo maps first/last frames to fl2va', async () => {
    const submitted: Array<Record<string, unknown>> = []
    toolRouter({
      upload_media: { media_id: 'upload:f.png' },
      submit_video: (args) => {
        submitted.push(args)
        return { task_ids: ['v-1'] }
      }
    })
    const job = await telaAdapter.submitVideo(provider(), VIDEO_CKPT, {
      prompt: 'move',
      duration: 5,
      aspectRatio: '16:9',
      resolution: '1080p',
      firstFrameImageUrl: PNG_DATA_URL,
      lastFrameImageUrl: PNG_DATA_URL
    })
    expect(job).toMatchObject({ jobId: 'v-1', pollingUrl: 'v-1', status: 'queued' })
    expect(submitted[0]).toMatchObject({
      submode: 'fl2va',
      first_media_id: 'upload:f.png',
      last_media_id: 'upload:f.png',
      seconds: 5,
      aspect: '16:9',
      megapixels: '1.5',
      checkpoint: VIDEO_CKPT
    })
  })

  it('submitVideo maps plain references to multiref', async () => {
    const submitted: Array<Record<string, unknown>> = []
    toolRouter({
      upload_media: { media_id: 'upload:r.png' },
      submit_video: (args) => {
        submitted.push(args)
        return { task_ids: ['v-2'] }
      }
    })
    await telaAdapter.submitVideo(provider(), VIDEO_CKPT, {
      prompt: 'ref',
      inputReferences: [{ kind: 'image_url', url: PNG_DATA_URL }]
    })
    expect(submitted[0]).toMatchObject({ submode: 'multiref', ref_media_ids: ['upload:r.png'] })
  })

  it('pollVideo completed returns absolute artifact url', async () => {
    toolRouter({
      get_task_status: { status: 'done', artifact_path: '/artifacts/video/v-1.mp4' }
    })
    const res = await telaAdapter.pollVideo(provider(), { jobId: 'v-1', pollingUrl: 'v-1' })
    expect(res).toMatchObject({
      status: 'completed',
      downloadUrl: 'http://127.0.0.1:17890/artifacts/video/v-1.mp4'
    })
  })

  it('pollVideo failed surfaces upstream error', async () => {
    toolRouter({ get_task_status: { status: 'failed', error: 'oom' } })
    const res = await telaAdapter.pollVideo(provider(), { jobId: 'v-1', pollingUrl: 'v-1' })
    expect(res.status).toBe('failed')
    expect(res.error).toContain('oom')
  })

  it('pollVideo canceled maps to failed', async () => {
    toolRouter({ get_task_status: { status: 'canceled' } })
    const res = await telaAdapter.pollVideo(provider(), { jobId: 'v-1', pollingUrl: 'v-1' })
    expect(res.status).toBe('failed')
    expect(res.error).toMatch(/取消|canceled/i)
  })

  it('pollVideo running maps to in_progress', async () => {
    toolRouter({ get_task_status: { status: 'running' } })
    const res = await telaAdapter.pollVideo(provider(), { jobId: 'v-1', pollingUrl: 'v-1' })
    expect(res).toMatchObject({ status: 'in_progress', progress: 50 })
  })

  it('text and speech modalities are rejected', async () => {
    await expect(telaAdapter.generateText(provider(), 'x', { prompt: 'hi' })).rejects.toThrow(
      /不支持|unsupport/i
    )
    await expect(
      telaAdapter.generateSpeech(provider(), 'x', { prompt: 'hi', voice: 'v' })
    ).rejects.toThrow(/不支持|unsupport/i)
  })
})
