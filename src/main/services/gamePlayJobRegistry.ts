import type { GamePlayJobSnapshot } from '@shared/gamePlayJob'
import { projectService } from './projectService'

/** Live jobs use a numeric clock. Snapshots serialize it as an ISO string. */
export type GamePlayJobRecord = Omit<GamePlayJobSnapshot, 'updatedAt'> & { updatedAt: number }

// Copies of a Studio project can have identical job IDs.
const projects = new Map<string, Map<string, GamePlayJobRecord>>()

export function recordsFor(root: string): Map<string, GamePlayJobRecord> {
  let records = projects.get(root)
  if (!records) {
    records = new Map()
    projects.set(root, records)
  }
  return records
}

export function currentRecords(): ReadonlyMap<string, GamePlayJobRecord> | undefined {
  return projectService.isOpen() ? projects.get(projectService.getRoot()) : undefined
}

/** Only a live job can be building. Archived reports are final. */
export function isGamePlayJobBuilding(jobId: string): boolean {
  return currentRecords()?.get(jobId)?.status === 'building'
}

/** After a restore, read the report associated with the restored version. */
export function forgetGamePlayJob(jobId: string): void {
  if (projectService.isOpen()) projects.get(projectService.getRoot())?.delete(jobId)
}

export function resetGamePlayJobsForTest(): void {
  projects.clear()
}
