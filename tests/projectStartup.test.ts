import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { projectRepository } from '../src/main/repositories/projectRepository'
import { assetWatchService } from '../src/main/services/assetWatchService'
import { isChatProjectDirectory, projectService } from '../src/main/services/projectService'
import { settingsService } from '../src/main/services/settingsService'

vi.mock('electron', () => ({
  app: { isPackaged: false, on: vi.fn() },
  nativeTheme: {},
  nativeImage: {},
  shell: {},
  dialog: {}
}))
vi.mock('electron-store', () => ({
  default: class {
    constructor(private options: { defaults: Record<string, unknown> }) {}
    get(key: string) {
      return this.options.defaults[key]
    }
    set(key: string, value: unknown) {
      this.options.defaults[key] = value
    }
  }
}))
vi.mock('../src/main/services/assetWatchService', () => ({
  assetWatchService: { start: vi.fn(), stop: vi.fn() }
}))

let parentDir: string
beforeEach(() => {
  settingsService.init()
  parentDir = mkdtempSync(join(tmpdir(), 'studio-startup-'))
})
afterEach(() => {
  vi.restoreAllMocks()
  projectService.closeProject()
  rmSync(parentDir, { recursive: true, force: true })
})

function createWorkspace() {
  const result = projectService.createProject({ parentDir, name: 'My workspace' })
  projectService.rememberStudioProject(result)
  return result
}

it('restores the Studio workspace independently of recent and MCP projects until explicit close', () => {
  const workspace = createWorkspace()
  projectService.createProject({ parentDir, name: 'MCP project' })
  const recent = settingsService.getRecent()
  expect(recent[0]).toContain('MCP project')
  expect(projectService.restoreLastProject()).toMatchObject({
    rootPath: workspace.rootPath,
    config: { id: workspace.config.id },
    assets: [{ type: 'canvas' }]
  })
  projectService.closeProject()
  expect(projectService.restoreLastProject()).toBeNull()
  expect(settingsService.getRecent()).toEqual(recent)
})

it('remembers a manually opened legacy project and recognizes its migrated workspace file', () => {
  const { rootPath } = createWorkspace()
  projectService.closeProject()
  const legacy = join(rootPath, 'project.json')
  const current = join(rootPath, 'workspace.json')
  renameSync(current, legacy)
  projectService.rememberStudioProject(projectService.openProject(legacy))
  expect(settingsService.getLastStudioProject()?.configPath).toBe(legacy)
  renameSync(legacy, current)
  expect(projectService.restoreLastProject()?.rootPath).toBe(rootPath)
})

it.each(['moved', 'corrupt', 'replaced', 'scan failed'])(
  'clears only the startup record when restoration fails (%s)',
  (reason) => {
    const { rootPath, config } = createWorkspace()
    const path = projectRepository.configPath(rootPath)
    if (reason === 'moved') renameSync(rootPath, join(parentDir, 'moved'))
    if (reason === 'corrupt') writeFileSync(path, '{')
    if (reason === 'replaced') projectRepository.write(rootPath, { ...config, id: 'different' })
    if (reason === 'scan failed') {
      vi.spyOn(projectService, 'listFolders').mockImplementationOnce(() => {
        throw new Error('Unreadable folders')
      })
    }
    vi.clearAllMocks()
    expect(projectService.restoreLastProject()).toBeNull()
    expect(projectService.isOpen()).toBe(false)
    expect(assetWatchService.stop).toHaveBeenCalled()
    expect(settingsService.getLastStudioProject()).toBeNull()
    expect(settingsService.getRecent()).toEqual([path])
    if (reason === 'moved') expect(existsSync(rootPath)).toBe(false)
  }
)

it('accepts only accessible absolute local chat directories without creating missing ones', async () => {
  const file = join(parentDir, 'file')
  writeFileSync(file, 'test')
  const missing = join(parentDir, 'missing')
  expect(await isChatProjectDirectory(parentDir)).toBe(true)
  for (const path of [file, missing, '', '.', '//server/share', 'C:folder']) {
    expect(await isChatProjectDirectory(path)).toBe(false)
  }
  expect(existsSync(missing)).toBe(false)
})
