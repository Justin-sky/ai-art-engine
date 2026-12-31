<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AnalysisResult } from '@shared/gameAssets/analysis/experiment'
import { fmt } from '../simulation/editor'
const props = defineProps<{ data: NonNullable<AnalysisResult['sweep']> }>()
const index = ref(0),
  metric = ref(0)
const active = computed(() => props.data.rows[index.value] ?? props.data.rows[0]!)
const chart = computed(() => {
  const rows = props.data.rows
  const scale = (n: number) => Math.sign(n) * Math.log1p(Math.abs(n))
  const vals = rows.map((r) => scale(r.values[metric.value]!))
  const high = Math.max(0, ...vals),
    lo = Math.min(0, ...vals)
  const points = vals.map((n, i) => ({
    x: 4 + (992 * i) / (vals.length - 1 || 1),
    y: 100 - (94 * (n - lo)) / (high - lo || 1)
  }))
  return { points, line: points.map((v) => v.x + ',' + v.y).join(' ') }
})
function select(e: PointerEvent) {
  const box = (e.currentTarget as SVGElement).getBoundingClientRect()
  index.value = Math.min(
    props.data.rows.length - 1,
    Math.max(
      0,
      Math.round(
        ((((e.clientX - box.left) / box.width) * 1000 - 4) / 992) * (props.data.rows.length - 1)
      )
    )
  )
}
</script>
<template>
  <section v-if="data.rows.length" class="ga-box" data-scenario-curve>
    <div class="ga-row">
      <h3>{{ data.name }} · {{ data.rows.length }}</h3>
      <span class="ga-fill"></span>
      <select v-model.number="metric" :aria-label="data.name">
        <option v-for="(label, i) in data.labels" :key="i" :value="i">{{ label }}</option>
      </select>
      <select v-model.number="index" aria-label="ID" data-scenario-key>
        <option v-for="(row, i) in data.rows" :key="row.key" :value="i">{{ row.key }}</option>
      </select>
    </div>
    <svg
      viewBox="0 0 1000 106"
      preserveAspectRatio="none"
      @pointermove="select"
      @pointerdown="select"
      role="img"
      :aria-label="data.name"
    >
      <path d="M0 25H1000 M0 50H1000 M0 75H1000" stroke="var(--border)" stroke-dasharray="5,5" />
      <polygon
        :points="'4,103 ' + chart.line + ' 996,103'"
        fill="var(--sim-accent)"
        opacity=".13"
      />
      <polyline
        :points="chart.line"
        fill="none"
        stroke="var(--sim-accent)"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
      />
      <g v-if="chart.points[index]">
        <path :d="'M' + chart.points[index]!.x + ' 0V105'" stroke="var(--sim-warn)" />
        <circle
          :cx="chart.points[index]!.x"
          :cy="chart.points[index]!.y"
          r="4"
          fill="var(--sim-warn)"
        />
      </g>
    </svg>
    <div class="values">
      <div v-for="(name, k) in data.labels" :key="k">
        <small>{{ name }}</small
        ><strong>{{ fmt(active.values[k]) }}</strong>
      </div>
    </div>
    <small>{{ data.description }}</small>
  </section>
</template>
<style scoped>
svg {
  width: 100%;
  height: 106px;
  cursor: crosshair;
  touch-action: pan-y;
}
.values {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 9px;
}
strong {
  display: block;
  font-size: 16px;
  overflow-wrap: anywhere;
}
</style>
