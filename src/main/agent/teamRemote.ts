import { setTimeout as sleep } from 'node:timers/promises'
import {
  externalIds,
  validAgentPlan,
  type AgentCatalog,
  type AgentConnection,
  type AgentInfo,
  type AgentPlan
} from '@shared/agents'
import { defErrSimple, fail, formatBi } from '@shared/errors/appError'
import { sanitizeToolCardText } from '@shared/piToolCard'
import { validateRsiConfig, type RsiConfig } from '@shared/rsi'
import { publicProgress } from './agentProgress'
import type { TeamEvent } from './teamTasks'

export interface RemoteCredentials extends AgentConnection {
  serverId: string
}

const addressError = defErrSimple(
  'agents.address',
  '需要 HTTPS 服务地址和个人令牌，本机可用 HTTP。',
  'Use HTTPS and a personal token. HTTP is allowed on loopback only.'
)
const authError = defErrSimple(
  'agents.auth',
  '请重新连接所选 Agent 服务器，并检查账号和工程权限。',
  'Reconnect to the selected agent server and verify account and project access.'
)
const responseError = defErrSimple(
  'agents.response',
  '服务器响应无效，请到服务器控制台检查任务。',
  'Invalid response. Check the job in the server dashboard.'
)
const disconnected = defErrSimple(
  'agents.disconnected',
  '与 Agent 服务器的连接中断。任务可能仍在运行，请在控制台检查，避免重复提交。',
  'Lost connection. Check the server dashboard before submitting again. The task may still be running.'
)
const cancelling = defErrSimple(
  'agents.cancel',
  '无法确认远程任务已停止，请在服务器控制台检查。',
  'Remote cancellation was not confirmed. Check the server dashboard.'
)
const label = defErrSimple('agents.remoteJob', '远程任务', 'Remote job')
const paused = defErrSimple(
  'agents.remotePaused',
  '远程任务已暂停，请在服务器控制台继续。',
  'The remote task paused. Resume in the server dashboard.'
)

export function connection(input: AgentConnection): AgentConnection {
  let u: URL
  try {
    u = new URL(input.url)
  } catch {
    throw fail(addressError)
  }
  if (
    (u.protocol !== 'https:' &&
      !(u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== '/' ||
    !u.hostname ||
    typeof input.token !== 'string' ||
    !/^[\x21-\x7e]{16,4096}$/.test(input.token)
  )
    throw fail(addressError)
  return { url: u.origin, token: input.token }
}

async function api<T>(
  server: AgentConnection,
  route: string,
  body?: unknown,
  signal?: AbortSignal
): Promise<T> {
  const timeout = AbortSignal.timeout(15000)
  try {
    const response = await fetch(connection(server).url + '/api/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      redirect: 'error',
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + server.token,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout
    })
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      if ([401, 403, 404].includes(response.status)) throw fail(authError)
      throw new Error(formatBi(responseError) + ' (HTTP ' + response.status + ')')
    }
    const reader = response.body.getReader()
    const chunks: Buffer[] = []
    let size = 0
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > 8 * 1024 * 1024) {
        await reader.cancel()
        throw fail(responseError)
      }
      chunks.push(Buffer.from(part.value))
    }
    return JSON.parse(Buffer.concat(chunks).toString()) as T
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof TypeError || timeout.aborted) throw fail(disconnected)
    if (error instanceof SyntaxError) throw fail(responseError)
    throw error
  }
}

export async function readCatalog(
  server: RemoteCredentials
): Promise<NonNullable<AgentCatalog['remote']>> {
  const { projects, agents, allowEdits } = await api<{
    projects: string[]
    agents: AgentInfo[]
    allowEdits?: boolean
  }>(server, 'catalog')
  if (
    !Array.isArray(projects) ||
    !projects.every(
      (p) => typeof p === 'string' && /^[\w.-]{1,128}$/.test(p) && !/^\.+$/.test(p)
    ) ||
    !Array.isArray(agents) ||
    !agents.every(
      (a) =>
        a &&
        externalIds.includes(a.id) &&
        typeof a.available === 'boolean' &&
        (!a.transport || ['cli', 'acp'].includes(a.transport)) &&
        [a.version, a.detail].every((v) => v === undefined || typeof v === 'string')
    )
  )
    throw fail(responseError)
  return {
    url: server.url,
    serverId: server.serverId,
    projects,
    agents: agents.map(({ id, available, transport, version, detail }) => ({
      id,
      available,
      transport,
      version,
      detail
    })),
    allowEdits: allowEdits === true
  }
}
interface Job {
  id: string
  status: string
  events: { seq: number; event: TeamEvent }[]
  approval?: { id: string; question: string; detail: string }
  text?: string
  error?: string
}
export interface RemoteTask {
  plan: AgentPlan
  objective: string
  rsi?: RsiConfig
  event: (event: TeamEvent) => void
  approve: (question: string, detail: string, signal: AbortSignal) => Promise<boolean>
  signal: AbortSignal
  detaching: () => boolean
  bindSteering?: (send?: (text: string) => Promise<boolean>) => void
}

export async function runRemote(server: RemoteCredentials, task: RemoteTask): Promise<string> {
  const { plan, objective, rsi, event, approve, signal, detaching } = task
  if (
    !validAgentPlan(plan) ||
    !plan.remote ||
    plan.remote.serverId !== server.serverId ||
    (plan.mode === 'multi-rsi' ? !rsi || !validateRsiConfig(rsi) : rsi !== undefined)
  )
    throw fail(authError)
  const { remote, ...agents } = plan
  const catalog = await readCatalog(server)
  if (
    !catalog.projects.includes(remote.project) ||
    ((rsi?.allowEdits || agents.allowEdits) && !catalog.allowEdits) ||
    agents.members.some((m) => !catalog.agents.some((a) => a.id === m.id && a.available))
  )
    throw fail(authError)
  signal.throwIfAborted()
  // Don't break the POST mid-flight. Its id is needed to cancel an accepted job.
  const { id } = await api<{ id: string }>(server, 'jobs', {
    project: remote.project,
    task: objective,
    agents,
    rsi
  })
  if (typeof id !== 'string' || !/^[\w-]{1,96}$/.test(id)) throw fail(responseError)
  const path = 'jobs/' + id
  let after = 0
  let pending: { id: string; controller: AbortController; decision?: boolean } | undefined
  const prefix = formatBi(label) + ' ' + id
  event({ type: 'status', text: prefix })
  task.bindSteering?.(async (text) => {
    signal.throwIfAborted()
    const prior = pending
    const result = await api<{ ok?: boolean; steered?: boolean }>(
      server,
      path + '/steer',
      { text },
      signal
    )
    const accepted = result?.ok === true && result.steered === true
    if (accepted && prior && pending === prior) {
      prior.controller.abort()
      pending = undefined
    }
    return accepted
  })
  try {
    while (true) {
      signal.throwIfAborted()
      const job = await api<Job>(server, path + '?after=' + after, undefined, signal)
      if (job.id !== id || !Array.isArray(job.events)) throw fail(responseError)
      for (const item of job.events) {
        if (!Number.isSafeInteger(item.seq) || !item.event) throw fail(responseError)
        if (item.seq <= after) continue
        after = item.seq
        const e = item.event
        // Never re-broadcast arbitrary remote IPC fields or local file actions.
        if (e.type === 'status' && typeof e.text === 'string')
          event({ type: 'status', text: sanitizeToolCardText(e.text).slice(0, 400) })
        if (e.type === 'progress_note' && !signal.aborted) {
          const text = publicProgress(e.text)
          if (text) event({ type: 'progress_note', text })
        }
        if (
          e.type === 'tool' &&
          typeof e.name === 'string' &&
          typeof e.id === 'string' &&
          ['start', 'done', 'error'].includes(e.state)
        )
          event({
            type: 'tool',
            id: 'remote-' + e.id.slice(0, 160),
            name: sanitizeToolCardText(e.name).slice(0, 100),
            state: e.state,
            args:
              typeof e.args === 'string' ? sanitizeToolCardText(e.args).slice(0, 500) : undefined
          })
        if (
          e.type === 'progress' &&
          Number.isSafeInteger(e.progress?.round) &&
          typeof e.progress.stage === 'string'
        )
          event({
            type: 'status',
            text: prefix + ' · RSI ' + e.progress.round + ' · ' + e.progress.stage.slice(0, 30)
          })
        if (
          e.type === 'usage' &&
          Number.isSafeInteger(e.input) &&
          Number.isSafeInteger(e.output) &&
          typeof e.agent === 'string'
        )
          event({ type: 'usage', input: e.input, output: e.output, agent: e.agent.slice(0, 32) })
      }
      if (job.status === 'completed' && typeof job.text === 'string') return job.text
      if (job.status === 'paused')
        return [job.text, formatBi(paused), prefix].filter(Boolean).join('\n\n')
      if (job.status === 'failed' || job.status === 'cancelled')
        throw new Error(
          prefix + ' · ' + sanitizeToolCardText(String(job.error || job.status)).slice(0, 300)
        )
      if (!['running', 'queued'].includes(job.status)) throw fail(responseError)
      if (pending && pending.id !== job.approval?.id) {
        pending.controller.abort()
        pending = undefined
      }
      if (job.approval && !pending) {
        const a = job.approval
        if (
          typeof a.id !== 'string' ||
          typeof a.question !== 'string' ||
          typeof a.detail !== 'string' ||
          a.detail.length > 32000 ||
          !(rsi?.allowEdits || agents.allowEdits) ||
          !a.detail.startsWith('--- ') ||
          !a.detail.includes('\n+++ ')
        )
          throw fail(responseError)
        const approval = {
          id: a.id,
          controller: new AbortController(),
          decision: undefined as boolean | undefined
        }
        pending = approval
        const question = 'Agent · ' + remote.project + ' · ' + a.question.slice(0, 250)
        void approve(
          question,
          a.detail,
          AbortSignal.any([signal, approval.controller.signal])
        ).then(
          (decision) => {
            approval.decision = decision === true
          },
          () => {
            approval.decision = false
          }
        )
      }
      if (pending?.decision !== undefined) {
        await api(server, path + '/approval', { id: pending.id, allow: pending.decision }, signal)
        pending = undefined
      }
      await sleep(700, undefined, { signal })
    }
  } finally {
    task.bindSteering?.(undefined)
    pending?.controller.abort()
    if (signal.aborted && !detaching()) {
      try {
        await api(server, path + '/cancel', {})
      } catch {
        event({ type: 'status', text: prefix + ' · ' + formatBi(cancelling) })
      }
    }
  }
}
