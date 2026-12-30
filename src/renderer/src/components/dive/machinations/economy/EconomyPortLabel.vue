<script setup lang="ts">
import type { Port } from '@shared/gameAssets/economy/model'
import { useEconomy } from './studio'

defineProps<{ direction: Port['direction']; label?: string }>()
const { l } = useEconomy()
</script>
<template>
  <span class="eco-port-label" :class="direction === 'in' ? 'eco-cost' : 'eco-gain'">
    <svg
      viewBox="0 0 20 20"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.9"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path
        v-if="direction === 'in'"
        d="M7 5V4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 18 4v12a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 7 16v-1M1.5 10H13m-3.5-3.5L13 10l-3.5 3.5"
      />
      <path
        v-else
        d="M13 5V4a1.5 1.5 0 0 0-1.5-1.5h-8A1.5 1.5 0 0 0 2 4v12a1.5 1.5 0 0 0 1.5 1.5h8A1.5 1.5 0 0 0 13 16v-1M7 10h11.5M15 6.5l3.5 3.5-3.5 3.5"
      />
    </svg>
    {{ label || l(direction) }}
  </span>
</template>
<style scoped>
.eco-port-label {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 3px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  vertical-align: middle;
}
</style>
