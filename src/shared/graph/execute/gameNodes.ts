import {
  buildFromParams,
  buildInput,
  linkedBuild,
  buildSystemOutput
} from '../../gameAssets/build/node'
import { parseBuild } from '../../gameAssets/build/kernel'
import {
  linkedNumerical,
  numericalFromParams,
  numericalInput
} from '../../gameAssets/simulation/node'
import { needsNumbers, type NumericalDocument } from '../../gameAssets/simulation/types'
import { buildNumericalOutput } from '../../gameAssets/simulation/output'
import { parseNumerical } from '../../gameAssets/simulation/numeric'
import { buildGeneratedMediaFileKey, formatGeneratedMediaStamp } from '../../domain'
import type { GraphNodeParams } from '../types'
import {
  linkedMechanics,
  mechanicsInput,
  mechanicsFromText,
  parseEconomyModel,
  readEconomyModelJson
} from '../../gameAssets/economy/node'
import { buildEconomyOutput } from '../../gameAssets/economy/output'
import { economyBrief } from '../../gameAssets/economy/brief'
import {
  readMxDiagramJson,
  resolveGameSimulationSettings
} from '../../gameAssets/gameSimulationSettings'
import {
  applyAudioShaperPcm,
  applyBorderFloodColorKey,
  applyEqualPowerLoopCrossfadePcm,
  applyGameAudioEnvironmentFxPcm,
  decodeWavBytesToPcm,
  encodePcmToWavDataUrl,
  encodeRgbaToPngDataUrl,
  hasNativeTransparentPixels,
  normalizeIntegratedLufsPcm,
  normalizePeakPcm,
  planSfxVariantMatrix,
  resamplePitchShiftPcm,
  splitBgmIntroAndSeamlessLoop,
  synthesizeGameSeedPcm,
  trimSilencePcm,
  type GameAudioEnvironmentFx,
  type GameAudioSynthPreset,
  analyzeMxEconomyHealth,
  analyzeMultiplierPipeline,
  applyMxDiagnosticQuickFixInPlace,
  createMxWorkbenchPreset,
  generateMxAgentWithAi,
  lintMxDocumentTopology,
  mapMxTemplateToWorkbenchPreset,
  matchMxTemplateFromPrompt,
  MX_TEMPLATES,
  type MxDocument,
  type MxTemplateId,
  parseMxDocumentJson,
  renderMxPreviewRgba,
  runMxArchetypeBalanceMatrix,
  runMxCombatKernelSimulation,
  runMxCommercialCohortAnalysis,
  runMxDeckRemovalRoiAnalysis,
  runMxEncounterCounterMatrix,
  runMxForecast,
  runMxLootAndSubstatSimulation,
  runMxPoolDilutionAnalysis,
  runMxRoguelikeEnvelopeSimulation,
  runMxSimulation,
  synthesizeMxDiagramFromPrompt,
  synthesizeMxWorkbenchFromPrompt,
  exportMxCommercialQaReportMarkdown,
  exportMxNarrativeProgressionBrief,
  exportMxForecastCsv,
  exportMxGodotGd,
  exportMxToMermaid,
  exportMxUnityCs,
  exportWorkbenchToGameDataTables
} from '../../gameAssets'
import {
  dualVoiceGalleryOutputs,
  flattenTextValues,
  flattenTextsValues,
  flattenVoicesValues,
  newestVoiceSelectedId,
  stripEmbeddedImageData
} from './gallery'
import { hydrateTextItems } from './helpers'
import { collectIncomingValues } from './incoming'
import { materializeGeneratedBatch, mergeGeneratedVoices } from './materialize'
import type { GraphImageItem, GraphValue, GraphVoiceItem, NodeExecuteContext } from './types'

async function encodeRgbaWithCtx(
  ctx: NodeExecuteContext,
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Promise<string> {
  if (ctx.uiRgbaCodec?.encodeRgbaPng) {
    try {
      const encoded = await ctx.uiRgbaCodec.encodeRgbaPng({ width, height, data: rgba })
      if (encoded?.startsWith('data:image/')) return encoded
    } catch {
      /* fallback to pure-JS PNG encoder */
    }
  }
  return encodeRgbaToPngDataUrl(rgba, width, height)
}

function base64ToUint8Array(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'))
  }
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

async function resolveIncomingAudioPcm(
  ctx: NodeExecuteContext,
  mode: 'loop_bgm' | 'bgm_intro_loop' | 'sfx_variants'
): Promise<{ channels: Float32Array[]; sampleRate: number; sourceName: string }> {
  const incoming = [
    ...(ctx.inputs.in ?? []),
    ...(ctx.inputs['in-voice'] ?? []),
    ...collectIncomingValues(ctx.inputs)
  ]
  const voiceItems = flattenVoicesValues(incoming)
  let relativePath = voiceItems[0]?.relativePath?.trim()
  let assetId = voiceItems[0]?.id?.trim()

  if (!relativePath && !assetId) {
    for (const v of incoming) {
      if (v.kind === 'asset' && v.assetType === 'voice') {
        assetId = v.assetId
        relativePath = v.relativePath
        break
      }
    }
  }

  let mediaUrl: string | undefined
  if (relativePath && ctx.resolveProjectMediaUrl) {
    mediaUrl = await ctx.resolveProjectMediaUrl(relativePath)
  }
  if (!mediaUrl && assetId && ctx.resolveAssetMediaUrl) {
    mediaUrl = await ctx.resolveAssetMediaUrl(assetId)
  }

  if (mediaUrl?.startsWith('data:audio/wav;base64,')) {
    const b64 = mediaUrl.slice('data:audio/wav;base64,'.length)
    const decoded = decodeWavBytesToPcm(base64ToUint8Array(b64))
    if (decoded && decoded.channels.length) {
      return {
        ...decoded,
        sourceName: relativePath ? relativePath.split('/').pop() || 'audio' : 'audio'
      }
    }
  }

  if (
    mediaUrl &&
    typeof window !== 'undefined' &&
    typeof fetch === 'function' &&
    (window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
  ) {
    try {
      const resp = await fetch(mediaUrl)
      const arrayBuf = await resp.arrayBuffer()
      const wavDirect = decodeWavBytesToPcm(new Uint8Array(arrayBuf))
      if (wavDirect && wavDirect.channels.length) {
        return {
          ...wavDirect,
          sourceName: relativePath ? relativePath.split('/').pop() || 'audio' : 'audio'
        }
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const audioCtx = new AudioCtx()
      try {
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuf.slice(0))
        const numCh = Math.min(2, audioBuffer.numberOfChannels)
        const channels: Float32Array[] = []
        for (let ch = 0; ch < numCh; ch++) {
          channels.push(new Float32Array(audioBuffer.getChannelData(ch)))
        }
        return {
          channels,
          sampleRate: audioBuffer.sampleRate,
          sourceName: relativePath ? relativePath.split('/').pop() || 'audio' : 'audio'
        }
      } finally {
        void audioCtx.close().catch(() => {})
      }
    } catch {
      /* fallback to procedural seed synth */
    }
  }

  const isBgmMode = mode === 'loop_bgm' || mode === 'bgm_intro_loop'
  const preset: GameAudioSynthPreset =
    ctx.node.params.gameAudioSynthPreset ?? (isBgmMode ? 'chiptune_bgm' : 'sword_slash')
  const synth = synthesizeGameSeedPcm(
    isBgmMode && !ctx.node.params.gameAudioSynthPreset ? 'chiptune_bgm' : preset,
    22050,
    {
      durationScale: Number(
        ctx.node.params.gameAudioSynthDuration ?? (mode === 'bgm_intro_loop' ? 1.8 : 1)
      ),
      basePitchSemitones: Number(ctx.node.params.gameAudioBasePitch ?? 0)
    }
  )
  return {
    ...synth,
    sourceName: isBgmMode ? 'bgm_synth' : `${preset}_synth`
  }
}

/**
 * `game.audioDsp`：游戏音频工坊节点。
 * - `loop_bgm`：对输入音频执行等功率正余弦首尾交叉淡化（Equal-Power Loop Crossfade），消除循环接缝爆音；
 * - `bgm_intro_loop`：在过零点将 BGM 切分为前奏（`*_intro.wav`）与无缝循环主段（`*_loop.wav`）；
 * - `sfx_variants`：首尾静音自动修剪（0ms 瞬态触发）+ N× Hermite 三次插值变调变速防听觉疲劳派生；
 * - 支持 6 类游戏声学环境滤镜与 -14/-16 LUFS 积分响度归一化。
 */
export async function executeGameAudioDspNode(
  ctx: NodeExecuteContext
): Promise<Record<string, GraphValue>> {
  const modeRaw = ctx.node.params.gameAudioDspMode
  const mode: 'loop_bgm' | 'bgm_intro_loop' | 'sfx_variants' =
    modeRaw === 'sfx_variants'
      ? 'sfx_variants'
      : modeRaw === 'bgm_intro_loop'
        ? 'bgm_intro_loop'
        : 'loop_bgm'
  const crossfadeSec = Math.max(
    0.1,
    Math.min(8, Number(ctx.node.params.gameAudioCrossfadeSec ?? 1.5))
  )
  const introSec = Math.max(0.2, Math.min(30, Number(ctx.node.params.gameAudioIntroSec ?? 2.0)))
  const targetLufs =
    ctx.node.params.gameAudioTargetLufs != null
      ? Math.max(-30, Math.min(-6, Number(ctx.node.params.gameAudioTargetLufs)))
      : undefined
  const trimThresholdDb = Math.max(
    -70,
    Math.min(-18, Number(ctx.node.params.gameAudioTrimThresholdDb ?? -42))
  )
  const variantCount = Math.max(
    1,
    Math.min(8, Math.round(Number(ctx.node.params.gameAudioVariantCount ?? 4)))
  )
  const pitchSpread = Math.max(
    0.2,
    Math.min(6, Number(ctx.node.params.gameAudioPitchSpread ?? 2.2))
  )
  const envFx: GameAudioEnvironmentFx = ctx.node.params.gameAudioEnvFx ?? 'none'
  const normalize = ctx.node.params.gameAudioNormalize !== false
  const highPassHz = Math.max(20, Math.min(1200, Number(ctx.node.params.gameAudioHighPassHz ?? 20)))
  const lowPassHz = Math.max(
    800,
    Math.min(20000, Number(ctx.node.params.gameAudioLowPassHz ?? 20000))
  )
  const releaseTighten = Math.max(
    0,
    Math.min(0.85, Number(ctx.node.params.gameAudioReleaseTighten ?? 0))
  )

  const { channels, sampleRate, sourceName } = await resolveIncomingAudioPcm(ctx, mode)
  const baseStem = sourceName.replace(/\.[^.]+$/, '') || 'game_audio'
  const stamp = formatGeneratedMediaStamp()
  const createdAt = new Date().toISOString()
  const batch: GraphVoiceItem[] = []
  let report = ''

  const postProcessChannel = (ch: Float32Array): Float32Array => {
    const shaped = applyAudioShaperPcm(ch, sampleRate, {
      highPassHz,
      lowPassHz,
      releaseTighten
    })
    const withFx =
      envFx !== 'none' ? applyGameAudioEnvironmentFxPcm(shaped, sampleRate, envFx) : shaped
    if (normalize && targetLufs != null) {
      return normalizeIntegratedLufsPcm(withFx, targetLufs, -1.0).data
    }
    return normalize ? normalizePeakPcm(withFx, -1.0) : withFx
  }

  if (mode === 'bgm_intro_loop') {
    const shapedChannels = channels.map((ch) => postProcessChannel(ch))
    const splitRes = splitBgmIntroAndSeamlessLoop(shapedChannels, sampleRate, {
      introDurationSec: introSec,
      loopCrossfadeSec: crossfadeSec
    })
    const introWavDataUrl = encodePcmToWavDataUrl(splitRes.introChannels, sampleRate)
    const loopWavDataUrl = encodePcmToWavDataUrl(splitRes.loopChannels, sampleRate)

    let introRelPath = `Cache/Voices/${baseStem}_intro_${stamp}.wav`
    let loopRelPath = `Cache/Voices/${baseStem}_loop_${stamp}.wav`
    if (ctx.saveRunMedia) {
      const [savedLoop, savedIntro] = await Promise.all([
        ctx.saveRunMedia({
          dataUrl: loopWavDataUrl,
          key: buildGeneratedMediaFileKey({
            hostAssetName: ctx.resolveHostAssetName?.(),
            nodeTitle: `${baseStem}_loop`,
            stamp
          }),
          outputDir: ctx.node.params.mediaOutputDir?.trim() || undefined,
          node: ctx.node
        }),
        ctx.saveRunMedia({
          dataUrl: introWavDataUrl,
          key: buildGeneratedMediaFileKey({
            hostAssetName: ctx.resolveHostAssetName?.(),
            nodeTitle: `${baseStem}_intro`,
            stamp
          }),
          outputDir: ctx.node.params.mediaOutputDir?.trim() || undefined,
          node: ctx.node
        })
      ])
      if (savedLoop?.trim()) loopRelPath = savedLoop.trim()
      if (savedIntro?.trim()) introRelPath = savedIntro.trim()
    }
    batch.push(
      {
        id: `audio-dsp:${ctx.node.id}:${stamp}:loop`,
        createdAt,
        relativePath: loopRelPath
      },
      {
        id: `audio-dsp:${ctx.node.id}:${stamp}:intro`,
        createdAt,
        relativePath: introRelPath
      }
    )
    report = `BGM Intro+Loop | Intro ${splitRes.introDurationSec}s + Loop ${splitRes.loopDurationSec}s @ ${sampleRate}Hz | Crossfade ${crossfadeSec}s`
  } else if (mode === 'loop_bgm') {
    const loopedChannels = channels.map((ch) =>
      postProcessChannel(applyEqualPowerLoopCrossfadePcm(ch, sampleRate, crossfadeSec))
    )
    const wavDataUrl = encodePcmToWavDataUrl(loopedChannels, sampleRate)
    let relativePath = `Cache/Voices/${baseStem}_loop_${stamp}.wav`
    if (ctx.saveRunMedia) {
      const saved = await ctx.saveRunMedia({
        dataUrl: wavDataUrl,
        key: buildGeneratedMediaFileKey({
          hostAssetName: ctx.resolveHostAssetName?.(),
          nodeTitle: `${baseStem}_loop`,
          stamp
        }),
        outputDir: ctx.node.params.mediaOutputDir?.trim() || undefined,
        node: ctx.node
      })
      if (saved?.trim()) relativePath = saved.trim()
    }
    batch.push({
      id: `audio-dsp:${ctx.node.id}:${stamp}:loop`,
      createdAt,
      relativePath
    })
    const outDurationSec = ((loopedChannels[0]?.length ?? 0) / sampleRate).toFixed(2)
    report = `Loop BGM | ${outDurationSec}s @ ${sampleRate}Hz | Crossfade ${crossfadeSec}s | FX: ${envFx} -> ${relativePath}`
  } else {
    const trimmedChannels = channels.map((ch) =>
      trimSilencePcm(ch, sampleRate, { thresholdDb: trimThresholdDb })
    )
    const variants = planSfxVariantMatrix({
      count: variantCount,
      pitchSpreadSemitones: pitchSpread,
      tempoSpread: 0.08
    })
    for (const v of variants) {
      const shiftedChannels = trimmedChannels.map((ch) =>
        postProcessChannel(resamplePitchShiftPcm(ch, v.semitoneOffset, v.trebleGainDb))
      )
      const wavDataUrl = encodePcmToWavDataUrl(shiftedChannels, sampleRate)
      const outStem = `${baseStem}_${v.variantId}`
      let relativePath = `Cache/Voices/${outStem}_${stamp}.wav`
      if (ctx.saveRunMedia) {
        const saved = await ctx.saveRunMedia({
          dataUrl: wavDataUrl,
          key: buildGeneratedMediaFileKey({
            hostAssetName: ctx.resolveHostAssetName?.(),
            nodeTitle: outStem,
            stamp
          }),
          outputDir: ctx.node.params.mediaOutputDir?.trim() || undefined,
          node: ctx.node
        })
        if (saved?.trim()) relativePath = saved.trim()
      }
      batch.push({
        id: `audio-dsp:${ctx.node.id}:${stamp}:${v.variantId}`,
        createdAt,
        relativePath
      })
    }
    report = `${variantCount}x SFX Variants | Trim ${trimThresholdDb}dB | Pitch +/-${pitchSpread}st | FX: ${envFx} @ ${sampleRate}Hz`
  }

  const generatedVoices = mergeGeneratedVoices(ctx, batch, `audio-dsp:${stamp}:keep`)
  const selectedVoiceId = newestVoiceSelectedId(generatedVoices)
  const previewRelativePath = batch[0]?.relativePath?.trim() || undefined
  const patchParams = {
    generatedVoices,
    selectedVoiceId,
    gameAudioDspMode: mode,
    gameAudioCrossfadeSec: crossfadeSec,
    gameAudioTrimThresholdDb: trimThresholdDb,
    gameAudioVariantCount: variantCount,
    gameAudioPitchSpread: pitchSpread,
    gameAudioEnvFx: envFx,
    gameAudioNormalize: normalize,
    gameAudioReport: report,
    ...(previewRelativePath ? { previewRelativePath } : {})
  }
  ctx.node.params = { ...ctx.node.params, ...patchParams }
  ctx.patchNode?.({ params: patchParams })

  return dualVoiceGalleryOutputs(generatedVoices, selectedVoiceId)
}

/**
 * `game.economy`：Machinations 风格游戏经济系统动力学建模与蒙特卡洛（Monte Carlo）数值平衡节点。
 * 同时输出高对比度「拓扑图 + P10/P50/P90 时序置信带曲线」预览图（`out`）与完整经济系统遥测/引擎脚本 JSON（`out-text`，可直接连入 `game.playable`）。
 */
export async function executeGameEconomyNode(
  ctx: NodeExecuteContext
): Promise<Record<string, GraphValue>> {
  const templateRaw = String(ctx.node.params.gameEconomyPreset ?? 'roguelike_run')
  const templateId: MxTemplateId = (
    MX_TEMPLATES.some((t) => t.id === templateRaw) ? templateRaw : 'roguelike_run'
  ) as MxTemplateId

  // Check if upstream text provides a custom Machinations diagram JSON
  const textInputs = [
    ...(ctx.inputs.in ?? []),
    ...(ctx.inputs['in-text'] ?? []),
    ...collectIncomingValues(ctx.inputs)
  ]
  const hydratedTextItems = await hydrateTextItems(flattenTextsValues(textInputs), ctx.readRunText)
  const incomingTexts = [
    ...flattenTextValues(textInputs).map((t) => t.text),
    ...hydratedTextItems.map((t) => t.text)
  ].filter(Boolean)

  const localDiagram = readMxDiagramJson(ctx.node.params)
  const upstream = incomingTexts.find((t) => t.includes('"nodes"') && t.includes('"edges"'))
  let rawDiagramJson = localDiagram
  if (upstream && !upstream.includes('"economy_model_bundle"')) {
    rawDiagramJson = upstream
    if (upstream.includes('"machinations_economy_bundle"')) {
      try {
        const bundle = JSON.parse(upstream)
        if (bundle.document?.schema === 'mx@2') rawDiagramJson = JSON.stringify(bundle.document)
      } catch {
        /* The existing parser can recover JSON embedded in prose. */
      }
    }
  }

  const rawPromptParam = (ctx.node.params as Record<string, unknown>).prompt
  const naturalPrompts = [
    typeof rawPromptParam === 'string' ? rawPromptParam : '',
    typeof ctx.node.params.text === 'string' &&
    !ctx.node.params.text.includes('"economy_model_bundle"') &&
    !ctx.node.params.text.includes('"machinations_economy_bundle"')
      ? ctx.node.params.text
      : '',
    typeof ctx.node.params.generateInstruction === 'string'
      ? ctx.node.params.generateInstruction
      : '',
    ...incomingTexts.filter(
      (t) =>
        !(t.includes('"nodes"') && t.includes('"edges"')) &&
        !t.includes('"economy_model_bundle"') &&
        !t.includes('"machinations_economy_bundle"')
    ),
    ctx.node.title ?? ''
  ]
    .map((s) => s.trim())
    .filter(Boolean)
  const promptHint = naturalPrompts.join(' ')

  let doc: MxDocument
  const hasExplicitDiagram =
    (typeof rawDiagramJson === 'string' && rawDiagramJson.trim().length > 0) ||
    Boolean(rawDiagramJson && typeof rawDiagramJson === 'object')

  if (hasExplicitDiagram) {
    doc = parseMxDocumentJson(rawDiagramJson, templateId, ctx.node.title)
    // 仅当旧图仍是完全未改动的默认 roguelike_run 初始种子图（10 节点 v2 模板或 7 节点旧种子），且用户/AI 通过提示词或标题指定了新经济类型时，才自动合成对应经济图（绝不覆盖自定义大图）
    const defaultRoguelikeV2Ids = [
      'explore',
      'depth',
      'gold_found',
      'monster_dmg',
      'earn_gold',
      'gold',
      'rest',
      'hp',
      'take_damage',
      'death'
    ]
    const defaultRoguelikeLegacyIds = ['explore', 'depth', 'gold', 'heal', 'hp', 'dmg', 'dead']
    const matchesDefaultNodeSet = (expected: string[]): boolean =>
      doc.nodes.length === expected.length &&
      expected.every((id) => doc.nodes.some((n) => n.id === id))
    const isUnmodifiedDefaultRoguelike =
      doc.templateId === 'roguelike_run' &&
      (matchesDefaultNodeSet(defaultRoguelikeV2Ids) ||
        matchesDefaultNodeSet(defaultRoguelikeLegacyIds))
    if (isUnmodifiedDefaultRoguelike && templateRaw === 'roguelike_run' && promptHint) {
      const matchedTpl = matchMxTemplateFromPrompt(promptHint)
      if (matchedTpl && matchedTpl !== 'roguelike_run') {
        doc = synthesizeMxDiagramFromPrompt(promptHint, matchedTpl, ctx.node.title)
      }
    }
  } else if (promptHint && templateRaw === 'roguelike_run') {
    doc = synthesizeMxDiagramFromPrompt(promptHint, templateId, ctx.node.title)
  } else {
    doc = parseMxDocumentJson(rawDiagramJson, templateId, ctx.node.title)
  }

  const presetId = doc.templateId ?? templateId
  // 若图中包含 Interactive 玩家交互节点，且当前未配置启用任何 AI Agent 且 botMode 为 off，
  // 在无头执行（运行画布节点）时自动挂载 AI 效用智能体驱动交互动作，避免交互分支静默为 0
  const hasInteractiveNodes = doc.nodes.some((n) => n.trigger === 'interactive')
  const hasActiveAgent = Array.isArray(doc.agents) && doc.agents.some((a) => a.enabled)
  if (hasInteractiveNodes && !hasActiveAgent && (doc.settings.botMode ?? 'off') === 'off') {
    const autoAgent = generateMxAgentWithAi(doc, { prompt: promptHint })
    doc.agents = [...(doc.agents ?? []), autoAgent]
  }

  const { steps, runs, seed } = resolveGameSimulationSettings(ctx.node.params, doc.settings)
  doc.settings = { ...doc.settings, steps, runs, seed }

  // 若自定义图存在拓扑反模式（6 类拓扑错误）或转换器饥饿阻塞（starved_converter），在仿真前自动自愈
  if (hasExplicitDiagram) {
    const preLint = lintMxDocumentTopology(doc)
    for (const tw of preLint) {
      applyMxDiagnosticQuickFixInPlace(doc, {
        id: `diag_topo_${tw.code}_${tw.edgeId ?? tw.nodeId ?? 'x'}`,
        severity: tw.severity,
        kind: 'topology_error',
        nodeId: tw.nodeId,
        nodeLabel: tw.message
      })
    }
    const preRun = runMxSimulation(doc, { steps, seed })
    const preHealth = analyzeMxEconomyHealth(doc, preRun)
    for (const f of preHealth.findings) {
      if (f.kind === 'starved_converter') {
        applyMxDiagnosticQuickFixInPlace(doc, f, { seed })
      }
    }
  }

  const forecast = runMxForecast(doc, { runs, steps, seed })
  const playRun = runMxSimulation(doc, { steps, seed, name: 'Play 1' })
  const healthReport = analyzeMxEconomyHealth(doc, playRun)
  const topologyWarnings = healthReport.topologyWarnings ?? lintMxDocumentTopology(doc)
  const wbFallbackPreset = mapMxTemplateToWorkbenchPreset(presetId)
  const wb =
    doc.workbench ??
    (promptHint
      ? synthesizeMxWorkbenchFromPrompt(promptHint, wbFallbackPreset)
      : createMxWorkbenchPreset(wbFallbackPreset))
  doc.workbench = wb
  const wbMultiplier = analyzeMultiplierPipeline(wb.multiplier)
  const wbLoot = runMxLootAndSubstatSimulation({
    ...wb.lootRoll,
    runs: Math.min(400, runs * 5),
    seed
  })
  const wbCombat = runMxCombatKernelSimulation({
    ...wb.combatKernel,
    runs: Math.min(300, runs * 4),
    seed
  })
  const wbEnvelope = runMxRoguelikeEnvelopeSimulation({
    ...wb.roguelikeEnvelope,
    runs: Math.min(300, runs * 4),
    seed
  })
  const wbCounterMatrix = runMxEncounterCounterMatrix({
    ...wb.combatKernel,
    runs: Math.min(160, runs * 3),
    seed
  })
  const wbDeckRemovalRoi = runMxDeckRemovalRoiAnalysis({
    ...wb.combatKernel,
    runs: Math.min(160, runs * 3),
    seed
  })
  const wbPoolDilution = runMxPoolDilutionAnalysis({
    ...wb.lootRoll,
    runs: Math.min(160, runs * 3),
    seed
  })
  const wbArchetypeBalance = runMxArchetypeBalanceMatrix({
    ...wb.combatKernel,
    runs: Math.min(160, runs * 3),
    seed
  })
  const wbCommercialCohorts = runMxCommercialCohortAnalysis({
    ...wb.lootRoll,
    runs: Math.min(180, runs * 3),
    seed
  })
  const wbQaReportMarkdown = exportMxCommercialQaReportMarkdown(wb)
  const wbNarrativeBrief = exportMxNarrativeProgressionBrief(wb, doc)
  const wbDataTables = exportWorkbenchToGameDataTables(wb)
  const rendered = renderMxPreviewRgba(doc, forecast, 640, 400)
  const economyPayloadJson = JSON.stringify(
    {
      kind: 'machinations_economy_bundle',
      schemaVersion: 2,
      document: doc,
      forecast: {
        runs: forecast.runs,
        steps: forecast.steps,
        seed: forecast.seed,
        endHitRate: forecast.endHitRate,
        endStepP50: forecast.endStepP50,
        endReasons: forecast.endReasons,
        sourceSinkRatio: forecast.sourceSinkRatio,
        series: forecast.series.map((s) => ({
          nodeId: s.nodeId,
          label: s.label,
          p10: s.p10,
          p50: s.p50,
          p90: s.p90,
          mean: s.mean
        }))
      },
      play: {
        stepsRun: playRun.stepsRun,
        ended: playRun.ended,
        endReason: playRun.endReason,
        final: playRun.snapshots[playRun.snapshots.length - 1]
      },
      healthReport,
      topologyWarnings,
      workbenchReport: {
        activePresetId: wb.activePresetId,
        multiplier: wbMultiplier,
        lootRoll: wbLoot,
        combatKernel: wbCombat,
        roguelikeEnvelope: wbEnvelope,
        counterMatrix: wbCounterMatrix,
        deckRemovalRoi: wbDeckRemovalRoi,
        poolDilution: wbPoolDilution,
        archetypeBalance: wbArchetypeBalance,
        commercialCohorts: wbCommercialCohorts,
        qaReportMarkdown: wbQaReportMarkdown,
        narrativeProgressionBrief: wbNarrativeBrief,
        dataTableBundle: wbDataTables
      },
      qaReportMarkdown: wbQaReportMarkdown,
      narrativeProgressionBrief: wbNarrativeBrief,
      dataTableBundle: wbDataTables,
      mermaidDiagram: exportMxToMermaid(doc),
      telemetryCsv: exportMxForecastCsv(doc, forecast),
      godotEconomyScriptGd: exportMxGodotGd(doc),
      unityEconomyScriptCs: exportMxUnityCs(doc)
    },
    null,
    2
  )

  const goalStat =
    forecast.endStepP50 !== null
      ? `End P50: ${forecast.endStepP50} steps (${Math.round(forecast.endHitRate * 100)}%)`
      : 'End: never'
  const topoTag = topologyWarnings.length ? ` | TopoWarn: ${topologyWarnings.length}` : ''
  const report = `${doc.title} | ${runs}x${steps} steps | Source/Sink: ${forecast.sourceSinkRatio}x | Health: ${healthReport.grade}(${healthReport.score})${topoTag} | ${goalStat}`

  return publishGameResult(
    ctx,
    { report, rendered, economyPayloadJson, steps, runs, seed },
    presetId,
    `Machinations_${presetId}`,
    {
      gameEconomyPreset: presetId as MxTemplateId,
      gameEconomySteps: doc.settings.steps,
      gameEconomyMonteCarloRuns: doc.settings.runs,
      gameEconomySeed: doc.settings.seed,
      gameEconomyDiagramJson: JSON.stringify(doc),
      gameEconomyReport: report
    }
  )
}

/** A separate executor keeps mechanics simulation independent of economic rules. */
export async function executeGameEconomyModelNode(
  ctx: NodeExecuteContext
): Promise<Record<string, GraphValue>> {
  const raw = readEconomyModelJson(ctx.node.params)
  if (!raw) throw new Error('Open Economy Model to choose or import a model before running.')
  const plan = parseEconomyModel(raw)
  let native: MxDocument | undefined
  if (plan.simulation?.mechanics || plan.drivers.some((d) => d.kind === 'mx')) {
    const values = ctx.inputs.in ?? []
    const items = await hydrateTextItems(flattenTextsValues(values), ctx.readRunText)
    native = [...flattenTextValues(values), ...items]
      .map((item) => mechanicsFromText(item.text))
      .find(Boolean)
    if (!native && ctx.document) {
      const doc = ctx.document
      native = mechanicsInput(
        linkedMechanics(ctx.node.id, doc.edges, (id) => doc.nodes.find((n) => n.id === id))
      )
    }
  }
  let numerical: NumericalDocument | undefined
  if (needsNumbers(plan.simulation)) {
    const inputs = ctx.inputs['in-numerical'] ?? []
    const items = await hydrateTextItems(flattenTextsValues(inputs), ctx.readRunText)
    const text = [...flattenTextValues(inputs), ...items].find((item) => item.text.trim())?.text
    if (text) numerical = parseNumerical(text)
    if (!numerical && ctx.document) {
      const doc = ctx.document
      numerical = numericalInput(
        linkedNumerical(ctx.node.id, doc.edges, (id) => doc.nodes.find((n) => n.id === id))
      )
    }
  }
  const buildTexts = ctx.inputs['in-build'] ?? []
  const buildItems = await hydrateTextItems(flattenTextsValues(buildTexts), ctx.readRunText)
  const text = [...flattenTextValues(buildTexts), ...buildItems].find((item) =>
    item.text.trim()
  )?.text
  const graph = ctx.document
  const build = text
    ? parseBuild(text)
    : graph
      ? buildInput(
          linkedBuild(ctx.node.id, graph.edges, (id) => graph.nodes.find((n) => n.id === id))
        )
      : undefined
  const result = buildEconomyOutput(plan, native, numerical, build)
  return publishGameResult(ctx, result, 'model_' + plan.id, plan.title, {
    gameEconomyModelReport: result.report
  })
}

async function publishGameResult(
  ctx: NodeExecuteContext,
  { rendered, economyPayloadJson, steps, runs, seed }: ReturnType<typeof buildEconomyOutput>,
  presetId: string,
  title: string,
  nodeParams: Partial<GraphNodeParams>
): Promise<Record<string, GraphValue>> {
  const previewDataUrl = await encodeRgbaWithCtx(
    ctx,
    rendered.data,
    rendered.width,
    rendered.height
  )

  const stamp = formatGeneratedMediaStamp()
  const createdAt = new Date().toISOString()
  const batch: GraphImageItem[] = [
    {
      id: buildGeneratedMediaFileKey({
        nodeTitle: `economy_${presetId}_${steps}t_${runs}r`,
        stamp,
        index: 1
      }),
      dataUrl: previewDataUrl,
      title,
      createdAt
    }
  ]

  const materialized = await materializeGeneratedBatch(ctx, batch, `economy:${ctx.node.id}`)

  let jsonRelativePath: string | undefined
  if (ctx.saveRunText) {
    try {
      jsonRelativePath = await ctx.saveRunText({
        content: economyPayloadJson,
        key: `economy_${presetId}_${steps}t_${seed}`,
        outputDir: ctx.node.params.mediaOutputDir?.trim() || undefined,
        node: ctx.node
      })
    } catch {
      /* ignore persist error */
    }
  }

  const cleanImages = materialized.map(stripEmbeddedImageData)
  const primaryPath = materialized[0]?.relativePath?.trim()
  const nextParams = {
    ...nodeParams,
    text: jsonRelativePath ? '' : economyPayloadJson,
    previewRelativePath: jsonRelativePath ?? '',
    generatedImages: cleanImages,
    selectedImageId: materialized[0]?.id,
    ...(primaryPath ? { imagePath: primaryPath } : {})
  }
  ctx.node.params = { ...ctx.node.params, ...nextParams }
  ctx.patchNode?.({ params: nextParams })

  const first = materialized[0]!
  const primaryOut: GraphValue = first.relativePath?.trim()
    ? { kind: 'image', relativePath: first.relativePath.trim(), dataUrl: '' }
    : { kind: 'image', dataUrl: first.dataUrl ?? '' }

  return {
    out: primaryOut,
    'out-all': { kind: 'images', items: materialized },
    'out-text': {
      kind: 'text',
      text: jsonRelativePath ? '' : economyPayloadJson,
      ...(jsonRelativePath ? { relativePath: jsonRelativePath } : {})
    }
  }
}

export async function executeGameBuildNode(
  ctx: NodeExecuteContext
): Promise<Record<string, GraphValue>> {
  const doc = buildFromParams(ctx.node.params, ctx.node.title)
  const values = ctx.inputs['in-numerical'] ?? []
  const items = await hydrateTextItems(flattenTextsValues(values), ctx.readRunText)
  const text = [...flattenTextValues(values), ...items].find((item) => item.text.trim())?.text
  const graph = ctx.document
  const numerical = text
    ? parseNumerical(text)
    : graph
      ? numericalInput(
          linkedNumerical(ctx.node.id, graph.edges, (id) => graph.nodes.find((n) => n.id === id))
        )
      : undefined
  const result = buildSystemOutput(doc, numerical)
  return publishGameResult(ctx, result, 'build_' + doc.id, doc.title, {
    gameBuildJson: JSON.stringify(doc),
    gameBuildReport: result.report
  })
}

export async function executeGameNumericalNode(
  ctx: NodeExecuteContext
): Promise<Record<string, GraphValue>> {
  const doc = numericalFromParams(ctx.node.params, ctx.node.title)
  const upstream = ctx.inputs['in-economy'] ?? []
  const items = await hydrateTextItems(flattenTextsValues(upstream), ctx.readRunText)
  const summaries = [...flattenTextValues(upstream), ...items]
    .map(({ text }) => {
      if (!text.trim().startsWith('{')) return ''
      try {
        return economyBrief(JSON.parse(text))
      } catch {
        return ''
      }
    })
    .filter(Boolean)
  const result = buildNumericalOutput(doc, Array.from(new Set(summaries)).join('\n'))
  return publishGameResult(ctx, result, 'numerical_' + doc.id, doc.title, {
    gameNumericalJson: JSON.stringify(doc),
    gameNumericalReport: result.report
  })
}

/** 精灵嵌入前缩到这个长边 */
export const PLAYABLE_SPRITE_MAX_EDGE = 256
/** 地砖按 32–64px 平铺，128 足够且仍可无缝 */
export const PLAYABLE_TILE_MAX_EDGE = 128

/** 面积平均缩放到最长边 ≤ maxEdge（已更小则原样返回） */
export function downscaleRgbaToMaxEdge(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  maxEdge: number
): { data: Uint8ClampedArray; width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= maxEdge) return { data: rgba, width, height }
  const scale = maxEdge / longest
  const tw = Math.max(1, Math.round(width * scale))
  const th = Math.max(1, Math.round(height * scale))
  const out = new Uint8ClampedArray(tw * th * 4)
  for (let ty = 0; ty < th; ty++) {
    const sy0 = Math.floor((ty * height) / th)
    const sy1 = Math.max(sy0 + 1, Math.floor(((ty + 1) * height) / th))
    for (let tx = 0; tx < tw; tx++) {
      const sx0 = Math.floor((tx * width) / tw)
      const sx1 = Math.max(sx0 + 1, Math.floor(((tx + 1) * width) / tw))
      // alpha 加权平均，避免透明像素的颜色在边缘晕出黑 / 白边
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let n = 0
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const i = (sy * width + sx) * 4
          const alpha = rgba[i + 3]!
          r += rgba[i]! * alpha
          g += rgba[i + 1]! * alpha
          b += rgba[i + 2]! * alpha
          a += alpha
          n++
        }
      }
      const o = (ty * tw + tx) * 4
      if (a > 0) {
        out[o] = r / a
        out[o + 1] = g / a
        out[o + 2] = b / a
      }
      out[o + 3] = a / n
    }
  }
  return { data: out, width: tw, height: th }
}

async function encodeWithCodec(
  codec: NodeExecuteContext['uiRgbaCodec'],
  data: Uint8ClampedArray,
  width: number,
  height: number
): Promise<string> {
  let encoded = ''
  if (codec?.encodeRgbaPng) {
    try {
      encoded = await codec.encodeRgbaPng({ width, height, data })
    } catch {
      encoded = ''
    }
  }
  if (!encoded?.startsWith('data:image/')) encoded = encodeRgbaToPngDataUrl(data, width, height)
  return encoded
}

/**
 * 沙盒精灵预处理：解码 → 先缩到 maxEdge（抠图与编码都在小图上做，快且产物小）→
 * 可选自动抠底（四边泛洪，主体内部同色区域不与边界连通，不会被挖空）→ 裁到内容包围盒 → 编码。
 * 解码 / 编码不可用或出错时返回原图，绝不中断执行。
 */
export async function prepareSandboxSprite(
  codec: NodeExecuteContext['uiRgbaCodec'],
  url: string,
  options: { maxEdge: number; key: boolean }
): Promise<{ url: string; keyed: boolean }> {
  if (!codec?.decodeImageRgba) return { url, keyed: false }
  try {
    const decoded = await codec.decodeImageRgba(url)
    const srcW = Math.floor(decoded.width)
    const srcH = Math.floor(decoded.height)
    if (srcW < 4 || srcH < 4) return { url, keyed: false }
    const scaled = downscaleRgbaToMaxEdge(
      new Uint8ClampedArray(decoded.data),
      srcW,
      srcH,
      options.maxEdge
    )
    const downscaled = scaled.width !== srcW || scaled.height !== srcH
    const { width, height } = scaled
    const rgba = downscaled ? scaled.data : new Uint8ClampedArray(scaled.data)

    let keyed = false
    if (options.key && !hasNativeTransparentPixels(rgba, width, height)) {
      const probe = new Uint8ClampedArray(rgba)
      const result = applyBorderFloodColorKey(probe, width, height)
      if (result.keyedRatio >= 0.02 && result.keyedRatio <= 0.97) {
        rgba.set(probe)
        keyed = true
      }
    }
    if (!keyed && !downscaled) return { url, keyed: false }

    let minX = 0
    let minY = 0
    let maxX = width - 1
    let maxY = height - 1
    if (keyed) {
      minX = width
      minY = height
      maxX = -1
      maxY = -1
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (rgba[(y * width + x) * 4 + 3]! > 8) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
          }
        }
      }
      if (maxX < minX || maxY < minY) return { url, keyed: false }
      const pad = 2
      minX = Math.max(0, minX - pad)
      minY = Math.max(0, minY - pad)
      maxX = Math.min(width - 1, maxX + pad)
      maxY = Math.min(height - 1, maxY + pad)
    }
    const cw = maxX - minX + 1
    const ch = maxY - minY + 1
    let out = rgba
    if (cw !== width || ch !== height) {
      out = new Uint8ClampedArray(cw * ch * 4)
      for (let y = 0; y < ch; y++) {
        const srcStart = ((minY + y) * width + minX) * 4
        out.set(rgba.subarray(srcStart, srcStart + cw * 4), y * cw * 4)
      }
    }
    const encoded = await encodeWithCodec(codec, out, cw, ch)
    return encoded ? { url: encoded, keyed } : { url, keyed: false }
  } catch {
    return { url, keyed: false }
  }
}

/** 兼容旧调用：角色精灵抠底 + 缩到 PLAYABLE_SPRITE_MAX_EDGE */
export async function autoKeySpriteBackground(
  codec: NodeExecuteContext['uiRgbaCodec'],
  url: string
): Promise<{ url: string; keyed: boolean }> {
  return prepareSandboxSprite(codec, url, { maxEdge: PLAYABLE_SPRITE_MAX_EDGE, key: true })
}
