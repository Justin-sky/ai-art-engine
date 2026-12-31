<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { reviewPages } from '@shared/reviewPages'
import { useStudioI18n } from '../composables/useStudioI18n'

const props = defineProps<{ diff: string }>()
const { t } = useStudioI18n()
// Keep one remote approval (including the repeated context) on one screen.
const pages = computed(() => reviewPages(props.diff, 32_000))
const index = ref(0)
const page = computed(() => pages.value[index.value])
const prefix = computed(() => {
  const { context, continued } = page.value
  return context + (continued ? t('studio.chat.rsi.lineContinued') + '\n' + continued : '')
})
watch(pages, () => {
  index.value = 0
})
</script>

<template>
  <div class="review">
    <div v-if="pages.length > 1" class="pager">
      <span aria-live="polite">{{
        t('studio.chat.rsi.diffPage', { page: index + 1, total: pages.length })
      }}</span>
      <button type="button" :disabled="!index" @click="index--">
        {{ t('studio.chat.rsi.previousPage') }}
      </button>
      <button type="button" :disabled="index + 1 === pages.length" @click="index++">
        {{ t('studio.chat.rsi.nextPage') }}
      </button>
      <span>{{ t('studio.chat.rsi.diffScope') }}</span>
    </div>
    <pre
      :key="index"
      class="prompt-diff"
      tabindex="0"
    ><span class="context">{{ prefix }}</span>{{ page.changes }}</pre>
  </div>
</template>

<style scoped>
.review {
  min-width: 0;
}
.pager {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  color: var(--text-muted);
  font-size: 12px;
}
button {
  padding: 3px 7px;
  background: var(--bg);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 5px;
  font: inherit;
  cursor: pointer;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
button:hover:not(:disabled) {
  background: var(--bg-hover);
}
.prompt-diff {
  margin: 0;
  padding: 10px;
  max-height: min(34vh, 360px);
  overflow: auto;
  border-radius: 6px;
  background: var(--bg);
  color: var(--text);
  font: 12px/1.55 var(--mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
  -webkit-user-select: text;
}
.context {
  color: var(--text-muted);
}
</style>
