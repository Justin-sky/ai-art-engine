import { createAgentWorkflow, type AgentWorkflow } from '@shared/agentWorkflow'
import { compactWorkflowChips, stripWorkflowChips } from '@shared/canvasAgentMention'

/** Structured slash input can produce a draft without credentials or a planning model. */
export function workflowCommand(
  text: string,
  title: string
): AgentWorkflow | 'plan' | 'help' | undefined {
  const command = /^\/workflow(?:\s+([\s\S]*))?$/i.exec(text.trim())
  if (!command) return
  const task = command[1]?.trim()
  if (!task) return 'help'
  const steps = compactWorkflowChips(task).split(/\s*(?:→|->)\s*/)
  const prefix = /^(pi|codex|claude(?: code)?|opencode|antigravity)\s*[:：]\s*/i
  if (steps.length === 1 && !prefix.test(task)) return 'plan'
  const nodes = steps.map((step) => {
    const agent = prefix.exec(step)?.[1].toLowerCase().replace(' code', '')
    const task = step.replace(prefix, '').trim()
    return { title: (stripWorkflowChips(task) || task).slice(0, 40), task, agent }
  })
  return createAgentWorkflow({ title, nodes }) ?? 'help'
}

export function workflowStartCommand(text: string): boolean {
  return /^(?:开始执行(?:工作流)?|启动工作流|start (?:the )?workflow)[!！。.]?$/i.test(text.trim()) // cjk-ok
}
