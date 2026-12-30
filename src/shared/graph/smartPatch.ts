import { blankBuild, parseBuild } from '../gameAssets/build/kernel'
import { buildPatch } from '../gameAssets/build/node'
import { blankNumerical, parseNumerical } from '../gameAssets/simulation/numeric'
import { numericalPatch } from '../gameAssets/simulation/node'
import {
  applyComicLayoutTemplate,
  COMIC_LAYOUT_TEMPLATES,
  createComicPage,
  normalizeComicPage,
  parseComicPage,
  serializeComicPage
} from './comicPage'
import { EMOTION_GRID, emotionPadToNodePatch, normalizeEmotionPad } from './emotionPad'
import {
  emptyFilmStoryboard,
  FILM_CAST_SCHEMA,
  parseFilmCast,
  parseFilmStoryboard,
  stringifyFilmCast,
  stringifyFilmStoryboard
} from './film/storyboard'
import { iconPackToNodePatch, normalizeIconPackState } from './iconPack'
import { IMAGE_ALIGN_SIZE_PRESETS, imageAlignToNodePatch, normalizeImageAlign } from './imageAlign'
import { imageComposeToNodePatch, normalizeImageCompose } from './imageCompose'
import { CROP_ASPECT_PRESETS, imageCropToNodePatch, normalizeImageCrop } from './imageCrop'
import { imageCutoutToNodePatch, normalizeImageCutout } from './imageCutout'
import { imageEraseToNodePatch, normalizeImageErase } from './imageErase'
import { normalizeImageExpand } from './imageExpand'
import {
  GRID_SPLIT_PRESETS,
  imageGridSplitToNodePatch,
  normalizeImageGridSplit
} from './imageGridSplit'
import { imageMatteToNodePatch, normalizeImageMatte } from './imageMatte'
import { imageRedrawToNodePatch, normalizeImageRedraw } from './imageRedraw'
import { imageTransformToNodePatch, normalizeImageTransform } from './imageTransform'
import { imageUpscaleToNodePatch, normalizeImageUpscale, UPSCALE_VARIANTS } from './imageUpscale'
import { introspectNodeInstance, type NodeIntrospectedSchema } from './introspection'
import {
  applyLightingDirection,
  applyLightingPreset,
  LIGHTING_DIRECTIONS,
  LIGHTING_PRESETS,
  lightingSetupToNodePatch,
  normalizeLightingSetup
} from './lightingSetup'
import {
  applyMultiAnglePreset,
  MULTI_ANGLE_PRESETS,
  multiAngleCameraToNodePatch,
  normalizeMultiAngleCamera
} from './multiAngleCamera'
import {
  applyPortraitPreset,
  normalizePortraitRetouch,
  PORTRAIT_PRESETS,
  portraitRetouchToNodePatch
} from './portraitRetouch'
import { normalizePortraitTexture, portraitTextureToNodePatch } from './portraitTexture'
import { resolveNodeType } from './registry'
import { economyModelPatch, parseEconomyModel } from '../gameAssets/economy/node'
import { economyTemplate, templateIds } from '../gameAssets/economy/templates'
import { normalizeStage2dScene, stage2dSceneToNodePatch } from './stage2d'
import { stage2dActionToNodePatch } from './stage2dAction'
import { resolveStage2dActionPreset } from '../gameAssets/stage2dActionPresets'
import {
  autoLayoutMxDocument,
  createMxFromTemplate,
  MX_TEMPLATES,
  normalizeMxDocument,
  parseMxDocumentJson,
  type MxTemplateId
} from '../gameAssets/machinationsV2'
import { createMxWorkbenchPreset, MX_WORKBENCH_PRESETS } from '../gameAssets/gameNumericalWorkbench'
import { NOVEL_GENRE_PROFILES, resolveNovelGenreProfile } from '../gameAssets/novelGenreProfiles'
import type { GraphNode, GraphNodeParams } from './types'

/** 常见中文/口语键名到标准属性名的语义别名映射 */
const SEMANTIC_KEY_ALIASES: Record<string, string> = {
  提示词: 'prompt',
  正向提示词: 'prompt',
  画面描述: 'prompt',
  标题: 'title',
  名称: 'title',
  备注: 'note',
  文本: 'text',
  内容: 'text',
  模型: 'modelId',
  宽高比: 'aspectRatio',
  比例: 'aspectRatio',
  时长: 'durationSec',
  秒数: 'durationSec',
  锁定: 'locked',
  磨皮: 'skinSmoothing',
  肌肤平滑: 'skinSmoothing',
  去瑕疵: 'blemishRemoval',
  祛痘: 'blemishRemoval',
  美白: 'skinWhiten',
  提亮肤色: 'skinWhiten',
  skinBrightening: 'skinWhiten',
  skinbrightening: 'skinWhiten',
  去黑眼圈: 'underEye',
  darkCircles: 'underEye',
  darkcircles: 'underEye',
  去法令纹: 'wrinkles',
  nasolabialFolds: 'wrinkles',
  nasolabialfolds: 'wrinkles',
  瘦脸: 'faceSlim',
  faceSlimming: 'faceSlim',
  faceslimming: 'faceSlim',
  face_slimming: 'faceSlim',
  大眼: 'eyeSize',
  eyeEnlarging: 'eyeSize',
  eyeenlarging: 'eyeSize',
  眼神光: 'catchlight',
  eyeBrightening: 'catchlight',
  eyebrightening: 'catchlight',
  亮眼: 'catchlight',
  眼白提亮: 'eyeWhiten',
  水平角: 'yaw',
  方位角: 'yaw',
  俯仰角: 'pitch',
  镜头距离: 'shotScale',
  距离: 'shotScale',
  distance: 'shotScale',
  景别: 'shotScale',
  亮度: 'brightness',
  轮廓光: 'rimLight',
  主光方向: 'mainDirection',
  对比度: 'contrast',
  颗粒感: 'filmGrain',
  暗角: 'vignette',
  景深: 'bokeh',
  锐度: 'sharpness',
  柔焦: 'softFocus',
  光泽: 'skinGlow',
  情绪强度: 'intensity',
  旋转: 'rotate',
  缩放: 'scale',
  行数: 'rows',
  列数: 'cols',
  容差: 'tolerance',
  柔和度: 'softness',
  羽化: 'feather',
  强度: 'strength',
  // 英文/工具简写别名
  crop: 'imageCrop',
  transform: 'imageTransform',
  compose: 'imageCompose',
  align: 'imageAlign',
  cutout: 'imageCutout',
  matte: 'imageMatte',
  erase: 'imageErase',
  redraw: 'imageRedraw',
  expand: 'imageExpand',
  upscale: 'imageUpscale',
  gridSplit: 'imageGridSplit',
  lighting: 'lightingSetup',
  camera: 'multiAngleCamera',
  multiAngle: 'multiAngleCamera',
  emotion: 'emotionPad',
  portrait: 'portraitRetouch',
  portraitQuality: 'portraitTexture',
  storyboard: 'filmStoryboard',
  cast: 'filmCast',
  comicPageLayout: 'comicPage',
  readingOrder: 'readingDirection',
  reading_order: 'readingDirection',
  characters: 'entries',
  styleNote: 'style',
  style_note: 'style',
  outfit: 'description',
  appearance: 'description',
  adVariants: 'adVariantMatrix',
  html: 'gamePlayHtml',
  svg: 'svgText',
  code: 'scriptCode',
  economyDiagram: 'gameEconomyDiagramJson',
  machinationsDiagram: 'gameEconomyDiagramJson',
  machinations: 'gameEconomyDiagramJson',
  diagramJson: 'gameEconomyDiagramJson',
  diagram: 'gameEconomyDiagramJson',
  economyPreset: 'gameEconomyPreset',
  genre: 'novelGenre',
  流派: 'novelGenre', // cjk-ok
  题材: 'novelGenre', // cjk-ok
  小说流派: 'novelGenre', // cjk-ok
  novelMode: 'novelNodeMode',
  小说模式: 'novelNodeMode', // cjk-ok
  currentChapter: 'novelCurrentChapter',
  当前章: 'novelCurrentChapter', // cjk-ok
  当前章节: 'novelCurrentChapter', // cjk-ok
  totalChapters: 'novelTotalChapters',
  总章数: 'novelTotalChapters', // cjk-ok
  总章节: 'novelTotalChapters', // cjk-ok
  targetWords: 'novelTargetWords',
  单章字数: 'novelTargetWords', // cjk-ok
  目标字数: 'novelTargetWords', // cjk-ok
  worldBible: 'novelWorldBible',
  世界观: 'novelWorldBible', // cjk-ok
  世界观宪法: 'novelWorldBible', // cjk-ok
  stateLedger: 'novelStateLedger',
  状态台账: 'novelStateLedger', // cjk-ok
  rollingSummary: 'novelRollingSummary',
  前情提要: 'novelRollingSummary', // cjk-ok
  滚动摘要: 'novelRollingSummary', // cjk-ok
  autoAdvanceChapter: 'novelAutoAdvanceChapter',
  characterRoster: 'novelCharacterRosterJson',
  人物名录: 'novelCharacterRosterJson', // cjk-ok
  foreshadowing: 'novelForeshadowingJson',
  伏笔账本: 'novelForeshadowingJson', // cjk-ok
  chapterHistory: 'novelChapterHistoryJson',
  章节历史: 'novelChapterHistoryJson', // cjk-ok
  customStages: 'novelCustomStagesText',
  customStagesText: 'novelCustomStagesText',
  customAxisProtagonist: 'novelCustomAxisProtagonist',
  customAxisAntagonist: 'novelCustomAxisAntagonist',
  customUnlockTerm: 'novelCustomUnlockTerm',
  previzVideoRef: 'filmRenderPrevizVideoRef',
  previz_video_ref: 'filmRenderPrevizVideoRef',
  usePrevizVideo: 'filmRenderPrevizVideoRef',
  use_previz_video: 'filmRenderPrevizVideoRef',
  usePrevizVideoRef: 'filmRenderPrevizVideoRef',
  参考白模视频: 'filmRenderPrevizVideoRef',
  白模视频参考: 'filmRenderPrevizVideoRef',
  参考3d白模视频: 'filmRenderPrevizVideoRef',
  参考3D白模视频: 'filmRenderPrevizVideoRef',
  '3d白模视频参考': 'filmRenderPrevizVideoRef',
  '3D白模视频参考': 'filmRenderPrevizVideoRef',
  previzEngine: 'filmRenderPrevizEngine',
  previz_engine: 'filmRenderPrevizEngine',
  白模引擎: 'filmRenderPrevizEngine', // cjk-ok
  预演引擎: 'filmRenderPrevizEngine', // cjk-ok
  白模预演引擎: 'filmRenderPrevizEngine', // cjk-ok
  manjuGenre: 'filmGenre',
  shortDramaGenre: 'filmGenre',
  漫剧题材: 'filmGenre', // cjk-ok
  短剧题材: 'filmGenre', // cjk-ok
  漫剧流派: 'filmGenre', // cjk-ok
  enableStyleAnchor: 'filmEnableStyleAnchor',
  风格定调图: 'filmEnableStyleAnchor' // cjk-ok
}

/** 常见中文/口语枚举值到标准枚举值的映射 */
const SEMANTIC_VALUE_ALIASES: Record<string, string> = {
  关闭: 'off',
  关: 'off',
  无: 'off',
  轻微: 'light',
  轻度: 'light',
  自然: 'standard',
  适中: 'standard',
  中度: 'standard',
  标准: 'standard',
  medium: 'standard',
  强: 'strong',
  强烈: 'strong',
  深度: 'strong',
  高: 'strong',
  极强: 'max',
  拉满: 'max',
  低: 'light'
}

function snakeToCamel(key: string): string {
  return key.replace(/_([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase())
}

function normalizeSingleKey(
  rawKey: string,
  targetContainer?: Record<string, unknown>,
  schema?: NodeIntrospectedSchema
): string {
  const trimmed = rawKey.trim()
  if (SEMANTIC_KEY_ALIASES[trimmed]) {
    return SEMANTIC_KEY_ALIASES[trimmed]
  }
  if (targetContainer && trimmed in targetContainer) {
    return trimmed
  }
  const camel = snakeToCamel(trimmed)
  if (targetContainer && camel in targetContainer) {
    return camel
  }
  if (schema) {
    if (camel in schema.fields || camel in schema.shorthandMap) {
      return camel
    }
    // 大小写不敏感匹配
    const lower = camel.toLowerCase()
    for (const k of Object.keys(schema.fields)) {
      if (k.toLowerCase() === lower) return k
    }
    for (const k of Object.keys(schema.shorthandMap)) {
      if (k.toLowerCase() === lower) return k
    }
  }
  if (targetContainer) {
    const lower = camel.toLowerCase()
    for (const k of Object.keys(targetContainer)) {
      if (k.toLowerCase() === lower) return k
    }
  }
  return camel !== trimmed && !trimmed.includes('.') ? camel : trimmed
}

function coerceSemanticValue(val: unknown): unknown {
  if (typeof val === 'string') {
    const trimmed = val.trim()
    if (SEMANTIC_VALUE_ALIASES[trimmed]) {
      return SEMANTIC_VALUE_ALIASES[trimmed]
    }
  }
  return val
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v))
}

interface ParsedPathToken {
  key: string
  arraySelector?:
    { kind: 'index'; index: number } | { kind: 'filter'; field: string; value: string }
}

/**
 * 解析点路径，支持：
 * - `portraitRetouch.skinSmoothing`
 * - `filmStoryboard.shots[0].action`
 * - `comicPage.panels[1].bubbles[0].text`
 * - `stage2dScene.layers[name=林小满].visible`
 */
export function parseSmartPath(pathStr: string): ParsedPathToken[] {
  const rawParts = pathStr
    .split('.')
    .map((s) => s.trim())
    .filter(Boolean)
  const tokens: ParsedPathToken[] = []

  const bracketRe = /^([^\[\]]+)\[([^\]]+)\](.*)$/
  for (const part of rawParts) {
    let rem = part
    const m = rem.match(bracketRe)
    if (!m) {
      tokens.push({ key: rem })
      continue
    }
    while (rem) {
      const match = rem.match(/^([^\[\]]+)?\[([^\]]+)\](.*)$/)
      if (!match) {
        if (rem) tokens.push({ key: rem })
        break
      }
      const [, propName, selectorRaw, rest] = match
      const selectorTrim = selectorRaw.trim()
      let arraySelector: ParsedPathToken['arraySelector']
      if (/^\d+$/.test(selectorTrim)) {
        arraySelector = { kind: 'index', index: Number(selectorTrim) }
      } else if (selectorTrim.includes('=')) {
        const eqIdx = selectorTrim.indexOf('=')
        const field = selectorTrim.slice(0, eqIdx).trim()
        const value = selectorTrim
          .slice(eqIdx + 1)
          .trim()
          .replace(/^['"]|['"]$/g, '')
        arraySelector = { kind: 'filter', field, value }
      } else {
        arraySelector = {
          kind: 'filter',
          field: 'id',
          value: selectorTrim.replace(/^['"]|['"]$/g, '')
        }
      }

      if (propName) {
        tokens.push({ key: propName, arraySelector })
      } else if (tokens.length > 0) {
        tokens.push({ key: '', arraySelector })
      }
      rem = rest
    }
  }

  return tokens
}

function resolveArrayElementIndex(
  arr: unknown[],
  selector: NonNullable<ParsedPathToken['arraySelector']>
): number {
  if (selector.kind === 'index') {
    if (selector.index >= 0 && selector.index < arr.length) return selector.index
    // 若用户按 1-based shot index/order 传但越界，检查是否存在 index/order === selector.index 的元素
    const byOneBased = arr.findIndex(
      (item) =>
        isPlainObject(item) &&
        (Number(item.index) === selector.index || Number(item.order) === selector.index)
    )
    if (byOneBased >= 0) return byOneBased
    return selector.index
  }
  const { field, value } = selector
  const lowerVal = value.toLowerCase()
  const idx = arr.findIndex((item) => {
    if (!isPlainObject(item)) return false
    const prop =
      item[field] ??
      (field === 'index' ? item.order : field === 'order' ? item.index : undefined) ??
      item.name ??
      item.title ??
      item.id
    if (prop === undefined || prop === null) return false
    return String(prop).toLowerCase() === lowerVal || String(prop).toLowerCase().includes(lowerVal)
  })
  return idx >= 0 ? idx : 0
}

/**
 * 在目标对象上按解析后的点路径写入值（自动展开中间对象与数组元素）。
 */
export function setBySmartPath(
  root: Record<string, unknown>,
  pathStr: string,
  rawValue: unknown,
  schema?: NodeIntrospectedSchema
): void {
  const tokens = parseSmartPath(pathStr)
  if (tokens.length === 0) return

  let current: any = root
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    const isLast = i === tokens.length - 1
    const normKey = token.key
      ? normalizeSingleKey(
          token.key,
          isPlainObject(current) ? current : undefined,
          i === 0 ? schema : undefined
        )
      : ''

    if (!token.arraySelector) {
      if (isLast) {
        current[normKey] = coerceSemanticValue(rawValue)
      } else {
        if (!isPlainObject(current[normKey])) {
          current[normKey] = isPlainObject(current[normKey]) ? { ...current[normKey] } : {}
        } else {
          current[normKey] = { ...current[normKey] }
        }
        current = current[normKey]
      }
    } else {
      const targetArrRaw = normKey ? current[normKey] : current
      const arr = Array.isArray(targetArrRaw) ? [...targetArrRaw] : []
      if (normKey) {
        current[normKey] = arr
      }
      const idx = resolveArrayElementIndex(arr, token.arraySelector)
      if (isLast) {
        if (isPlainObject(arr[idx]) && isPlainObject(rawValue)) {
          arr[idx] = deepMergeSmartValues(arr[idx], rawValue)
        } else {
          arr[idx] = coerceSemanticValue(rawValue)
        }
      } else {
        const nextItem = isPlainObject(arr[idx]) ? { ...arr[idx] } : {}
        arr[idx] = nextItem
        current = nextItem
      }
    }
  }
}

/**
 * 深度智能合并两个值：
 * - 普通对象递归合并并执行键名归一化（snake_case -> camelCase、中文别名转换）
 * - 对象数组：若 incoming 元素带唯一标识（id / index / name）且与现有数组局部匹配，支持按标识合并；否则整体替换
 */
export function deepMergeSmartValues(existing: unknown, incoming: unknown): unknown {
  if (incoming === undefined) return existing
  if (incoming === null || typeof incoming !== 'object') {
    return coerceSemanticValue(incoming)
  }

  if (Array.isArray(incoming)) {
    if (!Array.isArray(existing) || existing.length === 0 || incoming.length === 0) {
      return incoming
    }
    // 检查是否为带锚点（如局部修改某个分镜或图层）的增量对象数组
    const firstInc = incoming[0]
    const firstExt = existing[0]
    if (
      isPlainObject(firstInc) &&
      isPlainObject(firstExt) &&
      incoming.length < existing.length &&
      incoming.every(
        (item) =>
          isPlainObject(item) &&
          (typeof item.id === 'string' ||
            typeof item.index === 'number' ||
            typeof item.order === 'number' ||
            typeof item.name === 'string')
      )
    ) {
      const mergedArr = existing.map((extItem) =>
        isPlainObject(extItem) ? { ...extItem } : extItem
      )
      for (const incItem of incoming as Record<string, unknown>[]) {
        const matchIdx = mergedArr.findIndex((extItem) => {
          if (!isPlainObject(extItem)) return false
          if (incItem.id !== undefined && extItem.id === incItem.id) return true
          if (incItem.index !== undefined && extItem.index === incItem.index) return true
          if (incItem.order !== undefined && extItem.order === incItem.order) return true
          if (incItem.name !== undefined && extItem.name === incItem.name) return true
          return false
        })
        if (matchIdx >= 0) {
          mergedArr[matchIdx] = deepMergeSmartValues(mergedArr[matchIdx], incItem) as Record<
            string,
            unknown
          >
        } else {
          mergedArr.push(incItem)
        }
      }
      return mergedArr
    }
    return incoming
  }

  if (!isPlainObject(existing)) {
    const fresh: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(incoming as Record<string, unknown>)) {
      const nk = normalizeSingleKey(k)
      fresh[nk] = deepMergeSmartValues(undefined, v)
    }
    return fresh
  }

  const result: Record<string, unknown> = { ...existing }
  for (const [rawKey, rawVal] of Object.entries(incoming as Record<string, unknown>)) {
    if (rawKey.includes('.') || rawKey.includes('[')) {
      setBySmartPath(result, rawKey, rawVal)
      continue
    }
    const normKey = normalizeSingleKey(rawKey, result)
    result[normKey] = deepMergeSmartValues(result[normKey], rawVal)
  }
  return result
}

function defaultComicPageWithPanels() {
  return applyComicLayoutTemplate(createComicPage(), COMIC_LAYOUT_TEMPLATES[0]?.id ?? 'grid-2x2')
}

/**
 * 解包已知或动态检测到的 JSON-string 字段为可编辑对象，以便执行点路径与深合并。
 */
function unmarshalJsonStringField(key: string, currentVal: unknown): unknown {
  if (key === 'comicPage') {
    if (typeof currentVal === 'string') {
      return parseComicPage(currentVal) ?? defaultComicPageWithPanels()
    }
    if (currentVal === undefined || currentVal === null) {
      return defaultComicPageWithPanels()
    }
    return currentVal
  }
  if (key === 'filmStoryboard') {
    if (typeof currentVal === 'string' || currentVal === undefined || currentVal === null) {
      return (
        parseFilmStoryboard(typeof currentVal === 'string' ? currentVal : undefined) ??
        emptyFilmStoryboard()
      )
    }
    return currentVal
  }
  if (key === 'filmCast') {
    if (typeof currentVal === 'string' || currentVal === undefined || currentVal === null) {
      return (
        parseFilmCast(typeof currentVal === 'string' ? currentVal : undefined) ?? {
          schema: FILM_CAST_SCHEMA,
          style: '',
          entries: []
        }
      )
    }
    return currentVal
  }
  if (key === 'gameEconomyDiagramJson') {
    if (typeof currentVal === 'string') {
      const trimmed = currentVal.trim()
      if (trimmed) {
        try {
          return parseMxDocumentJson(trimmed)
        } catch {
          return createMxFromTemplate('roguelike_run')
        }
      }
      return createMxFromTemplate('roguelike_run')
    }
    if (currentVal === undefined || currentVal === null) {
      return createMxFromTemplate('roguelike_run')
    }
    return currentVal
  }
  if (
    key === 'novelCharacterRosterJson' ||
    key === 'novelForeshadowingJson' ||
    key === 'novelChapterHistoryJson'
  ) {
    if (typeof currentVal === 'string') {
      const trimmed = currentVal.trim()
      if (trimmed) {
        try {
          const parsed = JSON.parse(trimmed)
          return Array.isArray(parsed) ? parsed : []
        } catch {
          return []
        }
      }
      return []
    }
    return Array.isArray(currentVal) ? currentVal : []
  }
  if (typeof currentVal === 'string') {
    const trimmed = currentVal.trim()
    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      try {
        return JSON.parse(trimmed)
      } catch {
        return currentVal
      }
    }
  }
  return currentVal
}

/**
 * 将编辑后的对象重新序列化回 JSON-string 字段。
 */
function marshalJsonStringField(key: string, editedVal: unknown): string {
  if (key === 'comicPage') {
    if (typeof editedVal === 'string') {
      return serializeComicPage(parseComicPage(editedVal) ?? defaultComicPageWithPanels())
    }
    return serializeComicPage(normalizeComicPage(editedVal as any))
  }
  if (key === 'filmStoryboard') {
    const parsed = parseFilmStoryboard(editedVal)
    return stringifyFilmStoryboard(
      parsed ?? (isPlainObject(editedVal) ? (editedVal as any) : emptyFilmStoryboard())
    )
  }
  if (key === 'filmCast') {
    const parsed = parseFilmCast(editedVal)
    return stringifyFilmCast(
      parsed ??
        (isPlainObject(editedVal)
          ? (editedVal as any)
          : { schema: FILM_CAST_SCHEMA, style: '', entries: [] })
    )
  }
  if (key === 'gameEconomyDiagramJson') {
    // A plan in a diagram field would otherwise normalize to a fresh empty
    // diagram or fallback template, discarding the user's mechanics.
    let candidate = editedVal
    if (typeof candidate === 'string' && candidate.trimStart().startsWith('{')) {
      try {
        candidate = JSON.parse(candidate)
      } catch {
        // Keep the existing parser's support for loose mechanics JSON.
      }
    }
    if (
      isPlainObject(candidate) &&
      (candidate.schema === 'economy@1' || candidate.kind === 'economy_model_bundle')
    ) {
      throw new Error('Target a game.economyModel node for an economy model')
    }
    if (typeof editedVal === 'string') {
      const trimmed = editedVal.trim()
      if (trimmed.includes('{') && trimmed.includes('}')) {
        const parsedDoc = parseMxDocumentJson(trimmed)
        return JSON.stringify(parsedDoc)
      }
      return editedVal
    }
    const norm = normalizeMxDocument(editedVal)
    // 若 AI 生成的新节点未给散开坐标（如全部在默认 200,180 或 0,0），自动执行拓扑排版
    if (norm.nodes.length >= 2) {
      const coords = new Set(norm.nodes.map((n) => `${Math.round(n.x)},${Math.round(n.y)}`))
      if (coords.size < Math.ceil(norm.nodes.length / 2)) {
        autoLayoutMxDocument(norm)
      }
    }
    return JSON.stringify(norm)
  }
  if (typeof editedVal === 'string') return editedVal
  return JSON.stringify(editedVal)
}

function matchesPresetQuery(item: unknown, q: string): boolean {
  const candidates: string[] = []
  if (typeof item === 'string') {
    candidates.push(item)
  } else if (item && typeof item === 'object') {
    const rec = item as Record<string, any>
    if (typeof rec.id === 'string') candidates.push(rec.id)
    if (typeof rec.label === 'string') candidates.push(rec.label)
    if (rec.label && typeof rec.label === 'object') {
      if (typeof rec.label.zh === 'string') candidates.push(rec.label.zh)
      if (typeof rec.label.en === 'string') candidates.push(rec.label.en)
    }
    if (typeof rec.name === 'string') candidates.push(rec.name)
    if (rec.name && typeof rec.name === 'object') {
      if (typeof rec.name.zh === 'string') candidates.push(rec.name.zh)
      if (typeof rec.name.en === 'string') candidates.push(rec.name.en)
    }
    if (typeof rec.zh === 'string') candidates.push(rec.zh)
    if (typeof rec.en === 'string') candidates.push(rec.en)
    if (typeof rec.title === 'string') candidates.push(rec.title)
    if (typeof rec.titleKey === 'string') candidates.push(rec.titleKey)
    if (typeof rec.labelKey === 'string') candidates.push(rec.labelKey)
  }

  const compactQ = q.replace(/[-_\s]/g, '')
  for (const c of candidates) {
    const lower = c.toLowerCase()
    const compactC = lower.replace(/[-_\s]/g, '')
    if (lower === q || lower.includes(q) || (compactQ.length > 1 && compactC === compactQ)) {
      return true
    }
  }
  return false
}

/**
 * 对节点应用一键预设（支持预设 ID 或中英文预设名称模糊匹配）。
 * 返回匹配的预设 ID 及更新后的参数补丁。
 */
export function applySmartNodePreset(
  node: Pick<GraphNode, 'typeId' | 'category' | 'assetType' | 'params'>,
  presetQuery: string
): { matchedPresetId: string; paramsPatch: Partial<GraphNodeParams> } | null {
  const q = presetQuery.trim().toLowerCase()
  if (node.typeId === 'game.economyModel') {
    const id = templateIds.find((k) =>
      [k, economyTemplate(k).title, economyTemplate(k, 'en').title].some(
        (title) => title.toLowerCase() === q
      )
    )
    return id ? { matchedPresetId: id, paramsPatch: economyModelPatch(economyTemplate(id)) } : null
  }
  if (!q) return null

  const def = resolveNodeType(node)
  const baseParams: GraphNodeParams = {
    ...(def?.defaultParams ? def.defaultParams() : {}),
    ...(node.params ?? {})
  }

  // 1. 多角度镜头预设
  if ('multiAngleCamera' in baseParams || def?.typeId === 'image.multiAngle') {
    const hit = MULTI_ANGLE_PRESETS.find((p) => matchesPresetQuery(p, q))
    if (hit) {
      const nextState = applyMultiAnglePreset(
        hit.id,
        Boolean(baseParams.multiAngleCamera?.promptEnabled)
      )
      return {
        matchedPresetId: hit.id,
        paramsPatch: multiAngleCameraToNodePatch(nextState)
      }
    }
  }

  // 2. 光影预设与光位方向预设
  if ('lightingSetup' in baseParams || def?.typeId === 'image.lighting') {
    const hitPreset = LIGHTING_PRESETS.find((p) => matchesPresetQuery(p, q))
    if (hitPreset) {
      const nextState = applyLightingPreset(hitPreset.id)
      return {
        matchedPresetId: hitPreset.id,
        paramsPatch: lightingSetupToNodePatch(nextState)
      }
    }
    const hitDir = LIGHTING_DIRECTIONS.find((d) => matchesPresetQuery(d, q))
    if (hitDir) {
      const dirId = typeof hitDir === 'string' ? hitDir : (hitDir as any).id
      const nextState = applyLightingDirection(
        normalizeLightingSetup(baseParams.lightingSetup),
        dirId
      )
      return {
        matchedPresetId: dirId,
        paramsPatch: lightingSetupToNodePatch(nextState)
      }
    }
  }

  // 3. 人像精修预设
  if ('portraitRetouch' in baseParams || def?.typeId === 'image.portrait') {
    const hit = PORTRAIT_PRESETS.find((p) => matchesPresetQuery(p, q))
    if (hit) {
      const nextState = applyPortraitPreset(hit.id)
      return {
        matchedPresetId: hit.id,
        paramsPatch: portraitRetouchToNodePatch(nextState)
      }
    }
  }

  // 4. 情绪罗盘预设（5x5 二维矩阵）
  if ('emotionPad' in baseParams || def?.typeId === 'image.emotion') {
    for (let gridY = 0; gridY < EMOTION_GRID.length; gridY += 1) {
      const row = EMOTION_GRID[gridY] ?? []
      for (let gridX = 0; gridX < row.length; gridX += 1) {
        const cell = row[gridX]
        if (!cell) continue
        const coordId = `${gridX},${gridY}`
        if (
          coordId === q ||
          matchesPresetQuery({ id: coordId, label: cell.label, prompt: cell.prompt }, q)
        ) {
          const nextState = normalizeEmotionPad({
            gridX: gridX as any,
            gridY: gridY as any
          })
          return {
            matchedPresetId: cell.label,
            paramsPatch: emotionPadToNodePatch(nextState)
          }
        }
      }
    }
  }

  // 5. 图像裁剪比例预设
  if ('imageCrop' in baseParams || def?.typeId === 'image.crop') {
    const hit = CROP_ASPECT_PRESETS.find((p) => matchesPresetQuery(p, q))
    if (hit) {
      const aspectId = typeof hit === 'string' ? hit : (hit as any).id
      const currentCrop = normalizeImageCrop(baseParams.imageCrop)
      const nextState = normalizeImageCrop({
        ...currentCrop,
        aspectId
      })
      return {
        matchedPresetId: aspectId,
        paramsPatch: imageCropToNodePatch(nextState)
      }
    }
  }

  // 6. 图像尺寸对齐预设
  if ('imageAlign' in baseParams || def?.typeId === 'image.align') {
    const hit = IMAGE_ALIGN_SIZE_PRESETS.find((p) => matchesPresetQuery(p, q))
    if (hit) {
      const currentAlign = normalizeImageAlign(baseParams.imageAlign)
      const nextState = normalizeImageAlign({
        ...currentAlign,
        canvasWidth: hit.width,
        canvasHeight: hit.height
      })
      return {
        matchedPresetId: hit.id,
        paramsPatch: imageAlignToNodePatch(nextState)
      }
    }
  }

  // 7. 宫格切图预设
  if ('imageGridSplit' in baseParams || def?.typeId === 'image.gridSplit') {
    const hit = GRID_SPLIT_PRESETS.find((p) => matchesPresetQuery(p, q))
    if (hit) {
      const currentSplit = normalizeImageGridSplit(baseParams.imageGridSplit)
      const nextState = normalizeImageGridSplit({
        ...currentSplit,
        rows: hit.rows,
        cols: hit.cols,
        selected: []
      })
      return {
        matchedPresetId: `${hit.rows}x${hit.cols}`,
        paramsPatch: imageGridSplitToNodePatch(nextState)
      }
    }
  }

  // 8. 高清放大模式预设
  if ('imageUpscale' in baseParams || def?.typeId === 'image.upscale') {
    const hit = UPSCALE_VARIANTS.find((v) => matchesPresetQuery(v, q))
    if (hit) {
      const currentUp = normalizeImageUpscale(baseParams.imageUpscale)
      const nextState = normalizeImageUpscale({
        ...currentUp,
        variantId: hit.id
      })
      return {
        matchedPresetId: hit.id,
        paramsPatch: imageUpscaleToNodePatch(nextState)
      }
    }
  }

  // 9. 漫画分镜版式模板预设
  if ('comicPage' in baseParams || def?.typeId === 'comic.page') {
    const hit = COMIC_LAYOUT_TEMPLATES.find((t) => matchesPresetQuery(t, q))
    if (hit) {
      const currentComic = parseComicPage(baseParams.comicPage) ?? createComicPage()
      const nextComic = applyComicLayoutTemplate(currentComic, hit.id)
      return {
        matchedPresetId: hit.id,
        paramsPatch: {
          comicPage: serializeComicPage(nextComic)
        }
      }
    }
  }

  // 10. 2D 舞台骨骼动作预设
  if ('stage2dScene' in baseParams || def?.typeId === 'stage.2d') {
    const hit = resolveStage2dActionPreset(presetQuery)
    if (hit) {
      const { id: _id, ...action } = hit
      return {
        matchedPresetId: hit.id,
        paramsPatch: stage2dActionToNodePatch(action)
      }
    }
  }

  // 11. 游戏经济系统 Machinations 模板预设 & 五大旗舰数值工作台预设
  if ('gameEconomyPreset' in baseParams || def?.typeId === 'game.economy') {
    const wbToTpl: Record<string, MxTemplateId> = {
      slay_the_spire_dbg: 'roguelike_mana_deck',
      hearthstone_tcg: 'hearthstone_mana_pack',
      onmyoji_atb: 'onmyoji_speed_orbs',
      balatro_roguelike: 'balatro_ante_jokers',
      survivor_brotato: 'survivor_xp_loop',
      short_drama_progression: 'short_drama_reversal_loop'
    }
    const wbHit = MX_WORKBENCH_PRESETS.find((w) =>
      matchesPresetQuery({ id: w.id, name: w.nameEn, title: w.nameZh }, q)
    )
    const hit =
      MX_TEMPLATES.find((t) =>
        matchesPresetQuery({ id: t.id, name: t.nameEn, title: t.nameZh }, q)
      ) ?? (wbHit ? MX_TEMPLATES.find((t) => t.id === wbToTpl[wbHit.id]) : undefined)
    if (hit) {
      const doc = createMxFromTemplate(hit.id)
      if (wbHit) {
        doc.workbench = createMxWorkbenchPreset(wbHit.id)
      }
      return {
        matchedPresetId: hit.id,
        paramsPatch: {
          gameEconomyPreset: hit.id,
          gameEconomyDiagramJson: JSON.stringify(doc),
          gameEconomySteps: doc.settings.steps,
          gameEconomySeed: doc.settings.seed
        }
      }
    }
  }

  // 12. 小说连载 8 大流派预设 (asset.novel / novel.outline) // cjk-ok
  if (
    'novelGenre' in baseParams ||
    def?.typeId === 'asset.novel' ||
    def?.typeId === 'novel.outline'
  ) {
    const hit = NOVEL_GENRE_PROFILES.find((p) =>
      matchesPresetQuery({ id: p.id, name: p.labelEn, title: p.labelZh }, q)
    )
    if (hit) {
      const totalCh = Number(baseParams.novelTotalChapters) || 20
      const seededRoster = hit.roster.map((r, idx) => ({
        id: `char_${idx + 1}`,
        name: r.name,
        faction: r.faction,
        status: 'alive' as const,
        realmStage: hit.stageNamesZh[0] ?? '初始阶', // cjk-ok
        location: '开篇场景', // cjk-ok
        keyItems: idx === 0 && hit.unlockItemsZh[0] ? [hit.unlockItemsZh[0]] : [],
        relationshipToMc: r.role,
        lastUpdatedChapter: Number(baseParams.novelCurrentChapter) || 1,
        note: r.note
      }))
      const seededFs = hit.foreshadowings.map((f, idx) => ({
        id: `fs_${idx + 1}`,
        title: f.title,
        plantedChapter: 1,
        expectedPayoffChapter: Math.min(
          totalCh,
          Math.max(3, Math.round(((idx + 1) / (hit.foreshadowings.length + 1)) * totalCh))
        ),
        status: 'planted' as const,
        clueSummary: f.payoffHint
          .replace('{start}', String(Math.max(2, idx * 4 + 3)))
          .replace('{end}', String(Math.min(totalCh, (idx + 1) * 6 + 4)))
      }))
      return {
        matchedPresetId: hit.id,
        paramsPatch: {
          novelGenre: hit.id,
          ...(!String(baseParams.novelWorldBible ?? '').trim()
            ? { novelWorldBible: hit.worldBibleSeedZh.join('\n') }
            : {}),
          ...(!String(baseParams.novelCharacterRosterJson ?? '').trim() ||
          String(baseParams.novelCharacterRosterJson).trim() === '[]'
            ? { novelCharacterRosterJson: JSON.stringify(seededRoster) }
            : {}),
          ...(!String(baseParams.novelForeshadowingJson ?? '').trim() ||
          String(baseParams.novelForeshadowingJson).trim() === '[]'
            ? { novelForeshadowingJson: JSON.stringify(seededFs) }
            : {})
        }
      }
    }
  }

  return null
}

/**
 * 同步所有已知子文档的归一化器与派生字段（例如 lightingPrompt / multiAnglePrompt / emotionPrompt 等）。
 */
function finalizeSubDocumentPatches(
  working: Record<string, unknown>,
  touchedTopKeys: Set<string>
): void {
  if (touchedTopKeys.has('multiAngleCamera') && working.multiAngleCamera !== undefined) {
    const norm = normalizeMultiAngleCamera(working.multiAngleCamera as any)
    Object.assign(working, multiAngleCameraToNodePatch(norm))
  }
  if (touchedTopKeys.has('lightingSetup') && working.lightingSetup !== undefined) {
    const norm = normalizeLightingSetup(working.lightingSetup as any)
    Object.assign(working, lightingSetupToNodePatch(norm))
  }
  if (touchedTopKeys.has('portraitRetouch') && working.portraitRetouch !== undefined) {
    const norm = normalizePortraitRetouch(working.portraitRetouch as any)
    Object.assign(working, portraitRetouchToNodePatch(norm))
  }
  if (touchedTopKeys.has('portraitTexture') && working.portraitTexture !== undefined) {
    const norm = normalizePortraitTexture(working.portraitTexture as any)
    Object.assign(working, portraitTextureToNodePatch(norm))
  }
  if (touchedTopKeys.has('emotionPad') && working.emotionPad !== undefined) {
    const norm = normalizeEmotionPad(working.emotionPad as any)
    Object.assign(working, emotionPadToNodePatch(norm))
  }
  if (touchedTopKeys.has('imageCrop') && working.imageCrop !== undefined) {
    const norm = normalizeImageCrop(working.imageCrop as any)
    Object.assign(working, imageCropToNodePatch(norm))
  }
  if (touchedTopKeys.has('imageTransform') && working.imageTransform !== undefined) {
    const norm = normalizeImageTransform(working.imageTransform as any)
    Object.assign(working, imageTransformToNodePatch(norm))
  }
  if (touchedTopKeys.has('imageExpand') && working.imageExpand !== undefined) {
    working.imageExpand = normalizeImageExpand(working.imageExpand as any)
  }
  if (touchedTopKeys.has('imageUpscale') && working.imageUpscale !== undefined) {
    const norm = normalizeImageUpscale(working.imageUpscale as any)
    Object.assign(working, imageUpscaleToNodePatch(norm))
  }
  if (touchedTopKeys.has('imageCutout') && working.imageCutout !== undefined) {
    const norm = normalizeImageCutout(working.imageCutout as any)
    Object.assign(working, imageCutoutToNodePatch(norm))
  }
  if (touchedTopKeys.has('imageCompose') && working.imageCompose !== undefined) {
    const norm = normalizeImageCompose(working.imageCompose as any)
    Object.assign(working, imageComposeToNodePatch(norm))
  }
  if (touchedTopKeys.has('imageAlign') && working.imageAlign !== undefined) {
    const norm = normalizeImageAlign(working.imageAlign as any)
    Object.assign(working, imageAlignToNodePatch(norm))
  }
  if (touchedTopKeys.has('imageRedraw') && working.imageRedraw !== undefined) {
    const norm = normalizeImageRedraw(working.imageRedraw as any)
    Object.assign(working, imageRedrawToNodePatch(norm))
  }
  if (touchedTopKeys.has('imageErase') && working.imageErase !== undefined) {
    const norm = normalizeImageErase(working.imageErase as any)
    Object.assign(working, imageEraseToNodePatch(norm))
  }
  if (touchedTopKeys.has('imageMatte') && working.imageMatte !== undefined) {
    const norm = normalizeImageMatte(working.imageMatte as any)
    Object.assign(working, imageMatteToNodePatch(norm))
  }
  if (touchedTopKeys.has('imageGridSplit') && working.imageGridSplit !== undefined) {
    const norm = normalizeImageGridSplit(working.imageGridSplit as any)
    Object.assign(working, imageGridSplitToNodePatch(norm))
  }
  if (touchedTopKeys.has('iconPack') && working.iconPack !== undefined) {
    const norm = normalizeIconPackState(working.iconPack as any)
    Object.assign(working, iconPackToNodePatch(norm))
  }
  if (touchedTopKeys.has('stage2dScene') && working.stage2dScene !== undefined) {
    const norm = normalizeStage2dScene(working.stage2dScene as any)
    Object.assign(working, stage2dSceneToNodePatch(norm))
  }
  if (touchedTopKeys.has('stage2dAction') && working.stage2dAction !== undefined) {
    Object.assign(working, stage2dActionToNodePatch(working.stage2dAction as any))
  }
  if (
    touchedTopKeys.has('gameEconomyPreset') &&
    !touchedTopKeys.has('gameEconomyDiagramJson') &&
    typeof working.gameEconomyPreset === 'string'
  ) {
    const rawPresetStr = String(working.gameEconomyPreset).toLowerCase()
    const wbToTpl: Record<string, MxTemplateId> = {
      slay_the_spire_dbg: 'roguelike_mana_deck',
      hearthstone_tcg: 'hearthstone_mana_pack',
      onmyoji_atb: 'onmyoji_speed_orbs',
      balatro_roguelike: 'balatro_ante_jokers',
      survivor_brotato: 'survivor_xp_loop',
      short_drama_progression: 'short_drama_reversal_loop'
    }
    const wbHit = MX_WORKBENCH_PRESETS.find(
      (w) =>
        w.id === working.gameEconomyPreset ||
        matchesPresetQuery({ id: w.id, name: w.nameEn, title: w.nameZh }, rawPresetStr)
    )
    const presetHit =
      MX_TEMPLATES.find(
        (t) =>
          t.id === working.gameEconomyPreset ||
          matchesPresetQuery({ id: t.id, name: t.nameEn, title: t.nameZh }, rawPresetStr)
      ) ?? (wbHit ? MX_TEMPLATES.find((t) => t.id === wbToTpl[wbHit.id]) : undefined)
    if (presetHit) {
      const doc = createMxFromTemplate(presetHit.id)
      if (wbHit) {
        doc.workbench = createMxWorkbenchPreset(wbHit.id)
      }
      working.gameEconomyPreset = presetHit.id
      working.gameEconomyDiagramJson = JSON.stringify(doc)
      if (!touchedTopKeys.has('gameEconomySteps')) {
        working.gameEconomySteps = doc.settings.steps
      }
      if (!touchedTopKeys.has('gameEconomySeed')) {
        working.gameEconomySeed = doc.settings.seed
      }
    }
  }
  if (touchedTopKeys.has('novelGenre') && typeof working.novelGenre === 'string') {
    const rawGenre = working.novelGenre.trim().toLowerCase()
    const genreHit =
      resolveNovelGenreProfile(working.novelGenre) ??
      NOVEL_GENRE_PROFILES.find((p) =>
        matchesPresetQuery({ id: p.id, name: p.labelEn, title: p.labelZh }, rawGenre)
      )
    if (genreHit) {
      working.novelGenre = genreHit.id
      if (!touchedTopKeys.has('novelWorldBible') && !String(working.novelWorldBible ?? '').trim()) {
        working.novelWorldBible = genreHit.worldBibleSeedZh.join('\n')
      }
      const curRosterStr = String(working.novelCharacterRosterJson ?? '').trim()
      if (
        !touchedTopKeys.has('novelCharacterRosterJson') &&
        (!curRosterStr || curRosterStr === '[]')
      ) {
        const seededRoster = genreHit.roster.map((r, idx) => ({
          id: `char_${idx + 1}`,
          name: r.name,
          faction: r.faction,
          status: 'alive' as const,
          realmStage: genreHit.stageNamesZh[0] ?? '初始阶', // cjk-ok
          location: '开篇场景', // cjk-ok
          keyItems: idx === 0 && genreHit.unlockItemsZh[0] ? [genreHit.unlockItemsZh[0]] : [],
          relationshipToMc: r.role,
          lastUpdatedChapter: Number(working.novelCurrentChapter) || 1,
          note: r.note
        }))
        working.novelCharacterRosterJson = JSON.stringify(seededRoster)
      }
      const curFsStr = String(working.novelForeshadowingJson ?? '').trim()
      if (!touchedTopKeys.has('novelForeshadowingJson') && (!curFsStr || curFsStr === '[]')) {
        const totalCh = Number(working.novelTotalChapters) || 20
        const seededFs = genreHit.foreshadowings.map((f, idx) => ({
          id: `fs_${idx + 1}`,
          title: f.title,
          plantedChapter: 1,
          expectedPayoffChapter: Math.min(
            totalCh,
            Math.max(3, Math.round(((idx + 1) / (genreHit.foreshadowings.length + 1)) * totalCh))
          ),
          status: 'planted' as const,
          clueSummary: f.payoffHint
            .replace('{start}', String(Math.max(2, idx * 4 + 3)))
            .replace('{end}', String(Math.min(totalCh, (idx + 1) * 6 + 4)))
        }))
        working.novelForeshadowingJson = JSON.stringify(seededFs)
      }
    }
  }
}

/**
 * 智能合并节点 `params`：
 * 1. 基于 `introspectNodeInstance(node)` 自动感知当前节点的所有顶层、嵌套子文档与 JSON-string 参数；
 * 2. 支持点路径与数组选择器（如 `"portraitRetouch.skinSmoothing": "strong"`、`"filmStoryboard.shots[0].action": "..."`）；
 * 3. 支持顶层简写自动路由（如在 `image.portrait` 上直接传 `{ skinSmoothing: "strong" }`，或在任意新节点上传其子对象独有字段）；
 * 4. 支持 JSON-string 参数（如 `comicPage`、`filmStoryboard`、`filmCast`）透明解包合并再序列化；
 * 5. 支持一键预设（`preset` / `presetId`）与后置归一化联动更新（自动刷新 `lightingPrompt` / `multiAnglePrompt` / `emotionPrompt` 等）。
 */
export function mergeSmartNodeParams(
  node: Pick<GraphNode, 'typeId' | 'category' | 'assetType' | 'params'>,
  incoming?: Record<string, unknown>
): GraphNodeParams {
  const def = resolveNodeType(node)
  const defaults = def?.defaultParams ? def.defaultParams() : {}
  const before: GraphNodeParams = {
    ...defaults,
    ...(node.params ?? {})
  }
  if (!incoming || Object.keys(incoming).length === 0) {
    return { ...before }
  }
  if (node.typeId === 'game.build') {
    if (
      Object.keys(incoming).some((key) =>
        /^(?:preset(?:Id)?|gameNumericalJson|gameEconomy(?:Preset|DiagramJson|ModelJson))(?:\.|\[|$)/.test(
          key
        )
      )
    )
      throw new Error('Only build@1 documents are accepted on game.build')
    if (incoming.schema || incoming.kind === 'build_bundle')
      incoming = { gameBuildJson: parseBuild(incoming) }
  } else if (
    incoming.schema === 'build@1' ||
    incoming.kind === 'build_bundle' ||
    Object.keys(incoming).some((k) => /^gameBuildJson(\.|\[|$)/.test(k))
  ) {
    throw new Error('Target a game.build node for a build document')
  }
  if (node.typeId === 'game.numerical') {
    if (
      Object.keys(incoming).some((key) =>
        /^(?:preset(?:Id)?|gameNumerical(?:Preset|WorkbenchJson|SpecJson)|gameEconomy(?:Preset|DiagramJson|ModelJson))(?:\.|\[|$)/.test(
          key
        )
      )
    )
      throw new Error('Only numerical@1 custom documents are accepted on game.numerical')
    if (incoming.schema || incoming.kind === 'numerical_bundle')
      incoming = { gameNumericalJson: parseNumerical(incoming) }
  } else if (
    incoming.schema === 'numerical@1' ||
    incoming.kind === 'numerical_bundle' ||
    Object.keys(incoming).some((k) => /^gameNumericalJson(\.|\[|$)/.test(k))
  ) {
    throw new Error('Target a game.numerical node for a numerical document')
  }
  if (node.typeId === 'game.economyModel') {
    if (
      Object.keys(incoming).some((k) =>
        /^(gameEconomyDiagramJson|gameEconomyPreset|mxDocJson|economyDiagram|machinationsDiagram|machinations|diagramJson|diagram|nodes|edges)(\.|\[|$)/.test(
          k
        )
      )
    ) {
      throw new Error('Target a game.economy node for a mechanics diagram')
    }
    if (incoming.schema === 'economy@1') incoming = { gameEconomyModelJson: incoming }
    if (incoming.economyPlan !== undefined) {
      const { economyPlan, ...rest } = incoming
      incoming = { ...rest, gameEconomyModelJson: economyPlan }
    }
  } else if (
    node.typeId === 'game.economy' &&
    (incoming.schema === 'economy@1' ||
      incoming.kind === 'economy_model_bundle' ||
      Object.keys(incoming).some((k) => /^(gameEconomyModelJson|economyPlan)(\.|\[|$)/.test(k)))
  ) {
    throw new Error('Target a game.economyModel node for an economy model')
  }

  const schema = introspectNodeInstance({
    ...node,
    params: before
  })

  const working: Record<string, unknown> = { ...before }
  const touchedTopKeys = new Set<string>()
  const unmarshaledJsonKeys = new Set<string>()

  function ensureJsonFieldUnmarshaled(topKey: string): void {
    const fieldSchema = schema?.fields[topKey]
    if (
      fieldSchema?.type === 'json-string' ||
      topKey === 'comicPage' ||
      topKey === 'filmStoryboard' ||
      topKey === 'filmCast' ||
      topKey === 'gameEconomyDiagramJson' ||
      topKey === 'gameEconomyModelJson' ||
      topKey === 'novelCharacterRosterJson' ||
      topKey === 'novelForeshadowingJson' ||
      topKey === 'novelChapterHistoryJson'
    ) {
      if (!unmarshaledJsonKeys.has(topKey)) {
        working[topKey] = unmarshalJsonStringField(topKey, working[topKey])
        unmarshaledJsonKeys.add(topKey)
      }
    }
  }

  // 先检查是否包含 preset / presetId 指令
  const presetVal = incoming.preset ?? incoming.presetId
  if (typeof presetVal === 'string' && presetVal.trim()) {
    const presetRes = applySmartNodePreset(
      { ...node, params: working as GraphNodeParams },
      presetVal
    )
    if (presetRes) {
      Object.assign(working, presetRes.paramsPatch)
    }
  }

  // 若 AI 在 game.economy 节点顶层 params 直接传入 nodes + edges（未包裹在 gameEconomyDiagramJson 中），自动收拢为 gameEconomyDiagramJson
  let effectiveIncoming: Record<string, unknown> = incoming
  if (
    (node.typeId === 'game.economy' || 'gameEconomyPreset' in before) &&
    Array.isArray(incoming.nodes) &&
    Array.isArray(incoming.edges) &&
    incoming.gameEconomyDiagramJson === undefined
  ) {
    const {
      nodes: incNodes,
      edges: incEdges,
      layers: incLayers,
      resources: incResources,
      params: incParams,
      agents: incAgents,
      settings: incSettings,
      groups: incGroups,
      scenarios: incScenarios,
      ...restIncoming
    } = incoming
    effectiveIncoming = {
      ...restIncoming,
      gameEconomyDiagramJson: {
        schema: 'mx@2',
        ...(typeof incoming.title === 'string' ? { title: incoming.title } : {}),
        ...(Array.isArray(incLayers) ? { layers: incLayers } : {}),
        ...(Array.isArray(incResources) ? { resources: incResources } : {}),
        ...(Array.isArray(incParams) ? { params: incParams } : {}),
        ...(Array.isArray(incAgents) ? { agents: incAgents } : {}),
        ...(isPlainObject(incSettings) ? { settings: incSettings } : {}),
        ...(Array.isArray(incGroups) ? { groups: incGroups } : {}),
        ...(Array.isArray(incScenarios) ? { scenarios: incScenarios } : {}),
        nodes: incNodes,
        edges: incEdges
      }
    }
  }

  for (const [rawKey, rawVal] of Object.entries(effectiveIncoming)) {
    if (rawKey === 'preset' || rawKey === 'presetId') continue

    // 情况 A：包含点路径或数组下标（如 "portraitRetouch.skinSmoothing" 或 "workbench.combatKernel.enemyHp"）
    if (rawKey.includes('.') || rawKey.includes('[')) {
      const firstToken = parseSmartPath(rawKey)[0]
      if (firstToken?.key) {
        const normFirstKey = normalizeSingleKey(firstToken.key, working, schema)
        const shorthandPrefix =
          !(normFirstKey in working) && schema?.shorthandMap[normFirstKey]
            ? schema.shorthandMap[normFirstKey]
            : normFirstKey
        const actualTopKey = shorthandPrefix.split('.')[0]!
        ensureJsonFieldUnmarshaled(actualTopKey)
        touchedTopKeys.add(actualTopKey)
        const firstPartReplaced = rawKey.replace(/^[^.\[]+/, shorthandPrefix)
        setBySmartPath(working, firstPartReplaced, rawVal, schema)
      }
      continue
    }

    // 情况 B：先归一化键名，再检查是否命中简写路由（shorthandMap）
    const normKey = normalizeSingleKey(rawKey, working, schema)
    const routedPath =
      !(normKey in working) && schema?.shorthandMap[normKey]
        ? schema.shorthandMap[normKey]
        : undefined

    if (routedPath) {
      const topKey = routedPath.split('.')[0]
      ensureJsonFieldUnmarshaled(topKey)
      touchedTopKeys.add(topKey)
      setBySmartPath(working, routedPath, rawVal, schema)
      continue
    }

    // 情况 C：顶层参数直接更新或子对象深度合并
    touchedTopKeys.add(normKey)
    if (
      node.typeId === 'game.build' &&
      normKey === 'gameBuildJson' &&
      (typeof rawVal === 'string' || (isPlainObject(rawVal) && (rawVal.schema || rawVal.kind)))
    ) {
      working[normKey] = rawVal === '' ? '' : JSON.stringify(parseBuild(rawVal))
      unmarshaledJsonKeys.delete(normKey)
      continue
    }
    if (
      node.typeId === 'game.numerical' &&
      normKey === 'gameNumericalJson' &&
      (typeof rawVal === 'string' || (isPlainObject(rawVal) && (rawVal.schema || rawVal.kind)))
    ) {
      working[normKey] = rawVal === '' ? '' : JSON.stringify(parseNumerical(rawVal))
      unmarshaledJsonKeys.delete(normKey)
      continue
    }
    const fieldSchema = schema?.fields[normKey]
    if (
      node.typeId === 'game.economyModel' &&
      normKey === 'gameEconomyModelJson' &&
      (typeof rawVal === 'string' ||
        (isPlainObject(rawVal) && (rawVal.schema || rawVal.kind === 'economy_model_bundle')))
    ) {
      working[normKey] = rawVal === '' ? '' : JSON.stringify(parseEconomyModel(rawVal))
      unmarshaledJsonKeys.delete(normKey)
      continue
    }
    if (
      (fieldSchema?.type === 'json-string' ||
        normKey === 'comicPage' ||
        normKey === 'filmStoryboard' ||
        normKey === 'filmCast' ||
        normKey === 'gameEconomyDiagramJson' ||
        normKey === 'novelCharacterRosterJson' ||
        normKey === 'novelForeshadowingJson' ||
        normKey === 'novelChapterHistoryJson') &&
      (isPlainObject(rawVal) || Array.isArray(rawVal))
    ) {
      ensureJsonFieldUnmarshaled(normKey)
      if (
        normKey === 'gameEconomyDiagramJson' &&
        isPlainObject(rawVal) &&
        Array.isArray((rawVal as Record<string, unknown>).nodes) &&
        Array.isArray((rawVal as Record<string, unknown>).edges)
      ) {
        // 若传入完整的 nodes + edges 经济图定义，则全新替换拓扑结构（仅保留未显式覆盖的 workbench 工作台数据，避免残留旧模板的 templateId / groups / layers）
        const prevDoc = isPlainObject(working[normKey])
          ? (working[normKey] as Record<string, unknown>)
          : {}
        const incomingDoc = rawVal as Record<string, unknown>
        working[normKey] = {
          schema: 'mx@2',
          ...(prevDoc.workbench !== undefined && incomingDoc.workbench === undefined
            ? { workbench: prevDoc.workbench }
            : {}),
          ...incomingDoc
        }
      } else {
        working[normKey] = deepMergeSmartValues(working[normKey], rawVal)
      }
      continue
    }
    if (normKey === 'gameEconomyDiagramJson' && typeof rawVal === 'string' && rawVal.trim()) {
      working[normKey] = marshalJsonStringField('gameEconomyDiagramJson', rawVal)
      continue
    }

    working[normKey] = deepMergeSmartValues(working[normKey], rawVal)
  }

  // 将解包过的 JSON-string 字段重新序列化回字符串
  for (const jsonKey of unmarshaledJsonKeys) {
    working[jsonKey] = marshalJsonStringField(jsonKey, working[jsonKey])
  }
  if (node.typeId === 'game.build' && working.gameBuildJson !== before.gameBuildJson) {
    Object.assign(
      working,
      buildPatch(working.gameBuildJson ? parseBuild(working.gameBuildJson) : blankBuild())
    )
  }
  if (node.typeId === 'game.numerical' && working.gameNumericalJson !== before.gameNumericalJson) {
    Object.assign(
      working,
      numericalPatch(
        working.gameNumericalJson ? parseNumerical(working.gameNumericalJson) : blankNumerical()
      )
    )
  }
  if (
    node.typeId === 'game.economyModel' &&
    working.gameEconomyModelJson !== before.gameEconomyModelJson
  ) {
    const next = working.gameEconomyModelJson
      ? parseEconomyModel(working.gameEconomyModelJson)
      : undefined
    Object.assign(working, economyModelPatch(next))
  }

  // 若 comicPage 发生 templateId 变更但 panels 尚未按新模板切换，且入参直接指定了 templateId，应用模板切换
  if (
    touchedTopKeys.has('comicPage') &&
    typeof working.comicPage === 'string' &&
    typeof (incoming.templateId ?? (incoming.comicPage as any)?.templateId) === 'string'
  ) {
    const requestedTpl = String(incoming.templateId ?? (incoming.comicPage as any)?.templateId)
    const parsed = parseComicPage(working.comicPage) ?? createComicPage()
    if (
      COMIC_LAYOUT_TEMPLATES.some((t) => t.id === requestedTpl) &&
      !(
        incoming.comicPage &&
        isPlainObject(incoming.comicPage) &&
        Array.isArray((incoming.comicPage as any).panels)
      )
    ) {
      working.comicPage = serializeComicPage(applyComicLayoutTemplate(parsed, requestedTpl as any))
    }
  }

  // 同步所有已知子文档的归一化器与派生提示词字段
  finalizeSubDocumentPatches(working, touchedTopKeys)

  const merged = working as GraphNodeParams
  const beforeRec = before as Record<string, unknown>

  // 保持 text / note / content 的既有向后兼容同步
  const isPlainOrNoteNode = node.typeId === 'text.plain' || node.typeId === 'note.text'
  const incomingText =
    typeof incoming.text === 'string'
      ? incoming.text
      : typeof incoming.note === 'string'
        ? incoming.note
        : typeof incoming.content === 'string'
          ? incoming.content
          : isPlainOrNoteNode
            ? typeof incoming.prompt === 'string'
              ? incoming.prompt
              : typeof incoming.generateInstruction === 'string'
                ? incoming.generateInstruction
                : typeof incoming.instruction === 'string'
                  ? incoming.instruction
                  : typeof incoming.input === 'string'
                    ? incoming.input
                    : typeof incoming.script === 'string'
                      ? incoming.script
                      : undefined
            : undefined
  if (incomingText !== undefined) {
    merged.text = incomingText
    if (typeof beforeRec.note === 'string' || typeof incoming.note === 'string') {
      working.note = incomingText
    }
  } else if (isPlainOrNoteNode) {
    const curText = typeof merged.text === 'string' ? merged.text.trim() : ''
    if (!curText || curText === '…' || curText === '...' || curText === 'Note…') {
      const fallbackText =
        (typeof working.prompt === 'string' && working.prompt.trim()) ||
        (typeof merged.generateInstruction === 'string' && merged.generateInstruction.trim()) ||
        ''
      if (fallbackText) {
        merged.text = fallbackText
      }
    }
  }

  if (typeof incoming.prompt === 'string') {
    working.prompt = incoming.prompt
  }
  if (typeof incoming.NegativePrompt === 'string' && typeof incoming.negativePrompt !== 'string') {
    working.negativePrompt = incoming.NegativePrompt
  }

  // 生成类节点常用简写参数自动同步到标准 generate* / spatialWorld* 字段
  const incomingInstruction =
    typeof incoming.generateInstruction === 'string'
      ? incoming.generateInstruction
      : typeof incoming.instruction === 'string'
        ? incoming.instruction
        : typeof incoming.prompt === 'string'
          ? incoming.prompt
          : typeof working.prompt === 'string' && !(typeof beforeRec.prompt === 'string')
            ? working.prompt
            : typeof incoming.input === 'string'
              ? incoming.input
              : typeof incoming.script === 'string'
                ? incoming.script
                : node.typeId !== 'note.text' &&
                    typeof incomingText === 'string' &&
                    typeof before.generateInstruction === 'string'
                  ? incomingText
                  : undefined
  if (incomingInstruction !== undefined) {
    merged.generateInstruction = incomingInstruction
  }
  if (
    typeof incoming.systemPrompt === 'string' &&
    typeof incoming.generateSystemPrompt !== 'string'
  ) {
    merged.generateSystemPrompt = incoming.systemPrompt
  }
  const incomingModel =
    typeof incoming.model === 'string'
      ? incoming.model
      : typeof incoming.modelId === 'string'
        ? incoming.modelId
        : typeof working.modelId === 'string' && !(typeof beforeRec.modelId === 'string')
          ? String(working.modelId)
          : undefined
  if (incomingModel !== undefined && typeof incoming.generateModel !== 'string') {
    merged.generateModel = incomingModel
    if (
      (node.typeId === 'asset.spatialWorld' || node.typeId === 'spatialWorld.generate') &&
      typeof incoming.spatialWorldModel !== 'string'
    ) {
      merged.spatialWorldModel = incomingModel
    }
  }
  if (
    typeof incoming.providerInstanceId === 'string' &&
    typeof incoming.generateProviderInstanceId !== 'string'
  ) {
    merged.generateProviderInstanceId = incoming.providerInstanceId
  }
  const incomingAspectRatio =
    typeof incoming.aspectRatio === 'string'
      ? incoming.aspectRatio
      : typeof (merged as Record<string, unknown>).aspectRatio === 'string' &&
          !(typeof (before as Record<string, unknown>).aspectRatio === 'string')
        ? String((merged as Record<string, unknown>).aspectRatio)
        : undefined
  if (incomingAspectRatio !== undefined && typeof incoming.generateAspectRatio !== 'string') {
    merged.generateAspectRatio = incomingAspectRatio
  }
  const incomingResolution =
    typeof incoming.resolution === 'string'
      ? incoming.resolution
      : typeof incoming.size === 'string'
        ? incoming.size
        : undefined
  if (incomingResolution !== undefined && typeof incoming.generateResolution !== 'string') {
    merged.generateResolution = incomingResolution
  }
  if (typeof incoming.quality === 'string' && typeof incoming.generateQuality !== 'string') {
    merged.generateQuality = incoming.quality
  }
  const rawCount = incoming.count ?? incoming.n ?? incoming.imageCount
  if (
    typeof rawCount === 'number' &&
    Number.isFinite(rawCount) &&
    rawCount >= 1 &&
    incoming.generateCount === undefined
  ) {
    merged.generateCount = Math.floor(rawCount)
  }
  const rawDuration =
    incoming.duration ??
    incoming.durationSec ??
    incoming.durationSeconds ??
    ((merged as Record<string, unknown>).durationSec !==
    (before as Record<string, unknown>).durationSec
      ? (merged as Record<string, unknown>).durationSec
      : undefined)
  if (typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0) {
    if (node.typeId === 'asset.sfx') {
      if (incoming.generateSoundDurationSec === undefined) {
        merged.generateSoundDurationSec = rawDuration
      }
    } else if (incoming.generateDuration === undefined) {
      merged.generateDuration = Math.round(rawDuration)
    }
  }
  if (typeof incoming.seed === 'number' && Number.isFinite(incoming.seed)) {
    if (node.typeId === 'asset.spatialWorld') {
      if (incoming.spatialWorldSeed === undefined) {
        merged.spatialWorldSeed = Math.trunc(incoming.seed)
      }
    } else if (incoming.generateSeed === undefined) {
      merged.generateSeed = Math.trunc(incoming.seed)
      if (incoming.generateSeedUseGlobal === undefined && incoming.seedUseGlobal === undefined) {
        merged.generateSeedUseGlobal = false
      }
    }
  }
  if (typeof incoming.transparentBg === 'boolean' && incoming.generateTransparentBg === undefined) {
    merged.generateTransparentBg = incoming.transparentBg
  }
  const rawFormat = incoming.outputFormat ?? incoming.format
  if (typeof rawFormat === 'string' && incoming.generateOutputFormat === undefined) {
    merged.generateOutputFormat = rawFormat.trim().toLowerCase()
  }
  if (typeof incoming.audio === 'boolean' && incoming.generateAudio === undefined) {
    merged.generateAudio = incoming.audio
  }
  if (typeof incoming.voice === 'string' && incoming.generateSpeechVoice === undefined) {
    merged.generateSpeechVoice = incoming.voice
  }
  const rawVoiceProfile =
    incoming.voiceProfile ?? incoming.voiceCharacter ?? incoming.speechCharacter
  if (typeof rawVoiceProfile === 'string' && incoming.generateSpeechCharacter === undefined) {
    merged.generateSpeechCharacter = rawVoiceProfile
  }
  if (
    typeof incoming.referenceAudio === 'string' &&
    incoming.generateSpeechReferenceAudio === undefined
  ) {
    merged.generateSpeechReferenceAudio = incoming.referenceAudio
  }
  if (
    incoming.voices &&
    typeof incoming.voices === 'object' &&
    !Array.isArray(incoming.voices) &&
    incoming.generateDialogueVoices === undefined
  ) {
    merged.generateDialogueVoices = incoming.voices as Record<string, string>
  }
  if (typeof incoming.loop === 'boolean' && incoming.generateSoundLoop === undefined) {
    merged.generateSoundLoop = incoming.loop
  }
  if (
    typeof incoming.promptInfluence === 'number' &&
    Number.isFinite(incoming.promptInfluence) &&
    incoming.generateSoundPromptInfluence === undefined
  ) {
    merged.generateSoundPromptInfluence = incoming.promptInfluence
  }
  if (typeof incoming.lyrics === 'string' && incoming.generateMusicLyrics === undefined) {
    merged.generateMusicLyrics = incoming.lyrics
  }
  if (
    typeof incoming.instrumental === 'boolean' &&
    incoming.generateMusicInstrumental === undefined
  ) {
    merged.generateMusicInstrumental = incoming.instrumental
  }
  if (
    node.typeId === 'asset.model3d' &&
    typeof incoming.style === 'string' &&
    incoming.generateStyle === undefined
  ) {
    merged.generateStyle = incoming.style
  }
  if (
    typeof incoming.panoMode === 'string' &&
    (incoming.panoMode === 'auto' ||
      incoming.panoMode === 'always' ||
      incoming.panoMode === 'never') &&
    incoming.spatialWorldPanoMode === undefined
  ) {
    merged.spatialWorldPanoMode = incoming.panoMode
  }
  if (
    typeof incoming.disableRecaption === 'boolean' &&
    incoming.spatialWorldDisableRecaption === undefined
  ) {
    merged.spatialWorldDisableRecaption = incoming.disableRecaption
  }
  if (node.typeId === 'svg.gen') {
    if (
      typeof incoming.width === 'number' &&
      Number.isFinite(incoming.width) &&
      incoming.svgGenWidth === undefined
    ) {
      merged.svgGenWidth = Math.round(incoming.width)
    }
    if (
      typeof incoming.height === 'number' &&
      Number.isFinite(incoming.height) &&
      incoming.svgGenHeight === undefined
    ) {
      merged.svgGenHeight = Math.round(incoming.height)
    }
    if (typeof incoming.background === 'string' && incoming.svgGenBackground === undefined) {
      if (
        incoming.background === 'white' ||
        incoming.background === 'black' ||
        incoming.background === ''
      ) {
        merged.svgGenBackground = incoming.background
      }
    }
    const ar = incomingAspectRatio ?? merged.generateAspectRatio
    if (
      incoming.svgGenWidth === undefined &&
      incoming.svgGenHeight === undefined &&
      incoming.width === undefined &&
      incoming.height === undefined
    ) {
      if (ar === '16:9') {
        merged.svgGenWidth = 1280
        merged.svgGenHeight = 720
      } else if (ar === '9:16') {
        merged.svgGenWidth = 720
        merged.svgGenHeight = 1280
      }
    }
  }
  if (node.typeId === 'svg.anim') {
    if (
      typeof incoming.frames === 'number' &&
      Number.isFinite(incoming.frames) &&
      incoming.svgFrames === undefined
    ) {
      merged.svgFrames = Math.round(incoming.frames)
    }
    if (
      typeof rawDuration === 'number' &&
      Number.isFinite(rawDuration) &&
      rawDuration >= 0 &&
      incoming.svgDurationSec === undefined
    ) {
      merged.svgDurationSec = rawDuration
    }
    if (
      typeof incoming.width === 'number' &&
      Number.isFinite(incoming.width) &&
      incoming.svgWidth === undefined
    ) {
      merged.svgWidth = Math.round(incoming.width)
    }
    if (
      typeof incoming.height === 'number' &&
      Number.isFinite(incoming.height) &&
      incoming.svgHeight === undefined
    ) {
      merged.svgHeight = Math.round(incoming.height)
    }
    if (typeof incoming.background === 'string' && incoming.svgBackground === undefined) {
      if (
        incoming.background === 'white' ||
        incoming.background === 'black' ||
        incoming.background === ''
      ) {
        merged.svgBackground = incoming.background
      }
    }
    const ar = incomingAspectRatio ?? merged.generateAspectRatio
    if (
      incoming.svgWidth === undefined &&
      incoming.svgHeight === undefined &&
      incoming.width === undefined &&
      incoming.height === undefined
    ) {
      if (ar === '16:9') {
        merged.svgWidth = 1280
        merged.svgHeight = 720
      } else if (ar === '9:16') {
        merged.svgWidth = 720
        merged.svgHeight = 1280
      }
    }
  }

  return merged
}

export interface SmartNodePatchInput {
  title?: string
  x?: number
  y?: number
  w?: number
  h?: number
  locked?: boolean
  preset?: string
  presetId?: string
  params?: Record<string, unknown>
  [extraKey: string]: unknown
}

export interface SmartNodePatchResult {
  title?: string
  x?: number
  y?: number
  w?: number
  h?: number
  locked?: boolean
  params: GraphNodeParams
}

/**
 * 统一节点级补丁入口：同时处理节点顶层属性（title/x/y/w/h/locked）、预设指令与深层 params。
 * 即便调用方把 params 内的字段直接平铺在顶层补丁对象上，也会智能路由到 `params`。
 */
export function applySmartNodePatch(
  node: GraphNode,
  patch: SmartNodePatchInput
): SmartNodePatchResult {
  const result: SmartNodePatchResult = {
    params: { ...(node.params ?? {}) }
  }

  const extraForParams: Record<string, unknown> = {}
  const topLevelReserved = new Set([
    'id',
    'nodeId',
    'op',
    'typeId',
    'category',
    'assetType',
    'ports',
    'params'
  ])

  for (const [rawK, val] of Object.entries(patch)) {
    if (val === undefined || topLevelReserved.has(rawK)) continue
    const normK = SEMANTIC_KEY_ALIASES[rawK.trim()] ?? rawK.trim()
    if (normK === 'title' && typeof val === 'string') {
      result.title = val
    } else if (
      normK === 'x' &&
      typeof val === 'number' &&
      Number.isFinite(val) &&
      !('emotionPad' in (node.params ?? {})) &&
      !('imageCrop' in (node.params ?? {}))
    ) {
      result.x = val
    } else if (
      normK === 'y' &&
      typeof val === 'number' &&
      Number.isFinite(val) &&
      !('emotionPad' in (node.params ?? {})) &&
      !('imageCrop' in (node.params ?? {}))
    ) {
      result.y = val
    } else if (
      normK === 'w' &&
      typeof val === 'number' &&
      Number.isFinite(val) &&
      !('imageCrop' in (node.params ?? {}))
    ) {
      result.w = val
    } else if (
      normK === 'h' &&
      typeof val === 'number' &&
      Number.isFinite(val) &&
      !('imageCrop' in (node.params ?? {}))
    ) {
      result.h = val
    } else if (normK === 'locked' && typeof val === 'boolean') {
      result.locked = val
    } else {
      extraForParams[rawK] = val
    }
  }

  // 若显式传入顶层 x/y/w/h，即使在 emotionPad / imageCrop 节点上也同时记录节点坐标/尺寸变更（当未传 params 时区分）
  if (typeof patch.x === 'number' && Number.isFinite(patch.x) && patch.params !== undefined) {
    result.x = patch.x
    delete extraForParams.x
  }
  if (typeof patch.y === 'number' && Number.isFinite(patch.y) && patch.params !== undefined) {
    result.y = patch.y
    delete extraForParams.y
  }
  if (typeof patch.w === 'number' && Number.isFinite(patch.w) && patch.params !== undefined) {
    result.w = patch.w
    delete extraForParams.w
  }
  if (typeof patch.h === 'number' && Number.isFinite(patch.h) && patch.params !== undefined) {
    result.h = patch.h
    delete extraForParams.h
  }

  const combinedParamsPatch: Record<string, unknown> = {
    ...extraForParams,
    ...(isPlainObject(patch.params) ? patch.params : {})
  }

  result.params = mergeSmartNodeParams(node, combinedParamsPatch)
  return result
}
