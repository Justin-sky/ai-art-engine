<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { DraftConfig } from '@shared/gameAssets/draft/types'
import type { BattleReport } from '@shared/gameAssets/intl/battle'
import type { WaveResult } from '@shared/gameAssets/intl/model'
import { campaignText } from '@renderer/i18n/locales/intlCampaign'
import { replayText, type DraftReplayText } from '@renderer/i18n/locales/intlDraftReplay'
import { draftText, type DraftText } from '@renderer/i18n/locales/draft'
import IntlBattleField from './IntlBattleField.vue'

const props = defineProps<{ report: BattleReport; draft: DraftConfig; lang: Lang }>()
const t = (k: DraftReplayText) => replayText(k, props.lang)
const d = (k: DraftText) => draftText(k, props.lang)
const c = (k: keyof typeof campaignText) => campaignText[k][props.lang === 'zh' ? 0 : 1]
const weapon = (s: string) =>
  Object.hasOwn(campaignText, s) ? c(s as keyof typeof campaignText) : s
const fmt = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 2 })
const cards = computed(() => new Map(props.draft.cards.map((card) => [card.id, card])))
const name = (id: number) => cards.value.get(String(id))?.name || String(id)
const index = ref(0),
  speed = ref(2),
  playing = ref(false)
const unrecorded = ref<WaveResult>()
const frame = computed(() => (unrecorded.value ? undefined : props.report.frames[index.value]))
const wave = computed(
  () =>
    unrecorded.value ??
    props.report.waves.find((w) => w.id === frame.value?.wave) ??
    props.report.waves[0]
)
const position = computed(() => props.report.waves.findIndex((w) => w.index === wave.value?.index))
const scope = computed(() => wave.value?.stats ?? props.report.stats)
const weapons = computed(() =>
  Object.entries(scope.value).sort((a, b) => b[1].damage - a[1].damage)
)
const output = computed(() => weapons.value.reduce((sum, [, s]) => sum + s.damage, 0))
const choices = computed(() => {
  const w = wave.value
  if (!w) return []
  // Each decision owns its applications. A card may be selected at multiple levels.
  let cursor = 0
  const decisions =
    w.drafts ??
    w.cards.map((card, i) => ({
      source: w.type === 3 ? 'surprise' : 'upgrade',
      group: '',
      level: w.level - w.cards.length + i + 1,
      offer: card.offer,
      selected: [card.selected],
      refresh: 0,
      spent: 0,
      history: []
    }))
  return decisions.map((decision) => {
    const chosen = w.cards.slice(cursor, cursor + decision.selected.length)
    cursor += decision.selected.length
    const sourceName = t(decision.source === 'surprise' ? 'surprise' : 'upgrade')
    return { decision, chosen, sourceName }
  })
})
const reward = computed(() => choices.value.find((x) => x.decision.source === 'surprise')?.decision)
// Show only limits reached before this wave, including earlier bonus choices.
// A card marked "not applied" can still have consumed its selection allowance.
const capped = computed(() => {
  const counts = new Map<number, number>()
  const result: { id: number; from: WaveResult }[] = []
  for (const from of props.report.waves.slice(0, Math.max(0, position.value))) {
    for (const { selected: id } of from.cards) {
      const card = cards.value.get(String(id))
      if (!card) continue
      const count = (counts.get(id) ?? 0) + 1
      counts.set(id, count)
      if (count === (card.limit ?? 1)) result.push({ id, from })
    }
  }
  return result
})
const recorded = computed(() => {
  const starts = new Map<number, number>()
  props.report.frames.forEach((f, i) => {
    if (!starts.has(f.wave)) starts.set(f.wave, i)
  })
  return starts
})
let animation: number | undefined
function pause() {
  if (animation !== undefined) cancelAnimationFrame(animation)
  animation = undefined
  playing.value = false
}
function seek(w: WaveResult) {
  pause()
  const next = recorded.value.get(w.id)
  unrecorded.value = next === undefined ? w : undefined
  if (next !== undefined) index.value = next
}
function scrub(event: Event) {
  pause()
  unrecorded.value = undefined
  index.value = (event.target as HTMLInputElement).valueAsNumber
}
function peak() {
  pause()
  unrecorded.value = undefined
  const frames = props.report.frames
  index.value = frames.reduce(
    (best, f, i) => (f.bullets.length > frames[best]!.bullets.length ? i : best),
    0
  )
}
function toggle() {
  if (playing.value) return pause()
  const frames = props.report.frames
  if (frames.length < 2) return
  if (index.value === frames.length - 1) index.value = 0
  playing.value = true
  let time = frames[index.value]!.time,
    last = performance.now()
  function tick(now: number) {
    time += (Math.max(0, now - last) * speed.value) / 1000
    last = now
    let i = index.value
    while (i + 1 < frames.length && frames[i + 1]!.time <= time) i++
    index.value = i
    if (i === frames.length - 1) pause()
    else animation = requestAnimationFrame(tick)
  }
  animation = requestAnimationFrame(tick)
}
watch(
  () => props.report,
  (r) => {
    pause()
    index.value = 0
    const first = r.waves[0]
    unrecorded.value = undefined
    if (!first) return
    seek(first)
    const active = r.frames.findIndex(
      (f) => f.wave === first.id && f.targets.length && (f.outgoing.length || f.bullets.length)
    )
    if (active >= 0) index.value = active
  },
  { immediate: true }
)
onBeforeUnmount(pause)
</script>
<template>
  <section v-if="wave" class="ga-box battle-replay" data-draft-battle-replay>
    <div class="ga-row">
      <h3>{{ t('replay') }}</h3>
      <b>{{ c('wave') }} {{ wave.index }} · #{{ wave.id }}</b>
      <button
        v-if="report.frames.some((f) => f.bullets.length)"
        data-draft-battle-peak
        @click="peak"
      >
        {{ t('peak') }}
      </button>
      <span class="ga-fill" />
      <small class="sim-note"
        >{{ report.waves.length }} {{ c('wave') }} · {{ fmt(report.seconds) }} s</small
      >
    </div>
    <nav class="wave-strip" :aria-label="c('timeline')">
      <button
        v-for="w in report.waves"
        :key="w.index"
        :class="{ active: w.index === wave.index, decision: w.drafts?.length || w.cards.length }"
        :aria-pressed="w.index === wave.index"
        :data-draft-battle-wave="w.index"
        :title="
          c('wave') + ' ' + w.index + ' · ' + w.id + ' · ' + t('choices') + ' ' + w.cards.length
        "
        @click="seek(w)"
      >
        {{ w.index }}
      </button>
    </nav>
    <div class="ga-row key">
      <small class="sim-note">{{ c('timeline') }}</small>
      <small class="decision-dot">{{ t('choices') }}</small>
    </div>
    <div class="panels">
      <section class="recording ga-stack">
        <div class="ga-row">
          <button
            :disabled="position <= 0"
            :aria-label="t('previous')"
            @click="seek(report.waves[position - 1]!)"
          >
            ‹
          </button>
          <span class="ga-fill" />
          <strong v-if="frame">{{ fmt(frame.time) }} s / {{ fmt(report.seconds) }} s</strong>
          <span class="ga-fill" />
          <button
            :disabled="position >= report.waves.length - 1"
            :aria-label="t('next')"
            @click="seek(report.waves[position + 1]!)"
          >
            ›
          </button>
        </div>
        <template v-if="frame">
          <IntlBattleField
            :frame="frame"
            :radius="report.settings.radius"
            :aria-label="t('replay') + ' · ' + frame.wave"
            data-draft-field
          />
          <div class="ga-row legend">
            <small class="targets">{{ t('targets') }} {{ frame.targets.length }}</small>
            <small class="enemy">{{ c('enemy') }} {{ frame.bullets.length }}</small>
            <small class="outgoing">{{ t('shots') }} {{ frame.outgoing.length }}</small>
          </div>
          <div class="ga-row vitals">
            <strong>HP {{ fmt(frame.hp) }} / {{ fmt(frame.max) }}</strong>
            <span class="ga-fill" />
            <span>{{ c('power') }} {{ fmt(frame.power) }}</span>
          </div>
          <progress
            :aria-label="c('hp')"
            :value="Math.max(0, frame.hp)"
            :max="Math.max(1, frame.max)"
          />
          <div class="ga-row playback">
            <button
              class="sim-primary"
              data-draft-battle-play
              :disabled="report.frames.length < 2"
              @click="toggle"
            >
              {{ c(playing ? 'pause' : 'play') }}
            </button>
            <input
              type="range"
              min="0"
              :max="report.frames.length - 1"
              :value="index"
              :aria-label="t('time')"
              data-draft-battle-timeline
              @input="scrub"
            />
            <select v-model.number="speed" :aria-label="c('speedLabel')">
              <option v-for="n in [0.5, 1, 2, 4, 8, 16]" :key="n" :value="n">{{ n }}×</option>
            </select>
          </div>
          <small class="sim-note">{{ t('sample') }}</small>
        </template>
        <div v-else-if="reward" class="reward ga-stack" data-draft-battle-reward>
          <div class="ga-row">
            <strong>{{ t('surprise') }}</strong>
            <span class="ga-fill" />
            <small v-if="reward.group">{{ d('group') }} {{ reward.group }}</small>
          </div>
          <div
            v-for="id in reward.offer"
            :key="id"
            class="reward-option ga-row"
            :class="{ picked: reward.selected.includes(id) }"
            :data-draft-battle-offer="id"
          >
            <span>{{ name(id) }}</span>
            <b v-if="reward.selected.includes(id)">✓ {{ d('chosen') }}</b>
          </div>
          <small v-if="!reward.offer.length" class="sim-note">{{ t('emptyReward') }}</small>
          <strong>{{ t('capped') }} · {{ capped.length }}</strong>
          <small class="sim-note">{{ t('sharedLimit') }}</small>
          <div v-if="capped.length" class="held-list">
            <button
              v-for="{ id, from } in capped"
              :key="id"
              type="button"
              :data-draft-battle-held="id"
              :data-draft-battle-from="from.index"
              @click="seek(from)"
            >
              <span>{{ name(id) }}</span>
              <small>{{ c('wave') }} {{ from.index }} ↗</small>
            </button>
          </div>
        </div>
        <p v-else class="sim-note">{{ t('noFrames') }}</p>
      </section>
      <section class="ga-stack summary" data-draft-battle-stats>
        <div class="ga-row">
          <strong>{{ t('summary') }}</strong>
          <span class="ga-tag" :class="{ warn: wave.status !== 'clear' }">{{
            wave.status === 'clear'
              ? t('complete')
              : c(wave.status === 'limit' ? 'limitStatus' : 'dead')
          }}</span>
          <span class="ga-fill" />
          <small>{{ fmt(wave.seconds) }} s</small>
        </div>
        <dl>
          <div>
            <dt>{{ c('damage') }}</dt>
            <dd>{{ fmt(wave.output) }}</dd>
          </div>
          <div>
            <dt>{{ c('taken') }}</dt>
            <dd>{{ fmt(wave.taken) }}</dd>
          </div>
          <div>
            <dt>{{ t('hpAfter') }}</dt>
            <dd>{{ fmt(wave.hp) }}</dd>
          </div>
          <div>
            <dt>{{ c('enemy') }}</dt>
            <dd>{{ wave.bullets ?? '—' }}</dd>
          </div>
          <div>
            <dt>{{ t('hits') }}</dt>
            <dd>{{ wave.hits }}</dd>
          </div>
          <div>
            <dt>{{ c('part') }}</dt>
            <dd>{{ wave.parts }}</dd>
          </div>
        </dl>
        <div class="ga-row">
          <strong>{{ c('distribution') }}</strong>
          <small v-if="!wave.stats" class="sim-note">{{ t('total') }}</small>
          <span class="ga-fill" />
          <small>{{ d('level') }} {{ wave.level }}</small>
        </div>
        <table>
          <thead>
            <tr>
              <th>{{ c('source') }}</th>
              <th>{{ c('shots') }}</th>
              <th>{{ c('crit') }}</th>
              <th>{{ c('damage') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="[key, s] in weapons" :key="key" :data-draft-battle-weapon="key">
              <td>{{ weapon(key) }}</td>
              <td>{{ s.shots }} / {{ s.hits }}</td>
              <td>{{ s.critical }}</td>
              <td
                class="bar"
                :style="{ '--share': (output ? (100 * s.damage) / output : 0) + '%' }"
              >
                {{ fmt(s.damage) }}
              </td>
            </tr>
            <tr v-if="!weapons.length">
              <td colspan="4">—</td>
            </tr>
          </tbody>
        </table>
        <small class="sim-note">{{ t('hitNote') }}</small>
        <small v-if="wave.fallback" class="warn">{{ c('fallback') }}</small>
      </section>
    </div>
    <div class="decisions ga-stack">
      <div class="ga-row">
        <strong>{{ t('choices') }}</strong>
        <small v-if="!choices.length" class="sim-note">{{ t('noChoices') }}</small>
      </div>
      <article
        v-for="({ decision, chosen, sourceName }, i) in choices"
        :key="i"
        class="ga-stack"
        :data-draft-battle-source="decision.source"
        :data-draft-battle-group="decision.group"
      >
        <div class="ga-row">
          <b>{{ sourceName }} · {{ d('level') }} {{ decision.level }}</b>
          <small v-if="decision.group">{{ d('group') }} {{ decision.group }}</small>
          <small
            >{{ d('offered') }} {{ decision.offer.length }} · {{ d('chosen') }}
            {{ decision.selected.length }}</small
          >
          <small v-if="wave.drafts && decision.source !== 'surprise'"
            >{{ d('reroll') }} {{ decision.refresh }} · {{ d('spent') }}
            {{ fmt(decision.spent) }}</small
          >
          <small v-if="!decision.selected.length" class="warn">{{ d('omitted') }}</small>
        </div>
        <div
          v-for="item in chosen"
          :key="item.selected"
          class="ga-row"
          :data-draft-battle-pick="item.selected"
        >
          <b>{{ name(item.selected) }}</b>
          <span class="ga-tag" :class="{ warn: !item.applied }">{{
            t(item.applied ? 'played' : 'missed')
          }}</span>
          <small v-if="item.weapon">{{ t('weapon') }}</small>
        </div>
        <details>
          <summary>{{ d('offered') }} · {{ decision.offer.join(' / ') || '—' }}</summary>
          <div
            v-for="id in decision.offer"
            :key="id"
            :class="{ picked: decision.selected.includes(id) }"
          >
            {{ decision.selected.includes(id) ? '✓ ' : '' }}{{ name(id) }}
          </div>
          <small v-if="decision.history.length">{{ d('earlier') }}</small>
          <div v-for="(past, j) in decision.history" :key="j">
            {{ j + 1 }} · {{ past.map(name).join(' / ') || '—' }}
          </div>
        </details>
      </article>
    </div>
  </section>
</template>
<style scoped>
.battle-replay {
  container: replay / inline-size;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.wave-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(30px, 1fr));
  gap: 4px;
}
.wave-strip button {
  position: relative;
  padding: 3px;
  max-width: 52px;
}
.wave-strip .decision::after,
.decision-dot::before,
.legend small::before {
  content: '';
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--sim-accent);
  margin-right: 5px;
  vertical-align: middle;
}
.wave-strip .decision::after {
  position: absolute;
  right: 2px;
  top: 2px;
  margin: 0;
  width: 4px;
  height: 4px;
}
.wave-strip button.active {
  border-width: 2px;
  font-weight: 700;
}
.key {
  margin-top: -5px;
}
.panels {
  display: grid;
  grid-template-columns: minmax(200px, 0.88fr) minmax(250px, 1.12fr);
  gap: 20px;
}
.battle-replay .recording {
  gap: 7px;
}
.battle-replay .reward {
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
}
.reward-option,
.held-list button {
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
  padding: 7px 9px;
  text-align: left;
}
.reward-option {
  border: 1px solid var(--border);
  border-radius: 6px;
}
.reward-option.picked {
  border-color: var(--sim-accent);
  background: var(--sim-tint);
}
.held-list {
  display: grid;
  gap: 4px;
  max-height: 154px;
  overflow-y: auto;
}
.held-list button {
  display: flex;
  align-items: center;
  white-space: normal;
}
.held-list small {
  flex: none;
  color: var(--sim-accent);
}
.recording progress {
  width: 100%;
  height: 7px;
}
.playback input,
.recording progress {
  accent-color: var(--sim-accent);
}
.playback input {
  flex: 1;
  width: 0;
}
.legend,
.vitals {
  font-size: 12px;
}
.legend .targets::before {
  background: #ef895d;
  border-radius: 1px;
}
.legend .enemy::before {
  background: #ff635f;
}
.legend .outgoing::before {
  background: #48c7ea;
}
dl {
  margin: 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  background: var(--sim-tint);
  border-radius: 10px;
  padding: 12px;
}
dt,
th {
  font-size: 12px;
  font-weight: 400;
  color: var(--sim-dim);
}
dd {
  margin: 2px 0 0;
  font-size: 14px;
  font-weight: 600;
}
table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 12px;
}
th,
td {
  padding: 6px 3px;
  text-align: right;
  border-bottom: 1px solid var(--border);
}
th:first-child,
td:first-child {
  text-align: left;
}
th:nth-child(2) {
  width: 29%;
}
th:nth-child(3) {
  width: 15%;
}
th:last-child {
  width: 31%;
}
.bar {
  font-weight: 600;
  background: linear-gradient(to right, var(--sim-tint) var(--share), transparent var(--share));
}
.decisions {
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.decisions article {
  gap: 6px;
}
.decisions details {
  font-size: 12px;
}
.picked {
  color: var(--sim-accent);
}
.battle-replay .warn {
  color: var(--sim-warn);
}
@container replay (max-width:570px) {
  .panels {
    grid-template-columns: minmax(0, 1fr);
  }
  .recording .scene {
    max-height: 370px;
  }
}
</style>
