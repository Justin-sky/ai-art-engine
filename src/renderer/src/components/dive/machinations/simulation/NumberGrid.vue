<script setup lang="ts">
import FormulaEditor from './FormulaEditor.vue'
import { computed } from 'vue'
import type { NumericEditor } from './state'
import { fmt, move, input, number } from './editor'
import type { NumberInput, Calculation } from '@shared/gameAssets/simulation/types'
const props = defineProps<{ e: NumericEditor; group: 'inputs' | 'formulas' }>()
const { e } = props
const { l } = e
const rows = computed(() =>
  e.doc[props.group].map((q, index) => ({ q, index })).filter((r) => e.search(r.q))
)
const size = 48
const offset = computed(() => {
  const selected = rows.value.findIndex((row) => row.index === e.selection)
  return Math.floor(Math.max(0, selected) / size) * size
})
const page = computed(() => rows.value.slice(offset.value, offset.value + size))
function turn(delta: number) {
  const row = rows.value[offset.value + delta * size]
  if (row) {
    e.selection = row.index
    e.openDetail = -1
  }
}
function optional(item: NumberInput, key: 'min' | 'max', ev: Event) {
  item[key] = number(ev)
  e.commit()
}
function cols(q: Calculation) {
  return e.doc.tables.find((t) => t.id === q.curve?.table)?.columns ?? []
}
function reorder(i: number, delta: number) {
  move<NumberInput | Calculation>(e.doc[props.group], i, delta)
  e.selection = i + delta
  e.openDetail = -1
  e.commit()
}
</script>
<template>
  <div v-if="e.doc[group].length" class="sim-stack">
    <div class="sim-line">
      <input
        v-model="e.query"
        class="sim-search"
        type="search"
        :placeholder="l('filter')"
        @input="e.selection = 0"
      /><small class="sim-note">{{ l('changeId') }}</small>
      <template v-if="rows.length > size">
        <button :disabled="!offset" :aria-label="l('previous')" @click="turn(-1)">‹</button>
        <span>{{ offset + 1 }}–{{ offset + page.length }} / {{ rows.length }}</span>
        <button :disabled="offset + size >= rows.length" :aria-label="l('next')" @click="turn(1)">
          ›
        </button>
      </template>
    </div>
    <div class="sim-scroll">
      <table class="sim-table">
        <thead>
          <tr>
            <th>#</th>
            <th>{{ l('name') }}</th>
            <th>{{ l('id') }}</th>
            <th>{{ l(group === 'inputs' ? 'value' : 'expression') }}</th>
            <th v-if="group === 'formulas'">{{ l('preview') }}</th>
            <th>{{ l('unit') }}</th>
            <th>{{ l('actions') }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="{ q, index: i } in page" :key="q.id">
            <tr :data-number-index="i">
              <td>{{ i + 1 }}</td>
              <td><input v-model.lazy="q.name" :aria-label="l('name')" @change="e.update" /></td>
              <td>
                <input
                  class="mono"
                  :value="q.id"
                  :aria-label="l('id')"
                  :title="l('idHint')"
                  @change="e.id(q, $event)"
                />
              </td>
              <td v-if="'value' in q">
                <input
                  type="number"
                  v-model.lazy.number="q.value"
                  step="any"
                  :aria-label="l('value')"
                  @change="e.update"
                />
              </td>
              <template v-else>
                <td class="sim-formula">
                  <input
                    class="mono"
                    v-model.lazy="q.formula"
                    :aria-label="l('expression')"
                    @change="e.update"
                  />
                  <FormulaEditor
                    :value="q.formula"
                    :lookup="!!q.curve"
                    :title="q.name"
                    :doc="e.doc"
                    :index="i"
                    @apply="
                      (v) => {
                        q.formula = v
                        e.commit()
                      }
                    "
                  />
                  <button v-if="q.curve" class="sim-ref" @click="e.openDetail = i">
                    {{ q.curve.table }} · {{ q.curve.x }} → {{ q.curve.y }}
                  </button>
                </td>
                <td class="sim-value">{{ fmt(e.values[q.id]) }}</td>
              </template>
              <td>
                <input
                  class="sim-unit"
                  v-model.lazy="q.unit"
                  :aria-label="l('unit')"
                  @change="e.update"
                />
              </td>
              <td>
                <div class="sim-line">
                  <button
                    :class="{ active: e.openDetail === i }"
                    :title="l('detail')"
                    @click="e.openDetail = e.openDetail === i ? -1 : i"
                  >
                    {{ l('detail') }}
                  </button>
                  <button :disabled="!i" :title="l('up')" @click="reorder(i, -1)">↑</button>
                  <button
                    :disabled="i === e.doc[group].length - 1"
                    :title="l('down')"
                    @click="reorder(i, 1)"
                  >
                    ↓
                  </button>
                  <button
                    :disabled="e.full(group)"
                    :title="l('duplicate')"
                    @click="e.duplicate(group, i)"
                  >
                    ⧉
                  </button>
                  <button class="danger" :title="l('remove')" @click="e.remove(group, i)">×</button>
                </div>
              </td>
            </tr>
            <tr v-if="e.openDetail === i">
              <td :colspan="group === 'formulas' ? 7 : 6" class="sim-sub">
                <div class="sim-fields">
                  <template v-if="'value' in q">
                    <label
                      >{{ l('min')
                      }}<input
                        type="number"
                        :value="q.min"
                        step="any"
                        @change="optional(q, 'min', $event)"
                    /></label>
                    <label
                      >{{ l('max')
                      }}<input
                        type="number"
                        :value="q.max"
                        step="any"
                        @change="optional(q, 'max', $event)"
                    /></label>
                  </template>
                  <template v-else>
                    <label
                      >{{ l('lookup')
                      }}<select :value="q.curve?.table || ''" @change="e.curve(q, $event)">
                        <option value="">{{ l('direct') }}</option>
                        <option v-for="t in e.doc.tables" :key="t.id" :value="t.id">
                          {{ t.name }} · {{ t.id }}
                        </option>
                      </select></label
                    >
                    <template v-if="q.curve">
                      <label
                        >{{ l('independent')
                        }}<select v-model="q.curve.x" @change="e.update">
                          <option v-for="c in cols(q)" :key="c.id" :value="c.id">
                            {{ c.name }} · {{ c.id }}
                          </option>
                        </select></label
                      >
                      <label
                        >{{ l('dependent')
                        }}<select v-model="q.curve.y" @change="e.update">
                          <option v-for="c in cols(q)" :key="c.id" :value="c.id">
                            {{ c.name }} · {{ c.id }}
                          </option>
                        </select></label
                      >
                      <label
                        >{{ l('lookup')
                        }}<select v-model="q.curve.mode" @change="e.update">
                          <option value="linear">{{ l('linear') }}</option>
                          <option value="step">{{ l('stepMode') }}</option>
                        </select></label
                      >
                    </template>
                  </template>
                  <label
                    >{{ l('evidence')
                    }}<select
                      :value="q.evidence || ''"
                      @change="
                        ($event) => {
                          q.evidence = (input($event) || undefined) as typeof q.evidence
                          e.update()
                        }
                      "
                    >
                      <option value="">{{ l('unset') }}</option>
                      <option
                        v-for="v in ['configured', 'observed', 'assumed']"
                        :key="v"
                        :value="v"
                      >
                        {{ l(v) }}
                      </option>
                    </select></label
                  >
                  <label
                    >{{ l('source') }}<input v-model.lazy="q.source" @change="e.update"
                  /></label>
                </div>
                <p v-if="'formula' in q" class="sim-note">{{ l('curveHelp') }}</p>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </div>
</template>
