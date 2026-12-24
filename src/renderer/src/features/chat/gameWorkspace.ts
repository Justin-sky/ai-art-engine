import type {
  GameWorkspaceInfo,
  GameWorkspaceKind,
  GameWorkspaceProject
} from '@shared/gameWorkspace'
import { fileKey } from './previewTabs'
import type { GitChangeFile } from '@shared/git'

// Project capabilities control the content of a page, never the primary navigation.
export const gamePages = {
  play: 'agentPlay',
  changes: 'agentChanges',
  versions: 'agentHistory'
} as const

export function gameProjectChanges(project: GameWorkspaceProject, files: GitChangeFile[]) {
  if (project.path === '.') return files
  const prefix = project.path + '/'
  const includes = (path: string) => path === project.path || path.startsWith(prefix)
  return files.filter((file) => includes(file.path) || (file.oldPath && includes(file.oldPath)))
}

export const gameEngines = {
  studio: 'AI Art Engine',
  unity: 'Unity',
  godot: 'Godot',
  unreal: 'Unreal Engine',
  cocos: 'Cocos Creator',
  phaser: 'Phaser',
  three: 'Three.js',
  html5: 'HTML5',
  folder: ''
} satisfies Record<GameWorkspaceKind, string>

export function gameEntryPath(path: string, workspace: string): string | undefined {
  if (!workspace || !/\.html?$/i.test(path) || /(?:^|[.\\/])template\.html?$/i.test(path)) return
  const slash = path.replace(/\\/g, '/')
  const base = workspace.replace(/\\/g, '/').replace(/\/+$/, '') + '/'
  const relative = slash.replace(/^(?:\.\/)+/, '')
  if (
    /^(?:[a-z]:)?\//i.test(slash) &&
    !fileKey({ path: slash }).startsWith(fileKey({ path: base }))
  )
    return
  const result = /^(?:[a-z]:)?\//i.test(slash) ? slash.slice(base.length) : relative
  if (result.split('/').some((s) => !s || s === '.' || s === '..' || /[:\0\r\n]/.test(s))) return
  return result
}

/** One selectable target per project or additional HTML file. A file picked in the
 * tree may be outside the bounded scan. It still goes through the same main-process checks. */
export function gameTargets(info: GameWorkspaceInfo, requested?: string): GameWorkspaceProject[] {
  const projects = info.projects.filter((p) => p.entry || p.path !== '.' || p.kind !== 'studio')
  const outputs = new Set(projects.map((p) => p.entry))
  const entries = info.entries.map((e) => e.path)
  if (requested && !entries.includes(requested)) entries.push(requested)
  for (const path of entries) {
    if (outputs.has(path)) continue
    projects.push({ path, entry: path, kind: 'html5', buildable: false })
  }
  return projects
}

export function gamePreference(workspace: string, session?: string) {
  const key = 'studio.chat.game.v1.' + fileKey({ path: workspace }) + (session ? ':' + session : '')
  const defaults: { engine?: GameWorkspaceKind; path?: string } = {}
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}')
    if (Object.hasOwn(gameEngines, value.engine)) defaults.engine = value.engine
    if (typeof value.path === 'string') defaults.path = value.path
  } catch {
    /* Session-only settings */
  }
  return {
    ...defaults,
    save(engine?: GameWorkspaceKind, path?: string) {
      try {
        localStorage.setItem(key, JSON.stringify({ engine, path }))
      } catch {
        /* Optional */
      }
    }
  }
}

export function gameContext(target: GameWorkspaceProject | undefined, kind: GameWorkspaceKind) {
  return JSON.stringify({
    engine: gameEngines[kind] || kind,
    directory: target?.path === target?.entry ? undefined : target?.path,
    entry: target?.entry,
    ...(target?.buildable ? { source: target.path + '/src', projectRelativeDir: target.path } : {})
  })
}
