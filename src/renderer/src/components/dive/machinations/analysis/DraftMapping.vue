<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { DraftCard, DraftSimulation } from '@shared/gameAssets/draft/types'
import { draftInputChoices } from '@shared/gameAssets/draft/process'
import type { TrialProject } from '@shared/gameAssets/levels/trials'
import { processFields, type ProcessField } from '@shared/gameAssets/levels/processInputs'
import { levelText } from '@renderer/i18n/locales/levels'
import { draftEditorText, type DraftEditorText } from '@renderer/i18n/locales/draftEditor'
import { input } from '../simulation/editor'

const props = defineProps<{ project: TrialProject; cards: DraftCard[]; lang: Lang }>()
const mapping = defineModel<DraftSimulation>()
const t = (key: DraftEditorText) => draftEditorText(key, props.lang)
const process = computed(() => mapping.value?.process)
const choices = computed(() =>
  process.value ? draftInputChoices(props.project, process.value) : undefined
)
const effects = computed(() => new Set(props.cards.flatMap((v) => Object.keys(v.effects ?? {}))))
const category = ref<'inputs' | 'level'>('inputs')
const source = ref('')
const target = ref('')
const filter = ref('')
const rows = computed(() => {
  const out: {
    group: 'inputs' | 'level'
    key: string
    id: string
    label: string
    invalid: boolean
  }[] = []
  for (const group of ['inputs', 'level'] as const) {
    const valid = new Set(choices.value?.[group].map((v) => v.id))
    for (const [key, id] of Object.entries(mapping.value?.[group] ?? {})) {
      out.push({
        group,
        key,
        id,
        label: group === 'level' ? levelText(key as ProcessField, props.lang) : key,
        invalid: !valid.has(id) || (group === 'inputs' && !effects.value.has(key))
      })
    }
  }
  return out
})
const sources = computed(() => {
  const keys = category.value === 'inputs' ? effects.value : processFields
  const result: string[] = []
  for (const key of keys) {
    if (Object.hasOwn(mapping.value?.[category.value] ?? {}, key)) continue
    if (
      category.value === 'inputs' &&
      !key.toLowerCase().includes(filter.value.trim().toLowerCase())
    )
      continue
    result.push(key)
    if (result.length === 200) break
  }
  return result
})
const targets = computed(() => {
  const used = new Set(rows.value.map((r) => r.id))
  return choices.value?.[category.value].filter((v) => !used.has(v.id)) ?? []
})
watch([category, process, filter], () => {
  source.value = ''
  target.value = ''
})
function select(id: string) {
  mapping.value = id ? { process: id, inputs: {} } : undefined
}
function remove(group: 'level' | 'inputs', key: string) {
  if (!mapping.value) return
  const next: Record<string, string> = { ...mapping.value[group] }
  delete next[key]
  mapping.value = { ...mapping.value, [group]: next }
}
const canAdd = computed(
  () => sources.value.includes(source.value) && targets.value.some((v) => v.id === target.value)
)
function add() {
  if (!canAdd.value || !mapping.value) return
  const group = category.value
  mapping.value = {
    ...mapping.value,
    [group]: { ...mapping.value[group], [source.value]: target.value }
  }
  source.value = ''
  target.value = ''
}
</script>
<template>
  <details data-draft-mapping :open="!!mapping">
    <summary>{{ t('mapping') }}{{ process ? ' · ' + process : '' }}</summary>
    <p class="sim-note">{{ t('mappingHelp') }}</p>
    <p v-if="!effects.size" class="sim-note">{{ t('missingEffects') }}</p>
    <div class="ga-fields">
      <label
        >{{ t('process') }}
        <select :value="process ?? ''" @change="select(input($event))" data-draft-process>
          <option value="">{{ t('disabled') }}</option>
          <option v-if="process && !choices" :value="process">
            {{ process }} · {{ t('unmapped') }}
          </option>
          <option v-for="v in project.numerical.processes" :key="v.id" :value="v.id">
            {{ v.name }} · {{ v.id }}
          </option>
        </select>
      </label>
    </div>
    <div v-for="row in rows" :key="row.group + ':' + row.key" class="ga-row">
      <small>{{ t(row.group === 'level' ? 'field' : 'effect') }}</small>
      <span>{{ row.label }} → {{ row.id }}</span>
      <small v-if="row.invalid" class="sim-error">{{ t('unmapped') }}</small>
      <button @click="remove(row.group, row.key)">{{ t('remove') }}</button>
    </div>
    <div class="ga-fields" v-if="choices">
      <label
        >{{ t('source') }}
        <select v-model="category">
          <option value="inputs">{{ t('effect') }}</option>
          <option value="level">{{ t('field') }}</option>
        </select>
      </label>
      <label v-if="category === 'inputs' && effects.size > 200">
        {{ t('stat') }} <input v-model="filter" type="search" />
      </label>
      <label
        >{{ t(category === 'level' ? 'field' : 'effect') }}
        <select v-model="source" data-draft-mapping-source>
          <option value="">{{ t('choose') }}</option>
          <option v-for="key in sources" :key="key" :value="key">
            {{ category === 'level' ? levelText(key as ProcessField, lang) : key }}
          </option>
        </select>
      </label>
      <label
        >{{ t('input') }}
        <select v-model="target" data-draft-mapping-target>
          <option value="">{{ t('choose') }}</option>
          <option v-for="v in targets" :key="v.id" :value="v.id">{{ v.name }} · {{ v.id }}</option>
        </select>
      </label>
      <button @click="add" :disabled="!canAdd" data-draft-mapping-add>{{ t('add') }}</button>
    </div>
  </details>
</template>
