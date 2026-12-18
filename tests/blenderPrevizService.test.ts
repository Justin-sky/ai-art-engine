/**
 * Blender 白模预演主进程服务测试（src/main/services/blenderPrevizService.ts）。
 *
 * 这里只测「拼错就静默失效」的接线：IPC 入参 → 镜头解析 → 脚本下发 → result.json
 * 读回 → 工程相对路径归一。真实 Blender 那一端在 dev 机上是人工跑通的
 * （渲染结果验证过构图 / 运镜 / 坐标轴），单测里不重复拉起 Blender。
 */
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const root = mkdtempSync(join(tmpdir(), 'aiae-previz-'))
let cacheRoot = 'Cache'

vi.mock('../src/main/services/projectService', () => ({
  projectService: {
    getRoot: () => root,
    getConfig: () => ({ cacheOutputDir: cacheRoot })
  }
}))

let blenderOutcome: { result?: unknown; error?: string } = { result: {} }
let captured: { command: string; args: Record<string, unknown> } | null = null
let artifacts: 'valid' | 'missing' | 'outside' | null = null

vi.mock('../src/main/services/blenderMcpService', () => ({
  probeBlenderAddon: async () => ({ enabled: true, connected: true, lastError: null }),
  runBlenderTool: async (
    spec: { command: string },
    args: Record<string, unknown>
  ): Promise<{ result?: unknown; error?: string }> => {
    captured = { command: spec.command, args }
    if (artifacts) {
      const code = String(args.code ?? '')
      const dir = /OUT_DIR\s*=\s*"([^"]+)"/.exec(code)?.[1]
      if (dir) {
        mkdirSync(dir, { recursive: true })
        writeFileSync(
          join(dir, 'result.json'),
          JSON.stringify([
            {
              shotId: 'S01',
              video:
                artifacts === 'outside' ? join(root, 'other.mp4') : join(dir, 'previz-0001.mp4'),
              keyframe: join(dir, 'previz-keyframe-0001.png')
            }
          ])
        )
        if (artifacts !== 'missing') writeFileSync(join(dir, 'previz-0001.mp4'), 'stub')
        writeFileSync(join(dir, 'previz-keyframe-0001.png'), 'stub')
      }
    }
    return blenderOutcome
  }
}))

const { runBlenderPreviz, BLENDER_PREVIZ_UNAVAILABLE } =
  await import('../src/main/services/blenderPrevizService')
import type { DirectorStageState } from '../src/shared/domain'

function stage(): DirectorStageState {
  return {
    transformMode: 'translate',
    aspectRatio: '16:9',
    cameras: [
      {
        id: 'cam1',
        name: 'Cam A',
        visible: true,
        viewer: {
          position: { x: 0, y: 2, z: 8 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
          target: { x: 0, y: 1, z: 0 },
          fov: 50
        }
      }
    ],
    objects: []
  }
}

afterEach(() => {
  captured = null
  artifacts = null
  cacheRoot = 'Cache'
  blenderOutcome = { result: {} }
})

describe('runBlenderPreviz', () => {
  it('rejects when no project is open', async () => {
    const { projectService } = await import('../src/main/services/projectService')
    const spy = vi.spyOn(projectService, 'getRoot').mockReturnValue('')
    await expect(runBlenderPreviz({ stage: stage() })).rejects.toThrow(BLENDER_PREVIZ_UNAVAILABLE)
    spy.mockRestore()
  })

  it('dispatches execute_blender_code and maps result.json to project-relative paths', async () => {
    // addon 在脚本执行期间才落 result.json，所以由 mock 在「执行」时模拟产物
    artifacts = 'valid'
    const out = await runBlenderPreviz({ stage: stage() })
    // 工具名 execute_blender_code 对应 addon 的 execute_code 命令
    expect(captured?.command).toBe('execute_code')
    expect(typeof captured?.args.code).toBe('string')
    expect(out.shots).toHaveLength(1)
    expect(out.shots[0].shotId).toBe('S01')
    expect(out.shots[0].videoPath).toMatch(/^Cache\/BlenderPreviz\/.+\.mp4$/)
    expect(out.shots[0].keyframePath).toMatch(/^Cache\/BlenderPreviz\/.+\.png$/)
    expect(out.engine).toBe('blender')
  })

  it('uses the configured cache path and the expected files in the job directory', async () => {
    cacheRoot = 'Media/Temp'
    artifacts = 'valid'
    const out = await runBlenderPreviz({ stage: stage() })
    expect(out.jobDir).toMatch(/^Media\/Temp\/BlenderPreviz\//)
    expect(out.shots[0].videoPath).toBe(out.jobDir + '/previz-0001.mp4')
    expect(out.shots[0].keyframePath).toBe(out.jobDir + '/previz-keyframe-0001.png')
  })

  it('refuses to dispatch a job outside the project', async () => {
    cacheRoot = '../other'
    await expect(runBlenderPreviz({ stage: stage() })).rejects.toThrow(/invalid cache directory/)
    expect(captured).toBeNull()
  })

  it('allows fallback when the addon reports success without a manifest', async () => {
    await expect(runBlenderPreviz({ stage: stage() })).rejects.toThrow(/incomplete render manifest/)
  })

  it.each(['missing', 'outside'] as const)('rejects %s video output', async (mode) => {
    artifacts = mode
    await expect(runBlenderPreviz({ stage: stage() })).rejects.toThrow(
      /missing or invalid previz-0001.mp4/
    )
  })

  it('surfaces a Blender failure with the BLENDER_PREVIZ_FAILED prefix', async () => {
    blenderOutcome = { error: 'Blender 主线程忙' }
    await expect(runBlenderPreviz({ stage: stage() })).rejects.toThrow(/BLENDER_PREVIZ_FAILED/)
  })

  it('returns no shots when the stage has no visible camera', async () => {
    const s = stage()
    s.cameras = []
    const out = await runBlenderPreviz({ stage: s })
    expect(out.shots).toEqual([])
  })
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})
