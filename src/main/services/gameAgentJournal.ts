import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { dirname, join, isAbsolute, relative, parse } from 'node:path'
import { gamePlayJobIdOf } from '@shared/gamePlayJob'
import {
  normalizeGameObject,
  normalizeGamePoint,
  normalizeGameRecording,
  validGameObjectId,
  type GameFeedback
} from '@shared/gameRuntime'
import type { GameBase, GameMilestoneEvent, GameRecall } from '@shared/gameAgent'
import { writeJsonAtomic } from '../repositories/jsonFile'
import { projectService } from './projectService'
import {
  badGamePath,
  checkedBytes,
  newProjectPath,
  regularFile,
  safeDirectory
} from './gameProjectStorage'

interface Stored extends GameRecall {
  ready?: { candidateId: string; revision: string }
  captures?: { id: string; feedback: GameFeedback }[]
}
const active = new Set<string>()
export function gameRoot(base: GameBase) {
  if (
    !base ||
    typeof base.workspace !== 'string' ||
    !isAbsolute(base.workspace) ||
    !projectService.isOpen()
  )
    badGamePath()
  const root = realpathSync.native(base.workspace)
  const id = gamePlayJobIdOf(base.projectRelativeDir)
  if (
    !id ||
    !/^[a-zA-Z0-9][\w-]{0,127}$/.test(id) ||
    base.projectRelativeDir !== newProjectPath(id) ||
    parse(root).root === root ||
    relative(root, realpathSync.native(projectService.getRoot()))
  )
    badGamePath()
  return safeDirectory(root, base.projectRelativeDir)
}
const maxJournal = 10 * 1024 * 1024
function file(base: GameBase) {
  return join(dirname(gameRoot(base)), '.agent-memory.json')
}
function read(base: GameBase): Stored {
  const path = file(base)
  if (!regularFile(path)) return { revision: '', decisions: '', events: [] }
  const data = JSON.parse(checkedBytes(path, maxJournal).toString()) as Stored
  if (
    !data ||
    typeof data.revision !== 'string' ||
    typeof data.decisions !== 'string' ||
    !Array.isArray(data.events) ||
    data.events.some((e) => !e || typeof e.text !== 'string') ||
    (data.captures && !Array.isArray(data.captures))
  )
    throw new Error('GAME_MEMORY_INVALID')
  return data
}
function store(base: GameBase, data: Stored) {
  if (Buffer.byteLength(JSON.stringify(data, null, 2)) > maxJournal)
    throw new Error('GAME_MEMORY_SIZE')
  writeJsonAtomic(file(base), data)
}
export function recallGame(base: GameBase): GameRecall {
  const { revision, decisions, events } = read(base)
  return { revision, decisions, events }
}
export function rememberGame(base: GameBase, text: string, revision: string) {
  const data = read(base)
  if (typeof text !== 'string' || text.length > 6000 || revision !== data.revision)
    throw new Error('GAME_PLAN_CONFLICT')
  data.decisions = text
  data.revision = randomUUID()
  store(base, data)
}
export function logGame(base: GameBase, kind: GameMilestoneEvent, text: string, version?: string) {
  const data = read(base)
  data.events = [
    { at: new Date().toISOString(), kind, text: text.slice(0, 1400), version },
    ...data.events
  ].slice(0, 100)
  store(base, data)
}
// A case variant of an existing Windows game must contend for the same lock.
function workKey(base: GameBase) {
  const path = gameRoot(base)
  return process.platform === 'win32' ? path.toLowerCase() : path
}
export function beginGameWork(base: GameBase) {
  const key = workKey(base)
  if (active.has(key)) throw new Error('GAME_AGENT_BUSY')
  active.add(key)
  return () => active.delete(key)
}
export function gameWorking(base: GameBase) {
  return active.has(workKey(base))
}
export function markReviewed(base: GameBase, candidateId?: string, revision?: string) {
  const data = read(base)
  data.ready = candidateId && revision ? { candidateId, revision } : undefined
  store(base, data)
}
export function reviewed(base: GameBase, candidateId: string, revision: string) {
  const ready = read(base).ready
  return !!ready && ready.candidateId === candidateId && ready.revision === revision
}
export function cleanFeedback(value: GameFeedback): GameFeedback {
  if (
    !value ||
    typeof value.state !== 'string' ||
    typeof value.title !== 'string' ||
    !Array.isArray(value.logs)
  )
    throw new Error('GAME_FEEDBACK_INVALID')
  const recording = value.recording && normalizeGameRecording(value.recording)
  if (value.recording && !recording) throw new Error('GAME_RECORDING_INVALID')
  if (
    value.image !== undefined &&
    (typeof value.image !== 'string' ||
      value.image.length > 1400000 ||
      !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value.image))
  )
    throw new Error('GAME_IMAGE_INVALID')
  const object = normalizeGameObject(value.object)
  if (object) delete object.texture
  return {
    state: value.state.slice(0, 5000),
    title: value.title.slice(0, 200),
    logs: value.logs.slice(-12).map((s) => String(s).slice(0, 420)),
    editing: value.editing === true,
    debug: value.debug === true,
    ...(value.image ? { image: value.image } : {}),
    ...(recording ? { recording } : {}),
    ...(object ? { object } : {}),
    ...(validGameObjectId(value.selected) ? { selected: value.selected } : {}),
    point: normalizeGamePoint(value.point) ?? undefined,
    fps: Number.isFinite(value.fps) ? Number(value.fps) : undefined
  }
}
export function saveFeedback(base: GameBase, feedback: GameFeedback) {
  const data = read(base)
  const id = randomUUID()
  data.captures = [{ id, feedback: cleanFeedback(feedback) }, ...(data.captures ?? [])].slice(0, 4)
  store(base, data)
  return id
}
export function getFeedback(base: GameBase, id: string) {
  const capture = read(base).captures?.find((item) => item?.id === id)
  if (!capture) throw new Error('GAME_FEEDBACK_EXPIRED')
  return cleanFeedback(capture.feedback)
}
