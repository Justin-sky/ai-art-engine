<script setup lang="ts">
import { computed } from 'vue'
import type { RsiConfig, RsiProgress } from '@shared/rsi'
import { useStudioI18n } from '../composables/useStudioI18n'
import { elapsedClock, rsiCost, unlimited } from '../features/chat/rsi'
const props = defineProps<{ progress: RsiProgress; config?: RsiConfig; summary?: string }>()
const { t } = useStudioI18n()
const tr = (key: string) => t('studio.chat.rsi.' + key)
const cap = (n?: number) => (unlimited(n) ? tr('unlimited') : n?.toLocaleString())
const history = computed(() => [...props.progress.history].reverse())
</script>
<template>
  <section>
    <div class="stage">
      <strong>{{ tr('stages.' + progress.stage) }}</strong>
      <strong>{{ tr('score') }} {{ progress.score }} / 100</strong>
    </div>
    <progress :value="progress.score" max="100" :aria-label="tr('score')"></progress>
    <p v-if="progress.retry" class="muted">
      {{ t('studio.chat.runRetry', { limit: progress.retry.maxTokens }) }}
    </p>
    <p class="muted">{{ tr('threshold') }}</p>
    <dl>
      <div>
        <dt>{{ tr('round') }}</dt>
        <dd>
          {{ progress.round }}<template v-if="config"> / {{ cap(config.maxRounds) }}</template>
        </dd>
      </div>
      <div>
        <dt>{{ tr('stalls') }}</dt>
        <dd>
          {{ progress.stalls }}<template v-if="config"> / {{ cap(config.maxStalls) }}</template>
        </dd>
      </div>
      <div>
        <dt>{{ tr('elapsed') }}</dt>
        <dd>
          {{ elapsedClock(progress.elapsedMs)
          }}<template v-if="config">
            / {{ unlimited(config.minutes) ? tr('unlimited') : config.minutes + ':00' }}</template
          >
        </dd>
      </div>
      <div>
        <dt>Tokens</dt>
        <dd>
          {{ progress.tokens.toLocaleString()
          }}<template v-if="config"> / {{ cap(config.maxTokens) }}</template>
        </dd>
      </div>
      <div>
        <dt>{{ tr('cost') }}</dt>
        <dd>
          {{ progress.usd === undefined ? tr('unpriced') : rsiCost(progress.usd)
          }}<template v-if="config">
            /
            {{
              config.maxUsd && config.maxUsd > 0 ? rsiCost(config.maxUsd) : tr('unlimited')
            }}</template
          >
        </dd>
      </div>
    </dl>
    <p v-if="summary" class="summary">{{ summary }}</p>
    <p v-if="config?.criteria">
      <strong>{{ tr('criteria') }}</strong> · {{ config.criteria }}
    </p>
    <details v-if="progress.files.length">
      <summary>{{ tr('files') }} · {{ progress.files.length }}</summary>
      <div v-for="file in progress.files" :key="file" class="file">{{ file }}</div>
    </details>
    <h3>{{ tr('history') }}</h3>
    <p v-if="!history.length" class="muted">{{ tr('pending') }}</p>
    <article v-for="(row, i) in history" :key="i">
      <div class="row">
        <strong>{{
          row.round ? t('studio.chat.goalRound', { round: row.round }) : tr('stages.baseline')
        }}</strong>
        <span>{{ row.score }} / 100</span>
        <span v-if="row.round" class="result" :class="{ accepted: row.accepted }">{{
          tr(row.accepted ? 'accepted' : 'rejected')
        }}</span>
      </div>
      <p>{{ row.reason }}</p>
    </article>
    <p v-if="progress.learned">{{ tr('learned') }}</p>
    <p v-if="progress.evolution">
      <strong>{{ tr('evolve') }}</strong> ·
      {{ t('studio.chat.rsi.evaluation', progress.evolution) }} ·
      {{ tr(progress.evolution.accepted ? 'accepted' : 'rejected') }}
    </p>
  </section>
</template>
<style scoped>
section {
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.stage,
.row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.stage,
.result {
  color: var(--accent-fg);
}
.stage {
  justify-content: space-between;
}
progress {
  display: block;
  width: 100%;
  margin: 10px 0;
  height: 6px;
  accent-color: var(--accent);
  border: none;
}
progress::-webkit-progress-bar {
  background: var(--border);
  border-radius: 4px;
}
progress::-webkit-progress-value {
  background: var(--accent);
  border-radius: 4px;
}
dl {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 14px;
  padding: 12px;
  background: var(--bg);
  border-radius: 8px;
}
dt,
.muted,
.result {
  color: var(--text-muted);
  font-size: 12px;
}
dd {
  margin: 3px 0 0;
}
p {
  margin: 5px 0 10px;
  white-space: pre-wrap;
}
summary {
  cursor: pointer;
}
.file {
  font-family: var(--mono);
  font-size: 12px;
  margin-top: 6px;
}
h3 {
  margin: 16px 0 6px;
  font-size: 13px;
}
article {
  padding-top: 9px;
  border-top: 1px solid var(--border);
}
.result {
  margin-left: auto;
}
.result.accepted {
  color: var(--success);
}
</style>
