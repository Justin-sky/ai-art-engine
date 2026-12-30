<script setup lang="ts">
import { useEconomy } from './studio'
import { useSimText } from '../simulation/editor'
import InsightPath from './InsightPath.vue'
import InsightTrace from './InsightTrace.vue'
import BalanceLab from './BalanceLab.vue'
import JointSearch from './JointSearch.vue'
import '../simulation/simulation.css'
const e = useEconomy()
const l = useSimText()
const tabs = ['path', 'explain', 'compare', 'search'] as const
</script>
<template>
  <section class="sim-ui eco-scroll joint data-insights" data-insights>
    <div class="joint-header">
      <div class="sim-line">
        <button
          v-for="k in tabs"
          :key="k"
          :data-insight="k"
          :class="{ active: e.insight === k }"
          @click="e.insight = k"
        >
          {{ l(k) }}
        </button>
        <span class="grow" />
        <span class="sim-note"
          >{{ e.scenarioName(e.result?.scenario ?? e.scenario) }} · {{ l('seed') }}
          {{ e.sample?.seed ?? e.plan.settings.seed }}</span
        >
        <button v-if="e.busy" @click="e.cancel">{{ l('stop') }} · {{ e.progress }}%</button>
        <button
          v-else-if="e.insight === 'path' || e.insight === 'explain'"
          @click="e.run('single')"
        >
          ▶ {{ e.l('single') }}
        </button>
      </div>
    </div>
    <main class="sim-content sim-stack">
      <KeepAlive>
        <InsightPath v-if="e.insight === 'path'" />
        <InsightTrace v-else-if="e.insight === 'explain'" />
        <BalanceLab v-else-if="e.insight === 'compare'" />
        <JointSearch v-else />
      </KeepAlive>
    </main>
  </section>
</template>
<style>
.data-insights .sim-content {
  max-width: 1580px;
}
.data-insights .sim-stack > * {
  flex-shrink: 0;
}
.data-insights .sim-line .insight-selector {
  max-width: min(100%, 510px);
  min-width: min(100%, 210px);
}
.data-insights .sim-table td {
  overflow-wrap: anywhere;
}
.data-insights .sim-card .sim-line > button {
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: left;
}
.insight-lanes {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 20px;
  align-items: stretch;
}
.insight-lanes > section {
  position: relative;
  overflow-wrap: anywhere;
}
.insight-lanes > section:not(:last-child)::after {
  content: '→';
  position: absolute;
  right: -18px;
  top: 50%;
  font-size: 15px;
  color: var(--sim-accent);
}
.data-insights .insight-box {
  background: var(--bg);
  padding: 9px 10px;
  border-radius: 6px;
  border-left: 3px solid var(--sim-accent);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.insight-box strong,
.insight-box code {
  display: block;
}
.insight-box code {
  margin-top: 4px;
}
.data-insights .insight-box.out {
  border-color: var(--eco-blue);
}
.data-insights .insight-box.cost {
  border-color: var(--sim-warn);
}
.insight-step {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}
.insight-step i {
  font:
    600 11px ui-monospace,
    monospace;
  color: var(--sim-accent);
}
.data-insights .sim-card {
  overflow-wrap: anywhere;
}
.data-insights .sim-card .sim-value {
  font-size: 19px;
}
.data-insights .sim-line .insight-chip {
  font-size: 12px;
  background: var(--sim-tint);
  color: var(--sim-accent);
  padding: 3px 9px;
  border-radius: 6px;
}
.data-insights .neg {
  color: var(--sim-warn);
}
.data-insights .pos {
  color: var(--sim-accent);
}
.data-insights .sim-table .num {
  text-align: right;
  white-space: nowrap;
}
@container eco (max-width:1050px) {
  .insight-lanes {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .insight-lanes > section:nth-child(2)::after {
    content: '';
  }
}
@container eco (max-width:650px) {
  .insight-lanes {
    grid-template-columns: 1fr;
  }
  .insight-lanes > section:not(:last-child)::after {
    content: '↓';
    top: auto;
    bottom: -21px;
    right: 50%;
  }
}
</style>
