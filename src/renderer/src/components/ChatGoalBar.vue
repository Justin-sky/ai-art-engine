<script setup lang="ts">
import { computed } from 'vue'
import type { HarnessGoalView } from '@shared/ipc'
import { useStudioI18n } from '../composables/useStudioI18n'
import { pausedRsiBudget, rsiCost } from '../features/chat/rsi'

const props = defineProps<{ goal: HarnessGoalView; running: boolean }>()
const emit = defineEmits<{
  control: [action: 'pause' | 'resume' | 'end' | 'complete']
  details: []
  dismiss: []
}>()
const { t } = useStudioI18n()
const mode = computed(() =>
  t(
    props.goal.rsi
      ? 'studio.chat.rsi.title'
      : props.goal.persistent
        ? 'studio.chat.persistentMode'
        : 'studio.chat.goalTitle'
  )
)
const state = computed(() => {
  const { phase, activation } = props.goal
  if (phase === 'completed' || phase === 'complete') return 'Completed'
  if (phase === 'ended') return 'Ended'
  if (phase === 'blocked') return 'Blocked'
  if (phase === 'paused' || activation === 'paused' || activation === 'disarmed') return 'Paused'
  return props.running ? 'Active' : 'Waiting'
})
const finished = computed(() => state.value === 'Completed' || state.value === 'Ended')
const resumable = computed(() => state.value !== 'Active' && !finished.value)
const budget = computed(() => pausedRsiBudget(props.goal))
const roundLabel = computed(() => {
  const goal = props.goal
  const round = goal.rsi?.round ?? (goal.round || goal.roundsStarted || goal.roundsSinceUser)
  if (!round) return ''
  const max = goal.resumeOptions?.rsi?.maxRounds || goal.maxRounds || goal.maxGoalRounds
  if (max === -1)
    return t('studio.chat.goalRound', { round }) + ' · ' + t('studio.chat.rsi.unlimited')
  return max ? t('studio.chat.goalRoundMax', { round, max }) : t('studio.chat.goalRound', { round })
})
const objective = computed(() => props.goal.objective || props.goal.title)
const reason = computed(() => {
  if (state.value !== 'Paused' && state.value !== 'Blocked') return ''
  if (budget.value) return t('studio.chat.rsi.budgetReasons.' + budget.value.limit.kind)
  const goal = props.goal
  const message = goal.blockedReason?.message || goal.endedReason || goal.summary
  return message === objective.value ? '' : message
})
const toggleLabel = computed(() =>
  t(
    budget.value
      ? 'studio.chat.rsi.extendBudget'
      : resumable.value
        ? 'studio.chat.goalResume'
        : 'studio.chat.goalPause'
  )
)
const endLabel = computed(() =>
  t(props.goal.persistent ? 'studio.chat.goalEnd' : 'studio.chat.goalComplete')
)
</script>

<template>
  <section class="goal-bar" :class="state" :aria-label="mode">
    <div class="goal-row">
      <div class="goal-status" role="status" :title="mode">
        <svg v-if="goal.persistent" viewBox="0 0 20 16" aria-hidden="true">
          <path d="M10 8C8 5 7 4 5 4a4 4 0 0 0 0 8c4 0 6-8 10-8a4 4 0 0 1 0 8c-2 0-3-1-5-4Z" />
        </svg>
        <svg v-else viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6" />
          <circle cx="8" cy="8" r="2.5" />
        </svg>
        <span class="mode" :class="{ rsi: goal.rsi }">{{ goal.rsi ? 'RSI' : mode }}</span>
        <span>{{ t(`studio.chat.goalPhase${state}`) }}</span>
        <span v-if="roundLabel" class="round" :title="roundLabel">{{ roundLabel }}</span>
      </div>
      <button
        v-if="finished"
        type="button"
        :title="t('studio.chat.goalDismiss')"
        :aria-label="t('studio.chat.goalDismiss')"
        @click="emit('dismiss')"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" /></svg>
      </button>
      <template v-else>
        <button
          type="button"
          :class="{ resume: resumable, 'extend-budget': budget }"
          :title="toggleLabel"
          :aria-label="toggleLabel"
          @click="emit('control', resumable ? 'resume' : 'pause')"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path v-if="resumable" d="M5 3.5 12 8l-7 4.5Z" />
            <path v-else d="M5.5 3.5v9m5-9v9" />
          </svg>
          <span>{{ toggleLabel }}</span>
        </button>
        <button
          type="button"
          :title="endLabel"
          :aria-label="endLabel"
          @click="emit('control', goal.persistent ? 'end' : 'complete')"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect v-if="goal.persistent" x="4" y="4" width="8" height="8" rx="1.5" />
            <path v-else d="m3 8 3 3 7-7" />
          </svg>
          <span>{{ endLabel }}</span>
        </button>
      </template>
    </div>
    <button
      type="button"
      v-if="goal.rsi"
      class="rsi-summary"
      @click="emit('details')"
      :aria-label="t('studio.chat.rsi.progress')"
    >
      <span class="stage">{{ t('studio.chat.rsi.stages.' + goal.rsi.stage) }}</span>
      <strong>{{ goal.rsi.score }}/100</strong>
      <span class="tokens">{{ goal.rsi.tokens.toLocaleString() }} tokens</span>
      <span v-if="goal.rsi.usd !== undefined">≈{{ rsiCost(goal.rsi.usd) }}</span>
      <span class="details">{{ t('studio.chat.rsi.details') }} ›</span>
    </button>
    <div v-if="objective" class="objective" :title="objective" dir="auto">{{ objective }}</div>
    <div
      v-if="state === 'Active' && goal.summary && goal.summary !== objective"
      class="progress"
      :title="goal.summary"
      dir="auto"
    >
      {{ goal.summary }}
    </div>
    <div v-if="reason" class="reason" :title="reason" dir="auto">{{ reason }}</div>
  </section>
</template>

<style scoped>
.goal-bar {
  --tone: var(--accent-fg);
  container: goal / inline-size;
  flex: none;
  min-width: 0;
  padding: 5px 10px 7px;
  border-bottom: 1px solid var(--border);
  background: color-mix(in srgb, var(--tone) 5%, var(--bg-panel));
  font-size: 12px;
  line-height: 1.45;
  color: var(--text);
}
.goal-bar.Paused,
.goal-bar.Blocked {
  --tone: color-mix(in srgb, var(--warning) 72%, var(--text));
}
.goal-bar.Completed {
  --tone: color-mix(in srgb, var(--success) 75%, var(--text));
}
.goal-bar.Ended,
.goal-bar.Waiting {
  --tone: var(--text-muted);
}
.goal-row,
.goal-status,
button {
  display: flex;
  gap: 4px;
  align-items: center;
  white-space: nowrap;
}
.goal-status {
  gap: 6px;
  margin-right: auto;
  min-width: 0;
  color: var(--tone);
  font-weight: 600;
}
.goal-status svg {
  width: 16px;
  height: 14px;
}
.mode {
  color: var(--text);
}
.rsi-summary {
  width: 100%;
  gap: 8px;
  font-variant-numeric: tabular-nums;
  padding: 0;
}
.rsi-summary .details {
  margin-left: auto;
  color: var(--accent-fg);
}
.rsi-summary .tokens {
  color: var(--text-muted);
}
.rsi-summary .stage,
.rsi-summary .tokens {
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.round,
.progress {
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
.round,
.progress,
.objective {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.reason {
  margin-top: 2px;
  color: var(--tone);
  font-size: 11px;
  overflow-wrap: anywhere;
  max-height: 3em;
  overflow: auto;
}
button {
  flex: none;
  padding: 0 6px;
  height: 24px;
  color: var(--text);
  background: transparent;
  border: 0;
  border-radius: 6px;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
button.resume {
  color: var(--accent-fg);
  background: var(--accent-12);
}
button:hover {
  background: var(--wash-12);
}
button:focus-visible {
  outline: 1px solid var(--accent);
}
svg {
  width: 13px;
  height: 13px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linejoin: round;
  stroke-linecap: round;
}
@container goal (max-width: 362px) {
  .mode:not(.rsi),
  .rsi-summary .tokens {
    display: none;
  }
}
@container goal (max-width: 268px) {
  .goal-row button:not(.extend-budget) span,
  .goal-row:has(.extend-budget) .goal-status svg,
  .goal-row .extend-budget svg {
    display: none;
  }
}
</style>
