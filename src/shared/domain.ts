/** Shared domain models for AIArtEngine P0 */

import {
  BLENDER_ADDON_DEFAULT_HOST,
  BLENDER_ADDON_DEFAULT_PORT,
  type BlenderAddonType
} from './blenderMcp'
import { createEmptyModelsSettings, type ModelsSettings } from './modelProvider'
import { createEmptyObjectStorageSettings, type ObjectStorageSettings } from './objectStorage'
import { createEmptySearchSettings, type SearchSettings } from './searchProvider'
import { createBuiltinReaMcpServer, type ExternalMcpServer } from './externalMcp'
import type { ProjectStyleImage } from './stylePresets'
import type { VideoBeatTags } from './videoBeats'
import type { VisionAssetTags } from './visionTags'
import {
  normalizeDirectorCapturePass,
  normalizeDirectorCinemachineConfig,
  normalizeDirectorCompositionGuide,
  normalizeDirectorHandheldShake,
  normalizeDirectorKeyframeEasing,
  type DirectorCapturePass,
  type DirectorCinemachineConfig,
  type DirectorCompositionGuide,
  type DirectorHandheldShake,
  type DirectorKeyframeEasing,
  type DirectorLightingPresetId
} from './directorCinematography'

export type {
  CinemachineBrainCutEvaluation,
  CinemachineBrainSegmentInput,
  CinemachineRuntimeMemory,
  CinemachineSceneObjectInput,
  DirectorCapturePass,
  DirectorCinemachineAimMode,
  DirectorCinemachineAimPart,
  DirectorCinemachineBodyMode,
  DirectorCinemachineConfig,
  DirectorCinemachineFollowSpace,
  DirectorCinemachineNoisePreset,
  DirectorCompositionGuide,
  DirectorExpressivePosePreset,
  DirectorHandheldShake,
  DirectorKeyframeEasing,
  DirectorLightingPresetDef,
  DirectorLightingPresetId,
  DirectorShotPrevizCinematography
} from './directorCinematography'
export {
  DIRECTOR_CAPTURE_PASSES,
  DIRECTOR_CINEMACHINE_AIM_MODES,
  DIRECTOR_CINEMACHINE_AIM_PARTS,
  DIRECTOR_CINEMACHINE_BODY_MODES,
  DIRECTOR_CINEMACHINE_NOISE_PRESETS,
  DIRECTOR_COMPOSITION_GUIDES,
  DIRECTOR_EXPRESSIVE_POSE_PRESETS,
  DIRECTOR_FOCAL_LENGTH_PRESETS_MM,
  DIRECTOR_KEYFRAME_EASINGS,
  DIRECTOR_LIGHTING_PRESET_IDS,
  DIRECTOR_LIGHTING_PRESETS,
  DIRECTOR_PRIME_LENSES_MM,
  blendDirectorViewerStates,
  buildDirectorCinematographyPrompt,
  buildLightingPresetObjects,
  directorViewerHasActiveCinemachine,
  evaluateHandheldCameraShake,
  evaluateKeyframeEasing,
  extractStoryboardShotIdFromDirectorId,
  findDirectorExpressivePosePreset,
  findDirectorLightingPreset,
  focalLengthMmToFov,
  focalLengthMmToFovDeg,
  focalLengthToVerticalFov,
  fovDegToFocalLengthMm,
  fovToFocalLengthMm,
  normalizeDirectorCapturePass,
  normalizeDirectorCinemachineConfig,
  normalizeDirectorCompositionGuide,
  normalizeDirectorHandheldShake,
  normalizeDirectorKeyframeEasing,
  resolveShotCinematographyFromDirectorStage,
  solveCinemachineBrainCutAtTime,
  solveCinemachineVirtualCamera,
  solveDollyZoomPosition,
  solveDollyZoomViewer,
  verticalFovToFocalLength,
  verticalFovToFocalLengthMm
} from './directorCinematography'

export type { ProjectStyleImage, StylePresetCategory, StyleReferenceSubject } from './stylePresets'
export type { VideoBeatTags } from './videoBeats'
export {
  MAX_STYLE_IMAGES,
  DEFAULT_STYLE_IMAGE_WEIGHT,
  createStyleImageId,
  clampStyleImageWeight,
  normalizeProjectStyleImages,
  styleImagesToPresetText,
  styleImagesToStrengthText,
  buildStyleImagesReferencePrompt,
  appendStyleImagesReferencePrompt,
  resolveGenerateStyleImages,
  resolveStyleMentionReserveCount,
  portMentionIndex,
  resolveStylePresetCategory
} from './stylePresets'

export type {
  ModelsSettings,
  ModelModality,
  ModelProviderInstance,
  ModelProviderKind
} from './modelProvider'
export type {
  ObjectStorageSettings,
  ObjectStorageProviderInstance,
  ObjectStorageProviderKind,
  VolcengineTosParams
} from './objectStorage'
export {
  MODEL_MODALITIES,
  MODEL_PROVIDER_KINDS,
  OPENROUTER_DEFAULT_BASE_URL,
  createEmptyModelsSettings,
  createProviderInstance,
  normalizeModelsSettings,
  pickActiveProvider
} from './modelProvider'
export {
  OBJECT_STORAGE_PROVIDER_KINDS,
  VOLCENGINE_TOS_REGION_PRESETS,
  applyVolcengineTosRegionPreset,
  createEmptyObjectStorageSettings,
  createObjectStorageProvider,
  normalizeObjectStorageSettings
} from './objectStorage'

export {
  SEARCH_PROVIDER_KINDS,
  createEmptySearchSettings,
  createSearchProviderInstance,
  normalizeSearchProviderInstance,
  normalizeSearchSettings,
  searchProviderCredentialsUrl,
  searchProviderSupports,
  type SearchProviderInstance,
  type SearchProviderKind,
  type SearchProviderKindMeta,
  type SearchSettings,
  type SearchCapability
} from './searchProvider'

export type AssetType =
  | 'image'
  | 'video'
  | 'voice'
  | 'motion'
  | 'motion2d'
  | 'model'
  | 'model3d'
  /** 空间世界（World Labs Marble）：生成可交互 3D 世界，产物仍是 GLB 网格 */
  | 'spatialWorld'
  | 'screenplay'
  | 'gameSystem'
  | 'gamePlay'
  | 'canvas'
  | 'world'
  | 'beat'
  | 'subgraph'
  /** 语义时间线工程：事件 / 节拍 / 导演意图，旁挂 Semantic/<id>/ */
  | 'semanticTimeline'

/** 将任意字符串收窄为 AssetType */
export function normalizeAssetType(type: string): AssetType {
  return type as AssetType
}

export function isSoundAsset(type: AssetType | string): boolean {
  return normalizeAssetType(type) === 'voice'
}

/** 文件型媒体资产：图片 / 视频 / 声音（库 Inspector 精简、可宿主媒体引用） */
export function isMediaFileAsset(type: AssetType | string | null | undefined): boolean {
  if (!type) return false
  const t = normalizeAssetType(type)
  return t === 'image' || t === 'video' || t === 'voice'
}

/**
 * 可导入为旁挂文件的引用型资产类型（图/声/视/剧本 txt）。
 * 与 isMediaFileAsset 不同：剧本不参与媒体宿主同步等图/声/视专用逻辑。
 */
export function isImportableFileRefAssetType(type: AssetType | string | null | undefined): boolean {
  if (!type) return false
  const t = normalizeAssetType(type)
  return isMediaFileAsset(t) || t === 'screenplay'
}

/**
 * 导入的图/声/视/剧本：仅作引用资源（可 Inspector 预览、可拖入节点图），无独立资产编辑器。
 * 由 importAssets 等写入 genParams.mediaRole = 'reference'。
 */
export function isImportedMediaRefAsset(
  asset: Pick<AssetInfo, 'type' | 'genParams'> | null | undefined
): boolean {
  if (!asset || !isImportableFileRefAssetType(asset.type)) return false
  return asset.genParams?.mediaRole === 'reference'
}

/** 标记为导入引用媒体（写入 genParams） */
export function withImportedMediaRefParams(
  genParams?: Record<string, unknown> | null
): Record<string, unknown> {
  return { ...(genParams ?? {}), mediaRole: 'reference' }
}

/** 世界元素引用（分镜绑定 / 叙事名称列表共用）；kind 以英文规范 id 持久化 */
export type WorldEntityKind = 'scene' | 'character' | 'prop' | 'weapon'

export interface WorldEntityRef {
  name: string
  imageUrl?: string
  type?: WorldEntityKind
}

/**
 * 旧版中文 kind → 规范英文 id（仅供测试 / 文档说明用途）。
 * 历史文档以「角色 / 场景 / 道具 / 武器」持久化；所有读取路径必须经过
 * normalizeWorldEntityKind 归一化。
 */
export const LEGACY_WORLD_ENTITY_KIND: Record<string, WorldEntityKind> = {
  角色: 'character', // cjk-ok 旧版中文持久化值（只读兼容，不再写入）
  场景: 'scene', // cjk-ok 旧版中文持久化值（只读兼容，不再写入）
  道具: 'prop', // cjk-ok 旧版中文持久化值（只读兼容，不再写入）
  武器: 'weapon' // cjk-ok 旧版中文持久化值（只读兼容，不再写入）
}

/** 归一化世界元素 kind：接受新旧两代值与常见英文同义词；无法识别返回 undefined */
export function normalizeWorldEntityKind(value: unknown): WorldEntityKind | undefined {
  if (typeof value !== 'string') return undefined
  const raw = value.trim()
  if (!raw) return undefined
  const legacy = LEGACY_WORLD_ENTITY_KIND[raw]
  if (legacy) return legacy
  switch (raw.toLowerCase()) {
    case 'scene':
    case 'scenes':
      return 'scene'
    case 'character':
    case 'characters':
      return 'character'
    case 'prop':
    case 'props':
      return 'prop'
    case 'weapon':
    case 'weapons':
      return 'weapon'
    default:
      return undefined
  }
}

function asWorldEntityString(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function normalizeWorldEntityRef(item: unknown): WorldEntityRef | null {
  if (typeof item === 'string') {
    const name = item.trim()
    return name ? { name } : null
  }
  if (!item || typeof item !== 'object') return null
  const row = item as Record<string, unknown>
  const name = asWorldEntityString(row.name).trim() || asWorldEntityString(row['名称']).trim()
  if (!name) return null
  const imageUrl =
    asWorldEntityString(row.imageUrl).trim() ||
    asWorldEntityString(row.image_url).trim() ||
    asWorldEntityString(row.url).trim() ||
    undefined
  // 「类型」为模型输出的中文列别名（读取宽容项），归一化后写盘为英文 id
  const type = normalizeWorldEntityKind(row.type ?? row['类型']) // cjk-ok 中文列别名宽容解析
  return {
    name,
    ...(imageUrl ? { imageUrl } : {}),
    ...(type ? { type } : {})
  }
}

/** 数组或逗号串 → WorldEntityRef[] */
export function asWorldRefList(value: unknown): WorldEntityRef[] {
  if (Array.isArray(value)) {
    const out: WorldEntityRef[] = []
    for (const item of value) {
      const ref = normalizeWorldEntityRef(item)
      if (ref) out.push(ref)
    }
    return out
  }
  const raw = asWorldEntityString(value).trim()
  if (!raw) return []
  return raw
    .split(/[,，;；、]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((name) => ({ name }))
}

export interface Resolution {
  w: number
  h: number
}

export interface ProjectConfig {
  id: string
  name: string
  version: number
  resolution: Resolution
  fps: number
  /** 画面风格（画风 / 色调 / 材质等自由文本；可由 styleImages 名称同步） */
  stylePreset?: string
  /**
   * 画面风格参考图（最多 4 张）：来自默认风格库或自定义上传。
   * 库条目只存 libraryId；自定义图存 dataUrl。
   */
  styleImages?: ProjectStyleImage[]
  /**
   * 工程全局随机种子：生成节点默认使用（节点可关闭跟随并单独设置）。
   */
  generateSeed?: number
  /**
   * 生成缓存根目录（相对工程根）。缺省见 DEFAULT_CACHE_OUTPUT_DIR。
   * 实际落盘为 `{cacheOutputDir}/{Images|Videos|Texts|Voices}`。
   */
  cacheOutputDir?: string
  createdAt: string
  updatedAt: string
}

/** 工程级生成缓存根目录（相对工程根） */
export const DEFAULT_CACHE_OUTPUT_DIR = 'Cache'
/** Cache / 历史资产目录下的图片子目录名 */
export const ASSET_IMAGE_OUTPUT_KIND_DIR = 'Images'
/** Cache / 历史资产目录下的视频子目录名 */
export const ASSET_VIDEO_OUTPUT_KIND_DIR = 'Videos'
/** Cache / 历史资产目录下的剧本文本子目录名 */
export const ASSET_TEXT_OUTPUT_KIND_DIR = 'Texts'
/** Cache / 历史资产目录下的声音音频子目录名 */
export const ASSET_VOICE_OUTPUT_KIND_DIR = 'Voices'
/** Cache / 历史资产目录下的音乐音频子目录名 */
export const ASSET_MUSIC_OUTPUT_KIND_DIR = 'Music'
/** Cache / 历史资产目录下的音效音频子目录名 */
export const ASSET_SFX_OUTPUT_KIND_DIR = 'Sfx'
/** Cache / 历史资产目录下的 3D 模型子目录名 */
export const ASSET_MODEL_OUTPUT_KIND_DIR = 'Models'

/**
 * 规范化工程相对目录：统一 `/`、去掉前导 `./` 或 `/` 与尾部斜杠；空串视为未设置。
 *
 * 前导斜杠必须去掉：`/Assets/Hero` 这种绝对式写法在 `join(root, …)` 下会被解析成
 * `<root>/Assets/Hero`（真的写进资产库），但 `isUnderAssetLibraryDir('/Assets/Hero')`
 * 却判否——写盘与入库口径就此分叉，文件落进 `Assets/` 却拿不到旁挂元数据。
 *
 * 裸 `.`（或规范化后只剩 `.`）视为未设置：否则 `join(root, '.')` 等于工程根，
 * 对话 / Agent 误传 outputDir="." 会把生成图直接写到工程根。
 */
export function normalizeProjectRelativeDir(dir?: string | null): string {
  const s = (dir ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.?\/+/, '')
    .replace(/\/+$/, '')
  if (!s || s === '.') return ''
  return s
}

/** 工程相对文件路径的父目录；无父级时返回空串 */
export function dirnameProjectRelative(relativePath?: string | null): string {
  const posix = (relativePath ?? '').replace(/\\/g, '/').replace(/\/+$/, '').trim()
  if (!posix) return ''
  const idx = posix.lastIndexOf('/')
  if (idx <= 0) return ''
  return posix.slice(0, idx)
}

/** 宿主资产名 → 可作目录名的安全片段 */
export function sanitizeAssetOutputDirName(name?: string | null): string {
  let s = (name ?? '').normalize('NFC').trim()
  s = s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
  s = s.replace(/\.+$/g, '')
  if (!s) s = 'Generated'
  if (s.length > 120) s = s.slice(0, 120)
  return s
}

/** 解析工程配置的缓存根（空则 DEFAULT_CACHE_OUTPUT_DIR） */
export function resolveCacheOutputRoot(cacheOutputDir?: string | null): string {
  return normalizeProjectRelativeDir(cacheOutputDir) || DEFAULT_CACHE_OUTPUT_DIR
}

/** 媒体种类对应的 Cache 子目录名 */
export function mediaOutputKindDir(
  kind: 'image' | 'video' | 'text' | 'voice' | 'model' | 'music' | 'sfx'
): string {
  if (kind === 'video') return ASSET_VIDEO_OUTPUT_KIND_DIR
  if (kind === 'text') return ASSET_TEXT_OUTPUT_KIND_DIR
  if (kind === 'voice') return ASSET_VOICE_OUTPUT_KIND_DIR
  if (kind === 'model') return ASSET_MODEL_OUTPUT_KIND_DIR
  if (kind === 'music') return ASSET_MUSIC_OUTPUT_KIND_DIR
  if (kind === 'sfx') return ASSET_SFX_OUTPUT_KIND_DIR
  return ASSET_IMAGE_OUTPUT_KIND_DIR
}

/** 相对路径是否落在工程缓存根下（不进资产库） */
export function isUnderCacheOutputDir(
  relativePathOrDir?: string | null,
  cacheOutputDir?: string | null
): boolean {
  const root = resolveCacheOutputRoot(cacheOutputDir)
  const posix = normalizeProjectRelativeDir(relativePathOrDir)
  if (!posix) return false
  return posix === root || posix.startsWith(`${root}/`)
}

/** 相对路径是否落在 Assets/ 资产库树下 */
export function isUnderAssetLibraryDir(relativePathOrDir?: string | null): boolean {
  const posix = normalizeProjectRelativeDir(relativePathOrDir)
  return posix === 'Assets' || posix.startsWith('Assets/')
}

/**
 * 落盘目录是否登记为资产：写进 `Assets/` 且不在工程缓存根下才算入库。
 *
 * 调用方必须传**实际写入目录**（由落盘绝对路径反推），而不是原始入参字符串——
 * 入参可能来自节点参数 / Agent（`/Assets/…`、`\\Assets\\…` 等写法），一旦判定口径
 * 与写盘口径不一致，文件就会静静躺在 `Assets/` 里而素材库看不到（没有旁挂元数据）。
 */
export function shouldRegisterOutputInAssetLibrary(
  dirRelativeToProject?: string | null,
  cacheOutputDir?: string | null
): boolean {
  return (
    isUnderAssetLibraryDir(dirRelativeToProject) &&
    !isUnderCacheOutputDir(dirRelativeToProject, cacheOutputDir)
  )
}

/**
 * 生成落盘文件名 stem：`{资产名}_{节点名}_{YYYYMMDD-HHMMSSmmm}[_{序号}]`
 */
export function buildGeneratedMediaFileKey(input: {
  hostAssetName?: string | null
  nodeTitle?: string | null
  /** 缺省为当前时刻戳 */
  stamp?: string | null
  /** 多张时的 1-based 序号 */
  index?: number | null
}): string {
  const asset = sanitizeAssetOutputDirName(input.hostAssetName)
  const node = sanitizeAssetOutputDirName(input.nodeTitle || 'generate')
  const stamp = (input.stamp ?? '').trim() || formatGeneratedMediaStamp()
  const base = `${asset}_${node}_${stamp}`
  const index = input.index
  if (typeof index === 'number' && Number.isFinite(index) && index > 0) {
    return `${base}_${Math.floor(index)}`
  }
  return base
}

/** 生成媒体文件名用时间戳（含毫秒），固定宽度 yyyyMMdd-HHmmssSSS */
export function formatGeneratedMediaStamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  const ms = String(date.getMilliseconds()).padStart(3, '0')
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}${ms}`
}

/**
 * 解析媒体输出目录：
 * 节点显式 mediaOutputDir > `{cacheOutputDir|Cache}/{Images|Videos|Texts|Voices|Models}`。
 * 显式值为空 / `.` 时按未设置处理，回退 Cache/{Kind}（避免落到工程根）。
 */
export function resolveMediaOutputDir(input: {
  mediaOutputDir?: string | null
  /** 工程配置的缓存根；缺省 Cache */
  cacheOutputDir?: string | null
  kind: 'image' | 'video' | 'text' | 'voice' | 'model' | 'music' | 'sfx'
}): string {
  const explicit = normalizeProjectRelativeDir(input.mediaOutputDir)
  if (explicit) return explicit
  return `${resolveCacheOutputRoot(input.cacheOutputDir)}/${mediaOutputKindDir(input.kind)}`
}

/**
 * 将工程内绝对路径转为相对目录；越界或不在工程内返回 null。
 * 不依赖 Node path，便于渲染进程使用。
 */
export function toProjectRelativeDir(absolutePath: string, projectRoot: string): string | null {
  const norm = (p: string) => p.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  const abs = norm(absolutePath)
  const root = norm(projectRoot)
  if (!abs || !root) return null
  const absCmp = abs.toLowerCase()
  const rootCmp = root.toLowerCase()
  if (absCmp === rootCmp) return ''
  if (!absCmp.startsWith(`${rootCmp}/`)) return null
  // 用绝对路径长度切分，保持原大小写
  return abs.slice(root.length + 1)
}

export interface AssetFolder {
  id: string
  name: string
  /** null = root */
  parentId: string | null
  createdAt: string
  updatedAt: string
}

export interface AssetInfo {
  id: string
  type: AssetType
  name: string
  /** Empty when asset is a placeholder without media yet */
  relativePath: string
  /** null/undefined = root */
  folderId?: string | null
  thumbnailPath?: string
  prompt?: string
  notes?: string
  genParams?: Record<string, unknown>
  /** 本地视觉（YOLO）打标结果：入库 / 打开工程时对图片与视频首帧自动检测生成 */
  visionTags?: VisionAssetTags
  /** 视频人/物打点结果：抽帧逐帧检测聚合出的空镜/单人/群像时间线段（仅 video，按需触发） */
  videoBeats?: VideoBeatTags
  /** 关联的语义时间线资产 id（仅 video；拆解后写入） */
  semanticTimelineId?: string
  version: number
  createdAt: string
  updatedAt: string
}

/** 未保存草稿资产 id 前缀（仅存在于渲染进程内存） */
export const DRAFT_ASSET_ID_PREFIX = 'draft:'

export function isDraftAssetId(id: string): boolean {
  return id.startsWith(DRAFT_ASSET_ID_PREFIX)
}

export function createDraftAssetId(): string {
  return `${DRAFT_ASSET_ID_PREFIX}${crypto.randomUUID()}`
}

/** 本地视觉（YOLO）设置 */
export interface YoloSettings {
  /** 是否启用本地视觉；未启用时 yolo:* 返回 ready=false */
  enabled: boolean
  /** 推理后端；'cpu' 开箱即用（'dml' 需另装 onnxruntime-directml） */
  backend: 'cpu'
  /** 模型目录；空 = 缺省 <userData>/local-models（其下 yolo / face / sam2） */
  modelDir: string
  /** 默认置信度阈值 */
  confThreshold: number
  /** 默认 NMS IoU 阈值 */
  iouThreshold: number
}

/** 本地语音识别（Whisper / whisper.cpp）设置 */
export interface WhisperSettings {
  /** 是否启用本地离线语音转写 */
  enabled: boolean
  /** 是否优先使用本地 Whisper 转写（即便已配置云端 OpenAI / ElevenLabs） */
  preferLocal: boolean
  /** 指定默认使用的 Whisper 模型 id（空字符串 = 按精度自动选用已安装模型） */
  defaultModelId: string
  /** 默认识别语言（空字符串或 'auto' = 自动检测；如 'zh'、'en'、'ja'、'ko'） */
  language: string
}

/**
 * 3D 视口（导演台）的操控灵敏度。
 *
 * 这几个值历史上是写死在 `useDirectorStageScene.ts` 里的常数，用户无从调节。
 * 默认值**刻意等于当年的写死值**：升级后手感不变，只有主动拖动才改变。
 * 数值都是「绝对档位」（1 = three 的默认灵敏度），不是相对倍率。
 */
export interface StageControlPreferences {
  /** 右键拖拽环视 / 第一人称飞行的转向灵敏度（每像素弧度），原写死 0.0022 */
  flyLookSpeed: number
  /** WASD 飞行移动速度（米/秒），原写死 5 */
  flyMoveSpeed: number
  /** 环绕（OrbitControls.rotateSpeed），three 默认 1 */
  orbitRotateSpeed: number
  /** 平移，含中键拖拽（OrbitControls.panSpeed），three 默认 1 */
  orbitPanSpeed: number
  /** 滚轮缩放（OrbitControls.zoomSpeed），three 默认 1 */
  orbitZoomSpeed: number
}

/** 灵敏度档位范围：两端都刻意留出「很慢」与「很快」，中间 1 附近是常态 */
export const STAGE_CONTROL_DEFAULTS: StageControlPreferences = {
  flyLookSpeed: 0.0022,
  flyMoveSpeed: 5,
  orbitRotateSpeed: 1,
  orbitPanSpeed: 1,
  orbitZoomSpeed: 1
}

/** 每个档位的取值区间（设置页滑块与读盘钳制共用，避免出现 0 或负值让视口「不动」） */
export const STAGE_CONTROL_RANGES = {
  flyLookSpeed: { min: 0.0002, max: 0.02, step: 0.0002 },
  flyMoveSpeed: { min: 0.5, max: 40, step: 0.5 },
  orbitRotateSpeed: { min: 0.2, max: 3, step: 0.1 },
  orbitPanSpeed: { min: 0.2, max: 3, step: 0.1 },
  orbitZoomSpeed: { min: 0.2, max: 3, step: 0.1 }
} as const satisfies Record<
  keyof StageControlPreferences,
  { min: number; max: number; step: number }
>

/**
 * 把任意来源的值钳到合法区间。
 *
 * 只有**真正的有限数字**才接受；其它一律回退默认值。
 * 注意不能直接 `Number(raw)` 再判有限性 —— `Number(null) === 0`、`Number('') === 0`
 * 都是有限数，那样 `null` 会被钳成下界（表现为「视口慢得几乎不动」）而不是回退默认。
 */
export function normalizeStageControls(
  raw: Partial<StageControlPreferences> | undefined
): StageControlPreferences {
  const out = { ...STAGE_CONTROL_DEFAULTS }
  if (!raw || typeof raw !== 'object') return out
  for (const key of Object.keys(STAGE_CONTROL_DEFAULTS) as Array<keyof StageControlPreferences>) {
    const value = raw[key]
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    const { min, max } = STAGE_CONTROL_RANGES[key]
    out[key] = Math.min(max, Math.max(min, value))
  }
  return out
}

export type CanvasScenePaletteId =
  | 'auto'
  | 'fontaine'
  | 'celestia'
  | 'mondstadt'
  | 'natlan'
  | 'liyue'
  | 'starry_night'
  | 'twilight_dusk'
  | 'classic'

export const CANVAS_SCENE_PALETTE_VALUES: readonly CanvasScenePaletteId[] = [
  'auto',
  'fontaine',
  'celestia',
  'mondstadt',
  'natlan',
  'liyue',
  'starry_night',
  'twilight_dusk',
  'classic'
] as const

export function normalizeCanvasScenePalette(raw: unknown): CanvasScenePaletteId {
  if (typeof raw === 'string' && (CANVAS_SCENE_PALETTE_VALUES as readonly string[]).includes(raw)) {
    return raw as CanvasScenePaletteId
  }
  return 'classic'
}

export interface AppSettings {
  language: 'zh-CN' | 'en-US'
  theme: 'dark' | 'light'
  defaultProjectPath: string
  editor: {
    autoSaveEnabled: boolean
    autoSaveIntervalSec: number
    /** 回复结束后在空聊天输入框中显示下一步建议，默认开启。 */
    chatSuggestionsEnabled?: boolean
    /** 节点画布 SLG 全息战术特效开关；缺省为 true（默认开启） */
    canvasVfxEnabled?: boolean
    /** 节点画布动态天气系统与节点物理反馈开关；缺省为 true（默认开启） */
    weatherSystemEnabled?: boolean
    /** 天气系统自然音效（风/雨/雷电/台风/晴空风铃）开关；缺省为 true（默认开启） */
    weatherSfxEnabled?: boolean
    /** 天气系统执行期背景音乐（BGM）开关；缺省为 true（默认开启） */
    weatherBgmEnabled?: boolean
    /** 节点画布背景色调风格（原神五景 / 自动随天气流转 / 经典纯色）；缺省为 'auto' */
    canvasPalette?: CanvasScenePaletteId
    /** 3D 视口（导演台）操控灵敏度；缺省与历史写死值一致，老设置升级后手感不变 */
    stage: StageControlPreferences
  }
  /**
   * 模型提供商配置（文本 / 图片 / 视频 / 音频）。
   */
  models: ModelsSettings
  /** 联网搜索提供商（Tavily / Brave / SerpAPI / DeepSeek LLM 中介 等） */
  search: SearchSettings
  /** 对象存储（火山引擎 TOS 等，可扩展） */
  objectStorage: ObjectStorageSettings
  /** Seedance 直连 / Mock 流水线（未配置 OpenRouter 视频时回退） */
  seedance: {
    endpoint: string
    apiKey: string
    model: string
    useMock: boolean
  }
  /** 遗留 LLM 字段（设置页仍会读写；生成优先用 models.providers） */
  llm: {
    endpoint: string
    apiKey: string
    model: string
  }
  /** 本地视觉（YOLO）：ONNX 本地推理 */
  yolo: YoloSettings
  /** 本地离线语音转写（Whisper / whisper.cpp） */
  whisper?: WhisperSettings
  /**
   * Blender 工具面配置：应用内建的 MCP server 直接以 TCP 连 Blender addon，
   * 挂在主 MCP 服务的 `/mcp/blender` 路径上供 dsh 的 mcp-client 消费。
   *
   * 不依赖 Python / uv / 子进程（旧版是 `uvx blender-mcp` + stdio→HTTP 桥，
   * 用户机器上少任何一环工具面就会静默消失）。
   *
   * 旧版本设置可能没有本字段，或带已废弃的 command / args / bridgePort；
   * normalizeSettings 写入磁盘前会兜底默认值并忽略未知字段。
   */
  blenderMcp: BlenderMcpSettings
  /**
   * 第三方 MCP 服务列表：由**用户添加**、供 AI 对话面板消费的外部工具面。
   *
   * 与 `blenderMcp` 的区别：Blender 那一份是**应用内建**的（固定一个端点、一套凭据），
   * 这里是任意多条、各自带凭据，且会在本机执行（stdio 形态起子进程）。
   *
   * 一律经应用自己的 `/mcp/ext/<id>` 中转，而不是让 dsh 直连外部服务 —— 只有这样才能
   * 让 Ask / Plan 的模式护栏管住第三方工具（见 shared/externalMcp.ts 顶部说明）。
   */
  externalMcp: ExternalMcpServer[]
  /**
   * 远端技能市场（`ai-art-engine-skills`）。
   *
   * `source` 是仓库的 raw 根地址（默认官方仓库）；改它即可换镜像或指向自建市场 ——
   * 之所以做成可配置，是因为 GitHub raw 在部分网络下不可达，而自建/镜像市场是
   * 社区内容分发的正常需求。
   */
  skillMarket: {
    /** 留空则用官方仓库 */
    source: string
  }
  /**
   * AI 对话「一句话生成游戏」（MCP `game_one_sentence_create`）建好节点图后是否立即整图运行。
   * 默认 false：运行会立即调用生图 / 音频模型并产生费用，必须由用户在对话游戏卡上主动勾选；
   * 工具只读这个设置，Agent 不能通过参数绕过。
   */
  gameOneSentenceAutoRun?: boolean
}

/** Blender 工具面配置；实现见 main/services/blenderMcpService.ts 顶部 JSDoc。 */
export interface BlenderMcpSettings {
  /** 是否启用；关闭后 dsh 不再挂载第二段 mcp-client，`/mcp/blender` 直接拒绝请求 */
  enabled: boolean
  /** Blender addon socket 监听主机（addon.py 默认 localhost） */
  serverHost: string
  /** Blender addon socket 端口（addon.py 默认 9876） */
  serverPort: number
  /**
   * 历史字段：曾表示 execute_blender_code 词法护栏。
   * 现已固定为 false（不再拦截）；保留以免旧 settings.json 解析报错。
   * 写入兜底仍靠对话 Ask / Plan 模式（mcpModeAccess）。
   */
  safeMode: boolean
  /**
   * Blender 端 addon 方言：
   * - `community`：ahujasid/blender-mcp 的 addon.py（`{command, params}` 裸 JSON 帧）
   * - `official`：Blender Lab「MCP Server」官方扩展（execute 帧 + `\0` 边界）
   *
   * 两者默认都监听 localhost:9876，但线协议互不兼容；工具契约在两种后端下同构。
   */
  addonType: BlenderAddonType
}

export const DEFAULT_RESOLUTION: Resolution = { w: 1280, h: 720 }

export const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  image: 'Image',
  video: 'Video',
  voice: 'Voice',
  motion: 'Director Deck',
  motion2d: '2D Motion',
  model: 'Model',
  model3d: '3D Model',
  spatialWorld: 'World Model',
  screenplay: 'Screenplay',
  gameSystem: 'Game System Plan',
  gamePlay: 'Playable HTML',
  canvas: 'Series',
  world: 'World Elements',
  beat: 'Beat Units',
  subgraph: 'Host Asset',
  semanticTimeline: 'Semantic Timeline'
}

/** 中文资产类型名（落盘默认名 / 主进程命名用） */
export const ASSET_TYPE_LABELS_ZH: Record<AssetType, string> = {
  image: '图片',
  video: '视频',
  voice: '声音',
  motion: '导演台',
  motion2d: '2D 动作',
  model: '模型',
  model3d: '3D 模型',
  spatialWorld: '空间世界',
  screenplay: '剧本',
  gameSystem: '游戏系统策划案',
  gamePlay: '可玩 HTML',
  canvas: '剧集',
  world: '世界元素',
  beat: '场',
  subgraph: '宿主资产',
  semanticTimeline: '语义时间线'
}

export function isEnglishLanguage(language?: string | null): boolean {
  const raw = typeof language === 'string' ? language.trim().toLowerCase() : ''
  return raw === 'en-us' || raw.startsWith('en')
}

/** 按界面语言取资产类型显示名 */
export function assetTypeLabel(type: AssetType, language?: string | null): string {
  return (isEnglishLanguage(language) ? ASSET_TYPE_LABELS : ASSET_TYPE_LABELS_ZH)[type]
}

/** 视频资产图标 key（由 WorkspaceItemIcon / VideoAssetIcon 渲染，Windows 紫底三角） */
export const VIDEO_ASSET_ICON = 'video-file'
/** 2D 帧动画专属图标 token（经 WorkspaceItemIcon 渲染为 Anim2dIcon SVG） */
export const ANIM2D_ASSET_ICON = 'anim2d'
/** 帧动画序列图生成专属图标 token（经 WorkspaceItemIcon 渲染为 FrameAnimGenIcon SVG） */
export const FRAME_ANIM_GEN_ASSET_ICON = 'frame-anim-gen'

export const ASSET_TYPE_ICONS: Record<AssetType, string> = {
  image: '🖼️',
  video: VIDEO_ASSET_ICON,
  voice: '🔊',
  motion: '🎬',
  motion2d: '🏃',
  model: '🧊',
  model3d: '🧊',
  spatialWorld: '🌍',
  screenplay: '📜',
  gameSystem: '🕹️',
  gamePlay: '🎮',
  canvas: '📺',
  world: '🤺',
  beat: '📖',
  subgraph: '📦',
  semanticTimeline: '🧭'
}

/** 仅含骨骼+动画、无网格的模型资产图标（动画片段） */
export const MODEL_ANIMATION_ICON = '🏃'
/** 姿势资产图标 */
export const MODEL_POSE_ICON = '🧍'
/** 自由画布图标 key（由 WorkspaceItemIcon / FreeCanvasIcon 渲染） */
export const FREE_CANVAS_ICON = 'free-canvas'

/** 画布资产子类：自由节点画布 / 剧集起步画布 */
export type CanvasAssetKind = 'free' | 'series'

export function readCanvasAssetKind(gen?: Record<string, unknown> | null): CanvasAssetKind | null {
  if (gen?.canvasKind === 'free' || gen?.canvasKind === 'series') return gen.canvasKind
  return null
}

/** 无 canvasKind 时：含成片时间线输出节点的视为剧集起步图 */
function canvasGraphLooksLikeSeries(gen?: Record<string, unknown> | null): boolean {
  const raw = gen?.graphJson
  if (!raw || typeof raw !== 'object') return false
  const nodes = (raw as { nodes?: unknown }).nodes
  if (!Array.isArray(nodes)) return false
  return nodes.some((node) => {
    if (!node || typeof node !== 'object') return false
    const n = node as { id?: unknown; typeId?: unknown }
    return n.typeId === 'output.timeline' || n.id === 'timeline-output'
  })
}

/** 空白节点画布（非剧集起步） */
export function isFreeCanvasAsset(
  asset: Pick<AssetInfo, 'type' | 'genParams'> | null | undefined
): boolean {
  if (!asset || asset.type !== 'canvas') return false
  const kind = readCanvasAssetKind(asset.genParams)
  if (kind === 'free') return true
  if (kind === 'series') return false
  return !canvasGraphLooksLikeSeries(asset.genParams)
}

/** 模型资产子类：完整模型 / 仅动画片段 / 姿势 */
export type ModelAssetKind = 'model' | 'animation' | 'pose'

export function readModelAssetKind(gen?: Record<string, unknown>): ModelAssetKind {
  if (gen?.modelKind === 'animation') return 'animation'
  if (gen?.modelKind === 'pose') return 'pose'
  return 'model'
}

/** 仅骨骼+动画、无网格的 GLB（导入后写入 genParams.modelKind） */
export function isAnimationModelAsset(
  asset: Pick<AssetInfo, 'type' | 'genParams'> | null | undefined
): boolean {
  return !!asset && asset.type === 'model' && readModelAssetKind(asset.genParams) === 'animation'
}

/** 姿势资产（JSON 存于 genParams.pose，可跨模型套用） */
export function isPoseModelAsset(
  asset: Pick<AssetInfo, 'type' | 'genParams'> | null | undefined
): boolean {
  return !!asset && asset.type === 'model' && readModelAssetKind(asset.genParams) === 'pose'
}

/** 不可作为舞台网格物体放置的模型子类 */
export function isNonPlaceableModelAsset(
  asset: Pick<AssetInfo, 'type' | 'genParams'> | null | undefined
): boolean {
  return isAnimationModelAsset(asset) || isPoseModelAsset(asset)
}

/** 姿势资产数据（骨骼键为 normalizeBoneName 后的名字） */
export interface PoseAssetData {
  schemaVersion: 1
  bones: Record<string, StageVec3>
  sourceModelAssetId?: string | null
}

export function createPoseAssetData(
  bones: Record<string, StageVec3>,
  sourceModelAssetId?: string | null
): PoseAssetData {
  return {
    schemaVersion: 1,
    bones: { ...bones },
    sourceModelAssetId: sourceModelAssetId ?? null
  }
}

export function readPoseAssetData(gen?: Record<string, unknown>): PoseAssetData | null {
  if (readModelAssetKind(gen) !== 'pose') return null
  const raw = gen?.pose
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const bonesRaw = o.bones
  if (!bonesRaw || typeof bonesRaw !== 'object') return null
  const bones: Record<string, StageVec3> = {}
  for (const [name, value] of Object.entries(bonesRaw as Record<string, unknown>)) {
    const key = name.trim()
    if (!key || !value || typeof value !== 'object') continue
    const v = value as Record<string, unknown>
    const x = typeof v.x === 'number' && Number.isFinite(v.x) ? v.x : 0
    const y = typeof v.y === 'number' && Number.isFinite(v.y) ? v.y : 0
    const z = typeof v.z === 'number' && Number.isFinite(v.z) ? v.z : 0
    if (x === 0 && y === 0 && z === 0) continue
    bones[key] = { x, y, z }
  }
  return {
    schemaVersion: 1,
    bones,
    sourceModelAssetId: typeof o.sourceModelAssetId === 'string' ? o.sourceModelAssetId : null
  }
}

export function buildPoseAssetGenParams(
  bones: Record<string, StageVec3>,
  sourceModelAssetId?: string | null
): Record<string, unknown> {
  return {
    modelKind: 'pose',
    pose: createPoseAssetData(bones, sourceModelAssetId)
  }
}

/**
 * 动画资产数据（关键帧字典直接存 JSON，可跨模型套用）。
 *
 * 与姿势资产同构（`sourceModelAssetId` 携带源模型引用，下游
 * `applyAnimationAssetToAnimTrack` 可据此做骨骼名映射）。关键帧以
 * `Record<frameNumber: [eulerX, eulerY, eulerZ]>` 存——frame 用字符串键保证
 * JSON round-trip 安全（与 GraphAssetValue.clip.keyframes 同口径）。
 *
 * 注意：动画资产的 `modelKind` 已被 `isAnimationModelAsset` 识别为 'animation'，
 * 但 stage 当前 `loadAnimationAsset` 仍按 `asset.relativePath` 加载 GLB 文件——
 * JSON 编码路径需要 stage 侧增强「缺文件则按 genParams 构造 AnimationClip」。
 * 这次先在 inspector + asset save 链路把数据形状落稳，stage 集成留作跟进。
 */
export interface AnimationAssetData {
  schemaVersion: 1
  clipName: string
  fps: number
  frameRange: [number, number]
  /**
   * 骨名 → 帧号 → [x, y, z] 局部欧拉弧度。骨名使用模型原始名（与
   * `GraphAssetValue.clip.keyframes` 同口径；不做归一化）。
   */
  keyframes: Record<string, Record<string, [number, number, number]>>
  presetId?: string | null
  sourceModelAssetId?: string | null
}

export function createAnimationAssetData(
  clip: {
    name: string
    fps: number
    frameRange: [number, number] | number[]
    keyframes: Record<string, Record<string, [number, number, number]>>
    presetId?: string | null
  },
  sourceModelAssetId?: string | null
): AnimationAssetData {
  return {
    schemaVersion: 1,
    clipName: clip.name,
    fps: clip.fps,
    frameRange: [clip.frameRange[0], clip.frameRange[1]],
    keyframes: JSON.parse(JSON.stringify(clip.keyframes)) as Record<
      string,
      Record<string, [number, number, number]>
    >,
    presetId: clip.presetId ?? null,
    sourceModelAssetId: sourceModelAssetId ?? null
  }
}

export function readAnimationAssetData(gen?: Record<string, unknown>): AnimationAssetData | null {
  if (readModelAssetKind(gen) !== 'animation') return null
  const raw = gen?.animation
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const fps = typeof o.fps === 'number' && Number.isFinite(o.fps) ? o.fps : 0
  const frameRangeRaw = o.frameRange
  const frameRange: [number, number] | null =
    Array.isArray(frameRangeRaw) &&
    frameRangeRaw.length >= 2 &&
    typeof frameRangeRaw[0] === 'number' &&
    typeof frameRangeRaw[1] === 'number'
      ? [frameRangeRaw[0], frameRangeRaw[1]]
      : null
  if (!frameRange) return null
  const keyframesRaw = o.keyframes
  if (!keyframesRaw || typeof keyframesRaw !== 'object') return null
  const keyframes: Record<string, Record<string, [number, number, number]>> = {}
  for (const [bone, frameMap] of Object.entries(keyframesRaw as Record<string, unknown>)) {
    if (!frameMap || typeof frameMap !== 'object') continue
    const boneKey = bone.trim()
    if (!boneKey) continue
    const out: Record<string, [number, number, number]> = {}
    for (const [frame, value] of Object.entries(frameMap as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const v = value as Record<string, unknown>
      const arr = Array.isArray(v) ? v : null
      const x = arr && typeof arr[0] === 'number' ? arr[0] : 0
      const y = arr && typeof arr[1] === 'number' ? arr[1] : 0
      const z = arr && typeof arr[2] === 'number' ? arr[2] : 0
      out[frame] = [x, y, z]
    }
    keyframes[boneKey] = out
  }
  return {
    schemaVersion: 1,
    clipName: typeof o.clipName === 'string' ? o.clipName : '',
    fps,
    frameRange,
    keyframes,
    presetId: typeof o.presetId === 'string' ? o.presetId : null,
    sourceModelAssetId: typeof o.sourceModelAssetId === 'string' ? o.sourceModelAssetId : null
  }
}

export function buildAnimationAssetGenParams(
  clip: {
    name: string
    fps: number
    frameRange: [number, number] | number[]
    keyframes: Record<string, Record<string, [number, number, number]>>
    presetId?: string | null
  },
  sourceModelAssetId?: string | null
): Record<string, unknown> {
  return {
    modelKind: 'animation',
    animation: createAnimationAssetData(clip, sourceModelAssetId)
  }
}

/** 资产库/面板展示用图标（动画模型用片段图标；自由画布用专用 key） */
export function assetDisplayIcon(
  asset: Pick<AssetInfo, 'type' | 'genParams'> | null | undefined
): string {
  if (!asset) return '•'
  if (isAnimationModelAsset(asset)) return MODEL_ANIMATION_ICON
  if (isPoseModelAsset(asset)) return MODEL_POSE_ICON
  if (isFreeCanvasAsset(asset)) return FREE_CANVAS_ICON
  return ASSET_TYPE_ICONS[asset.type] ?? '•'
}

export const CREATABLE_ASSET_TYPES: AssetType[] = ['canvas', 'image', 'video', 'voice', 'motion']

export function isCanvasAsset(type: AssetType): boolean {
  return type === 'canvas'
}

/** Houdini HDA 风格通用宿主资产（可 dive / 动态端口 / 内图 cook） */
export function isSubgraphAsset(type: AssetType | string): boolean {
  return normalizeAssetType(type) === 'subgraph'
}

export function isWorldElementAsset(type: AssetType | string): boolean {
  return normalizeAssetType(type) === 'world'
}

export function isBeatAsset(type: AssetType | string): boolean {
  return normalizeAssetType(type) === 'beat'
}

export function isDirectorDeck(type: AssetType): boolean {
  return type === 'motion'
}

/** Default name when creating a director deck asset */
export const DEFAULT_DIRECTOR_DECK_NAME = 'New Director Deck'
export const DEFAULT_DIRECTOR_DECK_NAME_ZH = '新建导演台'

/**
 * 舞台基础几何体的唯一清单：类型与落盘白名单都从这里派生，
 * 新增几何体只需在此追加（makePrimitive 的 switch 由编译器兜底）。
 */
export const STAGE_PRIMITIVE_VALUES = [
  'arch',
  'box',
  'capsule',
  'cone',
  'cross',
  'cylinder',
  'disc',
  'hemisphere',
  'icosphere',
  'octahedron',
  'plane',
  'pointedArch',
  'prism',
  'pyramid',
  'quad',
  'ring',
  'sphere',
  'tetrahedron',
  'torus',
  'tube',
  'wedge'
] as const

export type StagePrimitive = (typeof STAGE_PRIMITIVE_VALUES)[number]

const STAGE_PRIMITIVE_SET: ReadonlySet<string> = new Set(STAGE_PRIMITIVE_VALUES)
export type StageObjectKind = 'character' | 'prop' | 'model' | 'primitive' | 'empty' | 'light'
export type TransformMode = 'translate' | 'rotate' | 'scale'

/** 导演台可添加的灯光类型（不含场景默认环境/半球光） */
export const STAGE_LIGHT_TYPE_VALUES = ['directional', 'point', 'spot'] as const
export type StageLightType = (typeof STAGE_LIGHT_TYPE_VALUES)[number]
const STAGE_LIGHT_TYPE_SET: ReadonlySet<string> = new Set(STAGE_LIGHT_TYPE_VALUES)

export const STAGE_MANNEQUIN_PRESET_VALUES = ['humanoid', 'chibi', 'quadruped'] as const
export type StageMannequinPreset = (typeof STAGE_MANNEQUIN_PRESET_VALUES)[number]
const STAGE_MANNEQUIN_PRESET_SET: ReadonlySet<string> = new Set(STAGE_MANNEQUIN_PRESET_VALUES)

export interface StageLightParams {
  type: StageLightType
  /** 光照强度，默认 1 */
  intensity: number
  /** Point / Spot 衰减距离；0 = 无限 */
  distance?: number
  /** Point / Spot 衰减指数，默认 2 */
  decay?: number
  /** Spot 圆锥半角（弧度），默认 π/6 */
  angle?: number
  /** Spot 边缘软化 0–1，默认 0.25 */
  penumbra?: number
  /** 是否投射实时阴影，默认 true */
  castShadow?: boolean
}

export function createDefaultStageLightParams(
  type: StageLightType = 'directional'
): StageLightParams {
  if (type === 'point') {
    return { type, intensity: 1.2, distance: 0, decay: 2, castShadow: true }
  }
  if (type === 'spot') {
    return {
      type,
      intensity: 1.4,
      distance: 0,
      decay: 2,
      angle: Math.PI / 6,
      penumbra: 0.25,
      castShadow: true
    }
  }
  return { type: 'directional', intensity: 1.15, castShadow: true }
}

export function normalizeStageLightParams(
  raw: unknown,
  fallbackType?: StageLightType
): StageLightParams {
  const base = createDefaultStageLightParams(
    fallbackType && STAGE_LIGHT_TYPE_SET.has(fallbackType) ? fallbackType : 'directional'
  )
  if (!raw || typeof raw !== 'object') return base
  const o = raw as Record<string, unknown>
  const type =
    typeof o.type === 'string' && STAGE_LIGHT_TYPE_SET.has(o.type)
      ? (o.type as StageLightType)
      : base.type
  const defaults = createDefaultStageLightParams(type)
  const intensity =
    typeof o.intensity === 'number' && Number.isFinite(o.intensity)
      ? Math.max(0, o.intensity)
      : defaults.intensity
  const distance =
    typeof o.distance === 'number' && Number.isFinite(o.distance)
      ? Math.max(0, o.distance)
      : defaults.distance
  const decay =
    typeof o.decay === 'number' && Number.isFinite(o.decay) ? Math.max(0, o.decay) : defaults.decay
  const angle =
    typeof o.angle === 'number' && Number.isFinite(o.angle)
      ? Math.min(Math.PI / 2, Math.max(0.01, o.angle))
      : defaults.angle
  const penumbra =
    typeof o.penumbra === 'number' && Number.isFinite(o.penumbra)
      ? Math.min(1, Math.max(0, o.penumbra))
      : defaults.penumbra
  const castShadow = o.castShadow === false ? false : true
  return {
    type,
    intensity,
    ...(distance !== undefined ? { distance } : {}),
    ...(decay !== undefined ? { decay } : {}),
    ...(angle !== undefined ? { angle } : {}),
    ...(penumbra !== undefined ? { penumbra } : {}),
    ...(castShadow === false ? { castShadow: false } : {})
  }
}
/** 导演台视口着色显示模式（对齐 Unity Scene View Shading Mode） */
export type DirectorShadingMode = 'shaded' | 'wireframe' | 'shadedWireframe'

export const DIRECTOR_SHADING_MODES: readonly DirectorShadingMode[] = [
  'shaded',
  'wireframe',
  'shadedWireframe'
] as const

export function normalizeDirectorShadingMode(raw: unknown): DirectorShadingMode {
  return DIRECTOR_SHADING_MODES.includes(raw as DirectorShadingMode)
    ? (raw as DirectorShadingMode)
    : 'shaded'
}

export interface StageVec3 {
  x: number
  y: number
  z: number
}

/** 模型资产默认姿态（与舞台物体一致：rotation 为弧度） */
export interface ModelAssetTransform {
  position: StageVec3
  rotation: StageVec3
  scale: StageVec3
}

export function createDefaultModelAssetTransform(): ModelAssetTransform {
  return {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 }
  }
}

export function readModelAssetTransform(gen?: Record<string, unknown>): ModelAssetTransform {
  const base = createDefaultModelAssetTransform()
  const raw = gen?.transform
  if (!raw || typeof raw !== 'object') return base
  const t = raw as Record<string, unknown>
  return {
    position: readVec3(t.position, base.position),
    rotation: readVec3(t.rotation, base.rotation),
    scale: readVec3(t.scale, base.scale)
  }
}

/** 模型资产默认颜色（舞台 Inspector / 放置时读取） */
export function readModelAssetColor(gen?: Record<string, unknown>): string | undefined {
  const raw = gen?.color
  if (typeof raw !== 'string') return undefined
  const value = raw.trim()
  if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value)) return undefined
  return value.length === 4
    ? `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`
    : value
}

export function hasModelAssetTransform(gen?: Record<string, unknown>): boolean {
  return !!gen && typeof gen.transform === 'object' && gen.transform != null
}

export type ModelPreviewMeta = {
  hasMesh: boolean
  hasBones: boolean
  clipCount: number
  /** 无网格且有骨骼与动画 → 动画片段资产 */
  animationOnly: boolean
}

export function detectModelPreviewMeta(
  hasMesh: boolean,
  hasBones: boolean,
  clipCount: number
): ModelPreviewMeta {
  const clips = Math.max(0, Math.floor(clipCount))
  return {
    hasMesh,
    hasBones,
    clipCount: clips,
    animationOnly: !hasMesh && hasBones && clips > 0
  }
}

/** 物体材质上可覆盖的贴图槽 */
export type StageTextureSlot = 'map' | 'normalMap'

export const STAGE_TEXTURE_SLOTS: readonly StageTextureSlot[] = ['map', 'normalMap']

/**
 * 单个材质的贴图覆盖：贴图槽 → 工程内图片相对路径。
 *
 * 三态：键缺失=沿用模型自带贴图；字符串=替换为该图片；`null`=显式隐藏（清掉自带贴图）。
 */
export type StageMaterialTextureOverrides = Partial<Record<StageTextureSlot, string | null>>

export interface StageObjectState {
  id: string
  name: string
  kind: StageObjectKind
  primitive?: StagePrimitive
  /** 内置可摆姿人偶预设（无需外部 GLB 资产即可支持 FK / IK / YOLO 提姿 / 动作轨道） */
  mannequinPreset?: StageMannequinPreset
  /** kind === 'light' 时的灯光参数 */
  light?: StageLightParams
  modelAssetId?: string
  /** 模型文件工程相对路径；Cache 产物（如 3D 生成）不入资产库时作回退 */
  modelRelativePath?: string
  color?: string
  /** 父物体 id；空表示全景根下 */
  parentId?: string | null
  /** 默认 true */
  visible?: boolean
  /** 锁定后不可变换 / 视口误操作，默认 false */
  locked?: boolean
  /** 是否在视口显示名称标签；缺省时 empty 为 false，其余为 true */
  nameVisible?: boolean
  position: StageVec3
  rotation: StageVec3
  scale: StageVec3
  /** 骨骼姿势偏移（局部欧拉角，弧度）；键为骨骼名 */
  bonePose?: Record<string, StageVec3>
  /** 材质贴图覆盖（Unity 式贴图槽）：键为材质名（空名按枚举顺序合成 material-N） */
  materialTextures?: Record<string, StageMaterialTextureOverrides>
  /** 用户保存的姿势预设 */
  posePresets?: DirectorPosePreset[]
  /** IK 目标槽手动覆盖（指定末端；links 可省略，运行时沿父链自动收集） */
  ikChains?: DirectorIkChainSpec[]
}

/** 舞台物体姿势预设 */
export interface DirectorPosePreset {
  id: string
  name: string
  /** 骨骼局部欧拉角偏移（弧度） */
  bones: Record<string, StageVec3>
}

/** IK 目标槽 id */
export type DirectorIkChainSlotId = 'slot1' | 'slot2' | 'slot3' | 'slot4'

export interface DirectorIkChainSpec {
  id: DirectorIkChainSlotId
  /** 末端效应器骨骼名 */
  effector: string
  /** 可选；从近末端到近根。省略则按骨骼层级自动收集 */
  links?: string[]
}

export type DirectorViewMode = 'director' | 'camera'

export interface DirectorCameraShot {
  id: string
  dataUrl: string
  createdAt: string
  /** 物化后的工程相对路径；有值时可清空 dataUrl */
  relativePath?: string
  /** 截屏通道（RGB / 深度 / 法线 / 姿态骨架） */
  pass?: DirectorCapturePass
  /** 来源机位 id */
  cameraId?: string
  /** 来源机位名称 */
  cameraName?: string
  /** 抓拍标签（如分镜片段 #1 S01 0.0s-4.0s） */
  label?: string
  /** 首尾帧角色标记（用于首尾帧视频工作流） */
  frameRole?: 'first' | 'last'
}

/** 导演台动画录制（动作） */
export interface DirectorCameraVideo {
  id: string
  createdAt: string
  /** 录制落盘后的工程相对路径（通常 Cache/Videos） */
  relativePath?: string
  /** 可选内嵌；有 relativePath 时可为空 */
  dataUrl?: string
  /** 录制通道 */
  pass?: DirectorCapturePass
  /** 来源机位 id（如 sb_cam_S01，用于与分镜镜头对齐） */
  cameraId?: string
  /** 来源机位名称 */
  cameraName?: string
  /** 录制片段标签 */
  label?: string
}

/** 导演台机位（可多台） */
export interface DirectorCameraState {
  id: string
  name: string
  /** 相机所属父物体 id（机位预设创建的相机挂在物体下）；缺省为场景根 */
  parentId?: string | null
  /** 默认 true */
  visible?: boolean
  /** 默认 false */
  locked?: boolean
  viewer: DirectorViewerState
}

/** 机位组：组合机位预设批量创建的相机容器（挂在物体下） */
export interface DirectorCameraGroup {
  id: string
  name: string
  /** 所属物体 id（缺省为场景根） */
  parentId?: string | null
}

export interface DirectorStageState {
  linkedPanoramaAssetId?: string | null
  transformMode: TransformMode
  selectedObjectId?: string | null
  /** 全景中的全部机位；viewer 权威在 cameras[activeCameraId].viewer */
  cameras?: DirectorCameraState[]
  /** 机位组（组合机位预设批量创建的相机容器） */
  cameraGroups?: DirectorCameraGroup[]
  /** 活动机位：相机视图 / 截屏 / 图节点输出 */
  activeCameraId?: string | null
  /** 地面网格是否显示 */
  gridVisible?: boolean
  /** 地面网格透明度（0 全透明 · 1 不透明） */
  gridOpacity?: number
  /** 地面网格高度偏移 */
  gridOffsetY?: number
  /** 地面网格密度（固定为 Unity 默认：密度 8 = 1 单位小格） */
  gridDensity?: number
  /** 机位截屏历史（站位） */
  cameraShots?: DirectorCameraShot[]
  /** 动画录制历史（动作） */
  cameraVideos?: DirectorCameraVideo[]
  /** 视口画幅比例；默认 auto（跟随视口） */
  aspectRatio?: DirectorAspectRatio
  /** 取景器构图辅助线；默认 none */
  compositionGuide?: DirectorCompositionGuide
  /** 截屏 / 录制输出通道（rgb / depth / normal / pose）；默认 rgb */
  capturePass?: DirectorCapturePass
  /** 是否开启地面接触阴影捕手（Shadow Catcher）；默认 true */
  shadowCatcherEnabled?: boolean
  /** 地面阴影捕手不透明度（0 ~ 1）；默认 0.35 */
  shadowCatcherOpacity?: number
  /** 是否开启大气体积雾（FogExp2）；默认 false */
  fogEnabled?: boolean
  /** 大气雾浓度（0.001 ~ 0.15）；默认 0.018 */
  fogDensity?: number
  /** 大气雾颜色；缺省跟随天空色 */
  fogColor?: string
  /** 当前应用的布光预设 id */
  lightingPreset?: DirectorLightingPresetId
  /** 全景内容根：缩放% / 平移 / 旋转 */
  world?: DirectorSceneWorld
  /** 无全景时的天空/清屏色 */
  skyColor?: string
  /** 全景球是否显示；默认 true */
  panoramaVisible?: boolean
  /** 全景球水平旋转（度） */
  panoramaYaw?: number
  /** 全景球半径 */
  panoramaRadius?: number
  /** 底部动画面板状态 */
  animation?: DirectorAnimationState
  /** 绑定的导演台编辑节点 id；节点删除重建后与之不匹配则重置舞台 */
  ownerProcessingNodeId?: string | null
  objects: StageObjectState[]
}

export type DirectorAspectRatio = 'auto' | '21:9' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16'

export const DIRECTOR_ASPECT_RATIOS: readonly DirectorAspectRatio[] = [
  'auto',
  '21:9',
  '16:9',
  '4:3',
  '1:1',
  '3:4',
  '9:16'
] as const

export function normalizeDirectorAspectRatio(raw: unknown): DirectorAspectRatio {
  return DIRECTOR_ASPECT_RATIOS.includes(raw as DirectorAspectRatio)
    ? (raw as DirectorAspectRatio)
    : 'auto'
}

/** 解析画幅宽高比；auto 时用视口尺寸。 */
export function directorAspectRatioValue(
  ratio: DirectorAspectRatio,
  viewportWidth: number,
  viewportHeight: number
): number {
  if (ratio === 'auto') {
    return viewportWidth > 0 && viewportHeight > 0 ? viewportWidth / viewportHeight : 16 / 9
  }
  const [w, h] = ratio.split(':').map(Number)
  if (!Number.isFinite(w) || !Number.isFinite(h) || h === 0) return 16 / 9
  return w / h
}

/** 在视口内居中拟合指定画幅的矩形（CSS 像素）。 */
export function fitDirectorAspectFrame(
  ratio: DirectorAspectRatio,
  viewportWidth: number,
  viewportHeight: number
): { left: number; top: number; width: number; height: number } {
  const vw = Math.max(1, viewportWidth)
  const vh = Math.max(1, viewportHeight)
  if (ratio === 'auto') {
    return { left: 0, top: 0, width: vw, height: vh }
  }
  const target = directorAspectRatioValue(ratio, vw, vh)
  let width = vw
  let height = width / target
  if (height > vh) {
    height = vh
    width = height * target
  }
  return {
    left: (vw - width) / 2,
    top: (vh - height) / 2,
    width,
    height
  }
}

/** 默认首个机位的稳定 id */
export const DIRECTOR_CAMERA_HIERARCHY_ID = '__stage_camera__'
/** 全景全局参数（Hierarchy 点空白时选中，不作为列表行） */
export const DIRECTOR_SCENE_HIERARCHY_ID = '__stage_scene__'
/** Hierarchy「全景背景」伪节点 */
export const DIRECTOR_PANORAMA_HIERARCHY_ID = '__stage_panorama__'

/** 跟随主题时的存储哨兵（与暗色主题 --director-sky 同值） */
export const DEFAULT_DIRECTOR_SKY_COLOR = '#121416'
/** 浅色主题 --director-sky；曾被误持久化为「自定义色」，读取时归一为哨兵 */
export const LIGHT_DIRECTOR_SKY_COLOR = '#e8eaee'
export const DEFAULT_DIRECTOR_PANORAMA_RADIUS = 500
export const DEFAULT_DIRECTOR_SCENE_SCALE_PERCENT = 100

/** 导演台全景内容根变换（缩放百分比 + 平移/旋转） */
export interface DirectorSceneWorld {
  /** 均匀缩放百分比，100 = 1× */
  scalePercent: number
  position: StageVec3
  /** 弧度 */
  rotation: StageVec3
}

export function createDefaultDirectorSceneWorld(): DirectorSceneWorld {
  return {
    scalePercent: DEFAULT_DIRECTOR_SCENE_SCALE_PERCENT,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 }
  }
}

export function normalizeDirectorSkyColor(raw: unknown): string {
  if (typeof raw === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw.trim())) {
    const color = raw.trim()
    // 浅色主题默认天空不是自定义色：统一存哨兵，避免切回暗色后视口仍发灰
    if (color.toLowerCase() === LIGHT_DIRECTOR_SKY_COLOR.toLowerCase()) {
      return DEFAULT_DIRECTOR_SKY_COLOR
    }
    return color
  }
  return DEFAULT_DIRECTOR_SKY_COLOR
}

/** 是否「跟随应用主题」的天空色（哨兵或历史浅色默认） */
export function isDirectorSkyFollowTheme(raw: unknown): boolean {
  if (typeof raw !== 'string') return true
  const color = raw.trim().toLowerCase()
  return (
    !color ||
    color === DEFAULT_DIRECTOR_SKY_COLOR.toLowerCase() ||
    color === LIGHT_DIRECTOR_SKY_COLOR.toLowerCase()
  )
}

export function clampDirectorSceneScalePercent(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DIRECTOR_SCENE_SCALE_PERCENT
  return Math.min(1000, Math.max(1, value))
}

export function clampDirectorPanoramaRadius(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DIRECTOR_PANORAMA_RADIUS
  return Math.min(2000, Math.max(10, value))
}

export function readDirectorSceneWorld(raw: unknown): DirectorSceneWorld {
  const base = createDefaultDirectorSceneWorld()
  if (!raw || typeof raw !== 'object') return base
  const o = raw as Record<string, unknown>
  return {
    scalePercent: clampDirectorSceneScalePercent(
      typeof o.scalePercent === 'number' ? o.scalePercent : base.scalePercent
    ),
    position: readVec3(o.position, base.position),
    rotation: readVec3(o.rotation, base.rotation)
  }
}

/** 动画路径类型（绘制轨迹） */
export type DirectorAnimPathKind = 'circle' | 'line' | 'rect' | 'pencil' | 'pen'

export const DIRECTOR_ANIM_PATH_KINDS: readonly DirectorAnimPathKind[] = [
  'circle',
  'line',
  'rect',
  'pencil',
  'pen'
] as const

/** 路径锚点的入/出切线手柄（绝对坐标，与 points 同空间） */
export interface DirectorAnimPathHandle {
  in: StageVec3
  out: StageVec3
}

export interface DirectorAnimPath {
  kind: DirectorAnimPathKind
  /** 路径采样/控制点（世界坐标；物体轨为本地坐标） */
  points: StageVec3[]
  closed?: boolean
  /** 与 points 等长；缺省时仍用 CatmullRom；钢笔编辑时写入 */
  handles?: DirectorAnimPathHandle[]
}

export interface DirectorAnimKeyframe {
  id: string
  /** 时间轴绝对时间（秒） */
  time: number
  position: StageVec3
  rotation?: StageVec3
  scale?: StageVec3
  /** 关键帧到下一关键帧的缓动曲线，默认 linear */
  easing?: DirectorKeyframeEasing
  /** 相机轨迹关键帧可选视场角（度），支持推拉变焦运镜 */
  fov?: number
}

export const DIRECTOR_PATH_FORWARD_AXES = ['+x', '-x', '+y', '-y', '+z', '-z'] as const

export type DirectorPathForwardAxis = (typeof DIRECTOR_PATH_FORWARD_AXES)[number]

export const DEFAULT_PATH_FORWARD_AXIS: DirectorPathForwardAxis = '-x'

export function normalizeDirectorPathForwardAxis(
  raw: unknown,
  fallback: DirectorPathForwardAxis = DEFAULT_PATH_FORWARD_AXIS
): DirectorPathForwardAxis {
  return DIRECTOR_PATH_FORWARD_AXES.includes(raw as DirectorPathForwardAxis)
    ? (raw as DirectorPathForwardAxis)
    : fallback
}

export interface DirectorSkeletonClipSegment {
  id: string
  /** GLB 内 clip 名 */
  clip: string
  /**
   * 外部动画资产 id（modelKind=animation）。
   * 缺省/空 = 使用目标模型内嵌动画。
   */
  assetId?: string | null
  start: number
  end: number
  /** 播放速度，默认 1 */
  speed?: number
  /** 片段窗口内循环，默认 true */
  loop?: boolean
  /** 与前序相邻动作片段的交叉混合过渡时长（秒），默认 0.25 */
  crossFadeSec?: number
}

/** 机位切换轨上的相机区间：播放到该区间时激活对应机位（支持 Cinemachine Brain 过渡时长与曲线） */
export interface DirectorCameraCutSegment {
  id: string
  cameraId: string
  start: number
  end: number
  /** 与前一机位片段的平滑混合过渡时长（秒），0 或缺省表示硬切（Hard Cut） */
  blendInSec?: number
  /** 混合插值缓动曲线，默认 easeInOut */
  blendCurve?: DirectorKeyframeEasing
}

export interface DirectorAnimTrack {
  id: string
  name: string
  targetKind: 'camera' | 'object'
  targetId: string
  start: number
  end: number
  path: DirectorAnimPath | null
  /** 位置关键帧；优先于 path 用于播放插值 */
  keyframes: DirectorAnimKeyframe[]
  /** 播放时角色/相机朝向轨迹切线方向 */
  orientToPath?: boolean
  /** 模型本地前方轴（orientToPath 时使用） */
  pathForwardAxis?: DirectorPathForwardAxis
  /** 时间轴上的骨骼动画片段（可多段、可调长度） */
  skeletonClips?: DirectorSkeletonClipSegment[]
  /** 机位切换轨：播放时按时间激活 cameraSegments 中对应相机（目标机位取景不做变换插值） */
  cameraCut?: boolean
  /** 机位切换区间（cameraCut=true 时使用） */
  cameraSegments?: DirectorCameraCutSegment[]
}

export interface DirectorAnimationState {
  /** 时间轴总时长（秒） */
  duration: number
  loop: boolean
  tracks: DirectorAnimTrack[]
}

export function createDefaultDirectorAnimation(): DirectorAnimationState {
  return {
    duration: 10,
    loop: true,
    tracks: []
  }
}

export function normalizeDirectorAnimPathKind(raw: unknown): DirectorAnimPathKind | null {
  return DIRECTOR_ANIM_PATH_KINDS.includes(raw as DirectorAnimPathKind)
    ? (raw as DirectorAnimPathKind)
    : null
}

function normalizeDirectorAnimPathHandle(raw: unknown): DirectorAnimPathHandle | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const inn = readVec3(o.in, { x: 0, y: 0, z: 0 })
  const out = readVec3(o.out, { x: 0, y: 0, z: 0 })
  if (
    !Number.isFinite(inn.x) ||
    !Number.isFinite(inn.y) ||
    !Number.isFinite(inn.z) ||
    !Number.isFinite(out.x) ||
    !Number.isFinite(out.y) ||
    !Number.isFinite(out.z)
  ) {
    return null
  }
  return { in: inn, out }
}

function normalizeDirectorAnimPath(raw: unknown): DirectorAnimPath | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const kind = normalizeDirectorAnimPathKind(o.kind)
  if (!kind) return null
  const points = Array.isArray(o.points)
    ? o.points
        .map((p) => readVec3(p, { x: 0, y: 0, z: 0 }))
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))
    : []
  if (points.length < 2) return null
  const handlesRaw = Array.isArray(o.handles)
    ? o.handles.map((h) => normalizeDirectorAnimPathHandle(h))
    : null
  const handles =
    handlesRaw &&
    handlesRaw.length === points.length &&
    handlesRaw.every((h): h is DirectorAnimPathHandle => h != null)
      ? handlesRaw
      : undefined
  return {
    kind,
    points,
    closed: o.closed === true || kind === 'circle' || kind === 'rect',
    ...(handles ? { handles } : {})
  }
}

function normalizeDirectorAnimKeyframe(raw: unknown): DirectorAnimKeyframe | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || !o.id.trim()) return null
  if (typeof o.time !== 'number' || !Number.isFinite(o.time)) return null
  const easing =
    typeof o.easing === 'string' ? normalizeDirectorKeyframeEasing(o.easing) : undefined
  const fov =
    typeof o.fov === 'number' && Number.isFinite(o.fov)
      ? Math.min(140, Math.max(5, o.fov))
      : undefined
  return {
    id: o.id.trim(),
    time: Math.max(0, o.time),
    position: readVec3(o.position, { x: 0, y: 0, z: 0 }),
    rotation: o.rotation != null ? readVec3(o.rotation, { x: 0, y: 0, z: 0 }) : undefined,
    scale: o.scale != null ? readVec3(o.scale, { x: 1, y: 1, z: 1 }) : undefined,
    ...(easing && easing !== 'linear' ? { easing } : {}),
    ...(fov != null ? { fov } : {})
  }
}

function normalizeDirectorSkeletonClipSegment(raw: unknown): DirectorSkeletonClipSegment | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || !o.id.trim()) return null
  const clip = typeof o.clip === 'string' ? o.clip.trim() : ''
  if (!clip) return null
  const start = typeof o.start === 'number' && Number.isFinite(o.start) ? Math.max(0, o.start) : 0
  const end =
    typeof o.end === 'number' && Number.isFinite(o.end) ? Math.max(start + 0.1, o.end) : start + 1
  const assetId = typeof o.assetId === 'string' ? o.assetId.trim() : ''
  const speed =
    typeof o.speed === 'number' && Number.isFinite(o.speed) && o.speed > 0 ? o.speed : undefined
  const crossFadeSec =
    typeof o.crossFadeSec === 'number' && Number.isFinite(o.crossFadeSec) && o.crossFadeSec >= 0
      ? Math.min(2, o.crossFadeSec)
      : undefined
  return {
    id: o.id.trim(),
    clip,
    start,
    end,
    ...(assetId ? { assetId } : {}),
    ...(speed != null ? { speed } : {}),
    ...(o.loop === false ? { loop: false } : {}),
    ...(crossFadeSec != null ? { crossFadeSec } : {})
  }
}

function normalizeDirectorCameraCutSegment(raw: unknown): DirectorCameraCutSegment | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || !o.id.trim() || typeof o.cameraId !== 'string') return null
  const start = typeof o.start === 'number' && Number.isFinite(o.start) ? Math.max(0, o.start) : 0
  const end =
    typeof o.end === 'number' && Number.isFinite(o.end) ? Math.max(start + 0.05, o.end) : start + 1
  const blendInSec =
    typeof o.blendInSec === 'number' && Number.isFinite(o.blendInSec) && o.blendInSec > 0
      ? Math.min(10, o.blendInSec)
      : undefined
  const blendCurve =
    typeof o.blendCurve === 'string' ? normalizeDirectorKeyframeEasing(o.blendCurve) : undefined
  return {
    id: o.id.trim(),
    cameraId: o.cameraId,
    start,
    end,
    ...(blendInSec != null ? { blendInSec } : {}),
    ...(blendCurve ? { blendCurve } : {})
  }
}

function normalizeDirectorAnimTrack(raw: unknown): DirectorAnimTrack | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || typeof o.targetId !== 'string') return null
  const targetKind = o.targetKind === 'camera' || o.targetKind === 'object' ? o.targetKind : null
  if (!targetKind) return null
  const start = typeof o.start === 'number' && Number.isFinite(o.start) ? Math.max(0, o.start) : 0
  const end =
    typeof o.end === 'number' && Number.isFinite(o.end) ? Math.max(start + 0.1, o.end) : start + 5
  const path = normalizeDirectorAnimPath(o.path)
  let keyframes = Array.isArray(o.keyframes)
    ? o.keyframes
        .map((kf) => normalizeDirectorAnimKeyframe(kf))
        .filter((kf): kf is DirectorAnimKeyframe => !!kf)
        .sort((a, b) => a.time - b.time)
    : []
  // 旧数据仅有 path：用路径端点生成起止关键帧，便于播放与编辑
  if (keyframes.length < 2 && path && path.points.length >= 2) {
    keyframes = [
      {
        id: `kf:${o.id}:0`,
        time: start,
        position: { ...path.points[0] }
      },
      {
        id: `kf:${o.id}:1`,
        time: end,
        position: { ...path.points[path.points.length - 1] }
      }
    ]
  }

  const skeletonClips = Array.isArray(o.skeletonClips)
    ? o.skeletonClips
        .map((item) => normalizeDirectorSkeletonClipSegment(item))
        .filter((item): item is DirectorSkeletonClipSegment => !!item)
        .sort((a, b) => a.start - b.start)
    : []

  const cameraCut = o.cameraCut === true
  const cameraSegments = Array.isArray(o.cameraSegments)
    ? o.cameraSegments
        .map((item) => normalizeDirectorCameraCutSegment(item))
        .filter((item): item is DirectorCameraCutSegment => !!item)
        .sort((a, b) => a.start - b.start)
    : []

  return {
    id: o.id,
    name: typeof o.name === 'string' && o.name.trim() ? o.name.trim() : 'Track',
    targetKind,
    targetId: o.targetId,
    start,
    end,
    path,
    keyframes,
    orientToPath: o.orientToPath === true,
    pathForwardAxis: normalizeDirectorPathForwardAxis(
      o.pathForwardAxis,
      targetKind === 'camera' ? '-z' : DEFAULT_PATH_FORWARD_AXIS
    ),
    ...(skeletonClips.length ? { skeletonClips } : {}),
    ...(cameraCut ? { cameraCut: true } : {}),
    ...(cameraSegments.length ? { cameraSegments } : {})
  }
}

/** 轨迹是否具备可播放内容（关帧 / 路径 / 骨骼 clip） */
export function directorAnimTrackHasContent(track: DirectorAnimTrack): boolean {
  if ((track.keyframes?.length ?? 0) >= 1) return true
  if (track.path && track.path.points.length >= 2) return true
  if ((track.skeletonClips?.length ?? 0) > 0) return true
  if ((track.cameraSegments?.length ?? 0) > 0) return true
  return false
}

/** 轨上有效的机位切换区间列表（已按 start 排序）；缺 cameraSegments 则空 */
export function directorTrackCameraCutSegments(
  track: Pick<DirectorAnimTrack, 'cameraSegments'>
): DirectorCameraCutSegment[] {
  if (!track.cameraSegments?.length) return []
  return [...track.cameraSegments].sort((a, b) => a.start - b.start)
}

/** 轨上有效的骨骼片段列表（已按 start 排序）；缺 skeletonClips 则空 */
export function directorTrackSkeletonClips(
  track: Pick<DirectorAnimTrack, 'skeletonClips'>
): DirectorSkeletonClipSegment[] {
  if (!track.skeletonClips?.length) return []
  return [...track.skeletonClips].sort((a, b) => a.start - b.start)
}

export function readDirectorAnimation(raw: unknown): DirectorAnimationState {
  const base = createDefaultDirectorAnimation()
  if (!raw || typeof raw !== 'object') return base
  const o = raw as Record<string, unknown>
  const duration =
    typeof o.duration === 'number' && Number.isFinite(o.duration) && o.duration > 0
      ? o.duration
      : base.duration
  return {
    duration,
    loop: o.loop !== false,
    tracks: Array.isArray(o.tracks)
      ? o.tracks
          .map((track) => normalizeDirectorAnimTrack(track))
          .filter((track): track is DirectorAnimTrack => !!track)
      : []
  }
}

export const DEFAULT_GRID_DENSITY = 8
export const MIN_GRID_DENSITY = 1
export const MAX_GRID_DENSITY = 16
export const DEFAULT_GRID_OFFSET_Y = -0.8
export const DEFAULT_GRID_OPACITY = 0.2
export const DEFAULT_GRID_VISIBLE = true
/** 密度换算基准：密度 8 = 1 单位单元格（与 Unity Scene 默认网格一致） */
const GRID_CELL_REFERENCE = 8

export function clampGridDensity(density: number): number {
  if (!Number.isFinite(density)) return DEFAULT_GRID_DENSITY
  return Math.min(MAX_GRID_DENSITY, Math.max(MIN_GRID_DENSITY, Math.round(density)))
}

export function clampGridOpacity(opacity: number): number {
  if (!Number.isFinite(opacity)) return DEFAULT_GRID_OPACITY
  return Math.min(1, Math.max(0, opacity))
}

export function gridDensityToCellSize(density: number): number {
  return GRID_CELL_REFERENCE / clampGridDensity(density)
}

export function gridCellSizeToDensity(cellSize: number): number {
  if (!Number.isFinite(cellSize) || cellSize <= 0) return DEFAULT_GRID_DENSITY
  return clampGridDensity(Math.round(GRID_CELL_REFERENCE / cellSize))
}

export interface DirectorViewerState {
  position: StageVec3
  /** Three.js Euler XYZ（弧度），相机本地前方为 -Z。 */
  rotation?: StageVec3
  scale?: StageVec3
  /** 导演环视使用的注视点，独立于机位 rotation。 */
  target: StageVec3
  /** 透视视场角（度） */
  fov?: number
  /** 全画幅等效焦段（mm），与 fov 双向联动 */
  focalLengthMm?: number
  /** 希区柯克变焦锁定（Dolly Zoom）：调焦段/FOV 时自动反向推拉机身保持 target 取景大小 */
  dollyZoomLock?: boolean
  /** 景深对焦距离（米），缺省取 position 到 target 的距离 */
  focusDistance?: number
  /** 光圈 f-stop（1.4 ~ 16，越小虚化越强），缺省关闭景深虚化 */
  aperture?: number
  /** 手持呼吸感微抖动参数 */
  handheldShake?: DirectorHandheldShake
  /** Unity Cinemachine 虚拟相机参数（Body 跟拍 / Aim 构图锁定 / Group / 6DoF Noise / Impulse 震屏） */
  cinemachine?: DirectorCinemachineConfig
}

export const DEFAULT_DIRECTOR_CAMERA_FOV = 50

/** Three.js 相机本地前方 (-Z) 经 XYZ 欧拉旋转后的世界方向。 */
export function directorViewerForwardFromRotation(rotation: StageVec3): StageVec3 {
  const cx = Math.cos(rotation.x)
  const sx = Math.sin(rotation.x)
  const cy = Math.cos(rotation.y)
  const sy = Math.sin(rotation.y)
  return {
    x: -sy * cx,
    y: sx,
    z: -cx * cy
  }
}

export function directorViewerRotationFromLook(position: StageVec3, target: StageVec3): StageVec3 {
  const dx = target.x - position.x
  const dy = target.y - position.y
  const dz = target.z - position.z
  const len = Math.hypot(dx, dy, dz)
  if (len < 1e-8) return { x: 0, y: 0, z: 0 }
  const nx = dx / len
  const ny = dy / len
  const nz = dz / len
  return {
    x: Math.asin(Math.max(-1, Math.min(1, ny))),
    y: Math.atan2(-nx, -nz),
    z: 0
  }
}

export function createDefaultDirectorViewer(): DirectorViewerState {
  const position = { x: 0, y: 2.2, z: 10 }
  const target = { x: 0, y: 1.2, z: 0 }
  return {
    position,
    rotation: directorViewerRotationFromLook(position, target),
    scale: { x: 1, y: 1, z: 1 },
    target,
    fov: DEFAULT_DIRECTOR_CAMERA_FOV
  }
}

export function createDefaultDirectorCamera(
  id: string = DIRECTOR_CAMERA_HIERARCHY_ID,
  name = 'Camera 1'
): DirectorCameraState {
  return {
    id,
    name,
    visible: true,
    locked: false,
    viewer: createDefaultDirectorViewer()
  }
}

export function createDefaultDirectorStage(): DirectorStageState {
  const camera = createDefaultDirectorCamera()
  return {
    linkedPanoramaAssetId: null,
    transformMode: 'translate',
    selectedObjectId: null,
    cameras: [camera],
    cameraGroups: [],
    activeCameraId: camera.id,
    gridVisible: DEFAULT_GRID_VISIBLE,
    gridOpacity: DEFAULT_GRID_OPACITY,
    gridOffsetY: DEFAULT_GRID_OFFSET_Y,
    gridDensity: DEFAULT_GRID_DENSITY,
    cameraShots: [],
    cameraVideos: [],
    aspectRatio: 'auto',
    compositionGuide: 'none',
    capturePass: 'rgb',
    shadowCatcherEnabled: true,
    shadowCatcherOpacity: 0.35,
    fogEnabled: false,
    fogDensity: 0.018,
    world: createDefaultDirectorSceneWorld(),
    skyColor: DEFAULT_DIRECTOR_SKY_COLOR,
    panoramaVisible: true,
    panoramaYaw: 0,
    panoramaRadius: DEFAULT_DIRECTOR_PANORAMA_RADIUS,
    animation: createDefaultDirectorAnimation(),
    objects: []
  }
}

function normalizeDirectorCamera(raw: unknown, index: number): DirectorCameraState | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const id =
    typeof o.id === 'string' && o.id.trim()
      ? o.id.trim()
      : index === 0
        ? DIRECTOR_CAMERA_HIERARCHY_ID
        : `camera:${index + 1}`
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : `Camera ${index + 1}`
  return {
    id,
    name,
    ...(typeof o.parentId === 'string' && o.parentId.trim() ? { parentId: o.parentId.trim() } : {}),
    visible: o.visible === false ? false : true,
    locked: o.locked === true,
    viewer: readDirectorViewer(o.viewer)
  }
}

function normalizeDirectorCameraGroup(raw: unknown): DirectorCameraGroup | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim() : ''
  if (!id) return null
  return {
    id,
    name: typeof o.name === 'string' && o.name.trim() ? o.name.trim() : '机位组',
    ...(typeof o.parentId === 'string' && o.parentId.trim() ? { parentId: o.parentId.trim() } : {})
  }
}

/** 从 cameras[] 解析机位列表与活动 id；缺省则默认单机位 */
export function resolveDirectorCameras(stage: { cameras?: unknown; activeCameraId?: unknown }): {
  cameras: DirectorCameraState[]
  activeCameraId: string
} {
  const fromArray = Array.isArray(stage.cameras)
    ? stage.cameras
        .map((item, index) => normalizeDirectorCamera(item, index))
        .filter((item): item is DirectorCameraState => !!item)
    : []
  const cameras = fromArray.length > 0 ? fromArray : [createDefaultDirectorCamera()]
  const activeCameraId =
    typeof stage.activeCameraId === 'string' && cameras.some((c) => c.id === stage.activeCameraId)
      ? stage.activeCameraId
      : cameras[0].id
  return { cameras, activeCameraId }
}

export function getActiveDirectorCamera(stage: DirectorStageState): DirectorCameraState {
  const { cameras, activeCameraId } = resolveDirectorCameras(stage)
  return cameras.find((c) => c.id === activeCameraId) ?? cameras[0]
}

export function readDirectorStage(gen?: Record<string, unknown>): DirectorStageState {
  const base = createDefaultDirectorStage()
  const raw = gen?.stage
  if (!raw || typeof raw !== 'object') return base
  const s = raw as Record<string, unknown>
  const objects = Array.isArray(s.objects)
    ? s.objects.map((o) => normalizeStageObject(o)).filter((o): o is StageObjectState => !!o)
    : []
  const { cameras, activeCameraId } = resolveDirectorCameras(s)
  return {
    linkedPanoramaAssetId:
      typeof s.linkedPanoramaAssetId === 'string'
        ? s.linkedPanoramaAssetId
        : s.linkedPanoramaAssetId === null
          ? null
          : base.linkedPanoramaAssetId,
    transformMode:
      s.transformMode === 'rotate' || s.transformMode === 'scale' ? s.transformMode : 'translate',
    selectedObjectId: typeof s.selectedObjectId === 'string' ? s.selectedObjectId : null,
    cameras,
    activeCameraId,
    cameraGroups: Array.isArray(s.cameraGroups)
      ? s.cameraGroups
          .map((g) => normalizeDirectorCameraGroup(g))
          .filter((g): g is DirectorCameraGroup => !!g)
      : [],
    gridVisible: s.gridVisible === false ? false : true,
    gridOpacity:
      typeof s.gridOpacity === 'number' ? clampGridOpacity(s.gridOpacity) : base.gridOpacity,
    gridOffsetY: typeof s.gridOffsetY === 'number' ? s.gridOffsetY : base.gridOffsetY,
    gridDensity:
      typeof s.gridDensity === 'number'
        ? clampGridDensity(s.gridDensity)
        : typeof s.gridCellSize === 'number'
          ? gridCellSizeToDensity(s.gridCellSize)
          : base.gridDensity,
    cameraShots: Array.isArray(s.cameraShots)
      ? s.cameraShots
          .map((shot) => normalizeCameraShot(shot))
          .filter((shot): shot is DirectorCameraShot => !!shot)
      : [],
    cameraVideos: Array.isArray(s.cameraVideos)
      ? s.cameraVideos
          .map((video) => normalizeCameraVideo(video))
          .filter((video): video is DirectorCameraVideo => !!video)
      : [],
    aspectRatio: normalizeDirectorAspectRatio(s.aspectRatio),
    compositionGuide: normalizeDirectorCompositionGuide(s.compositionGuide),
    capturePass: normalizeDirectorCapturePass(s.capturePass),
    shadowCatcherEnabled: s.shadowCatcherEnabled === false ? false : true,
    shadowCatcherOpacity:
      typeof s.shadowCatcherOpacity === 'number' && Number.isFinite(s.shadowCatcherOpacity)
        ? Math.min(1, Math.max(0, s.shadowCatcherOpacity))
        : 0.35,
    fogEnabled: s.fogEnabled === true,
    fogDensity:
      typeof s.fogDensity === 'number' && Number.isFinite(s.fogDensity)
        ? Math.min(0.25, Math.max(0.001, s.fogDensity))
        : 0.018,
    ...(typeof s.fogColor === 'string' &&
    /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s.fogColor.trim())
      ? { fogColor: s.fogColor.trim() }
      : {}),
    ...(typeof s.lightingPreset === 'string' && s.lightingPreset.trim()
      ? { lightingPreset: s.lightingPreset.trim() as DirectorLightingPresetId }
      : {}),
    world: readDirectorSceneWorld(s.world),
    skyColor: normalizeDirectorSkyColor(s.skyColor),
    panoramaVisible: s.panoramaVisible === false ? false : true,
    panoramaYaw:
      typeof s.panoramaYaw === 'number' && Number.isFinite(s.panoramaYaw) ? s.panoramaYaw : 0,
    panoramaRadius: clampDirectorPanoramaRadius(
      typeof s.panoramaRadius === 'number' ? s.panoramaRadius : DEFAULT_DIRECTOR_PANORAMA_RADIUS
    ),
    animation: readDirectorAnimation(s.animation),
    ownerProcessingNodeId:
      typeof s.ownerProcessingNodeId === 'string'
        ? s.ownerProcessingNodeId
        : s.ownerProcessingNodeId === null
          ? null
          : base.ownerProcessingNodeId,
    objects
  }
}

function normalizeCameraShot(raw: unknown): DirectorCameraShot | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || !o.id.trim()) return null
  const dataUrl = typeof o.dataUrl === 'string' ? o.dataUrl : ''
  const relativePath =
    typeof o.relativePath === 'string' && o.relativePath.trim() ? o.relativePath.trim() : undefined
  if (!dataUrl && !relativePath) return null
  const pass = typeof o.pass === 'string' ? normalizeDirectorCapturePass(o.pass) : undefined
  const cameraId =
    typeof o.cameraId === 'string' && o.cameraId.trim() ? o.cameraId.trim() : undefined
  const cameraName =
    typeof o.cameraName === 'string' && o.cameraName.trim() ? o.cameraName.trim() : undefined
  const label = typeof o.label === 'string' && o.label.trim() ? o.label.trim() : undefined
  const frameRole = o.frameRole === 'first' || o.frameRole === 'last' ? o.frameRole : undefined
  return {
    id: o.id.trim(),
    dataUrl,
    createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date().toISOString(),
    ...(relativePath ? { relativePath } : {}),
    ...(pass && pass !== 'rgb' ? { pass } : {}),
    ...(cameraId ? { cameraId } : {}),
    ...(cameraName ? { cameraName } : {}),
    ...(label ? { label } : {}),
    ...(frameRole ? { frameRole } : {})
  }
}

function normalizeCameraVideo(raw: unknown): DirectorCameraVideo | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || !o.id.trim()) return null
  const dataUrl = typeof o.dataUrl === 'string' && o.dataUrl.trim() ? o.dataUrl : undefined
  const relativePath =
    typeof o.relativePath === 'string' && o.relativePath.trim() ? o.relativePath.trim() : undefined
  if (!dataUrl && !relativePath) return null
  const pass = typeof o.pass === 'string' ? normalizeDirectorCapturePass(o.pass) : undefined
  const cameraId =
    typeof o.cameraId === 'string' && o.cameraId.trim() ? o.cameraId.trim() : undefined
  const cameraName =
    typeof o.cameraName === 'string' && o.cameraName.trim() ? o.cameraName.trim() : undefined
  const label = typeof o.label === 'string' && o.label.trim() ? o.label.trim() : undefined
  return {
    id: o.id.trim(),
    createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date().toISOString(),
    ...(dataUrl ? { dataUrl } : {}),
    ...(relativePath ? { relativePath } : {}),
    ...(pass && pass !== 'rgb' ? { pass } : {}),
    ...(cameraId ? { cameraId } : {}),
    ...(cameraName ? { cameraName } : {}),
    ...(label ? { label } : {})
  }
}

function readDirectorViewer(raw: unknown): DirectorViewerState {
  const base = createDefaultDirectorViewer()
  if (!raw || typeof raw !== 'object') return base
  const v = raw as Record<string, unknown>
  const position = readVec3(v.position, base.position)
  const target = readVec3(v.target, base.target)
  const hasRotation = !!v.rotation && typeof v.rotation === 'object'
  const rotation = hasRotation
    ? readVec3(v.rotation, base.rotation ?? { x: 0, y: 0, z: 0 })
    : directorViewerRotationFromLook(position, target)
  const fov = typeof v.fov === 'number' && Number.isFinite(v.fov) ? v.fov : base.fov
  const focalLengthMm =
    typeof v.focalLengthMm === 'number' && Number.isFinite(v.focalLengthMm)
      ? Math.min(300, Math.max(8, v.focalLengthMm))
      : undefined
  const focusDistance =
    typeof v.focusDistance === 'number' && Number.isFinite(v.focusDistance) && v.focusDistance > 0
      ? Math.min(500, Math.max(0.1, v.focusDistance))
      : undefined
  const aperture =
    typeof v.aperture === 'number' && Number.isFinite(v.aperture) && v.aperture > 0
      ? Math.min(32, Math.max(1.0, v.aperture))
      : undefined
  const handheldShake = normalizeDirectorHandheldShake(v.handheldShake)
  const cinemachine = normalizeDirectorCinemachineConfig(v.cinemachine)
  return {
    position,
    rotation,
    scale: readVec3(v.scale, base.scale ?? { x: 1, y: 1, z: 1 }),
    target,
    fov,
    ...(focalLengthMm != null ? { focalLengthMm } : {}),
    ...(v.dollyZoomLock === true ? { dollyZoomLock: true } : {}),
    ...(focusDistance != null ? { focusDistance } : {}),
    ...(aperture != null ? { aperture } : {}),
    ...(handheldShake ? { handheldShake } : {}),
    ...(cinemachine ? { cinemachine } : {})
  }
}

function readVec3(v: unknown, fallback: StageVec3): StageVec3 {
  if (!v || typeof v !== 'object') return fallback
  const o = v as Record<string, unknown>
  return {
    x: typeof o.x === 'number' ? o.x : fallback.x,
    y: typeof o.y === 'number' ? o.y : fallback.y,
    z: typeof o.z === 'number' ? o.z : fallback.z
  }
}

function normalizeStageObject(raw: unknown): StageObjectState | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || typeof o.name !== 'string') return null
  const kind = o.kind as StageObjectKind
  if (
    kind !== 'character' &&
    kind !== 'prop' &&
    kind !== 'model' &&
    kind !== 'primitive' &&
    kind !== 'empty' &&
    kind !== 'light'
  ) {
    return null
  }
  const parentId = typeof o.parentId === 'string' && o.parentId.trim() ? o.parentId : null
  const mannequinPreset =
    typeof o.mannequinPreset === 'string' && STAGE_MANNEQUIN_PRESET_SET.has(o.mannequinPreset)
      ? (o.mannequinPreset as StageMannequinPreset)
      : undefined
  return {
    id: o.id,
    name: o.name,
    kind,
    // 白名单必须覆盖全部 StagePrimitive：遗漏的值会被丢成 undefined，
    // 重建网格时退化为 prop 占位方块（历史 bug：cone/arch 等重开后全变 box）
    primitive:
      typeof o.primitive === 'string' && STAGE_PRIMITIVE_SET.has(o.primitive)
        ? (o.primitive as StagePrimitive)
        : undefined,
    ...(mannequinPreset ? { mannequinPreset } : {}),
    light: kind === 'light' ? normalizeStageLightParams(o.light) : undefined,
    modelAssetId: typeof o.modelAssetId === 'string' ? o.modelAssetId : undefined,
    // Cache 产物不入资产库，丢了这条路径就只能退化成占位方块
    modelRelativePath:
      typeof o.modelRelativePath === 'string' && o.modelRelativePath.trim()
        ? o.modelRelativePath
        : undefined,
    color: typeof o.color === 'string' ? o.color : undefined,
    parentId,
    visible: o.visible === false ? false : true,
    locked: o.locked === true,
    nameVisible: o.nameVisible === false ? false : o.nameVisible === true ? true : kind !== 'empty',
    position: readVec3(o.position, { x: 0, y: 0, z: 0 }),
    rotation: readVec3(o.rotation, { x: 0, y: 0, z: 0 }),
    scale: readVec3(o.scale, { x: 1, y: 1, z: 1 }),
    bonePose: readBonePose(o.bonePose),
    // 丢了这份覆盖不只是贴图消失：舞台指纹会与落盘内容永久错配，触发反复重建网格
    materialTextures: readMaterialTextures(o.materialTextures),
    posePresets: readPosePresets(o.posePresets),
    ikChains: readIkChains(o.ikChains)
  }
}

function readMaterialTextures(
  raw: unknown
): Record<string, StageMaterialTextureOverrides> | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const out: Record<string, StageMaterialTextureOverrides> = {}
  for (const [materialKey, value] of Object.entries(raw as Record<string, unknown>)) {
    const key = materialKey.trim()
    if (!key || !value || typeof value !== 'object') continue
    const source = value as Record<string, unknown>
    const entry: StageMaterialTextureOverrides = {}
    for (const slot of STAGE_TEXTURE_SLOTS) {
      const slotValue = source[slot]
      if (slotValue === null) {
        entry[slot] = null
        continue
      }
      if (typeof slotValue !== 'string') continue
      const path = slotValue.trim()
      if (path) entry[slot] = path
    }
    if (Object.keys(entry).length > 0) out[key] = entry
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function readBonePose(raw: unknown): Record<string, StageVec3> | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const out: Record<string, StageVec3> = {}
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    const key = name.trim()
    if (!key || !value || typeof value !== 'object') continue
    const v = value as Record<string, unknown>
    const x = typeof v.x === 'number' && Number.isFinite(v.x) ? v.x : 0
    const y = typeof v.y === 'number' && Number.isFinite(v.y) ? v.y : 0
    const z = typeof v.z === 'number' && Number.isFinite(v.z) ? v.z : 0
    if (x === 0 && y === 0 && z === 0) continue
    out[key] = { x, y, z }
  }
  return Object.keys(out).length ? out : undefined
}

function readPosePresets(raw: unknown): DirectorPosePreset[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: DirectorPosePreset[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const o = item as Record<string, unknown>
    const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim() : ''
    const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : ''
    if (!id || !name) continue
    const bones = readBonePose(o.bones) ?? {}
    out.push({ id, name, bones })
  }
  return out.length ? out : undefined
}

const IK_CHAIN_SLOT_IDS = new Set<DirectorIkChainSlotId>(['slot1', 'slot2', 'slot3', 'slot4'])

function readIkChains(raw: unknown): DirectorIkChainSpec[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: DirectorIkChainSpec[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const o = item as Record<string, unknown>
    const id = typeof o.id === 'string' ? o.id.trim() : ''
    if (!IK_CHAIN_SLOT_IDS.has(id as DirectorIkChainSlotId) || seen.has(id)) continue
    const effector = typeof o.effector === 'string' ? o.effector.trim() : ''
    if (!effector) continue
    let links: string[] | undefined
    if (Array.isArray(o.links)) {
      links = o.links.map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean)
      if (!links.length) links = undefined
    }
    seen.add(id)
    out.push({ id: id as DirectorIkChainSlotId, effector, links })
  }
  return out.length ? out : undefined
}

/** 剧本资产：新建为节点图编辑；导入 txt 为引用文件（记事本） */
export function isScreenplayAsset(type: AssetType | string): boolean {
  return normalizeAssetType(type) === 'screenplay'
}

/** 新建资产未显式命名时的默认显示名（随 language；默认 zh-CN） */
export function defaultAssetName(type: AssetType, language?: string | null): string {
  const en = isEnglishLanguage(language)
  const label = assetTypeLabel(type, language)
  switch (type) {
    case 'screenplay':
      return en ? 'New Screenplay' : '新建剧本'
    case 'gameSystem':
      return en ? 'New Game System Plan' : '新建游戏系统策划案'
    case 'gamePlay':
      return en ? 'New Playable HTML' : '新建可玩 HTML'
    case 'canvas':
      return en ? 'New Series' : '新建剧集'
    case 'world':
      return en ? 'New World Elements' : '新建世界元素'
    case 'beat':
      return en ? 'New Beat Units' : '新建场'
    case 'motion':
      return en ? DEFAULT_DIRECTOR_DECK_NAME : DEFAULT_DIRECTOR_DECK_NAME_ZH
    case 'subgraph':
      return en ? 'New Host Asset' : '新建宿主资产'
    default:
      return en ? (label ? `New ${label}` : 'New Asset') : label ? `新建${label}` : '新建资产'
  }
}

/** If baseName is taken, append an incrementing number (e.g. New Panorama → New Panorama 2) */
export function resolveUniqueAssetName(baseName: string, existingNames: readonly string[]): string {
  const taken = new Set(existingNames.map((n) => n.trim()).filter(Boolean))
  const base = baseName.trim() || 'Untitled'
  if (!taken.has(base)) return base

  const numbered = base.match(/^(.*?)(\s+)(\d+)$/)
  const stem = numbered ? numbered[1].trimEnd() : base

  let maxNum = taken.has(stem) ? 1 : 0
  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^${escaped}(?:\\s+(\\d+))?$`)

  for (const name of taken) {
    const m = name.match(re)
    if (!m) continue
    const n = m[1] ? Number.parseInt(m[1], 10) : 1
    if (Number.isFinite(n)) maxNum = Math.max(maxNum, n)
  }

  return `${stem} ${maxNum + 1}`
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'zh-CN',
  theme: 'dark',
  defaultProjectPath: '',
  editor: {
    autoSaveEnabled: false,
    autoSaveIntervalSec: 30,
    chatSuggestionsEnabled: true,
    canvasVfxEnabled: true,
    weatherSystemEnabled: true,
    weatherSfxEnabled: true,
    weatherBgmEnabled: true,
    canvasPalette: 'classic',
    stage: { ...STAGE_CONTROL_DEFAULTS }
  },
  models: createEmptyModelsSettings(),
  search: createEmptySearchSettings(),
  objectStorage: createEmptyObjectStorageSettings(),
  seedance: {
    endpoint: '',
    apiKey: '',
    model: 'seedance-1.0',
    useMock: false
  },
  llm: {
    endpoint: '',
    apiKey: '',
    model: 'gpt-4o-mini'
  },
  yolo: {
    enabled: true,
    backend: 'cpu',
    modelDir: '',
    confThreshold: 0.25,
    iouThreshold: 0.45
  },
  whisper: {
    enabled: true,
    preferLocal: false,
    defaultModelId: '',
    language: ''
  },
  blenderMcp: createDefaultBlenderMcpSettings(),
  externalMcp: [createBuiltinReaMcpServer(true)],
  skillMarket: { source: '' },
  gameOneSentenceAutoRun: false
}

/** Blender 工具面默认值：addon.py 的默认监听地址 */
export function createDefaultBlenderMcpSettings(): BlenderMcpSettings {
  return {
    enabled: true,
    serverHost: BLENDER_ADDON_DEFAULT_HOST,
    serverPort: BLENDER_ADDON_DEFAULT_PORT,
    safeMode: false,
    addonType: 'community'
  }
}

/**
 * 兜底任意输入为合法 BlenderMcpSettings：未知字段忽略、范围越界回退默认。
 * 老版本 settings.json 缺 blenderMcp 段时调用，保证写入磁盘前结构完整；
 * 旧版本写入的 command / args / bridgePort 已被移除，这里按未知字段丢弃。
 */
export function normalizeBlenderMcpSettings(raw: unknown): BlenderMcpSettings {
  const defaults = createDefaultBlenderMcpSettings()
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const serverHost =
    typeof obj.serverHost === 'string' && obj.serverHost.trim()
      ? obj.serverHost.trim()
      : defaults.serverHost
  let serverPort = defaults.serverPort
  if (typeof obj.serverPort === 'number' && Number.isFinite(obj.serverPort)) {
    const n = Math.trunc(obj.serverPort)
    if (n >= 1 && n <= 65535) serverPort = n
  }
  // 词法护栏已解除：一律关闭，忽略历史 settings 里的 true
  const safeMode = false
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : defaults.enabled
  const addonType: BlenderAddonType = obj.addonType === 'official' ? 'official' : 'community'
  return { enabled, serverHost, serverPort, safeMode, addonType }
}
