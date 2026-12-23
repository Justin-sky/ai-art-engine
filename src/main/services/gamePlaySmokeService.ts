/**
 * 试玩门禁：把 cook 出来的单文件游戏在**隐藏窗口**里真跑几秒，抓硬问题。
 *
 * 为什么值得做：cook 成功 ≠ 能跑。用户点「试玩」看到白屏 / 黑屏时，我们此前只能靠人眼
 * 发现，agent 也拿不到任何反馈；这里把「未捕获异常 / 加载失败 / 渲染进程崩溃 / 黑屏 /
 * 画面静止」折成一份结构化报告，随 `gameplay_job_status` 回到 agent，让它自己决定改一轮。
 *
 * 边界（刻意为之）：
 * - **不做自动修复轮**：报告只描述问题，改不改、改几轮由 agent 与用户决定；
 * - 隔离的内存会话只加载单文件候选，禁止页面跳转、弹窗和外部资源请求。
 * - 隐藏窗口通过 `capturePage()` 采样，区分未采集到画面、黑屏和画面静止。
 *   无帧和黑屏都会阻止发布，画面静止则提示人工确认。
 */
import { BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  evaluateGamePlaySmoke,
  gamePlayJobError,
  type GamePlaySmokeReport,
  type GamePlaySmokeSample
} from '@shared/gamePlayJob'
import { projectService } from './projectService'

/** 采样节奏：首帧多等一点（等首帧渲染与资源初始化），之后每 450ms 采一帧 */
const FIRST_SAMPLE_DELAY_MS = 900
const SAMPLE_INTERVAL_MS = 450
const SAMPLE_COUNT = 5
/** 采样点步长：按像素抽样算亮度与指纹，不逐像素遍历（960×540 下约 5k 个采样点） */
const PIXEL_STRIDE = 101
const MAX_ERROR_LINES = 8
const SMOKE_TIMEOUT_MS = 12000
const WINDOW_WIDTH = 960
const WINDOW_HEIGHT = 540

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** BGRA 位图 → 亮度均值 + 采样指纹；拿不到像素返回 null */
function sampleBitmap(bitmap: Buffer): GamePlaySmokeSample | null {
  if (!bitmap || bitmap.length < 4) return null
  let sum = 0
  let count = 0
  let hash = 2166136261 >>> 0
  const step = PIXEL_STRIDE * 4
  for (let offset = 0; offset + 3 < bitmap.length; offset += step) {
    const blue = bitmap[offset] ?? 0
    const green = bitmap[offset + 1] ?? 0
    const red = bitmap[offset + 2] ?? 0
    // ITU-R BT.601 亮度：够用来判「整屏黑」与「画面有没有变」
    sum += 0.299 * red + 0.587 * green + 0.114 * blue
    count += 1
    hash ^= (red << 16) | (green << 8) | blue
    hash = Math.imul(hash, 16777619) >>> 0
  }
  if (!count) return null
  return { meanLuma: sum / count, hash: hash.toString(16), pixels: count }
}

/** 采样期间给一点合成输入：让「等输入才动」的游戏也有机会露出手脚（失败不影响结论） */
function nudgeInput(win: BrowserWindow, index: number): void {
  try {
    const keys = ['w', 'ArrowRight', ' ']
    const keyCode = keys[index % keys.length] ?? 'w'
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode })
  } catch {
    // 隐藏窗口不接受合成输入时忽略即可
  }
}

function describeLoadFailure(errorCode: number, errorDescription: string): string {
  return `加载失败（${errorCode} ${errorDescription || 'unknown'}）：单文件可能不是自包含的（ES 模块 / 相对引用）或 HTML 语法有误`
}

/**
 * 跑一次试玩门禁。`htmlRelativePath` 必须是工程内相对路径（工具入参来自模型，不能当任意路径读取器）。
 */
export async function runGamePlaySmokeTest(input: {
  htmlRelativePath: string
  /** 采样总数覆盖（测试用） */
  sampleCount?: number
}): Promise<GamePlaySmokeReport> {
  const startedAt = Date.now()
  const root = projectService.getRoot()
  const rel = String(input.htmlRelativePath ?? '')
    .trim()
    .replace(/\\/g, '/')
  if (!rel || isAbsolute(rel) || rel.includes('..') || !/\.html?$/i.test(rel))
    throw new Error(gamePlayJobError('BAD_PROJECT'))
  const abs = join(realpathSync.native(root), ...rel.split('/'))
  if (!existsSync(abs)) throw new Error(gamePlayJobError('NO_BUILD'))
  if (relative(abs, realpathSync.native(abs)) || !statSync(abs).isFile())
    throw new Error(gamePlayJobError('BAD_PROJECT'))

  const errors: string[] = []
  const warnings: string[] = []
  const samples: GamePlaySmokeSample[] = []

  const win = new BrowserWindow({
    show: false,
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    backgroundColor: '#000000',
    webPreferences: {
      // A fresh in-memory partition keeps these rules off the workspace and
      // prevents candidate pages from accessing its session or local protocols.
      partition: 'game-smoke-' + randomUUID(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      disableDialogs: true,
      // 隐藏窗口也要持续出帧，否则 rAF 被节流、采样全是同一张图
      // （`paintWhenInitiallyHidden` 默认为真，无需显式设置）
      backgroundThrottling: false
    }
  })

  const pushError = (line: string): void => {
    const text = line.slice(0, 1000).trim()
    if (!text || errors.includes(text) || errors.length >= MAX_ERROR_LINES) return
    errors.push(text)
  }

  const contents = win.webContents
  const session = contents.session
  const entry = pathToFileURL(abs).href
  contents.setAudioMuted(true)
  contents.setWindowOpenHandler(() => {
    pushError('试玩不允许打开新窗口')
    return { action: 'deny' }
  })
  contents.on('will-frame-navigate', (event) => {
    event.preventDefault()
    pushError('试玩不允许跳转页面')
  })
  session.setPermissionCheckHandler(() => false)
  session.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))
  const blockDownload = (event: Electron.Event): void => {
    event.preventDefault()
    pushError('试玩不允许下载文件')
  }
  session.on('will-download', blockDownload)
  session.webRequest.onBeforeRequest((details, respond) => {
    const allowed =
      (details.resourceType === 'mainFrame' && details.url === entry) ||
      details.url.startsWith('data:') ||
      details.url.startsWith('blob:')
    if (!allowed) pushError('试玩仅允许内联资源，已拦截外部请求：' + details.resourceType)
    respond({ cancel: !allowed })
  })
  contents.on('console-message', (event) => {
    if (event.level === 'error') pushError(event.message)
  })
  contents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    pushError(describeLoadFailure(errorCode, errorDescription))
  })
  contents.on('render-process-gone', (_event, details) => {
    pushError(`渲染进程退出（${details.reason}）：可能是显存 / WebGL 上下文创建失败`)
  })
  contents.on('unresponsive', () => {
    pushError('渲染进程无响应：主循环里可能有死循环或同步阻塞')
  })

  async function sampleFrames(): Promise<void> {
    await win.loadFile(abs)
    const total = Math.min(SAMPLE_COUNT, Math.max(1, input.sampleCount ?? SAMPLE_COUNT))
    for (let index = 0; index < total; index += 1) {
      await delay(index === 0 ? FIRST_SAMPLE_DELAY_MS : SAMPLE_INTERVAL_MS)
      if (win.isDestroyed() || contents.isCrashed()) return
      if (index > 0) nudgeInput(win, index)
      try {
        const image = await contents.capturePage(undefined, { stayHidden: true })
        const sample = image.isEmpty() ? null : sampleBitmap(image.toBitmap())
        if (sample) samples.push(sample)
      } catch (error) {
        warnings.push(
          `第 ${index + 1} 帧截图失败：${error instanceof Error ? error.message : String(error)}`
        )
      }
    }
  }

  // A sync loop can stall both loadFile and capturePage. Keep the deadline on
  // the main process and destroy the isolated window even when neither settles.
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('试玩超时，请检查主循环或资源加载')),
        SMOKE_TIMEOUT_MS
      )
    })
    await Promise.race([sampleFrames(), timeout])
  } catch (error) {
    pushError(`试玩窗口异常：${error instanceof Error ? error.message : String(error)}`)
  } finally {
    clearTimeout(timer)
    if (!win.isDestroyed()) win.destroy()
    session.webRequest.onBeforeRequest(null)
    session.off('will-download', blockDownload)
  }

  if (!samples.length && !errors.length) {
    warnings.push('没能截到任何帧：隐藏窗口截图不可用时无法判断画面，仅报告已采集到的错误')
  }

  return evaluateGamePlaySmoke({
    errors,
    warnings,
    samples,
    durationMs: Date.now() - startedAt,
    htmlRelativePath: rel
  })
}
