/**
 * 可玩 HTML 脚手架：对齐 pelican-bike 结构（纯 Node + esbuild，无 React/Vite）。
 * 布局：package.json / build.mjs / index.template.html / src/core/* / src/assets/* / src/main.js
 * 仅主进程使用。
 * @see https://github.com/riba2534/claude-opus-5-5-demo/tree/main/pelican-bike
 *
 * 资产层约定（v2）：程序化资产生成是这条路线的核心——几何用 BufferGeometry 造、
 * 贴图用 Canvas 2D 画、音效用 WebAudio 合成、关卡由种子推导，全部可复现。
 * `src/core/*` 一律**不 import three**（2D 工程没有 three 依赖），three 由 ctx 注入。
 */
import { mkdirSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { sampleScene, STUDIO_RUNTIME } from './gamePlayStudioTemplate'

type ScaffoldFile = { path: string; content: string }

function writeFiles(projectDir: string, files: ScaffoldFile[]): void {
  for (const file of files) {
    const abs = join(projectDir, ...file.path.split('/'))
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, file.content, 'utf8')
  }
}

/** The manual build action accepts only the host's original executable configuration. */
export function gamePlayBuildFiles(is3d: boolean): ScaffoldFile[] {
  const deps: Record<string, string> = { esbuild: '^0.25.0' }
  if (is3d) deps.three = '^0.185.0'

  return [
    {
      path: 'package.json',
      content:
        JSON.stringify(
          {
            name: 'aiart-gameplay',
            private: true,
            version: '0.0.0',
            type: 'module',
            scripts: { build: 'node build.mjs' },
            dependencies: deps
          },
          null,
          2
        ) + '\n'
    },
    { path: 'build.mjs', content: BUILD_MJS }
  ]
}

export function writeNodeGamePlayScaffold(
  projectDir: string,
  preferredMode: '2d' | '3d' | 'auto'
): void {
  const is3d = preferredMode === '3d'
  const files: ScaffoldFile[] = [
    ...gamePlayBuildFiles(is3d),
    { path: 'index.template.html', content: indexTemplate(is3d ? '3d' : '2d') },
    { path: 'src/core/rng.js', content: CORE_RNG },
    { path: 'src/core/palette.js', content: CORE_PALETTE },
    { path: 'src/core/registry.js', content: CORE_REGISTRY },
    { path: 'src/core/studio.js', content: STUDIO_RUNTIME },
    { path: 'src/scene.json', content: JSON.stringify(sampleScene(is3d), null, 2) + '\n' },
    { path: 'src/assets/texture/panel.js', content: ASSET_TEXTURE_PANEL },
    { path: 'src/assets/audio/sfx.js', content: ASSET_AUDIO_SFX },
    { path: 'src/assets/geometry/crystal.js', content: ASSET_GEOMETRY_CRYSTAL },
    { path: 'src/assets/material/metal.js', content: ASSET_MATERIAL_METAL },
    { path: 'src/assets/level/ring.js', content: ASSET_LEVEL_RING },
    { path: 'src/main.js', content: is3d ? SAMPLE_MAIN_3D : SAMPLE_MAIN_2D }
  ]
  // 2D 工程不带 three 依赖：删掉只服务 3D 的资产模块，避免留下无法构建的 import
  const kept = is3d
    ? files
    : files.filter((file) => !/assets\/(geometry|material|level)\//.test(file.path))
  writeFiles(projectDir, kept)
}

/** @deprecated 使用 writeNodeGamePlayScaffold */
export const writeViteReactScaffold = writeNodeGamePlayScaffold

function indexTemplate(mode: '2d' | '3d'): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <!-- game-mode: ${mode} -->
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Playable Game</title>
    <style>
      html, body, #app {
        margin: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: #111;
      }
      #app, #app canvas {
        position: fixed;
        inset: 0;
        width: 100%;
        height: 100%;
        display: block;
      }
      #hud, #hud[data-guide]::after {
        position: fixed;
        border-radius: 7px;
        border: 1px solid #91cfff33;
        padding: 5px 10px;
        color: #f0f9ff;
        background: #051025c9;
        font: 600 12px/1.4 system-ui, sans-serif;
        font-variant-numeric: tabular-nums;
        pointer-events: none;
      }
      #hud { left: 12px; top: 10px; }
      #hud:empty { display: none; }
      #hud[data-guide]::after {
        content: attr(data-guide);
        color: #abd3ef;
        font-weight: 400;
        right: 12px;
        bottom: 10px;
      }
      @media (max-height: 190px), (max-width: 380px) {
        #hud { font-size: 10px; left: 5px; top: 5px; padding: 2px 5px; }
        #hud[data-guide]::after { display: none; }
      }
      @media (max-height: 85px), (max-width: 150px) {
        #hud { display: none; }
      }
    </style>
  </head>
  <body>
    <div id="app"></div>
    <div id="hud"></div>
    <script>
/*APP_JS*/
    </script>
  </body>
</html>
`
}

const BUILD_MJS = `import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const minify = !process.argv.includes('--dev')
const res = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  minify,
  write: false,
  target: ['es2020'],
  legalComments: 'none',
  logLevel: 'warning'
})
const js = res.outputFiles[0].text.replace(/<\\/script/gi, '<\\/script')
let html = readFileSync('index.template.html', 'utf8')
html = html.replace('/*APP_JS*/', () => js)
mkdirSync('dist', { recursive: true })
writeFileSync('dist/index.html', html)
console.log(\`dist/index.html \${(html.length / 1024).toFixed(1)} KB (js \${(js.length / 1024).toFixed(1)} KB)\`)
`

const CORE_RNG = `/**
 * 种子随机：同一个种子 → 同一批资产；改一个字符即整批换风格。
 * 所有程序化资产都必须走这里的 rng，禁止 Math.random（否则不可复现）。
 */
export function hashSeed(text) {
  let h = 2166136261 >>> 0
  const s = String(text == null ? '' : text)
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

export function createRng(seed) {
  let a = (typeof seed === 'number' ? seed : hashSeed(seed)) >>> 0
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** rng 常用包装：range / int / pick / sign / jitter / weighted */
export function rngHelpers(rng) {
  return {
    next: rng,
    range: (min, max) => min + rng() * (max - min),
    int: (min, max) => Math.floor(min + rng() * (max - min + 1)),
    pick: (list) => list[Math.floor(rng() * list.length)],
    sign: () => (rng() < 0.5 ? -1 : 1),
    jitter: (value, amount) => value + (rng() * 2 - 1) * amount,
    weighted: (entries) => {
      let total = 0
      for (const entry of entries) total += entry.weight
      let roll = rng() * total
      for (const entry of entries) {
        roll -= entry.weight
        if (roll <= 0) return entry.value
      }
      return entries.length ? entries[entries.length - 1].value : undefined
    }
  }
}

/** 关卡种子：URL ?seed=xxx 优先，其次 window.__GAME_SEED__，最后默认值 */
export function createGameSeed(fallback) {
  try {
    const fromUrl = new URLSearchParams(location.search).get('seed')
    if (fromUrl && fromUrl.trim()) return fromUrl.trim()
  } catch (error) {
    /* ignore */
  }
  const injected = typeof window !== 'undefined' ? window.__GAME_SEED__ : ''
  if (typeof injected === 'string' && injected.trim()) return injected.trim()
  return fallback || 'seed-1'
}
`

const CORE_PALETTE = `import { rngHelpers } from './rng.js'

/** HSL → #rrggbb，供 Canvas 填充与 three 材质共用 */
export function hsl(h, s, l) {
  const sat = Math.max(0, Math.min(1, s / 100))
  const lig = Math.max(0, Math.min(1, l / 100))
  const k = (n) => (n + h / 30) % 12
  const a = sat * Math.min(lig, 1 - lig)
  const f = (n) => {
    const value = lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
    return Math.round(255 * value)
      .toString(16)
      .padStart(2, '0')
  }
  return '#' + f(0) + f(8) + f(4)
}

/**
 * 一套自洽配色：同一 rng 派生基准色相与配色方案，
 * 所有资产（贴图 / 材质 / 灯光 / UI）都从这里取色，风格不会花。
 */
export function createPalette(rng, options) {
  const opts = options || {}
  const r = rngHelpers(rng)
  const baseHue = typeof opts.baseHue === 'number' ? opts.baseHue : r.range(0, 360)
  const scheme = opts.scheme || r.pick(['analogous', 'complement', 'triad'])
  const shift = scheme === 'complement' ? 180 : scheme === 'triad' ? 120 : 28
  const accentHue = (baseHue + shift) % 360
  const secondHue = (baseHue + shift * 2) % 360
  const saturation = typeof opts.saturation === 'number' ? opts.saturation : r.range(38, 62)
  const base = hsl(baseHue, saturation, 52)
  const accent = hsl(accentHue, Math.min(90, saturation + 18), 58)
  const second = hsl(secondHue, saturation, 46)
  return {
    scheme,
    baseHue,
    base,
    accent,
    second,
    dark: hsl(baseHue, saturation * 0.7, 16),
    mid: hsl(baseHue, saturation * 0.8, 34),
    light: hsl(baseHue, saturation * 0.5, 82),
    sky: hsl((baseHue + 200) % 360, saturation * 0.6, 24),
    list: [base, accent, second, hsl(baseHue, saturation * 0.5, 70)],
    /** 同色系明度阶梯，用于面板 / 条纹等重复元素 */
    shades: (count) => {
      const out = []
      for (let i = 0; i < count; i += 1) {
        out.push(hsl(baseHue, saturation, 24 + (56 * i) / Math.max(1, count - 1)))
      }
      return out
    }
  }
}
`

const CORE_REGISTRY = `/**
 * 资产注册表：每个程序化资产都用 defineAsset 声明，玩法侧只按 id 取。
 *
 * 约定：
 * - id 形如 <kind>_<slug>（如 texture_panel / geometry_crystal），全局唯一；
 * - build(ctx) 返回该资产的产物（BufferGeometry / 材质 / HTMLCanvasElement / 音效对象 / 布局数据）；
 * - ctx 由调用方统一提供：{ seed, rng, palette, THREE }；
 * - core/* 不得 import three（2D 工程没有 three 依赖），需要 three 的资产模块自己 import。
 */
const assets = new Map()

export function defineAsset(spec) {
  if (!spec || !spec.id) throw new Error('defineAsset: id is required')
  if (typeof spec.build !== 'function') throw new Error('defineAsset: build() is required')
  if (assets.has(spec.id)) throw new Error('defineAsset: duplicate id ' + spec.id)
  assets.set(spec.id, {
    id: spec.id,
    kind: spec.kind || 'misc',
    note: spec.note || '',
    build: spec.build
  })
  return spec.id
}

export function listAssets() {
  return Array.from(assets.values())
}

export function assetIds() {
  return Array.from(assets.keys())
}

export function getAsset(id) {
  return assets.get(id)
}

/** 按 id 构建资产；未知 id / 构建失败都直接抛错，方便宿主与门禁看到原因 */
export function buildAsset(id, ctx) {
  const spec = assets.get(id)
  if (!spec) throw new Error('unknown asset: ' + id)
  return spec.build(ctx)
}
`

const ASSET_TEXTURE_PANEL = `import { rngHelpers } from '../../core/rng.js'
import { hsl } from '../../core/palette.js'

/**
 * 程序化贴图：Canvas 2D 画好直接当 three.CanvasTexture 用（不依赖 three，2D / 3D 通用）。
 * 返回 HTMLCanvasElement，调用方自己 \`new THREE.CanvasTexture(canvas)\`。
 */
export function build(ctx) {
  const size = ctx.size || 256
  const r = rngHelpers(ctx.rng)
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const g = canvas.getContext('2d')
  const hue = (ctx.palette.baseHue + r.range(-14, 14) + 360) % 360
  g.fillStyle = hsl(hue, 26, 62)
  g.fillRect(0, 0, size, size)

  // 横向板缝 + 细噪点：低多边形风格里最省事又不塑料的配方
  const rows = r.int(4, 7)
  const rowH = size / rows
  for (let i = 0; i < rows; i += 1) {
    g.fillStyle = hsl(hue, 24, 46 + r.range(-6, 10))
    g.fillRect(0, i * rowH, size, Math.max(1, rowH * 0.08))
    g.fillStyle = hsl(hue, 30, 34 + r.range(-4, 8))
    g.fillRect(0, i * rowH + rowH * 0.12, size, Math.max(1, rowH * 0.04))
  }
  for (let i = 0; i < size * 6; i += 1) {
    g.fillStyle = 'rgba(255,255,255,' + (r.range(0.02, 0.09)).toFixed(3) + ')'
    g.fillRect(r.int(0, size - 1), r.int(0, size - 1), 1, 1)
  }
  return canvas
}
`

const ASSET_AUDIO_SFX = `/**
 * 程序化音效：WebAudio 合成，零素材、同种子同音色。
 * 返回 { play(ctx, when) }，玩法侧首次用户输入后再 resume AudioContext（浏览器策略）。
 */
export function createSfxBank(options) {
  const opts = options || {}
  const baseFreq = opts.baseFreq || 440
  const volume = opts.volume == null ? 0.18 : opts.volume
  // 本地线性同余：噪声也要可复现（禁止 Math.random，同种子必须同音色）
  let noiseState = (opts.noiseSeed == null ? 1 : opts.noiseSeed) >>> 0
  const nextNoise = () => {
    noiseState = (Math.imul(noiseState, 1664525) + 1013904223) >>> 0
    return (noiseState / 4294967296) * 2 - 1
  }

  function tone(ctx, config) {
    const t0 = (config.when || ctx.currentTime) + 0.001
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = config.type || 'triangle'
    osc.frequency.setValueAtTime(config.from, t0)
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, config.to), t0 + config.duration)
    gain.gain.setValueAtTime(0.0001, t0)
    gain.gain.exponentialRampToValueAtTime(config.volume == null ? volume : config.volume, t0 + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + config.duration)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + config.duration + 0.02)
  }

  /** 噪声脉冲：脚步 / 撞击这类不需要音高的声音 */
  function noise(ctx, config) {
    const duration = config.duration || 0.14
    const frames = Math.floor(ctx.sampleRate * duration)
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < frames; i += 1) {
      data[i] = nextNoise() * (1 - i / frames)
    }
    const src = ctx.createBufferSource()
    src.buffer = buffer
    const filter = ctx.createBiquadFilter()
    filter.type = config.filter || 'lowpass'
    filter.frequency.value = config.cutoff || 900
    const gain = ctx.createGain()
    gain.gain.value = config.volume == null ? volume : config.volume
    src.connect(filter).connect(gain).connect(ctx.destination)
    src.start((config.when || ctx.currentTime) + 0.001)
  }

  return {
    /** 拾取 / 得分：向上两声 */
    pickup: (ctx) => {
      tone(ctx, { from: baseFreq * 1.5, to: baseFreq * 2.4, duration: 0.12 })
      tone(ctx, {
        from: baseFreq * 2.4,
        to: baseFreq * 3.2,
        duration: 0.1,
        when: ctx.currentTime + 0.09,
        type: 'sine'
      })
    },
    /** 受伤 / 失败：向下滑 + 一点噪声 */
    hurt: (ctx) => {
      tone(ctx, { from: baseFreq * 0.9, to: baseFreq * 0.35, duration: 0.3, type: 'sawtooth' })
      noise(ctx, { duration: 0.18, cutoff: 600 })
    },
    /** 胜利：三音琶音 */
    win: (ctx) => {
      const steps = [1, 1.26, 1.5, 2]
      steps.forEach((ratio, i) => {
        tone(ctx, {
          from: baseFreq * ratio,
          to: baseFreq * ratio * 1.01,
          duration: 0.18,
          when: ctx.currentTime + i * 0.12,
          type: 'triangle'
        })
      })
    },
    /** 脚步 / 落地 */
    step: (ctx) => noise(ctx, { duration: 0.1, cutoff: 420, volume: volume * 0.7 })
  }
}
`

const ASSET_GEOMETRY_CRYSTAL = `import * as THREE from 'three'
import { rngHelpers } from '../../core/rng.js'

/**
 * 程序化几何：正二十面体做径向抖动 → 晶体感（比 Box 多几分辨识度，成本还是常数级）。
 * 返回 BufferGeometry，材质与实例化由调用方决定。
 */
export function build(ctx) {
  const r = rngHelpers(ctx.rng)
  const geometry = new THREE.IcosahedronGeometry(ctx.size || 0.5, ctx.detail == null ? 1 : ctx.detail)
  const position = geometry.getAttribute('position')
  const vector = new THREE.Vector3()
  // Non-indexed triangles must share displacement at coincident vertices.
  const points = new Map()
  for (let i = 0; i < position.count; i += 1) {
    vector.fromBufferAttribute(position, i)
    const key = vector.toArray().join(',')
    if (points.has(key)) vector.copy(points.get(key))
    else {
      vector.multiplyScalar(r.range(0.72, 1.28))
      vector.y *= r.range(1.05, 1.5)
      points.set(key,vector.clone())
    }
    position.setXYZ(i, vector.x, vector.y, vector.z)
  }
  position.needsUpdate = true
  geometry.computeVertexNormals()
  return geometry
}
`

const ASSET_MATERIAL_METAL = `import * as THREE from 'three'
import { build as buildPanelTexture } from '../texture/panel.js'
import { hsl } from '../../core/palette.js'

/** 程序化材质：把 Canvas 贴图包成标准材质（GLTF / 导出友好，不用自定义 shader） */
export function build(ctx) {
  const canvas = ctx.canvas || buildPanelTexture(ctx)
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(ctx.repeat || 1, ctx.repeat || 1)
  texture.colorSpace = THREE.SRGBColorSpace
  return new THREE.MeshStandardMaterial({
    map: texture,
    color: ctx.color || 0xffffff,
    roughness: ctx.roughness == null ? 0.62 : ctx.roughness,
    metalness: ctx.metalness == null ? 0.18 : ctx.metalness,
    emissive: new THREE.Color(ctx.emissive || hsl((ctx.palette.baseHue + 180) % 360, 70, 52)),
    emissiveIntensity: ctx.emissiveIntensity == null ? 0.35 : ctx.emissiveIntensity
  })
}
`

const ASSET_LEVEL_RING = `import { rngHelpers } from '../../core/rng.js'

/**
 * 程序化关卡：环形走廊上摆一圈拾取物，位置 / 缩放 / 自转全由种子推导。
 * 返回纯数据（不依赖 three），玩法侧自己组装 InstancedMesh 或普通 Mesh。
 */
export function build(ctx) {
  const r = rngHelpers(ctx.rng)
  const count = ctx.count || 10
  const radius = ctx.radius || 7
  const items = []
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + r.range(-0.12, 0.12)
    const dist = radius + r.range(-0.6, 0.6)
    items.push({
      x: Math.cos(angle) * dist,
      z: Math.sin(angle) * dist,
      y: r.range(0.45, 1.05),
      scale: r.range(0.7, 1.35),
      spin: r.range(0.4, 1.4) * r.sign(),
      hueShift: r.range(-20, 20)
    })
  }
  return { radius, count, items }
}
`

const SAMPLE_MAIN_2D = `import { createGameSeed, createRng, rngHelpers } from './core/rng.js'
import { controls, objects, installStudio } from './core/studio.js'
import { createPalette } from './core/palette.js'
import { defineAsset, buildAsset, listAssets } from './core/registry.js'
import { build as buildPanel } from './assets/texture/panel.js'
import { createSfxBank } from './assets/audio/sfx.js'

/** Seed 2D sample — dsh agent should replace / extend under src/. */
let seed = createGameSeed()
const rng = createRng(seed)
const rand = rngHelpers(rng)
const palette = createPalette(rng)
const sfx = createSfxBank({ baseFreq: rand.range(360, 520), noiseSeed: rand.int(1, 1000000000) })

defineAsset({ id: 'texture_panel', kind: 'texture', build: (ctx) => buildPanel(ctx) })

const root = document.getElementById('app')
const hud = document.getElementById('hud')
const canvas = document.createElement('canvas')
root.appendChild(canvas)
const ctx = canvas.getContext('2d')

const panel = buildAsset('texture_panel', { rng, palette, size: 256 })
const pattern = ctx.createPattern(panel, 'repeat')

let audio = null
const ensureAudio = () => {
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)()
  if (audio.state === 'suspended') audio.resume()
  return audio
}

// Logical coordinates stay stable when the dock is resized.
const width = canvas.width = 640
const height = canvas.height = 360
canvas.style.objectFit = 'contain'
const sky = ctx.createRadialGradient(360, 80, 0, 320, 180, 430)
sky.addColorStop(0, '#183653')
sky.addColorStop(1, '#050d22')
if (hud?.dataset) {
  hud.dataset.guide = 'WASD / hold to move   ·   R reset'
  hud.title = 'Seed ' + seed + ' · assets ' + listAssets().length
}
const [pilot, beacon] = objects
const spawn = (item) => ({ x: item.x, y: item.y })
let player, target, score, frame, random, collisions
const keys = new Set()
const textures = new Map()
const stars = Array.from({length: 90}, () => ({
  x: rand.range(0,width), y: rand.range(0,height), size: rand.range(0.6,1.6)
}))

function reset(nextSeed) {
  seed = nextSeed
  random = rngHelpers(createRng(seed))
  player = spawn(pilot)
  target = spawn(beacon)
  collisions = []
  score = 0
  frame = 0
}
function save() {
  return { seed, score, frame, player: {...player}, target: {...target}, random, collisions }
}
function restore(saved) {
  ;({seed,score,frame,player,target,random,collisions} = saved)
}
window.__AIART_GAME_STATE__ = () => ({
  seed, frame, score, won: score >= 6, playerRange: pilot.range, player: {...player}, target: {...target}, collisions:collisions.slice(-4)
})
function focus(active) {
  keys.clear()
  if (!active && audio) audio.suspend().catch(() => {})
}
window.addEventListener('blur', () => focus(false))
window.addEventListener('keydown', (event) => {
  if (!controls.active || controls.editing || controls.replay) return
  if (event.isTrusted) ensureAudio()
  if (event.code === 'KeyR') reset(seed)
  keys.add(event.key.toLowerCase())
})
window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()))

function advance(pressed,pointer) {
  frame++
  if (score >= 6) return
  const down = (code) => pressed.has(code) || pressed.has(code.toLowerCase())
  let x = Number(down('ArrowRight') || down('d')) - Number(down('ArrowLeft') || down('a'))
  let y = Number(down('ArrowDown') || down('s')) - Number(down('ArrowUp') || down('w'))
  if(!x&&!y&&pointer?.down){
    x=(pointer.x*width-player.x)/3
    y=(pointer.y*height-player.y)/3
  }
  const speed = 3 / Math.max(1, Math.hypot(x,y))
  player.x = Math.max(pilot.size, Math.min(width - pilot.size, player.x + x * speed))
  player.y = Math.max(pilot.size, Math.min(height - pilot.size, player.y + y * speed))
  if (Math.hypot(player.x - target.x, player.y - target.y) <= pilot.range + beacon.size + beacon.range) {
    score++
    collisions.push({frame,a:pilot.id,b:beacon.id})
    if (audio && !controls.replay) sfx.pickup(audio)
    target = { x: random.range(32,width-32), y: random.range(40,height-32) }
  }
}

const ring = (p, radius, color, fill=false) => {
  ctx.beginPath()
  ctx.arc(p.x,p.y,radius,0,Math.PI*2)
  if (fill) {
    ctx.fillStyle = color
    ctx.fill()
  } else {
    ctx.strokeStyle = color
    ctx.stroke()
  }
}

function draw() {
  const editing = controls.editing && !controls.replay
  const time = frame / 60
  const origin = editing ? pilot : player
  const destination = editing ? beacon : target
  ctx.fillStyle = sky
  ctx.fillRect(0,0,width,height)
  ctx.globalAlpha = 0.045
  ctx.fillStyle = pattern
  ctx.fillRect(0,0,width,height)
  ctx.globalAlpha = 1
  ctx.fillStyle = '#adcfe677'
  for (const star of stars) ctx.fillRect(star.x,star.y,star.size,star.size)
  ctx.strokeStyle = '#82c6ed19'
  ctx.lineWidth = 1
  for (let x=0; x<width; x+=40) {
    ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,height); ctx.stroke()
  }
  for (let y=0; y<height; y+=40) {
    ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(width,y); ctx.stroke()
  }
  if (controls.debug && !controls.replay) {
    ctx.setLineDash([5,5])
    ctx.strokeStyle = '#fff9'
    ctx.beginPath()
    ctx.moveTo(origin.x,origin.y)
    ctx.lineTo(destination.x,destination.y)
    ctx.stroke()
    ctx.setLineDash([])
  }
  for (const item of [beacon,pilot]) {
    if (item===beacon && score>=6 && !editing) continue
    const p = item===pilot ? origin : destination
    const size = item.size
    const image = textures.get(item.id)
    ctx.lineWidth = 2
    ctx.shadowBlur = 18
    ctx.shadowColor = item.color
    if (image?.complete && image.naturalWidth) {
      ctx.drawImage(image,p.x-size,p.y-size,size*2,size*2)
    } else if (item===beacon) {
      ring(p,size,item.color)
      ring(p,size*0.48,item.color,true)
      ring(p,size+5+Math.sin(time*4)*4,item.color+'60')
      for (let i=0; i<3; i++) {
        const a=time*1.6+i*Math.PI*2/3
        ring({x:p.x+size*Math.cos(a), y:p.y+size*Math.sin(a)}, 2.6, '#fff5bf', true)
      }
    } else {
      ctx.fillStyle = item.color
      ctx.beginPath()
      ctx.moveTo(p.x+size,p.y)
      ctx.lineTo(p.x-size,p.y-size)
      ctx.lineTo(p.x-size*0.55,p.y)
      ctx.lineTo(p.x-size,p.y+size)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#ffffff88'
      ctx.beginPath()
      ctx.moveTo(p.x+size,p.y)
      ctx.lineTo(p.x-size,p.y-size)
      ctx.lineTo(p.x-size*0.55,p.y)
      ctx.fill()
      const flame = size*(0.42+Math.sin(time*12)*0.12)
      ctx.fillRect(p.x-size-flame,p.y-1,flame,2)
    }
    ctx.shadowBlur = 0
    if (controls.debug && !controls.replay) {
      ctx.lineWidth = 1
      ring(p,size,'#ffd56a')
      if (item.range)ring(p,item.range+(item===pilot?0:item.size),'#77ffd5')
    }
    if (editing && item.id === controls.selected) {
      ctx.setLineDash([4,3])
      ring(p,size+9,'#fff')
      ctx.setLineDash([])
    }
  }
  const label = (score>=6?'Complete · ':'')+'Relays   '+score+' / 6'
  if (hud && hud.textContent!==label) hud.textContent=label
}
function apply(item, old) {
  if (item.x!==old.x || item.y!==old.y) {
    if (item===pilot) player=spawn(item)
    else target=spawn(item)
  }
  if (item.texture!==old.texture) {
    textures.delete(item.id)
    if (item.texture) {
      const image = new Image()
      textures.set(item.id,image)
      image.src=item.texture
    }
  }
}
function point(e) {
  const box=canvas.getBoundingClientRect()
  const scale=Math.min(box.width/width,box.height/height)
  if (!scale) return null
  return {x:(e.clientX-box.left-box.width/2)/scale+width/2,y:(e.clientY-box.top-box.height/2)/scale+height/2}
}
function pick(e) {
  const p=point(e)
  return p && objects.find(item=>Math.hypot(item.x-p.x,item.y-p.y)<=Math.max(16,item.size))
}
function inspect(p,id) {
  const visible=controls.editing&&!controls.replay?objects:
    [{...pilot,...player},...(score<6?[{...beacon,...target}]:[])]
  return visible.find(item=>p?Math.hypot(item.x-p.x*width,item.y-p.y*height)<=Math.max(16,item.size):item.id===id)
}
reset(seed)
for (const item of objects) apply(item,{})
installStudio(canvas,{ keys, reset, save, restore, draw, advance, apply, point, pick, focus, inspect })
`

const SAMPLE_MAIN_3D = `import * as THREE from 'three'
import { controls, objects, installStudio } from './core/studio.js'
import { createGameSeed, createRng, rngHelpers } from './core/rng.js'
import { createPalette } from './core/palette.js'
import { defineAsset, buildAsset, listAssets } from './core/registry.js'
import { build as buildCrystal } from './assets/geometry/crystal.js'
import { build as buildMetal } from './assets/material/metal.js'
import { build as buildRing } from './assets/level/ring.js'
import { createSfxBank } from './assets/audio/sfx.js'

/** Seed 3D sample — dsh agent should replace / extend under src/. */
let seed = createGameSeed()
const rng = createRng(seed)
const rand = rngHelpers(rng)
const palette = createPalette(rng,{ baseHue:rand.range(206,228), scheme:'analogous' })
const sfx = createSfxBank({ baseFreq: rand.range(320, 460), noiseSeed: rand.int(1, 1000000000) })

defineAsset({ id: 'geometry_crystal', kind: 'geometry', build: (ctx) => buildCrystal(ctx) })
defineAsset({ id: 'material_metal', kind: 'material', build: (ctx) => buildMetal(ctx) })
defineAsset({ id: 'level_ring', kind: 'level', build: (ctx) => buildRing(ctx) })

const root = document.getElementById('app')
const hud = document.getElementById('hud')
const canvas = document.createElement('canvas')
root.appendChild(canvas)

if (hud?.dataset) {
  hud.dataset.guide = 'WASD + mouse   ·   R reset'
  hud.title = 'Seed ' + seed + ' · assets ' + listAssets().length
}
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x071222)
scene.fog = new THREE.Fog(0x071222, 17, 34)

const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 120)
const keyLight = new THREE.DirectionalLight(0xffffff, 2.25)
keyLight.position.set(4, 7, 5)
scene.add(keyLight)
scene.add(new THREE.HemisphereLight(0xe4f4ff,0x4d74b9,1.05))
const rimLight = new THREE.PointLight(palette.accent, 12, 26)
rimLight.position.set(-6, 4, -6)
scene.add(rimLight)

const floorMaterial = buildAsset('material_metal', {
  rng,
  palette,
  color: 0x41658a,
  emissive: 0x183860,
  repeat: 6,
  roughness: 0.85,
  metalness: 0.05,
  emissiveIntensity: 0.05
})
const floor = new THREE.Mesh(new THREE.CircleGeometry(16, 48), floorMaterial)
floor.rotation.x = -Math.PI / 2
scene.add(floor)

// Thin illuminated lanes on the arena, distinct from the optional debug rings.
for (const radius of [2.4, 6.15, 7.85, 12.6, 15.8]) {
  const lane = new THREE.Mesh(
    new THREE.RingGeometry(radius-0.024, radius, 128),
    new THREE.MeshBasicMaterial({ color: radius>15?0x63cfff:0x375579 })
  )
  lane.rotation.x=-Math.PI/2
  lane.position.y=0.008
  scene.add(lane)
}
const guides = []
for(let i=0;i<96;i++){
  const a=i*Math.PI/48
  const x=Math.cos(a), z=Math.sin(a)
  const radius=i%8===0?8.55:8.15
  guides.push(7.95*x,0.01,7.95*z,radius*x,0.01,radius*z)
}
const ticks = new THREE.BufferGeometry()
ticks.setAttribute('position', new THREE.Float32BufferAttribute(guides,3))
scene.add(new THREE.LineSegments(ticks, new THREE.LineBasicMaterial({color:0x6395bd})))

const level = buildAsset('level_ring', { rng, palette, count: 10, radius: 7 })
const crystalGeometry = buildAsset('geometry_crystal', { rng, palette, size: 0.42, detail: 1 })
const crystalMaterial = new THREE.MeshStandardMaterial({
  color: new THREE.Color(palette.accent),
  emissive: new THREE.Color(palette.accent),
  emissiveIntensity: 0.3,
  roughness: 0.35,
  metalness: 0.1
})
const pickups = level.items.map((item) => {
  const mesh = new THREE.Mesh(crystalGeometry, crystalMaterial.clone())
  mesh.position.set(item.x, item.y, item.z)
  mesh.scale.setScalar(item.scale)
  mesh.userData.spin = item.spin
  mesh.userData.taken = false
  scene.add(mesh)
  return mesh
})

const player = new THREE.Mesh(
  THREE.CapsuleGeometry
    ? new THREE.CapsuleGeometry(0.3, 0.7, 4, 12)
    : new THREE.BoxGeometry(0.6, 1.1, 0.6),
  new THREE.MeshStandardMaterial({ color: palette.base, roughness: 0.5, metalness: 0.2 })
)
player.position.set(0, 0.6, 0)
scene.add(player)

const meshes = [player,...pickups]
const shadow = new THREE.CircleGeometry(1, 28)
const shadowMaterial=new THREE.MeshBasicMaterial({color:0x040918, transparent:true, opacity:0.55})
const shadows=meshes.map(()=>{
  const disc=new THREE.Mesh(shadow,shadowMaterial)
  disc.rotation.x=-Math.PI/2
  scene.add(disc)
  return disc
})
const pilot = objects[0]
const position = new THREE.Vector3()
const follow = new THREE.Vector3()
const keys = new Set()
let frame, score, heading, hurt, phase, collisions
let audio = null
window.__AIART_GAME_STATE__ = () => ({
  seed, frame, score, won: score===pickups.length, remaining: pickups.length-score,
  playerRange:pilot.range, position:position.toArray(), collisions:collisions.slice(-4)
})

function ensureAudio() {
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)()
  if (audio.state === 'suspended') audio.resume()
  return audio
}
function focus(active) {
  keys.clear()
  if (!active && audio) audio.suspend().catch(()=>{})
}
function reset(nextSeed) {
  seed=nextSeed
  phase=createRng(seed)()*2*Math.PI
  collisions=[]
  score=frame=hurt=heading=0
  position.set(pilot.x,pilot.y,pilot.z)
  follow.set(position.x,6.4,position.z+11)
  for(const item of pickups) item.userData.taken=false
}
function save() {
  return {
    seed,frame,score,hurt,heading,phase,collisions,position:position.clone(),follow:follow.clone(),
    taken:pickups.map(item=>item.userData.taken)
  }
}
function restore(saved) {
  ;({seed,frame,score,hurt,heading,phase,collisions}=saved)
  position.copy(saved.position)
  follow.copy(saved.follow)
  pickups.forEach((item,i)=>{item.userData.taken=saved.taken[i]})
}

window.addEventListener('blur',()=>focus(false))
window.addEventListener('keydown', (event) => {
  if(!controls.active||controls.editing||controls.replay)return
  if(event.isTrusted)ensureAudio()
  if(event.code==='KeyR')reset(seed)
  keys.add(event.key.toLowerCase())
})
window.addEventListener('keyup', event=>keys.delete(event.key.toLowerCase()))

function crystalHeight(obj) {
  return obj.y+0.12*Math.sin(phase+frame*0.047+obj.z)
}
function advance(pressed,pointer) {
  frame++
  if(pointer)heading=(pointer.x-0.5)*2.4
  const down=key=>pressed.has(key)||pressed.has(key.toLowerCase())
  let forward = Number(down('ArrowDown') || down('s')) - Number(down('ArrowUp') || down('w'))
  if(pointer?.down&&!forward)forward=Math.max(-1,Math.min(1,(pointer.y-0.5)*3))
  const strafe = Number(down('ArrowRight') || down('d')) - Number(down('ArrowLeft') || down('a'))
  const speed = 0.085 / Math.max(1,Math.hypot(strafe,forward))
  position.x += (strafe * Math.cos(heading) + forward * Math.sin(heading)) * speed
  position.z += (forward * Math.cos(heading) - strafe * Math.sin(heading)) * speed
  position.x = Math.max(-15, Math.min(15, position.x))
  position.z = Math.max(-15, Math.min(15, position.z))
  for (const item of pickups) {
    if (item.userData.taken) continue
    const obj=item.userData.object
    item.position.y=crystalHeight(obj)
    if (item.position.distanceTo(position) <= pilot.range+obj.size+obj.range) {
      item.userData.taken = true
      collisions.push({frame,a:pilot.id,b:obj.id})
      score++
      if (audio && !controls.replay) {
        sfx.pickup(audio)
        if(score===pickups.length)sfx.win(audio)
      }
    }
  }
  if (position.length() > 15.5 && hurt <= 0) {
    hurt = 1
    if (audio && !controls.replay) sfx.hurt(audio)
  }
  hurt = Math.max(0,hurt-0.01)
  follow.x += (position.x-follow.x)*0.08
  follow.z += (position.z+11-follow.z)*0.08
}

function ring(color) {
  const geometry=new THREE.RingGeometry(0.935,1,48)
  const material=new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,depthTest:false})
  const mesh=new THREE.Mesh(geometry,material)
  mesh.rotation.x=-Math.PI/2
  mesh.visible=false
  mesh.renderOrder=5
  scene.add(mesh)
  return mesh
}
const selectedRing=ring(0xffffff)
const contacts=meshes.map(()=>ring(0xffbd49))
const ranges=meshes.map(()=>ring(0x4afac2))
const path=new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3()]),
  new THREE.LineDashedMaterial({color:0xafffff,dashSize:0.3,gapSize:0.15,depthTest:false})
)
path.frustumCulled=false
path.renderOrder=4
scene.add(path)
function updateRing(r, visible, mesh, radius) {
  r.visible=visible
  if(!r.visible)return
  r.scale.setScalar(radius)
  r.position.set(mesh.position.x,0.05,mesh.position.z)
}

function draw() {
  const editing=controls.editing&&!controls.replay
  const debug=controls.debug&&!controls.replay
  // Compare identical camera framing even when the baseline player is hidden
  // or the live viewport is narrow. Restore the user's view after replay.
  const w = controls.replay?640:Math.max(1,canvas.clientWidth)
  const h = controls.replay?360:Math.max(1,canvas.clientHeight)
  canvas.style.objectFit=controls.replay?'contain':'fill'
  if (renderer.domElement.width!==Math.floor(w*renderer.getPixelRatio()) ||
    renderer.domElement.height!==Math.floor(h*renderer.getPixelRatio())) renderer.setSize(w,h,false)
  camera.aspect=w/h
  camera.updateProjectionMatrix()
  if(editing) {
    player.position.set(pilot.x,pilot.y,pilot.z)
    camera.position.set(0,13/Math.min(1,w/h),9)
    camera.lookAt(0,0,0)
  } else {
    player.position.copy(position)
    camera.position.copy(follow)
    camera.lookAt(position.x,position.y+0.4,position.z)
  }
  player.rotation.y=heading
  selectedRing.visible=false
  let closest
  meshes.forEach((mesh,index)=>{
    const config=objects[index]
    mesh.visible=editing||!mesh.userData.taken
    const disc=shadows[index]
    disc.visible=mesh.visible
    disc.position.set(mesh.position.x,0.02,mesh.position.z)
    disc.scale.setScalar(config.size*1.22)
    if(index){
      mesh.position.y=editing?config.y:crystalHeight(config)
      mesh.rotation.y=mesh.userData.spin*frame*0.02
      if(mesh.visible&&(!closest || mesh.position.distanceToSquared(player.position)<closest.position.distanceToSquared(player.position)))closest=mesh
    }
    if(editing&&config.id===controls.selected)updateRing(selectedRing,true,mesh,config.size+0.18)
    updateRing(contacts[index],debug&&mesh.visible,mesh,config.size)
    updateRing(ranges[index],debug&&mesh.visible&&config.range>0,mesh,config.range+(index?config.size:0))
  })
  path.visible=debug&&!!closest
  if(path.visible){
    path.geometry.setFromPoints([player.position,closest.position])
    path.computeLineDistances()
  }
  const label=(score===pickups.length?'Complete · ':'')+'Crystals   '+score+' / '+pickups.length
  if(hud && hud.textContent!==label)hud.textContent=label
  renderer.render(scene, camera)
}

function apply(item,old) {
  const mesh=meshes[objects.indexOf(item)]
  mesh.userData.object=item
  if(mesh===player){
    if(old.x!==item.x||old.y!==item.y||old.z!==item.z){
      position.set(item.x,item.y,item.z)
      follow.set(position.x,6.4,position.z+11)
    }
  }else mesh.position.set(item.x,item.y,item.z)
  mesh.scale.setScalar(item.size/(mesh===player?0.3:0.42))
  const material=mesh.material
  material.color.set(item.color)
  if(mesh!==player)material.emissive.set(item.color)
  if(old.texture!==item.texture) {
    material.map?.dispose()
    material.map=null
    if(item.texture) {
      material.map=new THREE.TextureLoader().load(item.texture)
      material.map.colorSpace=THREE.SRGBColorSpace
    }
    material.needsUpdate=true
  }
}

const rays=new THREE.Raycaster()
function aim(event){
  const rect=canvas.getBoundingClientRect()
  rays.setFromCamera({
    x:2*(event.clientX-rect.left)/Math.max(1,rect.width)-1,
    y:1-2*(event.clientY-rect.top)/Math.max(1,rect.height)
  },camera)
}
function pick(event) {
  aim(event)
  return rays.intersectObjects(meshes,false)[0]?.object.userData.object
}
function point(event,item){
  aim(event)
  const p=rays.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-item.y),new THREE.Vector3())
  return p&&{x:p.x,y:item.y,z:p.z}
}
function inspect(p,id){
  if(p)rays.setFromCamera({x:p.x*2-1,y:1-p.y*2},camera)
  const mesh=p?rays.intersectObjects(meshes.filter(m=>m.visible),false)[0]?.object:
    meshes.find(m=>m.visible&&m.userData.object.id===id)
  if(!mesh)return
  const {x,y,z}=mesh.position
  return {...mesh.userData.object,x,y,z}
}

reset(seed)
for(const item of objects) apply(item,{})
installStudio(canvas,{keys,reset,save,restore,draw,advance,apply,point,pick,focus,inspect})
`
