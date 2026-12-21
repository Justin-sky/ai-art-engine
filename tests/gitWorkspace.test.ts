import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { readGitFileDiff, readGitStatus } from '../src/main/services/gitService'

const studio = vi.hoisted(() => ({ root: '' }))
vi.mock('../src/main/services/projectService', () => ({
  projectService: { isOpen: () => Boolean(studio.root), getRoot: () => studio.root }
}))

const git = process.env.GIT_PATH?.trim() || 'git'
let base: string
let repo: string
let workspace: string
let other: string

function run(cwd: string, ...args: string[]) {
  return execFileSync(
    git,
    ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', ...args],
    { cwd, windowsHide: true, encoding: 'utf8' }
  )
}

beforeAll(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), 'studio-chat-git-')))
  repo = join(base, 'repo')
  workspace = join(repo, '客户端 app')
  other = join(repo, 'other')
  // Isolate the fixture even when these tests run from a Git hook.
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_') && key !== 'GIT_PATH') vi.stubEnv(key, undefined)
  }
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  vi.stubEnv('GIT_CONFIG_GLOBAL', join(base, 'empty-config'))
  mkdirSync(workspace, { recursive: true })
  mkdirSync(other)
  run(repo, 'init', '-q')
  for (const name of ['edit.vue', 'remove.cs', 'before.ts', 'clean.txt', 'a[1].cs', 'a1.cs']) {
    writeFileSync(join(workspace, name), 'first\n')
  }
  writeFileSync(join(workspace, '.gitignore'), 'secret.txt\n')
  writeFileSync(join(other, 'edit.vue'), 'outside\n')
  run(repo, 'add', '--', '.')
  run(repo, 'commit', '-qm', 'Fixture')
  run(workspace, 'mv', 'before.ts', 'after.ts')
  writeFileSync(join(workspace, 'edit.vue'), 'first\nsecond\n')
  writeFileSync(join(workspace, 'a[1].cs'), 'correct\n')
  writeFileSync(join(workspace, 'a1.cs'), 'different\n')
  unlinkSync(join(workspace, 'remove.cs'))
  writeFileSync(join(workspace, '新增 file.ts'), 'one\ntwo\n')
  writeFileSync(join(workspace, 'large.txt'), Buffer.alloc(512 * 1024 + 1, 65))
  writeFileSync(join(workspace, 'secret.txt'), 'ignored\n')
  writeFileSync(join(other, 'edit.vue'), 'other project\n')
}, 15000)

afterAll(() => {
  vi.unstubAllEnvs()
  if (base) rmSync(base, { recursive: true, force: true })
})

describe('chat workspace Git integration', { timeout: 15000 }, () => {
  it('keeps status, old names and line counts relative to the selected nested folder', async () => {
    studio.root = other
    const before = readFileSync(join(repo, '.git', 'index'))
    const status = await readGitStatus(workspace)
    expect(status.reason).toBe('')
    expect(status.repoRoot.replace(/\\/g, '/')).toBe(repo.replace(/\\/g, '/'))
    const files = Object.fromEntries(status.files.map((file) => [file.path, file]))
    expect(Object.keys(files).sort()).toEqual([
      'a1.cs',
      'a[1].cs',
      'after.ts',
      'edit.vue',
      'large.txt',
      'remove.cs',
      '新增 file.ts'
    ])
    expect(files['edit.vue']).toMatchObject({ status: 'modified', additions: 1, deletions: 0 })
    expect(files['remove.cs']).toMatchObject({ status: 'deleted', hash: '', deletions: 1 })
    expect(files['after.ts']).toMatchObject({ status: 'renamed', oldPath: 'before.ts' })
    expect(files['新增 file.ts']).toMatchObject({ status: 'untracked', additions: 2 })
    expect(files['large.txt']).toMatchObject({ binary: true })
    expect(files['large.txt'].hash).toMatch(/^big:/)
    expect((await readGitStatus()).files.map((file) => file.path)).toEqual(['edit.vue'])
    expect(readFileSync(join(repo, '.git', 'index'))).toEqual(before)
  })

  it('reads one literal file in the correct workspace including deleted and untracked text', async () => {
    studio.root = other
    const tracked = await readGitFileDiff({ path: 'edit.vue', workspace })
    expect(tracked.diff).toContain('--- a/edit.vue')
    expect(tracked.diff).toContain('+second')
    expect((await readGitFileDiff({ path: 'edit.vue' })).diff).toContain('+other project')
    expect((await readGitFileDiff({ path: 'remove.cs', workspace })).diff).toContain('-first')
    expect((await readGitFileDiff({ path: '新增 file.ts', workspace })).diff).toContain(
      '+one\n+two'
    )
    const literal = await readGitFileDiff({ path: 'a[1].cs', workspace })
    expect(literal.diff).toContain('+correct')
    expect(literal.diff).not.toContain('different')
    expect(await readGitFileDiff({ path: 'large.txt', workspace })).toMatchObject({
      binary: true,
      diff: ''
    })
  })

  it('rejects escaping paths, ignored files, links, clean files and non-repository fallbacks', async () => {
    studio.root = ''
    const outside = join(base, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'private.ts'), 'do not expose\n')
    symlinkSync(outside, join(workspace, 'link'), 'junction')
    const files = (await readGitStatus(workspace)).files
    expect(files.some((file) => file.path.startsWith('link'))).toBe(false)
    expect((await readGitFileDiff({ path: 'other', workspace: repo })).diff).toBe('')
    for (const path of [
      '../other/edit.vue',
      join(other, 'edit.vue'),
      '.git/config',
      'link/private.ts',
      'secret.txt',
      'clean.txt',
      '*.cs'
    ]) {
      expect((await readGitFileDiff({ path, workspace })).diff).toBe('')
    }
    expect((await readGitFileDiff({ path: 'private.ts', workspace: outside })).diff).toBe('')
    expect((await readGitStatus()).reason).toBe('no-project')
    expect((await readGitStatus('.')).reason).toBe('no-project')
    expect((await readGitStatus(parse(workspace).root)).reason).toBe('no-project')
    expect((await readGitStatus(outside)).reason).toBe('not-a-repo')
  })

  it('supports a new repository before its first commit without an open Studio project', async () => {
    studio.root = ''
    const fresh = join(base, 'fresh')
    mkdirSync(fresh)
    run(fresh, 'init', '-q')
    writeFileSync(join(fresh, 'new.cs'), 'new\n')
    run(fresh, 'add', '--', 'new.cs')
    const status = await readGitStatus(fresh)
    expect(status.files).toMatchObject([{ path: 'new.cs', status: 'added', additions: 1 }])
    expect((await readGitFileDiff({ path: 'new.cs', workspace: fresh })).diff).toContain('+new')
  })
})
