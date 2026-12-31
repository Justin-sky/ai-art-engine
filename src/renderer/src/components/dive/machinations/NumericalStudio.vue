<script setup lang="ts">
import { computed, inject, onMounted, onBeforeUnmount, shallowRef } from 'vue'
import type { GraphNode } from '@shared/graph'
import { numericalPatch } from '@shared/gameAssets/simulation/node'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'
import { editorDiveKey, type EditorDiveContext } from '../../../features/graph/model/editorDive'
import { graphEditorHosts } from '../../../features/graph/model/graphEditorHosts'
import { diveEditorHistory } from '../../../features/graph/ui/diveEditorHistory'
import { useGraphNodeRun } from '../../../composables/useGraphNodeRun'
import NumericalEditor from './simulation/NumericalEditor.vue'
import AnalysisLauncher from './analysis/AnalysisLauncher.vue'
const props = defineProps<{ node: GraphNode; hostId?: string | null }>()
const emit = defineEmits<{ close: [] }>()
const { toggleRun, runStatus, blocked } = useGraphNodeRun(
  computed(() => props.node),
  computed(() => props.hostId ?? '')
)
const running = computed(() => runStatus.value === 'pending' || runStatus.value === 'running')
const source = computed(() => {
  const p = props.node.params
  if (typeof p.gameNumericalJson === 'string' && p.gameNumericalJson.trim())
    return p.gameNumericalJson
  return 'gameNumericalPreset' in p ||
    'gameNumericalWorkbenchJson' in p ||
    'gameNumericalSpecJson' in p
    ? '{}'
    : ''
})
function write(doc: NumericalDocument) {
  if (props.hostId) graphEditorHosts.updateNode(props.hostId, props.node.id, numericalPatch(doc))
}
const editor = shallowRef<InstanceType<typeof NumericalEditor>>()
const dive = inject(editorDiveKey, null)
const target = shallowRef<HTMLElement | null>(null)
const mountTools: NonNullable<EditorDiveContext['toolbar']> = (el) => {
  target.value = el instanceof HTMLElement ? el : null
}
let unregister: (() => void) | undefined
onMounted(() => {
  if (dive) dive.toolbar = mountTools
  unregister = diveEditorHistory.register({
    canUndo: () => !!editor.value?.e.canUndo,
    canRedo: () => !!editor.value?.e.canRedo,
    undo: () => editor.value?.e.undo(),
    redo: () => editor.value?.e.redo()
  })
})
onBeforeUnmount(() => {
  if (dive?.toolbar === mountTools) delete dive.toolbar
  unregister?.()
})
</script>
<template>
  <NumericalEditor
    ref="editor"
    :source="source"
    :target="target"
    canvas
    :running="running"
    :blocked="blocked"
    @change="write"
    @close="emit('close')"
    @publish="toggleRun()"
  >
    <template #analysis><AnalysisLauncher :host-id="hostId" :node-id="node.id" /></template>
  </NumericalEditor>
</template>
