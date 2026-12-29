import { readonly, ref } from 'vue'
import type { AppSettings, CanvasScenePaletteId } from '@shared/domain'
import {
  STAGE_CONTROL_DEFAULTS,
  normalizeCanvasScenePalette,
  normalizeStageControls,
  type StageControlPreferences
} from '@shared/domain'

const autoSaveEnabled = ref(false)
const autoSaveIntervalSec = ref(30)
const chatSuggestionsEnabled = ref(true)
const canvasVfxEnabled = ref(true)
const weatherSystemEnabled = ref(true)
const weatherSfxEnabled = ref(true)
const weatherBgmEnabled = ref(true)
const canvasPalette = ref<CanvasScenePaletteId>('classic')
const appTheme = ref<'dark' | 'light'>('dark')

/**
 * 3D 视口（导演台）操控灵敏度。
 *
 * 用 `ref` 而不是普通对象：设置页保存时会再次调 `applyEditorPreferences`，
 * 导演台读到的是**最新值**，所以拖动滑块后无需重开视口 —— 下一次拖拽 / 推拉就生效。
 * 导演侧请用 `stageControlPreferences.xxx.value` 读当前值（不要解构成常量）。
 */
const stageControlPreferences = ref<StageControlPreferences>({ ...STAGE_CONTROL_DEFAULTS })

export const editorPreferences = {
  autoSaveEnabled: readonly(autoSaveEnabled),
  autoSaveIntervalSec: readonly(autoSaveIntervalSec),
  chatSuggestionsEnabled: readonly(chatSuggestionsEnabled),
  canvasVfxEnabled: readonly(canvasVfxEnabled),
  weatherSystemEnabled: readonly(weatherSystemEnabled),
  weatherSfxEnabled: readonly(weatherSfxEnabled),
  weatherBgmEnabled: readonly(weatherBgmEnabled),
  canvasPalette: readonly(canvasPalette)
}

export function setCanvasVfxEnabled(enabled: boolean): void {
  const next = enabled !== false
  canvasVfxEnabled.value = next
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.canvasVfx = next ? 'on' : 'off'
  }
}

export function setWeatherSystemEnabled(enabled: boolean): void {
  const next = enabled !== false
  weatherSystemEnabled.value = next
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.weatherSystem = next ? 'on' : 'off'
  }
}

export function setWeatherSfxEnabled(enabled: boolean): void {
  weatherSfxEnabled.value = enabled !== false
}

export function setWeatherBgmEnabled(enabled: boolean): void {
  weatherBgmEnabled.value = enabled !== false
}

export function setCanvasPalette(palette: CanvasScenePaletteId): void {
  const next = normalizeCanvasScenePalette(palette)
  canvasPalette.value = next
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.canvasPalette = next
  }
}

/** 3D 视口灵敏度（只读；见上方说明，别把 `.value` 缓存到模块级常量里） */
export const stageControls = readonly(stageControlPreferences)

/**
 * 预览式更新（只改内存里的偏好，不落盘）。
 *
 * 导演台浮层拖动滑块时用它：导演台是实时读偏好的，所以这边一改、下一次拖拽/滚轮
 * 就按新灵敏度走 —— 不用等写盘。落盘另走 `persistStageControls`。
 */
export function setStageControls(next: StageControlPreferences): void {
  stageControlPreferences.value = normalizeStageControls(next)
}

export const themePreference = readonly(appTheme)

/** 将主题应用到 document（CSS 变量靠 [data-theme]） */
export function applyAppTheme(theme: 'dark' | 'light'): void {
  const next = theme === 'light' ? 'light' : 'dark'
  appTheme.value = next
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = next
  }
}

export function applyEditorPreferences(settings: AppSettings): void {
  autoSaveEnabled.value = !!settings.editor?.autoSaveEnabled
  autoSaveIntervalSec.value = Math.min(
    3600,
    Math.max(1, Math.round(settings.editor?.autoSaveIntervalSec || 30))
  )
  chatSuggestionsEnabled.value = settings.editor?.chatSuggestionsEnabled !== false
  setCanvasVfxEnabled(settings.editor?.canvasVfxEnabled !== false)
  setWeatherSystemEnabled(settings.editor?.weatherSystemEnabled !== false)
  setWeatherSfxEnabled(settings.editor?.weatherSfxEnabled !== false)
  setWeatherBgmEnabled(settings.editor?.weatherBgmEnabled !== false)
  setCanvasPalette(normalizeCanvasScenePalette(settings.editor?.canvasPalette))
  // 灵敏度按区间钳制：手改过 settings.json 的脏值不该让视口「拖不动」
  stageControlPreferences.value = normalizeStageControls(settings.editor?.stage)
  applyAppTheme(settings.theme === 'light' ? 'light' : 'dark')
}

export async function initEditorPreferences(): Promise<void> {
  try {
    if (typeof window.studio?.getSettings !== 'function') return
    applyEditorPreferences(await window.studio.getSettings())
  } catch (error) {
    console.warn('[preferences] init skipped:', error)
  }
}
