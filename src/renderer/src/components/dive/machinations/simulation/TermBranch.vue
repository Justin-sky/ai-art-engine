<script setup lang="ts">
import { computed } from 'vue'
import {
  type Term,
  type TraceValue,
  children,
  formulaText
} from '@shared/gameAssets/simulation/formulaTree'
import { fmt } from './editor'
import { useBuildText } from '../build/labels'

const props = defineProps<{
  term: Term
  path: number[]
  selected: string
  trace: Map<Readonly<Term>, TraceValue>
  names: Record<string, string>
  prefix?: string
}>()
const emit = defineEmits<{ select: [path: number[]]; place: [path: number[], key: string] }>()
const l = useBuildText()
const result = computed(() => {
  const value = props.trace.get(props.term)
  if (value === undefined) return l('skipped')
  if (typeof value === 'number') return fmt(value)
  const list = JSON.stringify(value)
  return list.length > 40 ? list.slice(0, 36) + '…]' : list
})
const args = computed(() => children(props.term))
const label = computed(() => {
  const t = props.term
  if (t.t === 'id') return props.names[t.name] ?? t.name
  if (t.t === 'bin')
    return (
      (
        {
          '*': '×',
          '/': '÷',
          '-': '−',
          '&&': l('and'),
          '||': l('or'),
          '>=': '≥',
          '<=': '≤',
          '!=': '≠'
        } as Record<string, string>
      )[t.op] ?? t.op
    )
  if (t.t === 'un') return t.op === '-' ? l('unary') : t.op
  if (t.t === 'tern') return l('if')
  if (t.t === 'call') return l(t.fn)
  if (t.t === 'arr') return '[…]'
  if (t.t === 'idx') return '[i]'
  return formulaText(t)
})
function argLabel(i: number) {
  const t = props.term
  return t.t === 'tern' || (t.t === 'call' && t.fn === 'if')
    ? l(['cond', 'then', 'else'][i] ?? 'args')
    : ''
}
const zero = computed(
  () =>
    props.term.t === 'bin' &&
    ['/', '%'].includes(props.term.op) &&
    props.trace.get(props.term.b) === 0
)
</script>
<template>
  <div class="term-row">
    <button
      type="button"
      class="term"
      :class="[term.t, { chosen: selected === path.join('.'), quiet: !trace.has(term), zero }]"
      :title="zero ? l('division') : formulaText(term)"
      :aria-pressed="selected === path.join('.')"
      @click="emit('select', path)"
      @dragover.prevent
      @drop.prevent.stop="
        emit('place', path, $event.dataTransfer?.getData('application/x-formula-variable') ?? '')
      "
    >
      <small v-if="prefix">{{ prefix }}</small
      ><b>{{ label }}</b>
      <strong v-if="term.t !== 'num'">{{ zero ? '⚠ ' : '' }}{{ result }}</strong>
    </button>
    <div class="branches" v-if="args.length">
      <div class="connector" v-for="(v, i) in args" :key="i">
        <TermBranch
          :term="v"
          :path="[...path, i]"
          :selected="selected"
          :trace="trace"
          :names="names"
          :prefix="argLabel(i)"
          @select="emit('select', $event)"
          @place="(p, k) => emit('place', p, k)"
        />
      </div>
    </div>
  </div>
</template>
<style scoped>
.term-row {
  display: flex;
  align-items: center;
  position: relative;
  width: max-content;
  --wire: color-mix(in srgb, var(--text) 27%, transparent);
}
.term-row button.term {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-width: 60px;
  max-width: 228px;
  min-height: 35px;
  padding: 6px 10px;
  text-align: left;
  font-size: 13px;
  border-radius: 8px;
  box-shadow: 0 2px 7px #0001;
  border: 1px solid var(--wire);
  background: var(--bg-panel, var(--bg-input));
  color: var(--text);
  cursor: pointer;
}
.term-row button.term:hover,
.term-row button.term.chosen {
  border-color: var(--fx);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--fx) 22%, transparent);
}
.term small {
  position: absolute;
  top: -10px;
  left: 4px;
  padding: 0 4px;
  line-height: 15px;
  font-size: 11px;
  background: var(--bg-input);
  color: var(--text-secondary, var(--text));
  border-radius: 4px;
}
.term b {
  white-space: normal;
  overflow-wrap: anywhere;
  font-weight: 600;
  line-height: 1.3;
}
.term.bin b {
  font-size: 18px;
  font-weight: 550;
  line-height: 20px;
}
.term.id b {
  color: var(--fx-blue);
}
.term.num b {
  color: var(--fx-gold);
  font:
    600 13px/1.4 ui-monospace,
    monospace;
}
.term strong {
  font:
    600 13px/1.4 ui-monospace,
    monospace;
  color: var(--fx);
  overflow-wrap: anywhere;
}
.term.quiet:not(.chosen) {
  opacity: 0.58;
}
.term.zero strong {
  color: var(--fx-gold);
}
.branches {
  position: relative;
  margin-left: 14px;
}
.branches:before,
.connector:before {
  content: '';
  position: absolute;
  top: 50%;
  width: 14px;
  border-top: 1.5px solid var(--wire);
}
.branches:before {
  left: -14px;
}
.connector {
  position: relative;
  padding: 7px 0 7px 14px;
}
.connector:before {
  left: 0;
}
.connector:after {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  border-left: 1.5px solid var(--wire);
}
.connector:first-child:after {
  top: 50%;
}
.connector:last-child:after {
  bottom: 50%;
}
.connector:only-child:after {
  display: none;
}
</style>
