export const externalIds = ['codex', 'claude', 'antigravity', 'opencode'] as const
export type ExternalAgentId = (typeof externalIds)[number]
export interface AgentInfo {
  id: ExternalAgentId
  available: boolean
  transport?: 'acp' | 'cli'
  version?: string
  detail?: string
}

export interface AgentMember {
  id: ExternalAgentId | 'pi'
  model?: string
}

export interface AgentPlan {
  mode: 'single' | 'multi' | 'multi-rsi'
  /** Ordered, the first member owns the candidate. Pi alone uses the original harness. */
  members: AgentMember[]
  remote?: { project: string; serverId: string }
  allowEdits?: boolean
}

export interface AgentConnection {
  url: string
  token: string
}
export interface AgentCatalog {
  agents: AgentInfo[]
  remote?: {
    url: string
    serverId: string
    projects: string[]
    agents: AgentInfo[]
    error?: string
    allowEdits?: boolean
  }
  error?: string
}

const only = (x: unknown, keys: string[]): boolean =>
  !!x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).every((k) => keys.includes(k))

/** No paths, arbitrary argv, tokens or additional privileges in session data. */
export function validAgentPlan(value: unknown): value is AgentPlan {
  const plan = value as AgentPlan
  if (
    !only(value, ['mode', 'members', 'remote', 'allowEdits']) ||
    !['single', 'multi', 'multi-rsi'].includes(plan.mode) ||
    !Array.isArray(plan.members) ||
    plan.members.length > 5 ||
    (plan.mode === 'single' ? plan.members.length !== 1 : plan.members.length < 2) ||
    (plan.allowEdits !== undefined && typeof plan.allowEdits !== 'boolean') ||
    (plan.mode === 'multi-rsi' && plan.allowEdits === true)
  )
    return false
  if (
    plan.remote !== undefined &&
    (!only(plan.remote, ['project', 'serverId']) ||
      typeof plan.remote.project !== 'string' ||
      !/^[\w.-]{1,128}$/.test(plan.remote.project) ||
      /^\.+$/.test(plan.remote.project) ||
      typeof plan.remote.serverId !== 'string' ||
      !/^[\w-]{1,128}$/.test(plan.remote.serverId))
  )
    return false
  const seen = new Set<string>()
  for (const m of plan.members) {
    if (!only(m, ['id', 'model']) || seen.has(m.id)) return false
    if (m.id === 'pi') {
      if (plan.mode === 'single' || plan.remote || m.model !== undefined) return false
    } else if (
      !externalIds.includes(m.id) ||
      (m.model !== undefined &&
        (typeof m.model !== 'string' ||
          !/^\w[\w./:@+-]{0,159}$/.test(m.model) ||
          m.model.split('/').includes('..')))
    )
      return false
    seen.add(m.id)
  }
  return true
}
