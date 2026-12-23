<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useStudioI18n } from '../composables/useStudioI18n'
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
import ModelPreview from './ModelPreview.vue'

const emit = defineEmits<{
  showChat: []
  open: [file: ChatPreviewFile]
  reveal: [file: ChatPreviewFile]
}>()
const { t } = useStudioI18n()
const project = useProjectStore()
const {
  tabs,
  active,
  openFile,
  openChanges: showChanges,
  chooseMatch,
  closeTab,
  backToChat,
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
const activeFile = computed(() =>
  active.value?.content.kind === 'changes' ? undefined : active.value?.file
)
defineExpose({ openFile, openChanges, activeFile, backToChat })

const tabBar = ref<HTMLElement>()
const media = ref<HTMLMediaElement>()
const imageViewport = ref<HTMLElement>()
const zoom = ref(100)
const content = computed(() => active.value?.content)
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
  if (!bar || !tab) return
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
  active,
  () => {
    media.value?.pause()
    zoom.value = 100
  },
  { flush: 'sync' }
)
watch([active, () => tabs.length], revealActiveTab, { flush: 'post' })
watch(active, (tab) => {
  if (!tab) emit('showChat')
})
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
  <section
    v-if="tabs.length"
    class="chat-preview-pane"
    :class="{ 'is-viewing': !!active }"
    :aria-label="t('studio.chat.previewPane.title')"
    @keydown.esc.stop="backToChat"
  >
    <header class="preview-header">
      <button type="button" class="preview-back" :aria-pressed="!active" @click="backToChat">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path v-if="active" d="M7 3 2 8l5 5M2 8h12" />
          <path
            v-else
            d="M3 2h10a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H7l-4 2v-2a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z"
          />
        </svg>
        {{ t(active ? 'studio.chat.previewPane.back' : 'studio.chat.previewPane.chat') }}
      </button>
      <div ref="tabBar" class="preview-tabs" @wheel="scrollTabs">
        <div
          v-for="tab in tabs"
          :key="tab.key"
          class="preview-tab"
          :class="{ 'is-active': active === tab }"
          @click.middle.prevent="closeTab(tab)"
        >
          <button
            type="button"
            class="preview-tab-name"
            :title="tab.file.path"
            :aria-pressed="active === tab"
            @click="active = tab"
          >
            {{ tab.name }}
          </button>
          <button
            type="button"
            class="icon-button close-tab"
            :title="t('studio.chat.previewPane.closeTab', { name: tab.name })"
            @click="closeTab(tab)"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg>
          </button>
        </div>
      </div>
    </header>
    <div v-if="active && active.content.kind !== 'changes'" class="preview-path">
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
    <div v-if="active && content" :key="active.key" class="preview-body">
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
  </section>
</template>

<style scoped>
.chat-preview-pane {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  flex: none;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-panel);
  color: var(--text);
  font-size: 12px;
}
.chat-preview-pane.is-viewing {
  flex: 1;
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
  flex: none;
  padding-right: 8px;
  border-bottom: 1px solid var(--border);
  color: var(--text-muted);
}
.preview-header {
  gap: 0;
  height: 35px;
  padding-right: 0;
}
.preview-back {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 100%;
  flex: none;
  padding: 0 11px;
  border-right: 1px solid var(--border);
  white-space: nowrap;
}
.preview-back svg {
  width: 14px;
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
.preview-back:hover,
.preview-back[aria-pressed='true'],
.preview-tab:hover,
.preview-tab.is-active {
  background: var(--bg-elevated);
  color: var(--text);
}
.preview-back[aria-pressed='true'],
.preview-tab.is-active {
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
  flex: 1;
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
