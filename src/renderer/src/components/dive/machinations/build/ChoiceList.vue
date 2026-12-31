<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Quantity } from '@shared/gameAssets/simulation/types'
import { useBuildText } from './labels'
import { catalogPage } from './catalogPage'
import CatalogPager from './CatalogPager.vue'
const props = defineProps<{ list: Quantity[]; values?: string[]; title: string; hint?: string }>()
const emit = defineEmits<{ change: [ids: string[]] }>()
const l = useBuildText()
const query = ref('')
const open = ref(false)
const selected = computed(() => new Set(props.values))
const choices = computed(() => {
  if (!open.value) return []
  const q = query.value.trim().toLowerCase()
  if (!q) return props.list
  return props.list.filter((x) => (x.id + ' ' + x.name).toLowerCase().includes(q))
})
const { page, pages, rows } = catalogPage(choices, 64, [query])
function toggle(id: string) {
  const next = new Set(props.values)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  emit('change', [...next])
}
</script>
<template>
  <details class="b-choice" @toggle="open = ($event.target as HTMLDetailsElement).open">
    <summary>
      {{ title }} · {{ values?.length ?? 0
      }}<small v-if="values?.length"
        >{{
          values
            .slice(0, 5)
            .map((id) => list.find((c) => c.id === id)?.name ?? id)
            .join(' / ')
        }}{{ values.length > 5 ? '…' : '' }}</small
      >
    </summary>
    <template v-if="open">
      <p v-if="hint" class="sim-note">{{ hint }}</p>
      <input v-if="list.length > 10" v-model="query" type="search" :placeholder="l('find')" />
      <CatalogPager v-model="page" :pages="pages" :label="title" />
      <div class="b-options" :key="page">
        <button
          v-for="c in rows"
          :key="c.id"
          :class="{ active: selected.has(c.id) }"
          :aria-pressed="selected.has(c.id)"
          :title="c.id"
          @click="toggle(c.id)"
        >
          {{ selected.has(c.id) ? '✓ ' : '' }}{{ c.name }}</button
        ><small v-if="!choices.length">{{ l('noItems') }}</small>
      </div>
    </template>
  </details>
</template>
