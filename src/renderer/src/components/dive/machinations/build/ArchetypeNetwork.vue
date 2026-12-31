<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import type { ArchetypeRow } from '@shared/gameAssets/build/types'
import { useArchetypeText } from '@renderer/i18n/locales/buildArchetypes'
import { useBuild } from './state'
import { catalogPage } from './catalogPage'
import CatalogPager from './CatalogPager.vue'

const props = defineProps<{ row: ArchetypeRow; rows: ArchetypeRow[]; canRun: boolean }>()
defineEmits<{ focus: [id: string] }>()
const e = useBuild()
const { l } = e
const t = useArchetypeText()
const uid = useId()
const focus = ref('')
const byId = computed(() => new Map(props.rows.map((r) => [r.id, r])))
const opponent = computed(
  () => props.row.opponents.find((p) => p.id === focus.value) ?? props.row.opponents[0]
)
const sides = computed(() => [
  props.row.opponents.filter((p) => p.points! < 0.5).reverse(),
  props.row.opponents.filter((p) => p.points! > 0.5)
])
const ties = computed(() => props.row.opponents.filter((p) => p.points === 0.5))
const height = computed(() => Math.max(2, ...sides.value.map((list) => list.length)) * 56)
const percent = (v?: number) => (v == null ? '—' : Number((v * 100).toFixed(2)) + '%')
function curve(side: number, i: number, size: number) {
  const center = height.value / 2
  const y = center + (i - (size - 1) / 2) * 56
  const from = side === 0 ? y : center
  const to = side === 0 ? center : y
  return 'M0,' + from + ' C46,' + from + ' 54,' + to + ' 91,' + to
}
const games = computed(() => {
  const a = new Set(props.row.valid)
  const b = new Set(byId.value.get(opponent.value?.id ?? '')?.valid)
  return e.report?.matrix.filter((c) => a.has(c.row) && b.has(c.column)) ?? []
})
const {
  page,
  pages,
  rows: visibleGames
} = catalogPage(games, 48, [() => props.row.id, () => opponent.value?.id])
function inspect(self: string, other: string) {
  e.doc.active = self
  e.opponent = other
  e.go('impact')
}
const status = computed(() => {
  if (!props.canRun) return l('needRows')
  if (props.rows.filter((r) => r.members.length).length < 2) return t('needGroups')
  if (!e.report?.matrix.length) return t('run')
  return t('noSample')
})
</script>
<template>
  <section class="b-card" data-archetype-network>
    <div class="b-line">
      <h3>{{ t('network') }}</h3>
      <div class="sim-flex" />
      <select
        :value="row.id"
        :aria-label="t('focus')"
        @change="$emit('focus', ($event.target as HTMLSelectElement).value)"
      >
        <option v-for="a in rows" :key="a.id" :value="a.id">{{ a.name }}</option>
      </select>
    </div>
    <p v-if="!opponent" class="sim-note">{{ status }}</p>
    <template v-else>
      <p class="sim-note">{{ t('networkHint') }}</p>
      <div class="network-clip">
        <div class="network" :style="{ height: height + 'px' }">
          <template v-for="(list, side) in sides" :key="side">
            <div :class="['branches', side ? 'right' : 'left']">
              <button
                v-for="p in list"
                :key="p.id"
                :title="byId.get(p.id)?.name"
                :class="{ active: p.id === opponent.id }"
                @click="focus = p.id"
              >
                <span>{{ byId.get(p.id)?.name }}</span>
                <strong>{{ percent(p.points) }}</strong>
              </button>
            </div>
            <svg
              :class="side ? 'right' : 'left'"
              :viewBox="'0 0 100 ' + height"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <marker
                  :id="uid + '-' + side"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  markerUnits="userSpaceOnUse"
                  orient="auto"
                >
                  <path d="M0,0 L10,5 0,10 Z" fill="currentColor" />
                </marker>
              </defs>
              <path
                v-for="(p, i) in list"
                :key="p.id"
                :d="curve(side, i, list.length)"
                fill="none"
                stroke="currentColor"
                vector-effect="non-scaling-stroke"
                :stroke-width="1 + 4 * Math.abs(p.points! - 0.5)"
                :opacity="p.id === opponent.id ? 1 : 0.5"
                :marker-end="'url(#' + uid + '-' + side + ')'"
              />
            </svg>
          </template>
          <div class="center">
            <strong :title="row.name">{{ row.name }}</strong>
            <b>{{ percent(row.points) }}</b>
            <small>{{ row.games }} {{ l('games') }}</small>
          </div>
        </div>
      </div>
      <div class="b-line" v-if="ties.length">
        <span>{{ t('equal') }}</span>
        <button
          v-for="p in ties"
          :key="p.id"
          :class="{ active: p.id === opponent.id }"
          @click="focus = p.id"
        >
          {{ byId.get(p.id)?.name }} · 50%
        </button>
      </div>
      <div class="b-line">
        <strong>{{ row.name }} × {{ byId.get(opponent.id)?.name }}</strong>
        <span
          >{{ opponent.wins }} {{ l('wins') }} · {{ opponent.draws }} {{ l('draws') }} ·
          {{ opponent.losses }} {{ l('losses') }}</span
        >
        <span class="sim-flex" />
        <button @click="$emit('focus', opponent.id)">{{ t('focus') }} ⇄</button>
      </div>
      <CatalogPager v-model="page" :pages="pages" :label="l('games')" />
      <div class="sim-scroll games" :key="page">
        <table class="sim-table">
          <thead>
            <tr>
              <th>{{ l('self') }}</th>
              <th>{{ l('other') }}</th>
              <th>{{ l('winRate') }}</th>
              <th>{{ l('points') }}</th>
              <th>{{ l('games') }}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="g in visibleGames" :key="g.row + '/' + g.column">
              <td>{{ e.name(g.row, 'loadouts') }}</td>
              <td>{{ e.name(g.column, 'loadouts') }}</td>
              <td>{{ percent(g.rate) }}</td>
              <td>{{ percent(g.points) }}</td>
              <td>{{ g.games }}</td>
              <td>
                <button @click="inspect(g.row, g.column)">{{ t('drill') }} ↗</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>
<style scoped>
.network-clip {
  max-height: 400px;
  overflow: auto;
  background: var(--b-paper);
  border-radius: 9px;
  padding: 12px;
}
.network {
  display: grid;
  grid-template-columns: 2fr 1fr 1.6fr 1fr 2fr;
  grid-template-rows: 100%;
  min-width: 540px;
  align-items: center;
}
.network > * {
  grid-row: 1;
  min-width: 0;
}
.network .left {
  color: var(--sim-warn);
  grid-column: 1;
}
.network .right {
  color: var(--sim-accent);
  grid-column: 5;
}
.network svg {
  width: 100%;
  height: 100%;
}
.network svg.left {
  grid-column: 2;
}
.network svg.right {
  grid-column: 4;
}
.center {
  grid-column: 3;
  text-align: center;
  display: grid;
  gap: 2px;
  border: 1px solid var(--b-highlight);
  background: var(--sim-tint);
  border-radius: 9px;
  padding: 10px;
}
.center b {
  font-size: 18px;
}
.branches {
  display: grid;
  gap: 8px;
}
.branches button {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  height: 48px;
}
.branches strong {
  color: var(--sim-accent);
}
.left strong {
  color: var(--sim-warn);
}
.branches span,
.center strong,
.b-line select {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.b-line select {
  max-width: 240px;
}
.games {
  max-height: 270px;
}
.games td {
  overflow-wrap: anywhere;
}
</style>
