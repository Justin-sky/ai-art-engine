import { computed, shallowRef, ref, watch } from 'vue'
import {
  embeddedCatalog,
  parseCatalog,
  catalogKey,
  reference,
  type DataCatalog
} from '@shared/gameAssets/economy/catalog'
import { parseEconomyModel } from '@shared/gameAssets/economy/node'
import { ensure } from '@shared/gameAssets/simulation/numeric'
import { useSimText } from '../simulation/editor'
import { download, type createEconomyStudio } from './studio'

const store = 'sources'
function openLibrary() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('aiart.economy.catalog', 1)
    r.onupgradeneeded = () => r.result.createObjectStore(store)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
    r.onblocked = () => reject(new Error('The data library is busy'))
  })
}
async function access(key: string, data?: DataCatalog) {
  const db = await openLibrary()
  try {
    return await new Promise<DataCatalog | undefined>((resolve, reject) => {
      const tx = db.transaction(store, data ? 'readwrite' : 'readonly')
      const s = tx.objectStore(store)
      const r = data ? s.put(data, key) : s.get(key)
      tx.oncomplete = () => resolve(data ?? (r.result as DataCatalog | undefined))
      tx.onabort = tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
export function useLibrary(e: ReturnType<typeof createEconomyStudio>) {
  const l = useSimText()
  const data = shallowRef<DataCatalog>()
  const warning = ref('')
  const busy = ref(false)
  const key = computed(() => (e.attached?.catalog ? catalogKey(e.attached.catalog) : ''))
  let version = 0
  watch(
    [key, () => e.attached?.catalog?.embedded],
    async ([next, embedded], [, previous]) => {
      const request = ++version
      if (!embedded && !previous && next && data.value && catalogKey(data.value) === next) return
      warning.value = ''
      data.value = undefined
      if (!next) return
      try {
        const result = embedded ? embeddedCatalog(e.attached!.catalog!) : await access(next)
        if (request === version) data.value = result
      } catch (error) {
        if (request === version) warning.value = embedded ? String(error) : l('memoryOnly')
      }
    },
    { immediate: true }
  )
  async function load(file: File) {
    if (busy.value) return
    busy.value = true
    try {
      ensure(file.size <= 128 * 1024 * 1024, l('fileSize'))
      const value = JSON.parse((await file.text()).replace(/^\uFEFF/, ''))
      const project = value?.schema === 'economy-project@1'
      const catalogOnly = value?.schema === 'catalog@1'
      const plan = catalogOnly ? undefined : parseEconomyModel(value)
      if (!project && !catalogOnly) {
        if (plan) e.load(plan)
        return
      }
      const c = parseCatalog(project ? value.catalog : value)
      const k = catalogKey(c)
      if (plan) ensure(plan.catalog && catalogKey(plan.catalog) === k, l('differentData'))
      else ensure(e.attached && (!key.value || k === key.value), l('differentData'))
      if (plan) {
        if (!e.load(plan)) return
      } else if (
        !key.value &&
        !e.edit((p) => {
          p.catalog = reference(c)
        })
      )
        return
      version++
      data.value = c
      warning.value = ''
      e.error = ''
      e.page = 'catalog'
      try {
        await access(k, c)
      } catch {
        warning.value = l('memoryOnly')
      }
    } catch (error) {
      e.error = String(error)
    } finally {
      busy.value = false
    }
  }
  function exportAll() {
    if (!data.value || !e.attached || catalogKey(data.value) !== key.value) return
    download(
      e.attached.id + '.project.json',
      JSON.stringify({
        schema: 'economy-project@1',
        plan: { ...e.attached, catalog: { ...e.attached.catalog, embedded: undefined } },
        catalog: data.value
      })
    )
  }
  return { data, load, busy, exportAll, warning }
}
