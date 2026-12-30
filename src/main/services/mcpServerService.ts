import { linkedBuild, buildInput } from '@shared/gameAssets/build/node'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  appendFileSync,
  renameSync,
  writeFileSync,
  rmSync
} from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { app, ipcMain } from 'electron'
import { AsyncSemaphore } from '@shared/asyncSemaphore'
import {
  economyModelPatch,
  linkedMechanics,
  mechanicsInput,
  readEconomyModelJson
} from '@shared/gameAssets/economy/node'
import { linkedNumerical, numericalInput } from '@shared/gameAssets/simulation/node'
import { economyOperation, economyOperations } from '@shared/gameAssets/economy/operations'
import {
  readMxDiagramJson,
  mxDocumentPatch,
  resolveGameSimulationSettings
} from '@shared/gameAssets/gameSimulationSettings'
import {
  analyzeMxEconomyHealth,
  applyAllMxDiagnosticQuickFixes,
  applyTunableToDocClone,
  autoSolveMxCurveTarget,
  buildBitmapFontManifest,
  buildGameBundleManifest,
  buildGameDataTableBundle,
  buildGameplaySystemsBundle,
  buildGameShaderParticleBundle,
  buildSeamlessLoopBgmFfmpegArgs,
  buildSfxVariantFfmpegArgs,
  compilePlayableGameSandboxHtml,
  createEmptyMxDocument,
  createMxDocumentFromBuildingBlock,
  exportMxDiagramSvg,
  exportMxForecastCsv,
  exportMxGodotGd,
  exportMxRunCsv,
  exportMxToMermaid,
  exportMxUnityCs,
  generateEngineImporterScript,
  generateUnityMetaFile,
  insertMxBuildingBlockIntoDocument,
  lintMxDocumentTopology,
  MX_BUILDING_BLOCKS,
  MX_BUILDING_BLOCK_CATEGORIES,
  MX_BUILDING_BLOCK_DOMAINS,
  MX_BUILDING_BLOCK_SHELVES,
  parseMxDocumentJson,
  planIncrementalBundleSync,
  planSfxVariantMatrix,
  runMx2DParameterMatrix,
  runMxForecast,
  runMxGoalSeek,
  runMxParameterSweep,
  runMxSimulation,
  type GameBundleInputItem,
  type GameBundleTargetEngine,
  type GameDataTableInput,
  type GameParticlePresetId,
  type GameplaySystemsInput,
  type GameShaderPresetId,
  type MxDocument,
  type MxGoalSeekMetric,
  type MxTunableKind,
  type PlayableSandboxMode
} from '@shared/gameAssets'
import {
  BLENDER_MCP_PATH,
  blenderToolAccessOf,
  blenderToolDescriptors,
  blenderToolSpec
} from '@shared/blenderMcp'
import { createDraftAssetId, isDraftAssetId, type AssetInfo } from '@shared/domain'
import {
  denialReasonForTool,
  isCancelAnswer,
  isToolVisible,
  MCP_MODE_HEADER,
  MCP_RUN_ID_HEADER,
  MCP_WORKER_SLOT_HEADER,
  normalizeChatMode,
  toolAccessOf,
  type McpAccessView,
  type McpToolAccess
} from '@shared/mcpModeAccess'
import {
  clearActiveHarnessRunState,
  clearAllWorkerSlotHarnessRunStates,
  clearWorkerSlotHarnessRunState,
  resolveHarnessAwareAccessView,
  resolveHarnessRunForContext,
  setActiveHarnessRunState,
  setWorkerSlotHarnessRunState
} from '@shared/harnessActiveRunAccess'
import {
  createMcpProtocolHandler,
  type McpRequestContext,
  type McpToolCallOutcome,
  type McpToolImage
} from '@shared/mcpProtocol'
import {
  MCP_GRAPH_EDIT_SCOPE,
  applyGraphEditOps,
  getNodeCapability,
  getNodeType,
  introspectNodeType,
  listAddableNodeTypes,
  type GraphDocument,
  type GraphPlan,
  type McpGraphEditOp,
  contentEndSecOfTimeline,
  readScriptTimelineFromGenParams,
  withScriptTimeline,
  type GraphRunLogApiCall,
  type ScriptTimelineClip,
  type ScriptTimelineDocument,
  type ScriptTimelineTrackKind,
  type TimelineExportClip,
  type TimelineExportInput
} from '@shared/graph'
import { planTimelineRoughCut, type TimelineRoughCutWarning } from '@shared/graph/timelineCut'
import { sniffImageMimeFromBytes } from '@shared/media/imageMimeSniff'
import {
  applyTimelineEdits,
  type TimelineClipDraft,
  type TimelineClipPatch,
  type TimelineEditFailure,
  type TimelineEditOperation
} from '@shared/graph/timelineEdit'
import {
  SVG_ANIM_DURATION_MAX,
  SVG_ANIM_FRAMES_MAX,
  SVG_ANIM_FRAMES_MIN,
  SVG_ANIM_SIZE_MAX,
  SVG_RASTER_DEFAULT_FRAMES,
  SVG_RASTER_MAX_IMAGES
} from '@shared/graph/svgAnim'
import {
  DEFAULT_PREVIEW_FRAMES,
  MAX_PREVIEW_FRAMES,
  planPreviewTimestamps,
  type TimelinePreviewNote
} from '@shared/graph/timelinePreview'
import { buildSubtitleClipsFromTranscription } from '@shared/graph/timelineSubtitle'
import {
  IpcChannels,
  type AskUserAnswer,
  type ChatMode,
  type CreateFolderInput,
  type CreateProjectInput,
  type HarnessEvent,
  type McpGraphEditResultPayload,
  type McpGraphIconRefineResultPayload,
  type McpBlenderBridgeInfo,
  type McpBlenderRestartInput,
  type McpRenderJobKind,
  type McpRenderJobPayload,
  type McpRenderJobResultPayload,
  type McpRestartInput,
  type McpServerInfo,
  type McpTaskReportPayload,
  type OneSentenceGameCardInfo,
  type WriteAssetTextInput
} from '@shared/ipc'
import {
  appendMemorySection,
  memorySectionTitle,
  PROJECT_MEMORY_RELATIVE_PATH,
  PROJECT_MEMORY_WRITE_LIMIT,
  type ProjectMemorySectionId
} from '@shared/projectMemory'
import {
  deleteVoiceProfile,
  normalizeVoiceProfiles,
  serializeVoiceProfiles,
  upsertVoiceProfile,
  VOICE_PROFILES_RELATIVE_PATH,
  voiceProfilesToMarkdown,
  type VoiceProfile
} from '@shared/voiceProfiles'
import {
  MCP_ASSET_IMPORT_LIMIT,
  MCP_CREATABLE_ASSET_TYPES,
  assetImportActivityDetail,
  assetImportActivityTitle,
  isMcpCreatableAssetType,
  isProjectInternalPath,
  normalizeImportFilePaths,
  normalizeProjectRelativePath,
  normalizeStringList,
  projectGeneratedOutputImportError
} from '@shared/mcpAssetWrite'
import {
  getObjectStorageBucket,
  getObjectStoragePublicBaseUrl,
  pickActiveObjectStorage
} from '@shared/objectStorage'
import {
  type DecisionEvidenceItem,
  type GenerateDecisionsInput,
  type TranscribeAudioSegment
} from '@shared/modelProvider'
import { parseDecisionQuestions } from '@shared/decisionQuestion'
import { modelProviderFacade } from './modelProviders'
import {
  blenderAddonLink,
  blenderMcpEnabled,
  probeBlenderAddon,
  restartBlenderMcp,
  runBlenderTool,
  stopBlenderMcp
} from './blenderMcpService'
import {
  externalMcpUnusableReason,
  normalizeExternalMcpServer,
  externalMcpIdFromPath,
  namespaceExternalMcpTool,
  stripExternalMcpToolPrefix,
  type ExternalMcpServer
} from '@shared/externalMcp'
import {
  closeAllExternalMcpSessions,
  dropExternalMcpSession,
  getExternalMcpSession
} from './externalMcpClient'
import { mcpActivityService } from './mcpActivityService'
import { commitAiWorkflow } from './graphPlanService'
import { audioProviderUnavailableReason } from './audioProviderHealth'
import {
  createOneSentenceGame,
  detectOneSentenceGameAudio,
  type CreateOneSentenceGameDeps
} from './oneSentenceGameService'
import {
  GAME_SPEC_TOOL_INPUT_SCHEMA,
  type PartialGameSpecInput
} from '@shared/gameAssets/oneSentenceGameSpec'
import { extractWebArticleWithHeadlessBrowser } from './webArticleExtractService'
import { executeStudioWebFetch, executeStudioWebSearch } from './webSearchService'
import { fetchWebVideoClipsToImports } from './webVideoFetchService'
import { broadcastToAllWindows } from '../broadcast'
import { getMainWindowRef } from '../mainWindowRef'
import {
  compactImageBufferForAgentVision,
  hasBinarySignatureOrNullBytes,
  isSafePlainTextFilePath,
  sanitizeStructuredToolValue,
  VISION_HARD_MAX_RAW_BYTES
} from '../agent/piPayloadGuard'
import {
  fetchSkillCatalog,
  installSkillFromMarket,
  listInstalledWorkflowDetails,
  readInstalledWorkflowPlan,
  uninstallSkillFromMarket
} from './skillMarketService'
import {
  buildStudioNodeCapabilitiesBridge,
  discoverInstalledClaudeSkills
} from './claudeSkillRuntime'
import {
  inspectGitHubSkillSource,
  installGitHubSkills,
  listInstalledGitHubSkillRecords,
  searchOnlineSkills,
  uninstallSkillByName,
  type OnlineSkillSearchItem
} from './githubSkillInstaller'
import { projectService } from './projectService'
import { assetPackageService } from './assetPackageService'
import { uploadProjectMedia } from './objectStorageUploadService'
import { settingsService } from './settingsService'
import { updateService } from './updateService'
import { videoJobService } from './videoJobService'
import {
  getGamePlayJob,
  getGamePlayJobByProjectDir,
  listGamePlayJobs,
  prepareGamePlayProject,
  setGamePlayJobAsset,
  startGamePlayBuild
} from './gamePlayJobService'
import {
  findGamePlayAssetByProject,
  gamePlayAssetGenParams,
  gamePlayAssetName,
  type GamePlayJobSnapshot
} from '@shared/gamePlayJob'
import { defaultAssetName } from '@shared/domain'
import { exportScriptTimeline, renderTimelineFrames } from './timelineExportService'
import { findFfmpegBin } from './videoFrameService'
import { runFfmpeg } from './ffmpegRunner'
import {
  isScreenRecording,
  patchScreenRecordingHud,
  screenRecordingStatus,
  setScreenRecordFinishListener,
  startScreenRecording,
  stepScreenRecording,
  stopScreenRecording
} from './screenRecordService'
import {
  SCREEN_RECORD_LIMITS,
  type ScreenRecordCursor,
  type ScreenRecordFocus,
  type StepAlignment
} from '@shared/screenRecord'
import { composeTutorialVideo } from './tutorialComposeService'
import {
  clickTutorialUi,
  fillTutorialUi,
  queryGraphIsRunning,
  queryTutorialUiBounds
} from './tutorialUiService'
import { TUTORIAL_POST_DBLCLICK_FOCUS_IDS, TUTORIAL_UI_ID_HINT } from '@shared/tutorialUi'
import { readGitFileDiff, readGitStatus } from './gitService'
import { recognizeImageTextFromDataUrl } from './localOcrService'
import { yoloService } from '../yolo/yoloService'

/**
 * 本地 MCP 工具服务：在 127.0.0.1 上暴露一组工具端点，供 stdio MCP 桥
 * （scripts/mcp-bridge.mjs）转发外部 Agent（Claude Code / Codex 等）的调用。
 *
 * 端点约定：
 *   GET  /health          无需鉴权，仅供桥探测服务是否在线
 *   POST /mcp             streamable HTTP MCP 端点：单条 JSON-RPC（请求→200，
 *                         通知→202 空体）；其余路径一律 404
 *
 * 鉴权：除 /health 外均需 `Authorization: Bearer <token>`；token 与端口写入
 * <userData>/mcp.json，由**持有监听 socket 的主实例**在绑定成功后写（port 取 socket 实际端口、
 * pid 为该进程），应用退出时保留——外部客户端（scripts/mcp-bridge.mjs / HTTP 直连）只认这个文件，
 * 所以文件里的地址必须是既成事实，不能是"打算用的端口"。
 */

const MCP_DEFAULT_PORT = 43110
const MCP_PORT_RANGE = 10
const MCP_BODY_LIMIT = 8 * 1024 * 1024
/** 生成并发闸门：同步生成调用同时上限与排队上限（环境变量可覆盖） */
const MCP_GEN_LIMIT = Number(process.env.AIAE_MCP_GEN_LIMIT) || 3
/** 审计日志单文件上限（超过滚动为 .1） */
const MCP_AUDIT_MAX_BYTES = 5 * 1024 * 1024
/** 纳入并发闸门的工具（同步等待的耗时生成） */
const GATED_TOOLS = new Set(['task_run', 'decide', 'tutorial_compose'])

/**
 * 一次最多回给客户端几张视频帧。
 *
 * 帧是以 base64 内联进**单次响应**的，几 MB 的 data URL 会挤爆上下文；
 * 而且这些帧只是给 agent "看一眼"，不是交付物（要交付就走 `extract_video_frames` 落盘）。
 * 超出的部分丢弃并明确告知 —— 静默截断会让 agent 以为看到的就是全部。
 */
const VIDEO_FRAME_MAX_IMAGES = 6

/** 抽帧数量的上限（均匀抽帧会逐帧跑 ffmpeg，给太大等于让用户干等） */
const VIDEO_FRAME_EXTRACT_MAX = 24

async function collectTaskRunEconomyDiagnostics(
  assetId: string,
  requestedNodeIds: string[],
  relativePaths: string[]
): Promise<Array<Record<string, unknown>>> {
  const diagnostics: Array<Record<string, unknown>> = []
  const econTextPaths = relativePaths.filter((p) => /(?:^|[/\\])economy_.*\.txt$/i.test(p))
  for (const rel of econTextPaths) {
    try {
      const raw = await projectService.readProjectFile(rel)
      if (!raw) continue
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (parsed.kind !== 'machinations_economy_bundle' || !parsed.document) continue
      const doc = parseMxDocumentJson(parsed.document)
      const topo = Array.isArray(parsed.topologyWarnings)
        ? parsed.topologyWarnings
        : lintMxDocumentTopology(doc)
      const play = (parsed.play ?? {}) as Record<string, unknown>
      const health = (parsed.healthReport ?? analyzeMxEconomyHealth(doc)) as {
        score?: number
        grade?: string
        findings?: Array<Record<string, unknown>>
      }
      const starved = (health.findings ?? [])
        .filter((f) => f.kind === 'starved_converter')
        .map((f) => ({
          nodeId: f.nodeId,
          label: f.nodeLabel,
          blockedSteps: f.value,
          blockedRatioPercent: f.secondaryValue
        }))
      const idleNodes = (health.findings ?? [])
        .filter((f) => f.kind === 'idle_node')
        .map((f) => ({
          nodeId: f.nodeId,
          label: f.nodeLabel,
          constantValue: f.value
        }))
      diagnostics.push({
        relativePath: rel,
        title: doc.title,
        healthScore: health.score ?? null,
        healthGrade: health.grade ?? null,
        stepsRun: play.stepsRun ?? null,
        ended: play.ended ?? false,
        endReason: play.endReason ?? null,
        finalPools: play.final ?? {},
        starvedConverters: starved,
        idleNodes,
        topologyWarnings: topo
      })
    } catch {
      // ignore malformed bundle
    }
  }
  if (diagnostics.length > 0) return diagnostics

  try {
    const refreshed = isDraftAssetId(assetId)
      ? uiDraftCanvasCache.get(assetId)
      : safeListProjectAssets().find((item) => item.id === assetId)
    const gDoc = (refreshed?.genParams as Record<string, unknown> | undefined)?.graphJson as
      GraphDocument | undefined
    if (!gDoc || !Array.isArray(gDoc.nodes)) return diagnostics
    const econNodes = gDoc.nodes.filter(
      (n) =>
        n.typeId === 'game.economy' &&
        (requestedNodeIds.length === 0 || requestedNodeIds.includes(n.id))
    )
    for (const en of econNodes) {
      const rawDiag = readMxDiagramJson(en.params)
      if (!rawDiag) continue
      const doc = parseMxDocumentJson(rawDiag, en.params?.gameEconomyPreset, en.title)
      Object.assign(doc.settings, resolveGameSimulationSettings(en.params ?? {}, doc.settings))
      const sim = runMxSimulation(doc)
      const health = analyzeMxEconomyHealth(doc, sim)
      const topo = health.topologyWarnings ?? lintMxDocumentTopology(doc)
      diagnostics.push({
        nodeId: en.id,
        title: en.title ?? doc.title,
        report: en.params?.gameEconomyReport ?? '',
        healthScore: health.score,
        healthGrade: health.grade,
        stepsRun: sim.stepsRun,
        ended: sim.ended,
        endReason: sim.endReason ?? null,
        finalPools: sim.snapshots[sim.snapshots.length - 1] ?? {},
        starvedConverters: health.findings
          .filter((f) => f.kind === 'starved_converter')
          .map((f) => ({
            nodeId: f.nodeId,
            label: f.nodeLabel,
            blockedSteps: f.value,
            blockedRatioPercent: f.secondaryValue
          })),
        idleNodes: health.findings
          .filter((f) => f.kind === 'idle_node')
          .map((f) => ({
            nodeId: f.nodeId,
            label: f.nodeLabel,
            constantValue: f.value
          })),
        topologyWarnings: topo
      })
    }
  } catch {
    // ignore fallback diagnostic errors
  }
  return diagnostics
}

interface McpToolDef {
  name: string
  title: string
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
  }
  handler: (
    args: Record<string, unknown>,
    ctx: { signal?: AbortSignal }
  ) => Promise<unknown> | unknown
}

function readString(args: Record<string, unknown>, key: string): string {
  const value = args[key]
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`缺少必填字符串参数「${key}」`)
  }
  return value
}

function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key]
  return typeof value === 'string' && value.trim() ? value : undefined
}

/**
 * 执行旁路生成并登记为界面可见的「MCP 生成」活动：
 * 开始即广播 running，成功 / 失败广播终态（任务列表与执行日志同步展示）。
 * settle 在成功落盘后、终态广播前执行（如按 folderId 把资产搬移到资产库文件夹），
 * 保证活动里记录的相对路径是资产最终落盘路径，界面预览不会指向失效路径。
 * describe 可回报多件产物（relativePaths）：会话流按清单逐条出资产卡（导入等批量场景）。
 * detail 是运行中补充说明，供无 model 可展示的活动代替副标题（如导入的首个文件名）。
 */
async function runGenActivity<T>(
  tool: import('@shared/ipc').McpActivityTool,
  title: string,
  model: string | undefined,
  fn: () => Promise<T>,
  describe: (result: T) => {
    assetId?: string
    relativePath?: string
    /** 一次调用产出多件产物时的完整清单（relativePath 取首条，兼容单产物消费方） */
    relativePaths?: string[]
    /** 与主产物同批、折叠进同一张卡的附件（如世界随包返回的泼溅 / 全景） */
    relatedPaths?: string[]
  },
  settle?: (result: T) => void | Promise<void>,
  apiCall?: (result: T) => Omit<GraphRunLogApiCall, 'id' | 'ts'> | undefined,
  detail?: string
): Promise<T> {
  const activityId = mcpActivityService.begin({ tool, title, model, detail })
  try {
    const result = await fn()
    await settle?.(result)
    mcpActivityService.end(activityId, {
      ok: true,
      ...describe(result),
      apiCall: apiCall?.(result)
    })
    return result
  } catch (err) {
    mcpActivityService.end(activityId, {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    })
    throw err
  }
}

/**
 * 可玩 HTML cook 成功后登记 / 更新 gamePlay 资产。
 *
 * 为什么要建资产：工程与单文件都落在 `Games/**`，没有资产就等于「关掉这条对话
 * 就找不回这个游戏」。去重键是工程目录——对话里「再暗一点」会反复 build，每次都新建资产
 * 会把资产库刷爆，所以同一个工程只更新同一条资产的 genParams。
 */
export function ensureGamePlayAsset(input: {
  projectRelativeDir: string
  title?: string
  mode: string
  buildHtmlRelativePath: string
}): string {
  const genParams = gamePlayAssetGenParams({
    projectRelativeDir: input.projectRelativeDir,
    buildHtmlRelativePath: input.buildHtmlRelativePath,
    mode: input.mode === '2d' || input.mode === '3d' ? input.mode : 'auto'
  })
  const assets = projectService.listAssets()
  const existing = findGamePlayAssetByProject(assets, input.projectRelativeDir)
  if (existing) {
    const next = projectService.updateAsset({
      ...existing,
      genParams: { ...(existing.genParams ?? {}), ...genParams }
    })
    broadcastToAllWindows(IpcChannels.ASSET_UPDATED, next)
    return next.id
  }
  const jobId = input.projectRelativeDir.split('/').slice(-2)[0] ?? ''
  const asset = projectService.createAsset({
    type: 'gamePlay',
    name: gamePlayAssetName(
      input.title,
      jobId,
      defaultAssetName('gamePlay', settingsService.get().language)
    ),
    genParams
  })
  broadcastToAllWindows(IpcChannels.ASSET_UPDATED, asset)
  return asset.id
}

/** Shared by MCP and the game workspace. Only the requesting chat owns a card. */
export function startTrackedGamePlayBuild(input: {
  projectRelativeDir: string
  title?: string
  sessionId?: string
}): GamePlayJobSnapshot {
  assertProjectOpen()
  const { projectRelativeDir, title } = input
  const before = getGamePlayJobByProjectDir(projectRelativeDir)
  if (before?.status === 'building') return before
  const sessionId = input.sessionId?.trim()
  const activityId = sessionId
    ? mcpActivityService.begin({
        tool: 'gameplay_build',
        title: title || before?.title || projectRelativeDir.split('/').slice(-2)[0] || 'gamePlay',
        detail: 'npm install + node build.mjs…',
        sessionId
      })
    : undefined
  const failActivity = (error: unknown): void => {
    if (activityId)
      mcpActivityService.end(activityId, {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      })
  }
  try {
    return startGamePlayBuild({
      projectRelativeDir,
      title,
      onSettled: (job) => {
        if (job.status !== 'done' || !job.smoke?.ok || !job.buildHtmlRelativePath) {
          failActivity(job.error || 'build failed')
          return
        }
        try {
          const assetId = ensureGamePlayAsset({
            projectRelativeDir: job.projectRelativeDir,
            title: job.title,
            mode: job.mode,
            buildHtmlRelativePath: job.buildHtmlRelativePath
          })
          setGamePlayJobAsset(job.jobId, assetId)
          if (activityId)
            mcpActivityService.end(activityId, {
              ok: true,
              assetId,
              relativePaths: [job.buildHtmlRelativePath]
            })
        } catch (error) {
          failActivity(error)
          throw error
        }
      }
    })
  } catch (error) {
    failActivity(error)
    throw error
  }
}

const TOOL_DEFS: McpToolDef[] = [
  {
    name: 'app_status',
    title: '应用状态',
    description:
      '查询 AiArtEngine 应用状态：版本号、是否已打开工程、当前工程根目录 / 名称与资产数量。',
    inputSchema: { type: 'object', properties: {} },
    handler: () => {
      const open = projectService.isOpen()
      const state = projectService.getOpenProjectState()
      return {
        version: updateService.getCurrentVersion(),
        projectOpen: open,
        rootPath: open ? projectService.getRoot() : null,
        projectName: open ? (state?.config.name ?? null) : null,
        assetCount: open ? projectService.listAssets().length : 0
      }
    }
  },
  {
    name: 'project_list',
    title: '最近工程',
    description: '列出应用中记录的最近工程（project.json 的绝对路径列表）。',
    inputSchema: { type: 'object', properties: {} },
    handler: () => ({ projects: settingsService.getRecent() })
  },
  {
    name: 'project_open',
    title: '打开工程',
    description:
      '打开指定工程（project.json 的绝对路径）。注意：应用界面当前显示的工程不会自动切换，建议在界面中确认。',
    inputSchema: {
      type: 'object',
      properties: {
        projectJsonPath: { type: 'string', description: 'project.json 的绝对路径' }
      },
      required: ['projectJsonPath']
    },
    handler: async (args) => {
      const projectJsonPath = readString(args, 'projectJsonPath')
      const result = projectService.openProject(projectJsonPath)
      videoJobService.resumePending()
      return {
        rootPath: result.rootPath,
        projectName: result.config.name,
        assetCount: result.assets.length
      }
    }
  },
  {
    name: 'project_create',
    title: '新建工程',
    description: '在指定父目录下新建工程（会创建以工程名命名的目录与 project.json）。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '工程名称' },
        parentDir: { type: 'string', description: '父目录绝对路径' }
      },
      required: ['name', 'parentDir']
    },
    handler: async (args) => {
      const input: CreateProjectInput = {
        name: readString(args, 'name'),
        parentDir: readString(args, 'parentDir')
      }
      const result = projectService.createProject(input)
      return {
        projectJsonPath: join(result.rootPath, 'workspace.json'),
        rootPath: result.rootPath,
        projectName: result.config.name
      }
    }
  },
  {
    name: 'project_memory_read',
    title: '读取项目记忆',
    description:
      '读取当前工程的 Agent 记忆文件内容（跨会话沉淀的风格 / 机位 / 角色一致性 / 其它偏好）。返回原始 Markdown 文本与是否存在。',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      assertProjectOpen()
      const content = await projectService.readProjectFile(PROJECT_MEMORY_RELATIVE_PATH)
      return {
        exists: content !== null,
        path: PROJECT_MEMORY_RELATIVE_PATH,
        content
      }
    }
  },
  {
    name: 'project_memory_write',
    title: '写入项目记忆',
    description:
      '整体覆盖写入当前工程的 Agent 记忆文件（Markdown）。一般建议用 project_memory_append 增量沉淀，仅在需要整体整理 / 重建记忆时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        content: {
          type: 'string',
          description: '记忆文件完整 Markdown 内容（工程内 `.aiartengine/memory.md`）'
        }
      },
      required: ['content']
    },
    handler: async (args) => {
      assertProjectOpen()
      const content = String(args.content ?? '').trim()
      if (!content) throw new Error('记忆内容不能为空')
      if (content.length > PROJECT_MEMORY_WRITE_LIMIT) {
        throw new Error(`记忆内容超过上限 ${PROJECT_MEMORY_WRITE_LIMIT} 字符`)
      }
      const ok = await projectService.writeProjectFile({
        relativePath: PROJECT_MEMORY_RELATIVE_PATH,
        content
      })
      if (!ok) throw new Error('记忆文件写入失败（路径非法或工程未打开）')
      return { path: PROJECT_MEMORY_RELATIVE_PATH, updatedAt: new Date().toISOString() }
    }
  },
  {
    name: 'project_memory_append',
    title: '追加项目记忆',
    description:
      '向当前工程 Agent 记忆的指定分类追加一条偏好（风格 style / 机位 camera / 角色一致性 character / 其它 other）。' +
      'Agent 在创作中沉淀重要偏好时使用；跨会话随对话自动加载生效。',
    inputSchema: {
      type: 'object',
      properties: {
        section: {
          type: 'string',
          enum: ['style', 'camera', 'character', 'other'],
          description:
            '记忆分类：style（风格）/ camera（机位与镜头）/ character（角色一致性）/ other（其它）'
        },
        content: {
          type: 'string',
          description: '要追加的偏好描述（一句话）'
        }
      },
      required: ['content']
    },
    handler: async (args) => {
      assertProjectOpen()
      const sectionRaw = optionalString(args, 'section') ?? 'other'
      const validSections: string[] = ['style', 'camera', 'character', 'other']
      const section: ProjectMemorySectionId = validSections.includes(sectionRaw)
        ? (sectionRaw as ProjectMemorySectionId)
        : 'other'
      const entry = optionalString(args, 'content')
      if (!entry) throw new Error('缺少要追加的记忆内容')
      if (entry.length > 2000) throw new Error('单条记忆超过 2000 字符上限')
      const current = await projectService.readProjectFile(PROJECT_MEMORY_RELATIVE_PATH)
      const next = appendMemorySection(current ?? '', section, entry)
      if (next.length > PROJECT_MEMORY_WRITE_LIMIT) {
        throw new Error(`记忆文件超过上限 ${PROJECT_MEMORY_WRITE_LIMIT} 字符`)
      }
      const ok = await projectService.writeProjectFile({
        relativePath: PROJECT_MEMORY_RELATIVE_PATH,
        content: next
      })
      if (!ok) throw new Error('记忆文件写入失败（路径非法或工程未打开）')
      const title = memorySectionTitle(section)
      return { path: PROJECT_MEMORY_RELATIVE_PATH, section, sectionTitle: title, added: entry }
    }
  },
  {
    name: 'voice_profile_list',
    title: '角色音色档案',
    description:
      '列出当前工程的角色音色档案（角色 → 音色 id / 克隆参考音频），返回 Markdown 摘要与 JSON 明细。' +
      '配音节点按角色名（generateSpeechCharacter）自动取用档案音色，实现跨镜头一致配音。',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      assertProjectOpen()
      const profiles = await readVoiceProfiles()
      return {
        count: profiles.length,
        summary: voiceProfilesToMarkdown(profiles),
        profiles
      }
    }
  },
  {
    name: 'voice_profile_upsert',
    title: '新建 / 更新角色音色档案',
    description:
      '为角色建档或更新：character 必填；voice 为音色 id（MiniMax voice_id / 方舟 speaker_id，二选一与参考音频同有可）；' +
      'referenceAudio 为克隆参考音频（工程内相对路径或 http(s) URL，10-30s 人声）；description 为音色描述。' +
      '声音克隆成功后建议把新 speaker_id 回填到 voice。',
    inputSchema: {
      type: 'object',
      properties: {
        character: { type: 'string', description: '角色名（唯一键）' },
        voice: { type: 'string', description: '音色 id（可选）' },
        referenceAudio: { type: 'string', description: '克隆参考音频相对路径或 URL（可选）' },
        description: { type: 'string', description: '音色描述（可选）' }
      },
      required: ['character']
    },
    handler: async (args) => {
      assertProjectOpen()
      const character = optionalString(args, 'character')?.trim()
      if (!character) throw new Error('缺少角色名（character）')
      const profiles = await readVoiceProfiles()
      const next = upsertVoiceProfile(profiles, {
        character,
        voice: optionalString(args, 'voice'),
        referenceAudio: optionalString(args, 'referenceAudio'),
        description: optionalString(args, 'description')
      })
      await writeVoiceProfiles(next)
      const created = next.find((p) => p.character === character)
      return { character, profile: created }
    }
  },
  {
    name: 'voice_profile_delete',
    title: '删除角色音色档案',
    description: '删除指定角色的音色档案。',
    inputSchema: {
      type: 'object',
      properties: {
        character: { type: 'string', description: '角色名' }
      },
      required: ['character']
    },
    handler: async (args) => {
      assertProjectOpen()
      const character = optionalString(args, 'character')?.trim()
      if (!character) throw new Error('缺少角色名（character）')
      const profiles = await readVoiceProfiles()
      const next = deleteVoiceProfile(profiles, character)
      await writeVoiceProfiles(next)
      return { character, removed: next.length !== profiles.length }
    }
  },
  {
    name: 'asset_list',
    title: '资产列表',
    description: '列出当前工程全部资产（id、类型、名称、相对路径、所在文件夹）。',
    inputSchema: { type: 'object', properties: {} },
    handler: () => {
      assertProjectOpen()
      return {
        assets: projectService.listAssets().map((asset) => ({
          id: asset.id,
          type: asset.type,
          name: asset.name,
          folderId: asset.folderId ?? null,
          relativePath: asset.relativePath,
          updatedAt: asset.updatedAt
        }))
      }
    }
  },
  {
    name: 'asset_read_file',
    title: '读取工程文件',
    description:
      '按工程内相对路径读取文本文件（受限于工程根目录内）。可用于读取剧本、图文档 JSON 等资产内容。',
    inputSchema: {
      type: 'object',
      properties: {
        relativePath: { type: 'string', description: '工程内相对路径，如 Assets/xxx/graph.json' }
      },
      required: ['relativePath']
    },
    handler: async (args) => {
      assertProjectOpen()
      const relativePath = readString(args, 'relativePath')
      const content = await projectService.readProjectFile(relativePath)
      if (content === null) throw new Error(`文件不存在：${relativePath}`)
      return { relativePath, content }
    }
  },
  {
    name: 'asset_write_text',
    title: '写入文本资产',
    description:
      '把正文写回剧本（screenplay）资产的旁挂文本文件，应用界面会同步刷新。仅支持剧本资产。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string' },
        content: { type: 'string' }
      },
      required: ['assetId', 'content']
    },
    handler: (args) => {
      assertProjectOpen()
      const input: WriteAssetTextInput = {
        assetId: readString(args, 'assetId'),
        content: readString(args, 'content')
      }
      const updated = projectService.writeAssetText(input)
      broadcastToAllWindows(IpcChannels.ASSET_UPDATED, updated)
      return { id: updated.id, updatedAt: updated.updatedAt }
    }
  },
  {
    name: 'folder_create',
    title: '新建资产库文件夹',
    description:
      '在当前工程的资产库中新建文件夹，返回文件夹 id（可作为 asset_import / asset_create / generate_* 的 folderId）。应用的目录树会同步刷新。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '文件夹名称' },
        parentId: { type: 'string', description: '父文件夹 id（可选，缺省建在资产库根目录）' }
      },
      required: ['name']
    },
    handler: (args) => {
      assertProjectOpen()
      const input: CreateFolderInput = {
        name: readString(args, 'name'),
        parentId: optionalString(args, 'parentId') ?? null
      }
      const folder = projectService.createFolder(input)
      broadcastToAllWindows(IpcChannels.FOLDERS_UPDATED, null)
      return { folderId: folder.id, name: folder.name, parentId: folder.parentId ?? null }
    }
  },
  {
    name: 'folder_move',
    title: '移动文件夹',
    description:
      '把文件夹移动到另一父目录（省略/传 null newParentId 表示移到资产库根目录）。新父目录不能是 folderId 自身，也不能是其任意子孙——子目录里的资产会随父目录一起搬移，磁盘上的目录与子孙 .asset.json 的 relativePath 都会更新。同名冲突会自动追加 " 2" / " 3" 后缀。',
    inputSchema: {
      type: 'object',
      properties: {
        folderId: { type: 'string', description: '要移动的文件夹 id' },
        newParentId: {
          type: 'string',
          description: '目标父目录 id；省略/传 null 表示移到资产库根目录'
        }
      },
      required: ['folderId']
    },
    handler: async (args) => {
      assertProjectOpen()
      const folderId = readString(args, 'folderId')
      const newParentId = optionalString(args, 'newParentId') ?? null
      assertFolderExists(newParentId)
      const updated = await projectService.moveFolder(folderId, newParentId)
      // 搬移会同时改动子孙目录与其中资产的相对路径：广播目录变化让界面
      // 立刻重扫（与 folder_create 一致），否则旧位置的目录树节点会残留。
      broadcastToAllWindows(IpcChannels.FOLDERS_UPDATED, null)
      return {
        folderId: updated.id,
        name: updated.name,
        parentId: updated.parentId ?? null
      }
    }
  },
  {
    name: 'asset_create',
    title: '新建资产',
    description:
      '在资产库新建一个资产，返回资产 id，应用界面同步出现。支持类型：screenplay 剧本 / world 世界观 / beat 分镜 / subgraph 子图 / canvas 自由画布 / image 图片 / video 视频 / voice 声音 / motion2d 2D 动作。**可玩 HTML（gamePlay）不在其中**：游戏请直接走 gameplay_prepare_project → 写 src/** → gameplay_build，构建成功会自动登记资产，手工建空壳没有意义。',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', description: '资产类型（见工具描述白名单）' },
        name: { type: 'string', description: '资产名称（可选，缺省按类型自动命名）' },
        folderId: {
          type: 'string',
          description: '目标资产库文件夹 id（可选，缺省放资产库根目录）'
        },
        prompt: { type: 'string', description: '初始提示词 / 摘要（可选）' },
        notes: { type: 'string', description: '备注（可选）' }
      },
      required: ['type']
    },
    handler: (args) => {
      assertProjectOpen()
      const type = readString(args, 'type').trim()
      if (!isMcpCreatableAssetType(type)) {
        throw new Error(
          `不支持的资产类型：${type}（可选：${MCP_CREATABLE_ASSET_TYPES.join(' / ')}）`
        )
      }
      const folderId = optionalString(args, 'folderId') ?? null
      assertFolderExists(folderId)
      const asset = projectService.createAsset({
        type,
        name: optionalString(args, 'name'),
        folderId,
        prompt: optionalString(args, 'prompt'),
        notes: optionalString(args, 'notes')
      })
      if (asset.type === 'canvas' || asset.type === 'subgraph') notifyChatCanvasOperation()
      broadcastToAllWindows(IpcChannels.ASSET_UPDATED, asset)
      return {
        assetId: asset.id,
        type: asset.type,
        name: asset.name,
        folderId: asset.folderId ?? null
      }
    }
  },
  {
    name: 'asset_import',
    title: '导入素材',
    description:
      '把本机绝对路径上的媒体文件先收入工程的临时缓存 `Cache/imports/`（图片（含 PSD / SVG 矢量图）/ 视频 / 音频 / 3D 模型 / 剧本文本，按扩展名判定类型），不直接入库。导入结果以「素材导入」活动逐条回报工程内相对路径，对话流随即出产物卡并附带「保存到资产库」按钮——是否真正入 `Assets/<folder>/` 由用户在弹窗里挑文件夹、命名并点确认决定。只有用户点过保存的素材才会被资产库收录、并出现在 `asset_list` 等查询里。**只收编工程外的本机素材**：工程内任意路径（含 `Assets/`、`Cache/`、`Output/`）整单拒绝；生成产物要入库继续走对话产物卡上的「保存到资产库」。',
    inputSchema: {
      type: 'object',
      properties: {
        filePaths: {
          type: 'array',
          items: { type: 'string' },
          description: `本机绝对路径列表（最多 ${MCP_ASSET_IMPORT_LIMIT} 条）`
        }
      },
      required: ['filePaths']
    },
    handler: async (args) => {
      assertProjectOpen()
      const filePaths = normalizeImportFilePaths(args.filePaths)
      if (!filePaths.length) {
        throw new Error('缺少必填参数「filePaths」（非空的本机绝对路径字符串数组）')
      }
      if (filePaths.length > MCP_ASSET_IMPORT_LIMIT) {
        throw new Error(
          `单次最多导入 ${MCP_ASSET_IMPORT_LIMIT} 个文件（本次 ${filePaths.length} 个），请分批调用`
        )
      }
      // 工程内任意路径（含 Assets/、Cache/、Output/）一律拒。
      // 此前这条仅防「Cache/Output 反复入 Assets/ 造成重复资产」，现在目的更广：
      // 既然素材不再自动入库、Cache/imports/ 也是工程内路径，重新导入同一份已缓存的
      // 文件只会再造一份磁盘拷贝（且无法被 ChatPanel 旧的「保存到资产库」按钮命中）。
      const internalPaths = filePaths.filter((filePath) =>
        isProjectInternalPath(
          filePath,
          projectService.getRoot(),
          projectService.getConfig().cacheOutputDir
        )
      )
      if (internalPaths.length) {
        throw new Error(projectGeneratedOutputImportError(internalPaths))
      }
      // 登记为界面可见的 MCP 活动：导入此前只进资产库、不进会话流，Agent 导入的 SVG / 图片
      // 在对话里没有任何产物卡（文件确实进了工程，用户却以为这一步没发生）；现按导入结果
      // 逐条回报工程内相对路径，对话流随即出产物卡，并附带「保存到资产库」按钮让用户拍板。
      const result = await runGenActivity(
        'asset_import',
        assetImportActivityTitle(filePaths.length),
        undefined,
        async () => projectService.importExternalMaterials(filePaths),
        (r) => {
          const relativePaths = r.imported
            .map((item) => item.relativePath)
            .filter((path): path is string => !!path?.trim())
          return {
            relativePath: relativePaths[0],
            relativePaths
          }
        },
        undefined,
        undefined,
        assetImportActivityDetail(filePaths)
      )
      return {
        imported: result.imported.map((item) => ({
          relativePath: item.relativePath,
          basename: item.basename
        })),
        skipped: result.skipped
      }
    }
  },
  {
    name: 'web_search',
    title: '实时联网搜索',
    description:
      '按关键词实时检索公网最新资讯、模型/API 技术文档、游戏/影视/UI 设计参考资料或实体百科。优先使用「设置 → 联网搜索」中已启用且配有密钥的搜索服务商（Tavily / Brave / SerpAPI），未配置密钥时自动使用内置免密钥实时公网搜索兜底。',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: '搜索关键词（中英文均可，建议简短精准）'
        },
        topK: {
          type: 'number',
          description: '返回结果数量上限（默认 8，最大 15）'
        },
        recencyDays: {
          type: 'number',
          description: '可选：限定最近 N 天内的结果（部分服务商支持）'
        },
        language: {
          type: 'string',
          description: '可选：优先语言标签（如 zh-CN / en-US）'
        }
      },
      required: ['query']
    },
    handler: async (args) => {
      const query = readString(args, 'query')
      const topK = optionalNumber(args, 'topK')
      const recencyDays = optionalNumber(args, 'recencyDays')
      const language = optionalString(args, 'language')
      return executeStudioWebSearch({
        query,
        ...(topK !== undefined ? { topK } : {}),
        ...(recencyDays !== undefined ? { recencyDays } : {}),
        ...(language ? { language } : {})
      })
    }
  },
  {
    name: 'web_fetch',
    title: '读取网页正文',
    description:
      '读取指定公网 http/https 网页并提取为干净可读的 Markdown/纯文本正文（静态页面极速提取，动态 SPA 页面自动回退本地无头浏览器渲染）。如需同时把文章内配图下载到工程 Cache/imports/ 目录用于成片制作，请改用 `web_extract_article`。',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: '目标公网网页 URL（http:// 或 https://）'
        },
        maxChars: {
          type: 'number',
          description: '返回正文最大字符数（默认 16000，上限 48000）'
        }
      },
      required: ['url']
    },
    handler: async (args) => {
      const url = readString(args, 'url')
      const maxChars = optionalNumber(args, 'maxChars')
      return executeStudioWebFetch({
        url,
        ...(maxChars !== undefined ? { maxChars } : {})
      })
    }
  },
  {
    name: 'web_extract_article',
    title: '无头浏览器抓取技术文章图文',
    description:
      '在应用主进程内启动本地无头 Chromium 浏览器渲染指定网页 URL（支持掘金、知乎、微信公众号、CSDN、Medium、技术文档站及动态 SPA 页面），自动触发懒加载滚动，按阅读顺序提取文章标题、章节正文、代码块与原位配图上下文，并将文章内的架构图/流程图/代码截图/配图自动下载落盘到当前工程 `Cache/imports/` 目录下。返回结构化 `markdown`（内含 `@Cache/imports/...` 引用）与 `images` 列表（每项含 `relativePath`、`sectionHeading`、`caption`、`contextText`）。提取出的 `relativePath` 可直接作为画布节点的锁定图片素材（`typeId: "asset.image", locked: true, params: { sourceRelativePath: relativePath }`）连入 `output.timeline` 成片时间线，或作为 `asset.video` / `asset.image` 的 `firstFrameImageUrl` / `referenceImageUrls` 参考图生成短视频。',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: '目标网页或技术文章 URL（http:// 或 https://）'
        },
        maxImages: {
          type: 'number',
          description: '最多提取并下载到工程 Cache/imports/ 的文章配图数量（默认 8，上限 16）'
        },
        capturePageScreenshot: {
          type: 'boolean',
          description: '是否额外截取网页首屏高清快照存入 Cache/imports/（默认 false）'
        }
      },
      required: ['url']
    },
    handler: async (args) => {
      assertProjectOpen()
      const url = readString(args, 'url')
      const maxImages = optionalNumber(args, 'maxImages')
      const capturePageScreenshot =
        typeof args.capturePageScreenshot === 'boolean' ? args.capturePageScreenshot : undefined
      const extracted = await runGenActivity(
        'asset_import',
        `无头浏览器抓取文章图文：${url.slice(0, 60)}`,
        undefined,
        async () =>
          extractWebArticleWithHeadlessBrowser({
            url,
            ...(maxImages !== undefined ? { maxImages } : {}),
            ...(capturePageScreenshot !== undefined ? { capturePageScreenshot } : {})
          }),
        (res) => {
          const relativePaths = res.images
            .map((img) => img.relativePath)
            .filter((p): p is string => !!p?.trim())
          if (res.pageScreenshotRelativePath) {
            relativePaths.push(res.pageScreenshotRelativePath)
          }
          return {
            relativePath: relativePaths[0],
            relativePaths
          }
        },
        undefined,
        undefined,
        url
      )
      const imagePaths = extracted.images.map((img) => img.relativePath)
      const visualImages = readVisualCheckImagesForRelativePaths(imagePaths, 3)
      return {
        url: extracted.url,
        title: extracted.title,
        siteName: extracted.siteName,
        author: extracted.author,
        description: extracted.description,
        renderedByHeadlessBrowser: extracted.renderedByHeadlessBrowser,
        markdown: extracted.markdown,
        images: extracted.images,
        ...(extracted.pageScreenshotRelativePath
          ? { pageScreenshotRelativePath: extracted.pageScreenshotRelativePath }
          : {}),
        ...(visualImages.length > 0 ? { mcpImages: visualImages } : {})
      }
    }
  },
  {
    name: 'web_fetch_video',
    title: '按电影名或链接检索下载名场面视频素材',
    description:
      '根据电影名 / 小品名 / 角色名 / 台词梗关键词（`query`，如 `"让子弹飞 什么叫惊喜 原片"`、`"赵本山 改革春风吹满地 原片"`、`"三国演义 诸葛亮骂王朗 原片"`）自动去 B 站检索最匹配的高能原片名场面片段，或直接解析 B 站视频链接 / BV 号 / MP4 直链（`url`），将高清 MP4 视频流自动下载（并按 `startSec` / `maxDurationSec` 无损裁剪）落盘到当前工程 `Cache/imports/` 目录下。返回 `videos` 列表（每项含 `relativePath`、`title`、`bvid`、`durationSec`、`sourceUrl`）及搜索候选列表 `candidates`。下载得到的 `relativePath` 可直接传给 `transcribe_audio`（提取词级时间戳台词）、`detect_video_keyframes` / `grab_video_frames`（抓取夸张表情关键帧）、`analyze_video_beats` 以及 `timeline_edit`（按 `sourceOffsetSec` 切片拼装鬼畜魔性卡点成片时间线 `output.timeline`）。',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            '电影名、电视剧名、春晚小品名、角色名或名场面搜索关键词（如 "让子弹飞 敢杀我的马 原片"、"亮剑 李云龙 名场面"；与 url 二选一）'
        },
        url: {
          type: 'string',
          description:
            'B 站视频链接（https://www.bilibili.com/video/BV...）、裸 BV 号（如 BV1yt4y1Q7SS）或直链 MP4 URL（与 query 二选一）'
        },
        page: {
          type: 'number',
          description: 'B 站多 P 合集视频的分 P 序号（从 1 开始，可选）'
        },
        count: {
          type: 'number',
          description: '单次搜索下载的名场面视频片段数量（默认 1，上限 4）'
        },
        startSec: {
          type: 'number',
          description: '从原视频第几秒开始截取（默认 0）'
        },
        maxDurationSec: {
          type: 'number',
          description: '单条视频最大保留时长（秒，默认 240，上限 600；超出时自动无损裁剪）'
        },
        preferOriginalMaterial: {
          type: 'boolean',
          description:
            '按电影/小品名搜索时是否优先筛选无水印原片/名场面素材并过滤解说视频（默认 true）'
        }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const query = optionalString(args, 'query')
      const url = optionalString(args, 'url')
      if (!query && !url) {
        throw new Error('请至少提供 query（电影/名场面搜索词）或 url（B 站链接 / BV 号 / MP4 URL）')
      }
      const page = optionalNumber(args, 'page')
      const count = optionalNumber(args, 'count')
      const startSec = optionalNumber(args, 'startSec')
      const maxDurationSec = optionalNumber(args, 'maxDurationSec')
      const preferOriginalMaterial =
        typeof args.preferOriginalMaterial === 'boolean' ? args.preferOriginalMaterial : undefined
      const label = query || url || '视频素材'

      const fetched = await runGenActivity(
        'asset_import',
        `检索并下载影视名场面素材：${label.slice(0, 48)}`,
        undefined,
        async () =>
          fetchWebVideoClipsToImports({
            ...(query ? { query } : {}),
            ...(url ? { url } : {}),
            ...(page !== undefined ? { page } : {}),
            ...(count !== undefined ? { count } : {}),
            ...(startSec !== undefined ? { startSec } : {}),
            ...(maxDurationSec !== undefined ? { maxDurationSec } : {}),
            ...(preferOriginalMaterial !== undefined ? { preferOriginalMaterial } : {})
          }),
        (res) => {
          const relativePaths = res.videos
            .map((v) => v.relativePath)
            .filter((p): p is string => !!p?.trim())
          return {
            relativePath: relativePaths[0],
            relativePaths
          }
        },
        undefined,
        undefined,
        label
      )

      return {
        ...(fetched.query ? { query: fetched.query } : {}),
        videos: fetched.videos,
        candidates: fetched.candidates
      }
    }
  },
  {
    name: 'asset_rename',
    title: '重命名资产',
    description: '修改资产名称，应用界面同步刷新。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string' },
        name: { type: 'string', description: '新名称（空白字符会被裁剪）' }
      },
      required: ['assetId', 'name']
    },
    handler: (args) => {
      assertProjectOpen()
      const updated = projectService.renameAsset(
        readString(args, 'assetId'),
        readString(args, 'name')
      )
      broadcastToAllWindows(IpcChannels.ASSET_UPDATED, updated)
      return { assetId: updated.id, name: updated.name }
    }
  },
  {
    name: 'asset_move',
    title: '移动资产',
    description:
      '把资产移动到指定资产库文件夹（省略 folderId 表示移回资产库根目录）；媒体文件随目录一起搬移，返回搬移后的相对路径。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string' },
        folderId: { type: 'string', description: '目标文件夹 id；省略即移回资产库根目录' }
      },
      required: ['assetId']
    },
    handler: (args) => {
      assertProjectOpen()
      const asset = findAssetOrThrow(readString(args, 'assetId'))
      const folderId = optionalString(args, 'folderId') ?? null
      assertFolderExists(folderId)
      const updated = projectService.updateAsset({ ...asset, folderId })
      broadcastToAllWindows(IpcChannels.ASSET_UPDATED, updated)
      return {
        assetId: updated.id,
        folderId: updated.folderId ?? null,
        relativePath: updated.relativePath
      }
    }
  },
  {
    name: 'asset_delete',
    title: '删除资产',
    description:
      '从资产库移除资产（连同其元数据；源媒体文件保留在工程目录内）。默认拒绝删除仍被其他资产 / 节点引用的资产，确认影响后传 force=true 强制删除。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string' },
        force: { type: 'boolean', description: '被引用时是否强制删除（默认 false）' }
      },
      required: ['assetId']
    },
    handler: (args) => {
      assertProjectOpen()
      const assetId = readString(args, 'assetId')
      const asset = projectService.listAssets().find((item) => item.id === assetId)
      if (!asset) return { assetId, deleted: false, reason: '资产不存在（可能已被删除）' }
      const { hits } = projectService.findAssetReferences([assetId])
      if (hits.length && args.force !== true) {
        const sites = hits
          .slice(0, 5)
          .map((hit) => hit.site.assetName)
          .join('、')
        throw new Error(
          `资产「${asset.name}」被 ${hits.length} 处引用（${sites}），确认无影响后传 force=true 强制删除`
        )
      }
      projectService.deleteAsset(assetId)
      // 同时携带 id 与目标路径：订阅方可按 id 关编辑器、按 path 让对话产物卡
      // 上的「已保存」状态回退（见 shared/ipc.ts ASSET_REMOVED）。
      broadcastToAllWindows(IpcChannels.ASSET_REMOVED, {
        id: assetId,
        path: asset.relativePath
      })
      return { assetId, name: asset.name, deleted: true, referencedBy: hits.length }
    }
  },
  {
    name: 'transcribe_audio',
    title: '转写音频 / 视频',
    description:
      '把工程内的音频 / 视频文件转写成带时间戳的分段文本（台词表 / 字幕底稿），返回 segments（startSec / endSec / text）与整段文本。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '音频 / 视频资产 id（与 relativePath 二选一）' },
        relativePath: { type: 'string', description: '工程内相对路径（与 assetId 二选一）' },
        language: { type: 'string', description: '音频语言代码（如 zh / en），可提升准确率' },
        prompt: { type: 'string', description: '提示词：纠正专有名词识别（可选）' },
        model: { type: 'string', description: '转写模型 id（可选，缺省由适配器决定）' }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const { relativePath } = resolveProjectRelativePath(args, '音频 / 视频')
      const result = await modelProviderFacade.transcribeAudio({
        relativePath,
        language: optionalString(args, 'language'),
        prompt: optionalString(args, 'prompt'),
        model: optionalString(args, 'model'),
        wordTimestamps: args.wordTimestamps !== false
      })
      return {
        relativePath,
        model: result.model,
        language: result.language ?? null,
        text: result.text ?? null,
        segments: result.segments
      }
    }
  },
  {
    name: 'audio_separate',
    title: '人声 / 伴奏分离',
    description:
      '对工程内的音频做音源分离，产出人声与伴奏两条音轨（落工程 Cache/Separated/，不登记进资产库），返回两条相对路径。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '声音资产 id（与 relativePath 二选一）' },
        relativePath: { type: 'string', description: '工程内相对路径（与 assetId 二选一）' }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const { relativePath } = resolveProjectRelativePath(args, '音频')
      return projectService.separateAudio(relativePath)
    }
  },
  {
    name: 'storage_upload',
    title: '上传素材到对象存储',
    description:
      '把工程内的媒体文件上传到已配置的对象存储，返回可分享的公网 / 预签名 URL（用于交付、外部评审）。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '要上传的资产 id（与 relativePath 二选一）' },
        relativePath: { type: 'string', description: '工程内相对路径（与 assetId 二选一）' }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const { relativePath } = resolveProjectRelativePath(args, '媒体')
      const uploaded = await uploadProjectMedia(relativePath)
      return {
        relativePath,
        url: uploaded.url,
        objectKey: uploaded.objectKey ?? null,
        bytes: uploaded.bytes ?? null,
        sourceLabel: uploaded.sourceLabel ?? null
      }
    }
  },
  {
    name: 'asset_package_export',
    title: '导出资产包',
    description:
      '把指定资产 / 文件夹（可选带依赖与生成缓存）打包成 .aipackage 交付包。必须给绝对路径 targetPath，不走「另存为」对话框。',
    inputSchema: {
      type: 'object',
      properties: {
        targetPath: { type: 'string', description: '输出绝对路径（缺扩展名时自动补 .aipackage）' },
        assetIds: {
          type: 'array',
          items: { type: 'string' },
          description: '要打包的资产 id（与 folderIds 至少给一个）'
        },
        folderIds: {
          type: 'array',
          items: { type: 'string' },
          description: '要打包的资产库文件夹 id（含子文件夹）'
        },
        includeDependencies: { type: 'boolean', description: '是否收集依赖资产（默认 true）' },
        includeGeneratedOutputs: {
          type: 'boolean',
          description: '是否一并打包生成缓存（默认 false）'
        }
      },
      required: ['targetPath']
    },
    handler: async (args) => {
      assertProjectOpen()
      const assetIds = normalizeStringList(args.assetIds)
      const folderIds = normalizeStringList(args.folderIds)
      if (!assetIds.length && !folderIds.length) {
        throw new Error('请至少提供 assetIds 或 folderIds 之一（先建好文件夹本身不算内容）')
      }
      for (const id of assetIds) findAssetOrThrow(id)
      for (const id of folderIds) assertFolderExists(id)
      return assetPackageService.exportPackage({
        assetIds,
        folderIds,
        includeDependencies: args.includeDependencies !== false,
        includeGeneratedOutputs: args.includeGeneratedOutputs === true,
        targetPath: readString(args, 'targetPath').trim()
      })
    }
  },
  {
    name: 'asset_package_import',
    title: '导入资产包',
    description:
      '把 .aipackage 交付包导入当前工程（可按 guid 选子集、可选是否带依赖），返回逐条 导入 / 复用 / 重映射 报告，界面素材库同步刷新。',
    inputSchema: {
      type: 'object',
      properties: {
        packPath: { type: 'string', description: '资产包绝对路径（必须提供，不弹「打开」对话框）' },
        destinationFolderId: { type: 'string', description: '导入到指定资产库文件夹（可选）' },
        selectedGuids: {
          type: 'array',
          items: { type: 'string' },
          description: '仅导入这些 guid（省略 = 包内全部；会自动补齐祖先文件夹）'
        },
        includeDependencies: { type: 'boolean', description: '是否一并导入依赖（默认 true）' }
      },
      required: ['packPath']
    },
    handler: async (args) => {
      assertProjectOpen()
      const destinationFolderId = optionalString(args, 'destinationFolderId') ?? null
      assertFolderExists(destinationFolderId)
      const selectedGuids = normalizeStringList(args.selectedGuids)
      const result = await assetPackageService.importPackage({
        packPath: readString(args, 'packPath').trim(),
        destinationFolderId,
        selectedGuids: selectedGuids.length ? selectedGuids : undefined,
        includeDependencies: args.includeDependencies !== false
      })
      if (result.importedAssets || result.importedFolders) {
        broadcastToAllWindows(IpcChannels.FOLDERS_UPDATED, null)
      }
      return {
        importedAssets: result.importedAssets,
        importedFolders: result.importedFolders,
        reusedFolders: result.reusedFolders,
        reused: result.reused,
        remapped: result.remapped,
        restoredGenerated: result.restoredGenerated,
        items: result.items.slice(0, 50)
      }
    }
  },
  {
    name: 'stage2d_spine_export',
    title: '导出 Spine 骨架包',
    description:
      '把宿主资产图里 stage.2d「2D 舞台」节点的骨骼装配导出成 Spine 可用的骨架包：挂到关节的部件按放置计划裁成独立透明 PNG 页，加 skeleton.json 与 .atlas，落 Assets/2D/Spine/<包名>/。图编辑器正在界面中打开时会被拒绝（编辑器里可能有未落盘的装配 / 摆姿，导出的会是旧状态）。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '宿主资产 id（含 stage.2d 节点的图）' },
        nodeId: { type: 'string', description: '指定 2D 舞台节点 id（图里有多个时必须指定）' },
        baseName: { type: 'string', description: '骨架包名（默认 skeleton）' }
      },
      required: ['assetId']
    },
    handler: async (args) => {
      assertProjectOpen()
      const assetId = readString(args, 'assetId').trim()
      findAssetOrThrow(assetId)
      const nodeId = optionalString(args, 'nodeId')?.trim()
      const baseName = optionalString(args, 'baseName')?.trim()
      return runRenderJob('stage2d-spine-export', {
        assetId,
        ...(nodeId ? { nodeId } : {}),
        ...(baseName ? { baseName } : {})
      })
    }
  },
  {
    name: 'asset_qc',
    title: '资产规范质检',
    description:
      '对图片资产做「能不能直接进引擎」的本地像素体检（不耗模型、不写盘、不改资产）：抠图漏底（主体内部透明孔洞）、边缘白边 / 光晕残留（半透明过渡像素偏亮或偏暗，量化指标 lumaDelta）、半透明碎屑、主体贴边可能已被裁切、空图、尺寸超 8192、命名规范（默认不查，naming=true 才查）。一次最多 40 个资产。返回每个资产的问题码 + 证据数值（metrics / bounds / coverage），以及可自动返工的问题码清单——要真修请调 asset_qc_fix。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '单个体检的图片资产 id' },
        assetIds: {
          type: 'array',
          items: { type: 'string' },
          description: '批量体检的图片资产 id 列表（与 assetId 二选一，上限 40）'
        },
        naming: { type: 'boolean', description: '是否附带命名规范检查（默认 false）' }
      }
    },
    handler: (args) => runAssetQcTool(args, false)
  },
  {
    name: 'asset_qc_fix',
    title: '资产质检返工（去边缘污染）',
    description:
      '对图片资产执行安全返工：按反混合公式剔除半透明边缘里残留的背景色（白边 / 轮廓光晕），修完自动再体检一遍，返回值里给出修复前后对比（fixed.resolved / fixed.metrics）。只修「边缘白边」这一项安全缺陷，且产出**新资产**落 Assets/QC/<原名>/，不覆盖原件。抠图漏底（镂空可能是刻意设计）、主体贴边、命名只报告不自动改（改名请用 asset_rename）。一次最多 40 个资产。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '要返工的图片资产 id' },
        assetIds: {
          type: 'array',
          items: { type: 'string' },
          description: '批量返工的图片资产 id 列表（与 assetId 二选一，上限 40）'
        },
        naming: { type: 'boolean', description: '是否附带命名规范检查（默认 false）' }
      }
    },
    handler: (args) => runAssetQcTool(args, true)
  },
  {
    name: 'semantic_analyze_video',
    title: '视频逆向拆解',
    description:
      '对工程内视频资产或视频相对路径跑四轴逆向拆解分析（容器溯源 GB 45438/C2PA + 切镜与转场精修 + 11 类制作类型贝叶斯判定 + 多轨声音取证 + 分流复刻方案 + report.md），写入 Semantic/<id>/。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '视频资产 id（与 videoRelativePath 二选一）' },
        videoRelativePath: {
          type: 'string',
          description: '工程内视频相对路径（无资产记录时可直接传路径）'
        },
        transcribe: {
          type: 'boolean',
          description: '是否调转写模型拿话语证据（默认 true；失败降级并写入 notes）'
        }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const assetId = optionalString(args, 'assetId')
      const videoRelativePath = optionalString(args, 'videoRelativePath')
      if (!assetId && !videoRelativePath) {
        throw new Error('assetId or videoRelativePath is required')
      }
      if (assetId) {
        const asset = findAssetOrThrow(assetId)
        if (asset.type !== 'video') throw new Error('assetId must be a video asset')
      }
      const { semanticAnalyzeForGraph } = await import('./semanticTimeline/graphBridge')
      const result = await semanticAnalyzeForGraph({
        sourceAssetId: assetId,
        videoRelativePath,
        transcribe: args.transcribe !== false,
        separateAudio: true,
        detectEntities: true
      })
      const bd = result.timeline.breakdown
      return {
        timelineId: result.timeline.id,
        method: result.method,
        durationSec: result.timeline.evidence.mediaFacts.durationSec,
        fps: result.timeline.evidence.mediaFacts.fps,
        verdict: bd?.summary.verdict,
        confidence: bd?.summary.confidence,
        productionMix: bd?.summary.productionMix,
        reportRelativePath: bd?.summary.reportRelativePath,
        storyboardRelativePath: bd?.summary.storyboardRelativePath,
        shotCount: result.shots.length,
        unitCount: bd?.productionPlan.units.length ?? 0,
        localUnitCount: bd?.productionPlan.localUnits.length ?? 0,
        entityCount: result.timeline.entities.length,
        utteranceCount: result.utterances.length,
        notes: result.notes,
        shots: (result.timeline.shots ?? []).map((s) => ({
          id: s.id,
          start: s.range.start,
          end: s.range.end,
          productionLabel: s.base?.label,
          confidence: s.base?.confidence,
          executor: s.replication?.executor,
          unitId: s.replication?.unitId
        }))
      }
    }
  },
  {
    name: 'semantic_timeline_read',
    title: '读取语义拆解时间线',
    description:
      '读取 Semantic/<timelineId>/timeline.json 完整摘要：四轴拆解结论、11 类制作占比、分流复刻方案（G1/K1/S1/C1）、逐镜取证分类、台词与实体。',
    inputSchema: {
      type: 'object',
      properties: {
        timelineId: { type: 'string', description: '语义时间线 id（stl.…）' },
        assetId: {
          type: 'string',
          description: '或传视频资产 id（读其 semanticTimelineId）'
        }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const { loadSemanticTimeline } = await import('./semanticTimeline/SemanticTimelineService')
      const root = projectService.getRoot()
      let timelineId = optionalString(args, 'timelineId')
      if (!timelineId) {
        const assetId = optionalString(args, 'assetId')
        if (!assetId) throw new Error('timelineId or assetId required')
        const meta = findAssetOrThrow(assetId)
        timelineId = meta.semanticTimelineId
        if (!timelineId) {
          throw new Error('asset has no semanticTimelineId; run semantic_analyze_video first')
        }
      }
      const doc = loadSemanticTimeline(root, timelineId)
      if (!doc) throw new Error('semantic timeline not found')
      return {
        id: doc.id,
        schema: doc.schema,
        source: doc.source,
        breakdown: doc.breakdown
          ? {
              verdict: doc.breakdown.summary.verdict,
              confidence: doc.breakdown.summary.confidence,
              decidedBy: doc.breakdown.summary.decidedBy,
              productionMix: doc.breakdown.summary.productionMix,
              reportRelativePath: doc.breakdown.summary.reportRelativePath,
              storyboardRelativePath: doc.breakdown.summary.storyboardRelativePath,
              provenance: doc.breakdown.provenance,
              soundSources: doc.breakdown.audioAnalysis?.soundSources,
              openQuestions: doc.breakdown.wholeVideo?.openQuestions ?? [],
              productionPlan: {
                summaryZh: doc.breakdown.productionPlan.summaryZh,
                summaryEn: doc.breakdown.productionPlan.summaryEn,
                units: doc.breakdown.productionPlan.units,
                localUnits: doc.breakdown.productionPlan.localUnits,
                shootingSetups: doc.breakdown.productionPlan.shootingSetups,
                codeSpecs: doc.breakdown.productionPlan.codeSpecs,
                userAssetsNeeded: doc.breakdown.productionPlan.userAssetsNeeded
              }
            }
          : undefined,
        shotCount: doc.shots?.length ?? 0,
        unitCount: doc.breakdown?.productionPlan.units.length ?? 0,
        localUnitCount: doc.breakdown?.productionPlan.localUnits.length ?? 0,
        entityCount: doc.entities.length,
        shots: (doc.shots ?? []).map((s) => ({
          id: s.id,
          start: s.range.start,
          end: s.range.end,
          removed: s.removed ?? false,
          productionLabel: s.base?.label,
          confidence: s.base?.confidence,
          disputed: s.base?.disputed,
          evidence: s.base?.evidence,
          executor: s.replication?.executor,
          unitId: s.replication?.unitId,
          videoPrompt: s.replication?.videoPrompt,
          description: s.visual?.description
        })),
        dialogue: (doc.dialogue ?? []).map((d) => ({
          id: d.id,
          start: d.range.start,
          end: d.range.end,
          speaker: d.speaker,
          text: d.text
        })),
        entities: doc.entities.map((e) => ({
          id: e.id,
          kind: e.kind,
          name: e.name,
          appearances: e.appearances.length
        }))
      }
    }
  },
  {
    name: 'timeline_read',
    title: '读取成片时间线',
    description:
      '读画布资产（canvas 上的 output.timeline 节点）或剧本资产里的成片时间线：返回片段列表（轨道 / 起止秒 / 源内取段起点 / 字幕文本 / 音量 / 淡入淡出 / 转场 / 画中画位置）、时间线设置（导出画布、帧率、码率、字幕样式、混音增益、水印）与总时长。所有时间坐标都是秒。可用 track 只看某条轨（video / overlay / voice / subtitle / music / sfx），用 limit 限制返回片段数。当画布上已有 output.timeline 节点时，直接传画布 assetId（或 "current"）即可，严禁额外新建独立的 screenplay 资产。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: {
          type: 'string',
          description:
            '画布资产 id（传 "current" 自动取当前画布）或剧本资产 id；画布上有 output.timeline 节点时直接传画布 id'
        },
        nodeId: {
          type: 'string',
          description: '时间线节点 id（省略时自动定位画布上的 output.timeline 节点或默认时间线）'
        },
        track: {
          type: 'string',
          enum: ['video', 'overlay', 'voice', 'subtitle', 'music', 'sfx'],
          description: '只看某条轨'
        },
        limit: { type: 'number', description: '最多返回多少条片段（默认 200，上限 1000）' }
      },
      required: ['assetId']
    },
    handler: async (args) => {
      assertProjectOpen()
      const rawAssetId = optionalString(args, 'assetId')
      const rawNodeId = optionalString(args, 'nodeId')
      const { asset, nodeId, doc } = readTimelineDoc(rawAssetId, rawNodeId)
      const assetId = asset.id
      const track = optionalString(args, 'track')?.trim()
      const filtered = track ? doc.clips.filter((clip) => String(clip.track) === track) : doc.clips
      const limit = Math.min(1000, Math.max(1, Math.round(Number(args.limit) || 200)))
      const clips = filtered.slice(0, limit)
      const trackCounts: Record<string, number> = {}
      for (const clip of doc.clips) {
        trackCounts[clip.track] = (trackCounts[clip.track] ?? 0) + 1
      }
      return {
        assetId,
        assetName: asset.name,
        nodeId: nodeId ?? null,
        durationSec: contentEndSecOfTimeline(doc.clips),
        declaredDurationSec: doc.settings?.durationSec ?? null,
        clipCount: doc.clips.length,
        returnedClipCount: clips.length,
        truncated: filtered.length > clips.length,
        trackCounts,
        mutedTracks: doc.mutedTracks ?? [],
        settings: doc.settings ?? {},
        clips
      }
    }
  },
  {
    name: 'timeline_rough_cut',
    title: '智能粗剪（按转写挤掉静默）',
    description:
      '按配音转写把成片时间线里的静默挤掉：每句语音前后各留呼吸边距，净静默超过阈值的段落连同其它轨一起剪掉并整体前移（ripple），字幕 / 音乐 / 特效轨同步跟随；被切开的片段会按取段起点正确重算，转场与淡入淡出只保留在片段真正的首尾。只动配音轨覆盖的时间段，配音轨之外（空镜、纯音乐）一律不碰；某条配音片段一句语音都没匹配上时整段保留——宁可漏剪，不可误剪。默认 dry-run 只回计划摘要（beforeSec / afterSec / removedSec / cuts），apply=true 才写回画布或剧本资产。segments 请先用 transcribe_audio 转写配音资产后原样传入（源文件时间戳，会按片段 sourceOffsetSec 自动平移）。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: {
          type: 'string',
          description: '画布资产 id（支持 "current"）或剧本资产 id'
        },
        segments: {
          type: 'array',
          description: '配音转写分段（transcribe_audio 的 segments 原样传入）',
          items: {
            type: 'object',
            properties: {
              startSec: { type: 'number', description: '语音起始（源文件秒）' },
              endSec: { type: 'number', description: '语音结束（源文件秒）' },
              text: { type: 'string', description: '该句文本（本工具不读，仅便于原样透传）' }
            },
            required: ['startSec', 'endSec']
          }
        },
        nodeId: {
          type: 'string',
          description: '时间线节点 id（省略时自动定位画布上的 output.timeline 节点）'
        },
        paddingSec: { type: 'number', description: '每句语音前后保留的呼吸边距（秒，默认 0.2）' },
        minSilenceSec: { type: 'number', description: '净静默达到该时长才剪（秒，默认 0.8）' },
        apply: {
          type: 'boolean',
          description: '是否把计划写回时间线（默认 false，只回计划不落盘）'
        }
      },
      required: ['assetId', 'segments']
    },
    handler: async (args) => {
      assertProjectOpen()
      const rawAssetId = optionalString(args, 'assetId')
      const rawNodeId = optionalString(args, 'nodeId')
      const { asset, nodeId, doc } = readTimelineDoc(rawAssetId, rawNodeId)
      const assetId = asset.id
      if (!doc.clips.length) {
        throw new Error(`资产「${asset.name}」的时间线还没有任何片段（先铺素材上轨）`)
      }
      const segments = readSpeechSegments(args.segments)
      const paddingSec = Number(args.paddingSec)
      const minSilenceSec = Number(args.minSilenceSec)
      const plan = planTimelineRoughCut({
        clips: doc.clips,
        segments,
        options: {
          ...(Number.isFinite(paddingSec) ? { paddingSec } : {}),
          ...(Number.isFinite(minSilenceSec) ? { minSilenceSec } : {})
        }
      })
      const summary = {
        beforeSec: plan.beforeSec,
        afterSec: plan.afterSec,
        removedSec: plan.removedSec,
        speechSec: plan.speechSec,
        cutCount: plan.cuts.length,
        cuts: plan.cuts.slice(0, 50),
        cutsTruncated: plan.cuts.length > 50,
        splitCount: plan.splitCount,
        droppedCount: plan.droppedCount,
        warnings: plan.warnings.map(roughCutWarningText)
      }
      if (args.apply !== true || !plan.cuts.length) {
        return { applied: false, ...summary }
      }
      const nextDoc = { ...doc, clips: plan.clips }
      if (isDraftAssetId(assetId)) {
        const snapshot = getOrEnsureDraftCanvasSnapshot(assetId, {
          name: asset.name,
          type: asset.type
        })
        uiDraftCanvasCache.set(assetId, {
          ...snapshot,
          genParams: withScriptTimeline(snapshot.genParams, nextDoc, nodeId)
        })
      }
      await runRenderJob('timeline-document-apply', {
        assetId,
        ...(nodeId ? { nodeId } : {}),
        document: nextDoc
      })
      return { applied: true, ...summary }
    }
  },
  {
    name: 'timeline_export',
    title: '导出成片（ffmpeg）',
    description:
      '把画布资产（output.timeline 节点）或剧本资产的时间线合成 MP4：视频轨拼接 + 转场 + 画中画叠加 + 配音 / 音乐混音（含音量与淡入淡出）+ 字幕烧录 + 水印。需要系统可用 ffmpeg（设置页可一键安装）。无界面链路必须给绝对路径 targetPath（缺扩展名自动补 .mp4、自动建父目录）；界面上走「另存为」对话框。产物会登记为工程内的视频资产。耗时随总时长与分辨率增长，长片可能数分钟。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: {
          type: 'string',
          description: '画布资产 id（支持 "current"）或剧本资产 id'
        },
        nodeId: {
          type: 'string',
          description: '时间线节点 id（省略时自动定位画布上的 output.timeline 节点）'
        },
        targetPath: {
          type: 'string',
          description: '输出文件绝对路径（无界面链路必填，如 D:/out/final.mp4）'
        }
      },
      required: ['assetId']
    },
    handler: async (args) => {
      assertProjectOpen()
      const rawAssetId = optionalString(args, 'assetId')
      const rawNodeId = optionalString(args, 'nodeId')
      const { asset, doc } = readTimelineDoc(rawAssetId, rawNodeId)
      if (!doc.clips.length) {
        throw new Error(`资产「${asset.name}」的时间线还没有任何片段，无从导出`)
      }
      const targetPath = optionalString(args, 'targetPath')?.trim()
      const input = buildTimelineExportInput(doc, {
        defaultFileName: `${asset.name}.mp4`,
        ...(targetPath ? { targetPath } : {})
      })
      const durationSec = input.durationSec
      if (durationSec <= 0) throw new Error('时间线内容时长为 0，无从导出')
      const exported = await runGenActivity(
        'generate_video',
        asset.name || 'Timeline Export',
        'ffmpeg',
        async () => {
          const result = await exportScriptTimeline(input)
          if (!result.ok) {
            if (result.canceled) {
              throw new Error('导出已取消：无界面 / Agent 链路必须显式传绝对路径 targetPath')
            }
            throw new Error(result.error)
          }
          let relativePath: string | undefined
          if (result.filePath && projectService.isOpen()) {
            const rel = relative(resolve(projectService.getRoot()), resolve(result.filePath))
              .replace(/\\/g, '/')
              .trim()
            if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
              relativePath = rel
            }
          }
          if (!relativePath && result.assetId) {
            const created = projectService.listAssets().find((item) => item.id === result.assetId)
            if (created?.relativePath) {
              relativePath = created.relativePath.replace(/\\/g, '/')
            }
          }
          return {
            filePath: result.filePath,
            assetId: result.assetId ?? undefined,
            relativePath
          }
        },
        (res) => ({
          ...(res.assetId ? { assetId: res.assetId } : {}),
          ...(res.relativePath
            ? { relativePath: res.relativePath, relativePaths: [res.relativePath] }
            : {})
        })
      )
      return {
        ok: true,
        filePath: exported.filePath,
        ...(exported.relativePath ? { relativePath: exported.relativePath } : {}),
        assetId: exported.assetId ?? null,
        durationSec,
        clipCount: input.clips.length
      }
    }
  },
  {
    name: 'timeline_edit',
    title: '编辑成片时间线',
    description:
      '在当前画布资产（canvas 上的 output.timeline 节点）或剧本资产的时间线上增删改片段或一键套用成片模板（画布上已有 output.timeline 节点时，直接传画布 assetId 或 "current"，严禁为此额外调用 asset_create 新建独立的 screenplay 资产！），支持七类指令按 operations 顺序执行：add（铺素材上轨；每枚给 track 与 durationSec，assetId 会自动补媒体路径与标题，缺 startSec 时自动排到该轨轨尾、多枚依次紧接；若带 transitionType 会自动与前一片段重叠建立转场）/ update（按片段 id 改字段：特效 visualEffect / 滤镜 filterPreset / 12 项色彩调节 / 40 种转场 transitionType / 运镜 cameraMotion / 补间动效 tweenIn·Out·Loop / 关键帧 keyframes / 画面裁剪 cropX·Y·Width·Height / 变速 speed / 音量 / 淡入淡出 / 字幕文本 / 画中画位置；主视频轨片段改 transitionType 或 transitionInSec 时会自动与前一片段建立重叠并涟漪平移后续片段；传 null 表示清除该字段）/ batchUpdate（按 track 或 clipIds 批量更新片段属性，如全轨统一加滤镜、特效、调色或转场）/ applyTemplate（一键套用 12 套剪映风格成片模板 templateId，自动注入特效/滤镜/调色/运镜/转场/字幕预设；注意：鬼畜等精确拍点网格剪辑切勿调用 applyTemplate，否则模板转场重叠会破坏拍点网格）/ remove（按 id 删）/ subtitles（把 transcribe_audio 的分段铺成字幕，按配音片段的取段起点对齐；默认替换该配音区间上的旧字幕，mode=append 则只追加）/ syncCues（按字幕中的 @{tag} 锚点对齐音效与画中画）。还可传顶层 settings 修改导出画幅、帧率、字幕样式、混音闪避等全局设置。默认 apply=true 直接生效并实时同步打开的时间线编辑器与画布连线。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: {
          type: 'string',
          description:
            '画布资产 id（传 "current" 自动取当前画布）或剧本资产 id；画布上有 output.timeline 节点时直接传画布 id，切勿额外新建 screenplay 资产'
        },
        nodeId: {
          type: 'string',
          description: '时间线节点 id（省略时自动定位画布上的 output.timeline 节点或默认时间线）'
        },
        operations: {
          type: 'array',
          description: '按顺序执行的编辑指令（若仅修改顶层 settings 可传空数组）',
          items: {
            type: 'object',
            properties: {
              op: {
                type: 'string',
                enum: [
                  'add',
                  'update',
                  'batchUpdate',
                  'applyTemplate',
                  'remove',
                  'subtitles',
                  'syncCues'
                ],
                description:
                  '指令类型（syncCues：按字幕中的 @{tag}keyword@{/tag} 词级锚点自动对齐所有带 anchorCueTag 的画中画/音效/动态组件）'
              },
              clips: {
                type: 'array',
                description:
                  'add：要铺的片段。每项需含 track（video / overlay / voice / subtitle / music / sfx）与 durationSec，可用 assetId 或工程内相对路径 relativePath 指定媒体，startSec 缺省排到该轨轨尾；也支持 visualEffect / filterPreset / transitionType / cameraMotion / volume 等全部片段字段',
                items: { type: 'object' }
              },
              gapSec: {
                type: 'number',
                description: 'add：片段之间（以及与轨内既有内容之间）留的空隙秒数，默认 0'
              },
              clipId: { type: 'string', description: 'update：要改的片段 id' },
              track: {
                type: 'string',
                enum: ['video', 'overlay', 'voice', 'subtitle', 'music', 'sfx'],
                description:
                  'batchUpdate：要批量更新的目标轨道（省略且未传 clipIds 时对全部片段生效）'
              },
              templateId: {
                type: 'string',
                description:
                  'applyTemplate：成片模板 ID（guichu-madness 网络鬼畜电音[零转场重叠，自动轮换鬼畜抽搐/节拍镜像/四宫格/九宫格/彩虹蹦迪/红温核爆/灵魂出窍特效与电音音阶] / high-energy-beat / black-gold-cinema / cyber-neon-drama / fuji-vlog / hk-retro-memory / japanese-fresh-album / noir-documentary / vhs-retro-tape / anime-opening / peach-fashion-lookbook / dune-epic-trailer / vaporwave-party）'
              },
              patch: {
                type: 'object',
                description:
                  'update / batchUpdate：要改的字段（传 null 表示清除）。支持：' +
                  '【特效】visualEffect（none / guichu-pingpong 鬼畜正倒放高频抽搐 / beat-flip 节拍左右镜像翻转 / split-2h 左右镜像分身 / split-3v 三联分身 / split-4grid 四宫格分身 / split-9grid 九宫格全明星分身 / rainbow-rave 彩虹蹦迪色相旋转 / deep-fry 红温核爆 / rgb-glitch 故障色差 / bad-tv 信号干扰 / neon-edge / cyber-matrix / pixel-mosaic / camera-shake / earthquake / beat-pulse / soul-out 灵魂出窍重影 / strobe-flash 频闪卡点 / pendulum-swing / zoom-burst / dreamy-bloom / gold-sparkle / sunset-leak / neon-halo / blur-focus / tilt-shift / vhs-retro / old-film / dv-cam / posterize-pop / negative-invert 负片反转 / cinema-letterbox / bw-spotlight / thermal-vision / night-vision）、effectIntensity（0~100）；' +
                  '【滤镜】filterPreset（none / black-gold / teal-orange / cyberpunk / blade-runner / dune-sand / matrix-green / noir-bw / fuji-classic / kodak-portra / agfa-vista / polaroid-fade / hk-retro / vintage-sepia / cream-skin / peach-oolong / cold-porcelain / japanese-fresh / kamakura-sea / emerald-forest / sunset-glow / golden-autumn / nordic-cold / anime-vivid / morandi-gray / vaporwave）、filterIntensity（0~100）；' +
                  '【转场】transitionType（none / dissolve / fade / fadeout / fadein / flash / fadegrays / hblur / distance / smoothleft / smoothright / smoothup / smoothdown / slideleft / slideright / slideup / slidedown / wipeleft / wiperight / wipeup / wipedown / wipetl / wipetr / wipebl / wipebr / circleopen / circleclose / rectcrop / radial / zoomin / pixelize / horzopen / horzclose / vertopen / vertclose / hlslice / hrslice / vuslice / vdslice / squeezeh / squeezev / diagtl / diagbr）、transitionInSec、transitionOutSec；' +
                  '【12项色彩调节】brightness（-0.5~0.5）、contrast（0.5~2）、saturation（0~3）、vibrance（-100~100）、temperature（-100~100）、tint（-100~100）、highlights（-100~100）、shadows（-100~100）、sharpen（0~100）、vignette（0~100）、fade（0~100）、grain（0~100）；' +
                  '【运镜与动效】cameraMotion（none / ken-burns-in / ken-burns-out / pan-left / pan-right / pan-up / pan-down / drift-up-right / handheld-subtle）、tweenIn、tweenInDurationSec、tweenInEase、tweenOut、tweenOutDurationSec、tweenOutEase、tweenLoop、tweenLoopSpeedHz、tweenLoopIntensity、keyframes；' +
                  '【裁剪与几何】cropX（0~0.95）、cropY（0~0.95）、cropWidth（0.05~1）、cropHeight（0.05~1）、overlayX、overlayY、overlayWidth、overlayHeight、overlayRotation、opacity；' +
                  '【时间与音频字幕】startSec、durationSec、sourceOffsetSec、speed（0.25~4）、pitchSemitones（-12~+12 半音移调且保持片段时长不变，用于鬼畜阶梯爬音与人力VOCALOID旋律调音，如 [0, 2, 4, 7, 12]）、voiceEffect（人声变声特效：none / chipmunk 花栗鼠高频 / demon 恶魔深渊低沉 / robot 机械电音颤音 / echo 洗脑鬼畜回声 / megaphone 大喇叭失真 / autotune-chorus 鬼畜电音合唱）、freezeTailSec（0~30）、volume（0~1）、loop、lane、sfxPresetId、fadeInSec、fadeOutSec、text、rawCueText（支持 @{tag}关键词@{/tag} 与 || 分句）、words、title、textColor、fontSize、stickerId、stickerColor、subtitleKaraokeMode（none / karaoke-pill / karaoke-pop / karaoke-glow / word-solo）、subtitleHighlightColor、subtitleHighlightBgColor；' +
                  '【语义词锚点与可编程动态组件】anchorCueTag（绑定字幕 @{tag} 锚点实现零手调对口型触发）、anchorOffsetSec、anchorMatchDuration、widgetConfig（动态图表组件：kind=tier-board|ranking-list|vs-scoreboard|step-reveal|stat-callout，含 title/subtitle/theme/items）。'
              },
              clipIds: {
                type: 'array',
                items: { type: 'string' },
                description: 'remove / batchUpdate：目标片段 id 列表'
              },
              voiceClipId: {
                type: 'string',
                description: 'subtitles：配音轨片段 id（字幕按它的位置与取段起点对齐）'
              },
              segments: {
                type: 'array',
                description: 'subtitles：transcribe_audio 返回的分段原样传入（需要 text）',
                items: {
                  type: 'object',
                  properties: {
                    startSec: { type: 'number', description: '源文件时间戳（秒）' },
                    endSec: { type: 'number' },
                    text: { type: 'string' }
                  },
                  required: ['startSec', 'endSec', 'text']
                }
              },
              mode: {
                type: 'string',
                enum: ['replace', 'append'],
                description:
                  'subtitles：replace（默认，替换该配音区间上的旧字幕）或 append（直接追加）'
              }
            },
            required: ['op']
          }
        },
        settings: {
          type: 'object',
          description:
            '可选：合并更新成片时间线全局设置（exportWidth / exportHeight / exportFps / exportVideoBitrateKbps / scaleMode(contain|cover|blur) / subtitleFontSize / subtitleYOffset / subtitleColor / subtitleBorderColor / subtitleBorderWidth / subtitleBoxEnabled / subtitleBoxColor / subtitleBoxOpacity / subtitleMotion / mixMasterGain / mixBassGainDb / mixTrebleGainDb / mixCompression / mixAutoDucking / mixDuckingRatio / mixLoudnorm / watermarkEnabled / watermarkSrc / watermarkOpacity / watermarkScale / watermarkPosition）'
        },
        apply: {
          type: 'boolean',
          description:
            '是否写回时间线（默认 true 直接生效并同步打开的时间线编辑器；传 false 仅预演不落盘）'
        }
      },
      required: ['assetId', 'operations']
    },
    handler: async (args) => {
      assertProjectOpen()
      const rawAssetId = optionalString(args, 'assetId')
      const rawNodeId = optionalString(args, 'nodeId')
      const { asset, nodeId, doc } = readTimelineDoc(rawAssetId, rawNodeId)
      const assetId = asset.id
      const hasSettingsPatch = Boolean(
        args.settings && typeof args.settings === 'object' && !Array.isArray(args.settings)
      )
      const rows = readTimelineEditRows(args.operations, hasSettingsPatch)
      // 同一批编辑共用一份 id 工厂：新增片段与字幕片段不会撞名
      const makeClipId = mcpClipIdFactory()
      const operations = buildTimelineEditOperations(rows, doc, makeClipId)
      const result = applyTimelineEdits(doc, operations, { makeClipId })
      if (hasSettingsPatch) {
        result.document = {
          ...result.document,
          settings: {
            ...(result.document.settings ?? {}),
            ...(args.settings as Record<string, unknown>)
          }
        }
      }
      const beforeIds = new Set(doc.clips.map((clip) => clip.id))
      const afterIds = new Set(result.document.clips.map((clip) => clip.id))
      const summary = {
        assetId,
        assetName: asset.name,
        nodeId: nodeId ?? null,
        beforeClipCount: doc.clips.length,
        afterClipCount: result.document.clips.length,
        added: result.added,
        updated: result.updated,
        removed: result.removed,
        addedClipIds: result.document.clips
          .filter((clip) => !beforeIds.has(clip.id))
          .map((clip) => clip.id),
        removedClipIds: doc.clips.filter((clip) => !afterIds.has(clip.id)).map((clip) => clip.id),
        durationSec: contentEndSecOfTimeline(result.document.clips),
        failures: result.failures.map(timelineEditFailureText)
      }
      const changed = result.added + result.updated + result.removed > 0 || hasSettingsPatch
      if (args.apply === false || !changed) {
        return { applied: false, ...summary }
      }
      if (isDraftAssetId(assetId)) {
        const snapshot = getOrEnsureDraftCanvasSnapshot(assetId, {
          name: asset.name,
          type: asset.type
        })
        uiDraftCanvasCache.set(assetId, {
          ...snapshot,
          genParams: withScriptTimeline(snapshot.genParams, result.document, nodeId)
        })
      }
      await runRenderJob('timeline-document-apply', {
        assetId,
        ...(nodeId ? { nodeId } : {}),
        document: result.document
      })
      return { applied: true, ...summary }
    }
  },
  {
    name: 'timeline_preview',
    title: '看成片画面（抽帧）',
    description:
      '把画布资产（output.timeline 节点）或剧本资产的时间线渲染成几张静帧直接回给你看——与 timeline_export 走同一条 ffmpeg 滤镜图，转场 / 画中画 / 烧录字幕 / 水印都会出现在画面里，所以「预览看到的就是成片」。默认按成片时长均匀抽 3 帧（取每格中心，避开开头淡入与结尾淡出）；也可以用 atSec 定点检查某一刻（比如刚加的转场落在 12.5 秒）。每张图带自己的时间点，图随本次响应回给客户端：多模态客户端能直接看到画面，纯文本客户端只会看到时间点列表。需要系统可用 ffmpeg；时间点越靠后解码越久，抽几帧比导出一次便宜得多，但仍不是瞬时。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: {
          type: 'string',
          description: '画布资产 id（支持 "current"）或剧本资产 id'
        },
        nodeId: {
          type: 'string',
          description: '时间线节点 id（省略时自动定位画布上的 output.timeline 节点）'
        },
        count: {
          type: 'number',
          description: `均匀抽帧数（1~${MAX_PREVIEW_FRAMES}，默认 ${DEFAULT_PREVIEW_FRAMES}）；给了 atSec 时忽略`
        },
        atSec: {
          type: 'array',
          items: { type: 'number' },
          description: `指定抽帧时间点（秒，最多 ${MAX_PREVIEW_FRAMES} 个）：越界会夹到片内，重复的会合并`
        },
        width: { type: 'number', description: '预览帧宽（160~1280，默认 640）' }
      },
      required: ['assetId']
    },
    handler: async (args) => {
      assertProjectOpen()
      const rawAssetId = optionalString(args, 'assetId')
      const rawNodeId = optionalString(args, 'nodeId')
      const { asset, doc } = readTimelineDoc(rawAssetId, rawNodeId)
      const assetId = asset.id
      if (!doc.clips.length) {
        throw new Error(`资产「${asset.name}」的时间线还没有任何片段，没有可预览的画面`)
      }
      const input = buildTimelineExportInput(doc)
      const plan = planPreviewTimestamps({
        durationSec: input.durationSec,
        ...(args.count !== undefined ? { count: Number(args.count) } : {}),
        ...(Array.isArray(args.atSec) ? { atSec: args.atSec.map((sec) => Number(sec)) } : {})
      })
      if (!plan.timestamps.length) {
        const reason = plan.notes.map(previewNoteText).filter(Boolean).join('；')
        throw new Error(reason || '没有可抽帧的画面')
      }
      const width = Number(args.width)
      const result = await renderTimelineFrames(input, plan.timestamps, {
        ...(Number.isFinite(width) ? { width } : {})
      })
      if (!result.ok) throw new Error(result.error)
      return {
        ok: true,
        assetId,
        assetName: asset.name,
        durationSec: input.durationSec,
        frameWidth: result.width,
        frames: result.frames.map((frame) => ({
          timeSec: frame.timeSec,
          at: formatTimelineSec(frame.timeSec)
        })),
        notes: [
          ...plan.notes.map(previewNoteText).filter(Boolean),
          `${result.frames.length} 张画面已随本次响应回给客户端（纯文本客户端只能看到上面的时间点）`
        ],
        mcpImages: result.frames.map((frame) => frame.dataUrl)
      }
    }
  },
  {
    name: 'render_svg',
    title: '渲染 SVG 看画面',
    description:
      '把矢量源（内联 SVG 标记，或工程内的 .svg 文件）用应用自己的引擎栅格化成画面直接回给你看：静态 SVG 出一帧，带动画的按动效时间轴逐帧烘焙，画面随本次响应回给客户端。全程不需要浏览器——沙箱里禁止起本机浏览器（受限令牌下 Chromium 建不出自己的 IPC 管道，会崩在 0x80000003 并弹出系统模态框挡住用户），所以矢量 / HTML 产物的视觉自查请用这个工具，不要用 msedge / chrome 截图。默认只回前 ' +
      `${SVG_RASTER_MAX_IMAGES} 帧。不落盘、只回画面：要产出可入库的 PNG / GIF 请走图的 svg.gen → svg.anim 出图。仅在应用界面打开时可用。`,
    inputSchema: {
      type: 'object',
      properties: {
        svg: { type: 'string', description: '内联 SVG 标记（与 svgPath 二选一）' },
        svgPath: {
          type: 'string',
          description: '工程内相对路径的 .svg 文件（如 Assets/Vector/hero.svg；与 svg 二选一）'
        },
        frames: {
          type: 'number',
          description: `动画取样帧数（${SVG_ANIM_FRAMES_MIN}~${SVG_ANIM_FRAMES_MAX}，默认 ${SVG_RASTER_DEFAULT_FRAMES}）；SVG 里没有可求值动画时忽略，只出一帧`
        },
        durationSec: {
          type: 'number',
          description: `取样时长（秒，上限 ${SVG_ANIM_DURATION_MAX}）；缺省 0 = 自动探测 SVG 自身动画周期`
        },
        width: {
          type: 'number',
          description: `目标像素宽（上限 ${SVG_ANIM_SIZE_MAX}；缺省跟随 SVG 自身尺寸）`
        },
        height: {
          type: 'number',
          description: `目标像素高（上限 ${SVG_ANIM_SIZE_MAX}；缺省跟随 SVG 自身尺寸）`
        },
        background: {
          type: 'string',
          enum: ['', 'white', 'black'],
          description: '背景填充：白 / 黑 / 透明（缺省透明）'
        }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const svg = optionalString(args, 'svg')
      const svgPath = optionalString(args, 'svgPath')?.trim()
      const hasInline = Boolean(svg && svg.trim())
      if (hasInline === Boolean(svgPath)) {
        throw new Error('svg 与 svgPath 二选一：内联 SVG 标记，或工程内相对路径')
      }
      return runRenderJob('svg-raster', {
        ...(hasInline ? { svg } : {}),
        ...(svgPath ? { svgPath } : {}),
        ...(args.frames !== undefined ? { frames: args.frames } : {}),
        ...(args.durationSec !== undefined ? { durationSec: args.durationSec } : {}),
        ...(args.width !== undefined ? { width: args.width } : {}),
        ...(args.height !== undefined ? { height: args.height } : {}),
        ...(args.background !== undefined ? { background: args.background } : {})
      })
    }
  },
  {
    name: 'folder_list',
    title: '资产库文件夹',
    description:
      '列出当前工程的资产库文件夹（id / 名称 / 父级），asset_create / asset_import 等工具的 folderId 参数从这里取。',
    inputSchema: { type: 'object', properties: {} },
    handler: () => {
      assertProjectOpen()
      return {
        folders: projectService.listFolders().map((folder) => ({
          id: folder.id,
          name: folder.name,
          parentId: folder.parentId ?? null
        }))
      }
    }
  },
  {
    name: 'video_job_list',
    title: '视频任务列表',
    description: '列出异步视频生成任务（提交 / 轮询中的任务）及其状态。',
    inputSchema: { type: 'object', properties: {} },
    handler: () => ({ jobs: videoJobService.list() })
  },
  {
    name: 'video_job_get',
    title: '视频任务详情',
    description: '查询单个异步视频生成任务的状态与产出。',
    inputSchema: {
      type: 'object',
      properties: { localJobId: { type: 'string' } },
      required: ['localJobId']
    },
    handler: (args) => {
      const job = videoJobService.get(readString(args, 'localJobId'))
      if (!job) throw new Error('任务不存在')
      return job
    }
  },
  {
    name: 'gameplay_inspect',
    title: 'Game Studio · inspect & replay',
    description:
      'Observe a managed game in an isolated player. context returns the design, decisions, histories, versions and optional feedback screenshot. diff takes versionId. observe captures screen and state. play uses plan {seed,steps:[{code:"ArrowRight",frames:48}],assertions:[{path:"score",op:"gte",value:1}]} or feedbackId recording. test uses locked project checks and an independent seed. Returns image, actual state, input, errors, contacts and metrics. Never infer gameplay success from startup alone.',
    inputSchema: {
      type: 'object',
      properties: {
        projectRelativeDir: { type: 'string' },
        action: { type: 'string', enum: ['context', 'diff', 'observe', 'play', 'test'] },
        feedbackId: { type: 'string' },
        versionId: { type: 'string' },
        plan: { type: 'object', additionalProperties: true }
      },
      required: ['projectRelativeDir', 'action']
    },
    handler: async (args, ctx) => {
      assertProjectOpen()
      return (await import('./gameAgentService')).gameAgentInspect(args, ctx.signal)
    }
  },
  {
    name: 'gameplay_candidate',
    title: 'Game Studio · isolated iteration',
    description:
      'Stage a game fix without changing the live game. Start once with objective and optional additional fixed input and assertions. Reuse candidateId for read (path), patch (files with complete UTF-8 content or asset base64, paths relative to game), verify (build, run and check) and status. Correct failed attempts and verify again. The user alone accepts or discards a revision in Game Studio.',
    inputSchema: {
      type: 'object',
      properties: {
        projectRelativeDir: { type: 'string' },
        action: { type: 'string', enum: ['status', 'read', 'start', 'patch', 'verify'] },
        candidateId: { type: 'string' },
        objective: { type: 'string' },
        path: { type: 'string' },
        plan: { type: 'object', additionalProperties: true },
        files: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string' },
              content: { type: 'string' },
              base64: { type: 'string' },
              delete: { type: 'boolean' }
            },
            required: ['path']
          }
        }
      },
      required: ['projectRelativeDir', 'action']
    },
    handler: async (args, ctx) => {
      assertProjectOpen()
      return (await import('./gameAgentService')).gameAgentCandidate(args, ctx.signal)
    }
  },
  {
    name: 'gameplay_prepare_project',
    title: '准备可玩 HTML 工程',
    description:
      '为一句话小游戏落下宿主脚手架（纯 Node + esbuild 工程：package.json / build.mjs / index.template.html / src/core/{rng,palette,registry}.js / src/assets/** 骨架 / src/main.js 样例），返回 projectRelativeDir —— 之后用你自己的文件工具写 src/**（程序化生成几何 / 贴图 / 材质 / 音效 / 关卡），再调 gameplay_build。' +
      '传了 projectRelativeDir 则在既有工程上续写（保留你已写的代码）。**不要自己跑 npm 或 build.mjs**：cook 由宿主执行。' +
      '细节约定（资产层结构、硬规则、配方）见技能 gameplay-proc-assets。',
    inputSchema: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: ['2d', '3d', 'auto'],
          description:
            '2d = 只用 Canvas 2D；3d = three 依赖与 3D 样例；auto = 按玩法自选（脚手架按 2D 起）'
        },
        projectRelativeDir: {
          type: 'string',
          description: '可选：已有工程相对路径（如 Games/<id>/project），用于续写而不是新建'
        },
        title: { type: 'string', description: '游戏名（可选，用于资产命名与产物卡标题）' }
      }
    },
    handler: (args) => {
      assertProjectOpen()
      return prepareGamePlayProject({
        mode: optionalString(args, 'mode'),
        projectRelativeDir: optionalString(args, 'projectRelativeDir'),
        title: optionalString(args, 'title')
      })
    }
  },
  {
    name: 'gameplay_build',
    title: '构建可玩 HTML',
    description:
      '在后台 cook 一个可玩 HTML 工程：npm install + node build.mjs，把 src/main.js 打成单文件 dist/single.html。' +
      '立即返回 jobId，用 gameplay_job_status 轮询到 done 或 error。成功后可从对话卡片点击「试玩」在当前工程右侧运行游戏。' +
      '构建成功会在资产库登记 gamePlay 资产，同一工程重复构建只更新已有资产。' +
      '构建后在隐藏窗口试玩。若 smoke.ok === false，作业返回 error 并保留上一个成功版本。请根据 smoke.errors 修复 src/**，再用同一 projectRelativeDir 调用 gameplay_build 复测。',
    inputSchema: {
      type: 'object',
      properties: {
        projectRelativeDir: {
          type: 'string',
          description: '工程相对路径（gameplay_prepare_project 返回）'
        },
        title: { type: 'string', description: '游戏名（可选，用于资产命名与产物卡标题）' }
      },
      required: ['projectRelativeDir']
    },
    handler: (args) => {
      const title = optionalString(args, 'title')
      const snapshot = startTrackedGamePlayBuild({
        projectRelativeDir: readString(args, 'projectRelativeDir'),
        title,
        sessionId: currentMcpSessionId()
      })
      return { ...snapshot, title: snapshot.title ?? title ?? null }
    }
  },
  {
    name: 'gameplay_job_status',
    title: '可玩 HTML 作业状态',
    description:
      '查询可玩 HTML 作业状态（ready / building / done / error）、日志尾部、单文件产物路径与体积，以及**试玩门禁报告** `smoke`。' +
      'smoke 是隐藏窗口真跑几秒后的体检：status（pass / warn / fail）、ok、errors（未捕获异常 / 加载失败 / 渲染进程崩溃 / 黑屏 / 一帧都没渲染）、' +
      'warnings（画面静止等需人判断的情况）、metrics（采到的帧数 / 去重帧数 / 亮度区间）。**smoke.ok === false 时应按 errors 修代码并重新 build**，而不是直接交付。' +
      '不传 jobId 时列出当前工程的全部作业。构建失败时看 error 与 logs 定位（npm 缺失 / 语法错误 / 体积超限）。',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'gameplay_build 返回的 jobId；省略则列出全部作业' }
      }
    },
    handler: (args) => {
      const jobId = optionalString(args, 'jobId')
      if (!jobId) return { jobs: listGamePlayJobs() }
      const job = getGamePlayJob(jobId)
      if (!job) throw new Error('作业不存在，请检查当前工程与游戏作业 ID')
      return job
    }
  },
  {
    name: 'task_run',
    title: '运行画布节点 / 工作流',
    description:
      '在左侧画布上实时运行宿主画布或子图资产的节点（自动打开/聚焦画布，在画布节点上实时显示运行转圈、执行进度日志，生成完成后实时把预览画面/视频/音频/3D模型更新到节点上，同时在对话流弹出产物预览卡）。\n' +
      '- `assetId` 可选：省略或传 `"current"` 时自动使用最近一次 `graph_edit` 编辑的画布或工程内当前画布（若工程尚无画布会自动新建默认自由画布）；\n' +
      '- `nodeId` / `nodeIds` 可选：传入时只精准执行目标节点及其未就绪的上游依赖；省略时优先执行最近一次 `graph_edit` 创建/修改的节点（若无则执行整张图）；\n' +
      '- `wait` 默认 `true`：阻塞等待画布节点执行完成，并直接返回生成的工程相对路径 `relativePaths`、视觉预览图 `mcpImages`，以及 `game.economy` 节点的仿真遥测与静态拓扑检查 `economyDiagnostics`（无需再调 `task_status` 轮询）；若 `economyDiagnostics` 中存在 `topologyWarnings`、扣血反加血、核心转化器饥饿阻塞（`>=75%`）或终局条件异常，必须调用 `graph_edit` 修正图结构并重新 `task_run` 自愈，严禁把错误节点改名为“草稿（仿真待修正）”或在 `prompt` 写免责声明敷衍交付！\n' +
      '- 对 `asset.novel` / `novel.outline` / `asset.screenplay` 等文档节点：若已通过 `graph_edit` 将完整正文直接写入 `params.text`，节点会自动标记为完成并输出 `out` / `out-all`，**严禁**再对其调用 `task_run`（避免触发耗时的重复生成或让节点悬挂在运行中）；对话内调用 `task_run` 必须保持默认 `wait: true`，严禁传 `wait: false` 把未完成任务遗留到会话结束后。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: {
          type: 'string',
          description: '可选：宿主画布/子图资产 id（省略或传 "current" 自动取最近编辑或当前画布）'
        },
        nodeId: {
          type: 'string',
          description: '可选：指定要执行的单个画布节点 id（及其未就绪上游依赖）'
        },
        nodeIds: {
          type: 'array',
          items: { type: 'string' },
          description:
            '可选：指定要执行的画布节点 id 列表（省略时默认执行最近一次 graph_edit 修改的节点）'
        },
        wait: {
          type: 'boolean',
          description:
            '可选：是否等待画布节点执行完成并直接返回产物与视觉自检图（默认 true；传 false 则受理后立即返回 mcpTaskId）'
        }
      },
      required: []
    },
    handler: async (args, ctx) => {
      const asset = resolveOrEnsureCanvasAsset(optionalString(args, 'assetId'), {
        autoCreateCanvas: false
      })
      if (!asset && !projectService.isOpen()) {
        assertProjectOpen()
      }
      const graphJson = (asset?.genParams as Record<string, unknown> | undefined)?.graphJson as
        GraphDocument | undefined
      if (!asset || !graphJson || !Array.isArray(graphJson.nodes)) {
        throw new Error('资产不存在或不含图文档（请先通过 graph_edit 在画布中创建或修改节点）')
      }
      const assetId = asset.id
      const explicitNodeIds = [
        ...(optionalString(args, 'nodeId') ? [optionalString(args, 'nodeId')!.trim()] : []),
        ...readStringList(args, 'nodeIds')
      ].filter(Boolean)
      if (
        mcpCallContextStorage.getStore()?.canvasAgentRoot !== undefined &&
        !explicitNodeIds.length
      )
        throw new Error('Choose the canvas nodes to run')
      const requestedNodeIds = explicitNodeIds.length
        ? [...new Set(explicitNodeIds)]
        : lastMcpGraphEditTarget?.assetId === assetId && lastMcpGraphEditTarget.nodeIds.length
          ? [...lastMcpGraphEditTarget.nodeIds]
          : []
      const waitForCompletion = args.wait !== false
      const mcpTaskId = dispatchMcpCanvasRun(asset, requestedNodeIds)

      if (!waitForCompletion) {
        for (let i = 0; i < 20; i++) {
          await sleep(300)
          const report = pendingMcpTaskReports.get(mcpTaskId)
          if (report?.phase === 'accepted') {
            return {
              mcpTaskId,
              taskId: report.taskId ?? null,
              assetId,
              nodeIds: requestedNodeIds,
              state: 'running'
            }
          }
          if (report?.phase === 'finished') {
            if (report.status === 'error') {
              throw new Error(report.error ?? '画布节点执行失败')
            }
            const relativePaths = report.relativePaths ?? []
            const visualImages = readVisualCheckImagesForRelativePaths(relativePaths, 3)
            const economyDiagnostics = await collectTaskRunEconomyDiagnostics(
              assetId,
              requestedNodeIds,
              relativePaths
            )
            return {
              mcpTaskId,
              taskId: report.taskId ?? null,
              assetId,
              nodeIds: requestedNodeIds,
              phase: 'finished',
              state: report.status ?? 'done',
              status: report.status ?? 'done',
              relativePath: relativePaths[0] ?? null,
              relativePaths,
              ...(economyDiagnostics.length ? { economyDiagnostics } : {}),
              ...(visualImages.length ? { mcpImages: visualImages } : {})
            }
          }
          if (report?.phase === 'failed') {
            throw new Error(report.error ?? '任务受理失败')
          }
        }
        return {
          mcpTaskId,
          assetId,
          nodeIds: requestedNodeIds,
          state: 'dispatched',
          note: '界面未确认受理（可能界面非最新版本）；可稍后用 task_status 查询'
        }
      }

      // 进程内 Pi Agent 直连调用（pi-slot-*）不受 HTTP undici 300s headersTimeout 限制，允许长耗时视频/多节点批量作业完整等待（30 分钟）；
      // 外部 HTTP MCP 客户端仍保持 240s 单次阻塞窗口，低于 300s headersTimeout 以避免触发 fetch failed。
      const isInProcessPi = Boolean(
        mcpCallContextStorage.getStore()?.workerSlot?.startsWith('pi-slot-')
      )
      const maxWaitMs = isInProcessPi ? 30 * 60 * 1000 : 4 * 60 * 1000
      const startedWaitAt = Date.now()
      let acceptedSeen = false
      let lastTaskId: string | null = null
      while (Date.now() - startedWaitAt < maxWaitMs) {
        if (ctx?.signal?.aborted) {
          const existing = pendingMcpTaskReports.get(mcpTaskId)
          if (!existing || existing.phase === 'accepted') {
            const stoppedReport: McpTaskReportPayload = {
              ...existing,
              mcpTaskId,
              phase: 'finished',
              status: 'stopped',
              error: '调用已取消'
            }
            pendingMcpTaskReports.set(mcpTaskId, stoppedReport)
            settleMcpTaskActivity(stoppedReport)
            scheduleTaskReportCleanup(mcpTaskId)
          }
          throw new Error('调用已取消')
        }
        await sleep(300)
        const report = pendingMcpTaskReports.get(mcpTaskId)
        if (!report) {
          if (!acceptedSeen && Date.now() - startedWaitAt > 10_000) {
            return {
              mcpTaskId,
              assetId,
              nodeIds: requestedNodeIds,
              state: 'dispatched',
              note: '界面未确认受理；可稍后用 task_status 查询'
            }
          }
          continue
        }
        if (report.phase === 'accepted') {
          acceptedSeen = true
          if (report.taskId) lastTaskId = report.taskId
          continue
        }
        if (report.phase === 'failed') {
          throw new Error(report.error ?? '画布任务受理失败')
        }
        if (report.phase === 'finished') {
          if (report.status === 'error') {
            throw new Error(report.error ?? '画布节点执行失败')
          }
          const relativePaths = report.relativePaths ?? []
          const visualImages = readVisualCheckImagesForRelativePaths(relativePaths, 3)
          const economyDiagnostics = await collectTaskRunEconomyDiagnostics(
            assetId,
            requestedNodeIds,
            relativePaths
          )
          return {
            mcpTaskId,
            taskId: report.taskId ?? null,
            assetId,
            nodeIds: requestedNodeIds,
            phase: 'finished',
            state: report.status ?? 'done',
            status: report.status ?? 'done',
            relativePath: relativePaths[0] ?? null,
            relativePaths,
            ...(economyDiagnostics.length ? { economyDiagnostics } : {}),
            ...(visualImages.length ? { mcpImages: visualImages } : {})
          }
        }
      }
      detachedMcpTaskIds.add(mcpTaskId)
      return {
        mcpTaskId,
        taskId: lastTaskId,
        assetId,
        nodeIds: requestedNodeIds,
        phase: 'accepted',
        state: 'running',
        status: 'running',
        note: '画布节点仍在后台执行中；请调用 task_status({ mcpTaskId }) 查询结果，切勿重复调用 task_run'
      }
    }
  },
  {
    name: 'task_status',
    title: '任务状态',
    description:
      '查询 task_run 返回的 mcpTaskId 当前执行状态（running / done / error / stopped）。若仍在 running，可自动短轮询等待状态更新。',
    inputSchema: {
      type: 'object',
      properties: {
        mcpTaskId: { type: 'string' },
        waitMs: {
          type: 'integer',
          description: '可选：当任务仍在 running 时最多阻塞等待的毫秒数（0~60000）'
        }
      },
      required: ['mcpTaskId']
    },
    handler: async (args, ctx) => {
      const mcpTaskId = readString(args, 'mcpTaskId')
      let report = pendingMcpTaskReports.get(mcpTaskId)
      if (!report) throw new Error('未知任务 id（或尚未受理）')
      const isInProcessPi = Boolean(
        mcpCallContextStorage.getStore()?.workerSlot?.startsWith('pi-slot-')
      )
      const defaultWaitMs = isInProcessPi ? 12_000 : 0
      const rawWait = args.waitMs !== undefined ? Number(args.waitMs) : defaultWaitMs
      const maxPollMs = Number.isFinite(rawWait)
        ? Math.min(60_000, Math.max(0, Math.trunc(rawWait)))
        : defaultWaitMs
      const startedAt = Date.now()
      while (report && report.phase === 'accepted' && Date.now() - startedAt < maxPollMs) {
        if (ctx?.signal?.aborted) break
        await sleep(300)
        report = pendingMcpTaskReports.get(mcpTaskId)
      }
      if (!report) throw new Error('未知任务 id（或已清理）')
      if (
        report.phase === 'finished' &&
        Array.isArray(report.relativePaths) &&
        report.relativePaths.length
      ) {
        const visualImages = readVisualCheckImagesForRelativePaths(report.relativePaths, 3)
        if (visualImages.length) {
          return { ...report, mcpImages: visualImages }
        }
      }
      return report
    }
  },
  {
    name: 'ask_user',
    title: '询问用户',
    description:
      '当需要用户选择或确认时调用（例如：方案 A/B 决策、是否继续执行、参数偏好等）。会向用户弹出问题与选项列表并等待其选择；返回用户选中的选项文本。不要在无关紧要的问题上使用，尽量一次给出 2~6 个自包含的选项。',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: '向用户提出的问题（简明扼要）' },
        options: {
          type: 'array',
          items: { type: 'string' },
          description: '候选选项（2~6 项，每项应自包含、用户可直接理解）'
        },
        hint: { type: 'string', description: '可选的补充说明' }
      },
      required: ['question']
    },
    handler: async (args) => {
      const question = readString(args, 'question')
      const rawOptions = args['options']
      const options = Array.isArray(rawOptions)
        ? rawOptions
            .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
            .map((item) => item.trim())
            .slice(0, 6)
        : []
      const requestId = randomUUID()
      const runInfo = currentMcpRunInfo()
      pendingAskUserAnswers.delete(requestId)
      broadcastToAllWindows(IpcChannels.MCP_ASK_USER, {
        requestId,
        question,
        options: options.length >= 2 ? options : undefined,
        hint: optionalString(args, 'hint'),
        ...(runInfo.sessionId ? { sessionId: runInfo.sessionId } : {})
      })
      // 等待渲染层回传用户选择（默认 5 分钟超时，agent 内部卡住时避免永久挂起）
      for (let i = 0; i < 1000; i++) {
        await sleep(300)
        const answer = pendingAskUserAnswers.get(requestId)
        if (answer) {
          pendingAskUserAnswers.delete(requestId)
          if (
            runInfo.runId &&
            runInfo.mode === 'plan' &&
            !isCancelAnswer(answer.answer, answer.fromCustom === true)
          ) {
            confirmHarnessRunAccess(runInfo.runId)
          }
          return { answer: answer.answer, cancelled: answer.answer === null }
        }
      }
      pendingAskUserAnswers.delete(requestId)
      return { answer: null, cancelled: true, reason: 'timeout' }
    }
  },
  {
    name: 'graph_node_types',
    title: '节点类型清单',
    description:
      '列出能被 graph_edit 添加到宿主资产子图的节点类型（与 graph_edit 的 node_upsert 校验同一白名单，含游戏机制 `game.economy`、经济模型 `game.economyModel`、数值系统 `game.numerical` 与构筑系统 `game.build` / 创建小说 `asset.novel` / 游戏音频工坊 `game.audioDsp` / 影视制作工作台 / 2D 舞台 / 宫格切分 / 图标包等新节点）：typeId、名称、分类、端口（连线时 fromPort / toPort 用的 id）与可选默认参数。用于外部 Agent 自发现可建节点，避免用猜的 typeId 被 graph_edit 跳过。需要经济模型、资源循环或分层账本时查 `game.economyModel`。需要游戏机制或 Machinations 时查 `game.economy`（默认仅创建单个聚焦核心机制的 `game.economy` 节点，严禁默认创建全套复杂机制，仅在用户明确要求时才创建完整多图层机制或游戏策划案节点）；需要小说连载时查 `novel.outline` / `asset.novel`。需要影视 / 短剧 / 分镜创作时查 `film.workbench` 与 `film.shot`：`text.plain` → `film.workbench` 一站式完成分镜拆解、导演审核、角色/场景设定图与各镜头关键帧/视频拍摄（参数见 filmStoryboard / filmCast / filmRenderMode / filmWorkbenchRunMode）；需按镜展开节点链或单镜精修时用 `film.workbench` → `film.shot`（out→in，out-cast→in-cast，参数 filmShotRef）→ `asset.image`（out→in-text，out-refs→in-image）→ `asset.video`（out-motion→in-text）。需要 2D 帧动画 / GIF 动图时查 `anim.2d`：一张按行列分格的序列图（sprite sheet）从 in 端口接入，按 animRows / animCols 逐格切成帧 PNG；animGifFps（1–24，默认 0 = 只切帧）> 0 时额外经 out-gif 端口产出 GIF 动图并落盘为工程资产；动作预设与自定义描述见 animPresetId / animInstruction。只读操作，无需打开工程。需要 SVG 矢量图 / 矢量动画（不是位图）时查 `svg.gen` 与 `svg.anim`：`svg.gen` 用文本模型把描述画成 SVG 源码并落盘为工程 .svg 资产（in 接文本指令、in-image 接参考图照图生矢量，自带 SVG 系统提示词）；要帧序列 / GIF 就把它接到 `svg.anim` 的 in 端口（端口类型 svg）烘焙：含 SMIL 动效出多帧 PNG（out / out-all）+ GIF（out-gif），静态 SVG 只出 1 帧、不产 GIF（动效须写在 SVG 自身的 <animate> / <animateTransform> / <set> 里，CSS @keyframes 与 <animateMotion> 不参与求值）。关键参数：svgGenWidth / svgGenHeight（16–2048，默认 512）、svgGenBackground、svgFrames（2–60，默认 12）、svgDurationSec（0 = 自动探测动画周期，上限 30 秒），用 includeParams 查询。',
    inputSchema: {
      type: 'object',
      properties: {
        typeId: { type: 'string', description: '只查该节点类型；缺省返回全部可添加类型' },
        includeParams: {
          type: 'boolean',
          description:
            'true 时附带每种节点的默认参数（可作 node_upsert 的 params 起点；默认 false）'
        }
      },
      required: []
    },
    handler: (args) => {
      const typeId = optionalString(args, 'typeId')?.trim()
      const includeParams = args.includeParams === true
      const defs = listAddableNodeTypes(MCP_GRAPH_EDIT_SCOPE)
      const matched = typeId ? defs.filter((def) => def.typeId === typeId) : defs
      const types = matched.map((def) => {
        const cap = getNodeCapability(def.typeId)
        const usage = cap?.usageZh || cap?.usageEn || undefined
        const schema = includeParams || Boolean(typeId) ? introspectNodeType(def.typeId) : undefined
        return {
          typeId: def.typeId,
          label: def.label,
          category: def.category,
          ...(def.assetType ? { assetType: def.assetType } : {}),
          ...(def.description ? { description: def.description } : {}),
          ...(usage ? { usage } : {}),
          ports: def.ports.map((port) => ({
            id: port.id,
            direction: port.direction,
            dataType: port.dataType,
            multiple: port.multiple === true,
            ...(port.label ? { label: port.label } : {})
          })),
          ...(includeParams ? { params: def.defaultParams() } : {}),
          ...(schema
            ? {
                editablePaths: schema.flatPaths,
                shorthandMap: schema.shorthandMap,
                ...(schema.presets.length ? { presets: schema.presets } : {}),
                ...(schema.diveKind ? { diveKind: schema.diveKind } : {})
              }
            : {})
        }
      })
      if (typeId && !types.length) {
        return {
          scope: MCP_GRAPH_EDIT_SCOPE,
          total: 0,
          types: [],
          note: getNodeType(typeId)
            ? `节点类型「${typeId}」存在但不可添加（输出 / 边界等节点由图自带），graph_edit 会跳过它`
            : `未知节点类型「${typeId}」；省略 typeId 可获取全部可添加类型`
        }
      }
      return { scope: MCP_GRAPH_EDIT_SCOPE, total: types.length, types }
    }
  },
  {
    name: 'graph_read',
    title: '读取节点图',
    description:
      '读取一个已落盘的宿主资产图的结构：节点（id / 类型 / 标题）与连线清单，供 graph_edit 前确认节点 id，或 task_run 前了解图内容。只读操作，图在编辑器中打开时也可调用。省略 assetId 时自动读取当前画布资产；支持传 nodeId / nodeIds 仅读取指定节点参数。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: {
          type: 'string',
          description: '可选：宿主资产 id（省略或传 "current" 自动读取当前画布）'
        },
        includeParams: {
          type: 'boolean',
          description: 'true 时附带每个节点的参数（默认只返回结构摘要）'
        },
        nodeId: {
          type: 'string',
          description: '可选：仅读取单个指定节点 ID'
        },
        nodeIds: {
          type: 'array',
          items: { type: 'string' },
          description: '可选：仅读取指定节点 ID 列表'
        }
      },
      required: []
    },
    handler: (args) => {
      const ctx = mcpCallContextStorage.getStore()
      if (ctx?.canvasAgentRoot !== undefined) {
        return readLiveAgentCanvas(args, ctx.canvasAgentRoot, ctx.signal)
      }
      assertProjectOpen()
      const rawAssetId = optionalString(args, 'assetId')
      const trimmed = rawAssetId?.trim() ?? ''
      const asset = resolveOrEnsureCanvasAsset(rawAssetId, {
        autoCreateCanvas: false
      })
      if (
        !asset &&
        uiActiveCanvasAssetId === null &&
        (!trimmed || trimmed === 'current' || trimmed === 'active')
      ) {
        return {
          assetId: null,
          assetName: '(当前左侧未打开画布)',
          nodeCount: 0,
          edgeCount: 0,
          nodes: [],
          edges: []
        }
      }
      const graphJson = (asset?.genParams as Record<string, unknown> | undefined)?.graphJson as
        GraphDocument | undefined
      if (!asset || !graphJson || !Array.isArray(graphJson.nodes)) {
        throw new Error('资产不存在或不含图文档（仅支持宿主资产子图）')
      }
      const includeParams = args.includeParams === true
      const filterIds = new Set<string>()
      const singleNodeId = optionalString(args, 'nodeId')?.trim()
      if (singleNodeId) filterIds.add(singleNodeId)
      if (Array.isArray(args.nodeIds)) {
        for (const item of args.nodeIds) {
          if (typeof item === 'string' && item.trim()) filterIds.add(item.trim())
        }
      }
      const targetNodes =
        filterIds.size > 0
          ? graphJson.nodes.filter((node) => filterIds.has(node.id))
          : graphJson.nodes
      const maxParamFieldChars = targetNodes.length <= 1 ? 64_000 : 20_000

      const hydrateNodeParams = (
        params: Record<string, unknown> | undefined
      ): Record<string, unknown> | undefined => {
        if (!params) return params
        const copy: Record<string, unknown> = { ...params }
        if (projectService.isOpen()) {
          let root = ''
          try {
            root = projectService.getRoot()
          } catch {
            root = ''
          }
          if (root) {
            const readOffloadedText = (relPath: unknown): string => {
              if (typeof relPath !== 'string' || !relPath.trim()) return ''
              const norm = normalizeProjectRelativePath(relPath)
              if (!norm || !isSafePlainTextFilePath(norm)) return ''
              try {
                const abs = join(root, norm)
                if (!existsSync(abs)) return ''
                const st = statSync(abs)
                if (!st.isFile() || st.size <= 0 || st.size > 1_048_576) return ''
                const buf = readFileSync(abs)
                if (hasBinarySignatureOrNullBytes(buf)) return ''
                const decoded = buf.toString('utf8')
                if (decoded.length <= maxParamFieldChars) return decoded
                const head = Math.floor(maxParamFieldChars * 0.65)
                const tail = Math.floor(maxParamFieldChars * 0.25)
                return `${decoded.slice(0, head)}\n...[外置文本共 ${decoded.length} 字符，已省略中间 ${decoded.length - head - tail} 字符]...\n${decoded.slice(-tail)}`
              } catch {
                /* ignore */
              }
              return ''
            }
            const inlineText = typeof copy.text === 'string' ? copy.text.trim() : ''
            if (!inlineText && typeof copy.previewRelativePath === 'string') {
              const loaded = readOffloadedText(copy.previewRelativePath)
              if (loaded) copy.text = loaded
            }
            if (Array.isArray(copy.generatedTexts)) {
              copy.generatedTexts = copy.generatedTexts.map((item) => {
                if (!item || typeof item !== 'object') return item
                const entry = item as Record<string, unknown>
                const entryText = typeof entry.text === 'string' ? entry.text.trim() : ''
                if (!entryText && typeof entry.relativePath === 'string') {
                  const loaded = readOffloadedText(entry.relativePath)
                  if (loaded) return { ...entry, text: loaded }
                }
                return entry
              })
            }
          }
        }
        return sanitizeStructuredToolValue(copy, maxParamFieldChars) as Record<string, unknown>
      }
      return {
        assetId: asset.id,
        assetName: asset.name,
        nodeCount: graphJson.nodes.length,
        edgeCount: graphJson.edges.length,
        nodes: targetNodes.map((node) => ({
          id: node.id,
          typeId: node.typeId ?? '',
          title: node.title ?? '',
          ...(includeParams
            ? { params: hydrateNodeParams(node.params as Record<string, unknown> | undefined) }
            : {})
        })),
        edges: graphJson.edges.map((edge) => ({
          from: edge.source,
          to: edge.target,
          sourcePort: edge.sourcePort,
          targetPort: edge.targetPort
        }))
      }
    }
  },
  {
    name: 'graph_edit',
    title: '编辑画布节点图 / 3D 导演台 / 检查器',
    description:
      '对左侧打开或工程内的宿主画布、任意节点 Dive 视图、3D 导演台（director.stage）以及右侧检查器（Inspector）应用实时编辑操作（**所有图片/视频/配音/对话/音效/音乐/3D模型/空间世界/小说连载/经济与数值系统/游戏音频与加工任务均须通过本工具创建或修改画布节点，再调用 `task_run` 在画布上实时执行，严禁仅在聊天中回复长篇纯文本或写本地文件代替画布节点**）：\n' +
      '1. **画布节点创建、修改、连线与 Dive 操作**：`node_upsert` / `node_add` / `node_update`（或 `update_params`） / `apply_preset` / `node_dive` / `node_delete` / `edge_connect` / `edge_delete` / `node_select` / `group_add` / `group_update` / `group_delete` / `auto_layout`。\n' +
      '   - 常用生成节点 `typeId`：\n' +
      '     * 图片生成：`asset.image`（`params: { prompt, aspectRatio, model, providerInstanceId, count, generateTransparentBg, referenceImageUrls }`，默认开启透明背景 `generateTransparentBg: true`——支持透明的模型生成透明图、不支持的模型生成不透明图且生图后不做去背景处理；明确要求非透明场景背景时传 `false`）\n' +
      '     * 视频生成：`asset.video`（`params: { prompt, aspectRatio, duration, generateAudio, model, providerInstanceId, firstFrameImageUrl, lastFrameImageUrl, referenceImageUrls }`）\n' +
      '     * 语音/配音：`voice.tts` 或 `asset.voice`（`params: { prompt, voice, voiceProfile, model, providerInstanceId }`）\n' +
      '     * 多说话人对话：`voice.dialogue`（`params: { script, voices, voice, voiceProfile, model, providerInstanceId }`）\n' +
      '     * 音效生成：`audio.sfx`（`params: { prompt, loop, durationSeconds, promptInfluence, model, providerInstanceId }`）\n' +
      '     * 音乐/BGM 生成：`audio.music`（`params: { prompt, lyrics, instrumental, model, providerInstanceId }`）\n' +
      '     * 3D 模型生成与加工：`asset.model3d`（`params: { prompt, style, model, providerInstanceId, referenceImageUrls }`）、`model3d.rig`（骨骼蒙皮）、`model3d.segment`（部件拆分）、`model3d.postProcess`（重拓扑/补全/重定向/格式转换）\n' +
      '     * 空间世界生成与导出：`spatialWorld.generate`（`params: { prompt, model, seed, panoMode, disableRecaption, referenceImageUrls, referenceVideoUrl }`）、`spatialWorld.export`（导出 HQ GLB 网格或 PLY 泼溅）\n' +
      '     * 经济模型 `game.economyModel` 使用独立的 `gameEconomyModelJson` 字段，传入完整 economy@1 模型或选择 preset（empty、factory、market、draft、defense）。通过 machinations_studio 的 economy_attach 写入模型。需要映射游戏机制时才连接 `game.economy (out-text)` → `game.economyModel (in)`。\n' +
      '     * 游戏机制（Machinations）：`game.economy`（`params: { prompt, gameEconomyPreset, gameEconomyDiagramJson, gameEconomySteps, gameEconomyMonteCarloRuns }`；**默认按需精简原则**：当用户要求创建游戏机制或 Machinations 图时，默认**只创建单个 `game.economy` 节点**，在默认 `Base` 图层 `{ id: "layer_base", name: "Base", visible: true, locked: false }` 上构建简洁聚焦的核心机制闭环（6~12 个节点或直接选用匹配的 `gameEconomyPreset`），**严禁默认创建全套复杂多图层机制，也严禁擅自附带创建 `game.numerical`（数值系统）节点**！**仅在用户明确要求**创建“完整机制 / 全套机制 / 所有机制”时，才在 `gameEconomyDiagramJson`（`schema: "mx@2"`）中构建覆盖各核心子系统的完整复杂机制（20~32 个节点）并按功能分类放入不同 `layers` 图层——`layers[0]` 固定保留 `Base` 默认层，每个 `node` 指定对应 `layerId`，省略 `x`/`y` 自动执行多图层横向泳道排版。**`mx@2` 六大铁律与仿真自愈门禁**：① `converter/source -> pool` 恒为加法（`+`），任何扣血/漏怪/消耗生命必须写成 `hp_pool -> drain` 减法，严禁写成 `leak_converter -> hp_pool`；② `resource` 边的 `formula` 可直接引用任意 `register`/`pool` 节点 id（如 `"wave_scale"`、`"min(enemy_pool, defense_dps)"`），而 `state` 边做数值修正必须带正负号 `"+1"`/`"-2"`/`"+20%"`，做激活门控必须带比较符 `">=1"`/`"<=0"`，严禁写无符号纯数字 `"1"`；③ `end` 节点的多条入向 `state` 边按 `AND`（全部满足）判定且永远不产出资源（严禁从 `end` 连出 `resource` 边）；④ 避免多个无条件 `automatic` 转化器同池抢占与同回合无条件自动建造+自动拆卖死循环（拆卖用 `interactive` + `botCondition` 或 `state` 门控，单局/每日节点须加 `wave_count <= 1` 等波次门控隔离时间尺度）；⑤ 自动补给/赠送转化器向封顶池（`capacity = C`）推送 `+A` 时必须加 `pool -> converter` 的 `"<=C-A"` 余量状态门控（如向 `cap 120` 体力池赠 `+60` 须加 `"<=60"`），避免池满时连续容量阻塞；⑥ 高消耗转化器（如 `-40` 精英关）与低阈值补给分支（如 `<=40` 道具补体力）共用同一池时，高消耗门控须设为实际成本 `">=40"`（严禁设为 `">=80"` 造成池值卡在死区导致道具分支 0 次触发）；运行 `task_run` 后必须检查 `economyDiagnostics`（`topologyWarnings` / `starvedConverters` / `idleNodes`），若有告警或死分支必须立即 `graph_edit` 修正重跑，严禁改名“草稿（仿真待修正）”敷衍交付！仅在用户明确要求串联下游时，输出端口 `out-text`【经济系统】可连入 `game.numerical`、`novel.outline`、`asset.novel` 的 `in-economy`）\n' +
      '     * 构筑系统 `game.build` 使用 params.gameBuildJson（build@1），自定义属性、组件、槽位、标签、羁绊和方案。将数值系统 out-text 接入 in-numerical，构筑系统 out-text 接到经济模型 in-build，并直接连接数值系统与经济模型。\n' +
      '     * 数值系统 `game.numerical` 仅使用 params.gameNumericalJson 自定义 numerical@1 文档（id、title、revision、seed、runs、inputs、tables、formulas、processes）。禁止添加玩法预设或按标题推断。联动时将 game.numerical 的 out-text 连到 game.economyModel 的 in-numerical，将 game.economy 的 out-text 连到同一模型的 in，并在 economyPlan.simulation 中明确绑定。\n' +
      '     * 小说大纲（World Bible + 分卷总纲 + 逐章细纲）：`novel.outline`（输入端口 `in`、`in-economy`、`in-numerical`；将 `out` 广播连入下游每一个章节 `asset.novel` 的 `in-outline` 端口，各章节点会自动按章号 t 切片提取专属细纲）\n' +
      '     * 创建小说 / 马尔可夫链章节节点：`asset.novel`（推荐每章独立节点串联：第1章 → 第2章 → 第3章；输入端口：`in`【上一章】接 `C_{t-1} (out)`、`in-outline`【小说大纲】接 `novel.outline (out)`、`in-economy`【经济系统】接 `game.economy (out-text)`、`in-numerical`【数值系统】接 `game.numerical (out-text)`；输出端口：`out`【下一章】输出本章正文供下一章串联、`out-all`【全部】汇总第1..t章全部累计章节，在用户明确要求改编下游剧本时可在末章连入 `asset.screenplay (in)`）\n' +
      '   - 在 `params` 中传入 `referenceImageUrls` / `firstFrameImageUrl` / `lastFrameImageUrl` / `referenceVideoUrl` 时，系统会自动在画布上创建锁定的上游参考媒体节点并连线到对应端口；\n' +
      '   - 省略 `assetId` 时自动作用于当前左侧打开的画布（若工程尚无画布会自动创建并打开默认自由画布）；返回值包含 `assetId` 与本次触达的 `nodeIds`，可直接传给 `task_run` 执行。\n' +
      '2. **3D 导演台实时操作**：当左侧打开了 3D 导演台 / 3D 分镜预演时，可直接在 `ops` 中传入 3D 舞台操作：`object_update` / `hide_object` / `show_object` / `lock_object` / `unlock_object` / `object_add` / `object_delete` / `object_duplicate` / `object_copy` / `object_paste` / `object_select` / `camera_update` / `camera_add` / `camera_delete` / `lighting_preset` / `environment_update` / `viewport_update` / `ai_blocking` / `cinemachine_pack` / `storyboard_previz` / `capture_shot` / `anim_control`；\n' +
      '3. **全局工程检查器 / 资产检查器 / 当前检查器通用操作**：`project_globals_update`、`asset_update`、`inspector_update`。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: {
          type: 'string',
          description:
            '可选：宿主资产 id（缺省自动取当前左侧活动窗口 / Dive 视图所在画布；工程无画布时自动创建）'
        },
        nodeId: {
          type: 'string',
          description: '可选：目标节点 id（缺省自动取当前 Dive 节点或画布选中节点）'
        },
        hostId: {
          type: 'string',
          description:
            '可选：精确指定打开中的图宿主 hostId（如世界要素子图 `asset:<id>:element:characters`）'
        },
        openEditor: {
          type: 'boolean',
          description: '是否自动打开/聚焦该画布编辑器并实时展示变化（默认 true）'
        },
        autoLayout: {
          type: 'boolean',
          description: '缺省：新建节点或新连线后自动布局。true 强制布局；false 保留坐标（精细摆位）'
        },
        ops: {
          type: 'array',
          description:
            '编辑操作批，按顺序执行（画布节点操作、Dive 节点深层参数修改、3D 导演台操作、Inspector 检查器操作均可混排）',
          items: {
            type: 'object',
            properties: {
              op: {
                type: 'string',
                enum: [
                  'node_upsert',
                  'node_add',
                  'node_update',
                  'update_params',
                  'apply_preset',
                  'node_dive',
                  'open_dive',
                  'node_delete',
                  'edge_connect',
                  'edge_add',
                  'edge_delete',
                  'node_select',
                  'group_add',
                  'group_update',
                  'group_delete',
                  'auto_layout',
                  'inspector_update',
                  'project_globals_update',
                  'asset_update',
                  'semantic_timeline_edit',
                  'object_update',
                  'pose_update',
                  'set_action',
                  'switch_action',
                  'play_clip',
                  'sequence_actions',
                  'hide_object',
                  'show_object',
                  'lock_object',
                  'unlock_object',
                  'object_add',
                  'object_delete',
                  'object_duplicate',
                  'object_copy',
                  'object_paste',
                  'object_select',
                  'camera_update',
                  'camera_add',
                  'camera_delete',
                  'lighting_preset',
                  'environment_update',
                  'viewport_update',
                  'ai_blocking',
                  'cinemachine_pack',
                  'storyboard_previz',
                  'capture_shot',
                  'anim_control'
                ]
              },
              nodeId: { type: 'string' },
              typeId: {
                type: 'string',
                description:
                  'node_upsert / node_add 必填，如 asset.image / asset.video / voice.tts / audio.sfx / audio.music / asset.model3d / spatialWorld.generate / game.economy / game.economyModel / asset.novel / game.numerical / game.build / game.audioDsp / text.plain'
              },
              title: { type: 'string' },
              preset: {
                type: 'string',
                description:
                  '一键预设 ID 或名称（如 slay_the_spire_dbg / genshin_gacha / diablo_arpg / xianxia_cultivation / arpg_combat / natural / studio / rembrandt / 4koma 等）'
              },
              openDive: {
                type: 'boolean',
                description:
                  '是否在左侧主视口自动 Dive 进入该节点的专属工作台（如经济与数值台 / 小说工作台 / 游戏音频工坊）'
              },
              locked: { type: 'boolean', description: '节点或 3D 对象锁定状态' },
              params: {
                type: 'object',
                description:
                  '节点参数（与节点现有参数深度智能合并）。支持简写属性（prompt / instruction / systemPrompt / model / providerInstanceId / aspectRatio / resolution / count / duration / seed / voice / voices / loop / lyrics / instrumental / style / referenceImageUrls / firstFrameImageUrl / lastFrameImageUrl / referenceVideoUrl）、深层点路径与 JSON 字符串透明合并'
              },
              fromNodeId: { type: 'string' },
              toNodeId: { type: 'string' },
              fromPort: { type: 'string' },
              toPort: { type: 'string' },
              groupId: { type: 'string' },
              nodeIds: { type: 'array', items: { type: 'string' } },
              objectId: { type: 'string', description: '3D 舞台对象 id（也可传 name 按名称匹配）' },
              cameraId: { type: 'string', description: '3D 舞台机位 id（也可传 name 按名称匹配）' },
              name: { type: 'string', description: '3D 对象/机位名称（如 "林小满"）或资产新名称' },
              newName: { type: 'string', description: '3D 对象/机位重命名后的新名称' },
              visible: {
                type: 'boolean',
                description: '3D 对象/机位显隐（false=隐藏，true=显示）'
              },
              nameVisible: { type: 'boolean', description: '3D 头顶名称标签是否显示' },
              color: {
                type: 'string',
                description: '颜色（支持 HEX 如 "#ef4444" 或中英文颜色名如 "红色"）'
              },
              position: { type: 'object' },
              positionDelta: { type: 'object' },
              rotationDeg: { type: 'object' },
              rotationDeltaDeg: { type: 'object' },
              scale: {},
              uniformScale: { type: 'number' },
              parentId: { type: ['string', 'null'] },
              parentName: { type: 'string' },
              posePreset: { type: 'string' },
              poseEditMode: { type: 'string', enum: ['fk', 'ik'] },
              bonePose: { type: 'object' },
              ikEffectors: { type: 'object' },
              resetPose: { type: 'boolean' },
              textures: { type: 'object' },
              light: { type: 'object' },
              fov: { type: 'number' },
              focalLengthMm: { type: 'number' },
              aperture: { type: 'number' },
              focusDistance: { type: 'number' },
              dollyZoomLock: { type: 'boolean' },
              handheldShake: { type: 'object' },
              cinemachine: { type: 'object' },
              skyColor: { type: 'string' },
              lightingPreset: { type: 'string' },
              ground: { type: 'object' },
              environment: { type: 'object' },
              sceneWorld: { type: 'object' },
              viewMode: { type: 'string' },
              shadingMode: { type: 'string' },
              aspectRatio: { type: 'string' },
              compositionGuide: { type: 'string' },
              capturePass: { type: 'string' },
              transformMode: { type: 'string' },
              stageEditMode: { type: 'string' },
              viewOrientation: { type: 'string' }
            },
            required: ['op']
          }
        }
      },
      required: ['ops']
    },
    handler: async (args) => {
      const rawAssetIdArg = optionalString(args, 'assetId') ?? ''
      const normalizedRawAssetId =
        rawAssetIdArg === 'current' || rawAssetIdArg === 'active' ? '' : rawAssetIdArg
      const hostId = optionalString(args, 'hostId')
      const nodeId = optionalString(args, 'nodeId')
      const autoLayout =
        args.autoLayout === true ? true : args.autoLayout === false ? false : undefined
      const rawOps = Array.isArray(args.ops)
        ? args.ops
        : Array.isArray(args.operations)
          ? args.operations
          : []
      if (!rawOps.length) {
        throw new Error('缺少编辑操作数组「ops」')
      }
      const hasGraphNodeOp = rawOps.some((item) => {
        if (!item || typeof item !== 'object') return false
        const op = String((item as Record<string, unknown>).op ?? '').trim()
        return (
          op === 'node_upsert' ||
          op === 'node_add' ||
          op === 'node_update' ||
          op === 'update_params' ||
          op === 'apply_preset' ||
          op === 'node_dive' ||
          op === 'open_dive' ||
          op === 'node_delete' ||
          op === 'edge_connect' ||
          op === 'edge_add' ||
          op === 'edge_delete' ||
          op === 'node_select' ||
          op === 'group_add' ||
          op === 'group_update' ||
          op === 'group_delete' ||
          op === 'auto_layout'
        )
      })
      // 无 Studio project.json 打开时（如仅打开外部代码仓库或 .md 文件的全局工作区会话），
      // 仍允许在 draft:<uuid> 内存自由画布上执行节点建图与编辑；仅对工程级非草稿操作强制要求已打开工程
      if (!hasGraphNodeOp && (!normalizedRawAssetId || !isDraftAssetId(normalizedRawAssetId))) {
        assertProjectOpen()
      } else if (normalizedRawAssetId && !isDraftAssetId(normalizedRawAssetId)) {
        assertProjectOpen()
      }
      const openEditor = args.openEditor !== undefined ? args.openEditor === true : hasGraphNodeOp
      const asset = normalizedRawAssetId
        ? isDraftAssetId(normalizedRawAssetId)
          ? getOrEnsureDraftCanvasSnapshot(normalizedRawAssetId)
          : safeListProjectAssets().find((item) => item.id === normalizedRawAssetId)
        : undefined
      // 未显式指定 assetId 时：若左侧已打开画布（含 draft 草稿）则锁定当前画布；若本轮已新建过画布则继续复用；若左侧未打开任何画布则传空串由渲染层自动新建并打开新自由画布
      const fallbackActiveAssetId =
        typeof uiActiveCanvasAssetId === 'string' && uiActiveCanvasAssetId
          ? uiActiveCanvasAssetId
          : uiActiveCanvasAssetId === null && lastMcpGraphEditTarget?.assetId
            ? lastMcpGraphEditTarget.assetId
            : ''
      const assetId = normalizedRawAssetId || asset?.id || fallbackActiveAssetId
      if (normalizedRawAssetId && hasGraphNodeOp && !isDraftAssetId(normalizedRawAssetId)) {
        const genParams = asset?.genParams as Record<string, unknown> | undefined
        const graphJson = genParams?.graphJson as GraphDocument | undefined
        const hasElementGraphs = Boolean(
          hostId || genParams?.elementGraphs || genParams?.elementGraphsByNodeId
        )
        if (!asset || ((!graphJson || !Array.isArray(graphJson.nodes)) && !hasElementGraphs)) {
          throw new Error('资产不存在或不含图文档（graph_edit 节点操作需指向宿主画布资产）')
        }
      }
      const requestId = randomUUID()
      pendingMcpGraphEditResults.delete(requestId)
      notifyChatCanvasOperation()
      const canvasAgentRoot = mcpCallContextStorage.getStore()?.canvasAgentRoot
      sendCanvasRequest(IpcChannels.MCP_GRAPH_EDIT, {
        requestId,
        assetId,
        ...(canvasAgentRoot !== undefined ? { canvasAgentRoot } : {}),
        ...(nodeId ? { nodeId } : {}),
        ...(hostId ? { hostId } : {}),
        ops: rawOps,
        ...(openEditor ? { openEditor: true } : { openEditor: false }),
        ...(autoLayout !== undefined ? { autoLayout } : {})
      })
      // openEditor 时渲染层要先挂编辑器，轮询预算放宽
      const attempts = openEditor ? 40 : 20
      try {
        for (let i = 0; i < attempts; i++) {
          await sleep(300)
          const report = pendingMcpGraphEditResults.get(requestId)
          if (!report) continue
          if (report.ok) {
            const resolvedAssetId =
              report.assetId ||
              assetId ||
              resolveOrEnsureCanvasAsset('', { autoCreateCanvas: false })?.id ||
              ''
            const touchedNodeIds = report.nodeIds ?? []
            if (resolvedAssetId && canvasAgentRoot === undefined) {
              if (isDraftAssetId(resolvedAssetId)) {
                const draftAsset = getOrEnsureDraftCanvasSnapshot(resolvedAssetId)
                const prevGraph = ((draftAsset.genParams as Record<string, unknown> | undefined)
                  ?.graphJson ?? { nodes: [], edges: [] }) as GraphDocument
                const editRes = applyGraphEditOps(prevGraph, rawOps as McpGraphEditOp[], {
                  ...(autoLayout !== undefined ? { autoLayout } : {})
                })
                uiDraftCanvasCache.set(resolvedAssetId, {
                  ...draftAsset,
                  genParams: {
                    ...(draftAsset.genParams ?? {}),
                    graphJson: editRes.graph
                  }
                })
              }
              uiActiveCanvasAssetId = resolvedAssetId
              lastMcpGraphEditTarget = {
                assetId: resolvedAssetId,
                nodeIds: touchedNodeIds
              }
            }
            return {
              assetId: resolvedAssetId || null,
              nodeIds: touchedNodeIds,
              applied: report.applied ?? [],
              warnings: report.warnings ?? []
            }
          }
          throw new Error(report.error ?? '图编辑失败')
        }
        throw new Error('渲染层未响应（请确认应用界面为最新版本）')
      } finally {
        // 一次性请求信道：无论结果如何都释放，避免残留
        pendingMcpGraphEditResults.delete(requestId)
      }
    }
  },
  {
    name: 'director_stage_read',
    title: '读取 3D 导演台 / 分镜白模预演舞台',
    description:
      '读取左侧当前打开（或指定资产+节点）的 3D 导演台 / 3D 分镜白模预演（director.stage）完整状态：包括所有 3D 对象（角色白模 character / 几何道具 primitive / 灯光 light / 模型 model / 空物体 empty 的 id、名称、显隐 visible、锁定 locked、坐标 position、角度制旋转 rotationDeg、缩放 scale、颜色 color、姿态与灯光参数）、所有机位（cameras 的 id、名称、显隐、position、target、fov、focalLengthMm、光圈 aperture、Cinemachine 配置）、环境与天光（skyColor、ground、lightingPreset、environment）、动画轨道（animation）及视口设置（viewMode、shadingMode、aspectRatio）。缺省自动读取当前左侧打开的 3D 导演台。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: {
          type: 'string',
          description: '可选：宿主资产 id（缺省自动取当前左侧打开的 3D 导演台或活动资产）'
        },
        nodeId: {
          type: 'string',
          description: '可选：director.stage 节点 id（缺省自动取当前活动导演台节点）'
        }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      return await runRenderJob('director-stage-read', {
        ...(optionalString(args, 'assetId') ? { assetId: optionalString(args, 'assetId') } : {}),
        ...(optionalString(args, 'nodeId') ? { nodeId: optionalString(args, 'nodeId') } : {})
      })
    }
  },
  {
    name: 'director_stage_edit',
    title: '实时修改 3D 导演台 / 分镜白模预演舞台',
    description:
      '对左侧当前打开（或指定资产+节点）的 3D 导演台 / 3D 分镜白模预演（director.stage）执行实时编辑，3D 画面、层级列表、检查器与持久化数据同步生效！支持通过对象的 `name`（如 `"林小满"`）或 `objectId`（如 `"sb-actor:林小满"`）精准定位，省略目标时默认作用于当前检查器选中的对象或活动机位。操作类型 `op` 包括：\n' +
      '- `object_update`（或 `pose_update` / `set_action` / `switch_action` / `play_clip` / `sequence_actions` / `hide_object` / `show_object` / `lock_object` / `unlock_object`）：按 `name` 或 `objectId` 修改对象的显隐（`visible: false/true`）、锁定（`locked`）、名称标签显隐（`nameVisible`）、改名（`newName`）、父级挂载（`parentId` / `parentName`）、颜色（`color: "#rrggbb"` 或 `"红色"`/`"蓝色"` 等颜色名）、材质贴图（`textures`）、位置（`position: {x,y,z}` 或相对位移 `positionDelta: {x,y,z}`）、旋转角度（`rotationDeg: {x,y,z}` 或相对旋转 `rotationDeltaDeg: {x,y,z}`）、缩放（`scale: {x,y,z}` 或 `uniformScale`）、全身生活姿态预设（`posePreset` 支持 38 种全身/手势/视线预设或中文名，如 `"body.sitChair"`/`"端坐"`、`"body.sitCrossLegs"`/`"翘二郎腿"`、`"body.sitSlumped"`/`"瘫坐"`、`"body.sitFloor"`/`"盘腿坐"`、`"body.jump"`/`"跳跃"`、`"body.run"`/`"奔跑"`、`"body.sprint"`/`"冲刺"`、`"body.walk"`/`"行走"`、`"body.crouch"`/`"蹲下"`、`"body.kneel"`/`"单膝跪地"`、`"body.lieDown"`/`"平躺"`、`"body.leanWall"`/`"斜靠"`、`"body.bow"`/`"鞠躬"`、`"body.wave"`/`"挥手"`、`"body.cheer"`/`"欢呼"`、`"body.dance"`/`"跳舞"`、`"body.stretch"`/`"伸懒腰"`、`"body.think"`/`"思考"`、`"body.phone"`/`"看手机"`、`"body.drink"`/`"举杯"`、`"body.combatGuard"`/`"格斗"`、`"body.kick"`/`"侧踢"`、`"hand.clap"`/`"鼓掌"`，或 `resetPose: true`）、骨骼动画片段切换与编排（`clip` / `animationClip` 支持 24 种内置动作片段或中文名：`Idle`/`Walk`/`Run`/`Sprint`/`Jump`/`Sit`/`SitFloor`/`Crouch`/`Kneel`/`LieDown`/`Wave`/`Bow`/`Clap`/`Cheer`/`Dance`/`Talk`/`Think`/`PhoneLook`/`Stretch`/`LookAround`/`Drink`/`PushUp`/`Fall`/`Action`，或传 `skeletonClips: [{clip, start, end, speed, crossFadeSec}]` 编排多段连续动作序列）、FK/IK 模式（`poseEditMode: "fk"|"ik"`）、骨骼局部角度（`bonePose`）、IK 末端坐标（`ikEffectors`）、灯光参数（`light: {type, intensity, distance, angle, penumbra, decay, shadowMapSize}`）；\n' +
      '- `object_add` / `object_delete` / `object_duplicate` / `object_copy` / `object_paste` / `object_select`：新建、删除、复制粘贴或选中聚焦 3D 对象；\n' +
      '- `camera_update` / `camera_add` / `camera_delete`：修改机位位置 `position`、目标 `target`、旋转 `rotationDeg`、视角 `fov`、焦距 `focalLengthMm`、光圈 `aperture`、对焦距离 `focusDistance`、希区柯克变焦锁 `dollyZoomLock`、手持晃动 `handheldShake`、智能跟拍 `cinemachine`（`bodyMode`, `followTargetName`, `aimMode`, `lookAtTargetName`, `aimTargetPart`, `screenCompositionPreset`, `noisePreset`, `triggerImpulse` 等）、机位预设 `presetId`、重置 `resetViewer`、显隐 `visible` 或激活 `setActive: true`；\n' +
      '- `lighting_preset` / `environment_update`：切换布光预设、天空色 `skyColor`、全景图 `panoramaAssetId`/`panoramaName`/`panoramaVisible`/`panoramaYaw`/`panoramaRadius`、场景整体缩放平移旋转 `sceneWorld`、地面 `ground`、环境雾与暗影捕手 `environment`；\n' +
      '- `viewport_update`：切换视角 `viewMode`、编辑模式 `stageEditMode`（`"scene"`/`"animation"`）、变换工具 `transformMode`（`"translate"`/`"rotate"`/`"scale"`）、着色模式 `shadingMode`、画幅比 `aspectRatio`、构图线 `compositionGuide`、抓拍通道 `capturePass`、对齐视图 `moveToView`/`alignWithView`/`alignViewToSelected`、正交方向 `viewOrientation`（`"front"`/`"back"`/`"left"`/`"right"`/`"top"`/`"bottom"`）、Gizmo 显隐与灵敏度 `stageControls`；\n' +
      '- `ai_blocking` / `cinemachine_pack` / `storyboard_previz` / `capture_shot` / `anim_control`：AI 场面调度、机位包、分镜预演、抓拍快照与动画时间轴控制。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: {
          type: 'string',
          description: '可选：宿主资产 id（缺省自动取当前左侧打开的 3D 导演台）'
        },
        nodeId: {
          type: 'string',
          description: '可选：director.stage 节点 id（缺省自动取当前活动导演台节点）'
        },
        ops: {
          type: 'array',
          description: '按顺序执行的 3D 舞台修改操作列表',
          items: {
            type: 'object',
            properties: {
              op: {
                type: 'string',
                enum: [
                  'object_update',
                  'pose_update',
                  'set_action',
                  'switch_action',
                  'play_clip',
                  'sequence_actions',
                  'hide_object',
                  'show_object',
                  'lock_object',
                  'unlock_object',
                  'object_add',
                  'object_delete',
                  'object_duplicate',
                  'object_copy',
                  'object_paste',
                  'object_select',
                  'camera_update',
                  'camera_add',
                  'camera_delete',
                  'lighting_preset',
                  'environment_update',
                  'viewport_update',
                  'ai_blocking',
                  'cinemachine_pack',
                  'storyboard_previz',
                  'capture_shot',
                  'anim_control'
                ]
              },
              objectId: { type: 'string', description: '目标对象 id（也可只传 name 按名称匹配）' },
              cameraId: { type: 'string', description: '目标机位 id（也可只传 name 按名称匹配）' },
              name: {
                type: 'string',
                description:
                  '目标对象/机位名称（如 "林小满"），或在 object_add / camera_add 中作为新建名称'
              },
              newName: { type: 'string', description: '重命名后的新名称' },
              kind: {
                type: 'string',
                description:
                  'object_add 类型（character / primitive / light / camera / empty / model）或筛选类型'
              },
              visible: { type: 'boolean', description: '显隐状态（false=隐藏，true=显示）' },
              locked: { type: 'boolean', description: '锁定状态' },
              nameVisible: { type: 'boolean', description: '3D 头顶名称标签是否显示' },
              color: {
                type: 'string',
                description: '颜色（支持 HEX 如 "#f97316" 或中英文名如 "红色"）'
              },
              parentId: { type: ['string', 'null'] },
              parentName: { type: 'string' },
              position: {
                type: 'object',
                description: '世界坐标 { x, y, z }（可只传部分轴）',
                properties: {
                  x: { type: 'number' },
                  y: { type: 'number' },
                  z: { type: 'number' }
                }
              },
              positionDelta: {
                type: 'object',
                description: '相对位移增量 { x, y, z }',
                properties: {
                  x: { type: 'number' },
                  y: { type: 'number' },
                  z: { type: 'number' }
                }
              },
              rotationDeg: {
                type: 'object',
                description: '角度制旋转 { x, y, z }（单位：度）',
                properties: {
                  x: { type: 'number' },
                  y: { type: 'number' },
                  z: { type: 'number' }
                }
              },
              rotationDeltaDeg: {
                type: 'object',
                description: '相对旋转增量 { x, y, z }（单位：度）',
                properties: {
                  x: { type: 'number' },
                  y: { type: 'number' },
                  z: { type: 'number' }
                }
              },
              scale: {
                description: '缩放 { x, y, z } 或统一缩放数值',
                oneOf: [
                  { type: 'number' },
                  {
                    type: 'object',
                    properties: {
                      x: { type: 'number' },
                      y: { type: 'number' },
                      z: { type: 'number' }
                    }
                  }
                ]
              },
              uniformScale: { type: 'number' },
              mannequinPreset: {
                type: 'string',
                enum: ['humanoid', 'chibi', 'quadruped']
              },
              primitive: { type: 'string' },
              lightType: {
                type: 'string',
                enum: ['directional', 'point', 'spot']
              },
              light: { type: 'object' },
              textures: { type: 'object' },
              posePreset: {
                type: 'string',
                description:
                  '姿态预设 ID 或中文名（如 body.sitChair / 端坐 / body.jump / 跳跃 / body.run / 奔跑 / body.crouch / 蹲下 / body.kneel / 单膝跪地 / body.lieDown / 平躺 / body.dance / 跳舞 / body.phone / 看手机 / body.drink / 举杯 等 38 种预设）'
              },
              clip: {
                type: 'string',
                description:
                  '骨骼动画片段名或中文名（Idle / Walk / Run / Sprint / Jump / Sit / SitFloor / Crouch / Kneel / LieDown / Wave / Bow / Clap / Cheer / Dance / Talk / Think / PhoneLook / Stretch / LookAround / Drink / PushUp / Fall / Action）'
              },
              animationClip: {
                type: 'string',
                description: '同 clip，切换角色当前骨骼动画片段'
              },
              skeletonClips: {
                type: 'array',
                description:
                  '为角色编排多段连续骨骼动作时间轴序列 [{ clip, start, end, speed?, loop?, crossFadeSec? }]',
                items: {
                  type: 'object',
                  properties: {
                    clip: { type: 'string' },
                    start: { type: 'number' },
                    end: { type: 'number' },
                    duration: { type: 'number' },
                    speed: { type: 'number' },
                    loop: { type: 'boolean' },
                    crossFadeSec: { type: 'number' }
                  }
                }
              },
              poseEditMode: { type: 'string', enum: ['fk', 'ik'] },
              selectedPoseBone: { type: ['string', 'null'] },
              selectedIkChainId: { type: ['string', 'null'] },
              ikEffectors: { type: 'object' },
              poseAssetId: { type: 'string' },
              poseAssetName: { type: 'string' },
              savePoseAssetName: { type: 'string' },
              resetPose: { type: 'boolean', description: '重置人偶骨骼姿态为默认 T/A-Pose' },
              bonePose: {
                type: 'object',
                description: '按骨骼名设置旋转角度 { [boneName]: {x,y,z} }'
              },
              target: {
                type: 'object',
                description: '机位注视目标点 { x, y, z }',
                properties: {
                  x: { type: 'number' },
                  y: { type: 'number' },
                  z: { type: 'number' }
                }
              },
              fov: { type: 'number', description: '机位垂直视角 FOV（度）' },
              focalLengthMm: { type: 'number', description: '等效焦距（mm，如 24/35/50/85）' },
              aperture: { type: 'number', description: '光圈 f 值（如 1.4 / 2.8 / 5.6）' },
              focusDistance: { type: 'number', description: '对焦距离（米）' },
              dollyZoomLock: { type: 'boolean' },
              handheldShake: { type: 'object' },
              cinemachine: { type: 'object' },
              resetViewer: { type: 'boolean' },
              setActive: { type: 'boolean', description: '设为当前活动机位' },
              focus: { type: 'boolean', description: '选中同时将视口镜头聚焦到该对象' },
              presetId: { type: 'string', description: '灯光预设 ID 或机位预设 ID' },
              skyColor: { type: 'string', description: '天空背景色 HEX 或颜色名' },
              panoramaAssetId: { type: ['string', 'null'] },
              panoramaName: { type: 'string' },
              clearPanorama: { type: 'boolean' },
              panoramaVisible: { type: 'boolean' },
              panoramaYaw: { type: 'number' },
              panoramaRadius: { type: 'number' },
              sceneWorld: { type: 'object' },
              ground: { type: 'object', description: '地面与网格设置' },
              environment: { type: 'object', description: '环境雾与暗影捕手设置' },
              viewMode: { type: 'string', enum: ['director', 'camera'] },
              stageEditMode: { type: 'string', enum: ['scene', 'animation'] },
              transformMode: { type: 'string', enum: ['translate', 'rotate', 'scale'] },
              cameraPreviewOpen: { type: 'boolean' },
              shadingMode: {
                type: 'string',
                enum: ['lit', 'shaded', 'clay', 'unlit', 'wireframe', 'matcap', 'normal']
              },
              aspectRatio: {
                type: 'string',
                enum: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
              },
              compositionGuide: { type: 'string' },
              capturePass: { type: 'string' },
              moveToView: { type: 'boolean' },
              alignWithView: { type: 'boolean' },
              alignViewToSelected: { type: 'boolean' },
              viewOrientation: { type: 'string' },
              gizmoSize: { type: 'number' },
              sceneLabelsVisible: { type: 'boolean' },
              cameraGizmosVisible: { type: 'boolean' },
              pathGizmosVisible: { type: 'boolean' },
              lightGizmosVisible: { type: 'boolean' },
              gridGizmoVisible: { type: 'boolean' },
              selectionBoundsVisible: { type: 'boolean' },
              captureLabelsVisible: { type: 'boolean' },
              captureCameraLabelsVisible: { type: 'boolean' },
              stageControls: { type: 'object' },
              prompt: { type: 'string', description: 'ai_blocking 自然语言场面调度描述' },
              packId: { type: 'string' },
              sceneId: { type: 'string' },
              shotId: { type: 'string' },
              captureAndWriteBack: { type: 'boolean' },
              allCameras: { type: 'boolean' },
              firstLastPair: { type: 'boolean' },
              cutTrackStoryboard: { type: 'boolean' },
              action: {
                type: 'string',
                enum: [
                  'play',
                  'pause',
                  'stop',
                  'seek',
                  'add_track',
                  'remove_track',
                  'add_keyframe',
                  'remove_keyframe',
                  'add_cut_segment',
                  'set_skeleton_clip',
                  'add_skeleton_clip',
                  'clear_skeleton_clips',
                  'export_video'
                ]
              },
              start: { type: 'number', description: '片段起始时间（秒）' },
              end: { type: 'number', description: '片段结束时间（秒）' },
              speed: { type: 'number', description: '骨骼动画片段倍速（默认 1）' },
              crossFadeSec: { type: 'number', description: '动作切换平滑过渡秒数（默认 0.25）' },
              time: { type: 'number' },
              duration: { type: 'number' },
              loop: { type: 'boolean' },
              playbackRate: { type: 'number' }
            }
          }
        }
      },
      required: []
    },
    handler: async (args) => {
      assertProjectOpen()
      return await runRenderJob('director-stage-edit', args)
    }
  },
  {
    name: 'graph_icon_refine',
    title: '单枚图标精修回炉',
    description:
      '对「整版图标表 → 宫格切分 → 图标包打包」链路里的某一枚做精修回炉：按整版画风与命名规范（可用 hint 指出不满意点，或直接给 prompt）重画这一枚方形图标卡片，写回同源打包节点的逐枚覆盖（iconPackCellRefines），并默认重跑打包节点、用精修图顶替该格 PNG。生图在应用界面（渲染层）执行，需该资产的图编辑器处于关闭状态；耗时较长（一次生图 + 一次打包重跑）。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '宿主资产 id（asset_list 查询）' },
        splitNodeId: {
          type: 'string',
          description: 'image.gridSplit 节点 id（要回炉的格位所在切分节点，graph_read 查询）'
        },
        cellKey: { type: 'string', description: '格位 key，形如 1-1 / 2-3（行-列）' },
        hint: { type: 'string', description: '针对不满意点的修正说明（缺省按整版同规范重画）' },
        prompt: { type: 'string', description: '完整生图指令（给出时覆盖默认指令与 hint）' },
        repack: { type: 'boolean', description: '完成后是否重跑同源打包节点（默认 true）' },
        locale: { type: 'string', enum: ['zh', 'en'], description: '默认生图指令语言（默认 zh）' }
      },
      required: ['assetId', 'splitNodeId', 'cellKey']
    },
    handler: async (args) => {
      assertProjectOpen()
      const assetId = readString(args, 'assetId')
      const splitNodeId = readString(args, 'splitNodeId')
      const cellKey = readString(args, 'cellKey')
      const asset = projectService.listAssets().find((item) => item.id === assetId)
      const graphJson = (asset?.genParams as Record<string, unknown> | undefined)?.graphJson as
        GraphDocument | undefined
      if (!asset || !graphJson || !Array.isArray(graphJson.nodes)) {
        throw new Error('资产不存在或不含图文档（graph_icon_refine 仅支持宿主资产子图）')
      }
      const hint = optionalString(args, 'hint')
      // 登记为界面可见的「MCP 生成」活动：外部 Agent 触发回炉时，
      // 任务按钮出现角标、任务列表出现运行中条目、执行日志出现会话（含终态）
      const activityId = mcpActivityService.begin({
        tool: 'graph_icon_refine',
        title: `${asset.name} · 第 ${cellKey} 格`,
        detail: hint ? `修正：${hint}` : '按整版画风重画这一枚',
        // 运行中即带上资产：该图编辑器此时必然关闭（上面已校验），素材库卡片角标
        // 是用户在应用里唯一能直接看到「这一枚正在被重画」的地方
        assetId
      })
      const requestId = randomUUID()
      pendingMcpGraphIconRefineResults.delete(requestId)
      notifyChatCanvasOperation()
      broadcastToAllWindows(IpcChannels.MCP_GRAPH_ICON_REFINE, {
        requestId,
        assetId,
        splitNodeId,
        cellKey,
        hint,
        prompt: optionalString(args, 'prompt'),
        locale: args.locale === 'en' ? 'en' : 'zh',
        repack: args.repack !== false
      })
      try {
        const deadline = Date.now() + MCP_GRAPH_ICON_REFINE_TIMEOUT_MS
        while (Date.now() < deadline) {
          await sleep(MCP_GRAPH_ICON_REFINE_POLL_MS)
          const report = pendingMcpGraphIconRefineResults.get(requestId)
          if (!report) continue
          if (!report.ok) throw new Error(report.error ?? '精修回炉失败')
          const result = {
            cellKey: report.cellKey ?? cellKey,
            name: report.name ?? null,
            packNodeId: report.packNodeId ?? '',
            prompt: report.prompt ?? '',
            repacked: report.repacked === true,
            ...(report.warning ? { warning: report.warning } : {})
          }
          mcpActivityService.end(activityId, {
            ok: true,
            assetId,
            // 精修产物落在该资产自身文件上（重跑打包后覆盖），指向它便于界面定位
            relativePath: asset.relativePath || undefined
          })
          return result
        }
        throw new Error(
          '精修回炉超时：渲染层仍在生成或重跑打包，可在应用任务列表查看进度（结果已写回图文档时无需重试）'
        )
      } catch (err) {
        mcpActivityService.end(activityId, {
          ok: false,
          assetId,
          error: err instanceof Error ? err.message : String(err)
        })
        throw err
      } finally {
        // 一次性请求信道：无论结果如何都释放，避免残留
        pendingMcpGraphIconRefineResults.delete(requestId)
      }
    }
  },
  {
    name: 'models_list',
    title: '可用模型列表',
    description:
      '列出应用设置中已启用的模型提供商与各模态（text/image/video/audio/model3d/world/decisions）勾选的模型。画布生成节点的 params.model / params.providerInstanceId 参数从这里取；world 是 World Labs Marble 空间世界（spatialWorld.generate 节点用）；decisions 是 OpenRouter 决策模型（decide 工具或 decisions.judge 节点用）。',
    inputSchema: { type: 'object', properties: {} },
    handler: () => ({
      providers: settingsService
        .get()
        .models.providers.filter((provider) => provider.enabled)
        .map((provider) => ({
          providerInstanceId: provider.id,
          label: provider.label,
          providerKind: provider.providerKind,
          modalities: Object.fromEntries(
            (['text', 'image', 'video', 'audio', 'model3d', 'world', 'decisions'] as const).map(
              (modality) => [
                modality,
                {
                  selected: provider.modalities[modality]?.selectedModelIds ?? [],
                  default: provider.modalities[modality]?.defaultModelId ?? ''
                }
              ]
            )
          )
        }))
    })
  },
  {
    name: 'storage_status',
    title: '对象存储状态',
    description:
      '查询对象存储配置状态：是否已配置、当前启用的提供商与桶、公网地址。画布 3D 生成节点（asset.model3d）与视频生成节点（asset.video）连接本地参考图时需要对象存储转公网 URL，图片生成节点（asset.image）则不依赖；调用前可用本工具确认。',
    inputSchema: { type: 'object', properties: {} },
    handler: () => {
      const providers = settingsService.get().objectStorage.providers
      const active = pickActiveObjectStorage({ providers })
      return {
        configured: providers.some((p) => p.enabled),
        enabled: active != null,
        provider: active ? { kind: active.providerKind, label: active.label } : null,
        bucket: active ? getObjectStorageBucket(active) : null,
        publicBaseUrl: active ? getObjectStoragePublicBaseUrl(active) : null,
        note: active
          ? null
          : '未配置可用的对象存储：图片参考会内联为 data URL（无需上传）；视频/3D 参考需先在设置 → 对象存储中配置 TOS/OSS/COS'
      }
    }
  },
  {
    name: 'decide',
    title: '决策判定',
    description:
      '用 OpenRouter 决策模型（TypeSafe Jev / Liquid D1 等，不生成文本）对给定状态回答一组带概率的类型化问题，返回可直接分支的结论：noul 是/否概率、choice 选中项与置信度、score 加权位置。三种原语一次请求可混用；同一状态的多条问题并行作答、互不可见。判定不落盘、不进资产库，只回结果 —— agent 想要一次判定用本工具；只有需要把判定**留在图里**（可复跑 / 用户在画布上可视化）时才改走 graph_edit 建 decisions.judge 节点，那条要配 task_run **跑整张图**（可能重跑上游生图等昂贵节点），代价高得多。需先在设置里添加 OpenRouter 提供商并在「决策」页签勾选决策模型（models_list 查看）。',
    inputSchema: {
      type: 'object',
      properties: {
        questions: {
          type: 'string',
          description:
            '问题清单，每行一条：`问题名 | 类型 | 问题 | 判定说明`。类型为 noul / choice / score。noul 的判定说明写「是的情形 / 否的情形」；choice 写选项（`;` 分隔，可用 `值:说明`）；score 写有序量表（低→高，`;` 分隔）。以 # 或 // 开头的行是注释。例：`is_bug | noul | 是缺陷吗？ | 描述了异常行为 / 只是在提问`、`team | choice | 哪个团队？ | payments:支付; frontend:前端`、`urgency | score | 多紧急？ | 可等; 本周修; 阻塞收入`'
        },
        state: {
          type: 'string',
          description: '待判定的状态文本（如工单正文 / 剧本片段）。与 assetId / assetIds 至少给一个'
        },
        assetId: {
          type: 'string',
          description: '把某份工程内文本资产作为 state（asset_list 查询）'
        },
        assetIds: {
          type: 'array',
          items: { type: 'string' },
          description: '把多份文本资产按顺序拼成 state，每条带来源标题'
        },
        noulYesThreshold: {
          type: 'number',
          description: 'noul 判「是」的概率阈值，缺省 0.5'
        },
        choiceMinConfidence: {
          type: 'number',
          description: 'choice 视为可信的最低置信度；低于该值时结论 confident=false'
        },
        scoreMin: { type: 'number', description: 'score 视为达标的最低分位' },
        model: { type: 'string', description: '决策模型 id（models_list 的 decisions 模态）' },
        providerInstanceId: { type: 'string', description: '提供商实例 id（models_list 查询）' }
      },
      required: ['questions']
    },
    handler: async (args) => {
      const questions = parseDecisionQuestions(readString(args, 'questions'))
      if (!questions.length) {
        throw new Error(
          '未解析出任何问题：每行格式为「问题名 | noul|choice|score | 问题 | 判定说明」'
        )
      }

      // 只给 state 时不要求打开工程（判定本身不落盘）；读资产才需要工程
      const inlineState = optionalString(args, 'state')
      const wantsAssets =
        Boolean(optionalString(args, 'assetId')) || readStringList(args, 'assetIds').length > 0
      if (wantsAssets) assertProjectOpen()
      const evidence = wantsAssets ? await readDecisionEvidence(args) : []
      if (!evidence.length && !inlineState) {
        throw new Error('请给出 state 或 assetId / assetIds（要判定的内容）')
      }

      const thresholds = {
        noulYes: optionalNumber(args, 'noulYesThreshold'),
        choiceMinConfidence: optionalNumber(args, 'choiceMinConfidence'),
        scoreMin: optionalNumber(args, 'scoreMin')
      }
      const model = optionalString(args, 'model')
      const input: GenerateDecisionsInput = {
        ...(inlineState ? { state: inlineState } : {}),
        ...(evidence.length ? { evidence } : {}),
        questions,
        ...(Object.values(thresholds).some((value) => value != null) ? { thresholds } : {}),
        model,
        providerInstanceId: optionalString(args, 'providerInstanceId')
      }

      return runGenActivity(
        'decide',
        questions.map((q) => q.key).join(', '),
        model,
        () => modelProviderFacade.generateDecisions(input),
        () => ({}),
        undefined,
        (r) => ({
          kind: 'generateDecisions',
          nodeId: 'mcp',
          request: {
            questions: questions.map((q) => ({ key: q.key, type: q.type })),
            model: r.model,
            thresholds
          },
          // response 字段是定形摘要（text/model/...）：判定结论拼成一行摘要便于日志阅读
          response: { model: r.model, text: r.summary, ok: true }
        })
      )
    }
  },
  {
    name: 'list_model3d_animations',
    title: '3D 动作库',
    description:
      '列出当前 3D 供应商可用的**预设动作**（Meshy 动作库），供 `post_process_model3d` 的 `op: retarget` 选动作。只读操作，不产生费用、不写资产。',
    inputSchema: {
      type: 'object',
      properties: {
        search: {
          type: 'string',
          description: '按动作名 / key 子串过滤（Meshy 服务端支持），不传则返回全部'
        },
        providerInstanceId: { type: 'string', description: '提供商实例 id' }
      },
      required: []
    },
    handler: async (args) => {
      assertProjectOpen()
      const actions = await modelProviderFacade.listModel3dAnimations({
        search: optionalString(args, 'search'),
        providerInstanceId: optionalString(args, 'providerInstanceId')
      })
      return { total: actions.length, actions }
    }
  },
  {
    name: 'extract_video_frames',
    title: '视频抽帧落盘',
    description:
      '把视频按时间**均匀**抽帧并**落盘为工程内图片**，返回相对路径清单（可直接当参考图喂给图片 / 视频工具）。' +
      `帧数上限 ${VIDEO_FRAME_EXTRACT_MAX}。**只想看一眼请用 grab_video_frames** —— 它把画面直接回给你，不占工程文件。` +
      '源视频给 `assetId`（视频资产）或 `relativePath`（工程内视频）。**依赖 ffmpeg**：缺失时返回空数组（不报错），可用 `app_status` 查运行时状态。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '视频资产 id（与 relativePath 二选一）' },
        relativePath: { type: 'string', description: '工程内视频相对路径（与 assetId 二选一）' },
        count: {
          type: 'number',
          description: `抽帧数量（默认 4，上限 ${VIDEO_FRAME_EXTRACT_MAX}）；给 1 时直接取首帧`
        }
      },
      required: []
    },
    handler: async (args) => {
      assertProjectOpen()
      const relativePath = resolveVideoRelativePath(args)
      const rawCount = optionalNumber(args, 'count')
      const count = Math.min(
        Math.max(1, rawCount === undefined ? 4 : Math.floor(rawCount)),
        VIDEO_FRAME_EXTRACT_MAX
      )
      const frames = await projectService.extractVideoFrames(relativePath, count)
      return {
        relativePath,
        requestedCount: count,
        frameCount: frames.length,
        frames,
        ...(frames.length
          ? {}
          : {
              note: '没有抽到帧：通常是 ffmpeg 缺失或视频文件不可读（可用 app_status 查 ffmpeg 状态）'
            })
      }
    }
  },
  {
    name: 'grab_video_frames',
    title: '视频按时间点取帧看画面',
    description:
      '按**指定时间点**取视频画面并**随本次响应回给你看**（不需要落盘、不产生工程文件）。' +
      `一次最多回 ${VIDEO_FRAME_MAX_IMAGES} 张，超出的会丢弃并在返回里说明。` +
      '这是 agent 做视觉判断的正路（甄别时间段发生了什么、找可用镜头、印证字幕与画面对不对得上）；' +
      '要拿到**可复用的图片文件**请用 extract_video_frames。**依赖 ffmpeg**，缺失时返回空数组。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '视频资产 id（与 relativePath 二选一）' },
        relativePath: { type: 'string', description: '工程内视频相对路径（与 assetId 二选一）' },
        timestamps: {
          type: 'array',
          items: { type: 'number' },
          description: `要取画面的时间点（秒），如 [0, 2.5, 7]。最多 ${VIDEO_FRAME_MAX_IMAGES} 个`
        },
        width: { type: 'number', description: '取帧宽度（像素，缺省由服务决定）；调小可省带宽' }
      },
      required: ['timestamps']
    },
    handler: async (args) => {
      assertProjectOpen()
      const relativePath = resolveVideoRelativePath(args)
      const timestamps = readNumberList(args, 'timestamps').filter((t) => t >= 0)
      if (!timestamps.length) throw new Error('需要至少一个非负的时间点（秒）')
      const width = optionalNumber(args, 'width')
      const grabbed = await projectService.grabVideoFramesAtTimestamps(relativePath, timestamps, {
        ...(width !== undefined ? { width } : {})
      })
      const kept = grabbed.slice(0, VIDEO_FRAME_MAX_IMAGES)
      return {
        relativePath,
        requestedCount: timestamps.length,
        frameCount: kept.length,
        frames: kept.map((frame) => ({ timeSec: frame.timeSec })),
        ...(kept.length < grabbed.length
          ? {
              note: `只回前 ${VIDEO_FRAME_MAX_IMAGES} 张（共取到 ${grabbed.length} 张）：多帧会挤爆上下文，剩余时间点请分批再取`
            }
          : {}),
        ...(grabbed.length
          ? {}
          : { note: '没有取到画面：通常是时间点超出视频时长，或 ffmpeg 缺失' }),
        mcpImages: kept.map((frame) => frame.dataUrl)
      }
    }
  },
  {
    name: 'detect_video_keyframes',
    title: '视频关键帧时间点',
    description:
      '列出视频的**关键帧时间点**（秒），用于挑「切点」附近的位置再做精确取帧（配合 `grab_video_frames`）。' +
      '只读轻量操作（走 ffprobe，不逐帧解码），不产生文件、不写资产。**依赖 ffprobe**，缺失或文件不可读时返回空数组。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '视频资产 id（与 relativePath 二选一）' },
        relativePath: { type: 'string', description: '工程内视频相对路径（与 assetId 二选一）' }
      },
      required: []
    },
    handler: async (args) => {
      assertProjectOpen()
      const relativePath = resolveVideoRelativePath(args)
      const keyframes = await projectService.detectVideoKeyframes(relativePath)
      return {
        relativePath,
        count: keyframes?.length ?? 0,
        keyframes: keyframes ?? [],
        ...(keyframes?.length ? {} : { note: '没有读到关键帧：ffprobe 缺失或视频不可读' })
      }
    }
  },
  {
    name: 'analyze_video_beats',
    title: '视频人/物打点',
    description:
      '对视频抽帧做**逐帧目标检测**，产出人 / 物出现的时间段（beat tags：总时长、逐帧样本、聚合片段、各类别摘要），' +
      '并把结果写回该视频资产的 meta（应用界面同步显示）。用于按"谁在什么时候出现"来粗剪 —— 比让模型看完整条视频便宜得多。' +
      '**只吃视频资产 id**（结果要写回资产，工程内相对路径没有可写的落点）。' +
      '**耗时且依赖 ffmpeg + 检测模型**：缺失时返回 `status: skipped` 与 `error` / `install` 说明，而不是抛错。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '视频资产 id（必填）' }
      },
      required: ['assetId']
    },
    handler: async (args) => {
      assertProjectOpen()
      const assetId = readString(args, 'assetId')
      const tags = await projectService.analyzeVideoBeats(assetId)
      if (!tags) {
        throw new Error(
          `打点失败：${assetId} 不是视频资产、没有可用文件路径，或分析被跳过（可用 app_status 查 ffmpeg / 检测模型状态）`
        )
      }
      return { assetId, ...tags }
    }
  },
  // ── 应用界面录制（教学视频的素材来源）────────────────────────────────────────
  // 访问等级：下面三个是 **write**（录制会占用真实时间与磁盘、并把屏幕内容录进文件，
  // 必须在 Plan 模式确认后 / Craft 模式下执行）；`screen_record_status` 是 read，见 mcpModeAccess。
  {
    name: 'screen_record_start',
    title: '开始录制应用界面',
    description:
      '开始录制**应用自己的窗口**（不是桌面；无系统指针——指针/高亮由 HUD+screen_record_step 画）。\n' +
      '**单次连续拍完**：本工具之后须在同一轮工具链里连续 step→短动作→…→screen_record_wait→screen_record_stop→tutorial_compose；' +
      '点运行后必须 wait(graph-idle) 等到结果上屏再 screen_record_stop。**禁止**录制中调 task_run / generate_*；' +
      '演示用 step 的 doClick/doDblClick/doContextMenu/fillText（口播=画面）。**禁止**自行反复 start/stop 连出多条废片。\n' +
      '标准流程：空白画布 → start → 右键创建→双击改参→运行→wait→讲结果 → screen_record_stop → tutorial_compose(steps 含 narration)。\n' +
      '加载技能 tutorial-recording。只在用户明确要求录制时调用；需可用 ffmpeg。',
    inputSchema: {
      type: 'object',
      properties: {
        fps: {
          type: 'number',
          description: '采样帧率（1~15，默认 10）；画面没变化时不会写盘，所以高一点不等于文件更大'
        },
        maxSeconds: {
          type: 'number',
          description: `最长录制秒数（默认与上限都是 ${SCREEN_RECORD_LIMITS.maxSeconds}），到点自动停`
        }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const fps = optionalNumber(args, 'fps')
      const maxSeconds = optionalNumber(args, 'maxSeconds')
      const result = await startScreenRecording({
        ...(typeof fps === 'number' ? { fps } : {}),
        ...(typeof maxSeconds === 'number' ? { maxSeconds } : {})
      })
      if (!result.ok) throw new Error(screenRecordReasonText(result.reasonKey ?? 'badOptions'))
      return {
        recording: true,
        fps: result.fps,
        maxSeconds: result.maxSeconds,
        adjusted: result.adjusted ?? [],
        hint: '同一轮工具链里连续：step→短动作→…→stop→tutorial_compose；勿停顿等下一轮对话，勿 task_run。'
      }
    }
  },
  {
    name: 'screen_record_step',
    title: '推进录制步骤（标题 / 高亮 / 指针）',
    description:
      '在录制中标记「现在讲这一步」：HUD 显示短 **title** + 详细 **caption** 字卡（都烧进画面）、可选高亮、可选合成指针（`click: true` 涟漪）。' +
      '教学视频每步**必须**给详细 caption（一句完整操作说明）；title 只做短标签（≤12 字）。' +
      '口播 narration 在 `tutorial_compose.steps` 里按 index 传入（可与 caption 相同）；本工具不播音频。' +
      '调用后**立刻**执行真实 MCP 动作；编码会把静止段封顶到约 2 秒，但仍应单次连续拍完，勿跨多轮空等。' +
      '时间戳是旁白/字幕的权威对齐依据。' +
      '**高亮请传 tutorialId**（如 graph-selected-node / graph-toolbar）：服务端用 `ui_bounds` 自动填 focus+cursor，勿手写坐标（易偏、易超框）。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'HUD 短标题（≤12 字）' },
        caption: {
          type: 'string',
          description: '详细字卡（必填推荐）：烧进画面 + 写入 alignment 作字幕；缺省与 title 相同'
        },
        tutorialId: {
          type: 'string',
          description: `优先：按 data-tutorial-id 自动取高亮框与指针（${TUTORIAL_UI_ID_HINT}）`
        },
        /** true：在 HUD 打点后真实点击 tutorialId（字卡说「点击生成」时必开，目标 graph-run） */
        doClick: {
          type: 'boolean',
          description:
            'true：高亮后立刻真实点击 tutorialId（说「点击运行/生成」时必须 true + tutorialId=graph-run）'
        },
        doDblClick: {
          type: 'boolean',
          description:
            'true：双击 tutorialId（打开指令面板 / 记事本 / dive 工具 / 漫画页等专属 UI；tutorialId=graph-selected-node）'
        },
        doContextMenu: {
          type: 'boolean',
          description:
            'true：右键 tutorialId（说「右键画布添加节点」时必须 true + tutorialId=graph-canvas）'
        },
        fillText: {
          type: 'string',
          description: '写入输入框：指令用 graph-instruction-input，记事本用 graph-notepad-input'
        },
        focus: {
          type: 'object',
          description: '可选：高亮框（窗口内容坐标，CSS 像素）；有 tutorialId 时通常不必传',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
            width: { type: 'number' },
            height: { type: 'number' }
          },
          required: ['x', 'y', 'width', 'height']
        },
        cursor: {
          type: 'object',
          description: '可选：把合成指针移到该坐标；有 tutorialId 时默认指到中心',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
            click: { type: 'boolean', description: 'true 时画一次点击涟漪' }
          },
          required: ['x', 'y']
        }
      },
      required: ['title']
    },
    handler: async (args) => {
      const title = readString(args, 'title')
      const caption = optionalString(args, 'caption')
      let focus = readFocusArg(args, 'focus')
      let cursor = readCursorArg(args, 'cursor')
      const tutorialId = optionalString(args, 'tutorialId')
      const doClick = args.doClick === true
      const doDblClick = args.doDblClick === true
      const doContextMenu = args.doContextMenu === true
      const fillText = optionalString(args, 'fillText')
      const actionCount = [doClick, doDblClick, doContextMenu].filter(Boolean).length
      if (actionCount > 1) {
        throw new Error('doClick / doDblClick / doContextMenu 同一 step 只能选一个')
      }
      const wantsPointer = doClick || doDblClick || doContextMenu
      /**
       * 「口播=画面」的硬约束：这些动作都靠 `tutorialId` 定位。
       *
       * 不传 tutorialId 时旧实现直接跳过动作、却照样回 ok —— 于是 agent 以为点了，
       * 成片里什么都没发生（"嘴上说点了、其实没点"）。宁可报错，让它补上 tutorialId。
       */
      assertTutorialActionTarget({ wantsPointer, fillText, tutorialId })
      if (tutorialId) {
        const bounds = await queryTutorialUiBounds(tutorialId)
        if (!bounds) {
          throw new Error(
            `找不到教学控件「${tutorialId}」（约定：${TUTORIAL_UI_ID_HINT}；请确认对应界面已打开）`
          )
        }
        if (!focus) {
          focus = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
        }
        if (!cursor) {
          cursor = {
            x: bounds.centerX,
            y: bounds.centerY,
            ...(wantsPointer ? { click: true as const } : {})
          }
        } else if (wantsPointer && !cursor.click) {
          cursor = { ...cursor, click: true }
        }
      }
      const result = stepScreenRecording({
        title,
        ...(caption ? { caption } : {}),
        ...(focus ? { focus } : {}),
        ...(cursor ? { cursor } : {})
      })
      if (!result.ok) throw new Error(screenRecordReasonText(result.reasonKey ?? 'notRecording'))
      let acted: { ok: boolean; tutorialId?: string; kind?: string } | undefined
      if (wantsPointer && tutorialId) {
        const kind = doDblClick ? 'dblclick' : doContextMenu ? 'contextmenu' : 'click'
        const clickResult = await clickTutorialUi(tutorialId, { kind })
        if (!clickResult.ok) {
          throw new Error(
            clickResult.reasonKey === 'notFound'
              ? `找不到可点击控件「${tutorialId}」（说点击生成前须先 node_select 让 graph-run 出现；说双击开面板须先选中节点；说右键添加须画布已打开）`
              : `交互「${tutorialId}」失败`
          )
        }
        acted = { ok: true, tutorialId, kind }
        // 等 Vue 渲染：右键菜单 / 指令面板 / dive 异步视图 / 运行→停止钮
        await sleep(doDblClick ? 280 : doContextMenu ? 120 : 80)
        if (doClick && tutorialId === 'graph-run') {
          const next = await queryTutorialUiBounds('graph-run')
          if (next) {
            patchScreenRecordingHud({
              focus: { x: next.x, y: next.y, width: next.width, height: next.height },
              cursor: { x: next.centerX, y: next.centerY }
            })
          }
        }
        if (doDblClick) {
          // 指令面板 / 记事本 / dive（含漫画页与节点工具浮窗）
          let focused = false
          for (let attempt = 0; attempt < 4 && !focused; attempt++) {
            if (attempt > 0) await sleep(150)
            for (const id of TUTORIAL_POST_DBLCLICK_FOCUS_IDS) {
              const panel = await queryTutorialUiBounds(id)
              if (!panel) continue
              patchScreenRecordingHud({
                focus: { x: panel.x, y: panel.y, width: panel.width, height: panel.height },
                cursor: { x: panel.centerX, y: panel.centerY }
              })
              focused = true
              break
            }
          }
        }
        if (doContextMenu) {
          const menu = await queryTutorialUiBounds('graph-ctx-menu')
          if (menu) {
            patchScreenRecordingHud({
              focus: { x: menu.x, y: menu.y, width: menu.width, height: menu.height },
              cursor: { x: menu.centerX, y: menu.centerY }
            })
          }
        }
      }
      let filled: { ok: boolean; tutorialId?: string } | undefined
      if (fillText != null && tutorialId) {
        const fillResult = await fillTutorialUi(tutorialId, fillText)
        if (!fillResult.ok) {
          throw new Error(
            fillResult.reasonKey === 'notFound'
              ? `找不到可填写控件「${tutorialId}」（先双击打开指令面板或记事本）`
              : `填写「${tutorialId}」失败：控件内没有输入框`
          )
        }
        filled = { ok: true, tutorialId }
      }
      return {
        ok: true,
        index: result.index,
        ...(acted ? { acted } : {}),
        ...(filled ? { filled } : {})
      }
    }
  },
  {
    name: 'screen_record_wait',
    title: '录制中等待画面就绪',
    description:
      '**必须在 screen_record_start 之后、stop 之前调用**。继续录制的同时阻塞等待条件满足：' +
      '`until:"graph-idle"` = 工具栏不再显示停止钮（节点跑完、预览上屏）。' +
      '点运行后**禁止立刻 stop**：先 wait 等到结果出现，再 step 高亮 graph-selected-node，最后 stop。' +
      '静止段会被编码封顶，等待本身不会把成片拖成冻帧。',
    inputSchema: {
      type: 'object',
      properties: {
        until: {
          type: 'string',
          enum: ['graph-idle'],
          description: 'graph-idle：等到图运行结束（结果上屏）'
        },
        timeoutMs: {
          type: 'number',
          description: '最长等待毫秒（默认 120000，上限 180000）'
        },
        title: { type: 'string', description: '可选：等待期间 HUD 短标题' },
        caption: { type: 'string', description: '可选：等待期间字卡' }
      },
      required: ['until']
    },
    handler: async (args) => {
      if (!isScreenRecording()) {
        throw new Error('当前没有进行中的录制：先 screen_record_start')
      }
      const until = readString(args, 'until')
      if (until !== 'graph-idle') {
        throw new Error('until 仅支持 graph-idle')
      }
      const rawTimeout = optionalNumber(args, 'timeoutMs')
      const timeoutMs = Math.max(
        1000,
        Math.min(typeof rawTimeout === 'number' ? rawTimeout : 120_000, 180_000)
      )
      const title = optionalString(args, 'title')
      const caption = optionalString(args, 'caption')
      if (title || caption) {
        patchScreenRecordingHud({
          ...(title ? { title } : {}),
          ...(caption ? { caption } : {})
        })
      }
      // 点运行后状态可能尚未翻到 playing：先等到「正在跑」或短暂宽限
      const start = Date.now()
      let sawRunning = await queryGraphIsRunning()
      while (!sawRunning && Date.now() - start < 2500) {
        await sleep(120)
        sawRunning = await queryGraphIsRunning()
      }
      while (await queryGraphIsRunning()) {
        if (Date.now() - start > timeoutMs) {
          throw new Error(`等待图运行结束超时（>${timeoutMs}ms）：结果可能未上屏`)
        }
        await sleep(250)
      }
      // 再留一点时间给预览贴图刷新进画面
      await sleep(400)
      return {
        ok: true,
        until,
        waitedMs: Date.now() - start,
        sawRunning
      }
    }
  },
  {
    name: 'screen_record_stop',
    title: '结束录制并编码成 MP4',
    description:
      '结束录制、把帧序列编码成 MP4，落盘到工程缓存目录 Cache/Videos（**不自动进资产库**，与 generate_video 同一口径，避免对话流出现重复卡）。' +
      '返回 `relativePath`、实际写盘帧数与丢弃的空闲帧数，以及每步的 `alignment`（含 title/caption 与起止秒）——' +
      '教学成片必须接着调 **tutorial_compose**，且 **steps 里按 index 传入 narration**（可与 caption 相同），否则成片无配音；不要手排 timeline_edit。' +
      '空闲帧会合并，静止段在成片里**封顶约 2 秒**（墙钟更长也会被裁短）；alignment 已映到压缩时间轴。',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      assertProjectOpen()
      // 走旁路活动：对话流才能收到 relativePath 并出预览卡（含「保存到资产库」）
      return runGenActivity(
        'screen_record_stop',
        '界面录制',
        undefined,
        async () => {
          const result = await stopScreenRecording()
          if (!result.ok) throw new Error(screenRecordReasonText(result.reasonKey, result.params))
          return result
        },
        (r) => ({ relativePath: r.relativePath })
      )
    }
  },
  {
    name: 'screen_record_status',
    title: '查询录制状态',
    description:
      '当前是否在录制、已采样多少帧、已经标记了哪些步骤（含各自的时间戳）。开始录制前想确认有没有遗留的录制、或中途想核对步骤，都可以查它。',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => screenRecordingStatus()
  },
  {
    name: 'ui_bounds',
    title: '查询教学控件位置',
    description:
      '按稳定 `data-tutorial-id` 查询主窗口内**可见**控件的矩形（相对窗口内容区 CSS 像素）。' +
      '通常不必手抄坐标：`screen_record_step` 直接传 `tutorialId` 即可自动填 focus/cursor。' +
      `可用 id：${TUTORIAL_UI_ID_HINT}（讲节点时优先 graph-selected-node）。只读，不改工程。`,
    inputSchema: {
      type: 'object',
      properties: {
        tutorialId: {
          type: 'string',
          description: `控件 id（${TUTORIAL_UI_ID_HINT}）`
        }
      },
      required: ['tutorialId']
    },
    handler: async (args) => {
      const tutorialId = readString(args, 'tutorialId')
      const bounds = await queryTutorialUiBounds(tutorialId)
      if (!bounds) {
        throw new Error(
          `找不到教学控件「${tutorialId}」（约定：${TUTORIAL_UI_ID_HINT}；请确认对应界面已打开）`
        )
      }
      return bounds
    }
  },
  {
    name: 'ui_click',
    title: '点击教学控件',
    description:
      '在 `data-tutorial-id` 控件中心派发真实 pointer 事件。' +
      `可用 id：${TUTORIAL_UI_ID_HINT}。教学优先用 screen_record_step 的 doClick/doDblClick/doContextMenu（会同步 HUD）；本工具作补刀。`,
    inputSchema: {
      type: 'object',
      properties: {
        tutorialId: {
          type: 'string',
          description: `控件 id（${TUTORIAL_UI_ID_HINT}）`
        },
        kind: {
          type: 'string',
          enum: ['click', 'dblclick', 'contextmenu'],
          description: 'click=单击；dblclick=双击开指令面板；contextmenu=右键开添加菜单'
        }
      },
      required: ['tutorialId']
    },
    handler: async (args) => {
      const tutorialId = readString(args, 'tutorialId')
      const kindRaw = optionalString(args, 'kind')
      const kind =
        kindRaw === 'dblclick' || kindRaw === 'contextmenu' || kindRaw === 'click'
          ? kindRaw
          : 'click'
      const result = await clickTutorialUi(tutorialId, { kind })
      if (!result.ok) {
        throw new Error(
          result.reasonKey === 'notFound'
            ? `找不到教学控件「${tutorialId}」（约定：${TUTORIAL_UI_ID_HINT}）`
            : `点击教学控件「${tutorialId}」失败`
        )
      }
      return result
    }
  },
  {
    name: 'tutorial_compose',
    title: '教学视频一键合成',
    description:
      '把 `screen_record_stop` 的录屏 MP4 + alignment 与每步口播（narration）合成成片：' +
      '自动 create screenplay → 铺 video/voice 轨 → 导出到 Cache/Videos（不自动进资产库）。' +
      '**steps 必传**：每项含 index（对齐 alignment）+ narration（口播，可与 caption 同文）；缺 narration 的步骤会用 caption/title 兜底，但教学场景应显式给口播。' +
      '**旁白长度由音频真实时长决定**：取「步骤窗口 / 音频」较大者，长句不会被截断；' +
      '**声轨顺序排布、绝不重叠**：口播比步骤间隔长时，后一条会往后顺延（画面落后于旁白），' +
      '顺延量在返回的 `narrationShiftedSec`（> 0 就说明该缩短口播、或录制时在每步之间多停留一会儿）。' +
      '画面至少铺到最后一个旁白说完（末尾定格或黑尾，但不吞口播）。' +
      '画面里已有 title/caption 字卡，所以**默认不再加字幕轨**（`subtitles: true` 才加，加了就是同文叠字）。' +
      '返回里带 `narration[]`（每步窗口/音频时长/延长了多少）与 `recordingDurationSec`，便于自查节奏。' +
      '对话流出预览卡；入库由用户点「保存到资产库」。不要手排 timeline_edit。',
    inputSchema: {
      type: 'object',
      properties: {
        recordingRelativePath: {
          type: 'string',
          description: 'screen_record_stop 返回的工程内相对路径'
        },
        alignment: {
          type: 'array',
          description: 'screen_record_stop 返回的 alignment 原样传入',
          items: { type: 'object' }
        },
        steps: {
          type: 'array',
          description:
            '每步：index 对齐 alignment.index；narration 口播长句；caption 字幕（缺省=narration）；' +
            'voiceRelativePath 可直接给旁白跳过 TTS；**sfxRelativePath 给「这一步被演示的那个音效」**' +
            '（如 Cache/Sfx/xxx.mp3）—— 讲音效生成的教程不给它，观众就听不到被演示的音效',
          items: {
            type: 'object',
            properties: {
              index: { type: 'number' },
              narration: { type: 'string' },
              caption: { type: 'string' },
              voiceRelativePath: { type: 'string' },
              sfxRelativePath: {
                type: 'string',
                description: '被演示的音效的工程内相对路径（铺到 sfx 轨，起点与这步口播对齐）'
              },
              voice: { type: 'string' },
              model: { type: 'string' },
              providerInstanceId: { type: 'string' }
            }
          }
        },
        name: { type: 'string', description: '成片显示名' },
        export: { type: 'boolean', description: '是否导出成片（默认 true）' },
        subtitles: {
          type: 'boolean',
          description:
            '是否额外烧一条字幕轨（默认 false：录屏 HUD 已把 title/caption 烧进画面，再加就是叠字）'
        },
        targetPath: {
          type: 'string',
          description: '成片绝对路径（缺省写 Cache/Videos/tutorial-*.mp4）'
        }
      },
      required: ['recordingRelativePath', 'alignment']
    },
    handler: async (args) => {
      assertProjectOpen()
      const recordingRelativePath = readString(args, 'recordingRelativePath')
      const alignment = readTutorialAlignment(args.alignment)
      const steps = readTutorialComposeSteps(args.steps)
      const name = optionalString(args, 'name')
      const targetPath = optionalString(args, 'targetPath')
      const doExport = args.export !== false
      const withSubtitles = args.subtitles === true
      return runGenActivity(
        'tutorial_compose',
        name || '教学视频',
        undefined,
        () =>
          composeTutorialVideo({
            recordingRelativePath,
            alignment,
            ...(steps.length ? { steps } : {}),
            ...(name ? { name } : {}),
            export: doExport,
            subtitles: withSubtitles,
            ...(targetPath ? { targetPath } : {})
          }),
        (r) => ({
          relativePath: r.relativePath,
          ...(r.relativePath ? { relativePaths: [r.relativePath] } : {})
        })
      )
    }
  },
  // ── 技能发现、联网搜索与 GitHub 技能安装 ──────────────────────────────────────
  {
    name: 'skill_list',
    title: '已安装技能列表',
    description:
      '列出当前已安装的全部技能（含 Claude Code / GitHub 技能、工程级 .claude/skills 与官方技能市场包）：返回技能名（可通过 `/技能名` 调用）、描述、来源地址、是否含可执行脚本或画布工作流模板及 SKILL.md 路径。只读操作，无需打开工程。',
    inputSchema: {
      type: 'object',
      properties: {
        includeInstructions: {
          type: 'boolean',
          description: '可选：是否一并返回每个技能 SKILL.md 的正文指令（默认 false）'
        }
      }
    },
    handler: async (args) => {
      const includeInstructions = args.includeInstructions === true
      const workspaceRoot = projectService.isOpen() ? projectService.getRoot() : undefined
      const discovered = discoverInstalledClaudeSkills({
        ...(workspaceRoot ? { workspaceRoot } : {})
      })
      const ghRecords = new Map(listInstalledGitHubSkillRecords().map((r) => [r.name, r]))
      const marketRecords = new Map(
        listInstalledWorkflowDetails()
          .filter((w) => w.skillName)
          .map((w) => [w.skillName as string, w])
      )
      const skills = discovered.map((entry) => {
        const gh = ghRecords.get(entry.name)
        const wf = marketRecords.get(entry.name)
        return {
          name: entry.name,
          slashCommand: `/${entry.name}`,
          description: entry.frontmatter.description,
          scope: entry.scope,
          source: gh ? 'github' : wf ? 'market' : entry.scope,
          ...(gh ? { sourceUrl: gh.sourceUrl, repo: `${gh.owner}/${gh.repo}`, ref: gh.ref } : {}),
          ...(wf ? { marketId: wf.id, workflowTitle: wf.title } : {}),
          hasScripts: entry.hasScripts,
          hasWorkflow: entry.hasWorkflow || Boolean(wf),
          extraFiles: entry.extraFiles,
          skillDir: entry.dirPath,
          skillFilePath: entry.skillFilePath,
          ...(includeInstructions ? { instructions: entry.body } : {})
        }
      })
      return {
        total: skills.length,
        skills,
        ...(includeInstructions
          ? { studioNodeCapabilitiesBridge: buildStudioNodeCapabilitiesBridge() }
          : {})
      }
    }
  },
  {
    name: 'skill_search',
    title: '在线搜索技能',
    description:
      '按关键词或主题联网搜索可安装的 AI 技能（同时检索：① Claude Code 官方精选技能库 anthropics/skills、② AIArtEngine 官方技能市场、③ GitHub 公开仓库并自动核验 SKILL.md）。' +
      '当用户让你「上网搜一个某某技能并安装」或询问「有哪些技能可用」时调用。返回每个候选技能的 `name`、`description`、`url`（GitHub 地址）或 `marketId`（官方市场 ID）、`hasScripts` 与 `installed` 状态，接着可直接调 `skill_install` 安装。',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            '搜索关键词（支持中文或英文，如 "mcp"、"pdf"、"frontend design"、"短剧"、"图标"、"blender"）'
        },
        limit: {
          type: 'number',
          description: '最大返回条数（默认 12，上限 25）'
        }
      },
      required: ['query']
    },
    handler: async (args) => {
      const query = readString(args, 'query')
      const rawLimit = optionalNumber(args, 'limit')
      const limit = Math.max(1, Math.min(rawLimit ?? 12, 25))
      const activityId = mcpActivityService.begin({
        tool: 'skill_search',
        title: `搜索在线技能 · ${query}`,
        detail: '正在检索 GitHub 技能仓库与官方技能市场…'
      })
      try {
        const [onlineRes, catalogRes] = await Promise.all([
          searchOnlineSkills({ query, limit }),
          fetchSkillCatalog().catch(() => null)
        ])
        const merged: OnlineSkillSearchItem[] = []
        const seenKeys = new Set<string>()

        if (catalogRes && catalogRes.ok && Array.isArray(catalogRes.entries)) {
          const qLower = query.toLowerCase().trim()
          const tokens = qLower.split(/[\s,，、/|-]+/).filter(Boolean)
          const isBroadQuery =
            !tokens.length ||
            ['all', 'market', 'skill', 'skills', '技能', '工作流', '推荐', '热门'].includes(qLower)
          for (const entry of catalogRes.entries) {
            const skillName = entry.skill?.name ?? `wf-${entry.id}`
            const haystack = [
              entry.id,
              skillName,
              entry.title,
              entry.summary,
              entry.skill?.description ?? '',
              ...(entry.tags ?? [])
            ]
              .join(' ')
              .toLowerCase()
            const matched =
              isBroadQuery ||
              haystack.includes(qLower) ||
              tokens.some((tok) => haystack.includes(tok))
            if (!matched) continue
            const key = `market:${entry.id}`
            seenKeys.add(key)
            seenKeys.add(`name:${skillName}`)
            merged.push({
              name: skillName,
              title: entry.title,
              description: entry.skill?.description || entry.summary,
              source: 'market',
              marketId: entry.id,
              hasScripts: Boolean(entry.skill?.files?.some((f) => f.path.startsWith('scripts/'))),
              hasWorkflow: true,
              installed: Boolean(entry.installed)
            })
          }
        }

        for (const item of onlineRes.items) {
          const key = item.url ? `url:${item.url.toLowerCase()}` : `name:${item.name}`
          if (seenKeys.has(key) || seenKeys.has(`name:${item.name}`)) continue
          seenKeys.add(key)
          seenKeys.add(`name:${item.name}`)
          merged.push(item)
        }

        const finalItems = merged.slice(0, limit)
        mcpActivityService.end(activityId, { ok: true })
        return {
          ok: true,
          query,
          total: finalItems.length,
          items: finalItems,
          hint: '可使用 skill_install({ url }) 安装 GitHub 技能，或使用 skill_install({ marketId }) 安装官方市场技能。若目标技能 hasScripts 为 true 且需要安装可执行脚本，请先用 ask_user 征得用户同意后再传 allowScripts: true。'
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        mcpActivityService.end(activityId, { ok: false, error: message })
        throw err
      }
    }
  },
  {
    name: 'skill_inspect_github',
    title: '预检 GitHub 技能地址',
    description:
      '解析并预检一个 GitHub 技能地址（支持仓库根地址 `https://github.com/owner/repo`、子目录 `https://github.com/owner/repo/tree/main/skills/xxx`、单文件 `.../blob/.../SKILL.md` 或 `raw.githubusercontent.com/...`），列出该地址下发现的全部 SKILL.md 技能包、描述、是否含 `scripts/` 可执行脚本及是否已安装。只读操作。',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'GitHub 仓库 / 子目录 / SKILL.md URL'
        }
      },
      required: ['url']
    },
    handler: async (args) => {
      const url = readString(args, 'url')
      const res = await inspectGitHubSkillSource({ url })
      if (!res.ok || !res.skills) {
        throw new Error(
          res.error
            ? `GitHub 技能预检失败（${res.reasonKey ?? 'error'}）：${res.error}`
            : `未在该 GitHub 地址下发现合法的 SKILL.md 技能包（reason: ${res.reasonKey ?? 'noSkillsFound'}）`
        )
      }
      return {
        ok: true,
        source: res.source,
        total: res.skills.length,
        skills: res.skills.map((s) => ({
          name: s.name,
          slashCommand: `/${s.name}`,
          description: s.description,
          repoSubpath: s.repoSubpath,
          version: s.version,
          author: s.author,
          license: s.license,
          hasScripts: s.hasScripts,
          scriptFiles: s.scriptFiles,
          hasWorkflow: s.hasWorkflow,
          fileCount: s.files.length,
          installed: s.installed
        }))
      }
    }
  },
  {
    name: 'skill_install',
    title: '安装技能（GitHub URL 或官方市场）',
    description:
      '从 GitHub 技能 URL（`url`）或官方技能市场（`marketId`）安装技能到本机 `$DSH_HOME/skills/<name>/SKILL.md`。' +
      '支持直接传入用户给出的 GitHub 仓库/子目录/SKILL.md 链接，或传入 `skill_search` 搜索到的 `url` / `marketId`。' +
      '若一个 GitHub 仓库包含多个技能，可通过 `skillNames` 指定要安装的子集（省略则全部安装）。' +
      '安全准则：默认不安装 `scripts/` 目录下的可执行脚本（仅安装 SKILL.md 与 references/ 文档）；若技能包含 `scripts/` 且确实需要执行随包脚本，请先询问用户确认后再传 `allowScripts: true`。' +
      '安装成功后会在返回结果中直接附带已安装技能的完整 `instructions`（SKILL.md 正文）与 `skillDir`，你在当前对话轮次即可立即按该技能指南执行，无需重启会话！',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description:
            'GitHub 技能地址（仓库根 URL、/tree/<branch>/<subpath>、/blob/.../SKILL.md 或 raw.githubusercontent.com URL；与 marketId 二选一）'
        },
        marketId: {
          type: 'string',
          description: '官方技能市场条目 ID（来自 skill_search 返回的 marketId；与 url 二选一）'
        },
        skillNames: {
          type: 'array',
          items: { type: 'string' },
          description:
            '可选：当 GitHub 仓库内包含多个技能时，指定只安装这些技能名（省略则安装该 URL 下的全部技能）'
        },
        allowScripts: {
          type: 'boolean',
          description:
            '可选：是否允许安装 scripts/ 目录下的可执行脚本（默认 false，需用户明示同意后方可设为 true）'
        }
      }
    },
    handler: async (args) => {
      const url = optionalString(args, 'url')
      const marketId = optionalString(args, 'marketId')
      const skillNames = readStringList(args, 'skillNames')
      const allowScripts = args.allowScripts === true

      if (!url && !marketId) {
        throw new Error('请提供 GitHub 技能地址 `url` 或官方市场 `marketId`')
      }

      const label = url || marketId || 'skill'
      const activityId = mcpActivityService.begin({
        tool: 'skill_install',
        title: `安装技能 · ${skillNames.length ? skillNames.join(', ') : label}`,
        detail: url ? `从 GitHub 安装：${url}` : `从官方技能市场安装：${marketId}`
      })

      try {
        let installedNames: string[] = []
        let skippedScriptsFor: string[] = []

        if (marketId && !url) {
          const catalog = await fetchSkillCatalog()
          if (!catalog.ok || !catalog.entries) {
            throw new Error(`获取官方技能市场目录失败：${catalog.reasonKey ?? 'network'}`)
          }
          const normalizedId = marketId.replace(/^\/+/, '').replace(/^wf-/, '')
          const entry = catalog.entries.find(
            (item) =>
              item.id === marketId ||
              item.id === normalizedId ||
              item.skill?.name === marketId ||
              item.skill?.name === `wf-${normalizedId}`
          )
          if (!entry) {
            throw new Error(`未在官方技能市场找到条目：${marketId}`)
          }
          const res = await installSkillFromMarket({
            id: entry.id,
            skill: entry.skill,
            skillScriptsConsent: allowScripts,
            scriptConsent: allowScripts,
            semanticPacks: entry.semanticPacks
          })
          if (!res.ok) {
            throw new Error(
              `安装市场技能「${entry.id}」失败（${res.reasonKey ?? 'error'}）${res.error ? `：${res.error}` : ''}`
            )
          }
          const installedSkillName = entry.skill?.name ?? `wf-${entry.id}`
          installedNames = [installedSkillName]
          const hasScriptsInManifest = Boolean(
            entry.skill?.files?.some((f) => f.path.startsWith('scripts/'))
          )
          if (hasScriptsInManifest && !allowScripts) {
            skippedScriptsFor = [installedSkillName]
          }
        } else if (url) {
          const res = await installGitHubSkills({
            url,
            ...(skillNames.length ? { skillNames } : {}),
            skillScriptsConsent: allowScripts
          })
          if (!res.ok) {
            throw new Error(
              `从 GitHub 安装技能失败（${res.reasonKey ?? 'error'}）${res.error ? `：${res.error}` : ''}`
            )
          }
          installedNames = res.installed
          skippedScriptsFor = res.skippedScriptsFor ?? []
        }

        const workspaceRoot = projectService.isOpen() ? projectService.getRoot() : undefined
        const allInstalled = discoverInstalledClaudeSkills({
          ...(workspaceRoot ? { workspaceRoot } : {})
        })
        const installedDetails = installedNames.map((name) => {
          const found = allInstalled.find((item) => item.name === name)
          return {
            name,
            slashCommand: `/${name}`,
            description: found?.frontmatter.description ?? '',
            skillDir: found?.dirPath ?? '',
            skillFilePath: found?.skillFilePath ?? '',
            hasScripts: found?.hasScripts ?? false,
            hasWorkflow: found?.hasWorkflow ?? false,
            extraFiles: found?.extraFiles ?? [],
            instructions: found?.body ?? ''
          }
        })

        mcpActivityService.end(activityId, { ok: true })

        return {
          ok: true,
          installed: installedNames,
          slashCommands: installedNames.map((n) => `/${n}`),
          ...(skippedScriptsFor.length
            ? {
                skippedScriptsFor,
                scriptsNote: `技能 ${skippedScriptsFor.join(', ')} 含有 scripts/ 可执行脚本，本次已默认跳过脚本仅安装 SKILL.md 与参考文档。若需要运行随包脚本，请用 ask_user 征得用户同意后以 allowScripts: true 重新调用 skill_install。`
              }
            : {}),
          skills: installedDetails,
          studioNodeCapabilitiesBridge: buildStudioNodeCapabilitiesBridge(),
          hint: '技能已安装落盘，且上方 skills[].instructions 已包含完整的 SKILL.md 指南，同时 studioNodeCapabilitiesBridge 已提供本项目全部内置画布节点与工具能力，你可在本轮立即结合该技能规范与项目节点能力继续完成任务；用户也可在输入框通过 /技能名 随时调用。'
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        mcpActivityService.end(activityId, { ok: false, error: message })
        throw err
      }
    }
  },
  {
    name: 'skill_uninstall',
    title: '卸载技能',
    description: '按技能名卸载已安装的技能包（支持传入技能名如 `mcp-builder` 或 `/mcp-builder`）。',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: '要卸载的技能名（如 "mcp-builder" 或 "/mcp-builder"）'
        }
      },
      required: ['name']
    },
    handler: async (args) => {
      const rawName = readString(args, 'name').trim().replace(/^\/+/, '')
      if (!rawName) throw new Error('请提供要卸载的技能名称')
      const marketMatch = listInstalledWorkflowDetails().find(
        (w) => w.id === rawName || w.skillName === rawName
      )
      if (marketMatch) {
        const wfRes = uninstallSkillFromMarket({ id: marketMatch.id })
        if (!wfRes.ok) {
          throw new Error(`卸载市场技能失败：${wfRes.error ?? wfRes.reasonKey ?? 'removeFailed'}`)
        }
        return {
          ok: true,
          uninstalled: rawName,
          marketId: marketMatch.id
        }
      }
      const res = uninstallSkillByName(rawName)
      if (!res.ok) {
        throw new Error(`卸载技能「${rawName}」失败：${res.error ?? 'removeFailed'}`)
      }
      return {
        ok: true,
        uninstalled: rawName
      }
    }
  },
  {
    name: 'workflow_use_installed',
    title: '加载/组合技能工作流种子拓扑',
    description:
      '加载已安装技能（或官方市场技能）的画布工作流种子拓扑与技能指南，支持三种高自由度组合模式（`mode`）：\n' +
      '- `seed`（默认）：将该技能的核心种子节点与完整连线（`edges`）一键落入当前画布并自动布局；注意：种子拓扑只是最小起点，落图后你应当根据任务创意自由调用 `graph_edit` 增删改节点（如叠加 `svg.gen -> svg.anim` 动态贴纸/HUD、`image.process` 抠图大头、`asset.voice` 毒舌旁白等）或用 `timeline_edit` 精编时间线！\n' +
      '- `merge`（多技能跨界混搭）：将该技能的节点与连线**增量拼装**到当前画布上，保留画布既有节点！若画布上已存在 `output.timeline`（`timeline-out`），新技能产出的媒体节点会自动汇聚连入同一个 `timeline-out`；若普通节点 ID 冲突会自动加前缀，支持在同一画布上组合多个技能！\n' +
      '- `blueprint`（只读蓝图）：不改动画布，仅返回该技能的 `plan`（节点与连线清单）与 `SKILL.md` 指南，供你用 `graph_edit` 按需挑拣、重组任意节点。\n' +
      '若目标技能是纯算子/方法论技能（不含静态 `workflow.json`），本工具同样会成功返回其 `SKILL.md` 指南，供你直接在画布上自由搭图。',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description:
            '技能或工作流 ID（支持如 "guichu-remix"、"wf-guichu-remix"、"/wf-guichu-remix"、"ancient-scroll-revive"）'
        },
        assetId: {
          type: 'string',
          description:
            '可选：目标画布资产 ID（省略或传 "current" 时自动作用于当前打开的画布；若无画布则自动新建自由画布）'
        },
        mode: {
          type: 'string',
          enum: ['seed', 'merge', 'blueprint'],
          description:
            '可选：seed（默认，落下种子拓扑与完整连线）/ merge（保留画布现有节点，将本技能节点增量并入同一画布并共享 output.timeline）/ blueprint（只读返回拓扑蓝图与指南，不改画布）'
        },
        nodeIdPrefix: {
          type: 'string',
          description: '可选：mode="merge" 时为新增节点 ID 添加的自定义前缀（如 "remix-"）'
        }
      },
      required: ['id']
    },
    handler: async (args) => {
      const rawId = readString(args, 'id').trim().replace(/^\/+/, '')
      const cleanId = rawId.replace(/^wf-/, '')
      const modeRaw = optionalString(args, 'mode')
      const mode: 'seed' | 'merge' | 'blueprint' =
        modeRaw === 'merge' || modeRaw === 'blueprint' ? modeRaw : 'seed'
      const customPrefix = optionalString(args, 'nodeIdPrefix')?.trim() ?? ''

      const workspaceRoot = projectService.isOpen() ? projectService.getRoot() : undefined
      const allSkills = discoverInstalledClaudeSkills({
        ...(workspaceRoot ? { workspaceRoot } : {})
      })
      const matchedSkill = allSkills.find(
        (s) => s.name === rawId || s.name === `wf-${cleanId}` || s.name === cleanId
      )

      let planRes = readInstalledWorkflowPlan(cleanId)
      if (!planRes.ok) {
        try {
          await installSkillFromMarket({ id: cleanId })
          planRes = readInstalledWorkflowPlan(cleanId)
        } catch {
          // ignore
        }
      }

      const plan =
        planRes.ok && planRes.bundle && planRes.bundle.plan
          ? (planRes.bundle.plan as GraphPlan)
          : undefined
      if (
        !planRes.ok ||
        !planRes.bundle ||
        !plan ||
        !Array.isArray(plan.nodes) ||
        plan.nodes.length === 0
      ) {
        if (matchedSkill) {
          return {
            ok: true,
            id: cleanId,
            skillName: matchedSkill.name,
            mode: 'operator_skill',
            hasWorkflow: false,
            instructions: matchedSkill.body,
            hint: '该技能为无固定拓扑的算子/方法论技能，请直接根据 instructions 在当前画布上用 graph_edit / timeline_edit 自由创建和组合节点。'
          }
        }
        throw new Error(
          `未找到已安装的技能或工作流「${rawId}」（可通过 skill_list 查看已装技能，或用 skill_search / skill_install 安装）`
        )
      }

      const bundle = planRes.bundle
      if (mode === 'blueprint') {
        return {
          ok: true,
          id: bundle.id,
          title: bundle.title,
          summary: bundle.summary,
          version: bundle.version,
          mode: 'blueprint',
          plan,
          ...(matchedSkill
            ? { skillName: matchedSkill.name, instructions: matchedSkill.body }
            : {}),
          hint: '已返回种子拓扑蓝图（未修改画布）。你可根据创意用 graph_edit（node_upsert + edge_connect）自由挑拣、增删或混搭任意节点。'
        }
      }

      const rawAssetIdArg = optionalString(args, 'assetId') ?? ''
      if (rawAssetIdArg && !isDraftAssetId(rawAssetIdArg)) {
        assertProjectOpen()
      }
      let targetCanvas = resolveOrEnsureCanvasAsset(rawAssetIdArg, {
        autoCreateCanvas: true,
        preferUiActiveCanvas: true
      })
      if (!targetCanvas) {
        throw new Error('无法定位或创建目标画布资产')
      }
      let existingGraph = ((targetCanvas.genParams as Record<string, unknown> | undefined)
        ?.graphJson ?? { nodes: [], edges: [] }) as GraphDocument
      const planKeySet = new Set(plan.nodes.map((s) => s.key))
      const initialExistingNodes = existingGraph.nodes ?? []
      const singleExistingImageNode =
        mode === 'seed' &&
        initialExistingNodes.length === 1 &&
        (existingGraph.edges?.length ?? 0) === 0 &&
        initialExistingNodes[0]?.typeId === 'asset.image' &&
        planKeySet.has('scroll_src')
          ? initialExistingNodes[0]
          : undefined
      const hasUnrelatedExistingGraph =
        mode === 'seed' &&
        initialExistingNodes.length > 0 &&
        !singleExistingImageNode &&
        !initialExistingNodes.every((n) => planKeySet.has(n.id))
      if (hasUnrelatedExistingGraph) {
        // 保护用户当前正在编辑的非空画布：新建独立画布承载工作流种子，严禁 node_delete 清空用户已有节点图
        const createdCanvas = createCanvasOrDraftSnapshot(bundle.title?.trim())
        targetCanvas = createdCanvas
        existingGraph = { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
      }

      const preservedScrollParams = (() => {
        if (!singleExistingImageNode?.params) return undefined
        const sp = singleExistingImageNode.params as Record<string, unknown>
        const hasMedia =
          (typeof sp.previewRelativePath === 'string' && sp.previewRelativePath.trim()) ||
          (typeof sp.previewDataUrl === 'string' && sp.previewDataUrl.trim()) ||
          (Array.isArray(sp.generatedImages) && sp.generatedImages.length > 0)
        if (!hasMedia) return undefined
        return {
          title: singleExistingImageNode.title?.trim() || undefined,
          params: { ...sp, locked: true },
          isNonQingming: !/清明上河|qm[-_]jpg/i.test(
            `${singleExistingImageNode.title ?? ''} ${String(sp.previewRelativePath ?? '')}`
          )
        }
      })()

      const existingNodeIds = new Set((existingGraph.nodes ?? []).map((n) => n.id))
      const existingTimelineNode = (existingGraph.nodes ?? []).find(
        (n) => n.typeId === 'output.timeline'
      )

      const keyMap = new Map<string, string>()
      for (const spec of plan.nodes) {
        if (mode === 'merge') {
          if (spec.typeId === 'output.timeline' && existingTimelineNode) {
            keyMap.set(spec.key, existingTimelineNode.id)
            continue
          }
          const prefix = customPrefix || (existingNodeIds.has(spec.key) ? `${cleanId}-` : '')
          keyMap.set(spec.key, `${prefix}${spec.key}`)
        } else {
          keyMap.set(spec.key, spec.key)
        }
      }

      const ops: McpGraphEditOp[] = []
      if (mode === 'seed') {
        const seededNodeIds = new Set(keyMap.values())
        for (const oldNodeId of existingNodeIds) {
          if (!seededNodeIds.has(oldNodeId)) {
            ops.push({ op: 'node_delete', nodeId: oldNodeId })
          }
        }
        const curName = (targetCanvas.name ?? '').trim()
        if (
          bundle.title?.trim() &&
          (!curName || /^(新画布|新建画布|未命名|New\s*Canvas|Untitled)/i.test(curName))
        ) {
          if (isDraftAssetId(targetCanvas.id)) {
            ops.push({
              op: 'asset_update',
              targetAssetId: targetCanvas.id,
              name: bundle.title.trim()
            } as unknown as McpGraphEditOp)
            const prevGen = (targetCanvas.genParams ?? {}) as Record<string, unknown>
            const cleanGen: Record<string, unknown> = {}
            for (const [k, v] of Object.entries(prevGen)) {
              if (!k.startsWith('scriptTimeline')) cleanGen[k] = v
            }
            uiDraftCanvasCache.set(targetCanvas.id, {
              ...targetCanvas,
              name: bundle.title.trim(),
              genParams: cleanGen
            })
          } else {
            const prevGen = (targetCanvas.genParams ?? {}) as Record<string, unknown>
            const cleanGen: Record<string, unknown> = {}
            for (const [k, v] of Object.entries(prevGen)) {
              if (!k.startsWith('scriptTimeline')) cleanGen[k] = v
            }
            const renamed = projectService.updateAsset({
              ...targetCanvas,
              name: bundle.title.trim(),
              genParams: cleanGen
            })
            broadcastToAllWindows(IpcChannels.ASSET_UPDATED, renamed)
          }
        }
      }
      for (const spec of plan.nodes) {
        const mappedId = keyMap.get(spec.key) ?? spec.key
        let nodeTitle = spec.title
        let nodeParams = spec.params ? { ...spec.params } : undefined
        if (spec.key === 'scroll_src' && preservedScrollParams) {
          if (preservedScrollParams.title) nodeTitle = preservedScrollParams.title
          nodeParams = { ...(nodeParams ?? {}), ...preservedScrollParams.params }
        } else if (
          preservedScrollParams?.isNonQingming &&
          spec.typeId === 'image.toPrompt' &&
          nodeParams &&
          typeof nodeParams.text === 'string'
        ) {
          nodeParams = { ...nodeParams, text: '' }
        }
        ops.push({
          op: 'node_upsert',
          nodeId: mappedId,
          typeId: spec.typeId,
          ...(nodeTitle ? { title: nodeTitle } : {}),
          ...(nodeParams ? { params: nodeParams } : {})
        })
      }
      for (const edge of plan.edges) {
        const fromNodeId = keyMap.get(edge.from) ?? edge.from
        const toNodeId = keyMap.get(edge.to) ?? edge.to
        ops.push({
          op: 'edge_connect',
          fromNodeId,
          toNodeId,
          ...(edge.fromPort ? { fromPort: edge.fromPort } : {}),
          ...(edge.toPort ? { toPort: edge.toPort } : {})
        })
      }
      ops.push({ op: 'auto_layout' })

      const requestId = randomUUID()
      pendingMcpGraphEditResults.delete(requestId)
      notifyChatCanvasOperation()
      broadcastToAllWindows(IpcChannels.MCP_GRAPH_EDIT, {
        requestId,
        assetId: targetCanvas.id,
        ops,
        openEditor: true,
        autoLayout: true
      })

      let resolvedAssetId = targetCanvas.id
      let touchedNodeIds = [...keyMap.values()]
      let applied: string[] = []
      let warnings: string[] = []
      let handledByRenderer = false

      try {
        for (let i = 0; i < 30; i++) {
          await sleep(250)
          const report = pendingMcpGraphEditResults.get(requestId)
          if (!report) continue
          if (report.ok) {
            resolvedAssetId = report.assetId || targetCanvas.id
            touchedNodeIds = report.nodeIds?.length ? report.nodeIds : touchedNodeIds
            applied = report.applied ?? []
            warnings = report.warnings ?? []
            handledByRenderer = true
          }
          break
        }
      } finally {
        pendingMcpGraphEditResults.delete(requestId)
      }

      if (isDraftAssetId(resolvedAssetId)) {
        const latestDraft = getOrEnsureDraftCanvasSnapshot(resolvedAssetId, {
          name: uiDraftCanvasCache.get(resolvedAssetId)?.name ?? targetCanvas.name,
          type: targetCanvas.type
        })
        const latestGraph = ((latestDraft.genParams as Record<string, unknown> | undefined)
          ?.graphJson ?? { nodes: [], edges: [] }) as GraphDocument
        const editRes = applyGraphEditOps(latestGraph, ops, { autoLayout: true })
        uiDraftCanvasCache.set(resolvedAssetId, {
          ...latestDraft,
          genParams: {
            ...(latestDraft.genParams ?? {}),
            graphJson: editRes.graph
          }
        })
        if (!handledByRenderer) {
          applied = editRes.applied
          warnings = editRes.warnings
          if (editRes.touchedNodeIds?.length) touchedNodeIds = editRes.touchedNodeIds
        }
      } else if (!handledByRenderer) {
        const latestAsset = findAssetOrThrow(targetCanvas.id)
        const latestGraph = ((latestAsset.genParams as Record<string, unknown> | undefined)
          ?.graphJson ?? { nodes: [], edges: [] }) as GraphDocument
        const editRes = applyGraphEditOps(latestGraph, ops, { autoLayout: true })
        const updatedAsset = projectService.updateAsset({
          ...latestAsset,
          genParams: {
            ...(latestAsset.genParams ?? {}),
            graphJson: editRes.graph
          }
        })
        broadcastToAllWindows(IpcChannels.ASSET_UPDATED, updatedAsset)
        applied = editRes.applied
        warnings = editRes.warnings
        if (editRes.touchedNodeIds?.length) touchedNodeIds = editRes.touchedNodeIds
      }

      uiActiveCanvasAssetId = resolvedAssetId
      lastMcpGraphEditTarget = {
        assetId: resolvedAssetId,
        nodeIds: touchedNodeIds
      }

      const scrollPlaceholderWarning = planKeySet.has('scroll_src')
        ? '【重要提醒】模板内置的 scroll_src 原图路径及各幕标题/提示词/识图解说均为《清明上河图》示例占位符！若用户实际画作并非《清明上河图》（如《百骏图》《汉宫春晓图》《千里江山图》等），请务必先用 graph_edit 将 scroll_src 替换为用户真实原图，并逐幕重写全部 actN_crop / actN_recognize / actN_real / actN_video / actN_voice / actN_sfx / bgm 的标题与提示词（动物或纯山水画仅保留自然环境音效与历史解说，严禁编写人物街头/船夫对白），再调用 task_run！'
        : ''

      return {
        ok: true,
        id: bundle.id,
        title: bundle.title,
        mode,
        assetId: resolvedAssetId,
        nodeIds: touchedNodeIds,
        nodeKeyMap: Object.fromEntries(keyMap.entries()),
        edgeCount: plan.edges.length,
        applied,
        warnings,
        hint: `种子拓扑与连线已就绪！这只是起点骨架：你现在可以随时用 graph_edit（node_upsert / edge_connect / node_delete）自由增删扩展节点（例如跨技能加入 svg.gen->svg.anim 动态图形、image.process 抠图、asset.voice 配音等），或用 timeline_edit（含 pitchSemitones 半音爬音、voiceEffect 变声、1/4与1/8拍切片）精编成片。${scrollPlaceholderWarning}`
      }
    }
  },
  {
    name: 'game_audio_variants',
    title: '游戏音效变体矩阵与BGM无缝循环 / Game SFX Variants & Seamless BGM',
    description:
      '使用本地 FFmpeg 对游戏音频资产执行工程化后处理：mode="sfx_variants" 自动裁切首尾静音（确保游戏内 0ms 瞬发响应），并按半音音高、速度与高频明暗度批量生成 N 组防听觉疲劳的随机变体音效（如脚步、挥砍、受击、射击、UI点击）；mode="bgm_loop" 采用相位连续交叉淡化（acrossfade）将单条 BGM 音乐处理为首尾严丝合缝的无限循环音轨。产物自动导入资产库。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: '源音频资产 ID（与 relativePath 二选一）' },
        relativePath: { type: 'string', description: '工程内源音频相对路径（与 assetId 二选一）' },
        mode: {
          type: 'string',
          enum: ['sfx_variants', 'bgm_loop'],
          description:
            '处理模式：sfx_variants（生成防疲劳音效变体组）或 bgm_loop（生成无缝循环BGM）'
        },
        count: {
          type: 'number',
          description: 'sfx_variants 模式下生成的变体数量（1~12，默认 4）'
        },
        pitchSpreadSemitones: {
          type: 'number',
          description: 'sfx_variants 最大半音偏移幅度（0.2~6，默认 1.8）'
        },
        tempoSpread: {
          type: 'number',
          description: 'sfx_variants 速度微调幅度（0~0.2，默认 0.06）'
        },
        timbreSpreadDb: {
          type: 'number',
          description: 'sfx_variants 高频明暗度微调幅度 dB（0~4，默认 1.6）'
        },
        trimSilence: {
          type: 'boolean',
          description: 'sfx_variants 是否自动裁切首尾静音实现 0ms 瞬发响应（默认 true）'
        },
        crossfadeSec: {
          type: 'number',
          description: 'bgm_loop 模式下首尾交叉淡化时长（秒，0.5~10，默认 2.5）'
        },
        folderId: {
          type: 'string',
          description: '可选：导入资产库的目标文件夹 ID'
        }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const { relativePath, assetId } = resolveProjectRelativePath(args, '音频')
      const root = projectService.getRoot()
      const inputAbs = join(root, relativePath)
      if (!existsSync(inputAbs)) {
        throw new Error(`源音频文件不存在：${relativePath}`)
      }
      const folderId = optionalString(args, 'folderId') ?? null
      assertFolderExists(folderId)

      const mode = optionalString(args, 'mode') === 'bgm_loop' ? 'bgm_loop' : 'sfx_variants'
      const ffmpegBin = findFfmpegBin()
      const ext = extname(inputAbs).toLowerCase() || '.mp3'
      const rawStem =
        basename(inputAbs, ext)
          .replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]+/g, '_')
          .replace(/^_+|_+$/g, '') || 'audio'

      const cacheRelDir = `Cache/GameAudio/${rawStem}_${Date.now().toString(36)}`
      const cacheAbsDir = join(root, cacheRelDir)
      mkdirSync(cacheAbsDir, { recursive: true })

      if (mode === 'bgm_loop') {
        const crossfadeSec = optionalNumber(args, 'crossfadeSec') ?? 2.5
        const outFileName = `${rawStem}_loop${ext}`
        const outRelPath = `${cacheRelDir}/${outFileName}`
        const outAbsPath = join(root, outRelPath)
        const ffArgs = buildSeamlessLoopBgmFfmpegArgs(inputAbs, outAbsPath, { crossfadeSec })
        await runFfmpeg(ffmpegBin, ffArgs, undefined, { timeoutMs: 120_000 })
        const savedAsset = projectService.saveProjectAsset({
          relativePath: outRelPath,
          name: `${rawStem}_loop`,
          folderId
        })
        broadcastToAllWindows(IpcChannels.ASSET_UPDATED, savedAsset)
        return {
          mode: 'bgm_loop',
          sourceAssetId: assetId,
          sourceRelativePath: relativePath,
          crossfadeSec,
          asset: {
            id: savedAsset.id,
            name: savedAsset.name,
            relativePath: savedAsset.relativePath
          }
        }
      }

      const specs = planSfxVariantMatrix({
        count: optionalNumber(args, 'count') ?? 4,
        pitchSpreadSemitones: optionalNumber(args, 'pitchSpreadSemitones') ?? 1.8,
        tempoSpread: optionalNumber(args, 'tempoSpread') ?? 0.06,
        timbreSpreadDb: optionalNumber(args, 'timbreSpreadDb') ?? 1.6
      })
      const trimSilence = args.trimSilence !== false
      const createdAssets: Array<{
        id: string
        name: string
        relativePath: string
        variantId: string
        semitoneOffset: number
        pitchRatio: number
        tempoRatio: number
        trebleGainDb: number
      }> = []

      for (const spec of specs) {
        const outFileName = `${rawStem}_${spec.variantId}${ext}`
        const outRelPath = `${cacheRelDir}/${outFileName}`
        const outAbsPath = join(root, outRelPath)
        const ffArgs = buildSfxVariantFfmpegArgs(inputAbs, outAbsPath, spec, { trimSilence })
        await runFfmpeg(ffmpegBin, ffArgs, undefined, { timeoutMs: 60_000 })
        const savedAsset = projectService.saveProjectAsset({
          relativePath: outRelPath,
          name: `${rawStem}_${spec.variantId}`,
          folderId
        })
        broadcastToAllWindows(IpcChannels.ASSET_UPDATED, savedAsset)
        createdAssets.push({
          id: savedAsset.id,
          name: savedAsset.name,
          relativePath: savedAsset.relativePath,
          variantId: spec.variantId,
          semitoneOffset: spec.semitoneOffset,
          pitchRatio: spec.pitchRatio,
          tempoRatio: spec.tempoRatio,
          trebleGainDb: spec.trebleGainDb
        })
      }

      return {
        mode: 'sfx_variants',
        sourceAssetId: assetId,
        sourceRelativePath: relativePath,
        trimSilence,
        count: createdAssets.length,
        variants: createdAssets
      }
    }
  },
  {
    name: 'game_bundle_export',
    title: '独立游戏全品类工程包导出 / Game Engine Bundle Export',
    description:
      '将当前工程中的游戏资产（2D 精灵、序列帧/VFX 特效、无缝瓦片、UI 九宫格、PBR 贴图、3D GLB/FBX 模型、Spine 骨骼包、BGM 循环音乐、SFX 音效变体、角色语音）按目标游戏引擎（godot / unity / cocos / web / generic）规范整理导出到工程 Output/GameBundles/<bundleName>/（或指定相对目录），并生成包含完整分类映射与引擎导入指南的 game-asset-manifest.json。',
    inputSchema: {
      type: 'object',
      properties: {
        bundleName: {
          type: 'string',
          description: '导出工程包名称（默认 "indie-game-bundle"）'
        },
        targetEngine: {
          type: 'string',
          enum: ['godot', 'unity', 'cocos', 'web', 'generic'],
          description: '目标游戏引擎目录规范（默认 "godot"）'
        },
        assetIds: {
          type: 'array',
          items: { type: 'string' },
          description: '要打包的资产 ID 列表；不传则自动收集当前工程中所有可用媒体/3D模型/音频资产'
        },
        extraRelativePaths: {
          type: 'array',
          items: { type: 'string' },
          description:
            '额外附带打包的工程内相对文件路径（如 Spine .skel/.atlas、_9slice.json、_autotile.json）'
        },
        outputRelativeDir: {
          type: 'string',
          description: '导出目标相对目录（默认 "Output/GameBundles/<bundleName>"）'
        }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const root = projectService.getRoot()
      const bundleName =
        (optionalString(args, 'bundleName') || 'indie-game-bundle')
          .trim()
          .replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]+/g, '_') || 'indie-game-bundle'
      const rawEngine = optionalString(args, 'targetEngine')?.toLowerCase() ?? 'godot'
      const targetEngine: GameBundleTargetEngine =
        rawEngine === 'godot' ||
        rawEngine === 'unity' ||
        rawEngine === 'cocos' ||
        rawEngine === 'web'
          ? rawEngine
          : 'generic'

      const requestedIds = readStringList(args, 'assetIds')
      const extraRelPaths = readStringList(args, 'extraRelativePaths')
      const allAssets = projectService.listAssets()

      const selectedAssets = requestedIds.length
        ? requestedIds.map((id) => findAssetOrThrow(id))
        : allAssets.filter(
            (a) =>
              Boolean(a.relativePath?.trim()) &&
              (a.type === 'image' ||
                a.type === 'voice' ||
                a.type === 'model' ||
                a.type === 'model3d' ||
                a.type === 'video')
          )

      const items: GameBundleInputItem[] = []
      for (const asset of selectedAssets) {
        const rel = normalizeProjectRelativePath(asset.relativePath ?? '')
        if (!rel) continue
        const abs = join(root, rel)
        if (!existsSync(abs)) continue
        items.push({
          id: asset.id,
          name: asset.name,
          sourcePath: rel,
          type: asset.type
        })
      }

      for (const rawExtra of extraRelPaths) {
        const rel = normalizeProjectRelativePath(rawExtra)
        if (!rel) continue
        const abs = join(root, rel)
        if (!existsSync(abs)) continue
        const name = basename(rel, extname(rel))
        items.push({
          id: `file:${rel}`,
          name,
          sourcePath: rel
        })
      }

      const manifest = buildGameBundleManifest({
        bundleName,
        targetEngine,
        items
      })

      const rawOutDir = optionalString(args, 'outputRelativeDir')?.trim()
      const outRelDir =
        (rawOutDir ? normalizeProjectRelativePath(rawOutDir) : null) ||
        `Output/GameBundles/${bundleName}`
      const outAbsDir = join(root, outRelDir)
      mkdirSync(outAbsDir, { recursive: true })

      const fpFileAbs = join(outAbsDir, '.sync-fingerprints.json')
      let prevFingerprints: Record<string, string> = {}
      if (existsSync(fpFileAbs)) {
        try {
          prevFingerprints = JSON.parse(readFileSync(fpFileAbs, 'utf8')) as Record<string, string>
        } catch {
          prevFingerprints = {}
        }
      }

      const currFingerprints: Record<string, string> = {}
      for (const mapped of manifest.assets) {
        const srcAbs = join(root, mapped.sourcePath)
        const st = statSync(srcAbs)
        currFingerprints[mapped.bundleRelativePath] = `${st.size}:${Math.floor(st.mtimeMs)}`
      }

      const syncDiff = planIncrementalBundleSync(manifest, currFingerprints, prevFingerprints)
      const incrementalOnly = Boolean(args.incrementalSync)

      let copiedFiles = 0
      let unityMetaCount = 0
      let preservedUnityGuidsCount = 0

      for (const mapped of manifest.assets) {
        const srcAbs = join(root, mapped.sourcePath)
        const destAbs = join(outAbsDir, mapped.bundleRelativePath)
        mkdirSync(dirname(destAbs), { recursive: true })

        const isUnchanged = syncDiff.unchanged.some(
          (u) => u.bundleRelativePath === mapped.bundleRelativePath
        )
        if (!incrementalOnly || !isUnchanged || !existsSync(destAbs)) {
          copyFileSync(srcAbs, destAbs)
          copiedFiles++
        }

        if (targetEngine === 'unity') {
          const metaAbs = `${destAbs}.meta`
          const existingMetaText = existsSync(metaAbs) ? readFileSync(metaAbs, 'utf8') : null
          if (existingMetaText) preservedUnityGuidsCount++
          const { metaText } = generateUnityMetaFile(mapped, { existingMetaText })
          writeFileSync(metaAbs, metaText, 'utf8')
          unityMetaCount++
        }
      }

      writeFileSync(fpFileAbs, JSON.stringify(syncDiff.nextFingerprints, null, 2), 'utf8')

      const manifestRelPath = `${outRelDir}/game-asset-manifest.json`
      const manifestAbsPath = join(outAbsDir, 'game-asset-manifest.json')
      writeFileSync(manifestAbsPath, JSON.stringify(manifest, null, 2), 'utf8')

      const importerScript = generateEngineImporterScript(manifest)
      const importerRelPath = `${outRelDir}/${importerScript.relativePath}`
      const importerAbsPath = join(outAbsDir, importerScript.relativePath)
      mkdirSync(dirname(importerAbsPath), { recursive: true })
      writeFileSync(importerAbsPath, importerScript.content, 'utf8')

      return {
        ok: true,
        bundleName,
        targetEngine,
        outputRelativeDir: outRelDir,
        manifestRelativePath: manifestRelPath,
        importerScript: {
          relativePath: importerRelPath,
          language: importerScript.language,
          description: importerScript.description
        },
        syncSummary: {
          added: syncDiff.added.length,
          modified: syncDiff.modified.length,
          unchanged: syncDiff.unchanged.length,
          unityMetaCount,
          preservedUnityGuidsCount
        },
        totalAssets: manifest.totalAssets,
        copiedFiles,
        countsByCategory: manifest.countsByCategory,
        engineConventions: manifest.engineConventions,
        assets: manifest.assets
      }
    }
  },
  {
    name: 'game_data_table_generate',
    title: '全品类游戏数值配表与多语言本地化生成 / Game Data Tables & Localization CSV',
    description:
      '生成全品类独立游戏结构化数值表、分支剧情对白树与多语言翻译表（RFC-4180 标准 CSV + JSON）：支持角色属性表（characters）、技能与特效绑定表（skills）、道具掉落表（items）、DBG 卡牌表（cards）、肉鸽怪物波次表（waves）与 AVG 分支对白树（dialogues），自动提取全部文本生成 Godot 4 / Unity 可直读的多语言翻译表 localization.csv（key,zh-CN,en-US,ja-JP），落盘至 Assets/GameData/<tableName>/。',
    inputSchema: {
      type: 'object',
      properties: {
        tableName: {
          type: 'string',
          description: '配表集合名称（默认 "game_database"）'
        },
        genre: {
          type: 'string',
          description: '所属游戏品类（如 "rpg", "roguelike", "card_dbg", "avg", "slg"）'
        },
        characters: {
          type: 'array',
          items: { type: 'object' },
          description:
            '角色/怪物属性行数组：[{ id, name, nameEn, nameJa, role, hp, mp, atk, def, spd, critRate, spriteAsset, voiceAsset, description }]'
        },
        skills: {
          type: 'array',
          items: { type: 'object' },
          description:
            '技能行数组：[{ id, name, nameEn, element, manaCost, cooldownSec, damageMultiplier, vfxAsset, sfxAsset, description }]'
        },
        items: {
          type: 'array',
          items: { type: 'object' },
          description:
            '道具/遗物行数组：[{ id, name, nameEn, category, rarity, price, stackLimit, iconAsset, effect }]'
        },
        cards: {
          type: 'array',
          items: { type: 'object' },
          description:
            '卡牌构筑行数组：[{ id, name, nameEn, cost, cardType, rarity, damage, block, illustAsset, frameAsset, description }]'
        },
        waves: {
          type: 'array',
          items: { type: 'object' },
          description:
            '肉鸽/塔防刷怪波次数组：[{ waveIndex, durationSec, spawnIntervalSec, enemyId, count, eliteOrBossId }]'
        },
        dialogues: {
          type: 'array',
          items: { type: 'object' },
          description:
            'AVG/RPG 分支对白节点数组：[{ id, speaker, portraitAsset, expression, voiceAsset, text, textEn, textJa, nextId, choices: [{ label, targetId, condition, setFlag }] }]'
        }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const root = projectService.getRoot()
      const rawName =
        (optionalString(args, 'tableName') || 'game_database')
          .trim()
          .replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]+/g, '_') || 'game_database'

      const bundle = buildGameDataTableBundle({
        tableName: rawName,
        genre: optionalString(args, 'genre') ?? 'all-genre',
        characters: Array.isArray(args.characters)
          ? (args.characters as GameDataTableInput['characters'])
          : undefined,
        skills: Array.isArray(args.skills)
          ? (args.skills as GameDataTableInput['skills'])
          : undefined,
        items: Array.isArray(args.items) ? (args.items as GameDataTableInput['items']) : undefined,
        cards: Array.isArray(args.cards) ? (args.cards as GameDataTableInput['cards']) : undefined,
        waves: Array.isArray(args.waves) ? (args.waves as GameDataTableInput['waves']) : undefined,
        dialogues: Array.isArray(args.dialogues)
          ? (args.dialogues as GameDataTableInput['dialogues'])
          : undefined
      })

      const outRelDir = `Assets/GameData/${rawName}`
      const outAbsDir = join(root, outRelDir)
      mkdirSync(outAbsDir, { recursive: true })

      const writtenFiles: string[] = []
      const jsonRelPath = `${outRelDir}/${rawName}.json`
      writeFileSync(join(root, jsonRelPath), bundle.jsonText, 'utf8')
      writtenFiles.push(jsonRelPath)

      const locRelPath = `${outRelDir}/localization.csv`
      writeFileSync(join(root, locRelPath), bundle.localizationCsv, 'utf8')
      writtenFiles.push(locRelPath)

      for (const [csvName, csvContent] of Object.entries(bundle.tableCsvs)) {
        const csvRel = `${outRelDir}/${csvName}`
        writeFileSync(join(root, csvRel), csvContent, 'utf8')
        writtenFiles.push(csvRel)
      }

      return {
        ok: true,
        tableName: rawName,
        genre: bundle.genre,
        outputRelativeDir: outRelDir,
        writtenFiles,
        counts: {
          characters: bundle.characters.length,
          skills: bundle.skills.length,
          items: bundle.items.length,
          cards: bundle.cards.length,
          waves: bundle.waves.length,
          dialogues: bundle.dialogues.length,
          localizationKeys: bundle.localization.length
        }
      }
    }
  },
  {
    name: 'game_shader_particle_generate',
    title: '跨引擎核心游戏Shader与GPU粒子发射器预设导出',
    description:
      '生成独立游戏 8 大核心实时 Shader（hit_flash 受击闪白、dissolve_burn 余烬溶解、pixel_outline 交互外描边、water_2d 水面波纹、crt_retro 复古扫描线、hologram_glitch 全息故障、wind_foliage 植被摇曳、rarity_sheen 传奇扫光，同时输出 Godot 4 .gdshader / Unity .shader / WebGL .glsl）与 8 大运行时 GPU 粒子发射器预设（fire_sparks, rain_storm, snow_fall, heal_aura, coin_burst, blood_hit, magic_trail, level_up_burst），落盘到 Assets/GameShaders/。',
    inputSchema: {
      type: 'object',
      properties: {
        packName: { type: 'string', description: '特效预设包名称（默认 core_vfx_pack）' },
        shaderPresets: {
          type: 'array',
          items: { type: 'string' },
          description: '要生成的 Shader 预设 ID 数组（缺省导出全部 8 款）'
        },
        particlePresets: {
          type: 'array',
          items: { type: 'string' },
          description: '要生成的 GPU 粒子预设 ID 数组（缺省导出全部 8 款）'
        }
      }
    },
    handler: (args) => {
      assertProjectOpen()
      const root = projectService.getRoot()
      const packName =
        (optionalString(args, 'packName') || 'core_vfx_pack')
          .trim()
          .replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]+/g, '_') || 'core_vfx_pack'

      const bundle = buildGameShaderParticleBundle({
        shaderPresets: Array.isArray(args.shaderPresets)
          ? (args.shaderPresets.map(String) as GameShaderPresetId[])
          : undefined,
        particlePresets: Array.isArray(args.particlePresets)
          ? (args.particlePresets.map(String) as GameParticlePresetId[])
          : undefined
      })

      const outRelDir = `Assets/GameShaders/${packName}`
      mkdirSync(join(root, outRelDir), { recursive: true })

      const writtenFiles: string[] = []
      for (const s of bundle.shaders) {
        const gdRel = `${outRelDir}/${s.presetId}.gdshader`
        const unityRel = `${outRelDir}/${s.presetId}.shader`
        const glslRel = `${outRelDir}/${s.presetId}.frag.glsl`
        writeFileSync(join(root, gdRel), s.godotGdShader, 'utf8')
        writeFileSync(join(root, unityRel), s.unityShaderLab, 'utf8')
        writeFileSync(join(root, glslRel), s.webglGlslFrag, 'utf8')
        writtenFiles.push(gdRel, unityRel, glslRel)
      }

      const particlesRel = `${outRelDir}/particle_presets.json`
      writeFileSync(join(root, particlesRel), JSON.stringify(bundle.particles, null, 2), 'utf8')
      writtenFiles.push(particlesRel)

      return {
        ok: true,
        packName,
        outputRelativeDir: outRelDir,
        shaderCount: bundle.shaders.length,
        particleCount: bundle.particles.length,
        writtenFiles
      }
    }
  },
  {
    name: 'game_systems_graph_generate',
    title: '游戏系统图谱(技能树/合成表/任务链/AI状态机)与BMFont跳字字体生成',
    description:
      '构建有向无环图（DAG）与状态机类的深层游戏系统配置：支持天赋技能树（skillTree，带无环拓扑校验）、物品合成配方（craftingRecipes）、任务与成就链（quests）、敌人/Boss AI 有限状态机（aiBehaviors，自动输出 Mermaid 状态流转图），以及可选的艺术暴击跳字位图字体（bitmapFont，输出标准 AngelCode BMFont .fnt 文件），落盘到 Assets/GameData/。',
    inputSchema: {
      type: 'object',
      properties: {
        systemName: { type: 'string', description: '系统配置包名称（默认 core_gameplay_systems）' },
        skillTree: { type: 'array', items: { type: 'object' }, description: '技能树节点数组' },
        craftingRecipes: {
          type: 'array',
          items: { type: 'object' },
          description: '合成建造配方数组'
        },
        quests: { type: 'array', items: { type: 'object' }, description: '任务与成就节点数组' },
        aiBehaviors: {
          type: 'array',
          items: { type: 'object' },
          description: '敌人与 Boss AI 状态机数组'
        },
        bitmapFont: {
          type: 'object',
          description:
            '可选：生成艺术暴击跳字位图字体 (.fnt) 的配置项（fontName, textureFileName, atlasWidth, atlasHeight, rows, cols, charset）'
        }
      }
    },
    handler: (args) => {
      assertProjectOpen()
      const root = projectService.getRoot()
      const rawName =
        (optionalString(args, 'systemName') || 'core_gameplay_systems')
          .trim()
          .replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]+/g, '_') || 'core_gameplay_systems'

      const bundle = buildGameplaySystemsBundle({
        systemName: rawName,
        skillTree: Array.isArray(args.skillTree)
          ? (args.skillTree as GameplaySystemsInput['skillTree'])
          : undefined,
        craftingRecipes: Array.isArray(args.craftingRecipes)
          ? (args.craftingRecipes as GameplaySystemsInput['craftingRecipes'])
          : undefined,
        quests: Array.isArray(args.quests)
          ? (args.quests as GameplaySystemsInput['quests'])
          : undefined,
        aiBehaviors: Array.isArray(args.aiBehaviors)
          ? (args.aiBehaviors as GameplaySystemsInput['aiBehaviors'])
          : undefined
      })

      const outRelDir = `Assets/GameData/${rawName}`
      mkdirSync(join(root, outRelDir), { recursive: true })

      const writtenFiles: string[] = []
      const jsonRel = `${outRelDir}/${rawName}_systems.json`
      const mmdRel = `${outRelDir}/${rawName}_graph.mmd`
      writeFileSync(join(root, jsonRel), bundle.jsonText, 'utf8')
      writeFileSync(join(root, mmdRel), bundle.mermaidDiagram + '\n', 'utf8')
      writtenFiles.push(jsonRel, mmdRel)

      let bmFontResult: { fontName: string; glyphCount: number; fntRelPath: string } | null = null
      if (args.bitmapFont && typeof args.bitmapFont === 'object') {
        const bf = args.bitmapFont as Record<string, unknown>
        const manifest = buildBitmapFontManifest({
          fontName: typeof bf.fontName === 'string' ? bf.fontName : `${rawName}_damage_font`,
          textureFileName: typeof bf.textureFileName === 'string' ? bf.textureFileName : undefined,
          atlasWidth: typeof bf.atlasWidth === 'number' ? bf.atlasWidth : undefined,
          atlasHeight: typeof bf.atlasHeight === 'number' ? bf.atlasHeight : undefined,
          rows: typeof bf.rows === 'number' ? bf.rows : undefined,
          cols: typeof bf.cols === 'number' ? bf.cols : undefined,
          charset: typeof bf.charset === 'string' ? bf.charset : undefined,
          trackingRatio: typeof bf.trackingRatio === 'number' ? bf.trackingRatio : undefined
        })
        const fntRel = `${outRelDir}/${manifest.fontName}.fnt`
        const fntJsonRel = `${outRelDir}/${manifest.fontName}_bmfont.json`
        writeFileSync(join(root, fntRel), manifest.fntText, 'utf8')
        writeFileSync(join(root, fntJsonRel), manifest.jsonText, 'utf8')
        writtenFiles.push(fntRel, fntJsonRel)
        bmFontResult = {
          fontName: manifest.fontName,
          glyphCount: manifest.glyphs.length,
          fntRelPath: fntRel
        }
      }

      return {
        ok: true,
        systemName: rawName,
        outputRelativeDir: outRelDir,
        skillTreeValid: bundle.skillTreeValidation.valid,
        counts: {
          skillTreeNodes: bundle.skillTree.length,
          craftingRecipes: bundle.craftingRecipes.length,
          quests: bundle.quests.length,
          aiBehaviors: bundle.aiBehaviors.length
        },
        bitmapFont: bmFontResult,
        mermaidDiagram: bundle.mermaidDiagram,
        writtenFiles
      }
    }
  },
  {
    name: 'game_one_sentence_create',
    title: '一句话生成可玩游戏原型', // cjk-ok
    description:
      'Turn a one-sentence game request into a ready-to-run canvas workflow: hero / enemy / floor-tile image generation (1:1, auto background keying) → level map → BGM + SFX (AI sound models when configured, otherwise procedural synthesis) → playable 60fps HTML5 sandbox. ' +
      'PREFER this tool whenever the request fits one of the 5 sandbox genres (survivor / platformer / tower_defense / card_dbg / avg_dialogue); use gameplay_* only for custom mechanics or real 3D. ' +
      'Fill as many spec fields as you can from the request (English art/look descriptions, cards for card_dbg, branching dialogues for avg_dialogue); omitted fields are inferred. ' +
      'The graph is NOT run unless the user enabled "Auto-run after generation" on the chat game card — never call task_run on it yourself; read `nextStep` and relay `scopeNotes` honestly.',
    inputSchema: {
      type: 'object',
      properties: GAME_SPEC_TOOL_INPUT_SCHEMA.properties as unknown as Record<string, unknown>,
      required: ['prompt']
    },
    handler: async (args) => {
      assertProjectOpen()
      const prompt = readString(args, 'prompt')
      const activityId = mcpActivityService.begin({
        tool: 'game_one_sentence_create',
        title: prompt.slice(0, 40),
        detail: 'building game workflow…'
      })
      try {
        const result = await createOneSentenceGame(
          { prompt, spec: args as PartialGameSpecInput },
          createOneSentenceGameDeps()
        )
        if (!result.ok || !result.assetId || !result.gameSpec) {
          mcpActivityService.end(activityId, { ok: false, error: result.error || 'failed' })
          return result
        }
        const spec = result.gameSpec
        const card: OneSentenceGameCardInfo = {
          assetId: result.assetId,
          title: spec.title,
          genre: spec.genre,
          camera: spec.camera,
          difficulty: spec.difficulty,
          artStyle: spec.artStyle,
          audioSfx: result.audioSource?.sfx ?? 'procedural',
          audioBgm: result.audioSource?.bgm ?? 'procedural',
          scopeNotes: spec.scopeNotes,
          autoRun: result.autoRun === true,
          ...(result.mcpTaskId ? { mcpTaskId: result.mcpTaskId } : {})
        }
        mcpActivityService.end(activityId, {
          ok: true,
          assetId: result.assetId,
          detail: `${spec.genre} · ${spec.camera} · ${spec.difficulty}`,
          oneSentenceGame: card
        })
        return result
      } catch (err) {
        mcpActivityService.end(activityId, {
          ok: false,
          error: err instanceof Error ? err.message : String(err)
        })
        throw err
      }
    }
  },
  {
    name: 'game_playable_preview_compile',
    title: '编译应用内即点即玩HTML5微缩游戏沙盒',
    description:
      '将当前工程的角色精灵、怪物精灵、瓦片与程序化关卡编译为零依赖、单文件可运行的 HTML5 可玩微缩游戏（支持 survivor 肉鸽割草模式与 platformer 横版平台跳跃模式实时切换，自动发现工程内角色/怪物/地面精灵贴图并内联为 Base64 DataURL，内建 WASD 移动、自动/点击射击、受击闪白与暴击伤害跳字），落盘到 Assets/GamePlayable/。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '可玩沙盒标题' },
        mode: {
          type: 'string',
          enum: ['survivor', 'platformer'],
          description: '初始试玩模式：survivor（肉鸽割草）或 platformer（横版平台跳跃）'
        },
        levelSeed: { type: 'number', description: '关卡种子（默认 42）' },
        playerAssetId: { type: 'string', description: '可选：指定主角精灵图片资产 ID' },
        enemyAssetId: { type: 'string', description: '可选：指定怪物精灵图片资产 ID' },
        tileAssetId: { type: 'string', description: '可选：指定地面瓦片图片资产 ID' }
      }
    },
    handler: (args) => {
      assertProjectOpen()
      const root = projectService.getRoot()
      const title = (optionalString(args, 'title') || 'Indie Game Playable Sandbox').trim()
      const modeRaw = optionalString(args, 'mode') ?? 'survivor'
      const mode: PlayableSandboxMode = modeRaw === 'platformer' ? 'platformer' : 'survivor'

      const imageAssets = projectService
        .listAssets()
        .filter((a) => a.type === 'image' && Boolean(a.relativePath?.trim()))

      const toDataUrl = (relPath: string | undefined): string | undefined => {
        if (!relPath) return undefined
        const norm = normalizeProjectRelativePath(relPath)
        if (!norm) return undefined
        const abs = join(root, norm)
        if (!existsSync(abs)) return undefined
        try {
          const buf = readFileSync(abs)
          const ext = extname(norm).toLowerCase()
          const mime =
            ext === '.jpg' || ext === '.jpeg'
              ? 'image/jpeg'
              : ext === '.webp'
                ? 'image/webp'
                : 'image/png'
          return `data:${mime};base64,${buf.toString('base64')}`
        } catch {
          return undefined
        }
      }

      const pickSpriteDataUrl = (
        explicitId: string | undefined,
        pattern: RegExp,
        fallbackIndex: number
      ): string | undefined => {
        if (explicitId) {
          const found = imageAssets.find((a) => a.id === explicitId)
          if (found?.relativePath) return toDataUrl(found.relativePath)
        }
        const matched =
          imageAssets.find((a) => pattern.test(a.name) || pattern.test(a.relativePath || '')) ??
          imageAssets[fallbackIndex]
        return toDataUrl(matched?.relativePath)
      }

      const playerSpriteDataUrl = pickSpriteDataUrl(
        optionalString(args, 'playerAssetId'),
        /hero|player|char|knight|warrior|protagonist|主角|角色/i,
        0
      )
      const enemySpriteDataUrl = pickSpriteDataUrl(
        optionalString(args, 'enemyAssetId'),
        /enemy|monster|slime|boss|goblin|skeleton|怪|敌/i,
        1
      )
      const tileSpriteDataUrl = pickSpriteDataUrl(
        optionalString(args, 'tileAssetId'),
        /tile|floor|ground|grass|stone|brick|地砖|地面/i,
        2
      )

      const compiled = compilePlayableGameSandboxHtml({
        title,
        mode,
        levelSeed: typeof args.levelSeed === 'number' ? args.levelSeed : 42,
        playerSpriteDataUrl,
        enemySpriteDataUrl,
        tileSpriteDataUrl
      })

      const outRelDir = 'Assets/GamePlayable'
      mkdirSync(join(root, outRelDir), { recursive: true })
      const safeSlug =
        title.replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]+/g, '_').toLowerCase() || 'sandbox'
      const htmlRelPath = `${outRelDir}/${safeSlug}_playable.html`
      writeFileSync(join(root, htmlRelPath), compiled.html, 'utf8')

      return {
        ok: true,
        title: compiled.title,
        mode: compiled.mode,
        levelAlgorithm: compiled.levelAlgorithm,
        embeddedSprites: {
          player: Boolean(playerSpriteDataUrl),
          enemy: Boolean(enemySpriteDataUrl),
          tile: Boolean(tileSpriteDataUrl)
        },
        htmlRelativePath: htmlRelPath
      }
    }
  },
  // ── Machinations 官方机制积木库与高阶工作室算子 ──────────────────────────────
  {
    name: 'machinations_building_blocks',
    title: '机制设计官方积木库 (Building Blocks)',
    description:
      '查询、搜索或向画布上的 `game.economy` 节点一键插入 Machinations 官方 58 个机制设计积木块（覆盖 7 大领域、6 大货架、21 个细分分类，如抽卡软硬保底、体力恢复与每日赠送、逻辑斯蒂增长、战令等级成长、波次递进、战斗暴击闪避、MMO通缩水池、装备强化风险等）。操作 `op`：\n' +
      '- `list` / `search`：按关键词 `query`、领域 `domain`、分类 `category` 或货架 `shelf` 检索积木库，返回匹配积木的 `id`、中英文名称与描述、节点/连线数及分类目录；\n' +
      '- `insert`：将 1 个或多个积木（`blockId` 或 `blockIds`）无冲突嵌入当前画布的 `game.economy` 节点（自动消歧重名 ID、重写公式引用、计算不重叠包围盒并包裹分组框、自动执行拓扑自愈与模拟健康度检验）；\n' +
      '- `create_doc`：将单个 `blockId` 创建为独立可运行的完整 `MxDocument`（当 `apply: true` 时同步写入画布上的 `game.economy` 节点）。',
    inputSchema: {
      type: 'object',
      properties: {
        op: {
          type: 'string',
          enum: ['list', 'search', 'insert', 'create_doc'],
          description:
            '操作类型：list / search（检索积木库）、insert（无冲突插入到画布节点）、create_doc（由积木创建新机制文档）'
        },
        query: {
          type: 'string',
          description:
            'search/list 模式下的关键词（支持中英文，如 "体力"、"抽卡"、"保底"、"stamina"、"gacha"、"pity"、"progression"）'
        },
        domain: {
          type: 'string',
          enum: ['generic', 'games', 'business', 'tokenomics', 'economy', 'nature', 'teaching'],
          description: '按所属领域筛选'
        },
        category: {
          type: 'string',
          description:
            '按 21 个细分分类筛选（如 chance / flow / dynamics / measure / progression / combat / game_economy / liveops 等）'
        },
        shelf: {
          type: 'string',
          enum: ['progression', 'combat', 'economy', 'chance', 'time', 'players'],
          description: '按快捷货架筛选'
        },
        blockId: {
          type: 'string',
          description: 'insert / create_doc 模式下要插入的积木 ID（如 "bb_gacha_soft_pity"）'
        },
        blockIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'insert 模式下批量依次插入的多个积木 ID 列表'
        },
        assetId: {
          type: 'string',
          description: '可选：目标画布资产 ID（默认 "current" 取当前活动画布）'
        },
        nodeId: {
          type: 'string',
          description:
            '可选：画布上的 `game.economy` 节点 ID（省略时自动定位画布上的 `game.economy` 节点；若无则自动新建）'
        },
        wrapInGroup: {
          type: 'boolean',
          description: 'insert 时是否自动包裹带标题的子系统分组框（默认 true）'
        },
        locale: {
          type: 'string',
          enum: ['zh', 'en'],
          description: '积木分组标题语言（默认 zh）'
        },
        apply: {
          type: 'boolean',
          description: 'insert / create_doc 是否直接写回画布上的 `game.economy` 节点（默认 true）'
        }
      }
    },
    handler: async (args) => {
      const op = optionalString(args, 'op') ?? 'list'
      if (op === 'list' || op === 'search') {
        const q = (optionalString(args, 'query') ?? '').trim().toLowerCase()
        const domain = optionalString(args, 'domain')?.trim()
        const category = optionalString(args, 'category')?.trim()
        const shelf = optionalString(args, 'shelf')?.trim()
        const tokens = q.split(/[\s,，、/|-]+/).filter(Boolean)
        const matched = MX_BUILDING_BLOCKS.filter((b) => {
          if (domain && b.domain !== domain) return false
          if (category && b.category !== category) return false
          if (shelf && !b.shelves.includes(shelf as never)) return false
          if (!tokens.length) return true
          const hay = [
            b.id,
            b.domain,
            b.category,
            ...b.shelves,
            b.nameZh,
            b.nameEn,
            b.descZh,
            b.descEn,
            ...b.tags
          ]
            .join(' ')
            .toLowerCase()
          return tokens.every((t) => hay.includes(t))
        })
        return {
          total: matched.length,
          catalogTotal: MX_BUILDING_BLOCKS.length,
          domains: MX_BUILDING_BLOCK_DOMAINS,
          shelves: MX_BUILDING_BLOCK_SHELVES,
          categories: MX_BUILDING_BLOCK_CATEGORIES,
          blocks: matched.map((b) => ({
            id: b.id,
            domain: b.domain,
            category: b.category,
            shelves: b.shelves,
            nameZh: b.nameZh,
            nameEn: b.nameEn,
            descZh: b.descZh,
            descEn: b.descEn,
            tags: b.tags,
            nodeCount: b.nodes.length,
            edgeCount: b.edges.length
          }))
        }
      }

      const locale: 'zh' | 'en' = optionalString(args, 'locale') === 'en' ? 'en' : 'zh'
      const shouldApply = args.apply !== false

      if (op === 'create_doc') {
        const blockId = readString(args, 'blockId')
        const doc = createMxDocumentFromBuildingBlock(blockId, locale)
        if (!doc.nodes.length) {
          throw new Error(`未找到积木 ID：${blockId}（请先用 op="search" 查询可用 blockId）`)
        }
        const run = runMxSimulation(doc)
        const health = analyzeMxEconomyHealth(doc, run)
        let appliedInfo: { assetId: string; nodeId: string } | null = null
        if (shouldApply && projectService.isOpen()) {
          appliedInfo = await applyMxDocToCanvasNode(
            optionalString(args, 'assetId'),
            optionalString(args, 'nodeId'),
            doc,
            doc.title
          )
        }
        return {
          ok: true,
          op: 'create_doc',
          blockId,
          applied: Boolean(appliedInfo),
          ...(appliedInfo ?? {}),
          health: {
            score: health.score,
            grade: health.grade,
            findingsCount: health.findings.length
          },
          mxDocJson: JSON.stringify(doc)
        }
      }

      if (op === 'insert') {
        const ids = [
          ...(optionalString(args, 'blockId') ? [optionalString(args, 'blockId')!] : []),
          ...readStringList(args, 'blockIds')
        ]
        if (!ids.length) {
          throw new Error('insert 模式需传入 blockId 或 blockIds')
        }
        const resolved = resolveMxDocFromArgsOrCanvas(args, { allowEmptyCreate: true })
        const doc = resolved.doc
        const inserted: Array<{
          blockId: string
          insertedNodeIds: string[]
          insertedEdgeIds: string[]
          groupId?: string
        }> = []
        for (const bid of ids) {
          const res = insertMxBuildingBlockIntoDocument(doc, bid, {
            wrapInGroup: args.wrapInGroup !== false,
            locale
          })
          if (!res) {
            throw new Error(`未找到积木 ID：${bid}（请先用 op="search" 查询可用 blockId）`)
          }
          inserted.push({
            blockId: res.blockId,
            insertedNodeIds: res.insertedNodeIds,
            insertedEdgeIds: res.insertedEdgeIds,
            groupId: res.groupId
          })
        }
        const healed = applyAllMxDiagnosticQuickFixes(doc)
        const finalDoc = healed.doc
        const run = runMxSimulation(finalDoc)
        const health = analyzeMxEconomyHealth(finalDoc, run)
        let appliedInfo: { assetId: string; nodeId: string } | null = null
        if (shouldApply && projectService.isOpen()) {
          appliedInfo = await applyMxDocToCanvasNode(
            resolved.assetId ?? optionalString(args, 'assetId'),
            resolved.nodeId ?? optionalString(args, 'nodeId'),
            finalDoc,
            finalDoc.title
          )
        }
        return {
          ok: true,
          op: 'insert',
          inserted,
          fixedCount: healed.fixedCount,
          applied: Boolean(appliedInfo),
          ...(appliedInfo ?? {}),
          nodeCount: finalDoc.nodes.length,
          edgeCount: finalDoc.edges.length,
          health: {
            score: health.score,
            grade: health.grade,
            findings: health.findings
          }
        }
      }

      throw new Error(`未知 op：${op}`)
    }
  },
  {
    name: 'machinations_studio',
    title: '游戏机制与经济模型 (Machinations Studio)',
    description:
      '构筑系统 game.build 使用 build@1。build_validate、build_run、build_trace 为只读操作，读取 nodeId 或 buildDocument。可接数值系统或传 numericalDocument，build_trace 指定 row、column 和 seed。\n' +
      '独立的经济模型节点 game.economyModel 使用 economy@1。支持 economy_templates、economy_inspect、economy_validate、economy_run、economy_compare、economy_sweep、economy_optimize、economy_balance（balance 包含 params、resource、target、可选 owner）、economy_trace、economy_simulation_trace、economy_explain（transaction 指定交易号）、economy_export 和 economy_attach。numerical_validate 和 numerical_run 读取指定的数值节点或 numericalDocument。指定 economyTemplate、economyPlan 或已有经济模型节点。仅 economy_attach 且 apply 为 true 时写入 game.economyModel，不会改写游戏机制。其他经济操作只读。\n' +
      '对画布上的 `game.economy` 节点（或直接传入的 `mxDocJson`）运行 Machinations 工作室高阶算子。支持 `op`：\n' +
      '- `quick_fix`：一键自动诊断并闭环修复当前机制图的全部拓扑错误、饥饿转化器、死区门控锁、封顶池爆仓、资源枯竭与通胀失控（默认 `apply: true` 写回画布）；\n' +
      '- `goal_seek`：逆向目标求解器（Auto-Balancer），在 `[minVal, maxVal]` 内自动搜索令目标节点在指定回合达到 `targetValue` 的最优参数/连线速率/初始值/容量；\n' +
      '- `curve_solve`：曲线拖拽反推配平引擎（Direct Curve Drag Goal-Seek），给定目标节点 `targetNodeId` 在第 `atStep` 回合的期望值 `targetValue`（及可选第二锚点 `secondTarget`），自动沿上游全链路溯源并返回误差最小的 Top 配平方案；\n' +
      '- `parameter_sweep`：单变量敏感度扫描（1D Sensitivity Sweep），沿 `[minVal, maxVal]` 采样计算各追踪池终值、存活步数与产出回收比响应曲线；\n' +
      '- `matrix_2d`：双变量正交参数热力矩阵（2D Parameter Matrix Heatmap），计算 X × Y 二维参数网格下的目标池终值、存活步数或通胀比矩阵；\n' +
      '- `export`：将机制图一键编译导出为 `godot`（Godot 4 GDScript）、`unity`（Unity C#）、`mermaid`（Mermaid 流程图）、`svg`（高清矢量图）或 `csv`（模拟数据表），传 `outputRelativePath` 时自动落盘到工程目录。',
    inputSchema: {
      type: 'object',
      properties: {
        op: {
          type: 'string',
          enum: [
            'quick_fix',
            'goal_seek',
            'curve_solve',
            'parameter_sweep',
            'matrix_2d',
            'export',
            ...economyOperations
          ],
          description: '算子类型'
        },
        assetId: {
          type: 'string',
          description: '可选：宿主画布资产 ID（默认 "current" 取当前活动画布）'
        },
        nodeId: {
          type: 'string',
          description:
            '构筑操作指定 game.build 节点。经济模型操作指定 game.economyModel 节点。游戏机制操作指定 game.economy 节点。'
        },
        mxDocJson: {
          type: 'string',
          description: '可选：直接传入 mx@2 JSON 字符串（省略时从画布上的 `game.economy` 节点读取）'
        },
        economyTemplate: {
          type: 'string',
          enum: ['defense', 'factory', 'market', 'draft', 'empty', 'native'],
          description: '小妖卫道、工厂、交易、共享卡池、自定义和映射机制图'
        },
        buildDocument: {
          type: 'object',
          description: 'build@1 document for build and joint operations'
        },
        row: { type: 'string', description: 'First loadout id for build_trace' },
        column: { type: 'string', description: 'Second loadout id for build_trace' },
        enumerate: { type: 'boolean', description: 'Run the combination search' },
        matrix: { type: 'boolean', description: 'Run a mirrored matrix' },
        numericalDocument: {
          type: 'object',
          description: 'numerical@1 document for numerical and joint operations'
        },
        numericalInputs: { type: 'object', description: 'Input overrides for numerical_run' },
        actionId: { type: 'string' },
        transaction: { type: 'string' },
        balance: { type: 'object', additionalProperties: true },
        eventKind: { type: 'string', enum: ['mechanics', 'decision', 'drop', 'process'] },
        search: {
          type: 'object',
          description:
            '{axes:[{key,values}],goals:[{kind:balance|issued|consumed|metric,key,target,weight?,min?,max?,stat?}]}'
        },
        economyPlan: {
          type: 'object',
          description: '完整 economy@1 对象，和 economyTemplate 二选一'
        },
        locale: { type: 'string', enum: ['zh', 'en'] },
        moduleId: { type: 'string', description: '限定子树，默认根模块' },
        resourceId: { type: 'string', description: '限定流水资源 ID' },
        scenarioId: { type: 'string', description: '例如 baseline、replay 或 growth' },
        scenarioIds: { type: 'array', items: { type: 'string' }, description: '对照方案 ID 列表' },
        seed: { type: 'integer' },
        owner: {
          oneOf: [
            { type: 'integer', minimum: 1 },
            { type: 'string', enum: ['world'] }
          ]
        },
        period: { type: 'integer', minimum: 1 },
        runId: { type: 'integer', minimum: 0 },
        offset: { type: 'integer', minimum: 0 },
        limit: { type: 'integer', minimum: 1, maximum: 1000 },
        related: { type: 'boolean', description: '包含同一笔交易的其他分录' },
        economyFormat: { type: 'string', enum: ['summary_csv', 'journal_csv', 'plan_json'] },
        scan: {
          type: 'object',
          description:
            '参数扫描，例如 {key:"unitPrice",values:[10,20,30],target:{kind:"balance",key:"cash",goal:220}}'
        },
        apply: {
          type: 'boolean',
          description:
            '是否将结果写回画布节点，quick_fix 默认 true，economy_attach、goal_seek、curve_solve 默认 false'
        },
        variableKind: {
          type: 'string',
          enum: [
            'param',
            'edge',
            'node_initial',
            'node_auto_inflow',
            'node_auto_outflow',
            'node_capacity'
          ],
          description: 'goal_seek / parameter_sweep 待调优变量类型'
        },
        variableId: {
          type: 'string',
          description: 'goal_seek / parameter_sweep 待调优变量 ID（参数名、边 ID 或节点 ID）'
        },
        minVal: { type: 'number', description: 'goal_seek / parameter_sweep 搜索区间下限' },
        maxVal: { type: 'number', description: 'goal_seek / parameter_sweep 搜索区间上限' },
        goalMetric: {
          type: 'string',
          enum: ['node_value', 'end_step', 'health_score'],
          description: 'goal_seek 目标指标（默认 node_value）'
        },
        goalNodeId: {
          type: 'string',
          description: 'goal_seek / curve_solve / matrix_2d 目标节点 ID'
        },
        targetNodeId: {
          type: 'string',
          description: 'curve_solve / matrix_2d 目标节点 ID（与 goalNodeId 等价）'
        },
        atStep: { type: 'number', description: 'goal_seek / curve_solve 目标观测回合步数' },
        targetValue: { type: 'number', description: 'goal_seek / curve_solve 期望达成的目标数值' },
        secondTarget: {
          type: 'object',
          description: 'curve_solve 可选第二锚点 { atStep, targetValue }（用于双锚点曲线塑形）',
          properties: {
            atStep: { type: 'number' },
            targetValue: { type: 'number' }
          }
        },
        stepsCount: { type: 'number', description: 'parameter_sweep 采样梯度点数（3~25，默认 9）' },
        varXKind: {
          type: 'string',
          enum: [
            'param',
            'edge',
            'node_initial',
            'node_auto_inflow',
            'node_auto_outflow',
            'node_capacity'
          ],
          description: 'matrix_2d X 轴变量类型'
        },
        varXId: { type: 'string', description: 'matrix_2d X 轴变量 ID' },
        minX: { type: 'number', description: 'matrix_2d X 轴下限' },
        maxX: { type: 'number', description: 'matrix_2d X 轴上限' },
        stepsX: { type: 'number', description: 'matrix_2d X 轴网格数（2~12，默认 6）' },
        varYKind: {
          type: 'string',
          enum: [
            'param',
            'edge',
            'node_initial',
            'node_auto_inflow',
            'node_auto_outflow',
            'node_capacity'
          ],
          description: 'matrix_2d Y 轴变量类型'
        },
        varYId: { type: 'string', description: 'matrix_2d Y 轴变量 ID' },
        minY: { type: 'number', description: 'matrix_2d Y 轴下限' },
        maxY: { type: 'number', description: 'matrix_2d Y 轴上限' },
        stepsY: { type: 'number', description: 'matrix_2d Y 轴网格数（2~12，默认 6）' },
        metric: {
          type: 'string',
          enum: ['node_value', 'end_step', 'faucet_sink_ratio'],
          description: 'matrix_2d 评估指标（默认 node_value）'
        },
        format: {
          type: 'string',
          enum: ['godot', 'unity', 'mermaid', 'svg', 'csv', 'forecast_csv'],
          description: 'export 导出格式（默认 godot）'
        },
        outputRelativePath: {
          type: 'string',
          description: 'export 可选：写入工程内的相对文件路径（如 "Assets/GameData/economy.gd"）'
        }
      },
      required: ['op']
    },
    handler: async (args) => {
      const op = readString(args, 'op')
      if (economyOperations.includes(op)) return handleEconomyModelOperation(args, op)
      const resolved = resolveMxDocFromArgsOrCanvas(args, { allowEmptyCreate: false })
      let doc = resolved.doc

      if (op === 'quick_fix') {
        const beforeRun = runMxSimulation(doc)
        const beforeHealth = analyzeMxEconomyHealth(doc, beforeRun)
        const fixed = applyAllMxDiagnosticQuickFixes(doc)
        doc = fixed.doc
        const afterRun = runMxSimulation(doc)
        const afterHealth = analyzeMxEconomyHealth(doc, afterRun)
        const shouldApply = args.apply !== false
        let appliedInfo: { assetId: string; nodeId: string } | null = null
        if (shouldApply && projectService.isOpen() && fixed.fixedCount > 0) {
          appliedInfo = await applyMxDocToCanvasNode(
            resolved.assetId ?? optionalString(args, 'assetId'),
            resolved.nodeId ?? optionalString(args, 'nodeId'),
            doc,
            doc.title
          )
        }
        return {
          ok: true,
          op: 'quick_fix',
          fixedCount: fixed.fixedCount,
          applied: Boolean(appliedInfo),
          ...(appliedInfo ?? {}),
          beforeHealth: {
            score: beforeHealth.score,
            grade: beforeHealth.grade,
            findings: beforeHealth.findings
          },
          afterHealth: {
            score: afterHealth.score,
            grade: afterHealth.grade,
            findings: afterHealth.findings
          }
        }
      }

      if (op === 'goal_seek') {
        const variableKind = (optionalString(args, 'variableKind') ?? 'edge') as MxTunableKind
        const variableId = readString(args, 'variableId')
        const minVal = optionalNumber(args, 'minVal') ?? 0
        const maxVal = optionalNumber(args, 'maxVal') ?? 100
        const goalMetric = (optionalString(args, 'goalMetric') ?? 'node_value') as MxGoalSeekMetric
        const goalNodeId =
          optionalString(args, 'goalNodeId') ?? optionalString(args, 'targetNodeId')
        const atStep = optionalNumber(args, 'atStep')
        const targetValue = optionalNumber(args, 'targetValue') ?? 100
        const result = runMxGoalSeek(doc, {
          variableKind,
          variableId,
          minVal,
          maxVal,
          goalMetric,
          ...(goalNodeId ? { goalNodeId } : {}),
          ...(atStep !== undefined ? { atStep } : {}),
          targetValue,
          ensureTargetCapacity: true
        })
        let appliedInfo: { assetId: string; nodeId: string } | null = null
        if (args.apply === true && projectService.isOpen()) {
          doc = applyTunableToDocClone(
            doc,
            variableKind,
            variableId,
            result.bestValue,
            goalNodeId,
            targetValue
          )
          appliedInfo = await applyMxDocToCanvasNode(
            resolved.assetId ?? optionalString(args, 'assetId'),
            resolved.nodeId ?? optionalString(args, 'nodeId'),
            doc,
            doc.title
          )
        }
        return {
          ok: true,
          op: 'goal_seek',
          applied: Boolean(appliedInfo),
          ...(appliedInfo ?? {}),
          result
        }
      }

      if (op === 'curve_solve') {
        const targetNodeId =
          optionalString(args, 'targetNodeId') ?? optionalString(args, 'goalNodeId') ?? ''
        if (!targetNodeId) {
          throw new Error('curve_solve 需指定 targetNodeId（或 goalNodeId）')
        }
        const targetValue = optionalNumber(args, 'targetValue') ?? 100
        const atStep = optionalNumber(args, 'atStep')
        const rawSecond = args.secondTarget as
          { atStep?: unknown; targetValue?: unknown } | undefined
        const secondTarget =
          rawSecond &&
          Number.isFinite(Number(rawSecond.atStep)) &&
          Number.isFinite(Number(rawSecond.targetValue))
            ? {
                atStep: Number(rawSecond.atStep),
                targetValue: Number(rawSecond.targetValue)
              }
            : undefined
        const solutions = autoSolveMxCurveTarget(doc, {
          targetNodeId,
          ...(atStep !== undefined ? { atStep } : {}),
          targetValue,
          ...(secondTarget ? { secondTarget } : {})
        })
        let appliedInfo: { assetId: string; nodeId: string } | null = null
        const best = solutions[0]
        if (args.apply === true && best && projectService.isOpen()) {
          doc = applyTunableToDocClone(
            doc,
            best.variableKind,
            best.variableId,
            best.bestValue,
            targetNodeId,
            Math.max(targetValue, secondTarget?.targetValue ?? 0),
            best.formulaOverride
          )
          if (
            best.isPair &&
            best.secondVariableKind &&
            best.secondVariableId &&
            best.secondBestValue !== undefined
          ) {
            doc = applyTunableToDocClone(
              doc,
              best.secondVariableKind,
              best.secondVariableId,
              best.secondBestValue
            )
          }
          appliedInfo = await applyMxDocToCanvasNode(
            resolved.assetId ?? optionalString(args, 'assetId'),
            resolved.nodeId ?? optionalString(args, 'nodeId'),
            doc,
            doc.title
          )
        }
        return {
          ok: true,
          op: 'curve_solve',
          targetNodeId,
          targetValue,
          applied: Boolean(appliedInfo),
          ...(appliedInfo ?? {}),
          solutions
        }
      }

      if (op === 'parameter_sweep') {
        const variableKind = (optionalString(args, 'variableKind') ?? 'edge') as MxTunableKind
        const variableId = readString(args, 'variableId')
        const minVal = optionalNumber(args, 'minVal') ?? 1
        const maxVal = optionalNumber(args, 'maxVal') ?? 20
        const stepsCount = optionalNumber(args, 'stepsCount')
        const sweep = runMxParameterSweep(doc, {
          variableKind,
          variableId,
          minVal,
          maxVal,
          ...(stepsCount !== undefined ? { stepsCount } : {})
        })
        return {
          ok: true,
          op: 'parameter_sweep',
          sweep
        }
      }

      if (op === 'matrix_2d') {
        const varXKind = (optionalString(args, 'varXKind') ?? 'edge') as MxTunableKind
        const varXId = readString(args, 'varXId')
        const minX = optionalNumber(args, 'minX') ?? 1
        const maxX = optionalNumber(args, 'maxX') ?? 10
        const varYKind = (optionalString(args, 'varYKind') ?? 'edge') as MxTunableKind
        const varYId = readString(args, 'varYId')
        const minY = optionalNumber(args, 'minY') ?? 1
        const maxY = optionalNumber(args, 'maxY') ?? 10
        const targetNodeId =
          optionalString(args, 'targetNodeId') ?? optionalString(args, 'goalNodeId')
        const metricRaw = optionalString(args, 'metric')
        const metric: 'node_value' | 'end_step' | 'faucet_sink_ratio' =
          metricRaw === 'end_step' || metricRaw === 'faucet_sink_ratio' ? metricRaw : 'node_value'
        const matrix = runMx2DParameterMatrix(doc, {
          varXKind,
          varXId,
          minX,
          maxX,
          ...(optionalNumber(args, 'stepsX') !== undefined
            ? { stepsX: optionalNumber(args, 'stepsX') }
            : {}),
          varYKind,
          varYId,
          minY,
          maxY,
          ...(optionalNumber(args, 'stepsY') !== undefined
            ? { stepsY: optionalNumber(args, 'stepsY') }
            : {}),
          metric,
          ...(targetNodeId ? { targetNodeId } : {})
        })
        return {
          ok: true,
          op: 'matrix_2d',
          matrix
        }
      }

      if (op === 'export') {
        const format = optionalString(args, 'format') ?? 'godot'
        let content = ''
        let extraMeta: Record<string, unknown> = {}
        if (format === 'godot') {
          content = exportMxGodotGd(doc)
        } else if (format === 'unity') {
          content = exportMxUnityCs(doc)
        } else if (format === 'mermaid') {
          content = exportMxToMermaid(doc)
        } else if (format === 'svg') {
          const svgRes = exportMxDiagramSvg(doc)
          content = svgRes.svgText
          extraMeta = { width: svgRes.width, height: svgRes.height }
        } else if (format === 'forecast_csv') {
          const fc = runMxForecast(doc)
          content = exportMxForecastCsv(doc, fc)
        } else if (format === 'csv') {
          const run = runMxSimulation(doc)
          content = exportMxRunCsv(doc, run)
        } else {
          throw new Error(`不支持的导出格式：${format}`)
        }

        const outRel = normalizeProjectRelativePath(
          optionalString(args, 'outputRelativePath') ?? ''
        )
        let writtenRelativePath: string | null = null
        if (outRel && projectService.isOpen()) {
          const abs = join(projectService.getRoot(), outRel)
          mkdirSync(dirname(abs), { recursive: true })
          writeFileSync(abs, content, 'utf8')
          writtenRelativePath = outRel
        }
        return {
          ok: true,
          op: 'export',
          format,
          ...(writtenRelativePath ? { relativePath: writtenRelativePath } : {}),
          ...extraMeta,
          content
        }
      }

      throw new Error(`未知 machinations_studio op：${op}`)
    }
  },
  // ── 定时提醒管理（Schedule List / Delete）──────────────────────────────────────
  {
    name: 'schedule_list',
    title: '查看定时提醒列表',
    description:
      '列出当前会话中所有待触发的定时提醒/周期任务（包含每个定时任务的 `id`、`summary`、`cron` 表达式或触发时间 `fireAt`、下一次触发时间 `nextFireAt` 与剩余次数）。只读操作。',
    inputSchema: {
      type: 'object',
      properties: {}
    },
    handler: () => {
      const schedules = harnessScheduleHandlers ? harnessScheduleHandlers.list() : []
      return {
        total: schedules.length,
        schedules
      }
    }
  },
  {
    name: 'schedule_delete',
    title: '取消定时提醒',
    description: '按 `scheduleId` 取消并移除当前会话中待触发的定时提醒或周期任务。',
    inputSchema: {
      type: 'object',
      properties: {
        scheduleId: {
          type: 'string',
          description: '要取消的定时提醒 ID（可通过 schedule_list 查询）'
        },
        sessionId: {
          type: 'string',
          description: '可选：所属会话 ID'
        }
      },
      required: ['scheduleId']
    },
    handler: async (args) => {
      const scheduleId = readString(args, 'scheduleId')
      const sessionId = optionalString(args, 'sessionId')
      if (!harnessScheduleHandlers) {
        return { ok: true, schedules: [] }
      }
      return await harnessScheduleHandlers.delete({
        scheduleId,
        ...(sessionId ? { sessionId } : {})
      })
    }
  },
  // ── 本地离线视觉算子直调（OCR & YOLO / SAM2 / Face / Pose）──────────────────────
  {
    name: 'vision_local_ocr',
    title: '本地离线文字识别 (OCR)',
    description:
      '使用本机离线 OCR 引擎识别工程图片资产（`assetId` 或 `relativePath`）中的所有文字框及像素坐标（`text`、`left`、`top`、`width`、`height`、`confidence`）。适用于 UI 截图文字提取、海报排版检查、漫画台词识别与图标文字质检。只读操作，不消耗云端模型额度。',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: {
          type: 'string',
          description: '图片资产 ID（与 relativePath 二选一）'
        },
        relativePath: {
          type: 'string',
          description: '工程内图片相对路径（与 assetId 二选一）'
        }
      }
    },
    handler: async (args) => {
      assertProjectOpen()
      const { relativePath, assetId } = resolveProjectRelativePath(args, '图片')
      const abs = join(projectService.getRoot(), relativePath)
      if (!existsSync(abs)) {
        throw new Error(`图片文件不存在：${relativePath}`)
      }
      const buf = readFileSync(abs)
      const mime = sniffImageMimeFromBytes(buf) || 'image/png'
      const dataUrl = `data:${mime};base64,${buf.toString('base64')}`
      const boxes = await recognizeImageTextFromDataUrl({ dataUrl })
      return {
        assetId: assetId ?? null,
        relativePath,
        count: boxes.length,
        fullText: boxes.map((b) => b.text).join('\n'),
        boxes
      }
    }
  },
  {
    name: 'vision_local_yolo',
    title: '本地离线视觉检测与分割 (YOLO / SAM2 / Face)',
    description:
      '使用本地 ONNX 视觉引擎对工程图片（`assetId` 或 `relativePath`）执行目标检测、实例分割、人体姿态关键点、人脸 468 点网格或 SAM2 点框提示分割。支持 `task`：\n' +
      '- `status`：查询本地已安装的 YOLO / SAM2 / 抠图 ONNX 模型列表与推理后端状态；\n' +
      '- `detect`：通用目标检测（返回类别 `label`、置信度 `score` 与包围盒 `box`）；\n' +
      '- `segment`：实例分割或高精度前景抠图（`useMatting: true`）；\n' +
      '- `pose`：人体 17 关键点骨骼姿态估计；\n' +
      '- `face`：BlazeFace + FaceMesh 468 点人脸关键点检测；\n' +
      '- `sam2`：SAM 2 交互式点/框提示精确掩码分割（传入 `points` 或 `box`）。',
    inputSchema: {
      type: 'object',
      properties: {
        task: {
          type: 'string',
          enum: ['status', 'detect', 'segment', 'pose', 'face', 'sam2'],
          description: '视觉任务类型（默认 detect）'
        },
        assetId: {
          type: 'string',
          description: '图片资产 ID（task != "status" 时与 relativePath 二选一）'
        },
        relativePath: {
          type: 'string',
          description: '工程内图片相对路径（task != "status" 时与 assetId 二选一）'
        },
        modelId: {
          type: 'string',
          description: '可选：指定本地模型 ID（省略时自动按任务类型挑选已安装模型）'
        },
        confThreshold: {
          type: 'number',
          description: '可选：检测置信度阈值（0.05~0.95，默认 0.25）'
        },
        iouThreshold: {
          type: 'number',
          description: '可选：NMS IoU 阈值（0.1~0.9，默认 0.45）'
        },
        useMatting: {
          type: 'boolean',
          description: 'segment 任务下是否优先启用高精度 Matting 模型'
        },
        points: {
          type: 'array',
          description:
            'sam2 任务下的提示点数组 [{ x, y, label: 1(前景)|0(背景) }]（归一化 0~1 或像素坐标）',
          items: {
            type: 'object',
            properties: {
              x: { type: 'number' },
              y: { type: 'number' },
              label: { type: 'number', enum: [0, 1] }
            },
            required: ['x', 'y', 'label']
          }
        },
        box: {
          type: 'object',
          description: 'sam2 任务下的提示框 { x1, y1, x2, y2 }',
          properties: {
            x1: { type: 'number' },
            y1: { type: 'number' },
            x2: { type: 'number' },
            y2: { type: 'number' }
          }
        }
      }
    },
    handler: async (args) => {
      const task = optionalString(args, 'task') ?? 'detect'
      if (task === 'status') {
        return await yoloService.status()
      }
      assertProjectOpen()
      const { relativePath, assetId } = resolveProjectRelativePath(args, '图片')
      const image = { kind: 'file' as const, path: relativePath }
      const modelId = optionalString(args, 'modelId')
      const confThreshold = optionalNumber(args, 'confThreshold')
      const iouThreshold = optionalNumber(args, 'iouThreshold')
      const baseInput = {
        image,
        ...(modelId ? { modelId } : {}),
        ...(confThreshold !== undefined ? { confThreshold } : {}),
        ...(iouThreshold !== undefined ? { iouThreshold } : {}),
        ...(args.useMatting === true ? { useMatting: true } : {})
      }

      if (task === 'detect') {
        const res = await yoloService.detect(baseInput)
        return { assetId: assetId ?? null, relativePath, ...res }
      }
      if (task === 'segment') {
        const res = await yoloService.segment(baseInput)
        const { masks: _masks, ...summary } = res as unknown as Record<string, unknown>
        return {
          assetId: assetId ?? null,
          relativePath,
          ...summary,
          maskCount: Array.isArray((res as { masks?: unknown[] }).masks)
            ? (res as { masks: unknown[] }).masks.length
            : 0
        }
      }
      if (task === 'pose') {
        const res = await yoloService.pose(baseInput)
        return { assetId: assetId ?? null, relativePath, ...res }
      }
      if (task === 'face') {
        const res = await yoloService.face(baseInput)
        return { assetId: assetId ?? null, relativePath, ...res }
      }
      if (task === 'sam2') {
        const rawPoints = Array.isArray(args.points) ? args.points : []
        const points = rawPoints
          .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
          .map((p) => ({
            x: Number(p.x) || 0,
            y: Number(p.y) || 0,
            label: (Number(p.label) === 0 ? 0 : 1) as 0 | 1
          }))
        const rawBox =
          args.box && typeof args.box === 'object'
            ? (args.box as Record<string, unknown>)
            : undefined
        const box =
          rawBox &&
          Number.isFinite(Number(rawBox.x0 ?? rawBox.x1)) &&
          Number.isFinite(Number(rawBox.y0 ?? rawBox.y1)) &&
          Number.isFinite(Number(rawBox.x2 ?? rawBox.x1)) &&
          Number.isFinite(Number(rawBox.y2 ?? rawBox.y1))
            ? {
                x0: Number(rawBox.x0 ?? rawBox.x1),
                y0: Number(rawBox.y0 ?? rawBox.y1),
                x1: Number(rawBox.x0 !== undefined ? rawBox.x1 : rawBox.x2),
                y1: Number(rawBox.y0 !== undefined ? rawBox.y1 : rawBox.y2)
              }
            : undefined
        const res = await yoloService.sam2({
          image,
          ...(modelId ? { modelId } : {}),
          ...(points.length ? { points } : {}),
          ...(box ? { box } : {})
        })
        return {
          assetId: assetId ?? null,
          relativePath,
          width: res.width,
          height: res.height,
          maskCount: res.masks.length,
          scores: res.scores,
          inferenceMs: res.inferenceMs,
          modelId: res.modelId
        }
      }
      throw new Error(`未知视觉任务类型：${task}`)
    }
  },
  // ── 工程 Git 状态与差异只读查询 ────────────────────────────────────────────────
  {
    name: 'project_git_status',
    title: '工程 Git 变更状态查询',
    description:
      '只读查询当前打开工程的 Git 仓库状态（分支名、仓库根目录、已修改/新增/删除/未跟踪文件列表及每个文件的增删行数统计）。只读操作，不修改仓库。',
    inputSchema: {
      type: 'object',
      properties: {}
    },
    handler: async () => {
      return await readGitStatus(chatGitWorkspace())
    }
  },
  {
    name: 'project_git_diff',
    title: '工程 Git 单文件差异查询',
    description:
      '只读读取当前打开工程内指定相对路径文件（相对于 HEAD）的统一 Diff 内容（未跟踪新文件自动合成全文新增 Diff）。只读操作。',
    inputSchema: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: '工程内相对文件路径（由 project_git_status 返回的 path）'
        }
      },
      required: ['path']
    },
    handler: async (args) => {
      const path = readString(args, 'path')
      return await readGitFileDiff({ path, workspace: chatGitWorkspace() })
    }
  }
]

function resolveMxDocFromArgsOrCanvas(
  args: Record<string, unknown>,
  options: { allowEmptyCreate: boolean }
): { doc: MxDocument; assetId?: string; nodeId?: string } {
  const rawMxJson = optionalString(args, 'mxDocJson')?.trim()
  if (rawMxJson) {
    const doc = parseMxDocumentJson(rawMxJson)
    return {
      doc,
      assetId: optionalString(args, 'assetId'),
      nodeId: optionalString(args, 'nodeId')
    }
  }

  assertProjectOpen()
  const rawAssetId = optionalString(args, 'assetId')?.trim()
  const rawNodeId = optionalString(args, 'nodeId')?.trim()
  const canvasAsset = resolveOrEnsureCanvasAsset(rawAssetId || undefined, {
    autoCreateCanvas: options.allowEmptyCreate
  })
  if (!canvasAsset) {
    if (options.allowEmptyCreate) {
      return { doc: createEmptyMxDocument('Game Economy System') }
    }
    throw new Error('未找到活动画布资产（请先打开画布，或传入 assetId / mxDocJson）')
  }

  const graphJson = (canvasAsset.genParams as Record<string, unknown> | undefined)?.graphJson as
    GraphDocument | undefined
  const nodes = Array.isArray(graphJson?.nodes) ? graphJson.nodes : []
  const targetNode = rawNodeId
    ? nodes.find((n) => n.id === rawNodeId)
    : [...nodes].reverse().find((n) => n.typeId === 'game.economy')

  if (!targetNode) {
    if (options.allowEmptyCreate) {
      return {
        doc: createEmptyMxDocument('Game Economy System'),
        assetId: canvasAsset.id,
        nodeId: rawNodeId || 'economy_main'
      }
    }
    throw new Error('当前画布上未找到 game.economy 节点（请先创建节点或传入 mxDocJson）')
  }

  if (targetNode.typeId !== 'game.economy') throw new Error('Target must be a game.economy node')
  const nodeMxJson = readMxDiagramJson(targetNode.params)
  const doc =
    nodeMxJson || targetNode.params?.gameEconomyPreset
      ? parseMxDocumentJson(nodeMxJson, targetNode.params?.gameEconomyPreset, targetNode.title)
      : createEmptyMxDocument(targetNode.title || 'Game Economy System')
  Object.assign(doc.settings, resolveGameSimulationSettings(targetNode.params ?? {}, doc.settings))
  return {
    doc,
    assetId: canvasAsset.id,
    nodeId: targetNode.id
  }
}

async function applyMxDocToCanvasNode(
  rawAssetId: string | undefined,
  rawNodeId: string | undefined,
  doc: MxDocument,
  nodeTitle?: string
): Promise<{ assetId: string; nodeId: string }> {
  const canvasAsset = resolveOrEnsureCanvasAsset(rawAssetId, { autoCreateCanvas: true })
  if (!canvasAsset) {
    throw new Error('无法定位或创建目标画布资产')
  }
  const graphJson = (canvasAsset.genParams as Record<string, unknown> | undefined)?.graphJson as
    GraphDocument | undefined
  const nodes = Array.isArray(graphJson?.nodes) ? graphJson.nodes : []
  const existingNode = rawNodeId
    ? nodes.find((n) => n.id === rawNodeId)
    : [...nodes].reverse().find((n) => n.typeId === 'game.economy')
  const nodeId = existingNode?.id || rawNodeId?.trim() || 'economy_main'
  if (existingNode && existingNode.typeId !== 'game.economy')
    throw new Error('Target must be a game.economy node')
  const ops: McpGraphEditOp[] = [
    {
      op: 'node_upsert',
      nodeId,
      typeId: 'game.economy',
      ...(nodeTitle ? { title: nodeTitle } : {}),
      params: {
        ...(existingNode?.params ?? {}),
        ...mxDocumentPatch(doc)
      }
    }
  ]

  return persistSimulationNode(canvasAsset, nodeId, ops)
}

async function handleEconomyModelOperation(args: Record<string, unknown>, op: string) {
  if (op === 'economy_templates') return economyOperation(args).reply
  const writing = op === 'economy_attach' && args.apply === true
  const nodeIdArg = optionalString(args, 'nodeId')?.trim()
  if (op.startsWith('build_')) {
    if (args.buildDocument != null && !nodeIdArg) return economyOperation(args).reply
    assertProjectOpen()
    const asset = resolveOrEnsureCanvasAsset(optionalString(args, 'assetId'), {
      autoCreateCanvas: false
    })
    const graph = (asset?.genParams as Record<string, unknown> | undefined)?.graphJson as
      GraphDocument | undefined
    const nodes =
      graph?.nodes.filter((n) => n.typeId === 'game.build' && (!nodeIdArg || n.id === nodeIdArg)) ??
      []
    if (nodes.length !== 1) throw new Error('Specify one game.build node or buildDocument')
    const num = linkedNumerical(nodes[0]!.id, graph?.edges ?? [], (id) =>
      graph?.nodes.find((n) => n.id === id)
    )
    return economyOperation(
      args,
      undefined,
      args.numericalDocument ? undefined : numericalInput(num),
      args.buildDocument ? undefined : buildInput(nodes[0])
    ).reply
  }
  if (op === 'numerical_validate' || op === 'numerical_run') {
    if (args.numericalDocument != null) return economyOperation(args).reply
    assertProjectOpen()
    const asset = resolveOrEnsureCanvasAsset(optionalString(args, 'assetId'), {
      autoCreateCanvas: false
    })
    const graph = (asset?.genParams as Record<string, unknown> | undefined)?.graphJson as
      GraphDocument | undefined
    const nodes =
      graph?.nodes.filter(
        (n) => n.typeId === 'game.numerical' && (!nodeIdArg || n.id === nodeIdArg)
      ) ?? []
    if (nodes.length !== 1) throw new Error('Specify one game.numerical node or numericalDocument')
    return economyOperation(args, undefined, numericalInput(nodes[0])).reply
  }
  const carried = optionalString(args, 'mxDocJson')?.trim()
  const supplied = args.economyPlan != null || !!args.economyTemplate
  const needsCanvas =
    writing || !!nodeIdArg || (!carried && (!supplied || args.economyTemplate === 'native'))
  const carrier = carried ? parseMxDocumentJson(carried) : undefined
  let canvas: AssetInfo | undefined
  let nodeId: string | undefined
  let attached: string | undefined
  let linked: MxDocument | undefined
  let numbers: ReturnType<typeof numericalInput>
  let build: ReturnType<typeof buildInput>
  if (needsCanvas) {
    assertProjectOpen()
    canvas =
      resolveOrEnsureCanvasAsset(optionalString(args, 'assetId'), { autoCreateCanvas: false }) ??
      undefined
    if (!canvas && !writing)
      throw new Error('No canvas. Supply an economyPlan, economyTemplate or an economy model node.')
    const graph = (canvas?.genParams as Record<string, unknown> | undefined)?.graphJson as
      GraphDocument | undefined
    const nodes = graph?.nodes ?? []
    const models = nodes.filter((n) => n.typeId === 'game.economyModel')
    if (!nodeIdArg && models.length > 1)
      throw new Error('More than one Economy Model. Specify nodeId.')
    const target = nodeIdArg ? nodes.find((n) => n.id === nodeIdArg) : models[0]
    if (target && target.typeId !== 'game.economyModel')
      throw new Error(
        'Economy operations require game.economyModel. Game Mechanics (game.economy) is a separate node.'
      )
    if (!target && !writing) throw new Error('No game.economyModel node found')
    nodeId = target?.id || nodeIdArg || 'economy_model_' + randomUUID().slice(0, 8)
    attached = readEconomyModelJson(target?.params)
    const source = linkedMechanics(nodeId, graph?.edges ?? [], (id) =>
      nodes.find((n) => n.id === id)
    )
    if (source && (args.economyTemplate === 'native' || !args.economyTemplate))
      linked = mechanicsInput(source)
    if (!args.buildDocument) {
      build = buildInput(
        linkedBuild(nodeId, graph?.edges ?? [], (id) => nodes.find((n) => n.id === id))
      )
    }
    if (!args.numericalDocument) {
      const numSource = linkedNumerical(nodeId, graph?.edges ?? [], (id) =>
        nodes.find((n) => n.id === id)
      )
      numbers = numericalInput(numSource)
    }
  }
  const request = !supplied && attached ? { ...args, economyPlan: attached } : args
  const result = economyOperation(request, linked ?? carrier, numbers, build)
  if (!writing || !result.attach || !nodeId) return result.reply
  if (result.attach.drivers.some((d) => d.kind === 'mx') && !linked)
    throw new Error(
      'Connect the Game Mechanics out-text port to the Economy Model input before saving a native mapping.'
    )
  canvas ??=
    resolveOrEnsureCanvasAsset(optionalString(args, 'assetId'), { autoCreateCanvas: true }) ??
    undefined
  if (!canvas) throw new Error('Could not locate the target canvas')
  const info = await persistSimulationNode(canvas, nodeId, [
    {
      op: 'node_upsert',
      nodeId,
      typeId: 'game.economyModel',
      params: economyModelPatch(result.attach)
    }
  ])
  return { ...result.reply, applied: true, ...info }
}

async function persistSimulationNode(
  canvasAsset: AssetInfo,
  nodeId: string,
  ops: McpGraphEditOp[]
): Promise<{ assetId: string; nodeId: string }> {
  const requestId = randomUUID()
  pendingMcpGraphEditResults.delete(requestId)
  notifyChatCanvasOperation()
  broadcastToAllWindows(IpcChannels.MCP_GRAPH_EDIT, {
    requestId,
    assetId: canvasAsset.id,
    ops,
    openEditor: true
  })

  let handledByRenderer = false
  try {
    for (let i = 0; i < 15; i++) {
      await sleep(200)
      const report = pendingMcpGraphEditResults.get(requestId)
      if (!report) continue
      if (report.ok) {
        handledByRenderer = true
      }
      break
    }
  } finally {
    pendingMcpGraphEditResults.delete(requestId)
  }

  if (isDraftAssetId(canvasAsset.id)) {
    const draftAsset = getOrEnsureDraftCanvasSnapshot(canvasAsset.id)
    const prevGraph = ((draftAsset.genParams as Record<string, unknown> | undefined)?.graphJson ?? {
      nodes: [],
      edges: []
    }) as GraphDocument
    const editRes = applyGraphEditOps(prevGraph, ops)
    uiDraftCanvasCache.set(canvasAsset.id, {
      ...draftAsset,
      genParams: {
        ...(draftAsset.genParams ?? {}),
        graphJson: editRes.graph
      }
    })
  } else if (!handledByRenderer) {
    const latestAsset = findAssetOrThrow(canvasAsset.id)
    const prevGraph = ((latestAsset.genParams as Record<string, unknown> | undefined)
      ?.graphJson ?? {
      nodes: [],
      edges: []
    }) as GraphDocument
    const editRes = applyGraphEditOps(prevGraph, ops)
    const updated = projectService.updateAsset({
      ...latestAsset,
      genParams: {
        ...(latestAsset.genParams ?? {}),
        graphJson: editRes.graph
      }
    })
    broadcastToAllWindows(IpcChannels.ASSET_UPDATED, updated)
  }

  uiActiveCanvasAssetId = canvasAsset.id
  lastMcpGraphEditTarget = {
    assetId: canvasAsset.id,
    nodeIds: [nodeId]
  }
  return { assetId: canvasAsset.id, nodeId }
}

function readTutorialAlignment(value: unknown): StepAlignment[] {
  if (!Array.isArray(value) || !value.length) {
    throw new Error('缺少 alignment：请把 screen_record_stop 返回的 alignment 原样传入')
  }
  return value.map((item, at) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`alignment[${at}] 不是对象`)
    }
    const row = item as Record<string, unknown>
    const index = Number(row.index)
    const startSec = Number(row.startSec)
    const endSec = Number(row.endSec)
    if (!Number.isFinite(index) || !Number.isFinite(startSec) || !Number.isFinite(endSec)) {
      throw new Error(`alignment[${at}] 缺少合法的 index / startSec / endSec`)
    }
    return {
      index,
      title: typeof row.title === 'string' ? row.title : '',
      caption: typeof row.caption === 'string' ? row.caption : '',
      startSec,
      endSec
    }
  })
}

function readTutorialComposeSteps(
  value: unknown
): import('./tutorialComposeService').TutorialComposeStepInput[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((row) => ({
      ...(typeof row.index === 'number' && Number.isFinite(row.index) ? { index: row.index } : {}),
      ...(typeof row.narration === 'string' ? { narration: row.narration } : {}),
      ...(typeof row.caption === 'string' ? { caption: row.caption } : {}),
      ...(typeof row.voiceRelativePath === 'string'
        ? { voiceRelativePath: row.voiceRelativePath }
        : {}),
      ...(typeof row.sfxRelativePath === 'string' ? { sfxRelativePath: row.sfxRelativePath } : {}),
      ...(typeof row.voice === 'string' ? { voice: row.voice } : {}),
      ...(typeof row.model === 'string' ? { model: row.model } : {}),
      ...(typeof row.providerInstanceId === 'string'
        ? { providerInstanceId: row.providerInstanceId }
        : {})
    }))
}

/** 校验资产库文件夹 id 存在（不存在直接报错，避免资产落进无效目录） */
function assertFolderExists(folderId: string | null): void {
  if (!folderId) return
  const folders = projectService.listFolders()
  if (!folders.some((folder) => folder.id === folderId)) {
    throw new Error(`资产库文件夹不存在：${folderId}（用 folder_list 查询可用 id）`)
  }
}

function findAssetOrThrow(assetId: string): AssetInfo {
  const asset = projectService.listAssets().find((item) => item.id === assetId)
  if (!asset) throw new Error(`资产不存在：${assetId}（用 asset_list 查询可用 id）`)
  return asset
}

/** 读取字符串数组参数（去空值并去重）；非数组返回空数组 */
function readStringList(args: Record<string, unknown>, key: string): string[] {
  const value = args[key]
  if (!Array.isArray(value)) return []
  return [
    ...new Set(
      value
        .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
        .map((item) => item.trim())
    )
  ]
}

/** 读取可选数字参数；非有限数值返回 undefined */
function optionalNumber(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value)
  }
  return undefined
}

/**
 * 「口播=画面」的硬约束：`doClick` / `doDblClick` / `doContextMenu` / `fillText` 都靠
 * `tutorialId` 定位，缺了它就没有任何**可见**动作。
 *
 * 旧实现静默跳过动作却照样回 ok：agent 以为点了，成片里什么都没发生。宁可报错让它补上。
 * 抽成导出函数是为了能被真正测到（这段逻辑在工具 handler 深处，没法单独调用）。
 */
export function assertTutorialActionTarget(input: {
  wantsPointer: boolean
  fillText: string | null | undefined
  tutorialId?: string | undefined
}): void {
  if ((input.wantsPointer || input.fillText != null) && !input.tutorialId) {
    throw new Error(
      'doClick / doDblClick / doContextMenu / fillText 必须同时给 tutorialId：没有它就没有任何可见动作（约定：' +
        TUTORIAL_UI_ID_HINT +
        '）'
    )
  }
}

/** 录制失败的原因键 → 给模型看的可执行说明（主进程不产出最终 UI 文案，这里只服务 Agent） */
function screenRecordReasonText(
  reasonKey: string,
  params?: Record<string, string | number>
): string {
  const map: Record<string, string> = {
    alreadyRecording: '已经在录制中：先 screen_record_stop 结束上一段，再开始新的',
    startingRecording: '正在启动录制（探测 ffmpeg），稍等一下再试',
    stopping:
      '上一段录制正在编码收尾：等它结束（HUD 会显示「编码中」），或稍后用 screen_record_status 取结果',
    badOptions: '录制参数不合法',
    fpsInvalid: 'fps 不合法：给 1~15 的数字',
    durationInvalid: `maxSeconds 不合法：给 1~${SCREEN_RECORD_LIMITS.maxSeconds} 的数字`,
    projectNotOpen: '没有打开工程：录制产物要落进工程，请先打开或新建工程',
    ffmpegMissing: '未找到可用的 ffmpeg：请在设置页一键安装后重试（录制结果的编码需要它）',
    ffmpegInstalling: 'ffmpeg 正在安装中，稍等片刻再开始录制',
    lowDiskSpace: '临时目录可用空间不足：请清理磁盘后重试（最坏情况要写约 2GB 帧文件）',
    noTargetWindow: '找不到可录制的主窗口',
    notRecording: '当前没有在录制',
    stepTitleRequired: '步骤标题不能为空',
    emptyRecording: '这一段没有录到有效画面（每次抓帧都失败或写盘全失败），没有产出',
    encodeFailed: `编码失败：${params?.detail ?? '未知原因'}`
  }
  return map[reasonKey] ?? `录制失败：${reasonKey}`
}

/** 读取高亮框参数（四个数字都要有；缺任何一个就当没给，而不是给个歪框） */
function readFocusArg(args: Record<string, unknown>, key: string): ScreenRecordFocus | undefined {
  const value = args[key]
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const obj = value as Record<string, unknown>
  const nums = (['x', 'y', 'width', 'height'] as const).map((k) =>
    typeof obj[k] === 'number' ? (obj[k] as number) : Number(obj[k])
  )
  if (nums.some((n) => !Number.isFinite(n))) return undefined
  const [x, y, width, height] = nums as [number, number, number, number]
  if (width <= 0 || height <= 0) return undefined
  return { x, y, width, height }
}

/** 读取合成指针参数（x/y 必需；click 可选） */
function readCursorArg(args: Record<string, unknown>, key: string): ScreenRecordCursor | undefined {
  const value = args[key]
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const obj = value as Record<string, unknown>
  const x = typeof obj.x === 'number' ? obj.x : Number(obj.x)
  const y = typeof obj.y === 'number' ? obj.y : Number(obj.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined
  return { x, y, ...(obj.click === true ? { click: true } : {}) }
}

/**
 * 读取数字数组参数（去重）；非数组返回空数组。
 *
 * 与 `readStringList` 同形，但用于 Meshy 动作库的 `actionIds`（数字 id）。
 * 接受数字字符串，因为不少 MCP 客户端会把 JSON 数字序列化成字符串。
 */
function readNumberList(args: Record<string, unknown>, key: string): number[] {
  const value = args[key]
  if (!Array.isArray(value)) return []
  const out: number[] = []
  for (const item of value) {
    const n = typeof item === 'number' ? item : typeof item === 'string' ? Number(item) : NaN
    if (Number.isFinite(n) && !out.includes(n)) out.push(n)
  }
  return out
}

/** 最近一次通过 graph_edit 操作的画布资产与触达节点列表：供紧接着的 task_run / graph_read 缺省复用 */
let lastMcpGraphEditTarget: { assetId: string; nodeIds: string[] } | null = null

/**
 * 渲染层当前打开在左侧窗口的画布资产 ID：
 * - `string`：左侧当前打开的画布资产 ID（包含已落盘资产或 `draft:<uuid>` 内存草稿画布）
 * - `null`：左侧当前明确未打开任何画布（`Left Window Active Editor: None`）
 * - `undefined`：尚未收到前端画布上下文同步（如纯外部 MCP 客户端直连或单测）
 */
let uiActiveCanvasAssetId: string | null | undefined = undefined

/** 渲染层内存草稿画布（`draft:<uuid>`）的轻量镜像缓存，供主进程 MCP 工具在不强制落盘的情况下读写当前打开的草稿画布 */
const uiDraftCanvasCache = new Map<string, AssetInfo>()

function getOrEnsureDraftCanvasSnapshot(
  draftId: string,
  meta?: { name?: string; type?: AssetInfo['type']; nodes?: GraphDocument['nodes'] }
): AssetInfo {
  const existing = uiDraftCanvasCache.get(draftId)
  const prevGen = (existing?.genParams ?? {}) as Record<string, unknown>
  const prevGraph: GraphDocument = (prevGen.graphJson as GraphDocument | undefined) ?? {
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 }
  }
  const nextGraph: GraphDocument = meta?.nodes
    ? {
        ...prevGraph,
        nodes: meta.nodes,
        edges: Array.isArray(prevGraph.edges) ? prevGraph.edges : [],
        viewport: prevGraph.viewport ?? { x: 0, y: 0, zoom: 1 }
      }
    : prevGraph
  const now = new Date().toISOString()
  const snapshot: AssetInfo = {
    id: draftId,
    name: meta?.name?.trim() || existing?.name || '新建画布',
    type: meta?.type ?? existing?.type ?? 'canvas',
    relativePath: existing?.relativePath ?? '',
    version: existing?.version ?? 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    genParams: {
      ...prevGen,
      graphJson: nextGraph
    }
  }
  uiDraftCanvasCache.set(draftId, snapshot)
  return snapshot
}

/**
 * 从渲染层每轮对话上报的 `canvasContext`（`buildActiveWorkspaceContext`）同步左侧当前打开的画布状态：
 * - 若左侧打开了画布（无论已保存资产还是 `draft:<uuid>` 新建草稿），锁定为当前活动画布；
 * - 若左侧未打开任何画布（`Left Window Active Editor: None`），标记为 `null` 并清空陈旧的 `lastMcpGraphEditTarget`，
 *   确保此时触发技能或建图工具会直接新建并打开一张新画布，绝不静默篡改后台已关闭的旧画布。
 */
export function syncActiveCanvasFromWorkspaceContext(canvasContext?: string): void {
  const text = canvasContext?.trim() ?? ''
  if (!text) {
    uiActiveCanvasAssetId = undefined
    return
  }
  const activeMatch =
    /Active canvas asset:\s*"([^"]*)"\s*\(assetId:\s*"([^"]+)"(?:,\s*type:\s*([a-zA-Z0-9_-]+))?\)/i.exec(
      text
    )
  if (activeMatch) {
    const name = activeMatch[1]?.trim() || '新建画布'
    const id = activeMatch[2]?.trim() || ''
    const rawType = activeMatch[3]?.trim() as AssetInfo['type'] | undefined
    if (id) {
      uiActiveCanvasAssetId = id
      if (isDraftAssetId(id)) {
        const parsedNodes: GraphDocument['nodes'] = []
        const nodeRegex = /^\s*\*\s+([^\s[\]]+)\s+\[([^\]]+)\]\s+"([^"]*)"/gm
        let m: RegExpExecArray | null
        while ((m = nodeRegex.exec(text)) !== null) {
          const nodeId = m[1]?.trim()
          const typeId = m[2]?.trim()
          const title = m[3]?.trim()
          if (nodeId && typeId) {
            const def = getNodeType(typeId)
            parsedNodes.push({
              id: nodeId,
              typeId,
              category: def?.category ?? 'asset',
              title: title || def?.label || typeId,
              position: { x: 0, y: 0 },
              params: def?.defaultParams ? def.defaultParams() : {}
            })
          }
        }
        getOrEnsureDraftCanvasSnapshot(id, {
          name,
          type: rawType || 'canvas',
          nodes: parsedNodes
        })
      }
      if (lastMcpGraphEditTarget?.assetId !== id) {
        lastMcpGraphEditTarget = { assetId: id, nodeIds: [] }
      }
      return
    }
  }
  if (/Left Window Active Editor:\s*None/i.test(text)) {
    uiActiveCanvasAssetId = null
    lastMcpGraphEditTarget = null
  }
}

function safeListProjectAssets(): AssetInfo[] {
  try {
    return projectService.listAssets()
  } catch {
    return []
  }
}

function createCanvasOrDraftSnapshot(name?: string): AssetInfo {
  try {
    const created = projectService.createAsset({
      type: 'canvas',
      ...(name?.trim() ? { name: name.trim() } : {})
    })
    broadcastToAllWindows(IpcChannels.ASSET_UPDATED, created)
    return created
  } catch {
    const draftId = createDraftAssetId()
    return getOrEnsureDraftCanvasSnapshot(draftId, {
      type: 'canvas',
      ...(name?.trim() ? { name: name.trim() } : {})
    })
  }
}

/**
 * 解析或按需创建当前工程的宿主画布资产：
 * - 若左侧窗口已打开画布（`uiActiveCanvasAssetId` 为非空字符串），技能注入与缺省画布操作严格优先定位当前打开的画布（含 `draft:<uuid>` 草稿画布）；
 * - 若左侧窗口明确未打开任何画布（`uiActiveCanvasAssetId === null`），触发技能或建图时直接自动新建并打开新自由画布（未打开 Studio 工程时自动降级创建 `draft:<uuid>` 内存自由画布），绝不覆盖后台已关闭的旧画布；
 * - 若未同步 UI 状态（外部 MCP 直连或单测），保留按显式 `assetId` / `lastMcpGraphEditTarget` / 工程现有画布回退。
 */
export function resolveOrEnsureCanvasAsset(
  rawAssetId: string | undefined,
  options?: { autoCreateCanvas?: boolean; preferUiActiveCanvas?: boolean }
): AssetInfo | undefined {
  const trimmed = rawAssetId?.trim() ?? ''
  const assets = safeListProjectAssets()
  const hasGraphDoc = (item: AssetInfo | undefined): item is AssetInfo => {
    if (!item) return false
    const graphJson = (item.genParams as Record<string, unknown> | undefined)?.graphJson as
      GraphDocument | undefined
    return Boolean(graphJson && Array.isArray(graphJson.nodes))
  }
  const resolveById = (id: string): AssetInfo | undefined => {
    if (isDraftAssetId(id)) {
      return getOrEnsureDraftCanvasSnapshot(id)
    }
    return assets.find((item) => item.id === id)
  }

  // 技能工作流注入（preferUiActiveCanvas=true）：严格遵循左侧当前打开的画面，未打开画布则新建，避免被模型从资产列表里挑出的旧画布 ID 带偏
  if (options?.preferUiActiveCanvas) {
    if (typeof uiActiveCanvasAssetId === 'string' && uiActiveCanvasAssetId) {
      const active = resolveById(uiActiveCanvasAssetId)
      if (hasGraphDoc(active)) return active
    }
    if (uiActiveCanvasAssetId === null) {
      if (lastMcpGraphEditTarget?.assetId) {
        const recent = resolveById(lastMcpGraphEditTarget.assetId)
        if (hasGraphDoc(recent)) return recent
      }
      if (options?.autoCreateCanvas) {
        const created = createCanvasOrDraftSnapshot()
        uiActiveCanvasAssetId = created.id
        lastMcpGraphEditTarget = { assetId: created.id, nodeIds: [] }
        return created
      }
      return undefined
    }
  }

  if (trimmed && trimmed !== 'current' && trimmed !== 'active') {
    if (isDraftAssetId(trimmed)) {
      return getOrEnsureDraftCanvasSnapshot(trimmed)
    }
    return findAssetOrThrow(trimmed)
  }

  // 1. 优先取左侧当前打开的活动画布（含 draft 内存画布）
  if (typeof uiActiveCanvasAssetId === 'string' && uiActiveCanvasAssetId) {
    const active = resolveById(uiActiveCanvasAssetId)
    if (hasGraphDoc(active)) return active
  }

  // 2. 其次复用当前回合已编辑/创建的画布
  if (lastMcpGraphEditTarget?.assetId) {
    const recent = resolveById(lastMcpGraphEditTarget.assetId)
    if (hasGraphDoc(recent)) return recent
  }

  // 3. 若左侧明确没有打开任何画布（uiActiveCanvasAssetId === null），绝不回退去改后台关闭的旧画布
  if (uiActiveCanvasAssetId === null) {
    if (options?.autoCreateCanvas) {
      const created = createCanvasOrDraftSnapshot()
      uiActiveCanvasAssetId = created.id
      lastMcpGraphEditTarget = { assetId: created.id, nodeIds: [] }
      return created
    }
    return undefined
  }

  // 4. 无 UI 上下文时（如外部 MCP 直连或无头测试）：回退到工程内的画布资产
  const canvasAssets = assets
    .filter((item) => item.type === 'canvas' && hasGraphDoc(item))
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
  if (canvasAssets.length) return canvasAssets[0]

  const anyGraphHost = assets
    .filter((item) => hasGraphDoc(item))
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
  if (anyGraphHost.length) return anyGraphHost[0]

  if (options?.autoCreateCanvas) {
    const created = createCanvasOrDraftSnapshot()
    uiActiveCanvasAssetId = created.id
    lastMcpGraphEditTarget = { assetId: created.id, nodeIds: [] }
    return created
  }
  return undefined
}

/**
 * 解析视频帧类工具的源视频：优先 `relativePath`，其次 `assetId` 反查资产路径。
 *
 * 三个取帧 / 关键帧工具都同时接受两者（与 `transcribe_audio` / `audio_separate`
 * 的既有口径一致：给 assetId 更方便，给路径更直接）。
 */
function resolveVideoRelativePath(args: Record<string, unknown>): string {
  const relativePath = optionalString(args, 'relativePath')
  if (relativePath) return relativePath
  const assetId = optionalString(args, 'assetId')
  if (!assetId) throw new Error('需要 assetId 或 relativePath 指定一个视频')
  const asset = findAssetOrThrow(assetId)
  const resolved = asset.relativePath?.trim()
  if (!resolved) throw new Error(`资产没有可用的文件路径：${assetId}`)
  return resolved
}

/**
 * decide 工具的证据来源：把工程内文本资产读成 state。
 * 单份（assetId）与多份（assetIds）合并；先 assetId，再 assetIds 的顺序，
 * 每条带资产名与相对路径，便于决策模型引用来源。读不到正文的资产直接跳过。
 */
async function readDecisionEvidence(
  args: Record<string, unknown>
): Promise<DecisionEvidenceItem[]> {
  const ids = [optionalString(args, 'assetId')?.trim(), ...readStringList(args, 'assetIds')].filter(
    (id): id is string => Boolean(id)
  )
  if (!ids.length) return []

  const evidence: DecisionEvidenceItem[] = []
  const seen = new Set<string>()
  for (const assetId of ids) {
    if (seen.has(assetId)) continue
    seen.add(assetId)
    const asset = findAssetOrThrow(assetId)
    const relativePath = asset.relativePath?.trim()
    if (!relativePath) continue
    const content = await projectService.readProjectFile(relativePath)
    if (!content?.trim()) continue
    evidence.push({
      title: asset.name?.trim() || asset.id,
      path: relativePath,
      text: content
    })
  }
  return evidence
}

/**
 * 资产规范质检 / 返工的公共入口：本进程只做资产存在性校验与参数整形，
 * 真正的逐像素判定与（可选）返工在渲染层跑——要解码整图，走渲染层作业通道往返。
 */
async function runAssetQcTool(args: Record<string, unknown>, fix: boolean): Promise<unknown> {
  assertProjectOpen()
  const assetId = optionalString(args, 'assetId')?.trim()
  const assetIds = readStringList(args, 'assetIds')
  if (!assetId && !assetIds.length) {
    throw new Error('请给出 assetId 或 assetIds（要体检的图片资产）')
  }
  if (assetId) findAssetOrThrow(assetId)
  return runRenderJob('asset-qc', {
    ...(assetId ? { assetId } : { assetIds }),
    naming: args.naming === true,
    ...(fix ? { fix: true } : {})
  })
}

/**
 * 时间线文档 → 导出输入。
 *
 * `timeline_export`（出片）与 `timeline_preview`（抽帧预览）共用这一份映射：
 * 预览必须带上与成片相同的画布尺寸、字幕字号/颜色、水印与倍速，否则就成了「预览看着对、导出不对」——
 * 预览的全部价值就在于它等于成片。
 */
function buildTimelineExportInput(
  doc: ScriptTimelineDocument,
  extra?: { defaultFileName?: string; targetPath?: string }
): TimelineExportInput {
  const settings = doc.settings ?? {}
  const hidden = new Set(doc.hiddenTracks ?? [])
  const visibleClips = doc.clips.filter((c) => !hidden.has(c.track))
  return {
    clips: visibleClips.map(toExportClip),
    durationSec: contentEndSecOfTimeline(visibleClips),
    ...(extra?.defaultFileName ? { defaultFileName: extra.defaultFileName } : {}),
    ...(extra?.targetPath ? { targetPath: extra.targetPath } : {}),
    ...(settings.playbackRate ? { playbackRate: settings.playbackRate } : {}),
    ...(settings.exportWidth ? { width: settings.exportWidth } : {}),
    ...(settings.exportHeight ? { height: settings.exportHeight } : {}),
    ...(settings.exportFps ? { fps: settings.exportFps } : {}),
    ...(settings.exportVideoBitrateKbps
      ? { videoBitrateKbps: settings.exportVideoBitrateKbps }
      : {}),
    ...(settings.scaleMode ? { scaleMode: settings.scaleMode } : {}),
    ...(settings.subtitleFontSize ? { subtitleFontSize: settings.subtitleFontSize } : {}),
    ...(settings.subtitleYOffset != null ? { subtitleYOffset: settings.subtitleYOffset } : {}),
    ...(settings.subtitleColor ? { subtitleColor: settings.subtitleColor } : {}),
    ...(settings.subtitleBorderColor ? { subtitleBorderColor: settings.subtitleBorderColor } : {}),
    ...(settings.subtitleBorderWidth != null
      ? { subtitleBorderWidth: settings.subtitleBorderWidth }
      : {}),
    ...(settings.subtitleBoxEnabled != null
      ? { subtitleBoxEnabled: settings.subtitleBoxEnabled }
      : {}),
    ...(settings.subtitleBoxColor ? { subtitleBoxColor: settings.subtitleBoxColor } : {}),
    ...(settings.subtitleBoxOpacity != null
      ? { subtitleBoxOpacity: settings.subtitleBoxOpacity }
      : {}),
    ...(settings.subtitleMotion != null
      ? {
          subtitleMotion:
            settings.subtitleMotion === true || settings.subtitleMotion === 'fade' ? 'fade' : 'none'
        }
      : {}),
    ...(settings.subtitleKaraokeMode ? { subtitleKaraokeMode: settings.subtitleKaraokeMode } : {}),
    ...(settings.subtitleHighlightColor
      ? { subtitleHighlightColor: settings.subtitleHighlightColor }
      : {}),
    ...(settings.subtitleHighlightBgColor
      ? { subtitleHighlightBgColor: settings.subtitleHighlightBgColor }
      : {}),
    ...(settings.mixGains ? { mixGains: settings.mixGains } : {}),
    ...(settings.mixMasterGain != null ? { mixMasterGain: settings.mixMasterGain } : {}),
    ...(settings.mixBassGainDb != null ? { mixBassGainDb: settings.mixBassGainDb } : {}),
    ...(settings.mixTrebleGainDb != null ? { mixTrebleGainDb: settings.mixTrebleGainDb } : {}),
    ...(settings.mixCompression != null ? { mixCompression: settings.mixCompression } : {}),
    ...(settings.mixAutoDucking != null ? { mixAutoDucking: settings.mixAutoDucking } : {}),
    ...(settings.mixDuckingRatio != null ? { mixDuckingRatio: settings.mixDuckingRatio } : {}),
    ...(settings.mixLoudnorm != null ? { mixLoudnorm: settings.mixLoudnorm } : {}),
    ...(settings.watermarkEnabled && settings.watermarkSrc
      ? { watermarkSrc: settings.watermarkSrc }
      : {}),
    ...(settings.watermarkOpacity != null ? { watermarkOpacity: settings.watermarkOpacity } : {}),
    ...(settings.watermarkScale != null ? { watermarkScale: settings.watermarkScale } : {}),
    ...(settings.watermarkPosition === 'br' ||
    settings.watermarkPosition === 'bl' ||
    settings.watermarkPosition === 'tr' ||
    settings.watermarkPosition === 'tl'
      ? { watermarkPosition: settings.watermarkPosition }
      : {}),
    ...(doc.mutedTracks?.length ? { mutedTracks: doc.mutedTracks } : {})
  }
}

/** 抽帧规划的 note → 面向 Agent 的可读说明 */
function previewNoteText(note: TimelinePreviewNote): string {
  switch (note.code) {
    case 'empty-timeline':
      return '时间线内容时长为 0，没有可抽帧的画面'
    case 'invalid-timestamps-dropped':
      return `${note.count} 个时间点不是有限数字，已忽略`
    case 'timestamps-clamped':
      return `${note.count} 个时间点超出成片时长，已夹到片内（成片 ${note.durationSec.toFixed(2)} 秒）`
    case 'timestamps-truncated':
      return `一次最多抽 ${note.limit} 帧，已取前 ${note.limit} 个（共给了 ${note.requested} 个时间点）`
    case 'frame-count-clamped':
      return `抽帧数已从 ${note.requested} 夹到 ${note.applied}（可用范围 1~${MAX_PREVIEW_FRAMES}）`
    default:
      return ''
  }
}

/** 秒 → 成片时间码（m:ss.t），给返回结构里的人读字段 */
function formatTimelineSec(sec: number): string {
  const total = Math.max(0, sec)
  const minutes = Math.floor(total / 60)
  const seconds = total - minutes * 60
  return `${minutes}:${seconds.toFixed(1).padStart(4, '0')}`
}

/**
 * 工具结果里可携带的「给客户端看的图」：data URL 数组，固定放在 `mcpImages` 键上。
 *
 * 工具只管把图塞进这个键，转成 MCP image content 交给协议层（`mcpProtocol`）；
 * 这里把它摘出来，避免 base64 混进文本结果。纯文本客户端拿不到图，仍能从文本读到时间点与说明。
 */
const MCP_IMAGES_KEY = 'mcpImages'

function splitToolImages(result: unknown): { result: unknown; images: McpToolImage[] } {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    return { result, images: [] }
  }
  const record = result as Record<string, unknown>
  const raw = record[MCP_IMAGES_KEY]
  if (!Array.isArray(raw) || !raw.length) return { result, images: [] }
  const images: McpToolImage[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const match = /^data:([^;,]+);base64,(.+)$/.exec(item)
    if (!match) continue
    images.push({ mimeType: match[1], data: match[2] })
  }
  const rest = { ...record }
  delete rest[MCP_IMAGES_KEY]
  return { result: rest, images }
}

/** 读画布或剧本资产的时间线文档；自动识别画布上的 output.timeline 节点 id */
function readTimelineDoc(
  rawAssetId?: string,
  rawNodeId?: string
): { asset: AssetInfo; nodeId?: string; doc: ScriptTimelineDocument } {
  const trimmed = rawAssetId?.trim() ?? ''
  const asset =
    !trimmed || trimmed === 'current' || trimmed === 'active'
      ? resolveOrEnsureCanvasAsset(trimmed || undefined, { autoCreateCanvas: false })
      : isDraftAssetId(trimmed)
        ? getOrEnsureDraftCanvasSnapshot(trimmed)
        : findAssetOrThrow(trimmed)
  if (!asset) {
    throw new Error('未找到目标画布或剧本资产（请传入合法的 assetId）')
  }
  let nodeId = rawNodeId?.trim() || undefined
  if (!nodeId) {
    const graphNodes = (
      (asset.genParams as Record<string, unknown> | undefined)?.graphJson as
        { nodes?: Array<{ id?: string; typeId?: string }> } | undefined
    )?.nodes
    const tlNode = Array.isArray(graphNodes)
      ? graphNodes.find((n) => n?.typeId === 'output.timeline' && typeof n.id === 'string')
      : undefined
    if (tlNode?.id) {
      nodeId = tlNode.id
    }
  }
  return { asset, nodeId, doc: readScriptTimelineFromGenParams(asset.genParams, nodeId) }
}

/** 时间线片段 → 导出链路认识的片段（只挑导出用得到的字段） */
function toExportClip(clip: ScriptTimelineClip): TimelineExportClip {
  const rel =
    clip.relativePath?.trim() ||
    (clip.assetId
      ? projectService
          .listAssets()
          .find((a) => a.id === clip.assetId)
          ?.relativePath?.trim()
      : undefined)
  return {
    track: clip.track,
    ...(clip.lane != null ? { lane: clip.lane } : {}),
    title: clip.title,
    startSec: clip.startSec,
    durationSec: clip.durationSec,
    ...(rel ? { relativePath: rel } : {}),
    ...(clip.text ? { text: clip.text } : {}),
    ...(clip.textColor ? { textColor: clip.textColor } : {}),
    ...(clip.fontSize != null ? { fontSize: clip.fontSize } : {}),
    ...(clip.sourceOffsetSec != null ? { sourceOffsetSec: clip.sourceOffsetSec } : {}),
    ...(clip.speed != null ? { speed: clip.speed } : {}),
    ...(clip.pitchSemitones != null ? { pitchSemitones: clip.pitchSemitones } : {}),
    ...(clip.voiceEffect ? { voiceEffect: clip.voiceEffect } : {}),
    ...(clip.freezeTailSec != null ? { freezeTailSec: clip.freezeTailSec } : {}),
    ...(clip.brightness != null ? { brightness: clip.brightness } : {}),
    ...(clip.contrast != null ? { contrast: clip.contrast } : {}),
    ...(clip.saturation != null ? { saturation: clip.saturation } : {}),
    ...(clip.vibrance != null ? { vibrance: clip.vibrance } : {}),
    ...(clip.temperature != null ? { temperature: clip.temperature } : {}),
    ...(clip.tint != null ? { tint: clip.tint } : {}),
    ...(clip.highlights != null ? { highlights: clip.highlights } : {}),
    ...(clip.shadows != null ? { shadows: clip.shadows } : {}),
    ...(clip.sharpen != null ? { sharpen: clip.sharpen } : {}),
    ...(clip.vignette != null ? { vignette: clip.vignette } : {}),
    ...(clip.fade != null ? { fade: clip.fade } : {}),
    ...(clip.grain != null ? { grain: clip.grain } : {}),
    ...(clip.filterPreset ? { filterPreset: clip.filterPreset } : {}),
    ...(clip.filterIntensity != null ? { filterIntensity: clip.filterIntensity } : {}),
    ...(clip.visualEffect ? { visualEffect: clip.visualEffect } : {}),
    ...(clip.effectIntensity != null ? { effectIntensity: clip.effectIntensity } : {}),
    ...(clip.volume != null ? { volume: clip.volume } : {}),
    ...(clip.loop != null ? { loop: clip.loop } : {}),
    ...(clip.fadeInSec != null ? { fadeInSec: clip.fadeInSec } : {}),
    ...(clip.fadeOutSec != null ? { fadeOutSec: clip.fadeOutSec } : {}),
    ...(clip.overlayX != null ? { overlayX: clip.overlayX } : {}),
    ...(clip.overlayY != null ? { overlayY: clip.overlayY } : {}),
    ...(clip.overlayWidth != null ? { overlayWidth: clip.overlayWidth } : {}),
    ...(clip.overlayHeight != null ? { overlayHeight: clip.overlayHeight } : {}),
    ...(clip.overlayRotation != null ? { overlayRotation: clip.overlayRotation } : {}),
    ...(clip.cropX != null ? { cropX: clip.cropX } : {}),
    ...(clip.cropY != null ? { cropY: clip.cropY } : {}),
    ...(clip.cropWidth != null ? { cropWidth: clip.cropWidth } : {}),
    ...(clip.cropHeight != null ? { cropHeight: clip.cropHeight } : {}),
    ...(clip.opacity != null ? { opacity: clip.opacity } : {}),
    ...(clip.tweenIn ? { tweenIn: clip.tweenIn } : {}),
    ...(clip.tweenInDurationSec != null ? { tweenInDurationSec: clip.tweenInDurationSec } : {}),
    ...(clip.tweenInEase ? { tweenInEase: clip.tweenInEase } : {}),
    ...(clip.tweenOut ? { tweenOut: clip.tweenOut } : {}),
    ...(clip.tweenOutDurationSec != null ? { tweenOutDurationSec: clip.tweenOutDurationSec } : {}),
    ...(clip.tweenOutEase ? { tweenOutEase: clip.tweenOutEase } : {}),
    ...(clip.tweenLoop ? { tweenLoop: clip.tweenLoop } : {}),
    ...(clip.tweenLoopSpeedHz != null ? { tweenLoopSpeedHz: clip.tweenLoopSpeedHz } : {}),
    ...(clip.tweenLoopIntensity != null ? { tweenLoopIntensity: clip.tweenLoopIntensity } : {}),
    ...(clip.cameraMotion ? { cameraMotion: clip.cameraMotion } : {}),
    ...(clip.keyframes?.length ? { keyframes: clip.keyframes } : {}),
    ...(clip.stickerId ? { stickerId: clip.stickerId } : {}),
    ...(clip.stickerColor ? { stickerColor: clip.stickerColor } : {}),
    ...(clip.rawCueText ? { rawCueText: clip.rawCueText } : {}),
    ...(clip.words?.length ? { words: clip.words } : {}),
    ...(clip.anchorCueTag ? { anchorCueTag: clip.anchorCueTag } : {}),
    ...(clip.anchorOffsetSec != null ? { anchorOffsetSec: clip.anchorOffsetSec } : {}),
    ...(clip.anchorMatchDuration != null ? { anchorMatchDuration: clip.anchorMatchDuration } : {}),
    ...(clip.subtitleKaraokeMode ? { subtitleKaraokeMode: clip.subtitleKaraokeMode } : {}),
    ...(clip.subtitleHighlightColor ? { subtitleHighlightColor: clip.subtitleHighlightColor } : {}),
    ...(clip.subtitleHighlightBgColor
      ? { subtitleHighlightBgColor: clip.subtitleHighlightBgColor }
      : {}),
    ...(clip.widgetConfig ? { widgetConfig: clip.widgetConfig } : {}),
    ...(clip.sfxPresetId ? { sfxPresetId: clip.sfxPresetId } : {}),
    ...(clip.transitionInSec != null ? { transitionInSec: clip.transitionInSec } : {}),
    ...(clip.transitionOutSec != null ? { transitionOutSec: clip.transitionOutSec } : {}),
    ...(clip.transitionType ? { transitionType: clip.transitionType } : {})
  }
}

/** 粗剪 warning 码 → 面向 Agent 的可读说明 */
function roughCutWarningText(warning: TimelineRoughCutWarning): string {
  switch (warning.code) {
    case 'no-voice-clips':
      return '时间线上没有配音轨片段：粗剪的依据是配音转写，请先把配音铺到 voice 轨'
    case 'clip-without-speech':
      return `配音片段 ${warning.clipId ?? ''} 内没有匹配到转写分段，已整段保留（可能本就是纯音乐 / 环境音，或转写时间戳对不上）`
    case 'no-speech-detected':
      return '全部配音片段都没匹配到语音：转写结果可能为空，或 segments 的时间戳不属于该配音源文件'
    case 'nothing-to-cut':
      return '按当前阈值没有可剪的静默（这本来就很紧凑，或可以放宽 minSilenceSec）'
    default:
      return warning.code
  }
}

/** 读取转写分段（含文本与可选词级时间戳）；缺字段直接报错，避免拿半个计划去剪时间线 / 生成字幕 */
function readSpeechSegments(value: unknown): TranscribeAudioSegment[] {
  if (!Array.isArray(value) || !value.length) {
    throw new Error(
      '缺少转写分段「segments」：请先用 transcribe_audio 转写配音资产，把它返回的 segments 原样传进来'
    )
  }
  return value.map((item, index) => {
    const row = (item ?? {}) as Record<string, unknown>
    const startSec = Number(row.startSec)
    const endSec = Number(row.endSec)
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) {
      throw new Error(`第 ${index + 1} 个 segment 缺少合法的 startSec / endSec（秒）`)
    }
    const words = Array.isArray(row.words)
      ? row.words
          .map((w) => {
            const wr = (w ?? {}) as Record<string, unknown>
            const ws = Number(wr.startSec)
            const we = Number(wr.endSec)
            const wt =
              typeof wr.text === 'string' ? wr.text : typeof wr.word === 'string' ? wr.word : ''
            return Number.isFinite(ws) && Number.isFinite(we) && wt
              ? { text: wt, startSec: ws, endSec: we }
              : null
          })
          .filter((w): w is { text: string; startSec: number; endSec: number } => Boolean(w))
      : undefined
    return {
      startSec,
      endSec,
      text: typeof row.text === 'string' ? row.text : '',
      ...(words?.length ? { words } : {})
    }
  })
}

/** 时间线编辑指令的类型名（`subtitles` 在主进程展开成区间替换 + 新增） */
const TIMELINE_EDIT_OPS = [
  'add',
  'update',
  'batchUpdate',
  'applyTemplate',
  'remove',
  'subtitles',
  'syncCues'
] as const

/** 主进程口径的片段 id 工厂：前缀带时间戳，同一批编辑内不重名 */
function mcpClipIdFactory(): (track: ScriptTimelineTrackKind, index: number) => string {
  const stamp = Date.now().toString(36)
  return (track, index) => `clip:${stamp}:${track}:${index}`
}

/**
 * 读取编辑指令行；op 不认识 / 不是对象直接报错。
 *
 * 与「单条失败只记 failure」的分工：这里是**调用方把 API 用错了**（必须整体重发），
 * 而 id 找不到、时长非法属于**数据问题**，交给共享层记 failure 继续跑其余的指令。
 */
function readTimelineEditRows(value: unknown, allowEmpty = false): Record<string, unknown>[] {
  if (!Array.isArray(value) || !value.length) {
    if (allowEmpty && Array.isArray(value)) return []
    throw new Error(
      `缺少编辑指令「operations」：至少给一条 { op: ${TIMELINE_EDIT_OPS.map((o) => `"${o}"`).join(' | ')} }`
    )
  }
  return value.map((item, index) => {
    const label = `第 ${index + 1} 条 operation`
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`${label} 不是对象`)
    }
    const row = item as Record<string, unknown>
    const op = typeof row.op === 'string' ? row.op.trim() : ''
    if (!TIMELINE_EDIT_OPS.includes(op as (typeof TIMELINE_EDIT_OPS)[number])) {
      throw new Error(
        `${label} 的 op 不认识：${op || '(空)'}（可用 ${TIMELINE_EDIT_OPS.join(' / ')}）`
      )
    }
    return row
  })
}

/** 片段草稿：把 assetId 解析成工程内相对路径与标题（Agent 不必自己查路径） */
function resolveTimelineDraft(value: unknown, label: string): TimelineClipDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} 不是对象：需含 track 与 durationSec`)
  }
  const row = { ...(value as Record<string, unknown>) }
  const track = typeof row.track === 'string' ? row.track.trim() : ''
  if (!track)
    throw new Error(`${label} 缺少 track（video / overlay / voice / subtitle / music / sfx）`)
  const durationSec = Number(row.durationSec)
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error(`${label} 缺少合法的 durationSec（秒，需大于 0）`)
  }
  if (track === 'overlay' && row.volume === undefined) {
    // 画中画（B-Roll / 伴舞小窗）未显式指定音量时默认静音，避免原片底噪或未对齐对白盖过主轨
    row.volume = 0
  }
  const assetId = typeof row.assetId === 'string' ? row.assetId.trim() : ''
  if (assetId) {
    const asset = findAssetOrThrow(assetId)
    if (!asset.relativePath) {
      throw new Error(`${label} 的资产「${asset.name}」没有媒体文件（数据型资产不能铺轨）`)
    }
    row.assetId = assetId
    row.relativePath = asset.relativePath
    if (typeof row.title !== 'string' || !row.title.trim()) row.title = asset.name
  }
  return row as unknown as TimelineClipDraft
}

/** 把指令行解析成共享层认识的编辑指令（资产引用解析 + 字幕展开成区间替换） */
function buildTimelineEditOperations(
  rows: Record<string, unknown>[],
  doc: ScriptTimelineDocument,
  makeClipId: (track: ScriptTimelineTrackKind, index: number) => string
): TimelineEditOperation[] {
  const operations: TimelineEditOperation[] = []
  rows.forEach((row, index) => {
    const label = `第 ${index + 1} 条 operation`
    if (row.op === 'add') {
      const clips = Array.isArray(row.clips) ? row.clips : []
      if (!clips.length) throw new Error(`${label}（add）缺少 clips 数组：至少给一枚要铺的片段`)
      const gapSec = Number(row.gapSec)
      operations.push({
        op: 'add',
        clips: clips.map((item, at) => resolveTimelineDraft(item, `${label} 第 ${at + 1} 枚片段`)),
        ...(Number.isFinite(gapSec) ? { gapSec: Math.max(0, gapSec) } : {})
      })
      return
    }
    if (row.op === 'update') {
      const clipId = typeof row.clipId === 'string' ? row.clipId.trim() : ''
      if (!clipId) throw new Error(`${label}（update）缺少 clipId（用 timeline_read 查片段 id）`)
      const patch = row.patch
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        throw new Error(`${label}（update）缺少 patch 对象：把要改的字段放进去`)
      }
      operations.push({ op: 'update', clipId, patch: patch as TimelineClipPatch })
      return
    }
    if (row.op === 'batchUpdate') {
      const patch = row.patch
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        throw new Error(`${label}（batchUpdate）缺少 patch 对象：把要批量改的字段放进去`)
      }
      const track = typeof row.track === 'string' && row.track.trim() ? row.track.trim() : undefined
      const clipIds = readStringList(row, 'clipIds')
      operations.push({
        op: 'batchUpdate',
        ...(track ? { track: track as ScriptTimelineTrackKind } : {}),
        ...(clipIds.length ? { clipIds } : {}),
        patch: patch as TimelineClipPatch
      })
      return
    }
    if (row.op === 'applyTemplate') {
      const templateId = typeof row.templateId === 'string' ? row.templateId.trim() : ''
      if (!templateId) {
        throw new Error(`${label}（applyTemplate）缺少 templateId`)
      }
      operations.push({ op: 'applyTemplate', templateId })
      return
    }
    if (row.op === 'remove') {
      const clipIds = readStringList(row, 'clipIds')
      if (!clipIds.length) throw new Error(`${label}（remove）缺少 clipIds 数组`)
      operations.push({ op: 'remove', clipIds })
      return
    }
    if (row.op === 'syncCues') {
      operations.push({ op: 'syncCues' })
      return
    }
    // subtitles：转写分段 → 字幕片段；replace 模式顺手替换与该配音区间重叠的旧字幕
    const voiceClipId = typeof row.voiceClipId === 'string' ? row.voiceClipId.trim() : ''
    if (!voiceClipId) {
      throw new Error(`${label}（subtitles）缺少 voiceClipId：先 timeline_read 看配音轨片段 id`)
    }
    const voice = doc.clips.find((clip) => clip.id === voiceClipId)
    if (!voice) throw new Error(`${label}（subtitles）配音片段不存在：${voiceClipId}`)
    if (voice.track !== 'voice') {
      throw new Error(`${label}（subtitles）片段 ${voiceClipId} 在 ${voice.track} 轨上，不是配音轨`)
    }
    const subtitleClips = buildSubtitleClipsFromTranscription(
      voice,
      readSpeechSegments(row.segments),
      (at) => makeClipId('subtitle', at)
    )
    if (!subtitleClips.length) {
      throw new Error(
        `${label}（subtitles）转写分段里没有可用文本，没有生成任何字幕（检查 segments 的 text 是否为空）`
      )
    }
    const drafts = subtitleClips.map((clip) => ({ ...clip }))
    if (row.mode === 'append') {
      operations.push({ op: 'add', clips: drafts })
      return
    }
    operations.push({
      op: 'replaceRange',
      track: 'subtitle',
      range: { startSec: voice.startSec, endSec: voice.startSec + voice.durationSec },
      clips: drafts
    })
  })
  return operations
}

/** 编辑失败码 → 面向 Agent 的可读说明 */
function timelineEditFailureText(failure: TimelineEditFailure): string {
  const target = failure.target ? `「${failure.target}」` : ''
  switch (failure.code) {
    case 'clip-not-found':
      return `${failure.op} ${target}：片段不在时间线上——粗剪会切分片段并改名（如 clip-1 → clip-1~2），重排后请重新 timeline_read 拿最新 id`
    case 'invalid-track':
      return `${failure.op} ${target}：轨道名不认识（可用 video / overlay / voice / subtitle / music / sfx）`
    case 'invalid-duration':
      return `${failure.op} ${target}：时长必须大于 0 秒`
    case 'empty-patch':
      return `${failure.op} ${target}：patch 里没有可识别的字段（id / track 不能改，换轨请 remove + add）`
    case 'invalid-template':
      return `${failure.op} ${target}：未知的成片模板 ID`
    default:
      return `${failure.op} ${target}：${failure.code}`
  }
}

/**
 * 解析「工程内媒体文件」入参：优先 assetId（取其 relativePath），其次 relativePath。
 * 拒绝绝对路径与 `..` 越界，保证 MCP 不会读到工程根目录之外。
 */
function resolveProjectRelativePath(
  args: Record<string, unknown>,
  label: string
): { relativePath: string; assetId: string | null } {
  const assetId = optionalString(args, 'assetId') ?? null
  if (assetId) {
    const asset = findAssetOrThrow(assetId)
    const resolved = normalizeProjectRelativePath(asset.relativePath ?? '')
    if (!resolved) throw new Error(`资产「${asset.name}」还没有${label}文件（relativePath 为空）`)
    return { relativePath: resolved, assetId }
  }
  const raw = optionalString(args, 'relativePath')
  if (!raw) throw new Error(`缺少 assetId 或 relativePath（用于定位${label}文件，二选一）`)
  const resolved = normalizeProjectRelativePath(raw)
  if (!resolved) throw new Error('relativePath 必须是工程内相对路径（不接受绝对路径或 .. 越界）')
  return { relativePath: resolved, assetId: null }
}

function assertProjectOpen(): void {
  if (!projectService.isOpen()) {
    throw new Error('请先在应用中打开工程（或调用 project_open）')
  }
}

async function readVoiceProfiles(): Promise<VoiceProfile[]> {
  try {
    const raw = await projectService.readProjectFile(VOICE_PROFILES_RELATIVE_PATH)
    return normalizeVoiceProfiles(raw ? JSON.parse(raw) : null)
  } catch {
    return []
  }
}

async function writeVoiceProfiles(profiles: VoiceProfile[]): Promise<void> {
  const ok = await projectService.writeProjectFile({
    relativePath: VOICE_PROFILES_RELATIVE_PATH,
    content: serializeVoiceProfiles(profiles)
  })
  if (!ok) throw new Error('角色音色档案写入失败')
}

/** 终态报告保留时长：task_status 在此期间仍可查到结果，超时自动回收 */
const TASK_REPORT_RETENTION_MS = 10 * 60 * 1000

/** MCP task_run 的渲染层回报（受理 / 终态），task_status 从这里读 */
const pendingMcpTaskReports = new Map<string, McpTaskReportPayload>()
const taskReportCleanups = new Map<string, NodeJS.Timeout>()

/** mcpTaskId → 旁路活动 id：task_run 的产物路径随终态回报到达时据此收尾活动 */
const pendingMcpTaskActivities = new Map<string, string>()
/** assetId → 当前正在执行中的 mcpTaskId，避免 Agent 重复调用 task_run 产生多条失败活动卡片 */
const activeMcpTaskByAssetId = new Map<string, string>()
/** mcpTaskId → 发起该画布运行的对话 sessionId（多会话并行时按会话定向中止） */
const mcpTaskSessionByTaskId = new Map<string, string>()
/** mcpTaskId → 允许在对话正常结束后继续后台运行的脱钩任务（如一句话游戏卡自动运行） */
const detachedMcpTaskIds = new Set<string>()

/**
 * 派发一次画布运行（task_run 与「一句话生成游戏」的自动运行 / 游戏卡「运行」按钮共用）：
 * 登记为界面可见的旁路活动——终点由渲染层回报本轮产物相对路径后收尾，
 * 任务列表 / 执行日志 / AI 对话流三处共用这一条记录出预览。返回 mcpTaskId。
 */
function dispatchMcpCanvasRun(
  asset: { id: string; name: string },
  nodeIds: string[] = [],
  options?: { keepAliveAfterSessionEnd?: boolean }
): string {
  const canvasAgentRoot = mcpCallContextStorage.getStore()?.canvasAgentRoot
  const existingTaskId = activeMcpTaskByAssetId.get(asset.id)
  if (existingTaskId && pendingMcpTaskActivities.has(existingTaskId)) {
    const existingReport = pendingMcpTaskReports.get(existingTaskId)
    if (!existingReport || existingReport.phase === 'accepted') {
      if (canvasAgentRoot !== undefined) throw new Error('This canvas is already running')
      if (options?.keepAliveAfterSessionEnd) {
        detachedMcpTaskIds.add(existingTaskId)
      }
      return existingTaskId
    }
  }
  const mcpTaskId = randomUUID()
  const ownerSessionId = currentMcpSessionId()
  pendingMcpTaskReports.delete(mcpTaskId)
  activeMcpTaskByAssetId.set(asset.id, mcpTaskId)
  if (ownerSessionId) {
    mcpTaskSessionByTaskId.set(mcpTaskId, ownerSessionId)
  }
  if (options?.keepAliveAfterSessionEnd) {
    detachedMcpTaskIds.add(mcpTaskId)
  }
  pendingMcpTaskActivities.set(
    mcpTaskId,
    mcpActivityService.begin({
      tool: 'task_run',
      title: `画布执行 · ${asset.name}`, // cjk-ok
      detail: nodeIds.length
        ? `实时执行画布节点 (${nodeIds.join(', ')})` // cjk-ok
        : '按拓扑序实时执行画布节点', // cjk-ok
      assetId: asset.id,
      ...(ownerSessionId ? { sessionId: ownerSessionId } : {})
    })
  )
  try {
    notifyChatCanvasOperation()
    sendCanvasRequest(IpcChannels.MCP_TASK_RUN, {
      mcpTaskId,
      assetId: asset.id,
      ...(canvasAgentRoot !== undefined ? { canvasAgentRoot } : {}),
      ...(nodeIds.length ? { nodeIds } : {}),
      ...(ownerSessionId ? { sessionId: ownerSessionId } : {}),
      ...(options?.keepAliveAfterSessionEnd ? { keepAliveAfterSessionEnd: true } : {})
    })
  } catch (error) {
    settleMcpTaskActivity({ mcpTaskId, phase: 'failed', error: String(error) })
    throw error
  }
  return mcpTaskId
}

/** 按资产 id 派发整图运行（一句话游戏卡「运行」按钮 / 自动运行） */
function dispatchOneSentenceGameRun(assetId: string): string {
  const asset = projectService.listAssets().find((item) => item.id === assetId)
  if (!asset) throw new Error(`asset not found: ${assetId}`)
  return dispatchMcpCanvasRun(asset, [], { keepAliveAfterSessionEnd: true })
}

function createOneSentenceGameDeps(): CreateOneSentenceGameDeps {
  return {
    // 建完子图资产必须广播 ASSET_UPDATED：渲染层资产列表不知道这个新资产时，
    // 游戏卡「打开画布 / 运行」与 task_run 执行器都会报「资产不存在或已删除」
    commit: async (input) => {
      const result = await commitAiWorkflow(input)
      if (result.ok && result.assetId) {
        notifyChatCanvasOperation()
        const asset = projectService.listAssets().find((item) => item.id === result.assetId)
        if (asset) broadcastToAllWindows(IpcChannels.ASSET_UPDATED, asset)
      }
      return result
    },
    detectAudio: () =>
      detectOneSentenceGameAudio(settingsService.get().models.providers, {
        sfx: audioProviderUnavailableReason('sfx'),
        music: audioProviderUnavailableReason('music')
      }),
    getAutoRun: () => settingsService.get().gameOneSentenceAutoRun === true,
    dispatchRun: dispatchOneSentenceGameRun
  }
}

/** MCP ask_user 的渲染层回报（用户选择 / 取消），ask_user 工具轮询这里 */
const pendingAskUserAnswers = new Map<string, AskUserAnswer>()

/**
 * 渲染层回传 MCP ask_user 的用户选择（requestId 以 mcp: 开头，经 main/ipc.ts 分发到本方法）。
 * 与 harness 侧原生 ask_user_question（harness: 前缀）走同一条 IPC 通道，按前缀分流。
 */
export function receiveAskUserAnswer(payload: AskUserAnswer): void {
  if (payload && typeof payload.requestId === 'string') {
    pendingAskUserAnswers.set(payload.requestId, {
      requestId: payload.requestId,
      answer: typeof payload.answer === 'string' ? payload.answer : null,
      ...(payload.fromCustom === true ? { fromCustom: true } : {})
    })
  }
}

/** 终态报告到期后自动清理，避免 Map 无限增长 */
function scheduleTaskReportCleanup(mcpTaskId: string): void {
  const prev = taskReportCleanups.get(mcpTaskId)
  if (prev) clearTimeout(prev)
  const timer = setTimeout(() => {
    pendingMcpTaskReports.delete(mcpTaskId)
    taskReportCleanups.delete(mcpTaskId)
  }, TASK_REPORT_RETENTION_MS)
  timer.unref?.()
  taskReportCleanups.set(mcpTaskId, timer)
}

/** 单张视觉自检图最大体积（4MB），避免超大原图撑爆 MCP 响应体 */
const VISUAL_SELF_CRITIQUE_MAX_BYTES = 4 * 1024 * 1024

/**
 * 阶段二：视觉多模态自检闭环（Visual Self-Critique Loop）。
 * 把工程内刚生成的图片（如 `generate_image` 或 `task_run` 产物）转成 data URL 放进 `mcpImages`，
 * 由 `splitToolImages` 自动拆成 MCP `image` content block 回传给支持视觉输入的大模型，
 * 让 Agent 真正「睁眼看画面」发现构图/穿模/文字崩坏并自主调参重绘。
 */
export function readVisualCheckImagesForRelativePaths(
  relativePaths: ReadonlyArray<string | undefined | null>,
  maxImages = 3
): string[] {
  if (!projectService.isOpen()) return []
  let root: string
  try {
    root = projectService.getRoot()
  } catch {
    return []
  }
  const out: string[] = []
  for (const raw of relativePaths) {
    if (out.length >= maxImages) break
    const rel = typeof raw === 'string' ? normalizeProjectRelativePath(raw) : null
    if (!rel) continue
    const lower = rel.toLowerCase()
    const extMime = lower.endsWith('.png')
      ? 'image/png'
      : lower.endsWith('.webp')
        ? 'image/webp'
        : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
          ? 'image/jpeg'
          : lower.endsWith('.gif')
            ? 'image/gif'
            : null
    if (!extMime) continue
    try {
      const abs = join(root, rel)
      if (!existsSync(abs)) continue
      const stat = statSync(abs)
      if (!stat.isFile() || stat.size <= 0 || stat.size > VISUAL_SELF_CRITIQUE_MAX_BYTES) continue
      const buf = readFileSync(abs)
      const mime = sniffImageMimeFromBytes(buf) ?? extMime
      const compacted = compactImageBufferForAgentVision(buf, mime)
      if (compacted.buffer.byteLength <= VISION_HARD_MAX_RAW_BYTES) {
        out.push(`data:${compacted.mimeType};base64,${compacted.buffer.toString('base64')}`)
      }
    } catch {
      /* 单张读取失败忽略，不影响主工具返回 */
    }
  }
  return out
}

let canvasTaskSettledHook:
  ((report: McpTaskReportPayload, ownerSessionId?: string) => void) | null = null

export function setCanvasTaskSettledHook(
  hook: ((report: McpTaskReportPayload, ownerSessionId?: string) => void) | null
): void {
  canvasTaskSettledHook = hook
}

export interface McpToolSettledEvent {
  tool: string
  args: Record<string, unknown>
  result?: unknown
  sessionId?: string
}

let mcpToolSettledHook: ((event: McpToolSettledEvent) => void) | null = null

export function setMcpToolSettledHook(hook: ((event: McpToolSettledEvent) => void) | null): void {
  mcpToolSettledHook = hook
}

export interface HarnessScheduleHandlers {
  list: () => unknown[]
  delete: (input: { scheduleId: string; sessionId?: string }) => Promise<unknown>
}

let harnessScheduleHandlers: HarnessScheduleHandlers | null = null

export function setHarnessScheduleHandlers(handlers: HarnessScheduleHandlers | null): void {
  harnessScheduleHandlers = handlers
}

/**
 * task_run 终态收尾：把渲染层回报的本轮产物写进旁路活动
 * （relativePath 供单产物消费方，relativePaths 供对话流出多张预览卡）。
 * 受理失败 / 停止等异常路径同样收尾，避免活动一直挂在「运行中」。
 */
function settleMcpTaskActivity(report: McpTaskReportPayload): void {
  const ownerSessionId = mcpTaskSessionByTaskId.get(report.mcpTaskId)
  mcpTaskSessionByTaskId.delete(report.mcpTaskId)
  detachedMcpTaskIds.delete(report.mcpTaskId)
  for (const [assetId, activeTaskId] of activeMcpTaskByAssetId.entries()) {
    if (activeTaskId === report.mcpTaskId) {
      activeMcpTaskByAssetId.delete(assetId)
    }
  }
  const activityId = pendingMcpTaskActivities.get(report.mcpTaskId)
  if (activityId) {
    pendingMcpTaskActivities.delete(report.mcpTaskId)
    const relativePaths = (report.relativePaths ?? []).filter(
      (path): path is string => typeof path === 'string' && !!path.trim()
    )
    const ok = report.phase === 'finished' && report.status === 'done'
    mcpActivityService.end(activityId, {
      ok,
      ...(relativePaths.length ? { relativePath: relativePaths[0], relativePaths } : {}),
      ...(report.error ? { error: report.error } : {})
    })
  }
  if (canvasTaskSettledHook) {
    try {
      canvasTaskSettledHook(
        ownerSessionId && !report.sessionId ? { ...report, sessionId: ownerSessionId } : report,
        ownerSessionId
      )
    } catch {
      /* ignore hook error */
    }
  }
}

/**
 * 对话中止时主动结算进行中的 MCP 画布运行任务与旁路活动，
 * 避免 dsh 进程被强杀后 `activeMcpTaskByAssetId` 或 `pendingMcpTaskActivities` 残留。
 * 传入 `targetSessionId` 时仅结算该会话发起的画布运行任务，不影响其他并行会话。
 */
export function abortActiveMcpCanvasRuns(
  reason = '已中止', // cjk-ok
  targetSessionId?: string,
  options?: { skipDetached?: boolean }
): void {
  const normalizedTarget = typeof targetSessionId === 'string' ? targetSessionId.trim() : ''
  const activeIds = new Set<string>([
    ...pendingMcpTaskActivities.keys(),
    ...activeMcpTaskByAssetId.values()
  ])
  for (const [mcpTaskId, report] of pendingMcpTaskReports.entries()) {
    if (report.phase === 'accepted') activeIds.add(mcpTaskId)
  }
  for (const mcpTaskId of activeIds) {
    if (normalizedTarget && mcpTaskSessionByTaskId.get(mcpTaskId) !== normalizedTarget) {
      continue
    }
    if (options?.skipDetached && detachedMcpTaskIds.has(mcpTaskId)) {
      continue
    }
    const existing = pendingMcpTaskReports.get(mcpTaskId)
    const stoppedReport: McpTaskReportPayload = {
      ...existing,
      mcpTaskId,
      phase: 'finished',
      status: 'stopped',
      error: reason
    }
    pendingMcpTaskReports.set(mcpTaskId, stoppedReport)
    settleMcpTaskActivity(stoppedReport)
    scheduleTaskReportCleanup(mcpTaskId)
  }
  if (!normalizedTarget && !options?.skipDetached) {
    activeMcpTaskByAssetId.clear()
    mcpTaskSessionByTaskId.clear()
    detachedMcpTaskIds.clear()
  }
}

/** MCP graph_edit 的渲染层回报（应用结果），graph_edit 等待并返回 */
const pendingMcpGraphEditResults = new Map<string, McpGraphEditResultPayload>()
const graphEditResultCleanups = new Map<string, NodeJS.Timeout>()

// Secondary windows also register MCP handlers, but only Studio owns the live chat canvas.
function sendCanvasRequest(channel: string, payload: Record<string, unknown>): void {
  if (payload.canvasAgentRoot === undefined) return broadcastToAllWindows(channel, payload)
  const studio = getMainWindowRef()
  if (!studio) throw new Error('The Studio window is closed')
  studio.webContents.send(channel, payload)
}

/** Live reads share the edit request channel but never open or mutate an editor. */
async function readLiveAgentCanvas(
  args: Record<string, unknown>,
  canvasAgentRoot: string,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const assetId = readString(args, 'assetId')
  const requestId = randomUUID()
  const nodeId = optionalString(args, 'nodeId')?.trim()
  const nodeIds = readStringList(args, 'nodeIds')
  if (nodeId) nodeIds.push(nodeId)
  sendCanvasRequest(IpcChannels.MCP_GRAPH_EDIT, {
    requestId,
    assetId,
    canvasAgentRoot,
    ops: [],
    readGraph: { includeParams: args.includeParams === true, nodeIds }
  })
  try {
    for (let i = 0; i < 60; i++) {
      await sleep(100)
      signal?.throwIfAborted()
      const report = pendingMcpGraphEditResults.get(requestId)
      if (!report) continue
      if (!report.ok || report.assetId !== assetId || !report.graph)
        throw new Error(report.error || 'Canvas no longer available')
      return report.graph
    }
    throw new Error('Timed out reading the active canvas')
  } finally {
    pendingMcpGraphEditResults.delete(requestId)
  }
}

/** 回报已被等待方消费或超时后自动清理，与任务报告同一保留策略 */
function scheduleGraphEditResultCleanup(requestId: string): void {
  const prev = graphEditResultCleanups.get(requestId)
  if (prev) clearTimeout(prev)
  const timer = setTimeout(() => {
    pendingMcpGraphEditResults.delete(requestId)
    graphEditResultCleanups.delete(requestId)
  }, TASK_REPORT_RETENTION_MS)
  timer.unref?.()
  graphEditResultCleanups.set(requestId, timer)
}

/**
 * MCP graph_icon_refine 的渲染层回报：精修要跑一次生图（数十秒级）并重跑打包节点，
 * 因此轮询预算远比 graph_edit 宽松（10 分钟），用 1s 间隔探测。
 */
const MCP_GRAPH_ICON_REFINE_TIMEOUT_MS = 10 * 60 * 1000
const MCP_GRAPH_ICON_REFINE_POLL_MS = 1000

const pendingMcpGraphIconRefineResults = new Map<string, McpGraphIconRefineResultPayload>()
const graphIconRefineResultCleanups = new Map<string, NodeJS.Timeout>()

function scheduleGraphIconRefineResultCleanup(requestId: string): void {
  const prev = graphIconRefineResultCleanups.get(requestId)
  if (prev) clearTimeout(prev)
  const timer = setTimeout(() => {
    pendingMcpGraphIconRefineResults.delete(requestId)
    graphIconRefineResultCleanups.delete(requestId)
  }, TASK_REPORT_RETENTION_MS)
  timer.unref?.()
  graphIconRefineResultCleanups.set(requestId, timer)
}

/** 渲染层能力作业：等待上限（导出类作业含像素拼装与多文件落盘，给足预算） */
const MCP_RENDER_JOB_TIMEOUT_MS = 5 * 60 * 1000
const MCP_RENDER_JOB_POLL_MS = 800

const pendingMcpRenderJobResults = new Map<string, McpRenderJobResultPayload>()
const renderJobResultCleanups = new Map<string, NodeJS.Timeout>()

function scheduleRenderJobResultCleanup(jobId: string): void {
  const prev = renderJobResultCleanups.get(jobId)
  if (prev) clearTimeout(prev)
  const timer = setTimeout(() => {
    pendingMcpRenderJobResults.delete(jobId)
    renderJobResultCleanups.delete(jobId)
  }, TASK_REPORT_RETENTION_MS)
  timer.unref?.()
  renderJobResultCleanups.set(jobId, timer)
}

/**
 * 派发一项渲染层能力作业并等结果（canvas 拼装 / 落盘在渲染层做，本进程只转发与超时）。
 *
 * 界面未响应（旧版界面 / 无窗口）时抛错而不是静默返回空结果——Agent 需要知道
 * 「这条能力当前用不了」，而不是拿到一个空壳成功。
 */
async function runRenderJob<T = unknown>(
  kind: McpRenderJobKind,
  args: Record<string, unknown>,
  timeoutMs = MCP_RENDER_JOB_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<T> {
  signal?.throwIfAborted()
  const jobId = randomUUID()
  pendingMcpRenderJobResults.delete(jobId)
  const payload: McpRenderJobPayload = { jobId, kind, args }
  broadcastToAllWindows(IpcChannels.MCP_RENDER_JOB, payload)
  try {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      await sleep(MCP_RENDER_JOB_POLL_MS)
      signal?.throwIfAborted()
      const report = pendingMcpRenderJobResults.get(jobId)
      if (!report) continue
      if (!report.ok) throw new Error(report.error ?? '渲染层作业失败')
      return report.result as T
    }
    throw new Error('渲染层未响应（请确认应用界面为最新版本）')
  } finally {
    pendingMcpRenderJobResults.delete(jobId)
  }
}

/** Rasterize inline artwork without giving a delegated CLI project or MCP access. */
export async function renderChatDrawing(svg: string, signal: AbortSignal): Promise<string> {
  const result = await runRenderJob<{ mcpImages?: string[] }>(
    'svg-raster',
    { svg, frames: 2 },
    30_000,
    signal
  )
  return result.mcpImages?.[0] ?? ''
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

let server: Server | null = null
let mcpToken = ''
let mcpConfigPath = ''

function mcpConfigFile(): string {
  return join(app.getPath('userData'), 'mcp.json')
}

/** mcp.json 载荷：外部 MCP 客户端只信这个文件（见 docs/MCP.md），每个字段都要与既成事实一致 */
export interface McpConfigPayload {
  port: number
  token: string
  pid: number
  version: string
}

/**
 * 由**正在监听的 socket** 生成 mcp.json 载荷，而不是由"打算用的端口"生成。
 *
 * 为什么必须问 `listener.address()`：候选端口会因被占用而顺延，设置里填的端口、上次用过的端口
 * 都只是偏好；外部客户端不会去扫端口，只会照文件里写的连，写错就是连不上。
 * `pid` 同理必须是持有该监听 socket 的进程，否则排查连接问题时会被引到一个不相干的进程上。
 *
 * 返回 null = 这个 socket 不是 TCP（unix socket）或已经关闭：没有任何端口可对外公布，
 * 调用方必须放弃写文件，而不是退化成写期望端口。
 */
export function mcpConfigPayloadFor(
  listener: Pick<Server, 'address'>,
  token: string,
  pid: number,
  version: string
): McpConfigPayload | null {
  const address = listener.address()
  if (!address || typeof address === 'string') return null
  return { port: address.port, token, pid, version }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload)
  })
  res.end(payload)
}

function authorized(req: IncomingMessage): boolean {
  const header = Buffer.from(req.headers.authorization ?? '')
  const expected = Buffer.from(`Bearer ${mcpToken}`)
  // 常量时间比较，避免 token 的计时侧信道
  return header.length === expected.length && timingSafeEqual(header, expected)
}

/**
 * 解析请求头里的对话模式上下文（`X-AIArt-Mode` / `X-AIArt-Run-Id`）。
 * 只有对话面板那条 mcp-client 配置会带（writeDshConfig 每轮重写）；stdio 桥 / HTTP 直连的
 * 外部 Agent 不带 → 返回空上下文 = 完全不做模式限制。
 */
function requestModeContext(req: IncomingMessage): {
  mode?: ChatMode
  runId?: string
  workerSlot?: string
} {
  const rawSlot = req.headers[MCP_WORKER_SLOT_HEADER]
  const workerSlot = (Array.isArray(rawSlot) ? rawSlot[0] : rawSlot)?.trim()
  const rawMode = req.headers[MCP_MODE_HEADER]
  const value = Array.isArray(rawMode) ? rawMode[0] : rawMode
  if (!value) return workerSlot ? { workerSlot } : {}
  const rawRunId = req.headers[MCP_RUN_ID_HEADER]
  const runId = (Array.isArray(rawRunId) ? rawRunId[0] : rawRunId)?.trim()
  return {
    mode: normalizeChatMode(value),
    ...(runId ? { runId } : {}),
    ...(workerSlot ? { workerSlot } : {})
  }
}

let mcpPort = 0

/** 本机允许的 Host / Origin（DNS rebinding 防护：MCP HTTP 传输规范要求） */
function localAddresses(): string[] {
  return [`127.0.0.1:${mcpPort}`, `localhost:${mcpPort}`, `[::1]:${mcpPort}`]
}

function rejectCrossOrigin(req: IncomingMessage, res: ServerResponse): boolean {
  const host = (req.headers.host ?? '').toLowerCase()
  if (!localAddresses().includes(host)) {
    sendJson(res, 403, { ok: false, error: `非法 Host：${host || '(空)'}（DNS rebinding 防护）` })
    return true
  }
  const origin = req.headers.origin
  if (origin && !localAddresses().some((addr) => origin === `http://${addr}`)) {
    sendJson(res, 403, { ok: false, error: `非法 Origin：${origin}（DNS rebinding 防护）` })
    return true
  }
  return false
}

async function readBody(req: IncomingMessage): Promise<string> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MCP_BODY_LIMIT) throw new Error('请求体过大')
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

let mcpAuditDir: string | null = null

function initMcpAuditDir(): void {
  mcpAuditDir = join(app.getPath('userData'), 'logs')
  mkdirSync(mcpAuditDir, { recursive: true })
}

function truncateText(value: string, max = 200): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

/** 参数摘要：长文本截断、对象折叠，避免审计日志膨胀或落敏感全文 */
function summarizeArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(args)) {
    if (typeof value === 'string') out[key] = truncateText(value)
    else if (typeof value === 'number' || typeof value === 'boolean' || value === null)
      out[key] = value
    else if (Array.isArray(value)) out[key] = `[${value.length} 项]`
    else if (typeof value === 'object') out[key] = truncateText(JSON.stringify(value))
  }
  return out
}

/** MCP 操作审计：JSONL 追加写，超限滚动；失败不影响工具调用本身 */
function appendMcpAudit(entry: {
  tool: string
  ok: boolean
  durationMs: number
  args: Record<string, unknown>
  error?: unknown
}): void {
  if (!mcpAuditDir) return
  try {
    const path = join(mcpAuditDir, 'mcp-audit.jsonl')
    try {
      if (existsSync(path) && statSync(path).size > MCP_AUDIT_MAX_BYTES) {
        renameSync(path, join(mcpAuditDir, 'mcp-audit.1.jsonl'))
      }
    } catch {
      /* 滚动失败忽略 */
    }
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      tool: entry.tool,
      ok: entry.ok,
      durationMs: entry.durationMs,
      args: summarizeArgs(entry.args),
      ...(entry.error !== undefined ? { error: truncateText(String(entry.error), 300) } : {})
    })
    appendFileSync(
      path,
      `${line}
`
    )
  } catch {
    /* 审计写失败不影响工具调用 */
  }
}

const genGate = new AsyncSemaphore(MCP_GEN_LIMIT, MCP_GEN_LIMIT * 2)
/** 多会话并行同时调用 graph_edit 时串行落图，避免并发竞态读写 uiActiveCanvasAssetId / uiDraftCanvasCache */
const graphEditGate = new AsyncSemaphore(1, 32)
const mcpCallContextStorage = new AsyncLocalStorage<McpRequestContext | undefined>()

// Only an in-process call carries a session ID. An HTTP worker header alone cannot select a checkout.
function chatGitWorkspace(): string | undefined {
  const ctx = mcpCallContextStorage.getStore()
  if (!ctx?.sessionId || !ctx.workerSlot) return
  const run = resolveHarnessRunForContext(ctx)
  return run?.sessionId === ctx.sessionId && run.runId === ctx.runId ? run.workspace : ''
}

function currentMcpRunInfo(): {
  runId?: string
  mode?: ChatMode
  sessionId?: string
  workerSlot?: string
} {
  const ctx = mcpCallContextStorage.getStore()
  const active = resolveHarnessRunForContext(ctx)
  return {
    runId: active?.runId ?? ctx?.runId,
    mode: active?.mode ?? ctx?.mode,
    sessionId: active?.sessionId ?? ctx?.sessionId,
    workerSlot: ctx?.workerSlot
  }
}

function currentMcpSessionId(): string | undefined {
  return currentMcpRunInfo().sessionId
}

// Emit at dispatch, not tool start. A workflow can return a read-only blueprint or guide.
function notifyChatCanvasOperation(): void {
  // Unrelated external calls must not inherit whichever chat happens to be active.
  const ctx = mcpCallContextStorage.getStore()
  if (!ctx?.sessionId && !ctx?.workerSlot) return
  const { sessionId, runId } = ctx.workerSlot ? currentMcpRunInfo() : ctx
  if (!sessionId) return
  broadcastToAllWindows(IpcChannels.HARNESS_EVENT, {
    type: 'canvas-operation',
    sessionId,
    runId
  } satisfies HarnessEvent)
}

mcpActivityService.setSessionResolver(() => currentMcpSessionId())

async function handleToolCall(
  name: string,
  body: string,
  ctx?: McpRequestContext
): Promise<unknown> {
  return mcpCallContextStorage.run(ctx, async () => {
    const tool = TOOL_DEFS.find((item) => item.name === name)
    if (!tool) throw new Error(`未知工具：${name}`)
    let args: Record<string, unknown> = {}
    if (body.trim()) {
      const parsed: unknown = JSON.parse(body)
      if (parsed && typeof parsed === 'object') {
        const raw = (parsed as { arguments?: unknown }).arguments
        if (raw && typeof raw === 'object') args = raw as Record<string, unknown>
      }
    }
    const startedAt = Date.now()
    const gated = GATED_TOOLS.has(name)
    const serializeGraphEdit = name === 'graph_edit'
    if (gated) {
      const acquired = await genGate.acquire()
      if (!acquired) {
        throw new Error(
          `生成并发已达上限（同时 ${MCP_GEN_LIMIT} 个、排队 ${genGate.waiting} 个），请稍后重试或调高 AIAE_MCP_GEN_LIMIT`
        )
      }
    }
    if (serializeGraphEdit) {
      const acquiredEdit = await graphEditGate.acquire()
      if (!acquiredEdit) {
        if (gated) genGate.release()
        throw new Error('画布图编辑排队已满，请稍后重试')
      }
    }
    try {
      // A scoped @agent turn may have waited for the graph edit or generation gate.
      if (ctx?.canvasAgentRoot !== undefined) {
        ctx.signal?.throwIfAborted()
        if ((projectService.isOpen() ? projectService.getRoot() : '') !== ctx.canvasAgentRoot)
          throw new Error('The active project has changed')
        if (name === 'graph_read' || name === 'graph_edit' || name === 'task_run') {
          const assetId = readString(args, 'assetId')
          if (assetId.trim() !== assetId || assetId === 'current' || assetId === 'active')
            throw new Error('An explicit canvas ID is required')
        }
      }
      const result = await tool.handler(args, { signal: ctx?.signal })
      const durationMs = Date.now() - startedAt
      const bytes = JSON.stringify(result).length
      appendMcpAudit({ tool: name, ok: true, durationMs, args })
      if (mcpToolSettledHook) {
        try {
          mcpToolSettledHook({ tool: name, args, result, sessionId: currentMcpSessionId() })
        } catch {
          /* ignore hook error */
        }
      }
      console.log(`[mcp] tool ${name} ok ${durationMs}ms ${bytes}B`)
      return { ok: true, result }
    } catch (err) {
      appendMcpAudit({
        tool: name,
        ok: false,
        durationMs: Date.now() - startedAt,
        args,
        error: err
      })
      throw err
    } finally {
      if (serializeGraphEdit) graphEditGate.release()
      if (gated) genGate.release()
    }
  })
}

/**
 * 对话面板每次运行的授权状态：runId → 模式 + 用户是否已确认计划。
 * deepseekHarnessService 在 spawn 前登记、用户经 ask_user 确认计划时置位、进程退出时释放；
 * 工具面按请求头里的 runId 回查这里（模式与 runId 由 writeDshConfig 写进 mcp-client 的请求头）。
 * 用 Map 而不是全局开关：面板会话与外部 Agent 共用同一个服务，模式必须绑在请求上。
 */
const harnessRunAccess = new Map<string, { mode: ChatMode; confirmed: boolean }>()

/** 登记一次对话运行的授权状态（spawn dsh 前调用） */
export function registerHarnessRunAccess(runId: string, mode: ChatMode): void {
  harnessRunAccess.set(runId, { mode, confirmed: false })
}

/** 用户确认了本次运行的计划：本条消息内放行写 / 生成类工具（Plan 模式） */
export function confirmHarnessRunAccess(runId: string): void {
  const state = harnessRunAccess.get(runId)
  if (state) state.confirmed = true
}

/** 运行结束（进程退出 / 中止）释放登记，避免 Map 随会话累积 */
export function releaseHarnessRunAccess(runId: string): void {
  harnessRunAccess.delete(runId)
}

/**
 * 常驻 harness 当前回合的模式授权（内存 + active-run.json）。
 * MCP headers 在进程启动时冻住，每轮改 mode/runId 靠这里，而不是 sticky headers。
 */
function activeHarnessRunPath(): string {
  return join(app.getPath('userData'), 'dsh-harness', 'active-run.json')
}

export function setActiveHarnessRun(runId: string, mode: ChatMode, sessionId?: string): void {
  setActiveHarnessRunState(runId, mode, sessionId)
  try {
    const dir = join(app.getPath('userData'), 'dsh-harness')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      activeHarnessRunPath(),
      JSON.stringify({ runId, mode, ...(sessionId ? { sessionId } : {}), ts: Date.now() }),
      'utf8'
    )
  } catch {
    /* 写盘失败不影响内存授权 */
  }
}

export function clearActiveHarnessRun(): void {
  clearActiveHarnessRunState()
  try {
    const path = activeHarnessRunPath()
    if (existsSync(path)) rmSync(path, { force: true })
  } catch {
    /* ignore */
  }
}

export function setWorkerSlotActiveHarnessRun(
  slotId: string,
  state: { runId: string; mode: ChatMode; sessionId?: string; workspace?: string }
): void {
  setWorkerSlotHarnessRunState(slotId, state)
}

export function clearWorkerSlotActiveHarnessRun(slotId: string): void {
  clearWorkerSlotHarnessRunState(slotId)
}

export function clearAllWorkerSlotActiveHarnessRuns(): void {
  clearAllWorkerSlotHarnessRunStates()
}

/** 把请求头里的模式 + runId 折算成授权视图；无模式声明的请求（外部客户端）不做任何限制 */
export function resolveMcpAccessView(ctx?: McpRequestContext): McpAccessView {
  return resolveHarnessAwareAccessView(ctx, harnessRunAccess)
}

function accessViewFor(ctx?: McpRequestContext): McpAccessView {
  return resolveMcpAccessView(ctx)
}

/** 被模式拦截的调用同样进审计：模型试图越权本身就是值得回查的线索 */
function auditDeniedToolCall(name: string, args: Record<string, unknown>, reason: string): void {
  appendMcpAudit({ tool: name, ok: false, durationMs: 0, args, error: reason })
  console.log(`[mcp] tool ${name} denied by chat mode: ${reason}`)
}

/**
 * 本服务对外声明的版本号（启动时从 package 版本填入）。
 *
 * 声明在协议处理器**之前**：处理器在模块加载时创建，其 `serverInfo` 的 getter 会闭包引用
 * 这个绑定；若把它写在处理器之后，`const` 的暂时性死区会让模块加载直接抛错。
 */
let mcpServerVersion = '0.0.0'

/**
 * 第三方 MCP 服务的中转协议处理器（每个外部服务一份，按需创建）。
 *
 * 为什么不让 dsh **直连**外部服务：直连会绕开既有护栏。dsh 每轮下发的
 * `X-AIArt-Mode` / `X-AIArt-Run-Id` 只有在本应用的端点上才看得见，Ask / Plan 的
 * 工具收窄与拒绝因此才管得住第三方工具；直连时那些头会被发给外部服务（对方多半
 * 直接忽略），护栏等于不存在。
 *
 * 另外两件事也必须在应用侧做：
 * - **工具名命名空间**：外部工具名可能与本应用内建的工具重名，重名后模型调的是谁不确定
 * - **超时与错误归一**：外部服务的失败要变成一句人话，而不是把栈信息丢给模型
 */
const externalMcpHandlers = new Map<string, ReturnType<typeof createMcpProtocolHandler>>()
/**
 * 建处理器时用的那份配置的指纹。
 *
 * 为什么要记：用户在插件市场里改地址 / 命令只走 `setSettings`，**不会重启 MCP 服务**。
 * 若一直复用旧处理器，改完的地址要等下次重启才生效 —— 表现是「测试连接通过了，
 * 对话里却还连着旧地址」。所以命中缓存前先比对，变了就把处理器与会话一起丢掉重建。
 */
const externalMcpHandlerConfig = new Map<string, string>()

/** 影响连接本身的字段（凭据也算：换了 token 必须重连） */
function externalMcpConfigKey(server: ExternalMcpServer): string {
  return JSON.stringify([
    server.transport,
    server.url,
    server.command,
    server.args,
    server.env,
    server.headers,
    server.timeoutMs
  ])
}

function externalMcpHandlerFor(
  server: ExternalMcpServer
): ReturnType<typeof createMcpProtocolHandler> {
  const configKey = externalMcpConfigKey(server)
  const cached = externalMcpHandlers.get(server.id)
  if (cached && externalMcpHandlerConfig.get(server.id) === configKey) return cached
  if (cached) {
    // 配置变了：连会话一起丢，否则仍会用旧地址 / 旧凭据
    dropExternalMcpSession(server.id)
    externalMcpHandlers.delete(server.id)
    externalMcpHandlerConfig.delete(server.id)
  }
  const handler = createMcpProtocolHandler({
    serverInfo: {
      name: `aiartengine-${server.id}`,
      title: server.name,
      get version() {
        return mcpServerVersion
      }
    },
    listTools: async (ctx) => {
      const view = accessViewFor(ctx)
      let tools: Awaited<ReturnType<ReturnType<typeof getExternalMcpSession>['listTools']>> = []
      try {
        const session = getExternalMcpSession(server)
        tools = await session.listTools()
      } catch (err) {
        dropExternalMcpSession(server.id)
        console.warn(`[mcp] external server "${server.id}" listTools failed:`, err)
        return []
      }
      return (
        tools
          .map((tool) => ({
            ...tool,
            name: namespaceExternalMcpTool(server.id, tool.name)
          }))
          // 同一套可见性规则：Ask 模式外部服务也一个工具都看不到
          .filter((tool) => isToolVisible(toolAccessOf(tool.name), view))
      )
    },
    callTool: async (name, args, callCtx) => {
      /**
       * 第三方工具的副作用等级：名字必带 `<id>__` 前缀，不可能命中内建的只读 / 生成清单，
       * 因此 `toolAccessOf` 会把它归为 **write** —— 这正是想要的保守取值。
       * 外部服务到底只读与否本应用无从得知，按 write 归类意味着：
       * Ask 模式全禁、Plan 模式在用户确认计划前不放行。
       * （将来若要放开外部只读工具，得让用户显式声明该工具只读，而不是在这里猜。）
       */
      const denial = denialReasonForTool(toolAccessOf(name), accessViewFor(callCtx))
      if (denial) {
        auditDeniedToolCall(name, args, denial)
        return { error: denial }
      }
      const bare = stripExternalMcpToolPrefix(server.id, name)
      if (bare === null) {
        return { error: `工具名不属于该服务：${name}` }
      }
      try {
        const result = await getExternalMcpSession(server).callTool(bare, args)
        return { result: normalizeExternalToolResult(result) }
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) }
      }
    }
  })
  externalMcpHandlers.set(server.id, handler)
  externalMcpHandlerConfig.set(server.id, configKey)
  return handler
}

/**
 * 外部工具结果归一：`{content:[…]}` 摊平成模型好读的文本。
 *
 * 外部服务返回的是 MCP 的 content 数组（可能混着 text / image / resource）。
 * 整段 JSON 丢给模型会浪费上下文且难读，所以文本项直接拼接，非文本项标注类型。
 */
function normalizeExternalToolResult(result: unknown): unknown {
  if (!result || typeof result !== 'object') return result ?? null
  const content = (result as { content?: unknown }).content
  if (!Array.isArray(content)) return result
  const texts: string[] = []
  const others: string[] = []
  for (const item of content) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    if (entry.type === 'text' && typeof entry.text === 'string') {
      texts.push(entry.text)
    } else if (typeof entry.type === 'string') {
      others.push(`[${entry.type}]`)
    }
  }
  const text = texts.join('\n').trim()
  if (others.length === 0) return text || null
  return [text, `（另有非文本内容：${others.join(' ')}）`].filter(Boolean).join('\n')
}

/** MCP 协议处理（streamable HTTP /mcp 端点与 stdio 桥共用同一工具面） */
const handleMcpProtocolMessage = createMcpProtocolHandler({
  serverInfo: {
    name: 'aiartengine',
    title: 'AiArtEngine',
    get version() {
      return mcpServerVersion
    }
  },
  listTools: (ctx) => {
    const view = accessViewFor(ctx)
    return TOOL_DEFS.filter(({ name }) => isToolVisible(toolAccessOf(name), view)).map(
      ({ name, title, description, inputSchema }) => ({
        name,
        title,
        description,
        inputSchema
      })
    )
  },
  callTool: async (name, args, callCtx) => {
    // 模式硬约束：Ask 不给任何工具、Plan 未确认前只放只读——工具清单里没有的东西被调用（模型幻觉 /
    // 陈旧清单）同样要挡住，否则收窄 tools/list 只是「看不见」，不是「做不到」
    const denial = denialReasonForTool(toolAccessOf(name), accessViewFor(callCtx))
    if (denial) {
      auditDeniedToolCall(name, args, denial)
      return { error: denial }
    }
    try {
      const payload = (await handleToolCall(
        name,
        JSON.stringify({ arguments: args }),
        callCtx
      )) as {
        ok?: boolean
        result?: unknown
        error?: string
      }
      if (payload && payload.ok === false) return { error: payload.error ?? '未知错误' }
      // 工具把「要回给客户端看的图」放在 result.mcpImages 上：这里摘出来交给协议层转成 image content
      const outcome = splitToolImages((payload as { result?: unknown }).result ?? null)
      return {
        result: outcome.result,
        ...(outcome.images.length ? { images: outcome.images } : {})
      }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }
})

/**
 * Blender 工具面的协议处理：挂在**同一个 HTTP 服务**的另一个路径上（`/mcp/blender`）。
 *
 * 复用主工具面的全部治理：模式收窄（Ask 不给工具、Plan 未确认前只留只读）、越权拒绝、
 * 审计日志、图片回传（截图走 image content）。差别只在「谁来执行」——这里把命令交给
 * blenderMcpService，由它走 TCP 直连 addon，不再有 Python / uv / 子进程。
 */
const handleBlenderMcpProtocolMessage = createMcpProtocolHandler({
  serverInfo: {
    name: 'blender',
    title: 'Blender',
    get version() {
      return mcpServerVersion
    }
  },
  listTools: (ctx) => {
    const view = accessViewFor(ctx)
    return blenderToolDescriptors().filter(({ name }) =>
      isToolVisible(blenderToolAccessOf(name), view)
    )
  },
  callTool: async (name, args, callCtx) => {
    const spec = blenderToolSpec(name)
    if (!spec) return { error: `未知工具：${name}` }
    // 与主工具面同一套硬约束：工具清单里没有的东西被调用（模型幻觉 / 陈旧清单）也要挡住
    const denial = denialReasonForTool(spec.access, accessViewFor(callCtx))
    if (denial) {
      auditDeniedToolCall(name, args, denial)
      return { error: denial }
    }
    if (callCtx?.signal?.aborted) return { error: '调用已取消' }
    const startedAt = Date.now()
    const outcome = await mcpCallContextStorage.run(callCtx, () => runBlenderTool(spec, args))
    appendMcpAudit({
      tool: `blender.${name}`,
      ok: !outcome.error,
      durationMs: Date.now() - startedAt,
      args,
      error: outcome.error
    })
    return outcome
  }
})

function readStoredMcpConfig(): { port?: number; token?: string } {
  try {
    const path = mcpConfigFile()
    if (!existsSync(path)) return {}
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { port?: unknown; token?: unknown }
    return {
      port: typeof parsed.port === 'number' ? parsed.port : undefined,
      token: typeof parsed.token === 'string' && parsed.token ? parsed.token : undefined
    }
  } catch {
    return {}
  }
}

/** MCP 工具服务当前状态：供设置界面展示接入地址 / token / 一键复制命令 */
export function getMcpServerInfo(): McpServerInfo | null {
  if (!server || !mcpPort) return null
  return {
    running: true,
    port: mcpPort,
    token: mcpToken,
    configPath: mcpConfigPath,
    endpoint: `http://127.0.0.1:${mcpPort}/mcp`,
    blenderBridge: getBlenderMcpInfo()
  }
}

/**
 * dsh 侧 Blender 工具面接入信息：启用且主服务在跑时给出端点，否则 null（不写第二段 mcp-client）。
 *
 * 与旧实现的关键差别：**同端口、同 token**。Blender 工具面现在是主 MCP 服务上的一个路径
 * （`/mcp/blender`），不再是独立端口 + 独立 token + 独立子进程，因此这里只回端点——
 * dsh 复用 STUDIO_MCP_TOKEN，桥已经不需要自己的凭据了。
 */
export function getBlenderMcpEndpoint(): string | null {
  if (!server || !mcpPort) return null
  if (!blenderMcpEnabled()) return null
  return `http://127.0.0.1:${mcpPort}${BLENDER_MCP_PATH}`
}

/** Blender 工具面状态：供 getMcpServerInfo().blenderBridge 与 IPC 处理器共用（同步读缓存） */
export function getBlenderMcpInfo(): McpBlenderBridgeInfo {
  const link = blenderAddonLink()
  return {
    enabled: link.enabled,
    mounted: !!server && !!mcpPort && link.enabled,
    endpoint: mcpPort ? `http://127.0.0.1:${mcpPort}${BLENDER_MCP_PATH}` : '',
    serverHost: link.host,
    serverPort: link.port,
    safeMode: link.safeMode,
    connected: link.connected,
    blenderVersion: link.blenderVersion,
    addonVersion: link.addonVersion,
    protocolVersion: link.protocolVersion,
    lastError: link.lastError,
    lastCheckedAt: link.lastCheckedAt
  }
}

/** Cook / 作业入口：等探活完成再读状态，避免首次拿到 connected:false 空缓存 */
export async function getBlenderMcpInfoFresh(): Promise<McpBlenderBridgeInfo> {
  await probeBlenderAddon()
  return getBlenderMcpInfo()
}

/** 设置面板：应用 Blender 配置（落盘 + 断开重连 + 立即探活），并回一份带端点的完整状态 */
export async function applyBlenderMcpSettings(
  input: McpBlenderRestartInput
): Promise<McpBlenderBridgeInfo> {
  await restartBlenderMcp(input)
  return getBlenderMcpInfo()
}
/**
 * 启动工具服务。
 *
 * @param preferredPort 调用方（设置面板热重启）指定的期望端口，仅作第一个候选；实际端口一律
 *   以绑定结果为准（见 mcpConfigPayloadFor）。
 */
export async function startMcpServer(preferredPort?: number): Promise<void> {
  if (server) return
  // 只有拿到单实例锁的主实例才有资格起工具服务、写 mcp.json（入口 src/main/index.ts 在 ready
  // 之前就 requestSingleInstanceLock()）。
  //
  // 为什么必须挡这一下：单实例锁的输家（同 userData 下已有实例在跑）照样会跑完 whenReady ——
  // 它发现首选端口被占着，就顺延到下一个空闲端口、把 mcp.json 覆盖成自己的 pid + 端口，随后
  // app.quit() 生效、进程退出。于是文件指向一个已死进程和没人监听的端口，外部客户端照它连接
  // 必然失败（实机复现：文件 {port:43111,pid:25344}，真正在听的却是 43110 的另一个实例）。
  // 拿不到锁 = 本进程注定退出：不起服务，也绝不覆盖别人写好的连接信息。
  if (!app.hasSingleInstanceLock()) {
    console.warn(
      '[mcp] 本进程未持有单实例锁（同 userData 下已有实例在运行），跳过工具服务启动，不写 mcp.json'
    )
    return
  }
  // 录制自动收尾（到时长/字节上限、或窗口被关）也要出对话预览卡：
  // 那条路径没有工具调用在等返回值，所以由服务层回调进来补一次旁路活动。
  setScreenRecordFinishListener((result) => {
    if (!result.ok) return
    void runGenActivity(
      'screen_record_stop',
      '界面录制',
      undefined,
      async () => result,
      (r) => ({ relativePath: r.relativePath })
    )
  })
  const stored = readStoredMcpConfig()
  mcpServerVersion = String(updateService.getCurrentVersion())
  initMcpAuditDir()
  // token 持久复用：HTTP 直连模式下客户端配置的 header 才能保持有效；
  // 要重置可删除 mcp.json 后重启应用。进程内已有的 token 优先——设置面板换 token 时是先把新值
  // 交给本函数，不能被文件里的旧 token 盖回去。
  mcpToken = mcpToken || stored.token || randomUUID()
  // 端口偏好：优先调用方指定的端口，其次上次真正绑上的端口（HTTP 直连配置不变），再扫默认段
  const preferred = preferredPort || Number(process.env.AIAE_MCP_PORT) || stored.port
  const candidates: number[] = []
  if (preferred) candidates.push(preferred)
  for (let offset = 0; offset < MCP_PORT_RANGE; offset++) {
    const port = (Number(process.env.AIAE_MCP_PORT) || MCP_DEFAULT_PORT) + offset
    if (!candidates.includes(port)) candidates.push(port)
  }

  ipcMain.handle(IpcChannels.GAME_ONE_SENTENCE_RUN, (_event, assetId: unknown) => {
    if (typeof assetId !== 'string' || !assetId.trim()) throw new Error('assetId is required')
    assertProjectOpen()
    return dispatchOneSentenceGameRun(assetId.trim())
  })

  ipcMain.handle(IpcChannels.MCP_TASK_REPORT, (_event, payload: McpTaskReportPayload) => {
    if (payload && typeof payload.mcpTaskId === 'string') {
      const existing = pendingMcpTaskReports.get(payload.mcpTaskId)
      // 防重入保护：若该 mcpTaskId 已被受理（accepted + taskId）或已进入终态（finished），
      // 忽略来自重复监听器无匹配 taskId 的冲突失败回报（如「该图已有进行中的同目标任务」），
      // 避免把正在运行的真实任务覆盖成 failed 并提前关闭 McpActivity。
      if (
        existing &&
        (existing.phase === 'finished' ||
          (existing.phase === 'accepted' &&
            payload.phase === 'failed' &&
            (!payload.taskId || payload.taskId !== existing.taskId)))
      ) {
        return true
      }
      const mergedPaths = Array.from(
        new Set(
          [...(existing?.relativePaths ?? []), ...(payload.relativePaths ?? [])].filter(
            (path): path is string => typeof path === 'string' && !!path.trim()
          )
        )
      )
      const nextPayload: McpTaskReportPayload = {
        ...existing,
        ...payload,
        ...(mergedPaths.length ? { relativePaths: mergedPaths } : {})
      }
      pendingMcpTaskReports.set(payload.mcpTaskId, nextPayload)
      if (payload.phase === 'accepted') {
        const activityId = pendingMcpTaskActivities.get(payload.mcpTaskId)
        if (activityId && mergedPaths.length) {
          mcpActivityService.update(activityId, {
            relativePath: mergedPaths[0],
            relativePaths: mergedPaths
          })
        }
      } else {
        // 终态（成功或失败）保留一段可查询时间后自动回收，避免 Map 无限增长
        settleMcpTaskActivity(nextPayload)
        scheduleTaskReportCleanup(payload.mcpTaskId)
      }
    }
    return true
  })
  ipcMain.handle(
    IpcChannels.MCP_GRAPH_EDIT_RESULT,
    (_event, payload: McpGraphEditResultPayload) => {
      if (payload && typeof payload.requestId === 'string') {
        if (pendingMcpGraphEditResults.has(payload.requestId)) {
          return true
        }
        pendingMcpGraphEditResults.set(payload.requestId, payload)
        scheduleGraphEditResultCleanup(payload.requestId)
      }
      return true
    }
  )
  ipcMain.handle(
    IpcChannels.MCP_GRAPH_ICON_REFINE_RESULT,
    (_event, payload: McpGraphIconRefineResultPayload) => {
      if (payload && typeof payload.requestId === 'string') {
        pendingMcpGraphIconRefineResults.set(payload.requestId, payload)
        scheduleGraphIconRefineResultCleanup(payload.requestId)
      }
      return true
    }
  )
  ipcMain.handle(
    IpcChannels.MCP_RENDER_JOB_RESULT,
    (_event, payload: McpRenderJobResultPayload) => {
      if (payload && typeof payload.jobId === 'string') {
        pendingMcpRenderJobResults.set(payload.jobId, payload)
        scheduleRenderJobResultCleanup(payload.jobId)
      }
      return true
    }
  )

  for (const port of candidates) {
    const started = await new Promise<boolean>((resolve) => {
      const candidate = createServer((req, res) => {
        void onRequest(req, res).catch((err: unknown) => {
          const message = err instanceof Error ? err.message : String(err)
          sendJson(res, 500, { ok: false, error: message })
        })
      })
      candidate.on('error', () => resolve(false))
      candidate.listen(port, '127.0.0.1', () => {
        mcpPort = port
        server = candidate
        resolve(true)
      })
    })
    if (started) {
      // 端口取 socket 的既成事实：候选端口顺延过、期望端口落空时，文件也必须说出真正在听的端口；
      // pid 记的是本进程（就是这个监听 socket 的持有者），客户端排查时不会指向空处。
      const payload = server
        ? mcpConfigPayloadFor(server, mcpToken, process.pid, updateService.getCurrentVersion())
        : null
      if (payload) {
        mcpConfigPath = mcpConfigFile()
        mkdirSync(app.getPath('userData'), { recursive: true })
        writeFileSync(mcpConfigPath, JSON.stringify(payload, null, 2))
      } else {
        // 理论上不可达（TCP 监听成功必有端口）。宁可服务照跑、不写文件，也不能往文件里塞一个
        // 没验证过的端口，把外部客户端指到没人监听的地方。
        mcpConfigPath = ''
        console.error('[mcp] 监听 socket 没有可公布的 TCP 端口，已跳过写 mcp.json')
      }
      console.log(
        `[mcp] tool server ready at http://127.0.0.1:${mcpPort} (config: ${mcpConfigPath || '未写'})`
      )
      console.log(
        `[mcp] blender tools at http://127.0.0.1:${port}${BLENDER_MCP_PATH}` +
          '（addon 连接按需建立，无需子进程）'
      )
      return
    }
  }
  console.error(`[mcp] 候选端口均被占用（${candidates.join(', ')}），工具服务未启动`)
}

/** 关闭运行中的 MCP 服务（保留 mcp.json：token 跨重启复用，端口偏好也在下次启动时被读到） */
async function closeMcpServer(): Promise<void> {
  if (!server) return
  // 先断 addon 连接：Blender 工具面挂在同一个 server 上，避免它比 server 活得久
  stopBlenderMcp()
  // 第三方会话同理：并进来的 stdio 子进程不能比 server 活得久，否则重启会留下孤儿进程
  closeAllExternalMcpSessions()
  externalMcpHandlers.clear()
  externalMcpHandlerConfig.clear()
  const closing = server
  server = null
  ipcMain.removeHandler(IpcChannels.MCP_TASK_REPORT)
  ipcMain.removeHandler(IpcChannels.GAME_ONE_SENTENCE_RUN)
  ipcMain.removeHandler(IpcChannels.MCP_GRAPH_EDIT_RESULT)
  ipcMain.removeHandler(IpcChannels.MCP_GRAPH_ICON_REFINE_RESULT)
  ipcMain.removeHandler(IpcChannels.MCP_RENDER_JOB_RESULT)
  // 清理进行中请求的等待状态与终态回收 timer，避免 stop 后残留
  for (const timer of taskReportCleanups.values()) clearTimeout(timer)
  for (const timer of renderJobResultCleanups.values()) clearTimeout(timer)
  taskReportCleanups.clear()
  renderJobResultCleanups.clear()
  pendingMcpTaskReports.clear()
  pendingMcpTaskActivities.clear()
  pendingMcpGraphEditResults.clear()
  pendingMcpGraphIconRefineResults.clear()
  pendingMcpRenderJobResults.clear()
  pendingAskUserAnswers.clear()
  await new Promise<void>((resolve) => {
    closing.close(() => resolve())
  })
}

/** 设置界面：应用端口 / 重置 token 修改并重启工具服务（token 默认持久复用） */
export async function restartMcpServer(input: McpRestartInput): Promise<McpServerInfo | null> {
  const { port, resetToken } = input ?? {}
  let nextPort: number | undefined
  if (port !== undefined) {
    nextPort = Math.trunc(Number(port))
    if (!Number.isFinite(nextPort) || nextPort < 1 || nextPort > 65535) {
      throw new Error('端口必须在 1–65535 之间')
    }
  }
  // 自定义 token 优先（8–128 位、不含空白）；其次重置生成；否则保留当前 token，
  // 保证已接入的客户端配置持续有效
  const customToken = typeof input?.token === 'string' ? input.token.trim() : ''
  if (customToken && !/^\S{8,128}$/.test(customToken)) {
    throw new Error('token 需为 8–128 位且不含空白的字符串')
  }
  const nextToken = customToken
    ? customToken
    : resetToken
      ? randomUUID()
      : mcpToken || readStoredMcpConfig().token || randomUUID()
  // token 与期望端口都在进程内交给 startMcpServer，不再"先落盘再启动"：
  // 那时 nextPort 还只是期望值，写进 mcp.json 就等于对外公布一个尚未绑定（甚至可能绑不上）的
  // 端口——候选顺延或全部被占时，文件说的就是假地址，外部客户端照它连必然失败。
  // 文件只由 startMcpServer 在绑定成功后按 socket 实际端口写一次。
  mcpToken = nextToken
  await closeMcpServer()
  await startMcpServer(nextPort)
  return getMcpServerInfo()
}

export function stopMcpServer(): void {
  if (!server) return
  stopBlenderMcp()
  // 关掉第三方会话：不关的话并进来的 stdio 子进程会变成孤儿，应用退出后仍留在系统里
  closeAllExternalMcpSessions()
  externalMcpHandlers.clear()
  externalMcpHandlerConfig.clear()
  const closing = server
  server = null
  ipcMain.removeHandler(IpcChannels.MCP_TASK_REPORT)
  ipcMain.removeHandler(IpcChannels.GAME_ONE_SENTENCE_RUN)
  ipcMain.removeHandler(IpcChannels.MCP_GRAPH_EDIT_RESULT)
  ipcMain.removeHandler(IpcChannels.MCP_GRAPH_ICON_REFINE_RESULT)
  ipcMain.removeHandler(IpcChannels.MCP_RENDER_JOB_RESULT)
  // 清理进行中请求的等待状态与终态回收 timer，避免 stop 后残留
  for (const timer of taskReportCleanups.values()) clearTimeout(timer)
  for (const timer of renderJobResultCleanups.values()) clearTimeout(timer)
  taskReportCleanups.clear()
  renderJobResultCleanups.clear()
  pendingMcpTaskReports.clear()
  pendingMcpTaskActivities.clear()
  pendingMcpGraphEditResults.clear()
  pendingMcpGraphIconRefineResults.clear()
  pendingMcpRenderJobResults.clear()
  pendingAskUserAnswers.clear()
  // 应用退出：保留 mcp.json——token 跨重启稳定，桥 / HTTP 直连配置持续有效。
  // 文件描述的是**最近一次成功绑定**：进程退出后 port/pid 就成了历史记录（桥会先探活再连，
  // 拿不到就提示"应用没启动或端口变了"），这里不删也不改，避免把 token 一起丢掉。
  mcpConfigPath = ''
  if (closing) {
    closing.close(() => {
      /* 端口释放即可，无需回调逻辑 */
    })
  }
}

async function onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = (req.url ?? '/').split('?')[0]
  if (rejectCrossOrigin(req, res)) return
  if (req.method === 'GET' && url === '/health') {
    sendJson(res, 200, { ok: true, app: 'aiartengine' })
    return
  }
  if (!authorized(req)) {
    sendJson(res, 401, { ok: false, error: '未授权：缺少或错误的 Bearer token' })
    return
  }

  if (url === '/mcp') {
    await serveMcpEndpoint(req, res, handleMcpProtocolMessage)
    return
  }

  /**
   * Blender 工具面：与主工具面同端口、不同路径。
   * 用路径而不是独立端口/独立 token/独立进程，是为了让「端口被占用 / token 过期 /
   * 子进程没起来」这三类旧故障整体消失（旧实现各有一份，排查要串联三处日志）。
   */
  if (url === BLENDER_MCP_PATH) {
    if (!blenderMcpEnabled()) {
      sendJson(res, 403, { ok: false, error: 'Blender 工具面已在设置中禁用' })
      return
    }
    await serveMcpEndpoint(req, res, handleBlenderMcpProtocolMessage)
    return
  }

  /**
   * 第三方 MCP 服务中转：`/mcp/ext/<id>`，与 Blender 工具面同一个套路（同端口、按路径分流）。
   *
   * 走应用自己的端点而不是让 dsh 直连外部服务，是为了让模式护栏与工具命名空间
   * 都留在应用侧（见 externalMcpHandlerFor 的说明）。
   */
  const externalId = externalMcpIdFromPath(url)
  if (externalId) {
    const found = settingsService.get().externalMcp.find((item) => item.id === externalId)
    const configured = found ? normalizeExternalMcpServer(found) : null
    if (!configured) {
      sendJson(res, 404, { ok: false, error: `未配置的外部 MCP 服务：${externalId}` })
      return
    }
    if (!configured.enabled) {
      sendJson(res, 403, { ok: false, error: `外部 MCP 服务「${configured.name}」已停用` })
      return
    }
    await serveMcpEndpoint(req, res, externalMcpHandlerFor(configured))
    return
  }

  sendJson(res, 404, { ok: false, error: `未知端点：${req.method} ${url}` })
}

/**
 * MCP streamable HTTP 端点的公共管道：POST 单条 JSON-RPC；通知回 202；GET/DELETE 不支持。
 * `/mcp`（应用工具面）与 `/mcp/blender`（Blender 工具面）共用，只差一个协议处理器。
 */
async function serveMcpEndpoint(
  req: IncomingMessage,
  res: ServerResponse,
  handler: (message: unknown, ctx: McpRequestContext) => Promise<Record<string, unknown> | null>
): Promise<void> {
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST' })
    res.end()
    return
  }
  const body = await readBody(req)
  let message: unknown
  try {
    message = JSON.parse(body)
  } catch {
    sendJson(res, 400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'JSON 解析失败' }
    })
    return
  }
  // 客户端断开连接即视为取消：中止进行中的长任务（如 workflow_plan、长时间 Blender 命令）
  const controller = new AbortController()
  const onClose = (): void => {
    if (!res.writableEnded) controller.abort()
  }
  req.on('close', onClose)
  try {
    const response = await handler(message, {
      signal: controller.signal,
      ...requestModeContext(req)
    })
    if (!response) {
      res.writeHead(202, { 'Content-Type': 'application/json' })
      res.end()
      return
    }
    sendJson(res, 200, response)
  } finally {
    req.off('close', onClose)
  }
}

export interface InProcessMcpToolDescriptor {
  name: string
  title?: string
  description: string
  inputSchema: Record<string, unknown>
  access: McpToolAccess
  source: 'studio' | 'blender' | 'external'
  serverId?: string
  serverName?: string
}

/**
 * 供进程内 Pi Agent 运行时按需懒加载读取：返回全部 Studio 内建工具（不含原生接管的 ask_user）
 * 与已启用时的 Blender 工具描述符。无需经过 HTTP loopback 往返。
 */
export function listInProcessStudioAndBlenderTools(opts?: {
  includeBlenderWhenDisabled?: boolean
}): InProcessMcpToolDescriptor[] {
  const studioTools: InProcessMcpToolDescriptor[] = TOOL_DEFS.filter(
    (tool) => tool.name !== 'ask_user'
  ).map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema as Record<string, unknown>,
    access: toolAccessOf(tool.name),
    source: 'studio'
  }))
  const includeBlender = Boolean(opts?.includeBlenderWhenDisabled) || blenderMcpEnabled()
  if (!includeBlender) return studioTools
  const blenderTools: InProcessMcpToolDescriptor[] = blenderToolDescriptors().map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema as Record<string, unknown>,
    access: blenderToolAccessOf(tool.name),
    source: 'blender'
  }))
  return [...studioTools, ...blenderTools]
}

/** 列出当前设置中所有已启用且合法配置的第三方 MCP 服务 */
export function listConfiguredExternalMcpServers(): ExternalMcpServer[] {
  const raw = settingsService.get().externalMcp ?? []
  const result: ExternalMcpServer[] = []
  for (const item of raw) {
    const configured = normalizeExternalMcpServer(item)
    if (!configured || !configured.enabled) continue
    if (externalMcpUnusableReason(configured)) continue
    result.push(configured)
  }
  return result
}

/** 按需拉取指定第三方 MCP 服务的工具列表（带 `<serverId>__` 命名空间前缀） */
export async function listInProcessExternalMcpTools(
  serverId: string
): Promise<InProcessMcpToolDescriptor[]> {
  const server = listConfiguredExternalMcpServers().find((item) => item.id === serverId)
  if (!server) return []
  try {
    const session = getExternalMcpSession(server)
    const tools = await session.listTools()
    return tools.map((tool) => {
      const namespaced = namespaceExternalMcpTool(server.id, tool.name)
      return {
        name: namespaced,
        title: tool.title,
        description: tool.description ?? '',
        inputSchema: (tool.inputSchema ?? {
          type: 'object',
          properties: {}
        }) as Record<string, unknown>,
        access: toolAccessOf(namespaced),
        source: 'external',
        serverId: server.id,
        serverName: server.name
      }
    })
  } catch (err) {
    dropExternalMcpSession(server.id)
    const msg = err instanceof Error ? err.message : String(err)
    console.warn(`[mcp] listInProcessExternalMcpTools("${serverId}") skipped: ${msg}`)
    return []
  }
}

function stripLegacyMcpNamespace(rawName: string): string {
  if (rawName.startsWith('mcp__studio__')) return rawName.slice('mcp__studio__'.length)
  if (rawName.startsWith('mcp__blender__')) return rawName.slice('mcp__blender__'.length)
  if (rawName.startsWith('studio__')) return rawName.slice('studio__'.length)
  if (rawName.startsWith('blender__')) return rawName.slice('blender__'.length)
  return rawName
}

/**
 * 供进程内 Pi Agent 直接调用任一 Studio / Blender / 第三方外部 MCP 工具：
 * 保持与 HTTP `/mcp` 完全一致的模式硬约束（Ask / Plan）、会话上下文归属、审计日志与图片载荷拆分。
 */
export async function callInProcessMcpTool(
  rawName: string,
  args: Record<string, unknown>,
  ctx?: McpRequestContext
): Promise<McpToolCallOutcome> {
  const name = stripLegacyMcpNamespace(rawName.trim())
  if (ctx?.signal?.aborted) {
    return { error: '调用已取消' }
  }

  // 1) Blender 工具
  const blenderSpec = blenderToolSpec(name)
  if (blenderSpec) {
    if (!blenderMcpEnabled()) {
      return { error: 'Blender 工具面已在设置中禁用' }
    }
    const denial = denialReasonForTool(blenderSpec.access, accessViewFor(ctx))
    if (denial) {
      auditDeniedToolCall(name, args, denial)
      return { error: denial }
    }
    const startedAt = Date.now()
    const outcome = await mcpCallContextStorage.run(ctx ?? {}, () =>
      runBlenderTool(blenderSpec, args)
    )
    appendMcpAudit({
      tool: `blender.${name}`,
      ok: !outcome.error,
      durationMs: Date.now() - startedAt,
      args,
      error: outcome.error
    })
    return outcome
  }

  // 2) Studio 内建工具
  if (TOOL_DEFS.some((tool) => tool.name === name)) {
    const denial = denialReasonForTool(toolAccessOf(name), accessViewFor(ctx))
    if (denial) {
      auditDeniedToolCall(name, args, denial)
      return { error: denial }
    }
    try {
      const payload = (await handleToolCall(name, JSON.stringify({ arguments: args }), ctx)) as {
        ok?: boolean
        result?: unknown
        error?: string
      }
      if (payload && payload.ok === false) return { error: payload.error ?? '未知错误' }
      const outcome = splitToolImages((payload as { result?: unknown }).result ?? null)
      return {
        result: outcome.result,
        ...(outcome.images.length ? { images: outcome.images } : {})
      }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }

  // 3) 第三方外部 MCP 工具（`<serverId>__<bareName>`，也兼容 `mcp__ext_<serverId>__<bareName>`）
  const normalizedExtName = name.replace(/^mcp__ext_([a-z0-9_-]+)__/i, '$1__')
  for (const server of listConfiguredExternalMcpServers()) {
    const bare = stripExternalMcpToolPrefix(server.id, normalizedExtName)
    if (bare !== null) {
      const denial = denialReasonForTool(toolAccessOf(normalizedExtName), accessViewFor(ctx))
      if (denial) {
        auditDeniedToolCall(normalizedExtName, args, denial)
        return { error: denial }
      }
      const startedAt = Date.now()
      try {
        const result = await getExternalMcpSession(server).callTool(bare, args)
        appendMcpAudit({
          tool: normalizedExtName,
          ok: true,
          durationMs: Date.now() - startedAt,
          args
        })
        return { result: normalizeExternalToolResult(result) }
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err)
        appendMcpAudit({
          tool: normalizedExtName,
          ok: false,
          durationMs: Date.now() - startedAt,
          args,
          error: errorMessage
        })
        return { error: errorMessage }
      }
    }
  }

  return { error: `未知工具：${rawName}` }
}

/** 供测试注入：当前 token（仅测试用途） */
export const __mcpServerTest = {
  getToolNames: () => TOOL_DEFS.map((tool) => tool.name),
  randomToken: randomUUID
}
