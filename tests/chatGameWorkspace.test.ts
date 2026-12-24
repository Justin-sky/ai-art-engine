import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, reactive, nextTick, type EffectScope } from 'vue'
import {
  gameContext,
  gameEntryPath,
  gamePages,
  gameProjectChanges,
  gameTargets,
  gamePreference
} from '@renderer/features/chat/gameWorkspace'
import { useGameWorkspace } from '@renderer/features/chat/useGameWorkspace'
import { chatColumns } from '@renderer/features/chat/chatColumns'
import { createPreviewTabs } from '@renderer/features/chat/previewTabs'
import type { GameWorkspaceInfo } from '@shared/gameWorkspace'

const workspace = 'E:/Work/Game'
const dir = 'Cache/GamePlayJobs/first/project'
const output = dir + '/dist/single.html'
const project = {
  path: dir,
  title: 'Intro',
  kind: 'studio',
  buildable: true,
  entry: output
} as const
const fixture = (): GameWorkspaceInfo => ({
  workspace,
  kind: 'studio',
  kinds: ['studio', 'html5'],
  isStudio: true,
  projects: [project, { path: '.', kind: 'studio', buildable: false }],
  entries: [output, 'play.html'].map((path) => ({ path, size: 45, modifiedAt: 123 })),
  documents: [],
  truncated: false
})

describe('right-hand game tab', () => {
  it('uses the same three navigation labels for all project types', () => {
    expect(Object.entries(gamePages)).toEqual([
      ['play', 'agentPlay'],
      ['changes', 'agentChanges'],
      ['versions', 'agentHistory']
    ])
  })
  it('scopes external changes to the selected game or single HTML file, including moved files', () => {
    const entry = (path: string, oldPath?: string) => ({
      path,
      oldPath,
      status: 'modified' as const,
      hash: '',
      additions: 1,
      deletions: 0
    })
    const files = [
      entry('arena/index.html'),
      entry('arena2/other.js'),
      entry('moved.js', 'arena/old.js'),
      entry('arena/code.js')
    ]
    const external = { kind: 'html5' as const, path: 'arena', buildable: false }
    expect(gameProjectChanges(external, files)).toEqual([files[0], files[2], files[3]])
    expect(gameProjectChanges({ ...external, path: 'arena/index.html' }, files)).toEqual([files[0]])
    expect(gameProjectChanges({ ...external, path: '.' }, files)).toEqual(files)
  })
  it('stays separate from source tabs, including a file with the same name', async () => {
    const read = vi.fn(
      async () => ({ ok: true, kind: 'text', absPath: 'Game', content: 'source' }) as const
    )
    const view = createPreviewTabs(read)
    view.openGame('Game')
    const original = view.active.value
    expect(read).not.toHaveBeenCalled()
    await view.openFile({ path: 'Game' })
    expect(view.tabs).toHaveLength(2)
    view.openGame('Game')
    expect(view.active.value).toBe(original)
    view.closeTab(original!)
    expect(view.active.value?.content.kind).toBe('text')
  })
  it('keeps separate game and source widths while respecting the chat minimum', () => {
    const sizes = { game: 690, content: 411 }
    expect(chatColumns(1400, sizes, true, true, true, true).preview.width).toBe(690)
    expect(chatColumns(1400, sizes, true, true, true).preview.width).toBe(411)
    const compact = chatColumns(720, sizes, true, false, true, true)
    expect(720 - compact.projects.width - compact.preview.width).toBeGreaterThanOrEqual(240)
  })
  it('preserves case, accepts Windows paths and refuses cross-workspace or non-HTML files', () => {
    expect(gameEntryPath('e:\\Work\\Game\\Hello.HTML', workspace)).toBe('Hello.HTML')
    expect(gameEntryPath('./foo.htm', workspace)).toBe('foo.htm')
    for (const path of [
      'E:/Work/Game2/index.html',
      '../play.html',
      'index.template.html',
      './../test.html',
      'https://example.org/play.html',
      'foo.js',
      'foo.html/other',
      '/tmp/index.html'
    ])
      expect(gameEntryPath(path, workspace)).toBeUndefined()
  })
  it('offers managed outputs once, includes explicitly picked entries and passes source data only', () => {
    const targets = gameTargets(fixture(), 'other/example.html')
    expect(targets.map((t) => t.path)).toEqual([dir, 'play.html', 'other/example.html'])
    expect(JSON.parse(gameContext(project, 'studio'))).toEqual({
      engine: 'AI Art Engine',
      directory: dir,
      entry: output,
      projectRelativeDir: dir,
      source: dir + '/src'
    })
    expect(JSON.parse(gameContext(targets[1], 'phaser'))).toEqual({
      engine: 'Phaser',
      entry: 'play.html'
    })
  })
})

describe('chat game lifecycle', () => {
  let scope: EffectScope
  const api = {
    inspectGameWorkspace: vi.fn(),
    readGameWorkspaceHtml: vi.fn(),
    gameWorkspaceJob: vi.fn(),
    buildGameWorkspace: vi.fn(),
    exportGameWorkspaceHtml: vi.fn(),
    createGameWorkspace: vi.fn()
  }
  const changed = vi.fn()
  const flush = () => vi.advanceTimersByTimeAsync(0)
  const start = (request?: { path: string }) => {
    const props = reactive({ workspace, visible: true, request, sessionId: 'session-a' })
    const game = scope.run(() => useGameWorkspace(props, changed))!
    return { game, props }
  }
  beforeEach(() => {
    vi.useFakeTimers()
    scope = effectScope()
    vi.resetAllMocks()
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: store.get.bind(store),
      setItem: store.set.bind(store)
    })
    vi.stubGlobal('window', { studio: api })
    api.inspectGameWorkspace.mockImplementation(async () => fixture())
    api.gameWorkspaceJob.mockResolvedValue(null)
    api.readGameWorkspaceHtml.mockResolvedValue({ html: 'v1', fingerprint: 'first' })
  })
  afterEach(() => {
    scope.stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  it('scans without running files and stores the engine override per project', async () => {
    const { game } = start()
    await flush()
    expect(game.entry.value).toBe(output)
    expect(api.readGameWorkspaceHtml).not.toHaveBeenCalled()
    expect(api.buildGameWorkspace).not.toHaveBeenCalled()
    game.override.value = 'godot'
    await nextTick()
    expect(gamePreference(workspace).engine).toBe('godot')
    expect(gamePreference(workspace + '2').engine).toBeUndefined()
  })
  it('only requests changes when visible and ignores late responses after switching targets', async () => {
    const { game, props } = start({ path: 'play.html' })
    await flush()
    expect(game.html.value).toBe('v1')
    props.visible = false
    await vi.advanceTimersByTimeAsync(4500)
    expect(api.readGameWorkspaceHtml).toHaveBeenCalledTimes(1)
    const late = Promise.withResolvers<unknown>()
    api.readGameWorkspaceHtml.mockReturnValueOnce(late.promise)
    props.visible = true
    await flush()
    expect(api.readGameWorkspaceHtml).toHaveBeenLastCalledWith({
      workspace,
      path: 'play.html',
      fingerprint: 'first'
    })
    game.select(dir)
    late.resolve({ fingerprint: 'second', html: 'wrong' })
    await flush()
    expect(game.html.value).toBe('')
    expect(game.entry.value).toBe(output)
    scope.stop()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('plays after successful verification, and a failed rebuild keeps the previous version', async () => {
    const { game } = start()
    await flush()
    api.buildGameWorkspace.mockResolvedValue({ status: 'building' })
    await game.build()
    expect(api.buildGameWorkspace).toHaveBeenCalledWith({
      workspace,
      projectRelativeDir: dir,
      sessionId: 'session-a'
    })
    expect(game.building.value).toBe(true)
    api.gameWorkspaceJob.mockResolvedValue({
      status: 'done',
      smoke: { ok: true },
      buildHtmlRelativePath: output
    })
    await vi.advanceTimersByTimeAsync(1750)
    expect(game.html.value).toBe('v1')
    expect(changed).toHaveBeenCalledTimes(1)
    api.readGameWorkspaceHtml.mockResolvedValue({ fingerprint: 'first' })
    await game.build()
    api.gameWorkspaceJob.mockResolvedValue({
      status: 'error',
      smoke: { ok: false },
      error: 'crashed'
    })
    await vi.advanceTimersByTimeAsync(1750)
    expect(game.job.value?.status).toBe('error')
    expect(game.html.value).toBe('v1')
    expect(changed).toHaveBeenCalledTimes(1)
    api.exportGameWorkspaceHtml.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await game.save()
    expect(game.exported.value).toBe(false)
    await game.save()
    expect(game.exported.value).toBe(true)
    expect(api.exportGameWorkspaceHtml).toHaveBeenCalledWith({ workspace, path: output })
  })
  it('marks a verified build ready for replay only after its own HTML arrives', async () => {
    const { game } = start()
    await flush()
    await game.run()
    expect(game.html.value).toBe('v1')
    api.buildGameWorkspace.mockResolvedValue({ status: 'building' })
    await game.build()
    const received = Promise.withResolvers<unknown>()
    api.readGameWorkspaceHtml
      .mockReturnValueOnce(received.promise)
      .mockResolvedValue({ fingerprint: 'new' })
    api.gameWorkspaceJob.mockResolvedValue({
      status: 'done',
      updatedAt: 'v2',
      smoke: { ok: true },
      buildHtmlRelativePath: output
    })
    await vi.advanceTimersByTimeAsync(1750)
    expect(game.job.value?.updatedAt).toBe('v2')
    expect(game.html.value).toBe('v1')
    expect(game.loadedAt.value).toBe('')
    received.resolve({ html: 'new build', fingerprint: 'new' })
    await flush()
    expect(game.html.value).toBe('new build')
    expect(game.loadedAt.value).toBe('v2')
    game.select('play.html')
    expect(game.loadedAt.value).toBe('')
  })
  it('selects a new project even when a bounded scan did not list it', async () => {
    const { game } = start()
    await flush()
    const path = 'Cache/GamePlayJobs/next/project'
    api.createGameWorkspace.mockResolvedValue({ projectRelativeDir: path })
    await game.create('3d', 'Dawn')
    expect(game.target.value?.path).toBe(path)
    expect(game.entry.value).toBeUndefined()
    expect(game.target.value?.buildable).toBe(true)
    expect(api.buildGameWorkspace).not.toHaveBeenCalled()
  })
  it('refreshes on agent output without stealing focus or auto-executing HTML', async () => {
    const { game } = start()
    await flush()
    const info = fixture()
    info.projects.push({ ...project, path: 'other', entry: 'other/dist/single.html' })
    api.inspectGameWorkspace.mockResolvedValue(info)
    game.built('other/dist/single.html')
    await flush()
    expect(game.targets.value.some((p) => p.path === 'other')).toBe(true)
    expect(game.selected.value).toBe(dir)
    expect(api.readGameWorkspaceHtml).not.toHaveBeenCalled()
  })
  it('recovers from a transient read error and keeps the last rendered game until then', async () => {
    const { game } = start({ path: 'play.html' })
    await flush()
    api.readGameWorkspaceHtml
      .mockRejectedValueOnce(new Error('locked'))
      .mockResolvedValue({ fingerprint: 'v2', html: 'new' })
    await vi.advanceTimersByTimeAsync(1750)
    expect(game.error.value).toContain('locked')
    expect(game.html.value).toBe('v1')
    await vi.advanceTimersByTimeAsync(1750)
    expect(game.error.value).toBe('')
    expect(game.html.value).toBe('new')
  })
})
