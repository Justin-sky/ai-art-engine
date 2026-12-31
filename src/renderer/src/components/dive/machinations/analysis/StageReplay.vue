<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import { canPick } from '@shared/gameAssets/draft/kernel'
import type { DraftConfig, DraftMove } from '@shared/gameAssets/draft/types'
import type { StageReplay } from '@shared/gameAssets/levels/stage'
import type { Values } from '@shared/gameAssets/simulation/numeric'
import { draftText, type DraftText } from '@renderer/i18n/locales/draft'
import { stageText, type StageText } from '@renderer/i18n/locales/levelStage'

const props = defineProps<{ lang: Lang; draft?: DraftConfig; replay: StageReplay; busy: boolean }>()
const emit = defineEmits<{ choose: [moves: DraftMove[], refresh: number] }>()
const t = (k: StageText) => stageText(k, props.lang)
const d = (k: DraftText) => draftText(k, props.lang)
const parts = ['before', 'after'] as const
const cards = computed(() => new Map(props.draft?.cards.map((c) => [c.id, c])))
const name = (id: string) => cards.value.get(id)?.name ?? id
const fmt = (v?: Values) =>
  Object.entries(v ?? {})
    .map(([k, n]) => k + ' ' + Number(n.toFixed(4)))
    .join(' · ') || '—'
const trace = computed(() => props.replay.draft)
const pending = computed(() => trace.value?.current)
const choices = computed(() =>
  pending.value ? [...trace.value!.steps, pending.value] : (trace.value?.steps ?? [])
)
const selection = ref<string[]>([])
const moves = computed(
  () =>
    trace.value?.steps.map(({ selected, refresh, random }) => ({ selected, refresh, random })) ?? []
)
function toggle(id: string) {
  selection.value = selection.value.includes(id)
    ? selection.value.filter((v) => v !== id)
    : [...selection.value, id]
}
function choose(selected: string[]) {
  emit('choose', [...moves.value, { selected, refresh: pending.value!.refresh }], 0)
}
function rewind(i: number) {
  emit('choose', moves.value.slice(0, i), moves.value[i]!.refresh)
}
watch(
  () => props.replay,
  () => {
    selection.value = []
  }
)
</script>
<template>
  <div class="ga-stack timeline" :data-stage-status="replay.status">
    <div class="ga-row">
      <span class="ga-tag">{{ t(replay.status) }}</span>
      <b>{{ d('seed') }} {{ replay.seed }}</b>
      <span v-if="trace"
        >{{ t('picks') }} {{ trace.selected.length }} · {{ t('cost') }} {{ trace.spent }} ·
        {{ d('left') }} {{ trace.remaining }}</span
      >
      <button
        v-if="replay.policy === 'manual' && moves.length"
        :disabled="busy"
        data-stage-undo
        @click="rewind(moves.length - 1)"
      >
        {{ t('undo') }}
      </button>
    </div>
    <section v-if="pending && draft && trace" class="manual ga-stack" data-stage-choice>
      <div class="ga-row">
        <b
          >{{ pending.source }} · {{ pending.offer.length }} {{ d('of') }} {{ pending.required }}</b
        >
        <small>{{ pending.offer.length ? t('caution') : d('emptyOffer') }}</small>
      </div>
      <div class="options" v-if="pending.offer.length">
        <button
          v-for="id in pending.offer"
          :key="id"
          :data-stage-card="id"
          :class="{ active: selection.includes(id) }"
          :aria-pressed="selection.includes(id)"
          :disabled="busy || (!selection.includes(id) && !canPick(draft, trace, selection, id))"
          @click="toggle(id)"
        >
          <b>{{ name(id) }}</b
          ><small>{{ fmt(cards.get(id)?.effects) }}</small>
        </button>
      </div>
      <div class="ga-row">
        <button
          class="sim-primary"
          data-stage-confirm
          :disabled="busy || !pending.required || selection.length !== pending.required"
          @click="choose(selection)"
        >
          {{ t('confirm') }} {{ selection.length }} / {{ pending.required }}
        </button>
        <button
          data-stage-reroll
          :disabled="busy || !pending.canRefresh"
          @click="emit('choose', moves, pending.refresh + 1)"
        >
          {{ d('reroll') }}
        </button>
        <button data-stage-skip :disabled="busy" @click="choose([])">{{ d('skip') }}</button>
      </div>
    </section>
    <div
      v-for="(frame, i) in replay.frames"
      :key="frame.id"
      class="frame"
      :data-stage-frame="frame.id"
    >
      <div class="ga-row">
        <b class="step-number">{{ i + 1 }}</b>
        <strong>{{ frame.name ?? frame.id }}</strong>
        <small>{{ frame.process }}</small>
        <span class="ga-fill" />
        <span :class="frame.status === 'clear' ? 'passed' : 'warning'">{{
          t(frame.status === 'clear' ? 'pass' : frame.status)
        }}</span>
      </div>
      <template v-for="phase in parts" :key="phase">
        <div v-if="phase === 'after' && frame.outputs" class="numbers" data-stage-result>
          <small>{{ t('inputs') }}</small
          ><span>{{ fmt(frame.inputs) }}</span> <small>{{ t('outputs') }}</small
          ><span>{{ fmt(frame.outputs) }} · {{ t('iterations') }} {{ frame.iterations }}</span>
          <template v-if="frame.carried"
            ><small>{{ t('carry') }}</small
            ><b>{{ fmt(frame.carried) }}</b></template
          >
        </div>
        <p
          v-for="(m, k) in frame.missed?.filter((entry) => entry.phase === phase)"
          :key="'missed' + k"
          :data-stage-missed="m.source"
        >
          {{ t(phase) }} · {{ m.source }} · {{ t('missed') }} <code>{{ m.when }}</code>
        </p>
        <article
          v-for="n in frame[phase]"
          :key="n"
          class="reward"
          :data-stage-draw="choices[n]!.source"
        >
          <div class="ga-row">
            <span class="ga-tag">{{ t(phase) }} · {{ choices[n]!.source }}</span>
            <small
              >{{ choices[n]!.group }} · {{ choices[n]!.offer.length }} {{ d('of') }}
              {{ choices[n]!.required }}</small
            >
            <b>{{
              choices[n]!.selected.map(name).join(' + ') ||
              (choices[n] === pending ? t('pending') : d('omitted'))
            }}</b>
            <span class="ga-fill" />
            <button
              v-if="choices[n] !== pending"
              :disabled="busy"
              :data-stage-retry="n"
              @click="rewind(n)"
            >
              {{ d('replay') }}
            </button>
          </div>
          <details>
            <summary>
              {{ d('offered') }} · {{ choices[n]!.offer.map(name).join(' / ') || '—' }}
            </summary>
            <p v-for="(ids, r) in choices[n]!.history" :key="r">
              {{ t('refreshHistory') }} {{ r + 1 }} · {{ ids.map(name).join(' / ') }}
            </p>
            <p>
              {{ t('rerolls') }} {{ choices[n]!.refresh }} · {{ d('left') }}
              {{ choices[n]!.remaining }}
            </p>
            <p>{{ d('effects') }} · {{ fmt(choices[n]!.effects) }}</p>
            <p v-if="choices[n]!.filtered.length">
              {{ t('filtered') }} ·
              {{
                choices[n]!.filtered.map(
                  (f) => name(f.id) + ' (' + d(f.reason === 'weight' ? 'zero' : f.reason) + ')'
                ).join(' / ')
              }}
            </p>
          </details>
        </article>
      </template>
    </div>
  </div>
</template>
<style scoped>
.timeline {
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(140px, 100%), 1fr));
  gap: 8px;
}
.options button {
  display: flex;
  flex-direction: column;
  align-items: start;
  gap: 6px;
  white-space: normal;
  text-align: start;
  padding: 12px;
}
.frame {
  border-inline-start: 2px solid var(--border);
  padding: 2px 0 4px 12px;
}
.step-number {
  min-width: 22px;
  text-align: center;
  border-radius: 50%;
  background: var(--sim-tint);
  color: var(--sim-accent);
  line-height: 22px;
}
.numbers {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 5px 12px;
  margin: 10px 0;
  line-height: 1.55;
}
.reward,
.manual {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  margin-top: 9px;
}
.reward details {
  margin-top: 7px;
  line-height: 1.65;
}
.manual {
  background: var(--sim-tint);
}
.passed,
.numbers b {
  color: var(--sim-accent);
}
</style>
