import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { GameCandidateInput } from '../src/shared/gameCandidate'
import type { GameAgentPlayInput, GameAgentPlayReport } from '../src/shared/gameAgentPlay'
import { evaluateGamePlaySmoke } from '../src/shared/gamePlayJob'

const mock = vi.hoisted(() => ({
  root: '',
  profile: '',
  play: vi.fn<(input: GameAgentPlayInput) => Promise<GameAgentPlayReport>>(),
  failSmoke: false
}))
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => mock.profile, getAppPath: () => process.cwd() }
}))
vi.mock('../src/main/services/projectService', () => ({
  projectService: { getRoot: () => mock.root, isOpen: () => !!mock.root }
}))
vi.mock('../src/main/services/gameAgentPlayService', () => ({ runGameAgentPlay: mock.play }))
vi.mock('../src/main/services/gamePlaySmokeService', () => ({
  runGamePlaySmokeTest: async ({ htmlRelativePath }: { htmlRelativePath: string }) => {
    const html = readFileSync(join(mock.root, htmlRelativePath), 'utf8')
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).not.toContain('/*APP_JS*/')
    return evaluateGamePlaySmoke({
      htmlRelativePath,
      durationMs: 350,
      errors: mock.failSmoke ? ['failed startup'] : [],
      warnings: [],
      samples: [
        { meanLuma: 16, hash: 'h1', pixels: 1 },
        { meanLuma: 18, hash: 'h2', pixels: 1 }
      ]
    })
  }
}))
const { writeNodeGamePlayScaffold } = await import('../src/main/services/gamePlayScaffold')
const { manageGameCandidate, acceptGameCandidate } =
  await import('../src/main/services/gameCandidateService')
const { manageGameVersions } = await import('../src/main/services/gameVersionService')
const { getGamePlayJob } = await import('../src/main/services/gamePlayJobService')
const path = 'Games/example/project'
let temp = '',
  project = '',
  id = ''
const main = 'src/main.js'
const mainFile = () => join(project, main)
const readMain = () => readFileSync(mainFile(), 'utf8')
function args(
  action: GameCandidateInput['action'],
  args: Partial<GameCandidateInput> = {}
): GameCandidateInput {
  return {
    action,
    workspace: mock.root,
    projectRelativeDir: path,
    candidateId: id || undefined,
    ...args
  }
}
const run = (action: GameCandidateInput['action'], input?: Partial<GameCandidateInput>) =>
  manageGameCandidate(args(action, input))
const patch = (content: string) => run('patch', { files: [{ path: main, content }] })
const approval = (revision: string) => acceptGameCandidate(args('accept', { revision }))
const result = async (input: GameAgentPlayInput): Promise<GameAgentPlayReport> => ({
  status: 'pass',
  errors: [],
  durationMs: 350,
  deterministic: true,
  runs: input.seeds!.map((seed, i) => ({
    input: 'bridge',
    heldOut: !!i,
    seed: i ? '' : seed,
    status: 'pass',
    deterministic: true,
    durationMs: 160,
    errors: 0,
    steps: [],
    checks: [{ name: 'score', passed: true }],
    logs: [],
    diagnostics: [],
    collisions: [],
    changed: true,
    frames: 48,
    before: '',
    after: ''
  }))
})
async function start(extra?: Partial<GameCandidateInput>) {
  const item = await run('start', extra)
  id = item.candidate!.id
  return item
}
beforeEach(() => {
  temp = realpathSync.native(mkdtempSync(join(tmpdir(), 'game-candidates-')))
  mock.profile = join(temp, 'profile')
  mkdirSync(mock.profile)
  mock.root = join(temp, 'studio')
  project = join(mock.root, path)
  id = ''
  mock.failSmoke = false
  mock.play.mockReset().mockImplementation(result)
  writeNodeGamePlayScaffold(project, '2d')
})
afterEach(() => rmSync(temp, { recursive: true, force: true }))

describe('isolated game development candidates', () => {
  it.each(['2d', '3d'] as const)(
    'builds the real %s entry offline, previews only tested bytes, confirms and restores',
    async (mode) => {
      if (mode === '3d') writeNodeGamePlayScaffold(project, '3d')
      const original = readMain()
      const baseline = await start({ objective: 'Add a marker' })
      expect(baseline.files).toContain(main)
      expect(baseline.files).not.toContain('src/core/studio.js')
      const modified = original + "\nconsole.log('candidate-asset')"
      await patch(modified)
      expect(readMain()).toBe(original)
      expect((await run('read', { path: main })).content).toBe(modified)
      const checked = await run('verify')
      expect(checked.candidate?.status, checked.candidate?.error).toBe('passed')
      const review = await run('preview')
      expect(review.changes?.map((c) => c.path)).toEqual([main])
      expect(review.html).toContain('candidate-asset')
      expect(review.html).toEqual(mock.play.mock.calls[0][0].html)
      expect(existsSync(join(project, 'dist'))).toBe(false)
      expect(readMain()).toEqual(original)
      const rev = checked.candidate!.revision
      await expect(run('accept', { revision: rev })).rejects.toThrow('CONFIRM')
      await expect(approval('wrong')).rejects.toThrow('REVISION')
      const accepted = await approval(rev)
      expect(readMain()).toBe(modified)
      expect(readFileSync(join(project, 'dist/single.html'), 'utf8')).toBe(review.html)
      expect(getGamePlayJob('example')?.status).toBe('done')
      const versions = await manageGameVersions({
        workspace: mock.root,
        projectRelativeDir: path,
        action: 'list'
      })
      expect(versions.currentId).toBe(accepted.versionId)
      expect(versions.versions.filter((v) => v.status === 'checkpoint').length).toBe(2)
      await manageGameVersions({
        workspace: mock.root,
        projectRelativeDir: path,
        action: 'restore',
        versionId: baseline.candidate!.baselineId
      })
      expect(readMain()).toBe(original)
    },
    15000
  )

  it('requires both locked scenarios, with a separate private seed, and supports retries', async () => {
    const plan = { seed: 'primary', assertions: [{ path: 'score', op: 'gte', value: 1 }] }
    const extra = {
      seed: 'feedback',
      assertions: [{ path: 'lives', op: 'gte' as const, value: 2 }]
    }
    writeFileSync(
      join(project, 'game-studio.json'),
      JSON.stringify({ scenario: JSON.stringify(plan) })
    )
    await start({ plan: extra })
    const original = readMain()
    await patch(original + '\nconsole.log(1)')
    mock.play.mockImplementationOnce(result).mockImplementationOnce(async (input) => {
      const report = await result(input)
      report.runs[1].checks[0].passed = false
      return report
    })
    const failed = await run('verify', { plan: { seed: 'override' } })
    expect(failed.candidate?.status).toBe('failed')
    expect(mock.play.mock.calls.map(([r]) => r.seeds![0])).toEqual(['primary', 'feedback'])
    expect(mock.play.mock.calls.every(([r]) => r.seeds!.length === 2)).toBe(true)
    expect(JSON.stringify(failed)).not.toContain(mock.play.mock.calls[1][0].seeds![1])
    await expect(approval(failed.candidate!.revision)).rejects.toThrow('UNVERIFIED')
    expect((await run('preview')).changes).toHaveLength(1)
    expect((await run('preview')).html).toBeUndefined()
    await patch(original + '\nconsole.log(2)')
    const success = await run('verify')
    expect(success.candidate?.attempts.map((a) => a.status)).toEqual(['passed', 'failed'])
    expect(success.candidate?.attempts[0].additionalReport?.status).toBe('pass')
    await run('patch', { reset: true, files: [{ path: 'src/assets/extra.png', base64: 'AQID' }] })
    expect((await run('preview')).changes?.map((c) => c.path)).toEqual(['src/assets/extra.png'])
    expect((await run('preview')).html).toBeUndefined()
    await expect(approval(success.candidate!.revision)).rejects.toThrow('REVISION')
    expect(readMain()).toEqual(original)
  })

  it('rejects traversal, protected files and malformed edits as a single transaction', async () => {
    await start()
    for (const path of [
      'src/../package.json',
      'src\\main.js',
      'build.mjs',
      'game-studio.json',
      'src/core/studio.js',
      'src/lib/foo.test.ts',
      'src/tests/foo.js',
      'src/.env.js',
      'assets/../main.js',
      'src/node_modules/a.js'
    ]) {
      await expect(
        run('patch', {
          files: [
            { path: main, content: 'corrupt' },
            { path, content: 'test' }
          ]
        })
      ).rejects.toThrow()
    }
    await expect(
      run('patch', { files: [{ path: 'src/scene.json', content: '{}' }] })
    ).rejects.toThrow('INVALID')
    expect((await run('read', { path: main })).content).toBe(readMain())
    expect((await run('preview')).changes).toEqual([])
    await expect(run('start')).rejects.toThrow('ACTIVE')
    await expect(run('status', { workspace: mock.profile })).rejects.toThrow('INVALID')
    await run('discard')
    await expect(run('verify')).rejects.toThrow('INVALID')
    expect((await run('status', { candidateId: undefined })).candidate?.status).toBe('discarded')
  })

  it('ignores duplicate plans and never allows local filesystem imports or modified build files', async () => {
    const plan = { seed: 'test', assertions: [{ path: 'score', op: 'gte' as const, value: 1 }] }
    writeFileSync(
      join(project, 'game-studio.json'),
      JSON.stringify({ scenario: JSON.stringify(plan) })
    )
    const candidate = await start({ plan })
    expect(candidate.candidate?.additionalPlan).toBeUndefined()
    await patch("import {readFile} from 'node:fs'; readFile('foo')")
    expect((await run('verify')).candidate?.error).toContain('GAME_CANDIDATE_IMPORT')
    expect(mock.play).not.toHaveBeenCalled()
    await patch(readMain() + '\nconsole.log(2)')
    mock.failSmoke = true
    expect((await run('verify')).candidate?.error).toContain('failed startup')
    expect(mock.play).not.toHaveBeenCalled()
    await run('discard')
    writeFileSync(join(project, 'build.mjs'), 'throw Error()')
    await expect(start()).rejects.toThrow('INVALID')
  })

  it('blocks stale acceptance and concurrent edits even across service restarts', async () => {
    await start()
    await patch(readMain() + '\nconsole.log(6)')
    const pending = run('verify')
    await expect(patch('concurrent')).rejects.toThrow('BUSY')
    const verified = await pending
    expect(verified.candidate?.status).toBe('passed')
    vi.resetModules()
    const reopened = await import('../src/main/services/gameCandidateService')
    expect((await reopened.manageGameCandidate(args('status'))).candidate?.revision).toBe(
      verified.candidate?.revision
    )
    writeFileSync(mainFile(), 'user edits')
    await expect(
      reopened.acceptGameCandidate(args('accept', { revision: verified.candidate?.revision }))
    ).rejects.toThrow('BASE_CHANGED')
    expect(readMain()).toBe('user edits')
    expect(existsSync(join(project, 'dist'))).toBe(false)
  })

  it('rejects tampered objects and invalidates the result when cancelled', async () => {
    await start()
    await patch(readMain() + '\nconsole.log(7)')
    const token = new AbortController()
    token.abort()
    const interrupted = await manageGameCandidate(args('verify'), token.signal)
    expect(interrupted.candidate?.status).toBe('failed')
    const verified = await run('verify')
    const data = await run('preview')
    const { digest } = await import('../src/main/services/gameProjectStorage')
    const blob = join(project, '../versions/.objects', digest(Buffer.from(data.html!)))
    writeFileSync(blob, 'corrupted')
    await expect(approval(verified.candidate!.revision)).rejects.toThrow('VERSION_CORRUPT')
    expect(existsSync(join(project, 'dist'))).toBe(false)
  })
})
