<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { connections } from '@shared/gameAssets/economy/analysis'
import type { EconomyPlan } from '@shared/gameAssets/economy/model'
import { useEconomy } from './studio'

type Link = NonNullable<EconomyPlan['overview']>[number]
const e = useEconomy()
const { l } = e
const expanded = ref(false)
const pair = ref('')
const signal = ref('')
const label = ref('')
const rows = computed(() => connections(e.plan, e.parent, undefined, true))
const siblings = computed(
  () => new Set(e.plan.modules.filter((m) => m.parent === e.parent).map((m) => m.id))
)
const displayed = computed(() => e.plan.overview?.filter((x) => siblings.value.has(x.from)) ?? [])
const id = (link: { from: string; to: string }) => link.from + '>' + link.to
const chosen = computed(() => rows.value.find((x) => id(x) === pair.value))
const current = computed(() => displayed.value.find((x) => id(x) === pair.value))
const active = computed(() =>
  chosen.value?.signals.find((s) => s.kind + ':' + s.key === signal.value)
)
function choose() {
  const present = current.value
  const first = chosen.value?.signals[0]
  signal.value = present
    ? present.kind + ':' + present.keys[0]
    : first
      ? first.kind + ':' + first.key
      : ''
  label.value = present?.label ?? ''
}
watch(
  () => e.parent,
  () => {
    pair.value = ''
    choose()
  }
)
function toggle(event: Event) {
  expanded.value = (event.target as HTMLDetailsElement).open
}
function save() {
  const c = chosen.value,
    a = active.value
  if (!c || !a || !label.value.trim()) return
  const prev = current.value
  const keys = prev?.kind === a.kind && prev.keys[0] === a.key ? prev.keys : [a.key]
  const item: Link = { from: c.from, to: c.to, keys, kind: a.kind, label: label.value.trim() }
  e.edit((p) => {
    const all = (p.overview ??= [])
    const index = all.findIndex((x) => id(x) === pair.value)
    if (index >= 0) all[index] = item
    else all.push(item)
  })
}
function remove(link: Link) {
  e.edit((p) => {
    p.overview = p.overview?.filter((x) => id(x) !== id(link))
  })
  pair.value = ''
  choose()
}
</script>
<template>
  <details class="eco-section" @toggle="toggle" data-overview-editor>
    <summary>{{ l('overviewEditor') }} · {{ displayed.length }}</summary>
    <div v-if="expanded" class="eco-stack">
      <p class="eco-muted">{{ l('overviewHint') }}</p>
      <div v-for="r in displayed" :key="id(r)" class="eco-flex">
        <button
          type="button"
          class="eco-inline eco-text-cut"
          :title="r.label"
          @click="
            () => {
              pair = id(r)
              choose()
            }
          "
        >
          {{ e.moduleName(r.from) }} → {{ e.moduleName(r.to) }} · {{ r.label }}
        </button>
        <span class="eco-fill" />
        <button type="button" class="eco-icon" :title="l('delete')" @click="remove(r)">×</button>
      </div>
      <form v-if="rows.length" class="eco-stack" @submit.prevent="save">
        <select v-model="pair" required @change="choose">
          <option value="" disabled>{{ l('connect') }}</option>
          <option v-for="r in rows" :key="id(r)" :value="id(r)">
            {{ e.moduleName(r.from) }} → {{ e.moduleName(r.to) }}
          </option>
        </select>
        <select v-model="signal" required>
          <option value="" disabled>{{ l('trigger') }}</option>
          <option
            v-for="s in chosen?.signals ?? []"
            :key="s.kind + ':' + s.key"
            :value="s.kind + ':' + s.key"
          >
            {{ l('port_' + s.kind) }} · {{ e.signalName(s.key, s.kind) }}
          </option>
        </select>
        <input v-model="label" required maxlength="20" :placeholder="l('linkLabel')" />
        <button type="submit" :disabled="!active || !label.trim()">
          {{ current ? l('edit') : l('add') }}
        </button>
      </form>
    </div>
  </details>
</template>
