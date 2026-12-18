/** 只读取模型上下文或输入上限。输出上限、单次 max_tokens 和用量都不是窗口大小。 */
const windowFields = [
  'context_length',
  'contextLength',
  'context_window',
  'contextWindow',
  'context_size',
  'contextSize',
  'max_context_length',
  'maxContextLength',
  'max_context_tokens',
  'maxContextTokens',
  'max_model_len',
  'maxModelLen',
  'max_position_embeddings'
]
const inputFields = [
  'inputTokenLimit',
  'input_token_limit',
  'max_input_tokens',
  'maxInputTokens',
  'max_input_length',
  'maxInputLength'
]

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function readContextWindow(value: unknown): number | undefined {
  if (!record(value)) return
  const rows = [value, value.capabilities, value.top_provider, value.topProvider, value.limits]
  if (record(value.capabilities)) {
    rows.push(
      value.capabilities.top_provider,
      value.capabilities.topProvider,
      value.capabilities.limits
    )
  }
  for (const fields of [windowFields, inputFields]) {
    for (const row of rows) {
      if (!record(row)) continue
      for (const field of fields) {
        const raw = row[field]
        const n = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw) : raw
        if (typeof n === 'number' && Number.isSafeInteger(n) && n > 0) return n
      }
    }
  }
  return undefined
}
