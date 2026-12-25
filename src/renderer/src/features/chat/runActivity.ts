import type { ChatMsg } from '../../composables/useChatHistory'
import { isBareContinuation, type ChatContinuation } from '@shared/chatContinuation'
import { sanitizeToolCardText } from '@shared/piToolCard'

type Run = Extract<ChatMsg, { kind: 'run' }>
type Tool = Extract<ChatMsg, { kind: 'tool' }>
export interface RunActivity {
  kind: 'activity'
  tools: Tool[]
  state: 'running' | NonNullable<Run['outcome']>
  elapsedMs?: number
  startedAt?: number
}

export interface RunStage {
  kind: 'stage'
  title?: string
  tools: Tool[]
}

/** 保留原数组下标，复制、重发、回退与分叉仍针对原始消息。 */
interface ChatRow {
  i: number
  msg: ChatMsg | RunActivity | RunStage
}

export function runDuration(ms: number) {
  const total = Math.floor(Math.max(0, ms) / 1000)
  return { minutes: Math.floor(total / 60), seconds: String(total % 60).padStart(2, '0') }
}

function isWrapper(tool: Tool) {
  return tool.name === 'pi-agent' || tool.name === 'dsh-agent'
}

export function currentTool(tools: Tool[]) {
  for (let i = tools.length - 1; i >= 0; i--) {
    const tool = tools[i]
    if (tool.state === 'start' && !isWrapper(tool)) return tool
  }
  return undefined
}

export function beginRun(list: ChatMsg[], startedAt: number, task?: string) {
  if (task !== undefined) list.push({ kind: 'user', text: task })
  list.push({ kind: 'run', startedAt })
}

/** Read before beginRun. Skip repeated "continue" turns and their possibly unrelated answers. */
export function visibleContinuation(
  sessionId: string,
  messages: readonly ChatMsg[]
): ChatContinuation | undefined {
  let progress: string | undefined
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]
    if (msg.kind === 'assistant' && msg.phase === 'progress' && !progress) {
      progress = msg.text.trim().slice(-1200)
    }
    if (msg.kind !== 'user') continue
    const task = msg.text.trim()
    if (isBareContinuation(task)) {
      progress = undefined
      continue
    }
    if (!task || task.startsWith('/')) return undefined
    return { sessionId, task: task.slice(0, 8000), ...(progress ? { progress } : {}) }
  }
  return undefined
}

/** 恢复会话时可能没有运行时的 sessionStart。以最近的任务标记为准。 */
function runStart(list: ChatMsg[], from: number) {
  for (let i = list.length - 1; i >= from; i--) {
    const m = list[i]
    if (m.kind === 'run' || (m.kind === 'user' && !m.steered)) return i
  }
  return from
}

/** Only the public assistant channel can stream. Historical untyped drafts stay hidden. */
export function appendRunDelta(list: ChatMsg[], text: string) {
  if (!text) return
  const last = list.at(-1)
  if (last?.kind === 'assistant' && last.phase === 'stream') last.text += text
  else list.push({ kind: 'assistant', text, phase: 'stream' })
}

/** Pi confirms its preceding stream. External agents send standalone, complete notes.
 * An empty event retracts an unfinished stream before a retry. */
export function recordProgress(list: ChatMsg[], from: number, text: string, runId?: string) {
  const start = runStart(list, from)
  const run = list[start]
  if (run?.kind !== 'run' || run.outcome || (run.runId && runId && run.runId !== runId)) return
  if (runId) run.runId = runId
  const note = text.trim()
  let draft = -1
  let repeated = false
  for (let i = list.length - 1; i > start; i--) {
    const msg = list[i]
    if (msg.kind !== 'assistant') continue
    if (msg.final) return
    if (msg.phase === 'stream') {
      draft = i
      continue
    }
    repeated = msg.phase === 'progress' && msg.text === note
    break
  }
  // Steering and interactive cards can interrupt a single stream. Preserve their
  // relative order while consolidating only the fragments of that stream.
  if (draft >= 0) {
    for (let i = list.length - 1; i >= draft; i--) {
      const m = list[i]
      if (m.kind === 'assistant' && m.phase === 'stream') list.splice(i, 1)
    }
  }
  if (note && !repeated)
    list.splice(draft < 0 ? list.length : draft, 0, {
      kind: 'assistant',
      text: note,
      phase: 'progress'
    })
}

/** 同一轮的停止、错误和完成通知可能接连到达，只接受第一次终态。 */
export function finishRun(
  list: ChatMsg[],
  from: number,
  outcome: NonNullable<Run['outcome']>,
  runId?: string,
  error?: string,
  now = Date.now()
) {
  const start = runStart(list, from)
  const run = list[start]
  if (run?.kind === 'run') {
    if (run.outcome || (run.runId && runId && run.runId !== runId)) return
    run.outcome = outcome
    if (runId) run.runId = runId
    if (Number.isFinite(run.startedAt)) run.elapsedMs = Math.max(0, now - run.startedAt)
    // A manual stop can beat the provider's retraction event. Discard unfinished
    // fragments so they don't reappear in search, context accounting or history.
    for (let i = list.length - 1; i > start; i--) {
      const msg = list[i]
      if (msg.kind === 'assistant' && msg.phase === 'stream') list.splice(i, 1)
    }
  }
  if (outcome === 'error' && error?.trim()) {
    list.push({ kind: 'status', text: sanitizeToolCardText(error.trim()) })
  }
}

/** 主进程定稿只包含最终答复，工具前的口头进度留在原始历史里。 */
export function setRunAnswer(list: ChatMsg[], from: number, text: string, runId?: string) {
  const start = runStart(list, from)
  const run = list[start]
  if (run?.kind === 'run') {
    if (run.runId && runId && run.runId !== runId) return
    if (run.outcome === 'stopped' || run.outcome === 'error') return
    if (runId) run.runId = runId
  }
  if (!text.trim()) return
  for (let i = list.length - 1; i >= start; i--) {
    const m = list[i]
    if (m.kind === 'user' || (m.kind === 'tool' && !isWrapper(m))) break
    if (m.kind === 'assistant') {
      if (m.phase === 'progress') break
      m.text = text
      delete m.phase
      m.final = true
      return
    }
  }
  list.push({ kind: 'assistant', text, final: true })
}

/**
 * 阶段说明与可折叠的操作按时间排列，每轮只保留一个动态状态和一份定稿。
 * 交互卡、交付物、追加指令保持原顺序。旧版只有 user 和 tool，没有计时标记。
 */
export function chatRows(list: ChatMsg[], running: boolean): ChatRow[] {
  const rows: ChatRow[] = []
  let start = 0
  function flush(end: number, active: boolean) {
    if (start === end && !active) return
    const first = list[start]
    const run = first?.kind === 'run' ? first : undefined
    const live = active && !run?.outcome
    const tools: Tool[] = []
    let answer = -1
    let lastAssistant = -1
    let failed = false
    let hasNotes = false
    for (let i = start; i < end; i++) {
      const m = list[i]
      if (m.kind === 'tool') {
        if (isWrapper(m)) {
          if (m.state !== 'error') continue
          failed = true
        }
        tools.push(m)
      } else if (m.kind === 'assistant') {
        if (m.phase === 'progress') hasNotes = true
        if (!m.phase) lastAssistant = i
        if (m.final) answer = i
      }
    }
    const compact = !!run || live || tools.length > 0
    if (!run && answer < 0) answer = lastAssistant
    const state = live
      ? 'running'
      : (run?.outcome ?? (failed ? 'error' : run && answer < 0 ? 'stopped' : 'success'))
    const activity: RunActivity = { kind: 'activity', state, elapsedMs: run?.elapsedMs, tools }
    if (live && run) activity.startedAt = run.startedAt
    const timeline = hasNotes || (!!run && tools.length >= 3)
    const final = list[answer]
    const summary = final?.kind === 'assistant' ? final.text.trim() : ''
    let stage: RunStage | undefined
    let shown = false
    for (let i = start; i < end; i++) {
      const msg = list[i]
      if (msg.kind === 'run') continue
      if (
        timeline &&
        msg.kind === 'tool' &&
        msg.state !== 'start' &&
        !isWrapper(msg) &&
        !/^(?:todo_write|goal_manage)$/.test(msg.name)
      ) {
        if (!stage || stage.title !== msg.stageTitle) {
          stage = { kind: 'stage', title: msg.stageTitle, tools: [] }
          rows.push({ i, msg: stage })
        }
        stage.tools.push(msg)
      }
      // 旧版有些产物只记录在工具上，延续原有预览回退。
      if (msg.kind === 'tool' && (!msg.relativePath || msg.state !== 'done')) continue
      if (msg.kind === 'assistant') {
        if (msg.phase === 'progress' || msg.phase === 'stream') {
          if (msg.phase === 'stream') {
            if (!live || answer >= 0) continue
          } else if (!msg.text || msg.text === summary) continue
          stage = undefined
          rows.push({ i, msg })
          continue
        }
        if (compact && (i !== answer || live)) continue
      }
      stage = undefined
      const interactive =
        msg.kind === 'user' ||
        msg.kind === 'prompt' ||
        msg.kind === 'approval' ||
        msg.kind === 'sandbox-blocked'
      if (
        compact &&
        !live &&
        !shown &&
        !interactive &&
        (!timeline ||
          i === answer ||
          (answer < 0 && (msg.kind === 'status' || msg.kind === 'changes')))
      ) {
        rows.push({ i: start, msg: activity })
        shown = true
      }
      rows.push({ i, msg })
    }
    if (compact && !shown) rows.push({ i: start, msg: activity })
  }
  for (let i = 0; i < list.length; i++) {
    const msg = list[i]
    if (msg.kind === 'run' || (msg.kind === 'user' && !msg.steered)) {
      flush(i, false)
      if (msg.kind === 'user') rows.push({ i, msg })
      start = msg.kind === 'run' ? i : i + 1
    }
  }
  flush(list.length, running)
  return rows
}
