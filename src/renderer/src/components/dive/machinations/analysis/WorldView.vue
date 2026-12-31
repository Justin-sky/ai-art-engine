<script setup lang="ts">
import { computed, ref, watch, onDeactivated, toRaw } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { WorldConfig, WorldResult } from '@shared/gameAssets/analysis/worldTypes'
import { worldText } from '@renderer/i18n/locales/analysisWorld'
import { worldLabel } from '@shared/gameAssets/analysis/worldConfig'
import { downloadFile } from '../simulation/editor'
import {
  eventHistogram,
  eventWindow,
  frameForEvent,
  lastAt,
  shortNumber as fmt,
  ratio
} from './WorldTimeline'
import WorldBattle from './WorldBattle.vue'
import WorldActivities from './WorldActivities.vue'
import WorldTuning from './WorldTuning.vue'

const props = defineProps<{
  config: WorldConfig
  result?: WorldResult
  inputs: Record<string, number>
  bindings?: Record<string, string>
  opponentInputs?: Record<string, number>
  opponentBindings?: Record<string, string>
  lang: Lang
  busy: boolean
}>()
const emit = defineEmits<{ change: [config: WorldConfig]; run: [] }>()
const t = (key: string) => worldText(key, props.lang)
const result = computed(() =>
  props.result?.kind === props.config.kind && !props.busy ? toRaw(props.result) : undefined
)
const frames = computed(() => result.value?.frames ?? [])
const last = computed(() => frames.value.length - 1)
const index = ref(0)
const playing = ref(false)
const speed = ref(1)
const editing = ref(false)
const selected = ref('')
const unit = computed(
  () => props.config.units.find((u) => u.id === selected.value) ?? props.config.units[0]!
)
const names = computed(() => new Map(props.config.units.map((u) => [u.id, u.name])))
const sources = computed(
  () =>
    new Map(
      [...props.config.skills, ...(props.config.cards?.deck ?? [])].map((s) => [s.id, s.name])
    )
)
const name = (id: string) => names.value.get(id) ?? id
const source = (id: string) =>
  props.config.kind === 'rhythm' && /^lane\d+$/.test(id)
    ? t('lane') + ' ' + (Number(id.slice(4)) + 1)
    : (sources.value.get(id) ?? t(id))
const frame = computed(() => frames.value[index.value])
const tick = computed(() => frame.value?.tick ?? 0)
const actor = computed(() => frame.value?.units.find((u) => u.id === unit.value.id))
const selectedTotals = computed(() =>
  Object.entries(result.value?.byUnit[unit.value.id] ?? {}).filter(
    ([key]) => !key.endsWith('Amount')
  )
)
const kind = ref('')
const actorFilter = ref('')
const sourceFilter = ref('')
const events = computed(() => result.value?.events ?? [])
const types = computed(() => [
  ...new Set(
    Object.values(result.value?.byUnit ?? {}).flatMap((u) =>
      Object.keys(u).filter((key) => !key.endsWith('Amount'))
    )
  )
])
const sourcesInLog = computed(() => Object.keys(result.value?.bySource ?? {}))
const filtered = computed(() =>
  events.value.filter(
    (e) =>
      (!kind.value || kind.value === e.type) &&
      (!sourceFilter.value || sourceFilter.value === e.source) &&
      (!actorFilter.value || actorFilter.value === e.actor)
  )
)
const end = computed(() => Math.max(0, frames.value.at(-1)?.tick ?? 0))
const bars = computed(() => eventHistogram(filtered.value, end.value))
const selectedEvent = ref<number>()
const current = computed(() => selectedEvent.value ?? lastAt(filtered.value, tick.value))
const visibleEvents = computed(() => eventWindow(filtered.value, current.value))
function seek(i: number) {
  playing.value = false
  selectedEvent.value = undefined
  index.value = Math.min(Math.max(0, i), Math.max(0, last.value))
}
function jumpEvent(i: number) {
  const event = filtered.value[i]
  if (!event) return
  seek(frameForEvent(frames.value, event.tick))
  selectedEvent.value = i
  selected.value = event.actor
  editing.value = false
}
function play() {
  if (index.value >= last.value) seek(0)
  selectedEvent.value = undefined
  playing.value = !playing.value
}
function inspect(id: string) {
  selected.value = id
  editing.value = false
}
function tune() {
  playing.value = false
  editing.value = true
}
function showType(id: string, type: string) {
  actorFilter.value = id
  kind.value = type
  sourceFilter.value = ''
}
watch([kind, actorFilter, sourceFilter], () => {
  selectedEvent.value = undefined
})
watch(
  () => props.config.kind,
  () => {
    selected.value = kind.value = actorFilter.value = sourceFilter.value = ''
    editing.value = false
  }
)
watch(
  result,
  (r) => {
    if (!r) {
      seek(0)
      return
    }
    if (!types.value.includes(kind.value)) kind.value = ''
    if (!sourcesInLog.value.includes(sourceFilter.value)) sourceFilter.value = ''
    if (!names.value.has(actorFilter.value)) actorFilter.value = ''
    // Start on an actual recorded moment with something to inspect. Restart always seeks tick 0.
    const firstShot = r.frames.findIndex((f) => f.shots.length > 0)
    seek(firstShot >= 0 ? firstShot : Math.min(Math.ceil(last.value * 0.4), 18))
  },
  { immediate: true }
)
watch([playing, speed], ([active, rate], _, cleanup) => {
  if (!active) return
  const id = window.setInterval(() => {
    if (index.value < last.value) index.value++
    if (index.value >= last.value) playing.value = false
  }, 200 / rate)
  cleanup(() => window.clearInterval(id))
})
onDeactivated(() => {
  playing.value = false
})
function save() {
  if (!result.value) return
  downloadFile(
    'world-' + props.config.kind + '-' + result.value.seed + '.json',
    JSON.stringify({
      config: props.config,
      inputs: props.inputs,
      bindings: props.bindings,
      opponentInputs: props.opponentInputs,
      opponentBindings: props.opponentBindings,
      result: result.value
    })
  )
}
</script>
<template>
  <section class="world" data-world-view :aria-busy="busy">
    <header class="world-head world-tools">
      <h2>{{ t(config.kind) }}</h2>
      <span v-if="result" class="sim-note"
        >{{ t('seed') }} {{ result.seed }} · {{ t('samples') }} {{ frames.length }}</span
      >
      <span class="sim-flex" />
      <button :disabled="!result" @click="save">{{ t('export') }} ↓</button>
      <button data-world-run class="sim-primary" :disabled="busy" @click="emit('run')">
        {{ busy ? t('calculating') : t('run') }}
      </button>
    </header>
    <div v-if="result" class="world-summary" :aria-label="t('results')">
      <div v-for="(value, key) in result.metrics" :key="key">
        <span>{{ worldLabel(key, lang) }}</span>
        <b :data-world-metric="key">{{ fmt(value) }}</b>
      </div>
    </div>
    <div class="world-body">
      <div class="world-main world-card">
        <template v-if="frame">
          <div :data-world-stage="config.kind">
            <WorldBattle
              v-if="config.kind === 'battle'"
              :config="config"
              :inputs="inputs"
              :opponent-inputs="opponentInputs"
              :frames="frames"
              :index="index"
              :selected="unit.id"
              :lang="lang"
              @select="inspect"
            />
            <WorldActivities
              v-else
              :config="config"
              :frames="frames"
              :index="index"
              :events="events"
              :lang="lang"
              :selected="unit.id"
              @select="inspect"
            />
          </div>
          <section class="world-playback">
            <div class="world-tools">
              <button :aria-label="t('first')" :title="t('first')" @click="seek(0)">↺</button>
              <button
                :aria-label="t('previous')"
                :title="t('previous')"
                :disabled="index === 0"
                @click="seek(index - 1)"
              >
                ◀
              </button>
              <button
                class="sim-primary"
                data-world-play
                :disabled="last < 1"
                :aria-pressed="playing"
                @click="play"
              >
                {{ t(playing ? 'pause' : 'play') }}
              </button>
              <button
                :aria-label="t('next')"
                :title="t('next')"
                :disabled="index === last"
                @click="seek(index + 1)"
              >
                ▶
              </button>
              <select data-world-speed v-model.number="speed" :aria-label="t('speedControl')">
                <option v-for="v in [0.25, 0.5, 1, 2, 4]" :key="v" :value="v">{{ v }}×</option>
              </select>
              <span class="sim-flex" />
              <span class="clock"
                >{{ t('tick') }} <b data-world-tick>{{ tick }}</b> / {{ end }}</span
              >
              <button :disabled="index === last" @click="seek(last)">{{ t('end') }}</button>
            </div>
            <div class="world-timeline">
              <div class="histogram" aria-hidden="true">
                <button
                  v-for="(bar, i) in bars"
                  :key="i"
                  tabindex="-1"
                  :title="t('events') + ' · ' + bar.count"
                  :disabled="!bar.count"
                  @click="jumpEvent(bar.first)"
                >
                  <i
                    :style="{ height: Math.max(4, bar.height * 100) + '%' }"
                    :class="{ past: i <= ratio(tick, end) * (bars.length - 1) && bar.count }"
                  />
                </button>
              </div>
              <input
                type="range"
                data-world-time
                :aria-label="t('clock')"
                min="0"
                :max="last"
                step="1"
                :value="index"
                @input="seek(($event.target as HTMLInputElement).valueAsNumber)"
              />
            </div>
          </section>
        </template>
        <div class="sim-empty" v-else role="status">
          {{ busy ? t('calculating') : t('waiting') }}
        </div>
      </div>
      <aside class="world-card inspector">
        <div class="tabs">
          <button :class="{ active: !editing }" :aria-pressed="!editing" @click="editing = false">
            {{ t('details') }}
          </button>
          <button
            data-world-edit
            :class="{ active: editing }"
            :aria-pressed="editing"
            @click="tune"
          >
            {{ t('edit') }}
          </button>
        </div>
        <label
          >{{ t('unit') }}
          <select
            data-world-select
            :value="unit.id"
            @change="selected = ($event.target as HTMLSelectElement).value"
          >
            <option v-for="u in config.units" :key="u.id" :value="u.id">
              {{ u.name }} · {{ u.id }}
            </option>
          </select>
        </label>
        <WorldTuning
          v-if="editing"
          :unit="unit"
          :config="config"
          :inputs="inputs"
          :bindings="bindings"
          :opponent-inputs="opponentInputs"
          :opponent-bindings="opponentBindings"
          :lang="lang"
          @change="emit('change', $event)"
        />
        <div v-else-if="actor" class="inspect">
          <div v-if="config.kind === 'battle' || config.kind === 'cards'" class="vitals">
            <div class="row">
              <span>{{ t('healthNow') }}</span
              ><b>{{ fmt(actor.hp) }} / {{ fmt(actor.maxHp) }}</b>
            </div>
            <div class="sim-track">
              <div :style="{ width: 100 * ratio(actor.hp, actor.maxHp) + '%' }" />
            </div>
          </div>
          <div class="row">
            <span>{{ t('score') }}</span
            ><b>{{ fmt(actor.score) }}</b>
          </div>
          <template v-if="config.kind === 'battle'">
            <div class="row">
              <span>{{ t('position') }}</span
              ><code>{{ fmt(actor.x) }}, {{ fmt(actor.y) }}</code>
            </div>
            <div class="row">
              <span>{{ t('ai') }}</span
              ><b>{{ t(unit.ai) }}</b>
            </div>
            <div class="row">
              <span>{{ t('target') }}</span
              ><button v-if="actor.target" class="sim-ref" @click="inspect(actor.target)">
                {{ name(actor.target) }} ↗</button
              ><b v-else>—</b>
            </div>
            <div class="row">
              <span>{{ t('path') }}</span
              ><span>{{ actor.path.length }}</span>
            </div>
          </template>
          <h4>{{ t('state') }}</h4>
          <div class="tokens">
            <span v-for="(s, i) in actor.statuses" :key="i">{{ s }}</span>
            <small v-if="!actor.statuses.length">{{ t('idle') }}</small>
          </div>
          <template v-if="config.kind === 'battle' && unit.skills.length">
            <h4>{{ t('skillState') }}</h4>
            <div v-for="id in unit.skills" :key="id" class="row">
              <span>{{ source(id) }}</span
              ><b>{{ actor.cooldowns[id] || t('ready') }}</b>
            </div>
          </template>
          <h4 v-if="selectedTotals.length">{{ t('statsByUnit') }}</h4>
          <div class="tokens">
            <button
              v-for="[key, count] in selectedTotals"
              :key="key"
              @click="showType(actor.id, key)"
            >
              {{ worldLabel(key, lang) }} · {{ count }}
            </button>
          </div>
        </div>
        <p v-else class="sim-note">{{ busy ? t('calculating') : t('waiting') }}</p>
      </aside>
    </div>
    <section v-if="result" class="world-card log">
      <div class="world-tools">
        <h3>
          {{ t('events') }} <small>{{ filtered.length }} / {{ result.eventCount }}</small>
        </h3>
        <span class="sim-flex" />
        <select data-world-event-filter v-model="kind" :aria-label="t('eventType')">
          <option value="">{{ t('allEvents') }}</option>
          <option v-for="key in types" :key="key" :value="key">{{ worldLabel(key, lang) }}</option>
        </select>
        <select v-model="actorFilter" :aria-label="t('unitFilter')">
          <option value="">{{ t('allUnits') }}</option>
          <option v-for="u in config.units" :key="u.id" :value="u.id">{{ u.name }}</option>
        </select>
        <select
          v-if="sourcesInLog.length"
          v-model="sourceFilter"
          data-world-source
          :aria-label="t('source')"
        >
          <option value="">{{ t('allSources') }}</option>
          <option v-for="id in sourcesInLog" :key="id" :value="id">{{ source(id) }}</option>
        </select>
        <button
          :disabled="current < 1"
          :aria-label="t('prevEvent')"
          @click="jumpEvent(current - 1)"
        >
          ‹
        </button>
        <span>{{ current + 1 }} / {{ filtered.length }}</span>
        <button
          :disabled="current >= filtered.length - 1"
          :aria-label="t('nextEvent')"
          @click="jumpEvent(current + 1)"
        >
          ›
        </button>
      </div>
      <p class="sim-error" v-if="result.truncated">{{ t('partial') }}</p>
      <div v-if="filtered.length" class="event-rows">
        <button
          v-for="{ event, index: i } in visibleEvents"
          :key="i"
          :data-world-event="event.type"
          :aria-pressed="current === i"
          :class="{ active: current === i }"
          @click="jumpEvent(i)"
        >
          <code>#{{ event.tick }}</code>
          <b>{{ worldLabel(event.type, lang) }}</b>
          <span
            >{{ name(event.actor)
            }}<template v-if="event.target"> → {{ name(event.target) }}</template></span
          >
          <span>{{ event.source ? source(event.source) : '—' }}</span>
          <strong>{{ event.amount != null ? fmt(event.amount) : '—' }}</strong>
        </button>
      </div>
      <p class="sim-note" v-else>{{ t('noEvents') }}</p>
    </section>
  </section>
</template>
<style scoped>
.world {
  --world-blue: color-mix(in srgb, var(--text) 20%, #548ee8);
  --world-purple: color-mix(in srgb, var(--text) 18%, #a76bdb);
  --world-surface: color-mix(in srgb, var(--bg-panel), var(--bg) 72%);
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  container: world/inline-size;
  min-width: 0;
}
.world :deep(.world-tools) {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
  min-width: 0;
}
.world :deep(.world-tools select) {
  width: auto;
  max-width: min(190px, 100%);
}
.world :deep(.world-viewport) {
  background: var(--world-surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: auto;
  margin: 10px 0;
}
.world :deep(.world-art) {
  display: block;
  width: 100%;
  min-width: 500px;
  max-height: 460px;
}
.world-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(265px, 26%, 340px);
  gap: 14px;
  align-items: start;
}
.world-card {
  border: 1px solid var(--border);
  background: var(--bg-panel);
  border-radius: 11px;
  min-width: 0;
  padding: 15px;
}
.world-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(126px, 100%), 1fr));
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-panel);
  overflow: hidden;
}
.world-summary > div {
  display: grid;
  gap: 2px;
  box-shadow: 1px 0 var(--border);
  padding: 10px 15px;
  overflow-wrap: anywhere;
}
.world-summary span,
.world .row span,
.world small,
.clock {
  color: var(--sim-dim);
  font-size: 12px;
}
.world-summary b {
  font-size: 20px;
}
.world-summary > div:first-child {
  background: var(--sim-tint);
}
.world-summary > div:first-child b,
.clock b {
  color: var(--sim-accent);
}
.clock b {
  font-size: 17px;
}
.inspector,
.inspect,
.log {
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-wrap: anywhere;
}
.inspector {
  max-height: 650px;
  overflow: auto;
}
.inspector > * {
  flex-shrink: 0;
}
.tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 5px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.inspect h4 {
  padding-top: 10px;
  border-top: 1px solid var(--border);
}
.tokens {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.tokens span {
  font-size: 12px;
  background: var(--sim-tint);
  color: var(--sim-accent);
  padding: 3px 8px;
  border-radius: 5px;
}
.tokens button {
  min-height: 26px;
  padding: 3px 6px;
}
.vitals .sim-track {
  margin-top: 7px;
}
.world-playback {
  margin-top: 13px;
  padding-top: 13px;
  border-top: 1px solid var(--border);
}
.world-timeline {
  margin-top: 8px;
}
.histogram {
  display: flex;
  align-items: end;
  gap: 2px;
  padding-inline: 7px;
  height: 32px;
}
.histogram button {
  border: none;
  background: none;
  display: flex;
  align-items: end;
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  overflow: hidden;
  border-radius: 0;
}
.histogram i {
  display: block;
  width: 100%;
  background: var(--border);
  border-radius: 2px 2px 0 0;
}
.histogram button:hover:enabled i {
  background: var(--world-blue);
}
.histogram .past {
  background: var(--sim-accent);
}
.world .world-timeline input[type='range'] {
  display: block;
  width: 100%;
  accent-color: var(--sim-accent);
  margin: 0;
  padding: 0;
  min-height: 19px;
  cursor: pointer;
}
.event-rows {
  display: grid;
  gap: 2px;
}
.event-rows button {
  display: grid;
  align-items: center;
  grid-template-columns: 55px 1fr 2fr 1fr 80px;
  gap: 9px;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
  border-color: transparent;
  background: var(--world-surface);
}
.event-rows button strong {
  text-align: right;
}
@container world (max-width:880px) {
  .world-body {
    grid-template-columns: minmax(0, 1fr);
  }
  .inspector {
    max-height: none;
  }
  .inspect {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(175px, 100%), 1fr));
    column-gap: 20px;
  }
  .inspect h4,
  .tokens {
    grid-column: 1/-1;
  }
}
@container world (max-width:570px) {
  .world-card {
    padding: 10px;
  }
  .event-rows button {
    grid-template-columns: 45px minmax(0, 1fr) 70px;
  }
  .event-rows button strong {
    grid-column: 3;
    grid-row: 1;
  }
  .event-rows span:nth-of-type(1) {
    grid-column: 1/3;
  }
  .histogram {
    gap: 1px;
  }
}
</style>
