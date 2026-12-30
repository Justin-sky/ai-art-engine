<script setup lang="ts">
import { computed } from 'vue'
import type { Formula } from '@shared/gameAssets/economy/model'
import { useSimText, input } from './editor'
type Option = { id: string; name?: string }
const p = defineProps<{
  values?: Record<string, Formula>
  keys?: Option[]
  choices?: Option[]
  a: string
  b: string
  suggest?: string
  fallback?: string
}>()
const emit = defineEmits<{ change: [v: Record<string, string>] }>()
const l = useSimText()
const rows = computed(() => Object.entries(p.values ?? {}))
const possible = computed(() => p.keys?.find((k) => !Object.hasOwn(p.values ?? {}, k.id)))
function freeKey() {
  if (p.keys) return possible.value?.id
  let n = 1
  while (Object.hasOwn(p.values ?? {}, 'result' + n)) n++
  return 'result' + n
}
function add() {
  const k = freeKey()
  if (k) replace([...rows.value, [k, p.choices?.[0]?.id ?? p.fallback ?? '0']])
}
function replace(rows: [string, Formula][]) {
  emit('change', Object.fromEntries(rows.map(([key, val]) => [key, String(val)])))
}
function change(index: number, value: Event, side: 0 | 1) {
  const updated = rows.value.slice()
  const next: [string, Formula] = [...updated[index]!]
  const v = input(value).trim()
  if (
    side === 0 &&
    (!v ||
      ['__proto__', 'prototype', 'constructor'].includes(v) ||
      updated.some(([k], i) => i !== index && k === v))
  ) {
    ;(value.target as HTMLInputElement).value = next[0]
    return
  }
  next[side] = v
  updated[index] = next
  replace(updated)
}
</script>
<template>
  <div class="sim-stack joint-map">
    <div class="sim-line">
      <strong>{{ a }} ← {{ b }}</strong
      ><span class="grow"></span>
      <button
        type="button"
        :disabled="!!(keys && !possible) || !!(choices && !choices.length)"
        :title="(keys && !keys.length) || (choices && !choices.length) ? l('noInput') : l('create')"
        @click="add"
      >
        ＋ {{ l('create') }}
      </button>
    </div>
    <div v-for="([k, v], i) in rows" :key="k" class="joint-pair">
      <select v-if="keys" :value="k" :aria-label="a" @change="change(i, $event, 0)">
        <option v-if="!keys.some((x) => x.id === k)" :value="k">{{ k }} ?</option>
        <option
          v-for="x in keys"
          :key="x.id"
          :value="x.id"
          :disabled="k !== x.id && Object.hasOwn(values ?? {}, x.id)"
        >
          {{ x.name ? x.name + ' · ' : '' }}{{ x.id }}
        </option>
      </select>
      <input v-else class="mono" :aria-label="a" :value="k" @change="change(i, $event, 0)" />
      <span>←</span>
      <select v-if="choices" :value="v" :aria-label="b" @change="change(i, $event, 1)">
        <option v-if="!choices.some((x) => x.id === v)" :value="v">{{ v }} ?</option>
        <option v-for="x in choices" :key="x.id" :value="x.id">
          {{ x.name ? x.name + ' · ' : '' }}{{ x.id }}
        </option>
      </select>
      <input
        v-else
        class="mono"
        :aria-label="b"
        :value="v"
        :list="suggest"
        @change="change(i, $event, 1)"
      />
      <button class="danger" :title="l('remove')" @click="replace(rows.filter((_, j) => i !== j))">
        ×
      </button>
    </div>
  </div>
</template>
