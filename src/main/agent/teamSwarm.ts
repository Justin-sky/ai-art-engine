import { currentRequest } from './liveSteering'
import { randomUUID } from 'node:crypto'
import type { WorkflowWorker } from '@shared/agentWorkflow'
import type { AgentMember } from '@shared/agents'
import { defErrSimple, fail, formatBi } from '@shared/errors/appError'
import { sanitizeToolCardText, sanitizeToolLabelLine } from '@shared/piToolCard'
import { publicProgress } from './agentProgress'
import { publicPiText } from './piPublicText'
import { InvalidRsiResponse, type RsiQuery } from './rsiQuery'

export interface TeamSwarm {
  maxSubagents?: number
  previousWorkers?: WorkflowWorker[]
  onWorkers: (workers: WorkflowWorker[]) => void
}

interface Assignment {
  title: string
  task: string
}
interface Input extends TeamSwarm {
  objective: string
  member: AgentMember
  query: RsiQuery
  signal: AbortSignal
  cancel: AbortController
  delegate: (
    brief: string,
    activity: (tool?: string) => void,
    connected: (model?: string) => void
  ) => Promise<string>
}

const malformed = defErrSimple(
  'agents.swarmPlan',
  'Agent 返回的蜂群分工无效。请检查并行能力、子任务标题及任务内容。',
  'Invalid swarm plan. Check the reported capacity, titles and assignments.'
)
const tooLarge = defErrSimple(
  'agents.swarmSize',
  '蜂群分工消息过长，请缩短任务描述或缩小这一步的范围。',
  'The swarm plan is too long. Shorten the assignments or narrow this step.'
)
const noReport = defErrSimple(
  'agents.swarmReport',
  '未收到可用的子任务报告，请重试该步骤。',
  'No usable worker report was received. Retry this step.'
)

// Limit the planner's message, then share the lead's existing synthesis context
// among the actual reports. Neither value sets a worker or concurrency limit.
const planChars = 16_384
const handoffChars = 26_000

async function planAssignments({ objective, query }: Input) {
  const instructions = [
    'Plan independent, read-only assignments for this one workflow step. Do not solve it yet, run tools, or request any file actions.',
    'Return only {"capacity":integer,"tasks":[{"title":"short public label","task":"specific inspection and expected evidence"}]}.',
    'Estimate your own safe concurrency for this task and model before host limits. Use a conservative estimate if unsure. Each assignment starts a separate client with the same model and no further delegation.',
    'Use the fewest useful assignments. Avoid duplication, sequential dependencies, private details in labels and work outside the user objective. Use the user’s language. Return {"capacity":0,"tasks":[]} if the lead should work alone.',
    'Keep titles under 160 characters and assignments under 2000 characters. The plan must fit in ' +
      planChars +
      ' characters total.'
  ].join('\n')
  try {
    return await currentRequest(query.steering, () =>
      query('propose', instructions, { objective }, 4096)
    )
  } catch (error) {
    if (error instanceof InvalidRsiResponse) throw fail(malformed)
    throw error
  }
}

// A saved plan is untrusted. Reuse only the same validated assignment format,
// never worker-supplied model selection, permissions, file actions or process state.
function checkedPlan(plan: Record<string, unknown>) {
  const { capacity, tasks } = plan
  if (
    Object.keys(plan).some((k) => k !== 'capacity' && k !== 'tasks') ||
    !Array.isArray(tasks) ||
    typeof capacity !== 'number' ||
    !Number.isSafeInteger(capacity) ||
    capacity < (tasks.length ? 1 : 0)
  )
    throw fail(malformed)
  const assignments: Assignment[] = []
  const seen = new Set<string>()
  let size = JSON.stringify({ capacity, tasks: [] }).length
  let remaining = handoffChars - 2
  for (const item of tasks) {
    const title = publicProgress(item?.title)
    const task = typeof item?.task === 'string' ? item.task.trim() : ''
    if (
      !title ||
      title.length > 160 ||
      !task ||
      task.length > 2000 ||
      task.includes('\0') ||
      publicReport(task) !== task ||
      Object.keys(item).some((k) => k !== 'title' && k !== 'task') ||
      seen.has(task)
    )
      throw fail(malformed)
    size += JSON.stringify(item).length + 1
    if (size > planChars) throw fail(tooLarge)
    remaining -= JSON.stringify({ title, findings: '' }).length + 1
    seen.add(task)
    assignments.push({ title, task })
  }
  return {
    assignments,
    capacity,
    reportChars: Math.min(6000, Math.floor(remaining / (assignments.length || 1)))
  }
}

function publicReport(text: string) {
  return sanitizeToolCardText(publicPiText(text))
    .replace(/(https?:\/\/)(?:[^/\s@]+@)?([^?#\s"'<>]+)(?:[?#][^\s"'<>]*)?/gi, '$1$2')
    .replace(/\S*aiart-agent-[^\s"'<>]*/gi, '[…]')
    .replaceAll('\0', '')
    .trim()
}

// Preserve code points and count escaped quotes/newlines in the serialized report.
function reportExcerpt(text: string, limit: number): string {
  let end = 0
  for (const character of text) {
    limit -= JSON.stringify(character).length - 2
    if (limit < 1) return text.slice(0, end) + '…'
    end += character.length
  }
  return text
}

/** Claim one real assignment at a time. A reported limit never becomes an allocation size. */
export async function runTeamSwarm(input: Input) {
  const { objective, signal, cancel, delegate, onWorkers, maxSubagents, member } = input
  const previous = input.previousWorkers
  // Older chat snapshots have no assignments to resume.
  const resume =
    previous?.length && previous.some((w) => w.task !== undefined) ? previous : undefined
  const { assignments, capacity, reportChars } = checkedPlan(
    resume
      ? {
          capacity: resume[0].capacity ?? 1,
          tasks: resume.map(({ title, task }) => ({ title, task }))
        }
      : await planAssignments(input)
  )
  signal.throwIfAborted()
  const reports: { title: string; findings: string }[] = []
  const pending: number[] = []
  const ids = new Set<string>()
  const workers = assignments.map<WorkflowWorker>(({ title, task }, index) => {
    const prior = resume?.[index]
    const id = prior?.id ?? randomUUID()
    if (
      ids.has(id) ||
      !/^[\w-]{1,160}$/.test(id) ||
      (prior?.agent && prior.agent !== member.id) ||
      (member.model && prior?.model && prior.model !== member.model) ||
      (prior?.capacity !== undefined && prior.capacity !== capacity)
    )
      throw fail(malformed)
    ids.add(id)
    const worker: WorkflowWorker = {
      id,
      title,
      task,
      capacity,
      agent: member.id,
      model: member.model,
      status: 'queued'
    }
    if (prior?.status === 'completed' && prior.result) {
      const findings = reportExcerpt(publicReport(prior.result), reportChars)
      if (findings) {
        reports[index] = { title, findings }
        return {
          ...worker,
          status: 'completed',
          result: findings,
          model: prior.model ?? member.model,
          startedAt: prior.startedAt,
          connectedAt: prior.connectedAt,
          finishedAt: prior.finishedAt
        }
      }
    }
    pending.push(index)
    return worker
  })
  const publish = () => onWorkers(workers.map((worker) => ({ ...worker })))
  const parallel = Math.min(maxSubagents ?? Infinity, capacity, pending.length)
  let next = 0
  async function consume() {
    while (next < pending.length) {
      signal.throwIfAborted()
      const index = pending[next++]
      const worker = workers[index]
      const assignment = assignments[index]
      worker.status = 'running'
      worker.startedAt = Date.now()
      publish()
      try {
        const brief = [
          'You are a read-only worker. Complete only this independent assignment. Never delegate or edit. Return concise public findings, evidence and limitations for the lead. Omit secrets and private reasoning. If blocked, start the answer with WORKFLOW_BLOCKED: and a reason.',
          JSON.stringify({ objective, assignment })
        ].join('\n')
        const report = await delegate(
          brief,
          (tool) => {
            if (signal.aborted || worker.status !== 'running') return
            worker.activity = tool?.slice(0, 120)
            publish()
          },
          (model) => {
            if (signal.aborted || worker.status !== 'running' || worker.connectedAt !== undefined)
              return
            worker.connectedAt = Date.now()
            if (model) worker.model = model
            publish()
          }
        )
        signal.throwIfAborted()
        const visible = publicReport(report)
        if (!visible) throw fail(noReport)
        if (/^WORKFLOW_BLOCKED\s*:/i.test(visible))
          throw new Error(visible.replace(/^WORKFLOW_BLOCKED\s*:\s*/i, '') || formatBi(noReport))
        const findings = reportExcerpt(visible, reportChars)
        reports[index] = { title: assignment.title, findings }
        worker.result = findings
        worker.status = 'completed'
        worker.finishedAt = Date.now()
        delete worker.activity
        publish()
      } catch (error) {
        if (!signal.aborted) {
          worker.status = 'error'
          worker.finishedAt = Date.now()
          worker.error =
            (error instanceof Error &&
              sanitizeToolLabelLine(publicReport(error.message)).slice(0, 1000)) ||
            formatBi(noReport)
          // The parent workflow will also persist the reason on the failed node.
          cancel.abort(
            error instanceof Error && worker.error === error.message
              ? error
              : new Error(worker.error)
          )
        }
        throw signal.reason ?? error
      }
    }
  }
  publish()
  const lanes: Promise<void>[] = []
  for (let i = 0; i < parallel; i++) lanes.push(consume())
  try {
    await Promise.all(lanes)
    signal.throwIfAborted()
    return reports
  } catch (error) {
    cancel.abort(error)
    await Promise.allSettled(lanes)
    for (const worker of workers) {
      if (worker.status === 'running' || worker.status === 'queued') {
        worker.status = 'stopped'
        worker.finishedAt = Date.now()
      }
      delete worker.activity
    }
    publish()
    throw signal.reason ?? error
  }
}
