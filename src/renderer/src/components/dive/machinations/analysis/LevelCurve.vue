<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { Level } from '@shared/gameAssets/levels/types'
import { levelMetrics } from './adapters/levels'
import { levelText, type LevelText } from '@renderer/i18n/locales/levels'
const props = defineProps<{ levels: Level[]; rows: number[]; index: number; lang: Lang }>()
const emit = defineEmits<{ pick: [row: number] }>()
const t = (k: LevelText) => levelText(k, props.lang)
const options = computed(() =>
  levelMetrics.filter((metric) =>
    props.rows.some((i) => metric.read(props.levels[i]!) !== undefined)
  )
)
const selected = ref('power')
const metric = computed(
  () => options.value.find((item) => item.key === selected.value) ?? options.value[0]
)
const hover = ref<number>()
const chart = computed(() => {
  const key = metric.value
  if (!key) return
  const values = props.rows.map((i) => key.read(props.levels[i]!))
  const nums = values.filter((n): n is number => n !== undefined)
  const min = Math.min(...nums),
    max = Math.max(...nums)
  const log = min > 0 && max / min > 100
  const scale = (n: number) => (log ? Math.log(n) : n)
  const x = (i: number) => (values.length > 1 ? (1000 * i) / (values.length - 1) : 500)
  const y = (n: number) =>
    min === max ? 55 : 102 - (94 * (scale(n) - scale(min))) / (scale(max) - scale(min))
  let d = '',
    gap = true
  const dots: { x: number; y: number }[] = []
  values.forEach((v, i) => {
    if (v === undefined) {
      gap = true
      return
    }
    d += (gap ? 'M' : 'L') + x(i).toFixed(2) + ',' + y(v).toFixed(2)
    if (values.length <= 24 || (gap && values[i + 1] === undefined && dots.length < 500))
      dots.push({ x: x(i), y: y(v) })
    gap = false
  })
  return { min, max, log, d, dots, x, y, values }
})
const active = computed(() => props.rows.indexOf(props.index))
const cursor = computed(() =>
  hover.value !== undefined && hover.value < props.rows.length ? hover.value : active.value
)
const keyAt = (i: number) => props.levels[props.rows[i]!]!.id
const fmt = (n?: number) =>
  n === undefined
    ? t('missingValue')
    : n.toLocaleString(props.lang, { maximumSignificantDigits: 7 })
function offset(ev: MouseEvent) {
  const b = (ev.currentTarget as SVGElement).getBoundingClientRect()
  return Math.round(
    (props.rows.length - 1) * Math.max(0, Math.min(1, (ev.clientX - b.left) / b.width))
  )
}
</script>
<template>
  <section class="ga-box lc" v-if="metric && chart && rows.length > 1">
    <div class="ga-row">
      <select
        :value="metric.key"
        :aria-label="t('metric')"
        @change="selected = ($event.target as HTMLSelectElement).value"
      >
        <option v-for="k in options" :key="k.key" :value="k.key">{{ k.label(lang) }}</option>
      </select>
      <small>{{ t('range') }}{{ chart.log ? ' · ' + t('log') : '' }}</small>
      <span class="ga-fill"></span>
      <b v-if="cursor >= 0">{{ keyAt(cursor) }} · {{ fmt(chart.values[cursor]) }}</b>
    </div>
    <div class="plot">
      <div class="labels">
        <small>{{ fmt(chart.max) }}</small
        ><small v-if="chart.max !== chart.min">{{ fmt(chart.min) }}</small>
      </div>
      <div class="area">
        <svg
          viewBox="0 0 1000 110"
          preserveAspectRatio="none"
          role="img"
          :aria-label="t('graph')"
          @mousemove="hover = offset($event)"
          @mouseleave="hover = undefined"
          @click="emit('pick', rows[offset($event)]!)"
          data-level-curve
        >
          <path
            v-for="y in [8, 55, 102]"
            :key="y"
            :d="'M0 ' + y + 'H1000'"
            stroke="var(--border)"
            stroke-dasharray="3 4"
          />
          <path
            :d="chart.d"
            stroke="var(--sim-accent)"
            stroke-width="2"
            fill="none"
            vector-effect="non-scaling-stroke"
          />
          <circle
            v-for="p in chart.dots"
            :key="p.x"
            :cx="p.x"
            :cy="p.y"
            r="3.5"
            fill="var(--sim-accent)"
          />
        </svg>
        <div v-if="cursor >= 0" class="marker" :style="{ left: chart.x(cursor) / 10 + '%' }">
          <i
            v-if="chart.values[cursor] !== undefined"
            :style="{ top: chart.y(chart.values[cursor]!) / 1.1 + '%' }"
          />
        </div>
        <div class="axis">
          <small v-for="i in [0, rows.length - 1]" :key="i">{{ keyAt(i) }}</small>
        </div>
      </div>
    </div>
  </section>
</template>
<style scoped>
.lc {
  gap: 6px;
  padding-block: 12px;
}
.lc select {
  width: auto;
  max-width: 100%;
}
.plot {
  display: flex;
  gap: 12px;
  min-width: 0;
}
.labels,
.axis {
  display: flex;
  justify-content: space-between;
}
.labels {
  flex-direction: column;
  align-items: flex-end;
  max-width: 30%;
  height: 110px;
}
.area {
  flex: 1;
  position: relative;
  min-width: 0;
}
svg {
  display: block;
  width: 100%;
  height: 110px;
  cursor: crosshair;
  overflow: visible;
}
.marker {
  position: absolute;
  top: 0;
  border-left: 1px dashed var(--text);
  height: 110px;
  pointer-events: none;
}
.marker i {
  position: absolute;
  width: 10px;
  height: 10px;
  border: 2px solid var(--bg-panel);
  background: var(--text);
  border-radius: 50%;
  transform: translate(-55%, -50%);
}
.axis small {
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
