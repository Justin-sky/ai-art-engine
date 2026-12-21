import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  resolveChatModelMaxTokens,
  resolvePiModelFromProviders
} from '../src/main/agent/piModelResolver'
import { rsiInference } from '../src/main/agent/rsiModel'
import { createProviderInstance, type ModelProviderKind } from '../src/shared/modelProvider'

afterEach(() => vi.unstubAllGlobals())

it('never raises a smaller advertised output limit to the default for large models', () => {
  expect(resolveChatModelMaxTokens('local', 32768, { max_output_tokens: 2048 })).toBe(2048)
  expect(
    resolveChatModelMaxTokens('local', 32768, { top_provider: { max_completion_tokens: 4096 } })
  ).toBe(4096)
})

// Exercise the real provider adapters and SDK serialization. Only the HTTP transport is fake.
async function evaluate(
  kind: ModelProviderKind,
  modelId: string,
  events: object[],
  contextWindow?: number
) {
  const sse = events.map((event) => {
    const name = 'type' in event ? 'event: ' + event.type + '\n' : ''
    return name + 'data: ' + JSON.stringify(event) + '\n\n'
  })
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      new Response(sse.join(''), { headers: { 'Content-Type': 'text/event-stream' } })
    )
  vi.stubGlobal('fetch', fetch)
  const provider = createProviderInstance(kind, { apiKey: 'test-key' })
  const resolved = resolvePiModelFromProviders([provider], {
    providerId: provider.id,
    modelId,
    hasTools: false,
    thinkingLevel: 'high'
  })!
  resolved.model.baseUrl = 'https://offline.invalid/v1'
  if (contextWindow) resolved.model.contextWindow = contextWindow
  const originalLimit = resolved.model.maxTokens
  const onOutput = vi.fn<(chars: number) => void>()
  const infer = rsiInference(resolved, onOutput)
  const system = 'Return JSON.'
  const prompt = 'Evaluate the proposed answer.'
  const limit = infer.outputLimit?.(system, prompt)
  const result = await infer({
    role: 'evaluate',
    system,
    prompt,
    maxTokens: 4096,
    signal: new AbortController().signal
  })
  expect(fetch, result.error).toHaveBeenCalledOnce()
  const [url, init] = fetch.mock.calls[0]
  const body = JSON.parse(String(init?.body))
  expect(body).not.toHaveProperty('tools')
  expect(resolved.model.maxTokens).toBe(originalLimit)
  return { url: String(url), body, result, limit, onOutput }
}

describe('RSI provider output limits', () => {
  it.each([
    ['openai', 'gpt-5.4'],
    ['google', 'gemini-2.5-pro']
  ] as const)(
    'keeps high reasoning and reports truncation from %s Chat Completions',
    async (kind, id) => {
      const { url, body, result, onOutput } = await evaluate(kind, id, [
        { choices: [{ delta: { reasoning_content: 'internal' }, finish_reason: null }] },
        { choices: [{ delta: { content: '{"score":' }, finish_reason: 'length' }] },
        {
          choices: [],
          usage: {
            prompt_tokens: 40,
            completion_tokens: 4096,
            completion_tokens_details: { reasoning_tokens: 4093 }
          }
        }
      ])
      expect(url).toMatch(/\/chat\/completions$/)
      expect(body).toMatchObject({
        model: id,
        max_completion_tokens: 4096,
        reasoning_effort: 'high'
      })
      expect(result).toMatchObject({ error: 'length', input: 40, output: 4096 })
      expect(result.text).not.toContain('internal')
      expect(onOutput.mock.calls).toEqual([['{"score":'.length]])
    }
  )

  it('reserves only the space the SDK can actually send in a small context window', async () => {
    const { body, result, limit } = await evaluate(
      'openai',
      'gpt-5.4',
      [{ choices: [{ delta: { content: '{}' }, finish_reason: 'stop' }] }],
      6000
    )
    expect(limit).toBeGreaterThan(128)
    expect(limit).toBeLessThan(4096)
    expect(body.max_completion_tokens).toBe(limit)
    expect(result.error).toBeUndefined()
    expect(result.text).toBe('{}')
  })

  it('propagates the same ceiling and incomplete response from GPT Responses', async () => {
    const { url, body, result } = await evaluate('openai', 'gpt-5.4-pro', [
      {
        type: 'response.incomplete',
        response: {
          status: 'incomplete',
          incomplete_details: { reason: 'max_output_tokens' },
          output: []
        }
      }
    ])
    expect(url).toMatch(/\/responses$/)
    expect(body).toMatchObject({ max_output_tokens: 4096, reasoning: { effort: 'high' } })
    expect(result.error).toBe('length')
  })

  it('keeps non-adaptive Anthropic thinking within the reserved total and leaves room for text', async () => {
    const { body, result } = await evaluate('anthropic', 'claude-sonnet-4-5', [
      {
        type: 'message_start',
        message: {
          id: 'test',
          model: 'claude-sonnet-4-5',
          usage: { input_tokens: 40, output_tokens: 0 }
        }
      },
      {
        type: 'message_delta',
        delta: { stop_reason: 'max_tokens' },
        usage: { output_tokens: 4096 }
      },
      { type: 'message_stop' }
    ])
    expect(body.max_tokens).toBeLessThanOrEqual(4096)
    expect(body.thinking.type).toBe('enabled')
    expect(body.thinking.budget_tokens).toBeGreaterThanOrEqual(1024)
    expect(body.thinking.budget_tokens).toBeLessThan(body.max_tokens)
    expect(result).toMatchObject({ error: 'length', output: 4096 })
  })
})
