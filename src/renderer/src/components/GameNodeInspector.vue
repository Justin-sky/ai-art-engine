<template>
  <div v-if="node" class="node-inspector">
    <div class="head">
      <h2>{{ displayTitle }}</h2>
      <div class="head-actions">
        <span v-if="nodeBadge" class="spec-badge">{{ nodeBadge }}</span>
        <button type="button" class="workbench-btn" @click="openWorkbench">
          {{ t('gameNodes.workbench.openBtn') }}
        </button>
      </div>
    </div>
    <p class="hint">
      {{ nodeHint }}
    </p>

    <GraphNodeRunControl
      :status="runStatus"
      :is-running="isGraphRunning"
      :blocked="blocked"
      @toggle="toggleRun"
    />

    <!-- 2. game.audioDsp: 游戏音频工坊 -->
    <section v-if="node.typeId === 'game.audioDsp'" class="panel-card">
      <div class="section-title">{{ t('gameNodes.audioDsp.sectionTitle') }}</div>

      <label class="field">
        <span>{{ t('gameNodes.audioDsp.mode') }}</span>
        <select
          :value="node.params.gameAudioDspMode ?? 'loop_bgm'"
          @change="onStringParam('gameAudioDspMode', $event)"
        >
          <option value="loop_bgm">{{ t('gameNodes.audioDsp.modeLoopBgm') }}</option>
          <option value="bgm_intro_loop">{{ t('gameNodes.audioDsp.modeBgmIntroLoop') }}</option>
          <option value="sfx_variants">{{ t('gameNodes.audioDsp.modeSfxVariants') }}</option>
        </select>
      </label>

      <label class="field">
        <span>{{ t('gameNodes.audioDsp.synthPreset') }}</span>
        <select
          :value="node.params.gameAudioSynthPreset ?? 'sword_slash'"
          @change="onStringParam('gameAudioSynthPreset', $event)"
        >
          <option value="sword_slash">{{ t('gameNodes.audioDsp.synthSword') }}</option>
          <option value="explosion">{{ t('gameNodes.audioDsp.synthExplosion') }}</option>
          <option value="laser_shoot">{{ t('gameNodes.audioDsp.synthLaser') }}</option>
          <option value="coin_pickup">{{ t('gameNodes.audioDsp.synthCoin') }}</option>
          <option value="jump_boost">{{ t('gameNodes.audioDsp.synthJump') }}</option>
          <option value="hit_hurt">{{ t('gameNodes.audioDsp.synthHit') }}</option>
          <option value="powerup_chord">{{ t('gameNodes.audioDsp.synthPowerup') }}</option>
          <option value="chiptune_bgm">{{ t('gameNodes.audioDsp.synthChiptune') }}</option>
        </select>
      </label>

      <label class="field">
        <span>{{ t('gameNodes.audioDsp.envFx') }}</span>
        <select
          :value="node.params.gameAudioEnvFx ?? 'none'"
          @change="onStringParam('gameAudioEnvFx', $event)"
        >
          <option value="none">{{ t('gameNodes.audioDsp.fxNone') }}</option>
          <option value="underwater">{{ t('gameNodes.audioDsp.fxUnderwater') }}</option>
          <option value="radio_comms">{{ t('gameNodes.audioDsp.fxRadio') }}</option>
          <option value="cave_reverb">{{ t('gameNodes.audioDsp.fxCave') }}</option>
          <option value="retro_8bit">{{ t('gameNodes.audioDsp.fxRetro8bit') }}</option>
          <option value="heavy_impact">{{ t('gameNodes.audioDsp.fxHeavyImpact') }}</option>
        </select>
      </label>

      <template
        v-if="
          (node.params.gameAudioDspMode ?? 'loop_bgm') === 'loop_bgm' ||
          node.params.gameAudioDspMode === 'bgm_intro_loop'
        "
      >
        <label v-if="node.params.gameAudioDspMode === 'bgm_intro_loop'" class="slider-field">
          <div class="slider-head">
            <span>{{ t('gameNodes.audioDsp.introSec') }}</span>
            <b>{{ Number(node.params.gameAudioIntroSec ?? 2.0).toFixed(1) }}s</b>
          </div>
          <input
            type="range"
            min="0.4"
            max="12"
            step="0.2"
            :value="node.params.gameAudioIntroSec ?? 2.0"
            @change="onNumberParam('gameAudioIntroSec', $event)"
          />
        </label>

        <label class="slider-field">
          <div class="slider-head">
            <span>{{ t('gameNodes.audioDsp.crossfadeSec') }}</span>
            <b>{{ Number(node.params.gameAudioCrossfadeSec ?? 1.5).toFixed(1) }}s</b>
          </div>
          <input
            type="range"
            min="0.2"
            max="5"
            step="0.1"
            :value="node.params.gameAudioCrossfadeSec ?? 1.5"
            @change="onNumberParam('gameAudioCrossfadeSec', $event)"
          />
        </label>
      </template>

      <template v-else>
        <label class="slider-field">
          <div class="slider-head">
            <span>{{ t('gameNodes.audioDsp.trimThresholdDb') }}</span>
            <b>{{ Number(node.params.gameAudioTrimThresholdDb ?? -42) }} dB</b>
          </div>
          <input
            type="range"
            min="-65"
            max="-20"
            step="1"
            :value="node.params.gameAudioTrimThresholdDb ?? -42"
            @change="onNumberParam('gameAudioTrimThresholdDb', $event)"
          />
        </label>

        <label class="slider-field">
          <div class="slider-head">
            <span>{{ t('gameNodes.audioDsp.variantCount') }}</span>
            <b>{{ Number(node.params.gameAudioVariantCount ?? 4) }}×</b>
          </div>
          <input
            type="range"
            min="2"
            max="8"
            step="1"
            :value="node.params.gameAudioVariantCount ?? 4"
            @change="onNumberParam('gameAudioVariantCount', $event)"
          />
        </label>

        <label class="slider-field">
          <div class="slider-head">
            <span>{{ t('gameNodes.audioDsp.pitchSpreadSt') }}</span>
            <b>±{{ Number(node.params.gameAudioPitchSpread ?? 2.0).toFixed(1) }} st</b>
          </div>
          <input
            type="range"
            min="0.4"
            max="5.0"
            step="0.2"
            :value="node.params.gameAudioPitchSpread ?? 2.0"
            @change="onNumberParam('gameAudioPitchSpread', $event)"
          />
        </label>
      </template>

      <label class="check-row">
        <input
          type="checkbox"
          :checked="node.params.gameAudioNormalize !== false"
          @change="onBoolParam('gameAudioNormalize', $event)"
        />
        <span>{{ t('gameNodes.audioDsp.normalizeToggle') }}</span>
      </label>

      <div v-if="node.params.gameAudioReport" class="report-chip">
        {{ node.params.gameAudioReport }}
      </div>
    </section>

    <!-- 4. game.economy: Machinations 游戏经济与数值平衡模拟 -->
    <section v-else-if="node.typeId === 'game.economy'" class="panel-card">
      <div class="grid2">
        <label class="field">
          <span>{{ t('gameNodes.economy.stepsLabel') }}</span>
          <input
            type="number"
            min="1"
            max="500"
            step="1"
            :value="simulation.steps"
            @change="onSimulationChange('steps', $event)"
          />
        </label>
        <label class="field">
          <span>{{ t('gameNodes.economy.runsLabel') }}</span>
          <input
            type="number"
            min="1"
            max="500"
            step="1"
            :value="simulation.runs"
            @change="onSimulationChange('runs', $event)"
          />
        </label>
      </div>

      <div class="seed-row">
        <label class="field grow">
          <span>{{ t('gameNodes.economy.seedLabel') }}</span>
          <input
            type="number"
            step="1"
            :value="simulation.seed"
            @change="onSimulationChange('seed', $event)"
          />
        </label>
        <button type="button" class="dice-btn" @click="randomizeEconomySeed">
          {{ t('mx.sim.randomSeed') }}
        </button>
      </div>

      <div v-if="node.params.gameEconomyReport" class="report-chip">
        {{ node.params.gameEconomyReport }}
      </div>
    </section>

    <section v-else-if="node.typeId === 'game.economyModel'" class="panel-card">
      <div class="section-title">{{ t('mx.eco.title') }}</div>
      <template v-if="model">
        <strong>{{ model.title }}</strong>
        <p class="hint">
          {{ t('mx.eco.modules') }} · {{ model.modules.length }} {{ t('mx.eco.resources') }} ·
          {{ model.resources.length }} {{ t('mx.eco.rules') }} · {{ model.rules.length }}
        </p>
        <p class="hint">
          {{ model.settings.players }} {{ t('mx.eco.players') }} · {{ model.settings.ticks }}
          {{ t('mx.eco.ticks') }} · {{ t('mx.eco.seed') }} {{ model.settings.seed }}
        </p>
        <div v-if="node.params.gameEconomyModelReport" class="report-chip">
          {{ node.params.gameEconomyModelReport }}
        </div>
      </template>
      <p v-else class="hint">{{ t('mx.eco.startHint') }}</p>
    </section>

    <section v-else-if="node.typeId === 'game.build'" class="panel-card">
      <div v-if="build" class="report-chip">
        <strong>{{ build.title }}</strong>
        <div>{{ build.loadouts.find((l) => l.id === build?.active)?.name }}</div>
        <div>
          {{ bt('components') }} · {{ build.components.length }}　{{ bt('synergies') }} ·
          {{ build.synergies.length }}
        </div>
      </div>
      <div v-else class="report-chip">{{ bt('invalidBuild') }}</div>
      <div v-if="node.params.gameBuildReport" class="report-chip">
        {{ node.params.gameBuildReport }}
      </div>
    </section>
    <section v-else-if="node.typeId === 'game.numerical'" class="panel-card">
      <div v-if="numerical" class="report-chip">
        <strong>{{ numerical.title }}</strong>
        <div>
          {{
            t('mx.sim.counts', {
              inputs: numerical.inputs.length,
              tables: numerical.tables.length,
              formulas: numerical.formulas.length,
              processes: numerical.processes.length
            })
          }}
        </div>
      </div>
      <div v-else class="report-chip">{{ t('mx.sim.unsupported') }}</div>
      <div v-if="node.params.gameNumericalReport" class="report-chip">
        {{ node.params.gameNumericalReport }}
      </div>
    </section>

    <GraphNodeOutputPreview v-if="node && hostId" :node="node" :host-id="hostId" />
  </div>
  <div v-else class="node-inspector empty">
    {{ t('graph.inspector.node.empty') }}
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { GraphNodeParams } from '@shared/graph'
import { buildFromParams } from '@shared/gameAssets/build/node'
import { useBuildText } from './dive/machinations/build/labels'
import { parseEconomyModel } from '@shared/gameAssets/economy/node'
import {
  resolveGameSimulationSettings,
  type GameSimulationSettings
} from '@shared/gameAssets/gameSimulationSettings'
import {
  normalizeSimulationInput,
  readMechanicsDocument,
  simulationParamPatch
} from './dive/machinations/mechanicsSimulation'
import { numericalFromParams } from '@shared/gameAssets/simulation/node'
import GraphNodeRunControl from './GraphNodeRunControl.vue'
import GraphNodeOutputPreview from './GraphNodeOutputPreview.vue'
import { useStudioI18n } from '../composables/useStudioI18n'
import { useNodeDisplayTitle } from '../composables/useNodeDisplayTitle'
import { useGraphNodeRun } from '../composables/useGraphNodeRun'
import { useEditorKernel } from '../editor/kernel'
import { useWorkspaceStore } from '../stores/workspace'
import { graphEditorHosts } from '../features/graph/model/graphEditorHosts'

const GAME_NODE_TYPES = new Set([
  'game.audioDsp',
  'game.economy',
  'game.economyModel',
  'game.numerical',
  'game.build'
])

const { t, graphTypeLabel } = useStudioI18n()
const editor = useEditorKernel()
const workspace = useWorkspaceStore()

const node = computed(() => {
  void graphEditorHosts.revision.value
  const selection = editor.selection.current.value
  const id = selection.kind === 'graph.node' ? selection.id : null
  if (!id) return null
  const current = graphEditorHosts.getNode(selection.hostId, id)
  return current?.typeId && GAME_NODE_TYPES.has(current.typeId) ? current : null
})

const hostId = computed(() => {
  const selection = editor.selection.current.value
  return selection.kind === 'graph.node' ? (selection.hostId ?? '') : ''
})

const { runStatus, isGraphRunning, blocked, toggleRun } = useGraphNodeRun(node)

const typeLabel = computed(() => (node.value?.typeId ? graphTypeLabel(node.value.typeId) : ''))
const displayTitle = useNodeDisplayTitle(node, typeLabel)

const simulation = computed(() => {
  const params = node.value?.params ?? {}
  try {
    return readMechanicsDocument(params).settings
  } catch {
    return resolveGameSimulationSettings(params)
  }
})
const bt = useBuildText()
const build = computed(() => {
  if (!node.value || node.value.typeId !== 'game.build') return
  try {
    return buildFromParams(node.value.params, node.value.title)
  } catch {
    return undefined
  }
})
const numerical = computed(() => {
  if (!node.value || node.value.typeId !== 'game.numerical') return
  try {
    return numericalFromParams(node.value.params, node.value.title)
  } catch {
    return undefined
  }
})

const model = computed(() => {
  const raw = node.value?.params.gameEconomyModelJson
  if (!raw) return
  try {
    return parseEconomyModel(raw)
  } catch {
    return undefined
  }
})
const nodeBadge = computed(() => {
  switch (node.value?.typeId) {
    case 'game.audioDsp':
      return (node.value.params.gameAudioDspMode ?? 'loop_bgm') === 'loop_bgm'
        ? 'Loop BGM'
        : '4× SFX'
    case 'game.economy':
      return `${simulation.value.runs} × ${simulation.value.steps}`
    case 'game.economyModel':
      return model.value?.revision ?? 'economy@1'
    default:
      return ''
  }
})

const nodeHint = computed(() => {
  switch (node.value?.typeId) {
    case 'game.audioDsp':
      return t('gameNodes.audioDsp.hint')
    case 'game.economy':
      return t('gameNodes.workbench.mechanicsHint')
    case 'game.economyModel':
      return t('mx.eco.modelHint')
    case 'game.build':
      return t('gameNodes.workbench.buildHint')
    case 'game.numerical':
      return t('gameNodes.workbench.numericalHint')
    default:
      return ''
  }
})

function patchParams(patch: Partial<GraphNodeParams>): void {
  if (!node.value || !hostId.value) return
  graphEditorHosts.updateNode(hostId.value, node.value.id, patch)
}

function onBoolParam(key: keyof GraphNodeParams, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  patchParams({ [key]: checked } as Partial<GraphNodeParams>)
}

function onNumberParam(key: keyof GraphNodeParams, event: Event): void {
  const raw = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(raw)) return
  patchParams({ [key]: raw } as Partial<GraphNodeParams>)
}

function onStringParam(key: keyof GraphNodeParams, event: Event): void {
  const val = (event.target as HTMLInputElement | HTMLSelectElement).value
  patchParams({ [key]: val } as Partial<GraphNodeParams>)
}

function onSimulationChange(key: keyof GameSimulationSettings, event: Event): void {
  if (!node.value) return
  const input = event.target as HTMLInputElement
  const current = simulation.value[key]
  const next = normalizeSimulationInput(key, input.valueAsNumber, current)
  input.value = String(next)
  if (next !== current) patchParams(simulationParamPatch(node.value.params, key, next))
}

function randomizeEconomySeed(): void {
  if (node.value)
    patchParams(
      simulationParamPatch(node.value.params, 'seed', Math.floor(100 + Math.random() * 99000))
    )
}

function openWorkbench(): void {
  const current = node.value
  const rootKey = workspace.activeDiveRootKey?.trim()
  if (!rootKey || !hostId.value || !current) return
  workspace.diveIntoView(
    rootKey,
    {
      viewId: 'game.workbench',
      hostId: hostId.value,
      nodeId: current.id
    },
    displayTitle.value
  )
}
</script>

<style scoped>
.node-inspector {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  height: 100%;
  overflow: auto;
}

.node-inspector.empty {
  color: var(--text-muted);
  align-items: center;
  justify-content: center;
}

.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.workbench-btn {
  padding: 4px 9px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--accent) 42%, transparent);
  background: color-mix(in srgb, var(--accent) 16%, var(--panel));
  color: var(--text);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.head h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.spec-badge {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 32%, transparent);
}

.hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-muted);
  line-height: 1.45;
}

.panel-card {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--panel) 88%, transparent);
  border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
}

.section-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.field {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.field input,
.field select {
  max-width: 100%;
  padding: 5px 8px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
  background: color-mix(in srgb, var(--panel) 92%, transparent);
  color: var(--text);
  font-size: 12px;
}

.grid2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.nine-slice-box {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 8px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--bg) 45%, var(--panel));
  border: 1px dashed color-mix(in srgb, var(--accent) 34%, var(--border));
}

.nine-slice-box-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text);
}

.nine-slice-box-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.mini-btn {
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--text);
  font-size: 10px;
  cursor: pointer;
}

.mini-btn:hover {
  background: color-mix(in srgb, var(--accent) 24%, transparent);
}

.seed-row {
  display: flex;
  align-items: flex-end;
  gap: 6px;
}

.seed-row .grow {
  flex: 1;
}

.dice-btn {
  padding: 5px 9px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--accent) 32%, transparent);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}

.slider-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.slider-head {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
}

.check-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  cursor: pointer;
}

.report-chip {
  font-size: 11px;
  padding: 6px 8px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 28%, transparent);
  color: var(--accent);
  word-break: break-all;
}

.play-btn {
  padding: 8px 12px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 18%, var(--panel));
  color: var(--text);
  font-weight: 600;
  font-size: 12px;
  cursor: pointer;
}

.play-btn:hover {
  background: color-mix(in srgb, var(--accent) 28%, var(--panel));
}

.playable-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: color-mix(in srgb, var(--bg) 82%, transparent);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.playable-modal-window {
  width: min(1080px, 94vw);
  height: min(740px, 88vh);
  background: var(--panel);
  border: 1px solid color-mix(in srgb, var(--border) 85%, transparent);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.playable-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  background: color-mix(in srgb, var(--panel) 94%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
}

.playable-modal-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}

.playable-close-btn {
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--border) 85%, transparent);
  background: color-mix(in srgb, var(--panel) 88%, transparent);
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}

.playable-iframe {
  flex: 1;
  width: 100%;
  border: 0;
  background: var(--bg);
}
</style>
