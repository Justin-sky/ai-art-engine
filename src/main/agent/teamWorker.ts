/** One job per worker. Stdout carries only the line-delimited job protocol. */
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { isAbsolute } from 'node:path'
import { validAgentPlan, type AgentPlan } from '@shared/agents'
import { validateRsiConfig, type RsiConfig, type RsiBudget } from '@shared/rsi'
import { sanitizeToolCardText } from '@shared/piToolCard'
import { reviewPages } from '@shared/reviewPages'
import { defErr, formatBi } from '@shared/errors/appError'
import { LiveSteering } from './liveSteering'
import { clearRsiRun, runRsiLoop } from './rsiLoop'
import { prepareTeam, runTeamTask, type TeamEvent, type Usage } from './teamTasks'

interface Start {
  id: string
  workspace: string
  home: string
  agents: AgentPlan
  task: string
  rsi?: RsiConfig
  budget?: RsiBudget
  resume?: boolean
  progressNotes?: boolean
  liveSteering?: boolean
}

const send = (message: object) => process.stdout.write(JSON.stringify(message) + '\n')
const controller = new AbortController()
let steering: LiveSteering | undefined
let pending: { id: string; answer: (allow: boolean) => void } | undefined

const part = defErr(
  'agents.approvalPart',
  ({ index, total, continued }: { index: number; total: number; continued: boolean }) =>
    `第 ${index} / ${total} 批${continued ? '（接上批同一行）' : ''}，全部批准后才会统一写入。`,
  ({ index, total, continued }) =>
    `Part ${index} of ${total}${continued ? ' (line continued)' : ''}. All parts must be approved before any write.`
)

// The remote protocol accepts one pending approval at a time. Leave room in
// each frame for the repeated path and hunk label, even on older servers.
async function approve(question: string, detail: string, signal: AbortSignal): Promise<boolean> {
  const pages = reviewPages(detail)
  for (const [i, page] of pages.entries()) {
    const label =
      pages.length === 1
        ? question
        : question +
          ' ' +
          formatBi(part, { index: i + 1, total: pages.length, continued: !!page.continued })
    if (!(await ask(label, page.context + page.continued + page.changes, signal))) return false
  }
  return true
}

function ask(question: string, detail: string, signal: AbortSignal): Promise<boolean> {
  signal.throwIfAborted()
  if (pending) throw new Error('Outstanding approval')
  const id = randomUUID()
  return new Promise((resolve) => {
    const cancel = () => answer(false)
    function answer(allow: boolean) {
      signal.removeEventListener('abort', cancel)
      pending = undefined
      resolve(allow)
    }
    pending = { id, answer }
    signal.addEventListener('abort', cancel, { once: true })
    send({ type: 'approval', id, question, detail })
  })
}

async function run(job: Start) {
  const { agents: plan, workspace, home, task: objective, id, rsi } = job
  if (
    !validAgentPlan(plan) ||
    plan.remote ||
    plan.members.some((m) => m.id === 'pi') ||
    typeof objective !== 'string' ||
    !objective.trim() ||
    !isAbsolute(workspace) ||
    !isAbsolute(home) ||
    typeof id !== 'string' ||
    !/^[\w-]{1,96}$/.test(id) ||
    (plan.mode === 'multi-rsi'
      ? !rsi || !validateRsiConfig(rsi)
      : rsi !== undefined || job.resume || job.budget)
  )
    throw new Error('Invalid job')
  const usage: Usage = { input: 0, output: 0 }
  function event(e: TeamEvent) {
    // Older servers reject unknown worker frames. Only send explicitly negotiated events.
    if (e.type === 'progress_note' && job.progressNotes !== true) return
    if (e.type === 'usage') {
      usage.input += e.input
      usage.output += e.output
      if (e.usd !== undefined) usage.usd = (usage.usd ?? 0) + e.usd
    }
    send({ type: 'event', event: e })
  }
  if (job.liveSteering === true) {
    steering = new LiveSteering()
    send({ type: 'steering-ready' })
  }
  const context = {
    plan,
    steering,
    workspace,
    objective,
    approve,
    event,
    signal: controller.signal,
    prices: rsi
  }
  if (!rsi) {
    const text = await runTeamTask(context)
    controller.signal.throwIfAborted()
    send({ type: 'result', text, usage })
    return
  }
  const team = await prepareTeam(context)
  const { text, progress } = await runRsiLoop({
    ...context,
    ...team,
    home,
    id,
    config: rsi,
    budget: job.budget,
    resume: job.resume === true,
    progress: (p) => event({ type: 'progress', progress: { ...p, history: p.history.slice(-16) } }),
    note: (text) => event({ type: 'progress_note', text }),
    tool: (t) => event({ type: 'tool', ...t })
  })
  const paused = !!progress.budget
  if (!paused) clearRsiRun(home, id)
  send({ type: 'result', text, paused, usage })
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
let started = false,
  finished = false
const abort = () => controller.abort()
process.on('SIGTERM', abort)
process.on('SIGINT', abort)
lines.on('close', () => {
  if (!finished) abort()
})
lines.on('line', (line) => {
  if (finished) return
  let message
  try {
    message = JSON.parse(line)
  } catch {
    abort()
    return
  }
  if (!started && message?.type === 'start') {
    started = true
    void run(message)
      .catch((e) => {
        send({
          type: 'error',
          error: sanitizeToolCardText(e instanceof Error ? e.message : 'Worker failed').slice(
            0,
            500
          )
        })
        process.exitCode = 1
      })
      .finally(() => {
        finished = true
        lines.close()
        process.stdin.pause()
      })
  } else if (message?.type === 'steer' && steering && typeof message.id === 'string') {
    const ok =
      !controller.signal.aborted &&
      typeof message.text === 'string' &&
      message.text.length <= 32000 &&
      !message.text.includes('\0') &&
      steering.receive(message.text)
    send({ type: 'steered', id: message.id, ok })
  } else if (message?.type === 'approval' && pending && pending.id === message.id)
    pending.answer(message.allow === true)
  else if (message?.type === 'cancel') abort()
})
