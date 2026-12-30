import { describe, expect, it } from 'vitest'
import {
  chatPreviewKind,
  deliverableFormatBadge
} from '../src/renderer/src/features/media/chatPreviewKind'
import { collectRunMediaPaths } from '../src/shared/graph/collectRunMediaPaths'
import { isDeliverableMediaPath, isPsdMediaPath } from '../src/shared/outputScan'
import { resolveChatNextActions } from '../src/shared/chatNextActions'
import {
  buildZeroKeyLiveDemoGraph,
  CHAT_SHOWCASE_STARTERS
} from '../src/shared/chatShowcaseStarters'
import {
  buildCapCutDraftContent,
  buildCapCutDraftMetaInfo
} from '../src/shared/graph/timelineNleExport'
import {
  embedGraphInPngBytes,
  extractGraphFromPngBytes,
  slimGraphForPngEmbed
} from '../src/shared/graph/pngWorkflowCodec'
import { normalizeOcrDetectedText } from '../src/shared/ocrText'
import {
  clusterOcrLineWordsIntoBoxes,
  parseTesseractTsvToOcrLines
} from '../src/main/services/localOcrService'

// 1x1 transparent PNG bytes for testing PNG chunk steganography
const MINIMAL_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

function base64ToUint8(b64: string): Uint8Array {
  const binary = Buffer.from(b64, 'base64')
  return new Uint8Array(binary.buffer, binary.byteOffset, binary.byteLength)
}

describe('Blockbuster 6 Pillars & Deliverable First-Class Architecture', () => {
  it('promotes PSD and engine/NLE deliverables to first-class preview & run media', () => {
    expect(chatPreviewKind('Cache/Images/仙侠装备界面UI_⑤.psd')).toBe('deliverable')
    expect(chatPreviewKind('Assets/UI/Panel.prefab')).toBe('deliverable')
    expect(chatPreviewKind('Assets/UI/Scene.tscn')).toBe('deliverable')
    expect(chatPreviewKind('Assets/Edit/timeline.fcpxml')).toBe('deliverable')
    expect(deliverableFormatBadge('Cache/Images/仙侠装备界面UI_⑤.psd').code).toBe('PSD')
    expect(deliverableFormatBadge('Assets/UI/Scene.tscn').code).toBe('GODOT')

    expect(isPsdMediaPath('Cache/Images/test.psd')).toBe(true)
    expect(isDeliverableMediaPath('Cache/Images/test.psd')).toBe(true)
    expect(isDeliverableMediaPath('Cache/Images/test.png')).toBe(false)

    const demoGraph = buildZeroKeyLiveDemoGraph('zh-CN')
    const paths = collectRunMediaPaths(demoGraph, {
      'demo-ui-main': {
        status: 'done',
        outputs: {
          out: {
            kind: 'image',
            assetId: 'preview:composite',
            relativePath: 'Cache/Images/ui_composite.png'
          },
          'out-psd': {
            kind: 'text',
            text: 'Cache/Images/ui_layered.psd'
          }
        }
      }
    })
    expect(paths).toContain('Cache/Images/ui_composite.png')
    expect(paths).toContain('Cache/Images/ui_layered.psd')
  })

  it('resolves context-aware Next-Action Pills for images, PSDs, and videos (Pillar 1)', () => {
    const uiImagePills = resolveChatNextActions('Cache/Images/仙侠装备界面UI_主界面.png')
    expect(uiImagePills.length).toBeGreaterThanOrEqual(3)
    expect(uiImagePills[0]?.id).toBe('upscale-2x')

    const psdPills = resolveChatNextActions('Cache/Images/仙侠装备界面UI.psd')
    expect(psdPills.some((p) => p.id === 'open-layer-workbench')).toBe(false)
    expect(psdPills.some((p) => p.id === 'open-psd-app')).toBe(true)

    const videoPills = resolveChatNextActions('Cache/Videos/shot01.mp4')
    expect(videoPills.some((p) => p.id === 'frame-pull-edit')).toBe(true)
  })

  it('builds showcase starters and a single image preview', () => {
    expect(CHAT_SHOWCASE_STARTERS).toHaveLength(5)
    const demo = buildZeroKeyLiveDemoGraph('zh-CN')
    expect(demo.nodes.length).toBe(1)
  })

  it('exports a JianyingPro draft', () => {
    const timelineDoc = {
      clips: [
        {
          id: 'clip-1',
          track: 'video' as const,
          title: 'Shot 1',
          startSec: 0,
          durationSec: 3.5,
          relativePath: 'Assets/Videos/shot1.mp4'
        }
      ],
      hiddenTracks: [],
      mutedTracks: [],
      settings: { durationSec: 3.5, exportWidth: 1920, exportHeight: 1080, exportFps: 30 }
    }
    const draftContent = JSON.parse(buildCapCutDraftContent(timelineDoc, { projectName: 'Demo' }))
    const draftMeta = JSON.parse(buildCapCutDraftMetaInfo(timelineDoc, { projectName: 'Demo' }))
    expect(draftContent.tracks.length).toBeGreaterThan(0)
    expect(draftMeta.draft_name).toBe('Demo')
    expect(draftMeta.tm_duration).toBe(3500000)
  })

  it('embeds and extracts a GraphDocument inside PNG tEXt(aiae:graph) chunk (Pillar 6)', () => {
    const demo = buildZeroKeyLiveDemoGraph('zh-CN')
    const slimmed = slimGraphForPngEmbed(demo)
    // Verify slimming strips inline data: URLs while preserving nodes and edges
    expect(slimmed.nodes.length).toBe(1)
    expect(slimmed.edges.length).toBe(0)

    const rawPng = base64ToUint8(MINIMAL_PNG_BASE64)
    expect(extractGraphFromPngBytes(rawPng)).toBeNull()

    const embeddedPng = embedGraphInPngBytes(rawPng, demo)
    expect(embeddedPng.byteLength).toBeGreaterThan(rawPng.byteLength)

    const restored = extractGraphFromPngBytes(embeddedPng)
    expect(restored).not.toBeNull()
    expect(restored?.nodes.length).toBe(1)
    expect(restored?.edges.length).toBe(0)
    expect(restored?.nodes[0]?.title).toBe(demo.nodes[0]?.title)
  })

  it('clusters native local OCR words into phrase boxes, normalizes CJK spaces, and parses Tesseract TSV', () => {
    expect(normalizeOcrDetectedText('立 即 突 破 + 99')).toBe('立即突破+99')
    expect(normalizeOcrDetectedText('99 , 999 灵 石')).toBe('99,999灵石')
    expect(normalizeOcrDetectedText('Start Game')).toBe('Start Game')
    expect(normalizeOcrDetectedText('7300000')).toBe('7300000')

    // Two buttons on the same horizontal row: left button "取 消" at x=20..80, right button "确 认 升 阶" at x=220..320
    const clustered = clusterOcrLineWordsIntoBoxes([
      {
        text: '取 消 确 认 升 阶',
        words: [
          { text: '取', left: 20, top: 100, width: 24, height: 24 },
          { text: '消', left: 50, top: 100, width: 24, height: 24 },
          { text: '确', left: 220, top: 100, width: 22, height: 24 },
          { text: '认', left: 245, top: 100, width: 22, height: 24 },
          { text: '升', left: 270, top: 100, width: 22, height: 24 },
          { text: '阶', left: 295, top: 100, width: 22, height: 24 }
        ]
      }
    ])
    expect(clustered).toHaveLength(2)
    expect(clustered[0]?.text).toBe('取消')
    expect(clustered[1]?.text).toBe('确认升阶')

    // Verify Linux/cross-platform Tesseract TSV parser + word clustering
    const sampleTsv = [
      'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
      '5\t1\t1\t1\t1\t1\t65\t84\t26\t14\t96.2\t立即',
      '5\t1\t1\t1\t1\t2\t94\t84\t26\t14\t95.8\t锻造'
    ].join('\n')
    const tsvBoxes = clusterOcrLineWordsIntoBoxes(parseTesseractTsvToOcrLines(sampleTsv))
    expect(tsvBoxes).toHaveLength(1)
    expect(tsvBoxes[0]?.text).toBe('立即锻造')
  })
})
