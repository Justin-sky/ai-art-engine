<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { LevelSimulation } from '@shared/gameAssets/levels/types'
import { prepareStage, type StageJob } from '@shared/gameAssets/levels/stage'
import { draftLimits } from '@shared/gameAssets/draft/validate'
import { stageText, type StageText } from '@renderer/i18n/locales/levelStage'
import { draftText, type DraftText } from '@renderer/i18n/locales/draft'

const props = defineProps<{ job: StageJob; lang: Lang }>()
const emit = defineEmits<{ apply: [model: LevelSimulation]; close: [] }>()
const t = (k: StageText) => stageText(k, props.lang)
const d = (k: DraftText) => draftText(k, props.lang)
const { project, level, draft } = props.job
const inputs = project.numerical.inputs
const processes = project.numerical.processes
const processId = ref(draft?.simulation?.process ?? processes[0]?.id ?? '')
const process = computed(() => processes.find((p) => p.id === processId.value))
const phase = ref<'none' | 'before' | 'after'>('none')
const source = ref('')
const condition = ref('')
const group = ref('')
const offer = ref(draft?.offer ?? 1)
const take = ref(draft?.take ?? 1)
const error = ref('')
function original() {
  const mapping = draft?.simulation
  return JSON.stringify(
    level.simulation ?? {
      evidence: 'assumed',
      ...(mapping
        ? {
            effects: mapping.inputs,
            fromLevel: Object.fromEntries(
              Object.entries(mapping.level ?? {}).map(([field, input]) => [input, field])
            )
          }
        : {}),
      steps: []
    },
    null,
    2
  )
}
const raw = ref(original())
function restore() {
  raw.value = original()
  error.value = ''
}
function append() {
  try {
    const model = JSON.parse(raw.value) as LevelSimulation
    const index = model.steps.length + 1
    const rule = {
      ...(condition.value.trim() ? { when: condition.value.trim() } : {}),
      source: source.value.trim() || '#' + index,
      ...(group.value ? { group: group.value } : {}),
      ...(offer.value !== draft?.offer ? { offer: offer.value } : {}),
      ...(take.value !== draft?.take ? { take: take.value } : {})
    }
    model.steps.push({
      id: String(index),
      process: processId.value,
      ...(phase.value !== 'none' ? { [phase.value]: [rule] } : {})
    })
    raw.value = JSON.stringify(model, null, 2)
    error.value = ''
  } catch (e) {
    error.value = String(e)
  }
}
function save() {
  try {
    const model = JSON.parse(raw.value) as LevelSimulation
    model.evidence = 'assumed'
    prepareStage({ ...props.job, level: { ...level, simulation: model } })
    emit('apply', model)
  } catch (e) {
    error.value = String(e)
  }
}
</script>
<template>
  <section class="ga-box editor" data-stage-editor>
    <div class="ga-row">
      <h3>{{ t('editor') }}</h3>
      <span class="ga-fill" /><button @click="emit('close')">{{ t('close') }}</button>
    </div>
    <p v-if="!processes.length" class="warning">{{ t('noProcess') }}</p>
    <template v-else>
      <small>{{ t('planHelp') }}</small>
      <div class="ga-fields">
        <label
          >{{ t('process')
          }}<select v-model="processId" data-stage-process>
            <option v-for="p in processes" :key="p.id" :value="p.id">
              {{ p.name }} · {{ p.id }}
            </option>
          </select></label
        >
        <label v-if="draft"
          >{{ t('addDraw')
          }}<select v-model="phase" data-stage-phase>
            <option value="none">—</option>
            <option value="before">{{ t('before') }}</option>
            <option value="after">{{ t('after') }}</option>
          </select></label
        >
        <button :disabled="!process" data-stage-add @click="append">＋ {{ t('add') }}</button>
      </div>
      <div v-if="draft && phase !== 'none'" class="ga-fields">
        <label>{{ t('source') }}<input v-model="source" maxlength="256" data-stage-source /></label>
        <label
          >{{ t('when')
          }}<input
            v-model="condition"
            maxlength="512"
            placeholder="randint(1,100) &lt;= 50"
            data-stage-when
        /></label>
        <label
          >{{ t('group')
          }}<select v-model="group">
            <option value="">{{ t('next') }}</option>
            <option v-for="id in Object.keys(draft.groups)" :key="id" :value="id">{{ id }}</option>
          </select></label
        >
        <label
          >{{ d('choices')
          }}<select v-model.number="offer" @change="take = Math.min(offer, take)">
            <option v-for="i in draftLimits.offer" :key="i" :value="i">{{ i }}</option>
          </select></label
        >
        <label
          >{{ d('picks')
          }}<select v-model.number="take">
            <option v-for="i in offer" :key="i" :value="i">{{ i }}</option>
          </select></label
        >
      </div>
      <div class="keys" v-if="process">
        <p>
          {{ t('goal') }} · <code>{{ process.success }}</code
          >　{{ t('condition') }} · <code>{{ process.until }}</code>
        </p>
        <p>{{ t('locals') }} · {{ process.locals.map((s) => s.id).join(', ') }}</p>
        <details>
          <summary>{{ t('fields') }} · {{ inputs.length }}</summary>
          <p>{{ inputs.map((s) => s.name + ' (' + s.id + ')').join(' · ') }}</p>
        </details>
      </div>
      <small>{{ t('mapHelp') }}</small>
      <label
        >{{ t('raw') }}<textarea v-model="raw" spellcheck="false" rows="14" data-stage-json />
      </label>
      <p role="alert" class="warning" v-if="error">{{ error }}</p>
      <small>{{ t('check') }}</small>
      <div class="ga-row">
        <button class="sim-primary" data-stage-save @click="save">{{ t('apply') }}</button>
        <button @click="restore">
          {{ t('restore') }}
        </button>
      </div>
    </template>
  </section>
</template>
<style scoped>
.editor {
  overflow-wrap: anywhere;
}
.keys {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--sim-tint);
  line-height: 1.75;
}
textarea {
  width: 100%;
  resize: vertical;
  font:
    12px/1.55 ui-monospace,
    monospace;
  color: var(--text);
  background: var(--bg);
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 7px;
}
</style>
