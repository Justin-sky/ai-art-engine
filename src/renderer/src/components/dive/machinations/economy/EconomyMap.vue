<script setup lang="ts">
import { wireDirection } from './signalLabels'
import { computed, ref, useId, onMounted, onBeforeUnmount, watch } from 'vue'
import {
  collectPorts,
  enabledModules,
  modulePath,
  port,
  subtree
} from '@shared/gameAssets/economy/plan'
import { boundaryPorts, connections, moduleFlows } from '@shared/gameAssets/economy/analysis'
import type { EconomyModule, Port } from '@shared/gameAssets/economy/model'
import { field, fmt, nextId, useEconomy } from './studio'
import { cardWidth, cardHeight, layoutModules, routeLink, type Point } from './mapLayout'
import { moduleIndex } from './moduleIndex'
import EconomyFlow from './EconomyFlow.vue'
import type { DataCatalog } from '@shared/gameAssets/economy/catalog'
import EconomyPortLabel from './EconomyPortLabel.vue'
import EconomyOverviewLinks from './EconomyOverviewLinks.vue'

defineProps<{ data?: DataCatalog }>()
const e = useEconomy()
const { l } = e
const search = ref('')
const resource = ref('')
const treeOpen = ref(true)
const inspectorOpen = ref(typeof window === 'undefined' || window.innerWidth > 1060)
const folded = ref(
  new Set<string>(
    e.plan.modules.length > 25 ? e.plan.modules.filter((m) => m.parent).map((m) => m.id) : []
  )
)
const enabled = computed(() => enabledModules(e.plan))
const index = computed(() => moduleIndex(e.plan))
const children = (id: string) => index.value.children(id)
const searching = computed(() => !!search.value.trim())
const tree = computed(() => index.value.visible(search.value, folded.value))
const canUnfold = computed(
  () => folded.value.has(e.root) || index.value.branches.some((id) => folded.value.has(id))
)
function toggleBranches() {
  folded.value = canUnfold.value ? new Set<string>() : new Set(index.value.branches)
}
const referenceLimit = ref(12)
const references = computed(() => {
  const rows = e.activeModule.references ?? []
  const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return rows
  const matches = rows.filter((r) =>
    terms.every((t) => (r.id + ' ' + r.name).toLowerCase().includes(t))
  )
  return matches.length ? matches : rows
})
watch([search, () => e.selected], () => {
  referenceLimit.value = 12
})
const path = computed(() => modulePath(e.plan, e.parent))
const siblings = computed(() => children(e.parent))
const showAll = ref(false)
const links = computed(() =>
  connections(e.plan, e.parent, resource.value || undefined, showAll.value)
)
const hasOverview = computed(() =>
  e.plan.overview?.some((link) => siblings.value.some((m) => m.id === link.from))
)
const drag = ref<{ id: string; origin: Point; start: Point; now: Point }>()
const layout = computed(() => {
  const result = layoutModules(siblings.value, connections(e.plan, e.parent))
  if (drag.value) result.set(drag.value.id, drag.value.now)
  return result
})
const supports = (id: string) => collectPorts(e.plan, id)
const selected = computed(() => e.activeModule)
const signal = e.signalName
const wireId = 'eco-' + useId()
const directions = ['in', 'out'] as const
const cards = computed(() =>
  siblings.value.map((m) => {
    const ports = boundaryPorts(e.plan, m.id)
    const inside = supports(m.id)
    const sample =
      e.sample && resource.value
        ? moduleFlows(e.plan, e.sample, m.id).find((r) => r.resource === resource.value)
        : undefined
    const rows = directions.map((direction) => {
      if (resource.value && e.sample) {
        const input = direction === 'in'
        const moved = (input ? sample?.outgoing : sample?.incoming) ?? 0
        const label = l(input ? 'consumed' : 'issued')
        const value =
          fmt(input ? (sample?.consumed ?? 0) : (sample?.issued ?? 0)) +
          (moved ? ' / ' + l(input ? 'outgoing' : 'incoming') + ' ' + fmt(moved) : '')
        return { direction, label, value, total: '', title: label + ' ' + value }
      }
      const group = resource.value
        ? inside.filter(
            (p) => p.direction === direction && p.kind === 'resource' && p.key === resource.value
          )
        : ports.filter((p) => p.direction === direction)
      const label = l(direction)
      const names = group.slice(0, 6).map((p) => signal(p.key, p.kind))
      const total = group.length > 1 ? l('portTotal', { count: group.length }) : ''
      const value = names[0] ?? '—'
      const title = [
        label,
        names.join(' · ') || value,
        group.length > names.length ? '…' : '',
        total
      ]
        .filter(Boolean)
        .join(' ')
      return { direction, label, value, total, title }
    })
    return {
      m,
      rows,
      sample,
      count: children(m.id).length,
      muted:
        resource.value && !inside.some((p) => p.kind === 'resource' && p.key === resource.value)
    }
  })
)
const wires = computed(() => {
  const activity = new Map(cards.value.map((c) => [c.m.id, c.sample]))
  const shown = resource.value
    ? links.value.filter((link) =>
        link.signals.some((s) => s.key === resource.value && s.kind === 'resource')
      )
    : links.value
  return shown.slice(0, 200).map((link, i) => {
    const a = layout.value.get(link.from)!,
      b = layout.value.get(link.to)!
    const signals = link.signals.filter((p) => !resource.value || p.key === resource.value)
    const names = signals.map((s) => signal(s.key, s.kind))
    const full = names.join(' · ')
    const from = activity.get(link.from)
    const to = activity.get(link.to)
    const text = names[0]!.length > 9 ? names[0]!.slice(0, 8) + '…' : names[0]!
    return {
      ...link,
      direction: wireDirection(link.from, link.to, e.selected),
      paint: wireId + '-edge-' + i,
      ...routeLink(
        a,
        b,
        i,
        shown.some((reverse) => reverse.from === link.to && reverse.to === link.from)
      ),
      label: link.label ?? text + (signals.length > 1 ? ' +' + (signals.length - 1) : ''),
      full,
      inactive: !!(
        resource.value &&
        e.sample &&
        (!(from?.issued || from?.incoming) || !(to?.consumed || to?.outgoing))
      ),
      key: signals[0]!.kind === 'resource' ? signals[0]!.key : '',
      highlight: link.from === e.selected || link.to === e.selected
    }
  })
})
const viewport = ref<HTMLElement>()
const size = ref({ width: 0, height: 0 })
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (entry) size.value = { width: entry.contentRect.width, height: entry.contentRect.height }
  })
  if (viewport.value) observer.observe(viewport.value)
})
onBeforeUnmount(() => observer?.disconnect())
const bounds = computed(() => ({
  w: Math.max(300, ...[...layout.value.values()].map((p) => p.x + cardWidth + 42)),
  h: Math.max(220, ...[...layout.value.values()].map((p) => p.y + cardHeight + 70))
}))
const manualZoom = ref<number>()
const zoom = computed(
  () =>
    manualZoom.value ??
    Math.min(
      1.1,
      Math.max(
        0.62,
        Math.min(size.value.width / bounds.value.w, size.value.height / bounds.value.h)
      )
    )
)
function scale(step: number) {
  manualZoom.value = Math.max(0.35, Math.min(2, zoom.value + step))
}
watch(
  () => e.parent,
  () => {
    for (const m of path.value) folded.value.delete(m.id)
    showAll.value = false
    manualZoom.value = undefined
    viewport.value?.scrollTo(0, 0)
  },
  { immediate: true }
)
function select(id: string) {
  e.selected = id
  inspectorOpen.value = true
}
function pointerStart(event: PointerEvent, id: string) {
  if (event.button !== 0) return
  const point = layout.value.get(id)!
  const element = event.currentTarget as HTMLElement
  element.setPointerCapture(event.pointerId)
  drag.value = { id, origin: point, now: point, start: { x: event.clientX, y: event.clientY } }
  select(id)
}
function pointerMove(ev: PointerEvent) {
  const d = drag.value
  if (!d) return
  const dx = ev.clientX - d.start.x,
    dy = ev.clientY - d.start.y
  if (Math.abs(dx) + Math.abs(dy) < 4) return
  manualZoom.value = zoom.value
  d.now = {
    x: Math.max(6, Math.round(d.origin.x + dx / zoom.value)),
    y: Math.max(6, Math.round(d.origin.y + dy / zoom.value))
  }
}
function pointerFinish() {
  const d = drag.value
  drag.value = undefined
  if (d && (d.now.x !== d.origin.x || d.now.y !== d.origin.y))
    e.edit((p) =>
      Object.assign(
        p.modules.find((m) => m.id === d.id)!,
        d.now
      )
    )
}
function resetPositions() {
  e.edit((p) => {
    for (const m of p.modules)
      if (m.parent === e.parent) {
        delete m.x
        delete m.y
      }
  })
  manualZoom.value = undefined
}
function add(parent: string) {
  const id = nextId(
    'module',
    e.plan.modules.map((m) => m.id)
  )
  if (
    e.edit((p) =>
      p.modules.push({ id, name: l('newModule') + ' ' + id.slice(6), parent, ports: [] })
    )
  ) {
    folded.value.delete(parent)
    e.parent = parent
    select(id)
  }
}
function modify(data: Partial<EconomyModule>) {
  e.edit((p) => {
    const m = p.modules.find((m) => m.id === selected.value.id)!
    if (data.parent && data.parent !== m.parent) {
      if (p.overview)
        p.overview = p.overview.filter((link) => link.from !== m.id && link.to !== m.id)
      delete m.x
      delete m.y
    }
    Object.assign(m, data)
  })
}
const canRemove = computed(
  () =>
    selected.value.parent &&
    !children(selected.value.id).length &&
    !selected.value.nodes?.length &&
    !e.plan.rules.some((r) => r.module === selected.value.id)
)
function remove() {
  const m = selected.value
  if (
    m.parent &&
    e.edit((p) => {
      p.modules = p.modules.filter((x) => x.id !== m.id)
      if (p.overview)
        p.overview = p.overview.filter((link) => link.from !== m.id && link.to !== m.id)
    })
  )
    e.selected = m.parent
}
const portType = ref<Port['kind']>('resource')
const portDirection = ref<Port['direction']>('in')
const key = ref('')
const other = ref('')
function addPort() {
  if (!key.value.trim()) return
  const item = port(portDirection.value, key.value.trim(), portType.value)
  const add = (m: EconomyModule, v: Port) => {
    if (!m.ports.some((p) => p.direction === v.direction && p.key === v.key && p.kind === v.kind))
      m.ports.push(v)
  }
  if (
    e.edit((p) => {
      add(
        p.modules.find((m) => m.id === selected.value.id)!,
        item
      )
      if (other.value)
        add(
          p.modules.find((m) => m.id === other.value)!,
          { ...item, direction: item.direction === 'in' ? 'out' : 'in' }
        )
    })
  ) {
    key.value = ''
    other.value = ''
  }
}
const expandedFlows = ref(false)
const expandedPorts = ref({ in: false, out: false })
watch(
  () => [e.selected, resource.value],
  () => {
    expandedFlows.value = false
  }
)
const flows = computed(() =>
  e.sample
    ? moduleFlows(e.plan, e.sample, selected.value.id).filter(
        (r) => !resource.value || r.resource === resource.value
      )
    : []
)
const portGroups = computed(() => {
  const ports = boundaryPorts(e.plan, selected.value.id)
  return directions
    .map((direction) => ({
      direction,
      items: ports.filter((p) => p.direction === direction)
    }))
    .filter(({ items }) => items.length)
})
const parentOptions = computed(() => {
  const family = subtree(e.plan, selected.value.id)
  return e.plan.modules.filter((m) => !family.has(m.id))
})
watch(
  () => e.selected,
  () => {
    expandedPorts.value = { in: false, out: false }
    other.value = ''
    key.value = ''
  }
)
const allowed = ['resource', 'event', 'metric', 'attribute', 'config', 'policy']
</script>
<template>
  <div class="eco-map">
    <aside v-if="treeOpen" class="eco-tree eco-scroll">
      <div class="eco-aside-title">
        <span :title="l('moduleTotal', { n: e.plan.modules.length })"
          >{{ l('modules') }} · {{ e.plan.modules.length }}</span
        >
        <button
          v-if="index.branches.length && !searching"
          class="eco-tree-expand"
          type="button"
          @click="toggleBranches"
        >
          {{ l(canUnfold ? 'unfoldTree' : 'foldTree') }}
        </button>
        <button class="eco-icon" type="button" :title="l('fold')" @click="treeOpen = false">
          ‹
        </button>
      </div>
      <input
        v-model="search"
        type="search"
        :placeholder="l('moduleSearch')"
        :aria-label="l('moduleSearch')"
      />
      <small v-if="!tree.length">{{ l('noModules') }}</small>
      <div
        v-for="{ node, depth, count, descendants } in tree"
        :key="node.id"
        class="eco-tree-line"
        :class="{ chosen: e.selected === node.id, disabled: !enabled.has(node.id) }"
        :style="{ paddingLeft: Math.min(depth, 10) * 12 + 5 + 'px' }"
      >
        <button
          v-if="count"
          type="button"
          class="eco-fold"
          :aria-label="node.name"
          :disabled="searching"
          :aria-expanded="searching || !folded.has(node.id)"
          @click="folded.has(node.id) ? folded.delete(node.id) : folded.add(node.id)"
        >
          {{ !searching && folded.has(node.id) ? '▸' : '▾' }}
        </button>
        <span v-else class="eco-leaf">·</span>
        <button
          type="button"
          class="eco-tree-label"
          :title="node.name"
          :data-tree="node.id"
          @click="
            () => {
              e.viewModule(node.id, true)
              inspectorOpen = true
            }
          "
        >
          {{ node.name }}
        </button>
        <small v-if="count" :title="l('moduleDepth', { direct: count, total: descendants })">{{
          count
        }}</small>
      </div>
      <button type="button" class="eco-tree-add" @click="add(e.parent)">
        ＋ {{ l('addModule') }}
      </button>
    </aside>
    <div class="eco-map-middle">
      <div class="eco-map-top eco-flex">
        <button v-if="!treeOpen" type="button" @click="treeOpen = true">
          ☰ {{ l('modules') }}
        </button>
        <div class="eco-crumbs">
          <template v-for="(item, i) in path" :key="item.id">
            <span v-if="i">/</span>
            <button type="button" @click="e.viewModule(item.id, true)">{{ item.name }}</button>
          </template>
        </div>
        <span class="eco-fill" />
        <button
          v-if="hasOverview && !resource"
          type="button"
          :aria-pressed="showAll"
          data-all-links
          @click="showAll = !showAll"
        >
          {{ l(showAll ? 'showCore' : 'showAll') }}
        </button>
        <select v-model="resource" data-focus-resource :aria-label="l('focus')">
          <option value="">{{ l('allResources') }}</option>
          <option v-for="r in e.plan.resources" :key="r.id" :value="r.id">{{ r.name }}</option>
        </select>
        <button v-if="!inspectorOpen" type="button" @click="inspectorOpen = true">
          {{ l('inspector') }}
        </button>
      </div>
      <div ref="viewport" class="eco-grid">
        <EconomyFlow
          v-if="!cards.length"
          :key="e.parent"
          :id="e.parent"
          :resource="resource"
          :data="data"
        />
        <div
          v-else
          class="eco-page-box"
          :style="{ width: bounds.w * zoom + 'px', height: bounds.h * zoom + 'px' }"
        >
          <div
            class="eco-page"
            :style="{
              width: bounds.w + 'px',
              height: bounds.h + 'px',
              transform: 'scale(' + zoom + ')'
            }"
          >
            <svg class="eco-wire" :width="bounds.w" :height="bounds.h">
              <defs>
                <marker
                  :id="wireId + '-arrow-in'"
                  class="eco-cost"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path d="M0 0 10 5 0 10Z" fill="currentColor" />
                </marker>
                <linearGradient
                  v-for="link in wires"
                  :id="link.paint"
                  :key="link.paint"
                  gradientUnits="userSpaceOnUse"
                  :x1="link.start.x"
                  :y1="link.start.y"
                  :x2="link.end.x"
                  :y2="link.end.y"
                >
                  <stop offset="43%" stop-color="var(--eco-color)" />
                  <stop offset="57%" stop-color="var(--eco-negative)" />
                </linearGradient>
              </defs>
              <g
                v-for="link in wires"
                :key="link.from + ':' + link.to"
                :data-direction="link.direction"
                :class="{
                  signal: !link.key,
                  highlight: link.highlight,
                  inactive: link.inactive,
                  'eco-cost': link.direction === 'in',
                  'eco-gain': link.direction === 'out'
                }"
              >
                <title>
                  {{ e.moduleName(link.from) }} → {{ e.moduleName(link.to) }} · {{ link.full }}
                </title>
                <path
                  :d="link.d"
                  fill="none"
                  :stroke="'url(#' + link.paint + ')'"
                  :stroke-width="link.highlight ? 2.5 : 2"
                  :marker-end="'url(#' + wireId + '-arrow-in)'"
                />
                <g
                  :transform="'translate(' + link.x + ',' + link.y + ')'"
                  @click="resource = resource === link.key ? '' : link.key"
                >
                  <rect x="-49" y="-11" width="98" height="22" rx="6" />
                  <text text-anchor="middle" y="4">
                    {{ link.label.length > 8 ? link.label.slice(0, 7) + '…' : link.label }}
                  </text>
                </g>
              </g>
            </svg>
            <article
              v-for="{ m, rows, count, muted } in cards"
              :key="m.id"
              :data-module="m.id"
              class="eco-node"
              tabindex="0"
              :class="{
                selected: m.id === e.selected,
                disabled: !enabled.has(m.id),
                muted,
                group: count
              }"
              :style="{
                left: layout.get(m.id)!.x + 'px',
                top: layout.get(m.id)!.y + 'px',
                width: cardWidth + 'px',
                height: cardHeight + 'px'
              }"
              @pointerdown="pointerStart($event, m.id)"
              @pointermove="pointerMove"
              @pointerup="pointerFinish"
              @pointercancel="drag = undefined"
              @keydown.enter="e.viewModule(m.id, true)"
              @dblclick="e.viewModule(m.id, true)"
            >
              <div class="eco-node-header">
                <i /> <strong :title="m.name">{{ m.name }}</strong
                ><span v-if="!enabled.has(m.id)">⊘</span>
              </div>
              <div
                v-for="row in rows"
                :key="row.direction"
                class="eco-io"
                :class="row.direction"
                :title="row.title"
              >
                <EconomyPortLabel :direction="row.direction" :label="row.label" />
                <span class="eco-text-cut">{{ row.value }}</span>
                <span v-if="row.total" class="eco-port-total">{{ row.total }}</span>
              </div>
              <button
                type="button"
                class="eco-node-link"
                @pointerdown.stop
                @click.stop="e.viewModule(m.id, true)"
              >
                {{ count ? count + ' ' + l('children') : l('inspect') }} <b>→</b>
              </button>
            </article>
          </div>
        </div>
      </div>
      <div v-if="cards.length" class="eco-map-bottom eco-flex">
        <span
          class="eco-muted eco-text-cut"
          :title="resource && e.sample ? l('sampleLinkHint') : l('linkHint')"
          >{{
            links.length > 200
              ? l('tooManyLinks')
              : resource && e.sample
                ? l('sampleLinkHint')
                : l('linkHint')
          }}</span
        >
        <span class="eco-fill" />
        <button type="button" @click="resetPositions">{{ l('relayout') }}</button>
        <button class="eco-icon" type="button" :title="l('zoomOut')" @click="scale(-0.1)">−</button>
        <button type="button" :title="l('fit')" @click="manualZoom = undefined">
          {{ Math.round(zoom * 100) }}%
        </button>
        <button class="eco-icon" type="button" :title="l('zoomIn')" @click="scale(0.1)">＋</button>
      </div>
    </div>
    <aside v-if="inspectorOpen" class="eco-inspector eco-scroll">
      <div class="eco-aside-title">
        <span>{{ l('inspector') }}</span
        ><button class="eco-icon" type="button" :title="l('fold')" @click="inspectorOpen = false">
          ›
        </button>
      </div>
      <div class="eco-stack">
        <div class="eco-flex">
          <strong class="eco-text-cut" :title="selected.id">{{ selected.name }}</strong>
          <span class="eco-fill" /><label class="eco-check"
            ><input
              type="checkbox"
              :checked="selected.enabled !== false"
              @change="modify({ enabled: selected.enabled === false })"
            />{{ l('enabled') }}</label
          >
        </div>
        <input
          :value="selected.name"
          :aria-label="l('name')"
          @change="modify({ name: field($event) })"
        />
        <textarea
          rows="2"
          :value="selected.description"
          :placeholder="l('description')"
          @change="modify({ description: field($event) })"
        />
        <select
          v-if="selected.parent"
          :value="selected.parent"
          :aria-label="l('parent')"
          @change="
            ($event) => {
              modify({ parent: field($event) })
              e.viewModule(selected.id)
            }
          "
        >
          <option v-for="m in parentOptions" :key="m.id" :value="m.id">
            {{ l('parent') }} · {{ m.name }}
          </option>
        </select>
        <div class="eco-flex eco-wrap">
          <button type="button" @click="add(selected.id)">＋ {{ l('newChild') }}</button>
          <button data-module-insights type="button" @click="e.follow('')">
            {{ l('insights') }}
          </button>
          <button type="button" @click="e.openRules(selected.id)">{{ l('rules') }}</button>
          <button v-if="canRemove" class="eco-danger" type="button" @click="remove">
            {{ l('delete') }}
          </button>
        </div>
        <EconomyOverviewLinks v-if="cards.length > 1" />
        <div v-if="selected.references?.length" class="eco-section">
          <h4>
            {{ l('index') }} · {{ references.length
            }}<template v-if="references.length !== selected.references.length">
              / {{ selected.references.length }}</template
            >
          </h4>
          <div
            v-for="r in references.slice(0, referenceLimit)"
            :key="r.id"
            class="eco-index"
            :title="r.source"
          >
            <code :title="r.id">{{ r.id.match(/\d+$/)?.[0] ?? r.id }}</code
            ><span>{{ r.name }}</span
            ><small>{{ l('coverage_' + r.coverage) }}</small>
          </div>
          <button
            v-if="references.length > 12"
            type="button"
            @click="referenceLimit = referenceLimit === 12 ? references.length : 12"
          >
            {{ l(referenceLimit === 12 ? 'moreRows' : 'fold') }}
          </button>
        </div>
        <section v-if="e.sample" class="eco-section">
          <div class="eco-flex">
            <strong>{{ l('sampleFlows') }}</strong
            ><span class="eco-fill" /><button
              type="button"
              @click="e.trace({ module: selected.id })"
            >
              {{ l('trace') }} ↗
            </button>
          </div>
          <p class="eco-muted">{{ l('flowNote') }}</p>
          <button
            v-for="r in expandedFlows ? flows : flows.slice(0, 10)"
            :key="r.resource"
            type="button"
            class="eco-flow-row"
            @click="e.trace({ module: selected.id, resource: r.resource })"
          >
            <span>{{ e.resourceName(r.resource) }}</span
            ><b class="eco-gain">+{{ fmt(r.issued) }}</b
            ><b class="eco-cost">−{{ fmt(r.consumed) }}</b>
          </button>
          <span v-if="!flows.length" class="eco-muted">{{ l('noEntries') }}</span>
          <button
            v-if="flows.length > 10"
            class="eco-inline"
            type="button"
            @click="expandedFlows = !expandedFlows"
          >
            {{ l(expandedFlows ? 'fold' : 'moreRows') }} · {{ flows.length }}
          </button>
        </section>
        <section class="eco-section">
          <h4>{{ l('boundary') }}</h4>
          <div
            v-for="{ direction, items } in portGroups"
            :key="direction"
            class="eco-port-group"
            :data-port-group="direction"
          >
            <div class="eco-flex">
              <EconomyPortLabel :direction="direction" />
              <span class="eco-muted">{{ items.length }} {{ l('portCount') }}</span>
              <span class="eco-fill" />
              <button
                v-if="items.length > 6"
                class="eco-inline"
                type="button"
                :aria-expanded="expandedPorts[direction]"
                @click="expandedPorts[direction] = !expandedPorts[direction]"
              >
                {{ l(expandedPorts[direction] ? 'fold' : 'moreRows') }}
              </button>
            </div>
            <div class="eco-tags">
              <button
                v-for="p in expandedPorts[direction] ? items : items.slice(0, 6)"
                :key="p.kind + ':' + p.key"
                type="button"
                :title="l(direction) + ' · ' + l('port_' + p.kind) + ' · ' + p.key"
                :aria-pressed="p.kind === 'resource' ? resource === p.key : undefined"
                :class="direction === 'in' ? 'eco-cost' : 'eco-gain'"
                @click="p.kind === 'resource' && (resource = resource === p.key ? '' : p.key)"
              >
                {{ signal(p.key, p.kind) }}
              </button>
            </div>
          </div>
          <span v-if="!portGroups.length" class="eco-muted">{{ l('emptyPorts') }}</span>
          <details>
            <summary>{{ l('editPorts') }}</summary>
            <div v-for="(p, i) in selected.ports" :key="i" class="eco-flex">
              <span class="eco-text-cut"
                ><EconomyPortLabel :direction="p.direction" /> {{ l('port_' + p.kind) }} ·
                {{ signal(p.key, p.kind) }}</span
              >
              <span class="eco-fill" /><button
                type="button"
                class="eco-icon"
                @click="modify({ ports: selected.ports.filter((_, index) => index !== i) })"
              >
                ×
              </button>
            </div>
            <form class="eco-stack" @submit.prevent="addPort">
              <div class="eco-flex">
                <select v-model="portDirection">
                  <option value="in">{{ l('in') }}</option>
                  <option value="out">{{ l('out') }}</option>
                </select>
                <select v-model="portType" @change="key = ''">
                  <option v-for="type in allowed" :key="type" :value="type">
                    {{ l('port_' + type) }}
                  </option>
                </select>
              </div>
              <select v-if="portType === 'resource'" v-model="key" required>
                <option value="" disabled>{{ l('resource') }}</option>
                <option v-for="r in e.plan.resources" :key="r.id" :value="r.id">
                  {{ r.name }}
                </option>
              </select>
              <input v-else v-model="key" placeholder="signal_id" required />
              <select v-model="other">
                <option value="">{{ l('onlyHere') }}</option>
                <option
                  v-for="m in e.plan.modules.filter(
                    (m) => m.id !== selected.id && m.parent === selected.parent
                  )"
                  :key="m.id"
                  :value="m.id"
                >
                  {{ l('connect') }} · {{ m.name }}
                </option>
              </select>
              <button type="submit">＋ {{ l('addPort') }}</button>
            </form>
            <p class="eco-muted">{{ l('portHint') }}</p>
          </details>
        </section>
      </div>
    </aside>
  </div>
</template>
