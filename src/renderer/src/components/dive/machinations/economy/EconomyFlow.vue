<script setup lang="ts">
import { computed } from 'vue'
import { modulePath, postingPorts } from '@shared/gameAssets/economy/plan'
import type { Posting } from '@shared/gameAssets/economy/model'
import { useEconomy } from './studio'

import type { DataCatalog } from '@shared/gameAssets/economy/catalog'
import EconomyModuleSource from './EconomyModuleSource.vue'
import { moduleSources } from './moduleSources'

const props = defineProps<{ id: string; resource: string; data?: DataCatalog }>()
const e = useEconomy()
const { l } = e
const module = computed(() => e.plan.modules.find((m) => m.id === props.id)!)
const sources = computed(() => moduleSources(e.plan.catalog?.links ?? [], props.id))
const driver = computed(() => {
  const trail = modulePath(e.plan, props.id)
  return e.plan.drivers.find((d) => trail.some((m) => m.id === d.module))
})
const isRank = computed(() => props.id === driver.value?.module + '_rank')
const tiers = computed(() => {
  const d = driver.value
  if (d?.kind !== 'defense' || (!isRank.value && props.id !== d.module + '_rewards')) return []
  return e.plan.milestones.filter(
    (t) =>
      (t.track === 'rank') === isRank.value &&
      (!props.resource || Object.hasOwn(t.grants, props.resource))
  )
})
const stateName = (key: string) => e.signalName(key, 'attribute')
const line = (p: Posting) =>
  e.resourceName(p.resource) +
  ' × ' +
  (typeof p.amount === 'number' ? Math.abs(p.amount) : e.displayFormula(p.amount))
const rules = computed(() =>
  e.plan.rules
    .filter(
      (r) =>
        r.module === props.id &&
        (!props.resource || r.postings.some((p) => p.resource === props.resource))
    )
    .map((r) => {
      const inputs: string[] = [],
        outputs: string[] = [],
        expressions: string[] = []
      for (const p of r.postings) {
        const dirs = postingPorts(e.plan, p)
        if (p.recipient) {
          inputs.push(line(p))
          outputs.push(l(p.recipient) + ' · ' + line(p))
        } else if (dirs.length > 1)
          expressions.push(e.resourceName(p.resource) + ' = ' + e.displayFormula(p.amount))
        else if (dirs[0]?.direction === 'in') inputs.push(line(p))
        else if (dirs.length) outputs.push(line(p))
      }
      for (const a of r.effects ?? [])
        outputs.push(stateName(a.state) + ' · ' + l('op_' + a.op) + ' ' + e.displayFormula(a.value))
      if (r.emit) outputs.push(l('port_event') + ' · ' + e.signalName(r.emit, 'event'))
      return { r, inputs, outputs, expressions }
    })
)
const filterPorts = (dir: string) =>
  module.value.ports
    .filter(
      (p) =>
        p.direction === dir &&
        (!props.resource || p.kind !== 'resource' || p.key === props.resource)
    )
    .map((p) => e.signalName(p.key, p.kind))
</script>
<template>
  <div class="eco-leaf-rules eco-stack" :data-leaf="id">
    <div class="eco-flex">
      <h3>{{ module.name }}</h3>
      <span class="eco-fill" />
      <button
        v-if="e.sample"
        type="button"
        @click="e.trace({ module: id, resource: resource || undefined })"
      >
        {{ l('trace') }} ↗
      </button>
      <button type="button" @click="e.openRules(id)">{{ l('rules') }}</button>
    </div>
    <p class="eco-muted">{{ module.description }}</p>
    <article
      v-for="{ r, inputs, outputs, expressions } in rules"
      :key="r.id"
      class="eco-card eco-stack"
      :data-rule="r.id"
    >
      <header class="eco-flex">
        <strong>{{ r.name }}</strong>
        <span class="eco-fill" />
        <small class="eco-muted">{{ l(r.evidence ?? 'assumed') }}</small>
        <button type="button" @click="e.openRules(id, r.id)">{{ l('edit') }}</button>
      </header>
      <div class="eco-recipe">
        <div>
          <small>{{ l('in') }}</small>
          <span v-for="(a, i) in inputs" :key="i" class="eco-cost">{{ a }}</span>
          <span v-if="!inputs.length">—</span>
        </div>
        <b>→</b>
        <div>
          <small>{{ l('trigger') }}</small>
          <span v-if="r.on">{{ l('port_event') }} · {{ e.signalName(r.on, 'event') }}</span>
          <span v-else
            >{{ l('clock') }} · {{ r.at }}{{ r.every ? ' + ' + r.every + 'n' : ''
            }}{{ r.until != null ? ' ≤ ' + r.until : '' }}</span
          >
          <span v-if="r.delay">{{ l('delay') }} · {{ r.delay }}</span>
          <span v-if="r.oneOff">{{ l('scope_' + r.oneOff) }} · {{ l('once') }}</span>
          <span v-if="r.chance != null">{{ (100 * r.chance).toFixed(1) }}%</span>
          <code v-if="r.when" :title="r.when">{{ e.displayFormula(r.when) }}</code>
          <code v-for="(text, i) in expressions" :key="i">{{ text }}</code>
        </div>
        <b>→</b>
        <div>
          <small>{{ l('out') }}</small>
          <span v-for="(a, i) in outputs" :key="i" class="eco-gain">{{ a }}</span>
          <span v-if="!outputs.length">—</span>
        </div>
      </div>
      <small v-if="r.source" class="eco-muted">{{ r.source }}</small>
    </article>
    <article v-if="driver" class="eco-card eco-stack">
      <strong>{{ l('driver') }}</strong>
      <p>{{ l('driver_' + driver.kind) }}</p>
      <div class="eco-recipe">
        <div>
          <small>{{ l('in') }}</small
          ><span v-for="v in filterPorts('in')" :key="v" class="eco-cost">{{ v }}</span>
        </div>
        <b>→</b>
        <div>
          <strong>{{ module.name }}</strong>
        </div>
        <b>→</b>
        <div>
          <small>{{ l('out') }}</small
          ><span v-for="v in filterPorts('out')" :key="v" class="eco-gain">{{ v }}</span>
        </div>
      </div>
      <button
        v-for="t in tiers"
        :key="t.id"
        type="button"
        class="eco-tier-jump"
        @click="e.openRules(id, undefined, t.id)"
      >
        <strong
          >{{ l('track_' + (t.track ?? 'achievement')) }} {{ isRank ? '≤' : '≥' }}
          {{ t.threshold }}</strong
        >
        <span>{{
          Object.entries(t.grants)
            .map(([k, n]) => e.resourceName(k) + ' × ' + n)
            .join(' · ')
        }}</span>
        <span>{{ l('edit') }} ↗</span>
      </button>
    </article>
    <EconomyModuleSource
      v-for="source in sources"
      :key="source.id"
      :data="data"
      :source="source"
      :entries="sources.length === 1 ? (module.references ?? []) : []"
    />
    <EconomyModuleSource
      v-if="!sources.length && !rules.length && !driver && module.references?.length"
      :entries="module.references"
    />
    <p
      v-if="!sources.length && !rules.length && !driver && !module.references?.length"
      class="eco-muted"
    >
      {{ l('empty') }}
    </p>
  </div>
</template>
