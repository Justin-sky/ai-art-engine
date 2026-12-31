import { safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { SshCatalog, SshDirectory, SshHost, SshHostDraft } from '@shared/sshWorkspace'
import { defErrSimple, fail } from '@shared/errors/appError'
import { readJsonFile, writeJsonAtomic } from '../repositories/jsonFile'
import { dshHome } from './dshPaths'

export const sshErrors = {
  invalid: defErrSimple(
    'ssh.invalid',
    '请检查主机别名、地址、端口、用户名和认证方式。',
    'Check the host alias, address, port, username and authentication method.'
  ),
  missing: defErrSimple(
    'ssh.missing',
    'SSH 主机或远程目录已移除，请重新添加。',
    'This SSH host or directory was removed. Add it again.'
  ),
  secret: defErrSimple(
    'ssh.secret',
    '无法使用系统加密存储，请检查系统密钥环。',
    'Secure storage is unavailable. Check the OS keyring.'
  ),
  key: defErrSimple(
    'ssh.key',
    '无法读取私钥。请检查文件和口令。',
    'Cannot open the private key. Check the file and passphrase.'
  ),
  config: defErrSimple(
    'ssh.config',
    '没有可导入的主机。请选择包含 Host 和 HostName 的 OpenSSH 配置文件。',
    'No hosts to import. Select an OpenSSH config with Host and HostName entries.'
  ),
  duplicate: defErrSimple(
    'ssh.duplicate',
    '主机别名已存在，请更换别名或编辑已有主机。',
    'Alias already exists. Choose another alias or edit the existing host.'
  ),
  changed: defErrSimple(
    'ssh.changed',
    'SSH 服务器指纹已变更，已停止连接。请在服务器上核实后重新添加主机。',
    'SSH host key changed. Connection blocked. Verify it independently before re-adding the host.'
  ),
  denied: defErrSimple(
    'ssh.denied',
    '未信任该服务器指纹，已取消连接。',
    'SSH host key not trusted. Connection cancelled.'
  ),
  offline: defErrSimple(
    'ssh.offline',
    'SSH 连接失败或已断开。请检查主机地址、端口和网络。',
    'SSH connection failed or was lost. Check the host, port and network.'
  ),
  auth: defErrSimple(
    'ssh.auth',
    'SSH 认证失败，请检查用户名、密码、私钥或 SSH Agent。',
    'SSH authentication failed. Check the user, password, private key or SSH agent.'
  ),
  sftp: defErrSimple(
    'ssh.sftp',
    'SFTP 不可用，请检查服务器和目录权限。',
    'SFTP unavailable. Check the server and directory permissions.'
  ),
  path: defErrSimple(
    'ssh.path',
    '远程路径不可用。请选择工程目录，避免越界、链接和敏感文件。',
    'Invalid remote path. Choose a project directory and avoid links, sensitive files and paths outside it.'
  ),
  readonly: defErrSimple(
    'ssh.readonly',
    '远程工作目录为只读，不能写入或执行命令。',
    'The SSH workspace is read-only. Writes and commands are disabled.'
  ),
  unsupported: defErrSimple(
    'ssh.unsupported',
    '当前操作只适用于本机目录，请在 SSH 工程中使用常规对话或代理工作流。',
    'This operation requires a local workspace. Use chat or an agent workflow in SSH projects.'
  ),
  conflict: defErrSimple(
    'ssh.conflict',
    '远程文件已变化，请重新读取后再修改。',
    'The remote file changed. Read it again before editing.'
  ),
  uncertain: defErrSimple(
    'ssh.uncertain',
    '远端操作未确认完成，请检查服务器状态后再试。',
    'Remote operation was not confirmed. Check the server before retrying.'
  )
}

interface StoredHost extends Omit<SshHost, 'hasSecret'> {
  sealed?: string
}
interface Database {
  hosts: StoredHost[]
  directories: Omit<SshDirectory, 'alias'>[]
  fingerprints: Record<string, string>
}

function storeFile() {
  return join(dshHome(), 'ssh-workspaces.json')
}

function load(): Database {
  const file = storeFile()
  if (!existsSync(file)) return { hosts: [], directories: [], fingerprints: {} }
  const db = readJsonFile<Database>(file)
  if (!Array.isArray(db.hosts) || !Array.isArray(db.directories) || !db.fingerprints)
    throw fail(sshErrors.invalid)
  return db
}

function persist(db: Database) {
  mkdirSync(dshHome(), { recursive: true, mode: 0o700 })
  writeJsonAtomic(storeFile(), db)
}

const aliasPattern = /^[^\s\p{C}/*?!\\]{1,80}$/u
const hostPattern = /^(?!-)[a-zA-Z0-9_.:-]{1,253}$/
function normalize(draft: SshHostDraft): Omit<StoredHost, 'id' | 'sealed'> {
  const alias = draft.alias?.trim(),
    host = draft.host
      ?.trim()
      .toLowerCase()
      .replace(/^\[([\da-f:.]+)\]$/, '$1'),
    username = draft.username?.trim()
  const { port, auth } = draft
  if (
    !alias ||
    /[/\\\p{C}]/u.test(alias) ||
    alias.length > 80 ||
    !host ||
    !hostPattern.test(host) ||
    !username ||
    !/^[^\p{C}\s@]{1,128}$/u.test(username) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !['agent', 'key', 'password'].includes(auth) ||
    (draft.secret !== undefined && (typeof draft.secret !== 'string' || draft.secret.length > 8192))
  )
    throw fail(sshErrors.invalid)
  if (auth === 'key') {
    const path = draft.identityFile?.trim()
    if (!path || !isAbsolute(path) || /^[\\/]{2}|[\r\n\0]/.test(path)) throw fail(sshErrors.key)
    return { alias, host, port, username, auth, identityFile: path }
  }
  return { alias, host, port, username, auth }
}

function view(record: StoredHost): SshHost {
  return { id: record.id, ...normalize(record), hasSecret: !!record.sealed }
}

export function sshCatalog(): SshCatalog {
  const db = load()
  const hosts = db.hosts.map(view)
  return {
    hosts,
    directories: db.directories.flatMap((dir) => {
      const host = hosts.find((h) => h.id === dir.hostId)
      return host ? [{ ...dir, alias: host.alias }] : []
    })
  }
}

export function sshHost(id: string): SshHost {
  const record = load().hosts.find((h) => h.id === id)
  if (!record) throw fail(sshErrors.missing)
  return view(record)
}

export function sshDirectory(workspace: string): SshDirectory {
  const found = sshCatalog().directories.find((d) => d.workspace === workspace)
  if (!found) throw fail(sshErrors.missing)
  return found
}

export function bindSshDirectory(host: SshHost, path: string, writable: boolean): SshDirectory {
  const db = load()
  const live = db.hosts.find((h) => h.id === host.id)
  if (!live || !sameEndpoint(live, host)) throw fail(sshErrors.missing)
  const permission = writable === true
  let dir = db.directories.find(
    (d) => d.hostId === host.id && d.path === path && d.writable === permission
  )
  if (!dir) {
    dir = { hostId: host.id, path, writable: permission, workspace: 'ssh://' + randomUUID() }
    db.directories.push(dir)
    persist(db)
  }
  return { ...dir, alias: live.alias }
}

async function requireStorage() {
  if (
    !(await safeStorage.isAsyncEncryptionAvailable()) ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    throw fail(sshErrors.secret)
}

function sameEndpoint(a: SshHostDraft, b: SshHostDraft) {
  return a.host === b.host && a.port === b.port && a.username === b.username
}
function canReuse(current: StoredHost | undefined, draft: SshHostDraft) {
  return (
    current &&
    sameEndpoint(current, draft) &&
    current.auth === draft.auth &&
    current.identityFile === draft.identityFile
  )
}
function existing(id?: string) {
  if (id === undefined) return
  const record = load().hosts.find((h) => h.id === id)
  if (!record) throw fail(sshErrors.missing)
  return record
}

export async function resolveSshLogin(draft: SshHostDraft): Promise<SshHostDraft> {
  const data = normalize(draft)
  const old = existing(draft.id)
  if (data.auth === 'agent') return data
  let secret = draft.secret
  if (!secret && !draft.clearSecret && canReuse(old, data) && old?.sealed) {
    await requireStorage()
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(old.sealed, 'base64'))
    const saved = JSON.parse(result)
    if (!canReuse(saved, data) || saved.id !== old.id || typeof saved.secret !== 'string')
      throw fail(sshErrors.secret)
    secret = saved.secret
  }
  if (data.auth === 'password' && !secret) throw fail(sshErrors.auth)
  return { ...data, secret }
}

export async function saveSshHost(draft: SshHostDraft): Promise<SshHost> {
  const data = normalize(draft)
  const previous = existing(draft.id)
  // Changing the endpoint or remote user never redirects an existing chat.
  const id = previous && sameEndpoint(previous, data) ? previous.id : randomUUID()
  const next: StoredHost = { id, ...data }
  if (data.auth !== 'agent') {
    if (draft.secret) {
      await requireStorage()
      next.sealed = (
        await safeStorage.encryptStringAsync(JSON.stringify({ ...next, secret: draft.secret }))
      ).toString('base64')
    } else if (!draft.clearSecret && canReuse(previous, data)) next.sealed = previous?.sealed
    if (data.auth === 'password' && !next.sealed) throw fail(sshErrors.auth)
  }
  const db = load()
  const current = db.hosts.find((h) => h.id === draft.id)
  if (JSON.stringify(current) !== JSON.stringify(previous)) throw fail(sshErrors.conflict)
  if (db.hosts.some((h) => h.id !== draft.id && h.alias.toLowerCase() === data.alias.toLowerCase()))
    throw fail(sshErrors.duplicate)
  if (current) {
    db.hosts[db.hosts.indexOf(current)] = next
    if (id !== current.id) db.directories = db.directories.filter((d) => d.hostId !== current.id)
  } else db.hosts.push(next)
  persist(db)
  return view(next)
}

const endpoint = (d: SshHostDraft) => '[' + d.host.toLowerCase() + ']:' + d.port
export function removeSshHost(id: string) {
  const db = load()
  const old = db.hosts.find((h) => h.id === id)
  if (!old) throw fail(sshErrors.missing)
  db.hosts = db.hosts.filter((h) => h.id !== id)
  db.directories = db.directories.filter((d) => d.hostId !== id)
  if (!db.hosts.some((h) => endpoint(h) === endpoint(old))) delete db.fingerprints[endpoint(old)]
  persist(db)
}

export function hostFingerprint(login: SshHostDraft) {
  return load().fingerprints[endpoint(login)]
}
export function trustSshHost(login: SshHostDraft, fingerprint: string) {
  const db = load()
  const key = endpoint(login)
  if (db.fingerprints[key] && db.fingerprints[key] !== fingerprint) throw fail(sshErrors.changed)
  db.fingerprints[key] = fingerprint
  persist(db)
}

// OpenSSH Host patterns support '*' and '?' and a matching exclusion takes priority.
// Avoid building a regular expression from the imported file.
function matchesAlias(pattern: string, name: string) {
  let p = 0,
    n = 0,
    star = -1,
    backtrack = 0
  while (n < name.length) {
    if (pattern[p] === '?' || pattern[p] === name[n]) {
      p++
      n++
    } else if (pattern[p] === '*') {
      star = p++
      backtrack = n
    } else if (star >= 0) {
      p = star + 1
      n = ++backtrack
    } else return false
  }
  while (pattern[p] === '*') p++
  return p === pattern.length
}
function appliesTo(patterns: string[], name: string) {
  let included = false
  for (const value of patterns) {
    if (value.startsWith('!')) {
      if (matchesAlias(value.slice(1), name)) return false
    } else if (!included && matchesAlias(value, name)) included = true
  }
  return included
}

// Parse only declarative options. Never execute Match exec, ProxyCommand,
// LocalCommand, or interpolate shell expressions from imported config files.
export function parseSshConfig(
  source: string,
  home = homedir(),
  localUser = userInfo().username
): SshHostDraft[] {
  const blocks: { patterns: string[]; settings: Map<string, string> }[] = []
  let settings: Map<string, string> | undefined = new Map()
  blocks.push({ patterns: ['*'], settings })
  for (const line of source.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = /^\s*([a-z]+)(?:\s*=\s*|\s+)(.+?)\s*$/i.exec(line)
    if (!m) continue
    const key = m[1].toLowerCase()
    const values = (m[2].match(/"(?:[^"\\]|\\.)*"|'[^']*'|[^\s#]+|#.*/g) ?? [])
      .filter((token) => !token.startsWith('#'))
      .map((v) => v.replace(/^(['"])(.*)\1$/, '$2'))
    if (key === 'match') {
      settings = undefined
      continue
    }
    if (key === 'host') {
      settings = new Map()
      blocks.push({ patterns: values, settings })
    } else if (settings && !settings.has(key) && values.length) settings.set(key, values.join(' '))
  }
  const names = new Map<string, string>()
  for (const block of blocks) {
    block.patterns = block.patterns.map((pattern) => {
      const lower = pattern.toLowerCase()
      if (names.size < 300 && aliasPattern.test(pattern) && !names.has(lower))
        names.set(lower, pattern)
      return lower
    })
  }
  const hosts: SshHostDraft[] = []
  for (const [lower, alias] of names) {
    const options = new Map<string, string>()
    for (const block of blocks) {
      if (!appliesTo(block.patterns, lower)) continue
      for (const [key, value] of block.settings) if (!options.has(key)) options.set(key, value)
    }
    if (['proxycommand', 'proxyjump'].some((k) => options.has(k) && options.get(k) !== 'none'))
      continue
    const host = (options.get('hostname') ?? alias).replaceAll('%h', alias)
    const port = Number(options.get('port') ?? 22)
    const username = options.get('user') ?? localUser
    let keyPath = options.get('identityfile')
    if (keyPath === 'none') keyPath = undefined
    const expand = keyPath
      ?.replace(/^~(?=[\\/]|$)/, () => home)
      .replace(
        /%[dhrup]/g,
        (k) =>
          ({
            '%d': home,
            '%h': host,
            '%r': username,
            '%u': localUser,
            '%p': String(port)
          })[k]!
      )
    const entry: SshHostDraft = {
      alias,
      host,
      port,
      username,
      auth: expand ? 'key' : 'agent',
      ...(expand ? { identityFile: expand } : {})
    }
    try {
      hosts.push(normalize(entry))
    } catch {
      /* Ignore malformed or unsupported local paths. */
    }
  }
  return hosts
}
