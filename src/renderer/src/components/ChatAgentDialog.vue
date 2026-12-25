<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  externalIds,
  isLocalClaude,
  validAgentPlan,
  type AgentCatalog,
  type AgentConnection,
  type AgentMember,
  type AgentPlan
} from '@shared/agents'
import { useStudioI18n } from '../composables/useStudioI18n'
import { agentDashboard, agentNames } from '../features/chat/agents'

const props = defineProps<{
  plan?: AgentPlan
  configureTeam?: boolean
  piReady: boolean
  workspace: string
  hasAttachments: boolean
}>()
const emit = defineEmits<{
  save: [plan?: AgentPlan]
  connection: [remote?: AgentCatalog['remote']]
  close: []
}>()
const { t } = useStudioI18n()
const tr = (key: string) => t('studio.chat.agents.' + key)
type Id = AgentMember['id']
const dialog = ref<HTMLDialogElement>()
const modes = ['single', 'multi', 'multi-rsi'] as const
const mode = ref<AgentPlan['mode']>(
  props.configureTeam && props.plan?.mode !== 'multi-rsi' ? 'multi' : (props.plan?.mode ?? 'single')
)
const selected = ref<Id[]>(props.plan?.members.map((m) => m.id) ?? ['pi'])
const models = ref<Record<string, string>>(
  Object.fromEntries(props.plan?.members.map((m) => [m.id, m.model ?? '']) ?? [])
)
const allowEdits = ref(props.plan?.allowEdits ?? false)
const remote = ref(!!props.plan?.remote)
const catalog = ref<AgentCatalog>({ agents: [] })
const busy = ref(false)
const error = ref('')
const url = ref('')
const token = ref('')
const project = ref(props.plan?.remote?.project || '')
const server = computed(() => catalog.value.remote)
const dashboard = computed(() => agentDashboard(server.value, server.value?.serverId))
const readOnly = computed(() => remote.value && server.value?.allowEdits === false)
const piOnly = computed(() => mode.value === 'single' && selected.value[0] === 'pi')
const participants = computed(() => {
  const agents = remote.value ? server.value?.agents : catalog.value.agents
  const ids: Id[] = remote.value ? [...externalIds] : ['pi', ...externalIds]
  return ids.map((id) => {
    const info = agents?.find((a) => a.id === id)
    const available = id === 'pi' ? props.piReady : !!info?.available
    const description =
      id === 'pi'
        ? tr(props.piReady ? 'builtin' : 'piSetup')
        : [info?.transport?.toUpperCase(), info?.version].filter(Boolean).join(' · ') ||
          tr(available ? 'available' : busy.value ? 'checking' : 'unavailable')
    return { id, available, description, detail: info?.detail }
  })
})

onMounted(() => {
  dialog.value?.showModal()
  void refresh()
})

async function refresh(connection?: AgentConnection | null): Promise<void> {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await window.studio.agentCatalog(connection)
    // A failed server connection still returns valid local detection results.
    error.value = result.error || ''
    const previousId = server.value?.serverId ?? props.plan?.remote?.serverId
    catalog.value = result
    emit('connection', result.remote)
    if (
      previousId !== result.remote?.serverId ||
      !result.remote?.projects.includes(project.value)
    ) {
      project.value = ''
    }
    if (connection === null && !result.remote) url.value = ''
    if (result.remote) url.value = result.remote.url
  } catch {
    error.value = tr('failed')
  } finally {
    token.value = ''
    busy.value = false
  }
}

function switchLocation(useRemote: boolean): void {
  if (remote.value === useRemote) return
  remote.value = useRemote
  selected.value = useRemote || !props.piReady ? [] : ['pi']
  allowEdits.value = false
  models.value = {}
  error.value = ''
  token.value = ''
}

function switchMode(next: AgentPlan['mode']): void {
  mode.value = next
  if (next === 'single') selected.value = selected.value.slice(0, 1)
  else if (!props.piReady) selected.value = selected.value.filter((id) => id !== 'pi')
}
function toggle(id: Id): void {
  if (mode.value === 'single') selected.value = [id]
  else if (selected.value.includes(id))
    selected.value = selected.value.filter((item) => item !== id)
  else selected.value.push(id)
}
function lead(id: Id): void {
  selected.value = [id, ...selected.value.filter((item) => item !== id)]
}

const draftPlan = computed<AgentPlan>(() => ({
  mode: mode.value,
  members: selected.value.map((id) => {
    const model = models.value[id]?.trim()
    return id !== 'pi' && model ? { id, model } : { id }
  }),
  ...(remote.value
    ? { remote: { project: project.value, serverId: server.value?.serverId ?? '' } }
    : {}),
  ...(mode.value !== 'multi-rsi' && !readOnly.value && allowEdits.value ? { allowEdits: true } : {})
}))
const warning = computed(() => {
  if (piOnly.value) return ''
  if (props.hasAttachments) return tr('textOnly')
  if (!remote.value && !props.workspace && !isLocalClaude(draftPlan.value))
    return tr('needWorkspace')
  if (remote.value && (!dashboard.value || !server.value?.projects.includes(project.value)))
    return tr('pickProject')
  if (selected.value.length < (mode.value === 'single' ? 1 : 2))
    return tr(mode.value === 'single' ? 'pickOne' : 'pickTeam')
  if (
    selected.value.some(
      (id) => !participants.value.some((item) => item.id === id && item.available)
    )
  )
    return tr('replaceUnavailable')
  if (!validAgentPlan(draftPlan.value)) return tr('invalid')
  return ''
})
function save(): void {
  if (!busy.value && !warning.value) emit('save', piOnly.value ? undefined : draftPlan.value)
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="agents-dialog"
      aria-labelledby="agents-title"
      @cancel.prevent="emit('close')"
      @click.self="emit('close')"
    >
      <div class="window">
        <header>
          <h2 id="agents-title">{{ tr('title') }}</h2>
          <button
            class="close"
            type="button"
            :aria-label="t('common.close')"
            @click="emit('close')"
          >
            ×
          </button>
        </header>
        <nav>
          <button
            v-for="place in ['local', 'remote']"
            :key="place"
            type="button"
            :data-place="place"
            :aria-pressed="remote === (place === 'remote')"
            @click="switchLocation(place === 'remote')"
          >
            {{ tr(place) }}
          </button>
          <button class="refresh" type="button" :disabled="busy" @click="refresh()">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-3-6.7L21 8m0-6v6h-6" />
            </svg>
            {{ tr(busy ? 'checking' : 'refresh') }}
          </button>
        </nav>
        <div class="body">
          <section v-if="remote" class="remote">
            <div v-if="server">
              <div class="connection">
                <a v-if="dashboard" :href="dashboard" target="_blank" rel="noopener noreferrer"
                  >{{ tr('dashboard') }} ↗</a
                >
                <span class="server-url" :title="server.url">{{ server.url }}</span>
                <button type="button" class="disconnect" :disabled="busy" @click="refresh(null)">
                  {{ tr('disconnect') }}
                </button>
              </div>
              <p v-if="server.error" role="alert">{{ server.error }}</p>
              <select v-else v-model="project" name="remoteProject" :aria-label="tr('pickProject')">
                <option disabled value="">
                  {{ tr(server.projects.length ? 'pickProject' : 'noProjects') }}
                </option>
                <option v-for="item in server.projects" :key="item" :value="item">
                  {{ item }}
                </option>
              </select>
            </div>
            <form
              v-else
              autocomplete="off"
              @submit.prevent="refresh({ url: url.trim(), token: token.trim() })"
            >
              <label
                >{{ tr('server')
                }}<input
                  v-model="url"
                  name="agentServer"
                  type="url"
                  placeholder="https://..."
                  required
              /></label>
              <label
                >{{ tr('token')
                }}<input
                  v-model="token"
                  type="password"
                  name="agentToken"
                  autocomplete="off"
                  required
              /></label>
              <button
                v-if="error"
                type="button"
                class="disconnect"
                :disabled="busy"
                @click="refresh(null)"
              >
                {{ tr('disconnect') }}
              </button>
              <button
                type="submit"
                class="connect secondary"
                :disabled="busy || !url.trim() || !token.trim()"
              >
                {{ tr('connect') }}
              </button>
            </form>
            <p>{{ tr('remoteHint') }}</p>
          </section>
          <p v-if="error && (remote || !catalog.agents.length)" role="alert">{{ error }}</p>
          <template v-if="!remote || dashboard">
            <div class="segments">
              <button
                v-for="choice in modes"
                :key="choice"
                :data-agent-mode="choice"
                :aria-pressed="mode === choice"
                type="button"
                @click="switchMode(choice)"
              >
                {{ tr(choice) }}
              </button>
            </div>
            <p>{{ tr(mode + 'Hint') }}</p>
            <div class="roster">
              <div
                v-for="item in participants"
                :key="item.id"
                class="member"
                :class="{ selected: selected.includes(item.id) }"
              >
                <div class="member-row">
                  <label :title="item.detail">
                    <input
                      :type="mode === 'single' ? 'radio' : 'checkbox'"
                      name="agent"
                      :value="item.id"
                      :checked="selected.includes(item.id)"
                      :disabled="
                        !item.available &&
                        !selected.includes(item.id) &&
                        !(item.id === 'pi' && mode === 'single')
                      "
                      @change="toggle(item.id)"
                    />
                    <span class="agent-name">{{ agentNames[item.id] }}</span>
                    <span class="availability" :class="{ available: item.available }">{{
                      item.description
                    }}</span>
                  </label>
                  <button
                    v-if="mode !== 'single' && selected.includes(item.id)"
                    type="button"
                    class="lead"
                    :aria-pressed="selected[0] === item.id"
                    @click="lead(item.id)"
                  >
                    {{ tr(selected[0] === item.id ? 'lead' : 'makeLead') }}
                  </button>
                </div>
                <label v-if="item.id !== 'pi' && selected.includes(item.id)" class="model"
                  >{{ tr('model')
                  }}<input
                    type="text"
                    v-model="models[item.id]"
                    :name="'model-' + item.id"
                    maxlength="160"
                    :placeholder="tr('modelHint')"
                    spellcheck="false"
                /></label>
              </div>
            </div>
            <p v-if="readOnly">{{ tr('readOnly') }}</p>
            <label v-else-if="!piOnly && mode !== 'multi-rsi'" class="edits"
              ><input v-model="allowEdits" type="checkbox" name="allowEdits" />{{
                tr('edits')
              }}</label
            >
            <p v-if="!piOnly && !remote">{{ tr(mode === 'multi-rsi' ? 'rsiHint' : 'taskHint') }}</p>
          </template>
        </div>
        <footer>
          <p v-if="warning && !busy && (!remote || dashboard)" class="warning" aria-live="polite">
            {{ warning }}
          </p>
          <button type="button" class="reset" @click="emit('save')">{{ tr('reset') }}</button>
          <button type="button" class="secondary" @click="emit('close')">
            {{ t('common.cancel') }}
          </button>
          <button type="button" class="apply" :disabled="busy || !!warning" @click="save">
            {{ tr(mode === 'multi-rsi' ? 'next' : 'apply') }}
          </button>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>
<style scoped>
.agents-dialog {
  position: fixed;
  inset: 0;
  width: min(490px, calc(100vw - 24px));
  max-width: none;
  max-height: none;
  padding: 0;
  margin: auto;
  border: 1px solid var(--border);
  border-radius: 15px;
  background: var(--bg-panel);
  color: var(--text);
  box-shadow: 0 18px 54px var(--shadow);
  font: 13px/1.45 var(--font);
  overflow: hidden;
}
.agents-dialog::backdrop {
  background: var(--overlay);
}
.window {
  display: flex;
  flex-direction: column;
  max-height: min(88vh, 740px);
}
.body {
  overflow: auto;
  min-height: 0;
  padding: 16px 18px;
  overscroll-behavior: contain;
  user-select: text;
}
header,
nav,
footer,
.member-row,
label,
.connection,
.refresh {
  display: flex;
  align-items: center;
  gap: 8px;
}
header,
nav,
footer {
  flex: none;
  padding: 12px 18px;
}
header {
  justify-content: space-between;
  padding-bottom: 6px;
}
h2 {
  font-size: 16px;
  margin: 0;
}
nav {
  padding-block: 0;
  border-bottom: 1px solid var(--border);
}
button {
  background: none;
  border: none;
  color: var(--text);
  border-radius: 7px;
  padding: 6px 10px;
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
}
button:focus-visible,
input:focus-visible,
select:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
button:hover:not(:disabled) {
  background: var(--bg-hover);
}
button.close {
  font-size: 20px;
  padding: 0 6px;
}
nav button {
  color: var(--text-muted);
  border-bottom: 2px solid transparent;
  border-radius: 0;
  padding: 7px 5px;
}
nav button[aria-pressed='true'] {
  color: var(--accent-fg);
  border-color: var(--accent);
}
.refresh {
  margin-left: auto;
  font-size: 12px;
}
p {
  color: var(--text-muted);
  font-size: 12px;
  margin: 8px 0;
  overflow-wrap: anywhere;
}
p:last-child {
  margin-bottom: 0;
}
p[role='alert'] {
  color: var(--danger, #df665b);
}
.segments {
  display: grid;
  grid-template-columns: 1fr 1fr 1.25fr;
  padding: 3px;
  border-radius: 10px;
  background: var(--bg-input);
  border: 1px solid var(--border);
}
.segments button[aria-pressed='true'],
.lead[aria-pressed='true'] {
  background: var(--accent-18);
  color: var(--accent-fg);
  font-weight: 600;
}
.roster {
  border: 1px solid var(--border);
  border-radius: 11px;
  overflow: hidden;
  margin: 12px 0;
}
.member {
  padding: 9px 12px;
}
.member + .member {
  border-top: 1px solid var(--border);
}
.member.selected {
  background: color-mix(in srgb, var(--accent) 6%, transparent);
}
.member-row label {
  flex: 1;
  min-width: 0;
  cursor: pointer;
}
input {
  margin: 0;
  accent-color: var(--accent);
}
input:is([type='checkbox'], [type='radio']) {
  flex: none;
  width: 14px;
  height: 14px;
}
.agent-name {
  font-weight: 550;
  white-space: nowrap;
}
.availability,
.server-url {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-muted);
  font-size: 12px;
}
.availability {
  margin-left: auto;
}
.availability::before {
  content: '';
  display: inline-block;
  border-radius: 50%;
  width: 6px;
  height: 6px;
  margin-right: 5px;
  vertical-align: 2px;
  background: var(--text-muted);
}
.availability.available::before {
  background: #3ab78a;
}
.lead {
  border: 1px solid var(--border);
  font-size: 11px;
  padding: 2px 6px;
}
.model {
  padding-left: 22px;
  margin-top: 7px;
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
}
input:is([type='text'], [type='url'], [type='password']),
select {
  min-width: 0;
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-input);
  color: var(--text);
  font: inherit;
  padding: 6px 8px;
  box-sizing: border-box;
}
.remote {
  border-bottom: 1px solid var(--border);
  margin-bottom: 13px;
  padding-bottom: 12px;
}
form {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
form label {
  display: grid;
  min-width: 0;
  gap: 4px;
  font-size: 12px;
}
.connect {
  grid-column: 1/-1;
  justify-self: end;
}
.connection {
  margin-bottom: 8px;
}
.connection a {
  color: var(--accent-fg);
  text-decoration: none;
  white-space: nowrap;
}
.disconnect {
  margin-left: auto;
  font-size: 12px;
  padding: 4px;
}
footer {
  border-top: 1px solid var(--border);
  flex-wrap: wrap;
  gap: 6px;
}
.warning {
  flex-basis: 100%;
  margin: 0 0 4px;
  color: var(--text-muted);
}
.reset {
  margin-right: auto;
  color: var(--text-muted);
  padding-left: 0;
}
.secondary {
  border: 1px solid var(--border);
}
button.apply,
button.apply:hover:not(:disabled) {
  background: var(--accent);
  color: var(--on-accent, #fff);
}
@media (max-width: 420px) {
  .segments button,
  footer button {
    font-size: 12px;
    padding: 6px;
  }
  .body,
  header,
  footer,
  nav {
    padding-inline: 12px;
  }
}
</style>
