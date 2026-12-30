<template>
  <div v-if="node" class="dive-view game-workbench-dive">
    <MachinationsStudio
      v-if="node.typeId === 'game.economy'"
      :node="node"
      :host-id="hostId"
      @close="onClose"
    />
    <EconomyModelStudio
      v-else-if="node.typeId === 'game.economyModel'"
      :key="node.id"
      :node="node"
      :host-id="hostId"
      @close="onClose"
    />
    <BuildStudio
      v-else-if="node.typeId === 'game.build'"
      :key="node.id"
      :node="node"
      :host-id="hostId"
      @close="onClose"
    />
    <NumericalStudio
      v-else-if="node.typeId === 'game.numerical'"
      :key="node.id"
      :node="node"
      :host-id="hostId"
      @close="onClose"
    />
    <template v-else-if="node.typeId === 'game.audioDsp'">
      <header ref="workbenchHeader" class="workbench-header">
        <button
          type="button"
          class="back-btn"
          :title="t('common.back')"
          :aria-label="t('common.back')"
          @click="onClose"
        >
          <svg
            viewBox="0 0 20 20"
            fill="none"
            width="18"
            height="18"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M16 10H4m5-6-6 6 6 6" />
          </svg>
        </button>
        <input
          v-model="localTitle"
          type="text"
          class="title-input"
          :placeholder="typeLabel"
          :aria-label="t('graph.inspector.displayName')"
          @change="persistTitle"
        />
        <div class="header-right">
          <button
            type="button"
            class="sidebar-toggle"
            :aria-expanded="paramsVisible"
            @click="toggleParams"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="1.25"
            >
              <rect x="1.5" y="2" width="13" height="12" rx="2" />
              <path d="M6 2v12" />
            </svg>
            {{ t('gameNodes.workbench.paramsSidebar') }}
          </button>
          <GraphNodeRunControl
            :status="runStatus"
            :is-running="isGraphRunning"
            :blocked="blocked"
            @toggle="toggleRun"
          />
        </div>
      </header>
      <div
        class="workbench-body"
        :class="{ 'show-params': paramsVisible, compact }"
        @keydown.esc="closeOverlay"
      >
        <button
          v-if="compact && paramsVisible"
          type="button"
          tabindex="-1"
          class="sidebar-scrim"
          :aria-label="t('gameNodes.workbench.hideParams')"
          @click="toggleParams"
        />
        <!-- Left Parameter Sidebar -->
        <aside
          v-show="paramsVisible"
          class="workbench-sidebar"
          :aria-label="t('gameNodes.workbench.paramsSidebar')"
        >
          <!-- 2. game.audioDsp -->
          <div class="param-card">
            <label class="field">
              <span>{{ t('gameNodes.audioDsp.mode') }}</span>
              <select
                :value="node.params.gameAudioDspMode ?? 'loop_bgm'"
                @change="onStringParam('gameAudioDspMode', $event)"
              >
                <option value="loop_bgm">{{ t('gameNodes.audioDsp.modeLoopBgm') }}</option>
                <option value="bgm_intro_loop">
                  {{ t('gameNodes.audioDsp.modeBgmIntroLoop') }}
                </option>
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

            <label class="slider-field">
              <div class="slider-head">
                <span>{{ t('gameNodes.audioDsp.synthDuration') }}</span>
                <b>{{ Number(node.params.gameAudioSynthDuration ?? 1.0).toFixed(2) }}×</b>
              </div>
              <input
                type="range"
                min="0.3"
                max="2.5"
                step="0.1"
                :value="node.params.gameAudioSynthDuration ?? 1.0"
                @change="onNumberParam('gameAudioSynthDuration', $event)"
              />
            </label>

            <label class="slider-field">
              <div class="slider-head">
                <span>{{ t('gameNodes.audioDsp.basePitchSt') }}</span>
                <b>
                  {{
                    Number(node.params.gameAudioBasePitch ?? 0) >= 0
                      ? `+${Number(node.params.gameAudioBasePitch ?? 0)}`
                      : Number(node.params.gameAudioBasePitch ?? 0)
                  }}
                  st
                </b>
              </div>
              <input
                type="range"
                min="-12"
                max="12"
                step="1"
                :value="node.params.gameAudioBasePitch ?? 0"
                @change="onNumberParam('gameAudioBasePitch', $event)"
              />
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

            <details class="settings-group">
              <summary>{{ t('gameNodes.workbench.audioFilters') }}</summary>
              <div class="settings-content">
                <label class="slider-field">
                  <div class="slider-head">
                    <span>{{ t('gameNodes.audioDsp.highPassHz') }}</span>
                    <b>{{ Number(node.params.gameAudioHighPassHz ?? 20) }} Hz</b>
                  </div>
                  <input
                    type="range"
                    min="20"
                    max="1000"
                    step="10"
                    :value="node.params.gameAudioHighPassHz ?? 20"
                    @change="onNumberParam('gameAudioHighPassHz', $event)"
                  />
                </label>

                <label class="slider-field">
                  <div class="slider-head">
                    <span>{{ t('gameNodes.audioDsp.lowPassHz') }}</span>
                    <b>{{ Number(node.params.gameAudioLowPassHz ?? 20000) }} Hz</b>
                  </div>
                  <input
                    type="range"
                    min="1200"
                    max="20000"
                    step="200"
                    :value="node.params.gameAudioLowPassHz ?? 20000"
                    @change="onNumberParam('gameAudioLowPassHz', $event)"
                  />
                </label>

                <label class="slider-field">
                  <div class="slider-head">
                    <span>{{ t('gameNodes.audioDsp.releaseTighten') }}</span>
                    <b>{{ Math.round(Number(node.params.gameAudioReleaseTighten ?? 0) * 100) }}%</b>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="0.85"
                    step="0.05"
                    :value="node.params.gameAudioReleaseTighten ?? 0"
                    @change="onNumberParam('gameAudioReleaseTighten', $event)"
                  />
                </label>

                <label class="check-row">
                  <input
                    type="checkbox"
                    :checked="node.params.gameAudioNormalize !== false"
                    @change="onBoolParam('gameAudioNormalize', $event)"
                  />
                  <span>{{ t('gameNodes.audioDsp.normalizeToggle') }}</span>
                </label>
              </div>
            </details>
            <details v-if="node.params.gameAudioReport" class="settings-group">
              <summary>{{ t('gameNodes.workbench.lastRun') }}</summary>
              <p class="hint">{{ node.params.gameAudioReport }}</p>
            </details>
          </div>
        </aside>

        <!-- Main Interactive Stage -->
        <main class="workbench-stage">
          <!-- Stage 2: game.audioDsp -->
          <template v-if="node.typeId === 'game.audioDsp'">
            <div class="stage-toolbar">
              <div class="audition-controls">
                <template v-if="(node.params.gameAudioDspMode ?? 'loop_bgm') === 'sfx_variants'">
                  <button type="button" class="secondary-btn" @click="triggerRapidFire('raw')">
                    {{ t('gameNodes.audioDsp.rapidFireRawBtn') }}
                  </button>
                  <button type="button" class="action-btn" @click="triggerRapidFire('pool')">
                    {{ t('gameNodes.audioDsp.rapidFirePoolBtn') }}
                  </button>
                </template>
                <template v-else>
                  <button
                    v-if="node.params.gameAudioDspMode === 'bgm_intro_loop'"
                    type="button"
                    class="action-btn"
                    @click="auditionIntroToLoop"
                  >
                    {{ t('gameNodes.audioDsp.playIntroLoopBtn') }}
                  </button>
                  <button type="button" class="action-btn" @click="auditionLoopSeam">
                    {{ t('gameNodes.audioDsp.loopSeamBtn') }}
                  </button>
                </template>
                <button type="button" class="secondary-btn" @click="downloadMasterWav">
                  {{ t('gameNodes.audioDsp.downloadWavBtn') }}
                </button>
                <button type="button" class="secondary-btn" @click="stopWebAudioPlayback">
                  {{ t('gameNodes.audioDsp.stopAudioBtn') }}
                </button>
              </div>
            </div>

            <div class="audio-stage-body">
              <!-- Dual Waveform & Silence Trim / Loop Crossfade Visualizer -->
              <div class="waveform-compare-card">
                <div class="waveform-lane-head">
                  <span class="section-title">{{ t('gameNodes.audioDsp.waveformTitle') }}</span>
                  <span class="spec-badge">
                    {{
                      upstreamDecodedAudio
                        ? `${t('gameNodes.audioDsp.sourceUpstreamBadge')}${upstreamDecodedAudio.sourceLabel}`
                        : t('gameNodes.audioDsp.sourceSynthBadge')
                    }}
                  </span>
                </div>

                <div class="waveform-lane">
                  <div class="waveform-lane-head">
                    <span>{{ t('gameNodes.audioDsp.sourceWaveformLabel') }}</span>
                    <div class="waveform-metrics">
                      <span>{{ rawWaveformAnalysis.durationSec }}s</span>
                      <span
                        >{{ t('gameNodes.workbench.peak') }}
                        {{ rawWaveformAnalysis.peakDb }} dB</span
                      >
                      <span v-if="(node.params.gameAudioDspMode ?? 'loop_bgm') === 'sfx_variants'">
                        {{ t('gameNodes.workbench.trim') }} −{{
                          rawWaveformAnalysis.trimmedLeadMs
                        }}ms / −{{ rawWaveformAnalysis.trimmedTailMs }}ms
                      </span>
                    </div>
                  </div>
                  <svg class="waveform-svg" viewBox="0 0 600 84" preserveAspectRatio="none">
                    <line x1="0" y1="42" x2="600" y2="42" class="wf-center-line" />
                    <template
                      v-if="(node.params.gameAudioDspMode ?? 'loop_bgm') === 'sfx_variants'"
                    >
                      <rect
                        x="0"
                        y="0"
                        :width="Math.max(0, rawWaveformAnalysis.trimStartRatio * 600)"
                        height="84"
                        class="wf-trim-zone"
                      />
                      <rect
                        :x="Math.min(600, rawWaveformAnalysis.trimEndRatio * 600)"
                        y="0"
                        :width="Math.max(0, (1 - rawWaveformAnalysis.trimEndRatio) * 600)"
                        height="84"
                        class="wf-trim-zone"
                      />
                      <line
                        :x1="rawWaveformAnalysis.trimStartRatio * 600"
                        y1="0"
                        :x2="rawWaveformAnalysis.trimStartRatio * 600"
                        y2="84"
                        class="wf-cut-line"
                      />
                      <line
                        :x1="rawWaveformAnalysis.trimEndRatio * 600"
                        y1="0"
                        :x2="rawWaveformAnalysis.trimEndRatio * 600"
                        y2="84"
                        class="wf-cut-line"
                      />
                    </template>
                    <rect
                      v-for="(b, idx) in rawWaveformAnalysis.buckets"
                      :key="`raw-${idx}`"
                      :x="idx * 5 + 1"
                      :y="42 - Math.max(1, Math.abs(b.max) * 38)"
                      width="3"
                      :height="Math.max(2, (Math.abs(b.max) + Math.abs(b.min)) * 38)"
                      rx="1"
                      class="wf-bar raw"
                    />
                  </svg>
                </div>

                <div class="waveform-lane">
                  <div class="waveform-lane-head">
                    <span>{{ t('gameNodes.audioDsp.processedWaveformLabel') }}</span>
                    <div class="waveform-metrics">
                      <span>{{ processedWaveformAnalysis.durationSec }}s</span>
                      <span
                        >{{ t('gameNodes.workbench.peak') }}
                        {{ processedWaveformAnalysis.peakDb }} dB</span
                      >
                      <span>RMS: {{ processedWaveformAnalysis.rmsDb }} dB</span>
                    </div>
                  </div>
                  <svg class="waveform-svg" viewBox="0 0 600 84" preserveAspectRatio="none">
                    <line x1="0" y1="42" x2="600" y2="42" class="wf-center-line" />
                    <rect
                      v-if="(node.params.gameAudioDspMode ?? 'loop_bgm') === 'loop_bgm'"
                      :x="Math.max(0, 600 - loopCrossfadeWidthPx)"
                      y="0"
                      :width="loopCrossfadeWidthPx"
                      height="84"
                      class="wf-loop-zone"
                    />
                    <rect
                      v-for="(b, idx) in processedWaveformAnalysis.buckets"
                      :key="`proc-${idx}`"
                      :x="idx * 5 + 1"
                      :y="42 - Math.max(1, Math.abs(b.max) * 38)"
                      width="3"
                      :height="Math.max(2, (Math.abs(b.max) + Math.abs(b.min)) * 38)"
                      rx="1"
                      class="wf-bar processed"
                    />
                  </svg>
                </div>
              </div>

              <!-- 8-Band Octave Spectrum Analyzer & LUFS Loudness Meter + 3D Spatial Audition Deck -->
              <details class="settings-group">
                <summary>{{ t('gameNodes.workbench.audioAnalysis') }}</summary>
                <div class="settings-content">
                  <div class="audio-pro-grid">
                    <div class="waveform-compare-card">
                      <div class="waveform-lane-head">
                        <span class="section-title">{{
                          t('gameNodes.audioDsp.spectrumTitle')
                        }}</span>
                        <div class="waveform-metrics">
                          <span
                            >LUFS: <b>{{ processedSpectrumAnalysis.lufsIntegrated }}</b></span
                          >
                          <span>
                            {{ t('gameNodes.audioDsp.crestFactorLabel') }}:
                            <b>{{ processedSpectrumAnalysis.crestFactorDb }} dB</b>
                          </span>
                        </div>
                      </div>
                      <div class="spectrum-bars-row">
                        <div
                          v-for="(band, idx) in processedSpectrumAnalysis.bands"
                          :key="band.label"
                          class="spectrum-col"
                        >
                          <div class="spectrum-bar-pair">
                            <div
                              class="spec-bar raw"
                              :style="{
                                height: `${Math.round((rawSpectrumAnalysis.bands[idx]?.level ?? 0.05) * 100)}%`
                              }"
                              :title="`Raw ${band.label}Hz: ${rawSpectrumAnalysis.bands[idx]?.db ?? -72} dB`"
                            />
                            <div
                              class="spec-bar processed"
                              :style="{ height: `${Math.round(band.level * 100)}%` }"
                              :title="`Processed ${band.label}Hz: ${band.db} dB`"
                            />
                          </div>
                          <span class="spec-freq-label">{{ band.label }}</span>
                        </div>
                      </div>
                    </div>

                    <div class="waveform-compare-card">
                      <div class="waveform-lane-head">
                        <span class="section-title">{{
                          t('gameNodes.audioDsp.spatialTitle')
                        }}</span>
                        <span class="spec-badge">
                          {{ audioSpatialDistance }}m · Pan
                          {{ audioSpatialPan >= 0 ? `+${audioSpatialPan}` : audioSpatialPan }} · Occ
                          {{ Math.round(audioSpatialOcclusion * 100) }}%
                        </span>
                      </div>
                      <div class="spatial-sliders">
                        <label class="inline-slider">
                          <span>{{ t('gameNodes.audioDsp.spatialDistance') }}</span>
                          <input
                            v-model.number="audioSpatialDistance"
                            type="range"
                            min="1"
                            max="50"
                            step="1"
                          />
                          <b>{{ audioSpatialDistance }}m</b>
                        </label>
                        <label class="inline-slider">
                          <span>{{ t('gameNodes.audioDsp.spatialPan') }}</span>
                          <input
                            v-model.number="audioSpatialPan"
                            type="range"
                            min="-1"
                            max="1"
                            step="0.1"
                          />
                          <b>{{ audioSpatialPan.toFixed(1) }}</b>
                        </label>
                        <label class="inline-slider">
                          <span>{{ t('gameNodes.audioDsp.spatialOcclusion') }}</span>
                          <input
                            v-model.number="audioSpatialOcclusion"
                            type="range"
                            min="0"
                            max="0.95"
                            step="0.05"
                          />
                          <b>{{ Math.round(audioSpatialOcclusion * 100) }}%</b>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              </details>
              <!-- SFX Variant Matrix Cards with Live Single-Variant Audition & Download -->
              <div v-if="node.params.gameAudioDspMode === 'sfx_variants'" class="sfx-matrix-panel">
                <div class="section-title">{{ t('gameNodes.workbench.sfxMatrixTitle') }}</div>
                <div class="sfx-variant-cards">
                  <div v-for="v in sfxVariantsPlan" :key="v.variantId" class="sfx-card">
                    <div class="sfx-card-head">
                      <b>Variant #{{ v.index + 1 }} ({{ v.variantId }})</b>
                      <div class="tab-pills">
                        <button
                          type="button"
                          class="mini-play-btn"
                          @click="playSingleVariant(v.index)"
                        >
                          {{ t('gameNodes.audioDsp.playVariantBtn') }}
                        </button>
                        <button
                          type="button"
                          class="mini-play-btn"
                          @click="downloadVariantWav(v.index, v.variantId)"
                        >
                          {{ t('gameNodes.audioDsp.downloadWavBtn') }}
                        </button>
                      </div>
                    </div>
                    <div class="sfx-metrics">
                      <span>
                        Pitch:
                        {{ v.semitoneOffset >= 0 ? `+${v.semitoneOffset}` : v.semitoneOffset }} st
                      </span>
                      <span>Speed: {{ v.tempoRatio }}x</span>
                      <span>
                        Gain: {{ v.volumeGainDb >= 0 ? `+${v.volumeGainDb}` : v.volumeGainDb }} dB
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Engine Audio Randomizer Container Exporter -->
              <details class="settings-group">
                <summary>{{ t('gameNodes.workbench.engineExport') }}</summary>
                <div class="settings-content">
                  <div class="engine-export-panel">
                    <div class="engine-export-head">
                      <div class="tab-pills">
                        <button
                          type="button"
                          class="tab-pill"
                          :class="{ active: audioEngineTab === 'godot' }"
                          @click="audioEngineTab = 'godot'"
                        >
                          Godot 4 (.tres)
                        </button>
                        <button
                          type="button"
                          class="tab-pill"
                          :class="{ active: audioEngineTab === 'unity' }"
                          @click="audioEngineTab = 'unity'"
                        >
                          Unity (.json)
                        </button>
                        <button type="button" class="secondary-btn" @click="copyAudioEngineConfig">
                          {{
                            audioConfigCopied
                              ? t('gameNodes.audioDsp.copiedHint')
                              : t('gameNodes.audioDsp.copyConfigBtn')
                          }}
                        </button>
                      </div>
                    </div>
                    <pre class="code-viewer compact">{{ activeAudioEngineExportCode }}</pre>
                  </div>
                </div>
              </details>
              <div v-if="hostId" class="output-preview-wrap">
                <GraphNodeOutputPreview :node="node" :host-id="hostId" />
              </div>
            </div>
          </template>
        </main>
      </div>
    </template>
  </div>
  <div v-else class="dive-view empty-stage">
    {{ t('graph.inspector.node.empty') }}
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import MachinationsStudio from './machinations/MachinationsStudio.vue'
import EconomyModelStudio from './machinations/economy/EconomyModelStudio.vue'
import BuildStudio from './machinations/build/BuildStudio.vue'
import NumericalStudio from './machinations/NumericalStudio.vue'
import {
  analyzeAudioWaveformAndTrim,
  analyzeOctaveSpectrumPcm,
  applyAudioShaperPcm,
  applyEqualPowerLoopCrossfadePcm,
  applyGameAudioEnvironmentFxPcm,
  applySpatialAuditionPcm,
  decodeWavBytesToPcm,
  encodePcmToWavDataUrl,
  exportGodotAudioStreamRandomizerTres,
  exportUnityAudioRandomContainerJson,
  normalizePeakPcm,
  planSfxVariantMatrix,
  resamplePitchShiftPcm,
  splitBgmIntroAndSeamlessLoop,
  synthesizeGameSeedPcm,
  trimSilencePcm,
  type GameAudioEnvironmentFx,
  type GameAudioSynthPreset
} from '@shared/gameAssets'
import { isGameProductionNode, type GraphNode, type GraphNodeParams } from '@shared/graph'
import GraphNodeRunControl from '../GraphNodeRunControl.vue'
import GraphNodeOutputPreview from '../GraphNodeOutputPreview.vue'
import { useStudioI18n } from '../../composables/useStudioI18n'
import { useGraphNodeRun } from '../../composables/useGraphNodeRun'
import { editorDiveKey } from '../../features/graph/model/editorDive'
import { graphEditorHosts } from '../../features/graph/model/graphEditorHosts'
import { resolveAssetPreviewUrl } from '../../features/media/assetUrlCache'

const props = defineProps<{
  frameKey?: string
  hostId?: string
  nodeId?: string
}>()

const { t, graphTypeLabel } = useStudioI18n()
const editorDive = inject(editorDiveKey, null)

const activeNodeId = ref(props.nodeId?.trim() || '')
watch(
  () => props.nodeId,
  (next) => {
    if (next?.trim()) activeNodeId.value = next.trim()
  },
  { immediate: true }
)

const hostId = computed(() => props.hostId?.trim() || '')

const node = computed((): GraphNode | null => {
  void graphEditorHosts.revision.value
  if (!hostId.value || !activeNodeId.value) return null
  const current = graphEditorHosts.getNode(hostId.value, activeNodeId.value)
  return current && isGameProductionNode(current) ? current : null
})

const { runStatus, isGraphRunning, blocked, toggleRun } = useGraphNodeRun(node, hostId)

const typeLabel = computed(() => (node.value?.typeId ? graphTypeLabel(node.value.typeId) : ''))

const localTitle = ref('')
watch(
  node,
  (current) => {
    localTitle.value = current?.title?.trim() || ''
  },
  { immediate: true }
)

function persistTitle(): void {
  if (!node.value || !hostId.value) return
  graphEditorHosts.updateNode(hostId.value, node.value.id, {}, localTitle.value.trim())
  graphEditorHosts.bumpRevision()
}

const workbenchHeader = ref<HTMLElement | null>(null)
const paramsVisible = ref(true)
const compact = ref(false)

function toggleParams(): void {
  paramsVisible.value = !paramsVisible.value
}
function closeOverlay(): void {
  if (compact.value) paramsVisible.value = false
}
watch(workbenchHeader, (root, _, onCleanup) => {
  if (!root) return
  const observer = new ResizeObserver(([entry]) => {
    if (!entry) return
    const narrow = entry.target.getBoundingClientRect().width < 760
    if (narrow !== compact.value) paramsVisible.value = !narrow
    compact.value = narrow
  })
  observer.observe(root)
  onCleanup(() => observer.disconnect())
})

function patchParams(patch: Partial<GraphNodeParams>): void {
  if (!node.value || !hostId.value) return
  graphEditorHosts.updateNode(hostId.value, node.value.id, patch)
  graphEditorHosts.bumpRevision()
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

function onClose(): void {
  if (editorDive) void editorDive.popTo(Math.max(-1, editorDive.frames.length - 2))
}

// --- 2. game.audioDsp stage state, Spectrum/LUFS Analyzer & 3D Spatial Audition ---
const audioVariantCount = computed(() =>
  Math.max(2, Math.min(8, Math.round(Number(node.value?.params.gameAudioVariantCount ?? 4))))
)
const audioPitchSpread = computed(() =>
  Math.max(0.4, Math.min(5.0, Number(node.value?.params.gameAudioPitchSpread ?? 2.0)))
)
const audioTrimThresholdDb = computed(() =>
  Math.max(-65, Math.min(-20, Number(node.value?.params.gameAudioTrimThresholdDb ?? -42)))
)
const audioCrossfadeSec = computed(() =>
  Math.max(0.2, Math.min(5.0, Number(node.value?.params.gameAudioCrossfadeSec ?? 1.5)))
)
const audioEnvFx = computed<GameAudioEnvironmentFx>(
  () => (node.value?.params.gameAudioEnvFx ?? 'none') as GameAudioEnvironmentFx
)
const audioNormalize = computed(() => node.value?.params.gameAudioNormalize !== false)
const audioHighPassHz = computed(() =>
  Math.max(0, Math.min(1200, Number(node.value?.params.gameAudioHighPassHz ?? 0)))
)
const audioLowPassHz = computed(() =>
  Math.max(800, Math.min(20000, Number(node.value?.params.gameAudioLowPassHz ?? 20000)))
)
const audioReleaseTighten = computed(() =>
  Math.max(0, Math.min(0.95, Number(node.value?.params.gameAudioReleaseTighten ?? 0)))
)

const audioSpatialDistance = ref(1)
const audioSpatialPan = ref(0)
const audioSpatialOcclusion = ref(0)

const upstreamDecodedAudio = ref<{
  channels: Float32Array[]
  sampleRate: number
  sourceLabel: string
} | null>(null)

function decodeBase64DataUrlToBytes(dataUrl: string): Uint8Array | null {
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx < 0) return null
  const b64 = dataUrl.slice(commaIdx + 1).trim()
  if (!b64) return null
  try {
    if (typeof atob === 'function') {
      const bin = atob(b64)
      const out = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
      return out
    }
  } catch {
    return null
  }
  return null
}

watch(
  () =>
    [node.value?.id, node.value?.typeId, hostId.value, graphEditorHosts.revision.value] as const,
  async () => {
    const current = node.value
    if (!current || current.typeId !== 'game.audioDsp' || !hostId.value) {
      upstreamDecodedAudio.value = null
      return
    }
    const edges = graphEditorHosts.listIncomingEdges(hostId.value, current.id)
    for (const edge of edges) {
      const srcNode = graphEditorHosts.getNode(hostId.value, edge.sourceNodeId)
      if (!srcNode) continue
      const voices = srcNode.params.generatedVoices ?? []
      for (const rawVoice of voices) {
        const voice = rawVoice as { dataUrl?: string; relativePath?: string; title?: string }
        let url = voice.dataUrl?.trim() || ''
        if (!url && voice.relativePath?.trim()) {
          try {
            url = (await resolveAssetPreviewUrl(voice.relativePath.trim())) || ''
          } catch {
            url = ''
          }
        }
        if (!url) continue
        if (url.startsWith('data:audio/')) {
          const bytes = decodeBase64DataUrlToBytes(url)
          if (bytes) {
            const decoded = decodeWavBytesToPcm(bytes)
            if (decoded && decoded.channels[0]?.length) {
              upstreamDecodedAudio.value = {
                channels: decoded.channels,
                sampleRate: decoded.sampleRate,
                sourceLabel: srcNode.title || voice.title || 'Upstream WAV'
              }
              return
            }
          }
        }
        try {
          const resp = await fetch(url)
          const buf = await resp.arrayBuffer()
          const wav = decodeWavBytesToPcm(new Uint8Array(buf))
          if (wav && wav.channels[0]?.length) {
            upstreamDecodedAudio.value = {
              channels: wav.channels,
              sampleRate: wav.sampleRate,
              sourceLabel: srcNode.title || voice.title || 'Upstream WAV'
            }
            return
          }
          const Ctx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
          if (Ctx) {
            const tmpCtx = new Ctx()
            try {
              const audioBuf = await tmpCtx.decodeAudioData(buf.slice(0))
              upstreamDecodedAudio.value = {
                channels: [new Float32Array(audioBuf.getChannelData(0))],
                sampleRate: audioBuf.sampleRate,
                sourceLabel: srcNode.title || voice.title || 'Upstream Audio'
              }
              return
            } finally {
              void tmpCtx.close().catch(() => {})
            }
          }
        } catch {
          // ignore and try next
        }
      }
    }
    upstreamDecodedAudio.value = null
  },
  { immediate: true }
)

const sfxVariantsPlan = computed(() =>
  planSfxVariantMatrix({
    count: audioVariantCount.value,
    pitchSpreadSemitones: audioPitchSpread.value,
    tempoSpread: 0.08
  })
)

let lastSynthAudioKey = ''
let lastSynthAudioResult: ReturnType<typeof synthesizeGameSeedPcm> | null = null

const liveRawAudioBuffer = computed(() => {
  if (upstreamDecodedAudio.value && upstreamDecodedAudio.value.channels[0]?.length) {
    return upstreamDecodedAudio.value
  }
  const mode = node.value?.params.gameAudioDspMode ?? 'loop_bgm'
  const preset = (node.value?.params.gameAudioSynthPreset ??
    (mode === 'loop_bgm' ? 'chiptune_bgm' : 'sword_slash')) as GameAudioSynthPreset
  const durationScale = Math.max(
    0.3,
    Math.min(2.5, Number(node.value?.params.gameAudioSynthDuration ?? 1.0))
  )
  const basePitchSemitones = Math.max(
    -12,
    Math.min(12, Number(node.value?.params.gameAudioBasePitch ?? 0))
  )
  const key = `${preset}|${durationScale}|${basePitchSemitones}`
  if (lastSynthAudioResult && key === lastSynthAudioKey) {
    return lastSynthAudioResult
  }
  lastSynthAudioKey = key
  lastSynthAudioResult = synthesizeGameSeedPcm(preset, 22050, {
    durationScale,
    basePitchSemitones
  })
  return lastSynthAudioResult
})

const liveProcessedPrimaryChannel = computed(() => {
  const raw = liveRawAudioBuffer.value.channels[0] ?? new Float32Array(0)
  const sr = liveRawAudioBuffer.value.sampleRate
  const mode = node.value?.params.gameAudioDspMode ?? 'loop_bgm'
  let stage: Float32Array
  if (mode === 'loop_bgm') {
    stage = applyEqualPowerLoopCrossfadePcm(raw, sr, audioCrossfadeSec.value)
  } else {
    stage = trimSilencePcm(raw, sr, { thresholdDb: audioTrimThresholdDb.value })
  }
  const shaped = applyAudioShaperPcm(stage, sr, {
    highPassHz: audioHighPassHz.value,
    lowPassHz: audioLowPassHz.value,
    releaseTighten: mode === 'sfx_variants' ? audioReleaseTighten.value : 0
  })
  const withFx =
    audioEnvFx.value !== 'none'
      ? applyGameAudioEnvironmentFxPcm(shaped, sr, audioEnvFx.value)
      : shaped
  return audioNormalize.value ? normalizePeakPcm(withFx, -1.0) : withFx
})

const rawWaveformAnalysis = computed(() =>
  analyzeAudioWaveformAndTrim(
    liveRawAudioBuffer.value.channels[0] ?? new Float32Array(0),
    liveRawAudioBuffer.value.sampleRate,
    120,
    audioTrimThresholdDb.value
  )
)

const processedWaveformAnalysis = computed(() =>
  analyzeAudioWaveformAndTrim(
    liveProcessedPrimaryChannel.value,
    liveRawAudioBuffer.value.sampleRate,
    120,
    audioTrimThresholdDb.value
  )
)

const rawSpectrumAnalysis = computed(() =>
  analyzeOctaveSpectrumPcm(
    liveRawAudioBuffer.value.channels[0] ?? new Float32Array(0),
    liveRawAudioBuffer.value.sampleRate
  )
)

const processedSpectrumAnalysis = computed(() =>
  analyzeOctaveSpectrumPcm(liveProcessedPrimaryChannel.value, liveRawAudioBuffer.value.sampleRate)
)

const loopCrossfadeWidthPx = computed(() => {
  const dur = Math.max(0.2, processedWaveformAnalysis.value.durationSec)
  const ratio = Math.min(0.45, audioCrossfadeSec.value / dur)
  return Math.round(ratio * 600)
})

let activeAudioCtx: AudioContext | null = null
let rapidFireTimers: Array<ReturnType<typeof setTimeout>> = []

function stopWebAudioPlayback(): void {
  for (const tId of rapidFireTimers) clearTimeout(tId)
  rapidFireTimers = []
  if (activeAudioCtx) {
    void activeAudioCtx.close().catch(() => {})
    activeAudioCtx = null
  }
}

onBeforeUnmount(() => {
  stopWebAudioPlayback()
})

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctx) return null
  stopWebAudioPlayback()
  activeAudioCtx = new Ctx()
  return activeAudioCtx
}

function playPcmSamples(
  ctx: AudioContext,
  samples: Float32Array,
  sampleRate: number,
  options?: { loop?: boolean; offsetSec?: number }
): void {
  if (samples.length === 0) return
  const spatialized = applySpatialAuditionPcm(samples, sampleRate, {
    distanceMeters: audioSpatialDistance.value,
    occlusion: audioSpatialOcclusion.value
  })
  const buf = ctx.createBuffer(1, spatialized.length, sampleRate)
  buf.copyToChannel(new Float32Array(spatialized), 0)
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.loop = Boolean(options?.loop)
  if (typeof ctx.createStereoPanner === 'function' && Math.abs(audioSpatialPan.value) > 0.01) {
    const panner = ctx.createStereoPanner()
    panner.pan.value = Math.max(-1, Math.min(1, audioSpatialPan.value))
    src.connect(panner)
    panner.connect(ctx.destination)
  } else {
    src.connect(ctx.destination)
  }
  src.start(0, Math.max(0, options?.offsetSec ?? 0))
}

function buildVariantSamples(variantIndex: number): { samples: Float32Array; sampleRate: number } {
  const raw = liveRawAudioBuffer.value.channels[0] ?? new Float32Array(0)
  const sr = liveRawAudioBuffer.value.sampleRate
  const trimmed = trimSilencePcm(raw, sr, { thresholdDb: audioTrimThresholdDb.value })
  const shaped = applyAudioShaperPcm(trimmed, sr, {
    highPassHz: audioHighPassHz.value,
    lowPassHz: audioLowPassHz.value,
    releaseTighten: audioReleaseTighten.value
  })
  const spec = sfxVariantsPlan.value[variantIndex] ?? sfxVariantsPlan.value[0]
  const shifted = spec
    ? resamplePitchShiftPcm(shaped, spec.semitoneOffset, spec.trebleGainDb)
    : shaped
  const withFx =
    audioEnvFx.value !== 'none'
      ? applyGameAudioEnvironmentFxPcm(shifted, sr, audioEnvFx.value)
      : shifted
  const finalSamples = audioNormalize.value ? normalizePeakPcm(withFx, -1.0) : withFx
  return { samples: finalSamples, sampleRate: sr }
}

function playSingleVariant(variantIndex: number): void {
  const ctx = ensureAudioContext()
  if (!ctx) return
  const { samples, sampleRate } = buildVariantSamples(variantIndex)
  playPcmSamples(ctx, samples, sampleRate)
}

function downloadDataUrlFile(dataUrl: string, filename: string): void {
  if (!dataUrl || typeof document === 'undefined') return
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = filename.replace(/[\\/:*?"<>|]+/g, '_')
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

function downloadMasterWav(): void {
  const samples = liveProcessedPrimaryChannel.value
  const sr = liveRawAudioBuffer.value.sampleRate
  if (!samples.length) return
  const dataUrl = encodePcmToWavDataUrl([samples], sr)
  const stem = (node.value?.title?.trim() || 'game_audio_master').replace(/\s+/g, '_')
  downloadDataUrlFile(dataUrl, `${stem}.wav`)
}

function downloadVariantWav(variantIndex: number, variantId: string): void {
  const { samples, sampleRate } = buildVariantSamples(variantIndex)
  if (!samples.length) return
  const dataUrl = encodePcmToWavDataUrl([samples], sampleRate)
  const stem = (node.value?.title?.trim() || 'sfx').replace(/\s+/g, '_')
  downloadDataUrlFile(dataUrl, `${stem}_${variantId}.wav`)
}

function triggerRapidFire(kind: 'raw' | 'pool'): void {
  const ctx = ensureAudioContext()
  if (!ctx) return
  const raw = liveRawAudioBuffer.value.channels[0] ?? new Float32Array(0)
  const sr = liveRawAudioBuffer.value.sampleRate
  const trimmedRaw = trimSilencePcm(raw, sr, { thresholdDb: audioTrimThresholdDb.value })
  const count = sfxVariantsPlan.value.length
  let lastIdx = -1
  for (let burst = 0; burst < 6; burst++) {
    const timer = setTimeout(() => {
      if (!activeAudioCtx || activeAudioCtx !== ctx) return
      if (kind === 'raw') {
        playPcmSamples(ctx, trimmedRaw, sr)
      } else {
        let pick = Math.floor(Math.random() * count)
        if (count > 1 && pick === lastIdx) pick = (pick + 1) % count
        lastIdx = pick
        const { samples, sampleRate } = buildVariantSamples(pick)
        playPcmSamples(ctx, samples, sampleRate)
      }
    }, burst * 135)
    rapidFireTimers.push(timer)
  }
}

function auditionLoopSeam(): void {
  const ctx = ensureAudioContext()
  if (!ctx) return
  const samples = liveProcessedPrimaryChannel.value
  const sr = liveRawAudioBuffer.value.sampleRate
  const dur = samples.length / sr
  const offsetSec = Math.max(0, dur - 2.0)
  playPcmSamples(ctx, samples, sr, { loop: true, offsetSec })
}

function auditionIntroToLoop(): void {
  const ctx = ensureAudioContext()
  if (!ctx) return
  const raw = liveProcessedPrimaryChannel.value
  const sr = liveRawAudioBuffer.value.sampleRate
  const introSec = Math.max(0.4, Math.min(12, Number(node.value?.params.gameAudioIntroSec ?? 2.0)))
  const split = splitBgmIntroAndSeamlessLoop(raw, sr, {
    introSec,
    crossfadeSec: audioCrossfadeSec.value
  })
  playPcmSamples(ctx, split.introSamples, sr, { loop: false })
  const timer = setTimeout(
    () => {
      if (!activeAudioCtx || activeAudioCtx !== ctx) return
      playPcmSamples(ctx, split.loopSamples, sr, { loop: true })
    },
    Math.max(100, Math.round(split.introDurationSec * 1000))
  )
  rapidFireTimers.push(timer)
}

const audioEngineTab = ref<'godot' | 'unity'>('godot')
const audioConfigCopied = ref(false)

const activeAudioEngineExportCode = computed(() => {
  const voices = node.value?.params.generatedVoices ?? []
  const paths =
    voices.length > 0
      ? voices.map((v) => v.relativePath || 'Assets/GameAudio/sfx.wav')
      : sfxVariantsPlan.value.map((v) => `Assets/GameAudio/sfx_${v.variantId}.wav`)
  const name = (node.value?.title?.trim() || 'SFX_RandomPool').replace(/\s+/g, '_')
  if (audioEngineTab.value === 'godot') {
    return exportGodotAudioStreamRandomizerTres({
      resourceName: name,
      variantPaths: paths,
      pitchSpreadSemitones: audioPitchSpread.value
    })
  }
  return exportUnityAudioRandomContainerJson({
    containerName: name,
    variantPaths: paths,
    pitchSpreadSemitones: audioPitchSpread.value
  })
})

function copyAudioEngineConfig(): void {
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    void navigator.clipboard.writeText(activeAudioEngineExportCode.value)
    audioConfigCopied.value = true
    setTimeout(() => {
      audioConfigCopied.value = false
    }, 1800)
  }
}
</script>

<style scoped>
.game-workbench-dive {
  --panel: var(--bg-panel);
  min-width: 0;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg);
  color: var(--text);
}

.workbench-header,
.header-right,
.back-btn,
.sidebar-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
}
.workbench-header {
  flex: none;
  min-height: 44px;
  padding: 0 12px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border);
}
.header-right {
  margin-left: auto;
}
.header-right :deep(.node-run-btn:not(.compact)) {
  width: auto;
  height: 30px;
  padding: 0 10px;
  border-radius: 6px;
  white-space: nowrap;
}
.back-btn,
.sidebar-toggle,
.title-input {
  border: 1px solid transparent;
  color: var(--text);
  border-radius: 6px;
  background: transparent;
  height: 30px;
}
.back-btn,
.sidebar-toggle {
  flex-shrink: 0;
  padding: 0 6px;
  font-size: 12px;
  cursor: pointer;
}
.sidebar-toggle {
  color: var(--text-muted);
}
.sidebar-toggle[aria-expanded='true'] {
  background: var(--bg-elevated);
  color: var(--text);
}
.title-input {
  width: min(340px, 40%);
  min-width: 0;
  text-overflow: ellipsis;
  font-size: 13px;
  font-weight: 600;
  padding: 0 6px;
}
.back-btn:hover,
.sidebar-toggle:hover,
.title-input:hover,
.title-input:focus {
  background: var(--bg-hover);
}
.tab-pill {
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
}
.tab-pill:hover {
  background: var(--bg-hover);
  color: var(--text);
}
.tab-pill.active {
  background: color-mix(in srgb, var(--accent) 13%, var(--panel));
  color: color-mix(in srgb, var(--accent) 70%, var(--text));
  font-weight: 600;
}
.workbench-body {
  display: grid;
  position: relative;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.workbench-body.show-params:not(.compact) {
  grid-template-columns: clamp(250px, 22%, 300px) minmax(0, 1fr);
}
.workbench-sidebar {
  padding: 16px;
  border-right: 1px solid var(--border);
  background: var(--bg-panel);
  overflow: auto;
}
.compact .workbench-sidebar {
  position: absolute;
  inset: 0 auto 0 0;
  z-index: 5;
  width: min(280px, 90%);
  box-sizing: border-box;
}
.sidebar-scrim {
  position: absolute;
  inset: 0;
  z-index: 4;
  background: var(--overlay);
  border: none;
}
.settings-group {
  min-width: 0;
  border-top: 1px solid var(--border);
  font-size: 12px;
}
.settings-group summary {
  cursor: pointer;
  padding: 10px 0;
  color: var(--text-muted);
  font-weight: 600;
}
.settings-group summary:hover,
.settings-group[open] summary {
  color: var(--text);
}
.settings-group .hint {
  overflow-wrap: anywhere;
}
.settings-content,
.param-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 14px;
}
.param-card .settings-group + .settings-group {
  margin-top: -10px;
}
.param-card .settings-group[open] {
  padding-bottom: 10px;
}
.section-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-muted);
  line-height: 1.45;
}

.field {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.field input,
.field select,
.inline-slider select {
  min-width: 0;
  max-width: 100%;
  text-overflow: ellipsis;
  padding: 6px 8px;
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

.action-btn,
.secondary-btn {
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--accent) 36%, transparent);
  background: color-mix(in srgb, var(--accent) 16%, var(--panel));
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.secondary-btn {
  border-color: color-mix(in srgb, var(--border) 82%, transparent);
  background: color-mix(in srgb, var(--panel) 88%, transparent);
}

.slider-head b {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.slider-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.slider-head {
  display: flex;
  gap: 8px;
  justify-content: space-between;
  font-size: 12px;
}

.check-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  cursor: pointer;
}

.spec-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 32%, transparent);
  white-space: nowrap;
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

.workbench-stage {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 10px 16px;
  gap: 16px;
}

.stage-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding-bottom: 5px;
  border-bottom: 1px solid color-mix(in srgb, var(--border) 72%, transparent);
  flex-shrink: 0;
}

.stage-title {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.25;
}

.tab-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stage-content {
  flex: 1;
  min-height: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding: 0;
}

.source-pill {
  font-size: 11px;
  padding: 4px 8px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--panel) 92%, transparent);
  border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
  color: var(--text-muted);
}

.source-pill.upstream {
  background: color-mix(in srgb, var(--accent) 16%, var(--panel));
  border-color: color-mix(in srgb, var(--accent) 42%, transparent);
  color: var(--text);
}

.sfx-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--panel) 90%, transparent);
  border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
}

.sfx-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  min-width: 0;
}

.sfx-card-head b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.audio-stage-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex-shrink: 0;
}

.audition-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.waveform-compare-card,
.engine-export-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--panel) 90%, transparent);
  border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
}

.waveform-lane {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.waveform-lane-head,
.engine-export-head {
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
}

.waveform-metrics {
  flex-wrap: wrap;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 11px;
  color: var(--text-muted);
}

.waveform-svg {
  width: 100%;
  height: 84px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--bg) 88%, transparent);
  border: 1px solid color-mix(in srgb, var(--border) 75%, transparent);
}

.wf-center-line {
  stroke: color-mix(in srgb, var(--border) 80%, transparent);
  stroke-width: 1;
}

.wf-trim-zone {
  fill: color-mix(in srgb, var(--danger, var(--accent)) 18%, transparent);
}

.wf-loop-zone {
  fill: color-mix(in srgb, var(--accent) 18%, transparent);
}

.wf-cut-line {
  stroke: var(--accent);
  stroke-width: 1.5;
  stroke-dasharray: 3 3;
}

.wf-bar.raw {
  fill: color-mix(in srgb, var(--text-muted) 75%, transparent);
}

.wf-bar.processed {
  fill: var(--accent);
}

.mini-play-btn {
  padding: 3px 8px;
  border-radius: 5px;
  border: 1px solid color-mix(in srgb, var(--accent) 42%, transparent);
  background: color-mix(in srgb, var(--accent) 16%, var(--panel));
  color: var(--text);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.code-viewer.compact {
  min-height: 160px;
  max-height: 220px;
}

.sfx-matrix-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sfx-variant-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 10px;
}

.sfx-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 11px;
  color: var(--text-muted);
}

.code-viewer {
  width: 100%;
  flex: 1;
  min-height: 360px;
  margin: 0;
  padding: 12px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--panel) 92%, transparent);
  border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
  color: var(--text);
  font-size: 12px;
  line-height: 1.45;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.empty-stage {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 13px;
  text-align: center;
  padding: 24px;
}

.audio-pro-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(330px, 100%), 1fr));
  gap: 12px;
}

.spectrum-bars-row {
  overflow-x: auto;
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 8px;
  height: 112px;
  align-items: flex-end;
  padding: 10px 8px 4px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--bg) 88%, transparent);
  border: 1px solid color-mix(in srgb, var(--border) 75%, transparent);
}

.spectrum-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  height: 100%;
  gap: 5px;
}

.spectrum-bar-pair {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 3px;
  width: 100%;
  flex: 1;
}

.spec-bar {
  width: 9px;
  border-radius: 3px 3px 0 0;
  transition: height 0.16s ease;
}

.spec-bar.raw {
  background: color-mix(in srgb, var(--text-muted) 65%, transparent);
}

.spec-bar.processed {
  background: var(--accent);
}

.spec-freq-label {
  font-size: 10px;
  color: var(--text-muted);
}

.spatial-sliders {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>
