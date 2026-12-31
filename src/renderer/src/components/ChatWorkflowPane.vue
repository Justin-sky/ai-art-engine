<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { externalIds, validAgentPlan, type ExternalAgentId } from '@shared/agents'
import { workflowSkillIds } from '@shared/canvasAgentMention'
import type {
  AgentWorkflow,
  WorkflowAction as Action,
  WorkflowAgent,
  WorkflowNode,
  WorkflowPatch
} from '@shared/agentWorkflow'
import { useStudioI18n } from '../composables/useStudioI18n'
import { workflowLabels } from '../i18n/locales/chatWorkflowPane'
import type { ChatModelChoice } from '../features/chat/modelThinking'
import { agentNames } from '../features/chat/agents'
import { elapsedClock } from '../features/chat/rsi'
import WorkflowReview from './WorkflowReview.vue'
import WorkflowStar from './WorkflowStar.vue'

const props = defineProps<{
  workflow: AgentWorkflow
  visible: boolean
  models?: ChatModelChoice[]
  skills?: { name: string; title?: string }[]
  agentModels?: Partial<Record<ExternalAgentId, string[]>>
  busy?: boolean
  log?: boolean
}>()
const emit = defineEmits<{
  control: [action: Action | 'redo', nodeId?: string]
  edit: [id: string, patch: WorkflowPatch]
  templates: []
  handoff: [nodeId: string]
  openOutput: [path: string]
  diagram: []
}>()
const { locale } = useStudioI18n()
const l = computed(() => workflowLabels(locale.value))
const actions: Record<AgentWorkflow['status'], Action[]> = {
  draft: ['start'],
  running: ['pause', 'stop'],
  pausing: ['stop'],
  paused: ['resume', 'stop'],
  partial: ['continueAnalysis', 'acceptPartial'],
  failed: ['retry'],
  stopped: ['retry'],
  completed: []
}
const icons = {
  start: 'M6 4v16l13-8Z',
  resume: 'M6 4v16l13-8Z',
  continueAnalysis: 'M6 4v16l13-8Z',
  acceptPartial: 'M3 12l2-2 5 5L20 5l2 2-12 12Z',
  stop: 'M5 5h14v14H5Z',
  pause: 'M6 5h4v14H6ZM14 5h4v14h-4Z',
  retry: 'M4 11a8 8 0 1 1 1 5M4 5v6h6',
  expand: 'M4 14v6h6m4-16h6v6M4 20l6-6m4-4 6-6',
  restore: 'M10 20v-6H4m10-10v6h6M4 20l6-6m4-4 6-6',
  fit: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  zoomIn: 'M4 12h16M12 4v16',
  zoomOut: 'M4 12h16',
  completed: 'M5 12l5 5L19 7',
  partial: 'M5 12l4 4 7-8m3 2v4',
  failed: 'M7 7l10 10M7 17 17 7',
  waiting: 'M12 6v7m0 4v.1',
  running: 'M12 3a9 9 0 1 1-9 9',
  queued: 'M12 6v6l4 2',
  pending: 'M12 6v6l4 2',
  stopped: 'M8 8h8v8H8Z'
}
const taskType = {
  download: /下载|download|fetch/i, // cjk-ok
  unpack: /解压|压缩|archive|unpack|extract|zip/i, // cjk-ok
  test: /测试|test/i, // cjk-ok
  verify: /验收|审核|检查|校验|评审|review|verify|check/i, // cjk-ok
  code: /重构|代码|编程|脚本|code|refactor|script/i, // cjk-ok
  build: /构建|工程|重建|build|project/i // cjk-ok
}
function taskIcon(title: string) {
  if (taskType.download.test(title)) return 'M12 3v12m-6-6 6 6 6-6M3 17v3h18v-3'
  if (taskType.unpack.test(title)) return 'M4 3h11l5 5v13H4ZM14 3v6h6M9 4v8m0 3v2'
  if (taskType.test.test(title)) return 'M8 3h8M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3m-7 12h10'
  if (taskType.verify.test(title)) return 'M9 5H5v16h14V5h-4M9 3h6v4H9ZM8 14l3 3 5-6'
  if (taskType.code.test(title)) return 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16'
  if (taskType.build.test(title)) return 'm12 2 9 5v10l-9 5-9-5V7ZM3 7l9 5 9-5m-9 5v10'
  return 'M3 4h18v16H3ZM7 9l3 3-3 3m6 0h4'
}

const nodes = computed(() => props.workflow.nodes)
const complete = computed(() => nodes.value.filter((n) => n.status === 'completed').length)
const reviewNode = computed(() =>
  props.workflow.status === 'paused'
    ? nodes.value.find((node) => node.id === props.workflow.reviewNodeId)
    : undefined
)
const current = computed(
  () => reviewNode.value ?? nodes.value.find((n) => n.status !== 'completed') ?? nodes.value.at(-1)
)
const pinned = ref('')
const details = ref(false)
const original = computed(() => nodes.value.find((n) => n.id === pinned.value) ?? current.value)
// Keep invalid input with its step, but never forward it as a workflow setting.
type StepDraft = WorkflowPatch & { invalidLimit?: string }
const edits = ref(new Map<string, StepDraft>())
const workflowDirty = computed(() => edits.value.size > 0)
defineExpose({ workflowDirty })
const selected = computed(() => {
  const node = original.value
  return node && { ...node, ...edits.value.get(node.id) }
})
const idle = computed(
  () =>
    !props.busy && !workflowDirty.value && !['running', 'pausing'].includes(props.workflow.status)
)
const canRedo = computed(
  () =>
    idle.value && (selected.value?.status === 'completed' || selected.value?.status === 'partial')
)
function redo() {
  if (!canRedo.value || !selected.value) return
  pinned.value = selected.value.id
  emit('control', 'redo', selected.value.id)
}
watch(reviewNode, (node, previous) => {
  if (node && node.id !== previous?.id && !workflowDirty.value) pinned.value = ''
})
const number = (step: WorkflowNode) =>
  String(nodes.value.findIndex((n) => n.id === step.id) + 1).padStart(2, '0')
function inspect(step: WorkflowNode) {
  pinned.value = step.id === current.value?.id ? '' : step.id
  if (props.log) emit('diagram')
}
const now = ref(Date.now())
watch(
  () => (props.visible ? props.workflow.status : undefined),
  (status, _, cleanup) => {
    if (status !== 'running' && status !== 'pausing') return
    now.value = Date.now()
    const timer = setInterval(() => {
      now.value = Date.now()
    }, 1000)
    cleanup(() => clearInterval(timer))
  },
  { immediate: true }
)
function elapsed(step: WorkflowNode) {
  if (!step.startedAt) return ''
  return elapsedClock(Math.max(0, (step.finishedAt ?? now.value) - step.startedAt)).padStart(5, '0')
}
function control(action: Action) {
  if (action !== 'pause' && action !== 'stop') pinned.value = ''
  emit('control', action)
}

const agents: WorkflowAgent[] = ['pi', ...externalIds]
const editable = computed(
  () =>
    !props.busy &&
    !!selected.value &&
    ['pending', 'failed', 'stopped'].includes(selected.value.status)
)
const piChoice = (node: WorkflowNode) =>
  props.models?.find(
    (option) =>
      (!node.providerId || option.providerId === node.providerId) && option.id === node.model
  )
function modelLabel(node: WorkflowNode) {
  if (node.agent === 'pi') return piChoice(node)?.label || node.model || l.value.inherit
  return node.model || l.value.defaultModel
}
function swarmSummary(node: WorkflowNode) {
  const workers = node.workers ?? []
  if (!workers.length) {
    if (node.workers) return l.value.workers + ' 0'
    return node.maxSubagents === undefined
      ? l.value.automatic
      : l.value.limit + ' ' + node.maxSubagents
  }
  const active = ['running', 'queued', 'waiting'].includes(node.status)
  const status = active ? 'running' : 'completed'
  const count = workers.filter((worker) => worker.status === status).length
  return count + '/' + workers.length + ' ' + l.value[status]
}
const manual = ref(false)
const modelsByAgent = ref<Partial<Record<WorkflowAgent, string[]>>>({})
const hubModels = computed(() => {
  const agent = selected.value?.agent
  return agent && agent !== 'pi' ? props.agentModels?.[agent] : undefined
})
const externalModels = computed(() =>
  hubModels.value?.length
    ? hubModels.value
    : selected.value && modelsByAgent.value[selected.value.agent]
)
const modelAgent = computed(() => {
  const agent = selected.value?.agent
  return props.visible && editable.value && !props.log && agent !== 'pi' ? agent : undefined
})
const pendingModels = ref(new Set<WorkflowAgent>())
const loading = computed(
  () => !!modelAgent.value && !hubModels.value?.length && pendingModels.value.has(modelAgent.value)
)
watch([() => selected.value?.id, () => selected.value?.agent], () => {
  manual.value = false
})
// Steps using the same client share one request. An empty result can be retried on another step.
async function loadModels() {
  const agent = modelAgent.value
  if (!agent || pendingModels.value.has(agent) || externalModels.value?.length) return
  pendingModels.value.add(agent)
  try {
    const list = await window.studio.listAgentModels(agent)
    if (list.length) modelsByAgent.value[agent] = [...new Set(list)]
  } catch {
    // Keep the default and manual ID available when the client or bridge is unavailable.
  } finally {
    pendingModels.value.delete(agent)
  }
}
watch([modelAgent, () => selected.value?.id, () => !!hubModels.value?.length], loadModels, {
  immediate: true
})
const value = (event: Event) => (event.target as HTMLInputElement).value
const validModel = computed(() => {
  const node = selected.value
  return (
    !node ||
    node.agent === 'pi' ||
    validAgentPlan({
      mode: 'single',
      members: [{ id: node.agent, model: node.model?.trim() || undefined }]
    })
  )
})
function same(node: WorkflowNode, { invalidLimit, ...patch }: StepDraft) {
  return (
    invalidLimit === undefined &&
    (Object.keys(patch) as (keyof WorkflowPatch)[]).every((key) =>
      key === 'swarm' || key === 'review' ? !!node[key] === !!patch[key] : node[key] === patch[key]
    )
  )
}
// Keep drafts independent of progress updates, tab switches and other steps.
// Only unlock Start once the parent has acknowledged the edited values.
watch(
  nodes,
  (items) => {
    for (const [id, patch] of edits.value) {
      const node = items.find((n) => n.id === id)
      if (!node || !['pending', 'failed', 'stopped'].includes(node.status) || same(node, patch)) {
        edits.value.delete(id)
      }
    }
  },
  { deep: true }
)
function edit(patch: StepDraft) {
  const node = original.value
  if (!editable.value || !node) return
  pinned.value = node.id
  const next = { ...edits.value.get(node.id), ...patch }
  if (same(node, next)) edits.value.delete(node.id)
  else edits.value.set(node.id, next)
}
function toggleSwarm() {
  edit({ swarm: !selected.value?.swarm, maxSubagents: undefined, invalidLimit: undefined })
}
function canInsertSkill(name: string) {
  const task = selected.value?.task ?? ''
  return (
    task.length + name.length + 2 <= 4000 &&
    !task.split(/\s+/).includes('/' + name) &&
    !workflowSkillIds(task).some((id) => name === id || name === 'wf-' + id)
  )
}
function insertSkill(event: Event) {
  const select = event.target as HTMLSelectElement
  const name = select.value
  select.value = ''
  if (!name || !selected.value || !canInsertSkill(name)) return
  edit({ task: '/' + name + '\n' + selected.value.task })
}
function setLimit(event: Event) {
  const text = value(event).trim()
  const limit = Number(text)
  if (text && (!/^\d+$/.test(text) || !Number.isSafeInteger(limit) || limit <= 0)) {
    edit({ invalidLimit: text })
    return
  }
  edit({ maxSubagents: text ? limit : undefined, invalidLimit: undefined })
}
const canSave = computed(() => {
  const node = selected.value
  return (
    editable.value &&
    !!node?.title.trim() &&
    !!node.task.trim() &&
    node.invalidLimit === undefined &&
    validModel.value
  )
})
function save() {
  const node = original.value
  const draft = node && edits.value.get(node.id)
  if (!canSave.value || !node || !draft) return
  const patch = { ...draft }
  delete patch.invalidLimit
  if (patch.task) patch.task = patch.task.trim()
  if (patch.title) patch.title = patch.title.trim()
  if ('model' in patch) patch.model = patch.model?.trim() || undefined
  if (same(node, patch)) edits.value.delete(node.id)
  else {
    edits.value.set(node.id, patch)
    emit('edit', node.id, patch)
  }
}
function discard() {
  if (selected.value) edits.value.delete(selected.value.id)
  manual.value = false
}
function chooseAgent(event: Event) {
  edit({ agent: value(event) as WorkflowAgent, providerId: undefined, model: undefined })
}
function choosePermission(event: Event) {
  const permission = value(event)
  edit({
    permission: permission === 'read-only' || permission === 'confirm' ? permission : undefined
  })
}
function chooseModel(event: Event) {
  const id = value(event)
  if (selected.value?.agent === 'pi') {
    const option = props.models?.find((item) => item.key === id)
    edit({ model: option?.id, providerId: option?.providerId })
    return
  }
  manual.value = id === ':manual'
  if (!manual.value) edit({ model: id || undefined, providerId: undefined })
}
const custom = computed(
  () =>
    manual.value ||
    !!(selected.value?.model && !externalModels.value?.includes(selected.value.model))
)

const panel = ref<HTMLDialogElement>()
const expanded = ref(false)
function toggleExpand() {
  const el = panel.value
  if (!el) return
  el.close()
  if (expanded.value) el.show()
  else el.showModal()
  expanded.value = !expanded.value
}
// Leave the chat's approval controls accessible as soon as a step needs user input.
watch([() => props.visible, () => current.value?.status], ([visible, status]) => {
  if ((!visible || status === 'waiting') && expanded.value) toggleExpand()
})
const viewport = ref<HTMLElement>()
const chart = ref<HTMLElement>()
const width = ref(0)
const scale = ref(1)
const single = computed(() => width.value < 470 || nodes.value.length === 1)
watch(
  viewport,
  (el, _, cleanup) => {
    if (!el) return
    const observer = new ResizeObserver(() => {
      width.value = el.clientWidth
    })
    observer.observe(el)
    cleanup(() => observer.disconnect())
  },
  { flush: 'post' }
)
function zoom(by: number) {
  const box = viewport.value
  if (!box || !chart.value) return
  const next = by ? scale.value + by : Math.min(1, box.clientHeight / chart.value.offsetHeight)
  scale.value = Math.max(0.5, Math.min(1.75, next))
  void nextTick(revealStep)
}
function revealStep() {
  const el = chart.value?.querySelector<HTMLElement>('[aria-pressed="true"]')
  if (!el || !viewport.value) return
  const view = viewport.value.getBoundingClientRect()
  const item = el.getBoundingClientRect()
  if (item.top < view.top || item.bottom > view.bottom)
    viewport.value.scrollTop += (item.top + item.bottom - view.top - view.bottom) / 2
  if (item.left < view.left || item.right > view.right)
    viewport.value.scrollLeft += (item.left + item.right - view.left - view.right) / 2
}
watch([() => selected.value?.id, chart, single, () => props.visible], () => nextTick(revealStep), {
  flush: 'post'
})
</script>

<template>
  <dialog
    ref="panel"
    open
    class="flow"
    :aria-label="workflow.title"
    @cancel.prevent="toggleExpand"
    @keydown.esc="expanded && $event.stopPropagation()"
  >
    <header class="toolbar">
      <strong :title="workflow.title">{{ workflow.title }}</strong>
      <span
        class="state"
        :data-state="current?.status === 'waiting' ? 'waiting' : workflow.status"
        role="status"
      >
        {{ current?.status === 'waiting' ? l.waiting : l[workflow.status] }}
      </span>
      <span class="count" :title="l.completed">{{ complete }} / {{ nodes.length }}</span>
      <div class="actions">
        <WorkflowStar :source="workflow" :disabled="!idle" @manage="emit('templates')" />
        <button
          type="button"
          :disabled="workflowDirty"
          :title="workflowDirty ? l.dirty : l.templates"
          :aria-label="l.templates"
          @click="emit('templates')"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <path d="M3 9h18M10 9v12" />
          </svg>
          <span class="template-action">{{ l.templates }}</span>
        </button>
        <button
          v-for="action in actions[workflow.status]"
          :key="action"
          type="button"
          :class="{ primary: ['start', 'retry', 'resume', 'continueAnalysis'].includes(action) }"
          :title="
            action === 'pause'
              ? l.pauseHint
              : action === 'stop'
                ? l.stopHint
                : workflowDirty
                  ? l.dirty
                  : busy
                    ? l.busy
                    : action === 'retry'
                      ? l.retryHint
                      : action === 'acceptPartial'
                        ? l.acceptHint
                        : l[action]
          "
          :disabled="(busy || workflowDirty) && action !== 'stop' && action !== 'pause'"
          @click="control(action)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path :d="icons[action]" :fill="action === 'retry' ? 'none' : 'currentColor'" />
          </svg>
          {{ l[action] }}
        </button>
        <button
          type="button"
          :title="expanded ? l.restore : l.expand"
          :aria-label="expanded ? l.restore : l.expand"
          @click="toggleExpand"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path :d="expanded ? icons.restore : icons.expand" />
          </svg>
        </button>
      </div>
      <progress :value="complete" :max="nodes.length" :aria-label="l.completed" />
    </header>
    <div v-if="log" class="run-log" :aria-label="l.log" role="log">
      <article v-for="node in nodes" :key="node.id" :data-state="node.status">
        <button type="button" :title="l.node" @click="inspect(node)">
          <b class="badge">{{ number(node) }}</b>
          <strong>{{ node.title }}</strong>
          <span class="state">{{ l[node.status] }}</span>
        </button>
        <small
          >{{ agentNames[node.agent] }} · {{ modelLabel(node) }}
          <template v-if="node.swarm"> · {{ l.swarmBadge }} · {{ swarmSummary(node) }}</template>
          <template v-if="node.attempt">
            · {{ l.attempt }} {{ node.attempt }} · {{ elapsed(node) }}</template
          >
        </small>
        <p v-if="node.activity">{{ node.activity }}</p>
        <p v-if="node.partialReason">{{ node.partialReason }}</p>
        <p v-if="node.error" class="error">{{ node.error }}</p>
        <p v-if="node.result">{{ node.result }}</p>
      </article>
    </div>
    <template v-else>
      <div class="canvas">
        <div ref="viewport" class="viewport" tabindex="0" :aria-label="l.workflow">
          <div
            ref="chart"
            class="diagram"
            :class="{ single }"
            :style="{
              width: Math.min(single ? 376 : 912, Math.max(166, width)) + 'px',
              zoom: scale
            }"
          >
            <button
              v-for="(node, i) in nodes"
              :key="node.id"
              class="step"
              type="button"
              :style="
                single ? {} : { gridRow: 1 + Math.floor(i / 2), gridColumn: [1, 2, 2, 1][i % 4] }
              "
              :aria-pressed="node.id === selected?.id"
              :data-state="reviewNode?.id === node.id ? 'waiting' : node.status"
              :class="{ dirty: edits.has(node.id) }"
              :title="[node.title, node.task].join('\n')"
              @click="inspect(node)"
            >
              <b class="badge">{{ number(node) }}</b>
              <svg class="step-symbol" viewBox="0 0 24 24" aria-hidden="true">
                <path :d="taskIcon(node.title)" />
              </svg>
              <strong>{{ node.title }}</strong>
              <span class="model">{{ agentNames[node.agent] }} · {{ modelLabel(node) }}</span>
              <span v-if="node.swarm" class="swarm-label">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="5" r="3" />
                  <circle cx="5" cy="18" r="3" />
                  <circle cx="19" cy="18" r="3" />
                  <path d="M12 8v4H5v3m7-3h7v3" />
                </svg>
                {{ l.swarmBadge }} · {{ swarmSummary(node) }}
              </span>
              <span class="node-state">
                <svg
                  viewBox="0 0 24 24"
                  :class="{ spin: node.status === 'running' }"
                  aria-hidden="true"
                >
                  <circle v-if="node.status !== 'running'" cx="12" cy="12" r="10" />
                  <path :d="reviewNode?.id === node.id ? icons.waiting : icons[node.status]" />
                </svg>
                {{ reviewNode?.id === node.id ? l.awaitingReview : l[node.status] }}
                <time v-if="node.startedAt">{{ elapsed(node) }}</time>
              </span>
              <span v-if="node.status === 'running'" class="pulse" aria-hidden="true" />
              <span v-if="i + 1 < nodes.length" class="link" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div class="tools">
          <button
            v-for="tool in ['zoomIn', 'zoomOut', 'fit'] as const"
            :key="tool"
            type="button"
            :title="l[tool]"
            :aria-label="l[tool]"
            :disabled="(tool === 'zoomIn' && scale >= 1.75) || (tool === 'zoomOut' && scale <= 0.5)"
            @click="zoom(tool === 'zoomIn' ? 0.2 : tool === 'zoomOut' ? -0.2 : 0)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="icons[tool]" /></svg>
          </button>
        </div>
      </div>
      <section
        v-if="selected"
        :key="selected.id"
        class="inspector"
        :class="{ 'has-swarm': selected.swarm, delivered: selected.status !== 'pending' }"
        :data-state="selected.status"
      >
        <button
          type="button"
          class="heading"
          :aria-expanded="details"
          :title="details ? l.hide : l.show"
          @click="details = !details"
        >
          <b class="badge">{{ number(selected) }}</b
          ><strong :title="selected.title">{{ selected.title }}</strong>
          <span>{{ l.node }}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
        </button>
        <div class="body">
          <WorkflowReview
            v-if="selected.status !== 'pending'"
            class="review"
            :node="selected"
            :now="now"
            :reviewing="reviewNode?.id === selected.id"
            :can-redo="canRedo"
            :can-handoff="idle && (selected.status === 'completed' || selected.status === 'failed')"
            @redo="redo"
            @handoff="emit('handoff', selected.id)"
            @open-output="emit('openOutput', $event)"
          />
          <div class="fields">
            <label>
              <span>{{ l.agent }}</span>
              <select :value="selected.agent" :disabled="!editable" @change="chooseAgent">
                <option v-for="agent in agents" :key="agent" :value="agent">
                  {{ agentNames[agent] }}
                </option>
              </select>
            </label>
            <label>
              <span>{{ l.model }}</span>
              <select
                v-if="selected.agent === 'pi'"
                :disabled="!editable"
                :value="piChoice(selected)?.key ?? (selected.model ? ':unknown' : '')"
                :title="modelLabel(selected)"
                @change="chooseModel"
              >
                <option value="">{{ l.inherit }}</option>
                <option v-if="selected.model && !piChoice(selected)" disabled value=":unknown">
                  {{ selected.model }} · {{ l.unavailable }}
                </option>
                <option v-for="option in models" :key="option.key" :value="option.key">
                  {{ option.label }} · {{ option.providerLabel }}
                </option>
              </select>
              <select v-else-if="loading" disabled aria-busy="true" :title="l.loading">
                <option>{{ l.loading }}</option>
              </select>
              <select
                v-else
                :disabled="!editable"
                :value="custom ? ':manual' : selected.model || ''"
                :title="modelLabel(selected)"
                @change="chooseModel"
              >
                <option value="">{{ l.defaultModel }}</option>
                <option v-for="model in externalModels" :key="model" :value="model">
                  {{ model }}
                </option>
                <option value=":manual">
                  {{ custom && selected.model ? selected.model : l.customModel }}
                </option>
              </select>
            </label>
            <div v-if="modelAgent && !loading && !externalModels?.length" class="model-retry">
              <small role="status">{{ l.modelHint }}</small>
              <button
                type="button"
                :title="l.retryModels"
                :aria-label="l.retryModels"
                @click="loadModels"
              >
                {{ l.retry }}
              </button>
            </div>
            <label>
              <span>{{ l.permission }}</span>
              <select
                :disabled="!editable"
                :value="selected.permission ?? (selected.agent === 'pi' ? '' : 'confirm')"
                @change="choosePermission"
              >
                <option v-if="selected.agent === 'pi'" value="">{{ l.inheritPermission }}</option>
                <option value="read-only">{{ l.readOnly }}</option>
                <option value="confirm">{{ l.confirmWrite }}</option>
              </select>
            </label>
            <button
              type="button"
              role="switch"
              class="swarm-switch"
              :aria-checked="!!selected.swarm"
              :disabled="!editable"
              @click="toggleSwarm"
            >
              {{ l.swarm }}<span aria-hidden="true" />
            </button>
            <template v-if="selected.swarm">
              <label class="swarm-limit">
                {{ l.maxSubagents }}
                <input
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  :value="selected.invalidLimit ?? selected.maxSubagents ?? ''"
                  :placeholder="l.automatic"
                  :aria-invalid="selected.invalidLimit !== undefined"
                  :readonly="!editable"
                  @input="setLimit"
                  @keydown.enter.prevent="save"
                />
              </label>
              <small v-if="selected.invalidLimit !== undefined" role="alert" class="error">{{
                l.invalidLimit
              }}</small>
              <small v-if="editable">{{ l.swarmHint }}</small>
              <small v-if="editable && selected.agent !== 'pi'">{{ l.externalSwarm }}</small>
            </template>
            <template v-if="selected.agent !== 'pi'">
              <input
                v-if="custom && editable && (!loading || manual)"
                :value="selected.model"
                maxlength="128"
                :aria-invalid="!validModel"
                :placeholder="l.customModel"
                :aria-label="l.customModel"
                spellcheck="false"
                @input="edit({ model: value($event) || undefined, providerId: undefined })"
              />
              <small v-if="!validModel" class="error">{{ l.invalidModel }}</small>
              <small>{{ l.external }}</small>
            </template>
          </div>
          <div class="task">
            <label v-if="details"
              >{{ l.name
              }}<input
                :value="selected.title"
                maxlength="100"
                :readonly="!editable"
                @input="edit({ title: value($event) })"
            /></label>
            <label
              >{{ l.task
              }}<textarea
                :value="selected.task"
                :rows="details ? 5 : 2"
                maxlength="4000"
                :readonly="!editable"
                @input="edit({ task: value($event) })"
                @keydown.ctrl.enter.prevent="save"
              />
            </label>
            <label v-if="editable && selected.agent === 'codex' && skills?.length">
              {{ l.insertSkill }}
              <select :title="l.skillHint" @change="insertSkill">
                <option value="">{{ l.chooseSkill }}</option>
                <option
                  v-for="skill in skills"
                  :key="skill.name"
                  :value="skill.name"
                  :disabled="!canInsertSkill(skill.name)"
                >
                  {{ skill.title ? skill.title + ' · ' : '' }}/{{ skill.name }}
                </option>
              </select>
            </label>
            <label class="review-choice">
              <input
                type="checkbox"
                :checked="!!selected.review"
                :disabled="!editable"
                @change="edit({ review: ($event.target as HTMLInputElement).checked })"
              />
              {{ l.review }}
            </label>
          </div>
        </div>
        <div v-if="edits.has(selected.id)" class="actions save-actions">
          <button type="button" @click="discard">{{ l.cancel }}</button>
          <button type="button" class="primary" :disabled="!canSave" @click="save">
            {{ l.save }}
          </button>
        </div>
      </section>
    </template>
  </dialog>
</template>

<style scoped>
.flow[open] {
  --outline: color-mix(in srgb, var(--text-muted) 30%, var(--border));
  --blue: color-mix(in srgb, var(--accent) 78%, var(--text));
  --state: var(--text-muted);
  position: relative;
  grid-area: 3 / 1;
  display: grid;
  grid-template-rows: auto minmax(156px, 1fr) auto;
  container: flow / size;
  outline: none;
  border: 0;
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  max-width: none;
  max-height: none;
  box-sizing: border-box;
  overflow: auto;
  background: var(--graph-bg);
  color: var(--text);
  font: 12px/1.45 var(--font);
}
.flow:modal {
  position: fixed;
  inset: 0;
  margin: auto;
  width: calc(100vw - 32px);
  height: calc(100vh - 32px);
  border: 1px solid var(--outline);
  border-radius: 12px;
}
.flow::backdrop {
  background: var(--overlay);
}
.flow * {
  box-sizing: border-box;
}
.flow svg {
  width: 16px;
  height: 16px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.flow button:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: -2px;
}
[data-state='running'],
[data-state='queued'] {
  --state: var(--blue);
}
[data-state='completed'] {
  --state: var(--success);
}
[data-state='failed'],
[data-state='error'] {
  --state: var(--danger);
}
[data-state='waiting'],
[data-state='partial'],
[data-state='paused'],
[data-state='pausing'],
[data-state='stopped'] {
  --state: var(--warning);
}
.toolbar,
.actions,
.tools,
.actions button,
.tools button,
.heading,
.node-state,
.state,
.run-log button {
  display: flex;
  align-items: center;
  gap: 7px;
}
.toolbar {
  padding: 9px 12px;
  gap: 10px;
  position: relative;
  flex-wrap: wrap;
  min-width: 0;
  background: var(--bg-panel);
}
.toolbar strong,
.heading strong,
.step strong,
.model {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  min-width: 0;
}
.toolbar strong,
.heading strong {
  font-size: 15px;
  font-weight: 600;
}
.toolbar strong {
  max-width: 48%;
}
.state,
.node-state {
  color: var(--state);
  font-weight: 500;
  white-space: nowrap;
}
.state::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
  flex: none;
}
.count,
time,
small {
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
}
.actions {
  flex-wrap: wrap;
  margin-left: auto;
}
.actions button:not(.workflow-star),
.tools button {
  height: 28px;
  padding: 0 9px;
  border-color: var(--outline);
  gap: 4px;
}
.actions button:last-child:not(.primary),
.tools button {
  padding: 0 6px;
}
progress {
  appearance: none;
  border: none;
  position: absolute;
  width: 100%;
  height: 2px;
  left: 0;
  bottom: 0;
}
progress::-webkit-progress-bar {
  background: var(--border);
}
progress::-webkit-progress-value {
  background: var(--success);
}
.canvas {
  position: relative;
  min-height: 0;
  background-image: radial-gradient(circle, var(--graph-grid-major) 1px, transparent 1px);
  background-size: 16px 16px;
}
.viewport {
  display: flex;
  overflow: auto;
  overscroll-behavior: contain;
  position: absolute;
  inset: 0;
  scrollbar-width: thin;
}
.diagram {
  --gx: clamp(36px, 8cqw, 76px);
  --gy: clamp(24px, 4.5cqh, 50px);
  margin: auto;
  flex: none;
  display: grid;
  gap: var(--gy) var(--gx);
  grid-template-columns: repeat(2, minmax(0, 1fr));
  padding: 18px clamp(12px, 5cqw - 11px, 60px) 48px;
}
.diagram.single {
  grid-template-columns: minmax(0, 1fr);
}
.flow .step {
  display: grid;
  align-items: center;
  position: relative;
  grid-template-columns: auto auto minmax(0, 1fr);
  grid-template-rows: auto auto auto;
  column-gap: 9px;
  row-gap: 2px;
  padding: 10px 12px 13px;
  background: var(--graph-node-bg);
  border: 2px solid color-mix(in srgb, var(--state) 70%, var(--border));
  border-radius: 12px;
  text-align: left;
  box-shadow: 0 4px 10px color-mix(in srgb, var(--shadow) 25%, transparent);
  font-size: 12px;
}
.flow .step[aria-pressed='true'],
.flow .step:hover:not(:disabled) {
  background: color-mix(in srgb, var(--blue) 9%, var(--graph-node-bg));
  border-color: var(--blue);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--blue) 25%, transparent);
}
.flow .step[data-state='completed']:not(:hover):not([aria-pressed='true']) {
  background: color-mix(in srgb, var(--success) 4%, var(--graph-node-bg));
  border-color: var(--success);
}
.step.dirty::before {
  content: '';
  position: absolute;
  top: -4px;
  right: -4px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--warning);
}
.step strong {
  font-size: clamp(13px, 2.1cqw, 17px);
}
.step .step-symbol {
  width: 20px;
  height: 20px;
}
.badge {
  flex-shrink: 0;
  white-space: nowrap;
  border-radius: 6px;
  padding: 2px 7px;
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  background: color-mix(in srgb, var(--state) 23%, var(--bg-elevated));
}
.model {
  grid-column: 3;
  font-size: 11px;
  color: var(--text-muted);
}
.node-state {
  grid-column: 2 / -1;
  margin-top: 5px;
}
.node-state time {
  margin-left: auto;
}
.swarm-label {
  grid-column: 2 / -1;
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 3px;
  font-size: 11px;
  color: var(--blue);
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
[data-state='completed'] .node-state circle {
  fill: var(--success);
}
[data-state='completed'] .node-state path {
  stroke: var(--bg);
  stroke-width: 2.5;
}
.pulse {
  height: 4px;
  position: absolute;
  inset: auto 12px 5px;
  border-radius: 8px;
  overflow: hidden;
  background: color-mix(in srgb, var(--blue) 28%, transparent);
}
.pulse::after {
  display: block;
  content: '';
  width: 40%;
  height: 100%;
  background: var(--blue);
  border-radius: inherit;
}
@media (prefers-reduced-motion: no-preference) {
  .pulse::after {
    animation: sweep 1.4s ease-in-out infinite alternate;
  }
  .spin {
    animation: spin 1s linear infinite;
  }
}
@keyframes sweep {
  to {
    transform: translateX(150%);
  }
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
/* The same DOM order is used for both the folded graph and keyboard navigation. */
.link {
  position: absolute;
  left: calc(100% + 2px);
  top: 50%;
  width: var(--gx);
  height: 0;
  border-top: 2px dashed;
  transform: translateY(-50%);
  color: var(--text-muted);
  pointer-events: none;
}
.link::after {
  content: '';
  position: absolute;
  right: 0;
  top: -6px;
  border-style: solid;
  border-width: 5px 0 5px 9px;
  border-color: transparent transparent transparent currentColor;
}
[data-state='completed'] .link {
  color: var(--success);
  border-top-style: solid;
}
.step:nth-child(4n + 3) .link {
  left: auto;
  right: calc(100% + 2px);
  transform: translateY(-50%) rotate(180deg);
}
.step:nth-child(even) .link,
.diagram.single .step .link {
  top: calc(100% + 2px);
  left: 50%;
  width: var(--gy);
  transform-origin: center;
  transform: translate(-50%, calc(var(--gy) / 2 - 1px)) rotate(90deg);
}
.tools {
  position: absolute;
  right: 12px;
  bottom: 10px;
  gap: 5px;
  opacity: 0.94;
}
.inspector {
  margin: 0 8px 8px;
  border: 1px solid var(--outline);
  border-radius: 10px;
  background: var(--bg-panel);
  max-height: max(190px, 40cqh);
  overflow: auto;
  overflow-wrap: anywhere;
}
.inspector.has-swarm,
.inspector.delivered {
  max-height: max(252px, 50cqh);
}
.save-actions {
  position: sticky;
  bottom: 0;
  justify-content: flex-end;
  background: var(--bg-panel);
  border-top: 1px solid var(--border);
  padding: 6px 12px;
}
.heading,
.run-log button {
  text-align: left;
  width: 100%;
  border: none;
  gap: 10px;
}
.heading {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--bg-elevated);
  border-radius: 0;
  border-bottom: 1px solid var(--border);
  padding: 8px 12px;
}
.heading span {
  color: var(--text-muted);
  white-space: nowrap;
  margin-left: auto;
}
.heading[aria-expanded='true'] svg {
  transform: rotate(90deg);
}
.body {
  display: grid;
  padding: 11px 13px;
  gap: 10px 16px;
  grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
  grid-template-areas: 'fields task';
}
.delivered .body {
  grid-template-areas: 'review review' 'fields task';
}
.review {
  grid-area: review;
  border-bottom: 1px solid var(--outline);
  padding-bottom: 6px;
}
.fields,
.task {
  min-width: 0;
  display: grid;
  align-content: start;
  gap: 7px;
}
.fields {
  grid-area: fields;
}
.model-retry {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.model-retry small {
  flex: 1 1 105px;
}
.model-retry button {
  padding: 3px 8px;
}
.flow .swarm-switch {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 0;
  border: none;
  width: fit-content;
  background: transparent;
}
.swarm-switch span {
  flex: none;
  width: 30px;
  height: 17px;
  border-radius: 10px;
  padding: 2px;
  background: var(--text-muted);
}
.swarm-switch span::after {
  display: block;
  content: '';
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: white;
}
.swarm-switch[aria-checked='true'] span {
  background: var(--accent);
}
.swarm-switch[aria-checked='true'] span::after {
  transform: translateX(13px);
}
.swarm-limit {
  grid-template-columns: auto minmax(74px, 1fr);
  gap: 6px;
}
.flow .swarm-limit input[aria-invalid='true'] {
  border-color: var(--danger);
}
.task .review-choice {
  display: flex;
  align-items: center;
  flex-direction: row;
  gap: 6px;
}
.review-choice input[type='checkbox'] {
  flex: none;
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--accent);
}
.task {
  grid-area: task;
}
.task label {
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
}
label {
  display: grid;
  grid-template-columns: 74px minmax(0, 1fr);
  align-items: baseline;
  min-width: 0;
}
textarea {
  resize: vertical;
  min-height: 48px;
  line-height: 1.5;
}
.flow select,
.flow input,
.flow textarea {
  min-width: 0;
  padding: 5px 8px;
  background: var(--bg-elevated);
  border-color: var(--outline);
  text-overflow: ellipsis;
}
.flow :is(select, input, textarea):focus {
  border-color: var(--accent);
}
.flow :is(select:disabled, input:read-only, textarea:read-only) {
  background: var(--bg-input);
  color: var(--text-muted);
  opacity: 1;
}
.run-log {
  grid-row: 2 / -1;
  padding: 12px;
  overflow: auto;
  overflow-wrap: anywhere;
}
.run-log article {
  border-bottom: 1px solid var(--border);
  margin-bottom: 12px;
  padding-bottom: 12px;
}
.run-log button {
  flex-wrap: wrap;
}
.run-log .state {
  margin-left: auto;
}
.run-log small {
  display: block;
  margin-top: 7px;
}
p {
  margin: 5px 0 0;
  line-height: 1.6;
  user-select: text;
  white-space: pre-wrap;
}
.error {
  color: var(--danger);
}
@container flow (width < 740px) {
  .template-action {
    display: none;
  }
}
@container flow (width < 570px) {
  .body {
    grid-template-columns: 1fr;
    grid-template-areas: 'task' 'fields';
  }
  .delivered .body {
    grid-template-areas: 'review' 'task' 'fields';
  }
  .model {
    grid-column: 2 / -1;
  }
  .flow .step {
    column-gap: 6px;
    padding-inline: 8px;
  }
  .toolbar {
    gap: 6px;
  }
  .toolbar strong {
    max-width: 100%;
  }
}
@container flow (width < 360px) {
  .heading span,
  .step .step-symbol {
    display: none;
  }
  .flow .step {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .flow .step .node-state,
  .flow .step .swarm-label {
    grid-column: 1 / -1;
  }
  .actions button:not(.workflow-star) {
    padding: 0 5px;
  }
  .actions {
    gap: 4px;
  }
  .body,
  .toolbar,
  .heading {
    padding: 7px;
  }
  .inspector {
    margin-inline: 4px;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
}
</style>
