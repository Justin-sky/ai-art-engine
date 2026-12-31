import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  budgetValues,
  fields,
  RequestError,
  requireInput,
  tokenHash,
  validateJob
} from './config.mjs'
import { home, removeContainer, runDocker, workspace } from './docker.mjs'

const now = () => new Date().toISOString()
const cap = (n) => (n === undefined || n === -1 ? Infinity : n)
const terminal = (job) => ['cancelled', 'completed', 'failed'].includes(job.status)
const size = (text, max) => typeof text === 'string' && text.length <= max
const validTokens = (value) => Number.isSafeInteger(value) && value >= 0
const estimate = (text) => Math.ceil(Buffer.byteLength(text) / 4)

function daily(account) {
  const date = now().slice(0, 10)
  if (account.data.daily?.date !== date) account.data.daily = { date, jobs: 0, input: 0, output: 0 }
  return account.data.daily
}

function save(account) {
  const path = account.path + '.' + randomUUID() + '.tmp'
  writeFileSync(path, JSON.stringify(account.data), { mode: 0o600, flag: 'wx' })
  renameSync(path, account.path)
}

function summary(job) {
  const { id, status, createdAt, updatedAt, usage, progress, request } = job
  return {
    id,
    status,
    createdAt,
    updatedAt,
    usage,
    project: request.project,
    agents: request.agents,
    task: request.task.slice(0, 160),
    stage: progress?.stage
  }
}

function findJob(account, id) {
  const job = account.data.jobs.find(
    (j) => j.id === id && account.user.projects.includes(j.request.project)
  )
  if (!job) throw new RequestError(404, 'Job not found')
  return job
}

function quotas(account, job, starting = false) {
  const totals = daily(account)
  const limit = account.user.limits
  if (starting && totals.jobs >= cap(limit.dailyJobs)) return 'Daily job limit reached'
  for (const [usage, tokens, usd] of [
    [totals, limit.dailyTokens, limit.dailyUsd],
    [job.usage, limit.maxTokens, limit.maxUsd]
  ]) {
    const count = usage.input + usage.output
    if (starting ? count >= cap(tokens) : count > cap(tokens)) return 'Server token limit reached'
    if (starting ? usage.usd >= cap(usd) : usage.usd > cap(usd)) return 'Server cost limit reached'
  }
  if ((job.runtimeMs ?? 0) >= cap(limit.seconds) * 1000) return 'Server time limit reached'
}

function enqueue(account, job) {
  const jobs = account.data.jobs
  const reason = quotas(account, job, true)
  if (reason) throw new RequestError(429, reason)
  if (
    jobs.filter((j) => j.status === 'queued').length >= account.user.limits.maxQueued ||
    (!job.status && jobs.filter((j) => j.status === 'paused').length >= 10)
  ) {
    throw new RequestError(429, 'Queue full. Finish or cancel existing jobs first.')
  }
  job.status = 'queued'
  job.updatedAt = now()
  let retained = 0
  account.data.jobs = [
    job,
    ...jobs.filter((j) => j.id !== job.id && (!terminal(j) || ++retained <= 40))
  ]
  try {
    save(account)
  } catch (error) {
    account.data.jobs = jobs
    throw error
  }
}

function append(job, event) {
  job.updatedAt = now()
  job.events.push({ seq: ++job.seq, event })
  const bytes = Buffer.byteLength(JSON.stringify(event))
  job.bytes = (job.bytes ?? 0) + bytes
  while (job.events.length > 256 || (job.events.length > 1 && job.bytes > 192 * 1024)) {
    job.bytes -= Buffer.byteLength(JSON.stringify(job.events.shift().event))
  }
}

function validateBudget(job, body) {
  fields(body, ['resume', 'budget'])
  requireInput(body.resume === true)
  const limit = job.progress?.budget
  if (!limit) {
    requireInput(body.budget === undefined)
    return
  }
  fields(body.budget, ['minutes', 'maxTokens', 'maxUsd'])
  const next = budgetValues(body.budget)
  const current = job.request.rsi
  const key = { tokens: 'maxTokens', cost: 'maxUsd', time: 'minutes' }[limit.kind]
  requireInput(
    key &&
      cap(next[key]) > cap(current[key]) &&
      cap(next[key]) >= limit.required &&
      (current.maxUsd <= 0 || current.maxUsd === undefined || next.maxUsd !== undefined) &&
      ['minutes', 'maxTokens', 'maxUsd'].every((k) => cap(next[k]) >= cap(current[k])) &&
      cap(next.minutes) * 60000 > job.progress.elapsedMs &&
      cap(next.maxTokens) > job.progress.tokens &&
      cap(next.maxUsd) > (job.progress.usd ?? 0),
    'Increase the exhausted total without reducing another limit'
  )
  return next
}

// Per-user history and accounting live in the control plane, outside both worker mounts.
export class Jobs {
  constructor(config, runner = runDocker, bots) {
    this.config = config
    this.runner = runner
    this.bots = bots
    this.active = new Map()
    this.accounts = new Map()
    this.stopping = false
    const dir = join(config.root, 'history')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    for (const user of config.users) {
      const path = join(dir, user.id + '.json')
      const data = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { jobs: [] }
      this.accounts.set(user.id, { user, path, data })
    }
  }

  // Only public status fields cross the bot boundary. The hub filters opt-in previews.
  async notify({ user }, job, event = job.status) {
    const project = job.request.project
    if (!user.bots.length || !user.projects.includes(project)) return
    try {
      await this.bots.publish(user.bots, {
        event,
        project,
        jobId: job.id,
        url: this.config.origin && this.config.origin + '/#job=' + job.id,
        preview: event === 'completed' ? job.text : undefined
      })
    } catch {
      // Delivery errors must not change job state or leak endpoint credentials.
      console.warn('Bot notification failed.')
    }
  }

  async recover(cleanup = removeContainer) {
    for (const account of this.accounts.values()) {
      for (const job of account.data.jobs) {
        if (job.status !== 'running') continue
        await cleanup(job.id)
        // Never replay a potentially committed write or an unanswered approval.
        job.status = 'failed'
        job.error = 'Server interrupted. Inspect the workspace before retrying.'
        job.updatedAt = now()
        save(account)
        void this.notify(account, job)
      }
    }
    this.pump()
  }

  list(account) {
    const waiting = this.active.get(account)
    const jobs = account.data.jobs
      .filter((j) => account.user.projects.includes(j.request.project))
      .map((j) => ({ ...summary(j), needsApproval: waiting?.job === j && !!waiting.approval }))
    return { jobs, daily: daily(account), limits: account.user.limits }
  }

  get(account, id, after = 0) {
    const job = findJob(account, id)
    const active = this.active.get(account)
    return {
      ...summary(job),
      task: job.request.task,
      rsi: job.request.rsi,
      progress: job.progress,
      events: job.events.filter((item) => item.seq > after),
      text: job.text,
      error: job.error,
      approval: active?.job === job ? active.approval : undefined
    }
  }

  submit(account, request) {
    if (this.stopping) throw new RequestError(503, 'Service unavailable')
    validateJob(this.config, account.user, request)
    const job = {
      id: randomUUID(),
      createdAt: now(),
      request,
      events: [],
      seq: 0,
      usage: { input: 0, output: 0 }
    }
    enqueue(account, job)
    this.pump()
    return { id: job.id }
  }

  resume(account, id, body) {
    if (this.stopping) throw new RequestError(503, 'Service unavailable')
    const job = findJob(account, id)
    if (job.status !== 'paused' || !job.request.rsi) throw new RequestError(409, 'Not paused')
    validateJob(this.config, account.user, job.request)
    const budget = validateBudget(job, body)
    const next = { ...job, resume: true, budget, text: undefined }
    enqueue(account, next)
    this.pump()
    return { id }
  }

  approve(account, id, body) {
    fields(body, ['id', 'allow'])
    requireInput(typeof body.allow === 'boolean')
    const job = findJob(account, id)
    const active = this.active.get(account)
    if (
      !active?.approval ||
      active.job !== job ||
      active.approval.id !== body.id ||
      active.controller.signal.aborted
    )
      throw new RequestError(409, 'Approval expired')
    active.answer(body.allow)
  }

  async steer(account, id, body) {
    fields(body, ['text'])
    requireInput(size(body.text, 32000) && body.text.trim() && !body.text.includes('\0'))
    const job = findJob(account, id)
    const active = this.active.get(account)
    if (
      active?.job !== job ||
      job.status !== 'running' ||
      active.controller.signal.aborted ||
      !active.steerable ||
      !active.send
    )
      throw new RequestError(409, 'Steering unavailable')
    // A successful POST must mean the worker accepted this exact correction.
    // Keep messages in the worker stream, never in public progress or job logs.
    const requestId = randomUUID()
    const accepted = await new Promise((resolve) => {
      const finish = (ok) => {
        clearTimeout(timeout)
        active.receipts.delete(requestId)
        resolve(ok)
      }
      const timeout = setTimeout(() => finish(false), 10000)
      active.receipts.set(requestId, finish)
      active.send({ type: 'steer', id: requestId, text: body.text.trim() })
    })
    return { ok: accepted, steered: accepted }
  }

  cancel(account, id) {
    const job = findJob(account, id)
    if (terminal(job)) return
    const active = this.active.get(account)
    if (active?.job === job) {
      active.controller.abort()
    } else {
      job.status = 'cancelled'
      job.updatedAt = now()
      save(account)
      void this.notify(account, job)
    }
  }

  async close() {
    this.stopping = true
    for (const active of this.active.values()) active.controller.abort()
    await Promise.allSettled([...this.active.values()].map((a) => a.done))
  }

  pump() {
    if (this.stopping) return
    for (const account of this.accounts.values()) {
      if (this.active.size >= this.config.concurrency) break
      if (this.active.has(account)) continue
      const job = account.data.jobs.findLast((j) => j.status === 'queued')
      if (!job) continue
      const active = { job, controller: new AbortController(), receipts: new Map() }
      this.active.set(account, active)
      active.done = this.run(account, active)
        .catch(() => {
          this.stopping = true
          console.error('Could not persist agent history. Fix storage and restart the service.')
        })
        .finally(() => {
          this.active.delete(account)
          // Move a busy tenant behind those waiting for a free slot.
          this.accounts.delete(account.user.id)
          this.accounts.set(account.user.id, account)
          this.pump()
        })
    }
  }

  async run(account, active) {
    const { job, controller } = active
    const { signal } = controller
    const { user } = account
    const { task, agents, project, rsi } = job.request
    const started = Date.now()
    const attempt = { input: 0, output: 0 }
    let timer
    let failure
    const stop = (reason) => {
      failure = reason
      controller.abort()
    }
    const arm = () => {
      const ms = cap(user.limits.seconds) * 1000 - (job.runtimeMs ?? 0) - (Date.now() - started)
      if (ms <= 0) stop('Server time limit reached')
      else if (Number.isFinite(ms)) timer = setTimeout(arm, Math.min(ms, 2147483647))
    }
    const usage = (agent, input, output) => {
      if (
        !validTokens(input) ||
        !validTokens(output) ||
        !agents.members.some((m) => m.id === agent)
      )
        throw new Error()
      const price = this.config.prices[agent]
      const usd = price
        ? (input * price.inputUsdPerMillion + output * price.outputUsdPerMillion) / 1e6
        : undefined
      for (const totals of [daily(account), job.usage, attempt]) {
        totals.input += input
        totals.output += output
        if (usd !== undefined) totals.usd = (totals.usd ?? 0) + usd
      }
      append(job, { type: 'usage', agent, input, output, usd })
      save(account)
      const reason = quotas(account, job)
      if (reason) stop(reason)
    }
    try {
      const writable = validateJob(this.config, user, job.request)
      const reason = quotas(account, job, true)
      if (reason) {
        failure = reason
        throw new Error()
      }
      daily(account).jobs++
      job.status = 'running'
      job.updatedAt = now()
      save(account)
      arm()
      const receive = async (frame) => {
        signal.throwIfAborted()
        if (frame?.type === 'steering-ready') {
          active.steerable = true
          return
        }
        if (frame?.type === 'steered') {
          const finish = active.receipts.get(frame.id)
          if (finish) {
            if (frame.ok === true) active.answer?.(false)
            finish(frame.ok === true)
          }
          return
        }
        if (frame?.type === 'approval') {
          if (
            !writable ||
            active.approval ||
            !size(frame.id, 128) ||
            !frame.id ||
            !size(frame.question, 4000) ||
            !size(frame.detail, 32000) ||
            !frame.detail.startsWith('--- ') ||
            !frame.detail.includes('\n+++ ')
          )
            throw new Error()
          const { question, detail } = frame
          active.approval = { id: randomUUID(), question, detail }
          void this.notify(account, job, 'approval')
          const allow = await new Promise((resolve) => {
            const deny = () => active.answer(false)
            active.answer = (answer) => {
              signal.removeEventListener('abort', deny)
              active.approval = undefined
              active.answer = undefined
              resolve(answer)
            }
            signal.addEventListener('abort', deny, { once: true })
          })
          return { type: 'approval', id: frame.id, allow: allow && !signal.aborted }
        }
        if (frame?.type !== 'event' || !frame.event) throw new Error()
        const e = frame.event
        if (e.type === 'usage') {
          usage(e.agent, e.input, e.output)
        } else if (
          e.type === 'progress' &&
          rsi &&
          size(e.progress?.stage, 40) &&
          JSON.stringify(e.progress).length <= 131072
        ) {
          if (job.budget) {
            Object.assign(rsi, job.budget)
            if (job.budget.maxUsd === undefined) delete rsi.maxUsd
            delete job.budget
          }
          job.progress = e.progress
          append(job, e)
          save(account)
        } else if (
          e.type === 'tool' &&
          size(e.name, 200) &&
          size(e.id, 1024) &&
          ['start', 'done', 'error'].includes(e.state) &&
          (e.args === undefined || size(e.args, 4096))
        ) {
          append(job, { type: 'tool', name: e.name, state: e.state, id: e.id, args: e.args })
        } else if (e.type === 'progress_note') {
          // Only persist plain public text. Ignore malformed notes without failing the job.
          if (
            size(e.text, 320) &&
            e.text.trim() &&
            !/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029<>{}\[\]`]/u.test(e.text)
          )
            append(job, { type: e.type, text: e.text.trim() })
        } else if (['status', 'delta'].includes(e.type) && size(e.text, 65536)) {
          append(job, { type: e.type, text: e.text })
        } else throw new Error()
      }
      const { root, network, image } = this.config
      const result = await this.runner({
        config: { root, network, image },
        owner: user.id,
        project,
        writable,
        signal,
        receive,
        attachInput: (send) => {
          active.send = send
        },
        // /workspace is identical across containers. Namespace RSI memories by project too.
        start: {
          type: 'start',
          id: job.id,
          task,
          agents,
          progressNotes: true,
          liveSteering: true,
          rsi: structuredClone(rsi),
          workspace,
          home: home + '/.ai-art-engine/' + tokenHash(project),
          ...(job.resume ? { resume: true, budget: job.budget } : {})
        }
      })
      signal.throwIfAborted()
      if (result?.type === 'error') {
        failure = size(result.error, 500) ? result.error : 'Worker failed'
        throw new Error()
      }
      if (
        result?.type !== 'result' ||
        !size(result.text, 262144) ||
        (result.paused && (!rsi || !job.progress?.budget))
      )
        throw new Error()
      // A final usage report is a total for this invocation, not another billable event.
      const remaining = (key) => Math.max(0, (result.usage?.[key] ?? 0) - attempt[key])
      const input = remaining('input') || (!attempt.input ? estimate(task) : 0)
      const output = remaining('output') || (!attempt.output ? estimate(result.text) : 0)
      if (input || output) usage(agents.members[0].id, input, output)
      signal.throwIfAborted()
      job.text = result.text
      job.status = result.paused ? 'paused' : 'completed'
    } catch {
      job.status = signal.aborted && !failure ? 'cancelled' : 'failed'
      if (job.status === 'failed') job.error = failure || 'Worker unavailable or invalid response'
    } finally {
      for (const finish of active.receipts.values()) finish(false)
      active.answer?.(false)
      clearTimeout(timer)
      job.runtimeMs = (job.runtimeMs ?? 0) + Math.max(0, Date.now() - started)
      job.updatedAt = now()
      save(account)
      void this.notify(account, job)
    }
  }
}
