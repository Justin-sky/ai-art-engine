import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chatFileSpans } from '@shared/chatFileReferences'
import { resolveProjectChatScope, useChatHistory } from '@renderer/composables/useChatHistory'
import { createPreviewSource, createPreviewTabs } from '@renderer/features/chat/previewTabs'
import { resolveAssetFileUrl, resolveAssetPreviewUrl } from '@renderer/features/media/assetUrlCache'
import { listHarnessFiles, openHarnessFile } from '../src/main/agent/piHarnessService'
import { handleStudioMediaRequest } from '../src/main/studioMediaProtocol'
import type { OpenHarnessFileInput } from '../src/shared/ipc'

const desktop = vi.hoisted(() => ({ project: '', reveal: vi.fn(), open: vi.fn() }))
vi.mock('electron', () => ({
  app: { on: vi.fn(), getPath: () => tmpdir() },
  shell: { showItemInFolder: desktop.reveal, openPath: desktop.open },
  nativeImage: undefined
}))
vi.mock('../src/main/services/projectService', () => ({
  projectService: {
    isOpen: () => Boolean(desktop.project),
    getRoot: () => desktop.project,
    listAssets: () => [{ type: 'model', relativePath: 'registered.glb' }],
    getOpenProjectState: () => (desktop.project ? { rootPath: desktop.project } : null)
  }
}))
vi.mock('../src/main/broadcast', () => ({}))
vi.mock('../src/main/services/mcpServerService', () => ({
  setMcpToolSettledHook: vi.fn(),
  setCanvasTaskSettledHook: vi.fn(),
  setHarnessScheduleHandlers: vi.fn()
}))
vi.mock('../src/main/services/claudeSkillRuntime', () => ({}))
vi.mock('../src/main/services/githubSkillInstaller', () => ({}))
vi.mock('../src/main/services/webArticleExtractService', () => ({}))
vi.mock('../src/main/services/webSearchService', () => ({}))
vi.mock('../src/main/services/settingsService', () => ({}))

let root: string
let workspace: string
let outside: string

function preview(path: string, options?: OpenHarnessFileInput) {
  return openHarnessFile({ path, workspace, ...options, mode: 'preview' })
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pi-preview-'))
  workspace = join(root, 'chat')
  outside = join(root, 'chat-other')
  desktop.project = join(root, 'studio')
  for (const dir of [workspace, outside, desktop.project]) mkdirSync(dir)
  writeFileSync(join(workspace, 'note.md'), '# chat')
  writeFileSync(join(desktop.project, 'note.md'), '# studio')
  writeFileSync(join(outside, 'note.md'), '# outside')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  vi.clearAllMocks()
})

describe('chat workspace file tree', () => {
  it('opens the root or a nested directory directly and only selects files, including executables', async () => {
    const dir = '资料/Design files'
    const file = dir + '/工具.exe'
    mkdirSync(join(workspace, dir), { recursive: true })
    writeFileSync(join(workspace, file), '')
    const show = (path: string) => openHarnessFile({ mode: 'showInFolder', workspace, path })
    const canonical = realpathSync.native(workspace)
    expect(await show('')).toEqual({ ok: true, absPath: canonical })
    expect((await show(dir)).ok).toBe(true)
    expect((await show(file)).ok).toBe(true)
    expect(desktop.open.mock.calls).toEqual([[canonical], [join(canonical, dir)]])
    expect(desktop.reveal.mock.calls).toEqual([[join(canonical, file)]])
  })

  it('never falls back to an arbitrary file, another project, or an excluded or linked item', async () => {
    mkdirSync(join(workspace, 'node_modules'))
    symlinkSync(outside, join(workspace, 'redirect'), 'junction')
    const show = (path?: string, base = workspace) =>
      openHarnessFile({ mode: 'showInFolder', workspace: base, path, extraWorkspaces: [outside] })
    for (const path of [
      undefined,
      join(outside, 'note.md'),
      '../chat-other/note.md',
      '..\\chat-other\\note.md',
      'file://' + join(outside, 'note.md'),
      'node_modules',
      'redirect',
      'redirect/note.md',
      'missing',
      'note.md:stream'
    ]) {
      expect(await show(path)).toMatchObject({ ok: false, error: expect.any(String) })
    }
    expect((await show('note.md', '')).ok).toBe(false)
    expect((await show('', parse(workspace).root)).ok).toBe(false)
    expect((await show('', join(workspace, 'note.md'))).ok).toBe(false)
    expect(desktop.open).not.toHaveBeenCalled()
    expect(desktop.reveal).not.toHaveBeenCalled()
  })

  it('reports directory open failures without trying a different shell action', async () => {
    desktop.open.mockResolvedValueOnce('Cannot open directory')
    expect(await openHarnessFile({ mode: 'showInFolder', workspace, path: '' })).toEqual({
      ok: false,
      error: 'Cannot open directory'
    })
    expect(desktop.reveal).not.toHaveBeenCalled()
  })

  it('lists only direct children, folders first, in natural order, with previewable paths', async () => {
    for (const folder of ['src', 'docs', '.git', 'node_modules', 'Library', '.aiartengine-tmp']) {
      mkdirSync(join(workspace, folder))
      writeFileSync(join(workspace, folder, 'note.md'), folder)
    }
    for (const file of ['file10.txt', 'file2.txt', '.gitignore']) {
      writeFileSync(join(workspace, file), '')
    }
    const result = await listHarnessFiles({ workspace })
    expect(result.ok).toBe(true)
    expect(result.truncated).toBe(false)
    expect(result.entries.map((e) => e.name)).toEqual([
      'docs',
      'src',
      '.gitignore',
      'file2.txt',
      'file10.txt',
      'note.md'
    ])
    expect(result.entries[0]).toEqual({ name: 'docs', path: 'docs', isDirectory: true })
    const children = await listHarnessFiles({ workspace, directory: 'src' })
    expect(children.entries).toEqual([{ name: 'note.md', path: 'src/note.md', isDirectory: false }])
    expect((await preview(children.entries[0].path)).content).toBe('src')
    expect(desktop.open).not.toHaveBeenCalled()
    expect(desktop.reveal).not.toHaveBeenCalled()
  })

  it('filters by literal file name or partial path, with no results from sibling projects or generated files', async () => {
    for (const dir of ['Assets/Docs', 'Sample', 'Logs', 'node_modules', '.git']) {
      mkdirSync(join(workspace, dir), { recursive: true })
      writeFileSync(join(workspace, dir, '地图[1].md'), '')
    }
    writeFileSync(join(desktop.project, '地图[1].md'), '')
    const search = async (query: string, directory?: string) =>
      (await listHarnessFiles({ workspace, query, directory })).entries.map((e) => e.path)
    expect(await search(' 地图[1].MD ')).toEqual(['Assets/Docs/地图[1].md', 'Sample/地图[1].md'])
    expect(await search('docs\\地图')).toEqual(['Assets/Docs/地图[1].md'])
    expect(await search('.md', 'Assets')).toEqual(['Assets/Docs/地图[1].md'])
    expect(await search('*.md')).toEqual([])
    expect(await search('note')).toEqual(['note.md'])
  })

  it('rejects invalid roots and traversal without falling back to the Studio project', async () => {
    const failure = { ok: false, entries: [], error: expect.any(String) }
    for (const path of [
      '',
      '.',
      parse(workspace).root,
      join(root, 'missing'),
      join(workspace, 'note.md')
    ]) {
      expect(await listHarnessFiles({ workspace: path })).toEqual(failure)
    }
    for (const directory of [
      outside,
      '../chat-other',
      'src/../../chat-other',
      '..\\chat-other',
      '/root',
      'C:relative',
      'file://host',
      'src//folder',
      'note.md',
      'name\0x',
      '.git',
      'node_modules/lib'
    ]) {
      expect(await listHarnessFiles({ workspace, directory })).toEqual(failure)
    }
  })

  it('accepts an explicitly selected workspace alias but never descends into nested junctions', async () => {
    mkdirSync(join(outside, 'nested'))
    writeFileSync(join(outside, 'nested', 'hidden.txt'), '')
    symlinkSync(outside, join(workspace, 'escape'), 'junction')
    mkdirSync(join(workspace, 'folder'))
    symlinkSync(join(workspace, 'folder'), join(workspace, 'redirect'), 'junction')
    const alias = join(root, 'alias')
    symlinkSync(workspace, alias, 'junction')
    const result = await listHarnessFiles({ workspace: alias })
    expect(result.entries.map((e) => e.name)).toEqual(['folder', 'note.md'])
    expect((await listHarnessFiles({ workspace, query: 'hidden' })).entries).toEqual([])
    for (const directory of ['escape', 'escape/nested', 'redirect']) {
      expect(await listHarnessFiles({ workspace, directory })).toMatchObject({
        ok: false,
        entries: []
      })
    }
  })

  it('flags incomplete file searches instead of silently dropping matches', async () => {
    for (let i = 0; i < 201; i++) writeFileSync(join(workspace, i + '.txt'), '')
    const result = await listHarnessFiles({ workspace, query: '.txt' })
    expect(result.truncated).toBe(true)
    expect(result.entries).toHaveLength(200)
    expect((await listHarnessFiles({ workspace })).entries).toHaveLength(202)
  })
})

describe('read-only chat file previews', () => {
  it('previews media only in the selected chat folder without a Studio project', async () => {
    desktop.project = ''
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value)
    })
    const getAssetMediaDataUrl = vi.fn()
    vi.stubGlobal('window', {
      studio: {
        getAssetFileUrl: async () => null,
        getAssetPreviewUrl: async () => '',
        getAssetMediaDataUrl,
        openHarnessFile
      }
    })
    try {
      const chat = useChatHistory()
      const scope = resolveProjectChatScope(null, null)
      chat.setWorkspaceScope(scope, null)
      for (const folder of [workspace, outside]) {
        writeFileSync(join(folder, 'cover.png'), folder)
        chat.addExternalProject(folder)
        for (const lookup of [resolveAssetFileUrl, resolveAssetPreviewUrl]) {
          const url = await lookup('cover.png')
          const response = handleStudioMediaRequest(new Request(url))
          expect(await response.text()).toBe(folder)
        }
      }
      writeFileSync(join(workspace, 'other.png'), 'other')
      expect(await resolveAssetPreviewUrl('other.png')).toBe('')
      chat.load(scope)
      expect(await resolveAssetFileUrl('cover.png')).toBe('')
      expect(getAssetMediaDataUrl).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('opens a unique short filename or directory suffix in the active Unity workspace', async () => {
    const module = join(workspace, 'Assets', 'Scripts', 'FSCore', 'SnowAirDefense')
    const editor = join(module, 'Editor')
    const runtime = join(module, 'Runtime')
    mkdirSync(editor, { recursive: true })
    mkdirSync(runtime)
    const file = 'SnowAirDefenseStageDataEditor.cs'
    const source = Array.from({ length: 80 }, (_, i) => '// Line ' + (i + 1)).join('\n')
    writeFileSync(join(editor, file), source)
    writeFileSync(join(runtime, 'SnowWaveTables.cs'), source)
    writeFileSync(join(desktop.project, file), 'other project')
    mkdirSync(join(workspace, 'Library'))
    writeFileSync(join(workspace, 'Library', file), 'generated copy')

    const pane = createPreviewTabs(({ path, workspace }) => preview(path, { workspace }))
    const references = chatFileSpans(file + ':24, SnowWaveTables.cs:73')
    expect(references).toHaveLength(2)
    for (const [index, { path, range }] of references.entries()) {
      await pane.openFile({ path, range, workspace })
      const tab = pane.active.value!
      expect(tab.file.path).toBe(realpathSync.native(join(index ? runtime : editor, path)))
      if (tab.content.kind !== 'text' || !tab.file.range) throw new Error('Missing source preview')
      const view = createPreviewSource(tab.content.text, tab.file.range)!
      const { rows } = view.visibleLines(view.targetTop(360), 360)
      const number = index ? 73 : 24
      expect(rows.filter((row) => row.highlighted)).toEqual([
        { number, text: '// Line ' + number, highlighted: true }
      ])
    }
    expect((await preview('Runtime/SnowWaveTables.cs')).content?.split('\n')[72]).toBe('// Line 73')
    expect((await preview('time/SnowWaveTables.cs')).ok).toBe(false)
    expect((await preview('Wrong/SnowWaveTables.cs')).ok).toBe(false)
    expect((await preview(join(workspace, file))).ok).toBe(false)
    expect((await preview('../chat/' + file)).ok).toBe(false)
    expect((await openHarnessFile({ workspace, path: file, mode: 'read' })).ok).toBe(false)
    expect(desktop.open).not.toHaveBeenCalled()
    expect(desktop.reveal).not.toHaveBeenCalled()
  })

  it('opens a citation missing intermediate folders at the real path and cited line', async () => {
    const actual = join(workspace, 'Assets', 'Scripts', 'FSCore', 'Data', 'DragonArea')
    mkdirSync(actual, { recursive: true })
    const file = 'DragonAreaService.cs'
    const source = '\n'.repeat(14) + 'public class DragonAreaService {}'
    writeFileSync(join(actual, file), source)
    writeFileSync(join(workspace, file), 'unrelated')

    const path = 'Assets/Scripts/FSCore/DragonArea/' + file
    const [reference] = chatFileSpans(path + ':15', true)
    const pane = createPreviewTabs(({ path, workspace }) => preview(path, { workspace }))
    await pane.openFile({ ...reference, workspace })
    expect(pane.active.value).toMatchObject({
      file: { path: realpathSync.native(join(actual, file)), range: { start: 15, end: 15 } },
      content: { kind: 'text', text: source }
    })
    expect((await preview('Assets\\FSCore\\DragonArea\\' + file)).content).toBe(source)
    expect((await preview('../chat/' + path)).ok).toBe(false)
    expect((await openHarnessFile({ workspace, path, mode: 'read' })).ok).toBe(false)
  })

  it('offers ambiguous completions and prioritizes a contiguous path suffix', async () => {
    for (const dir of ['B', 'A']) {
      const folder = join(workspace, 'Assets', dir, 'Runtime')
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, 'Same.cs'), dir)
    }
    const path = 'Assets/Runtime/Same.cs'
    expect(await preview(path)).toEqual({
      ok: false,
      matches: ['Assets/A/Runtime/Same.cs', 'Assets/B/Runtime/Same.cs']
    })
    mkdirSync(join(workspace, 'Nested', 'Assets', 'Runtime'), { recursive: true })
    writeFileSync(join(workspace, 'Nested', path), 'suffix')
    expect((await preview(path)).content).toBe('suffix')
  })

  it('requires a choice if the cited directories are wrong or in a different order', async () => {
    const folder = join(workspace, 'Assets', 'Scripts', 'Runtime')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'Only.cs'), 'source')
    const actual = 'Assets/Scripts/Runtime/Only.cs'
    for (const path of ['Runtime/Assets/Only.cs', 'Assets/time/Only.cs', 'Wrong/Only.cs']) {
      expect(await preview(path)).toEqual({ ok: false, matches: [actual] })
    }
    const pane = createPreviewTabs(({ path, workspace }) => preview(path, { workspace }))
    const range = { start: 1, end: 1 }
    await pane.openFile({ path: 'Wrong/Only.cs', range, workspace })
    expect(pane.active.value?.content).toEqual({ kind: 'matches', paths: [actual] })
    await pane.chooseMatch(actual)
    expect(pane.active.value).toMatchObject({
      file: { range, path: realpathSync.native(join(workspace, actual)) },
      content: { kind: 'text', text: 'source' }
    })
  })

  it('lists ambiguous paths without guessing, and always prefers an exact path', async () => {
    for (const folder of ['B', 'A']) {
      mkdirSync(join(workspace, folder))
      writeFileSync(join(workspace, folder, 'Same.cs'), folder)
    }
    const result = await preview('Same.cs')
    expect(result).toMatchObject({ ok: false, matches: ['A/Same.cs', 'B/Same.cs'] })
    expect(result.content).toBeUndefined()
    expect((await preview(result.matches![1]!)).content).toBe('B')
    writeFileSync(join(workspace, 'Same.cs'), 'root')
    expect((await preview('Same.cs')).content).toBe('root')
  })

  it('does not find short names through junctions, other roots or unrelated projects', async () => {
    writeFileSync(join(outside, 'Outside.cs'), 'outside')
    writeFileSync(join(desktop.project, 'Other.cs'), 'other')
    symlinkSync(outside, join(workspace, 'escape'), 'junction')
    for (const name of ['Outside.cs', 'Other.cs', '../Outside.cs']) {
      const result = await preview(name, { extraWorkspaces: [outside] })
      expect(result).toEqual({ ok: false, error: expect.any(String) })
    }
  })

  it('resolves relative paths in the active workspace, independently of the Studio project', async () => {
    const result = await preview('note.md', { writeContent: 'other', revealInFolder: true })
    expect(result).toMatchObject({
      ok: true,
      fileName: 'note.md',
      ext: '.md',
      kind: 'markdown',
      content: '# chat',
      sizeBytes: 6
    })
    expect(result.mediaUrl).toBeUndefined()
    expect(readFileSync(join(workspace, 'note.md'), 'utf8')).toBe('# chat')
    writeFileSync(join(workspace, 'guide.markdown'), '# guide')
    expect((await preview('guide.markdown')).kind).toBe('markdown')
    expect(desktop.reveal).not.toHaveBeenCalled()
    expect(desktop.open).not.toHaveBeenCalled()
    expect((await preview('note.md', { workspace: undefined })).content).toBe('# studio')
    expect((await preview(join(desktop.project, 'note.md'))).content).toBe('# studio')
  })

  it('does not allow extra roots, sibling prefixes, drive roots, missing files or implicit fallback', async () => {
    const other = join(outside, 'note.md')
    const options = { extraWorkspaces: [outside] }
    for (const path of [other, '../chat-other/note.md', 'missing.md', '.', '', 'file://' + other]) {
      expect(await preview(path, options)).toEqual({ ok: false, error: expect.any(String) })
    }
    expect((await preview(other, { workspace: parse(other).root })).ok).toBe(false)
    desktop.project = ''
    expect((await preview(other, { workspace: '' })).ok).toBe(false)
    expect((await preview('note.md', { workspace: '.' })).ok).toBe(false)
    // The existing workspace viewer still accepts an explicitly provided additional workspace.
    expect(
      (await openHarnessFile({ path: other, workspace, ...options, mode: 'read' })).content
    ).toBe('# outside')
  })

  it('rejects junctions leaving the root and supports a workspace opened via a link', async () => {
    symlinkSync(outside, join(workspace, 'escape'), 'junction')
    expect((await preview('escape/note.md')).ok).toBe(false)
    const alias = join(root, 'alias')
    symlinkSync(workspace, alias, 'junction')
    expect(await preview('note.md', { workspace: alias })).toMatchObject({
      absPath: realpathSync.native(join(workspace, 'note.md')),
      content: '# chat'
    })
  })

  it('returns only source for HTML and rejects large or binary text and unsupported formats', async () => {
    const html = '<main>hello</main>'
    writeFileSync(join(workspace, 'example.html'), html)
    const result = await preview('example.html')
    expect(result).toMatchObject({ ok: true, kind: 'html', content: html })
    expect(result.mediaUrl).toBeUndefined()
    writeFileSync(join(workspace, 'app.exe'), 'binary')
    writeFileSync(join(workspace, 'binary.txt'), Buffer.from([0, 1]))
    writeFileSync(join(workspace, 'large.txt'), Buffer.alloc(4 * 1024 * 1024 + 1, 65))
    for (const path of ['app.exe', 'binary.txt', 'large.txt']) {
      expect(await preview(path)).toEqual({ ok: false, error: expect.any(String) })
    }
  })

  it.each([
    ['photo.png', 'image'],
    ['clip.mp4', 'video'],
    ['clip.m4v', 'video'],
    ['voice.wav', 'audio']
  ])('streams media ranges for %s without decoding filenames twice', async (name, kind) => {
    const path = '%2e%2e%2f' + name
    writeFileSync(join(workspace, path), 'media')
    const result = await preview(path)
    expect(result).toMatchObject({ ok: true, kind, sizeBytes: 5 })
    expect(result.content).toBeUndefined()
    const request = new Request(result.mediaUrl!, { headers: { Range: 'bytes=0-2' } })
    const response = handleStudioMediaRequest(request)
    expect(response.status).toBe(206)
    expect(await response.text()).toBe('med')
  })

  it('only returns metadata for a registered model within the open Studio project', async () => {
    const model = join(desktop.project, 'registered.glb')
    const unknown = join(desktop.project, 'unknown.glb')
    const external = join(workspace, 'registered.glb')
    for (const path of [model, unknown, external]) writeFileSync(path, 'binary')
    const result = await preview(model)
    expect(result).toMatchObject({ ok: true, kind: 'binary', fileName: 'registered.glb' })
    expect(result.content).toBeUndefined()
    expect(result.mediaUrl).toBeUndefined()
    expect((await preview(unknown)).ok).toBe(false)
    expect((await preview(external)).ok).toBe(false)
  })

  it('rejects a media path redirected after opening the preview', async () => {
    const folder = join(workspace, 'media')
    mkdirSync(folder)
    writeFileSync(join(folder, 'photo.png'), 'safe')
    writeFileSync(join(outside, 'photo.png'), 'other')
    const result = await preview('media/photo.png')
    renameSync(folder, join(workspace, 'original'))
    symlinkSync(outside, folder, 'junction')
    expect(handleStudioMediaRequest(new Request(result.mediaUrl!)).status).toBe(404)
  })
})
