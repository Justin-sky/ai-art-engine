<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { MX_TEMPLATES } from '@shared/gameAssets/machinationsV2'
import { useProjectStore } from '../stores/project'
import { graphEditorHosts } from '../features/graph/model/graphEditorHosts'
import {
  canvasEconomies,
  chartPoints,
  economyReport,
  type EconomySource,
  type EconomyResult
} from '../features/chat/chatGameEconomy'
import EconomyWorker from '../features/chat/chatGameEconomy.worker?worker'
import { economyMessages } from '../i18n/locales/chatGameEconomy'

const props = defineProps<{ isStudio: boolean; assetIds?: string[] }>()
const emit = defineEmits<{ prompt: [text: string] }>()
const { t, locale } = useI18n({ useScope: 'local', messages: economyMessages })
const project = useProjectStore()
const canvases = computed(() =>
  props.isStudio
    ? project.assets
        .filter(
          (asset) =>
            asset.type === 'canvas' &&
            (!props.assetIds?.length || props.assetIds.includes(asset.id))
        )
        .flatMap((asset) => canvasEconomies(asset, graphEditorHosts.getLiveAssetDocument(asset.id)))
        .map((source) => ({ key: JSON.stringify([source.assetId, source.nodeId]), source }))
    : []
)
const selection = ref(canvases.value[0]?.key ?? 'simple_faucet_sink')
const template = computed(() => MX_TEMPLATES.find((item) => item.id === selection.value))
const source = computed<EconomySource | undefined>(() =>
  template.value
    ? { kind: 'template', template: template.value.id }
    : canvases.value.find((item) => item.key === selection.value)?.source
)
const note = computed(() => {
  if (source.value?.kind !== 'canvas') return t('exampleNote')
  return source.value.diagram ? t('canvasNote') : t('presetNote')
})
const steps = ref(50)
const validSteps = computed(
  () => Number.isInteger(steps.value) && steps.value >= 1 && steps.value <= 2000
)
const result = shallowRef<EconomyResult>()
const focus = ref(0)
const resource = computed(() => result.value?.series[focus.value])
const points = computed(() => (resource.value ? chartPoints(resource.value) : ''))
const formatter = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }))
const format = (value: number) => formatter.value.format(value)
const running = ref(false)
const failed = ref(false)
let worker: Worker | undefined

function stop(): void {
  worker?.terminate()
  worker = undefined
  running.value = false
}

function clear(): void {
  stop()
  failed.value = false
  result.value = undefined
  focus.value = 0
}

const canvas = computed(() => (source.value?.kind === 'canvas' ? source.value : undefined))
watch(
  [selection, () => canvas.value?.steps],
  ([, configured]) => {
    if (configured !== undefined && Number.isInteger(configured))
      steps.value = Math.min(2000, Math.max(1, configured))
  },
  { immediate: true }
)
watch([() => project.rootPath, () => props.isStudio], () => {
  selection.value = canvases.value[0]?.key ?? 'simple_faucet_sink'
  clear()
})
// The graph registry also changes on unrelated edits and panel switches.
// Keep the current run unless one of its simulation inputs changes.
watch(
  [
    selection,
    steps,
    () => source.value?.template,
    () => canvas.value?.diagram,
    () => canvas.value?.seed
  ],
  () => {
    if (!source.value) selection.value = canvases.value[0]?.key ?? 'simple_faucet_sink'
    clear()
  }
)
onBeforeUnmount(stop)

function simulate(): void {
  if (!source.value || !validSteps.value) return
  clear()
  running.value = true
  try {
    const current = new EconomyWorker()
    worker = current
    current.onmessage = ({ data }: MessageEvent<EconomyResult | null>) => {
      if (worker !== current) return
      stop()
      if (data) result.value = data
      else failed.value = true
    }
    current.onerror = () => {
      if (worker !== current) return
      stop()
      failed.value = true
    }
    current.postMessage({ source: source.value, steps: steps.value })
  } catch {
    stop()
    failed.value = true
  }
}

function analyze(): void {
  if (!source.value || !result.value) return
  const report = economyReport(source.value, result.value, focus.value)
  emit('prompt', [note.value, t('instruction'), report].join('\n'))
}
</script>

<template>
  <section class="game-economy">
    <label>
      {{ t('source') }}
      <select v-model="selection">
        <optgroup v-if="canvases.length" :label="t('canvas')">
          <option v-for="item in canvases" :key="item.key" :value="item.key">
            {{ item.source.name }}
          </option>
        </optgroup>
        <optgroup :label="t('examples')">
          <option v-for="item in MX_TEMPLATES" :key="item.id" :value="item.id">
            {{ locale === 'zh-CN' ? item.nameZh : item.nameEn }}
          </option>
        </optgroup>
      </select>
    </label>
    <p v-if="template">{{ locale === 'zh-CN' ? template.descZh : template.descEn }}</p>
    <p class="note">{{ note }}</p>
    <div class="controls">
      <label>
        {{ t('steps') }}
        <input
          v-model.number="steps"
          type="number"
          min="1"
          max="2000"
          step="1"
          :aria-invalid="!validSteps"
        />
      </label>
      <button v-if="running" type="button" @click="stop">{{ t('stop') }}</button>
      <button v-else type="button" :disabled="!source || !validSteps" @click="simulate">
        {{ t('run') }}
      </button>
    </div>
    <p v-if="!validSteps" class="error">{{ t('range') }}</p>
    <p v-else-if="running" role="status">{{ t('running') }}</p>
    <p v-else-if="failed" class="error" role="alert">{{ t('failed') }}</p>
    <template v-else-if="result">
      <div class="summary" role="status">
        <span>{{ t('completed', { actual: result.stepsRun, total: result.stepsRequested }) }}</span>
        <span>{{ t('seed', { seed: result.seed }) }}</span>
      </div>
      <p v-if="result.ended">{{ result.endReason || t('ended') }}</p>
      <div class="totals">
        <div>
          {{ t('produced') }}<strong>{{ format(result.totalProduced) }}</strong>
        </div>
        <div>
          {{ t('consumed') }}<strong>{{ format(result.totalConsumed) }}</strong>
        </div>
      </div>
      <template v-if="resource">
        <label>
          {{ t('resource') }}
          <select v-model="focus">
            <option v-for="(row, index) in result.series" :key="row.id" :value="index">
              {{ row.label }} · {{ format(row.start) }} → {{ format(row.end) }}
            </option>
          </select>
        </label>
        <div class="chart">
          <p>{{ t('bounds', { min: format(resource.min), max: format(resource.max) }) }}</p>
          <svg viewBox="0 0 100 50" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 4H100M0 25H100M0 46H100" vector-effect="non-scaling-stroke" />
            <polyline :points="points" vector-effect="non-scaling-stroke" />
          </svg>
          <div class="axis">
            <span
              >{{ t('firstStep') }}<strong>{{ format(resource.start) }}</strong></span
            >
            <span
              >{{ t('lastStep', { n: result.stepsRun })
              }}<strong>{{ format(resource.end) }}</strong></span
            >
          </div>
        </div>
      </template>
      <p v-else>{{ t('noSeries') }}</p>
      <button type="button" @click="analyze">{{ t('analyze') }}</button>
    </template>
  </section>
</template>

<style scoped>
.game-economy {
  display: flex;
  flex-direction: column;
  flex: none;
  gap: 9px;
  min-width: 0;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
  overflow-wrap: anywhere;
  color: var(--text);
}
label {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
}
select,
input,
button {
  box-sizing: border-box;
  min-width: 0;
  min-height: 28px;
  color: inherit;
  background: var(--bg);
  font: inherit;
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 3px 6px;
  text-overflow: ellipsis;
}
button {
  cursor: pointer;
  color: var(--accent-fg);
  background: var(--accent-12);
  border-color: transparent;
}
button:hover:enabled {
  border-color: currentColor;
}
button:disabled {
  cursor: default;
  opacity: 0.5;
}
p {
  margin: 0;
}
.controls,
.summary,
.totals,
.axis {
  display: flex;
  gap: 5px 10px;
  flex-wrap: wrap;
  justify-content: space-between;
}
.controls {
  align-items: flex-end;
}
.controls label,
.controls button,
.totals div {
  flex: 1 1 68px;
}
.summary,
.note,
.totals,
.chart {
  color: var(--text-muted);
  font-size: 11px;
}
.summary {
  border-top: 1px solid var(--border);
  padding-top: 10px;
}
.totals,
.chart {
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 8px;
}
strong {
  display: block;
  color: var(--text);
  font-size: 13px;
  font-weight: 600;
}
svg {
  display: block;
  width: 100%;
  height: 88px;
  margin: 4px 0;
  fill: none;
}
path {
  stroke: var(--border);
  stroke-dasharray: 3 4;
}
polyline {
  stroke: var(--accent-fg);
  stroke-width: 1.8;
  stroke-linejoin: round;
}
.axis span:last-child {
  text-align: right;
}
.error {
  color: var(--danger-muted);
}
</style>
