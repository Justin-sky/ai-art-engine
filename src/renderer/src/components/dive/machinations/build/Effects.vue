<script setup lang="ts">
import { computed, toRaw } from 'vue'
import type { Modifier } from '@shared/gameAssets/build/types'
import { useBuild } from './state'
import { catalogPage } from './catalogPage'
import CatalogPager from './CatalogPager.vue'
import FormulaEditor from '../simulation/FormulaEditor.vue'
import { input, move } from '../simulation/editor'
const props = defineProps<{ effects: Modifier[]; source: string; tier?: number }>()
const emit = defineEmits<{ 'update:effects': [items: Modifier[]] }>()
const { page, pages, rows, start, reveal } = catalogPage(
  computed(() => props.effects),
  12
)
function addEffect() {
  emit('update:effects', [...props.effects, e.effect()])
  page.value = Math.floor(props.effects.length / 12) + 1
}
function reorder(index: number, dir: -1 | 1) {
  const next = props.effects.slice()
  move(next, index, dir)
  emit('update:effects', next)
  reveal(index + dir)
}
const e = useBuild()
const { l } = e
const vars = computed(() => [
  ...e.variables,
  { id: 'copies', name: l('copies'), value: props.tier ? 0 : 1 },
  {
    id: 'matched',
    name: l('matched'),
    value:
      props.tier == null ? 0 : (e.resolved?.matches.find((b) => b.id === props.source)?.count ?? 0)
  },
  { id: 'tier', name: l('tier'), value: props.tier ?? 0 }
])
// Capture the actual input before this effect's first application, not its own output.
const contexts = computed(() => {
  const lookup = new Map<Modifier, typeof vars.value>()
  const requested = new Map(rows.value.map((m) => [toRaw(m), m]))
  if (!requested.size) return lookup
  e.kernel?.resolve(
    toRaw(e.active),
    false,
    (effect, values) => {
      const target = requested.get(toRaw(effect))
      if (target && !lookup.has(target))
        lookup.set(
          target,
          vars.value.map((v) => ({ ...v, value: values[v.id] ?? v.value }))
        )
    },
    new Set([...requested.keys(), ...requested.values()])
  )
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
      <button v-else :disabled="effects.length >= 128" @click="addEffect">
        ＋ {{ l('effects') }}
      </button>
    </div>
    <CatalogPager v-model="page" :pages="pages" :label="l('effects')" />
    <div v-for="(m, i) in rows" :key="start + i" class="b-stack b-effect">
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
        <button :disabled="start + i === 0" @click="reorder(start + i, -1)">↑</button>
        <button :disabled="start + i === effects.length - 1" @click="reorder(start + i, 1)">
          ↓
        </button>
        <button
          class="danger"
          @click="
            emit(
              'update:effects',
              effects.filter((_, index) => index !== start + i)
            )
          "
        >
          ×
        </button>
      </div>
      <div class="b-line">
        <span>{{ l('amount') }}</span
        ><input class="grow mono" v-model.lazy="m.amount" :aria-label="l('amount')" /><FormulaEditor
          :title="e.name(m.target, 'attributes')"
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
