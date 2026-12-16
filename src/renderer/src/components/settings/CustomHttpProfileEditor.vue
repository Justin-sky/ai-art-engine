<template>
  <Teleport to="body">
    <div class="http-modal-backdrop" role="presentation" @click.self="emit('close')">
      <div
        class="http-modal"
        role="dialog"
        aria-modal="true"
        :aria-label="t('settings.models.customHttpProfile.title')"
      >
        <header class="http-modal-head">
          <div class="http-modal-title">
            <strong>{{ t('settings.models.customHttpProfile.title') }}</strong>
            <span class="http-provider-name">{{ provider.label }}</span>
          </div>
          <button
            type="button"
            class="http-close-btn"
            :aria-label="t('settings.models.customHttpProfile.close')"
            :title="t('settings.models.customHttpProfile.close')"
            @click="emit('close')"
          >
            ×
          </button>
        </header>

        <nav class="http-tabs" role="tablist">
          <button
            v-for="tab in EDITOR_TABS"
            :key="tab"
            type="button"
            role="tab"
            class="http-tab"
            :class="{ active: activeTab === tab }"
            :aria-selected="activeTab === tab"
            @click="selectTab(tab)"
          >
            {{ t(`settings.models.customHttpProfile.tabs.${tab}`) }}
          </button>
        </nav>

        <div class="http-modal-body">
          <section v-show="activeTab === 'basic'" class="http-section">
            <label class="http-check">
              <input v-model="draft.imageEnabled" type="checkbox" />
              {{ t('settings.models.customHttpProfile.imageModality') }}
            </label>
            <p class="http-hint">
              {{ t('settings.models.customHttpProfile.basicHint') }}
            </p>
            <div class="http-grid-2">
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.authHeader') }}</span>
                <input v-model="draft.authHeader" spellcheck="false" autocomplete="off" />
              </label>
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.authScheme') }}</span>
                <input v-model="draft.authScheme" spellcheck="false" autocomplete="off" />
              </label>
            </div>
            <h4>{{ t('settings.models.customHttpProfile.responseTitle') }}</h4>
            <div class="http-grid-2">
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.responseSuccessPath') }}</span>
                <input
                  v-model="draft.successPath"
                  spellcheck="false"
                  :placeholder="t('settings.models.customHttpProfile.pathExample')"
                />
              </label>
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.responseSuccessValue') }}</span>
                <input
                  v-model="draft.successValueText"
                  spellcheck="false"
                  :placeholder="t('settings.models.customHttpProfile.successValuePlaceholder')"
                />
              </label>
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.responseErrorCodePath') }}</span>
                <input
                  v-model="draft.errorCodePath"
                  spellcheck="false"
                  :placeholder="t('settings.models.customHttpProfile.pathExample')"
                />
              </label>
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.responseErrorMessagePath') }}</span>
                <input
                  v-model="draft.errorMessagePath"
                  spellcheck="false"
                  :placeholder="t('settings.models.customHttpProfile.pathExample')"
                />
              </label>
            </div>
          </section>

          <section v-show="activeTab === 'submit' || activeTab === 'query'" class="http-section">
            <div class="http-grid-3">
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.method') }}</span>
                <select v-model="currentRequest.method">
                  <option value="POST">POST</option>
                  <option value="GET">GET</option>
                </select>
              </label>
              <label class="http-mini-field http-span-2">
                <span>{{ t('settings.models.customHttpProfile.path') }}</span>
                <input
                  v-model="currentRequest.path"
                  spellcheck="false"
                  :placeholder="t('settings.models.customHttpProfile.pathPlaceholder')"
                />
              </label>
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.encoding') }}</span>
                <select v-model="currentRequest.encoding">
                  <option value="json">
                    {{ t('settings.models.customHttpProfile.encodingJson') }}
                  </option>
                  <option value="form">
                    {{ t('settings.models.customHttpProfile.encodingForm') }}
                  </option>
                </select>
              </label>
            </div>

            <div v-if="activeTab === 'query'" class="http-grid-2">
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.taskIdPath') }}</span>
                <input
                  v-model="draft.taskIdPath"
                  spellcheck="false"
                  :placeholder="t('settings.models.customHttpProfile.pathExample')"
                />
              </label>
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.resultUrlsPath') }}</span>
                <input
                  v-model="draft.resultUrlsPath"
                  spellcheck="false"
                  :placeholder="t('settings.models.customHttpProfile.pathExample')"
                />
              </label>
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.pollIntervalMs') }}</span>
                <input
                  v-model="draft.pollIntervalMsText"
                  type="number"
                  min="1"
                  :placeholder="t('settings.models.customHttpProfile.pollIntervalPlaceholder')"
                />
              </label>
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.maxAttempts') }}</span>
                <input
                  v-model="draft.maxAttemptsText"
                  type="number"
                  min="1"
                  :placeholder="t('settings.models.customHttpProfile.maxAttemptsPlaceholder')"
                />
              </label>
            </div>

            <h4>{{ t('settings.models.customHttpProfile.fieldsTitle') }}</h4>
            <p v-if="!currentRequest.fields.length" class="http-hint">
              {{ t('settings.models.customHttpProfile.emptyFields') }}
            </p>
            <div v-else class="http-field-list">
              <div
                v-for="(field, idx) in currentRequest.fields"
                :key="field.key"
                class="http-field-card"
              >
                <div class="http-field-card-head">
                  <label class="http-mini-field http-field-name">
                    <span>{{ t('settings.models.customHttpProfile.fieldName') }}</span>
                    <input
                      v-model="field.name"
                      spellcheck="false"
                      :placeholder="t('settings.models.customHttpProfile.fieldNamePlaceholder')"
                    />
                  </label>
                  <button type="button" class="http-row-remove" @click="removeField(idx)">
                    {{ t('settings.models.customHttpProfile.removeField') }}
                  </button>
                </div>
                <div class="http-field-grid">
                  <label class="http-mini-field">
                    <span>{{ t('settings.models.customHttpProfile.fieldSource') }}</span>
                    <select v-model="field.from" @change="onFieldSourceChange(field)">
                      <option value="">
                        {{ t('settings.models.customHttpProfile.fieldSourceNone') }}
                      </option>
                      <option
                        v-for="source in CUSTOM_HTTP_FIELD_SOURCES"
                        :key="source"
                        :value="source"
                      >
                        {{ t(`settings.models.customHttpProfile.fieldSources.${source}`) }}
                      </option>
                    </select>
                  </label>
                  <label class="http-mini-field">
                    <span>{{ t('settings.models.customHttpProfile.fieldLiteral') }}</span>
                    <input
                      :value="field.literalText"
                      spellcheck="false"
                      @input="setFieldLiteral(field, ($event.target as HTMLInputElement).value)"
                    />
                  </label>
                  <label class="http-mini-field">
                    <span>{{ t('settings.models.customHttpProfile.fieldDefault') }}</span>
                    <input v-model="field.defaultText" spellcheck="false" />
                  </label>
                  <label class="http-mini-field">
                    <span>{{ t('settings.models.customHttpProfile.fieldEncode') }}</span>
                    <select v-model="field.encode">
                      <option value="">
                        {{ t('settings.models.customHttpProfile.fieldEncodeDefault') }}
                      </option>
                      <option value="plain">
                        {{ t('settings.models.customHttpProfile.fieldEncodePlain') }}
                      </option>
                      <option value="json">
                        {{ t('settings.models.customHttpProfile.fieldEncodeJson') }}
                      </option>
                    </select>
                  </label>
                  <label class="http-mini-field">
                    <span>{{ t('settings.models.customHttpProfile.fieldTransform') }}</span>
                    <select v-model="field.transform">
                      <option value="">
                        {{ t('settings.models.customHttpProfile.fieldTransformNone') }}
                      </option>
                      <option value="lowercase">
                        {{ t('settings.models.customHttpProfile.fieldTransformLower') }}
                      </option>
                      <option value="uppercase">
                        {{ t('settings.models.customHttpProfile.fieldTransformUpper') }}
                      </option>
                    </select>
                  </label>
                  <label class="http-mini-field">
                    <span>{{ t('settings.models.customHttpProfile.fieldOmitIfValues') }}</span>
                    <input v-model="field.omitIfValuesText" spellcheck="false" />
                  </label>
                </div>
                <div class="http-checks-row">
                  <label class="http-check">
                    <input v-model="field.omitIfEmpty" type="checkbox" />
                    {{ t('settings.models.customHttpProfile.fieldOmitIfEmpty') }}
                  </label>
                  <label class="http-check">
                    <input v-model="field.onlyHttpUrls" type="checkbox" />
                    {{ t('settings.models.customHttpProfile.fieldOnlyHttpUrls') }}
                  </label>
                </div>
              </div>
            </div>
            <button type="button" class="http-add-btn" @click="addField">
              {{ t('settings.models.customHttpProfile.addField') }}
            </button>
          </section>

          <section v-show="activeTab === 'models'" class="http-section">
            <p class="http-hint">
              {{ t('settings.models.customHttpProfile.modelsHint') }}
            </p>
            <p v-if="!draft.models.length" class="http-hint">
              {{ t('settings.models.customHttpProfile.emptyModels') }}
            </p>
            <div v-for="(model, idx) in draft.models" :key="model.key" class="http-model-card">
              <div class="http-model-head">
                <div class="http-grid-2 http-model-fields">
                  <label class="http-mini-field">
                    <span>{{ t('settings.models.customHttpProfile.modelId') }}</span>
                    <input
                      v-model="model.id"
                      spellcheck="false"
                      :placeholder="t('settings.models.customHttpProfile.modelIdPlaceholder')"
                    />
                  </label>
                  <label class="http-mini-field">
                    <span>{{ t('settings.models.customHttpProfile.modelName') }}</span>
                    <input v-model="model.name" spellcheck="false" />
                  </label>
                </div>
                <button type="button" class="http-row-remove" @click="removeModel(idx)">
                  {{ t('settings.models.customHttpProfile.removeField') }}
                </button>
              </div>
              <label class="http-mini-field">
                <span>{{ t('settings.models.customHttpProfile.modelCapabilities') }}</span>
                <textarea
                  v-model="model.capabilitiesJson"
                  class="http-model-caps"
                  rows="2"
                  spellcheck="false"
                  :placeholder="t('settings.models.customHttpProfile.capabilitiesPlaceholder')"
                ></textarea>
              </label>
            </div>
            <button type="button" class="http-add-btn" @click="addModel">
              {{ t('settings.models.customHttpProfile.addModel') }}
            </button>
          </section>

          <section v-show="activeTab === 'preview'" class="http-section">
            <p class="http-hint">
              {{ t('settings.models.customHttpProfile.previewHint') }}
            </p>
            <div class="http-preview-block">
              <div class="http-preview-row">
                <span class="http-preview-label">
                  {{ t('settings.models.customHttpProfile.previewBaseUrl') }}
                </span>
                <code>{{
                  previewBaseUrl || t('settings.models.customHttpProfile.previewMissingBaseUrl')
                }}</code>
              </div>
              <h4>{{ t('settings.models.customHttpProfile.previewSubmit') }}</h4>
              <div class="http-preview-row">
                <code>{{ preview.submit.method }} {{ preview.submit.url }}</code>
              </div>
              <div class="http-preview-row">
                <span class="http-preview-label">
                  {{ t('settings.models.customHttpProfile.previewHeaders') }}
                </span>
                <div class="http-preview-lines">
                  <code v-for="header in preview.submit.headers" :key="header.name">
                    {{ header.name }}: {{ header.value }}
                  </code>
                </div>
              </div>
              <div class="http-preview-row">
                <span class="http-preview-label">
                  {{ t('settings.models.customHttpProfile.previewBody') }}
                </span>
                <pre>{{ formatJson(preview.submit.fields) }}</pre>
              </div>
              <h4>{{ t('settings.models.customHttpProfile.previewQuery') }}</h4>
              <div class="http-preview-row">
                <code>{{ preview.query.method }} {{ preview.query.url }}</code>
              </div>
              <div class="http-preview-row">
                <span class="http-preview-label">
                  {{ t('settings.models.customHttpProfile.previewHeaders') }}
                </span>
                <div class="http-preview-lines">
                  <code v-for="header in preview.query.headers" :key="header.name">
                    {{ header.name }}: {{ header.value }}
                  </code>
                </div>
              </div>
              <div class="http-preview-row">
                <span class="http-preview-label">
                  {{ t('settings.models.customHttpProfile.previewBody') }}
                </span>
                <pre>{{ formatJson(preview.query.fields) }}</pre>
              </div>
            </div>
          </section>

          <section v-show="activeTab === 'json'" class="http-section">
            <p class="http-hint">
              {{ t('settings.models.customHttpProfile.jsonHint') }}
            </p>
            <textarea
              v-model="jsonText"
              class="http-json"
              rows="18"
              spellcheck="false"
              @input="onJsonInput"
            ></textarea>
            <p v-if="jsonError" class="http-error-text">{{ jsonError }}</p>
            <p v-else-if="jsonNotice" class="http-notice">{{ jsonNotice }}</p>
            <div class="http-json-actions">
              <button type="button" @click="applyJsonFromText">
                {{ t('settings.models.customHttpProfile.jsonApply') }}
              </button>
              <button type="button" @click="generateJsonFromDraft">
                {{ t('settings.models.customHttpProfile.jsonLoadCurrent') }}
              </button>
            </div>
          </section>
        </div>

        <div v-if="issues.length" class="http-issues">
          <p v-for="(issue, idx) in issues" :key="idx" class="http-error-text">
            {{ issueText(issue) }}
          </p>
        </div>

        <footer class="http-modal-foot">
          <button type="button" @click="emit('close')">
            {{ t('settings.models.customHttpProfile.cancel') }}
          </button>
          <button type="button" class="primary-btn" @click="handleSave">
            {{ t('settings.models.customHttpProfile.save') }}
          </button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { ModelProviderInstance } from '@shared/modelProvider'
import type {
  CustomHttpProfile,
  CustomHttpRequestSpec
} from '@shared/modelProviders/custom/httpProfile'
import {
  CUSTOM_HTTP_FIELD_SOURCES,
  buildCustomHttpProfileFromDraft,
  createCustomHttpProfileDraft,
  createEmptyCustomHttpFieldDraft,
  createEmptyCustomHttpModelDraft,
  customHttpDraftToPayload,
  customHttpProfileToJson,
  parseCustomHttpProfileJson,
  previewCustomHttpRequestFields,
  type CustomHttpDraftIssue,
  type CustomHttpFieldDraft,
  type CustomHttpProfileDraft
} from '@shared/modelProviders/custom/httpProfileForm'
import { useStudioI18n } from '../../composables/useStudioI18n'

const props = defineProps<{
  provider: ModelProviderInstance
}>()

const emit = defineEmits<{
  close: []
  save: [profile: CustomHttpProfile]
}>()

const { t } = useStudioI18n()

const EDITOR_TABS = ['basic', 'submit', 'query', 'models', 'preview', 'json'] as const
type EditorTab = (typeof EDITOR_TABS)[number]

const activeTab = ref<EditorTab>('basic')
const draft = reactive<CustomHttpProfileDraft>(
  createCustomHttpProfileDraft(props.provider.customHttp)
)
const issues = ref<CustomHttpDraftIssue[]>([])
const jsonText = ref(customHttpProfileToJson(customHttpDraftToPayload(draft)))
const jsonError = ref('')
const jsonNotice = ref('')
const jsonDirty = ref(false)

const currentRequest = computed(() => (activeTab.value === 'query' ? draft.query : draft.submit))

function addField(): void {
  currentRequest.value.fields.push(createEmptyCustomHttpFieldDraft())
}

function removeField(index: number): void {
  currentRequest.value.fields.splice(index, 1)
}

function onFieldSourceChange(field: CustomHttpFieldDraft): void {
  if (field.from) field.literalText = ''
}

function setFieldLiteral(field: CustomHttpFieldDraft, value: string): void {
  field.literalText = value
  if (value.trim()) field.from = ''
}

function addModel(): void {
  draft.models.push(createEmptyCustomHttpModelDraft())
}

function removeModel(index: number): void {
  draft.models.splice(index, 1)
}

function onJsonInput(): void {
  jsonDirty.value = true
  jsonError.value = ''
  jsonNotice.value = ''
}

function generateJsonFromDraft(): void {
  jsonText.value = customHttpProfileToJson(customHttpDraftToPayload(draft))
  jsonDirty.value = false
  jsonError.value = ''
  jsonNotice.value = ''
}

function applyJsonFromText(): boolean {
  const parsed = parseCustomHttpProfileJson(jsonText.value)
  if (!parsed.profile) {
    jsonError.value =
      parsed.error === 'invalidJson'
        ? t('settings.models.customHttpProfile.jsonInvalidJson', { detail: parsed.detail ?? '' })
        : t('settings.models.customHttpProfile.jsonInvalidProfile')
    jsonNotice.value = ''
    return false
  }
  Object.assign(draft, createCustomHttpProfileDraft(parsed.profile))
  jsonDirty.value = false
  jsonError.value = ''
  jsonNotice.value = t('settings.models.customHttpProfile.jsonApplied')
  issues.value = []
  return true
}

function selectTab(next: EditorTab): void {
  if (activeTab.value === 'json' && next !== 'json' && jsonDirty.value) {
    if (!applyJsonFromText()) return
  }
  if (next === 'json') {
    jsonText.value = customHttpProfileToJson(customHttpDraftToPayload(draft))
    jsonDirty.value = false
    jsonError.value = ''
    jsonNotice.value = ''
  }
  activeTab.value = next
}

function issueText(issue: CustomHttpDraftIssue): string {
  const params: Record<string, string | number> = { ...(issue.params ?? {}) }
  if (issue.section) {
    params.section = t(`settings.models.customHttpProfile.tabs.${issue.section}`)
  }
  return t(`settings.models.customHttpProfile.errors.${issue.code}`, params)
}

function handleSave(): void {
  issues.value = []
  if (activeTab.value === 'json' && jsonDirty.value) {
    if (!applyJsonFromText()) return
  }
  const result = buildCustomHttpProfileFromDraft(draft)
  issues.value = result.issues
  if (!result.profile || result.issues.length) return
  emit('save', result.profile)
}

const previewBaseUrl = computed(() => props.provider.baseUrl.trim().replace(/\/+$/, ''))

interface PreviewSection {
  method: string
  url: string
  headers: Array<{ name: string; value: string }>
  fields: Record<string, unknown>
}

function buildPreviewSection(
  spec: CustomHttpRequestSpec,
  headerName: string,
  scheme: string
): PreviewSection {
  const method = spec.method ?? 'POST'
  const path = spec.path.trim()
  const base = previewBaseUrl.value
  const url = path ? `${base}${path.startsWith('/') ? path : `/${path}`}` : base
  const encoding = spec.encoding ?? 'json'
  return {
    method,
    url,
    headers: [
      {
        name: 'Content-Type',
        value: encoding === 'form' ? 'application/x-www-form-urlencoded' : 'application/json'
      },
      { name: headerName, value: scheme ? `${scheme} ***` : '***' }
    ],
    fields: previewCustomHttpRequestFields(spec)
  }
}

const preview = computed(() => {
  const payload = customHttpDraftToPayload(draft)
  const image = payload.image ?? {
    submit: { path: '' },
    query: { path: '' },
    taskIdPath: '',
    resultUrlsPath: ''
  }
  const headerName = draft.authHeader.trim() || 'Authorization'
  const scheme = draft.authScheme.trim()
  return {
    submit: buildPreviewSection(image.submit, headerName, scheme),
    query: buildPreviewSection(image.query, headerName, scheme)
  }
})

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<style scoped>
.http-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.55);
}

.http-modal {
  display: flex;
  flex-direction: column;
  width: min(920px, 100%);
  max-height: 88vh;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--panel-inset);
  color: var(--text);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45);
}

.http-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
}

.http-modal-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.http-provider-name {
  color: var(--text-muted);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.http-close-btn {
  width: 28px;
  height: 28px;
  padding: 0;
  font-size: 18px;
  line-height: 1;
  background: transparent;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
}

.http-close-btn:hover {
  color: var(--text);
  background: var(--wash-06);
}

.http-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 8px 16px 0;
  border-bottom: 1px solid var(--border);
}

.http-tab {
  padding: 6px 10px;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: 6px 6px 0 0;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  font-size: 12px;
}

.http-tab:hover {
  color: var(--text);
  background: var(--wash-04);
}

.http-tab.active {
  color: var(--text);
  background: var(--wash-08);
  border-color: var(--wash-14);
}

.http-modal-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 14px 16px;
}

.http-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.http-section h4 {
  margin: 4px 0 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}

.http-hint {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
}

.http-grid-2,
.http-grid-3,
.http-field-grid {
  display: grid;
  gap: 8px;
}

.http-grid-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.http-grid-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.http-span-2 {
  grid-column: span 2;
}

.http-mini-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--text-muted);
  font-size: 11px;
  min-width: 0;
}

.http-mini-field input,
.http-mini-field select,
.http-mini-field textarea {
  width: 100%;
  min-width: 0;
  font-size: 12px;
}

.http-check {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}

.http-check input {
  width: auto;
}

.http-field-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.http-field-card,
.http-model-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--wash-04);
}

.http-field-card-head,
.http-model-head {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.http-field-name,
.http-model-fields {
  flex: 1;
  min-width: 0;
}

.http-field-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.http-checks-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.http-row-remove {
  flex-shrink: 0;
  color: var(--danger-muted);
  border-color: rgba(240, 120, 120, 0.35);
  font-size: 12px;
}

.http-add-btn {
  align-self: flex-start;
  font-size: 12px;
}

.http-model-caps,
.http-json {
  width: 100%;
  box-sizing: border-box;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.45;
  resize: vertical;
}

.http-json {
  min-height: 260px;
}

.http-json-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.http-preview-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--wash-04);
}

.http-preview-block h4 {
  margin-top: 4px;
}

.http-preview-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.http-preview-label {
  color: var(--text-muted);
  font-size: 11px;
}

.http-preview-lines {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.http-preview-block code,
.http-preview-block pre {
  margin: 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--bg-input);
  color: var(--text);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  white-space: pre-wrap;
  word-break: break-all;
}

.http-preview-block pre {
  overflow: auto;
  max-height: 180px;
}

.http-issues {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 120px;
  overflow: auto;
  padding: 8px 16px;
  border-top: 1px solid var(--border);
  background: var(--wash-04);
}

.http-error-text {
  margin: 0;
  color: var(--danger-muted);
  font-size: 12px;
  line-height: 1.5;
}

.http-notice {
  margin: 0;
  color: var(--success, #4bb543);
  font-size: 12px;
}

.http-modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 16px;
  border-top: 1px solid var(--border);
}

.primary-btn {
  background: var(--accent-25);
  border-color: var(--accent-45);
}

@media (max-width: 720px) {
  .http-grid-2,
  .http-grid-3,
  .http-field-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .http-span-2 {
    grid-column: auto;
  }
}
</style>
