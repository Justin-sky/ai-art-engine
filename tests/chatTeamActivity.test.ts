import { describe, expect, it } from 'vitest'
import type { AgentPlan } from '@shared/agents'
import type { ChatMsg } from '../src/renderer/src/composables/useChatHistory'
import {
  subagentTools,
  teamActivity,
  teamMemberTools
} from '../src/renderer/src/features/chat/teamActivity'
import { applyChatToolEvent } from '../src/renderer/src/features/chat/toolEvent'

type Tool = Extract<ChatMsg, { kind: 'tool' }>
const local: AgentPlan = {
  mode: 'multi',
  members: [{ id: 'codex' }, { id: 'pi' }, { id: 'claude' }]
}
const remote: AgentPlan = {
  mode: 'multi-rsi',
  members: [{ id: 'antigravity' }, { id: 'opencode' }],
  remote: { serverId: 'remote1', project: 'example' }
}
function call(
  id: string,
  name: string,
  state: Tool['state'],
  startedAt?: number,
  finishedAt?: number
): Tool {
  return { kind: 'tool', key: 'tool:' + id, id, name, state, startedAt, finishedAt }
}

describe('team activity', () => {
  it('keeps assignments and answers separate when a provider reuses a call ID', () => {
    const log: ChatMsg[] = []
    const start = { type: 'tool', state: 'start', id: '0', name: 'spawn_subagent' } as const
    for (const subagentSessionId of ['one', 'two']) {
      applyChatToolEvent(log, 0, start)
      if (subagentSessionId === 'one') {
        const child = { ...start, name: 'read', parentId: '0', subagentSessionId }
        applyChatToolEvent(log, 0, child)
        applyChatToolEvent(log, 0, { ...child, state: 'done', output: 'read result' })
      }
      applyChatToolEvent(log, 0, {
        ...start,
        state: 'done',
        subagentSessionId,
        output: subagentSessionId
      })
    }
    const tools = log.filter((m): m is Tool => m.kind === 'tool')
    const outputs = (sessionId: string) =>
      subagentTools({ sessionId, anchorCallId: '0' }, tools).map((t) => t.output)
    expect(outputs('one')).toEqual(['one', 'read result'])
    expect(outputs('two')).toEqual(['two'])
  })
  it('keeps the configured order, labels and roles before members receive work', () => {
    expect(teamActivity(local, [])).toMatchObject([
      {
        sessionId: 'team:codex',
        agentType: 'codex',
        label: 'Codex',
        role: 'lead',
        status: 'idle',
        toolCount: 0,
        updatedAt: 0
      },
      { agentType: 'pi', label: 'Pi', role: 'reviewer', status: 'idle' },
      { agentType: 'claude', label: 'Claude Code', role: 'reviewer', status: 'idle' }
    ])
    expect(teamActivity({ mode: 'single', members: [{ id: 'codex' }] }, [])).toEqual([])
    expect(teamActivity({ ...local, members: [{ id: 'codex' }] }, [])).toEqual([])
  })

  it('tracks overlapping members and counts each invocation once, including retries', () => {
    const tools: Tool[] = []
    const send = (id: string, name: string, state: Tool['state']) =>
      applyChatToolEvent(tools, 0, { type: 'tool', id, name, state })
    send('a', 'Codex · propose', 'start')
    send('b', 'Claude Code · propose', 'start')
    send('a', 'Codex · propose', 'error')
    expect(teamActivity(local, tools)).toMatchObject([
      { status: 'error', toolCount: 1, activeTool: 'propose' },
      { status: 'idle', toolCount: 0 },
      { status: 'running', toolCount: 1, activeTool: 'propose' }
    ])
    send('c', 'Codex · verify', 'start')
    send('b', 'Claude Code · propose', 'done')
    expect(teamActivity(local, tools)).toMatchObject([
      { status: 'running', toolCount: 2, activeTool: 'verify' },
      { status: 'idle' },
      { status: 'completed', toolCount: 1 }
    ])
  })

  it('uses only member calls for the current plan and never uses tool arguments as labels', () => {
    const tools = [
      call('1', 'read', 'done'),
      call('2', 'OpenCode · evaluate', 'done'),
      call('3', 'Codex · unknown', 'start'),
      { ...call('4', 'Pi · propose', 'start'), parentId: 'nested' },
      { ...call('5', 'Claude Code · verify', 'start'), key: 'mcp:5' },
      { ...call('6', 'Pi · evaluate', 'done', 100, 150), args: 'private', output: 'private' }
    ]
    const rows = teamActivity(local, tools)
    expect(rows.map((row) => row.toolCount)).toEqual([0, 1, 0])
    expect(rows[1]).toMatchObject({
      status: 'completed',
      activeTool: 'evaluate',
      startedAt: 100,
      updatedAt: 150
    })
    expect(JSON.stringify(rows)).not.toContain('private')
  })

  it('handles remote RSI calls, retaining earlier work still in flight for the same member', () => {
    const tools = [
      call('remote-a', 'OpenCode · trial', 'start', 100),
      call('remote-b', 'OpenCode · compare', 'done', 110, 160),
      call('remote-c', 'Antigravity · reflect', 'done', 115, 125)
    ]
    expect(teamActivity(remote, tools)).toMatchObject([
      { label: 'Antigravity', role: 'lead', activeTool: 'reflect', status: 'completed' },
      {
        label: 'OpenCode',
        activeTool: 'trial',
        status: 'running',
        toolCount: 2,
        startedAt: 100,
        updatedAt: 160
      }
    ])
    tools.push(call('remote-d', 'OpenCode · evaluate', 'start', 170))
    expect(teamActivity(remote, tools)[1]).toMatchObject({
      activeTool: 'evaluate',
      status: 'running',
      toolCount: 3,
      startedAt: 100,
      updatedAt: 170
    })
  })

  it.each(['', 'remote-'])(
    'returns the member’s role calls and nested tools in order with prefix "%s"',
    (prefix) => {
      const id = prefix + '50d1-17ef'
      const other = prefix + '50d1-17ef2'
      const tools = [
        call(id, 'Codex · propose', 'done'),
        call(other, 'Claude Code · propose', 'done'),
        call(other + '-nested', 'read', 'done'),
        call(id + '-sub-1', 'read', 'done'),
        call(id + '-sub-2', 'Claude Code · verify', 'done'),
        call(prefix + 'unrelated', 'search', 'done'),
        call(prefix + 'final', 'Codex · verify', 'start')
      ]
      expect(teamMemberTools('codex', tools)).toEqual([tools[0], tools[3], tools[4], tools[6]])
      expect(teamMemberTools('claude', tools)).toEqual([tools[1], tools[2]])
      expect(teamMemberTools('pi', tools)).toEqual([])
      expect(teamActivity(local, tools).map((row) => row.toolCount)).toEqual([2, 0, 1])
    }
  )

  it('preserves actual results on stop and recognizes calls reconciled without an end event', () => {
    const tools = [
      call('1', 'Codex · propose', 'done', 10, 18),
      call('2', 'Pi · verify', 'error', 12, 21),
      call('3', 'Claude Code · compare', 'start', 15)
    ]
    const statuses = () => teamActivity(local, tools, 'stopped').map((row) => row.status)
    expect(statuses()).toEqual(['completed', 'error', 'stopped'])
    tools[2].state = 'done'
    expect(statuses()).toEqual(['completed', 'error', 'stopped'])
    expect(tools[2].finishedAt).toBeUndefined()
  })

  it('never leaves an unfinished call running after the round ends', () => {
    const tools = [call('1', 'Codex · propose', 'start')]
    expect(teamActivity(local, tools, 'success')[0].status).toBe('completed')
    expect(teamActivity(local, tools, 'error')[0].status).toBe('error')
    expect(teamActivity(local, tools, 'stopped')[0].status).toBe('stopped')
  })
})
