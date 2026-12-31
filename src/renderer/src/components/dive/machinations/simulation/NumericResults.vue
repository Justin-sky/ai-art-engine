<script setup lang="ts">
import type { NumericEditor } from './state'
import { fmt } from './editor'
const { e } = defineProps<{ e: NumericEditor }>()
const { l } = e
</script>
<template>
  <div v-if="!e.result" class="sim-empty">
    <h3>{{ e.worker ? l('run') + '…' : l('nothing') }}</h3>
    <button v-if="e.worker" @click="e.cancel">{{ l('stop') }}</button>
    <button v-else :disabled="!!e.error" class="sim-primary" @click="e.run">{{ l('run') }}</button>
  </div>
  <div v-else class="sim-stack">
    <span class="sim-note"
      >{{ l('seed') }} {{ e.result.seed }} · {{ l('samples') }} {{ e.result.runs }}</span
    >
    <div class="sim-scroll">
      <table class="sim-table">
        <thead>
          <tr>
            <th>{{ l('name') }}</th>
            <th>{{ l('id') }}</th>
            <th>{{ l('expression') }}</th>
            <th>{{ l('result') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="q in [...e.doc.inputs, ...e.doc.formulas]" :key="q.id">
            <td>{{ q.name }}</td>
            <td class="mono">{{ q.id }}</td>
            <td class="mono">{{ 'formula' in q ? q.formula : '—' }}</td>
            <td class="sim-value">{{ fmt(e.result.values[q.id]) }} {{ q.unit }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <section v-for="(r, i) in e.result.results" :key="r.id" class="sim-card sim-stack">
      <div class="sim-line">
        <h3>{{ e.doc.processes[i]?.name }} · {{ r.id }}</h3>
        <span>{{ l('meanSteps') }} {{ fmt(r.meanSteps) }}</span>
        <span class="sim-value">{{ l('rate') }} {{ fmt(100 * r.rate) }}%</span>
        <button @click="e.go('processes', i)">{{ l('stepReplay') }} ↗</button>
      </div>
      <div class="sim-track"><div :style="{ width: 100 * r.rate + '%' }" /></div>
      <table v-if="e.doc.processes[i]?.locals.length" class="sim-table">
        <thead>
          <tr>
            <th>{{ l('local') }}</th>
            <th>{{ l('avg') }}</th>
            <th>{{ l('result') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="q in e.doc.processes[i]?.locals" :key="q.id">
            <td>{{ q.name }} · {{ q.id }}</td>
            <td>{{ fmt(r.means[q.id]) }}</td>
            <td>{{ fmt(r.sample.values[q.id]) }} {{ q.unit }}</td>
          </tr>
        </tbody>
      </table>
      <details>
        <summary>
          {{ l('trace') }} · {{ l(r.sample.success ? 'pass' : 'fail') }} · {{ r.sample.iterations }}
          {{ l('iteration') }} {{ r.sample.stopped ? '' : l('limited') }}
        </summary>
        <p v-if="r.sample.truncated" class="sim-note">{{ l('truncated') }}</p>
        <div class="sim-scroll">
          <table class="sim-table">
            <thead>
              <tr>
                <th>{{ l('iteration') }}</th>
                <th>{{ l('step') }}</th>
                <th>{{ l('assign') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(s, n) in r.sample.trace" :key="n">
                <td>{{ s.iteration }}</td>
                <td>{{ s.step }}</td>
                <td v-if="s.skipped" class="sim-note">{{ l('skippedStep') }}</td>
                <td v-else class="mono">
                  {{
                    Object.entries(s.values)
                      .map(([k, v]) => k + ' = ' + fmt(v))
                      .join(' · ')
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </section>
  </div>
</template>
