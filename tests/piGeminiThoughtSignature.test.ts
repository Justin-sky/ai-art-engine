import { Agent } from '@earendil-works/pi-agent-core'
import { normalizeContext, type Message } from '@earendil-works/pi-ai'
import { expect, it, vi } from 'vitest'
import { piMultiApiStreamFn, resolvePiModelFromProviders } from '../src/main/agent/piModelResolver'
import { estimatePiMessagesPayloadBytes } from '../src/main/agent/piSessionStore'
import { createProviderInstance } from '../src/shared/modelProvider'

function completionStream(...choices: object[]): Response {
  const events = choices.map((choice) => `data: ${JSON.stringify({ choices: [choice] })}\n\n`)
  return new Response(events.join('') + 'data: [DONE]\n\n', {
    headers: { 'Content-Type': 'text/event-stream' }
  })
}

it('Pi 经 Gemini OpenAI 兼容接口按调用回传签名，支持并行工具和延迟到达的签名', async () => {
  const provider = createProviderInstance('google', { apiKey: 'test-key' })
  const { model, apiKey } = resolvePiModelFromProviders([provider], {
    providerId: provider.id,
    modelId: 'models/gemini-3-flash-preview'
  })!
  const calls = ['app_status', 'project_list'].map((name, index) => ({
    index,
    id: `call_${index}`,
    type: 'function',
    function: { name, arguments: '{}' }
  }))
  const signature = 'CvcQAdHtim/pKv+c0A=='
  const extra = { google: { thought_signature: signature } }
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      completionStream(
        { delta: { tool_calls: calls } },
        { delta: { tool_calls: [{ index: 0, extra_content: extra }] }, finish_reason: 'tool_calls' }
      )
    )
    .mockResolvedValueOnce(completionStream({ delta: { content: 'OK' }, finish_reason: 'stop' }))
  const onProviderStreamEvent = vi.fn()
  const onPayload = vi.fn(async (body: unknown) => ({ ...(body as object), temperature: 0.1 }))
  const agent = new Agent({
    initialState: {
      model,
      tools: calls.map(({ index, function: { name } }) => ({
        name,
        label: name,
        description: name,
        parameters: { type: 'object', properties: {} },
        execute: async () => ({
          content: [{ type: 'text' as const, text: `result_${index}` }],
          details: {}
        })
      }))
    },
    getApiKey: () => apiKey,
    streamFn: (target, context, options) =>
      piMultiApiStreamFn(target, context, { ...options, fetch }),
    onProviderStreamEvent,
    onPayload
  })
  await agent.prompt('查询应用状态与工程列表')
  expect(agent.state.errorMessage).toBeUndefined()
  const first = agent.state.messages.find((m) => m.role === 'assistant')
  expect(first?.content[0]).toMatchObject({
    type: 'toolCall',
    name: 'app_status',
    thoughtSignature: signature
  })
  expect(first?.content[1]).not.toHaveProperty('thoughtSignature')
  expect(agent.state.messages.at(-1)).toMatchObject({ role: 'assistant', stopReason: 'stop' })
  expect(onProviderStreamEvent).toHaveBeenCalledTimes(3)
  expect(onPayload).toHaveBeenCalledTimes(2)
  const [url, init] = fetch.mock.calls[1]
  expect(String(url)).toBe(
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
  )
  const body = JSON.parse(String(init?.body))
  expect(body.temperature).toBe(0.1)
  expect(body.messages.slice(-3)).toMatchObject([
    { role: 'assistant', tool_calls: [{ id: 'call_0', extra_content: extra }, { id: 'call_1' }] },
    { role: 'tool', tool_call_id: 'call_0', content: 'result_0' },
    { role: 'tool', tool_call_id: 'call_1', content: 'result_1' }
  ])
  expect(body.messages.at(-3).tool_calls[1]).not.toHaveProperty('extra_content')
})

it('兼容网关会话按步骤回放重复 ID，只对当前轮缺失签名的首个调用做兼容处理', async () => {
  const provider = createProviderInstance('custom', {
    apiKey: 'test-key',
    baseUrl: 'https://gateway.example/v1'
  })
  const { model, apiKey } = resolvePiModelFromProviders([provider], {
    providerId: provider.id,
    modelId: 'google/gemini-3-flash-preview'
  })!
  const call = { id: 'call_0', type: 'function', function: { name: 'app_status', arguments: '{}' } }
  const signed = { ...call, extra_content: { google: { thought_signature: 'c2ln' } } }
  const user = { role: 'user', content: '检查状态', timestamp: 1 } as const
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      completionStream({ delta: { tool_calls: [signed] }, finish_reason: 'tool_calls' })
    )
  const stream = await piMultiApiStreamFn(model, normalizeContext({ messages: [user] }), {
    apiKey,
    fetch
  })
  const first = await stream.result()
  const block = first.content[0]
  if (block?.type !== 'toolCall') throw new Error(first.errorMessage ?? 'Expected app_status')
  expect(block.thoughtSignature).toBe('c2ln')
  const unsigned = { ...first, content: [{ ...block, thoughtSignature: undefined }] }
  expect(estimatePiMessagesPayloadBytes([first]).textBytes).toBe(
    estimatePiMessagesPayloadBytes([unsigned]).textBytes + 4
  )

  const history: Message[] = [
    user,
    unsigned,
    user,
    first,
    { ...first, stopReason: 'error' },
    { ...first, content: [{ ...block, thoughtSignature: 'bmV4dA==' }] },
    { ...first, provider: 'different-provider' },
    { ...first, model: 'gemini-3-pro-preview' },
    { ...unsigned, content: [...unsigned.content, { ...unsigned.content[0], id: 'call_1' }] }
  ]
  // 以 JSON 恢复的会话再次请求，和上一条流之间不共享签名缓存。
  const replay = async (target = model) => {
    fetch.mockResolvedValueOnce(
      completionStream({ delta: { content: 'OK' }, finish_reason: 'stop' })
    )
    const context = normalizeContext({ messages: JSON.parse(JSON.stringify(history)) })
    const result = await (await piMultiApiStreamFn(target, context, { apiKey, fetch })).result()
    expect(result.stopReason).toBe('stop')
    const body = JSON.parse(String(fetch.mock.lastCall?.[1]?.body))
    return body.messages
      .filter((m: { role: string }) => m.role === 'assistant')
      .flatMap((m: { tool_calls: (typeof signed)[] }) =>
        m.tool_calls.map((c) => c.extra_content?.google?.thought_signature)
      )
  }
  const placeholder = 'skip_thought_signature_validator'
  expect(await replay()).toEqual([
    undefined,
    'c2ln',
    'bmV4dA==',
    placeholder,
    placeholder,
    placeholder,
    undefined
  ])
  expect(await replay({ ...model, id: 'gpt-4o' })).toEqual(Array(7).fill(undefined))
  expect(await replay({ ...model, provider: 'openrouter' })).toEqual(Array(7).fill(undefined))
})
