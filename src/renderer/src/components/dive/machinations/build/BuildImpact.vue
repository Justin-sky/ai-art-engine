<script lang="ts">
import type { ImpactPin } from './impact'
// Retain a small snapshot while the canvas user opens the linked numerical node.
const pins = new Map<string, ImpactPin>()
</script>
<script setup lang="ts">
import { computed, onActivated, onDeactivated, ref, shallowRef, watch } from 'vue'
import { classifyLoadout } from '@shared/gameAssets/build/archetypes'
import type { Contribution } from '@shared/gameAssets/build/types'
import { useBuild } from './state'
import { catalogPage } from './catalogPage'
import CatalogPager from './CatalogPager.vue'
import { useLiveMatch, snapshotImpact, compareImpact } from './impact'
import { fmt, input } from '../simulation/editor'
import ProcessReplay from '../simulation/ProcessReplay.vue'
import FormulaDependencies from '../simulation/FormulaDependencies.vue'

const props = defineProps<{ sessionKey: string }>()
const emit = defineEmits<{ numbers: [] }>()
const e = useBuild()
const { l } = e
const pin = shallowRef<ImpactPin | undefined>(pins.get(props.sessionKey))
if (
  pin.value &&
  pin.value.opponent !== e.doc.active &&
  e.doc.loadouts.some((p) => p.id === pin.value?.opponent)
)
  e.opponent = pin.value.opponent
const mounted = ref(true)
onActivated(() => {
  mounted.value = true
})
onDeactivated(() => {
  mounted.value = false
})
const expandedInput = ref('')
const maxContributions = ref(25)
function toggleInput(id: string) {
  expandedInput.value = expandedInput.value === id ? '' : id
  maxContributions.value = 25
}
const showBar = computed(
  () =>
    [
      'board',
      'components',
      'attributes',
      'synergies',
      'archetypes',
      'network',
      'bindings'
    ].includes(e.page) && e.doc.components.length > 0
)
const { sample, pending, issue, reason, proc, key, enabled, retry } = useLiveMatch(
  e,
  () => mounted.value && (e.page === 'impact' || showBar.value),
  () => e.serialized
)
const base = computed(() => (pin.value?.key === key.value ? pin.value : undefined))
const activeType = computed(() => classifyLoadout(e.doc, e.active)?.name ?? l('unclassified'))
const opponents = computed(() => e.doc.loadouts.filter((v) => v.id !== e.doc.active))
const rivalType = computed(() => {
  const other = opponents.value.find((v) => v.id === e.opponent)
  return other ? (classifyLoadout(e.doc, other)?.name ?? l('unclassified')) : ''
})
const bonds = computed(() =>
  (e.resolved?.matches ?? []).filter((m) => m.count || base.value?.tiers[m.id]?.length)
)
const {
  page: bondPage,
  pages: bondPages,
  rows: visibleBonds
} = catalogPage(bonds, 48, [() => e.doc.active])
const status = computed(() =>
  !enabled.value
    ? l('paused')
    : reason.value
      ? l(reason.value)
      : issue.value || (pending.value ? l('loading') + '…' : '')
)
const cell = computed(() => sample.value?.cell)
const trace = computed(() => sample.value?.trace)
const percent = (n: number) => fmt(Number((100 * n).toFixed(2))) + '%'
const diff = (n: number) => (n > 0 ? '+' : '') + fmt(n)
const rateChange = computed(() =>
  cell.value && base.value
    ? diff(Number(((cell.value.rate - base.value.rate) * 100).toFixed(2))) + ' ' + l('pp')
    : ''
)
const differences = computed(() =>
  base.value && sample.value && e.numerical && proc.value
    ? compareImpact(base.value, sample.value, e.numerical, proc.value)
    : []
)
const {
  page: changePage,
  pages: changePages,
  rows: visibleChanges
} = catalogPage(differences, 48, [sample])
const contributions = computed(() => {
  const grouped = new Map<string, Contribution[]>()
  for (const c of e.resolved?.changes ?? []) {
    if (!grouped.has(c.target)) grouped.set(c.target, [])
    grouped.get(c.target)!.push(c)
  }
  return grouped
})
const inputs = computed(
  () =>
    e.numerical?.inputs.flatMap((q) => {
      const own = e.doc.bindings.self[q.id]
      const attr = own ?? e.doc.bindings.other[q.id]
      return attr ? [{ ...q, attr, own: !!own }] : []
    }) ?? []
)
// Large catalogs share one option list, even when every slot can accept every component.
const large = computed(
  () =>
    e.doc.components.length > 512 ||
    e.doc.components.length *
      e.doc.slots.reduce(
        (sum, s) => sum + Math.max(s.capacity, e.active.picks[s.id]?.length ?? 0),
        0
      ) >
      5000
)
const editing = ref<{ id: string; i: number }>()
const filter = ref('')
const options = (slot: string) =>
  e.doc.components.filter((c) => !c.collectionOnly && (!c.slots.length || c.slots.includes(slot)))
const candidates = computed(() => {
  const text = filter.value.trim().toLowerCase()
  return editing.value
    ? options(editing.value.id).filter(
        (c) => !text || [c.id, c.name, ...c.tags].some((s) => s.toLowerCase().includes(text))
      )
    : []
})
const { page, pages, rows: visibleCandidates } = catalogPage(candidates, 64, [filter, editing])
function openPicker(id: string, i: number) {
  filter.value = ''
  editing.value = { id, i }
}
watch(
  () => [e.doc.active, e.page],
  () => {
    editing.value = undefined
    expandedInput.value = ''
  }
)
const slots = computed(() =>
  e.doc.slots.map((s) => {
    const ids = e.active.picks[s.id] ?? []
    return {
      ...s,
      ids,
      options: large.value ? [] : options(s.id),
      entries: ids.length < s.capacity ? [...ids, ''] : ids
    }
  })
)
function changeSlot(id: string, i: number, value: string) {
  const picks = e.active.picks[id] ?? []
  if (!value) picks.splice(i, 1)
  else e.insert(value, id, i < picks.length ? i : undefined)
  editing.value = undefined
}
function swap() {
  const own = e.doc.active
  e.doc.active = e.opponent
  e.opponent = own
}
function setPin(next?: ImpactPin) {
  pin.value = next
  if (!props.sessionKey) return
  pins.delete(props.sessionKey)
  if (next) pins.set(props.sessionKey, next)
  if (pins.size > 5) pins.delete(pins.keys().next().value!)
}
function capture() {
  if (sample.value && e.resolved) setPin(snapshotImpact(key.value, e.resolved, sample.value))
}
function sourceName(c: Contribution) {
  return c.kind === 'bound'
    ? l('bound')
    : e.name(c.source, c.kind === 'component' ? 'components' : 'synergies')
}
function openSource(c: Contribution) {
  e.go(
    c.kind === 'bound' ? 'attributes' : c.kind === 'component' ? 'components' : 'synergies',
    c.source
  )
}
</script>
<template>
  <div v-if="e.page === 'impact'" class="b-scroll live-page" data-build-impact>
    <div class="b-content b-wide">
      <div class="b-line">
        <h2>{{ l('impact') }}</h2>
        <label class="b-check"><input type="checkbox" v-model="enabled" />{{ l('live') }}</label>
        <div class="sim-flex" />
        <button @click="e.go('bindings')">{{ l('bindings') }}</button>
        <button v-if="e.numerical" @click="emit('numbers')">{{ l('openNumerical') }} ↗</button>
        <button v-if="pin" @click="setPin()">{{ l('unpinDuel') }}</button>
        <button class="sim-primary" :disabled="!sample" data-impact-pin @click="capture">
          {{ l('pinDuel') }}
        </button>
      </div>
      <section class="b-card duel" :aria-busy="pending">
        <div class="sides">
          <label
            >{{ l('activePlan') }} · {{ activeType }}
            <select v-model="e.doc.active" data-impact-own>
              <option v-for="q in e.doc.loadouts" :key="q.id" :value="q.id">{{ q.name }}</option>
            </select>
          </label>
          <button
            :title="l('swapSides')"
            :aria-label="l('swapSides')"
            :disabled="!e.opponent"
            @click="swap"
          >
            ⇆
          </button>
          <label
            >{{ l('opponent') }} · {{ rivalType }}
            <select v-model="e.opponent" :disabled="!opponents.length" data-impact-opponent>
              <option v-for="q in opponents" :key="q.id" :value="q.id">{{ q.name }}</option>
            </select>
          </label>
          <label
            >{{ l('seed') }}<input type="number" v-model.lazy.number="e.doc.settings.seed"
          /></label>
          <label
            >{{ l('runs')
            }}<input type="number" min="1" max="5000" v-model.lazy.number="e.doc.settings.runs"
          /></label>
        </div>
        <div v-if="cell" class="performance" aria-live="polite">
          <div>
            <small>{{ l('winRate') }} · {{ cell.games }} {{ l('games') }}</small>
            <div class="b-line">
              <strong class="rate" data-impact-rate>{{ percent(cell.rate) }}</strong>
              <span
                v-if="rateChange"
                :class="cell.rate < base!.rate ? 'b-bad' : 'accent'"
                data-impact-delta
                >{{ rateChange }}</span
              >
            </div>
          </div>
          <div>
            <div class="bar" aria-hidden="true">
              <i :style="{ flexGrow: cell.wins }" /><i :style="{ flexGrow: cell.draws }" /><i
                :style="{ flexGrow: cell.losses }"
              />
            </div>
            <div class="legend">
              <span class="accent">{{ cell.wins }} {{ l('wins') }}</span>
              <span>{{ cell.draws }} {{ l('draws') }}</span>
              <span class="b-bad">{{ cell.losses }} {{ l('losses') }}</span>
            </div>
          </div>
          <div class="metrics">
            <div>
              <small>{{ l('points') }}</small
              ><b>{{ percent(cell.points) }}</b>
            </div>
            <div>
              <small>{{ l('meanSteps') }}</small
              ><b>{{ fmt(Number(cell.meanSteps.toFixed(2))) }}</b>
            </div>
          </div>
        </div>
        <div v-else role="status" class="b-line">
          <span :class="issue ? 'b-bad' : 'b-note'">{{ status }}</span>
          <button v-if="issue" @click="retry">{{ l('retry') }}</button>
          <button
            v-if="reason === 'duelNeedsPlans' || reason === 'duelInvalid' || issue"
            @click="e.go('board')"
          >
            {{ l('board') }} →
          </button>
          <button v-else-if="reason" @click="e.go('bindings')">{{ l('bindings') }} →</button>
        </div>
        <small v-if="cell?.timeouts" class="b-bad"
          >{{ l('find.timeout') }} · {{ cell.timeouts }} / {{ cell.games }}</small
        >
        <small v-if="pin && !base" class="b-bad">{{ l('differentDuel') }}</small>
        <small v-else-if="!pin">{{ l('pinDuelHint') }}</small>
        <small v-else
          >{{ l('baseline') }} · {{ l('winRate') }} {{ percent(pin.rate) }} · {{ l('score') }}
          {{ fmt(pin.score) }}</small
        >
      </section>

      <div class="b-line">
        <h3>{{ l('flow') }}</h3>
        <span class="sim-flex" /><small>{{ e.numerical?.title }} {{ proc?.name }}</small>
      </div>
      <div class="pipeline">
        <section class="b-card">
          <div class="b-line">
            <b>01</b><button @click="e.go('board')">{{ l('editSlot') }} ↗</button>
          </div>
          <div class="lane">
            <div v-for="s in slots" :key="s.id" class="slot-input">
              <small>{{ s.name }} · {{ s.ids.length }} / {{ s.capacity }}</small>
              <template v-for="(id, i) in s.entries" :key="i">
                <button
                  v-if="large"
                  :data-open-slot="s.id"
                  @click="openPicker(s.id, i)"
                  :aria-label="s.name + ' ' + (i + 1) + ' ' + e.name(id, 'components')"
                >
                  {{ id ? e.name(id, 'components') : l('emptySlot') }} ⋯
                </button>
                <div v-if="large && editing?.id === s.id && editing.i === i" class="slot-input">
                  <input
                    type="search"
                    v-model="filter"
                    :placeholder="l('find')"
                    :aria-label="l('find')"
                  />
                  <select
                    :key="page"
                    :size="5"
                    :aria-label="s.name"
                    :data-impact-slot="s.id"
                    @change="changeSlot(s.id, i, input($event))"
                  >
                    <option v-if="id" value="">{{ l('remove') }}</option>
                    <option v-for="c in visibleCandidates" :key="c.id" :value="c.id">
                      {{ c.name }} · {{ c.id }}
                    </option>
                  </select>
                  <CatalogPager v-model="page" :pages="pages" :label="s.name" />
                  <small v-if="!candidates.length">{{ l('noItems') }}</small>
                  <button @click="editing = undefined">{{ l('cancel') }}</button>
                </div>
                <select
                  v-else-if="!large"
                  :value="id"
                  :aria-label="s.name + ' ' + (i + 1)"
                  :data-impact-slot="s.id"
                  @change="changeSlot(s.id, i, input($event))"
                >
                  <option value="">{{ l(id ? 'remove' : 'emptySlot') }}</option>
                  <option v-if="id && !s.options.some((c) => c.id === id)" :value="id">
                    {{ e.name(id, 'components') }} · {{ l('invalid') }}
                  </option>
                  <option v-for="c in s.options" :key="c.id" :value="c.id">{{ c.name }}</option>
                </select>
              </template>
            </div>
            <button @click="e.go('archetypes')">{{ l('archetypes') }} · {{ activeType }} ↗</button>
          </div>
        </section>
        <section class="b-card">
          <div class="b-line">
            <b>02</b><button @click="e.go('network')">{{ l('network') }} ↗</button>
          </div>
          <CatalogPager v-model="bondPage" :pages="bondPages" :label="l('synergies')" />
          <div class="lane" :key="bondPage">
            <button
              class="b-row"
              v-for="m in visibleBonds"
              :key="m.id"
              :class="{ active: m.tiers.length }"
              @click="e.go('network', m.id)"
            >
              <strong>{{ e.name(m.id, 'synergies') }} · {{ m.count }}</strong>
              <small
                >{{ l('tier') }} ·
                <template v-if="base">{{ base.tiers[m.id]?.join(' + ') || '—' }} → </template
                >{{ m.tiers.join(' + ') || '—' }}
                <template v-if="m.next"> · {{ l('need') }} {{ m.next - m.count }}</template></small
              >
            </button>
            <small v-if="!bonds.length">{{ l('none') }}</small>
          </div>
        </section>
        <section class="b-card">
          <div class="b-line">
            <b>03</b><button @click="e.go('bindings')">{{ l('mapped') }} ↗</button>
          </div>
          <div class="lane">
            <div v-for="q in inputs" :key="q.id" class="input-path">
              <small
                >{{ l(q.own ? 'self' : 'other') }} · {{ e.name(q.attr, 'attributes') }} →
                {{ q.name }}</small
              >
              <div class="b-line">
                <span v-if="base?.inputs[q.id] != null" class="b-note"
                  >{{ fmt(base.inputs[q.id]) }} →</span
                >
                <b class="sim-value">{{
                  fmt(trace?.inputs[q.id] ?? (q.own ? e.resolved?.attributes[q.attr] : undefined))
                }}</b>
              </div>
              <template v-if="q.own && contributions.get(q.attr)?.length">
                <button
                  class="toggle"
                  :aria-expanded="expandedInput === q.id"
                  @click="toggleInput(q.id)"
                >
                  {{ expandedInput === q.id ? '▾' : '▸' }}
                  {{ l('contributions') }} · {{ contributions.get(q.attr)?.length }}
                </button>
                <template v-if="expandedInput === q.id">
                  <button
                    v-for="(c, i) in contributions.get(q.attr)?.slice(0, maxContributions)"
                    :key="i"
                    @click="openSource(c)"
                  >
                    {{ sourceName(c) }} · {{ c.applied ? l(c.op) : l('skipped') }}
                    {{ fmt(c.before) }} → {{ fmt(c.after) }}
                  </button>
                  <button
                    v-if="contributions.get(q.attr)!.length > maxContributions"
                    @click="maxContributions += 25"
                  >
                    {{ l('showMore') }}
                  </button>
                </template>
              </template>
            </div>
            <small v-if="!inputs.length">{{ l('none') }}</small>
          </div>
        </section>
        <section class="b-card">
          <div class="b-line">
            <b>04</b><strong>{{ l('firstDuel') }}</strong>
          </div>
          <div v-if="trace && proc" class="lane">
            <div class="b-line">
              <strong
                class="outcome"
                :class="trace.draw ? '' : trace.result.success ? 'accent' : 'b-bad'"
              >
                {{ l(trace.draw ? 'draws' : trace.result.success ? 'wins' : 'losses') }} </strong
              ><span>{{ trace.result.iterations }} {{ l('roundNo') }}</span>
            </div>
            <small>{{ l('seed') }} · {{ trace.seed }}</small>
            <div v-for="q in proc.locals" :key="q.id" class="output">
              <span>{{ q.name }}</span
              ><b>{{ fmt(trace.result.values[q.id]) }}</b>
            </div>
            <code v-if="e.doc.bindings.draw != null"
              >{{ l('draw') }} · {{ e.doc.bindings.draw }}</code
            >
            <code>{{ l('wins') }} · {{ proc.success }}</code>
          </div>
          <small v-else>{{ l('none') }}</small>
        </section>
      </div>
      <details v-if="e.resolved" class="b-choice">
        <summary>
          {{ l('attributes') }} · {{ l('score') }} {{ fmt(e.resolved.score) }}
          <template v-if="base">({{ diff(e.resolved.score - base.score) }})</template>
        </summary>
        <div class="b-grid">
          <div class="b-effect" v-for="a in e.doc.attributes" :key="a.id">
            <small>{{ a.name }}</small>
            <p>
              {{ fmt(base?.attributes[a.id] ?? a.value) }} →
              <b>{{ fmt(e.resolved.attributes[a.id]) }}</b> {{ a.unit }}
            </p>
          </div>
        </div>
      </details>
      <section v-if="base && sample" class="b-card">
        <h3>{{ l('trialChanges') }} · {{ differences.length }}</h3>
        <small>{{ l('trialChangesHint') }}</small>
        <CatalogPager v-model="changePage" :pages="changePages" :label="l('trialChanges')" />
        <div v-if="differences.length" class="b-grid-scroll">
          <table class="sim-table">
            <thead>
              <tr>
                <th>{{ l('variable') }}</th>
                <th>{{ l('previousValue') }}</th>
                <th>{{ l('currentValue') }}</th>
                <th>{{ l('change') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="v in visibleChanges" :key="v.id">
                <td>
                  {{ v.name }} <small>{{ v.id }}</small>
                </td>
                <td>{{ fmt(v.before) }}</td>
                <td>{{ fmt(v.after) }}</td>
                <td>{{ diff(v.after! - v.before!) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <template v-if="trace && proc && e.numerical">
        <FormulaDependencies
          v-if="e.numerical.formulas.length"
          :doc="e.numerical"
          :values="trace.inputs"
        />
        <section class="b-card">
          <h3>{{ l('trace') }} · {{ proc.name }}</h3>
          <small>{{ l('firstDuelHint') }}</small>
          <ProcessReplay
            :doc="e.numerical"
            :process="proc"
            :values="trace.inputs"
            :seed="trace.seed"
            :result="trace.result"
            :draw="trace.draw"
          />
        </section>
      </template>
    </div>
  </div>
  <div v-else-if="showBar" class="live-bar" data-impact-bar>
    <button @click="e.go('archetypes')" :title="activeType">◎ {{ activeType }}</button>
    <span class="versus">{{ e.active.name }}</span>
    <template v-if="e.opponent">
      <small>VS</small>
      <select v-model="e.opponent" :aria-label="l('opponent')">
        <option v-for="q in opponents" :key="q.id" :value="q.id">{{ q.name }}</option>
      </select>
    </template>
    <span class="sim-flex" />
    <strong v-if="cell" class="accent" aria-live="polite"
      >{{ l('winRate') }} {{ percent(cell.rate) }}
      <small>· {{ cell.games }} {{ l('games') }} {{ rateChange }}</small></strong
    >
    <small v-else :title="status" role="status">{{ status }}</small>
    <button @click="e.go('impact')">{{ l('impact') }} →</button>
  </div>
</template>
<style scoped>
.live-page {
  flex: 1;
}
.live-bar {
  display: flex;
  align-items: center;
  gap: 9px;
  flex: none;
  padding: 7px var(--b-gutter);
  background: var(--sim-tint);
  border-bottom: 1px solid var(--b-highlight);
  white-space: nowrap;
  overflow: auto;
}
.live-bar :is(button:first-child, select, .versus, small[role]) {
  max-width: min(22cqw, 235px);
  min-width: 48px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.live-bar button:last-child {
  flex: none;
}
.live-page .duel {
  background: linear-gradient(112deg, var(--sim-tint), var(--bg-panel) 55%);
  border-color: var(--b-highlight);
}
.sides,
.performance,
.pipeline,
.metrics {
  display: grid;
  align-items: center;
  gap: 14px;
}
.sides {
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) 130px 120px;
  align-items: end;
}
.sides label {
  overflow-wrap: anywhere;
}
.performance {
  grid-template-columns: auto minmax(100px, 1fr) auto;
  gap: 28px;
}
.rate {
  font-size: 30px;
  letter-spacing: -0.8px;
  line-height: 1.2;
}
.outcome {
  font-size: 21px;
}
.metrics {
  grid-template-columns: 1fr 1fr;
}
.metrics b {
  display: block;
  font-size: 18px;
}
.bar {
  display: flex;
  border-radius: 6px;
  overflow: hidden;
  height: 10px;
  margin: 6px 0;
}
.bar i {
  background: var(--sim-accent);
}
.bar i:nth-child(2) {
  background: var(--sim-dim);
}
.bar i:last-child {
  background: var(--sim-warn);
}
.legend,
.output {
  display: flex;
  justify-content: space-between;
  gap: 6px;
}
.pipeline {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: stretch;
  gap: 20px;
}
.pipeline .b-card {
  padding: 12px;
  position: relative;
  overflow-wrap: anywhere;
}
.pipeline .b-line > b:first-child {
  color: var(--sim-dim);
  font-size: 11px;
}
.pipeline .b-card:not(:last-child)::after {
  content: '→';
  position: absolute;
  top: 22px;
  right: -18px;
  color: var(--sim-accent);
}
.lane {
  display: flex;
  flex-direction: column;
  gap: 9px;
  max-height: 320px;
  overflow: auto;
  padding-right: 3px;
}
.lane > * {
  flex: none;
}
.slot-input {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 5px;
}
.input-path button.toggle {
  border: 0;
  padding: 0;
  color: var(--sim-accent);
  background: transparent;
}
.lane button {
  white-space: normal;
  overflow-wrap: anywhere;
}
.input-path + .input-path {
  border-top: 1px solid var(--border);
  padding-top: 9px;
}
.input-path button {
  display: block;
  width: 100%;
  text-align: left;
}
@container build (max-width:1030px) {
  .pipeline {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .pipeline .b-card:nth-child(2)::after {
    display: none;
  }
}
@container build (max-width:760px) {
  .sides {
    grid-template-columns: 1fr auto 1fr;
  }
  .sides label:last-child {
    grid-column: 3;
  }
  .performance {
    grid-template-columns: auto 1fr;
    gap: 12px;
  }
  .metrics {
    grid-column: 1/-1;
  }
  .live-bar .versus {
    display: none;
  }
}
@container build (max-width:520px) {
  .pipeline,
  .performance {
    display: flex;
    flex-direction: column;
    align-items: stretch;
  }
  .pipeline .b-card::after {
    display: none;
  }
  .live-bar small[role] {
    display: none;
  }
}
</style>
