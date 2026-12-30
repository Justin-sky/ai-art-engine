<template>
  <StudioFloatingWindow
    :open="open"
    :title="t(allowCanvasAgent ? 'studio.chat.mentionAgentTitle' : 'studio.chat.mentionTitle')"
    :subtitle="t(allowCanvasAgent ? 'studio.chat.mentionAgentHint' : 'studio.chat.mentionSubtitle')"
    :z-index="2600"
    :default-width="640"
    :default-height="480"
    :min-width="420"
    :min-height="320"
    @close="emit('cancel')"
  >
    <div
      v-if="allowCanvasAgent"
      class="canvas-agent-list"
      role="group"
      :aria-label="agentLabels.title"
    >
      <button
        v-for="id in externalIds"
        :key="id"
        type="button"
        class="agent"
        :disabled="pending.size > 0"
        @click="emit('agent', id)"
      >
        <span>@{{ canvasAgentLabel(id) }}</span>
        <small v-if="rows[id]">{{ agentStatus(id) }}</small>
      </button>
    </div>
    <div class="toolbar">
      <div class="type-tabs">
        <button
          v-for="tab in tabs"
          :key="tab.value"
          type="button"
          class="type-tab"
          :class="{ active: typeFilter === tab.value }"
          @click="typeFilter = tab.value"
        >
          {{ tab.label }}
          <span class="count">{{ countByType(tab.value) }}</span>
        </button>
      </div>
      <input v-model="query" class="search" type="search" :placeholder="t('common.search')" />
    </div>
    <div v-if="!visibleAssets.length" class="empty">
      {{ query.trim() ? t('studio.chat.mentionNoMatch') : t('studio.chat.mentionEmpty') }}
    </div>
    <div v-else class="library" role="listbox">
      <button
        v-for="asset in visibleAssets"
        :key="asset.id"
        type="button"
        class="card"
        role="option"
        :class="{
          selected: pending.has(asset.id),
          excluded: excluded.has(asset.id)
        }"
        :disabled="excluded.has(asset.id)"
        :title="asset.name"
        :aria-selected="pending.has(asset.id)"
        @click="toggle(asset.id)"
        @dblclick="pickOne(asset.id)"
      >
        <div v-if="asset.type === 'voice'" class="thumb thumb-fallback">
          <span class="fallback-icon">🎵</span>
          <span class="type-badge">{{ typeLabel(asset) }}</span>
        </div>
        <div v-else-if="thumbUrls[asset.id]" class="thumb">
          <img :src="thumbUrls[asset.id]" :alt="asset.name" />
          <span class="type-badge">{{ typeLabel(asset) }}</span>
        </div>
        <div v-else class="thumb thumb-fallback">
          <span class="fallback-icon">{{ fallbackIcon(asset) }}</span>
          <span class="type-badge">{{ typeLabel(asset) }}</span>
        </div>
        <span class="caption" :title="asset.name">{{ asset.name }}</span>
      </button>
    </div>

    <template #footer>
      <span class="footer-hint">
        {{
          pending.size
            ? t('studio.chat.mentionPicked', { n: pending.size })
            : t('studio.chat.mentionHint')
        }}
      </span>
      <button type="button" @click="emit('cancel')">
        {{ t('common.cancel') }}
      </button>
      <button type="button" class="primary" :disabled="!pending.size" @click="confirm">
        {{ t('common.confirm') }}
      </button>
    </template>
  </StudioFloatingWindow>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { externalIds, type ExternalAgentId } from '@shared/agents'
import { canvasAgentLabel } from '@shared/canvasAgentMention'
import type { AssetInfo, AssetType } from '@shared/domain'
import { isAnimatedImageFilePath, isModelFilePath, isVectorImageFilePath } from '@shared/import'
import { resolvePreviewMediaPath } from '@shared/media/thumbnailPath'
import { ensureModelPreviewUrl } from '../features/media/ensureModelPreviewUrl'
import { useStudioI18n } from '../composables/useStudioI18n'
import { resolveAssetPreviewUrl } from '../features/media/assetUrlCache'
import { localAgentLabels } from '../i18n/locales/localAgents'
import { useLocalAgentAccounts } from '../stores/localAgentAccounts'
import { useProjectStore } from '../stores/project'
import StudioFloatingWindow from './StudioFloatingWindow.vue'

/** 可被 @ 引用的资产类型：图片 / 视频 / 3D 模型 / 音频（voice 为工程语音资产） */
const MENTION_TYPES: ReadonlySet<AssetType> = new Set([
  'image',
  'video',
  'voice',
  'model',
  'model3d'
])
/**
 * 引用分类：GIF / SVG 在资产模型里仍是 image 类型，但选择器里各单列一类，
 * 避免和一堆静态位图混在一起挑不出来（SVG 自成一路：预览走原文件、不进位图链路）。
 * model / model3d 都归到「模型」页签。
 */
type MentionKind = 'all' | 'image' | 'gif' | 'svg' | 'video' | 'model' | 'voice'
type MentionAssetKind = Exclude<MentionKind, 'all'>
const KIND_LABEL_KEY: Record<MentionAssetKind, string> = {
  image: 'studio.chat.mentionTypeImage',
  gif: 'studio.chat.mentionTypeGif',
  svg: 'studio.chat.mentionTypeSvg',
  video: 'studio.chat.mentionTypeVideo',
  model: 'studio.chat.mentionTypeModel',
  voice: 'studio.chat.mentionTypeAudio'
}

/** 资产 → 引用分类（动图与矢量图从图片里拆出来；3D 统一归模型） */
function mentionKindOf(asset: AssetInfo): MentionAssetKind {
  if (asset.type === 'model' || asset.type === 'model3d') return 'model'
  if (asset.type !== 'image') return asset.type as MentionAssetKind
  const relativePath = asset.relativePath ?? ''
  if (isVectorImageFilePath(relativePath)) return 'svg'
  return isAnimatedImageFilePath(relativePath) ? 'gif' : 'image'
}

const props = defineProps<{
  open: boolean
  allowCanvasAgent?: boolean
  /** 已引用资产路径（去重） */
  excludedPaths: string[]
}>()

const emit = defineEmits<{
  agent: [id: ExternalAgentId]
  confirm: [relativePaths: string[]]
  cancel: []
}>()

const { t, locale } = useStudioI18n()
const agentLabels = computed(() => localAgentLabels(locale.value))
// Only show cached status. Opening the asset picker must not probe CLIs or trigger sign-in.
const { rows } = useLocalAgentAccounts()
function agentStatus(id: ExternalAgentId) {
  const row = rows[id]
  if (!row?.available) return agentLabels.value.absent
  if (row.auth === 'signed-out') return agentLabels.value.signedOut
  if (row.auth === 'signed-in') return agentLabels.value.signedIn
  return agentLabels.value.installed
}

const project = useProjectStore()
const query = ref('')
const typeFilter = ref<MentionKind>('all')
const pending = ref<Set<string>>(new Set())
const thumbUrls = ref<Record<string, string>>({})
let thumbToken = 0

const tabs = computed(() => [
  { value: 'all' as const, label: t('studio.chat.mentionTypeAll') },
  { value: 'image' as const, label: t('studio.chat.mentionTypeImage') },
  { value: 'gif' as const, label: t('studio.chat.mentionTypeGif') },
  { value: 'svg' as const, label: t('studio.chat.mentionTypeSvg') },
  { value: 'video' as const, label: t('studio.chat.mentionTypeVideo') },
  { value: 'model' as const, label: t('studio.chat.mentionTypeModel') },
  { value: 'voice' as const, label: t('studio.chat.mentionTypeAudio') }
])

const mentionAssets = computed(() =>
  project.assets.filter((asset) => MENTION_TYPES.has(asset.type) && asset.relativePath?.trim())
)

const excluded = computed(() => new Set(props.excludedPaths.map((p) => p.replace(/\\/g, '/'))))

const visibleAssets = computed(() => {
  const q = query.value.trim().toLowerCase()
  return mentionAssets.value.filter((asset) => {
    if (typeFilter.value !== 'all' && mentionKindOf(asset) !== typeFilter.value) return false
    if (!q) return true
    return asset.name.toLowerCase().includes(q)
  })
})

function countByType(type: MentionKind): number {
  if (type === 'all') return mentionAssets.value.length
  return mentionAssets.value.filter((a) => mentionKindOf(a) === type).length
}

/** 卡片右上角徽标：动图显示 GIF、矢量图显示 SVG，而非笼统的「图片」 */
function typeLabel(asset: AssetInfo): string {
  return t(KIND_LABEL_KEY[mentionKindOf(asset)])
}

/** 无缩略图时的占位图标 */
function fallbackIcon(asset: AssetInfo): string {
  const kind = mentionKindOf(asset)
  if (kind === 'video') return '🎬'
  if (kind === 'model') return '🧊'
  if (kind === 'gif') return '🎞️'
  if (kind === 'svg') return '📐'
  return '🖼️'
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    pending.value = new Set()
    query.value = ''
    typeFilter.value = 'all'
    void resolveThumbs(mentionAssets.value)
  }
)

watch(mentionAssets, (assets) => {
  if (!props.open) return
  void resolveThumbs(assets)
})

async function resolveThumbs(assets: AssetInfo[]): Promise<void> {
  const token = ++thumbToken
  const next = { ...thumbUrls.value }
  await Promise.all(
    assets.map(async (asset) => {
      if (next[asset.id]) return
      if (asset.type === 'voice') return
      if (asset.type === 'model' || asset.type === 'model3d') {
        const url = await ensureModelPreviewUrl(asset)
        if (url) next[asset.id] = url
        return
      }
      const source = asset.relativePath?.trim() || ''
      // 预览路径口径与资产库 / 检查器一致：矢量图（SVG）与视频走原文件，静态图优先真缩略图。
      // 直接拿 thumbnailPath 会踩矢量图——它没有位图缩略图，规划出来的路径永不落盘。
      const path =
        resolvePreviewMediaPath({
          relativePath: asset.relativePath,
          thumbnailPath: asset.thumbnailPath,
          type: asset.type
        }) || ''
      if (!path || isModelFilePath(path)) return
      try {
        next[asset.id] = await resolveAssetPreviewUrl(path)
        // 规划中的缩略图还没落盘（刚导入 / 后台生成中）：退回原文件，别把卡片留成占位图标
        if (!next[asset.id] && source && source !== path) {
          next[asset.id] = await resolveAssetPreviewUrl(source)
        }
      } catch {
        /* keep fallback */
      }
    })
  )
  if (token !== thumbToken) return
  thumbUrls.value = next
}

function toggle(id: string): void {
  if (excluded.value.has(id)) return
  const next = new Set(pending.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  pending.value = next
}

function pickOne(id: string): void {
  if (excluded.value.has(id)) return
  const paths = mentionAssets.value.filter((a) => a.id === id).map((a) => a.relativePath.trim())
  if (paths.length) emit('confirm', paths)
}

function confirm(): void {
  const paths = mentionAssets.value
    .filter((a) => pending.value.has(a.id))
    .map((a) => a.relativePath.trim())
    .filter(Boolean)
  if (!paths.length) return
  emit('confirm', paths)
}
</script>

<style scoped>
.canvas-agent-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(125px, 1fr));
  gap: 8px;
  margin-bottom: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border);
}

.agent {
  display: grid;
  gap: 3px;
  padding: 8px;
  border: 1px solid var(--accent-45);
  border-radius: 6px;
  background: var(--bg-elevated);
  color: var(--accent-fg);
  font-size: 13px;
  cursor: pointer;
}

.agent small {
  color: var(--text-muted);
}

.agent:hover:not(:disabled),
.agent:focus-visible {
  background: var(--accent-18);
}

.agent:disabled {
  opacity: 0.55;
  cursor: default;
}

.toolbar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0 0 10px;
}

.type-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.type-tab {
  padding: 3px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--bg-elevated);
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
}

.type-tab.active {
  border-color: var(--accent-45);
  background: var(--accent-18);
  color: var(--accent-fg);
}

.type-tab .count {
  margin-left: 4px;
  font-size: 10px;
  opacity: 0.7;
}

.search {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-input);
  color: var(--text);
  font-size: 12px;
}

.search:focus {
  border-color: color-mix(in srgb, var(--accent) 55%, var(--border));
  outline: none;
}

.empty {
  padding: 36px 12px;
  text-align: center;
  color: var(--text-muted);
  font-size: 13px;
}

.library {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
  gap: 10px;
  padding: 4px 2px 8px;
}

.card {
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--bg-elevated);
  color: inherit;
  cursor: pointer;
}

.card:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  background: var(--bg-hover);
}

.card.selected {
  border-color: var(--accent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}

.card:disabled,
.card.excluded {
  opacity: 0.55;
  cursor: default;
}

.thumb {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  background: var(--graph-preview-bg, var(--bg-input));
  display: block;
}

.thumb:has(> img) {
  background: var(--image-checker-bg);
}

.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  background: var(--image-checker-bg);
}

.thumb-fallback {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
}

.fallback-icon {
  font-size: 32px;
  line-height: 1;
  opacity: 0.85;
}

.type-badge {
  position: absolute;
  top: 5px;
  right: 5px;
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--bg) 75%, #000);
  color: #fff;
  font-size: 10px;
  line-height: 16px;
}

.caption {
  padding: 6px 8px;
  font-size: 12px;
  line-height: 1.3;
  color: var(--text-muted);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card.selected .caption {
  color: var(--text);
}

.footer-hint {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--text-muted);
}

.primary {
  border: none;
  background: var(--accent, #4a90e2);
  color: #fff;
}
</style>
