// 仅适用于展示副本。工具执行、审批与上下文回放仍使用原始参数和结果。
const privateField =
  /(?:(?:api|access|private|secret)[_-]?key|token|password|passwd|secret|authorization|cookie|credentials|base64|b64_json|(?:thought|thinking)[_-]?signature|reasoning(?:[_-]?(?:content|details))?|thinking)/i
const hiddenKey = new RegExp(privateField.source + '$', 'i')
const assignedSecret = new RegExp(
  String.raw`(\b[\w-]{0,80}${privateField.source}["']?[ \t]*[:=][ \t]*|--[\w-]{0,80}${privateField.source}[ \t]+)(?:"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*'|[^\s,;&"']+)`,
  'gi'
)

/** 清理命令、文件片段和日志中的凭据与媒体数据，保留代码缩进及换行。 */
export function sanitizeToolCardText(text: string): string {
  return text
    .replace(/data:[^\s,]*;base64,[a-z0-9+/_=-]*/gi, '[…]')
    .replace(/[A-Za-z0-9+/]{512,}={0,2}/g, '[…]')
    .replace(/\b(?:bearer[ \t]+[\w.+/=-]+|basic[ \t]+[a-z0-9+/]{8,}={0,2})/gi, '***')
    .replace(/\b(?:sk-[\w-]{16,}|gh[pousr]_[\w]{20,}|AIza[\w-]{35})\b/g, '***')
    .replace(assignedSecret, '$1***')
}

/** 供 JSON.parse / stringify 使用，不将结构化密钥和思考块传给展示层。 */
export function sanitizeToolCardValue(key: string, value: unknown): unknown {
  if (hiddenKey.test(key)) return undefined
  if (typeof value === 'string') return sanitizeToolCardText(value)
  if (value && typeof value === 'object' && 'type' in value) {
    if (value.type === 'thinking' || value.type === 'reasoning') return undefined
    if (value.type === 'image' && 'data' in value) return undefined
  }
  return value
}

// Hide multiline scripts, URL credentials and query strings in both the label and tooltip.
export function sanitizeToolLabelLine(raw: string): string {
  const line = raw.trim().split(/[\r\n\u2028\u2029]/, 1)[0]
  return sanitizeToolCardText(line)
    .replace(/(https?:\/\/)(?:[^/\s@]+@)?([^?#\s"'<>]+)(?:[?#][^\s"'<>]*)?/gi, '$1$2')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function stringifyToolCardArgs(args: unknown): string {
  return JSON.stringify(args ?? {}, sanitizeToolCardValue) ?? '{}'
}
