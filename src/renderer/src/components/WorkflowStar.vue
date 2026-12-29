<script setup lang="ts">
import { computed } from 'vue'
import { useStudioI18n } from '../composables/useStudioI18n'
import { workflowLabels } from '../i18n/locales/chatWorkflowPane'
import { workflowTemplate, type WorkflowTemplate } from '../features/chat/workflowTemplates'
import { useWorkflowTemplates } from '../stores/workflowTemplates'

const props = defineProps<{ source: WorkflowTemplate; disabled?: boolean }>()
const emit = defineEmits<{ manage: []; changed: [favorite: boolean] }>()
const { locale, t } = useStudioI18n()
const labels = computed(() => workflowLabels(locale.value))
const library = useWorkflowTemplates()
const title = computed(() => library.titleFor(props.source, t('studio.chat.agentFlow')))
const active = computed(() => {
  const saved = library.find(title.value)
  return !!saved?.favorite && library.matches(saved, props.source)
})
const label = computed(() => (active.value ? labels.value.unfavorite : labels.value.favorite))

function toggle() {
  const entry = workflowTemplate(props.source, title.value)
  if (library.toggleFavorite(entry)) emit('changed', active.value)
  else emit('manage')
}
</script>

<template>
  <button
    type="button"
    class="workflow-star"
    :disabled="disabled"
    :aria-pressed="active"
    :aria-label="label"
    :title="label"
    @click.stop="toggle"
  >
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d="m12 3 2.86 5.8 6.4.93-4.63 4.52 1.09 6.38L12 17.62l-5.72 3.01 1.09-6.38-4.63-4.52 6.4-.93Z"
      />
    </svg>
  </button>
</template>

<style scoped>
button.workflow-star {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
}
.workflow-star svg {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linejoin: round;
}
.workflow-star:hover:enabled {
  background: var(--bg-hover);
  color: var(--text);
}
.workflow-star[aria-pressed='true'] svg {
  fill: currentColor;
  color: var(--warning);
}
</style>
