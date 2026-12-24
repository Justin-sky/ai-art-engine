<script setup lang="ts">
import { computed, reactive, ref, shallowRef, watch, onBeforeUnmount } from 'vue'
import type { GameWorkspaceProject } from '@shared/gameWorkspace'
import type { GamePlayJobSnapshot } from '@shared/gamePlayJob'
import type { GameNativeRun } from '@shared/gameNative'
import type { GameVersion } from '@shared/gameVersions'
import type { GamePlaytestResult } from '@shared/gameRuntime'
import { roleBriefs, type GameRole } from '@shared/gameStudio'
import { useStudioI18n } from '../composables/useStudioI18n'
import { useGameStudioText } from '../i18n/locales/gameStudio'
import { useGameProduction } from '../features/chat/useGameProduction'
import { gamePages } from '../features/chat/gameWorkspace'
import ChatGameProjectChanges from './ChatGameProjectChanges.vue'
import ChatGameNative from './ChatGameNative.vue'
import { useGameAgent } from '../features/chat/useGameAgent'
import ChatGameReview from './ChatGameReview.vue'
import ChatGamePlayer from './ChatGamePlayer.vue'

const props = defineProps<{
  workspace: string
  project: GameWorkspaceProject
  title: string
  brief?: string
  visible: boolean
  html: string
  loadedAt: string
  job?: GamePlayJobSnapshot
  entry?: string
  busy: boolean
  building: boolean
  exported: boolean
}>()
const emit = defineEmits<{
  open: [path: string, line?: number]
  prompt: [message: string]
  build: []
  run: []
  save: []
  restored: []
  accepted: []
  develop: [goal: string]
}>()
const { t: translate } = useStudioI18n()
const label = (key: string) => translate('studio.chat.gameWorkspace.' + key)
const t = useGameStudioText()
const {
  base,
  managed,
  initialized,
  plan,
  milestone,
  versions,
  selectedVersion,
  changes,
  confirm,
  error,
  status,
  pending,
  ready,
  dirty,
  context: design,
  liveId,
  version,
  run: guard,
  flush,
  evidence,
  refresh: reload,
  read,
  problem
} = useGameProduction(props)
const native = ['unity', 'godot', 'unreal', 'cocos'].includes(props.project.kind)
const page = ref<keyof typeof gamePages>('play')
const goal = ref('')
function sendGoal() {
  const text = goal.value.trim()
  if (!text || locked.value) return
  emit('develop', t('fromGoal') + ' ' + text)
  goal.value = ''
}
const history = ref(false)
const archive = shallowRef<{ id: string; html: string }>()
const baseVersion = ref('')
const note = ref('')
const agent = reactive(
  useGameAgent(
    base,
    managed,
    () => props.visible,
    (text) => emit('prompt', text),
    async () => {
      closeArchive()
      page.value = 'play'
      emit('accepted')
      await read()
    }
  )
)
function togglePreview() {
  closeArchive()
  page.value = 'play'
  agent.show = !agent.show
  if (!agent.show && !props.html && props.entry) emit('run')
}
watch(
  () => agent.show,
  (on) => {
    if (on) {
      closeArchive()
      page.value = 'play'
    }
  }
)
watch(history, (on) => {
  if (on) agent.show = false
})
const active = computed(() => props.visible && !history.value && !agent.show)
const locked = computed(() => props.busy || pending.value || agent.working || agent.recording)
const source = computed(() => (managed ? props.project.path + '/src/main.js' : props.entry))
const current = computed(
  () =>
    versions.value.find((v) => v.id === (selectedVersion.value || liveId.value)) ??
    versions.value[0]
)
const buildId = computed(() =>
  (liveId.value || props.job?.updatedAt || props.entry || props.title).slice(-150)
)
const context = computed(() => ({ ...design.value, ...agent.context }))
const diagnostic = computed(() =>
  [props.job?.error, ...(props.job?.smoke?.errors ?? []), ...(props.job?.smoke?.warnings ?? [])]
    .filter(Boolean)
    .join('\n')
)
let disposed = false
onBeforeUnmount(() => {
  disposed = true
})
function briefAs(job: GameRole, message: string) {
  emit('prompt', '[Game Studio · ' + job + ']\n' + roleBriefs[job] + '\n' + message)
}
function diagnose(message?: string) {
  briefAs(
    'tester',
    label('repairPrompt') +
      '\n' +
      (message || diagnostic.value || props.job?.logs.join('\n') || '').slice(-5000)
  )
}
function checkpoint() {
  return guard(async () => {
    await flush()
    const data = await version('checkpoint', undefined, note.value)
    selectedVersion.value = data?.versions[0]?.id ?? ''
    note.value = ''
  })
}
function compare() {
  return guard(async () => {
    await flush()
    await version('diff', current.value.id, undefined, baseVersion.value || undefined)
  })
}
watch([selectedVersion, baseVersion], () => {
  changes.value = undefined
  confirm.value = ''
})
function view(item: GameVersion) {
  return guard(async () => {
    if (!item.entry) return
    const data = await window.studio.readGameWorkspaceHtml({
      workspace: props.workspace,
      path: item.entry
    })
    if (!data.html) return
    archive.value = { id: item.id, html: data.html }
    history.value = true
  })
}
function startWork() {
  history.value = false
  emit('run')
}
function closeArchive() {
  history.value = false
  archive.value = undefined
}
function restore() {
  return guard(async () => {
    const id = confirm.value
    if (!id || id !== current.value.id) return
    await flush()
    await version('restore', id)
    closeArchive()
    confirm.value = ''
    changes.value = undefined
    emit('restored')
    await read()
  })
}
function build() {
  return guard(async () => {
    await flush()
    agent.show = false
    history.value = false
    if (!disposed) emit('build')
  })
}
function nativeReport(item: GameNativeRun) {
  if (plan.value.reviews.some((r) => r.build === item.id)) return
  evidence({
    at: new Date().toISOString(),
    build: item.id,
    scenario: item.action,
    status: item.status === 'passed' ? 'pass' : item.status === 'failed' ? 'fail' : 'manual',
    summary:
      item.action +
      ' · ' +
      item.status +
      '\n' +
      JSON.stringify(item.tests ?? {}) +
      '\n' +
      item.log.slice(-4000)
  })
}
function quick(r: GamePlaytestResult) {
  evidence({
    at: new Date().toISOString(),
    build: buildId.value,
    scenario: '',
    status: r.status === 'fail' ? 'fail' : 'manual',
    summary: JSON.stringify(r).slice(0, 8192)
  })
}
async function beforeTask(develop = false) {
  if (develop) {
    await initialized
    if (!ready.value || disposed) throw new Error(error.value || t('agentBusy'))
    if (agent.recording) throw new Error(t('agentAvoid'))
    if (pending.value || props.busy || agent.working) throw new Error(t('agentBusy'))
    if (ready.value) await flush()
    return
  }
  if (!ready.value || pending.value || props.busy) return
  try {
    await flush()
    if (!managed || disposed) return
    const previous = versions.value[0]
    if (previous) {
      const diff = await window.studio.manageGameVersions({
        ...base,
        action: 'diff',
        versionId: previous.id
      })
      if (!diff.changes?.some((f) => f.path !== 'game-studio.json')) return
    }
    if (!disposed) await version('checkpoint', undefined, t('beforeAgent'))
  } catch (e) {
    problem(e)
  }
}
defineExpose({
  context,
  initialized,
  beforeTask,
  consume: agent.consume,
  recording: computed(() => agent.recording)
})
</script>
<template>
  <section class="chat-game-studio">
    <div v-if="managed && (agent.draft || agent.status?.working)" class="gs-row agent-bar">
      <span
        class="agent-state"
        :class="{
          running: agent.status?.working,
          good: agent.ready,
          bad: agent.current?.status === 'failed'
        }"
        role="status"
        :title="agent.current?.objective"
        >{{ agent.show ? t('agentPreview') : t(agent.role) }}</span
      >
      <template v-if="agent.draft && !agent.status?.working">
        <button v-if="agent.ready" class="agent-try" :disabled="locked" @click="togglePreview">
          {{ t(agent.show ? 'agentOriginal' : 'agentTry') }}
        </button>
        <button
          v-if="agent.ready && agent.show"
          class="primary agent-accept"
          :disabled="locked"
          :title="t('agentFinish')"
          @click="agent.decide('accept')"
        >
          {{ t('agentAccept') }}
        </button>
        <button :disabled="locked" @click="emit('prompt', t('agentMorePrompt'))">
          {{ t('agentMore') }}
        </button>
        <button class="agent-drop" :disabled="locked" @click="agent.decide('discard')">
          {{ t(agent.askDrop ? 'agentConfirmDrop' : 'agentDrop') }}
        </button>
        <button v-if="agent.askDrop" @click="agent.askDrop = false">{{ t('cancel') }}</button>
      </template>
    </div>
    <div v-if="agent.attached" class="gs-row gs-alert">
      <img v-if="agent.attached.image" :src="agent.attached.image" width="64" alt="" />
      <span class="gs-goal">{{ t('agentAttached') }} · {{ agent.attached.title }}</span>
      <button :title="t('agentFeedbackRemove')" @click="agent.attached = undefined">×</button>
    </div>
    <div v-if="agent.error" class="gs-row gs-alert bad" role="alert">
      {{ agent.error }}<button @click="agent.error = ''">×</button>
    </div>
    <div v-if="error" class="gs-row gs-alert bad" role="alert">
      {{ error }}<button :disabled="pending" @click="reload">{{ t('reload') }}</button>
    </div>
    <div v-if="archive" class="gs-row gs-alert">
      <button :aria-pressed="!history" :disabled="locked" @click="history = false">
        {{ t('work') }}
      </button>
      <button :aria-pressed="history" :disabled="locked" @click="history = true">
        {{ t('base') }} · {{ archive.id.slice(-7) }}
      </button>
      <small v-if="history">{{ t('readOnly') }}</small>
      <button :title="t('cancel')" @click="closeArchive">×</button>
    </div>
    <section
      v-if="!native"
      class="gs-preview"
      :class="{ empty: !html && !history && !agent.show, folded: page !== 'play' }"
    >
      <ChatGamePlayer
        v-if="html"
        v-show="!history && !agent.show"
        :feedback-enabled="managed"
        @feedback="agent.feedback"
        @recording="agent.tape = $event"
        @recording-active="agent.recording = $event"
        :key="loadedAt"
        :html="html"
        :title="title"
        :active="active"
        @diagnose="diagnose"
        @result="quick"
      />
      <ChatGamePlayer
        v-if="agent.preview?.html && agent.ready"
        v-show="agent.show"
        :key="agent.preview.candidate?.revision"
        :html="agent.preview.html"
        :title="t('agentPreview') + ' · ' + title"
        :active="visible && agent.show"
        :feedback-enabled="true"
        @feedback="agent.feedback"
        @recording="agent.tape = $event"
        @recording-active="agent.recording = $event"
        @diagnose="diagnose"
      />
      <ChatGamePlayer
        v-if="archive"
        v-show="history"
        :key="archive.id"
        :html="archive.html"
        :title="archive.id"
        :active="visible && history"
        @diagnose="diagnose"
      />
      <div v-if="!history && !html && !agent.show" class="gs-empty">
        <strong>{{ title }}</strong>
        <p>
          {{
            building
              ? job?.logs.at(-1) || label('building')
              : managed
                ? agent.draft || agent.working
                  ? agent.current?.objective || t(agent.role)
                  : t('blankGoal')
                : label(entry ? 'standalone' : 'intro')
          }}
        </p>
        <form
          v-if="managed && !agent.draft && !agent.working"
          class="gs-row agent-goal"
          @submit.prevent="sendGoal"
        >
          <input v-model="goal" :placeholder="t('introGoal')" maxlength="1200" />
          <button type="submit" class="primary" :disabled="locked || !goal.trim()">
            {{ t('mission') }}
          </button>
        </form>
        <div class="gs-row">
          <button v-if="entry" class="game-run primary" :disabled="locked" @click="startWork">
            ▶ {{ label('run') }}
          </button>
        </div>
      </div>
    </section>
    <nav class="gs-row game-pages" :aria-label="label('title')">
      <button
        v-for="(labelKey, tab) in gamePages"
        :key="tab"
        :data-page="tab"
        :aria-current="page === tab ? 'page' : undefined"
        @click="page = tab"
      >
        {{ t(labelKey) }}
      </button>
    </nav>
    <section
      v-show="native || page !== 'play'"
      class="gs-dock"
      :class="{ full: native || (!html && !history && !agent.show) }"
    >
      <template v-if="page === 'changes'">
        <ChatGameProjectChanges
          v-if="!managed"
          :workspace="workspace"
          :project="project"
          @open="emit('open', $event)"
        />
        <ChatGameReview v-else-if="agent.draft" :result="agent.preview" :status="agent.status" />
        <small v-else>{{ t('agentNoDiff') }}</small>
        <div class="gs-row gs-actions game-commands">
          <button v-if="managed" class="game-build primary" :disabled="locked" @click="build">
            {{ label(building ? 'building' : 'build') }}
          </button>
          <button
            v-if="!managed"
            class="game-continue"
            :title="label('draft')"
            @click="briefAs(milestone.role, label('continuePrompt'))"
          >
            {{ label('again') }} ↗
          </button>
          <button v-if="source" @click="emit('open', source)">{{ label('source') }}</button>
          <button v-if="diagnostic" class="game-diagnose" @click="diagnose()">
            {{ label('diagnose') }} ↗
          </button>
          <small v-if="dirty || status">{{
            dirty ? t(error ? 'unsaved' : 'saving') : status
          }}</small>
        </div>
      </template>
      <ChatGameNative
        v-if="native"
        v-show="page === 'play'"
        :workspace="workspace"
        :project="project"
        @open="(path, line) => emit('open', path, line)"
        @prompt="briefAs('programmer', $event)"
        @report="nativeReport"
      />
      <div v-if="ready && page === 'versions'" class="gs-stack">
        <div v-if="entry" class="gs-row spread">
          <strong>{{ t('work') }}</strong>
          <button class="game-export" :disabled="locked || history" @click="emit('save')">
            {{ label(exported ? 'saved' : 'export') }}
          </button>
        </div>
        <template v-if="!managed">
          <strong>{{ t('externalHistory') }}</strong>
          <small v-if="!plan.reviews.length">{{ t('none') }}</small>
          <details v-for="r in plan.reviews" :key="r.at">
            <summary>
              {{ t(r.status) }} · {{ new Date(r.at).toLocaleString() }} · {{ r.scenario }}
            </summary>
            <pre>{{ r.summary }}</pre>
          </details>
        </template>
        <template v-else>
          <div v-if="agent.status" class="gs-stack agent-memory">
            <div class="gs-row spread">
              <strong>{{ t('agentMemory') }}</strong>
              <button class="agent-pin" :disabled="locked || !agent.editing" @click="agent.pin">
                {{ t('agentSave') }}
              </button>
            </div>
            <textarea
              v-model="agent.memory"
              rows="3"
              maxlength="6000"
              :placeholder="t('agentMemoryHint')"
              @input="agent.editing = true"
            />
            <details v-if="agent.status.memory.events.length">
              <summary>{{ t('agentTrace') }} · {{ agent.status.memory.events.length }}</summary>
              <div v-for="(e, i) in agent.status.memory.events" :key="i" class="agent-event">
                <small
                  >{{ t('agentEvent' + e.kind[0].toUpperCase() + e.kind.slice(1)) }} ·
                  {{ new Date(e.at).toLocaleString() }}</small
                >
                <div>{{ e.text }}</div>
              </div>
            </details>
          </div>
          <div class="gs-row">
            <input v-model="note" :placeholder="t('snapshotName')" maxlength="80" />
            <button :disabled="locked" @click="checkpoint">＋ {{ t('checkpoint') }}</button>
          </div>
          <small v-if="!current">{{ t('noVersions') }}</small>
          <template v-else>
            <select
              :value="current.id"
              :disabled="locked"
              :aria-label="t('versions')"
              @change="selectedVersion = ($event.target as HTMLSelectElement).value"
            >
              <option v-for="v in versions" :key="v.id" :value="v.id">
                {{ v.id === liveId ? '● ' : '' }}{{ new Date(v.createdAt).toLocaleString() }} ·
                {{ t(v.status) }} · {{ v.label }}
              </option>
            </select>
            <div class="gs-row">
              <button v-if="current.entry" :disabled="locked" @click="view(current)">
                {{ t('load') }}
              </button>
              <button :disabled="locked" @click="confirm = current.id">
                {{ t('restore') }}
              </button>
              <button
                v-if="current.entry"
                class="primary"
                :disabled="locked"
                @click="
                  guard(async () => {
                    await version('export', current.id)
                  })
                "
              >
                {{ t('package') }} · ZIP
              </button>
              <small v-else>{{ t('sourceOnly') }}</small>
            </div>
            <div v-if="confirm" class="gs-row gs-alert">
              {{ t('restoreQuestion') }}
              <button :disabled="locked" class="bad" @click="restore">{{ t('confirm') }}</button>
              <button @click="confirm = ''">{{ t('cancel') }}</button>
            </div>
            <small
              >{{ current.id }} · {{ current.files }} {{ t('file') }} ·
              {{ Math.ceil(current.bytes / 1024) }} KiB</small
            >
            <details v-if="current.report">
              <summary>{{ t('versionReport') }}</summary>
              <pre>{{ current.report }}</pre>
            </details>
            <div class="gs-row">
              <select v-model="baseVersion" :aria-label="t('reviewVersion')">
                <option value="">{{ t('changes') }}</option>
                <option v-for="v in versions" :key="v.id" :value="v.id">
                  {{ new Date(v.createdAt).toLocaleString() }} · {{ v.label }}
                </option>
              </select>
              <button :disabled="locked" @click="compare">{{ t('compare') }}</button>
            </div>
            <small v-if="changes && !changes.length">{{ t('noDiff') }}</small>
            <details v-for="f in changes" :key="f.path">
              <summary>
                {{ t(f.kind) }} · {{ f.path }} · {{ f.beforeBytes }} → {{ f.afterBytes }} B
              </summary>
              <pre v-if="f.diff">{{ f.diff }}</pre>
            </details>
          </template>
        </template>
      </div>
    </section>
  </section>
</template>
<style>
@keyframes gs-run {
  to {
    opacity: 0.45;
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 20%, transparent);
  }
}
.chat-game-studio {
  display: flex;
  flex-direction: column;
  flex: 1 0 auto;
  min-height: min(410px, 100%);
  height: 0;
  min-width: 0;
  font-size: 12px;
  & .gs-row {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
    min-width: 0;
  }
  & .gs-row.spread {
    justify-content: space-between;
  }
  & .agent-bar {
    padding: 7px 9px;
    border-bottom: 1px solid var(--border);
    flex: none;
  }
  & .agent-state {
    font-size: 11px;
    color: var(--text-muted);
  }
  & .agent-state.running::before {
    display: inline-block;
    content: '';
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--accent);
    margin-right: 6px;
    animation: gs-run 1.2s infinite alternate;
  }
  & .gs-dock .game-commands {
    padding: 10px 0;
  }
  & .agent-goal {
    margin-bottom: 9px;
  }
  & .agent-memory {
    border-bottom: 1px solid var(--border);
    padding-bottom: 12px;
  }
  & .agent-memory textarea {
    resize: vertical;
  }
  & .agent-event {
    margin-top: 9px;
    white-space: pre-wrap;
  }
  & .agent-event small {
    color: var(--text-muted);
  }
  & .gs-actions,
  & .gs-alert,
  & .game-pages {
    padding: 6px 9px;
    flex: none;
  }
  & .gs-goal {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1;
    min-width: 48px;
  }
  & .gs-alert {
    background: var(--bg);
    overflow: auto;
    max-height: 96px;
    overflow-wrap: anywhere;
  }
  & .game-pages {
    border-block: 1px solid var(--border);
    gap: 0;
    padding: 0 5px;
  }
  & .gs-preview {
    display: flex;
    flex: 1 0 175px;
    min-width: 0;
    min-height: 175px;
    overflow: hidden;
    background: var(--bg);
  }
  & .gs-preview.empty.folded {
    display: none;
  }
  & .gs-preview > .chat-game-player {
    width: 100%;
    flex: 1;
  }
  & .gs-empty {
    margin: auto;
    text-align: center;
    max-width: 340px;
    padding: 16px;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }
  & .gs-empty strong {
    color: var(--text);
    font-size: 16px;
  }
  & .gs-empty .gs-row {
    justify-content: center;
  }
  & .gs-dock {
    position: relative;
    min-height: 138px;
    flex: 0 1 46%;
    padding: 12px;
    overflow: auto;
    overscroll-behavior: contain;
    overflow-wrap: anywhere;
    scrollbar-width: thin;
  }
  & .gs-dock.full {
    flex: auto;
  }
  & .gs-dock .gs-stack {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 10px;
  }
  &
    :is(.gs-row, .gs-stack, .gs-empty)
    :is(button, input, textarea, select):not(.chat-game-player *) {
    min-width: 0;
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 4px 8px;
    font: inherit;
    line-height: 1.5;
    color: var(--text);
    background: var(--bg);
    max-width: 100%;
  }
  & .gs-row > :is(select, input:not([type='checkbox'])) {
    flex: 1 1 80px;
  }
  & .gs-stack textarea {
    resize: vertical;
  }
  & :is(.gs-row, .gs-stack, .gs-empty) button:not(.chat-game-player *) {
    background: transparent;
    cursor: pointer;
  }
  &
    :is(.gs-row, .gs-stack, .gs-empty)
    button:is(.primary, [aria-pressed='true']):not(.chat-game-player *) {
    background: var(--accent-18);
    color: var(--accent-fg);
    border-color: transparent;
  }
  & :is(.gs-row, .gs-stack, .gs-empty) button:enabled:hover {
    background: var(--bg-hover);
    color: var(--text);
  }
  & button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  & .gs-row.gs-actions button:not(.primary) {
    border-color: transparent;
    color: var(--text-muted);
  }
  & .gs-row.gs-actions button.primary {
    font-weight: 600;
  }
  & .gs-row.game-pages button {
    flex: auto;
    padding: 7px 4px;
    border: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    color: var(--text-muted);
  }
  & .gs-row.game-pages button[aria-current] {
    color: var(--accent-fg);
    border-color: currentColor;
    font-weight: 600;
  }

  @container (width < 420px) {
    & .game-commands.gs-row {
      gap: 2px;
      padding: 5px 6px;
    }
    & .game-commands.gs-row button {
      padding: 4px 5px;
    }
    & .gs-row.game-pages button {
      font-size: 11px;
      padding: 6px 2px;
    }
    & .gs-dock {
      padding: 9px;
    }
  }
  & .gs-stack summary {
    padding: 5px 0;
    cursor: pointer;
  }
  & .gs-stack pre {
    margin: 6px 0;
    user-select: text;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 230px;
    overflow: auto;
    font: 11px/1.6 var(--mono);
    background: var(--bg);
    padding: 8px;
  }
  & small {
    color: var(--text-muted);
    font-size: 11px;
  }
  & .bad {
    color: var(--danger, #e76765);
  }
  & .good {
    color: var(--success, #23aa78);
  }
}
</style>
