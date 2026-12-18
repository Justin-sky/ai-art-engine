<script setup lang="ts">
import { computed, ref } from 'vue'
import { useStudioI18n } from '../composables/useStudioI18n'
import { runDuration, type RunActivity } from '../features/chat/runActivity'
import { useLiveTool, type ToolPreview } from '../features/chat/liveTool'
import { describeToolAction } from '../features/chat/toolAction'
import ChatRunLog from './ChatRunLog.vue'

const props = defineProps<{ activity: RunActivity; waiting: boolean; preview?: ToolPreview }>()
const { t, locale } = useStudioI18n()
const logOpen = ref(false)
const live = computed(() => props.activity.state === 'running')
const tool = useLiveTool(
  () => (live.value && !props.waiting ? props.activity.tools : []),
  () => props.preview
)
const action = computed(() => {
  const current = tool.value
  if (!current) return
  return describeToolAction(current, /^en/i.test(locale.value), current === props.preview)
})
const summary = computed(() => {
  const { state, elapsedMs } = props.activity
  const duration =
    elapsedMs === undefined ? '' : t('studio.chat.runElapsed', runDuration(elapsedMs))
  if (state === 'success') return duration || t('studio.chat.toolDone')
  const result = t(state === 'stopped' ? 'studio.chat.runStopped' : 'studio.chat.toolFailed')
  return [result, duration].filter(Boolean).join(' · ')
})
</script>

<template>
  <div class="run-status" :class="activity.state">
    <div class="run-label" role="status" aria-atomic="true">
      <template v-if="live">
        <span class="pulse" :class="{ waiting }" aria-hidden="true" />
        <span v-if="waiting">{{ t('studio.chat.sessionWaitingActionHint') }}</span>
        <span v-else-if="action" class="run-action" :title="action.title">{{ action.label }}</span>
        <span v-else>{{ t('studio.chat.runThinking') }}</span>
      </template>
      <span v-else class="summary">{{ summary }}</span>
    </div>
    <span class="rule" aria-hidden="true" />
    <button
      v-if="activity.tools.length"
      type="button"
      class="run-log-trigger"
      :title="t('studio.chat.runLog')"
      :aria-label="t('studio.chat.runLog')"
      aria-haspopup="dialog"
      @click="logOpen = true"
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M3 4v4h4M3.3 7.5a7 7 0 1 1 .4 5.8M10 6.5v4l2.6 1.5" />
      </svg>
    </button>
    <ChatRunLog v-if="logOpen" :tools="activity.tools" @close="logOpen = false" />
  </div>
</template>

<style scoped>
.run-status,
.run-label {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 8px;
}
.run-status {
  flex: 0 0 24px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 18px;
  padding-inline: 2px;
  font-variant-numeric: tabular-nums;
}
.run-label {
  white-space: nowrap;
  overflow: hidden;
}
.run-action,
.summary {
  overflow: hidden;
  text-overflow: ellipsis;
}
.run-action {
  color: var(--text);
}
.error .summary {
  color: var(--danger);
}
.pulse {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
  animation: breathe 1.4s ease-in-out infinite;
}
.waiting {
  animation: none;
  color: var(--warning);
}
@keyframes breathe {
  50% {
    opacity: 0.35;
    transform: scale(0.8);
  }
}
@media (prefers-reduced-motion: reduce) {
  .pulse {
    animation: none;
  }
}
.rule {
  flex: 1 0 8px;
  height: 1px;
  background: var(--border);
}
.running .rule {
  background: transparent;
}
.run-log-trigger {
  flex: 0 0 24px;
  height: 24px;
  display: grid;
  place-items: center;
  padding: 0;
  border: none;
  border-radius: 6px;
  color: inherit;
  background: transparent;
  cursor: pointer;
}
.run-log-trigger:hover,
.run-log-trigger:focus-visible {
  color: var(--text);
  background: var(--bg-elevated);
}
</style>
