<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { GameWorkspaceProject } from '@shared/gameWorkspace'
import {
  gameNativeActions,
  type GameNativeAction,
  type GameNativeEngine,
  type GameNativeJobRequest,
  type GameNativeRun,
  type GameNativeStatus
} from '@shared/gameNative'
import { nativeMessages } from '../i18n/locales/gameNative'
import { gameEngines } from '../features/chat/gameWorkspace'

const props = defineProps<{ workspace: string; project: GameWorkspaceProject }>()
const emit = defineEmits<{
  open: [path: string, line: number]
  prompt: [text: string]
  report: [run: GameNativeRun]
}>()
const { t, te } = useI18n({ useScope: 'local', messages: nativeMessages })
const engine = computed(() => props.project.kind as GameNativeEngine)
const state = ref<GameNativeStatus>()
const run = computed(() => state.value?.run)
const active = computed(() => run.value?.status === 'running')
const pending = ref(false)
const stopping = ref(false)
const preset = ref('')
const error = ref('')
let generation = 0
let timer: ReturnType<typeof setTimeout> | undefined

function failure(err: unknown) {
  const text = err instanceof Error ? err.message : String(err)
  const key = text.match(/\bNATIVE_[A-Z_]+\b/)?.[0]
  error.value = key && te(key) ? t(key) : text
}

async function request(operation: 'inspect' | 'choose' | 'run', action?: GameNativeAction) {
  const id = ++generation
  clearTimeout(timer)
  error.value = ''
  pending.value = true
  const target = { workspace: props.workspace, path: props.project.path, engine: engine.value }
  try {
    const result = await window.studio.gameNative(
      operation === 'run' && action
        ? {
            ...target,
            operation,
            action,
            preset: action === 'exportDebug' ? preset.value : undefined
          }
        : { ...target, operation: operation === 'choose' ? 'choose' : 'inspect' }
    )
    if (id !== generation) return
    state.value = result
    if (!result.presets.includes(preset.value)) preset.value = result.presets[0] || ''
    if (active.value) schedule()
  } catch (e) {
    if (id === generation) failure(e)
  } finally {
    if (id === generation) pending.value = false
  }
}

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(() => void update('status'), 1000)
}

async function update(operation: GameNativeJobRequest['operation']) {
  const previous = run.value
  if (!previous) return
  const token = generation
  clearTimeout(timer)
  if (operation === 'cancel') stopping.value = true
  try {
    const result = await window.studio.gameNativeJob({ id: previous.id, operation })
    if (token !== generation || !state.value || previous.id !== run.value?.id) return
    if (!active.value && result.status === 'running') return
    const finished = active.value && result.status !== 'running'
    state.value.run = result
    if (finished) emit('report', result)
    if (active.value) schedule()
    else stopping.value = false
  } catch (e) {
    if (token !== generation) return
    failure(e)
    stopping.value = false
    if (active.value && operation !== 'status') schedule()
    else if (operation === 'status') state.value = undefined
  }
}

function diagnose(job: GameNativeRun) {
  const message = t('promptBody', {
    engine: gameEngines[engine.value],
    path: props.project.path,
    action: t(job.action)
  })
  emit(
    'prompt',
    [
      message,
      t(job.status),
      job.reason ? t(job.reason) : '',
      ...(job.tests?.failures || []),
      job.log.slice(-4200)
    ]
      .filter(Boolean)
      .join('\n')
  )
}

watch(
  [() => props.workspace, () => props.project.kind, () => props.project.path],
  () => {
    state.value = undefined
    preset.value = ''
    stopping.value = false
    void request('inspect')
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  generation++
  clearTimeout(timer)
})
</script>

<template>
  <section class="native-editor" :aria-label="t('editor')">
    <header>
      <strong>{{ gameEngines[engine] }} {{ state?.version }}</strong>
      <button type="button" :disabled="pending || active" @click="request('inspect')">
        {{ t('scan') }}
      </button>
      <button type="button" :disabled="pending || active || !state" @click="request('choose')">
        {{ t('choose') }}
      </button>
    </header>
    <p v-if="error" class="failed" role="alert">{{ error }}</p>
    <p v-if="pending && !state">{{ t('checking') }}</p>
    <template v-if="state">
      <code v-if="state.editor" class="editor-path" :title="state.editor">{{ state.editor }}</code>
      <p v-else class="unverified">{{ t('notFound') }}</p>
      <p>{{ t(engine) }}</p>
      <div class="native-actions">
        <select
          v-if="state.presets.length"
          v-model="preset"
          :disabled="active || pending"
          :aria-label="t('preset')"
        >
          <option v-for="name in state.presets" :key="name" :value="name">{{ name }}</option>
        </select>
        <button
          v-for="action in gameNativeActions[engine]"
          :key="action"
          type="button"
          :disabled="pending || active || !state.editor || (action === 'exportDebug' && !preset)"
          :class="{ primary: action === gameNativeActions[engine][0] }"
          @click="request('run', action)"
        >
          {{ t(action) }}
        </button>
      </div>
    </template>
    <template v-if="run">
      <header class="result">
        <strong :class="run.status" role="status">{{ t(run.action) }} · {{ t(run.status) }}</strong>
        <span v-if="run.code !== undefined">{{ t('code', { code: run.code }) }}</span>
        <button v-if="active" type="button" :disabled="stopping" @click="update('cancel')">
          {{ t(stopping ? 'stopping' : 'stop') }}
        </button>
      </header>
      <p v-if="run.reason">{{ t(run.reason) }}</p>
      <p v-if="run.reportUnsaved" class="unverified">{{ t('reportUnsaved') }}</p>
      <div v-if="run.tests">{{ t('summary', { ...run.tests }) }}</div>
      <p v-if="active && run.tests">{{ t('waitingForExit') }}</p>
      <code v-for="name in run.tests?.failures" :key="name">{{ name }}</code>
      <button
        v-for="loc in run.locations"
        :key="loc.path + ':' + loc.line"
        class="file-link"
        type="button"
        @click="emit('open', loc.path, loc.line)"
      >
        {{ loc.path }}:{{ loc.line }}
      </button>
      <div class="native-actions">
        <button type="button" :title="run.reportDir" @click="update('reveal')">
          {{ t('reveal') }}
        </button>
        <button v-if="!active" type="button" @click="diagnose(run)">{{ t('prompt') }}</button>
      </div>
      <details :key="run.id" :open="run.status === 'failed'">
        <summary>{{ t('log') }}</summary>
        <pre>{{ run.log || '…' }}</pre>
      </details>
    </template>
  </section>
</template>

<style scoped>
.native-editor {
  min-width: 0;
  padding: 14px;
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.native-editor > * {
  flex-shrink: 0;
  min-width: 0;
}
header,
.native-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
header strong {
  margin-right: auto;
  color: var(--text);
  font-size: 13px;
}
.result {
  border-top: 1px solid var(--border);
  padding-top: 10px;
}
p,
.editor-path,
header {
  margin: 0;
  color: var(--text-muted);
}
.editor-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  direction: rtl;
  text-align: left;
  unicode-bidi: plaintext;
}
button,
select {
  max-width: 100%;
  border: 1px solid var(--border);
  font: inherit;
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--bg);
  cursor: pointer;
  color: var(--text);
}
button.primary {
  color: var(--accent-fg);
  background: var(--accent-18);
  border-color: transparent;
}
button.file-link {
  padding: 0;
  border: 0;
  background: none;
  text-align: left;
  color: var(--accent-fg);
}
button:hover:not(:disabled) {
  background: var(--bg-hover);
}
button:disabled,
select:disabled {
  opacity: 0.52;
  cursor: default;
}
.failed {
  color: var(--danger, #e76765);
}
.passed {
  color: var(--success, #23aa78);
}
.unverified {
  color: var(--warning, #dc912a);
}
summary {
  cursor: pointer;
}
pre {
  max-height: 240px;
  overflow: auto;
  border-radius: 6px;
  white-space: pre-wrap;
  word-break: break-word;
  background: var(--bg);
  font: 11px/1.5 var(--mono);
  padding: 8px;
  margin: 6px 0;
}
</style>
