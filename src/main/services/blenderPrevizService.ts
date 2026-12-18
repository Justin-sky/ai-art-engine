/**
 * Blender 版 3D 白模预演：主进程侧执行入口。
 *
 * 流程：探活 addon → 生成 Python 脚本 → `execute_code` 在 Blender 里跑 →
 * 读回 `result.json` → 把 MP4/PNG 落进工程 Cache → 返回相对路径。
 *
 * 与 Three.js 那条路径的关系：两者输入同一份 `DirectorStageState`，输出同一份
 * `OffscreenPrevizShotResult` 形状，所以上游 `film.ts` 完全不需要区分是谁渲的。
 * 选择哪条路由 `filmRenderPrevizEngine` 参数决定，Blender 不可用时自动回退。
 */

import { lstatSync, mkdirSync, readFileSync, rmSync } from 'fs'
import { join, relative as pathRelative } from 'path'
import { randomUUID } from 'crypto'
import {
  directorAspectRatioValue,
  normalizeDirectorAspectRatio,
  resolveCacheOutputRoot
} from '@shared/domain'
import type { FilmShot } from '@shared/graph/film/storyboard'
import {
  blenderPrevizOutputNames,
  buildBlenderPrevizSamples,
  buildBlenderPrevizScript,
  resolveBlenderPrevizShots,
  type BlenderPrevizJob
} from '@shared/blenderPreviz'
import { blenderToolSpec } from '@shared/blenderMcp'
import type { BlenderPrevizRenderInput, BlenderPrevizRenderResult } from '@shared/ipc'
import { probeBlenderAddon, runBlenderTool } from './blenderMcpService'
import { projectService } from './projectService'

/** 每镜渲染超时：Cycles 一镜 4 秒 × 24fps × 64 采样可能要好几分钟 */
const PREVIZ_TIMEOUT_MS = 20 * 60_000

/** Blender 不可用时抛这个错误码，让上层知道可以回退 Three.js */
export const BLENDER_PREVIZ_UNAVAILABLE = 'BLENDER_PREVIZ_UNAVAILABLE'

export interface BlenderPrevizRunOptions {
  /** 渲染引擎；缺省 BLENDER_EEVEE_NEXT（快，适合批量） */
  engine?: BlenderPrevizJob['engine']
  /** 采样数；缺省 32 */
  samples?: number
  /** 帧率；缺省 24 */
  fps?: number
  /** 画面宽；缺省 640 */
  width?: number
}

/** Blender 端返回的清单（脚本写的 result.json） */
interface BlenderPrevizManifest {
  shotId: string
  video: string | null
  keyframe: string | null
}

function toPosix(path: string): string {
  return path.replace(/\\/g, '/')
}

function parseManifest(outDirAbs: string): BlenderPrevizManifest[] {
  const file = join(outDirAbs, 'result.json')
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) return []
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf-8'))
    return Array.isArray(parsed) ? (parsed as BlenderPrevizManifest[]) : []
  } catch {
    return []
  }
}

/** 拒绝向工程外、已有符号链接或目录联接写入。作业目录必须由本次调用创建。 */
function createJobDir(root: string, cacheRoot: string): string {
  const parts = cacheRoot.split('/').filter(Boolean)
  if (parts.some((part) => part.trim() === '..' || part.includes(':'))) {
    throw new Error('BLENDER_PREVIZ_FAILED: invalid cache directory')
  }
  let dir = root
  for (const part of [...parts, 'BlenderPreviz']) {
    dir = join(dir, part)
    if (!lstatSync(dir, { throwIfNoEntry: false })) mkdirSync(dir)
    if (!lstatSync(dir).isDirectory())
      throw new Error('BLENDER_PREVIZ_FAILED: unsafe cache directory')
  }
  const jobDir = join(dir, randomUUID())
  mkdirSync(jobDir)
  return jobDir
}

function verifyArtifact(dir: string, filename: string, reported: string | null): void {
  const file = join(dir, filename)
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (
    typeof reported !== 'string' ||
    toPosix(reported) !== toPosix(file) ||
    !stat?.isFile() ||
    !stat.size
  ) {
    throw new Error('BLENDER_PREVIZ_FAILED: missing or invalid ' + filename)
  }
}

/**
 * 跑一次 Blender 预演。Blender 不可用时抛带 `BLENDER_PREVIZ_UNAVAILABLE` 的错误，
 * 由 `film.ts` 捕获后回退 Three.js —— 预演失败不该阻断出片。
 */
export async function runBlenderPreviz(
  input: BlenderPrevizRenderInput,
  options?: BlenderPrevizRunOptions
): Promise<BlenderPrevizRenderResult> {
  const root = projectService.getRoot()
  if (!root) throw new Error('BLENDER_PREVIZ_UNAVAILABLE: no project open')

  const link = await probeBlenderAddon()
  if (!link.enabled || !link.connected) {
    throw new Error(
      `BLENDER_PREVIZ_UNAVAILABLE: Blender addon not connected (${link.lastError ?? 'enable the MCP addon in Blender first'})`
    )
  }

  const shots = resolveBlenderPrevizShots(
    input.stage,
    (input.shots ?? []) as FilmShot[],
    input.onlyShotIds
  )
  if (!shots.length) return { shots: [], engine: 'blender' }

  const cacheRoot = resolveCacheOutputRoot(projectService.getConfig()?.cacheOutputDir)
  const outDirAbs = createJobDir(root, cacheRoot)
  const jobDirRel = toPosix(pathRelative(root, outDirAbs))

  const ratio = directorAspectRatioValue(
    normalizeDirectorAspectRatio(input.stage.aspectRatio),
    16,
    9
  )
  const width = Math.max(16, 2 * Math.round((options?.width ?? 640) / 2))
  const height = Math.max(16, 2 * Math.round(width / Math.max(0.01, ratio) / 2))

  const job: BlenderPrevizJob = {
    shots,
    width,
    height,
    fps: Math.max(1, Math.round(options?.fps ?? 24)),
    engine: options?.engine ?? 'BLENDER_EEVEE_NEXT',
    samples: Math.max(1, Math.round(options?.samples ?? 32)),
    outDir: toPosix(outDirAbs),
    includeKeyframe: true
  }
  const samples = buildBlenderPrevizSamples(input.stage, shots, job.fps)
  const script = buildBlenderPrevizScript(input.stage, job, samples, job.outDir)

  const spec = blenderToolSpec('execute_blender_code')
  if (!spec) throw new Error('BLENDER_PREVIZ_UNAVAILABLE: execute_blender_code is not registered')
  const outcome = await runBlenderTool(spec, { code: script }, { timeoutMs: PREVIZ_TIMEOUT_MS })
  if (outcome.error) {
    rmSync(outDirAbs, { recursive: true, force: true })
    throw new Error(`BLENDER_PREVIZ_FAILED: ${outcome.error}`)
  }

  const manifest = parseManifest(outDirAbs)
  if (manifest.length !== shots.length) {
    throw new Error('BLENDER_PREVIZ_FAILED: incomplete render manifest')
  }
  const results: BlenderPrevizRenderResult['shots'] = shots.map((shot, index) => {
    const hit = manifest[index]
    if (!hit || hit.shotId !== shot.shotId) {
      throw new Error('BLENDER_PREVIZ_FAILED: mismatched shot')
    }
    const { video, keyframe } = blenderPrevizOutputNames(index)
    verifyArtifact(outDirAbs, video, hit.video)
    verifyArtifact(outDirAbs, keyframe, hit.keyframe)
    return {
      shotId: shot.shotId,
      cameraId: shot.cameraId,
      cameraName: shot.cameraName,
      label: shot.label ?? shot.cameraName,
      videoPath: jobDirRel + '/' + video,
      keyframePath: jobDirRel + '/' + keyframe
    }
  })

  return {
    shots: results,
    engine: 'blender',
    blenderVersion: link.blenderVersion ?? undefined,
    jobDir: jobDirRel
  }
}

/** 供 film.ts 快速判断「要不要试 Blender」：设置开启且 addon 在线 */
export async function blenderPrevizAvailable(): Promise<boolean> {
  const link = await probeBlenderAddon()
  return link.enabled && link.connected
}
