<script setup lang="ts">
import type { ImpactGoal } from '@shared/gameAssets/analysis/impact'
import { computed, reactive, watch } from 'vue'
import { worldLabel } from '@shared/gameAssets/analysis/worldConfig'
import { targets, type AnalysisProject } from '@shared/gameAssets/analysis/project'
import type {
  AnalysisResult,
  TuningReport,
  TuningSpec
} from '@shared/gameAssets/analysis/experiment'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import { analysisText, type AnalysisText } from '@renderer/i18n/locales/analysisStudio'
import { fmt } from '../simulation/editor'
import BalanceSearch from './BalanceSearch.vue'
const props = defineProps<{
  project: AnalysisProject
  initialGoal?: ImpactGoal
  lang: Lang
  result?: AnalysisResult
  report?: TuningReport
  busy: boolean
}>()
const emit = defineEmits<{
  search: [spec: TuningSpec]
  apply: []
  fork: [project: AnalysisProject]
}>()
const t = (id: AnalysisText) => analysisText(id, props.lang)
const choices = computed(() => targets(props.project))
const spec = reactive<TuningSpec>({
  ...(props.report?.spec ?? {
    key: choices.value[0]?.key ?? '',
    metric: 'world.score',
    goal: 0,
    min: 0,
    max: 1,
    steps: 11,
    samples: 12,
    integer: true
  })
})
const report = computed(() =>
  props.report &&
  Object.entries(props.report.spec).every(([key, v]) => spec[key as keyof TuningSpec] === v)
    ? props.report
    : undefined
)
function metric(key: string) {
  const [k, id] = key.split('.') as [string, string]
  const p = props.project
  if (k === 'world') return t('scene') + ' · ' + worldLabel(id, props.lang)
  if (k === 'balance')
    return t('balance') + ' · ' + (p.economy.resources.find((r) => r.id === id)?.name ?? id)
  if (k === 'rate')
    return t('process') + ' (%) · ' + (p.numerical.processes.find((r) => r.id === id)?.name ?? id)
  return t('formula') + ' · ' + (p.numerical.formulas.find((r) => r.id === id)?.name ?? id)
}
function updateBounds() {
  const item = choices.value.find((v) => v.key === spec.key)
  if (!item) return
  const radius = Math.max(5, Math.abs(item.value) * 0.6)
  spec.min = Math.max(item.min ?? -Infinity, Math.floor(item.value - radius))
  spec.max = Math.min(item.max ?? Infinity, Math.ceil(item.value + radius))
  spec.integer = Number.isInteger(item.value) && spec.max - spec.min > 2
}
if (!props.report) updateBounds()
watch(
  () => [spec.metric, props.result],
  () => {
    if (props.report?.spec.metric === spec.metric) {
      spec.goal = props.report.spec.goal
      return
    }
    spec.goal = spec.metric.startsWith('rate.')
      ? 50
      : Number(((props.result?.measures[spec.metric] ?? 0) * 1.1).toPrecision(6))
  },
  { immediate: true }
)
const chart = computed(() => {
  const r = report.value
  if (!r) return
  const series = [...r.points, r.baseline]
  const lo = Math.min(r.spec.goal, ...series.map((v) => v.p10))
  const hi = Math.max(r.spec.goal, ...series.map((v) => v.p90))
  const y = (n: number) => 185 - (160 * (n - lo)) / (hi - lo || 1)
  const x = (n: number) => 16 + (648 * (n - r.spec.min)) / (r.spec.max - r.spec.min)
  const values = r.points.map((v) => ({
    ...v,
    x: x(v.value),
    y: y(v.mean),
    top: y(v.p90),
    bottom: y(v.p10)
  }))
  return {
    lo,
    hi,
    values,
    line: values.map((v) => v.x + ',' + v.y).join(' '),
    goal: y(r.spec.goal)
  }
})
</script>
<template>
  <div class="ga-dash">
    <BalanceSearch
      v-if="result"
      :project="project"
      :lang="lang"
      :result="result"
      :busy="busy"
      :metric-label="metric"
      :initial-goal="initialGoal"
      @fork="emit('fork', $event)"
    />
    <form class="ga-box" data-tuning @submit.prevent="emit('search', { ...spec })">
      <h3>{{ t('tune') }}</h3>
      <p>{{ t('tuneGuide') }}</p>
      <div class="ga-fields">
        <label
          >{{ t('inputs')
          }}<select v-model="spec.key" required @change="updateBounds">
            <option v-for="v in choices" :key="v.key" :value="v.key">
              {{ v.name }} · {{ fmt(v.value) }}
            </option>
          </select></label
        >
        <label
          >{{ t('measure')
          }}<select v-model="spec.metric" data-tune-metric required>
            <option v-for="(_, key) in result?.measures" :key="key" :value="key">
              {{ metric(String(key)) }}
            </option>
          </select></label
        >
        <label
          >{{ t('goal')
          }}<input v-model.number="spec.goal" data-tune-goal type="number" step="any" required
        /></label>
      </div>
      <div class="ga-fields">
        <label
          >{{ t('low') }}<input v-model.number="spec.min" type="number" step="any" required
        /></label>
        <label
          >{{ t('high') }}<input v-model.number="spec.max" type="number" step="any" required
        /></label>
        <label
          >{{ t('steps')
          }}<input v-model.number="spec.steps" type="number" min="2" max="101" required
        /></label>
        <label
          >{{ t('samples')
          }}<input v-model.number="spec.samples" type="number" min="1" max="500" required
        /></label>
      </div>
      <div class="ga-row">
        <label class="ga-check"
          ><input v-model="spec.integer" type="checkbox" />{{ t('integer') }}</label
        ><span class="ga-fill"></span
        ><button :disabled="busy || !result" class="sim-primary" data-tune-run>
          {{ t('start') }}
        </button>
      </div>
    </form>
    <template v-if="report && chart">
      <section class="ga-box" data-tune-results>
        <div class="ga-row">
          <h3>
            {{ t('current') }} {{ fmt(report.baseline.value) }} → {{ t('best') }}
            {{ fmt(report.best.value) }}
          </h3>
          <span class="ga-fill"></span>
          <button
            data-tune-apply
            :disabled="busy || !report.improved"
            class="sim-primary"
            @click="emit('apply')"
          >
            {{ t('fork') }}
          </button>
        </div>
        <p>
          {{ t('mean') }} {{ fmt(report.baseline.mean) }} → {{ fmt(report.best.mean) }} ·
          {{ t('goal') }} {{ fmt(spec.goal) }} · {{ t('error') }}
          {{ fmt(Math.abs(report.best.mean - spec.goal)) }}
        </p>
        <p v-if="!report.improved || report.flat" class="warning">
          {{ t(report.flat ? 'flat' : 'noGain') }}
        </p>
        <div class="ga-chart">
          <span>{{ fmt(chart.hi) }}</span
          ><span>{{ fmt(chart.lo) }}</span>
          <svg viewBox="0 0 680 210" role="img" :aria-label="metric(spec.metric)">
            <path
              :d="'M16 ' + chart.goal + 'H664'"
              stroke="var(--sim-warn)"
              stroke-dasharray="6 4"
            />
            <polyline :points="chart.line" fill="none" stroke="currentColor" stroke-width="2" />
            <g v-for="pt in chart.values" :key="pt.value">
              <path
                :d="'M' + pt.x + ' ' + pt.top + 'V' + pt.bottom"
                stroke="currentColor"
                stroke-width="5"
                opacity=".22"
              />
              <circle
                :cx="pt.x"
                :cy="pt.y"
                :r="pt.value === report.best.value ? 6 : 3"
                :fill="pt.value === report.best.value ? 'var(--sim-warn)' : 'currentColor'"
              >
                <title>{{ fmt(pt.value) }} → {{ fmt(pt.mean) }}</title>
              </circle>
            </g>
          </svg>
          <div class="ga-row">
            {{ fmt(spec.min) }}<span class="ga-fill"></span>{{ t('value') }} · P10 – P90<span
              class="ga-fill"
            ></span
            >{{ fmt(spec.max) }}
          </div>
        </div>
        <details v-if="report.rejected.length">
          <summary>{{ t('rejected') }} · {{ report.rejected.length }}</summary>
          <p v-for="r in report.rejected" :key="r.value">{{ fmt(r.value) }} · {{ r.error }}</p>
        </details>
        <div class="ga-list">
          <div class="ga-point">
            <span>{{ t('value') }}</span
            ><span>{{ t('mean') }}</span
            ><span>P10</span><span>P90</span><span>{{ t('error') }}</span>
          </div>
          <div
            v-for="row in report.points"
            :key="row.value"
            class="ga-point"
            :class="{ linked: row.value === report.best.value }"
          >
            <b>{{ fmt(row.value) }}</b
            ><span>{{ fmt(row.mean) }}</span
            ><span>{{ fmt(row.p10) }}</span
            ><span>{{ fmt(row.p90) }}</span
            ><span>{{ fmt(Math.abs(row.mean - spec.goal)) }}</span>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
