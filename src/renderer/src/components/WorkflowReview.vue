<script setup lang="ts">
import { computed, ref } from 'vue'
import { parseUnifiedDiff } from '@shared/git'
import { renderChatMarkdown } from '@shared/chatMarkdown'
import type { WorkflowNode, WorkflowOperation, WorkflowWorker } from '@shared/agentWorkflow'
import { useStudioI18n } from '../composables/useStudioI18n'
import { agentNames } from '../features/chat/agents'
import { elapsedClock } from '../features/chat/rsi'
import { workflowLabels } from '../i18n/locales/chatWorkflowPane'

const props = defineProps<{
  node: WorkflowNode
  now: number
  reviewing: boolean
  canRedo: boolean
  canHandoff: boolean
}>()
const emit = defineEmits<{ redo: []; handoff: []; openOutput: [path: string] }>()
const { locale } = useStudioI18n()
const l = computed(() => workflowLabels(locale.value))
const showRedo = ref(false)
const failureCount = computed(
  () => props.node.operations?.filter((op) => op.state === 'error').length ?? 0
)
function operationStatus(state: WorkflowOperation['state']) {
  if (state === 'done') return 'completed'
  if (state === 'error') return 'failed'
  return ['running', 'waiting'].includes(props.node.status) ? 'running' : 'started'
}

function elapsed(item: WorkflowWorker | WorkflowNode) {
  if (item.startedAt === undefined) return ''
  const end =
    item.finishedAt ?? (['running', 'waiting'].includes(item.status) ? props.now : undefined)
  if (end === undefined || end < item.startedAt) return ''
  return elapsedClock(end - item.startedAt).padStart(5, '0')
}

function connected(item: WorkflowWorker | WorkflowNode) {
  if (!item.connectedAt) return ''
  const wait = item.connectedAt - (item.startedAt ?? item.connectedAt)
  return wait > 0 ? l.value.launch + ' ' + (wait / 1000).toFixed(1) + 's' : l.value.connected
}
// Show only the captured diff for this step. A live Git read could include later steps or user edits.
const filePath = ref('')
const file = computed(() => props.node.artifacts?.find((item) => item.path === filePath.value))
const maxLines = 600
const diff = computed(() => {
  const content = file.value
  if (!content || content.binary) return
  const lines = parseUnifiedDiff(content.diff ?? '')
  return {
    lines: lines.slice(0, maxLines),
    truncated: content.truncated || lines.length > maxLines
  }
})
</script>

<template>
  <section class="step-review">
    <header>
      <strong class="state" role="status" :data-state="reviewing ? 'waiting' : node.status">
        {{ reviewing ? l.reviewing : l[node.status] }}
      </strong>
      <time v-if="elapsed(node)">{{ elapsed(node) }}</time>
      <small v-if="node.connectedAt">{{ connected(node) }}</small>
      <small v-if="node.attempt">{{ l.attempt }} {{ node.attempt }}</small>
      <button v-if="canHandoff && !showRedo" type="button" class="handoff" @click="emit('handoff')">
        {{ l.handoff }}
      </button>
      <button v-if="canRedo && !showRedo" type="button" @click="showRedo = true">
        {{ l.redo }}
      </button>
    </header>
    <div v-if="showRedo && canRedo" class="confirm">
      <p>{{ l.redoHint }}</p>
      <button type="button" @click="showRedo = false">{{ l.cancel }}</button>
      <button type="button" class="primary" @click="emit('redo')">{{ l.redoConfirm }}</button>
    </div>
    <p v-if="node.status === 'waiting'">{{ l.approval }}</p>
    <p v-if="node.error" class="error">{{ node.error }}</p>
    <p v-if="node.partialReason" data-state="partial">{{ node.partialReason }}</p>
    <p v-if="node.activity">{{ node.activity }}</p>

    <details v-if="node.result" :open="reviewing || !node.artifacts?.length">
      <summary>{{ l.result }}</summary>
      <div class="report" v-html="renderChatMarkdown(node.result)" />
    </details>
    <details v-if="node.operations?.length" :open="failureCount > 0">
      <summary>
        {{ l.operations }} · {{ node.operations.length }}
        <span v-if="failureCount" class="error"> · {{ l.failed }} {{ failureCount }}</span>
      </summary>
      <ol>
        <li v-for="op in node.operations" :key="op.id">
          <details :open="op.state === 'error'">
            <summary>
              <span class="state" :data-state="operationStatus(op.state)">{{
                l[operationStatus(op.state)]
              }}</span>
              {{ op.name }}
            </summary>
            <p v-if="op.detail">{{ op.detail }}</p>
            <template v-if="op.output">
              <small :class="{ error: op.state === 'error' }">
                {{ op.state === 'error' ? l.failureOutput : l.operationOutput }}
              </small>
              <pre tabindex="0">{{ op.output }}</pre>
            </template>
            <small v-else-if="!op.detail">{{ l.noOperationDetails }}</small>
          </details>
        </li>
      </ol>
    </details>
    <details v-if="node.outputs?.length" open>
      <summary>{{ l.outputs }} · {{ node.outputs.length }}</summary>
      <button
        v-for="path in node.outputs"
        :key="path"
        type="button"
        class="path"
        @click="emit('openOutput', path)"
      >
        {{ path }} ↗
      </button>
    </details>
    <details v-if="node.artifacts?.length" open>
      <summary>{{ l.filesChanged }} · {{ node.artifacts.length }}</summary>
      <small>{{ l.concurrentEdits }}</small>
      <div v-for="entry in node.artifacts" :key="entry.path">
        <button
          type="button"
          class="path"
          :aria-expanded="filePath === entry.path"
          @click="filePath = filePath === entry.path ? '' : entry.path"
        >
          <b :class="entry.kind">{{ l[entry.kind] }}</b>
          <bdi>{{ entry.path }}</bdi>
        </button>
        <template v-if="entry.path === filePath">
          <p v-if="entry.binary">{{ l.binary }}</p>
          <div
            v-else-if="diff?.lines.length"
            class="diff"
            role="region"
            tabindex="0"
            :aria-label="entry.path"
          >
            <span
              v-for="(line, index) in diff.lines"
              :key="index"
              :class="line.type"
              v-text="line.text"
            />
          </div>
          <p v-else>{{ l.noSnapshot }}</p>
          <small v-if="diff?.truncated">{{ l.clipped }}</small>
        </template>
      </div>
    </details>

    <details v-if="node.workers?.length" open>
      <summary>{{ l.workers }} · {{ node.workers.length }}</summary>
      <ol>
        <li v-for="worker in node.workers" :key="worker.id">
          <details :open="worker.status === 'error'">
            <summary>
              <span class="state" :data-state="worker.status">{{
                worker.status === 'error' ? l.failed : l[worker.status]
              }}</span>
              {{ worker.title }}
              <time v-if="elapsed(worker)">{{ elapsed(worker) }}</time>
              <small v-if="worker.agent || worker.model || worker.activity">
                {{
                  [worker.agent && agentNames[worker.agent], worker.model, worker.activity]
                    .filter(Boolean)
                    .join(' · ')
                }}
              </small>
            </summary>
            <small v-if="worker.connectedAt">{{ connected(worker) }}</small>
            <p v-if="worker.task">{{ worker.task }}</p>
            <p v-if="worker.error" class="error">{{ worker.error }}</p>
            <p v-if="worker.result">{{ worker.result }}</p>
          </details>
        </li>
      </ol>
    </details>
  </section>
</template>

<style scoped>
.step-review {
  min-width: 0;
  overflow-wrap: anywhere;
  user-select: text;
  line-height: 1.55;
}
header,
.confirm,
.path {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}
header {
  margin-bottom: 6px;
}
small,
time {
  font-size: 11px;
  color: var(--text-muted);
}
time {
  font-variant-numeric: tabular-nums;
}
.state {
  color: var(--text-muted);
  font-weight: 600;
  margin-right: 4px;
}
[data-state='completed'],
.created {
  color: var(--success);
}
[data-state='failed'],
[data-state='error'],
.error,
.deleted {
  color: var(--danger);
}
[data-state='running'],
.modified {
  color: var(--blue);
}
[data-state='waiting'],
[data-state='partial'],
[data-state='stopped'] {
  color: var(--warning);
}
.report {
  max-width: 100%;
  overflow-x: auto;
  overflow-wrap: anywhere;
  line-height: 1.55;
}
.report :deep(table) {
  width: 100%;
  border-collapse: collapse;
}
.report :deep(th),
.report :deep(td) {
  padding: 6px 8px;
  border: 1px solid var(--border);
  text-align: left;
  vertical-align: top;
}
.report :deep(th) {
  white-space: nowrap;
}
button {
  padding: 4px 8px;
}
.handoff {
  margin-left: auto;
}
.confirm {
  justify-content: flex-end;
  padding: 7px 10px;
  border: 1px solid var(--outline);
  border-radius: 6px;
  margin-bottom: 8px;
}
.confirm p {
  flex-basis: 100%;
}
p {
  white-space: pre-wrap;
  margin: 4px 0 9px;
}
summary {
  padding: 6px 0;
  border-top: 1px solid var(--border);
  font-weight: 600;
  cursor: pointer;
}
summary:hover {
  color: var(--blue);
}
ol {
  padding: 0;
  margin: 0;
  list-style: none;
}
li {
  padding-left: 10px;
}
li summary {
  font-weight: 400;
}
li summary small {
  display: block;
  padding-left: 14px;
}
.path {
  width: 100%;
  text-align: left;
  border: none;
  color: var(--text);
  background: transparent;
  overflow-wrap: anywhere;
}
.path[aria-expanded='true'] {
  background: var(--bg-hover);
}
.diff,
pre {
  margin: 4px 0 7px;
  max-height: 210px;
  overflow: auto;
  background: var(--bg);
  font: 11px/1.65 var(--mono);
}
pre {
  padding: 6px 8px;
  white-space: pre-wrap;
}
.diff {
  white-space: pre;
}
.diff span {
  display: block;
  padding: 0 8px;
  min-height: 1.65em;
  min-width: max-content;
}
.add {
  background: color-mix(in srgb, var(--success) 13%, transparent);
}
.del {
  background: color-mix(in srgb, var(--danger) 14%, transparent);
}
.hunk {
  color: var(--blue);
}
.meta {
  color: var(--text-muted);
}
</style>
