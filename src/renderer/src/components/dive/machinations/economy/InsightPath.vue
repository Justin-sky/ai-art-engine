<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { subtree, rulePorts, modulePath, parameters } from '@shared/gameAssets/economy/plan'
import { numericalDependencies, processReferences } from '@shared/gameAssets/simulation/probe'
import { useEconomy } from './studio'
import { fmt, useSimText } from '../simulation/editor'
import InsightSources from './InsightSources.vue'
const e = useEconomy(),
  l = useSimText()
const filter = ref(''),
  res = ref(''),
  activity = ref<'all' | 'ran' | 'waiting'>('all')
const focus = computed(() => e.plan.rules.find((r) => r.id === e.focusAction))
const module = ref(focus.value?.module ?? (e.selected || e.root))
const scope = computed(() => subtree(e.plan, module.value))
const p = computed(() => e.plan.simulation)
const doc = computed(() => e.numbers ?? p.value?.snapshot?.numerical)
const ports = computed(() => new Map(e.plan.rules.map((r) => [r.id, rulePorts(e.plan, r)])))
const entries = computed(
  () =>
    e.sample?.journal.filter(
      (v) => scope.value.has(v.module) && (!res.value || v.resource === res.value)
    ) ?? []
)
const baseAction = (action: string) => action.replace(/\.(deliver|failure)$/, '')
const transactions = computed(() => {
  type Row = { transaction: string; action: string; tick: number; owner: number | string }
  const txs = new Map<string, Row>()
  for (const entry of entries.value)
    if (!txs.has(entry.transaction)) txs.set(entry.transaction, entry)
  for (const v of e.sample?.events ?? []) {
    if (!v.transaction || !scope.value.has(v.module) || txs.has(v.transaction)) continue
    if (
      res.value &&
      !ports.value
        .get(baseAction(v.action))
        ?.some((a) => a.kind === 'resource' && a.key === res.value)
    )
      continue
    txs.set(v.transaction, { ...v, transaction: v.transaction })
  }
  return [...txs.values()].sort((a, b) => Number(a.transaction) - Number(b.transaction))
})
const touched = computed(() => new Set(transactions.value.map((x) => baseAction(x.action))))
const attempts = computed(() => {
  const list = (e.sample?.events ?? []).filter((x) => baseAction(x.action) === id.value)
  return {
    succeeded: list.filter(
      (x) => x.transaction && !x.action.endsWith('.failure') && !x.action.endsWith('.deliver')
    ).length,
    failedCheck: list.filter((x) => x.action.endsWith('.failure')).length,
    ignored: list.filter((x) => x.outcome === 'ignored').length,
    blocked: list.filter((x) => x.outcome === 'blocked').length,
    duplicateReceipt: list.filter((x) => x.outcome === 'duplicate').length
  }
})
const rules = computed(() =>
  e.plan.rules.filter(
    (r) =>
      scope.value.has(r.module) &&
      (!res.value ||
        ports.value.get(r.id)?.some((x) => x.kind === 'resource' && x.key === res.value)) &&
      (!e.sample ||
        activity.value === 'all' ||
        (activity.value === 'ran') === touched.value.has(r.id)) &&
      [r.name, r.id, r.source, e.moduleName(r.module)]
        .join(' ')
        .toLowerCase()
        .includes(filter.value.toLowerCase().trim())
  )
)
const rule = computed(() => rules.value.find((r) => r.id === e.focusAction) ?? rules.value[0])
const id = computed(() => rule.value?.id)
const link = computed(() => p.value?.processes?.find((a) => !!a.rule && a.rule === id.value))
const proc = computed(() => doc.value?.processes.find((a) => a.id === link.value?.process))
const pool = computed(() => p.value?.drops?.find((d) => d.rule === id.value))
const policy = computed(() =>
  p.value?.policies?.find((a) => a.options.some((x) => x.rule === id.value))
)
const inputs = computed(
  () => ports.value.get(id.value ?? '')?.filter((q) => q.direction === 'in') ?? []
)
const writes = computed(
  () => ports.value.get(id.value ?? '')?.filter((q) => q.direction === 'out') ?? []
)
const variables = computed(() => [
  ...new Set([...inputs.value.map((q) => q.key), ...writes.value.map((q) => q.key)])
])
const targets = computed(() => [
  id.value ?? '',
  rule.value?.module ?? '',
  ...variables.value,
  ...params.value.map((p) => p.key),
  ...numeric.value.flatMap((n) => [n.id, ...(n.table ? [n.table.split('.')[0]!] : [])])
])
const params = computed(() => {
  const r = rule.value
  const f = [
    r?.when,
    ...(r?.postings.map((v) => v.amount) ?? []),
    ...(r?.effects?.map((v) => v.value) ?? []),
    ...Object.values(link.value?.inputs ?? {}),
    ...Object.values(link.value?.opponent?.inputs ?? {}),
    ...Object.values(p.value?.inputs ?? {}).filter((_, i) =>
      numeric.value.some((v) => v.id === Object.keys(p.value?.inputs ?? {})[i])
    )
  ]
  const vars = new Set(
    f.flatMap((v) => (typeof v === 'string' ? (v.match(/[a-zA-Z_][a-zA-Z_0-9]*/g) ?? []) : []))
  )
  const config = parameters(
    e.plan,
    e.plan.scenarios.find((x) => x.id === e.scenario)
  )
  return e.plan.params.filter((q) => vars.has(q.key)).map((q) => ({ ...q, value: config[q.key] }))
})
const numeric = computed(() => {
  if (!doc.value) return []
  const keys = inputs.value.map((q) => p.value?.outputs?.[q.key]).filter((k): k is string => !!k)
  const process = proc.value
  if (process) keys.push(...processReferences(process))
  return numericalDependencies(e.plan, doc.value, {}, keys)
})
const next = computed(() =>
  e.plan.rules.filter(
    (r) =>
      r.id !== id.value &&
      ports.value
        .get(r.id)
        ?.some(
          (k) =>
            k.direction === 'in' && writes.value.some((w) => w.kind === k.kind && w.key === k.key)
        )
  )
)
const hits = computed(() =>
  transactions.value.filter(
    (x) => !id.value || x.action.replace(/\.(deliver|failure)$/, '') === id.value
  )
)
const driverRows = computed(() =>
  transactions.value.filter((x) => !ports.value.has(x.action.replace(/\.(deliver|failure)$/, '')))
)
const path = computed(() => modulePath(e.plan, rule.value?.module ?? module.value))
function open(id: string) {
  const q = e.plan.rules.find((r) => r.id === id)
  if (!q) return
  module.value = q.module
  e.focusAction = id
  filter.value = ''
  res.value = ''
  activity.value = 'all'
}
watch(
  () => e.focusAction,
  (id) => {
    if (id && !rules.value.some((q) => q.id === id)) open(id)
  }
)
</script>
<template>
  <section class="sim-stack">
    <p class="sim-note">{{ l('insightHelp') }}</p>
    <div class="sim-line">
      <select v-model="module" data-analysis-module :aria-label="l('module')">
        <option v-for="m in e.plan.modules" :key="m.id" :value="m.id">
          {{ m.name }} · {{ m.id }}
        </option>
      </select>
      <select v-model="res" :aria-label="l('resource')">
        <option value="">{{ l('resource') }} · {{ l('all') }}</option>
        <option v-for="x in e.plan.resources" :key="x.id" :value="x.id">
          {{ x.name }} · {{ x.id }}
        </option>
      </select>
      <input v-model="filter" :placeholder="l('filter')" type="search" />
      <select
        v-model="activity"
        :aria-label="l('runFilter')"
        :disabled="!e.sample"
        data-activity-filter
      >
        <option value="all">{{ l('anyStatus') }}</option>
        <option value="ran">{{ l('sampleCoverage') }}</option>
        <option value="waiting">{{ l('sampleWaiting') }}</option>
      </select>
      <span class="grow" /><button @click="e.viewModule(module)">{{ l('viewModule') }}</button>
      <button :disabled="!e.sample" @click="e.trace({ module, resource: res || undefined })">
        {{ l('viewLedger') }}
      </button>
    </div>
    <div class="sim-cards">
      <div class="sim-card">
        <small>{{ l('rule') }}</small>
        <div class="sim-value">{{ rules.length }}</div>
      </div>
      <div class="sim-card">
        <small>{{ l('coverageRules') }}</small>
        <div class="sim-value">
          {{ rules.filter((x) => x.evidence === 'configured' || x.evidence === 'observed').length }}
          / {{ rules.length }}
        </div>
      </div>
      <div class="sim-card">
        <small>{{ l('hypotheses') }}</small>
        <div class="sim-value">
          {{ rules.filter((x) => x.evidence === 'assumed' || !x.evidence).length }}
        </div>
      </div>
      <div class="sim-card">
        <small>{{ l('sampleCoverage') }}</small>
        <div class="sim-value">
          {{ e.sample ? rules.filter((x) => touched.has(x.id)).length : '—' }} / {{ rules.length }}
        </div>
      </div>
    </div>
    <p v-if="e.sample?.truncated" class="sim-note">{{ l('truncated') }}</p>
    <template v-if="rule">
      <div class="sim-line">
        <select
          class="insight-selector"
          :aria-label="l('selectRule')"
          data-analysis-rule
          :value="id"
          @change="e.focusAction = ($event.target as HTMLSelectElement).value"
        >
          <option v-for="q in rules" :key="q.id" :value="q.id">{{ q.name }} · {{ q.id }}</option>
        </select>
        <span v-for="m in path" :key="m.id" class="insight-chip">{{ m.name }}</span>
        <span class="grow" /><button @click="e.openRules(rule.module, rule.id)">
          {{ l('rule') }} ↗
        </button>
      </div>
      <div v-if="e.sample" class="sim-line" data-attempts>
        <span class="insight-chip" v-for="(n, kind) in attempts" :key="kind"
          >{{ l(kind) }} · {{ n }}</span
        >
        <button
          v-for="x in hits.slice(0, 3)"
          :key="x.transaction"
          data-path-trace
          @click="e.explain(x.transaction)"
        >
          #{{ x.transaction }} · {{ l('wallet') }} {{ x.owner }} ↗
        </button>
      </div>
      <div class="insight-lanes">
        <section class="sim-card sim-stack">
          <strong class="insight-step"><i>01</i>{{ l('sourceData') }}</strong>
          <span class="sim-note"
            >{{ l(rule.evidence ?? 'unset') }} · {{ rule.source ?? l('cannotInfer') }}</span
          >
          <div class="insight-box" v-for="a in params" :key="a.key">
            <strong>{{ a.name }} · {{ l(a.evidence) }}</strong
            ><code>{{ a.key }} = {{ fmt(a.value) }}</code>
          </div>
          <InsightSources :targets="targets" />
        </section>
        <section class="sim-card sim-stack">
          <strong class="insight-step"><i>02</i>{{ l('triggers') }}</strong>
          <div class="insight-box">
            {{ rule.on ? l('event') + ' ' + rule.on : l('at') + ' ' + rule.at }}
            {{ rule.every ? ' · ' + l('every') + ' ' + rule.every : ''
            }}<code v-if="rule.when">{{ rule.when }}</code>
          </div>
          <div v-if="rule.chance != null">{{ l('chance') }} · {{ rule.chance }}</div>
          <div v-if="rule.delay">{{ l('delay') }} · {{ rule.delay }}</div>
          <div v-if="rule.oneOff">{{ l('limit') }} · {{ rule.oneOff }}</div>
          <div v-if="policy" class="insight-box">
            {{ l('policy') }} · {{ policy.id
            }}<code
              >{{ l(policy.mode) }} · {{ policy.options.find((q) => q.rule === id)?.score }}</code
            >
          </div>
          <div class="sim-line">
            <button
              v-for="k in [
                ...new Set(inputs.filter((x) => x.kind === 'resource').map((x) => x.key))
              ]"
              :key="k"
              @click="res = k"
            >
              {{ e.resourceName(k) }}
            </button>
          </div>
        </section>
        <section class="sim-card sim-stack">
          <strong class="insight-step"><i>03</i>{{ l('calculation') }}</strong>
          <div v-if="proc" class="insight-box">
            <strong>{{ proc.name }}</strong
            ><code>{{ proc.steps.map((s) => s.name).join(' → ') }}</code
            ><code>{{ l('success') }} · {{ proc.success }}</code>
          </div>
          <div v-if="pool" class="insight-box">
            {{ l('drop') }} · {{ pool.prizes.length
            }}<code v-if="pool.pity">{{ l('hard') }} · {{ pool.pity.hard }}</code>
          </div>
          <div v-for="v in numeric" :key="v.id" class="insight-box">
            <strong>{{ v.name }}</strong
            ><code
              >{{ v.id }} = {{ link?.inputs?.[v.id] ?? link?.opponent?.inputs[v.id] ?? v.formula }}
              {{ v.table ? ' → ' + v.table : '' }}</code
            >
          </div>
          <code v-for="k in inputs.filter((v) => p?.outputs?.[v.key])" :key="k.key"
            >{{ k.key }} ← {{ p?.outputs?.[k.key] }}</code
          >
          <code v-if="!proc && !pool && !numeric.length">{{ l('direct') }}</code>
        </section>
        <section class="sim-card sim-stack">
          <strong class="insight-step"><i>04</i>{{ l('writes') }}</strong>
          <div
            v-for="(v, i) in rule.postings"
            :key="i"
            class="insight-box"
            :class="Number(v.amount) < 0 ? 'cost' : 'out'"
          >
            <strong>{{ e.resourceName(v.resource) }}</strong
            ><code>{{ v.resource }} · {{ v.amount }}</code>
          </div>
          <code v-for="(v, i) in rule.effects" :key="'fx' + i"
            >{{ v.state }} · {{ v.op }} {{ v.value }}</code
          >
          <code v-for="(v, k) in link?.record" :key="k">{{ k }} ← {{ v }}</code>
          <code v-if="rule.emit">{{ l('emit') }} · {{ rule.emit }}</code>
          <code v-for="v in pool?.prizes" :key="v.id"
            >{{ v.id }} · {{ v.weight }} →
            {{
              Object.entries(v.grants)
                .map(([k, n]) => e.resourceName(k) + ' × ' + n)
                .join(' · ')
            }}</code
          >
        </section>
      </div>
      <div v-if="next.length" class="sim-line">
        <strong>{{ l('nextUse') }}</strong
        ><button v-for="v in next" :key="v.id" @click="open(v.id)">{{ v.name }} →</button>
      </div>
    </template>
    <p v-else class="sim-note">{{ l('noneActive') }}</p>
    <div class="sim-card sim-stack">
      <h3>{{ l('trace') }}</h3>
      <p v-if="!e.sample" class="sim-note">{{ l('needEntry') }}</p>
      <div v-else-if="hits.length" class="sim-line">
        <button
          data-more-trace
          v-for="x in hits.slice(0, 16)"
          :key="x.transaction"
          @click="e.explain(x.transaction)"
        >
          #{{ x.transaction }} · {{ l('stepTime') }} {{ x.tick }} ↗
        </button>
      </div>
      <p v-else class="sim-note">{{ l('noTransaction') }}</p>
      <template v-if="driverRows.length && id">
        <strong>{{ l('mechanics') }} · {{ l('module') }} · {{ driverRows.length }}</strong>
        <div class="sim-line">
          <button
            v-for="x in driverRows.slice(0, 12)"
            :key="x.transaction"
            @click="e.explain(x.transaction)"
          >
            #{{ x.transaction }} · {{ x.action }} ↗
          </button>
        </div>
      </template>
    </div>
  </section>
</template>
