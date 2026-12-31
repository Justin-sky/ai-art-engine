<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  appendCalibration,
  calibrationFileLimit,
  calibrationFormula,
  fitCalibration,
  predictCurve,
  readCalibration,
  type CurveOrder
} from '@shared/gameAssets/analysis/calibrate'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'
import { calibrationText } from '@renderer/i18n/locales/analysisCalibration'

const props = defineProps<{ lang: Lang; numerical: NumericalDocument }>()
const emit = defineEmits<{ change: [doc: NumericalDocument] }>()
const t = (key: Parameters<typeof calibrationText>[0]) => calibrationText(key, props.lang)
const data = ref(''),
  source = ref(''),
  input = ref(''),
  id = ref('calibrated'),
  name = ref(t('defaultName'))
const order = ref<CurveOrder>(1)
const file = ref<HTMLInputElement>()
const error = ref(''),
  saved = ref('')
const probe = ref<number | string>(0)
let version = 0
const pretty = (n: number) => String(+n.toPrecision(5))
const active = computed(() => props.numerical.inputs.find((q) => q.id === input.value))
watch(
  () => props.numerical.inputs,
  (inputs) => {
    if (!inputs.some((q) => q.id === input.value)) input.value = inputs[0]?.id ?? 'observedX'
  },
  { immediate: true }
)
watch(
  [data, source, input, name, id, order],
  () => {
    error.value = ''
    saved.value = ''
  },
  { flush: 'sync' }
)
function load(text: string, label: string) {
  version++
  data.value = text
  source.value = label
  error.value = ''
  saved.value = ''
}
async function open() {
  const selected = file.value?.files?.[0]
  if (!selected || !file.value) return
  file.value.value = ''
  const token = ++version
  if (selected.size > calibrationFileLimit) {
    error.value = t('tooLarge')
    return
  }
  try {
    const text = await selected.text()
    if (token === version) load(text, selected.name)
  } catch {
    if (token === version) error.value = t('badFile')
  }
}
function example() {
  load('x,y\n0,8\n1,12\n2,15\n3,20\n4,24\n5,27\n6,33\n7,37\n8,40\n9,44', t('exampleSource'))
}
function edit(event: Event) {
  version++
  if (source.value === t('exampleSource')) source.value = ''
  data.value = (event.target as HTMLTextAreaElement).value
}
function paste(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text/plain')
  const field = event.target as HTMLTextAreaElement
  if (
    text &&
    text.length + field.value.length - (field.selectionEnd - field.selectionStart) >
      calibrationFileLimit
  ) {
    event.preventDefault()
    error.value = t('tooLarge')
  }
}
const fit = computed(() => {
  if (!data.value.trim()) return undefined
  try {
    return fitCalibration(readCalibration(data.value), order.value)
  } catch (err) {
    return err instanceof Error ? err : new Error(t('invalid'))
  }
})
const curve = computed(() => (fit.value instanceof Error ? undefined : fit.value))
watch([active, curve], () => {
  probe.value = active.value?.value ?? curve.value?.center ?? 0
})
const preview = computed(() => {
  const n = probe.value
  if (!curve.value || typeof n !== 'number' || !Number.isFinite(n)) return
  return { y: predictCurve(curve.value, n), clamped: n < curve.value.low || n > curve.value.high }
})
const expression = computed(() => {
  try {
    return curve.value ? calibrationFormula(curve.value, input.value) : ''
  } catch {
    return ''
  }
})
const chart = computed(() => {
  const c = curve.value
  if (!c) return
  const line = Array.from({ length: 101 }, (_, i) => {
    const x = c.low + ((c.high - c.low) * i) / 100
    return { x, y: predictCurve(c, x) }
  })
  let min = Infinity,
    max = -Infinity
  for (const p of [...line, ...c.rows]) {
    min = Math.min(min, p.y)
    max = Math.max(max, p.y)
  }
  const margin = (max - min) * 0.09 || 1
  min -= margin
  max += margin
  const x = (v: number) => 74 + (564 * (v - c.low)) / (c.high - c.low)
  const y = (v: number) => 230 - (210 * (v - min)) / (max - min)
  const held = c.rows.filter((r) => r.heldOut)
  const dots = (rows: typeof c.rows) =>
    rows
      .filter((_, i) => i % Math.ceil(rows.length / 450) === 0)
      .map((p) => ({
        x: x(p.x),
        y: y(p.y),
        estimate: y(p.predicted),
        held: p.heldOut,
        tip: 'x = ' + pretty(p.x) + ' · y = ' + pretty(p.y) + ' · Δ ' + pretty(p.error)
      }))
  const points = [...dots(c.rows.filter((r) => !r.heldOut)), ...dots(held)]
  return {
    line: line.map((p) => x(p.x) + ',' + y(p.y)).join(' '),
    points,
    ticks: Array.from({ length: 5 }, (_, i) => ({
      y: 230 - (210 * i) / 4,
      label: pretty(min + (i * (max - min)) / 4)
    })),
    worst: held.sort((a, b) => Math.abs(b.error) - Math.abs(a.error)).slice(0, 8)
  }
})
function add() {
  if (!curve.value) return
  if (!source.value.trim() || !name.value.trim()) {
    error.value = t('required')
    return
  }
  try {
    const doc = appendCalibration(
      props.numerical,
      curve.value,
      input.value,
      id.value.trim(),
      name.value,
      source.value
    )
    emit('change', doc)
    saved.value = id.value
    error.value = ''
  } catch (e) {
    error.value = e instanceof Error ? e.message : t('invalid')
  }
}
</script>

<template>
  <section class="calibration" data-calibration>
    <header class="actions">
      <h2>{{ t('title') }}</h2>
      <span class="grow" />
      <input ref="file" type="file" accept=".csv,.tsv,.json,.txt" hidden @change="open" />
      <button @click="file?.click()">{{ t('import') }}</button>
      <button data-calibration-example @click="example">{{ t('example') }}</button>
    </header>
    <p>{{ t('help') }}</p>
    <div class="layout">
      <aside class="sim-card">
        <label
          >{{ t('sample') }}
          <textarea
            class="mono"
            data-calibration-text
            :value="data"
            rows="9"
            placeholder="x,y"
            :maxlength="calibrationFileLimit"
            spellcheck="false"
            @input="edit"
            @paste="paste"
          />
        </label>
        <small>{{ t('format') }}</small>
        <label
          >{{ t('source') }}<input v-model="source" :placeholder="t('sourceHint')" maxlength="256"
        /></label>
        <label
          >{{ t('method')
          }}<select v-model="order">
            <option :value="1">{{ t('linear') }}</option>
            <option :value="2">{{ t('quadratic') }}</option>
          </select></label
        >
        <label v-if="numerical.inputs.length"
          >{{ t('input')
          }}<select v-model="input">
            <option v-for="q in numerical.inputs" :key="q.id" :value="q.id">
              {{ q.name }} · {{ q.id }}
            </option>
          </select></label
        >
        <label v-else>{{ t('createInput') }}<input v-model.trim="input" maxlength="80" /></label>
        <div class="pair">
          <label>{{ t('id') }}<input v-model="id" maxlength="80" /></label>
          <label>{{ t('name') }}<input v-model="name" maxlength="128" /></label>
        </div>
        <button
          class="sim-primary"
          data-calibration-save
          :disabled="!expression || !!saved"
          @click="add"
        >
          {{ t('save') }}
        </button>
        <p v-if="saved" class="ok" role="status">{{ saved }} · {{ t('saved') }}</p>
        <p v-if="error" class="warning" role="alert">{{ error }}</p>
      </aside>
      <article class="sim-card">
        <template v-if="curve && chart">
          <div class="actions legend">
            <h3>{{ t('fit') }}</h3>
            <span class="grow" />
            <b class="ok">● {{ t('train') }} {{ curve.training }}</b>
            <b class="warning">◆ {{ t('holdout') }} {{ curve.heldOut }}</b>
          </div>
          <svg data-calibration-plot viewBox="0 0 672 260" role="img" :aria-label="t('fit')">
            <g v-for="v in chart.ticks" :key="v.y">
              <line x1="74" x2="638" :y1="v.y" :y2="v.y" stroke="var(--border)" />
              <text x="68" :y="v.y + 4" text-anchor="end">{{ v.label }}</text>
            </g>
            <text x="74" y="252">{{ pretty(curve.low) }}</text>
            <text x="638" y="252" text-anchor="end">{{ pretty(curve.high) }}</text>
            <polyline
              :points="chart.line"
              stroke="var(--sim-accent)"
              stroke-width="2.5"
              fill="none"
            />
            <g v-for="(p, i) of chart.points" :key="i" :class="p.held ? 'warning' : 'ok'">
              <title>{{ p.tip }}</title>
              <template v-if="p.held">
                <line
                  :x1="p.x"
                  :x2="p.x"
                  :y1="p.y"
                  :y2="p.estimate"
                  stroke="currentColor"
                  stroke-width="2"
                />
                <path
                  :transform="'translate(' + p.x + ' ' + p.y + ')'"
                  d="M0 -6 L6 0 L0 6 L-6 0 Z"
                  fill="currentColor"
                />
              </template>
              <circle
                v-else
                :cx="p.x"
                :cy="p.y"
                r="4"
                fill="currentColor"
                stroke="var(--bg-panel)"
              />
            </g>
          </svg>
          <small
            >{{ t('sampleRule') }}
            {{ curve.rows.length > chart.points.length ? t('sampled') : '' }}</small
          >
          <div class="metrics">
            <div v-for="m of ['mae', 'rmse', 'maximum'] as const" :key="m">
              <small>{{ t(m) }}</small
              ><strong>{{ pretty(m === 'maximum' ? curve.maxError : curve[m]) }}</strong>
            </div>
          </div>
          <div class="actions">
            <label>{{ t('check') }}<input v-model.number="probe" type="number" step="any" /></label>
            <strong v-if="preview">{{ t('prediction') }} · {{ pretty(preview.y) }}</strong>
            <span v-if="preview?.clamped" class="warning">{{ t('clamped') }}</span>
          </div>
          <small
            >{{ t('range') }} [{{ pretty(curve.low) }}, {{ pretty(curve.high) }}] ·
            {{ t('limit') }}</small
          >
          <code>{{ id }} = {{ expression || t('invalid') }}</code>
          <details open>
            <summary>{{ t('largest') }}</summary>
            <div class="scroll">
              <table class="sim-table">
                <thead>
                  <tr>
                    <th>x</th>
                    <th>{{ t('obs') }}</th>
                    <th>{{ t('prediction') }}</th>
                    <th>{{ t('residual') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, i) in chart.worst" :key="i">
                    <td>{{ pretty(row.x) }}</td>
                    <td>{{ pretty(row.y) }}</td>
                    <td>{{ pretty(row.predicted) }}</td>
                    <td class="residual">
                      <i
                        :style="{
                          width: (Math.abs(row.error) / (curve.maxError || 1)) * 47 + '%',
                          left: row.error >= 0 ? '50%' : 'auto',
                          right: row.error < 0 ? '50%' : 'auto'
                        }"
                      />
                      <span>{{ pretty(row.error) }}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        </template>
        <p v-else-if="fit instanceof Error" class="warning" role="alert">
          {{ t('invalid') }} · {{ fit.message }}
        </p>
        <p v-else>{{ t('empty') }}</p>
      </article>
    </div>
  </section>
</template>

<style scoped>
.calibration {
  display: grid;
  gap: 12px;
  container: calibration/inline-size;
  min-width: 0;
}
.layout {
  display: grid;
  grid-template-columns: minmax(240px, 0.8fr) minmax(390px, 1.65fr);
  align-items: start;
  gap: 14px;
}
.sim-card {
  display: grid;
  gap: 12px;
  overflow-wrap: anywhere;
  grid-template-columns: minmax(0, 1fr);
}
.actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.pair,
.metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.metrics {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  padding: 12px;
  background: var(--sim-tint);
  border-radius: 8px;
}
.metrics strong {
  display: block;
  font-size: 18px;
}
.ok {
  color: var(--sim-accent);
}
.warning {
  color: var(--sim-warn);
}
code {
  background: var(--bg);
  padding: 10px;
  border-radius: 6px;
}
small,
p,
svg text {
  font-size: 12px;
  color: var(--sim-dim);
  fill: currentColor;
}
svg {
  width: 100%;
  max-height: 360px;
}
.actions input {
  width: 120px;
}
.scroll {
  overflow: auto;
}
.residual {
  position: relative;
  text-align: center;
}
.residual i {
  position: absolute;
  background: var(--sim-warn);
  opacity: 0.24;
  top: 13%;
  height: 74%;
}
.residual span {
  position: relative;
}
@container calibration (max-width:700px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
