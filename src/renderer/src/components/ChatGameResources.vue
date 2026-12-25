<script setup lang="ts">
import { computed, ref } from 'vue'
import type { GameAttachment } from '@shared/gameStudio'
import type { GameWorkspaceInfo } from '@shared/gameWorkspace'
import { useProjectStore } from '../stores/project'
import { useGameStudioText } from '../i18n/locales/gameStudio'
const props = defineProps<{ info: GameWorkspaceInfo; objectId?: string; canApply: boolean }>()
const links = defineModel<GameAttachment[]>({ required: true })
const emit = defineEmits<{
  prompt: [message: string]
  open: [path: string]
  editAsset: [id: string]
  apply: [asset: GameAttachment]
}>()
const store = useProjectStore()
const t = useGameStudioText()
const brief = ref('')
const query = ref('')
const options = computed(() => {
  const all = new Map<string, GameAttachment>()
  for (const path of [...props.info.documents, ...(props.info.assets ?? [])])
    all.set(path, {
      path,
      type: path.split('.').at(-1) ?? '',
      name: path.split('/').at(-1) ?? path
    })
  if (props.info.isStudio)
    for (const a of store.assets) {
      const path = a.relativePath?.replaceAll('\\', '/') || 'asset/' + a.id
      if (!path || path.includes('..') || path.startsWith('/') || path.includes(':')) continue
      all.set(path, { name: a.name.slice(0, 256), path, type: a.type, assetId: a.id })
    }
  const selected = new Set(links.value.map((a) => a.path))
  const q = query.value.trim().toLowerCase()
  return [...all.values()]
    .filter((a) => !selected.has(a.path) && (a.name + ' ' + a.path).toLowerCase().includes(q))
    .slice(0, 60)
})
function open(asset: GameAttachment) {
  if (asset.assetId && ['canvas', 'subgraph', 'gameSystem'].includes(asset.type))
    emit('editAsset', asset.assetId)
  else emit('open', asset.path)
}
</script>
<template>
  <div class="gs-stack">
    <strong>{{ t('linked') }} · {{ links.length }}</strong>
    <small v-if="!links.length">{{ t('emptyAssets') }}</small>
    <div v-for="(asset, i) in links" :key="asset.path" class="gs-row asset-line">
      <button class="file" :title="asset.path" @click="open(asset)">
        {{ asset.name }}<small v-if="asset.objectId"> → {{ asset.objectId }}</small>
      </button>
      <button
        v-if="canApply && objectId && /\.(png|jpe?g|webp)$/i.test(asset.path)"
        :title="t('replace')"
        @click="emit('apply', asset)"
      >
        → {{ objectId }}
      </button>
      <button
        :title="t('unlink')"
        :aria-label="t('unlink')"
        @click="links = links.filter((_, n) => n !== i)"
      >
        ×
      </button>
    </div>
    <label>{{ t('assetBrief') }}<textarea v-model="brief" rows="2" maxlength="1500" /></label>
    <button class="primary" @click="emit('prompt', t('generated') + ' ' + brief)">
      {{ t('createArt') }} ↗
    </button>
    <details open>
      <summary>{{ t('attachMore') }}</summary>
      <input v-model="query" :aria-label="t('attachMore')" :placeholder="t('attachMore')" />
      <div v-for="a in options" :key="a.path" class="gs-row asset-line">
        <button class="file" :title="a.path" @click="open(a)">{{ a.name }}</button
        ><small>{{ a.type }}</small>
        <button :disabled="links.length >= 128" @click="links = [...links, a]">
          ＋ {{ t('attach') }}
        </button>
      </div>
    </details>
  </div>
</template>
