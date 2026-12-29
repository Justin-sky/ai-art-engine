import {
  agentAccountLabel,
  isAgentModelId,
  type AccountAgentId,
  type AgentAccountStatus,
  type AgentQuotaWindow
} from '@shared/agentAccountStatus'

const key = (id: AccountAgentId) => 'studio.localAgent.status.v1.' + id

// Whitelist display fields in both directions. A future IPC field must not
// silently become persistent, and a malformed entry must not break the dialog.
function snapshot(id: AccountAgentId, value: unknown): AgentAccountStatus | undefined {
  const row = value as AgentAccountStatus
  if (row?.id !== id) return
  const { available, auth, version, transport, plan, models, quota, windows, checkedAt } = row
  if (
    typeof available !== 'boolean' ||
    !['signed-in', 'signed-out', 'unknown'].includes(auth) ||
    !['available', 'unsupported', 'ineligible', 'unavailable', 'timeout'].includes(quota) ||
    !Number.isSafeInteger(checkedAt) ||
    checkedAt <= 0 ||
    (transport !== undefined && transport !== 'cli' && transport !== 'acp') ||
    agentAccountLabel(version) !== version ||
    agentAccountLabel(plan) !== plan ||
    !Array.isArray(models) ||
    models.length > 512 ||
    !models.every(isAgentModelId) ||
    !Array.isArray(windows)
  )
    return
  const limits: AgentQuotaWindow[] = []
  for (const w of windows) {
    if (!w || typeof w !== 'object' || Array.isArray(w)) return
    const { group, windowMinutes, usedPercent, remaining, resetsAt } = w
    if (
      agentAccountLabel(group) !== group ||
      (windowMinutes !== undefined &&
        (!Number.isSafeInteger(windowMinutes) || windowMinutes <= 0)) ||
      (usedPercent !== undefined &&
        (!Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent > 100)) ||
      (remaining !== undefined && (!Number.isSafeInteger(remaining) || remaining < 0)) ||
      (resetsAt !== undefined && (!Number.isSafeInteger(resetsAt) || resetsAt <= 0))
    )
      return
    limits.push({ group, windowMinutes, usedPercent, remaining, resetsAt })
  }
  return {
    id,
    available,
    auth,
    version,
    transport,
    plan,
    models,
    quota,
    windows: limits,
    checkedAt
  }
}

export function readAgentStatus(id: AccountAgentId) {
  try {
    const raw = localStorage.getItem(key(id))
    return raw ? snapshot(id, JSON.parse(raw)) : undefined
  } catch {
    return undefined
  }
}

export function writeAgentStatus(id: AccountAgentId, row?: AgentAccountStatus) {
  try {
    const saved = snapshot(id, row)
    if (saved) localStorage.setItem(key(id), JSON.stringify(saved))
    else localStorage.removeItem(key(id))
  } catch {
    // Keep the in-memory cache usable if the profile is read-only or full.
  }
}
