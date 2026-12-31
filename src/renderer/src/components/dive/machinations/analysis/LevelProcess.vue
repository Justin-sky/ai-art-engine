<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, toRaw, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { Level } from '@shared/gameAssets/levels/types'
import {
  freeProcessInputs,
  levelValues,
  processFields,
  trialProject,
  type ProcessField,
  type ProcessMapping
} from '@shared/gameAssets/levels/processInputs'
import { levelText } from '@renderer/i18n/locales/levels'
import { levelTrialText, type LevelTrialText } from '@renderer/i18n/locales/levelTrial'
import WorkerApp from './levelTrial.worker?worker'
import type { ProcessJob, ProcessResult } from './levelTrial.worker'

const props = defineProps<{ project: AnalysisProject; level: Level; lang: Lang }>()
const t = (key: LevelTrialText) => levelTrialText(key, props.lang)
const process = ref('')
const fields = computed(() => processFields.filter((key) => Number.isFinite(props.level[key])))
const inputs = computed(() => freeProcessInputs(props.project, process.value))
const rows = ref<{ field: ProcessField | ''; input: string }[]>([])
const missing = computed(
  () => !process.value || !rows.value.length || rows.value.some((r) => !r.input || !r.field)
)
const invalid = computed(
  () =>
    !missing.value &&
    rows.value.some(({ field, input }, i) => {
      const v = field && props.level[field]
      const target = inputs.value.find((x) => x.id === input)
      return (
        !target ||
        typeof v !== 'number' ||
        !Number.isFinite(v) ||
        v < (target.min ?? -Infinity) ||
        v > (target.max ?? Infinity) ||
        rows.value.findIndex((r) => r.input === input) !== i
      )
    })
)
const report = shallowRef<ProcessResult>()
const error = ref('')
const busy = ref(false)
let worker: Worker | undefined
function stop() {
  worker?.terminate()
  worker = undefined
  busy.value = false
}
onBeforeUnmount(stop)
watch([() => props.level, () => props.project], () => {
  process.value = ''
  rows.value = []
})
watch(
  process,
  () => {
    rows.value = [{ field: '', input: '' }]
  },
  { immediate: true }
)
watch(
  rows,
  () => {
    stop()
    error.value = ''
    report.value = undefined
  },
  { deep: true }
)
function run() {
  if (busy.value || missing.value || invalid.value) return
  error.value = ''
  report.value = undefined
  busy.value = true
  try {
    const w = (worker = new WorkerApp())
    w.onerror = w.onmessageerror = () => {
      if (worker !== w) return
      stop()
      error.value = t('error')
    }
    w.onmessage = ({ data }) => {
      if (worker !== w) return
      stop()
      if (data.error) error.value = data.error
      else report.value = data.result
    }
    w.postMessage({
      project: trialProject(toRaw(props.project), props.lang),
      level: { id: props.level.id, ...levelValues(props.level) },
      process: process.value,
      mapping: toRaw(rows.value) as ProcessMapping[]
    } satisfies ProcessJob)
  } catch (e) {
    stop()
    error.value = String(e)
  }
}
</script>
<template>
  <div class="ga-stack" data-level-process>
    <h3>{{ t('process') }}</h3>
    <p>{{ t('processScope') }}</p>
    <p v-if="!fields.length || !project.numerical.processes.length">{{ t('noFields') }}</p>
    <template v-else>
      <select v-model="process" data-level-process-id :aria-label="t('process')">
        <option value="">{{ t('choose') }}</option>
        <option v-for="p in project.numerical.processes" :key="p.id" :value="p.id">
          {{ p.name }} · {{ p.id }}
        </option>
      </select>
      <p v-if="process && !inputs.length">{{ t('noInputs') }}</p>
      <template v-else-if="process">
        <div v-for="(row, i) in rows" :key="i" class="ga-row">
          <select v-model="row.field" :aria-label="t('field')" data-level-field>
            <option value="">{{ t('field') }}</option>
            <option v-for="k in fields" :key="k" :value="k">
              {{ levelText(k, lang) }} · {{ level[k] }}
            </option>
          </select>
          <span>→</span>
          <select v-model="row.input" :aria-label="t('input')" data-level-input>
            <option value="">{{ t('input') }}</option>
            <option v-for="v in inputs" :key="v.id" :value="v.id">
              {{ v.name }} · {{ v.id }} [{{ v.min ?? '−∞' }}, {{ v.max ?? '∞' }}]
            </option>
          </select>
          <button v-if="rows.length > 1" :aria-label="t('remove')" @click="rows.splice(i, 1)">
            ×
          </button>
        </div>
        <p v-if="invalid" class="warning">{{ t('bounds') }}</p>
        <div class="ga-row">
          <button v-if="rows.length < inputs.length" @click="rows.push({ field: '', input: '' })">
            ＋ {{ t('add') }}
          </button>
          <button
            class="sim-primary"
            data-level-run
            :disabled="missing || invalid || busy"
            @click="run"
          >
            {{ t('run') }}
          </button>
          <button v-if="busy" @click="stop">{{ t('cancel') }}</button>
        </div>
      </template>
    </template>
    <p v-if="error" class="warning" role="alert">{{ error }}</p>
    <div v-if="report" class="ga-stack" data-level-result>
      <div class="ga-row">
        <strong class="sim-value"
          >{{ t('processRate') }} {{ (100 * report.rate).toFixed(2) }}%</strong
        >
        <span>{{ report.wins }} / {{ report.games }}</span>
        <span>{{ t('steps') }} {{ report.meanSteps.toFixed(2) }}</span>
        <span>{{ t('seed') }} {{ report.seed }}</span>
      </div>
      <div class="ga-row">
        <b>{{ report.process }}</b>
        <span v-if="report.loadout">{{ t('own') }} · {{ report.loadout }}</span>
        <span v-if="report.opponent">{{ t('opponent') }} · {{ report.opponent }}</span>
        <span
          v-for="v in report.applied"
          :key="v.input"
          class="ga-tag"
          :class="{ warning: !v.referenced }"
        >
          {{ levelText(v.field, lang) }} → {{ v.input }} = {{ v.value }}
          <template v-if="!v.referenced"> · {{ t('unused') }}</template>
        </span>
      </div>
    </div>
  </div>
</template>
<style scoped>
.ga-row select {
  flex: 1 1 180px;
}
</style>
