<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { ActivationReport } from '@shared/gameAssets/build/activation'
import type { NetworkRule } from '@shared/gameAssets/build/synergyNetwork'
import { useNetworkText } from '../../../../i18n/locales/synergyMap'
import { fmt } from '../simulation/editor'
import { useBuild } from './state'

const props = defineProps<{ row: NetworkRule; preferred: string }>()
const e = useBuild()
const { l } = e
const t = useNetworkText()
const threshold = ref(props.row.match.next)
const member = ref('')
const option = ref(0)
const report = shallowRef<ActivationReport>()
const error = ref('')
const busy = ref(false)
let worker: Worker | undefined
const choices = computed(() => {
  const { rule, match, members } = props.row
  const counts = new Map<string, number>()
  for (const id of match.members) counts.set(id, (counts.get(id) ?? 0) + 1)
  return e.doc.components.filter((c) => {
    if (!members.has(c.id)) return false
    if (rule.scope === 'collection') return !counts.has(c.id)
    return !c.collectionOnly && (counts.get(c.id) ?? 0) < (rule.duplicates ? c.limit : 1)
  })
})
const path = computed(() => report.value?.paths[option.value])
const changes = computed(() => {
  const p = path.value,
    base = e.resolved
  if (!p || !base) return []
  return [
    { label: l('score'), before: base.score, after: p.score },
    { label: l('spent'), before: base.spent, after: p.cost },
    ...e.doc.attributes
      .filter((a) => base.attributes[a.id] !== p.attributes[a.id])
      .map((a) => ({
        label: a.name,
        before: base.attributes[a.id]!,
        after: p.attributes[a.id]!
      }))
  ]
})
function cancel() {
  worker?.terminate()
  worker = undefined
  busy.value = false
}
function reset() {
  cancel()
  report.value = undefined
  error.value = ''
  option.value = 0
}
onBeforeUnmount(cancel)
watch(
  [() => props.row, () => props.preferred],
  () => {
    threshold.value = props.row.match.next
    member.value =
      props.preferred && choices.value.some((c) => c.id === props.preferred) ? props.preferred : ''
    reset()
  },
  { immediate: true }
)
watch([threshold, member], reset)
function run() {
  reset()
  if (!threshold.value) return
  try {
    const job = new Worker(new URL('./activation.worker.ts', import.meta.url), { type: 'module' })
    worker = job
    busy.value = true
    job.onmessage = ({ data }) => {
      if (job !== worker) return
      cancel()
      report.value = data.report
      error.value = data.error ?? ''
    }
    job.onmessageerror = () => {
      if (job !== worker) return
      cancel()
      error.value = l('workerError')
    }
    job.onerror = (ev) => {
      if (job !== worker) return
      cancel()
      error.value = ev.message || t('failed')
    }
    job.postMessage({
      doc: JSON.parse(e.serialized),
      id: props.row.rule.id,
      threshold: threshold.value,
      member: member.value
    })
  } catch (err) {
    cancel()
    error.value = String(err)
  }
}
function save() {
  if (!path.value || !e.add('loadouts', path.value.plan)) return
  e.go('board')
}
defineOptions({ name: 'BuildActivationPaths' })
</script>
<template>
  <section class="b-stack">
    <div class="b-line">
      <h3>{{ t('forecast') }}</h3>
      <small v-if="!row.match.next" class="accent">✓ {{ t('covered') }}</small>
      <strong v-else class="accent"
        >{{ l('need') }} {{ (threshold ?? 0) - row.match.count }}</strong
      >
    </div>
    <template v-if="row.match.next">
      <div class="b-grid">
        <label
          >{{ l('threshold') }}
          <select v-model="threshold" data-target-tier>
            <option
              v-for="tier in row.rule.tiers.filter((v) => v.count > row.match.count)"
              :key="tier.count"
              :value="tier.count"
            >
              {{ tier.count }}
            </option>
          </select>
        </label>
        <label
          >{{ t('require') }}
          <select v-model="member" data-target-member>
            <option value="">{{ t('missing') }} · {{ choices.length }}</option>
            <option v-for="c in choices" :key="c.id" :value="c.id">
              {{ c.name }} · {{ c.id }}
            </option>
          </select>
        </label>
      </div>
      <small>{{ t(row.rule.scope === 'collection' ? 'collect' : 'replace') }}</small>
      <button class="sim-primary" data-preview-path @click="busy ? cancel() : run()">
        {{ busy ? l('stop') : t('choose') }}
      </button>
      <div v-if="error" class="b-bad" role="alert">{{ t('failed') }} · {{ error }}</div>
      <template v-if="report">
        <small role="status"
          >{{ l('total') }} {{ report.checked }}
          <span v-if="report.truncated" class="b-bad"> · {{ l('truncated') }}</span></small
        >
        <template v-if="!path">
          <p>{{ t('none') }}</p>
          <div class="b-line">
            <span v-for="(n, code) in report.blocked" :key="code" class="b-bad"
              >{{ l(code) }} ×{{ n }}</span
            >
            <button @click="e.go('search')">{{ l('search') }} ↗</button>
          </div>
        </template>
        <template v-else>
          <div class="b-line">
            <button
              v-for="(p, i) in report.paths"
              :key="i"
              :class="{ active: option === i }"
              :aria-pressed="option === i"
              @click="option = i"
            >
              {{ t('option') }} {{ i + 1 }} · {{ fmt(p.score) }}
            </button>
          </div>
          <ol class="path-steps">
            <li v-for="(s, i) in path.steps" :key="i">
              {{ s.slot ? e.name(s.slot, 'slots') : l('unlock') }} ·
              <span v-if="s.remove">{{ e.name(s.remove, 'components') }} → </span>
              <span v-else>＋</span>
              <strong>{{ e.name(s.add, 'components') }}</strong>
            </li>
          </ol>
          <h4>{{ t('result') }}</h4>
          <div class="sim-scroll">
            <table class="sim-table">
              <thead>
                <tr>
                  <th>{{ l('name') }}</th>
                  <th>{{ t('current') }}</th>
                  <th>{{ t('after') }}</th>
                  <th>Δ</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(c, i) in changes" :key="i">
                  <td>{{ c.label }}</td>
                  <td>{{ fmt(c.before) }}</td>
                  <td>{{ fmt(c.after) }}</td>
                  <td>
                    <strong
                      >{{ c.after > c.before ? '+' : '' }}{{ fmt(c.after - c.before) }}</strong
                    >
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="b-options">
            <small v-for="m in path.tiers" :key="m.id">
              {{ e.name(m.id, 'synergies') }} · {{ m.before.join(' + ') || '—' }} →
              {{ m.after.join(' + ') || '—' }}
            </small>
          </div>
          <button :disabled="!e.canAdd('loadouts')" data-save-path @click="save">
            {{ e.canAdd('loadouts') ? l('use') : t('max') }}
          </button>
        </template>
      </template>
    </template>
  </section>
</template>
<style scoped>
.path-steps {
  margin: 0;
  padding-left: 22px;
  overflow: auto;
  max-height: 185px;
  line-height: 1.8;
}
.sim-table td:not(:first-child) {
  white-space: nowrap;
}
</style>
