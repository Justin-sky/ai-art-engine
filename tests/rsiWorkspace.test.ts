import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RsiWorkspace, type RsiFiles } from '../src/main/agent/rsiWorkspace'

// Inject a concurrent edit or an I/O error at the precise time a writable handle opens.
vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, open: vi.fn(fs.open) }
})

let base: string
let root: string
let workspace: RsiWorkspace
const original = '\uFEFFhello\r\n世界\r\n'
const disk = (file: string) => readFileSync(join(root, file), 'utf8')

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'rsi-workspace-'))
  root = join(base, 'project')
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'src/file.ts'), original)
  workspace = new RsiWorkspace(root)
})

afterEach(() => {
  vi.mocked(open).mockReset()
  rmSync(base, { recursive: true, force: true })
})

describe('isolated candidates', () => {
  it('branches immutably, normalizes Windows paths and removes changes reverted to the original', async () => {
    const branch = await workspace.stage({}, 'src\\file.ts', 'first')
    const second = await workspace.stage(branch, './src/file.ts', 'second')
    const reverted = await workspace.stage(second, 'src/file.ts', original)
    expect(branch).toEqual({ 'src/file.ts': 'first' })
    expect(await workspace.read('src/file.ts', second)).toBe('second')
    expect(reverted).toEqual({})
    expect(await workspace.read('src/file.ts', reverted)).toBe(original)
    expect(await workspace.original('src/file.ts')).toBe(original)
    expect(await workspace.original('missing.ts')).toBeUndefined()
    expect(disk('src/file.ts')).toBe(original)
    expect(workspace.dump()).toEqual({ 'src/file.ts': original, 'missing.ts': null })
  })

  it('searches the candidate view with line numbers, including new files and excluding superseded contents', async () => {
    let files = await workspace.stage({}, 'src/file.ts', 'first\nfound here')
    files = await workspace.stage(files, 'new/file.md', 'newly found')
    expect(await workspace.search('hello', files)).toBe('')
    expect(await workspace.search('FOUND', files)).toBe(
      'src/file.ts:2: found here\nnew/file.md:1: newly found'
    )
    expect(await workspace.search('file.md', files)).toContain('new/file.md:1: newly found')
    expect(await workspace.search('世界', {})).toContain('src/file.ts:2: 世界')
    expect(existsSync(join(root, 'new'))).toBe(false)
  })

  it('prioritizes deep filename matches ahead of shallow references and tracks matched files only', async () => {
    const nested = 'src/' + 'a/'.repeat(35)
    mkdirSync(join(root, nested), { recursive: true })
    writeFileSync(join(root, nested, 'core.ts'), 'deep source')
    for (let i = 0; i < 8; i++) writeFileSync(join(root, `ref${i}.txt`), 'core.ts\n'.repeat(5))
    // Test match ordering independently of the discovery deadline on a busy filesystem.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    const hits = await workspace.search('core.ts', {}).finally(() => clock.mockRestore())
    expect(hits.split('\n')[0]).toBe(nested + 'core.ts:1: deep source')
    expect(workspace.dump()).not.toHaveProperty('src/file.ts')
    expect(workspace.dump()[nested + 'core.ts']).toMatch(/^\0sha256:/)
  })

  it('bounds search output and file count, per-file size and total UTF-8 bytes', async () => {
    await expect(workspace.stage({}, 'big.txt', '字'.repeat(90_000))).rejects.toMatchObject({
      code: 'rsi.fileLimit'
    })
    const files: RsiFiles = {}
    for (let i = 0; i < 8; i++) files[`f${i}.txt`] = 'a'.repeat(256 * 1024)
    await expect(workspace.stage(files, 'extra.txt', 'b')).rejects.toMatchObject({
      code: 'rsi.fileLimit'
    })
    const many = Object.fromEntries(
      Array.from({ length: 64 }, (_, i) => [`item${i}.ts`, 'hit'.repeat(200)])
    )
    await expect(workspace.stage(many, 'extra.txt', 'b')).rejects.toMatchObject({
      code: 'rsi.fileLimit'
    })
    expect((await workspace.search('hit', many)).split('\n').length).toBeLessThanOrEqual(40)
  })
})

describe('workspace boundaries', () => {
  it('rejects volume roots, traversal, Windows devices and aliases, hidden files, secrets and forged paths', async () => {
    expect(workspace.root).toBe(realpathSync.native(root))
    expect(() => new RsiWorkspace(parse(root).root)).toThrow()
    mkdirSync(join(root, '.git', 'hooks'), { recursive: true })
    expect(() => new RsiWorkspace(join(root, '.git', 'hooks'))).toThrow()
    for (const path of [
      '../escape',
      '..\\escape',
      '/absolute',
      'C:local',
      'C:\\absolute',
      '\\\\server\\share',
      'NUL.txt',
      'a.ts:stream',
      'GIT~1/config',
      'a./file',
      'a /file',
      '.git/config',
      '.env',
      'config/.env.local',
      'secrets.json',
      'id_rsa',
      'ssl/key.pem',
      'credentials.json',
      'node_modules/lib/a.js',
      '__proto__'
    ]) {
      await expect(workspace.stage({}, path, 'text')).rejects.toMatchObject({
        code: 'rsi.invalidPath'
      })
      expect(() => workspace.restore({ [path]: null })).toThrow()
      await expect(workspace.commit({ [path]: 'text' })).rejects.toThrow()
    }
    expect(() => workspace.restore({ 'src\\file.ts': 's' })).toThrow()
    await expect(workspace.commit({ 'src/file.ts': 'forged' })).rejects.toMatchObject({
      code: 'rsi.fileConflict'
    })
    expect(disk('src/file.ts')).toBe(original)
  })

  it('does not expose credentials, invalid UTF-8, binary or oversized data through read or search', async () => {
    const data = {
      '.env': 'key=hidden-value',
      'secrets.json': 'hidden-value',
      'config.json': '{"apiKey":"hidden-value"}',
      'config.yaml': 'OPENAI_API_KEY: hidden-value',
      'data.txt': 'hidden-value\0',
      'invalid.txt': Buffer.concat([Buffer.from([0xff]), Buffer.from('hidden-value')]),
      'large.txt': 'hidden-value' + 'a'.repeat(256 * 1024)
    }
    for (const [file, value] of Object.entries(data)) {
      writeFileSync(join(root, file), value)
      await expect(workspace.read(file, {})).rejects.toThrow()
      await expect(workspace.stage({}, file, 'replacement')).rejects.toThrow()
    }
    await expect(workspace.stage({}, 'new.txt', '\uD800')).rejects.toThrow()
    expect(await workspace.search('hidden-value', {})).toBe('')
  })

  it('skips symlinks, junctions, hardlinks and paths swapped after staging', async () => {
    writeFileSync(join(base, 'outside.txt'), 'external')
    symlinkSync(base, join(root, 'bridge'), process.platform === 'win32' ? 'junction' : 'dir')
    linkSync(join(base, 'outside.txt'), join(root, 'alias.txt'))
    for (const file of ['bridge/outside.txt', 'bridge/missing.ts', 'alias.txt']) {
      await expect(workspace.stage({}, file, 'replacement')).rejects.toThrow()
    }
    expect(await workspace.search('external', {})).toBe('')
    const files = await workspace.stage({}, 'newDir/outside.txt', 'replacement')
    symlinkSync(base, join(root, 'newDir'), process.platform === 'win32' ? 'junction' : 'dir')
    await expect(workspace.commit(files)).rejects.toThrow()
    expect(readFileSync(join(base, 'outside.txt'), 'utf8')).toBe('external')
  })

  it('rejects a parent directory swapped for a junction even if it points to the same original file', async () => {
    const files = await workspace.stage({}, 'src/file.ts', 'replacement')
    renameSync(join(root, 'src'), join(root, 'moved'))
    symlinkSync(
      join(root, 'moved'),
      join(root, 'src'),
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    await expect(workspace.commit(files)).rejects.toThrow()
    expect(disk('moved/file.ts')).toBe(original)
  })
})

describe('promotion and recovery', () => {
  it('rechecks and rolls back large reviewed text without waiving path or credential checks', async () => {
    const before = 'old paragraph.\n'.repeat(25_000)
    const after = '核实后的依据。\n'.repeat(100_000)
    expect(Buffer.byteLength(after)).toBeGreaterThan(2 * 1024 * 1024)
    const file = 'report.md'
    writeFileSync(join(root, file), before)
    const reviewed = () => new RsiWorkspace(root, undefined, { pagedReview: true })
    workspace = reviewed()
    for (const [path, content] of [
      ['../escape', after],
      [file, after + 'api_key=hidden-value'],
      [file, after + '\0']
    ])
      await expect(workspace.stage({}, path, content)).rejects.toMatchObject({
        code: 'rsi.invalidPath'
      })
    let files = await workspace.stage({}, file, after)
    files = await workspace.stage(files, 'new.txt', 'second')
    const resumed = reviewed()
    resumed.restore(JSON.parse(JSON.stringify(workspace.dump())))
    expect(await resumed.read(file, files)).toBe(after)
    const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    vi.mocked(open).mockImplementation(async (path, flags, mode) => {
      if (flags === 'wx+') throw new Error('late failure')
      return fs.open(path, flags, mode)
    })
    await expect(resumed.commit(files)).rejects.toThrow('late failure')
    expect(disk(file)).toBe(before)
    vi.mocked(open).mockReset()
    await resumed.commit(files)
    expect(disk(file)).toBe(after)
  })
  it('journals read-only checks as digests, promotes them to full originals only on edit and rejects forged snapshots', async () => {
    await workspace.read('src/file.ts', {})
    const saved = workspace.dump()
    expect(saved['src/file.ts']).toMatch(/^\0sha256:/)
    expect(saved['src/file.ts']).not.toContain('hello')
    const resumed = new RsiWorkspace(root)
    resumed.restore(JSON.parse(JSON.stringify(saved)))
    await resumed.assertFresh({})
    expect(await resumed.original('src/file.ts')).toBe(original)
    await expect(resumed.assertFresh({ 'src/file.ts': 'forged' })).rejects.toMatchObject({
      code: 'rsi.fileConflict'
    })
    const files = await resumed.stage({}, 'src/file.ts', 'new')
    expect(resumed.dump()['src/file.ts']).toBe(original)
    await resumed.assertFresh(files)
    expect(() => resumed.restore({ 'src/file.ts': '\0sha256:invalid' })).toThrow()
    expect(() => resumed.restore({ '../escape': saved['src/file.ts'] })).toThrow()
  })

  it.each(['read', 'search', 'absent'])(
    'detects changes in %s dependencies after restoring a checkpoint',
    async (source) => {
      if (source === 'read') await workspace.read('src/file.ts', {})
      if (source === 'search') await workspace.search('世界', {})
      if (source === 'absent') await workspace.original('absent.ts')
      const files = await workspace.stage({}, 'new.ts', 'candidate')
      const resumed = new RsiWorkspace(root)
      resumed.restore(JSON.parse(JSON.stringify(workspace.dump())))
      await resumed.assertFresh(files)
      writeFileSync(join(root, source === 'absent' ? 'absent.ts' : 'src/file.ts'), 'edited')
      await expect(resumed.assertFresh({})).rejects.toMatchObject({ code: 'rsi.fileConflict' })
      await expect(resumed.commit(files)).rejects.toMatchObject({ code: 'rsi.fileConflict' })
      expect(existsSync(join(root, 'new.ts'))).toBe(false)
    }
  )

  it('rolls back when an unchanged dependency changes during promotion', async () => {
    await workspace.read('src/file.ts', {})
    const files = await workspace.stage({}, 'new.ts', 'candidate')
    const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    vi.mocked(open).mockImplementation(async (path, flags, mode) => {
      if (flags === 'wx+') writeFileSync(join(root, 'src/file.ts'), 'other edit')
      return fs.open(path, flags, mode)
    })
    await expect(workspace.commit(files)).rejects.toMatchObject({ code: 'rsi.fileConflict' })
    expect(existsSync(join(root, 'new.ts'))).toBe(false)
    expect(disk('src/file.ts')).toBe('other edit')
  })

  it.each(['before', 'during', 'after last write', 'during final check'])(
    'cancels %s and rolls back only its own changes',
    async (when) => {
      let files = await workspace.stage({}, 'src/file.ts', 'replacement')
      files = await workspace.stage(files, 'new/deep/item.ts', 'added')
      const controller = new AbortController()
      if (when === 'before') controller.abort()
      const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
      vi.mocked(open).mockImplementation(async (path, flags, mode) => {
        const handle = await fs.open(path, flags, mode)
        if (when === 'during' && flags === 'wx+') controller.abort()
        if (when === 'after last write' && flags === 'wx+') {
          const truncate = handle.truncate.bind(handle)
          vi.spyOn(handle, 'truncate').mockImplementationOnce(async (size) => {
            await truncate(size)
            controller.abort()
          })
        }
        if (when === 'during final check' && flags === 'r' && String(path).endsWith('item.ts'))
          controller.abort()
        return handle
      })
      await expect(workspace.commit(files, controller.signal)).rejects.toMatchObject({
        name: 'AbortError'
      })
      expect(disk('src/file.ts')).toBe(original)
      expect(existsSync(join(root, 'new'))).toBe(false)
      await workspace.assertFresh(files)
    }
  )
  it('restores the original snapshots through JSON and applies only the selected branch, preserving empty and new files', async () => {
    await workspace.stage({}, 'other.txt', 'discard')
    let files = await workspace.stage({}, 'src/file.ts', '')
    files = await workspace.stage(files, 'nested/src/new.ts', '新增\r\n')
    const saved = JSON.parse(JSON.stringify(workspace.dump()))
    const resumed = new RsiWorkspace(root)
    resumed.restore(saved)
    saved['src/file.ts'] = 'tampering'
    expect(await resumed.original('src/file.ts')).toBe(original)
    expect(await resumed.original('nested/src/new.ts')).toBeUndefined()
    await resumed.commit(files)
    expect(disk('src/file.ts')).toBe('')
    expect(disk('nested/src/new.ts')).toBe('新增\r\n')
    expect(existsSync(join(root, 'other.txt'))).toBe(false)
  })

  it('detects a change between reading and staging and after restoring from a checkpoint', async () => {
    expect(await workspace.search('世界', {})).toContain('src/file.ts:2')
    writeFileSync(join(root, 'src/file.ts'), 'changed')
    await expect(workspace.stage({}, 'src/file.ts', 'replacement')).rejects.toMatchObject({
      code: 'rsi.fileConflict'
    })
    const active = new RsiWorkspace(root)
    let files = await active.stage({}, 'first.txt', 'first')
    files = await active.stage(files, 'src/file.ts', 'new')
    const resumed = new RsiWorkspace(root)
    resumed.restore(active.dump())
    writeFileSync(join(root, 'src/file.ts'), 'newer')
    await expect(resumed.commit(files)).rejects.toMatchObject({ code: 'rsi.fileConflict' })
    expect(existsSync(join(root, 'first.txt'))).toBe(false)
    expect(disk('src/file.ts')).toBe('newer')
  })

  it('uses exclusive creation and undoes earlier writes and directories on a late conflict', async () => {
    let files = await workspace.stage({}, 'src/file.ts', 'short')
    files = await workspace.stage(files, 'new/dir/custom.txt', 'first')
    files = await workspace.stage(files, 'conflict.txt', 'mine')
    const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    vi.mocked(open).mockImplementation(async (path, flags, mode) => {
      if (flags === 'wx+' && String(path).endsWith('conflict.txt')) writeFileSync(path, 'theirs')
      return fs.open(path, flags, mode)
    })
    await expect(workspace.commit(files)).rejects.toThrow()
    expect(disk('src/file.ts')).toBe(original)
    expect(disk('conflict.txt')).toBe('theirs')
    expect(existsSync(join(root, 'new'))).toBe(false)
  })

  it('checks the opened file again after preflight and leaves a concurrent editor in control', async () => {
    const files = await workspace.stage({}, 'src/file.ts', 'replacement')
    const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    vi.mocked(open).mockImplementation(async (path, flags, mode) => {
      if (flags === 'r+') writeFileSync(path, 'changed since preflight')
      return fs.open(path, flags, mode)
    })
    await expect(workspace.commit(files)).rejects.toMatchObject({ code: 'rsi.fileConflict' })
    expect(disk('src/file.ts')).toBe('changed since preflight')
  })

  it('recovers the original even if truncating a partly written file fails', async () => {
    const files = await workspace.stage({}, 'src/file.ts', 'short')
    const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    vi.mocked(open).mockImplementation(async (path, flags, mode) => {
      const handle = await fs.open(path, flags, mode)
      if (flags === 'r+')
        vi.spyOn(handle, 'truncate').mockRejectedValueOnce(new Error('disk failure'))
      return handle
    })
    await expect(workspace.commit(files)).rejects.toThrow('disk failure')
    expect(disk('src/file.ts')).toBe(original)
  })

  it('does not undo an external edit made during a failed promotion', async () => {
    let files = await workspace.stage({}, 'src/file.ts', 'updated')
    files = await workspace.stage(files, 'late.txt', 'second')
    const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    vi.mocked(open).mockImplementation(async (path, flags, mode) => {
      if (flags === 'wx+') {
        writeFileSync(join(root, 'src/file.ts'), 'up')
        throw new Error('disk failure')
      }
      return fs.open(path, flags, mode)
    })
    await expect(workspace.commit(files)).rejects.toMatchObject({ code: 'rsi.rollback' })
    expect(disk('src/file.ts')).toBe('up')
  })
})

describe('source search in asset-heavy projects', () => {
  it('finds the real source before similarly named scripts and metadata without hiding explicit metadata queries', async () => {
    const dir = 'Assets/Scripts/Gameplay'
    mkdirSync(join(root, dir, 'Player'), { recursive: true })
    for (let i = 0; i < 45; i++)
      writeFileSync(join(root, dir, 'Helper' + i + '.meta'), 'class Player')
    writeFileSync(join(root, dir, 'FollowPlayer.cs'), 'class FollowPlayer')
    const path = dir + '/Player/Player.cs'
    writeFileSync(join(root, path), 'public class Player {}')
    writeFileSync(join(root, path + '.meta'), 'guid: metadata')
    expect((await workspace.search('Player.cs', {})).split('\n')[0]).toContain(path + ':1:')
    expect((await workspace.search('class Player', {})).split('\n')[0]).toContain(path + ':1:')
    expect(await workspace.search(dir + '/', {})).toContain(path + ':1:')
    expect(await workspace.search(path.replaceAll('/', '\\'), {})).toContain(path + ':1:')
    expect(await workspace.search('Player.cs.meta', {})).toContain(path + '.meta:1:')
  })
  it('stops searching when cancelled', async () => {
    const cancel = new AbortController()
    const request = workspace.search('file', {}, cancel.signal)
    cancel.abort(new Error('cancelled'))
    await expect(request).rejects.toThrow('cancelled')
    expect(workspace.dump()).toEqual({})
  })
})
