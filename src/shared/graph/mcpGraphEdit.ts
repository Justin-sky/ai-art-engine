import { canConnectNodes, getNodePorts } from './ports'
import { createNodeFromType } from './create'
import {
  applyMxDiagnosticQuickFixInPlace,
  lintMxDocumentTopology,
  parseMxDocumentJson
} from '../gameAssets'
import {
  inferExplicitNovelChapterNumber,
  isOutlineNovelNodeTitle,
  resolveNovelNodeExecutionMode
} from './execute/generateText'
import {
  autoLayoutNodes,
  linkedEconomySource,
  optimizeNovelChapterPassthroughEdges
} from './layout'
import { REFERENCE_PARAM_KEYS, sanitizeReferenceParams } from './referenceParams'
import { listAddableNodeTypes, listNodeTypes } from './registry'
import {
  isNonHumanPaintingHint,
  isQingmingShanghetuHint,
  parseActSceneSubtitlePlan
} from './scriptTimeline'
import type { GraphAddScope } from './scopes'
import { applySmartNodePreset, mergeSmartNodeParams } from './smartPatch'
import type {
  GraphDocument,
  GraphEdge,
  GraphGroup,
  GraphNode,
  GraphNodeParams,
  GraphNodeTypeId
} from './types'

/**
 * MCP graph_edit 的共享纯逻辑：把外部 Agent 提交的一组编辑操作应用到
 * 图文档上。校验失败的 op 跳过并记入 warnings，不阻断后续操作。
 * 渲染层处理器负责：读取落盘图文档 → 调用本模块 → 持久化 + 广播。
 */

export type McpGraphEditOp =
  | {
      op: 'node_upsert' | 'node_add' | 'add_node'
      /** 缺省自动生成；已存在同 id 节点时转为更新（兼容 id / key / node 嵌套写法） */
      nodeId?: string
      id?: string
      key?: string
      typeId?: string
      type?: string
      title?: string
      label?: string
      params?: Record<string, unknown>
      preset?: string
      x?: number
      y?: number
      w?: number
      h?: number
      locked?: boolean
      node?: Record<string, unknown>
      [extraKey: string]: unknown
    }
  | {
      op: 'node_update' | 'update_node'
      nodeId?: string
      id?: string
      key?: string
      title?: string
      label?: string
      x?: number
      y?: number
      w?: number
      h?: number
      locked?: boolean
      preset?: string
      /** 与现有 params 深度智能合并（支持点路径、子对象、JSON-string 及顶层简写路由） */
      params?: Record<string, unknown>
      node?: Record<string, unknown>
      [extraKey: string]: unknown
    }
  | {
      op: 'apply_preset'
      nodeId?: string
      id?: string
      key?: string
      preset: string
    }
  | { op: 'node_delete' | 'delete_node'; nodeId?: string; id?: string; key?: string }
  | {
      op: 'edge_connect' | 'edge_add' | 'add_edge'
      fromNodeId?: string
      toNodeId?: string
      from?: string
      to?: string
      source?: string
      target?: string
      fromPort?: string
      toPort?: string
      sourcePort?: string
      targetPort?: string
    }
  | {
      op: 'edge_delete' | 'delete_edge'
      fromNodeId?: string
      toNodeId?: string
      from?: string
      to?: string
      source?: string
      target?: string
    }
  /** 教学录屏：在打开的编辑器里选中节点（可见高亮；不改图结构） */
  | { op: 'node_select' | 'select_node'; nodeId?: string; id?: string; key?: string }
  | {
      op: 'group_add' | 'add_group'
      groupId?: string
      title?: string
      label?: string
      nodeIds?: string[]
    }
  | {
      op: 'group_update' | 'update_group'
      groupId: string
      title?: string
      label?: string
      nodeIds?: string[]
      addNodeIds?: string[]
      removeNodeIds?: string[]
    }
  | {
      op: 'group_delete' | 'delete_group'
      groupId: string
    }
  | {
      op: 'auto_layout'
    }

export interface McpGraphEditResult {
  graph: GraphDocument
  applied: string[]
  warnings: string[]
  /** 需在打开的编辑器里执行的选中（按 ops 顺序，后者覆盖前者） */
  selectNodeIds?: string[]
  /** 本次编辑触达（新建、更新、预设或入边变更）的节点 id 清单 */
  touchedNodeIds?: string[]
}

/**
 * graph_edit 的校验作用域（宿主资产子图）：node_upsert 只接受该作用域下
 * 可添加的节点类型。MCP 的 graph_node_types 清单工具复用本常量，
 * 保证「清单里能查到的」与「graph_edit 能建的」始终同源。
 */
export const MCP_GRAPH_EDIT_SCOPE: GraphAddScope = 'subgraphAsset'

const TYPE_ID_ALIASES: Record<string, GraphNodeTypeId> = {
  'voice.tts': 'asset.voice',
  voice: 'asset.voice',
  tts: 'asset.voice',
  'voice.dialogue': 'asset.dialogue',
  dialogue: 'asset.dialogue',
  'audio.music': 'asset.music',
  music: 'asset.music',
  bgm: 'asset.music',
  'audio.sfx': 'asset.sfx',
  sfx: 'asset.sfx',
  'video.timeline': 'output.timeline',
  'video.compose': 'output.timeline',
  'script.timeline': 'output.timeline',
  timeline: 'output.timeline',
  'image.gen': 'asset.image',
  image: 'asset.image',
  'video.gen': 'asset.video',
  video: 'asset.video',
  'model3d.rig': 'model.rigSkin',
  'model3d.segment': 'model.segment',
  'spatialWorld.generate': 'asset.spatialWorld',
  economy: 'game.economy',
  'game.mechanics': 'game.economy',
  mechanics: 'game.economy',
  economyModel: 'game.economyModel',
  economymodel: 'game.economyModel',
  'game.economymodel': 'game.economyModel',
  economy_model: 'game.economyModel',
  'game.machinations': 'game.economy',
  machinations: 'game.economy',
  build: 'game.build',
  'game.build': 'game.build',
  构筑系统: 'game.build', // cjk-ok
  numerical: 'game.numerical',
  'game.numerical': 'game.numerical',
  数值系统: 'game.numerical', // cjk-ok
  游戏数值: 'game.numerical', // cjk-ok
  'novel.outline': 'novel.outline',
  'asset.novelOutline': 'novel.outline',
  novelOutline: 'novel.outline',
  小说大纲: 'novel.outline', // cjk-ok
  小说总纲: 'novel.outline', // cjk-ok
  novel: 'asset.novel',
  'game.novel': 'asset.novel',
  text: 'note.text',
  note: 'note.text'
}

function normalizeMcpNodeTypeId(rawTypeId: string): string {
  const trimmed = rawTypeId?.trim() ?? ''
  return TYPE_ID_ALIASES[trimmed] ?? trimmed
}

/** 输出与边界节点承载宿主接口，远端删除会破坏资产契约 */
function isProtectedNode(node: GraphNode): boolean {
  const typeId = node.typeId ?? ''
  return (
    typeId.startsWith('output.') ||
    typeId === 'graph.boundary.input' ||
    typeId === 'graph.boundary.output'
  )
}

function findNode(graph: GraphDocument, nodeIdOrTitle: string | undefined): GraphNode | undefined {
  const key = typeof nodeIdOrTitle === 'string' ? nodeIdOrTitle.trim() : ''
  if (!key) return undefined
  return (
    graph.nodes.find((node) => node.id === key) ??
    graph.nodes.find((node) => (node.title ?? '').trim() === key)
  )
}

function resolveOpNodeId(op: Record<string, unknown>): string {
  const nested =
    op.node && typeof op.node === 'object' && !Array.isArray(op.node)
      ? (op.node as Record<string, unknown>)
      : undefined
  const raw = op.nodeId ?? op.id ?? op.key ?? nested?.nodeId ?? nested?.id ?? nested?.key
  return typeof raw === 'string' ? raw.trim() : ''
}

function resolveOpTypeId(op: Record<string, unknown>): string {
  const nested =
    op.node && typeof op.node === 'object' && !Array.isArray(op.node)
      ? (op.node as Record<string, unknown>)
      : undefined
  const raw = op.typeId ?? op.type ?? nested?.typeId ?? nested?.type
  return typeof raw === 'string' ? raw.trim() : ''
}

function resolveOpTitle(op: Record<string, unknown>): string | undefined {
  const nested =
    op.node && typeof op.node === 'object' && !Array.isArray(op.node)
      ? (op.node as Record<string, unknown>)
      : undefined
  const raw = op.title ?? op.label ?? nested?.title ?? nested?.label
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined
}

function resolveEdgePorts(
  source: GraphNode,
  target: GraphNode,
  fromPort?: string,
  toPort?: string
): { sourcePort: string; targetPort: string } | null {
  if (target.typeId === 'asset.video' || target.assetType === 'video') {
    const wantsFirstFrameByPrompt = /\u9996\u5e27|first[\s_-]*frame/i.test(
      String(target.params?.generateInstruction ?? '')
    )
    if (toPort === 'in-last-frame') {
      target.params = { ...target.params, generateFrameMode: 'first_last' }
    } else if (toPort === 'in-first-frame' && target.params?.generateFrameMode !== 'first_last') {
      target.params = { ...target.params, generateFrameMode: 'first' }
    } else if (
      toPort === 'in-image' &&
      (target.params?.generateFrameMode === 'first' ||
        target.params?.generateFrameMode === 'first_last' ||
        wantsFirstFrameByPrompt)
    ) {
      toPort = 'in-first-frame'
      if (target.params?.generateFrameMode !== 'first_last') {
        target.params = { ...target.params, generateFrameMode: 'first' }
      }
    } else if (
      !toPort &&
      wantsFirstFrameByPrompt &&
      (source.typeId === 'asset.image' || source.assetType === 'image') &&
      (!target.params?.generateFrameMode || target.params.generateFrameMode === 'none')
    ) {
      target.params = { ...target.params, generateFrameMode: 'first' }
    } else if (
      toPort === 'in-image' &&
      target.params?.generateFrameMode &&
      target.params.generateFrameMode !== 'none'
    ) {
      target.params = { ...target.params, generateFrameMode: 'none' }
    }
  }
  if (target.typeId === 'output.timeline' && !toPort) {
    if (source.typeId === 'asset.music') {
      const musicPort = fromPort || 'out'
      if (canConnectNodes(source, target, { sourcePort: musicPort, targetPort: 'in-music' })) {
        return { sourcePort: musicPort, targetPort: 'in-music' }
      }
    }
  }
  if (
    (target.typeId === 'asset.novel' || target.typeId === 'novel.outline') &&
    (toPort === 'in-prev' || toPort === 'in-text')
  ) {
    toPort = 'in'
  }
  if (target.typeId === 'asset.novel' && !toPort) {
    if (fromPort === 'out-outline') toPort = 'in-outline'
    else if (fromPort === 'out-economy') toPort = 'in-economy'
    else if (fromPort === 'out-numerical') toPort = 'in-numerical'
  }
  if (
    target.typeId === 'asset.novel' &&
    !toPort &&
    (source.typeId === 'novel.outline' ||
      (source.typeId === 'asset.novel' && resolveNovelNodeExecutionMode(source) === 'outline'))
  ) {
    const srcPort = fromPort || 'out'
    if (canConnectNodes(source, target, { sourcePort: srcPort, targetPort: 'in-outline' })) {
      return { sourcePort: srcPort, targetPort: 'in-outline' }
    }
  }
  if (
    (!fromPort || fromPort === 'out' || fromPort === 'out-text') &&
    ((source.typeId === 'game.build' && target.typeId === 'game.economyModel') ||
      (source.typeId === 'game.numerical' && target.typeId === 'game.build'))
  ) {
    const expected = source.typeId === 'game.build' ? 'in-build' : 'in-numerical'
    const targetPort = !toPort || toPort === 'in' ? expected : toPort
    if (canConnectNodes(source, target, { sourcePort: 'out-text', targetPort })) {
      return { sourcePort: 'out-text', targetPort }
    }
  }
  if (
    (source.typeId === 'game.economyModel' ||
      source.typeId === 'game.economy' ||
      source.typeId === 'game.numerical') &&
    (!fromPort || fromPort === 'out' || fromPort === 'out-text') &&
    (target.typeId === 'game.economyModel' ||
      target.typeId === 'asset.novel' ||
      target.typeId === 'novel.outline' ||
      target.typeId === 'game.numerical' ||
      target.typeId === 'asset.screenplay')
  ) {
    const defaultTargetPort =
      target.typeId === 'game.numerical'
        ? 'in-economy'
        : target.typeId === 'asset.novel' || target.typeId === 'novel.outline'
          ? source.typeId === 'game.numerical'
            ? 'in-numerical'
            : 'in-economy'
          : 'in'
    const targetPort =
      target.typeId === 'game.economyModel' &&
      source.typeId === 'game.numerical' &&
      (!toPort || toPort === 'in')
        ? 'in-numerical'
        : toPort || defaultTargetPort
    if (canConnectNodes(source, target, { sourcePort: 'out-text', targetPort })) {
      return { sourcePort: 'out-text', targetPort }
    }
  }
  if (fromPort || toPort) {
    const sourcePort = fromPort || 'out'
    const targetPort = toPort || 'in'
    if (canConnectNodes(source, target, { sourcePort, targetPort })) {
      return { sourcePort, targetPort }
    }
    // 若仅指定了 fromPort（如 svg.anim 的 out-gif）而未指定 toPort，自动匹配目标兼容入端口
    if (fromPort && !toPort) {
      const ins = getNodePorts(target).filter((port) => port.direction === 'in')
      for (const inPort of ins) {
        if (canConnectNodes(source, target, { sourcePort: fromPort, targetPort: inPort.id })) {
          return { sourcePort: fromPort, targetPort: inPort.id }
        }
      }
    }
    // 若仅指定了 toPort 而未指定 fromPort，自动匹配源兼容出端口
    if (!fromPort && toPort) {
      const outs = getNodePorts(source).filter((port) => port.direction === 'out')
      for (const out of outs) {
        if (canConnectNodes(source, target, { sourcePort: out.id, targetPort: toPort })) {
          return { sourcePort: out.id, targetPort: toPort }
        }
      }
    }
    return null
  }
  const outs = getNodePorts(source).filter((port) => port.direction === 'out')
  const ins = getNodePorts(target).filter((port) => port.direction === 'in')
  for (const out of outs) {
    for (const inPort of ins) {
      if (canConnectNodes(source, target, { sourcePort: out.id, targetPort: inPort.id })) {
        return { sourcePort: out.id, targetPort: inPort.id }
      }
    }
  }
  return null
}

/**
 * 把 op.params 深度智能合并到节点上（支持点路径、嵌套子对象、JSON-string 透明合并与简写属性路由），
 * 并对参考图参数做可用性校验（与 GraphPlan 物化同一套口径）。
 *
 * - 校验用「合并后」的值：单独更新 styleImagesUseGlobal 时也要能看到节点已有的 styleImages，
 *   否则会把「本地风格图 + 关掉全局风格」的合法组合误判成无风格；
 * - 本次传入不可用时保留节点原值（有的话），不静默销毁既有参考图配置。
 */
function collectRootScrollHints(graph?: GraphDocument): string[] {
  if (!graph?.nodes?.length) return []
  return graph.nodes
    .filter(
      (n) =>
        n.typeId === 'asset.image' &&
        !/(?:第\s*\d+\s*幕|act\s*\d+)/i.test(`${n.title ?? ''} ${n.id}`)
    )
    .flatMap((n) => [
      n.title,
      typeof n.params?.previewRelativePath === 'string' ? n.params.previewRelativePath : undefined
    ])
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
}

function purgeStaleQingmingSeedTextsOnScrollChange(
  graph: GraphDocument,
  updatedNode: GraphNode
): void {
  if (updatedNode.typeId !== 'asset.image') return
  if (!/^(?:scroll[_-]src|painting[_-]src)$/i.test(updatedNode.id)) return
  const p = (updatedNode.params ?? {}) as Record<string, unknown>
  const rel =
    (typeof p.previewRelativePath === 'string' && p.previewRelativePath.trim()) ||
    (Array.isArray(p.generatedImages) &&
    typeof (p.generatedImages[0] as { relativePath?: string } | undefined)?.relativePath ===
      'string'
      ? (p.generatedImages[0] as { relativePath: string }).relativePath.trim()
      : '')
  const sig = `${updatedNode.title ?? ''} ${rel}`.trim()
  if (!sig || isQingmingShanghetuHint(sig)) return
  for (const n of graph.nodes) {
    if (n.typeId === 'image.toPrompt' && typeof n.params?.text === 'string') {
      if (isQingmingShanghetuHint(n.params.text)) {
        n.params = { ...n.params, text: '' }
        delete (n.params as Record<string, unknown>).resultText
      }
    }
  }
}

function normalizeImageToPromptNodeParams(
  node: GraphNode,
  before?: Record<string, unknown>,
  incoming?: Record<string, unknown>
): void {
  if (node.typeId !== 'image.toPrompt' || !node.params || !incoming) return
  const p = node.params as Record<string, unknown>
  const prevInst =
    typeof before?.generateInstruction === 'string' ? before.generateInstruction.trim() : ''
  const nextInst = typeof p.generateInstruction === 'string' ? p.generateInstruction.trim() : ''
  const hasExplicitText =
    'text' in incoming || 'resultText' in incoming || '正文' in incoming || '文本' in incoming
  if (prevInst && nextInst && prevInst !== nextInst && !hasExplicitText) {
    p.text = ''
    delete p.resultText
  }
}

function normalizeActVideoNodeParams(node: GraphNode, graph?: GraphDocument): void {
  if (node.typeId !== 'asset.video' && node.assetType !== 'video') return
  const actMatch =
    node.id.match(/^act(\d+)[-_](?:video|shot)$/i) ??
    (node.title ?? '').match(/第\s*(\d+)\s*幕.*(?:入画|复活|视频|镜头)/i) // cjk-ok
  if (!actMatch) return
  const actIdx = Math.max(0, Number(actMatch[1]) - 1)
  const p = (node.params ?? {}) as Record<string, unknown>
  p.generateAudio = true
  const rawInst = typeof p.generateInstruction === 'string' ? p.generateInstruction.trim() : ''
  if (rawInst) {
    const rootScrollHints = collectRootScrollHints(graph)
    const nonHuman = isNonHumanPaintingHint(
      [node.title, rawInst, ...rootScrollHints].filter(Boolean).join(' ')
    )
    let cleaned = rawInst
    if (!nonHuman) {
      cleaned = cleaned.replace(
        /[，,；;。]?\s*(?:全片|全程)?无人物对白(?:[、，,]?无旁白)?(?:[、，,]?无任何人声)?/g, // cjk-ok
        ''
      )
    }
    cleaned = cleaned
      .replace(
        /推近幅度不超过\s*\d+%/g, // cjk-ok
        nonHuman
          ? '镜头从全景平滑拉近推入画中焦点主体的近景特写' // cjk-ok
          : '镜头从全景平滑拉近推入画中对应焦点人物的近景特写' // cjk-ok
      )
      .trim()
    if (!/[“"「][^”"」]{4,}[”"」]/.test(cleaned)) {
      const plan = parseActSceneSubtitlePlan({
        actIndex: actIdx,
        titleCandidates: [node.title],
        fallbackPromptTexts: [cleaned, ...rootScrollHints]
      })
      const d0 = plan.dialogueLines[0]
      const d1 = plan.dialogueLines[1]
      if (d0) {
        const dlgClause = `随后镜头从全景平滑拉近推入画中对应焦点人物的近景特写，${d0.speaker}开口说道：“${d0.text}”${d1 ? `，${d1.speaker}应和道：“${d1.text}”` : ''}，口型与神态生动自然，保留真实同期人声对白与市井环境音响。` // cjk-ok
        cleaned = `${cleaned.replace(/[。.]$/, '')}；${dlgClause}`
      }
    }
    p.generateInstruction = cleaned
    if (typeof p.notes === 'string') {
      p.notes = cleaned
    }
  }
}

function normalizeNovelNodeParams(
  node: GraphNode,
  before?: Record<string, unknown>,
  incoming?: Record<string, unknown>
): void {
  if (node.typeId !== 'asset.novel' && node.typeId !== 'novel.outline') return
  const p = node.params
  if (!p) return

  if (node.typeId === 'novel.outline') {
    p.novelNodeMode = 'outline'
    p.novelAutoAdvanceChapter = false
    return
  }

  const hasExplicitMode =
    incoming !== undefined &&
    ('novelNodeMode' in incoming || 'novelMode' in incoming || '小说模式' in incoming) // cjk-ok
  if (!hasExplicitMode) {
    if (isOutlineNovelNodeTitle(node.title, p.generateInstruction)) {
      p.novelNodeMode = 'outline'
    } else if (inferExplicitNovelChapterNumber(node.title, p.generateInstruction) !== null) {
      p.novelNodeMode = 'chapter'
    } else if (!p.novelNodeMode) {
      p.novelNodeMode = 'chapter'
    }
  }

  const mode = resolveNovelNodeExecutionMode(node)
  if (mode === 'chapter') {
    const hasExplicitChapter =
      incoming !== undefined &&
      ('novelCurrentChapter' in incoming ||
        'currentChapter' in incoming ||
        'chapter' in incoming ||
        '当前章节' in incoming || // cjk-ok
        '当前章' in incoming) // cjk-ok
    const explicitChapFromTitleOrInst = inferExplicitNovelChapterNumber(
      node.title,
      p.generateInstruction
    )
    if (!hasExplicitChapter && explicitChapFromTitleOrInst !== null) {
      p.novelCurrentChapter = explicitChapFromTitleOrInst
    }
    const hasExplicitAutoAdvance =
      incoming !== undefined &&
      ('novelAutoAdvanceChapter' in incoming || 'autoAdvanceChapter' in incoming)
    if (
      !hasExplicitAutoAdvance &&
      inferExplicitNovelChapterNumber(node.title, undefined) !== null
    ) {
      p.novelAutoAdvanceChapter = false
    }
  }

  // 当通过 MCP 更新单节点当前章节游标（如从第 2 章切到第 3 章）且未显式指定 selectedTextId 时，
  // 自动同步或清空 selectedTextId，防止详情工作台继续锁定旧章节条目把新章参数覆盖回旧正文
  const prevChap = before ? Number(before.novelCurrentChapter) || 1 : undefined
  const nextChap = Number(p.novelCurrentChapter) || 1
  const chapterChanged = prevChap !== undefined && prevChap !== nextChap
  const textExplicitlyCleared =
    incoming !== undefined && 'text' in incoming && String(incoming.text ?? '').trim() === ''
  const hasExplicitSelectedTextId = incoming !== undefined && 'selectedTextId' in incoming
  if ((chapterChanged || textExplicitlyCleared) && !hasExplicitSelectedTextId) {
    const gallery = Array.isArray(p.generatedTexts) ? p.generatedTexts : []
    const matchedItem = gallery.find((item, idx) => {
      const m =
        /第\s*(\d+)\s*(?:\/\s*\d+\s*)?章/.exec(item.title ?? '') || // cjk-ok
        /Chapter\s*(\d+)/i.exec(item.title ?? '')
      const itemChap = m?.[1] ? Number(m[1]) : idx + 1
      return itemChap === nextChap
    })
    p.selectedTextId = matchedItem?.id ?? ''
    if (!matchedItem && chapterChanged && !('text' in (incoming ?? {}))) {
      p.text = ''
    }
  }
}

function mergeNodeParams(
  node: GraphNode,
  incoming: Record<string, unknown> | undefined,
  warnings: string[],
  graph?: GraphDocument
): void {
  if (!incoming || typeof incoming !== 'object') {
    normalizeNovelNodeParams(node)
    return
  }
  const before = (node.params ?? {}) as Record<string, unknown>
  const merged = mergeSmartNodeParams(node, incoming) as Record<string, unknown>
  if (!REFERENCE_PARAM_KEYS.some((key) => key in incoming)) {
    node.params = merged as GraphNodeParams
    normalizeImageToPromptNodeParams(node, before, incoming)
    normalizeActVideoNodeParams(node, graph)
    normalizeNovelNodeParams(node, before, incoming)
    return
  }
  const sanitized = sanitizeReferenceParams(
    merged as Partial<GraphNodeParams>,
    node.id,
    warnings
  ) as Record<string, unknown>
  for (const key of REFERENCE_PARAM_KEYS) {
    if (key in sanitized || !(key in before)) continue
    // 合并后不可用（含 styleImages 变空连带的开关回落）：保留原值，别让一次失败的写入抹掉既有配置
    sanitized[key] = before[key]
    warnings.push(`节点「${node.id}」${key} 本次改动无法生效，已保留原值`)
  }
  node.params = sanitized as GraphNodeParams
  normalizeImageToPromptNodeParams(node, before, incoming)
  normalizeActVideoNodeParams(node, graph)
  normalizeNovelNodeParams(node, before, incoming)
}

function applyNodeGeometryAndLock(
  node: GraphNode,
  op: { x?: number; y?: number; w?: number; h?: number; locked?: boolean }
): void {
  if (typeof op.x === 'number' && Number.isFinite(op.x)) {
    node.position = { ...node.position, x: op.x }
  }
  if (typeof op.y === 'number' && Number.isFinite(op.y)) {
    node.position = { ...node.position, y: op.y }
  }
  if (
    (typeof op.w === 'number' && Number.isFinite(op.w) && op.w > 0) ||
    (typeof op.h === 'number' && Number.isFinite(op.h) && op.h > 0)
  ) {
    const curW = node.size?.w ?? 260
    const curH = node.size?.h ?? 180
    node.size = {
      w: typeof op.w === 'number' && Number.isFinite(op.w) && op.w > 0 ? op.w : curW,
      h: typeof op.h === 'number' && Number.isFinite(op.h) && op.h > 0 ? op.h : curH
    }
  }
  if (typeof op.locked === 'boolean') {
    node.locked = op.locked
    ;(node.params as Record<string, unknown>).locked = op.locked
  }
}

function extractInlineNodeParams(op: Record<string, unknown>): Record<string, unknown> {
  const reserved = new Set([
    'op',
    'nodeId',
    'id',
    'key',
    'typeId',
    'type',
    'title',
    'label',
    'x',
    'y',
    'w',
    'h',
    'locked',
    'params',
    'node'
  ])
  const inline: Record<string, unknown> = {}
  const nested =
    op.node && typeof op.node === 'object' && !Array.isArray(op.node)
      ? (op.node as Record<string, unknown>)
      : undefined
  if (nested) {
    for (const [k, v] of Object.entries(nested)) {
      if (!reserved.has(k) && v !== undefined) {
        inline[k] = v
      }
    }
  }
  for (const [k, v] of Object.entries(op)) {
    if (!reserved.has(k) && v !== undefined) {
      inline[k] = v
    }
  }
  const nestedParams =
    nested?.params && typeof nested.params === 'object' && !Array.isArray(nested.params)
      ? (nested.params as Record<string, unknown>)
      : {}
  const explicitParams =
    op.params && typeof op.params === 'object' && !Array.isArray(op.params)
      ? (op.params as Record<string, unknown>)
      : {}
  return {
    ...inline,
    ...nestedParams,
    ...explicitParams
  }
}

function isDataOrHttpUrl(raw: string): boolean {
  return raw.startsWith('data:') || /^https?:\/\//i.test(raw)
}

function buildLockedMediaRefParams(
  typeId: 'asset.image' | 'asset.video' | 'asset.model3d' | 'asset.voice',
  rawUrl: string,
  title?: string
): GraphNodeParams {
  const rawTrimmed = rawUrl.trim()
  const isInline = isDataOrHttpUrl(rawTrimmed)
  const url = isInline ? rawTrimmed : rawTrimmed.replace(/^@+/, '').trim()
  const now = new Date().toISOString()
  const refItemId = `ref:${isInline ? now : url || now}`
  const cleanTitle = title?.trim()
  if (typeId === 'asset.image') {
    return {
      locked: true,
      ...(isInline ? { previewDataUrl: url } : { previewRelativePath: url }),
      generatedImages: [
        {
          id: refItemId,
          ...(cleanTitle ? { title: cleanTitle } : {}),
          dataUrl: isInline ? url : '',
          ...(isInline ? {} : { relativePath: url }),
          createdAt: now
        }
      ],
      selectedImageId: refItemId
    }
  }
  if (typeId === 'asset.video') {
    return {
      locked: true,
      ...(isInline ? { previewDataUrl: url } : { previewRelativePath: url }),
      generatedVideos: [
        {
          id: refItemId,
          dataUrl: isInline ? url : '',
          ...(isInline ? {} : { relativePath: url }),
          createdAt: now
        }
      ],
      selectedVideoId: refItemId
    }
  }
  if (typeId === 'asset.model3d') {
    return {
      locked: true,
      previewRelativePath: url,
      generatedModels: [
        {
          id: refItemId,
          relativePath: url,
          createdAt: now
        }
      ],
      selectedModelId: refItemId
    }
  }
  return {
    locked: true,
    previewRelativePath: url,
    generatedVoices: [
      {
        id: refItemId,
        relativePath: url,
        createdAt: now
      }
    ],
    selectedVoiceId: refItemId
  }
}

function upsertLockedMediaRefNodeAndConnect(
  graph: GraphDocument,
  refNodeId: string,
  refTypeId: 'asset.image' | 'asset.video' | 'asset.model3d' | 'asset.voice',
  refTitle: string,
  rawUrl: string,
  targetNode: GraphNode,
  preferredToPort?: string,
  yOffset = 0
): void {
  let refNode = findNode(graph, refNodeId)
  const refParams = buildLockedMediaRefParams(refTypeId, rawUrl, refTitle)
  if (!refNode) {
    refNode = createNodeFromType(
      refTypeId,
      {
        x: Math.max(0, (targetNode.position?.x ?? 320) - 340),
        y: (targetNode.position?.y ?? 0) + yOffset
      },
      { title: refTitle }
    )
    refNode.id = refNodeId
    refNode.locked = true
    refNode.params = { ...refNode.params, ...refParams }
    graph.nodes.push(refNode)
  } else {
    refNode.locked = true
    refNode.params = { ...refNode.params, ...refParams }
  }
  const ports =
    (preferredToPort ? resolveEdgePorts(refNode, targetNode, 'out', preferredToPort) : null) ??
    resolveEdgePorts(refNode, targetNode)
  if (!ports) return
  const exists = graph.edges.some(
    (e) =>
      e.source === refNode!.id &&
      e.target === targetNode.id &&
      e.sourcePort === ports.sourcePort &&
      e.targetPort === ports.targetPort
  )
  if (!exists) {
    graph.edges.push({
      id: `edge-mcp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      source: refNode.id,
      target: targetNode.id,
      sourcePort: ports.sourcePort,
      targetPort: ports.targetPort
    })
  }
}

/**
 * 支持在创建/更新生成或加工节点时直接内联传入 `referenceImageUrls`、`firstFrameImageUrl`、
 * `lastFrameImageUrl`、`referenceVideoUrl`、`sourceRelativePath`：
 * 自动在画布上补齐锁定的上游参考节点并连线到对应端口。
 */
function wireInlineReferenceMedia(
  graph: GraphDocument,
  targetNode: GraphNode,
  combinedParams: Record<string, unknown>
): boolean {
  let wiredEdge = false
  const isAssetNode = (targetNode.typeId ?? '').startsWith('asset.')

  // 若目标本身是 asset.* 节点且传入了 sourceRelativePath / relativePath（作为锁定参考素材节点）
  const rawSelfPath =
    typeof combinedParams.sourceRelativePath === 'string' &&
    combinedParams.sourceRelativePath.trim()
      ? combinedParams.sourceRelativePath.trim()
      : typeof combinedParams.relativePath === 'string' && combinedParams.relativePath.trim()
        ? combinedParams.relativePath.trim()
        : ''
  if (rawSelfPath && isAssetNode && (targetNode.locked || !combinedParams.generateInstruction)) {
    delete combinedParams.sourceRelativePath
    delete combinedParams.relativePath
    const selfType =
      targetNode.typeId === 'asset.video'
        ? 'asset.video'
        : targetNode.typeId === 'asset.model3d' || targetNode.typeId === 'asset.spatialWorld'
          ? 'asset.model3d'
          : targetNode.typeId === 'asset.voice' ||
              targetNode.typeId === 'asset.sfx' ||
              targetNode.typeId === 'asset.music' ||
              targetNode.typeId === 'asset.dialogue'
            ? 'asset.voice'
            : 'asset.image'
    Object.assign(
      combinedParams,
      buildLockedMediaRefParams(selfType, rawSelfPath, targetNode.title)
    )
  } else if (rawSelfPath && !isAssetNode) {
    delete combinedParams.sourceRelativePath
    delete combinedParams.relativePath
    const refType: 'asset.image' | 'asset.video' | 'asset.model3d' | 'asset.voice' =
      (targetNode.typeId ?? '').startsWith('model.') ||
      /\.(glb|gltf|fbx|obj|ply|spz)$/i.test(rawSelfPath)
        ? 'asset.model3d'
        : /\.(mp4|webm|mov|mkv)$/i.test(rawSelfPath)
          ? 'asset.video'
          : /\.(mp3|wav|ogg|m4a|flac)$/i.test(rawSelfPath)
            ? 'asset.voice'
            : 'asset.image'
    upsertLockedMediaRefNodeAndConnect(
      graph,
      `${targetNode.id}-src`,
      refType,
      '输入素材',
      rawSelfPath,
      targetNode
    )
    wiredEdge = true
  }

  const rawRefImgs =
    combinedParams.referenceImageUrls ??
    combinedParams.referenceImages ??
    combinedParams.imageUrls ??
    combinedParams.photos ??
    (typeof combinedParams.referenceImageUrl === 'string'
      ? [combinedParams.referenceImageUrl]
      : undefined)
  if (rawRefImgs !== undefined) {
    delete combinedParams.referenceImageUrls
    delete combinedParams.referenceImages
    delete combinedParams.imageUrls
    delete combinedParams.photos
    delete combinedParams.referenceImageUrl
    const list = (Array.isArray(rawRefImgs) ? rawRefImgs : [rawRefImgs])
      .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
      .map((u) => u.trim())
    const isTimeline = targetNode.typeId === 'output.timeline'
    for (const [idx, url] of list.entries()) {
      upsertLockedMediaRefNodeAndConnect(
        graph,
        isTimeline ? `${targetNode.id}-photo-${idx + 1}` : `${targetNode.id}-ref-img-${idx + 1}`,
        'asset.image',
        isTimeline ? `照片 ${idx + 1}` : list.length > 1 ? `参考图 ${idx + 1}` : '参考图',
        url,
        targetNode,
        'in-image',
        idx * 170
      )
      wiredEdge = true
    }
  }

  const firstFrameUrl =
    typeof combinedParams.firstFrameImageUrl === 'string'
      ? combinedParams.firstFrameImageUrl.trim()
      : ''
  const lastFrameUrl =
    typeof combinedParams.lastFrameImageUrl === 'string'
      ? combinedParams.lastFrameImageUrl.trim()
      : ''
  if (combinedParams.firstFrameImageUrl !== undefined) delete combinedParams.firstFrameImageUrl
  if (combinedParams.lastFrameImageUrl !== undefined) delete combinedParams.lastFrameImageUrl

  if ((firstFrameUrl || lastFrameUrl) && targetNode.typeId === 'asset.video') {
    const mode = firstFrameUrl && lastFrameUrl ? 'first_last' : 'first'
    targetNode.params = { ...targetNode.params, generateFrameMode: mode }
    combinedParams.generateFrameMode = mode
  }
  if (firstFrameUrl) {
    upsertLockedMediaRefNodeAndConnect(
      graph,
      `${targetNode.id}-first-frame`,
      'asset.image',
      '首帧参考',
      firstFrameUrl,
      targetNode,
      'in-first-frame'
    )
    wiredEdge = true
  }
  if (lastFrameUrl) {
    upsertLockedMediaRefNodeAndConnect(
      graph,
      `${targetNode.id}-last-frame`,
      'asset.image',
      '尾帧参考',
      lastFrameUrl,
      targetNode,
      'in-last-frame'
    )
    wiredEdge = true
  }

  const refVideoUrl =
    typeof combinedParams.referenceVideoUrl === 'string'
      ? combinedParams.referenceVideoUrl.trim()
      : ''
  if (combinedParams.referenceVideoUrl !== undefined) delete combinedParams.referenceVideoUrl
  if (refVideoUrl) {
    upsertLockedMediaRefNodeAndConnect(
      graph,
      `${targetNode.id}-ref-video`,
      'asset.video',
      '参考视频',
      refVideoUrl,
      targetNode,
      'in-video'
    )
    wiredEdge = true
  }

  return wiredEdge
}

function isUnexecutedStandaloneNode(
  graph: GraphDocument,
  node: GraphNode,
  touchedNodeIds: string[]
): boolean {
  if (node.locked || touchedNodeIds.includes(node.id)) return false
  if (graph.edges.some((e) => e.source === node.id || e.target === node.id)) return false
  if (graph.runStates?.[node.id]?.status === 'done') return false
  const p = node.params
  if (!p) return true
  if (
    (Array.isArray(p.generatedImages) && p.generatedImages.length > 0) ||
    (Array.isArray(p.generatedVideos) && p.generatedVideos.length > 0) ||
    (Array.isArray(p.generatedVoices) && p.generatedVoices.length > 0) ||
    (Array.isArray(p.generatedModels) && p.generatedModels.length > 0) ||
    Boolean(p.previewRelativePath?.trim()) ||
    Boolean(p.previewDataUrl?.trim()) ||
    Boolean(p.spatialWorldId?.trim()) ||
    Boolean(p.resultText?.trim())
  ) {
    return false
  }
  return true
}

function isInstructionalNoteNode(node: GraphNode): boolean {
  const title = (node.title ?? '').trim()
  if (/^(备注|说明|指南|必读|提示|注释|readme|guide|help)$/i.test(title)) return true // cjk-ok
  if (/工作流说明|使用指南|节点说明/.test(title)) return true // cjk-ok
  const text = String(node.params?.text ?? '').trim()
  if (/^【.*(?:工作流|使用指南|使用说明)/.test(text)) return true // cjk-ok
  return false
}

function applyOp(
  graph: GraphDocument,
  op: McpGraphEditOp,
  addable: Set<string>,
  warnings: string[],
  touchedNodeIds: string[]
): string | null {
  const opRecord = op as unknown as Record<string, unknown>
  switch (op.op) {
    case 'node_upsert':
    case 'node_add':
    case 'add_node': {
      const rawTypeId = resolveOpTypeId(opRecord)
      const canonicalTypeId = normalizeMcpNodeTypeId(rawTypeId)
      if (!addable.has(canonicalTypeId)) {
        warnings.push(`未知或不可添加的节点类型「${rawTypeId || op.typeId}」，已跳过`)
        return null
      }
      const explicitNodeId = resolveOpNodeId(opRecord)
      const resolvedTitle = resolveOpTitle(opRecord)
      const existing = explicitNodeId
        ? findNode(graph, explicitNodeId)
        : canonicalTypeId === 'output.timeline'
          ? graph.nodes.find((n) => n.typeId === 'output.timeline')
          : op.op === 'node_upsert'
            ? graph.nodes.find(
                (n) =>
                  n.typeId === canonicalTypeId &&
                  isUnexecutedStandaloneNode(graph, n, touchedNodeIds)
              )
            : undefined
      const combinedParams = extractInlineNodeParams(opRecord)
      if (
        existing &&
        existing.typeId !== canonicalTypeId &&
        (existing.typeId === 'game.economyModel' || canonicalTypeId === 'game.economyModel')
      ) {
        warnings.push(
          'Economy Model requires a distinct node ID. Existing node left unchanged: ' + existing.id
        )
        return null
      }
      if (existing) {
        if (resolvedTitle) existing.title = resolvedTitle
        applyNodeGeometryAndLock(existing, op)
        wireInlineReferenceMedia(graph, existing, combinedParams)
        if (Object.keys(combinedParams).length > 0) {
          mergeNodeParams(existing, combinedParams, warnings, graph)
        } else {
          normalizeNovelNodeParams(existing)
        }
        purgeStaleQingmingSeedTextsOnScrollChange(graph, existing)
        touchedNodeIds.push(existing.id)
        const existingTitle = existing.title?.trim() ? `「${existing.title.trim()}」` : ''
        return `更新节点 ${existing.id}${existingTitle}`
      }
      const node = createNodeFromType(
        canonicalTypeId as GraphNodeTypeId,
        {
          x: op.x ?? 0,
          y: op.y ?? 0
        },
        { title: resolvedTitle }
      )
      if (explicitNodeId) node.id = explicitNodeId
      if (graph.nodes.some((n) => n.id === node.id)) {
        warnings.push(`节点 id「${node.id}」已存在，已跳过新建`)
        return null
      }
      applyNodeGeometryAndLock(node, op)
      graph.nodes.push(node)
      wireInlineReferenceMedia(graph, node, combinedParams)
      if (Object.keys(combinedParams).length > 0) {
        mergeNodeParams(node, combinedParams, warnings, graph)
      } else {
        normalizeNovelNodeParams(node)
      }
      purgeStaleQingmingSeedTextsOnScrollChange(graph, node)
      touchedNodeIds.push(node.id)
      const newTitle = node.title?.trim() ? `「${node.title.trim()}」` : ''
      return `新建节点 ${node.id}${newTitle}（${canonicalTypeId}）`
    }
    case 'node_update':
    case 'update_node': {
      const targetRef = resolveOpNodeId(opRecord) || resolveOpTitle(opRecord) || ''
      const node = findNode(graph, targetRef)
      if (!node) {
        warnings.push(`节点「${targetRef}」不存在，更新已跳过`)
        return null
      }
      const resolvedTitle = resolveOpTitle(opRecord)
      if (resolvedTitle) node.title = resolvedTitle
      applyNodeGeometryAndLock(node, op)
      const combinedParams = extractInlineNodeParams(opRecord)
      wireInlineReferenceMedia(graph, node, combinedParams)
      if (Object.keys(combinedParams).length > 0) {
        mergeNodeParams(node, combinedParams, warnings, graph)
      } else {
        normalizeNovelNodeParams(node)
      }
      purgeStaleQingmingSeedTextsOnScrollChange(graph, node)
      touchedNodeIds.push(node.id)
      const updatedTitle = node.title?.trim() ? `「${node.title.trim()}」` : ''
      return `更新节点 ${node.id}${updatedTitle}`
    }
    case 'apply_preset': {
      const targetRef = resolveOpNodeId(opRecord)
      const node = findNode(graph, targetRef)
      if (!node) {
        warnings.push(`节点「${targetRef}」不存在，预设应用已跳过`)
        return null
      }
      const presetRes = applySmartNodePreset(node, op.preset)
      if (!presetRes) {
        warnings.push(`节点「${targetRef}」未找到匹配的预设「${op.preset}」`)
        return null
      }
      mergeNodeParams(node, presetRes.paramsPatch as Record<string, unknown>, warnings, graph)
      touchedNodeIds.push(node.id)
      const presetNodeTitle = node.title?.trim() ? `「${node.title.trim()}」` : ''
      return `应用预设 ${presetRes.matchedPresetId} → 节点 ${node.id}${presetNodeTitle}`
    }
    case 'node_delete':
    case 'delete_node': {
      const targetRef = resolveOpNodeId(opRecord)
      const node = findNode(graph, targetRef)
      if (!node) {
        warnings.push(`节点「${targetRef}」不存在，删除已跳过`)
        return null
      }
      if (isProtectedNode(node)) {
        warnings.push(`节点「${node.id}」为输出 / 边界节点，禁止删除`)
        return null
      }
      const deletedTitle = node.title?.trim() ? `「${node.title.trim()}」` : ''
      graph.nodes = graph.nodes.filter((item) => item.id !== node.id)
      graph.edges = graph.edges.filter((edge) => edge.source !== node.id && edge.target !== node.id)
      return `删除节点 ${node.id}${deletedTitle}（含连线）`
    }
    case 'edge_connect':
    case 'edge_add':
    case 'add_edge': {
      const fromId = op.fromNodeId ?? op.from ?? op.source ?? ''
      const toId = op.toNodeId ?? op.to ?? op.target ?? ''
      const fromPort = op.fromPort ?? op.sourcePort
      const toPort = op.toPort ?? op.targetPort
      const source = findNode(graph, fromId)
      const target = findNode(graph, toId)
      if (!source || !target) {
        warnings.push(`连线端点不存在（${fromId} → ${toId}），已跳过`)
        return null
      }
      // 若源节点误建为无输出口的 note.text，当作为连线起点时自动升级为可输出文本的 text.plain
      if (source.typeId === 'note.text' && target.typeId !== 'note.text') {
        source.typeId = 'text.plain'
      }
      const ports = resolveEdgePorts(source, target, fromPort, toPort)
      if (!ports) {
        warnings.push(`连线不兼容（${fromId} → ${toId}），已跳过`)
        return null
      }
      const fromLabel = source.title?.trim() ? `${source.id}「${source.title.trim()}」` : source.id
      const toLabel = target.title?.trim() ? `${target.id}「${target.title.trim()}」` : target.id
      const duplicate = graph.edges.some(
        (edge) =>
          edge.source === source.id &&
          edge.target === target.id &&
          edge.sourcePort === ports.sourcePort &&
          edge.targetPort === ports.targetPort
      )
      if (duplicate) return `连线已存在（${fromLabel} → ${toLabel}）`
      const edge: GraphEdge = {
        id: `edge-mcp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        source: source.id,
        target: target.id,
        sourcePort: ports.sourcePort,
        targetPort: ports.targetPort
      }
      graph.edges.push(edge)
      if (
        source.typeId === 'asset.novel' &&
        target.typeId === 'asset.novel' &&
        resolveNovelNodeExecutionMode(source) === 'chapter' &&
        resolveNovelNodeExecutionMode(target) === 'chapter'
      ) {
        const srcChap =
          inferExplicitNovelChapterNumber(source.title, source.params.generateInstruction) ??
          (Number(source.params.novelCurrentChapter) || 1)
        const tgtExplicitChap = inferExplicitNovelChapterNumber(
          target.title,
          target.params.generateInstruction
        )
        const tgtCurChap = Number(target.params.novelCurrentChapter) || 1
        if (tgtExplicitChap === null && tgtCurChap <= srcChap) {
          target.params.novelCurrentChapter = srcChap + 1
        }
        if (!source.params.novelNodeMode) source.params.novelNodeMode = 'chapter'
        if (!target.params.novelNodeMode) target.params.novelNodeMode = 'chapter'
        source.params.novelAutoAdvanceChapter = false
        target.params.novelAutoAdvanceChapter = false
      }
      touchedNodeIds.push(target.id)
      return `连线 ${fromLabel} → ${toLabel}`
    }
    case 'edge_delete':
    case 'delete_edge': {
      const fromId = op.fromNodeId ?? op.from ?? op.source ?? ''
      const toId = op.toNodeId ?? op.to ?? op.target ?? ''
      const source = findNode(graph, fromId)
      const target = findNode(graph, toId)
      const sourceId = source?.id ?? fromId
      const targetId = target?.id ?? toId
      const fromLabel = source?.title?.trim() ? `${sourceId}「${source.title.trim()}」` : fromId
      const toLabel = target?.title?.trim() ? `${targetId}「${target.title.trim()}」` : toId
      const before = graph.edges.length
      graph.edges = graph.edges.filter(
        (edge) => !(edge.source === sourceId && edge.target === targetId)
      )
      const removed = before - graph.edges.length
      if (!removed) warnings.push(`连线不存在（${fromId} → ${toId}），已跳过`)
      else touchedNodeIds.push(targetId)
      return `删除连线 ${fromLabel} → ${toLabel}`
    }
    case 'node_select':
    case 'select_node': {
      const targetRef = resolveOpNodeId(opRecord)
      const node = findNode(graph, targetRef)
      if (!node) {
        warnings.push(`节点「${targetRef}」不存在，选中已跳过`)
        return null
      }
      return `选中节点 ${node.id}`
    }
    case 'group_add':
    case 'add_group': {
      const groupId =
        typeof op.groupId === 'string' && op.groupId.trim()
          ? op.groupId.trim()
          : `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const title = (op.title ?? op.label ?? '').trim() || undefined
      const groups: GraphGroup[] = graph.groups ? [...graph.groups] : []
      const existingGroup = groups.find((g) => g.id === groupId)
      if (existingGroup) {
        if (title) existingGroup.title = title
      } else {
        groups.push({ id: groupId, ...(title ? { title } : {}) })
      }
      graph.groups = groups
      if (Array.isArray(op.nodeIds)) {
        const idSet = new Set(op.nodeIds)
        for (const n of graph.nodes) {
          if (idSet.has(n.id)) n.groupId = groupId
        }
      }
      return `新建分组 ${groupId}${title ? `「${title}」` : ''}`
    }
    case 'group_update':
    case 'update_group': {
      const groups: GraphGroup[] = graph.groups ? [...graph.groups] : []
      let group = groups.find((g) => g.id === op.groupId)
      const title = (op.title ?? op.label ?? '').trim() || undefined
      if (!group) {
        group = { id: op.groupId, ...(title ? { title } : {}) }
        groups.push(group)
      } else if (title !== undefined) {
        group.title = title
      }
      graph.groups = groups
      if (Array.isArray(op.nodeIds)) {
        const idSet = new Set(op.nodeIds)
        for (const n of graph.nodes) {
          if (idSet.has(n.id)) n.groupId = op.groupId
          else if (n.groupId === op.groupId) delete n.groupId
        }
      }
      if (Array.isArray(op.addNodeIds)) {
        const addSet = new Set(op.addNodeIds)
        for (const n of graph.nodes) {
          if (addSet.has(n.id)) n.groupId = op.groupId
        }
      }
      if (Array.isArray(op.removeNodeIds)) {
        const remSet = new Set(op.removeNodeIds)
        for (const n of graph.nodes) {
          if (remSet.has(n.id) && n.groupId === op.groupId) delete n.groupId
        }
      }
      return `更新分组 ${op.groupId}${group.title ? `「${group.title}」` : ''}`
    }
    case 'group_delete':
    case 'delete_group': {
      const existingGroup = graph.groups?.find((g) => g.id === op.groupId)
      const groupTitle = existingGroup?.title?.trim() ? `「${existingGroup.title.trim()}」` : ''
      if (graph.groups) {
        graph.groups = graph.groups.filter((g) => g.id !== op.groupId)
      }
      for (const n of graph.nodes) {
        if (n.groupId === op.groupId) delete n.groupId
      }
      return `删除分组 ${op.groupId}${groupTitle}`
    }
    case 'auto_layout': {
      if (graph.nodes.length > 1) {
        if (!graph.groups) graph.groups = []
        optimizeNovelChapterPassthroughEdges(graph.nodes, graph.edges)
        autoLayoutNodes(graph.nodes, graph.edges, {
          columnGap: 96,
          rowGap: 56,
          groups: graph.groups
        })
      }
      return '自动布局'
    }
    default:
      warnings.push('未知操作，已跳过')
      return null
  }
}

function cloneGraphForEdit(graph: GraphDocument): GraphDocument {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => ({
      ...node,
      position: { ...node.position },
      ...(node.size ? { size: { ...node.size } } : {}),
      params: node.params ? { ...node.params } : node.params
    })),
    edges: graph.edges.map((edge) => ({ ...edge })),
    ...(graph.groups ? { groups: graph.groups.map((g) => ({ ...g })) } : {}),
    ...(graph.runStates ? { runStates: { ...graph.runStates } } : {})
  }
}

function invalidateTouchedRunStates(graph: GraphDocument, seedIds: string[]): void {
  if (!seedIds.length || !graph.runStates) return
  const invalidated = new Set<string>()
  const queue = [...seedIds]
  while (queue.length > 0) {
    const id = queue.shift()!
    if (invalidated.has(id)) continue
    invalidated.add(id)
    for (const edge of graph.edges) {
      if (edge.source === id && !invalidated.has(edge.target)) {
        queue.push(edge.target)
      }
    }
  }
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  for (const id of invalidated) {
    const node = byId.get(id)
    if (node?.locked) continue
    delete graph.runStates[id]
  }
}

function shouldAutoLayoutAfterOps(applied: string[], options?: { autoLayout?: boolean }): boolean {
  // 显式 false：尊重调用方（精细摆位）；显式 true：强制布局
  if (options?.autoLayout === false) return false
  if (options?.autoLayout === true) return true
  // 默认：新建或新连线后自动拉开，避免 Agent 漏传 autoLayout 时叠在原点
  return applied.some((desc) => desc.startsWith('新建节点') || desc.startsWith('连线 '))
}

export function applyGraphEditOps(
  graph: GraphDocument,
  ops: McpGraphEditOp[],
  options?: { autoLayout?: boolean }
): McpGraphEditResult {
  const next = cloneGraphForEdit(graph)
  const addable = new Set([
    ...listAddableNodeTypes(MCP_GRAPH_EDIT_SCOPE).map((def) => def.typeId),
    ...listNodeTypes()
      .filter((def) => def.addable !== false && !def.typeId.startsWith('output.'))
      .map((def) => def.typeId)
  ])
  const applied: string[] = []
  const warnings: string[] = []
  const selectNodeIds: string[] = []
  const touchedNodeIds: string[] = []
  for (const op of ops) {
    try {
      const appliedDesc = applyOp(next, op, addable, warnings, touchedNodeIds)
      if (appliedDesc) {
        applied.push(appliedDesc)
        if (op.op === 'node_select' || op.op === 'select_node') {
          const sel = findNode(next, resolveOpNodeId(op as unknown as Record<string, unknown>))
          if (sel) selectNodeIds.push(sel.id)
        }
      }
    } catch (err) {
      warnings.push(
        `操作 ${'op' in op ? op.op : '?'} 执行失败：${err instanceof Error ? err.message : String(err)}`
      )
    }
  }
  const uniqueTouchedIds = [
    ...new Set(touchedNodeIds.filter((id) => next.nodes.some((n) => n.id === id)))
  ]
  // 兜底防断连：若画布上存在唯一 output.timeline 节点且尚无任何入边，自动将同画布无出边的上游媒体节点连入对应端口
  const timelineNodes = next.nodes.filter((n) => n.typeId === 'output.timeline')
  if (
    timelineNodes.length === 1 &&
    next.nodes.length <= 24 &&
    uniqueTouchedIds.includes(timelineNodes[0]!.id) &&
    !next.edges.some((e) => e.target === timelineNodes[0]!.id)
  ) {
    const sink = timelineNodes[0]!
    const autoConnectTypes = new Set([
      'asset.video',
      'asset.image',
      'asset.music',
      'asset.sfx',
      'asset.voice',
      'asset.dialogue',
      'svg.anim',
      'anim.2d',
      'film.workbench',
      'film.shot'
    ])
    for (const node of next.nodes) {
      if (node.id === sink.id || !autoConnectTypes.has(node.typeId ?? '')) continue
      if (next.edges.some((e) => e.source === node.id)) continue
      const ports = resolveEdgePorts(node, sink)
      if (!ports) continue
      next.edges.push({
        id: `edge-mcp-auto-${node.id}-${sink.id}`,
        source: node.id,
        target: sink.id,
        sourcePort: ports.sourcePort,
        targetPort: ports.targetPort
      })
    }
  }
  // 兜底防断连与三路马尔可夫链自动布线（小说大纲 + 经济系统 + 独立章节链）：
  // 1) 当 Agent 新建或更新了 novel.outline / asset.novel / asset.screenplay 但漏写 edge_connect，
  //    自动将同画布无出边的上游创意/数值/大纲/章节节点串联；
  // 2) 当存在 novel.outline 或多章 asset.novel 串联链时，自动为每个独立章节节点 C_t 补齐三路输入：
  //    - C_{t-1} (out) -> C_t (in)（马尔可夫状态传递）
  //    - novel.outline (out) -> C_t (in)（全书大纲按章切片）
  //    - game.economy (out-text) -> C_t (in)（单章数值配额锁）
  let autoWiredNarrative = false
  const connectOnce = (
    fromNode: GraphNode,
    toNode: GraphNode,
    explicitFromPort?: string,
    explicitToPort?: string
  ): boolean => {
    if (fromNode.id === toNode.id) return false
    const ports = resolveEdgePorts(fromNode, toNode, explicitFromPort, explicitToPort)
    if (!ports) return false
    if (
      next.edges.some(
        (e) =>
          e.source === fromNode.id &&
          e.target === toNode.id &&
          (e.sourcePort ?? 'out') === ports.sourcePort &&
          (e.targetPort ?? 'in') === ports.targetPort
      )
    ) {
      return false
    }
    next.edges.push({
      id: `edge-mcp-auto-${fromNode.id}-${ports.sourcePort}-${toNode.id}-${ports.targetPort}`,
      source: fromNode.id,
      target: toNode.id,
      sourcePort: ports.sourcePort,
      targetPort: ports.targetPort
    })
    if (!uniqueTouchedIds.includes(toNode.id)) uniqueTouchedIds.push(toNode.id)
    autoWiredNarrative = true
    return true
  }
  if (timelineNodes.length === 0 && next.nodes.length > 1 && next.nodes.length <= 24) {
    const narrativeStagePriority: Record<string, number> = {
      'novel.outline': 1,
      'asset.novel': 2,
      'asset.screenplay': 3
    }
    const touchedNarrativeSinks = next.nodes.filter(
      (n) =>
        uniqueTouchedIds.includes(n.id) &&
        narrativeStagePriority[n.typeId ?? ''] !== undefined &&
        !next.edges.some((e) => e.target === n.id)
    )
    if (touchedNarrativeSinks.length > 0) {
      // 取处于最末端阶段的最后触达节点作为汇聚点（如多个 asset.novel 时取最后一个「正式连载/第k章」节点）
      let sink = touchedNarrativeSinks[touchedNarrativeSinks.length - 1]!
      for (const cand of touchedNarrativeSinks) {
        if (
          (narrativeStagePriority[cand.typeId ?? ''] ?? 0) >=
          (narrativeStagePriority[sink.typeId ?? ''] ?? 0)
        ) {
          sink = cand
        }
      }
      // 将非说明类的孤立 note.text 创意卡片自动升级为可连线的 text.plain
      for (const n of next.nodes) {
        if (
          n.id !== sink.id &&
          n.typeId === 'note.text' &&
          !next.edges.some((e) => e.source === n.id || e.target === n.id) &&
          !isInstructionalNoteNode(n)
        ) {
          n.typeId = 'text.plain'
        }
      }
      const textSources = next.nodes.filter(
        (n) =>
          n.id !== sink.id &&
          n.typeId === 'text.plain' &&
          !next.edges.some((e) => e.source === n.id)
      )
      const economyStages = next.nodes.filter(
        (n) =>
          n.id !== sink.id &&
          n.typeId === 'game.economy' &&
          !next.edges.some((e) => e.source === n.id)
      )
      const novelStages = next.nodes
        .filter(
          (n) =>
            n.id !== sink.id &&
            (n.typeId === 'novel.outline' || n.typeId === 'asset.novel') &&
            !next.edges.some((e) => e.source === n.id)
        )
        .sort((a, b) => {
          const modeA = resolveNovelNodeExecutionMode(a) === 'outline' ? 0 : 1
          const modeB = resolveNovelNodeExecutionMode(b) === 'outline' ? 0 : 1
          if (modeA !== modeB) return modeA - modeB
          const chapA =
            inferExplicitNovelChapterNumber(a.title, a.params.generateInstruction) ??
            (Number(a.params.novelCurrentChapter) || 1)
          const chapB =
            inferExplicitNovelChapterNumber(b.title, b.params.generateInstruction) ??
            (Number(b.params.novelCurrentChapter) || 1)
          return chapA - chapB
        })
      const chain: GraphNode[] = [...economyStages, ...novelStages, sink]
      const headTarget = chain[0]!
      for (const src of textSources) {
        connectOnce(src, headTarget)
      }
      for (let i = 0; i < chain.length - 1; i++) {
        const fromNode = chain[i]!
        const toNode = chain[i + 1]!
        connectOnce(fromNode, toNode)
        if (
          fromNode.typeId === 'asset.novel' &&
          toNode.typeId === 'asset.novel' &&
          resolveNovelNodeExecutionMode(fromNode) === 'chapter' &&
          resolveNovelNodeExecutionMode(toNode) === 'chapter'
        ) {
          const srcChap =
            inferExplicitNovelChapterNumber(fromNode.title, fromNode.params.generateInstruction) ??
            (Number(fromNode.params.novelCurrentChapter) || 1)
          const tgtExplicitChap = inferExplicitNovelChapterNumber(
            toNode.title,
            toNode.params.generateInstruction
          )
          const tgtCurChap = Number(toNode.params.novelCurrentChapter) || 1
          if (tgtExplicitChap === null && tgtCurChap <= srcChap) {
            toNode.params.novelCurrentChapter = srcChap + 1
          }
          fromNode.params.novelAutoAdvanceChapter = false
          toNode.params.novelAutoAdvanceChapter = false
        }
      }
    }

    // 四路条件马尔可夫链级联透传补全：
    // 首章节点 C_1 直接接收大纲（novel.outline）、经济系统（game.economy）与数值系统（game.numerical），
    // 后续章节节点 C_t (t >= 2) 从上一章节点 C_{t-1} 的 out / out-outline / out-economy / out-numerical 端口级联透传，避免跨画布放射状扇出连线。
    const allChapterNodes = next.nodes
      .filter(
        (n) =>
          n.typeId === 'asset.novel' &&
          resolveNovelNodeExecutionMode(n) === 'chapter' &&
          uniqueTouchedIds.includes(n.id)
      )
      .sort((a, b) => {
        const chapA =
          inferExplicitNovelChapterNumber(a.title, a.params.generateInstruction) ??
          (Number(a.params.novelCurrentChapter) || 1)
        const chapB =
          inferExplicitNovelChapterNumber(b.title, b.params.generateInstruction) ??
          (Number(b.params.novelCurrentChapter) || 1)
        return chapA - chapB
      })
    const touchedOutlineNode = next.nodes.find(
      (n) => n.typeId === 'novel.outline' && uniqueTouchedIds.includes(n.id)
    )
    const novelPipelineActive = Boolean(touchedOutlineNode) || allChapterNodes.length > 0
    const dedicatedOutlineNode = novelPipelineActive
      ? (touchedOutlineNode ?? next.nodes.find((n) => n.typeId === 'novel.outline'))
      : undefined
    const fallbackOutlineNode =
      allChapterNodes.length >= 2
        ? next.nodes.find(
            (n) => n.typeId === 'asset.novel' && resolveNovelNodeExecutionMode(n) === 'outline'
          )
        : undefined
    const broadcastOutlineNode = dedicatedOutlineNode ?? fallbackOutlineNode
    const isLinkedToNovelFlow = (candId: string): boolean =>
      next.edges.some((e) => {
        const peerId = e.source === candId ? e.target : e.target === candId ? e.source : ''
        if (!peerId) return false
        const peer = next.nodes.find((n) => n.id === peerId)
        return peer?.typeId === 'novel.outline' || peer?.typeId === 'asset.novel'
      })
    const broadcastEconomyNode =
      novelPipelineActive && (dedicatedOutlineNode || allChapterNodes.length >= 2)
        ? (linkedEconomySource(
            next.nodes,
            next.edges,
            allChapterNodes[0]?.id,
            broadcastOutlineNode?.id
          ) ??
          next.nodes.find(
            (n) =>
              n.typeId === 'game.economy' &&
              (uniqueTouchedIds.includes(n.id) || isLinkedToNovelFlow(n.id))
          ))
        : undefined
    const broadcastNumericalNode =
      novelPipelineActive && (dedicatedOutlineNode || allChapterNodes.length >= 2)
        ? next.nodes.find(
            (n) =>
              n.typeId === 'game.numerical' &&
              (uniqueTouchedIds.includes(n.id) || isLinkedToNovelFlow(n.id))
          )
        : undefined
    if (broadcastEconomyNode?.typeId === 'game.economy' && broadcastNumericalNode) {
      connectOnce(broadcastEconomyNode, broadcastNumericalNode)
    }
    if (
      broadcastOutlineNode &&
      broadcastEconomyNode?.typeId === 'game.economy' &&
      !linkedEconomySource(next.nodes, next.edges, broadcastOutlineNode.id)
    ) {
      connectOnce(broadcastEconomyNode, broadcastOutlineNode)
    }
    if (broadcastOutlineNode && broadcastNumericalNode) {
      connectOnce(broadcastNumericalNode, broadcastOutlineNode)
    }
    if (
      (broadcastOutlineNode || broadcastEconomyNode || broadcastNumericalNode) &&
      allChapterNodes.length > 0
    ) {
      const headChap = allChapterNodes[0]!
      const hasSelectorInput = next.edges.some((e) => {
        if (e.target !== headChap.id) return false
        const src = next.nodes.find((n) => n.id === e.source)
        return src?.typeId === 'text.select'
      })
      if (broadcastOutlineNode && !hasSelectorInput) {
        connectOnce(broadcastOutlineNode, headChap, 'out', 'in-outline')
      }
      if (broadcastEconomyNode) {
        connectOnce(broadcastEconomyNode, headChap, 'out-text', 'in-economy')
      }
      if (broadcastNumericalNode) {
        connectOnce(broadcastNumericalNode, headChap, 'out-text', 'in-numerical')
      }
      for (let i = 0; i < allChapterNodes.length - 1; i++) {
        const prevChap = allChapterNodes[i]!
        const curChap = allChapterNodes[i + 1]!
        connectOnce(prevChap, curChap, 'out', 'in')
        if (broadcastOutlineNode) {
          connectOnce(prevChap, curChap, 'out-outline', 'in-outline')
        }
        if (broadcastEconomyNode) {
          connectOnce(prevChap, curChap, 'out-economy', 'in-economy')
        }
        if (broadcastNumericalNode) {
          connectOnce(prevChap, curChap, 'out-numerical', 'in-numerical')
        }
      }
    }
  }
  if (uniqueTouchedIds.length > 0) {
    invalidateTouchedRunStates(next, uniqueTouchedIds)
    for (const tid of uniqueTouchedIds) {
      const touchedNode = next.nodes.find((n) => n.id === tid)
      if (
        touchedNode?.typeId === 'game.economy' &&
        typeof touchedNode.params?.gameEconomyDiagramJson === 'string' &&
        touchedNode.params.gameEconomyDiagramJson.trim()
      ) {
        try {
          const mxDoc = parseMxDocumentJson(
            touchedNode.params.gameEconomyDiagramJson,
            touchedNode.params.gameEconomyPreset,
            touchedNode.title
          )
          let autoHealed = false
          for (const tw of lintMxDocumentTopology(mxDoc)) {
            warnings.push(`[game.economy:${touchedNode.id}] ${tw.message}`)
            if (
              tw.code === 'capped_pool_missing_headroom_gate' ||
              tw.code === 'pool_gate_deadzone_lock'
            ) {
              const fixRes = applyMxDiagnosticQuickFixInPlace(mxDoc, {
                id: `diag_topo_${tw.code}_${tw.edgeId ?? tw.nodeId ?? 'x'}`,
                severity: tw.severity,
                kind: 'topology_error',
                nodeId: tw.nodeId,
                nodeLabel: tw.message
              })
              if (fixRes.changed) autoHealed = true
            }
          }
          if (autoHealed) {
            touchedNode.params.gameEconomyDiagramJson = JSON.stringify(mxDoc)
          }
        } catch {
          // ignore parse failure here
        }
      }
    }
  }
  // 教学录屏 / 批量建节点后：按连线拓扑左→右分层，避免节点叠在默认原点
  if (
    (shouldAutoLayoutAfterOps(applied, options) ||
      (autoWiredNarrative && options?.autoLayout !== false)) &&
    !applied.includes('自动布局') &&
    next.nodes.length > 1
  ) {
    if (!next.groups) next.groups = []
    autoLayoutNodes(next.nodes, next.edges, {
      columnGap: 96,
      rowGap: 56,
      groups: next.groups
    })
    applied.push('自动布局')
  }
  return {
    graph: next,
    applied,
    warnings,
    ...(selectNodeIds.length ? { selectNodeIds } : {}),
    ...(uniqueTouchedIds.length ? { touchedNodeIds: uniqueTouchedIds } : {})
  }
}
