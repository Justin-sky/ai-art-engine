<template>
  <nav
    v-if="frames.length"
    class="editor-dive-bar"
    :class="{ 'with-tools': toolbar }"
    data-tutorial-id="graph-dive-bar"
    :aria-label="t('studio.dive.up')"
  >
    <button
      type="button"
      class="dive-up"
      data-tutorial-id="graph-dive-up"
      :title="toolbar ? t('studio.dive.up') + ' · ' + parentTitle : t('studio.dive.up')"
      :aria-label="t('studio.dive.up')"
      @click="emit('popTo', toolbar ? frames.length - 2 : -1)"
    >
      {{ t('studio.dive.up') }}
    </button>
    <ol v-if="!toolbar || frames.length > 1" class="dive-crumbs">
      <li>
        <button type="button" class="dive-crumb" :title="rootTitle" @click="emit('popTo', -1)">
          {{ rootTitle || t('studio.dive.root') }}
        </button>
      </li>
      <li v-for="(frame, index) in frames" :key="frame.key" class="dive-crumb-item">
        <span class="dive-sep" aria-hidden="true">{{ t('studio.dive.sep') }}</span>
        <button
          v-if="!toolbar || index < frames.length - 1"
          type="button"
          class="dive-crumb"
          :title="frame.title"
          :class="{ current: index === frames.length - 1 }"
          :disabled="index === frames.length - 1"
          @click="emit('popTo', index)"
        >
          {{ frame.title }}
        </button>
      </li>
    </ol>
    <div v-if="toolbar" :ref="toolbar" class="dive-tools" />
    <WorkspaceFullscreenBtn
      v-if="showFullscreenToggle"
      :compact="!!toolbar"
      class="dive-fullscreen-btn"
    />
  </nav>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue'
import { useStudioI18n } from '../composables/useStudioI18n'
import { editorDiveKey, type EditorDiveFrame } from '../features/graph/model/editorDive'
import WorkspaceFullscreenBtn from './WorkspaceFullscreenBtn.vue'

const props = withDefaults(
  defineProps<{
    rootTitle: string
    frames: EditorDiveFrame[]
    showFullscreenToggle?: boolean
  }>(),
  {
    showFullscreenToggle: true
  }
)

const emit = defineEmits<{
  popTo: [index: number]
}>()

const { t } = useStudioI18n()
const dive = inject(editorDiveKey, null)
const toolbar = computed(() => (props.frames.at(-1)?.type === 'view' ? dive?.toolbar : undefined))
const parentTitle = computed(
  () => props.frames.at(-2)?.title || props.rootTitle || t('studio.dive.root')
)
</script>

<style scoped>
.editor-dive-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  min-width: 0;
}

.dive-up {
  flex-shrink: 0;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-muted);
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 4px;
  cursor: pointer;
}

.dive-up:hover {
  color: var(--text);
  border-color: var(--text-muted);
}

.dive-crumbs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  min-width: 0;
}

.dive-crumb-item {
  display: inline-flex;
  align-items: center;
  min-width: 0;
}

.dive-sep {
  margin: 0 6px;
  color: var(--text-muted);
  opacity: 0.6;
  font-size: 11px;
}

.dive-crumb {
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  padding: 0;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.dive-crumb:hover:not(:disabled) {
  color: var(--text);
  text-decoration: underline;
}

.dive-crumb.current,
.dive-crumb:disabled {
  color: var(--text);
  cursor: default;
  font-weight: 600;
}

.dive-fullscreen-btn {
  margin-left: auto;
}

.with-tools {
  gap: 6px;
  container: dive-bar / inline-size;
}
.with-tools .dive-up {
  height: 24px;
}
.dive-tools {
  flex: 1;
  min-width: 0;
}
.with-tools .dive-crumbs {
  flex-wrap: nowrap;
  max-width: min(24%, 360px);
}
.with-tools .dive-crumbs li {
  display: flex;
  min-width: 0;
}
.with-tools .dive-crumbs li:last-child {
  flex: none;
}
.with-tools .dive-crumbs li:last-child .dive-sep {
  margin-right: 0;
}
@container dive-bar (max-width: 980px) {
  .with-tools .dive-crumbs {
    display: none;
  }
}
@container dive-bar (max-width: 540px) {
  .with-tools .dive-up {
    font-size: 0;
    padding: 0 6px;
  }
  .with-tools .dive-up::before {
    content: '←';
    font-size: 14px;
  }
}
</style>
