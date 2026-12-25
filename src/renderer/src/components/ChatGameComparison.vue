<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { GamePlaytestPlan, GamePlaytestResult, GameScene } from '@shared/gameRuntime'
import { scenario } from '../features/chat/gameTrial'
import { useGameStudioText } from '../i18n/locales/gameStudio'
import ChatGamePlayer from './ChatGamePlayer.vue'

const props = defineProps<{
  html: string
  baseline: string
  build: string
  raw: string
  visible: boolean
  draft: boolean
  disabled: boolean
  runTest: (plan: GamePlaytestPlan) => Promise<GamePlaytestResult | null>
  capture: () => Promise<string | null>
}>()
const emit = defineEmits<{ locking: [state: boolean] }>()
const t = useGameStudioText()
const player = ref<InstanceType<typeof ChatGamePlayer>>()
const running = ref(false)
const failed = ref(false)
type Frame = { title: string; result: GamePlaytestResult; image: string | null }
const frames = shallowRef<Frame[]>([])
let seq = 0
let loaded: ((success: boolean) => void) | undefined
function receive(scene: GameScene | null) {
  if (scene) loaded?.(true)
}
function clear() {
  seq++
  loaded?.(false)
  loaded = undefined
  if (running.value) emit('locking', false)
  running.value = false
  failed.value = false
  frames.value = []
}
watch(() => [props.raw, props.baseline, props.build, props.html, props.visible], clear)
onBeforeUnmount(clear)
async function compare() {
  const input = scenario(props.raw)
  if (!input || !props.visible || running.value) return
  clear()
  const ticket = seq
  running.value = true
  emit('locking', true)
  try {
    const ok = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 10000)
      loaded = (value) => {
        clearTimeout(timer)
        resolve(value)
      }
    })
    if (!ok || !player.value || ticket !== seq) return
    const baseline = await player.value.testInputs(input)
    if (ticket !== seq || !baseline?.deterministic || baseline.seed !== input.seed) return
    const left = await player.value.capture('replay')
    if (ticket !== seq) return
    const current = await props.runTest(input)
    if (ticket !== seq || !current?.deterministic || current.seed !== input.seed) return
    const right = await props.capture()
    if (ticket !== seq) return
    frames.value = [
      { title: t('base') + ' · ' + props.baseline.slice(-7), result: baseline, image: left },
      { title: t(props.draft ? 'draftTitle' : 'work'), result: current, image: right }
    ]
  } finally {
    if (ticket === seq) {
      loaded = undefined
      failed.value = !frames.value.length
      running.value = false
      emit('locking', false)
    }
  }
}
</script>
<template>
  <div class="gs-stack gs-compare">
    <div class="gs-row spread">
      <strong>{{ t('frameCompare') }}</strong>
      <button :disabled="disabled || running || !scenario(raw)" @click="compare">
        {{ running ? t('running') : t(draft ? 'compareDraft' : 'reviewVersion') }}
      </button>
    </div>
    <small v-if="failed" class="bad">{{ t('emptyReplay') }}</small>
    <section v-if="frames.length" class="gs-cols">
      <div v-for="f in frames" :key="f.title">
        <div>
          {{ f.title }} ·
          <b :class="f.result.status === 'pass' ? 'good' : 'bad'">{{ t(f.result.status) }}</b>
        </div>
        <img v-if="f.image" :alt="f.title" :src="f.image" />
        <div v-for="check in f.result.checks" :key="check.name">
          {{ check.passed === null ? '—' : check.passed ? '✓' : '×' }} {{ check.name }}
        </div>
        <details>
          <summary>{{ f.result.seed }}</summary>
          <pre>{{ f.result.after }}</pre>
        </details>
      </div>
    </section>
    <div v-if="running" class="baseline" inert aria-hidden="true">
      <ChatGamePlayer ref="player" :html="html" :title="baseline" @scene="receive" />
    </div>
  </div>
</template>
<style scoped>
.gs-compare {
  border-bottom: 1px solid var(--border);
  padding-bottom: 10px;
}
img {
  width: 100%;
  display: block;
  margin: 5px 0;
  border-radius: 4px;
}
.baseline {
  display: flex;
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  width: min(100%, 640px);
  height: 400px;
  overflow: hidden;
}
</style>
