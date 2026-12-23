import { app, BrowserWindow, Menu, protocol } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { registerIpcHandlers } from './ipc'
import { startMcpServer, stopMcpServer } from './services/mcpServerService'
import { startMainRuntime } from './runtime'
import { setAppErrorLocaleResolver } from '@shared/errors/appError'
import { settingsService } from './services/settingsService'
import { updateService } from './services/updateService'
import { yoloService } from './yolo/yoloService'
import { handleStudioMediaRequest } from './studioMediaProtocol'
import { handleStudioGameplayRequest } from './studioGameplayProtocol'
import { resolveAppIconPath } from './appIcon'
import { markSmokeRuntimeStarted, signalSmokeReady } from './smokeReady'
import { setMainWindowRef } from './mainWindowRef'
import { abortScreenRecording } from './services/screenRecordService'
import { gpuShaderCacheSwitches } from './services/gpuShaderCachePolicy'
import { installWindowOpenHandler } from './windowOpenPolicy'
import { installMainProcessNetworkResilience } from './services/systemProxyTransport'

installMainProcessNetworkResilience()

// 必须在 app ready 之前追加，否则 Chromium 已经建完缓存（见 gpuShaderCachePolicy 注释）
for (const gpuSwitch of gpuShaderCacheSwitches()) {
  app.commandLine.appendSwitch(gpuSwitch)
}

/** 当前主窗口；second-instance 时要把它顶到前面，故需在模块级持有 */
let mainWindow: BrowserWindow | null = null

const hasSingleInstanceLock = app.requestSingleInstanceLock()

/**
 * 第二个实例只负责把已有窗口顶到前面，然后自行退出。
 *
 * 不加锁时两个实例会共用同一个 <userData> 抢缓存目录：先启动的实例已经打开并持有
 * Cache / Network / GPU 相关目录，后启动的那个要移动或重建它们，于是刷
 *
 *   Unable to move the cache: 拒绝访问。(0x5)
 *   Unable to create cache / Gpu Cache Creation failed: -2
 *
 * 单实例锁是 Electron 的标准做法，也是桌面应用该有的行为；锁要在 app ready 之前拿，
 * 否则此时第二个实例已经把缓存目录动过一遍了。
 */
if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })
}

// Keep CSP enforcement for both schemes. The renderer explicitly allows studio-media
// for assets and studio-gameplay for frames. A protocol-wide bypass would also grant
// local file access to games that explicitly disallow that scheme in their own CSP.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'studio-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true
    }
  },
  {
    // 可玩 HTML iframe：不继承主窗口 script-src 'self'，允许内联试玩脚本
    scheme: 'studio-gameplay',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
])

function registerMediaProtocol(): void {
  protocol.handle('studio-media', (request) => handleStudioMediaRequest(request))
  protocol.handle('studio-gameplay', (request) => handleStudioGameplayRequest(request))
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    title: 'AIArtEngine',
    icon: resolveAppIconPath(),
    ...settingsService.windowChromeOptions(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow = window
  // 登记给服务层（界面录制要按窗口捕获）：服务不能反向 import 入口，见 mainWindowRef
  setMainWindowRef(window)
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
    setMainWindowRef(null)
  })

  window.on('ready-to-show', () => {
    window.show()
    window.focus()
    signalSmokeReady('window-ready-to-show')
  })

  // Fallback: ensure window becomes visible even if ready-to-show is missed
  setTimeout(() => {
    if (!window.isDestroyed() && !window.isVisible()) {
      window.show()
      window.focus()
    }
  }, 2500)

  window.webContents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    // -3 = ERR_ABORTED：子框架（如可玩沙盒 iframe）加载中被新地址替换 / 旧文档被释放，属预期，不当错误刷屏
    if (code === -3 && !isMainFrame) return
    console.error('[did-fail-load]', code, desc, url)
  })

  // 渲染主文档加载完成即视为可服务（比 ready-to-show 更可靠，headless/CI 下同样触发）
  window.webContents.on('did-finish-load', () => {
    signalSmokeReady('renderer-loaded')
  })

  window.webContents.on('console-message', (event) => {
    const level = typeof event.level === 'number' ? event.level : 0
    if (level >= 2) {
      console.error('[renderer]', event.message)
    }
  })

  installWindowOpenHandler(window)

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(async () => {
  /**
   * 没抢到单实例锁的进程**必须在这里止步**。
   *
   * 上面那句 `app.quit()` 只是请求退出，**不会中断模块继续执行** —— 于是抢锁失败的第二个实例
   * 照样跑完整个启动流程：注册运行时与 IPC、创建窗口（用户会看到窗口一闪）、写共享的
   * userData，并且**启动自己的 MCP 服务**。后者是实测到的真故障：它抢占下一个空闲端口后
   * 把 `<userData>/mcp.json` 覆写成「自己的 pid + 那个端口」，随即退出释放端口 ——
   * 于是那个文件指向一个没人监听的地址，外部 MCP 客户端照它连必然失败。
   */
  if (!hasSingleInstanceLock) return

  electronApp.setAppUserModelId('com.aiartengine.app')
  Menu.setApplicationMenu(null)
  registerMediaProtocol()
  settingsService.init()
  setAppErrorLocaleResolver(() => settingsService.get().language)
  await startMainRuntime()
  markSmokeRuntimeStarted()
  registerIpcHandlers()
  await startMcpServer()
  updateService.init()

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
    settingsService.applyChromeToWindow(window)
  })

  createWindow()
  settingsService.syncWindowChrome()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  stopMcpServer()
  yoloService.stop()
  // 录制中途退出：清掉定时器与临时帧目录（不留几百 MB 的孤儿文件）
  abortScreenRecording()
})
