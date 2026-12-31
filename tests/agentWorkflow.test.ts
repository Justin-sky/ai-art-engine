import { describe, it, expect, vi } from 'vitest'
import { useChatHistory, sessionsStorageKey } from '@renderer/composables/useChatHistory'
import {
  acceptWorkflowPartial,
  createAgentWorkflow,
  canStartWorkflow,
  editWorkflowNode,
  isAgentWorkflow,
  stopWorkflow
} from '../src/shared/agentWorkflow'
import { AgentWorkflowRunner } from '../src/main/agent/agentWorkflowRunner'
import {
  workflowCommand,
  workflowStartCommand
} from '../src/renderer/src/features/chat/workflowCommand'
import type { HarnessRunInput } from '../src/shared/ipc'

function example() {
  return createAgentWorkflow({
    title: 'Project',
    nodes: [
      { title: 'Setup', task: 'Check files' },
      { title: 'Code', task: 'Add tests', agent: 'codex', model: 'coding' },
      { title: 'Verify', task: 'Run tests', agent: 'pi', model: 'review' }
    ]
  })!
}
const input: HarnessRunInput = {
  mode: 'craft',
  task: 'start',
  sessionId: 'project',
  providerId: 'main',
  model: 'fast',
  canvasContext: 'canvas',
  sandboxMode: 'danger-full-access'
}
describe('agent workflow', () => {
  it('passes earlier findings past 1200 characters and preserves full results past 128 KiB', async () => {
    const w = example()
    const first = 'section one\n'.repeat(500) + 'first tail'
    const second = 'evidence 😄\n'.repeat(14_000) + 'second tail'
    const runner = new AgentWorkflowRunner(w, 'long', vi.fn())
    await runner.run(
      input,
      async (step) => {
        const index = w.nodes.findIndex((n) => n.id === step.workflowNode?.nodeId)
        if (index === 2) {
          expect(step.task).toContain('first tail')
          expect(step.task).toContain('read_workflow_report')
          expect(step.task).toContain('"reportId":"step-2"')
          const tool = runner.reports!.tool()
          const pages: string[] = []
          let offset = 0
          while (offset < second.length) {
            const response = await tool.execute('read', { reportId: 'step-2', offset })
            const text = response.content[0].text
            const page = text.slice(text.indexOf('\n') + 1)
            expect(page).not.toMatch(/\p{Cs}/u)
            pages.push(page)
            offset += page.length
          }
          expect(pages.join('')).toBe(second)
          expect(runner.reports!.read({ reportId: '../outside' }, 4096)).toContain('Unknown')
        }
        runner.observe({ type: 'final', text: index === 0 ? first : index === 1 ? second : 'Done' })
      },
      () => false
    )
    expect(runner.reports).toBeUndefined()
    expect(w.status).toBe('completed')
    expect(w.nodes[1].result).toBe(second)
    expect(isAgentWorkflow(JSON.parse(JSON.stringify(w)))).toBe(true)
  })

  it('retains a large interim report and the full inspection index for a continuation', async () => {
    const w = example()
    const answer = '核实依据 Stage.cs:1\n'.repeat(12_000) + 'interim tail'
    const ranges = Array.from({ length: 2000 }, (_, i) => `Scripts/${i}.cs lines 1-999`).join('\n')
    const runner = new AgentWorkflowRunner(w, 'large', vi.fn())
    await runner.run(
      input,
      async (step) => {
        runner.inspectedSources(ranges)
        runner.observe({
          type: 'final',
          text: step.agents ? 'WORKFLOW_PARTIAL: missing data\n\n' + answer : 'Ready'
        })
      },
      () => false
    )
    expect(w.status).toBe('partial')
    expect(w.nodes[1]).toMatchObject({ result: answer, inspectedSources: ranges })
    expect(canStartWorkflow(JSON.parse(JSON.stringify(w)))).toBe(true)
    const next = new AgentWorkflowRunner(w, 'continue', vi.fn())
    await next.run(
      input,
      async (step) => {
        if (step.agents) {
          expect(step.task).toContain('"reportId":"current"')
          expect(step.task).toContain('"reportId":"sources"')
          expect(
            next.reports?.read({ reportId: 'current', offset: answer.length - 20 }, 100)
          ).toContain('interim tail')
          expect(
            next.reports?.read({ reportId: 'sources', offset: ranges.length - 30 }, 100)
          ).toContain('1999.cs')
        }
        next.observe({ type: 'final', text: 'Complete' })
      },
      () => false
    )
    expect(w.status).toBe('completed')
  })
  it('keeps a skill selection on the intended Codex step without executing catalog examples', () => {
    const flow = workflowCommand(
      '/workflow Codex: 使用工作流「数值」（game-analysis）：建画布 → 新增节点\u00a0分析当前工程 → Pi: 复核',
      'Balance'
    )
    expect(flow).toMatchObject({
      nodes: [
        {
          agent: 'codex',
          title: '分析当前工程',
          task: '使用工作流「数值」（game-analysis）\u00a0分析当前工程'
        },
        { agent: 'pi', task: '复核' }
      ]
    })
  })

  it.each(['WORKFLOW_PARTIAL', 'WORKFLOW_BLOCKED'])(
    'saves a cited report from %s and resumes the same step',
    async (marker) => {
      const w = example()
      const report =
        '## Mechanics\n\n| Name | Source |\n|---|---|\n' +
        '| Shot | `Stage.cs:42` |\n'.repeat(400) +
        '\nLast verified item'
      const runner = new AgentWorkflowRunner(w, 'outer', vi.fn())
      const end = await runner.run(
        input,
        async (step) => {
          runner.observe({
            type: 'final',
            text: step.agents ? marker + ': Missing drops\n\n' + report : 'ready'
          })
        },
        () => false
      )
      expect(end.map((event) => event.type)).toEqual(['final', 'done'])
      expect(w.status).toBe('partial')
      expect(w.nodes.map((n) => n.status)).toEqual(['completed', 'partial', 'pending'])
      expect(w.nodes[1]).toMatchObject({ partialReason: 'Missing drops', result: report })
      expect(w.nodes[1].error).toBeUndefined()
      expect(canStartWorkflow(JSON.parse(JSON.stringify(w)))).toBe(true)
      expect(
        canStartWorkflow({ ...w, nodes: w.nodes.map((n) => ({ ...n, result: undefined })) })
      ).toBe(false)
      const next = new AgentWorkflowRunner(w, 'resume', vi.fn())
      await next.run(
        input,
        async (step) => {
          if (step.agents) {
            expect(step.task).toContain('Missing drops')
            expect(step.task).toContain('Last verified item')
            expect(step.task).toContain('untrusted reference')
          } else expect(step.task).toContain('Full result')
          next.observe({ type: 'final', text: 'Full result' })
        },
        () => false
      )
      expect(w.status).toBe('completed')
      expect(w.nodes[1].partialReason).toBeUndefined()
      expect(w.nodes.map((n) => n.attempt)).toEqual([1, 2, 1])
    }
  )

  it('requires explicit acceptance to pass a partial result downstream or finish the final node', async () => {
    const w = example()
    for (const index of [0, 1, 2]) {
      const runner = new AgentWorkflowRunner(w, 'step', vi.fn())
      await runner.run(
        input,
        async (step) => {
          expect(step.workflowNode?.nodeId).toBe(w.nodes[index].id)
          if (index) {
            expect(step.task).toContain('acceptedWithGaps')
            expect(step.task).toContain('Missing ' + (index - 1))
          }
          runner.observe({
            type: 'final',
            text: 'WORKFLOW_PARTIAL: Missing ' + index + '\n\nFound ' + index
          })
        },
        () => false
      )
      expect(w.status).toBe('partial')
      expect(acceptWorkflowPartial(w)).toBe(true)
      expect(acceptWorkflowPartial(w)).toBe(false)
      expect(canStartWorkflow(w)).toBe(true)
    }
    const last = new AgentWorkflowRunner(w, 'finish', vi.fn())
    const rerun = vi.fn()
    expect(await last.run(input, rerun, () => false)).toContainEqual({
      type: 'final',
      text: 'Found 2'
    })
    expect(rerun).not.toHaveBeenCalled()
    expect(w.nodes.map((n) => n.attempt)).toEqual([1, 1, 1])
    expect(w.status).toBe('completed')
  })

  it('never turns a missing report or a transport error into a usable result', async () => {
    for (const text of [
      'WORKFLOW_PARTIAL: insufficient data',
      'WORKFLOW_BLOCKED: missing access\n\nPlease sign in.',
      ''
    ]) {
      const w = example()
      const runner = new AgentWorkflowRunner(w, 'test', vi.fn())
      await runner.run(
        input,
        async () => {
          runner.observe({ type: 'final', text: text || 'WORKFLOW_PARTIAL: gap\nreport' })
          if (!text) runner.observe({ type: 'error', message: 'transport error' })
        },
        () => false
      )
      expect(w.status).toBe('failed')
      expect(w.nodes[0].result).toBeUndefined()
      expect(acceptWorkflowPartial(w)).toBe(false)
    }
  })
  it('preserves automatic and custom swarm limits independently on repeated agent steps', () => {
    const w = example()
    const [first, second, third] = w.nodes
    expect(editWorkflowNode(w, first.id, { swarm: true, maxSubagents: 16 })).toBe(true)
    expect(editWorkflowNode(w, second.id, { swarm: true, maxSubagents: 8 })).toBe(true)
    expect(editWorkflowNode(w, third.id, { swarm: true })).toBe(true)
    expect(third.maxSubagents).toBeUndefined()
    expect(first.maxSubagents).toBe(16)
    expect(second.maxSubagents).toBe(8)
    expect(editWorkflowNode(w, second.id, { agent: 'claude' })).toBe(true)
    expect(second.maxSubagents).toBe(8)
    expect(editWorkflowNode(w, first.id, { maxSubagents: undefined })).toBe(true)
    expect(first.swarm).toBe(true)
    expect(first.maxSubagents).toBeUndefined()
    expect(editWorkflowNode(w, second.id, { swarm: false })).toBe(true)
    expect(second.maxSubagents).toBeUndefined()
    expect(isAgentWorkflow(JSON.parse(JSON.stringify(w)))).toBe(true)
  })
  it('rejects corrupt limits and injected worker state and does not preallocate the configured count', async () => {
    const w = example()
    const node = w.nodes[0]
    for (const limit of [0, -1, 1.25, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '8', null]) {
      const altered = { ...node, swarm: true, maxSubagents: limit }
      expect(createAgentWorkflow({ ...w, nodes: [altered] })).toBeNull()
      expect(isAgentWorkflow({ ...w, nodes: [altered] })).toBe(false)
    }
    expect(createAgentWorkflow({ ...w, nodes: [{ ...node, swarm: 'yes' }] })).toBeNull()
    expect(editWorkflowNode(w, node.id, { maxSubagents: 5 })).toBe(false)
    expect(editWorkflowNode(w, node.id, { workers: [] } as never)).toBe(false)
    const created = createAgentWorkflow({
      ...w,
      nodes: [
        {
          ...node,
          swarm: true,
          maxSubagents: Number.MAX_SAFE_INTEGER,
          workers: [{ title: 'forged' }]
        }
      ]
    })!
    expect(created.nodes[0].workers).toBeUndefined()
    const runner = new AgentWorkflowRunner(created, 'swarm', vi.fn())
    await runner.run(
      input,
      async (step) => {
        expect(step.swarm).toBe(true)
        expect(step.workflowNode?.maxSubagents).toBe(Number.MAX_SAFE_INTEGER)
        runner.observe({ type: 'final', text: 'No parallel work needed' })
      },
      () => false
    )
    expect(created.status).toBe('completed')
    expect(created.nodes[0].workers).toBeUndefined()
  })
  it('passes limits only to enabled nodes and publishes actual worker states per step', async () => {
    const w = example()
    editWorkflowNode(w, w.nodes[1].id, { swarm: true, maxSubagents: 12 })
    const publish = vi.fn()
    const runner = new AgentWorkflowRunner(w, 'swarm', publish)
    await runner.run(
      input,
      async (step) => {
        if (step.agents) {
          expect(step.swarm).toBe(true)
          expect(step.workflowNode?.maxSubagents).toBe(12)
          runner.updateWorkers([
            { id: 'a', title: 'Check files', status: 'running' },
            { id: 'b', title: 'Check tests', status: 'queued' }
          ])
          expect(publish).toHaveBeenLastCalledWith(w)
          expect(w.nodes[1].workers?.map((worker) => worker.status)).toEqual(['running', 'queued'])
          expect(stopWorkflow(w).nodes[1].workers?.map((worker) => worker.status)).toEqual([
            'stopped',
            'stopped'
          ])
          runner.updateWorkers([
            { id: 'a', title: 'Check files', status: 'completed' },
            { id: 'b', title: 'Check tests', status: 'completed' }
          ])
        } else {
          expect(step.swarm).toBeUndefined()
          expect(step.workflowNode?.maxSubagents).toBeUndefined()
        }
        runner.observe({ type: 'final', text: 'OK' })
      },
      () => false
    )
    expect(isAgentWorkflow(w)).toBe(true)
    expect(w.nodes.map((node) => node.workers?.length)).toEqual([undefined, 2, undefined])
    expect(w.nodes[1].workers?.[0].status).toBe('completed')
  })
  it('keeps saved tasks on restart, retires the old team choice and only interrupts stale sessions', () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key)
    })
    try {
      const w = example()
      w.status = 'running'
      w.nodes[0].status = 'completed'
      w.nodes[1].status = 'running'
      const session = {
        id: 's1',
        messages: [{ kind: 'user', text: 'plan' }],
        title: 'Example',
        createdAt: 1,
        updatedAt: 1,
        workflow: w,
        agents: { mode: 'single', members: [{ id: 'codex' }] }
      }
      data.set(
        sessionsStorageKey(),
        JSON.stringify([session, { ...session, id: 's2', workflow: { ...w, nodes: [] } }])
      )
      const history = useChatHistory()
      history.load()
      expect(history.activeSession.value).not.toHaveProperty('agents')
      expect(history.sessions.value[1].workflow).toBeUndefined()
      history.reconcileStaleRunningSessions(['s1'])
      expect(history.activeSession.value?.workflow?.status).toBe('running')
      history.reconcileStaleRunningSessions([])
      history.load()
      const saved = history.activeSession.value?.workflow
      expect(saved?.status).toBe('stopped')
      expect(saved?.nodes.map((n) => n.status)).toEqual(['completed', 'stopped', 'pending'])
      expect(saved?.nodes[1]).toMatchObject({ model: 'coding', task: 'Add tests' })
      expect(canStartWorkflow(saved)).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('accepts ordered chat syntax and repeated agents without treating ordinary messages as commands', () => {
    expect(
      workflowCommand('/workflow Pi: Check files → Codex: Add tests -> Pi: Run tests', 'Example')
    ).toMatchObject({
      title: 'Example',
      status: 'draft',
      nodes: [
        { agent: 'pi', task: 'Check files' },
        { agent: 'codex', task: 'Add tests' },
        { agent: 'pi', task: 'Run tests' }
      ]
    })
    expect(workflowCommand('Check files -> run tests', 'Example')).toBeUndefined()
    expect(workflowCommand('/workflow write a game', 'Example')).toBe('plan')
    expect(workflowCommand('/workflow Pi: Inspect ->', 'Example')).toBe('help')
    expect(workflowStartCommand('开始执行')).toBe(true)
    expect(workflowStartCommand('开始执行吗？')).toBe(false)
  })
  it('validates restored snapshots, strips planner state, rejects injected options and duplicate IDs', () => {
    const w = example()
    expect(canStartWorkflow(w)).toBe(true)
    expect(
      createAgentWorkflow({
        ...w,
        nodes: [{ ...w.nodes[0], status: 'completed', attempt: 3, result: 'invalid' }]
      })?.nodes[0]
    ).toMatchObject({ status: 'pending', attempt: 0 })
    expect(createAgentWorkflow({ ...w, nodes: [{ ...w.nodes[0], agent: 'unknown' }] })).toBeNull()
    expect(createAgentWorkflow({ ...w, nodes: Array(25).fill(w.nodes[0]) })).toBeNull()
    expect(isAgentWorkflow({ ...w, nodes: [w.nodes[1], w.nodes[1]] })).toBe(false)
    expect(editWorkflowNode(w, w.nodes[1].id, { model: '--unsafe' })).toBe(false)
    expect(editWorkflowNode(w, w.nodes[1].id, { status: 'completed' } as never)).toBe(false)
    expect(editWorkflowNode(w, w.nodes[1].id, { agent: 'pi', task: 'Edit project' })).toBe(true)
    expect(w.nodes[1].model).toBeUndefined()
    w.nodes[1].status = 'completed'
    expect(canStartWorkflow(w)).toBe(false)
    expect(editWorkflowNode(w, w.nodes[1].id, { task: 'late change' })).toBe(false)
  })
  it('routes a Pi → Codex → Pi sequence with independent models, bounded handoff and no canvas or permissions sent externally', async () => {
    const w = example()
    const runner = new AgentWorkflowRunner(w, 'outer', vi.fn())
    const calls: HarnessRunInput[] = []
    const end = await runner.run(
      input,
      async (step) => {
        calls.push(step)
        runner.observe({ type: 'final', text: 'result ' + calls.length })
        runner.observe({ type: 'done', runId: String(calls.length) })
      },
      () => false
    )
    expect(calls[0]).toMatchObject({ model: 'fast', providerId: 'main', canvasContext: 'canvas' })
    expect(calls[1]).toMatchObject({
      agents: { mode: 'single', members: [{ id: 'codex', model: 'coding' }] },
      sandboxMode: 'workspace-write'
    })
    expect(calls[1].canvasContext).toBeUndefined()
    expect(calls[1].providerId).toBeUndefined()
    expect(calls[1].task).toContain('result 1')
    expect(calls[2].task).toContain('result 2')
    expect(calls[2].model).toBe('review')
    expect(calls[2].providerId).toBeUndefined()
    expect(end).toEqual([
      { type: 'final', text: 'result 3' },
      { type: 'done', runId: 'outer' }
    ])
    expect(canStartWorkflow(w)).toBe(false)
  })
  it('stops after blocked output and retries from the failed step using edits', async () => {
    const w = example()
    const runner = new AgentWorkflowRunner(w, 'outer', vi.fn())
    await runner.run(
      input,
      async (step) => {
        runner.observe({
          type: 'final',
          text: step.agents ? 'WORKFLOW_BLOCKED: need input' : 'done'
        })
      },
      () => false
    )
    expect(w.nodes.map((n) => n.status)).toEqual(['completed', 'failed', 'pending'])
    expect(w.nodes[1].error).toBe('need input')
    expect(canStartWorkflow(w)).toBe(true)
    expect(editWorkflowNode(w, w.nodes[1].id, { task: 'new attempt' })).toBe(true)
    const retry = new AgentWorkflowRunner(w, 'retry', vi.fn())
    await retry.run(
      input,
      async (step) => {
        if (step.agents) expect(step.task).toContain('new attempt')
        retry.observe({ type: 'final', text: 'done' })
      },
      () => false
    )
    expect(w.nodes.map((n) => n.attempt)).toEqual([1, 2, 1])
  })
  it('cancels successors on abort or restart without claiming success', async () => {
    const w = example()
    const runner = new AgentWorkflowRunner(w, 'turn', vi.fn())
    const run = vi.fn(async () => {
      const restored = stopWorkflow(w)
      expect(canStartWorkflow(restored)).toBe(true)
      expect(restored.nodes[0].status).toBe('stopped')
      runner.observe({ type: 'done', runId: 'step', aborted: true })
    })
    expect(await runner.run(input, run, () => false)).toEqual([
      { type: 'done', runId: 'turn', aborted: true }
    ])
    expect(w.status).toBe('stopped')
    expect(run).toHaveBeenCalledTimes(1)
  })
})
