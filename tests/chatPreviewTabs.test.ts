import { describe, expect, it, vi } from 'vitest'
import type { OpenHarnessFileResult } from '@shared/ipc'
import {
  createPreviewSource,
  createPreviewTabs,
  PREVIEW_LINE_HEIGHT,
  previewMarkdown,
  resolvePreviewModel
} from '@renderer/features/chat/previewTabs'

const note = { ok: true, absPath: 'C:\\art\\note.md', kind: 'markdown', content: '# Hi' } as const

describe('fullscreen chat preview tabs', () => {
  it('keeps one workflow beside games and same-named documents without reading it as a file', async () => {
    const read = vi.fn(async () => ({ ...note, absPath: 'Workflow' }))
    const pane = createPreviewTabs(read)
    pane.openWorkflow('Workflow')
    const diagram = pane.active.value!
    expect(diagram.content.kind).toBe('workflow')
    pane.openGame('Game')
    const game = pane.active.value
    expect(read).not.toHaveBeenCalled()
    await pane.openFile({ path: 'Workflow' })
    const document = pane.active.value!
    expect(document.content.kind).toBe('markdown')
    pane.openWorkflow('Workflow')
    expect(pane.active.value).toBe(diagram)
    expect(pane.tabs).toEqual([diagram, game, document])
    pane.closeTab(diagram)
    expect(pane.active.value).toBe(game)
    expect(pane.tabs).toEqual([game, document])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('keeps workflow focus during a pending file read and forgets the tab on session change', async () => {
    const pending = Promise.withResolvers<OpenHarnessFileResult>()
    const pane = createPreviewTabs(async () => pending.promise)
    const opening = pane.openFile({ path: 'note.md' })
    pane.openWorkflow('Workflow')
    pending.resolve(note)
    await opening
    expect(pane.active.value?.content.kind).toBe('workflow')
    pane.closeTab(pane.active.value!)
    expect(pane.active.value?.content.kind).toBe('markdown')
    pane.openWorkflow('Workflow')
    pane.clear()
    expect(pane.tabs).toHaveLength(0)
    expect(pane.active.value).toBeUndefined()
  })

  it('does not reopen a closed file when its read finishes after the pane returns to the tree', async () => {
    const pending = Promise.withResolvers<OpenHarnessFileResult>()
    const pane = createPreviewTabs(async () => pending.promise)
    const opening = pane.openFile({ path: 'note.md', workspace: 'C:/art' })
    pane.closeTab(pane.tabs[0]!)
    expect(pane.active.value).toBeUndefined()
    pending.resolve(note)
    await opening
    expect(pane.active.value).toBeUndefined()
    expect(pane.tabs).toHaveLength(0)
  })

  it('keeps a read-only change review separate from real file tabs, workspaces and rounds', async () => {
    const read = vi.fn(async ({ path }: { path: string }) => ({
      ...note,
      absPath: 'C:/art/' + path
    }))
    const pane = createPreviewTabs(read)
    const file = {
      path: 'Changes',
      status: 'modified',
      additions: 3,
      deletions: 1,
      hash: '123'
    } as const
    const review = { id: 'changes:1', at: 1, files: [file], workspace: 'C:/art' }
    pane.openChanges({ ...review, files: [] }, 'Changes')
    pane.openChanges({ ...review, workspace: '' }, 'Changes')
    expect(pane.tabs).toHaveLength(0)
    pane.openChanges(review, 'Changes')
    const original = pane.active.value
    expect(original?.content).toEqual({ kind: 'changes', review })
    expect(read).not.toHaveBeenCalled()
    await pane.openFile({ path: 'Changes', workspace: review.workspace })
    expect(pane.tabs).toHaveLength(2)
    pane.closeTab(pane.active.value!)
    expect(pane.active.value).toBe(original)
    pane.openChanges({ ...review, at: 2 }, 'Changes')
    expect(pane.tabs).toHaveLength(1)
    expect(pane.active.value?.content).toMatchObject({ kind: 'changes', review: { at: 2 } })
    pane.openChanges({ ...review, workspace: 'D:/art' }, 'Changes')
    pane.openChanges({ ...review, id: 'changes:2' }, 'Changes')
    expect(pane.tabs).toHaveLength(3)
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('deduplicates Windows path aliases, separates workspaces and selects a neighbour on close', async () => {
    const pane = createPreviewTabs(async (file) =>
      file.workspace === 'D:/art' ? { ...note, absPath: 'D:\\art\\note.md' } : note
    )
    await pane.openFile({ path: './note.md', workspace: 'C:/art/' })
    await pane.openFile({ path: 'c:\\ART\\NOTE.md' })
    expect(pane.tabs).toHaveLength(1)
    expect(pane.active.value?.file.path).toBe(note.absPath)
    await pane.openFile({ path: 'note.md', workspace: 'D:/art' })
    expect(pane.tabs).toHaveLength(2)
    expect(pane.active.value?.file).toEqual({ path: 'D:\\art\\note.md', workspace: 'D:/art' })
    pane.closeTab(pane.tabs[1]!)
    expect(pane.active.value).toBe(pane.tabs[0])
    pane.closeTab(pane.tabs[0]!)
    expect(pane.active.value).toBeUndefined()
  })

  it('keeps the most recent selection when an earlier request finishes last', async () => {
    const slow = Promise.withResolvers<OpenHarnessFileResult>()
    const pane = createPreviewTabs(async (file) => (file.path === 'slow' ? slow.promise : note))
    const pending = pane.openFile({ path: 'slow' })
    expect(pane.active.value?.content.kind).toBe('loading')
    await pane.openFile({ path: note.absPath })
    slow.resolve({ ok: false, error: 'unavailable' })
    await pending
    expect(pane.active.value?.content).toEqual({ kind: 'markdown', text: note.content })
    expect(pane.tabs[0]?.content).toEqual({ kind: 'failed', error: 'unavailable' })
  })

  it('keeps the latest range on a single file tab when visiting another file and returning', async () => {
    const pane = createPreviewTabs(async ({ path }) => ({ ...note, absPath: path }))
    const range = { start: 42, end: 44 }
    await pane.openFile({ path: note.absPath, range: { start: 1, end: 1 } })
    await pane.openFile({ path: note.absPath, range })
    expect(pane.tabs).toHaveLength(1)
    await pane.openFile({ path: 'C:/art/other.md' })
    expect(pane.active.value?.file.range).toBeUndefined()
    pane.active.value = pane.tabs[0]
    expect(pane.active.value?.file.range).toEqual(range)
    await pane.openFile({ path: note.absPath })
    expect(pane.active.value?.file.range).toBeUndefined()
    expect(pane.tabs).toHaveLength(2)
  })

  it('merges a basename with its resolved path whichever one opens first', async () => {
    const absPath = 'C:\\art\\Assets\\Scripts\\StageEditor.cs'
    const pane = createPreviewTabs(async () => ({ ...note, absPath, kind: 'text' }))
    for (const path of [
      'StageEditor.cs',
      absPath,
      'StageEditor.cs',
      'Assets/Scripts/StageEditor.cs'
    ]) {
      const range = { start: path.length, end: path.length }
      await pane.openFile({ path, workspace: 'C:/art', range })
      expect(pane.tabs).toHaveLength(1)
      expect(pane.active.value?.file).toEqual({ path: absPath, workspace: 'C:/art', range })
    }
  })

  it('keeps the newer range if a slow basename search returns after the full path', async () => {
    const slow = Promise.withResolvers<OpenHarnessFileResult>()
    const result = { ...note, absPath: 'C:\\art\\docs\\note.md' }
    const pane = createPreviewTabs(async ({ path }) => (path === 'note.md' ? slow.promise : result))
    const pending = pane.openFile({
      path: 'note.md',
      workspace: 'C:/art',
      range: { start: 2, end: 3 }
    })
    const range = { start: 24, end: 27 }
    await pane.openFile({ path: result.absPath, range })
    slow.resolve(result)
    await pending
    expect(pane.tabs).toHaveLength(1)
    expect(pane.active.value?.file.range).toEqual(range)
  })

  it('replaces the chooser with the selected path, workspace and line range', async () => {
    const matches = ['Assets/A/Same.cs', 'Assets/B/Same.cs']
    const workspace = 'C:/art'
    const range = { start: 19, end: 19 }
    const read = vi.fn(async ({ path }: { path: string }) =>
      path === 'Same.cs'
        ? { ok: false, matches }
        : { ...note, absPath: workspace + '/' + path, kind: 'text' as const }
    )
    const pane = createPreviewTabs(read)
    await pane.openFile({ path: matches[1]!, workspace })
    await pane.openFile({ path: 'Same.cs', workspace, range })
    expect(pane.active.value?.content).toEqual({ kind: 'matches', paths: matches })
    await pane.chooseMatch('../Same.cs')
    expect(read).toHaveBeenCalledTimes(2)
    await pane.chooseMatch(matches[1]!)
    expect(read).toHaveBeenLastCalledWith({ path: matches[1], workspace, range })
    expect(pane.tabs).toHaveLength(1)
    expect(pane.active.value?.file).toEqual({ path: 'C:/art/Assets/B/Same.cs', workspace, range })
    expect(pane.active.value?.content.kind).toBe('text')
  })

  it('does not offer absolute or traversing matches or retain the chooser on a failed selection', async () => {
    const pane = createPreviewTabs(async ({ path }) =>
      path === 'note.md'
        ? {
            ok: false,
            matches: [
              'C:/outside.md',
              '../note.md',
              '/elsewhere.md',
              'docs/note.md',
              'archive/note.md'
            ]
          }
        : { ok: false, error: 'missing' }
    )
    await pane.openFile({ path: 'note.md', workspace: '/work' })
    expect(pane.active.value?.content).toEqual({
      kind: 'matches',
      paths: ['docs/note.md', 'archive/note.md']
    })
    await pane.chooseMatch('docs/note.md')
    expect(pane.tabs).toHaveLength(1)
    expect(pane.active.value?.file.path).toBe('docs/note.md')
    expect(pane.active.value?.content).toEqual({ kind: 'failed', error: 'missing' })
  })

  it('ignores stale results after retry, close or unmount', async () => {
    const first = Promise.withResolvers<OpenHarnessFileResult>()
    const second = Promise.withResolvers<OpenHarnessFileResult>()
    const third = Promise.withResolvers<OpenHarnessFileResult>()
    const read = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise)
    const pane = createPreviewTabs(read)
    const file = { path: note.absPath }
    const a = pane.openFile(file)
    const b = pane.openFile(file)
    first.resolve(note)
    await a
    expect(pane.active.value?.content.kind).toBe('loading')
    pane.closeTab(pane.tabs[0]!)
    const c = pane.openFile(file)
    second.reject(new Error('too late'))
    await b
    expect(pane.active.value?.content.kind).toBe('loading')
    pane.clear()
    third.resolve(note)
    await c
    expect(pane.tabs).toHaveLength(0)
    expect(pane.active.value).toBeUndefined()
  })

  it('treats HTML as text and does not put unsafe links, images or raw HTML into Markdown', async () => {
    const content = '<script>alert(1)</script>'
    const pane = createPreviewTabs(async () => ({ ...note, kind: 'html', content }))
    await pane.openFile({ path: 'file.html' })
    expect(pane.active.value?.content).toEqual({ kind: 'text', text: content })
    const html = previewMarkdown(
      '# Title\n\n' + content + '\n\n[link](javascript:alert)\n![x](https://example.org/x.png)',
      'Copy'
    )
    expect(html).toContain('<h1>Title</h1>')
    expect(html).not.toMatch(/<script|javascript:|\ssrc=/i)
    expect(previewMarkdown('a'.repeat(256_001), 'Copy')).toBe('')
  })

  it.each(['image', 'video', 'audio'] as const)(
    'accepts only local studio media for %s',
    async (kind) => {
      const pane = createPreviewTabs(async ({ path }) => ({
        ok: true,
        absPath: '/file',
        kind,
        mediaUrl: path
      }))
      await pane.openFile({ path: 'https://example.org/asset' })
      expect(pane.active.value?.content.kind).toBe('failed')
      await pane.openFile({ path: 'studio-media://preview/123' })
      expect(pane.active.value?.content).toEqual({ kind, url: 'studio-media://preview/123' })
    }
  )

  it('only routes approved models registered with the current Studio project to ModelPreview', () => {
    const assets = [{ type: 'model', relativePath: 'Assets/scene.glb' }] as const
    const result = { ok: true, kind: 'binary', absPath: 'C:\\studio\\Assets\\scene.glb' } as const
    expect(resolvePreviewModel(result, 'C:/studio', assets)?.relativePath).toBe('Assets/scene.glb')
    expect(resolvePreviewModel({ ...result, ok: false }, 'C:/studio', assets)).toBeUndefined()
    expect(resolvePreviewModel(result, 'D:/other', assets)).toBeUndefined()
    expect(resolvePreviewModel(result, 'C:/studio', [])).toBeUndefined()
    expect(
      resolvePreviewModel(result, 'C:/studio', [{ type: 'model', relativePath: '../scene.glb' }])
    ).toBeUndefined()
  })
})

describe('line references in preview source', () => {
  it('preserves empty lines, Markdown syntax and indentation with inclusive line numbers', () => {
    const source = createPreviewSource('# Title\r\n\r\n\t<script>\rtext', { start: 2, end: 3 })!
    expect(source.label).toBe('L2–L3')
    expect(source.targetTop(400)).toBe(0)
    expect(source.visibleLines(0, 400).rows).toEqual([
      { number: 1, text: '# Title', highlighted: false },
      { number: 2, text: '', highlighted: true },
      { number: 3, text: '\t<script>', highlighted: true },
      { number: 4, text: 'text', highlighted: false }
    ])
  })

  it('shows the nearest valid line when a file is shorter than the requested range', () => {
    const source = createPreviewSource('one\ntwo', { start: 80, end: 99 })!
    expect(source.label).toBe('L80 → L2')
    expect(
      source
        .visibleLines(0, 200)
        .rows.filter((r) => r.highlighted)
        .map((r) => r.number)
    ).toEqual([2])
    expect(createPreviewSource('', { start: 1, end: 1 })).toBeUndefined()
    expect(createPreviewSource('x', { start: NaN, end: 1 })).toBeUndefined()
  })

  it.each([2_000, 1_000_000])(
    'mounts only the surrounding lines when jumping in %i lines',
    (count) => {
      const start = Math.round(count * 0.8)
      const source = createPreviewSource('x\n'.repeat(count - 1) + 'z', { start, end: start + 2 })!
      const viewport = 400
      const top = source.targetTop(viewport)
      const { rows, top: offset } = source.visibleLines(top, viewport)
      expect(rows.length).toBeLessThan(40)
      expect(rows.filter((r) => r.highlighted).map((r) => r.number)).toEqual([
        start,
        start + 1,
        start + 2
      ])
      const relativeTop =
        offset - top + rows.findIndex((r) => r.number === start) * PREVIEW_LINE_HEIGHT
      expect(relativeTop).toBeGreaterThanOrEqual(0)
      expect(relativeTop).toBeLessThan(viewport)
      expect(source.visibleLines(source.height, viewport).rows.at(-1)).toMatchObject({
        number: count,
        text: 'z'
      })
    }
  )
})
