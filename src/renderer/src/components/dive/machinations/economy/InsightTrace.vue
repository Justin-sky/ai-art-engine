<script setup lang="ts">
import { useBuildText } from '../build/labels'
import { computed, ref, watch } from 'vue'
import { useEconomy, download } from './studio'
import { fmt, useSimText } from '../simulation/editor'
import { numericalDependencies, processReferences } from '@shared/gameAssets/simulation/probe'
import InsightSources from './InsightSources.vue'
const e = useEconomy(),
  l = useSimText()
const audit = computed(() => e.explanation)
const tx = ref(audit.value?.transaction ?? e.filter.transaction ?? '')
const f = computed(() => audit.value?.frame)
const rule = computed(() => e.plan.rules.find((r) => r.id === f.value?.action))
const profile = computed(() => e.plan.simulation)
const doc = computed(() => e.numbers ?? profile.value?.snapshot?.numerical)
const native = computed(() => e.liveNative ?? profile.value?.snapshot?.native)
const proc = computed(() => doc.value?.processes.find((a) => a.id === f.value?.process?.process))
const link = computed(() =>
  profile.value?.processes?.find((p) => (p.rule || p.check) === f.value?.action)
)
const dependencies = computed(() => {
  const d = doc.value,
    s = f.value
  if (!d || !s) return []
  const ids = Object.keys(s.reads)
    .map((k) => profile.value?.outputs?.[k])
    .filter((k): k is string => !!k)
  const list = s.numerical
    ? numericalDependencies(e.plan, d, s.numerical, ids).map((x) => ({ ...x, scope: l('rule') }))
    : []
  if (s.processValues && proc.value) {
    const p = proc.value
    const ids = processReferences(p)
    list.push(
      ...numericalDependencies(e.plan, d, s.processValues, ids).map((x) => ({
        ...x,
        scope: p.name,
        formula:
          link.value?.payload?.[x.id] ??
          link.value?.opponent?.inputs?.[x.id] ??
          link.value?.inputs?.[x.id] ??
          x.formula
      }))
    )
  }
  return list
})
const targets = computed(() => [
  rule.value?.id ?? '',
  audit.value?.module ?? '',
  ...Object.keys(f.value?.reads ?? {}),
  ...dependencies.value.map((q) => q.id),
  ...(audit.value?.entries.map((q) => q.resource) ?? [])
])
const ids = computed(() =>
  [
    ...new Set([
      ...(e.sample?.events.flatMap((v) => v.transaction ?? []) ?? []),
      ...(e.sample?.journal.map((v) => v.transaction) ?? [])
    ])
  ].slice(0, 80)
)
const tag = (k: string) => e.signalName(k)
watch(audit, (v) => {
  if (v) tx.value = v.transaction
})
const choices = computed(() => [
  ...new Set([
    ...(audit.value?.frame?.parent ? [audit.value.frame.parent] : []),
    ...(audit.value?.children ?? [])
  ])
])
const bt = useBuildText()
const build = computed(() => e.build ?? profile.value?.snapshot?.build)
function loadoutName(id?: string) {
  return build.value?.loadouts.find((v) => v.id === id)?.name ?? id
}
const buildInputs = computed(() => {
  const names = new Map(doc.value?.inputs.map((i) => [i.id, i.name]))
  return Object.entries(f.value?.build?.inputs ?? {})
    .filter(([, v]) => v !== 0)
    .map(([id, value]) => ({ id, label: names.get(id) ?? id, value }))
})
</script>
<template>
  <section class="sim-stack" data-trace-view>
    <div class="sim-line">
      <input
        v-model="tx"
        inputmode="numeric"
        list="insight-transactions"
        :placeholder="l('inspectTx')"
        @keydown.enter="tx && e.explain(tx)"
      />
      <datalist id="insight-transactions"><option v-for="n in ids" :key="n" :value="n" /></datalist>
      <button
        class="sim-primary"
        data-replay
        :disabled="e.busy || !tx.trim() || !e.sample"
        @click="e.explain(tx.trim())"
      >
        {{ l('replay') }}
      </button>
      <span class="grow" />
      <button
        :disabled="!e.sample"
        @click="e.trace(audit ? { transaction: audit.transaction } : {})"
      >
        {{ l('viewLedger') }}
      </button>
      <button
        v-if="audit"
        @click="download('tx-' + audit.transaction + '.json', JSON.stringify(audit, null, 2))"
      >
        ↓ JSON
      </button>
    </div>
    <p class="sim-note">{{ l('explainHelp') }}</p>
    <div v-if="!audit && !e.busy" class="sim-empty">
      {{ l('needEntry') }}
      <div class="sim-line">
        <button v-for="n in ids.slice(0, 10)" :key="n" @click="e.explain(n)">#{{ n }}</button>
      </div>
    </div>
    <template v-if="audit">
      <div class="sim-card sim-stack">
        <div class="sim-line">
          <h3>#{{ audit.transaction }} · {{ rule?.name ?? audit.action }}</h3>
          <span>{{ l('wallet') }} {{ audit.owner }} · {{ l('stepTime') }} {{ audit.tick }}</span>
          <button @click="e.viewModule(audit.module)">{{ e.moduleName(audit.module) }} ↗</button>
          <button v-if="rule" @click="e.follow(rule.id)">{{ l('path') }} →</button>
        </div>
        <div v-if="rule" class="sim-note">
          {{ l(rule.evidence ?? 'unset') }} · {{ rule.source || l('cannotInfer') }} · {{ rule.id }}
          {{ rule.on ? ' ← ' + rule.on : '' }}
        </div>
        <div v-else-if="!f" class="sim-note">{{ l('sourceDriver') }}</div>
        <template v-if="f?.build">
          <div class="sim-line">
            <strong>{{ bt('buildInputs') }}</strong>
            <span>{{ loadoutName(f.build.own) }}</span>
            <span v-if="f.build.other"> × {{ loadoutName(f.build.other) }}</span>
          </div>
          <div class="sim-line">
            <span v-for="q in buildInputs" :key="q.id" :title="q.id"
              >{{ q.label }} <b class="sim-value">{{ fmt(q.value) }}</b></span
            >
            <small v-if="!buildInputs.length">{{ bt('noBuildAmount') }}</small>
          </div>
        </template>
        <InsightSources :targets="targets" :lookups="f?.lookups" />
        <div v-if="choices.length" class="sim-line">
          <button v-for="n in choices" :key="n" @click="e.explain(n)">
            {{ n === f?.parent ? l('parentTx') : l('childrenTx') }} #{{ n }}
          </button>
        </div>
      </div>
      <div v-if="f && Object.keys(f.reads).length" class="sim-card sim-stack">
        <h3>{{ l('reads') }} · {{ l('stepTime') }} {{ f.tick }}</h3>
        <div class="sim-line">
          <span v-for="(v, k) in f.reads" :key="k" :title="String(k)" class="insight-chip"
            >{{ tag(String(k)) }} · {{ k }} = {{ fmt(v) }}</span
          >
        </div>
      </div>
      <div v-if="f?.opponent" class="sim-card sim-line">
        <strong>{{ l('opponent') }} · {{ f.opponent.owner }}</strong>
        <span v-for="(v, k) in f.opponent.reads" :key="k" class="insight-chip"
          >{{ tag(String(k)) }} · {{ k }} = {{ fmt(v) }}</span
        >
      </div>
      <div v-if="f?.lookups?.length" class="sim-card sim-stack" data-lookup-hits>
        <h3>{{ l('lookupHits') }}</h3>
        <div class="sim-scroll">
          <table class="sim-table">
            <thead>
              <tr>
                <th>{{ l('expression') }}</th>
                <th>{{ l('lookup') }}</th>
                <th>{{ l('lookupKey') }}</th>
                <th>{{ l('lookupPoints') }}</th>
                <th>{{ l('result') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(h, i) in f.lookups" :key="i">
                <td>{{ h.formula }}</td>
                <td>{{ h.table }}.{{ h.column }}</td>
                <td>{{ fmt(h.key) }}</td>
                <td>{{ h.points.map((v) => v.x + ' → ' + v.y).join(' / ') }}</td>
                <td>{{ fmt(h.result) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <details v-if="dependencies.length" class="sim-card sim-stack">
        <summary>{{ l('formulaSources') }} · {{ dependencies.length }}</summary>
        <div class="sim-scroll">
          <table class="sim-table">
            <thead>
              <tr>
                <th>{{ l('process') }}</th>
                <th>{{ l('name') }}</th>
                <th>{{ l('id') }}</th>
                <th>{{ l('expression') }}</th>
                <th>{{ l('lookup') }}</th>
                <th>{{ l('result') }}</th>
                <th>{{ l('source') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(a, i) in dependencies" :key="i">
                <td>{{ a.scope }}</td>
                <td>{{ a.name }}</td>
                <td>
                  <code>{{ a.id }}</code>
                </td>
                <td>
                  <code>{{ a.formula }}</code>
                </td>
                <td>{{ a.table ?? '—' }}</td>
                <td class="num">{{ fmt(a.value) }}</td>
                <td>{{ a.source }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
      <div v-if="f?.expressions.length" class="sim-card sim-stack">
        <h3>{{ l('calculation') }}</h3>
        <div class="sim-scroll">
          <table class="sim-table">
            <thead>
              <tr>
                <th>{{ l('action') }}</th>
                <th>{{ l('id') }}</th>
                <th>{{ l('expression') }}</th>
                <th>{{ l('result') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(v, i) in f.expressions" :key="i">
                <td>{{ l(v.kind) }}</td>
                <td :title="v.key">{{ tag(v.key) }}</td>
                <td>
                  <code>{{ v.kind === 'chance' ? 'random &lt; ' : '' }}{{ v.formula }}</code>
                </td>
                <td class="num">{{ fmt(v.value) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <div v-if="f?.mechanics" class="sim-card sim-stack">
        <h3>{{ l('mechanics') }}</h3>
        <p>
          {{ l('firedSignals') }} ·
          {{
            f.mechanics.fired
              .map((k) => native?.nodes.find((n) => n.id === k)?.label ?? k)
              .join(' · ')
          }}
        </p>
        <div v-for="(v, k) in f.mechanics.flows" :key="k" class="sim-line">
          <code>{{ k }} · {{ native?.edges.find((x) => x.id === k)?.formula }}</code> → {{ fmt(v) }}
        </div>
      </div>
      <div v-if="f?.process" class="sim-card sim-stack">
        <h3>
          {{ proc?.name ?? f.process.process }} · {{ l(f.process.success ? 'pass' : 'fail') }} ·
          {{ f.process.iterations }} {{ l('iteration') }}
        </h3>
        <code>{{ l('until') }} · {{ proc?.until }}　{{ l('success') }} · {{ proc?.success }}</code>
        <details open>
          <summary>{{ l('step') }} · {{ f.process.trace.length }}</summary>
          <div class="sim-scroll">
            <table class="sim-table">
              <thead>
                <tr>
                  <th>{{ l('iteration') }}</th>
                  <th>{{ l('step') }}</th>
                  <th>{{ l('assign') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(v, i) in f.process.trace" :key="i">
                  <td>{{ v.iteration }}</td>
                  <td>{{ v.step }}</td>
                  <td>
                    <code>{{
                      Object.entries(v.values)
                        .map(([k, n]) => k + ' = ' + fmt(n))
                        .join(' · ')
                    }}</code>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </details>
      </div>
      <details v-if="f?.draws.length" class="sim-vars">
        <summary>{{ l('draws') }} · {{ f.draws.length }}</summary>
        <div class="sim-line">
          <code v-for="(v, i) in f.draws" :key="i">{{ v.stream }} · {{ fmt(v.value) }}</code>
        </div>
      </details>
      <p v-if="f?.truncated || f?.process?.truncated" class="sim-note">{{ l('truncated') }}</p>
      <div v-if="audit.events.length" class="sim-line">
        <span v-for="(v, i) in audit.events" :key="i" class="insight-chip"
          >{{ l(v.kind) }} · {{ v.action }} → {{ v.outcome }} ·
          {{
            Object.entries(v.detail)
              .map(([k, n]) => k + ' = ' + (typeof n === 'number' ? fmt(n) : n))
              .join(' · ')
          }}</span
        >
      </div>
      <div class="sim-card sim-stack">
        <h3>{{ l('writes') }}</h3>
        <div class="sim-scroll">
          <table class="sim-table">
            <thead>
              <tr>
                <th>{{ l('wallet') }}</th>
                <th>{{ l('resource') }}</th>
                <th>{{ l('before') }}</th>
                <th>{{ l('delta') }}</th>
                <th>{{ l('after') }}</th>
                <th>{{ l('lost') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="v in audit.entries" :key="v.sequence">
                <td>{{ v.owner }} · {{ v.scopeId }}</td>
                <td>{{ e.resourceName(v.resource) }}</td>
                <td>{{ fmt(v.before) }}</td>
                <td :class="v.delta < 0 ? 'neg' : 'pos'">{{ fmt(v.delta) }}</td>
                <td>{{ fmt(v.after) }}</td>
                <td>{{ fmt(v.lost) }}</td>
              </tr>
              <tr v-for="(v, i) in f?.states" :key="'s' + i">
                <td>{{ l('state') }}</td>
                <td>{{ tag(v.key) }}</td>
                <td>{{ fmt(v.before) }}</td>
                <td>{{ fmt(v.after - v.before) }}</td>
                <td>{{ fmt(v.after) }}</td>
                <td>—</td>
              </tr>
            </tbody>
          </table>
        </div>
        <h4>{{ l('nearby') }}</h4>
        <p class="sim-note">{{ l('adjacentHelp') }}</p>
        <div class="sim-line">
          <button v-for="x in audit.previous" :key="x.sequence" @click="e.explain(x.transaction)">
            ← {{ l('prior') }} #{{ x.transaction }} · {{ e.resourceName(x.resource) }}
            {{ fmt(x.delta) }}
          </button>
          <button v-for="x in audit.next" :key="x.sequence" @click="e.explain(x.transaction)">
            {{ l('following') }} #{{ x.transaction }} · {{ e.resourceName(x.resource) }}
            {{ fmt(x.delta) }} →
          </button>
        </div>
      </div>
    </template>
  </section>
</template>
