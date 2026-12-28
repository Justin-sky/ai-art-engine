import { createApp } from 'vue'
import { createPinia } from 'pinia'
import router from './router'
import i18n, { initLocaleFromSettings } from './i18n'
import { startEditorRuntime } from './editor/runtime'
import { initEditorPreferences } from './editor/preferences'
import { restoreStartupState } from './restoreStartupState'
import 'dockview-vue/dist/styles/dockview.css'
import './styles/main.css'

async function bootstrap(): Promise<void> {
  await initLocaleFromSettings()
  await initEditorPreferences()
  await startEditorRuntime()
  const { default: App } = await import('./App.vue')
  const app = createApp(App)
  app.use(createPinia())
  app.use(router)
  app.use(i18n)
  // Resolve the requested window before mounting the chat and its event subscriptions.
  await router.isReady()
  await restoreStartupState(router)
  app.mount('#app')
}

void bootstrap()
