<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AnalysisModels } from '@shared/gameAssets/analysis/contract'
import { graphEditorHosts } from '@renderer/features/graph/model/graphEditorHosts'
import { analysisLauncher } from '@renderer/i18n/locales/analysisLauncher'
import { appendProject } from './projectNodes'
import { levelCanvasProject } from './levelCanvas'

const Studio = defineAsyncComponent(() => import('./AnalysisStudio.vue'))
const props = defineProps<{ hostId?: string | null; nodeId: string }>()
const { locale } = useI18n()
const l = computed(() => analysisLauncher[locale.value.startsWith('en') ? 'en' : 'zh'])
const dialog = ref<HTMLDialogElement>()
const active = ref(false)
const written = ref(false)
const available = computed(() => !!graphEditorHosts.get(props.hostId)?.appendSubgraph)
function canvasSource() {
  return levelCanvasProject(
    props.nodeId,
    graphEditorHosts.listNodes(props.hostId),
    graphEditorHosts.listEdges(props.hostId),
    locale.value.startsWith('en') ? 'en' : 'zh'
  )
}
function open() {
  active.value = true
  written.value = false
  dialog.value?.showModal()
}
function publish(m: AnalysisModels) {
  if (!props.hostId || !appendProject(props.hostId, props.nodeId, m)) throw new Error(l.value.error)
  written.value = true
}
</script>
<template>
  <button type="button" class="analysis-launch" data-launch-analysis @click.stop="open">
    {{ l.open }}
  </button>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="analysis-shell"
      :aria-label="l.open"
      @close="active = false"
      @keydown.stop
      @pointerdown.stop
      @click.stop
    >
      <div class="analysis-bar">
        <button type="button" @click="dialog?.close()">← {{ l.close }}</button>
        <span v-if="written" role="status">{{ l.written }}</span>
      </div>
      <div v-if="active" class="analysis-content">
        <Studio
          :publish="available ? publish : undefined"
          :canvas-source="hostId ? canvasSource : undefined"
        />
      </div>
    </dialog>
  </Teleport>
</template>
<style scoped>
.analysis-launch,
.analysis-bar button {
  flex: none;
  font: inherit;
  font-size: 12px;
  white-space: nowrap;
  border: 1px solid var(--border);
  background: var(--bg-panel);
  color: var(--text);
  border-radius: 6px;
  padding: 6px 10px;
  cursor: pointer;
}
.analysis-launch:hover,
.analysis-bar button:hover {
  border-color: var(--accent);
}
.analysis-shell {
  margin: 0;
  padding: 0;
  inset: 0;
  width: 100vw;
  height: 100dvh;
  max-width: none;
  max-height: none;
  border: 0;
  color: var(--text);
  background: var(--bg);
  overflow: hidden;
}
.analysis-shell[open] {
  display: flex;
  flex-direction: column;
}
.analysis-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  background: var(--bg-panel);
  padding: 5px 12px;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
}
.analysis-content {
  min-width: 0;
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}
</style>
