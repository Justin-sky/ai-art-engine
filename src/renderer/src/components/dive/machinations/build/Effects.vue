<script setup lang="ts">
import { computed } from 'vue'
import type { Modifier } from '@shared/gameAssets/build/types'
import { useBuild } from './state'
import FormulaEditor from '../simulation/FormulaEditor.vue'
import { input, move } from '../simulation/editor'
const props = defineProps<{ effects: Modifier[]; source: string; tier?: number }>()
const emit = defineEmits<{ 'update:effects': [items: Modifier[]] }>()
function reorder(index: number, dir: -1 | 1) {
  const next = props.effects.slice()
  move(next, index, dir)
  emit('update:effects', next)
}
const e = useBuild()
const { l } = e
const vars = computed(() => [
  ...e.variables,
  { id: 'copies', name: l('copies'), value: props.tier ? 0 : 1 },
  {
    id: 'matched',
    name: l('matched'),
    value: e.resolved?.matches.find((b) => b.id === props.source)?.count ?? 0
  },
  { id: 'tier', name: l('tier'), value: props.tier ?? 0 }
])
// Capture the actual input before this effect's first application, not its own output.
const contexts = computed(() => {
  const lookup = new Map<Modifier, typeof vars.value>()
  const requested = new Set(props.effects)
  e.kernel?.resolve(e.active, false, (effect, values) => {
    if (requested.has(effect) && !lookup.has(effect))
      lookup.set(
        effect,
        vars.value.map((v) => ({ ...v, value: values[v.id] ?? v.value }))
      )
  })
  return lookup
})
const ops = {
  add: 'add',
  multiply: 'multiply',
  percent: 'percent',
  set: 'set',
  max: 'atLeast',
  min: 'atMost'
}
defineOptions({ name: 'BuildEffects' })
</script>
<template>
  <div class="b-stack">
    <div class="b-line">
      <strong>{{ l('effects') }} · {{ effects.length }}</strong
      ><span class="sim-flex" />
      <button v-if="!e.doc.attributes.length" @click="e.go('attributes')">
        {{ l('addAttribute') }}
      </button>
      <button v-else @click="emit('update:effects', [...effects, e.effect()])">
        ＋ {{ l('effects') }}
      </button>
    </div>
    <div v-for="(m, i) in effects" :key="i" class="b-stack b-effect">
      <div class="b-line">
        <select v-model="m.target" :aria-label="l('attributes')" class="grow">
          <option v-for="a in e.doc.attributes" :value="a.id" :key="a.id">
            {{ a.name }} · {{ a.id }}
          </option>
        </select>
        <select v-model="m.op" :aria-label="l('op')">
          <option v-for="(name, key) in ops" :value="key" :key="key">{{ l(name) }}</option>
        </select>
        <label class="b-check"
          >{{ l('priority')
          }}<input class="b-short" type="number" step="1" v-model.lazy.number="m.priority"
        /></label>
        <button :disabled="i === 0" @click="reorder(i, -1)">↑</button>
        <button :disabled="i === effects.length - 1" @click="reorder(i, 1)">↓</button>
        <button
          class="danger"
          @click="
            emit(
              'update:effects',
              effects.filter((_, index) => index !== i)
            )
          "
        >
          ×
        </button>
      </div>
      <div class="b-line">
        <span>{{ l('amount') }}</span
        ><input class="grow mono" v-model.lazy="m.amount" :aria-label="l('amount')" /><FormulaEditor
          :title="e.name(m.target)"
          :value="m.amount"
          :variables="contexts.get(m) ?? vars"
          @apply="m.amount = $event"
        />
      </div>
      <small class="sim-note" v-if="typeof m.amount === 'string' || m.when">{{
        l(contexts.has(m) ? 'previewFirst' : 'previewInactive')
      }}</small>
      <div class="b-line">
        <span>{{ l('condition') }}</span
        ><input
          class="grow mono"
          :value="m.when"
          placeholder="1"
          :aria-label="l('condition')"
          @change="m.when = input($event).trim() || undefined"
        /><FormulaEditor
          :title="l('condition')"
          :value="m.when"
          :variables="contexts.get(m) ?? vars"
          :fallback="1"
          @apply="m.when = $event"
        />
      </div>
    </div>
  </div>
</template>
