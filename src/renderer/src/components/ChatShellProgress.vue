<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ShellProgress } from '@shared/ipc'
import { useStudioI18n } from '../composables/useStudioI18n'
import { shellClock } from '../features/chat/liveTool'

const props = defineProps<{ progress: ShellProgress }>()
const { t, locale } = useStudioI18n()
const now = ref(Date.now())
watch(
  () => props.progress.startedAt,
  (_, __, onCleanup) => {
    now.value = Date.now()
    const timer = setInterval(() => (now.value = Date.now()), 1000)
    onCleanup(() => clearInterval(timer))
  },
  { immediate: true }
)
const clock = computed(() => shellClock(props.progress, now.value))
</script>

<template>
  <span class="shell-progress" aria-live="off">
    <span>{{ t('studio.chat.shellProgress.elapsed', { time: clock.elapsed }) }}</span>
    <span v-if="clock.remaining">
      {{ t('studio.chat.shellProgress.remaining', { time: clock.remaining }) }}
    </span>
    <span v-else class="warning">{{ t('studio.chat.shellProgress.stopping') }}</span>
    <span v-if="progress.outputChars">
      {{
        t('studio.chat.shellProgress.output', {
          count: progress.outputChars.toLocaleString(locale)
        })
      }}
    </span>
    <span v-else :class="{ warning: clock.quiet }">{{
      t('studio.chat.shellProgress.silent')
    }}</span>
    <span v-if="clock.idle" :class="{ warning: clock.quiet }">
      {{ t('studio.chat.shellProgress.idle', { time: clock.idle }) }}
    </span>
  </span>
</template>

<style scoped>
.shell-progress {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 12px;
  font-size: 11px;
  line-height: 17px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--text-muted);
}
.warning {
  color: var(--warning);
}
</style>
