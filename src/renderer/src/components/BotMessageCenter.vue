<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { botPlatforms, type BotMessage, type BotPlatform } from '@shared/bots'
import { useStudioI18n } from '../composables/useStudioI18n'
import { useSettingsPanelNavigator } from '../composables/useSettingsPanelNavigator'
import { filterBotMessages, type BotMessageFilter } from '../features/chat/botMessages'
import SettingsGearIcon from './icons/SettingsGearIcon.vue'

const emit = defineEmits<{ close: [] }>()
const { t, locale } = useStudioI18n()
const { openSettingsPanel } = useSettingsPanelNavigator()
const dialog = ref<HTMLDialogElement>()
const list = ref<HTMLElement>()
const messages = shallowRef<BotMessage[]>([])
const tabs = ['all', ...botPlatforms] as const
const platform = ref<BotPlatform | 'all'>('all')
const filter = ref<BotMessageFilter>('all')
const query = ref('')
const loading = ref(true)
const error = ref('')
const confirming = ref(false)
const clearing = ref(false)
const page = ref(1)
const pageSize = 60
const visible = computed(() =>
  filterBotMessages(messages.value, platform.value, filter.value, query.value)
)
const pages = computed(() => Math.max(1, Math.ceil(visible.value.length / pageSize)))
const pageItems = computed(() =>
  visible.value.slice((page.value - 1) * pageSize, page.value * pageSize)
)
watch(pages, (total) => {
  page.value = Math.min(page.value, total)
})
const time = computed(
  () =>
    new Intl.DateTimeFormat(locale.value, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
)
const msg = (key: string) => t('settings.bots.messages.' + key)
const platformLabel = (id: BotPlatform | 'all') =>
  id === 'all' ? msg('all') : t('settings.bots.platform.' + id)
let unsubscribe: (() => void) | undefined
let revision = 0

async function refresh() {
  const current = ++revision
  try {
    const result = await window.studio.getBotMessages()
    if (current !== revision) return
    messages.value = result
    error.value = ''
  } catch {
    if (current === revision) error.value = 'error'
  } finally {
    if (current === revision) loading.value = false
  }
}

onMounted(() => {
  dialog.value?.showModal()
  unsubscribe = window.studio.onBotMessagesChanged?.(refresh)
  void refresh()
})
onBeforeUnmount(() => {
  revision++
  unsubscribe?.()
  dialog.value?.close()
})
watch([platform, filter, query], () => {
  confirming.value = false
  page.value = 1
  if (list.value) list.value.scrollTop = 0
})
watch(page, () => {
  if (list.value) list.value.scrollTop = 0
})

function reset() {
  platform.value = 'all'
  filter.value = 'all'
  query.value = ''
}
function configure() {
  emit('close')
  void openSettingsPanel('bots')
}
function dismiss() {
  if (confirming.value) confirming.value = false
  else emit('close')
}
async function clear() {
  if (!confirming.value || clearing.value) return
  clearing.value = true
  try {
    await window.studio.clearBotMessages()
    messages.value = []
    reset()
    await refresh()
  } catch {
    error.value = 'clearFailed'
  } finally {
    clearing.value = confirming.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="bot-center"
      :aria-label="msg('title')"
      @keydown.stop
      @cancel.prevent="dismiss"
      @click.self="dismiss"
    >
      <div class="frame">
        <header>
          <h2>{{ msg('title') }}</h2>
          <button type="button" class="configure" @click="configure">
            <SettingsGearIcon :size="15" />
            {{ msg('connect') }}
          </button>
          <button
            type="button"
            class="close"
            :aria-label="t('common.close')"
            @click="emit('close')"
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="m3 3 10 10M13 3 3 13" />
            </svg>
          </button>
        </header>
        <nav :aria-label="msg('all')">
          <button
            v-for="tab in tabs"
            :key="tab"
            type="button"
            :aria-pressed="platform === tab"
            @click="platform = tab"
          >
            {{ platformLabel(tab) }}
          </button>
        </nav>
        <div v-if="messages.length" class="filters">
          <input
            v-model="query"
            type="search"
            :aria-label="msg('search')"
            :placeholder="msg('search')"
          />
          <select v-model="filter" :aria-label="msg('filter')">
            <option value="all">{{ msg('every') }}</option>
            <option value="in">{{ msg('incoming') }}</option>
            <option value="out">{{ msg('outgoing') }}</option>
            <option value="failed">{{ msg('failures') }}</option>
          </select>
          <span>{{ t('settings.bots.messages.count', { count: visible.length }) }}</span>
        </div>
        <div v-if="error" class="error" role="alert">
          {{ msg(error) }}
          <button type="button" @click="refresh">{{ t('settings.bots.retry') }}</button>
        </div>
        <div v-if="loading" class="empty" role="status">{{ msg('loading') }}</div>
        <ol v-else-if="visible.length" ref="list" tabindex="0">
          <li v-for="item in pageItems" :key="item.id">
            <div
              class="direction"
              :class="item.direction"
              :title="msg(item.direction === 'in' ? 'incoming' : 'outgoing')"
            >
              <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
                <path d="M3 13 13 3m-8 0h8v8" />
              </svg>
            </div>
            <div class="body">
              <div class="meta">
                <strong>{{ platformLabel(item.platform) }}</strong>
                <span v-if="item.channel" class="channel" :title="item.channel">{{
                  item.channel
                }}</span>
                <span>{{ msg('kind.' + item.kind) }}</span>
                <span class="status" :class="item.status">{{ msg('status.' + item.status) }}</span>
                <time :datetime="new Date(item.createdAt).toISOString()">{{
                  time.format(item.createdAt)
                }}</time>
              </div>
              <p dir="auto">{{ item.text }}</p>
            </div>
          </li>
        </ol>
        <div v-else-if="messages.length" class="empty">
          <strong>{{ msg('noMatch') }}</strong>
          <button type="button" @click="reset">{{ msg('reset') }}</button>
        </div>
        <div v-else-if="!error" class="empty">
          <svg viewBox="0 0 40 40" width="44" height="44" aria-hidden="true">
            <rect x="6" y="11" width="28" height="22" rx="7" />
            <path d="M20 11V5h-5M2 20v5m36-5v5M15 20v4m10-4v4" />
          </svg>
          <strong>{{ msg('empty') }}</strong>
          <p>{{ msg('setup') }}</p>
          <button type="button" class="primary" @click="configure">
            {{ t('settings.section.bots') }}
          </button>
        </div>
        <footer>
          <template v-if="confirming">
            <span role="alert">{{ msg('confirm') }}</span>
            <button type="button" class="danger" :disabled="clearing" @click="clear">
              {{ msg('confirmButton') }}
            </button>
            <button type="button" :disabled="clearing" @click="confirming = false">
              {{ t('common.cancel') }}
            </button>
          </template>
          <template v-else>
            <span>{{ msg('retention') }}</span>
            <template v-if="pages > 1">
              <button type="button" :disabled="page === 1" @click="page--">
                {{ msg('newer') }}
              </button>
              <span>{{ page }} / {{ pages }}</span>
              <button type="button" :disabled="page === pages" @click="page++">
                {{ msg('older') }}
              </button>
            </template>
            <button v-if="messages.length" type="button" @click="confirming = true">
              {{ msg('clear') }}
            </button>
          </template>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.bot-center {
  width: min(820px, 95vw);
  height: min(680px, 90vh);
  margin: auto;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--bg-panel);
  color: var(--text);
  box-shadow: 0 20px 72px var(--shadow);
  padding: 0;
}
.bot-center::backdrop {
  background: var(--overlay);
  backdrop-filter: blur(6px);
}
.frame {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 310px;
}
.bot-center svg {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linejoin: round;
  stroke-linecap: round;
}
header,
nav,
.filters,
footer,
.meta,
.configure,
.error {
  display: flex;
  align-items: center;
  gap: 10px;
}
header {
  padding: 18px 20px 14px;
}
h2 {
  flex: 1;
  font-size: 17px;
}
.close {
  display: grid;
  place-items: center;
  border: 0;
  background: transparent;
  padding: 7px;
  color: var(--text-muted);
}
nav {
  border-bottom: 1px solid var(--border);
  padding: 0 15px;
  gap: 4px;
  overflow-x: auto;
  flex-shrink: 0;
}
nav button {
  padding: 9px 10px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--text-muted);
  border-radius: 5px 5px 0 0;
  white-space: nowrap;
}
nav button[aria-pressed='true'] {
  color: var(--accent-fg);
  border-bottom-color: var(--accent);
}
.filters,
footer {
  padding: 12px 20px;
  font-size: 12px;
  color: var(--text-muted);
}
.filters input {
  flex: 1;
  min-width: 75px;
}
.filters select {
  width: auto;
}
ol {
  overflow: auto;
  flex: 1;
  padding: 0 20px;
  list-style: none;
}
li {
  display: flex;
  gap: 12px;
  padding: 15px 0;
  border-top: 1px solid var(--border);
  content-visibility: auto;
  contain-intrinsic-size: auto 84px;
}
.direction {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 10px;
  color: var(--accent-fg);
  background: var(--accent-12);
}
.direction.in {
  color: var(--success);
  background: color-mix(in srgb, var(--success) 12%, transparent);
}
.direction.in svg {
  transform: rotate(180deg);
}
.body {
  flex: 1;
  min-width: 0;
}
.meta {
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--text-muted);
  gap: 6px 10px;
}
strong {
  color: var(--text);
}
.channel {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 36%;
}
time {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}
.status {
  background: var(--wash-06);
  padding: 2px 7px;
  border-radius: 8px;
  font-size: 11px;
}
.failed,
.error {
  color: var(--danger-muted);
}
.error {
  padding: 12px 20px;
}
.sending {
  color: var(--warning);
}
.body p {
  margin-top: 6px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
.empty {
  margin: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 20px;
  color: var(--text-muted);
  text-align: center;
}
.empty strong {
  font-size: 16px;
}
.empty p {
  max-width: 380px;
  line-height: 1.6;
  margin-bottom: 6px;
}
footer {
  margin-top: auto;
  flex-wrap: wrap;
  border-top: 1px solid var(--border);
}
footer span {
  margin-right: auto;
}
</style>
