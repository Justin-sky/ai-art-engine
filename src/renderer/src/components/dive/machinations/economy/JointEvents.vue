<script setup lang="ts">
import { useBuildText } from '../build/labels'
import { computed, ref, watch } from 'vue'
import { useEconomy, download } from './studio'
import { fmt, useSimText } from '../simulation/editor'
const e = useEconomy(),
  l = useSimText()
const report = computed(() => e.sample?.simulation)
const owner = ref(0),
  kind = ref(''),
  query = ref(''),
  page = ref(0)
const perPage = 80
const filtered = computed(() => {
  const q = query.value.toLowerCase().trim()
  return (
    report.value?.events.filter(
      (x) =>
        (!owner.value || x.owner === owner.value) &&
        (!kind.value || kind.value === x.kind) &&
        (!q ||
          [x.module, x.action, x.outcome, e.moduleName(x.module), x.transaction ?? ''].some((k) =>
            k.toLowerCase().includes(q)
          ))
    ) ?? []
  )
})
const rows = computed(() => filtered.value.slice(perPage * page.value, perPage * (page.value + 1)))
const players = computed(
  () => report.value?.players.filter((p) => !owner.value || p.owner === owner.value) ?? []
)
const stats = computed(() => Object.keys(report.value?.players[0]?.stats ?? {}))
watch(filtered, () => (page.value = 0))
watch(report, () => (owner.value = 0))
const bt = useBuildText()
const build = computed(() => e.build ?? e.plan.simulation?.snapshot?.build)
function loadoutName(id?: string) {
  return build.value?.loadouts.find((v) => v.id === id)?.name ?? id
}
</script>
<template>
  <div v-if="!report" class="sim-empty">
    {{ e.busy ? e.progress + '%' : l('nothing') }}
    <button v-if="!e.busy" @click="e.run()">{{ l('run') }}</button>
  </div>
  <template v-else>
    <div class="sim-line">
      <h3>{{ l('feedback') }} · {{ report.count }}</h3>
      <select v-if="e.results.length > 1" v-model="e.viewed">
        <option v-for="v in e.results" :key="v.scenario" :value="v.scenario">
          {{ e.scenarioName(v.scenario) }}
        </option>
      </select>
      <select v-model.number="owner" :aria-label="l('participant')">
        <option :value="0">{{ l('participant') }} · {{ l('all') }}</option>
        <option v-for="p in report.players" :key="p.owner" :value="p.owner">#{{ p.owner }}</option>
      </select>
      <button @click="download(e.plan.id + '.simulation.json', JSON.stringify(report, null, 2))">
        ↓ JSON
      </button>
    </div>
    <p class="sim-note">
      {{ l('trace') }} · {{ l('model') }}
      {{ l(report.sources.numerical === 'off' ? 'unset' : report.sources.numerical) }} ·
      {{ l('mechanics') }}
      {{ l(report.sources.mechanics === 'off' ? 'unset' : report.sources.mechanics) }}
      <span v-if="report.sources.build"> · {{ bt('build') }} {{ l(report.sources.build) }}</span>
    </p>
    <div class="sim-scroll">
      <table class="sim-table">
        <thead>
          <tr>
            <th>{{ l('participant') }}</th>
            <th>{{ l('budget') }}</th>
            <th v-for="key in stats" :key="key">{{ key }}</th>
            <th>{{ l('pity') }}</th>
            <th>{{ l('decision') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in players" :key="p.owner">
            <td>#{{ p.owner }} {{ loadoutName(p.loadout) }}</td>
            <td>{{ fmt(p.budgetSpent) }}</td>
            <td v-for="key in stats" :key="key" class="sim-value">{{ fmt(p.stats[key]) }}</td>
            <td>
              {{
                Object.entries(p.pity)
                  .map(([k, v]) => k + ' × ' + v.misses + (v.guaranteed ? ' ✓' : ''))
                  .join(' · ') || '—'
              }}
            </td>
            <td>
              {{
                Object.entries(p.decisions)
                  .map(([k, v]) => k + ' × ' + fmt(v))
                  .join(' · ') || '—'
              }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="sim-line">
      <select v-model="kind" :aria-label="l('event')">
        <option value="">{{ l('event') }} · {{ l('all') }}</option>
        <option v-for="k in ['mechanics', 'process', 'drop', 'decision']" :key="k" :value="k">
          {{ l(k) }}
        </option>
      </select>
      <input type="search" v-model="query" :placeholder="l('filter')" /><span class="grow" />
      <button :disabled="!page" @click="page--">{{ l('previous') }}</button>
      <span>{{ page + 1 }} / {{ Math.max(1, Math.ceil(filtered.length / perPage)) }}</span>
      <button :disabled="(page + 1) * perPage >= filtered.length" @click="page++">
        {{ l('next') }}
      </button>
    </div>
    <p v-if="report.truncated" class="sim-note">{{ l('truncated') }}</p>
    <div v-if="rows.length" class="sim-scroll">
      <table class="sim-table">
        <thead>
          <tr>
            <th>{{ l('stepTime') }}</th>
            <th>{{ l('participant') }}</th>
            <th>{{ l('module') }}</th>
            <th>{{ l('event') }}</th>
            <th>{{ l('action') }}</th>
            <th>{{ l('outcome') }}</th>
            <th>{{ l('detail') }}</th>
            <th>{{ l('transactions') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(x, i) in rows" :key="i">
            <td>{{ x.tick }}</td>
            <td>#{{ x.owner }}</td>
            <td>{{ e.moduleName(x.module) }}</td>
            <td>{{ l(x.kind) }}</td>
            <td>{{ x.action }}</td>
            <td>{{ x.outcome }}</td>
            <td>
              <code>{{
                Object.entries(x.detail)
                  .map(([k, v]) => k + ' = ' + (typeof v === 'number' ? fmt(v) : v))
                  .join(' · ')
              }}</code>
            </td>
            <td>
              <button v-if="x.transaction" :title="l('explain')" @click="e.explain(x.transaction)">
                ↗</button
              ><button v-if="x.transaction" @click="e.trace({ transaction: x.transaction })">
                #{{ x.transaction }} →
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else class="sim-empty">{{ l('none') }}</div>
  </template>
</template>
