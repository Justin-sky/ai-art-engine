import { constants } from 'node:fs'
import { access, lstat, readFile, readdir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, delimiter, extname, isAbsolute, join, parse, relative, sep } from 'node:path'
import { gameNativeActions, type GameNativeEngine, type GameNativeTarget } from '@shared/gameNative'

export interface NativeProject {
  workspace: string
  dir: string
  engine: GameNativeEngine
  entry: string
  version?: string
  presets: Map<string, string>
}

function localAbsolute(path: string) {
  return typeof path === 'string' && isAbsolute(path) && (!win || /^[a-z]:[\\/]/i.test(path))
}

export function inFolder(root: string, file: string): boolean {
  const path = relative(root, file)
  return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path)
}

/** Reject aliases on every component, including paths obtained from compiler diagnostics. */
export async function nativePath(root: string, path: string, folder = false): Promise<string> {
  let current = root
  if (typeof path !== 'string' || path.length > 4096) throw Error('NATIVE_PROJECT')
  const parts = path.split('/')
  for (const [i, part] of parts.entries()) {
    if (!part || /[\\:\x00-\x1f]|[. ]$/.test(part)) throw Error('NATIVE_PROJECT')
    current = join(current, part)
    const stat = await lstat(current)
    if (folder || i + 1 < parts.length ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)
      throw Error('NATIVE_PROJECT')
  }
  if (!inFolder(root, current) || relative(current, await realpath(current)))
    throw Error('NATIVE_PROJECT')
  return current
}

async function metadata(dir: string, path: string): Promise<string> {
  const file = await nativePath(dir, path)
  if ((await lstat(file)).size > 1024 * 1024) throw Error('NATIVE_PROJECT')
  return readFile(file, 'utf8')
}

function exportPresets(source: string) {
  const presets = new Map<string, string>()
  for (const section of source.split(/^\[preset\.\d+\]\s*$/m).slice(1, 65)) {
    const data = section.split(/^\[/m, 1)[0]
    const name = /^name="([^"\r\n]{1,128})"/m.exec(data)?.[1]
    const file = /^export_path="([^"\r\n]+)"/m.exec(data)?.[1] || ''
    const extension = extname(file)
    if (name && !name.startsWith('-') && /^\.[A-Za-z0-9_]{1,12}$/.test(extension)) {
      // Reuse the extension only. Never export to the project's saved output path.
      presets.set(name, 'game' + extension)
    }
  }
  return presets
}

export async function nativeProject(input: GameNativeTarget): Promise<NativeProject> {
  if (!input || !localAbsolute(input.workspace) || !Object.hasOwn(gameNativeActions, input.engine))
    throw Error('NATIVE_PROJECT')
  const workspace = await realpath(input.workspace)
  if (
    !localAbsolute(workspace) ||
    workspace === parse(workspace).root ||
    !(await lstat(workspace)).isDirectory()
  )
    throw Error('NATIVE_PROJECT')
  const dir = input.path === '.' ? workspace : await nativePath(workspace, input.path, true)
  const info: NativeProject = {
    workspace,
    dir,
    engine: input.engine,
    entry: dir,
    presets: new Map()
  }
  switch (input.engine) {
    case 'unity': {
      await nativePath(dir, 'Assets', true)
      const config = await metadata(dir, 'ProjectSettings/ProjectVersion.txt')
      info.version = /^m_EditorVersion:\s*([0-9][\w.-]{1,63})\s*$/m.exec(config)?.[1]
      if (!info.version) throw Error('NATIVE_PROJECT')
      break
    }
    case 'godot': {
      const config = await metadata(dir, 'project.godot')
      if (!/^config_version\s*=\s*5\s*$/m.test(config)) throw Error('NATIVE_VERSION')
      info.version = /^config\/features=.*?"(\d+\.\d+)"/m.exec(config)?.[1]
      info.presets = exportPresets(await metadata(dir, 'export_presets.cfg').catch(() => ''))
      break
    }
    case 'unreal': {
      const candidates = (await readdir(dir)).filter((name) => /\.uproject$/i.test(name))
      if (candidates.length !== 1) throw Error('NATIVE_PROJECT')
      info.entry = await nativePath(dir, candidates[0])
      const config = JSON.parse(await metadata(dir, candidates[0]))
      const version = config?.EngineAssociation
      if (typeof version === 'string' && /^\d+\.\d+$/.test(version)) info.version = version
      break
    }
    case 'cocos': {
      await nativePath(dir, 'assets', true)
      const pkg = JSON.parse(await metadata(dir, 'package.json').catch(() => '{}'))
      if (
        typeof pkg?.creator?.version !== 'string' ||
        !/^3\.\d+\.\d+[\w.-]*$/.test(pkg.creator.version)
      )
        throw Error('NATIVE_VERSION')
      info.version = pkg.creator.version
      break
    }
    default:
      throw Error('NATIVE_PROJECT')
  }
  return info
}

const win = process.platform === 'win32'
const mac = process.platform === 'darwin'

/** Unity Package Manager and the toolchain expect a full Windows user profile. */
export function nativeEnvironment(project: NativeProject) {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^(?:ELECTRON_RUN_AS_NODE|NODE_OPTIONS)$|(?:_TOKEN|_SECRET|_API_KEY|_PASSWORD)$/i.test(key))
      delete env[key]
  }
  if (win && project.engine === 'unity') {
    if (!env.ALLUSERSPROFILE && env.ProgramData) env.ALLUSERSPROFILE = env.ProgramData
    if (env.USERPROFILE) {
      env.HOME ||= env.USERPROFILE
      env.PUBLIC ||= join(env.USERPROFILE, '..', 'Public')
    }
  }
  return env
}

const editorNames = {
  unity: ['Unity'],
  godot: ['godot4', 'godot', 'Godot'],
  unreal: win ? ['UnrealEditor-Cmd', 'UE4Editor-Cmd'] : ['UnrealEditor', 'UE4Editor'],
  cocos: ['CocosCreator']
}
const editorVariables = {
  unity: 'UNITY_EDITOR',
  godot: 'GODOT_EDITOR',
  unreal: 'UNREAL_EDITOR',
  cocos: 'COCOS_CREATOR'
}

function candidates({ engine, version }: NativeProject) {
  const paths: string[] = []
  const envPath = process.env[editorVariables[engine]]
  if (envPath) paths.push(envPath)
  const programs = process.env.ProgramFiles || 'C:\\Program Files'
  if (engine === 'unity' && version) {
    paths.push(
      win
        ? join(programs, 'Unity/Hub/Editor', version, 'Editor/Unity.exe')
        : mac
          ? join('/Applications/Unity/Hub/Editor', version, 'Unity.app/Contents/MacOS/Unity')
          : join(homedir(), 'Unity/Hub/Editor', version, 'Editor/Unity')
    )
  } else if (engine === 'godot' && mac) {
    paths.push('/Applications/Godot.app/Contents/MacOS/Godot')
  } else if (engine === 'unreal' && version && (win || mac)) {
    const name = version.startsWith('4.') ? 'UE4Editor' : 'UnrealEditor'
    const bin = join(
      win ? join(programs, 'Epic Games') : '/Users/Shared/Epic Games',
      'UE_' + version,
      'Engine/Binaries'
    )
    paths.push(
      win
        ? join(bin, 'Win64', name + '-Cmd.exe')
        : join(bin, 'Mac', name + '.app/Contents/MacOS', name)
    )
  } else if (engine === 'cocos' && version) {
    if (win)
      paths.push(
        join(programs, 'CocosDashboard/resources/.editors/Creator', version, 'CocosCreator.exe')
      )
    if (mac)
      paths.push(
        join(
          '/Applications/CocosCreator/Creator',
          version,
          'CocosCreator.app/Contents/MacOS/CocosCreator'
        )
      )
  }
  for (const item of (process.env.PATH || '').split(delimiter)) {
    const dir = item.replace(/^"|"$/g, '')
    if (!isAbsolute(dir)) continue
    for (const name of editorNames[engine]) paths.push(join(dir, name + (win ? '.exe' : '')))
  }
  return [...new Set(paths)]
}

export async function nativeEditor(project: NativeProject, file: string) {
  if (!localAbsolute(file) || inFolder(project.workspace, file)) return
  if (mac && file.endsWith('.app')) file = join(file, 'Contents/MacOS', basename(file, '.app'))
  const executable = await realpath(file).catch(() => undefined)
  if (!executable || !localAbsolute(executable) || inFolder(project.workspace, executable)) return
  const name = basename(executable, win ? extname(executable) : '')
  if (win && !/\.exe$/i.test(executable)) return
  const expected =
    editorNames[project.engine].some((value) => name.toLowerCase() === value.toLowerCase()) ||
    (project.engine === 'godot' && /^godot(?:[_-]v?)?4[\w.-]*$/i.test(name))
  if (!expected || !(await lstat(executable)).isFile()) return
  if (project.engine === 'unity') {
    const installed = /[\\/]([0-9]+\.\d+\.\d+[abfp]\d+\w*)[\\/](?:Editor|Unity\.app)[\\/]/i.exec(
      executable
    )?.[1]
    if (installed && installed !== project.version) return
  }
  await access(executable, constants.X_OK)
  return executable
}

export async function detectNativeEditor(project: NativeProject) {
  for (const path of candidates(project)) {
    const editor = await nativeEditor(project, path).catch(() => undefined)
    if (editor) return editor
  }
  return undefined
}
