import type { AssistantMessageEvent } from '@earendil-works/pi-ai'
import type { HarnessEventCore } from '@shared/ipc'
import { sanitizeToolCardText, stringifyToolCardArgs } from '@shared/piToolCard'

type Preview = Extract<HarnessEventCore, { type: 'tool_preview' }>
type ToolUpdate = Extract<
  AssistantMessageEvent,
  { type: 'toolcall_start' | 'toolcall_delta' | 'toolcall_end' }
>

const fileTools = new Set([
  'read',
  'write',
  'edit',
  'search',
  'read_file',
  'write_file',
  'edit_file',
  'str_replace_editor',
  'grep',
  'glob'
])
const pathKeys = ['path', 'file_path', 'filePath', 'relativePath', 'targetPath']
const searchKeys = ['query', 'pattern', 'q', 'filePattern', 'glob', 'pattern_file', ...pathKeys]
// 与渲染端 toolOutput.parseToolArgs 的上限保持一致。
const MAX_CARD_ARGS = 256_000

/** 只取一个简短的目标字段，不复制代码、替换文本或其他工具参数。 */
function targetArgs(name: string, raw: unknown, complete = true): string | undefined {
  if (!fileTools.has(name) || !raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const args = raw as Record<string, unknown>
  const keys = /^(search|grep|glob)$/.test(name) ? searchKeys : pathKeys
  for (const key of keys) {
    const value = args[key]
    if (typeof value !== 'string' || value.length > 2048 || !value.trim()) continue
    // SDK 的增量 JSON 包含还没闭合的末尾字符串，不能逐字显示路径或尚未脱敏的密钥片段。
    if (!complete && Object.keys(args).at(-1) === key) return
    if (/[\r\n]/.test(value)) return
    const text = sanitizeToolCardText(value).trim()
    const target =
      text.length <= 200
        ? text
        : pathKeys.includes(key)
          ? '…' + text.slice(-199)
          : text.slice(0, 199) + '…'
    return JSON.stringify({ [key]: target })
  }
  return undefined
}

/** 大文件仍保留目标名。仅缩小发送到工具卡的展示副本。 */
export function stringifyPiToolStartArgs(name: string, args: unknown): string | undefined {
  if (
    fileTools.has(name) &&
    args &&
    typeof args === 'object' &&
    Object.values(args).some((v) => typeof v === 'string' && v.length > MAX_CARD_ARGS)
  ) {
    return targetArgs(name, args)
  }
  const serialized = stringifyToolCardArgs(args)
  return serialized.length > MAX_CARD_ARGS ? targetArgs(name, args) : serialized
}

/** 每个主代理运行独立维护一条预览。并发输出只跟随最新的工具块。 */
export function createPiToolPreview(emit: (event: Preview) => void) {
  let index = -1
  let visible: Preview | undefined
  function hide(): void {
    if (visible) emit({ type: 'tool_preview', name: '' })
    visible = undefined
  }
  return {
    clear() {
      hide()
      index = -1
    },
    update(event: ToolUpdate) {
      if (event.contentIndex < index) return
      const end = event.type === 'toolcall_end'
      if (event.contentIndex === index && visible?.args && !end) return
      index = event.contentIndex
      const call = end ? event.toolCall : event.partial.content[index]
      if (call?.type !== 'toolCall' || !fileTools.has(call.name) || call.argumentsError) {
        hide()
        return
      }
      const complete =
        end ||
        (event.type === 'toolcall_delta' && /(?:^|[^\\])"\s*[,}]\s*$/.test(event.delta.slice(-32)))
      const args = targetArgs(call.name, call.arguments, complete)
      if (visible?.name === call.name && visible.args === args) return
      visible = { type: 'tool_preview', name: call.name, ...(args ? { args } : {}) }
      emit(visible)
    }
  }
}
