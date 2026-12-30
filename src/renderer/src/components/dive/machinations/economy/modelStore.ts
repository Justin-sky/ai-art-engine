import type { BuildDocument } from '@shared/gameAssets/build/types'
import {
  computed,
  inject,
  provide,
  shallowRef,
  ref,
  type ComputedRef,
  type InjectionKey
} from 'vue'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'
import type { EconomyPlan } from '@shared/gameAssets/economy/model'
import type { MxDocument } from '@shared/gameAssets/machinationsV2'
import { parseEconomyModel } from '@shared/gameAssets/economy/node'

/** This store owns only a model and its undo stack. Native diagrams are read-only inputs. */
export function createModelStore(
  initial: string,
  native: ComputedRef<MxDocument | undefined>,
  persist: (model: EconomyPlan | undefined) => void,
  numerical: ComputedRef<NumericalDocument | undefined> = computed(() => undefined),
  sourceError: ComputedRef<string> = computed(() => ''),
  build: ComputedRef<BuildDocument | undefined> = computed(() => undefined)
) {
  const model = shallowRef<EconomyPlan>()
  const problem = ref('')
  const history = shallowRef<(EconomyPlan | undefined)[]>([])
  const future = shallowRef<(EconomyPlan | undefined)[]>([])
  let serialized: string | undefined
  const canUndo = computed(() => !!history.value.length)
  const canRedo = computed(() => !!future.value.length)

  function hydrate(raw: string) {
    if (raw === serialized) return
    serialized = raw
    history.value = []
    future.value = []
    try {
      model.value = raw ? parseEconomyModel(raw) : undefined
      problem.value = ''
    } catch (err) {
      model.value = undefined
      problem.value = String(err)
    }
  }
  function commit(plan?: EconomyPlan) {
    serialized = plan ? JSON.stringify(plan) : ''
    model.value = plan
    problem.value = ''
    persist(plan)
  }
  function update(next?: EconomyPlan) {
    history.value = [...history.value.slice(-39), model.value]
    future.value = []
    commit(next)
  }
  function undo() {
    if (!canUndo.value) return
    future.value = [...future.value, model.value]
    const next = history.value.at(-1)
    history.value = history.value.slice(0, -1)
    commit(next)
  }
  function redo() {
    if (!canRedo.value) return
    history.value = [...history.value, model.value]
    const next = future.value.at(-1)
    future.value = future.value.slice(0, -1)
    commit(next)
  }
  hydrate(initial)
  return {
    model,
    native,
    numerical,
    build,
    sourceError,
    problem,
    hydrate,
    update,
    canUndo,
    canRedo,
    undo,
    redo
  }
}

const modelKey: InjectionKey<ReturnType<typeof createModelStore>> = Symbol('economy-model')
export function provideModelStore(store: ReturnType<typeof createModelStore>) {
  provide(modelKey, store)
}
export function useModelStore() {
  const store = inject(modelKey)
  if (!store) throw new Error('Missing economy model store')
  return store
}
