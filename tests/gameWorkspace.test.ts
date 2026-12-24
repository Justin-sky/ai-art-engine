import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, dirname, parse } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildGameWorkspace,
  createGameWorkspace,
  gameStudio,
  exportGameWorkspaceHtml,
  gameWorkspaceJob,
  inspectGameWorkspace,
  readGameWorkspaceHtml
} from '../src/main/services/gameWorkspaceService'
import { writeNodeGamePlayScaffold } from '../src/main/services/gamePlayScaffold'
import { initialGamePlan } from '../src/renderer/src/features/chat/useGameProduction'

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

let temp: string
let workspace: string
const projectRelativeDir = 'Games/example/project'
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
    write('Games/example/mode.json', '{"title":"Galaxy"}')
    write('Games/example/.check-temp.html')
    write('Games/example/versions/previous/single.html')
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

  it('migrates a managed legacy game once, without touching the original or reverting an edit', async () => {
    const legacy = 'Cache/GamePlayJobs/example/project'
    writeNodeGamePlayScaffold(join(workspace, legacy), '2d')
    write('Cache/GamePlayJobs/example/mode.json', '{"title":"Original","mode":"2d"}')
    write(legacy + '/src/main.js', 'legacy')
    write(legacy + '/dist/single.html', 'known game')
    write(legacy + '/package-lock.json', '{}')
    write(legacy + '/node_modules/test.js', 'ignore')
    const detached = await inspectGameWorkspace(workspace)
    expect(detached.projects.find((p) => p.path === legacy)).toMatchObject({ buildable: false })
    mock.current = workspace
    const info = await inspectGameWorkspace(workspace)
    expect(info.projects.find((p) => p.path === projectRelativeDir)).toMatchObject({
      buildable: true,
      title: 'Original',
      entry: projectRelativeDir + '/dist/single.html'
    })
    expect(readFileSync(join(workspace, projectRelativeDir, 'src/main.js'), 'utf8')).toBe('legacy')
    expect(readFileSync(join(workspace, projectRelativeDir, 'package-lock.json'), 'utf8')).toBe(
      '{}'
    )
    expect(() =>
      readFileSync(join(workspace, projectRelativeDir, 'node_modules/test.js'))
    ).toThrow()
    write(projectRelativeDir + '/src/main.js', 'edited')
    const next = await inspectGameWorkspace(workspace)
    expect(next.entries.map((e) => e.path)).toEqual([projectRelativeDir + '/dist/single.html'])
    expect(readFileSync(join(workspace, projectRelativeDir, 'src/main.js'), 'utf8')).toBe('edited')
    expect(readFileSync(join(workspace, legacy, 'src/main.js'), 'utf8')).toBe('legacy')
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
  it('preserves the legacy game when an existing task requests a direct rebuild', async () => {
    mock.current = workspace
    const legacy = 'Cache/GamePlayJobs/example/project'
    writeNodeGamePlayScaffold(join(workspace, legacy), '2d')
    await buildGameWorkspace({ workspace, projectRelativeDir: legacy }, mock.build)
    expect(mock.build).toHaveBeenCalledWith({ projectRelativeDir, sessionId: undefined })
    expect(readFileSync(join(workspace, legacy, 'src/main.js'), 'utf8')).toBe(
      readFileSync(join(workspace, projectRelativeDir, 'src/main.js'), 'utf8')
    )
  })
  it('separates plan and scene revisions and never overwrites a concurrent edit', async () => {
    const target = { workspace, projectRelativeDir }
    writeNodeGamePlayScaffold(join(workspace, projectRelativeDir), '2d')
    await expect(gameStudio({ ...target, action: 'open' })).rejects.toThrow()
    mock.current = workspace
    const before = await gameStudio({ ...target, action: 'open' })
    expect(before.revision).toBe('')
    const plan = initialGamePlan((k) => k, 'Test game')
    const save = { ...target, action: 'save' as const, revision: before.revision, plan }
    const after = await gameStudio(save)
    expect(after.revision).toBeTruthy()
    await expect(gameStudio(save)).rejects.toThrow('GAME_PLAN_CONFLICT')
    const scene = JSON.parse(
      readFileSync(join(workspace, projectRelativeDir, 'src/scene.json'), 'utf8')
    )
    scene.objects[0].x = 124
    const edit = { ...target, action: 'scene' as const, revision: before.sceneRevision!, scene }
    mock.job.mockReturnValue({ status: 'building' })
    await expect(gameStudio(edit)).rejects.toThrow('GAME_BUILD_BUSY')
    mock.job.mockReturnValue(null)
    await expect(
      gameStudio({ ...edit, scene: { objects: scene.objects.slice(1) } })
    ).rejects.toThrow('GAME_PLAN_CONFLICT')
    await gameStudio(edit)
    await expect(gameStudio(edit)).rejects.toThrow('GAME_PLAN_CONFLICT')
    const result = await gameStudio({ ...target, action: 'open' })
    expect(result.plan).toEqual(plan)
    expect(result.sceneRevision).not.toBe(before.sceneRevision)
    write(projectRelativeDir + '/game-studio.json', '{}')
    await expect(gameStudio({ ...target, action: 'open' })).rejects.toThrow('GAME_PLAN_INVALID')
  })
  it('checks texture location, signature and byte count at the host', async () => {
    mock.current = workspace
    writeNodeGamePlayScaffold(join(workspace, projectRelativeDir), '2d')
    const texture = (path: string) =>
      gameStudio({ workspace, projectRelativeDir, action: 'texture', path })
    write('Assets/actor.png', 'data')
    await expect(texture('Assets/actor.png')).rejects.toThrow()
    write('Assets/actor.png', 'x'.repeat(256 * 1024 + 1))
    await expect(texture('Assets/actor.png')).rejects.toThrow('GAME_WORKSPACE_TOO_LARGE')
    writeFileSync(join(workspace, 'Assets/actor.png'), Buffer.from('89504e470d0a1a0a', 'hex'))
    expect((await texture('Assets/actor.png')).texture).toMatch(/^data:image\/png/)
    await expect(texture('Assets/../Assets/actor.png')).rejects.toThrow()
    await expect(texture('../other.png')).rejects.toThrow()
  })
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
    await expect(buildGameWorkspace(target, mock.build)).rejects.toThrow()
    await expect(gameWorkspaceJob(target)).rejects.toThrow()
    mock.current = workspace
    for (const path of [
      '.',
      '../other',
      '/' + projectRelativeDir,
      'Cache/GamePlayJobs/../project',
      'other/project'
    ]) {
      await expect(
        buildGameWorkspace({ ...target, projectRelativeDir: path }, mock.build)
      ).rejects.toThrow()
    }
    mock.build.mockReturnValue({ status: 'building' })
    expect(await buildGameWorkspace(target, mock.build)).toEqual({ status: 'building' })
    expect(mock.build).toHaveBeenCalledWith({ projectRelativeDir, sessionId: 'chat-a' })
    mock.job.mockReturnValue({ status: 'done' })
    expect(await gameWorkspaceJob(target)).toEqual({ status: 'done' })
    write(projectRelativeDir + '/package.json', '{"scripts":{"build":"user-provided command"}}')
    await expect(buildGameWorkspace(target, mock.build)).rejects.toThrow()
    writeNodeGamePlayScaffold(join(workspace, projectRelativeDir), '2d')
    write(projectRelativeDir + '/build.mjs', 'throw Error()')
    await expect(buildGameWorkspace(target, mock.build)).rejects.toThrow()
    expect(mock.build).toHaveBeenCalledTimes(1)
  })
  it('does not create or build through a linked games directory', async () => {
    mock.current = workspace
    mkdirSync(join(temp, 'outside'))
    symlinkSync(join(temp, 'outside'), join(workspace, 'Games'), 'junction')
    writeNodeGamePlayScaffold(join(temp, 'outside/example/project'), '2d')
    await expect(createGameWorkspace({ workspace, mode: '2d', title: 'x' })).rejects.toThrow()
    await expect(
      buildGameWorkspace({ workspace, projectRelativeDir }, mock.build)
    ).rejects.toThrow()
    await expect(gameWorkspaceJob({ workspace, projectRelativeDir })).rejects.toThrow()
    expect(mock.build).not.toHaveBeenCalled()
    expect(mock.prepare).not.toHaveBeenCalled()
  })
})
