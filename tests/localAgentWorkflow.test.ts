import { describe, it, expect, vi } from 'vitest'
import { resolve } from 'node:path'
import {
  createAgentWorkflow,
  canStartWorkflow,
  editWorkflowNode,
  reopenWorkflow,
  stopWorkflow,
  isAgentWorkflow
} from '../src/shared/agentWorkflow'
import { AgentWorkflowRunner } from '../src/main/agent/agentWorkflowRunner'
import { PiApprovalBroker, PiAskUserBroker, PiTurnGovernance } from '../src/main/agent/piGovernance'
import {
  handoffPreview,
  draftHandoff,
  quotaCountdown,
  remainingPercent,
  quotaDuration
} from '../src/renderer/src/features/chat/localAgents'
import type { HarnessRunInput } from '../src/shared/ipc'

const input: HarnessRunInput = {
  task: 'test',
  sessionId: 's',
  workspace: resolve('local-project'),
  mode: 'craft',
  sandboxMode: 'workspace-write'
}
const make = () =>
  createAgentWorkflow({
    title: 'demo',
    nodes: [
      {
        title: 'inspect',
        task: 'inspect code',
        agent: 'codex',
        review: true,
        permission: 'read-only',
        swarm: true
      },
      { title: 'verify', task: 'verify files', agent: 'pi', review: true }
    ]
  })!
describe('local agent management', () => {
  it('captures sanitized operation outcomes without raw arguments and drops them on redo', async () => {
    const w = make()
    const run = new AgentWorkflowRunner(w, 'o', vi.fn())
    await run.run(
      input,
      async () => {
        run.observe({ type: 'tool', name: 'read', id: 'one', state: 'start', args: 'sensitive' })
        run.observe({
          type: 'tool',
          name: 'read',
          id: 'one',
          state: 'done',
          output: 'private file contents'
        })
        run.observe({
          type: 'tool',
          name: 'bash',
          id: 'two',
          state: 'error',
          output: 'failed: bearer abcdefgh1234'
        })
        run.observe({ type: 'final', text: 'review' })
      },
      () => false
    )
    const ops = w.nodes[0].operations!
    expect(ops.map((o) => o.state)).toEqual(['done', 'error'])
    expect(ops[1].output).toContain('failed')
    expect(JSON.stringify(ops)).not.toMatch(/sensitive|private file|abcdefgh1234/)
    expect(isAgentWorkflow(w)).toBe(true)
    expect(reopenWorkflow(w, w.nodes[0].id)!.nodes[0].operations).toBeUndefined()
  })
  it('keeps absent quotas separate from exhaustion and handles weeks and exact expiry', () => {
    expect(remainingPercent({ remaining: 5 })).toBeUndefined()
    expect(remainingPercent({ usedPercent: 100 })).toBe(0)
    expect(remainingPercent({ usedPercent: 32.9 })).toBe(67.1)
    expect(quotaDuration(10080, true)).toBe('Weekly')
    expect(quotaDuration(300, true)).toBe('5h')
    expect(quotaCountdown(604800000, 0)).toBe('168:00:00')
    expect(quotaCountdown(61001, 1)).toBe('00:01:01')
    expect(quotaCountdown(0, 7)).toBe('00:00:00')
  })
  it('previews settled public text and paths without exposing reasoning, diffs or unconfirmed output', () => {
    const w = make()
    Object.assign(w.nodes[0], {
      status: 'completed',
      result: 'files ready',
      outputs: ['scene.unity', 'C:\\private\\asset.txt'],
      artifacts: [{ path: 'code.cs', kind: 'modified', diff: 'secret edit' }]
    })
    const handoff = handoffPreview(
      [
        { kind: 'user', text: 'build this' },
        { kind: 'assistant', text: 'draft answer', phase: 'stream' },
        { kind: 'assistant', text: 'public answer', reasoning: 'scratchpad', final: true }
      ],
      w
    )
    expect(handoff).toContain('files ready')
    expect(handoff).toContain('public answer')
    expect(handoff).toContain('scene.unity')
    expect(handoff).toContain('code.cs')
    expect(handoff).not.toMatch(/secret edit|draft answer|scratchpad|private/)
    const draft = draftHandoff({
      agent: 'pi',
      providerId: 'my-provider',
      model: 'chosen',
      task: 'run checks',
      context: handoff,
      permission: 'confirm'
    })
    expect(draft?.nodes[0]).toMatchObject({
      providerId: 'my-provider',
      model: 'chosen',
      permission: 'confirm'
    })
    expect(draft?.handoff).toBe(handoff)
    expect(draftHandoff({ agent: 'codex', task: 'check', context: '', model: '--args' })).toBeNull()
  })
  it('requires explicit review between steps and accepts a final review without reexecuting', async () => {
    const w = make()
    w.handoff = 'user-selected context'
    const a = new AgentWorkflowRunner(w, 'r', vi.fn())
    await a.run(
      input,
      async (step) => {
        expect(step.agents?.allowEdits).toBe(false)
        expect(step.task).toContain('user-selected context')
        a.connected()
        a.observe({ type: 'present', callId: 'out', turn: 1, files: [{ path: 'one.png' }] })
        a.observe({ type: 'final', text: 'passed' })
      },
      () => false
    )
    expect(w.status).toBe('paused')
    expect(w.reviewNodeId).toBe(w.nodes[0].id)
    expect(w.nodes[0].connectedAt).toBeGreaterThan(0)
    expect(w.nodes[1].attempt).toBe(0)
    expect(canStartWorkflow(w)).toBe(true)
    const b = new AgentWorkflowRunner(w, 'b', vi.fn())
    await b.run(
      input,
      async (step) => {
        expect(step.task).toContain('one.png')
        expect(step.task).toContain('passed')
        expect(step.task).not.toContain('user-selected context')
        b.observe({ type: 'final', text: 'verified' })
      },
      () => false
    )
    expect(w.reviewNodeId).toBe(w.nodes[1].id)
    expect(canStartWorkflow(w)).toBe(true)
    const stopped = stopWorkflow(w)
    expect(stopped.reviewNodeId).toBeUndefined()
    expect(stopped.nodes.map((node) => node.status)).toEqual(['completed', 'stopped'])
    expect(stopped.nodes[1].result).toBe('verified')
    expect(canStartWorkflow(stopped)).toBe(true)
    const noStep = vi.fn()
    await new AgentWorkflowRunner(w, 'c', vi.fn()).run(input, noStep, () => false)
    expect(noStep).not.toHaveBeenCalled()
    expect(w.status).toBe('completed')
    expect(w.reviewNodeId).toBeUndefined()
    const reopened = reopenWorkflow(w, w.nodes[0].id)!
    expect(reopened.status).toBe('draft')
    expect(reopened.nodes.map((n) => n.status)).toEqual(['pending', 'pending'])
    expect(reopened.nodes[0].attempt).toBe(1)
    expect(reopened.nodes[1].result).toBeUndefined()
    expect(w.nodes[1].result).toBe('verified')
    expect(canStartWorkflow(reopened)).toBe(true)
  })
  it('preserves completed external reports only for a retry in the same project with unchanged task', async () => {
    const w = make()
    w.status = 'failed'
    w.workspace = input.workspace
    const workers = [
      {
        id: 'a',
        title: 'A',
        task: 'scan A',
        result: 'ok',
        capacity: 2,
        status: 'completed' as const
      }
    ]
    w.nodes[0].workers = workers
    w.nodes[0].status = 'failed'
    expect(canStartWorkflow(w)).toBe(true)
    const retry = async (workspace?: string) => {
      const run = new AgentWorkflowRunner(structuredClone(w), 'x', vi.fn())
      const steps: HarnessRunInput[] = []
      await run.run(
        { ...input, workspace },
        async (step) => {
          steps.push(step)
          run.observe({ type: 'error', message: 'failed' })
        },
        () => false
      )
      return steps[0].workflowNode?.previousWorkers
    }
    expect(await retry(input.workspace)).toEqual(workers)
    expect(await retry('elsewhere')).toBeUndefined()
    expect(editWorkflowNode(w, w.nodes[0].id, { task: 'changed' })).toBe(true)
    expect(w.nodes[0].workers).toBeUndefined()
    expect(
      isAgentWorkflow({ ...w, nodes: [{ ...w.nodes[0], permission: 'allow-everything' }] })
    ).toBe(false)
  })
})
describe('Pi workflow access', () => {
  const calls = (governance: PiTurnGovernance, name: string) =>
    governance.beforeToolCall({
      assistantMessage: {} as never,
      toolCall: { type: 'toolCall', id: 'tool', name, arguments: {} },
      args: { path: 'sample.ts', content: 'data' },
      context: { messages: [] }
    })
  function config() {
    const approvalBroker = new PiApprovalBroker({ emitApproval: () => {} })
    const approval = vi.spyOn(approvalBroker, 'requestApproval').mockResolvedValue('reject')
    const options = {
      sessionId: 's',
      workspaceRoot: resolve('local-project'),
      mode: 'craft' as const,
      sandboxMode: 'danger-full-access' as const,
      allowedSkillTools: ['Write'],
      askUserBroker: new PiAskUserBroker({ emitQuestion: () => {} }),
      approvalBroker
    }
    return { options, approval }
  }
  it('does not allow a write in a read-only workflow even with full session permissions', async () => {
    const { options, approval } = config()
    const gov = new PiTurnGovernance({ ...options, workflowPermission: 'read-only' })
    for (const tool of ['write', 'edit', 'bash', 'unknown_tool'])
      expect((await calls(gov, tool))?.block).toBe(true)
    expect(await calls(gov, 'read')).toBeUndefined()
    expect(approval).not.toHaveBeenCalled()
  })
  it('prompts again for each write and respects rejection even for skill auto-approved tools', async () => {
    const { options, approval } = config()
    const gov = new PiTurnGovernance({ ...options, workflowPermission: 'confirm' })
    expect((await calls(gov, 'write'))?.block).toBe(true)
    approval.mockResolvedValueOnce('allow-once')
    expect(await calls(gov, 'write')).toBeUndefined()
    expect(approval).toHaveBeenCalledTimes(2)
  })
})
