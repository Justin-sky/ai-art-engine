/**
 * 可玩 HTML：工程构建（cook）服务。
 *
 * 游戏**生成**已改由 AI 对话面板驱动（MCP `gameplay_*` 工具 + 内置技能 `gameplay-proc-assets`）：
 * agent 写 `src/**`，宿主只负责 `npm install` + `node build.mjs` 并把结果内联成单文件。
 * 这里因此只剩两件事：构建内联，以及脚手架落盘后的文件清单（供工具回给 agent）。
 *
 * 兼容层：旧工程里的 `asset.gamePlay` 节点仍走同一套构建（IPC `gameplay:build`）。
 */
import { existsSync, lstatSync, readdirSync, realpathSync, writeFileSync, readFileSync } from 'fs'
import { dirname, extname, join, posix, relative as pathRelative } from 'path'
import { createRequire } from 'node:module'
import { spawn } from 'child_process'
import type { BuildGamePlayProjectInput, BuildGamePlayProjectResult } from '@shared/ipc'
import { resolveGamePlayProjectRelativeDir } from '@shared/gamePlayJob'
import { projectService } from './projectService'
import {
  MAX_GAME_HTML,
  checkedBytes,
  migrateLegacyGameProject,
  regularFile,
  safeDirectory
} from './gameProjectStorage'

function toPosix(path: string): string {
  return path.replace(/\\/g, '/')
}

export function gamePlayBuildError(code: string): string {
  return `GRAPH_GAMEPLAY_${code}`
}

/** Compile an immutable candidate in memory. No package scripts, package
 * installation, workspace node_modules, tsconfig or filesystem import fallback. */
export async function buildGameCandidateHtml(files: Map<string, Buffer>, allowThree: boolean) {
  const template = files.get('index.template.html')?.toString()
  if (!template?.includes('/*APP_JS*/') || !files.has('src/main.js'))
    throw new Error(gamePlayBuildError('BAD_PROJECT'))
  const { app } = await import('electron')
  const appRoot = app.getAppPath()
  // Electron can read Three from ASAR, but esbuild spawns a native executable.
  // Resolve its JS and native package together under app.asar.unpacked.
  const packaged = appRoot.endsWith('.asar')
  const host = createRequire(join(appRoot, 'package.json'))
  const compiler: typeof import('esbuild') = packaged
    ? createRequire(join(appRoot + '.unpacked', 'package.json'))('esbuild')
    : await import('esbuild')
  const result = await compiler.build({
    entryPoints: ['src/main.js'],
    bundle: true,
    write: false,
    format: 'iife',
    minify: true,
    target: 'es2020',
    legalComments: 'none',
    logLevel: 'silent',
    logLimit: 4,
    tsconfigRaw: {},
    plugins: [
      {
        name: 'game-sources',
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            if (args.kind === 'entry-point') return { path: 'src/main.js', namespace: 'game' }
            if (args.path === 'three' && allowThree)
              return { path: 'three.module.js', namespace: 'three' }
            if (args.namespace === 'three' && args.path === './three.core.js')
              return { path: 'three.core.js', namespace: 'three' }
            if (args.namespace === 'game' && /^\.{1,2}\//.test(args.path)) {
              const path = posix.join(posix.dirname(args.importer), args.path)
              if (/^(?:src|assets)\//.test(path)) {
                for (const ext of ['', '.js', '.ts', '.json', '/index.js']) {
                  if (files.has(path + ext)) return { path: path + ext, namespace: 'game' }
                }
              }
            }
            return { errors: [{ text: 'GAME_CANDIDATE_IMPORT: ' + args.path.slice(0, 160) }] }
          })
          build.onLoad({ filter: /.*/, namespace: 'three' }, ({ path }) => ({
            contents: readFileSync(join(dirname(host.resolve('three')), path)),
            loader: 'js'
          }))
          build.onLoad({ filter: /.*/, namespace: 'game' }, ({ path }) => {
            const ext = extname(path).slice(1).toLowerCase()
            const loader =
              ext === 'json' || ext === 'ts' || ext === 'tsx' || ext === 'jsx'
                ? ext
                : /^(?:mjs|js|cjs)$/.test(ext)
                  ? 'js'
                  : 'dataurl'
            return { contents: files.get(path)!, loader }
          })
        }
      }
    ]
  })
  const html = template.replace('/*APP_JS*/', () =>
    result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
  )
  if (Buffer.byteLength(html) > MAX_GAME_HTML) throw new Error(gamePlayBuildError('HTML_TOO_LARGE'))
  return html
}

function runCommand(
  command: string,
  args: string[],
  cwd: string,
  onLog?: (line: string) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      shell: true,
      env: { ...process.env, npm_config_fund: 'false', CI: '1' }
    })
    const fail = (err: Error): void => reject(err)
    child.stdout?.on('data', (buf: Buffer) => {
      const text = buf.toString('utf8')
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) onLog?.(line.trim())
      }
    })
    child.stderr?.on('data', (buf: Buffer) => {
      const text = buf.toString('utf8')
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) onLog?.(line.trim())
      }
    })
    child.on('error', fail)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${command} ${args.join(' ')} exited ${code}`))
    })
  })
}

/** Only package regular files underneath dist, including when an imported project has junctions. */
function inlineAsset(distDir: string, ref: string): string | undefined {
  if (/^(?:https?:|data:|\/\/)/i.test(ref)) return
  const parts = ref.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\//, '').split('/')
  if (parts.some((part) => !part || part === '..' || part === '.' || part.includes(':')))
    throw new Error(gamePlayBuildError('BAD_PROJECT'))
  if (!existsSync(join(distDir, ...parts))) return
  const name = parts.pop()!
  const base = parts.length ? safeDirectory(distDir, parts.join('/')) : distDir
  return checkedBytes(join(base, name), MAX_GAME_HTML).toString()
}

/**
 * 将 dist/index.html 中相对 script/link 内联为单文件（esbuild 已注入时多为 no-op）。
 */
export function inlineDistToSingleHtml(distDir: string): string {
  if (!existsSync(join(distDir, 'index.html'))) throw new Error(gamePlayBuildError('BUILD_NO_DIST'))
  // Direct callers may pass an 8.3 Windows temp path. The job runner has
  // already verified that dist is a real directory within the game.
  if (!lstatSync(distDir).isDirectory()) throw new Error(gamePlayBuildError('BAD_PROJECT'))
  distDir = realpathSync.native(distDir)
  const indexAbs = join(distDir, 'index.html')
  let html = checkedBytes(indexAbs, MAX_GAME_HTML).toString()

  html = html.replace(
    /<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
    (full, pre: string, src: string, post: string) => {
      const js = inlineAsset(distDir, src)
      if (js === undefined) return full
      const type = /\btype=["']module["']/i.test(`${pre} ${post}`) ? ' type="module"' : ''
      return `<script${type}>\n${js}\n</script>`
    }
  )

  html = html.replace(
    /<link\b([^>]*\brel=["']stylesheet["'][^>]*)\bhref=["']([^"']+)["']([^>]*)>/gi,
    (full, _pre: string, href: string) => {
      const css = inlineAsset(distDir, href)
      if (css === undefined) return full
      return `<style>\n${css}\n</style>`
    }
  )

  return html
}

export async function buildGamePlayProject(
  input: BuildGamePlayProjectInput & {
    /** 逐行回调：对话路径的作业服务用它做实时日志（IPC 调用方不传） */ // cjk-ok（JSDoc 注释：cjk 门禁的正则态误判，非 UI 文案）
    onLog?: (line: string) => void
  },
  // Only the host job runner may request an unpublished build. The legacy
  // renderer IPC uses the single-argument form and still writes single.html.
  stageOnly = false
): Promise<BuildGamePlayProjectResult> {
  const root = projectService.getRoot()
  let rel = String(input.projectRelativeDir ?? '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
  if (!rel || rel.includes('..')) throw new Error(gamePlayBuildError('BAD_PROJECT'))
  let projectAbs: string
  try {
    // Old graph nodes can still point at a pre-migration cache path.
    const managed = resolveGamePlayProjectRelativeDir(rel)
    if (managed) rel = migrateLegacyGameProject(root, managed)
    projectAbs = safeDirectory(realpathSync.native(root), rel)
    if (
      !regularFile(join(projectAbs, 'package.json')) ||
      !regularFile(join(projectAbs, 'build.mjs'))
    )
      throw new Error(gamePlayBuildError('BAD_PROJECT'))
    for (const dir of ['dist', 'node_modules']) {
      if (lstatSync(join(projectAbs, dir), { throwIfNoEntry: false }))
        safeDirectory(projectAbs, dir)
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('GRAPH_GAMEPLAY_')) throw error
    throw new Error(gamePlayBuildError('BAD_PROJECT'), { cause: error })
  }
  const verifyRoot = () => {
    if (
      !projectService.isOpen() ||
      projectService.getRoot() !== root ||
      safeDirectory(realpathSync.native(root), rel) !== projectAbs
    )
      throw new Error(gamePlayBuildError('PROJECT_CHANGED'))
  }

  const logs: string[] = []
  const onLog = (line: string): void => {
    logs.push(line)
    input.onLog?.(line)
  }

  onLog('npm install…')
  await runCommand('npm', ['install', '--no-audit', '--no-fund'], projectAbs, onLog)
  verifyRoot()
  onLog('node build.mjs…')
  await runCommand('npm', ['run', 'build'], projectAbs, onLog)
  verifyRoot()

  if (!existsSync(join(projectAbs, 'dist'))) throw new Error(gamePlayBuildError('BUILD_NO_DIST'))
  const distDir = safeDirectory(projectAbs, 'dist')
  const html = inlineDistToSingleHtml(distDir)
  const bytes = Buffer.byteLength(html, 'utf8')
  if (bytes > MAX_GAME_HTML) {
    throw new Error(gamePlayBuildError('HTML_TOO_LARGE'))
  }

  const outRel = `${rel}/dist/single.html`
  if (!stageOnly) {
    const outAbs = join(distDir, 'single.html')
    regularFile(outAbs)
    writeFileSync(outAbs, html, 'utf8')
  }

  return {
    html,
    buildHtmlRelativePath: outRel,
    bytes,
    logs: logs.slice(-80)
  }
}

/** Keep an existing project's dependency and generated trees out of the Agent response. */
export function listScaffoldFiles(projectAbs: string): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      if (name.isDirectory() && ['node_modules', 'dist', '.git'].includes(name.name)) continue
      const abs = join(dir, name.name)
      if (name.isDirectory()) walk(abs)
      else out.push(toPosix(pathRelative(projectAbs, abs)))
    }
  }
  if (existsSync(projectAbs)) walk(projectAbs)
  return out.sort()
}
