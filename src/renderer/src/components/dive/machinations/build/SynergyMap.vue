<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  networkRules,
  relatedRules,
  type NetworkRule
} from '@shared/gameAssets/build/synergyNetwork'
import { useNetworkText } from '../../../../i18n/locales/synergyMap'
import { fmt } from '../simulation/editor'
import { useBuild } from './state'
import { catalogPage } from './catalogPage'
import CatalogPager from './CatalogPager.vue'
import ActivationPaths from './ActivationPaths.vue'

const e = useBuild()
const { l } = e
const t = useNetworkText()
const rows = computed(() => (e.kernel && e.resolved ? networkRules(e.kernel, e.resolved) : []))
const query = ref('')
const status = ref('allItems')
const component = ref('')
const stat = ref('')
const selected = ref(e.selection)
const size = 8
const page = ref(
  Math.max(0, Math.floor(rows.value.findIndex((r) => r.rule.id === selected.value) / size))
)
const left = ref(0),
  right = ref(0)
const search = computed(() => {
  const q = query.value.trim().toLowerCase()
  const items = new Set<string>()
  const stats = new Set<string>()
  if (q) {
    for (const c of e.doc.components)
      if ([c.id, c.name, ...c.tags].some((s) => s.toLowerCase().includes(q))) items.add(c.id)
    for (const a of e.doc.attributes)
      if ([a.id, a.name].some((s) => s.toLowerCase().includes(q))) stats.add(a.id)
  }
  return { q, items, stats }
})
function overlaps(
  keys: ReadonlySet<string>,
  ids: ReadonlySet<string> | ReadonlyMap<string, unknown>
) {
  if (keys.size < ids.size) {
    for (const id of keys) if (ids.has(id)) return true
  } else {
    for (const id of ids.keys()) if (keys.has(id)) return true
  }
  return false
}
const filtered = computed(() => {
  const { q, items, stats } = search.value
  return rows.value.filter(({ rule, match, members, targets }) => {
    if (component.value && !members.has(component.value)) return false
    if (stat.value && !targets.has(stat.value)) return false
    if (status.value === 'active' && !match.tiers.length) return false
    if (status.value === 'waiting' && match.tiers.length) return false
    if (status.value === 'near' && match.next !== match.count + 1) return false
    return (
      !q ||
      [rule.name, rule.id, ...rule.tags].some((s) => s.toLowerCase().includes(q)) ||
      overlaps(items, members) ||
      overlaps(stats, targets)
    )
  })
})
const visible = computed(() => filtered.value.slice(page.value * size, (page.value + 1) * size))
const focus = computed(
  () => visible.value.find((r) => r.rule.id === selected.value) ?? visible.value[0]
)
watch(
  [status, query, component, stat],
  () => {
    page.value = left.value = right.value = 0
  },
  { flush: 'sync' }
)
watch(filtered, () => {
  page.value = Math.min(page.value, Math.max(0, Math.ceil(filtered.value.length / size) - 1))
})
watch([focus, page], () => {
  left.value = right.value = 0
})
function reset() {
  query.value = stat.value = component.value = ''
  status.value = 'allItems'
  page.value = 0
}
function locate(id: string) {
  reset()
  selected.value = id
  page.value = Math.max(0, Math.floor(rows.value.findIndex((r) => r.rule.id === id) / size))
}
const related = computed(() =>
  focus.value && e.kernel ? relatedRules(focus.value, rows.value, e.kernel.components) : []
)
const linkType = ref<'allItems' | 'shared' | 'target' | 'conflict' | 'requires'>('allItems')
const linkPage = ref(0)
const links = computed(() =>
  related.value.filter((link) => linkType.value === 'allItems' || link[linkType.value])
)
watch(links, () => {
  linkPage.value = 0
})
const linkSize = 5
const copies = computed(() => {
  const counts = new Map<string, number>()
  for (const id of focus.value?.match.members ?? []) counts.set(id, (counts.get(id) ?? 0) + 1)
  return counts
})
// Put actual matches on the first page even for a broad rule with thousands of members.
function searchWeight(id: string, matches: Set<string>) {
  return matches.has(id) ? (id.toLowerCase() === search.value.q ? 320 : 160) : 0
}
const members = computed(() => {
  const nodes = new Map<string, number>()
  for (const row of visible.value)
    for (const id of row.members) nodes.set(id, (nodes.get(id) ?? 0) + 1)
  const rank = (id: string, n: number) =>
    searchWeight(id, search.value.items) +
    (id === component.value ? 80 : 0) +
    (focus.value?.members.has(id) ? 40 : 0) +
    (copies.value.has(id) ? 20 : 0) +
    n
  return [...nodes].sort(([a, i], [b, j]) => rank(b, j) - rank(a, i))
})
const attributes = computed(() => {
  const nodes = new Set<string>()
  for (const row of visible.value) for (const id of row.targets.keys()) nodes.add(id)
  const rank = (id: string) =>
    searchWeight(id, search.value.stats) +
    (id === stat.value ? 4 : 0) +
    (focus.value?.targets.has(id) ? 2 : 0) +
    (focus.value?.targets.get(id)?.state === 'applied' ? 1 : 0)
  return [...nodes].sort((a, b) => rank(b) - rank(a))
})
const memberNodes = computed(() =>
  members.value
    .slice(left.value * size, (left.value + 1) * size)
    .map(([id]) => [id, rows.value.reduce((n, row) => n + Number(row.members.has(id)), 0)] as const)
)
const targetNodes = computed(() =>
  attributes.value.slice(right.value * size, (right.value + 1) * size)
)
const count = computed(() =>
  Math.max(3, memberNodes.value.length, targetNodes.value.length, visible.value.length)
)
const spacing = 62
const height = computed(() => spacing * count.value)
const y = (i: number, n: number) => height.value / 2 + (i - (n - 1) / 2) * spacing
const curve = (a: number, b: number) => 'M0,' + a + ' C52,' + a + ' 48,' + b + ' 100,' + b
function connections(row: NetworkRule, i: number) {
  const mid = y(i, visible.value.length)
  const included = new Set(row.match.members)
  const dim = row !== focus.value
  const inbound = memberNodes.value.flatMap(([k], j) =>
    row.members.has(k)
      ? [
          {
            key: row.rule.id + '/' + k,
            d: curve(y(j, memberNodes.value.length), mid),
            dim,
            state: included.has(k) ? 'applied' : 'inactive',
            title:
              e.name(k, 'components') +
              ' → ' +
              row.rule.name +
              ' · ' +
              l(included.has(k) ? row.rule.scope : 'waiting')
          }
        ]
      : []
  )
  const outbound = targetNodes.value.flatMap((k, j) => {
    const target = row.targets.get(k)
    if (!target) return []
    return [
      {
        key: row.rule.id + '/' + k,
        d: curve(mid, y(j, targetNodes.value.length)),
        dim,
        state: target.state,
        title:
          row.rule.name +
          ' → ' +
          e.name(k, 'attributes') +
          ' · ' +
          (target.changes
            .map((c) => (c.applied ? fmt(c.before) + ' → ' + fmt(c.after) : l('skipped')))
            .join(' / ') || l('waiting'))
      }
    ]
  })
  return { inbound, outbound, dim }
}
const edges = computed(() =>
  visible.value.map(connections).sort((a, b) => Number(b.dim) - Number(a.dim))
)
const sidebarChanges = computed(() =>
  focus.value ? [...focus.value.targets.values()].flatMap((v) => v.changes) : []
)
const {
  page: changePage,
  pages: changePages,
  rows: visibleChanges
} = catalogPage(sidebarChanges, 32, [focus])
const pairName = ([a, b]: [string, string], symbol: string) =>
  e.name(a, 'components') + ' ' + symbol + ' ' + e.name(b, 'components')
defineOptions({ name: 'BuildSynergyMap' })
</script>
<template>
  <div class="b-scroll network" data-synergy-map>
    <div class="b-content b-wide">
      <header class="b-line">
        <h2>{{ t('title') }}</h2>
        <small
          >{{ l('active') }} {{ rows.filter((r) => r.match.tiers.length).length }} /
          {{ rows.length }}</small
        >
        <span class="sim-flex" />
        <select v-model="e.doc.active" :aria-label="l('activePlan')" class="plan">
          <option v-for="p in e.doc.loadouts" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <button @click="e.go('board')">{{ l('board') }}</button>
        <button @click="e.add('synergies')">＋ {{ l('synergies') }}</button>
      </header>
      <div v-if="!rows.length" class="b-empty">
        <h3>{{ e.error || l('startHint') }}</h3>
        <button @click="e.go(e.doc.components.length ? 'synergies' : 'components')">
          {{ l(e.doc.components.length ? 'synergies' : 'components') }} ↗
        </button>
      </div>
      <template v-else>
        <div class="b-line filters">
          <input
            v-model="query"
            type="search"
            class="grow"
            :aria-label="t('query')"
            :placeholder="t('query')"
          />
          <select v-model="status" :aria-label="t('status')">
            <option v-for="k in ['allItems', 'active', 'waiting', 'near']" :key="k" :value="k">
              {{ k === 'near' ? t('near') : l(k) }}
            </option>
          </select>
          <button v-if="component" class="active" @click="component = ''">
            {{ e.name(component, 'components') }} ×
          </button>
          <button v-if="stat" class="active" @click="stat = ''">
            {{ e.name(stat, 'attributes') }} ×
          </button>
          <button @click="reset">{{ l('reset') }}</button>
        </div>
        <div v-if="!focus" class="b-empty">{{ l('noItems') }}</div>
        <div v-else class="map-layout">
          <div class="b-stack">
            <section class="mesh">
              <div class="mesh-head b-line">
                <span class="legend applied">{{ t('lit') }}</span>
                <span class="legend skipped">{{ t('skipped') }}</span>
                <span class="legend inactive">{{ t('idle') }}</span>
              </div>
              <div class="mesh-scroll">
                <div class="mesh-grid">
                  <div class="pager" :title="t('total')">
                    <button
                      :aria-label="l('members') + t('previous')"
                      :disabled="left === 0"
                      @click="left--"
                    >
                      ‹
                    </button>
                    <span
                      >{{ l('members') }}
                      {{
                        members.length > size
                          ? left + 1 + '/' + Math.ceil(members.length / size)
                          : members.length
                      }}</span
                    >
                    <button
                      :aria-label="l('members') + t('next')"
                      :disabled="(left + 1) * size >= members.length"
                      @click="left++"
                    >
                      ›
                    </button>
                  </div>
                  <div class="pager center">
                    <button
                      :aria-label="l('synergies') + t('previous')"
                      :disabled="page === 0"
                      @click="page--"
                    >
                      ‹
                    </button>
                    <span
                      >{{ l('synergies') }}
                      {{
                        filtered.length > size
                          ? page + 1 + '/' + Math.ceil(filtered.length / size)
                          : filtered.length
                      }}</span
                    >
                    <button
                      :aria-label="l('synergies') + t('next')"
                      :disabled="(page + 1) * size >= filtered.length"
                      @click="page++"
                    >
                      ›
                    </button>
                  </div>
                  <div class="pager">
                    <button
                      :aria-label="l('attributes') + t('previous')"
                      :disabled="right === 0"
                      @click="right--"
                    >
                      ‹
                    </button>
                    <span
                      >{{ l('attributes') }}
                      {{
                        attributes.length > size
                          ? right + 1 + '/' + Math.ceil(attributes.length / size)
                          : attributes.length
                      }}</span
                    >
                    <button
                      :aria-label="l('attributes') + t('next')"
                      :disabled="(right + 1) * size >= attributes.length"
                      @click="right++"
                    >
                      ›
                    </button>
                  </div>
                  <div class="layer" :style="{ height: height + 'px' }">
                    <button
                      v-for="[id, n] in memberNodes"
                      :key="id"
                      :data-map-item="id"
                      :class="{ active: component === id, lit: copies.has(id) }"
                      :title="e.name(id, 'components') + ' · ' + id"
                      @click="component = component === id ? '' : id"
                    >
                      <strong
                        >{{ copies.has(id) ? '✓ ' : '' }}{{ e.name(id, 'components') }}</strong
                      >
                      <small
                        >{{ l('synergies') }} {{ n }}
                        <b v-if="copies.has(id)"> · ×{{ copies.get(id) }}</b></small
                      >
                    </button>
                    <small v-if="!memberNodes.length">{{ l('none') }}</small>
                  </div>
                  <svg
                    :viewBox="'0 0 100 ' + height"
                    :style="{ height: height + 'px' }"
                    preserveAspectRatio="none"
                  >
                    <path
                      v-for="a in edges.flatMap((x) => x.inbound)"
                      :key="a.key"
                      :d="a.d"
                      :class="[a.state, { dim: a.dim }]"
                    >
                      <title>{{ a.title }}</title>
                    </path>
                  </svg>
                  <div class="layer center">
                    <button
                      v-for="r in visible"
                      :key="r.rule.id"
                      :aria-pressed="r === focus"
                      :data-map-rule="r.rule.id"
                      :class="{ active: r === focus, lit: r.match.tiers.length }"
                      :title="r.rule.name + ' · ' + r.rule.id"
                      @click="selected = r.rule.id"
                    >
                      <strong>{{ r.rule.name }}</strong>
                      <small
                        >{{ r.match.count }} / {{ r.match.next ?? r.rule.tiers.at(-1)?.count }} ·
                        {{ r.match.tiers.length ? l('active') : l('waiting') }}</small
                      >
                    </button>
                  </div>
                  <svg
                    :viewBox="'0 0 100 ' + height"
                    :style="{ height: height + 'px' }"
                    preserveAspectRatio="none"
                  >
                    <path
                      v-for="a in edges.flatMap((x) => x.outbound)"
                      :key="a.key"
                      :data-effect-edge="a.key"
                      :d="a.d"
                      :class="[a.state, { dim: a.dim }]"
                    >
                      <title>{{ a.title }}</title>
                    </path>
                  </svg>
                  <div class="layer">
                    <button
                      v-for="id in targetNodes"
                      :key="id"
                      :data-map-attribute="id"
                      :class="{
                        active: stat === id,
                        lit: focus.targets.get(id)?.state === 'applied'
                      }"
                      :title="e.name(id, 'attributes') + ' · ' + id"
                      @click="stat = stat === id ? '' : id"
                    >
                      <strong>{{ e.name(id, 'attributes') }}</strong>
                      <small>{{ l('final') }} {{ fmt(e.resolved?.attributes[id]) }}</small>
                    </button>
                    <small v-if="!targetNodes.length">{{ l('none') }}</small>
                  </div>
                </div>
              </div>
              <div class="mesh-foot b-line">
                <small>{{ t('filter') }}</small>
                <button v-if="component" @click="e.go('components', component)">
                  {{ l('editMember') }} ↗
                </button>
                <button v-if="stat" @click="e.go('attributes', stat)">
                  {{ l('attributes') }} ↗
                </button>
              </div>
            </section>
            <section class="b-card">
              <div class="b-line">
                <h3>{{ t('related') }} · {{ links.length }}</h3>
                <select v-model="linkType" :aria-label="t('related')">
                  <option value="allItems">{{ l('allItems') }}</option>
                  <option value="shared">{{ t('common') }}</option>
                  <option value="target">{{ t('stat') }}</option>
                  <option value="conflict">{{ t('conflict') }}</option>
                  <option value="requires">{{ t('dependency') }}</option>
                </select>
                <span class="sim-flex" />
                <div v-if="links.length > linkSize" class="pager">
                  <button :disabled="!linkPage" :aria-label="t('previous')" @click="linkPage--">
                    ‹
                  </button>
                  {{ linkPage + 1 }} / {{ Math.ceil(links.length / linkSize) }}
                  <button
                    :disabled="(linkPage + 1) * linkSize >= links.length"
                    :aria-label="t('next')"
                    @click="linkPage++"
                  >
                    ›
                  </button>
                </div>
              </div>
              <small v-if="!links.length">{{ l('none') }}</small>
              <template v-else>
                <small>{{ t('linkHint') }}</small>
                <button
                  v-for="link in links.slice(linkPage * linkSize, (linkPage + 1) * linkSize)"
                  :key="link.row.rule.id"
                  class="peer b-line"
                  @click="locate(link.row.rule.id)"
                >
                  <strong>{{ link.row.rule.name }} ↗</strong>
                  <span v-if="link.shared"
                    >{{ t('common') }} · {{ e.name(link.shared, 'components') }}</span
                  >
                  <span v-if="link.target"
                    >{{ t('stat') }} · {{ e.name(link.target, 'attributes') }}</span
                  >
                  <span v-if="link.requires" class="accent"
                    >{{ t('dependency') }} · {{ pairName(link.requires, '→') }}</span
                  >
                  <span v-if="link.conflict" class="b-bad"
                    >{{ t('conflict') }} · {{ pairName(link.conflict, '×') }}</span
                  >
                </button>
              </template>
            </section>
          </div>
          <aside class="b-stack">
            <section class="b-card">
              <div class="b-line">
                <h3 class="grow">{{ focus.rule.name }}</h3>
                <button @click="e.go('synergies', focus.rule.id)">{{ t('details') }} ↗</button>
              </div>
              <small
                >{{ l(focus.rule.scope) }} {{ focus.match.count }} ·
                {{ l(focus.rule.stack === 'highest' ? 'highest' : 'allTiers') }} ·
                {{ l('members') }} {{ focus.members.size }}</small
              >
              <div class="b-line">
                <span
                  v-for="tier in focus.rule.tiers"
                  :key="tier.count"
                  class="tier"
                  :class="{ accent: focus.match.tiers.includes(tier.count) }"
                >
                  {{ focus.match.tiers.includes(tier.count) ? '✓ ' : '' }}{{ tier.count }}
                </span>
              </div>
              <small v-if="e.resolved?.issues.length" class="b-bad">{{ t('invalid') }}</small>
              <ActivationPaths :key="focus.rule.id" :row="focus" :preferred="component" />
            </section>
            <section class="b-card">
              <h3>{{ l('contributions') }} · {{ sidebarChanges.length }}</h3>
              <CatalogPager v-model="changePage" :pages="changePages" :label="l('contributions')" />
              <div v-if="sidebarChanges.length" class="sim-scroll" :key="changePage">
                <table class="sim-table">
                  <thead>
                    <tr>
                      <th>{{ l('threshold') }}</th>
                      <th>{{ l('attributes') }}</th>
                      <th>{{ l('change') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(c, i) in visibleChanges" :key="i">
                      <td>{{ c.tier }}</td>
                      <td>
                        <button class="sim-ref" @click="e.go('attributes', c.target)">
                          {{ e.name(c.target, 'attributes') }}
                        </button>
                      </td>
                      <td>{{ c.applied ? fmt(c.before) + ' → ' + fmt(c.after) : t('skipped') }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <small v-else>{{ l('none') }}</small>
            </section>
          </aside>
        </div>
      </template>
    </div>
  </div>
</template>
<style scoped>
.network {
  flex: 1;
  overflow-wrap: anywhere;
}
.network .plan {
  max-width: min(240px, 100%);
}
.network .filters select {
  width: auto;
  max-width: 100%;
}
.network .filters input {
  min-width: 180px;
}
.map-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(305px, 30%);
  gap: 16px;
  align-items: start;
}
.mesh {
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
}
.mesh-head,
.mesh-foot {
  padding: 12px 15px;
  color: var(--sim-dim);
  font-size: 12px;
}
.mesh-head {
  column-gap: 16px;
}
.mesh-scroll {
  overflow: auto;
  background:
    radial-gradient(circle, color-mix(in srgb, var(--text) 9%, transparent) 1px, transparent 1.25px)
      0 0 / 16px 16px,
    var(--bg);
  border-block: 1px solid var(--border);
}
.mesh-grid {
  display: grid;
  grid-template-columns: 1fr 0.45fr 1.1fr 0.45fr 1fr;
  min-width: 600px;
  padding: 12px 14px;
}
.mesh-grid > .pager:nth-child(2) {
  grid-column: 3;
}
.mesh-grid > .pager:nth-child(3) {
  grid-column: 5;
}
.pager,
.layer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 0;
}
.pager {
  font-size: 12px;
  color: var(--sim-dim);
  white-space: nowrap;
}
.network .pager button {
  font-size: 18px;
  min-height: 24px;
  padding: 0 7px;
}
.layer {
  flex-direction: column;
  gap: 10px;
}
.layer button {
  width: 100%;
  height: 52px;
  border-radius: 8px;
  display: grid;
  gap: 1px;
  align-content: center;
  grid-template-columns: minmax(0, 1fr);
}
.layer button.lit {
  border-color: var(--b-highlight);
}
.layer button.lit strong {
  color: var(--sim-accent);
}
.layer button.active {
  border-color: var(--sim-accent);
  box-shadow: inset 0 0 0 1px var(--sim-accent);
}
.layer button :is(strong, small) {
  overflow: hidden;
  text-overflow: ellipsis;
}
.layer button strong {
  font-size: 13px;
}
.mesh svg {
  width: 100%;
  overflow: visible;
}
.mesh path {
  vector-effect: non-scaling-stroke;
  stroke-width: 1.6;
  stroke: var(--sim-dim);
  stroke-dasharray: 2 5;
  fill: none;
  opacity: 0.65;
}
.mesh path.applied {
  stroke: var(--sim-accent);
  stroke-width: 2.3;
  stroke-dasharray: none;
  opacity: 1;
}
.mesh path.skipped {
  stroke: var(--sim-warn);
  stroke-dasharray: 5 3;
  opacity: 1;
}
.mesh path.dim {
  opacity: 0.28;
}
.mesh path:hover {
  opacity: 1;
  stroke-width: 3;
}
.legend {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.legend::before {
  content: '';
  display: inline-block;
  width: 18px;
  border-top: 2px dotted var(--sim-dim);
}
.legend.applied::before {
  border-top: 2px solid var(--sim-accent);
}
.legend.skipped::before {
  border-top: 2px dashed var(--sim-warn);
}
.tier {
  border-radius: 5px;
  padding: 3px 9px;
  background: var(--b-paper);
  border: 1px solid var(--border);
}
.tier.accent {
  background: var(--sim-tint);
  border-color: var(--b-highlight);
}
.network .peer {
  white-space: normal;
  text-align: left;
  padding: 9px;
  background: var(--b-paper);
}
.network .sim-scroll {
  max-height: 270px;
}
@container build (max-width:940px) {
  .map-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .map-layout > div {
    display: contents;
  }
  .map-layout > div > .b-card {
    order: 2;
  }
}
</style>
