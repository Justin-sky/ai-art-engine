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
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { captureWorkflowChanges } from '../src/main/services/workflowArtifacts'

vi.mock('../src/main/services/projectService', () => ({
  projectService: { isOpen: () => false }
}))

const git = process.env.GIT_PATH?.trim() || 'git'
let base: string
let repo: string
let project: string
const write = (name: string, value: string | Buffer) => writeFileSync(join(project, name), value)

function run(...args: string[]) {
  execFileSync(git, ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', ...args], {
    cwd: repo,
    windowsHide: true
  })
}

beforeAll(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), 'workflow-artifacts-')))
  repo = join(base, 'repo')
  project = join(repo, '项目 folder')
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_') && key !== 'GIT_PATH') vi.stubEnv(key, undefined)
  }
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  vi.stubEnv('GIT_CONFIG_GLOBAL', join(base, 'empty-config'))
  mkdirSync(project, { recursive: true })
  run('init', '-q')
  write('edit[1].ts', 'original\nunchanged\n')
  write('delete.txt', 'gone\n')
  write('staged.txt', 'clean\n')
  write('revert.txt', 'original\n')
  write('.env', 'previous secret')
  write('.gitignore', 'skip.txt\n')
  run('add', '--', '.')
  run('commit', '-qm', 'fixture')
}, 15000)

afterAll(() => {
  vi.unstubAllEnvs()
  if (base) rmSync(base, { recursive: true, force: true })
})

describe('workflow file previews', { timeout: 15000 }, () => {
  it('reports literal paths within the selected directory without changing the index', async () => {
    const index = join(repo, '.git', 'index')
    const before = readFileSync(index)
    const finish = await captureWorkflowChanges(project)
    write('edit[1].ts', 'edited\nunchanged\n')
    write('新增 file.md', 'new content\n')
    write('skip.txt', 'ignored')
    writeFileSync(join(repo, 'outside.txt'), 'outside')
    unlinkSync(join(project, 'delete.txt'))
    const changes = await finish()
    expect(changes).toHaveLength(3)
    const edit = changes.find((change) => change.path === 'edit[1].ts')
    expect(edit).toMatchObject({
      kind: 'modified',
      diff: expect.stringContaining('-original\n+edited')
    })
    expect(edit?.diff).not.toContain('unchanged')
    expect(changes).toContainEqual(
      expect.objectContaining({
        path: 'delete.txt',
        kind: 'deleted',
        diff: expect.stringContaining('-gone')
      })
    )
    expect(changes).toContainEqual(
      expect.objectContaining({
        path: '新增 file.md',
        kind: 'created',
        diff: expect.stringContaining('+new content')
      })
    )
    expect(readFileSync(index)).toEqual(before)
  })

  it('never replays unrelated local edits, even in the same staged or untracked file', async () => {
    write('staged.txt', 'private start\nold\nprivate middle\nprivate end\n')
    run('add', '--', '项目 folder/staged.txt')
    write('untracked.txt', 'private\n')
    write('unrelated.txt', 'private\n')
    write('revert.txt', 'private\n')
    const finish = await captureWorkflowChanges(project)
    write('staged.txt', 'private start\nfirst\nprivate middle\nsecond\nprivate end\n')
    write('untracked.txt', 'private\nthird\n')
    write('revert.txt', 'original\n')
    const changes = await finish()
    expect(changes).toHaveLength(3)
    expect(JSON.stringify(changes)).not.toMatch(/private|unrelated/)
    expect(changes.every((change) => change.kind === 'modified')).toBe(true)
    const staged = changes.find((change) => change.path === 'staged.txt')!
    expect(staged.diff).toContain('+first')
    expect(staged.diff).toContain('+second')
    expect(changes.find((change) => change.path === 'untracked.txt')?.diff).toContain('+third')
    expect(changes.find((change) => change.path === 'revert.txt')?.diff).toContain('+original')
  })

  it('withholds sensitive content, binary payloads, large files and redirected paths', async () => {
    const outside = join(base, 'other')
    mkdirSync(outside)
    writeFileSync(join(outside, 'external.txt'), 'sensitive')
    const finish = await captureWorkflowChanges(project)
    symlinkSync(outside, join(project, 'link'), 'junction')
    write('.env', 'sensitive')
    write('.env.local', 'sensitive')
    write('credentials.json', 'sensitive')
    write('config.txt', 'API_KEY=sensitive')
    write('video.bin', Buffer.from([0, 11, 22]))
    write('huge.txt', Buffer.alloc(512 * 1024 + 1, 65))
    const changes = await finish()
    expect(JSON.stringify(changes)).not.toMatch(/sensitive|previous secret|external|link/)
    for (const path of ['.env', '.env.local', 'credentials.json', 'config.txt']) {
      expect(changes.find((change) => change.path === path)).toEqual({
        path,
        kind: path === '.env' ? 'modified' : 'created'
      })
    }
    expect(changes).toContainEqual({ path: 'video.bin', kind: 'created', binary: true })
    expect(changes).toContainEqual({ path: 'huge.txt', kind: 'created', truncated: true })
  })

  it('bounds both individual previews and the entire node', async () => {
    const finish = await captureWorkflowChanges(project)
    for (let i = 0; i < 82; i++)
      write('batch-' + i + '.txt', i < 5 ? 'sample text\n'.repeat(2000) : 'short')
    const changes = await finish()
    expect(changes).toHaveLength(80)
    expect(changes.some((change) => change.truncated)).toBe(true)
    expect(changes.every((change) => (change.diff?.length ?? 0) <= 16_000)).toBe(true)
    expect(changes.reduce((n, change) => n + (change.diff?.length ?? 0), 0)).toBeLessThanOrEqual(
      50_000
    )
  })

  it('is a no-op outside Git or when the project disappears', async () => {
    const dir = join(base, 'untracked')
    mkdirSync(dir)
    const finish = await captureWorkflowChanges(dir)
    writeFileSync(join(dir, 'local.txt'), 'local')
    expect(await finish()).toEqual([])
    expect(await (await captureWorkflowChanges('relative'))()).toEqual([])
    const empty = join(repo, 'empty')
    mkdirSync(empty)
    const gone = await captureWorkflowChanges(empty)
    rmSync(empty, { recursive: true })
    expect(await gone()).toEqual([])
  })
})
