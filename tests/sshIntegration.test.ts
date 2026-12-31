import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { once } from 'node:events'
import { AgentProtocol, Server, utils, type Connection } from 'ssh2'
import { createServer } from 'node:net'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SshHostDraft } from '../src/shared/sshWorkspace'
import { createSshTools } from '../src/main/agent/sshTools'
import { SshWorkspace } from '../src/main/services/sshWorkspace'
import { connectSsh, manageSsh, openSshWorkspace } from '../src/main/services/sshConnection'
import {
  hostFingerprint,
  removeSshHost,
  sshErrors,
  trustSshHost
} from '../src/main/services/sshHosts'

const desktop = vi.hoisted(() => ({ home: '', trust: vi.fn() }))
vi.mock('electron', () => ({
  app: { getPath: () => desktop.home },
  dialog: { showMessageBox: desktop.trust },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => 'test',
    encryptStringAsync: async (value: string) => Buffer.from(value),
    decryptStringAsync: async (data: Buffer) => ({ result: data.toString() })
  }
}))

const status = utils.sftp.STATUS_CODE
const root = "/home/dev/Sky 'Force' 中文"
const key = utils.generateKeyPairSync('ed25519')
const commands: string[] = []
const clients = new Set<Connection>()
const files = new Map<string, Buffer>()
const dirs = new Set(['/', '/home', '/home/dev', root, root + '/src', root + '/.ssh'])
let server: Server
let draft: SshHostDraft
let authCount = 0
const attrs = (path: string) => ({
  mode: dirs.has(path) ? 0o40755 : path === root + '/alias' ? 0o120777 : 0o100644,
  size: files.get(path)?.length ?? 0,
  uid: 1,
  gid: 1,
  atime: 1,
  mtime: 1
})

// A loopback SSH server. SFTP is entirely in memory and exec only records the
// requested string. The test never runs a shell or uses the user's SSH agent.
beforeEach(async () => {
  desktop.home = mkdtempSync(join(tmpdir(), 'studio-ssh-wire-'))
  desktop.trust.mockReset().mockResolvedValue({ response: 1 })
  authCount = 0
  commands.length = 0
  files.clear()
  files.set(root + '/src/main.ts', Buffer.from('let sky = "星星"\n'))
  files.set(root + '/empty.txt', Buffer.alloc(0))
  files.set(root + '/.env', Buffer.from('hidden'))
  server = new Server({ hostKeys: [key.private] }, (client) => {
    clients.add(client)
    client.on('error', () => {}).on('close', () => clients.delete(client))
    client.on('authentication', (context) => {
      authCount++
      if (
        context.username === 'dev' &&
        ((context.method === 'password' && context.password === 'test-only') ||
          context.method === 'publickey')
      )
        context.accept()
      else context.reject(['password', 'publickey'])
    })
    client.on('ready', () =>
      client.on('session', (accept) => {
        const session = accept()
        session.on('exec', (open, _reject, info) => {
          const stream = open()
          commands.push(info.command)
          const bytes = Buffer.from('执行成功')
          stream.write(bytes.subarray(0, 2))
          stream.write(bytes.subarray(2))
          stream.exit(0)
          stream.end()
        })
        session.on('sftp', (open) => {
          const sftp = open()
          const listed = new Set<string>()
          const stat = (id: number, path: string) => {
            if (dirs.has(path) || files.has(path) || path === root + '/alias')
              sftp.attrs(id, attrs(path))
            else sftp.status(id, status.NO_SUCH_FILE)
          }
          sftp.on('REALPATH', (id, path) => {
            const filename = path === '.' ? '/home/dev' : path
            sftp.name(id, [{ filename, longname: filename, attrs: attrs(filename) }])
          })
          sftp.on('LSTAT', stat).on('STAT', stat)
          sftp.on('OPENDIR', (id, path) => {
            listed.delete(path)
            sftp.handle(id, Buffer.from(path))
          })
          sftp.on('READDIR', (id, handle) => {
            const dir = handle.toString()
            const items = [...dirs, ...files.keys(), root + '/alias'].filter(
              (path) => path !== dir && posix.dirname(path) === dir
            )
            if (listed.has(dir) || !items.length) {
              sftp.status(id, status.EOF)
              return
            }
            listed.add(dir)
            sftp.name(
              id,
              items.map((path) => ({
                filename: posix.basename(path),
                longname: path,
                attrs: attrs(path)
              }))
            )
          })
          sftp.on('OPEN', (id, path, flags) => {
            if (flags & utils.sftp.OPEN_MODE.CREAT) files.set(path, Buffer.alloc(0))
            if (!files.has(path)) {
              sftp.status(id, status.NO_SUCH_FILE)
              return
            }
            sftp.handle(id, Buffer.from(path))
          })
          sftp.on('READ', (id, handle, offset, len) => {
            const data = files.get(handle.toString())!
            if (offset >= data.length) sftp.status(id, status.EOF)
            else sftp.data(id, data.subarray(offset, offset + Math.min(len, 6)))
          })
          sftp.on('WRITE', (id, handle, offset, data) => {
            const path = handle.toString()
            files.set(path, Buffer.concat([files.get(path)!.subarray(0, offset), data]))
            sftp.status(id, status.OK)
          })
          sftp.on('RENAME', (id, src, dst) => {
            if (files.has(dst)) {
              sftp.status(id, status.FAILURE)
              return
            }
            files.set(dst, files.get(src)!)
            files.delete(src)
            sftp.status(id, status.OK)
          })
          sftp.on('REMOVE', (id, name) => {
            files.delete(name)
            sftp.status(id, status.OK)
          })
          sftp.on('CLOSE', (id) => sftp.status(id, status.OK))
        })
      })
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No loopback port')
  draft = {
    alias: 'test',
    host: '127.0.0.1',
    port: address.port,
    username: 'dev',
    auth: 'password',
    secret: 'test-only'
  }
})
afterEach(async () => {
  for (const client of clients) client.end()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(desktop.home, { recursive: true, force: true })
})

it('rejects missing trust, cancelled and mismatched fingerprints before authentication', async () => {
  await expect(connectSsh(draft, false)).rejects.toMatchObject({ code: sshErrors.denied.code })
  desktop.trust.mockResolvedValueOnce({ response: 0 })
  await expect(connectSsh(draft, true)).rejects.toMatchObject({ code: sshErrors.denied.code })
  expect(hostFingerprint(draft)).toBeUndefined()
  trustSshHost(draft, 'SHA256:different')
  await expect(connectSsh(draft, true)).rejects.toMatchObject({ code: sshErrors.changed.code })
  expect(authCount).toBe(0)
  expect(desktop.trust).toHaveBeenCalledTimes(1)
})
it('tests authentication, masks failures and supports a private key file', async () => {
  const bad = await manageSsh({ action: 'test', draft: { ...draft, secret: 'wrong-pass' } })
  expect(bad.error).toBeTruthy()
  expect(bad.error).not.toMatch(/wrong-pass|test-only/)
  const identityFile = join(desktop.home, 'ssh_test')
  writeFileSync(identityFile, utils.generateKeyPairSync('ed25519').private)
  expect(
    await manageSsh({
      action: 'test',
      draft: { ...draft, auth: 'key', identityFile, secret: undefined }
    })
  ).toEqual({})
  expect(desktop.trust).toHaveBeenCalledTimes(1)
})
it('browses and binds, reads over SFTP, filters unsafe names, approves writes and executes only on the server', async () => {
  const saved = await manageSsh({ action: 'save', draft })
  const hostId = saved.host!.id
  const home = await manageSsh({ action: 'browse', hostId })
  expect(home.folder).toEqual({ path: '/home/dev', folders: [posix.basename(root)] })
  expect(hostFingerprint(draft)).toMatch(/^SHA256:/)
  expect((await manageSsh({ action: 'browse', hostId, path: root })).folder?.folders).toEqual([
    'src'
  ])
  expect(
    (await manageSsh({ action: 'bind', hostId, path: '/', writable: true })).error
  ).toBeTruthy()
  const read = await manageSsh({ action: 'bind', hostId, path: root, writable: false })
  const write = await manageSsh({ action: 'bind', hostId, path: root, writable: true })
  const signal = new AbortController().signal
  const ro = await openSshWorkspace(read.directory!.workspace, signal)
  try {
    expect(createSshTools(ro, async () => true).map((t) => t.name)).toEqual(['read', 'search'])
    expect(await ro.read('empty.txt')).toBe('')
    expect(await ro.read('src/main.ts')).toContain('星星')
    await expect(ro.exec('pwd', '')).rejects.toMatchObject({ code: sshErrors.readonly.code })
    await expect(ro.commit({}, {}, async () => {})).rejects.toMatchObject({
      code: sshErrors.readonly.code
    })
    for (const unsafe of ['alias', '../out', '/outside', '.env', 'src/../../.ssh', 'src\\foo'])
      await expect(ro.read(unsafe)).rejects.toThrow()
  } finally {
    ro.close()
  }
  const rw = await openSshWorkspace(write.directory!.workspace, signal)
  try {
    const approve = vi.fn().mockResolvedValue(false)
    const tools = createSshTools(rw, approve)
    const run = (name: string, params: object) =>
      tools.find((t) => t.name === name)!.execute('t', params, signal)
    expect(JSON.stringify(await run('read', { path: '.' }))).not.toMatch(/\.env|\.ssh|alias/)
    expect(JSON.stringify(await run('search', { query: '星星' }))).toContain('main.ts')
    await expect(run('write', { path: 'new.ts', content: 'export {}' })).rejects.toThrow()
    expect(files.has(root + '/new.ts')).toBe(false)
    await expect(run('bash', { command: 'pwd' })).rejects.toThrow()
    expect(commands).toEqual([])
    approve.mockResolvedValue(true)
    await run('write', { path: 'new.ts', content: 'export {}' })
    expect(files.get(root + '/new.ts')?.toString()).toBe('export {}')
    await run('read', { path: 'src/main.ts' })
    files.set(root + '/src/main.ts', Buffer.from('concurrent edit'))
    await expect(run('write', { path: 'src/main.ts', content: 'bad' })).rejects.toMatchObject({
      code: sshErrors.conflict.code
    })
    expect(files.get(root + '/src/main.ts')?.toString()).toBe('concurrent edit')
    const result = await run('bash', { command: "echo 'ok'", cwd: 'src' })
    expect(JSON.stringify(result)).toContain('执行成功')
    expect(commands).toHaveLength(1)
    expect(commands[0]).toContain("cd '/home/dev/Sky '\\''Force'\\'' 中文/src'")
    expect(commands[0]).toContain("sh -c 'echo '\\''ok'\\'''")
    expect(desktop.trust).toHaveBeenCalledTimes(1)
    removeSshHost(hostId)
    await expect(rw.read('src/main.ts')).rejects.toMatchObject({ code: sshErrors.missing.code })
    await expect(rw.entries('')).rejects.toMatchObject({ code: sshErrors.missing.code })
    await expect(rw.assertRoot()).rejects.toMatchObject({ code: sshErrors.missing.code })
  } finally {
    rw.close()
  }
}, 30000)
it('requires review, preserves existing files without POSIX rename and rolls back an interrupted multi-file save', async () => {
  const saved = await manageSsh({ action: 'save', draft })
  const bound = await manageSsh({
    action: 'bind',
    hostId: saved.host!.id,
    path: root,
    writable: true
  })
  const conn = await connectSsh(draft, false)
  const remote = new SshWorkspace(bound.directory!, conn)
  const path = 'src/main.ts'
  const source = files.get(root + '/' + path)!.toString()
  const updated = source.replace('星星', '星云')
  const approve = vi.fn().mockResolvedValue(true)
  const edit = createSshTools(remote, approve).find((tool) => tool.name === 'edit')!
  const change = () =>
    edit.execute('edit', { path, oldText: '星星', newText: '星云' }, new AbortController().signal)
  try {
    // The loopback server implements SFTP v3 only. Never delete a target to emulate overwrite.
    await expect(change()).rejects.toMatchObject({ code: sshErrors.sftp.code })
    expect(files.get(root + '/' + path)?.toString()).toBe(source)
    expect([...files.keys()].some((p) => p.includes('.aiart-'))).toBe(false)
    expect(approve.mock.calls[0][1]).toContain('-let sky')
    expect(approve.mock.calls[0][1]).toContain('星云')
    // Emulate only the OpenSSH extension. All reads, staging and cleanup still use the wire.
    const rename = vi
      .spyOn(conn.sftp, 'ext_openssh_rename')
      .mockImplementation((from, to, done) => {
        files.set(to, files.get(from)!)
        files.delete(from)
        done(undefined)
      })
    await change()
    expect(files.get(root + '/' + path)?.toString()).toBe(updated)
    expect(rename).toHaveBeenCalledOnce()
    await expect(
      remote.commit(
        { [path]: 'provisional', 'new.ts': 'new' },
        { [path]: updated, 'new.ts': null },
        async () => {
          throw new Error('verification failed')
        }
      )
    ).rejects.toThrow('verification failed')
    expect(files.get(root + '/' + path)?.toString()).toBe(updated)
    expect(files.has(root + '/new.ts')).toBe(false)
    expect([...files.keys()].some((p) => p.includes('.aiart-'))).toBe(false)
  } finally {
    remote.close()
  }
}, 15000)
it('authenticates through an isolated agent socket without loading a private key path in the client', async () => {
  const socket =
    process.platform === 'win32'
      ? '\\\\.\\pipe\\studio-test-' + randomUUID()
      : join(desktop.home, 'agent.sock')
  const identity = utils.parseKey(utils.generateKeyPairSync('ed25519').private)
  if (identity instanceof Error || Array.isArray(identity)) throw Error('Invalid test key')
  let signed = 0
  const agent = createServer((stream) => {
    const protocol = new AgentProtocol(false)
    protocol.on('identities', (req) => protocol.getIdentitiesReply(req, [identity]))
    protocol.on('sign', (req, key, data) => {
      if (!identity.getPublicSSH().equals(key.getPublicSSH())) return protocol.failureReply(req)
      const signature = identity.sign(data)
      if (signature instanceof Error) return protocol.failureReply(req)
      signed++
      protocol.signReply(req, signature)
    })
    stream.on('error', () => stream.destroy())
    protocol.on('error', () => stream.destroy())
    stream.pipe(protocol).pipe(stream)
  })
  agent.listen(socket)
  await once(agent, 'listening')
  vi.stubEnv('SSH_AUTH_SOCK', socket)
  try {
    const result = await manageSsh({
      action: 'test',
      draft: { ...draft, auth: 'agent', secret: undefined }
    })
    expect(result).toEqual({})
    expect(signed).toBe(1)
  } finally {
    vi.unstubAllEnvs()
    await new Promise<void>((done) => agent.close(() => done()))
  }
})
it('does not reconnect after a turn is stopped', async () => {
  const stop = new AbortController()
  const conn = await connectSsh(draft, true, stop.signal)
  stop.abort()
  expect(conn.closed).toBe(true)
  await expect(connectSsh(draft, false, stop.signal)).rejects.toThrow()
  expect(desktop.trust).toHaveBeenCalledTimes(1)
})
