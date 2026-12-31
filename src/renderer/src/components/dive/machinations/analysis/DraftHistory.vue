<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { DraftConfig } from '@shared/gameAssets/draft/types'
import type { DraftTrace } from '@shared/gameAssets/draft/kernel'
import { draftText, effectText, type DraftText } from '@renderer/i18n/locales/draft'
import { draftPresentation } from './adapters/draft'
import { fmt } from '../simulation/editor'

const props = defineProps<{ draft: DraftConfig; trace: DraftTrace; lang: Lang }>()
const emit = defineEmits<{ rewind: [index: number] }>()
const t = (key: DraftText) => draftText(key, props.lang)
const effects = (values: Record<string, number>) =>
  effectText(values, props.lang, draftPresentation(props.draft.mode))
const cards = computed(() => new Map(props.draft.cards.map((c) => [c.id, c])))
const names = (ids: string[]) => ids.map((id) => cards.value.get(id)?.name ?? id).join(' · ')
const steps = computed(() => props.trace.steps)
const index = ref(0),
  metric = ref('selected')
const path = ref<HTMLElement>()
const selected = computed(() => steps.value[index.value])
const keys = computed(() => Object.keys(steps.value.at(-1)?.effects ?? {}))
if (keys.value.length) metric.value = 'effect:' + keys.value[0]
watch(
  steps,
  (rows) => {
    index.value = Math.max(0, rows.length - 1)
    void nextTick(() => {
      if (path.value) path.value.scrollTop = path.value.scrollHeight
    })
    if (metric.value.startsWith('effect:') && !keys.value.includes(metric.value.slice(7)))
      metric.value = 'selected'
  },
  { immediate: true }
)
const chart = computed(() => {
  const cumulative = [0]
  for (const step of steps.value) cumulative.push(cumulative.at(-1)! + step.selected.length)
  const k = metric.value
  const key = k.slice(7)
  const values =
    k === 'selected'
      ? cumulative
      : [
          k === 'left' ? props.draft.budget : 0,
          ...steps.value.map((step) =>
            k === 'left' ? step.remaining : k === 'spent' ? step.spent : (step.effects[key] ?? 0)
          )
        ]
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values)
  const x = (i: number) => (100 * i) / steps.value.length
  const y = (v: number) => 94 - (88 * (v - min)) / (max - min || 1)
  const p = index.value + 1
  const value = values[p] ?? 0
  return {
    value: k.startsWith('effect:') ? effects({ [key]: value }) : fmt(value),
    count: cumulative[p],
    points: values.map((v, i) => x(i) + ',' + y(v)).join(' '),
    x: x(p),
    y: y(value),
    zero: y(0)
  }
})
</script>
<template>
  <section class="ga-stack draft-history" data-draft-history>
    <p v-if="!selected" class="sim-note">{{ t('noRoute') }}</p>
    <template v-else>
      <div class="ga-row">
        <strong>{{ t('route') }}</strong>
        <select v-model="metric" :aria-label="t('effects')" data-draft-metric>
          <option v-for="key in ['selected', 'spent', 'left'] as const" :key="key" :value="key">
            {{ t(key) }}
          </option>
          <option v-for="key in keys" :key="key" :value="'effect:' + key">
            {{ t('effects') }} · {{ key }}
          </option>
        </select>
        <b class="sim-value">{{ chart.value }}</b>
      </div>
      <div class="curve">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path :d="'M0 ' + chart.zero + 'H100'" stroke="var(--border)" />
          <polyline
            :points="chart.points"
            stroke="var(--sim-accent)"
            stroke-width="2.5"
            fill="none"
          />
          <path :d="'M' + chart.x + ' 0V100'" stroke="var(--sim-dim)" stroke-dasharray="3 3" />
        </svg>
        <i :style="{ left: chart.x + '%', top: chart.y + '%' }" />
      </div>
      <div class="ga-row">
        <small>{{ t('baseline') }}</small
        ><span class="ga-fill" />
        <small>{{ t('round') }} {{ steps.at(-1)!.index + 1 }}</small>
      </div>
      <div class="detail">
        <nav ref="path" :aria-label="t('route')">
          <button
            v-for="(row, i) in steps"
            :key="row.index"
            :class="{ active: i === index }"
            :aria-pressed="i === index"
            :data-draft-history-step="i"
            @click="index = i"
          >
            <b>{{ row.index + 1 }}</b>
            <span>{{ names(row.selected) || t('omitted') }}</span>
            <small v-if="row.refresh">↻ {{ row.refresh }}</small>
          </button>
        </nav>
        <div class="ga-stack">
          <div class="ga-row">
            <strong>{{ t('round') }} {{ selected.index + 1 }}</strong>
            <span v-if="selected.level != null">{{ t('level') }} {{ selected.level }}</span>
            <small>{{ t('group') }} {{ selected.group }}</small>
            <span class="ga-fill" />
            <button data-draft-rewind @click="emit('rewind', index)">{{ t('replay') }}</button>
          </div>
          <div class="ga-row">
            <span
              >{{ t('selected') }} <b>{{ chart.count }}</b></span
            >
            <span
              >{{ t('spent') }} <b>{{ fmt(selected.spent) }}</b></span
            >
            <span
              >{{ t('left') }} <b>{{ fmt(selected.remaining) }}</b></span
            >
          </div>
          <div>
            <small class="sim-note">{{ t('effects') }}</small>
            <p>{{ effects(selected.effects) || t('none') }}</p>
          </div>
          <div>
            <small class="sim-note">{{ t('offered') }}</small>
            <div class="ga-row">
              <span
                v-for="id in selected.offer"
                :key="id"
                :class="{ 'ga-tag': selected.selected.includes(id) }"
              >
                {{ selected.selected.includes(id) ? '✓ ' : '' }}{{ cards.get(id)?.name ?? id }}
              </span>
              <span v-if="!selected.selected.length">{{ t('omitted') }}</span>
            </div>
          </div>
          <div v-if="selected.history.length">
            <small class="sim-note">{{ t('earlier') }}</small>
            <p v-for="(row, i) in selected.history" :key="i">
              {{ i + 1 }} · {{ names(row) || '—' }}
            </p>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>
<style scoped>
.draft-history {
  container: history / inline-size;
  min-width: 0;
  overflow-wrap: anywhere;
}
.draft-history .ga-row select {
  width: auto;
  max-width: 100%;
}
.draft-history .curve {
  position: relative;
  margin: 0 6px;
  height: 92px;
  background: var(--sim-tint);
}
.curve svg {
  display: block;
  width: 100%;
  height: 100%;
}
.curve path,
.curve polyline {
  vector-effect: non-scaling-stroke;
}
.curve i {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--sim-accent);
}
.detail {
  display: grid;
  grid-template-columns: minmax(140px, 32%) minmax(0, 1fr);
  gap: 16px;
}
.draft-history nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 288px;
  overflow: auto;
}
.draft-history nav button {
  display: flex;
  align-items: center;
  gap: 7px;
  text-align: left;
  white-space: normal;
  flex: none;
}
.draft-history nav button span {
  flex: 1;
}
.draft-history nav b {
  color: var(--sim-accent);
}
@container history (max-width:520px) {
  .detail {
    grid-template-columns: minmax(0, 1fr);
  }
  .draft-history nav {
    max-height: 146px;
  }
}
</style>
