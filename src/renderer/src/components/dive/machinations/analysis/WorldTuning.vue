<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { WorldConfig, WorldUnit } from '@shared/gameAssets/analysis/worldTypes'
import { validateWorld } from '@shared/gameAssets/analysis/worldConfig'
import { worldText } from '@renderer/i18n/locales/analysisWorld'
import { copy } from '../simulation/editor'

const props = defineProps<{
  config: WorldConfig
  unit: WorldUnit
  inputs: Record<string, number>
  bindings?: Record<string, string>
  opponentInputs?: Record<string, number>
  opponentBindings?: Record<string, string>
  lang: Lang
}>()
const emit = defineEmits<{ change: [config: WorldConfig] }>()
const t = (key: string) => worldText(key, props.lang)
const item = ref(0)
const choice = ref(0)
const error = ref('')
const draft = ref('')
const raw = ref(false)
const c = computed(() => props.config)
const unitIndex = computed(() => c.value.units.findIndex((u) => u.id === props.unit.id))
const opponent = computed(() =>
  c.value.kind === 'battle'
    ? props.unit.team !== c.value.units[0]?.team
    : c.value.kind === 'cards' && unitIndex.value === 1
)
const activeBindings = computed(() => (opponent.value ? props.opponentBindings : props.bindings))
const activeInputs = computed(() => (opponent.value ? props.opponentInputs : props.inputs))
// During a rerun there is no evaluated frame yet. Keep bound fields locked.
const linked = computed(
  () =>
    new Set([...Object.keys(activeBindings.value ?? {}), ...Object.keys(activeInputs.value ?? {})])
)
const options = computed(() => {
  const d = c.value
  switch (d.kind) {
    case 'battle':
      return d.skills.map((s) => s.name)
    case 'cards':
      return d.cards!.deck.map((s) => s.name)
    case 'race':
      return d.race!.bends.map((b) => t('bend') + ' · ' + b.at)
    case 'economy':
      return d.economy!.demand.map((_, i) => t('demand') + ' ' + (i + 1))
    case 'story':
      return d.story!.nodes.map((n) => n.name)
    default:
      return []
  }
})
const title = computed(
  () =>
    ({
      battle: 'skillTitle',
      race: 'bends',
      cards: 'card',
      economy: 'demand',
      story: 'node',
      rhythm: 'notes'
    })[c.value.kind]
)
const choices = computed(() => c.value.story?.nodes[item.value]?.choices ?? [])
watch(item, () => {
  choice.value = 0
})
watch(c, () => {
  error.value = ''
  if (item.value >= options.value.length) item.value = 0
  if (choice.value >= choices.value.length) choice.value = 0
})
const fields = computed(() => {
  type Field = { key: string; value: number; path: (string | number)[] }
  const list: Field[] = []
  const d = c.value
  function add(key: string, value: number, ...path: (string | number)[]) {
    list.push({ key, value, path })
  }
  add('ticks', d.ticks, 'ticks')
  for (const [key, value] of Object.entries(d.params)) {
    if (opponent.value && !(d.kind === 'cards' && (key === 'energy' || key === 'draw'))) continue
    if (!linked.value.has(key)) add(key, value, 'params', key)
  }
  const i = item.value
  if (d.kind === 'battle') {
    for (const key of ['width', 'height'] as const) add(key, d[key], key)
    for (const k of [
      'x',
      'y',
      'hp',
      'armor',
      'damage',
      'range',
      'speed',
      'radius',
      'accuracy',
      'period',
      'projectileSpeed'
    ] as const) {
      const key = k === 'hp' ? 'health' : k
      if (linked.value.has(key) || (!opponent.value && Object.hasOwn(d.params, key))) continue
      add(k, props.unit[k], 'units', unitIndex.value, k)
    }
    const s = d.skills[i]
    if (s) {
      for (const k of ['amount', 'cooldown', 'chance', 'range'] as const)
        add(k, s[k], 'skills', i, k)
      if (s.buff)
        for (const k of ['duration', 'stacks'] as const) add(k, s.buff[k], 'skills', i, 'buff', k)
    }
  } else if (d.kind === 'cards') {
    const cards = d.cards!
    if (opponent.value) {
      if (!linked.value.has('health')) add('hp', props.unit.hp, 'units', unitIndex.value, 'hp')
      if (!linked.value.has('damage'))
        add('damage', props.unit.damage, 'units', unitIndex.value, 'damage')
    }
    add('handLimit', cards.handLimit, 'cards', 'handLimit')
    const card = cards.deck[i]
    if (card)
      for (const k of ['cost', 'power', 'block', 'heal'] as const)
        add(k, card[k], 'cards', 'deck', i, k)
  } else if (d.kind === 'race') {
    add('length', d.race!.length, 'race', 'length')
    const bend = d.race!.bends[i]
    if (bend) add('bends', bend.limit, 'race', 'bends', i, 'limit')
    if (unitIndex.value > 0) {
      add('speed', props.unit.speed, 'units', unitIndex.value, 'speed')
      add('handling', props.unit.accuracy, 'units', unitIndex.value, 'accuracy')
    }
  } else if (d.kind === 'economy') {
    const econ = d.economy!
    for (const k of ['capacity', 'lead', 'upkeep'] as const) add(k, econ[k], 'economy', k)
    if (econ.demand[i] != null) add('demand', econ.demand[i]!, 'economy', 'demand', i)
  } else if (d.kind === 'rhythm') {
    add('lanes', d.rhythm!.lanes, 'rhythm', 'lanes')
  } else {
    const node = d.story!.nodes[i]
    if (node && !node.choices.length) add('reward', node.result ?? 0, 'story', 'nodes', i, 'result')
    const ch = choices.value[choice.value]
    if (ch)
      for (const k of ['minTrust', 'cost', 'difficulty', 'trust', 'reward'] as const)
        add(k, ch[k], 'story', 'nodes', i, 'choices', choice.value, k)
  }
  return list
})
function apply(doc: WorldConfig) {
  validateWorld(doc)
  if (doc.kind !== props.config.kind) throw new Error(t('typeMismatch'))
  error.value = ''
  emit('change', doc)
}
function update(event: Event, path: (string | number)[]) {
  const el = event.target as HTMLInputElement | HTMLSelectElement
  const doc = copy(c.value)
  let row: Record<string, unknown> = doc as unknown as Record<string, unknown>
  for (const part of path.slice(0, -1)) row = row[part] as Record<string, unknown>
  const key = path.at(-1)!
  const previous = row[key]
  try {
    if (!el.value.trim()) throw new Error(t('invalid'))
    row[key] = key === 'ai' ? el.value : Number(el.value)
    apply(doc)
  } catch (err) {
    el.value = String(previous ?? 0)
    error.value = String(err)
  }
}
function showJson() {
  draft.value = JSON.stringify(c.value, null, 2)
  raw.value = !raw.value
  error.value = ''
}
function saveJson() {
  try {
    apply(JSON.parse(draft.value))
    raw.value = false
  } catch (err) {
    error.value = String(err)
  }
}
</script>
<template>
  <div class="tuning">
    <p v-if="error" role="alert" class="sim-error">{{ error }}</p>
    <button @click="showJson">{{ t(raw ? 'revert' : 'advanced') }}</button>
    <template v-if="raw">
      <textarea
        v-model="draft"
        :aria-label="t('advanced')"
        rows="18"
        class="mono"
        spellcheck="false"
      />
      <button class="sim-primary" @click="saveJson">{{ t('apply') }}</button>
    </template>
    <template v-else>
      <label v-if="config.kind === 'battle'"
        >{{ t('ai') }}
        <select
          :value="unit.ai"
          data-world-field="ai"
          @change="update($event, ['units', unitIndex, 'ai'])"
        >
          <option v-for="v in ['nearest', 'weakest', 'strongest', 'random']" :key="v" :value="v">
            {{ t(v) }}
          </option>
        </select>
      </label>
      <label v-if="options.length"
        >{{ t(title) }}
        <select v-model.number="item">
          <option v-for="(v, i) in options" :value="i" :key="i">{{ v }}</option>
        </select>
      </label>
      <label v-if="choices.length"
        >{{ t('choice') }}
        <select v-model.number="choice">
          <option v-for="(v, i) in choices" :key="i" :value="i">{{ v.id }}</option>
        </select>
      </label>
      <div class="fields">
        <label v-for="field in fields" :key="field.path.join('.')">
          {{ field.path[0] === 'skills' ? t('skillTitle') + ' · ' : '' }}{{ t(field.key) }}
          <input
            type="number"
            step="any"
            :data-world-field="field.path[0] === 'skills' ? 'skill.' + field.key : field.key"
            :value="field.value"
            @change="update($event, field.path)"
          />
        </label>
      </div>
      <template v-if="linked.size">
        <h4>{{ t(opponent ? 'opponentLinked' : 'linked') }}</h4>
        <p class="sim-note">{{ t('linkedHint') }}</p>
        <div class="fields">
          <label v-for="key in linked" :key="key"
            >{{ t(key) }}<code v-if="activeBindings?.[key]">{{ activeBindings[key] }}</code
            ><input :data-world-linked="key" :value="activeInputs?.[key] ?? '—'" readonly
          /></label>
        </div>
      </template>
    </template>
  </div>
</template>
<style scoped>
.tuning {
  display: grid;
  gap: 10px;
  grid-template-columns: minmax(0, 1fr);
}
.tuning textarea {
  resize: vertical;
  white-space: pre;
  overflow: auto;
}
.tuning .sim-error {
  position: sticky;
  top: 0;
  background: var(--bg-panel);
  z-index: 1;
}
.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(108px, 100%), 1fr));
  gap: 9px;
}
.fields label {
  justify-content: space-between;
}
.fields input[readonly] {
  color: var(--sim-accent);
  background: var(--sim-tint);
}
</style>
