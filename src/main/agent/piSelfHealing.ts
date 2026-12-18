import { createHash } from 'node:crypto'
import type { Agent, AgentMessage, AgentTurnDecision } from '@earendil-works/pi-agent-core'
import type { AssistantMessage, ImageContent, ToolResultMessage } from '@earendil-works/pi-ai'
import { defErrSimple, formatBi } from '@shared/errors/appError'
import type { ChatMode, HarnessGoalView, HarnessTodoItem } from '@shared/ipc'
import { modalityConfig, type ModelProviderInstance } from '@shared/modelProvider'
import {
  doesOpenAiModelSupportReasoningNone,
  normalizeOpenAiTextModelId
} from '@shared/modelProviders/openai/modelCapabilities'
import {
  inferOpenAiThinkingLevelMap,
  isPiContextOrPayloadOverflowError,
  isPiOpenAiReasoningToolsConflictError,
  isPiTransientUpstreamError,
  isPiUnsupportedImageError,
  resolveChatModelContextWindow,
  resolveChatModelMaxTokens
} from './piModelResolver'
import { buildPersistentContinuationPrompt, isActivePersistentGoal } from './piPersistentMode'
import { compactPiContextMessages } from './piSessionStore'

export const DEFAULT_MAX_LENGTH_CONTINUATIONS = 5
export const DEFAULT_MAX_TODO_CONTINUATIONS = 4
export const DEFAULT_MAX_OVERFLOW_COMPACTIONS = 3
export const DEFAULT_MAX_TRANSIENT_RETRIES = 4

export const LENGTH_CONTINUATION_PROMPT =
  '[System: Your previous response hit the output token limit before completing. Continue directly from where you stopped; keep internal reasoning brief and immediately emit the next tool call or final answer.]'

function extractAssistantPlainText(msg: AssistantMessage): string {
  if (!msg || !Array.isArray(msg.content)) return ''
  return msg.content
    .filter(
      (b): b is { type: 'text'; text: string } => b.type === 'text' && typeof b.text === 'string'
    )
    .map((b) => b.text)
    .join('\n')
    .trim()
}

function looksLikeExplicitUserQuestionOrHardBlocker(text: string): boolean {
  if (!text) return false
  const trimmed = text.trim()
  const tail = trimmed.slice(-260)
  if (/[?？]\s*$/.test(tail)) return true
  return /(?:请先在「?设置|未配置可用|缺少.*(?:密钥|API\s*Key)|余额不足|额度不足|需要你确认|请告诉我你希望|请选择|无法继续执行)/i.test(
    tail
  )
}

const persistentBlocks = {
  input: defErrSimple(
    'pi.goal.input',
    '需要你的补充或确认，回复后可继续。',
    'Reply with the requested information or confirmation to resume.'
  ),
  permission: defErrSimple(
    'pi.goal.permission',
    '操作未获批准，请确认权限后继续。',
    'The action was not approved. Check permissions before resuming.'
  ),
  stalled: defErrSimple(
    'pi.goal.stalled',
    '连续多轮未取得新进展，请检查后继续。',
    'No new progress over several turns. Review the task before resuming.'
  ),
  length: defErrSimple(
    'pi.goal.length',
    '输出连续被截断，请压缩上下文或调整任务后继续。',
    'Repeated output truncation. Compact the context or adjust the task before resuming.'
  )
}

function unresolvedInteraction(results: ToolResultMessage[], marked: boolean) {
  for (const result of results) {
    if (result.toolName === 'ask_user' || result.toolName === 'ask_user_question') {
      const details = result.details
      if (
        result.isError ||
        (details &&
          typeof details === 'object' &&
          (('cancelled' in details && details.cancelled) ||
            ('answer' in details && details.answer === null) ||
            ('answered' in details && details.answered === false)))
      ) {
        return 'input'
      }
    }
    if (
      result.isError &&
      result.content.some(
        (part) =>
          part.type === 'text' &&
          /用户已拒绝本次权限请求|权限审批已取消|approval (?:denied|rejected|cancelled)/i.test(
            part.text
          )
      )
    ) {
      return 'permission'
    }
  }
  // ask_user 在工具启动时就会标记交互，得到有效回答后应让 SDK 正常消费工具结果。
  if (marked && !results.some((result) => !result.isError)) return 'permission'
  return undefined
}

/** 忽略每次请求生成的新调用 ID 和时间戳，识别反复执行相同操作但结果不变的情况。 */
function toolProgressKey(
  message: AssistantMessage,
  results: ToolResultMessage[]
): string | undefined {
  const hash = createHash('sha256')
  let hasProgress = false
  for (const result of results) {
    if (result.isError || result.toolName === 'goal_manage') continue
    const call = message.content.find((b) => b.type === 'toolCall' && b.id === result.toolCallId)
    hash.update(result.toolName)
    if (call?.type === 'toolCall') hash.update(JSON.stringify(call.arguments))
    for (const block of result.content) hash.update(block.type === 'text' ? block.text : block.data)
    hasProgress = true
  }
  return hasProgress ? hash.digest('hex') : undefined
}

export interface PiFinishTurnControllerOptions {
  getAgent: () => Agent | null
  getMode: () => ChatMode
  getTodos: () => ReadonlyArray<HarnessTodoItem>
  getGoal?: () => HarnessGoalView | null
  setGoal?: (next: HarnessGoalView | null) => void
  onGoalUpdated?: (goal: HarnessGoalView) => void
  onTurnCounted?: () => void
  initialTodosActivated?: boolean
  maxLengthContinuations?: number
  maxTodoContinuations?: number
}

export interface PiFinishTurnController {
  markTodosActivated: () => void
  markBlockingInteraction: () => void
  consumeForceCompactFlag: () => boolean
  finishTurn: (turn: {
    message: AssistantMessage
    toolResults: ToolResultMessage[]
  }) => AgentTurnDecision | undefined
}

/**
 * 统一管控单轮结束时的自动续跑决策：
 * 1) `stopReason === 'length'`（输出截断或输入挤占窗口导致极短输出）时自动续写，并在疑似窗口挤压时触发下一轮强制压缩；
 * 2) 自主多轮 `/goal` 激活态自动推进下一轮；
 * 3) Craft 模式下若本轮激活过 `todo_write` 待办清单且仍有 `pending` / `in_progress` 项未完成，
 *    当模型中途仅发了一句过渡说明（如“接下来我检查并重绘第 1 帧”）而意外停止时，自动提醒继续执行工具直至收尾。
 */
export function createPiFinishTurnController(
  opts: PiFinishTurnControllerOptions
): PiFinishTurnController {
  const maxLengthContinuations = opts.maxLengthContinuations ?? DEFAULT_MAX_LENGTH_CONTINUATIONS
  const maxTodoContinuations = opts.maxTodoContinuations ?? DEFAULT_MAX_TODO_CONTINUATIONS

  let lengthContinuationCount = 0
  let todoContinuationCount = 0
  let consecutiveNoToolTodoNudges = 0
  let todosActivated = Boolean(opts.initialTodosActivated)
  let blockedInCurrentTurn = false
  let forceCompactNextTurn = false
  let stalledTurns = 0
  const recentProgress: string[] = []
  let trackingPersistent = opts.getGoal?.()?.persistent === true

  function blockGoal(
    goal: HarnessGoalView,
    reason: keyof typeof persistentBlocks
  ): AgentTurnDecision {
    const entry = persistentBlocks[reason]
    const blocked: HarnessGoalView = {
      ...goal,
      phase: 'blocked',
      activation: 'paused',
      blockedReason: { code: entry.code, message: formatBi(entry) }
    }
    opts.setGoal?.(blocked)
    opts.onGoalUpdated?.(blocked)
    stalledTurns = 0
    lengthContinuationCount = 0
    recentProgress.length = 0
    return { action: 'end' }
  }

  return {
    markTodosActivated() {
      todosActivated = true
    },
    markBlockingInteraction() {
      blockedInCurrentTurn = true
    },
    consumeForceCompactFlag() {
      const flag = forceCompactNextTurn
      forceCompactNextTurn = false
      return flag
    },
    finishTurn(turn) {
      opts.onTurnCounted?.()
      const agent = opts.getAgent()
      const hadBlockedInteraction = blockedInCurrentTurn
      blockedInCurrentTurn = false
      const goal = opts.getGoal?.() ?? null
      const persistent = isActivePersistentGoal(goal)
      // SDK 默认在有工具结果时继续。必须明确结束本轮才能阻止暂停或完成后再次发起模型请求。
      if ((trackingPersistent || goal?.persistent) && !persistent) return { action: 'end' }
      if (persistent) {
        trackingPersistent = true
        const { message, toolResults } = turn
        // 错误和中止是 SDK 的硬退出。外层自愈器自行判断是否可重试，不在这里排入续跑消息。
        if (
          !agent ||
          agent.signal?.aborted ||
          message.stopReason === 'error' ||
          message.stopReason === 'aborted'
        ) {
          return { action: 'end' }
        }
        if (agent.hasQueuedMessages()) {
          stalledTurns = 0
          return undefined
        }
        if (message.stopReason === 'length') {
          if (lengthContinuationCount >= maxLengthContinuations) return blockGoal(goal, 'length')
          // 被截断的工具调用由 SDK 转成失败结果并自动续轮，也须计入连续截断次数。
          if (toolResults.length) {
            lengthContinuationCount += 1
            if ((message.usage?.output ?? 0) <= 64) forceCompactNextTurn = true
            return undefined
          }
        } else {
          lengthContinuationCount = 0
          const blocker = unresolvedInteraction(toolResults, hadBlockedInteraction)
          if (blocker) return blockGoal(goal, blocker)
          if (!toolResults.length) {
            const text = extractAssistantPlainText(message)
            if (
              looksLikeExplicitUserQuestionOrHardBlocker(text) ||
              /请(?:提供|确认|授权)|无法继续|需要你(?:提供|授权)|(?:please (?:provide|confirm)|cannot (?:continue|proceed)|need your (?:approval|confirmation)|missing api key)/i.test(
                text.slice(-260)
              )
            ) {
              return blockGoal(goal, 'input')
            }
          }
          const key = toolResults.length ? toolProgressKey(message, toolResults) : undefined
          if (key && !recentProgress.includes(key)) {
            recentProgress.push(key)
            if (recentProgress.length > 4) recentProgress.shift()
            stalledTurns = 0
          } else if (++stalledTurns >= 3) {
            return blockGoal(goal, 'stalled')
          }
          if (toolResults.length) return undefined
          const next = {
            ...goal,
            round: (goal.round ?? 1) + 1,
            roundsSinceUser: (goal.roundsSinceUser ?? 0) + 1
          }
          opts.setGoal?.(next)
          opts.onGoalUpdated?.(next)
          agent.steer({
            role: 'user',
            content: buildPersistentContinuationPrompt(next),
            timestamp: Date.now()
          })
          return { action: 'continue' }
        }
      }

      if (turn.toolResults.length > 0) {
        consecutiveNoToolTodoNudges = 0
      }

      // 1) 输出被 max_tokens 截断且本轮未产生工具调用：自动续写；若输出极短（<=64 tokens）说明输入窗口承压，标记下一轮强制压缩
      if (turn.message.stopReason === 'length' && turn.toolResults.length === 0) {
        const outTokens = turn.message.usage?.output ?? 0
        if (outTokens <= 64) {
          forceCompactNextTurn = true
        }
        if (agent && lengthContinuationCount < maxLengthContinuations) {
          lengthContinuationCount += 1
          agent.steer({
            role: 'user',
            content: LENGTH_CONTINUATION_PROMPT,
            timestamp: Date.now()
          })
          return { action: 'continue' }
        }
      } else if (turn.message.stopReason !== 'length') {
        lengthContinuationCount = 0
      }

      // 2) 多轮自主 Goal 推进
      if (
        agent &&
        goal &&
        !goal.persistent &&
        goal.phase === 'active' &&
        goal.activation === 'armed' &&
        turn.toolResults.length === 0 &&
        !hadBlockedInteraction
      ) {
        const currentRound = goal.round ?? 1
        const maxRounds = goal.maxRounds ?? 8
        if (currentRound < maxRounds) {
          const updatedGoal: HarnessGoalView = { ...goal, round: currentRound + 1 }
          opts.setGoal?.(updatedGoal)
          opts.onGoalUpdated?.(updatedGoal)
          agent.steer({
            role: 'user',
            content: `[Autonomous Goal Round ${currentRound + 1}/${maxRounds}] Continue executing objective "${goal.objective}". Verify completed deliverables; once all criteria are satisfied, call goal_manage({ action: "complete", summary: "..." }).`,
            timestamp: Date.now()
          })
          return { action: 'continue' }
        }
        const endedGoal: HarnessGoalView = { ...goal, phase: 'ended', activation: 'disarmed' }
        opts.setGoal?.(endedGoal)
        opts.onGoalUpdated?.(endedGoal)
      }

      // 3) Craft 模式待办清单半途防断：有未完成 todo 且模型既未调工具、也未向用户提问时自动接力
      if (
        agent &&
        opts.getMode() === 'craft' &&
        todosActivated &&
        !hadBlockedInteraction &&
        turn.message.stopReason === 'stop' &&
        turn.toolResults.length === 0
      ) {
        const incomplete = opts
          .getTodos()
          .filter((item) => item.status === 'pending' || item.status === 'in_progress')
        if (
          incomplete.length > 0 &&
          consecutiveNoToolTodoNudges < 1 &&
          todoContinuationCount < maxTodoContinuations
        ) {
          const text = extractAssistantPlainText(turn.message)
          if (!looksLikeExplicitUserQuestionOrHardBlocker(text)) {
            consecutiveNoToolTodoNudges += 1
            todoContinuationCount += 1
            const preview = incomplete
              .slice(0, 4)
              .map((t) => t.content)
              .join('；')
            agent.steer({
              role: 'user',
              content: `[System: Your active todo checklist still has ${incomplete.length} unfinished item(s) (${preview}). Do not stop mid-pipeline — immediately call the next tool to complete the remaining work, or mark finished items as "completed" via todo_write if all work is genuinely done.]`,
              timestamp: Date.now()
            })
            return { action: 'continue' }
          }
        }
      }

      return undefined
    }
  }
}

function popTrailingFailedAssistantMessages(messages: ReadonlyArray<AgentMessage>): AgentMessage[] {
  const copy = [...messages]
  while (copy.length > 0) {
    const tail = copy[copy.length - 1]
    if (tail && tail.role === 'assistant' && tail.stopReason === 'error') {
      copy.pop()
      continue
    }
    break
  }
  return copy
}

function ensureContinuableTranscriptTail(messages: ReadonlyArray<AgentMessage>): AgentMessage[] {
  const copy = [...messages]
  let lastNonSystem: AgentMessage | undefined
  for (let i = copy.length - 1; i >= 0; i -= 1) {
    if (copy[i].role !== 'system') {
      lastNonSystem = copy[i]
      break
    }
  }
  if (!lastNonSystem || lastNonSystem.role === 'assistant') {
    copy.push({
      role: 'user',
      content:
        '[System: Upstream request was interrupted and recovered automatically. Continue directly from where you left off.]',
      timestamp: Date.now()
    })
  }
  return copy
}

function stripImagesFromMessagesForTextFallback(
  messages: ReadonlyArray<AgentMessage>
): AgentMessage[] {
  return messages.map((msg) => {
    if ((msg.role === 'user' || msg.role === 'toolResult') && Array.isArray(msg.content)) {
      let changed = false
      const nextContent = msg.content.map((b) => {
        if (b.type === 'image') {
          changed = true
          return {
            type: 'text' as const,
            text: '[当前模型网关不支持直接输入图片块，已自动转为纯文本占位]'
          }
        }
        return b
      })
      return changed ? { ...msg, content: nextContent } : msg
    }
    return msg
  })
}

async function abortableDelay(
  ms: number,
  isAborted: () => boolean,
  signal?: AbortSignal
): Promise<void> {
  if (ms <= 0 || isAborted() || signal?.aborted) return
  await new Promise<void>((resolve) => {
    const finish = (): void => {
      clearTimeout(timer)
      clearInterval(check)
      signal?.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    // Agent 在退避期间没有活跃的 AbortSignal，用户仍可暂停或结束目标。
    const check = setInterval(() => {
      if (isAborted()) finish()
    }, 250)
    signal?.addEventListener('abort', finish, { once: true })
  })
}

export interface RunPiAgentWithSelfHealingOptions {
  agent: Agent
  /** 模型回退时使用同一服务商下目标模型的目录配置。 */
  provider?: ModelProviderInstance
  prompt: string
  images?: ImageContent[]
  isAborted?: () => boolean
  canRetry?: () => boolean
  signal?: AbortSignal
  onStatus?: (text: string, tone: 'waiting' | 'warn' | 'error') => void
  maxOverflowCompactions?: number
  maxTransientRetries?: number
  retryDelaysMs?: ReadonlyArray<number>
}

function resolveOpenAiChatToolsFallbackModelId(currentModelId: string): string {
  const normalized = normalizeOpenAiTextModelId(currentModelId, { hasTools: true })
  if (doesOpenAiModelSupportReasoningNone(normalized)) return normalized
  const prefixMatch = /^(openai\/)/i.exec(normalized)
  const prefix = prefixMatch ? prefixMatch[1]! : ''
  if (/-nano\b/i.test(normalized)) return `${prefix}gpt-5.4-nano`
  if (/-mini\b/i.test(normalized)) return `${prefix}gpt-5.4-mini`
  return `${prefix}gpt-5.4`
}

/**
 * 执行 Pi Agent 主循环并内置四层故障自愈：
 * 1) 上下文或 8 MB 请求体字节超限（`400: The total text input size exceeds 8 MB` / `context_length_exceeded` / `413`）：
 *    弹出失败帧 -> 按 1~3 级紧急强度渐进压缩历史载荷 -> `agent.continue()` 原地无感续跑；
 * 2) 模型网关拒绝多模态图片块（`image_url not supported`）：
 *    自动剥离消息中的图片块并将当前模型降级为纯文本输入后无缝续跑；
 * 3) OpenAI `/v1/chat/completions` 思维链与 `tools` 互斥（`Function tools with reasoning_effort are not supported`）：
 *    自动升级为 `/v1/responses`（`openai-responses`）协议续跑；若第三方中转未开放 `/v1/responses`（404/405），再自动回退至工具兼容模型；
 * 4) 上游瞬时抖动（`429`、`500/502/503/504`、`fetch failed`、SSE 半途断流、`socket hang up`）：
 *    弹出失败帧 -> 指数退避等待 -> `agent.continue()` 从断点恢复，不丢失任何已完成工具成果。
 */
export async function runPiAgentWithSelfHealing(
  opts: RunPiAgentWithSelfHealingOptions
): Promise<void> {
  const { agent, prompt, images, signal, onStatus } = opts
  const stopRetrying = (): boolean =>
    Boolean(signal?.aborted || opts.isAborted?.() || opts.canRetry?.() === false)
  const maxOverflowCompactions = opts.maxOverflowCompactions ?? DEFAULT_MAX_OVERFLOW_COMPACTIONS
  const maxTransientRetries = opts.maxTransientRetries ?? DEFAULT_MAX_TRANSIENT_RETRIES
  const retryDelays = opts.retryDelaysMs ?? [1_500, 3_000, 6_000, 10_000]

  await agent.prompt(prompt, images && images.length > 0 ? images : undefined)

  let overflowAttempts = 0
  let transientAttempts = 0
  let lastTransientMsgFloor = 0
  let strippedUnsupportedImages = false
  let switchedOpenAiResponsesProtocol = false
  let downgradedFromResponsesEndpoint = false

  while (!stopRetrying()) {
    const currentMessages = agent.state.messages
    const last = currentMessages[currentMessages.length - 1]
    if (!last || last.role !== 'assistant' || last.stopReason !== 'error') {
      break
    }

    const contextWindow = agent.state.model.contextWindow || 131_072

    // 分支 A：上下文窗口溢出或请求体总字节超过网关 8 MB 限制 -> 渐进压缩并续跑
    if (
      isPiContextOrPayloadOverflowError(last, contextWindow) &&
      overflowAttempts < maxOverflowCompactions
    ) {
      overflowAttempts += 1
      const level = Math.min(3, overflowAttempts) as 1 | 2 | 3
      const maxTextBytes = level === 1 ? 2_400_000 : level === 2 ? 1_100_000 : 420_000
      const maxTotalPayloadBytes = level === 1 ? 3_500_000 : level === 2 ? 1_600_000 : 580_000
      const withoutFailed = popTrailingFailedAssistantMessages(currentMessages)
      const compacted = ensureContinuableTranscriptTail(
        compactPiContextMessages(withoutFailed, {
          contextWindow,
          force: true,
          emergencyLevel: level,
          maxTextBytes,
          maxTotalPayloadBytes
        })
      )
      agent.state.messages = compacted
      onStatus?.(
        `上下文或载荷体积触及网关上限，已自动完成第 ${overflowAttempts} 级压缩瘦身并继续执行…`,
        'warn'
      )
      await agent.continue()
      continue
    }

    // 分支 B：模型网关不支持多模态图片输入 -> 剥离图片块并切换纯文本模式续跑
    if (isPiUnsupportedImageError(last) && !strippedUnsupportedImages) {
      strippedUnsupportedImages = true
      const withoutFailed = popTrailingFailedAssistantMessages(currentMessages)
      const textOnly = ensureContinuableTranscriptTail(
        stripImagesFromMessagesForTextFallback(withoutFailed)
      )
      agent.state.model = { ...agent.state.model, input: ['text'] }
      agent.state.messages = textOnly
      onStatus?.('当前模型网关不支持直接传入视觉图片，已自动降级为纯文本模式继续执行…', 'warn')
      await agent.continue()
      continue
    }

    // 分支 B2：OpenAI chat/completions 拒绝同时使用 reasoning_effort 与 function tools -> 自动切换 /v1/responses 协议续跑
    if (
      isPiOpenAiReasoningToolsConflictError(last) &&
      !switchedOpenAiResponsesProtocol &&
      agent.state.model.api === 'openai-completions'
    ) {
      switchedOpenAiResponsesProtocol = true
      const withoutFailed = popTrailingFailedAssistantMessages(currentMessages)
      const nextThinkingMap =
        agent.state.thinkingLevel !== 'off'
          ? agent.state.model.thinkingLevelMap
          : inferOpenAiThinkingLevelMap(agent.state.model.id, { preferFastOff: false })
      agent.state.messages = ensureContinuableTranscriptTail(withoutFailed)
      agent.state.model = {
        ...agent.state.model,
        api: 'openai-responses',
        ...(nextThinkingMap ? { thinkingLevelMap: nextThinkingMap } : {})
      } as typeof agent.state.model
      onStatus?.(
        '当前 OpenAI 模型在 chat/completions 下限制思维链与工具并发，已自动切换至 /v1/responses 协议继续执行…',
        'warn'
      )
      await agent.continue()
      continue
    }

    // 分支 B3：第三方 OpenAI 中转站未实现 /v1/responses（404/405/501） -> 自动回退至支持 reasoning_effort='none' 的工具兼容模型
    if (
      switchedOpenAiResponsesProtocol &&
      !downgradedFromResponsesEndpoint &&
      agent.state.model.api === 'openai-responses' &&
      /\b(404|405|501)\b|not[\s_-]*found|unsupported.*endpoint|unknown.*endpoint|cannot\s+post.*\/responses/i.test(
        String(last.errorMessage ?? '')
      )
    ) {
      downgradedFromResponsesEndpoint = true
      const withoutFailed = popTrailingFailedAssistantMessages(currentMessages)
      const fallbackId = resolveOpenAiChatToolsFallbackModelId(agent.state.model.id)
      const capabilities = opts.provider
        ? modalityConfig(opts.provider, 'text').catalog?.[fallbackId]?.capabilities
        : undefined
      const fallbackWindow = resolveChatModelContextWindow(fallbackId, opts.provider, capabilities)
      const fallbackThinkingMap = inferOpenAiThinkingLevelMap(fallbackId, { preferFastOff: true })
      // continue() 的首轮不会经过 prepareNextTurnWithContext，切换到较小窗口时先检查历史。
      agent.state.messages = ensureContinuableTranscriptTail(
        compactPiContextMessages(withoutFailed, { contextWindow: fallbackWindow })
      )
      const hadThinking = agent.state.thinkingLevel !== 'off'
      agent.state.thinkingLevel = 'off'
      agent.state.model = {
        ...agent.state.model,
        id: fallbackId,
        contextWindow: fallbackWindow,
        maxTokens: resolveChatModelMaxTokens(fallbackId, fallbackWindow, capabilities),
        api: 'openai-completions',
        ...(fallbackThinkingMap ? { thinkingLevelMap: fallbackThinkingMap } : {})
      } as typeof agent.state.model
      onStatus?.(
        `当前中转网关未开放 /v1/responses 端点，${hadThinking ? '本次已关闭推理并' : '已'}自动回退至工具兼容模型 ${fallbackId} 继续执行…`,
        'warn'
      )
      await agent.continue()
      continue
    }

    // 分支 C：上游 429 / 5xx / 网络闪断 / 流半途断开 -> 退避重连续跑（若期间已推进新轮次则重置重试计数）
    const withoutFailed = popTrailingFailedAssistantMessages(currentMessages)
    if (withoutFailed.length > lastTransientMsgFloor) {
      transientAttempts = 0
      lastTransientMsgFloor = withoutFailed.length
    }

    if (isPiTransientUpstreamError(last) && transientAttempts < maxTransientRetries) {
      transientAttempts += 1
      const delayMs = retryDelays[Math.min(transientAttempts - 1, retryDelays.length - 1)] ?? 3_000
      agent.state.messages = ensureContinuableTranscriptTail(withoutFailed)
      const briefReason = String(last.errorMessage || '连接中断')
        .replace(/\s+/g, ' ')
        .slice(0, 90)
      onStatus?.(
        `模型服务瞬时波动（${briefReason}），正在进行第 ${transientAttempts}/${maxTransientRetries} 次自动恢复…`,
        'warn'
      )
      await abortableDelay(delayMs, stopRetrying, signal)
      if (stopRetrying()) break
      await agent.continue()
      continue
    }

    break
  }
}
