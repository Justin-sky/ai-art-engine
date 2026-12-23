import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, dirname, parse } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildGameWorkspace,
  createGameWorkspace,
  exportGameWorkspaceHtml,
  gameWorkspaceJob,
  inspectGameWorkspace,
  readGameWorkspaceHtml
} from '../src/main/services/gameWorkspaceService'
import { writeNodeGamePlayScaffold } from '../src/main/services/gamePlayScaffold'

const mock = vi.hoisted(() => ({
  current: '',
  build: vi.fn(),
  save: vi.fn(),
  job: vi.fn(),
  prepare: vi.fn()
}))
vi.mock('../src/main/services/projectService', () => ({
  projectService: { isOpen: () => !!mock.current, getRoot: () => mock.current }
}))
vi.mock('../src/main/services/dialogService', () => ({
  dialogService: { saveTextFile: mock.save }
}))
vi.mock('../src/main/services/gamePlayJobService', () => ({
  getGamePlayJobByProjectDir: mock.job,
  prepareGamePlayProject: mock.prepare
}))
vi.mock('../src/main/services/mcpServerService', () => ({ startTrackedGamePlayBuild: mock.build }))

let temp: string
let workspace: string
const projectRelativeDir = 'Cache/GamePlayJobs/example/project'
function write(path: string, body = 'data') {
  const abs = join(workspace, path)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, body)
}
beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'game-workspace-'))
  workspace = join(temp, 'root')
  mkdirSync(workspace)
  mock.current = ''
  vi.resetAllMocks()
})
afterEach(() => rmSync(temp, { recursive: true, force: true }))

describe('chat game workspace inspection', () => {
  it('does not fall back to the active Studio root for missing or unrelated directories', async () => {
    mock.current = temp
    for (const path of ['', '.', parse(workspace).root, join(temp, 'not-found')]) {
      await expect(inspectGameWorkspace(path)).rejects.toThrow()
    }
    write('docs/design.md')
    write('Assets/sprite.png')
    write('GameData/items.json')
    write('node_modules/package/index.html')
    write('.git/docs/index.html')
    expect(await inspectGameWorkspace(workspace)).toMatchObject({
      kind: 'folder',
      isStudio: false,
      entries: [],
      projects: [],
      documents: ['docs/design.md'],
      assets: ['Assets/sprite.png', 'GameData/items.json']
    })
  })

  it.each([
    ['unity', 'ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: 2021.3'],
    ['godot', 'project.godot', 'config_version=5'],
    ['cocos', 'package.json', '{"creator":{"version":"3.8"}}'],
    ['unreal', 'My Game.uproject', '{}'],
    ['phaser', 'package.json', '{"dependencies":{"phaser":"^3"}}'],
    ['three', 'package.json', '{"devDependencies":{"three":"latest"}}'],
    ['html5', 'index.html', '<canvas></canvas>']
  ])(
    'detects %s root and nested project markers without enabling a build',
    async (kind, path, content) => {
      write(path, content)
      write('demo/' + path, content)
      const info = await inspectGameWorkspace(workspace)
      expect(info.kind).toBe(kind)
      expect(info.projects).toMatchObject([
        { kind, path: '.', buildable: false },
        { kind, path: 'demo', buildable: false }
      ])
      expect(mock.build).not.toHaveBeenCalled()
    }
  )

  it('finds only final managed output, plus Studio graph and custom entries', async () => {
    mock.current = workspace
    writeNodeGamePlayScaffold(join(workspace, projectRelativeDir), '3d')
    const page = projectRelativeDir + '/dist/single.html'
    write(page)
    write(projectRelativeDir + '/dist/index.html')
    write('Cache/GamePlayJobs/example/mode.json', '{"title":"Galaxy"}')
    write('Cache/GamePlayJobs/example/.check-temp.html')
    write('Assets/GamePlayable/city.html')
    write('.aiartengine/graph-outputs/demo/play.html')
    write('other.HTML')
    const info = await inspectGameWorkspace(workspace)
    expect(info.kind).toBe('studio')
    expect(info.projects).toContainEqual({
      kind: 'studio',
      path: projectRelativeDir,
      buildable: true,
      entry: page,
      title: 'Galaxy'
    })
    expect(info.entries.map((e) => e.path)).toEqual([
      page,
      'Assets/GamePlayable/city.html',
      '.aiartengine/graph-outputs/demo/play.html',
      'other.HTML'
    ])
    expect(mock.build).not.toHaveBeenCalled()
    expect(mock.prepare).not.toHaveBeenCalled()
    mock.current = temp
    const detached = await inspectGameWorkspace(workspace)
    expect(detached.projects.every((p) => !p.buildable)).toBe(true)
    expect(detached.isStudio).toBe(false)
  })

  it('caps returned files and flags a partial scan', async () => {
    for (let i = 0; i < 75; i++) write('file' + i + '.html')
    const result = await inspectGameWorkspace(workspace)
    expect(result.truncated).toBe(true)
    expect(result.entries).toHaveLength(64)
  })
})

describe('read-only HTML and user-controlled export', () => {
  it('reports unreadable files instead of starting a blank player', async () => {
    const path = 'game.html'
    write(path, '  ')
    await expect(readGameWorkspaceHtml({ workspace, path })).rejects.toThrow('GAME_WORKSPACE_EMPTY')
    writeFileSync(join(workspace, path), Buffer.from([0xff, 0x80]))
    await expect(readGameWorkspaceHtml({ workspace, path })).rejects.toThrow(
      'GAME_WORKSPACE_ENCODING'
    )
    await expect(exportGameWorkspaceHtml({ workspace, path })).rejects.toThrow()
    expect(mock.save).not.toHaveBeenCalled()
  })
  it('returns only a fingerprint for the same file and refreshes on change', async () => {
    const file = { workspace, path: 'play/game.html' }
    write(file.path, '<html>first</html>')
    const first = await readGameWorkspaceHtml(file)
    expect(first.html).toContain('first')
    expect(await readGameWorkspaceHtml({ ...file, fingerprint: first.fingerprint })).toEqual({
      fingerprint: first.fingerprint
    })
    write(file.path, '<html>updated</html>')
    const next = await readGameWorkspaceHtml({ ...file, fingerprint: first.fingerprint })
    expect(next.fingerprint).not.toBe(first.fingerprint)
    expect(next.html).toContain('updated')
    mock.save.mockResolvedValueOnce(null).mockResolvedValueOnce('saved.html')
    expect(await exportGameWorkspaceHtml(file)).toBe(false)
    expect(await exportGameWorkspaceHtml(file)).toBe(true)
    expect(mock.save).toHaveBeenCalledWith(
      expect.objectContaining({ content: next.html, defaultPath: 'game.html' })
    )
  })

  it('rejects outside paths, non-HTML, template files, oversize content and nested junctions', async () => {
    write('../outside/game.html')
    write('project.json')
    write('index.template.html')
    write('huge.html', 'x'.repeat(8 * 1024 * 1024 + 1))
    symlinkSync(join(temp, 'outside'), join(workspace, 'linked'), 'junction')
    for (const path of [
      '../outside/game.html',
      join(temp, 'outside/game.html'),
      '..\\outside\\game.html',
      'project.json',
      'index.template.html',
      'huge.html',
      'linked/game.html'
    ]) {
      await expect(readGameWorkspaceHtml({ workspace, path })).rejects.toThrow()
      await expect(exportGameWorkspaceHtml({ workspace, path })).rejects.toThrow()
    }
    expect((await inspectGameWorkspace(workspace)).entries).toHaveLength(0)
    expect(mock.save).not.toHaveBeenCalled()
  })
})

describe('managed game operations', () => {
  it('creates only a fresh scaffold and never passes an existing path to prepare', async () => {
    const input = { workspace, mode: '3d' as const, title: ' Hello ', projectRelativeDir }
    await expect(createGameWorkspace(input)).rejects.toThrow()
    mock.current = workspace
    mock.prepare.mockReturnValue({ projectRelativeDir })
    expect(await createGameWorkspace(input)).toEqual({ projectRelativeDir })
    expect(mock.prepare).toHaveBeenCalledWith({ mode: '3d', title: 'Hello' })
    expect(mock.build).not.toHaveBeenCalled()
  })
  it('requires the current Studio project and its own host-managed executable files', async () => {
    const target = { workspace, projectRelativeDir, sessionId: 'chat-a' }
    writeNodeGamePlayScaffold(join(workspace, projectRelativeDir), '2d')
    mock.current = temp
    await expect(buildGameWorkspace(target)).rejects.toThrow()
    await expect(gameWorkspaceJob(target)).rejects.toThrow()
    mock.current = workspace
    for (const path of [
      '.',
      '../other',
      '/' + projectRelativeDir,
      'Cache/GamePlayJobs/../project',
      'other/project'
    ]) {
      await expect(buildGameWorkspace({ ...target, projectRelativeDir: path })).rejects.toThrow()
    }
    mock.build.mockReturnValue({ status: 'building' })
    expect(await buildGameWorkspace(target)).toEqual({ status: 'building' })
    expect(mock.build).toHaveBeenCalledWith({ projectRelativeDir, sessionId: 'chat-a' })
    mock.job.mockReturnValue({ status: 'done' })
    expect(await gameWorkspaceJob(target)).toEqual({ status: 'done' })
    write(projectRelativeDir + '/package.json', '{"scripts":{"build":"user-provided command"}}')
    await expect(buildGameWorkspace(target)).rejects.toThrow()
    writeNodeGamePlayScaffold(join(workspace, projectRelativeDir), '2d')
    write(projectRelativeDir + '/build.mjs', 'throw Error()')
    await expect(buildGameWorkspace(target)).rejects.toThrow()
    expect(mock.build).toHaveBeenCalledTimes(1)
  })
  it('does not create or build through a linked cache', async () => {
    mock.current = workspace
    mkdirSync(join(temp, 'outside'))
    symlinkSync(join(temp, 'outside'), join(workspace, 'Cache'), 'junction')
    writeNodeGamePlayScaffold(join(temp, 'outside/GamePlayJobs/example/project'), '2d')
    await expect(createGameWorkspace({ workspace, mode: '2d', title: 'x' })).rejects.toThrow()
    await expect(buildGameWorkspace({ workspace, projectRelativeDir })).rejects.toThrow()
    await expect(gameWorkspaceJob({ workspace, projectRelativeDir })).rejects.toThrow()
    expect(mock.build).not.toHaveBeenCalled()
    expect(mock.prepare).not.toHaveBeenCalled()
  })
})
