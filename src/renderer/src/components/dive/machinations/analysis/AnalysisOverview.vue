<script setup lang="ts">
import { computed, ref } from 'vue'
import { genreLabel } from '@shared/gameAssets/analysis/catalog'
import { genres, type Genre, type Lang } from '@shared/gameAssets/analysis/contract'
import { worldInputs, worldLabel } from '@shared/gameAssets/analysis/worldConfig'
import { targets, type AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { AnalysisResult } from '@shared/gameAssets/analysis/experiment'
import { analysisText, type AnalysisText } from '@renderer/i18n/locales/analysisStudio'
import { fmt, input } from '../simulation/editor'
import ScenarioCurve from './ScenarioCurve.vue'
const props = defineProps<{
  project: AnalysisProject
  result?: AnalysisResult
  lang: Lang
  partial: boolean
}>()
const emit = defineEmits<{
  change: [v: Partial<AnalysisProject>]
  go: [k: 'numbers' | 'repo' | 'world' | 'build' | 'economy' | 'tune' | 'datasets']
  value: [k: string, v: number]
  regenerate: [g: Genre]
}>()
const t = (id: AnalysisText) => analysisText(id, props.lang)
const items = computed(() => targets(props.project))
const query = ref('')
const filtered = computed(() =>
  items.value.filter((row) =>
    (row.name + ' ' + row.key).toLowerCase().includes(query.value.trim().toLowerCase())
  )
)
const coverage = computed(() =>
  (['config', 'design'] as const).map((layer) => {
    const blocks = props.project.datasets?.filter((x) => x.layer === layer) ?? []
    return {
      layer,
      files: new Set(blocks.map((x) => x.source)).size,
      total: blocks.reduce((n, x) => n + x.total, 0)
    }
  })
)
function fallback(key: string) {
  const scene = props.project.world
  if (scene.params[key] != null) return scene.params[key]
  const unit = scene.units[0]
  if (!unit) return undefined
  const v = unit[(key === 'health' ? 'hp' : key) as keyof typeof unit]
  return typeof v === 'number' ? v : undefined
}
const names = computed(() => [
  ...props.project.numerical.inputs,
  ...props.project.numerical.formulas
])
const active = computed(() => props.result?.frame.own?.matches.filter((m) => m.tiers.length) ?? [])
const pick = ref<Genre>(props.project.profile.genres[0]!)
const params = computed(() => worldInputs(props.project.world.kind))
function binding(key: string, event: Event) {
  const copy = { ...props.project.bindings },
    v = input(event)
  if (v) copy[key] = v
  else delete copy[key]
  emit('change', { bindings: copy })
}
function loadout(event: Event, enemy = false) {
  const p = props.project
  if (!enemy && p.build) emit('change', { build: { ...p.build, active: input(event) } })
  else if (enemy && p.economy.simulation) {
    const sim = p.economy.simulation
    emit('change', {
      economy: {
        ...p.economy,
        simulation: { ...sim, build: { ...sim.build, opponent: input(event) } }
      }
    })
  }
}
function edit(e: Event, key?: string) {
  const el = e.target as HTMLInputElement
  if (el.value.trim() && el.validity.valid) {
    if (key) emit('value', key, el.valueAsNumber)
    else emit('change', { seed: el.valueAsNumber })
  }
  el.value = String(key ? items.value.find((t) => t.key === key)?.value : props.project.seed)
}
</script>
<template>
  <div class="ga-dash" data-analysis-overview>
    <section class="ga-box ga-intro">
      <div class="ga-row">
        <h2>{{ project.profile.title }}</h2>
        <span class="ga-tag" v-for="g in project.profile.genres" :key="g">{{
          genreLabel(g, lang)
        }}</span>
        <span class="ga-fill"></span>
        <label class="ga-seed"
          >{{ t('seed')
          }}<input
            type="number"
            step="1"
            min="0"
            max="4294967295"
            :value="project.seed"
            @change="edit($event)"
        /></label>
      </div>
      <p>{{ project.profile.reason }} · {{ project.profile.mechanics.join(' / ') }}</p>
      <small v-if="!project.scope">{{ t('estimates') }}</small>
      <template v-else
        ><small class="warning">{{ project.scope[0] }}</small>
        <details>
          <summary>{{ t('scope') }}</summary>
          <p v-for="note in project.scope.slice(1)" :key="note">{{ note }}</p>
        </details></template
      >
      <small v-if="project.modelFiles?.length" class="linked"
        >{{ t('native') }} · {{ project.modelFiles.join(' / ') }}</small
      >
      <div v-if="project.datasets" class="ga-row ga-inventory">
        <span v-for="x in coverage" :key="x.layer"
          >{{ t(x.layer) }} · {{ x.files }} {{ t('files') }} ·
          <b class="linked">{{ x.total.toLocaleString() }}</b> {{ t('cellCount') }}</span
        >
        <span class="ga-fill"></span
        ><button @click="emit('go', 'datasets')">{{ t('datasets') }} →</button>
      </div>
      <details v-if="!project.datasets">
        <summary>{{ t('changeGenre') }}</summary>
        <div class="ga-row">
          <select v-model="pick">
            <option v-for="g in genres" :key="g" :value="g">{{ genreLabel(g, lang) }}</option>
          </select>
          <button @click="emit('regenerate', pick)">{{ t('create') }}</button
          ><small>{{ t('confirmReset') }}</small>
        </div>
      </details>
      <div v-if="project.inventory" class="ga-row ga-inventory">
        <b>{{ project.inventory.root }}</b
        ><span
          >{{ t('inference') }} {{ project.inventory.facts.length.toLocaleString() }} ·
          {{ t('links') }} {{ Object.keys(project.links).length }}</span
        >
        <small v-if="!project.inventory.facts.length || partial" class="warning">{{
          t(!project.inventory.facts.length ? 'noValues' : 'repoGap')
        }}</small
        ><span class="ga-fill"></span>
        <button @click="emit('go', 'repo')">{{ t('review') }} →</button>
      </div>
    </section>
    <div class="ga-flow" :data-analysis-ready="!!result">
      <button v-if="project.build" @click="emit('go', 'build')">
        <span>◈ {{ t('build') }}</span
        ><strong>{{ result?.frame.archetype?.name ?? result?.frame.own?.name ?? '—' }}</strong>
        <small>{{ t('synergies') }} · {{ active.length }}</small>
      </button>
      <button @click="emit('go', 'numbers')">
        <span>ƒ {{ t('numbers') }}</span
        ><strong data-analysis-rate>{{
          result?.processes[0] ? fmt(result.processes[0].rate * 100) + '%' : '—'
        }}</strong>
        <small>{{ t('process') }} · {{ project.numerical.runs }} {{ t('trials') }}</small>
      </button>
      <button @click="emit('go', 'world')">
        <span>▷ {{ t('scene') }} · {{ t(project.world.kind) }}</span
        ><strong data-analysis-score>{{ fmt(result?.world.metrics.score) }}</strong>
        <small>{{ t('score') }} · {{ t('events') }} {{ result?.world.eventCount ?? '—' }} →</small>
      </button>
      <button @click="emit('go', 'economy')">
        <span>∑ {{ t('economy') }}</span
        ><strong>{{ fmt(result?.economy.counts.transactions) }}</strong>
        <small>{{ t('transactions') }} · {{ result?.economy.scenario }}</small>
      </button>
    </div>
    <p>{{ t('why') }}</p>
    <ScenarioCurve v-if="result?.sweep" :data="result.sweep" />
    <div class="ga-columns">
      <section class="ga-box">
        <div class="ga-row">
          <h3>{{ t('inputs') }}</h3>
          <span class="ga-fill"></span
          ><button class="sim-primary" @click="emit('go', 'tune')">{{ t('tune') }} →</button>
        </div>
        <div v-if="project.build" class="ga-fields">
          <label
            >{{ t('loadout')
            }}<select :value="project.build.active" data-analysis-lineup @change="loadout($event)">
              <option v-for="l in project.build.loadouts" :key="l.id" :value="l.id">
                {{ l.name }}
              </option>
            </select></label
          >
          <label v-if="project.economy.simulation?.build?.opponent"
            >{{ t('opponent')
            }}<select
              :value="project.economy.simulation.build.opponent"
              @change="loadout($event, true)"
            >
              <option v-for="l in project.build.loadouts" :key="l.id" :value="l.id">
                {{ l.name }}
              </option>
            </select></label
          >
        </div>
        <div v-if="active.length">
          <span v-for="m in active" :key="m.id" class="ga-tag"
            >{{ project.build?.synergies.find((r) => r.id === m.id)?.name }} × {{ m.count }}</span
          >
        </div>
        <small>{{ t('edit') }}</small>
        <input
          v-if="items.length > 16"
          v-model="query"
          type="search"
          :placeholder="t('parameterFilter')"
        />
        <div v-if="project.build" class="ga-input">
          <small>{{ t('inputs') }}</small
          ><small>{{ t('resolved') }}</small
          ><small>{{ t('base') }}</small>
        </div>
        <div class="ga-list">
          <label
            v-for="row in filtered"
            :key="row.key"
            class="ga-input"
            :title="row.source || row.key"
          >
            <span>{{ row.name }} {{ row.unit }}</span>
            <b v-if="row.key.startsWith('attr.')" class="linked">{{
              fmt(result?.frame.own?.attributes[row.id])
            }}</b>
            <small
              v-else
              :class="{ linked: project.links[row.key] != null || row.evidence === 'configured' }"
              >{{ t(row.evidence ?? 'assumed') }}</small
            >
            <input
              :data-analysis-value="row.key"
              type="number"
              step="any"
              :value="row.value"
              :min="row.min"
              :max="row.max"
              @change="edit($event, row.key)"
            />
          </label>
        </div>
      </section>
      <div class="ga-stack">
        <section class="ga-box">
          <h3>{{ t('bindings') }}</h3>
          <div class="ga-list">
            <label v-for="key in params" :key="key" class="ga-map">
              <span>{{ worldLabel(key, lang) }}</span>
              <select :value="project.bindings[key] ?? ''" @change="binding(key, $event)">
                <option value="">{{ t('unlinked') }}</option>
                <option v-for="row in names" :key="row.id" :value="row.id">
                  {{ row.name }} · {{ row.id }}
                </option>
              </select>
              <b :data-analysis-bound="key">{{
                fmt(
                  result?.frame.inputs[key] ?? (project.bindings[key] ? undefined : fallback(key))
                )
              }}</b>
            </label>
          </div>
        </section>
        <section v-if="project.numerical.formulas.length" class="ga-box">
          <div class="ga-row">
            <h3>{{ t('formula') }}</h3>
            <span class="ga-fill"></span
            ><button @click="emit('go', 'numbers')">{{ t('details') }} →</button>
          </div>
          <div class="ga-list">
            <div v-for="f in project.numerical.formulas" :key="f.id" class="ga-output">
              <span>{{ f.name }}</span
              ><code>{{ f.formula }}</code
              ><b>{{ fmt(result?.frame.values[f.id]) }}</b>
            </div>
          </div>
        </section>
        <section class="ga-box">
          <h3>{{ t('balance') }}</h3>
          <div v-for="r in result?.economy.balances" :key="r.resource" class="ga-row">
            <span>{{ project.economy.resources.find((x) => x.id === r.resource)?.name }}</span
            ><span class="ga-fill"></span> {{ fmt(r.opening) }} → <b>{{ fmt(r.closing) }}</b>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
