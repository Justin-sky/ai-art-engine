import { randomUUID } from 'node:crypto'
import { relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { defErrSimple, formatBi } from '@shared/errors/appError'
import type { HarnessGoalView, HarnessRunInput } from '@shared/ipc'
import { validRsiExtension } from '@shared/rsi'
import { validAgentPlan } from '@shared/agents'

type ResumeOptions = NonNullable<HarnessGoalView['resumeOptions']>
type ResumeResult =
  { ok: true; goal: HarnessGoalView; input: HarnessRunInput } | { ok: false; message: string }

const MAX_OBJECTIVE_CHARS = 2_000
const MAX_CHECKPOINT_CHARS = 1_200

const invalidGoal = defErrSimple(
  'pi.goal.invalidResume',
  '无法恢复持续目标，请查看当前会话的目标状态和对话模式。',
  'Cannot resume this goal. Check its status and the current chat mode.'
)
const differentWorkspace = defErrSimple(
  'pi.goal.differentWorkspace',
  '请切回保存持续目标时的工作区再继续。',
  'Switch back to the workspace where the goal was saved to continue.'
)
const missingModel = defErrSimple(
  'pi.goal.missingModel',
  '持续目标缺少原模型或供应商信息，无法恢复。',
  'Cannot resume the goal because the saved model or provider is missing.'
)

function excerpt(text: string, limit: number): string {
  const trimmed = text.trim()
  return trimmed.length <= limit ? trimmed : trimmed.slice(0, limit - 1) + '…'
}

// 只复制恢复所需的字段。任务正文、画布快照、供应商配置均不写入 resumeOptions。
function resumeOptions(input: ResumeOptions, workspace: string): ResumeOptions {
  return {
    workspace,
    ...(input.agents ? { agents: structuredClone(input.agents) } : {}),
    ...(input.gameDevelopment ? { gameDevelopment: structuredClone(input.gameDevelopment) } : {}),
    ...(input.rsi ? { rsi: structuredClone(input.rsi) } : {}),
    sandboxMode:
      input.sandboxMode === 'danger-full-access' ? 'danger-full-access' : 'workspace-write',
    ...(input.providerId?.trim() ? { providerId: input.providerId.trim() } : {}),
    ...(input.model?.trim() ? { model: input.model.trim() } : {}),
    ...(typeof input.thinkingLevel === 'string' ? { thinkingLevel: input.thinkingLevel } : {})
  }
}

export function makePersistentGoal(
  input: HarnessRunInput,
  workspace: string,
  objective: string
): HarnessGoalView {
  return {
    id: randomUUID(),
    persistent: true,
    objective: input.rsi ? objective : excerpt(objective, MAX_OBJECTIVE_CHARS),
    phase: 'active',
    activation: 'armed',
    round: 1,
    ...(input.rsi ? { maxRounds: input.rsi.maxRounds } : {}),
    resumeOptions: resumeOptions(input, workspace)
  }
}

export function isActivePersistentGoal(
  goal: HarnessGoalView | null | undefined
): goal is HarnessGoalView & { persistent: true; phase: 'active'; activation: 'armed' } {
  return goal?.persistent === true && goal.phase === 'active' && goal.activation === 'armed'
}

const persistentGuidance = [
  'Continue working within the user’s scope and current permissions. Track multi-step work with todo_write.',
  'After meaningful progress, use goal_manage({ action: "update", summary: "..." }) to share a brief public checkpoint of completed work, evidence and the next step. Do not repeat that update in a second message.',
  'If required input or approval is missing, use ask_user and wait. If blocked, explain the blocker and stop instead of retrying the same action.',
  'Verify the deliverables against the request. When all requirements are met, call goal_manage({ action: "complete", summary: "..." }). The summary is your final answer to the user. Include the result, relevant files, checks and any limitations.'
].join('\n')

export function buildPersistentStartPrompt(task: string): string {
  return [task, '', '[Persistent mode]', persistentGuidance].join('\n')
}

export function buildPersistentContinuationPrompt(goal: HarnessGoalView): string {
  return [
    `[Persistent mode · round ${goal.round ?? 1}]`,
    'Resume from the latest checkpoint. Inspect the conversation, tool results, pending tasks and current workspace state. Continue only unfinished work.',
    'Before any action that could duplicate a change, charge or submission, verify whether it already took effect. If uncertain, ask the user and wait.',
    persistentGuidance,
    '',
    '[Saved objective for reference]',
    excerpt(goal.objective, MAX_OBJECTIVE_CHARS),
    ...(typeof goal.summary === 'string' && goal.summary.trim()
      ? ['[Last checkpoint]', excerpt(goal.summary, MAX_CHECKPOINT_CHARS)]
      : [])
  ].join('\n')
}

/** A budget pause needs explicit new totals. Ordinary resumes must never grant more budget. */
export function validResumeBudget(
  goal: HarnessGoalView | null | undefined,
  input: HarnessRunInput
): boolean {
  const next = input.rsiBudget
  const progress = goal?.rsi
  if (next === undefined) return progress?.budget === undefined
  const config = goal?.resumeOptions?.rsi
  return Boolean(
    goal?.persistent &&
    goal.id &&
    input.persistentGoalId === goal.id &&
    goal.phase === 'paused' &&
    goal.activation === 'paused' &&
    input.persistentResume === 'manual' &&
    input.persistentMode !== false &&
    typeof input.task === 'string' &&
    !input.task.trim() &&
    progress?.budget &&
    progress.stage !== 'done' &&
    config &&
    (input.rsi === undefined || isDeepStrictEqual(input.rsi, config)) &&
    validRsiExtension(config, progress, next)
  )
}

/** 从已保存的目标恢复同一轮执行。面板可提供当前权限、工作区、用户回复或明确追加的预算。 */
export function resolvePersistentResume(
  goal: HarnessGoalView | null | undefined,
  input: HarnessRunInput,
  workspace: string
): ResumeResult {
  const manual = input.persistentResume === 'manual'
  if (
    (!manual && input.persistentResume !== 'auto') ||
    input.persistentMode === false ||
    (input.mode !== undefined && input.mode !== 'craft') ||
    goal?.persistent !== true ||
    !goal.id ||
    typeof goal.objective !== 'string' ||
    !goal.objective.trim() ||
    input.persistentGoalId !== goal.id ||
    (goal.resumeOptions?.rsi && !manual) ||
    !validResumeBudget(goal, input) ||
    (!isActivePersistentGoal(goal) &&
      !(manual && (goal.phase === 'blocked' || goal.phase === 'paused')))
  ) {
    return { ok: false, message: formatBi(invalidGoal) }
  }
  const saved = goal.resumeOptions
  if (
    typeof saved?.workspace !== 'string' ||
    !saved.workspace.trim() ||
    !workspace.trim() ||
    relative(saved.workspace, workspace) ||
    (input.workspace?.trim() && relative(saved.workspace, input.workspace.trim()))
  ) {
    return { ok: false, message: formatBi(differentWorkspace) }
  }
  if (
    (saved.agents !== undefined &&
      (!validAgentPlan(saved.agents) ||
        saved.agents.remote ||
        saved.agents.mode !== 'multi-rsi' ||
        !saved.rsi)) ||
    (input.agents !== undefined && !isDeepStrictEqual(input.agents, saved.agents))
  ) {
    return { ok: false, message: formatBi(invalidGoal) }
  }
  if (
    (!saved.agents || saved.agents.members.some((m) => m.id === 'pi')) &&
    (typeof saved.model !== 'string' ||
      !saved.model.trim() ||
      typeof saved.providerId !== 'string' ||
      !saved.providerId.trim())
  ) {
    return { ok: false, message: formatBi(missingModel) }
  }

  const options = resumeOptions(saved, saved.workspace)
  if (input.sandboxMode !== 'danger-full-access') options.sandboxMode = 'workspace-write'
  const resumed: HarnessGoalView = {
    ...goal,
    phase: 'active',
    activation: 'armed',
    resumeOptions: options
  }
  delete resumed.blockedReason
  delete resumed.endedReason
  const reply = manual ? input.task.trim() : ''
  const continuation = buildPersistentContinuationPrompt(resumed)
  return {
    ok: true,
    goal: resumed,
    input: {
      ...options,
      sessionId: input.sessionId,
      mode: 'craft',
      persistentMode: true,
      persistentResume: input.persistentResume,
      persistentGoalId: goal.id,
      ...(input.rsiBudget ? { rsiBudget: structuredClone(input.rsiBudget) } : {}),
      task: reply ? `${continuation}\n\n[User reply]\n${reply}` : continuation
    }
  }
}
