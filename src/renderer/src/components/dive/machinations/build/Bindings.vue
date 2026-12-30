<script setup lang="ts">
import { computed, ref } from 'vue'
import { traceDuel } from '@shared/gameAssets/build/analyze'
import { useBuild } from './state'
import { fmt, input } from '../simulation/editor'
import FormulaEditor from '../simulation/FormulaEditor.vue'
const emit = defineEmits<{ numbers: [] }>()
const e = useBuild(),
  { l } = e
const b = computed(() => e.doc.bindings)
const p = computed(() => e.numerical?.processes.find((a) => a.id === b.value.process))
const filter = ref(''),
  linked = ref(false)
const rows = computed(
  () =>
    e.numerical?.inputs.filter(
      (v) =>
        (v.name + ' ' + v.id).toLowerCase().includes(filter.value.toLowerCase()) &&
        (!linked.value || b.value.self[v.id] || b.value.other[v.id])
    ) ?? []
)
const sides = ['self', 'other'] as const
const drawVars = computed(() => {
  if (!e.numerical || !p.value) return []
  const doc = e.numerical
  let vars: Record<string, number> = {}
  try {
    const run = traceDuel(
      { ...e.doc, bindings: { ...b.value, draw: undefined } },
      doc,
      e.doc.active,
      e.doc.loadouts.find((x) => x.id !== e.doc.active)?.id ?? e.doc.active
    )
    vars = { ...run.inputs, ...run.result.values, iteration: run.result.iterations }
  } catch {
    /* An incomplete loadout can still configure the expression. */
  }
  return [
    ...doc.inputs,
    ...doc.formulas,
    ...p.value.locals,
    { id: 'iteration', name: l('iteration') }
  ].map((v) => ({ id: v.id, name: v.name, value: vars[v.id] ?? 0 }))
})
function bind(key: string, side: 'self' | 'other', value: string) {
  if (value) {
    delete b.value[side === 'other' ? 'self' : 'other'][key]
    b.value[side][key] = value
  } else delete b.value[side][key]
}
function choose(id: string) {
  b.value.process = id || undefined
  delete b.value.draw
}
defineOptions({ name: 'BuildBindings' })
</script>
<template>
  <div class="b-scroll">
    <div class="b-content">
      <div class="b-line">
        <h2>{{ l('bindings') }}</h2>
        <span class="sim-flex" /><button v-if="e.numerical" @click="emit('numbers')">
          ∑ {{ l('openNumerical') }} ↗
        </button>
      </div>
      <section v-if="!e.numerical" class="b-card">
        <p>{{ l('noNumerical') }}</p>
      </section>
      <template v-else>
        <section class="b-card">
          <div class="b-line">
            <h3>{{ e.numerical.title }}</h3>
            <span class="sim-flex" /><small>{{ l('revision') }} {{ e.numerical.revision }}</small>
          </div>
          <p v-if="e.numerical.notes" class="sim-note">{{ e.numerical.notes }}</p>
          <label
            >{{ l('process')
            }}<select :value="b.process ?? ''" @change="choose(input($event))">
              <option value="">—</option>
              <option v-for="v in e.numerical.processes" :key="v.id" :value="v.id">
                {{ v.name }} · {{ v.id }}
              </option>
            </select></label
          >
          <template v-if="p">
            <div class="b-line">
              <span>{{ l('draw') }}</span
              ><input
                class="grow mono"
                :value="b.draw"
                @change="b.draw = input($event).trim() || undefined"
              /><FormulaEditor
                :title="l('draw')"
                :value="b.draw"
                :variables="drawVars"
                @apply="b.draw = $event"
              />
            </div>
            <p class="sim-note">{{ l('drawHint') }}</p>
            <details class="b-choice">
              <summary>{{ l('step') }} · {{ p.steps.length }}</summary>
              <div v-for="(s, i) in p.steps" :key="i" class="b-effect">
                <strong>{{ i + 1 }} · {{ s.name }}</strong
                ><code v-if="s.when"> [{{ s.when }}]</code>
                <p v-for="(v, k) in s.set" :key="k">
                  <code>{{ k }} ← {{ v }}</code>
                </p>
              </div>
            </details>
          </template>
        </section>
        <section class="b-card">
          <div class="b-line">
            <h3>{{ l('attributes') }} → {{ l('numerical') }}</h3>
            <span class="sim-flex" /><label class="b-check"
              ><input type="checkbox" v-model="linked" />{{ l('filterOnly') }}</label
            ><input type="search" v-model="filter" :placeholder="l('find')" />
          </div>
          <p class="sim-note">{{ l('bindingHint') }}</p>
          <div v-for="side in sides" :key="side">
            <template v-for="(attr, k) in b[side]" :key="k">
              <button
                v-if="!e.numerical?.inputs.some((x) => x.id === k)"
                class="danger"
                @click="delete b[side][k]"
              >
                {{ k }} ← {{ attr }} ×
              </button>
            </template>
          </div>
          <div class="sim-scroll">
            <table class="sim-table">
              <thead>
                <tr>
                  <th>{{ l('numerical') }}</th>
                  <th>{{ l('base') }}</th>
                  <th v-for="side in sides" :key="side">{{ l(side) }}</th>
                  <th>{{ l('activePlan') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="v in rows" :key="v.id">
                  <td>
                    {{ v.name }} <small>{{ v.id }}</small>
                  </td>
                  <td>{{ fmt(v.value) }} {{ v.unit }}</td>
                  <td v-for="side in sides" :key="side">
                    <select
                      :value="b[side][v.id] ?? ''"
                      :aria-label="l(side) + ' · ' + v.name"
                      @change="bind(v.id, side, input($event))"
                    >
                      <option value="">—</option>
                      <option v-for="a in e.doc.attributes" :key="a.id" :value="a.id">
                        {{ a.name }}
                      </option>
                    </select>
                  </td>
                  <td class="sim-value">{{ fmt(e.resolved?.attributes[b.self[v.id] ?? '']) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>
