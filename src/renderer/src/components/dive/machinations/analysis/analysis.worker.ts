import {
  scanRepository,
  archiveFiles,
  limits,
  type RepositoryFile
} from '@shared/gameAssets/analysis/repository'
import {
  createAnalysis,
  inferRepository,
  parseProject,
  type AnalysisProject
} from '@shared/gameAssets/analysis/project'
import { runAnalysis, tuneAnalysis, type TuningSpec } from '@shared/gameAssets/analysis/experiment'
import type { Genre, Lang } from '@shared/gameAssets/analysis/contract'
export type Job =
  | {
      op: 'scan'
      lang: Lang
      description: string
      title: string
      genres?: Genre[]
      root: string
      files: { file: File; path: string }[]
      zip: boolean
    }
  | { op: 'open'; file: File }
  | { op: 'run'; project: AnalysisProject }
  | { op: 'tune'; project: AnalysisProject; spec: TuningSpec }

const progress = (done: number, total: number) => self.postMessage({ progress: [done, total] })
self.onmessage = async ({ data: job }: MessageEvent<Job>) => {
  try {
    switch (job.op) {
      case 'scan': {
        const { files, root, lang } = job
        let entries: RepositoryFile[]
        if (job.zip) {
          const file = files[0]!.file
          if (file.size > limits.bytes) throw new Error('ZIP > 256 MiB')
          entries = await archiveFiles(new Uint8Array(await file.arrayBuffer()))
        } else
          entries = files.map(({ path, file }) => ({
            path,
            size: file.size,
            read: async () => new Uint8Array(await file.arrayBuffer())
          }))
        const inventory = await scanRepository(root, entries, progress)
        const profile = inferRepository(job.title, lang, job.description, inventory, job.genres)
        self.postMessage({ project: createAnalysis(profile, lang, inventory) })
        break
      }
      case 'open':
        self.postMessage({ project: parseProject(await job.file.text()) })
        break
      case 'run':
        self.postMessage({ result: runAnalysis(job.project) })
        break
      case 'tune':
        self.postMessage({ tuning: tuneAnalysis(job.project, job.spec, progress) })
        break
    }
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
