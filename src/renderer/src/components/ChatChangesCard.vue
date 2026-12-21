<script setup lang="ts">
/**
 * 对话内的 Git 变更预览卡。
 *
 * 列出这一轮 agent 改动过的文件（状态 / 增删行数），点开才按需拉取该文件的统一
 * diff 并逐行染色（新增绿 / 删除红 / hunk 蓝）。
 *
 * 只读展示：不提供 stage / commit / 回滚等写操作——预览的职责是「让我看清改了什么」，
 * 是否落库仍由用户在 git 客户端决定。diff 不落 localStorage，展开一次缓存一份。
 */
import { computed, onMounted, ref, shallowReactive } from 'vue'
import {
  parseUnifiedDiff,
  type GitChangeFile,
  type GitDiffLine,
  type GitFileStatus
} from '@shared/git'
import { useStudioI18n } from '../composables/useStudioI18n'

/** 单个文件最多渲染的 diff 行数（超大 diff 只展示前若干行 + 截断提示） */
const MAX_DIFF_LINES = 600

const props = defineProps<{
  files: GitChangeFile[]
  at: number
  branch?: string
  workspace?: string
  review?: boolean
}>()

const emit = defineEmits<{ refresh: []; review: []; preview: [path: string] }>()

const { t } = useStudioI18n()

interface DiffView {
  lines: GitDiffLine[]
  truncated: boolean
  binary: boolean
  loading: boolean
  error: string
}

const expanded = ref<Set<string>>(new Set())
const diffs = shallowReactive(new Map<string, DiffView>())
const COLLAPSED_COUNT = 3
const showAll = ref(false)
const visibleFiles = computed(() =>
  props.review || showAll.value ? props.files : props.files.slice(0, COLLAPSED_COUNT)
)

const totalAdditions = computed(() => props.files.reduce((sum, file) => sum + file.additions, 0))
const totalDeletions = computed(() => props.files.reduce((sum, file) => sum + file.deletions, 0))
const metadata = computed(() =>
  [
    props.branch,
    t('studio.chat.gitChangesUpdated', { time: new Date(props.at).toLocaleTimeString() })
  ]
    .filter(Boolean)
    .join(' · ')
)

const STATUS_KEYS: Record<GitFileStatus, string> = {
  added: 'studio.chat.gitChangeAdded',
  modified: 'studio.chat.gitChangeModified',
  deleted: 'studio.chat.gitChangeDeleted',
  renamed: 'studio.chat.gitChangeRenamed',
  copied: 'studio.chat.gitChangeCopied',
  untracked: 'studio.chat.gitChangeUntracked',
  conflicted: 'studio.chat.gitChangeConflicted'
}

function statusLabel(status: GitFileStatus): string {
  return t(STATUS_KEYS[status])
}

function isOpen(path: string): boolean {
  return expanded.value.has(path)
}

function canPreview(file: GitChangeFile): boolean {
  return file.status !== 'deleted'
}

/** 展开 / 收起单个文件：首次展开拉取 diff，之后直接用缓存 */
async function toggleDiff(file: GitChangeFile): Promise<void> {
  const path = file.path
  const next = new Set(expanded.value)
  if (next.has(path)) {
    next.delete(path)
    expanded.value = next
    return
  }
  next.add(path)
  expanded.value = next
  const cached = diffs.get(path)
  if (cached && !cached.error) return

  const empty = { lines: [], truncated: false, binary: false, loading: false, error: '' }
  diffs.set(path, { ...empty, loading: true })
  try {
    const result = await window.studio.getGitFileDiff({ path, workspace: props.workspace })
    if (result.binary) {
      diffs.set(path, { ...empty, binary: true })
      return
    }
    const all = parseUnifiedDiff(result.diff)
    diffs.set(path, {
      ...empty,
      lines: all.slice(0, MAX_DIFF_LINES),
      truncated: result.truncated || all.length > MAX_DIFF_LINES,
      error: all.length ? '' : t('studio.chat.gitChangesNoDiff')
    })
  } catch {
    diffs.set(path, { ...empty, error: t('studio.chat.gitChangesFailed') })
  }
}

// The side panel opens only one text diff. Remaining files are read on demand.
onMounted(() => {
  if (!props.review) return
  const first = props.files.find((file) => !file.binary)
  if (first) void toggleDiff(first)
})
</script>

<template>
  <div class="changes-card" :class="{ 'changes-review': review }">
    <div class="changes-head">
      <span class="changes-icon" aria-hidden="true">
        <svg viewBox="0 0 20 20">
          <path
            d="M5 2.5h7l4 4v10A1.5 1.5 0 0 1 14.5 18H5a1.5 1.5 0 0 1-1.5-1.5V4A1.5 1.5 0 0 1 5 2.5ZM12 3v4h4M7 9h4M9 7v4M7 14h6"
          />
        </svg>
      </span>
      <div class="changes-summary" :title="metadata">
        <strong class="changes-count">{{
          files.length === 1
            ? t('studio.chat.gitChangesSingle')
            : t('studio.chat.gitChangesCount', { count: files.length })
        }}</strong>
        <span class="changes-counts" :title="t('studio.chat.gitChangesBasis')">
          <span class="changes-delta add">+{{ totalAdditions }}</span>
          <span class="changes-delta del">-{{ totalDeletions }}</span>
        </span>
      </div>
      <span v-if="review" class="changes-info" :title="metadata">{{ metadata }}</span>
      <template v-else>
        <button
          type="button"
          class="changes-refresh"
          :title="t('studio.chat.gitChangesRefreshTitle')"
          :aria-label="t('studio.chat.gitChangesRefresh')"
          @click.stop="emit('refresh')"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3 4v5h5m9 7v-5h-5M3.2 9a7 7 0 0 1 13.3-1.6M16.8 11A7 7 0 0 1 3.5 12.6" />
          </svg>
        </button>
        <button type="button" class="changes-view" @click="emit('review')">
          {{ t('studio.chat.gitReviewChanges') }}
        </button>
      </template>
    </div>
    <div v-if="review" class="changes-basis">{{ t('studio.chat.gitChangesBasis') }}</div>
    <ul class="changes-list">
      <li v-for="file in visibleFiles" :key="file.path" class="change-item">
        <div class="change-row">
          <button
            type="button"
            class="change-file"
            :class="{ 'can-preview': canPreview(file) }"
            :title="file.oldPath ? `${file.oldPath} → ${file.path}` : file.path"
            :aria-expanded="canPreview(file) ? undefined : isOpen(file.path)"
            @click="canPreview(file) ? emit('preview', file.path) : toggleDiff(file)"
          >
            <span
              v-if="review || file.status !== 'modified'"
              class="change-badge"
              :class="file.status"
              >{{ statusLabel(file.status) }}</span
            >
            <span class="change-path"
              ><bdi>{{ file.path }}</bdi></span
            >
          </button>
          <button
            type="button"
            class="change-diff-toggle"
            :aria-expanded="isOpen(file.path)"
            :title="t('studio.chat.gitToggleDiff', { path: file.path })"
            :aria-label="t('studio.chat.gitToggleDiff', { path: file.path })"
            @click="toggleDiff(file)"
          >
            <span v-if="file.binary" class="change-note">{{
              t('studio.chat.gitChangesBinary')
            }}</span>
            <span v-else class="change-delta-inline">
              <span class="add">+{{ file.additions }}</span>
              <span class="del">-{{ file.deletions }}</span>
            </span>
            <svg class="change-caret" viewBox="0 0 16 16" aria-hidden="true">
              <path d="m4 6 4 4 4-4" />
            </svg>
          </button>
        </div>
        <div v-if="isOpen(file.path)" class="change-diff">
          <div v-if="diffs.get(file.path)?.loading" class="diff-hint">
            {{ t('studio.chat.gitChangesDiffLoading') }}
          </div>
          <div v-else-if="diffs.get(file.path)?.binary" class="diff-hint">
            {{ t('studio.chat.gitChangesBinary') }}
          </div>
          <div v-else-if="diffs.get(file.path)?.error" class="diff-hint">
            {{ diffs.get(file.path)?.error }}
          </div>
          <template v-else>
            <div class="diff-body">
              <!-- v-text：diff 行按 white-space: pre 渲染，内容不能带额外换行 / 缩进空白 -->
              <div
                v-for="(line, index) in diffs.get(file.path)?.lines ?? []"
                :key="index"
                class="diff-line"
                :class="line.type"
                v-text="line.text || ' '"
              />
            </div>
            <div v-if="diffs.get(file.path)?.truncated" class="diff-hint">
              {{ t('studio.chat.gitChangesTruncated') }}
            </div>
          </template>
        </div>
      </li>
    </ul>
    <button
      v-if="!review && files.length > COLLAPSED_COUNT"
      type="button"
      class="changes-more"
      :aria-expanded="showAll"
      @click="showAll = !showAll"
    >
      {{
        showAll
          ? t('studio.chat.gitShowLess')
          : t('studio.chat.gitShowMore', { count: files.length - COLLAPSED_COUNT })
      }}
      <svg class="change-caret" viewBox="0 0 16 16" aria-hidden="true">
        <path d="m4 6 4 4 4-4" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
.changes-card {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: 13px;
  background: var(--bg-panel);
  overflow: hidden;
  color: var(--text);
  font-size: 12px;
}

.changes-review {
  min-height: 0;
  border: 0;
  border-radius: 0;
}

button {
  background: none;
  border: 0;
  color: inherit;
  cursor: pointer;
  font: inherit;
}

button:focus-visible {
  outline: 1px solid var(--accent);
  outline-offset: -2px;
}

svg {
  width: 16px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.changes-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--border);
}

.changes-icon,
.changes-refresh {
  display: grid;
  place-items: center;
  flex: none;
  width: 27px;
  height: 27px;
  padding: 0;
  border-radius: 8px;
  color: var(--text-muted);
}

.changes-icon {
  width: 34px;
  height: 34px;
  margin-right: 4px;
  background: var(--bg-elevated);
}

.changes-icon svg {
  width: 19px;
}

.changes-summary {
  display: grid;
  gap: 1px;
  min-width: 0;
  margin-right: auto;
  line-height: 1.45;
}

.changes-count,
.changes-info {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.changes-count {
  font-size: 13px;
  font-weight: 600;
}

.changes-counts,
.change-delta-inline {
  display: flex;
  gap: 5px;
  font-variant-numeric: tabular-nums;
}

.add {
  color: var(--success, #4ea672);
}

.del {
  color: var(--danger, #d9534f);
}

.changes-view {
  flex: none;
  height: 27px;
  padding: 0 9px;
  border: 1px solid var(--border);
  border-radius: 9px;
}

.changes-view:hover,
.changes-refresh:hover {
  background: var(--bg-hover);
  color: var(--text);
}

.changes-info,
.changes-basis {
  font-size: 11px;
  color: var(--text-muted);
}

.changes-info {
  max-width: 45%;
}

.changes-basis {
  padding: 8px 12px;
  background: var(--bg);
}

.changes-list {
  list-style: none;
  max-height: 260px;
  overflow: auto;
  margin: 0;
  padding: 2px 6px;
}

.changes-review .changes-list {
  max-height: none;
  padding: 0;
}

.changes-review .change-item {
  border-bottom: 1px solid var(--border);
}

.changes-review .change-row {
  padding: 3px 6px;
}

.change-row,
.change-file,
.change-diff-toggle,
.changes-more {
  display: flex;
  align-items: center;
  min-width: 0;
  border-radius: 4px;
}

.change-file,
.change-diff-toggle,
.changes-more {
  gap: 6px;
  padding: 2px 6px;
  min-height: 30px;
  text-align: left;
}

.change-file {
  flex: 1;
}

.change-diff-toggle {
  flex: none;
  gap: 2px;
}

.changes-more {
  padding-left: 12px;
  border-radius: 0;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--bg-elevated) 60%, transparent);
}

.change-row:hover,
.changes-more:hover {
  background: var(--bg-elevated);
  color: var(--text);
}

.change-diff-toggle:hover {
  background: var(--bg-hover);
}

.change-path {
  direction: rtl;
  text-align: left;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.can-preview:hover .change-path {
  color: var(--accent-fg);
  text-decoration: underline;
}

.change-badge,
.change-note {
  flex: none;
  font-size: 10px;
  color: var(--text-muted);
}

.change-badge.added,
.change-badge.untracked {
  color: var(--success, #4ea672);
}

.change-badge.deleted {
  color: var(--danger, #d9534f);
}

.change-badge.conflicted {
  color: var(--warning, #d9a53f);
}

.change-caret {
  flex: none;
  width: 12px;
  color: var(--text-muted);
}

[aria-expanded='true'] .change-caret {
  rotate: 180deg;
}

.change-diff-toggle[aria-expanded='false']:not(:hover, :focus-visible) .change-caret {
  opacity: 0.55;
}

@container (max-width: 300px) {
  .changes-icon,
  .changes-info {
    display: none;
  }
  .changes-head {
    gap: 3px;
    padding: 8px;
  }
  .changes-count {
    font-size: 12px;
  }
  .changes-view {
    padding: 0 6px;
  }
}

.change-diff {
  margin: 2px 0 4px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-elevated);
  overflow: hidden;
}

.changes-review .change-diff {
  margin: 0;
  border: 0;
  border-radius: 0;
}

.diff-body {
  max-height: 300px;
  overflow: auto;
  padding: 4px 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.45;
}

.changes-review .diff-body {
  max-height: none;
  font-size: 12px;
}

.diff-line {
  padding: 0 8px;
  white-space: pre;
}

.diff-line.add {
  background: rgb(78 166 114 / 14%);
}

.diff-line.del {
  background: rgb(217 83 79 / 14%);
}

.diff-line.hunk {
  color: var(--accent, #7aa2f7);
}

.diff-line.meta {
  color: var(--text-muted);
}

.diff-hint {
  padding: 4px 8px;
  font-size: 11px;
  color: var(--text-muted);
}
</style>
