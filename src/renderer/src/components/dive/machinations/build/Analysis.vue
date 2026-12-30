<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { DuelCell } from '@shared/gameAssets/build/types'
import { traceDuel } from '@shared/gameAssets/build/analyze'
import { useBuild, download } from './state'
import { fmt } from '../simulation/editor'
import ChoiceList from './ChoiceList.vue'
import FormulaEditor from '../simulation/FormulaEditor.vue'
const e = useBuild()
const { l } = e
const percent = (n: number) => Number((100 * n).toFixed(2)) + '%'
const delta = (n: number, rate = false) =>
  (n > 0 ? '+' : '') + (rate ? Number((100 * n).toFixed(2)) + ' ' + l('pp') : fmt(n))
const sr = computed(() => e.report?.search)
const rows = computed(() => e.report?.loadouts.filter((p) => !p.issues.length) ?? [])
const pair = ref<DuelCell>()
const seedIndex = ref(0)
const replay = computed(() => {
  const v = pair.value
  if (!v || !e.numerical || !e.report) return undefined
  try {
    return {
      trace: traceDuel(
        e.doc,
        e.numerical,
        v.row,
        v.column,
        (e.report.seed >>> 0) + seedIndex.value * 7919
      )
    }
  } catch (err) {
    return { error: String(err) }
  }
})
const trace = computed(() => replay.value?.trace)
const proc = computed(() => e.numerical?.processes.find((p) => p.id === e.doc.bindings.process))
const varName = (key: string) => proc.value?.locals.find((v) => v.id === key)?.name ?? key
const statNames = computed(() =>
  Object.fromEntries((e.numerical?.inputs ?? []).map((q) => [q.id, q.name]))
)
const matrix = computed(() => new Map(e.report?.matrix.map((c) => [c.row + '/' + c.column, c])))
const cell = (a: string, b: string) => matrix.value.get(a + '/' + b)
function previous(a: string, b: string) {
  return e.baseline?.matrix.find((c) => c.row === a && c.column === b)
}
function avg(a: string) {
  const cells = e.report?.matrix.filter((c) => c.row === a) ?? []
  return cells.reduce((n, c) => n + c.points, 0) / Math.max(1, cells.length)
}
function tint(a: string, b: string) {
  const p = cell(a, b)?.points ?? 0.5
  return {
    background:
      'color-mix(in srgb, ' +
      (p >= 0.5 ? 'var(--sim-accent)' : 'var(--sim-warn)') +
      ' ' +
      (7 + Math.abs(p - 0.5) * 88) +
      '%,var(--bg-panel))'
  }
}
watch(
  () => e.report,
  () => {
    pair.value = undefined
    seedIndex.value = 0
  }
)
function choose(a: string, b: string) {
  pair.value = cell(a, b)
  seedIndex.value = 0
}
const inactive = computed(() => e.report?.findings.filter((f) => f.code === 'inactive') ?? [])
const alerts = computed(() => e.report?.findings.filter((f) => f.code !== 'inactive') ?? [])
const compare = computed(() => e.baseline?.loadouts.find((i) => i.id === e.doc.active))
const changed = computed(() =>
  e.doc.attributes.filter(
    (a) => compare.value && compare.value.attributes[a.id] !== e.resolved?.attributes[a.id]
  )
)
const canDuel = computed(
  () =>
    !!e.numerical &&
    !!proc.value &&
    !!Object.keys(e.doc.bindings.self).length &&
    !!Object.keys(e.doc.bindings.other).length
)
defineOptions({ name: 'BuildAnalysis' })
</script>
<template>
  <div class="b-scroll">
    <div class="b-content b-wide">
      <div class="b-line">
        <h2>{{ l(e.page) }}</h2>
        <div class="sim-flex" />
        <button v-if="e.baseline" @click="e.baseline = undefined">{{ l('unpin') }}</button>
        <button :title="l('baselineHint')" :disabled="!e.report" @click="e.baseline = e.report">
          {{ l('pin') }}
        </button>
        <button v-if="e.report" @click="download(e.doc.id + '.results', e.report)">
          ↓ {{ l('report') }}
        </button>
        <button
          class="sim-primary"
          :disabled="
            !e.busy &&
            (!!e.error ||
              (e.page !== 'search' && !!e.linkError) ||
              (e.page === 'matrix' && !canDuel))
          "
          @click="
            e.busy
              ? e.cancel()
              : e.run(e.page === 'search' ? 'search' : e.page === 'matrix' ? 'matrix' : 'all')
          "
        >
          {{
            e.busy
              ? '■ ' + l('stop')
              : '▶ ' +
                l(e.page === 'matrix' ? 'runMatrix' : e.page === 'search' ? 'runSearch' : 'rerun')
          }}
        </button>
      </div>
      <div v-if="e.baseline" class="b-card">
        <div class="b-line">
          <strong>{{ l('baseline') }} · {{ e.baseline.active.name }}</strong
          ><small
            >{{ l('runs') }} {{ e.baseline.runs }} · {{ l('seed') }} {{ e.baseline.seed }}</small
          >
          <span class="sim-flex" /><span v-if="compare && e.resolved"
            >{{ l('score') }} {{ fmt(compare.score) }} → {{ fmt(e.resolved.score) }}　{{
              delta(e.resolved.score - compare.score)
            }}</span
          >
        </div>
        <div v-if="changed.length" class="b-line">
          <small v-for="a in changed" :key="a.id"
            >{{ a.name }}　{{ fmt(compare?.attributes[a.id]) }} →
            {{ fmt(e.resolved?.attributes[a.id]) }}</small
          >
        </div>
        <p
          v-if="e.baseline.runs !== e.doc.settings.runs || e.baseline.seed !== e.doc.settings.seed"
          class="b-bad"
        >
          {{ l('differentSeeds') }}
        </p>
      </div>
      <template v-if="e.page === 'search'">
        <section class="b-card">
          <div class="b-line">
            <span>{{ l('score') }}</span
            ><input class="mono grow" v-model.lazy="e.doc.score" /><FormulaEditor
              :title="l('score')"
              :value="e.doc.score"
              :variables="e.variables"
              @apply="e.doc.score = $event"
            />
          </div>
          <p class="sim-note">{{ l('scoreHint') }}</p>
          <div class="b-grid">
            <label
              >{{ l('cap')
              }}<input
                type="number"
                min="1"
                max="250000"
                v-model.lazy.number="e.doc.settings.limit"
            /></label>
            <label
              >{{ l('top')
              }}<input type="number" min="1" max="100" v-model.lazy.number="e.doc.settings.top"
            /></label>
          </div>
          <ChoiceList
            :title="l('locked') + ' · ' + l('slots')"
            :list="e.doc.slots"
            :values="e.doc.settings.locked"
            @change="e.doc.settings.locked = $event"
          />
          <p class="sim-note">{{ l('lockedHint') }}</p>
        </section>
        <template v-if="sr">
          <div class="b-line">
            <strong :class="sr.truncated ? 'b-bad' : 'sim-value'">{{
              l(sr.truncated ? 'truncated' : 'exhausted')
            }}</strong>
            <span class="sim-flex" />{{ l('total') }} {{ sr.checked.toLocaleString() }} ·
            {{ l('valid') }} {{ sr.valid.toLocaleString() }} · {{ l('invalid') }}
            {{ sr.invalid.toLocaleString() }}
          </div>
          <div v-if="sr.invalid" class="b-line">
            <span>{{ l('rejected') }}</span
            ><small v-for="(n, k) in sr.rejected" :key="k">{{ l('issue.' + k) }} · {{ n }}</small>
          </div>
          <div v-if="sr.best.length" class="b-line">
            <span
              >{{ l('best') }} <b>{{ fmt(sr.best[0]?.score) }}</b></span
            >
            <span v-if="e.baseline?.search?.best.length"
              >{{ l('delta') }}
              {{ delta(sr.best[0]!.score - e.baseline.search.best[0]!.score) }}</span
            >
            <span
              >{{ l('lowest') }} <b>{{ fmt(sr.worst?.score) }}</b></span
            >
          </div>
          <div class="sim-scroll">
            <table class="sim-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{{ l('components') }}</th>
                  <th>{{ l('cost') }}</th>
                  <th>{{ l('score') }}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, i) in sr.best" :key="i">
                  <td>{{ i + 1 }}</td>
                  <td>
                    <div class="b-line">
                      <span v-for="(ids, k) in row.picks" :key="k"
                        >{{ e.name(String(k)) }} ·
                        {{ ids.map((v) => e.name(v)).join(' + ') || '—' }}</span
                      >
                    </div>
                  </td>
                  <td>{{ fmt(row.spent) }}</td>
                  <td class="sim-value">{{ fmt(row.score) }}</td>
                  <td>
                    <button @click="e.saveCandidate(row)">{{ l('use') }}</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
        <p class="sim-note" v-else>{{ l('noReport') }}</p>
      </template>
      <template v-else-if="e.page === 'matrix'">
        <div class="b-card">
          <div class="b-grid">
            <label
              >{{ l('process')
              }}<button @click="e.go('bindings')">
                {{ proc?.name ?? l('bindings') }} ↗
              </button></label
            >
            <label
              >{{ l('runs')
              }}<input type="number" min="1" max="5000" v-model.lazy.number="e.doc.settings.runs"
            /></label>
            <label
              >{{ l('seed') }}<input type="number" v-model.lazy.number="e.doc.settings.seed"
            /></label>
          </div>
          <p class="sim-note">{{ l('matchHint') }}</p>
        </div>
        <template v-if="e.report?.matrix.length">
          <div class="b-grid-scroll">
            <table class="b-matrix" data-build-matrix>
              <thead>
                <tr>
                  <th>{{ l('winRate') }}</th>
                  <th v-for="a in rows" :key="a.id">{{ a.name }}</th>
                  <th>{{ l('points') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="a in rows" :key="a.id">
                  <th>{{ a.name }}</th>
                  <td v-for="b in rows" :key="b.id">
                    <button
                      v-if="a.id !== b.id && cell(a.id, b.id)"
                      :style="tint(a.id, b.id)"
                      :class="{ selected: pair?.row === a.id && pair.column === b.id }"
                      @click="choose(a.id, b.id)"
                    >
                      <strong>{{ percent(cell(a.id, b.id)!.rate) }}</strong>
                      <small v-if="previous(a.id, b.id)">{{
                        delta(cell(a.id, b.id)!.rate - previous(a.id, b.id)!.rate, true)
                      }}</small>
                      <small v-else-if="cell(a.id, b.id)!.draws"
                        >{{ l('draws') }}
                        {{ percent(cell(a.id, b.id)!.draws / cell(a.id, b.id)!.games) }}</small
                      ></button
                    ><span v-else>—</span>
                  </td>
                  <td>
                    <strong>{{ percent(avg(a.id)) }}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="b-line">
            <small>{{ l('pointsHint') }}</small
            ><span class="sim-flex" /><small
              >{{ e.report.matrix[0]!.games }} {{ l('games') }} / {{ l('otherPlan') }}</small
            >
          </div>
          <section v-if="pair" class="b-card" data-replay>
            <div class="b-line">
              <h3>{{ e.name(pair.row) }} × {{ e.name(pair.column) }}</h3>
              <strong
                >{{ pair.wins }} {{ l('wins') }} · {{ pair.draws }} {{ l('draws') }} ·
                {{ pair.losses }} {{ l('losses') }}</strong
              ><span>{{ l('meanSteps') }} {{ fmt(pair.meanSteps) }}</span>
              <div class="sim-flex" />
              <button @click="choose(pair.column, pair.row)">⇆ {{ l('swap') }}</button>
            </div>
            <div class="b-line">
              <strong>{{ l('trace') }}</strong>
              <input
                type="number"
                class="b-short"
                min="1"
                :max="e.report.runs"
                :value="seedIndex + 1"
                @change="
                  seedIndex = Math.min(
                    e.report!.runs - 1,
                    Math.max(0, Math.floor(Number(($event.target as HTMLInputElement).value)) - 1)
                  )
                "
              />
              <template v-if="trace"
                ><span>{{ l('seed') }} {{ trace.seed }}</span>
                <b class="sim-value">{{
                  l(trace.draw ? 'draws' : trace.result.success ? 'wins' : 'losses')
                }}</b>
                <span>{{ trace.result.iterations }} {{ l('roundNo') }}</span>
              </template>
            </div>
            <div v-if="replay?.error" class="b-bad">{{ replay.error }}</div>
            <template v-if="trace">
              <details class="b-choice">
                <summary>{{ l('bindings') }}</summary>
                <div class="b-line" v-for="side in ['self', 'other'] as const" :key="side">
                  <strong>{{ l(side) }}</strong>
                  <span v-for="(id, k) in e.doc.bindings[side]" :key="k"
                    >{{ e.name(id) }} → {{ statNames[k] }} · {{ fmt(trace.inputs[k]) }}</span
                  >
                </div>
              </details>
              <p v-if="trace.result.truncated" class="b-bad">{{ l('traceLimit') }}</p>
              <div class="sim-scroll">
                <table class="sim-table">
                  <thead>
                    <tr>
                      <th>{{ l('roundNo') }}</th>
                      <th>{{ l('step') }}</th>
                      <th>{{ l('change') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(t, i) in trace.result.trace" :key="i">
                      <td>{{ t.iteration }}</td>
                      <td>{{ t.step }}</td>
                      <td>
                        <div class="b-line">
                          <span v-for="(v, k) in t.values" :key="k"
                            >{{ varName(k) }}　<b class="sim-value">{{ fmt(v) }}</b></span
                          >
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </section>
        </template>
        <div v-else class="b-note">
          {{ !canDuel || e.doc.loadouts.length < 2 || e.report ? l('needRows') : l('noReport') }}
        </div>
      </template>
      <template v-else>
        <section class="b-card">
          <div class="b-grid">
            <label
              >{{ l('alertRate')
              }}<input
                type="number"
                min="0.501"
                max="1"
                step="0.01"
                v-model.lazy.number="e.doc.settings.alertRate"
            /></label>
            <label
              >{{ l('alertFactor')
              }}<input
                type="number"
                min="1.01"
                step="any"
                v-model.lazy.number="e.doc.settings.alertFactor"
            /></label>
          </div>
          <p class="sim-note">{{ l('pointsHint') }} {{ l('baselineHint') }}</p>
        </section>
        <div class="b-note" v-if="!e.report">{{ l('noReport') }}</div>
        <template v-else>
          <p v-if="!alerts.length" class="sim-value">{{ l('noFlags') }}</p>
          <details class="b-choice" v-if="inactive.length">
            <summary>{{ l('catalogAlerts') }} · {{ inactive.length }}</summary>
            <p class="sim-note">{{ l('lockedHint') }}</p>
            <div class="b-options">
              <button v-for="f in inactive" :key="f.id" @click="e.go('synergies', f.id)">
                {{ e.name(f.id) }} · {{ f.value }}
              </button>
            </div>
          </details>
          <div class="b-finding" v-for="(f, i) in alerts" :key="i">
            <strong>{{ l('find.' + f.code) }}</strong
            ><span
              >{{ f.id === e.doc.id ? e.doc.title : e.name(f.id) }}
              {{ f.detail ? ' · ' + e.name(f.detail) : '' }}</span
            ><strong v-if="f.value != null">{{
              ['weak', 'dominant', 'common', 'draws', 'stalemate'].includes(f.code)
                ? percent(f.value)
                : fmt(f.value)
            }}</strong>
            <button
              @click="
                () => {
                  if (f.code === 'stalemate' && f.detail) {
                    e.go('matrix')
                    choose(f.id, f.detail)
                    return
                  }
                  e.go(
                    f.code === 'inactive'
                      ? 'synergies'
                      : f.code === 'common'
                        ? 'components'
                        : f.code === 'unlinked'
                          ? 'bindings'
                          : ['flat', 'capped', 'empty'].includes(f.code)
                            ? 'search'
                            : 'board',
                    f.id
                  )
                  if (e.doc.loadouts.some((v) => v.id === f.id)) e.doc.active = f.id
                }
              "
            >
              {{ l('open') }} →
            </button>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>
