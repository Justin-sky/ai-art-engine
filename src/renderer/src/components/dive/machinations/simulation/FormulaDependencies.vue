<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'
import {
  curveSpan,
  NumericalKernel,
  valueOf,
  type Values
} from '@shared/gameAssets/simulation/numeric'
import { fmt, input, useSimText } from './editor'
import { dependencyLayout, formulaDependencies } from './inspection'
import FormulaEditor from './FormulaEditor.vue'

const props = defineProps<{ doc: NumericalDocument; values?: Values; editable?: boolean }>()
const emit = defineEmits<{
  change: []
  locate: [group: 'inputs' | 'tables' | 'formulas', index: number]
}>()
const l = useSimText()
const marker = 'dep-' + useId()
const pane = ref<HTMLElement>()
const selected = ref('')
const scale = ref(100)
const graph = computed(() => formulaDependencies(props.doc))
const active = computed(
  () =>
    graph.value.nodes.get(selected.value) ??
    graph.value.nodes.get(props.doc.formulas.at(-1)?.id ?? '') ??
    graph.value.nodes.values().next().value
)
const layout = computed(() => active.value && dependencyLayout(graph.value, active.value))
const q = computed(() =>
  active.value?.kind === 'formulas' ? props.doc.formulas[active.value.index] : undefined
)
const parameter = computed(() =>
  active.value?.kind === 'inputs' ? props.doc.inputs[active.value.index] : undefined
)
const stats = computed<Values>(() => {
  if (props.values) return props.values
  try {
    return new NumericalKernel(props.doc).evaluate()
  } catch {
    return {}
  }
})
const lookup = computed(() => {
  const curve = q.value?.curve
  const table = props.doc.tables.find((t) => t.id === curve?.table)
  if (!curve || !table?.rows.length || !q.value || stats.value[q.value.id] == null) return
  const key = valueOf(q.value.formula, stats.value)
  const { lo, hi } = curveSpan(table, curve, key)
  return { table, key, points: [...new Set([lo, hi])].map((i) => table.rows[i]!) }
})
function value(key: string) {
  const n = graph.value.nodes.get(key)!
  if (n.kind === 'missing') return l('missingReference')
  if (n.kind === 'tables') return l('row') + ' × ' + props.doc.tables[n.index]!.rows.length
  const item = props.doc[n.kind][n.index]!
  return (
    fmt(stats.value[key] ?? ('value' in item ? item.value : undefined)) + ' ' + (item.unit ?? '')
  )
}
function center() {
  if (!pane.value || !active.value) return
  const pos = layout.value?.positions.get(active.value.key)
  if (!pos) return
  pane.value.scrollLeft = ((pos.x + 89) * scale.value) / 100 - pane.value.clientWidth / 2
  pane.value.scrollTop = ((pos.y + 40) * scale.value) / 100 - pane.value.clientHeight / 2
}
watch([active, scale], () => void nextTick(center), { immediate: true })
function resetScale() {
  scale.value = 100
  center()
}
function setInput(ev: Event) {
  if (!props.editable || !parameter.value) return
  const field = ev.target as HTMLInputElement
  if (!input(ev).trim() || !field.checkValidity()) {
    field.value = String(parameter.value.value)
    return
  }
  parameter.value.value = field.valueAsNumber
  emit('change')
}
function setFormula(v: string) {
  if (!props.editable || !q.value) return
  q.value.formula = v
  emit('change')
}
</script>
<template>
  <section v-if="active && layout" class="sim-card sim-stack dep" data-formula-dependencies>
    <div class="sim-line">
      <h3>{{ l('dependencies') }}</h3>
      <select
        :value="active.key"
        :aria-label="l('dependencies')"
        @change="selected = input($event)"
      >
        <option v-for="n in graph.nodes.values()" :key="n.key" :value="n.key">
          {{ n.name }} · {{ n.key }}
        </option>
      </select>
      <button :disabled="scale <= 40" @click="scale -= 10">−</button>
      <button @click="resetScale">{{ scale }}%</button>
      <button :disabled="scale >= 150" @click="scale += 10">＋</button>
    </div>
    <p class="sim-note">{{ l('depHint') }} {{ layout.local ? l('depWindow') : '' }}</p>
    <div ref="pane" class="dep-pane sim-scroll">
      <div
        class="dep-stage"
        :style="{ width: layout.width + 'px', height: layout.height + 'px', zoom: scale / 100 }"
      >
        <svg :width="layout.width" :height="layout.height" aria-hidden="true">
          <defs>
            <marker :id="marker" markerWidth="6" markerHeight="6" refX="4" refY="3" orient="auto">
              <path d="M0 0L5 3L0 6Z" fill="context-stroke" />
            </marker>
          </defs>
          <path
            v-for="(w, i) in layout.wires"
            :key="i"
            :d="w.path"
            fill="none"
            :stroke="w.active ? 'var(--sim-accent)' : 'var(--sim-dim)'"
            :opacity="w.active ? 1 : 0.38"
            :stroke-width="w.active ? 2 : 1.5"
            :marker-end="'url(#' + marker + ')'"
          />
        </svg>
        <button
          v-for="{ node, x, y } in layout.positions.values()"
          :key="node.key"
          class="dep-node"
          :style="{ left: x + 'px', top: y + 'px' }"
          :data-dependency="node.key"
          :class="{
            active: node.key === active.key,
            muted: !layout.related.has(node.key),
            missing: node.kind === 'missing'
          }"
          :title="node.name + ' · ' + node.key + ' · ' + value(node.key)"
          :aria-pressed="node.key === active.key"
          @click="selected = node.key"
        >
          <small>{{ node.kind === 'missing' ? '!' : l(node.kind) }} · {{ node.key }}</small>
          <b>{{ node.name }}</b>
          <code>{{ value(node.key) }}</code>
        </button>
      </div>
    </div>
    <div class="sim-line">
      <strong>{{ active.name }}</strong
      ><code>{{ active.key }}</code>
      <span v-if="q" class="mono">= {{ q.formula }}</span>
      <span class="sim-value">{{ value(active.key) }}</span>
      <span class="sim-flex" />
      <template v-if="editable">
        <input
          v-if="parameter"
          type="number"
          step="any"
          :value="parameter.value"
          :min="parameter.min"
          :max="parameter.max"
          :aria-label="parameter.name"
          @change="setInput"
        />
        <FormulaEditor
          v-if="q"
          :doc="doc"
          :index="active.index"
          :title="q.name"
          :value="q.formula"
          :lookup="!!q.curve"
          @apply="setFormula"
        />
        <button
          v-if="active.kind !== 'missing'"
          data-locate-number
          @click="emit('locate', active.kind, active.index)"
        >
          {{ l('locate') }}
        </button>
      </template>
    </div>
    <div v-if="lookup && q?.curve" class="sim-line sim-note">
      <strong
        >{{ lookup.table.name }} ·
        {{ l(q.curve.mode === 'linear' ? 'linear' : 'stepMode') }}</strong
      >
      <code>{{ q.curve.x }} = {{ fmt(lookup.key) }}</code> →
      <code v-for="(r, i) in lookup.points" :key="i"
        >({{ fmt(r[q.curve.x]) }}, {{ fmt(r[q.curve.y]) }})</code
      >
      → <code>{{ q.curve.y }} = {{ fmt(stats[q.id]) }}</code>
    </div>
    <div v-for="kind in ['parents', 'users'] as const" :key="kind" class="sim-line dep-links">
      <small
        >{{ l(kind === 'parents' ? 'upstream' : 'downstream') }} · {{ active[kind].length }}</small
      >
      <button v-for="key in active[kind]" :key="key" :title="key" @click="selected = key">
        {{ graph.nodes.get(key)?.name }} · {{ value(key) }}
      </button>
    </div>
  </section>
</template>
<style scoped>
.dep {
  gap: 9px;
}
.dep select {
  width: min(290px, 100%);
}
.dep-pane {
  background:
    radial-gradient(circle, var(--border) 1px, transparent 1.3px) 0 0 / 18px 18px,
    var(--bg);
  max-height: clamp(220px, 42vh, 480px);
}
.dep-stage {
  position: relative;
  margin-inline: auto;
}
.dep-stage svg {
  display: block;
}
.dep .dep-node {
  position: absolute;
  width: 178px;
  height: 80px;
  display: grid;
  text-align: left;
  gap: 2px;
  padding: 8px 12px;
}
.dep-node > * {
  overflow: hidden;
  text-overflow: ellipsis;
}
.dep-node b {
  font-size: 14px;
}
.dep-node small {
  font-size: 11px;
  color: var(--sim-dim);
}
.dep-node code {
  color: var(--sim-accent);
}
.dep .dep-node.active {
  background: var(--bg-panel);
  box-shadow: inset 4px 0 var(--sim-accent);
}
.dep-node.muted {
  opacity: 0.65;
}
.dep .missing,
.dep .missing code {
  color: var(--sim-warn);
  border-color: var(--sim-warn);
}
.dep-links {
  max-height: 104px;
  overflow: auto;
}
.dep-links button {
  text-overflow: ellipsis;
  overflow: hidden;
  min-height: 25px;
  padding-block: 2px;
}
</style>
