<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useStudioI18n } from '../composables/useStudioI18n'
import { useProjectStore } from '../stores/project'
import { gameEngines } from '../features/chat/gameWorkspace'
import { useGameWorkspace } from '../features/chat/useGameWorkspace'
import type { GameWorkspaceProject } from '@shared/gameWorkspace'
import ChatGamePlayer from './ChatGamePlayer.vue'

const ChatGameEconomy = defineAsyncComponent(() => import('./ChatGameEconomy.vue'))
const props = defineProps<{
  workspace: string
  workspaceName: string
  sessionId?: string
  visible: boolean
  request?: { path: string }
}>()
const emit = defineEmits<{
  open: [path: string]
  editAsset: [id: string]
  prompt: [text: string]
  changed: []
}>()
const { t } = useStudioI18n()
const label = (key: string, data: Record<string, string | number> = {}) =>
  t('studio.chat.gameWorkspace.' + key, data)
const store = useProjectStore()
const {
  info,
  selected,
  override,
  targets,
  target,
  kind,
  context,
  job,
  entry,
  selectedFile,
  html,
  error,
  building,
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
defineExpose({ context, selectedFile, built })

const pages = ['play', 'plan', 'canvas', 'economy', 'tests'] as const
const page = ref<(typeof pages)[number]>('play')
const genres = ['survivor', 'platformer', 'tower_defense', 'card_dbg', 'avg_dialogue']
const genreLabel = (genre: string) => t('studio.chat.oneSentenceGame.genres.' + genre)
const creating = ref(false)
const name = ref('')
const mode = ref<'2d' | '3d'>('2d')
const engineLabel = computed(() => gameEngines[kind.value] || label('folder'))
const autodetected = computed(
  () => gameEngines[target.value?.kind ?? info.value?.kind ?? 'folder'] || label('folder')
)
const native = computed(() => ['unity', 'unreal', 'godot', 'cocos'].includes(kind.value))
const source = computed(() =>
  target.value?.buildable ? target.value.path + '/src/main.js' : entry.value
)
const title = (item: GameWorkspaceProject) =>
  item.title ||
  (item.buildable ? item.path.split('/').at(-2) : '') ||
  item.entry ||
  (item.path === '.' ? props.workspaceName : item.path)
const selectionTitle = computed(() => (target.value ? title(target.value) : props.workspaceName))
const assets = computed(() =>
  info.value?.isStudio
    ? store.assets.filter((a) =>
        page.value === 'plan'
          ? a.type === 'gameSystem'
          : a.type === 'canvas' || a.type === 'subgraph'
      )
    : []
)
const files = computed(() => {
  if (page.value === 'plan') return info.value?.documents ?? []
  return (info.value?.assets ?? []).filter(
    (path) => /\.(csv|tsv|xlsx?|json)$/i.test(path) === (page.value === 'economy')
  )
})
const report = computed(() => job.value?.smoke)
const message = computed(() => {
  if (/GAME_WORKSPACE_INVALID_PATH|ENOENT|EACCES|EPERM/.test(error.value))
    return label('unavailable')
  if (error.value.includes('GAME_WORKSPACE_TOO_LARGE')) return label('large')
  if (error.value.includes('GAME_WORKSPACE_EMPTY')) return label('empty')
  if (error.value.includes('GAME_WORKSPACE_ENCODING')) return label('invalidText')
  return error.value
})
const verdict = computed(() =>
  building.value ? 'building' : job.value?.status === 'error' ? 'fail' : report.value?.status
)
const diagnostic = computed(() =>
  Array.from(
    new Set(
      [
        error.value,
        job.value?.error,
        ...(report.value?.errors ?? []),
        ...(report.value?.warnings ?? [])
      ].filter(Boolean)
    )
  ).join('\n')
)
function prompt(text: string) {
  emit('prompt', (context.value ? label('context', context.value) + '\n\n' : '') + text)
}
function diagnose(log?: string) {
  const details = log || [diagnostic.value, ...(job.value?.logs.slice(-12) ?? [])].join('\n')
  prompt(label('repairPrompt') + '\n\n' + details.slice(0, 5000))
}
function go(next: (typeof pages)[number]) {
  page.value = next
  creating.value = false
}
function changeTarget(event: Event) {
  select((event.target as HTMLSelectElement).value)
  go('play')
}
async function submit() {
  if (busy.value || !name.value.trim()) return
  await create(mode.value, name.value.trim())
  if (!error.value) {
    name.value = ''
    go('play')
  }
}
watch(
  () => props.request,
  () => go('play')
)
</script>
<template>
  <section class="chat-game-workspace" :aria-label="label('title')">
    <div class="game-toolbar">
      <select
        v-if="targets.length"
        class="game-target"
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
        :disabled="busy"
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
    <nav class="game-pages">
      <button
        v-for="id in pages"
        :key="id"
        :data-page="id"
        :aria-current="page === id && !creating ? 'page' : undefined"
        @click="go(id)"
      >
        {{ label(id) }}<i v-if="id === 'tests' && verdict" :class="verdict" />
      </button>
    </nav>
    <div v-if="error" class="game-error" role="alert">{{ message }}</div>
    <form v-if="creating" class="game-section game-form" @submit.prevent="submit">
      <h3>{{ label('new') }}</h3>
      <input
        v-model="name"
        maxlength="80"
        :placeholder="label('name')"
        :aria-label="label('name')"
        required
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
        <button type="submit" class="primary game-create" :disabled="!name.trim() || busy">
          {{ label('create') }}
        </button>
        <button type="button" @click="creating = false">{{ label('cancel') }}</button>
      </div>
    </form>
    <div v-else-if="!info" class="game-section">
      <p v-if="busy" role="status">{{ label('loading') }}</p>
    </div>
    <template v-else-if="page === 'play'">
      <div v-if="target" class="game-actions game-commands">
        <button v-if="entry && !html" class="game-run primary" :disabled="busy" @click="run">
          ▶ {{ label('run') }}
        </button>
        <button
          v-if="target.buildable"
          class="game-build"
          :class="{ primary: !entry }"
          :disabled="busy"
          @click="build"
        >
          {{ label(building ? 'building' : 'build') }}
        </button>
        <button v-if="source" @click="emit('open', source)">{{ label('source') }}</button>
        <button v-if="entry" class="game-export" :disabled="busy" @click="save">
          {{ label(exported ? 'saved' : 'export') }}
        </button>
        <button
          class="game-continue"
          :title="label('draft')"
          @click="prompt(label('continuePrompt'))"
        >
          {{ label('again') }}
        </button>
      </div>
      <div
        v-if="verdict === 'fail' || verdict === 'warn'"
        :class="['game-notice', verdict]"
        role="status"
      >
        <span
          >{{ label(verdict) }}
          <span v-if="verdict === 'fail' && entry" class="game-previous">{{
            label('previous')
          }}</span></span
        >
        <button @click="go('tests')">{{ label('details') }}</button>
        <button class="game-diagnose" :title="label('draft')" @click="diagnose()">
          {{ label('diagnose') }}
        </button>
      </div>
      <ChatGamePlayer
        v-if="visible && html"
        :html="html"
        :title="selectionTitle"
        @diagnose="diagnose"
      />
      <div v-else-if="!html" class="game-section game-start">
        <div v-if="building" role="status">
          <h3>{{ label('building') }}</h3>
          <pre>{{ job?.logs.slice(-8).join('\n') }}</pre>
        </div>
        <template v-else>
          <svg class="game-mark" viewBox="0 0 36 36" aria-hidden="true">
            <path d="M5 10 18 3l13 7v16l-13 7L5 26Z M5 10l13 7 13-7M18 17v16M12 7l13 7v7" />
          </svg>
          <h3>{{ target ? selectionTitle : label('noGame') }}</h3>
          <p>
            {{
              target?.buildable
                ? label('managed')
                : native
                  ? label('native', { engine: engineLabel })
                  : info.isStudio && !entry
                    ? label('intro')
                    : label('standalone')
            }}
          </p>
          <button v-if="info.isStudio && !target" class="primary" @click="creating = true">
            ＋ {{ label('new') }}
          </button>
          <div v-if="!target" class="game-actions genres" :title="label('draft')">
            <button
              v-for="genre in genres"
              :key="genre"
              @click="
                prompt(
                  label(info.isStudio ? 'playGenre' : 'externalNew', { genre: genreLabel(genre) })
                )
              "
            >
              {{ genreLabel(genre) }}
            </button>
          </div>
          <p v-if="!info.isStudio && !target">{{ label('localTip') }}</p>
          <p v-if="info.truncated">{{ label('partial') }}</p>
        </template>
      </div>
    </template>
    <div v-else-if="page === 'tests'" class="game-section">
      <h3>{{ label('testTitle') }}</h3>
      <strong v-if="verdict" :class="verdict">{{ label(verdict) }}</strong>
      <p v-else>{{ label('emptyTest') }}</p>
      <p v-if="report">
        {{
          label('metrics', {
            frames: report.metrics.frames,
            distinct: report.metrics.distinctFrames,
            luma: report.metrics.averageLuma.toFixed(1),
            ms: Math.round(report.metrics.durationMs)
          })
        }}
      </p>
      <pre v-if="diagnostic">{{ diagnostic }}</pre>
      <div class="game-actions">
        <button v-if="diagnostic" class="game-diagnose" :title="label('draft')" @click="diagnose()">
          {{ label('diagnose') }}
        </button>
        <button :title="label('draft')" @click="prompt(label('testPrompt'))">
          {{ label('testAction') }}
        </button>
      </div>
      <template v-if="job?.logs.length">
        <h4>{{ label('logs') }}</h4>
        <pre>{{ job.logs.join('\n') }}</pre>
      </template>
    </div>
    <div v-else :key="page" class="game-section">
      <ChatGameEconomy v-if="page === 'economy'" :is-studio="info.isStudio" @prompt="prompt" />
      <h3>
        {{ label(page === 'plan' ? 'planTitle' : page === 'canvas' ? 'canvasTitle' : 'data') }}
      </h3>
      <button
        v-if="page === 'plan' || (page === 'canvas' && info.isStudio)"
        class="prompt"
        :title="label('draft')"
        @click="prompt(label(page + 'Prompt'))"
      >
        {{ label(page + 'Action') }}
      </button>
      <p v-if="page === 'canvas' && !info.isStudio">{{ label('externalCanvas') }}</p>
      <template v-if="page !== 'economy'">
        <button
          v-for="asset in assets"
          :key="asset.id"
          class="file"
          :title="asset.name"
          @click="emit('editAsset', asset.id)"
        >
          {{ asset.name }} ↗
        </button>
      </template>
      <button
        v-for="path in files"
        :key="path"
        class="file"
        :title="path"
        @click="emit('open', path)"
      >
        {{ path }}
      </button>
      <p v-if="!files.length && (page === 'economy' || !assets.length)">{{ label('noFiles') }}</p>
      <p v-if="info.truncated">{{ label('partial') }}</p>
    </div>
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
.game-pages,
.game-actions,
.game-notice {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: none;
}
.game-toolbar {
  padding: 7px 8px 0;
}
.game-actions,
.game-notice {
  flex-wrap: wrap;
}
.game-pages {
  overflow: auto;
  scrollbar-width: none;
  padding: 2px 8px 0;
  gap: 3px;
  border-bottom: 1px solid var(--border);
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
  max-width: 40%;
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
.game-pages button {
  flex: none;
  position: relative;
  border-radius: 0;
  padding: 5px 8px;
  color: var(--text-muted);
  border-bottom: 2px solid transparent;
}
.game-pages button[aria-current] {
  color: var(--text);
  border-bottom-color: var(--accent-fg);
}
.game-pages i {
  position: absolute;
  border-radius: 50%;
  width: 5px;
  height: 5px;
  top: 5px;
  right: 1px;
  background: currentColor;
}
.game-actions button,
.prompt {
  border-color: var(--border);
}
.game-commands,
.game-notice {
  padding: 7px 9px;
  border-bottom: 1px solid var(--border);
}
.game-notice {
  background: var(--bg);
  font-size: 11px;
}
.game-notice span {
  margin-right: auto;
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
.game-error,
.fail {
  color: var(--danger, #e76765);
}
.warn {
  color: var(--warning, #dc912a);
}
.pass {
  color: var(--success, #23aa78);
}
.file {
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 5px 6px;
  margin: -3px 0;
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
  .game-pages {
    gap: 0;
    padding: 1px 3px 0;
    justify-content: space-between;
  }
  button,
  .game-pages button,
  select {
    font-size: 11px;
    padding: 3px 4px;
  }
  .game-section,
  .game-commands {
    padding: 7px;
  }
}
.chat-game-workspace .chat-game-player {
  min-height: 178px;
}
@container (width < 460px) {
  .game-commands,
  .game-notice {
    padding: 4px 6px;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: thin;
    white-space: nowrap;
  }
  .game-commands button,
  .game-notice button {
    flex: none;
  }
  .game-notice .game-previous {
    display: none;
  }
}
@container (width < 240px) {
  .game-notice .game-diagnose {
    display: none;
  }
}
</style>
