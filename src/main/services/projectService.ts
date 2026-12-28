import { app, shell } from 'electron'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'fs'
import { realpath, stat } from 'fs/promises'
import { basename, dirname, extname, isAbsolute, join, parse, relative, resolve, sep } from 'path'
import { pathToFileURL } from 'url'
import { randomBytes, randomUUID } from 'crypto'
import { detectVideoKeyframes } from './ffprobeService'
import {
  extractVideoFrames as extractVideoFramesImpl,
  grabFramesAtTimestamps as grabFramesAtTimestampsImpl
} from './videoFrameService'
import { separateAudioStems } from './audioSeparationService'
import {
  DEFAULT_RESOLUTION,
  createDefaultDirectorStage,
  assetTypeLabel,
  defaultAssetName,
  isImportableFileRefAssetType,
  isPoseModelAsset,
  isScreenplayAsset,
  normalizeProjectRelativeDir,
  resolveCacheOutputRoot,
  shouldRegisterOutputInAssetLibrary,
  resolveUniqueAssetName,
  resolveMediaOutputDir,
  withImportedMediaRefParams,
  isDraftAssetId,
  type AssetFolder,
  type AssetInfo,
  type AssetType,
  type ProjectConfig
} from '@shared/domain'
import {
  assetTypeToGraphScope,
  buildCanvasStarterGraph,
  createDefaultScopedGraph,
  defaultHostInterfaceForAssetType,
  ensureBoundaryProxyNodes,
  HOST_INTERFACE_SCHEMA_VERSION,
  isAssetRefInputHostType,
  resolveAssetProcessingTypeId,
  resolveInputLinkHeadTypeIds,
  sanitizeHostInterface,
  type GraphDocument
} from '@shared/graph'
import type {
  AssetImportProgress,
  AttachAssetFileInput,
  AttachAssetRelativeInput,
  CreateAssetInput,
  CreateFolderInput,
  CreateProjectInput,
  ImportedFolderSummary,
  OpenProjectResult,
  SaveGraphRunMediaInput,
  SaveGraphRunTextInput,
  SaveProjectAssetInput,
  WriteAssetTextInput
} from '@shared/ipc'
import { buildInitialMemoryContent, PROJECT_MEMORY_RELATIVE_PATH } from '@shared/projectMemory'
import { normalizeOutputPathKey } from '@shared/outputScan'
import {
  findWorldMetaByJob,
  mergeSpatialWorldMeta,
  type SpatialWorldExtra,
  type SpatialWorldJobLike,
  type SpatialWorldMeta
} from '@shared/spatialWorldMeta'
import { renameReplaceSync } from '../persistence/atomicRename'
import { fail, defErr, defErrSimple } from '@shared/errors/appError'
import { MAIN_ERRORS } from '../errors/messages'
import { toMediaUrl } from './modelProviders/mediaUrl'
import { settingsService } from './settingsService'
import { autosaveRepository } from '../repositories/autosaveRepository'
import { assetRepository } from '../repositories/assetRepository'
import { projectRepository } from '../repositories/projectRepository'
import { folderRepository } from '../repositories/folderRepository'
import { collectFolderSubtreeIds } from '@shared/folderTree'
import {
  findAssetReferencesInProject,
  type FindAssetReferencesResult
} from '@shared/assetReferences'
import {
  ASSET_META_SUFFIX,
  FOLDER_META_NAME,
  PROJECT_ASSET_LAYOUT_VERSION,
  mediaNameFromMetaFileName,
  metaFileNameForMedia,
  toPosix
} from '@shared/assetStorage/layout'
import {
  createDefaultStage2dActionAssetPack,
  stage2dActionAssetGenParams
} from '@shared/gameAssets/stage2dActionAsset'
import { readJsonFile, writeJsonAtomic } from '../repositories/jsonFile'
import { normalizePathSegment } from '@shared/assetPackage/pathname'
import { dialogService } from './dialogService'
import { copyFileAtomic, removeIfExists } from '../persistence/binaryStore'
import { runTransactionSync } from '../persistence/transactionRunner'
import {
  ensureAssetRelativeFolderChain,
  isOrphanedAssetDir,
  moveAssetBetweenFolders,
  repairAssetFolderMetas,
  resolveFolderDirAbs,
  scanAssetTree,
  uniqueFileName
} from '../repositories/assetTreeStore'
import { assetWatchService } from './assetWatchService'
import { importFolderTree, planAssetImport } from './assetImportService'
import { closeMediaStreamsUnder } from '../studioMediaProtocol'

import {
  detectImportAssetType,
  isAnimatedImageFilePath,
  isAttachCompatible,
  isAudioFilePath,
  isImageFilePath,
  isImportablePath,
  isLayeredSourceImageFilePath,
  isModelFilePath,
  isTextFilePath,
  isVectorImageFilePath,
  isVideoFilePath
} from '@shared/import'
import {
  peekExistingImageThumbnail,
  plannedThumbnailPath,
  removeImageAndThumbnail,
  scheduleEnsureThumbnail,
  warnThumbnailOnce,
  writeModelThumbnailPng
} from './thumbnailService'
import { isRealThumbnailPath } from '@shared/media/thumbnailPath'
import { resolveMediaBytesFromUrl } from './resolveMediaBytesFromUrl'
import { copyFilePathsToClipboard } from './clipboardFileCopy'
import { VISION_TAG_RETRY_INTERVAL_MS } from '@shared/visionTags'
import { VIDEO_BEAT_AUTO_RETRY_MS, type VideoBeatTags } from '@shared/videoBeats'
import { scheduleAssetVisionTag } from './assetVisionTagger'
import { scheduleAssetVideoBeats } from './videoBeatTagger'
import { broadcastToAllWindows } from '../broadcast'
import { IpcChannels } from '@shared/ipc'

function nowIso(): string {
  return new Date().toISOString()
}

/** 导入进度推送间隔：更密只会刷屏，更疏进度条会一顿一顿 */
const ASSET_IMPORT_PROGRESS_INTERVAL_MS = 40

/**
 * 让出事件循环。批量导入（几百上千个文件）中间必须喘气：
 * 主进程被同步占满时，进度推送、资产监听与其他 IPC 都排在后面，界面会整个卡住。
 */
function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

// ── 本服务个性错误（双语条目；跨服务共性条目见 errors/messages.ts）──
const E_PROJECT_EMPTY_NAME = defErrSimple(
  'project.emptyName',
  '工程名不能为空',
  'Project name cannot be empty'
)
const E_PROJECT_TARGET_DIR_EXISTS = defErrSimple(
  'project.targetDirExists',
  '目标目录已存在',
  'The target directory already exists'
)
const E_PROJECT_INVALID_FILE = defErrSimple(
  'project.invalidFile',
  '无效的工程文件',
  'Invalid project file'
)
/** expected 为 assetTypeLabel 输出，已按设置语言本地化 */
const E_PROJECT_ASSET_TYPE_MISMATCH = defErr<{ expected: string }>(
  'project.assetTypeMismatch',
  ({ expected }) => `文件类型与资产类型不匹配（需要 ${expected}）`,
  ({ expected }) => `File type does not match asset type (expects ${expected})`
)
const E_PROJECT_POSE_NO_REIMPORT_MEDIA = defErrSimple(
  'project.poseNoReimportableMedia',
  '姿势资产没有可重新导入的媒体文件',
  'Pose assets have no media file to reimport'
)
const E_PROJECT_NO_REIMPORT_MEDIA = defErrSimple(
  'project.noReimportableMedia',
  '没有可重新导入的媒体文件',
  'No media file available for reimport'
)
/** 只剩用户主动「用默认程序打开资产」在用：那是一次显式动作，文件没了必须报错，不是可静默降级的查询 */
const E_ASSET_FILE_MISSING = defErrSimple('asset.fileMissing', '文件不存在', 'File not found')
const E_TEXT_WRITEBACK_SCREENPLAY_ONLY = defErrSimple(
  'project.textWritebackScreenplayOnly',
  '仅剧本资产支持文本写回',
  'Only screenplay assets support text write-back'
)
const E_SCREENPLAY_NO_SIDECAR_TEXT = defErrSimple(
  'project.screenplayNoSidecarText',
  '该剧本没有旁挂文本文件',
  'This screenplay has no sidecar text file'
)
const E_SIDECAR_NOT_EDITABLE_TEXT = defErrSimple(
  'project.sidecarNotEditableText',
  '旁挂文件不是可编辑的文本类型',
  'The sidecar file is not an editable text type'
)
const E_ASSET_FILE_MISSING_ON_DISK = defErrSimple(
  'project.assetFileMissingOnDisk',
  '磁盘上找不到该资产文件',
  'Asset file not found on disk'
)
const E_FOLDER_MISSING_ON_DISK = defErrSimple(
  'project.folderMissingOnDisk',
  '磁盘上找不到该目录',
  'Folder not found on disk'
)
const E_SHELL_OPEN_FOLDER_FAILED = defErr<{ detail: string }>(
  'fs.shellOpenFolderFailed',
  ({ detail }) => `打开文件夹失败: ${detail}`,
  ({ detail }) => `Failed to open folder: ${detail}`
)
const E_SHELL_OPEN_FILE_FAILED = defErr<{ detail: string }>(
  'fs.shellOpenFileFailed',
  ({ detail }) => `打开文件失败: ${detail}`,
  ({ detail }) => `Failed to open file: ${detail}`
)
const E_NO_ASSETS_SELECTED = defErrSimple(
  'project.noAssetsSelected',
  '未选择资产',
  'No assets selected'
)
const E_NO_ORIGINAL_FILES_TO_COPY = defErrSimple(
  'project.noOriginalFilesToCopy',
  '没有可复制的原始资产文件',
  'No original asset files to copy'
)
const E_META_WRITE_FAILED = defErr<{ name: string }>(
  'project.metaWriteFailed',
  ({ name }) => `资产元数据写入失败: ${name}`,
  ({ name }) => `Failed to write asset metadata: ${name}`
)

/** 可宿主资产：写入 hostInterface + schemaVersion，并为内图确保 boundary proxy */
function finalizeHostableAssetGenParams(
  type: AssetType,
  genParams: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!isAssetRefInputHostType(type)) return genParams
  const base = { ...(genParams ?? {}) }
  const rawIface = base.hostInterface
  let iface = sanitizeHostInterface(rawIface)
  if (!iface.inputs.length && !iface.outputs.length) {
    iface = defaultHostInterfaceForAssetType(type)
  }
  const graphJson = base.graphJson
  if (
    graphJson &&
    typeof graphJson === 'object' &&
    Array.isArray((graphJson as GraphDocument).nodes)
  ) {
    const scope = assetTypeToGraphScope(type)
    base.graphJson = ensureBoundaryProxyNodes(graphJson as GraphDocument, iface, {
      autoLinkHeadTypeIds: resolveInputLinkHeadTypeIds(
        scope,
        type,
        resolveAssetProcessingTypeId(scope, type)
      )
    })
  }
  base.hostInterface = iface
  if (typeof base.schemaVersion !== 'number' || !Number.isFinite(base.schemaVersion)) {
    base.schemaVersion = HOST_INTERFACE_SCHEMA_VERSION
  }
  return base
}

function assertInsideProject(root: string, target: string): string {
  const resolvedRoot = resolve(root) + sep
  const resolvedTarget = resolve(target)
  if (!resolvedTarget.startsWith(resolvedRoot) && resolvedTarget !== resolve(root)) {
    throw fail(MAIN_ERRORS.pathOutsideProject)
  }
  return resolvedTarget
}

/**
 * 解析媒体落盘目录：preferredRel 经 join 后若等于工程根（空 / `.`），改落到 fallbackRel。
 * 挡住 outputDir="."、绝对工程根路径等把生成媒体直接写到工程根。
 */
function resolveMediaDestDirAbs(
  root: string,
  preferredRel: string,
  fallbackRel: string
): { dirAbs: string; dirRel: string } {
  const preferred = normalizeProjectRelativeDir(preferredRel) || fallbackRel
  let dirAbs = assertInsideProject(root, join(root, preferred))
  let dirRel = toPosix(relative(root, dirAbs)).replace(/\/+$/, '')
  if (!dirRel || dirRel === '.') {
    dirAbs = assertInsideProject(root, join(root, fallbackRel))
    dirRel = toPosix(relative(root, dirAbs)).replace(/\/+$/, '') || fallbackRel
  }
  mkdirSync(dirAbs, { recursive: true })
  return { dirAbs, dirRel }
}

function detectAssetType(filePath: string): AssetType {
  return detectImportAssetType(filePath)
}

/** 自动视频打点同时「排队 + 执行」的上限：超出则本次放弃（低优先级静默任务，避免大批量导入打满推理） */
const AUTO_VIDEO_BEAT_MAX_PENDING = 12

/**
 * 世界附件入库时用来回查任务记录的钩子。
 *
 * 为什么用注入而不是直接 `import { videoJobService }`：那个模块**已经**依赖本模块
 * （它要读工程、登记资产），反向再 import 一次就成环。这里只登记一个「取记录」的函数，
 * 由 `videoJobService` 在自己**定义完成后**注册，环就断在注册时机上。
 */
let worldMetaJobResolver: (() => readonly SpatialWorldJobLike[]) | null = null

export function setWorldMetaJobResolver(resolver: () => readonly SpatialWorldJobLike[]): void {
  worldMetaJobResolver = resolver
}

function isLocalAbsolutePath(path: string): boolean {
  return (
    typeof path === 'string' &&
    isAbsolute(path) &&
    !/^[\\/]{2}/.test(path) &&
    (process.platform !== 'win32' || /^[a-z]:[\\/][^:]*$/i.test(path))
  )
}

export async function isChatProjectDirectory(path: string): Promise<boolean> {
  if (!isLocalAbsolutePath(path)) return false
  try {
    const root = await realpath(path)
    return (
      isLocalAbsolutePath(root) && root !== parse(root).root && (await stat(root)).isDirectory()
    )
  } catch {
    return false
  }
}

class ProjectService {
  private rootPath: string | null = null
  private config: ProjectConfig | null = null

  /** 自动打点进行中的资产 id（已入队或执行中；手动打点不在此列，由渲染层自行维护） */
  private autoVideoBeatBusy = new Set<string>()

  getRoot(): string {
    if (!this.rootPath) throw fail(MAIN_ERRORS.noProject)
    return this.rootPath
  }

  getConfig(): ProjectConfig {
    if (!this.config) throw fail(MAIN_ERRORS.noProject)
    return this.config
  }

  isOpen(): boolean {
    return !!this.rootPath && !!this.config
  }

  async selectDirectory(): Promise<string | null> {
    return dialogService.selectDirectory()
  }

  async selectProject(): Promise<string | null> {
    return dialogService.selectProject()
  }

  async selectFiles(filters?: { name: string; extensions: string[] }[]): Promise<string[]> {
    return dialogService.selectFiles(filters)
  }

  createProject(input: CreateProjectInput): OpenProjectResult {
    const safeName = input.name.trim().replace(/[<>:"/\\|?*]/g, '_')
    if (!safeName) throw fail(E_PROJECT_EMPTY_NAME)

    const root = join(input.parentDir, safeName)
    if (existsSync(root)) throw fail(E_PROJECT_TARGET_DIR_EXISTS)

    projectRepository.ensureScaffold(root)

    const ts = nowIso()
    const config: ProjectConfig = {
      id: randomUUID(),
      name: safeName,
      version: PROJECT_ASSET_LAYOUT_VERSION,
      resolution: { ...DEFAULT_RESOLUTION },
      fps: 24,
      createdAt: ts,
      updatedAt: ts
    }

    projectRepository.write(root, config)

    this.rootPath = root
    this.config = config
    this.ensureProjectMemory(root, config)

    // 新工程默认创建自由画布
    this.createAsset({
      type: 'canvas',
      name: defaultAssetName('canvas', settingsService.get().language),
      genParams: { canvasKind: 'free', graphJson: buildCanvasStarterGraph() }
    })

    const workspaceJson = projectRepository.configPath(root)
    settingsService.addRecent(workspaceJson)
    this.startAssetWatcher(root)

    return {
      rootPath: root,
      config: this.getConfig(),
      assets: this.listAssets(),
      folders: []
    }
  }

  /** Only explicit Studio opens change the startup workspace. MCP can open other projects. */
  rememberStudioProject(result: OpenProjectResult): void {
    settingsService.setLastStudioProject({
      configPath: projectRepository.configPath(resolve(result.rootPath)),
      id: result.config.id
    })
  }

  restoreLastProject(): OpenProjectResult | null {
    const saved = settingsService.getLastStudioProject()
    if (saved == null) return null
    try {
      if (
        !isLocalAbsolutePath(saved.configPath) ||
        typeof saved.id !== 'string' ||
        !saved.id.trim()
      ) {
        throw fail(E_PROJECT_INVALID_FILE)
      }
      return this.openProject(saved.configPath, saved.id)
    } catch {
      // An unavailable workspace must not leave a watcher or a half-open project behind.
      this.closeProject()
      return null
    }
  }

  openProject(projectJsonPath: string, restoreId?: string): OpenProjectResult {
    const abs = resolve(projectJsonPath)
    const fileName = basename(abs).toLowerCase()
    if (fileName !== 'workspace.json' && fileName !== 'project.json') {
      throw fail(E_PROJECT_INVALID_FILE)
    }
    const root = dirname(abs)
    const resolvedConfigPath = existsSync(abs) ? abs : projectRepository.configPath(root)
    if (!existsSync(resolvedConfigPath)) {
      throw fail(E_PROJECT_INVALID_FILE)
    }
    const config = projectRepository.read(root)
    if (
      restoreId !== undefined &&
      (config?.id !== restoreId || typeof config.name !== 'string' || !config.name.trim())
    ) {
      throw fail(E_PROJECT_INVALID_FILE)
    }
    this.rootPath = root
    this.config = config
    if (restoreId === undefined) {
      this.ensureProjectMemory(root, config)
      settingsService.addRecent(resolvedConfigPath)
    }

    const assets = this.listAssets()
    this.scheduleMissingThumbnails(assets)
    this.scheduleMissingVisionTags(assets)
    this.startAssetWatcher(root)

    return {
      rootPath: root,
      config: this.config,
      assets,
      folders: this.listFolders()
    }
  }

  closeProject(): void {
    assetWatchService.stop()
    this.rootPath = null
    this.config = null
    settingsService.setLastStudioProject(null)
  }

  /** 供独立窗口读取当前已打开工程，不重复走 open 流程。 */
  getOpenProjectState(): OpenProjectResult | null {
    if (!this.rootPath || !this.config) return null
    return {
      rootPath: this.rootPath,
      config: this.config,
      assets: this.listAssets(),
      folders: this.listFolders()
    }
  }

  /** Starts a lightweight chokidar watcher on Assets/ for files added outside the app. */
  private startAssetWatcher(root: string): void {
    assetWatchService.start(root, (dirAbsList) => {
      // Defer the actual scan to the next tick so the watcher callback returns immediately.
      setTimeout(() => this.onAssetWatchRefresh(dirAbsList), 0)
    })
  }

  /** Reconcile directories touched by the file watcher: adopt orphan media files. */
  private onAssetWatchRefresh(dirAbsList: string[]): void {
    if (!dirAbsList.length) return
    const root = this.getRoot()
    const topLevelDirs = this.normalizeChangedDirs(dirAbsList)
    let adoptedCount = 0
    for (const dirAbs of topLevelDirs) {
      try {
        // 事件去抖期间目录可能已被搬走 / 删除（移动文件夹就会触发旧路径的 unlink
        // 事件，其 dirname 正是被搬走的那个目录）。此时若无条件 ensure，会把旧位置
        // 凭空重建出一个空目录 + 新 `.folder.json`，表现为「移动后残留一个空目录」。
        if (!existsSync(dirAbs)) continue
        // 搬走后删不掉的残留目录：只等清理，别再给它补元数据
        if (isOrphanedAssetDir(dirAbs)) continue
        const relDir = toPosix(relative(root, dirAbs))
        ensureAssetRelativeFolderChain(root, relDir)
        const batch = this.repairOrphanMediaMetas(root, relDir)
        adoptedCount += batch.length
      } catch (err) {
        console.warn('[assetWatch] repair failed:', dirAbs, err)
      }
    }
    if (adoptedCount > 0) {
      broadcastToAllWindows(IpcChannels.FOLDERS_UPDATED, null)
    }
  }

  /** Remove nested dirs so a subdir rescan does not duplicate its parent's scan. */
  private normalizeChangedDirs(dirAbsList: string[]): string[] {
    const sorted = Array.from(dirAbsList).sort()
    const top: string[] = []
    for (const d of sorted) {
      if (!top.length || !d.startsWith(top[top.length - 1] + sep)) {
        top.push(d)
      }
    }
    return top
  }

  saveConfig(config: ProjectConfig): void {
    const root = this.getRoot()
    config.updatedAt = nowIso()
    this.config = config
    projectRepository.write(root, config)
  }

  /**
   * 工程级 Agent 记忆基线：工程目录下 `.aiartengine/memory.md` 不存在时，
   * 由工程配置（名称 / 画幅 / 帧率 / 种子 / 风格预设 / 风格参考图）生成。
   * 已存在则不覆盖（保留 Agent 与用户沉淀的内容）；失败不阻塞工程打开。
   */
  private ensureProjectMemory(root: string, config: ProjectConfig): void {
    try {
      const abs = join(root, ...PROJECT_MEMORY_RELATIVE_PATH.split('/'))
      if (existsSync(abs)) return
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, buildInitialMemoryContent(config), 'utf-8')
    } catch {
      // 记忆初始化失败不阻塞工程流程
    }
  }

  // ---- Assets ----

  listAssets(): AssetInfo[] {
    return assetRepository.list(this.getRoot())
  }

  /**
   * 导入媒体文件。入参可为文件，也可为目录：目录会按源目录结构镜像成资产目录
   * （同父目录下同名目录复用，子目录按需创建），再递归导入其中支持的媒体文件；
   * 目录内的 `.aipackage` 资产包不在本链路处理，仅在结果里计数提示，
   * 需要用户单独拖入（导入包要逐个勾选条目）。
   *
   * 两趟：先 `planAssetImport` 扫出待导入清单（进度条的分母），再逐个导入。导入过程中
   * 每个文件之间让出事件循环并回报进度 —— 一次拖入上千个文件时，主进程若被同步占满，
   * 界面（含进度条本身）就没法刷新了。
   */
  async importAssets(
    filePaths: string[],
    folderId: string | null = null,
    options?: { onProgress?: (progress: Omit<AssetImportProgress, 'jobId'>) => void }
  ): Promise<{
    imported: AssetInfo[]
    skipped: { path: string; reason: string }[]
    folders: ImportedFolderSummary[]
  }> {
    const imported: AssetInfo[] = []
    const skipped: { path: string; reason: string }[] = []
    const folders: ImportedFolderSummary[] = []
    if (folderId) this.readFolder(folderId)
    const root = this.getRoot()

    const report = options?.onProgress
    let lastReportAt = 0
    /** 进度节流：高频小文件导入时避免每个文件都推一次事件 */
    const reportProgress = (progress: Omit<AssetImportProgress, 'jobId'>, force = false): void => {
      if (!report) return
      const now = Date.now()
      if (!force && now - lastReportAt < ASSET_IMPORT_PROGRESS_INTERVAL_MS) return
      lastReportAt = now
      report(progress)
    }

    reportProgress({ phase: 'scan', processed: 0, total: 0 }, true)
    const plan = planAssetImport(filePaths)
    skipped.push(...plan.skipped)
    let processed = 0
    reportProgress({ phase: 'import', processed, total: plan.total }, true)

    const importFile = async (
      src: string,
      targetFolderId: string | null,
      targetDirAbs?: string
    ): Promise<boolean> => {
      let ok = false
      try {
        imported.push(this.importOneMediaFile(src, targetFolderId, targetDirAbs))
        ok = true
      } catch (err) {
        skipped.push({
          path: src,
          reason: err instanceof Error ? err.message : String(err)
        })
      }
      processed += 1
      reportProgress(
        { phase: 'import', processed, total: plan.total, currentFile: basename(src) },
        processed >= plan.total
      )
      await yieldEventLoop()
      return ok
    }

    for (const entry of plan.entries) {
      if (entry.kind === 'file') {
        await importFile(entry.path, folderId)
        continue
      }
      const processedBefore = processed
      try {
        folders.push(
          await importFolderTree({
            root,
            sourceDir: entry.path,
            parentFolderId: folderId,
            scan: entry.scan,
            importFile,
            onEntryError: (absolutePath, reason) => skipped.push({ path: absolutePath, reason })
          })
        )
      } catch (err) {
        // 目录整体导入失败（落点目录不存在 / 盘上异常）：记成一条跳过，不让同批文件一起丢；
        // 该目录的文件数照旧计入进度，否则进度条会停在中途
        skipped.push({ path: entry.path, reason: err instanceof Error ? err.message : String(err) })
        processed = Math.max(processed, processedBefore + entry.scan.files.length)
        reportProgress({ phase: 'import', processed, total: plan.total })
      }
    }

    reportProgress({ phase: 'import', processed: plan.total, total: plan.total }, true)
    return { imported, skipped, folders }
  }

  /**
   * Stage external materials into `Cache/imports/` for user review before they
   * are promoted to the asset library. Differs from `importAssets` (which the
   * UI import dialog still uses, immediately registering assets): here files
   * land in the project's cache as plain media — no asset metadata, no
   * folder association, no ASSET_UPDATED broadcast. The MCP chat card that
   * follows renders the regular `Save to asset library` button; the user
   * decides whether each piece earns a slot in `Assets/<folder>/` via
   * `saveProjectAsset`. On-disk layout intentionally mirrors `saveGraphRunMedia`
   * so the same dedup / cache-sweep rules apply.
   */
  importExternalMaterials(filePaths: string[]): {
    imported: { relativePath: string; basename: string }[]
    skipped: { path: string; reason: string }[]
  } {
    const root = this.getRoot()
    const importsDirRel = `${resolveCacheOutputRoot(this.config?.cacheOutputDir)}/imports`
    const dirAbs = assertInsideProject(root, join(root, importsDirRel))
    mkdirSync(dirAbs, { recursive: true })

    const imported: { relativePath: string; basename: string }[] = []
    const skipped: { path: string; reason: string }[] = []
    const stamp = new Date()
      .toISOString()
      .replace(/[-:.TZ]/g, '')
      .slice(0, 17)

    for (const src of filePaths) {
      try {
        if (!src || typeof src !== 'string') {
          skipped.push({ path: src, reason: 'Invalid source path' })
          continue
        }
        if (!existsSync(src)) {
          skipped.push({ path: src, reason: 'Source file does not exist' })
          continue
        }
        const st = statSync(src)
        if (!st.isFile()) {
          skipped.push({ path: src, reason: 'Not a regular file' })
          continue
        }
        if (!isImportablePath(src)) {
          skipped.push({ path: src, reason: 'Unsupported file type' })
          continue
        }
        const ext = extname(src).toLowerCase()
        const base = normalizePathSegment(basename(src, ext)) || 'material'
        const fileName = uniqueFileName(dirAbs, `${stamp}_${base}${ext}`)
        const dest = join(dirAbs, fileName)
        runTransactionSync([
          {
            label: 'stage imported material into cache',
            forward: () => copyFileAtomic(src, dest),
            rollback: () => removeIfExists(dest)
          }
        ])
        imported.push({
          relativePath: toPosix(relative(root, dest)),
          basename: base
        })
      } catch (err) {
        skipped.push({
          path: src,
          reason: err instanceof Error ? err.message : String(err)
        })
      }
    }

    return { imported, skipped }
  }

  /**
   * 将工程内文件（如 Cache 生成产物）复制到资产库并登记为资产。
   * 与 importAssets 类似，但源是工程内相对路径（无需经过系统文件选择），
   * 且支持自定义资产名称与目标文件夹。
   */
  saveProjectAsset(input: SaveProjectAssetInput): AssetInfo {
    const root = this.getRoot()
    const srcAbs = assertInsideProject(root, join(root, input.relativePath))
    if (!existsSync(srcAbs)) {
      throw fail(MAIN_ERRORS.fileNotFound, { path: input.relativePath })
    }
    const folderId = input.folderId ?? null
    if (folderId) this.readFolder(folderId)
    const dirAbs = resolveFolderDirAbs(root, folderId)
    const type = detectAssetType(srcAbs)
    const id = randomUUID()
    const ext = extname(srcAbs).toLowerCase()
    // 资产名：优先用户输入（去掉多余的扩展名），否则取源文件名 stem
    const rawStem = input.name?.trim() || basename(srcAbs, ext) || type
    const stem =
      ext && rawStem.toLowerCase().endsWith(ext) ? rawStem.slice(0, -ext.length) : rawStem
    const fileName = uniqueFileName(dirAbs, `${normalizePathSegment(stem)}${ext}`)
    const dest = join(dirAbs, fileName)
    const ts = nowIso()
    const asset: AssetInfo = {
      id,
      type,
      name: stem,
      relativePath: toPosix(relative(root, dest)),
      folderId,
      version: 1,
      createdAt: ts,
      updatedAt: ts
    }
    // 图片 / 视频规划缩略图（PSD 也在内：后台合成解码成 PNG 后落盘）
    if (type === 'image' || type === 'video') {
      asset.thumbnailPath = this.planAndScheduleImageThumbnail(asset.relativePath)
    }
    // 图/声/视/剧本文件：引用资产，不提供节点图编辑器（与导入保持一致）
    if (isImportableFileRefAssetType(type)) {
      asset.genParams = withImportedMediaRefParams()
    }
    runTransactionSync([
      {
        label: 'copy project asset media',
        forward: () => copyFileAtomic(srcAbs, dest),
        rollback: () => removeIfExists(dest)
      },
      {
        label: 'write asset metadata',
        // 全新资产：meta 路径由 relativePath 决定，无需为写 meta 再扫一遍全树
        forward: () => assetRepository.writeNewMedia(root, asset),
        rollback: () => assetRepository.removeMetadata(root, asset.id)
      }
    ])
    // 入库后对图片 / 视频异步做本地视觉打标（fire-and-forget，失败不影响入库）
    this.queueVisionTagWriteBack(asset.id, asset.type, asset.relativePath)
    // 视频入库后低优先级自动打点：抽帧逐帧检测出空镜 / 单人 / 群像时间线（静默失败，不影响入库）
    this.queueAutoVideoBeatsIfDue(asset)
    // 空间世界：把随世界落盘的附件（高斯泼溅 / 全景）一并带进资产库并建立关联。
    // 只对世界产物生效 —— 其余调用方（SVG 烘焙 / 2D 动画 / 合成对话框等）行为不变。
    return this.attachSpatialWorldExtras(asset, input.relativePath, folderId) ?? asset
  }

  /**
   * 世界产物入库时，把它的附件（`.spz` 高斯泼溅 / 360 全景）也复制进同一个资产库文件夹，
   * 各自登记为资产，并把**关联关系**写进主产物资产的 `genParams`。
   *
   * 为什么必须做：泼溅才是那个世界的漫游形态，而它原先留在 `Cache/Models/` ——
   * 缓存被清理、或换一台机器打开工程之后，这个「可漫游世界」就只剩网格了。
   *
   * 尽力而为：任一附件复制失败都只记日志，不回滚主产物的入库
   *（与 `videoJobService` 里"附加产物失败不丢主产物"同一口径）。
   *
   * @returns 更新后的主产物资产；没有可处理的世界元数据时返回 null（调用方回落到原资产）
   */
  private attachSpatialWorldExtras(
    main: AssetInfo,
    sourceRelativePath: string,
    folderId: string | null
  ): AssetInfo | null {
    try {
      const sourceParams = this.findWorldMetaForSaved({ assetId: main.id, sourceRelativePath })
      const mainParams = mergeSpatialWorldMeta(main.genParams, sourceParams ?? {})
      if (!sourceParams?.spatialWorldExtras?.length) {
        // 没有附件也要把 world_id 落库：导出的唯一钥匙，丢了就再也导不出网格
        if (!sourceParams?.spatialWorldId) return null
        return this.updateAsset({ ...main, genParams: mainParams })
      }

      const root = this.getRoot()
      const dirAbs = resolveFolderDirAbs(root, folderId)
      const mainStem = basename(main.relativePath, extname(main.relativePath))
      const linked: SpatialWorldExtra[] = []

      for (const extra of sourceParams.spatialWorldExtras) {
        const srcAbs = join(root, extra.relativePath)
        if (!existsSync(srcAbs)) {
          // 源文件不在（缓存被清 / 手工删过）：保留原路径记录，用户至少知道它本该在哪
          linked.push(extra)
          continue
        }
        const type = detectAssetType(srcAbs)
        const ext = extname(srcAbs).toLowerCase()
        const fileName = uniqueFileName(dirAbs, `${normalizePathSegment(mainStem)}${ext}`)
        const destAbs = join(dirAbs, fileName)
        const ts = nowIso()
        const record: AssetInfo = {
          id: randomUUID(),
          type,
          name: `${mainStem}·${extra.kind}`,
          relativePath: toPosix(relative(root, destAbs)),
          folderId,
          version: 1,
          createdAt: ts,
          updatedAt: ts,
          ...(isImportableFileRefAssetType(type) ? { genParams: withImportedMediaRefParams() } : {})
        }
        runTransactionSync([
          {
            label: `copy world ${extra.kind} attachment`,
            forward: () => copyFileAtomic(srcAbs, destAbs),
            rollback: () => removeIfExists(destAbs)
          },
          {
            label: `write world ${extra.kind} asset metadata`,
            forward: () => assetRepository.writeNewMedia(root, record),
            rollback: () => assetRepository.removeMetadata(root, record.id)
          }
        ])
        linked.push({ ...extra, relativePath: record.relativePath, assetId: record.id })
      }

      return this.updateAsset({
        ...main,
        genParams: mergeSpatialWorldMeta(main.genParams, {
          spatialWorldId: sourceParams.spatialWorldId,
          spatialWorldExtras: linked
        })
      })
    } catch (err) {
      console.warn('[project] 世界附件入库失败（主产物已入库）:', err) // cjk-ok：主进程开发日志
      return null
    }
  }

  /**
   * 找世界产物入库前的身份来源。
   *
   * **先查任务记录**：世界产物登记资产时附件还没下载完，所以那条资产记录的 `genParams`
   * 里没有 extras；`world_id` 与附件是下载完成后由 `videoJobService` 补写进资产记录的，
   * 而缓存产物的记录可能已经不在列表里了 —— 任务记录才是这一刻最可靠的来源。
   *
   * 兜底查资产记录：覆盖「附件早就写进 `genParams`」的情形（例如再次入库同一份产物）。
   */
  private findWorldMetaForSaved(input: {
    assetId: string
    sourceRelativePath: string
  }): SpatialWorldMeta | null {
    const fromJob = findWorldMetaByJob(worldMetaJobResolver?.() ?? [], {
      assetId: input.assetId,
      relativePath: input.sourceRelativePath
    })
    if (fromJob) return fromJob
    const existing = this.listAssets().find(
      (item) =>
        item.id === input.assetId ||
        normalizeOutputPathKey(item.relativePath) ===
          normalizeOutputPathKey(input.sourceRelativePath)
    )
    const fromAsset = mergeSpatialWorldMeta(existing?.genParams, {})
    return fromAsset.spatialWorldId || fromAsset.spatialWorldExtras?.length ? fromAsset : null
  }

  /**
   * 导入单个媒体文件。
   *
   * `dirAbs` 由拖入目录的批量导入链路传入（目录刚由它建好），省掉这里为解析目录
   * 再扫一遍资产树 —— 批量导入时每个文件两次全树扫描是平方级开销，主进程会卡死。
   */
  private importOneMediaFile(src: string, folderId: string | null, dirAbs?: string): AssetInfo {
    const root = this.getRoot()
    if (folderId && !dirAbs) this.readFolder(folderId)
    const targetDirAbs = dirAbs ?? resolveFolderDirAbs(root, folderId)
    const type = detectAssetType(src)
    const id = randomUUID()
    const ext = extname(src).toLowerCase()
    const base = normalizePathSegment(basename(src, ext) || type)
    const fileName = uniqueFileName(targetDirAbs, `${base}${ext}`)
    const dest = join(targetDirAbs, fileName)
    const ts = nowIso()
    const relativePath = toPosix(relative(root, dest))
    const asset: AssetInfo = {
      id,
      type,
      name: basename(src, ext),
      relativePath,
      folderId,
      version: 1,
      createdAt: ts,
      updatedAt: ts
    }

    // 图片 / 视频规划缩略图（PSD 也在内：后台合成解码成 PNG 后落盘）
    if (type === 'image' || type === 'video') {
      asset.thumbnailPath = this.planAndScheduleImageThumbnail(asset.relativePath)
    }
    // 图/声/视/剧本文件导入：引用资产，不提供节点图编辑器
    if (isImportableFileRefAssetType(type)) {
      asset.genParams = withImportedMediaRefParams()
    }

    runTransactionSync([
      {
        label: 'copy imported media',
        forward: () => copyFileAtomic(src, dest),
        rollback: () => removeIfExists(dest)
      },
      {
        label: 'write asset metadata',
        // 全新资产：meta 路径由 relativePath 决定，无需为写 meta 再扫一遍全树
        forward: () => assetRepository.writeNewMedia(root, asset),
        rollback: () => assetRepository.removeMetadata(root, asset.id)
      }
    ])
    // 入库后对图片 / 视频异步做本地视觉打标（fire-and-forget，失败不影响导入）
    this.queueVisionTagWriteBack(asset.id, asset.type, asset.relativePath)
    // 视频导入后低优先级自动打点：抽帧逐帧检测出空镜 / 单人 / 群像时间线（静默失败，不影响导入）
    this.queueAutoVideoBeatsIfDue(asset)
    return asset
  }

  createAsset(input: CreateAssetInput): AssetInfo {
    const folderId = input.folderId ?? null
    if (folderId) this.readFolder(folderId)

    const id = randomUUID()
    const ts = nowIso()
    const baseName =
      input.name?.trim() || defaultAssetName(input.type, settingsService.get().language)
    const siblingNames = this.listAssets()
      .filter((a) => (a.folderId ?? null) === folderId)
      .map((a) => a.name)
    const asset: AssetInfo = {
      id,
      type: input.type,
      name: resolveUniqueAssetName(baseName, siblingNames),
      relativePath: '',
      folderId,
      prompt: input.prompt?.trim() ?? '',
      notes: input.notes?.trim() ?? '',
      version: 1,
      createdAt: ts,
      updatedAt: ts
    }
    if (input.genParams && typeof input.genParams === 'object') {
      asset.genParams = { ...input.genParams }
    }
    if (input.type === 'canvas') {
      if (!asset.genParams?.graphJson) {
        asset.genParams = {
          ...(asset.genParams ?? {}),
          graphJson: createDefaultScopedGraph('canvasAsset', 'canvas')
        }
      }
      // 未显式标记时：空白 createAsset 视为自由画布；剧集起步会写入 canvasKind: 'series'
      const kind = asset.genParams?.canvasKind
      if (kind !== 'free' && kind !== 'series') {
        asset.genParams = { ...(asset.genParams ?? {}), canvasKind: 'free' }
      }
    }
    if (input.type === 'world' && !asset.genParams?.graphJson) {
      asset.genParams = {
        ...(asset.genParams ?? {}),
        graphJson: createDefaultScopedGraph('worldAsset', 'world')
      }
    }
    if (input.type === 'beat' && !asset.genParams?.graphJson) {
      asset.genParams = {
        ...(asset.genParams ?? {}),
        graphJson: createDefaultScopedGraph('beatAsset', 'beat')
      }
    }
    if (input.type === 'subgraph' && !asset.genParams?.graphJson) {
      asset.genParams = {
        ...(asset.genParams ?? {}),
        graphJson: createDefaultScopedGraph('subgraphAsset', 'subgraph')
      }
    }
    if (input.type === 'motion' && !asset.genParams?.stage) {
      asset.genParams = { ...(asset.genParams ?? {}), stage: createDefaultDirectorStage() }
    }
    // 2D 动作资产：默认播种标准人形装配 + 空动作包（内容由 stage.2d 编辑器「存为动作资产」写入）
    if (input.type === 'motion2d' && !asset.genParams?.stage2dActionAsset) {
      asset.genParams = {
        ...(asset.genParams ?? {}),
        ...stage2dActionAssetGenParams(createDefaultStage2dActionAssetPack())
      }
    }
    // 可玩 HTML 不再有「手工新建」入口（三个新建菜单都撤了），空壳资产一律由对话路径
    // cook 成功后登记（带工程目录 + 单文件路径），所以这里不再播种样例 HTML 与模式。
    // 旧资产里的 `gamePlayHtml` 仍由 asset.gamePlay 节点（兼容层）读用。
    // 新建图/视/声/剧本：默认加工链（导入引用文件不走此处）
    if (!asset.genParams?.graphJson) {
      if (input.type === 'image' || input.type === 'video' || input.type === 'voice') {
        asset.genParams = {
          ...(asset.genParams ?? {}),
          graphJson: createDefaultScopedGraph('workflow', input.type)
        }
      } else if (input.type === 'screenplay') {
        asset.genParams = {
          ...(asset.genParams ?? {}),
          graphJson: createDefaultScopedGraph('screenplayAsset', 'screenplay')
        }
      }
    }
    // 可宿主类型统一 HDA：hostInterface + boundary 内图
    if (isAssetRefInputHostType(input.type)) {
      asset.genParams = finalizeHostableAssetGenParams(input.type, asset.genParams)
    }
    this.writeAsset(asset)
    return asset
  }

  deleteAsset(assetId: string): void {
    const root = this.getRoot()
    autosaveRepository.discard(root, { kind: 'asset', id: assetId })
    assetRepository.removeMetadata(root, assetId)
  }

  findAssetReferences(assetIds: string[]): FindAssetReferencesResult {
    return findAssetReferencesInProject(assetIds, this.listAssets())
  }

  renameAsset(assetId: string, name: string): AssetInfo {
    const asset = this.readAsset(assetId)
    asset.name = name.trim() || asset.name
    asset.updatedAt = nowIso()
    this.writeAsset(asset)
    return asset
  }

  updateAsset(asset: AssetInfo): AssetInfo {
    const root = this.getRoot()
    const previous = this.readAsset(asset.id)
    const prevFolder = previous.folderId ?? null
    const nextFolder = asset.folderId ?? null
    let next = { ...asset, updatedAt: nowIso() }
    if (prevFolder !== nextFolder) {
      next = moveAssetBetweenFolders(root, next, nextFolder)
    } else {
      this.writeAsset(next)
    }
    autosaveRepository.discard(root, { kind: 'asset', id: asset.id })
    return next
  }

  attachAssetFile(input: AttachAssetFileInput): AssetInfo {
    const asset = this.readAsset(input.assetId)
    const root = this.getRoot()
    const detected = detectAssetType(input.filePath)

    if (!isAttachCompatible(asset.type, detected, input.filePath)) {
      throw fail(E_PROJECT_ASSET_TYPE_MISMATCH, {
        expected: assetTypeLabel(asset.type, settingsService.get().language)
      })
    }

    const previous = { ...asset, genParams: asset.genParams ? { ...asset.genParams } : undefined }
    const oldAbs = asset.relativePath
      ? assertInsideProject(root, join(root, asset.relativePath))
      : null
    const dirAbs = resolveFolderDirAbs(root, asset.folderId ?? null)
    const ext = extname(input.filePath).toLowerCase()
    const desired = `${normalizePathSegment(asset.name)}${ext}`
    const fileName = uniqueFileName(dirAbs, desired)
    const destination = join(dirAbs, fileName)
    const backup =
      oldAbs && oldAbs === destination && existsSync(oldAbs)
        ? `${oldAbs}.${process.pid}.backup`
        : null
    if (backup && oldAbs) copyFileSync(oldAbs, backup)
    asset.relativePath = toPosix(relative(root, destination))
    // 媒体内容替换后旧视觉标签失效：先清掉（写盘前），待新文件落盘后重新排队打标
    const mediaReplaced = detected === 'image' || detected === 'video'
    if (mediaReplaced) {
      asset.thumbnailPath = this.planAndScheduleImageThumbnail(asset.relativePath)
      delete asset.visionTags
      // 视频打点是逐帧时间线结果：媒体替换后旧线段全部失效（不自动重跑，按需触发）
      delete asset.videoBeats
    }
    asset.updatedAt = nowIso()
    try {
      runTransactionSync([
        {
          label: 'replace asset media',
          forward: () => copyFileAtomic(input.filePath, destination),
          rollback: () => {
            if (backup) copyFileAtomic(backup, destination)
            else if (destination !== oldAbs) removeIfExists(destination)
          }
        },
        {
          label: 'update asset metadata',
          forward: () => this.writeAsset(asset),
          rollback: () => this.writeAsset(previous)
        }
      ])
    } finally {
      if (backup) removeIfExists(backup)
    }
    if (oldAbs && oldAbs !== destination) removeIfExists(oldAbs)
    if (mediaReplaced) {
      this.queueVisionTagWriteBack(asset.id, detected, asset.relativePath)
    }
    return asset
  }

  /**
   * 重新导入：刷新媒体路径/缩略图，并自动修复范围内
   * 缺失/损坏的 `.folder.json` 与媒体旁挂 `.asset.json`（类似 Unity Reimport）。
   */
  reimportAssets(
    assetIds: string[],
    options?: { folderId?: string | null }
  ): {
    reimported: AssetInfo[]
    skipped: { id: string; name: string; reason: string }[]
    folders: AssetFolder[]
  } {
    const root = this.getRoot()
    // 先修目录元数据，再扫树，避免孤儿/损坏目录被跳过
    let repairRel = 'Assets'
    if (options?.folderId) {
      const prelim = scanAssetTree(root)
      const dirAbs = prelim.dirAbsByFolderId.get(options.folderId)
      if (dirAbs) repairRel = toPosix(relative(root, dirAbs))
    }
    repairAssetFolderMetas(root, repairRel)

    // 为无旁挂元数据的媒体文件补登记 `.asset.json`
    const adopted = this.repairOrphanMediaMetas(root, repairRel)

    const scan = scanAssetTree(root)
    const reimported: AssetInfo[] = [...adopted]
    const skipped: { id: string; name: string; reason: string }[] = []
    const seen = new Set<string>(adopted.map((item) => item.id))

    for (const assetId of assetIds) {
      if (!assetId || seen.has(assetId)) continue
      seen.add(assetId)
      const asset = scan.assets.find((item) => item.id === assetId)
      if (!asset) {
        skipped.push({
          id: assetId,
          name: assetId,
          reason: fail(MAIN_ERRORS.assetNotFound).message
        })
        continue
      }
      try {
        reimported.push(this.reimportOneAsset(root, scan, asset))
      } catch (err) {
        skipped.push({
          id: asset.id,
          name: asset.name,
          reason: err instanceof Error ? err.message : String(err)
        })
      }
    }

    // 重新导入 / 收养的图片视频媒体可能已变化：重新打标（低频操作，允许覆盖旧标签）
    for (const asset of reimported) {
      if (asset.type !== 'image' && asset.type !== 'video') continue
      const rel = asset.relativePath?.trim()
      if (!rel) continue
      this.queueVisionTagWriteBack(asset.id, asset.type, rel)
    }

    return {
      reimported,
      skipped,
      folders: folderRepository.list(root) ?? []
    }
  }

  /**
   * 扫描目录树：为缺少（或损坏）旁挂 `.asset.json` 的图/视/音/模型文件补写元数据。
   */
  private repairOrphanMediaMetas(root: string, relativeDir: string): AssetInfo[] {
    const posix = normalizeProjectRelativeDir(relativeDir) || 'Assets'
    if (posix !== 'Assets' && !posix.startsWith('Assets/')) return []
    const startAbs = join(root, ...posix.split('/'))
    if (!existsSync(startAbs)) return []

    const scan = scanAssetTree(root)
    const claimedByRel = new Map<string, AssetInfo>()
    for (const asset of scan.assets) {
      const rel = asset.relativePath?.replace(/\\/g, '/').trim()
      if (rel) claimedByRel.set(rel, asset)
    }

    const adopted: AssetInfo[] = []
    const walk = (dirAbs: string): void => {
      let entries: string[]
      try {
        entries = readdirSync(dirAbs)
      } catch {
        return
      }
      for (const name of entries) {
        if (name === FOLDER_META_NAME || name.startsWith('.')) continue
        if (name.endsWith(ASSET_META_SUFFIX)) continue
        const abs = join(dirAbs, name)
        let st
        try {
          st = statSync(abs)
        } catch {
          continue
        }
        if (st.isDirectory()) {
          walk(abs)
          continue
        }
        if (!st.isFile() || !isImportablePath(abs)) continue

        const metaAbs = join(dirAbs, metaFileNameForMedia(name))
        if (existsSync(metaAbs)) {
          try {
            readJsonFile(metaAbs)
            continue
          } catch {
            try {
              rmSync(metaAbs)
            } catch {
              /* ignore */
            }
          }
        }

        const relativePath = toPosix(relative(root, abs))
        const existing = claimedByRel.get(relativePath)
        try {
          if (existing) {
            const refreshed = this.reimportOneAsset(root, scan, existing)
            adopted.push(refreshed)
            claimedByRel.set(relativePath, refreshed)
          } else {
            const type = detectAssetType(abs)
            const registered = this.registerExistingMediaAsAsset({
              relativePath,
              type,
              name: basename(abs, extname(abs)) || name
            })
            adopted.push(registered)
            claimedByRel.set(relativePath, registered)
          }
        } catch (err) {
          console.warn('[reimport] repair media meta failed', relativePath, err)
        }
      }
    }

    walk(startAbs)
    return adopted
  }

  private reimportOneAsset(
    root: string,
    scan: ReturnType<typeof scanAssetTree>,
    asset: AssetInfo
  ): AssetInfo {
    if (isPoseModelAsset(asset)) {
      throw fail(E_PROJECT_POSE_NO_REIMPORT_MEDIA)
    }

    const metaAbs = scan.metaAbsByAssetId.get(asset.id)
    let mediaAbs: string | null = null
    if (metaAbs) {
      const mediaLeaf = mediaNameFromMetaFileName(basename(metaAbs))
      if (mediaLeaf) {
        const companion = join(dirname(metaAbs), mediaLeaf)
        if (existsSync(companion)) mediaAbs = companion
      }
    }
    if (!mediaAbs && asset.relativePath) {
      const claimed = assertInsideProject(root, join(root, asset.relativePath))
      if (existsSync(claimed)) mediaAbs = claimed
    }
    if (!mediaAbs) {
      throw fail(E_PROJECT_NO_REIMPORT_MEDIA)
    }

    const relativePath = toPosix(relative(root, mediaAbs))
    const next: AssetInfo = {
      ...asset,
      relativePath,
      folderId: this.folderIdForDirAbs(root, dirname(mediaAbs)) ?? asset.folderId ?? null,
      updatedAt: nowIso()
    }
    // 图片 / 视频规划缩略图（PSD 也在内：后台合成解码成 PNG 后落盘）
    if (next.type === 'image' || next.type === 'video') {
      next.thumbnailPath = this.planAndScheduleImageThumbnail(relativePath)
    }
    // 强制重写旁挂，修复缺失/损坏的 `.asset.json`
    const sidecarAbs = join(dirname(mediaAbs), metaFileNameForMedia(basename(mediaAbs)))
    writeJsonAtomic(sidecarAbs, next)
    assetRepository.write(root, next)
    return next
  }

  /** 独立聊天或工程关闭后仍可能收到媒体请求，不能让相对路径落到进程工作目录。 */
  getAssetMediaDataUrl(pathOrUrl: string): string {
    if (!this.rootPath) return ''
    return toMediaUrl(pathOrUrl, this.rootPath)
  }

  /**
   * 资产文件 → 可加载 URL；未打开工程或文件在磁盘上不存在时返回 **null（不抛错）**。
   *
   * 文件缺失是预期状态：用户会删/移文件、清缓存目录、把工程拷走却不带缓存。
   * 此前这里直接 `throw fail(E_ASSET_FILE_MISSING)`，异常穿过 IPC handler 后变成
   * `Error occurred in handler for 'asset:get-file-url'` 反复刷日志，调用方也拿不到可降级的结果。
   * 返回 null 而不是空串，是为了让调用方在类型上就分得清「没有文件」与「这是一条路径」：
   * 预览层（getAssetPreviewUrl）把 null 收口成它既有的「空串 = 无预览」约定。
   * 越界路径（assertInsideProject）仍然抛错——那是调用方 bug，不属于预期降级。
   */
  getAssetFileUrl(relativePath: string): string | null {
    const root = this.rootPath
    if (!root) return null
    const abs = assertInsideProject(root, join(root, relativePath))
    if (!existsSync(abs)) return null

    const mtime = statSync(abs).mtimeMs
    // 图/音/视/文本/可玩 HTML 统一走 studio-media，避免 base64 撑爆内存，并支持 fetch（CSP 不含 file:）
    if (
      isImageFilePath(abs) ||
      isAudioFilePath(abs) ||
      isVideoFilePath(abs) ||
      isModelFilePath(abs) ||
      isTextFilePath(abs) ||
      /\.html?$/i.test(abs)
    ) {
      return `studio-media://local/?path=${encodeURIComponent(abs)}&t=${mtime}`
    }

    return pathToFileURL(abs).href
  }

  /** 将记事本正文写回剧本旁挂 txt/md，并刷新资产 updatedAt */
  writeAssetText(input: WriteAssetTextInput): AssetInfo {
    const asset = this.readAsset(input.assetId)
    if (!isScreenplayAsset(asset.type)) {
      throw fail(E_TEXT_WRITEBACK_SCREENPLAY_ONLY)
    }
    const relativePath = asset.relativePath?.trim()
    if (!relativePath) {
      throw fail(E_SCREENPLAY_NO_SIDECAR_TEXT)
    }
    if (!isTextFilePath(relativePath)) {
      throw fail(E_SIDECAR_NOT_EDITABLE_TEXT)
    }
    const root = this.getRoot()
    const abs = assertInsideProject(root, join(root, relativePath))
    const temporary = `${abs}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    writeFileSync(temporary, input.content ?? '', 'utf-8')
    try {
      renameReplaceSync(temporary, abs)
    } catch (error) {
      try {
        rmSync(temporary, { force: true })
      } catch {
        /* ignore */
      }
      throw error
    }
    const next: AssetInfo = { ...asset, updatedAt: nowIso() }
    this.writeAsset(next)
    return next
  }

  /**
   * 预览级 URL：
   * - 图片：缩略图已就绪则返回 thumb，否则立刻返回原图并后台生成；
   * - 视频：缩略图已就绪则返回首帧 PNG；否则等待系统提取首帧后再返回（无法用视频 URL 作 img）。
   * - 未打开工程或源文件缺失时返回空串（预览场景常见，避免 IPC 刷错）。
   *
   * 内部取 URL 一律经 `?? ''` 收口：getAssetFileUrl 现在用 null 表示「文件没了」，
   * 预览层的契约仍是「空串 = 没有可展示的预览」，两边的缺失语义在这里对齐。
   */
  async getAssetPreviewUrl(relativePath: string): Promise<string> {
    const root = this.rootPath
    if (!root) return ''
    const abs = assertInsideProject(root, join(root, relativePath))
    if (!existsSync(abs)) return ''
    const posix = relativePath.replace(/\\/g, '/')
    if (posix.startsWith('.aiartengine/thumbs/')) {
      return this.getAssetFileUrl(posix) ?? ''
    }

    // 矢量图（SVG）：原文件本身就能被 Chromium 渲染，而 nativeImage 解不出它，
    // 没有可生成的位图缩略图，直接给原文件 URL
    if (isVectorImageFilePath(abs)) {
      return this.getAssetFileUrl(relativePath) ?? ''
    }

    // 动态图（GIF）：若返回普通缩略图（.png）会把动画压成静态单帧，必须直接返回原文件 URL 播放动画
    if (isAnimatedImageFilePath(abs)) {
      return this.getAssetFileUrl(relativePath) ?? ''
    }

    // 分层源文件（PSD）：原文件 Chromium 解不了，预览只能走应用内合成解码出的 PNG。
    // 已有缩略图直接用；否则等一次合成解码（结果落盘，之后秒开）；解不出返回空串，
    // 由界面按类型徽章展示。
    if (isLayeredSourceImageFilePath(abs)) {
      const existing = peekExistingImageThumbnail(root, posix)
      if (existing) return this.getAssetFileUrl(existing) ?? ''
      try {
        const thumbRel = await scheduleEnsureThumbnail(root, posix)
        return this.getAssetFileUrl(thumbRel) ?? ''
      } catch (err) {
        warnThumbnailOnce(posix, err)
        return ''
      }
    }

    if (isVideoFilePath(abs)) {
      const existing = peekExistingImageThumbnail(root, posix)
      if (existing) return this.getAssetFileUrl(existing) ?? ''
      try {
        const thumbRel = await scheduleEnsureThumbnail(root, posix)
        return this.getAssetFileUrl(thumbRel) ?? ''
      } catch (err) {
        warnThumbnailOnce(posix, err)
        return ''
      }
    }

    // 3D 模型：原文件不能当 <img>。已有离屏预览图则返回；否则空串，由渲染层拍一张再 saveModelThumbnail。
    if (isModelFilePath(abs)) {
      const existing = peekExistingImageThumbnail(root, posix)
      return existing ? (this.getAssetFileUrl(existing) ?? '') : ''
    }

    if (!isImageFilePath(abs)) {
      return this.getAssetFileUrl(relativePath) ?? ''
    }
    const existing = peekExistingImageThumbnail(root, posix)
    if (existing) return this.getAssetFileUrl(existing) ?? ''
    void scheduleEnsureThumbnail(root, posix).catch((err) => {
      warnThumbnailOnce(posix, err)
    })
    return this.getAssetFileUrl(relativePath) ?? ''
  }

  /**
   * 把渲染层离屏拍好的 3D 预览 PNG 落到 `.aiartengine/thumbs/`，
   * 并回写对应资产的 thumbnailPath（找不到资产时只落盘）。
   */
  async saveModelThumbnail(input: {
    sourceRelativePath: string
    dataUrl: string
  }): Promise<{ thumbnailPath: string; asset: AssetInfo | null }> {
    const root = this.getRoot()
    const sourceRel = String(input?.sourceRelativePath ?? '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .trim()
    if (!sourceRel || sourceRel.includes('..')) {
      throw fail(MAIN_ERRORS.pathOutsideProject)
    }
    const { buf, mime } = await resolveMediaBytesFromUrl(input.dataUrl)
    if (!mime.includes('png') && !mime.includes('jpeg') && !mime.includes('jpg')) {
      throw new Error('Invalid model thumbnail image')
    }
    const thumbRel = writeModelThumbnailPng(root, sourceRel, buf)
    const asset =
      this.listAssets().find(
        (item) => (item.relativePath ?? '').replace(/\\/g, '/') === sourceRel
      ) ?? null
    if (!asset) return { thumbnailPath: thumbRel, asset: null }
    const updated = this.updateAsset({ ...asset, thumbnailPath: thumbRel })
    return { thumbnailPath: thumbRel, asset: updated }
  }

  /** 导入/挂载后规划并异步生成缩略图，返回应写入资产的 thumbnailPath */
  planAndScheduleImageThumbnail(relativePath: string): string {
    const root = this.getRoot()
    // 矢量图（SVG）：没有位图缩略图可生成（nativeImage 解不出矢量），thumbnailPath 直接落原文件路径。
    // 否则会留一个永不落盘的规划路径，让「按 thumbnailPath 取预览」的调用方（如 @ 引用选择器）
    // 每次都拿到空串、卡片只剩占位图标——与开工程扫描（scheduleMissingThumbnails）修正后的口径保持一致。
    const posix = relativePath.replace(/\\/g, '/')
    if (isVectorImageFilePath(posix)) return posix
    const planned = plannedThumbnailPath(relativePath)
    void scheduleEnsureThumbnail(root, relativePath).catch((err) => {
      console.warn('[thumbnail] async generate failed', relativePath, err)
    })
    return planned
  }

  /** 打开工程后为缺真缩略图的图片 / 视频资产排队生成 */
  scheduleMissingThumbnails(assets: AssetInfo[]): void {
    const root = this.getRoot()
    for (const asset of assets) {
      if (asset.type !== 'image' && asset.type !== 'video') continue
      const rel = asset.relativePath?.trim()
      if (!rel) continue
      // 分层源文件（PSD）同样排队：合成解码出的 PNG 一次落盘长期复用，
      // 否则老工程里缺缩略图的 PSD 只能等用户逐个打开检查器时才现解
      if (isRealThumbnailPath(asset.thumbnailPath, rel)) {
        const thumbAbs = join(root, asset.thumbnailPath!)
        if (existsSync(thumbAbs)) continue
      }
      void scheduleEnsureThumbnail(root, rel)
        .then((thumbRel) => {
          if (asset.thumbnailPath === thumbRel) return
          try {
            const latest = this.readAsset(asset.id)
            if (
              (latest.type !== 'image' && latest.type !== 'video') ||
              latest.relativePath !== rel
            ) {
              return
            }
            if (isRealThumbnailPath(latest.thumbnailPath, rel)) {
              const abs = join(root, latest.thumbnailPath!)
              if (existsSync(abs)) return
            }
            latest.thumbnailPath = thumbRel
            latest.updatedAt = nowIso()
            this.writeAsset(latest)
          } catch {
            /* asset may be gone */
          }
        })
        .catch(() => {
          /* logged in schedule */
        })
    }
  }

  /**
   * 打开工程后为缺少「已完成视觉打标」结果的图片 / 视频资产排队补打标。
   * 只有 status==='ok' 视为完成；skipped（模型暂不可用等）随每次打开工程重试，模型就绪后自动补齐。
   */
  scheduleMissingVisionTags(assets: AssetInfo[]): void {
    const now = Date.now()
    for (const asset of assets) {
      if (asset.type !== 'image' && asset.type !== 'video') continue
      // PSD 等分层源文件不排队：画面要经合成解码才有，打标只在缩略图尺度上跑、收益不对等
      const mediaRel = asset.relativePath?.trim()
      if (mediaRel && isLayeredSourceImageFilePath(mediaRel)) continue
      // SVG 矢量图同理：画面由 Chromium 渲染，主进程取不到像素
      if (mediaRel && isVectorImageFilePath(mediaRel)) continue
      const last = asset.visionTags
      if (last?.status === 'ok') continue
      // 上次 skipped 距今不足节流窗口（模型未就绪 / 视频抽帧失败等）：
      // 避免批量永久失败随每次打开工程全量空转，跳过本次补漏；
      // 但若上次是因为伪装扩展名的 WebP 被内置解码器拒绝，已支持主进程转码后立即放行重试
      if (last?.status === 'skipped' && last.runAt) {
        const isDecoderFormatError =
          typeof last.error === 'string' &&
          (last.error.includes('not supported by the built-in decoder') ||
            last.error.includes('unsupported image format'))
        if (!isDecoderFormatError) {
          const lastRun = Date.parse(last.runAt)
          if (Number.isFinite(lastRun) && now - lastRun < VISION_TAG_RETRY_INTERVAL_MS) continue
        }
      }
      const rel = asset.relativePath?.trim()
      if (!rel) continue
      this.queueVisionTagWriteBack(asset.id, asset.type, rel)
    }
  }

  /**
   * 对图片 / 视频资产排队视觉打标；结果写回旁挂 meta 并广播刷新素材卡。
   * 写回前重读最新 meta 做竞态防护（资产被删 / 移动 / 换工程时放弃）。
   */
  private queueVisionTagWriteBack(assetId: string, mediaType: AssetType, rel: string): void {
    if (mediaType !== 'image' && mediaType !== 'video') return
    const root = this.getRoot()
    void scheduleAssetVisionTag(root, rel)
      .then((tags) => {
        if (!tags) return
        try {
          const latest = this.readAsset(assetId)
          if (latest.type !== mediaType || latest.relativePath !== rel) return
          latest.visionTags = tags
          latest.updatedAt = nowIso()
          this.writeAsset(latest)
          broadcastToAllWindows(IpcChannels.ASSET_UPDATED, latest)
        } catch {
          /* asset may be removed / project switched during detection */
        }
      })
      .catch(() => {
        /* logged in tagger */
      })
  }

  /**
   * 视频媒体就绪（导入等）后的低优先级自动打点：
   * - 已有完成结果 / 最近失败在节流窗口内 / 自动队列已满 → 本次跳过（右键仍可手动触发）；
   * - 入队即广播 busy（素材卡角标显示打点中），结束写回 meta 并广播资产更新。
   * 自动任务与手动打点共用同一排队，且只在没有手动任务等待时执行（tagger 内 low-priority 语义）。
   *
   * 入参是**刚落盘的那个资产对象**（调用方刚写完盘），不必再扫全树回读一次。
   */
  private queueAutoVideoBeatsIfDue(asset: AssetInfo): void {
    const assetId = asset.id
    if (this.autoVideoBeatBusy.has(assetId)) return
    if (this.autoVideoBeatBusy.size >= AUTO_VIDEO_BEAT_MAX_PENDING) return
    if (asset.type !== 'video') return
    const rel = asset.relativePath?.trim()
    if (!rel) return
    const last = asset.videoBeats
    if (last?.status === 'ok') return
    // 上次 skipped 距今不足节流窗口（模型未就绪 / ffmpeg 缺失等）：避免同一资产反复自动空转
    if (last?.status === 'skipped' && last.runAt) {
      const lastRun = Date.parse(last.runAt)
      if (Number.isFinite(lastRun) && Date.now() - lastRun < VIDEO_BEAT_AUTO_RETRY_MS) return
    }
    const root = this.getRoot()
    this.autoVideoBeatBusy.add(assetId)
    broadcastToAllWindows(IpcChannels.VIDEO_BEAT_BUSY, { assetId, busy: true })
    void scheduleAssetVideoBeats(root, rel, { auto: true })
      .then((tags) => {
        if (!tags) return
        try {
          const latest = this.readAsset(assetId)
          if (latest.type !== 'video' || latest.relativePath?.trim() !== rel) return
          latest.videoBeats = tags
          latest.updatedAt = nowIso()
          this.writeAsset(latest)
          broadcastToAllWindows(IpcChannels.ASSET_UPDATED, latest)
        } catch {
          /* asset removed / project switched during detection */
        }
      })
      .catch(() => {
        /* logged in tagger */
      })
      .finally(() => {
        this.autoVideoBeatBusy.delete(assetId)
        broadcastToAllWindows(IpcChannels.VIDEO_BEAT_BUSY, { assetId, busy: false })
      })
  }

  /**
   * 视频人 / 物打点（右键菜单 / 智能剪辑按需触发）：
   * ffmpeg 按均匀时间戳抽帧 → 逐帧本地 YOLO 检测 → 聚合出空镜 / 单人 / 群像时间线段，
   * 结果写回旁挂 meta 的 `videoBeats` 并广播刷新素材卡 / 时间线。
   * 重复触发复用同一次排队分析（tagger 内按路径去重）；
   * 资产非视频 / 已被移除 / 切换工程时返回 null；环境性失败返回 status 'skipped' 占位。
   */
  async analyzeVideoBeats(assetId: string): Promise<VideoBeatTags | null> {
    try {
      const asset = this.readAsset(assetId)
      if (asset.type !== 'video') return null
      const rel = asset.relativePath?.trim()
      if (!rel) return null
      const root = this.getRoot()
      const tags = await scheduleAssetVideoBeats(root, rel)
      if (!tags) return null
      // 写回前重读最新 meta 做竞态防护：资产被删 / 移动 / 换工程时放弃
      const latest = this.readAsset(assetId)
      if (latest.type !== 'video' || latest.relativePath?.trim() !== rel) return null
      latest.videoBeats = tags
      latest.updatedAt = nowIso()
      this.writeAsset(latest)
      broadcastToAllWindows(IpcChannels.ASSET_UPDATED, latest)
      return tags
    } catch {
      /* asset removed / project switched during analysis */
      return null
    }
  }

  /** 在系统文件管理器中定位资产文件（优先媒体，否则旁挂 meta） */
  showAssetInFolder(assetId: string): void {
    const root = this.getRoot()
    const scan = scanAssetTree(root)
    const asset = scan.assets.find((item) => item.id === assetId)
    if (!asset) throw fail(MAIN_ERRORS.assetNotFound)

    let abs: string | null = null
    if (asset.relativePath) {
      const mediaAbs = assertInsideProject(root, join(root, asset.relativePath))
      if (existsSync(mediaAbs)) abs = mediaAbs
    }
    if (!abs) {
      const metaAbs = scan.metaAbsByAssetId.get(assetId)
      if (metaAbs && existsSync(metaAbs)) abs = metaAbs
    }
    if (!abs) throw fail(E_ASSET_FILE_MISSING_ON_DISK)
    shell.showItemInFolder(abs)
  }

  /**
   * 用系统默认程序打开工程内资产文件（PSD → Photoshop 等）。
   * 面向「应用内只能看合成图、改不了图层」的分层源文件：素材库里能管、能引用、能预览，
   * 改图层仍回本机程序，不必自己翻工程目录找。
   */
  async openAssetWithDefaultApp(relativePath: string): Promise<void> {
    const root = this.getRoot()
    const abs = assertInsideProject(root, join(root, relativePath))
    if (!existsSync(abs)) throw fail(E_ASSET_FILE_MISSING)
    const error = await shell.openPath(abs)
    // 与 showFolderInFolder 同口径：openPath 返回 OS 原生错误字符串，作为 detail 嵌入句式
    if (error) throw fail(E_SHELL_OPEN_FILE_FAILED, { detail: error })
  }

  /** 在系统文件管理器中打开目录对应的真实磁盘文件夹 */
  async showFolderInFolder(folderId: string): Promise<void> {
    const root = this.getRoot()
    const dirAbs = resolveFolderDirAbs(root, folderId)
    if (!existsSync(dirAbs)) throw fail(E_FOLDER_MISSING_ON_DISK)
    const error = await shell.openPath(dirAbs)
    // shell.openPath 返回的是 OS 原生错误字符串，作为 detail 嵌入句式
    if (error) throw fail(E_SHELL_OPEN_FOLDER_FAILED, { detail: error })
  }

  /** 探测视频关键帧时间（秒）；无 ffprobe / 文件缺失时返回 null */
  async detectVideoKeyframes(relativePath: string): Promise<number[] | null> {
    const root = this.getRoot()
    if (!relativePath?.trim()) return null
    const abs = assertInsideProject(root, join(root, relativePath.trim()))
    if (!existsSync(abs)) return null
    return detectVideoKeyframes(abs)
  }

  /** 视频按时间均匀抽帧（质检多帧理解）；无 ffmpeg / 文件缺失时返回空数组 */
  async extractVideoFrames(relativePath: string, count: number): Promise<string[]> {
    const root = this.getRoot()
    if (!relativePath?.trim()) return []
    const abs = assertInsideProject(root, join(root, relativePath.trim()))
    if (!existsSync(abs)) return []
    return extractVideoFramesImpl({
      projectRoot: root,
      relativePath: relativePath.trim(),
      count: Number.isFinite(count) ? Math.floor(count) : 4
    })
  }

  /** 视频指定时间点抽帧（姿态进导演台等）；无 ffmpeg / 文件缺失时返回空数组 */
  async grabVideoFramesAtTimestamps(
    relativePath: string,
    timestamps: number[],
    options?: { width?: number }
  ): Promise<Array<{ timeSec: number; dataUrl: string }>> {
    const root = this.getRoot()
    if (!relativePath?.trim() || !Array.isArray(timestamps) || !timestamps.length) return []
    const abs = assertInsideProject(root, join(root, relativePath.trim()))
    if (!existsSync(abs)) return []
    return grabFramesAtTimestampsImpl({
      projectRoot: root,
      relativePath: relativePath.trim(),
      timestamps,
      width: options?.width
    })
  }

  /** 人声 / 伴奏分离（内置 ffmpeg 中置声道，或配置第三方服务）；产物落 Cache/Separated */
  async separateAudio(relativePath: string): Promise<import('@shared/ipc').SeparateAudioResult> {
    const root = this.getRoot()
    if (!relativePath?.trim()) {
      throw fail(MAIN_ERRORS.fileNotFound, { path: '' })
    }
    return separateAudioStems({ projectRoot: root, relativePath: relativePath.trim() })
  }

  /**
   * 将选中资产的原始媒体文件复制到系统剪贴板（非缩略图）。
   * 可粘贴到资源管理器等支持文件粘贴的目标。
   */
  async copyAssetOriginalFiles(
    assetIds: string[]
  ): Promise<{ copied: number; mode: 'files' | 'text' }> {
    const ids = [...new Set(assetIds.map((id) => id?.trim()).filter(Boolean))]
    if (!ids.length) throw fail(E_NO_ASSETS_SELECTED)

    const root = this.getRoot()
    const scan = scanAssetTree(root)
    const absPaths: string[] = []
    for (const assetId of ids) {
      if (isDraftAssetId(assetId)) continue
      const asset = scan.assets.find((item) => item.id === assetId)
      if (!asset?.relativePath) continue
      const mediaAbs = assertInsideProject(root, join(root, asset.relativePath))
      if (existsSync(mediaAbs)) absPaths.push(mediaAbs)
    }
    if (!absPaths.length) throw fail(E_NO_ORIGINAL_FILES_TO_COPY)

    const mode = await copyFilePathsToClipboard(absPaths)
    return { copied: absPaths.length, mode }
  }

  // ---- Folders ----

  listFolders(): AssetFolder[] {
    return folderRepository.list(this.getRoot())
  }

  createFolder(input: CreateFolderInput): AssetFolder {
    const parentId = input.parentId ?? null
    if (parentId) this.readFolder(parentId)

    const id = randomUUID()
    const ts = nowIso()
    const folder: AssetFolder = {
      id,
      name: input.name?.trim() || 'New Folder',
      parentId,
      createdAt: ts,
      updatedAt: ts
    }
    folderRepository.create(this.getRoot(), folder)
    return folderRepository.read(this.getRoot(), id)
  }

  renameFolder(folderId: string, name: string): AssetFolder {
    return folderRepository.rename(this.getRoot(), folderId, name)
  }

  /**
   * 把文件夹搬到另一父目录（含磁盘搬移与 descendant 资产 relativePath 写回）。
   * 成环约束：newParentId 不能是 folderId 自身，也不能是其任意子孙。
   */
  async moveFolder(folderId: string, newParentId: string | null): Promise<AssetFolder> {
    this.readFolder(folderId)
    if (newParentId) this.readFolder(newParentId)
    if (newParentId === folderId) {
      throw fail(MAIN_ERRORS.folderCycle)
    }
    const root = this.getRoot()
    const folders = this.listFolders()
    const subtree = new Set(collectFolderSubtreeIds(folders, folderId))
    if (newParentId && subtree.has(newParentId)) {
      throw fail(MAIN_ERRORS.folderCycle)
    }
    await this.releaseOwnDirHandles(resolveFolderDirAbs(root, folderId))
    try {
      return folderRepository.move(root, folderId, newParentId)
    } finally {
      assetWatchService.resume()
    }
  }

  /**
   * 搬移 / 删除目录前放开本进程自己持有的句柄。
   *
   * Windows 上目录里只要还有一个打开的文件句柄，整个目录就改不了名（`renameSync`
   * 报 EPERM），目录本身被监听时同理。两个来源都在我们进程内：
   *   - `studio-media://` 给资产库缩略图/预览开的文件读流
   *   - chokidar 给每层目录开的 `fs.watch` 句柄
   * `destroy()` / `close()` 都只是安排关闭，所以这里要让出事件循环等它们落地，
   * 否则后面 `removeDirWithRetry` 的忙等会把事件循环堵死，句柄永远关不掉。
   */
  private async releaseOwnDirHandles(dirAbs: string): Promise<void> {
    const closed = closeMediaStreamsUnder(dirAbs)
    if (closed > 0) {
      console.info('[folderMove] closed', closed, 'in-flight media stream(s) under', dirAbs)
    }
    await assetWatchService.suspend()
    await new Promise<void>((done) => setTimeout(done, 0))
  }

  deleteFolder(folderId: string, options?: { mode?: 'hoist' | 'deleteContents' }): void {
    const root = this.getRoot()
    this.readFolder(folderId)
    const folders = this.listFolders()
    const subtreeIds = collectFolderSubtreeIds(folders, folderId)
    const mode = options?.mode ?? 'hoist'

    if (mode === 'deleteContents') {
      const subtree = new Set(subtreeIds)
      const assets = this.listAssets().filter(
        (asset) => asset.folderId != null && subtree.has(asset.folderId)
      )
      for (const asset of assets) {
        this.deleteAsset(asset.id)
      }
      folderRepository.removeRecursive(root, folderId)
      return
    }

    for (const id of subtreeIds) {
      folderRepository.remove(root, id)
    }
  }

  private readFolder(folderId: string): AssetFolder {
    return folderRepository.read(this.getRoot(), folderId)
  }

  private readAsset(assetId: string): AssetInfo {
    return assetRepository.read(this.getRoot(), assetId)
  }

  private writeAsset(asset: AssetInfo): void {
    assetRepository.write(this.getRoot(), asset)
  }

  /**
   * 将图执行产物写入指定输出目录（默认 `Cache/Images/`）。
   * 落在 Assets/ 下时登记旁挂 `.asset.json`；Cache/ 下仅写文件不进资产库。
   * `dataUrl` 可为 data: 或 http(s)（主进程下载，避免渲染进程 CORS）。
   */
  async saveGraphRunMedia(
    input: SaveGraphRunMediaInput
  ): Promise<{ relativePath: string; asset: AssetInfo | null }> {
    const root = this.getRoot()
    const { buf, mime } = await resolveMediaBytesFromUrl(input.dataUrl)

    let ext = '.bin'
    if (mime.includes('png')) ext = '.png'
    // SVG 生成节点落盘：image/svg+xml → .svg（assetTypeFromMime 归 image 家族，缩略图链路同图库 SVG 资产）
    else if (mime.includes('svg')) ext = '.svg'
    else if (mime.includes('psd') || mime.includes('photoshop')) ext = '.psd'
    else if (mime.includes('jpeg') || mime.includes('jpg')) ext = '.jpg'
    else if (mime.includes('webp')) ext = '.webp'
    else if (mime.includes('gif')) ext = '.gif'
    else if (mime.includes('mp4')) ext = '.mp4'
    else if (mime.includes('webm')) ext = '.webm'
    else if (mime.includes('mpeg') || mime.includes('mp3')) ext = '.mp3'
    else if (mime.includes('wav')) ext = '.wav'
    else if (mime.includes('ogg')) ext = '.ogg'

    const safeStem = normalizePathSegment(input.key || 'generate')
    const cacheRoot = resolveCacheOutputRoot(this.config?.cacheOutputDir)
    const mediaKind =
      mime.includes('mp4') || mime.includes('webm') || mime.startsWith('video/')
        ? 'video'
        : mime.includes('mpeg') ||
            mime.includes('mp3') ||
            mime.includes('wav') ||
            mime.includes('ogg') ||
            mime.startsWith('audio/')
          ? 'voice'
          : 'image'
    const fallback = resolveMediaOutputDir({ cacheOutputDir: cacheRoot, kind: mediaKind })
    const preferred = resolveMediaOutputDir({
      mediaOutputDir: input.outputDir,
      cacheOutputDir: cacheRoot,
      kind: mediaKind
    })
    // 入库判定与实际写入目录同源：outDir 来自节点参数 / Agent，写法差异（前导斜杠等）
    // 一旦让判定与写盘分叉，文件会静静落在 Assets/ 里却拿不到旁挂元数据（素材库看不到）
    const { dirAbs, dirRel } = resolveMediaDestDirAbs(root, preferred, fallback)
    const register = shouldRegisterOutputInAssetLibrary(dirRel, this.config?.cacheOutputDir)
    if (register) {
      ensureAssetRelativeFolderChain(root, dirRel)
    }
    const fileName = uniqueFileName(dirAbs, `${safeStem}${ext}`)
    const relativePath = `${dirRel}/${fileName}`.replace(/\\/g, '/')
    const abs = assertInsideProject(root, join(root, relativePath))
    writeFileSync(abs, buf)

    const assetType = assetTypeFromMime(mime)
    let asset: AssetInfo | null = null
    if (assetType && register) {
      asset = this.registerExistingMediaAsAsset({
        relativePath,
        type: assetType,
        name: basename(fileName, ext) || safeStem
      })
    } else if (mime.startsWith('image/')) {
      void scheduleEnsureThumbnail(root, relativePath).catch((err) => {
        console.warn('[thumbnail] graph output thumb failed', relativePath, err)
      })
    }
    return { relativePath, asset }
  }

  /** 读取工程内相对路径文本文件；不存在返回 null */
  async readProjectFile(relativePath: string): Promise<string | null> {
    const root = this.getRoot()
    const clean = String(relativePath ?? '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
    if (!clean || clean.includes('..')) return null
    const abs = assertInsideProject(root, join(root, clean))
    if (!existsSync(abs)) return null
    return readFileSync(abs, 'utf-8')
  }

  /** 写入工程内相对路径文本文件；路径越界返回 false */
  async writeProjectFile(input: { relativePath: string; content: string }): Promise<boolean> {
    try {
      const root = this.getRoot()
      const clean = String(input?.relativePath ?? '')
        .replace(/\\/g, '/')
        .replace(/^\/+/, '')
      if (!clean || clean.includes('..')) return false
      const abs = assertInsideProject(root, join(root, clean))
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, String(input?.content ?? ''), 'utf-8')
      return true
    } catch {
      return false
    }
  }

  /**
   * 将图执行剧本正文写入指定输出目录（默认 `Cache/Texts/`）。
   * Assets/ 下登记旁挂；Cache/ 下仅写文件。
   */
  async saveGraphRunText(
    input: SaveGraphRunTextInput
  ): Promise<{ relativePath: string; asset: AssetInfo | null }> {
    const root = this.getRoot()
    const content = input.content ?? ''
    const safeStem = normalizePathSegment(input.key || 'screenplay')
    const cacheRoot = resolveCacheOutputRoot(this.config?.cacheOutputDir)
    const fallback = resolveMediaOutputDir({ cacheOutputDir: cacheRoot, kind: 'text' })
    const preferred = resolveMediaOutputDir({
      mediaOutputDir: input.outputDir,
      cacheOutputDir: cacheRoot,
      kind: 'text'
    })
    // 与 saveGraphRunMedia 同一口径：按实际写入目录判定是否入库
    const { dirAbs, dirRel } = resolveMediaDestDirAbs(root, preferred, fallback)
    const register = shouldRegisterOutputInAssetLibrary(dirRel, this.config?.cacheOutputDir)
    if (register) {
      ensureAssetRelativeFolderChain(root, dirRel)
    }
    const fileName = uniqueFileName(dirAbs, `${safeStem}.txt`)
    const relativePath = `${dirRel}/${fileName}`.replace(/\\/g, '/')
    const abs = assertInsideProject(root, join(root, relativePath))
    writeFileSync(abs, content, 'utf-8')

    let asset: AssetInfo | null = null
    if (register) {
      asset = this.registerExistingMediaAsAsset({
        relativePath,
        type: 'screenplay',
        name: basename(fileName, '.txt') || safeStem,
        prompt: content.slice(0, 2000)
      })
    }
    return { relativePath, asset }
  }

  /** 为已落盘媒体写入旁挂 `.asset.json`（图产物 / 视频生成共用） */
  private registerExistingMediaAsAsset(params: {
    relativePath: string
    type: AssetType
    name: string
    prompt?: string
  }): AssetInfo {
    const root = this.getRoot()
    const abs = assertInsideProject(root, join(root, params.relativePath))
    if (!existsSync(abs)) {
      throw fail(MAIN_ERRORS.fileNotFound, { path: params.relativePath })
    }
    const dirAbs = dirname(abs)
    const relDir = toPosix(relative(root, dirAbs)) || 'Assets'
    if (relDir === 'Assets' || relDir.startsWith('Assets/')) {
      ensureAssetRelativeFolderChain(root, relDir)
    }
    const folderId = this.folderIdForDirAbs(root, dirAbs)
    const mediaName = basename(abs)
    const ts = nowIso()
    const asset: AssetInfo = {
      id: randomUUID(),
      type: params.type,
      name: params.name,
      relativePath: toPosix(params.relativePath),
      folderId,
      prompt: params.prompt,
      version: 1,
      createdAt: ts,
      updatedAt: ts
    }
    if (params.type === 'image' || params.type === 'video') {
      asset.thumbnailPath = this.planAndScheduleImageThumbnail(asset.relativePath)
    }
    if (isImportableFileRefAssetType(params.type)) {
      asset.genParams = withImportedMediaRefParams()
    }
    // 先直接写旁挂，保证视频等媒体即使 folderId 异常也有元数据
    const metaAbs = join(dirAbs, metaFileNameForMedia(mediaName))
    writeJsonAtomic(metaAbs, asset)
    try {
      assetRepository.write(root, asset)
    } catch (err) {
      console.warn(
        '[asset] registerExistingMediaAsAsset writeAssetToTree failed; sidecar kept',
        metaAbs,
        err
      )
    }
    if (!existsSync(metaAbs)) {
      throw fail(E_META_WRITE_FAILED, { name: metaFileNameForMedia(mediaName) })
    }
    return asset
  }

  private folderIdForDirAbs(root: string, dirAbs: string): string | null {
    const scan = scanAssetTree(root)
    const destResolved = resolve(dirAbs)
    for (const [fid, abs] of scan.dirAbsByFolderId) {
      if (resolve(abs) === destResolved) return fid
    }
    return null
  }

  /**
   * 删除图执行产物（允许当前图片输出目录及默认历史目录），并同步清理缩略图 / 旁挂元数据。
   */
  deleteGraphRunMedia(relativePath: string): void {
    const root = this.getRoot()
    const posix = relativePath.replace(/\\/g, '/').trim()
    if (!posix) return
    // 允许工程内任意相对路径（防穿越由 assertInsideProject 保证）
    const abs = assertInsideProject(root, join(root, posix))
    removeImageAndThumbnail(root, posix)
    // 旁挂 .asset.json（图/视频/剧本生成共用）
    try {
      const sidecarAbs = join(dirname(abs), metaFileNameForMedia(basename(abs)))
      removeIfExists(sidecarAbs)
    } catch {
      /* ignore */
    }
  }

  /**
   * 检查工程内相对路径文件是否存在：保存资产前的 pre-check。
   * 未打开工程或越界路径统一返回 false（不抛错，渲染层据此禁用「保存到资产库」按钮）。
   */
  checkProjectFileExists(relativePath: string): boolean {
    if (!this.rootPath) return false
    const posix = relativePath?.replace(/\\/g, '/').trim() ?? ''
    if (!posix) return false
    let abs: string
    try {
      abs = assertInsideProject(this.rootPath, join(this.rootPath, posix))
    } catch {
      return false
    }
    return existsSync(abs)
  }

  /** 用工程内已有相对路径媒体挂到资产（图执行结果物化后写回宿主；不拷贝，避免落到资产同级） */
  attachAssetRelative(input: AttachAssetRelativeInput): AssetInfo {
    const root = this.getRoot()
    const asset = this.readAsset(input.assetId)
    const abs = assertInsideProject(root, join(root, input.relativePath))
    if (!existsSync(abs)) {
      throw fail(MAIN_ERRORS.fileNotFound, { path: input.relativePath })
    }
    const posix = toPosix(relative(root, abs))
    asset.relativePath = posix
    if (asset.type === 'image' || asset.type === 'canvas') {
      asset.thumbnailPath = this.planAndScheduleImageThumbnail(posix)
    }
    asset.updatedAt = nowIso()
    this.writeAsset(asset)
    autosaveRepository.discard(root, { kind: 'asset', id: asset.id })
    return asset
  }

  /**
   * 将外部生成的文件写入工程：默认视频/语音/3D/图片 → Cache/{Videos|Voices|Models|Images}，其它 → Assets/。
   * 实际落盘在 `Assets/`（且不在缓存根下）才写 `.asset.json` 登记进库；其它目录只落盘、
   * 返回内存 AssetInfo（库外落盘的文件素材库扫不到，登记了也只会在重启后消失）。
   */
  attachExternalGeneratedFile(params: {
    type: AssetType
    sourceFilePath: string
    name: string
    prompt?: string
    /** 主落盘目录（相对工程根） */
    outputDir?: string
  }): AssetInfo {
    const root = this.getRoot()
    const ext = extname(params.sourceFilePath) || (params.type === 'video' ? '.mp4' : '.png')
    const cacheRoot = this.config?.cacheOutputDir
    const mediaKind =
      params.type === 'video'
        ? 'video'
        : params.type === 'voice'
          ? 'voice'
          : params.type === 'model'
            ? 'model'
            : params.type === 'image'
              ? 'image'
              : null
    const fallback = mediaKind
      ? resolveMediaOutputDir({ cacheOutputDir: cacheRoot, kind: mediaKind })
      : 'Assets'
    const preferred = mediaKind
      ? resolveMediaOutputDir({
          mediaOutputDir: params.outputDir,
          cacheOutputDir: cacheRoot,
          kind: mediaKind
        })
      : normalizeProjectRelativeDir(params.outputDir) || 'Assets'
    // 与 saveGraphRunMedia 同一口径：按实际写入目录判定是否入库；媒体类型禁止落到工程根
    const { dirAbs, dirRel } = resolveMediaDestDirAbs(root, preferred, fallback)
    const register = shouldRegisterOutputInAssetLibrary(dirRel, cacheRoot)
    if (register) {
      ensureAssetRelativeFolderChain(root, dirRel)
    }

    const fileName = uniqueFileName(dirAbs, `${normalizePathSegment(params.name)}${ext}`)
    const destAbs = join(dirAbs, fileName)
    copyFileSync(params.sourceFilePath, destAbs)
    const relativePath = toPosix(relative(root, destAbs))
    if (!register) {
      const ts = nowIso()
      return {
        id: randomUUID(),
        type: params.type,
        name: params.name,
        relativePath,
        folderId: null,
        prompt: params.prompt,
        version: 1,
        createdAt: ts,
        updatedAt: ts
      }
    }
    return this.registerExistingMediaAsAsset({
      relativePath,
      type: params.type,
      name: params.name,
      prompt: params.prompt
    })
  }

  getDefaultProjectParent(): string {
    const settings = settingsService.get()
    if (settings.defaultProjectPath && existsSync(settings.defaultProjectPath)) {
      return settings.defaultProjectPath
    }
    return app.getPath('documents')
  }
}

function assetTypeFromMime(mime: string): AssetType | null {
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'voice'
  return null
}

export const projectService = new ProjectService()
