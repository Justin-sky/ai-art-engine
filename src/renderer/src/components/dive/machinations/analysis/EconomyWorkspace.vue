<script setup lang="ts">
import { computed, watch } from 'vue'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { EconomyPlan } from '@shared/gameAssets/economy/model'
import { createModelStore, provideModelStore } from '../economy/modelStore'
import MxEconomyStudio from '../economy/MxEconomyStudio.vue'
const props = defineProps<{ project: AnalysisProject }>()
const emit = defineEmits<{ change: [plan: EconomyPlan] }>()
const store = createModelStore(
  JSON.stringify(props.project.economy),
  computed(() => undefined),
  (v) => {
    if (v) emit('change', v)
  },
  computed(() => props.project.numerical),
  computed(() => ''),
  computed(() => props.project.build)
)
provideModelStore(store)
watch(
  () => props.project.economy,
  (p) => store.hydrate(JSON.stringify(p))
)
</script>
<template><MxEconomyStudio /></template>
