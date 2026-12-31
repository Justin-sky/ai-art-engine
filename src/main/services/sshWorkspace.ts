import { randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import type { FileEntryWithStats, Stats, ClientChannel } from 'ssh2'
import type { SshDirectory, SshFolderList } from '@shared/sshWorkspace'
import { fail } from '@shared/errors/appError'
import { checkProjectText, type RsiFiles, type RemoteProjectFiles } from '../agent/rsiWorkspace'
import { sshErrors, sshDirectory } from './sshHosts'
import type { SshConnection } from './sshConnection'

type Reply<T> = (error?: Error | null, result?: T) => void

function call<T>(
  conn: SshConnection,
  start: (result: Reply<T>) => void,
  missing = false
): Promise<T> {
  if (conn.closed) return Promise.reject(fail(sshErrors.offline))
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      conn.close()
      reject(fail(sshErrors.offline))
    }, 20000)
    const done: Reply<T> = (error, result) => {
      clearTimeout(timer)
      if (conn.closed) reject(fail(sshErrors.offline))
      else if (error && !(missing && (error as Error & { code: number }).code === 2))
        reject(fail(sshErrors.sftp))
      else resolve(result as T)
    }
    try {
      start(done)
    } catch {
      done(new Error())
    }
  })
}

const safeName = (name: string) =>
  !!name &&
  name !== '.' &&
  name !== '..' &&
  !/[\p{C}\\/]/u.test(name) &&
  !/^\.(?:git|hg|svn|ssh|aws|azure|gnupg|kube|env)(?:$|\.)/i.test(name)
function cleanAbsolute(raw: string) {
  if (
    typeof raw !== 'string' ||
    raw.length > 4096 ||
    !raw.startsWith('/') ||
    raw.split('/').some((p) => p && !safeName(p))
  )
    throw fail(sshErrors.path)
  return posix.resolve(raw)
}

async function real(conn: SshConnection, path: string) {
  const value = await call<string>(conn, (done) => conn.sftp.realpath(path, done))
  return cleanAbsolute(value)
}
function info(conn: SshConnection, path: string) {
  return call<Stats | undefined>(conn, (done) => conn.sftp.lstat(path, done), true)
}

export async function checkRemoteRoot(conn: SshConnection, raw: string) {
  const path = cleanAbsolute(raw)
  if (path === '/' || (await real(conn, path)) !== path || !(await info(conn, path))?.isDirectory())
    throw fail(sshErrors.path)
  return path
}

export async function browseRemote(conn: SshConnection, input?: string): Promise<SshFolderList> {
  const path = await real(conn, input ? cleanAbsolute(input) : '.')
  const entries = await call<FileEntryWithStats[]>(conn, (done) => conn.sftp.readdir(path, done))
  const folders = entries
    .filter((e) => safeName(e.filename) && e.attrs.isDirectory() && !e.attrs.isSymbolicLink())
    .map((e) => e.filename)
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 2000)
  return { path, folders }
}

function relativeParts(raw: string): string[] {
  if (!raw || raw === '.') return []
  const parts = raw.split('/')
  if (parts.length > 64 || raw.length > 2048 || !parts.every(safeName)) throw fail(sshErrors.path)
  return parts
}

const quoted = (value: string) => "'" + value.replace(/'/g, "'\\''") + "'"

export class SshWorkspace implements RemoteProjectFiles {
  constructor(
    readonly directory: SshDirectory,
    private conn: SshConnection
  ) {}
  get root() {
    return this.directory.path
  }
  get writable() {
    return this.directory.writable
  }
  close() {
    this.conn.close()
  }

  private checkGrant() {
    const grant = sshDirectory(this.directory.workspace)
    if (
      grant.hostId !== this.directory.hostId ||
      grant.path !== this.root ||
      grant.writable !== this.writable
    )
      throw fail(sshErrors.missing)
  }

  async assertRoot() {
    this.checkGrant()
    await checkRemoteRoot(this.conn, this.root)
  }

  /** All file tools use POSIX paths. Refuse links in any component, even
   * when their target currently appears to be inside the project. */
  private async inspect(raw: string, dir = false, createParents = false) {
    this.checkGrant()
    const parts = relativeParts(raw)
    let path = this.root
    let attrs: Stats | undefined
    if (!parts.length && !dir) throw fail(sshErrors.path)
    for (const [i, part] of parts.entries()) {
      path = posix.join(path, part)
      attrs = await info(this.conn, path)
      const directory = dir || i < parts.length - 1
      if (!attrs && createParents && directory) {
        await call<void>(this.conn, (done) => this.conn.sftp.mkdir(path, { mode: 0o755 }, done))
        attrs = await info(this.conn, path)
      }
      if (!attrs && !dir && !createParents) return undefined
      if (!attrs && !directory) return undefined
      if (!attrs || attrs.isSymbolicLink() || !(directory ? attrs.isDirectory() : attrs.isFile()))
        throw fail(sshErrors.path)
    }
    if ((await real(this.conn, path)) !== path) throw fail(sshErrors.path)
    return attrs
  }

  async isDirectory(path: string) {
    this.checkGrant()
    if (!path || path === '.') return true
    const parts = relativeParts(path)
    const parent = parts.slice(0, -1).join('/')
    if (parent) await this.inspect(parent, true)
    const attrs = await info(this.conn, posix.join(this.root, path))
    return !!attrs?.isDirectory() && !attrs.isSymbolicLink()
  }
  async entries(path: string) {
    await this.inspect(path, true)
    const entries = await call<FileEntryWithStats[]>(this.conn, (done) =>
      this.conn.sftp.readdir(posix.join(this.root, path), done)
    )
    this.checkGrant()
    return entries
      .filter((e) => safeName(e.filename) && !e.attrs.isSymbolicLink())
      .map(({ filename, attrs }) => ({
        name: filename,
        isDirectory: () => attrs.isDirectory(),
        isFile: () => attrs.isFile(),
        isSymbolicLink: () => false
      }))
  }

  async read(path: string, budget?: { remaining: number }) {
    const stat = await this.inspect(path)
    if (!stat) return
    if (stat.size > 256 * 1024 || !Number.isSafeInteger(stat.size) || stat.size < 0)
      throw fail(sshErrors.path)
    if (budget && (budget.remaining -= stat.size) < 0) return
    const file = posix.join(this.root, path)
    const { sftp } = this.conn
    const handle = await call<Buffer>(this.conn, (done) => sftp.open(file, 'r', done))
    try {
      const data = Buffer.alloc(stat.size + 1)
      let n = 0
      while (n < data.length) {
        const amount = await call<number>(this.conn, (done) =>
          sftp.read(handle, data, n, data.length - n, n, (err, count) => done(err, count))
        )
        if (!amount) break
        n += amount
      }
      this.checkGrant()
      if (n !== stat.size) throw fail(sshErrors.conflict)
      const text = data.toString('utf8', 0, n)
      if (!Buffer.from(text).equals(data.subarray(0, n))) throw fail(sshErrors.path)
      checkProjectText(text)
      return text
    } finally {
      await call<void>(this.conn, (done) => sftp.close(handle, done))
    }
  }

  private async replace(
    path: string,
    expected: string | null,
    text: string | null,
    signal?: AbortSignal
  ) {
    await this.assertRoot()
    const attrs = await this.inspect(path, false, text !== null)
    const file = posix.join(this.root, path)
    const { sftp } = this.conn
    if (((await this.read(path)) ?? null) !== expected) throw fail(sshErrors.conflict)
    signal?.throwIfAborted()
    if (text === null) {
      await call<void>(this.conn, (done) => sftp.unlink(file, done))
      return
    }
    checkProjectText(text)
    const temporary = posix.join(posix.dirname(file), '.aiart-' + randomUUID() + '.tmp')
    const mode = attrs ? attrs.mode & 0o777 : 0o600
    await call<void>(this.conn, (done) =>
      sftp.writeFile(temporary, Buffer.from(text), { flag: 'wx', mode }, done)
    )
    try {
      if (((await this.read(path)) ?? null) !== expected) throw fail(sshErrors.conflict)
      signal?.throwIfAborted()
      this.checkGrant()
      // Never unlink a live target as a fallback on servers without atomic replacement.
      if (attrs)
        await call<void>(this.conn, (done) => sftp.ext_openssh_rename(temporary, file, done))
      else await call<void>(this.conn, (done) => sftp.rename(temporary, file, done))
    } catch (error) {
      await call<void>(this.conn, (done) => sftp.unlink(temporary, done)).catch(() => {})
      throw error
    }
  }

  async commit(
    files: RsiFiles,
    originals: Record<string, string | null>,
    verify: () => Promise<void>,
    signal?: AbortSignal
  ) {
    if (!this.writable) throw fail(sshErrors.readonly)
    const changed: string[] = []
    try {
      for (const [path, text] of Object.entries(files)) {
        signal?.throwIfAborted()
        await this.replace(path, originals[path], text, signal)
        changed.push(path)
      }
      await verify()
    } catch (error) {
      let restored = !this.conn.closed
      for (const path of changed.reverse()) {
        try {
          await this.replace(path, files[path], originals[path])
        } catch {
          restored = false
        }
      }
      if (!restored) throw fail(sshErrors.uncertain)
      throw error
    }
  }

  /** Called only after a per-command confirmation. A cwd is not a shell sandbox. */
  async exec(
    command: string,
    cwd: string,
    signal?: AbortSignal,
    timeoutMs = 60000
  ): Promise<string> {
    if (!this.writable) throw fail(sshErrors.readonly)
    if (!command?.trim() || command.length > 32000 || command.includes('\0'))
      throw fail(sshErrors.invalid)
    await this.assertRoot()
    await this.inspect(cwd, true)
    signal?.throwIfAborted()
    const dir = posix.join(this.root, cwd)
    const script =
      'cd ' + quoted(dir) + ' && [ "$(pwd -P)" = ' + quoted(dir) + ' ] && sh -c ' + quoted(command)
    return new Promise((resolve, reject) => {
      let channel: ClientChannel | undefined
      let settled = false
      const finish = (error?: Error, text?: string) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', stop)
        this.conn.client.removeListener('close', stop)
        if (error) reject(error)
        else resolve(text!)
      }
      const stop = () => {
        finish(signal?.reason ?? fail(sshErrors.uncertain))
        channel?.close()
      }
      const timer = setTimeout(stop, timeoutMs)
      signal?.addEventListener('abort', stop, { once: true })
      this.conn.client.once('close', stop)
      this.conn.client.exec(script, (err, stream) => {
        if (err) {
          finish(fail(sshErrors.uncertain))
          return
        }
        channel = stream
        if (settled) {
          stream.close()
          return
        }
        let output = ''
        let truncated = false
        const append = (chunk: string) => {
          const room = 64000 - output.length
          if (chunk.length > room) truncated = true
          if (room > 0) output += chunk.slice(0, room)
        }
        stream.setEncoding('utf8')
        stream.stderr.setEncoding('utf8')
        stream.on('data', append)
        stream.stderr.on('data', append)
        stream.on('error', stop)
        stream.on('close', (status?: number) => {
          try {
            this.checkGrant()
          } catch {
            finish(fail(sshErrors.uncertain))
            return
          }
          if (typeof status !== 'number') finish(fail(sshErrors.uncertain))
          else
            finish(undefined, 'Exit ' + status + '\n' + output + (truncated ? '\n[truncated]' : ''))
        })
        stream.end()
      })
    })
  }
}
