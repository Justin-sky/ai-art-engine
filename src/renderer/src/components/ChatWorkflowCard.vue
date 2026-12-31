<script setup lang="ts">
import { computed } from 'vue'
import type { AgentWorkflow } from '@shared/agentWorkflow'
import { useStudioI18n } from '../composables/useStudioI18n'
import { workflowLabels } from '../i18n/locales/chatWorkflowPane'
import WorkflowStar from './WorkflowStar.vue'

const props = defineProps<{ workflow: AgentWorkflow; busy: boolean }>()
defineEmits<{ open: []; favorites: []; control: [action: 'start' | 'resume' | 'retry'] }>()
const { t, locale } = useStudioI18n()
const l = computed(() => workflowLabels(locale.value))
const done = computed(() => props.workflow.nodes.filter((n) => n.status === 'completed').length)
const action = computed(() => {
  switch (props.workflow.status) {
    case 'draft':
      return 'start'
    case 'paused':
      return 'resume'
    case 'failed':
    case 'stopped':
      return 'retry'
    default:
      return undefined
  }
})
</script>
<template>
  <section class="flow-card" :aria-label="workflow.title">
    <header>
      <svg
        width="18"
        height="18"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        aria-hidden="true"
      >
        <circle cx="5" cy="4" r="2.4" />
        <circle cx="15" cy="6" r="2.4" />
        <circle cx="5" cy="16" r="2.4" />
        <path d="M5 6.4v7.2M5 13c0-4 10 0 10-4.6" />
      </svg>
      <strong :title="workflow.title">{{ workflow.title }}</strong>
      <small>{{ l.completed }} {{ done }} / {{ workflow.nodes.length }}</small>
      <WorkflowStar :source="workflow" :disabled="busy" @manage="$emit('favorites')" />
    </header>
    <div class="segments">
      <span
        v-for="node in workflow.nodes"
        :key="node.id"
        :data-state="node.status"
        :title="node.title + ' · ' + l[node.status]"
      >
        <svg
          v-if="node.status === 'completed'"
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
        >
          <path d="m1 6 3.5 3.5L11 3" />
        </svg>
        <template v-else-if="node.status === 'running'">▶</template>
        <template v-else-if="node.status === 'failed' || node.status === 'waiting'">!</template>
      </span>
    </div>
    <footer>
      <button type="button" @click="$emit('open')">{{ t('studio.chat.agentFlowView') }} ↗</button>
      <button v-if="action" type="button" :disabled="busy" @click="$emit('control', action)">
        {{ l[action] }}
      </button>
      <small v-else>{{ l[workflow.status] }}</small>
    </footer>
  </section>
</template>
<style scoped>
.flow-card {
  max-width: 480px;
  margin: 10px 0 16px;
  padding: 13px 15px 11px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: color-mix(in srgb, var(--text) 4%, transparent);
  font-size: 13px;
}
header,
footer,
.segments {
  display: flex;
  align-items: center;
  gap: 8px;
}
header strong {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
small {
  font-size: 12px;
  color: var(--text-muted);
}
.segments {
  margin: 12px 0 9px;
  gap: 3px;
}
.segments span {
  flex: 1;
  min-width: 0;
  height: 13px;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--text-muted) 30%, transparent);
  border-radius: 8px;
  font-size: 9px;
  color: #132135;
  overflow: hidden;
}
.segments [data-state='running'] {
  background: #79a7ff;
}
.segments [data-state='partial'],
.segments [data-state='waiting'] {
  background: #ffc467;
}
.segments [data-state='completed'] {
  background: #69de97;
}
.segments [data-state='failed'] {
  background: #ff8181;
}
footer {
  justify-content: space-between;
}
button {
  padding: 3px 0;
  font: inherit;
  color: var(--accent);
  cursor: pointer;
  border: none;
  background: none;
}
button:hover {
  text-decoration: underline;
}
button:disabled {
  opacity: 0.55;
  cursor: default;
}
</style>
