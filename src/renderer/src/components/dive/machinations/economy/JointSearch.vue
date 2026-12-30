<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  applyParameters,
  type SearchSpec,
  type SearchGoal,
  type SearchPoint
} from '@shared/gameAssets/simulation/optimize'
import { useEconomy, download, copy } from './studio'
import { useSimText, number, fmt } from '../simulation/editor'
const e = useEconomy(),
  l = useSimText()
const stats = ['mean', 'min', 'p10', 'p50', 'p90', 'max']
const axes = ref(
  (e.searchResult?.spec.axes ?? []).map((x) => ({ key: x.key, raw: x.values.join(', ') }))
)
const goals = ref<SearchGoal[]>(copy(e.searchResult?.spec.goals ?? []))
function axis() {
  const q = e.plan.params.find((p) => !axes.value.some((a) => a.key === p.key))
  if (!q) return
  const step = q.step ?? Math.max(0.01, Math.abs(q.value) * 0.1)
  axes.value.push({
    key: q.key,
    raw: [q.value - step, q.value, q.value + step]
      .filter((n) => n >= (q.min ?? -Infinity) && n <= (q.max ?? Infinity))
      .map((n) => Number(n.toPrecision(10)))
      .join(', ')
  })
}
function goal() {
  const k = e.plan.resources[0]?.id
  goals.value.push({
    key: k ?? Object.keys(e.result?.metrics ?? {})[0] ?? '',
    kind: k ? 'balance' : 'metric',
    stat: 'mean',
    target: 0
  })
}
if (!axes.value.length) axis()
if (!goals.value.length) goal()
const spec = computed<SearchSpec>(() => ({
  axes: axes.value.map((a) => ({
    key: a.key,
    values: [
      ...new Set(
        a.raw
          .trim()
          .split(/[,\s，]+/)
          .filter(Boolean)
          .map(Number)
      )
    ]
  })),
  goals: goals.value
}))
const count = computed(() => spec.value.axes.reduce((n, q) => n * q.values.length, 1))
const invalid = computed(
  () =>
    !axes.value.length ||
    !goals.value.length ||
    !count.value ||
    count.value > 256 ||
    spec.value.axes.some((a) => a.values.some((n) => !Number.isFinite(n)))
)
const report = computed(() =>
  e.searchResult && JSON.stringify(e.searchResult.spec) === JSON.stringify(spec.value)
    ? e.searchResult
    : undefined
)
function apply(row: SearchPoint) {
  const scenario = report.value?.scenario
  if (!scenario) return
  e.edit((p) => Object.assign(p, applyParameters(p, scenario, row.params)))
}
watch(
  () => e.plan.id,
  () => {
    axes.value = []
    goals.value = []
    axis()
    goal()
  }
)
</script>
<template>
  <div class="sim-line">
    <h3>{{ l('search') }} · {{ e.scenarioName(e.scenario) }}</h3>
    <span>{{ count }} {{ l('combos') }}</span>
    <button
      v-if="report"
      @click="download(e.plan.id + '.search.json', JSON.stringify(report, null, 2))"
    >
      ↓ JSON
    </button>
    <button v-if="e.busy" @click="e.cancel">{{ l('stop') }} · {{ e.progress }}%</button>
    <button
      v-else
      class="sim-primary"
      :disabled="invalid"
      data-search-params
      @click="e.run('experiment', undefined, spec)"
    >
      ▶ {{ l('search') }}
    </button>
  </div>
  <p class="sim-note">{{ e.plan.params.length ? l('searchHelp') : l('noParams') }}</p>
  <section class="sim-card sim-stack">
    <div class="sim-line">
      <h3>{{ l('axis') }}</h3>
      <button :disabled="axes.length >= Math.min(e.plan.params.length, 4)" @click="axis">
        ＋ {{ l('axis') }}
      </button>
    </div>
    <div v-for="(a, i) in axes" :key="i" class="sim-line">
      <select v-model="a.key" :aria-label="l('parameter')">
        <option v-for="p in e.plan.params" :key="p.key" :value="p.key">
          {{ p.name }} · {{ p.key }}
        </option>
      </select>
      <input class="grow mono" :aria-label="l('candidates')" v-model="a.raw" />
      <button class="danger" :title="l('remove')" @click="axes.splice(i, 1)">×</button>
    </div>
  </section>
  <datalist id="sim-metrics">
    <option v-for="(_, k) in e.result?.metrics" :key="k" :value="k" />
  </datalist>
  <section class="sim-card sim-stack">
    <div class="sim-line">
      <h3>{{ l('goal') }}</h3>
      <button :disabled="goals.length >= 16" @click="goal">＋ {{ l('goal') }}</button>
    </div>
    <div v-for="(g, i) in goals" :key="i" class="sim-line">
      <div class="grow sim-fields">
        <label
          >{{ l('metric')
          }}<select
            v-model="g.kind"
            @change="
              g.key =
                g.kind === 'metric'
                  ? (Object.keys(e.result?.metrics ?? {})[0] ?? '')
                  : (e.plan.resources[0]?.id ?? '')
            "
          >
            <option v-for="k in ['balance', 'issued', 'consumed', 'metric']" :key="k" :value="k">
              {{ l(k) }}
            </option>
          </select></label
        >
        <label v-if="g.kind === 'metric'"
          >{{ l('id') }}<input class="mono" v-model="g.key" list="sim-metrics"
        /></label>
        <label v-else
          >{{ l('resource')
          }}<select v-model="g.key">
            <option v-for="p in e.plan.resources" :key="p.id" :value="p.id">
              {{ p.name }} · {{ p.id }}
            </option>
          </select></label
        >
        <label
          >{{ l('stat')
          }}<select v-model="g.stat">
            <option v-for="s in stats" :key="s" :value="s">{{ s }}</option>
          </select></label
        >
        <label>{{ l('goal') }}<input type="number" step="any" v-model.number="g.target" /></label>
        <label v-for="key in ['weight', 'scale', 'min', 'max'] as const" :key="key"
          >{{ l(key)
          }}<input type="number" :value="g[key]" step="any" @change="g[key] = number($event)"
        /></label>
      </div>
      <button class="danger" :title="l('remove')" @click="goals.splice(i, 1)">×</button>
    </div>
  </section>
  <div v-if="report" class="sim-scroll">
    <table class="sim-table">
      <thead>
        <tr>
          <th>{{ l('parameter') }}</th>
          <th v-for="(g, i) in report.spec.goals" :key="i">{{ g.key }} · {{ g.stat ?? 'mean' }}</th>
          <th>{{ l('loss') }}</th>
          <th>{{ l('outcome') }}</th>
          <th>{{ l('actions') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, i) in report.points" :key="i">
          <td>
            <code>{{
              Object.entries(row.params)
                .map(([k, v]) => k + ' = ' + fmt(v))
                .join(' · ')
            }}</code>
          </td>
          <td v-for="(v, j) in row.values" :key="j">{{ fmt(v) }}</td>
          <td>{{ fmt(row.loss) }}</td>
          <td>{{ l(row.feasible ? 'feasible' : 'infeasible') }}</td>
          <td>
            <button :disabled="!row.feasible" @click="apply(row)">{{ l('applyParams') }}</button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
