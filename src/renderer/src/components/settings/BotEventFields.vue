<template>
  <div class="events">
    <strong>{{ t('settings.bots.events') }}</strong>
    <label v-for="event in botEvents" :key="event" class="check">
      <input v-model="events" type="checkbox" :value="event" />
      {{ t('settings.bots.event.' + event) }}
    </label>
  </div>
  <template v-if="events.includes('completed')">
    <label class="check">
      <input v-model="includePreview" type="checkbox" />
      {{ t('settings.bots.preview') }}
    </label>
    <p v-if="includePreview" class="warning">{{ t('settings.bots.privacy') }}</p>
  </template>
</template>

<script setup lang="ts">
import { botEvents, type BotEvent } from '@shared/bots'
import { useStudioI18n } from '../../composables/useStudioI18n'

const { t } = useStudioI18n()
const events = defineModel<BotEvent[]>('events', { required: true })
const includePreview = defineModel<boolean>('includePreview', { required: true })
</script>

<style scoped>
.events {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  border-top: 1px solid var(--border);
  padding-top: 10px;
}
</style>
