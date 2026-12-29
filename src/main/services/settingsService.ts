import { BrowserWindow, nativeTheme, type BrowserWindowConstructorOptions } from 'electron'
import Store from 'electron-store'
import {
  DEFAULT_SETTINGS,
  normalizeBlenderMcpSettings,
  normalizeCanvasScenePalette,
  normalizeStageControls,
  type AppSettings
} from '@shared/domain'
import { normalizeModelsSettings } from '@shared/modelProvider'
import { normalizeObjectStorageSettings } from '@shared/objectStorage'
import { normalizeSearchSettings } from '@shared/searchProvider'
import { ensureBuiltinExternalMcpServers, normalizeExternalMcpServers } from '@shared/externalMcp'

export type WindowChromeColors = {
  background: string
  overlay: string
  symbol: string
}

function chromeColorsForTheme(theme: 'dark' | 'light'): WindowChromeColors {
  const light = theme === 'light'
  return {
    background: light ? '#f0f2f5' : '#141516',
    overlay: light ? '#ffffff' : '#1c1e21',
    symbol: light ? '#1a1d21' : '#e8eaed'
  }
}

function applyChromeToWindow(win: BrowserWindow, chrome: WindowChromeColors): void {
  if (win.isDestroyed()) return
  win.setBackgroundColor(chrome.background)
  if (process.platform !== 'win32') return
  try {
    win.setTitleBarOverlay({
      color: chrome.overlay,
      symbolColor: chrome.symbol,
      height: 40
    })
  } catch {
    /* 未启用 overlay 的窗口忽略 */
  }
}

type StoreSchema = {
  settings: AppSettings
  recentProjects: string[]
  lastStudioProject: { configPath: string; id: string } | null
}

function syncNativeThemeSource(theme: 'dark' | 'light'): void {
  try {
    if (nativeTheme && typeof nativeTheme === 'object' && 'themeSource' in nativeTheme) {
      nativeTheme.themeSource = theme
    }
  } catch {
    /* 测试环境或未就绪时忽略 */
  }
}

class SettingsService {
  private store: Store<StoreSchema> | null = null

  init(): void {
    this.store = new Store<StoreSchema>({
      name: 'aiartengine-settings',
      defaults: {
        settings: DEFAULT_SETTINGS,
        recentProjects: [] as string[],
        lastStudioProject: null
      }
    })
    syncNativeThemeSource(this.get().theme === 'light' ? 'light' : 'dark')
  }

  private ensure(): Store<StoreSchema> {
    if (!this.store) this.init()
    return this.store!
  }

  get(): AppSettings {
    const saved = this.ensure().get('settings') as Partial<AppSettings> & {
      workflowMarket?: { source?: string }
    }
    const rawMarketSource = saved.skillMarket?.source ?? saved.workflowMarket?.source
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      editor: {
        ...DEFAULT_SETTINGS.editor,
        ...(saved.editor ?? {}),
        chatSuggestionsEnabled: saved.editor?.chatSuggestionsEnabled !== false,
        canvasVfxEnabled: saved.editor?.canvasVfxEnabled !== false,
        weatherSystemEnabled: saved.editor?.weatherSystemEnabled !== false,
        weatherSfxEnabled: saved.editor?.weatherSfxEnabled !== false,
        weatherBgmEnabled: saved.editor?.weatherBgmEnabled !== false,
        canvasPalette: normalizeCanvasScenePalette(saved.editor?.canvasPalette),
        // 读盘也钳一次：手改过 settings.json 的脏值不该直接进渲染层
        stage: normalizeStageControls(saved.editor?.stage)
      },
      models: normalizeModelsSettings(saved.models ?? DEFAULT_SETTINGS.models),
      search: normalizeSearchSettings(saved.search ?? DEFAULT_SETTINGS.search),
      objectStorage: normalizeObjectStorageSettings(
        saved.objectStorage ?? DEFAULT_SETTINGS.objectStorage
      ),
      seedance: {
        ...DEFAULT_SETTINGS.seedance,
        ...(saved.seedance ?? {})
      },
      llm: {
        ...DEFAULT_SETTINGS.llm,
        ...(saved.llm ?? {})
      },
      yolo: {
        ...DEFAULT_SETTINGS.yolo,
        ...(saved.yolo ?? {})
      },
      whisper: {
        ...DEFAULT_SETTINGS.whisper!,
        ...(saved.whisper ?? {})
      },
      blenderMcp: normalizeBlenderMcpSettings(saved.blenderMcp),
      // 读盘也归一：手改 settings.json 的脏值（非法 id / 重复 id / 越界超时）不该进渲染层，并确保内置预置 MCP（如 rea）就位
      externalMcp: ensureBuiltinExternalMcpServers(normalizeExternalMcpServers(saved.externalMcp)),
      skillMarket: {
        source: typeof rawMarketSource === 'string' ? rawMarketSource.trim() : ''
      },
      // 只认显式 true：脏值 / 缺字段一律按「不自动运行」处理（自动运行会立刻产生模型费用）
      gameOneSentenceAutoRun: saved.gameOneSentenceAutoRun === true
    }
  }

  set(settings: AppSettings): AppSettings {
    const normalized: AppSettings = {
      ...settings,
      editor: {
        autoSaveEnabled: !!settings.editor?.autoSaveEnabled,
        autoSaveIntervalSec: Math.min(
          3600,
          Math.max(1, Math.round(settings.editor?.autoSaveIntervalSec || 30))
        ),
        chatSuggestionsEnabled: settings.editor?.chatSuggestionsEnabled !== false,
        canvasVfxEnabled: settings.editor?.canvasVfxEnabled !== false,
        weatherSystemEnabled: settings.editor?.weatherSystemEnabled !== false,
        weatherSfxEnabled: settings.editor?.weatherSfxEnabled !== false,
        weatherBgmEnabled: settings.editor?.weatherBgmEnabled !== false,
        canvasPalette: normalizeCanvasScenePalette(settings.editor?.canvasPalette),
        // 落盘前钳到合法区间：脏值（手改 settings.json / 旧版本缺字段）不该让视口拖不动
        stage: normalizeStageControls(settings.editor?.stage)
      },
      models: normalizeModelsSettings(settings.models),
      search: normalizeSearchSettings(settings.search),
      objectStorage: normalizeObjectStorageSettings(settings.objectStorage),
      yolo: {
        ...DEFAULT_SETTINGS.yolo,
        ...(settings.yolo ?? {})
      },
      whisper: {
        ...DEFAULT_SETTINGS.whisper!,
        ...(settings.whisper ?? {})
      },
      blenderMcp: normalizeBlenderMcpSettings(settings.blenderMcp),
      externalMcp: ensureBuiltinExternalMcpServers(
        normalizeExternalMcpServers(settings.externalMcp)
      ),
      skillMarket: {
        source:
          typeof settings.skillMarket?.source === 'string' ? settings.skillMarket.source.trim() : ''
      },
      gameOneSentenceAutoRun: settings.gameOneSentenceAutoRun === true
    }
    this.ensure().set('settings', normalized)
    this.syncWindowChrome()
    return normalized
  }

  windowChromeColors(): WindowChromeColors {
    return chromeColorsForTheme(this.get().theme === 'light' ? 'light' : 'dark')
  }

  /** 创建窗口时用的标题栏 / 底色选项（随当前主题） */
  windowChromeOptions(): Pick<
    BrowserWindowConstructorOptions,
    'backgroundColor' | 'titleBarStyle' | 'trafficLightPosition' | 'titleBarOverlay'
  > {
    const chrome = this.windowChromeColors()
    return {
      backgroundColor: chrome.background,
      titleBarStyle: 'hidden',
      ...(process.platform === 'darwin'
        ? { trafficLightPosition: { x: 14, y: 12 } }
        : {
            titleBarOverlay: {
              color: chrome.overlay,
              symbolColor: chrome.symbol,
              height: 40
            }
          })
    }
  }

  /** 按当前设置同步窗口底色 / Win 标题栏叠加色 / 原生系统 Tooltip 主题 */
  syncWindowChrome(): void {
    const theme = this.get().theme === 'light' ? 'light' : 'dark'
    syncNativeThemeSource(theme)
    const chrome = chromeColorsForTheme(theme)
    for (const win of BrowserWindow.getAllWindows()) {
      applyChromeToWindow(win, chrome)
    }
  }

  /** 新建窗口时立即套用主题标题栏色 */
  /**
   * 覆盖某个窗口的底色与 Win 叠加标题栏配色。
   *
   * **它不能代替 `windowChromeOptions()`**：叠加标题栏要求窗口**创建时**就
   * `titleBarStyle: 'hidden'`，创建后再调 `setTitleBarOverlay` 对已经带原生标题栏的
   * 窗口无效（不报错，只是不生效）。新开窗口时两处都要用，见 `marketplaceWindow.ts`。
   */
  applyChromeToWindow(win: BrowserWindow): void {
    applyChromeToWindow(win, this.windowChromeColors())
  }

  getRecent(): string[] {
    return this.ensure().get('recentProjects')
  }

  getLastStudioProject(): StoreSchema['lastStudioProject'] {
    return this.ensure().get('lastStudioProject')
  }

  setLastStudioProject(project: StoreSchema['lastStudioProject']): void {
    this.ensure().set('lastStudioProject', project)
  }

  addRecent(projectJsonPath: string): void {
    const list = this.getRecent().filter((p) => p !== projectJsonPath)
    list.unshift(projectJsonPath)
    this.ensure().set('recentProjects', list.slice(0, 12))
  }

  removeRecent(projectJsonPath: string): string[] {
    const list = this.getRecent().filter((p) => p !== projectJsonPath)
    this.ensure().set('recentProjects', list)
    return list
  }
}

export const settingsService = new SettingsService()
