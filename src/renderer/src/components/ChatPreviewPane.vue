<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch
} from 'vue'
import { gameEntryPath } from '../features/chat/gameWorkspace'
import type { AgentPlan } from '@shared/agents'
import type { AgentWorkflow, WorkflowAction, WorkflowPatch } from '@shared/agentWorkflow'
import type { ChatModelChoice } from '../features/chat/modelThinking'
import { workflowLabels } from '../i18n/locales/chatWorkflowPane'
import { useStudioI18n } from '../composables/useStudioI18n'
import { usePreviewSplit } from '../features/chat/previewFiles'
import {
  createPreviewHighlighter,
  loadPreviewTokenizer,
  previewCodeExtension
} from '../features/chat/previewSyntax'
import {
  createPreviewSource,
  createPreviewTabs,
  PREVIEW_LINE_HEIGHT,
  previewMarkdown,
  resolvePreviewModel,
  type ChatPreviewChanges,
  type ChatPreviewFile
} from '../features/chat/previewTabs'
import { useProjectStore } from '../stores/project'
import ChatChangesCard from './ChatChangesCard.vue'
import ChatColumnDivider from './ChatColumnDivider.vue'
import ChatFileTree from './ChatFileTree.vue'
import ModelPreview from './ModelPreview.vue'

const ChatGameWorkspace = defineAsyncComponent(() => import('./ChatGameWorkspace.vue'))
const ChatWorkflowPane = defineAsyncComponent(() => import('./ChatWorkflowPane.vue'))
const props = defineProps<{
  visible: boolean
  width: number
  workspace: string
  workspaceName: string
  sessionId?: string
  agents?: AgentPlan
  workflow?: AgentWorkflow
  workflowModels?: ChatModelChoice[]
  workflowSkills?: { name: string; title?: string }[]
  agentModels?: Partial<Record<import('@shared/agents').ExternalAgentId, string[]>>
  workflowBusy?: boolean
}>()
const emit = defineEmits<{
  close: []
  game: [path?: string]
  open: [file: ChatPreviewFile]
  reveal: [file: ChatPreviewFile]
  prompt: [text: string]
  develop: [text: string]
  workflowControl: [action: WorkflowAction | 'redo', nodeId?: string]
  workflowTemplates: []
  workflowHandoff: [id: string]
  workflowOutput: [path: string]
  workflowEdit: [id: string, patch: WorkflowPatch]
}>()
const { t, locale } = useStudioI18n()
const labels = computed(() => workflowLabels(locale.value))
const project = useProjectStore()
const {
  tabs,
  active,
  openFile,
  openGame: showGame,
  openWorkflow: showWorkflow,
  openChanges: showChanges,
  chooseMatch,
  closeTab,
  clear
} = createPreviewTabs(async (file) => {
  const result = await window.studio.openHarnessFile({
    path: file.path,
    workspace: file.workspace,
    mode: 'preview'
  })
  return resolvePreviewModel(result, project.rootPath, project.assets) ?? result
})
function openChanges(review: ChatPreviewChanges): void {
  showChanges(review, t('studio.chat.gitChangesTitle'))
}
function openReviewFile(path: string): void {
  if (active.value?.content.kind === 'changes')
    void openFile({ path, workspace: active.value.content.review.workspace })
}
const hasTabs = computed(() => tabs.length > 0)
const tree = ref<InstanceType<typeof ChatFileTree>>()
const game = ref<InstanceType<typeof ChatGameWorkspace>>()
const gameRequest = shallowRef<{ path: string }>()
const gameTab = computed(() => tabs.some((tab) => tab.content.kind === 'game'))
const gameActive = computed(() => active.value?.content.kind === 'game')
const workflowActive = computed(() => active.value?.content.kind === 'workflow')
const workflowPane = ref<InstanceType<typeof ChatWorkflowPane>>()
const workflowDirty = computed(() => !!workflowPane.value?.workflowDirty)
const workflowTab = computed(() => tabs.find((item) => item.content.kind === 'workflow'))
const workflowLog = ref(false)
const workflowFiles = ref(false)
function openWorkflowLog(): void {
  workflowFiles.value = false
  workflowLog.value = true
}
function openWorkflow(): void {
  showWorkflow(labels.value.workflow)
  workflowLog.value = false
  workflowFiles.value = false
}
watch(
  () => props.workflow?.id,
  (id) => {
    workflowLog.value = false
    if (!id && workflowTab.value) closeTab(workflowTab.value)
  }
)
watch([workflowActive, () => props.visible], () => {
  workflowFiles.value = false
})
// A game tab binds its target to the session. Switching to source must not silently change the task.
const gameContext = computed(() => (gameTab.value ? game.value?.context : undefined))
const bindingKey = 'studio.game.bound.' + JSON.stringify([props.workspace, props.sessionId])
let disposing = false
watch(gameTab, (attached) => {
  if (disposing || !props.sessionId) return
  try {
    if (attached) localStorage.setItem(bindingKey, '1')
    else localStorage.removeItem(bindingKey)
  } catch {
    /* Optional preference. */
  }
})
onMounted(() => {
  if (!props.sessionId || !props.workspace || props.agents?.remote) return
  try {
    if (localStorage.getItem(bindingKey) === '1' && !hasTabs.value) emit('game')
  } catch {
    /* Optional preference. */
  }
})
const playable = computed(() =>
  active.value?.content.kind === 'text'
    ? gameEntryPath(active.value.file.path, props.workspace)
    : undefined
)
function openGame(path?: string): void {
  if (!props.workspace) return
  if (!gameTab.value) gameRequest.value = undefined
  if (path) gameRequest.value = { path }
  showGame(t('studio.chat.gameWorkspace.title'))
  if (showFiles.value && !split.value) toggleFiles()
}
function gameBuilt(path: string): void {
  game.value?.built(path)
}
const beforeGameTask = (develop = false) => game.value?.beforeTask(develop)
const consumeFeedback = (id?: string) => game.value?.consume(id)
defineExpose({
  openFile,
  openChanges,
  hasTabs,
  openGame,
  openWorkflow,
  workflowActive,
  workflowDirty,
  gameActive,
  gameContext,
  gameBuilt,
  beforeGameTask,
  consumeFeedback
})
const {
  showFiles: documentFiles,
  split: documentSplit,
  fileColumn,
  toggleFiles: toggleDocumentFiles,
  resizeFiles,
  resetFiles,
  saveSplit
} = usePreviewSplit(props, active, () => gameActive.value)

// Keep the entire canvas available. Browsing files here must not change the saved document split.
const showFiles = computed(() => (workflowActive.value ? workflowFiles.value : documentFiles.value))
const split = computed(() => !workflowActive.value && documentSplit.value)
function toggleFiles(): void {
  if (workflowActive.value) workflowFiles.value = !workflowFiles.value
  else toggleDocumentFiles()
}

function closeFiles(): void {
  if (active.value) toggleFiles()
  else emit('close')
}
function selectTab(tab: (typeof tabs)[number]): void {
  if (tab.content.kind === 'workflow') workflowLog.value = false
  if (showFiles.value && !split.value) toggleFiles()
  active.value = tab
}

const tabBar = ref<HTMLElement>()
const media = ref<HTMLMediaElement>()
const imageViewport = ref<HTMLElement>()
const zoom = ref(100)
const content = computed(() => (props.visible ? active.value?.content : undefined))
const sourceViewport = ref<HTMLElement>()
const sourceHeight = ref(0)
const sourceTop = ref(0)
const codeExtension = computed(() => {
  const tab = active.value
  if (
    !tab ||
    (content.value?.kind !== 'text' && !(content.value?.kind === 'markdown' && tab.file.range))
  )
    return ''
  return previewCodeExtension(tab.name)
})
const source = computed(() => {
  const range = active.value?.file.range
  if (
    (range || codeExtension.value) &&
    (content.value?.kind === 'text' || content.value?.kind === 'markdown')
  ) {
    return createPreviewSource(content.value.text, range)
  }
  return undefined
})
const tokenizer = shallowRef<Awaited<ReturnType<typeof loadPreviewTokenizer>>>()
watch(codeExtension, async (ext, _, onCleanup) => {
  tokenizer.value = undefined
  if (!ext) return
  let current = true
  onCleanup(() => {
    current = false
  })
  const loaded = await import('monaco-editor')
    .then((monaco) => loadPreviewTokenizer(ext, monaco))
    .catch(() => undefined)
  if (current) tokenizer.value = loaded
})
const highlight = computed(() =>
  source.value && tokenizer.value
    ? createPreviewHighlighter(source.value.lines, tokenizer.value)
    : undefined
)
const sourceWindow = computed(() => source.value?.visibleLines(sourceTop.value, sourceHeight.value))
const markdown = computed(() =>
  !source.value && content.value?.kind === 'markdown'
    ? previewMarkdown(content.value.text, t('studio.chat.copyCode'))
    : ''
)

function jumpToRange(): void {
  const el = sourceViewport.value
  if (!el || !source.value) return
  el.scrollLeft = 0
  el.scrollTop = source.value.targetTop(el.clientHeight)
  sourceTop.value = el.scrollTop
}

function revealActiveTab(): void {
  const bar = tabBar.value
  const tab = bar?.querySelector<HTMLElement>('.is-active')
  if (!bar || !tab || !props.visible) return
  const right = tab.offsetLeft + tab.offsetWidth
  if (tab.offsetLeft < bar.scrollLeft) bar.scrollLeft = tab.offsetLeft
  else if (right > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = right - bar.clientWidth
}

watch(
  [sourceViewport, source],
  ([el, lines], _, onCleanup) => {
    if (!el || !lines) return
    sourceHeight.value = el.clientHeight
    jumpToRange()
    const observer = new ResizeObserver(() => {
      sourceHeight.value = el.clientHeight
    })
    observer.observe(el)
    onCleanup(() => observer.disconnect())
  },
  { flush: 'post' }
)

watch(
  [active, () => props.visible],
  () => {
    media.value?.pause()
    zoom.value = 100
  },
  { flush: 'sync' }
)
watch([active, () => props.visible, () => tabs.length], revealActiveTab, { flush: 'post' })
watch(
  tabBar,
  (bar, _, onCleanup) => {
    if (!bar) return
    const observer = new ResizeObserver(() => {
      if (!bar.clientWidth || !bar.clientHeight) media.value?.pause()
      else revealActiveTab()
    })
    observer.observe(bar)
    onCleanup(() => observer.disconnect())
  },
  { flush: 'post' }
)
onBeforeUnmount(() => {
  disposing = true
  media.value?.pause()
  clear()
})

function mediaFailed(event: Event): void {
  if (active.value && (event.target as HTMLElement).isConnected) {
    active.value.content = { kind: 'failed' }
  }
}

async function setZoom(percent: number): Promise<void> {
  const viewport = imageViewport.value
  if (!viewport) return
  const x = (viewport.scrollLeft + viewport.clientWidth / 2) / viewport.scrollWidth
  const y = (viewport.scrollTop + viewport.clientHeight / 2) / viewport.scrollHeight
  zoom.value = Math.max(25, Math.min(400, percent))
  await nextTick()
  if (imageViewport.value !== viewport) return
  viewport.scrollLeft = x * viewport.scrollWidth - viewport.clientWidth / 2
  viewport.scrollTop = y * viewport.scrollHeight - viewport.clientHeight / 2
}

function scrollTabs(event: WheelEvent): void {
  const bar = tabBar.value
  if (bar && !event.deltaX && bar.scrollWidth > bar.clientWidth) {
    event.preventDefault()
    bar.scrollLeft += event.deltaY
  }
}

async function copyCode(event: MouseEvent): Promise<void> {
  const button = (event.target as HTMLElement).closest('[data-copy-code]')
  const text = button?.closest('.md-code')?.querySelector('code')?.textContent
  if (!button || !text) return
  try {
    await navigator.clipboard.writeText(text)
    button.classList.add('copied')
    window.setTimeout(() => button.classList.remove('copied'), 1200)
  } catch {
    // The code remains selectable if the clipboard isn't available.
  }
}
</script>

<template>
  <aside
    v-show="visible"
    class="chat-preview-pane"
    :style="{ width: width + 'px', '--files-width': split ? fileColumn.width + 'px' : '0px' }"
    :aria-label="
      t(hasTabs ? 'studio.chat.previewPane.title' : 'studio.chat.previewPane.files.title')
    "
    @keydown.esc.stop="emit('close')"
  >
    <header v-if="hasTabs" class="preview-header">
      <div ref="tabBar" class="preview-tabs" @wheel="scrollTabs">
        <div
          v-for="tab in tabs"
          :key="tab.key"
          class="preview-tab"
          :class="{
            'is-active': active === tab && !(workflowActive && (workflowLog || workflowFiles))
          }"
          @click.middle.prevent="
            (tab.content.kind !== 'workflow' || !workflowDirty) && closeTab(tab)
          "
        >
          <button
            type="button"
            class="preview-tab-name"
            :title="tab.content.kind === 'workflow' ? labels.workflow : tab.file.path"
            :aria-pressed="active === tab && !(workflowActive && (workflowLog || workflowFiles))"
            @click="selectTab(tab)"
          >
            <svg
              v-if="tab.content.kind === 'workflow'"
              class="workflow-icon"
              viewBox="0 0 20 20"
              aria-hidden="true"
            >
              <circle cx="5" cy="4" r="2" />
              <circle cx="5" cy="16" r="2" />
              <circle cx="15" cy="7" r="2" />
              <path d="M5 6v8m0-1c0-4 10 1 10-4" />
            </svg>
            {{ tab.content.kind === 'workflow' ? labels.workflow : tab.name }}
          </button>
          <button
            type="button"
            class="icon-button close-tab"
            :disabled="tab.content.kind === 'workflow' && workflowDirty"
            :title="
              tab.content.kind === 'workflow' && workflowDirty
                ? labels.dirty
                : t('studio.chat.previewPane.closeTab', { name: tab.name })
            "
            @click="closeTab(tab)"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg>
          </button>
        </div>
        <template v-if="workflowActive">
          <button
            v-if="workspace"
            type="button"
            class="workflow-tab"
            :class="{ 'is-active': workflowFiles }"
            :title="labels.files"
            :aria-pressed="workflowFiles"
            @click="toggleFiles"
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path
                d="M2 16V4a1 1 0 0 1 1-1h4l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z"
              />
            </svg>
            {{ labels.files }}
          </button>
          <button
            type="button"
            class="workflow-tab"
            :class="{ 'is-active': workflowLog && !workflowFiles }"
            :title="labels.log"
            :aria-pressed="workflowLog && !workflowFiles"
            @click="openWorkflowLog"
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M4 2h8l4 4v12H4ZM11 2v5h5M7 10h6m-6 4h5" />
            </svg>
            {{ labels.log }}
          </button>
        </template>
      </div>
      <button
        v-if="workspace && !workflowActive"
        type="button"
        class="icon-button preview-files-toggle"
        :aria-expanded="showFiles"
        :title="
          t(showFiles ? 'studio.chat.previewPane.hideFiles' : 'studio.chat.previewPane.showFiles')
        "
        @click="toggleFiles"
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path
            d="M2 15.5V5a1.5 1.5 0 0 1 1.5-1.5h4L10 6h6.5A1.5 1.5 0 0 1 18 7.5V9H6l-2 8H3.5A1.5 1.5 0 0 1 2 15.5Z"
          />
          <path d="M4 17h11.5a1.5 1.5 0 0 0 1.5-1.2L18.5 9H18" />
        </svg>
      </button>
    </header>
    <div
      v-if="active && active.content.kind !== 'changes' && !gameActive && !workflowActive"
      class="preview-path"
    >
      <span :title="active.file.path"
        ><bdi>{{ active.file.path }}</bdi></span
      >
      <button
        v-if="source?.label"
        type="button"
        class="preview-range"
        :title="source.label"
        @click="jumpToRange"
      >
        {{ source.label }}
      </button>
      <button
        v-if="playable"
        type="button"
        class="icon-button preview-play"
        :title="t('studio.chat.gameWorkspace.run')"
        @click="emit('game', playable)"
      >
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3.5v13l11-6.5Z" /></svg>
      </button>
      <template
        v-if="
          content &&
          content.kind !== 'failed' &&
          content.kind !== 'loading' &&
          content.kind !== 'matches'
        "
      >
        <button
          type="button"
          class="icon-button"
          :title="t('studio.chat.presentRevealFile')"
          @click="emit('reveal', active.file)"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M7.5 16H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v1" />
            <circle cx="13" cy="13" r="3.5" />
            <path d="m15.5 15.5 3 3" />
          </svg>
        </button>
        <button
          v-if="project.isOpen"
          type="button"
          class="icon-button"
          :title="t('studio.chat.previewPane.open')"
          @click="emit('open', active.file)"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M10 4H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-5M9 11l8-8m-5 0h5v5" />
          </svg>
        </button>
      </template>
    </div>
    <ChatGameWorkspace
      v-if="gameTab"
      v-show="gameActive && (!showFiles || split)"
      ref="game"
      :visible="visible && gameActive && (!showFiles || split)"
      :workspace="workspace"
      :workspace-name="workspaceName"
      :session-id="sessionId"
      :request="gameRequest"
      @open="
        (path, line) =>
          openFile({ path, workspace, ...(line ? { range: { start: line, end: line } } : {}) })
      "
      @prompt="emit('prompt', $event)"
      @develop="emit('develop', $event)"
      @changed="tree?.refresh()"
    />
    <ChatWorkflowPane
      v-if="workflow && workflowTab"
      v-show="content?.kind === 'workflow' && !workflowFiles"
      ref="workflowPane"
      :key="workflow.id"
      :workflow="workflow"
      :visible="content?.kind === 'workflow' && !workflowFiles"
      :models="workflowModels"
      :skills="workflowSkills"
      :agent-models="agentModels"
      :busy="workflowBusy"
      :log="workflowLog"
      @diagram="workflowLog = false"
      @control="(action, id) => emit('workflowControl', action, id)"
      @templates="emit('workflowTemplates')"
      @handoff="emit('workflowHandoff', $event)"
      @open-output="emit('workflowOutput', $event)"
      @edit="(id, patch) => emit('workflowEdit', id, patch)"
    />
    <div
      v-if="active && content && content.kind !== 'game' && content.kind !== 'workflow'"
      :key="active.key"
      class="preview-body"
      :inert="showFiles && !split"
    >
      <ChatChangesCard
        v-if="content.kind === 'changes'"
        :key="active?.requestId"
        review
        :files="content.review.files"
        :workspace="content.review.workspace"
        :at="content.review.at"
        :branch="content.review.branch"
        @preview="openReviewFile"
      />
      <div v-else-if="content.kind === 'loading'" class="preview-message" role="status">
        {{ t('asset.editor.loadingPreview') }}
      </div>
      <div v-else-if="content.kind === 'matches'" class="preview-matches">
        <p>{{ t('studio.chat.previewPane.chooseMatch') }}</p>
        <button
          v-for="path in content.paths"
          :key="path"
          type="button"
          class="preview-match"
          :title="path"
          @click="chooseMatch(path)"
        >
          {{ path }}
        </button>
      </div>
      <div v-else-if="content.kind === 'failed'" class="preview-message" role="alert">
        {{ content.error || t('studio.chat.previewPane.failed') }}
        <button type="button" class="retry" @click="openFile(active.file)">
          {{ t('studio.chat.previewPane.retry') }}
        </button>
      </div>
      <template v-else-if="content.kind === 'image'">
        <div
          ref="imageViewport"
          class="image-viewport"
          @wheel.ctrl.prevent="setZoom(zoom - Math.sign($event.deltaY) * 25)"
          @dblclick="setZoom(zoom === 100 ? 200 : 100)"
        >
          <img
            :src="content.url"
            :alt="active?.name"
            :style="{ width: zoom + '%', height: zoom + '%' }"
            draggable="false"
            @error="mediaFailed"
          />
        </div>
        <div class="zoom-tools">
          <button
            type="button"
            class="icon-button"
            :title="t('graph.semanticTimeline.zoomOut')"
            :disabled="zoom <= 25"
            @click="setZoom(zoom - 25)"
          >
            −
          </button>
          <button
            type="button"
            class="zoom-reset"
            :title="t('graph.semanticTimeline.zoomReset')"
            @click="setZoom(100)"
          >
            {{ zoom }}%
          </button>
          <button
            type="button"
            class="icon-button"
            :title="t('graph.semanticTimeline.zoomIn')"
            :disabled="zoom >= 400"
            @click="setZoom(zoom + 25)"
          >
            +
          </button>
        </div>
      </template>
      <video
        v-else-if="content.kind === 'video'"
        ref="media"
        :src="content.url"
        controls
        preload="metadata"
        @error="mediaFailed"
      />
      <audio
        v-else-if="content.kind === 'audio'"
        ref="media"
        :src="content.url"
        controls
        preload="metadata"
        @error="mediaFailed"
      />
      <ModelPreview
        v-else-if="content.kind === 'model'"
        class="preview-model"
        :relative-path="content.relativePath"
      />
      <template v-else-if="content.kind === 'text' || content.kind === 'markdown'">
        <div v-if="!content.text" class="preview-message">
          {{ t('studio.chat.previewPane.emptyFile') }}
        </div>
        <div
          v-else-if="source && sourceWindow"
          ref="sourceViewport"
          class="preview-source"
          tabindex="0"
          :style="{ '--line-height': PREVIEW_LINE_HEIGHT + 'px', '--digits': source.digits + 'ch' }"
          @scroll="sourceTop = ($event.target as HTMLElement).scrollTop"
        >
          <div class="source-scroll-area" :style="{ height: source.height + 'px' }">
            <div class="source-window" :style="{ top: sourceWindow.top + 'px' }">
              <div
                v-for="row in sourceWindow.rows"
                :key="row.number"
                class="preview-line"
                :class="{ 'is-highlighted': row.highlighted }"
                :data-line="row.number"
              >
                <span class="line-number" aria-hidden="true">{{ row.number }}</span>
                <span v-if="highlight" class="line-text"
                  ><span
                    v-for="(piece, index) in highlight(row.number)"
                    :key="index"
                    :data-syntax="piece.kind || undefined"
                    >{{ piece.text }}</span
                  ></span
                >
                <span v-else class="line-text">{{ row.text }}</span>
              </div>
            </div>
          </div>
        </div>
        <article v-else-if="markdown" class="md-body" @click="copyCode" v-html="markdown" />
        <pre v-else>{{ content.text }}</pre>
      </template>
    </div>
    <ChatColumnDivider
      v-if="split"
      class="tree-resizer"
      :column="fileColumn"
      :label="t('studio.chat.previewPane.resizeFiles')"
      right
      @resize="resizeFiles"
      @commit="saveSplit"
      @reset="resetFiles"
    />
    <ChatFileTree
      v-if="workspace && visible"
      ref="tree"
      v-show="showFiles"
      :key="workspace"
      :workspace="workspace"
      :name="workspaceName"
      :file="
        gameActive
          ? game?.selectedFile
          : active?.content.kind === 'changes' || workflowActive
            ? undefined
            : active?.file
      "
      :class="{ 'tree-only': !split }"
      @open="openFile({ path: $event, workspace })"
      @close="closeFiles"
    />
  </aside>
</template>

<style scoped>
.chat-preview-pane {
  container-type: inline-size;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 0 var(--files-width);
  grid-template-rows: auto auto minmax(0, 1fr);
  flex: none;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-panel);
  color: var(--text);
  font-size: 12px;
}
.tree-resizer {
  grid-area: 3 / 2;
}
.chat-file-tree {
  grid-area: 3 / 3;
}
.chat-file-tree.tree-only {
  grid-area: 3 / 1 / 4 / -1;
  z-index: 1;
}
.preview-header,
.preview-path,
.preview-tabs,
.preview-tab,
.zoom-tools {
  display: flex;
  align-items: center;
  gap: 4px;
}
.preview-header,
.preview-path {
  grid-column: 1 / -1;
  padding-right: 8px;
  border-bottom: 1px solid var(--border);
  color: var(--text-muted);
}
.preview-header {
  height: var(--chat-header-height, 44px);
  box-sizing: border-box;
}
.preview-files-toggle[aria-expanded='true'] {
  background: var(--accent-18);
  color: var(--accent-fg);
}
.preview-tabs {
  position: relative;
  align-items: stretch;
  height: 100%;
  flex: 1;
  min-width: 0;
  gap: 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.preview-tab {
  flex: none;
  max-width: min(200px, 82%);
  padding: 0 6px 0 12px;
  border-right: 1px solid var(--border);
}
.preview-tab:hover,
.preview-tab.is-active {
  background: var(--bg-elevated);
  color: var(--text);
}
.preview-tab.is-active {
  box-shadow: inset 0 -2px var(--accent);
}
.workflow-icon {
  vertical-align: -3px;
  margin-right: 5px;
}
.preview-header .workflow-tab {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 7px;
  padding: 0 14px;
}
.workflow-tab:hover,
.workflow-tab.is-active {
  background: var(--bg-elevated);
  color: var(--text);
}
.workflow-tab.is-active {
  box-shadow: inset 0 -2px var(--accent);
}
button {
  padding: 0;
  color: inherit;
  cursor: pointer;
  border: 0;
  background: none;
  font: inherit;
}
.preview-tab-name,
.preview-path > span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.preview-tab-name {
  height: 100%;
}
.preview-path {
  height: 32px;
  padding-left: 12px;
  font-size: 11px;
}
.preview-path > span {
  flex: 1;
  direction: rtl;
  text-align: left;
  user-select: text;
}
.preview-range {
  max-width: 44%;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  padding: 2px 5px;
  color: var(--accent-fg);
  font-family: var(--mono);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
.icon-button {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 5px;
  flex: none;
  font-size: 16px;
}
.icon-button:enabled:hover,
.retry:hover,
.zoom-reset:hover {
  background: var(--bg-hover);
  color: var(--text);
}
.icon-button:disabled {
  opacity: 0.35;
  cursor: default;
}
svg {
  width: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.close-tab {
  width: 18px;
  height: 18px;
}
.close-tab svg {
  width: 13px;
}
.preview-body {
  grid-area: 3 / 1;
  container-type: inline-size;
  min-width: 0;
  position: relative;
  min-height: 0;
  display: flex;
  overflow: hidden;
  background: var(--bg);
}
.preview-message {
  display: grid;
  justify-items: center;
  gap: 12px;
  margin: auto;
  padding: 24px;
  color: var(--text-muted);
  text-align: center;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.preview-message svg {
  width: 36px;
  opacity: 0.65;
}
.preview-matches {
  flex: 1;
  padding: 12px;
  overflow: auto;
}
.preview-matches p {
  margin: 2px 6px 10px;
  color: var(--text-muted);
}
.preview-match {
  display: block;
  width: 100%;
  padding: 8px 6px;
  border-top: 1px solid var(--border);
  border-radius: 0;
  text-align: left;
  overflow-wrap: anywhere;
  font: 12px/1.5 var(--mono);
}
.preview-match:hover {
  background: var(--bg-hover);
  color: var(--accent-fg);
}
.retry,
.zoom-tools {
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-elevated);
}
.retry {
  padding: 4px 14px;
}
.image-viewport,
video,
.preview-body .preview-model {
  width: 100%;
  height: 100%;
  min-height: 0;
  border: 0;
  border-radius: 0;
  background: var(--graph-preview-bg);
}
.image-viewport {
  display: flex;
  overflow: auto;
}
img {
  margin: auto;
  flex: none;
  object-fit: contain;
  max-width: none;
}
.zoom-tools {
  position: absolute;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  padding: 3px;
  box-shadow: 0 1px 6px rgb(0 0 0 / 12%);
}
.zoom-reset {
  width: 48px;
  line-height: 24px;
  border-radius: 5px;
  font-variant-numeric: tabular-nums;
}
audio {
  margin: auto;
  width: min(460px, 90%);
}
pre,
article {
  flex: 1;
  padding: 18px;
  margin: 0;
  overflow: auto;
  user-select: text;
}
pre {
  font: 12px/1.6 var(--mono);
  tab-size: 4;
}
.preview-source {
  flex: 1;
  overflow: auto;
  overflow-anchor: none;
  font: 12px/var(--line-height) var(--mono);
  tab-size: 4;
  user-select: text;
}
.source-scroll-area {
  position: relative;
}
.source-window {
  position: absolute;
  min-width: 100%;
  width: max-content;
}
.preview-line {
  --line-bg: var(--bg);
  display: flex;
  height: var(--line-height);
  background: var(--line-bg);
}
.line-number {
  position: sticky;
  left: 0;
  flex: none;
  width: calc(var(--digits) + 24px);
  box-sizing: border-box;
  padding-right: 10px;
  background: var(--line-bg);
  color: var(--text-muted);
  text-align: right;
  user-select: none;
  border-right: 1px solid var(--border);
}
.line-text {
  padding: 0 12px;
  white-space: pre;
}
.line-text [data-syntax='keyword'] {
  color: light-dark(#003ea8, #72b7ff);
}
.line-text [data-syntax='type'] {
  color: light-dark(#006e66, #55d6c2);
}
.line-text [data-syntax='call'] {
  color: light-dark(#704712, #e8db96);
}
.line-text [data-syntax='variable'] {
  color: light-dark(#114f82, #9cdcfe);
}
.line-text [data-syntax='string'],
.line-text [data-syntax='regexp'] {
  color: light-dark(#a02c12, #e9a785);
}
.line-text [data-syntax='comment'] {
  color: light-dark(#387028, #89b979);
}
.line-text [data-syntax='number'] {
  color: light-dark(#206633, #b5d6a4);
}
.line-text [data-syntax='directive'] {
  color: light-dark(#76349c, #d69bea);
}
@container (width < 300px) {
  pre,
  article {
    padding: 12px 10px;
  }
  article :deep(td),
  article :deep(th) {
    overflow-wrap: normal;
    min-width: 4em;
  }
  .line-number {
    width: calc(var(--digits) + 14px);
    padding-right: 5px;
  }
  .line-text {
    padding: 0 6px;
  }
}
.preview-line.is-highlighted {
  --line-bg: color-mix(in srgb, var(--accent) 14%, var(--bg));
}
.is-highlighted .line-number {
  color: var(--accent-fg);
  box-shadow: inset 2px 0 var(--accent);
}
article :deep(img[data-src]) {
  display: none;
}
</style>
