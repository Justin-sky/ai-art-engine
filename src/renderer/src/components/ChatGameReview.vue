<script setup lang="ts">
import type { GameDeskResult } from '@shared/gameAgent'
import { useGameStudioText } from '../i18n/locales/gameStudio'
defineProps<{ result?: GameDeskResult; status?: GameDeskResult }>()
const t = useGameStudioText()
</script>
<template>
  <div class="gs-stack game-review">
    <strong>{{ status?.candidate?.objective || t('agentNoDiff') }}</strong>
    <p v-if="status?.candidate?.error" class="bad">{{ status.candidate.error }}</p>
    <template v-if="result?.changes?.length">
      <b>{{ t('agentChangesTitle') }} · {{ result.changes.length }}</b>
      <details v-for="f in result.changes" :key="f.path">
        <summary>
          {{ f.path }} · {{ t(f.kind) }} <small>{{ f.beforeBytes }} → {{ f.afterBytes }} B</small>
        </summary>
        <pre v-if="f.diff">{{ f.diff }}</pre>
      </details>
    </template>
    <template v-if="result?.candidate?.attempts.length">
      <b>{{ result.candidate.attempts.length }} {{ t('agentRounds') }}</b>
      <details v-for="(a, i) in result.candidate.attempts" :key="a.at" :open="i === 0">
        <summary :class="a.status === 'passed' ? 'good' : 'bad'">
          {{ t(a.status) }} · {{ new Date(a.at).toLocaleString() }}
        </summary>
        <pre v-if="a.error">{{ a.error }}</pre>
        <template v-for="(r, j) in [a.report, a.additionalReport, a.recordedReport]" :key="j">
          <div v-if="r" class="game-proof">
            <img v-if="r.screenshot" :src="r.screenshot" :alt="t('agentTrace')" loading="lazy" />
            <div>
              <div v-for="(run, k) in r.runs" :key="k">
                {{ t(run.heldOut ? 'agentHeldOut' : 'agentPublic') }} · {{ t(run.status) }} ·
                {{ run.frames }} {{ t('agentFrames') }} · {{ run.durationMs }} ms
              </div>
              <pre v-if="r.errors.length">{{ r.errors.join('\n') }}</pre>
            </div>
          </div>
        </template>
      </details>
    </template>
    <small>{{ t('agentFinish') }}</small>
  </div>
</template>
<style scoped>
.game-proof {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  margin-block: 6px;
}
.game-proof img {
  width: min(220px, 100%);
  border-radius: 6px;
}
.game-proof div {
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
