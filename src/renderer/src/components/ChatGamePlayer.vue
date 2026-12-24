<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { monitoredGameHtml, parsePlayerEvent, playerPort } from '../features/chat/chatGamePlayer'
import { playerMessages } from '../i18n/locales/chatGamePlayer'
import { recorderMessages } from '../i18n/locales/chatGameRecorder'
import ChatGameRecorder from './ChatGameRecorder.vue'
import type { GamePlayerEvent } from '../features/chat/chatGamePlayer'
import {
  evaluateGamePlaytest,
  normalizeGameScene,
  normalizeGamePlaytestPlan,
  normalizeGameObject,
  requiresGameInputV2,
  type GameRecording,
  type GameFeedback,
  type GameScene,
  type GameSceneObject,
  type GamePlaytestPlan,
  type GamePlaytestResult
} from '@shared/gameRuntime'

const props = withDefaults(
  defineProps<{
    html: string
    title: string
    active?: boolean
    seed?: string
    editing?: boolean
    selected?: string
    debug?: boolean
    feedbackEnabled?: boolean
  }>(),
  { active: true }
)
const emit = defineEmits<{
  diagnose: [report: string]
  scene: [value: GameScene | null]
  select: [id: string]
  edit: [object: GameSceneObject]
  result: [result: GamePlaytestResult]
  feedback: [value: GameFeedback]
  recording: [value: GameRecording]
  recordingActive: [value: boolean]
}>()
const { t } = useI18n({
  useScope: 'local',
  messages: {
    'zh-CN': { ...playerMessages['zh-CN'], marking: recorderMessages['zh-CN'].marking },
    'en-US': { ...playerMessages['en-US'], marking: recorderMessages['en-US'].marking }
  }
})

type Line = { level: 'log' | 'info' | 'warn' | 'error'; text: string }
const root = ref<HTMLElement>()
const frame = ref<HTMLIFrameElement>()
const url = ref('')
const revision = ref(0)
const stopped = ref(false)
const status = ref<'starting' | 'running' | 'failed' | 'stopped'>('starting')
const playing = computed(() => status.value === 'starting' || status.value === 'running')
const fullscreen = ref(false)
const checking = ref(false)
const fps = ref<number>()
const expanded = ref(false)
const logs = ref<Line[]>([])
const consoleList = ref<HTMLElement>()
const errorCount = computed(() => logs.value.filter((line) => line.level === 'error').length)
let channel: MessagePort | undefined
let scene: GameScene | null = null
const linked = ref(false)
const recorder = ref<InstanceType<typeof ChatGameRecorder>>()
const recording = ref(false)
const recordable = ref(false)
const marker = ref<HTMLButtonElement>()
const marking = ref(false)
let seq = 0
let probe:
  | {
      request: number
      plan: Required<GamePlaytestPlan>
      timer: ReturnType<typeof setTimeout>
      resolve: (result: GamePlaytestResult | null) => void
    }
  | undefined
let captureRequest:
  | {
      request: number
      timer: ReturnType<typeof setTimeout>
      resolve: (image: string | null) => void
    }
  | undefined

function send(data: unknown): void {
  channel?.postMessage(data)
}
function mark(value: boolean) {
  marking.value = value
  if (value) void nextTick(() => marker.value?.focus())
}
function indicate(event: MouseEvent) {
  const box = marker.value?.getBoundingClientRect()
  if (!box?.width || !box.height) return
  recorder.value?.feedback({
    x: event.detail ? (event.clientX - box.left) / box.width : 0.5,
    y: event.detail ? (event.clientY - box.top) / box.height : 0.5
  })
}
function feedback(data: Extract<GamePlayerEvent, { type: 'feedback' }>) {
  if (!props.feedbackEnabled || !props.active) return
  const current = scene?.objects.find((item) => item.id === (data.object?.id ?? props.selected))
  const object = current ? (data.object ?? (!data.point ? { ...current } : undefined)) : undefined
  if (object) delete object.texture
  emit('feedback', {
    title: props.title,
    state: data.state,
    logs: logs.value.slice(-12).map((line) => '[' + line.level + '] ' + line.text.slice(0, 300)),
    debug: !!props.debug,
    editing: !!props.editing,
    selected: props.selected,
    point: data.point,
    object,
    fps: fps.value,
    image: data.image ?? undefined,
    recording: data.recording
  })
}
function session(value: boolean) {
  recording.value = value
  emit('recordingActive', value)
}
function configure(): void {
  channel?.postMessage({
    type: 'configure',
    active: props.active && !marking.value,
    editing: props.editing === true,
    debug: props.debug === true,
    selected: props.selected
  })
}
watch(() => [props.active, props.editing, props.debug, props.selected, marking.value], configure)

function updateObject(item: GameSceneObject): boolean {
  const object = normalizeGameObject(item)
  if (
    !object ||
    !scene ||
    !channel ||
    recording.value ||
    !scene.objects.some((v) => v.id === object.id)
  )
    return false
  const next = normalizeGameScene({
    objects: scene.objects.map((v) => (v.id === object.id ? object : v))
  })
  if (!next) return false
  scene = next
  channel.postMessage({ type: 'apply', object })
  return true
}

function completeCapture(image: string | null) {
  if (!captureRequest) return
  clearTimeout(captureRequest.timer)
  captureRequest.resolve(image)
  captureRequest = undefined
}
async function capture(source: 'live' | 'replay' = 'live'): Promise<string | null> {
  if (!channel || status.value !== 'running' || captureRequest || !props.active) return null
  const request = ++seq
  return new Promise((resolve) => {
    captureRequest = { request, resolve, timer: setTimeout(() => completeCapture(null), 3000) }
    channel?.postMessage({ type: 'capture', request, source })
  })
}

function append(level: Line['level'], text: string): void {
  const el = consoleList.value
  const follow = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 16
  logs.value = [...logs.value.slice(-79), { level, text }]
  if (level === 'error' && !checking.value) expanded.value = true
  if (follow && expanded.value) void nextTick(scrollLogs)
}
function scrollLogs(): void {
  if (consoleList.value) consoleList.value.scrollTop = consoleList.value.scrollHeight
}
function toggleLogs(): void {
  expanded.value = !expanded.value
  if (expanded.value) void nextTick(scrollLogs)
}
function diagnose(): void {
  const lines = logs.value.slice(-24).map((line) => '[' + line.level + '] ' + line.text)
  emit('diagnose', t('report', { name: props.title }) + '\n' + lines.join('\n').slice(-4000))
}
function restart(): void {
  if (recording.value) return recorder.value?.restart()
  stopped.value = false
  revision.value++
}
function finishProbe(value: GamePlaytestResult | null) {
  if (!probe) return
  clearTimeout(probe.timer)
  probe.resolve(value)
  probe = undefined
  checking.value = false
  if (value) emit('result', value)
}
function checkManually(): void {
  expanded.value = true
  void testInputs()
}
async function testInputs(input: GamePlaytestPlan = {}): Promise<GamePlaytestResult | null> {
  if (
    !channel ||
    status.value !== 'running' ||
    checking.value ||
    !props.active ||
    recording.value ||
    marking.value
  )
    return null
  const plan = normalizeGamePlaytestPlan({ ...input, seed: input.seed ?? props.seed })
  if (!plan) return null
  checking.value = true
  append(
    'info',
    scene
      ? t('scenario', {
          seed: plan.seed,
          steps:
            plan.steps
              .slice(0, 12)
              .map((step) => [step.code, ...(step.held ?? [])].join('+') + ' × ' + step.frames)
              .join(' → ') + (plan.steps.length > 12 ? ' …' : '')
        })
      : t('actions')
  )
  const request = ++seq
  return new Promise((resolve) => {
    probe = {
      request,
      plan,
      resolve,
      timer: setTimeout(() => {
        append('error', t('timeout'))
        finishProbe(null)
      }, 6000)
    }
    channel?.postMessage({
      type: 'probe',
      request,
      extended: requiresGameInputV2(plan.steps),
      plan: { seed: plan.seed, steps: plan.steps }
    })
  })
}
defineExpose({ testInputs, restart, capture, updateObject })

// Each load owns its document and message channel. Switching projects or stopping
// also releases a document whose IPC request finished after the switch.
watch(
  [() => props.html, () => props.title, () => props.seed, revision, stopped],
  ([html], _, onCleanup) => {
    url.value = ''
    fps.value = undefined
    checking.value = false
    scene = null
    recorder.value?.reset()
    recordable.value = false
    marking.value = false
    linked.value = false
    emit('scene', null)
    if (!html.trim() || stopped.value) {
      status.value = 'stopped'
      return
    }
    logs.value = []
    status.value = 'starting'
    const id = crypto.randomUUID()
    let current = true
    let activeUrl = ''
    const timer = setTimeout(() => {
      status.value = 'failed'
      append('error', t('timeout'))
    }, 12000)
    function connect(event: MessageEvent): void {
      const port = playerPort(event, frame.value?.contentWindow ?? null, id)
      if (!port || channel) return
      channel = port
      port.onmessage = ({ data }) => {
        if (!current) return
        const message = parsePlayerEvent(data)
        if (!message) return
        switch (message.type) {
          case 'recorder':
            recordable.value = true
            break
          case 'progress':
          case 'finished':
          case 'feedback':
          case 'outside':
            recorder.value?.receive(message)
            break
          case 'ready':
            clearTimeout(timer)
            status.value = 'running'
            configure()
            if (
              props.active &&
              (document.activeElement === document.body ||
                root.value?.contains(document.activeElement)) &&
              frame.value?.getBoundingClientRect().width
            ) {
              frame.value?.focus()
            }
            break
          case 'scene':
            if (status.value !== 'running' || scene) return
            scene = message.scene
            linked.value = !!scene
            emit('scene', scene)
            break
          case 'capture':
            if (captureRequest?.request === message.request) completeCapture(message.image)
            break
          case 'select':
            if (props.active && props.editing && scene?.objects.some((v) => v.id === message.id))
              emit('select', message.id)
            break
          case 'drag': {
            const prev = scene?.objects.find((v) => v.id === message.id)
            if (
              !props.active ||
              !props.editing ||
              !prev ||
              (prev.z === undefined) !== (message.z === undefined)
            )
              return
            const next = {
              ...prev,
              x: message.x,
              y: message.y,
              ...(message.z !== undefined ? { z: message.z } : {})
            }
            if (updateObject(next)) emit('edit', next)
            break
          }
          case 'fps':
            fps.value = message.value
            break
          case 'log':
            append(message.level, message.text)
            break
          case 'probe': {
            if (!probe || message.request !== probe.request) return
            const result = evaluateGamePlaytest(probe.plan, {
              before: message.before,
              after: message.after,
              changed: message.changed,
              errors: message.errors,
              deterministic: !!message.deterministic && !!scene,
              ...(fps.value !== undefined ? { fps: fps.value } : {})
            })
            finishProbe(result)
            if (message.before) append('info', t('before') + ' · ' + message.before)
            if (message.after) append('info', t('after') + ' · ' + message.after)
            append(
              message.changed ? 'info' : 'warn',
              t(message.changed == null ? 'unknown' : message.changed ? 'changed' : 'unchanged')
            )
            append(
              'info',
              t(result.status === 'manual' ? 'result' : 'checked', { errors: message.errors })
            )
            for (const check of result.checks)
              append(
                check.passed ? 'info' : 'warn',
                check.name +
                  ' · ' +
                  t(check.passed === null ? 'pending' : check.passed ? 'passed' : 'failedCheck')
              )
            break
          }
        }
      }
    }
    window.addEventListener('message', connect)
    const release = (src: string) => window.studio.releaseGameplayDocument(src).catch(() => {})
    onCleanup(() => {
      current = false
      clearTimeout(timer)
      finishProbe(null)
      completeCapture(null)
      window.removeEventListener('message', connect)
      channel?.close()
      channel = undefined
      if (activeUrl) void release(activeUrl)
    })
    void window.studio
      .openGameplayDocument(monitoredGameHtml(html, id, props.seed))
      .then((src) => {
        if (!current) return void release(src)
        activeUrl = src
        url.value = src
      })
      .catch((error) => {
        if (!current) return
        clearTimeout(timer)
        status.value = 'failed'
        append('error', String(error))
      })
  },
  { immediate: true }
)

function syncFullscreen(): void {
  fullscreen.value = document.fullscreenElement === root.value
}
async function toggleFullscreen(): Promise<void> {
  try {
    if (fullscreen.value) await document.exitFullscreen()
    else await root.value?.requestFullscreen()
    frame.value?.focus()
  } catch {
    append('error', t('noFullscreen'))
  }
}
onMounted(() => document.addEventListener('fullscreenchange', syncFullscreen))
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', syncFullscreen))
</script>

<template>
  <section ref="root" class="chat-game-player" :aria-label="title">
    <div class="player-toolbar">
      <span class="player-status" :class="status" :title="t(status)">
        <i aria-hidden="true"></i><span>{{ t(status) }}</span>
      </span>
      <button
        type="button"
        :disabled="marking || recorder?.mode === 'watch'"
        :title="t(playing ? 'restart' : 'run')"
        @click="restart"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path v-if="playing" d="M2.5 2v4H6.5M3 6a5.6 5.6 0 1 1 .2 4.6" />
          <path v-else d="M4 2.5v11l9-5.5z" />
        </svg>
      </button>
      <button
        type="button"
        :disabled="recording || (!url && status !== 'starting')"
        :title="t('stop')"
        @click="stopped = true"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <rect x="3" y="3" width="10" height="10" rx="1.7" />
        </svg>
      </button>
      <button
        type="button"
        class="player-check"
        :title="t(linked ? 'replay' : 'actions')"
        :aria-label="t('check')"
        :disabled="status !== 'running' || checking || recording || marking"
        @click="checkManually"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M5 2h6M6 2v4l-4 7a.7.7 0 0 0 .7 1h10.6a.7.7 0 0 0 .7-1l-4-7V2M4 10h8" />
        </svg>
        <span>{{ t(checking ? 'checking' : 'check') }}</span>
      </button>
      <button
        type="button"
        :title="t(fullscreen ? 'restore' : 'fullscreen')"
        @click="toggleFullscreen"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path v-if="fullscreen" d="M2 5h3V2m6 0v3h3m0 6h-3v3m-6 0v-3H2" />
          <path v-else d="M2 5V2h3m6 0h3v3m0 6v3h-3m-6 0H2v-3" />
        </svg>
      </button>
    </div>
    <div class="player-stage">
      <iframe
        v-if="url"
        :key="url"
        ref="frame"
        :title="title"
        :src="url"
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
      />
      <button v-else-if="!playing" type="button" class="player-run" @click="restart">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" /></svg>
        {{ t('run') }}
      </button>
      <span v-else>{{ t('starting') }}</span>
      <button
        v-if="marking"
        type="button"
        ref="marker"
        class="player-marker"
        @click="indicate"
        @keydown.esc.stop="mark(false)"
      >
        <span>{{ t('marking') }}</span>
      </button>
    </div>
    <ChatGameRecorder
      v-if="feedbackEnabled"
      ref="recorder"
      :ready="status === 'running'"
      :active="active"
      :checking="checking"
      :editable="!!editing"
      :available="linked && recordable"
      :selected="selected"
      :seed="seed"
      :marking="marking"
      @send="send"
      @mark="mark"
      @focus="frame?.focus()"
      @feedback="feedback"
      @busy="session"
      @recording="emit('recording', $event)"
    />
    <div class="player-console">
      <button type="button" :aria-expanded="expanded" @click="toggleLogs">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3 6l5 5 5-5" :transform="expanded ? undefined : 'rotate(-90 8 8)'" />
        </svg>
        {{ t('console') }}
        <b v-if="errorCount" class="error">{{ errorCount }}</b>
      </button>
      <span v-if="fps != null" class="player-fps" :title="t('fps')">{{ fps }} FPS</span>
      <button v-if="expanded && logs.length" type="button" :title="t('clear')" @click="logs = []">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" />
          <path d="m4 12 8-8" />
        </svg>
      </button>
      <button
        v-if="expanded && logs.length"
        type="button"
        class="player-diagnose"
        :title="t('diagnose')"
        @click="diagnose"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M7 2q0 6 6 6-6 0-6 6 0-6-6-6 6 0 6-6ZM13 1v4m-2-2h4" />
        </svg>
        <span>{{ t('diagnose') }}</span>
      </button>
    </div>
    <div v-if="expanded" ref="consoleList" class="player-logs" role="log">
      <p v-if="!logs.length">{{ t('noLogs') }}</p>
      <p v-for="(line, i) in logs" :key="i" :class="line.level">{{ line.text }}</p>
    </div>
  </section>
</template>

<style scoped>
.chat-game-player {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  container-type: inline-size;
  color: var(--text-muted);
  font-size: 12px;
  background: var(--bg-panel);
}
.player-toolbar,
.player-console,
.player-status,
button {
  display: flex;
  align-items: center;
  gap: 4px;
}
.player-toolbar,
.player-console {
  flex: none;
  padding: 3px 6px;
}
.player-toolbar {
  border-bottom: 1px solid var(--border);
}
.player-console {
  border-top: 1px solid var(--border);
}
.player-status {
  margin-right: auto;
  margin-left: 4px;
}
.player-status i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.running i {
  background: var(--success);
}
.error,
.failed {
  color: var(--danger-muted);
}
.warn {
  color: var(--warning);
}
button {
  min-height: 24px;
  padding: 0 5px;
  border: 0;
  border-radius: 5px;
  background: none;
  font: inherit;
  color: inherit;
  cursor: pointer;
  white-space: nowrap;
}
button:hover:enabled {
  color: var(--text);
  background: var(--bg-hover);
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.player-run,
.player-diagnose {
  color: var(--accent-fg);
  background: var(--accent-12);
}
.player-stage {
  position: relative;
  min-height: 0;
  flex: 1;
  display: grid;
  place-items: center;
  background: var(--bg);
}
.player-marker,
.player-marker:hover:enabled {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 1;
  cursor: crosshair;
  background: transparent;
  border-radius: 0;
  justify-content: center;
  align-items: flex-start;
  padding: 6px;
  white-space: normal;
  box-shadow: inset 0 0 0 2px var(--accent-fg);
}
.player-marker span {
  pointer-events: none;
  color: #fff;
  background: #081124d9;
  border-radius: 5px;
  padding: 3px 7px;
  font-size: 11px;
}
iframe {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}
.player-fps {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.player-console button:first-child {
  margin-right: auto;
}
.player-logs {
  flex: 0 1 30%;
  max-height: 180px;
  overflow: auto;
  padding: 3px 10px;
  background: var(--bg);
  border-top: 1px solid var(--border);
  user-select: text;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  font: 11px/1.6 var(--mono);
}
p {
  margin: 0 0 4px;
}
@container (width < 280px) {
  .player-status span,
  .player-diagnose span {
    display: none;
  }
}
@container (width < 215px) {
  .player-check span,
  .player-console:has(.player-diagnose) .player-fps {
    display: none;
  }
}
</style>
