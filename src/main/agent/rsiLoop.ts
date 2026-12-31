import { existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { defErr, defErrSimple, fail, formatBi } from '@shared/errors/appError'
import {
  extendRsiConfig,
  validRsiExtension,
  rsiCeiling,
  validateRsiConfig,
  type RsiBudget,
  type RsiConfig,
  type RsiProgress
} from '@shared/rsi'
import { readJsonFile, writeJsonAtomic } from '../repositories/jsonFile'
import { progressNotes } from './agentProgress'
import {
  changesForReview,
  checkCandidate,
  propose,
  review,
  type Candidate,
  type RsiReviewStep,
  type RsiProposalStep,
  type RsiToolEvent,
  type Review
} from './rsiCandidate'
import { improve } from './rsiEvaluation'
import { LiveSteering } from './liveSteering'
import { RsiLearning } from './rsiLearning'
import {
  createRsiQuery,
  displayProjectRoot,
  checkRsiUsage,
  InvalidRsiResponse,
  RsiLimit,
  RsiOutputLimit,
  type RsiInfer
} from './rsiQuery'
import type { RsiQuery } from './rsiQuery'
import { RsiWorkspace } from './rsiWorkspace'

export interface GameVerification {
  readonly projectRelativeDir: string
  initialCandidate(ws: RsiWorkspace): Promise<Candidate>
  prepare(query: RsiQuery, signal: AbortSignal): Promise<string>
  verify(candidate: Candidate, signal: AbortSignal): Promise<string>
  ready(candidate: Candidate, signal: AbortSignal): Promise<string>
  close(): Promise<void>
}
interface RunOptions {
  game?: GameVerification
  home: string
  workspace: string
  id: string
  objective: string
  config: RsiConfig
  budget?: RsiBudget
  resume: boolean
  signal: AbortSignal
  infer: RsiInfer
  steering?: LiveSteering
  remoteFiles?: import('./rsiWorkspace').RemoteProjectFiles
  /** Optional independent agents. Each assessment goes through the same budget ledger. */
  reviewers?: RsiInfer[]
  progress: (value: RsiProgress) => void
  note?: (text: string) => void
  tool?: (event: RsiToolEvent) => void
  approve: (question: string, changes: string, signal: AbortSignal) => Promise<boolean>
}

interface Checkpoint {
  steering?: string[]
  pendingRevision?: number
  verifiedRevision?: number
  gameProject?: string
  workspace: string
  objective: string
  config: RsiConfig
  originals: ReturnType<RsiWorkspace['dump']>
  progress: RsiProgress
  best: Candidate
  step?: RsiProposalStep
  pending?: Candidate
  assessment?: Review
  evaluations?: Review[]
  reviewStep?: RsiReviewStep & { role: 'evaluate' | 'verify'; reviewer: number }
  verified: boolean
  applying?: boolean
  applied?: boolean
  result?: { text: string; completed: boolean }
}

const badRun = defErrSimple(
  'rsi.badRun',
  '任务配置或恢复记录无效，请重新开始。',
  'Invalid run configuration or checkpoint. Start a new task.'
)
const interrupted = defErrSimple(
  'rsi.interrupted',
  '上次写回中断。请检查工程中的文件，本次不会重复写入。',
  'The prior write was interrupted. Inspect the project. Changes will not be applied again.'
)
const baseline = defErrSimple(
  'rsi.baseline',
  '已记录初始状态，尚无候选答案。',
  'Initial state recorded. No proposed answer yet.'
)
const evaluating = defErrSimple(
  'rsi.evaluating',
  '候选方案已生成，接下来会按验收标准独立评审。',
  'The proposal is ready for independent review against the acceptance criteria.'
)
const verifying = defErr(
  'rsi.verifying',
  (score: number) => `评审得分 ${score}/100，接下来会做最终复核。`,
  (score: number) => `The proposal scored ${score}/100. Final verification is next.`
)
const invalid = defErrSimple(
  'rsi.invalid',
  '候选方案或评审结果格式无效。',
  'Invalid candidate or review format.'
)
const failed = defErrSimple('rsi.failed', '文件检查未通过', 'File checks failed')
const veto = defErrSimple('rsi.veto', '最终复核未通过', 'Final verification failed')
const question = defErrSimple(
  'rsi.question',
  'RSI 复核通过。是否将以下更改写入工程？',
  'RSI verification passed. Apply these changes to the project?'
)
const declined = defErrSimple(
  'rsi.declined',
  '未获写回授权，已丢弃候选改动。',
  'Write not approved. Candidate changes discarded.'
)
const written = defErrSimple('rsi.written', '复核通过并已写回', 'Verified and applied')
type Usage = { used: string; limit: string }
const budgetMessages = {
  tokens: defErr(
    'rsi.tokens',
    ({ used, limit }: Usage) => `Token 预算不足，已用 ${used} / ${limit} Token。`,
    ({ used, limit }: Usage) => `Insufficient token budget. Used ${used} of ${limit} tokens.`
  ),
  time: defErr(
    'rsi.time',
    ({ used, limit }: Usage) => `已达到运行时间上限，已用 ${used} / ${limit} 分钟。`,
    ({ used, limit }: Usage) => `Time limit reached. Used ${used} of ${limit} minutes.`
  ),
  cost: defErr(
    'rsi.cost',
    ({ used, limit }: Usage) => `预估费用预算不足，已用 $${used} / $${limit}。`,
    ({ used, limit }: Usage) => `Insufficient estimated cost budget. Used $${used} of $${limit}.`
  )
}
const paused = defErrSimple(
  'rsi.paused',
  '已暂停并保存进度。可在任务栏选择“追加预算”继续，也可结束任务。',
  'Paused with progress saved. Increase the budget to continue, or end this task.'
)
const noWrite = defErrSimple(
  'rsi.noWrite',
  '待确认的改动尚未写入工程。',
  'Pending changes have not been applied.'
)
function describeBudget(kind: RsiLimit['kind'], p: RsiProgress, c: RsiConfig): string {
  const usage =
    kind === 'time'
      ? { used: (p.elapsedMs / 60000).toFixed(2), limit: String(c.minutes) }
      : kind === 'cost'
        ? { used: String(Number((p.usd ?? 0).toFixed(8))), limit: String(c.maxUsd) }
        : { used: p.tokens.toLocaleString('en-US'), limit: c.maxTokens.toLocaleString('en-US') }
  return formatBi(budgetMessages[kind], usage)
}
const stalled = defErrSimple(
  'rsi.stalled',
  '连续多轮无提升，已停止。',
  'Stopped after consecutive rounds without improvement.'
)
const rounds = defErrSimple('rsi.rounds', '已达到轮数上限。', 'Round limit reached.')
const discarded = defErrSimple(
  'rsi.discarded',
  '未通过最终验收，未写入工程。',
  'Final acceptance incomplete. No files were applied.'
)
const partial = defErrSimple('rsi.partial', '以下为未验收的最佳草稿', 'Best unverified draft')
const skipped = defErrSimple(
  'rsi.skipped',
  '任务已完成，经验或策略评测未全部完成。',
  'Task complete. Learning or strategy evaluation did not finish.'
)

function runPath(home: string, id: string): string {
  if (!home || !/^[a-zA-Z0-9_-]{1,96}$/.test(id)) throw fail(badRun)
  return join(home, 'rsi-runs', id + '.json')
}

export function clearRsiRun(home: string, id: string): void {
  const path = runPath(home, id)
  if (existsSync(path)) unlinkSync(path)
}

function loadRun(
  options: RunOptions,
  path: string,
  workspace: string,
  config: RsiConfig
): Checkpoint {
  const { objective } = options
  if (
    !validateRsiConfig(config) ||
    !objective.trim() ||
    existsSync(path) !== options.resume ||
    (!options.resume && options.budget !== undefined)
  )
    throw fail(badRun)
  if (options.resume) {
    const saved = readJsonFile<Checkpoint>(path)
    if (
      saved.workspace !== workspace ||
      saved.gameProject !== options.game?.projectRelativeDir ||
      saved.objective !== objective ||
      !isDeepStrictEqual(saved.config, config) ||
      !Array.isArray(saved.progress?.history) ||
      !Number.isSafeInteger(saved.progress.tokens) ||
      saved.progress.tokens < 0 ||
      !(saved.progress.elapsedMs >= 0) ||
      !saved.best?.files ||
      (!config.allowEdits &&
        (Object.keys(saved.best.files).length ||
          Object.keys(saved.pending?.files ?? {}).length ||
          Object.keys(saved.step?.files ?? {}).length))
    )
      throw fail(badRun)
    if (options.budget !== undefined || saved.progress.budget) {
      if (!options.budget || !validRsiExtension(config, saved.progress, options.budget))
        throw fail(badRun)
      saved.config = extendRsiConfig(config, options.budget)
      delete saved.progress.budget
    }
    return saved
  }
  return {
    workspace,
    objective,
    config,
    ...(options.game ? { gameProject: options.game.projectRelativeDir } : {}),
    verified: false,
    best: { answer: '', files: {}, changes: '', evidence: [] },
    originals: {},
    progress: {
      stage: 'baseline',
      round: 0,
      score: 0,
      stalls: 0,
      tokens: 0,
      elapsedMs: 0,
      files: [],
      history: [],
      ...(rsiCeiling(config.maxUsd) === Infinity ? {} : { usd: 0 })
    }
  }
}

const qualifies = (r: Review): boolean => r.pass && r.score >= 90

/** Migrate an old single-span checkpoint only after validating its exact original diff. */
async function restoreChanges(ws: RsiWorkspace, candidate: Candidate): Promise<void> {
  const changes = await changesForReview(ws, candidate.files)
  if (candidate.changes === changes) return
  if (candidate.changes !== (await changesForReview(ws, candidate.files, true))) throw fail(badRun)
  candidate.changes = changes
}

export async function runRsiLoop(
  options: RunOptions
): Promise<{ progress: RsiProgress; text: string; completed: boolean }> {
  const { home, id, objective } = options
  const path = runPath(home, id)
  const ws = new RsiWorkspace(options.workspace, options.remoteFiles, {
    pagedReview: !options.game && options.config.allowEdits
  })
  const workspace = options.remoteFiles ? options.workspace : ws.root
  const state = loadRun(options, path, workspace, structuredClone(options.config))
  const steering = options.steering ?? new LiveSteering()
  if (state.steering !== undefined) {
    if (
      !Array.isArray(state.steering) ||
      !state.steering.every((text) => typeof text === 'string' && text.trim())
    )
      throw fail(badRun)
    steering.restore(state.steering)
  }
  const config = state.config
  const p = state.progress
  delete p.retry
  if (state.applied || state.result) steering.close()
  if (state.result) return { ...state.result, progress: p }
  ws.restore(state.originals)
  const library = new RsiLearning(home, workspace)
  const previousTime = p.elapsedMs
  const start = performance.now()
  const remaining = rsiCeiling(config.minutes) * 60000 - previousTime
  const timeout = new AbortController()
  let timer: NodeJS.Timeout | undefined
  function armDeadline() {
    const ms = remaining - (performance.now() - start)
    if (ms <= 0) timeout.abort(new RsiLimit('time'))
    else if (Number.isFinite(ms)) {
      timer = setTimeout(armDeadline, Math.min(Math.ceil(ms), 2_147_483_647))
      timer.unref()
    }
  }
  armDeadline()
  const signal = AbortSignal.any([options.signal, timeout.signal])
  const note = options.note && progressNotes(signal, options.note)
  const elapsed = () => previousTime + Math.floor(performance.now() - start)
  const publish = (
    stage: RsiProgress['stage'] = p.stage,
    settled?: Pick<RsiProgress, 'tokens' | 'usd'>
  ) => {
    // A manual pause keeps the prior durable reservation. Never recreate a cleared run.
    options.signal.throwIfAborted()
    p.stage = stage
    p.elapsedMs = elapsed()
    state.originals = ws.dump()
    if (steering.revision) state.steering = steering.snapshot()
    writeJsonAtomic(path, state)
    options.progress(structuredClone({ ...p, ...settled }))
  }
  const queryFor = (infer: RsiInfer) =>
    createRsiQuery(
      config,
      p,
      infer,
      signal,
      ws.root,
      (settled) => publish(p.stage, settled),
      steering
    )
  const query = queryFor(options.infer)
  const reviewers = options.reviewers?.map(queryFor) ?? []
  const assess = async (role: 'evaluate' | 'verify', candidate: Candidate, reviewer = -1) => {
    const resume = state.reviewStep
    if (
      resume &&
      (resume.role !== role ||
        resume.reviewer !== reviewer ||
        !Number.isSafeInteger(resume.offset) ||
        resume.offset < 1 ||
        resume.offset >= candidate.changes.length ||
        !Number.isSafeInteger(resume.completed) ||
        resume.completed < 1 ||
        resume.completed > resume.offset ||
        !Number.isSafeInteger(resume.size) ||
        resume.size < 2 ||
        typeof resume.summary !== 'string' ||
        !resume.summary.trim() ||
        !Number.isInteger(resume.verdict?.score) ||
        resume.verdict.score < 0 ||
        resume.verdict.score > 100 ||
        typeof resume.verdict.pass !== 'boolean' ||
        typeof resume.verdict.reason !== 'string')
    )
      throw fail(badRun)
    const grade = await review(role, reviewers[reviewer] ?? query, objective, config, candidate, {
      resume,
      note,
      save(step) {
        state.reviewStep = { ...step, role, reviewer }
        publish(role)
      }
    })
    delete state.reviewStep
    return grade
  }
  const answer = () => displayProjectRoot(state.best.answer, ws.root)
  const finish = (completed: boolean, text: string) => {
    delete p.retry
    state.result = { completed, text }
    publish('done')
    return { completed, text, progress: p }
  }
  const stop = (reason: string, showFeedback = false) =>
    finish(
      false,
      [
        reason,
        config.allowEdits && formatBi(discarded),
        showFeedback && p.history.at(-1)?.reason,
        state.best.answer && '**' + formatBi(partial) + '**\n\n' + answer()
      ]
        .filter(Boolean)
        .join('\n\n')
    )
  const success = (note?: string) =>
    finish(
      true,
      [answer(), state.applied && formatBi(written) + ' · ' + p.files.join(', '), note]
        .filter(Boolean)
        .join('\n\n')
    )
  const pauseForBudget = (error: RsiLimit) => {
    const kind = error.kind
    p.elapsedMs = elapsed()
    const required =
      kind === 'tokens'
        ? Math.max(config.maxTokens + 1, p.tokens + 1, error.required)
        : kind === 'time'
          ? Math.max(config.minutes + 1, Math.floor(p.elapsedMs / 60000) + 1)
          : Math.ceil(
              Math.max((config.maxUsd ?? 0) + 0.000001, (p.usd ?? 0) + 0.000001, error.required) *
                1e6
            ) / 1e6
    delete p.retry
    p.budget = { kind, required }
    publish()
    const text = [
      describeBudget(kind, p, config),
      formatBi(paused),
      config.allowEdits && formatBi(noWrite)
    ]
      .filter(Boolean)
      .join('\n\n')
    return { completed: false, text, progress: p }
  }
  try {
    options.signal.throwIfAborted()
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    if (!state.applied) {
      try {
        await ws.assertFresh(state.best.files)
      } catch (error) {
        if (state.applying) throw fail(interrupted)
        throw error
      }
      // The transaction was interrupted but every touched file is back at baseline.
      // Request fresh approval; never reuse an earlier user decision.
      state.applying = false
      if (options.resume) {
        if (!isDeepStrictEqual(Object.keys(state.best.files), p.files)) throw fail(badRun)
        await restoreChanges(ws, state.best)
      }
      if (state.step) await ws.assertFresh(state.step.files)
      if (state.pending) {
        await ws.assertFresh(state.pending.files)
        await restoreChanges(ws, state.pending)
      }
    }
    if (options.budget) publish()
    if (remaining <= 0) throw new RsiLimit('time')
    const gameContext = options.game ? await options.game.prepare(query, signal) : ''
    if (options.game && !options.resume) {
      state.best = await options.game.initialCandidate(ws)
      p.files = Object.keys(state.best.files)
    }
    checkRsiUsage(config, p)
    if (!p.history.length) {
      publish('baseline')
      const failures = await checkCandidate(ws, {}, config)
      p.history.push({
        round: 0,
        score: 0,
        accepted: false,
        reason: failures.length
          ? formatBi(failed) + ' · ' + failures.join(', ')
          : formatBi(baseline)
      })
      publish()
    }
    // Save every completed tool batch and review, including those that used the last paid tokens.
    proposals: while (!state.applied) {
      signal.throwIfAborted()
      if (state.verified) {
        const revision = state.verifiedRevision ?? 0
        if (revision !== steering.revision) {
          // The verified draft has not been committed. Reopen that exact round
          // with its overlay and evidence, but don't reuse its grade or approval.
          state.pending = state.best
          state.pendingRevision = revision
          state.verified = false
          delete state.verifiedRevision
          p.history.pop()
          p.score = p.history.findLast((entry) => entry.accepted)?.score ?? 0
          continue
        }
        await ws.assertFresh(state.best.files)
        const changes = await changesForReview(ws, state.best.files)
        if (
          changes !== state.best.changes ||
          (await checkCandidate(ws, state.best.files, config)).length
        )
          throw fail(badRun)
        if (revision !== steering.revision) continue
        p.files = Object.keys(state.best.files)
        signal.throwIfAborted()
        if (p.files.length) {
          if (!config.allowEdits) throw fail(badRun)
          if (options.game) {
            // Never write to the game workspace via the generic RSI file committer.
            // Only the user can publish a tested revision from the preview.
            steering.close()
            const detail = await options.game.ready(state.best, signal)
            publish('approve')
            return success(detail)
          }
          publish('approve')
          const approved = await steering.approve(signal, (approvalSignal) =>
            options.approve(formatBi(question), changes, approvalSignal)
          )
          signal.throwIfAborted()
          if (revision !== steering.revision) continue
          if (approved !== true) return finish(false, formatBi(declined))
          steering.close()
          state.applying = true
          publish()
          try {
            await ws.commit(state.best.files, signal)
          } catch (error) {
            // A failed rollback must stay blocked until the user inspects the project.
            try {
              await ws.assertFresh(state.best.files)
            } catch {
              throw error
            }
            state.applying = false
            throw error
          }
          state.applying = false
          state.applied = true
          publish('accept')
        }
        break
      }
      if (
        p.history.length > rsiCeiling(config.maxRounds) ||
        p.stalls >= rsiCeiling(config.maxStalls)
      )
        return stop(formatBi(p.stalls >= rsiCeiling(config.maxStalls) ? stalled : rounds), true)
      p.round = p.history.length
      if (!state.pending) publish('propose')
      let candidate: Candidate | undefined
      let verdict: Review
      try {
        const lib = library.library()
        const strategy = lib.versions.find((v) => v.id === lib.activeId)
        // A steering message during evaluation invalidates the verdict, not
        // the paid draft, staged files or completed inspections.
        const redirect = !!state.pending && (state.pendingRevision ?? 0) !== steering.revision
        if (redirect) {
          delete state.assessment
          delete state.evaluations
          delete state.reviewStep
          publish('propose')
        }
        const resumedCandidate = !!state.pending && !redirect
        candidate =
          (redirect ? undefined : state.pending) ??
          (await propose({
            ws,
            config,
            objective: gameContext ? objective + '\n' + gameContext : objective,
            query,
            progress: p,
            best: state.pending ?? state.best,
            signal,
            tool: options.tool,
            note,
            continueWhileProgress: options.infer.external,
            resume: state.step,
            onStep: (step) => {
              state.step = step
              publish()
            },
            strategy: strategy && {
              guidance: strategy.guidance,
              steps: strategy.steps,
              toolOrder: strategy.toolOrder
            },
            experiences: lib.enabled ? library.recall(objective) : ''
          }))
        delete state.step
        state.pending = candidate
        state.pendingRevision = steering.revision
        publish('test')
        const failures = await checkCandidate(ws, candidate.files, config)
        if (state.pendingRevision !== steering.revision) continue
        if (!failures.length && options.game) {
          const issue = await options.game.verify(candidate, signal)
          if (issue) failures.push(issue)
        }
        if (state.pendingRevision !== steering.revision) continue
        if (failures.length) {
          verdict = {
            score: 0,
            pass: false,
            reason: formatBi(failed) + ' · ' + failures.join(', ')
          }
        } else {
          if (!state.assessment) {
            publish('evaluate')
            if (!resumedCandidate) note?.(formatBi(evaluating))
          }
          if (state.assessment) verdict = state.assessment
          else if (!reviewers.length) verdict = await assess('evaluate', candidate)
          else {
            // Every selected reviewer has a veto. Persist each response separately so
            // extending a budget doesn't buy the same independent assessment twice.
            const grades = (state.evaluations ??= [])
            for (let i = grades.length; i < reviewers.length; i++) {
              grades.push(await assess('evaluate', candidate, i))
              if (state.pendingRevision !== steering.revision) continue proposals
              publish('evaluate')
            }
            const failures = grades.filter((g) => !qualifies(g))
            verdict = {
              pass: failures.length === 0,
              score: Math.min(...grades.map((g) => g.score)),
              reason: (failures.length ? failures : grades)
                .map((g) => g.reason)
                .join(' · ')
                .slice(0, 1000)
            }
          }
          if (state.pendingRevision !== steering.revision) continue
          if (qualifies(verdict)) {
            const resumedAssessment = !!state.assessment
            state.assessment = verdict
            publish('verify')
            if (!resumedAssessment) note?.(formatBi(verifying, verdict.score))
            const final = await assess('verify', candidate, reviewers.length - 1)
            verdict = qualifies(final)
              ? { ...final, score: Math.min(verdict.score, final.score) }
              : { score: 0, pass: false, reason: formatBi(veto) + ' · ' + final.reason }
          } else if (verdict.score >= 90) verdict.score = 89
        }
      } catch (error) {
        if (!(error instanceof InvalidRsiResponse)) throw error
        if (candidate && state.pendingRevision !== steering.revision) continue
        // Unsupported external response formats must not trigger an unlimited
        // series of paid retries. A rejected, well-formed grade still iterates.
        if (reviewers.length) return stop(error.message || formatBi(invalid))
        verdict = { pass: false, score: 0, reason: error.message || formatBi(invalid) }
      }
      signal.throwIfAborted()
      if (candidate && state.pendingRevision !== steering.revision) continue
      delete state.pendingRevision
      delete state.step
      delete state.pending
      delete state.assessment
      delete state.evaluations
      delete state.reviewStep
      const accepted = !!candidate && verdict.score > p.score
      if (accepted && candidate) {
        state.best = candidate
        p.score = verdict.score
        p.files = Object.keys(candidate.files)
        p.stalls = 0
        state.verified = qualifies(verdict)
        if (state.verified) state.verifiedRevision = steering.revision
      } else p.stalls++
      p.history.push({
        round: p.round,
        score: verdict.score,
        accepted,
        reason: verdict.reason.slice(0, 1000)
      })
      publish(accepted ? 'accept' : 'rollback')
      checkRsiUsage(config, p)
    }
    steering.close()
    try {
      await improve(library, config, objective, state.best, p, query, signal, publish)
    } catch (error) {
      options.signal.throwIfAborted()
      return success(
        [
          formatBi(skipped),
          error instanceof RsiOutputLimit ? error.message : '',
          error instanceof RsiLimit || timeout.signal.aborted
            ? describeBudget(timeout.signal.aborted ? 'time' : (error as RsiLimit).kind, p, config)
            : ''
        ]
          .filter(Boolean)
          .join(' ')
      )
    }
    return success()
  } catch (error) {
    if (error instanceof RsiOutputLimit && !options.signal.aborted) return stop(error.message)
    if (!options.signal.aborted && (error instanceof RsiLimit || timeout.signal.aborted)) {
      if (state.applying) throw error
      return state.applied
        ? success(formatBi(skipped))
        : pauseForBudget(timeout.signal.aborted ? new RsiLimit('time') : (error as RsiLimit))
    }
    if (existsSync(path)) {
      // Count time spent waiting for a cancelled/failed call on manual resume too.
      // The UI may already have ended or deleted the run in the meantime.
      const durable = readJsonFile<Checkpoint>(path)
      durable.progress.elapsedMs = elapsed()
      if (steering.revision) durable.steering = steering.snapshot()
      if (durable.applying && !state.applying) {
        durable.applying = false
        durable.applied = state.applied
      }
      writeJsonAtomic(path, durable)
    }
    options.signal.throwIfAborted()
    throw error
  } finally {
    steering.close()
    clearTimeout(timer)
  }
}
