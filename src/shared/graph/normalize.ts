import { ensureBuiltinNodeTypes } from './builtinState'
import { isProcessingAssetNode } from './nodeRole'
import { sanitizeGraphGroups } from './groups'
import { canConnectNodes, resolvePreferredNovelTargetPort } from './ports'
import { inferNodeTypeId, resolveNodeType } from './registry'
import type { GraphAddScope } from './registry'
import { ensureDefaultGraphFromTemplate, resolveDefaultGraphTemplate } from './defaultGraph'
import {
  assetTypeToGraphScope,
  createDefaultScopedGraph,
  getGraphScopeDefinition,
  isAssetEditorGraphScope,
  resolveAssetProcessingTypeId,
  resolveScopeOutput
} from './scopes'
import type {
  GraphDocument,
  GraphEdge,
  GraphNode,
  GraphOutputKind,
  GraphPersistedRunState,
  NormalizeGraphOptions
} from './types'
import { graphOutputNodeIdForType, isCanonicalGraphOutputNodeId } from './types'
import { syncNodeAssetRefFields } from '../assetRef'
import { sanitizePersistedRunStates } from './runStatePersist'
import { stripHostInputSlotNodes, type HostInputSlotSpec } from './hostInput'
import { isAssetRefInputHostType } from './nodeRole'
import { defaultHostInterfaceForAssetType, type HostInterfaceDocument } from './hostInterface'
import { ensureBoundaryProxyNodes } from './ensureBoundary'
import { ELEVEN_SOUND_MODEL } from '../modelProviders/elevenlabs/voice'
import { inferElementWorkflowHostInterface } from './worldElementParams'

/** 声音相关生成节点：系统提示词不会发给上游，规范化时清空残留 */
const VOICE_GENERATE_TYPE_IDS = new Set([
  'asset.voice',
  'asset.dialogue',
  'asset.sfx',
  'asset.music'
])

export { ASSET_DIRECTOR_OUTPUT_TITLE, ASSET_SCREENPLAY_OUTPUT_TITLE } from './scopes'

export function createDefaultGraph(_options?: NormalizeGraphOptions): GraphDocument {
  // 默认图：仅加工链，不再插入 classic output.*
  return createDefaultScopedGraph('workflow')
}

function renameNodeIdInGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  runStates: Record<string, GraphPersistedRunState> | undefined,
  fromId: string,
  toId: string
): void {
  if (fromId === toId) return
  if (nodes.some((n) => n.id === toId)) return
  for (const node of nodes) {
    if (node.id === fromId) node.id = toId
  }
  for (const edge of edges) {
    if (edge.source === fromId) edge.source = toId
    if (edge.target === fromId) edge.target = toId
  }
  if (runStates && fromId in runStates) {
    runStates[toId] = runStates[fromId]!
    delete runStates[fromId]
  }
}

/**
 * 将与当前 type/kind 不符的规范输出 id 校正为 image-output / video-output / …。
 * 不识别历史非规范 id；非法边由 sanitizeEdges 丢弃。
 */
export function syncCanonicalOutputNodeIds(
  nodes: GraphNode[],
  edges: GraphEdge[],
  runStates?: Record<string, GraphPersistedRunState>
): void {
  for (const node of nodes) {
    if (node.category !== 'output') continue
    if (!isCanonicalGraphOutputNodeId(node.id)) continue
    const kind = node.params.outputKind ?? 'video'
    const desired = graphOutputNodeIdForType(node.typeId, kind)
    if (node.id === desired) continue
    renameNodeIdInGraph(nodes, edges, runStates, node.id, desired)
  }
}

function hydrateNode(rawNode: GraphNode): GraphNode {
  const raw = migrateRetiredGameHtmlGenNode(rawNode)
  const typeId = inferNodeTypeId(raw)
  const def = resolveNodeType({ ...raw, typeId })
  const params = { ...raw.params }
  if (def?.category === 'output' && !params.outputKind) {
    const fromDef = def.defaultParams().outputKind
    const suffix = typeId.startsWith('output.') ? typeId.slice('output.'.length) : ''
    const fromSuffix =
      suffix === 'video' || suffix === 'image' || suffix === 'voice' || suffix === 'text'
        ? (suffix as GraphOutputKind)
        : undefined
    params.outputKind = fromDef ?? fromSuffix ?? 'video'
  }
  const node: GraphNode = {
    ...raw,
    typeId,
    category: def?.category ?? raw.category,
    params,
    position: { ...raw.position }
  }
  if (raw.size) node.size = { ...raw.size }
  if (def?.assetType && !node.assetType) node.assetType = def.assetType
  const synced = syncNodeAssetRefFields(node)
  // 有 assetId 即视为引用节点；补齐 params.assetRef，避免检查器/执行误走加工路径
  if (synced.category === 'asset' && synced.assetId && synced.params.assetRef !== true) {
    return { ...synced, params: { ...synced.params, assetRef: true } }
  }
  return synced
}

/** 旧 motion 口 out / out-all → 站位复数口 out-shots */
function remapLegacyMotionSourcePort(source: GraphNode, sourcePort?: string): string {
  const isMotion =
    source.typeId === 'asset.motion' ||
    source.assetType === 'motion' ||
    resolveNodeType(source)?.assetType === 'motion'
  if (!isMotion) return sourcePort ?? 'out'
  if (!sourcePort || sourcePort === 'out' || sourcePort === 'out-all') return 'out-shots'
  return sourcePort
}

/**
 * 语义重建的旧文本口 `out` 已删除（节点只出成片）：旧边迁到视频口 `out-video`。
 * 目标不收视频时，下面的 `canConnectNodes` 会把它当非法边丢掉。
 */
function remapLegacySemanticRebuildPort(
  source: GraphNode,
  sourcePort?: string
): string | undefined {
  if (source.typeId !== 'semantic.rebuild') return sourcePort
  if (!sourcePort || sourcePort === 'out') return 'out-video'
  return sourcePort
}

function remapLegacySourcePort(source: GraphNode, sourcePort?: string): string {
  return remapLegacyMotionSourcePort(source, remapLegacySemanticRebuildPort(source, sourcePort))
}

function sanitizeEdges(nodes: GraphNode[], edges: GraphEdge[], scope: GraphAddScope): GraphEdge[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const seen = new Set<string>()
  const next: GraphEdge[] = []
  for (const edge of edges) {
    const source = byId.get(edge.source)
    const target = byId.get(edge.target)
    if (!source || !target) continue
    let sourcePort = remapLegacySourcePort(source, edge.sourcePort)
    if (
      (source.typeId === 'game.economyModel' ||
        source.typeId === 'game.build' ||
        source.typeId === 'game.economy' ||
        source.typeId === 'game.numerical') &&
      (target.typeId === 'game.economyModel' ||
        target.typeId === 'game.build' ||
        target.typeId === 'asset.novel' ||
        target.typeId === 'novel.outline' ||
        target.typeId === 'game.numerical') &&
      sourcePort === 'out'
    ) {
      sourcePort = 'out-text'
    }
    const targetPort =
      resolvePreferredNovelTargetPort(source, target, edge.targetPort, sourcePort) ??
      edge.targetPort ??
      'in'
    if (
      !canConnectNodes(source, target, {
        scope,
        sourcePort,
        targetPort
      })
    ) {
      continue
    }
    const key = `${edge.source}:${sourcePort}->${edge.target}:${targetPort}`
    if (seen.has(key)) continue
    seen.add(key)
    next.push({
      id: edge.id || `edge-${crypto.randomUUID()}`,
      source: edge.source,
      target: edge.target,
      sourcePort,
      targetPort
    })
  }
  return next
}

/** 去掉 classic output.*（不兼容旧工程；出口改由 boundary 承担）。剧集 canvas 与子图保留 timeline。 */
function stripClassicOutputNodes(
  scope: GraphAddScope,
  nodes: GraphNode[],
  edges: GraphEdge[],
  runStates?: Record<string, GraphPersistedRunState>
): { nodes: GraphNode[]; edges: GraphEdge[]; runStates?: Record<string, GraphPersistedRunState> } {
  if (scope === 'canvasAsset') {
    return { nodes, edges, runStates }
  }
  const removed = new Set(
    nodes
      .filter((n) => {
        if (scope === 'subgraphAsset' && n.typeId === 'output.timeline') return false
        return n.category === 'output' || (n.typeId?.startsWith('output.') ?? false)
      })
      .map((n) => n.id)
  )
  if (!removed.size) return { nodes, edges, runStates }
  const nextNodes = nodes.filter((n) => !removed.has(n.id))
  const nextEdges = edges.filter((e) => !removed.has(e.source) && !removed.has(e.target))
  let nextStates = runStates
  if (runStates) {
    nextStates = { ...runStates }
    for (const id of removed) delete nextStates[id]
  }
  return { nodes: nextNodes, edges: nextEdges, runStates: nextStates }
}

function ensureDirectorProcessingDefaults(nodes: GraphNode[]): void {
  for (const node of nodes) {
    if (node.typeId !== 'asset.motion' || !isProcessingAssetNode(node)) continue
    if (node.params.viewer) continue
    node.params = {
      ...node.params,
      viewer: {
        position: { x: 0, y: 2.2, z: 10 },
        rotation: { x: (5.71 * Math.PI) / 180, y: Math.PI, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        target: { x: 0, y: 1.2, z: 0 },
        fov: 50
      }
    }
  }
}

/**
 * `game.htmlGen` 已随「游戏生成改由 AI 对话面板驱动」下线（MCP gameplay_* 工具）。
 *
 * 旧工程里的节点不丢弃、也不留成未知类型：显式迁成备注节点并保留标题与指令文本
 * （`inferNodeTypeId` 对 `category: 'note'` 本来就会兜底成 `note.text`，这里把隐式兜底
 * 变成有意为之，顺带在标题上留一句说明，用户打开旧图时知道自己该去哪生成游戏）。
 * 连到它的边由后续 `sanitizeEdges` 按端口兼容性丢弃。
 */
const RETIRED_GAME_HTML_GEN_TYPE_ID = 'game.htmlGen'
/** 节点名与迁移说明都是「存量数据里的节点标题」文案，随节点 label 一样不走 i18n */
const RETIRED_GAME_HTML_GEN_LABEL = '可玩 HTML 生成' // cjk-ok（存量节点标题：与 builtins 的 label 同源）
const RETIRED_GAME_HTML_GEN_SUFFIX = '（已下线，改用 AI 对话生成）' // cjk-ok（迁移说明：写进节点标题的存量数据）
const RETIRED_GAME_HTML_GEN_FALLBACK = '游戏需求' // cjk-ok（迁移兜底标题：同上）

/**
 * 必须在 `inferNodeTypeId` **之前**跑：类型已从注册表移除，推断逻辑对 `category: 'note'`
 * 会先把 typeId 换成 `note.text`，那时就再也认不出这是被下线的节点了。
 */
function migrateRetiredGameHtmlGenNode(raw: GraphNode): GraphNode {
  if (raw.typeId !== RETIRED_GAME_HTML_GEN_TYPE_ID) return raw
  const brief = raw.params?.generateInstruction?.trim() || raw.params?.text?.trim() || ''
  const kept = raw.title?.trim()
  const base = kept && kept !== RETIRED_GAME_HTML_GEN_LABEL ? kept : RETIRED_GAME_HTML_GEN_FALLBACK
  const {
    gamePlayHtml: _html,
    gamePlayProjectDir: _dir,
    gamePlayMode: _mode,
    generateInstruction: _instruction,
    ...rest
  } = raw.params ?? {}
  return {
    ...raw,
    category: 'note',
    title: `${base}${RETIRED_GAME_HTML_GEN_SUFFIX}`,
    params: { ...rest, text: brief }
  }
}

/**
 * 音效节点 typeId（对应 `builtins.ts` 里的 `asset.sfx`）。
 *
 * 仓库里其它地方也直接用字面量（如 `generateNodeModality.ts`），这里起个名字是为了
 * 让下面那段「只碰音效节点」的约束一眼可见。
 */
const SOUND_EFFECT_TYPE_ID = 'asset.sfx'

/**
 * 清空声音相关节点上的 `generateSystemPrompt`。
 *
 * TTS / 对话 / 音效 / 音乐端点都把文本当朗读或描述内容，系统提示词既不发送、
 * 也不该出现在指令预览里；旧工程里可能残留默认「声音导演 / 音效设计师」文案。
 */
function stripVoiceGenerateSystemPrompt(node: GraphNode): GraphNode {
  if (!node.typeId || !VOICE_GENERATE_TYPE_IDS.has(node.typeId)) return node
  const raw = node.params?.generateSystemPrompt
  if (raw == null || raw === '') return node
  return { ...node, params: { ...node.params, generateSystemPrompt: '' } }
}

/**
 * 音效节点的模型是**固定值**：端点 `POST /v1/sound-generation` 的 model_id 是单值 enum
 * （只有 `eleven_text_to_sound_v2`），节点上那个下拉只是用来选**提供商实例**。
 *
 * 历史遗留：旧版解析从 `audio`（语音 / TTS）桶取默认模型，于是音效节点上被写进了
 * `eleven_v4`、`microsoft/mai-voice-2.1-flash` 这类**语音模型** —— 用户看到的就是
 * 「音效生成怎么又变成 TTS 了」。这里在规范化时纠回来：**打开即自愈**，不必手改工程文件。
 *
 * 只动 `asset.sfx` 节点，其它节点的模型（含空值）一概不碰。
 */
function coerceSoundEffectModel(node: GraphNode): GraphNode {
  if (node.typeId !== SOUND_EFFECT_TYPE_ID) return node
  const params = node.params ?? {}
  const current = params.generateModel
  if (typeof current === 'string' && current.trim() === ELEVEN_SOUND_MODEL) return node
  return { ...node, params: { ...params, generateModel: ELEVEN_SOUND_MODEL } }
}

function finalizeGraph(
  nodes: GraphNode[],
  raw: GraphDocument,
  scope: GraphAddScope
): GraphDocument {
  const edges = Array.isArray(raw.edges) ? raw.edges.map((e) => ({ ...e })) : []
  const runStates = raw.runStates ? { ...raw.runStates } : undefined
  const stripped = stripClassicOutputNodes(scope, nodes, edges, runStates)
  syncCanonicalOutputNodeIds(stripped.nodes, stripped.edges, stripped.runStates)
  const sanitizedEdges = sanitizeEdges(stripped.nodes, stripped.edges, scope)
  // 纠正音效模型残留 + 清掉声音节点无用的系统提示词残留
  const coercedNodes = stripped.nodes
    .map(coerceSoundEffectModel)
    .map(stripVoiceGenerateSystemPrompt)
  return {
    nodes: coercedNodes,
    edges: sanitizedEdges,
    groups: sanitizeGraphGroups({
      nodes: coercedNodes,
      edges: sanitizedEdges,
      groups: raw.groups,
      viewport: raw.viewport ?? { x: 0, y: 0, zoom: 1 }
    }),
    viewport: raw.viewport ?? { x: 0, y: 0, zoom: 1 },
    runStates: sanitizePersistedRunStates(
      stripped.runStates,
      coercedNodes.map((node) => node.id)
    )
  }
}

/** 按作用域规范化图：过滤节点、校正输出、确保单例 */
export function normalizeScopedGraph(
  scope: GraphAddScope,
  raw: GraphDocument | null | undefined,
  options?: {
    assetType?: string | null
    hostAssetId?: string | null
    hasMediaFile?: boolean
    /** 外层宿主入边展开的输入接口槽位；打开宿主编辑器时传入 */
    parentHostInputSlots?: HostInputSlotSpec[]
    /**
     * 该宿主资产已保存的接口（genParams.hostInterface）。
     * 必须传入，否则封装出的自定义端口会被默认模板剪掉。
     */
    hostInterface?: HostInterfaceDocument | null
  }
): GraphDocument {
  ensureBuiltinNodeTypes()
  const scopeDef = getGraphScopeDefinition(scope)
  const chainOptions = {
    hostAssetId: options?.hostAssetId,
    hasMediaFile: options?.hasMediaFile
  }
  const hostInterface = (): HostInterfaceDocument => {
    if (options?.hostInterface) return options.hostInterface
    // elementWorkflow 不能用 world 宿主默认接口（text 入 / worldEntities 出），
    // 否则会注入错误的边界输入，并剪掉元素图的 image 边界输出。
    if (scope === 'elementWorkflow') {
      return inferElementWorkflowHostInterface(raw)
    }
    return defaultHostInterfaceForAssetType(options?.assetType)
  }
  if (!raw?.nodes?.length) {
    let created = createDefaultScopedGraph(scope, options?.assetType, chainOptions)
    // HDA：可宿主类型默认图只补 boundary 入/出口
    if (scope === 'elementWorkflow' || isAssetRefInputHostType(options?.assetType)) {
      created = ensureBoundaryProxyNodes(created, hostInterface())
    }
    return created
  }

  const doc = {
    ...raw,
    nodes: raw.nodes.map((node) => ({ ...node }))
  }

  const edges = Array.isArray(doc.edges) ? doc.edges.map((edge) => ({ ...edge })) : []
  const runStates = doc.runStates ? { ...doc.runStates } : undefined

  let nodes = doc.nodes.map(hydrateNode)
  if (scopeDef.persistNode) {
    nodes = nodes.filter(scopeDef.persistNode)
  }

  if (scope === 'directorAsset') {
    ensureDirectorProcessingDefaults(nodes)
  }

  // 仅资产编辑器在打开已有图时按模板补齐加工节点（导入媒体宿主绑定）；
  // 世界/场长链不在加载时回插已删节点。
  if (isAssetEditorGraphScope(scope)) {
    ensureDefaultGraphFromTemplate(nodes, edges, {
      scope,
      assetType: options?.assetType,
      template: resolveDefaultGraphTemplate(scope, options?.assetType),
      output: resolveScopeOutput(scope, options?.assetType),
      ensureOutput: false,
      processingTypeId: resolveAssetProcessingTypeId(scope, options?.assetType),
      hostAssetId: chainOptions.hostAssetId,
      hasMediaFile: chainOptions.hasMediaFile
    })
  }

  let workingEdges = edges
  let workingStates = runStates
  // HDA：去掉 classic「文本输入/图片输入」槽，只保留 boundary
  if (scope === 'elementWorkflow' || isAssetRefInputHostType(options?.assetType)) {
    const strippedSlots = stripHostInputSlotNodes(nodes, workingEdges, workingStates)
    nodes = strippedSlots.nodes
    workingEdges = strippedSlots.edges
    workingStates = strippedSlots.runStates
  }

  let result = finalizeGraph(
    nodes,
    { ...doc, edges: workingEdges, runStates: workingStates },
    scope
  )
  if (scope === 'elementWorkflow' || isAssetRefInputHostType(options?.assetType)) {
    result = ensureBoundaryProxyNodes(result, hostInterface())
  }
  return result
}

export function normalizeGraph(
  raw: GraphDocument | null | undefined,
  _options?: NormalizeGraphOptions
): GraphDocument {
  ensureBuiltinNodeTypes()
  if (!raw?.nodes?.length) {
    return createDefaultGraph()
  }

  const doc = {
    ...raw,
    nodes: raw.nodes.map((node) => ({ ...node }))
  }

  const hydrated = doc.nodes.map(hydrateNode)
  return finalizeGraph(hydrated, doc, 'workflow')
}

/** 资产宿主：按资产类型校正输出节点语义 */
export function normalizeAssetGraph(
  raw: GraphDocument | null | undefined,
  assetType?: string | null,
  options?: {
    hostAssetId?: string | null
    hasMediaFile?: boolean
    parentHostInputSlots?: HostInputSlotSpec[]
    hostInterface?: HostInterfaceDocument | null
  }
): GraphDocument {
  return normalizeScopedGraph(assetTypeToGraphScope(assetType), raw, {
    assetType,
    hostAssetId: options?.hostAssetId,
    hasMediaFile: options?.hasMediaFile,
    parentHostInputSlots: options?.parentHostInputSlots,
    hostInterface: options?.hostInterface
  })
}
