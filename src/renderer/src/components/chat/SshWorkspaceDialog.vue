<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { SshDirectory, SshFolderList, SshHost } from '@shared/sshWorkspace'
import { useSshWorkspaces } from '../../composables/useSshWorkspaces'
import SshHostsPanel from '../settings/SshHostsPanel.vue'
const emit = defineEmits<{ close: []; bind: [dir: SshDirectory] }>()
const dialog = ref<HTMLDialogElement>()
const { hosts, request, refresh, labels: l } = useSshWorkspaces()
const hostId = ref('')
const host = computed(() => hosts.value.find((h) => h.id === hostId.value))
const panel = ref<'form' | 'import' | 'list'>()
const path = ref('')
const writable = ref(false)
const folder = ref<SshFolderList>()
const error = ref('')
const busy = ref(false)
const tested = ref('')
const validPath = computed(() => path.value.startsWith('/') && !!path.value.replaceAll('/', ''))
watch(
  path,
  () => {
    folder.value = undefined
    error.value = ''
  },
  { flush: 'sync' }
)
function reset() {
  path.value = ''
  folder.value = undefined
  tested.value = ''
  error.value = ''
  writable.value = false
}
watch(hostId, reset, { flush: 'sync' })
function select(value?: SshHost) {
  panel.value = undefined
  reset()
  hostId.value = value?.id ?? host.value?.id ?? hosts.value[0]?.id ?? ''
}
function changeHost(e: Event) {
  const choice = (e.target as HTMLSelectElement).value
  if (choice === 'form' || choice === 'import' || choice === 'list') {
    ;(e.target as HTMLSelectElement).value = hostId.value
    panel.value = choice
  } else hostId.value = choice
}
async function connect(action: 'browse' | 'test' | 'bind', target = path.value) {
  if (!host.value || busy.value) return
  const id = host.value.id
  error.value = ''
  tested.value = ''
  busy.value = true
  try {
    const result = await request(
      action === 'test'
        ? { action, draft: { ...host.value } }
        : action === 'browse'
          ? { action, hostId: id, path: target }
          : { action, hostId: id, path: target, writable: writable.value }
    )
    if (result.error) {
      error.value = result.error
      return
    }
    if (result.cancelled) return
    if (result.folder) {
      path.value = result.folder.path
      folder.value = result.folder
    }
    if (result.directory) emit('bind', result.directory)
    else tested.value = l.value.ok
  } finally {
    busy.value = false
  }
}
function up() {
  const dir = folder.value?.path
  if (dir) void connect('browse', dir.slice(0, dir.lastIndexOf('/')) || '/')
}
function close() {
  if (!busy.value) emit('close')
}
onMounted(async () => {
  dialog.value?.showModal()
  const result = await refresh()
  if (result.error) error.value = result.error
  hostId.value = hosts.value[0]?.id ?? ''
})
</script>
<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="ssh-dialog"
      :aria-label="l.remote"
      @cancel.prevent="close"
      @keydown.stop
    >
      <SshHostsPanel v-if="panel" :start="panel" picker @selected="select" @back="select()" />
      <template v-else>
        <header>
          <h3>
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              aria-hidden="true"
            >
              <rect x="2" y="4" width="20" height="16" rx="3" />
              <path d="m6 9 3 3-3 3m6 0h5" /></svg
            >{{ l.remote }}
          </h3>
          <button
            type="button"
            class="quiet close"
            :aria-label="l.close"
            :disabled="busy"
            @click="close"
          >
            ×
          </button>
        </header>
        <div class="block">
          <label
            >{{ l.host }}
            <select class="ssh-host-select" :value="hostId" :disabled="busy" @change="changeHost">
              <option value="" disabled>{{ l.selectHost }}</option>
              <option v-for="h in hosts" :key="h.id" :value="h.id">
                {{ h.alias }} · {{ h.username }}@{{ h.host }}:{{ h.port }}
              </option>
              <option disabled>────────────</option>
              <option value="form">＋ {{ l.create }}</option>
              <option value="import">↓ {{ l.import }}</option>
              <option value="list">{{ l.manage }}</option>
            </select>
          </label>
          <div class="row links">
            <button type="button" class="quiet ssh-create" :disabled="busy" @click="panel = 'form'">
              ＋ {{ l.add }}
            </button>
            <button
              type="button"
              class="quiet ssh-import"
              :disabled="busy"
              @click="panel = 'import'"
            >
              {{ l.import }}
            </button>
            <button
              v-if="hosts.length"
              type="button"
              class="quiet"
              :disabled="busy"
              @click="panel = 'list'"
            >
              {{ l.manage }}
            </button>
          </div>
        </div>
        <div class="block">
          <label
            >{{ l.remoteDir }}
            <span class="row">
              <input
                v-model="path"
                class="ssh-path"
                :disabled="busy || !host"
                spellcheck="false"
                placeholder="/home/dev/project"
                @keydown.enter.prevent="connect('browse')"
              />
              <button
                type="button"
                class="ssh-browse"
                :disabled="busy || !host"
                @click="connect('browse')"
              >
                {{ l.browse }}
              </button>
            </span>
          </label>
          <p v-if="!folder">{{ l.folderHint }}</p>
          <div v-else class="browser">
            <div class="row folder-tools">
              <button
                type="button"
                class="quiet"
                :disabled="busy || folder.path === '/'"
                @click="up"
              >
                ↑ {{ l.up }}
              </button>
              <button type="button" class="quiet" :disabled="busy" @click="connect('browse', '')">
                {{ l.home }}
              </button>
            </div>
            <div class="folders">
              <p v-if="!folder.folders.length">{{ l.emptyDir }}</p>
              <button
                v-for="item in folder.folders"
                :key="item"
                type="button"
                class="quiet folder"
                :disabled="busy"
                @click="connect('browse', (folder.path === '/' ? '' : folder.path) + '/' + item)"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  aria-hidden="true"
                >
                  <path d="M2 6V4h6l2 2h8v10H2zm0 2h16" />
                </svg>
                <span>{{ item }}</span
                ><span>›</span>
              </button>
            </div>
          </div>
          <p v-if="path === '/'" class="danger">{{ l.invalidPath }}</p>
        </div>
        <div class="block">
          <div class="row access">
            <span>{{ l.access }}</span>
            <label class="check"
              ><input
                v-model="writable"
                :disabled="busy"
                name="access"
                type="radio"
                :value="false"
              />{{ l.readonly }}</label
            >
            <label class="check"
              ><input
                v-model="writable"
                :disabled="busy"
                name="access"
                type="radio"
                :value="true"
              />{{ l.writable }}</label
            >
          </div>
          <p>{{ writable ? l.writeHint : l.readHint }}</p>
        </div>
        <div
          v-if="busy || error || tested"
          class="status"
          :class="{ danger: error, success: tested }"
          role="status"
        >
          {{ busy ? l.checking : error || tested }}
        </div>
        <footer class="row end">
          <button type="button" class="test" :disabled="busy || !host" @click="connect('test')">
            {{ l.test }}
          </button>
          <button type="button" :disabled="busy" @click="close">{{ l.cancel }}</button>
          <button
            type="button"
            class="primary ssh-bind"
            :disabled="busy || !host || !validPath"
            @click="connect('bind')"
          >
            {{ l.bind }}
          </button>
        </footer>
      </template>
    </dialog>
  </Teleport>
</template>
<style scoped>
.ssh-dialog {
  width: min(520px, calc(100vw - 36px));
  box-sizing: border-box;
  max-height: calc(100dvh - 40px);
  margin: auto;
  padding: 20px 22px;
  background: var(--panel, var(--bg-elevated));
  color: var(--text);
  font-size: 13px;
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.38);
  overscroll-behavior: contain;
}
.ssh-dialog::backdrop {
  background: rgba(6, 9, 16, 0.6);
}

button,
input,
select {
  font: inherit;
  color: var(--text);
  box-sizing: border-box;
  min-width: 0;
}
button {
  appearance: none;
  display: inline-flex;
  gap: 6px;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: 7px;
  min-height: 32px;
  padding: 6px 12px;
  white-space: nowrap;
  font-size: 13px;
}
button.quiet {
  background: transparent;
  border-color: transparent;
}
button.primary {
  background: #3378df;
  color: #fff;
  border-color: transparent;
}
button:hover:not(:disabled) {
  background: color-mix(in srgb, #569fff 15%, var(--panel));
}
button.primary:hover:not(:disabled) {
  background: #2868ca;
}
button:disabled,
fieldset:disabled button {
  opacity: 0.55;
  cursor: default;
}
button:focus-visible,
input:focus,
select:focus {
  outline: 2px solid #579bf7;
  outline-offset: 1px;
}
input:not([type='checkbox'], [type='radio']),
select {
  width: 100%;
  height: 36px;
  background: var(--panel-inset);
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 6px 10px;
  font-size: 13px;
}
select option {
  background: var(--bg-elevated);
  color: var(--text);
}
input[type='checkbox'],
input[type='radio'] {
  accent-color: #509bff;
  margin: 0;
}
label {
  display: grid;
  gap: 7px;
  min-width: 0;
  color: var(--text);
  font-size: 13px;
}
header,
.row,
.check {
  display: flex;
  align-items: center;
  gap: 8px;
}
header {
  justify-content: space-between;
}
h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}
p,
.status,
small {
  margin: 0;
  color: var(--text-muted);
  line-height: 1.55;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.status {
  margin-top: 12px;
}
.success {
  color: var(--success, #53c999);
}
.danger {
  color: var(--danger-muted, #ef8181);
}
.end {
  justify-content: flex-end;
  flex-wrap: wrap;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}
.test {
  margin-right: auto;
}

h3 {
  display: flex;
  gap: 9px;
  align-items: center;
}
.close {
  font-size: 21px;
  padding: 0;
  width: 32px;
}
.block {
  margin-top: 18px;
}
.block p {
  margin-top: 8px;
}
.ssh-path {
  font-family: ui-monospace, monospace;
}
.links {
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 5px;
}
.links button {
  padding: 3px 0;
  font-size: 12px;
  color: var(--accent, #569fff);
  min-height: 24px;
}
.links button:last-child:nth-child(3) {
  margin-left: auto;
  color: var(--text-muted);
}
.access {
  flex-wrap: wrap;
  gap: 16px;
}
.browser {
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
  margin-top: 9px;
}
.folder-tools {
  justify-content: space-between;
  background: var(--bg-elevated);
  padding: 0 4px;
  border-bottom: 1px solid var(--border);
}
.folders {
  max-height: min(22vh, 175px);
  overflow-y: auto;
  padding: 4px;
}
.folders p {
  text-align: center;
  margin: 10px;
}
.folder {
  width: 100%;
  justify-content: flex-start;
  padding: 5px 8px;
  gap: 8px;
}
.folder svg,
h3 svg {
  color: var(--accent, #569fff);
  flex: none;
}
.folder span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.folder span:last-child {
  margin-left: auto;
  color: var(--text-muted);
}
footer {
  margin-top: 18px;
}
</style>
