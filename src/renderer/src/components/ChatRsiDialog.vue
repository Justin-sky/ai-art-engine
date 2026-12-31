<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { HarnessGoalView } from '@shared/ipc'
import { REVIEW_PAGE_CHARS } from '@shared/reviewPages'
import {
  defaultRsiConfig,
  validateRsiConfig,
  validRsiExtension,
  type RsiBudget,
  type RsiCheck,
  type RsiConfig
} from '@shared/rsi'
import { useStudioI18n } from '../composables/useStudioI18n'
import {
  budgetCaps,
  copyRsiConfig,
  elapsedClock,
  pausedRsiBudget,
  rsiCost,
  unlimited,
  type RsiPage
} from '../features/chat/rsi'
import ChatRsiLibrary from './ChatRsiLibrary.vue'
import ChatRsiProgress from './ChatRsiProgress.vue'

const props = defineProps<{
  page: RsiPage
  config?: RsiConfig
  goal: HarnessGoalView | null
  workspace: string
  canConfigure: boolean
  remote?: boolean
  readOnly?: boolean
}>()
const emit = defineEmits<{
  save: [config: RsiConfig]
  extend: [budget: RsiBudget]
  end: []
  close: []
}>()
const { t } = useStudioI18n()
const tr = (key: string) => t('studio.chat.rsi.' + key)
const dialog = ref<HTMLDialogElement>()
const tab = ref(props.page)
const title = computed(() => tr(tab.value === 'budget' ? 'extendBudget' : 'title'))
const available = computed<RsiPage[]>(() => {
  if (props.page === 'budget') return ['budget']
  const tabs: RsiPage[] = []
  if (props.canConfigure) tabs.push('settings')
  if (props.goal?.rsi) tabs.push('progress')
  if (!props.remote) tabs.push('library')
  return tabs
})
watch(available, (tabs) => {
  if (!tabs.includes(tab.value)) tab.value = tabs[0]
})
onMounted(() => dialog.value?.showModal())

const draft = ref(
  copyRsiConfig(props.config && validateRsiConfig(props.config) ? props.config : defaultRsiConfig())
)
const reviewBatchChars = ref<number | ''>(draft.value.reviewBatchChars ?? '')
const hasPrice = computed(() => (draft.value.maxUsd ?? -1) > 0)
const invalid = ref(false)
const limits = ['maxRounds', 'maxStalls', 'minutes', 'maxTokens'] as const
function clearLimits(): void {
  for (const field of limits) draft.value[field] = -1
  draft.value.maxUsd = -1
  invalid.value = false
}
const anyUnlimited = computed(
  () => limits.some((key) => unlimited(draft.value[key])) || !hasPrice.value
)

const pause = computed(() => pausedRsiBudget(props.goal))
const initialId = pause.value?.id
const nextBudget = ref(pause.value ? budgetCaps(pause.value.config) : undefined)
watch(pause, (current) => {
  if (props.page === 'budget' && (!current || current.id !== initialId)) emit('close')
})
const validBudget = computed(
  () =>
    !!(
      pause.value &&
      nextBudget.value &&
      props.canConfigure &&
      validRsiExtension(pause.value.config, pause.value.progress, nextBudget.value)
    )
)
const budgetRows = computed(() => {
  if (!pause.value) return []
  const { config, progress } = pause.value
  const free = tr('unlimited')
  return [
    {
      field: 'maxTokens',
      kind: 'tokens',
      used: progress.tokens.toLocaleString(),
      limit: unlimited(config.maxTokens) ? free : config.maxTokens.toLocaleString()
    },
    {
      field: 'minutes',
      kind: 'time',
      used: elapsedClock(progress.elapsedMs),
      limit: unlimited(config.minutes) ? free : config.minutes + ':00'
    },
    {
      field: 'maxUsd',
      kind: 'cost',
      used: progress.usd === undefined ? tr('unpriced') : rsiCost(progress.usd),
      limit: config.maxUsd && config.maxUsd > 0 ? '$' + config.maxUsd : free
    }
  ] as const
})
function extend(): void {
  if (validBudget.value && nextBudget.value) emit('extend', budgetCaps(nextBudget.value))
}
const kinds: RsiCheck['kind'][] = ['includes', 'excludes', 'json', 'javascript']
function needsValue(check: RsiCheck): boolean {
  return check.kind === 'includes' || check.kind === 'excludes'
}
function addCheck(): void {
  const checks = (draft.value.checks ??= [])
  checks.push({ path: '', kind: 'includes', value: '' })
}
function save(): void {
  if (!props.canConfigure) return
  const config = copyRsiConfig(draft.value)
  if (reviewBatchChars.value === '') delete config.reviewBatchChars
  else config.reviewBatchChars = reviewBatchChars.value
  if (props.readOnly) config.allowEdits = false
  config.criteria = config.criteria.trim()
  if (!hasPrice.value) {
    if (typeof config.maxUsd !== 'number') delete config.maxUsd
    delete config.inputUsdPerMillion
    delete config.outputUsdPerMillion
  }
  for (const check of config.checks ?? []) {
    check.path = check.path.trim()
    if (!needsValue(check)) delete check.value
  }
  if (!config.checks?.length) delete config.checks
  invalid.value = !validateRsiConfig(config)
  if (!invalid.value) emit('save', config)
}
</script>

<template>
  <Teleport to="body">
    <dialog
      class="rsi-dialog"
      ref="dialog"
      :aria-label="title"
      @cancel.prevent="emit('close')"
      @keydown.stop
      @click.self="emit('close')"
    >
      <div class="window">
        <header>
          <h2>{{ title }}</h2>
          <button
            type="button"
            class="close"
            :aria-label="t('common.close')"
            @click="emit('close')"
          >
            ×
          </button>
        </header>
        <nav v-if="tab !== 'budget'">
          <button
            v-for="page in available"
            :key="page"
            type="button"
            :data-page="page"
            :aria-pressed="page === tab"
            @click="tab = page"
          >
            {{ tr(page) }}
          </button>
        </nav>
        <form v-if="tab === 'budget' && pause && nextBudget" class="budget-form" @submit.prevent>
          <div class="content">
            <div>
              <h3>{{ tr('budgetReasons.' + pause.limit.kind) }}</h3>
              <p>
                {{
                  t('studio.chat.rsi.minimum.' + pause.limit.kind, { value: pause.limit.required })
                }}
              </p>
            </div>
            <div class="budget-table">
              <div class="budget-row muted">
                <span>{{ tr('limit') }}</span
                ><span>{{ tr('used') }}</span
                ><span>{{ tr('newLimit') }}</span>
              </div>
              <label
                v-for="row in budgetRows"
                :key="row.field"
                class="budget-row"
                :class="{ exhausted: row.kind === pause.limit.kind }"
              >
                <span>{{ tr(row.field) }}</span>
                <span>{{ row.used }} / {{ row.limit }}</span>
                <span v-if="unlimited(pause.config[row.field])">{{ tr('unlimited') }}</span>
                <input
                  v-else
                  v-model.number="nextBudget[row.field]"
                  :name="row.field"
                  type="number"
                  min="-1"
                  :step="row.field === 'maxUsd' ? 'any' : 1"
                  required
                />
              </label>
            </div>
            <p class="muted">{{ tr('budgetHint') }}</p>
            <p class="notice" v-if="budgetRows.some((row) => unlimited(nextBudget?.[row.field]))">
              {{ tr('unlimitedWarning') }}
            </p>
          </div>
          <footer>
            <button type="button" class="end" @click="emit('end')">
              {{ t('studio.chat.goalEnd') }}
            </button>
            <button type="button" class="secondary" @click="emit('close')">
              {{ t('common.cancel') }}
            </button>
            <button type="button" class="primary" :disabled="!validBudget" @click="extend">
              {{ tr('continueBudget') }}
            </button>
          </footer>
        </form>
        <form v-else-if="tab === 'settings'" @submit.prevent="save" @input="invalid = false">
          <div class="content">
            <p class="intro">{{ tr('intro') }}</p>
            <label
              >{{ tr('criteria') }}
              <textarea
                v-model="draft.criteria"
                name="criteria"
                rows="2"
                maxlength="2000"
                :placeholder="tr('criteriaHint')"
              />
            </label>
            <div class="check-heading">
              <span class="muted">{{ tr('limitHint') }}</span>
              <button type="button" class="all-unlimited" @click="clearLimits">
                {{ tr('allUnlimited') }}
              </button>
            </div>
            <div class="limits">
              <label v-for="field in limits" :key="field"
                >{{ tr(field) }}
                <input
                  v-model.number="draft[field]"
                  type="number"
                  :name="field"
                  min="-1"
                  required
                />
              </label>
            </div>
            <div class="pricing">
              <label
                >{{ tr('maxUsd') }}
                <input
                  v-model.number="draft.maxUsd"
                  type="number"
                  name="maxUsd"
                  min="-1"
                  step="any"
                  :placeholder="tr('unlimited')"
                />
              </label>
              <template v-if="hasPrice">
                <label
                  >{{ tr('inputPrice')
                  }}<input
                    v-model.number="draft.inputUsdPerMillion"
                    type="number"
                    name="inputUsdPerMillion"
                    min="0"
                    step="any"
                    required
                /></label>
                <label
                  >{{ tr('outputPrice')
                  }}<input
                    v-model.number="draft.outputUsdPerMillion"
                    type="number"
                    name="outputUsdPerMillion"
                    min="0"
                    step="any"
                    required
                /></label>
              </template>
              <p v-else class="muted">{{ tr('priceHint') }}</p>
            </div>
            <p v-if="anyUnlimited" class="notice">{{ tr('unlimitedWarning') }}</p>
            <label v-if="draft.allowEdits && !readOnly">
              {{ tr('reviewBatchChars') }}
              <input
                v-model.number="reviewBatchChars"
                type="number"
                name="reviewBatchChars"
                min="1024"
                :placeholder="String(REVIEW_PAGE_CHARS)"
              />
              <span class="muted">{{ tr('reviewBatchHint') }}</span>
            </label>
            <section class="checks">
              <div class="check-heading">
                <strong>{{ tr('checks') }} · {{ draft.checks?.length ?? 0 }}/20</strong>
                <button
                  type="button"
                  class="add-check"
                  :disabled="(draft.checks?.length ?? 0) >= 20"
                  @click="addCheck"
                >
                  + {{ tr('addCheck') }}
                </button>
              </div>
              <div v-for="(check, i) in draft.checks" :key="i" class="check-line">
                <input
                  type="text"
                  v-model="check.path"
                  :aria-label="tr('path')"
                  :placeholder="tr('path')"
                  maxlength="500"
                  required
                />
                <select v-model="check.kind" :aria-label="tr('checkKind')">
                  <option v-for="kind in kinds" :key="kind" :value="kind">{{ tr(kind) }}</option>
                </select>
                <button
                  type="button"
                  :aria-label="t('common.delete')"
                  @click="draft.checks?.splice(i, 1)"
                >
                  ×
                </button>
                <input
                  v-if="needsValue(check)"
                  v-model="check.value"
                  type="text"
                  class="wide"
                  :placeholder="tr('literal')"
                  :aria-label="tr('literal')"
                  maxlength="2000"
                  required
                />
                <p v-if="check.kind === 'javascript'" class="wide muted">{{ tr('jsHint') }}</p>
              </div>
            </section>
            <div class="options">
              <span v-if="readOnly">{{ t('studio.chat.agents.readOnly') }}</span>
              <label v-else
                ><input v-model="draft.allowEdits" name="allowEdits" type="checkbox" />{{
                  tr('edits')
                }}</label
              >
              <label
                ><input v-model="draft.learn" name="learn" type="checkbox" />{{
                  tr('learn')
                }}</label
              >
              <label
                ><input v-model="draft.evolve" name="evolve" type="checkbox" />{{
                  tr('evolve')
                }}</label
              >
            </div>
            <p class="muted">{{ tr('restrictions') }}</p>
          </div>
          <footer>
            <p v-if="invalid" role="alert">{{ tr('invalid') }}</p>
            <button type="button" class="secondary" @click="emit('close')">
              {{ t('common.cancel') }}
            </button>
            <button type="submit" class="primary">{{ tr('apply') }}</button>
          </footer>
        </form>
        <div class="content" v-else-if="tab === 'progress' && goal?.rsi">
          <ChatRsiProgress
            :progress="goal.rsi"
            :config="goal.resumeOptions?.rsi ?? config"
            :summary="goal.endedReason || goal.summary"
          />
        </div>
        <div class="content" v-else-if="!remote">
          <ChatRsiLibrary :key="workspace" :workspace="workspace" />
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.rsi-dialog {
  position: fixed;
  inset: 0;
  width: min(560px, calc(100vw - 28px));
  max-width: none;
  max-height: none;
  padding: 0;
  margin: auto;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--bg-panel);
  color: var(--text);
  box-shadow: 0 18px 54px var(--shadow);
  font: 13px/1.45 var(--font);
  overflow: hidden;
}
.rsi-dialog::backdrop {
  background: var(--overlay);
}
.window,
form {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.window {
  max-height: min(88vh, 760px);
}
header,
nav,
footer,
.check-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
header,
.check-heading {
  justify-content: space-between;
}
header {
  padding: 16px 18px 6px;
}
h2 {
  margin: 0;
  font-size: 16px;
  line-height: 1.4;
}
nav {
  padding: 0 16px;
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
}
button {
  border: 0;
  cursor: pointer;
  color: var(--text);
  background: transparent;
  padding: 6px 10px;
  border-radius: 6px;
  font: inherit;
}
button:hover:not(:disabled) {
  background: var(--bg-hover);
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
button:focus-visible,
input:focus-visible,
textarea:focus-visible,
select:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
button.close {
  padding: 1px 7px;
  font-size: 20px;
}
nav button {
  color: var(--text-muted);
  border-radius: 0;
  border-bottom: 2px solid transparent;
  padding: 8px 6px;
}
nav button[aria-pressed='true'] {
  color: var(--accent-fg);
  border-color: var(--accent);
}
.content {
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px 20px;
  user-select: text;
}
.content > * {
  flex: none;
}
p {
  margin: 0;
}
.muted,
.intro {
  font-size: 12px;
  color: var(--text-muted);
}
label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
textarea,
input:not([type='checkbox']),
select {
  min-width: 0;
  width: 100%;
  padding: 7px 9px;
  box-sizing: border-box;
  font: inherit;
  background: var(--bg-input);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 7px;
}
textarea {
  resize: vertical;
  min-height: 54px;
  max-height: 160px;
}
.limits,
.pricing,
.check-line {
  display: grid;
  gap: 10px;
  align-items: end;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.pricing {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.pricing .muted {
  grid-column: span 2;
  align-self: center;
}
.checks {
  padding-block: 8px;
  border-block: 1px solid var(--border);
}
.check-line {
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) auto;
  gap: 6px;
  margin-block: 8px;
}
.wide {
  grid-column: 1/-1;
}
.add-check,
.all-unlimited {
  color: var(--accent-fg);
}
.all-unlimited {
  flex: none;
  padding-block: 2px;
}
.notice,
.end {
  color: color-mix(in srgb, var(--warning) 75%, var(--text));
  font-size: 12px;
}
.budget-form h3 {
  font-size: 14px;
  margin: 0 0 6px;
}
.budget-form .end {
  margin-right: auto;
}
.budget-form footer {
  flex-wrap: wrap;
}
.budget-row {
  display: grid;
  grid-template-columns: 1fr 1.3fr 1fr;
  gap: 10px;
  align-items: center;
  padding: 10px 0;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.budget-row + .budget-row {
  border-top: 1px solid var(--border);
}
.budget-row.exhausted {
  color: var(--accent-fg);
}
.options {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.options label {
  flex-direction: row;
  align-items: flex-start;
  gap: 8px;
  cursor: pointer;
}
input[type='checkbox'] {
  margin: 2px 0 0;
  accent-color: var(--accent);
  width: 15px;
  height: 15px;
  flex: none;
}
[role='alert'] {
  color: var(--danger);
  font-size: 12px;
}
footer button {
  flex: none;
}
footer {
  border-top: 1px solid var(--border);
  justify-content: flex-end;
  padding: 12px 18px;
}
.primary {
  background: var(--accent);
  color: var(--on-accent);
  font-weight: 600;
  padding-inline: 16px;
}
button.primary:hover:not(:disabled) {
  background: var(--accent-hover);
}
.secondary {
  border: 1px solid var(--border);
}
@media (max-width: 520px) {
  .limits,
  .pricing {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .pricing .muted,
  .pricing label:first-child {
    grid-column: 1/-1;
  }
  .content {
    padding: 12px;
  }
  .check-line {
    grid-template-columns: 1fr auto;
  }
  .check-line input:first-child {
    grid-column: 1/-1;
  }
}
</style>
