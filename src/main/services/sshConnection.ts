import { dialog } from 'electron'
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Client, type ConnectConfig, type SFTPWrapper } from 'ssh2'
import { defErrSimple, fail, formatBi, isAppError } from '@shared/errors/appError'
import type { SshHostDraft, SshRequest, SshResult } from '@shared/sshWorkspace'
import {
  bindSshDirectory,
  hostFingerprint,
  parseSshConfig,
  removeSshHost,
  resolveSshLogin,
  saveSshHost,
  sshCatalog,
  sshDirectory,
  sshErrors,
  sshHost,
  trustSshHost
} from './sshHosts'
import { browseRemote, checkRemoteRoot, SshWorkspace } from './sshWorkspace'

const hostPrompt = defErrSimple(
  'ssh.hostPrompt',
  '首次连接此服务器。请向管理员核对以下 SHA256 指纹，确认匹配后再信任。',
  'First connection to this server. Verify the SHA256 fingerprint independently with its administrator before trusting it.'
)
const trust = defErrSimple('ssh.trust', '信任并连接', 'Trust and connect')
const cancel = defErrSimple('ssh.cancel', '取消', 'Cancel')

async function confirmFingerprint(host: string, fingerprint: string) {
  const answer = await dialog.showMessageBox({
    type: 'warning',
    title: 'SSH',
    message: formatBi(hostPrompt),
    detail: host + '\n\n' + fingerprint,
    buttons: [formatBi(cancel), formatBi(trust)],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  })
  return answer.response === 1
}

async function authentication(login: SshHostDraft): Promise<ConnectConfig> {
  if (login.auth === 'password') return { password: login.secret }
  if (login.auth === 'agent') {
    const agent =
      process.env.SSH_AUTH_SOCK ||
      (process.platform === 'win32' ? '\\\\.\\pipe\\openssh-ssh-agent' : '')
    if (!agent) throw fail(sshErrors.auth)
    return { agent, agentForward: false }
  }
  try {
    const path = login.identityFile!
    const info = await stat(path)
    if (!info.isFile() || info.size > 1024 * 1024) throw fail(sshErrors.key)
    return { privateKey: await readFile(path), passphrase: login.secret }
  } catch {
    throw fail(sshErrors.key)
  }
}

export interface SshConnection {
  client: Client
  sftp: SFTPWrapper
  close: () => void
  readonly closed: boolean
}

/** One connection per dialog operation or task. Never reconnect and replay a
 * write/command after a disconnect. Interactive trust lives exclusively here. */
export async function connectSsh(
  draft: SshHostDraft,
  interactive: boolean,
  signal?: AbortSignal
): Promise<SshConnection> {
  signal?.throwIfAborted()
  const login = await resolveSshLogin(draft)
  const auth = await authentication(login)
  const pinned = hostFingerprint(login)
  if (!interactive && !pinned) throw fail(sshErrors.denied)
  signal?.throwIfAborted()
  const client = new Client()
  return new Promise((resolve, reject) => {
    let closed = false
    let failure: Error | undefined
    const close = () => {
      if (closed) return
      closed = true
      signal?.removeEventListener('abort', stop)
      client.destroy()
    }
    const stop = () => {
      close()
      reject(signal?.reason ?? failure ?? fail(sshErrors.offline))
    }
    signal?.addEventListener('abort', stop, { once: true })
    client.on('error', (err: Error & { level?: string }) => {
      if (err.level === 'client-authentication') failure ??= fail(sshErrors.auth)
      stop()
    })
    client.once('close', stop)
    client.once('ready', () => {
      if (closed) return
      const timer = setTimeout(stop, 15000)
      timer.unref()
      client.sftp((error, sftp) => {
        clearTimeout(timer)
        if (closed) return
        if (error) {
          failure = fail(sshErrors.sftp)
          stop()
          return
        }
        sftp.on('error', stop)
        sftp.once('close', stop)
        resolve({
          client,
          sftp,
          close,
          get closed() {
            return closed
          }
        })
      })
    })
    try {
      client.connect({
        host: login.host,
        username: login.username,
        port: login.port,
        ...auth,
        readyTimeout: interactive ? 60000 : 15000,
        keepaliveInterval: 15000,
        keepaliveCountMax: 3,
        hostVerifier: (key: Buffer, verify: (ok: boolean) => void) => {
          const fingerprint =
            'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '')
          const check = async () => {
            if (pinned) {
              if (pinned !== fingerprint) throw fail(sshErrors.changed)
              return
            }
            if (
              !interactive ||
              !(await confirmFingerprint(login.host + ':' + login.port, fingerprint))
            )
              throw fail(sshErrors.denied)
            if (!closed) trustSshHost(login, fingerprint)
          }
          void check().then(
            () => {
              if (!closed) verify(true)
            },
            (error) => {
              failure = isAppError(error) ? error : fail(sshErrors.denied)
              if (!closed) verify(false)
            }
          )
        }
      })
    } catch {
      failure = fail(login.auth === 'key' ? sshErrors.key : sshErrors.auth)
      stop()
    }
  })
}

export async function openSshWorkspace(workspace: string, signal: AbortSignal) {
  const dir = sshDirectory(workspace)
  const connection = await connectSsh(sshHost(dir.hostId), false, signal)
  try {
    const remote = new SshWorkspace(dir, connection)
    await remote.assertRoot()
    signal.throwIfAborted()
    return remote
  } catch (error) {
    connection.close()
    throw error
  }
}

async function chooseFile() {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    defaultPath: join(homedir(), '.ssh')
  })
  return result.canceled ? undefined : result.filePaths[0]
}

export async function manageSsh(input: SshRequest): Promise<SshResult> {
  try {
    switch (input?.action) {
      case 'catalog':
        return sshCatalog()
      case 'save': {
        const host = await saveSshHost(input.draft)
        return { ...sshCatalog(), host }
      }
      case 'delete':
        removeSshHost(input.hostId)
        return sshCatalog()
      case 'pick-key': {
        const keyPath = await chooseFile()
        return keyPath ? { keyPath } : { cancelled: true }
      }
      case 'import': {
        const path = input.pickFile ? await chooseFile() : join(homedir(), '.ssh', 'config')
        if (!path) return { cancelled: true }
        try {
          const info = await stat(path)
          if (!info.isFile() || info.size > 1024 * 1024) throw fail(sshErrors.config)
          const imported = parseSshConfig(await readFile(path, 'utf8'))
          if (!imported.length) throw fail(sshErrors.config)
          return { imported }
        } catch {
          throw fail(sshErrors.config)
        }
      }
      case 'test': {
        const connection = await connectSsh(input.draft, true)
        connection.close()
        return {}
      }
      case 'bind':
      case 'browse': {
        const host = sshHost(input.hostId)
        const connection = await connectSsh(host, true)
        try {
          if (input.action === 'browse')
            return { folder: await browseRemote(connection, input.path) }
          const root = await checkRemoteRoot(connection, input.path)
          if (typeof input.writable !== 'boolean') throw fail(sshErrors.invalid)
          const directory = bindSshDirectory(host, root, input.writable)
          return { ...sshCatalog(), directory }
        } finally {
          connection.close()
        }
      }
      default:
        throw fail(sshErrors.invalid)
    }
  } catch (err) {
    // Never surface ssh2 debug information, key material, or raw IPC arguments.
    return { error: isAppError(err) ? err.message : formatBi(sshErrors.offline) }
  }
}
