<script setup lang="ts">
import { ref, computed } from 'vue'
import { catalogPage } from './catalogPage'
import CatalogPager from './CatalogPager.vue'
import { useBuild } from './state'
import { fmt, input } from '../simulation/editor'
import ChoiceList from './ChoiceList.vue'
import Relations from './Relations.vue'
const e = useBuild()
const { l } = e
const q = ref(''),
  tag = ref(''),
  slot = ref(''),
  focus = ref(''),
  group = ref(''),
  only = ref(false),
  attr = ref(''),
  changed = ref(false),
  editing = ref(false)
const inventory = computed(() => {
  const term = q.value.trim().toLowerCase()
  return e.doc.components.filter(
    (c) =>
      !c.collectionOnly &&
      (!tag.value || c.tags.includes(tag.value)) &&
      (!slot.value || !c.slots.length || c.slots.includes(slot.value)) &&
      (!term || (c.name + ' ' + c.id + ' ' + c.tags.join(' ')).toLowerCase().includes(term))
  )
})
const { page, pages, rows: items } = catalogPage(inventory, 64, [q, tag, slot])
const counts = computed(() => {
  const r: Record<string, number> = {}
  for (const k of e.resolved?.selected ?? []) r[k] = (r[k] ?? 0) + 1
  return r
})
const bonds = computed(() => {
  const list = (e.resolved?.matches ?? []).map((m, i) => ({ m, b: e.doc.synergies[i]! }))
  return list
    .filter(
      ({ b, m }) =>
        (!only.value || !!m.tiers.length) &&
        (!focus.value || e.kernel?.membersFor(b.id).has(focus.value))
    )
    .sort(
      (a, b) => Number(!!b.m.tiers.length) - Number(!!a.m.tiers.length) || b.m.count - a.m.count
    )
})
const {
  page: bondPage,
  pages: bondPages,
  rows: visibleBonds
} = catalogPage(bonds, 48, [only, focus, () => e.doc.active])
const current = computed(
  () => visibleBonds.value.find((o) => o.b.id === group.value) ?? visibleBonds.value[0]
)
const total = computed(() => e.doc.slots.reduce((a, b) => a + b.capacity, 0))
const activeCount = computed(() => e.resolved?.matches.filter((m) => m.tiers.length).length ?? 0)
const filtered = computed(() =>
  e.doc.attributes
    .filter((v) => !changed.value || v.value !== e.resolved?.attributes[v.id])
    .slice()
    .sort(
      (a, b) =>
        Number(b.value !== e.resolved?.attributes[b.id]) -
        Number(a.value !== e.resolved?.attributes[a.id])
    )
)
const changes = computed(() =>
  attr.value ? (e.resolved?.changes.filter((v) => v.target === attr.value) ?? []) : []
)
const {
  page: changePage,
  pages: changePages,
  rows: visibleChanges
} = catalogPage(changes, 32, [attr, () => e.doc.active])
const amount = (id: string) => e.resolved?.attributes[id]
function drag(ev: DragEvent, id: string) {
  ev.dataTransfer?.setData('application/x-build-component', id)
}
function drop(ev: DragEvent, id: string, at?: number) {
  const key = ev.dataTransfer?.getData('application/x-build-component')
  if (key) e.insert(key, id, at)
}
function inspect(id: string) {
  focus.value = focus.value === id ? '' : id
  group.value = ''
}
defineOptions({ name: 'BuildBoard' })
</script>
<template>
  <div class="b-board">
    <div class="b-line b-strip">
      <select
        v-model="e.doc.active"
        :aria-label="l('activePlan')"
        class="b-current"
        data-active-build
      >
        <option v-for="p in e.doc.loadouts" :value="p.id" :key="p.id">{{ p.name }}</option>
      </select>
      <button :class="{ active: editing }" @click="editing = !editing">{{ l('edit') }}</button>
      <button
        :disabled="!e.canAdd('loadouts')"
        :title="l(e.canAdd('loadouts') ? 'new' : 'catalogFull')"
        @click="e.add('loadouts')"
      >
        ＋
      </button>
      <button
        :disabled="!e.canAdd('loadouts')"
        :title="l(e.canAdd('loadouts') ? 'clone' : 'catalogFull')"
        @click="e.add('loadouts', e.active)"
      >
        ⧉
      </button>
      <button
        class="danger"
        :title="l('remove')"
        :disabled="e.doc.loadouts.length < 2"
        @click="e.remove('loadouts', e.active)"
      >
        ×
      </button>
      <div class="sim-flex" />
      <span
        >{{ l('pieces') }} <b>{{ e.resolved?.selected.length ?? 0 }} / {{ total }}</b></span
      >
      <span
        >{{ l('budget') }} <b>{{ fmt(e.resolved?.spent) }} / {{ e.doc.budget ?? '∞' }}</b></span
      >
      <span
        >{{ l('synergies') }} <b>{{ activeCount }} / {{ e.doc.synergies.length }}</b></span
      >
      <span
        >{{ l('score') }} <b class="sim-value">{{ fmt(e.resolved?.score) }}</b></span
      >
    </div>
    <div
      class="b-empty"
      v-if="!e.doc.attributes.length && !e.doc.slots.length && !e.doc.components.length"
    >
      <strong>◇</strong>
      <h2>{{ l('start') }}</h2>
      <p>{{ l('startHint') }}</p>
      <div class="b-line">
        <button class="sim-primary" @click="e.add('attributes')">＋ {{ l('attributes') }}</button
        ><button @click="e.go('files')">↑ {{ l('import') }}</button>
        <slot />
      </div>
    </div>
    <div class="b-columns" v-else>
      <aside class="b-stack b-library">
        <div class="b-line">
          <h3>
            {{ l('equippable') }} <small>{{ inventory.length }}</small>
          </h3>
          <div class="sim-flex" />
          <button :title="l('addComponent')" @click="e.add('components')">＋</button>
        </div>
        <input type="search" :placeholder="l('find')" v-model="q" />
        <div class="b-line">
          <select class="grow" v-model="slot">
            <option value="">{{ l('slots') }}</option>
            <option v-for="s in e.doc.slots" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>
          <select class="grow" v-model="tag">
            <option value="">{{ l('tags') }}</option>
            <option v-for="t in e.tags" :key="t">{{ t }}</option>
          </select>
        </div>
        <small>{{ l('drag') }}</small>
        <CatalogPager v-model="page" :pages="pages" :label="l('equippable')" />
        <div class="b-scroll b-item-list" :key="page">
          <div
            v-for="c in items"
            :key="c.id"
            :data-item="c.id"
            draggable="true"
            @dragstart="drag($event, c.id)"
            :class="['b-item', { equipped: counts[c.id] }]"
          >
            <button
              class="b-piece"
              @click="e.insert(c.id, slot || undefined)"
              :title="c.source ?? c.name"
            >
              <strong
                >{{ c.name }} <em v-if="counts[c.id]">×{{ counts[c.id] }}</em></strong
              >
              <small>{{
                c.tags.join(' · ') ||
                c.slots.map((s) => e.name(s, 'slots')).join(' · ') ||
                l('allSlots')
              }}</small>
            </button>
            <button :title="l('edit')" @click="e.go('components', c.id)">⋯</button>
          </div>
          <div v-if="!inventory.length" class="b-note">{{ l('noItems') }}</div>
        </div>
      </aside>
      <section class="b-scroll b-work">
        <div v-if="editing" class="b-line">
          <input
            class="grow"
            :value="e.active.name"
            :aria-label="l('name')"
            @change="e.active.name = input($event)"
          />
          <details class="b-inline">
            <summary>{{ l('more') }}</summary>
            <label
              >{{ l('id')
              }}<input
                :value="e.active.id"
                @change="e.rename('loadouts', e.active, $event)" /></label
            ><label>{{ l('source') }}<input v-model.lazy="e.active.source" /></label>
          </details>
        </div>
        <div v-if="e.active.source" class="b-note">{{ e.active.source }}</div>
        <div class="b-line">
          <h3>{{ l('slots') }}</h3>
          <div class="sim-flex" />
          <small>{{ l('replaceHint') }}</small
          ><button @click="e.go('slots')">{{ l('edit') }}</button>
        </div>
        <div v-if="!e.doc.slots.length">
          <button @click="e.add('slots')">＋ {{ l('slots') }}</button>
        </div>
        <div class="b-slots">
          <section
            v-for="s in e.doc.slots"
            :key="s.id"
            :data-slot="s.id"
            class="b-slot"
            @dragover.prevent
            @drop.prevent="drop($event, s.id)"
          >
            <div class="b-line">
              <strong>{{ s.name }}</strong
              ><small>{{ e.active.picks[s.id]?.length ?? 0 }} / {{ s.capacity }}</small
              ><span class="sim-flex" /><small v-if="s.min">{{ l('required') }} {{ s.min }}</small>
            </div>
            <div class="b-line">
              <div
                v-for="(id, i) in e.active.picks[s.id]"
                :key="i"
                class="b-chip"
                :class="{ selected: focus === id }"
                @dragover.prevent
                @drop.stop.prevent="drop($event, s.id, i)"
              >
                <button :title="l('filterMember')" @click="inspect(id)">
                  {{ e.name(id, 'components') }}</button
                ><button :title="l('remove')" @click="e.active.picks[s.id]!.splice(i, 1)">×</button>
              </div>
              <button
                v-if="(e.active.picks[s.id]?.length ?? 0) < s.capacity"
                class="b-drop"
                :class="{ active: slot === s.id }"
                @click="slot = slot === s.id ? '' : s.id"
              >
                ＋ {{ l('pickOne') }}
              </button>
            </div>
          </section>
        </div>
        <div v-for="(err, i) in e.resolved?.issues" :key="i" class="b-bad">
          {{ l('issue.' + err.code) }} ·
          {{
            e.name(
              err.id,
              err.code === 'budget'
                ? 'loadouts'
                : err.code === 'missing' || err.code === 'capacity'
                  ? 'slots'
                  : 'components'
            )
          }}
          {{
            typeof err.detail === 'string'
              ? e.name(err.detail, err.code === 'slot' ? 'slots' : 'components')
              : err.detail
          }}
        </div>
        <ChoiceList
          :list="e.doc.components"
          :values="e.active.owned"
          :title="l('owned')"
          :hint="l('ownedHint')"
          @change="e.active.owned = $event"
        />
        <div class="b-line">
          <h3>{{ l('relations') }}</h3>
          <button v-if="focus" class="active" @click="focus = ''">
            {{ e.name(focus, 'components') }} ×</button
          ><span class="sim-flex" /><label class="b-check"
            ><input v-model="only" type="checkbox" />{{ l('filterActive') }}</label
          ><button @click="e.go('network', current?.b.id)">{{ l('network') }} ↗</button>
          <button @click="e.add('synergies')">＋ {{ l('synergies') }}</button>
        </div>
        <Relations v-if="current" :id="current.b.id" />
        <CatalogPager v-model="bondPage" :pages="bondPages" :label="l('synergies')" />
        <div class="b-rules">
          <button
            v-for="{ m, b } in visibleBonds"
            :key="b.id"
            :data-synergy="b.id"
            :class="{ lit: m.tiers.length, selected: current?.b.id === b.id }"
            @click="group = b.id"
            :title="b.source"
          >
            <strong>{{ b.name }}</strong
            ><span>{{ m.count }} / {{ m.next ?? b.tiers.at(-1)?.count }}</span>
            <div class="b-track">
              <i v-for="t in b.tiers" :key="t.count" :class="{ on: m.tiers.includes(t.count) }" />
            </div>
            <small>{{
              m.tiers.length ? l('active') + ' · ' + m.tiers.join(' + ') : l('waiting')
            }}</small
            ><small v-if="m.next">{{ l('need') }} {{ m.next - m.count }}</small>
          </button>
        </div>
      </section>
      <aside class="b-scroll b-attrs">
        <div class="b-line">
          <h3>{{ l('contributions') }}</h3>
          <div class="sim-flex" />
          <button @click="e.go('attributes')">{{ l('edit') }}</button>
        </div>
        <label class="b-check"
          ><input type="checkbox" v-model="changed" />{{ l('changedOnly') }}</label
        >
        <div class="b-attr-row b-dim">
          <span>{{ l('attributes') }}</span
          ><span>{{ l('base') }}</span
          ><span>{{ l('final') }}</span>
        </div>
        <template v-for="v in filtered" :key="v.id">
          <button
            class="b-attr-row"
            :class="{ active: attr === v.id }"
            :data-stat="v.id"
            @click="attr = attr === v.id ? '' : v.id"
          >
            <span
              >{{ v.name }} <small>{{ v.unit }}</small></span
            ><span>{{ fmt(v.value) }}</span
            ><strong :class="{ accent: v.value !== amount(v.id) }">{{ fmt(amount(v.id)) }}</strong>
          </button>
          <div v-if="attr === v.id" class="b-stack b-detail">
            <CatalogPager v-model="changePage" :pages="changePages" :label="l('contributions')" />
            <button
              v-for="(c, i) in visibleChanges"
              :key="i"
              @click="
                e.go(
                  c.kind === 'component'
                    ? 'components'
                    : c.kind === 'synergy'
                      ? 'synergies'
                      : 'attributes',
                  c.source
                )
              "
            >
              {{
                c.kind === 'bound'
                  ? l('bound')
                  : e.name(c.source, c.kind === 'component' ? 'components' : 'synergies')
              }}
              <span v-if="c.kind === 'synergy'"> · {{ l('threshold') }} {{ c.tier }}</span>
              · {{ l(c.op) }} {{ c.applied ? fmt(c.amount) : l('skipped') }}<br />{{
                fmt(c.before)
              }}
              →
              {{ fmt(c.after) }}
            </button>
            <button @click="e.go('attributes', v.id)">{{ l('edit') }} {{ v.name }} →</button>
          </div>
        </template>
      </aside>
    </div>
  </div>
</template>
