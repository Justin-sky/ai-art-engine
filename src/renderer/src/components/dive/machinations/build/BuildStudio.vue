<script setup lang="ts">
import { computed, inject, onMounted, onBeforeUnmount, shallowRef } from 'vue'
import type { GraphNode } from '@shared/graph'
import { linkedNumerical } from '@shared/gameAssets/simulation/node'
import { blankNumerical, parseNumerical } from '@shared/gameAssets/simulation/numeric'
import { buildPatch } from '@shared/gameAssets/build/node'
import type { BuildDocument } from '@shared/gameAssets/build/types'
import { editorDiveKey, type EditorDiveContext } from '../../../../features/graph/model/editorDive'
import { graphEditorHosts } from '../../../../features/graph/model/graphEditorHosts'
import { diveEditorHistory } from '../../../../features/graph/ui/diveEditorHistory'
import { useGraphNodeRun } from '../../../../composables/useGraphNodeRun'
import { useWorkspaceStore } from '../../../../stores/workspace'
import BuildEditor from './BuildEditor.vue'
import AnalysisLauncher from '../analysis/AnalysisLauncher.vue'
const props = defineProps<{ node: GraphNode; hostId?: string | null }>()
const emit = defineEmits<{ close: [] }>()
const { toggleRun, runStatus, blocked } = useGraphNodeRun(
  computed(() => props.node),
  computed(() => props.hostId ?? '')
)
const running = computed(() => ['pending', 'running'].includes(runStatus.value ?? ''))
const numberSource = computed(() =>
  linkedNumerical(props.node.id, graphEditorHosts.listEdges(props.hostId), (id) =>
    graphEditorHosts.getNode(props.hostId, id)
  )
)
const raw = computed(() =>
  numberSource.value ? (numberSource.value.params.gameNumericalJson ?? '') : null
)
const parsed = computed(() => {
  try {
    return {
      doc:
        raw.value === null ? undefined : raw.value ? parseNumerical(raw.value) : blankNumerical(),
      error: ''
    }
  } catch (err) {
    return { doc: undefined, error: String(err) }
  }
})
const workspace = useWorkspaceStore()
function write(d: BuildDocument) {
  if (props.hostId) graphEditorHosts.updateNode(props.hostId, props.node.id, buildPatch(d))
}
const editor = shallowRef<InstanceType<typeof BuildEditor>>()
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
async function openNumerical() {
  const n = numberSource.value,
    hostId = props.hostId
  if (!hostId || !n) return
  workspace.selectGraphNode(n.id, hostId)
  const meta = { viewId: 'game.workbench' as const, hostId, nodeId: n.id }
  if (dive) {
    await dive.popTo(Math.max(-1, dive.frames.length - 2))
    await dive.diveView(meta, n.title)
  } else {
    const key = workspace.activeDiveRootKey?.trim()
    if (key) {
      workspace.divePopTo(key, -1)
      workspace.diveIntoView(key, meta, n.title)
    }
  }
}
</script>
<template>
  <BuildEditor
    ref="editor"
    :key="node.id"
    :session-key="JSON.stringify([hostId, node.id])"
    :published="!!node.params.gameBuildReport"
    :source="node.params.gameBuildJson ?? ''"
    :numerical="parsed.doc"
    :source-error="parsed.error"
    :target="target"
    :running="running"
    :blocked="blocked"
    canvas
    @close="emit('close')"
    @change="write"
    @publish="toggleRun()"
    @numbers="openNumerical"
  >
    <template #analysis><AnalysisLauncher :host-id="hostId" :node-id="node.id" /></template>
  </BuildEditor>
</template>
