<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import {
  exampleAccount,
  resolveAccount,
  type AccountProfile
} from '@shared/gameAssets/intl/account'
import { accountText } from '@renderer/i18n/locales/intlAccount'

const props = defineProps<{ project: AnalysisProject; lang: 'zh' | 'en' }>()
const emit = defineEmits<{ change: [Partial<AnalysisProject>] }>()
const tr = (k: keyof typeof accountText) => accountText[k][props.lang === 'zh' ? 0 : 1]
const project = computed(() => props.project)
const data = computed(() => project.value.intl!.account!)
const build = computed(() => project.value.build!)
const loadout = computed(() => build.value.loadouts.find((l) => l.id === build.value.active)!)
const stringify = (p: AccountProfile) => JSON.stringify(p, null, 2)
const saved = computed(() => stringify(data.value.profile))
const draft = ref(saved.value)
const sample = stringify(exampleAccount())
const editing = computed(() => draft.value !== saved.value)
watch(saved, (s) => {
  draft.value = s
})
const preview = computed(() => {
  try {
    const profile = JSON.parse(draft.value) as AccountProfile
    const result = resolveAccount({ ...data.value, profile }, loadout.value.owned)
    return { profile, result }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
})
const result = computed(() => preview.value.result)
const metrics = computed(() =>
  Object.entries({ ...result.value?.bonus, ...result.value?.series }).map(([k, v]) => ({
    label:
      props.lang === 'en' ? k : (project.value.numerical.inputs.find((i) => i.id === k)?.name ?? k),
    value: +v.toFixed(5)
  }))
)
const groups = computed(
  () =>
    [
      { key: 'drone', size: data.value.drones.length, items: data.value.droneBonds },
      { key: 'guard', size: data.value.guards.length, items: data.value.guardBonds },
      { key: 'intel', size: data.value.intelligence.length, items: data.value.intelligenceBonds }
    ] as const
)
const additions = computed(() => {
  const p = data.value.profile
  const ids = new Set([
    ...(p.guardHistory ?? []).map((n) => 'guard' + n),
    ...(p.intelligence ?? []).map((v) => 'intelligence' + v.id)
  ])
  if (p.guard) ids.add('guard' + p.guard.id)
  return build.value.components
    .filter((c) => c.collectionOnly && ids.has(c.id) && !loadout.value.owned?.includes(c.id))
    .map((c) => c.id)
})
function apply(profile?: AccountProfile) {
  if (!profile) return
  const text = stringify(profile)
  const mode = !Object.keys(profile).length ? 'empty' : text === sample ? 'example' : 'manual'
  emit('change', { intl: { ...project.value.intl!, account: { ...data.value, profile, mode } } })
  draft.value = text
}
function sync() {
  const b = build.value
  emit('change', {
    build: {
      ...b,
      loadouts: b.loadouts.map((l) =>
        l.id === b.active ? { ...l, owned: [...(l.owned ?? []), ...additions.value] } : l
      )
    }
  })
}
</script>
<template>
  <details data-testid="intl-account" class="account">
    <summary>
      {{ tr('title') }} · {{ tr(data.mode) }} <span v-if="editing"> · {{ tr('preview') }}</span>
    </summary>
    <p>{{ tr('scope') }}</p>
    <div class="ga-row">
      <button data-testid="intl-account-example" @click="draft = sample">
        {{ tr('load') }}
      </button>
      <button
        data-testid="intl-account-apply"
        :disabled="!editing || !result"
        @click="apply(preview.profile)"
      >
        {{ tr('apply') }}
      </button>
      <button :disabled="!editing" @click="draft = saved">
        {{ tr('reset') }}
      </button>
      <button data-testid="intl-account-clear" @click="apply({})">
        {{ tr('clear') }}
      </button>
    </div>
    <div class="layout">
      <div>
        <label
          >{{ tr('edit')
          }}<textarea
            v-model="draft"
            data-testid="intl-account-profile"
            maxlength="64000"
            spellcheck="false"
            rows="12"
          />
        </label>
        <p v-if="preview.error" class="warn" role="alert">
          {{ tr('error') }} · {{ preview.error }}
        </p>
        <p>{{ tr('guide') }}</p>
        <p>{{ tr('bonds') }}</p>
      </div>
      <div v-if="result" aria-live="polite">
        <strong>{{ tr(editing ? 'preview' : 'applied') }}</strong>
        <p>{{ tr('stats') }} · {{ metrics.length }}</p>
        <div class="metrics">
          <span v-for="m in metrics" :key="m.label"
            >{{ m.label }} <b>+{{ m.value }}</b></span
          >
        </div>
        <p>{{ tr('active') }} · {{ result.active.length }}</p>
        <div data-testid="intl-account-active">
          {{ result.active.join(' · ') || '—' }}
        </div>
        <details v-if="result.weapons.length">
          <summary>{{ tr('fire') }} · {{ result.weapons.length }}</summary>
          <div v-for="(w, i) in result.weapons" :key="i">
            #{{ w.skill.id }} · {{ w.preset }} · {{ w.skill.cd }} s ×
            {{ w.attr.ovrdAtkAddition ?? w.skill.scale }}
          </div>
        </details>
        <details v-if="result.buffs.length + result.conditional.length">
          <summary>
            {{ tr('effects') }} · {{ result.buffs.length + result.conditional.length }}
          </summary>
          <div v-for="b in result.conditional" :key="b.id">
            #{{ b.id }} · {{ b.condition }} · {{ b.attrs }}
          </div>
          <div v-for="b in result.buffs" :key="b.id">
            #{{ b.id }} · {{ tr(b.drone ? 'third' : b.trigger) }} × {{ b.max }}
            <span v-if="b.threshold"> · FirstHpPct &lt; {{ b.threshold }}</span>
            <span v-if="b.first">
              · {{ b.first === 'crit' ? 'FighterFirstCrit' : 'FighterFirstDodge' }} &gt; 0</span
            >
            <span v-if="b.interval"> · Δt {{ b.interval }} s</span>
            <span v-if="b.delay"> · +{{ b.delay }} s</span>
            <span v-if="b.duration"> · {{ b.duration }} s</span>
            <span v-if="b.immediate || Object.keys(b.attrs).length">
              · {{ b.immediate || b.attrs }}</span
            >
            <span v-if="b.command?.kind === 'enemy'">
              · {{ tr('enemy') }} · {{ b.command.attr }} {{ b.command.amount }}
            </span>
            <span v-if="b.command?.kind === 'transfer'">
              · {{ tr('transfer') }} × {{ b.command.rate }} / × {{ b.command.damage }}
            </span>
            <span v-if="b.command?.kind === 'transfer' || b.command?.kind === 'burn'">
              · {{ tr('burn') }} +{{ b.command.bonus }}
            </span>
          </div>
        </details>
        <p v-if="Object.keys(result.branches).length">{{ tr('branch') }} · {{ result.branches }}</p>
        <details v-if="result.contextual.length">
          <summary>{{ tr('contextual') }} · {{ result.contextual.length }}</summary>
          <div v-for="(entry, i) in result.contextual" :key="i">
            {{ entry.label }} · {{ entry.key }} {{ entry.amount }} ·
            {{ tr(entry.timed ? 'gatedTimed' : 'start') }} · {{ tr(entry.reason) }}
          </div>
        </details>
        <p v-if="result.ignored.length" class="warn">
          {{ tr('ignored') }} · {{ result.ignored.join(' / ') }}
        </p>
        <p v-if="result.disabled.length">
          {{ tr('disabled') }} · HpRegenCommand · {{ result.disabled.join(', ') }}
        </p>
        <p v-if="result.pending.length" class="warn">
          {{ tr('pending') }} · {{ result.pending.length }}
        </p>
        <div data-testid="intl-account-pending" class="warn">
          {{ result.pending.join(' / ') }}
        </div>
        <template v-if="!editing && additions.length">
          <button @click="sync">{{ tr('sync') }} +{{ additions.length }}</button>
          <p>{{ tr('syncNote') }}</p>
        </template>
      </div>
    </div>
    <details>
      <summary>{{ tr('catalog') }} · {{ data.sources.length }} {{ tr('count') }}</summary>
      <div v-for="group in groups" :key="group.key">
        <b>{{ tr(group.key) }} × {{ group.size }}</b>
        <div v-for="b in group.items" :key="b.id">
          #{{ b.id }} · {{ b.members.join(' + ') }} · {{ tr('level') }} 1–{{
            Object.keys(b.levels).length
          }}
        </div>
      </div>
    </details>
    <p>{{ tr('note') }}</p>
  </details>
</template>
<style scoped>
.account {
  padding: 12px 0;
  border-top: 1px solid var(--border);
  overflow-wrap: anywhere;
  font-size: 12px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}
summary {
  cursor: pointer;
  color: var(--sim-accent);
}
.layout {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr));
  gap: 16px;
}
textarea {
  display: block;
  box-sizing: border-box;
  width: 100%;
  resize: vertical;
  margin-top: 6px;
  font-family: monospace;
  line-height: 1.5;
}
p {
  margin: 8px 0;
  color: var(--sim-dim);
}
.ga-row {
  flex-wrap: wrap;
  margin: 12px 0;
}
.metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.metrics span {
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--sim-tint);
}
.warn {
  color: var(--sim-warn);
}
details details,
button {
  margin-top: 8px;
}
</style>
