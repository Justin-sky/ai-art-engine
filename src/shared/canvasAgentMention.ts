import { externalIds, isDirectImageRequest, type ExternalAgentId } from './agents'

const labels: Record<ExternalAgentId, string> = {
  codex: 'Codex',
  claude: 'Claude Code',
  antigravity: 'Antigravity',
  opencode: 'OpenCode'
}

export function canvasAgentLabel(id: ExternalAgentId): string {
  return labels[id]
}

/** Only a standalone leading mention delegates a turn. Keep asset references in the task intact. */
export function parseCanvasAgentMention(
  text: string
): { id: ExternalAgentId; task: string } | undefined {
  const input = text.trim()
  const token = /^@([a-z]+)/i.exec(input)
  if (!token) return
  const id = externalIds.find((name) => name === token[1].toLowerCase())
  if (!id) return
  let rest = input.slice(token[0].length)
  if (id === 'claude') rest = rest.replace(/^[^\S\r\n]+code\b/i, '')
  // Check the boundary after the full name, including e.g. "@Claude Code/image.png".
  if (rest && !/^[\s:：,，]/.test(rest)) return
  return { id, task: rest.trimStart().replace(/^[:：,，]\s*/, '') }
}

// ChatPanel serializes a workflow chip as its localized title, ID and optional
// summary, followed by a non-breaking space. The summary isn't a user request.
const workflowChip =
  /(?:使用工作流「[^\r\n\u00a0]*?」（([a-z0-9-]+)）|Use workflow “[^\r\n\u00a0]*?” \(([a-z0-9-]+)\))(?:[：:][^\r\n\u00a0]*)?/gi // cjk-ok

export function workflowSkillIds(task: string): string[] {
  return Array.from(task.matchAll(workflowChip), (match) => match[1] ?? match[2])
}

/** Keep the user-selected skill visible in an editable workflow draft without
 * interpreting its catalog description as canvas operations or step separators. */
export function compactWorkflowChips(task: string): string {
  return task.replace(workflowChip, (text, zh, en) => {
    const suffix = zh ? '（' + zh + '）' : '(' + en + ')'
    return text.slice(0, text.indexOf(suffix) + suffix.length)
  })
}

export function selectedWorkflowChips(task: string): string[] {
  return Array.from(task.matchAll(workflowChip), (match) => compactWorkflowChips(match[0]))
}

export function stripWorkflowChips(task: string): string {
  return task.replace(workflowChip, ' ').trim()
}

const canvasCommand = /^\/canvas(?:\s+|$)/i

export type AgentMention = NonNullable<ReturnType<typeof parseCanvasAgentMention>>

/** Validate after removing the optional scope command, including on resend. */
export function manualAgentTask(mention: AgentMention): string | undefined {
  const task = mention.id === 'codex' ? mention.task.replace(canvasCommand, '') : mention.task
  return task && !parseCanvasAgentMention(task) ? task : undefined
}

const negation =
  /不要|无需|不需要|不用|不操作|不修改|别去|禁止|避免|\b(?:without|avoid|never|do not|don['’]t|no need to|no canvas)\b/i // cjk-ok
const codeContext =
  /代码|源码|组件|实现|算法|函数|模块|接口|单元测试|\b(?:code|source|implementation|component|algorithm|function|module|api|tests?|node\.js)\b/i // cjk-ok
const projectContext = /项目|工程|仓库|关卡|文件|\b(?:project|repository|repo|files?|levels?)\b/i // cjk-ok
const liveTarget =
  /(?:当前|这个|活动|打开的|选中的?)(?:画布|节点|连线|工作流)|画布[上中里]|\b(?:current|active|selected|this) (?:canvas|nodes?|graph|workflow|edges?)\b|\bon (?:the )?canvas\b/i // cjk-ok
const canvasVerb =
  /读取|查看|检查|列出|新建|创建|添加|新增|增加|修改|改[成为]|编辑|调整|整理|排列|布局|移动|删除|移除|清空|连接|断开|执行|运行|重命名|\b(?:read|inspect|list|create|add|edit|change|update|arrange|organize|move|delete|remove|clear|connect|disconnect|run|execute|rename)\b/i // cjk-ok
const canvasObject = /画布|节点|连线|工作流|\b(?:canvas|nodes?|edges?|workflow)\b/i // cjk-ok
const canvasRequest =
  /(?:操作|分析|打开|看看|使用)(?:一下)?画布|\b(?:open|use|analy[sz]e) (?:the )?canvas\b/i // cjk-ok
const canvasDestination =
  /(?:写入|写到|导入|导出|放到|填入|添加至|添加到|生成到|输出到|绘制到)(?:当前)?画布|\b(?:to|onto) (?:the )?canvas\b/i // cjk-ok
const directAction = /^(?:连线|graph_read|graph_edit|task_run)(?:\s|$)/i // cjk-ok

/** Only Codex can take a project turn. Match live canvas requests, not skill descriptions. */
export function requiresAgentCanvas(mention: AgentMention): boolean {
  if (mention.id !== 'codex' || canvasCommand.test(mention.task)) return true
  const request = stripWorkflowChips(mention.task)
    .replace(/(?:^|\s)\/[\w-]+(?=\s|$)/g, ' ')
    .replace(/@\S+/g, '')
  if (isDirectImageRequest(request)) return true
  return request.split(/[,，。；;!！?？\n]/).some((part) => {
    const clause = part.split(negation, 1)[0].trim()
    if (!clause || /如何|怎么|怎样|\bhow (?:do|can|to)\b/i.test(clause)) return false // cjk-ok
    if (canvasDestination.test(clause)) return true
    if (codeContext.test(clause)) return false
    if (liveTarget.test(clause) || directAction.test(clause)) return true
    if (projectContext.test(clause)) return false
    return canvasRequest.test(clause) || (canvasVerb.test(clause) && canvasObject.test(clause))
  })
}
