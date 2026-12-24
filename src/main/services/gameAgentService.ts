import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { GameDeskInput, GameDeskResult, GamePlayCommand, GameBase } from '@shared/gameAgent'
import { gameContextForAgent } from '@shared/gameAgent'
import type { GameCandidate, GameCandidateInput } from '@shared/gameCandidate'
import { normalizeGamePlaytestPlan, type GamePlaytestPlan } from '@shared/gameRuntime'
import type { GameAgentPlayReport } from '@shared/gameAgentPlay'
import { projectService } from './projectService'
import {
  gameRoot,
  gameWorking,
  getFeedback,
  logGame,
  markReviewed,
  recallGame,
  rememberGame,
  reviewed,
  saveFeedback,
  beginGameWork
} from './gameAgentJournal'
import { MAX_GAME_HTML, checkedBytes, safeDirectory, regularFile } from './gameProjectStorage'
import { manageGameVersions } from './gameVersionService'
import { gameStudio, readGameWorkspaceHtml } from './gameWorkspaceService'
import { runGameAgentPlay } from './gameAgentPlayService'
import { acceptGameCandidate, manageGameCandidate } from './gameCandidateService'

export function playSummary(report?: GameAgentPlayReport) {
  if (!report) return
  return {
    status: report.status,
    deterministic: report.deterministic,
    errors: report.errors.slice(-4),
    durationMs: report.durationMs,
    runs: report.runs.map((r) => ({
      status: r.status,
      heldOut: r.heldOut,
      input: r.input,
      changed: r.changed,
      fps: r.fps,
      checks: r.checks,
      errors: r.errors,
      frames: r.frames,
      ...(!r.heldOut
        ? {
            seed: r.seed,
            before: r.before,
            after: r.after,
            collisions: r.collisions.slice(-12),
            logs: r.logs.slice(-6),
            diagnostics: r.diagnostics.slice(-8)
          }
        : {})
    }))
  }
}
export function candidateSummary(c?: GameCandidate) {
  if (!c) return
  const current = c.attempts[0]?.revision === c.revision ? c.attempts[0] : undefined
  return {
    id: c.id,
    status: c.status,
    revision: c.revision,
    objective: c.objective,
    error: c.error,
    baselineId: c.baselineId,
    versionId: c.versionId,
    attempts: c.attempts.length,
    report: playSummary(current?.report),
    additionalReport: playSummary(current?.additionalReport),
    recordedReport: playSummary(current?.recordedReport)
  }
}
export async function playGameVersion(
  base: GameBase,
  command: GamePlayCommand,
  signal?: AbortSignal
) {
  const root = gameRoot(base)
  let html: string | undefined
  if (command.versionId) {
    const history = await manageGameVersions({ ...base, action: 'list' })
    const version = history.versions.find((v) => v.id === command.versionId)
    if (!version?.entry) throw new Error('GAME_AGENT_NO_VERSION')
    html = (await readGameWorkspaceHtml({ workspace: base.workspace, path: version.entry })).html
  } else {
    const path = join(safeDirectory(root, 'dist'), 'single.html')
    if (regularFile(path)) html = checkedBytes(path, MAX_GAME_HTML).toString()
  }
  if (!html) throw new Error('GAME_AGENT_NO_BUILD')
  const doc = await gameStudio({ ...base, action: 'open' })
  const mode = command.mode
  let plan = command.plan
  if (mode === 'test' && doc.plan?.scenario) plan = JSON.parse(doc.plan.scenario)
  const valid = normalizeGamePlaytestPlan(plan ?? {})
  if (!valid) throw new Error('GAME_AGENT_PLAN')
  if (mode === 'test' && !valid.assertions.length) throw new Error('GAME_AGENT_NO_ASSERTIONS')
  gameRoot(base)
  return runGameAgentPlay(
    {
      html,
      plan: valid,
      trusted: true,
      screenshot: true,
      mode,
      seeds: mode === 'test' ? [valid.seed, randomUUID()] : [valid.seed]
    },
    signal
  )
}

/** The renderer may inspect, explicitly approve or discard a particular reviewed revision.
 * The model tool deliberately has no path to approve or restore files. */
export async function gameAgentDesk(input: GameDeskInput): Promise<GameDeskResult> {
  const base = { workspace: input.workspace, projectRelativeDir: input.projectRelativeDir }
  gameRoot(base)
  let feedbackId: string | undefined
  let data
  if (input.action === 'remember') rememberGame(base, input.text, input.revision)
  else if (input.action === 'feedback') feedbackId = saveFeedback(base, input.feedback)
  else if (input.action === 'preview' || input.action === 'accept' || input.action === 'discard') {
    if (!input.candidateId || !input.revision) throw new Error('GAME_CANDIDATE_REVISION')
    const args = { ...base, candidateId: input.candidateId, revision: input.revision }
    if (input.action === 'preview') {
      data = await manageGameCandidate({ ...args, action: 'preview' })
      if (data.candidate?.revision !== input.revision) throw new Error('GAME_CANDIDATE_REVISION')
    } else {
      const release = beginGameWork(base)
      try {
        if (input.action === 'accept') {
          if (!reviewed(base, input.candidateId, input.revision))
            throw new Error('GAME_CANDIDATE_UNVERIFIED')
          data = await acceptGameCandidate({ ...args, action: 'accept' })
        } else {
          const status = await manageGameCandidate({ ...base, action: 'status' })
          if (
            status.candidate?.id !== input.candidateId ||
            status.candidate.revision !== input.revision
          )
            throw new Error('GAME_CANDIDATE_REVISION')
          data = await manageGameCandidate({ ...args, action: 'discard' })
        }
        markReviewed(base)
        logGame(
          base,
          input.action === 'accept' ? 'accepted' : 'discarded',
          data.candidate?.objective ?? input.candidateId,
          data.versionId
        )
      } finally {
        release()
      }
    }
  } else if (input.action !== 'status') throw new Error('GAME_AGENT_ACTION')
  data ??= await manageGameCandidate({ ...base, action: 'status' })
  const c = data.candidate
  const working = gameWorking(base)
  const canAccept = !working && c?.status === 'passed' && reviewed(base, c.id, c.revision)
  // Do not send image bytes or full input tapes on each poll.
  if (c && input.action !== 'preview')
    data.candidate = {
      ...c,
      plan: {},
      additionalPlan: undefined,
      attempts: c.attempts
        .slice(0, 12)
        .map((a) => ({ at: a.at, revision: a.revision, status: a.status, error: a.error }))
    }
  return { ...data, working, canAccept, feedbackId, memory: recallGame(base) }
}
function baseFor(args: Record<string, unknown>): GameBase {
  if (typeof args.projectRelativeDir !== 'string') throw new Error('GAME_AGENT_TARGET')
  const base = { workspace: projectService.getRoot(), projectRelativeDir: args.projectRelativeDir }
  gameRoot(base)
  return base
}
export async function gameAgentInspect(args: Record<string, unknown>, signal?: AbortSignal) {
  const base = baseFor(args)
  if (args.action === 'context') {
    const memory = gameContextForAgent(recallGame(base))
    const doc = await gameStudio({ ...base, action: 'open' })
    const versions = await manageGameVersions({ ...base, action: 'list' })
    const feedback =
      typeof args.feedbackId === 'string' ? getFeedback(base, args.feedbackId) : undefined
    return {
      memory,
      plan: doc.plan ? { ...doc.plan, reviews: undefined } : undefined,
      currentId: versions.currentId,
      versions: versions.versions
        .slice(0, 15)
        .map((v) => ({ id: v.id, title: v.label, status: v.status })),
      feedback: feedback
        ? { ...feedback, image: undefined, recording: feedback.recording?.frames }
        : undefined,
      mcpImages: feedback?.image ? [feedback.image] : []
    }
  }
  if (args.action === 'diff' && typeof args.versionId === 'string') {
    const d = await manageGameVersions({ ...base, action: 'diff', versionId: args.versionId })
    return { changes: d.changes?.slice(0, 30) }
  }
  if (args.action !== 'test' && args.action !== 'observe' && args.action !== 'play')
    throw new Error('GAME_AGENT_ACTION')
  const input = {
    mode: args.action,
    versionId: typeof args.versionId === 'string' ? args.versionId : undefined,
    plan: args.plan as GamePlaytestPlan | undefined
  } as GamePlayCommand
  if (args.action === 'play' && typeof args.feedbackId === 'string') {
    const r = getFeedback(base, args.feedbackId).recording
    if (!r || r.truncated) throw new Error('GAME_RECORDING_INVALID')
    input.plan = { seed: r.seed, steps: r.steps }
  }
  const report = await playGameVersion(base, input, signal)
  return { ...playSummary(report), mcpImages: report.screenshot ? [report.screenshot] : [] }
}
export async function gameAgentCandidate(args: Record<string, unknown>, signal?: AbortSignal) {
  const base = baseFor(args)
  const action = args.action as GameCandidateInput['action']
  if (!['start', 'read', 'patch', 'verify', 'status'].includes(action))
    throw new Error('GAME_AGENT_ACTION')
  const release = beginGameWork(base)
  try {
    const data = await manageGameCandidate(
      {
        ...base,
        action,
        candidateId: typeof args.candidateId === 'string' ? args.candidateId : undefined,
        objective: typeof args.objective === 'string' ? args.objective : undefined,
        files: args.files as GameCandidateInput['files'],
        path: typeof args.path === 'string' ? args.path : undefined,
        plan: args.plan as GamePlaytestPlan | undefined
      },
      signal
    )
    const c = data.candidate
    if (c && action === 'verify') {
      signal?.throwIfAborted()
      if (c.status === 'passed') markReviewed(base, c.id, c.revision)
      logGame(base, c.status === 'passed' ? 'review' : 'failed', c.error || c.objective, c.id)
    }
    if (c && action === 'start') logGame(base, 'goal', c.objective, c.id)
    const image = action === 'verify' && c?.attempts[0]?.report?.screenshot
    return {
      candidate: candidateSummary(c),
      files: data.files,
      content: data.content,
      mcpImages: image ? [image] : []
    }
  } finally {
    release()
  }
}
