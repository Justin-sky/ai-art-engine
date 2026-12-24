<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useStudioI18n } from '../composables/useStudioI18n'
import { useGameStudioText } from '../i18n/locales/gameStudio'
import { gameEngines } from '../features/chat/gameWorkspace'
import { useGameWorkspace } from '../features/chat/useGameWorkspace'
import type { GameWorkspaceProject } from '@shared/gameWorkspace'
import ChatGameStudio from './ChatGameStudio.vue'

const props = defineProps<{
  workspace: string
  workspaceName: string
  sessionId?: string
  visible: boolean
  request?: { path: string }
}>()
const emit = defineEmits<{
  open: [path: string, line?: number]
  prompt: [text: string]
  develop: [text: string]
  changed: []
}>()
const { t } = useStudioI18n()
const label = (key: string, data: Record<string, string | number> = {}) =>
  t('studio.chat.gameWorkspace.' + key, data)
const tx = useGameStudioText()
const studio = ref<InstanceType<typeof ChatGameStudio>>()
const brief = ref('')
const original = ref<{ path: string; brief: string }>()
const {
  info,
  selected,
  override,
  targets,
  target,
  kind,
  context: baseContext,
  job,
  entry,
  selectedFile,
  html,
  loadedAt,
  error,
  building,
  stop,
  busy,
  exported,
  select,
  refresh,
  built,
  create,
  build,
  run,
  save
} = useGameWorkspace(props, () => emit('changed'))
const context = computed(() => {
  const base = baseContext.value
  const extension = studio.value?.context
  if (!base || !extension) return base
  return { ...base, data: JSON.stringify({ ...JSON.parse(base.data), ...extension }) }
})
const beforeTask = (develop = false) => studio.value?.beforeTask(develop)
const consume = (id?: string) => studio.value?.consume(id)
defineExpose({ context, selectedFile, built, beforeTask, consume })
const genres = ['survivor', 'platformer', 'tower_defense', 'card_dbg', 'avg_dialogue']
const genreLabel = (genre: string) => t('studio.chat.oneSentenceGame.genres.' + genre)
const creating = ref(false)
const name = ref('')
const mode = ref<'2d' | '3d'>('2d')
const engineLabel = computed(() => gameEngines[kind.value] || label('folder'))
const autodetected = computed(
  () => gameEngines[target.value?.kind ?? info.value?.kind ?? 'folder'] || label('folder')
)
const title = (item: GameWorkspaceProject) =>
  item.title ||
  (item.buildable ? item.path.split('/').at(-2) : '') ||
  item.entry ||
  (item.path === '.' ? props.workspaceName : item.path)
const selectionTitle = computed(() => (target.value ? title(target.value) : props.workspaceName))
const message = computed(() => {
  if (/GAME_WORKSPACE_INVALID_PATH|ENOENT|EACCES|EPERM/.test(error.value))
    return label('unavailable')
  if (error.value.includes('GAME_WORKSPACE_TOO_LARGE')) return label('large')
  if (error.value.includes('GAME_WORKSPACE_EMPTY')) return label('empty')
  if (error.value.includes('GAME_WORKSPACE_ENCODING')) return label('invalidText')
  return error.value
})
function prompt(text: string) {
  emit('prompt', text)
}
function changeTarget(event: Event) {
  select((event.target as HTMLSelectElement).value)
  creating.value = false
}
function restored() {
  stop()
  void refresh()
  emit('changed')
}
async function accepted() {
  const path = target.value?.path
  stop()
  await refresh()
  emit('changed')
  if (path && target.value?.path === path && entry.value) await run()
}
async function submit(send = false) {
  const title = name.value.trim() || (send ? brief.value.trim().slice(0, 48) : '')
  if (busy.value || !title) return
  const goal = tx('fromGoal') + ' ' + mode.value + ' · ' + title + '\n' + brief.value.trim()
  await create(mode.value, title)
  if (!error.value) {
    if (target.value) original.value = { path: target.value.path, brief: brief.value.trim() }
    name.value = ''
    brief.value = ''
    creating.value = false
    const path = target.value?.path
    await nextTick()
    if (send) await studio.value?.initialized
    if (send && path && target.value?.path === path && props.visible) emit('develop', goal)
  }
}
watch(
  () => props.request,
  () => {
    creating.value = false
  }
)
</script>
<template>
  <section class="chat-game-workspace" :aria-label="label('title')">
    <div class="game-toolbar">
      <select
        v-if="targets.length"
        class="game-target"
        :disabled="busy || studio?.recording"
        :value="selected"
        :title="target?.path"
        :aria-label="label('project')"
        @change="changeTarget"
      >
        <option v-for="item in targets" :key="item.path" :value="item.path">
          {{ title(item) }}
        </option>
      </select>
      <strong v-else class="game-target" :title="workspace">{{ workspaceName }}</strong>
      <select
        v-model="override"
        class="game-engine"
        :aria-label="label('engine')"
        :title="label('engine') + ' · ' + engineLabel"
      >
        <option :value="undefined">{{ label('auto') }} · {{ autodetected }}</option>
        <option v-for="(text, id) in gameEngines" :key="id" :value="id">
          {{ text || label('folder') }}
        </option>
      </select>
      <button
        v-if="info?.isStudio"
        class="game-new icon"
        :title="label('new')"
        :aria-label="label('new')"
        :aria-pressed="creating"
        :disabled="busy || studio?.recording"
        @click="creating = !creating"
      >
        <svg viewBox="0 0 16 16"><path d="M8 2v12M2 8h12" /></svg>
      </button>
      <button
        class="game-refresh icon"
        :title="label('refresh')"
        :aria-label="label('refresh')"
        :disabled="busy"
        @click="refresh()"
      >
        <svg viewBox="0 0 16 16"><path d="M14 3v4h-4M14 7a6 6 0 1 0-.6 4" /></svg>
      </button>
    </div>
    <div v-if="error" class="game-error" role="alert">{{ message }}</div>
    <form v-if="creating" class="game-section game-form" @submit.prevent="submit()">
      <h3>{{ label('new') }}</h3>
      <input
        v-model="name"
        maxlength="80"
        :placeholder="label('name')"
        :aria-label="label('name')"
        required
      />
      <input
        v-model="brief"
        maxlength="500"
        :placeholder="tx('newBrief')"
        :aria-label="tx('newBrief')"
      />
      <div class="game-actions">
        <button
          v-for="id in ['2d', '3d'] as const"
          :key="id"
          type="button"
          :aria-pressed="mode === id"
          @click="mode = id"
        >
          {{ id === '2d' ? '2D · Canvas' : '3D · Three.js' }}
        </button>
      </div>
      <p>{{ label('newTip') }}</p>
      <div class="game-actions">
        <button
          type="button"
          class="primary game-develop"
          :disabled="(!name.trim() && !brief.trim()) || busy"
          @click="submit(true)"
        >
          {{ tx('buildGoal') }}
        </button>
        <button type="submit" class="game-create" :disabled="!name.trim() || busy">
          {{ label('create') }}
        </button>
        <button type="button" @click="creating = false">{{ label('cancel') }}</button>
      </div>
    </form>
    <div v-else-if="!info" class="game-section">
      <p v-if="busy" role="status">{{ label('loading') }}</p>
    </div>
    <div v-else-if="!target" class="game-section game-start">
      <svg class="game-mark" viewBox="0 0 36 36" aria-hidden="true">
        <path d="M5 10 18 3l13 7v16l-13 7L5 26Z M5 10l13 7 13-7M18 17v16M12 7l13 7v7" />
      </svg>
      <h3>{{ label('noGame') }}</h3>
      <p>{{ label(info.isStudio ? 'intro' : 'standalone') }}</p>
      <button v-if="info.isStudio" class="primary" @click="creating = true">
        ＋ {{ label('new') }}
      </button>
      <div class="game-actions genres" :title="label('draft')">
        <button
          v-for="genre in genres"
          :key="genre"
          @click="
            prompt(label(info.isStudio ? 'playGenre' : 'externalNew', { genre: genreLabel(genre) }))
          "
        >
          {{ genreLabel(genre) }}
        </button>
      </div>
      <p v-if="!info.isStudio">{{ label('localTip') }}</p>
      <p v-if="info.truncated">{{ label('partial') }}</p>
    </div>
    <ChatGameStudio
      v-if="info && target"
      v-show="!creating"
      ref="studio"
      :key="JSON.stringify([target.path, target.buildable, target.kind])"
      :workspace="workspace"
      :project="target"
      :title="selectionTitle"
      :brief="original?.path === target.path ? original.brief : undefined"
      :visible="visible && !creating"
      :html="html"
      :job="job"
      :entry="entry"
      :busy="busy"
      :building="building"
      :exported="exported"
      :loaded-at="loadedAt"
      @open="(path, line) => emit('open', path, line)"
      @prompt="prompt"
      @build="build"
      @run="run"
      @save="save"
      @restored="restored"
      @accepted="accepted"
      @develop="emit('develop', $event)"
    />
  </section>
</template>
<style scoped>
.chat-game-workspace {
  grid-area: 3 / 1;
  display: flex;
  flex-direction: column;
  container-type: inline-size;
  overflow: auto;
  min-width: 0;
  min-height: 0;
  color: var(--text);
  background: var(--bg-panel);
  line-height: 1.55;
}
.game-toolbar,
.game-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: none;
}
.game-toolbar {
  padding: 7px 8px 0;
}
.game-actions {
  flex-wrap: wrap;
}
.game-section {
  display: flex;
  flex: auto;
  flex-direction: column;
  gap: 10px;
  overflow: auto;
  padding: 14px;
  min-height: 112px;
  overflow-wrap: anywhere;
}
.game-section > * {
  flex-shrink: 0;
}
button,
select,
input {
  font: inherit;
  color: inherit;
  padding: 4px 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  min-width: 0;
}
select,
input {
  color: var(--text);
  border-color: var(--border);
  background: var(--bg);
}
input {
  cursor: text;
}
option {
  color: var(--text);
  background: var(--bg-panel);
}
.game-target {
  flex: 1;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  min-width: 0;
}
.game-engine {
  max-width: min(40%, 200px);
  font-size: 11px;
  color: var(--text-muted);
}
button.icon {
  flex: none;
  padding: 4px;
  line-height: 0;
}
svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.game-actions button,
.prompt {
  border-color: var(--border);
}
button.primary,
button[aria-pressed='true'],
button.prompt {
  color: var(--accent-fg);
  background: var(--accent-18);
  border-color: transparent;
}
button:hover:enabled {
  background: var(--bg-hover);
  color: var(--text);
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
.game-start {
  align-items: center;
  text-align: center;
}
.game-start::before,
.game-start::after {
  content: '';
  margin: auto;
}
.game-start p {
  max-width: 33em;
}
.game-mark {
  width: 38px;
  height: 38px;
  color: var(--accent-fg);
}
.genres {
  justify-content: center;
  max-width: 360px;
}
h3,
h4,
p,
pre {
  margin: 0;
}
h3 {
  font-size: 14px;
}
p {
  color: var(--text-muted);
}
pre,
.game-error {
  padding: 8px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
  background: var(--bg);
  font: 11px/1.6 var(--mono);
  text-align: left;
}
.game-error {
  max-height: 26%;
  overflow: auto;
  flex: none;
}
.game-error {
  color: var(--danger, #e76765);
}
@container (width < 340px) {
  .game-toolbar {
    flex-wrap: wrap;
    gap: 3px;
    padding: 4px 5px 0;
  }
  .game-engine {
    flex: 1;
    max-width: none;
  }
  .game-target {
    flex-basis: 100%;
  }
  button,
  select {
    font-size: 11px;
    padding: 3px 4px;
  }
  .game-section {
    padding: 7px;
  }
}
</style>
