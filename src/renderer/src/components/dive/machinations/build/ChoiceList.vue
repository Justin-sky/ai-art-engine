<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Quantity } from '@shared/gameAssets/simulation/types'
import { useBuildText } from './labels'
const props = defineProps<{ list: Quantity[]; values?: string[]; title: string; hint?: string }>()
const emit = defineEmits<{ change: [ids: string[]] }>()
const l = useBuildText()
const query = ref('')
const choices = computed(() => {
  const q = query.value.trim().toLowerCase()
  return props.list.filter((x) => (x.id + ' ' + x.name).toLowerCase().includes(q))
})
function toggle(id: string) {
  const next = new Set(props.values)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  emit('change', [...next])
}
</script>
<template>
  <details class="b-choice">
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
    <p v-if="hint" class="sim-note">{{ hint }}</p>
    <input v-if="list.length > 10" v-model="query" type="search" :placeholder="l('find')" />
    <div class="b-options">
      <button
        v-for="c in choices"
        :key="c.id"
        :class="{ active: values?.includes(c.id) }"
        :aria-pressed="!!values?.includes(c.id)"
        :title="c.id"
        @click="toggle(c.id)"
      >
        {{ values?.includes(c.id) ? '✓ ' : '' }}{{ c.name }}</button
      ><small v-if="!choices.length">{{ l('noItems') }}</small>
    </div>
  </details>
</template>
