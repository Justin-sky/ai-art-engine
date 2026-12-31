<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type {
  WorldConfig,
  WorldFrame,
  WorldPoint,
  WorldState
} from '@shared/gameAssets/analysis/worldTypes'
import { worldText } from '@renderer/i18n/locales/analysisWorld'
import { ratio, shortNumber as fmt, worldProjection } from './WorldTimeline'

const props = defineProps<{
  config: WorldConfig
  inputs: Record<string, number>
  opponentInputs?: Record<string, number>
  frames: WorldFrame[]
  index: number
  selected: string
  lang: Lang
}>()
defineEmits<{ select: [id: string] }>()
const t = (key: string) => worldText(key, props.lang)
const uid = 'w-' + useId()
const frame = computed(() => props.frames[props.index]!)
const map = computed(() => worldProjection(props.config.width, props.config.height))
const targets = ref(true)
const trails = ref(true)
const teams = computed(() => [...new Set(props.config.units.map((u) => u.team))])
const units = computed(() => new Map(props.config.units.map((u) => [u.id, u])))
const members = computed(() => new Map(frame.value.units.map((u) => [u.id, u])))
const selected = computed(() => members.value.get(props.selected))
const reach = computed(() => {
  const u = units.value.get(props.selected)
  if (!u) return 0
  const range =
    u.team === props.config.units[0]?.team
      ? (props.inputs.range ?? props.config.params.range ?? u.range)
      : (props.opponentInputs?.range ?? u.range)
  // Engine checks edge-to-edge distance. The target reaches this ring with its own radius.
  return (u.radius + range) * map.value.scale
})
const colors = ['var(--world-blue)', 'var(--sim-warn)', 'var(--sim-accent)', 'var(--world-purple)']
function color(id: string) {
  const index = teams.value.indexOf(units.value.get(id)?.team ?? '')
  return colors[Math.max(0, index) % colors.length]!
}
function point(p: WorldPoint) {
  return map.value.x(p.x).toFixed(1) + ',' + map.value.y(p.y).toFixed(1)
}
function history(kind: 'shots' | 'units', steps: number) {
  const lines = new Map<string, string[]>()
  if (trails.value) {
    for (let i = Math.max(0, props.index - steps); i <= props.index; i++)
      for (const node of props.frames[i]![kind]) {
        let points = lines.get(node.id)
        if (!points) {
          points = []
          lines.set(node.id, points)
        }
        points.push(point(node))
      }
  }
  return lines
}
const tracks = computed(() => history('units', 30))
const bullets = computed(() => history('shots', 6))
const actors = computed(() =>
  [...frame.value.units].sort(
    (a, b) =>
      Number(a.id === props.selected) - Number(b.id === props.selected) ||
      Number(a.hp > 0) - Number(b.hp > 0)
  )
)
function label(u: WorldState) {
  const name = units.value.get(u.id)?.name ?? u.id
  return name + ' · ' + fmt(u.hp) + ' / ' + fmt(u.maxHp)
}
function radius(id: string) {
  return (units.value.get(id)?.radius ?? 0) * map.value.scale
}
const arrows = computed(() => {
  if (!targets.value) return []
  return actors.value.flatMap((u) => {
    const v = u.target && members.value.get(u.target)
    if (!v || v.hp <= 0 || u.hp <= 0) return []
    const dx = map.value.x(v.x) - map.value.x(u.x)
    const dy = map.value.y(v.y) - map.value.y(u.y)
    const d = Math.hypot(dx, dy)
    const targetRadius = Math.max(10, radius(v.id)) + 6
    if (d <= targetRadius) return []
    return [
      {
        id: u.id,
        x: map.value.x(u.x),
        y: map.value.y(u.y),
        length: d - targetRadius,
        angle: (Math.atan2(dy, dx) * 180) / Math.PI
      }
    ]
  })
})
</script>
<template>
  <div class="battle" data-world-battle>
    <div class="world-tools">
      <span
        v-for="(team, i) in teams"
        :key="team"
        class="team"
        :style="{ color: colors[i % colors.length] }"
      >
        <i />{{ team === 'blue' || team === 'red' ? t(team) : team }}
      </span>
      <span class="sim-flex" />
      <button :aria-pressed="targets" :class="{ active: targets }" @click="targets = !targets">
        {{ t('targets') }}
      </button>
      <button :aria-pressed="trails" :class="{ active: trails }" @click="trails = !trails">
        {{ t('trails') }}
      </button>
    </div>
    <div class="world-viewport">
      <svg viewBox="0 0 800 400" class="world-art" :aria-label="t('battle')">
        <defs>
          <pattern :id="uid + 'grid'" patternUnits="userSpaceOnUse" width="28" height="28">
            <path d="M0 28V0H28" fill="none" stroke="var(--border)" stroke-width=".85" />
            <circle cx="1" cy="1" r="1" fill="var(--sim-dim)" opacity=".4" />
          </pattern>
          <pattern :id="uid + 'wall'" patternUnits="userSpaceOnUse" width="7" height="7">
            <path d="M-1 1L1 -1 M0 7L7 0 M6 8L8 6" stroke="var(--sim-dim)" opacity=".55" />
          </pattern>
          <clipPath :id="uid + 'clip'">
            <rect :x="map.left" :y="map.top" :width="map.w" :height="map.h" rx="5" />
          </clipPath>
        </defs>
        <rect
          :x="map.left"
          :y="map.top"
          :width="map.w"
          :height="map.h"
          rx="5"
          :fill="'url(#' + uid + 'grid)'"
          stroke="var(--border)"
        />
        <g :clip-path="'url(#' + uid + 'clip)'">
          <path
            :d="'M400 ' + map.top + 'v' + map.h + ' M' + map.left + ' 200h' + map.w"
            stroke="var(--sim-dim)"
            stroke-dasharray="4 9"
            opacity=".24"
          />
          <circle
            v-if="selected && selected.hp > 0"
            :cx="map.x(selected.x)"
            :cy="map.y(selected.y)"
            :r="reach"
            :stroke="color(selected.id)"
            :fill="color(selected.id)"
            fill-opacity=".06"
            stroke-opacity=".6"
            stroke-dasharray="6 5"
          />
          <rect
            v-for="(wall, i) in config.walls"
            :key="i"
            :x="map.x(wall.x)"
            :y="map.y(wall.y)"
            :width="wall.width * map.scale"
            :height="wall.height * map.scale"
            :fill="'url(#' + uid + 'wall)'"
            stroke="var(--sim-dim)"
            rx="2"
          />
          <polyline
            v-for="[id, points] in tracks"
            :key="id"
            :points="points.join(' ')"
            :stroke="color(id)"
            stroke-width="3.5"
            fill="none"
            stroke-linejoin="round"
            opacity=".48"
          />
          <polyline
            v-if="trails && selected?.path.length"
            :points="[selected, ...selected.path].map(point).join(' ')"
            fill="none"
            stroke="var(--text)"
            stroke-width="2"
            stroke-dasharray="2 5"
          >
            <title>{{ t('path') }}</title>
          </polyline>
          <g
            v-for="v in arrows"
            :key="v.id"
            :transform="'translate(' + v.x + ' ' + v.y + ')rotate(' + v.angle + ')'"
            :opacity="v.id === props.selected ? 1 : 0.45"
            :style="{ color: color(v.id) }"
          >
            <path
              :d="'M0 0H' + v.length"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-dasharray="5 5"
            />
            <path
              :transform="'translate(' + v.length + ' 0)'"
              d="M0 0L-10 -4L-8 0L-10 4Z"
              fill="currentColor"
            />
          </g>
        </g>
        <g
          v-for="u in actors"
          :key="u.id"
          :transform="'translate(' + point(u) + ')'"
          :data-world-unit="u.id"
          class="actor"
          :class="{ chosen: props.selected === u.id }"
          :style="{ color: color(u.id) }"
          :opacity="u.hp > 0 ? 1 : 0.48"
          tabindex="0"
          role="button"
          :aria-label="label(u)"
          :aria-pressed="props.selected === u.id"
          @click="$emit('select', u.id)"
          @keydown.enter="$emit('select', u.id)"
          @keydown.space.prevent="$emit('select', u.id)"
        >
          <title>{{ label(u) }}</title>
          <circle
            class="ring"
            :r="Math.max(radius(u.id), 10) + 5"
            fill="transparent"
            stroke="currentColor"
            stroke-width="2"
          />
          <circle
            :r="radius(u.id)"
            fill="currentColor"
            fill-opacity=".24"
            stroke="currentColor"
            stroke-width="2"
          />
          <circle
            v-if="u.hp > 0"
            r="5.5"
            fill="currentColor"
            stroke="var(--bg-panel)"
            stroke-width="1.5"
          />
          <path v-else d="M-5 -5L5 5M-5 5L5 -5" stroke="currentColor" stroke-width="3" />
          <g v-if="u.hp > 0" :transform="'translate(0 -' + Math.max(18, radius(u.id) + 9) + ')'">
            <rect
              x="-21"
              width="42"
              height="5"
              rx="2"
              fill="var(--border)"
              stroke="var(--bg)"
              stroke-width="2"
            />
            <rect
              x="-21"
              :width="42 * ratio(u.hp, u.maxHp)"
              height="5"
              rx="2"
              fill="currentColor"
            />
            <circle
              v-for="(_, i) in u.statuses.slice(0, 3)"
              :key="i"
              :cx="25 + i * 6"
              cy="2.5"
              r="2.4"
              fill="var(--world-purple)"
            />
            <text
              v-if="actors.length <= 10 || props.selected === u.id"
              :x="Math.max(-map.x(u.x) + 62, Math.min(738 - map.x(u.x), 0))"
              y="-6"
              text-anchor="middle"
              class="unit-label"
            >
              {{ (units.get(u.id)?.name ?? u.id).slice(0, 10) }}
            </text>
          </g>
        </g>
        <g
          v-for="shot in frame.shots"
          :key="shot.id"
          :style="{ color: color(shot.actor) }"
          pointer-events="none"
        >
          <polyline
            v-if="bullets.has(shot.id)"
            :points="bullets.get(shot.id)!.join(' ')"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
            opacity=".75"
          />
          <circle
            :cx="map.x(shot.x)"
            :cy="map.y(shot.y)"
            r="6.5"
            fill="currentColor"
            opacity=".3"
          />
          <circle
            :cx="map.x(shot.x)"
            :cy="map.y(shot.y)"
            r="3.6"
            fill="currentColor"
            stroke="var(--bg-panel)"
          />
        </g>
      </svg>
    </div>
    <div class="world-tools sim-note">
      <span>{{ config.width }} × {{ config.height }}</span
      ><span>{{ t('shots') }} · {{ frame.shots.length }}</span
      ><span class="sim-flex" />{{ t('rangeHint') }}
    </div>
  </div>
</template>
<style scoped>
.team {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  font-weight: 650;
  font-size: 12px;
}
.team i {
  border-radius: 50%;
  width: 8px;
  height: 8px;
  background: currentColor;
}
.actor {
  cursor: pointer;
  outline: none;
}
.ring {
  stroke-opacity: 0;
}
.actor:is(.chosen, :hover, :focus-visible) .ring {
  stroke-opacity: 1;
}
.actor:focus-visible .ring {
  stroke: var(--text);
}
.unit-label {
  paint-order: stroke;
  stroke: var(--bg-panel);
  stroke-width: 3.5;
  fill: var(--text);
  font-size: 13px;
  font-weight: 600;
  pointer-events: none;
}
</style>
