<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { distributionCsv, valueBreakdown } from '@shared/gameAssets/economy/analysis'
import { download, field, fmt, useEconomy } from './studio'
import type { Distribution } from '@shared/gameAssets/economy/model'
const e = useEconomy()
const { l } = e
const { te } = useI18n()
const metricName = (key: string) => (te('mx.eco.metric_' + key) ? l('metric_' + key) : key)
const tab = ref<'balances' | 'distributions' | 'metrics' | 'actors' | 'valuation'>('balances')
const tabs = ['balances', 'distributions', 'metrics', 'actors', 'valuation'] as const
const playerId = ref(1)
const actor = computed(() => e.sample?.actors.find((a) => a.owner === playerId.value))
const units = computed(() => e.sample?.entities.filter((a) => a.owner === playerId.value) ?? [])
const value = computed(() => (e.sample ? valueBreakdown(e.plan, e.sample) : undefined))
const balanced = computed(() =>
  e.sample?.balances.every((b) => b.difference === 0 && b.incoming === b.outgoing)
)
const graph = computed(() => e.result?.timeline)
const basis = computed(() => e.plan.resources.find((r) => r.id === graph.value?.resource))
const cursor = ref<number>()
const hover = computed(() => cursor.value ?? Math.max(0, (graph.value?.steps.length ?? 1) - 1))
const point = computed(() => graph.value?.values[hover.value])
const max = computed(() => Math.max(1, ...(graph.value?.values.map((v) => v.p90) ?? [])))
const xmax = computed(() => graph.value?.steps.at(-1) ?? 1)
const x = (i: number) => 18 + ((graph.value?.steps[i] ?? 0) / xmax.value) * 724
const y = (v: number) => 144 - (v / max.value) * 126
function points(key: 'p90' | 'p10' | 'p50') {
  const pts = graph.value?.values.map((v, i) => x(i) + ',' + y(v[key])) ?? []
  if (key === 'p10') pts.reverse()
  return pts.join(' ')
}
function move(ev: PointerEvent) {
  const rect = (ev.currentTarget as SVGSVGElement).getBoundingClientRect()
  const ratio = (((ev.clientX - rect.left) * 760) / rect.width - 18) / 724
  cursor.value = Math.max(
    0,
    Math.min(
      (graph.value?.steps.length ?? 1) - 1,
      Math.round(ratio * ((graph.value?.steps.length ?? 1) - 1))
    )
  )
}
function rerun(event: Event) {
  const id = field(event)
  const mode = e.lastMode
  if (
    e.edit((p) => {
      p.settings.track = id
    })
  )
    e.run(mode)
}
const metrics = computed(() => [...new Set(e.results.flatMap((r) => Object.keys(r.metrics)))])
const distKey = ref<'issued' | 'consumed' | 'closing'>('closing')
const ranges: (keyof Distribution)[] = ['mean', 'p10', 'p50', 'p90', 'min', 'max']
const entitiesAt = computed(() => {
  const map = new Map<number, (typeof units.value)[number]>()
  for (const u of units.value) for (const cell of u.cells) map.set(cell, u)
  return map
})
const boardSize = computed(
  () =>
    e.plan.scenarios.find((s) => s.id === actor.value?.policy)?.params.boardSize ??
    e.plan.params.find((p) => p.key === 'boardSize')?.value ??
    0
)
watch(
  () => e.result,
  () => {
    cursor.value = undefined
    playerId.value = 1
  }
)
const activePolicy = computed(() => e.plan.scenarios.find((s) => s.id === e.result?.scenario))
const statName = (key: string) => (key.startsWith('p') ? key.toUpperCase() : l(key))
</script>
<template>
  <div v-if="!e.result || !e.sample" class="eco-blank">
    <h3>{{ l('noReport') }}</h3>
    <p>{{ l('reportHint') }}</p>
    <button type="button" class="eco-primary" :disabled="e.busy" @click="e.run()">
      ▶ {{ l('simulate') }}
    </button>
  </div>
  <div v-else class="eco-scroll eco-pad" data-report>
    <div class="eco-section-top">
      <div>
        <div class="eco-kicker">
          {{ l(e.lastMode) }} · {{ e.result.runs }} {{ l('runs') }} · {{ l('seed') }}
          {{ e.result.seed }}
        </div>
        <h3>
          {{ e.scenarioName(e.result.scenario) }}
          <span class="eco-badge" :class="balanced ? 'eco-gain' : 'eco-cost'">{{
            l(balanced ? 'balanced' : 'unbalanced')
          }}</span>
        </h3>
      </div>
      <div class="eco-flex eco-wrap">
        <select v-if="e.results.length > 1" v-model="e.viewed" :aria-label="l('scenario')">
          <option v-for="r in e.results" :key="r.scenario" :value="r.scenario">
            {{ e.scenarioName(r.scenario) }}
          </option>
        </select>
        <button
          type="button"
          @click="download(e.plan.id + '-summary.csv', distributionCsv(e.plan, e.results))"
        >
          ↓ CSV
        </button>
        <button
          type="button"
          @click="
            download(
              e.plan.id + '-results.json',
              JSON.stringify({ plan: e.plan, results: e.results }, null, 2)
            )
          "
        >
          ↓ JSON
        </button>
      </div>
    </div>
    <p v-if="activePolicy?.replay" class="eco-note">
      {{ l('replayHint') }} · {{ activePolicy.replay.join(' → ') }}
    </p>
    <p v-else-if="e.plan.drivers.some((d) => d.kind === 'defense')" class="eco-note">
      {{ l('sampleNote') }}
    </p>
    <div class="eco-result-top">
      <section v-if="graph && point" class="eco-card eco-chart">
        <div class="eco-flex">
          <select :value="graph.resource" :aria-label="l('focus')" @change="rerun">
            <option v-for="r in e.plan.resources" :key="r.id" :value="r.id">
              {{ r.name }} · {{ r.unit }}
            </option>
          </select>
          <span class="eco-fill" /><small>{{ l('step') }} {{ graph.steps[hover] }}</small>
        </div>
        <div class="eco-legend">
          <span
            >P10 <b>{{ fmt(point.p10) }}</b></span
          ><span class="eco-em"
            >P50 <b>{{ fmt(point.p50) }}</b> {{ basis?.unit }}</span
          ><span
            >P90 <b>{{ fmt(point.p90) }}</b></span
          >
        </div>
        <svg
          viewBox="0 0 760 160"
          preserveAspectRatio="none"
          width="100%"
          height="152"
          role="img"
          :aria-label="basis?.name"
          @pointermove="move"
          @pointerleave="cursor = undefined"
        >
          <line
            v-for="j in [18, 60, 102, 144]"
            :key="j"
            x1="18"
            x2="742"
            :y1="j"
            :y2="j"
            stroke="var(--border)"
            stroke-dasharray="4 4"
          />
          <polygon
            :points="points('p90') + ' ' + points('p10')"
            fill="var(--eco-color)"
            fill-opacity=".16"
          />
          <polyline
            :points="points('p50')"
            fill="none"
            stroke="var(--eco-color)"
            stroke-width="2.6"
            vector-effect="non-scaling-stroke"
          />
          <line
            :x1="x(hover)"
            :x2="x(hover)"
            y1="6"
            y2="144"
            stroke="var(--eco-color)"
            stroke-dasharray="3 4"
          />
          <circle :cx="x(hover)" :cy="y(point.p50)" r="4.5" fill="var(--eco-color)" />
        </svg>
        <div class="eco-flex eco-muted">
          <small>0</small><span class="eco-fill" /><small>{{ l('band') }}</small
          ><span class="eco-fill" /><small>{{ xmax }}</small>
        </div>
      </section>
      <section class="eco-card eco-stack">
        <div class="eco-kicker">{{ l('sample') }} · {{ l('firstRun') }}</div>
        <div class="eco-stat-grid">
          <div>
            <strong>{{ fmt(e.sample.counts.transactions) }}</strong
            ><small>{{ l('transactions') }}</small>
          </div>
          <div>
            <strong>{{ fmt(e.sample.metrics.blocked) }}</strong
            ><small>{{ l('blocked') }}</small>
          </div>
          <div>
            <strong>{{ fmt(e.sample.counts.entries) }}</strong
            ><small>{{ l('entries') }}</small>
          </div>
          <div>
            <strong>{{
              fmt(e.sample.balances.filter((r) => r.lost || r.adjustments).length)
            }}</strong
            ><small>{{ l('exceptions') }}</small>
          </div>
        </div>
        <button type="button" @click="e.trace({})">{{ l('trace') }} ↗</button>
      </section>
    </div>
    <div v-if="e.results.length > 1" class="eco-card eco-scroll-x eco-compare">
      <h4>{{ l('compare') }} · {{ basis?.name }} · {{ l('closing') }}</h4>
      <table>
        <thead>
          <tr>
            <th>{{ l('scenario') }}</th>
            <th>{{ l('mean') }}</th>
            <th>Δ {{ l('baseline') }}</th>
            <th>P10</th>
            <th>P50</th>
            <th>P90</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in e.results"
            :key="r.scenario"
            :class="{ chosen: r.scenario === e.viewed }"
            @click="e.viewed = r.scenario"
          >
            <td>
              <button type="button" class="eco-inline" @click="e.viewed = r.scenario">
                {{ e.scenarioName(r.scenario) }}
              </button>
            </td>
            <td>{{ fmt(r.resources[e.focusResource]?.closing.mean) }}</td>
            <td>
              {{
                fmt(
                  (r.resources[e.focusResource]?.closing.mean ?? 0) -
                    (e.results[0]?.resources[e.focusResource]?.closing.mean ?? 0)
                )
              }}
            </td>
            <td>{{ fmt(r.resources[e.focusResource]?.closing.p10) }}</td>
            <td>{{ fmt(r.resources[e.focusResource]?.closing.p50) }}</td>
            <td>{{ fmt(r.resources[e.focusResource]?.closing.p90) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="eco-flex eco-wrap eco-report-tabs">
      <button
        v-for="key in tabs"
        :key="key"
        type="button"
        :aria-pressed="tab === key"
        @click="tab = key"
      >
        {{ l(key) }}
      </button>
    </div>
    <div v-if="tab === 'balances'" class="eco-card eco-scroll-x">
      <p class="eco-muted">{{ l('balanceHint') }}</p>
      <table data-balance-table>
        <thead>
          <tr>
            <th>{{ l('resource') }}</th>
            <th
              v-for="key in [
                'opening',
                'issued',
                'consumed',
                'incoming',
                'outgoing',
                'expired',
                'adjustments',
                'lost',
                'closing',
                'difference'
              ]"
              :key="key"
            >
              {{ l(key) }}
            </th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="b in e.sample.balances" :key="b.resource" :data-balance="b.resource">
            <td>{{ e.resourceName(b.resource) }}</td>
            <td>{{ fmt(b.opening) }}</td>
            <td class="eco-gain">{{ fmt(b.issued) }}</td>
            <td class="eco-cost">{{ fmt(b.consumed) }}</td>
            <td>{{ fmt(b.incoming) }}</td>
            <td>{{ fmt(b.outgoing) }}</td>
            <td>{{ fmt(b.expired) }}</td>
            <td>{{ fmt(b.adjustments) }}</td>
            <td>{{ fmt(b.lost) }}</td>
            <td>
              <b>{{ fmt(b.closing) }}</b>
            </td>
            <td :class="{ 'eco-cost': b.difference }">{{ fmt(b.difference) }}</td>
            <td>
              <button type="button" class="eco-inline" @click="e.trace({ resource: b.resource })">
                {{ l('trace') }} ↗
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else-if="tab === 'distributions' || tab === 'metrics'" class="eco-card eco-scroll-x">
      <select v-if="tab === 'distributions'" v-model="distKey">
        <option v-for="k in ['closing', 'issued', 'consumed']" :key="k" :value="k">
          {{ l(k) }}
        </option>
      </select>
      <table>
        <thead>
          <tr>
            <th>{{ l(tab === 'metrics' ? 'port_metric' : 'resource') }}</th>
            <th v-for="k in ranges" :key="k">{{ statName(k) }}</th>
          </tr>
        </thead>
        <tbody v-if="tab === 'distributions'">
          <tr v-for="(d, id) in e.result.resources" :key="id">
            <td>{{ e.resourceName(String(id)) }}</td>
            <td v-for="k in ranges" :key="k">{{ fmt(d[distKey][k]) }}</td>
          </tr>
        </tbody>
        <tbody v-else>
          <tr v-for="key in metrics" :key="key">
            <td>
              {{ metricName(key) }} <code>{{ key }}</code>
            </td>
            <td v-for="k in ranges" :key="k">{{ fmt(e.result.metrics[key]?.[k]) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else-if="tab === 'actors' && actor" class="eco-split">
      <section class="eco-card eco-stack">
        <div class="eco-flex">
          <select v-model.number="playerId" :aria-label="l('player')">
            <option v-for="a in e.sample.actors" :key="a.owner" :value="a.owner">
              {{ l('player') }} {{ a.owner }} · {{ e.scenarioName(a.policy) }}
            </option>
          </select>
          <button type="button" @click="e.trace({ owner: playerId })">{{ l('trace') }} ↗</button>
        </div>
        <div v-if="boardSize > 0" class="eco-board">
          <div v-for="i in boardSize" :key="i" :class="{ occupied: entitiesAt.has(i - 1) }">
            <template v-if="entitiesAt.has(i - 1)"
              >{{ l('entity_' + entitiesAt.get(i - 1)!.template)
              }}<b> Lv.{{ entitiesAt.get(i - 1)!.level }}</b></template
            >
            <template v-else>{{ i }}</template>
          </div>
        </div>
        <div v-for="u in units.filter((u) => u.state === 'reserve')" :key="u.id">
          {{ l('reserve') }} · {{ l('entity_' + u.template) }} Lv.{{ u.level }}
        </div>
        <h4>{{ l('inventory') }}</h4>
        <div class="eco-tags">
          <span
            v-for="(n, id) in { ...actor.inventory, ...e.sample.world }"
            :key="id"
            class="eco-tag"
            >{{ e.resourceName(String(id)) }} <b>{{ fmt(n) }}</b></span
          >
        </div>
        <h4>{{ l('states') }}</h4>
        <div class="eco-tags">
          <span
            v-for="(n, id) in { ...actor.progress, ...actor.state, ...e.sample.worldState }"
            :key="id"
            class="eco-tag"
            >{{ metricName(String(id)) }} <b>{{ fmt(n) }}</b></span
          >
        </div>
        <details>
          <summary>{{ l('rights') }} · {{ actor.rights.length }}</summary>
          <div class="eco-tags">
            <code v-for="right in actor.rights" :key="right">{{ right }}</code>
          </div>
        </details>
      </section>
      <section class="eco-card eco-scroll-x">
        <h4>{{ l('standings') }}</h4>
        <table v-if="e.sample.standings.length">
          <thead>
            <tr>
              <th>{{ l('scope_period') }}</th>
              <th>{{ l('rank') }}</th>
              <th>{{ l('player') }}</th>
              <th>{{ l('score') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="p in e.sample.standings.slice(-500)"
              :key="p.owner + '-' + p.period"
              :class="{ chosen: p.owner === playerId }"
              @click="playerId = p.owner"
            >
              <td>{{ p.period }}</td>
              <td>{{ p.rank }}</td>
              <td>{{ p.owner }}</td>
              <td>{{ p.score }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else>{{ l('noRanking') }}</p>
        <p v-if="e.sample.standings.length > 500" class="eco-muted">{{ l('last500') }}</p>
      </section>
    </div>
    <section v-else-if="value" class="eco-card eco-scroll-x">
      <h4>{{ l('valuation') }}</h4>
      <p>{{ l('priceHint') }}</p>
      <table v-if="value.totals.length">
        <thead>
          <tr>
            <th>{{ l('basis') }}</th>
            <th>{{ l('opening') }}</th>
            <th>{{ l('issued') }}</th>
            <th>{{ l('consumed') }}</th>
            <th>{{ l('expired') }}</th>
            <th>{{ l('closing') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="v in value.totals" :key="v.basis">
            <td>{{ v.basis }}</td>
            <td>{{ fmt(v.opening) }}</td>
            <td>{{ fmt(v.issued) }}</td>
            <td>{{ fmt(v.consumed) }}</td>
            <td>{{ fmt(v.expired) }}</td>
            <td>{{ fmt(v.closing) }}</td>
          </tr>
        </tbody>
      </table>
      <p>{{ l('unpriced') }} · {{ value.unpriced.map(e.resourceName).join(' / ') || '—' }}</p>
    </section>
  </div>
</template>
