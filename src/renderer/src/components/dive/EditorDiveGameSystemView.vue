<template>
  <div ref="workbench" class="dive-game-system dive-view">
    <header class="workbench-header">
      <button
        type="button"
        class="back-btn"
        :title="t('common.back')"
        :aria-label="t('common.back')"
        @click="goBack"
      >
        <svg
          viewBox="0 0 18 18"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          aria-hidden="true"
        >
          <path d="M8 3 2 9l6 6M2 9h14" />
        </svg>
      </button>
      <input
        v-model="displayName"
        class="title-input"
        :aria-label="typeLabel"
        :placeholder="typeLabel"
        @change="persistTitle"
      />
      <select
        v-if="generatedList.length > 1"
        class="versions"
        :aria-label="ui.versions"
        :title="ui.versions"
        :value="selectedVersionId"
        :disabled="running || saving"
        @change="selectVersion(($event.target as HTMLSelectElement).value)"
      >
        <option v-for="(item, idx) in generatedList" :key="item.id || idx" :value="item.id">
          v{{ idx + 1 }} {{ item.title }}
        </option>
      </select>
      <div v-if="!starting && ready" class="doc-mode-tabs">
        <button
          v-for="(label, mode) in ui.modes"
          :key="mode"
          type="button"
          :aria-pressed="docViewMode === mode"
          @click="setMode(mode)"
        >
          {{ label }}
        </button>
      </div>
      <div class="header-actions">
        <button v-if="hasText && ready" type="button" @click="copyText(localText)">
          {{ ui.copy }}
        </button>
        <button
          v-if="!starting && ready"
          type="button"
          :aria-pressed="showInstructionDrawer"
          @click="showInstructionDrawer = !showInstructionDrawer"
        >
          {{ ui.settings }}
        </button>
        <button
          v-if="running && !starting && !showInstructionDrawer"
          type="button"
          class="danger"
          @click="toggleRun"
        >
          {{ ui.running }}
        </button>
        <button
          type="button"
          :aria-pressed="showRightCol"
          :aria-label="ui.toggle"
          :title="ui.toggle"
          @click="showRightCol = !showRightCol"
        >
          <svg
            viewBox="0 0 18 18"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            aria-hidden="true"
          >
            <rect x="2" y="3" width="14" height="12" rx="2" />
            <path d="M11 3v12" /></svg
          ><span>{{ ui.toolToggle }}</span>
        </button>
      </div>
    </header>
    <div v-if="statusBanner || runStatus === 'error'" class="status-banner" role="status">
      <span>{{ statusBanner || ui.runFailed }}</span>
      <button v-if="statusBanner" type="button" :aria-label="ui.close" @click="statusBanner = ''">
        ×
      </button>
    </div>

    <div class="workbench-body">
      <main class="col-center">
        <div v-if="!ready" class="load-state">
          <span>{{ loadFailed ? ui.failed : ui.loading }}</span>
          <button v-if="loadFailed" type="button" @click="loadDocument">{{ ui.retry }}</button>
        </div>
        <template v-else>
          <div v-if="starting || showInstructionDrawer" class="brief-panel" :class="{ starting }">
            <div class="brief-form">
              <div v-if="starting">
                <h2>{{ ui.start }}</h2>
                <p>{{ ui.startHint }}</p>
              </div>
              <div class="brief-row">
                <label class="archetype">
                  <span>{{ ui.archetype }}</span>
                  <select
                    :value="node.params.gameSystemArchetype || ''"
                    @change="
                      updateTargetNode({
                        gameSystemArchetype: ($event.target as HTMLSelectElement).value
                      })
                    "
                  >
                    <option value="">
                      {{ ui.auto }} · {{ isEn ? activeArchetype.labelEn : activeArchetype.labelZh }}
                    </option>
                    <option v-for="arch in GAME_SYSTEM_ARCHETYPES" :key="arch.id" :value="arch.id">
                      {{ isEn ? arch.labelEn : arch.labelZh }}
                    </option>
                  </select>
                </label>
                <div class="aspect">
                  <span>{{ ui.aspect }}</span>
                  <div class="doc-mode-tabs">
                    <button
                      v-for="asp in ['16:9', '9:16', '1:1'] as const"
                      :key="asp"
                      type="button"
                      :aria-pressed="targetAspect === asp"
                      @click="updateTargetNode({ gameSystemTargetAspect: asp })"
                    >
                      {{ asp }}
                    </button>
                  </div>
                </div>
              </div>

              <div class="card-header-row">
                <strong>{{ ui.brief }}</strong>
                <select class="presets" :aria-label="ui.preset" @change="applyPresetInstruction">
                  <option value="">{{ ui.preset }}</option>
                  <option v-for="preset in gameSystemPresets" :key="preset.id" :value="preset.id">
                    {{ t(preset.titleKey) }}
                  </option>
                </select>
              </div>
              <textarea
                v-model="localInstruction"
                class="instruction-textarea"
                :rows="starting ? 5 : 3"
                :aria-label="ui.brief"
                :placeholder="ui.briefPlaceholder"
                @change="persistInstruction"
              />
              <div v-if="upstreamNodes.length" class="linked-row">
                <span>{{ ui.linked }}</span>
                <span v-for="(src, i) in upstreamNodes" :key="src.id + i" class="metric-chip">{{
                  src.title || (src.typeId ? graphTypeLabel(src.typeId) : t('graph.defaultNode'))
                }}</span>
              </div>
              <div class="brief-actions">
                <button
                  v-if="starting"
                  type="button"
                  class="subtle"
                  :disabled="running"
                  @click="setMode('edit')"
                >
                  {{ ui.blank }}
                </button>
                <button
                  v-if="starting"
                  type="button"
                  :title="ui.templateHint"
                  :disabled="running"
                  @click="synthesizeStandardDocFromContext"
                >
                  {{ ui.template }}
                </button>
                <button
                  type="button"
                  :class="running ? 'danger' : 'primary'"
                  :title="running ? ui.running : ui.runHint"
                  :disabled="!running && (blocked || !realNode || saving)"
                  @click="runDocument"
                >
                  {{ running ? ui.running : ui.run }}
                </button>
              </div>
            </div>
          </div>
          <div v-show="!starting" class="editor-wrap" :class="`mode-${docViewMode}`">
            <div v-show="docViewMode !== 'preview'" class="editor-pane-source">
              <textarea
                ref="docTextareaRef"
                v-model="localText"
                class="gdd-textarea"
                :readonly="running"
                :aria-label="ui.modes.edit"
                :placeholder="ui.editor"
                @input="onDocInput"
                @blur="persistDocText"
                @keydown.ctrl.s.prevent.stop="persistDocText"
                @keydown.meta.s.prevent.stop="persistDocText"
              />
            </div>
            <div
              v-show="docViewMode !== 'edit'"
              ref="mdPreviewScrollRef"
              class="editor-pane-markdown"
            >
              <p v-if="!hasText">{{ ui.empty }}</p>
              <article v-else class="gdd-md-article">
                <template v-for="(block, bIdx) in parsedMdBlocks" :key="bIdx">
                  <component
                    :is="`h${block.level}`"
                    v-if="block.type === 'heading'"
                    :data-start="block.start"
                    class="gdd-md-heading"
                    :class="`gdd-md-h${block.level}`"
                  >
                    <span class="heading-main-text">{{ block.text }}</span>
                    <span v-if="block.badges.length" class="heading-badges">
                      <span
                        v-for="(bdg, bdgIdx) in block.badges"
                        :key="bdgIdx"
                        class="md-inline-badge"
                        :class="`bdg-${bdg.kind}`"
                        >{{ bdg.text }}</span
                      >
                    </span>
                    <button
                      type="button"
                      class="heading-edit-btn"
                      :title="ui.editHeading"
                      @click="focusSource(block.start, block.rawHeading.length)"
                    >
                      {{ ui.modes.edit }}
                    </button>
                  </component>

                  <!-- Table Block -->
                  <div v-else-if="block.type === 'table'" class="gdd-md-table-wrap">
                    <table class="gdd-md-table">
                      <thead>
                        <tr>
                          <th v-for="(hdr, hIdx) in block.headers" :key="hIdx">
                            <template v-for="(sp, sIdx) in hdr" :key="sIdx">
                              <strong v-if="sp.kind === 'bold'">{{ sp.text }}</strong>
                              <code v-else-if="sp.kind === 'code'" class="md-inline-code">{{
                                sp.text
                              }}</code>
                              <span
                                v-else-if="sp.kind === 'priority'"
                                class="md-priority-pill"
                                :class="`prio-${sp.text.toLowerCase()}`"
                                >{{ sp.text }}</span
                              >
                              <span v-else>{{ sp.text }}</span>
                            </template>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="(row, rIdx) in block.rows" :key="rIdx">
                          <td v-for="(cell, cIdx) in row" :key="cIdx">
                            <template v-for="(sp, sIdx) in cell" :key="sIdx">
                              <strong v-if="sp.kind === 'bold'">{{ sp.text }}</strong>
                              <code v-else-if="sp.kind === 'code'" class="md-inline-code">{{
                                sp.text
                              }}</code>
                              <span
                                v-else-if="sp.kind === 'priority'"
                                class="md-priority-pill"
                                :class="`prio-${sp.text.toLowerCase()}`"
                                >{{ sp.text }}</span
                              >
                              <span v-else>{{ sp.text }}</span>
                            </template>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <!-- Code / ASCII Wireframe Block -->
                  <div
                    v-else-if="block.type === 'code'"
                    class="gdd-md-code-card"
                    :class="{ 'is-wireframe': block.isWireframe }"
                  >
                    <div class="code-card-bar">
                      <span class="code-lang-tag">
                        {{ block.isWireframe ? 'ASCII UI Wireframe' : block.lang || 'code' }}
                      </span>
                      <button type="button" class="code-copy-btn" @click="copyText(block.code)">
                        {{ ui.copyCode }}
                      </button>
                    </div>
                    <pre class="gdd-md-pre"><code>{{ block.code }}</code></pre>
                  </div>

                  <!-- Blockquote -->
                  <blockquote v-else-if="block.type === 'blockquote'" class="gdd-md-quote">
                    <p v-for="(lineSpans, lIdx) in block.lines" :key="lIdx">
                      <template v-for="(sp, sIdx) in lineSpans" :key="sIdx">
                        <strong v-if="sp.kind === 'bold'">{{ sp.text }}</strong>
                        <code v-else-if="sp.kind === 'code'" class="md-inline-code">{{
                          sp.text
                        }}</code>
                        <span
                          v-else-if="sp.kind === 'priority'"
                          class="md-priority-pill"
                          :class="`prio-${sp.text.toLowerCase()}`"
                          >{{ sp.text }}</span
                        >
                        <span v-else>{{ sp.text }}</span>
                      </template>
                    </p>
                  </blockquote>

                  <!-- List Block -->
                  <component
                    :is="block.ordered ? 'ol' : 'ul'"
                    v-else-if="block.type === 'list'"
                    class="gdd-md-list"
                    :class="{ 'is-ordered': block.ordered }"
                  >
                    <li
                      v-for="(item, iIdx) in block.items"
                      :key="iIdx"
                      class="gdd-md-list-item"
                      :style="item.indent > 0 ? { marginLeft: `${item.indent * 16}px` } : undefined"
                    >
                      <template v-for="(sp, sIdx) in item.spans" :key="sIdx">
                        <strong v-if="sp.kind === 'bold'" class="md-strong">{{ sp.text }}</strong>
                        <code v-else-if="sp.kind === 'code'" class="md-inline-code">{{
                          sp.text
                        }}</code>
                        <span
                          v-else-if="sp.kind === 'priority'"
                          class="md-priority-pill"
                          :class="`prio-${sp.text.toLowerCase()}`"
                          >{{ sp.text }}</span
                        >
                        <span v-else>{{ sp.text }}</span>
                      </template>
                    </li>
                  </component>

                  <!-- Horizontal Rule -->
                  <hr v-else-if="block.type === 'hr'" class="gdd-md-hr" />

                  <!-- Paragraph -->
                  <p v-else-if="block.type === 'paragraph'" class="gdd-md-p">
                    <template v-for="(sp, sIdx) in block.spans" :key="sIdx">
                      <strong v-if="sp.kind === 'bold'" class="md-strong">{{ sp.text }}</strong>
                      <code v-else-if="sp.kind === 'code'" class="md-inline-code">{{
                        sp.text
                      }}</code>
                      <span
                        v-else-if="sp.kind === 'priority'"
                        class="md-priority-pill"
                        :class="`prio-${sp.text.toLowerCase()}`"
                        >{{ sp.text }}</span
                      >
                      <span v-else>{{ sp.text }}</span>
                    </template>
                  </p>
                </template>
              </article>
            </div>
          </div>
        </template>
        <footer v-if="!starting && ready" class="editor-footer">
          <span>{{ ui.count(localText.length) }}</span>
          <span v-if="saving || dirtyText || saved" role="status">{{
            saving ? ui.saving : dirtyText ? ui.dirty : ui.saved
          }}</span>
        </footer>
      </main>
      <button
        v-if="showRightCol"
        type="button"
        class="backdrop"
        :aria-label="ui.close"
        @click="showRightCol = false"
      />
      <aside v-if="showRightCol" class="col-right">
        <div class="right-tabs">
          <button
            v-for="(label, tab) in ui.tools"
            :key="tab"
            type="button"
            :aria-pressed="rightTab === tab"
            @click="selectRightTab(tab)"
          >
            {{ label }}
          </button>
        </div>
        <div v-if="ready" ref="rightScrollRef" class="right-panel-scroll">
          <template v-if="rightTab === 'outline'">
            <div class="card-header-row">
              <strong>{{ ui.outline }}</strong>
              <span class="count"
                >{{ sectionOrder.length - missingSections.length }} /
                {{ sectionOrder.length }}</span
              >
            </div>
            <div class="progress" aria-hidden="true">
              <div
                :style="{
                  width:
                    ((sectionOrder.length - missingSections.length) / sectionOrder.length) * 100 +
                    '%'
                }"
              />
            </div>
            <nav v-if="outline.length" :aria-label="ui.outline">
              <button
                v-for="item in outline"
                :key="item.start"
                type="button"
                :title="item.text"
                class="nav-row"
                :class="{ nested: item.level > 1 }"
                :style="{ paddingLeft: (item.level - 1) * 13 + 8 + 'px' }"
                @click="goToHeading(item)"
              >
                <span>{{ item.text }}</span>
              </button>
            </nav>
            <template v-if="missingSections.length">
              <strong class="sub-label">{{ ui.missing }}</strong>
              <button
                v-for="key in missingSections"
                :key="key"
                class="section-add"
                type="button"
                :disabled="running"
                @click="insertSection(key)"
              >
                <span>{{ ui.sections[key][0] }}</span>
                <small>{{ ui.sections[key][1] }}</small>
              </button>
            </template>
          </template>

          <template v-else-if="rightTab === 'uiPreview'">
            <div class="card-header-row">
              <strong>{{ ui.screens(docAudit.uiScreens.length) }}</strong>
              <button
                type="button"
                class="mini-action-btn"
                :disabled="!hasText || running"
                @click="pushAndOpenUiSplitNode"
              >
                {{ ui.push }}
              </button>
            </div>
            <p v-if="!docAudit.uiScreens.length" class="card-desc">{{ ui.noScreens }}</p>
            <div v-for="scr in docAudit.uiScreens" :key="scr.id" class="panel-card">
              <strong>{{ scr.title }}</strong>
              <div class="screen-badges">
                <span>{{ scr.screenKind }}</span>
                <span>{{ scr.aspectRatio }}</span>
                <span :class="scr.hasPsdSpec && scr.hasWireframe ? 'ok' : 'warning'">{{
                  scr.hasPsdSpec && scr.hasWireframe ? ui.screenReady : ui.screenMissing
                }}</span>
              </div>
              <pre v-if="scr.wireframeSnippet" class="wireframe-box">{{
                scr.wireframeSnippet
              }}</pre>
              <p v-else class="card-desc">{{ scr.promptSummary }}</p>
            </div>
            <strong class="sub-label">{{ ui.insertScreen }} · {{ targetAspect }}</strong>
            <div class="quick-screen-chips">
              <button
                v-for="scr in activeArchetype.defaultScreens"
                :key="scr.id"
                type="button"
                :disabled="running || includedScreenIds.has(scr.id)"
                @click="insertScreens([scr])"
              >
                {{ includedScreenIds.has(scr.id) ? '✓' : '+' }}
                {{ isEn ? scr.titleEn : scr.titleZh }}
              </button>
            </div>
            <button
              v-if="!docAudit.uiScreens.length"
              type="button"
              :disabled="running"
              @click="insertScreens(activeArchetype.defaultScreens)"
            >
              {{ ui.appendAll }}
            </button>
          </template>

          <template v-else-if="rightTab === 'features'">
            <strong>{{ isEn ? activeArchetype.labelEn : activeArchetype.labelZh }}</strong>
            <div v-for="feat in activeArchetype.defaultFeatures" :key="feat.id" class="panel-card">
              <div class="card-header-row">
                <strong>{{ isEn ? feat.nameEn : feat.nameZh }}</strong>
                <span class="md-priority-pill" :class="`prio-${feat.priority.toLowerCase()}`">{{
                  feat.priority
                }}</span>
              </div>
              <p class="card-desc">{{ feat.ruleSummaryZh || feat.rulesZh }}</p>
              <div v-if="feat.economyBoundMetrics?.length" class="linked-row">
                <span v-for="m in feat.economyBoundMetrics" :key="m" class="metric-chip">{{
                  m
                }}</span>
              </div>
              <p class="card-desc">{{ feat.edgeCasesZh }}</p>
              <button
                type="button"
                class="mini-action-btn"
                :disabled="running || includedFeatureIds.has(feat.id)"
                @click="insertFeatureModuleBlock(feat)"
              >
                {{ includedFeatureIds.has(feat.id) ? ui.inserted : ui.insertFeature }}
              </button>
            </div>
          </template>

          <template v-else>
            <div class="card-header-row">
              <strong>{{ ui.review }}</strong>
              <span class="count">{{ docAudit.overallScore }} / 100</span>
            </div>
            <p class="card-desc">{{ ui.reviewHint }}</p>
            <div>
              <button
                v-for="(check, idx) in qaCheckItems"
                :key="idx"
                type="button"
                class="check-item"
                @click="openCheck(check.target)"
              >
                <span :class="check.ok ? 'ok' : 'warning'">{{ check.ok ? '✓' : '○' }}</span>
                <span>{{ ui.checks[idx] }}</span
                ><span aria-hidden="true">›</span>
              </button>
            </div>
            <div v-if="pendingLines.length">
              <strong class="sub-label">{{ ui.pending }} · {{ pendingLines.length }}</strong>
              <button
                v-for="line in pendingLines"
                :key="line.start"
                type="button"
                class="nav-row"
                :title="line.label"
                @click="focusSource(line.start, line.label.length)"
              >
                <span>{{ line.label.replace(/^[-| ]+|[*`]/g, '') }}</span>
              </button>
            </div>
            <div v-if="beforeFix !== null">
              <p class="card-desc">{{ qaLastFixSummary }}</p>
              <button type="button" :disabled="running" @click="undoFix">{{ ui.undo }}</button>
            </div>
            <template v-if="docAudit.overallScore < 100">
              <button
                type="button"
                class="mini-action-btn"
                :disabled="running"
                @click="autoFixMissingGddSections"
              >
                {{ ui.fix }}
              </button>
              <p
                v-for="(w, idx) in isEn ? docAudit.warningsEn : docAudit.warningsZh"
                :key="idx"
                class="card-desc"
              >
                {{ w }}
              </p>
            </template>
          </template>
        </div>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, nextTick, reactive, ref, watch } from 'vue'
import {
  auditGameSystemDocument,
  autoCompleteGameSystemDocument,
  buildDomainNumericalSuiteFromContext,
  buildStandardUiScreenMarkdownBlock,
  createMxFromTemplate,
  createMxWorkbenchPreset,
  exportDomainNumericalSuiteMarkdown,
  extractNovelIpContextForGameSystem,
  findGddSectionSpan,
  inferGameSystemArchetypeFromContext,
  isGameSystemArchetypeId,
  isNonCombatDomainContext,
  GAME_SYSTEM_ARCHETYPES,
  parseMxDocumentJson,
  resolveGameSystemArchetype,
  serializeMxNumericContextForDownstream,
  synthesizeGameSystemDocOffline,
  unwrapEconomyBundleForGameSystem,
  type GameSystemFeatureModuleSpec,
  type GameSystemUiScreenSpec,
  type GddSectionKey,
  type MxNumericalWorkbench,
  type MxTemplateId,
  type MxWorkbenchPresetId
} from '@shared/gameAssets'
import { listInstructionPresets } from '@shared/graph/instructionPresets'
import type { GraphNode } from '@shared/graph'
import { defaultGameSystemUserPrompt } from '@shared/graph/userPromptSchemes'
import { useGraphNodeRun } from '../../composables/useGraphNodeRun'
import { gameSystemEditorEn, gameSystemEditorZh } from '../../i18n/locales/gameSystemEditor'
import { sectionOrder, appendDesignBlock, pendingDesignLines } from './gameSystemDraft'
import { editorDiveKey } from '../../features/graph/model/editorDive'
import { graphEditorHosts } from '../../features/graph/model/graphEditorHosts'
import { saveGraphRunTextForNode } from '../../features/graph/saveGraphRunTextForNode'
import { readGraphRunText } from '../../features/graph/readGraphRunText'
import { useEditorDiveFrameFlush } from '../../composables/useEditorDiveFrameFlush'
import { useStudioI18n } from '../../composables/useStudioI18n'
import { useWorkspaceStore } from '../../stores/workspace'

const props = defineProps<{
  frameKey: string
  hostId: string
  nodeId: string
}>()

const { t, locale, graphTypeLabel } = useStudioI18n()
const isEn = computed(() =>
  String(locale.value || '')
    .toLowerCase()
    .startsWith('en')
)
const editorDive = inject(editorDiveKey, null)
const workspace = useWorkspaceStore()

const gameSystemPresets = listInstructionPresets('gameSystem')

const ui = computed(() => (isEn.value ? gameSystemEditorEn : gameSystemEditorZh))
type RightTab = keyof typeof gameSystemEditorZh.tools
type DocMode = keyof typeof gameSystemEditorZh.modes
const rightTab = ref<RightTab>('outline')
const docViewMode = ref<DocMode>('preview')
const showRightCol = ref(false)
const showInstructionDrawer = ref(false)
const statusBanner = ref('')
const workbench = ref<HTMLElement | null>(null)
const docTextareaRef = ref<HTMLTextAreaElement | null>(null)
const mdPreviewScrollRef = ref<HTMLElement | null>(null)
const rightScrollRef = ref<HTMLElement | null>(null)

function selectRightTab(tab: RightTab): void {
  rightTab.value = tab
  showRightCol.value = true
  if (rightScrollRef.value) rightScrollRef.value.scrollTop = 0
}

function setMode(mode: DocMode): void {
  docViewMode.value = mode
  showInstructionDrawer.value = false
  if (mode === 'edit') void nextTick(() => docTextareaRef.value?.focus())
}

const displayName = ref('')
const localInstruction = ref('')
const localText = ref('')
const dirtyText = ref(false)

const fallbackNode = reactive<GraphNode>({
  id: props.nodeId || 'game-system-fallback',
  typeId: 'asset.gameSystem',
  category: 'asset',
  assetType: 'gameSystem',
  title: '策划案生成', // cjk-ok
  position: { x: 240, y: 160 },
  params: {}
})

const resolvedLookup = computed<{ hostId: string; node: GraphNode | null }>(() => {
  void graphEditorHosts.revision.value
  const primary = graphEditorHosts.getNode(props.hostId, props.nodeId)
  if (primary) return { hostId: props.hostId, node: primary }

  for (const entry of graphEditorHosts.listLiveEntries()) {
    const matchById = entry.document.nodes.find((n) => n.id === props.nodeId)
    if (matchById) return { hostId: entry.hostId, node: matchById }
  }
  return { hostId: props.hostId, node: null }
})

const resolvedHostId = computed(() => resolvedLookup.value.hostId || props.hostId)
const realNode = computed(() => resolvedLookup.value.node)
const node = computed<GraphNode>(() => realNode.value ?? fallbackNode)
const activeNodeId = computed(() => realNode.value?.id || props.nodeId || fallbackNode.id)

const graphDoc = computed(() => {
  void graphEditorHosts.revision.value
  return graphEditorHosts.getDocument(resolvedHostId.value)
})

const typeLabel = computed(() =>
  node.value?.typeId ? graphTypeLabel(node.value.typeId) : t('graph.defaultNode')
)

const { toggleRun, runStatus, blocked } = useGraphNodeRun(realNode, resolvedHostId)
const running = computed(() => runStatus.value === 'pending' || runStatus.value === 'running')
const hasText = computed(() => Boolean(localText.value.trim()))
const loading = ref(false)
const loadFailed = ref(false)
const ready = computed(() => !loading.value && !loadFailed.value)
const starting = computed(() => !hasText.value && docViewMode.value === 'preview' && ready.value)
const saving = ref(false)
const saved = ref(false)

// Find upstream game.economy and asset.novel nodes
const upstreamNodes = computed<GraphNode[]>(() => {
  void graphEditorHosts.revision.value
  const cur = realNode.value
  const hid = resolvedHostId.value
  if (!hid || !cur) return []
  const incoming = graphEditorHosts.listIncomingEdges(hid, cur.id)
  const list: GraphNode[] = []
  for (const edge of incoming) {
    const src = graphEditorHosts.getNode(hid, edge.sourceNodeId)
    if (src) list.push(src)
  }
  return list
})

const upstreamEconomyNode = computed<GraphNode | null>(() => {
  return upstreamNodes.value.find((n) => n.typeId === 'game.economy') ?? null
})

const upstreamNumericalNode = computed<GraphNode | null>(() => {
  return upstreamNodes.value.find((n) => n.typeId === 'game.numerical') ?? null
})

const upstreamNovelNode = computed<GraphNode | null>(() => {
  return (
    upstreamNodes.value.find((n) => n.typeId === 'asset.novel' || n.typeId === 'novel.outline') ??
    null
  )
})

function extractNodePrimaryText(n: GraphNode | null): string {
  if (!n) return ''
  const genList = n.params?.generatedTexts ?? []
  if (genList.length > 1) {
    const joined = genList
      .map((it) => {
        const body = (it.text ?? '').trim()
        if (!body) return ''
        const title = (it.title ?? '').trim()
        return title && !body.startsWith('#') && !body.startsWith(title)
          ? `## ${title}\n${body}`
          : body
      })
      .filter(Boolean)
      .join('\n\n')
    if (joined) return joined
  }
  const selId = n.params?.selectedTextId
  const selItem = genList.find((it) => it.id === selId) ?? genList[genList.length - 1]
  if (selItem?.text?.trim()) return selItem.text.trim()
  if (n.params?.text?.trim()) return n.params.text.trim()
  return ''
}

const upstreamEconomyRawText = computed(() => {
  const econ = upstreamEconomyNode.value
  const numNode = upstreamNumericalNode.value
  if (!econ && !numNode) return ''

  let wb: MxNumericalWorkbench | null = null
  if (numNode) {
    const rawJson = numNode.params?.gameNumericalWorkbenchJson
    if (typeof rawJson === 'string' && rawJson.trim()) {
      try {
        const parsed = JSON.parse(rawJson) as MxNumericalWorkbench
        if (parsed && typeof parsed === 'object' && parsed.multiplier && parsed.combatKernel) {
          wb = parsed
        }
      } catch {
        wb = null
      }
    }
    if (wb?.domainTables?.enabled && wb.domainTables.tables.length > 0 && !econ) {
      return exportDomainNumericalSuiteMarkdown(wb.domainTables)
    }
    const domainProbe = `${numNode.title ?? ''} ${displayName.value} ${localText.value.slice(0, 600)}`
    if (!econ && !upstreamNovelNode.value && isNonCombatDomainContext(domainProbe)) {
      const suite =
        wb?.domainTables && wb.domainTables.tables.length > 0
          ? wb.domainTables
          : buildDomainNumericalSuiteFromContext({
              title: numNode.title || displayName.value,
              prompt: String(
                numNode.params?.generateInstruction ??
                  realNode.value?.params?.generateInstruction ??
                  ''
              ),
              gddText: localText.value
            })
      return exportDomainNumericalSuiteMarkdown(suite)
    }
  }

  const hasNovel = Boolean(upstreamNovelNode.value)
  const tplRaw = String(
    econ?.params?.gameEconomyPreset ?? (hasNovel ? 'short_drama_reversal_loop' : 'roguelike_run')
  )
  const mxDoc = econ
    ? parseMxDocumentJson(econ.params?.gameEconomyDiagramJson, tplRaw as MxTemplateId, econ.title)
    : createMxFromTemplate(hasNovel ? 'short_drama_reversal_loop' : 'roguelike_run', numNode?.title)
  if (numNode) {
    const presetRaw = String(
      numNode.params?.gameNumericalPreset ??
        (hasNovel ? 'short_drama_progression' : 'slay_the_spire_dbg')
    )
    mxDoc.workbench = wb ?? createMxWorkbenchPreset(presetRaw as MxWorkbenchPresetId)
  }
  return serializeMxNumericContextForDownstream(mxDoc)
})

const unwrappedEconomySpecPreview = computed(() => {
  const raw = upstreamEconomyRawText.value
  if (!raw) return ''
  return unwrapEconomyBundleForGameSystem(raw)
})

async function loadTextByRelativePath(rawRel?: string): Promise<string | null> {
  return rawRel ? (await readGraphRunText(rawRel)) || null : null
}

const resolvedUpstreamNovelText = ref('')
watch(
  () =>
    [
      upstreamNovelNode.value?.id,
      upstreamNovelNode.value?.params?.text,
      upstreamNovelNode.value?.params?.previewRelativePath,
      upstreamNovelNode.value?.params?.selectedTextId
    ] as const,
  async () => {
    const n = upstreamNovelNode.value
    if (!n) {
      resolvedUpstreamNovelText.value = ''
      return
    }
    const inline = extractNodePrimaryText(n)
    if (inline) {
      resolvedUpstreamNovelText.value = inline
      return
    }
    const previewRel = n.params?.previewRelativePath?.trim()
    if (previewRel) {
      const loaded = await loadTextByRelativePath(previewRel)
      if (loaded?.trim()) {
        resolvedUpstreamNovelText.value = loaded.trim()
        return
      }
    }
    const genList = n.params?.generatedTexts ?? []
    if (genList.length > 0) {
      const parts = await Promise.all(
        genList.map(async (it) => {
          const body = (
            it.text?.trim() ||
            (await loadTextByRelativePath(it.relativePath)) ||
            ''
          ).trim()
          if (!body) return ''
          const title = (it.title ?? '').trim()
          return title && !body.startsWith('#') && !body.startsWith(title)
            ? `## ${title}\n${body}`
            : body
        })
      )
      const joined = parts.filter(Boolean).join('\n\n')
      if (joined) {
        resolvedUpstreamNovelText.value = joined
        return
      }
    }
    resolvedUpstreamNovelText.value = ''
  },
  { immediate: true }
)

const upstreamNovelRawText = computed(
  () => extractNodePrimaryText(upstreamNovelNode.value) || resolvedUpstreamNovelText.value
)

const extractedNovelIpPreview = computed(() => {
  const n = upstreamNovelNode.value
  if (!n) return ''
  return extractNovelIpContextForGameSystem({
    novelText: upstreamNovelRawText.value,
    novelGenreId: n.params?.novelGenre,
    worldBible: n.params?.novelWorldBible,
    stateLedger: n.params?.novelStateLedger,
    characterRosterJson: n.params?.novelCharacterRosterJson,
    foreshadowingJson: n.params?.novelForeshadowingJson
  })
})

const activeArchetype = computed(() => {
  const explicit = node.value?.params?.gameSystemArchetype
  if (isGameSystemArchetypeId(explicit)) {
    return resolveGameSystemArchetype(explicit)
  }
  const inferred = inferGameSystemArchetypeFromContext({
    prompt: `${localInstruction.value} ${localText.value}`,
    novelGenre: upstreamNovelNode.value?.params?.novelGenre,
    economyPreset: upstreamEconomyNode.value?.params?.gameEconomyPreset,
    workbenchPreset: upstreamNumericalNode.value?.params?.gameNumericalPreset
  })
  return resolveGameSystemArchetype(inferred)
})

const targetAspect = computed<'16:9' | '9:16' | '1:1'>(() => {
  const raw = node.value?.params?.gameSystemTargetAspect
  if (raw === '9:16' || raw === '16:9' || raw === '1:1') return raw
  return activeArchetype.value.defaultScreens[0]?.aspectRatio ?? '16:9'
})

const generatedList = computed(() => node.value?.params?.generatedTexts ?? [])
const selectedVersionId = computed(() => {
  const list = generatedList.value
  const sel = node.value?.params?.selectedTextId
  if (sel && list.some((i) => i.id === sel)) return sel
  return list[list.length - 1]?.id ?? ''
})

const docAudit = computed(() => auditGameSystemDocument(localText.value))

const missingSections = computed(() =>
  sectionOrder.filter((key) => !docAudit.value.sectionChecks[key])
)
const pendingLines = computed(() => pendingDesignLines(localText.value))
const beforeFix = ref<string | null>(null)
const qaLastFixSummary = ref('')
type CheckTarget = 'outline' | 'features' | 'dataConfig' | 'uiLayout'
const qaCheckItems = computed<{ target: CheckTarget; ok: boolean }[]>(() => {
  const a = docAudit.value
  return [
    { target: 'outline', ok: !missingSections.value.length },
    { target: 'features', ok: a.hasPriorityTags },
    { target: 'features', ok: a.hasEdgeCaseHandling },
    { target: 'dataConfig', ok: a.hasNumericalFormulaBinding },
    { target: 'uiLayout', ok: a.uiScreens.length >= 2 },
    {
      target: 'uiLayout',
      ok: a.uiScreens.length > 0 && a.uiScreens.every((s) => s.hasWireframe && s.hasPsdSpec)
    }
  ]
})

function openCheck(target: CheckTarget): void {
  if (target === 'outline') return selectRightTab('outline')
  const span = findGddSectionSpan(localText.value, target)
  if (span) return focusSource(span.start, span.rawLine.length)
  selectRightTab(
    target === 'uiLayout' ? 'uiPreview' : target === 'features' ? 'features' : 'outline'
  )
}

const selectedItem = computed(
  () =>
    generatedList.value.find((i) => i.id === selectedVersionId.value) ?? generatedList.value.at(-1)
)
const versionText = computed(() => selectedItem.value?.text || node.value.params.text || '')
const versionPath = computed(
  () =>
    selectedItem.value?.relativePath?.trim() || node.value.params.previewRelativePath?.trim() || ''
)

let loadRequest = 0
async function loadDocument(): Promise<void> {
  const request = ++loadRequest
  loadFailed.value = false
  loading.value = false
  beforeFix.value = null
  saved.value = false
  localText.value =
    versionText.value.trim() === '…' ? '' : versionText.value.replace(/\r\n?/g, '\n')
  if (!localText.value.trim() && versionPath.value) {
    loading.value = true
    const body = await loadTextByRelativePath(versionPath.value)
    if (request !== loadRequest) return
    loading.value = false
    loadFailed.value = body === null
    localText.value = (body ?? '').replace(/\r\n?/g, '\n')
  }
}

watch(
  () => node.value.title,
  (title) => {
    displayName.value = title?.trim() || ''
  },
  { immediate: true }
)

watch(
  () => node.value.params.generateInstruction,
  (instruction) => {
    const raw = instruction?.trim() ?? ''
    localInstruction.value = [
      defaultGameSystemUserPrompt('zh-CN'),
      defaultGameSystemUserPrompt('en-US')
    ].includes(raw)
      ? ''
      : raw
  },
  { immediate: true }
)

watch(
  [resolvedHostId, activeNodeId, selectedVersionId, versionText, versionPath],
  () => {
    if (!dirtyText.value && !saving.value) void loadDocument()
  },
  { immediate: true }
)

function updateTargetNode(paramsPatch: Partial<GraphNode['params']>, nextTitle?: string): void {
  if (realNode.value) {
    graphEditorHosts.updateNode(resolvedHostId.value, realNode.value.id, paramsPatch, nextTitle)
    return
  }
  if (nextTitle !== undefined) fallbackNode.title = nextTitle
  fallbackNode.params = { ...fallbackNode.params, ...paramsPatch }
}

function persistTitle(): void {
  const cur = node.value
  if (!cur) return
  updateTargetNode({}, displayName.value.trim() || typeLabel.value)
}

function persistInstruction(): void {
  updateTargetNode({
    generateInstruction: localInstruction.value
  })
}

function onDocInput(): void {
  dirtyText.value = true
  beforeFix.value = null
  saved.value = false
  statusBanner.value = ''
}

// Keep writes in order. A blur, version change and frame flush may all request the same save.
let pendingSave: Promise<void> | null = null
async function persistDocText(): Promise<void> {
  while (pendingSave) await pendingSave
  if (!dirtyText.value || !ready.value) return
  const cur = node.value
  const nextText = localText.value
  const selId = selectedVersionId.value
  const hostId = resolvedHostId.value
  dirtyText.value = false
  saving.value = true
  pendingSave = (async () => {
    let path = ''
    try {
      if (nextText.trim()) {
        path = await saveGraphRunTextForNode({
          node: cur,
          content: nextText,
          key: selId || 'game-system-doc'
        })
      }
    } catch {
      // Keep an inline copy if the file write failed.
      path = ''
    }
    if (
      hostId !== resolvedHostId.value ||
      cur.id !== activeNodeId.value ||
      selId !== selectedVersionId.value
    )
      return
    const text = path ? '' : nextText
    const list = generatedList.value.map((item) =>
      item === selectedItem.value ? { ...item, text, relativePath: path } : item
    )
    updateTargetNode({
      text,
      previewRelativePath: path,
      ...(list.length ? { generatedTexts: list } : {})
    })
    saved.value = Boolean(path)
    if (!path && nextText.trim()) statusBanner.value = ui.value.inline
    await nextTick()
  })().finally(() => {
    saving.value = false
    pendingSave = null
  })
  await pendingSave
}

useEditorDiveFrameFlush(() => props.frameKey, persistDocText)

function applyPresetInstruction(event: Event): void {
  const el = event.target as HTMLSelectElement
  const preset = gameSystemPresets.find((item) => item.id === el.value)
  if (!preset) return
  el.value = ''
  localInstruction.value = preset.body
  persistInstruction()
}

async function selectVersion(id: string): Promise<void> {
  await persistDocText()
  const item = generatedList.value.find((i) => i.id === id)
  if (!item || !id) return
  statusBanner.value = ''
  updateTargetNode({
    selectedTextId: id,
    text: item.text,
    previewRelativePath: item.relativePath ?? ''
  })
}

async function runDocument(): Promise<void> {
  if (running.value) return toggleRun()
  if (blocked.value) return
  await persistDocText()
  if (running.value || blocked.value) return
  statusBanner.value = ''
  showInstructionDrawer.value = false
  toggleRun()
}

function draftOptions() {
  return {
    archetypeId: activeArchetype.value.id,
    customInstruction: localInstruction.value,
    economyText: unwrappedEconomySpecPreview.value,
    novelText: extractedNovelIpPreview.value,
    targetAspect: targetAspect.value
  }
}

function changeDocument(text: string): void {
  onDocInput()
  localText.value = text
  void persistDocText()
}

function synthesizeStandardDocFromContext(): void {
  if (hasText.value || running.value) return
  changeDocument(synthesizeGameSystemDocOffline(draftOptions()))
}

async function goBack(): Promise<void> {
  await persistDocText()
  const rootKey = editorDive?.rootKey ?? workspace.activeDiveRootKey
  const frames = editorDive?.frames ?? (rootKey ? workspace.diveStack(rootKey) : [])
  if (frames.at(-1)?.key !== props.frameKey) return
  const parentIndex = frames.length - 2
  if (editorDive) await editorDive.popTo(parentIndex)
  else if (rootKey) workspace.divePopTo(rootKey, parentIndex)
}

async function switchToPeerNodeDive(
  meta: {
    viewId: 'game.workbench' | 'novel.workbench' | 'ui.split' | 'node.layerSplit'
    hostId: string
    nodeId: string
  },
  title: string
): Promise<void> {
  const rootKey = workspace.activeDiveRootKey
  await goBack()
  workspace.selectGraphNode(meta.nodeId, meta.hostId)
  if (editorDive) {
    await editorDive.diveView(meta, title)
    return
  }
  if (rootKey) {
    workspace.diveIntoView(rootKey, meta, title)
  }
}

async function pushAndOpenUiSplitNode(): Promise<void> {
  if (!hasText.value || running.value) return
  await persistDocText()
  const hid = resolvedHostId.value
  const g = graphDoc.value
  const cur = realNode.value
  if (!g || !cur || !hid) return
  const outgoingTargetIds = new Set(g.edges.filter((e) => e.source === cur.id).map((e) => e.target))
  const linked = g.nodes.find((n) => n.typeId === 'ui.split' && outgoingTargetIds.has(n.id))
  const targetId =
    linked?.id ??
    graphEditorHosts.addNode(hid, {
      typeId: 'ui.split',
      title: isEn.value ? 'UI Screen Split' : 'UI 界面拆分', // cjk-ok
      position: { x: (cur.position?.x ?? 400) + 380, y: cur.position?.y ?? 200 },
      linkFrom: [{ nodeId: cur.id, portId: 'out', targetPort: 'in' }]
    })
  if (!targetId) {
    statusBanner.value = ui.value.pushFailed
    return
  }
  await switchToPeerNodeDive(
    { viewId: 'ui.split', hostId: hid, nodeId: targetId },
    graphEditorHosts.getNode(hid, targetId)?.title || 'UI Split'
  )
}

interface GddInlineSpan {
  kind: 'text' | 'bold' | 'code' | 'priority'
  text: string
}

interface GddHeadingBadge {
  kind: 'priority' | 'screen' | 'aspect'
  text: string
}

type GddMdBlock =
  | {
      type: 'heading'
      level: 1 | 2 | 3 | 4
      text: string
      rawHeading: string
      start: number
      badges: GddHeadingBadge[]
    }
  | {
      type: 'table'
      headers: GddInlineSpan[][]
      rows: GddInlineSpan[][][]
    }
  | {
      type: 'code'
      lang: string
      code: string
      isWireframe: boolean
    }
  | {
      type: 'blockquote'
      lines: GddInlineSpan[][]
    }
  | {
      type: 'list'
      ordered: boolean
      items: { indent: number; spans: GddInlineSpan[] }[]
    }
  | {
      type: 'hr'
    }
  | {
      type: 'paragraph'
      spans: GddInlineSpan[]
    }

function parseGddInlineSpans(raw: string): GddInlineSpan[] {
  if (!raw) return []
  const spans: GddInlineSpan[] = []
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\bP[012]\b)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = tokenRegex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      spans.push({ kind: 'text', text: raw.slice(lastIndex, match.index) })
    }
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      spans.push({ kind: 'bold', text: token.slice(2, -2) })
    } else if (token.startsWith('`') && token.endsWith('`')) {
      const inner = token.slice(1, -1)
      if (/^P[012]$/.test(inner)) {
        spans.push({ kind: 'priority', text: inner })
      } else {
        spans.push({ kind: 'code', text: inner })
      }
    } else if (/^P[012]$/.test(token)) {
      spans.push({ kind: 'priority', text: token })
    } else {
      spans.push({ kind: 'text', text: token })
    }
    lastIndex = tokenRegex.lastIndex
  }
  if (lastIndex < raw.length) {
    spans.push({ kind: 'text', text: raw.slice(lastIndex) })
  }
  return spans
}

function extractHeadingBadges(headingText: string): GddHeadingBadge[] {
  const badges: GddHeadingBadge[] = []
  const prioMatch = /\b(P0|P1|P2)\b/.exec(headingText)
  if (prioMatch?.[1]) {
    badges.push({ kind: 'priority', text: prioMatch[1] })
  }
  const kindMatch = /\b(fullscreen|hud|popup|panel|component)\b/i.exec(headingText)
  if (kindMatch?.[1]) {
    badges.push({ kind: 'screen', text: kindMatch[1].toLowerCase() })
  }
  const aspectMatch = /\b(16:9|9:16|1:1)\b/.exec(headingText)
  if (aspectMatch?.[1]) {
    badges.push({ kind: 'aspect', text: aspectMatch[1] })
  }
  return badges
}

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((c) => c.trim())
}

function isTableSeparatorLine(line: string): boolean {
  const t = line.trim()
  if (!t.includes('|')) return false
  const cells = splitTableCells(t)
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

const parsedMdBlocks = computed<GddMdBlock[]>(() => {
  const src = localText.value
  if (!src || !src.trim()) return []
  const lines = src.split('\n')
  let offset = 0
  const starts = lines.map((line) => {
    const start = offset
    offset += line.length + 1
    return start
  })
  const blocks: GddMdBlock[] = []
  let i = 0

  while (i < lines.length) {
    const rawLine = lines[i] ?? ''
    const trimmed = rawLine.trim()

    if (!trimmed) {
      i++
      continue
    }

    // 1. Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim()
      const codeLines: string[] = []
      i++
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '')
        i++
      }
      if (i < lines.length) i++
      const code = codeLines.join('\n')
      const isWireframe =
        /ascii|wireframe/i.test(lang) ||
        /[┌┐└┘─│├┤┬┴┼╔╗╚╝═║]/.test(code) ||
        /\[HUD\]|\[Popup\]|\[Panel\]|9-slice/i.test(code)
      blocks.push({
        type: 'code',
        lang,
        code,
        isWireframe
      })
      continue
    }

    // 2. Heading (# ~ ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1]!.length) as 1 | 2 | 3 | 4
      const text = headingMatch[2]!.trim()
      blocks.push({
        type: 'heading',
        level,
        text,
        rawHeading: trimmed,
        start: starts[i]! + rawLine.indexOf(trimmed),
        badges: extractHeadingBadges(text)
      })
      i++
      continue
    }

    // 3. Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' })
      i++
      continue
    }

    // 4. Markdown Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1] ?? '')) {
      const headerStrings = splitTableCells(trimmed)
      const headers = headerStrings.map((h) => parseGddInlineSpans(h))
      i += 2
      const rows: GddInlineSpan[][][] = []
      while (i < lines.length) {
        const rowLine = (lines[i] ?? '').trim()
        if (!rowLine || !rowLine.includes('|')) break
        if (isTableSeparatorLine(rowLine)) {
          i++
          continue
        }
        const cells = splitTableCells(rowLine).map((c) => parseGddInlineSpans(c))
        rows.push(cells)
        i++
      }
      blocks.push({
        type: 'table',
        headers,
        rows
      })
      continue
    }

    // 5. Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: GddInlineSpan[][] = []
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        const qText = (lines[i] ?? '').trim().replace(/^>\s?/, '')
        if (qText) {
          quoteLines.push(parseGddInlineSpans(qText))
        }
        i++
      }
      blocks.push({
        type: 'blockquote',
        lines: quoteLines
      })
      continue
    }

    // 6. Unordered or Ordered List
    const listMatch = /^(\s*)([-*+]|\d+\.)\s+(.+)$/.exec(rawLine)
    if (listMatch) {
      const ordered = /^\d+\.$/.test(listMatch[2]!)
      const items: { indent: number; spans: GddInlineSpan[] }[] = []
      while (i < lines.length) {
        const curRaw = lines[i] ?? ''
        const m = /^(\s*)([-*+]|\d+\.)\s+(.+)$/.exec(curRaw)
        if (!m) break
        const indentSpaces = (m[1] ?? '').replace(/\t/g, '  ').length
        const indent = Math.min(3, Math.floor(indentSpaces / 2))
        items.push({
          indent,
          spans: parseGddInlineSpans(m[3]!.trim())
        })
        i++
      }
      blocks.push({
        type: 'list',
        ordered,
        items
      })
      continue
    }

    // 7. Paragraph
    const paraLines: string[] = [trimmed]
    i++
    while (i < lines.length) {
      const nextRaw = lines[i] ?? ''
      const nextTrim = nextRaw.trim()
      if (
        !nextTrim ||
        nextTrim.startsWith('```') ||
        /^(#{1,4})\s+/.test(nextTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(nextTrim) ||
        nextTrim.startsWith('>') ||
        /^(\s*)([-*+]|\d+\.)\s+/.test(nextRaw) ||
        (nextTrim.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1] ?? ''))
      ) {
        break
      }
      paraLines.push(nextTrim)
      i++
    }
    blocks.push({
      type: 'paragraph',
      spans: parseGddInlineSpans(paraLines.join(' '))
    })
  }

  return blocks
})

type Heading = Extract<GddMdBlock, { type: 'heading' }>
const outline = computed(() =>
  parsedMdBlocks.value.filter((b): b is Heading => b.type === 'heading')
)
const includedScreenIds = computed(
  () =>
    new Set(
      activeArchetype.value.defaultScreens
        .filter((scr) =>
          outline.value.some(
            (h) =>
              h.text.includes(scr.id) ||
              h.text.includes(scr.titleZh) ||
              h.text.includes(scr.titleEn)
          )
        )
        .map((scr) => scr.id)
    )
)
const includedFeatureIds = computed(
  () =>
    new Set(
      activeArchetype.value.defaultFeatures
        .filter((feat) =>
          outline.value.some(
            (h) =>
              h.text.includes(feat.code || feat.id) ||
              h.text.includes(feat.nameZh) ||
              h.text.includes(feat.nameEn)
          )
        )
        .map((feat) => feat.id)
    )
)

function revealDocument(): void {
  showInstructionDrawer.value = false
  if ((workbench.value?.clientWidth ?? 0) <= 760) showRightCol.value = false
}

function goToHeading(item: Heading): void {
  revealDocument()
  if (docViewMode.value !== 'edit') {
    mdPreviewScrollRef.value
      ?.querySelector<HTMLElement>(`[data-start="${item.start}"]`)
      ?.scrollIntoView({ block: 'start' })
  }
  if (docViewMode.value !== 'preview') focusSource(item.start, item.rawHeading.length)
}

function focusSource(start: number, length: number): void {
  revealDocument()
  if (docViewMode.value === 'preview') docViewMode.value = 'edit'
  void nextTick(() => {
    const el = docTextareaRef.value
    if (!el) return
    el.setSelectionRange(start, start + length)
    el.focus()
  })
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    statusBanner.value = ui.value.copied
  } catch {
    statusBanner.value = ui.value.copyFailed
  }
}

function insertBlock(key: GddSectionKey, block: string, selection?: string): void {
  const result = appendDesignBlock(localText.value, key, ui.value.sections[key][0]!, block)
  changeDocument(result.text)
  const target = selection ?? result.text.slice(result.start).split('\n', 1)[0]!
  focusSource(result.text.indexOf(target, result.start), target.length)
}

function insertSection(key: GddSectionKey): void {
  const placeholder =
    ui.value.placeholder + (isEn.value ? ' — ' : ' · ') + ui.value.sections[key][1]
  insertBlock(key, '- ' + placeholder, placeholder)
}

function insertScreens(screens: GameSystemUiScreenSpec[]): void {
  const count = docAudit.value.uiScreens.length
  const body = screens
    .filter((scr) => !includedScreenIds.value.has(scr.id))
    .map((scr, i) =>
      buildStandardUiScreenMarkdownBlock({ ...scr, aspectRatio: targetAspect.value }, count + i + 1)
    )
    .join('\n\n')
  if (body) insertBlock('uiLayout', body)
}

function insertFeatureModuleBlock(feat: GameSystemFeatureModuleSpec): void {
  const code = feat.code || feat.id
  const rules = feat.ruleSummaryZh || feat.rulesZh
  const block = [
    `## ${code} ${feat.nameZh}`,
    `- **优先级**：\`${feat.priority}\``, // cjk-ok
    `- **触发入口**：${feat.triggerZh}`, // cjk-ok
    `- **规则与交互流程**：${rules}`, // cjk-ok
    `- **边界与异常处理**：${feat.edgeCasesZh}` // cjk-ok
  ].join('\n')
  insertBlock('features', block)
}

function autoFixMissingGddSections(): void {
  const res = autoCompleteGameSystemDocument(localText.value, draftOptions())
  if (!res.changed) {
    statusBanner.value = ui.value.manual
    return
  }
  const previous = localText.value
  changeDocument(res.text)
  beforeFix.value = previous
  qaLastFixSummary.value = (isEn.value ? res.fixedItemsEn : res.fixedItemsZh).join(
    isEn.value ? ', ' : '、'
  )
}

function undoFix(): void {
  if (beforeFix.value !== null) changeDocument(beforeFix.value)
}
</script>
<style scoped>
.dive-game-system {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-panel);
  color: var(--text);
  font-size: 12px;
  container: gdd-workbench / inline-size;
}
button {
  padding: 5px 9px;
}
button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
button[aria-pressed='true'] {
  color: var(--accent-fg);
  background: var(--accent-12);
}
button svg {
  display: block;
}
.workbench-header,
.header-actions,
.doc-mode-tabs,
.brief-actions,
.brief-row,
.card-header-row,
.status-banner,
.editor-footer,
.linked-row,
.screen-badges,
.quick-screen-chips {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.workbench-header {
  border-bottom: 1px solid var(--border);
  padding: 9px 14px;
  flex-shrink: 0;
}
.back-btn {
  height: 30px;
  padding: 0 6px;
  background: transparent;
  border: 1px solid transparent;
}
.count {
  font: 600 11px var(--mono);
  color: var(--accent-fg);
  border-radius: 5px;
  padding: 4px 6px;
  background: var(--accent-12);
}
.title-input {
  min-width: 88px;
  width: 18cqi;
  max-width: 260px;
  font-weight: 600;
  font-size: 13px;
}
.title-input:not(:focus) {
  border-color: transparent;
  background: transparent;
}
.title-input:hover:not(:focus) {
  border-color: var(--border);
}
.versions {
  width: min(124px, 20cqi);
}
.header-actions {
  margin-left: auto;
  gap: 4px;
}
.header-actions button,
.subtle,
.status-banner button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid transparent;
  color: var(--text-muted);
  background: transparent;
}
.doc-mode-tabs {
  gap: 2px;
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 2px;
  background: var(--bg);
}
.doc-mode-tabs button,
.right-tabs button {
  padding: 4px 10px;
  background: transparent;
  border: 0;
  border-radius: 5px;
  color: var(--text-muted);
}
.doc-mode-tabs button[aria-pressed='true'] {
  background: var(--bg-elevated);
  color: var(--text);
  box-shadow: 0 1px 3px var(--wash-06);
}
.status-banner {
  justify-content: space-between;
  background: var(--accent-08);
  padding: 5px 14px;
}
.workbench-body {
  display: flex;
  flex: 1;
  min-height: 0;
  position: relative;
}
.col-center,
.col-right {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}
.col-center {
  flex: 1;
  container: gdd-center / inline-size;
}
.col-right {
  width: clamp(300px, 25cqi, 360px);
  border-left: 1px solid var(--border);
  background: var(--bg);
}
.backdrop {
  display: none;
}
.brief-panel {
  border-bottom: 1px solid var(--border);
  max-height: 55%;
  overflow: auto;
  padding: 18px clamp(16px, 5cqi, 48px);
}
.brief-panel.starting {
  display: flex;
  flex: 1;
  max-height: none;
  border: 0;
  padding-block: 24px;
}
.brief-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0 auto;
  max-width: 820px;
}
.starting .brief-form {
  gap: 14px;
  width: min(568px, 100%);
  margin: auto;
  padding-bottom: 7%;
}
.brief-form h2 {
  font-size: 21px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin-bottom: 6px;
}
.brief-form p,
.card-desc,
.screen-badges,
.linked-row,
.editor-footer,
.editor-pane-markdown > p,
.load-state {
  color: var(--text-muted);
  line-height: 1.65;
}
.brief-form p {
  font-size: 13px;
}
.brief-row {
  gap: 12px;
  align-items: flex-end;
}
.archetype {
  flex: 1 1 180px;
  min-width: 0;
}
.archetype,
.aspect {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.archetype select {
  height: 32px;
}
.aspect .doc-mode-tabs {
  height: 32px;
}
.presets {
  width: auto;
  max-width: 65%;
  padding: 4px 6px;
  color: var(--text-muted);
}
.instruction-textarea {
  resize: vertical;
  line-height: 1.7;
  padding: 10px 12px;
  font-size: 13px;
  min-height: 80px;
}
.brief-actions {
  justify-content: flex-end;
}
.brief-actions .subtle {
  margin-right: auto;
}
.brief-actions button {
  padding: 7px 13px;
}
.card-header-row,
.editor-footer {
  justify-content: space-between;
}
.load-state {
  margin: auto;
  display: grid;
  justify-items: center;
  gap: 12px;
}
.editor-wrap {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}
.editor-wrap.mode-split {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.editor-pane-source,
.editor-pane-markdown {
  min-height: 0;
  min-width: 0;
  height: 100%;
}
.editor-pane-markdown {
  overflow: auto;
  padding: clamp(18px, 4cqi, 42px) clamp(16px, 5cqi, 48px) 56px;
}
.gdd-textarea {
  width: 100%;
  display: block;
  margin: 0 auto;
  height: 100%;
  resize: none;
  background: transparent;
  color: var(--text);
  padding: 24px clamp(14px, 4cqi, 36px);
  font: 13px/1.8 var(--mono);
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
.mode-edit .gdd-textarea {
  max-width: 980px;
}
.mode-split .editor-pane-source {
  border-right: 1px solid var(--border);
  background: var(--bg);
}
.mode-split .editor-pane-markdown {
  padding: 22px;
}
.editor-footer {
  padding: 5px 16px;
  border-top: 1px solid var(--border);
  font-size: 11px;
}
.right-tabs {
  display: flex;
  padding: 8px;
  border-bottom: 1px solid var(--border);
}
.right-tabs button {
  flex: 1;
  padding: 6px 4px;
}
.right-panel-scroll {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow: auto;
  overflow-wrap: anywhere;
}
.right-panel-scroll > * {
  flex-shrink: 0;
}
.progress {
  height: 3px;
  width: 100%;
  border-radius: 2px;
  background: var(--border);
}
.progress > div {
  height: 100%;
  background: var(--accent);
  border-radius: inherit;
}
.nav-row,
.section-add,
.check-item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
  text-align: left;
  border-color: transparent;
  background: transparent;
  padding: 6px 7px;
}
.nav-row span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.nav-row.nested {
  color: var(--text-muted);
}
.nav-row.nested::before {
  content: '';
  height: 10px;
  border-left: 1px solid var(--border);
}
.sub-label {
  display: block;
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
}
.section-add {
  align-items: stretch;
  flex-direction: column;
  gap: 4px;
}
.section-add span:before {
  content: '+ ';
  color: var(--accent-fg);
}
.section-add small {
  line-height: 1.6;
  color: var(--text-muted);
  font-size: 11px;
}
.panel-card {
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-panel);
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}
.card-desc {
  user-select: text;
}
.metric-chip,
.screen-badges span,
.md-inline-badge,
.md-priority-pill {
  padding: 2px 5px;
  border-radius: 4px;
  font-size: 11px;
  background: var(--wash-06);
}
.mini-action-btn {
  border-color: var(--accent-28);
  color: var(--accent-fg);
  background: var(--accent-08);
}
.screen-badges {
  gap: 4px;
}
.wireframe-box {
  overflow: auto;
  padding: 8px;
  font: 11px/1.4 var(--mono);
  user-select: text;
  background: var(--bg);
}
.check-item span:last-child {
  margin-left: auto;
  color: var(--text-muted);
}
.ok {
  color: var(--success);
}
.warning {
  color: color-mix(in srgb, var(--warning) 80%, var(--text));
}

.gdd-md-article {
  user-select: text;
  max-width: 820px;
  margin: 0 auto;
  font-size: 14px;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.gdd-md-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-weight: 600;
  margin: 1.5em 0 0.5em;
  line-height: 1.45;
  scroll-margin-top: 18px;
}
.gdd-md-heading:first-child {
  margin-top: 0;
}
.gdd-md-h1 {
  font-size: 20px;
  padding-bottom: 9px;
  border-bottom: 1px solid var(--border);
}
.gdd-md-h2 {
  font-size: 16px;
}
.gdd-md-h3,
.gdd-md-h4 {
  font-size: 14px;
}
.heading-badges {
  display: inline-flex;
  gap: 4px;
}
.heading-edit-btn {
  opacity: 0;
  margin-left: auto;
  padding: 3px 8px;
  color: var(--text-muted);
  font-size: 11px;
}
.gdd-md-heading:hover .heading-edit-btn,
.heading-edit-btn:focus-visible {
  opacity: 1;
}
.gdd-md-p,
.gdd-md-list,
.gdd-md-quote,
.gdd-md-table-wrap,
.gdd-md-code-card {
  margin: 10px 0;
}
.gdd-md-p,
.gdd-md-list {
  color: color-mix(in srgb, var(--text) 90%, var(--bg));
}
.gdd-md-list {
  padding-left: 20px;
}
.gdd-md-list-item {
  margin: 6px 0;
}
.gdd-md-list-item::marker {
  color: var(--text-muted);
}
.md-inline-code {
  background: var(--wash-06);
  padding: 2px 5px;
  border-radius: 4px;
  font: 0.92em var(--mono);
}
.md-priority-pill {
  font: 600 11px var(--mono);
}
.prio-p0 {
  color: var(--danger-muted);
}
.prio-p1 {
  color: color-mix(in srgb, var(--warning) 75%, var(--text));
}
.prio-p2,
.md-inline-badge {
  color: var(--accent-fg);
}
.gdd-md-quote {
  padding: 10px 14px;
  border-left: 3px solid var(--accent);
  background: var(--accent-06);
}
.gdd-md-table-wrap,
.gdd-md-code-card {
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: auto;
}
.gdd-md-table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
  font-size: 13px;
}
.gdd-md-table th {
  background: var(--wash-05);
  white-space: nowrap;
}
.gdd-md-table th,
.gdd-md-table td {
  padding: 7px 12px;
  vertical-align: top;
  border-bottom: 1px solid var(--border);
}
.gdd-md-table tbody tr:last-child td {
  border: 0;
}
.gdd-md-table tbody tr:hover {
  background: var(--wash-04);
}
.code-card-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 10px;
  font-size: 11px;
  color: var(--text-muted);
}
.code-copy-btn {
  padding: 2px 6px;
}
.gdd-md-pre {
  background: var(--bg);
  padding: 12px;
  overflow: auto;
  font: 12px/1.5 var(--mono);
}
.gdd-md-hr {
  margin: 15px 0;
  border: 0;
  border-top: 1px solid var(--border);
}

@container gdd-center (max-width: 720px) {
  .editor-wrap.mode-split {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: repeat(2, minmax(0, 1fr));
  }
  .mode-split .editor-pane-source {
    border-right: 0;
    border-bottom: 1px solid var(--border);
  }
}
@container gdd-workbench (max-width:760px) {
  .backdrop {
    display: block;
    position: absolute;
    inset: 0;
    border: 0;
    background: var(--overlay);
  }
  .col-right {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(340px, 95%);
    box-shadow: -4px 0 15px var(--shadow);
  }
  .workbench-header {
    padding: 7px 10px;
    gap: 5px;
  }
  .header-actions span {
    display: none;
  }
  .header-actions button {
    padding: 5px 7px;
  }
}
@container gdd-workbench (max-width:560px) {
  .workbench-header .doc-mode-tabs {
    order: 1;
    margin: 0 auto;
  }
  .brief-actions button {
    padding: 6px 8px;
  }
}
</style>
