import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { externalIds, type ExternalAgentId } from '../../shared/agents'
import { sanitizeToolCardText } from '../../shared/piToolCard'
import { prepareModelProbe, terminate } from './externalTransportProcess'

type Row = Record<string, unknown>
const row = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(row) : [])
const maxBytes = 4 * 1024 * 1024

// Only expose IDs accepted by the external runner. Never pass through display labels,
// account details, raw diagnostics or entire configuration objects.
function modelIds(values: unknown[]): string[] {
  const ids = new Set<string>()
  for (const value of values) {
    if (
      typeof value === 'string' &&
      value !== 'default' &&
      /^\w[\w./:@+-]{0,127}$/.test(value) &&
      !value.includes('://') &&
      !value.split('/').includes('..') &&
      sanitizeToolCardText(value) === value
    )
      ids.add(value)
    if (ids.size >= 512) break
  }
  return [...ids]
}

async function codexModels(): Promise<string[]> {
  const home = process.env.CODEX_HOME || join(homedir(), '.codex')
  if (!isAbsolute(home)) return []
  const file = join(home, 'models_cache.json')
  const info = await stat(file)
  if (!info.isFile() || info.size > maxBytes) return []
  const cache = row(JSON.parse(await readFile(file, 'utf8')))
  return modelIds(
    rows(cache.models)
      .filter((m) => m.visibility === 'list' || m.visibility === undefined)
      .map((m) => m.slug)
  )
}

function acpModels(session: Row): string[] {
  const model = rows(session.configOptions).find((o) => o.category === 'model' || o.id === 'model')
  if (model) {
    const options = rows(model.options).flatMap((o) =>
      Array.isArray(o.options) ? rows(o.options) : [o]
    )
    const ids = modelIds(options.map((o) => o.value))
    if (ids.length) return ids
  }
  const legacy = row(session.models)
  const ids = modelIds(rows(legacy.availableModels).map((m) => m.modelId))
  return ids.length ? ids : modelIds([model?.currentValue, legacy.currentModelId])
}

function probe(
  child: ChildProcessWithoutNullStreams,
  transport: 'acp' | 'cli',
  cwd: string,
  signal: AbortSignal
): Promise<string[]> {
  return new Promise((resolve) => {
    let finished = false
    let expected = 1
    let bytes = 0
    let buffer = ''
    const stop = () => finish([])
    function finish(ids: string[]) {
      if (finished) return
      finished = true
      signal.removeEventListener('abort', stop)
      // Let Windows release the temporary cwd before removing it.
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        const kill = setTimeout(() => terminate(child), 250)
        const limit = setTimeout(() => resolve(ids), 1_250)
        child.once('close', () => {
          clearTimeout(kill)
          clearTimeout(limit)
          resolve(ids)
        })
      } else resolve(ids)
      if (!child.stdin.writableEnded) child.stdin.end()
    }
    function send(message: Row) {
      child.stdin.write(JSON.stringify(message) + '\n')
    }
    function receive(line: string) {
      if (finished || !line.trim()) return
      const msg = row(JSON.parse(line))
      if (transport === 'cli') {
        const reply = row(msg.response)
        if (msg.type !== 'control_response' || reply.request_id !== 'models') return
        if (reply.subtype !== 'success') return finish([])
        const models = rows(row(reply.response).models)
        return finish(modelIds(models.map((m) => m.value)))
      }
      if (msg.jsonrpc !== '2.0') return finish([])
      if (typeof msg.method === 'string') {
        if (typeof msg.id === 'string' || typeof msg.id === 'number')
          send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Unsupported' } })
        return
      }
      if (msg.id !== expected) return
      if (msg.error) return finish([])
      const result = row(msg.result)
      if (expected === 1) {
        if (result.protocolVersion !== 1) return finish([])
        expected = 2
        return send({
          jsonrpc: '2.0',
          id: 2,
          method: 'session/new',
          params: { cwd, mcpServers: [] }
        })
      }
      if (typeof result.sessionId !== 'string' || !result.sessionId) return finish([])
      finish(acpModels(result))
    }
    signal.addEventListener('abort', stop, { once: true })
    child.on('error', stop)
    child.stdin.on('error', stop)
    child.stdout.on('error', stop)
    child.stderr.on('error', stop)
    child.stderr.resume()
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (finished) return
      bytes += Buffer.byteLength(chunk)
      if (bytes > maxBytes) return finish([])
      const lines = (buffer + chunk).split('\n')
      buffer = lines.pop()!
      try {
        for (const line of lines) receive(line)
      } catch {
        finish([])
      }
    })
    child.on('close', (code) => {
      if (!finished && code === 0 && (transport === 'cli' || expected === 2)) {
        try {
          receive(buffer)
        } catch {
          return stop()
        }
      }
      stop()
    })
    if (transport === 'cli')
      send({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } })
    else
      send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: 1,
          clientCapabilities: {},
          clientInfo: { name: 'ai-art-engine', version: '1.0.0' }
        }
      })
  })
}

async function discover(id: ExternalAgentId, signal: AbortSignal): Promise<string[]> {
  const client = await prepareModelProbe(id)
  signal.throwIfAborted()
  if (!client) return []
  if (client.transport === 'cache') return codexModels()
  const cwd = await mkdtemp(join(tmpdir(), 'aiart-models-'))
  try {
    signal.throwIfAborted()
    return await probe(client.start(cwd), client.transport, cwd, signal)
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 })
  }
}

// Bound the whole lookup, including slow PATH entries and network-mounted home directories.
function query(id: ExternalAgentId): Promise<string[]> {
  const controller = new AbortController()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      controller.abort()
      resolve([])
    }, 8_000)
    void discover(id, controller.signal)
      .catch(() => [])
      .then((ids) => {
        clearTimeout(timer)
        resolve(ids)
      })
  })
}

const requests = new Map<ExternalAgentId, { expires: number; result: Promise<string[]> }>()

export function invalidateAgentModels(id: ExternalAgentId): void {
  requests.delete(id)
}

/** Nodes using the same client share one short-lived probe. Failures remain retryable. */
export async function listAgentModels(id: ExternalAgentId): Promise<string[]> {
  if (!externalIds.includes(id)) return []
  let request = requests.get(id)
  if (!request || request.expires <= Date.now()) {
    const result = query(id)
    request = { expires: Date.now() + 60_000, result }
    requests.set(id, request)
    void result.then((ids) => {
      if (!ids.length && requests.get(id)?.result === result) requests.delete(id)
    })
  }
  return [...(await request.result)]
}
