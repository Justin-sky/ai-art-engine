<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { GameWorkspaceProject } from '@shared/gameWorkspace'
import type { GitStatusResult } from '@shared/git'
import { gameProjectChanges } from '../features/chat/gameWorkspace'
import { useGameStudioText } from '../i18n/locales/gameStudio'
import { useStudioI18n } from '../composables/useStudioI18n'
import ChatChangesCard from './ChatChangesCard.vue'

const props = defineProps<{ workspace: string; project: GameWorkspaceProject }>()
const emit = defineEmits<{ open: [path: string] }>()
const { t: translate } = useStudioI18n()
const t = useGameStudioText()
const busy = ref(false)
const status = shallowRef<GitStatusResult>()
const readAt = ref(0)
const files = computed(() => gameProjectChanges(props.project, status.value?.files ?? []))
async function refresh() {
  if (busy.value) return
  busy.value = true
  try {
    status.value = await window.studio.getGitStatus(props.workspace)
    readAt.value = Date.now()
  } catch {
    status.value = undefined
  } finally {
    busy.value = false
  }
}
onMounted(refresh)
</script>
<template>
  <section class="game-project-changes" :aria-busy="busy">
    <div class="gs-row spread">
      <strong>{{ t('projectDiff') }}</strong>
      <button :disabled="busy" @click="refresh">
        {{ translate('studio.chat.gitChangesRefresh') }}
      </button>
    </div>
    <small v-if="busy">{{ translate('studio.chat.gameWorkspace.loading') }}</small>
    <small v-else-if="status?.reason === 'failed'">{{
      translate('studio.chat.gitChangesFailed')
    }}</small>
    <small v-else-if="!status?.isRepo">{{ t('gitUnavailable') }}</small>
    <small v-else-if="!files.length">{{ t('noDiff') }}</small>
    <ChatChangesCard
      v-else
      :key="readAt"
      review
      :files="files"
      :at="readAt"
      :branch="status.branch"
      :workspace="workspace"
      @preview="emit('open', $event)"
    />
  </section>
</template>
<style scoped>
.game-project-changes > .gs-row {
  margin-bottom: 8px;
}
.game-project-changes > small {
  color: var(--text-muted);
}
</style>
