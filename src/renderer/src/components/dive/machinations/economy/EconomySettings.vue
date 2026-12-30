<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ClockConfig, Scenario, Parameter } from '@shared/gameAssets/economy/model'
import { copy, field, fmt, nextId, numeric, useEconomy } from './studio'

const e = useEconomy()
const { l } = e
const fields = ['ticks', 'ticksPerDay', 'daysPerPeriod', 'players', 'runs', 'seed'] as const
const config = ref<ClockConfig>(copy(e.plan.settings))
const tab = ref<'parameters' | 'policies' | 'sweep'>('parameters')
const item = ref<Parameter>()
const variant = ref<Scenario>()
const replay = ref('')
const creating = ref(false)
const kind = ref<'policy' | 'mix'>('policy')
const target = ref<'balance' | 'metric'>('balance')
const targetId = ref(e.focusResource)
const trial = ref(e.plan.params[0]?.key ?? '')
const values = ref('')
const goal = ref('')
const defense = computed(() => e.plan.drivers.some((d) => d.kind === 'defense'))
const selection = computed(() => e.plan.scenarios.find((s) => s.id === e.scenario))
const singlePolicies = computed(() =>
  e.plan.scenarios.filter((s) => !s.cohorts && s.id !== variant.value?.id)
)
watch(
  () => e.plan,
  () => {
    config.value = copy(e.plan.settings)
  }
)
function saveConfig() {
  e.edit((p) => {
    p.settings = copy(config.value)
  })
}
function editParameter(p?: Parameter) {
  creating.value = !p
  item.value = p
    ? copy(p)
    : {
        key: nextId(
          'param',
          e.plan.params.map((p) => p.key)
        ),
        name: '',
        value: 1,
        step: 1,
        evidence: 'assumed'
      }
}
function saveParameter() {
  const next = copy(item.value!)
  if (creating.value && e.plan.params.some((p) => p.key === next.key)) {
    e.error = l('duplicate')
    return
  }
  for (const key of ['min', 'max', 'step'] as const) if (String(next[key]) === '') delete next[key]
  if (
    e.edit((p) => {
      const i = p.params.findIndex((p) => p.key === next.key)
      if (i !== -1) p.params[i] = next
      else p.params.push(next)
    })
  )
    item.value = undefined
}
function editPolicy(s?: Scenario) {
  creating.value = !s
  variant.value = s
    ? copy(s)
    : {
        id: nextId(
          'scenario',
          e.plan.scenarios.map((s) => s.id)
        ),
        name: '',
        params: {}
      }
  replay.value = variant.value.replay?.join(', ') ?? ''
  kind.value = s?.cohorts ? 'mix' : 'policy'
}
function savePolicy() {
  const next = copy(variant.value!)
  if (creating.value && e.plan.scenarios.some((s) => s.id === next.id)) {
    e.error = l('duplicate')
    return
  }
  if (kind.value === 'policy') {
    delete next.cohorts
    if (String(next.budget) === '') delete next.budget
    if (replay.value.trim())
      next.replay = replay.value
        .trim()
        .split(/[,\s]+/)
        .map(Number)
    else delete next.replay
  } else {
    next.params = {}
    delete next.budget
    delete next.replay
  }
  if (
    e.edit((p) => {
      const i = p.scenarios.findIndex((s) => s.id === next.id)
      if (i >= 0) p.scenarios[i] = next
      else p.scenarios.push(next)
      p.settings.scenario = next.id
    })
  )
    variant.value = undefined
}
function selectMode(ev: Event) {
  if (!variant.value) return
  kind.value = field(ev) === 'mix' ? 'mix' : 'policy'
  if (kind.value === 'mix')
    variant.value.cohorts ??= [{ players: e.plan.settings.players, scenario: 'baseline' }]
}
function override(key: string, ev: Event) {
  const source = variant.value!.params
  if (field(ev) === '') delete source[key]
  else source[key] = numeric(ev)
}
function removePolicy(id: string) {
  if (
    e.edit((p) => {
      p.scenarios = p.scenarios.filter((s) => s.id !== id)
      if (p.settings.scenario === id) delete p.settings.scenario
    })
  )
    variant.value = undefined
}
function scan() {
  e.run('experiment', {
    key: trial.value,
    values: values.value
      .trim()
      .split(/[,\s]+/)
      .map(Number),
    target: {
      kind: target.value,
      key: targetId.value,
      goal: goal.value.trim() ? Number(goal.value) : undefined
    }
  })
}
function setTarget(event: Event) {
  target.value = field(event) === 'metric' ? 'metric' : 'balance'
  targetId.value =
    target.value === 'metric' ? (defense.value ? 'clearRate' : 'blocked') : e.focusResource
}
</script>
<template>
  <div class="eco-scroll eco-pad">
    <div class="eco-section-top">
      <div>
        <h3>{{ l('clockTitle') }}</h3>
        <p class="eco-muted">{{ l('clockHint') }}</p>
      </div>
      <div class="eco-badge">
        {{ e.plan.settings.players * e.plan.settings.ticks * e.plan.settings.runs }}
        {{ l('totalSteps') }}
      </div>
    </div>
    <form class="eco-card eco-clock" @submit.prevent="saveConfig">
      <label v-for="key in fields" :key="key"
        >{{ l(key)
        }}<input
          v-model.number="config[key]"
          type="number"
          :min="key === 'seed' ? undefined : 1"
          required
          :data-setting="key"
      /></label>
      <label
        >{{ l('focus')
        }}<select v-model="config.track">
          <option :value="undefined">—</option>
          <option v-for="r in e.plan.resources" :key="r.id" :value="r.id">{{ r.name }}</option>
        </select></label
      >
      <button type="submit" class="eco-primary">{{ l('applyClock') }}</button>
    </form>
    <div class="eco-section-top">
      <div class="eco-flex">
        <button
          v-for="v in ['parameters', 'policies', 'sweep'] as const"
          :key="v"
          type="button"
          :aria-pressed="tab === v"
          @click="tab = v"
        >
          {{ l(v) }}
        </button>
      </div>
      <button
        v-if="tab !== 'sweep'"
        type="button"
        @click="tab === 'parameters' ? editParameter() : editPolicy()"
      >
        ＋ {{ l(tab === 'parameters' ? 'parameter' : 'scenario') }}
      </button>
    </div>
    <div v-if="tab === 'parameters'" class="eco-split">
      <div class="eco-card eco-scroll-x">
        <table>
          <thead>
            <tr>
              <th>{{ l('parameter') }}</th>
              <th>{{ l('baseline') }}</th>
              <th>{{ l('scenario') }}</th>
              <th>{{ l('evidence') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="p in e.plan.params"
              :key="p.key"
              :class="{ chosen: p.key === item?.key }"
              @click="editParameter(p)"
            >
              <td>
                <button type="button" class="eco-inline" @click="editParameter(p)">
                  {{ p.name }}
                </button>
                <code>{{ p.key }}</code>
              </td>
              <td>{{ p.value }} {{ p.unit }}</td>
              <td>{{ selection?.cohorts ? l('mix') : (selection?.params[p.key] ?? p.value) }}</td>
              <td>{{ l(p.evidence) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!e.plan.params.length" class="eco-muted">{{ l('empty') }}</p>
      </div>
      <form v-if="item" class="eco-card eco-stack" @submit.prevent="saveParameter">
        <div class="eco-form">
          <label
            >ID<input
              v-model.trim="item.key"
              :disabled="!creating"
              required
              pattern="[A-Za-z][A-Za-z0-9_]{0,79}"
          /></label>
          <label>{{ l('name') }}<input v-model.trim="item.name" required /></label>
          <label
            >{{ l('baseline')
            }}<input v-model.number="item.value" type="number" step="any" required
          /></label>
          <label>{{ l('unit') }}<input v-model.trim="item.unit" /></label>
          <label v-for="key in ['min', 'max', 'step'] as const" :key="key"
            >{{ l(key) }}<input v-model.number="item[key]" type="number" step="any"
          /></label>
          <label
            >{{ l('evidence')
            }}<select v-model="item.evidence">
              <option v-for="v in ['configured', 'observed', 'assumed']" :key="v" :value="v">
                {{ l(v) }}
              </option>
            </select></label
          >
        </div>
        <div class="eco-flex">
          <button type="submit" class="eco-primary">{{ l('save') }}</button>
          <button type="button" @click="item = undefined">{{ l('cancel') }}</button>
          <button
            v-if="!creating"
            type="button"
            class="eco-danger"
            @click="
              e.edit((p) => {
                p.params = p.params.filter((param) => param.key !== item?.key)
              }) && (item = undefined)
            "
          >
            {{ l('delete') }}
          </button>
        </div>
      </form>
      <div v-else class="eco-card">
        <h4>{{ l('parameter') }}</h4>
        <p>{{ l('paramHint') }}</p>
      </div>
    </div>
    <div v-else-if="tab === 'policies'" class="eco-rule-grid">
      <div class="eco-stack">
        <button
          v-for="s in e.plan.scenarios"
          :key="s.id"
          type="button"
          class="eco-rule-button"
          :class="{ chosen: variant?.id === s.id }"
          @click="editPolicy(s)"
        >
          <b>{{ s.name }}</b
          ><small>{{ s.id }} · {{ l(s.cohorts ? 'mix' : 'policy') }}</small>
        </button>
        <p class="eco-muted">{{ l('policyHint') }}</p>
      </div>
      <form v-if="variant" class="eco-card eco-stack" @submit.prevent="savePolicy">
        <div class="eco-form">
          <label
            >ID<input
              v-model.trim="variant.id"
              :disabled="!creating"
              required
              pattern="[A-Za-z][A-Za-z0-9_]{0,79}"
          /></label>
          <label>{{ l('name') }}<input v-model.trim="variant.name" required /></label>
          <label
            >{{ l('kind')
            }}<select :value="kind" @change="selectMode">
              <option value="policy">{{ l('policy') }}</option>
              <option value="mix">{{ l('mix') }}</option>
            </select></label
          >
          <template v-if="kind === 'policy' && defense">
            <label
              >{{ l('budget')
              }}<input
                v-model.number="variant.budget"
                type="number"
                step="any"
                min="0"
                :disabled="!!replay.trim()"
            /></label>
            <label>{{ l('replay') }}<input v-model="replay" placeholder="45, 40, 50" /></label>
          </template>
        </div>
        <template v-if="kind === 'policy'">
          <p class="eco-muted">{{ l('overrideHint') }}</p>
          <div class="eco-form">
            <label v-for="p in e.plan.params" :key="p.key"
              >{{ p.name }}
              <input
                type="number"
                step="any"
                :value="variant.params[p.key]"
                :placeholder="String(p.value)"
                :min="p.min"
                :max="p.max"
                @change="override(p.key, $event)"
              />
            </label>
          </div>
        </template>
        <template v-else>
          <p class="eco-muted">{{ l('cohortHint') }} · {{ e.plan.settings.players }}</p>
          <div v-for="(cohort, i) in variant.cohorts" :key="i" class="eco-flex">
            <select v-model="cohort.scenario">
              <option value="baseline">{{ l('baseline') }}</option>
              <option v-for="s in singlePolicies" :key="s.id" :value="s.id">{{ s.name }}</option>
            </select>
            <input v-model.number="cohort.players" type="number" min="1" required />
            <button type="button" @click="variant.cohorts?.splice(i, 1)">×</button>
          </div>
          <button
            type="button"
            @click="variant.cohorts?.push({ players: 1, scenario: 'baseline' })"
          >
            ＋ {{ l('cohort') }}
          </button>
        </template>
        <div class="eco-flex">
          <button type="submit" class="eco-primary">{{ l('saveActive') }}</button>
          <button type="button" @click="variant = undefined">{{ l('cancel') }}</button>
          <button
            v-if="!creating"
            type="button"
            class="eco-danger"
            @click="removePolicy(variant.id)"
          >
            {{ l('delete') }}
          </button>
        </div>
      </form>
      <div v-else class="eco-card eco-blank">{{ l('pickPolicy') }}</div>
    </div>
    <section v-else class="eco-card eco-stack">
      <p class="eco-muted">{{ l('sweepHint') }}</p>
      <form class="eco-form" @submit.prevent="scan">
        <label
          >{{ l('parameter')
          }}<select v-model="trial" required>
            <option v-for="p in e.plan.params" :key="p.key" :value="p.key">{{ p.name }}</option>
          </select></label
        >
        <label>{{ l('values') }}<input v-model="values" placeholder="10, 20, 30" required /></label>
        <label
          >{{ l('target')
          }}<select :value="target" @change="setTarget">
            <option value="balance">{{ l('closing') }}</option>
            <option value="metric">{{ l('port_metric') }}</option>
          </select></label
        >
        <label v-if="target === 'balance'"
          >{{ l('resource')
          }}<select v-model="targetId" required>
            <option v-for="r in e.plan.resources" :key="r.id" :value="r.id">{{ r.name }}</option>
          </select></label
        >
        <label v-else
          >{{ l('port_metric') }}<input v-model.trim="targetId" placeholder="clearRate" required
        /></label>
        <label>{{ l('goal') }}<input v-model="goal" :placeholder="l('optional')" /></label>
        <button class="eco-primary" type="submit" :disabled="e.busy || !e.plan.params.length">
          {{ l('sweep') }}
        </button>
      </form>
      <div v-if="e.report" class="eco-stack">
        <h4>{{ e.report.key }} → {{ e.report.target.key }}</h4>
        <span v-if="e.report.closest" class="eco-badge"
          >{{ l('closest') }} {{ fmt(e.report.closest.value) }} · {{ l('mean') }}
          {{ fmt(e.report.closest.mean) }} · Δ {{ fmt(e.report.closest.error) }}</span
        >
        <table>
          <thead>
            <tr>
              <th>{{ e.report.key }}</th>
              <th>{{ l('mean') }}</th>
              <th>P10</th>
              <th>P50</th>
              <th>P90</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="pt in e.report.points" :key="pt.value">
              <td>{{ pt.value }}</td>
              <td>{{ fmt(pt.stats.mean) }}</td>
              <td>{{ fmt(pt.stats.p10) }}</td>
              <td>{{ fmt(pt.stats.p50) }}</td>
              <td>{{ fmt(pt.stats.p90) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
