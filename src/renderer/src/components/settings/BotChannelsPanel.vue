<template>
  <section class="bots">
    <p v-if="busy === 'load'">{{ t('settings.bots.loading') }}</p>
    <button v-else-if="!loaded" type="button" @click="load">
      {{ t('settings.bots.retry') }}
    </button>
    <template v-else-if="!draft && !channel">
      <p>{{ t('settings.bots.description') }}</p>
      <div class="row">
        <template v-if="callbacks.length">
          <span :class="{ success: remote.listening }">
            {{ t(remote.listening ? 'settings.bots.listening' : 'settings.bots.idle') }}
          </span>
          <code>127.0.0.1:{{ remote.port }}</code>
        </template>
        <details>
          <summary>{{ t('settings.bots.commands') }}</summary>
          <p>{{ t('settings.bots.commandList') }}</p>
        </details>
      </div>
      <p v-if="callbacks.length && !remote.listening" class="error">
        {{ t('settings.bots.errors.BOT_LISTEN_FAILED') }}
      </p>
      <p v-if="refreshFailed" class="warning">{{ t('settings.bots.refreshFailed') }}</p>
      <article v-for="item in remote.bots" :key="item.platform" class="row">
        <div class="identity">
          <div class="row">
            <strong>{{ label(item.platform) }}</strong>
            <span>{{
              item.mode === 'long' ? longLabel(item.platform) : t('settings.bots.httpCallback')
            }}</span>
            <span v-if="hasConnection(item)" :class="remoteStatus(item)">{{
              t('settings.bots.' + remoteStatus(item))
            }}</span>
          </div>
          <div class="row flags">
            <span :class="{ success: item.enabled }"
              >{{ t('settings.bots.remote') }} ·
              {{ t(item.enabled ? 'settings.bots.on' : 'settings.bots.off') }}</span
            >
            <span :class="{ success: item.notify }"
              >{{ t('settings.bots.notifications') }} ·
              {{ t(item.notify ? 'settings.bots.on' : 'settings.bots.off') }}</span
            >
          </div>
          <p v-if="remoteStatus(item) === 'error'" class="error">
            {{ t('settings.bots.retryHint') }}
          </p>
        </div>
        <button
          v-if="remoteStatus(item) === 'error'"
          type="button"
          :disabled="!!busy"
          @click="retry"
        >
          {{ t('settings.bots.retry') }}
        </button>
        <button
          v-if="item.notify"
          type="button"
          :disabled="!!busy || !canTestBot(item)"
          :title="canTestBot(item) ? t('settings.bots.test') : t('settings.bots.connectFirst')"
          @click="testSaved(item.platform)"
        >
          {{ t(testing === item.platform ? 'settings.bots.testing' : 'settings.bots.test') }}
        </button>
        <button type="button" :disabled="!!busy" @click="editBot(item.platform)">
          {{ t('settings.bots.edit') }}
        </button>
        <button type="button" class="danger" :disabled="!!busy" @click="remove(item)">
          {{ t('common.delete') }}
        </button>
      </article>
      <template v-if="available.length">
        <h2>{{ t('settings.bots.add') }}</h2>
        <div class="platforms">
          <button
            v-for="platform in available"
            :key="platform"
            type="button"
            :disabled="!!busy"
            @click="editBot(platform)"
          >
            + {{ label(platform) }}
          </button>
        </div>
      </template>
      <details
        class="extra"
        :open="extraOpen"
        @toggle="extraOpen = ($event.target as HTMLDetailsElement).open"
      >
        <summary>{{ t('settings.bots.extra') }} ({{ channels.length }})</summary>
        <p>{{ t('settings.bots.extraHint') }}</p>
        <article v-for="item in channels" :key="item.id" class="row">
          <div class="identity">
            <strong>{{ item.name }}</strong>
            <p>
              {{ label(item.platform) }} ·
              {{ item.events.map((event) => t('settings.bots.event.' + event)).join(' · ') }}
            </p>
          </div>
          <span :class="{ success: item.enabled }">{{
            t(item.enabled ? 'settings.bots.on' : 'settings.bots.off')
          }}</span>
          <button type="button" :disabled="!!busy" @click="editChannel(item.platform, item)">
            {{ t('settings.bots.edit') }}
          </button>
          <button type="button" class="danger" :disabled="!!busy" @click="remove(item)">
            {{ t('common.delete') }}
          </button>
        </article>
        <div v-if="channels.length < maxBotChannels" class="platforms">
          <button
            v-for="platform in botPlatforms"
            :key="platform"
            type="button"
            :disabled="!!busy"
            @click="editChannel(platform)"
          >
            + {{ label(platform) }}
          </button>
        </div>
        <p v-else>{{ t('settings.bots.limit', { count: maxBotChannels }) }}</p>
      </details>
    </template>
    <div v-else-if="draft && bindingActive" class="binding">
      <h2>
        {{ t('settings.bots.bind.title', { platform: label(draft.platform) }) }}
        <template v-if="draft.appId"> · {{ draft.appId }}</template>
      </h2>
      <p v-if="cancelling" role="status">{{ t('settings.bots.bind.cancelling') }}</p>
      <p v-else-if="session?.status === 'saving'" role="status">
        {{ t('settings.bots.bind.saving') }}
      </p>
      <template v-else-if="session?.status === 'waiting' && session.message">
        <p role="status">{{ t('settings.bots.bind.send') }}</p>
        <div class="row pairing-code">
          <code>{{ session.message }}</code>
          <button type="button" class="primary" @click="copy">
            {{
              t(copyStatus === 'copied' ? 'settings.bots.bind.copied' : 'settings.bots.bind.copy')
            }}
          </button>
        </div>
        <p v-if="copyStatus === 'copyFailed'" class="error" role="alert">
          {{ t('settings.bots.bind.copyFailed') }}
        </p>
        <p class="warning">{{ t('settings.bots.bind.private') }}</p>
        <p>{{ t('settings.bots.bind.wait', { time: remaining }) }}</p>
      </template>
      <p v-else role="status">{{ t('settings.bots.bind.connecting') }}</p>
      <p>{{ t('settings.bots.longHint.' + draft.platform) }}</p>
      <div v-if="!cancelling && session?.status !== 'saving'" class="row footer">
        <button type="button" @click="cancelBinding">{{ t('settings.bots.bind.cancel') }}</button>
      </div>
    </div>
    <form v-else ref="form" @submit.prevent="save" @input="changed">
      <fieldset :disabled="!!busy">
        <template v-if="draft">
          <h2>{{ label(draft.platform) }}</h2>
          <div class="switches">
            <label class="check" :class="{ selected: draft.enabled }">
              <strong>{{ t('settings.bots.remote') }}</strong>
              <input v-model="draft.enabled" type="checkbox" role="switch" />
            </label>
            <label class="check" :class="{ selected: draft.notify }">
              <strong>{{ t('settings.bots.notifications') }}</strong>
              <input v-model="draft.notify" type="checkbox" role="switch" />
            </label>
          </div>
          <p v-if="draft.enabled" class="warning">
            {{
              t(
                draft.platform === 'webhook'
                  ? 'settings.bots.bearerWarning'
                  : 'settings.bots.remoteWarning'
              )
            }}
          </p>
          <p v-else-if="needsFeature" class="warning">{{ t('settings.bots.chooseFeature') }}</p>
          <p v-else>
            {{ t(draft.notify ? 'settings.bots.notifyOnly' : 'settings.bots.disabled') }}
          </p>
          <label v-if="draft.platform !== 'webhook'">
            {{ t('settings.bots.connectionMode') }}
            <select :value="draft.mode" @change="changeConnection">
              <option value="long">{{ longLabel(draft.platform) }}</option>
              <option value="callback">{{ t('settings.bots.httpCallback') }}</option>
            </select>
          </label>
          <p v-if="resetCredentials" class="warning">{{ t('settings.bots.reenter') }}</p>
          <div class="fields">
            <label v-for="(title, field) in remoteFields(draft)" :key="draft.mode + '-' + field">
              {{ field === 'ownerId' ? t('settings.bots.owner', { id: title }) : title }}
              <input
                v-model="draft[field]"
                :type="field === 'appId' || field === 'ownerId' ? 'text' : 'password'"
                :pattern="canBind && field === 'ownerId' ? undefined : '\\S+'"
                autocomplete="off"
                spellcheck="false"
                :required="
                  !(canBind && field === 'ownerId') && !hasRemoteField(storedFields, field)
                "
                :placeholder="
                  canBind && field === 'ownerId'
                    ? t('settings.bots.bind.placeholder')
                    : hasRemoteField(storedFields, field)
                      ? t('settings.bots.keep')
                      : ''
                "
              />
            </label>
            <label v-if="draft.mode !== 'long' && draft.enabled">
              {{ t('settings.bots.port') }}
              <input v-model.number="port" type="number" min="1024" max="65535" required />
            </label>
          </div>
          <p v-if="canBind || hasConnection(draft)">
            {{ t('settings.bots.longHint.' + draft.platform) }}
          </p>
          <template v-if="draft.mode !== 'long' && draft.enabled">
            <p v-if="['webhook', 'telegram', 'discord'].includes(draft.platform)">
              {{ t('settings.bots.botHint.' + draft.platform) }}
            </p>
            <div class="callback">
              <span>{{ t('settings.bots.callback') }}</span>
              <code>http://127.0.0.1:{{ port }}/bots/{{ draft.platform }}</code>
              <p>{{ t('settings.bots.proxy') }}</p>
            </div>
          </template>
          <template v-if="draft.notify">
            <template v-if="draft.outbound && needsBotDestination(draft)">
              <p>{{ t('settings.bots.separateDestination') }}</p>
              <BotNotificationFields
                v-model="draft.outbound"
                :saved="existing?.outbound"
                target-only
                @changed="changed"
              />
            </template>
            <p v-else>{{ t('settings.bots.directNotice') }}</p>
            <BotEventFields
              v-model:events="draft.events"
              v-model:include-preview="draft.includePreview"
            />
            <p>
              {{
                t(
                  draft.platform === 'qq' ? 'settings.bots.qqNotice' : 'settings.bots.savedTestHint'
                )
              }}
            </p>
          </template>
        </template>
        <BotNotificationFields
          v-else-if="channel"
          v-model="channel"
          :saved="channels.find((c) => c.id === channel?.id)"
          @changed="changed"
        />
        <template v-if="draft && canBind">
          <p>{{ t('settings.bots.bind.hint', { id: remoteFields(draft).ownerId }) }}</p>
          <p v-if="savedBot?.ownerId" class="warning">{{ t('settings.bots.bind.replace') }}</p>
          <p v-if="bindingError" class="error" role="alert">{{ t(bindingError) }}</p>
        </template>
        <div class="row footer">
          <button
            v-if="canBind"
            type="button"
            class="test"
            :class="{ primary: !draft?.ownerId?.trim() }"
            @click="bindBot"
          >
            {{ t(bindingError ? 'settings.bots.bind.retry' : 'settings.bots.bind.start') }}
          </button>
          <button v-if="channel" type="button" class="test" @click="test">
            {{ t(busy === 'test' ? 'settings.bots.testing' : 'settings.bots.test') }}
          </button>
          <button type="button" @click="cancel">{{ t('common.cancel') }}</button>
          <button
            type="submit"
            :class="{ primary: !needsOwner }"
            :disabled="needsFeature || needsOwner"
          >
            {{ t(busy === 'save' ? 'common.saving' : 'common.save') }}
          </button>
        </div>
      </fieldset>
    </form>
    <p v-if="notice" :role="failed ? 'alert' : 'status'" :class="failed ? 'error' : 'success'">
      {{ t(notice) }}
    </p>
  </section>
</template>

<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  botPlatforms,
  maxBotChannels,
  needsBotDestination,
  supportsBotBinding,
  type BotChannelInput,
  type BotChannelView,
  type BotPlatform,
  type RemoteBotView,
  type RemoteBotSettingsView
} from '@shared/bots'
import { useStudioI18n } from '../../composables/useStudioI18n'
import { promptConfirm } from '../../composables/useStudioPrompt'
import BotNotificationFields from './BotNotificationFields.vue'
import BotEventFields from './BotEventFields.vue'
import { canReuseBotSecret, useBotBinding } from './useBotBinding'
import {
  type BotDraft,
  botErrorKey,
  botForSave,
  botInput,
  canTestBot,
  changeRemoteMode,
  hasConnection,
  hasRemoteField,
  newBotChannel,
  newRemoteBot,
  remoteFields,
  remoteInput,
  remoteStatus
} from './botSettings'

const { t } = useStudioI18n()
const extraOpen = ref(false)
const channels = ref<BotChannelView[]>([])
const remote = ref<RemoteBotSettingsView>({ port: 8789, bots: [], listening: false })
const form = ref<HTMLFormElement>()
const draft = ref<BotDraft>()
const channel = ref<BotChannelInput>()
const port = ref(8789)
const dirty = ref(false)
const loaded = ref(false)
const busy = ref<'load' | 'save' | 'test'>()
const testing = ref<BotPlatform>()
const notice = ref('')
const failed = ref(false)
const active = ref(true)
const refreshFailed = ref(false)
const resetCredentials = ref(false)
const label = (platform: BotPlatform) => t('settings.bots.platform.' + platform)
const longLabel = (platform: BotPlatform) =>
  t(platform === 'telegram' ? 'settings.bots.polling' : 'settings.bots.long')
const savedBot = computed(() => remote.value.bots.find((b) => b.platform === draft.value?.platform))
const existing = computed(() => (resetCredentials.value ? undefined : savedBot.value))
const canBind = computed(() => !!draft.value && supportsBotBinding(draft.value))
const needsOwner = computed(() => canBind.value && !draft.value?.ownerId.trim())
const storedFields = computed(() =>
  canBind.value && draft.value && !canReuseBotSecret(draft.value, existing.value)
    ? undefined
    : existing.value
)
const {
  session,
  active: bindingActive,
  cancelling,
  error: bindingError,
  copyStatus,
  remaining,
  start: startBinding,
  copy,
  cancel: cancelBinding,
  dispose: disposeBinding
} = useBotBinding(async () => {
  reset()
  await load()
  notice.value = loaded.value ? 'settings.bots.bind.success' : 'settings.bots.bind.refreshFailed'
})
const needsFeature = computed(
  () =>
    !!draft.value &&
    !existing.value &&
    !draft.value.enabled &&
    !draft.value.notify &&
    needsBotDestination(draft.value)
)
const callbacks = computed(() => remote.value.bots.filter((b) => b.mode !== 'long' && b.enabled))
const available = computed(() =>
  botPlatforms.filter((p) => !remote.value.bots.some((b) => b.platform === p))
)
watch([draft, () => draft.value?.notify], () => {
  const bot = draft.value
  if (bot?.notify && needsBotDestination(bot) && !bot.outbound) {
    bot.outbound = newBotChannel(bot.platform, label(bot.platform))
  }
})

async function run(action: 'load' | 'save' | 'test', perform: () => Promise<void>) {
  if (busy.value) return
  busy.value = action
  notice.value = ''
  failed.value = false
  try {
    await perform()
  } catch (error) {
    failed.value = true
    notice.value = botErrorKey(error)
  } finally {
    busy.value = undefined
    testing.value = undefined
  }
}
function load() {
  return run('load', async () => {
    loaded.value = false
    const [bots, extra] = await Promise.all([
      window.studio.getRemoteBots(),
      window.studio.getBotChannels()
    ])
    remote.value = bots
    channels.value = extra
    extraOpen.value = extra.length > 0
    loaded.value = true
  })
}
onMounted(load)
onActivated(() => {
  active.value = true
})
onDeactivated(() => {
  active.value = false
  if (bindingActive.value) void cancelBinding()
})
onBeforeUnmount(disposeBinding)

// The settings overlay keeps this panel alive when another tab is visible.
// Invalidate any outstanding poll before editing or saving a configuration.
watch(
  () =>
    active.value &&
    loaded.value &&
    !draft.value &&
    !channel.value &&
    !busy.value &&
    remote.value.bots.some(hasConnection),
  (poll, _, onCleanup) => {
    refreshFailed.value = false
    if (!poll) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      if (!document.hidden) {
        try {
          const result = await window.studio.getRemoteBots()
          if (stopped) return
          remote.value = result
          refreshFailed.value = false
        } catch {
          if (!stopped) refreshFailed.value = true
        }
      }
      if (!stopped) timer = setTimeout(refresh, 3000)
    }
    timer = setTimeout(refresh, 3000)
    onCleanup(() => {
      stopped = true
      clearTimeout(timer)
    })
  },
  { flush: 'sync' }
)

function changed() {
  dirty.value = true
  notice.value = ''
  bindingError.value = ''
}
function reset() {
  disposeBinding()
  dirty.value = false
  resetCredentials.value = false
  draft.value = undefined
  channel.value = undefined
  notice.value = ''
}
function canLeave() {
  if (busy.value === 'save' || session.value?.status === 'saving') return false
  if (bindingActive.value) void cancelBinding()
  return (
    !dirty.value ||
    promptConfirm({
      title: t('settings.section.bots'),
      message: t('settings.bots.leave'),
      confirmLabel: t('settings.bots.discard')
    })
  )
}
// Settings is an overlay in App.vue, outside RouterView. Keep this guard through tab switches.
const removeGuard = useRouter().beforeEach((to) => to.name === 'settings' || canLeave())
onBeforeUnmount(removeGuard)
async function cancel() {
  if (await canLeave()) reset()
}
function editBot(platform: BotPlatform) {
  reset()
  port.value = remote.value.port
  const bot = remote.value.bots.find((b) => b.platform === platform)
  draft.value = bot ? remoteInput(bot) : newRemoteBot(platform)
}
function editChannel(platform: BotPlatform, saved?: BotChannelView) {
  reset()
  channel.value = saved ? botInput(saved) : newBotChannel(platform, label(platform))
}

function changeConnection(event: Event) {
  if (!draft.value) return
  const mode = (event.target as HTMLSelectElement).value === 'long' ? 'long' : 'callback'
  resetCredentials.value = !!existing.value || resetCredentials.value
  draft.value = changeRemoteMode(draft.value, mode)
  port.value = remote.value.port
  changed()
}

function retry() {
  void run('save', async () => {
    remote.value = await window.studio.saveRemoteBots({
      port: remote.value.port,
      bots: remote.value.bots.map(remoteInput)
    })
  })
}

function validForm() {
  if (needsFeature.value || !form.value?.reportValidity()) return false
  if (
    (draft.value?.notify && !draft.value.events.length) ||
    (channel.value && !channel.value.events.length)
  ) {
    failed.value = true
    notice.value = 'settings.bots.chooseEvent'
    return false
  }
  return true
}
function testSaved(platform: BotPlatform) {
  void run('test', async () => {
    testing.value = platform
    await window.studio.testBotNotification(platform)
    notice.value = 'settings.bots.sent'
  })
}
function bindBot() {
  if (busy.value || !draft.value || !canBind.value || !validForm()) return
  notice.value = ''
  void startBinding(draft.value, existing.value)
}
function test() {
  if (!validForm() || !channel.value) return
  const input = botInput(channel.value)
  void run('test', async () => {
    await window.studio.testBotChannel(input)
    notice.value = 'settings.bots.sent'
  })
}
function save() {
  if (bindingActive.value || needsOwner.value || !validForm()) return
  if (draft.value) {
    const input = botForSave(draft.value, existing.value)
    const bots = remote.value.bots.map(remoteInput)
    const index = bots.findIndex((b) => b.platform === input.platform)
    bots[index < 0 ? bots.length : index] = input
    void run('save', async () => {
      remote.value = await window.studio.saveRemoteBots({
        port: input.mode !== 'long' && input.enabled ? port.value : remote.value.port,
        bots
      })
      reset()
      notice.value = 'settings.bots.remoteSaved'
    })
    return
  }
  if (!channel.value) return
  const input = botInput(channel.value)
  const list = channels.value.map(botInput)
  const index = list.findIndex((c) => c.id === input.id)
  list[index < 0 ? list.length : index] = input
  void run('save', async () => {
    channels.value = await window.studio.saveBotChannels(list)
    reset()
    notice.value = input.enabled ? 'settings.bots.saved' : 'settings.bots.savedDisabled'
  })
}
async function remove(item: RemoteBotView | BotChannelView) {
  const name = 'id' in item ? item.name : label(item.platform)
  const ok = await promptConfirm({
    title: t('common.delete'),
    message: t('id' in item ? 'settings.bots.remove' : 'settings.bots.remoteRemove', { name }),
    confirmLabel: t('common.delete')
  })
  if (!ok) return
  await run('save', async () => {
    if (!('id' in item)) {
      const bots = remote.value.bots.filter((b) => b.platform !== item.platform).map(remoteInput)
      remote.value = await window.studio.saveRemoteBots({ port: remote.value.port, bots })
      notice.value = 'settings.bots.remoteRemoved'
    } else {
      channels.value = await window.studio.saveBotChannels(
        channels.value.filter((c) => c.id !== item.id).map(botInput)
      )
      notice.value = 'settings.bots.removed'
    }
  })
}
</script>

<style scoped>
.row,
.bots :deep(.check) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.flags {
  margin-top: 4px;
  gap: 5px 14px;
}
.switches {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr));
  gap: 10px;
}
.switches .check {
  padding: 12px;
  justify-content: space-between;
  cursor: pointer;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--panel-inset);
}
.switches .selected {
  border-color: var(--accent-45);
  background: var(--accent-08);
}
.switches input[role='switch'] {
  cursor: pointer;
  appearance: none;
  width: 34px;
  max-width: none;
  height: 20px;
  border-radius: 10px;
  background: var(--text-muted);
  padding: 3px;
}
.switches input[role='switch']::after {
  content: '';
  display: block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--on-accent);
}
.switches input[role='switch']:checked {
  background: var(--accent);
}
.switches input[role='switch']:checked::after {
  transform: translateX(14px);
}
.switches input[role='switch']:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
.bots :deep(h2) {
  font-size: 14px;
}
.bots :deep(p),
.bots :deep(span),
summary {
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
}
.bots :deep(.warning),
.bots .retrying {
  color: var(--warning);
}
.bots .success,
.bots .connected {
  color: var(--success);
}
.bots .error {
  color: var(--danger-muted);
}
.platforms,
.fields {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
}
fieldset,
.callback,
.bots :deep(label:not(.check)) {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
fieldset {
  border: 0;
  gap: 12px;
}
article,
.callback {
  background: var(--panel-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 10px;
}
summary {
  cursor: pointer;
}
details p {
  white-space: pre-line;
  user-select: text;
}
.extra {
  border-top: 1px solid var(--border);
  padding-top: 12px;
}
.extra summary {
  color: var(--text);
  font-weight: 600;
}
.extra > :not(summary) {
  margin-top: 10px;
}
.identity {
  flex: 1 1 190px;
  overflow-wrap: anywhere;
}
.binding {
  display: grid;
  gap: 12px;
  overflow-wrap: anywhere;
}
.pairing-code {
  padding: 12px;
  background: var(--accent-08);
  border: 1px solid var(--accent-45);
  border-radius: var(--radius);
}
.pairing-code code {
  flex: 1 1 auto;
  font-size: 16px;
  letter-spacing: 0.04em;
  user-select: all;
}
code {
  user-select: text;
  overflow-wrap: anywhere;
}
.footer {
  justify-content: flex-end;
}
.test {
  margin-right: auto;
}
</style>
