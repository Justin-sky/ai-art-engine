<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { SshHost, SshHostDraft, SshRequest } from '@shared/sshWorkspace'
import { useSshWorkspaces } from '../../composables/useSshWorkspaces'

const props = defineProps<{ picker?: boolean; start?: 'list' | 'form' | 'import' }>()
const emit = defineEmits<{ selected: [host: SshHost]; back: [] }>()
const { labels: l, hosts, request } = useSshWorkspaces()
const view = ref(props.start ?? 'list')
const empty = (): SshHostDraft => ({ alias: '', host: '', username: '', port: 22, auth: 'agent' })
const draft = ref<SshHostDraft>(empty())
const candidates = ref<SshHostDraft[]>([])
const selected = ref<string[]>([])
const deleting = ref('')
const error = ref('')
const notice = ref('')
const busy = ref(false)
const testing = ref(false)
const previous = computed(() => hosts.value.find((h) => h.id === draft.value.id))
const sameLogin = computed(() => {
  const h = previous.value,
    d = draft.value
  return (
    h &&
    h.host === d.host.trim().toLowerCase() &&
    h.port === d.port &&
    h.username === d.username.trim()
  )
})
const stored = computed(
  () =>
    sameLogin.value &&
    previous.value?.hasSecret &&
    previous.value.auth === draft.value.auth &&
    previous.value.identityFile === draft.value.identityFile
)
const valid = computed(() => {
  const d = draft.value
  return (
    d.alias.trim() &&
    d.host.trim() &&
    d.username.trim() &&
    Number.isInteger(d.port) &&
    d.port > 0 &&
    d.port <= 65535 &&
    (d.auth !== 'key' || d.identityFile?.trim()) &&
    (d.auth !== 'password' || stored.value || d.secret)
  )
})
function clear() {
  notice.value = ''
  error.value = ''
  deleting.value = ''
}
watch(draft, clear, { deep: true, flush: 'sync' })
function edit(host?: SshHostDraft) {
  draft.value = host ? { ...host } : empty()
  view.value = 'form'
}
function back() {
  clear()
  draft.value = empty()
  candidates.value = []
  selected.value = []
  if (props.picker && (view.value === 'list' || props.start !== 'list')) emit('back')
  else view.value = 'list'
}
async function run(input: SshRequest) {
  if (busy.value) return
  clear()
  busy.value = true
  testing.value = input.action === 'test'
  try {
    const result = await request(input)
    if (result.error) error.value = result.error
    else if (!result.cancelled) {
      if (result.keyPath) draft.value.identityFile = result.keyPath
      if (input.action === 'save' && result.host) success(result.host, l.value.saved)
      if (input.action === 'test') notice.value = input.draft.alias + ' · ' + l.value.ok
      if (input.action === 'delete') notice.value = l.value.deleted
      if (input.action === 'import') {
        candidates.value = result.imported ?? []
        selected.value = []
        if (!candidates.value.length) error.value = l.value.none
      }
    }
  } finally {
    busy.value = false
    testing.value = false
  }
}
function success(host: SshHost, message: string) {
  draft.value = empty()
  candidates.value = []
  selected.value = []
  view.value = 'list'
  notice.value = message
  if (props.picker) emit('selected', host)
}
function saveOrTest(action: 'test' | 'save') {
  if (!valid.value) return
  const data = { ...draft.value }
  if (data.auth === 'agent' || data.clearSecret) delete data.secret
  if (data.auth !== 'key') delete data.identityFile
  void run({ action, draft: data })
}
function changeAuth() {
  draft.value.secret = ''
  draft.value.clearSecret = false
}
function startImport() {
  view.value = 'import'
  void run({ action: 'import' })
}
const duplicate = (alias: string) =>
  hosts.value.some((h) => h.alias.toLowerCase() === alias.toLowerCase())
const eligible = computed(() => candidates.value.map((h) => h.alias).filter((a) => !duplicate(a)))
async function importSelected() {
  if (busy.value) return
  clear()
  busy.value = true
  let first: SshHost | undefined
  let count = 0
  try {
    for (const item of candidates.value) {
      if (!selected.value.includes(item.alias) || duplicate(item.alias)) continue
      const result = await request({ action: 'save', draft: { ...item } })
      if (!result.host) {
        error.value = item.alias + ' · ' + (result.error || l.value.failed)
        return
      }
      first ??= result.host
      count++
      selected.value = selected.value.filter((alias) => alias !== item.alias)
    }
    if (first) success(first, l.value.imported + ' · ' + count)
  } finally {
    busy.value = false
  }
}
onMounted(async () => {
  await run({ action: 'catalog' })
  if (props.start === 'import') startImport()
})
</script>
<template>
  <div class="ssh-hosts" :class="{ picker }" :aria-busy="busy">
    <header>
      <h3>
        {{
          view === 'list'
            ? l.hosts
            : view === 'import'
              ? l.imports
              : draft.id
                ? l.editHost
                : l.create
        }}
      </h3>
      <button
        v-if="picker || view !== 'list'"
        type="button"
        class="quiet"
        :disabled="busy"
        @click="back"
      >
        ‹ {{ l.back }}
      </button>
    </header>
    <template v-if="view === 'list'">
      <p>{{ hosts.length ? l.description : l.empty }}</p>
      <div class="row actions">
        <button type="button" class="primary ssh-new" :disabled="busy" @click="edit()">
          ＋ {{ l.add }}
        </button>
        <button type="button" class="ssh-import" :disabled="busy" @click="startImport">
          {{ l.import }}
        </button>
      </div>
      <div v-for="host in hosts" :key="host.id" class="host-card">
        <div class="row">
          <span class="host-info"
            ><strong>{{ host.alias }}</strong
            ><small
              >{{ host.username }}@{{ host.host }}:{{ host.port }} · {{ l[host.auth] }}</small
            ></span
          >
          <button v-if="picker" type="button" :disabled="busy" @click="emit('selected', host)">
            {{ l.choose }}
          </button>
          <button
            type="button"
            :disabled="busy"
            @click="run({ action: 'test', draft: { ...host } })"
          >
            {{ l.test }}
          </button>
          <button type="button" :disabled="busy" @click="edit(host)">{{ l.edit }}</button>
          <button type="button" class="danger quiet" :disabled="busy" @click="deleting = host.id">
            {{ l.remove }}
          </button>
        </div>
        <div v-if="deleting === host.id" class="row warning">
          <span>{{ l.removeQuestion }}</span>
          <button type="button" @click="deleting = ''">{{ l.cancel }}</button>
          <button type="button" class="danger" @click="run({ action: 'delete', hostId: host.id })">
            {{ l.remove }}
          </button>
        </div>
      </div>
    </template>
    <template v-else-if="view === 'import'">
      <p>{{ l.importHint }}</p>
      <div class="row actions">
        <button type="button" :disabled="busy" @click="startImport">{{ l.defaultFile }}</button>
        <button type="button" :disabled="busy" @click="run({ action: 'import', pickFile: true })">
          {{ l.pick }}
        </button>
      </div>
      <template v-if="candidates.length">
        <div class="imports">
          <div v-for="item in candidates" :key="item.alias" class="row host-card">
            <label class="check">
              <input
                v-model="selected"
                type="checkbox"
                :value="item.alias"
                :disabled="busy || duplicate(item.alias)"
              />
              <span class="host-info"
                ><strong>{{ item.alias }}</strong
                ><small
                  >{{ item.username }}@{{ item.host }}:{{ item.port }} · {{ l[item.auth] }}</small
                ><small v-if="item.identityFile">{{ item.identityFile }}</small></span
              >
            </label>
            <small v-if="duplicate(item.alias)">{{ l.duplicate }}</small>
            <button type="button" :disabled="busy" @click="edit(item)">{{ l.review }}</button>
          </div>
        </div>
        <div class="row end">
          <button
            type="button"
            :disabled="busy || !eligible.length"
            @click="selected = [...eligible]"
          >
            {{ l.selectAll }}
          </button>
          <button
            type="button"
            class="primary ssh-import-selected"
            :disabled="busy || !selected.length"
            @click="importSelected"
          >
            {{ l.importSelected }} ({{ selected.length }})
          </button>
        </div>
      </template>
    </template>
    <form v-else autocomplete="off" @submit.prevent="saveOrTest('save')">
      <fieldset :disabled="busy">
        <label
          >{{ l.alias
          }}<input
            v-model.trim="draft.alias"
            name="alias"
            placeholder="dev-server"
            required
            maxlength="80"
        /></label>
        <div class="address">
          <label
            >{{ l.address
            }}<input v-model.trim="draft.host" name="host" placeholder="192.168.1.10" required
          /></label>
          <label
            >{{ l.port
            }}<input
              v-model.number="draft.port"
              name="port"
              type="number"
              min="1"
              max="65535"
              required
          /></label>
        </div>
        <label
          >{{ l.user
          }}<input v-model.trim="draft.username" name="username" placeholder="dev" required
        /></label>
        <label
          >{{ l.auth }}
          <select v-model="draft.auth" name="auth" @change="changeAuth">
            <option value="agent">{{ l.agent }}</option>
            <option value="key">{{ l.key }}</option>
            <option value="password">{{ l.password }}</option>
          </select>
        </label>
        <label v-if="draft.auth === 'key'"
          >{{ l.key }}
          <span class="row"
            ><input v-model="draft.identityFile" name="identityFile" required /><button
              type="button"
              @click="run({ action: 'pick-key' })"
            >
              {{ l.browse }}
            </button></span
          >
        </label>
        <label v-if="draft.auth !== 'agent'"
          >{{ draft.auth === 'password' ? l.password : l.passphrase }}
          <input
            v-model="draft.secret"
            type="password"
            name="secret"
            autocomplete="new-password"
            :disabled="draft.clearSecret"
            :placeholder="stored ? l.stored : ''"
            :required="draft.auth === 'password' && !stored"
          />
        </label>
        <label v-if="stored && draft.auth === 'key'" class="check"
          ><input v-model="draft.clearSecret" type="checkbox" />{{ l.clear }}</label
        >
        <p>{{ draft.auth === 'agent' ? l.agentHint : l.secretHint }}</p>
        <p v-if="previous && !sameLogin" class="warning">{{ l.change }}</p>
        <div class="row end">
          <button type="button" class="test" :disabled="!valid" @click="saveOrTest('test')">
            {{ l.test }}
          </button>
          <button type="button" @click="back">{{ l.cancel }}</button>
          <button type="submit" class="primary ssh-save" :disabled="!valid">
            {{ picker ? l.saveChoose : l.save }}
          </button>
        </div>
      </fieldset>
    </form>
    <div
      v-if="busy || error || notice"
      class="status"
      :class="{ danger: error, success: notice }"
      role="status"
    >
      {{ busy ? (testing ? l.checking : l.busy) : error || notice }}
    </div>
  </div>
</template>
<style scoped>
.ssh-hosts {
  color: var(--text);
  font-size: 13px;
  min-width: 0;
  max-width: 820px;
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

header {
  margin-bottom: 16px;
}
.actions {
  margin: 16px 0;
  flex-wrap: wrap;
}
fieldset {
  display: grid;
  gap: 13px;
  min-width: 0;
  padding: 0;
  margin: 0;
  border: none;
}
.address {
  display: grid;
  gap: 12px;
  grid-template-columns: 1fr 100px;
}
.host-card {
  padding: 12px 0;
  border-top: 1px solid var(--border);
}
.host-card .row,
.host-card.row {
  flex-wrap: wrap;
}
.host-card button {
  min-height: 28px;
  padding: 4px 9px;
  font-size: 12px;
}
.host-info,
.check {
  flex: 1;
  min-width: 128px;
  overflow-wrap: anywhere;
}
.host-info small {
  display: block;
}
.warning {
  color: var(--danger-muted);
  margin-top: 6px;
}
.imports {
  max-height: min(35vh, 320px);
  overflow-y: auto;
}
</style>
