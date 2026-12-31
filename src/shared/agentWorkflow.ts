import { externalIds, validAgentPlan, type AgentMember } from './agents'

export type WorkflowAgent = AgentMember['id']
export type WorkflowPermission = 'read-only' | 'confirm'
export type WorkflowAction =
  'start' | 'pause' | 'resume' | 'stop' | 'retry' | 'continueAnalysis' | 'acceptPartial'
// Persist reports separately from short status/error messages.
export const WORKFLOW_RESULT_CHARS = 128 * 1024
export interface WorkflowOperation {
  id: string
  name: string
  state: 'start' | 'done' | 'error'
  detail?: string
  output?: string
}
export interface WorkflowArtifact {
  path: string
  kind: 'created' | 'modified' | 'deleted'
  diff?: string
  truncated?: boolean
  binary?: boolean
}
export interface WorkflowWorker {
  id: string
  title: string
  status: 'queued' | 'running' | 'completed' | 'error' | 'stopped'
  activity?: string
  agent?: WorkflowAgent
  model?: string
  task?: string
  result?: string
  error?: string
  startedAt?: number
  finishedAt?: number
  connectedAt?: number
  capacity?: number
}

export interface WorkflowNode {
  id: string
  title: string
  task: string
  agent: WorkflowAgent
  model?: string
  providerId?: string
  permission?: WorkflowPermission
  review?: boolean
  artifacts?: WorkflowArtifact[]
  outputs?: string[]
  operations?: WorkflowOperation[]
  connectedAt?: number
  swarm?: boolean
  /** Optional ceiling on simultaneous children, excluding the lead. Unset lets the agent decide. */
  maxSubagents?: number
  workers?: WorkflowWorker[]
  status:
    'pending' | 'queued' | 'running' | 'waiting' | 'completed' | 'partial' | 'failed' | 'stopped'
  startedAt?: number
  finishedAt?: number
  activity?: string
  result?: string
  /** Kept on acceptance so the next agent can distinguish gaps from verified results. */
  partialReason?: string
  /** Project-relative read ranges for resuming this step. No source text. */
  inspectedSources?: string
  error?: string
  attempt: number
}

export interface AgentWorkflow {
  id: string
  title: string
  nodes: WorkflowNode[]
  status:
    'draft' | 'running' | 'pausing' | 'paused' | 'partial' | 'completed' | 'failed' | 'stopped'
  createdAt: number
  /** Text explicitly selected by the user in the handoff preview. Never part of templates. */
  handoff?: string
  reviewNodeId?: string
  /** Prevent a retry in a different project from reusing prior inspection results. */
  workspace?: string
}
export type WorkflowPatch = Partial<
  Pick<
    WorkflowNode,
    | 'title'
    | 'task'
    | 'agent'
    | 'model'
    | 'providerId'
    | 'swarm'
    | 'maxSubagents'
    | 'permission'
    | 'review'
  >
>
export type WorkflowControl = { sessionId: string; workflowId: string } & (
  { action: 'pause' } | { action: 'edit'; nodeId: string; patch: WorkflowPatch }
)

const shortText = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.length <= max &&
  value.trim().length > 0 &&
  !value.includes('\0')
const identifier = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{1,100}$/.test(value)
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

function validSelection(n: WorkflowPatch): boolean {
  if (n.permission !== undefined && !['read-only', 'confirm'].includes(n.permission)) return false
  if (n.review !== undefined && typeof n.review !== 'boolean') return false
  if (n.swarm !== undefined && typeof n.swarm !== 'boolean') return false
  if (
    n.maxSubagents !== undefined &&
    (!n.swarm || !Number.isSafeInteger(n.maxSubagents) || n.maxSubagents < 1)
  )
    return false
  if (n.model !== undefined && (!shortText(n.model, 128) || /[\r\n]/.test(n.model))) return false
  if (n.agent === 'pi')
    return n.providerId === undefined || (!!n.model && shortText(n.providerId, 160))
  return (
    !!n.agent &&
    externalIds.includes(n.agent) &&
    n.providerId === undefined &&
    validAgentPlan({ mode: 'single', members: [{ id: n.agent, model: n.model }] })
  )
}

/** A planner can describe work, never supply identifiers, execution state or access options. */
export function createAgentWorkflow(value: unknown): AgentWorkflow | null {
  if (
    !record(value) ||
    !shortText(value.title, 100) ||
    !Array.isArray(value.nodes) ||
    !value.nodes.length ||
    value.nodes.length > 24
  )
    return null
  const nodes: WorkflowNode[] = []
  for (const raw of value.nodes) {
    if (!record(raw) || !shortText(raw.title, 100) || !shortText(raw.task, 4000)) return null
    const node: WorkflowNode = {
      id: crypto.randomUUID(),
      title: raw.title.trim(),
      task: raw.task.trim(),
      agent: (raw.agent === undefined ? 'pi' : raw.agent) as WorkflowAgent,
      ...(raw.model !== undefined ? { model: raw.model as string } : {}),
      ...(raw.swarm !== undefined ? { swarm: raw.swarm as boolean } : {}),
      ...(raw.permission === 'read-only' ? { permission: 'read-only' as const } : {}),
      ...(raw.review === true ? { review: true } : {}),
      ...(raw.maxSubagents !== undefined ? { maxSubagents: raw.maxSubagents as number } : {}),
      attempt: 0,
      status: 'pending'
    }
    if (!validSelection(node)) return null
    nodes.push(node)
  }
  return {
    id: crypto.randomUUID(),
    title: value.title.trim(),
    nodes,
    status: 'draft',
    createdAt: Date.now()
  }
}

function validWorkers(value: WorkflowWorker[] | undefined): boolean {
  if (value === undefined) return true
  if (!Array.isArray(value)) return false
  const seen = new Set<string>()
  return value.every((worker) => {
    if (!worker || !shortText(worker.id, 160) || seen.has(worker.id)) return false
    seen.add(worker.id)
    return (
      shortText(worker.title, 160) &&
      (worker.agent === undefined || worker.agent === 'pi' || externalIds.includes(worker.agent)) &&
      (worker.model === undefined || shortText(worker.model, 128)) &&
      (worker.capacity === undefined ||
        (Number.isSafeInteger(worker.capacity) && worker.capacity > 0)) &&
      (worker.task === undefined || shortText(worker.task, 2000)) &&
      (worker.error === undefined || shortText(worker.error, 1000)) &&
      (worker.result === undefined ||
        (typeof worker.result === 'string' && worker.result.length <= 6000)) &&
      [worker.startedAt, worker.connectedAt, worker.finishedAt].every(
        (t) => t === undefined || Number.isFinite(t)
      ) &&
      ['queued', 'running', 'completed', 'error', 'stopped'].includes(worker.status) &&
      (worker.activity === undefined || shortText(worker.activity, 120))
    )
  })
}

export function isAgentWorkflow(value: unknown): value is AgentWorkflow {
  const w = value as AgentWorkflow
  if (
    !record(value) ||
    !identifier(w.id) ||
    !shortText(w.title, 100) ||
    (w.handoff !== undefined && !shortText(w.handoff, 16000)) ||
    (w.reviewNodeId !== undefined && !identifier(w.reviewNodeId)) ||
    (w.workspace !== undefined && !shortText(w.workspace, 4096)) ||
    !Number.isFinite(w.createdAt) ||
    ![
      'draft',
      'running',
      'pausing',
      'paused',
      'partial',
      'completed',
      'failed',
      'stopped'
    ].includes(w.status) ||
    !Array.isArray(w.nodes) ||
    w.nodes.length < 1 ||
    w.nodes.length > 24
  )
    return false
  const ids = new Set<string>()
  return w.nodes.every((n) => {
    if (!n || !identifier(n.id) || ids.has(n.id)) return false
    ids.add(n.id)
    return (
      shortText(n.title, 100) &&
      shortText(n.task, 4000) &&
      validSelection(n) &&
      validWorkers(n.workers) &&
      (n.operations === undefined ||
        (Array.isArray(n.operations) &&
          n.operations.length <= 48 &&
          n.operations.every(
            (op) =>
              op &&
              shortText(op.id, 240) &&
              shortText(op.name, 120) &&
              ['start', 'done', 'error'].includes(op.state) &&
              (op.detail === undefined || shortText(op.detail, 240)) &&
              (op.output === undefined || shortText(op.output, 640))
          ))) &&
      [
        'pending',
        'queued',
        'running',
        'waiting',
        'completed',
        'partial',
        'failed',
        'stopped'
      ].includes(n.status) &&
      Number.isSafeInteger(n.attempt) &&
      n.attempt >= 0 &&
      [n.startedAt, n.connectedAt, n.finishedAt].every(
        (t) => t === undefined || Number.isFinite(t)
      ) &&
      (n.outputs === undefined ||
        (Array.isArray(n.outputs) &&
          n.outputs.length <= 48 &&
          n.outputs.every((path) => shortText(path, 2048)))) &&
      (n.artifacts === undefined ||
        (Array.isArray(n.artifacts) &&
          n.artifacts.length <= 80 &&
          n.artifacts.every(
            (a) =>
              a &&
              shortText(a.path, 2048) &&
              ['created', 'modified', 'deleted'].includes(a.kind) &&
              (a.diff === undefined || (typeof a.diff === 'string' && a.diff.length <= 16000)) &&
              (a.truncated === undefined || typeof a.truncated === 'boolean') &&
              (a.binary === undefined || typeof a.binary === 'boolean')
          ))) &&
      (n.result === undefined ||
        (typeof n.result === 'string' && n.result.length <= WORKFLOW_RESULT_CHARS)) &&
      (n.partialReason === undefined || shortText(n.partialReason, 2000)) &&
      (n.inspectedSources === undefined || shortText(n.inspectedSources, 32_768)) &&
      (n.status !== 'partial' || (!!n.partialReason && !!n.result?.trim())) &&
      [n.activity, n.error].every(
        (s) => s === undefined || (typeof s === 'string' && s.length <= 8000)
      )
    )
  })
}

export function canStartWorkflow(value: unknown): value is AgentWorkflow {
  if (
    !isAgentWorkflow(value) ||
    !['draft', 'paused', 'partial', 'failed', 'stopped'].includes(value.status)
  )
    return false
  const first = value.nodes.findIndex((n) => n.status !== 'completed')
  if (first < 0)
    return (
      value.status === 'paused' &&
      !!(value.nodes.at(-1)?.review || value.nodes.at(-1)?.partialReason) &&
      value.reviewNodeId === value.nodes.at(-1)?.id
    )
  return (
    first >= 0 &&
    (value.status !== 'draft' || first === 0) &&
    (value.status === 'partial'
      ? value.nodes[first].status === 'partial'
      : ['pending', 'failed', 'stopped'].includes(value.nodes[first].status)) &&
    value.nodes.slice(first + 1).every((n) => n.status === 'pending')
  )
}

/** Only an explicit user decision may advance past an incomplete step. Prepare
 * the run on a copy so cancellation during preflight cannot lose the choice. */
export function acceptWorkflowPartial(workflow: AgentWorkflow): boolean {
  if (workflow.status !== 'partial' || !canStartWorkflow(workflow)) return false
  const node = workflow.nodes.find((n) => n.status === 'partial')!
  node.status = 'completed'
  workflow.status = 'paused'
  workflow.reviewNodeId = node.id
  return true
}

export function editWorkflowNode(
  workflow: AgentWorkflow,
  id: string,
  patch: WorkflowPatch
): boolean {
  const node = workflow.nodes.find((n) => n.id === id)
  if (
    !node ||
    !['pending', 'failed', 'stopped'].includes(node.status) ||
    !record(patch) ||
    Object.keys(patch).some(
      (k) =>
        ![
          'title',
          'task',
          'agent',
          'model',
          'providerId',
          'swarm',
          'maxSubagents',
          'permission',
          'review'
        ].includes(k)
    )
  )
    return false
  const next = {
    ...node,
    ...(patch.agent && patch.agent !== node.agent
      ? { model: undefined, providerId: undefined }
      : {}),
    ...patch
  }
  if ('swarm' in patch && !patch.swarm) next.maxSubagents = undefined
  if (!shortText(next.title, 100) || !shortText(next.task, 4000) || !validSelection(next))
    return false
  if (
    next.task !== node.task ||
    next.agent !== node.agent ||
    next.model !== node.model ||
    next.providerId !== node.providerId ||
    next.swarm !== node.swarm ||
    next.permission !== node.permission
  )
    next.workers = undefined
  Object.assign(node, next)
  return true
}

/** Reopen a step and invalidate dependent results. Files in the shared directory stay untouched. */
export function reopenWorkflow(workflow: AgentWorkflow, nodeId: string): AgentWorkflow | undefined {
  if (['running', 'pausing'].includes(workflow.status)) return
  const index = workflow.nodes.findIndex(
    (n) => n.id === nodeId && (n.status === 'completed' || n.status === 'partial')
  )
  if (index < 0) return
  const nodes = workflow.nodes.map((n, i) => {
    if (i < index) return n
    const {
      id,
      title,
      task,
      agent,
      model,
      providerId,
      permission,
      review,
      swarm,
      maxSubagents,
      attempt
    } = n
    return {
      id,
      title,
      task,
      agent,
      model,
      providerId,
      permission,
      review,
      swarm,
      maxSubagents,
      attempt,
      status: 'pending' as const
    }
  })
  return { ...workflow, nodes, reviewNodeId: undefined, status: index === 0 ? 'draft' : 'paused' }
}

export function settleWorkflowWorkers(workers: WorkflowWorker[]): WorkflowWorker[] {
  return workers.map((worker) =>
    worker.status === 'running' || worker.status === 'queued'
      ? { ...worker, status: 'stopped', activity: undefined }
      : worker
  )
}

export function stopWorkflow(workflow: AgentWorkflow): AgentWorkflow {
  return {
    ...workflow,
    status: 'stopped',
    reviewNodeId: undefined,
    nodes: workflow.nodes.map((n) =>
      n.id === workflow.reviewNodeId ||
      ['running', 'waiting', 'queued', 'partial'].includes(n.status)
        ? {
            ...n,
            status: 'stopped',
            finishedAt: n.finishedAt ?? Date.now(),
            activity: undefined,
            ...(n.workers ? { workers: settleWorkflowWorkers(n.workers) } : {})
          }
        : n
    )
  }
}
