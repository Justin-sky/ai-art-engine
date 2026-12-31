import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { RsiLearning } from '../src/main/agent/rsiLearning'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isSshWorkspace, sshFolderLabel, type SshHostDraft } from '../src/shared/sshWorkspace'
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
  trustSshHost
} from '../src/main/services/sshHosts'
import { manageSsh } from '../src/main/services/sshConnection'

const ui = vi.hoisted(() => ({ home: '', available: true, choose: vi.fn() }))
vi.mock('electron', () => ({
  app: { getPath: () => ui.home },
  dialog: { showOpenDialog: ui.choose },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => ui.available,
    getSelectedStorageBackend: () => 'test',
    encryptStringAsync: async (value: string) => Buffer.from(value),
    decryptStringAsync: async (data: Buffer) => ({ result: data.toString() })
  }
}))
beforeEach(() => {
  ui.home = mkdtempSync(join(tmpdir(), 'ssh-hosts-'))
  ui.available = true
  ui.choose.mockReset()
})
afterEach(() => rmSync(ui.home, { recursive: true, force: true }))
const host: SshHostDraft = {
  alias: 'dev',
  host: 'server.example',
  port: 2222,
  username: 'worker',
  auth: 'agent'
}

describe('SSH host catalog', () => {
  it('keeps learning history separate from local paths and other directory grants', () => {
    const workspace = 'ssh://test-grant'
    new RsiLearning(ui.home, workspace).library('disable')
    expect(new RsiLearning(ui.home, workspace).library().enabled).toBe(false)
    expect(new RsiLearning(ui.home, resolve(workspace)).library().enabled).toBe(true)
    expect(new RsiLearning(ui.home, 'ssh://other-grant').library().enabled).toBe(true)
  })
  it('applies wildcard defaults and exclusions without importing wildcard or duplicated aliases', () => {
    const source = [
      'Host dev-* !dev-lab',
      ' Port 2233',
      'Host dev-?ro',
      ' User build',
      'Host via-*',
      ' ProxyJump gateway',
      'Host dev-lab dev-pro DEV-PRO via-dev',
      ' HostName %h.example'
    ].join('\n')
    expect(parseSshConfig(source, ui.home, 'dev')).toEqual([
      { alias: 'dev-lab', host: 'dev-lab.example', port: 22, username: 'dev', auth: 'agent' },
      { alias: 'dev-pro', host: 'dev-pro.example', port: 2233, username: 'build', auth: 'agent' }
    ])
  })
  it('accepts descriptive aliases and bracketed IPv6 literals', async () => {
    expect(await saveSshHost({ ...host, alias: 'Dev Server', host: '[::1]' })).toMatchObject({
      alias: 'Dev Server',
      host: '::1'
    })
  })

  it('imports concrete aliases, first matching settings, quoted paths and defaults without executing directives', async () => {
    const path = join(ui.home, 'config')
    const source = [
      'Host a b # comment',
      '  HostName = %h.example',
      '  Port 2022',
      '  IdentityFile "~/.ssh/my key"',
      'Host *.ci',
      '  LocalCommand invalid',
      'Host c',
      '  HostName my-server',
      '  User custom',
      'Host jump',
      '  ProxyJump a',
      'Host proxy',
      ' ProxyCommand invalid',
      'Match exec "invalid"',
      '  HostName unexpected',
      'Host bad',
      ' Port 70000',
      'Host *',
      '  Port 22',
      '  User shared'
    ].join('\r\n')
    expect(parseSshConfig(source, ui.home, 'local')).toEqual([
      ...['a', 'b'].map((alias) => ({
        alias,
        host: alias + '.example',
        port: 2022,
        username: 'shared',
        auth: 'key',
        identityFile: ui.home + '/.ssh/my key'
      })),
      { alias: 'c', host: 'my-server', username: 'custom', port: 22, auth: 'agent' }
    ])
    writeFileSync(path, source)
    ui.choose.mockResolvedValueOnce({ filePaths: [path] }).mockResolvedValueOnce({ canceled: true })
    expect((await manageSsh({ action: 'import', pickFile: true })).imported).toHaveLength(3)
    expect(await manageSsh({ action: 'pick-key' })).toEqual({ cancelled: true })
    expect(sshCatalog().hosts).toEqual([])
  })
  it('rejects invalid entries and alias collisions without changing the catalog', async () => {
    expect(
      await manageSsh({ action: 'save', draft: { ...host, host: 'name; echo no' } })
    ).toHaveProperty('error')
    for (const port of [0, -1, 1.2, 65536])
      await expect(saveSshHost({ ...host, port })).rejects.toMatchObject({
        code: sshErrors.invalid.code
      })
    await expect(
      saveSshHost({ ...host, auth: 'key', identityFile: 'relative' })
    ).rejects.toMatchObject({ code: sshErrors.key.code })
    await saveSshHost(host)
    await expect(saveSshHost({ ...host, alias: 'DEV' })).rejects.toMatchObject({
      code: sshErrors.duplicate.code
    })
    expect(sshCatalog().hosts).toHaveLength(1)
  })
  it('keeps secrets out of IPC, rejects insecure storage and never reuses credentials at a new endpoint', async () => {
    const login: SshHostDraft = { ...host, auth: 'password', secret: 'test-only-value' }
    ui.available = false
    await expect(saveSshHost(login)).rejects.toMatchObject({ code: sshErrors.secret.code })
    expect(sshCatalog().hosts).toHaveLength(0)
    ui.available = true
    const result = await manageSsh({ action: 'save', draft: login })
    const saved = result.host!
    expect(saved.hasSecret).toBe(true)
    expect(JSON.stringify(result)).not.toMatch(/test-only-value|sealed/)
    expect(readFileSync(join(ui.home, 'dsh-harness', 'ssh-workspaces.json'), 'utf8')).not.toContain(
      login.secret
    )
    expect((await resolveSshLogin(saved)).secret).toBe(login.secret)
    for (const change of [
      { port: 22 },
      { username: 'different' },
      { host: 'different.example' },
      { clearSecret: true }
    ]) {
      await expect(resolveSshLogin({ ...saved, ...change })).rejects.toMatchObject({
        code: sshErrors.auth.code
      })
    }
    await saveSshHost({ ...saved, auth: 'agent' })
    expect(sshCatalog().hosts[0].hasSecret).toBe(false)
  })
  it('pins host keys by address and port and prevents stale chats from following a changed server', async () => {
    const saved = await saveSshHost(host)
    trustSshHost(saved, 'SHA256:one')
    expect(hostFingerprint({ ...saved, username: 'other' })).toBe('SHA256:one')
    expect(hostFingerprint({ ...saved, port: 22 })).toBeUndefined()
    expect(() => trustSshHost(saved, 'SHA256:two')).toThrow()
    const dir = bindSshDirectory(saved, '/src/项目', false)
    expect(sshFolderLabel(dir)).toBe('dev · 项目')
    expect(isSshWorkspace(dir.workspace)).toBe(true)
    expect(isSshWorkspace(' SSH:bad')).toBe(true)
    expect(isSshWorkspace('F:/ssh')).toBe(false)
    expect(bindSshDirectory(saved, dir.path, false)).toEqual(dir)
    expect(bindSshDirectory(saved, dir.path, true).workspace).not.toBe(dir.workspace)
    expect(bindSshDirectory(saved, '/Src/项目', false).workspace).not.toBe(dir.workspace)
    const renamed = await saveSshHost({ ...saved, alias: 'build' })
    expect(sshDirectory(dir.workspace).alias).toBe('build')
    const changed = await saveSshHost({ ...renamed, username: 'other' })
    expect(changed.id).not.toBe(saved.id)
    expect(() => sshDirectory(dir.workspace)).toThrow()
    expect(() => bindSshDirectory(saved, '/old', true)).toThrow()
    const replacement = bindSshDirectory(changed, '/new', true)
    removeSshHost(changed.id)
    expect(() => sshDirectory(replacement.workspace)).toThrow()
    expect(hostFingerprint(changed)).toBeUndefined()
  })
})
