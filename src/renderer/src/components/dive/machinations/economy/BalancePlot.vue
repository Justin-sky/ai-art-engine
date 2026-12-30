<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { BalanceReport } from '@shared/gameAssets/simulation/balance'
import { fmt, useSimText } from '../simulation/editor'
const props = defineProps<{ report: BalanceReport }>()
const l = useSimText()
const rows = computed(() => props.report.timeline)
const high = computed(() =>
  Math.max(1, props.report.spec.target, ...rows.value.flatMap((r) => [r.a.p90, r.b.p90]))
)
const x = (n: number) => 80 + (850 * n) / props.report.ticks
const y = (v: number) => 227 - (v * 202) / high.value
const sides = ['a', 'b'] as const
const at = ref(0)
watch(rows, (r) => (at.value = r.length - 1), { immediate: true })
const hover = computed(() => rows.value[at.value] ?? rows.value.at(-1)!)
function line(side: 'a' | 'b', area = false) {
  const points = rows.value.map((q) => x(q.step) + ',' + y(q[side][area ? 'p90' : 'p50']))
  if (area) points.push(...rows.value.map((q) => x(q.step) + ',' + y(q[side].p10)).reverse())
  return 'M' + points.join(' L') + (area ? 'Z' : '')
}
function move(ev: PointerEvent) {
  const box = (ev.currentTarget as SVGElement).getBoundingClientRect()
  const ratio = (((ev.clientX - box.left) / box.width) * 960 - 80) / 850
  at.value = Math.round((rows.value.length - 1) * Math.min(1, Math.max(0, ratio)))
}
</script>
<template>
  <div class="sim-card sim-stack">
    <div class="sim-line">
      <h3>{{ l('trajectory') }}</h3>
      <strong>{{ l('stepTime') }} {{ hover.step }}</strong>
      <span
        v-for="side in sides"
        :key="side"
        :style="{ color: side === 'a' ? 'var(--eco-blue)' : 'var(--sim-accent)' }"
        >{{ side.toUpperCase() }} · {{ fmt(hover[side].p50) }} [{{ fmt(hover[side].p10) }},
        {{ fmt(hover[side].p90) }}]</span
      >
    </div>
    <svg
      viewBox="0 0 960 254"
      width="100%"
      :aria-label="l('trajectory')"
      role="img"
      @pointermove="move"
    >
      <g v-for="i in [0, 1, 2, 3, 4]" :key="i">
        <path :d="'M80 ' + y((high * i) / 4) + 'H930'" stroke="var(--border)" />
        <text
          x="73"
          :y="y((high * i) / 4) + 4"
          text-anchor="end"
          fill="var(--sim-dim)"
          font-size="12"
        >
          {{ Number(((high * i) / 4).toPrecision(4)) }}
        </text>
        <text
          :x="x((report.ticks * i) / 4)"
          y="248"
          text-anchor="middle"
          fill="var(--sim-dim)"
          font-size="12"
        >
          {{ Math.round((report.ticks * i) / 4) }}
        </text>
      </g>
      <path
        :d="'M80 ' + y(report.spec.target) + 'H930'"
        stroke="var(--sim-warn)"
        stroke-dasharray="6 4"
      />
      <text
        :x="928"
        :y="y(report.spec.target) - 6"
        text-anchor="end"
        fill="var(--sim-warn)"
        font-size="12"
      >
        {{ l('goal') }} {{ fmt(report.spec.target) }}
      </text>
      <path :d="'M' + x(hover.step) + ' 23V227'" stroke="var(--sim-dim)" stroke-dasharray="2 4" />
      <g
        v-for="s in sides"
        :key="s"
        :style="{ color: s === 'a' ? 'var(--eco-blue)' : 'var(--sim-accent)' }"
      >
        <path :d="line(s, true)" fill="currentColor" opacity=".13" />
        <path
          :d="line(s)"
          stroke="currentColor"
          stroke-width="2.4"
          fill="none"
          stroke-opacity="0.94"
        />
        <circle :cx="x(hover.step)" :cy="y(hover[s].p50)" r="4" fill="currentColor" />
      </g>
    </svg>
    <input
      type="range"
      min="0"
      :max="rows.length - 1"
      step="1"
      :aria-label="l('stepTime')"
      v-model.number="at"
    />
    <small class="sim-note">{{ l('bands') }}</small>
  </div>
</template>
