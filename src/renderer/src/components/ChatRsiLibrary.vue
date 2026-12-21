<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { RsiLibrary, RsiLibraryAction } from '@shared/rsi'
import { useStudioI18n } from '../composables/useStudioI18n'

const props = defineProps<{ workspace: string }>()
const { t } = useStudioI18n()
const tr = (key: string) => t('studio.chat.rsi.' + key)
const data = ref<RsiLibrary>()
const pending = ref(false)
const error = ref('')
const confirm = ref<'clear' | 'rollback'>()

async function manage(action: RsiLibraryAction): Promise<void> {
  if (pending.value || !props.workspace) return
  error.value = ''
  pending.value = true
  confirm.value = undefined
  try {
    data.value = await window.studio.rsiLibrary({ workspace: props.workspace, action })
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    pending.value = false
  }
}
onMounted(() => void manage('list'))
</script>
<template>
  <section :aria-busy="pending">
    <p class="muted">{{ workspace || tr('noProject') }}</p>
    <div v-if="error" class="row" role="alert">
      {{ error }}
      <button type="button" @click="manage('list')">
        {{ t('studio.chat.previewPane.retry') }}
      </button>
    </div>
    <p v-if="pending" class="muted">{{ tr('loading') }}</p>
    <template v-if="data">
      <div class="row">
        <strong>{{ tr(data.enabled ? 'libraryEnabled' : 'libraryDisabled') }}</strong>
        <button
          type="button"
          class="library-toggle"
          :disabled="pending"
          @click="manage(data.enabled ? 'disable' : 'enable')"
        >
          {{ tr(data.enabled ? 'disable' : 'enable') }}
        </button>
      </div>
      <p class="muted">{{ tr('libraryHint') }}</p>
      <div class="row actions" v-if="!confirm">
        <button
          type="button"
          class="rollback"
          :disabled="pending || !data.activeId"
          @click="confirm = 'rollback'"
        >
          {{ tr('rollback') }}
        </button>
        <button
          type="button"
          class="danger clear"
          :disabled="pending || (!data.lessons.length && !data.versions.length)"
          @click="confirm = 'clear'"
        >
          {{ tr('clear') }}
        </button>
      </div>
      <div v-else class="row actions" role="alert">
        <span>{{ tr(confirm === 'clear' ? 'confirmClear' : 'confirmRollback') }}</span>
        <button type="button" @click="confirm = undefined">{{ t('common.cancel') }}</button>
        <button type="button" class="danger confirm" @click="manage(confirm)">
          {{ t('common.confirm') }}
        </button>
      </div>
      <h3>{{ tr('lessons') }} · {{ data.lessons.length }}</h3>
      <p v-if="!data.lessons.length" class="muted">{{ tr('noLessons') }}</p>
      <details v-for="lesson in data.lessons" :key="lesson.id">
        <summary>
          {{ lesson.title }} <time>{{ new Date(lesson.at).toLocaleString() }}</time>
        </summary>
        <p>{{ lesson.skill }}</p>
        <ol>
          <li v-for="(step, i) in lesson.workflow" :key="i">{{ step }}</li>
        </ol>
      </details>
      <h3>{{ tr('versions') }} · {{ data.versions.length }}</h3>
      <p v-if="!data.versions.length" class="muted">{{ tr('noVersions') }}</p>
      <details v-for="version in data.versions" :key="version.id">
        <summary>
          <strong v-if="version.id === data.activeId">{{ tr('current') }} · </strong>
          {{ version.id }}
          <time>{{ new Date(version.at).toLocaleString() }}</time>
        </summary>
        <p class="muted">
          {{ t('studio.chat.rsi.versionStats', { wins: version.wins, ties: version.ties }) }} ·
          {{ version.toolOrder.join(' → ') }}
        </p>
        <p>{{ version.guidance }}</p>
        <ol>
          <li v-for="(step, i) in version.steps" :key="i">{{ step }}</li>
        </ol>
      </details>
    </template>
  </section>
</template>
<style scoped>
section {
  overflow-wrap: anywhere;
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.row strong {
  margin-right: auto;
}
h3 {
  font-size: 13px;
  margin: 18px 0 6px;
}
.muted,
time {
  color: var(--text-muted);
  font-size: 12px;
}
time {
  margin-left: 6px;
  white-space: nowrap;
}
p {
  margin: 6px 0 10px;
  white-space: pre-wrap;
}
details {
  border-top: 1px solid var(--border);
}
summary {
  cursor: pointer;
  padding: 10px 0;
}
summary strong {
  color: var(--accent-fg);
}
ol {
  padding-left: 20px;
}
button {
  padding: 5px 10px;
  color: var(--text);
  font: inherit;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: 6px;
  cursor: pointer;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
button:enabled:hover {
  background: var(--bg-hover);
}
.danger,
[role='alert'] {
  color: var(--danger);
}
</style>
