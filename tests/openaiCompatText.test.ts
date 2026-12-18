import { describe, expect, it } from 'vitest'
import {
  buildOpenRouterTosFallbackModels,
  explainProviderTosDenial,
  extractChatCompletionText,
  parseOpenAiChatCompletionStream
} from '../src/main/services/modelProviders/openaiCompat'
import type { ModelProviderInstance } from '../src/shared/modelProvider'

describe('extractChatCompletionText', () => {
  it('reads plain string content', () => {
    expect(
      extractChatCompletionText({
        choices: [{ message: { content: '  hello  ' } }]
      })
    ).toBe('hello')
  })

  it('joins multipart content arrays', () => {
    expect(
      extractChatCompletionText({
        choices: [
          {
            message: {
              content: [
                { type: 'text', text: '{"name":' },
                { type: 'text', text: '"apply_bone_pose"}' }
              ]
            }
          }
        ]
      })
    ).toBe('{"name":"apply_bone_pose"}')
  })

  it('falls back to reasoning_content', () => {
    expect(
      extractChatCompletionText({
        choices: [{ message: { content: '', reasoning_content: 'only reasoning' } }]
      })
    ).toBe('only reasoning')
  })

  it('serializes tool_calls for downstream JSON parsers', () => {
    const text = extractChatCompletionText({
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              {
                function: {
                  name: 'apply_bone_pose',
                  arguments: '{"bones":{"Hips":{"x":0,"y":1,"z":0}}}'
                }
              }
            ]
          }
        }
      ]
    })
    expect(JSON.parse(text)).toEqual({
      name: 'apply_bone_pose',
      arguments: { bones: { Hips: { x: 0, y: 1, z: 0 } } }
    })
  })
})

describe('explainProviderTosDenial', () => {
  it('points OpenRouter users to privacy settings', () => {
    const msg = explainProviderTosDenial(
      'The request is prohibited due to a violation of provider Terms Of Service.',
      'https://openrouter.ai/api/v1'
    )
    expect(msg).toContain('openrouter.ai/settings/privacy')
    expect(msg).toContain('openai/*')
  })

  it('returns null for unrelated errors', () => {
    expect(
      explainProviderTosDenial('rate limit exceeded', 'https://openrouter.ai/api/v1')
    ).toBeNull()
  })

  it('builds non-OpenAI fallback models when OpenRouter rejects openai/* due to ToS / data policy', () => {
    const provider = {
      id: 'or-1',
      providerKind: 'openrouter',
      label: 'OpenRouter',
      apiKey: 'sk-or-test',
      baseUrl: 'https://openrouter.ai/api/v1',
      enabled: true,
      modalities: {
        text: {
          selectedModelIds: [
            'openai/gpt-4o',
            'openai/o3-mini',
            'deepseek/deepseek-v4',
            'google/gemini-2.5-flash'
          ],
          defaultModelId: 'openai/gpt-4o'
        }
      }
    } as unknown as ModelProviderInstance

    const fallbacks = buildOpenRouterTosFallbackModels(provider, 'openai/gpt-4o', true)
    expect(fallbacks.every((m) => !m.startsWith('openai/'))).toBe(true)
    expect(fallbacks[0]).toBe('deepseek/deepseek-v4')
    expect(fallbacks).toContain('google/gemini-2.5-flash')
  })
})

describe('parseOpenAiChatCompletionStream', () => {
  async function* chunks(parts: string[]) {
    for (const part of parts) yield part
  }

  it('decodes multi-byte UTF-8 characters spanning transport chunks', async () => {
    const bytes = Buffer.from(
      'data: {"choices":[{"delta":{"content":"中文😊"}}]}\r\n\r\ndata: [DONE]\n\n'
    )
    async function* byteChunks() {
      for (const byte of bytes) yield Buffer.from([byte])
    }
    const result = await parseOpenAiChatCompletionStream(byteChunks(), 'm')
    expect(result.text).toBe('中文😊')
  })

  it.each([
    'event: error\ndata: retry',
    'data: {"error":{"message":"private-data"}}',
    'data: {"choices":[{"finish_reason":"error"}]}',
    'data: {"choices":'
  ])('rejects an incomplete reply after an SSE error (%s)', async (event) => {
    const stream = chunks(['data: {"choices":[{"delta":{"content":"partial"}}]}\n\n', event])
    await expect(parseOpenAiChatCompletionStream(stream, 'm')).rejects.toMatchObject({
      code: 'provider.openai-compat.invalid-chat-stream'
    })
  })

  it('assembles SSE text, reasoning, finish reason and tool calls across chunk boundaries', async () => {
    const result = await parseOpenAiChatCompletionStream(
      chunks([
        'data: {"model":"demo","choices":[{"delta":{"content":"hel"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"lo","reasoning":"why"}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_a","function":{"name":"do_it","arguments":"{\\"x\\":"}}]},"finish_reason":"tool_calls"}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"1}"}}]}}]}\n\n',
        'data: [DONE]\n\n'
      ]),
      'fallback-model'
    )
    expect(result).toEqual({
      text: 'hello',
      model: 'demo',
      finishReason: 'tool_calls',
      toolCalls: [
        {
          id: 'call_a',
          type: 'function',
          function: { name: 'do_it', arguments: '{"x":1}' }
        }
      ]
    })
  })

  it('falls back to reasoning text when content is empty', async () => {
    const result = await parseOpenAiChatCompletionStream(
      chunks(['data: {"choices":[{"delta":{"reasoning_content":"thinking only"}}]}\n\n']),
      'm'
    )
    expect(result.text).toBe('thinking only')
  })
})
