import { stripVTControlCharacters } from 'node:util'
import { defErr, formatBi } from '@shared/errors/appError'
import type { ShellTermination } from '@shared/ipc'
import { sanitizeToolCardText, sanitizeToolCardValue } from '@shared/piToolCard'
import { looksLikeDecodedBinaryMojibake } from './piPayloadGuard'
import { truncateShellOutput } from './piShellOutput'

const MAX_TOOL_OUTPUT_CHARS = 12_000
const bytesWritten = defErr(
  'pi.tool.bytesWritten',
  (count: number) => `已写入 ${count} 字节`,
  (count) => `Wrote ${count} ${count === 1 ? 'byte' : 'bytes'}`
)
const replacements = defErr(
  'pi.tool.replacements',
  (count: number) => `已替换 ${count} 处`,
  (count) => `Replaced ${count} ${count === 1 ? 'match' : 'matches'}`
)

function formatResultText(name: string, raw: string): string {
  const text = stripVTControlCharacters(raw)
  if (looksLikeDecodedBinaryMojibake(text)) return ''
  // 文件与命令的原始排版、行号和缩进对定位问题有意义。
  if (['read', 'search', 'bash'].includes(name) || !/^\s*(?:\[|\{)/.test(text)) {
    return sanitizeToolCardText(text)
  }
  try {
    const result = JSON.parse(text, sanitizeToolCardValue)
    if (!result || typeof result !== 'object') return ''
    if (name === 'goal_manage' && result.goal) {
      const summary = result.goal.summary || result.goal.objective
      if (typeof summary === 'string') return summary
    }
    if (name === 'write' && result.ok && typeof result.bytes === 'number') {
      return formatBi(bytesWritten, result.bytes)
    }
    if (name === 'edit' && result.ok && typeof result.replacements === 'number') {
      return formatBi(replacements, result.replacements)
    }
    for (const key of ['error', 'output', 'text', 'content', 'result', 'summary', 'message']) {
      if (typeof result[key] === 'string' && result[key].trim()) return result[key]
    }
    // 通用 MCP 结果按字段逐行显示，折叠预览的第一行就能看到实际数据。
    return Object.entries(result)
      .filter(([key, value]) => !(key === 'ok' && value === true))
      .map(([key, value]) => {
        const field = typeof value === 'string' ? value : JSON.stringify(value)
        return Array.isArray(result) ? field : `${key} = ${field}`
      })
      .join('\n')
  } catch {
    return sanitizeToolCardText(text)
  }
}

/** An ordinary process can also exit with code 124 or 130. Only trust the executor's flags. */
export function shellTermination(name: string, details: unknown): ShellTermination | undefined {
  if (name !== 'bash' || !details || typeof details !== 'object') return
  if ('timedOut' in details && details.timedOut === true) return 'timeout'
  if ('cancelled' in details && details.cancelled === true) return 'cancelled'
  return undefined
}

/** 只采集工具返回的可见文本块。details、图片和模型推理内容均不进入输出卡片。 */
export function formatPiToolOutput(
  name: string,
  result?: { content?: Array<{ type: string; text?: string }> }
): string | undefined {
  if (!Array.isArray(result?.content)) return undefined
  const output = result.content
    .map((block) =>
      block?.type === 'text' && typeof block.text === 'string'
        ? formatResultText(name, block.text)
        : ''
    )
    .filter((text) => text.trim())
    .join('\n')
    .trimEnd()
  return output ? truncateShellOutput(output, MAX_TOOL_OUTPUT_CHARS) : undefined
}
