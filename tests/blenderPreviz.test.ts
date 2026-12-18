/**
 * Blender 白模预演脚本生成器测试（src/shared/blenderPreviz.ts）。
 *
 * 只测「猜错就会静默产出坏视频」的地方：
 * - 镜头解析（切镜轨 vs 按机位生成、onlyShotIds 过滤、镜头 id 大小写）
 * - 采样与 Three.js 那条路径同构（插值口径不一致会让两边构图对不上）
 * - Python 字面量序列化（对象名带引号/反斜杠不能破坏脚本）
 * - 渲染清单（result.json）里的镜头 id 必须与请求一一对应
 */
import { describe, expect, it } from 'vitest'
import {
  buildBlenderPrevizSamples,
  buildBlenderPrevizScript,
  resolveBlenderPrevizShots,
  type BlenderPrevizJob
} from '../src/shared/blenderPreviz'
import type { DirectorStageState, DirectorAnimTrack } from '../src/shared/domain'

function stageOf(overrides: Partial<DirectorStageState> = {}): DirectorStageState {
  return {
    transformMode: 'translate',
    cameras: [
      {
        id: 'cam-a',
        name: 'A',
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
    objects: [
      {
        id: 'hero',
        name: 'Hero',
        kind: 'character',
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 }
      }
    ],
    ...overrides
  }
}

function jobOf(overrides: Partial<BlenderPrevizJob> = {}): BlenderPrevizJob {
  return {
    shots: [],
    width: 640,
    height: 360,
    fps: 24,
    engine: 'BLENDER_EEVEE_NEXT',
    samples: 32,
    outDir: 'C:/proj/Cache/BlenderPreviz/x',
    includeKeyframe: true,
    ...overrides
  }
}

describe('resolveBlenderPrevizShots', () => {
  it('no cameras yields no shots', () => {
    expect(resolveBlenderPrevizShots(stageOf({ cameras: [] }), [])).toEqual([])
  })

  it('generates one shot per visible camera when there is no cut track', () => {
    const stage = stageOf({
      cameras: [
        { id: 'c1', name: 'One', visible: true, viewer: stageOf().cameras![0].viewer },
        { id: 'c2', name: 'Two', visible: true, viewer: stageOf().cameras![0].viewer }
      ]
    })
    const shots = resolveBlenderPrevizShots(stage, [])
    expect(shots.map((s) => s.shotId)).toEqual(['S01', 'S02'])
    expect(shots[0].cameraName).toBe('One')
  })

  it('skips hidden cameras', () => {
    const stage = stageOf({
      cameras: [
        { id: 'c1', name: 'One', visible: true, viewer: stageOf().cameras![0].viewer },
        { id: 'c2', name: 'Two', visible: false, viewer: stageOf().cameras![0].viewer }
      ]
    })
    expect(resolveBlenderPrevizShots(stage, []).map((s) => s.shotId)).toEqual(['S01'])
  })

  it('follows the camera-cut track and maps storyboard ids by index', () => {
    const cutTrack: DirectorAnimTrack = {
      id: 't',
      name: 'cuts',
      targetKind: 'camera',
      targetId: '',
      start: 0,
      end: 10,
      path: null,
      keyframes: [],
      cameraCut: true,
      cameraSegments: [
        { id: 'cut-1', cameraId: 'cam-a', start: 0, end: 5 },
        { id: 'cut-2', cameraId: 'cam-a', start: 5, end: 10 }
      ]
    }
    const stage = stageOf({ animation: { duration: 10, loop: false, tracks: [cutTrack] } })
    const shots = resolveBlenderPrevizShots(stage, [
      { id: 'S1', title: 'wide', durationSec: 5 } as never,
      { id: 'S2', title: 'close', durationSec: 5 } as never
    ])
    expect(shots.map((s) => s.shotId)).toEqual(['S1', 'S2'])
    expect(shots[0].label).toBe('wide')
    expect(shots[1].startSec).toBe(5)
  })

  it('filters onlyShotIds case-insensitively', () => {
    const stage = stageOf({
      animation: {
        duration: 10,
        loop: false,
        tracks: [
          {
            id: 't',
            name: 'cuts',
            targetKind: 'camera',
            targetId: '',
            start: 0,
            end: 10,
            path: null,
            keyframes: [],
            cameraCut: true,
            cameraSegments: [
              { id: 'cut-1', cameraId: 'cam-a', start: 0, end: 5 },
              { id: 'cut-2', cameraId: 'cam-a', start: 5, end: 10 }
            ]
          } as DirectorAnimTrack
        ]
      }
    })
    // 过滤键用分镜 id（S1/S2）；没有分镜表时只能靠生成 id（S01/S02）
    const shots = resolveBlenderPrevizShots(
      stage,
      [
        { id: 'S1', title: 'a', durationSec: 5 } as never,
        { id: 'S2', title: 'b', durationSec: 5 } as never
      ],
      ['s2']
    )
    expect(shots.map((s) => s.shotId)).toEqual(['S2'])
  })
})

describe('sampling', () => {
  it('samples both ends of the interval inclusively', () => {
    const stage = stageOf()
    // 没有切镜轨也没有镜头时长时，单镜默认 4 秒；fps=2 → 8 帧
    const shots = resolveBlenderPrevizShots(stage, [])
    expect(shots[0].endSec - shots[0].startSec).toBeCloseTo(4, 5)
    const samples = buildBlenderPrevizSamples(stage, shots, 2)
    expect(samples).toHaveLength(1)
    expect(samples[0].frames).toHaveLength(8)
    expect(samples[0].frames[0].timeSec).toBeCloseTo(shots[0].startSec, 5)
    expect(samples[0].frames[7].timeSec).toBeCloseTo(shots[0].endSec, 5)
  })

  it('interpolates camera keyframes like the Three.js path (easeIn easing)', () => {
    const camTrack: DirectorAnimTrack = {
      id: 't',
      name: 'cam',
      targetKind: 'camera',
      targetId: 'cam-a',
      start: 0,
      end: 1,
      path: null,
      keyframes: [
        {
          id: 'first',
          time: 0,
          position: { x: 0, y: 2, z: 8 },
          rotation: { x: 0, y: 0, z: 0 },
          fov: 50,
          easing: 'easeIn'
        },
        {
          id: 'last',
          time: 1,
          position: { x: 10, y: 2, z: 8 },
          rotation: { x: 0, y: 0, z: 0 },
          fov: 30,
          easing: 'easeIn'
        }
      ]
    }
    const stage = stageOf({ animation: { duration: 1, loop: false, tracks: [camTrack] } })
    const shots = resolveBlenderPrevizShots(stage, [])
    const samples = buildBlenderPrevizSamples(stage, shots, 3)
    // 三帧：t=0 / 0.5 / 1；easeIn(0.5) = 0.25 → x = 2.5, fov = 45
    const mid = samples[0].frames[1]
    expect(mid.camera.position.x).toBeCloseTo(2.5, 5)
    expect(mid.camera.fov).toBeCloseTo(45, 5)
  })
})

describe('buildBlenderPrevizScript', () => {
  const stage = stageOf()
  const shots = resolveBlenderPrevizShots(stage, [])
  const samples = buildBlenderPrevizSamples(stage, shots, 2)
  const job = jobOf({ shots })

  it('emits a runnable script with the expected knobs', () => {
    const script = buildBlenderPrevizScript(stage, job, samples, job.outDir)
    expect(script).toContain('bpy')
    // 引擎名按候选表在 Blender 里运行时解析（4.2 与 5.x 枚举名不同）
    expect(script).toContain('ENGINE_CANDIDATES = ["BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"]')
    expect(script).toContain('def resolve_engine(scene):')
    expect(script).toContain('WIDTH = 640')
    expect(script).toContain('HEIGHT = 360')
    expect(script).toContain('FPS = 24')
    expect(script).toContain('INCLUDE_KEYFRAME = True')
    // 产物落盘 + stdout 双通道，addon 方言不一致时至少有一条能用
    expect(script).toContain("os.path.join(OUT_DIR, 'result.json')")
    expect(script).toContain('AIAE_PREVIZ_RESULT')
  })

  it('renders only the new scene and cleans up by reference even on failure', () => {
    const script = buildBlenderPrevizScript(stage, job, samples, job.outDir)
    expect(script).toContain("scene = bpy.data.scenes.new('AIAE_PREVIZ')")
    expect(script).toContain("world = new_data(bpy.data.worlds, 'AIAE_WORLD')")
    expect(script).toContain('bpy.ops.render.render(scene=scene.name, animation=True)')
    expect(script).toContain('bpy.ops.render.render(scene=scene.name, write_still=True)')
    expect(script).toMatch(
      /finally:\s+if window and window.scene == scene:\s+window.scene = previous_scene\s+cleanup\(scene\)/
    )
    expect(script).toContain('bpy.data.scenes.remove(scene)')
    expect(script).toContain('bpy.data.objects.remove(obj, do_unlink=False)')
    expect(script).not.toMatch(
      /bpy\.data\.collections|bpy\.context\.(scene|active_object)|bpy\.ops\.(mesh|object)|do_unlink=True/
    )
  })

  it('serializes missing parents and disabled keyframes as Python literals', () => {
    const script = buildBlenderPrevizScript(
      stage,
      { ...job, includeKeyframe: false },
      samples,
      job.outDir
    )
    expect(script).toContain('"parentId": None')
    expect(script).toContain('INCLUDE_KEYFRAME = False')
  })

  it('keeps untrusted shot IDs out of filenames even when sanitized names would collide', () => {
    const tricky = ['../A:B', '../A/B'].map((shotId) => ({ ...shots[0], shotId }))
    const script = buildBlenderPrevizScript(
      stage,
      { ...job, shots: tricky },
      buildBlenderPrevizSamples(stage, tricky, 2),
      job.outDir
    )
    expect(script).toContain('"shotId": "../A:B"')
    expect(script).toContain('"shotId": "../A/B"')
    expect(script).toContain('"video": "previz-0001.mp4"')
    expect(script).toContain('"video": "previz-0002.mp4"')
    expect(script).toContain('"keyframe": "previz-keyframe-0002.png"')
    expect(script).toContain("os.path.join(OUT_DIR, shot['video'])")
    expect(script).toContain("os.path.join(OUT_DIR, shot['keyframe'])")
  })

  it('escapes quotes and backslashes in user data', () => {
    const tricky = stageOf({
      objects: [
        {
          id: 'o"1',
          name: 'Hero "A" \\ path',
          kind: 'primitive',
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 }
        }
      ]
    })
    const shots2 = resolveBlenderPrevizShots(tricky, [])
    const script = buildBlenderPrevizScript(
      tricky,
      jobOf({ shots: shots2 }),
      buildBlenderPrevizSamples(tricky, shots2, 2),
      'C:/out'
    )
    // JSON 序列化后引号转义，脚本里不应出现裸的 '"' 破坏字符串
    expect(script).toContain('Hero \\"A\\" \\\\ path')
  })

  it('renders the manifest per requested shot id', () => {
    const script = buildBlenderPrevizScript(stage, job, samples, job.outDir)
    // SHOTS 由 pyLiteral 序列化为 Python dict 字面量（键为双引号 JSON 字符串）
    expect(script).toContain('"shotId": "S01"')
  })
})
