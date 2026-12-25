<script setup lang="ts">
import { computed } from 'vue'
import type { HarnessSubagentView } from '@shared/ipc'
import { useStudioI18n } from '../composables/useStudioI18n'
import { elapsedClock } from '../features/chat/rsi'

const props = defineProps<{
  member: HarnessSubagentView
  now: number
  lead: boolean
  team: boolean
  selected?: boolean
}>()
const { t } = useStudioI18n()
const status = computed(() =>
  t(
    'studio.chat.' +
      {
        running: 'subagentStatusRunning',
        completed: 'subagentStatusCompleted',
        idle: 'swarm.ready',
        error: 'subagentStatusError',
        stopped: 'runStopped'
      }[props.member.status]
  )
)
const role = computed(() =>
  t('studio.chat.swarm.' + (props.lead ? 'lead' : props.team ? 'reviewer' : 'worker'))
)
const elapsed = computed(() => {
  const { startedAt, updatedAt, status } = props.member
  const end = status === 'running' ? props.now : updatedAt
  return startedAt && end >= startedAt ? elapsedClock(end - startedAt) : ''
})
const detail = computed(() => {
  const { activeTool, description, toolCount } = props.member
  const action = props.team && activeTool ? t('studio.chat.swarm.stage.' + activeTool) : activeTool
  return (
    [action || description, toolCount ? t('studio.chat.subagentCalls', { count: toolCount }) : '']
      .filter(Boolean)
      .join(' · ') || role.value
  )
})
</script>

<template>
  <button
    class="agent-node"
    type="button"
    :class="[member.status, { lead, selected }]"
    :title="[t('studio.chat.swarm.detail', { name: member.label }), detail].join(' · ')"
    :aria-label="[role, member.label, status, detail, elapsed].filter(Boolean).join(' · ')"
    :aria-current="selected || undefined"
  >
    <span class="avatar">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <template v-if="lead">
          <path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" />
        </template>
        <template v-else>
          <rect x="4" y="7" width="16" height="13" rx="4" />
          <path d="M12 3v4M9 12v2m6-2v2M2 12v3m20-3v3" />
        </template>
      </svg>
    </span>
    <span class="identity">
      <strong dir="auto">{{ member.label }}</strong>
      <span dir="auto">{{ detail }}</span>
    </span>
    <span class="state">
      <span><i />{{ status }}</span>
      <time v-if="elapsed">{{ elapsed }}</time>
    </span>
  </button>
</template>

<style scoped>
.agent-node {
  --state: var(--text-muted);
  --icon: var(--text-muted);
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--bg-panel);
  text-align: left;
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
.lead {
  --icon: var(--accent-fg);
}
.running {
  --state: var(--accent-fg);
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
}
.completed {
  --state: var(--success);
}
.error {
  --state: var(--danger);
}
.stopped {
  --state: var(--warning);
}
.agent-node:hover,
.selected {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 8%, var(--bg-panel));
}
.avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 29px;
  height: 29px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--icon) 12%, transparent);
  color: var(--icon);
}
.avatar svg {
  width: 18px;
}
.identity,
.state {
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 15px;
  white-space: nowrap;
}
.identity {
  min-width: 0;
  flex: 1;
}
.identity > * {
  overflow: hidden;
  text-overflow: ellipsis;
}
strong {
  font-size: 12px;
  color: var(--text);
  font-weight: 600;
}
.state {
  align-items: flex-end;
  font-variant-numeric: tabular-nums;
}
.state span {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--state);
}
i {
  width: 6px;
  height: 6px;
  background: currentColor;
  border-radius: 50%;
}
@media (prefers-reduced-motion: no-preference) {
  .running i {
    animation: heartbeat 1.6s ease-out infinite;
  }
  @keyframes heartbeat {
    from {
      box-shadow: 0 0 0 0 var(--accent-45);
    }
    to {
      box-shadow: 0 0 0 5px transparent;
    }
  }
}
</style>
