import { stripMcpToolPrefix } from '@shared/mcpToolOperationSummary'
import { sanitizeToolCardText } from '@shared/piToolCard'

interface ToolDescription {
  target: string
  preview: string
  output: string
  diff?: { removed: string; added: string; additions: number; deletions: number }
}

const SEARCH_TOOL = /^(search|grep|glob)$/
const SHELL_TOOL = /^(bash|pwsh|shell)$/

export function parseToolArgs(raw?: string): Record<string, unknown> {
  // 旧会话可能包含未限长的内联媒体，避免在渲染时反复解析。
  if (!raw || raw.length > 256_000) return {}
  try {
    const value = JSON.parse(raw)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

function clip(text: string, limit: number): string {
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text
}

function visibleText(text?: string): string {
  if (typeof text !== 'string') return ''
  return clip(sanitizeToolCardText(clip(text, 24_000)), 12_000)
}

/** 精确替换时通常会带上前后几行代码用于定位。只突出实际替换的片段。 */
function changedBlock(before: string, after: string): NonNullable<ToolDescription['diff']> {
  const rows = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const oldRows = rows(before)
  const newRows = rows(after)
  let first = 0
  let oldEnd = oldRows.length
  let newEnd = newRows.length
  const same = (a: string, b: string) => a.replace(/\r\n$/, '\n') === b.replace(/\r\n$/, '\n')
  while (first < oldEnd && first < newEnd && same(oldRows[first], newRows[first])) first++
  while (oldEnd > first && newEnd > first && same(oldRows[oldEnd - 1], newRows[newEnd - 1])) {
    oldEnd--
    newEnd--
  }
  return {
    removed: visibleText(oldRows.slice(first, oldEnd).join('')),
    added: visibleText(newRows.slice(first, newEnd).join('')),
    additions: newEnd - first,
    deletions: oldEnd - first
  }
}

function previewLine(text: string, tool: string, target: string): string {
  const lines = text.trim().split(/\r?\n/)
  const read = /^(read|read_file)$/.test(tool)
  const shell = SHELL_TOOL.test(tool)
  // piWorkspaceTools 在首行附加了文件的行数范围、搜索命中数或进程退出码。
  if (read && /^\p{L}+\s.+[（(][^（）()\d]*\d[^（）()]*[）)][:：]?$/u.test(lines[0])) lines.shift()
  if (SEARCH_TOOL.test(tool) && /^.+\s\d+\s[^:：]+[:：]$/.test(lines[0])) lines.shift()
  if (shell && /^\[[^\]]+[:：]\s*-?\d+\]$/.test(lines[0]) && lines.length > 1) lines.shift()
  for (const row of lines) {
    const line = (read ? row.replace(/^\s*\d+:\s*/, '') : row).trim()
    if (!line || line === target || (shell && line === '$ ' + target)) continue
    if (shell && /^\((?:无输出|no output)\)$/i.test(line)) continue // cjk-ok: piWorkspaceTools 的空输出标记
    if (lines.length > 1 && /^[{}[\],]+$/.test(line)) continue
    return clip(line, 140)
  }
  return ''
}

/** 只根据实际工具参数和结果生成展示副本，旧记录缺少结果时不把参数当作执行结果。 */
export function describeToolCall(msg: {
  name: string
  args?: string
  output?: string
  detail?: string
}): ToolDescription {
  const tool = stripMcpToolPrefix(msg.name).toLowerCase()
  const args = parseToolArgs(msg.args)
  const field = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = args[key]
      if (typeof value === 'string') return value
    }
    return undefined
  }
  const path = field('path', 'filePath', 'file_path', 'relativePath', 'targetPath')
  const query = field('query', 'pattern', 'q') || field('filePattern', 'glob', 'pattern_file')
  const command = field('command', 'cmd')
  const subject =
    (SEARCH_TOOL.test(tool) && query) ||
    (SHELL_TOOL.test(tool) && command) ||
    path ||
    query ||
    command ||
    field('name', 'title', 'url', 'assetId', 'nodeId', 'taskId', 'projectId', 'id')
  const target = clip(visibleText(subject).trim().replace(/\s+/g, ' '), 200)
  let output = visibleText(msg.output)
  const write = /^(write|write_file)$/.test(tool)
  if (write || /^(edit|edit_file|str_replace_editor)$/.test(tool)) {
    const oldText = write ? '' : field('oldText', 'old_string', 'old_str', 'oldString', 'old_text')
    const newText = write
      ? field('content', 'text', 'file_text')
      : field('newText', 'new_string', 'new_str', 'newString', 'new_text')
    if (oldText !== undefined && newText !== undefined && (oldText || newText)) {
      const diff = changedBlock(oldText, newText)
      if (diff.additions || diff.deletions) {
        if (output.trim() === diff.removed.trim() || output.trim() === diff.added.trim())
          output = ''
        return {
          target,
          preview: previewLine(diff.added || diff.removed, tool, target),
          output,
          diff
        }
      }
    }
  }
  const preview = previewLine(output.trim() || visibleText(msg.detail), tool, target)
  return { target, preview, output }
}
