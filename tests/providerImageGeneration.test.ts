import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateOpenAiCompatibleImage } from '../src/main/services/modelProviders/openaiCompat'
import { openRouterAdapter } from '../src/main/services/modelProviders/openrouter/adapter'
import { volcengineArkAdapter } from '../src/main/services/modelProviders/volcengineArk/adapter'
import { createEmptyModalityMap, type ModelProviderInstance } from '../src/shared/modelProvider'

const post = vi.fn()
vi.mock('../src/main/services/modelProviders/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/main/services/modelProviders/http')>()),
  createProviderHttpClient: () => ({ post })
}))

function provider(providerKind: ModelProviderInstance['providerKind']): ModelProviderInstance {
  return {
    id: providerKind,
    providerKind,
    label: providerKind,
    apiKey: 'test-key',
    baseUrl: 'https://example.com/v1',
    enabled: true,
    modalities: createEmptyModalityMap()
  }
}

const ref = 'https://example.com/ref.png'
const url = 'https://example.com/boat.png'
const png = 'iVBORw0KGgo='

describe('image generation requests and responses', () => {
  beforeEach(() => {
    post.mockReset()
  })

  it.each(['data', 'images'])(
    'reads OpenRouter %s in order and keeps reference settings',
    async (key) => {
      const model = 'bytedance-seed/seedream-5-5'
      post.mockResolvedValue({
        data: { [key]: [{ image_url: { url } }, {}, { url: ref }, { b64_json: png }] }
      })
      const result = await openRouterAdapter.generateImage(provider('openrouter'), model, {
        prompt: 'paint @1',
        inputReferences: [ref],
        resolution: '2K',
        aspectRatio: '16:9',
        n: 3,
        seed: 0
      })
      expect(post).toHaveBeenCalledWith('/images', {
        model,
        prompt: 'paint 图1',
        input_references: [{ type: 'image_url', image_url: { url: ref } }],
        resolution: '2K',
        aspect_ratio: '16:9',
        n: 3,
        seed: 0
      })
      expect(result).toEqual({ model, images: [url, ref, `data:image/png;base64,${png}`] })
    }
  )

  it('keeps Ark sizing, reference order, URL and Base64 format detection', async () => {
    const model = 'doubao-seedream-5-0-pro'
    post.mockResolvedValue({
      data: {
        model: 'resolved-model',
        data: [
          { url: ` ${url} ` },
          { url: ' ' },
          { b64_json: '/9j/4AAQ', output_format: 'png' },
          { b64_json: 'YWJj', media_type: 'image/webp' }
        ]
      }
    })
    const result = await volcengineArkAdapter.generateImage(provider('volcengine-ark'), model, {
      prompt: 'combine @1 and @2',
      inputReferences: [ref, url],
      resolution: '2K',
      aspectRatio: '16:9',
      n: 3,
      seed: 0
    })
    expect(post).toHaveBeenCalledWith('/images/generations', {
      model,
      prompt: 'combine 图1 and 图2',
      image: [ref, url],
      response_format: 'url',
      watermark: false,
      size: '2560x1440',
      n: 3,
      seed: 0
    })
    expect(result).toEqual({
      model: 'resolved-model',
      images: [url, 'data:image/jpeg;base64,/9j/4AAQ', 'data:image/webp;base64,YWJj']
    })
  })

  it('uses OpenAI generations for text and preserves transparent output', async () => {
    post.mockResolvedValue({ data: { data: [{ url }] } })
    const result = await generateOpenAiCompatibleImage(provider('openai'), 'gpt-image-1', {
      prompt: 'a paper boat',
      transparentBackground: true,
      outputFormat: 'png'
    })
    expect(post).toHaveBeenCalledWith(
      '/images/generations',
      expect.objectContaining({
        model: 'gpt-image-1',
        prompt: 'a paper boat',
        background: 'transparent',
        output_format: 'png'
      })
    )
    expect(result.images).toEqual([url])
  })

  it('sends the reference and mask as multipart OpenAI edits', async () => {
    const image = `data:image/png;base64,${png}`
    post.mockResolvedValue({ data: { data: [{ b64_json: png }] } })
    const result = await generateOpenAiCompatibleImage(provider('openai'), 'gpt-image-1', {
      prompt: 'repaint @1',
      inputReferences: [image],
      mask: image
    })
    const [path, form] = post.mock.calls[0]!
    expect(path).toBe('/images/edits')
    expect(form.get('prompt')).toBe('repaint 图1')
    expect(form.get('image').type).toBe('image/png')
    expect(form.get('mask').type).toBe('image/png')
    expect(result.images).toEqual([image])
  })
})
