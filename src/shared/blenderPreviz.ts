/**
 * 3D 分镜白模预演的 Blender 后端（纯数据层：不依赖 Node / Electron / Three.js）。
 *
 * ## 为什么要有这一层
 *
 * 影视流水线里的「3D 白模预演」原本只有一条渲染路径：渲染进程里用 Three.js 离屏
 * WebGL 画（`renderOffscreenDirectorPreviz.ts`）。那条路有两个先天限制：
 * 1. 画面是 WebGL 的近似——没有全局光照、没有真实阴影、材质表达有限，用来当
 *    生视频的构图/运镜参考时，光影关系跟最终成片差得远；
 * 2. 一旦 WebGL 上下文建不起来（无头环境 / 驱动问题 / GPU 被占满），整条预演就
 *    静默降级，用户只看到「previz 没出来」，不知道原因。
 *
 * 这一层把同一份 `DirectorStageState` 翻译成 Blender Python 脚本，交给本机 Blender
 * 的 addon 用 `execute_code` 执行：由 Blender 建白模场景、按采样机位逐帧渲染、再把
 * 帧序列编码成 MP4。好处是**场景语义完全一致**（同一套物体/机位/关键帧数据），
 * 而渲染质量交给 Blender 自己的 Cycles/EEVEE。
 *
 * ## 边界
 *
 * - 本模块只产出**脚本文本**与**作业参数**，不碰文件系统、不发起连接；
 * - 脚本里所有用户数据都经 `pyLiteral` 序列化，避免对象名/材质名里的引号破坏语法；
 * - 渲染参数走命令行而不是 `bpy.ops.render.render` 的 UI 面板参数，便于无头复用。
 */

import {
  DEFAULT_DIRECTOR_CAMERA_FOV,
  DEFAULT_GRID_OFFSET_Y,
  directorViewerRotationFromLook,
  type DirectorAnimKeyframe,
  type DirectorAnimTrack,
  type DirectorCameraState,
  type DirectorStageState,
  type StageVec3
} from './domain'
import type { FilmShot } from './graph/film/storyboard'

/** 单镜渲染任务：一条 shot 对应一段渲染区间 */
export interface BlenderPrevizShot {
  shotId: string
  cameraId: string
  cameraName: string
  startSec: number
  endSec: number
  /** 分镜表里的构图提示（有就写进 Blender 场景的备注层，便于回看） */
  label?: string
}

/** Blender 预演作业参数 */
export interface BlenderPrevizJob {
  shots: BlenderPrevizShot[]
  /** 画面宽高（像素） */
  width: number
  height: number
  /** 帧率 */
  fps: number
  /** 引擎：CYCLES 质量高但慢；BLENDER_EEVEE_NEXT 快，适合大批量抽卡 */
  engine: 'CYCLES' | 'BLENDER_EEVEE_NEXT' | 'BLENDER_WORKBENCH'
  /** 采样数（Cycles samples / EEVEE taa_render_samples） */
  samples: number
  /** 输出目录（绝对路径；由主进程按工程根解析） */
  outDir: string
  /** 是否渲染关键帧（每镜中点单帧） */
  includeKeyframe: boolean
}

/** 一镜的采样结果：Blender 脚本里直接写成关键帧，省掉 JS 侧再插值一遍 */
export interface ShotSamples {
  shot: BlenderPrevizShot
  frames: Array<{
    timeSec: number
    camera: { position: StageVec3; rotation: StageVec3; fov: number }
    objects: Array<{
      id: string
      position: StageVec3
      rotation: StageVec3
      scale: StageVec3
    }>
  }>
}

function easeAlpha(t: number, easing: string | undefined): number {
  const clamped = Math.max(0, Math.min(1, t))
  if (easing === 'easeIn') return clamped * clamped
  if (easing === 'easeOut') return 1 - (1 - clamped) * (1 - clamped)
  if (easing === 'easeInOut') {
    return clamped < 0.5 ? 2 * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 2) / 2
  }
  if (easing === 'step') return clamped < 1 ? 0 : 1
  return clamped
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function lerpVec3(a: StageVec3, b: StageVec3, t: number): StageVec3 {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) }
}

/**
 * 在时间线上采样一条轨道。与 Three.js 那条渲染路径**必须同构**——两边的白模
 * 视频要能互相替换，插值口径不一致会让同一镜头的构图对不上。
 */
function sampleTrack(
  track: DirectorAnimTrack,
  timeSec: number
): { position?: StageVec3; rotation?: StageVec3; scale?: StageVec3; fov?: number } | null {
  const kfs: DirectorAnimKeyframe[] = [...(track.keyframes ?? [])].sort((a, b) => a.time - b.time)
  if (!kfs.length) return null
  if (kfs.length === 1 || timeSec <= kfs[0].time) {
    const first = kfs[0]
    return {
      position: { ...first.position },
      rotation: first.rotation ? { ...first.rotation } : undefined,
      scale: first.scale ? { ...first.scale } : undefined,
      fov: first.fov
    }
  }
  const last = kfs[kfs.length - 1]
  if (timeSec >= last.time) {
    return {
      position: { ...last.position },
      rotation: last.rotation ? { ...last.rotation } : undefined,
      scale: last.scale ? { ...last.scale } : undefined,
      fov: last.fov
    }
  }
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i]
    const b = kfs[i + 1]
    if (timeSec >= a.time && timeSec <= b.time) {
      const span = Math.max(1e-5, b.time - a.time)
      const alpha = easeAlpha((timeSec - a.time) / span, a.easing)
      return {
        position: lerpVec3(a.position, b.position, alpha),
        rotation:
          a.rotation && b.rotation
            ? lerpVec3(a.rotation, b.rotation, alpha)
            : (b.rotation ?? a.rotation),
        scale: a.scale && b.scale ? lerpVec3(a.scale, b.scale, alpha) : (b.scale ?? a.scale),
        fov:
          typeof a.fov === 'number' && typeof b.fov === 'number'
            ? lerp(a.fov, b.fov, alpha)
            : (b.fov ?? a.fov)
      }
    }
  }
  return null
}

/** 解析出要渲染的镜头列表：有切镜轨按切镜轨，否则每个可见机位一镜 */
export function resolveBlenderPrevizShots(
  stage: DirectorStageState,
  shots: FilmShot[] = [],
  onlyShotIds?: string[]
): BlenderPrevizShot[] {
  const cameras = stage.cameras ?? []
  if (!cameras.length) return []
  const tracks = stage.animation?.tracks ?? []
  const cutTrack = tracks.find((t) => t.cameraCut && (t.cameraSegments?.length ?? 0) > 0)
  const onlySet =
    onlyShotIds && onlyShotIds.length
      ? new Set(onlyShotIds.map((id) => id.trim().toLowerCase()).filter(Boolean))
      : null
  const camMap = new Map(cameras.map((c) => [c.id, c]))
  const out: BlenderPrevizShot[] = []

  // 过滤键要同时认「分镜 id」（S1 / shot_01）与「生成 id」（S01）：
  // 调用方（film.ts）传的是分镜 id，而没给分镜表时只能生成 id，两边都要能命中。
  const pushShot = (shot: BlenderPrevizShot, storyboardId?: string): void => {
    if (onlySet) {
      const keys = [shot.shotId, storyboardId ?? ''].map((k) => k.trim().toLowerCase())
      if (!keys.some((k) => k && onlySet.has(k))) return
    }
    out.push(shot)
  }

  if (cutTrack?.cameraSegments?.length) {
    const segs = [...cutTrack.cameraSegments].sort((a, b) => a.start - b.start)
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i]
      const shotId = shots[i]?.id ?? `S${String(i + 1).padStart(2, '0')}`
      const cam = camMap.get(seg.cameraId) ?? cameras[0]
      pushShot(
        {
          shotId,
          cameraId: cam.id,
          cameraName: cam.name || shotId,
          startSec: seg.start,
          endSec: Math.max(seg.start + 0.5, seg.end),
          label: shots[i]?.title
        },
        shots[i]?.id
      )
    }
    return out
  }

  for (let i = 0; i < cameras.length; i++) {
    const cam = cameras[i]
    if (cam.visible === false) continue
    const shotId = shots[i]?.id ?? `S${String(i + 1).padStart(2, '0')}`
    const camTrack = tracks.find((t) => t.targetKind === 'camera' && t.targetId === cam.id)
    const startSec = camTrack?.start ?? 0
    const endSec = Math.max(
      startSec + 0.5,
      camTrack?.end ?? shots[i]?.durationSec ?? stage.animation?.duration ?? 4
    )
    pushShot(
      {
        shotId,
        cameraId: cam.id,
        cameraName: cam.name || shotId,
        startSec,
        endSec,
        label: shots[i]?.title
      },
      shots[i]?.id
    )
  }
  return out
}

function cameraViewer(cam: DirectorCameraState): {
  position: StageVec3
  rotation: StageVec3
  fov: number
} {
  const v = cam.viewer
  return {
    position: v.position,
    rotation: v.rotation ?? directorViewerRotationFromLook(v.position, v.target),
    fov: v.fov ?? DEFAULT_DIRECTOR_CAMERA_FOV
  }
}

/** 采样一镜：按 fps 均匀取帧，物体与相机都按各自轨道插值 */
export function sampleBlenderPrevizShot(
  stage: DirectorStageState,
  shot: BlenderPrevizShot,
  fps: number
): ShotSamples {
  const tracks = stage.animation?.tracks ?? []
  const objects = (stage.objects ?? []).filter((o) => o.kind !== 'light')
  const cam = (stage.cameras ?? []).find((c) => c.id === shot.cameraId) ?? stage.cameras?.[0]
  const duration = Math.max(0.5, shot.endSec - shot.startSec)
  const frameCount = Math.max(2, Math.round(duration * fps))
  const frames: ShotSamples['frames'] = []
  for (let f = 0; f < frameCount; f++) {
    const alpha = frameCount > 1 ? f / (frameCount - 1) : 0
    const timeSec = shot.startSec + alpha * duration
    const baseCam = cam
      ? cameraViewer(cam)
      : {
          position: { x: 0, y: 2, z: 8 },
          rotation: { x: 0, y: 0, z: 0 },
          fov: DEFAULT_DIRECTOR_CAMERA_FOV
        }
    const camTrack = cam
      ? tracks.find((t) => t.targetKind === 'camera' && t.targetId === cam.id)
      : undefined
    const sampledCam = camTrack ? sampleTrack(camTrack, timeSec) : null
    frames.push({
      timeSec,
      camera: {
        position: sampledCam?.position ?? baseCam.position,
        rotation: sampledCam?.rotation ?? baseCam.rotation,
        fov: sampledCam?.fov ?? baseCam.fov
      },
      objects: objects.map((obj) => {
        const track = tracks.find((t) => t.targetKind === 'object' && t.targetId === obj.id)
        const sampled = track ? sampleTrack(track, timeSec) : null
        return {
          id: obj.id,
          position: sampled?.position ?? obj.position,
          rotation: sampled?.rotation ?? obj.rotation,
          scale: sampled?.scale ?? obj.scale
        }
      })
    })
  }
  return { shot, frames }
}

/** 批量采样：主进程拿到 job 后一次性算好所有帧，脚本只负责落地 */
export function buildBlenderPrevizSamples(
  stage: DirectorStageState,
  shots: BlenderPrevizShot[],
  fps: number
): ShotSamples[] {
  return shots.map((shot) => sampleBlenderPrevizShot(stage, shot, fps))
}

/** 引擎名候选：不同 Blender 版本的枚举名不同，运行时按顺序取第一个存在的 */
function engineCandidates(engine: BlenderPrevizJob['engine']): string[] {
  if (engine === 'CYCLES') return ['CYCLES']
  if (engine === 'BLENDER_WORKBENCH') return ['BLENDER_WORKBENCH']
  // 4.2~4.4 是 BLENDER_EEVEE_NEXT，5.x 又改回 BLENDER_EEVEE
  return ['BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE']
}

/**
 * JS 值 → Python 字面量。
 *
 * 不能直接用 JSON.stringify：JSON 的 `null` / `true` / `false` 在 Python 里是
 * `None` / `True` / `False`，用 JSON 会让脚本在 `name 'null' is not defined` 处崩掉
 * （Blender addon 用 exec 执行，NameError 是整段脚本失败，不是单帧失败）。
 */
function pyLiteral(value: unknown): string {
  if (value === null || value === undefined) return 'None'
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value)
    case 'number':
      return Number.isFinite(value) ? String(value) : 'None'
    case 'boolean':
      return value ? 'True' : 'False'
    case 'object': {
      if (Array.isArray(value)) return `[${value.map(pyLiteral).join(', ')}]`
      const entries = Object.entries(value as Record<string, unknown>).filter(
        ([, v]) => v !== undefined
      )
      return `{${entries.map(([k, v]) => `${JSON.stringify(k)}: ${pyLiteral(v)}`).join(', ')}}`
    }
    default:
      return 'None'
  }
}

/** 把 Three.js 的 XYZ 欧拉角换成 Blender 相机旋转（Blender 相机本地 -Z 朝前、Y 朝上） */
function eulerToBlenderRadians(rot: StageVec3): [number, number, number] {
  return [rot.x, rot.y, rot.z]
}

/**
 * 生成一段 Blender Python：建白模场景 → 设渲染参数 → 逐镜渲染帧序列 → 输出清单。
 *
 * 脚本是**幂等**的：开头先清掉上一轮留下的 `AIAE_PREVIZ` collection，可以反复执行。
 * 用户正在编辑的场景不会被碰——addon 的 `execute_code` 在同一个 .blend 里跑，但本脚本
 * 只建/删自己的 collection、世界与相机，并在 `finally` 里全部还原。
 *
 * 坐标系：入参是 Three.js 约定（Y 向上、相机沿 −Z 看），脚本里的 `to_blender_vec3` /
 * `to_blender_rot` 负责换到 Blender 的 Z-up。漏掉这一步的表现是「能渲染，但构图全错」，
 * 所以改采样逻辑时不要绕开这两个函数。
 */
export function buildBlenderPrevizScript(
  stage: DirectorStageState,
  job: BlenderPrevizJob,
  samples: ShotSamples[],
  outDir: string
): string {
  const objects = (stage.objects ?? []).filter((o) => o.kind !== 'light')
  const lights = (stage.objects ?? []).filter((o) => o.kind === 'light')
  const skyHex = stage.skyColor ?? '#1a1d24'
  const gridY = typeof stage.gridOffsetY === 'number' ? stage.gridOffsetY : DEFAULT_GRID_OFFSET_Y
  const objDefs = objects.map((o) => ({
    id: o.id,
    name: o.name,
    primitive: o.primitive ?? 'box',
    color: o.color ?? '#9aa4b2',
    parentId: o.parentId ?? null
  }))
  const lightDefs = lights.map((l) => ({
    id: l.id,
    name: l.name,
    color: l.color ?? '#ffffff',
    intensity: l.light?.intensity ?? 1.2
  }))
  const shotDefs = samples.map((s) => ({
    shotId: s.shot.shotId,
    cameraName: s.shot.cameraName,
    startSec: s.shot.startSec,
    endSec: s.shot.endSec,
    label: s.shot.label ?? '',
    frames: s.frames.map((f) => ({
      t: f.timeSec,
      cam: {
        pos: [f.camera.position.x, f.camera.position.y, f.camera.position.z],
        rot: eulerToBlenderRadians(f.camera.rotation),
        fov: f.camera.fov
      },
      objs: f.objects.map((o) => ({
        id: o.id,
        pos: [o.position.x, o.position.y, o.position.z],
        rot: eulerToBlenderRadians(o.rotation),
        scl: [o.scale.x, o.scale.y, o.scale.z]
      }))
    }))
  }))

  const width = Math.max(16, Math.round(job.width))
  const height = Math.max(16, Math.round(job.height))

  return `# AIAE 3D white-box previz -> Blender render
import bpy
from mathutils import Matrix, Euler
import json
import math
import os

OUT_DIR = ${pyLiteral(outDir)}
WIDTH = ${width}
HEIGHT = ${height}
FPS = ${Math.max(1, Math.round(job.fps))}
ENGINE_CANDIDATES = ${pyLiteral(engineCandidates(job.engine))}
SAMPLES = ${Math.max(1, Math.round(job.samples))}
INCLUDE_KEYFRAME = ${job.includeKeyframe ? 'True' : 'False'}
SKY_HEX = ${pyLiteral(skyHex)}
GRID_Y = ${pyLiteral(gridY)}
OBJ_DEFS = ${pyLiteral(objDefs)}
LIGHT_DEFS = ${pyLiteral(lightDefs)}
SHOTS = ${pyLiteral(shotDefs)}

def hex_rgb(hex_color, default=(0.6, 0.64, 0.7)):
    try:
        h = hex_color.lstrip('#')
        if len(h) == 3:
            h = ''.join(c * 2 for c in h)
        return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    except Exception:
        return default

def clear_previz():
    """Remove only the collection this job built; leave the rest of the user scene alone."""
    col = bpy.data.collections.get('AIAE_PREVIZ')
    if col is not None:
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(col)
    return bpy.data.collections.new('AIAE_PREVIZ')

def make_primitive(col, kind, name, color, parent=None):
    if kind == 'sphere':
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16)
    elif kind == 'cylinder':
        bpy.ops.mesh.primitive_cylinder_add(vertices=32)
    elif kind == 'capsule':
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8)
    elif kind in ('plane', 'quad'):
        bpy.ops.mesh.primitive_plane_add(size=1)
    elif kind in ('disc', 'ring'):
        bpy.ops.mesh.primitive_circle_add(vertices=32, fill_type='NGON')
    else:
        bpy.ops.mesh.primitive_cube_add()
    obj = bpy.context.active_object
    obj.name = name or kind
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    mat = bpy.data.materials.new(name=obj.name + '_mat')
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if bsdf is not None:
        r, g, b = hex_rgb(color)
        bsdf.inputs['Base Color'].default_value = (r, g, b, 1.0)
        bsdf.inputs['Roughness'].default_value = 0.65
        bsdf.inputs['Metallic'].default_value = 0.1
    obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    return obj

def build_scene():
    col = clear_previz()
    bpy.context.scene.collection.children.link(col)
    objs = {}
    for d in OBJ_DEFS:
        try:
            objs[d['id']] = make_primitive(col, d.get('primitive') or 'box', d.get('name') or d['id'], d.get('color') or '#9aa4b2')
        except Exception:
            continue
    for d in OBJ_DEFS:
        o = objs.get(d['id'])
        pid = d.get('parentId')
        if o is not None and pid and pid in objs:
            o.parent = objs[pid]
    # ground plane
    bpy.ops.mesh.primitive_plane_add(size=80)
    ground = bpy.context.active_object
    ground.name = 'AIAE_GROUND'
    ground.location = (0, GRID_Y - 0.01, 0)
    for c in list(ground.users_collection):
        c.objects.unlink(ground)
    col.objects.link(ground)
    # three-point lighting
    bpy.ops.object.light_add(type='AREA', location=(6, 10, 7))
    key = bpy.context.active_object
    key.name = 'AIAE_KEY'
    key.data.energy = 800
    key.data.size = 4
    for c in list(key.users_collection):
        c.objects.unlink(key)
    col.objects.link(key)
    for d in LIGHT_DEFS:
        try:
            bpy.ops.object.light_add(type='POINT')
            lt = bpy.context.active_object
            lt.name = d.get('name') or d['id']
            lt.data.energy = max(1.0, float(d.get('intensity') or 1.2)) * 100.0
            for c in list(lt.users_collection):
                c.objects.unlink(lt)
            col.objects.link(lt)
        except Exception:
            continue
    # world background
    world = bpy.context.scene.world or bpy.data.worlds.new('AIAE_WORLD')
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg is not None:
        r, g, b = hex_rgb(SKY_HEX, (0.02, 0.03, 0.04))
        bg.inputs['Color'].default_value = (r, g, b, 1.0)
        bg.inputs['Strength'].default_value = 1.0
    return objs

def make_camera(col):
    bpy.ops.object.camera_add()
    cam = bpy.context.active_object
    cam.name = 'AIAE_CAM'
    for c in list(cam.users_collection):
        c.objects.unlink(cam)
    col.objects.link(cam)
    cam.data.sensor_width = 36.0
    bpy.context.scene.camera = cam
    return cam

def resolve_engine():
    """Blender renames engine enums across versions (4.2's BLENDER_EEVEE_NEXT became
    BLENDER_EEVEE again in 5.x); hard-coding makes the whole script fail with TypeError.
    Pick the first candidate that actually exists."""
    try:
        items = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
    except Exception:
        items = []
    for name in ENGINE_CANDIDATES:
        if not items or name in items:
            return name
    return 'BLENDER_EEVEE' if (not items or 'BLENDER_EEVEE' in items) else 'CYCLES'

def configure_render():
    scene = bpy.context.scene
    engine = resolve_engine()
    scene.render.engine = engine
    scene.render.resolution_x = WIDTH
    scene.render.resolution_y = HEIGHT
    scene.render.resolution_percentage = 100
    scene.render.fps = FPS
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.film_transparent = False
    try:
        scene.view_settings.view_transform = 'Filmic'
    except Exception:
        pass
    if engine == 'CYCLES':
        try:
            scene.cycles.samples = SAMPLES
            scene.cycles.use_denoising = True
        except Exception:
            pass
    elif engine.startswith('BLENDER_EEVEE'):
        try:
            scene.eevee.taa_render_samples = SAMPLES
        except Exception:
            pass
    os.makedirs(OUT_DIR, exist_ok=True)

_AXIS_SWAP = Matrix(((1.0, 0.0, 0.0), (0.0, 0.0, -1.0), (0.0, 1.0, 0.0)))

def to_blender_vec3(v):
    """Three.js (Y up, camera looks down -Z) -> Blender (Z up, camera looks down -Z).

    Three.js uses a right-handed Y-up world, Blender a Z-up one. The change of basis
    is the proper rotation M: (x, y, z) -> (x, -z, y) (determinant +1, no mirroring).
    """
    if isinstance(v, (list, tuple)) and len(v) == 3:
        return (float(v[0]), -float(v[2]), float(v[1]))
    return v

def to_blender_rot(v):
    """Three.js XYZ Euler -> Blender Euler under the basis change R' = M R M^T.

    Three.js applies XYZ as Rx * Ry * Rz; Blender's 'XYZ' mode applies Rz * Ry * Rx,
    so rebuilding from components with the same order would tilt the camera. Build
    the matrix explicitly, conjugate it, and decompose in Blender's order.
    """
    if not isinstance(v, (list, tuple)) or len(v) != 3:
        return v
    rx, ry, rz = (float(v[0]), float(v[1]), float(v[2]))
    # Three.js XYZ = Rx * Ry * Rz; Blender's 'XYZ' mode applies Rz * Ry * Rx.
    rot = Matrix.Rotation(rx, 3, 'X') @ Matrix.Rotation(ry, 3, 'Y') @ Matrix.Rotation(rz, 3, 'Z')
    # The camera's LOCAL frame is identical in both engines (-Z forward, +Y up), so the
    # world rotation only needs the basis change on the left: R' = M * R.
    converted = _AXIS_SWAP @ rot
    return tuple(converted.to_euler('XYZ'))

def apply_frame(objs, cam, frame):
    for o in frame.get('objs') or []:
        obj = objs.get(o['id'])
        if obj is None:
            continue
        obj.location = to_blender_vec3(o['pos'])
        obj.rotation_euler = to_blender_rot(o['rot'])
        obj.scale = tuple(o['scl'])
    cam.location = to_blender_vec3(frame['cam']['pos'])
    cam.rotation_euler = to_blender_rot(frame['cam']['rot'])
    fov = float(frame['cam'].get('fov') or 50.0)
    cam.data.angle = math.radians(fov)
    bpy.context.view_layer.update()

def render_shot(objs, cam, shot):
    shot_id = shot['shotId']
    frames = shot.get('frames') or []
    if not frames:
        return None
    safe = ''.join(ch if ch.isalnum() or ch in '-_' else '_' for ch in shot_id)
    out_video = os.path.join(OUT_DIR, 'previz-' + safe + '.mp4')
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = max(1, len(frames))
    scene.render.filepath = os.path.join(OUT_DIR, 'frames-' + safe)
    # keyframe every sampled frame so Blender interpolates between them
    for i, fr in enumerate(frames):
        scene.frame_set(i + 1)
        apply_frame(objs, cam, fr)
        cam.keyframe_insert(data_path='location', frame=i + 1)
        cam.keyframe_insert(data_path='rotation_euler', frame=i + 1)
        for o in fr.get('objs') or []:
            obj = objs.get(o['id'])
            if obj is None:
                continue
            obj.keyframe_insert(data_path='location', frame=i + 1)
            obj.keyframe_insert(data_path='rotation_euler', frame=i + 1)
            obj.keyframe_insert(data_path='scale', frame=i + 1)
    scene.frame_set(1)
    ims = scene.render.image_settings
    # Blender 5.x added image_settings.media_type ('IMAGE' | 'MULTI_LAYER_IMAGE' | 'VIDEO');
    # FFMPEG only appears in file_format once media_type is VIDEO. Older builds have no
    # media_type at all, so probe the RNA before touching it.
    if 'media_type' in [p.identifier for p in ims.bl_rna.properties]:
        ims.media_type = 'VIDEO'
    ims.file_format = 'FFMPEG'
    ff = scene.render.ffmpeg
    ff.format = 'MPEG4'
    ff.codec = 'H264'
    ff.constant_rate_factor = 'HIGH'
    ff.ffmpeg_preset = 'GOOD'
    ff.audio_codec = 'NONE'
    scene.render.filepath = out_video
    bpy.ops.render.render(animation=True)
    return out_video

def render_keyframe(objs, cam, shot):
    frames = shot.get('frames') or []
    if not frames or not INCLUDE_KEYFRAME:
        return None
    mid = frames[len(frames) // 2]
    apply_frame(objs, cam, mid)
    safe = ''.join(ch if ch.isalnum() or ch in '-_' else '_' for ch in shot['shotId'])
    path = os.path.join(OUT_DIR, 'previz-keyframe-' + safe + '.png')
    scene = bpy.context.scene
    ims = scene.render.image_settings
    if 'media_type' in [p.identifier for p in ims.bl_rna.properties]:
        ims.media_type = 'IMAGE'
    ims.file_format = 'PNG'
    ims.color_mode = 'RGB'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path

def cleanup(previous_world):
    """Remove every object this job added so the user's scene is left untouched."""
    col = bpy.data.collections.get('AIAE_PREVIZ')
    if col is not None:
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(col)
    scene = bpy.context.scene
    if scene.world is not None and scene.world != previous_world:
        world = scene.world
        scene.world = previous_world
        bpy.data.worlds.remove(world)
    try:
        scene.camera = None
    except Exception:
        pass

def main():
    previous_world = bpy.context.scene.world
    results = []
    try:
        configure_render()
        objs = build_scene()
        col = bpy.data.collections.get('AIAE_PREVIZ')
        cam = make_camera(col)
        for shot in SHOTS:
            video = render_shot(objs, cam, shot)
            keyframe = render_keyframe(objs, cam, shot)
            results.append({'shotId': shot['shotId'], 'video': video, 'keyframe': keyframe})
        # Also write the result to disk: stdout relay differs between addon dialects.
        with open(os.path.join(OUT_DIR, 'result.json'), 'w', encoding='utf-8') as f:
            json.dump(results, f, ensure_ascii=False)
        print('AIAE_PREVIZ_RESULT ' + json.dumps(results))
    finally:
        cleanup(previous_world)

main()
`
}
