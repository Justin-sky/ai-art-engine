<script setup lang="ts">
import { computed, ref } from 'vue'
import { nativePlan } from '@shared/gameAssets/economy/native'
import { blankEconomy } from '@shared/gameAssets/economy/templates'
import { useLibrary } from './library'
import EconomyInsights from './EconomyInsights.vue'
import EconomyData from './EconomyData.vue'
import { pages, provideEconomy, type CanvasTools } from './studio'
import EconomyToolbar from './EconomyToolbar.vue'
import EconomySimulation from './EconomySimulation.vue'
import EconomyMap from './EconomyMap.vue'
import EconomyCatalog from './EconomyCatalog.vue'
import EconomyRules from './EconomyRules.vue'
import EconomySettings from './EconomySettings.vue'
import EconomyReport from './EconomyReport.vue'
import EconomyJournal from './EconomyJournal.vue'
import EconomySource from './EconomySource.vue'

defineProps<{ canvas?: CanvasTools }>()
const e = provideEconomy()
const library = useLibrary(e)
const { l } = e
const picker = ref<HTMLInputElement>()
const choices = ['empty', 'native'] as const
const templates = computed(() =>
  choices.map((id) => {
    const plan = id === 'native' ? nativePlan(e.doc, e.lang) : blankEconomy(e.lang)
    return {
      id,
      name: id === 'native' ? l('native') : plan.title,
      count: plan.resources.length,
      modules: plan.modules.length
    }
  })
)
const pending = ref<'empty' | 'native'>()
const openPicker = computed(() => !e.attached || e.choosing)
function choose(key: 'empty' | 'native') {
  if (e.attached && pending.value !== key) {
    pending.value = key
    return
  }
  e.template(key)
  pending.value = undefined
}
async function importFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  await library.load(file)
}
const iconPaths = {
  empty: 'M7 7h26v26H7Zm13 6v14m-7-7h14',
  native: 'M5 6h10v10H5Zm20 18h10v10H25ZM15 11h8q7 0 7 7v6M5 30h12m-5-5 5 5-5 5'
}
</script>
<template>
  <section class="mx-eco" data-economy aria-label="Economy" @keydown.stop @pointerdown.stop>
    <EconomyToolbar :canvas="canvas">
      <template #analysis><slot name="analysis" /></template>
    </EconomyToolbar>
    <input ref="picker" type="file" accept=".json" hidden @change="importFile" />
    <div v-if="e.error" class="eco-warning" role="alert">
      <span>{{ e.error }}</span
      ><button type="button" :aria-label="l('close')" @click="e.error = ''">×</button>
    </div>
    <div v-if="openPicker" class="eco-welcome eco-scroll">
      <div class="eco-picker">
        <div class="eco-flex">
          <div>
            <div class="eco-kicker">{{ l('title') }}</div>
            <h2>{{ l('start') }}</h2>
          </div>
          <span class="eco-fill" />
          <button type="button" @click="picker?.click()">{{ l('import') }}</button>
          <button
            v-if="e.attached"
            type="button"
            @click="
              () => {
                e.choosing = false
                pending = undefined
              }
            "
          >
            {{ l('back') }}
          </button>
          <button v-else-if="e.canUndo" type="button" @click="e.undo">{{ l('undo') }}</button>
          <button v-if="!e.attached && e.canRedo" data-redo-model type="button" @click="e.redo">
            {{ l('redo') }}
          </button>
        </div>
        <p class="eco-muted">{{ e.attached ? l('replaceNote') : l('startHint') }}</p>
        <div class="eco-template-grid">
          <button
            v-for="card in templates"
            :key="card.id"
            type="button"
            class="eco-template"
            :data-template="card.id"
            :class="{ chosen: pending === card.id }"
            :disabled="card.id === 'native' && !card.count"
            @click="choose(card.id)"
          >
            <svg
              viewBox="0 0 40 40"
              width="32"
              height="32"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path :d="iconPaths[card.id]" />
            </svg>
            <strong>{{ card.name }}</strong
            ><span>{{ l('hint_' + card.id) }}</span>
            <small
              >{{
                pending === card.id
                  ? l('confirmReplace')
                  : card.id === 'native' && !card.count
                    ? l('noPools')
                    : card.modules +
                      ' ' +
                      l('modules') +
                      ' · ' +
                      card.count +
                      ' ' +
                      l('resourceCount')
              }}
              <b>→</b></small
            >
          </button>
        </div>
      </div>
    </div>
    <template v-else>
      <div
        v-if="e.busy || library.busy.value"
        class="eco-progress"
        :style="{ width: e.progress + '%' }"
      />
      <nav v-if="!e.issues.length" class="eco-tabs">
        <button
          v-for="tab in pages"
          :key="tab"
          type="button"
          :data-page="tab"
          :aria-current="e.page === tab ? 'page' : undefined"
          @click="e.page = tab"
        >
          {{ l(tab) }}
          <small v-if="tab === 'resources'">{{ e.plan.resources.length }}</small>
          <small v-if="tab === 'rules'" :title="l('rules') + ' + ' + l('driver')">
            {{ e.plan.rules.length
            }}<template v-if="e.plan.drivers.length"> + {{ e.plan.drivers.length }}</template>
          </small>
          <small v-if="tab === 'ledger' && e.sample">{{ e.sample.counts.entries }}</small>
        </button>
        <span class="eco-fill" />
        <span class="eco-revision">{{ e.plan.revision }}</span>
      </nav>
      <div v-else class="eco-warning" role="alert">{{ e.issues.slice(0, 4).join(' · ') }}</div>
      <EconomySource v-if="e.issues.length || e.page === 'model'" @import="picker?.click()" />
      <EconomyInsights v-else-if="e.page === 'insights'" />
      <EconomyMap v-else-if="e.page === 'overview'" :data="library.data.value" />
      <EconomyCatalog v-else-if="e.page === 'resources'" />
      <EconomyData
        v-else-if="e.page === 'catalog'"
        :data="library.data.value"
        :warning="library.warning.value"
        :busy="library.busy.value"
        @import="picker?.click()"
        @export="library.exportAll"
      />
      <EconomyRules v-else-if="e.page === 'rules'" />
      <EconomySimulation v-else-if="e.page === 'simulation'" />
      <EconomySettings v-else-if="e.page === 'settings'" />
      <EconomyReport v-else-if="e.page === 'results'" />
      <EconomyJournal v-else />
    </template>
  </section>
</template>
<style src="./economy.css"></style>
