import { validAgentPlan, type AgentCatalog, type AgentMember, type AgentPlan } from '@shared/agents'
import type { ChatMode } from '@shared/ipc'
import type { RsiConfig } from '@shared/rsi'
import { executionOptions } from './rsi'

export const agentNames: Record<AgentMember['id'], string> = {
  pi: 'Pi',
  codex: 'Codex',
  claude: 'Claude Code',
  antigravity: 'Antigravity',
  opencode: 'OpenCode'
}

export function needsPi(plan?: AgentPlan): boolean {
  return !plan || plan.members.some((item) => item.id === 'pi')
}

// The saved connection may have changed in another session. Never link a task to a different host.
export function agentDashboard(remote?: AgentCatalog['remote'], serverId?: string): string {
  if (!remote || remote.serverId !== serverId || remote.error) return ''
  try {
    const url = new URL(remote.url)
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return ''
    return url.href
  } catch {
    return ''
  }
}

/** Return an IPC-safe snapshot. A missing or invalid RSI configuration must never start a regular job. */
export function agentRunOptions(
  plan: AgentPlan,
  config: RsiConfig | undefined,
  mode: ChatMode,
  automation = false
) {
  if (mode !== 'craft' || automation || !validAgentPlan(plan)) return null
  const rsi = plan.mode === 'multi-rsi'
  if (rsi && !config) return null
  const options = executionOptions({ persistentMode: rsi, rsi: config }, mode)
  if (!options) return null
  return {
    ...options,
    agents: {
      ...plan,
      members: plan.members.map((item) => ({ ...item })),
      ...(plan.remote ? { remote: { ...plan.remote } } : {})
    }
  }
}
