import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import {
  GAME_PLAY_JOB_LOG_MAX,
  appendGamePlayJobLog,
  evaluateGamePlaySmoke,
  findGamePlayAssetByProject,
  gamePlayAssetGenParams,
  gamePlayAssetName,
  gamePlayJobIdOf,
  gamePlayJobLogTail,
  normalizeGamePlayJobMode,
  resolveGamePlayProjectRelativeDir
} from '../src/shared/gamePlayJob'

/** 可控的 cook：测试要断言 building → done 两段状态，所以用 deferred 卡住中间态 */
const buildState = vi.hoisted(() => ({
  deferred: null as null | {
    resolve: (value: {
      html: string
      buildHtmlRelativePath: string
      bytes: number
      logs: string[]
    }) => void
    reject: (error: Error) => void
    calls: Array<{ projectRelativeDir: string; stageOnly: boolean }>
  }
}))

vi.mock('../src/main/services/projectService', () => ({
  projectService: {
    isOpen: () => true,
    getRoot: () => projectRoot
  }
}))

const saveBinaryFile = vi.hoisted(() => vi.fn())
vi.mock('../src/main/services/dialogService', () => ({ dialogService: { saveBinaryFile } }))

const { manageGameVersions } = await import('../src/main/services/gameVersionService')

let projectRoot = ''

vi.mock('../src/main/services/gamePlayBuildService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/services/gamePlayBuildService')>()
  return {
    ...actual,
    buildGamePlayProject: (
      input: {
        projectRelativeDir: string
        onLog?: (line: string) => void
      },
      stageOnly = false
    ) => {
      return new Promise((resolve, reject) => {
        buildState.deferred = {
          resolve,
          reject,
          calls: [{ projectRelativeDir: input.projectRelativeDir, stageOnly }]
        }
        input.onLog?.('npm install…')
      })
    }
  }
})

/** 试玩门禁跑在隐藏窗口里（依赖 Electron），作业流程测试里换成一个可断言的桩 */
vi.mock('../src/main/services/gamePlaySmokeService', () => ({
  runGamePlaySmokeTest: vi.fn(async (input: { htmlRelativePath: string }) =>
    evaluateGamePlaySmoke({
      errors: [],
      warnings: [],
      samples: [12, 26, 40].map((meanLuma) => ({ meanLuma, hash: String(meanLuma), pixels: 100 })),
      durationMs: 1200,
      htmlRelativePath: input.htmlRelativePath,
      checkedAt: '2026-09-26T00:00:00.000Z'
    })
  )
}))

const { runGamePlaySmokeTest } = await import('../src/main/services/gamePlaySmokeService')
const {
  getGamePlayJob,
  getGamePlayJobByProjectDir,
  listGamePlayJobs,
  prepareGamePlayProject,
  resetGamePlayJobsForTest,
  setGamePlayJobAsset,
  startGamePlayBuild
} = await import('../src/main/services/gamePlayJobService')

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function finishBuild(projectRelativeDir: string, html: string): Promise<void> {
  buildState.deferred?.resolve({
    html,
    buildHtmlRelativePath: `${projectRelativeDir}/dist/single.html`,
    bytes: Buffer.byteLength(html),
    logs: []
  })
  return settle()
}

describe('可玩 HTML 作业：契约（纯函数）', () => {
  it('只接受 <root>/<jobId>/project 形态的工程路径', () => {
    const ok = 'Cache/GamePlayJobs/job-1/project'
    expect(resolveGamePlayProjectRelativeDir(ok)).toBe(ok)
    expect(resolveGamePlayProjectRelativeDir(ok.replace(/\//g, '\\'))).toBe(ok)
    expect(resolveGamePlayProjectRelativeDir('  /Cache/GamePlayJobs/job-1/project  ')).toBe(ok)
    // 越权 / 非作业目录一律拒绝：入参来自模型，不能当任意路径读取器
    expect(resolveGamePlayProjectRelativeDir('Cache/GamePlayJobs/../evil/project')).toBeNull()
    expect(resolveGamePlayProjectRelativeDir('Cache/GamePlayJobs/job-1')).toBeNull()
    expect(resolveGamePlayProjectRelativeDir('Cache/Other/job-1/project')).toBeNull()
    expect(resolveGamePlayProjectRelativeDir('Cache/GamePlayJobs/a/b/project')).toBeNull()
    expect(resolveGamePlayProjectRelativeDir('')).toBeNull()
    expect(resolveGamePlayProjectRelativeDir(undefined)).toBeNull()
  })

  it('从工程路径取 jobId，并归一化模式', () => {
    expect(gamePlayJobIdOf('Games/job-9/project')).toBe('job-9')
    expect(gamePlayJobIdOf('Cache/GamePlayJobs/job-9/project')).toBe('job-9')
    expect(gamePlayJobIdOf('Cache/GamePlayJobs/../x/project')).toBeNull()
    expect(normalizeGamePlayJobMode('3d')).toBe('3d')
    expect(normalizeGamePlayJobMode('2d')).toBe('2d')
    expect(normalizeGamePlayJobMode('auto')).toBe('auto')
    expect(normalizeGamePlayJobMode('4d')).toBe('auto')
    expect(normalizeGamePlayJobMode(undefined)).toBe('auto')
  })

  it('游戏资产名与 genParams：没给名字时用 jobId 兜底，路径统一写进 genParams', () => {
    expect(gamePlayAssetName('低多边形太空站', 'job-1', '可玩 HTML')).toBe('低多边形太空站')
    expect(gamePlayAssetName('  多  空格  ', 'job-1', '可玩 HTML')).toBe('多 空格')
    expect(gamePlayAssetName(undefined, 'abcdef12-3456', '可玩 HTML')).toBe('可玩 HTML abcdef12')
    expect(gamePlayAssetName('', 'j!o@b', 'Playable HTML')).toBe('Playable HTML job')
    expect(gamePlayAssetName(undefined, '', '可玩 HTML')).toBe('可玩 HTML')
    expect(gamePlayAssetName('x'.repeat(120), 'job-1', 'f')).toHaveLength(60)

    const genParams = gamePlayAssetGenParams({
      projectRelativeDir: 'Cache/GamePlayJobs/job-1/project',
      buildHtmlRelativePath: 'Cache/GamePlayJobs/job-1/project/dist/single.html',
      mode: '3d'
    })
    expect(genParams.gamePlayProjectDir).toBe('Cache/GamePlayJobs/job-1/project')
    expect(genParams.gamePlayBuildHtmlPath).toBe(
      'Cache/GamePlayJobs/job-1/project/dist/single.html'
    )
    expect(genParams.gamePlayMode).toBe('3d')
    // 整页 HTML 不许进资产参数（卡片预览与响应式图文档都会被拖垮）
    expect(genParams.gamePlayHtml).toBe('')
  })

  it('按工程目录找 gamePlay 资产：去重键忽略大小写与反斜杠，类型不符不算命中', () => {
    const assets = [
      {
        id: 'a1',
        type: 'image',
        genParams: { gamePlayProjectDir: 'Cache/GamePlayJobs/j1/project' }
      },
      {
        id: 'a2',
        type: 'gamePlay',
        genParams: { gamePlayProjectDir: 'Cache\\GamePlayJobs\\J1\\Project' }
      }
    ]
    expect(findGamePlayAssetByProject(assets, 'Cache/GamePlayJobs/j1/project')?.id).toBe('a2')
    expect(findGamePlayAssetByProject(assets, 'Games/j1/project')?.id).toBe('a2')
    expect(findGamePlayAssetByProject(assets, 'Cache/GamePlayJobs/j2/project')).toBeUndefined()
    expect(findGamePlayAssetByProject(assets, '')).toBeUndefined()
    expect(findGamePlayAssetByProject([], 'Cache/GamePlayJobs/j1/project')).toBeUndefined()
  })

  it('日志尾部截断且丢弃空行', () => {
    const logs: string[] = []
    appendGamePlayJobLog(logs, '  ')
    appendGamePlayJobLog(logs, ' first ')
    expect(logs).toEqual(['first'])

    for (let i = 0; i < GAME_PLAY_JOB_LOG_MAX + 20; i += 1) {
      appendGamePlayJobLog(logs, `line ${i}`)
    }
    // 超上限只丢最旧的，最新的一定在
    expect(logs).toHaveLength(GAME_PLAY_JOB_LOG_MAX)
    expect(logs.at(-1)).toBe(`line ${GAME_PLAY_JOB_LOG_MAX + 19}`)
    expect(gamePlayJobLogTail(logs)).toHaveLength(40)
    expect(gamePlayJobLogTail(logs)[0]).toBe(logs[logs.length - 40])
  })
})

describe('可玩 HTML 作业：服务', () => {
  let testRoot: string
  beforeEach(() => {
    testRoot = mkdtempSync(join(tmpdir(), 'gp-job-'))
    projectRoot = testRoot
    resetGamePlayJobsForTest()
    buildState.deferred = null
    vi.mocked(runGamePlaySmokeTest).mockReset()
  })

  afterEach(() => {
    rmSync(testRoot, { recursive: true, force: true })
  })

  it('prepare 落脚手架并返回工程路径与文件清单', () => {
    const prepared = prepareGamePlayProject({ mode: '3d', title: '低多边形太空站' })
    expect(prepared.projectRelativeDir).toBe(`Games/${prepared.jobId}/project`)
    expect(existsSync(join(prepared.projectAbs, 'build.mjs'))).toBe(true)
    expect(existsSync(join(prepared.projectAbs, 'src', 'core', 'rng.js'))).toBe(true)
    expect(existsSync(join(prepared.projectAbs, 'src', 'assets', 'geometry', 'crystal.js'))).toBe(
      true
    )
    expect(prepared.files).toContain('src/main.js')
    const job = getGamePlayJob(prepared.jobId)
    expect(job?.status).toBe('ready')
    expect(job?.title).toBe('低多边形太空站')
  })

  it('2D prepare 不带 three 专属模块', () => {
    const prepared = prepareGamePlayProject({ mode: '2d' })
    expect(existsSync(join(prepared.projectAbs, 'src', 'assets', 'geometry', 'crystal.js'))).toBe(
      false
    )
    expect(existsSync(join(prepared.projectAbs, 'src', 'assets', 'texture', 'panel.js'))).toBe(true)
  })

  it('stores design, scene, media and code changes; restores with a rescue checkpoint and playable history', async () => {
    const { projectAbs, projectRelativeDir, jobId } = prepareGamePlayProject({ mode: '2d' })
    const input = { workspace: projectRoot, projectRelativeDir }
    const save = (name: string, value: string | Buffer) =>
      writeFileSync(join(projectAbs, name), value)
    save('src/main.js', 'same\nv1\nend')
    save('GAME_DESIGN.md', 'design')
    save('game-studio.json', '{"goals":[]}')
    save('src/image.png', Buffer.from([0, 123, 42]))
    save('.env', 'private')
    startGamePlayBuild(input)
    await finishBuild(projectRelativeDir, 'first-build')
    const first = await manageGameVersions({ ...input, action: 'list' })
    const versionId = first.versions[0].id
    expect(first.currentId).toBe(versionId)
    expect(first.versions[0].status).toBe('passed')
    expect(readFileSync(join(projectRoot, first.versions[0].entry!), 'utf8')).toBe('first-build')
    save('src/main.js', 'same\nv2\nend')
    save('src/image.png', Buffer.from([0, 42]))
    save('src/boss.js', 'boss')
    save('game-studio.json', '{"goals":["boss"]}')
    rmSync(join(projectAbs, 'GAME_DESIGN.md'))
    startGamePlayBuild(input)
    await expect(manageGameVersions({ ...input, action: 'restore', versionId })).rejects.toThrow(
      'GRAPH_GAMEPLAY_BUILDING'
    )
    expect(getGamePlayJob(jobId)?.status).toBe('building')
    await finishBuild(projectRelativeDir, 'second-build')
    const second = await manageGameVersions({ ...input, action: 'diff', versionId })
    expect(second.currentId).not.toBe(first.currentId)
    expect(second.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'src/main.js',
          kind: 'modified',
          diff: expect.stringContaining('-v1\n+v2')
        }),
        expect.objectContaining({ path: 'src/boss.js', kind: 'added' }),
        expect.objectContaining({ path: 'GAME_DESIGN.md', kind: 'deleted' }),
        expect.objectContaining({ path: 'game-studio.json', kind: 'modified' }),
        expect.objectContaining({ path: 'src/image.png', beforeBytes: 3, afterBytes: 2 })
      ])
    )
    expect(second.changes?.find((c) => c.path === 'src/image.png')?.diff).toBeUndefined()
    save('src/new.js', 'unsaved')
    const restored = await manageGameVersions({ ...input, action: 'restore', versionId })
    expect(restored.currentId).toBe(first.currentId)
    expect(restored.versions[0].status).toBe('checkpoint')
    expect(readFileSync(join(projectAbs, 'src/main.js'), 'utf8')).toBe('same\nv1\nend')
    expect(readFileSync(join(projectAbs, 'GAME_DESIGN.md'), 'utf8')).toBe('design')
    expect(readFileSync(join(projectAbs, 'dist/single.html'), 'utf8')).toBe('first-build')
    expect(existsSync(join(projectAbs, 'src/new.js'))).toBe(false)
    expect(getGamePlayJob(jobId)?.status).toBe('done')
    expect(getGamePlayJob(jobId)).toEqual(first.versions[0].report)
    saveBinaryFile.mockResolvedValueOnce('export.zip')
    expect((await manageGameVersions({ ...input, action: 'export' })).exported).toBe(true)
    const zip = await JSZip.loadAsync(saveBinaryFile.mock.calls[0][0].data)
    expect(await zip.file('play/index.html')?.async('string')).toBe('first-build')
    expect(await zip.file('project/src/main.js')?.async('string')).toBe('same\nv1\nend')
    expect(zip.file('project/.env')).toBeNull()
    expect(zip.file('project/src/new.js')).toBeNull()
    const diff = await manageGameVersions({
      ...input,
      action: 'diff',
      versionId,
      compareTo: second.currentId
    })
    expect(diff.changes).toEqual(second.changes)
    await manageGameVersions({ ...input, action: 'restore', versionId: restored.versions[0].id })
    expect(readFileSync(join(projectAbs, 'src/new.js'), 'utf8')).toBe('unsaved')
    expect(readFileSync(join(projectAbs, 'dist/single.html'), 'utf8')).toBe('first-build')
    expect(readFileSync(join(projectAbs, '.env'), 'utf8')).toBe('private')
  })

  it('rejects an edit mid-build, persists the report and keeps the last playable after restart', async () => {
    const { projectAbs, projectRelativeDir, jobId } = prepareGamePlayProject({})
    const input = { projectRelativeDir, workspace: projectRoot }
    startGamePlayBuild(input)
    await finishBuild(projectRelativeDir, 'valid')
    const { currentId } = await manageGameVersions({ ...input, action: 'list' })
    startGamePlayBuild(input)
    await expect(
      manageGameVersions({ ...input, action: 'restore', versionId: currentId })
    ).rejects.toThrow('BUILDING')
    writeFileSync(join(projectAbs, 'src/main.js'), 'edits after compile')
    await finishBuild(projectRelativeDir, 'stale')
    resetGamePlayJobsForTest()
    expect(getGamePlayJob(jobId)?.error).toContain('SOURCE_CHANGED')
    expect(listGamePlayJobs()[0].status).toBe('error')
    const history = await manageGameVersions({ ...input, action: 'list' })
    expect(history.currentId).toBe(currentId)
    expect(history.versions.map((v) => v.status)).toEqual(['failed', 'passed'])
    expect(history.versions[0].entry).toBeUndefined()
    expect(readFileSync(join(projectAbs, 'dist/single.html'), 'utf8')).toBe('valid')
    expect(readFileSync(join(projectAbs, 'src/main.js'), 'utf8')).toBe('edits after compile')
  })

  it('rejects cross-workspace, traversal and linked files before making any changes', async () => {
    const { projectAbs, projectRelativeDir } = prepareGamePlayProject({})
    const input = { workspace: projectRoot, projectRelativeDir, action: 'checkpoint' as const }
    const { versions } = await manageGameVersions(input)
    const id = versions[0].id
    await expect(manageGameVersions({ ...input, workspace: dirname(projectRoot) })).rejects.toThrow(
      'BAD_PROJECT'
    )
    await expect(
      manageGameVersions({ ...input, action: 'restore', versionId: '../invalid' })
    ).rejects.toThrow()
    const path = join(dirname(projectAbs), 'versions', id, 'manifest.json')
    const manifest = JSON.parse(readFileSync(path, 'utf8'))
    manifest.sources[0].path = '../outside'
    writeFileSync(path, JSON.stringify(manifest))
    await expect(
      manageGameVersions({ ...input, action: 'restore', versionId: id })
    ).rejects.toThrow('BAD_PROJECT')
    expect(existsSync(join(dirname(projectAbs), 'outside'))).toBe(false)
    symlinkSync(projectRoot, join(projectAbs, 'src', 'linked'), 'junction')
    await expect(manageGameVersions(input)).rejects.toThrow('BAD_PROJECT')
  })

  it('build 走 building → done，并带上产物路径与体积', async () => {
    const prepared = prepareGamePlayProject({ mode: '3d' })
    const started = startGamePlayBuild({ projectRelativeDir: prepared.projectRelativeDir })
    expect(started.status).toBe('building')
    await settle()
    expect(buildState.deferred?.calls[0]?.projectRelativeDir).toBe(prepared.projectRelativeDir)

    buildState.deferred?.resolve({
      html: '<html></html>',
      buildHtmlRelativePath: `${prepared.projectRelativeDir}/dist/single.html`,
      bytes: 2048,
      logs: []
    })
    await settle()

    const job = getGamePlayJob(started.jobId)
    expect(job?.status).toBe('done')
    expect(job?.bytes).toBe(2048)
    expect(job?.buildHtmlRelativePath).toBe(`${prepared.projectRelativeDir}/dist/single.html`)
    // 门禁结论随 done 一起给出（agent 轮询到 done 时就能看到体检结果）
    expect(job?.smoke?.ok).toBe(true)
    expect(job?.logs.join('\n')).toContain('build done')
    expect(job?.logs.join('\n')).toContain('smoke pass')
  })

  it('build 失败落 error 与可读原因，且不吞日志', async () => {
    const prepared = prepareGamePlayProject({ mode: '2d' })
    const started = startGamePlayBuild({ projectRelativeDir: prepared.projectRelativeDir })
    await settle()
    buildState.deferred?.reject(new Error('GRAPH_GAMEPLAY_HTML_TOO_LARGE'))
    await settle()

    const job = getGamePlayJob(started.jobId)
    expect(job?.status).toBe('error')
    expect(job?.error).toBe('GRAPH_GAMEPLAY_HTML_TOO_LARGE')
    expect(job?.logs.join('\n')).toContain('build failed')
  })

  it('同一工程重复 build 复用同一条作业记录（对话里「再改一版」不刷屏）', async () => {
    const prepared = prepareGamePlayProject({ mode: '3d' })
    const first = startGamePlayBuild({ projectRelativeDir: prepared.projectRelativeDir })
    await settle()
    buildState.deferred?.resolve({
      html: '<html></html>',
      buildHtmlRelativePath: `${prepared.projectRelativeDir}/dist/single.html`,
      bytes: 1024,
      logs: []
    })
    await settle()

    const second = startGamePlayBuild({ projectRelativeDir: prepared.projectRelativeDir })
    expect(second.jobId).toBe(first.jobId)
    expect(listGamePlayJobs()).toHaveLength(1)
  })

  it('构建收尾回调 onSettled：成功与失败都要回调，且能回填资产 id', async () => {
    const prepared = prepareGamePlayProject({ mode: '3d', title: '太空站' })
    const settled: Array<{ status: string; title?: string }> = []
    startGamePlayBuild({
      projectRelativeDir: prepared.projectRelativeDir,
      onSettled: (job) => settled.push({ status: job.status, title: job.title })
    })
    await settle()
    buildState.deferred?.resolve({
      html: '<html></html>',
      buildHtmlRelativePath: `${prepared.projectRelativeDir}/dist/single.html`,
      bytes: 4096,
      logs: []
    })
    await settle()
    expect(settled).toEqual([{ status: 'done', title: '太空站' }])

    setGamePlayJobAsset(prepared.jobId, 'asset-1')
    expect(getGamePlayJob(prepared.jobId)?.assetId).toBe('asset-1')
    expect(getGamePlayJobByProjectDir(prepared.projectRelativeDir)?.assetId).toBe('asset-1')
    expect(getGamePlayJobByProjectDir('Cache/Other/x/project')).toBeNull()

    // 失败路径也要回调，MCP 层才能把活动收成 error
    const failSettled: string[] = []
    const second = startGamePlayBuild({
      projectRelativeDir: prepared.projectRelativeDir,
      onSettled: (job) => failSettled.push(job.status)
    })
    expect(second.smoke).toBeUndefined()
    expect(second.assetId).toBeUndefined()
    await settle()
    buildState.deferred?.reject(new Error('boom'))
    await settle()
    expect(failSettled).toEqual(['error'])
    expect(getGamePlayJob(second.jobId)?.error).toBe('boom')
  })

  it('拒绝非法工程路径与未知作业', () => {
    expect(() => startGamePlayBuild({ projectRelativeDir: 'Cache/Other/x/project' })).toThrow(
      /GRAPH_GAMEPLAY_BAD_PROJECT/
    )
    expect(() =>
      prepareGamePlayProject({ projectRelativeDir: 'Cache/GamePlayJobs/../evil/project' })
    ).toThrow(/GRAPH_GAMEPLAY_BAD_PROJECT/)
    expect(getGamePlayJob('nope')).toBeNull()
  })

  it('重启后续写保留入口、配置及原模式，并跳过依赖和构建目录', () => {
    const prepared = prepareGamePlayProject({ mode: '3d', title: 'Test game' })
    const entries = ['src/main.js', 'index.template.html', 'package.json', 'build.mjs']
    for (const path of entries) writeFileSync(join(prepared.projectAbs, path), `edited ${path}`)
    for (const path of ['node_modules', 'dist']) {
      mkdirSync(join(prepared.projectAbs, path))
      writeFileSync(join(prepared.projectAbs, path, 'output.js'), 'output')
    }
    resetGamePlayJobsForTest()
    const again = prepareGamePlayProject({
      mode: '2d',
      projectRelativeDir: prepared.projectRelativeDir
    })
    expect(again.jobId).toBe(prepared.jobId)
    expect(again.projectRelativeDir).toBe(prepared.projectRelativeDir)
    expect(again.mode).toBe('3d')
    expect(getGamePlayJob(prepared.jobId)?.title).toBe('Test game')
    expect(again.files).toEqual(prepared.files)
    for (const path of entries) {
      expect(readFileSync(join(prepared.projectAbs, path), 'utf8')).toBe(`edited ${path}`)
    }
  })

  it('旧工程从模板恢复模式，重复 prepare 不会替换正在构建的记录', async () => {
    const { projectAbs, projectRelativeDir, jobId } = prepareGamePlayProject({ mode: '2d' })
    rmSync(join(dirname(projectAbs), 'mode.json'))
    resetGamePlayJobsForTest()
    expect(startGamePlayBuild({ projectRelativeDir }).mode).toBe('2d')
    prepareGamePlayProject({ projectRelativeDir, mode: '3d' })
    expect(getGamePlayJob(jobId)?.status).toBe('building')
    await finishBuild(projectRelativeDir, 'v1')
    expect(getGamePlayJob(jobId)?.status).toBe('done')
  })

  it('试玩失败保留诊断和上次成品，复测时清除旧报告，只有警告也能通过', async () => {
    const { projectAbs, projectRelativeDir, jobId } = prepareGamePlayProject({})
    const published = join(projectAbs, 'dist', 'single.html')
    mkdirSync(dirname(published))
    writeFileSync(published, 'last good game')
    const onSettled = vi.fn()
    vi.mocked(runGamePlaySmokeTest).mockImplementationOnce(async ({ htmlRelativePath }) => {
      expect(readFileSync(join(projectRoot, htmlRelativePath), 'utf8')).toBe('broken game')
      expect(readFileSync(published, 'utf8')).toBe('last good game')
      return evaluateGamePlaySmoke({
        errors: ['ReferenceError: missing'],
        warnings: [],
        samples: [],
        durationMs: 400,
        htmlRelativePath
      })
    })
    startGamePlayBuild({ projectRelativeDir, onSettled })
    expect(buildState.deferred?.calls[0]?.stageOnly).toBe(true)
    // Simulate build.mjs cleaning the old output before compilation.
    rmSync(dirname(published), { recursive: true })
    await finishBuild(projectRelativeDir, 'broken game')
    setGamePlayJobAsset(jobId, 'invalid')
    const job = getGamePlayJob(jobId)
    expect(job?.status).toBe('error')
    expect(job?.error).toContain('GRAPH_GAMEPLAY_SMOKE_FAILED')
    expect(job?.smoke?.errors).toContain('ReferenceError: missing')
    expect(job?.assetId).toBeUndefined()
    expect(job?.buildHtmlRelativePath).toBeUndefined()
    expect(onSettled).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }))
    expect(readFileSync(published, 'utf8')).toBe('last good game')
    expect(readdirSync(dirname(projectAbs)).sort()).toEqual(['mode.json', 'project', 'versions'])

    const retry = startGamePlayBuild({ projectRelativeDir })
    expect(retry.smoke).toBeUndefined()
    expect(retry.error).toBeUndefined()
    vi.mocked(runGamePlaySmokeTest).mockImplementationOnce(async ({ htmlRelativePath }) =>
      evaluateGamePlaySmoke({
        errors: [],
        warnings: ['static scene'],
        samples: [{ meanLuma: 50, hash: 'frame', pixels: 100 }],
        durationMs: 500,
        htmlRelativePath
      })
    )
    await finishBuild(projectRelativeDir, 'fixed game')
    const success = getGamePlayJob(jobId)
    expect(success?.status).toBe('done')
    expect(success?.smoke?.status).toBe('warn')
    expect(success?.smoke?.htmlRelativePath).toBe(`${projectRelativeDir}/dist/single.html`)
    expect(readFileSync(published, 'utf8')).toBe('fixed game')
    expect(readdirSync(dirname(projectAbs)).sort()).toEqual(['mode.json', 'project', 'versions'])
  })

  it('构建脚本清空 dist 并报错仍能恢复原成品', async () => {
    const { projectAbs, projectRelativeDir, jobId } = prepareGamePlayProject({})
    startGamePlayBuild({ projectRelativeDir })
    await finishBuild(projectRelativeDir, 'v1')
    startGamePlayBuild({ projectRelativeDir })
    rmSync(join(projectAbs, 'dist'), { recursive: true })
    buildState.deferred?.reject(new Error('build failed'))
    await settle()
    expect(getGamePlayJob(jobId)?.status).toBe('error')
    expect(readFileSync(join(projectAbs, 'dist', 'single.html'), 'utf8')).toBe('v1')
    expect(readdirSync(dirname(projectAbs)).sort()).toEqual(['mode.json', 'project', 'versions'])
  })

  it.each(['build', 'smoke'])('切换工程时 %s 不会把产物或同名记录带到新工程', async (stage) => {
    const { projectAbs, projectRelativeDir, jobId } = prepareGamePlayProject({})
    const other = join(testRoot, 'other')
    cpSync(projectAbs, join(other, projectRelativeDir), { recursive: true })
    const onSettled = vi.fn()
    startGamePlayBuild({ projectRelativeDir, onSettled })
    if (stage === 'build') projectRoot = other
    else {
      vi.mocked(runGamePlaySmokeTest).mockImplementationOnce(async ({ htmlRelativePath }) => {
        projectRoot = other
        return evaluateGamePlaySmoke({
          errors: [],
          warnings: [],
          samples: [{ meanLuma: 50, hash: 'ok', pixels: 100 }],
          durationMs: 900,
          htmlRelativePath
        })
      })
    }
    await finishBuild(projectRelativeDir, 'candidate')
    expect(runGamePlaySmokeTest).toHaveBeenCalledTimes(stage === 'build' ? 0 : 1)
    expect(getGamePlayJobByProjectDir(projectRelativeDir)).toBeNull()
    expect(listGamePlayJobs()).toEqual([])
    expect(onSettled).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }))
    expect(existsSync(join(other, projectRelativeDir, 'dist', 'single.html'))).toBe(false)
    expect(existsSync(join(projectAbs, 'dist', 'single.html'))).toBe(false)
    prepareGamePlayProject({ projectRelativeDir })
    expect(getGamePlayJob(jobId)?.status).toBe('ready')
    projectRoot = testRoot
    expect(getGamePlayJob(jobId)?.error).toBe('GRAPH_GAMEPLAY_PROJECT_CHANGED')
  })
})
