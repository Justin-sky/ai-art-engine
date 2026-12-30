import { formatGeneratedMediaStamp } from '../../domain'
import type { GraphNode, GraphNodeParams, GraphOutputKind } from '../types'
import { GraphPortType } from '../types'
import { expandInstructionMentions } from '../instructionMentions'
import {
  applyEpisodeAgentReview,
  createEpisodeAgentState,
  episodeFailReasonForStep,
  parseEpisodeAgentState,
  serializeEpisodeAgentState
} from '../episodeAgentState'
import { pickEpisodeAgentPrompt, resolveEpisodeDirectorReviewPack } from '../episodeAgentPrompts'
import { parseAgentVerdict } from '../agentPrompts'
import {
  parseEpisodeBeatBreakdown,
  selectEpisodeAnchors,
  selectEpisodeKeyframeSpans,
  formatEpisodeKeyframeSpanNotes
} from '../episodeBoardParse'
import { resolveOptimizeSystemPrompt } from '../systemPromptSchemes'
import { buildOptimizePrompt } from '../userPromptSchemes'
import type {
  GraphImageItem,
  GraphTimelineVisualItem,
  GraphValue,
  GraphVideoItem,
  GraphVoiceItem,
  NodeExecuteContext
} from './types'
import {
  flattenImagesValues,
  flattenTextsValues,
  flattenVideosValues,
  flattenVoicesValues
} from './gallery'
import { autoIncomingTextForInstruction, selectIncomingValuesForInstruction } from './incoming'
import { commitInMemoryTextGallery, persistScreenplayGeneration } from './materialize'
import { resolveMentionSources } from './context'
import { hydrateTextItems } from './helpers'
import { cleanActSceneTitle, parseActSceneSubtitlePlan } from '../scriptTimeline'
import { readComicPageFromGenParams } from '../comicPage'
import { extractComicDialogueLines } from '../comicMotion'
import { fail } from '@shared/errors/appError'
import { SHARED_ERRORS } from '../../errors/catalog'

/**
 * 提示词优化：展开 @ 引用后调用文本模型改写。
 * 未注入 generateText 时退回指令 / 上游 / 本地文本汇总。
 */
export async function executePromptOptimizeNode(
  ctx: NodeExecuteContext
): Promise<Record<string, GraphValue>> {
  const { node } = ctx
  const episodeStep = node.params.episodeStep
  const episodeReviewTarget = node.params.episodeReviewTarget
  const episodeScopeKey = node.params.episodeScopeKey?.trim() || 'default'
  const mentionSources = resolveMentionSources(ctx)
  const reviewVariant =
    typeof node.params.episodeReviewVariant === 'string' ? node.params.episodeReviewVariant : null
  const reviewPack = resolveEpisodeDirectorReviewPack(episodeReviewTarget, reviewVariant)
  // 导演审核节点用最新 pack 指令（严格 PASS 门槛），不吃旧图里固化的宽松/严苛文案
  const instructionRaw =
    (reviewPack
      ? pickEpisodeAgentPrompt(reviewPack, ctx.locale, 'instruction')
      : node.params.generateInstruction?.trim()) ?? ''
  const instruction = expandInstructionMentions(instructionRaw, mentionSources)
  const selected = selectIncomingValuesForInstruction(ctx, instructionRaw)
  const incomingText = autoIncomingTextForInstruction(instructionRaw, selected, mentionSources)
  const localText = node.params.text?.trim() ?? ''

  if (!ctx.generateText) {
    const text = instruction.trim() || incomingText || localText
    if (text && text !== localText) {
      node.params = { ...node.params, text }
      ctx.patchNode?.({ params: { text } })
    }
    if (!text) return { out: { kind: 'text', text: '' } }
    return commitInMemoryTextGallery(ctx, text)
  }

  if (ctx.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }

  let prompt = buildOptimizePrompt(instruction, ctx.locale)
  // 指令未用 @ 引用上游时，把上游正文接到指令后（适配「剧本内容：」类预设）
  if (incomingText) {
    prompt = `${prompt.trim()}\n\n${incomingText}`
  }
  // 第二档闭环：上游 Agent 步骤存在 FAIL 原因时自动附加，要求针对修改
  if (episodeStep && ctx.readEpisodeAgentState) {
    const raw = await ctx.readEpisodeAgentState(episodeScopeKey)
    const failReason = episodeFailReasonForStep(parseEpisodeAgentState(raw), episodeStep)
    if (failReason) {
      prompt = `${prompt.trim()}\n\n【导演上次 FAIL 原因，必须针对性地修改】${failReason}`
    }
  }
  // 9宫格：注入从拆解表自动选出的 9 个关键锚点，强制逐格对应，避免模型自行乱选
  if (episodeStep === 'beatboard' && incomingText) {
    const anchors = selectEpisodeAnchors(parseEpisodeBeatBreakdown(incomingText))
    if (anchors.length) {
      const list = anchors
        .map((a, i) => `锚点${i + 1} ← 原始节拍 #${a.index}「${a.summary}」`)
        .join('\n')
      prompt = `${prompt.trim()}\n\n【9宫格必须严格按以下 9 个关键锚点生成：锚点1 对应 格1、锚点2 对应 格2，以此类推；每格 [节拍ID: #N] 的 N 为锚点序号 1~9，必须与格号一致，不得使用原始节拍编号，不得更改或自创】\n${list}`
    }
  }

  // 4宫格 / 动态提示词：注入各格节拍区间，末格必须吃掉末端关键帧之后的剩余节拍
  if (episodeStep === 'sequence' || episodeStep === 'motion') {
    let beatRows = parseEpisodeBeatBreakdown(incomingText)
    if (!beatRows.length) {
      for (const source of mentionSources ?? []) {
        beatRows = parseEpisodeBeatBreakdown(source.text)
        if (beatRows.length) break
      }
    }
    const spanNotes = formatEpisodeKeyframeSpanNotes(selectEpisodeKeyframeSpans(beatRows))
    if (spanNotes) {
      prompt = `${prompt.trim()}\n\n${spanNotes}`
    }
  }
  // 导演审核：始终用最新质检 pack，避免旧图仍固化「最严苛」标准导致几乎必 FAIL
  const systemPrompt = reviewPack
    ? pickEpisodeAgentPrompt(reviewPack, ctx.locale, 'systemPrompt')
    : resolveOptimizeSystemPrompt(node.params.generateSystemPrompt, ctx.locale)

  const result = await ctx.generateText({
    prompt,
    system: systemPrompt,
    model: node.params.generateModel || undefined,
    providerInstanceId: node.params.generateProviderInstanceId || undefined
  })
  if (ctx.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  const text = result.text.trim()
  if (!text)
    throw fail(SHARED_ERRORS.resultMissing, { what: { zh: '优化结果', en: 'optimization result' } }) // cjk-ok 双语错误数据（zh/en，由 errors/catalog 统一格式化）

  // 第二档闭环：导演审核节点解析 PASS/FAIL 并落盘 agent-state.json
  if (episodeReviewTarget && ctx.readEpisodeAgentState && ctx.writeEpisodeAgentState) {
    const verdict = parseEpisodeDirectorVerdict(text)
    if (verdict) {
      const raw = await ctx.readEpisodeAgentState(episodeScopeKey)
      const state =
        parseEpisodeAgentState(raw) ?? createEpisodeAgentState(episodeScopeKey, episodeScopeKey)
      const next = applyEpisodeAgentReview(
        state,
        episodeReviewTarget,
        verdict.result,
        verdict.reason
      )
      await ctx.writeEpisodeAgentState(episodeScopeKey, serializeEpisodeAgentState(next))
      const reviewMarks = {
        episodeReviewStatus: verdict.result,
        episodeReviewReason: verdict.reason,
        episodeReviewPending: false
      }
      node.params = { ...node.params, ...reviewMarks }
      ctx.patchNode?.({ params: reviewMarks })
    }
  }

  return persistScreenplayGeneration(ctx, text)
}

/** 解析导演审核结论：## 结论: PASS 或 ## 结论: FAIL (原因: …) */
export function parseEpisodeDirectorVerdict(
  text: string
): { result: 'PASS' | 'FAIL'; reason: string } | null {
  return parseAgentVerdict(text)
}

/**
 * 导演审核结果回标：把 PASS/FAIL 与原因写到审核节点和对应生成节点（episodeStep 匹配）的参数上，
 * 使节点卡片与流水线视图不依赖状态文件也能直接显示审核状态。
 */
export function applyEpisodeReviewMarks(
  nodes: GraphNode[],
  patch: (nodeId: string, params: Partial<GraphNodeParams>) => void
): void {
  for (const node of nodes) {
    const target = node.params?.episodeReviewTarget
    if (!target) continue
    const text = typeof node.params?.text === 'string' ? node.params.text : ''
    const verdict = parseEpisodeDirectorVerdict(text)
    if (!verdict) continue
    const marks: Partial<GraphNodeParams> = {
      episodeReviewStatus: verdict.result,
      episodeReviewReason: verdict.reason,
      episodeReviewPending: false
    }
    patch(node.id, marks)
    const upstream = nodes.find(
      (candidate) =>
        candidate.typeId === 'prompt.optimize' &&
        candidate.params?.episodeStep === target &&
        candidate.id !== node.id
    )
    if (upstream) patch(upstream.id, marks)
  }
}

/** 成片时间线输出：收集上游视频、图片/动图（含 SVG 烘焙 GIF）、配音、背景音乐与字幕，自动渲染 MP4 成片并写回图库与预览路径 */
export async function executeTimelineOutputNode(
  ctx: NodeExecuteContext
): Promise<Record<string, GraphValue>> {
  const knownPorts = new Set([
    'in',
    'in-videos',
    'in-image',
    'in-images',
    'in-voice',
    'in-voices',
    'in-music',
    'in-text'
  ])
  const extraIncoming = Object.entries(ctx.inputs)
    .filter(([k]) => !knownPorts.has(k))
    .flatMap(([, v]) => v)

  const videoValues = [
    ...(ctx.inputs.in ?? []),
    ...(ctx.inputs['in-videos'] ?? []),
    ...extraIncoming
  ]
  const imageValues = [
    ...(ctx.inputs['in-image'] ?? []),
    ...(ctx.inputs['in-images'] ?? []),
    ...extraIncoming
  ]
  const voiceValues = [
    ...(ctx.inputs['in-voice'] ?? []),
    ...(ctx.inputs['in-voices'] ?? []),
    ...extraIncoming
  ]
  const musicValues = [...(ctx.inputs['in-music'] ?? [])]
  const textValues = [...(ctx.inputs['in-text'] ?? [])]

  const videos = flattenVideosValues(videoValues)
  let images = flattenImagesValues(imageValues)
  const rawVoices = flattenVoicesValues(voiceValues)
  const music = flattenVoicesValues(musicValues)
  const hydratedTextItems = await hydrateTextItems(flattenTextsValues(textValues), ctx.readRunText)
  const subtitles = hydratedTextItems.map((t) => t.text?.trim() ?? '').filter(Boolean)

  // 利用图拓扑元信息：
  // 1) 若上游为 svg.anim / anim.2d 且已产出 GIF，自动将单帧 PNG 升级为动图 GIF；
  // 2) 若上游为 asset.voice / asset.dialogue，提取其旁白台词作为自动同步字幕；
  // 3) 若 asset.music 误连到 in-voice，自动归入 music 轨；
  // 4) 混合接入视频与图片/SVG 动图时，按连线顺序及节点标题镜头序号对齐镜头与旁白。
  const extractShotNum = (title?: string): number | null => {
    if (!title) return null
    const m =
      title.match(
        /(?:\u5206\u955c|\u955c\u5934|\u7247\u6bb5|\u7ae0\u8282|\u5e55|\u6b65\u9aa4|\u7167\u7247|\u56fe\u7247|Shot|Scene|Step|Part|Clip|Photo|Image|Episode|Ep\.?)\s*#?(\d+)/i
      ) ??
      title.match(
        /\u7b2c\s*(\d+)\s*(?:\u96c6|\u573a|\u5e55|\u955c|\u7ae0|\u8282|\u6b65|\u8bdd|\u56de)/i
      ) ??
      title.match(/^#?(\d+)[\s._:\uff1a-]/i) ??
      title.match(/(\d+)/)
    return m ? Number(m[1]) : null
  }

  const isMultiVisualSourceEdge = (edge: { sourcePort?: string }, node: GraphNode): boolean =>
    node.typeId === 'film.workbench' ||
    node.typeId === 'film.render' ||
    edge.sourcePort === 'out-videos' ||
    edge.sourcePort === 'out-images' ||
    edge.sourcePort === 'out-sheets' ||
    edge.sourcePort === 'out-shots' ||
    edge.sourcePort === 'out-all'

  const nodeContainsFilmMedia = (node: GraphNode, relativePath?: string): boolean => {
    const rel = relativePath?.trim()
    if (!rel) return false
    return (
      (typeof node.params?.filmRenders === 'string' && node.params.filmRenders.includes(rel)) ||
      (typeof node.params?.filmStoryboard === 'string' && node.params.filmStoryboard.includes(rel))
    )
  }

  const doc = ctx.document
  const voices: Array<
    GraphVoiceItem & {
      text?: string
      title?: string
      trackKind?: 'voice' | 'sfx'
      lane?: number
      _order?: number
    }
  > = []
  const orderedVisuals: Array<GraphTimelineVisualItem & { _order: number }> = []
  const comicPages: Array<{
    nodeId: string
    nodeTitle?: string
    comicPage: string
    pageImageRelativePath?: string
    panelImageRelativePaths?: Record<string, string>
    bubbleImageRelativePaths?: Record<string, string>
  }> = []

  if (doc) {
    const incomingEdges = doc.edges.filter((e) => e.target === ctx.node.id)
    const nodeById = new Map(doc.nodes.map((n) => [n.id, n]))

    if (!subtitles.length) {
      const textSourceNodes = incomingEdges
        .filter((e) => e.targetPort === 'in-text')
        .map((e) => nodeById.get(e.source))
        .filter((n): n is GraphNode => Boolean(n))
      for (const tn of textSourceNodes) {
        const fallbackTxt = tn.params?.text?.trim()
        if (fallbackTxt) subtitles.push(fallbackTxt)
      }
    }

    const imageSourceEdges = incomingEdges
      .map((e, edgeIdx) => ({ edge: e, node: nodeById.get(e.source), edgeIdx }))
      .filter(
        (item): item is { edge: typeof item.edge; node: GraphNode; edgeIdx: number } =>
          Boolean(item.node) &&
          (!item.edge.targetPort ||
            item.edge.targetPort === 'in-image' ||
            item.edge.targetPort === 'in-images')
      )

    const videoSourceEdges = incomingEdges
      .map((e, edgeIdx) => ({ edge: e, node: nodeById.get(e.source), edgeIdx }))
      .filter(
        (item): item is { edge: typeof item.edge; node: GraphNode; edgeIdx: number } =>
          Boolean(item.node) &&
          (!item.edge.targetPort ||
            item.edge.targetPort === 'in' ||
            item.edge.targetPort === 'in-videos')
      )

    const usedImgEdgeIndices = new Set<number>()
    images = images.map((img, idx) => {
      const matched =
        imageSourceEdges.find(
          ({ node: n, edgeIdx }) =>
            !usedImgEdgeIndices.has(edgeIdx) &&
            (n.params?.generatedImages?.some(
              (g) =>
                (g.relativePath && g.relativePath === img.relativePath) ||
                (g.id && g.id !== 'ref:0' && g.id === img.id)
            ) ||
              (img.relativePath && n.params?.previewRelativePath === img.relativePath) ||
              nodeContainsFilmMedia(n, img.relativePath))
        ) ?? imageSourceEdges[idx]
      if (matched && !isMultiVisualSourceEdge(matched.edge, matched.node)) {
        usedImgEdgeIndices.add(matched.edgeIdx)
      }
      const matchedNode = matched?.node
      if (!matchedNode) {
        orderedVisuals.push({
          id: img.id,
          kind: 'image',
          dataUrl: img.dataUrl,
          relativePath: img.relativePath,
          createdAt: img.createdAt,
          title: img.title,
          _order: 100000 + idx
        })
        return img
      }
      const gifRel =
        (typeof matchedNode.params?.svgGifRelativePath === 'string' &&
          matchedNode.params.svgGifRelativePath.trim()) ||
        (typeof matchedNode.params?.animGifRelativePath === 'string' &&
          matchedNode.params.animGifRelativePath.trim()) ||
        ''
      const title = img.title?.trim() || matchedNode.title?.trim()
      const shotNum = extractShotNum(title) ?? extractShotNum(matchedNode.title)
      const upgraded: GraphImageItem = {
        ...img,
        ...(gifRel ? { relativePath: gifRel } : {}),
        ...(title ? { title } : {})
      }
      orderedVisuals.push({
        id: upgraded.id,
        kind: 'image',
        dataUrl: upgraded.dataUrl,
        relativePath: upgraded.relativePath,
        createdAt: upgraded.createdAt,
        title: upgraded.title,
        _order:
          shotNum !== null
            ? shotNum * 100000 + matched.edgeIdx * 10 + idx
            : 10000000 + matched.edgeIdx * 10 + idx
      })
      return upgraded
    })

    const usedVidEdgeIndices = new Set<number>()
    videos.forEach((v, idx) => {
      const matched =
        videoSourceEdges.find(
          ({ node: n, edgeIdx }) =>
            !usedVidEdgeIndices.has(edgeIdx) &&
            (n.params?.generatedVideos?.some(
              (g) =>
                (g.relativePath && g.relativePath === v.relativePath) ||
                (g.id && g.id !== 'ref:0' && g.id === v.id)
            ) ||
              (v.relativePath &&
                (n.params?.previewRelativePath === v.relativePath ||
                  n.params?.rebuildLastOutput === v.relativePath)) ||
              nodeContainsFilmMedia(n, v.relativePath))
        ) ?? videoSourceEdges[idx]
      if (matched && !isMultiVisualSourceEdge(matched.edge, matched.node)) {
        usedVidEdgeIndices.add(matched.edgeIdx)
      }
      const title = matched?.node.title?.trim()
      const shotNum = extractShotNum(title)
      const edgeOrder = matched?.edgeIdx ?? idx
      orderedVisuals.push({
        id: v.id,
        kind: 'video',
        dataUrl: v.dataUrl,
        relativePath: v.relativePath,
        createdAt: v.createdAt,
        ...(title ? { title } : {}),
        _order:
          shotNum !== null
            ? shotNum * 100000 + 10000 + edgeOrder * 10 + idx
            : 10000000 + 10000 + edgeOrder * 10 + idx
      })
    })
    orderedVisuals.sort((a, b) => a._order - b._order)

    for (const { node: imgNode } of imageSourceEdges) {
      if (imgNode.typeId !== 'comic.page') continue
      const rawComicPage =
        typeof imgNode.params?.comicPage === 'string' ? imgNode.params.comicPage.trim() : ''
      if (!rawComicPage) continue
      const matchedImg = images.find(
        (im) =>
          im.id === `comic-page:${imgNode.id}` ||
          (im.relativePath && im.relativePath === imgNode.params?.previewRelativePath)
      )
      const pageRel =
        matchedImg?.relativePath?.trim() ||
        imgNode.params?.previewRelativePath?.trim() ||
        imgNode.params?.generatedImages?.[0]?.relativePath?.trim() ||
        undefined
      const panelPrefix = `comic-panel:${imgNode.id}:`
      const bubblePrefix = `comic-bubble:${imgNode.id}:`
      const panelImageRelativePaths: Record<string, string> = {}
      const bubbleImageRelativePaths: Record<string, string> = {}
      for (const g of imgNode.params?.generatedImages ?? []) {
        const gid = typeof g.id === 'string' ? g.id : ''
        const grel = typeof g.relativePath === 'string' ? g.relativePath.trim() : ''
        if (!grel) continue
        if (gid.startsWith(panelPrefix)) {
          const panelId = gid.slice(panelPrefix.length)
          if (panelId) panelImageRelativePaths[panelId] = grel
        } else if (gid.startsWith(bubblePrefix)) {
          const bubbleId = gid.slice(bubblePrefix.length)
          if (bubbleId) bubbleImageRelativePaths[bubbleId] = grel
        }
      }
      comicPages.push({
        nodeId: imgNode.id,
        ...(imgNode.title?.trim() ? { nodeTitle: imgNode.title.trim() } : {}),
        comicPage: rawComicPage,
        ...(pageRel ? { pageImageRelativePath: pageRel } : {}),
        ...(Object.keys(panelImageRelativePaths).length > 0 ? { panelImageRelativePaths } : {}),
        ...(Object.keys(bubbleImageRelativePaths).length > 0 ? { bubbleImageRelativePaths } : {})
      })
    }

    const voiceSourceEdges = incomingEdges
      .map((e, edgeIdx) => ({ edge: e, node: nodeById.get(e.source), edgeIdx }))
      .filter(
        (item): item is { edge: typeof item.edge; node: GraphNode; edgeIdx: number } =>
          Boolean(item.node) &&
          (item.edge.targetPort === 'in-voice' || item.edge.targetPort === 'in-voices')
      )

    rawVoices.forEach((v, idx) => {
      const matched =
        voiceSourceEdges.find(
          ({ node: n }) =>
            n.params?.generatedVoices?.some(
              (g) =>
                (g.id && g.id === v.id) || (g.relativePath && g.relativePath === v.relativePath)
            ) ||
            (n.params?.previewRelativePath && n.params.previewRelativePath === v.relativePath)
        ) ?? voiceSourceEdges[idx]
      const matchedNode = matched?.node
      if (matchedNode?.typeId === 'asset.music') {
        music.push(v)
        return
      }
      const isSfxNode = matchedNode?.typeId === 'asset.sfx'
      const spokenText = isSfxNode
        ? ''
        : (
            matchedNode?.params?.notes?.trim() ||
            matchedNode?.params?.generateInstruction?.trim() ||
            matchedNode?.params?.text?.trim() ||
            ''
          )
            .replace(/@\d+/g, '')
            .trim()
      const title = matchedNode?.title?.trim()
      const shotNum = extractShotNum(title)
      voices.push({
        ...v,
        ...(spokenText ? { text: spokenText } : {}),
        ...(title ? { title } : {}),
        trackKind: isSfxNode ? 'sfx' : 'voice',
        _order:
          shotNum !== null
            ? shotNum * 100 + (matched?.edgeIdx ?? idx)
            : 1000 + (matched?.edgeIdx ?? idx)
      })
    })
    voices.sort((a, b) => (a._order ?? 0) - (b._order ?? 0))

    // 古画一镜入画等混合入画模式（同时含取景切片图与写实复活视频，且非动态漫页面模式）：
    // 若未接入或未水合出 subtitles，从图内识图节点/切片节点提取，或对尚未命名的古画切片即时调用多模态识图提炼场景名与专业历史文博解说词；
    // 若尚未配置独立历史解说配音轨且支持 generateSpeech，自动合成文博解说旁白。
    if (comicPages.length === 0 && images.length > 0 && videos.length > 0) {
      const sortedImgVis = orderedVisuals.filter((v) => v.kind === 'image')
      for (let actIdx = 0; actIdx < sortedImgVis.length; actIdx++) {
        const imgVis = sortedImgVis[actIdx]!
        const actNum = extractShotNum(imgVis.title) ?? actIdx + 1
        const actMatchingNodes = doc.nodes.filter((n) => {
          const nNum = extractShotNum(n.title) ?? extractShotNum(n.id)
          return nNum === actNum
        })
        const voiceNode = actMatchingNodes.find((n) => n.typeId === 'asset.voice')
        const recognizeNode = actMatchingNodes.find((n) => n.typeId === 'image.toPrompt')
        const cropNode = actMatchingNodes.find((n) => n.typeId === 'image.process')
        const videoNode = actMatchingNodes.find((n) => n.typeId === 'asset.video')
        const realNode = actMatchingNodes.find((n) => n.typeId === 'asset.image')
        const rootScrollHints = doc.nodes
          .filter(
            (n) =>
              n.typeId === 'asset.image' &&
              (extractShotNum(n.title) ?? extractShotNum(n.id)) === null
          )
          .flatMap((n) => [
            n.title,
            typeof n.params?.previewRelativePath === 'string'
              ? n.params.previewRelativePath
              : undefined
          ])
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)

        let rawText =
          subtitles[actIdx]?.trim() ||
          (typeof voiceNode?.params?.generateInstruction === 'string' &&
            voiceNode.params.generateInstruction.trim()) ||
          (typeof recognizeNode?.params?.text === 'string' && recognizeNode.params.text.trim()) ||
          (typeof cropNode?.params?.text === 'string' && cropNode.params.text.trim()) ||
          ''

        const existingCleanTitle = cleanActSceneTitle(imgVis.title || cropNode?.title, actIdx)
        if (!rawText && !existingCleanTitle && ctx.generateText) {
          try {
            let imgUrl = imgVis.dataUrl?.trim() ?? ''
            if (!imgUrl && ctx.resolveImageUrls) {
              imgUrl =
                (
                  await ctx.resolveImageUrls([
                    {
                      dataUrl: imgVis.dataUrl || '',
                      relativePath: imgVis.relativePath
                    }
                  ])
                ).find(Boolean) ?? ''
            }
            if (imgUrl) {
              const vlmRes = await ctx.generateText({
                system:
                  'You are a Chief Curator of Classical Painting at the Palace Museum and a historical documentary writer. Inspect the painting slice and output ONLY valid JSON: {"sceneName": "四字古风场景名", "subtitle": "四十至六十字专业历史文博解说词，严格依据画面真实所绘题材（如宫廷骏马、青绿山水、仕女庭院或市井人物）剖析朝代笔墨技法与画中意境，严禁套用画面中不存在的虹桥舟船或街市典故"}', // cjk-ok
                prompt: `Analyze Act ${actNum} of this classical painting and write an authoritative museum-grade documentary commentary in Chinese strictly matching what is visible in the image. Return JSON only.`,
                images: [imgUrl],
                visionGrounding: true
              })
              const jsonMatch = vlmRes?.text?.match(/\{[\s\S]*\}/)
              if (jsonMatch) {
                const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>
                const sName =
                  typeof parsed.sceneName === 'string'
                    ? parsed.sceneName.replace(/^[【[\s]+|[】\]\s]+$/g, '').trim()
                    : ''
                const sSub = typeof parsed.subtitle === 'string' ? parsed.subtitle.trim() : ''
                if (sName) {
                  const fullSceneTitle = sName.includes(`第${actNum}幕`) // cjk-ok
                    ? sName
                    : `第${actNum}幕 · ${sName}` // cjk-ok
                  imgVis.title = fullSceneTitle
                  rawText = sSub ? `【${fullSceneTitle}】${sSub}` : `【${fullSceneTitle}】`
                  if (cropNode) {
                    cropNode.title = fullSceneTitle
                    cropNode.params = { ...cropNode.params, text: rawText }
                  }
                }
              }
            }
          } catch {
            // VLM 识图失败时静默回退到专业历史文博解说词库
          }
        }

        const plan = parseActSceneSubtitlePlan({
          actIndex: actIdx,
          rawText: rawText || undefined,
          titleCandidates: [imgVis.title, cropNode?.title, videoNode?.title, realNode?.title],
          fallbackPromptTexts: [
            videoNode?.params?.generateInstruction,
            realNode?.params?.generateInstruction,
            ...rootScrollHints
          ]
        })
        imgVis.title = plan.sceneTitle
        subtitles[actIdx] = `【${plan.sceneTitle}】${plan.narrationText}`

        const existingActVoices = voices.filter(
          (vo) => vo.trackKind !== 'sfx' && (extractShotNum(vo.title) ?? -1) === actNum
        )
        if (existingActVoices.length === 0 && ctx.generateSpeech) {
          try {
            const ttsRes = await ctx.generateSpeech({
              input: plan.narrationText,
              voice: 'onyx',
              name: `act${actNum}_narration`
            })
            if (ttsRes?.relativePath?.trim()) {
              voices.push({
                id: ttsRes.assetId?.trim() || ttsRes.relativePath.trim(),
                relativePath: ttsRes.relativePath.trim(),
                title: `${plan.sceneTitle} · 画面解说旁白`, // cjk-ok
                text: plan.narrationText,
                trackKind: 'voice',
                lane: 0,
                _order: actNum * 100
              })
            }
          } catch {
            // 未配置语音合成模型时静默跳过，保留解说字幕与环境音
          }
        }
      }
      voices.sort((a, b) => (a._order ?? 0) - (b._order ?? 0))
    }

    // 动态漫（comic.page -> output.timeline）：若未连接外部配音轨且支持 generateSpeech，
    // 自动按分镜与气泡阅读顺序提取台词，优先查询角色音色档案（voiceProfile）或按角色名分配差异化音色，并以 3 路受控并发合成配音（命中缓存直接复用）
    if (comicPages.length > 0 && voices.length === 0 && ctx.generateSpeech) {
      const ttsVoices = ['onyx', 'nova', 'alloy', 'shimmer', 'echo', 'fable'] as const
      const speakerVoiceMap = new Map<string, string>()
      const cachedVoicesById = new Map<string, string>()
      for (const prev of ctx.node.params.generatedVoices ?? []) {
        if (prev?.id && prev?.relativePath?.trim()) {
          cachedVoicesById.set(prev.id, prev.relativePath.trim())
        }
      }
      interface PendingBubbleTtsTask {
        order: number
        cacheKey: string
        cachedRelPath?: string
        spokenText: string
        speaker?: string
        chosenVoice: string
        name: string
        title: string
      }
      const tasks: PendingBubbleTtsTask[] = []
      let voiceOrder = 0
      for (const cp of comicPages) {
        const parsedPage = readComicPageFromGenParams({ comicPage: cp.comicPage })
        if (!parsedPage) continue
        const lines = extractComicDialogueLines(parsedPage)
        for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
          const line = lines[lineIdx]!
          const spokenText = line.text.trim()
          if (!spokenText) continue
          const speakerKey = (line.speaker?.trim() || '').toLowerCase()
          let chosenVoice: string = line.shape === 'narration' ? 'onyx' : 'nova'
          if (speakerKey) {
            const existing = speakerVoiceMap.get(speakerKey)
            if (existing) {
              chosenVoice = existing
            } else {
              chosenVoice = ttsVoices[speakerVoiceMap.size % ttsVoices.length]!
              speakerVoiceMap.set(speakerKey, chosenVoice)
            }
          }
          const cacheKey = `comic-tts:${cp.nodeId}:${line.bubbleId}:${chosenVoice}:${spokenText}`
          const cachedRelPath = cachedVoicesById.get(cacheKey)
          tasks.push({
            order: voiceOrder++,
            cacheKey,
            cachedRelPath:
              cachedRelPath && (!ctx.hasAsset || ctx.hasAsset(cachedRelPath))
                ? cachedRelPath
                : undefined,
            spokenText,
            speaker: line.speaker?.trim() || undefined,
            chosenVoice,
            name: `comic_${cp.nodeId}_p${line.panelIndex + 1}_b${lineIdx + 1}`,
            title: line.speaker
              ? `Panel ${line.panelIndex + 1} · ${line.speaker}`
              : `Panel ${line.panelIndex + 1} · #${lineIdx + 1}`
          })
        }
      }

      const concurrency = 3
      for (let i = 0; i < tasks.length; i += concurrency) {
        const batch = tasks.slice(i, i + concurrency)
        const batchResults = await Promise.all(
          batch.map(async (t) => {
            if (t.cachedRelPath) {
              return {
                id: t.cacheKey,
                relativePath: t.cachedRelPath,
                title: t.title,
                text: t.spokenText,
                trackKind: 'voice' as const,
                lane: 0,
                _order: t.order
              }
            }
            try {
              const ttsRes = await ctx.generateSpeech!({
                input: t.spokenText,
                voice: t.chosenVoice,
                ...(t.speaker ? { voiceProfile: t.speaker } : {}),
                name: t.name
              })
              if (ttsRes?.relativePath?.trim()) {
                return {
                  id: t.cacheKey,
                  relativePath: ttsRes.relativePath.trim(),
                  title: t.title,
                  text: t.spokenText,
                  trackKind: 'voice' as const,
                  lane: 0,
                  _order: t.order
                }
              }
            } catch {
              // 未配置语音合成模型时静默跳过，保留分镜逐字卡拉OK字幕
            }
            return null
          })
        )
        for (const item of batchResults) {
          if (item) voices.push(item)
        }
      }
      voices.sort((a, b) => (a._order ?? 0) - (b._order ?? 0))
    }
  } else {
    voices.push(...rawVoices)
    videos.forEach((v, idx) => {
      orderedVisuals.push({
        id: v.id,
        kind: 'video',
        dataUrl: v.dataUrl,
        relativePath: v.relativePath,
        createdAt: v.createdAt,
        _order: idx
      })
    })
    images.forEach((img, idx) => {
      orderedVisuals.push({
        id: img.id,
        kind: 'image',
        dataUrl: img.dataUrl,
        relativePath: img.relativePath,
        createdAt: img.createdAt,
        title: img.title,
        _order: videos.length + idx
      })
    })
  }

  const visuals: GraphTimelineVisualItem[] = orderedVisuals.map(({ _order: _, ...rest }) => rest)
  const cleanVoices = voices.map(({ _order: _, ...rest }) => rest)

  let composed: { relativePath?: string; assetId?: string } | null = null
  if (ctx.composeTimelineVideo) {
    try {
      composed = await ctx.composeTimelineVideo({
        nodeId: ctx.node.id,
        ...(doc ? { document: doc } : {}),
        videos,
        ...(images.length ? { images } : {}),
        ...(visuals.length ? { visuals } : {}),
        voices: cleanVoices,
        ...(music.length ? { music } : {}),
        ...(subtitles.length ? { subtitles } : {}),
        ...(comicPages.length ? { comicPages } : {}),
        signal: ctx.signal
      })
    } catch (err) {
      if (comicPages.length > 0 || (videos.length === 0 && images.length > 0)) {
        throw err
      }
      composed = null
    }
  }

  const composedItem: GraphVideoItem | null = composed?.relativePath?.trim()
    ? {
        id: composed.assetId?.trim() || 'timeline-composed',
        relativePath: composed.relativePath.trim(),
        createdAt: formatGeneratedMediaStamp()
      }
    : null

  const outputVideos = composedItem
    ? [composedItem, ...videos.filter((v) => v.relativePath?.trim() !== composedItem.relativePath)]
    : videos

  const previewRelativePath =
    composedItem?.relativePath ||
    videos[0]?.relativePath?.trim() ||
    images[0]?.relativePath?.trim() ||
    undefined
  const previewDataUrl = composedItem
    ? undefined
    : videos[0]?.dataUrl?.trim() || images[0]?.dataUrl?.trim() || undefined
  const paramsPatch = {
    resultText: '',
    text: '',
    generatedVideos: outputVideos.map((video) => ({
      id: video.id,
      dataUrl: video.dataUrl,
      relativePath: video.relativePath,
      createdAt: video.createdAt
    })),
    ...(voices.length
      ? {
          generatedVoices: voices.map((voice) => ({
            id: voice.id,
            relativePath: voice.relativePath,
            createdAt: voice.createdAt
          }))
        }
      : {}),
    cameraShots: [] as [],
    previewDataUrl: previewDataUrl || '',
    previewRelativePath: previewRelativePath || '',
    outputKind: 'video' as GraphOutputKind,
    inputDataType: GraphPortType.video
  }
  ctx.node.params = { ...ctx.node.params, ...paramsPatch }
  ctx.patchNode?.({ params: paramsPatch })
  return { out: { kind: 'videos', items: outputVideos } }
}
