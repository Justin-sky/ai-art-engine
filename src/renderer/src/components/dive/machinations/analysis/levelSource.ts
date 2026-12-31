import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { LevelSet } from '@shared/gameAssets/levels/types'
import LevelWorker from './levels.worker?worker'

// Reopening the tab should not decompress the same archive on every visit.
const cache = new WeakMap<AnalysisProject, LevelSet>()
export function readLevels(
  project: AnalysisProject,
  signal: AbortSignal
): Promise<LevelSet | undefined> {
  const existing = project.levels ?? cache.get(project)
  if (existing) return Promise.resolve(existing)
  return new Promise((resolve, reject) => {
    const worker = new LevelWorker()
    function end() {
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    function abort() {
      end()
      reject(new Error('Cancelled'))
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }) => {
      end()
      if (data.error) reject(new Error(data.error))
      else {
        if (data.levels) cache.set(project, data.levels)
        resolve(data.levels)
      }
    }
    worker.onerror = (e) => {
      end()
      reject(new Error(e.message || 'Level worker failed'))
    }
    worker.onmessageerror = () => {
      end()
      reject(new Error('Invalid worker response'))
    }
    try {
      worker.postMessage({ ...project, inventory: undefined })
    } catch (error) {
      end()
      reject(error)
    }
  })
}
