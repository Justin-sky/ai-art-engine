import { safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { mkdir, readFile, rm } from 'node:fs/promises'
import type { AgentConnection, AgentCatalog } from '@shared/agents'
import { defErrSimple, fail, formatBi } from '@shared/errors/appError'
import { dshHome } from '../services/dshPaths'
import { writeJsonAtomic } from '../repositories/jsonFile'
import { detectAgents } from './externalTransport'
import { connection, readCatalog, type RemoteCredentials } from './teamRemote'

const unavailable = defErrSimple(
  'agents.credentials',
  '系统凭据存储不可用，请检查系统密钥环或重新连接。',
  'Secure storage is unavailable. Check your OS keyring or reconnect.'
)
const reconnect = defErrSimple(
  'agents.reconnect',
  '请先连接 Agent 服务器。',
  'Connect an agent server first.'
)
const file = () => join(dshHome(), 'agent-connection.json')
let revision = 0

async function requireStorage() {
  if (
    !(await safeStorage.isAsyncEncryptionAvailable()) ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    throw fail(unavailable)
}

async function stored(): Promise<RemoteCredentials | undefined> {
  const data = await readFile(file(), 'utf8').catch((err) => {
    if (err.code === 'ENOENT') return
    throw fail(unavailable)
  })
  if (!data) return
  try {
    await requireStorage()
    const { result } = await safeStorage.decryptStringAsync(
      Buffer.from(JSON.parse(data).sealed, 'base64')
    )
    const saved = JSON.parse(result)
    if (typeof saved.serverId !== 'string') throw fail(unavailable)
    return { ...connection(saved), serverId: saved.serverId }
  } catch {
    throw fail(unavailable)
  }
}
export async function remoteCredentials() {
  const server = await stored()
  if (!server) throw fail(reconnect)
  return server
}

/** Never put the token, or a token-derived identifier, in IPC responses or history. */
export async function agentCatalog(input?: AgentConnection | null): Promise<AgentCatalog> {
  const version = input === undefined ? revision : ++revision
  const agents = await detectAgents()
  try {
    if (input === null) {
      if (version === revision) await rm(file(), { force: true })
      return { agents }
    }
    const saved =
      input === undefined ? await stored() : { ...connection(input), serverId: randomUUID() }
    if (!saved) return { agents }
    const remote = await readCatalog(saved).catch((e) => {
      if (input) throw e
      // An offline account must still be removable. Never return its credential.
      return {
        url: saved.url,
        serverId: saved.serverId,
        projects: [],
        agents: [],
        error: e instanceof Error && e.name === 'AppError' ? e.message : formatBi(reconnect)
      }
    })
    if (input) {
      await requireStorage()
      const sealed = await safeStorage.encryptStringAsync(JSON.stringify(saved))
      await mkdir(dshHome(), { recursive: true })
      if (version !== revision) throw fail(reconnect)
      writeJsonAtomic(file(), { sealed: sealed.toString('base64') })
    }
    return { agents, remote }
  } catch (e) {
    return {
      agents,
      error: e instanceof Error && e.name === 'AppError' ? e.message : formatBi(reconnect)
    }
  }
}
