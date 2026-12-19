import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelProviderInstance } from '../src/shared/modelProvider'
import { createEmptyModalityMap } from '../src/shared/modelProvider'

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

import { meshyAdapter } from '../src/main/services/modelProviders/meshy/adapter'

function provider(overrides?: Partial<ModelProviderInstance>): ModelProviderInstance {
  return {
    id: 'meshy-1',
    providerKind: 'meshy',
    label: 'Meshy',
    apiKey: 'mk-test',
    baseUrl: 'https://api.meshy.ai',
    enabled: true,
    modalities: createEmptyModalityMap(),
    ...overrides
  }
}

describe('meshyAdapter v2', () => {
  const model = 'meshy-3d-v2'
  const headers = { 'User-Agent': 'ai-art-engine' }
  const job = { jobId: 'm-1', pollingUrl: 'm-1' }

  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
  })

  it('checks authentication through the v2 tasks list', async () => {
    getMock.mockResolvedValueOnce({ data: { data: [], has_more: false } })
    await meshyAdapter.assertAuth(provider())
    expect(getMock).toHaveBeenCalledWith('/openapi/v2/tasks', {
      headers,
      params: { page_num: 1, page_size: 1 },
      timeout: 15_000
    })
  })

  it('omits rigging on text-to-3d even when deprecated rig flags are set', async () => {
    postMock.mockResolvedValueOnce({ data: { id: 'm-1' } })
    const result = await meshyAdapter.submitModel3d(provider(), model, {
      prompt: ' a chair ',
      name: 'local asset name',
      rig: true,
      rigType: 'humanoid',
      rigAnimation: 'walk'
    })
    const [endpoint, body, config] = postMock.mock.calls[0]!
    expect(endpoint).toBe('/openapi/v2/text-to-3d')
    expect(body).toEqual({ prompt: 'a chair', ai_model: 'latest', texture_model: 'meshy-7' })
    expect(config).toEqual({ headers })
    expect(body).not.toHaveProperty('rigging')
    expect(body).not.toHaveProperty('rig_type')
    expect(body).not.toHaveProperty('pose')
    expect(result).toEqual({ ...job, status: 'submitted', model })
  })

  it('omits rigging on image-to-3d', async () => {
    postMock.mockResolvedValueOnce({ data: { id: 'm-2' } })
    const result = await meshyAdapter.submitModel3d(provider(), model, {
      prompt: 'not an image-to-3d field',
      inputReferences: ['https://cdn.example/a.png'],
      rig: true,
      rigType: 'quadruped'
    })
    const [endpoint, body, config] = postMock.mock.calls[0]!
    expect(endpoint).toBe('/openapi/v2/image-to-3d')
    expect(body).toEqual({
      image_url: 'https://cdn.example/a.png',
      ai_model: 'latest',
      texture_model: 'meshy-7'
    })
    expect(config).toEqual({ headers })
    expect(body).not.toHaveProperty('rigging')
    expect(body).not.toHaveProperty('rig_type')
    expect(result).toEqual({ jobId: 'm-2', pollingUrl: 'm-2', status: 'submitted', model })
  })

  it('omits rigging on multi-image-to-3d', async () => {
    postMock.mockResolvedValueOnce({ data: { id: 'm-3' } })
    const result = await meshyAdapter.submitModel3d(provider(), model, {
      prompt: '',
      inputReferences: ['https://cdn.example/a.png', 'https://cdn.example/b.png'],
      rig: true
    })
    const [endpoint, body, config] = postMock.mock.calls[0]!
    expect(endpoint).toBe('/openapi/v2/multi-image-to-3d')
    expect(body).toEqual({
      image_urls: ['https://cdn.example/a.png', 'https://cdn.example/b.png'],
      ai_model: 'latest',
      texture_model: 'meshy-7'
    })
    expect(config).toEqual({ headers })
    expect(body).not.toHaveProperty('rigging')
    expect(result).toEqual({ jobId: 'm-3', pollingUrl: 'm-3', status: 'submitted', model })
  })

  it('rejects a submit response without a top-level id', async () => {
    postMock.mockResolvedValueOnce({ data: { result: { id: 'legacy-id' } } })
    await expect(
      meshyAdapter.submitModel3d(provider(), model, { prompt: 'a chair' })
    ).rejects.toMatchObject({ code: 'provider.meshy.submitFailed' })
  })

  it('reads the nested GLB from the unified endpoint even for an old polling token', async () => {
    getMock.mockResolvedValueOnce({
      data: {
        status: 'SUCCEEDED',
        output: { model_urls: { glb: ' https://cdn.example/model.glb ' } }
      }
    })
    const result = await meshyAdapter.pollModel3d(provider(), {
      ...job,
      pollingUrl: 'multi-image-to-3d::m-1'
    })
    expect(getMock).toHaveBeenCalledWith('/openapi/v2/tasks/m-1', { headers })
    expect(result).toEqual({
      status: 'completed',
      progress: 100,
      downloadUrl: 'https://cdn.example/model.glb'
    })
  })

  it('keeps a pending task pending when its output is null', async () => {
    getMock.mockResolvedValueOnce({ data: { status: 'PENDING', progress: 0, output: null } })
    await expect(meshyAdapter.pollModel3d(provider(), job)).resolves.toEqual({
      status: 'pending',
      progress: 0
    })
  })

  it('surfaces the v2 task error message', async () => {
    getMock.mockResolvedValueOnce({
      data: { status: 'FAILED', output: null, task_error: { message: 'task failed' } }
    })
    await expect(meshyAdapter.pollModel3d(provider(), job)).resolves.toEqual({
      status: 'failed',
      progress: 100,
      error: 'task failed'
    })
  })

  it.each(['CANCELED', 'cAnCeLeD', 'cancelled'])('treats %s as terminal', async (status) => {
    getMock.mockResolvedValueOnce({ data: { status, output: null, task_error: null } })
    await expect(meshyAdapter.pollModel3d(provider(), job)).resolves.toEqual({
      status: 'failed',
      progress: 100,
      error: expect.any(String)
    })
  })
})
