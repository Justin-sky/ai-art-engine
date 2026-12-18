import type { Api, Message, Model, SimpleStreamOptions, ToolCall } from '@earendil-works/pi-ai'

interface ChatToolCall {
  id?: string
  index?: number
  extra_content?: { google?: { thought_signature?: string } }
}

interface ChatMessage {
  role?: string
  tool_calls?: ChatToolCall[]
  reasoning_details?: unknown[]
}

// pi-ai 的 Chat Completions 适配器在两个方向上都只转换标准工具字段。
// 按工具步骤配对，避免不同步骤复用同一个 call ID 时串签名。
function restoreSignatures(payload: unknown, messages: Message[], model: Model<Api>): void {
  const outgoing = (payload as { messages?: ChatMessage[] })?.messages
  if (!Array.isArray(outgoing)) return

  const steps: ToolCall[][] = []
  let currentTurnStart = 0
  for (const msg of messages) {
    if (msg.role === 'user') currentTurnStart = steps.length
    // 与 pi-ai 的 transformMessages 保持一致，错误帧不参与回放，换模型后签名失效。
    if (msg.role !== 'assistant' || msg.stopReason === 'error' || msg.stopReason === 'aborted') {
      continue
    }
    const calls = msg.content?.filter((block) => block.type === 'toolCall')
    if (!calls?.length) continue
    const sameModel =
      msg.provider === model.provider && msg.api === model.api && msg.model === model.id
    steps.push(sameModel ? calls : [])
  }

  // 仅在当前轮缺失原签名时使用 Google 提供的历史迁移占位符，每步只需首个并行调用。
  // https://aistudio.google.com/docs/thought-signatures?generate-content=true#faqs
  const allowPlaceholder =
    /\bgemini\b/i.test(model.id) &&
    !/\bgemini-[12]\b/i.test(model.id) &&
    model.provider !== 'openrouter' &&
    !/\bopenrouter\.ai\b/i.test(model.baseUrl)
  let step = 0
  for (const msg of outgoing) {
    if (msg.role !== 'assistant' || !msg.tool_calls?.length) continue
    const calls = steps[step]
    const needsSignature =
      step >= currentTurnStart && allowPlaceholder && !msg.reasoning_details?.length
    step++
    msg.tool_calls.forEach((call, index) => {
      const extra = call.extra_content
      if (extra?.google?.thought_signature) return
      const original = calls?.[index]
      let signature = original && original.id === call.id ? original.thoughtSignature : undefined
      if (!signature && needsSignature && index === 0) {
        signature = 'skip_thought_signature_validator'
      }
      if (!signature) return
      call.extra_content = {
        ...extra,
        google: { ...extra?.google, thought_signature: signature }
      }
    })
  }
}

/** 只在单次响应内关联 SSE 分片，最终签名随 ToolCall 持久化，不使用全局缓存。 */
export function withGeminiToolSignatures(
  model: Model<Api>,
  messages: Message[],
  options: SimpleStreamOptions
): { options: SimpleStreamOptions; onToolCall?: (call: ToolCall) => void } {
  if (
    !/\bgemini\b/i.test(model.id) &&
    model.provider !== 'google' &&
    !/\bgenerativelanguage\.googleapis\.com\b/i.test(model.baseUrl)
  ) {
    return { options }
  }

  // 同一调用的 id 和签名可能分属不同分片，后续分片常只有 index。
  const pending = new Map<string | number, { signature?: string }>()
  return {
    options: {
      ...options,
      onProviderStreamEvent(data, target) {
        const chunk = data as { choices?: { delta?: ChatMessage }[] }
        const calls = chunk?.choices?.[0]?.delta?.tool_calls
        if (Array.isArray(calls)) {
          for (const call of calls) {
            const entry =
              (typeof call.index === 'number' && pending.get(call.index)) ||
              (call.id && pending.get(call.id)) ||
              {}
            if (typeof call.index === 'number') pending.set(call.index, entry)
            if (call.id) pending.set(call.id, entry)
            const signature = call.extra_content?.google?.thought_signature
            if (typeof signature === 'string' && signature) entry.signature = signature
          }
        }
        return options.onProviderStreamEvent?.(data, target)
      },
      onPayload(payload, target) {
        restoreSignatures(payload, messages, target)
        return options.onPayload?.(payload, target)
      }
    },
    onToolCall(call) {
      const signature = pending.get(call.id)?.signature
      if (signature) call.thoughtSignature ??= signature
    }
  }
}
