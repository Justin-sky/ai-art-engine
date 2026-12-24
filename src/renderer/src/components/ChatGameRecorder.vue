<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { normalizeGameRecording, type GameRecording, type GamePoint } from '@shared/gameRuntime'
import type { GamePlayerEvent } from '../features/chat/chatGamePlayer'
import { recorderMessages } from '../i18n/locales/chatGameRecorder'

const props = defineProps<{
  ready: boolean
  active: boolean
  checking: boolean
  editable: boolean
  available: boolean
  marking: boolean
  selected?: string
  seed?: string
}>()
const emit = defineEmits<{
  send: [data: unknown]
  mark: [value: boolean]
  busy: [value: boolean]
  recording: [value: GameRecording]
  feedback: [data: Extract<GamePlayerEvent, { type: 'feedback' }>]
  focus: []
}>()
const { t } = useI18n({ useScope: 'local', messages: recorderMessages })
const file = ref<HTMLInputElement>()
const recording = shallowRef<GameRecording>()
const mode = ref<'watch' | 'record' | ''>('')
const frames = ref(0)
const stopping = ref(false)
const status = ref('')
let sequence = 0
let session = 0
let feedbackId = 0
let stopTimer: ReturnType<typeof setTimeout> | undefined
let feedbackTimer: ReturnType<typeof setTimeout> | undefined
const capturing = ref(false)
const disabled = computed(() => !props.ready || !props.active || props.checking || capturing.value)
const blocked = computed(() => disabled.value || props.editable || props.marking)
const summary = computed(() =>
  status.value ? t(status.value) : recording.value ? t('frames', { n: recording.value.frames }) : ''
)
function clearSession() {
  clearTimeout(stopTimer)
  session = 0
  mode.value = ''
  stopping.value = false
}
function clearFeedback() {
  clearTimeout(feedbackTimer)
  feedbackId = 0
  capturing.value = false
}
function reset() {
  sequence++
  clearSession()
  clearFeedback()
  status.value = ''
  recording.value = undefined
  if (props.marking) emit('mark', false)
}
watch(mode, (value) => emit('busy', !!value), { flush: 'sync' })
watch(
  () => props.active,
  (active) => {
    if (!active) {
      if (props.marking) emit('mark', false)
      clearFeedback()
      stop()
    }
  }
)
onBeforeUnmount(() => {
  if (session) emit('send', { type: 'finish', request: session })
  reset()
})
function restart() {
  if (mode.value === 'record' && !props.marking) {
    emit('send', { type: 'restartInput', request: session })
    emit('focus')
  }
}
function start(watchOnly = false) {
  if (blocked.value || mode.value || !props.available || (watchOnly && !recording.value)) return
  const data = watchOnly ? recording.value : undefined
  status.value = ''
  frames.value = 0
  mode.value = watchOnly ? 'watch' : 'record'
  session = ++sequence
  emit('send', {
    type: 'perform',
    request: session,
    seed: data?.seed ?? props.seed ?? 'seed-1',
    steps: data?.steps
  })
  emit('focus')
}
function stop() {
  if (!mode.value || stopping.value) return
  stopping.value = true
  emit('send', { type: 'finish', request: session })
  stopTimer = setTimeout(() => {
    clearSession()
    status.value = 'failed'
  }, 3500)
}
function feedback(point?: GamePoint) {
  if (disabled.value || feedbackId) return
  status.value = ''
  feedbackId = ++sequence
  capturing.value = true
  emit('send', { type: 'feedback', request: feedbackId, point, selected: props.selected })
  feedbackTimer = setTimeout(() => {
    clearFeedback()
    emit('mark', false)
    status.value = 'failed'
  }, 3500)
}
function accept(value: GameRecording) {
  recording.value = value
  status.value = value.truncated ? 'limit' : ''
  emit('recording', value)
}
function receive(message: GamePlayerEvent) {
  if (message.type === 'feedback' || message.type === 'outside') {
    if (!feedbackId || message.request !== feedbackId) return
    clearFeedback()
    if (message.type === 'outside') {
      status.value = 'outside'
      return
    }
    if (props.marking) emit('mark', false)
    emit('feedback', {
      ...message,
      recording: message.recording ?? (!mode.value ? recording.value : undefined)
    })
  } else if (message.type === 'progress' && message.request === session)
    frames.value = message.frames
  else if (message.type === 'finished' && message.request === session) {
    const action = mode.value
    clearSession()
    if (action === 'record' && message.recording) accept(message.recording)
    else if (action === 'watch' && message.complete) {
      status.value =
        message.after && recording.value?.after
          ? message.after === recording.value.after
            ? 'matched'
            : 'changed'
          : 'unverified'
    } else if (!message.after) status.value = 'failed'
  }
}
async function save() {
  if (!recording.value) return
  try {
    await window.studio.saveTextFile({
      content: JSON.stringify(recording.value),
      defaultPath: 'game-inputs.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
  } catch {
    status.value = 'failed'
  }
}
async function load() {
  const source = file.value?.files?.[0]
  if (!source || !file.value || mode.value) return
  file.value.value = ''
  const token = ++sequence
  try {
    if (source.size > 512 * 1024) throw Error()
    const value = normalizeGameRecording(JSON.parse(await source.text()))
    if (!value) throw Error()
    if (sequence === token) accept(value)
  } catch {
    if (sequence === token) status.value = 'invalid'
  }
}
defineExpose({ receive, reset, feedback, restart, mode })
</script>
<template>
  <section class="game-recorder">
    <template v-if="mode">
      <button type="button" class="stop" :disabled="stopping" @click="stop">
        <i></i>{{ t(stopping ? 'saving' : 'stop') }}
      </button>
      <span class="text">{{ t(mode) }} · {{ t('frames', { n: frames }) }}</span>
    </template>
    <template v-else-if="available">
      <button
        type="button"
        class="record"
        :title="t(editable ? 'edit' : 'start')"
        :disabled="blocked"
        @click="start()"
      >
        <i></i><span>{{ t('record') }}</span>
      </button>
      <button
        type="button"
        class="watch"
        :title="t(editable ? 'edit' : 'watch')"
        :disabled="blocked || !recording"
        @click="start(true)"
      >
        <svg viewBox="0 0 16 16"><path d="M4 2.5v11l9-5.5z" /></svg><span>{{ t('watch') }}</span>
      </button>
      <button type="button" :title="t('import')" :disabled="disabled" @click="file?.click()">
        <svg viewBox="0 0 16 16"><path d="M8 2v8M5 7l3 3 3-3M2 10v3h12v-3" /></svg>
      </button>
      <input ref="file" type="file" accept="application/json,.json" hidden @change="load" />
      <button v-if="recording" type="button" :title="t('export')" @click="save">
        <svg viewBox="0 0 16 16"><path d="M8 2v8M5 5l3-3 3 3M2 10v3h12v-3" /></svg>
      </button>
    </template>
    <span v-if="!mode" class="text" role="status" :title="available ? summary : t('unavailable')">{{
      summary
    }}</span>
    <button
      type="button"
      class="mark"
      :aria-pressed="marking"
      :title="t(marking ? 'cancel' : 'mark')"
      :disabled="disabled"
      @click="emit('mark', !marking)"
    >
      <svg viewBox="0 0 16 16">
        <circle cx="8" cy="8" r="5" />
        <path d="M1 8h4m6 0h4M8 1v4m0 6v4" />
      </svg>
    </button>
    <button
      type="button"
      class="feedback"
      :title="t('feedbackHint')"
      :disabled="disabled"
      @click="feedback()"
    >
      <svg viewBox="0 0 16 16"><path d="M2 3h12v9H7l-4 2v-2H2zM5 6h6M5 9h4" /></svg
      ><span>{{ t('feedback') }}</span>
    </button>
  </section>
</template>
<style scoped>
.game-recorder {
  display: flex;
  align-items: center;
  gap: 3px;
  flex: none;
  color: var(--text-muted);
  font-size: 11px;
  padding: 2px 6px;
  border-top: 1px solid var(--border);
  overflow: hidden;
}
button {
  background: none;
  color: inherit;
  border: none;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 5px;
  font: inherit;
  white-space: nowrap;
  border-radius: 5px;
  min-height: 23px;
}
button:hover:enabled {
  color: var(--text);
  background: var(--bg-hover);
}
button:disabled {
  cursor: default;
  opacity: 0.44;
}
.feedback,
button[aria-pressed='true'] {
  background: var(--accent-12);
  color: var(--accent-fg);
}
.stop {
  color: var(--danger-muted);
}
i {
  width: 8px;
  height: 8px;
  display: inline-block;
  background: #ed5263;
}
.record i {
  border-radius: 50%;
}
svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-linejoin: round;
  stroke-linecap: round;
  stroke-width: 1.4;
}
.text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}
@container (width < 375px) {
  .record span,
  .watch span {
    display: none;
  }
}
@container (width < 270px) {
  .feedback span {
    display: none;
  }
  .game-recorder {
    padding: 2px;
    gap: 1px;
  }
}
</style>
