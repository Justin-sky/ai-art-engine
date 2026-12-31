<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  analyzeArchetypes,
  classifyLoadouts,
  comparableArchetypes,
  maxArchetypes
} from '@shared/gameAssets/build/archetypes'
import { isKey } from '@shared/gameAssets/simulation/numeric'
import { useArchetypeText } from '@renderer/i18n/locales/buildArchetypes'
import { fmt, input, move, nextId } from '../simulation/editor'
import { useBuild } from './state'
import { catalogPage } from './catalogPage'
import CatalogPager from './CatalogPager.vue'
import ArchetypeNetwork from './ArchetypeNetwork.vue'

defineOptions({ name: 'BuildArchetypes' })
const e = useBuild()
const { l } = e
const t = useArchetypeText()
const chosen = ref('')
const tag = ref('')
const rules = computed(() => e.doc.archetypes ?? [])
const selected = computed(() => rules.value.find((a) => a.id === chosen.value) ?? rules.value[0])
const index = computed(() => (selected.value ? rules.value.indexOf(selected.value) : -1))
const classifications = computed(() => classifyLoadouts(e.doc))
const { page, pages, rows: visibleAssignments } = catalogPage(classifications, 16)
const sample = computed(
  () => e.report?.archetypes ?? analyzeArchetypes(e.doc, e.report, classifications.value)
)
const row = computed(() => sample.value.rows[index.value])
const old = computed(() => new Map(e.baseline?.archetypes?.rows.map((r) => [r.id, r])))
const comparable = computed(
  () => !!e.report && !!e.baseline && comparableArchetypes(e.report, e.baseline)
)
const canRun = computed(() => {
  const b = e.doc.bindings
  return !!(e.numerical && b.process && Object.keys(b.self).length && Object.keys(b.other).length)
})
const statuses = computed(() => new Map(e.report?.loadouts.map((r) => [r.id, r])))
const ratio = (n: number) => n / e.doc.loadouts.length
const percent = (n?: number) => (n == null ? '—' : Number((n * 100).toFixed(2)) + '%')
function delta(id: string, points?: number) {
  const base = old.value.get(id)?.points
  if (!comparable.value || base == null || points == null) return ''
  const diff = Number(((points - base) * 100).toFixed(2))
  return (diff > 0 ? '+' : '') + diff + ' ' + l('pp')
}
function add() {
  if (rules.value.length >= maxArchetypes) return
  const id = nextId('arch', rules.value)
  const name = tag.value || t('single') + ' ' + id.slice(4)
  const tags = tag.value ? [tag.value] : []
  const list = (e.doc.archetypes ??= [])
  list.push({ id, name, tags, match: 'any', min: 1 })
  chosen.value = id
  tag.value = ''
}
function rename(ev: Event) {
  const item = selected.value
  const id = input(ev).trim()
  if (!item || item.id === id) return
  if (!isKey(id) || rules.value.some((a) => a.id === id)) {
    e.message = l('invalidId')
    ;(ev.target as HTMLInputElement).value = item.id
    return
  }
  for (const p of e.doc.loadouts) if (p.archetype === item.id) p.archetype = id
  item.id = id
  chosen.value = id
}
function remove() {
  if (!selected.value || !window.confirm(t('remove') + ' · ' + selected.value.name)) return
  const id = selected.value.id
  for (const p of e.doc.loadouts) if (p.archetype === id) delete p.archetype
  rules.value.splice(index.value, 1)
  chosen.value = ''
}
function reorder(by: number) {
  if (!selected.value) return
  chosen.value = selected.value.id
  move(rules.value, index.value, by)
}
function changeTags(ev: Event) {
  if (selected.value)
    selected.value.tags = [
      ...new Set(
        input(ev)
          .split(/[,，]/u)
          .map((v) => v.trim())
          .filter(Boolean)
      )
    ]
}
function open(id: string) {
  e.doc.active = id
  e.go('board')
}
</script>
<template>
  <div class="b-scroll" data-archetypes>
    <div class="b-content b-wide">
      <div class="b-line">
        <h2>{{ t('title') }}</h2>
        <small>{{ l('revision') }} {{ sample.revision }}</small>
        <div class="sim-flex" />
        <button v-if="e.baseline" @click="e.baseline = undefined">{{ l('unpin') }}</button>
        <button
          :disabled="!e.report?.archetypes || !e.report.matrix.length"
          @click="e.baseline = e.report"
        >
          {{ l('pin') }}
        </button>
        <button @click="e.go('matrix')">{{ l('matrix') }} ↗</button>
        <button
          v-if="canRun"
          class="sim-primary"
          :disabled="!e.busy && !!(e.error || e.linkError)"
          @click="e.busy ? e.cancel() : e.run('matrix', true)"
        >
          {{ e.busy ? l('stop') : l('runMatrix') }}
        </button>
        <button v-else @click="e.go('bindings')">{{ l('bindings') }} ↗</button>
      </div>

      <section class="b-card">
        <div class="b-line">
          <h3>{{ t('counts') }}</h3>
          <small>{{ e.doc.loadouts.length }} {{ l('loadouts') }}</small>
          <div class="sim-flex" />
          <select
            v-if="e.tags.length"
            v-model="tag"
            :aria-label="t('createTag')"
            class="tag-select"
          >
            <option value="">{{ t('createTag') }}</option>
            <option v-for="v in e.tags" :key="v" :value="v">{{ v }}</option>
          </select>
          <button
            class="sim-primary"
            data-archetype-add
            :disabled="rules.length >= maxArchetypes"
            @click="add"
          >
            ＋ {{ t('create') }}
          </button>
        </div>
        <p v-if="!rules.length" class="sim-note">{{ t('empty') }}</p>
        <template v-else>
          <div class="sim-scroll arch-table">
            <table class="sim-table">
              <thead>
                <tr>
                  <th>{{ t('single') }}</th>
                  <th>{{ t('sample') }}</th>
                  <th>{{ l('valid') }}</th>
                  <th>{{ t('average') }}</th>
                  <th>{{ l('winRate') }}</th>
                  <th>{{ t('strength') }}</th>
                  <th v-if="e.baseline">{{ t('previous') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="a in sample.rows"
                  :key="a.id"
                  :class="{ current: a.id === selected?.id }"
                >
                  <td>
                    <button
                      :title="a.id"
                      :data-archetype="a.id"
                      :class="{ active: a.id === selected?.id }"
                      @click="chosen = a.id"
                    >
                      {{ a.name }}
                    </button>
                  </td>
                  <td>
                    <div class="bar">
                      <span><i :style="{ width: percent(ratio(a.members.length)) }" /></span>
                      {{ a.members.length }} · {{ percent(ratio(a.members.length)) }}
                    </div>
                  </td>
                  <td>{{ e.report ? a.valid.length : '—' }}</td>
                  <td>{{ fmt(a.meanScore) }}</td>
                  <td>{{ a.games ? percent(a.wins / a.games) : '—' }}</td>
                  <td>
                    <div class="bar" v-if="a.games">
                      <span class="record" :title="a.wins + ' / ' + a.draws + ' / ' + a.losses">
                        <i :style="{ width: percent(a.wins / a.games) }" />
                        <i class="loss" :style="{ width: percent(a.losses / a.games) }" />
                      </span>
                      <strong>{{ percent(a.points) }}</strong>
                      <small>{{ a.games }} {{ l('games') }}</small>
                    </div>
                    <span v-else>—</span>
                  </td>
                  <td v-if="e.baseline">
                    {{ percent(old.get(a.id)?.points) }}
                    <b class="accent">{{ delta(a.id, a.points) }}</b>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="sim-note">
            {{ t('unassigned') }} {{ sample.unassigned.length }} · {{ t('samples') }}
            {{ t('scoring') }}
          </p>
          <p v-if="e.baseline" class="sim-note">
            {{ l('baseline') }} · {{ e.baseline.archetypes?.revision ?? '—' }} · {{ l('seed') }}
            {{ e.baseline.seed }} · {{ l('runs') }} {{ e.baseline.runs }}
            <span v-if="!comparable" class="b-bad">{{ t('incompatible') }}</span>
          </p>
          <p v-if="!e.report" class="sim-note">{{ l('noReport') }}</p>
        </template>
      </section>

      <section v-if="selected" class="b-card" :key="selected.id">
        <div class="b-line">
          <h3>{{ t('rules') }}</h3>
          <strong class="accent">{{ selected.name }}</strong>
          <div class="sim-flex" />
          <small>{{ t('priority') }} {{ index + 1 }} / {{ rules.length }}</small>
          <button :title="t('earlier')" :disabled="!index" @click="reorder(-1)">↑</button>
          <button :title="t('later')" :disabled="index === rules.length - 1" @click="reorder(1)">
            ↓
          </button>
          <button class="danger" @click="remove">{{ l('remove') }}</button>
        </div>
        <div class="b-grid">
          <label
            >{{ l('name') }}<input v-model.lazy="selected.name" maxlength="256" data-archetype-name
          /></label>
          <label>{{ l('id') }}<input :value="selected.id" @change="rename" /></label>
          <label
            >{{ l('tags')
            }}<input
              :value="selected.tags.join(', ')"
              :placeholder="l('tagsHint')"
              @change="changeTags"
          /></label>
          <label
            >{{ l('match')
            }}<select v-model="selected.match">
              <option value="any">{{ l('any') }}</option>
              <option value="all">{{ l('all') }}</option>
            </select></label
          >
          <label
            >{{ t('minimum')
            }}<input v-model.lazy.number="selected.min" type="number" min="1" max="128"
          /></label>
        </div>
        <p class="sim-note">{{ t('rulesHint') }}</p>
      </section>

      <ArchetypeNetwork
        v-if="row"
        :row="row"
        :rows="sample.rows"
        :can-run="canRun"
        @focus="chosen = $event"
      />

      <section class="b-card">
        <div class="b-line">
          <h3>{{ t('assignments') }}</h3>
          <div class="sim-flex" />
          <CatalogPager v-model="page" :pages="pages" :label="t('assignments')" />
          <button @click="e.go('board')">{{ l('board') }} ↗</button>
        </div>
        <div class="sim-scroll arch-table" :key="page">
          <table class="sim-table">
            <thead>
              <tr>
                <th>{{ l('loadouts') }}</th>
                <th>{{ t('single') }}</th>
                <th>{{ t('override') }}</th>
                <th>{{ t('why') }}</th>
                <th>{{ l('score') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="{ loadout, assignment, candidates, counts } in visibleAssignments"
                :key="loadout.id"
              >
                <td>
                  <button :title="loadout.id" @click="open(loadout.id)">
                    {{ loadout.name }} ↗
                  </button>
                </td>
                <td>
                  <strong>{{ assignment?.name ?? t('unassigned') }}</strong>
                </td>
                <td>
                  <select
                    :data-assign="loadout.id"
                    :aria-label="loadout.name"
                    :value="loadout.archetype ?? ''"
                    @change="loadout.archetype = input($event) || undefined"
                  >
                    <option value="">{{ t('auto') }}</option>
                    <option v-for="r in rules" :key="r.id" :value="r.id">{{ r.name }}</option>
                  </select>
                </td>
                <td>
                  <div class="b-line">
                    <button
                      v-for="r in candidates"
                      :key="r.id"
                      :class="{ active: assignment?.id === r.id && !assignment.manual }"
                      @click="chosen = r.id"
                    >
                      {{ r.name }} · {{ counts.get(r.id) }}/{{ r.min }}
                    </button>
                    <span v-if="!candidates.length">—</span>
                  </div>
                </td>
                <td>
                  <span v-if="statuses.get(loadout.id)?.issues.length" class="b-bad">{{
                    l('invalid')
                  }}</span>
                  <span v-else>{{ fmt(statuses.get(loadout.id)?.score) }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>
<style scoped>
.b-content .b-line .tag-select,
.arch-table :is(button, select) {
  max-width: 208px;
  text-overflow: ellipsis;
  overflow: hidden;
}
.arch-table {
  max-height: 370px;
}
.arch-table th {
  position: sticky;
  top: 0;
  background: var(--b-paper);
  z-index: 1;
}
.current {
  background: var(--sim-tint);
}
.bar {
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}
.bar span {
  border-radius: 4px;
  background: var(--border);
  display: flex;
  justify-content: space-between;
  width: clamp(60px, 9cqi, 160px);
  height: 7px;
  overflow: hidden;
}
.bar i {
  background: var(--b-blue);
}
.record i {
  background: var(--sim-accent);
}
.record .loss {
  background: var(--sim-warn);
}
</style>
