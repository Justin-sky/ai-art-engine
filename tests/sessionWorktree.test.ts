import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createSessionWorktreeService } from '../src/main/services/sessionWorktreeService'

let root: string
const gitBin = process.env.GIT_PATH?.trim() || 'git'

function git(cwd: string, ...args: string[]) {
  return execFileSync(gitBin, args, { cwd, windowsHide: true, encoding: 'utf8' }).trim()
}

beforeAll(() => {
  // Windows may already use a long per-sandbox prefix for %TEMP%.
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'wt-')))
  // A hook or an inherited index must never point the fixture at the user's repository.
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_') && key !== 'GIT_PATH') vi.stubEnv(key, undefined)
  }
  const config = join(root, 'gitconfig')
  writeFileSync(
    config,
    '[user]\n\tname = Fixture\n\temail = test@example.invalid\n[core]\n\tautocrlf = false\n\thooksPath = .disabled-hooks\n\tlongpaths = true\n'
  )
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  vi.stubEnv('GIT_CONFIG_GLOBAL', config)
  vi.stubEnv('GIT_CEILING_DIRECTORIES', root)
})

afterAll(() => {
  vi.unstubAllEnvs()
  if (root) rmSync(root, { recursive: true, force: true })
})

const initial = 'one\n2\n3\n4\n5\n6\n7\n8\n9\nten\n'

function fixture() {
  const dir = mkdtempSync(join(root, 't'))
  const workspace = join(dir, '项目 app')
  const storage = join(dir, 's')
  mkdirSync(workspace)
  git(workspace, 'init', '-q', '-b', 'main')
  writeFileSync(join(workspace, '.gitignore'), '*.ignored\n')
  writeFileSync(join(workspace, 'code.txt'), initial)
  writeFileSync(join(workspace, 'notes.txt'), 'notes\n')
  git(workspace, 'add', '--', '.')
  git(workspace, 'commit', '-qm', 'Initial')
  const service = createSessionWorktreeService(storage)
  const session = (sessionId: string) => ({ workspace, sessionId })
  async function prepare(sessionId: string) {
    const state = await service.run({ ...session(sessionId), action: 'prepare' })
    expect(state.status, state.message).toBe('isolated')
    expect(state.workspace).not.toBe(workspace)
    return state.workspace
  }
  const preview = (id: string) => service.run({ ...session(id), action: 'preview' })
  const merge = (id: string, revision?: string) =>
    service.run({ ...session(id), action: 'merge', revision })
  return { workspace, storage, service, session, prepare, preview, merge }
}

describe('session worktrees with real Git repositories', { timeout: 60_000 }, () => {
  it('creates a checkout on the first writable run even without renderer preflight', async () => {
    const { workspace, service, session } = fixture()
    const run = (sessionId: string, writable: boolean) =>
      service.begin({ ...session(sessionId), writable })
    const read = await run('a', false)
    expect(read.workspace).toBe(workspace)
    read.release()
    const [a, b] = await Promise.all([run('a', true), run('b', true)])
    try {
      expect(new Set([workspace, a.workspace, b.workspace]).size).toBe(3)
      writeFileSync(join(a.workspace, 'local.txt'), 'in progress\n')
    } finally {
      a.release()
      b.release()
    }
    const followUp = await run('a', false)
    try {
      expect(followUp.workspace).toBe(a.workspace)
      expect(readFileSync(join(followUp.workspace, 'local.txt'), 'utf8')).toBe('in progress\n')
      expect(existsSync(join(workspace, 'local.txt'))).toBe(false)
      expect(existsSync(join(b.workspace, 'local.txt'))).toBe(false)
    } finally {
      followUp.release()
    }
  })

  it('isolates parallel sessions, includes local changes once and reuses the checkout on restart', async () => {
    const { workspace, service, storage, session, prepare, preview } = fixture()
    writeFileSync(join(workspace, 'code.txt'), 'staged\n')
    git(workspace, 'add', '--', 'code.txt')
    writeFileSync(join(workspace, 'code.txt'), 'unstaged\n')
    writeFileSync(join(workspace, '新增 file.ts'), 'local\n')
    writeFileSync(join(workspace, 'secret.ignored'), 'private\n')
    const index = readFileSync(join(workspace, '.git', 'index'))
    const head = git(workspace, 'rev-parse', 'HEAD')
    expect((await service.run({ ...session('a'), action: 'status' })).status).toBe('ready')
    const [a, again, b] = await Promise.all([prepare('a'), prepare('a'), prepare('b')])
    expect(again).toBe(a)
    expect(b).not.toBe(a)
    for (const checkout of [a, b]) {
      expect(
        realpathSync.native(resolve(checkout, git(checkout, 'rev-parse', '--git-common-dir')))
      ).toBe(realpathSync.native(join(workspace, '.git')))
      expect(readFileSync(join(checkout, 'code.txt'), 'utf8')).toBe('unstaged\n')
      expect(readFileSync(join(checkout, '新增 file.ts'), 'utf8')).toBe('local\n')
      expect(existsSync(join(checkout, 'secret.ignored'))).toBe(false)
    }
    expect((await preview('a')).files).toEqual([])
    writeFileSync(join(a, 'code.txt'), 'first session\n')
    expect(readFileSync(join(workspace, 'code.txt'), 'utf8')).toBe('unstaged\n')
    expect(readFileSync(join(b, 'code.txt'), 'utf8')).toBe('unstaged\n')
    const restarted = createSessionWorktreeService(storage)
    const lease = await restarted.begin({ ...session('a'), writable: true })
    try {
      expect(lease.workspace).toBe(a)
      expect(readFileSync(join(lease.workspace, 'code.txt'), 'utf8')).toBe('first session\n')
    } finally {
      lease.release()
    }
    expect(git(workspace, 'rev-parse', 'HEAD')).toBe(head)
    expect(readFileSync(join(workspace, '.git', 'index'))).toEqual(index)
  })

  it('merges independent edits to one file without committing or changing the original index', async () => {
    const { workspace, prepare, preview, merge } = fixture()
    writeFileSync(join(workspace, 'notes.txt'), 'staged user note\n')
    git(workspace, 'add', '--', 'notes.txt')
    const index = readFileSync(join(workspace, '.git', 'index'))
    const head = git(workspace, 'rev-parse', 'HEAD')
    const [a, b] = await Promise.all([prepare('a'), prepare('b')])
    writeFileSync(join(a, 'code.txt'), initial.replace('one', 'first'))
    writeFileSync(join(b, 'code.txt'), initial.replace('ten', 'last'))
    writeFileSync(join(workspace, 'notes.txt'), 'unstaged user note\n')
    for (const id of ['a', 'b']) {
      const review = await preview(id)
      expect(review.files).toEqual(['code.txt'])
      expect(review.conflicts).toEqual([])
      expect(review.revision).toBeTruthy()
      const result = await merge(id, review.revision)
      expect(result.status, result.message).toBe('merged')
      expect((await preview(id)).files).toEqual([])
    }
    expect(readFileSync(join(workspace, 'code.txt'), 'utf8')).toBe(
      initial.replace('one', 'first').replace('ten', 'last')
    )
    expect(readFileSync(join(workspace, 'notes.txt'), 'utf8')).toBe('unstaged user note\n')
    expect(readFileSync(join(workspace, '.git', 'index'))).toEqual(index)
    expect(git(workspace, 'rev-parse', 'HEAD')).toBe(head)
    // A follow-up edit must not revert the other session's merged lines.
    expect(await prepare('b')).toBe(b)
    writeFileSync(join(b, 'follow-up.txt'), 'next turn\n')
    expect((await preview('b')).files).toEqual(['follow-up.txt'])
  })

  it('reports conflicting paths and never partially applies an otherwise valid file', async () => {
    const { workspace, prepare, preview, merge } = fixture()
    const [a, b] = await Promise.all([prepare('a'), prepare('b')])
    writeFileSync(join(a, 'code.txt'), 'first version\n')
    writeFileSync(join(b, 'code.txt'), 'second version\n')
    writeFileSync(join(b, 'new.txt'), 'independent\n')
    expect((await merge('a', (await preview('a')).revision)).status).toBe('merged')
    const conflict = await preview('b')
    expect(conflict.status).toBe('conflict')
    expect(conflict.conflicts).toContain('code.txt')
    expect((await merge('b', conflict.revision)).status).not.toBe('merged')
    expect(existsSync(join(workspace, 'new.txt'))).toBe(false)
    expect(readFileSync(join(workspace, 'code.txt'), 'utf8')).toBe('first version\n')
    expect(readFileSync(join(b, 'code.txt'), 'utf8')).toBe('second version\n')
    expect(git(workspace, 'ls-files', '-u')).toBe('')
  })

  it('rejects stale previews from either side and blocks merging while the session runs', async () => {
    const { workspace, service, session, prepare, preview, merge } = fixture()
    const a = await prepare('a')
    writeFileSync(join(a, 'code.txt'), 'planned\n')
    const review = await preview('a')
    const lease = await service.begin({ ...session('a'), writable: true })
    try {
      expect((await merge('a', review.revision)).status).not.toBe('merged')
    } finally {
      lease.release()
    }
    expect((await merge('a')).status).not.toBe('merged')
    writeFileSync(join(a, 'code.txt'), 'changed since preview\n')
    expect((await merge('a', review.revision)).status).not.toBe('merged')
    expect(readFileSync(join(workspace, 'code.txt'), 'utf8')).toBe(initial)
    const newer = await preview('a')
    writeFileSync(join(workspace, 'code.txt'), 'human edit\n')
    expect((await merge('a', newer.revision)).status).not.toBe('merged')
    expect(readFileSync(join(workspace, 'code.txt'), 'utf8')).toBe('human edit\n')
  })

  it('serializes concurrent merges and requires a fresh preview for the second writer', async () => {
    const { workspace, prepare, preview, merge } = fixture()
    const ids = ['a', 'b']
    const reviews = await Promise.all(
      ids.map(async (id) => {
        const checkout = await prepare(id)
        writeFileSync(join(checkout, id + '.txt'), id)
        return preview(id)
      })
    )
    const results = await Promise.all(ids.map((id, i) => merge(id, reviews[i]!.revision)))
    expect(results.map((result) => result.status).sort()).toEqual(['error', 'merged'])
    const losingId = ids[results.findIndex((result) => result.status === 'error')]!
    expect(existsSync(join(workspace, losingId + '.txt'))).toBe(false)
    const retry = await preview(losingId)
    expect((await merge(losingId, retry.revision)).status).toBe('merged')
    for (const id of ids) expect(readFileSync(join(workspace, id + '.txt'), 'utf8')).toBe(id)
  })

  it('prevents a merge after switching the source branch even at the same commit', async () => {
    const { workspace, prepare, preview, merge } = fixture()
    const a = await prepare('a')
    writeFileSync(join(a, 'code.txt'), 'changed\n')
    const review = await preview('a')
    git(workspace, 'switch', '-qc', 'different')
    expect((await merge('a', review.revision)).status).toBe('error')
    expect((await preview('a')).status).toBe('error')
    expect(readFileSync(join(workspace, 'code.txt'), 'utf8')).toBe(initial)
    expect(git(workspace, 'branch', '--show-current')).toBe('different')
  })

  it('only applies files within the selected project in a larger repository', async () => {
    const { workspace, service } = fixture()
    const project = join(workspace, '子项目 app')
    mkdirSync(project)
    writeFileSync(join(workspace, 'untracked-sibling.txt'), 'private draft\n')
    writeFileSync(join(project, 'app.ts'), 'before\n')
    const input = { workspace: project, sessionId: 'nested' }
    const isolated = await service.run({ ...input, action: 'prepare' })
    expect(isolated.status, isolated.message).toBe('isolated')
    const app = join(isolated.workspace, 'app.ts')
    expect(existsSync(join(isolated.workspace, '..', 'untracked-sibling.txt'))).toBe(false)
    expect(readFileSync(app, 'utf8')).toBe('before\n')
    writeFileSync(app, 'after\n')
    const outside = join(isolated.workspace, '..', 'notes.txt')
    writeFileSync(outside, 'outside selected project\n')
    expect((await service.run({ ...input, action: 'preview' })).status).toBe('error')
    expect(readFileSync(join(project, 'app.ts'), 'utf8')).toBe('before\n')
    writeFileSync(outside, 'notes\n')
    const review = await service.run({ ...input, action: 'preview' })
    expect(review.files).toEqual(['app.ts'])
    const merged = await service.run({ ...input, action: 'merge', revision: review.revision })
    expect(merged.status, merged.message).toBe('merged')
    expect(readFileSync(join(project, 'app.ts'), 'utf8')).toBe('after\n')
    expect(readFileSync(join(workspace, 'notes.txt'), 'utf8')).toBe('notes\n')
  })

  it('never overwrites an ignored local file with a forced addition from a session', async () => {
    const { workspace, prepare, preview, merge } = fixture()
    const local = join(workspace, 'local.ignored')
    writeFileSync(local, 'private settings\n')
    const a = await prepare('a')
    expect(existsSync(join(a, 'local.ignored'))).toBe(false)
    writeFileSync(join(a, 'local.ignored'), 'incoming\n')
    git(a, 'add', '-f', '--', 'local.ignored')
    const review = await preview('a')
    expect(review.status).toBe('conflict')
    expect(review.conflicts).toContain('local.ignored')
    expect((await merge('a', review.revision)).status).not.toBe('merged')
    expect(readFileSync(local, 'utf8')).toBe('private settings\n')
  })

  it('includes committed changes, deletions and new binary files and protects pending work on cleanup', async () => {
    const { workspace, service, prepare, preview, merge } = fixture()
    const a = await prepare('a')
    writeFileSync(join(a, 'code.txt'), 'committed in session\n')
    git(a, 'add', '--', 'code.txt')
    git(a, 'commit', '-qm', 'Session change')
    // A clean git status in the worktree does not mean its commits have been merged.
    await service.cleanup('a')
    expect(readFileSync(join(a, 'code.txt'), 'utf8')).toBe('committed in session\n')
    unlinkSync(join(a, 'notes.txt'))
    const bytes = Buffer.from([0, 1, 2, 255, 13, 10, 0])
    writeFileSync(join(a, '新增 file.bin'), bytes)
    const review = await preview('a')
    expect(review.files.sort()).toEqual(['code.txt', 'notes.txt', '新增 file.bin'])
    const merged = await merge('a', review.revision)
    expect(merged.status, merged.message).toBe('merged')
    expect(readFileSync(join(workspace, 'code.txt'), 'utf8')).toBe('committed in session\n')
    expect(readFileSync(join(workspace, '新增 file.bin'))).toEqual(bytes)
    expect(existsSync(join(workspace, 'notes.txt'))).toBe(false)
    await service.cleanup('a')
    expect(existsSync(a)).toBe(false)
    expect(git(workspace, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1)
  })

  it('keeps ignored output on cleanup and does not silently recreate a missing checkout', async () => {
    const { service, session, prepare } = fixture()
    const a = await prepare('a')
    const local = join(a, 'settings.ignored')
    writeFileSync(local, 'do not discard')
    await service.cleanup('a')
    expect(readFileSync(local, 'utf8')).toBe('do not discard')
    unlinkSync(join(a, '.git'))
    const state = await service.run({ ...session('a'), action: 'prepare' })
    expect(state.status).toBe('error')
    await expect(service.begin({ ...session('a'), writable: true })).rejects.toThrow()
  })

  it('isolates an unborn branch without creating a first commit in the original checkout', async () => {
    const dir = mkdtempSync(join(root, 'u'))
    const workspace = join(dir, 'repo')
    mkdirSync(workspace)
    git(workspace, 'init', '-q', '-b', 'main')
    writeFileSync(join(workspace, 'draft.txt'), 'v1')
    const service = createSessionWorktreeService(join(dir, 's'))
    const input = { workspace, sessionId: 'first' }
    const prepared = await service.run({ ...input, action: 'prepare' })
    expect(prepared.status, prepared.message).toBe('isolated')
    writeFileSync(join(prepared.workspace, 'draft.txt'), 'v2')
    const preview = await service.run({ ...input, action: 'preview' })
    expect(preview.files).toEqual(['draft.txt'])
    const result = await service.run({ ...input, action: 'merge', revision: preview.revision })
    expect(result.status, result.message).toBe('merged')
    expect(readFileSync(join(workspace, 'draft.txt'), 'utf8')).toBe('v2')
    expect(existsSync(join(workspace, '.git', 'index'))).toBe(false)
    expect(git(workspace, 'branch', '--list')).toBe('')
    expect(git(workspace, 'status', '--porcelain', '--branch')).toContain('?? draft.txt')
  })

  it('detects same-size edits made in the same timestamp tick as the session index', async () => {
    const { workspace, prepare, preview, merge } = fixture()
    // Reproduce a coarse filesystem clock without relying on process scheduling.
    git(workspace, 'config', 'core.trustctime', 'false')
    git(workspace, 'config', 'core.checkStat', 'minimal')
    const checkout = await prepare('racy')
    const file = join(checkout, 'notes.txt')
    const index = git(checkout, 'rev-parse', '--path-format=absolute', '--git-path', 'index')
    const tick = Math.floor(Date.now() / 1000) - 60
    utimesSync(file, tick, tick)
    git(checkout, 'add', '--', 'notes.txt')
    utimesSync(index, tick, tick)
    writeFileSync(file, 'edits\n')
    utimesSync(file, tick, tick)
    const review = await preview('racy')
    expect(review.files).toEqual(['notes.txt'])
    expect((await merge('racy', review.revision)).status).toBe('merged')
    expect(readFileSync(join(workspace, 'notes.txt'), 'utf8')).toBe('edits\n')
  })

  it('keeps non-Git folders local with one writer and releases the lease for later sessions', async () => {
    const plain = mkdtempSync(join(root, 'plain-'))
    const service = createSessionWorktreeService(mkdtempSync(join(root, 'state-')))
    const request = { workspace: plain, sessionId: 'a' }
    expect((await service.run({ ...request, action: 'prepare' })).status).toBe('local')
    const first = await service.begin({ ...request, writable: true })
    try {
      expect(first.workspace).toBe(plain)
      await expect(service.begin({ ...request, sessionId: 'b', writable: true })).rejects.toThrow()
    } finally {
      first.release()
    }
    const next = await service.begin({ ...request, sessionId: 'b', writable: true })
    next.release()
    expect(existsSync(join(plain, '.git'))).toBe(false)
  })
})
