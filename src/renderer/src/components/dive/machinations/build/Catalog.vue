<script setup lang="ts">
import { computed, watch } from 'vue'
import { catalogPage } from './catalogPage'
import CatalogPager from './CatalogPager.vue'
import type { Component, Slot, Synergy } from '@shared/gameAssets/build/types'
import type { NumberInput, Quantity } from '@shared/gameAssets/simulation/types'
import { number, input, move } from '../simulation/editor'
import { useBuild, type Group } from './state'
import ChoiceList from './ChoiceList.vue'
import Effects from './Effects.vue'
import FormulaEditor from '../simulation/FormulaEditor.vue'
const props = defineProps<{ group: Exclude<Group, 'loadouts'> }>()
const e = useBuild(),
  { l } = e
const all = computed<Quantity[]>(() => e.doc[props.group])
const matches = computed(() => (e.query.trim() ? all.value.filter(e.matches) : all.value))
const { page, pages, rows, reveal } = catalogPage(matches, 64, [() => e.query])
const selectedIndex = computed(() =>
  e.selection ? matches.value.findIndex((row) => row.id === e.selection) : -1
)
watch(
  [selectedIndex, () => e.query],
  ([index]) => {
    if (index >= 0) reveal(index)
  },
  { immediate: true }
)
const item = computed(() => rows.value.find((a) => a.id === e.selection) ?? rows.value[0])
const index = computed(() => (item.value ? all.value.indexOf(item.value) : -1))
const attr = computed(() =>
  props.group === 'attributes' ? (item.value as NumberInput | undefined) : undefined
)
const slot = computed(() =>
  props.group === 'slots' ? (item.value as Slot | undefined) : undefined
)
const component = computed(() =>
  props.group === 'components' ? (item.value as Component | undefined) : undefined
)
const rule = computed(() =>
  props.group === 'synergies' ? (item.value as Synergy | undefined) : undefined
)
const {
  page: tierPage,
  pages: tierPages,
  rows: tiers,
  start
} = catalogPage(
  computed(() => rule.value?.tiers ?? []),
  4,
  [rule]
)
function addTier() {
  if (!rule.value) return
  const list = rule.value.tiers
  list.push({ count: (list.at(-1)?.count ?? 0) + 1, effects: [] })
  tierPage.value = tierPages.value
}
const peers = computed(() => e.doc.components.filter((c) => c.id !== component.value?.id))
const tags = (ev: Event) => [
  ...new Set(
    input(ev)
      .split(/[,，]/u)
      .map((s) => s.trim())
      .filter(Boolean)
  )
]
function reorder(delta: number) {
  const i = index.value
  if (i < 0) return
  e.selection = item.value!.id
  move(all.value, i, delta)
}
defineOptions({ name: 'BuildCatalog' })
</script>
<template>
  <div class="b-catalog">
    <aside class="b-stack">
      <div class="b-line">
        <h3>
          {{ l(group) }} <small>{{ all.length }}</small>
        </h3>
        <div class="sim-flex" />
        <button
          class="sim-primary"
          data-build-add
          :disabled="!e.canAdd(group)"
          :title="!e.canAdd(group) ? l('catalogFull') : ''"
          @click="e.add(group)"
        >
          ＋ {{ l('addItem') }}
        </button>
      </div>
      <input type="search" :placeholder="l('find')" v-model="e.query" />
      <CatalogPager v-model="page" :pages="pages" :label="l(group)" />
      <div class="b-scroll b-item-list" :key="page">
        <button
          v-for="row in rows"
          :key="row.id"
          :class="['b-row', { active: row.id === item?.id }]"
          @click="e.selection = row.id"
          :data-entry="row.id"
        >
          <strong>{{ row.name }}</strong
          ><small>{{ row.id }}</small>
        </button>
      </div>
    </aside>
    <div class="b-scroll">
      <div class="b-content" v-if="item" :key="item.id">
        <div class="b-line">
          <h2>{{ item.name }}</h2>
          <div class="sim-flex" />
          <button v-if="rule" @click="e.go('network', rule.id)">{{ l('network') }} ↗</button>
          <button :disabled="!index" @click="reorder(-1)">↑</button>
          <button :disabled="index === all.length - 1" @click="reorder(1)">↓</button>
          <button
            :disabled="!e.canAdd(group, item)"
            :title="!e.canAdd(group, item) ? l('catalogFull') : ''"
            @click="e.add(group, item)"
          >
            {{ l('clone') }}
          </button>
          <button class="danger" @click="e.remove(group, item)">{{ l('remove') }}</button>
        </div>
        <section class="b-card">
          <div class="b-grid">
            <label>{{ l('name') }}<input v-model.lazy="item.name" data-build-name /></label>
            <label
              >{{ l('id')
              }}<input
                class="mono"
                :value="item.id"
                :title="l('keyHint')"
                @change="e.rename(group, item, $event)"
                data-build-id
            /></label>
            <label
              >{{ l('evidence')
              }}<select
                :value="item.evidence ?? ''"
                @change="item!.evidence = (input($event) || undefined) as Quantity['evidence']"
              >
                <option value="">—</option>
                <option v-for="v in ['configured', 'observed', 'assumed']" :value="v" :key="v">
                  {{ l(v) }}
                </option>
              </select></label
            >
          </div>
          <label>{{ l('source') }}<textarea rows="2" v-model.lazy="item.source" /></label>
          <div class="b-grid" v-if="attr">
            <label
              >{{ l('base')
              }}<input type="number" step="any" v-model.lazy.number="attr.value" data-attr-base
            /></label>
            <label>{{ l('unit') }}<input v-model.lazy="attr.unit" /></label>
            <label
              >{{ l('lower')
              }}<input
                type="number"
                step="any"
                :value="attr.min"
                @change="attr.min = number($event)"
            /></label>
            <label
              >{{ l('upper')
              }}<input
                type="number"
                step="any"
                :value="attr.max"
                @change="attr.max = number($event)"
            /></label>
          </div>
          <div class="b-grid" v-if="slot">
            <label
              >{{ l('required')
              }}<input type="number" min="0" :max="slot.capacity" v-model.lazy.number="slot.min"
            /></label>
            <label
              >{{ l('capacity')
              }}<input type="number" min="1" max="64" v-model.lazy.number="slot.capacity"
            /></label>
          </div>
          <template v-if="component">
            <div class="b-grid">
              <label
                >{{ l('cost')
                }}<input type="number" step="any" min="0" v-model.lazy.number="component.cost"
              /></label>
              <label
                >{{ l('limit')
                }}<input type="number" min="1" max="128" v-model.lazy.number="component.limit"
              /></label>
              <label>{{ l('exclusive') }}<input v-model.lazy="component.exclusive" /></label>
            </div>
            <label
              >{{ l('tags')
              }}<input
                :value="component.tags.join(', ')"
                :placeholder="l('tagsHint')"
                @change="component.tags = tags($event)"
            /></label>
            <label class="b-check"
              ><input type="checkbox" v-model="component.collectionOnly" />{{
                l('collectionOnly')
              }}</label
            >
            <ChoiceList
              v-if="!component.collectionOnly"
              :title="l('compatible')"
              :hint="l('anySlot')"
              :values="component.slots"
              :list="e.doc.slots"
              @change="component.slots = $event"
            />
            <ChoiceList
              :title="l('requires')"
              :values="component.requires"
              :list="peers"
              @change="component.requires = $event"
            />
            <ChoiceList
              :title="l('excludes')"
              :values="component.excludes"
              :list="peers"
              @change="component.excludes = $event"
            />
          </template>
          <template v-if="rule">
            <div class="b-grid">
              <label
                >{{ l('scopeRule')
                }}<select v-model="rule.scope">
                  <option value="selected">{{ l('selected') }}</option>
                  <option value="collection">{{ l('collection') }}</option>
                </select></label
              >
              <label
                >{{ l('stack')
                }}<select v-model="rule.stack">
                  <option value="highest">{{ l('highest') }}</option>
                  <option value="all">{{ l('allTiers') }}</option>
                </select></label
              >
              <label
                >{{ l('match')
                }}<select v-model="rule.match">
                  <option value="any">{{ l('any') }}</option>
                  <option value="all">{{ l('all') }}</option>
                </select></label
              >
            </div>
            <label class="b-check" v-if="rule.scope === 'selected'"
              ><input type="checkbox" v-model="rule.duplicates" />{{ l('duplicates') }}</label
            >
            <p class="sim-note">{{ l('ruleHint') }}</p>
            <ChoiceList
              :title="l('members')"
              :values="rule.members"
              :list="e.doc.components"
              @change="rule.members = $event"
            />
            <label
              >{{ l('tags')
              }}<input
                :value="rule.tags.join(', ')"
                :placeholder="l('tagsHint')"
                @change="rule.tags = tags($event)"
            /></label>
            <div class="b-options">
              <button
                v-for="tag in e.tags"
                :key="tag"
                :class="{ active: rule.tags.includes(tag) }"
                @click="
                  rule.tags = rule.tags.includes(tag)
                    ? rule.tags.filter((v) => v !== tag)
                    : [...rule.tags, tag]
                "
              >
                {{ tag }}
              </button>
            </div>
          </template>
        </section>
        <section v-if="attr" class="b-card">
          <h3>{{ l('score') }}</h3>
          <div class="b-line">
            <input class="mono grow" v-model.lazy="e.doc.score" /><FormulaEditor
              :value="e.doc.score"
              :title="l('score')"
              :variables="e.variables"
              @apply="e.doc.score = $event"
            />
          </div>
          <p class="sim-note">{{ l('scoreHint') }}</p>
        </section>
        <section v-if="slot" class="b-card">
          <label
            >{{ l('budget')
            }}<input
              type="number"
              min="0"
              step="any"
              placeholder="∞"
              :value="e.doc.budget"
              @change="e.doc.budget = number($event)"
          /></label>
        </section>
        <p v-if="rule || component" class="sim-note">{{ l('effectHint') }}</p>
        <section v-if="component" class="b-card">
          <Effects v-model:effects="component.effects" :source="component.id" />
        </section>
        <template v-if="rule">
          <CatalogPager v-model="tierPage" :pages="tierPages" :label="l('tier')" />
          <section class="b-card" v-for="(tier, i) in tiers" :key="start + i">
            <div class="b-line">
              <h3>{{ l('tier') }} {{ start + i + 1 }}</h3>
              <div class="sim-flex" />
              <label class="b-check"
                >{{ l('threshold')
                }}<input type="number" class="b-short" min="1" v-model.lazy.number="tier.count"
              /></label>
              <button
                class="danger"
                :disabled="rule.tiers.length < 2"
                @click="rule.tiers.splice(start + i, 1)"
              >
                ×
              </button>
            </div>
            <Effects v-model:effects="tier.effects" :tier="tier.count" :source="rule.id" />
          </section>
          <button
            :disabled="rule.tiers.length >= 64 || (rule.tiers.at(-1)?.count ?? 0) >= 4096"
            @click="addTier"
          >
            ＋ {{ l('addTier') }}
          </button>
        </template>
      </div>
      <div v-else class="b-empty">
        <h3>{{ l('noItems') }}</h3>
        <button @click="e.add(group)">＋ {{ l(group) }}</button>
      </div>
    </div>
  </div>
</template>
