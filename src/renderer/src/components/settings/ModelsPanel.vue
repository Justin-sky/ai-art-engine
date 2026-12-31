<template>
  <div class="models-panel">
    <p class="hint">
      {{ t('settings.models.unifiedHint') }}
    </p>

    <div class="toolbar">
      <label class="add-provider">
        <span>{{ t('settings.models.addProvider') }}</span>
        <select v-model="pendingProviderKind">
          <option v-for="p in providerKinds" :key="p.id" :value="p.id">
            {{ p.labelKey ? t(p.labelKey) : p.label }}
          </option>
        </select>
      </label>
      <button type="button" class="primary-btn" @click="addProvider">
        {{ t('settings.models.add') }}
      </button>
    </div>
    <p v-if="addFeedback" class="add-feedback">
      {{ addFeedback }}
    </p>
    <p class="meta credentials-hint">
      {{ credentialsHintText(pendingProviderKind) }}
      <a
        v-if="pendingProviderKind !== 'custom'"
        class="ext-link"
        :href="modelProviderCredentialsUrl(pendingProviderKind)"
        target="_blank"
        rel="noopener noreferrer"
      >
        {{ modelProviderCredentialsUrl(pendingProviderKind) }}
      </a>
    </p>

    <p v-if="providers.length === 0" class="empty">
      {{ t('settings.models.emptyProviders') }}
    </p>

    <div v-if="activeGlobalRoutes.length > 0" class="active-routes-bar">
      <span class="active-routes-label">{{ t('settings.models.activeRoutesTitle') }}</span>
      <div class="active-routes-list">
        <button
          v-for="route in activeGlobalRoutes"
          :key="route.modality"
          type="button"
          class="active-route-pill"
          @click="focusProviderRoute(route.providerId, route.modality)"
        >
          <span class="route-mod">{{ t(`settings.models.modality.${route.modality}`) }}</span>
          <span class="route-target">{{ route.providerLabel }} · {{ route.modelName }}</span>
        </button>
      </div>
    </div>

    <article
      v-for="(provider, providerIdx) in providers"
      :id="`provider-card-${provider.id}`"
      :key="provider.id"
      class="provider-card"
      :class="{ collapsed: isProviderCollapsed(provider.id) }"
    >
      <header class="provider-head">
        <button
          type="button"
          class="collapse-toggle"
          :aria-expanded="!isProviderCollapsed(provider.id)"
          :aria-label="
            isProviderCollapsed(provider.id)
              ? t('settings.models.expandProvider')
              : t('settings.models.collapseProvider')
          "
          :title="
            isProviderCollapsed(provider.id)
              ? t('settings.models.expandProvider')
              : t('settings.models.collapseProvider')
          "
          @click="toggleProviderCollapsed(provider.id)"
        >
          <span class="chevron" aria-hidden="true">▾</span>
          <strong>{{ provider.label }}</strong>
          <span class="badge">{{ provider.providerKind }}</span>
          <span
            class="badge"
            :class="canFetchCatalog(provider) ? 'badge-key-ok' : 'badge-key-warn'"
          >
            {{
              canFetchCatalog(provider)
                ? t('settings.models.keyConfigured')
                : t('settings.models.keyMissing')
            }}
          </span>
          <span class="badge badge-summary">
            {{ providerSelectedSummary(provider) }}
          </span>
        </button>
        <div class="head-actions">
          <button
            v-if="providers.length > 1"
            type="button"
            class="order-btn"
            :disabled="providerIdx === 0"
            :title="t('settings.models.moveUp')"
            @click.stop="moveProvider(providerIdx, -1)"
          >
            ↑
          </button>
          <button
            v-if="providers.length > 1"
            type="button"
            class="order-btn"
            :disabled="providerIdx === providers.length - 1"
            :title="t('settings.models.moveDown')"
            @click.stop="moveProvider(providerIdx, 1)"
          >
            ↓
          </button>
          <label class="check" @click.stop>
            <input v-model="provider.enabled" type="checkbox" />
            {{ t('settings.models.enabled') }}
          </label>
          <button type="button" class="danger" @click="removeProvider(provider.id)">
            {{ t('settings.models.remove') }}
          </button>
        </div>
      </header>

      <div v-show="!isProviderCollapsed(provider.id)" class="provider-body">
        <label>
          {{ t('settings.models.label') }}
          <input v-model="provider.label" />
        </label>
        <label v-if="isCustomProvider(provider)">
          {{ t('settings.models.customApiStyle') }}
          <select
            v-model="provider.apiStyle"
            class="api-style-select"
            @change="onConnectionChange(provider, true)"
          >
            <option v-for="style in CUSTOM_API_STYLES" :key="style" :value="style">
              {{ t(`settings.models.customApiStyleOptions.${style}`) }}
            </option>
          </select>
        </label>
        <p v-if="isCustomProvider(provider)" class="meta">
          {{ customApiStyleHintText(provider) }}
        </p>
        <div v-if="isHttpCustomProvider(provider)" class="http-profile-bar">
          <div class="http-profile-info">
            <strong>{{ t('settings.models.customHttpProfile.title') }}</strong>
            <span class="meta">{{ httpProfileSummaryText(provider) }}</span>
          </div>
          <button type="button" class="http-profile-edit-btn" @click="openHttpEditor(provider)">
            {{ t('settings.models.customHttpProfile.edit') }}
          </button>
        </div>
        <label>
          {{ t('settings.models.baseUrl') }}
          <input
            v-model="provider.baseUrl"
            :placeholder="
              isCustomProvider(provider) ? t('settings.models.customBaseUrlPlaceholder') : undefined
            "
            spellcheck="false"
            @change="onConnectionChange(provider)"
          />
        </label>
        <label v-if="provider.providerKind === 'comfyui'">
          {{ t('settings.models.nativeBaseUrl') }}
          <input
            v-model="provider.nativeBaseUrl"
            :placeholder="t('settings.models.nativeBaseUrlPlaceholder')"
            spellcheck="false"
          />
        </label>
        <p v-if="provider.providerKind === 'comfyui'" class="meta">
          {{ t('settings.models.nativeBaseUrlHint') }}
        </p>
        <label>
          API Key
          <div class="secret-field">
            <input
              v-model="provider.apiKey"
              :type="revealedKeys[provider.id] ? 'text' : 'password'"
              autocomplete="off"
              spellcheck="false"
              @change="onConnectionChange(provider)"
            />
            <button
              type="button"
              class="reveal-btn"
              :aria-label="
                revealedKeys[provider.id]
                  ? t('settings.models.hideApiKey')
                  : t('settings.models.showApiKey')
              "
              :title="
                revealedKeys[provider.id]
                  ? t('settings.models.hideApiKey')
                  : t('settings.models.showApiKey')
              "
              @click="toggleKeyReveal(provider.id)"
            >
              <svg
                v-if="!revealedKeys[provider.id]"
                viewBox="0 0 24 24"
                width="16"
                height="16"
                aria-hidden="true"
              >
                <path
                  fill="currentColor"
                  d="M12 5c-5 0-9.27 3.11-11 7 1.73 3.89 6 7 11 7s9.27-3.11 11-7c-1.73-3.89-6-7-11-7zm0 12a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-8a3 3 0 1 0 .001 6.001A3 3 0 0 0 12 9z"
                />
              </svg>
              <svg v-else viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M2.1 3.51 3.5 2.1l18.4 18.4-1.41 1.41-3.17-3.17A12.3 12.3 0 0 1 12 19c-5 0-9.27-3.11-11-7a13.4 13.4 0 0 1 4.68-5.41L2.1 3.51zM12 7a5 5 0 0 1 4.9 4.03l-1.56-1.56A3 3 0 0 0 12 9c-.4 0-.78.08-1.13.23L9.3 7.66A4.9 4.9 0 0 1 12 7zm9.9 4.49A13.4 13.4 0 0 0 17.4 7.4l-1.5 1.5c.9.7 1.67 1.55 2.27 2.51-.9 1.72-2.4 3.2-4.3 4.2l1.55 1.55c2.2-1.2 4.02-3.05 5.18-5.27a.75.75 0 0 0 0-.4z"
                />
              </svg>
            </button>
          </div>
        </label>
        <p class="meta credentials-hint">
          {{ credentialsHintText(provider.providerKind) }}
          <a
            v-if="!isCustomProvider(provider)"
            class="ext-link"
            :href="modelProviderCredentialsUrl(provider.providerKind)"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ modelProviderCredentialsUrl(provider.providerKind) }}
          </a>
        </p>

        <div class="modality-tabs" role="tablist">
          <button
            v-for="mod in settingsModalitiesFor(provider)"
            :key="mod"
            type="button"
            role="tab"
            class="mod-tab"
            :class="{ active: currentModality(provider) === mod }"
            :aria-selected="currentModality(provider) === mod"
            @click="selectModalityTab(provider, mod)"
          >
            {{ modalityTabLabel(provider, mod) }}
            <span v-if="modalityConfig(provider, mod).selectedModelIds.length" class="mod-count">
              {{ modalityConfig(provider, mod).selectedModelIds.length }}
            </span>
          </button>
        </div>

        <p class="meta">
          {{ modalityHintText(provider) }}
        </p>
        <!--
          停用状态下这里仍能拉取/勾选，但运行时选择器会跳过停用的提供商：
          不说明的话，用户在节点里只会看到一个空下拉，以为功能坏了。
        -->
        <p v-if="!provider.enabled" class="meta disabled-notice">
          {{ t('settings.models.providerDisabledNotice') }}
        </p>
        <p
          v-if="provider.providerKind === 'volcengine-ark' && isArkVoiceModality(provider)"
          class="meta credentials-hint"
        >
          {{ t('settings.models.arkVoiceCredentialsHint') }}
          <a
            class="ext-link"
            :href="VOLCENGINE_OPENSPEECH_CREDENTIALS_URL"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ VOLCENGINE_OPENSPEECH_CREDENTIALS_URL }}
          </a>
        </p>

        <div v-if="!isArkVoiceModality(provider)" class="catalog-toolbar">
          <button
            type="button"
            :disabled="
              loadingKey === catalogKey(provider.id, currentModality(provider)) ||
              !canFetchCatalog(provider)
            "
            @click="refreshModels(provider, currentModality(provider))"
          >
            {{
              loadingKey === catalogKey(provider.id, currentModality(provider))
                ? t('settings.models.testingConnection')
                : t('settings.models.fetchModels')
            }}
          </button>
          <span
            v-if="catalogErrors[catalogKey(provider.id, currentModality(provider))]"
            class="err"
          >
            {{ catalogErrors[catalogKey(provider.id, currentModality(provider))] }}
          </span>
          <span
            v-else-if="(catalogs[catalogKey(provider.id, currentModality(provider))] ?? []).length"
            class="meta"
          >
            {{
              t('settings.models.catalogCount', {
                n: (catalogs[catalogKey(provider.id, currentModality(provider))] ?? []).length
              })
            }}
          </span>
        </div>

        <div class="manual-add">
          <input
            v-model="manualModelIds[catalogKey(provider.id, currentModality(provider))]"
            type="text"
            spellcheck="false"
            :placeholder="
              isArkVoiceModality(provider)
                ? t('settings.models.manualSpeakerPlaceholder')
                : t('settings.models.manualModelPlaceholder')
            "
            @keydown.enter.prevent="addManualModel(provider, currentModality(provider))"
          />
          <button type="button" @click="addManualModel(provider, currentModality(provider))">
            {{
              isArkVoiceModality(provider)
                ? t('settings.models.manualSpeakerAdd')
                : t('settings.models.manualModelAdd')
            }}
          </button>
        </div>

        <p
          v-if="
            !isArkVoiceModality(provider) &&
            catalogs[catalogKey(provider.id, currentModality(provider))] &&
            !catalogSize(provider) &&
            !catalogErrors[catalogKey(provider.id, currentModality(provider))]
          "
          class="meta empty-catalog"
        >
          {{ t('settings.models.emptyCatalog') }}
        </p>

        <p
          v-else-if="
            isArkVoiceModality(provider) &&
            !modalityConfig(provider, 'audio').selectedModelIds.length
          "
          class="meta empty-catalog"
        >
          {{ t('settings.models.emptySpeakers') }}
        </p>

        <!-- 用未筛选数量决定是否展示，避免筛选无匹配时连筛选框一起消失 -->
        <div v-if="catalogSize(provider) > 0" class="model-list-wrap">
          <div class="list-actions">
            <button
              v-if="!isArkVoiceModality(provider)"
              type="button"
              @click="selectAll(provider, currentModality(provider))"
            >
              {{ t('settings.models.selectAll') }}
            </button>
            <button type="button" @click="clearSelection(provider, currentModality(provider))">
              {{ t('settings.models.clearSelection') }}
            </button>
            <button
              type="button"
              :class="{
                'primary-btn':
                  onlySelectedFilter[catalogKey(provider.id, currentModality(provider))]
              }"
              @click="toggleOnlySelectedFilter(provider.id, currentModality(provider))"
            >
              {{
                t('settings.models.onlySelectedFilter', {
                  n: modalityConfig(provider, currentModality(provider)).selectedModelIds.length
                })
              }}
            </button>
            <input
              v-model="filters[catalogKey(provider.id, currentModality(provider))]"
              class="filter"
              type="search"
              autocomplete="off"
              :placeholder="
                isArkVoiceModality(provider)
                  ? t('settings.models.filterSpeakerPlaceholder')
                  : t('settings.models.filterPlaceholder')
              "
            />
            <button
              v-if="(filters[catalogKey(provider.id, currentModality(provider))] ?? '').trim()"
              type="button"
              @click="filters[catalogKey(provider.id, currentModality(provider))] = ''"
            >
              {{ t('settings.models.clearFilter') }}
            </button>
          </div>
          <p v-if="!modalityCatalog(provider).length" class="meta empty-catalog">
            {{ t('settings.models.filterNoMatch') }}
          </p>
          <ul v-else class="model-list">
            <li v-for="model in modalityCatalog(provider)" :key="model.id || model.name">
              <label class="check model-row">
                <input
                  type="checkbox"
                  :checked="
                    modalityConfig(provider, currentModality(provider)).selectedModelIds.includes(
                      model.id
                    )
                  "
                  @change="
                    toggleModel(
                      provider,
                      currentModality(provider),
                      model.id,
                      ($event.target as HTMLInputElement).checked
                    )
                  "
                />
                <span class="model-text">
                  <span class="model-name">{{ model.name }}</span>
                  <span class="model-id">{{ model.id }}</span>
                  <span v-if="capabilitySummary(model)" class="model-caps">{{
                    capabilitySummary(model)
                  }}</span>
                </span>
              </label>
            </li>
          </ul>
        </div>

        <label v-if="modalityConfig(provider, currentModality(provider)).selectedModelIds.length">
          {{
            isArkVoiceModality(provider)
              ? t('settings.models.defaultSpeaker')
              : t('settings.models.defaultModel')
          }}
          <select
            :value="modalityConfig(provider, currentModality(provider)).defaultModelId"
            @change="
              setDefaultModel(
                provider,
                currentModality(provider),
                ($event.target as HTMLSelectElement).value
              )
            "
          >
            <option
              v-for="id in modalityConfig(provider, currentModality(provider)).selectedModelIds"
              :key="id"
              :value="id"
            >
              {{ defaultModelDisplayName(provider, id) }}
            </option>
          </select>
        </label>
        <p
          v-if="modalityConfig(provider, currentModality(provider)).selectedModelIds.length"
          class="meta"
        >
          {{
            t(
              isArkVoiceModality(provider)
                ? 'settings.models.selectedSpeakerCount'
                : 'settings.models.selectedCount',
              {
                n: modalityConfig(provider, currentModality(provider)).selectedModelIds.length
              }
            )
          }}
        </p>
      </div>
    </article>

    <CustomHttpProfileEditor
      v-if="editingHttpProvider"
      :provider="editingHttpProvider"
      @close="closeHttpEditor"
      @save="saveHttpProfile"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { AppSettings } from '@shared/domain'
import {
  CUSTOM_API_STYLES,
  MODEL_MODALITIES,
  MODEL_PROVIDER_KINDS,
  VOLCENGINE_OPENSPEECH_CREDENTIALS_URL,
  catalogEntryFromModel,
  createProviderInstance,
  allowsEmptyApiKey,
  isCustomProvider,
  isLocalOpenAiProvider,
  modalityConfig,
  modelProviderCredentialsUrl,
  pickActiveProvider,
  resolveCustomApiStyle,
  syncModalityCatalogEntries,
  withSavedTextContext,
  type CatalogModel,
  type ModelModality,
  type ModelProviderInstance,
  type ModelProviderKindMeta,
  type ModelProviderKind
} from '@shared/modelProvider'
import { settingsModalitiesFor } from '@shared/modelProviders/settingsModalities'
import { customProviderModalityHintGroup } from '@shared/modelProviders/custom/modelCapabilities'
import {
  normalizeCustomHttpProfile,
  type CustomHttpProfile
} from '@shared/modelProviders/custom/httpProfile'
import { summarizeCustomHttpProfile } from '@shared/modelProviders/custom/httpProfileForm'
import {
  getStaticCatalogForProvider,
  resolveStaticCapabilitiesForProvider
} from '@shared/modelProviders/staticCatalogRegistry'
import { useStudioI18n } from '../../composables/useStudioI18n'
import { clearImageGenerateCapabilitiesCache } from '../../features/graph/model/imageGenerateCapabilities'
import { clearVideoGenerateCapabilitiesCache } from '../../features/graph/model/videoGenerateCapabilities'
import { createModelMatcher, usesGeminiImages } from './modelCatalogFilter'
import CustomHttpProfileEditor from './CustomHttpProfileEditor.vue'

const props = defineProps<{
  models: AppSettings['models']
}>()

const { t, te } = useStudioI18n()

/**
 * 各提供商可用的模态页签。
 * OpenRouter 多一个「决策」页签：decisions 是独立输出模态（Decisions API，非 /chat/completions），
 * 目录走 /models?output_modalities=decisions，与文本模型互不重叠。
 * 其余 provider 的 decisions 一律不开放：它们没有 Decisions API，拉取只会拿到错目录。
 */

function modalityTabLabel(provider: ModelProviderInstance, mod: ModelModality): string {
  if (
    mod === 'audio' &&
    (provider.providerKind === 'volcengine-ark' || provider.providerKind === 'minimax')
  ) {
    return t('settings.models.modality.audio')
  }
  return t(`settings.models.modality.${mod}`)
}

function isArkVoiceModality(provider: ModelProviderInstance): boolean {
  return provider.providerKind === 'volcengine-ark' && currentModality(provider) === 'audio'
}

/** 方舟声音：把已勾选手填 speaker 同步进本地列表，便于展示 */
function ensureArkVoiceCatalog(provider: ModelProviderInstance): void {
  if (!isArkVoiceModality(provider)) return
  const key = catalogKey(provider.id, 'audio')
  const sel = modalityConfig(provider, 'audio')
  const list = catalogs[key] ?? (catalogs[key] = [])
  const seen = new Set(list.map((m) => m.id))
  for (const id of sel.selectedModelIds) {
    if (!seen.has(id)) {
      list.push({ id, name: id, modality: 'audio' })
      seen.add(id)
    }
  }
}

function sortCatalogWithSelectedFirst(
  list: CatalogModel[],
  selectedModelIds: readonly string[]
): CatalogModel[] {
  if (!selectedModelIds.length || !list.length) return list
  const selectedSet = new Set(selectedModelIds)
  const selected: CatalogModel[] = []
  const unselected: CatalogModel[] = []
  for (const item of list) {
    if (selectedSet.has(item.id)) selected.push(item)
    else unselected.push(item)
  }
  return [...selected, ...unselected]
}

/** 初始化提供商当前模态的预置模型列表（内置最新目录 + 已保存目录/勾选） */
function ensureProviderCatalog(
  provider: ModelProviderInstance,
  targetModality?: ModelModality
): void {
  if (isArkVoiceModality(provider) && (!targetModality || targetModality === 'audio')) {
    ensureArkVoiceCatalog(provider)
    return
  }
  const mod = targetModality ?? currentModality(provider)
  const key = catalogKey(provider.id, mod)
  if (catalogs[key] !== undefined) return
  const staticList = getStaticCatalogForProvider(provider.providerKind, mod, provider)
  const sel = modalityConfig(provider, mod)
  const next = staticList.map((model) => withSavedTextContext(model, sel.catalog?.[model.id]))
  const seen = new Set(next.map((m) => m.id))
  if (sel.catalog) {
    for (const [id, entry] of Object.entries(sel.catalog)) {
      if (!seen.has(id)) {
        next.push({
          id,
          name: entry.name || id,
          modality: mod,
          ...(entry.capabilities ? { capabilities: entry.capabilities } : {})
        })
        seen.add(id)
      }
    }
  }
  for (const id of sel.selectedModelIds) {
    if (!seen.has(id)) {
      const saved = sel.catalog?.[id]
      next.push({
        id,
        name: saved?.name || id,
        modality: mod,
        ...(saved?.capabilities ? { capabilities: saved.capabilities } : {})
      })
      seen.add(id)
    }
  }
  if (next.length > 0) {
    catalogs[key] = sortCatalogWithSelectedFirst(next, sel.selectedModelIds)
  }
}

/** 新建提供商时为其可用模态自动预勾选 1~2 个主力旗舰模型并写入能力快照，填好 Key 即开箱可用 */
function seedDefaultModelsForNewProvider(provider: ModelProviderInstance): void {
  for (const mod of settingsModalitiesFor(provider)) {
    if (provider.providerKind === 'volcengine-ark' && mod === 'audio') continue
    const staticList = getStaticCatalogForProvider(provider.providerKind, mod, provider)
    if (!staticList.length) continue
    ensureProviderCatalog(provider, mod)
    const sel = modalityConfig(provider, mod)
    if (sel.selectedModelIds.length > 0) continue
    const preferredCount = provider.providerKind === 'openai' && mod === 'text' ? 2 : 1
    const picks = staticList.slice(0, preferredCount).map((m) => m.id)
    sel.selectedModelIds = picks
    sel.defaultModelId = picks[0] ?? ''
    syncModalityCatalogEntries(sel, staticList)
  }
}

/** 卡片标题栏展示各模态已选模型数量摘要 */
function providerSelectedSummary(provider: ModelProviderInstance): string {
  const parts: string[] = []
  for (const mod of settingsModalitiesFor(provider)) {
    const count = modalityConfig(provider, mod).selectedModelIds.length
    if (count > 0) {
      parts.push(`${modalityTabLabel(provider, mod)} ${count}`)
    }
  }
  return parts.length > 0 ? parts.join(' · ') : t('settings.models.noModelsSelected')
}

function modalityCatalog(provider: ModelProviderInstance): CatalogModel[] {
  ensureProviderCatalog(provider)
  return filteredCatalog(provider, currentModality(provider))
}

/** 未筛选的目录数量（用于显示列表容器，避免筛选无匹配时整块消失） */
function catalogSize(provider: ModelProviderInstance): number {
  ensureProviderCatalog(provider)
  const key = catalogKey(provider.id, currentModality(provider))
  return (catalogs[key] ?? []).length
}

const providerKinds = ref<readonly ModelProviderKindMeta[]>(MODEL_PROVIDER_KINDS)

onMounted(async () => {
  try {
    const kinds = await window.studio.listProviderKinds()
    if (kinds.length > 0) providerKinds.value = kinds
  } catch {
    /* 预加载未就绪时沿用 shared 目录 */
  }
})
const pendingProviderKind = ref<ModelProviderKind>('openrouter')
const loadingKey = ref<string | null>(null)
const catalogs = reactive<Record<string, CatalogModel[]>>({})
const catalogErrors = reactive<Record<string, string>>({})
const filters = reactive<Record<string, string>>({})
const onlySelectedFilter = reactive<Record<string, boolean>>({})
const manualModelIds = reactive<Record<string, string>>({})
const revealedKeys = reactive<Record<string, boolean>>({})
const activeModality = reactive<Record<string, ModelModality>>({})
/** true = 折叠；缺省为折叠；显式 false 为展开 */
const collapsedProviders = reactive<Record<string, boolean>>({})
/** 同一页签并发/过期响应序号，避免第二次空结果盖住第一次成功列表 */
const refreshSeqByKey = reactive<Record<string, number>>({})
/** 已触发过自动远端拉取的 key，避免重复请求 */
const autoRefreshedKeys = reactive<Record<string, boolean>>({})

const providers = computed(() => props.models.providers)

const activeGlobalRoutes = computed(() => {
  const routes: Array<{
    modality: ModelModality
    providerId: string
    providerLabel: string
    modelId: string
    modelName: string
  }> = []
  for (const mod of MODEL_MODALITIES) {
    const picked = pickActiveProvider(providers.value, mod)
    if (!picked) continue
    const { provider, modelId } = picked
    if (!modelId) continue
    const cfg = modalityConfig(provider, mod)
    const modelName = cfg.catalog?.[modelId]?.name?.trim() || modelId
    routes.push({
      modality: mod,
      providerId: provider.id,
      providerLabel: provider.label,
      modelId,
      modelName
    })
  }
  return routes
})

function focusProviderRoute(providerId: string, modality: ModelModality): void {
  collapsedProviders[providerId] = false
  const provider = props.models.providers.find((p) => p.id === providerId)
  if (provider) {
    activeModality[providerId] = modality
    ensureProviderCatalog(provider, modality)
    maybeAutoRefreshModels(provider, modality)
  }
  scrollToProviderCard(providerId)
}

function toggleOnlySelectedFilter(providerId: string, modality: ModelModality): void {
  const key = catalogKey(providerId, modality)
  onlySelectedFilter[key] = !onlySelectedFilter[key]
}

function moveProvider(index: number, delta: -1 | 1): void {
  const target = index + delta
  const list = props.models.providers
  if (target < 0 || target >= list.length) return
  const [item] = list.splice(index, 1)
  if (item) list.splice(target, 0, item)
}

function isProviderCollapsed(providerId: string): boolean {
  return collapsedProviders[providerId] !== false
}

function onConnectionChange(provider: ModelProviderInstance, styleChanged = false): void {
  const mod = currentModality(provider)
  if (styleChanged || usesGeminiImages(provider)) {
    // 在其他页签改密钥或地址时，旧连接的图片请求不能覆盖新目录。
    const key = catalogKey(provider.id, 'image')
    delete autoRefreshedKeys[key]
    delete catalogErrors[key]
    refreshSeqByKey[key] = (refreshSeqByKey[key] ?? 0) + 1
    if (loadingKey.value === key) loadingKey.value = null
    // 切换协议时先恢复已勾选项，即使新端点返回空列表也能显示。
    if (styleChanged) {
      delete catalogs[key]
      if (mod === 'image') ensureProviderCatalog(provider, mod)
    }
  }
  if (!styleChanged || (mod === 'image' && usesGeminiImages(provider))) {
    maybeAutoRefreshModels(provider, mod, true)
  }
}

function maybeAutoRefreshModels(
  provider: ModelProviderInstance,
  modality: ModelModality,
  force = false
): void {
  if (isArkVoiceModality(provider)) return
  if (!canFetchCatalog(provider)) return
  const key = catalogKey(provider.id, modality)
  if (!force && autoRefreshedKeys[key]) return
  if (loadingKey.value === key) return
  autoRefreshedKeys[key] = true
  void refreshModels(provider, modality)
}

function toggleProviderCollapsed(providerId: string): void {
  const nextCollapsed = !isProviderCollapsed(providerId)
  collapsedProviders[providerId] = nextCollapsed
  if (!nextCollapsed) {
    const provider = props.models.providers.find((p) => p.id === providerId)
    if (provider) {
      ensureProviderCatalog(provider)
      maybeAutoRefreshModels(provider, currentModality(provider))
    }
  }
}

function selectModalityTab(provider: ModelProviderInstance, mod: ModelModality): void {
  activeModality[provider.id] = mod
  ensureProviderCatalog(provider)
  maybeAutoRefreshModels(provider, mod)
}

function catalogKey(providerId: string, modality: ModelModality): string {
  return `${providerId}:${modality}`
}

function currentModality(provider: ModelProviderInstance): ModelModality {
  const allowed = settingsModalitiesFor(provider)
  const mod = activeModality[provider.id] ?? allowed[0] ?? 'text'
  return allowed.includes(mod) ? mod : (allowed[0] ?? 'text')
}

/** 默认生成模型下拉：优先展示目录快照里的 name（如 DeepSeek V4.1 Flash），否则回退 id */
function defaultModelDisplayName(provider: ModelProviderInstance, modelId: string): string {
  const cfg = modalityConfig(provider, currentModality(provider))
  return cfg.catalog?.[modelId]?.name?.trim() || modelId
}

function credentialsHintText(kind: ModelProviderKind): string {
  const key = `settings.models.credentialsHint.${kind}`
  if (te(key)) return t(key)
  return t('settings.models.credentialsHint.openrouter')
}

function customApiStyleHintText(provider: ModelProviderInstance): string {
  const style = resolveCustomApiStyle(provider)
  if (style === 'http') return t('settings.models.customHttpStyleHint')
  return t('settings.models.customApiStyleHint', {
    style: t(`settings.models.customApiStyleOptions.${style}`)
  })
}

function isHttpCustomProvider(provider: ModelProviderInstance): boolean {
  return isCustomProvider(provider) && resolveCustomApiStyle(provider) === 'http'
}

const editingHttpProviderId = ref<string | null>(null)

const editingHttpProvider = computed(() => {
  const id = editingHttpProviderId.value
  if (!id) return null
  return props.models.providers.find((p) => p.id === id) ?? null
})

function openHttpEditor(provider: ModelProviderInstance): void {
  editingHttpProviderId.value = provider.id
}

function closeHttpEditor(): void {
  editingHttpProviderId.value = null
}

function httpProfileSummaryText(provider: ModelProviderInstance): string {
  const summary = summarizeCustomHttpProfile(provider.customHttp)
  if (!summary.configured) return t('settings.models.customHttpProfile.summaryUnconfigured')
  return t('settings.models.customHttpProfile.summaryLine', {
    submit: `${summary.submitMethod} ${summary.submitPath || '-'}`,
    query: `${summary.queryMethod} ${summary.queryPath || '-'}`,
    n: summary.modelCount
  })
}

function reconcileHttpModels(provider: ModelProviderInstance, profile: CustomHttpProfile): void {
  const modality: ModelModality = 'image'
  const key = catalogKey(provider.id, modality)
  delete catalogs[key]
  delete catalogErrors[key]

  const sel = modalityConfig(provider, modality)
  const allowed = new Set((profile.models ?? []).map((model) => model.id))
  sel.selectedModelIds = sel.selectedModelIds.filter((id) => allowed.has(id))
  const existingCatalog = { ...(sel.catalog ?? {}) }
  for (const id of Object.keys(existingCatalog)) {
    if (!allowed.has(id)) delete existingCatalog[id]
  }
  sel.catalog = Object.keys(existingCatalog).length ? existingCatalog : undefined
  if (sel.defaultModelId && !sel.selectedModelIds.includes(sel.defaultModelId)) {
    sel.defaultModelId = sel.selectedModelIds[0] ?? ''
  }

  ensureProviderCatalog(provider, modality)
  const staticModels = getStaticCatalogForProvider(provider.providerKind, modality, provider)
  const modelById = new Map(staticModels.map((model) => [model.id, model]))
  const catalog = { ...(sel.catalog ?? {}) }
  for (const id of sel.selectedModelIds) {
    const model = modelById.get(id)
    if (model) catalog[id] = catalogEntryFromModel(model)
  }
  sel.catalog = Object.keys(catalog).length ? catalog : undefined
  delete autoRefreshedKeys[key]
  clearImageGenerateCapabilitiesCache()
  clearVideoGenerateCapabilitiesCache()
}

function saveHttpProfile(profile: CustomHttpProfile): void {
  const provider = editingHttpProvider.value
  if (!provider) {
    editingHttpProviderId.value = null
    return
  }
  provider.customHttp = profile
  reconcileHttpModels(provider, profile)
  editingHttpProviderId.value = null
}

function resolveProviderModalityHintGroup(provider: ModelProviderInstance): string | null {
  if (isCustomProvider(provider)) return customProviderModalityHintGroup(provider)
  if (provider.providerKind === 'moonshot') return 'moonshotModalityHint'
  if (provider.providerKind === 'google') return 'googleModalityHint'
  if (provider.providerKind === 'xai') return 'xaiModalityHint'
  if (isLocalOpenAiProvider(provider)) return 'localModalityHint'
  if (provider.providerKind === 'zhipu') return 'zhipuModalityHint'
  if (provider.providerKind === 'deepseek') return 'deepseekModalityHint'
  if (provider.providerKind === 'anthropic') return 'anthropicModalityHint'
  if (provider.providerKind === 'openai') return 'openaiModalityHint'
  if (provider.providerKind === 'openrouter') return 'openrouterModalityHint'
  if (provider.providerKind === 'elevenlabs') return 'elevenLabsModalityHint'
  if (provider.providerKind === 'volcengine-ark') return 'arkModalityHint'
  if (provider.providerKind === 'kling') return 'klingModalityHint'
  if (provider.providerKind === 'minimax') return 'minimaxModalityHint'
  if (provider.providerKind === 'dashscope') return 'dashscopeModalityHint'
  if (provider.providerKind === 'modelscope') return 'modelscopeModalityHint'
  if (provider.providerKind === 'comfyui') return 'comfyuiModalityHint'
  if (provider.providerKind === 'tela') return 'telaModalityHint'
  if (provider.providerKind === 'magicrouter') return 'magicrouterModalityHint'
  if (provider.providerKind === 'loopling') return 'looplingModalityHint'
  if (provider.providerKind === 'atlascloud') return 'atlascloudModalityHint'
  if (provider.providerKind === 'martllm') return 'martllmModalityHint'
  if (provider.providerKind === 'haryai') return 'haryaiModalityHint'
  if (provider.providerKind === 'aiapi-network') return 'aiapiNetworkModalityHint'
  if (provider.providerKind === 'typesafe') return 'typesafeModalityHint'
  if (provider.providerKind === 'worldlabs') return 'worldlabsModalityHint'
  return null
}

function modalityHintText(provider: ModelProviderInstance): string {
  const mod = currentModality(provider)
  if (mod === 'image' && isCustomProvider(provider) && usesGeminiImages(provider)) {
    return t('settings.models.customGeminiImageHint')
  }
  const group = resolveProviderModalityHintGroup(provider)
  if (group) {
    const specificKey = `settings.models.${group}.${mod}`
    if (te(specificKey)) return t(specificKey)
  }
  const fallbackKey = `settings.models.modalityHint.${mod}`
  return te(fallbackKey) ? t(fallbackKey) : ''
}

function canFetchCatalog(provider: ModelProviderInstance): boolean {
  return Boolean(provider.apiKey.trim()) || allowsEmptyApiKey(provider)
}

function toggleKeyReveal(providerId: string): void {
  revealedKeys[providerId] = !revealedKeys[providerId]
}

/** 添加后的成功反馈（短暂显示后自动消失） */
const addFeedback = ref('')
let addFeedbackTimer: ReturnType<typeof setTimeout> | null = null

function showAddFeedback(label: string): void {
  addFeedback.value = t('settings.models.addedProvider', { label })
  if (addFeedbackTimer) clearTimeout(addFeedbackTimer)
  addFeedbackTimer = setTimeout(() => {
    addFeedback.value = ''
    addFeedbackTimer = null
  }, 4000)
}

/** 滚动到新卡片，确保用户看到刚添加的提供商（默认已展开） */
function scrollToProviderCard(providerId: string): void {
  void nextTick(() => {
    document.getElementById(`provider-card-${providerId}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest'
    })
  })
}

function addProvider(): void {
  const provider = createProviderInstance(pendingProviderKind.value)
  const kindMeta = providerKinds.value.find((p) => p.id === pendingProviderKind.value)
  if (kindMeta?.labelKey) {
    provider.label = t(kindMeta.labelKey)
  }
  // eslint-disable-next-line vue/no-mutating-props
  props.models.providers.push(provider)
  const initialModality = settingsModalitiesFor(provider)[0] ?? 'text'
  activeModality[provider.id] = initialModality
  collapsedProviders[provider.id] = false
  seedDefaultModelsForNewProvider(provider)
  ensureProviderCatalog(provider)
  maybeAutoRefreshModels(provider, initialModality)
  showAddFeedback(provider.label)
  scrollToProviderCard(provider.id)
}

onBeforeUnmount(() => {
  if (addFeedbackTimer) {
    clearTimeout(addFeedbackTimer)
    addFeedbackTimer = null
  }
})

function removeProvider(id: string): void {
  const idx = props.models.providers.findIndex((p) => p.id === id)
  // eslint-disable-next-line vue/no-mutating-props
  if (idx >= 0) props.models.providers.splice(idx, 1)
  delete collapsedProviders[id]
  delete activeModality[id]
  delete revealedKeys[id]
  for (const mod of MODEL_MODALITIES) {
    const key = catalogKey(id, mod)
    delete catalogs[key]
    delete catalogErrors[key]
    delete filters[key]
    delete onlySelectedFilter[key]
    delete manualModelIds[key]
    delete autoRefreshedKeys[key]
  }
}

async function refreshModels(
  provider: ModelProviderInstance,
  modality: ModelModality
): Promise<void> {
  const providerId = provider.id
  const key = catalogKey(providerId, modality)
  const geminiImages = modality === 'image' && usesGeminiImages(provider)
  const seq = (refreshSeqByKey[key] = (refreshSeqByKey[key] ?? 0) + 1)
  loadingKey.value = key
  catalogErrors[key] = ''
  const previous = catalogs[key] ? [...catalogs[key]] : []
  try {
    if (typeof window.studio?.listModels !== 'function') {
      throw new Error(t('settings.models.preloadListModelsUnavailable'))
    }
    // await 期间设置自动保存可能替换 providers，结束后按 id 取最新引用
    const latestBefore = props.models.providers.find((p) => p.id === providerId) ?? provider
    const listRaw = await window.studio.listModels({
      modality,
      providerInstanceId: providerId,
      apiKey: latestBefore.apiKey,
      baseUrl: latestBefore.baseUrl,
      nativeBaseUrl: latestBefore.nativeBaseUrl,
      providerKind: latestBefore.providerKind,
      apiStyle: latestBefore.apiStyle,
      customHttp: normalizeCustomHttpProfile(latestBefore.customHttp)
    })
    if (seq !== refreshSeqByKey[key]) return

    const list = Array.isArray(listRaw) ? listRaw : []
    // 远端偶发空列表：保留上次成功结果，避免图片页签「第二次拉取为空」
    if (!list.length && (previous.length || geminiImages)) {
      if (geminiImages) delete autoRefreshedKeys[key]
      const sel = modalityConfig(latestBefore, modality)
      catalogs[key] = sortCatalogWithSelectedFirst(catalogs[key] ?? previous, sel.selectedModelIds)
      if (catalogs[key].length) catalogErrors[key] = t('settings.models.emptyRemoteKeepPrevious')
      return
    }

    const latest = props.models.providers.find((p) => p.id === providerId) ?? latestBefore
    const sel = modalityConfig(latest, modality)
    // 未勾选的模型没有落盘快照，保留本页上次拉到的窗口，供稍后勾选。
    const previousById = modality === 'text' ? new Map(previous.map((m) => [m.id, m])) : undefined
    const next = list.map((model) =>
      withSavedTextContext(model, sel.catalog?.[model.id] ?? previousById?.get(model.id))
    )
    const seen = new Set(next.map((m) => m.id))
    // 保留已勾选但不在远端目录的模型（手动添加 / 方舟音频 Resource ID）
    for (const id of sel.selectedModelIds) {
      if (!seen.has(id)) {
        const saved = sel.catalog?.[id]
        next.push({
          id,
          name: saved?.name || id,
          modality,
          ...(saved?.capabilities ? { capabilities: saved.capabilities } : {})
        })
        seen.add(id)
      }
    }
    // 拉取模型时将已选中的模型排序到前面；后续用户勾选/取消勾选时不重新排序，避免行跳动
    catalogs[key] = sortCatalogWithSelectedFirst(next, sel.selectedModelIds)
    if (geminiImages) autoRefreshedKeys[key] = true
    // 把分辨率 / 时长 / supported_frame_images 等能力写入设置快照
    syncModalityCatalogEntries(sel, next)
    // 音频页签还要两样：
    // - 音色名（ElevenLabs 的 voice_id 是不透明字符串，不取名字选择器只能显示 id）
    // - 全量音频模型的能力（TTS / 转写 / 音乐混在同一端点，各处按 capabilities 分流）
    if (modality === 'audio') {
      await refreshVoiceLabels(latest)
      await syncAllAudioModels(latest)
    }
    clearImageGenerateCapabilitiesCache()
    clearVideoGenerateCapabilitiesCache()
    if (sel.defaultModelId && !sel.selectedModelIds.includes(sel.defaultModelId)) {
      sel.defaultModelId = sel.selectedModelIds[0] ?? ''
    }
  } catch (e) {
    if (seq !== refreshSeqByKey[key]) return
    // 失败时保留上次列表，只展示错误
    if (geminiImages) delete autoRefreshedKeys[key]
    catalogs[key] ??= previous
    catalogErrors[key] = e instanceof Error ? e.message : String(e)
  } finally {
    if (seq === refreshSeqByKey[key] && loadingKey.value === key) loadingKey.value = null
  }
}

/**
 * 取音色名并写进 provider 的 audio.voiceLabels（供声音节点的选择器显示）。
 *
 * 只在音频页签拉目录时顺带做一次：这些名字不属于任何模型，拿不到时保持原样
 * （选择器退化为显示 id），所以失败只记 debug、不打扰用户。
 */
async function refreshVoiceLabels(provider: ModelProviderInstance): Promise<void> {
  if (typeof window.studio?.listSpeechVoiceLabels !== 'function') return
  try {
    const labels = await window.studio.listSpeechVoiceLabels({
      providerInstanceId: provider.id,
      apiKey: provider.apiKey,
      baseUrl: provider.baseUrl,
      nativeBaseUrl: provider.nativeBaseUrl,
      providerKind: provider.providerKind,
      apiStyle: provider.apiStyle
    })
    const sel = modalityConfig(provider, 'audio')
    if (labels && Object.keys(labels).length) sel.voiceLabels = labels
    else delete sel.voiceLabels
  } catch {
    /* 音色名是锦上添花：失败不影响目录与生成 */
  }
}

/**
 * 把**全量**音频模型（TTS + 转写 + 音乐）的能力写进目录快照。
 *
 * 有些供应商的音频端点混着三类模型（ElevenLabs 的 /v1/models 同时返回
 * eleven_v3 / scribe_v2 / music_v2_5）：声音节点的下拉只该出现 TTS，
 * 但时间线的 BGM / 音效与「配音转字幕」需要另外两类 ——
 * 它们的 `capabilities.elevenKind` 只在这个入口才会落盘。
 * 取不到就跳过（适配器没实现时 facade 会退回 fetchCatalog，行为不变）。
 */
async function syncAllAudioModels(provider: ModelProviderInstance): Promise<void> {
  if (typeof window.studio?.listAllAudioModels !== 'function') return
  try {
    const models = await window.studio.listAllAudioModels({
      providerInstanceId: provider.id,
      apiKey: provider.apiKey,
      baseUrl: provider.baseUrl,
      nativeBaseUrl: provider.nativeBaseUrl,
      providerKind: provider.providerKind,
      apiStyle: provider.apiStyle
    })
    if (!Array.isArray(models) || !models.length) return
    const sel = modalityConfig(provider, 'audio')
    // 只补目录快照，不动 selectedModelIds（是否启用由用户勾选决定）
    const catalog = { ...(sel.catalog ?? {}) }
    for (const model of models) {
      if (!model?.id) continue
      const entry = catalogEntryFromModel(model)
      // 已有条目时合并能力，避免把 supported_voices 等已有信息冲掉
      catalog[model.id] = {
        ...entry,
        capabilities: { ...(catalog[model.id]?.capabilities ?? {}), ...(entry.capabilities ?? {}) }
      }
    }
    sel.catalog = catalog
  } catch {
    /* 目录快照不全会退化成「只显示 TTS」，不影响生成 */
  }
}

function addManualModel(provider: ModelProviderInstance, modality: ModelModality): void {
  const key = catalogKey(provider.id, modality)
  const id = (manualModelIds[key] ?? '').trim()
  if (!id) return
  if (isHttpCustomProvider(provider)) {
    const existingModels = provider.customHttp?.models ?? []
    if (!existingModels.some((model) => model.id === id)) {
      const next = normalizeCustomHttpProfile({
        ...(provider.customHttp ?? { modalities: ['image'] }),
        models: [...existingModels, { id, name: id }]
      })
      if (next) {
        provider.customHttp = next
        delete catalogs[key]
        ensureProviderCatalog(provider, modality)
      }
    }
  }
  const list = catalogs[key] ?? (catalogs[key] = [])
  if (!list.some((m) => m.id === id)) {
    const capabilities = resolveStaticCapabilitiesForProvider(
      provider.providerKind,
      id,
      modality,
      id,
      provider
    )
    list.unshift({ id, name: id, modality, ...(capabilities ? { capabilities } : {}) })
  }
  toggleModel(provider, modality, id, true)
  manualModelIds[key] = ''
}

function filteredCatalog(provider: ModelProviderInstance, modality: ModelModality): CatalogModel[] {
  const key = catalogKey(provider.id, modality)
  const matches = createModelMatcher(provider, modality, filters[key])
  const onlySelected = Boolean(onlySelectedFilter[key])
  const selectedSet = new Set(modalityConfig(provider, modality).selectedModelIds)
  const list = catalogs[key] ?? []
  return list.filter((m) => (!onlySelected || selectedSet.has(m.id)) && matches(m))
}

function toggleModel(
  provider: ModelProviderInstance,
  modality: ModelModality,
  modelId: string,
  checked: boolean
): void {
  const sel = modalityConfig(provider, modality)
  if (checked) {
    if (!sel.selectedModelIds.includes(modelId)) sel.selectedModelIds.push(modelId)
    if (!sel.defaultModelId) sel.defaultModelId = modelId
    const fromList = (catalogs[catalogKey(provider.id, modality)] ?? []).find(
      (m) => m.id === modelId
    )
    if (fromList) {
      sel.catalog = {
        ...(sel.catalog ?? {}),
        [modelId]: catalogEntryFromModel(fromList, sel.catalog?.[modelId])
      }
    }
  } else {
    sel.selectedModelIds = sel.selectedModelIds.filter((id) => id !== modelId)
    if (sel.catalog?.[modelId]) {
      const next = { ...sel.catalog }
      delete next[modelId]
      sel.catalog = Object.keys(next).length ? next : undefined
    }
    if (sel.defaultModelId === modelId) {
      sel.defaultModelId = sel.selectedModelIds[0] ?? ''
    }
  }
  clearImageGenerateCapabilitiesCache()
  clearVideoGenerateCapabilitiesCache()
}

function selectAll(provider: ModelProviderInstance, modality: ModelModality): void {
  const sel = modalityConfig(provider, modality)
  const list = filteredCatalog(provider, modality)
  const set = new Set(sel.selectedModelIds)
  for (const m of list) set.add(m.id)
  sel.selectedModelIds = [...set]
  if (!sel.defaultModelId && sel.selectedModelIds.length) {
    sel.defaultModelId = sel.selectedModelIds[0]
  }
  syncModalityCatalogEntries(sel, catalogs[catalogKey(provider.id, modality)] ?? list)
  clearImageGenerateCapabilitiesCache()
  clearVideoGenerateCapabilitiesCache()
}

function clearSelection(provider: ModelProviderInstance, modality: ModelModality): void {
  const sel = modalityConfig(provider, modality)
  sel.selectedModelIds = []
  sel.defaultModelId = ''
  sel.catalog = undefined
  clearImageGenerateCapabilitiesCache()
  clearVideoGenerateCapabilitiesCache()
}

function setDefaultModel(
  provider: ModelProviderInstance,
  modality: ModelModality,
  modelId: string
): void {
  modalityConfig(provider, modality).defaultModelId = modelId
}

/**
 * 音色**不在这里设置**：它是按节点生效的参数（`generateSpeechVoice`），
 * 由声音生成节点的指令面板提供输入框 —— 同一张图里不同配音节点本就该用不同音色，
 * 挂在提供商上会变成全局一刀切。这里只负责勾选 TTS 模型。
 */

function capabilitySummary(model: CatalogModel): string {
  const caps = model.capabilities
  if (!caps) return ''
  const parts: string[] = []
  const voices = caps.supported_voices as string[] | undefined
  if (voices?.length) {
    parts.push(
      `voices: ${voices.slice(0, 6).join(', ')}${voices.length > 6 ? ` +${voices.length - 6}` : ''}`
    )
  }
  const resolutions = caps.supported_resolutions as string[] | undefined
  const ratios = caps.supported_aspect_ratios as string[] | undefined
  const durations = caps.supported_durations as number[] | undefined
  const frames = caps.supported_frame_images as string[] | undefined
  if (resolutions?.length) parts.push(resolutions.join('/'))
  if (ratios?.length) parts.push(ratios.slice(0, 4).join(', ') + (ratios.length > 4 ? '…' : ''))
  if (durations?.length) parts.push(`${Math.min(...durations)}–${Math.max(...durations)}s`)
  if (frames?.length) {
    const labels = frames.map((f) =>
      f === 'first_frame'
        ? t('settings.models.capFirstFrame')
        : f === 'last_frame'
          ? t('settings.models.capLastFrame')
          : f
    )
    parts.push(labels.join('+'))
  }
  const sp = caps.supported_parameters
  if (sp && typeof sp === 'object' && !Array.isArray(sp)) {
    const keys = Object.keys(sp as object)
    if (keys.length) parts.push(keys.slice(0, 5).join(', '))
  }
  return parts.join(' · ')
}
</script>

<style scoped>
.models-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 360px;
}

.hint,
.meta,
.empty {
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
}

.credentials-hint {
  margin-top: -4px;
}

.http-profile-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--wash-04);
}

.http-profile-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.http-profile-info .meta {
  margin: 0;
  word-break: break-all;
}

.http-profile-edit-btn {
  flex-shrink: 0;
}

/* 停用提示：用告警色，避免和上方的模态说明混成一段被忽略 */
.disabled-notice {
  margin-top: -2px;
  color: #d9a441;
}

.add-feedback {
  margin: 0;
  color: var(--success);
  font-size: 12px;
  line-height: 1.5;
}

.ext-link {
  color: var(--accent-fg);
  text-decoration: underline;
  text-underline-offset: 2px;
  word-break: break-all;
}

.ext-link:hover {
  color: var(--accent-fg);
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: flex-end;
}

.add-provider {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 160px;
  color: var(--text-muted);
}

.primary-btn {
  background: var(--accent-25);
  border-color: var(--accent-45);
}

.active-routes-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--wash-04);
}

.active-routes-label {
  font-size: 11px;
  color: var(--text-muted);
}

.active-routes-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.active-route-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--panel-inset);
  font-size: 11px;
  cursor: pointer;
}

.active-route-pill:hover {
  border-color: var(--accent-45);
  background: var(--wash-08);
}

.route-mod {
  color: var(--accent-fg);
  font-weight: 600;
}

.route-target {
  color: var(--text);
}

.provider-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--panel-inset);
}

.provider-card.collapsed {
  gap: 0;
}

.provider-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.provider-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  align-items: center;
}

.collapse-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 2px 4px 2px 0;
  border: none;
  background: transparent;
  color: var(--text);
  cursor: pointer;
  text-align: left;
}

.collapse-toggle:hover {
  color: var(--text);
}

.collapse-toggle .chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  flex-shrink: 0;
  color: var(--text-muted);
  font-size: 24px;
  line-height: 1;
  transition: transform 0.15s ease;
}

.provider-card.collapsed .collapse-toggle .chevron {
  transform: rotate(-90deg);
}

.collapse-toggle strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.badge {
  font-size: 11px;
  color: var(--text-muted);
  padding: 2px 6px;
  border-radius: 999px;
  border: 1px solid var(--border);
  white-space: nowrap;
}

.badge-key-ok {
  color: var(--success, #4bb543);
  border-color: rgba(75, 181, 67, 0.35);
}

.badge-key-warn {
  color: #d9a441;
  border-color: rgba(217, 164, 65, 0.4);
}

.badge-summary {
  color: var(--text);
  background: var(--wash-06);
}

.order-btn {
  padding: 2px 7px;
  min-width: 26px;
  font-size: 12px;
  line-height: 1.2;
}

.head-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.check {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  color: var(--text);
}

.check input {
  width: auto;
}

label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--text-muted);
}

.secret-field {
  position: relative;
  display: flex;
  align-items: center;
}

.secret-field input {
  width: 100%;
  padding-right: 36px;
}

.reveal-btn {
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.reveal-btn:hover {
  color: var(--text);
  background: var(--wash-06);
}

.danger {
  color: var(--danger-muted);
  border-color: rgba(240, 120, 120, 0.35);
}

.modality-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 2px;
  border-radius: 8px;
  background: var(--wash-08);
}

.mod-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  font-size: 13px;
}

.mod-tab:hover {
  color: var(--text);
  background: var(--wash-04);
}

.mod-tab.active {
  color: var(--text);
  background: var(--wash-08);
  border-color: var(--wash-14);
}

.mod-count {
  min-width: 16px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 16px;
  text-align: center;
  background: var(--accent-28);
  color: var(--text);
}

.catalog-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.manual-add {
  display: flex;
  gap: 8px;
  align-items: center;
}

.manual-add input {
  flex: 1;
  min-width: 0;
}

.empty-catalog {
  margin: 0;
}

.err {
  color: var(--danger-muted);
  font-size: 12px;
}

.model-list-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.list-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.filter {
  flex: 1;
  min-width: 140px;
}

.model-list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 280px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-input);
}

.model-list li {
  border-bottom: 1px solid var(--border);
}

.model-list li:last-child {
  border-bottom: none;
}

.model-row {
  padding: 8px 10px;
  align-items: flex-start;
}

.model-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.model-name {
  color: var(--text);
  font-size: 13px;
}

.model-id,
.model-caps {
  color: var(--text-muted);
  font-size: 11px;
  word-break: break-all;
}
</style>
