<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { applyParameters } from '@shared/gameAssets/simulation/optimize'
import { parameters } from '@shared/gameAssets/economy/plan'
import type { BalanceSpec } from '@shared/gameAssets/simulation/balance'
import { fmt, useSimText } from '../simulation/editor'
import { useEconomy, download } from './studio'
import BalancePlot from './BalancePlot.vue'
const e = useEconomy(),
  l = useSimText()
const scenario = computed(() => e.plan.scenarios.find((x) => x.id === e.scenario))
const defaults = computed(() => parameters(e.plan, scenario.value))
const resource = ref(e.comparison?.spec.resource || e.focusResource)
const owner = ref(e.comparison?.spec.owner ?? 0)
const target = ref(e.comparison?.spec.target ?? 1)
const changes = ref(
  Object.entries(e.comparison?.spec.params ?? {}).map(([key, value]) => ({ key, value }))
)
function original(key: string) {
  if (!scenario.value?.cohorts) return fmt(defaults.value[key])
  const a = scenario.value.cohorts.map(
    (g) =>
      parameters(
        e.plan,
        e.plan.scenarios.find((s) => s.id === g.scenario)
      )[key]
  )
  return [...new Set(a)].map(fmt).join(' / ')
}
function add() {
  const q = e.plan.params.find((x) => !changes.value.some((c) => c.key === x.key))
  if (q) changes.value.push({ key: q.key, value: defaults.value[q.key] ?? q.value })
}
if (!changes.value.length) add()
const comparisons = ['totals', 'issued', 'consumed', 'expired', 'metrics'] as const
const column = ref<(typeof comparisons)[number]>('totals'),
  metric = computed(() => column.value === 'metrics'),
  changedOnly = ref(true),
  query = ref(''),
  page = ref(0)
const player = computed(
  () => e.plan.resources.find((r) => r.id === resource.value)?.scope !== 'world'
)
watch(player, (ok) => {
  if (!ok) owner.value = 0
})
watch(
  () => e.plan.id,
  () => {
    resource.value = e.focusResource
    changes.value = []
    owner.value = 0
    add()
  }
)
const spec = computed<BalanceSpec>(() => ({
  resource: resource.value,
  target: target.value,
  owner: owner.value || undefined,
  params: Object.fromEntries(changes.value.map((x) => [x.key, x.value]))
}))
const report = computed(() =>
  e.comparison && JSON.stringify(spec.value) === JSON.stringify(e.comparison.spec)
    ? e.comparison
    : undefined
)
const invalid = computed(
  () =>
    !resource.value ||
    !changes.value.length ||
    target.value <= 0 ||
    !Number.isFinite(target.value) ||
    changes.value.some((c) => !Number.isFinite(c.value) || !Object.hasOwn(defaults.value, c.key)) ||
    Object.keys(spec.value.params).length !== changes.value.length
)
const rows = computed(
  () =>
    report.value?.[column.value].filter(
      (v) =>
        (!changedOnly.value || v.increased + v.decreased > 0) &&
        [v.key, e.resourceName(v.key)]
          .join(' ')
          .toLowerCase()
          .includes(query.value.toLowerCase().trim())
    ) ?? []
)
const size = 50
watch(rows, () => (page.value = 0))
const pct = (v: number) => Number((v * 100).toFixed(2)) + '%'
const status = computed(() => {
  const r = report.value
  if (!r) return []
  const h = r.reached
  return [
    { label: l('reach'), a: pct(h.a / r.runs), b: pct(h.b / r.runs) },
    { label: l('firstReach'), a: fmt(h.firstA?.p50), b: fmt(h.firstB?.p50) },
    { label: l('balance') + ' · ' + l('avg'), a: fmt(r.closing.a.mean), b: fmt(r.closing.b.mean) },
    { label: l('dry'), a: pct(r.emptyFraction.a.mean), b: pct(r.emptyFraction.b.mean) }
  ]
})
function adopt() {
  const r = report.value
  if (r) e.edit((p) => Object.assign(p, applyParameters(p, r.scenario, r.spec.params)))
}
</script>
<template>
  <section class="sim-stack" data-balance-lab>
    <div class="sim-line">
      <h3>{{ l('compare') }} · {{ e.scenarioName(e.scenario) }}</h3>
      <span
        >{{ e.plan.settings.runs }} {{ l('paired') }} · {{ l('seed') }}
        {{ e.plan.settings.seed }}</span
      >
      <button
        :disabled="invalid || e.busy"
        class="sim-primary"
        data-run-ab
        @click="e.balance(spec)"
      >
        ▶ {{ l('runCompare') }}
      </button>
    </div>
    <p class="sim-note">{{ e.plan.params.length ? l('trialHelp') : l('noParams') }}</p>
    <div v-if="scenario?.cohorts" class="sim-tip">{{ l('multiCohort') }}</div>
    <div class="sim-card sim-stack">
      <div class="sim-fields">
        <label
          >{{ l('resource')
          }}<select v-model="resource" data-ab-resource>
            <option v-for="r in e.plan.resources" :key="r.id" :value="r.id">
              {{ r.name }} · {{ r.id }}
            </option>
          </select></label
        >
        <label
          >{{ l('wallet')
          }}<select data-ab-owner v-model.number="owner" :disabled="!player">
            <option :value="0">{{ l('totalWallet') }}</option>
            <option v-for="id in e.plan.settings.players" :key="id" :value="id">#{{ id }}</option>
          </select></label
        >
        <label
          >{{ l('goal')
          }}<input v-model.number="target" type="number" min="0" step="any" data-ab-target
        /></label>
      </div>
      <div class="sim-line">
        <strong>{{ l('changedVars') }}</strong
        ><span class="grow" /><button
          :disabled="changes.length >= e.plan.params.length"
          @click="add"
        >
          ＋ {{ l('parameter') }}
        </button>
      </div>
      <div v-for="(v, i) in changes" :key="i" class="sim-line">
        <select
          class="insight-selector"
          v-model="v.key"
          data-ab-param
          @change="v.value = defaults[v.key] ?? 0"
        >
          <option
            v-for="p in e.plan.params"
            :key="p.key"
            :value="p.key"
            :disabled="v.key !== p.key && changes.some((c) => c.key === p.key)"
          >
            {{ p.name }} · {{ p.key }} · {{ l(p.evidence) }}
          </option>
        </select>
        <span class="insight-chip">A · {{ original(v.key) }}</span> → B
        <input
          type="number"
          step="any"
          v-model.number="v.value"
          data-ab-value
          :aria-label="l('changeTo')"
        />
        <small class="sim-note"
          >{{ e.plan.params.find((x) => x.key === v.key)?.min ?? '−∞' }} …
          {{ e.plan.params.find((x) => x.key === v.key)?.max ?? '+∞' }}</small
        >
        <span class="grow" /><button class="danger" @click="changes.splice(i, 1)">×</button>
      </div>
    </div>
    <template v-if="report">
      <div class="sim-line">
        <h3>{{ e.resourceName(report.spec.resource) }} · {{ l('outcome') }}</h3>
        <button @click="download(e.plan.id + '.balance.json', JSON.stringify(report, null, 2))">
          ↓ JSON
        </button>
        <button @click="adopt">{{ l('adopt') }}</button>
      </div>
      <div class="sim-cards">
        <div v-for="m in status" :key="m.label" class="sim-card sim-stack">
          <strong>{{ m.label }}</strong>
          <div class="sim-line">
            <span style="color: var(--eco-blue)">A {{ m.a }}</span> →
            <span class="sim-value">B {{ m.b }}</span>
          </div>
        </div>
      </div>
      <div class="sim-line">
        <span
          v-for="k in ['both', 'onlyA', 'onlyB', 'neither'] as const"
          :key="k"
          class="insight-chip"
          >{{ l(k) }} · {{ report.reached[k] }}</span
        >
        <small>{{ l('pairedTicks') }} · {{ fmt(report.reached.paired?.mean) }}</small>
      </div>
      <BalancePlot :report="report" />
      <p class="sim-note">{{ l('allWalletNote') }}</p>
      <div class="sim-line">
        <button
          v-for="k in comparisons"
          :key="k"
          :data-impact="k"
          :class="{ active: column === k }"
          @click="column = k"
        >
          {{ l(k === 'metrics' ? 'metric' : k === 'totals' ? 'allTotals' : k) }}
        </button>
        <input v-model="query" type="search" :placeholder="l('filter')" />
        <label class="joint-check"
          ><input type="checkbox" v-model="changedOnly" />{{ l('changedOnly') }}</label
        >
        <span class="grow" />
        <button :disabled="!page" @click="page--">‹</button>{{ page + 1 }} /
        {{ Math.max(1, Math.ceil(rows.length / size))
        }}<button :disabled="(page + 1) * size >= rows.length" @click="page++">›</button>
      </div>
      <div v-if="rows.length" class="sim-scroll">
        <table class="sim-table" data-ab-out>
          <thead>
            <tr>
              <th>{{ l('name') }}</th>
              <th class="num">A · {{ l('avg') }}</th>
              <th class="num">B · {{ l('avg') }}</th>
              <th class="num">{{ l('pairedChange') }}</th>
              <th class="num">Δ P10 / P50 / P90</th>
              <th class="num">{{ l('upDown') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="v in rows.slice(page * size, (page + 1) * size)" :key="v.key">
              <td>{{ metric ? v.key : e.resourceName(v.key) + ' · ' + v.key }}</td>
              <td class="num">{{ fmt(v.a.mean) }}</td>
              <td class="num">{{ fmt(v.b.mean) }}</td>
              <td class="num" :class="v.difference.mean < 0 ? 'neg' : 'pos'">
                {{ fmt(v.difference.mean) }}
              </td>
              <td class="num">
                {{ fmt(v.difference.p10) }} / {{ fmt(v.difference.p50) }} /
                {{ fmt(v.difference.p90) }}
              </td>
              <td class="num">{{ v.increased }} / {{ v.unchanged }} / {{ v.decreased }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="sim-empty">{{ l('none') }}</p>
    </template>
  </section>
</template>
