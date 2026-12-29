<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { AgentWorkflow } from '@shared/agentWorkflow'
import { useStudioI18n } from '../composables/useStudioI18n'
import { agentNames } from '../features/chat/agents'
import {
  instantiateTemplate,
  workflowTemplate,
  type WorkflowTemplate
} from '../features/chat/workflowTemplates'
import { workflowLabels } from '../i18n/locales/chatWorkflowPane'
import { useWorkflowTemplates } from '../stores/workflowTemplates'
import WorkflowStar from './WorkflowStar.vue'

const props = defineProps<{ workflow?: AgentWorkflow; busy?: boolean; favoritesOnly?: boolean }>()
const emit = defineEmits<{ close: []; apply: [workflow: AgentWorkflow] }>()
const { t, locale } = useStudioI18n()
const l = computed(() => workflowLabels(locale.value))
const dialog = ref<HTMLDialogElement>()
const library = useWorkflowTemplates()
const favorites = ref(props.favoritesOnly || library.error === 'nameConflict')
const items = computed(() => (favorites.value ? library.favorites : library.items))
const name = ref(props.workflow ? library.titleFor(props.workflow, t('studio.chat.agentFlow')) : '')
const notice = ref('')
const confirm = ref<{ action: 'replace' | 'delete' | 'apply'; title: string }>()
const alreadyFavorite = computed(() => {
  if (!favorites.value || !props.workflow) return false
  const entry = library.find(name.value.trim())
  return entry?.favorite && library.matches(entry, props.workflow)
})
const saveLabel = computed(() => {
  if (confirm.value?.action === 'replace') return l.value.replaceTemplate
  if (!favorites.value) return l.value.saveTemplate
  return alreadyFavorite.value ? l.value.favorited : l.value.favorite
})
onMounted(() => dialog.value?.showModal())
onUnmounted(() => {
  library.error = undefined
})

function reset(message = '') {
  notice.value = message
  library.error = undefined
  confirm.value = undefined
}
function selectView(onlyFavorites: boolean) {
  reset()
  favorites.value = onlyFavorites
}
function starChanged(favorite: boolean) {
  reset(favorite ? l.value.favoriteSaved : l.value.favoriteRemoved)
}
function confirmed(action: 'replace' | 'delete' | 'apply', title: string) {
  notice.value = ''
  library.error = undefined
  if (confirm.value?.action === action && confirm.value.title === title) return true
  confirm.value = { action, title }
  return false
}
function saveCurrent() {
  if (props.busy || !props.workflow || library.unavailable || !name.value.trim()) return
  const entry = workflowTemplate(props.workflow, name.value)
  if (favorites.value) entry.favorite = true
  const previous = library.find(entry.title)
  const replace = !!previous && !library.matches(previous, entry)
  if (replace && !confirmed('replace', entry.title)) return
  if (library.save(entry, replace, props.workflow.id)) {
    reset(favorites.value ? l.value.favoriteSaved : l.value.templateSaved)
  }
}
function remove(item: WorkflowTemplate) {
  if (confirmed('delete', item.title) && library.remove(item.title)) {
    reset(l.value.templateDeleted)
  }
}
function apply(item: WorkflowTemplate) {
  if (props.busy || (props.workflow && !confirmed('apply', item.title))) return
  const draft = instantiateTemplate(item)
  confirm.value = undefined
  if (!draft) library.error = 'invalidTemplate'
  else emit('apply', draft)
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="template-library"
      :aria-label="favorites ? l.favorites : l.templates"
      @keydown.stop
      @cancel.prevent="emit('close')"
      @click.self="emit('close')"
    >
      <div class="window">
        <header>
          <h2>{{ l.templates }}</h2>
          <button type="button" :aria-label="t('common.close')" @click="emit('close')">×</button>
        </header>
        <nav>
          <button type="button" :aria-pressed="favorites" @click="selectView(true)">
            {{ l.favorites }} <span>{{ library.favorites.length }}</span>
          </button>
          <button type="button" :aria-pressed="!favorites" @click="selectView(false)">
            {{ l.allTemplates }} <span>{{ library.items.length }}</span>
          </button>
        </nav>
        <p>{{ favorites ? l.localFavorites : l.localTemplates }}</p>
        <form v-if="workflow && !library.unavailable" @submit.prevent="saveCurrent">
          <input
            v-model="name"
            maxlength="100"
            :placeholder="l.templateName"
            :aria-label="l.templateName"
            @input="reset()"
          />
          <button class="primary" type="submit" :disabled="busy || !name.trim() || alreadyFavorite">
            {{ saveLabel }}
          </button>
          <button v-if="confirm?.action === 'replace'" type="button" @click="confirm = undefined">
            {{ l.cancel }}
          </button>
        </form>
        <p v-else-if="!favorites && items.length">{{ l.noWorkflow }}</p>
        <p v-if="library.unavailable" role="alert">{{ l.templateUnavailable }}</p>
        <p v-else-if="library.error" role="alert">{{ l[library.error] }}</p>
        <p v-else-if="notice" role="status">{{ notice }}</p>
        <section v-if="items.length" :key="String(favorites)" class="list">
          <article v-for="item in items" :key="item.title">
            <WorkflowStar :source="item" @changed="starChanged" />
            <details>
              <summary>
                <strong>{{ item.title }}</strong>
                <small class="route">
                  {{ l.steps }} {{ item.nodes.length }} ·
                  {{ item.nodes.map((node) => agentNames[node.agent]).join(' → ') }}
                </small>
              </summary>
              <ol>
                <li v-for="(node, index) in item.nodes" :key="index">
                  <strong>{{ node.title }}</strong>
                  <small>
                    {{ agentNames[node.agent] }} ·
                    {{ node.model || (node.agent === 'pi' ? l.inherit : l.defaultModel) }} ·
                    {{
                      node.permission === 'read-only'
                        ? l.readOnly
                        : node.agent === 'pi' && !node.permission
                          ? l.inheritPermission
                          : l.confirmWrite
                    }}
                    <template v-if="node.swarm">
                      · {{ l.swarmBadge }} {{ node.maxSubagents ?? l.automatic }}</template
                    >
                    <template v-if="node.review"> · {{ l.review }}</template>
                  </small>
                  <p>{{ node.task }}</p>
                </li>
              </ol>
            </details>
            <footer>
              <button
                type="button"
                :class="{ primary: favorites }"
                :disabled="busy"
                @click="apply(item)"
              >
                {{
                  confirm?.action === 'apply' && confirm.title === item.title
                    ? l.replaceDraft
                    : l.apply
                }}
              </button>
              <button v-if="!favorites" type="button" class="delete" @click="remove(item)">
                {{
                  confirm?.action === 'delete' && confirm.title === item.title
                    ? l.confirmDelete
                    : l.deleteTemplate
                }}
              </button>
              <button
                v-if="confirm?.title === item.title && confirm.action !== 'replace'"
                type="button"
                @click="confirm = undefined"
              >
                {{ l.cancel }}
              </button>
            </footer>
          </article>
        </section>
        <p v-else-if="!library.unavailable" class="empty">
          {{ favorites ? l.noFavorites : l.noTemplates }}
        </p>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.template-library {
  width: min(560px, 90vw);
  max-height: 86vh;
  margin: auto;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg-panel);
  color: var(--text);
  box-shadow: 0 14px 64px var(--shadow);
}
.template-library::backdrop {
  background: var(--overlay);
}
.window {
  padding: 16px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  font: 13px/1.55 var(--font);
  overflow-wrap: anywhere;
}
header,
nav,
form,
footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
}
header {
  justify-content: space-between;
}
header button {
  padding: 0 8px;
  font-size: 18px;
}
nav {
  border-bottom: 1px solid var(--border);
}
nav button {
  display: flex;
  gap: 7px;
  align-items: center;
  color: var(--text-muted);
  background: transparent;
  border: 0;
  border-radius: 5px 5px 0 0;
  border-bottom: 2px solid transparent;
}
nav button[aria-pressed='true'] {
  border-color: var(--accent);
  color: var(--text);
}
nav span {
  padding: 1px 6px;
  border-radius: 10px;
  background: var(--wash-08);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
h2,
p,
ol {
  margin: 0;
}
h2 {
  font-size: 16px;
}
p,
small,
summary {
  color: var(--text-muted);
}
input {
  min-width: 100px;
  flex: 1;
}
button {
  padding: 5px 10px;
}
.list {
  max-height: 50vh;
  overflow: auto;
}
article {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 6px;
  align-items: start;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
}
article + article {
  margin-top: 9px;
}
summary {
  cursor: pointer;
  line-height: 2;
}
.route {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.55;
}
details[open] .route {
  white-space: normal;
}
strong {
  color: var(--text);
}
ol {
  padding-left: 20px;
}
li {
  margin-top: 10px;
}
li p {
  white-space: pre-wrap;
  user-select: text;
}
small {
  display: block;
}
footer {
  justify-content: end;
  align-self: center;
}
article:has(details[open]) footer,
details[open] {
  grid-column: 2 / -1;
}
@media (max-width: 580px) {
  article {
    grid-template-columns: auto minmax(0, 1fr);
  }
  footer {
    grid-column: 2;
  }
}
.delete,
[role='alert'] {
  color: var(--danger);
}
[role='status'] {
  color: var(--success);
}
.empty {
  padding: 24px 0;
  text-align: center;
}
</style>
