import { randomUUID } from 'node:crypto'
import { lstatSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, parse, relative } from 'node:path'
import { app } from 'electron'
import type {
  GameCandidate,
  GameCandidateAttempt,
  GameCandidateInput,
  GameCandidatePatch,
  GameCandidateResult
} from '@shared/gameCandidate'
import type { GameAgentPlayReport } from '@shared/gameAgentPlay'
import type { GamePlaySmokeReport } from '@shared/gamePlayJob'
import { gamePlayJobIdOf } from '@shared/gamePlayJob'
import {
  normalizeGamePlaytestPlan,
  normalizeGameScene,
  type GamePlaytestPlan
} from '@shared/gameRuntime'
import { studioPlanFile, studioSceneFile } from '@shared/gameStudio'
import { writeJsonAtomic } from '../repositories/jsonFile'
import { projectService } from './projectService'
import { candidateArchive } from './gameVersionService'
import { gamePlayBuildFiles } from './gamePlayScaffold'
import { buildGameCandidateHtml } from './gamePlayBuildService'
import { getGamePlayJob, forgetGamePlayJob, readGamePlayMetadata } from './gamePlayJobService'
import { runGamePlaySmokeTest } from './gamePlaySmokeService'
import { runGameAgentPlay } from './gameAgentPlayService'
import {
  MAX_GAME_HTML,
  checkManifest,
  checkedBytes,
  digest,
  newProjectPath,
  readSourceFile,
  regularFile,
  safeDirectory,
  scanGameSource,
  storeGameObject,
  type SourceFile
} from './gameProjectStorage'

/** Candidate descriptors, including review state and locked policies, are host
 * data. Workspaces contain only immutable source blobs addressed by hash. */
interface CandidateState {
  candidate: GameCandidate
  base: SourceFile[]
  sources: SourceFile[]
  publishedHash: string
  playable?: SourceFile
  smoke?: GamePlaySmokeReport
}

const pending = new Set<string>()
const MAX_STATE = 16 * 1024 * 1024
const MAX_PATCH = 8 * 1024 * 1024
const textFile = /\.(?:js|mjs|ts|jsx|tsx|json)$/i
const assetFile = /\.(?:png|webp|jpe?g|gif|mp3|wav|ogg|glb|gltf)$/i

function fail(code: string): never {
  throw new Error('GAME_CANDIDATE_' + code)
}

function scopeOf(input: GameCandidateInput) {
  if (
    !input ||
    typeof input.workspace !== 'string' ||
    !isAbsolute(input.workspace) ||
    !projectService.isOpen()
  )
    fail('INVALID')
  const root = realpathSync.native(input.workspace)
  const path = input.projectRelativeDir
  const jobId = gamePlayJobIdOf(path)
  if (
    !jobId ||
    path !== newProjectPath(jobId) ||
    parse(root).root === root ||
    relative(root, realpathSync.native(projectService.getRoot()))
  )
    fail('INVALID')
  const project = safeDirectory(root, path)
  const key = digest(Buffer.from(project))
  const host = realpathSync.native(app.getPath('userData'))
  const folder = safeDirectory(host, 'GameCandidates', true)
  return { root, path, jobId, project, file: join(folder, key + '.json') }
}
type Scope = ReturnType<typeof scopeOf>

function load(scope: Scope): CandidateState | undefined {
  if (!regularFile(scope.file)) return
  const saved = JSON.parse(checkedBytes(scope.file, MAX_STATE).toString()) as CandidateState
  if (
    saved.candidate?.projectRelativeDir !== scope.path ||
    !Array.isArray(saved.candidate.attempts)
  )
    fail('INVALID')
  checkManifest(saved.base)
  checkManifest(saved.sources)
  if (saved.playable) checkManifest([saved.playable])
  if (saved.candidate.status === 'verifying' && !pending.has(scope.file)) {
    saved.candidate.status = 'failed'
    saved.candidate.error = 'GAME_CANDIDATE_INTERRUPTED'
    save(scope, saved)
  }
  return saved
}

function save(scope: Scope, state: CandidateState) {
  state.candidate.updatedAt = new Date().toISOString()
  if (Buffer.byteLength(JSON.stringify(state, null, 2)) > MAX_STATE) fail('TOO_LARGE')
  writeJsonAtomic(scope.file, state)
}

function current(scope: Scope) {
  if (
    !projectService.isOpen() ||
    relative(scope.root, realpathSync.native(projectService.getRoot()))
  )
    fail('PROJECT_CHANGED')
  safeDirectory(scope.root, scope.path)
  if (getGamePlayJob(scope.jobId)?.status === 'building') fail('BUSY')
}

function published(project: string) {
  if (!lstatSync(join(project, 'dist'), { throwIfNoEntry: false })) return ''
  const file = join(safeDirectory(project, 'dist'), 'single.html')
  return regularFile(file) ? digest(checkedBytes(file, MAX_GAME_HTML)) : ''
}

function unchanged(scope: Scope, state: CandidateState) {
  current(scope)
  if (
    published(scope.project) !== state.publishedHash ||
    JSON.stringify(scanGameSource(scope.project)) !== JSON.stringify(state.base)
  )
    fail('BASE_CHANGED')
}

function planOf(input: GamePlaytestPlan) {
  const plan = normalizeGamePlaytestPlan(input)
  if (!plan?.assertions.length) fail('PLAN')
  return plan
}

function readPlans(project: string, extra?: GamePlaytestPlan) {
  const file = join(project, studioPlanFile)
  let original: GamePlaytestPlan | undefined
  if (regularFile(file)) {
    try {
      const saved = JSON.parse(checkedBytes(file).toString())
      original = planOf(JSON.parse(saved.scenario))
    } catch {
      fail('PLAN')
    }
  }
  const requested = extra === undefined ? undefined : planOf(extra)
  const plan =
    original ??
    requested ??
    planOf({ seed: 'run-1', assertions: [{ path: 'score', op: 'gte', value: 1 }] })
  const additionalPlan =
    requested && JSON.stringify(requested) !== JSON.stringify(plan) ? requested : undefined
  return { plan, additionalPlan }
}

function scaffold(project: string) {
  for (const is3d of [false, true]) {
    if (
      gamePlayBuildFiles(is3d).every(
        (f) =>
          checkedBytes(join(project, f.path)).toString().replace(/\r\n/g, '\n').trim() ===
          f.content.trim()
      )
    )
      return is3d
  }
  return fail('INVALID')
}

function editable(path: string) {
  return (
    typeof path === 'string' &&
    path.length <= 512 &&
    /^(?:src|assets)\//.test(path) &&
    (textFile.test(path) || assetFile.test(path)) &&
    path.toLowerCase() !== 'src/core/studio.js' &&
    path
      .split('/')
      .every(
        (part) =>
          /^[\p{L}\p{N}_-][\p{L}\p{N}_ .-]*$/u.test(part) &&
          !/^(?:node_modules|coverage|dist)$/i.test(part) &&
          !/(^|[._-])(tests?|specs?|playtests?|fixtures?|acceptance|checks?|assertions?|harness)([._-]|$)/i.test(
            part
          )
      )
  )
}

function patchBytes(file: GameCandidatePatch) {
  if (file.delete !== undefined && typeof file.delete !== 'boolean') fail('INVALID')
  if (file.delete) {
    if (
      file.content !== undefined ||
      file.base64 !== undefined ||
      file.path === 'src/main.js' ||
      file.path === studioSceneFile
    )
      fail('PROTECTED')
    return
  }
  if (textFile.test(file.path)) {
    if (
      typeof file.content !== 'string' ||
      file.content.includes('\0') ||
      file.base64 !== undefined
    )
      fail('INVALID')
    if (file.path === studioSceneFile) {
      try {
        if (!normalizeGameScene(JSON.parse(file.content))) fail('INVALID')
      } catch {
        fail('INVALID')
      }
    }
    return Buffer.from(file.content)
  }
  if (
    !file.base64 ||
    typeof file.base64 !== 'string' ||
    file.base64.length > MAX_PATCH * 1.4 ||
    file.content !== undefined
  )
    fail('INVALID')
  const bytes = Buffer.from(file.base64, 'base64')
  if (bytes.toString('base64') !== file.base64) fail('INVALID')
  return bytes
}

function patch(state: CandidateState, input: GameCandidateInput, store: string) {
  if (
    !Array.isArray(input.files) ||
    input.files.length > 128 ||
    (!input.files.length && !input.reset)
  )
    fail('INVALID')
  const files = new Map((input.reset ? state.base : state.sources).map((r) => [r.path, r]))
  const edits = new Map<string, Buffer | undefined>()
  let total = 0
  for (const file of input.files) {
    if (!file || !editable(file.path) || edits.has(file.path)) fail('PROTECTED')
    const bytes = patchBytes(file)
    total += bytes?.length ?? 0
    if (total > MAX_PATCH) fail('TOO_LARGE')
    edits.set(file.path, bytes)
    if (bytes) files.set(file.path, { path: file.path, bytes: bytes.length, hash: digest(bytes) })
    else if (!files.delete(file.path)) fail('INVALID')
  }
  const list = [...files.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  checkManifest(list)
  for (const item of list) {
    const parts = item.path.split('/')
    while (parts.length > 1) {
      parts.pop()
      if (files.has(parts.join('/'))) fail('INVALID')
    }
  }
  for (const data of edits.values()) if (data) storeGameObject(store, data)
  state.sources = list
  state.candidate.revision = randomUUID()
  state.candidate.status = 'draft'
  delete state.candidate.error
  delete state.playable
  delete state.smoke
}

function start(scope: Scope, input: GameCandidateInput): CandidateState {
  current(scope)
  scaffold(scope.project)
  const plans = readPlans(scope.project, input.plan)
  const publishedHash = published(scope.project)
  const { sources, id } = candidateArchive(scope.root, scope.path, true).baseline()
  const now = new Date().toISOString()
  const candidate: GameCandidate = {
    id: randomUUID(),
    revision: randomUUID(),
    projectRelativeDir: scope.path,
    objective: typeof input.objective === 'string' ? input.objective.trim().slice(0, 2000) : '',
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    baselineId: id,
    ...plans,
    attempts: []
  }
  return { candidate, base: sources, sources, publishedHash }
}

function passed(report: GameAgentPlayReport | undefined, plan: GamePlaytestPlan) {
  return (
    report?.status === 'pass' &&
    report.deterministic === true &&
    report.errors.length === 0 &&
    report.runs.length === 2 &&
    report.runs.every(
      (r, i) =>
        r.heldOut === i > 0 &&
        (i > 0 || r.seed === plan.seed) &&
        r.status === 'pass' &&
        r.deterministic === true &&
        !r.errors &&
        r.checks.length >= (plan.assertions?.length || 1) &&
        r.checks.every((c) => c.passed === true)
    )
  )
}

async function verify(
  scope: Scope,
  state: CandidateState,
  signal?: AbortSignal,
  recordedPlan?: GamePlaytestPlan
) {
  const c = state.candidate
  const attempt: GameCandidateAttempt = {
    at: new Date().toISOString(),
    revision: randomUUID(),
    status: 'failed'
  }
  c.status = 'verifying'
  c.revision = attempt.revision
  delete c.error
  delete state.playable
  delete state.smoke
  save(scope, state)
  pending.add(scope.file)
  const check = () => {
    if (signal?.aborted) fail('CANCELLED')
    current(scope)
  }
  const test = async (html: string, plan: GamePlaytestPlan) => {
    check()
    return runGameAgentPlay(
      {
        html,
        mode: 'test',
        trusted: true,
        screenshot: true,
        plan,
        seeds: [plan.seed!, randomUUID()]
      },
      signal
    )
  }
  try {
    check()
    unchanged(scope, state)
    const archive = candidateArchive(scope.root, scope.path)
    if (JSON.stringify(state.sources) === JSON.stringify(state.base)) fail('NO_CHANGES')
    const files = new Map<string, Buffer>()
    for (const f of state.sources) {
      if (f.path === 'index.template.html' || /^(?:src|assets)\//.test(f.path))
        files.set(f.path, readSourceFile(archive.store, f))
    }
    const html = await buildGameCandidateHtml(files, scaffold(scope.project))
    check()
    // The startup check runs on the same bytes later tested and published.
    const probe = '.candidate-' + randomUUID() + '.html'
    const probeFile = join(dirname(scope.project), probe)
    writeFileSync(probeFile, html, { flag: 'wx' })
    try {
      state.smoke = await runGamePlaySmokeTest({
        htmlRelativePath: scope.path.slice(0, -'project'.length) + probe
      })
    } finally {
      rmSync(probeFile, { force: true })
    }
    if (!state.smoke.ok)
      throw new Error(['GAME_CANDIDATE_SMOKE', ...state.smoke.errors].join(' · '))
    attempt.report = await test(html, c.plan)
    if (c.additionalPlan) attempt.additionalReport = await test(html, c.additionalPlan)
    if (recordedPlan) {
      attempt.recordedPlan = planOf(recordedPlan)
      attempt.recordedReport = await test(html, attempt.recordedPlan)
    }
    check()
    if (
      !passed(attempt.report, c.plan) ||
      (attempt.recordedPlan && !passed(attempt.recordedReport, attempt.recordedPlan)) ||
      (c.additionalPlan && !passed(attempt.additionalReport, c.additionalPlan))
    )
      fail('UNVERIFIED')
    unchanged(scope, state)
    const bytes = Buffer.from(html)
    const { store } = candidateArchive(scope.root, scope.path)
    state.playable = {
      path: 'single.html',
      hash: storeGameObject(store, bytes),
      bytes: bytes.length
    }
    c.status = 'passed'
    attempt.status = 'passed'
  } catch (e) {
    c.status = 'failed'
    attempt.error = c.error = (e instanceof Error ? e.message : String(e)).slice(0, 2400)
  } finally {
    // Retain compact historical outcomes. Only this revision carries evidence.
    c.attempts = [
      attempt,
      ...c.attempts
        .slice(0, 15)
        .map(({ at, status, error, revision }) => ({ at, status, error, revision }))
    ]
    try {
      save(scope, state)
    } finally {
      pending.delete(scope.file)
    }
  }
}

function requireCandidate(scope: Scope, input: GameCandidateInput) {
  const state = load(scope)
  if (!state || state.candidate.id !== input.candidateId) fail('NOT_FOUND')
  if (input.revision !== undefined && input.revision !== state.candidate.revision) fail('REVISION')
  return state
}

/** Agent-safe surface: never routes to the confirmation operation. */
export async function manageGameCandidate(
  input: GameCandidateInput,
  signal?: AbortSignal
): Promise<GameCandidateResult> {
  const scope = scopeOf(input)
  const action = input.action
  if (action === 'accept') fail('CONFIRM')
  if (action === 'status' && !input.candidateId) {
    const candidate = load(scope)?.candidate
    return { candidate, versionId: candidate?.versionId }
  }
  if (action === 'start') {
    const previous = load(scope)
    if (previous && !['accepted', 'discarded'].includes(previous.candidate.status)) fail('ACTIVE')
    const state = start(scope, input)
    save(scope, state)
    return {
      candidate: state.candidate,
      files: state.sources.filter((f) => editable(f.path)).map((f) => f.path)
    }
  }
  const state = requireCandidate(scope, input)
  const c = state.candidate
  if (action === 'status') return { candidate: c, versionId: c.versionId }
  if (!['preview', 'read', 'patch', 'verify', 'discard'].includes(action)) fail('INVALID')
  if (pending.has(scope.file) && action !== 'preview' && action !== 'read') fail('BUSY')
  if (
    c.status === 'discarded' ||
    (c.status === 'accepted' && !['preview', 'read'].includes(action))
  )
    fail('INVALID')
  if (action === 'discard') {
    c.status = 'discarded'
    delete state.playable
    save(scope, state)
    return { candidate: c }
  }
  const archive = candidateArchive(scope.root, scope.path)
  if (action === 'patch') {
    patch(state, input, archive.store)
    save(scope, state)
  } else if (action === 'verify') {
    await verify(scope, state, signal, input.recordedPlan)
    if (
      !projectService.isOpen() ||
      relative(scope.root, realpathSync.native(projectService.getRoot()))
    )
      fail('PROJECT_CHANGED')
  }
  const result: GameCandidateResult = {
    candidate: c,
    files: state.sources.filter((f) => editable(f.path)).map((f) => f.path)
  }
  if (action === 'read') {
    if (input.path !== undefined) {
      const source = state.sources.find((f) => f.path === input.path)
      if (
        !source ||
        !editable(source.path) ||
        !textFile.test(source.path) ||
        source.bytes > MAX_PATCH
      )
        fail('PROTECTED')
      result.content = readSourceFile(archive.store, source).toString()
    }
  } else if (action === 'preview') {
    result.changes = archive.diff(state.base, state.sources)
    if ((c.status === 'passed' || c.status === 'accepted') && state.playable)
      result.html = readSourceFile(archive.store, state.playable).toString()
  }
  return result
}

/** Called only from the user's explicit approval handler, never an Agent tool.
 * Check the exact previewed revision, original sources, dist and every object
 * synchronously before the backup + transactional switch. */
export async function acceptGameCandidate(input: GameCandidateInput): Promise<GameCandidateResult> {
  if (input.action !== 'accept' || !input.revision) fail('CONFIRM')
  const scope = scopeOf(input)
  const state = requireCandidate(scope, input)
  const c = state.candidate
  const attempt = c.attempts[0]
  if (
    c.status !== 'passed' ||
    !state.playable ||
    !state.smoke?.ok ||
    attempt?.revision !== c.revision ||
    attempt.status !== 'passed' ||
    !passed(attempt.report, c.plan) ||
    (attempt.recordedPlan && !passed(attempt.recordedReport, attempt.recordedPlan)) ||
    (c.additionalPlan && !passed(attempt.additionalReport, c.additionalPlan))
  )
    fail('UNVERIFIED')
  unchanged(scope, state)
  const archive = candidateArchive(scope.root, scope.path)
  const changes = archive.diff(state.base, state.sources)
  if (!changes.length || changes.some((f) => !editable(f.path))) fail('PROTECTED')
  const bytes = readSourceFile(archive.store, state.playable)
  const buildHtmlRelativePath = scope.path + '/dist/single.html'
  const versionId = archive.publish(state.base, state.sources, bytes, {
    jobId: scope.jobId,
    projectRelativeDir: scope.path,
    status: 'done',
    ...readGamePlayMetadata(scope.project),
    updatedAt: new Date().toISOString(),
    logs: ['Candidate ' + c.id, 'Verified revision ' + c.revision, c.objective],
    bytes: bytes.length,
    buildHtmlRelativePath,
    smoke: { ...state.smoke, htmlRelativePath: buildHtmlRelativePath }
  })
  c.versionId = versionId
  c.status = 'accepted'
  forgetGamePlayJob(scope.jobId)
  save(scope, state)
  return { candidate: c, versionId, changes }
}
