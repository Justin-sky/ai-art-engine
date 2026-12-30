<script setup lang="ts">
import { computed } from 'vue'
import { isMember } from '@shared/gameAssets/build/kernel'
import { useBuild } from './state'
import { fmt } from '../simulation/editor'
const props = defineProps<{ id: string }>()
const e = useBuild()
const { l } = e
const synergy = computed(() => e.doc.synergies.find((b) => b.id === props.id))
const match = computed(() => e.resolved?.matches.find((b) => b.id === props.id))
const members = computed(() =>
  synergy.value
    ? e.doc.components
        .filter((c) => isMember(c, synergy.value!))
        .sort((a, b) => Number(included(b.id)) - Number(included(a.id)))
    : []
)
const included = (id: string) => !!match.value?.members.includes(id)
const stats = computed(() => [
  ...new Set(synergy.value?.tiers.flatMap((t) => t.effects.map((m) => m.target)) ?? [])
])
const height = computed(() =>
  Math.max(112, Math.max(members.value.length, stats.value.length) * 38 + 6)
)
function y(i: number, n: number) {
  return height.value / 2 + (i - (n - 1) / 2) * 38
}
function curve(i: number, side: 'left' | 'right') {
  const mid = height.value / 2
  const a = side === 'left' ? y(i, members.value.length) : mid
  const b = side === 'right' ? y(i, stats.value.length) : mid
  return 'M0,' + a + ' C48,' + a + ' 52,' + b + ' 100,' + b
}
defineOptions({ name: 'BuildRelations' })
</script>
<template>
  <div v-if="synergy && match" class="b-network-wrap">
    <div class="b-network" :style="{ height: height + 'px' }">
      <div class="b-branch">
        <button
          v-for="c in members"
          :key="c.id"
          :title="l('editMember') + ' · ' + c.name"
          :class="{ active: included(c.id) }"
          @click="e.go('components', c.id)"
        >
          {{ included(c.id) ? '✓ ' : '' }}{{ c.name }}
        </button>
      </div>
      <svg :viewBox="'0 0 100 ' + height" preserveAspectRatio="none">
        <path
          v-for="(c, i) in members"
          :key="c.id"
          :d="curve(i, 'left')"
          :class="{ on: included(c.id) }"
        />
      </svg>
      <button
        class="b-center"
        :class="{ active: match.tiers.length }"
        @click="e.go('synergies', id)"
      >
        <strong>✧ {{ synergy.name }}</strong>
        <small
          >{{ l(synergy.scope) }} · {{ match.count }} /
          {{ match.next ?? synergy.tiers.at(-1)?.count }}</small
        >
      </button>
      <svg :viewBox="'0 0 100 ' + height" preserveAspectRatio="none">
        <path
          v-for="(id2, i) in stats"
          :key="id2"
          :d="curve(i, 'right')"
          :class="{ on: match.tiers.length }"
        />
      </svg>
      <div class="b-branch">
        <button v-for="k in stats" :key="k" :title="e.name(k)" @click="e.go('attributes', k)">
          {{ e.name(k) }} <strong>{{ fmt(e.resolved?.attributes[k]) }}</strong>
        </button>
      </div>
    </div>
  </div>
</template>
<style scoped>
.b-network-wrap {
  background:
    radial-gradient(circle, color-mix(in srgb, var(--text) 9%, transparent) 1px, transparent 1.35px)
      0 0/16px 16px,
    var(--bg);
  padding: 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  max-height: 285px;
  overflow: auto;
}
.b-network {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(94px, 1fr) 0.52fr minmax(120px, 1fr) 0.52fr minmax(116px, 1fr);
  min-width: 420px;
}
.b-network svg {
  width: 100%;
  height: 100%;
  fill: none;
  stroke: var(--border);
  stroke-width: 1.8;
}
.b-network path {
  vector-effect: non-scaling-stroke;
}
.b-network path.on {
  stroke: var(--sim-accent);
}
.b-branch,
.b-center {
  display: grid;
  gap: 6px;
}
.b-branch button {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  height: 32px;
}
.b-center {
  padding: 13px 5px;
}
.b-branch strong {
  color: var(--sim-accent);
}
</style>
