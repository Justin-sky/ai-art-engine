/**
 * 可玩 HTML 作业服务（AI 对话路径）：
 * prepare（落脚手架）→ build（npm install + node build.mjs）→ status（轮询）。
 *
 * 为什么由宿主跑 npm：与既有 brief 的禁止项一致，且沙箱里 npm 行为不确定；
 * 产物必须落在约定位置（`<project>/dist/single.html`）才能被沙盒按路径读取。
 *
 * 构建中从内存轮询，完结时保留输入、报告和通过检测的产物。旧缓存工程只复制一次。
 */
import { randomUUID } from 'crypto'
import {
  copyFileSync,
  lstatSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'fs'
import { dirname, join, posix } from 'path'
import {
  GAME_PLAY_PROJECT_ROOT,
  appendGamePlayJobLog,
  gamePlayJobError,
  gamePlayJobIdOf,
  gamePlayJobLogTail,
  normalizeGamePlayJobMode,
  resolveGamePlayProjectRelativeDir,
  type GamePlayJobMode,
  type GamePlayJobSnapshot,
  type GamePlayJobStatus,
  type GamePlaySmokeReport
} from '@shared/gamePlayJob'
import { projectService } from './projectService'
import { writeJsonAtomic } from '../repositories/jsonFile'
import { writeNodeGamePlayScaffold } from './gamePlayScaffold'
import { buildGamePlayProject, listScaffoldFiles } from './gamePlayBuildService'
import { runGamePlaySmokeTest } from './gamePlaySmokeService'
import {
  checkedBytes,
  migrateLegacyGameProject,
  regularFile,
  safeDirectory,
  type SourceFile
} from './gameProjectStorage'
import {
  captureGameInputs,
  latestGameBuild,
  recordGameBuild,
  verifyGameInputs
} from './gameVersionService'

interface GamePlayJobRecord {
  jobId: string
  projectRelativeDir: string
  mode: GamePlayJobMode
  status: GamePlayJobStatus
  logs: string[]
  title?: string
  assetId?: string
  error?: string
  buildHtmlRelativePath?: string
  bytes?: number
  smoke?: GamePlaySmokeReport
  updatedAt: number
}

// Separate identical job directories in different Studio projects (e.g. copies).
const projects = new Map<string, Map<string, GamePlayJobRecord>>()

function recordsFor(root: string): Map<string, GamePlayJobRecord> {
  let records = projects.get(root)
  if (!records) {
    records = new Map()
    projects.set(root, records)
  }
  return records
}

function currentRecords(): Map<string, GamePlayJobRecord> | undefined {
  return projectService.isOpen() ? projects.get(projectService.getRoot()) : undefined
}

function assertCurrentRoot(root: string): void {
  if (!projectService.isOpen() || projectService.getRoot() !== root) {
    throw new Error(gamePlayJobError('PROJECT_CHANGED'))
  }
}

interface GamePlayMetadata {
  mode: GamePlayJobMode
  title?: string
}

/** Store the host metadata beside the project, outside the Agent's editable scaffold. */
export function readGamePlayMetadata(projectAbs: string): GamePlayMetadata {
  try {
    const saved = JSON.parse(
      checkedBytes(join(dirname(projectAbs), 'mode.json')).toString()
    ) as GamePlayMetadata
    if (saved.mode === 'auto' || saved.mode === '2d' || saved.mode === '3d') {
      return { mode: saved.mode, title: typeof saved.title === 'string' ? saved.title : undefined }
    }
  } catch {
    // Older jobs only have the original HTML mode marker and package dependencies.
  }
  try {
    const template = checkedBytes(join(projectAbs, 'index.template.html')).toString()
    const mode = template.match(/<!--\s*game-mode:\s*(2d|3d)\s*-->/)?.[1]
    if (mode) return { mode: normalizeGamePlayJobMode(mode) }
  } catch {
    // Custom projects may have replaced the template.
  }
  try {
    const pkg = JSON.parse(checkedBytes(join(projectAbs, 'package.json')).toString())
    if (pkg.dependencies?.three) return { mode: '3d' }
  } catch {
    // Keep incomplete projects openable for repair.
  }
  return { mode: 'auto' }
}

function snapshot(record: GamePlayJobRecord): GamePlayJobSnapshot {
  return {
    jobId: record.jobId,
    projectRelativeDir: record.projectRelativeDir,
    mode: record.mode,
    status: record.status,
    logs: gamePlayJobLogTail(record.logs),
    ...(record.title ? { title: record.title } : {}),
    ...(record.assetId ? { assetId: record.assetId } : {}),
    ...(record.error ? { error: record.error } : {}),
    ...(record.buildHtmlRelativePath
      ? { buildHtmlRelativePath: record.buildHtmlRelativePath }
      : {}),
    ...(typeof record.bytes === 'number' ? { bytes: record.bytes } : {}),
    ...(record.smoke ? { smoke: record.smoke } : {}),
    updatedAt: new Date(record.updatedAt).toISOString()
  }
}

function touch(record: GamePlayJobRecord): void {
  record.updatedAt = Date.now()
}

function requireProjectRoot(): string {
  const root = projectService.getRoot()
  if (!root) throw new Error(gamePlayJobError('NO_PROJECT'))
  return root
}

export interface PrepareGamePlayProjectResult {
  jobId: string
  projectAbs: string
  projectRelativeDir: string
  mode: GamePlayJobMode
  /** 脚手架写入的文件清单（相对 project 根），便于 agent 确认结构 */
  files: string[]
}

/**
 * 落宿主脚手架。传 `projectRelativeDir` 时在既有工程上续写（保留 agent 已写的 src/**），
 * 不传则新建一个作业目录。
 */
export function prepareGamePlayProject(input: {
  mode?: string
  projectRelativeDir?: string
  /** 游戏名（写入作业记录，供资产命名与产物卡标题） */
  title?: string
}): PrepareGamePlayProjectResult {
  const root = requireProjectRoot()
  const records = recordsFor(root)
  const existingRel = resolveGamePlayProjectRelativeDir(input.projectRelativeDir)
  if (input.projectRelativeDir && !existingRel) {
    throw new Error(gamePlayJobError('BAD_PROJECT'))
  }
  let title = input.title?.replace(/\s+/g, ' ').trim() || undefined
  let mode = normalizeGamePlayJobMode(input.mode)

  let jobId: string
  let projectAbs: string
  let projectRelativeDir: string

  if (existingRel) {
    const jobIdFromPath = gamePlayJobIdOf(existingRel)
    if (!jobIdFromPath) throw new Error(gamePlayJobError('BAD_PROJECT'))
    jobId = jobIdFromPath
    try {
      projectRelativeDir = migrateLegacyGameProject(root, existingRel)
      projectAbs = safeDirectory(realpathSync.native(root), projectRelativeDir)
    } catch {
      throw new Error(gamePlayJobError('BAD_PROJECT'))
    }
    const existing = records.get(jobId) ?? latestGameBuild(root, jobId)
    if (existing) {
      // Do not replace an in-flight job, its callback, or its most recent smoke report.
      return {
        jobId,
        projectAbs,
        projectRelativeDir,
        mode: existing.mode,
        files: listScaffoldFiles(projectAbs)
      }
    }
    const saved = readGamePlayMetadata(projectAbs)
    mode = saved.mode
    title ??= saved.title
  } else {
    jobId = randomUUID()
    projectRelativeDir = `${GAME_PLAY_PROJECT_ROOT}/${jobId}/project`
    projectAbs = safeDirectory(realpathSync.native(root), projectRelativeDir, true)
    writeNodeGamePlayScaffold(projectAbs, mode)
    writeJsonAtomic(join(dirname(projectAbs), 'mode.json'), { mode, title })
  }

  const files = listScaffoldFiles(projectAbs)
  const record: GamePlayJobRecord = {
    jobId,
    projectRelativeDir,
    mode,
    status: 'ready',
    logs: [`scaffold ready: ${projectRelativeDir} (${files.length} files)`],
    ...(title ? { title } : {}),
    updatedAt: Date.now()
  }
  records.set(jobId, record)
  return { jobId, projectAbs, projectRelativeDir, mode, files }
}

/** A custom npm script may clean dist even when the build itself fails. */
async function buildCandidate(projectAbs: string, record: GamePlayJobRecord) {
  const target = join(projectAbs, 'dist', 'single.html')
  const backup = join(dirname(projectAbs), `.previous-${randomUUID()}.tmp`)
  if (lstatSync(join(projectAbs, 'dist'), { throwIfNoEntry: false }))
    safeDirectory(projectAbs, 'dist')
  const previous = regularFile(target)
  if (previous) copyFileSync(target, backup)
  try {
    return await buildGamePlayProject(
      {
        projectRelativeDir: record.projectRelativeDir,
        onLog: (line) => {
          appendGamePlayJobLog(record.logs, line)
          touch(record)
        }
      },
      true
    )
  } finally {
    if (lstatSync(join(projectAbs, 'dist'), { throwIfNoEntry: false }))
      safeDirectory(projectAbs, 'dist')
    const current = regularFile(target)
    if (previous) {
      if (
        !current ||
        current.ino !== previous.ino ||
        current.ctimeMs !== previous.ctimeMs ||
        current.size !== previous.size
      ) {
        safeDirectory(projectAbs, 'dist', true)
        renameSync(backup, target)
      } else {
        rmSync(backup)
      }
    } else if (current?.isFile()) {
      // The script wrote a file directly to the published path. Only the
      // host-tested HTML may appear there, including on a first build.
      rmSync(target)
    }
  }
}

/**
 * 提交 cook（后台跑）。同一个工程重复提交时复用既有记录并追加日志——
 * 对话里「再改一版」会反复 build，不应该每次生成一条新作业。
 *
 * `onSettled` 在构建收尾（成功或失败）后回调：MCP 层据此收尾活动记录、登记 gamePlay 资产。
 */
export function startGamePlayBuild(input: {
  projectRelativeDir: string
  /** 游戏名：本次调用给了就更新记录（再次 build 时不必重传） */
  title?: string
  onSettled?: (snapshot: GamePlayJobSnapshot) => void
}): GamePlayJobSnapshot {
  const root = requireProjectRoot()
  const requested = resolveGamePlayProjectRelativeDir(input.projectRelativeDir)
  if (!requested) throw new Error(gamePlayJobError('BAD_PROJECT'))
  const projectRelativeDir = migrateLegacyGameProject(root, requested)

  const records = recordsFor(root)
  const jobId = gamePlayJobIdOf(projectRelativeDir)
  if (!jobId) throw new Error(gamePlayJobError('BAD_PROJECT'))
  const projectAbs = safeDirectory(realpathSync.native(root), projectRelativeDir)
  const existing = records.get(jobId)
  if (existing?.status === 'building') {
    return snapshot(existing)
  }

  const record: GamePlayJobRecord = existing ?? {
    jobId,
    projectRelativeDir,
    ...readGamePlayMetadata(projectAbs),
    status: 'ready',
    logs: [],
    updatedAt: Date.now()
  }
  const title = input.title?.replace(/\s+/g, ' ').trim()
  if (title) record.title = title
  record.status = 'building'
  delete record.error
  delete record.assetId
  delete record.smoke
  delete record.buildHtmlRelativePath
  delete record.bytes
  appendGamePlayJobLog(record.logs, 'build: npm install + node build.mjs…')
  touch(record)
  records.set(record.jobId, record)

  void (async () => {
    let source: SourceFile[] | undefined
    try {
      source = captureGameInputs(root, projectRelativeDir)
      const built = await buildCandidate(projectAbs, record)
      assertCurrentRoot(root)
      appendGamePlayJobLog(
        record.logs,
        `build done: ${built.buildHtmlRelativePath} (${Math.round(built.bytes / 1024)} KB)`
      )
      // 试玩门禁：先体检再报 done——agent 轮询到 done 时就能看到结论，
      // 不必再多问一次（体检约几秒，相对 npm install 可忽略）
      appendGamePlayJobLog(record.logs, 'smoke: playtest gate (hidden window)…')
      const candidate = posix.join(posix.dirname(projectRelativeDir), `.check-${randomUUID()}.html`)
      const candidateAbs = join(
        dirname(safeDirectory(realpathSync.native(root), projectRelativeDir)),
        posix.basename(candidate)
      )
      writeFileSync(candidateAbs, built.html, { flag: 'wx' })
      try {
        record.smoke = await runGamePlaySmokeTest({ htmlRelativePath: candidate })
        assertCurrentRoot(root)
        if (record.smoke.ok) {
          source = verifyGameInputs(root, projectRelativeDir, source)
          const published = join(safeDirectory(projectAbs, 'dist', true), 'single.html')
          renameSync(candidateAbs, published)
          record.smoke.htmlRelativePath = built.buildHtmlRelativePath
          record.buildHtmlRelativePath = built.buildHtmlRelativePath
          record.bytes = built.bytes
        }
      } finally {
        rmSync(candidateAbs, { force: true })
      }
      appendGamePlayJobLog(
        record.logs,
        `smoke ${record.smoke.status}: frames=${record.smoke.metrics.frames} distinct=${record.smoke.metrics.distinctFrames}`
      )
      for (const line of [...record.smoke.errors, ...record.smoke.warnings]) {
        appendGamePlayJobLog(record.logs, `smoke: ${line}`)
      }
      if (!record.smoke.ok) {
        throw new Error([gamePlayJobError('SMOKE_FAILED'), ...record.smoke.errors].join(' · '))
      }
      record.status = 'done'
    } catch (error) {
      record.status = 'error'
      record.error = error instanceof Error ? error.message : String(error)
      appendGamePlayJobLog(record.logs, `build failed: ${record.error}`)
    } finally {
      touch(record)
      try {
        input.onSettled?.(snapshot(record))
      } catch (error) {
        if (record.status === 'done') {
          record.status = 'error'
          record.error = error instanceof Error ? error.message : String(error)
          appendGamePlayJobLog(record.logs, `asset registration failed: ${record.error}`)
        }
        console.error('[gameplay] onSettled failed', error)
      }
      if (source) {
        try {
          recordGameBuild(root, source, snapshot(record))
        } catch (error) {
          appendGamePlayJobLog(record.logs, 'Version archive failed: ' + String(error))
          console.error('[gameplay] version archive failed', error)
        }
      }
    }
  })()

  return snapshot(record)
}

/** 记下本作业登记出的游戏资产（MCP 层建完资产后回填，产物卡按它去重） */
export function setGamePlayJobAsset(jobId: string, assetId: string): void {
  const record = currentRecords()?.get(String(jobId ?? '').trim())
  if (!record || record.status !== 'done' || !record.smoke?.ok || !assetId.trim()) return
  record.assetId = assetId.trim()
  touch(record)
}

export function getGamePlayJob(jobId: string): GamePlayJobSnapshot | null {
  if (!projectService.isOpen()) return null
  const id = String(jobId ?? '').trim()
  const record = currentRecords()?.get(id)
  return record ? snapshot(record) : latestGameBuild(projectService.getRoot(), id)
}

/** A restored game reads the report linked to its version, not the last in-memory build. */
export function forgetGamePlayJob(jobId: string): void {
  currentRecords()?.delete(jobId)
}

/** 按工程目录取当前作业（工具在起活动前要拿标题；没有记录则返回 null） */
export function getGamePlayJobByProjectDir(
  projectRelativeDir: string | undefined
): GamePlayJobSnapshot | null {
  const rel = resolveGamePlayProjectRelativeDir(projectRelativeDir)
  if (!rel) return null
  const id = gamePlayJobIdOf(rel)
  return id ? getGamePlayJob(id) : null
}

export function listGamePlayJobs(): GamePlayJobSnapshot[] {
  if (!projectService.isOpen()) return []
  const root = projectService.getRoot()
  const jobs = new Map(
    [...(currentRecords()?.entries() ?? [])].map(([id, job]) => [id, snapshot(job)])
  )
  try {
    const games = safeDirectory(realpathSync.native(root), GAME_PLAY_PROJECT_ROOT)
    for (const id of readdirSync(games).slice(0, 128)) {
      if (jobs.has(id)) continue
      const saved = latestGameBuild(root, id)
      if (saved) jobs.set(id, saved)
    }
  } catch {
    // Empty Studio projects don't have a games directory yet.
  }
  return [...jobs.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** 测试用：清空内存记录（避免用例间串味） */
export function resetGamePlayJobsForTest(): void {
  projects.clear()
}
