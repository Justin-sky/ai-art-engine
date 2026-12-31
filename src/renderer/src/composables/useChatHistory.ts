/**
 * AI 对话历史会话（localStorage 持久化）。
 *
 * 会话结构：一组消息 + 标题 + 时间戳。消息内容均为可 JSON 序列化数据
 * （含工具卡的资产相对路径），因此可以直接落 localStorage，无需主进程参与。
 * 面板关闭 / 应用重启后，下次打开恢复上次会话。
 */
import { computed, ref } from 'vue'
import { isSshWorkspace } from '@shared/sshWorkspace'
import type { GitChangeFile } from '@shared/git'
import type { RsiConfig } from '@shared/rsi'
import { isAgentWorkflow, stopWorkflow, type AgentWorkflow } from '@shared/agentWorkflow'
import type { PiThinkingLevel } from '@shared/piThinking'
import type { ContextSource } from '../features/chat/contextUsage'
import type {
  HarnessGoalView,
  HarnessPresentFile,
  HarnessTodoItem,
  OneSentenceGameCardInfo,
  ShellTermination
} from '@shared/ipc'

export type ChatMsg =
  | { kind: 'user'; text: string; steered?: boolean }
  /** 每次真正开始的任务单独计时。持续任务续跑也有此标记，追加指令不另起一轮。 */
  | {
      kind: 'run'
      startedAt: number
      runId?: string
      elapsedMs?: number
      outcome?: 'success' | 'error' | 'stopped'
    }
  | {
      kind: 'assistant'
      text: string
      final?: boolean
      /** Only confirmed public updates survive a stopped or restarted run. */
      phase?: 'stream' | 'progress'
      reasoning?: string
    }
  | { kind: 'status'; text: string }
  | {
      kind: 'present'
      key: string
      callId: string
      turn: number
      files: HarnessPresentFile[]
    }
  | {
      kind: 'changes'
      /** 会话内唯一标识：`changes:<时间戳>`（同一轮只插一条，刷新时原地更新） */
      key: string
      /** 本轮变化文件快照（相对工程根；行级 diff 由卡片点开时按需拉取，不落 localStorage） */
      files: GitChangeFile[]
      /** 最近一次采集时刻（卡片显示「更新于 …」） */
      at: number
      /** 变更所在分支（detached / 未知为空） */
      branch?: string
    }
  | {
      kind: 'tool'
      /** 会话内唯一标识：`tool:<id|name>`（dsh-agent 工具，优先 callId）或 `mcp:<id>`（生成活动），用于原地更新状态 */
      key: string
      name: string
      state: 'start' | 'done' | 'error'
      shellTermination?: ShellTermination
      /** Active checklist item when the tool started. */
      stageTitle?: string
      /** 让同一帧内已完成的快速操作也有可读的展示时间。 */
      startedAt?: number
      finishedAt?: number
      detail?: string
      /** 工具调用拆解出的可读操作步骤列表（如「新建节点 n1『1. 剧本』」「连线 n1 → n2」「删除节点 n3」），在对话流中直接展示 */
      steps?: string[]
      /** 用于展示的工具参数（JSON 字符串，仅 start 事件携带） */
      args?: string
      /** 已脱敏的工具结果，旧会话可能仅有参数与摘要。 */
      output?: string
      /** 工具调用实例 ID（dsh callId）：同一工具多次调用可区分；旧数据可能缺失 */
      id?: string
      /** 子代理的工具调用：所属顶层 subagent 卡片的 callId（嵌套展示在该卡片下） */
      parentId?: string
      subagentSessionId?: string
      /** MCP 生成活动关联资产的工程内相对路径：done 后据此在对话末尾生成独立预览卡（图片/视频/音频/3D） */
      relativePath?: string
    }
  | {
      kind: 'asset'
      /** 会话内唯一标识：`asset:<mcp activity id>`，与对应工具卡的 `mcp:<id>` 同源，用于去重 */
      key: string
      /** 生成资产在工程内的相对路径（图片/视频/音频/3D）：同批次产物里最早写入的一份，用作卡片预览 */
      relativePath: string
      /** 同一批次一起落盘的其它产物（扫盘聚合出卡时携带，写入时间升序）：卡内折叠展示，逐份可单独入库 */
      relatedPaths?: string[]
    }
  | {
      /**
       * 可玩 HTML 产物卡：卡上只有一个「试玩」按钮（点击直接开试玩窗口）。
       * 不并入 `asset` 卡——那张卡带「保存到资产库」与同批次折叠，与「只有试玩」的约定冲突；
       * 游戏已在 cook 成功时自动登记为 gamePlay 资产，不需要再让用户手动入库。
       */
      kind: 'game'
      /** 会话内唯一标识：`game:<assetId|activity id>`，同一工程重复 build 原地更新同一张卡 */
      key: string
      /** 游戏名（产物卡标题） */
      title: string
      /** 单文件 HTML 的工程内相对路径（试玩窗口按它读取） */
      htmlPath: string
    }
  | {
      /**
       * 一句话游戏卡（MCP `game_one_sentence_create`）：节点图已建好，卡上可打开画布 / 运行整图 /
       * 试玩，并带「生成后自动运行」复选框（默认不勾，写入 AppSettings.gameOneSentenceAutoRun）。
       */
      kind: 'oneSentenceGame'
      /** 会话内唯一标识：`osgame:<assetId>` */
      key: string
      info: OneSentenceGameCardInfo
    }
  | {
      kind: 'prompt'
      canvasApproval?: boolean
      sshApproval?: boolean
      /** ask_user 提问 id（MCP 侧 requestId），回传选择时使用 */
      requestId: string
      question: string
      /** 选项列表（缺省时渲染层提供默认按钮） */
      options?: string[]
      /** 附加说明（可选） */
      hint?: string
      /**
       * 自定义回答的草稿。
       *
       * 模型给的选项只有 2–6 条，覆盖不到用户意图时用户可以直接写 —— 这是输入框绑定的文本。
       */
      draft?: string
      /** 用户选择结果（null=未答；非 null=已答） */
      answered?: string | null
      expired?: boolean
    }
  | {
      /**
       * 审批卡：dsh 请求越过沙箱边界（沙箱升级）时插入，用户在卡上「允许一次 / 拒绝」。
       *
       * 与 `prompt` 分开一种消息：审批的决定词表是**闭集**且只放行一次，
       * 混进自由文本选项里迟早会被当成可持久化的偏好。
       */
      kind: 'approval'
      /** 审批请求 id（主进程生成），回传决定时使用 */
      requestId: string
      /** 需要审批的工具名（如 pwsh / write） */
      toolName: string
      /** dsh 给出的可读原因（原样展示，不做翻译） */
      reason?: string
      /** 用户决定（null=未决定；非 null=已决定）。缺省视为未决定（旧会话无此字段） */
      decision?: 'allow-once' | 'allow-always' | 'allow-full-access' | 'reject' | null
      /**
       * 请求已失效（本轮结束 / 进程已换）：按钮不再可点，且**没有放行**。
       * 与 `decision` 分开记：用户从未决定过，界面不该显示成「已拒绝」。
       */
      expired?: boolean
    }
  | {
      /**
       * 受限模式受阻提示卡：当外部工具或跨目录访问在受限模式下受阻且未走标准审批弹窗时插入，
       * 询问用户是否切换为「完全访问」，确认后同步更新底部沙箱模式选择器。
       */
      kind: 'sandbox-blocked'
      id: string
      toolName?: string
      reason?: string
      decision?: 'enabled-full-access' | 'keep-restricted' | null
    }

export interface ChatSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: ChatMsg[]
  /** Selected provider and model, keyed by providerId::modelId. */
  modelKey?: string
  /** Remember each model's effort in this conversation, including explicit auto. */
  thinkingLevels?: Record<string, PiThinkingLevel>
  /**
   * 该会话最近一次 harness 上报的真实上下文 token（含系统提示 / 工具定义 / 历史）。
   * 落盘后重启或切回会话时，对话输入框右侧的环形进度条仍显示上次真实用量，
   * 而不是回退到只算消息文本的本地估算（进度看着像「没保存」）。缺省表示从未上报过。
   */
  contextUsed?: number
  /** 不同服务商的同名模型也可能有不同上下文限制。 */
  contextSource?: ContextSource
  /** 会话内持久化的 Todo 进度看板 */
  todos?: HarnessTodoItem[]
  /** 会话内持久化的多轮 Goal 状态 */
  goal?: HarnessGoalView | null
  /** 仅为本会话的 Craft 任务启用，默认关闭，分叉或清空时不继承。 */
  persistentMode?: boolean
  /** RSI is an explicit per-session opt-in. Older persistent sessions remain unchanged. */
  rsi?: RsiConfig
  workflow?: AgentWorkflow
  workflowMessage?: number
  /** Only used to resume an existing local RSI goal. */
  agentRsi?: RsiConfig
  /** 是否在左侧栏中置顶该会话 */
  pinned?: boolean
}

/** Codex 风格 Projects 树中的单个本地项目记录 */
export interface ChatProjectEntry {
  /** 会话隔离作用域标识（id:xxx 或 path:xxx） */
  scope: string
  /** 项目显示名称（默认取目录名，如 ai-art-engine / clientdev_2021） */
  name: string
  /** Absolute local path or an opaque SSH directory reference. */
  rootPath: string
  /** Studio 工程 ID（若为外部代码/游戏目录则缺省） */
  projectId?: string
  /** 最近活动时间戳 */
  updatedAt: number
  /** 是否在 Projects 树中折叠该项目的会话列表 */
  collapsed?: boolean
  /** 用户手动重命名后的自定义显示名标记 */ // cjk-ok
  customName?: boolean
}

/** Projects 树中的分组视图：项目信息 + 该项目下的会话列表与激活会话 */
export interface ChatProjectTreeGroup extends ChatProjectEntry {
  sessions: ChatSession[]
  activeSessionId: string
}

/** 工作空间下跨工程聚合可见的单条会话（携带所属工程标识、名称与根目录） */
export interface ChatWorkspaceSessionItem extends ChatSession {
  projectScope: string
  projectName: string
  projectRootPath: string
}

export type ChatAutomationFrequency =
  'every_day' | 'weekdays' | 'every_monday' | 'every_hour' | 'every_30m'

/** Codex 风格 Automations 定时任务配置 */
export interface ChatAutomationItem {
  id: string
  title: string
  modelId: string
  frequency: ChatAutomationFrequency
  /** 24小时制 HH:mm，如 "09:00" 表示 9:00 AM */
  timeOfDay: string
  instructions: string
  projectScope: string
  workspaceScope: string
  enabled: boolean
  createdAt: number
  updatedAt: number
  nextRunAt: number
  lastRunAt?: number
}

const SESSIONS_KEY = 'studio.chat.sessions.v1'
const ACTIVE_KEY = 'studio.chat.activeSessionId.v1'
const PROJECTS_KEY = 'studio.chat.projects.v1'
const ACTIVE_PROJECT_KEY = 'studio.chat.activeProject.v1'
const AUTOMATIONS_KEY = 'studio.chat.automations.v1'
/** 持久化上限：单会话最多保留的消息条数（超出丢弃最旧的 status / 历史轮次，避免无限膨胀） */
const MAX_MESSAGES_PER_SESSION = 600
/** 会话标题长度上限 */
const MAX_TITLE_LENGTH = 24

/** 从目录绝对路径提取紧凑项目文件夹名（如 `F:\work\clientdev_2021` -> `clientdev_2021`） */
export function extractProjectFolderName(
  rootPath?: string | null,
  fallbackName?: string | null
): string {
  const cleaned = (rootPath ?? '').replace(/\\/g, '/').replace(/\/+$/, '').trim()
  if (cleaned) {
    const parts = cleaned.split('/').filter(Boolean)
    const last = parts[parts.length - 1]
    if (last) return last
  }
  const fb = (fallbackName ?? '').trim()
  return fb || 'workspace'
}

/**
 * 将时间戳格式化为 Codex 风格紧凑相对时间（如 `6d`、`3d`、`5h`、`12m`、`1m`）。
 */
export function formatChatSessionRelativeAge(updatedAt: number, now = Date.now()): string {
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return ''
  const diffMs = Math.max(0, now - updatedAt)
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 1) return '1m'
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(diffMs / 3_600_000)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(diffMs / 86_400_000)
  if (days < 30) return `${days}d`
  const months = Math.max(1, Math.floor(days / 30))
  return `${months}mo`
}

/** 判断会话是否为尚未命名的空白草稿会话（Codex 风格显示 `Untitled Conversation` + 蓝点指示器） */
export function isUntitledDraftSession(
  session: Pick<ChatSession, 'title' | 'messages'> | null | undefined
): boolean {
  if (!session) return false
  return !session.title.trim() && session.messages.length === 0
}

/**
 * 将用户输入的任意时间文本归一化为 24 小时制 "HH:mm"（00:00 ~ 23:59）。
 * 支持：
 * - 标准 24 小时制："09:00"、"9:5" -> "09:05"、"18:05"、"23:59"、"18：05"（全角冒号/点号）
 * - 12 小时制后缀："1:30 PM" -> "13:30"、"12:00 AM" -> "00:00"
 * - 纯数字简写："930" -> "09:30"、"1805" -> "18:05"、"18" -> "18:00"
 */
export function normalizeTimeOfDay(raw: string | null | undefined, fallback = '09:00'): string {
  const cleaned = (raw ?? '').trim().replace(/[：.]/g, ':')
  if (!cleaned) return fallback

  // 1. 匹配带冒号的 H:m (+ 可选 AM/PM)
  const colonMatch =
    /^(\u4e0a\u5348|\u4e0b\u5348)?\s*(\d{1,2}):(\d{1,2})\s*(am|pm|\u4e0a\u5348|\u4e0b\u5348)?$/i.exec(
      cleaned
    )
  if (colonMatch) {
    let hour = Number(colonMatch[2])
    const minute = Math.min(59, Math.max(0, Number(colonMatch[3])))
    const meridiem = (colonMatch[1] || colonMatch[4] || '').toLowerCase()
    if (meridiem === 'pm' || meridiem === '\u4e0b\u5348') {
      if (hour < 12) hour += 12
    } else if (meridiem === 'am' || meridiem === '\u4e0a\u5348') {
      if (hour === 12) hour = 0
    }
    if (hour === 24 && minute === 0) hour = 0
    hour = Math.min(23, Math.max(0, hour))
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  }

  // 2. 匹配 3~4 位纯数字简写（如 "930" -> "09:30", "1805" -> "18:05"）
  const compactMatch = /^(\d{1,2})(\d{2})$/.exec(cleaned)
  if (compactMatch) {
    let hour = Number(compactMatch[1])
    const minute = Math.min(59, Math.max(0, Number(compactMatch[2])))
    if (hour === 24 && minute === 0) hour = 0
    hour = Math.min(23, Math.max(0, hour))
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  }

  // 3. 匹配 1~2 位纯小时数字（如 "9" -> "09:00", "18" -> "18:00"）
  const hourOnlyMatch = /^(\d{1,2})$/.exec(cleaned)
  if (hourOnlyMatch) {
    let hour = Number(hourOnlyMatch[1])
    if (hour === 24) hour = 0
    hour = Math.min(23, Math.max(0, hour))
    return `${String(hour).padStart(2, '0')}:00`
  }

  return fallback
}

/** 将时间文本格式化为 24 小时制 "HH:mm"（00:00 ~ 23:59） */
export function formatTimeOfDay24h(timeOfDay: string): string {
  return normalizeTimeOfDay(timeOfDay, '09:00')
}

/** 将 "HH:mm"（如 "09:00"、"13:30"）格式化为 12 小时制文案（如 "9:00 AM"、"1:30 PM"） */
export function formatTimeOfDay12h(timeOfDay: string): string {
  const normalized = normalizeTimeOfDay(timeOfDay, '09:00')
  const [hStr, mStr] = normalized.split(':')
  const rawHour = Math.min(23, Math.max(0, Number(hStr)))
  const minute = mStr ?? '00'
  const period = rawHour >= 12 ? 'PM' : 'AM'
  const hour12 = rawHour % 12 === 0 ? 12 : rawHour % 12
  return `${hour12}:${minute} ${period}`
}

/** 计算定时任务（Automation）的下一次触发时间戳 */
export function computeNextAutomationRunAt(
  frequency: ChatAutomationFrequency,
  timeOfDay: string,
  now = Date.now()
): number {
  if (frequency === 'every_30m') return now + 30 * 60_000
  if (frequency === 'every_hour') return now + 60 * 60_000
  const normalized = normalizeTimeOfDay(timeOfDay, '09:00')
  const [hStr, mStr] = normalized.split(':')
  const hours = Math.min(23, Math.max(0, Number(hStr)))
  const mins = Math.min(59, Math.max(0, Number(mStr)))
  const candidate = new Date(now)
  candidate.setHours(hours, mins, 0, 0)
  if (candidate.getTime() <= now) {
    candidate.setDate(candidate.getDate() + 1)
  }
  if (frequency === 'weekdays') {
    while (candidate.getDay() === 0 || candidate.getDay() === 6) {
      candidate.setDate(candidate.getDate() + 1)
    }
  } else if (frequency === 'every_monday') {
    while (candidate.getDay() !== 1) {
      candidate.setDate(candidate.getDate() + 1)
    }
  }
  return candidate.getTime()
}

/**
 * 计算工程级会话隔离作用域标识：
 * - 优先使用工程唯一 ID（`project.config.id`，每次新建项目均为全新 UUID，即使复用同一磁盘路径也不会串入旧项目会话）；
 * - 其次回退归一化后的工程根路径（`rootPath`）；
 * - 未打开工程或单测无参调用时返回空串 `""`（使用默认键，保持向后兼容）。
 */
export function resolveProjectChatScope(
  projectId?: string | null,
  rootPath?: string | null
): string {
  const id = projectId?.trim()
  if (id) return `id:${id}`
  const root = rootPath?.trim()
  if (root) return `path:${root.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()}`
  return ''
}

export function sessionsStorageKey(scope = ''): string {
  const normalized = scope.trim()
  return normalized ? `${SESSIONS_KEY}:${normalized}` : SESSIONS_KEY
}

export function activeSessionStorageKey(scope = ''): string {
  const normalized = scope.trim()
  return normalized ? `${ACTIVE_KEY}:${normalized}` : ACTIVE_KEY
}

export function projectsStorageKey(workspaceScope = ''): string {
  const normalized = workspaceScope.trim()
  return normalized ? `${PROJECTS_KEY}:${normalized}` : PROJECTS_KEY
}

function readSessions(scope = ''): ChatSession[] {
  try {
    const raw = localStorage.getItem(sessionsStorageKey(scope))
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (s): s is ChatSession =>
          !!s && typeof s === 'object' && typeof (s as ChatSession).id === 'string'
      )
      .map((session) => {
        // Historical team preferences must not redirect new messages.
        Reflect.deleteProperty(session, 'agents')
        if (!isAgentWorkflow(session.workflow)) {
          delete session.workflow
          delete session.workflowMessage
        }
        return withoutInvalidContextUsed(session)
      })
  } catch {
    return []
  }
}

/** 上下文用量是可选字段：非有限非负数（手改 localStorage / 旧版脏数据）一律丢弃，交给渲染层回退本地估算 */
function withoutInvalidContextUsed(session: ChatSession): ChatSession {
  const used = session.contextUsed
  if (typeof used === 'number' && Number.isFinite(used) && used >= 0) return session
  delete session.contextUsed
  delete session.contextSource
  return session
}

export interface ReconcileStaleMessagesOptions {
  /** 仅收敛该索引及之后的消息（默认 0，即整段会话历史） */
  fromIndex?: number
  /**
   * 未检测到后续定稿回复（`assistant.final === true`）时，残留 `state: 'start'` 工具卡的收敛目标态。
   * - 重启恢复 / 报错收口：默认 `'error'`（真实反映未正常完成）
   * - 本轮正常 `done` 兜底：传 `'done'`
   */
  fallbackToolState?: 'done' | 'error'
  /** 仍在主进程活跃执行中的工具卡 key（例如运行中的 `mcp:<id>`），命中时跳过收敛 */
  activeToolKeys?: ReadonlySet<string>
}

/**
 * 收敛遗留在会话消息中的未闭合瞬态卡片（如重启/中断后卡在「执行中」的工具卡、未决定的审批卡）。
 * 若同一轮次内该工具卡之后已有 `final: true` 的助手定稿回复，则判定该轮已完成并收敛为 `'done'`；
 * 否则按 `fallbackToolState`（默认 `'error'`）收敛。
 */
export function reconcileStaleSessionMessages(
  messages: ChatMsg[],
  opts?: ReconcileStaleMessagesOptions
): { messages: ChatMsg[]; changed: boolean } {
  const start = Math.max(0, Math.trunc(opts?.fromIndex ?? 0))
  const fallbackToolState = opts?.fallbackToolState ?? 'error'
  const activeToolKeys = opts?.activeToolKeys
  let changed = false
  let nextMessages: ChatMsg[] | null = null

  const ensureCopy = (): ChatMsg[] => {
    if (!nextMessages) nextMessages = [...messages]
    return nextMessages
  }

  for (let i = start; i < messages.length; i++) {
    const msg = messages[i]
    if (!msg) continue
    if (msg.kind === 'tool' && msg.state === 'start') {
      if (activeToolKeys?.has(msg.key)) continue
      let hasFinalAssistantInTurn = false
      for (let j = i + 1; j < messages.length; j++) {
        const later = messages[j]
        if (!later) continue
        if (later.kind === 'user') break
        if (later.kind === 'assistant' && later.final) {
          hasFinalAssistantInTurn = true
          break
        }
      }
      const nextState: 'done' | 'error' = hasFinalAssistantInTurn ? 'done' : fallbackToolState
      ensureCopy()[i] = { ...msg, state: nextState }
      changed = true
    } else if (
      ((msg.kind === 'approval' && msg.decision == null) ||
        (msg.kind === 'prompt' &&
          (msg.canvasApproval || msg.sshApproval) &&
          msg.answered == null)) &&
      !msg.expired
    ) {
      ensureCopy()[i] = { ...msg, expired: true }
      changed = true
    }
  }

  return { messages: nextMessages ?? messages, changed }
}

function writeSessions(sessions: ChatSession[], scope = ''): void {
  try {
    // 单会话消息过多时按需截断，避免 localStorage 超限
    const trimmed = sessions.map((s) =>
      s.messages.length > MAX_MESSAGES_PER_SESSION
        ? {
            ...s,
            messages: s.messages.slice(s.messages.length - MAX_MESSAGES_PER_SESSION)
          }
        : s
    )
    const key = sessionsStorageKey(scope)
    try {
      localStorage.setItem(key, JSON.stringify(trimmed))
    } catch {
      // 大量文件和终端输出可能耗尽存储配额，优先持久化对话和工具调用记录。
      localStorage.setItem(
        key,
        JSON.stringify(trimmed, function (name, value) {
          return name === 'output' && this.kind === 'tool' ? undefined : value
        })
      )
    }
  } catch {
    // 存储失败（如超出配额）不阻塞聊天：历史只是尽力而为
  }
}

function readChatProjects(workspaceScope = ''): ChatProjectEntry[] {
  try {
    const raw = localStorage.getItem(projectsStorageKey(workspaceScope))
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is ChatProjectEntry =>
          !!item &&
          typeof item === 'object' &&
          typeof (item as ChatProjectEntry).scope === 'string' &&
          typeof (item as ChatProjectEntry).rootPath === 'string' &&
          Boolean((item as ChatProjectEntry).scope.trim()) &&
          Boolean((item as ChatProjectEntry).rootPath.trim())
      )
      .map((item) => ({
        scope: item.scope.trim(),
        name: (item.name ?? '').trim() || extractProjectFolderName(item.rootPath, item.name),
        rootPath: item.rootPath.trim(),
        ...(item.projectId?.trim() ? { projectId: item.projectId.trim() } : {}),
        updatedAt:
          typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt)
            ? item.updatedAt
            : Date.now(),
        ...(item.collapsed ? { collapsed: true } : {}),
        ...(item.customName ? { customName: true } : {})
      }))
  } catch {
    return []
  }
}

function writeChatProjects(projects: ChatProjectEntry[], workspaceScope = ''): void {
  try {
    localStorage.setItem(projectsStorageKey(workspaceScope), JSON.stringify(projects))
  } catch {
    // ignore quota error
  }
}

// Only the focused folder is shared across launches. Each folder already owns its
// active session ID, and a folder is valid only inside its original workspace.
type ChatSelection = { workspace: string; folder: string }
let selectedProject: ChatSelection | null = null

function rememberChatProject(selection: ChatSelection | null): void {
  selectedProject = selection
  try {
    if (selection) localStorage.setItem(ACTIVE_PROJECT_KEY, JSON.stringify(selection))
    else localStorage.removeItem(ACTIVE_PROJECT_KEY)
  } catch {
    // History may be unavailable or over quota.
  }
}

/** Validate before mounting chat so a late filesystem check cannot switch a live session. */
export async function restoreChatProject(workspace: string): Promise<void> {
  selectedProject = null
  try {
    const raw = localStorage.getItem(ACTIVE_PROJECT_KEY)
    if (!raw) return
    const saved = JSON.parse(raw) as ChatSelection | null
    if (saved?.workspace === workspace) {
      const entry = readChatProjects(workspace).find((p) => p.scope === saved.folder)
      // Reopen SSH history offline. The main process revalidates the grant on every run.
      if (
        entry &&
        (isSshWorkspace(entry.rootPath) ||
          (await window.studio.isChatProjectDirectory(entry.rootPath)))
      ) {
        selectedProject = { workspace, folder: entry.scope }
        return
      }
    }
  } catch {
    // A removed folder, corrupt preference or unavailable bridge must not prevent startup.
  }
  rememberChatProject(null)
}

function readChatAutomations(): ChatAutomationItem[] {
  try {
    const raw = localStorage.getItem(AUTOMATIONS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is ChatAutomationItem =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as ChatAutomationItem).id === 'string' &&
        typeof (item as ChatAutomationItem).instructions === 'string' &&
        Boolean((item as ChatAutomationItem).instructions.trim())
    )
  } catch {
    return []
  }
}

function writeChatAutomations(list: ChatAutomationItem[]): void {
  try {
    localStorage.setItem(AUTOMATIONS_KEY, JSON.stringify(list))
  } catch {
    // ignore quota error
  }
}

function createSessionId(): string {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

/** 由消息生成会话标题；无 user 消息时返回空串（界面 fallback 到本地化默认标题） */
function titleFromMessages(messages: ChatMsg[]): string {
  const first = messages.find((m) => m.kind === 'user')
  const raw = first?.kind === 'user' ? first.text : ''
  const text = raw.replace(/\s+/g, ' ').trim()
  if (!text) return ''
  return text.length > MAX_TITLE_LENGTH ? text.slice(0, MAX_TITLE_LENGTH) + '…' : text
}

export interface ActiveChatProjectScopeSnapshot {
  /** 当前 AI 会话聚焦的子工程（如 Client_Harmmy）；若处于全局工作空间会话（Conversations）则为 null */
  activeProject: ChatProjectEntry | null
  /** 工作空间中挂载的全部子工程列表 */
  allProjects: ChatProjectEntry[]
  /** 全局工作空间根目录 */
  workspaceRootPath: string
}

let latestChatScopeSnapshot: ActiveChatProjectScopeSnapshot = {
  activeProject: null,
  allProjects: [],
  workspaceRootPath: ''
}

export function getActiveChatProjectScopeSnapshot(
  fallbackWorkspaceRootPath?: string | null
): ActiveChatProjectScopeSnapshot {
  return {
    activeProject: latestChatScopeSnapshot.activeProject,
    allProjects: latestChatScopeSnapshot.allProjects,
    workspaceRootPath:
      latestChatScopeSnapshot.workspaceRootPath || (fallbackWorkspaceRootPath ?? '').trim()
  }
}

export function useChatHistory() {
  const sessions = ref<ChatSession[]>([])
  const activeId = ref('')
  const scope = ref('')
  /** 当前工作空间作用域标识：工作空间本身的会话显示在下方 Conversations，不混入 Projects 工程树 */
  const workspaceScope = ref('')
  const workspaceRootPath = ref('')
  const rawWorkspaceRootPath = ref('')
  const projects = ref<ChatProjectEntry[]>([])
  const automations = ref<ChatAutomationItem[]>(readChatAutomations())
  const treeRevision = ref(0)

  function bumpTree(): void {
    treeRevision.value++
    latestChatScopeSnapshot = {
      activeProject: projects.value.find((p) => p.scope === scope.value) ?? null,
      allProjects: [...projects.value],
      workspaceRootPath: rawWorkspaceRootPath.value || workspaceRootPath.value
    }
  }

  function isWorkspaceSelfEntry(p: Pick<ChatProjectEntry, 'scope' | 'rootPath'>): boolean {
    const ws = workspaceScope.value
    const wsRoot = workspaceRootPath.value
    if (ws && p.scope === ws) return true
    if (wsRoot) {
      const pRoot = p.rootPath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
      if (pRoot && pRoot === wsRoot) return true
    }
    return false
  }

  /** 切换顶层工作空间作用域，加载该工作空间下挂载的其它工程列表（自动剔除工作空间自身） */
  function setWorkspaceScope(
    nextWorkspaceScope: string,
    nextWorkspaceRootPath?: string | null
  ): void {
    const norm = nextWorkspaceScope.trim()
    workspaceScope.value = norm
    rawWorkspaceRootPath.value = (nextWorkspaceRootPath ?? '').trim()
    workspaceRootPath.value = rawWorkspaceRootPath.value
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .toLowerCase()
    const rawList = readChatProjects(norm)
    const filtered = rawList.filter((p) => !isWorkspaceSelfEntry(p))
    projects.value = filtered
    if (filtered.length !== rawList.length) {
      writeChatProjects(filtered, norm)
    }
    bumpTree()
  }

  function ensureProjectHasInitialSession(targetScope: string): ChatSession[] {
    const existing = readSessions(targetScope)
    if (existing.length > 0) return existing
    const now = Date.now()
    const initial: ChatSession = {
      id: createSessionId(),
      title: '',
      createdAt: now,
      updatedAt: now,
      messages: []
    }
    writeSessions([initial], targetScope)
    localStorage.setItem(activeSessionStorageKey(targetScope), initial.id)
    return [initial]
  }

  /** Mount only after setWorkspaceScope has filtered the current project's own folder. */
  function loadWorkspaceHistory(): void {
    const workspace = workspaceScope.value
    const folder = selectedProject?.workspace === workspace ? selectedProject.folder : undefined
    load(projects.value.find((p) => p.scope === folder)?.scope ?? workspace)
  }

  /** 打开面板或切换工程时加载对应工程作用域下的本地历史，恢复上次会话；无任何历史则创建一个空会话 */
  function load(projectScope?: string): void {
    if (projectScope !== undefined) {
      scope.value = projectScope.trim()
    }
    if (!projects.value.length) {
      projects.value = readChatProjects(workspaceScope.value).filter(
        (p) => !isWorkspaceSelfEntry(p)
      )
    }
    const activeKey = activeSessionStorageKey(scope.value)
    sessions.value = readSessions(scope.value)
    const saved = localStorage.getItem(activeKey)
    if (saved && sessions.value.some((s) => s.id === saved)) {
      activeId.value = saved
    } else if (sessions.value.length) {
      activeId.value = sessions.value[0]!.id
    } else {
      activeId.value = createSessionId()
      sessions.value = [
        {
          id: activeId.value,
          title: '',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: []
        }
      ]
    }
    localStorage.setItem(activeKey, activeId.value)
    const workspace = workspaceScope.value
    const folder = scope.value
    rememberChatProject(
      folder !== workspace && projects.value.some((p) => p.scope === folder)
        ? { workspace, folder }
        : null
    )
    bumpTree()
  }

  /**
   * 在当前工作空间的 Projects 树中登记或更新一个本地工程目录。
   * 若该工程已有同 rootPath 的旧条目（例如先作为外部目录添加，后作为主工程打开），自动合并去重。
   */
  function registerProject(input: {
    projectId?: string | null
    rootPath?: string | null
    name?: string | null
    activate?: boolean
  }): ChatProjectEntry | null {
    const rootPath = (input.rootPath ?? '').trim()
    if (!rootPath) return null
    const targetScope = resolveProjectChatScope(input.projectId, rootPath)
    if (!targetScope) return null
    const normalizedRoot = rootPath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    // 工作空间自身的会话归属于工作空间（Conversations），不作为子工程挂在 Projects 树下
    if (isWorkspaceSelfEntry({ scope: targetScope, rootPath })) {
      ensureProjectHasInitialSession(workspaceScope.value || targetScope)
      if (input.activate) {
        load(workspaceScope.value || targetScope)
      } else {
        bumpTree()
      }
      return null
    }
    const folderName = isSshWorkspace(rootPath)
      ? input.name?.trim() || 'SSH'
      : extractProjectFolderName(rootPath, input.name)
    if (!projects.value.length) {
      projects.value = readChatProjects(workspaceScope.value).filter(
        (p) => !isWorkspaceSelfEntry(p)
      )
    }
    const existingIdx = projects.value.findIndex(
      (p) =>
        p.scope === targetScope ||
        p.rootPath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === normalizedRoot
    )
    const now = Date.now()
    let entry: ChatProjectEntry
    if (existingIdx >= 0) {
      const prev = projects.value[existingIdx]!
      const explicitName = (input.name ?? '').trim()
      entry = {
        ...prev,
        scope: prev.scope || targetScope,
        name: explicitName || (prev.customName && prev.name ? prev.name : folderName || prev.name),
        rootPath,
        ...(input.projectId?.trim() ? { projectId: input.projectId.trim() } : {}),
        updatedAt: now
      }
      const nextList = [...projects.value]
      nextList[existingIdx] = entry
      projects.value = nextList
    } else {
      entry = {
        scope: targetScope,
        name: folderName,
        rootPath,
        ...(input.projectId?.trim() ? { projectId: input.projectId.trim() } : {}),
        updatedAt: now
      }
      projects.value = [entry, ...projects.value]
    }
    writeChatProjects(projects.value, workspaceScope.value)
    ensureProjectHasInitialSession(entry.scope)
    if (input.activate) {
      load(entry.scope)
    } else {
      bumpTree()
    }
    return entry
  }

  /** 添加其它本地工程目录（如 `clientdev_2021` / `ai-art-engine`）到当前工作空间并切换到该工程 */
  function addExternalProject(rootPath: string, name?: string): ChatProjectEntry | null {
    return registerProject({
      rootPath,
      name,
      activate: true
    })
  }

  /** 从当前工作空间的 Projects 树中移除一个工程（不影响磁盘文件） */
  function removeProject(targetScope: string, fallbackScope?: string): void {
    const norm = targetScope.trim()
    if (!norm) return
    projects.value = projects.value.filter((p) => p.scope !== norm)
    writeChatProjects(projects.value, workspaceScope.value)
    if (scope.value === norm) {
      const nextScope = fallbackScope?.trim() ?? workspaceScope.value
      load(nextScope)
    } else {
      bumpTree()
    }
  }

  /** 折叠 / 展开某个项目文件夹下的会话列表 */
  function toggleProjectCollapsed(targetScope: string): void {
    const norm = targetScope.trim()
    const idx = projects.value.findIndex((p) => p.scope === norm)
    if (idx < 0) return
    const cur = projects.value[idx]!
    const nextList = [...projects.value]
    nextList[idx] = {
      ...cur,
      collapsed: !cur.collapsed
    }
    projects.value = nextList
    writeChatProjects(projects.value, workspaceScope.value)
    bumpTree()
  }

  function setProjectCollapsed(targetScope: string, collapsed: boolean): void {
    const norm = targetScope.trim()
    const idx = projects.value.findIndex((p) => p.scope === norm)
    if (idx < 0) return
    const cur = projects.value[idx]!
    if (Boolean(cur.collapsed) === collapsed) return
    const nextList = [...projects.value]
    nextList[idx] = {
      ...cur,
      collapsed
    }
    projects.value = nextList
    writeChatProjects(projects.value, workspaceScope.value)
    bumpTree()
  }

  function renameProject(targetScope: string, nextName: string): boolean {
    const norm = targetScope.trim()
    const trimmedName = String(nextName ?? '').trim()
    if (!norm || !trimmedName) return false
    const idx = projects.value.findIndex((p) => p.scope === norm)
    if (idx < 0) return false
    const cur = projects.value[idx]!
    const defaultFolderName = isSshWorkspace(cur.rootPath)
      ? cur.name
      : extractProjectFolderName(cur.rootPath)
    const isCustom = trimmedName !== defaultFolderName
    const nextList = [...projects.value]
    nextList[idx] = {
      ...cur,
      name: trimmedName,
      customName: isCustom,
      updatedAt: Date.now()
    }
    projects.value = nextList
    writeChatProjects(projects.value, workspaceScope.value)
    bumpTree()
    return true
  }

  function renameProjectSession(
    targetScope: string,
    sessionId: string,
    nextTitle: string
  ): boolean {
    const norm = targetScope.trim()
    const trimmed = String(nextTitle ?? '').trim()
    if (!sessionId || !trimmed) return false
    if (!norm || norm === scope.value) {
      const idx = sessions.value.findIndex((s) => s.id === sessionId)
      if (idx < 0) return false
      const copy = [...sessions.value]
      copy[idx] = { ...copy[idx]!, title: trimmed, updatedAt: Date.now() }
      sessions.value = copy
      persist()
      return true
    }
    const list = readSessions(norm)
    const idx = list.findIndex((s) => s.id === sessionId)
    if (idx < 0) return false
    list[idx] = { ...list[idx]!, title: trimmed, updatedAt: Date.now() }
    writeSessions(list, norm)
    bumpTree()
    return true
  }

  /** 当前激活的项目条目 */
  const activeProject = computed<ChatProjectEntry | null>(() => {
    void treeRevision.value
    return projects.value.find((p) => p.scope === scope.value) ?? null
  })

  /** Codex 风格 Projects -> Conversations 树视图（仅展示添加到此工作空间的其它工程，不含工作空间自身） */
  const projectTree = computed<ChatProjectTreeGroup[]>(() => {
    void treeRevision.value
    return projects.value
      .filter((proj) => !isWorkspaceSelfEntry(proj))
      .map((proj) => {
        if (proj.scope === scope.value) {
          return {
            ...proj,
            sessions: sessions.value,
            activeSessionId: activeId.value
          }
        }
        const list = ensureProjectHasInitialSession(proj.scope)
        const savedActive = localStorage.getItem(activeSessionStorageKey(proj.scope)) ?? ''
        const resolvedActive = list.some((s) => s.id === savedActive)
          ? savedActive
          : (list[0]?.id ?? '')
        return {
          ...proj,
          sessions: list,
          activeSessionId: resolvedActive
        }
      })
  })

  /**
   * 属于当前工作空间自身的会话列表（显示在左侧栏下方 Conversations 区，不显示在 Projects 工程文件夹下）：
   * 即使当前切换到某个外部工程的会话，工作空间自身的会话依然直接可见。
   */
  const workspaceSessions = computed<ChatSession[]>(() => {
    void treeRevision.value
    const ws = workspaceScope.value
    if (scope.value === ws) {
      return sessions.value
    }
    return ensureProjectHasInitialSession(ws)
  })

  /**
   * 当前工作空间自身会话 + 工作空间下所有已添加工程的全部会话（汇总列表）：
   * 无论当前聚焦在工作空间还是某个外部工程，所有会话都直接可见。
   */
  const allWorkspaceSessions = computed<ChatWorkspaceSessionItem[]>(() => {
    void treeRevision.value
    const aggregated: ChatWorkspaceSessionItem[] = []
    const coveredScopes = new Set<string>()
    const ws = workspaceScope.value
    coveredScopes.add(ws)
    for (const s of workspaceSessions.value) {
      aggregated.push({
        ...s,
        projectScope: ws,
        projectName: '',
        projectRootPath: ''
      })
    }
    for (const group of projectTree.value) {
      coveredScopes.add(group.scope)
      for (const s of group.sessions) {
        aggregated.push({
          ...s,
          projectScope: group.scope,
          projectName: group.name,
          projectRootPath: group.rootPath
        })
      }
    }
    if (!coveredScopes.has(scope.value)) {
      for (const s of sessions.value) {
        aggregated.push({
          ...s,
          projectScope: scope.value,
          projectName: '',
          projectRootPath: ''
        })
      }
    }
    return aggregated.sort((a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
      if (pinDiff !== 0) return pinDiff
      return b.updatedAt - a.updatedAt
    })
  })

  /** 当前会话（始终存在；调用前需先 load） */
  const activeSession = computed(() => sessions.value.find((s) => s.id === activeId.value) ?? null)
  const sessionScopeHint = new Map<string, string>()

  /** Read all locally saved scopes on demand, including workspaces outside the
   * current sidebar. Never activate a tab or create a draft while listing. */
  function botSessions() {
    const scopes = new Set([scope.value, workspaceScope.value, ''])
    const roots = new Map<string, string>()
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index) ?? ''
      if (key.startsWith(SESSIONS_KEY + ':')) scopes.add(key.slice(SESSIONS_KEY.length + 1))
      if (key === PROJECTS_KEY || key.startsWith(PROJECTS_KEY + ':')) {
        for (const entry of readChatProjects(key.slice(PROJECTS_KEY.length + 1)))
          roots.set(entry.scope, entry.rootPath)
      }
    }
    for (const entry of projects.value) roots.set(entry.scope, entry.rootPath)
    roots.set(workspaceScope.value, rawWorkspaceRootPath.value)
    const rows = [...scopes].flatMap((target) =>
      (target === scope.value ? sessions.value : readSessions(target)).map((session) => {
        sessionScopeHint.set(session.id, target)
        return { session, scope: target, workspace: roots.get(target) ?? '' }
      })
    )
    return rows.sort((a, b) => b.session.updatedAt - a.session.updatedAt)
  }

  function persist(): void {
    writeSessions(sessions.value, scope.value)
    bumpTree()
  }

  function candidateOtherScopes(sessionId: string): string[] {
    const raw = [
      sessionScopeHint.get(sessionId),
      workspaceScope.value,
      ...projects.value.map((p) => p.scope),
      ''
    ]
    const seen = new Set<string>([scope.value])
    const out: string[] = []
    for (const item of raw) {
      if (item === undefined) continue
      const norm = item.trim()
      if (seen.has(norm)) continue
      seen.add(norm)
      out.push(norm)
    }
    return out
  }

  function findSessionLocation(
    sessionId: string
  ): { scope: string; session: ChatSession; inCurrentScope: boolean } | null {
    const id = String(sessionId ?? '').trim()
    if (!id) return null
    const localHit = sessions.value.find((s) => s.id === id)
    if (localHit) {
      sessionScopeHint.set(id, scope.value)
      return { scope: scope.value, session: localHit, inCurrentScope: true }
    }
    for (const candScope of candidateOtherScopes(id)) {
      const list = readSessions(candScope)
      const hit = list.find((s) => s.id === id)
      if (hit) {
        sessionScopeHint.set(id, candScope)
        return { scope: candScope, session: hit, inCurrentScope: false }
      }
    }
    return null
  }

  function getSessionById(sessionId: string): ChatSession | null {
    return findSessionLocation(sessionId)?.session ?? null
  }

  function getSessionScope(sessionId: string): string | null {
    return findSessionLocation(sessionId)?.scope ?? null
  }

  /** Only use the requested session's own project, even while another project is active. */
  function getSessionWorkspace(sessionId: string): string {
    const target = getSessionScope(sessionId)
    if (target === null) return ''
    if (target === workspaceScope.value) return rawWorkspaceRootPath.value
    return projects.value.find((project) => project.scope === target)?.rootPath.trim() ?? ''
  }

  /**
   * 按会话 ID 原地更新任意作用域下的会话（支持后台并行运行的其它会话或跨工程目录会话实时落盘）。
   */
  function updateSessionById(
    sessionId: string,
    updater: (session: ChatSession) => ChatSession | void,
    opts?: { persistNow?: boolean }
  ): ChatSession | null {
    const id = String(sessionId ?? '').trim()
    if (!id) return null
    const idx = sessions.value.findIndex((s) => s.id === id)
    if (idx >= 0) {
      sessionScopeHint.set(id, scope.value)
      const prev = sessions.value[idx]!
      const draft: ChatSession = { ...prev, messages: [...prev.messages] }
      const returned = updater(draft)
      if (returned === prev) return prev
      const base = returned ?? draft
      const derived = base.title || titleFromMessages(base.messages)
      const next: ChatSession = derived !== base.title ? { ...base, title: derived } : base
      const copy = [...sessions.value]
      copy[idx] = next
      sessions.value = copy
      if (opts?.persistNow !== false) {
        persist()
      }
      return next
    }
    for (const candScope of candidateOtherScopes(id)) {
      const list = readSessions(candScope)
      const cIdx = list.findIndex((s) => s.id === id)
      if (cIdx >= 0) {
        sessionScopeHint.set(id, candScope)
        const prev = list[cIdx]!
        const draft: ChatSession = { ...prev, messages: [...prev.messages] }
        const returned = updater(draft)
        if (returned === prev) return prev
        const base = returned ?? draft
        const derived = base.title || titleFromMessages(base.messages)
        const next: ChatSession = derived !== base.title ? { ...base, title: derived } : base
        list[cIdx] = next
        writeSessions(list, candScope)
        bumpTree()
        return next
      }
    }
    return null
  }

  function inheritedModel() {
    const source = activeSession.value
    return {
      ...(source?.modelKey ? { modelKey: source.modelKey } : {}),
      ...(source?.thinkingLevels ? { thinkingLevels: { ...source.thinkingLevels } } : {})
    }
  }

  /** 新建空会话并激活 */
  function create(): void {
    const now = Date.now()
    const session: ChatSession = {
      ...inheritedModel(),
      id: createSessionId(),
      title: '',
      createdAt: now,
      updatedAt: now,
      messages: []
    }
    sessions.value = [session, ...sessions.value]
    activeId.value = session.id
    localStorage.setItem(activeSessionStorageKey(scope.value), session.id)
    persist()
  }

  /** 在工作空间自身（Conversations 区）下新建会话并切换到该会话 */
  function createWorkspaceSession(): ChatSession {
    if (scope.value !== workspaceScope.value) {
      persist()
      load(workspaceScope.value)
    }
    create()
    return activeSession.value!
  }

  /** 在指定项目文件夹下新建会话并切换到该会话 */
  function createSessionInProject(targetScope: string): ChatSession {
    const norm = targetScope.trim()
    if (norm && norm !== scope.value) {
      persist()
      load(norm)
    }
    // 展开目标项目文件夹
    const pIdx = projects.value.findIndex((p) => p.scope === scope.value)
    if (pIdx >= 0 && projects.value[pIdx]?.collapsed) {
      const copy = [...projects.value]
      copy[pIdx] = { ...copy[pIdx]!, collapsed: false, updatedAt: Date.now() }
      projects.value = copy
      writeChatProjects(projects.value, workspaceScope.value)
    }
    create()
    return activeSession.value!
  }

  /** 激活任意项目文件夹下的指定会话 */
  function activateProjectSession(targetScope: string, sessionId: string): void {
    const norm = targetScope.trim()
    // The empty scope is a real destination (standalone conversations).
    if (norm !== scope.value) {
      persist()
      load(norm)
    }
    activate(sessionId)
    bumpTree()
  }

  /** 删除任意项目文件夹下的指定会话 */
  function removeProjectSession(targetScope: string, sessionId: string): void {
    const norm = targetScope.trim()
    if (!norm || norm === scope.value) {
      remove(sessionId)
      return
    }
    const activeKey = activeSessionStorageKey(norm)
    const remaining = readSessions(norm).filter((s) => s.id !== sessionId)
    if (remaining.length === 0) {
      const now = Date.now()
      const fresh: ChatSession = {
        id: createSessionId(),
        title: '',
        createdAt: now,
        updatedAt: now,
        messages: []
      }
      writeSessions([fresh], norm)
      localStorage.setItem(activeKey, fresh.id)
    } else {
      writeSessions(remaining, norm)
      const savedActive = localStorage.getItem(activeKey)
      if (!savedActive || savedActive === sessionId) {
        localStorage.setItem(activeKey, remaining[0]!.id)
      }
    }
    bumpTree()
  }

  /** 置顶 / 取消置顶任意项目下的指定会话 */
  function togglePinProjectSession(targetScope: string, sessionId: string): void {
    const norm = targetScope.trim()
    if (!norm || norm === scope.value) {
      const idx = sessions.value.findIndex((s) => s.id === sessionId)
      if (idx < 0) return
      const cur = sessions.value[idx]!
      const next = { ...cur, pinned: !cur.pinned }
      const copy = [...sessions.value]
      copy[idx] = next
      copy.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
      sessions.value = copy
      persist()
      return
    }
    const list = readSessions(norm)
    const idx = list.findIndex((s) => s.id === sessionId)
    if (idx < 0) return
    const cur = list[idx]!
    list[idx] = { ...cur, pinned: !cur.pinned }
    list.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
    writeSessions(list, norm)
    bumpTree()
  }

  /**
   * `/clear`：在当前列表位上轮换会话 id 并清空消息 / 上下文用量。
   * 返回旧 id，供调用方删除 dsh 磁盘持久化，避免幽灵 resume。
   */
  function rotateActive(): string | null {
    const index = sessions.value.findIndex((s) => s.id === activeId.value)
    const oldId = activeId.value || null
    const now = Date.now()
    const next: ChatSession = {
      ...inheritedModel(),
      id: createSessionId(),
      title: '',
      createdAt: now,
      updatedAt: now,
      messages: []
    }
    if (index < 0) {
      sessions.value = [next, ...sessions.value]
    } else {
      const copy = [...sessions.value]
      copy[index] = next
      sessions.value = copy
    }
    activeId.value = next.id
    localStorage.setItem(activeSessionStorageKey(scope.value), next.id)
    persist()
    return oldId && oldId !== next.id ? oldId : null
  }

  /** 删除会话；删除当前会话后自动激活最近一个 */
  function remove(id: string): void {
    const activeKey = activeSessionStorageKey(scope.value)
    sessions.value = sessions.value.filter((s) => s.id !== id)
    if (activeId.value === id) {
      activeId.value = sessions.value[0]?.id ?? ''
      if (activeId.value) {
        localStorage.setItem(activeKey, activeId.value)
      } else {
        localStorage.removeItem(activeKey)
        create()
        return
      }
    }
    persist()
  }

  /** 切换到指定会话 */
  function activate(id: string): void {
    if (!sessions.value.some((s) => s.id === id)) return
    activeId.value = id
    localStorage.setItem(activeSessionStorageKey(scope.value), id)
  }

  /** 把消息写入当前或指定会话（覆盖式，供外层在状态变化后调用） */
  function commitMessages(messages: ChatMsg[], targetSessionId?: string): void {
    const sid = (targetSessionId ?? activeId.value).trim()
    if (!sid) return
    if (sid !== activeId.value) {
      updateSessionById(sid, (prev) => {
        const derived = titleFromMessages(messages)
        return {
          ...prev,
          title: prev.title || derived,
          updatedAt: Date.now(),
          messages
        }
      })
      return
    }
    const index = sessions.value.findIndex((s) => s.id === activeId.value)
    if (index < 0) return
    const prev = sessions.value[index]!
    const derived = titleFromMessages(messages)
    sessions.value[index] = {
      ...prev,
      title: prev.title || derived,
      updatedAt: Date.now(),
      messages
    }
  }

  /**
   * 记录当前或指定会话最近一次 harness 上报的真实上下文 token（环形进度条据此在重启 / 切回会话后恢复）。
   * 刻意不更新 updatedAt：用量上报不是会话活动，不该把会话列表顺序搅乱。
   */
  function commitContextUsed(
    used: number | undefined,
    targetSessionId?: string,
    source?: ContextSource
  ): void {
    const sid = (targetSessionId ?? activeId.value).trim()
    if (!sid) return
    const contextSource =
      used !== undefined && source?.providerId && source.requestedModelId
        ? {
            providerId: source.providerId,
            requestedModelId: source.requestedModelId,
            resolvedModelId: source.resolvedModelId,
            modelId: source.modelId,
            contextWindow: source.contextWindow,
            estimated: source.estimated
          }
        : undefined
    const update = (prev: ChatSession): ChatSession => ({
      ...prev,
      contextUsed: used,
      contextSource
    })
    if (sid !== activeId.value) {
      updateSessionById(sid, update)
      return
    }
    const index = sessions.value.findIndex((s) => s.id === activeId.value)
    if (index < 0) return
    sessions.value[index] = update(sessions.value[index]!)
  }

  function commitTodos(todos: HarnessTodoItem[] | undefined, targetSessionId?: string): void {
    const sid = (targetSessionId ?? activeId.value).trim()
    if (!sid) return
    if (sid !== activeId.value) {
      updateSessionById(sid, (prev) => ({ ...prev, todos }))
      return
    }
    const index = sessions.value.findIndex((s) => s.id === activeId.value)
    if (index < 0) return
    const prev = sessions.value[index]!
    sessions.value[index] = { ...prev, todos }
  }

  function commitGoal(goal: HarnessGoalView | null | undefined, targetSessionId?: string): void {
    const sid = (targetSessionId ?? activeId.value).trim()
    if (!sid) return
    if (sid !== activeId.value) {
      updateSessionById(sid, (prev) => ({ ...prev, goal }))
      return
    }
    const index = sessions.value.findIndex((s) => s.id === activeId.value)
    if (index < 0) return
    const prev = sessions.value[index]!
    sessions.value[index] = { ...prev, goal }
  }

  /** 从指定轮次分叉出一个带给定 id 与初始消息的新会话并激活 */
  function forkSession(newId: string, messages: ChatMsg[], titleSuffix = ''): void {
    const now = Date.now()
    const baseTitle = titleFromMessages(messages)
    const session: ChatSession = {
      ...inheritedModel(),
      id: newId,
      title: baseTitle ? `${baseTitle}${titleSuffix}` : '',
      createdAt: now,
      updatedAt: now,
      messages: [...messages]
    }
    sessions.value = [session, ...sessions.value]
    activeId.value = session.id
    localStorage.setItem(activeSessionStorageKey(scope.value), session.id)
    persist()
  }

  /** 新建 Codex 风格 Automation 定时任务 */
  function createAutomation(input: {
    title?: string
    modelId?: string
    frequency: ChatAutomationFrequency
    timeOfDay?: string
    instructions: string
    projectScope?: string
    now?: number
  }): ChatAutomationItem | null {
    const instructions = input.instructions.trim()
    if (!instructions) return null
    const now = input.now ?? Date.now()
    const timeOfDay = normalizeTimeOfDay(input.timeOfDay, '09:00')
    const item: ChatAutomationItem = {
      id: `auto_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      title: (input.title ?? '').trim() || 'Untitled',
      modelId: (input.modelId ?? '').trim(),
      frequency: input.frequency,
      timeOfDay,
      instructions,
      projectScope: (input.projectScope ?? scope.value).trim(),
      workspaceScope: workspaceScope.value,
      enabled: true,
      createdAt: now,
      updatedAt: now,
      nextRunAt: computeNextAutomationRunAt(input.frequency, timeOfDay, now)
    }
    automations.value = [item, ...automations.value]
    writeChatAutomations(automations.value)
    return item
  }

  /** 删除指定 Automation 定时任务 */
  function removeAutomation(id: string): void {
    automations.value = automations.value.filter((a) => a.id !== id)
    writeChatAutomations(automations.value)
  }

  /** 启用 / 暂停指定 Automation 定时任务 */
  function toggleAutomationEnabled(id: string, now = Date.now()): void {
    automations.value = automations.value.map((a) => {
      if (a.id !== id) return a
      const nextEnabled = !a.enabled
      return {
        ...a,
        enabled: nextEnabled,
        updatedAt: now,
        nextRunAt: nextEnabled
          ? computeNextAutomationRunAt(a.frequency, a.timeOfDay, now)
          : a.nextRunAt
      }
    })
    writeChatAutomations(automations.value)
  }

  /** 标记某条 Automation 已触发执行并推进其下一次运行时间 */
  function markAutomationTriggered(id: string, now = Date.now()): ChatAutomationItem | null {
    let found: ChatAutomationItem | null = null
    automations.value = automations.value.map((a) => {
      if (a.id !== id) return a
      const updated: ChatAutomationItem = {
        ...a,
        lastRunAt: now,
        updatedAt: now,
        nextRunAt: computeNextAutomationRunAt(a.frequency, a.timeOfDay, now)
      }
      found = updated
      return updated
    })
    writeChatAutomations(automations.value)
    return found
  }

  /**
   * 对账清理所有非运行中会话里遗留的 `state: 'start'` 工具卡与未决定审批卡（覆盖当前作用域与跨工程作用域）。
   * 不修改 `updatedAt`，避免重启后打乱历史会话排序。
   * 返回当前激活会话是否发生变更，供调用方同步内存中的消息列表。
   */
  function reconcileStaleRunningSessions(
    activeRunningSessionIds: Iterable<string>,
    opts?: Pick<ReconcileStaleMessagesOptions, 'fallbackToolState' | 'activeToolKeys'>
  ): boolean {
    const runningIds = new Set<string>()
    for (const raw of activeRunningSessionIds) {
      const id = String(raw ?? '').trim()
      if (id) runningIds.add(id)
    }

    let activeChanged = false
    let currentScopeChanged = false
    function reconcile(session: ChatSession) {
      const res = reconcileStaleSessionMessages(session.messages, opts)
      const workflow = session.workflow
      if (workflow && (workflow.status === 'running' || workflow.status === 'pausing')) {
        return { ...session, messages: res.messages, workflow: stopWorkflow(workflow) }
      }
      return res.changed ? { ...session, messages: res.messages } : session
    }
    const nextCurrent = sessions.value.map((session) => {
      if (runningIds.has(session.id)) return session
      const next = reconcile(session)
      if (next === session) return session
      currentScopeChanged = true
      if (session.id === activeId.value) activeChanged = true
      return next
    })
    if (currentScopeChanged) {
      sessions.value = nextCurrent
      persist()
    }

    const otherScopes = new Set<string>()
    const rawScopes = [workspaceScope.value, ...projects.value.map((p) => p.scope), '']
    for (const item of rawScopes) {
      const norm = (item ?? '').trim()
      if (norm !== scope.value) otherScopes.add(norm)
    }
    let anyOtherChanged = false
    for (const candScope of otherScopes) {
      const list = readSessions(candScope)
      if (!list.length) continue
      let scopeChanged = false
      const nextList = list.map((session) => {
        if (runningIds.has(session.id)) return session
        const next = reconcile(session)
        if (next === session) return session
        scopeChanged = true
        return next
      })
      if (scopeChanged) {
        writeSessions(nextList, candScope)
        anyOtherChanged = true
      }
    }
    if (anyOtherChanged) {
      bumpTree()
    }

    return activeChanged
  }

  return {
    sessions,
    activeId,
    activeSession,
    scope,
    workspaceScope,
    projects,
    automations,
    activeProject,
    projectTree,
    workspaceSessions,
    allWorkspaceSessions,
    botSessions,
    setWorkspaceScope,
    loadWorkspaceHistory,
    load,
    persist,
    create,
    createWorkspaceSession,
    createSessionInProject,
    rotateActive,
    remove,
    removeProjectSession,
    togglePinProjectSession,
    activate,
    activateProjectSession,
    registerProject,
    addExternalProject,
    removeProject,
    toggleProjectCollapsed,
    setProjectCollapsed,
    renameProject,
    renameProjectSession,
    createAutomation,
    removeAutomation,
    toggleAutomationEnabled,
    markAutomationTriggered,
    commitMessages,
    commitContextUsed,
    commitTodos,
    commitGoal,
    getSessionById,
    getSessionScope,
    getSessionWorkspace,
    updateSessionById,
    reconcileStaleRunningSessions,
    forkSession
  }
}
