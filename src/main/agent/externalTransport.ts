import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import type { ExternalAgentId } from '../../shared/agents'
import { launch, terminate } from './externalTransportProcess'

export { detectAgents, hasAgent } from './externalTransportProcess'

export interface ExternalRequest {
  id: ExternalAgentId
  /** Host-owned disposable directory for locked runs. Never take a path from a model. */
  cwd: string
  prompt: string
  model?: string
  signal: AbortSignal
  approve: (question: string, detail: string) => Promise<boolean>
  /** The native client started, or an ACP session was opened and configured. */
  onConnected?: (model?: string) => void
  onText: (delta: string) => void
  /** Cumulative generated text length. Locked jobs expose only this counter. */
  onOutput?: (chars: number) => void
  onTool: (event: {
    id: string
    name: string
    state: 'start' | 'done' | 'error'
    args?: string
  }) => void
  locked: boolean
  maxTokens?: number
}

interface Result {
  text: string
  input?: number
  output?: number
  usd?: number
}

type Row = Record<string, unknown>
const row = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(row) : [])
const number = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined
const maxChars = 8 * 1024 * 1024

function usage(result: Result, raw: unknown, claude = false) {
  const data = row(raw)
  const input = number(data.inputTokens ?? data.input_tokens)
  const output = number(data.outputTokens ?? data.output_tokens)
  if (input !== undefined) {
    // Anthropic splits cache reads and creation out of input_tokens. Codex includes cached input.
    result.input =
      input +
      (claude
        ? (number(data.cache_read_input_tokens) ?? 0) +
          (number(data.cache_creation_input_tokens) ?? 0)
        : 0)
  }
  if (output !== undefined) result.output = output
  const cost = row(data.cost)
  if (cost.currency === 'USD' && number(cost.amount) !== undefined) result.usd = number(cost.amount)
}

function progress(input: ExternalRequest) {
  const tools = new Map<string, { id: string; name: string }>()
  let chars = 0
  let reported = 0
  let last = 0
  function report() {
    if (chars === reported || input.signal.aborted) return
    reported = chars
    last = Date.now()
    input.onOutput?.(chars)
  }
  function text(delta: string) {
    chars += delta.length
    if (Date.now() - last >= 400) report()
    if (!input.locked) input.onText(delta)
  }
  function tool(call: Row, status: unknown) {
    const key = call.toolCallId ?? call.id
    if (typeof key !== 'string' || key.length > 512) return
    let event = tools.get(key)
    if (!event) {
      const kind = call.kind ?? call.name ?? call.type
      const name =
        kind === 'read' || kind === 'Read'
          ? 'read'
          : ['search', 'Glob', 'Grep', 'web_search'].includes(String(kind))
            ? 'search'
            : kind === 'execute' || kind === 'command_execution'
              ? 'bash'
              : input.id
      event = { id: randomUUID(), name }
      tools.set(key, event)
      input.onTool({ ...event, state: 'start' })
    }
    if (status === 'completed' || status === 'failed' || status === 'cancelled') {
      tools.delete(key)
      input.onTool({ ...event, state: status === 'completed' ? 'done' : 'error' })
    }
  }
  return {
    tool,
    text,
    close: () => {
      report()
      for (const event of tools.values()) input.onTool({ ...event, state: 'error' })
      tools.clear()
    }
  }
}

type Progress = ReturnType<typeof progress>

// One ACP process, one session and one active client request. Agent requests may interleave
// with any response and have an independent JSON-RPC id space.
function acp(
  input: ExternalRequest,
  result: Result,
  progress: Progress,
  send: (v: Row) => void,
  finish: () => void
) {
  const queue: { method: string; params: Row }[] = []
  let serial = 0
  let sessionId = ''
  let modelId = input.model
  let method = ''
  let messageId: unknown
  let pending: string | number | undefined
  function request(next: string, params: Row) {
    method = next
    send({ jsonrpc: '2.0', id: ++serial, method, params })
  }
  function configure(session: Row) {
    const options = rows(session.configOptions)
    const mode = options.find((o) => o.category === 'mode' || o.id === 'mode')
    const modes = row(session.modes)
    const choices = mode
      ? rows(mode.options).map((o) => o.value)
      : rows(modes.availableModes).map((o) => o.id)
    const active = mode?.currentValue ?? modes.currentModeId
    const safe = ['read-only', 'plan', 'ask', 'default'].find((value) => choices.includes(value))
    if (
      !safe &&
      typeof active === 'string' &&
      /^(?:bypasspermissions|acceptedits|auto|agent-full-access|yolo)$/i.test(active)
    )
      throw new Error('Choose a permission-restricted mode in the external agent')
    if (safe && safe !== active) {
      if (mode)
        queue.push({
          method: 'session/set_config_option',
          params: { sessionId, configId: mode.id, value: safe }
        })
      else queue.push({ method: 'session/set_mode', params: { sessionId, modeId: safe } })
    }
    const model = options.find((o) => o.category === 'model' || o.id === 'model')
    if (input.model) {
      if (model)
        queue.push({
          method: 'session/set_config_option',
          params: { sessionId, configId: model.id, value: input.model }
        })
      else queue.push({ method: 'session/set_model', params: { sessionId, modelId: input.model } })
    } else {
      const current = model?.currentValue ?? row(session.models).currentModelId
      if (typeof current === 'string' && /^\w[\w./:@+-]{0,127}$/.test(current)) modelId = current
    }
    queue.push({
      method: 'session/prompt',
      params: { sessionId, prompt: [{ type: 'text', text: input.prompt }] }
    })
  }
  function answer(id: string | number, option?: unknown) {
    const outcome =
      typeof option === 'string'
        ? { outcome: 'selected', optionId: option }
        : { outcome: 'cancelled' }
    send({ jsonrpc: '2.0', id, result: { outcome } })
  }
  function permission(id: string | number, params: Row) {
    const call = row(params.toolCall)
    const options = rows(params.options)
    const allow = options.find((o) => o.kind === 'allow_once')?.optionId
    const deny = options.find((o) => o.kind === 'reject_once')?.optionId
    if (
      input.locked ||
      pending !== undefined ||
      typeof allow !== 'string' ||
      (call.kind !== 'read' && call.kind !== 'search')
    )
      return answer(id, deny)
    pending = id
    // Never approve an "always" option, or replay a decision after cancellation.
    const target = row(rows(call.locations)[0]).path
    const detail =
      typeof target === 'string' ? target.replace(/\s+/g, ' ').slice(0, 512) : call.kind
    void Promise.resolve()
      .then(
        () =>
          pending === id &&
          input.approve('Allow one ' + call.kind + ' by ' + input.id + '?', detail)
      )
      .catch(() => false)
      .then((yes) => {
        if (pending !== id) return
        pending = undefined
        answer(id, yes === true ? allow : deny)
      })
  }
  function update(event: Row) {
    const content = row(event.content)
    if (
      event.sessionUpdate === 'agent_message_chunk' &&
      content.type === 'text' &&
      typeof content.text === 'string'
    ) {
      if (event.messageId !== undefined && messageId !== undefined && messageId !== event.messageId)
        result.text = ''
      messageId = event.messageId ?? messageId
      if (result.text.length + content.text.length > maxChars)
        throw new Error('External reply too large')
      result.text += content.text
      progress.text(content.text)
    } else if (event.sessionUpdate === 'tool_call' || event.sessionUpdate === 'tool_call_update')
      progress.tool(event, event.status)
    else if (event.sessionUpdate === 'usage_update') usage(result, event)
  }
  return {
    start: () =>
      request('initialize', {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: 'ai-art-engine', version: '1.0.0' }
      }),
    cancel() {
      if (sessionId && method === 'session/prompt')
        send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } })
      if (pending !== undefined) answer(pending)
      pending = undefined
    },
    receive(msg: Row) {
      if (msg.jsonrpc !== '2.0') throw new Error('Invalid ACP response')
      if (typeof msg.method === 'string') {
        const params = row(msg.params)
        const active = !!sessionId && sessionId === params.sessionId && method === 'session/prompt'
        if (typeof msg.id === 'number' || typeof msg.id === 'string') {
          if (msg.method === 'session/request_permission' && active) permission(msg.id, params)
          else
            send({
              jsonrpc: '2.0',
              id: msg.id,
              error: { code: -32601, message: 'Unsupported client request' }
            })
        } else if (active && msg.method === 'session/update') update(row(params.update))
        return
      }
      if (msg.id !== serial) return
      const response = row(msg.result)
      if (msg.error || !Object.hasOwn(msg, 'result')) {
        if (row(msg.error).code === -32000)
          throw new Error('Sign in to ' + input.id + ' in a terminal first')
        throw new Error(
          input.id + ' failed ' + method + '. Check login, model and adapter version.'
        )
      }
      if (method === 'initialize') {
        if (response.protocolVersion !== 1) throw new Error('ACP v1 required')
        request('session/new', { cwd: input.cwd, mcpServers: [] })
        return
      }
      if (method === 'session/new') {
        if (typeof response.sessionId !== 'string' || !response.sessionId)
          throw new Error('Missing ACP session')
        sessionId = response.sessionId
        configure(response)
      } else if (method === 'session/prompt') {
        if (response.stopReason !== 'end_turn')
          throw new Error('External agent stopped before completion')
        usage(result, response.usage)
        finish()
        return
      }
      const next = queue.shift()!
      if (next.method === 'session/prompt') input.onConnected?.(modelId)
      request(next.method, next.params)
    }
  }
}

function cli(input: ExternalRequest, result: Result, progress: Progress) {
  let completed = false
  let streamed = false
  let partial = false
  const failed = () => new Error(input.id + ' failed. Check CLI version, login and selected model.')
  return {
    receive(msg: Row) {
      if (input.id === 'codex') {
        if (msg.type === 'turn.failed') throw failed()
        if (msg.type === 'turn.completed') {
          completed = true
          usage(result, msg.usage)
        }
        const item = row(msg.item)
        if (
          msg.type === 'item.completed' &&
          item.type === 'agent_message' &&
          typeof item.text === 'string'
        ) {
          result.text = item.text
          progress.text(item.text)
        } else if (
          ['command_execution', 'mcp_tool_call', 'web_search', 'file_change'].includes(
            String(item.type)
          )
        ) {
          progress.tool(
            item,
            msg.type === 'item.completed'
              ? item.status === 'failed'
                ? 'failed'
                : 'completed'
              : item.status
          )
        }
      } else if (msg.type === 'stream_event') {
        const event = row(msg.event)
        const delta = row(event.delta)
        if (event.type === 'message_start') partial = false
        if (
          event.type === 'content_block_delta' &&
          delta.type === 'text_delta' &&
          typeof delta.text === 'string'
        ) {
          partial = streamed = true
          progress.text(delta.text)
        }
      } else if (msg.type === 'assistant') {
        for (const block of rows(row(msg.message).content)) {
          if (block.type === 'text' && typeof block.text === 'string' && !partial) {
            progress.text(block.text)
            streamed = true
          }
          if (block.type === 'tool_use') progress.tool(block, 'started')
        }
      } else if (msg.type === 'user') {
        for (const block of rows(row(msg.message).content)) {
          if (block.type === 'tool_result')
            progress.tool({ id: block.tool_use_id }, block.is_error ? 'failed' : 'completed')
        }
      } else if (msg.type === 'result') {
        if (msg.is_error || msg.subtype !== 'success') throw failed()
        // The final structured payload can be separate from Claude's display text.
        // Only consume the terminal result, never streamed drafts or tool output.
        const payload = msg.structured_output
        if (payload != null) {
          if (typeof payload !== 'object' || Array.isArray(payload)) throw failed()
          result.text = JSON.stringify(payload)
        } else {
          if (typeof msg.result !== 'string') throw failed()
          result.text = msg.result
        }
        completed = true
        if (!streamed) progress.text(result.text)
        usage(result, msg.usage, true)
        result.usd = number(msg.total_cost_usd)
      }
    },
    close(code: number | null) {
      if (code !== 0 || !completed) throw failed()
    }
  }
}

export async function runExternal(input: ExternalRequest): Promise<Result> {
  const { signal, cwd, prompt, model } = input
  signal.throwIfAborted()
  if (
    !isAbsolute(cwd) ||
    !prompt.trim() ||
    typeof input.locked !== 'boolean' ||
    (model !== undefined && (typeof model !== 'string' || !/^\w[\w./:@+-]{0,159}$/.test(model)))
  )
    throw new Error('Invalid external agent request')
  const { child, transport } = await launch(input)
  return new Promise((resolve, reject) => {
    const result: Result = { text: '' }
    const progressEvents = progress(input)
    let settled = false
    let buffer = ''
    const setup = setTimeout(() => finish(new Error('ACP handshake timed out')), 45_000)
    const native = transport === 'cli' ? cli(input, result, progressEvents) : undefined
    const rpc =
      transport === 'acp'
        ? acp(
            input,
            result,
            progressEvents,
            (v) => {
              if (v.method === 'session/prompt') clearTimeout(setup)
              if (!settled) child.stdin.write(JSON.stringify(v) + '\n')
            },
            () => finish()
          )
        : undefined
    function abort() {
      rpc?.cancel()
      finish(signal.reason ?? new Error('Cancelled'))
    }
    function finish(error?: unknown) {
      if (settled) return
      settled = true
      clearTimeout(setup)
      signal.removeEventListener('abort', abort)
      function done() {
        if (error) reject(error)
        else if (!result.text.trim()) reject(new Error('Empty external agent reply'))
        else resolve(result)
      }
      // Windows holds the child's cwd open. Give it time to close before the host
      // removes its disposable directory, including after a cancellation.
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        const kill = setTimeout(() => terminate(child), 350)
        const limit = setTimeout(done, 1500)
        child.once('close', () => {
          clearTimeout(kill)
          clearTimeout(limit)
          done()
        })
      } else done()
      if (!child.stdin.writableEnded) child.stdin.end()
      progressEvents.close()
    }
    function line(raw: string) {
      if (settled || !raw.trim()) return
      if (raw.length > maxChars) throw new Error('External agent event too large')
      const msg = row(JSON.parse(raw))
      rpc?.receive(msg)
      native?.receive(msg)
    }
    child.on('error', () => finish(new Error('Cannot start ' + input.id)))
    child.stdin.on('error', () => finish(new Error('External agent stdin closed')))
    child.stderr.resume()
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (settled) return
      try {
        const parts = (buffer + chunk).split('\n')
        buffer = parts.pop()!
        for (const part of parts) line(part)
        if (buffer.length > maxChars) finish(new Error('External agent event too large'))
      } catch (err) {
        finish(err instanceof SyntaxError ? new Error('Invalid external agent JSON') : err)
      }
    })
    child.on('close', (code) => {
      if (settled) return
      try {
        line(buffer)
        native?.close(code)
        finish(rpc ? new Error('External ACP agent disconnected') : undefined)
      } catch (err) {
        finish(err instanceof SyntaxError ? new Error('Invalid external agent JSON') : err)
      }
    })
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else if (rpc) rpc.start()
    else {
      clearTimeout(setup)
      // launch() is async and Node can emit 'spawn' before the caller resumes.
      // A pid is assigned only for a successfully spawned child.
      if (child.pid) input.onConnected?.(model)
      else
        child.once('spawn', () => {
          if (!settled && !signal.aborted) input.onConnected?.(model)
        })
      child.stdin.end(prompt)
    }
  })
}
