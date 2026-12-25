<script setup lang="ts">
import { computed, ref } from 'vue'
import { gameRoles, currentMilestone, type GamePlan, type GameMilestone } from '@shared/gameStudio'
import type { AgentPlan } from '@shared/agents'
import { useGameStudioText } from '../i18n/locales/gameStudio'
const props = defineProps<{ agents?: AgentPlan }>()
const emit = defineEmits<{ assign: [step: GameMilestone]; export: [] }>()
const plan = defineModel<GamePlan>({ required: true })
const t = useGameStudioText()
const focus = ref(currentMilestone(plan.value).stage)
const active = computed(() => plan.value.stages.find((s) => s.stage === focus.value)!)
const team = computed(() => props.agents?.members.map((m) => m.id) ?? ['pi'])
const roles = computed(() => [
  active.value.role,
  ...gameRoles.filter((r) => r !== active.value.role)
])
</script>
<template>
  <div class="gs-stack">
    <div class="gs-row spread">
      <strong>{{ t('overview') }}</strong
      ><button @click="emit('export')">{{ t('design') }} ↗</button>
    </div>
    <label
      >{{ t('brief')
      }}<textarea v-model="plan.brief" rows="2" maxlength="5000" :placeholder="t('newBrief')" />
    </label>
    <div class="gs-cols">
      <label v-for="k in ['genre', 'platform', 'controls', 'goal'] as const" :key="k"
        >{{ t(k)
        }}<input
          v-model="plan[k]"
          :maxlength="{ genre: 100, platform: 128, controls: 1024, goal: 2048 }[k]"
      /></label>
    </div>
    <div class="gs-row spread">
      <strong>{{ t('milestones') }}</strong
      ><small
        >{{ plan.stages.filter((s) => s.done).length }} / {{ plan.stages.length }}
        {{ t('progress') }}</small
      >
    </div>
    <div class="gs-row">
      <button
        v-for="(step, i) in plan.stages"
        :key="step.stage"
        :aria-pressed="focus === step.stage"
        @click="focus = step.stage"
      >
        <span :class="{ good: step.done }">{{ step.done ? '✓' : i + 1 }}</span> {{ t(step.stage) }}
      </button>
    </div>
    <label
      >{{ t('scope') }}<input v-model="active.goal" maxlength="512" @input="active.done = false"
    /></label>
    <label
      >{{ t('acceptance')
      }}<textarea
        v-model="active.acceptance"
        maxlength="1024"
        rows="2"
        @input="active.done = false"
      />
    </label>
    <div class="gs-row spread">
      <select v-model="active.role" :aria-label="t('role')">
        <option v-for="key in gameRoles" :key="key" :value="key">{{ t(key) }}</option>
      </select>
      <button class="primary" @click="emit('assign', active)">{{ t('assign') }} ↗</button>
      <label class="gs-row"
        ><input v-model="active.done" type="checkbox" />{{ t('confirmStage') }}</label
      >
    </div>
    <details>
      <summary>
        {{ t('optRole') }} ·
        {{ t(team.length === 1 ? 'single' : agents?.mode === 'multi-rsi' ? 'rsi' : 'multi') }}
      </summary>
      <div v-for="(member, i) in team" :key="member" class="gs-row spread">
        <strong>{{ member }}</strong
        ><small>{{
          (team.length === 1 ? [active.role] : roles.filter((_, k) => k % team.length === i))
            .map(t)
            .join(' / ')
        }}</small>
      </div>
    </details>
  </div>
</template>
