<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { AgentPlan } from '@shared/agents'
import type { HarnessSubagentView } from '@shared/ipc'
import { sanitizeToolCardText } from '@shared/piToolCard'
import { useStudioI18n } from '../composables/useStudioI18n'
import { currentTool, type RunActivity } from '../features/chat/runActivity'
import { subagentTools, teamMemberTools } from '../features/chat/teamActivity'
import { describeToolAction } from '../features/chat/toolAction'
import type { LiveShell } from '../features/chat/toolEvent'
import ChatAgentNode from './ChatAgentNode.vue'
import ChatToolOutput from './ChatToolOutput.vue'

const props = defineProps<{
  members: HarnessSubagentView[]
  team?: AgentPlan
  run?: RunActivity
  running: boolean
  native: boolean
  canEdit: boolean
  liveShells: ReadonlyMap<string, LiveShell>
}>()
const emit = defineEmits<{
  disable: []
  configure: []
  followup: [member: HarnessSubagentView, text: string]
}>()
const { t, locale } = useStudioI18n()
const tr = (key: string) => t('studio.chat.swarm.' + key)
const expanded = ref(true)
const dialog = ref<HTMLDialogElement>()
const selected = ref('')
const draft = ref('')
const now = ref(Date.now())
const tools = computed(() => props.run?.tools ?? [])
const lead = computed<HarnessSubagentView>(() => {
  if (props.team && props.members[0]) return props.members[0]
  const calls = tools.value.filter((tool) => !tool.parentId)
  const active = currentTool(calls)
  return {
    sessionId: 'main',
    label: 'Pi',
    role: 'lead',
    status: props.running
      ? 'running'
      : props.run?.state === 'success'
        ? 'completed'
        : props.run?.state === 'error'
          ? 'error'
          : props.run?.state === 'stopped'
            ? 'stopped'
            : 'idle',
    activeTool:
      props.running && active
        ? describeToolAction(
            { ...active, activeCommand: props.liveShells.get(active.key)?.command },
            /^en/i.test(locale.value)
          ).label
        : undefined,
    toolCount: calls.length,
    startedAt: props.run?.startedAt,
    updatedAt: 0
  }
})
const workers = computed(() => (props.team ? props.members.slice(1) : props.members))
const nodes = computed(() => [lead.value, ...workers.value])
const focus = computed(() => nodes.value.find((item) => item.sessionId === selected.value))
const records = computed(() => {
  const item = focus.value
  if (!item) return []
  if (props.team) return teamMemberTools(item.agentType ?? '', tools.value)
  if (item === lead.value) return tools.value.filter((tool) => !tool.parentId)
  return subagentTools(item, tools.value)
})
const summary = computed(() => {
  const count = (state: HarnessSubagentView['status']) =>
    nodes.value.filter((n) => n.status === state).length
  const active = count('running')
  const done = count('completed')
  const failed = count('error')
  return (
    [
      active && t('studio.chat.swarm.running', { count: active }),
      done && t('studio.chat.swarm.completed', { count: done }),
      failed && t('studio.chat.swarm.failed', { count: failed }),
      count('stopped') && t('studio.chat.runStopped')
    ]
      .filter(Boolean)
      .join(' · ') || tr('ready')
  )
})
watch(
  () => props.running,
  (running, _, cleanup) => {
    if (!running) return
    now.value = Date.now()
    const timer = setInterval(() => {
      now.value = Date.now()
    }, 1000)
    cleanup(() => clearInterval(timer))
  },
  { immediate: true }
)
watch(focus, (item) => {
  if (!item) dialog.value?.close()
})
onBeforeUnmount(() => dialog.value?.close())
function inspect(item: HarnessSubagentView): void {
  if (selected.value !== item.sessionId) draft.value = ''
  selected.value = item.sessionId
  if (!dialog.value?.open) dialog.value?.showModal()
}
function followup(): void {
  if (!focus.value || !draft.value.trim()) return
  emit('followup', focus.value, draft.value.trim())
  draft.value = ''
  dialog.value?.close()
}
</script>

<template>
  <section class="agent-board" :aria-label="tr('title')">
    <header>
      <button type="button" class="toggle" :aria-expanded="expanded" @click="expanded = !expanded">
        <svg class="branch" viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2" y="8" width="4" height="4" rx="1" />
          <rect x="14" y="3" width="4" height="4" rx="1" />
          <rect x="14" y="13" width="4" height="4" rx="1" />
          <path d="M6 10h4m4-5h-2a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
        </svg>
        <strong>{{ tr('title') }}</strong>
        <span class="summary">{{ summary }}</span>
        <svg viewBox="0 0 16 16" :class="{ folded: !expanded }" aria-hidden="true">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      <button
        v-if="canEdit"
        class="configure"
        type="button"
        :title="tr('configure')"
        :aria-label="tr('configure')"
        @click="emit('configure')"
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="7" cy="6" r="3" />
          <path d="M2 17v-2a4 4 0 0 1 4-4h2a4 4 0 0 1 4 4v2m3-12v6m-3-3h6" />
        </svg>
        <span>{{ tr('configure') }}</span>
      </button>
      <button
        v-if="canEdit"
        type="button"
        :title="tr('disable')"
        :aria-label="tr('disable')"
        @click="emit('disable')"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg>
      </button>
    </header>
    <div v-if="expanded" class="map">
      <div class="graph">
        <ChatAgentNode :member="lead" :now="now" :team="!!team" lead @click="inspect(lead)" />
        <div v-if="workers.length" class="branches">
          <div v-for="agent in workers" :key="agent.sessionId" class="link" :class="agent.status">
            <ChatAgentNode
              :member="agent"
              :now="now"
              :team="!!team"
              :lead="false"
              @click="inspect(agent)"
            />
          </div>
        </div>
        <span v-else class="hint">{{ tr(running ? 'prepare' : 'hint') }}</span>
      </div>
    </div>
    <dialog
      ref="dialog"
      :aria-label="tr('title')"
      @close="selected = ''"
      @click.self="dialog?.close()"
      @keydown.esc.stop
    >
      <div class="inspector">
        <header>
          <strong>{{ tr('title') }}</strong>
          <span class="summary">{{ summary }}</span>
          <button type="button" :aria-label="t('common.close')" @click="dialog?.close()">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg>
          </button>
        </header>
        <div class="columns">
          <nav>
            <ChatAgentNode
              v-for="(agent, i) in nodes"
              :key="agent.sessionId"
              :member="agent"
              :now="now"
              :team="!!team"
              :lead="!i"
              :selected="selected === agent.sessionId"
              @click="inspect(agent)"
            />
          </nav>
          <div v-if="focus" :key="focus.sessionId" class="details">
            <strong
              >{{ focus.label }} ·
              {{ tr(focus === lead ? 'lead' : team ? 'reviewer' : 'worker') }}</strong
            >
            <p v-if="focus.description" dir="auto">{{ sanitizeToolCardText(focus.description) }}</p>
            <div class="records" tabindex="0">
              <div class="caption">{{ t('studio.chat.runLog') }}</div>
              <span v-if="!records.length" class="hint">{{ tr('empty') }}</span>
              <ChatToolOutput
                v-for="(tool, i) in records"
                :key="tool.key + ':' + i"
                :tool="tool"
                :progress="tool.state === 'start' ? liveShells.get(tool.key)?.progress : undefined"
              />
            </div>
            <form
              v-if="
                native &&
                focus !== lead &&
                ((running && focus.status === 'running') ||
                  (canEdit && focus.status === 'completed' && run?.state !== 'stopped'))
              "
              @submit.prevent="followup"
            >
              <input
                v-model="draft"
                type="text"
                :placeholder="t('studio.chat.swarm.followUp', { name: focus.label })"
                :aria-label="t('studio.chat.swarm.followUp', { name: focus.label })"
                @keydown.stop
              />
              <button type="submit" :disabled="!draft.trim()">{{ t('studio.chat.send') }}</button>
            </form>
          </div>
        </div>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.agent-board {
  flex: none;
  min-width: 0;
  border-block: 1px solid var(--border);
  background: var(--bg-panel);
  color: var(--text);
  font-size: 12px;
}
header,
header button,
form {
  display: flex;
  align-items: center;
  gap: 7px;
}
header {
  padding: 4px var(--chat-gutter, 10px);
}
header button,
form button {
  min-height: 25px;
  color: var(--text-muted);
  background: transparent;
  border: 0;
  border-radius: 5px;
  font: inherit;
  cursor: pointer;
  padding: 3px 5px;
}
header button:hover,
form button:hover:enabled {
  background: var(--bg-hover);
  color: var(--text);
}
.toggle {
  flex: 1;
  min-width: 0;
  padding-left: 0;
  color: var(--text);
}
header strong {
  white-space: nowrap;
  font-weight: 600;
}
header svg {
  flex: none;
  width: 15px;
  height: 15px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.branch {
  color: var(--accent-fg);
}
.folded {
  transform: rotate(-90deg);
}
.summary {
  font-size: 11px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  text-align: left;
}
.map {
  max-height: min(28vh, 244px);
  overflow: auto;
  background-color: var(--bg-input);
  background-image: radial-gradient(var(--border) 0.8px, transparent 1px);
  background-size: 14px 14px;
}
.graph {
  display: grid;
  grid-template-columns: minmax(190px, 30%) minmax(0, 1fr);
  align-items: center;
  gap: 18px;
  max-width: 940px;
  margin: auto;
  padding: 8px var(--chat-gutter);
}
.hint,
.caption {
  color: var(--text-muted);
  line-height: 1.6;
}
.branches {
  position: relative;
}
.branches::before,
.link::before,
.link::after {
  content: '';
  position: absolute;
  left: 0;
  height: 1px;
  width: 18px;
  top: 50%;
  background: var(--border);
}
.branches::before {
  left: -18px;
}
.link {
  position: relative;
  padding: 3px 0 3px 18px;
}
.link.running::before {
  background: var(--accent);
}
.link.completed::before {
  background: var(--success);
}
.link.error::before {
  background: var(--danger);
}
.link::after {
  width: 1px;
  top: 0;
  height: 100%;
}
.link:first-child::after {
  top: 50%;
  height: 50%;
}
.link:last-child::after {
  height: 50%;
}
.link:only-child::after {
  display: none;
}
@container chat-main (max-width: 490px) {
  .graph {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }
  .branches {
    margin-left: 15px;
  }
  .branches::before {
    display: none;
  }
  .link:first-child::after {
    display: block;
    top: 0;
    height: 100%;
  }
  .link:only-child::after {
    height: 50%;
  }
  .hint {
    padding: 6px 0 0;
  }
  .configure span {
    display: none;
  }
}
dialog {
  margin: auto;
  padding: 0;
  width: min(880px, 94vw);
  border-radius: 12px;
  border: 1px solid var(--border);
  color: var(--text);
  background: var(--bg-panel);
  box-shadow: 0 20px 60px var(--shadow);
  font: inherit;
  -webkit-app-region: no-drag;
}
dialog::backdrop {
  background: var(--overlay, rgb(0 0 0 / 40%));
}
dialog header {
  padding: 10px 14px;
  border-bottom: 1px solid var(--border);
}
.columns {
  display: grid;
  grid-template-columns: 32% 1fr;
  height: min(66vh, 520px);
}
nav {
  background: var(--bg-input);
  overflow: auto;
  padding: 9px;
}
nav > * + * {
  margin-top: 6px;
}
.details {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  gap: 10px;
  padding: 15px;
  overflow-wrap: anywhere;
}
.details > strong,
.details p {
  max-height: 20%;
  overflow: auto;
  margin: 0;
}
.details p {
  line-height: 1.6;
  user-select: text;
}
.records {
  flex: 1;
  overflow: auto;
}
.caption {
  font-weight: 600;
  margin-bottom: 4px;
}
form input {
  flex: 1;
  min-width: 0;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-input);
  font: inherit;
  color: var(--text);
}
form button {
  color: var(--accent-fg);
}
form button:disabled {
  opacity: 0.5;
  cursor: default;
}
@media (max-width: 650px) {
  .columns {
    grid-template-columns: 100%;
    grid-template-rows: 30% 1fr;
    height: 78vh;
  }
}
</style>
