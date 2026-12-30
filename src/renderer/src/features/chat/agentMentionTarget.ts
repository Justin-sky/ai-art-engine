import { manualAgentTask, requiresAgentCanvas, type AgentMention } from '@shared/canvasAgentMention'
import type { HarnessRunInput } from '@shared/ipc'
import { fileKey } from './previewTabs'

export type AgentMentionTarget =
  | { kind: 'project'; workspace: string }
  | { kind: 'canvas'; name: string; canvasAgent: NonNullable<HarnessRunInput['canvasAgent']> }

/** Use the same scope for the composer notice and manual send. Never inspect an
 * unrelated Studio tab for a project task, even if a canvas happens to be open. */
export function agentMentionTarget(
  mention: AgentMention,
  workspace: string,
  projectRoot: string,
  activeCanvas: () => { assetId: string; name: string } | undefined
): AgentMentionTarget | 'agentRequest' | 'canvasRequired' | 'local' {
  if (!manualAgentTask(mention)) return 'agentRequest'
  if (!requiresAgentCanvas(mention)) {
    return workspace.trim() ? { kind: 'project', workspace } : 'local'
  }
  if (
    workspace &&
    projectRoot &&
    fileKey({ path: '', workspace }) !== fileKey({ path: '', workspace: projectRoot })
  )
    return 'canvasRequired'
  const canvas = activeCanvas()
  if (!canvas) return 'canvasRequired'
  return {
    kind: 'canvas',
    name: canvas.name,
    canvasAgent: { assetId: canvas.assetId, projectRoot }
  }
}
