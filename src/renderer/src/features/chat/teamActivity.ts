import { validAgentPlan, type AgentPlan } from '@shared/agents'
import type { HarnessSubagentView } from '@shared/ipc'
import type { ChatMsg } from '../../composables/useChatHistory'
import { agentNames } from './agents'

type Tool = Extract<ChatMsg, { kind: 'tool' }>
type Outcome = 'running' | 'success' | 'error' | 'stopped'

// Only the named role calls emitted by memberAgent represent team work. A remote worker
// prefixes the call ID, but preserves the name and the same member/role convention.
const roleCall = /^(.+) · (draw|propose|evaluate|verify|reflect|trial|compare)$/
const memberIds = new Map(Object.entries(agentNames).map(([id, label]) => [label, id]))

// External tools use "<role call ID>-<tool ID>". Both IDs can contain hyphens.
function childOwner(id: string, owners: Map<string, string>) {
  for (let i = id.indexOf('-'); i > 0; i = id.indexOf('-', i + 1)) {
    const owner = owners.get(id.slice(0, i))
    if (owner) return owner
  }
  return undefined
}

function* memberCalls(tools: readonly Tool[]) {
  const owners = new Map<string, string>()
  for (const tool of tools) {
    if (tool.parentId || tool.key.startsWith('mcp:')) continue
    const owner = tool.id && childOwner(tool.id, owners)
    if (owner) {
      yield { tool, agentType: owner }
      continue
    }
    const match = roleCall.exec(tool.name)
    if (!match) continue
    const agentType = memberIds.get(match[1])
    if (!agentType) continue
    if (tool.id) owners.set(tool.id, agentType)
    yield { tool, agentType, role: match[2] }
  }
}

export function teamMemberTools(agentType: string, tools: readonly Tool[]): Tool[] {
  const records: Tool[] = []
  for (const call of memberCalls(tools)) {
    if (call.agentType === agentType) records.push(call.tool)
  }
  return records
}

/** Include the settled assignment so a worker with no tool calls still has a visible answer. */
export function subagentTools(
  member: Pick<HarnessSubagentView, 'sessionId' | 'anchorCallId'>,
  tools: readonly Tool[]
): Tool[] {
  return tools.filter((tool) =>
    tool.subagentSessionId
      ? tool.subagentSessionId === member.sessionId
      : !!member.anchorCallId && tool.parentId === member.anchorCallId
  )
}

function callStatus(tool: Tool, outcome: Outcome): HarnessSubagentView['status'] {
  // On cancellation the worker omits the terminal event. History reconciliation may
  // already have changed 'start' to 'done' or 'error', without a real finish time.
  if (outcome === 'stopped' && tool.startedAt !== undefined && tool.finishedAt === undefined)
    return 'stopped'
  if (tool.state === 'done') return 'completed'
  if (tool.state === 'error') return 'error'
  return outcome === 'success' ? 'completed' : outcome
}

/** Tool cards are in start order. Each card is updated in place for its terminal event. */
export function teamActivity(
  plan: AgentPlan,
  tools: readonly Tool[],
  outcome: Outcome = 'running'
): HarnessSubagentView[] {
  if (!validAgentPlan(plan) || plan.mode === 'single') return []
  const members = new Map<string, HarnessSubagentView>()
  plan.members.forEach(({ id }, index) => {
    members.set(id, {
      sessionId: 'team:' + id,
      label: agentNames[id],
      agentType: id,
      role: index === 0 ? 'lead' : 'reviewer',
      status: 'idle',
      toolCount: 0,
      updatedAt: 0
    })
  })

  for (const { tool, agentType, role } of memberCalls(tools)) {
    const member = members.get(agentType)
    if (!member || !role) continue
    member.toolCount++
    member.startedAt ??= tool.startedAt
    member.updatedAt = Math.max(member.updatedAt, tool.startedAt ?? 0, tool.finishedAt ?? 0)

    // A fast, later call can finish while an earlier call from this member is still in flight.
    const status = callStatus(tool, outcome)
    if (member.status === 'running' && status !== 'running') continue
    if (member.status === 'stopped' && status !== 'stopped') continue
    member.status = status
    member.activeTool = role
  }
  return [...members.values()]
}
