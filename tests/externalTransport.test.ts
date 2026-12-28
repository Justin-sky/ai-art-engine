import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  detectAgents,
  hasAgent,
  runExternal,
  type ExternalRequest
} from '../src/main/agent/externalTransport'

// All executable discovery and child process I/O is in-memory. No installed CLI or account is used.
const { installed, spawn } = vi.hoisted(() => ({
  installed: new Set<string>(),
  spawn: vi.fn()
}))
vi.mock('node:child_process', () => ({ spawn }))
vi.mock('node:fs/promises', () => ({
  access: async (file: string) => {
    if (!installed.has(file)) throw new Error('ENOENT')
  },
  stat: async (file: string) => ({ isFile: () => installed.has(file) })
}))

const bin = join(process.cwd(), 'fake-bin')
const windows = process.platform === 'win32'
const exe = (name: string) => join(bin, name + (windows ? '.exe' : ''))
const cwd = join(process.cwd(), 'empty')
const prompt = 'Return JSON.\nDo not interpret " & | %PATH% --flags'
const sessionId = 'our-session'
const options = [
  { kind: 'allow_always', optionId: 'persist' },
  { kind: 'allow_once', optionId: 'yes' },
  { kind: 'reject_once', optionId: 'no' }
]

class FakeAgent extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  exitCode: number | null = null
  signalCode = null
  written = ''
  constructor() {
    super()
    this.stdin.setEncoding('utf8').on('data', (chunk) => {
      this.written += chunk
    })
  }
  messages() {
    return this.written
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  }
  send(event: unknown) {
    this.stdout.write(JSON.stringify(event) + '\r\n')
  }
  rpc(msg: object) {
    this.send({ jsonrpc: '2.0', ...msg })
  }
  reply(result: object) {
    this.rpc({ id: this.messages().at(-1).id, result })
  }
  update(update: object, session = sessionId) {
    this.rpc({ method: 'session/update', params: { sessionId: session, update } })
  }
  permission(id: number, kind: string, choices = options) {
    this.rpc({
      method: 'session/request_permission',
      id,
      params: { sessionId, toolCall: { kind, locations: [{ path: 'demo.ts' }] }, options: choices }
    })
  }
  close(code = 0) {
    this.exitCode = code
    this.emit('close', code)
  }
}

let child: FakeAgent
let request: ExternalRequest
let controller: AbortController
beforeEach(() => {
  installed.clear()
  vi.stubEnv('PATH', bin)
  vi.stubEnv('WORKER_BEARER_TOKEN', 'secret')
  vi.stubEnv('NODE_OPTIONS', '--require=secret')
  controller = new AbortController()
  request = {
    id: 'codex',
    prompt,
    cwd,
    locked: true,
    model: 'provider/model-1',
    signal: controller.signal,
    onConnected: vi.fn(),
    onText: vi.fn(),
    onOutput: vi.fn(),
    onTool: vi.fn(),
    approve: vi.fn(async () => true)
  }
  spawn.mockReset().mockImplementation((_file: string, args: string[]) => {
    child = new FakeAgent()
    const current = child
    if (args.includes('--version'))
      queueMicrotask(() => {
        current.stdout.write('client v1.2.3 extra data\n')
        current.close()
      })
    return child
  })
})
afterEach(() => vi.unstubAllEnvs())

async function started() {
  await vi.waitFor(() => expect(spawn).toHaveBeenCalled(), { interval: 5 })
}

describe('fixed executable selection', () => {
  it.runIf(windows)('finds the default Antigravity CLI even before PATH refreshes', async () => {
    const local = join(bin, 'Local AppData')
    vi.stubEnv('LOCALAPPDATA', local)
    const agy = join(local, 'agy', 'bin', 'agy.exe')
    installed.add(agy)
    await detectAgents()
    expect(spawn.mock.calls[0].slice(0, 2)).toEqual([agy, ['--version']])
    installed.add(exe('agy'))
    await detectAgents()
    expect(spawn.mock.calls[1][0]).toBe(exe('agy'))
  })

  it('checks only installation without spawning a version probe', async () => {
    installed.add(exe('codex'))
    expect(await hasAgent('codex')).toBe(true)
    expect(await hasAgent('claude')).toBe(false)
    expect(spawn).not.toHaveBeenCalled()
  })

  it('prefers installed ACP adapters, reports versions without leaking probe output and explains missing tools', async () => {
    for (const app of ['codex', 'codex-acp', 'claude', 'agy']) installed.add(exe(app))
    const info = await detectAgents()
    expect(info).toEqual([
      { id: 'codex', available: true, transport: 'acp', version: '1.2.3' },
      { id: 'claude', available: true, transport: 'cli', version: '1.2.3' },
      { id: 'antigravity', available: true, transport: 'acp', version: '1.2.3' },
      { id: 'opencode', available: false, detail: expect.stringContaining('opencode.ai') }
    ])
    expect(spawn.mock.calls.map((c) => c[1])).toEqual([['--version'], ['--version'], ['--version']])
  })

  it('does not execute user-selected binaries, arbitrary options or cancelled requests', async () => {
    installed.add(exe('codex'))
    await expect(runExternal({ ...request, id: 'other' as 'codex' })).rejects.toThrow()
    await expect(runExternal({ ...request, model: '--sandbox=unsafe' })).rejects.toThrow()
    controller.abort()
    await expect(runExternal(request)).rejects.toThrow()
    expect(spawn).not.toHaveBeenCalled()
  })
})

describe('native JSON clients', () => {
  it('never acknowledges a failed launch or a late spawn after cancellation', async () => {
    installed.add(exe('codex'))
    const failed = runExternal(request)
    await started()
    child.emit('error', new Error('ENOENT'))
    await expect(failed).rejects.toThrow('Cannot start codex')
    expect(request.onConnected).not.toHaveBeenCalled()
    spawn.mockClear()
    const cancelled = runExternal(request)
    await started()
    controller.abort()
    child.emit('spawn')
    await expect(cancelled).rejects.toThrow()
    expect(request.onConnected).not.toHaveBeenCalled()
  })

  it('recognizes a successful spawn even if it preceded the async launch result', async () => {
    installed.add(exe('claude'))
    spawn.mockImplementationOnce(() => (child = Object.assign(new FakeAgent(), { pid: 12345 })))
    const response = runExternal({ ...request, id: 'claude' })
    await started()
    expect(request.onConnected).toHaveBeenCalledExactlyOnceWith(request.model)
    child.send({ type: 'result', subtype: 'success', result: 'done' })
    child.close()
    await expect(response).resolves.toMatchObject({ text: 'done' })
  })

  it('sends a Codex task over stdin and uses only the last complete message with actual usage', async () => {
    installed.add(exe('codex'))
    const response = runExternal(request)
    await started()
    const [file, args, config] = spawn.mock.calls[0]
    expect(file).toBe(exe('codex'))
    expect(args).toEqual(
      expect.arrayContaining([
        'exec',
        '--json',
        '--sandbox',
        'read-only',
        'shell_tool',
        '--model',
        request.model,
        '-'
      ])
    )
    expect(args.join(' ')).not.toMatch(/dangerous|bypass|yolo|%PATH%/)
    expect(config).toMatchObject({ cwd, shell: false, windowsHide: true })
    expect(config.env).not.toHaveProperty('WORKER_BEARER_TOKEN')
    expect(config.env).not.toHaveProperty('NODE_OPTIONS')
    expect(child.written).toBe(prompt)
    expect(request.onConnected).not.toHaveBeenCalled()
    child.emit('spawn')
    expect(request.onConnected).toHaveBeenCalledExactlyOnceWith(request.model)
    child.send({ type: 'item.completed', item: { type: 'agent_message', text: 'Starting' } })
    child.send({ type: 'item.completed', item: { type: 'reasoning', text: 'private' } })
    child.send({ type: 'item.completed', item: { type: 'agent_message', text: '{"done":true}' } })
    child.stdout.write(
      JSON.stringify({
        type: 'turn.completed',
        usage: { input_tokens: 29, cached_input_tokens: 10, output_tokens: 5 }
      })
    )
    child.close()
    await expect(response).resolves.toEqual({ text: '{"done":true}', input: 29, output: 5 })
    expect(request.onText).not.toHaveBeenCalled()
  })

  it('handles native Claude npm installs without cmd.exe and disables native tools', async () => {
    const program = windows
      ? join(bin, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
      : exe('claude')
    if (windows) installed.add(join(bin, 'claude.cmd'))
    installed.add(program)
    const response = runExternal({ ...request, id: 'claude', maxTokens: 4096 })
    await started()
    const [file, args, config] = spawn.mock.calls[0]
    expect(file).toBe(program)
    expect(args).toEqual(
      expect.arrayContaining([
        '--verbose',
        '--print',
        'stream-json',
        'dontAsk',
        '--safe-mode',
        '--strict-mcp-config',
        '--model',
        request.model
      ])
    )
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(config.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS).toBe('4096')
    expect(child.written).toBe(prompt)
    for (const text of ['pre', 'view'])
      child.send({
        type: 'stream_event',
        event: { type: 'content_block_delta', delta: { type: 'text_delta', text } }
      })
    expect(request.onOutput).toHaveBeenCalledWith(3)
    child.send({
      type: 'assistant',
      message: {
        content: [
          { type: 'thinking', thinking: 'private' },
          { type: 'text', text: 'preview' }
        ]
      }
    })
    child.send({
      type: 'result',
      subtype: 'success',
      result: 'final',
      total_cost_usd: 0.07,
      usage: {
        input_tokens: 3,
        cache_creation_input_tokens: 4,
        cache_read_input_tokens: 5,
        output_tokens: 6
      }
    })
    child.close()
    await expect(response).resolves.toEqual({ text: 'final', input: 12, output: 6, usd: 0.07 })
    expect(request.onOutput).toHaveBeenLastCalledWith(7)
    expect(request.onText).not.toHaveBeenCalled()
  })

  it('uses Claude structured output instead of incidental assistant or display text', async () => {
    installed.add(exe('claude'))
    const response = runExternal({ ...request, id: 'claude' })
    await started()
    child.send({ type: 'assistant', message: { content: [{ type: 'text', text: 'draft' }] } })
    child.send({
      type: 'result',
      subtype: 'success',
      result: 'See structured output',
      structured_output: { answer: 'final' }
    })
    child.close()
    await expect(response).resolves.toMatchObject({ text: '{"answer":"final"}' })
    expect(request.onText).not.toHaveBeenCalled()
  })

  it.each(['incomplete', 'malformed', 'nonzero'])(
    'rejects %s responses without reflecting raw diagnostics',
    async (failure) => {
      installed.add(exe('codex'))
      const response = runExternal(request)
      await started()
      child.stderr.write('secret diagnostic')
      child.send({ type: 'item.completed', item: { type: 'agent_message', text: 'partial' } })
      if (failure === 'malformed') child.stdout.write('secret non-JSON\n')
      if (failure === 'nonzero') child.send({ type: 'turn.completed' })
      child.close(failure === 'nonzero' ? 1 : 0)
      await expect(response).rejects.toThrow(/^(?!.*secret).+/)
    }
  )
})

async function openAcp(extra = {}) {
  await started()
  expect(child.messages()[0]).toMatchObject({
    method: 'initialize',
    params: { protocolVersion: 1, clientCapabilities: {} }
  })
  child.reply({ protocolVersion: 1 })
  expect(child.messages()[1]).toMatchObject({
    method: 'session/new',
    params: { cwd, mcpServers: [] }
  })
  child.reply({ sessionId, ...extra })
}
describe('ACP v1 client', () => {
  it('reports the adapter default model when no model override is requested', async () => {
    installed.add(exe('codex-acp'))
    const response = runExternal({ ...request, model: undefined })
    await openAcp({ models: { currentModelId: 'codex/default' } })
    expect(request.onConnected).toHaveBeenCalledExactlyOnceWith('codex/default')
    child.close(1)
    await expect(response).rejects.toThrow('disconnected')
  })

  it.each([
    ['codex', 'codex-acp'],
    ['claude', 'claude-agent-acp'],
    ['antigravity', 'agy'],
    ['opencode', 'opencode']
  ] as const)(
    'configures %s and isolates text, permissions and usage by session',
    async (id, command) => {
      installed.add(exe(command))
      const response = runExternal({ ...request, id })
      await openAcp({
        configOptions: [
          { id: 'mode', category: 'mode', currentValue: 'auto', options: [{ value: 'read-only' }] },
          { id: 'choose-model', category: 'model' }
        ]
      })
      expect(spawn.mock.calls[0][1]).toEqual(command.endsWith('-acp') ? [] : ['acp'])
      expect(child.messages().at(-1)).toMatchObject({
        method: 'session/set_config_option',
        params: { sessionId, configId: 'mode', value: 'read-only' }
      })
      child.reply({ configOptions: [] })
      expect(child.messages().at(-1)).toMatchObject({
        method: 'session/set_config_option',
        params: { sessionId, configId: 'choose-model', value: request.model }
      })
      expect(request.onConnected).not.toHaveBeenCalled()
      child.reply({ configOptions: [] })
      expect(request.onConnected).toHaveBeenCalledExactlyOnceWith(request.model)
      const turn = child.messages().at(-1)
      expect(turn).toMatchObject({
        method: 'session/prompt',
        params: { sessionId, prompt: [{ type: 'text', text: prompt }] }
      })
      child.permission(91, 'read')
      expect(child.messages().at(-1)).toMatchObject({
        id: 91,
        result: { outcome: { outcome: 'selected', optionId: 'no' } }
      })
      child.rpc({ method: 'terminal/create', id: 92, params: { sessionId } })
      expect(child.messages().at(-1)).toMatchObject({ id: 92, error: { code: -32601 } })
      const text = (value: string) => ({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: value }
      })
      child.update(text('unrelated'), 'another-session')
      child.update({ ...text('private'), sessionUpdate: 'agent_thought_chunk' })
      child.update({ ...text('starting'), messageId: 'first' })
      child.update({ ...text('ready '), messageId: 'final' })
      const bytes = Buffer.from(
        JSON.stringify({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { sessionId, update: text('🙂') }
        }) + '\n'
      )
      const offset = bytes.indexOf('🙂') + 2
      child.stdout.write(bytes.subarray(0, offset))
      child.stdout.write(bytes.subarray(offset))
      child.update({
        sessionUpdate: 'usage_update',
        used: 1000,
        size: 6000,
        cost: { amount: 0.01, currency: 'USD' }
      })
      child.rpc({
        id: turn.id,
        result: { stopReason: 'end_turn', usage: { inputTokens: 9, outputTokens: 2 } }
      })
      child.close()
      await expect(response).resolves.toEqual({ text: 'ready 🙂', input: 9, output: 2, usd: 0.01 })
      expect(request.onOutput).toHaveBeenLastCalledWith('startingready 🙂'.length)
      expect(request.approve).not.toHaveBeenCalled()
      expect(request.onText).not.toHaveBeenCalled()
    }
  )

  it('forwards read permission once and rejects writes, persistent choices and foreign sessions', async () => {
    installed.add(exe('agy'))
    const response = runExternal({ ...request, id: 'antigravity', locked: false })
    await openAcp()
    expect(child.messages().at(-1)).toMatchObject({
      method: 'session/set_model',
      params: { modelId: request.model }
    })
    child.reply({})
    const turn = child.messages().at(-1)
    child.rpc({
      method: 'session/request_permission',
      id: 1,
      params: { sessionId: 'other', toolCall: { kind: 'read' }, options }
    })
    expect(child.messages().at(-1)).toHaveProperty('error')
    child.permission(2, 'edit')
    child.permission(3, 'read', [options[0]])
    child.permission(4, 'read')
    await vi.waitFor(() => expect(child.messages().at(-1).id).toBe(4), { interval: 5 })
    expect(
      child
        .messages()
        .slice(-3)
        .map((m) => m.result.outcome)
    ).toEqual([
      { outcome: 'selected', optionId: 'no' },
      { outcome: 'cancelled' },
      { outcome: 'selected', optionId: 'yes' }
    ])
    expect(request.approve).toHaveBeenCalledOnce()
    child.update({
      sessionUpdate: 'tool_call',
      kind: 'read',
      toolCallId: 'r',
      status: 'in_progress',
      rawInput: { secret: 'do not forward' }
    })
    child.update({ sessionUpdate: 'tool_call_update', toolCallId: 'r', status: 'completed' })
    child.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'yes' } })
    child.rpc({ id: turn.id, result: { stopReason: 'end_turn' } })
    child.close()
    await expect(response).resolves.toEqual({ text: 'yes' })
    const events = vi.mocked(request.onTool).mock.calls.map((c) => c[0])
    expect(events).toEqual([
      { name: 'read', id: expect.any(String), state: 'start' },
      { name: 'read', id: events[0].id, state: 'done' }
    ])
    expect(request.onText).toHaveBeenCalledWith('yes')
  })

  it('cancels the active prompt, pending approval and tool cleanly', async () => {
    installed.add(exe('opencode'))
    const approve = vi.fn(() => new Promise<boolean>(() => {}))
    const response = runExternal({
      ...request,
      id: 'opencode',
      model: undefined,
      locked: false,
      approve
    })
    await openAcp()
    child.update({ sessionUpdate: 'tool_call', toolCallId: 'r', kind: 'read' })
    child.permission(6, 'read')
    await vi.waitFor(() => expect(approve).toHaveBeenCalledOnce(), { interval: 5 })
    controller.abort(new Error('stopped'))
    child.close()
    await expect(response).rejects.toThrow('stopped')
    expect(child.messages().slice(-2)).toMatchObject([
      { method: 'session/cancel', params: { sessionId } },
      { id: 6, result: { outcome: { outcome: 'cancelled' } } }
    ])
    expect(request.onTool).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'error' }))
  })

  it('refuses a permissive mode when no safe alternative is advertised', async () => {
    installed.add(exe('claude-agent-acp'))
    const response = runExternal({ ...request, id: 'claude' })
    await openAcp({
      modes: { currentModeId: 'bypassPermissions', availableModes: [{ id: 'bypassPermissions' }] }
    })
    child.close()
    await expect(response).rejects.toThrow('permission-restricted')
    expect(child.written).not.toContain('session/prompt')
  })

  it('never retries a failed ACP handshake as a native paid request', async () => {
    installed.add(exe('codex'))
    installed.add(exe('codex-acp'))
    const response = runExternal(request)
    await started()
    child.reply({ protocolVersion: 2 })
    child.close()
    await expect(response).rejects.toThrow('ACP v1')
    expect(spawn).toHaveBeenCalledOnce()
  })
})
