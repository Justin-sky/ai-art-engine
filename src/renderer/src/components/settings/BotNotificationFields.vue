<template>
  <template v-if="!targetOnly">
    <h2>{{ t('settings.bots.platform.' + channel.platform) }}</h2>
    <label>
      {{ t('settings.bots.name') }}
      <input v-model="channel.name" maxlength="60" required />
    </label>
  </template>
  <label v-if="channel.platform === 'qq'">
    {{ t('settings.bots.qqMode') }}
    <select v-model="onebot" :disabled="!!saved" @change="resetQQ">
      <option :value="false">{{ t('settings.bots.qqOfficial') }}</option>
      <option :value="true">{{ t('settings.bots.onebot') }}</option>
    </select>
  </label>
  <label v-if="officialQQ">
    AppID
    <input v-model="channel.appId" required spellcheck="false" />
  </label>
  <label v-else-if="hasEndpoint">
    {{ t(onebot ? 'settings.bots.onebotEndpoint' : 'settings.bots.endpoint') }}
    <input
      v-model="channel.endpoint"
      type="url"
      autocomplete="off"
      spellcheck="false"
      :required="!legacyEndpoint || !!channel.key"
      :placeholder="legacyEndpoint ? t('settings.bots.keep') : endpointExample[channel.platform]"
      @paste="pasteEndpoint"
    />
    <span v-if="legacyEndpoint">{{ t('settings.bots.legacyEndpoint') }}</span>
    <span v-else-if="onebot || channel.platform === 'webhook'">{{
      t('settings.bots.endpointHint')
    }}</span>
    <span v-else>{{ t('settings.bots.pasteHint') }}</span>
  </label>
  <label v-if="channel.platform === 'qq' || channel.platform === 'telegram'">
    {{
      t(
        onebot
          ? 'settings.bots.group'
          : officialQQ
            ? 'settings.bots.qqTarget'
            : 'settings.bots.chat'
      )
    }}
    <input v-model="channel.target" spellcheck="false" required />
    <span v-if="officialQQ">{{ t('settings.bots.qqHint') }}</span>
  </label>
  <p v-if="changedTarget && (saved?.hasKey || saved?.hasSecret)" class="warning">
    {{ t('settings.bots.changed') }}
  </p>
  <template v-for="item in credentials" :key="item.field">
    <label>
      {{ item.label }}
      <input
        type="password"
        autocomplete="off"
        spellcheck="false"
        :name="item.field"
        :value="channel[item.field] ?? ''"
        :required="item.stored ? changedTarget && channel[item.field] !== '' : item.required"
        :disabled="channel[item.field] === ''"
        :placeholder="
          item.stored && !changedTarget && channel[item.field] !== '' ? t('settings.bots.keep') : ''
        "
        @input="channel[item.field] = ($event.target as HTMLInputElement).value.trim() || undefined"
      />
      <span v-if="item.field === 'key'">{{ t('settings.bots.keyHint.' + channel.platform) }}</span>
    </label>
    <label v-if="item.stored && !item.required" class="check">
      <input
        type="checkbox"
        :checked="channel[item.field] === ''"
        @change="channel[item.field] = ($event.target as HTMLInputElement).checked ? '' : undefined"
      />
      {{ t(item.field === 'key' ? 'settings.bots.clearKey' : 'settings.bots.clear') }}
    </label>
  </template>
  <template v-if="!targetOnly">
    <BotEventFields
      v-model:events="channel.events"
      v-model:include-preview="channel.includePreview"
    />
    <label class="check">
      <input v-model="channel.enabled" type="checkbox" />
      {{ t('settings.bots.enabled') }}
    </label>
    <p>{{ t('settings.bots.testHint') }}</p>
  </template>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import type { BotChannelInput, BotChannelView, BotPlatform } from '@shared/bots'
import BotEventFields from './BotEventFields.vue'
import { useStudioI18n } from '../../composables/useStudioI18n'
import { splitBotPaste } from './botSettings'

const { t } = useStudioI18n()
const channel = defineModel<BotChannelInput>({ required: true })
const props = defineProps<{ saved?: BotChannelView; targetOnly?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const onebot = ref(channel.value.platform === 'qq' && !!props.saved?.hasEndpoint)
const officialQQ = computed(() => channel.value.platform === 'qq' && !onebot.value)
const hasEndpoint = computed(() => !officialQQ.value && channel.value.platform !== 'telegram')
const legacyEndpoint = computed(() => !!props.saved?.hasEndpoint && !props.saved.endpoint)
const changedTarget = computed(
  () =>
    !!props.saved &&
    ((channel.value.endpoint?.trim() || '') !== (props.saved.endpoint || '') ||
      (channel.value.appId?.trim() || '') !== (props.saved.appId || ''))
)
const requiredSecret = computed(() => officialQQ.value || channel.value.platform === 'telegram')
const secretLabel = computed(() => {
  if (channel.value.platform === 'telegram') return 'Bot Token'
  if (officialQQ.value) return 'Client Secret'
  if (channel.value.platform === 'feishu') return t('settings.bots.signature')
  if (onebot.value || channel.value.platform === 'webhook') return t('settings.bots.bearer')
  return ''
})
const credentials = computed(() => {
  const fields: { field: 'key' | 'secret'; label: string; required: boolean; stored: boolean }[] =
    []
  if (hasEndpoint.value) {
    const required = !onebot.value && channel.value.platform !== 'webhook'
    fields.push({
      field: 'key',
      label: required ? 'Key' : t('settings.bots.optionalKey'),
      required,
      stored: !!props.saved?.hasKey || (required && legacyEndpoint.value)
    })
  }
  if (secretLabel.value) {
    fields.push({
      field: 'secret',
      label: secretLabel.value,
      required: requiredSecret.value,
      stored: !!props.saved?.hasSecret
    })
  }
  return fields
})
const endpointExample: Partial<Record<BotPlatform, string>> = {
  qq: 'http://127.0.0.1:3000/send_group_msg',
  discord: 'https://discord.com/api/webhooks/123456789',
  webhook: 'https://…'
}

function pasteEndpoint(event: ClipboardEvent) {
  const split = splitBotPaste(
    channel.value.platform,
    event.clipboardData?.getData('text/plain') ?? ''
  )
  if (!split) return
  event.preventDefault()
  Object.assign(channel.value, split)
  emit('changed')
}

function resetQQ() {
  const input = channel.value
  delete input.key
  delete input.secret
  delete input.appId
  delete input.endpoint
  delete input.target
}
</script>
