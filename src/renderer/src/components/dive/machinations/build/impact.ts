import { computed, ref, shallowRef, watch } from 'vue'
import type { ImpactSample } from '@shared/gameAssets/build/analyze'
import type { BuildDocument, ResolvedBuild } from '@shared/gameAssets/build/types'
import type { NumericalDocument, NumberProcess } from '@shared/gameAssets/simulation/types'
import { copy } from '../simulation/editor'
import type { useBuild } from './state'

export function impactKey(doc: BuildDocument, numbers: NumericalDocument, opponent: string) {
  const { seed, runs } = doc.settings
  return JSON.stringify([
    doc.id,
    numbers.id,
    doc.bindings.process,
    doc.active,
    opponent,
    seed,
    runs
  ])
}

export function snapshotImpact(key: string, own: ResolvedBuild, sample: ImpactSample) {
  return {
    key,
    opponent: sample.cell.column,
    attributes: { ...own.attributes },
    tiers: Object.fromEntries(own.matches.map((m) => [m.id, [...m.tiers]])),
    score: own.score,
    rate: sample.cell.rate,
    inputs: sample.trace.inputs,
    locals: sample.trace.result.values
  }
}
export type ImpactPin = ReturnType<typeof snapshotImpact>

export function compareImpact(
  pin: ImpactPin,
  sample: ImpactSample,
  numbers: NumericalDocument,
  process: NumberProcess
) {
  return [
    ...[...numbers.inputs, ...numbers.formulas].map((q) => ({
      id: q.id,
      name: q.name,
      before: pin.inputs[q.id],
      after: sample.trace.inputs[q.id]
    })),
    ...process.locals.map((q) => ({
      id: q.id,
      name: q.name,
      before: pin.locals[q.id],
      after: sample.trace.result.values[q.id]
    }))
  ].filter((row) => row.before != null && row.after != null && row.before !== row.after)
}

// A new document, linked model or seat selection invalidates the sample before the next paint.
// Use a separate worker so a quick edit never publishes an older matchup or cancels a full report.
export function useLiveMatch(
  e: ReturnType<typeof useBuild>,
  visible: () => boolean = () => true,
  serialize: () => string = () => JSON.stringify(e.doc)
) {
  const enabled = ref(true)
  const tick = ref(0)
  const pending = ref(false)
  const sample = shallowRef<ImpactSample>()
  const issue = ref('')
  const proc = computed(() => e.numerical?.processes.find((p) => p.id === e.doc.bindings.process))
  const reason = computed(() => {
    if (e.error) return 'invalidBuild'
    if (!e.numerical) return 'noNumerical'
    if (
      !proc.value ||
      e.linkError ||
      !Object.keys(e.doc.bindings.self).length ||
      !Object.keys(e.doc.bindings.other).length
    )
      return 'duelNeedsBindings'
    if (!e.opponent) return 'duelNeedsPlans'
    if (e.resolved?.issues.length) return 'duelInvalid'
    return ''
  })
  const key = computed(() => (e.numerical ? impactKey(e.doc, e.numerical, e.opponent) : ''))
  watch(
    [
      () => (visible() && enabled.value ? serialize() : undefined),
      () => (visible() && enabled.value ? e.numerical : undefined),
      () => e.opponent,
      reason,
      enabled,
      tick,
      visible
    ],
    ([raw], __, cleanup) => {
      sample.value = undefined
      pending.value = false
      issue.value = ''
      if (
        !raw ||
        !visible() ||
        !enabled.value ||
        reason.value ||
        !e.numerical ||
        typeof Worker === 'undefined'
      )
        return
      pending.value = true
      let current = true
      let job: Worker | undefined
      function finish(data: { sample?: ImpactSample; error?: string }) {
        if (!current) return
        current = false
        pending.value = false
        sample.value = data.sample
        const message = data.error || ''
        issue.value = message.startsWith('Invalid loadout:')
          ? e.l('rivalInvalid')
          : message.includes('Matrix work limit')
            ? e.l('workLimit')
            : message
        job?.terminate()
      }
      const delay = setTimeout(() => {
        try {
          job = new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' })
          job.onmessage = (ev) => finish(ev.data)
          job.onerror = (ev) => finish({ error: ev.message || e.l('invalidBuild') })
          job.onmessageerror = () => finish({ error: e.l('invalidBuild') })
          job.postMessage({
            doc: JSON.parse(raw),
            numerical: copy(e.numerical),
            opponent: e.opponent
          })
        } catch (err) {
          finish({ error: String(err) })
        }
      }, 250)
      cleanup(() => {
        current = false
        clearTimeout(delay)
        job?.terminate()
      })
    },
    { immediate: true, deep: true }
  )
  return { sample, pending, issue, reason, proc, key, enabled, retry: () => tick.value++ }
}
