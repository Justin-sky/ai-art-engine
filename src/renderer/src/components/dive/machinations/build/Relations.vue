<script setup lang="ts">
import { computed } from 'vue'
import { synergyTargets, type SynergyTarget } from '@shared/gameAssets/build/synergyNetwork'
import { useBuild } from './state'
import { fmt } from '../simulation/editor'
const props = defineProps<{ id: string }>()
const e = useBuild()
const { l } = e
const synergy = computed(() => e.doc.synergies.find((b) => b.id === props.id))
const match = computed(() => e.resolved?.matches.find((b) => b.id === props.id))
const copies = computed(() => {
  const counts = new Map<string, number>()
  for (const id of match.value?.members ?? []) counts.set(id, (counts.get(id) ?? 0) + 1)
  return counts
})
const included = (id: string) => copies.value.has(id)
const allMembers = computed(() => {
  if (!synergy.value || !e.kernel) return []
  const ids = e.kernel.membersFor(props.id)
  return e.doc.components
    .filter((c) => ids.has(c.id))
    .sort((a, b) => Number(included(b.id)) - Number(included(a.id)))
})
const targets = computed(() =>
  synergy.value
    ? [...synergyTargets(synergy.value, e.resolved?.changes ?? []).values()].sort(
        (a, b) => Number(b.state === 'applied') - Number(a.state === 'applied')
      )
    : []
)
const limit = 24
const members = computed(() => allMembers.value.slice(0, limit))
const stats = computed(() => targets.value.slice(0, limit))
function explanation(t: SynergyTarget) {
  return [
    e.name(t.id, 'attributes') + ' · ' + l('final') + ' ' + fmt(e.resolved?.attributes[t.id]),
    ...t.changes.map(
      (c) =>
        l('threshold') +
        ' ' +
        c.tier +
        ' · ' +
        (c.applied ? fmt(c.before) + ' → ' + fmt(c.after) : l('skipped'))
    ),
    ...(t.changes.length ? [] : [l('waiting')])
  ].join('\n')
}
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
          <strong v-if="(copies.get(c.id) ?? 0) > 1"> ×{{ copies.get(c.id) }}</strong>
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
          v-for="(t, i) in stats"
          :key="t.id"
          :data-target="t.id"
          :d="curve(i, 'right')"
          :class="{ on: t.state === 'applied', skipped: t.state === 'skipped' }"
        >
          <title>{{ explanation(t) }}</title>
        </path>
      </svg>
      <div class="b-branch">
        <button
          v-for="t in stats"
          :key="t.id"
          :title="explanation(t)"
          @click="e.go('attributes', t.id)"
        >
          {{ e.name(t.id, 'attributes') }}
          <strong v-if="t.state === 'applied'"
            >{{ l('final') }} {{ fmt(e.resolved?.attributes[t.id]) }}</strong
          >
          <small v-else>{{ l(t.state === 'skipped' ? 'skipped' : 'waiting') }}</small>
        </button>
      </div>
    </div>
    <button v-if="allMembers.length > limit || targets.length > limit" @click="e.go('network', id)">
      {{ l('members') }} {{ members.length }} / {{ allMembers.length }} · {{ l('attributes') }}
      {{ stats.length }} / {{ targets.length }} · {{ l('network') }} ↗
    </button>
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
.b-network path.skipped {
  stroke: var(--sim-warn);
  stroke-dasharray: 3 4;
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
