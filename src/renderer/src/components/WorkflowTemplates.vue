<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { AgentWorkflow } from '@shared/agentWorkflow'
import { useStudioI18n } from '../composables/useStudioI18n'
import { agentNames } from '../features/chat/agents'
import {
  instantiateTemplate,
  readWorkflowTemplates,
  workflowTemplate,
  writeWorkflowTemplates,
  type WorkflowTemplate
} from '../features/chat/workflowTemplates'
import { workflowLabels } from '../i18n/locales/chatWorkflowPane'

const props = defineProps<{ workflow?: AgentWorkflow; busy?: boolean }>()
const emit = defineEmits<{ close: []; apply: [workflow: AgentWorkflow] }>()
const { t, locale } = useStudioI18n()
const l = computed(() => workflowLabels(locale.value))
const dialog = ref<HTMLDialogElement>()
const name = ref(props.workflow?.title ?? '')
const items = ref<WorkflowTemplate[]>([])
const error = ref('')
const notice = ref('')
const unavailable = ref(false)
const confirm = ref<{ action: 'replace' | 'delete' | 'apply'; title: string }>()
onMounted(() => {
  dialog.value?.showModal()
  try {
    items.value = readWorkflowTemplates(localStorage)
  } catch {
    unavailable.value = true
    error.value = l.value.templateUnavailable
  }
})

function save(itemsToSave: WorkflowTemplate[], message: string) {
  try {
    writeWorkflowTemplates(localStorage, itemsToSave)
    items.value = itemsToSave
    notice.value = message
    error.value = ''
    confirm.value = undefined
  } catch {
    error.value = l.value.templateSaveFailed
  }
}
function confirmed(action: 'replace' | 'delete' | 'apply', title: string) {
  notice.value = ''
  if (confirm.value?.action === action && confirm.value.title === title) return true
  confirm.value = { action, title }
  return false
}
function saveCurrent() {
  if (props.busy || !props.workflow || unavailable.value || !name.value.trim()) return
  const entry = workflowTemplate(props.workflow, name.value)
  if (!instantiateTemplate(entry)) {
    error.value = l.value.invalidTemplate
    return
  }
  const others = items.value.filter((item) => item.title !== entry.title)
  if (others.length < items.value.length && !confirmed('replace', entry.title)) return
  save([entry, ...others], l.value.templateSaved)
}
function remove(item: WorkflowTemplate) {
  if (confirmed('delete', item.title)) {
    save(
      items.value.filter((other) => other.title !== item.title),
      l.value.templateDeleted
    )
  }
}
function apply(item: WorkflowTemplate) {
  if (props.busy || (props.workflow && !confirmed('apply', item.title))) return
  const draft = instantiateTemplate(item)
  confirm.value = undefined
  if (!draft) error.value = l.value.invalidTemplate
  else emit('apply', draft)
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="template-library"
      :aria-label="l.templates"
      @keydown.stop
      @cancel.prevent="emit('close')"
      @click.self="emit('close')"
    >
      <div class="window">
        <header>
          <h2>{{ l.templates }}</h2>
          <button type="button" :aria-label="t('common.close')" @click="emit('close')">×</button>
        </header>
        <p>{{ l.localTemplates }}</p>
        <form v-if="workflow && !unavailable" @submit.prevent="saveCurrent">
          <input
            v-model="name"
            maxlength="100"
            :placeholder="l.templateName"
            :aria-label="l.templateName"
            @input="confirm = undefined"
          />
          <button class="primary" type="submit" :disabled="busy || !name.trim()">
            {{ confirm?.action === 'replace' ? l.replaceTemplate : l.saveTemplate }}
          </button>
          <button v-if="confirm?.action === 'replace'" type="button" @click="confirm = undefined">
            {{ l.cancel }}
          </button>
        </form>
        <p v-else-if="items.length">{{ l.noWorkflow }}</p>
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-else-if="notice" role="status">{{ notice }}</p>
        <section v-if="items.length" class="list">
          <article v-for="item in items" :key="item.title">
            <details>
              <summary>
                <strong>{{ item.title }}</strong> · {{ l.steps }} {{ item.nodes.length }}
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
              <button type="button" :disabled="busy" @click="apply(item)">
                {{
                  confirm?.action === 'apply' && confirm.title === item.title
                    ? l.replaceDraft
                    : l.apply
                }}
              </button>
              <button type="button" class="delete" @click="remove(item)">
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
        <p v-else-if="!unavailable" class="empty">{{ l.noTemplates }}</p>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.template-library {
  width: min(560px, 90vw);
  max-height: 86vh;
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
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
}
article + article {
  margin-top: 9px;
}
summary {
  cursor: pointer;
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
  margin-top: 9px;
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
