<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
  type GameScene,
  type GamePlaytestResult,
  type GamePlaytestPlan,
  type GameSceneObject
} from '@shared/gameRuntime'
import { gameBatchSize, type GameEvidence } from '@shared/gameStudio'
import { useGameStudioText } from '../i18n/locales/gameStudio'
import { scenario, tuneRange, defaultScenario, type GameTrial } from '../features/chat/gameTrial'
import ChatGamePlayer from './ChatGamePlayer.vue'
const props = defineProps<{
  html: string
  scene: GameScene | null
  selected?: string
  visible: boolean
  reviews: GameEvidence[]
  runTest: (plan: GamePlaytestPlan, batch?: string) => Promise<GamePlaytestResult | null>
  version: string
  canEdit: boolean
}>()
const emit = defineEmits<{
  evidence: [r: GameEvidence]
  edit: [object: GameSceneObject]
  diagnose: [message: string]
  locking: [value: boolean]
}>()
const config = defineModel<string>({ required: true })
const t = useGameStudioText()
const parsed = computed(() => scenario(config.value))
const player = ref<InstanceType<typeof ChatGamePlayer>>()
const object = computed(
  () => props.scene?.objects.find((a) => a.id === props.selected) ?? props.scene?.objects[0]
)
const experiment = shallowRef<AbortController>()
const testing = ref(false)
const failure = ref('')
const results = shallowRef<GamePlaytestResult[]>([])
const rounds = ref<GameTrial[]>([])
const suggestion = ref<GameSceneObject>()
const locked = computed(() => testing.value || !!experiment.value)
const advanced = ref(false)
const inputKeys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Space', 'Enter', 'Wait']
let resolveReady: ((value: boolean) => void) | undefined
function ready(scene: GameScene | null) {
  if (scene) resolveReady?.(true)
}
function stop() {
  experiment.value?.abort()
  resolveReady?.(false)
  experiment.value = undefined
}
function invalidate() {
  stop()
  suggestion.value = undefined
  rounds.value = []
  results.value = []
  failure.value = ''
}
watch(locked, (v) => emit('locking', v), { flush: 'sync' })
watch(() => [props.html, props.selected, props.scene, config.value], invalidate)
watch(
  () => props.visible,
  (visible) => {
    if (!visible) stop()
  }
)
onBeforeUnmount(stop)
function adjust(key: 'seed' | 'code' | 'frames' | 'path' | 'op' | 'value', event: Event) {
  const plan = parsed.value
  if (!plan) return
  const value = (event.target as HTMLInputElement).value
  if (key === 'seed') plan.seed = value
  if (key === 'code') plan.steps[0].code = value
  if (key === 'frames') plan.steps[0].frames = Number(value)
  if (key === 'path') plan.assertions[0].path = value
  if (key === 'op') plan.assertions[0].op = value as 'eq' | 'gte' | 'lte' | 'changed'
  if (key === 'value')
    plan.assertions[0].value = Number.isFinite(Number(value)) ? Number(value) : value
  config.value = JSON.stringify(plan, null, 2)
}
async function replay(count = 1) {
  const plan = parsed.value
  if (!props.visible || locked.value || !plan || !props.html) return
  testing.value = true
  failure.value = ''
  results.value = []
  const original = props.html
  const batch = count > 1 ? crypto.randomUUID() : undefined
  try {
    for (let i = 0; i < count; i++) {
      if (!props.visible || original !== props.html) return
      const result = await props.runTest(
        {
          ...plan,
          seed: i === 0 ? plan.seed : plan.seed.slice(0, 72) + '-' + i
        },
        batch
      )
      if (!result) {
        failure.value = t('unverified')
        return
      }
      results.value = [...results.value, result]
      if (!result.deterministic) break
    }
  } finally {
    testing.value = false
  }
}
async function optimize() {
  if (!parsed.value || !object.value || !props.scene || locked.value || !props.canEdit) return
  const source = object.value
  const previous = props.scene.objects
  const controller = new AbortController()
  suggestion.value = undefined
  rounds.value = []
  failure.value = ''
  experiment.value = controller
  try {
    const available = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 10000)
      resolveReady = (value) => {
        clearTimeout(timer)
        resolve(value)
      }
    })
    controller.signal.throwIfAborted()
    if (!available || !player.value) throw new Error('GAME_UNVERIFIED')
    for (const a of previous) if (!player.value.updateObject(a)) throw new Error('GAME_UNVERIFIED')
    const best = await tuneRange(
      source,
      config.value,
      async (a, plan) => {
        if (!player.value?.updateObject(a)) return null
        return player.value.testInputs(plan)
      },
      (row) => {
        const index = rounds.value.findIndex((s) => s.range === row.range)
        if (index >= 0) rounds.value[index] = row
        else rounds.value.push(row)
      },
      controller.signal
    )
    if (controller.signal.aborted) return
    if (best) suggestion.value = { ...source, range: best.range }
    else failure.value = t('noGain')
    emit('evidence', {
      at: new Date().toISOString(),
      build: props.version,
      scenario: config.value,
      status: best ? 'pass' : 'manual',
      summary:
        'RSI · ' +
        source.id +
        ' · ' +
        rounds.value
          .map((v) => v.range + ' ' + v.train.status + ' / ' + (v.heldOut?.status ?? '—'))
          .join(' · ')
    })
  } catch {
    if (!controller.signal.aborted) failure.value = t('unverified')
  } finally {
    if (experiment.value === controller) {
      resolveReady = undefined
      experiment.value = undefined
    }
  }
}
async function report() {
  const path = await window.studio.saveTextFile({
    content: JSON.stringify(
      {
        version: props.version,
        scenario: parsed.value,
        results: results.value,
        rounds: rounds.value,
        history: props.reviews.map((r) => ({ ...r, image: undefined }))
      },
      null,
      2
    ),
    defaultPath: 'playtests.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  })
  if (path) failure.value = ''
}
const last = computed(() => results.value.at(-1))
defineExpose({ replay })
</script>
<template>
  <div class="gs-stack">
    <div class="gs-row spread">
      <strong>{{ t('checks') }}</strong>
      <button @click="report">{{ t('report') }} ↗</button>
    </div>
    <div class="gs-row">
      <button class="primary" :disabled="!visible || locked || !html || !parsed" @click="replay()">
        {{ testing ? t('running') : t('check') }}
      </button>
      <button :disabled="!visible || locked || !html || !parsed" @click="replay(gameBatchSize)">
        {{ t('repeat') }} ×{{ gameBatchSize }}
      </button>
      <small v-if="!html">{{ t('runFirst') }}</small>
      <strong v-if="results.length"
        >{{ results.filter((r) => r.status === 'pass').length }} / {{ results.length }}
        {{ t('pass') }}</strong
      >
    </div>
    <details :open="!parsed">
      <summary>{{ t('scenario') }}</summary>
      <fieldset :disabled="!visible || locked" class="gs-stack">
        <template v-if="parsed && !advanced">
          <label
            >Seed<input :value="parsed.seed" maxlength="80" @change="adjust('seed', $event)"
          /></label>
          <div class="gs-cols">
            <label
              >Input<select :value="parsed.steps[0].code" @change="adjust('code', $event)">
                <option v-for="k in inputKeys" :key="k">{{ k }}</option>
              </select></label
            >
            <label
              >Frames<input
                type="number"
                min="1"
                max="600"
                :value="parsed.steps[0].frames"
                @change="adjust('frames', $event)"
            /></label>
          </div>
          <div class="gs-cols">
            <label
              >State<input :value="parsed.assertions[0].path" @change="adjust('path', $event)"
            /></label>
            <label
              >Rule<select :value="parsed.assertions[0].op" @change="adjust('op', $event)">
                <option v-for="v in ['eq', 'gte', 'lte', 'changed']" :key="v">{{ v }}</option>
              </select></label
            >
            <label v-if="parsed.assertions[0].op !== 'changed'"
              >Value<input :value="parsed.assertions[0].value" @change="adjust('value', $event)"
            /></label>
          </div>
        </template>
        <textarea
          v-else
          v-model="config"
          rows="8"
          spellcheck="false"
          maxlength="8192"
          aria-label="JSON"
        />
        <div class="gs-row">
          <button :aria-pressed="advanced" @click="advanced = !advanced">JSON</button
          ><button @click="config = defaultScenario">{{ t('initial') }}</button>
        </div>
      </fieldset>
    </details>
    <small v-if="!parsed" class="bad">{{ t('badScenario') }}</small>
    <div v-if="last">
      <div v-for="c in last.checks" :key="c.name" class="gs-row spread">
        <code>{{ c.name }}</code
        ><span :class="c.passed === true ? 'good' : c.passed === false ? 'bad' : ''">{{
          t(c.passed === null ? 'manual' : c.passed ? 'pass' : 'fail')
        }}</span>
      </div>
      <details v-for="item in results" :key="item.seed">
        <summary>{{ item.seed }} · {{ t(item.status) }} · {{ item.fps ?? '—' }} FPS</summary>
        <pre
          >{{ t('before') }} {{ item.before }}
{{ t('after') }} {{ item.after }}</pre>
      </details>
    </div>
    <small>{{ t('playtestManual') }}</small>
    <div v-if="object && canEdit" class="gs-stack tune">
      <strong>{{ t('tuning') }} · {{ object.label }}</strong>
      <small>{{ t('tuneTip') }}</small>
      <div class="gs-row">
        <button v-if="experiment" @click="stop">{{ t('cancelRun') }}</button>
        <button v-else :disabled="locked || !parsed" @click="optimize">{{ t('optimize') }}</button>
        <button v-if="suggestion" class="primary" @click="emit('edit', suggestion)">
          {{ t('apply') }} · {{ suggestion.range }}
        </button>
      </div>
      <template v-if="rounds.length">
        <div class="gs-row spread">
          <small>{{ t('range') }}</small
          ><small>{{ t('train') }}</small
          ><small>{{ t('heldOut') }}</small>
        </div>
        <div v-for="v in rounds" :key="v.range" class="gs-row spread">
          <code>{{ v.range }}</code
          ><span>{{ t(v.train.status) }}</span
          ><strong>{{ v.heldOut ? t(v.heldOut.status) : '—' }}</strong>
        </div>
      </template>
    </div>
    <span v-if="failure" role="status">{{ failure }}</span>
    <details v-if="reviews.length">
      <summary>{{ t('history') }} · {{ reviews.length }}</summary>
      <details v-for="r in reviews" :key="r.at">
        <summary>{{ t(r.status) }} · {{ new Date(r.at).toLocaleString() }} · {{ r.build }}</summary>
        <img v-if="r.image" :src="r.image" :alt="r.build" />
        <pre>{{ r.summary }}</pre>
        <button @click="emit('diagnose', r.summary)">{{ t('reportFail') }} ↗</button>
        <button v-if="scenario(r.scenario)" :disabled="locked" @click="config = r.scenario">
          {{ t('scenario') }}
        </button>
      </details>
    </details>
    <div v-if="experiment" class="isolated" inert aria-hidden="true">
      <ChatGamePlayer ref="player" :html="html" title="RSI" @scene="ready" />
    </div>
  </div>
</template>
<style scoped>
.tune {
  padding-top: 10px;
  border-top: 1px solid var(--border);
}
.isolated {
  position: absolute;
  inset: 0;
  width: 640px;
  height: 400px;
  opacity: 0;
  pointer-events: none;
  overflow: hidden;
  display: flex;
  max-width: 100%;
  max-height: 100%;
}
img {
  display: block;
  max-width: 260px;
  width: 100%;
  border-radius: 5px;
}
</style>
