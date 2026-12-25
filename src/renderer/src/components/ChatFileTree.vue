<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useStudioI18n } from '../composables/useStudioI18n'
import {
  fileMenuActions,
  fileMenuPath,
  type FileMenuTarget
} from '../features/chat/previewFileMenu'
import { usePreviewFiles } from '../features/chat/previewFiles'
import type { ChatPreviewFile } from '../features/chat/previewTabs'
import { chatPreviewKind } from '../features/media/chatPreviewKind'
import { placeFixedMenu } from '../utils/clampFixedMenuPosition'
import { copyTextToClipboard } from '../utils/copyText'

const props = defineProps<{ workspace: string; name: string; file?: ChatPreviewFile }>()
const emit = defineEmits<{ open: [path: string]; close: [] }>()
const { t } = useStudioI18n()
const label = (key: string) => t('studio.chat.previewPane.files.' + key)
const { rows, filter, query, selected, toggle, refresh } = usePreviewFiles(
  props.workspace,
  () => props.file,
  (input) => window.studio.listHarnessFiles(input)
)
defineExpose({ refresh })
const search = ref<HTMLInputElement>()
const viewport = ref<HTMLElement>()
const top = ref(0)
const height = ref(0)
const rowHeight = computed(() => (query.value ? 40 : 26))
const pageSize = computed(() => Math.ceil(height.value / rowHeight.value))
const first = computed(() => {
  const start = Math.min(
    Math.floor(top.value / rowHeight.value),
    rows.value.length - pageSize.value
  )
  return Math.max(0, start - 5)
})
const visible = computed(() => rows.value.slice(first.value, first.value + pageSize.value + 11))
const activeIndex = computed(() => rows.value.findIndex((row) => 'entry' in row && row.selected))

const menu = ref<HTMLElement>()
const target = ref<FileMenuTarget>()
const notice = ref('')
let noticeTimer: ReturnType<typeof setTimeout>
function notify(message: string): void {
  clearTimeout(noticeTimer)
  notice.value = message
  noticeTimer = setTimeout(() => (notice.value = ''), 3000)
}
onBeforeUnmount(() => clearTimeout(noticeTimer))

function closeMenu(): void {
  menu.value?.hidePopover()
  target.value = undefined
}
function onScroll(event: Event): void {
  top.value = (event.currentTarget as HTMLElement).scrollTop
  if (target.value) closeMenu()
}
async function showMenu(event: MouseEvent, entry?: FileMenuTarget): Promise<void> {
  const anchor = (event.currentTarget as HTMLElement).getBoundingClientRect()
  target.value = entry ?? { name: props.name, path: '', isDirectory: true }
  await nextTick()
  const el = menu.value
  if (!el || !target.value) return
  el.showPopover()
  const atCursor = event.type === 'contextmenu' && (event.clientX || event.clientY)
  const { x, y } = placeFixedMenu(
    el,
    atCursor ? event.clientX : anchor.left,
    atCursor ? event.clientY : anchor.bottom
  )
  el.style.left = x + 'px'
  el.style.top = y + 'px'
  el.querySelector('button')?.focus({ preventScroll: true })
}
watch(target, (entry, _, onCleanup) => {
  if (!entry) return
  window.addEventListener('blur', closeMenu)
  window.addEventListener('resize', closeMenu)
  onCleanup(() => {
    window.removeEventListener('blur', closeMenu)
    window.removeEventListener('resize', closeMenu)
  })
})
function moveMenu(direction: number): void {
  const items = Array.from(menu.value?.querySelectorAll('button') ?? [])
  const index = items.findIndex((item) => item === document.activeElement)
  items[(index + direction + items.length) % items.length]?.focus()
}
async function runAction(action: ReturnType<typeof fileMenuActions>[number]): Promise<void> {
  const entry = target.value
  closeMenu()
  if (!entry) return
  const { path } = entry
  if (action === 'refresh') return refresh()
  if (action === 'preview') return emit('open', path)
  if (action === 'expand' || action === 'collapse') return toggle(path)
  if (action === 'copyAbsolute' || action === 'copyRelative') {
    const copied = await copyTextToClipboard(
      fileMenuPath(props.workspace, path, action === 'copyRelative')
    )
    return notify(copied ? t('studio.chat.copied') : label('copyFailed'))
  }
  try {
    const result = await window.studio.openHarnessFile({
      mode: 'showInFolder',
      workspace: props.workspace,
      path
    })
    if (!result.ok) notify(result.error || label('openFailed'))
  } catch {
    notify(label('openFailed'))
  }
}

watch(viewport, (el, _, onCleanup) => {
  if (!el) return
  const observer = new ResizeObserver(() => {
    const wasHidden = !height.value
    height.value = el.clientHeight
    if (target.value) closeMenu()
    if (wasHidden && height.value && activeIndex.value >= 0) reveal(activeIndex.value)
  })
  observer.observe(el)
  onCleanup(() => observer.disconnect())
})
function reveal(index: number): void {
  const el = viewport.value
  if (!el?.clientHeight) return
  const y = index * rowHeight.value
  if (y < el.scrollTop || y + rowHeight.value > el.scrollTop + el.clientHeight)
    el.scrollTop = Math.max(0, y - Math.floor(el.clientHeight / 3))
  top.value = el.scrollTop
}
watch(
  [selected, query, activeIndex],
  ([path, filter, index], [oldPath, oldFilter, oldIndex]) => {
    // Keep the folder being browsed in view when expansion shifts the active file down.
    if (filter !== oldFilter || (index >= 0 && (oldIndex < 0 || path !== oldPath))) {
      reveal(Math.max(0, index))
    }
  },
  { flush: 'post' }
)

function clearFilter(): void {
  filter.value = ''
  search.value?.focus()
}
function onEnter(event: KeyboardEvent): void {
  const row = rows.value[0]
  if (!event.isComposing && query.value && row && 'entry' in row) emit('open', row.entry.path)
}
async function move(index: number, direction: number): Promise<void> {
  for (let i = index + direction; i >= 0 && i < rows.value.length; i += direction) {
    if (!('entry' in rows.value[i])) continue
    reveal(i)
    await nextTick()
    viewport.value?.querySelector<HTMLButtonElement>('[data-index="' + i + '"]')?.focus()
    return
  }
}
function glyph(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase()
  if (ext === 'md' || ext === 'mdx') return 'M↓'
  if (ext === 'cs') return 'C#'
  if (ext === 'ts' || ext === 'js') return ext.toUpperCase()
  if (ext === 'json') return '{}'
  return /\.(html?|vue|xml|tsx|jsx|py|cpp|css|rs|go|java|sh)$/i.test(name) ? '<>' : ''
}
</script>

<template>
  <nav
    class="chat-file-tree"
    :aria-label="label('title')"
    @keydown.esc.stop="filter ? clearFilter() : emit('close')"
  >
    <div class="tree-filter">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="6.8" cy="6.8" r="4.8" />
        <path d="m10.5 10.5 3.6 3.6" />
      </svg>
      <input
        ref="search"
        v-model="filter"
        :placeholder="label('filter')"
        :aria-label="label('filter')"
        autocomplete="off"
        spellcheck="false"
        @keydown.enter.prevent="onEnter"
        @keydown.down.prevent="move(-1, 1)"
      />
      <button v-if="filter" type="button" :title="label('clear')" @click="clearFilter">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg>
      </button>
    </div>
    <div class="tree-heading" @contextmenu.prevent.stop="showMenu($event)">
      <button
        class="tree-root"
        type="button"
        :title="workspace"
        aria-haspopup="menu"
        @click="showMenu($event)"
      >
        <bdi>{{ name }}</bdi>
      </button>
      <button class="tree-refresh" type="button" :title="label('refresh')" @click="refresh">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M13.5 7a5.6 5.6 0 1 0-.9 4M10 7h3.5V3.5" />
        </svg>
      </button>
    </div>
    <div
      ref="viewport"
      class="tree-list"
      @contextmenu.prevent.stop="showMenu($event)"
      @scroll="onScroll"
    >
      <div
        :style="{ height: rows.length * rowHeight + 'px', paddingTop: first * rowHeight + 'px' }"
      >
        <template
          v-for="(row, i) in visible"
          :key="'entry' in row ? row.entry.path : row.path + '/'"
        >
          <button
            v-if="'entry' in row"
            class="tree-row"
            type="button"
            :class="{
              'is-active': row.selected,
              'is-directory': row.entry.isDirectory,
              'is-target': target?.path === row.entry.path
            }"
            aria-haspopup="menu"
            :aria-current="row.selected ? 'page' : undefined"
            :aria-expanded="row.expanded"
            :title="row.entry.path"
            :data-path="row.entry.path"
            :data-index="first + i"
            :style="{ paddingLeft: 'min(40%, ' + (row.depth * 12 + 6) + 'px)' }"
            @click="row.entry.isDirectory ? toggle(row.entry.path) : emit('open', row.entry.path)"
            @contextmenu.prevent.stop="showMenu($event, { ...row.entry, expanded: row.expanded })"
            @keydown.up.prevent="move(first + i, -1)"
            @keydown.down.prevent="move(first + i, 1)"
            @keydown.left.prevent="row.expanded && toggle(row.entry.path)"
            @keydown.right.prevent="row.expanded === false && toggle(row.entry.path)"
          >
            <svg
              v-if="row.entry.isDirectory"
              class="tree-arrow"
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path d="m6 4 4 4-4 4" />
            </svg>
            <span
              v-else-if="glyph(row.entry.name)"
              class="tree-glyph"
              :data-glyph="glyph(row.entry.name)"
              aria-hidden="true"
              >{{ glyph(row.entry.name) }}</span
            >
            <svg
              v-else-if="chatPreviewKind(row.entry.name) === 'image'"
              class="tree-image"
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <rect x="1.5" y="2" width="13" height="12" rx="2" />
              <circle cx="5.5" cy="6" r="1" />
              <path d="m2 12 3-3 2 2 4-4 3 3" />
            </svg>
            <svg v-else viewBox="0 0 16 16" aria-hidden="true">
              <path d="M9 1.5H3v13h10v-9zm0 0v4h4" />
            </svg>
            <span class="tree-name">
              <bdi>{{ row.entry.name }}</bdi>
              <small v-if="query">{{
                row.entry.path.slice(0, -row.entry.name.length - 1) || name
              }}</small>
            </span>
          </button>
          <div
            v-else
            class="tree-status"
            role="status"
            :title="label(row.status)"
            :style="{ paddingLeft: 'min(40%, ' + (row.depth * 12 + 8) + 'px)' }"
          >
            {{ label(row.status) }}
          </div>
        </template>
      </div>
    </div>
    <div
      ref="menu"
      class="tree-menu"
      role="menu"
      popover="auto"
      :aria-label="target?.name"
      @toggle="!menu?.matches(':popover-open') && (target = undefined)"
      @keydown.stop
      @keydown.esc.prevent="closeMenu"
      @keydown.up.prevent="moveMenu(-1)"
      @keydown.down.prevent="moveMenu(1)"
      @keydown.tab="closeMenu"
      @contextmenu.prevent.stop
    >
      <template v-if="target">
        <bdi :title="target.path || workspace">{{ target.name }}</bdi>
        <button
          v-for="action in fileMenuActions(target)"
          :key="action"
          type="button"
          role="menuitem"
          tabindex="-1"
          @click="runAction(action)"
        >
          {{ action === 'preview' ? t('studio.chat.previewPane.preview') : label(action) }}
        </button>
      </template>
    </div>
    <div v-if="notice" class="tree-notice" role="status">{{ notice }}</div>
  </nav>
</template>

<style scoped>
.chat-file-tree {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-panel);
  color: var(--text);
  --row-height: v-bind("rowHeight + 'px'");
}
button,
input {
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  color: inherit;
}
button,
.tree-filter,
.tree-heading {
  display: flex;
  align-items: center;
  gap: 6px;
}
button {
  cursor: pointer;
  border-radius: 5px;
  justify-content: center;
}
button:hover {
  background: var(--bg-hover);
}
svg {
  width: 14px;
  height: 14px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  color: var(--text-muted);
}
.tree-filter {
  flex: none;
  margin: 9px 8px 4px;
  padding: 0 6px;
  height: 27px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg);
}
.tree-filter:focus-within {
  border-color: var(--accent);
}
input {
  flex: 1;
  min-width: 0;
  outline: none;
}
input::placeholder {
  color: var(--text-muted);
}
.tree-heading {
  padding: 2px 8px 3px 12px;
  font-weight: 600;
}
.tree-root {
  flex: 1;
  min-width: 0;
  text-align: left;
}
.tree-refresh,
.tree-filter button {
  flex: none;
  width: 21px;
  height: 21px;
}
.tree-list {
  flex: 1;
  min-height: 0;
  overflow: auto;
  scrollbar-width: thin;
  overflow-anchor: none;
  padding: 0 4px;
}
.tree-list > div {
  box-sizing: border-box;
}
.tree-row,
.tree-status {
  height: var(--row-height);
  padding-right: 6px;
  width: 100%;
  text-align: left;
  box-sizing: border-box;
}
.tree-status {
  line-height: var(--row-height);
  color: var(--text-muted);
}
.tree-row.is-active {
  background: var(--accent-18);
  box-shadow: inset 2px 0 var(--accent);
}
.tree-row.is-target {
  background: var(--bg-hover);
}
.tree-menu,
.tree-notice {
  padding: 5px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--bg-elevated);
  color: var(--text);
  box-shadow: 0 6px 20px rgb(0 0 0 / 24%);
}
.tree-menu {
  position: fixed;
  inset: auto;
  margin: 0;
  box-sizing: border-box;
  width: min(202px, 100vw - 16px);
  max-height: calc(100vh - 16px);
}
.tree-menu bdi {
  padding: 4px 8px 6px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--border);
  color: var(--text-muted);
  font-size: 11px;
}
.tree-menu button {
  width: 100%;
  padding: 6px 8px;
  justify-content: flex-start;
}
.tree-menu button:focus-visible {
  outline: 1px solid var(--accent);
  outline-offset: -1px;
}
.tree-notice {
  position: absolute;
  bottom: 8px;
  left: 8px;
  right: 8px;
  text-align: center;
  overflow-wrap: anywhere;
  pointer-events: none;
}
.tree-row:focus-visible {
  outline: 1px solid var(--accent);
  outline-offset: -1px;
}
.tree-row[aria-expanded='true'] .tree-arrow {
  transform: rotate(90deg);
}
.tree-image {
  color: light-dark(#7d43b8, #c39bef);
}
.tree-glyph {
  flex: 0 0 14px;
  text-align: center;
  font: bold 10px/14px var(--mono);
  color: light-dark(#b64e0b, #edaa6e);
}
.tree-glyph:is([data-glyph='M↓'], [data-glyph='C#']) {
  color: light-dark(#158049, #60ce92);
}
.tree-glyph[data-glyph='TS'] {
  color: var(--accent-fg);
}
.tree-name,
.tree-heading bdi {
  flex: 1;
  min-width: 0;
}
bdi,
small,
.tree-status {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
small {
  color: var(--text-muted);
  font-size: 11px;
}
</style>
