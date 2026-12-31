<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type {
  BattlePolicy,
  BattleSample,
  BattleScore,
  DraftBattleReport
} from '@shared/gameAssets/intl/draftCampaign'
import type { DraftRun } from '@shared/gameAssets/draft/types'
import { campaignText } from '@renderer/i18n/locales/intlCampaign'
import { draftText, pct, type DraftText } from '@renderer/i18n/locales/draft'
import {
  battleStatText,
  type DraftBattleStatText
} from '@renderer/i18n/locales/intlDraftBattleStats'

const props = defineProps<{ report: DraftBattleReport; lang: Lang; run: DraftRun }>()
const emit = defineEmits<{ replay: [policy: BattlePolicy, seed: number] }>()
const t = (key: DraftBattleStatText) => battleStatText(key, props.lang)
const c = (key: keyof typeof campaignText) => campaignText[key][props.lang === 'zh' ? 0 : 1]
const d = (key: DraftText) => draftText(key, props.lang)
const label = (key: BattlePolicy) => (key === 'off' ? c(key) : d(key))
const source = (key: string) =>
  Object.hasOwn(campaignText, key) ? c(key as keyof typeof campaignText) : key
const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
const share = (n: number) => Math.max(0, Math.min(100, n * 100)) + '%'
const policy = ref<BattlePolicy>('priority')
const baseline = computed(() => props.report.rows.find((r) => r.policy === 'off'))
const active = computed(
  () => props.report.rows.find((r) => r.policy === policy.value) ?? props.report.rows[0]!
)
const means = computed(() =>
  props.report.rows.map((row) => {
    const average = (
      key:
        | 'cleared'
        | 'picks'
        | 'surprisePicks'
        | 'weapons'
        | 'spent'
        | 'casts'
        | 'target'
        | 'shots'
        | 'contacts'
        | 'hits'
        | 'bullets'
    ) => row.samples.reduce((s, r) => s + Number(r[key]), 0) / row.samples.length
    return {
      policy: row.policy,
      cleared: average('cleared'),
      picks: average('picks'),
      surprisePicks: average('surprisePicks'),
      weapons: average('weapons'),
      spent: average('spent'),
      casts: average('casts'),
      target: average('target'),
      shots: average('shots'),
      contacts: average('contacts'),
      hits: average('hits'),
      bullets: average('bullets')
    }
  })
)
const mean = computed(() => means.value.find((v) => v.policy === active.value.policy)!)
const measures = computed(() => ({
  cleared: t('passed'),
  picks: t('picks'),
  surprisePicks: t('surprisePicks'),
  weapons: t('weapon'),
  spent: d('spent'),
  casts: c('casts')
}))
const waveIndex = ref(0)
const wave = computed(() => active.value.waves[waveIndex.value]!)
const waveMean = (n: number) => (wave.value.reached ? fmt(n / wave.value.reached) : '—')
function x(i: number, count: number) {
  return count > 1 ? (100 * i) / (count - 1) : 50
}
function y(value: number) {
  return 95 - (90 * value) / props.report.samples
}
function curve(row: BattleScore) {
  const points = row.waves.map((w, i) => x(i, row.waves.length) + ',' + y(w.clear))
  return row.waves.length === 1 ? '0,' + y(row.clear) + ' 100,' + y(row.clear) : points.join(' ')
}
const line = computed(() => curve(active.value))
const baseLine = computed(() => baseline.value && curve(baseline.value))
const weapons = computed(() =>
  Object.entries(active.value.stats).sort((a, b) => b[1].damage - a[1].damage)
)
const damage = computed(() => weapons.value.reduce((n, [, s]) => n + s.damage, 0))
const fraction = (n: number) => (damage.value ? n / damage.value : 0)
const page = ref(0),
  size = 8
const filters = ['all', 'clear', 'dead', 'limit', 'gain', 'loss'] as const
const filter = ref<(typeof filters)[number]>('all')
const starts = computed(() => new Map(baseline.value?.samples.map((s) => [s.seed, s.status])))
function delta(row: BattleSample) {
  const before = starts.value.get(row.seed)
  if (!before || before === row.status) return ''
  return row.status === 'clear' ? 'gain' : before === 'clear' ? 'loss' : ''
}
const records = computed(() =>
  active.value.samples.filter(
    (row) => filter.value === 'all' || row.status === filter.value || delta(row) === filter.value
  )
)
const pages = computed(() => Math.ceil(records.value.length / size))
const visible = computed(() => records.value.slice(page.value * size, (page.value + 1) * size))
watch(filter, () => {
  page.value = 0
})
watch(
  active,
  (row) => {
    page.value = 0
    filter.value = 'all'
    // Start at the wave losing the most runs. With no losses show the final wave.
    let loss = 0
    waveIndex.value = row.waves.length - 1
    row.waves.forEach((w, i) => {
      if (w.dead + w.limit > loss) {
        loss = w.dead + w.limit
        waveIndex.value = i
      }
    })
  },
  { immediate: true }
)
</script>
<template>
  <section class="ga-stack battle-stats" data-draft-battle-results>
    <div class="ga-box">
      <div class="ga-row">
        <h3>{{ t('rate') }}</h3>
        <small class="sim-note">{{ t('trials') }} {{ report.samples }} · {{ t('ci') }}</small>
      </div>
      <div class="policies" :style="{ '--count': report.rows.length }">
        <button
          v-for="row in report.rows"
          :key="row.policy"
          :data-battle-policy="row.policy"
          :class="{ active: active.policy === row.policy }"
          :aria-pressed="active.policy === row.policy"
          @click="policy = row.policy"
        >
          <b
            >{{ label(row.policy)
            }}{{
              row.policy === 'tag' && run.tag
                ? ' · ' +
                  ([
                    'main',
                    'sub',
                    'atk',
                    'atkP',
                    'hpP',
                    'crit',
                    'critDmg',
                    'dmgRed',
                    'power'
                  ].includes(run.tag)
                    ? d(run.tag as DraftText)
                    : run.tag)
                : ''
            }}</b
          >
          <span class="ga-row"
            ><strong>{{ pct(row.rate) }}</strong
            ><small>{{ row.clear }} / {{ row.samples.length }}</small></span
          >
          <span class="interval" aria-hidden="true">
            <i :style="{ left: share(row.low), width: share(row.high - row.low) }" />
            <em :style="{ left: share(row.rate) }" />
          </span>
          <small>{{ pct(row.low) }} – {{ pct(row.high) }}</small>
          <span>{{ t('dead') }} {{ row.dead }} · {{ t('limit') }} {{ row.limit }}</span>
          <small v-if="row.policy === 'off'">{{ d('baseline') }}</small>
          <span v-else class="paired"
            ><span>+{{ row.gained }}</span
            ><span>−{{ row.lost }}</span></span
          >
        </button>
      </div>
      <small class="sim-note">{{ t('paired') }}</small>
      <table class="averages">
        <thead>
          <tr>
            <th>{{ t('averages') }}</th>
            <th v-for="v in means" :key="v.policy" :class="{ chosen: v.policy === active.policy }">
              {{ label(v.policy) }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(name, key) in measures" :key="key">
            <td>{{ name }}</td>
            <td v-for="v in means" :key="v.policy" :class="{ chosen: v.policy === active.policy }">
              {{ fmt(v[key]) }}
            </td>
          </tr>
          <tr v-if="run.target">
            <td>{{ d('targetRate') }} · {{ run.target }}</td>
            <td v-for="v in means" :key="v.policy" :class="{ chosen: v.policy === active.policy }">
              {{ pct(v.target) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="split">
      <section v-if="wave" class="ga-box">
        <div class="ga-row">
          <strong>{{ t('survive') }}</strong
          ><span class="ga-fill" />
          <b class="sim-value">{{ pct(wave.clear / report.samples) }}</b>
        </div>
        <div class="ga-row legend">
          <span>{{ label(active.policy) }}</span>
          <span v-if="active.policy !== 'off' && baseline" class="base">{{ label('off') }}</span>
        </div>
        <div class="chart">
          <div class="axis"><small>100%</small><small>50%</small><small>0%</small></div>
          <div class="plot">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 5H100M0 50H100M0 95H100" stroke="var(--border)" />
              <polygon :points="'0,95 ' + line + ' 100,95'" fill="var(--sim-tint)" />
              <polyline :points="line" stroke="var(--sim-accent)" stroke-width="2.5" fill="none" />
              <polyline
                v-if="baseLine && active.policy !== 'off'"
                :points="baseLine"
                stroke="var(--sim-dim)"
                stroke-width="1.5"
                stroke-dasharray="4 4"
                fill="none"
              />
            </svg>
            <i :style="{ left: x(waveIndex, active.waves.length) + '%' }"
              ><em :style="{ top: y(wave.clear) + '%' }"
            /></i>
          </div>
          <small>{{ c('wave') }}</small>
          <input
            type="range"
            v-model.number="waveIndex"
            min="0"
            :max="active.waves.length - 1"
            :aria-label="c('wave')"
            data-battle-wave-range
          />
        </div>
        <div class="ga-row">
          <b>{{ c('wave') }} {{ waveIndex + 1 }} / {{ active.waves.length }}</b
          ><small>#{{ wave.id }}</small>
        </div>
        <div class="ga-row figures">
          <span>{{ t('reach') }} {{ wave.reached }}</span
          ><span>{{ t('clear') }} {{ wave.clear }}</span
          ><span>{{ t('dead') }} {{ wave.dead }}</span
          ><span>{{ t('limit') }} {{ wave.limit }}</span>
        </div>
        <small class="sim-note">{{ t('fraction') }}</small>
        <div class="ga-row figures">
          <small>{{ t('waveMean') }}</small>
          <span>{{ c('enemy') }} {{ waveMean(wave.bullets) }}</span
          ><span>{{ c('taken') }} {{ waveMean(wave.taken) }}</span
          ><span>{{ d('chosen') }} {{ waveMean(wave.picks) }}</span>
        </div>
      </section>
      <section class="ga-box">
        <div class="ga-row">
          <strong>{{ c('distribution') }}</strong>
          <span class="ga-tag">{{ label(active.policy) }}</span>
        </div>
        <table class="fire">
          <thead>
            <tr>
              <th>{{ c('source') }}</th>
              <th>{{ c('shots') }}</th>
              <th>{{ c('crit') }}</th>
              <th>{{ t('share') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="[key, s] in weapons" :key="key">
              <td>{{ source(key) }}</td>
              <td>{{ fmt(s.shots) }} / {{ fmt(s.hits) }}</td>
              <td>{{ s.critical }}</td>
              <td class="bar" :style="{ '--share': share(fraction(s.damage)) }">
                {{ pct(fraction(s.damage)) }}
              </td>
            </tr>
          </tbody>
        </table>
        <small class="sim-note">{{ c('damage') }} · {{ t('total') }} {{ fmt(damage) }}</small>
        <div class="ga-row figures">
          <small>{{ t('averages') }}</small
          ><span>{{ t('fired') }} {{ fmt(mean.shots) }}</span>
          <span>{{ c('enemy') }} {{ fmt(mean.bullets) }}</span
          ><span>{{ c('contact') }} {{ fmt(mean.contacts) }}</span
          ><span>{{ t('hits') }} {{ fmt(mean.hits) }}</span>
        </div>
        <details v-if="active.unresolved.length">
          <summary>{{ t('unresolved') }} · {{ active.unresolved.length }}</summary>
          <small>{{ active.unresolved.join(' · ') }}</small>
        </details>
      </section>
    </div>
    <section class="ga-box">
      <div class="ga-row">
        <strong>{{ t('samples') }} · {{ label(active.policy) }}</strong>
        <select v-model="filter" :aria-label="d('filter')">
          <option
            v-for="key in filters"
            :key="key"
            :value="key"
            :disabled="active.policy === 'off' && (key === 'gain' || key === 'loss')"
          >
            {{ key === 'all' ? d('all') : t(key) }}
          </option>
        </select>
        <span class="ga-fill" />
        <template v-if="pages > 1">
          <button :disabled="page === 0" :aria-label="d('pre')" @click="page--">‹</button>
          <small>{{ page + 1 }} / {{ pages }}</small>
          <button :disabled="page >= pages - 1" :aria-label="d('next')" @click="page++">›</button>
        </template>
      </div>
      <p v-if="!visible.length" class="sim-note">{{ t('omitted') }}</p>
      <div v-else class="runs">
        <button
          v-for="row in visible"
          :key="row.seed"
          :data-battle-replay-seed="row.seed"
          @click="emit('replay', active.policy, row.seed)"
        >
          <b>{{ t('seed') }} {{ row.seed }}</b>
          <span :class="row.status"
            >{{ t(row.status) }} {{ row.cleared }} / {{ active.waves.length }}
            {{ delta(row) === 'gain' ? '+' : delta(row) === 'loss' ? '−' : '' }}</span
          >
          <span>{{ fmt(row.seconds) }} s · {{ d('chosen') }} {{ row.picks }}</span>
          <small>▶ {{ t('replay') }}</small>
        </button>
      </div>
    </section>
  </section>
</template>
<style scoped>
.battle-stats {
  container: battle-stats / inline-size;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.policies,
.split,
.runs {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.policies {
  grid-template-columns: repeat(var(--count), minmax(0, 1fr));
}
.battle-stats button {
  white-space: normal;
}
.policies button {
  display: flex;
  flex-direction: column;
  gap: 6px;
  text-align: start;
  padding: 12px;
  border-radius: 10px;
}
.policies button.active {
  box-shadow: inset 0 0 0 1px var(--sim-accent);
}
.policies strong {
  font-size: 20px;
  font-weight: 630;
}
.policies small,
.runs small,
.figures small {
  font-size: 12px;
  color: var(--sim-dim);
}
.policies .paired {
  display: flex;
  gap: 10px;
}
.paired span:first-child,
.clear,
.runs small {
  color: var(--sim-accent);
}
.paired span:last-child,
.dead,
.battle-stats summary {
  color: var(--sim-warn);
}
.interval {
  position: relative;
  display: block;
  height: 5px;
  margin-block: 3px;
  background: var(--border);
  border-radius: 4px;
}
.interval i {
  position: absolute;
  height: 100%;
  background: var(--sim-accent);
  opacity: 0.5;
  border-radius: 4px;
}
.interval em,
.plot em {
  position: absolute;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  top: 50%;
  background: var(--sim-accent);
  transform: translate(-50%, -50%);
}
.split {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.battle-stats table {
  border-collapse: collapse;
  table-layout: fixed;
  width: 100%;
  font-size: 12px;
}
.battle-stats th,
.battle-stats td {
  text-align: right;
  padding: 6px;
  border-bottom: 1px solid var(--border);
}
.battle-stats th:first-child,
.battle-stats td:first-child {
  text-align: left;
}
.averages th:first-child {
  width: 28%;
}
.fire th:nth-child(2) {
  width: 33%;
}
.fire th:nth-child(3) {
  width: 14%;
}
.fire th:last-child {
  width: 28%;
}
.chosen {
  background: var(--sim-tint);
  font-weight: 600;
}
.bar {
  background: linear-gradient(to right, var(--sim-tint) var(--share), transparent var(--share));
}
.legend,
.figures {
  font-size: 12px;
}
.legend span::before {
  display: inline-block;
  content: '';
  width: 16px;
  margin-right: 5px;
  vertical-align: middle;
  border-top: 2px solid var(--sim-accent);
}
.legend .base::before {
  border-top: 2px dashed var(--sim-dim);
}
.chart {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 6px;
  align-items: center;
}
.axis {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-end;
  height: 116px;
  color: var(--sim-dim);
}
.chart input {
  accent-color: var(--sim-accent);
  width: 100%;
  margin: 0;
}
.plot {
  position: relative;
  margin: 0 8px;
}
.plot svg {
  display: block;
  width: 100%;
  height: 116px;
}
.plot path,
.plot polyline {
  vector-effect: non-scaling-stroke;
}
.plot i {
  position: absolute;
  top: 0;
  bottom: 0;
  border-left: 1px dashed var(--sim-dim);
}
.runs {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 285px), 1fr));
}
.runs button {
  display: grid;
  grid-template-columns: 1fr auto;
  text-align: start;
  gap: 5px;
  padding: 9px 12px;
}
.runs button > :nth-child(even) {
  text-align: end;
}
@container battle-stats (max-width:710px) {
  .policies {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .split {
    grid-template-columns: minmax(0, 1fr);
  }
}
@container battle-stats (max-width:410px) {
  .policies {
    gap: 5px;
  }
  .policies button {
    padding: 8px;
  }
  .battle-stats td,
  .battle-stats th {
    padding: 4px 2px;
  }
}
</style>
