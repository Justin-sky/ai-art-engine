import type { AgentQuotaWindow } from '@shared/agentAccountStatus'
import {
  createAgentWorkflow,
  editWorkflowNode,
  type AgentWorkflow,
  type WorkflowAgent,
  type WorkflowPermission
} from '@shared/agentWorkflow'
import { sanitizeToolCardText } from '@shared/piToolCard'
import type { ChatMsg } from '../../composables/useChatHistory'

export function quotaDuration(minutes: number | undefined, en: boolean) {
  if (!minutes) return en ? 'Limit' : '可用额度' // cjk-ok
  if (minutes === 10080) return en ? 'Weekly' : '每周' // cjk-ok
  if (minutes % 1440 === 0) return String(minutes / 1440) + (en ? 'd' : ' 天') // cjk-ok
  if (minutes % 60 === 0) return String(minutes / 60) + (en ? 'h' : ' 小时') // cjk-ok
  return String(minutes) + (en ? 'm' : ' 分钟') // cjk-ok
}
export function quotaCountdown(end: number, now: number) {
  const left = Math.max(0, Math.ceil((end - now) / 1000))
  const pair = (n: number) => String(n).padStart(2, '0')
  return [Math.floor(left / 3600), Math.floor(left / 60) % 60, left % 60].map(pair).join(':')
}
export function remainingPercent(window: AgentQuotaWindow) {
  if (window.usedPercent === undefined || !Number.isFinite(window.usedPercent)) return undefined
  return Math.round(Math.max(0, Math.min(100, 100 - window.usedPercent)) * 10) / 10
}

// Never pass reasoning, commands, diff bodies, raw tool output or invisible draft tokens to a provider.
export function handoffPreview(messages: ChatMsg[], flow?: AgentWorkflow): string {
  const sections: string[] = []
  let remaining = 12000
  function add(value: string) {
    const text = sanitizeToolCardText(value).replace(/\0/g, '').trim()
    if (!text || remaining <= 0) return
    const line = text.slice(0, remaining)
    sections.unshift(line)
    remaining -= line.length + 2
  }
  if (flow) {
    const completed = flow.nodes.filter((n) => n.status === 'completed' || n.status === 'failed')
    for (const n of completed.slice(-4).reverse()) {
      const files = [...(n.artifacts ?? []).map((a) => a.path), ...(n.outputs ?? [])].filter(
        (p) => !/^([a-z]:|[\\/])/i.test(p)
      )
      add(
        [
          n.agent + ' · ' + n.title,
          n.result?.slice(0, 2000),
          n.error?.slice(0, 1000),
          ...files.slice(0, 12)
        ]
          .filter(Boolean)
          .join('\n')
      )
    }
  }
  const last = messages
    .filter((m) => m.kind === 'user' || (m.kind === 'assistant' && m.final))
    .slice(-8)
  for (const m of last.reverse()) {
    if (m.kind === 'user' || m.kind === 'assistant') add(m.kind + ' · ' + m.text.slice(0, 2200))
  }
  return sections.join('\n\n')
}

export function draftHandoff(input: {
  agent: WorkflowAgent
  task: string
  context: string
  model?: string
  providerId?: string
  permission?: WorkflowPermission
  review?: boolean
}): AgentWorkflow | null {
  const { agent, model, providerId, permission, review } = input
  const task = input.task.trim()
  const handoff = input.context.trim()
  if (handoff.length > 16000 || handoff.includes('\0')) return null
  const title = task.split(/\r?\n/)[0].slice(0, 65)
  const w = createAgentWorkflow({ title, nodes: [{ agent, title, task, model }] })
  if (!w || !editWorkflowNode(w, w.nodes[0].id, { providerId, permission, review })) return null
  if (handoff) w.handoff = handoff
  return w
}
