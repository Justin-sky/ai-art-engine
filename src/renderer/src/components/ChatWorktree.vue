<script setup lang="ts">
import { computed, ref } from 'vue'
import type { SessionWorktreeState } from '@shared/sessionWorktree'
import { useStudioI18n } from '../composables/useStudioI18n'
import { canMergeWorktree } from '../features/chat/sessionWorktrees'
import { worktreeLabels } from '../i18n/locales/sessionWorktree'

const props = defineProps<{
  tree: SessionWorktreeState
  loading: boolean
  running: boolean
  unsaved: boolean
}>()
const emit = defineEmits<{
  inspect: []
  merge: [revision: string]
  folder: [root: string]
  preview: [path: string]
}>()
const { locale } = useStudioI18n()
const labels = computed(() => worktreeLabels(locale.value))
const modal = ref<HTMLDialogElement>()
const conflicts = computed(() => new Set(props.tree.conflicts))
const paths = computed(() => [
  ...conflicts.value,
  ...props.tree.files.filter((path) => !conflicts.value.has(path))
])
const isolated = computed(
  () => !!props.tree.workspace && props.tree.workspace !== props.tree.source
)
const canMerge = computed(() =>
  canMergeWorktree(props.tree, props.running || props.loading || props.unsaved)
)
const hint = computed(() => {
  const text = labels.value
  if (props.unsaved) return text.unsaved
  switch (props.tree.status) {
    case 'ready':
      return text.readyHint
    case 'local':
      return text.localHint
    case 'merged':
      return text.mergedHint
    case 'conflict':
      return text.conflictHint
    case 'error':
      return props.tree.message || text.failed
    default:
      return props.running ? text.running : text.mergeHint
  }
})

function show(): void {
  modal.value?.showModal()
  emit('inspect')
}

function preview(path: string): void {
  modal.value?.close()
  emit('preview', path)
}
</script>

<template>
  <button
    type="button"
    class="tree-trigger"
    :class="tree.status"
    :title="labels.title + ' · ' + labels[tree.status]"
    :aria-label="labels.title + ' · ' + labels[tree.status]"
    aria-haspopup="dialog"
    @click="show"
  >
    <svg
      width="16"
      height="16"
      viewBox="0 0 20 20"
      stroke="currentColor"
      fill="none"
      stroke-width="1.6"
      aria-hidden="true"
    >
      <circle cx="5" cy="4" r="2" />
      <circle cx="15" cy="5" r="2" />
      <circle cx="5" cy="16" r="2" />
      <path d="M5 6v8m10-7c0 6-10 1-10 7" />
    </svg>
    <span>{{ labels[tree.status] }}</span>
    <b v-if="paths.length">{{ conflicts.size || paths.length }}</b>
  </button>
  <Teleport to="body">
    <dialog ref="modal" class="worktree" :aria-label="labels.title" @click.self="modal?.close()">
      <section>
        <header>
          <h3>{{ labels.title }}</h3>
          <strong :class="tree.status">{{ labels[tree.status] }}</strong>
          <button class="close" :aria-label="labels.close" @click="modal?.close()">×</button>
        </header>
        <div class="details">
          <button class="folder" :title="labels.open" @click="emit('folder', tree.source)">
            <span>{{ labels.source }}</span>
            <code>{{ tree.source }}</code>
            <span aria-hidden="true">↗</span>
          </button>
          <button
            v-if="isolated"
            class="folder"
            :title="labels.open"
            @click="emit('folder', tree.workspace)"
          >
            <span>{{ labels.folder }}</span>
            <code>{{ tree.workspace }}</code>
            <span aria-hidden="true">↗</span>
          </button>
          <p role="status" :class="tree.status">{{ loading ? labels.preparing : hint }}</p>
          <template v-if="paths.length && tree.status !== 'merged'">
            <h4>{{ labels.changes }} · {{ paths.length }}</h4>
            <ul>
              <li v-for="path in paths" :key="path">
                <button :title="labels.view" @click="preview(path)">
                  <code>{{ path }}</code>
                  <strong v-if="conflicts.has(path)" class="conflict">{{ labels.conflict }}</strong>
                  <span v-else aria-hidden="true">›</span>
                </button>
              </li>
            </ul>
          </template>
          <p v-else-if="tree.status === 'isolated' && !loading">{{ labels.empty }}</p>
        </div>
        <footer>
          <button :disabled="loading" @click="emit('inspect')">{{ labels.check }}</button>
          <button
            v-if="isolated && tree.status !== 'merged'"
            class="primary"
            :disabled="!canMerge"
            @click="canMerge && tree.revision && emit('merge', tree.revision)"
          >
            {{ labels.merge }}
          </button>
          <button v-else class="primary" @click="modal?.close()">{{ labels.close }}</button>
        </footer>
      </section>
    </dialog>
  </Teleport>
</template>

<style scoped>
.tree-trigger,
.worktree button {
  display: flex;
  gap: 6px;
  align-items: center;
  border: 0;
  border-radius: 6px;
  font: inherit;
  cursor: pointer;
  background: transparent;
  color: inherit;
  padding: 5px 7px;
}
.tree-trigger {
  flex: none;
  font-size: 11px;
  padding-inline: 4px;
  white-space: nowrap;
}
.tree-trigger:hover,
.worktree button:not(:disabled):hover {
  background: var(--bg-hover);
}
.tree-trigger.isolated,
.worktree .isolated,
.worktree button.folder:hover {
  color: var(--accent-fg);
}
.tree-trigger.merged,
.worktree .merged {
  color: var(--success);
}
.tree-trigger.conflict,
.worktree .conflict {
  color: var(--warning);
}
.tree-trigger.error,
.worktree .error {
  color: var(--danger);
}
@container chat-main (max-width: 540px) {
  .tree-trigger span {
    display: none;
  }
}
.worktree {
  color: var(--text);
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 0;
  width: min(540px, 92vw);
  font: inherit;
  font-size: 13px;
  box-shadow: 0 18px 60px #0004;
}
.worktree::backdrop {
  background: #0006;
}
section {
  display: flex;
  flex-direction: column;
  max-height: 80vh;
}
header,
footer {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 18px;
}
header {
  border-bottom: 1px solid var(--border);
}
footer {
  justify-content: flex-end;
  border-top: 1px solid var(--border);
}
h3,
h4 {
  margin: 0;
}
.worktree .close {
  margin-left: auto;
  font-size: 19px;
  line-height: 1;
}
.details {
  padding: 12px 18px;
  overflow-y: auto;
}
.folder,
li button {
  width: 100%;
  text-align: left;
}
.folder span:first-child {
  min-width: 7em;
  color: var(--text-muted);
}
code {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  user-select: text;
}
strong {
  font-size: 12px;
}
p {
  color: var(--text-muted);
  line-height: 1.55;
  overflow-wrap: anywhere;
}
ul {
  list-style: none;
  margin: 6px 0 0;
  padding: 0;
}
.worktree footer button {
  border: 1px solid var(--border);
  padding: 7px 12px;
}
.worktree footer .primary,
.worktree footer .primary:not(:disabled):hover {
  background: var(--accent);
  color: var(--on-accent, white);
}
.worktree footer .primary:not(:disabled):hover {
  filter: brightness(1.1);
}
.worktree button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
