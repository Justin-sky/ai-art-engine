<script setup lang="ts">
import { computed, ref } from 'vue'
import { sanitizeToolCardText } from '@shared/piToolCard'
import { useStudioI18n } from '../composables/useStudioI18n'
import type { RunStage } from '../features/chat/runActivity'
import { describeStageAction } from '../features/chat/toolAction'
import { describeToolCall } from '../features/chat/toolOutput'
import ChatRunLog from './ChatRunLog.vue'

const props = defineProps<{ stage: RunStage }>()
const emit = defineEmits<{ preview: [path: string] }>()
const { t, locale } = useStudioI18n()
const open = ref(false)
const selected = ref<number>()
const icons = {
  edit: 'M3 17l1-4 10-10a2.1 2.1 0 0 1 3 3L7 16l-4 1Zm9-12 3 3',
  read: 'M5 2.5h6l4 4V17H5zM11 3v4h4M8 10h4M8 13h4',
  search: 'M14 8.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0ZM13 13l4 4',
  shell: 'M4 3h12q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM6 7l3 3-3 3m5 0h3'
}
const steps = computed(() =>
  props.stage.tools.map((tool) => {
    const action = describeStageAction(tool, /^en/i.test(locale.value))
    return {
      ...action,
      kind: action.kind === 'write' ? 'edit' : action.kind,
      failed: tool.state === 'error',
      termination: tool.shellTermination,
      diff:
        open.value && tool.state === 'done' && action.kind === 'edit'
          ? describeToolCall({ name: tool.name, args: tool.args }).diff
          : undefined
    }
  })
)
const failures = computed(() => steps.value.filter((step) => step.failed).length)
const failureSummary = computed(() => {
  const timeouts = steps.value.filter((step) => step.termination === 'timeout').length
  const cancelled = steps.value.filter((step) => step.termination === 'cancelled').length
  const other = failures.value - timeouts - cancelled
  return [
    timeouts && t('studio.chat.runStage.timeouts', { count: timeouts }),
    cancelled && t('studio.chat.runStage.cancelled', { count: cancelled }),
    other && t('studio.chat.runStage.failures', { count: other })
  ]
    .filter(Boolean)
    .join(' · ')
})
const heading = computed(() => {
  const title = props.stage.title?.trim()
  if (title) return sanitizeToolCardText(title)
  const first = steps.value[0]
  if (steps.value.length === 1) return first.label
  const kind = first.kind
  if (
    kind &&
    (!failures.value || kind === 'shell') &&
    steps.value.every((step) => step.kind === kind)
  )
    return t('studio.chat.runStage.' + kind, { count: steps.value.length })
  return first.label + ' · ' + t('studio.chat.runStage.actions', { count: steps.value.length })
})
</script>

<template>
  <div class="run-stage">
    <button
      type="button"
      class="stage-line"
      :aria-expanded="open"
      :title="heading"
      @click="open = !open"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path :d="icons[steps[0].kind ?? 'shell']" />
      </svg>
      <span class="label">{{ heading }}</span>
      <span v-if="failures && (stage.title || steps.length > 1)" class="failed">
        {{ failureSummary }}
      </span>
      <svg class="chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m7 5 5 5-5 5" /></svg>
    </button>
    <ol v-if="open" class="step-list">
      <li v-for="(step, i) in steps" :key="i">
        <button
          type="button"
          class="stage-line"
          :class="{ failed: step.failed }"
          :title="step.title"
          @click="step.path ? emit('preview', step.path) : (selected = i)"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path :d="icons[step.kind ?? 'shell']" />
          </svg>
          <span class="label" :class="{ file: step.path }">{{ step.label }}</span>
          <template v-if="step.diff">
            <span class="added">+{{ step.diff.additions }}</span>
            <span class="removed">−{{ step.diff.deletions }}</span>
          </template>
        </button>
      </li>
    </ol>
    <ChatRunLog
      v-if="selected !== undefined && stage.tools[selected]"
      :tools="[stage.tools[selected]]"
      @close="selected = undefined"
    />
  </div>
</template>

<style scoped>
.run-stage {
  min-width: 0;
  color: var(--text-muted);
  font-size: 13px;
}
.stage-line {
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  gap: 7px;
  line-height: 22px;
  background: transparent;
  border: none;
  border-radius: 4px;
  padding: 0 2px;
  cursor: pointer;
  color: inherit;
  font: inherit;
  text-align: left;
  min-height: 22px;
}
.stage-line:hover,
.stage-line:focus-visible {
  color: var(--text);
}
.stage-line:focus-visible {
  outline: 1px solid var(--accent);
}
.stage-line svg {
  width: 15px;
  height: 15px;
  flex: none;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.45;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.stage-line .chevron {
  width: 13px;
  margin-left: -4px;
}
[aria-expanded='true'] .chevron {
  transform: rotate(90deg);
}
.label {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.step-list {
  list-style: none;
  margin: 7px 0 0 9px;
  padding: 0 0 0 14px;
  border-left: 1px solid var(--border);
  font-size: 12px;
}
.step-list li + li {
  margin-top: 5px;
}
.file {
  text-decoration: underline dotted;
  text-underline-offset: 3px;
}
.stage-line:hover .file {
  color: var(--accent);
}
.added,
.failed,
.removed {
  flex: none;
  font-variant-numeric: tabular-nums;
}
.added {
  color: var(--success);
}
.failed,
.removed {
  color: var(--danger);
}
</style>
