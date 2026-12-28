import { describe, expect, it } from 'vitest'
import { canStartWorkflow, createAgentWorkflow, editWorkflowNode } from '@shared/agentWorkflow'
import {
  instantiateTemplate,
  readWorkflowTemplates,
  workflowTemplate,
  writeWorkflowTemplates,
  WORKFLOW_TEMPLATES_KEY
} from '@renderer/features/chat/workflowTemplates'

const definition = {
  title: 'Check and build',
  nodes: [
    { title: 'Inspect', task: 'Check assets', agent: 'pi', model: 'local' },
    {
      title: 'Build',
      task: 'Build once',
      agent: 'codex',
      model: 'x',
      swarm: true,
      maxSubagents: 16
    }
  ]
}

describe('local workflow templates', () => {
  it('keeps step settings but never saves workspace, history, file contents or runtime identifiers', () => {
    const workflow = createAgentWorkflow(definition)!
    const [first, second] = workflow.nodes
    expect(
      editWorkflowNode(workflow, first.id, {
        permission: 'read-only',
        providerId: 'local-provider',
        review: true,
        swarm: true
      })
    ).toBe(true)
    expect(editWorkflowNode(workflow, second.id, { permission: 'confirm', review: true })).toBe(
      true
    )
    workflow.workspace = 'private-workspace'
    workflow.handoff = 'private-context'
    workflow.status = 'completed'
    first.status = 'completed'
    first.startedAt = 20
    first.attempt = 2
    first.result = 'private-result'
    first.outputs = ['private-output.txt']
    first.workers = [{ id: 'temporary', title: 'child', status: 'completed', result: 'private' }]
    first.artifacts = [{ path: 'local.txt', kind: 'modified', diff: 'private-diff' }]
    const db = new Map<string, string>()
    writeWorkflowTemplates({ setItem: (key, value) => db.set(key, value) }, [workflow])
    const stored = db.get(WORKFLOW_TEMPLATES_KEY)!
    expect(stored).not.toContain('private')
    expect(stored).not.toContain(workflow.id)
    expect(stored).not.toContain(first.id)
    const items = readWorkflowTemplates({ getItem: (key) => db.get(key) ?? null })
    expect(JSON.parse(stored)).toEqual([
      {
        title: definition.title,
        nodes: [
          {
            ...definition.nodes[0],
            permission: 'read-only',
            providerId: 'local-provider',
            review: true,
            swarm: true
          },
          { ...definition.nodes[1], permission: 'confirm', review: true }
        ]
      }
    ])
    const firstDraft = instantiateTemplate(items[0])!
    const nextDraft = instantiateTemplate(items[0])!
    expect(canStartWorkflow(firstDraft)).toBe(true)
    expect(firstDraft.id).not.toBe(nextDraft.id)
    expect(firstDraft.nodes[0].id).not.toBe(nextDraft.nodes[0].id)
    expect(firstDraft.nodes[0]).toMatchObject({
      attempt: 0,
      status: 'pending',
      providerId: 'local-provider',
      permission: 'read-only',
      review: true
    })
    expect(firstDraft.nodes[1]).toMatchObject({ maxSubagents: 16, permission: 'confirm' })
    firstDraft.nodes[0].task = 'New task'
    expect(nextDraft.nodes[0].task).toBe('Check assets')
    expect(workflowTemplate(nextDraft, '  Copy  ').title).toBe('Copy')
  })

  it('validates saved permissions and routing fields again and ignores stale execution data', () => {
    const from = (patch: Record<string, unknown>) =>
      instantiateTemplate({
        ...definition,
        nodes: [{ ...definition.nodes[1], ...patch }]
      })
    expect(from({ permission: 'unrestricted' })).toBeNull()
    expect(from({ providerId: 'foreign-provider' })).toBeNull()
    expect(from({ review: 'yes' })).toBeNull()
    expect(from({ maxSubagents: 0 })).toBeNull()
    const node = from({ id: 'old', status: 'completed', outputs: ['old'], attempt: 6 })!.nodes[0]
    expect(node).toMatchObject({ status: 'pending', attempt: 0 })
    expect(node.id).not.toBe('old')
    expect(node.outputs).toBeUndefined()
  })

  it('filters broken entries and surfaces unavailable storage to the dialog', () => {
    expect(readWorkflowTemplates({ getItem: () => null })).toEqual([])
    const list = JSON.stringify([null, definition, definition, { nodes: [] }])
    expect(readWorkflowTemplates({ getItem: () => list })).toHaveLength(1)
    expect(() => readWorkflowTemplates({ getItem: () => '{' })).toThrow()
    expect(() =>
      writeWorkflowTemplates(
        {
          setItem: () => {
            throw new Error('full')
          }
        },
        []
      )
    ).toThrow('full')
  })
})
