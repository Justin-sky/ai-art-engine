<template>
  <div v-if="isChatGroup" class="editor-dock-right-actions">
    <button
      v-if="isChatOnly && !isChatFullscreen"
      type="button"
      class="chat-workspace-toggle"
      :title="t('studio.panel.showWorkspace')"
      :aria-label="t('studio.panel.showWorkspace')"
      @pointerdown.stop
      @mousedown.stop
      @dblclick.stop
      @click.stop="setWorkspaceVisible(true)"
    >
      <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
        <rect
          x="1.5"
          y="2.5"
          width="13"
          height="11"
          rx="2"
          stroke="currentColor"
          stroke-width="1.3"
        />
        <rect x="5" y="4" width="6" height="8" rx="0.6" fill="currentColor" />
      </svg>
    </button>
    <button
      type="button"
      class="chat-tab-settings-btn"
      :title="t('settings.title')"
      :aria-label="t('settings.title')"
      @pointerdown.stop
      @mousedown.stop
      @dblclick.stop
      @click.stop="openSettingsPanel()"
    >
      <SettingsGearIcon :size="12" />
    </button>
    <button
      type="button"
      class="chat-tab-fullscreen-btn"
      :class="{ 'is-active': isChatFullscreen }"
      :title="buttonTitle"
      :aria-label="buttonTitle"
      :aria-pressed="isChatFullscreen"
      @pointerdown.stop
      @mousedown.stop
      @dblclick.stop
      @click.stop="onToggle"
    >
      <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
        <path
          v-if="!isChatFullscreen"
          d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"
          stroke="currentColor"
          stroke-width="1.45"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <path
          v-else
          d="M6 2.5V6H2.5M10 2.5V6h3.5M13.5 10H10v3.5M2.5 10H6v3.5"
          stroke="currentColor"
          stroke-width="1.45"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { DockviewGroupPanel, IDockviewPanel } from 'dockview-vue'
import { useSettingsPanelNavigator } from '../composables/useSettingsPanelNavigator'
import { useStudioI18n } from '../composables/useStudioI18n'
import { useWorkspaceFullscreen } from '../composables/useWorkspaceFullscreen'
import SettingsGearIcon from './icons/SettingsGearIcon.vue'

type HeaderActionParams = {
  group?: DockviewGroupPanel
  activePanel?: IDockviewPanel
  panels?: readonly IDockviewPanel[]
}

const props = defineProps<{
  params: HeaderActionParams
}>()

const { t } = useStudioI18n()
const { openSettingsPanel } = useSettingsPanelNavigator()
const { isChatFullscreen, toggleChatFullscreen, isChatOnly, setWorkspaceVisible } =
  useWorkspaceFullscreen()

const groupRef = shallowRef<DockviewGroupPanel | null>(null)
const activePanelId = ref('')
let groupDisposables: Array<{ dispose(): void }> = []

function clearGroupDisposables(): void {
  for (const d of groupDisposables) {
    d.dispose()
  }
  groupDisposables = []
}

function syncFromGroup(group: DockviewGroupPanel | null): void {
  if (!group) return
  activePanelId.value = group.activePanel?.id ?? ''
}

function attachGroup(group: DockviewGroupPanel | undefined): void {
  if (!group || group === groupRef.value) return
  clearGroupDisposables()
  groupRef.value = group
  syncFromGroup(group)
  groupDisposables.push(
    group.api.onDidActivePanelChange(() => syncFromGroup(group)),
    group.model.onDidAddPanel(() => syncFromGroup(group)),
    group.model.onDidRemovePanel(() => syncFromGroup(group))
  )
}

watch(
  () => props.params?.group,
  (group) => {
    if (group) {
      attachGroup(group)
    } else if (groupRef.value) {
      syncFromGroup(groupRef.value)
    }
  },
  { immediate: true }
)

watch(
  () => props.params?.activePanel?.id,
  (id) => {
    if (typeof id === 'string') {
      activePanelId.value = id
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  clearGroupDisposables()
})

const isChatGroup = computed(() => activePanelId.value === 'chat')

const buttonTitle = computed(() =>
  isChatFullscreen.value ? t('studio.fullscreen.exit') : t('studio.fullscreen.enter')
)

function onToggle(): void {
  toggleChatFullscreen()
}
</script>

<style scoped>
.editor-dock-right-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 100%;
  padding-right: 6px;
}

.chat-workspace-toggle,
.chat-tab-settings-btn,
.chat-tab-fullscreen-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 5px;
  background: var(--bg-elevated);
  color: var(--text-muted);
  flex-shrink: 0;
  cursor: pointer;
  transition:
    color 0.14s ease,
    background 0.14s ease,
    border-color 0.14s ease;
}

.chat-workspace-toggle:hover,
.chat-tab-settings-btn:hover,
.chat-tab-fullscreen-btn:hover {
  color: var(--text);
  background: var(--bg-hover);
  border-color: color-mix(in srgb, var(--text) 24%, var(--border));
}

.chat-tab-settings-btn .settings-gear-icon {
  color: inherit;
}

.chat-tab-fullscreen-btn.is-active {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 14%, var(--bg-elevated));
  border-color: var(--accent);
}

.editor-dock-right-actions svg {
  flex-shrink: 0;
  display: block;
}
</style>
