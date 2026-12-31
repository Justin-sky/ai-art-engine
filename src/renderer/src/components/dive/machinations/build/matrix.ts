import { ref, shallowRef, watch, type Ref } from 'vue'
import type { BuildReport, DuelCell, DuelTrace } from '@shared/gameAssets/build/types'
import { copy } from '../simulation/editor'
import type { useBuild } from './state'

/** A cell is comparable across tuning edits only for the same pair and sampled seeds. */
export function indexedMatrix(current?: BuildReport, baseline?: BuildReport) {
  const cells = new Map<string, DuelCell>()
  const pinned = new Map<string, DuelCell>()
  const totals = new Map<string, { sum: number; count: number }>()
  for (const cell of current?.matrix ?? []) {
    cells.set(cell.row + '/' + cell.column, cell)
    const total = totals.get(cell.row) ?? { sum: 0, count: 0 }
    total.sum += cell.points
    total.count++
    totals.set(cell.row, total)
  }
  if (baseline && current?.seed === baseline.seed && current.runs === baseline.runs)
    for (const cell of baseline.matrix) pinned.set(cell.row + '/' + cell.column, cell)
  return {
    cell: (a: string, b: string) => cells.get(a + '/' + b),
    previous: (a: string, b: string) => pinned.get(a + '/' + b),
    mean(id: string) {
      const total = totals.get(id)
      return total ? total.sum / total.count : 0
    }
  }
}

/** Never block matrix navigation on rebuilding a large catalog or a lengthy simulation. */
export function useDuelReplay(
  e: ReturnType<typeof useBuild>,
  pair: Ref<DuelCell | undefined>,
  seedIndex: Ref<number>
) {
  const trace = shallowRef<DuelTrace>()
  const replayError = ref('')
  const replayPending = ref(false)
  watch(
    [() => (e.page === 'matrix' ? e.report : undefined), pair, seedIndex],
    ([report, cell, index], _, cleanup) => {
      trace.value = undefined
      replayError.value = ''
      replayPending.value = false
      if (!report || !cell || !e.numerical) return
      let current = true
      let worker: Worker | undefined
      function finish(result: { trace?: DuelTrace; error?: string }) {
        if (!current) return
        current = false
        worker?.terminate()
        trace.value = result.trace
        replayError.value = result.trace ? '' : result.error || e.l('workerError')
        replayPending.value = false
      }
      cleanup(() => {
        current = false
        worker?.terminate()
      })
      try {
        replayPending.value = true
        worker = new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = (ev) => finish(ev.data)
        worker.onerror = (ev) => finish({ error: ev.message })
        worker.onmessageerror = () => finish({})
        worker.postMessage({
          doc: JSON.parse(e.serialized),
          numerical: copy(e.numerical),
          row: cell.row,
          column: cell.column,
          seed: ((report.seed >>> 0) + index * 7919) >>> 0
        })
      } catch (error) {
        finish({ error: String(error) })
      }
    },
    { immediate: true }
  )
  return { trace, replayError, replayPending }
}
