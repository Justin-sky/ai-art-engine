import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
export interface Listing {
  id: string
  title: string
  time: number
  count: number
}
let opening: Promise<IDBDatabase> | undefined
function database() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('aiae.game.analysis', 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('index', { keyPath: 'id' })
      req.result.createObjectStore('projects')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
}
export async function saveProject(id: string, p: AnalysisProject) {
  const db = await database()
  const row: Listing = {
    id,
    title: p.profile.title,
    time: Date.now(),
    count: p.inventory?.facts.length ?? 0
  }
  return new Promise<Listing>((resolve, reject) => {
    const tx = db.transaction(['index', 'projects'], 'readwrite')
    tx.oncomplete = () => resolve(row)
    tx.onabort = () => reject(tx.error)
    tx.objectStore('projects').put(p, id)
    tx.objectStore('index').put(row)
  })
}
export async function removeProject(id: string) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['index', 'projects'], 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    tx.objectStore('projects').delete(id)
    tx.objectStore('index').delete(id)
  })
}
export async function readSaved(id: string): Promise<AnalysisProject> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const req = db.transaction('projects').objectStore('projects').get(id)
    req.onsuccess = () => (req.result ? resolve(req.result) : reject(new Error('Missing project')))
    req.onerror = () => reject(req.error)
  })
}
export async function listSaved(): Promise<Listing[]> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const req = db.transaction('index').objectStore('index').getAll()
    req.onsuccess = () => resolve((req.result as Listing[]).sort((a, b) => b.time - a.time))
    req.onerror = () => reject(req.error)
  })
}
