import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  accountAgentIds,
  type AccountAgentId,
  type AgentAccountStatus,
  type AgentQuotaWindow
} from '../../shared/agentAccountStatus'
import { sanitizeToolCardText } from '../../shared/piToolCard'
import { listAgentModels } from './agentModelCatalog'
import { prepareAccountProbe, terminate } from './externalTransportProcess'

type Row = Record<string, unknown>
const row = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(row) : [])
const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const percent = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 100
function isoReset(value: unknown): number | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return
  const timestamp = Date.parse(value)
  return timestamp > 0 ? timestamp : undefined
}

function label(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const text = value.trim()
  if (/^[\p{L}\p{N}][\p{L}\p{N} _./+()-]{0,63}$/u.test(text) && sanitizeToolCardText(text) === text)
    return text
  return undefined
}

function addModels(status: AgentAccountStatus, models: Row[]) {
  const ids = new Set(status.models)
  for (const m of models) {
    if (ids.size >= 512) break
    const id = m.modelId ?? m.model ?? m.id
    if (
      !m.hidden &&
      typeof id === 'string' &&
      id !== 'default' &&
      /^\w[\w./:@+-]{0,127}$/.test(id) &&
      !id.includes('://') &&
      !id.split('/').includes('..') &&
      sanitizeToolCardText(id) === id
    )
      ids.add(id)
  }
  status.models = [...ids]
}

// Only use the windows reported by the server. A lone weekly limit is valid.
function codexLimits(status: AgentAccountStatus, response: Row) {
  const buckets = Object.entries(row(response.rateLimitsByLimitId))
  if (!buckets.length) buckets.push(['codex', response.rateLimits])
  for (const [id, value] of buckets) {
    const limits = row(value)
    const group = label(limits.limitName) ?? label(limits.limitId) ?? label(id)
    for (const window of [row(limits.primary), row(limits.secondary)]) {
      const { usedPercent, windowDurationMins, resetsAt } = window
      if (!percent(usedPercent)) continue
      status.windows.push({
        group,
        usedPercent,
        ...(positive(windowDurationMins) && { windowMinutes: windowDurationMins }),
        ...(positive(resetsAt) && resetsAt < 8_640_000_000_000 && { resetsAt: resetsAt * 1000 })
      })
    }
  }
  if (status.windows.length) status.quota = 'available'
}

/** Request metadata only. Never open a thread or opt in to a token refresh. */
function codexRpc(status: AgentAccountStatus, send: (message: Row) => void) {
  const pending = new Map<number, (result: Row) => void>()
  let serial = 0
  function request(method: string, params: Row | undefined, receive: (result: Row) => void) {
    pending.set(++serial, receive)
    send({ id: serial, method, params })
  }
  const cursors = new Set<string>()
  function models(cursor?: string) {
    request('model/list', { includeHidden: false, limit: 100, cursor }, (result) => {
      addModels(status, rows(result.data))
      const next = result.nextCursor
      if (typeof next === 'string' && next && !cursors.has(next) && cursors.size < 5) {
        cursors.add(next)
        models(next)
      }
    })
  }
  return {
    start() {
      request(
        'initialize',
        {
          clientInfo: { name: 'ai_art_engine', title: 'AI Art Engine', version: '1.0.0' }
        },
        () => {
          send({ method: 'initialized', params: {} })
          request('account/read', { refreshToken: false }, (result) => {
            const account = row(result.account)
            if (account.type === 'chatgpt') {
              status.auth = 'signed-in'
              status.plan = label(account.planType)
              request('account/rateLimits/read', undefined, (data) => codexLimits(status, data))
            } else if (account.type === 'apiKey' || account.type === 'amazonBedrock') {
              status.auth = 'signed-in'
              status.quota = 'unsupported'
            } else if (result.account === null) {
              if (result.requiresOpenaiAuth === true) status.auth = 'signed-out'
              if (result.requiresOpenaiAuth === false) status.quota = 'unsupported'
            }
          })
          models()
        }
      )
    },
    receive(line: string) {
      const msg = row(JSON.parse(line))
      if (msg.method || typeof msg.id !== 'number') return false
      const receive = pending.get(msg.id)
      pending.delete(msg.id)
      if (!msg.error && msg.result) receive?.(row(msg.result))
      return !pending.size
    }
  }
}

function claudeUsage(status: AgentAccountStatus, usage: Row) {
  status.plan ??= label(usage.subscription_type)
  if (usage.rate_limits_available === false) {
    status.quota = 'unsupported'
    return
  }
  const limits = row(usage.rate_limits)
  function append(bucket: Row, windowMinutes?: number, group?: string) {
    // The SDK's get_usage control uses percentages, unlike the live turn events.
    if (percent(bucket.utilization))
      status.windows.push({
        group,
        windowMinutes,
        usedPercent: bucket.utilization,
        resetsAt: isoReset(bucket.resets_at)
      })
  }
  append(row(limits.five_hour), 300)
  append(row(limits.seven_day), 10_080)
  for (const scope of rows(limits.model_scoped)) {
    const group = label(scope.display_name)
    if (group) append(scope, undefined, group)
  }
  if (status.windows.length) status.quota = 'available'
}

// No user message or prompt is ever written to this channel.
function claudeRpc(status: AgentAccountStatus, send: (message: Row) => void) {
  let current = 'initialize'
  function request() {
    send({ type: 'control_request', request_id: current, request: { subtype: current } })
  }
  return {
    start: request,
    receive(line: string) {
      const msg = row(JSON.parse(line))
      const reply = row(msg.response)
      if (msg.type !== 'control_response' || reply.request_id !== current) return false
      if (reply.subtype !== 'success') {
        if (
          typeof reply.error === 'string' &&
          /unsupported|not supported|unknown|unrecognized/i.test(reply.error)
        )
          status.quota = 'unsupported'
        return true
      }
      const data = row(reply.response)
      if (current === 'initialize') {
        addModels(
          status,
          rows(data.models).map((m) => ({ id: m.value }))
        )
        current = 'get_usage'
        request()
        return false
      }
      claudeUsage(status, data)
      return true
    }
  }
}

function agyUsage(status: AgentAccountStatus, result: Row) {
  const command = row(result.command)
  if (result.status !== 'SUCCESS' || command.name !== 'usage') return
  status.auth = 'signed-in'
  for (const group of rows(row(command.data).groups)) {
    if (
      typeof group.description === 'string' &&
      /contact your administrator/i.test(group.description)
    )
      status.quota = 'unsupported'
    for (const bucket of rows(group.buckets)) {
      const window: AgentQuotaWindow = { group: label(group.name) ?? label(bucket.name) }
      if (bucket.window === '5h') window.windowMinutes = 300
      if (bucket.window === 'weekly') window.windowMinutes = 10_080
      const fraction = bucket.remaining_fraction
      const amount = bucket.remaining_count ?? bucket.remaining_amount
      if (typeof fraction === 'number' && fraction >= 0 && fraction <= 1)
        window.usedPercent = Math.round((1 - fraction) * 10_000) / 100
      else if (amount === 0 || positive(amount)) window.remaining = amount
      else continue
      window.resetsAt = isoReset(bucket.reset_time)
      status.windows.push(window)
    }
  }
  if (status.windows.length) status.quota = 'available'
}

function readCommand(
  status: AgentAccountStatus,
  text: string,
  diagnostic: string,
  exit: number | null
) {
  if (status.id === 'antigravity') {
    if (exit === 0 && text.trim().startsWith('{')) {
      const reply = row(JSON.parse(text))
      if (reply.status === 'SUCCESS') return agyUsage(status, reply)
    }
    const message = diagnostic + ' ' + text.slice(0, 2048)
    if (/not eligible for antigravity|account is ineligible/i.test(message))
      status.quota = 'ineligible'
    else if (/not (?:signed|logged) in|not authenticated|run .?agy login/i.test(message))
      status.auth = 'signed-out'
    else if (/api key|agent platform|unknown (?:command|flag)/i.test(message))
      status.quota = 'unsupported'
    return
  }
  const result: unknown = JSON.parse(text)
  if (status.id === 'claude') {
    const auth = row(result)
    if (auth.loggedIn === true && exit === 0) {
      status.auth = 'signed-in'
      status.plan = label(auth.subscriptionType)
    } else if (auth.loggedIn === false) status.auth = 'signed-out'
  } else if (status.id === 'gemini' && exit === 0) {
    // Gemini can return its default catalog without authentication.
    addModels(status, rows(result))
  }
}

function runCommand(
  child: ChildProcessWithoutNullStreams,
  status: AgentAccountStatus,
  signal: AbortSignal,
  kind: 'version' | 'account' | 'claudeUsage' | 'agyStatus'
): Promise<void> {
  return new Promise((resolve) => {
    let finished = false
    let stdout = ''
    let stderr = ''
    let bytes = 0
    const timer = kind === 'version' ? setTimeout(stop, 3000) : undefined
    function send(message: Row) {
      child.stdin.write(JSON.stringify(message) + '\n')
    }
    const rpc =
      kind === 'claudeUsage'
        ? claudeRpc(status, send)
        : kind === 'account' && status.id === 'codex'
          ? codexRpc(status, send)
          : undefined
    function stop() {
      if (finished) return
      finished = true
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        const kill = setTimeout(() => terminate(child), 250)
        const limit = setTimeout(resolve, 1250)
        child.once('close', () => {
          clearTimeout(kill)
          clearTimeout(limit)
          resolve()
        })
      } else resolve()
      if (!child.stdin.writableEnded) child.stdin.end()
    }
    signal.addEventListener('abort', stop, { once: true })
    for (const stream of [child, child.stdin, child.stdout, child.stderr]) stream.on('error', stop)
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      if (!finished && kind === 'account' && status.id === 'antigravity' && stderr.length < 2048)
        stderr += chunk.slice(0, 2048 - stderr.length)
    })
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (finished || kind === 'agyStatus') return
      bytes += Buffer.byteLength(chunk)
      if (bytes > 2 * 1024 * 1024) return stop()
      stdout += chunk
      if (!rpc) return
      const lines = stdout.split('\n')
      stdout = lines.pop()!
      try {
        for (const line of lines) if (line.trim() && rpc.receive(line)) return stop()
      } catch {
        stop()
      }
    })
    child.on('close', (exit) => {
      if (finished) return
      try {
        if (kind === 'agyStatus') {
          // The output may include an account identifier. Only use the documented exit code.
          if (exit === 0) status.auth = 'signed-in'
          if (exit === 1) status.auth = 'signed-out'
        } else if (kind === 'version') {
          if (exit === 0) status.version = stdout.match(/\b[vV]?(\d+\.\d+(?:\.\d+)?)\b/)?.[1]
        } else if (!rpc) readCommand(status, stdout, stderr, exit)
      } catch {
        // Malformed/unsupported client output stays unavailable. Never forward diagnostics.
      }
      stop()
    })
    if (rpc) rpc.start()
    else child.stdin.end()
  })
}

async function diagnose(status: AgentAccountStatus, signal: AbortSignal) {
  const { id } = status
  const client = await prepareAccountProbe(id)
  if (!client || signal.aborted) return
  status.available = true
  status.transport = client.transport
  const cwd = await mkdtemp(join(tmpdir(), 'aiart-account-'))
  try {
    signal.throwIfAborted()
    await Promise.allSettled(
      (['version', 'account'] as const).map(async (kind) => {
        const start = client[kind]
        if (start) await runCommand(start(cwd), status, signal, kind)
      })
    )
    if (client.claudeUsage && status.auth === 'signed-in' && !signal.aborted) {
      status.quota = 'unavailable'
      await runCommand(client.claudeUsage(cwd), status, signal, 'claudeUsage')
    }
    // Only versions verified to support a non-interactive login status query.
    if (
      id === 'antigravity' &&
      status.auth === 'unknown' &&
      client.agyStatus &&
      status.version &&
      status.version.localeCompare('1.6.4', 'en', { numeric: true }) >= 0 &&
      !signal.aborted
    )
      await runCommand(client.agyStatus(cwd), status, signal, 'agyStatus')
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 })
  }
  if (signal.aborted || id === 'gemini' || status.models.length || status.auth === 'signed-out')
    return
  if (id === 'antigravity' && (status.auth !== 'signed-in' || status.quota === 'ineligible')) return
  status.models = await listAgentModels(id)
}

const cache = new Map<AccountAgentId, AgentAccountStatus>()
const pending = new Map<
  AccountAgentId,
  { task: Promise<AgentAccountStatus>; controller: AbortController }
>()

async function inspect(
  id: AccountAgentId,
  controller: AbortController
): Promise<AgentAccountStatus> {
  const status: AgentAccountStatus = {
    id,
    available: false,
    auth: 'unknown',
    models: [],
    windows: [],
    checkedAt: Date.now(),
    quota: id === 'codex' || id === 'antigravity' ? 'unavailable' : 'unsupported'
  }
  const timeout = setTimeout(() => controller.abort('timeout'), 15_000)
  try {
    await Promise.race([
      diagnose(status, controller.signal),
      new Promise<void>((resolve) =>
        controller.signal.addEventListener('abort', () => resolve(), { once: true })
      )
    ])
    if (controller.signal.reason === 'timeout' && status.quota === 'unavailable')
      status.quota = 'timeout'
  } catch {
    // File and process errors can contain local paths or sign-in messages.
  } finally {
    clearTimeout(timeout)
  }
  return { ...status, checkedAt: Date.now() }
}

/** Call at both ends of an authorization flow to detach any pre-login reads. */
export function invalidateAgentAccountStatus(id: AccountAgentId): void {
  cache.delete(id)
  const stale = pending.get(id)
  pending.delete(id)
  stale?.controller.abort()
}

/** Coalesce concurrent refreshes of a single client. Never start unrelated clients. */
export async function getAgentAccountStatus(
  id: AccountAgentId,
  refresh = false
): Promise<AgentAccountStatus> {
  if (!accountAgentIds.includes(id)) throw new Error('Unknown account client')
  const previous = cache.get(id)
  const active = pending.get(id)
  if (active) return structuredClone(await active.task)
  if (!refresh && previous && Date.now() - previous.checkedAt < 60_000)
    return structuredClone(previous)
  const controller = new AbortController()
  const task = inspect(id, controller)
  pending.set(id, { task, controller })
  try {
    const result = await task
    if (pending.get(id)?.task === task) cache.set(id, result)
    return structuredClone(result)
  } finally {
    if (pending.get(id)?.task === task) pending.delete(id)
  }
}
