<script setup lang="ts">
import { computed } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import { gridPath } from '@shared/gameAssets/levels/analyze'
import type { LevelMap } from '@shared/gameAssets/levels/types'
import { levelText, type LevelText } from '@renderer/i18n/locales/levels'

const props = defineProps<{ map: LevelMap; lang: Lang }>()
const t = (key: LevelText) => levelText(key, props.lang)
const grid = computed(() => {
  const { rows } = props.map
  const width = rows[0]!.length,
    height = rows.length
  const x = (i: number) => (i % width) + 0.5
  const y = (i: number) => Math.floor(i / width) + 0.5
  // Compress each wall run into one command. Large maps do not create a DOM node per cell.
  const walls: string[] = []
  const markers: { label: string; x: number; y: number }[] = []
  rows.forEach((row, j) => {
    for (const run of row.matchAll(/#+|[SE]/g)) {
      const value = run[0]
      if (value[0] === '#')
        walls.push('M' + run.index + ' ' + j + 'h' + value.length + 'v1h-' + value.length + 'Z')
      else markers.push({ label: value, x: run.index! + 0.5, y: j + 0.5 })
    }
  })
  const path = gridPath(props.map)
  return {
    width,
    height,
    size: Math.min(38, 260 / height, 650 / width),
    walls: walls.join(''),
    path: path.map((i) => x(i) + ',' + y(i)).join(' '),
    markers,
    steps: path.length - 1
  }
})
const status = computed(() =>
  grid.value.steps < 0 ? t('blockedPath') : grid.value.steps + ' ' + t('steps')
)
</script>
<template>
  <section class="level-grid ga-stack" data-level-grid>
    <div class="ga-row">
      <strong>{{ t('map') }}</strong>
      <small class="sim-note">{{ grid.width }} × {{ grid.height }}</small>
      <span class="ga-fill" />
      <b :class="{ blocked: grid.steps < 0 }">{{ status }}</b>
    </div>
    <div class="viewport">
      <svg
        :viewBox="'0 0 ' + grid.width + ' ' + grid.height"
        :style="{ width: grid.width * grid.size + 'px' }"
        role="img"
        :aria-label="t('grid') + ' · ' + status"
      >
        <path v-if="grid.walls" :d="grid.walls" fill="var(--sim-dim)" />
        <polyline
          v-if="grid.path"
          :points="grid.path"
          stroke="var(--sim-accent)"
          stroke-width=".16"
          stroke-linejoin="round"
          fill="none"
        />
        <g
          v-for="marker in grid.markers"
          :key="marker.label"
          :transform="'translate(' + marker.x + ' ' + marker.y + ')'"
        >
          <circle r=".42" fill="var(--bg-panel)" stroke="var(--sim-accent)" stroke-width=".075" />
          <text text-anchor="middle" fill="var(--text)" y=".18" font-size=".51" font-weight="700">
            {{ marker.label }}
          </text>
        </g>
      </svg>
    </div>
    <small class="sim-note">{{ t('grid') }}</small>
  </section>
</template>
<style scoped>
.level-grid .viewport {
  display: grid;
  place-items: center;
  background: var(--bg);
  border-radius: 8px;
  padding: 12px;
}
.level-grid svg {
  display: block;
  max-width: 100%;
  background: var(--sim-tint);
  border: 1px solid var(--border);
}
.level-grid b {
  color: var(--sim-accent);
}
.level-grid b.blocked {
  color: var(--sim-warn);
}
</style>
