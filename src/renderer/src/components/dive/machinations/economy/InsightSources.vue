<script setup lang="ts">
import { computed } from 'vue'
import { useEconomy } from './studio'
import { useSimText } from '../simulation/editor'
import type { LookupRead } from '@shared/gameAssets/simulation/probe'
const props = defineProps<{ targets: string[]; lookups?: LookupRead[] }>()
const e = useEconomy(),
  l = useSimText()
const refs = computed(() => {
  const exact =
    props.lookups?.flatMap((v) =>
      v.sources.map((s) => ({ ...s, note: v.table + '.' + v.column, target: v.formula }))
    ) ?? []
  const list = (e.plan.catalog?.links ?? []).filter(
    (r) =>
      props.targets.includes(r.target) &&
      !exact.some((v) => r.table === v.table && r.field === v.field && (!r.row || v.row === r.row))
  )
  return [
    ...new Map(
      [...exact, ...list].map((x) => [JSON.stringify([x.table, x.field, x.row]), x])
    ).values()
  ]
})
</script>
<template>
  <div v-if="refs.length" class="sim-stack">
    <div class="sim-line">
      <button
        v-for="(r, i) in refs"
        :key="i"
        :title="r.note || r.target"
        :data-source-link="[r.table, r.row, r.field].join('.')"
        @click="e.openTable(r.table, r.row, r.field)"
      >
        {{ r.table }} · {{ r.row ?? '*' }} · {{ r.field }} ↗
      </button>
    </div>
    <small class="sim-note">{{ l('refHelp') }}</small>
  </div>
</template>
