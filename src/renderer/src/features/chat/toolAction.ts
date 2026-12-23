import { formatMcpToolDisplayName, stripMcpToolPrefix } from '@shared/mcpToolOperationSummary'
import { sanitizeToolCardText } from '@shared/piToolCard'
import enUS from '../../i18n/locales/en-US'
import zhCN from '../../i18n/locales/zh-CN'
import { parseToolArgs } from './toolOutput'

type Tool = {
  name: string
  args?: string
  detail?: string
  steps?: string[]
  state?: 'start' | 'done' | 'error'
  id?: string
}
type FileAction = 'read' | 'edit' | 'write' | 'search'

function fileAction(name: string, command: unknown): FileAction | undefined {
  if (name === 'str_replace_editor') {
    if (command === 'view') return 'read'
    if (command === 'create') return 'write'
    return 'edit'
  }
  if (/^(read|read_file|read_text_file|file_read|asset_read_file|view_file|view|cat)$/.test(name))
    return 'read'
  if (/^(write|write_file|write_text_file|file_write|asset_write_text|create_file)$/.test(name))
    return 'write'
  if (
    /^(edit|edit_file|file_edit|multi_edit|multiedit|str_replace|apply_patch|replace_in_file)$/.test(
      name
    )
  )
    return 'edit'
  if (/^(search|grep|glob|find|search_files|file_search|grep_search|list_directory|ls)$/.test(name))
    return 'search'
  return undefined
}

// Hide multiline scripts, URL credentials and query strings in both the label and tooltip.
function singleLine(raw: string): string {
  const line = raw.trim().split(/[\r\n\u2028\u2029]/, 1)[0]
  return sanitizeToolCardText(line)
    .replace(/(https?:\/\/)(?:[^/\s@]+@)?([^?#\s"'<>]+)(?:[?#][^\s"'<>]*)?/gi, '$1$2')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Use only input targets. The detail and steps may already contain results or errors.
export function describeToolAction(
  tool: Tool,
  en: boolean,
  preparing = false
): { label: string; title: string } {
  const { label, title } = describeStageAction(tool, en, preparing)
  return { label, title }
}

export function describeStageAction(
  tool: Tool,
  en: boolean,
  preparing = false
): { label: string; title: string; kind?: FileAction | 'shell'; path?: string } {
  const words = (en ? enUS : zhCN).studio.chat.runAction
  const done = tool.state === 'done'
  const verbs = done ? words.done : words
  const agent =
    /^(Pi|Codex|Claude Code|Antigravity|OpenCode) · (draw|propose|evaluate|verify|reflect|trial|compare)$/.exec(
      tool.name
    )
  if (agent) {
    const activity =
      tool.state === 'error' ? words.failed : verbs.agent[agent[2] as keyof typeof verbs.agent]
    const label = agent[1] + ' ' + activity
    return { label, title: label }
  }
  const bare = stripMcpToolPrefix(tool.name)
  const name = bare
    .slice(bare.lastIndexOf('.') + 1)
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/-/g, '_')
    .toLowerCase()
  const args = parseToolArgs(tool.args)
  const field = (...keys: string[]): string => {
    for (const key of keys) {
      const value = args[key]
      if (typeof value === 'string' && value.trim()) return singleLine(value)
    }
    return ''
  }
  const path = field(
    'path',
    'filePath',
    'file_path',
    'relativePath',
    'relative_path',
    'targetPath',
    'target_path',
    'filename',
    'file'
  )
  const kind = fileAction(name, args.command)
  const action = (verb: string, target = '', short = target) => {
    if (tool.state === 'error') verb = words.failed
    const label = [verb, short].filter(Boolean).join(' ')
    const title = [verb, target].filter(Boolean).join(' ')
    return {
      label: label.length > 120 ? label.slice(0, 119) + '…' : label,
      title: title.slice(0, 4096)
    }
  }
  if (kind) {
    const remote = tool.id?.startsWith('remote-')
    const candidate =
      /^(?:remote-)?rsi:/.test(tool.id ?? '') && (kind === 'edit' || kind === 'write')
    const verb = candidate
      ? done
        ? words.staged
        : words.candidate
      : preparing
        ? words.prepare[kind]
        : verbs[kind]
    if (kind === 'search') {
      const query = field(
        'query',
        'pattern',
        'q',
        'filePattern',
        'file_pattern',
        'glob',
        'pattern_file'
      )
      return { ...action(verb, query || path), kind }
    }
    const target = path || (name === 'asset_write_text' ? field('assetId') : '')
    if (!target) return action(candidate ? verb : verb + (en ? ' ' : '') + words.file)
    return {
      ...action(verb, target, target.split(/[\\/]/).filter(Boolean).pop() || target),
      kind,
      // A remote project or staged overlay can contain a file with the very
      // same relative name as an unrelated local file.
      path: path && tool.state === 'done' && !remote && !candidate ? path : undefined
    }
  }
  if (
    /^(bash|shell|pwsh|powershell|run_command|exec_command|execute_command|shell_command|run_shell|run_shell_command)$/.test(
      name
    )
  ) {
    // Omit curl credentials and inline request bodies.
    let command = field('command', 'cmd')
    if (/\bcurl(?:\.exe)?\s/i.test(command)) {
      command = command.replace(
        /(\s(?:-u|-d|--user|--data(?:-raw|-binary|-urlencode)?|--json)(?:=|\s)).*/i,
        '$1…'
      )
    }
    return { ...action(verbs.shell, command), kind: 'shell' }
  }
  if (name === 'web_search') return action(verbs.webSearch, field('query', 'q'))
  if (name === 'web_fetch' || name === 'web_extract_article')
    return action(verbs.webFetch, field('url'))
  const title = formatMcpToolDisplayName(tool.name, en)
  const display = singleLine(typeof title === 'string' ? title : bare)
  const target = path || field('name', 'assetId', 'nodeId')
  if (!en && /^\p{Script=Han}/u.test(display)) {
    const base = display.startsWith(words.active) ? display.slice(words.active.length) : display
    return action(verbs.active + base, target)
  }
  return action(verbs.shell + ' ' + display, target)
}
