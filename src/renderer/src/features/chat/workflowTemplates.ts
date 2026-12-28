import {
  createAgentWorkflow,
  editWorkflowNode,
  type AgentWorkflow,
  type WorkflowNode,
  type WorkflowPatch
} from '@shared/agentWorkflow'

export const WORKFLOW_TEMPLATES_KEY = 'studio.chat.workflowTemplates.v1'
export interface WorkflowTemplate {
  title: string
  nodes: (WorkflowPatch & Pick<WorkflowNode, 'title' | 'task' | 'agent'>)[]
}

// Only planning fields belong in local templates. A run may contain private file
// contents, tool output, and child sessions which must never follow it to another project.
export function workflowTemplate(source: WorkflowTemplate, name = source.title): WorkflowTemplate {
  return {
    title: name.trim(),
    nodes: source.nodes.map((node) => ({
      title: node.title,
      task: node.task,
      agent: node.agent,
      ...(node.model ? { model: node.model } : {}),
      ...(node.agent === 'pi' && node.providerId ? { providerId: node.providerId } : {}),
      ...(node.permission ? { permission: node.permission } : {}),
      ...(node.review ? { review: true } : {}),
      ...(node.swarm ? { swarm: true, maxSubagents: node.maxSubagents } : {})
    }))
  }
}

/** Revalidate saved settings through the same code as manual edits. */
export function instantiateTemplate(input: unknown): AgentWorkflow | null {
  const draft = createAgentWorkflow(input)
  if (!draft) return null
  const { nodes } = input as WorkflowTemplate
  for (const [index, node] of draft.nodes.entries()) {
    const { providerId, permission, review } = nodes[index]
    if (!editWorkflowNode(draft, node.id, { providerId, permission, review })) return null
  }
  return draft
}

export function readWorkflowTemplates(storage: Pick<Storage, 'getItem'>): WorkflowTemplate[] {
  const raw: unknown = JSON.parse(storage.getItem(WORKFLOW_TEMPLATES_KEY) ?? '[]')
  if (!Array.isArray(raw)) throw new Error('Invalid template library')
  const result: WorkflowTemplate[] = []
  for (const item of raw) {
    const draft = instantiateTemplate(item)
    if (draft && !result.some((entry) => entry.title === draft.title)) {
      result.push(workflowTemplate(draft))
    }
  }
  return result
}

export function writeWorkflowTemplates(
  storage: Pick<Storage, 'setItem'>,
  items: WorkflowTemplate[]
) {
  const saved = items.map((item) => workflowTemplate(item))
  storage.setItem(WORKFLOW_TEMPLATES_KEY, JSON.stringify(saved))
}
