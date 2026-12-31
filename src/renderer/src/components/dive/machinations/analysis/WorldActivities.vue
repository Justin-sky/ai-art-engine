<script setup lang="ts">
import { computed } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { WorldConfig, WorldEvent, WorldFrame } from '@shared/gameAssets/analysis/worldTypes'
import { worldText } from '@renderer/i18n/locales/analysisWorld'
import { ratio, shortNumber as fmt, lastAt, groupNotes } from './WorldTimeline'

const props = defineProps<{
  config: WorldConfig
  frames: WorldFrame[]
  events: WorldEvent[]
  index: number
  selected: string
  lang: Lang
}>()
defineEmits<{ select: [id: string] }>()
const t = (key: string) => worldText(key, props.lang)
const frame = computed(() => props.frames[props.index]!)
const tick = computed(() => frame.value.tick)
const player = computed(() => frame.value.units[0]!)
const names = computed(() => new Map(props.config.units.map((u) => [u.id, u.name])))
const ink = ['var(--sim-accent)', 'var(--world-blue)', 'var(--sim-warn)', 'var(--world-purple)']
const raceX = (n: number) => 110 + 602 * ratio(n, props.config.race!.length)
const grouped = computed(() => groupNotes(props.config.rhythm!.notes, props.events))
const noteColors: Record<string, string> = {
  perfect: ink[3]!,
  hit: ink[0]!,
  miss: ink[2]!,
  notes: ink[1]!
}
const chart = computed(() => {
  const rows = grouped.value
  const visible = rows.slice(lastAt(rows, tick.value - 5) + 1, lastAt(rows, tick.value + 11) + 1)
  const notes = visible.map((n) => {
    const results: [string, number][] =
      n.tick <= tick.value && n.outcomes.size ? [...n.outcomes] : [['notes', n.count]]
    return {
      lane: n.lane,
      x: 260 + (n.tick - tick.value) * 44,
      tick: n.tick,
      colors: results.map(([kind]) => noteColors[kind]),
      description: results.map(([kind, count]) => t(kind) + ' ×' + count).join(' · ')
    }
  })
  return { notes, dy: 300 / props.config.rhythm!.lanes }
})
const stock = (value: number) =>
  Math.round((value * props.config.economy!.capacity) / props.config.height)
const amountX = (tick: number) => 78 + 660 * ratio(tick, props.frames.at(-1)!.tick)
const income = computed(() => {
  const points = props.frames.map((f) => ({
    x: amountX(f.tick),
    value: f.units[0]!.score,
    inventory: stock(f.units[0]!.y)
  }))
  const min = Math.min(0, ...points.map((p) => p.value))
  const max = Math.max(1, ...points.map((p) => p.value))
  const top = Math.max(1, ...points.map((p) => p.inventory))
  const y = (v: number) => 230 - (176 * (v - min)) / (max - min)
  const store = (n: number) => 350 - (73 * n) / top
  return {
    points,
    min,
    max,
    top,
    y,
    store,
    profit: points.map((p) => p.x + ',' + y(p.value)).join(' '),
    bars: points.map((p) => 'M' + p.x + ' 350V' + store(p.inventory)).join(' ')
  }
})
const nodes = computed(() => props.config.story!.nodes)
const scene = computed(
  () =>
    nodes.value[
      Math.min(
        nodes.value.length - 1,
        Math.floor((player.value.x / props.config.width) * nodes.value.length)
      )
    ]!
)
const trail = computed(() => props.frames.slice(Math.max(0, props.index - 5), props.index + 1))
const hand = computed(() => new Map(props.config.cards!.deck.map((c) => [c.id, c])))
const plays = computed(() => props.events.filter((e) => e.type === 'play'))
const recent = computed(() => {
  const i = lastAt(plays.value, tick.value)
  return plays.value.slice(Math.max(0, i - 5), i + 1)
})
</script>
<template>
  <div class="world-tools">
    <strong>{{ t(config.kind) }}</strong
    ><span class="sim-flex" />
    <span v-if="config.race">{{ t('length') }} · {{ fmt(config.race.length) }}</span>
    <span v-if="config.rhythm">{{ t('beat') }} {{ tick }} / {{ config.ticks }}</span>
    <span v-if="config.economy"
      >{{ t('inventory') }} {{ stock(player.y) }} / {{ config.economy.capacity }}</span
    >
    <span v-if="config.story"
      >{{ t('energy') }} {{ fmt(player.hp) }} · {{ t('trust') }}
      {{ fmt((player.y * 100) / config.height) }}</span
    >
    <span v-if="config.cards">{{ t('step') }} {{ tick }}</span>
    <b class="sim-value"
      >{{ t(config.kind === 'economy' ? 'profit' : config.kind === 'race' ? 'distance' : 'score') }}
      {{ fmt(player.score) }}</b
    >
  </div>
  <div class="world-viewport">
    <svg
      v-if="config.kind === 'race' && config.race"
      class="world-art race"
      :viewBox="'0 0 800 ' + (110 + frame.units.length * 82)"
      :style="{ height: Math.max(225, frame.units.length * 72 + 82) + 'px', maxHeight: 'none' }"
    >
      <g v-for="(bend, i) in config.race.bends" :key="i">
        <path
          :d="'M' + raceX(bend.at) + ' 50v' + 82 * frame.units.length"
          stroke="var(--sim-warn)"
          stroke-dasharray="4 5"
        />
        <text v-if="config.race.bends.length < 9" :x="raceX(bend.at)" y="37" text-anchor="middle">
          {{ t('bend') }} {{ fmt(bend.limit) }}
        </text>
      </g>
      <g
        v-for="(u, i) in frame.units"
        :key="u.id"
        :data-world-unit="u.id"
        role="button"
        tabindex="0"
        :aria-pressed="u.id === selected"
        @click="$emit('select', u.id)"
        @keydown.enter="$emit('select', u.id)"
        @keydown.space.prevent="$emit('select', u.id)"
        :transform="'translate(0 ' + (88 + i * 82) + ')'"
        :style="{ color: ink[i % 4] }"
      >
        <rect
          x="8"
          y="-36"
          width="784"
          height="72"
          rx="9"
          fill="currentColor"
          :opacity="u.id === selected ? 0.13 : 0.035"
        />
        <text x="20" y="6">{{ names.get(u.id)?.slice(0, 9) }}</text>
        <path d="M110 0H712" stroke="var(--border)" stroke-width="22" />
        <path d="M110 0H712" stroke="var(--sim-dim)" opacity=".5" stroke-dasharray="7 9" />
        <path :d="'M110 0H' + raceX(u.score)" stroke="currentColor" stroke-width="6" />
        <g :transform="'translate(' + raceX(u.score) + ' 0)'">
          <path
            d="M-15 -9H7L17 -5V5L7 9H-15Z"
            fill="currentColor"
            stroke="var(--bg-panel)"
            stroke-width="2"
          />
          <path d="M0 -6L6 -5V5L0 6Z" fill="var(--bg-panel)" />
        </g>
        <text x="785" y="5" text-anchor="end">{{ fmt(u.score) }}</text>
      </g>
      <path
        :d="'M712 50v' + 82 * frame.units.length"
        stroke="var(--text)"
        stroke-width="3"
        stroke-dasharray="5 5"
      />
      <text x="712" :y="82 * frame.units.length + 83" text-anchor="middle">{{ t('finish') }}</text>
    </svg>
    <svg
      v-else-if="config.kind === 'rhythm' && config.rhythm"
      class="world-art"
      viewBox="0 0 800 400"
    >
      <g
        v-for="i in config.rhythm.lanes"
        :key="i"
        :transform="'translate(0 ' + (48 + (i - 0.5) * chart.dy) + ')'"
      >
        <rect
          x="52"
          :y="-chart.dy / 2 + 2"
          width="720"
          :height="chart.dy - 4"
          rx="5"
          fill="var(--bg-panel)"
        />
        <text x="28" y="5">{{ i }}</text>
        <path d="M52 0H772" stroke="var(--border)" stroke-dasharray="5 7" />
      </g>
      <path d="M260 41V356" stroke="var(--sim-accent)" stroke-width="3" />
      <text x="260" y="28" text-anchor="middle">{{ t('judgment') }}</text>
      <g
        v-for="note in chart.notes"
        :key="note.tick + '/' + note.lane"
        :transform="'translate(' + note.x + ' ' + (48 + (note.lane + 0.5) * chart.dy) + ')'"
      >
        <title>{{ t('beat') }} {{ note.tick }} · {{ note.description }}</title>
        <rect
          v-for="(color, i) in note.colors"
          :key="i"
          :x="-13 + (i * 26) / note.colors.length"
          :y="-Math.min(15, chart.dy * 0.35)"
          :width="26 / note.colors.length"
          :height="Math.min(30, chart.dy * 0.7)"
          :rx="note.colors.length > 1 ? 2 : 6"
          :fill="color"
        />
      </g>
      <g
        v-for="(k, i) in ['perfect', 'hit', 'miss', 'notes']"
        :key="k"
        :transform="'translate(' + (130 + i * 145) + ' 377)'"
      >
        <circle r="5" :fill="noteColors[k]" />
        <text x="13" y="5">{{ t(k) }}</text>
      </g>
    </svg>
    <svg v-else-if="config.kind === 'economy'" class="world-art" viewBox="0 0 800 400">
      <text x="78" y="30">{{ t('profit') }}</text>
      <g v-for="i in 5" :key="i">
        <path
          :d="'M78 ' + (54 + (i - 1) * 44) + 'H738'"
          stroke="var(--border)"
          stroke-dasharray="4 5"
        />
        <text x="68" :y="59 + (i - 1) * 44" text-anchor="end">
          {{ fmt(income.max - ((i - 1) * (income.max - income.min)) / 4) }}
        </text>
      </g>
      <path :d="'M78 ' + income.y(0) + 'H738'" stroke="var(--sim-dim)" opacity=".6" />
      <polyline
        :points="income.profit"
        fill="none"
        stroke="var(--sim-accent)"
        stroke-width="3.5"
        stroke-linejoin="round"
      />
      <text x="78" y="261">{{ t('inventory') }} · {{ income.top }}</text>
      <path
        :d="income.bars"
        stroke="var(--world-blue)"
        :stroke-width="Math.min(16, 500 / frames.length)"
      />
      <rect
        :x="amountX(tick)"
        y="44"
        :width="738 - amountX(tick)"
        height="310"
        fill="var(--world-surface)"
        opacity=".6"
      />
      <path :d="'M' + amountX(tick) + ' 44V355'" stroke="var(--text)" stroke-dasharray="3 5" />
      <circle
        :cx="amountX(tick)"
        :cy="income.y(player.score)"
        r="6"
        fill="var(--sim-accent)"
        stroke="var(--bg-panel)"
        stroke-width="2"
      />
      <text v-for="i in 6" :key="i" :x="78 + (i - 1) * 132" y="379" text-anchor="middle">
        {{ Math.round(((i - 1) * config.ticks) / 5) }}
      </text>
    </svg>
    <div v-else-if="config.kind === 'story' && config.story" class="story">
      <h4>{{ t('route') }}</h4>
      <div class="world-tools">
        <template v-for="(f, i) in trail" :key="f.tick">
          <span v-if="i">→</span>
          <span class="node" :class="{ current: f.tick === tick }"
            ><small>#{{ f.tick }}</small
            >{{ f.units[0]?.statuses[0] }}</span
          >
        </template>
      </div>
      <h4>{{ scene.name }} · {{ t(scene.choices.length ? 'branch' : 'objective') }}</h4>
      <div class="choices">
        <div
          class="node"
          v-for="(c, i) in scene.choices"
          :key="i"
          :class="{
            current: c.minTrust <= (player.y * 100) / config.height && c.cost <= player.hp
          }"
        >
          <strong>{{ c.id }} → {{ nodes.find((n) => n.id === c.to)?.name }}</strong>
          <small>{{ t('minTrust') }} {{ c.minTrust }} · {{ t('energy') }} −{{ c.cost }}</small>
          <small>{{ t('difficulty') }} {{ c.difficulty }} · {{ t('reward') }} {{ c.reward }}</small>
          <small>{{ t('failure') }} → {{ nodes.find((n) => n.id === c.failure)?.name }}</small>
        </div>
        <strong v-if="!scene.choices.length">{{ t('reward') }} {{ scene.result ?? 0 }}</strong>
      </div>
    </div>
    <div v-else-if="config.kind === 'cards'" class="card-table">
      <div class="players">
        <button
          v-for="u in frame.units"
          :key="u.id"
          :data-world-unit="u.id"
          :class="{ active: selected === u.id }"
          @click="$emit('select', u.id)"
        >
          <strong>{{ names.get(u.id) }} · {{ fmt(u.hp) }} / {{ fmt(u.maxHp) }}</strong>
          <span class="sim-track"
            ><div :style="{ width: ratio(u.hp, u.maxHp) * 100 + '%' }"
          /></span>
          <small
            >{{ t('hand') }} {{ u.statuses.length }} · {{ u.statuses.join(' / ') || '—' }}</small
          >
        </button>
      </div>
      <h4>{{ t('lastPlays') }}</h4>
      <div class="choices">
        <div class="node" v-for="(e, i) in recent" :key="i" :class="{ current: e.tick === tick }">
          <small>#{{ e.tick }} · {{ names.get(e.actor) }}</small>
          <strong>{{ hand.get(e.source ?? '')?.name }} · {{ e.amount }}</strong>
          <small>{{ t('power') }} {{ hand.get(e.source ?? '')?.power }}</small>
          <small
            >{{ t('block') }} {{ hand.get(e.source ?? '')?.block }} · {{ t('heal') }}
            {{ hand.get(e.source ?? '')?.heal }}</small
          >
        </div>
        <span v-if="!recent.length">—</span>
      </div>
    </div>
  </div>
</template>
<style scoped>
.world-art text {
  font-size: 15px;
  fill: var(--text);
}
.race [role='button'] {
  cursor: pointer;
}
.world-viewport {
  max-height: 475px;
}
.story,
.card-table {
  display: grid;
  gap: 17px;
  padding: 18px;
  overflow-wrap: anywhere;
}
.node,
.players button {
  display: grid;
  gap: 6px;
  border-radius: 9px;
  padding: 13px;
  background: var(--bg-panel);
  border: 1px solid var(--border);
  text-align: start;
  white-space: normal;
  overflow-wrap: anywhere;
}
.node small,
.players small {
  font-size: 12px;
  color: var(--sim-dim);
}
.node.current {
  color: var(--sim-accent);
  border-color: var(--sim-accent);
  background: var(--sim-tint);
}
.choices,
.players {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(168px, 100%), 1fr));
  gap: 9px;
}
</style>
