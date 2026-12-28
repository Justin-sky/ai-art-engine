<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue'
import {
  accountAgentIds,
  type AccountAgentId,
  type AgentAccountStatus,
  type AgentLoginResult
} from '@shared/agentAccountStatus'
import type { AgentWorkflow, WorkflowAgent, WorkflowPermission } from '@shared/agentWorkflow'
import { externalIds } from '@shared/agents'
import type { ChatMsg } from '../composables/useChatHistory'
import { useStudioI18n } from '../composables/useStudioI18n'
import type { ChatModelChoice } from '../features/chat/modelThinking'
import { agentNames } from '../features/chat/agents'
import {
  draftHandoff,
  handoffPreview,
  quotaCountdown,
  quotaDuration,
  remainingPercent
} from '../features/chat/localAgents'
import { localAgentLabels } from '../i18n/locales/localAgents'

const props = defineProps<{
  messages: ChatMsg[]
  workflow?: AgentWorkflow
  busy: boolean
  workspace: string
  models: ChatModelChoice[]
  draft: string
  initial?: WorkflowAgent
}>()
const emit = defineEmits<{
  close: []
  templates: []
  apply: [flow: AgentWorkflow]
  detected: [row: AgentAccountStatus]
}>()
const { locale } = useStudioI18n()
const l = computed(() => localAgentLabels(locale.value))
const dialog = ref<HTMLDialogElement>()
const handoff = ref(!!props.initial)
const agent = ref<WorkflowAgent>(props.initial || 'codex')
const recipients: WorkflowAgent[] = ['pi', ...externalIds]
const names = { ...agentNames, gemini: 'Gemini CLI' }
const rows = ref<Partial<Record<AccountAgentId, AgentAccountStatus>>>({})
const loading = ref(new Set<AccountAgentId>())
const failed = ref(new Set<AccountAgentId>())
const logins = ref<Partial<Record<AccountAgentId, AgentLoginResult | 'pending'>>>({})
const recheck = new Set<AccountAgentId>()
let disposed = false
const now = ref(Date.now())
const active = ref<AccountAgentId>()
const lastReset = new Map<AccountAgentId, number>()
const task = ref(props.draft.trim().slice(0, 4000))
const context = ref(handoffPreview(props.messages, props.workflow))
const model = ref('')
const manualId = ref('')
const error = ref('')
const review = ref(false)
const permission = ref<WorkflowPermission | ''>('')
const choice = computed(() =>
  agent.value === 'pi' ? props.models.find((x) => x.key === model.value) : undefined
)
const selected = computed(() => (agent.value === 'pi' ? undefined : rows.value[agent.value]))
const externalChoices = computed(() => selected.value?.models ?? [])
const queryingModels = ref(new Set<AccountAgentId>())
async function readModels(id: AccountAgentId) {
  const row = rows.value[id]
  if (
    id === 'gemini' ||
    !row?.available ||
    row.models.length ||
    queryingModels.value.has(id) ||
    row.auth === 'signed-out'
  )
    return
  queryingModels.value.add(id)
  try {
    const models = await window.studio.listAgentModels(id)
    if (models.length && rows.value[id] === row) {
      row.models = models
      emit('detected', row)
    }
  } catch {
    // Manual model entry remains available if the separate catalog query fails.
  } finally {
    queryingModels.value.delete(id)
  }
}
// Some accounts return a catalog over ACP even when the usage endpoint denies access.
watch([active, handoff, agent, () => rows.value.antigravity?.checkedAt], () => {
  const id = handoff.value ? agent.value : active.value
  if (id && id !== 'pi') void readModels(id)
})
const currentModel = computed(
  () =>
    choice.value?.id ||
    (model.value === ':manual' ? manualId.value.trim() : model.value) ||
    undefined
)
const missing = computed(
  () => agent.value !== 'pi' && (!props.workspace || selected.value?.available === false)
)
function transfer(id: AccountAgentId, modelId = '') {
  if (id === 'gemini') return
  agent.value = id
  handoff.value = true
  model.value = modelId
  manualId.value = ''
}
watch(
  agent,
  () => {
    model.value = ''
    manualId.value = ''
    permission.value = ''
    error.value = ''
  },
  { flush: 'sync' }
)
function create() {
  if (props.busy || missing.value) return
  const w = draftHandoff({
    agent: agent.value,
    model: currentModel.value,
    providerId: choice.value?.providerId,
    task: task.value,
    context: context.value,
    review: review.value,
    permission: permission.value || undefined
  })
  if (!w) {
    error.value = l.value.invalid
    return
  }
  emit('apply', w)
}
async function load(id: AccountAgentId, force = false) {
  if (loading.value.has(id)) return
  loading.value.add(id)
  failed.value.delete(id)
  const loginState = logins.value[id]
  try {
    const response = await window.studio.getAgentAccountStatus(id, force)
    if (disposed) return
    if (response?.id !== id) throw new Error('Unexpected client')
    rows.value[id] = response
    if (
      loginState === logins.value[id] &&
      (loginState === 'closed' ||
        (loginState === 'opened' && response.auth === 'signed-in') ||
        loginState === 'failed' ||
        loginState === 'unavailable')
    )
      delete logins.value[id]
    emit('detected', response)
  } catch {
    failed.value.add(id)
  } finally {
    loading.value.delete(id)
    if (recheck.delete(id) && !disposed) void load(id, true)
  }
}
function waitingForLogin(id: AccountAgentId) {
  return logins.value[id] === 'pending' || logins.value[id] === 'opened'
}
function finishLogin(id: AccountAgentId) {
  // Detached terminals have no exit signal. Stop checking on focus once the user is done.
  if (logins.value[id] === 'opened') delete logins.value[id]
  void load(id, true)
}
async function login(id: AccountAgentId) {
  if (!rows.value[id]?.available || loading.value.has(id) || logins.value[id] === 'pending') return
  logins.value[id] = 'pending'
  try {
    const result = await window.studio.loginAgent(id)
    if (disposed) return
    logins.value[id] = result
    if (result === 'closed') {
      // A focus-triggered check may have started before the terminal finished.
      if (loading.value.has(id)) recheck.add(id)
      else void load(id, true)
    }
  } catch {
    // IPC errors may contain terminal output. Only display a local, generic message.
    if (!disposed) logins.value[id] = 'failed'
  }
}
function onFocus() {
  for (const id of accountAgentIds) {
    if (waitingForLogin(id)) void load(id, true)
  }
}
function reload(force: boolean) {
  for (const id of accountAgentIds) void load(id, force)
}
let timer: ReturnType<typeof setInterval>
function tick() {
  now.value = Date.now()
  for (const id of accountAgentIds) {
    const row = rows.value[id]
    if (!row || loading.value.has(id)) continue
    const expired = Math.max(
      0,
      ...row.windows.map((w) => (w.resetsAt && w.resetsAt <= now.value ? w.resetsAt : 0))
    )
    if (expired && expired !== (lastReset.get(id) ?? 0)) {
      lastReset.set(id, expired)
      void load(id, true)
    } else if (now.value - row.checkedAt > 300000 && !failed.value.has(id)) void load(id, true)
  }
}
onMounted(() => {
  dialog.value?.showModal()
  window.addEventListener('focus', onFocus)
  reload(false)
  timer = setInterval(tick, 1000)
})
onBeforeUnmount(() => {
  disposed = true
  window.removeEventListener('focus', onFocus)
  clearInterval(timer)
})
function status(r: AgentAccountStatus) {
  if (!r.available) return l.value.absent
  if (r.auth === 'signed-out') return l.value.signedOut
  if (r.auth === 'signed-in') return l.value.signedIn
  return l.value.installed + ' · ' + l.value.auth + ' ' + l.value.unknown
}
function quota(r: AgentAccountStatus) {
  return {
    available: '',
    ineligible: l.value.ineligible,
    unsupported: l.value.unsupported,
    timeout: l.value.timeout,
    unavailable: l.value.unavailable
  }[r.quota]
}
const hints: Record<AccountAgentId, string> = {
  codex: 'codex login',
  antigravity: 'agy login',
  claude: 'claude auth login',
  gemini: 'gemini',
  opencode: 'opencode auth login'
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="agent-hub"
      :aria-label="l.title"
      @cancel.prevent="emit('close')"
      @click.self="emit('close')"
    >
      <section class="wrap">
        <header>
          <b>{{ l.title }}</b>
          <button type="button" class="close" :aria-label="l.close" @click="emit('close')">
            ×
          </button>
        </header>
        <nav>
          <button :aria-pressed="!handoff" @click="handoff = false">{{ l.clients }}</button>
          <button :aria-pressed="handoff" @click="handoff = true">{{ l.handoff }}</button>
          <button @click="emit('templates')">{{ l.templates }}</button>
        </nav>
        <section v-if="!handoff" class="body">
          <div class="intro">
            <span>{{ l.check }}</span
            ><button :disabled="loading.size === accountAgentIds.length" @click="reload(true)">
              {{ l.all }}
            </button>
          </div>
          <article v-for="id in accountAgentIds" :key="id" :data-client="id">
            <div class="line">
              <button
                class="client"
                :aria-expanded="active === id"
                @click="active = active === id ? undefined : id"
              >
                <i
                  :class="{
                    good: rows[id]?.available,
                    warn: rows[id]?.quota === 'ineligible' || rows[id]?.auth === 'signed-out'
                  }"
                />
                <strong>{{ names[id] }}</strong>
                <span v-if="rows[id]?.version">v{{ rows[id]?.version }}</span>
                <span>{{
                  loading.has(id)
                    ? l.checking
                    : failed.has(id)
                      ? l.failed
                      : rows[id]
                        ? status(rows[id]!)
                        : ''
                }}</span>
                <span v-if="rows[id]?.models.length"
                  >{{ rows[id]?.models.length }} {{ l.counts }}</span
                >
                <span class="end">{{ active === id ? '−' : '+' }}</span>
              </button>
              <button
                v-if="rows[id]?.available"
                type="button"
                class="login"
                :aria-label="l.login + ' ' + names[id]"
                :title="rows[id]?.auth === 'signed-in' ? l.reauthorize : l.loginHint"
                :disabled="loading.has(id) || logins[id] === 'pending'"
                @click="login(id)"
              >
                {{ l.login }}
              </button>
              <button
                :aria-label="l.refresh + ' ' + names[id]"
                :title="l.refresh"
                :disabled="loading.has(id)"
                @click="load(id, true)"
              >
                ↻
              </button>
            </div>
            <div v-if="rows[id] && !rows[id]?.available" class="info">{{ l.install }}</div>
            <div v-else-if="logins[id]" class="login-note" role="status">
              <template v-if="waitingForLogin(id)">
                <span>
                  {{ l.loginHint }}
                  <template v-if="id === 'gemini'">{{ l.geminiLogin }}</template>
                </span>
                <button type="button" :disabled="loading.has(id)" @click="finishLogin(id)">
                  {{ l.loginRefresh }}
                </button>
              </template>
              <span v-else-if="logins[id] === 'closed'">{{ l.loginClosed }}</span>
              <span v-else class="warn">
                {{
                  logins[id] === 'failed'
                    ? l.loginFailed
                    : rows[id]?.transport === 'acp'
                      ? l.acpOnly
                      : l.install
                }}
              </span>
            </div>
            <div
              v-if="rows[id]?.available && (active === id || logins[id] === 'failed')"
              class="info"
            >
              {{ l.fallback }} <code>{{ hints[id] }}</code>
              <template v-if="id === 'gemini' && !waitingForLogin(id)">{{
                l.geminiLogin
              }}</template>
            </div>
            <template v-if="rows[id]?.available">
              <div v-for="(w, k) in rows[id]?.windows" :key="k" class="quota">
                <span>{{
                  [w.group, quotaDuration(w.windowMinutes, /^en/i.test(locale))]
                    .filter(Boolean)
                    .join(' · ')
                }}</span>
                <div class="meter">
                  <span
                    v-if="remainingPercent(w) !== undefined"
                    :class="{ low: remainingPercent(w)! <= 15 }"
                    :style="{ width: remainingPercent(w) + '%' }"
                  />
                </div>
                <b
                  >{{
                    remainingPercent(w) === undefined
                      ? (w.remaining ?? '—')
                      : remainingPercent(w) + '%'
                  }}
                  {{ l.remaining }}</b
                >
                <small :title="w.resetsAt ? new Date(w.resetsAt).toLocaleString() : ''">{{
                  w.resetsAt
                    ? w.resetsAt <= now
                      ? l.pending
                      : quotaCountdown(w.resetsAt, now) + ' ' + l.reset
                    : l.noWindow
                }}</small>
              </div>
              <div
                v-if="rows[id]?.quota !== 'available'"
                class="info"
                :class="{ warn: rows[id]?.quota === 'ineligible' }"
              >
                {{ quota(rows[id]!) }}
              </div>
            </template>
            <div v-if="active === id && rows[id]" class="detail">
              <div>
                {{
                  [
                    rows[id]?.transport?.toUpperCase(),
                    rows[id]?.plan,
                    l.updated + ' ' + new Date(rows[id]!.checkedAt).toLocaleTimeString()
                  ]
                    .filter(Boolean)
                    .join(' · ')
                }}
              </div>
              <p v-if="id === 'gemini'">{{ l.clientOnly }}</p>
              <template v-if="rows[id]?.available">
                <div class="choices">
                  <button
                    v-for="m in rows[id]?.models"
                    :key="m"
                    :disabled="id === 'gemini'"
                    @click="transfer(id, m)"
                  >
                    {{ m }}
                  </button>
                  <span v-if="!rows[id]?.models.length">{{
                    queryingModels.has(id) ? l.checking : l.noModels
                  }}</span>
                </div>
                <button v-if="id !== 'gemini'" class="send" @click="transfer(id)">
                  {{ l.pass }} →
                </button>
              </template>
            </div>
          </article>
        </section>
        <form v-else class="body" @submit.prevent="create">
          <div class="inputs">
            <label
              >{{ l.recipient
              }}<select v-model="agent">
                <option v-for="id in recipients" :key="id" :value="id">{{ names[id] }}</option>
              </select></label
            >
            <label
              >{{ l.model
              }}<select v-model="model">
                <option value="">{{ agent === 'pi' ? l.current : l.default }}</option>
                <template v-if="agent === 'pi'"
                  ><option v-for="m in models" :key="m.key" :value="m.key">
                    {{ m.providerLabel }} · {{ m.label }}
                  </option></template
                >
                <template v-else
                  ><option v-for="id in externalChoices" :key="id">{{ id }}</option>
                  <option value=":manual">{{ l.manual }}</option></template
                >
              </select></label
            >
            <label
              >{{ l.permission
              }}<select v-model="permission">
                <option value="">{{ agent === 'pi' ? l.inherit : l.confirm }}</option>
                <option v-if="agent === 'pi'" value="confirm">{{ l.confirm }}</option>
                <option value="read-only">{{ l.read }}</option>
              </select></label
            >
          </div>
          <input
            v-if="model === ':manual'"
            v-model="manualId"
            :placeholder="l.manual"
            maxlength="128"
            required
          />
          <label
            >{{ l.task
            }}<textarea
              v-model="task"
              rows="3"
              :placeholder="l.taskHint"
              maxlength="4000"
              required
            />
          </label>
          <div class="line">
            <strong>{{ l.context }}</strong
            ><button
              type="button"
              class="end"
              @click="context = handoffPreview(messages, workflow)"
            >
              {{ l.history }}</button
            ><button type="button" @click="context = ''">{{ l.clear }}</button>
          </div>
          <textarea v-model="context" :aria-label="l.context" rows="7" maxlength="16000" />
          <small>{{ l.hint }}</small>
          <label class="review"><input v-model="review" type="checkbox" />{{ l.review }}</label>
          <small v-if="workflow" class="warn">{{ l.replaced }}</small>
          <p v-if="busy || missing || error" class="warn">
            {{ busy ? l.busy : missing ? (!workspace ? l.local : l.absent) : error }}
          </p>
          <footer>
            <button type="button" @click="emit('close')">{{ l.dismiss }}</button
            ><button
              type="submit"
              class="send"
              :disabled="
                busy || missing || !task.trim() || (model === ':manual' && !manualId.trim())
              "
            >
              {{ l.go }} →
            </button>
          </footer>
        </form>
      </section>
    </dialog>
  </Teleport>
</template>

<style scoped>
.agent-hub {
  color: var(--text);
  background: var(--bg-panel);
  border: 1px solid var(--border);
  padding: 0;
  border-radius: 14px;
  width: min(690px, 94vw);
  max-width: none;
  max-height: none;
  box-shadow: 0 22px 72px #0005;
  font: 13px/1.5 var(--font);
  margin: auto;
}
.agent-hub::backdrop {
  background: #080d1885;
}
.wrap {
  display: flex;
  flex-direction: column;
  max-height: 90vh;
}
header,
nav,
.line,
.intro,
footer,
.review,
.client {
  display: flex;
  gap: 8px;
  align-items: center;
}
header,
.intro {
  justify-content: space-between;
}
header {
  padding: 14px 20px 8px;
  font-size: 16px;
}
nav {
  padding: 0 18px;
  border-bottom: 1px solid var(--border);
}
button {
  cursor: pointer;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 5px 9px;
  white-space: nowrap;
}
button:hover {
  background: var(--bg-hover);
}
button:disabled {
  opacity: 0.55;
  cursor: default;
}
nav button {
  padding: 10px 6px;
  color: var(--text-muted);
  border-radius: 0;
  border-bottom: 2px solid transparent;
}
nav button[aria-pressed='true'] {
  color: var(--accent);
  border-bottom-color: currentColor;
}
.body {
  padding: 16px 20px;
  min-height: 0;
  overflow: auto;
}
article {
  border: 1px solid var(--border);
  border-radius: 9px;
  margin: 10px 0;
  padding: 7px 10px;
}
.client {
  min-width: 0;
  flex: 1;
  flex-wrap: wrap;
  text-align: left;
  padding: 6px;
  white-space: normal;
}
i {
  display: block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-muted);
}
i.good,
.meter span {
  background: var(--success);
}
i.warn,
.meter span.low {
  background: var(--warning);
}
span,
small,
.info,
.detail,
.intro {
  font-size: 12px;
  color: var(--text-muted);
}
.warn {
  color: var(--warning);
}
.end {
  margin-left: auto;
}
.quota {
  display: grid;
  grid-template-columns: minmax(80px, 1.4fr) minmax(58px, 1fr) auto minmax(106px, 1fr);
  align-items: center;
  gap: 11px;
  font-size: 12px;
  margin: 5px 8px;
  font-variant-numeric: tabular-nums;
}
.quota small {
  text-align: right;
}
.meter,
.meter span {
  height: 6px;
  border-radius: 4px;
}
.meter {
  overflow: hidden;
  background: var(--border);
}
.meter span {
  display: block;
}
.info,
.detail {
  padding: 4px 6px;
}
.login,
.login-note button {
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}
.login-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  padding: 6px 8px;
  margin: 3px 0;
  background: var(--bg-hover);
  border-radius: 6px;
}
.login-note span {
  flex: 1 1 230px;
  overflow-wrap: anywhere;
}
.login-note button {
  background: var(--bg-panel);
}
.detail {
  margin: 6px 0 0;
  border-top: 1px solid var(--border);
  padding-top: 10px;
}
.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  max-height: 165px;
  overflow: auto;
  margin: 10px 0;
}
.choices button,
code {
  background: var(--bg-hover);
  color: var(--text);
  white-space: normal;
  overflow-wrap: anywhere;
}
.inputs {
  display: grid;
  grid-template-columns: 1fr 1.4fr 1fr;
  gap: 10px;
}
label {
  display: block;
  min-width: 0;
  margin: 3px 0 15px;
}
label.review {
  display: flex;
  margin: 12px 0;
}
select,
textarea,
input:not([type='checkbox']) {
  display: block;
  width: 100%;
  border: 1px solid var(--border);
  font: inherit;
  color: var(--text);
  background: var(--graph-bg);
  padding: 8px;
  border-radius: 6px;
  resize: vertical;
  box-sizing: border-box;
  margin-top: 5px;
}
input:not([type='checkbox']) {
  margin: 0 0 10px;
}
footer {
  margin-top: 12px;
  justify-content: flex-end;
}
button.send {
  background: var(--accent);
  color: var(--bg-panel);
  font-weight: 600;
  padding: 7px 14px;
}
.close {
  font-size: 20px;
  line-height: 1;
}
@media (max-width: 560px) {
  .inputs {
    grid-template-columns: 1fr;
    gap: 0;
  }
  .quota {
    grid-template-columns: 1fr 1fr;
  }
  .body {
    padding: 12px;
  }
  nav {
    gap: 2px;
    overflow: auto;
  }
}
</style>
