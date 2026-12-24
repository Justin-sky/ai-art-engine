import { lstat, open, opendir, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import {
  studioPlanFile,
  studioSceneFile,
  validGamePlan,
  type GameStudioInput,
  type GameStudioResponse
} from '@shared/gameStudio'
import { MAX_GAME_TEXTURE_BYTES, normalizeGameScene } from '@shared/gameRuntime'
import { basename, isAbsolute, join, parse, relative } from 'node:path'
import {
  GAME_PLAY_PROJECT_ROOT,
  LEGACY_GAME_PLAY_PROJECT_ROOT,
  gamePlayJobIdOf,
  type GamePlayJobSnapshot
} from '@shared/gamePlayJob'
import type {
  CreateGameWorkspaceInput,
  GameWorkspaceEntry,
  GameWorkspaceFile,
  GameWorkspaceHtml,
  GameWorkspaceInfo,
  GameWorkspaceJobInput,
  GameWorkspaceKind,
  GameWorkspaceProject
} from '@shared/gameWorkspace'
import { dialogService } from './dialogService'
import { migrateLegacyGameProject } from './gameProjectStorage'
import { projectService } from './projectService'
import { getGamePlayJobByProjectDir, prepareGamePlayProject } from './gamePlayJobService'
import { gamePlayBuildFiles } from './gamePlayScaffold'

const MAX_HTML = 8 * 1024 * 1024 // Same as studio-gameplay.
const MAX_ENTRIES = 64
const MAX_PROJECTS = 48
const MAX_DIRS = 420
const MAX_VISITS = 20_000
const SKIP = new Set([
  'node_modules',
  'library',
  'temp',
  'obj',
  'logs',
  'intermediate',
  'deriveddatacache',
  'binaries',
  'saved',
  '__pycache__',
  'venv',
  'coverage',
  'thumbnails'
])
const studioOutput = '.aiartengine/graph-outputs'
const byName = new Intl.Collator(undefined, { numeric: true }).compare

function invalid(): never {
  throw new Error('GAME_WORKSPACE_INVALID_PATH')
}

async function workspaceRoot(workspace: string): Promise<string> {
  if (typeof workspace !== 'string' || !isAbsolute(workspace) || !workspace.trim()) invalid()
  const root = await realpath(workspace)
  if (root === parse(root).root || !(await lstat(root)).isDirectory()) invalid()
  return root
}

function currentProject(): string | undefined {
  return projectService.isOpen() ? projectService.getRoot() : undefined
}

async function sameStudio(root: string): Promise<string | undefined> {
  const selected = currentProject()
  if (!selected) return
  const canonical = await realpath(selected).catch(() => '')
  return canonical && !relative(root, canonical) && selected === currentProject()
    ? selected
    : undefined
}

function validName(value: string): boolean {
  return (
    !!value &&
    value !== '.' &&
    value !== '..' &&
    !/[\\/:\0]/.test(value) &&
    (process.platform !== 'win32' || !/[. ]$/.test(value))
  )
}

/** Only ordinary files beneath the explicit root. No directory aliases, even in the middle. */
async function checkedPath(root: string, path: string, directory = false) {
  if (!path || path.length > 4096 || !path.split('/').every(validName)) invalid()
  const abs = join(root, path)
  const stat = await lstat(abs)
  if (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) invalid()
  if (relative(abs, await realpath(abs))) invalid()
  return { abs, stat }
}

async function readText(
  root: string,
  path: string,
  limit: number,
  previous?: string
): Promise<GameWorkspaceHtml> {
  const { abs, stat } = await checkedPath(root, path)
  if (stat.size > limit) throw new Error('GAME_WORKSPACE_TOO_LARGE')
  const handle = await open(abs, 'r')
  try {
    const snapshot = async () => {
      const info = await handle.stat({ bigint: true })
      if (
        !info.isFile() ||
        info.nlink !== 1n ||
        Number(info.size) !== stat.size ||
        Number(info.ino) !== stat.ino ||
        Number(info.dev) !== stat.dev
      )
        invalid()
      return [info.ino, info.size, info.mtimeNs, info.ctimeNs].join('-')
    }
    const fingerprint = await snapshot()
    if (fingerprint === previous) return { fingerprint }
    const bytes = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) invalid()
      offset += bytesRead
    }
    if ((await snapshot()) !== fingerprint) invalid()
    try {
      return { fingerprint, html: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    } catch {
      throw new Error('GAME_WORKSPACE_ENCODING')
    }
  } finally {
    await handle.close()
  }
}

function managedDir(path: string): boolean {
  if (typeof path !== 'string') return false
  const id = gamePlayJobIdOf(path)
  return (
    !!id &&
    /^[a-zA-Z0-9][\w-]{0,127}$/.test(id) &&
    [GAME_PLAY_PROJECT_ROOT, LEGACY_GAME_PLAY_PROJECT_ROOT].some(
      (base) => path === `${base}/${id}/project`
    )
  )
}

function isEntry(path: string): boolean {
  if (!/\.html?$/i.test(path) || /(?:^|\.)template\.html?$/i.test(basename(path))) return false
  if (path.toLowerCase().startsWith('cache/')) {
    return (
      path.endsWith('/dist/single.html') && managedDir(path.slice(0, -'/dist/single.html'.length))
    )
  }
  return path
    .split('/')
    .every(
      (part, i) =>
        validName(part) &&
        !SKIP.has(part.toLowerCase()) &&
        (!part.startsWith('.') || (i === 0 && path.startsWith(studioOutput + '/')))
    )
}

export async function readGameWorkspaceHtml(
  input: GameWorkspaceFile & { fingerprint?: string }
): Promise<GameWorkspaceHtml> {
  if (typeof input?.path !== 'string' || !isEntry(input.path)) invalid()
  const result = await readText(
    await workspaceRoot(input.workspace),
    input.path,
    MAX_HTML,
    input.fingerprint
  )
  if (result.html !== undefined && !result.html.trim()) throw new Error('GAME_WORKSPACE_EMPTY')
  return result
}

export async function exportGameWorkspaceHtml(input: GameWorkspaceFile): Promise<boolean> {
  const { html } = await readGameWorkspaceHtml({ workspace: input.workspace, path: input.path })
  if (!html?.trim()) invalid()
  return !!(await dialogService.saveTextFile({
    defaultPath: basename(input.path),
    content: html,
    filters: [{ name: 'HTML', extensions: ['html', 'htm'] }]
  }))
}

async function optionalPath(root: string, path: string, directory: boolean): Promise<boolean> {
  try {
    await checkedPath(root, path, directory)
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw e
  }
}

/** A package.json alone must never turn an arbitrary workspace into a build target. */
async function verifyScaffold(root: string, path: string): Promise<void> {
  if (!managedDir(path)) invalid()
  const { abs } = await checkedPath(root, path, true)
  const configs = [gamePlayBuildFiles(false), gamePlayBuildFiles(true)]
  const contents = await Promise.all(
    configs[0].map(async (file) =>
      (await readText(abs, file.path, 32_768)).html?.replace(/\r\n/g, '\n').trim()
    )
  )
  if (!configs.some((files) => files.every((file, i) => file.content.trim() === contents[i])))
    invalid()
  await Promise.all([
    checkedPath(abs, 'src/main.js'),
    checkedPath(abs, 'index.template.html'),
    optionalPath(abs, 'node_modules', true),
    optionalPath(abs, 'package-lock.json', false)
  ])
  for (const name of ['.npmrc', 'npm-shrinkwrap.json']) {
    if (await optionalPath(abs, name, false)) invalid()
  }
  if (await optionalPath(abs, 'dist', true)) {
    await optionalPath(abs, 'dist/index.html', false)
    await optionalPath(abs, 'dist/single.html', false)
  }
}

export async function createGameWorkspace(
  input: CreateGameWorkspaceInput
): Promise<{ projectRelativeDir: string }> {
  const root = await workspaceRoot(input?.workspace)
  const selected = await sameStudio(root)
  if (!selected || (input.mode !== '2d' && input.mode !== '3d') || typeof input.title !== 'string')
    invalid()
  await optionalPath(root, GAME_PLAY_PROJECT_ROOT, true)
  if (selected !== currentProject()) invalid()
  const { projectRelativeDir } = prepareGamePlayProject({
    mode: input.mode,
    title: input.title.trim().slice(0, 128)
  })
  return { projectRelativeDir }
}

export async function buildGameWorkspace(
  input: GameWorkspaceJobInput,
  startBuild: (
    job: Pick<GameWorkspaceJobInput, 'projectRelativeDir' | 'sessionId'>
  ) => GamePlayJobSnapshot
): Promise<GamePlayJobSnapshot> {
  const root = await workspaceRoot(input?.workspace)
  const selected = await sameStudio(root)
  if (!selected) invalid()
  let projectRelativeDir = input.projectRelativeDir
  if (
    managedDir(projectRelativeDir) &&
    projectRelativeDir.startsWith(LEGACY_GAME_PLAY_PROJECT_ROOT + '/')
  ) {
    if (selected !== currentProject()) invalid()
    projectRelativeDir = migrateLegacyGameProject(root, projectRelativeDir)
  }
  await verifyScaffold(root, projectRelativeDir)
  if (selected !== currentProject()) invalid()
  return startBuild({
    projectRelativeDir,
    sessionId: input.sessionId
  })
}

export async function gameWorkspaceJob(
  input: GameWorkspaceJobInput
): Promise<GamePlayJobSnapshot | null> {
  const root = await workspaceRoot(input?.workspace)
  if (!managedDir(input.projectRelativeDir)) invalid()
  await checkedPath(root, input.projectRelativeDir, true)
  if (!(await sameStudio(root))) invalid()
  return getGamePlayJobByProjectDir(input.projectRelativeDir)
}

async function metadata(root: string, path: string): Promise<Record<string, unknown>> {
  try {
    const { html: source } = await readText(root, path, 256 * 1024)
    const json = JSON.parse(source ?? '')
    if (json && typeof json === 'object' && !Array.isArray(json)) return json
  } catch {
    // Bad or incomplete metadata is not a reason to skip the rest of the workspace.
  }
  return {}
}

const editing = new Set<string>()
async function studioDocument(root: string, file: string, limit: number) {
  if (!(await optionalPath(root, file, false))) return { fingerprint: '', html: undefined }
  return readText(root, file, limit)
}

/** Only host-created projects have writable game data. The renderer never supplies an output filename. */
export async function gameStudio(input: GameStudioInput): Promise<GameStudioResponse> {
  const root = await workspaceRoot(input?.workspace)
  const studio = await sameStudio(root)
  const path = input.projectRelativeDir
  if (!studio || !managedDir(path)) invalid()
  const project = (await checkedPath(root, path, true)).abs
  if (input.action === 'texture') {
    const source = input.path
    if (
      typeof source !== 'string' ||
      !/\.(png|webp|jpe?g)$/i.test(source) ||
      !(/^(Assets|Output)\//i.test(source) || source.startsWith(path + '/'))
    )
      invalid()
    const file = await checkedPath(root, source)
    if (file.stat.size > MAX_GAME_TEXTURE_BYTES) throw new Error('GAME_WORKSPACE_TOO_LARGE')
    const handle = await open(file.abs, 'r')
    try {
      const stat = await handle.stat()
      if (
        stat.ino !== file.stat.ino ||
        stat.dev !== file.stat.dev ||
        stat.size !== file.stat.size ||
        !stat.isFile() ||
        stat.nlink !== 1
      )
        invalid()
      const data = Buffer.alloc(stat.size)
      if ((await handle.read(data, 0, data.length, 0)).bytesRead !== stat.size) invalid()
      const mime =
        data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
          ? 'png'
          : data.subarray(0, 3).toString('hex') === 'ffd8ff'
            ? 'jpeg'
            : data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP'
              ? 'webp'
              : ''
      if (!mime || currentProject() !== studio) invalid()
      return { revision: '', texture: 'data:image/' + mime + ';base64,' + data.toString('base64') }
    } finally {
      await handle.close()
    }
  }
  const limit = 4 * 1024 * 1024
  if (input.action === 'open') {
    const doc = await studioDocument(project, studioPlanFile, limit)
    const scene = await studioDocument(project, studioSceneFile, limit)
    const plan = doc.html === undefined ? undefined : JSON.parse(doc.html)
    if (plan !== undefined && !validGamePlan(plan)) throw new Error('GAME_PLAN_INVALID')
    return { revision: doc.fingerprint, sceneRevision: scene.fingerprint, plan }
  }
  if (input.action !== 'save' && input.action !== 'scene') invalid()
  if (editing.has(project)) throw new Error('GAME_PLAN_CONFLICT')
  editing.add(project)
  try {
    await verifyScaffold(root, path)
    if (input.action === 'scene' && getGamePlayJobByProjectDir(path)?.status === 'building')
      throw new Error('GAME_BUILD_BUSY')
    const file = input.action === 'save' ? studioPlanFile : studioSceneFile
    const value =
      input.action === 'save'
        ? validGamePlan(input.plan)
          ? input.plan
          : null
        : normalizeGameScene(input.scene)
    if (!value) throw new Error('GAME_PLAN_INVALID')
    const source = JSON.stringify(value, null, 2) + '\n'
    if (Buffer.byteLength(source) > limit) throw new Error('GAME_WORKSPACE_TOO_LARGE')
    const doc = await studioDocument(project, file, limit)
    if (doc.fingerprint !== input.revision) throw new Error('GAME_PLAN_CONFLICT')
    if (input.action === 'scene') {
      await checkedPath(project, 'src', true)
      const before = doc.html ? normalizeGameScene(JSON.parse(doc.html)) : null
      const after = normalizeGameScene(value)
      if (!before || !after) throw new Error('GAME_PLAN_INVALID')
      if (
        before.objects.length !== after.objects.length ||
        before.objects.some(
          (o, i) => o.id !== after.objects[i].id || 'z' in o !== 'z' in after.objects[i]
        )
      )
        throw new Error('GAME_PLAN_CONFLICT')
    } else if (doc.html !== undefined && !validGamePlan(JSON.parse(doc.html)))
      throw new Error('GAME_PLAN_INVALID')
    if (currentProject() !== studio) invalid()
    const destination = join(project, file)
    const temp = destination + '.' + randomUUID() + '.tmp'
    await writeFile(temp, source, { flag: 'wx' })
    try {
      if ((await studioDocument(project, file, limit)).fingerprint !== input.revision)
        throw new Error('GAME_PLAN_CONFLICT')
      await checkedPath(root, path, true)
      if (currentProject() !== studio) invalid()
      if (input.action === 'scene' && getGamePlayJobByProjectDir(path)?.status === 'building')
        throw new Error('GAME_BUILD_BUSY')
      await rename(temp, destination)
    } catch (e) {
      await unlink(temp).catch(() => {})
      throw e
    }
    return { revision: (await readText(project, file, limit)).fingerprint }
  } finally {
    editing.delete(project)
  }
}

function entryRank(path: string): number {
  if (path.startsWith(GAME_PLAY_PROJECT_ROOT + '/')) return 0
  if (/^Assets\/GamePlayable\//i.test(path)) return 1
  if (/(^|\/)(?:index|single|game|play)\.html?$/i.test(path)) return 2
  return 3
}

/** Bounded breadth-first discovery. Inspect markers, never import project code or run scripts. */
export async function inspectGameWorkspace(workspace: string): Promise<GameWorkspaceInfo> {
  const deadline = Date.now() + 2000
  const root = await workspaceRoot(workspace)
  const selected = await sameStudio(root)
  const projects: GameWorkspaceProject[] = []
  const entries: GameWorkspaceEntry[] = []
  const documents: string[] = []
  const assets: string[] = []
  const kinds = new Set<GameWorkspaceKind>()
  let truncated = false
  let visited = 0

  function record(project: GameWorkspaceProject): void {
    kinds.add(project.kind)
    if (projects.length < MAX_PROJECTS) projects.push(project)
    else truncated = true
  }

  async function entry(path: string, projectRelativeDir?: string): Promise<string | undefined> {
    if (entries.length >= MAX_ENTRIES) {
      truncated = true
      return
    }
    const file = await checkedPath(root, path).catch(() => null)
    if (!file || !file.stat.size || file.stat.size > MAX_HTML) return
    entries.push({ path, size: file.stat.size, modifiedAt: file.stat.mtimeMs, projectRelativeDir })
    return path
  }

  // Prioritize the host's outputs even when Assets contains a very large art collection.
  const known = new Set<string>()
  for (const base of [GAME_PLAY_PROJECT_ROOT, LEGACY_GAME_PLAY_PROJECT_ROOT]) {
    const jobs = await checkedPath(root, base, true).catch(() => null)
    if (jobs) {
      const dir = await opendir(jobs.abs).catch(() => null)
      if (dir)
        for await (const item of dir) {
          if (++visited > MAX_VISITS || projects.length >= MAX_PROJECTS || Date.now() > deadline) {
            truncated = true
            break
          }
          let path = base + '/' + item.name + '/project'
          if (!item.isDirectory() || !managedDir(path) || known.has(item.name)) continue
          const project = await checkedPath(root, path, true).catch(() => null)
          if (!project) continue
          if (base === LEGACY_GAME_PLAY_PROJECT_ROOT && selected && selected === currentProject()) {
            try {
              if (selected === currentProject()) path = migrateLegacyGameProject(root, path)
            } catch {
              // Keep the original playable game available when the copy cannot be made.
            }
          }
          known.add(item.name)
          const metadataPath = path.slice(0, -'project'.length) + 'mode.json'
          const [output, data, buildable] = await Promise.all([
            entry(path + '/dist/single.html', path),
            metadata(root, metadataPath),
            selected
              ? verifyScaffold(root, path).then(
                  () => true,
                  () => false
                )
              : false
          ])
          const job =
            selected && selected === currentProject() ? getGamePlayJobByProjectDir(path) : null
          const title =
            job?.title ||
            (typeof data.title === 'string' ? data.title.trim().slice(0, 128) : undefined)
          record({ path, kind: 'studio', title, buildable, entry: output })
        }
    }
  }

  const dirs = ['']
  const addFile = (list: string[], path: string) => {
    if (list.length < MAX_ENTRIES) list.push(path)
    else truncated = true
  }
  for (let index = 0; index < dirs.length; index++) {
    if (visited >= MAX_VISITS || Date.now() > deadline) {
      truncated = true
      break
    }
    const path = dirs[index]
    const abs = path ? (await checkedPath(root, path, true).catch(() => null))?.abs : root
    if (!abs) continue
    const dir = await opendir(abs, { bufferSize: 128 }).catch(() => null)
    if (!dir) {
      truncated = true
      continue
    }
    const names = new Set<string>()
    const pages: string[] = []
    const children: string[] = []
    const prefix = path ? path + '/' : ''
    for await (const item of dir) {
      if (++visited > MAX_VISITS || Date.now() > deadline) {
        truncated = true
        break
      }
      if (!validName(item.name) || item.isSymbolicLink()) continue
      const name = item.name.toLowerCase()
      const file = prefix + item.name
      names.add(name)
      if (item.isDirectory()) {
        if (
          (name === 'versions' && managedDir(path + '/project')) ||
          (name === 'dist' && managedDir(path))
        )
          continue
        if (file === '.aiartengine') children.push(studioOutput)
        if (name.startsWith('.') || SKIP.has(name) || name === 'cache') continue
        if (dirs.length + children.length >= MAX_DIRS || file.split('/').length > 9) {
          truncated = true
          continue
        }
        children.push(file)
      } else if (item.isFile() && !name.startsWith('.')) {
        if (isEntry(file)) pages.push(file)
        else if (/\.(md|mdx|txt|rst|docx?|pdf)$/i.test(name)) addFile(documents, file)
        else if (
          /\.(png|webp|jpe?g|gif|svg|mp3|ogg|wav|flac|m4a|glb|gltf|fbx|obj|csv|tsv|xlsx?)$/i.test(
            name
          ) ||
          (/\.json$/i.test(name) &&
            /(?:game.?data|tables?|config|levels?|items?|skills?|waves?|quests?|balance|dialogues?)/i.test(
              file
            ))
        )
          addFile(assets, file)
      }
    }
    children.sort(byName)
    for (const child of children) {
      if (/^(?:assets(?:\/gameplayable)?|docs?|design|dist|output)$/i.test(child))
        dirs.splice(index + 1, 0, child)
      else dirs.push(child)
    }
    let kind: GameWorkspaceKind | undefined
    if (
      (!path && selected) ||
      names.has('workspace.json') ||
      (names.has('.aiartengine') && names.has('assets'))
    )
      kind = 'studio'
    else if (names.has('project.godot')) kind = 'godot'
    else if (
      names.has('projectsettings') &&
      (names.has('assets') ||
        (await checkedPath(root, prefix + 'ProjectSettings/ProjectVersion.txt').catch(() => null)))
    )
      kind = 'unity'
    else if ([...names].some((n) => n.endsWith('.uproject'))) kind = 'unreal'
    else if (
      names.has('.cocos') ||
      names.has('cocos-project-template.json') ||
      names.has('.cocos-project.json')
    )
      kind = 'cocos'
    else if (names.has('package.json')) {
      const pkg = await metadata(root, prefix + 'package.json')
      const deps = [pkg.dependencies, pkg.devDependencies].flatMap((d) =>
        d && typeof d === 'object' ? Object.keys(d) : []
      )
      if (pkg.creator || deps.includes('cc') || deps.includes('cocos2d')) kind = 'cocos'
      else if (deps.includes('phaser')) kind = 'phaser'
      else if (deps.includes('three')) kind = 'three'
    }
    if (!kind && names.has('project.json')) {
      const cfg = await metadata(root, prefix + 'project.json')
      if (
        cfg.engineDir ||
        cfg.creator ||
        cfg.projectType === 'javascript' ||
        cfg.engine === 'cocos-creator'
      )
        kind = 'cocos'
    }
    pages.sort((a, b) => entryRank(a) - entryRank(b) || byName(a, b))
    let output: string | undefined
    for (const page of pages) {
      if (Date.now() > deadline || entries.length >= MAX_ENTRIES) {
        truncated = true
        break
      }
      const found = await entry(page)
      output ??= found
    }
    if ((kind || output) && !managedDir(path))
      record({ path: path || '.', kind: kind ?? 'html5', buildable: false, entry: output })
  }
  if (entries.length) kinds.add('html5')
  if (!kinds.size) kinds.add('folder')
  const isStudio = !!selected && selected === currentProject()
  if (!isStudio) for (const project of projects) project.buildable = false
  const kind = isStudio
    ? 'studio'
    : (projects.find((item) => item.path === '.')?.kind ?? [...kinds][0])
  entries.sort(
    (a, b) =>
      entryRank(a.path) - entryRank(b.path) || b.modifiedAt - a.modifiedAt || byName(a.path, b.path)
  )
  return {
    workspace,
    kind,
    kinds: [...kinds],
    isStudio,
    projects,
    entries,
    documents: documents.sort(byName),
    assets: assets.sort(byName),
    truncated
  }
}
