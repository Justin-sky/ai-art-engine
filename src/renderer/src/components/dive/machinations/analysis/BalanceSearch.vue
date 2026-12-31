<script setup lang="ts">
import type { ImpactGoal } from '@shared/gameAssets/analysis/impact'
import { computed, onBeforeUnmount, reactive, ref, shallowRef, toRaw, watch } from 'vue'
import { projectPacks } from '@shared/gameAssets/adapters/projects'
import {
  balanceDefaults,
  balanceLimits as limits,
  balanceRange,
  balanceTrials,
  type BalanceReport,
  type BalanceOption,
  type BalanceSpec
} from '@shared/gameAssets/analysis/balance'
import { changeValues, targets, type AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { ImpactReport } from '@shared/gameAssets/analysis/impact'
import type { AnalysisResult } from '@shared/gameAssets/analysis/experiment'
import { analysisText, type AnalysisText } from '@renderer/i18n/locales/analysisStudio'
import { balanceText, type BalanceText } from '@renderer/i18n/locales/balance'
import WorkerApp from './balance.worker?worker'
import type { BalanceJob, BalanceMessage } from './balance.worker'
import { fmt } from '../simulation/editor'

const props = defineProps<{
  project: AnalysisProject
  initialGoal?: ImpactGoal
  result: AnalysisResult
  lang: Lang
  busy: boolean
  metricLabel: (key: string) => string
}>()
const emit = defineEmits<{ fork: [project: AnalysisProject] }>()
const t = (id: AnalysisText) => analysisText(id, props.lang)
const b = (id: BalanceText) => balanceText(id, props.lang)
const open = ref(!!props.initialGoal)
const choices = computed(() =>
  targets(props.project).filter((v) => v.min == null || v.max == null || v.min < v.max)
)
const params = computed(() => new Map(choices.value.map((v) => [v.key, v])))
const metrics = computed(() => Object.keys(props.result.measures))
function goal(metric: string) {
  const baseline = props.result.measures[metric] ?? 0
  return metric.startsWith('rate.')
    ? 50
    : Number((baseline + Math.abs(baseline) * 0.1 || 1).toPrecision(8))
}
type GuardInput = { metric: string; min: number | ''; max: number | '' }
function defaults() {
  const d = balanceDefaults(props.project)
  const request = props.initialGoal
  const chosen = request && params.value.get(request.key)
  if (request && chosen && metrics.value.includes(request.metric)) {
    const v = balanceRange(chosen)
    v.min = Math.min(v.min, request.value)
    v.max = Math.max(v.max, request.value)
    if (!Number.isSafeInteger(request.value)) v.integer = false
    d.variables = [v, ...d.variables.filter((x) => x.key !== v.key)].slice(0, 2)
    d.metric = request.metric
  }
  const metric = props.result.measures[d.metric] == null ? (metrics.value[0] ?? '') : d.metric
  return {
    variables: d.variables,
    metric,
    goal: request?.metric === metric ? request.goal : goal(metric),
    guards: [] as GuardInput[],
    budget: 32,
    samples: 8,
    validationSamples: 16
  }
}
const form = reactive(defaults())
const unusedParam = computed(() =>
  choices.value.find((v) => !form.variables.some((q) => q.key === v.key))
)
const unusedMetric = computed(() =>
  metrics.value.find((m) => m !== form.metric && !form.guards.some((g) => g.metric === m))
)
function addGuard() {
  const metric = unusedMetric.value
  if (metric) form.guards.push({ metric, min: props.result.measures[metric] ?? 0, max: '' })
}
function changeGuard(g: GuardInput) {
  g.min = props.result.measures[g.metric] ?? 0
  g.max = ''
}
const trials = computed(() => balanceTrials(form))
const report = shallowRef<BalanceReport>()
const preview = shallowRef<ImpactReport>()
const selected = ref(-1)
const option = computed(() => report.value?.options[selected.value])
const changes = computed(() => preview.value?.rows.filter((row) => row.changed) ?? [])
const unlinked = computed(() =>
  form.variables.filter(
    ({ key }) =>
      Object.hasOwn(props.project.links, key) &&
      option.value?.values[key] !== report.value?.baselineValues[key]
  )
)
const error = ref('')
const progress = ref('')
const running = ref(false)
let worker: Worker | undefined
function stop() {
  worker?.terminate()
  worker = undefined
  running.value = false
  progress.value = ''
}
function reset() {
  stop()
  error.value = ''
  selected.value = -1
  report.value = undefined
  preview.value = undefined
}
onBeforeUnmount(stop)
watch(open, (visible) => {
  if (!visible) stop()
})
watch(form, reset)
watch(
  () => props.project,
  () => {
    reset()
    Object.assign(form, defaults())
  }
)
watch(
  () => props.busy,
  (busy) => {
    if (busy) stop()
  }
)
function submit(job: BalanceJob) {
  stop()
  error.value = ''
  preview.value = undefined
  running.value = true
  try {
    const w = new WorkerApp()
    worker = w
    const fail = (msg: string) => {
      if (worker !== w) return
      stop()
      error.value = msg
    }
    w.onerror = (e) => fail(e.message || b('worker'))
    w.onmessageerror = () => fail(b('worker'))
    w.onmessage = ({ data }: MessageEvent<BalanceMessage>) => {
      if (worker !== w) return
      if ('progress' in data) {
        progress.value = data.progress.join(' / ')
        return
      }
      if ('error' in data) return fail(data.error)
      stop()
      if ('report' in data) report.value = data.report
      else preview.value = data.impact
    }
    w.postMessage(job)
  } catch (e) {
    stop()
    error.value = String(e)
  }
}
function model(): AnalysisProject {
  return projectPacks.preview(toRaw(props.project))
}
function search() {
  if (props.busy || running.value) return
  reset()
  const spec: BalanceSpec = {
    ...form,
    variables: form.variables.map((v) => ({ ...v })),
    guards: form.guards.map((g) => ({
      metric: g.metric,
      min: g.min === '' ? undefined : g.min,
      max: g.max === '' ? undefined : g.max
    }))
  }
  submit({ op: 'search', project: model(), spec })
}
function choose(index: number) {
  const result = report.value
  if (!result?.options[index]?.eligible || props.busy || running.value) return
  selected.value = index
  submit({ op: 'preview', project: model(), report: result, index })
}
function apply() {
  const choice = option.value
  if (!preview.value || !choice?.eligible || props.busy || running.value) return
  try {
    emit('fork', changeValues(props.project, choice.values))
  } catch (e) {
    preview.value = undefined
    error.value = String(e)
  }
}
function vector(values: Record<string, number>) {
  return form.variables
    .map(({ key }) => (params.value.get(key)?.name ?? key) + ' ' + fmt(values[key]))
    .join(' · ')
}
function reason(o: BalanceOption) {
  const issues = o.violations.length ? o.violations : o.validationViolations
  if (issues?.length) return b('failed') + ' · ' + issues.map(props.metricLabel).join(', ')
  return o.error ?? b(o.eligible ? 'shortlist' : o.validation ? 'failedValidation' : 'skipped')
}
const chart = computed(() => {
  const rows = report.value?.options ?? []
  const x = Math.max(...rows.map((o) => o.movement), 0)
  const y = Math.max(...rows.map((o) => o.distance), 0)
  return {
    x,
    y,
    points: rows.map((o) => ({
      o,
      x: 12 + 620 * (o.movement / (x || 1)),
      y: 134 - 122 * (o.distance / (y || 1))
    }))
  }
})
</script>
<template>
  <section class="ga-box multi">
    <div class="ga-row">
      <h3>{{ b('title') }}</h3>
      <span class="ga-fill" />
      <button type="button" :aria-expanded="open" data-balance-open @click="open = !open">
        {{ open ? '−' : '+' }} {{ b(open ? 'close' : 'open') }}
      </button>
    </div>
    <template v-if="open">
      <p>{{ b('guide') }}</p>
      <p v-if="!choices.length">{{ b('empty') }}</p>
      <form v-else class="ga-stack" @submit.prevent="search">
        <div class="ga-fields">
          <label class="wide"
            >{{ t('measure') }}
            <select
              v-model="form.metric"
              data-balance-metric
              required
              @change="form.goal = goal(form.metric)"
            >
              <option
                v-for="m in metrics"
                :key="m"
                :value="m"
                :disabled="form.guards.some((g) => g.metric === m)"
              >
                {{ metricLabel(m) }} · {{ fmt(result.measures[m]) }}
              </option>
            </select>
          </label>
          <label
            >{{ t('goal')
            }}<input v-model.number="form.goal" data-balance-goal type="number" step="any" required
          /></label>
        </div>
        <div v-for="(v, i) in form.variables" :key="i" class="ga-fields">
          <label class="wide"
            >{{ t('inputs') }} {{ i + 1 }}
            <select
              v-model="v.key"
              data-balance-key
              required
              @change="Object.assign(v, balanceRange(params.get(v.key)!))"
            >
              <option
                v-for="q in choices"
                :key="q.key"
                :value="q.key"
                :disabled="form.variables.some((w, j) => j !== i && w.key === q.key)"
              >
                {{ q.name }} · {{ fmt(q.value) }}
              </option>
            </select>
          </label>
          <label
            >{{ t('low')
            }}<input
              v-model.number="v.min"
              :min="params.get(v.key)?.min"
              :max="params.get(v.key)?.max"
              type="number"
              step="any"
              data-balance-min
              required
          /></label>
          <label
            >{{ t('high')
            }}<input
              v-model.number="v.max"
              :min="params.get(v.key)?.min"
              :max="params.get(v.key)?.max"
              type="number"
              step="any"
              data-balance-max
              required
          /></label>
          <label class="ga-check"
            ><input v-model="v.integer" type="checkbox" data-balance-integer />{{
              t('integer')
            }}</label
          >
          <button
            class="small"
            type="button"
            :disabled="form.variables.length === 1"
            @click="form.variables.splice(i, 1)"
          >
            {{ b('remove') }}
          </button>
        </div>
        <div v-for="(g, i) in form.guards" :key="i" class="ga-fields">
          <label class="wide"
            >{{ b('bounds') }} {{ i + 1 }}
            <select v-model="g.metric" data-balance-guard required @change="changeGuard(g)">
              <option
                v-for="m in metrics"
                :key="m"
                :value="m"
                :disabled="
                  form.metric === m || form.guards.some((h, j) => j !== i && h.metric === m)
                "
              >
                {{ metricLabel(m) }}
              </option>
            </select>
          </label>
          <label
            >{{ t('low')
            }}<input
              v-model.number="g.min"
              type="number"
              step="any"
              :placeholder="b('optional')"
              :required="g.max === ''"
              data-balance-guard-min
          /></label>
          <label
            >{{ t('high')
            }}<input
              v-model.number="g.max"
              type="number"
              step="any"
              :placeholder="b('optional')"
              data-balance-guard-max
          /></label>
          <button class="small" type="button" @click="form.guards.splice(i, 1)">
            {{ b('remove') }}
          </button>
        </div>
        <div class="ga-row">
          <button
            type="button"
            :disabled="!unusedParam || form.variables.length >= limits.variables"
            data-balance-add-key
            @click="unusedParam && form.variables.push(balanceRange(unusedParam))"
          >
            + {{ b('parameter') }}
          </button>
          <button
            type="button"
            :disabled="!unusedMetric || form.guards.length >= limits.guards"
            data-balance-add-guard
            @click="addGuard"
          >
            + {{ b('guard') }}
          </button>
        </div>
        <div class="ga-fields">
          <label
            >{{ b('budget')
            }}<input
              v-model.number="form.budget"
              type="number"
              min="1"
              :max="limits.budget"
              data-balance-budget
              required
          /></label>
          <label
            >{{ t('samples')
            }}<input
              v-model.number="form.samples"
              type="number"
              min="1"
              :max="limits.samples"
              data-balance-samples
              required
          /></label>
          <label
            >{{ b('validation')
            }}<input
              v-model.number="form.validationSamples"
              type="number"
              min="1"
              :max="limits.samples"
              data-balance-validation
              required
          /></label>
        </div>
        <div class="ga-row">
          <small :class="{ warning: trials > limits.trials }"
            >{{ t('seed') }} {{ project.seed }} · {{ b('trials') }} {{ trials }} /
            {{ limits.trials }}</small
          >
          <span class="ga-fill" />
          <button v-if="running" type="button" @click="stop">
            {{ t('cancel') }} {{ progress }}
          </button>
          <button
            data-balance-run
            type="submit"
            class="sim-primary"
            :disabled="busy || running || trials > limits.trials"
          >
            {{ b('search') }}
          </button>
        </div>
      </form>
      <section v-if="report" class="ga-stack" data-balance-options>
        <div class="ga-row" role="status">
          <h3>{{ b('shortlist') }} {{ report.options.filter((o) => o.eligible).length }}</h3>
          <small
            >{{ b('evaluated') }} {{ report.evaluated }} · {{ t('goal') }}
            {{ fmt(report.spec.goal) }}</small
          >
        </div>
        <p v-if="!report.best" class="warning">{{ b('none') }}</p>
        <div v-if="chart.points.length" class="plot">
          <small>{{ t('error') }} ↑ {{ fmt(chart.y) }}</small>
          <svg viewBox="0 0 648 146" role="img" :aria-label="b('chart')">
            <path d="M12 10 V134 H640" stroke="var(--border)" fill="none" />
            <g v-for="(pt, i) in chart.points" :key="i">
              <circle
                :cx="pt.x"
                :cy="pt.y"
                :r="pt.o.eligible ? 6 : 3.5"
                :fill="
                  pt.o.eligible
                    ? 'var(--sim-accent)'
                    : pt.o.violations.length
                      ? 'var(--sim-warn)'
                      : 'var(--sim-dim)'
                "
                :opacity="pt.o.eligible ? 1 : 0.6"
              >
                <title>
                  {{ vector(pt.o.values) }} · {{ t('error') }} {{ fmt(pt.o.distance) }} ·
                  {{ reason(pt.o) }}
                </title>
              </circle>
            </g>
            <circle
              v-if="chart.points[selected]"
              :cx="chart.points[selected]!.x"
              :cy="chart.points[selected]!.y"
              r="9"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            />
          </svg>
          <div class="ga-row">
            <small>0</small><span class="ga-fill" /><small
              >{{ b('movement') }} → {{ fmt(chart.x * 100) }}%</small
            >
          </div>
          <div class="ga-row">
            <small>{{ b('chart') }}</small>
            <span class="ga-fill" />
            <small><span class="verified">●</span> {{ b('shortlist') }}</small>
            <small><span class="warning">●</span> {{ b('failed') }}</small>
            <small>● {{ b('unverified') }}</small>
          </div>
        </div>

        <template v-for="(o, i) in report.options" :key="i">
          <div v-if="o.eligible" class="candidate ga-stack" :class="{ active: selected === i }">
            <div class="ga-row">
              <b>{{ vector(o.values) }}</b>
              <span class="ga-fill" />
              <button
                type="button"
                data-balance-choose
                :aria-pressed="i === selected"
                :disabled="busy || running"
                @click="choose(i)"
              >
                {{ b(i === selected && preview ? 'chosen' : 'choose') }}
              </button>
            </div>
            <small
              >{{ b('movement') }} {{ fmt(o.movement * 100) }}% · {{ t('error') }}
              {{ fmt(o.distance) }}</small
            >
            <div class="metrics">
              <table>
                <thead>
                  <tr>
                    <th>{{ t('measure') }}</th>
                    <th>{{ b('training') }}</th>
                    <th>{{ b('holdout') }}</th>
                    <th>P10 – P90</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(_, m) in report.baseline" :key="m">
                    <th>{{ metricLabel(m) }}</th>
                    <td>{{ fmt(report.baseline[m]?.mean) }} → {{ fmt(o.metrics[m]?.mean) }}</td>
                    <td>
                      {{ fmt(report.validationBaseline[m]?.mean) }} →
                      <b>{{ fmt(o.validation?.[m]?.mean) }}</b>
                    </td>
                    <td>{{ fmt(o.validation?.[m]?.p10) }} – {{ fmt(o.validation?.[m]?.p90) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </template>
        <p v-if="running" role="status">{{ b('working') }}</p>
        <div v-if="preview && option" data-balance-preview class="candidate ga-stack active">
          <h3>{{ b('preview') }}</h3>
          <div class="ga-row">
            <span v-for="v in form.variables" :key="v.key"
              >{{ params.get(v.key)?.name }} · {{ fmt(report.baselineValues[v.key]) }} →
              <b>{{ fmt(option.values[v.key]) }}</b></span
            >
          </div>
          <p v-if="unlinked.length" class="warning">
            {{ b('linked') }} · {{ unlinked.map((v) => params.get(v.key)?.name).join(' / ') }}
          </p>
          <small>{{ b('previewGuide') }}</small>
          <p v-if="preview.candidate">
            {{ b('build') }} · {{ preview.candidate.style ?? preview.candidate.name }}
            <span v-for="bond in preview.candidate.bonds" :key="bond.name">
              · {{ bond.name }} × {{ bond.tiers.join(' / ') }}</span
            >
          </p>
          <div class="ga-list">
            <b>{{ b('impact') }} · {{ changes.length }}</b>
            <div v-for="row in changes" :key="row.key" class="ga-row">
              <span>{{ row.name }}</span>
              <small>{{ row.key }}</small>
              <span class="ga-fill" />
              <span
                >{{ fmt(row.before) }} → <b>{{ fmt(row.after) }}</b></span
              >
            </div>
          </div>
        </div>
        <small>{{ b('estimate') }}</small>
        <div class="ga-row">
          <span class="ga-fill" />
          <button
            type="button"
            class="sim-primary"
            data-balance-apply
            :disabled="busy || running || !preview || !option?.eligible"
            @click="apply"
          >
            {{ t('fork') }}
          </button>
        </div>
        <details>
          <summary>{{ b('details') }} · {{ report.evaluated }}</summary>
          <div class="ga-list">
            <p v-for="(o, i) in report.options" :key="i">
              {{ vector(o.values) }} · {{ b('training') }} {{ fmt(o.metrics[form.metric]?.mean) }} ·
              {{ b('holdout') }} {{ fmt(o.validation?.[form.metric]?.mean) }} · {{ reason(o) }}
            </p>
            <p v-for="(r, i) in report.rejected" :key="'error' + i">
              {{ vector(r.values) }} · {{ r.error }}
            </p>
          </div>
        </details>
      </section>
      <p v-if="error" role="alert" class="warning">{{ error }}</p>
    </template>
  </section>
</template>
<style scoped>
.ga .multi .wide {
  flex: 2 1 210px;
}
.ga .multi .small,
.ga .multi .ga-check {
  flex: 0 0 auto;
}
.multi .candidate {
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow-wrap: anywhere;
}
.multi .candidate.active {
  border-color: var(--sim-accent);
  background: var(--sim-tint);
}
.multi .plot {
  width: min(100%, 700px);
  margin: auto;
}
.multi svg {
  display: block;
  width: 100%;
}
.multi .metrics {
  overflow: auto;
}
.multi table {
  width: 100%;
  font-variant-numeric: tabular-nums;
  border-collapse: collapse;
}
.multi th,
.multi td {
  padding: 6px;
  text-align: left;
  border-bottom: 1px solid var(--border);
}
.multi td {
  white-space: nowrap;
}
.multi b {
  font-weight: 650;
}
.multi .verified {
  color: var(--sim-accent);
}
</style>
