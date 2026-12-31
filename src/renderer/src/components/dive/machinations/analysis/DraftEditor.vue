<script setup lang="ts">
import { computed, ref, toRaw } from 'vue'
import { playAdapter } from '@shared/gameAssets/adapters/play'
import type { TrialProject } from '@shared/gameAssets/levels/trials'
import DraftMapping from './DraftMapping.vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { DraftConfig } from '@shared/gameAssets/draft/types'
import { draftLimits, parseDraft, validateDraft } from '@shared/gameAssets/draft/validate'
import { draftEditorText, type DraftEditorText } from '@renderer/i18n/locales/draftEditor'
import { downloadFile, input, nextId, number } from '../simulation/editor'
import example from '../../../../../../../examples/game-build/choices.draft.json'

const props = defineProps<{ draft?: DraftConfig; lang: Lang; project: TrialProject }>()
const emit = defineEmits<{ apply: [config: DraftConfig]; cancel: [] }>()
const t = (key: DraftEditorText) => draftEditorText(key, props.lang)
const fileInput = ref<HTMLInputElement>()
const error = ref(''),
  busy = ref(false),
  raw = ref<string>()
const active = ref(''),
  index = ref(0),
  group = ref(''),
  selected = ref(''),
  stat = ref('')
const choices = ['tags', 'requires', 'excludes'] as const
function blank(): DraftConfig {
  const cards = Array.from({ length: 3 }, (_, i) => ({
    id: 'card' + (i + 1),
    name: t('card') + ' ' + (i + 1),
    limit: 1
  }))
  return {
    schema: 'draft@1',
    name: t('custom'),
    source: t('manual'),
    mode: 'generic',
    evidence: 'assumed',
    offer: 3,
    take: 1,
    cost: 1,
    refreshes: 0,
    budget: 0,
    cards,
    groups: { group1: cards.map((c) => [c.id, 1]) },
    pools: { pool1: [{ group: 'group1' }] },
    defaultPool: 'pool1'
  }
}
const local = ref<DraftConfig>(props.draft ? structuredClone(toRaw(props.draft)) : blank())
const baseline = ref(JSON.stringify(local.value))
const rounds = computed(() => local.value.pools[active.value]!)
const round = computed(() => rounds.value[index.value]!)
const entries = computed(() => local.value.groups[group.value]!)
const card = computed(() => local.value.cards.find((c) => c.id === selected.value)!)
const weights = computed(() => new Map(entries.value.map((row) => [row[0], row])))
const entry = computed(() => weights.value.get(selected.value))
const approved = computed<{ config?: DraftConfig; reason?: string; changed?: boolean }>(() => {
  try {
    const config = raw.value === undefined ? local.value : parseDraft(raw.value)
    if (raw.value === undefined) validateDraft(config)
    return { config, changed: JSON.stringify(config) !== baseline.value }
  } catch (e) {
    return { reason: e instanceof Error ? e.message : String(e) }
  }
})
function selectGroup(key: string) {
  group.value = key
  selected.value = entries.value[0]?.[0] ?? local.value.cards[0]!.id
  stat.value = ''
}
function selectPool(key: string) {
  active.value = key
  index.value = 0
  selectGroup(round.value.group)
}
function selectRound(event: Event) {
  index.value = Number(input(event))
  selectGroup(round.value.group)
}
function assignGroup(event: Event) {
  round.value.group = input(event)
  selectGroup(round.value.group)
}
function replace(data: DraftConfig, resetBaseline = true) {
  if (resetBaseline) baseline.value = JSON.stringify(data)
  local.value = data
  raw.value = undefined
  error.value = ''
  selectPool(data.defaultPool ?? Object.keys(data.pools)[0]!)
}
selectPool(local.value.defaultPool ?? Object.keys(local.value.pools)[0]!)
function addPool() {
  const id = nextId(
    'pool',
    Object.keys(local.value.pools).map((id) => ({ id }))
  )
  local.value.pools[id] = [{ group: group.value }]
  selectPool(id)
}
function resize(ev: Event) {
  const n = Number(input(ev))
  if (!Number.isInteger(n) || n < 1 || n > draftLimits.rounds) {
    ;(ev.target as HTMLInputElement).value = String(rounds.value.length)
    return
  }
  const a = rounds.value
  if (n < a.length) a.length = n
  while (a.length < n) a.push({ group: a.at(-1)!.group })
  index.value = Math.min(index.value, n - 1)
  selectGroup(round.value.group)
}
function addCard() {
  const id = nextId('card', local.value.cards)
  local.value.cards.push({ id, name: t('card') + ' ' + id })
  entries.value.push([id, 1])
  selected.value = id
}
function setList(key: (typeof choices)[number], ev: Event) {
  card.value[key] = input(ev)
    .split(/[,，]/)
    .map((x) => x.trim())
    .filter(Boolean)
}
const canAdd = computed(() => {
  const key = stat.value.trim()
  return (
    key &&
    key.length <= 256 &&
    key !== 'prototype' &&
    !Object.hasOwn(Object.prototype, key) &&
    !Object.hasOwn(card.value.effects ?? {}, key)
  )
})
function addStat() {
  if (!canAdd.value) return
  ;(card.value.effects ??= {})[stat.value.trim()] = 0
  stat.value = ''
}
function openJSON() {
  error.value = ''
  raw.value = JSON.stringify(local.value, null, 2)
}
async function load(event: Event) {
  const el = event.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (!file) return
  busy.value = true
  try {
    if (file.size > draftLimits.bytes) throw Error(t('large'))
    replace(parseDraft(await file.text()))
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}
function save(download: boolean) {
  const { config, changed } = approved.value
  if (!config || busy.value) return
  const result = structuredClone(toRaw(config))
  if (changed) {
    result.evidence = 'assumed'
    if (result.notes?.length && result.notes.length < 1024 && !result.notes.includes(t('changed')))
      result.notes.unshift(t('changed'))
  }
  try {
    validateDraft(result)
    if (download) {
      const pretty = JSON.stringify(result, null, 2)
      downloadFile(
        'choices.draft.json',
        new TextEncoder().encode(pretty).length <= draftLimits.bytes
          ? pretty
          : JSON.stringify(result)
      )
    } else emit('apply', result)
  } catch (e) {
    error.value = String(e)
  }
}
</script>
<template>
  <section class="ga-box draft-editor" data-draft-editor>
    <div class="ga-row">
      <h3>{{ t('title') }}</h3>
      <span class="ga-fill" />
      <button @click="emit('cancel')">{{ t('cancel') }}</button>
      <button :disabled="!approved.config || busy" data-draft-export @click="save(true)">
        {{ t('export') }}
      </button>
      <button
        class="sim-primary"
        :disabled="!approved.config || busy"
        data-draft-apply
        @click="save(false)"
      >
        {{ t('apply') }}
      </button>
    </div>
    <small class="sim-note">{{ t('help') }}</small>
    <div class="ga-row">
      <button :disabled="busy" data-draft-new @click="replace(blank())">{{ t('fresh') }}</button>
      <button
        :disabled="busy"
        data-draft-example
        @click="replace(parseDraft(JSON.stringify(example)))"
      >
        {{ t('example') }}
      </button>
      <button :disabled="busy" @click="fileInput?.click()">{{ t('import') }}</button>
      <input ref="fileInput" type="file" hidden accept=".json" data-draft-file @change="load" />
      <button v-if="raw === undefined" :disabled="busy" data-draft-raw @click="openJSON">
        {{ t('json') }}
      </button>
      <template v-else>
        <button
          :disabled="!approved.config || busy"
          @click="approved.config && replace(approved.config, false)"
        >
          {{ t('form') }}
        </button>
        <button :disabled="busy" @click="raw = undefined">{{ t('reset') }}</button>
      </template>
    </div>
    <p v-if="busy" role="status">{{ t('loading') }}</p>
    <p v-if="approved.changed" class="sim-note">{{ t('changed') }}</p>
    <p v-if="error || approved.reason" role="alert" class="sim-error">
      {{ t('error') }} · {{ error || approved.reason }}
    </p>
    <template v-if="raw !== undefined">
      <small class="sim-note">{{ t('schema') }}</small>
      <textarea
        v-model="raw"
        class="mono"
        :aria-label="t('json')"
        spellcheck="false"
        rows="17"
        data-draft-json
      />
    </template>
    <template v-else>
      <div class="ga-fields">
        <label>{{ t('name') }}<input v-model="local.name" data-draft-name /></label>
        <label>{{ t('source') }}<input v-model="local.source" /></label>
      </div>
      <div class="ga-fields">
        <label v-for="key in ['offer', 'take', 'refreshes', 'cost', 'budget'] as const" :key="key">
          {{ t(key) }}
          <input
            v-model.number="local[key]"
            :data-draft-field="key"
            type="number"
            :min="key === 'offer' || key === 'take' ? 1 : 0"
            :max="
              key === 'offer'
                ? draftLimits.offer
                : key === 'take'
                  ? local.offer
                  : key === 'refreshes'
                    ? draftLimits.refreshes
                    : undefined
            "
            :step="key === 'cost' || key === 'budget' ? 'any' : 1"
          />
        </label>
      </div>
      <div class="ga-fields">
        <label
          >{{ t('pool')
          }}<select :value="active" @change="selectPool(input($event))">
            <option v-for="key in Object.keys(local.pools)" :key="key" :value="key">
              {{ key }}
            </option>
          </select></label
        >
        <button :disabled="Object.keys(local.pools).length >= draftLimits.pools" @click="addPool">
          ＋ {{ t('addPool') }}
        </button>
        <label
          >{{ t('rounds')
          }}<input
            type="number"
            data-draft-rounds
            min="1"
            :max="draftLimits.rounds"
            :value="rounds.length"
            @change="resize"
        /></label>
        <label
          >{{ t('round')
          }}<select :value="index" @change="selectRound">
            <option v-for="(r, i) in rounds" :key="i" :value="i">
              {{ i + 1 }} · {{ r.group }}
            </option>
          </select></label
        >
        <label
          >{{ t('group')
          }}<select :value="round.group" @change="assignGroup">
            <option v-for="key in Object.keys(local.groups)" :key="key" :value="key">
              {{ key }}
            </option>
          </select></label
        >
        <label
          >{{ t('refreshGroup')
          }}<select v-model="round.refreshGroup">
            <option :value="undefined">{{ t('same') }}</option>
            <option v-for="key in Object.keys(local.groups)" :key="key" :value="key">
              {{ key }}
            </option>
          </select></label
        >
      </div>
      <small class="sim-note">{{ t('poolNote') }}</small>
      <div class="ga-fields">
        <label
          >{{ t('weights')
          }}<select :value="group" @change="selectGroup(input($event))">
            <option v-for="(g, key) in local.groups" :key="key" :value="key">
              {{ key }} · {{ g.length }}
            </option>
          </select></label
        >
        <label class="card-name"
          >{{ t('card')
          }}<select v-model="selected" data-draft-card>
            <option v-for="c in local.cards" :key="c.id" :value="c.id">
              {{ c.name || c.id }} · {{ weights.get(c.id)?.[1] ?? t('absent') }}
            </option>
          </select></label
        >
        <template v-if="entry">
          <label
            >{{ t('weight')
            }}<input v-model.number="entry[1]" data-draft-weight type="number" min="0" step="any"
          /></label>
          <button :disabled="entries.length < 2" @click="entries.splice(entries.indexOf(entry), 1)">
            {{ t('exclude') }}
          </button>
        </template>
        <button v-else @click="entries.push([card.id, 1])">{{ t('include') }}</button>
        <button :disabled="local.cards.length >= draftLimits.cards" @click="addCard">
          ＋ {{ t('addCard') }}
        </button>
      </div>
      <div class="ga-fields">
        <label>{{ t('id') }}<input :value="card.id" readonly /></label>
        <label class="card-name"
          >{{ t('name')
          }}<input :value="card.name" @change="card.name = input($event).trim() || undefined"
        /></label>
        <label
          >{{ t('kind')
          }}<input :value="card.kind" @change="card.kind = input($event).trim() || undefined"
        /></label>
        <label
          >{{ t('rank')
          }}<input :value="card.rank" @change="card.rank = number($event)" type="number" step="any"
        /></label>
        <label
          >{{ t('limit')
          }}<input
            :value="card.limit"
            @change="card.limit = number($event)"
            type="number"
            min="1"
            placeholder="1"
        /></label>
      </div>
      <div class="ga-fields">
        <label v-for="key in choices" :key="key"
          >{{ t(key) }}<input :value="card[key]?.join(', ')" @change="setList(key, $event)"
        /></label>
      </div>
      <small class="sim-note">{{ t('info') }}</small>
      <div class="ga-row">
        <strong>{{ t('effects') }}</strong>
        <input
          v-model="stat"
          :placeholder="t('stat')"
          :aria-label="t('stat')"
          @keydown.enter.prevent="addStat"
        />
        <button :disabled="!canAdd" @click="addStat">＋ {{ t('addStat') }}</button>
      </div>
      <div v-if="card.effects" class="stats">
        <label v-for="(_, key) in card.effects" :key="key"
          >{{ key }}
          <span class="ga-row">
            <input v-model.number="card.effects[key]" class="ga-fill" type="number" step="any" />
            <button :aria-label="t('remove') + ' ' + key" @click="delete card.effects[key]">
              ×
            </button>
          </span>
        </label>
      </div>
      <DraftMapping
        v-if="
          !playAdapter(local.mode)?.draftTarget &&
          (project.numerical.processes.length || local.simulation)
        "
        v-model="local.simulation"
        :cards="local.cards"
        :project="project"
        :lang="lang"
      />
    </template>
  </section>
</template>
<style scoped>
.draft-editor {
  overflow-wrap: anywhere;
  flex: none;
}
.draft-editor .ga-fields > .card-name {
  flex-basis: 230px;
}
.draft-editor .stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 145px), 1fr));
  gap: 8px;
}
.draft-editor textarea {
  width: 100%;
}
</style>
