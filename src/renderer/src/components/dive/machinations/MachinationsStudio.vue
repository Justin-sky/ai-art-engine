<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { GraphNode } from '@shared/graph'
import {
  hasMxSimpleMacros,
  exportMxForecastCsv,
  exportMxGodotGd,
  exportMxRunCsv,
  exportMxToMermaid,
  exportMxUnityCs,
  normalizeMxDocument,
  type MxDocument
} from '@shared/gameAssets'
import { readMechanicsDocument } from './mechanicsSimulation'
import { useGraphNodeRun } from '../../../composables/useGraphNodeRun'
import { editorDiveKey } from '../../../features/graph/model/editorDive'
import { graphEditorHosts } from '../../../features/graph/model/graphEditorHosts'
import { diveEditorHistory } from '../../../features/graph/ui/diveEditorHistory'
import { useWorkspaceStore } from '../../../stores/workspace'
import {
  createMxStudioStore,
  provideMxStudioStore,
  type MxDrawer as MxDrawerKind
} from './mxStudioStore'
import MxCanvas from './MxCanvas.vue'
import MxInspector from './MxInspector.vue'
import MxResultsPanel from './MxResultsPanel.vue'
import MxDrawer from './MxDrawer.vue'
import MxFormulaModal from './MxFormulaModal.vue'
import MxFloatingTip from './MxFloatingTip.vue'

const props = defineProps<{
  node: GraphNode
  hostId?: string | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const { t } = useI18n()
const editorDive = inject(editorDiveKey, null)
const workspace = useWorkspaceStore()
const nodeRef = computed(() => props.node)
const hostIdRef = computed(() => props.hostId ?? '')
const { toggleRun, runStatus, blocked } = useGraphNodeRun(nodeRef, hostIdRef)
const running = computed(() => runStatus.value === 'running' || runStatus.value === 'pending')
const errorMessage = ref('')

function loadDocument(): MxDocument {
  try {
    return readMechanicsDocument(props.node.params)
  } catch {
    errorMessage.value = t('mx.top.invalidFile')
    return readMechanicsDocument({ ...props.node.params, gameEconomyDiagramJson: '' })
  }
}

const store = createMxStudioStore(loadDocument())
store.inspectorOpen.value = false
store.resultsOpen.value = false
store.forecastRuns.value = store.doc.value.settings.runs
// Opening an existing diagram must never rewrite its topology.
if (props.node.params.gameEconomyDiagramJson) {
  store.complexityMode.value = hasMxSimpleMacros(store.doc.value) ? 'simple' : 'pro'
} else {
  store.switchComplexityMode('simple', true)
  store.clearRuns()
}
provideMxStudioStore(store)

const canvasRef = ref<InstanceType<typeof MxCanvas> | null>(null)
const activeMenu = ref<'export' | 'links' | 'more' | ''>('')
const fileInputRef = ref<HTMLInputElement | null>(null)
const studioRef = ref<HTMLElement | null>(null)

watch(
  () => [store.selection.nodes, store.selection.edges] as const,
  ([nodes, edges]) => {
    const selected = nodes.length + edges.length > 0
    store.inspectorOpen.value = selected
    if (selected && (studioRef.value?.clientWidth ?? 0) < 960) store.drawer.value = ''
  }
)
watch(
  () => store.doc.value.settings.runs,
  (runs) => {
    store.forecastRuns.value = runs
  }
)
let lastPersistedJson = JSON.stringify(store.doc.value)

// 同步画布内部改动回 GraphNode.params（用轻量版本号替代整棵 MxDocument 深度递归监听，并在拖拽期间挂起落盘）
let syncTimer: ReturnType<typeof setTimeout> | null = null
function flushPersistNodeParams(force = false): void {
  if (syncTimer) {
    clearTimeout(syncTimer)
    syncTimer = null
  }
  if (!props.hostId) return
  const doc = store.doc.value
  const serialized = JSON.stringify(doc)
  if (!force && serialized === lastPersistedJson) return
  lastPersistedJson = serialized
  graphEditorHosts.updateNode(props.hostId, props.node.id, {
    gameEconomyDiagramJson: serialized,
    gameEconomySteps: doc.settings.steps,
    gameEconomyMonteCarloRuns: doc.settings.runs,
    gameEconomySeed: doc.settings.seed
  })
}

function schedulePersistNodeParams(): void {
  if (store.isCanvasDragging.value) return
  if (syncTimer) clearTimeout(syncTimer)
  syncTimer = setTimeout(() => {
    syncTimer = null
    if (store.isCanvasDragging.value) return
    flushPersistNodeParams()
  }, 180)
}

watch(
  () => [store.docRevision.value, store.isCanvasDragging.value] as const,
  ([, dragging]) => {
    if (!dragging) schedulePersistNodeParams()
  }
)

function showDiagram(doc: MxDocument): void {
  // replaceDoc folds explicit rules in simple mode, so choose the representation first.
  const simple = hasMxSimpleMacros(doc)
  store.complexityMode.value = 'pro'
  store.replaceDoc(doc)
  if (simple) store.switchComplexityMode('simple', false)
  if (store.resultsOpen.value) store.playAgain()
  void nextTick(() => canvasRef.value?.fitToScreen())
}

// Listen to the inspector and externally edited diagrams, including seed-only updates.
watch(
  () => {
    const p = props.node.params
    return [
      p.gameEconomyDiagramJson,
      p.gameEconomyPreset,
      p.gameEconomySteps,
      p.gameEconomyMonteCarloRuns,
      p.gameEconomySeed
    ] as const
  },
  ([raw, preset, steps, runs, seed], previous) => {
    if (
      raw === previous[0] &&
      preset === previous[1] &&
      steps === previous[2] &&
      runs === previous[3] &&
      seed === previous[4]
    )
      return
    const settings = store.doc.value.settings
    if (
      raw === lastPersistedJson &&
      settings.steps === steps &&
      settings.runs === runs &&
      settings.seed === seed
    )
      return
    const next = loadDocument()
    if (JSON.stringify(next) === lastPersistedJson) return
    showDiagram(next)
    lastPersistedJson = JSON.stringify(store.doc.value)
  }
)

let unregisterHistory: (() => void) | null = null

onMounted(() => {
  unregisterHistory = diveEditorHistory.register({
    canUndo: () => store.canUndo.value,
    canRedo: () => store.canRedo.value,
    undo: () => store.undo(),
    redo: () => store.redo()
  })
  void nextTick(() => canvasRef.value?.fitToScreen())
})

onBeforeUnmount(() => {
  unregisterHistory?.()
  unregisterHistory = null
  store.stopTimer()
  flushPersistNodeParams()
})

const navItems: Array<{ id: Exclude<MxDrawerKind, ''>; icon: string; labelKey: string }> = [
  { id: 'templates', icon: '⊞', labelKey: 'mx.nav.templates' },
  { id: 'blocks', icon: '❖', labelKey: 'mx.nav.blocks' },
  { id: 'resources', icon: '◉', labelKey: 'mx.nav.resources' },
  { id: 'params', icon: '(x)', labelKey: 'mx.nav.params' },
  { id: 'layers', icon: '☰', labelKey: 'mx.nav.layers' },
  { id: 'agents', icon: 'AI', labelKey: 'mx.nav.agents' },
  { id: 'clips', icon: '⧉', labelKey: 'mx.nav.clips' },
  { id: 'history', icon: '⟲', labelKey: 'mx.nav.history' },
  { id: 'docs', icon: '?', labelKey: 'mx.nav.docs' }
]

function toggleDrawer(id: Exclude<MxDrawerKind, ''>): void {
  activeMenu.value = ''
  if ((studioRef.value?.clientWidth ?? 0) < 960) store.inspectorOpen.value = false
  store.drawer.value = store.drawer.value === id ? '' : id
  if (store.drawer.value === 'params') {
    store.ensureScenariosReady()
  }
}

const activeScenario = computed(
  () => store.doc.value.scenarios.find((sc) => sc.id === store.doc.value.activeScenarioId) ?? null
)

function getScenarioParamVal(paramName: string, fallback: number): number {
  if (!activeScenario.value) return fallback
  const ov = activeScenario.value.params[paramName]
  return Number.isFinite(ov) ? ov! : fallback
}

function updateScenarioParamVal(paramName: string, rawVal: string): void {
  const num = Number(rawVal)
  const val = Number.isFinite(num) ? num : 0
  store.mutate((d) => {
    if (d.activeScenarioId) {
      const sc = d.scenarios.find((x) => x.id === d.activeScenarioId)
      if (sc) sc.params[paramName] = val
    } else {
      const p = d.params.find((x) => x.name === paramName)
      if (p) p.value = val
    }
  }, `scParam:${paramName}`)
  store.runAllScenariosCompare()
}

function formatScenarioDelta(paramName: string, baseVal: number): string {
  if (!activeScenario.value || !baseVal) return ''
  const cur = getScenarioParamVal(paramName, baseVal)
  const diffPct = Math.round(((cur - baseVal) / Math.abs(baseVal)) * 100)
  if (diffPct === 0) return ''
  return diffPct > 0 ? `+${diffPct}%` : `${diffPct}%`
}

function downloadFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
  activeMenu.value = ''
}

const safeSlug = computed(
  () =>
    (store.doc.value.title || 'machinations')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'diagram'
)

function exportFormat(
  fmt: 'svg' | 'png' | 'gd' | 'cs' | 'mmd' | 'run_csv' | 'fc_csv' | 'json'
): void {
  const doc = store.doc.value
  activeMenu.value = ''
  if (fmt === 'svg') {
    canvasRef.value?.exportSvgDiagram(safeSlug.value)
  } else if (fmt === 'png') {
    canvasRef.value?.exportPngDiagram(safeSlug.value)
  } else if (fmt === 'gd') {
    downloadFile(`${safeSlug.value}_economy.gd`, exportMxGodotGd(doc))
  } else if (fmt === 'cs') {
    downloadFile(`${safeSlug.value}Economy.cs`, exportMxUnityCs(doc))
  } else if (fmt === 'mmd') {
    downloadFile(`${safeSlug.value}.mmd`, exportMxToMermaid(doc))
  } else if (fmt === 'run_csv') {
    if (!store.activeRun.value) store.playAgain()
    if (store.activeRun.value) {
      downloadFile(
        `${safeSlug.value}_play.csv`,
        exportMxRunCsv(doc, store.activeRun.value),
        'text/csv'
      )
    }
  } else if (fmt === 'fc_csv') {
    if (!store.forecast.value) store.runForecast()
    if (store.forecast.value) {
      downloadFile(
        `${safeSlug.value}_forecast.csv`,
        exportMxForecastCsv(doc, store.forecast.value),
        'text/csv'
      )
    }
  } else if (fmt === 'json') {
    downloadFile(`${safeSlug.value}.mx.json`, JSON.stringify(doc, null, 2), 'application/json')
  }
}

function triggerImportJson(): void {
  activeMenu.value = ''
  fileInputRef.value?.click()
}

async function onImportFile(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  input.value = ''
  try {
    const parsed = JSON.parse(await file.text())
    if (!Array.isArray(parsed?.nodes) || !Array.isArray(parsed?.edges)) throw new Error()
    showDiagram(normalizeMxDocument(parsed))
    errorMessage.value = ''
  } catch {
    errorMessage.value = t('mx.top.invalidFile')
  }
}

function runGraphNode(): void {
  if (!running.value) flushPersistNodeParams(true)
  toggleRun()
}

async function switchToDownstreamDive(
  viewId: 'novel.workbench' | 'gameSystem.workbench' | 'game.workbench',
  targetNodeId: string,
  title: string
): Promise<void> {
  const hostId = props.hostId
  if (!hostId) return
  workspace.selectGraphNode(targetNodeId, hostId)
  const meta = { viewId, hostId, nodeId: targetNodeId }
  if (editorDive) {
    await editorDive.popTo(Math.max(-1, editorDive.frames.length - 2))
    await editorDive.diveView(meta, title)
    return
  }
  const rootKey = workspace.activeDiveRootKey?.trim()
  if (rootKey) {
    workspace.divePopTo(rootKey, -1)
    workspace.diveIntoView(rootKey, meta, title)
  }
}

const destinations = [
  { typeId: 'game.numerical', label: 'mx.top.numerical', view: 'game.workbench' },
  { typeId: 'asset.gameSystem', label: 'mx.top.gdd', view: 'gameSystem.workbench' },
  { typeId: 'asset.novel', label: 'mx.top.novel', view: 'novel.workbench' }
] as const
type Destination = (typeof destinations)[number]

const downstream = computed(() => {
  const hostId = props.hostId
  const connected = graphEditorHosts
    .listEdges(hostId)
    .filter((edge) => edge.source === props.node.id && edge.sourcePort === 'out-text')
    .map((edge) => graphEditorHosts.getNode(hostId, edge.target))
  return destinations.flatMap((dest) => {
    const nodes = connected.filter(
      (node): node is GraphNode =>
        node?.typeId === dest.typeId ||
        (dest.typeId === 'asset.novel' && node?.typeId === 'novel.outline')
    )
    return (nodes.length ? nodes : [null]).map((node) => ({ dest, node }))
  })
})

function openDestination(dest: Destination, linked: GraphNode | null): void {
  activeMenu.value = ''
  const hostId = props.hostId
  if (!hostId) return
  flushPersistNodeParams(true)
  const title = linked?.title?.trim() || t(dest.label)
  const id =
    linked?.id ??
    graphEditorHosts.addNode(hostId, {
      typeId: dest.typeId,
      title,
      position: {
        x: props.node.position.x + (props.node.size?.w ?? 260) + 100,
        y:
          props.node.position.y +
          downstream.value.filter((item) => item.node).length * ((props.node.size?.h ?? 230) + 48)
      },
      linkFrom: [{ nodeId: props.node.id, portId: 'out-text', targetPort: 'in-economy' }]
    })
  if (!id || !downstream.value.some(({ node }) => node?.id === id)) {
    errorMessage.value = t('mx.top.linkFailed')
    return
  }
  void switchToDownstreamDive(dest.view, id, title)
}

function enterScenarios(): void {
  store.resultsTab.value = 'results'
  store.enterScenariosMode()
  // The comparison strip already exposes each tunable parameter.
  store.drawer.value = ''
  store.inspectorOpen.value = false
  void nextTick(() => canvasRef.value?.fitToScreen())
}

function changeComplexity(event: Event): void {
  const mode = (event.target as HTMLSelectElement).value
  store.switchComplexityMode(mode === 'pro' ? 'pro' : 'simple', true)
  void nextTick(() => canvasRef.value?.fitToScreen())
}
</script>

<template>
  <div ref="studioRef" class="mx-studio" @click="activeMenu = ''" @keydown.esc="activeMenu = ''">
    <header class="mx-topbar">
      <div class="mx-topbar-left">
        <button
          type="button"
          class="mx-top-btn mx-back"
          :title="t('mx.top.done')"
          @click="emit('close')"
        >
          <svg
            viewBox="0 0 18 18"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            aria-hidden="true"
          >
            <path d="M8 3 2 9l6 6M2 9h14" />
          </svg>
        </button>
        <input
          type="text"
          class="mx-title-input"
          :aria-label="t('mx.top.diagram')"
          :title="store.doc.value.title"
          :value="store.doc.value.title"
          @change="
            store.mutate((d) => {
              d.title = ($event.target as HTMLInputElement).value
            }, 'title')
          "
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
      </div>
      <div class="mx-topbar-center">
        <div class="mx-mode-pill">
          <button
            type="button"
            class="mx-mode-btn"
            :aria-pressed="store.mode.value === 'build'"
            :class="{ 'is-active': store.mode.value === 'build' }"
            @click="store.mode.value !== 'build' && store.enterBuildMode()"
          >
            {{ t('mx.top.build') }}
          </button>
          <button
            type="button"
            class="mx-mode-btn"
            :aria-pressed="store.mode.value === 'scenarios'"
            :class="{ 'is-active': store.mode.value === 'scenarios' }"
            @click="enterScenarios"
          >
            {{ t('mx.top.scenarios') }}
          </button>
        </div>
        <select
          class="mx-scenario-select"
          :value="store.complexityMode.value"
          :title="t('mx.top.complexity')"
          @change="changeComplexity"
        >
          <option value="simple">{{ t('mx.top.simple') }}</option>
          <option value="pro">{{ t('mx.top.pro') }}</option>
        </select>
      </div>
      <div class="mx-topbar-right">
        <div class="mx-export-wrap" @click.stop>
          <button
            type="button"
            class="mx-top-btn"
            :aria-expanded="activeMenu === 'export'"
            @click="activeMenu = activeMenu === 'export' ? '' : 'export'"
          >
            {{ t('mx.top.export') }} ▾
          </button>
          <div v-if="activeMenu === 'export'" class="mx-export-menu">
            <button type="button" @click="exportFormat('png')">
              <svg class="mx-exp-svg" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <rect
                  x="1.5"
                  y="2.5"
                  width="13"
                  height="11"
                  rx="2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.35"
                />
                <circle cx="5.4" cy="6.1" r="1.25" fill="currentColor" />
                <path
                  d="M2.6 12.2 L6.3 8.5 L9.1 10.9 L11.1 9.1 L13.5 12.2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span>{{ t('mx.top.exportPng') }}</span>
            </button>
            <button type="button" @click="exportFormat('svg')">
              <svg class="mx-exp-svg" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path
                  d="M3.2 12.5 C3.5 6.8 9.2 9.2 12.8 3.5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linecap="round"
                />
                <rect x="1.8" y="11.1" width="2.8" height="2.8" rx="0.6" fill="currentColor" />
                <rect x="11.4" y="2.1" width="2.8" height="2.8" rx="0.6" fill="currentColor" />
              </svg>
              <span>{{ t('mx.top.exportSvg') }}</span>
            </button>
            <hr />
            <button type="button" @click="exportFormat('gd')">Godot 4 (.gd)</button>
            <button type="button" @click="exportFormat('cs')">Unity C# (.cs)</button>
            <button type="button" @click="exportFormat('mmd')">Mermaid (.mmd)</button>
            <button type="button" @click="exportFormat('run_csv')">Play CSV (.csv)</button>
            <button type="button" @click="exportFormat('fc_csv')">Forecast CSV (.csv)</button>
            <button type="button" @click="exportFormat('json')">Machinations JSON (.json)</button>
            <hr />
            <button type="button" @click="triggerImportJson">⇡ {{ t('mx.top.importJson') }}</button>
          </div>
          <input
            ref="fileInputRef"
            type="file"
            accept=".json"
            style="display: none"
            @change="onImportFile"
          />
        </div>

        <div v-if="props.hostId" class="mx-export-wrap" @click.stop>
          <button
            type="button"
            class="mx-top-btn"
            :aria-expanded="activeMenu === 'links'"
            @click="activeMenu = activeMenu === 'links' ? '' : 'links'"
          >
            {{ t('mx.top.linked') }} ▾
          </button>
          <div v-if="activeMenu === 'links'" class="mx-export-menu">
            <button
              v-for="{ dest, node } in downstream"
              :key="node?.id ?? dest.typeId"
              type="button"
              @click="openDestination(dest, node)"
            >
              <span class="mx-target">{{ node?.title || t(dest.label) }}</span>
              <span class="mx-link-action">{{ t(node ? 'mx.top.open' : 'mx.top.create') }}</span>
            </button>
          </div>
        </div>
        <button
          v-if="props.hostId"
          type="button"
          class="mx-top-btn is-run"
          :disabled="blocked && !running"
          :title="running ? t('graph.nodeRun.stop') : t('mx.top.bakeHint')"
          @click="runGraphNode"
        >
          {{ running ? t('graph.nodeRun.stop') : t('mx.top.bakeToNode') }}
        </button>
      </div>
    </header>
    <div v-if="errorMessage" class="mx-alert" role="alert">
      {{ errorMessage }}
      <button type="button" class="mx-top-btn" @click="errorMessage = ''">×</button>
    </div>
    <div class="mx-main">
      <nav v-show="store.mode.value !== 'workbench'" class="mx-left-rail">
        <button
          v-for="item in navItems.slice(0, 5)"
          :key="item.id"
          type="button"
          class="mx-rail-btn"
          :class="{ 'is-active': store.drawer.value === item.id }"
          :aria-pressed="store.drawer.value === item.id"
          @click="toggleDrawer(item.id)"
        >
          <span class="mx-rail-ico" aria-hidden="true">{{ item.icon }}</span>
          <span class="mx-rail-lbl">{{ t(item.labelKey) }}</span>
        </button>
        <button
          type="button"
          class="mx-rail-btn"
          :aria-expanded="activeMenu === 'more'"
          :class="{
            'is-active':
              activeMenu === 'more' ||
              navItems.slice(5).some((item) => store.drawer.value === item.id)
          }"
          @click.stop="activeMenu = activeMenu === 'more' ? '' : 'more'"
        >
          <span class="mx-rail-ico" aria-hidden="true">···</span>
          <span class="mx-rail-lbl">{{ t('mx.nav.more') }}</span>
        </button>
      </nav>
      <div v-if="activeMenu === 'more'" class="mx-export-menu mx-tools-menu">
        <button
          v-for="item in navItems.slice(5)"
          :key="item.id"
          type="button"
          @click="toggleDrawer(item.id)"
        >
          {{ t(item.labelKey) }}
        </button>
      </div>

      <!-- 滑出抽屉 -->
      <MxDrawer v-show="store.mode.value !== 'workbench'" @fit-view="canvasRef?.fitToScreen()" />

      <!-- ③ 中央画布 + ⑤⑥ 底部结果与播放栏 -->
      <div class="mx-center-col">
        <!-- 方案模式专属：多方案参数矩阵与实时切换对比条 -->
        <div
          v-if="store.mode.value === 'scenarios' && store.resultsTab.value !== 'workbench'"
          class="mx-scenarios-bar"
        >
          <div class="mx-sc-bar-left">
            <button
              type="button"
              class="mx-sc-pill"
              :class="{ 'is-active': !store.doc.value.activeScenarioId }"
              @click="store.selectScenario(undefined)"
            >
              {{ t('mx.top.baseline') }}
            </button>
            <button
              v-for="sc in store.doc.value.scenarios"
              :key="sc.id"
              type="button"
              class="mx-sc-pill"
              :class="{ 'is-active': store.doc.value.activeScenarioId === sc.id }"
              @click="store.selectScenario(sc.id)"
            >
              {{ sc.name }}
            </button>
            <button type="button" class="mx-sc-pill is-add" @click="store.addScenario()">
              + {{ t('mx.top.addScenario') }}
            </button>
          </div>

          <div class="mx-sc-bar-params">
            <label v-for="p in store.doc.value.params" :key="p.id" class="mx-sc-param-chip">
              <span class="mx-sc-param-name">{{ p.name }}</span>
              <input
                type="number"
                step="0.1"
                class="mx-sc-param-input"
                :value="getScenarioParamVal(p.name, p.value)"
                @change="updateScenarioParamVal(p.name, ($event.target as HTMLInputElement).value)"
              />
              <span
                v-if="formatScenarioDelta(p.name, p.value)"
                class="mx-sc-delta"
                :class="formatScenarioDelta(p.name, p.value).startsWith('+') ? 'is-pos' : 'is-neg'"
              >
                {{ formatScenarioDelta(p.name, p.value) }}
              </span>
            </label>
          </div>

          <button type="button" class="mx-sc-compare-btn" @click="store.runAllScenariosCompare()">
            ⇄ {{ t('mx.results.compare') }} ({{ store.doc.value.scenarios.length + 1 }})
          </button>
        </div>

        <MxCanvas v-show="store.mode.value !== 'workbench'" ref="canvasRef" />
        <MxResultsPanel />
      </div>

      <!-- ④ 右侧属性检查器 -->
      <MxInspector v-show="store.mode.value !== 'workbench'" />
    </div>

    <!-- 弹出式 Machinations 公式编辑面板（双击画布连线/节点公式胶囊或属性栏输入框触发） -->
    <MxFormulaModal />
    <MxFloatingTip />
  </div>
</template>

<style scoped>
.mx-studio {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  color: var(--text);
  overflow: hidden;
  container: studio / inline-size;
}
.mx-topbar {
  padding: 7px 10px;
  gap: 10px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-panel);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  z-index: 25;
}
.mx-topbar-left,
.mx-topbar-center,
.mx-topbar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.mx-topbar-left {
  flex: 1;
  min-width: 110px;
}
.mx-topbar-right {
  margin-left: auto;
}
.mx-title-input {
  width: 100%;
  max-width: 340px;
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid transparent;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  text-overflow: ellipsis;
  background: transparent;
}
.mx-title-input:hover {
  background: var(--bg-hover);
  border-color: var(--border);
}
.mx-title-input:focus {
  background: var(--bg-input);
  border-color: var(--accent);
  outline: none;
}

.mx-mode-pill {
  display: inline-flex;
  padding: 2px;
  border-radius: 8px;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
}
.mx-mode-btn {
  padding: 4px 12px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.mx-mode-btn.is-active {
  background: var(--bg-panel);
  color: var(--text);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.14);
}
.mx-scenario-select {
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-input);
  color: var(--text);
  font-size: 12px;
}

.mx-export-wrap {
  position: relative;
}
.mx-export-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  min-width: 224px;
  max-height: min(420px, 70vh);
  overflow-y: auto;
  width: max-content;
  padding: 4px;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.28);
  display: flex;
  flex-direction: column;
  z-index: 40;
}
.mx-export-menu button {
  display: flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
  text-align: left;
  padding: 6px 10px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}
.mx-exp-svg {
  flex-shrink: 0;
  opacity: 0.88;
}
.mx-export-menu button:hover {
  background: var(--accent-12);
  color: var(--accent);
}
.mx-export-menu hr {
  border: none;
  border-top: 1px solid var(--border);
  margin: 3px 0;
}

.mx-top-btn {
  height: 30px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}
.mx-top-btn:hover,
.mx-top-btn[aria-expanded='true'] {
  background: var(--bg-hover);
}
.mx-back {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
}
.mx-top-btn.is-run {
  background: var(--accent);
  color: white;
  font-weight: 600;
}
.mx-top-btn.is-run:hover {
  filter: brightness(1.08);
}
.mx-top-btn:disabled {
  opacity: 0.55;
  cursor: default;
}
.mx-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 12px;
  font-size: 12px;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border);
}
.mx-link-action {
  margin-left: auto;
  color: var(--accent);
}
.mx-target {
  max-width: 180px;
  text-overflow: ellipsis;
  overflow: hidden;
}
.mx-main {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.mx-main .mx-tools-menu {
  top: min(210px, 40%);
  bottom: auto;
  left: 58px;
  right: auto;
  min-width: 120px;
  max-height: 60%;
  overflow-y: auto;
}
.mx-left-rail {
  width: 58px;
  box-sizing: border-box;
  overflow-y: auto;
  scrollbar-width: none;
  flex-shrink: 0;
  background: var(--bg-panel);
  border-right: 1px solid var(--border);
  padding: 6px 4px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  user-select: none;
}
.mx-rail-btn {
  padding: 6px 2px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  cursor: pointer;
}
.mx-rail-btn:hover {
  background: var(--bg-hover);
  color: var(--text);
}
.mx-rail-btn.is-active {
  background: var(--accent-12);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}
.mx-rail-ico {
  font-size: 17px;
  line-height: 20px;
  font-weight: 600;
}
.mx-rail-lbl {
  font-size: 10.5px;
  line-height: 14px;
  overflow-wrap: anywhere;
}
.mx-main :deep(.mx-inspector.is-collapsed) {
  position: absolute;
  right: 0;
  top: 110px;
  width: 28px;
  height: 32px;
  padding: 0;
  justify-content: center;
  border: 1px solid var(--border);
  border-right: none;
  border-radius: 6px 0 0 6px;
  z-index: 14;
}
@container studio (max-width: 960px) {
  .mx-main :deep(.mx-drawer) {
    position: absolute;
    z-index: 18;
    left: 58px;
    top: 0;
    bottom: 0;
    max-width: calc(100% - 80px);
    box-shadow: 4px 0 20px rgba(0, 0, 0, 0.1);
  }
  .mx-topbar {
    gap: 5px;
  }
  .mx-topbar-right {
    gap: 0;
  }
  .mx-mode-btn {
    padding: 4px 8px;
  }
  .mx-top-btn {
    padding: 0 6px;
  }
}
@container studio (max-width: 760px) {
  .mx-main :deep(.mx-inspector:not(.is-collapsed)) {
    position: absolute;
    inset: 0 0 0 auto;
    z-index: 18;
    max-width: calc(100% - 80px);
  }
  .mx-topbar-center {
    order: 3;
  }
}
.mx-center-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.mx-scenarios-bar {
  display: flex;
  max-height: 25%;
  overflow-y: auto;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 12px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
  flex-wrap: wrap;
}

.mx-sc-bar-left {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.mx-sc-pill {
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--bg-elevated);
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.mx-sc-pill:hover {
  color: var(--text);
  border-color: var(--accent);
}
.mx-sc-pill.is-active {
  background: var(--accent);
  border-color: var(--accent);
  color: #ffffff;
}
.mx-sc-pill.is-add {
  border-style: dashed;
  color: var(--accent);
}

.mx-sc-bar-params {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  flex: 1;
}

.mx-sc-param-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  font-size: 11px;
}

.mx-sc-param-name {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-weight: 600;
  color: var(--text-muted);
}

.mx-sc-param-input {
  width: 58px;
  height: 20px;
  padding: 0 5px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg-input);
  color: var(--text);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}

.mx-sc-delta {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 4px;
  border-radius: 4px;
}
.mx-sc-delta.is-pos {
  background: rgba(16, 185, 129, 0.14);
  color: #10b981;
}
.mx-sc-delta.is-neg {
  background: rgba(239, 68, 68, 0.14);
  color: #ef4444;
}

.mx-sc-compare-btn {
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--accent);
  border-radius: 6px;
  background: var(--accent-12);
  color: var(--accent);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}
.mx-sc-compare-btn:hover {
  background: var(--accent);
  color: #ffffff;
}
</style>
