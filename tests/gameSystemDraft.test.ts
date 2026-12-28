import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  appendDesignBlock,
  hydrateDesignInput,
  pendingDesignLines
} from '../src/renderer/src/components/dive/gameSystemDraft'
import {
  screensFromUiGenIncoming,
  softResolveSourceOutput,
  type GraphDocument,
  type GraphNode
} from '../src/shared/graph'
import {
  auditGameSystemDocument,
  buildStandardUiScreenMarkdownBlock,
  findGddSectionSpan,
  resolveGameSystemArchetype
} from '../src/shared/gameAssets/gameSystemDesignBridge'

describe('Game system workbench drafts', () => {
  it('starts with only the requested section, selecting the editable content', () => {
    const { text, start } = appendDesignBlock('', 'goals', '系统目标', '- 待补充')
    expect(text).toBe('# 系统目标\n- 待补充\n')
    expect(text.slice(start)).toBe('- 待补充\n')
  })

  it('inserts before the following standard section without moving the document title', () => {
    const src =
      '# Tower defense\n\n## System Overview\nSurvive ten waves.\n\n## Feature Design\nPlace towers.'
    const result = appendDesignBlock(src, 'goals', 'System Goals', 'Defend the core.')
    expect(result.text).toBe(
      '# Tower defense\n\n## System Overview\nSurvive ten waves.\n\n## System Goals\nDefend the core.\n\n## Feature Design\nPlace towers.'
    )
    expect(findGddSectionSpan(result.text, 'goals')?.level).toBe(2)
  })

  it('preserves nested layout sections when appending screens and keeps later content intact', () => {
    const screen = resolveGameSystemArchetype('roguelike_survivor').defaultScreens[0]!
    const block = buildStandardUiScreenMarkdownBlock(screen)
    const src = '# 原型\n## 四、UI 布局设计\n## UI 要求\n保留按键映射'
    const { text, start } = appendDesignBlock(src, 'uiLayout', 'UI 布局设计', block)
    expect(text.slice(start)).toMatch(/^### 4\.1/)
    expect(text).toMatch(/## UI 要求\n保留按键映射$/)
    const audit = auditGameSystemDocument(text)
    expect(audit.uiScreens[0]?.title).toBe(screen.titleZh)
    expect(audit.uiScreens[0]?.hasWireframe).toBe(true)
    expect(audit.sectionChecks.uiRequirements).toBe(true)
  })

  it('maps duplicate open items to their exact offsets, ignoring literals inside wireframes', () => {
    const src = '# Goals\n- TBD\n```text\n待补充\n```\n- TBD\n| gold | 待配置 |'
    const pending = pendingDesignLines(src)
    expect(pending.map(({ label }) => label)).toEqual(['- TBD', '- TBD', '| gold | 待配置 |'])
    expect(pending[1]?.start).toBe(src.lastIndexOf('- TBD'))
    expect(
      pending.every(({ label, start }) => src.slice(start, start + label.length) === label)
    ).toBe(true)
  })
})

describe('Game system document to UI split', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads the selected file-backed version from the actual connected node', async () => {
    const screen = resolveGameSystemArchetype('roguelike_survivor').defaultScreens[0]!
    const file = '# UI 布局设计\n' + buildStandardUiScreenMarkdownBlock(screen)
    const readProjectFile = vi.fn().mockResolvedValue(file)
    vi.stubGlobal('window', { studio: { readProjectFile } })
    const source: GraphNode = {
      id: 'connected',
      typeId: 'asset.gameSystem',
      category: 'asset',
      title: 'GDD',
      position: { x: 100, y: 80 },
      params: {
        previewRelativePath: 'Cache/latest.txt',
        generatedTexts: [
          { id: 'v1', text: '', relativePath: 'Cache/first.txt' },
          { id: 'v2', text: '', relativePath: 'Cache/latest.txt' }
        ],
        selectedTextId: 'v1'
      }
    }
    const graph = { nodes: [source], edges: [] } as GraphDocument
    const input = softResolveSourceOutput(graph, source.id, 'out')
    const resolved = await hydrateDesignInput(source, input)
    expect(readProjectFile).toHaveBeenCalledExactlyOnceWith('Cache/first.txt')
    expect(screensFromUiGenIncoming([resolved])[0]?.title).toContain(screen.titleZh)
    expect(input).toMatchObject({ text: '' })
  })

  it('leaves inline drafts and unrelated node types untouched', async () => {
    const readProjectFile = vi.fn()
    vi.stubGlobal('window', { studio: { readProjectFile } })
    const inline = { kind: 'text', text: 'Draft', relativePath: 'Cache/old.txt' } as const
    const other = { kind: 'text', text: '', relativePath: 'Cache/novel.txt' } as const
    expect(await hydrateDesignInput({ typeId: 'asset.gameSystem' } as GraphNode, inline)).toBe(
      inline
    )
    expect(await hydrateDesignInput({ typeId: 'asset.novel' } as GraphNode, other)).toBe(other)
    expect(readProjectFile).not.toHaveBeenCalled()
  })
})
