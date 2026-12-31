<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, toRaw, watch } from 'vue'
import { processSeed, type ProcessResult, type Values } from '@shared/gameAssets/simulation/numeric'
import type { NumericalDocument, NumberProcess } from '@shared/gameAssets/simulation/types'
import { copy, fmt, input, useSimText } from './editor'
import { replayState } from './inspection'
import FormulaEditor from './FormulaEditor.vue'
import ReplayWorker from './replay.worker?worker'

const props = defineProps<{
  doc: NumericalDocument
  process?: NumberProcess
  values?: Values
  result?: ProcessResult
  seed?: number
  draw?: boolean
  editable?: boolean
}>()
const emit = defineEmits<{ change: []; locate: [index: number] }>()
const l = useSimText()
const job = shallowRef<Worker>()
const sample = shallowRef<{ values: Values; result: ProcessResult }>()
const error = ref('')
const position = ref(0)
const playing = ref(false)
const speed = ref(1)
const writesOnly = ref(false)
const seed = computed(() => props.seed ?? processSeed(props.doc.seed, props.process?.id ?? ''))
const result = computed(() => props.result ?? sample.value?.result)
const trace = computed(() => result.value?.trace ?? [])
const last = computed(() => trace.value.length - 1)
const state = computed(() => result.value && replayState(result.value, position.value))
const frame = computed(() => state.value?.frame)
const index = computed(() => frame.value?.index ?? -1)
const step = computed(() => props.process?.steps[index.value])
const preview = computed(() => {
  if (!frame.value || !state.value) return
  return {
    values: { ...(sample.value?.values ?? props.values), ...state.value.before },
    seed: seed.value,
    iteration: frame.value.iteration,
    offset: frame.value.offset ?? 0
  }
})
const rows = computed(
  () =>
    props.process?.locals.filter(
      (q) => !writesOnly.value || (step.value && Object.hasOwn(step.value.set, q.id))
    ) ?? []
)
const nearby = computed(() => {
  const start = Math.max(0, Math.min(position.value - 3, trace.value.length - 7))
  return trace.value.slice(start, start + 7).map((t, i) => ({ t, i: i + start }))
})
function stop() {
  job.value?.terminate()
  job.value = undefined
  playing.value = false
}
function reset() {
  stop()
  error.value = ''
  sample.value = undefined
  position.value = 0
}
watch(() => [props.doc, seed.value, props.result], reset)
watch(() => [props.process, props.values], reset, { deep: true })
onBeforeUnmount(stop)
watch([playing, speed], ([active, rate], _, onCleanup) => {
  if (!active) return
  const timer = window.setInterval(
    () => {
      if (position.value < last.value) position.value++
      if (position.value >= last.value) playing.value = false
    },
    1000 / Number(rate)
  )
  onCleanup(() => window.clearInterval(timer))
})
function select(i: number) {
  playing.value = false
  position.value = Math.max(0, Math.min(last.value, i))
}
function play() {
  if (position.value === last.value) position.value = 0
  playing.value = !playing.value
}
function run() {
  if (!props.process) return
  reset()
  const w = new ReplayWorker()
  job.value = w
  w.onmessage = ({ data }) => {
    if (job.value !== w) return
    if (data.error) error.value = data.error
    else sample.value = data
    stop()
  }
  w.onerror = (ev) => {
    if (job.value !== w) return
    error.value = ev.message
    stop()
  }
  w.postMessage(
    copy({
      doc: { ...toRaw(props.doc), processes: [toRaw(props.process)], runs: 1 },
      values: props.values,
      seed: seed.value
    })
  )
}
function edit(text: string, key?: string) {
  if (!props.editable || !step.value) return
  if (key) step.value.set[key] = text
  else step.value.when = text
  reset()
  emit('change')
}
function jump(ev: Event) {
  const n = Math.round(Number(input(ev)))
  const i = trace.value.findIndex((t) => t.iteration >= n)
  select(i < 0 ? last.value : i)
  ;(ev.target as HTMLInputElement).value = String(frame.value?.iteration ?? 1)
}
function delta(key: string) {
  const diff = (state.value?.after[key] ?? 0) - (state.value?.before[key] ?? 0)
  return (diff > 0 ? '+' : '') + fmt(diff)
}
</script>
<template>
  <section v-if="process" class="sim-stack replay" data-process-replay>
    <div class="sim-line">
      <h3>{{ l('stepReplay') }}</h3>
      <span class="sim-note">{{ process.name }} · {{ l('seed') }} {{ seed }}</span>
      <button v-if="job" @click="stop">{{ l('stop') }}</button>
      <button v-else-if="!result" @click="run" data-run-replay>{{ l('sampleOne') }}</button>
      <template v-else>
        <span class="sim-value"
          >{{ l(draw ? 'draw' : result.success ? 'pass' : 'fail') }} · {{ result.iterations }}
          {{ l('iteration') }}</span
        >
        <span v-if="!result.stopped" class="sim-note">{{ l('limited') }}</span>
      </template>
    </div>
    <p v-if="error" class="sim-error">{{ error }}</p>
    <p v-if="result?.truncated" class="sim-note">{{ l('truncated') }}</p>
    <template v-if="state && result">
      <template v-if="frame">
        <div class="sim-line replay-controls">
          <button
            :disabled="position === 0"
            @click="select(position - 1)"
            :title="l('previousStep')"
            :aria-label="l('previousStep')"
          >
            ◀
          </button>
          <button class="sim-primary" :disabled="last < 1" @click="play">
            {{ l(playing ? 'pauseSteps' : 'playSteps') }}
          </button>
          <button
            :disabled="position === last"
            @click="select(position + 1)"
            :title="l('nextStep')"
            :aria-label="l('nextStep')"
          >
            ▶
          </button>
          <select v-model.number="speed" :aria-label="l('replaySpeed')">
            <option v-for="rate in [0.5, 1, 2, 4]" :value="rate" :key="rate">{{ rate }}×</option>
          </select>
          <input
            type="range"
            class="grow"
            min="0"
            :max="last"
            :value="position"
            @input="select(Number(input($event)))"
            :aria-label="l('stepProgress')"
          />
          <small>{{ position + 1 }} / {{ trace.length }}</small>
          <label class="sim-inline"
            >{{ l('iteration')
            }}<input
              type="number"
              min="1"
              :max="trace[last]?.iteration"
              :value="frame.iteration"
              @change="jump"
              :aria-label="l('jumpRound')"
          /></label>
        </div>
        <div class="replay-strip">
          <button
            v-for="{ t, i } in nearby"
            :key="i"
            :class="{ active: i === position, skipped: t.skipped }"
            :aria-pressed="i === position"
            :title="t.step"
            @click="select(i)"
          >
            <small>{{ l('iteration') }} {{ t.iteration }} · {{ (t.index ?? 0) + 1 }}</small>
            <b>{{ t.skipped ? '↷ ' : '' }}{{ t.step }}</b>
          </button>
        </div>
        <div class="sim-line" @click.capture="playing = false">
          <strong>{{ index + 1 }} · {{ frame.step }}</strong>
          <template v-if="step?.when != null">
            <span class="sim-note">{{ l('when') }}</span
            ><code>{{ step.when }}</code>
            <FormulaEditor
              v-if="editable"
              :title="step.name + ' · ' + l('when')"
              :value="step.when"
              :doc="doc"
              :process="process"
              :step="index"
              :frame="preview"
              random
              @apply="edit($event)"
            />
          </template>
          <span v-if="frame.skipped" class="sim-note">{{ l('skippedStep') }}</span>
          <span class="sim-flex" />
          <label class="sim-inline"
            ><input type="checkbox" v-model="writesOnly" />{{ l('onlyWrites') }}</label
          >
          <button v-if="editable && step" @click="emit('locate', index)">{{ l('locate') }}</button>
        </div>
      </template>
      <p v-else class="sim-note">{{ l('noSteps') }}</p>
      <div v-if="rows.length" class="sim-scroll replay-values" @click.capture="playing = false">
        <table class="sim-table">
          <thead>
            <tr>
              <th>{{ l('local') }}</th>
              <th>{{ l('before') }}</th>
              <th>{{ l('expression') }}</th>
              <th>{{ l('after') }}</th>
              <th>{{ l('changeValue') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="q in rows"
              :key="q.id"
              :class="{ changed: state.before[q.id] !== state.after[q.id] }"
            >
              <td>{{ q.name }} · {{ q.id }}</td>
              <td>{{ fmt(state.before[q.id]) }}</td>
              <td>
                <template v-if="step && Object.hasOwn(step.set, q.id)">
                  <code :class="{ skipped: frame?.skipped }">{{ step.set[q.id] }}</code>
                  <FormulaEditor
                    v-if="editable"
                    :value="step.set[q.id]"
                    :title="step.name + ' · ' + q.name"
                    :doc="doc"
                    :process="process"
                    :step="index"
                    :assignment="q.id"
                    :frame="preview"
                    random
                    @apply="edit($event, q.id)"
                  />
                </template>
                <span v-else>—</span>
              </td>
              <td>{{ fmt(state.after[q.id]) }} {{ q.unit }}</td>
              <td>{{ delta(q.id) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="sim-note">{{ l('noAssignments') }}</p>
      <div class="sim-line sim-note">
        <span>{{ l('until') }}</span
        ><code>{{ process.until }}</code> <span>{{ l('success') }}</span
        ><code>{{ process.success }}</code>
      </div>
    </template>
  </section>
</template>
<style scoped>
.replay {
  padding-block: 8px;
  gap: 9px;
}
.replay .sim-inline {
  flex-direction: row;
  align-items: center;
}
.replay-controls label input {
  width: 80px;
}
.replay-controls input[type='range'] {
  min-width: 100px;
  accent-color: var(--sim-accent);
  cursor: pointer;
  padding: 0;
}
.replay-strip {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 3px;
}
.replay-strip button {
  display: grid;
  gap: 3px;
  min-width: 82px;
  flex: 1 0 0;
  text-align: left;
}
.replay-strip b {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.skipped:not(.active) {
  opacity: 0.65;
}
.replay-values {
  max-height: 330px;
}
.replay-values th {
  position: sticky;
  top: 0;
  background: var(--bg-panel);
}
.replay-values :is(td:first-child, td:nth-child(2), td:nth-child(4), td:last-child) {
  white-space: nowrap;
}
.changed {
  background: var(--sim-tint);
}
.changed td:last-child {
  font-weight: 650;
  color: var(--sim-accent);
}
</style>
