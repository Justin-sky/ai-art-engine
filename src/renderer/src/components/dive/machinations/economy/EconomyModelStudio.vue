<script setup lang="ts">
import { computed, inject, onMounted, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { GraphNode } from '@shared/graph'
import {
  economyModelPatch,
  readEconomyModelJson,
  linkedMechanics,
  mechanicsInput
} from '@shared/gameAssets/economy/node'
import { linkedBuild, buildInput } from '@shared/gameAssets/build/node'
import { linkedNumerical, numericalInput } from '@shared/gameAssets/simulation/node'
import { needsNumbers } from '@shared/gameAssets/simulation/types'
import { resolveSources } from '@shared/gameAssets/simulation/validate'
import { editorDiveKey, type EditorDiveContext } from '../../../../features/graph/model/editorDive'
import { graphEditorHosts } from '../../../../features/graph/model/graphEditorHosts'
import { diveEditorHistory } from '../../../../features/graph/ui/diveEditorHistory'
import { useGraphNodeRun } from '../../../../composables/useGraphNodeRun'
import { createModelStore, provideModelStore } from './modelStore'
import type { CanvasTools } from './studio'
import MxEconomyStudio from './MxEconomyStudio.vue'
import AnalysisLauncher from '../analysis/AnalysisLauncher.vue'

const props = defineProps<{ node: GraphNode; hostId?: string | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const { t } = useI18n()
const { toggleRun, runStatus, blocked } = useGraphNodeRun(
  computed(() => props.node),
  computed(() => props.hostId ?? '')
)
const running = computed(() => runStatus.value === 'pending' || runStatus.value === 'running')
const source = computed(() =>
  linkedMechanics(props.node.id, graphEditorHosts.listEdges(props.hostId), (id) =>
    graphEditorHosts.getNode(props.hostId, id)
  )
)
const numberSource = computed(() =>
  linkedNumerical(props.node.id, graphEditorHosts.listEdges(props.hostId), (id) =>
    graphEditorHosts.getNode(props.hostId, id)
  )
)
const buildSource = computed(() =>
  linkedBuild(props.node.id, graphEditorHosts.listEdges(props.hostId), (id) =>
    graphEditorHosts.getNode(props.hostId, id)
  )
)
const sources = computed(() => {
  try {
    return {
      native: mechanicsInput(source.value),
      numerical: numericalInput(numberSource.value),
      build: buildInput(buildSource.value),
      error: ''
    }
  } catch (err) {
    return { native: undefined, numerical: undefined, build: undefined, error: String(err) }
  }
})
const native = computed(() => sources.value.native)
const numbers = computed(() => sources.value.numerical)
const build = computed(() => sources.value.build)
const sourceError = computed(() => sources.value.error)
const store = createModelStore(
  readEconomyModelJson(props.node.params),
  native,
  (plan) => {
    if (props.hostId)
      graphEditorHosts.updateNode(props.hostId, props.node.id, economyModelPatch(plan))
  },
  numbers,
  sourceError,
  build
)
provideModelStore(store)
watch(() => readEconomyModelJson(props.node.params), store.hydrate)
const mapped = computed(() => store.model.value?.drivers.some((d) => d.kind === 'mx'))
const status = computed(() => {
  const s = store.model.value?.simulation
  if (sourceError.value) return { text: sourceError.value, missing: true }
  if (mapped.value && !native.value) return { text: t('mx.eco.needMechanics'), missing: true }
  try {
    if (s) resolveSources(s, { native: native.value, numerical: numbers.value, build: build.value })
    const text: string[] = []
    if (numberSource.value || needsNumbers(s))
      text.push(t('mx.sim.model') + ' · ' + (numberSource.value?.title || t('mx.sim.snapshot')))
    if (buildSource.value || s?.snapshot?.build)
      text.push(
        t('graph.port.buildOut') + ' · ' + (buildSource.value?.title || t('mx.sim.snapshot'))
      )
    if (source.value || s?.mechanics)
      text.push(t('mx.eco.mechanics') + ' · ' + (source.value?.title || t('mx.sim.snapshot')))
    return { text: text.join(' / ') || t('mx.eco.independent'), missing: false }
  } catch (err) {
    return { text: String(err), missing: true }
  }
})
const dive = inject(editorDiveKey, null)
const target = shallowRef<HTMLElement | null>(null)
const mountTools: NonNullable<EditorDiveContext['toolbar']> = (el) => {
  target.value = el instanceof HTMLElement ? el : null
}
const canvas = computed<CanvasTools>(() => ({
  target: target.value,
  title: props.node.title || t('mx.eco.title'),
  status: status.value.text,
  missing: status.value.missing,
  running: running.value,
  blocked: blocked.value || !store.model.value || status.value.missing,
  publish: () => toggleRun(),
  close: () => emit('close')
}))
let unregister: (() => void) | undefined
onMounted(() => {
  if (dive) dive.toolbar = mountTools
  unregister = diveEditorHistory.register({
    canUndo: () => store.canUndo.value,
    canRedo: () => store.canRedo.value,
    undo: store.undo,
    redo: store.redo
  })
})
onBeforeUnmount(() => {
  if (dive?.toolbar === mountTools) delete dive.toolbar
  unregister?.()
})
</script>
<template>
  <div class="economy-workspace" data-economy-node>
    <MxEconomyStudio :canvas="canvas">
      <template #analysis><AnalysisLauncher :host-id="hostId" :node-id="node.id" /></template>
    </MxEconomyStudio>
  </div>
</template>
<style scoped>
.economy-workspace {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  width: 100%;
  flex: 1;
  overflow: hidden;
  color: var(--text);
  background: var(--bg);
}
</style>
