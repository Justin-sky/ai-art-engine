<script setup lang="ts">
import { useBuildText } from './labels'

const page = defineModel<number>({ required: true })
const props = defineProps<{ pages: number; label: string }>()
const l = useBuildText()
function jump(event: Event) {
  const input = event.target as HTMLInputElement
  const target = Math.floor(input.valueAsNumber)
  if (Number.isFinite(target)) page.value = Math.max(1, Math.min(props.pages, target))
  input.value = String(page.value)
}
</script>
<template>
  <div v-if="pages > 1" class="catalog-pager" role="group" :aria-label="label">
    <button :disabled="page <= 1" :aria-label="label + ' · ' + l('prevPage')" @click="page--">
      ‹
    </button>
    <input
      type="number"
      min="1"
      :max="pages"
      :value="page"
      :aria-label="label + ' · ' + l('page')"
      @change="jump"
    />
    <small>/ {{ pages }}</small>
    <button :disabled="page >= pages" :aria-label="label + ' · ' + l('nextPage')" @click="page++">
      ›
    </button>
  </div>
</template>
<style scoped>
.catalog-pager {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.catalog-pager button {
  font-size: 18px;
  min-height: 26px;
  padding: 0 8px;
}
.catalog-pager input[type='number'] {
  width: 56px;
  min-height: 26px;
  padding: 3px 4px;
}
</style>
