<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { traceEntries, journalCsv } from '@shared/gameAssets/economy/analysis'
import { subtree } from '@shared/gameAssets/economy/plan'
import { download, fmt, useEconomy } from './studio'

const e = useEconomy()
const { l } = e
const mode = ref<'journal' | 'events'>('journal')
const blocked = ref(false)
const page = ref(1)
const limit = 75
const actions = computed(() => {
  const index = new Map(e.plan.rules.map((r) => [r.id, r.name]))
  for (const t of e.plan.milestones)
    index.set(
      'grant.' + t.id,
      l('track_' + (t.track ?? 'achievement')) + (t.track === 'rank' ? ' ≤ ' : ' ≥ ') + t.threshold
    )
  return index
})
function actionName(action: string) {
  const delayed = action.endsWith('.deliver')
  const name = actions.value.get(delayed ? action.slice(0, -8) : action)
  return name ? name + (delayed ? ' · ' + l('out') : '') : action
}
const journal = computed(() => (e.sample ? traceEntries(e.plan, e.sample, e.filter) : []))
const events = computed(() => {
  const a = e.filter
  const ids = a.module ? subtree(e.plan, a.module) : undefined
  return (e.sample?.events ?? []).filter(
    (row) =>
      (a.owner == null || row.owner === a.owner) &&
      (a.period == null || row.period === a.period) &&
      (a.run == null || a.run === row.run) &&
      (!ids || ids.has(row.module)) &&
      (!blocked.value || row.outcome === 'blocked')
  )
})
const total = computed(() =>
  mode.value === 'journal' ? journal.value.length : events.value.length
)
const pages = computed(() => Math.max(1, Math.ceil(total.value / limit)))
const start = computed(() => (page.value - 1) * limit)
const periods = computed(() =>
  Array.from(
    {
      length: Math.min(
        1000,
        Math.ceil(
          e.plan.settings.ticks / (e.plan.settings.ticksPerDay * e.plan.settings.daysPerPeriod)
        )
      )
    },
    (_, i) => i + 1
  )
)
const runs = computed(() => [...new Set(e.sample?.journal.map((r) => r.run))].sort((a, b) => a - b))
watch(
  () => [JSON.stringify(e.filter), e.sample, mode.value, blocked.value],
  () => {
    page.value = 1
  }
)
function exportRows() {
  if (e.sample) download(e.plan.id + '-journal.csv', journalCsv(e.plan, e.sample, e.filter))
}
function reset() {
  e.filter = {}
  blocked.value = false
}
</script>
<template>
  <div v-if="!e.sample || e.lastMode === 'summary'" class="eco-blank">
    <h3>{{ l('noDetails') }}</h3>
    <p>{{ l('detailsHint') }}</p>
    <button type="button" class="eco-primary" @click="e.run('single')">▶ {{ l('single') }}</button>
  </div>
  <div v-else class="eco-journal eco-pad">
    <div class="eco-section-top">
      <div>
        <div class="eco-kicker">
          {{ l('sample') }} · {{ e.scenarioName(e.result!.scenario) }} · {{ l('seed') }}
          {{ e.sample.seed }}
        </div>
        <h3>{{ l('ledger') }} · {{ total }}</h3>
      </div>
      <div class="eco-flex">
        <button type="button" :aria-pressed="mode === 'journal'" @click="mode = 'journal'">
          {{ l('postings') }}
        </button>
        <button type="button" :aria-pressed="mode === 'events'" @click="mode = 'events'">
          {{ l('events') }}
        </button>
        <button v-if="mode === 'journal'" type="button" @click="exportRows">↓ CSV</button>
      </div>
    </div>
    <p v-if="e.sample.truncated" class="eco-warning">{{ l('truncated') }}</p>
    <div class="eco-filters eco-flex eco-wrap">
      <select v-model="e.filter.module" :aria-label="l('module')">
        <option :value="undefined">{{ l('allModules') }}</option>
        <option v-for="m in e.plan.modules" :key="m.id" :value="m.id">{{ m.name }}</option>
      </select>
      <select v-model="e.filter.owner" :aria-label="l('owner')">
        <option :value="undefined">{{ l('allOwners') }}</option>
        <option value="world">{{ l('scope_world') }}</option>
        <option v-for="a in e.sample.actors" :key="a.owner" :value="a.owner">
          {{ l('player') }} {{ a.owner }}
        </option>
      </select>
      <select v-model="e.filter.period" :aria-label="l('scope_period')">
        <option :value="undefined">{{ l('allPeriods') }}</option>
        <option v-for="p in periods" :key="p" :value="p">{{ l('scope_period') }} {{ p }}</option>
      </select>
      <select v-model="e.filter.run" :aria-label="l('scope_run')">
        <option :value="undefined">{{ l('allRuns') }}</option>
        <option v-for="n in runs" :key="n" :value="n">{{ l('scope_run') }} {{ n }}</option>
      </select>
      <template v-if="mode === 'journal'">
        <select v-model="e.filter.resource" :aria-label="l('resource')">
          <option :value="undefined">{{ l('allResources') }}</option>
          <option v-for="r in e.plan.resources" :key="r.id" :value="r.id">{{ r.name }}</option>
        </select>
        <select v-model="e.filter.kind" :aria-label="l('kind')">
          <option :value="undefined">{{ l('allKinds') }}</option>
          <option
            v-for="k in ['issue', 'consume', 'transfer', 'expire', 'reconcile']"
            :key="k"
            :value="k"
          >
            {{ l('entry_' + k) }}
          </option>
        </select>
        <label class="eco-check"
          ><input v-model="e.filter.related" type="checkbox" />{{ l('related') }}</label
        >
        <button v-if="e.filter.transaction" type="button" @click="delete e.filter.transaction">
          #{{ e.filter.transaction }} ×
        </button>
      </template>
      <label v-else class="eco-check"
        ><input v-model="blocked" type="checkbox" />{{ l('onlyBlocked') }}</label
      >
      <button type="button" @click="reset">{{ l('clear') }}</button>
    </div>
    <div class="eco-table-view">
      <table v-if="mode === 'journal'" data-journal>
        <thead>
          <tr>
            <th>#</th>
            <th>{{ l('step') }}</th>
            <th>{{ l('time') }}</th>
            <th>{{ l('owner') }}</th>
            <th>{{ l('module') }}</th>
            <th>{{ l('action') }}</th>
            <th>{{ l('resource') }}</th>
            <th>{{ l('kind') }}</th>
            <th>{{ l('before') }}</th>
            <th>Δ</th>
            <th>{{ l('after') }}</th>
            <th>{{ l('lost') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in journal.slice(start, start + limit)" :key="r.sequence">
            <td>
              <button
                type="button"
                class="eco-inline"
                @click="e.filter = { transaction: r.transaction, related: true }"
              >
                #{{ r.transaction }}
              </button>
            </td>
            <td>{{ r.tick }}</td>
            <td :title="r.scopeId">{{ r.period }} / {{ r.day }} / {{ r.run }} / {{ r.wave }}</td>
            <td>
              {{ r.owner }}<span v-if="r.counterpart"> ⇄ {{ r.counterpart }}</span>
            </td>
            <td>
              <button type="button" class="eco-inline" @click="e.viewModule(r.module)">
                {{ e.moduleName(r.module) }}
              </button>
            </td>
            <td>
              <button
                type="button"
                class="eco-inline"
                data-explain
                :title="r.action"
                @click="e.explain(r.transaction)"
              >
                {{ actionName(r.action) }} ↗
              </button>
            </td>
            <td>{{ e.resourceName(r.resource) }}</td>
            <td>{{ l('entry_' + r.kind) }}</td>
            <td>{{ fmt(r.before) }}</td>
            <td :class="r.delta < 0 ? 'eco-cost' : 'eco-gain'">
              {{ r.delta > 0 ? '+' : '' }}{{ fmt(r.delta) }}
            </td>
            <td>{{ fmt(r.after) }}</td>
            <td>{{ fmt(r.lost) }}</td>
          </tr>
        </tbody>
      </table>
      <table v-else>
        <thead>
          <tr>
            <th>{{ l('step') }}</th>
            <th>{{ l('time') }}</th>
            <th>{{ l('owner') }}</th>
            <th>{{ l('module') }}</th>
            <th>{{ l('action') }}</th>
            <th>{{ l('outcome') }}</th>
            <th>{{ l('detail') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in events.slice(start, start + limit)" :key="i">
            <td>{{ r.tick }}</td>
            <td>{{ r.period }} / {{ r.day }} / {{ r.run }} / {{ r.wave }}</td>
            <td>{{ r.owner }}</td>
            <td>{{ e.moduleName(r.module) }}</td>
            <td :title="r.action">{{ actionName(r.action) }}</td>
            <td :class="{ 'eco-cost': r.outcome === 'blocked' }">
              {{ l('outcome_' + r.outcome) }}
            </td>
            <td>{{ r.detail || '—' }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="!total" class="eco-blank">{{ l('noEntries') }}</p>
    </div>
    <div class="eco-flex">
      <small>{{ l('journalHint') }}</small
      ><span class="eco-fill" />
      <button type="button" :disabled="page <= 1" @click="page--">‹</button>
      <span>{{ page }} / {{ pages }}</span>
      <button type="button" :disabled="page >= pages" @click="page++">›</button>
    </div>
  </div>
</template>
