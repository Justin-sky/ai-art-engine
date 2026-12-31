<script setup lang="ts">
import {
  computed,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
  type Directive
} from 'vue'
import type { AssetInfo } from '@shared/domain'
import { editorPreferences } from '../editor/preferences'
import { useComposerDrafts, vComposerDraft } from '../features/chat/composerDrafts'
import { ComposerHistory } from '../features/chat/composerHistory'
import { suggestedDraft, type ComposerSuggestion } from '../features/chat/composerSuggestion'
import {
  isClaudeDrawing,
  validAgentPlan,
  type AgentPlan,
  type ExternalAgentId
} from '@shared/agents'
import {
  canvasAgentLabel,
  parseCanvasAgentMention,
  workflowSkillIds,
  type AgentMention
} from '@shared/canvasAgentMention'
import { agentMentionTarget, type AgentMentionTarget } from '../features/chat/agentMentionTarget'
import { agentRunOptions, needsPi, swarmCommand } from '../features/chat/agents'
import {
  acceptWorkflowPartial,
  canStartWorkflow,
  editWorkflowNode,
  reopenWorkflow,
  stopWorkflow,
  type AgentWorkflow,
  type WorkflowAction,
  type WorkflowPatch
} from '@shared/agentWorkflow'
import type {
  ApprovalRequestView,
  AskUserQuestion,
  ChatMode,
  HarnessCanvasEventView,
  HarnessEvent,
  HarnessGoalView,
  HarnessScheduleView,
  HarnessStatus,
  HarnessSubagentView,
  HarnessTodoItem,
  InstalledWorkflowRecordView,
  McpActivity,
  OneSentenceGameCardInfo,
  OpenHarnessFileResult,
  SessionSkill
} from '@shared/ipc'
import { allowsEmptyApiKey, modalityConfig, providerModelDisplayName } from '@shared/modelProvider'
import {
  contextForSelection,
  contextRatio,
  type ContextSelection
} from '../features/chat/contextUsage'
import { getPiThinkingLevels } from '@shared/piThinking'
import {
  type ChatModelChoice,
  type ChatRunModel,
  useSessionModels
} from '../features/chat/modelThinking'
import { validRsiExtension, type RsiBudget, type RsiConfig } from '@shared/rsi'
import {
  canAutoResume,
  executionMode,
  executionOptions,
  isApprovalDiff,
  isRsiApproval,
  pausedRsiBudget,
  type ExecutionMode,
  type RsiPage
} from '../features/chat/rsi'
import { applyChatToolEvent, updateLiveShells, type LiveShell } from '../features/chat/toolEvent'
import { detectChatSkillInstallOrSearchIntent } from '@shared/claudeSkill'
import {
  isAssistantReportingSandboxBlock,
  resolvePromptSandboxModeIntent,
  shouldAppendAlwaysAllowOption
} from '@shared/dshApproval'
import { useStudioI18n } from '../composables/useStudioI18n'
import { isSshWorkspace, sshFolderLabel, type SshDirectory } from '@shared/sshWorkspace'
import { useSshWorkspaces } from '../composables/useSshWorkspaces'
import SshWorkspaceDialog from './chat/SshWorkspaceDialog.vue'
import { useWorkspaceFullscreen } from '../composables/useWorkspaceFullscreen'
import { useChatColumns } from '../features/chat/chatColumns'
import { fileKey, type ChatPreviewFile } from '../features/chat/previewTabs'
import { gameEntryPath } from '../features/chat/gameWorkspace'
import { gameTask } from '@shared/gameStudio'
import { gameDevelopmentIntent, type GameBinding } from '@shared/gameAgent'
import {
  extractProjectFolderName,
  formatChatSessionRelativeAge,
  formatTimeOfDay24h,
  isUntitledDraftSession,
  normalizeTimeOfDay,
  reconcileStaleSessionMessages,
  resolveProjectChatScope,
  useChatHistory,
  type ChatAutomationFrequency,
  type ChatAutomationItem,
  type ChatMsg,
  type ChatProjectTreeGroup
} from '../composables/useChatHistory'
import { attachAnimatedImagePlayback } from '../features/media/animatedImagePlayback'
import { resolveAssetFileUrl, resolveAssetPreviewUrl } from '../features/media/assetUrlCache'
import { getChatAssetFingerprint } from '../features/media/chatAssetFingerprint'
import { copyTextToClipboard } from '../utils/copyText'
import { useProjectStore } from '../stores/project'
import { useWorkspaceStore } from '../stores/workspace'
import { useMcpActivitiesStore } from '../stores/mcpActivities'
import {
  canAcceptChatDropTransfer,
  classifyDroppedExternalMediaFile,
  inferChatMediaAssetType,
  isStudioAssetDragTransfer,
  resolveChatDropOutputDir,
  resolveDroppedChatAssetPaths
} from '../features/chat/chatAssetDrop'
import { buildActiveWorkspaceContext } from '../features/mcp/buildActiveWorkspaceContext'
import { activeAgentCanvas } from '../features/mcp/activeAgentCanvas'
import { openWorkflowCanvas } from '../features/chat/openWorkflowCanvas'
import { selectWorkflowCanvas } from '@shared/workflowCanvas'
import { abortPendingMcpTasks, settleSessionMcpTasks } from '../features/mcp/mcpTaskRunner'
import { botCommandHandler } from '../features/chat/botCommands'
import { promptConfirm } from '../composables/useStudioPrompt'
import { estimateTokenCount } from '@shared/textTokens'
import { isImageLikePath, renderChatMarkdown, renderInlineChatRefs } from '@shared/chatMarkdown'
import { chatFileTarget } from '@shared/chatFileReferences'
import { toChatReferencePath } from '@shared/chatReferencePaths'
import { fingerprintMap, selectChangedFiles } from '@shared/git'
import { insertRoundChanges } from '../features/chat/gitRound'
import {
  canMergeWorktree,
  createSessionWorktrees,
  editorWorktreePath
} from '../features/chat/sessionWorktrees'
import { worktreeLabels } from '../i18n/locales/sessionWorktree'
import {
  MAX_ROUND_OUTPUT_FILES,
  groupRoundOutputs,
  isDeliverableMediaPath,
  isHtmlMediaPath,
  normalizeOutputPathKey,
  selectRoundOutputs
} from '@shared/outputScan'
import {
  appendRunDelta,
  beginRun,
  chatRows,
  finishRun,
  recordProgress,
  setRunAnswer,
  visibleContinuation
} from '../features/chat/runActivity'
import { isBareContinuation } from '@shared/chatContinuation'
import { resolveChatNextActions, type ChatNextActionPill } from '@shared/chatNextActions'
import { isModelFilePath } from '@shared/import'
import { resolvePreviewMediaPath } from '@shared/media/thumbnailPath'
import { ensureModelPreviewUrl } from '../features/media/ensureModelPreviewUrl'
import { openGamePlaySandboxDialog } from '../features/media/gamePlaySandboxDialog'
import { readGraphRunText } from '../features/graph/readGraphRunText'
import { gameHtmlBrowserIssue } from '@shared/gamePlay'
import ChatAssetPreview from './ChatAssetPreview.vue'
import ChatColumnDivider from './ChatColumnDivider.vue'
import ChatPreviewPane from './ChatPreviewPane.vue'
import ChatChangesCard from './ChatChangesCard.vue'
import ChatWorktree from './ChatWorktree.vue'
import ChatOneSentenceGameCard from './ChatOneSentenceGameCard.vue'
import ChatAssetPicker from './ChatAssetPicker.vue'
import ChatCopyIcon from './ChatCopyIcon.vue'
import TrashIcon from './icons/TrashIcon.vue'
import ChatModelPicker from './ChatModelPicker.vue'
import ChatWorkflowCard from './ChatWorkflowCard.vue'
import LocalAgentHub from './LocalAgentHub.vue'
import BotMessageCenter from './BotMessageCenter.vue'
import WorkflowTemplates from './WorkflowTemplates.vue'
import { useWorkflowTemplates } from '../stores/workflowTemplates'
import { localAgentLabels } from '../i18n/locales/localAgents'
import { workflowCommand, workflowStartCommand } from '../features/chat/workflowCommand'
import { workflowLabels } from '../i18n/locales/chatWorkflowPane'
import ChatAgentBoard from './ChatAgentBoard.vue'
import ChatGoalBar from './ChatGoalBar.vue'
import ChatRsiDialog from './ChatRsiDialog.vue'
import ChatReviewDiff from './ChatReviewDiff.vue'
import ChatRunStatus from './ChatRunStatus.vue'
import ChatRunStage from './ChatRunStage.vue'
import { createChatCanvasEffects } from '../features/chat/canvasEffects'
import { setWishShrineFocusedSession } from '../features/graph/model/wishShrineBridge'
import SaveAssetDialog from './SaveAssetDialog.vue'

const CHAT_MODE_KEY = 'studio.chat.mode'
const CHAT_SANDBOX_RESTRICTED_KEY = 'studio.chat.sandboxRestricted'
const CHAT_PROJECT_SANDBOX_MAP_KEY = 'studio.chat.projectSandboxRestricted.v1'
const CHAT_COMPOSER_HEIGHT_KEY = 'studio.chat.composerHeight'
const CHAT_MODES: ChatMode[] = ['craft', 'ask', 'plan']
const COMPOSER_HEIGHT_MIN = 64
const COMPOSER_HEIGHT_MAX = 420
const COMPOSER_HEIGHT_DEFAULT = 64

function readComposerHeight(): number {
  try {
    const n = Number(localStorage.getItem(CHAT_COMPOSER_HEIGHT_KEY))
    if (Number.isFinite(n)) {
      return Math.min(COMPOSER_HEIGHT_MAX, Math.max(COMPOSER_HEIGHT_MIN, Math.round(n)))
    }
  } catch {
    /* ignore */
  }
  return COMPOSER_HEIGHT_DEFAULT
}

/** 输入框可拖高度（向上拖变高），记住用户偏好 */
const composerHeight = ref(readComposerHeight())
let composerResizeStartY = 0
let composerResizeStartH = COMPOSER_HEIGHT_DEFAULT

function onComposerResizePointerDown(event: PointerEvent): void {
  if (event.button !== 0) return
  event.preventDefault()
  const handle = event.currentTarget
  if (!(handle instanceof HTMLElement)) return
  handle.setPointerCapture(event.pointerId)
  composerResizeStartY = event.clientY
  composerResizeStartH = composerHeight.value
  handle.classList.add('dragging')
}

function onComposerResizePointerMove(event: PointerEvent): void {
  const handle = event.currentTarget
  if (!(handle instanceof HTMLElement) || !handle.hasPointerCapture(event.pointerId)) return
  // 向上拖 → clientY 变小 → 高度增加
  const next = composerResizeStartH + (composerResizeStartY - event.clientY)
  composerHeight.value = Math.min(
    COMPOSER_HEIGHT_MAX,
    Math.max(COMPOSER_HEIGHT_MIN, Math.round(next))
  )
}

function onComposerResizePointerUp(event: PointerEvent): void {
  const handle = event.currentTarget
  if (!(handle instanceof HTMLElement)) return
  if (handle.hasPointerCapture(event.pointerId)) {
    handle.releasePointerCapture(event.pointerId)
  }
  handle.classList.remove('dragging')
  try {
    localStorage.setItem(CHAT_COMPOSER_HEIGHT_KEY, String(composerHeight.value))
  } catch {
    /* ignore */
  }
}

const { t, locale } = useStudioI18n()
const { labels: sshText, directories: sshDirectories, refresh: refreshSsh } = useSshWorkspaces()
const sshDialog = ref(false)
const addFolderMenu = ref<HTMLElement>()
function toggleAddFolderMenu(event: MouseEvent) {
  const menu = addFolderMenu.value
  if (!menu) return
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  menu.style.left = Math.max(8, Math.min(rect.right - 212, window.innerWidth - 236)) + 'px'
  menu.style.top = Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 98)) + 'px'
  menu.togglePopover()
}
function projectPath(root: string) {
  if (!isSshWorkspace(root)) return root
  return sshDirectories.value.get(root)?.path ?? ''
}
function remoteName(group: ChatProjectTreeGroup) {
  if (group.customName) return group.name
  return projectPath(group.rootPath).split('/').at(-1) || group.name
}
function remoteAccess(root: string) {
  const dir = sshDirectories.value.get(root)
  if (!dir) return sshText.value.unavailableShort
  return dir.writable ? sshText.value.writable : sshText.value.readonly
}
function projectHint(root: string) {
  if (!isSshWorkspace(root)) return root
  const dir = sshDirectories.value.get(root)
  return dir ? ['SSH', dir.alias, remoteAccess(root), dir.path].join(' · ') : sshText.value.missing
}
const isEnChat = computed(() => /^en/i.test(locale.value))
const trees = createSessionWorktrees((input) => window.studio.sessionWorktree(input))
const treeLabels = computed(() => worktreeLabels(locale.value))

/** 历史会话与 Codex 风格多项目树：多项目/多会话持久化 + 顶栏 Projects 树与工具栏切换 */
const {
  sessions,
  activeId,
  activeSession,
  scope: activeChatScope,
  automations: chatAutomations,
  activeProject: activeChatProject,
  projectTree: chatProjectTree,
  workspaceSessions,
  botSessions,
  setWorkspaceScope,
  loadWorkspaceHistory,
  load: loadHistory,
  persist: persistHistory,
  createWorkspaceSession,
  createSessionInProject,
  rotateActive: rotateActiveSession,
  remove: removeSession,
  removeProjectSession,
  togglePinProjectSession,
  activate: activateSession,
  activateProjectSession,
  addExternalProject: addExternalChatProject,
  removeProject: removeChatProject,
  toggleProjectCollapsed,
  setProjectCollapsed,
  renameProject: renameChatProject,
  createAutomation: createChatAutomation,
  removeAutomation: removeChatAutomation,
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
} = useChatHistory()

/** Codex 风格 Automations 定时任务面板状态与表单草稿 */
const automationsViewOpen = ref(false)
const botMessagesOpen = ref(false)
const automationTitleInputRef = ref<HTMLInputElement | null>(null)
const automationDraft = reactive<{
  title: string
  modelId: string
  frequency: ChatAutomationFrequency
  timeOfDay: string
  instructions: string
}>({
  title: '',
  modelId: '',
  frequency: 'every_day',
  timeOfDay: '09:00',
  instructions: ''
})

const automationTimeDropdownOpen = ref(false)
const automationTimeComboRef = ref<HTMLElement | null>(null)
const automationTimeListRef = ref<HTMLElement | null>(null)

const automationTimeOptions = [
  ...Array.from({ length: 48 }, (_, idx) => {
    const h = String(Math.floor(idx / 2)).padStart(2, '0')
    const m = idx % 2 === 0 ? '00' : '30'
    const value = `${h}:${m}`
    return {
      value,
      label: value
    }
  }),
  { value: '23:59', label: '23:59' }
]

const localTimezoneLabel = computed(() => {
  const offsetMin = -new Date().getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const absMin = Math.abs(offsetMin)
  const hours = Math.floor(absMin / 60)
  const mins = absMin % 60
  return mins > 0 ? `GMT${sign}${hours}:${String(mins).padStart(2, '0')}` : `GMT${sign}${hours}`
})

let automationTimer: number | null = null

/** 中间始终显示对话，文件预览和工程目录共用右侧栏。 */
const { isChatExpanded, showWorkspace } = useWorkspaceFullscreen()
const previewPane = ref<InstanceType<typeof ChatPreviewPane>>()
const projectsFilterOpen = ref(false)
const projectsFilterQuery = ref('')
const conversationsSectionOpen = ref(true)

const filteredSidebarSessions = computed(() => {
  const q = projectsFilterQuery.value.trim().toLowerCase()
  if (!q) return workspaceSessions.value
  return workspaceSessions.value.filter((s) =>
    (s.title || t('studio.chat.untitledConversation')).toLowerCase().includes(q)
  )
})

const filteredChatProjectTree = computed(() => {
  const q = projectsFilterQuery.value.trim().toLowerCase()
  if (!q) return chatProjectTree.value
  return chatProjectTree.value
    .map((group) => {
      const nameHit =
        group.name.toLowerCase().includes(q) ||
        projectHint(group.rootPath).toLowerCase().includes(q)
      if (nameHit) return group
      const matchedSessions = group.sessions.filter((s) =>
        (s.title || t('studio.chat.untitledConversation')).toLowerCase().includes(q)
      )
      return matchedSessions.length > 0 ? { ...group, sessions: matchedSessions } : null
    })
    .filter((g): g is NonNullable<typeof g> => g !== null)
})

/** 当前会话的 Todo 进度看板（由 dsh todo_write 工具实时推送） */
const sessionTodos = ref<HarnessTodoItem[]>([])
const todoBoardOpen = ref(false)
const todoDoneCount = computed(
  () => sessionTodos.value.filter((item) => item.status === 'completed').length
)

/** 当前会话的自主目标状态（由 dsh goal 工具或 /goal 指令实时推送） */
const sessionGoal = ref<HarnessGoalView | null>(null)
const execution = computed(() => executionMode(activeSession.value))
const rsiPage = ref<RsiPage | null>(null)
watch([activeId, activeChatScope], () => {
  composing.value = false
  mentionOpen.value = false
  skillsOpen.value = false
  closeSlashMenu()
  closeRsi()
})
function closeRsi(): void {
  rsiPage.value = null
}

function setExecution(choice: ExecutionMode, config?: RsiConfig): void {
  if (running.value || mode.value !== 'craft' || !activeId.value) return
  if (choice === 'rsi' && !config) {
    rsiPage.value = 'settings'
    return
  }
  rsiPage.value = null
  const changed = execution.value !== choice
  if (choice !== 'normal') getSessionRuntime(activeId.value).swarm = false
  updateSessionById(activeId.value, (session) => {
    session.persistentMode = choice !== 'normal'
    if (choice === 'rsi') session.rsi = config
    else delete session.rsi
  })
  if (changed && sessionGoal.value?.persistent && sessionGoal.value.phase === 'active') {
    void onControlGoal('pause')
  }
}
const goalDismissed = ref(false)

/** 当前会话的定时提醒列表（由 dsh schedule 插件实时推送） */
const sessionSchedules = ref<HarnessScheduleView[]>([])
const scheduleMenuOpen = ref(false)
const scheduleDropdownRef = ref<HTMLElement | null>(null)
const activeSchedules = computed(() =>
  sessionSchedules.value.filter((item) => item.status === 'active')
)
const totalActiveAutomationsCount = computed(
  () => chatAutomations.value.filter((a) => a.enabled).length + activeSchedules.value.length
)

const exportBusy = ref(false)

/** Stage 2：画布异步事件触发器最新通知（工作流完成或节点报错时提示审片/诊断） */
const latestCanvasEvent = ref<HarnessCanvasEventView | null>(null)

/** 许愿式编程浮窗：本轮结束状态与最近一条用户指令文本 */
const lastRoundOutcome = ref<'idle' | 'success' | 'error'>('idle')
const latestUserPromptText = computed(() => {
  for (let i = messages.value.length - 1; i >= 0; i--) {
    const m = messages.value[i]
    if (m?.kind === 'user') return m.text
  }
  return ''
})

/** @ 资产引用弹窗与已引用资产（工程内相对路径） */
const mentionOpen = ref(false)
let mentionTrigger: Range | undefined

const composerHistory = new ComposerHistory()
const { composer, draft, referenced, clearDraft, discardDraft } = useComposerDrafts(
  activeChatScope,
  activeId
)
const project = useProjectStore()
const workspaceStore = useWorkspaceStore()
const mcpActivities = useMcpActivitiesStore()

/** 当前仍在主进程活跃执行中的 MCP 活动卡片 key，避免误收敛独立长耗时生成卡 */
function getActiveMcpToolKeys(): ReadonlySet<string> {
  const keys = new Set<string>()
  for (const act of mcpActivities.activities) {
    if (act.status === 'running' && act.id) {
      keys.add(`mcp:${act.id}`)
    }
  }
  return keys
}

/** 收敛当前打开会话消息列表中残余的「执行中」工具卡与未决定审批卡 */
function settleActiveMessages(
  fromIndex = 0,
  fallbackToolState: 'done' | 'error' = 'error'
): boolean {
  const res = reconcileStaleSessionMessages(messages.value, {
    fromIndex,
    fallbackToolState,
    activeToolKeys: getActiveMcpToolKeys()
  })
  if (!res.changed) return false
  messages.value = res.messages
  commitMessages([...messages.value])
  scheduleHistoryPersist()
  return true
}
const assetDragOver = ref(false)
let historyTimer: number | null = null

function hasUnansweredPromptOrApproval(list: ReadonlyArray<ChatMsg>): boolean {
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]
    if (!m) continue
    if (m.kind === 'user' && !m.steered) break
    if (m.kind === 'prompt' && !m.expired && (m.answered === null || m.answered === undefined))
      return true
    if (m.kind === 'approval' && !m.expired && (m.decision === null || m.decision === undefined)) {
      return true
    }
    if (m.kind === 'sandbox-blocked' && (m.decision === null || m.decision === undefined)) {
      return true
    }
  }
  return false
}

/** 切走会话前把当前会话消息与瞬态运行上下文快照归档 */
function saveCurrentActiveSessionState(): void {
  const prevId = activeId.value
  if (prevId) {
    const rt = getSessionRuntime(prevId)
    const list = listRef.value
    rt.readingPosition = rt.running && list && !isNearChatBottom(list) ? list.scrollTop : undefined
    rt.preparingTask = preparingTask
    rt.sessionStart = sessionStart
    rt.roundStartAt = roundStartAt
    rt.schedules = [...sessionSchedules.value]
    rt.latestCanvasEvent = latestCanvasEvent.value
    rt.lastRoundOutcome = lastRoundOutcome.value
    rt.justFinished = false
    rt.waitingInput = hasUnansweredPromptOrApproval(messages.value)
  }
  commitMessages([...messages.value])
  commitTodos([...sessionTodos.value])
  commitGoal(sessionGoal.value)
}

/** 从当前激活会话恢复消息、上下文用量与该会话专属的并行运行态 */
function loadActiveMessages(): void {
  messages.value = activeSession.value?.messages ? [...activeSession.value.messages] : []
  sessionTodos.value = activeSession.value?.todos ? [...activeSession.value.todos] : []
  sessionGoal.value = activeSession.value?.goal ?? null
  goalDismissed.value = false
  const rt = getSessionRuntime(activeId.value)
  if (
    Array.isArray(status.value?.runningSessionIds) &&
    !rt.running &&
    !rt.preparingTask &&
    !isSessionRunningInMain(activeId.value)
  ) {
    const res = reconcileStaleSessionMessages(messages.value, {
      fallbackToolState: 'error',
      activeToolKeys: getActiveMcpToolKeys()
    })
    if (res.changed) {
      messages.value = res.messages
      commitMessages([...messages.value])
      scheduleHistoryPersist()
    }
  }
  if (rt.unreadDone) {
    rt.unreadDone = false
    rt.justFinished = true
  }
  rt.waitingInput = hasUnansweredPromptOrApproval(messages.value)
  preparingTask = rt.preparingTask
  sessionStart = rt.sessionStart
  roundStartAt = rt.roundStartAt
  sessionSchedules.value = [...rt.schedules]
  latestCanvasEvent.value = rt.latestCanvasEvent
  lastRoundOutcome.value = rt.lastRoundOutcome
}

/** 切换会话：先保存当前会话状态（后台运行中的会话继续在独立 worker 中并行执行），再加载目标会话 */
function onSessionChange(id: string): void {
  if (!id) return
  if (id === activeId.value) return closePreviewOverlay()
  saveCurrentActiveSessionState()
  persistHistory()
  activateSession(id)
  loadActiveMessages()
  // 切换可能打断输入法组合（compositionend 丢失时 composing 残留，导致 Enter 无法发送），复位之
  composing.value = false
  restoreChatPosition()
}

/** 在当前工作空间自身（Conversations 区）新建会话，不归入任何外部子工程下 */
function onNewWorkspaceSession(): void {
  automationsViewOpen.value = false
  saveCurrentActiveSessionState()
  persistHistory()
  createWorkspaceSession()
  loadActiveMessages()
  composing.value = false
  conversationsSectionOpen.value = true
  scrollToBottom()
  void nextTick(() => inputRef.value?.focus())
}

/** Codex 风格：添加本地项目文件夹（如 clientdev_2021 / ai-art-engine）到 Projects 树并绑定为 AI 分析工作区 */
function openChatFolder(root: string, name?: string) {
  saveCurrentActiveSessionState()
  persistHistory()
  const entry = addExternalChatProject(root, name)
  if (!entry) return
  automationsViewOpen.value = false
  projectsFilterQuery.value = ''
  setProjectCollapsed(entry.scope, false)
  loadActiveMessages()
  composing.value = false
  scrollToBottom()
  pushStatus(t('studio.chat.projectAddedStatus', { name: entry.name }), 'waiting')
  void nextTick(() => inputRef.value?.focus())
}
function onBindSshDirectory(dir: SshDirectory) {
  sshDialog.value = false
  openChatFolder(dir.workspace, sshFolderLabel(dir))
}
async function onAddChatProjectFolder(remote = false): Promise<void> {
  addFolderMenu.value?.hidePopover()
  if (remote) {
    sshDialog.value = true
    return
  }
  try {
    const dir = await window.studio?.selectDirectory?.()
    if (dir?.trim()) openChatFolder(dir.trim())
  } catch {
    // Native dialog cancelled.
  }
}

/** Codex 风格：切换任意项目文件夹下的指定会话（后台运行的其它会话不受影响，保持并行执行） */
function onSelectProjectSession(targetScope: string, sessionId: string): void {
  automationsViewOpen.value = false
  const scopeChanged = targetScope.trim() !== activeChatScope.value
  if (!scopeChanged && sessionId === activeId.value) return closePreviewOverlay()
  saveCurrentActiveSessionState()
  persistHistory()
  activateProjectSession(targetScope, sessionId)
  loadActiveMessages()
  composing.value = false
  restoreChatPosition()
  if (scopeChanged && activeChatProject.value) {
    pushStatus(
      t('studio.chat.projectSwitchedStatus', { name: activeChatProject.value.name }),
      'waiting'
    )
  }
}

/** 工程树：双击行内重命名状态与右键上下文菜单状态 */
const renamingProjectScope = ref<string | null>(null)
const renamingProjectDraft = ref('')
const projectRenameInputRef = ref<HTMLInputElement[] | HTMLInputElement | null>(null)
const preClickCollapsedMap = new Map<string, boolean>()
let renameCanceling = false

const projectCtxMenu = ref<{
  x: number
  y: number
  group: ChatProjectTreeGroup
} | null>(null)
const projectCtxMenuRef = ref<HTMLElement | null>(null)

function closeProjectCtxMenu(): void {
  projectCtxMenu.value = null
}

function onDocumentContextMenu(e: MouseEvent): void {
  if (!projectCtxMenu.value) return
  if (projectCtxMenuRef.value && projectCtxMenuRef.value.contains(e.target as Node)) return
  projectCtxMenu.value = null
}

function onProjectFolderBtnClick(event: MouseEvent, group: ChatProjectTreeGroup): void {
  if (renamingProjectScope.value === group.scope) return
  if (event.detail > 1) return
  preClickCollapsedMap.set(group.scope, Boolean(group.collapsed))
  toggleProjectCollapsed(group.scope)
}

function focusProjectRenameInput(): void {
  void nextTick(() => {
    const raw = projectRenameInputRef.value
    const el = Array.isArray(raw) ? raw[0] : raw
    if (el instanceof HTMLInputElement) {
      el.focus()
      el.select()
    }
  })
}

function startRenameChatProject(group: ChatProjectTreeGroup, restoreBeforeClick = false): void {
  projectCtxMenu.value = null
  if (restoreBeforeClick && preClickCollapsedMap.has(group.scope)) {
    setProjectCollapsed(group.scope, Boolean(preClickCollapsedMap.get(group.scope)))
  }
  renameCanceling = false
  renamingProjectScope.value = group.scope
  renamingProjectDraft.value = group.name
  focusProjectRenameInput()
}

function cancelRenameChatProject(): void {
  renameCanceling = true
  renamingProjectScope.value = null
  renamingProjectDraft.value = ''
}

function commitRenameChatProject(): void {
  if (renameCanceling) {
    renameCanceling = false
    return
  }
  const targetScope = renamingProjectScope.value
  if (!targetScope) return
  const nextName = renamingProjectDraft.value.trim()
  renamingProjectScope.value = null
  renamingProjectDraft.value = ''
  if (!nextName) return
  const existing = chatProjectTree.value.find((g) => g.scope === targetScope)
  if (existing && existing.name === nextName) return
  const ok = renameChatProject(targetScope, nextName)
  if (ok) {
    pushStatus(t('studio.chat.renamedProjectStatus', { name: nextName }), 'waiting')
  }
}

function onProjectContextMenu(event: MouseEvent, group: ChatProjectTreeGroup): void {
  const menuWidth = 224
  const menuHeight = group.scope !== currentProjectChatScope.value ? 344 : 306
  const x = Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8))
  const y = Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8))
  projectCtxMenu.value = { x, y, group }
}

async function onOpenChatProjectInFolder(rootPath: string): Promise<void> {
  projectCtxMenu.value = null
  const cleaned = String(rootPath ?? '').trim()
  if (!cleaned || typeof window.studio?.openHarnessFile !== 'function') return
  const res = await window.studio
    .openHarnessFile({
      path: cleaned,
      workspace: cleaned,
      extraWorkspaces: [cleaned],
      mode: 'open'
    })
    .catch((err): OpenHarnessFileResult => ({
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }))
  if (!res?.ok && res?.error) {
    pushStatus(res.error, 'error')
  }
}

async function onCopyProjectName(name: string): Promise<void> {
  projectCtxMenu.value = null
  const cleaned = String(name ?? '').trim()
  if (!cleaned) return
  const ok = await copyTextToClipboard(cleaned)
  if (ok) {
    pushStatus(t('studio.chat.copiedProjectName', { name: cleaned }), 'waiting')
  }
}

async function onCopyProjectPath(rootPath: string): Promise<void> {
  projectCtxMenu.value = null
  const cleaned = String(rootPath ?? '').trim()
  if (!cleaned) return
  const path = projectPath(cleaned)
  if (!path) return pushStatus(sshText.value.missing, 'warn')
  const ok = await copyTextToClipboard(path)
  if (ok) {
    pushStatus(t('studio.chat.copiedProjectPath'), 'waiting')
  }
}

function onFilterByChatProject(name: string): void {
  projectCtxMenu.value = null
  projectsFilterOpen.value = true
  projectsFilterQuery.value = name
}

function onToggleProjectCollapsedFromMenu(targetScope: string): void {
  projectCtxMenu.value = null
  toggleProjectCollapsed(targetScope)
}

/** Codex 风格：在指定项目文件夹下新建对话并切换过去（支持与其它运行中会话并行） */
async function onNewSessionInProject(targetScope: string): Promise<void> {
  projectCtxMenu.value = null
  automationsViewOpen.value = false
  skillsOpen.value = false
  setProjectCollapsed(targetScope, false)
  saveCurrentActiveSessionState()
  persistHistory()
  createSessionInProject(targetScope)
  loadActiveMessages()
  composing.value = false
  scrollToBottom()
  void nextTick(() => inputRef.value?.focus())
}

/** Codex 风格：一键发起对指定项目架构与代码的 AI 深度分析（支持多工程并行运行） */
async function onAnalyzeChatProject(
  targetScope: string,
  projectName: string,
  rootPath?: string
): Promise<void> {
  projectCtxMenu.value = null
  automationsViewOpen.value = false
  skillsOpen.value = false
  setProjectCollapsed(targetScope, false)

  const initialGroup = chatProjectTree.value.find((g) => g.scope === targetScope.trim())
  const resolvedName = initialGroup?.name || projectName
  const resolvedRoot = projectPath((rootPath ?? initialGroup?.rootPath ?? '').trim())
  const promptBase = t('studio.chat.analyzeProjectPrompt', { name: resolvedName })
  const promptText = resolvedRoot ? `${promptBase}\n(${resolvedRoot})` : promptBase

  saveCurrentActiveSessionState()
  persistHistory()

  const group = chatProjectTree.value.find((g) => g.scope === targetScope.trim())
  const activeInGroup = group?.sessions.find((s) => s.id === group.activeSessionId)
  const emptySession =
    activeInGroup && activeInGroup.messages.length === 0 && !isSessionBusy(activeInGroup.id)
      ? activeInGroup
      : group?.sessions.find((s) => s.messages.length === 0 && !isSessionBusy(s.id))
  if (emptySession) {
    activateProjectSession(targetScope, emptySession.id)
  } else {
    createSessionInProject(targetScope)
  }
  loadActiveMessages()
  composing.value = false
  scrollToBottom()
  await runTask(promptText)
}

/** The history entry is how the user returns to the isolated directory. */
async function unmergedWarning(sessionId: string): Promise<string> {
  const workspace = getSessionWorkspace(sessionId)
  if (!workspace || isSshWorkspace(workspace)) return ''
  const tree = await trees.request({ action: 'preview', workspace, sessionId })
  if (tree.status === 'error') return treeLabels.value.unchecked
  if (!tree.files.length && !tree.conflicts.length) return ''
  return treeLabels.value.unmerged + '\n' + tree.workspace
}

async function deleteSessionMessage(id: string): Promise<string> {
  const warning = await unmergedWarning(id)
  return [t('studio.chat.deleteConfirm'), warning].filter(Boolean).join('\n\n')
}

function hasUnsavedTreeFiles(id: string): boolean {
  const root = trees.state(id, getSessionWorkspace(id))?.workspace
  return (
    !!root &&
    Object.values(workspaceStore.workspaceFilesById).some(
      (file) => file.dirty && file.worktreeRoot === root
    )
  )
}

function blockTreeRemoval(id: string): boolean {
  if (!hasUnsavedTreeFiles(id)) return false
  pushStatus(treeLabels.value.unsaved, 'warn')
  return true
}

/** Codex 风格：删除指定项目下的某条会话（仅禁止删除当前正在运行的那条会话，不影响删除其它空闲会话） */
async function onDeleteProjectSession(targetScope: string, sessionId: string): Promise<void> {
  if (isSessionBusy(sessionId)) {
    pushStatus(t('studio.chat.sessionBusyDeleteHint'), 'warn')
    return
  }
  const wasOpen = sessionOpen.value
  const ok = await promptConfirm({
    title: t('studio.chat.deleteSession'),
    message: await deleteSessionMessage(sessionId),
    confirmLabel: t('common.delete')
  })
  sessionOpen.value = wasOpen
  if (!ok || isSessionBusy(sessionId) || blockTreeRemoval(sessionId)) return
  const wasActive = targetScope.trim() === activeChatScope.value && sessionId === activeId.value
  removeProjectSession(targetScope, sessionId)
  discardDraft(targetScope, sessionId)
  delete sessionRuntimes[sessionId]
  window.studio?.deleteHarnessSession?.(sessionId).catch(() => undefined)
  if (wasActive) {
    loadActiveMessages()
    composing.value = false
    scrollToBottom()
  }
  void nextTick(() => inputRef.value?.focus())
}

/** Codex 风格：从 Projects 树中移除某个外部项目文件夹（不删除磁盘文件） */
function onRemoveChatProjectFolder(targetScope: string): void {
  projectCtxMenu.value = null
  const group = chatProjectTree.value.find((g) => g.scope === targetScope.trim())
  if (group?.sessions.some((s) => isSessionBusy(s.id))) {
    pushStatus(t('studio.chat.sessionBusyDeleteHint'), 'warn')
    return
  }
  const wasActiveScope = targetScope.trim() === activeChatScope.value
  if (wasActiveScope) {
    saveCurrentActiveSessionState()
    persistHistory()
  }
  removeChatProject(targetScope, currentProjectChatScope.value)
  if (wasActiveScope) {
    loadActiveMessages()
    composing.value = false
    scrollToBottom()
  }
}

/**
 * `/clear`：清空当前对话上下文并换新 session id（不保留旧消息进历史列表位）。
 * 仅中止并清理当前激活会话，不影响后台并行运行的其它会话。
 */
async function onClearCommand(): Promise<void> {
  const clearingSessionId = activeId.value
  const rt = getSessionRuntime(clearingSessionId)
  if (rt.draining || blockTreeRemoval(clearingSessionId)) return
  // Do not dispatch queued turns while the user reviews a pending worktree.
  rt.draining = true
  try {
    if (running.value || rt.preparingTask) await abortCurrentRun()
    if (activeId.value !== clearingSessionId) return
    const warning = await unmergedWarning(clearingSessionId)
    if (activeId.value !== clearingSessionId) return
    if (warning && !(await promptConfirm({ title: treeLabels.value.title, message: warning })))
      return
    if (
      activeId.value !== clearingSessionId ||
      isSessionBusy(clearingSessionId) ||
      blockTreeRemoval(clearingSessionId)
    )
      return
    discardDraft(activeChatScope.value, clearingSessionId)
    rt.stageTitle = undefined
    // 换 session 后队列里的消息已无归属，一并清掉
    clearSendQueue()
    const oldId = rotateActiveSession()
    if (oldId) {
      delete sessionRuntimes[oldId]
      if (typeof window.studio?.deleteHarnessSession === 'function') {
        window.studio.deleteHarnessSession(oldId).catch(() => undefined)
      }
    }
    loadActiveMessages()
    pushStatus(t('studio.chat.cleared'), 'warn')
    commitMessages([...messages.value])
    persistHistory()
    composing.value = false
    scrollToBottom()
    void nextTick(() => inputRef.value?.focus())
  } finally {
    rt.draining = false
    if (rt.sendQueue.length && sessionRuntimes[clearingSessionId] === rt)
      void drainSessionQueue(clearingSessionId)
  }
}

/** 本地斜杠指令（整行匹配，不发给模型） */
function isLocalSlashCommand(text: string): 'clear' | 'model' | 'skills' | null {
  const raw = text.trim().toLowerCase()
  if (raw === '/clear') return 'clear'
  if (raw === '/model') return 'model'
  if (raw === '/skills') return 'skills'
  return null
}

/** 对话面板支持的斜杠指令（输入 `/` 时弹出） */
type SlashCommandDef = {
  id: 'clear' | 'model' | 'skills' | 'swarm' | 'workflow'
  name: string
  /** i18n 描述键（相对 studio.chat） */
  descKey:
    | 'slashClearDesc'
    | 'slashModelDesc'
    | 'slashSkillsDesc'
    | 'slashSwarmDesc'
    | 'slashAgentWorkflowDesc'
}

type SlashSkillItem = {
  id: `skill:${string}`
  name: string
  skillName: string
  descText: string
  argumentHint?: string
  skillContext?: 'inline' | 'fork'
}

type SlashMenuItem = SlashCommandDef | SlashSkillItem

const SLASH_COMMANDS: readonly SlashCommandDef[] = [
  { id: 'clear', name: '/clear', descKey: 'slashClearDesc' },
  { id: 'model', name: '/model', descKey: 'slashModelDesc' },
  { id: 'skills', name: '/skills', descKey: 'slashSkillsDesc' },
  { id: 'workflow', name: '/workflow', descKey: 'slashAgentWorkflowDesc' },
  { id: 'swarm', name: '/swarm', descKey: 'slashSwarmDesc' }
]

const slashOpen = ref(false)
const slashIndex = ref(0)
const slashFilter = ref('')
const slashSkillsOnly = ref(false)

const slashItems = computed<SlashMenuItem[]>(() => {
  const q = slashFilter.value.trim().toLowerCase()
  const builtins = !q
    ? [...SLASH_COMMANDS]
    : SLASH_COMMANDS.filter(
        (c) => c.name.toLowerCase().includes(q) || (c.id === 'swarm' && q === 'swam')
      )
  const skillItems: SlashSkillItem[] = sessionSkills.value
    .filter((s) => s.userInvocable !== false && (!slashSkillsOnly.value || s.kind !== 'builtin'))
    .filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        (s.titleZh?.toLowerCase().includes(q) ?? false) ||
        s.description.toLowerCase().includes(q)
    )
    .map((s) => ({
      id: `skill:${s.name}` as const,
      name: `/${s.name}`,
      skillName: s.name,
      descText: s.titleZh ? `${s.titleZh} · ${s.description}` : s.description,
      ...(s.argumentHint ? { argumentHint: s.argumentHint } : {}),
      ...(s.context ? { skillContext: s.context } : {})
    }))
  return slashSkillsOnly.value ? skillItems : [...builtins, ...skillItems]
})

function closeSlashMenu(): void {
  slashOpen.value = false
  slashFilter.value = ''
  slashIndex.value = 0
}

/** After @Codex only offer skills, never local commands such as /clear. */
function matchSlashInput(before: string) {
  const mention = parseCanvasAgentMention(before)
  const skillsOnly = mention?.id === 'codex'
  if (skillsOnly && /\s$/.test(before)) return null
  const m = skillsOnly
    ? /^\/([a-zA-Z0-9._-]*)$/.exec(mention.task)
    : /(?:^|\n)\/([a-zA-Z0-9._-]*)$/.exec(before)
  if (!m) return null
  return { filter: m[1] ?? '', skillsOnly }
}

function updateSlashMenuFromCursor(): void {
  if (composing.value || mentionOpen.value) {
    closeSlashMenu()
    return
  }
  const hit = matchSlashInput(textBeforeCursor())
  if (!hit) {
    closeSlashMenu()
    return
  }
  slashFilter.value = hit.filter
  slashSkillsOnly.value = hit.skillsOnly
  if (!slashOpen.value) {
    slashOpen.value = true
    slashIndex.value = 0
    void refreshSessionSkills()
  } else if (slashIndex.value >= slashItems.value.length) {
    slashIndex.value = Math.max(0, slashItems.value.length - 1)
  }
}

/** Only replace the slash token, keeping surrounding rich-text references intact. */
function replaceSlashToken(replacement: string): void {
  const el = inputRef.value
  if (!el) return
  el.focus()
  const before = textBeforeCursor()
  const sel = window.getSelection()
  const m = before.match(/\/[a-zA-Z0-9._-]*$/)
  if (sel && sel.rangeCount > 0 && m) {
    const r = sel.getRangeAt(0)
    if (r.endOffset >= m[0].length) {
      const cut = r.cloneRange()
      cut.setStart(r.endContainer, r.endOffset - m[0].length)
      cut.deleteContents()
    }
  }
  if (replacement) insertPlainText(replacement)
  else syncDraftFromEditor()
}

async function applySlashCommand(cmd: SlashMenuItem): Promise<void> {
  closeSlashMenu()
  if ('skillName' in cmd) {
    replaceSlashToken(`/${cmd.skillName} `)
    return
  }
  if (cmd.id === 'workflow') {
    replaceSlashToken('/workflow ')
    return
  }
  if (cmd.id === 'swarm') {
    if (setSwarm(true)) replaceSlashToken('')
    return
  }
  resetEditor()
  if (cmd.id === 'clear') {
    await onClearCommand()
    return
  }
  if (cmd.id === 'model') {
    await onModelCommand()
    return
  }
  if (cmd.id === 'skills') {
    await onSkillsCommand()
  }
}

/** 侧栏和 `/skills` 共用已安装技能与工作流列表。 */
async function onSkillsCommand(): Promise<void> {
  await Promise.all([refreshInstalledWorkflows(), refreshSessionSkills()])
  if (!installedWorkflows.value.length && !standaloneSessionSkills.value.length) {
    // 静默打开一个空面板会让人以为功能坏了，明确说清去哪儿装
    pushStatus(t('studio.chat.workflowsEmpty'), 'error')
    return
  }
  modeOpen.value = false
  sessionOpen.value = false
  modelOpen.value = false
  skillsOpen.value = true
  await nextTick()
  skillsDropdownRef.value?.focus({ preventScroll: true })
}

/** `/model`：打开底部模型下拉列表 */
async function onModelCommand(): Promise<void> {
  await loadModels()
  if (!modelOptions.value.length) {
    pushStatus(t('studio.chat.noModel'), 'error')
    return
  }
  modeOpen.value = false
  sessionOpen.value = false
  skillsOpen.value = false
  modelOpen.value = true
  void nextTick(() => {
    const trigger = modelDropdownRef.value?.querySelector('button.model-trigger')
    if (trigger instanceof HTMLElement) trigger.focus()
  })
}

function onSlashNav(delta: number): void {
  if (!slashOpen.value || !slashItems.value.length) return
  const n = slashItems.value.length
  slashIndex.value = (slashIndex.value + delta + n) % n
}

function onComposerArrowKey(event: KeyboardEvent, delta: -1 | 1): void {
  if (event.defaultPrevented || event.isComposing || composing.value || event.keyCode === 229)
    return
  if (slashOpen.value) {
    event.preventDefault()
    onSlashNav(delta)
    return
  }
  const editor = inputRef.value
  if (mentionOpen.value || !editor) return
  if (composerHistory.move(editor, composer.value, messages.value, delta)) event.preventDefault()
}

function onComposerEnter(): void {
  if (agentRuntime.value.steering) return
  if (slashOpen.value) {
    const item = slashItems.value[slashIndex.value]
    if (item) void applySlashCommand(item)
    else closeSlashMenu()
    return
  }
  void onSend()
}

function onComposerTabKey(event: KeyboardEvent): void {
  if (event.isComposing || composing.value) return
  if (slashOpen.value) {
    event.preventDefault()
    const item = slashItems.value[slashIndex.value]
    if (item) void applySlashCommand(item)
    return
  }
  const text = composerSuggestion.value
  if (!text || !inputRef.value?.matches(':empty')) return
  event.preventDefault()
  insertPlainText(text)
}

function onComposerEscape(): void {
  if (slashOpen.value) {
    closeSlashMenu()
    return
  }
  if (mentionOpen.value) mentionOpen.value = false
  else if (composerSuggestion.value) agentRuntime.value.suggestion = undefined
}

/**
 * 删除**指定**会话（下拉列表里每一项后面的 ×）。
 *
 * 与旧版「删当前会话」按钮的区别：这里能删任意一条，因此要区分两种情形 ——
 * 删的是当前会话时要重载消息与草稿；删的是别的会话则**不动当前视图**
 * （否则删一条旁支会话会把正在编辑的内容清掉）。
 */
async function onDeleteSessionById(id: string): Promise<void> {
  if (isSessionBusy(id)) {
    pushStatus(t('studio.chat.sessionBusyDeleteHint'), 'warn')
    return
  }
  const target = sessions.value.find((s) => s.id === id)
  if (!target) return
  /**
   * 记住当前的展开状态：确认弹窗在 `sessionDropdownRef` 之外，点它会命中
   * document 上的「点击外部即收起」监听，于是**确认/取消后列表都会自己关掉**。
   * 想连着删几条就得每次重新展开 —— 这里在弹窗结束后恢复原状态。
   */
  const wasOpen = sessionOpen.value
  // 用自绘确认弹窗替代 window.confirm：Windows 上原生 confirm/alert 关闭后主窗口会丢失
  // 键盘焦点（Electron 已知问题），导致输入框点击也无法聚焦，表现为「输入框不可输入」
  const ok = await promptConfirm({
    title: t('studio.chat.deleteSession'),
    message: await deleteSessionMessage(id),
    confirmLabel: t('common.delete')
  })
  sessionOpen.value = wasOpen
  if (
    !ok ||
    isSessionBusy(id) ||
    getSessionScope(id) !== activeChatScope.value ||
    blockTreeRemoval(id)
  )
    return

  const wasActive = id === activeId.value
  removeSession(id)
  discardDraft(activeChatScope.value, id)
  delete sessionRuntimes[id]
  // 同步清理磁盘上的 dsh 持久化记录，避免同 id 会话被「幽灵恢复」
  window.studio.deleteHarnessSession(id).catch(() => undefined)

  if (wasActive) {
    loadActiveMessages()
    composing.value = false
    scrollToBottom()
  }
  // 确认弹窗关闭后重新聚焦输入框，双保险规避焦点丢失
  void nextTick(() => inputRef.value?.focus())
}

/** 输入框内容变化：同步文本模型；光标前是 @ 时弹出资产选择器（支持在指令文本中间引用） */
function onComposerInput(): void {
  // Chromium can leave a placeholder BR after Select All + Backspace.
  const el = inputRef.value
  if (!composing.value && el?.childNodes.length === 1 && el.firstChild?.nodeName === 'BR') {
    el.replaceChildren()
  }
  syncDraftFromEditor()
  // 用户直接删除编辑区内的引用节点时，chips 同步移除
  const text = draft.value
  if (referenced.value.some((r) => !text.includes(`@${r.path}`))) {
    composer.value.references = referenced.value.filter((r) => text.includes(`@${r.path}`))
  }
  if (composing.value) return
  const before = textBeforeCursor()
  // `/` 指令菜单优先于 @（互斥）
  if (matchSlashInput(before)) {
    mentionOpen.value = false
    updateSlashMenuFromCursor()
    return
  }
  closeSlashMenu()
  const trigger = before.match(/@[^\s@]*$/)?.[0]
  mentionTrigger = undefined
  if (trigger && !(trigger === before.trimStart() && parseCanvasAgentMention(trigger))) {
    // Keep the trigger position even when the picker search box takes focus.
    const range = getEditorRange()?.cloneRange()
    if (range?.endContainer.nodeType === Node.TEXT_NODE && range.endOffset >= trigger.length) {
      range.setStart(range.endContainer, range.endOffset - trigger.length)
      if (range.toString() === trigger) mentionTrigger = range
    }
    mentionOpen.value = true
  } else mentionOpen.value = false
}

/** 音频没有可视化缩略图；3D 走离屏预览图，原文件不能当图片 */
function resolveMentionThumb(asset: AssetInfo): Promise<string> {
  if (asset.type === 'voice') return Promise.resolve('')
  if (asset.type === 'model' || asset.type === 'model3d') return ensureModelPreviewUrl(asset)
  // 预览路径口径与资产库 / 检查器一致：矢量图（SVG）与视频走原文件，静态图优先真缩略图
  const path =
    resolvePreviewMediaPath({
      relativePath: asset.relativePath,
      thumbnailPath: asset.thumbnailPath,
      type: asset.type
    }) || ''
  if (!path || isModelFilePath(path)) return Promise.resolve('')
  return resolveAssetPreviewUrl(path)
}

/** 把单个相对路径加入已引用列表（去重），并异步填充缩略图 */
function addReferencedPath(raw: string, references = referenced.value): void {
  const path = raw.replace(/\\/g, '/').trim()
  if (!path || references.some((r) => r.path === path)) return
  const known = new Map(
    project.assets.map((a) => [a.relativePath?.replace(/\\/g, '/').trim() ?? '', a])
  )
  const asset = known.get(path)
  if (asset) {
    references.push({ path, name: asset.name, type: asset.type, thumbUrl: '' })
    void resolveMentionThumb(asset)
      .then((url) => {
        const item = references.find((r) => r.path === path)
        if (item) item.thumbUrl = url
      })
      .catch(() => {
        /* chips 保留图标 fallback */
      })
    return
  }
  // 资产库可能尚未刷新到该文件（如刚粘贴/拖入落盘），按扩展名推断类型；非音频才请求缩略图
  const inferredType = inferChatMediaAssetType(path)
  references.push({
    path,
    name: path.split('/').pop() ?? path,
    type: inferredType,
    thumbUrl: ''
  })
  if (inferredType !== 'voice') {
    void resolveAssetPreviewUrl(path)
      .then((url) => {
        const item = references.find((r) => r.path === path)
        if (item) item.thumbUrl = url
      })
      .catch(() => {
        /* chips 保留图标 fallback */
      })
  }
}

/** 编辑区内容序列化为文本模型：图片引用 → `@相对路径`，块级元素/换行 → \n */
function editorText(el: HTMLElement | DocumentFragment | null = inputRef.value): string {
  if (!el) return draft.value
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
    if (node.nodeName === 'BR') return '\n'
    // 内联引用节点（span.editor-mention[data-path]，内嵌缩略图 img）→ 输出 @路径
    if (node instanceof HTMLElement && node.classList.contains('editor-mention')) {
      return node.dataset.path ? `@${node.dataset.path}` : ''
    }
    /**
     * 工作流引用块（span.editor-workflow-chip）→ 输出**完整引用文本**（含 id）。
     *
     * 输入框里它显示成一个小胶囊，但送到模型的内容与以前逐字相同 —— Agent 靠 id 调
     * `workflow_use_installed` 精确复现这条工作流，外观可以变，这段文本不能变。
     */
    if (node instanceof HTMLElement && node.classList.contains('editor-workflow-chip')) {
      return node.dataset.workflowText ?? ''
    }
    if (node instanceof HTMLImageElement) return node.dataset.path ? `@${node.dataset.path}` : ''
    let out = ''
    let previousBlock = false
    for (const child of node.childNodes) {
      const block = child.nodeName === 'DIV' || child.nodeName === 'P'
      if ((block || previousBlock) && child.previousSibling) out += '\n'
      // Chromium uses a single BR as a placeholder for an empty block.
      if (!(block && child.childNodes.length === 1 && child.firstChild?.nodeName === 'BR')) {
        out += walk(child)
      }
      previousBlock = block
    }
    return out
  }
  return walk(el)
}

/** 编辑区 → draft 同步（编辑区是唯一数据源，发送/构建任务以 draft 文本为准） */
function syncDraftFromEditor(): void {
  composerHistory.reset(composer.value)
  composer.value.text = editorText()
}

function hasAgentAttachments(allowSkills = false): boolean {
  return (
    !!referenced.value.length ||
    !!inputRef.value?.querySelector(
      allowSkills ? '.editor-mention, img' : '.editor-mention, .editor-workflow-chip, img'
    )
  )
}

/** 清空编辑区与草稿 */
function resetEditor(): void {
  composerHistory.reset(composer.value)
  inputRef.value?.replaceChildren()
  clearDraft()
  mentionOpen.value = false
  closeSlashMenu()
}

/** 当前选区（无选区或选区在编辑区外时取编辑区末尾） */
function getEditorRange(): Range | null {
  const el = inputRef.value
  if (!el) return null
  const sel = window.getSelection()
  if (sel && sel.rangeCount > 0) {
    const r = sel.getRangeAt(0)
    if (el.contains(r.commonAncestorContainer)) return r
  }
  const r = document.createRange()
  r.selectNodeContents(el)
  r.collapse(false)
  return r
}

/** 光标前的纯文本（用于 @ 选择器触发判断） */
function textBeforeCursor(): string {
  const el = inputRef.value
  if (!el) return draft.value
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return editorText()
  const range = sel.getRangeAt(0)
  if (!el.contains(range.commonAncestorContainer)) return editorText()
  const clone = range.cloneRange()
  clone.selectNodeContents(el)
  clone.setEnd(range.endContainer, range.endOffset)
  return clone.toString()
}

/** 构造内联引用节点：图片显示缩略图（图文混排），视频/声音/模型显示带类型徽标的紧凑胶囊 */
function createMentionNode(path: string): HTMLElement {
  const span = document.createElement('span')
  span.className = 'editor-mention'
  span.dataset.path = path
  span.title = path
  span.contentEditable = 'false'
  const name = path.split('/').pop() ?? path
  const matchedAsset = project.assets.find(
    (a) => (a.relativePath ?? '').replace(/\\/g, '/').trim() === path
  )
  const mediaType = matchedAsset?.type ?? inferChatMediaAssetType(path)
  if (isImageLikePath(path)) {
    const img = document.createElement('img')
    img.className = 'editor-mention-img'
    img.alt = name
    span.appendChild(img)
    // 预览解析失败或文件缺失（如其它工程的绝对路径已被移走）时退化为 @路径 文本，避免残留破图
    const showLabel = (): void => {
      if (img.parentNode !== span) return
      img.remove()
      const label = document.createElement('span')
      label.className = 'editor-mention-label'
      label.textContent = `@${path}`
      span.appendChild(label)
    }
    img.addEventListener('error', showLabel, { once: true })
    void resolveAssetPreviewUrl(path)
      .then((url) => {
        if (img.parentNode !== span) return
        if (url) img.src = url
        else showLabel()
      })
      .catch(showLabel)
  } else if (
    mediaType === 'video' ||
    mediaType === 'voice' ||
    mediaType === 'model' ||
    mediaType === 'model3d'
  ) {
    const label = document.createElement('span')
    label.className = 'editor-mention-label editor-mention-media'
    const icon = document.createElement('span')
    icon.className = 'editor-mention-media-icon'
    icon.textContent = mediaType === 'video' ? '🎬' : mediaType === 'voice' ? '🎵' : '🧊'
    const text = document.createElement('span')
    text.className = 'editor-mention-media-name'
    text.textContent = matchedAsset?.name || name
    label.append(icon, text)
    span.appendChild(label)
    if (mediaType === 'video') {
      void resolveAssetPreviewUrl(path)
        .then((url) => {
          if (!url || label.parentNode !== span) return
          const thumb = document.createElement('img')
          thumb.className = 'editor-mention-media-thumb'
          thumb.alt = ''
          thumb.src = url
          label.insertBefore(thumb, icon)
        })
        .catch(() => {
          /* keep video icon fallback */
        })
    }
  } else {
    const label = document.createElement('span')
    label.className = 'editor-mention-label'
    label.textContent = `@${path}`
    span.appendChild(label)
  }
  return span
}

/**
 * 对话引用路径口径：粘贴 / 拖入的媒体落在当前打开的 Studio 工程，而该会话可能属于
 * 工作空间里挂载的另一个工程；两者不一致时写绝对路径，避免 `@Assets/...` 被解析到别的工程根。
 */
function chatReferencePath(path: string, sessionId: string): string {
  return toChatReferencePath(path, {
    fileRoot: project.rootPath,
    sessionRoot: getSessionWorkspace(sessionId)
  })
}

/**
 * 在光标处插入内联引用节点（图片显示缩略图，非图片显示 @路径 chip），
 * 节点后自动补一个不换行空格，避免与后续文本粘连并防止误触发 @ 选择器。
 * 插入后光标移到补空格之后，便于连续插入（如多张图片粘贴）。
 */
function insertMentionNode(
  rawPath: string,
  owner = composer.value,
  sessionId: string = activeId.value
): void {
  const path = chatReferencePath(rawPath, sessionId)
  if (owner !== composer.value) {
    owner.content.append(createMentionNode(path), document.createTextNode('\u00A0'))
    addReferencedPath(path, owner.references)
    owner.text = editorText(owner.content)
    return
  }
  const el = inputRef.value
  if (!el) return
  el.focus()
  const range = getEditorRange()
  if (!range) return
  range.deleteContents()
  const node = createMentionNode(path)
  range.insertNode(node)
  const space = document.createTextNode('\u00A0')
  range.setStartAfter(node)
  range.setEndAfter(node)
  range.insertNode(space)
  addReferencedPath(path)
  syncDraftFromEditor()
  const sel = window.getSelection()
  if (sel) {
    const r = document.createRange()
    r.setStartAfter(space)
    r.setEndAfter(space)
    sel.removeAllRanges()
    sel.addRange(r)
  }
}

/** 工作流引用块的图标（常量，不含任何外部数据） */
const WORKFLOW_CHIP_ICON =
  '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">' +
  '<rect x="1.75" y="1.75" width="12.5" height="12.5" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
  '<rect x="5" y="8.75" width="6" height="2.5" rx="1.25" fill="currentColor"/></svg>'

/**
 * 构造工作流引用块：显示成「图标 + 标题」的**胶囊**，而不是把 标题 / id / 简介整段摊在输入框里。
 *
 * 完整引用文本（含 id 与简介）存在 `dataset.workflowText` 上，序列化时原样取出 ——
 * 输入框里看起来只是一个块，送给模型的内容与以前逐字相同（Agent 靠 id 精确复现工作流）。
 * `title` 也放同一段文本：悬停就能看到 id 与简介，不至于只剩一个标题让人猜。
 */
function createWorkflowChipNode(workflow: InstalledWorkflowRecordView): HTMLElement {
  const head = t('studio.chat.workflowInsert', { title: workflow.title, id: workflow.id })
  const text = workflow.summary ? `${head}：${workflow.summary}` : head
  const chip = document.createElement('span')
  chip.className = 'editor-workflow-chip'
  chip.dataset.workflowId = workflow.id
  chip.dataset.workflowText = text
  chip.title = text
  chip.contentEditable = 'false'
  const icon = document.createElement('span')
  icon.className = 'editor-workflow-icon'
  icon.innerHTML = WORKFLOW_CHIP_ICON
  const label = document.createElement('span')
  label.className = 'editor-workflow-label'
  label.textContent = workflow.title
  chip.append(icon, label)
  return chip
}

/** 在光标处插入工作流引用块（与内联引用节点同样补一个不换行空格，避免与后续文字粘连） */
function insertWorkflowChip(workflow: InstalledWorkflowRecordView): void {
  const el = inputRef.value
  if (!el) return
  el.focus()
  const range = getEditorRange()
  if (!range) return
  range.deleteContents()
  const chip = createWorkflowChipNode(workflow)
  range.insertNode(chip)
  const space = document.createTextNode('\u00A0')
  range.setStartAfter(chip)
  range.setEndAfter(chip)
  range.insertNode(space)
  syncDraftFromEditor()
  const sel = window.getSelection()
  if (sel) {
    const r = document.createRange()
    r.setStartAfter(space)
    r.setEndAfter(space)
    sel.removeAllRanges()
    sel.addRange(r)
  }
}

/** 在光标处插入纯文本（粘贴文本时保持纯文本，不带富文本格式） */
function insertPlainText(text: string): void {
  const el = inputRef.value
  if (!el) return
  el.focus()
  const range = getEditorRange()
  if (!range) return
  range.deleteContents()
  const node = document.createTextNode(text)
  range.insertNode(node)
  syncDraftFromEditor()
  const sel = window.getSelection()
  if (sel) {
    const r = document.createRange()
    r.setStart(node, node.length)
    r.collapse(true)
    sel.removeAllRanges()
    sel.addRange(r)
  }
}

/**
 * @ 选择器确认：先删除光标前紧贴的触发用 @（若有），再把每个 `@相对路径`
 * 以内联引用节点插入光标处，并维护 referenced 列表；dsh 会直接解析文本中的内联引用。
 */
function consumeMentionTrigger(): HTMLElement | undefined {
  mentionOpen.value = false
  const el = inputRef.value
  if (!el) return
  el.focus()
  const sel = window.getSelection()
  const range = mentionTrigger
  mentionTrigger = undefined
  if (range && el.contains(range.commonAncestorContainer) && /^@[^\s@]*$/.test(range.toString())) {
    range.deleteContents()
    sel?.removeAllRanges()
    sel?.addRange(range)
  }
  return el
}

function onCanvasAgentMention(id: ExternalAgentId): void {
  const el = consumeMentionTrigger()
  if (!el) return
  // Plain text keeps history, paste, resend and edits consistent. Leave asset chips intact.
  el.prepend(document.createTextNode(`@${canvasAgentLabel(id)}\u00a0`))
  const range = document.createRange()
  range.selectNodeContents(el)
  range.collapse(false)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
  syncDraftFromEditor()
}

function onMentionConfirm(paths: string[]): void {
  if (!consumeMentionTrigger()) return
  for (const raw of paths) {
    const path = raw.replace(/\\/g, '/').trim()
    if (path) insertMentionNode(path)
  }
}

/** 判断文本是否像单个本地媒体文件路径（Windows / Unix / file://） */
function looksLikeMediaFilePath(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  if (/^file:\/\//i.test(t)) return true
  const p = t.replace(/\\/g, '/')
  if (!/^[A-Za-z]:\//.test(p) && !p.startsWith('/')) return false
  return /\.(png|jpe?g|gif|webp|bmp|mp4|mov|webm|mp3|wav|m4a|ogg|glb|gltf|obj|fbx)$/i.test(p)
}

/** File → data URL（粘贴截图/图片读取） */
function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error ?? new Error('read file failed'))
    reader.readAsDataURL(file)
  })
}

// Reading and importing files can outlive the visible editor. Keep their original
// draft as the destination, unless it was sent, discarded or its project closed.
async function importComposerMedia(
  source: 'paste' | 'drop',
  files: Array<{ file: File; outputDir: string }>
): Promise<void> {
  const owner = composer.value
  const ownerSessionId = activeId.value
  agentRuntime.value.suggestion = undefined
  const revision = owner.revision
  const epoch = project.sessionEpoch
  const expired = () => owner.revision !== revision || project.sessionEpoch !== epoch
  for (const { file, outputDir } of files) {
    try {
      const dataUrl = await readFileAsDataUrl(file)
      if (expired()) return
      if (!dataUrl) continue
      const relativePath = await window.studio.saveGraphRunMedia({
        dataUrl,
        key: `${source}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        outputDir
      })
      if (expired()) return
      if (!relativePath) continue
      void project.scheduleRefreshLibrary()
      insertMentionNode(relativePath, owner, ownerSessionId)
    } catch (error) {
      console.error('[ChatPanel] import media failed', error)
    }
  }
}

/**
 * 输入框粘贴：支持截图 / 剪贴板图片。把图片落盘到工程资产库（Assets/Images/Paste），
 * 再以内联缩略图节点插入光标处（图文混排）——复用资产引用链路，模型可将图片作为参考图使用。
 * 剪贴板同时含文本（如复制图文）时先插入纯文本，再追加图片引用；
 * 若该文本只是文件系统路径，则跳过，避免裸路径残留。
 */
async function onComposerPaste(event: ClipboardEvent): Promise<void> {
  if (composing.value) return
  const clipboard = event.clipboardData
  if (!clipboard) return
  const images: File[] = []
  for (let i = 0; i < clipboard.items.length; i++) {
    const item = clipboard.items[i]
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) images.push(file)
    }
  }
  if (!images.length) return
  // 含图片时接管粘贴：避免把图片二进制 / 文件路径粘成文本
  event.preventDefault()
  const text = clipboard.getData('text/plain').trim()
  if (text && !looksLikeMediaFilePath(text)) insertPlainText(text)
  await importComposerMedia(
    'paste',
    images.map((file) => ({ file, outputDir: 'Assets/Images/Paste' }))
  )
}

function clearAssetDragOver(): void {
  assetDragOver.value = false
}

function isCurrentStudioAssetDrag(event: DragEvent): boolean {
  return isStudioAssetDragTransfer(
    event.dataTransfer,
    workspaceStore.draggingAsset,
    workspaceStore.draggingAssetIds
  )
}

function canAcceptCurrentChatDrop(event: DragEvent): boolean {
  return canAcceptChatDropTransfer({
    transfer: event.dataTransfer,
    draggingAsset: workspaceStore.draggingAsset,
    draggingAssetIds: workspaceStore.draggingAssetIds,
    projectAssets: project.assets
  })
}

function placeComposerCaretAtDropPoint(event: DragEvent): void {
  const el = inputRef.value
  if (!el || !(event.target instanceof Node) || !el.contains(event.target)) return
  const docWithCaret = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  const dropRange = docWithCaret.caretRangeFromPoint?.(event.clientX, event.clientY)
  if (!dropRange || !el.contains(dropRange.commonAncestorContainer)) return
  el.focus()
  const sel = window.getSelection()
  if (sel) {
    sel.removeAllRanges()
    sel.addRange(dropRange)
  }
}

function onChatDragEnter(event: DragEvent): void {
  if (canAcceptCurrentChatDrop(event)) {
    assetDragOver.value = true
  }
}

function onChatDragOver(event: DragEvent): void {
  if (canAcceptCurrentChatDrop(event)) {
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    assetDragOver.value = true
    return
  }
  // 非媒体工程资产（如画布/文件夹）拖过编辑区时同样拦截默认行为，避免把裸 UUID 插入输入框
  if (isCurrentStudioAssetDrag(event)) {
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
    assetDragOver.value = false
  }
}

function onChatDragLeave(event: DragEvent): void {
  const current = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (current && related && current.contains(related)) return
  assetDragOver.value = false
}

/**
 * 对话面板拖拽接收：
 * 1) 支持从资产窗口直接拖入图片、视频、声音（及 3D 模型）资产（含多选批量拖入）；
 * 2) 支持从系统文件管理器拖入图片 / 视频 / 音频文件，自动按媒体类型落盘后插入内联引用。
 */
async function onChatDrop(event: DragEvent): Promise<void> {
  assetDragOver.value = false
  if (composing.value) return

  // 1) 优先处理应用内资产窗口拖拽（Chromium 拖动缩略图卡片时可能同时附带 Files 类型）
  if (isCurrentStudioAssetDrag(event)) {
    event.preventDefault()
    const paths = resolveDroppedChatAssetPaths({
      transfer: event.dataTransfer,
      draggingAsset: workspaceStore.draggingAsset,
      draggingAssetIds: workspaceStore.draggingAssetIds,
      projectAssets: project.assets
    })
    workspaceStore.setDraggingAsset(null)
    if (!paths.length) return
    placeComposerCaretAtDropPoint(event)
    for (const relPath of paths) {
      insertMentionNode(relPath)
    }
    return
  }

  // 2) 系统外部媒体文件拖入
  const files = event.dataTransfer?.files
  if (!files?.length) return
  const mediaEntries: Array<{ file: File; outputDir: string }> = []
  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    if (!file) continue
    const kind = classifyDroppedExternalMediaFile(file)
    if (kind) mediaEntries.push({ file, outputDir: resolveChatDropOutputDir(kind) })
  }
  if (!mediaEntries.length) return
  event.preventDefault()
  placeComposerCaretAtDropPoint(event)
  await importComposerMedia('drop', mediaEntries)
}

/** 移除引用：chips 同步删除编辑区内的对应内联引用节点 */
function removeMention(path: string): void {
  composer.value.references = referenced.value.filter((r) => r.path !== path)
  const el = inputRef.value
  if (!el) return
  el.querySelectorAll<HTMLElement>('.editor-mention[data-path]').forEach((n) => {
    if (n.dataset.path === path) n.remove()
  })
  syncDraftFromEditor()
}

/** 用户气泡富文本：转义后把内联 `@相对路径` 高亮为引用样式（仅展示，不改变原文本） */
/** 判断路径是否为本地绝对路径（Windows 盘符路径或 Unix 绝对路径） */
function isAbsoluteMediaPath(path: string): boolean {
  const p = path.replace(/\\/g, '/')
  return /^[A-Za-z]:\//.test(p) || p.startsWith('/')
}

/** 解析媒体预览 URL：工程相对路径走资产缩略图（回退原图与资产表同名匹配）；本地绝对路径直接构造 studio-media URL */
async function resolveMediaUrl(path: string): Promise<string> {
  const p = path.replace(/\\/g, '/').trim()
  if (!p) return ''
  if (isAbsoluteMediaPath(p)) {
    return `studio-media://local/?path=${encodeURIComponent(p)}&t=${Date.now()}`
  }
  const preview = await resolveAssetPreviewUrl(p)
  if (preview) return preview
  const file = await resolveAssetFileUrl(p)
  if (file) return file
  // 若直接路径未命中（例如资产被移动到了子目录或写成了裸文件名 @5.jpg），从当前工程资产列表按相对路径后缀/文件名兜底匹配
  const baseName = p.split('/').pop()?.toLowerCase() ?? ''
  if (baseName && project.assets.length > 0) {
    const matched = project.assets.find((a) => {
      const rel = (a.relativePath ?? '').replace(/\\/g, '/').trim()
      if (!rel) return false
      const relLower = rel.toLowerCase()
      return (
        relLower === p.toLowerCase() ||
        relLower.endsWith(`/${baseName}`) ||
        a.name.trim().toLowerCase() === baseName
      )
    })
    const matchedRel = matched?.relativePath?.replace(/\\/g, '/').trim()
    if (matchedRel && matchedRel !== p) {
      return (await resolveAssetPreviewUrl(matchedRel)) || (await resolveAssetFileUrl(matchedRel))
    }
  }
  return ''
}

// During streaming only the latest bubble changes. Let cached HTML go with its message.
type AssistantMessage = Extract<ChatMsg, { kind: 'assistant' }>
const chatHtml = new WeakMap<AssistantMessage, { text: string; copyCode: string; html: string }>()
function renderChatBody(message: AssistantMessage): string {
  const copyCode = t('studio.chat.copyCode')
  const { text } = message
  const cached = chatHtml.get(message)
  if (cached?.text === text && cached.copyCode === copyCode) return cached.html
  const html = renderChatMarkdown(text, { copyCode, previewFiles: true })
  chatHtml.set(message, { text, copyCode, html })
  return html
}

function onChatReferenceKey(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') return
  const el = event.target
  if (!(el instanceof HTMLElement) || !el.matches('span[data-chat-file]')) return
  event.preventDefault()
  el.click()
}

/** Delegate file previews and code copying for rendered message content. */
async function onChatContentClick(event: MouseEvent, fromUser = false): Promise<void> {
  const target = event.target as HTMLElement | null
  if (target?.closest('a')) return
  const file = target?.closest<HTMLElement>('[data-chat-file]')?.dataset
  const image = target
    ?.closest('.chat-msg-card')
    ?.querySelector<HTMLImageElement>('img[data-chat-src]')
  if (file?.chatFile) {
    const range = file.lineStart
      ? { start: Number(file.lineStart), end: Number(file.lineEnd) }
      : undefined
    return previewChatFile(file.chatFile, workspace.value, range)
  }
  if (image?.dataset.chatSrc) {
    return fromUser ? previewAsset(image.dataset.chatSrc) : previewChatFile(image.dataset.chatSrc)
  }
  const inlineRef = target?.closest<HTMLElement>('.inline-ref')
  if (inlineRef) {
    const rawText = (inlineRef.dataset.chatImgFallback || inlineRef.textContent || '')
      .trim()
      .replace(/^@+(?:image:\s*)?/i, '')
      .trim()
    if (rawText) {
      const target = chatFileTarget(rawText)
      if (target && target.range) return previewChatFile(target.path, workspace.value, target.range)
      return fromUser ? previewAsset(rawText) : onOpenPresentFile(rawText)
    }
  }
  const button = target?.closest<HTMLElement>('[data-copy-code]')
  if (!button) return
  const code = button.closest('.md-code')?.querySelector('code')?.textContent ?? ''
  if (!code) return
  if (!(await copyTextToClipboard(code))) return
  button.classList.add('copied')
  window.setTimeout(() => button.classList.remove('copied'), 1200)
}

/**
 * 消息气泡内图片卡片：把 data-src 解析为预览 URL；加载失败/文件缺失回退为文本 chip。
 * 动图（GIF）沿用资产卡口径：静态缩略图先顶上，进入视口后才换原文件播动画。
 *
 * 注意：StudioView 处于 KeepAlive 离屏缓存或 Dockview 面板尚未挂载到 document 时，
 * `img.isConnected` 为 false，但 `img.parentElement` 仍有效。
 * 绝不能用 `!img.isConnected` 提前丢弃已摘除 `data-src` 的 `<img>`，否则切回 StudioView 后会永久残留无 src 的破图。
 */
function resolveChatImages(root: HTMLElement): void {
  root.querySelectorAll<HTMLImageElement>('img[data-src]').forEach((img) => {
    const path = img.dataset.src
    if (!path) return
    img.dataset.chatSrc = path
    img.removeAttribute('data-src')
    const fallback = (): void => {
      if (!img.parentElement) return
      const chip = document.createElement('span')
      chip.className = 'inline-ref'
      chip.dataset.chatImgFallback = path
      chip.textContent = `@${path}`
      img.replaceWith(chip)
    }
    img.addEventListener('error', fallback, { once: true })
    resolveMediaUrl(path)
      .then((url) => {
        if (!img.parentElement) return
        if (!url) {
          fallback()
          return
        }
        img.src = url
        // 动图（GIF）：先显示静态缩略图，进入视口后才换原文件播动画
        attachAnimatedImagePlayback(img, path, url)
      })
      .catch(fallback)
  })
}

/**
 * 当工程完成打开 / 切换 / KeepAlive 激活或资产库刷新后，重新扫描消息列表中：
 * 1) 尚未赋上 `src` 的 `img[data-chat-src]`；
 * 2) 工程未就绪时临时降级为 `span[data-chat-img-fallback]` 的节点，恢复为图片卡片并重新解析。
 */
function retryUnresolvedChatImages(): void {
  const root = listRef.value
  if (!root) return
  root.querySelectorAll<HTMLImageElement>('img[data-chat-src]').forEach((img) => {
    if (!img.getAttribute('src') && img.dataset.chatSrc) {
      img.dataset.src = img.dataset.chatSrc
    }
  })
  root.querySelectorAll<HTMLElement>('span[data-chat-img-fallback]').forEach((chip) => {
    const path = chip.dataset.chatImgFallback
    if (!path) return
    const img = document.createElement('img')
    img.dataset.src = path
    img.dataset.chatSrc = path
    img.alt = path.split('/').pop() ?? path
    chip.replaceWith(img)
  })
  resolveChatImages(root)
}

/** v-chat-img：v-html 更新后同步解析气泡内图片卡片 */
const vChatImg: Directive = {
  mounted: (el) => resolveChatImages(el),
  updated: (el) => resolveChatImages(el)
}

/**
 * 发送文本：内联引用直接随文本发送（dsh 解析 @路径）；
 * 仅补充 chips 中未被文本引用的路径（兼容旧行为，用户手动删掉文本引用时不丢资产）。
 * 用子串判断是否已引用：路径后紧跟中文等非空白字符（如 `@x.png生成个3d模型`）
 * 时，按正则切分会把整段误判为路径导致“看似未引用”而重复追加，子串判断可避免。
 */
function buildTask(text: string): string {
  if (isRemoteFolder.value) return text
  const extra = referenced.value.map((r) => r.path).filter((p) => !text.includes(`@${p}`))
  if (!extra.length) return text
  return text + '\n\n' + extra.map((p) => `@${p}`).join('\n')
}

const messages = ref<ChatMsg[]>([])
/** 当前 agent 模式：craft（完整执行）/ ask（纯问答）/ plan（先规划后执行），持久化到本地 */
const savedMode = localStorage.getItem(CHAT_MODE_KEY) as ChatMode | null
const preferredMode = ref<ChatMode>(
  savedMode && CHAT_MODES.includes(savedMode) ? savedMode : 'craft'
)
const mode = preferredMode
watch(preferredMode, (value) => {
  localStorage.setItem(CHAT_MODE_KEY, value)
})
const modeOptions = computed(() => [
  { value: 'craft' as ChatMode, label: t('studio.chat.modeCraft') },
  { value: 'ask' as ChatMode, label: t('studio.chat.modeAsk') },
  { value: 'plan' as ChatMode, label: t('studio.chat.modePlan') }
])
/** 模式选择下拉的开合状态 */
const modeOpen = ref(false)
const modeDropdownRef = ref<HTMLElement | null>(null)
const currentModeLabel = computed(
  () => modeOptions.value.find((m) => m.value === mode.value)?.label ?? ''
)
function selectMode(value: ChatMode): void {
  if (value !== 'craft') getSessionRuntime(activeId.value).swarm = false
  mode.value = value
  modeOpen.value = false
}

const effectiveSandboxProjectScope = computed(
  () =>
    activeChatScope.value?.trim() ||
    resolveProjectChatScope(project.config?.id, project.rootPath) ||
    'global'
)

function readProjectSandboxMap(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CHAT_PROJECT_SANDBOX_MAP_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, boolean> = {}
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'boolean') out[k] = v
      }
      return out
    }
  } catch {
    /* ignore */
  }
  return {}
}

function readSandboxRestricted(scope = effectiveSandboxProjectScope.value): boolean {
  const map = readProjectSandboxMap()
  if (scope && typeof map[scope] === 'boolean') {
    return map[scope]
  }
  try {
    const raw = localStorage.getItem(CHAT_SANDBOX_RESTRICTED_KEY)
    if (raw === '0' || raw === 'false') return false
  } catch {
    /* ignore */
  }
  return true
}

/** An empty scope is the standalone conversation. Missing sessions cannot grant access. */
function sessionSandboxRestricted(sessionId: string): boolean {
  const scope = getSessionScope(sessionId)
  return scope === null || readSandboxRestricted(scope || 'global')
}

function persistProjectSandboxRestricted(scope: string, restricted: boolean): void {
  try {
    const targetScope = scope || 'global'
    const map = readProjectSandboxMap()
    map[targetScope] = restricted
    localStorage.setItem(CHAT_PROJECT_SANDBOX_MAP_KEY, JSON.stringify(map))
    if (targetScope === 'global') {
      localStorage.setItem(CHAT_SANDBOX_RESTRICTED_KEY, restricted ? '1' : '0')
    }
  } catch {
    /* ignore */
  }
}

const sandboxRestricted = ref<boolean>(readSandboxRestricted())
const sandboxJustSwitched = ref<boolean>(false)
let sandboxSwitchFlashTimer: number | null = null

watch(sandboxRestricted, (value) => {
  persistProjectSandboxRestricted(effectiveSandboxProjectScope.value, value)
})

watch(effectiveSandboxProjectScope, (nextScope, prevScope) => {
  if (nextScope === prevScope) return
  const nextRestricted = readSandboxRestricted(nextScope)
  sandboxRestricted.value = nextRestricted
  if (typeof window.studio?.setHarnessSandboxMode === 'function') {
    void window.studio
      .setHarnessSandboxMode({
        sandboxMode: nextRestricted ? 'workspace-write' : 'danger-full-access',
        steerLiveTurn: false,
        ...(activeId.value ? { sessionId: activeId.value } : {})
      })
      .catch(() => undefined)
  }
})

function setSandboxRestrictedMode(
  restricted: boolean,
  opts?: { steerLiveTurn?: boolean; flashSelector?: boolean; silentStatus?: boolean }
): void {
  const changed = sandboxRestricted.value !== restricted
  sandboxRestricted.value = restricted
  persistProjectSandboxRestricted(effectiveSandboxProjectScope.value, restricted)
  if (opts?.flashSelector && changed) {
    sandboxJustSwitched.value = true
    if (sandboxSwitchFlashTimer !== null) window.clearTimeout(sandboxSwitchFlashTimer)
    sandboxSwitchFlashTimer = window.setTimeout(() => {
      sandboxJustSwitched.value = false
      sandboxSwitchFlashTimer = null
    }, 1400)
  }
  if (!restricted) {
    for (let i = messages.value.length - 1; i >= sessionStart; i--) {
      const m = messages.value[i]
      if (m?.kind === 'user') break
      if (m?.kind === 'sandbox-blocked' && (m.decision === null || m.decision === undefined)) {
        m.decision = 'enabled-full-access'
      } else if (
        m?.kind === 'approval' &&
        !m.expired &&
        (m.decision === null || m.decision === undefined)
      ) {
        m.decision = 'allow-always'
        void window.studio
          ?.answerApproval?.({ requestId: m.requestId, decision: 'allow-once' })
          .catch(() => undefined)
      }
    }
    getSessionRuntime(activeId.value).waitingInput = hasUnansweredPromptOrApproval(messages.value)
  }
  if (typeof window.studio?.setHarnessSandboxMode === 'function') {
    void window.studio
      .setHarnessSandboxMode({
        sandboxMode: restricted ? 'workspace-write' : 'danger-full-access',
        steerLiveTurn: Boolean(opts?.steerLiveTurn),
        ...(activeId.value ? { sessionId: activeId.value } : {})
      })
      .catch(() => undefined)
  }
  if (!opts?.silentStatus && changed) {
    pushStatus(
      restricted
        ? t('studio.chat.sandboxSwitchedRestricted')
        : t('studio.chat.sandboxSwitchedUnrestricted')
    )
  }
  scheduleHistoryPersist()
}

function toggleSandboxRestricted(): void {
  setSandboxRestrictedMode(!sandboxRestricted.value, { steerLiveTurn: running.value })
}
/** 技能面板：统一展示已安装的市场技能（含画布工作流模板）、GitHub 技能、项目技能与自定义技能 */
const skillsOpen = ref(false)
const skillsDropdownRef = ref<HTMLElement | null>(null)
const sessionSkills = ref<SessionSkill[]>([])
const installedWorkflows = ref<InstalledWorkflowRecordView[]>([])
const workflowSkills = computed(() =>
  sessionSkills.value
    .filter((s) => s.kind === 'custom' && s.userInvocable !== false)
    .map(({ name }) => ({
      name,
      title: installedWorkflows.value.find((item) => 'wf-' + item.id === name)?.title
    }))
)
const workflowsLoading = ref(false)

/** 已加载技能 → 命中次数：skill 工具调用时累加，作为「命中依据」可视化 */
const loadedSkills = reactive<Record<string, number>>({})
const loadedSkillCount = computed(() => Object.keys(loadedSkills).length)

/** 过滤掉已由 installedWorkflows 承载的市场技能包（wf-<id>）与 dsh 内置斜杠指令，避免混淆已安装技能计数 */
const standaloneSessionSkills = computed(() => {
  const installedSkillNames = new Set(installedWorkflows.value.flatMap((w) => [w.id, `wf-${w.id}`]))
  return sessionSkills.value.filter((s) => s.kind !== 'builtin' && !installedSkillNames.has(s.name))
})

const unifiedSkillsCount = computed(
  () => installedWorkflows.value.length + standaloneSessionSkills.value.length
)

function workflowLoadedHits(workflow: InstalledWorkflowRecordView): number {
  const byWfPrefix = loadedSkills[`wf-${workflow.id}`] ?? 0
  const byId = loadedSkills[workflow.id] ?? 0
  return byWfPrefix || byId
}

async function refreshSessionSkills(): Promise<void> {
  const root = skillWorkspace.value
  if (isSshWorkspace(root)) {
    sessionSkills.value = []
    return
  }
  try {
    const skills = await window.studio.getSessionSkills(root)
    if (root === skillWorkspace.value) sessionSkills.value = skills
  } catch {
    // 技能清单拉取失败不阻塞对话，保持上次快照
  }
}

/** 拉已安装工作流（每次打开面板都拉：刚在市场装完就能立刻看到） */
async function refreshInstalledWorkflows(): Promise<void> {
  workflowsLoading.value = true
  try {
    installedWorkflows.value = await window.studio.listInstalledWorkflows()
  } catch {
    // 拉取失败不阻塞对话，保持上次快照
  } finally {
    workflowsLoading.value = false
  }
}

function insertSkillSlashCommand(skill: SessionSkill): void {
  if (skill.userInvocable === false) return
  insertPlainText(`/${skill.name} `)
  skillsOpen.value = false
}

/**
 * 选中市场工作流技能 → 把**引用块**插入输入框。
 *
 * 刻意插入引用而不是直接执行：用户还要能补自己的要求再发送。
 * id 是关键 —— Agent 靠它调 `workflow_use_installed` 精确复现这条工作流，
 * 而不是拿描述去重新规划一个「差不多的」；它藏在引用块里（悬停可见），发送时原样带出。
 *
 * 输入框里显示成一个小胶囊（图标 + 标题），不再把「标题 + id + 简介」整段摊开 ——
 * 插一条工作流就占掉大半个输入框，剩不下地方写要求。
 */
function insertWorkflowReference(workflow: InstalledWorkflowRecordView): void {
  /**
   * 包损坏的不插入：那样只会往输入框里放一句 Agent 根本用不了的引用，
   * 用户发了消息才发现不对。卡片本身已经把原因写在简介位置了。
   */
  if (workflow.broken) return
  insertWorkflowChip(workflow)
  skillsOpen.value = false
}

/** skill 工具命中：detail 中带技能名（name / titleZh / titleEn）即标记为已加载 */
function markSkillLoaded(detail?: string): void {
  if (!detail) return
  const needle = detail.toLowerCase()
  for (const skill of sessionSkills.value) {
    const candidates = [skill.name, skill.titleZh, skill.titleEn].filter(
      (s): s is string => !!s && s.length > 0
    )
    if (candidates.some((s) => needle.includes(s.toLowerCase()))) {
      loadedSkills[skill.name] = (loadedSkills[skill.name] ?? 0) + 1
    }
  }
}

/** 点击下拉外部或按 ESC 收起菜单：注册在 document 上避免 trigger 内 stopPropagation 误关 */
function onModeOutside(e: MouseEvent | KeyboardEvent): void {
  if (
    !modeOpen.value &&
    !modelOpen.value &&
    !sessionOpen.value &&
    !skillsOpen.value &&
    !scheduleMenuOpen.value &&
    !automationTimeDropdownOpen.value &&
    !projectCtxMenu.value
  ) {
    return
  }
  if (e instanceof KeyboardEvent) {
    if (e.key === 'Escape') {
      modeOpen.value = false
      modelOpen.value = false
      sessionOpen.value = false
      skillsOpen.value = false
      scheduleMenuOpen.value = false
      automationTimeDropdownOpen.value = false
      projectCtxMenu.value = null
    }
    return
  }
  if (modeDropdownRef.value && !modeDropdownRef.value.contains(e.target as Node)) {
    modeOpen.value = false
  }
  if (modelDropdownRef.value && !modelDropdownRef.value.contains(e.target as Node)) {
    modelOpen.value = false
  }
  if (sessionDropdownRef.value && !sessionDropdownRef.value.contains(e.target as Node)) {
    sessionOpen.value = false
  }
  if (skillsDropdownRef.value && !skillsDropdownRef.value.contains(e.target as Node)) {
    skillsOpen.value = false
  }
  if (scheduleDropdownRef.value && !scheduleDropdownRef.value.contains(e.target as Node)) {
    scheduleMenuOpen.value = false
  }
  if (automationTimeComboRef.value && !automationTimeComboRef.value.contains(e.target as Node)) {
    automationTimeDropdownOpen.value = false
  }
  if (projectCtxMenuRef.value && !projectCtxMenuRef.value.contains(e.target as Node)) {
    projectCtxMenu.value = null
  }
}
const inputRef = ref<HTMLElement | null>(null)
/** 输入法组合期间：跳过 @ 触发 / 粘贴接管，避免组合文本被误处理 */
const composing = ref(false)
const status = ref<HarnessStatus | null>(null)
const listRef = ref<HTMLElement | null>(null)

/** 队列项：执行中点「发送」或「重发」入队，等本轮结束后按序发出 */
interface QueueItem {
  id: number
  text: string
  agentTarget?: AgentMentionTarget
  /** 来源消息下标（重发时用于按钮反馈）；手输的消息为 null */
  sourceIndex: number | null
  automation?: boolean
  runModel: ChatRunModel
  /** 用户点了「立即发送」：等当前轮真正停下来后必须发出去，不再回队 */
  forcing: boolean
  steering?: boolean
}

/** 每个会话独立的并行执行运行时状态，跨工程切换会话时互不覆盖、互不阻塞 */
interface SessionRuntime {
  running: boolean
  runId?: string
  steering?: boolean
  suggestion?: ComposerSuggestion
  readingPosition?: number
  preparingTask: boolean
  sendQueue: QueueItem[]
  draining: boolean
  clientAbortSeq: number
  abortIgnoreUntil: number
  sessionStart: number
  roundStartAt: number
  toolPreview?: Extract<HarnessEvent, { type: 'tool_preview' }>
  liveShells: Map<string, LiveShell>
  replyChars?: number
  rsiChars?: number
  stageTitle?: string
  swarm?: boolean
  swarmRound?: boolean
  subagents: HarnessSubagentView[]
  schedules: HarnessScheduleView[]
  latestCanvasEvent: HarnessCanvasEventView | null
  lastRoundOutcome: 'idle' | 'success' | 'error'
  unreadDone: boolean
  justFinished: boolean
  waitingInput: boolean
  mode: ChatMode
  rsi?: boolean
  agents?: boolean
  canvasAgent?: boolean
  gitRound?: {
    workspace: string
    startedAt: number
    baseline: Promise<Map<string, string> | undefined>
  }
  gitUnavailableNotified?: boolean
}

const sessionRuntimes = reactive<Record<string, SessionRuntime>>({})

function getSessionRuntime(sessionId?: string): SessionRuntime {
  const key = (sessionId ?? '').trim() || '__default__'
  if (!sessionRuntimes[key]) {
    sessionRuntimes[key] = {
      running: false,
      preparingTask: false,
      sendQueue: [],
      draining: false,
      clientAbortSeq: 0,
      abortIgnoreUntil: 0,
      sessionStart: 0,
      roundStartAt: 0,
      liveShells: new Map(),
      subagents: [],
      schedules: [],
      latestCanvasEvent: null,
      lastRoundOutcome: 'idle',
      unreadDone: false,
      justFinished: false,
      waitingInput: false,
      mode: mode.value
    }
  }
  return sessionRuntimes[key]!
}

function isSessionRunningInMain(sessionId?: string): boolean {
  const sid = (sessionId ?? '').trim()
  if (!sid) return Boolean(status.value?.running)
  const mainIds = status.value?.runningSessionIds
  if (Array.isArray(mainIds)) {
    return mainIds.includes(sid)
  }
  return sid === activeId.value && Boolean(status.value?.running)
}

function isSessionBusy(sessionId?: string): boolean {
  const sid = (sessionId ?? '').trim()
  if (!sid) return false
  const rt = sessionRuntimes[sid]
  if (rt && (rt.running || rt.preparingTask)) return true
  return isSessionRunningInMain(sid)
}

function isSessionWaitingInput(s: { id: string; messages?: ReadonlyArray<ChatMsg> }): boolean {
  const rt = sessionRuntimes[s.id]
  if (rt?.waitingInput) return true
  return Array.isArray(s.messages) ? hasUnansweredPromptOrApproval(s.messages) : false
}

function isSessionUnreadDone(sessionId: string): boolean {
  if (!sessionId) return false
  const rt = sessionRuntimes[sessionId]
  if (!rt) return false
  return Boolean(rt.unreadDone || (sessionId === activeId.value && rt.justFinished))
}

const runningSessionCount = computed<number>(() => {
  const ids = new Set<string>()
  for (const sid of status.value?.runningSessionIds ?? []) {
    if (sid) ids.add(sid)
  }
  for (const [sid, rt] of Object.entries(sessionRuntimes)) {
    if (sid !== '__default__' && (rt.running || rt.preparingTask)) {
      ids.add(sid)
    }
  }
  return ids.size
})

const backgroundRunningCount = computed<number>(() => {
  const cur = activeId.value
  const ids = new Set<string>()
  for (const sid of status.value?.runningSessionIds ?? []) {
    if (sid && sid !== cur) ids.add(sid)
  }
  for (const [sid, rt] of Object.entries(sessionRuntimes)) {
    if (sid !== '__default__' && sid !== cur && (rt.running || rt.preparingTask)) {
      ids.add(sid)
    }
  }
  return ids.size
})

const running = computed<boolean>({
  get: () => getSessionRuntime(activeId.value).running,
  set: (val: boolean) => {
    getSessionRuntime(activeId.value).running = val
  }
})

const sendQueue = computed<QueueItem[]>({
  get: () => getSessionRuntime(activeId.value).sendQueue,
  set: (val: QueueItem[]) => {
    getSessionRuntime(activeId.value).sendQueue = val
  }
})

/** 瞬时状态的配色相位；idle 表示当前没有状态要显示 */
type ActivityPhase = 'idle' | 'waiting' | 'warn' | 'error'

/**
 * 瞬时状态（正在启动 / 已提交给模型 / 仍在等待…）：只出现在顶部状态栏，
 * 不进消息流、不落盘 —— 它们是「此刻在做什么」，状态一变就作废，
 * 混进对话只会把真正的内容往下推。结果类信息走会话消息本身。
 */
const activity = ref('')
const activityPhase = ref<ActivityPhase>('idle')
let activityTimer: number | null = null
/** 状态在顶部保留多久后自动消失；够读完一句较长的等待/错误提示 */
const ACTIVITY_TTL_MS = 6000

function latestUserPromptForSession(sess?: { messages?: ReadonlyArray<ChatMsg> } | null): string {
  const list = sess?.messages
  if (!Array.isArray(list)) return ''
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]
    if (m?.kind === 'user' && m.text.trim()) return m.text
  }
  return ''
}

const canvasEffects = createChatCanvasEffects((sid) => {
  const sess = getSessionById(sid)
  return {
    sessionTitle: sess?.title ?? '',
    promptText:
      sid === activeId.value ? latestUserPromptText.value : latestUserPromptForSession(sess),
    activityText: sid === activeId.value ? activity.value : ''
  }
})

function endSessionCanvasEffects(
  sessionId: string | undefined,
  outcome: 'success' | 'error' | 'aborted'
): void {
  const sid = (sessionId ?? activeId.value).trim()
  const rt = sessionRuntimes[sid]
  if (sid && !rt?.rsi && (!rt?.agents || rt.canvasAgent)) {
    settleSessionMcpTasks(sid, outcome === 'aborted' ? 'GRAPH_CANCELLED' : 'SESSION_ENDED')
  }
  canvasEffects.finish(sid, outcome)
}

watch(
  [
    () => (canvasEffects.isActive(activeId.value) ? activeId.value : ''),
    () => activeSession.value?.title ?? '',
    latestUserPromptText,
    activity
  ],
  ([sid, stitle, prompt, act]) => {
    if (!sid) return
    setWishShrineFocusedSession(sid, {
      sessionTitle: stitle,
      promptText: prompt,
      activityText: act
    })
  },
  { immediate: true }
)

// 状态行仅影响显示，历史、上报用量和会话回退始终使用整份消息。
const visibleRows = computed(() => chatRows(messages.value, running.value))
const agentRuntime = computed(() => getSessionRuntime(activeId.value))
const composerSuggestion = computed(() => {
  if (
    !editorPreferences.chatSuggestionsEnabled.value ||
    draft.value ||
    referenced.value.length ||
    composing.value ||
    slashOpen.value ||
    mentionOpen.value ||
    assetDragOver.value
  )
    return ''
  return suggestedDraft(messages.value, agentRuntime.value, isEnChat.value)
})
const suggestionHint = computed(() =>
  composerSuggestion.value
    ? t('studio.chat.suggestionHint', { text: composerSuggestion.value })
    : undefined
)
// Typing, pasting or accepting dismisses this suggestion even if the draft is later erased.
watch(
  [draft, () => referenced.value.length, editorPreferences.chatSuggestionsEnabled],
  ([text, references, enabled]) => {
    if (text || references || !enabled) agentRuntime.value.suggestion = undefined
  },
  { flush: 'sync' }
)
const swarmEnabled = computed(
  () =>
    !isRemoteFolder.value &&
    mode.value === 'craft' &&
    execution.value === 'normal' &&
    !!agentRuntime.value.swarm
)
const agentRun = computed(() => {
  const rt = agentRuntime.value
  if (!rt.swarmRound && !rt.subagents.length) return
  const rows = visibleRows.value
  for (let i = rows.length - 1; i >= 0; i--) {
    const msg = rows[i].msg
    if (msg.kind === 'activity') return msg
  }
  return undefined
})
const boardMembers = computed(() => agentRuntime.value.subagents)
const waitingForInput = computed(
  () => running.value && hasUnansweredPromptOrApproval(messages.value)
)
const activeWorkflow = computed((): AgentWorkflow | undefined => {
  const workflow = activeSession.value?.workflow
  if (!workflow || !waitingForInput.value) return workflow
  return {
    ...workflow,
    nodes: workflow.nodes.map((n) => (n.status === 'running' ? { ...n, status: 'waiting' } : n))
  }
})
const preparingWorkflows = ref(new Set<string>())
const workflowBusy = computed(
  () =>
    preparingWorkflows.value.has(activeId.value) ||
    (running.value && !['running', 'pausing'].includes(activeWorkflow.value?.status ?? ''))
)
// Keep the card beside the planning reply even as tools and streaming text collapse into rows.
const workflowRow = computed(() => {
  if (!activeWorkflow.value) return -1
  const start = activeSession.value?.workflowMessage ?? 0
  const next = visibleRows.value.findIndex(
    (row) => row.i > start && row.msg.kind === 'user' && !row.msg.steered
  )
  return next < 0 ? visibleRows.value.length - 1 : next - 1
})

const agentHub = ref<'clients' | 'templates' | 'favorites'>()
const workflowLibrary = useWorkflowTemplates()
const favoritesLabel = computed(() => workflowLabels(locale.value).favorites)
const handoffSource = ref<string>()
const agentModels = ref<Partial<Record<import('@shared/agents').ExternalAgentId, string[]>>>({})
const agentLabels = computed(() => localAgentLabels(locale.value))
const agentMention = computed(() => parseCanvasAgentMention(draft.value))
function currentAgentTarget(mention: AgentMention) {
  return agentMentionTarget(
    mention,
    getSessionWorkspace(activeId.value),
    project.rootPath ?? '',
    activeAgentCanvas
  )
}
const agentNotice = computed(() => {
  const mention = agentMention.value
  if (!mention) return ''
  if (mode.value !== 'craft') return t('studio.chat.agents.craftOnly')
  const target = currentAgentTarget(mention)
  if (typeof target === 'string') return agentLabels.value[target]
  return target.kind === 'project'
    ? t('studio.chat.mentionProjectTarget', { project: workspaceLabel.value })
    : t('studio.chat.mentionAgentTarget', {
        agent: canvasAgentLabel(mention.id),
        canvas: target.name
      })
})
const handoffFlow = computed(() => {
  const w = activeWorkflow.value
  const n = w?.nodes.find((n) => n.id === handoffSource.value)
  return w && n ? { ...w, nodes: [n] } : undefined
})
watch(activeId, () => {
  agentHub.value = undefined
  handoffSource.value = undefined
})
function openAgentHub(id?: string) {
  handoffSource.value = id
  agentHub.value = 'clients'
}
function onAgentDetected(row: import('@shared/agentAccountStatus').AgentAccountStatus) {
  if (row.id !== 'gemini') agentModels.value[row.id] = row.models
}
function applyAgentDraft(flow: AgentWorkflow) {
  if (running.value || preparingTask || previewPane.value?.workflowDirty) return
  agentHub.value = undefined
  const sid = activeId.value
  getSessionRuntime(sid).sessionStart = messages.value.length
  messages.value.push(
    { kind: 'user', text: flow.title },
    {
      kind: 'assistant',
      text: t('studio.chat.agentFlowCreated', { count: flow.nodes.length }),
      final: true
    }
  )
  commitMessages([...messages.value])
  receiveWorkflow(sid, flow, true)
}
function showWorkflow() {
  previewPane.value?.openWorkflow()
  previewOpen.value = true
}
function openOrCreateWorkflow() {
  if (activeWorkflow.value) return showWorkflow()
  const input = inputRef.value
  if (!input) return
  if (mode.value !== 'craft') return pushStatus(t('studio.chat.agents.craftOnly'), 'warn')
  input.focus()
  if (!/^\/workflow(?:\s|$)/i.test(draft.value.trim())) {
    window.getSelection()?.collapse(input, 0)
    insertPlainText('/workflow ')
    window.getSelection()?.collapse(input, input.childNodes.length)
  }
  closeSlashMenu()
}
function receiveWorkflow(sid: string, workflow: AgentWorkflow, plan = false) {
  updateSessionById(sid, (session) => {
    if (plan || workflow.id !== session.workflow?.id)
      session.workflowMessage = getSessionRuntime(sid).sessionStart
    session.workflow = workflow
  })
  if (plan && sid === activeId.value)
    void nextTick(() => {
      if (sid === activeId.value) {
        showWorkflow()
        scrollToBottom()
      }
    })
}
async function editWorkflow(id: string, patch: WorkflowPatch) {
  const sid = activeId.value
  const workflow = activeSession.value?.workflow
  if (!workflow || workflowBusy.value) return
  let changed = false
  if (workflow.status === 'running' || workflow.status === 'pausing') {
    changed = await window.studio
      .controlAgentWorkflow({
        sessionId: sid,
        workflowId: workflow.id,
        action: 'edit',
        nodeId: id,
        patch
      })
      .catch(() => false)
  } else {
    const copy: AgentWorkflow = JSON.parse(JSON.stringify(workflow))
    changed = editWorkflowNode(copy, id, patch)
    if (changed) receiveWorkflow(sid, copy)
  }
  if (!changed && sid === activeId.value) pushStatus(t('studio.chat.agentFlowInvalid'), 'warn')
}
async function controlWorkflow(action: WorkflowAction | 'redo', nodeId?: string) {
  const sid = activeId.value
  const workflow = activeSession.value?.workflow
  if (!workflow) return
  if (action === 'redo') {
    if (!nodeId || running.value || preparingTask || previewPane.value?.workflowDirty) return
    const reopened = reopenWorkflow(workflow, nodeId)
    if (reopened) receiveWorkflow(sid, reopened)
    return
  }
  if (action === 'stop') {
    if (workflow.status === 'paused' || workflow.status === 'partial')
      receiveWorkflow(sid, stopWorkflow(workflow))
    else if (workflow.status === 'running' || workflow.status === 'pausing') await onAbort()
    return
  }
  if (action === 'pause') {
    const ok = await window.studio
      .controlAgentWorkflow({ sessionId: sid, workflowId: workflow.id, action })
      .catch(() => false)
    if (!ok) await refreshStatus()
    return
  }
  if (
    !canStartWorkflow(workflow) ||
    running.value ||
    preparingTask ||
    preparingWorkflows.value.has(sid)
  )
    return
  showWorkflow()
  const labels = workflowLabels(locale.value)
  if (previewPane.value?.workflowDirty) return pushStatus(labels.dirty, 'warn')
  if (mode.value !== 'craft') return pushStatus(t('studio.chat.agents.craftOnly'), 'warn')
  if (
    !getSessionWorkspace(sid) &&
    workflow.nodes.some((n) => n.status !== 'completed' && n.agent !== 'pi')
  ) {
    pushStatus(t('studio.chat.agents.needWorkspace'), 'warn')
    return
  }
  const root = project.rootPath ?? ''
  const workspace = getSessionWorkspace(sid)
  const sameWorkspace = fileKey({ path: '', workspace }) === fileKey({ path: '', workspace: root })
  const epoch = project.sessionEpoch
  const before = JSON.stringify(workflow)
  const draft: AgentWorkflow = JSON.parse(before)
  if (action === 'acceptPartial' && !acceptWorkflowPartial(draft)) return
  const current = () =>
    !disposed &&
    sid === activeId.value &&
    epoch === project.sessionEpoch &&
    workspace === getSessionWorkspace(sid) &&
    root === (project.rootPath ?? '') &&
    mode.value === 'craft' &&
    !running.value &&
    !preparingTask &&
    !previewPane.value?.workflowDirty &&
    before === JSON.stringify(activeSession.value?.workflow)
  preparingWorkflows.value.add(sid)
  try {
    const canvas = isSshWorkspace(workspace)
      ? undefined
      : await openWorkflowCanvas(draft, sameWorkspace, current)
    if (!current()) return
    if (typeof canvas === 'string') return pushStatus(labels[canvas], 'warn')
    const selection = selectWorkflowCanvas(draft, canvas)
    if (typeof selection === 'string') return pushStatus(labels[selection], 'warn')
    if (selection && canvas) {
      const confirmed = await promptConfirm({
        title: canvas.requestedAssetId ? labels.useCanvasCopy : labels.shareCanvas,
        message: [
          ...(canvas.requestedAssetId ? [labels.canvasCopyNotice] : []),
          labels.canvasNotice,
          canvas.name + ' · ' + selection.nodes.join(', '),
          ...(!sameWorkspace ? [root + ' → ' + workspace] : []),
          ...selection.recipients
        ].join('\n'),
        confirmLabel: canvas.requestedAssetId ? labels.shareCopyAndRun : labels.shareAndRun
      })
      if (!confirmed || !current()) return
      if (canvas.assetId !== activeAgentCanvas()?.assetId)
        return pushStatus(labels.canvasChanged, 'warn')
    }
    await runTask(labels[action] + ' · ' + workflow.title, {
      sessionId: sid,
      workflow: draft,
      workflowCanvas: selection?.data
    })
  } finally {
    preparingWorkflows.value.delete(sid)
  }
}

function onCompositionEnd(): void {
  composing.value = false
  // 组合结束后再判断 `/` / `@` 触发
  onComposerInput()
}

/** 最近复制成功的消息索引，用于按钮上的“已复制”反馈 */
const copiedIndex = ref<number | null>(null)
let copyTimer: number | null = null

async function copyMessage(index: number, text: string): Promise<void> {
  if (!text) return
  // 走主进程 IPC（clipboard.writeText）优先：navigator.clipboard 依赖文档焦点，易静默失败
  const ok = await copyTextToClipboard(text)
  if (!ok) return
  copiedIndex.value = index
  if (copyTimer !== null) window.clearTimeout(copyTimer)
  copyTimer = window.setTimeout(() => {
    copiedIndex.value = null
  }, 1500)
}

let queueSeq = 0
/** 新一轮发送前置预检/技能展开进行中：防止期间到达的迟到 done/error 事件提前把 running 置回 false */
let preparingTask = false
/** 重发反馈：最近一条加入队列的消息索引 */
const resendIndex = ref<number | null>(null)
let resendTimer: number | null = null

function queuePreview(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim()
  return oneLine.length > 72 ? `${oneLine.slice(0, 72)}…` : oneLine
}

function enqueueSend(
  text: string,
  sourceIndex: number | null = null,
  targetSessionId: string = activeId.value,
  automation = false,
  runModel = modelForRun(getSessionById(targetSessionId)),
  agentTarget?: AgentMentionTarget
): void {
  // 从检查点恢复不带新消息。主进程已在执行时不能将空白任务排到下一轮。
  if (!text.trim()) return
  const queue = targetSessionId ? getSessionRuntime(targetSessionId).sendQueue : sendQueue.value
  queue.push({
    id: ++queueSeq,
    text,
    sourceIndex,
    automation,
    runModel,
    agentTarget,
    forcing: false
  })
  if (!targetSessionId || targetSessionId === activeId.value) {
    scrollToBottom()
  }
}

function removeQueued(id: number): void {
  sendQueue.value = sendQueue.value.filter((item) => item.id !== id)
}

function clearSendQueue(): void {
  sendQueue.value = []
}

/** 一个可选的文本模型（来自任一已启用且带密钥的 provider 的 text 模态） */
type ModelOption = ChatModelChoice & ContextSelection

const modelOptions = ref<ModelOption[]>([])
const defaultModelKey = ref('')
const { currentModel, thinkingLevel, selectModel, selectLevel, modelForRun } = useSessionModels(
  activeSession,
  modelOptions,
  defaultModelKey,
  persistHistory
)

function modelKey(providerId: string, modelId: string): string {
  return `${providerId}::${modelId}`
}

/** 从设置汇总所有可用文本模型，并保留/回退当前选择 */
async function loadModels(): Promise<void> {
  try {
    const settings = await window.studio.getSettings()
    const providers = settings.models?.providers ?? []
    const options: ModelOption[] = []
    for (const p of providers) {
      if (!p.enabled || (!p.apiKey?.trim() && !allowsEmptyApiKey(p))) continue
      const text = modalityConfig(p, 'text')
      const catalog = text.catalog ?? {}
      for (const id of text.selectedModelIds ?? []) {
        if (!id.trim()) continue
        options.push({
          providerId: p.id,
          id,
          key: modelKey(p.id, id),
          levels: getPiThinkingLevels(id, catalog[id]?.capabilities, p.providerKind),
          // 目录只返回 id 的 provider（如 DeepSeek）用内置展示名兜底
          label: catalog[id]?.name?.trim() || providerModelDisplayName(p.providerKind, id),
          providerLabel: p.label || p.providerKind,
          providerKind: p.providerKind,
          baseUrl: p.baseUrl,
          catalog
        })
      }
    }
    modelOptions.value = options

    // 回退：DeepSeek 官方默认 → 该 provider 首个模型 → 全局首个模型
    const ds = providers.find((p) => p.providerKind === 'deepseek' && p.enabled && p.apiKey?.trim())
    const def = ds && modalityConfig(ds, 'text').defaultModelId?.trim()
    defaultModelKey.value =
      options.find((o) => o.providerId === ds?.id && o.id === def)?.key ??
      options.find((o) => o.providerId === ds?.id)?.key ??
      ''
  } catch {
    modelOptions.value = []
  }
}

/** 模型选择下拉的开合状态 */
const modelOpen = ref(false)
const modelDropdownRef = ref<HTMLElement | null>(null)
/** 会话选择下拉的开合状态 */
const sessionOpen = ref(false)
const sessionDropdownRef = ref<HTMLElement | null>(null)
// Focus only the conversation buttons. Enter opens the focused chat via its normal click handler.
function onSessionArrowKey(event: KeyboardEvent, delta: -1 | 1): void {
  const current = event.currentTarget as HTMLButtonElement
  const list = current.closest('ul')
  if (!list) return
  event.preventDefault()
  const items = [...list.querySelectorAll<HTMLButtonElement>('.codex-session-btn')]
  items[items.indexOf(current) + delta]?.focus()
}

function selectSession(id: string): void {
  onSessionChange(id)
  sessionOpen.value = false
}

const currentContext = computed(() => {
  const model = currentModel.value
  if (!model) return
  const toolAlias = mode.value !== 'ask' && ['auto', 'off'].includes(thinkingLevel.value)
  return contextForSelection(model, toolAlias, activeSession.value)
})

// 缺少该模型的实测记录时，按可见历史估算。草稿单独计数，避免每次按键重算整段历史。
const historyTokens = computed(() => {
  const reported = currentContext.value?.used
  if (reported !== undefined) return reported
  const parts: string[] = []
  for (const m of messages.value) {
    if (m.kind === 'user') parts.push(m.text)
    if (m.kind === 'assistant') parts.push(m.text, m.reasoning ?? '')
    if (m.kind === 'tool') parts.push(m.args ?? '', m.output ?? m.detail ?? '')
  }
  return estimateTokenCount(parts.filter(Boolean).join('\n'))
})
const contextUsed = computed(() => historyTokens.value + estimateTokenCount(draft.value))
const usageRatio = computed(() => contextRatio(contextUsed.value, currentContext.value?.total))
const ringPct = computed(() => `${Math.min(1, usageRatio.value) * 100}%`)
const contextUsageText = computed(() => {
  const model = currentModel.value
  const context = currentContext.value
  if (!model || !context) return ''
  const used = contextUsed.value.toLocaleString()
  const estimate = (context.estimated && contextUsed.value > 0) || draft.value.length > 0
  const label = t(estimate ? 'studio.chat.contextEstimate' : 'studio.chat.contextUsage')
  const pct = (usageRatio.value * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })
  const detail = context.total
    ? `${used} / ${context.total.toLocaleString()} tokens · ${pct}%`
    : `${used} tokens · ${t('studio.chat.contextUnknown')}`
  return `${model.providerLabel} · ${context.modelId}\n${label} ${detail}`
})

/**
 * 防抖落盘历史会话：消息与上下文用量共用同一个窗口。
 * 流式期间工具卡状态频繁更新、每轮 LLM 请求又各上报一次 context，避免高频写 localStorage。
 */
function scheduleHistoryPersist(): void {
  if (historyTimer !== null) window.clearTimeout(historyTimer)
  historyTimer = window.setTimeout(flushHistory, 400)
}

function flushHistory(): void {
  if (historyTimer !== null) window.clearTimeout(historyTimer)
  historyTimer = null
  if (!activeId.value) return
  commitMessages([...messages.value])
  commitTodos([...sessionTodos.value])
  commitGoal(sessionGoal.value)
  persistHistory()
}

watch(messages, scheduleHistoryPersist, { deep: true })

let stopEvent: (() => void) | null = null
let stopBotCommands: (() => void) | undefined
let stopWorkflowModels: (() => void) | undefined
let stopActivity: (() => void) | null = null
/** 订阅 ASSET_REMOVED 的清理器：用户在资产库面板 / MCP 删除资产时回退「已保存」状态 */
let stopAssetRemoved: (() => void) | null = null
/** 本次任务在消息数组中的起点：状态更新只作用于该索引之后的工具卡，避免跨任务误更新重名卡 */
let sessionStart = 0
/** 本轮产物扫盘基线：发送前记录时刻，运行结束后只收这之后落盘的 Output / Cache 媒体 */
let roundStartAt = 0

/** 在当前会话范围内按 key 查找已渲染的工具卡（返回响应式代理，可原地更新状态） */
function findToolByKey(key: string): (ChatMsg & { kind: 'tool' }) | undefined {
  const list = messages.value
  for (let i = list.length - 1; i >= sessionStart; i--) {
    const m = list[i]
    if (m.kind === 'tool' && m.key === key) return m
  }
  return undefined
}

const ready = computed(
  () => !!status.value?.nodeOk && !!status.value?.mcpRunning && !!status.value?.hasDeepseekKey
)
const statusText = computed(() => {
  const s = status.value
  if (!s) return t('studio.chat.checking')
  if (ready.value) return t('studio.chat.ready')
  return s.message ?? t('studio.chat.unavailable')
})
const statusWarn = computed(() => !!status.value && !ready.value)
/** dsh 工作区：优先当前在 Projects 树中选中的项目根目录，其次当前打开的 Studio 工程根目录 */
// The harness status may fall back to the application data folder. Teams need an explicit project.
const agentWorkspace = computed(() => getSessionWorkspace(activeId.value))
const activeTree = computed(() => trees.state(activeId.value, agentWorkspace.value))
const checkingTree = computed(() => trees.busy(activeId.value, agentWorkspace.value))
const isRemoteFolder = computed(() => isSshWorkspace(agentWorkspace.value))
const sshHelp = computed(() => {
  const dir = sshDirectories.value.get(agentWorkspace.value)
  if (!dir) return sshText.value.missing
  return dir.writable ? sshText.value.writeHint : sshText.value.readHint
})
const fileWorkspace = computed(() => {
  if (isRemoteFolder.value) return ''
  if (!agentWorkspace.value || execution.value === 'rsi') return agentWorkspace.value
  const tree = activeTree.value
  if (!tree || (tree.status === 'error' && tree.workspace === tree.source)) return ''
  return tree.workspace
})
const workspace = computed(() =>
  agentWorkspace.value ? fileWorkspace.value : status.value?.workspace?.trim() || ''
)
const skillWorkspace = computed(() => fileWorkspace.value || agentWorkspace.value)
watch(skillWorkspace, () => {
  sessionSkills.value = []
  void refreshSessionSkills()
})
watch(
  [activeId, agentWorkspace],
  ([sessionId, root]) => {
    if (!sessionId || !root || isSshWorkspace(root)) return
    void trees.request({ action: 'status', sessionId, workspace: root })
  },
  { immediate: true }
)

function inspectTree(sessionId = activeId.value): void {
  const root = getSessionWorkspace(sessionId)
  if (sessionId && root && !isSshWorkspace(root))
    void trees.request({ action: 'preview', sessionId, workspace: root })
}

async function mergeTree(revision: string): Promise<void> {
  const sessionId = activeId.value
  const root = agentWorkspace.value
  const tree = activeTree.value
  if (
    !tree ||
    tree.revision !== revision ||
    !canMergeWorktree(
      tree,
      checkingTree.value || isSessionBusy(sessionId) || hasUnsavedTreeFiles(sessionId)
    )
  )
    return
  await trees.request({ action: 'merge', sessionId, workspace: root, revision })
}

const workspaceLabel = computed(() => {
  const custom = activeChatProject.value?.name?.trim()
  if (custom) return custom
  const w = agentWorkspace.value || workspace.value
  if (!w) return ''
  return extractProjectFolderName(w)
})

const previewScope = computed(() =>
  JSON.stringify([project.sessionEpoch, activeChatScope.value, activeId.value, fileWorkspace.value])
)
const { panelRef, columns, previewOpen, resizeColumn, saveColumns, resetColumn } = useChatColumns(
  isChatExpanded,
  () => !!fileWorkspace.value,
  () => !!previewPane.value?.hasTabs,
  () => !!(previewPane.value?.gameActive || previewPane.value?.workflowActive)
)
// Returning to a live workflow reopens its graph. Progress never steals focus from another tab.
watch(previewScope, async () => {
  await nextTick()
  const state = activeWorkflow.value?.status
  if (state === 'running' || state === 'pausing') showWorkflow()
})
async function prepareInteractiveWorkspace() {
  const sessionId = activeId.value
  const root = agentWorkspace.value
  if (!sessionId || !root || isSshWorkspace(root)) return
  const tree = await trees.request({ action: 'prepare', sessionId, workspace: root })
  await nextTick()
  if (sessionId !== activeId.value || root !== agentWorkspace.value) return
  if (tree.status === 'error' || !tree.workspace || tree.status === 'ready') {
    pushStatus(tree.message || treeLabels.value.failed, 'error')
    return
  }
  return tree
}
async function openGameWorkspace(path?: string): Promise<void> {
  if (execution.value !== 'rsi' && !(await prepareInteractiveWorkspace())) return
  previewPane.value?.openGame(path)
  previewOpen.value = true
}
function openStudioGame(path: string): boolean {
  const root = agentWorkspace.value
  if (
    !root ||
    !project.rootPath ||
    !previewPane.value ||
    fileKey({ path: '', workspace: root }) !== fileKey({ path: '', workspace: project.rootPath })
  )
    return false
  const entry = gameEntryPath(path, root)
  if (!entry) return false
  void openGameWorkspace(entry)
  return true
}
function appendGameDraft(text: string): void {
  const input = inputRef.value
  if (!input) return
  input.focus()
  window.getSelection()?.collapse(input, input.childNodes.length)
  insertPlainText((draft.value.trim() ? '\n' : '') + text)
}
function sendGameGoal(text: string): void {
  const canSend =
    !parseCanvasAgentMention(text) &&
    !draft.value.trim() &&
    !running.value &&
    !preparingTask &&
    !hasAgentAttachments() &&
    mode.value === 'craft'
  appendGameDraft(text)
  if (canSend && draft.value.trim() === text.trim()) void onSend()
}
const previewToggleLabel = computed(() => {
  if (previewPane.value?.hasTabs)
    return t(previewOpen.value ? 'studio.chat.previewPane.close' : 'studio.chat.previewPane.show')
  return t(
    previewOpen.value ? 'studio.chat.previewPane.hideFiles' : 'studio.chat.previewPane.showFiles'
  )
})
function closePreviewOverlay(): void {
  if (columns.value.preview.overlay && !previewPane.value?.hasTabs) previewOpen.value = false
}
watch(previewScope, closePreviewOverlay, { flush: 'post' })

function scrollToBottom(): void {
  void nextTick(() => {
    if (listRef.value) listRef.value.scrollTop = listRef.value.scrollHeight
  })
}

/** 消息流超出可视区且未贴底时显示「回到底部」箭头按钮 */
const showScrollToBottom = ref(false)

function isNearChatBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= 48
}

function onChatScroll(): void {
  const el = listRef.value
  if (!el) return
  showScrollToBottom.value = !isNearChatBottom(el)
}

function restoreChatPosition(): void {
  const id = activeId.value
  const rt = getSessionRuntime(id)
  const position = rt.running ? rt.readingPosition : undefined
  showScrollToBottom.value = position !== undefined
  void nextTick(() => {
    const el = listRef.value
    if (!el || activeId.value !== id) return
    el.scrollTop = position ?? el.scrollHeight
    onChatScroll()
  })
}

// The panel can resize before Vue renders the new column widths, so use the last scroll event.
watch(columns, () => {
  if (running.value && !showScrollToBottom.value) scrollToBottom()
})

function scrollToBottomSmooth(): void {
  listRef.value?.scrollTo({ top: listRef.value.scrollHeight, behavior: 'smooth' })
}

/**
 * 显示一条瞬时状态。
 *
 * phase 由调用方按语义给出（或来自主进程事件里的 tone），**不解析文案**：
 * 文案随语言与上游措辞变化，靠关键字归类必然漂移（英文界面还会整片失效）。
 */
function pushStatus(text: string, phase: Exclude<ActivityPhase, 'idle'> = 'waiting'): void {
  if (!text) return
  // 相邻重复的整句直接忽略（错误除外：重复报错也值得让用户看见），避免同一条反复刷新计时
  if (text === activity.value && phase !== 'error') return

  // 相位只降不升：运行中出过的错不会被后续等待类文案盖掉，等它自然过期
  activityPhase.value = activityPhase.value === 'error' && phase !== 'error' ? 'error' : phase
  activity.value = text

  // 定时清除：状态只描述「此刻」，跑完/失败后不该永久占着顶部
  if (activityTimer !== null) window.clearTimeout(activityTimer)
  activityTimer = window.setTimeout(() => {
    activity.value = ''
    activityPhase.value = 'idle'
    activityTimer = null
  }, ACTIVITY_TTL_MS)
}

/** 在对话流末尾展示一条可见状态提示（去重相邻同名提示，避免窄侧栏下顶栏状态被挤没导致“点击无反应”） */
function appendStatusNotice(text: string): void {
  const cleaned = String(text ?? '').trim()
  if (!cleaned) return
  const last = messages.value[messages.value.length - 1]
  if (last?.kind === 'status' && last.text === cleaned) {
    scrollToBottom()
    return
  }
  messages.value.push({ kind: 'status', text: cleaned })
  commitMessages([...messages.value])
  persistHistory()
  scrollToBottom()
}

let statusRefreshSeq = 0

function markSessionStartedInStatus(sessionId?: string): void {
  const sid = (sessionId ?? '').trim()
  if (!sid || !status.value) return
  statusRefreshSeq += 1
  const prev = Array.isArray(status.value.runningSessionIds) ? status.value.runningSessionIds : []
  const nextIds = prev.includes(sid) ? prev : [...prev, sid]
  status.value = {
    ...status.value,
    runningSessionIds: nextIds,
    runningCount: nextIds.length,
    running: true
  }
}

function markSessionStoppedInStatus(sessionId?: string): void {
  const sid = (sessionId ?? '').trim()
  if (!status.value) return
  statusRefreshSeq += 1
  if (sid && Array.isArray(status.value.runningSessionIds)) {
    const nextIds = status.value.runningSessionIds.filter((id) => id !== sid)
    status.value = {
      ...status.value,
      runningSessionIds: nextIds,
      runningCount: nextIds.length,
      running: nextIds.length > 0
    }
  } else if (!sid) {
    status.value = {
      ...status.value,
      runningSessionIds: [],
      runningCount: 0,
      running: false
    }
  }
}

/** 重新拉取 harness 状态；失败时保留上一次状态，不影响会话本身 */
async function refreshStatus(): Promise<void> {
  const reqSeq = ++statusRefreshSeq
  try {
    const fresh = await window.studio.getHarnessStatus()
    if (reqSeq !== statusRefreshSeq) return
    status.value = fresh
    const now = Date.now()
    const runningSet = new Set(fresh?.runningSessionIds ?? [])
    for (const { sessionId, workflow } of fresh.workflows ?? [])
      receiveWorkflow(sessionId, workflow)
    for (const sid of runningSet) {
      if (!sid) continue
      const rt = getSessionRuntime(sid)
      if (now >= rt.abortIgnoreUntil) {
        if (!rt.running) {
          rt.running = true
          rt.unreadDone = false
          rt.justFinished = false
        }
      }
    }
    if (Array.isArray(fresh?.runningSessionIds)) {
      const preparingIds: string[] = []
      for (const [sid, rt] of Object.entries(sessionRuntimes)) {
        if (sid === '__default__') continue
        if (rt.preparingTask) {
          preparingIds.push(sid)
        } else if (rt.running && !runningSet.has(sid)) {
          rt.running = false
        }
      }
      if (preparingTask && activeId.value && !preparingIds.includes(activeId.value)) {
        preparingIds.push(activeId.value)
      }
      // 重启/切工程/主进程空闲对账：收敛所有非运行中会话遗留的「执行中」工具卡与未决定审批卡
      const keepRunningIds = new Set<string>([...runningSet, ...preparingIds])
      canvasEffects.reconcile(keepRunningIds)
      const activeToolKeys = getActiveMcpToolKeys()
      if (activeId.value && !keepRunningIds.has(activeId.value)) {
        if (settleActiveMessages(0, 'error')) {
          getSessionRuntime(activeId.value).waitingInput = hasUnansweredPromptOrApproval(
            messages.value
          )
        }
      }
      reconcileStaleRunningSessions(keepRunningIds, {
        fallbackToolState: 'error',
        activeToolKeys
      })
    }
    const activeRt = getSessionRuntime(activeId.value)
    if (
      isSessionRunningInMain(activeId.value) &&
      !running.value &&
      now >= activeRt.abortIgnoreUntil
    ) {
      running.value = true
    }
  } catch {
    // 状态刷新失败不影响会话本身：保留上一次状态
  }
}

function appendAssistantDelta(list: ChatMsg[], rt: SessionRuntime, text: string): void {
  if (text) rt.replyChars = (rt.replyChars ?? 0) + Array.from(text).length
  appendRunDelta(list, text)
}

function handleBackgroundHarnessEvent(targetSid: string, event: HarnessEvent): void {
  const rt = getSessionRuntime(targetSid)
  const inAbortCooldown = !rt.running && !rt.preparingTask && Date.now() < rt.abortIgnoreUntil
  switch (event.type) {
    case 'assistant': {
      if (inAbortCooldown) return
      if (!rt.running) rt.running = true
      updateSessionById(targetSid, (session) => {
        appendAssistantDelta(session.messages, rt, event.text)
      })
      break
    }
    case 'status':
      if (!running.value && event.tone === 'error') {
        pushStatus(event.text, 'error')
      }
      break
    case 'tool': {
      if (event.state === 'start' && inAbortCooldown) return
      if (event.state === 'start' && !rt.running) rt.running = true
      updateSessionById(targetSid, (session) => {
        applyChatToolEvent(session.messages, rt.sessionStart, event, rt.stageTitle)
      })
      if (event.name === 'skill') markSkillLoaded(event.detail)
      if (event.state === 'done' && /skill_(install|uninstall)$/i.test(event.name)) {
        void refreshSessionSkills()
        void refreshInstalledWorkflows()
      }
      break
    }
    case 'context':
      commitContextUsed(event.used, targetSid, event)
      break
    case 'todo':
      commitTodos(event.todos ?? [], targetSid)
      break
    case 'goal':
      commitGoal(event.goal, targetSid)
      break
    case 'present': {
      const key = `present:${event.callId}`
      updateSessionById(targetSid, (session) => {
        const existing = session.messages.find(
          (m): m is ChatMsg & { kind: 'present' } => m.kind === 'present' && m.key === key
        )
        if (existing) {
          existing.files = event.files
          existing.turn = event.turn
        } else {
          session.messages.push({
            kind: 'present',
            key,
            callId: event.callId,
            turn: event.turn,
            files: event.files
          })
        }
      })
      break
    }
    case 'schedule':
      rt.schedules = event.schedules ?? []
      break
    case 'steered':
      break
    case 'sandbox_blocked': {
      if (inAbortCooldown) return
      if (!sessionSandboxRestricted(targetSid) || rt.mode === 'ask') return
      updateSessionById(targetSid, (session) => {
        const list = session.messages
        for (let i = list.length - 1; i >= rt.sessionStart; i--) {
          const m = list[i]
          if (m?.kind === 'user') break
          if (m?.kind === 'sandbox-blocked') return
          if (
            m?.kind === 'approval' &&
            !m.expired &&
            (m.decision === null || m.decision === undefined)
          ) {
            return
          }
        }
        const cleanTool = event.toolName?.trim()
        const cleanReason = event.detail?.trim()
        list.push({
          kind: 'sandbox-blocked',
          id: `sbx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          ...(cleanTool && cleanTool !== 'tool' ? { toolName: cleanTool } : {}),
          ...(cleanReason ? { reason: cleanReason } : {}),
          decision: null
        })
        rt.waitingInput = true
      })
      break
    }
    case 'subagent':
      rt.subagents = event.subagents ?? []
      break
    case 'canvas-event':
      rt.latestCanvasEvent = event.event
      break
    case 'final':
      updateSessionById(targetSid, (session) => {
        setRunAnswer(session.messages, rt.sessionStart, event.text, event.runId)
      })
      break
    case 'done':
      rt.lastRoundOutcome = event.aborted ? 'idle' : 'success'
      if (!rt.preparingTask) {
        rt.running = false
        markSessionStoppedInStatus(targetSid)
        endSessionCanvasEffects(targetSid, event.aborted ? 'aborted' : 'success')
      }
      rt.unreadDone = true
      updateSessionById(targetSid, (session) => {
        finishRun(
          session.messages,
          rt.sessionStart,
          event.aborted ? 'stopped' : 'success',
          event.runId
        )
        const reconciled = reconcileStaleSessionMessages(session.messages, {
          fromIndex: rt.sessionStart,
          fallbackToolState: 'done',
          activeToolKeys: getActiveMcpToolKeys()
        })
        if (reconciled.changed) {
          session.messages = reconciled.messages
        }
        for (const msg of session.messages) {
          if (msg.kind === 'approval' && (msg.decision === null || msg.decision === undefined)) {
            msg.expired = true
          }
        }
        rt.waitingInput = hasUnansweredPromptOrApproval(session.messages)
      })
      void captureGitChanges(targetSid, rt)
      void refreshStatus()
      void refreshSessionSkills()
      void refreshInstalledWorkflows()
      void drainSessionQueue(targetSid)
      break
    case 'error': {
      rt.lastRoundOutcome = 'error'
      if (!rt.preparingTask) {
        rt.running = false
        markSessionStoppedInStatus(targetSid)
        endSessionCanvasEffects(targetSid, 'error')
      }
      rt.unreadDone = true
      const errMsg = (event.message ?? '').trim()
      updateSessionById(targetSid, (session) => {
        finishRun(session.messages, rt.sessionStart, 'error', event.runId, errMsg)
        const reconciled = reconcileStaleSessionMessages(session.messages, {
          fromIndex: rt.sessionStart,
          fallbackToolState: 'error',
          activeToolKeys: getActiveMcpToolKeys()
        })
        if (reconciled.changed) {
          session.messages = reconciled.messages
        }
        for (const msg of session.messages) {
          if (msg.kind === 'approval' && (msg.decision === null || msg.decision === undefined)) {
            msg.expired = true
          }
        }
        if (errMsg) {
          for (let i = session.messages.length - 1; i >= rt.sessionStart; i--) {
            const m = session.messages[i]
            if (
              m?.kind === 'tool' &&
              (m.key === 'tool:pi-agent' || m.key === 'tool:dsh-agent') &&
              !m.detail
            ) {
              m.detail = errMsg
              break
            }
          }
        }
        rt.waitingInput = hasUnansweredPromptOrApproval(session.messages)
      })
      void refreshStatus()
      void drainSessionQueue(targetSid)
      break
    }
  }
}

function onHarnessEvent(event: HarnessEvent): void {
  const targetSid = (event.sessionId ?? '').trim()
  const owner = getSessionRuntime(targetSid || activeId.value)
  if (event.type === 'prompt_expired') {
    const expire = (list: ChatMsg[]) => {
      const prompt = list.find((m) => m.kind === 'prompt' && m.requestId === event.requestId)
      if (prompt?.kind === 'prompt' && prompt.answered == null) prompt.expired = true
      owner.waitingInput = hasUnansweredPromptOrApproval(list)
    }
    if (targetSid && targetSid !== activeId.value)
      updateSessionById(targetSid, (session) => expire(session.messages))
    else {
      expire(messages.value)
      scheduleHistoryPersist()
    }
    return
  }
  if (event.type === 'done' || event.type === 'error') owner.runId = undefined
  else if (event.runId && event.type !== 'steered' && event.type !== 'status')
    owner.runId = event.runId
  if (event.type === 'workflow-plan' || event.type === 'workflow-state') {
    if (targetSid && event.type === 'workflow-plan')
      getSessionRuntime(targetSid).suggestion = undefined
    if (targetSid) receiveWorkflow(targetSid, event.workflow, event.type === 'workflow-plan')
    return
  }
  const rt = owner
  if ((event.type === 'done' || event.type === 'error') && !rt.preparingTask && !rt.rsi)
    inspectTree(targetSid || activeId.value)
  if (rt.running && !rt.rsi && (!rt.agents || rt.canvasAgent)) canvasEffects.onEvent(event)
  if (event.type === 'reasoning') return
  if (rt.running || rt.liveShells.size) updateLiveShells(rt.liveShells, event)
  if (event.type === 'shell_progress') return
  if (event.type === 'todo')
    rt.stageTitle = event.todos
      ?.find((item) => item.status === 'in_progress')
      ?.content.trim()
      .slice(0, 160)
  if (event.type === 'progress_note') {
    rt.replyChars = 0
    if (targetSid && targetSid !== activeId.value) {
      updateSessionById(targetSid, (session) => {
        recordProgress(session.messages, rt.sessionStart, event.text, event.runId)
      })
    } else {
      recordProgress(messages.value, sessionStart, event.text, event.runId)
      if (!showScrollToBottom.value) scrollToBottom()
    }
    return
  }
  if (event.type === 'rsi_output') {
    if (rt.running && rt.rsi) rt.rsiChars = event.chars
    return
  }
  if (event.type === 'goal' || event.type === 'error' || event.type === 'done') rt.rsiChars = 0
  if (event.type === 'done' && rt.suggestion && !rt.suggestion.runId) {
    rt.suggestion =
      event.aborted || rt.sendQueue.length
        ? undefined
        : { runId: event.runId, text: event.nextPrompt }
  }
  if (['tool_preview', 'tool', 'done', 'error', 'final'].includes(event.type)) rt.replyChars = 0
  // 参数生成阶段只提供短暂的进度提示，不创建工具记录，也不参与用量估算。
  if (event.type === 'tool_preview') {
    rt.toolPreview = rt.running && event.name ? event : undefined
    return
  }
  if (
    (event.type === 'tool' && event.state === 'start' && !event.parentId) ||
    event.type === 'done' ||
    event.type === 'error' ||
    event.type === 'final'
  )
    rt.toolPreview = undefined
  if (targetSid && targetSid !== activeId.value) {
    handleBackgroundHarnessEvent(targetSid, event)
    return
  }
  const effectiveSid = targetSid || activeId.value
  const inAbortCooldown =
    !running.value && !preparingTask && !rt.preparingTask && Date.now() < rt.abortIgnoreUntil
  switch (event.type) {
    case 'assistant':
      if (inAbortCooldown) return
      if (!running.value) running.value = true
      appendAssistantDelta(messages.value, rt, event.text)
      if (!showScrollToBottom.value) scrollToBottom()
      break
    case 'status':
      // 相位由主进程给出（见 HarnessEvent.tone），这里不解析文案
      pushStatus(event.text, event.tone ?? 'waiting')
      break
    case 'tool': {
      if (event.state === 'start' && inAbortCooldown) return
      if (event.state === 'start' && !running.value) running.value = true
      if (event.state === 'start' && !rt.rsi && !rt.agents) {
        checkRecentAssistantSandboxBlock()
      }
      applyChatToolEvent(messages.value, sessionStart, event, rt.stageTitle)
      if (event.state !== 'start') scheduleHistoryPersist()
      // 技能命中依据：skill 工具调用时在技能调试视图中标记「已加载」
      if (event.name === 'skill') markSkillLoaded(event.detail)
      if (event.state === 'done' && /skill_(install|uninstall)$/i.test(event.name)) {
        void refreshSessionSkills()
        void refreshInstalledWorkflows()
      }
      if (!showScrollToBottom.value) scrollToBottom()
      break
    }
    case 'context':
      commitContextUsed(event.used, undefined, event)
      scheduleHistoryPersist()
      break
    case 'todo':
      sessionTodos.value = event.todos ?? []
      scheduleHistoryPersist()
      break
    case 'goal': {
      // The goal bar changes the list height. Follow it only if the user was already at the bottom.
      const follow = listRef.value && isNearChatBottom(listRef.value)
      sessionGoal.value = event.goal
      if (event.goal?.phase === 'active') {
        goalDismissed.value = false
      }
      if (event.goal?.persistent) {
        commitGoal(event.goal)
        persistHistory()
      }
      if (follow) scrollToBottom()
      scheduleHistoryPersist()
      break
    }
    case 'present': {
      const key = `present:${event.callId}`
      const existing = messages.value.find(
        (m): m is ChatMsg & { kind: 'present' } => m.kind === 'present' && m.key === key
      )
      if (existing) {
        existing.files = event.files
        existing.turn = event.turn
      } else {
        messages.value.push({
          kind: 'present',
          key,
          callId: event.callId,
          turn: event.turn,
          files: event.files
        })
      }
      scrollToBottom()
      scheduleHistoryPersist()
      break
    }
    case 'schedule':
      sessionSchedules.value = event.schedules ?? []
      rt.schedules = [...sessionSchedules.value]
      break
    case 'steered':
      pushStatus(t('studio.chat.steeredStatus'), 'waiting')
      break
    case 'sandbox_blocked':
      if (!inAbortCooldown) {
        pushSandboxBlockedPrompt(event.toolName, event.detail)
      }
      break
    case 'subagent':
      rt.subagents = event.subagents ?? []
      break
    case 'canvas-event':
      latestCanvasEvent.value = event.event
      rt.latestCanvasEvent = event.event
      break
    case 'final':
      setRunAnswer(messages.value, sessionStart, event.text, event.runId)
      checkRecentAssistantSandboxBlock()
      break
    case 'done':
      finishRun(messages.value, sessionStart, event.aborted ? 'stopped' : 'success', event.runId)
      if (!showScrollToBottom.value) scrollToBottom()
      lastRoundOutcome.value = event.aborted ? 'idle' : 'success'
      rt.lastRoundOutcome = lastRoundOutcome.value
      rt.justFinished = true
      if (!preparingTask && !rt.preparingTask) {
        running.value = false
        rt.running = false
        markSessionStoppedInStatus(targetSid || activeId.value)
        endSessionCanvasEffects(targetSid || activeId.value, event.aborted ? 'aborted' : 'success')
      }
      void refreshStatus()
      checkRecentAssistantSandboxBlock()
      // 本轮结束：未决定的审批请求已随主进程丢弃，卡片标记失效（未放行）；兜底收敛本轮残余「执行中」工具卡
      settleActiveMessages(sessionStart, 'done')
      expirePendingApprovals()
      rt.waitingInput = hasUnansweredPromptOrApproval(messages.value)
      // 运行结束：采集本轮 git 变更（有改动才追加预览卡）
      void captureGitChanges(effectiveSid, rt)
      // 同时扫本轮直接落盘的产物（Output / Cache 下的媒体），逐条追加产物卡
      if (!rt.rsi && !rt.agents) void captureRoundOutputs()
      // 同步刷新已安装技能清单（本轮对话可能安装了 GitHub 或市场技能）
      void refreshSessionSkills()
      void refreshInstalledWorkflows()
      break
    case 'error': {
      finishRun(messages.value, sessionStart, 'error', event.runId, event.message)
      if (!showScrollToBottom.value) scrollToBottom()
      lastRoundOutcome.value = 'error'
      rt.lastRoundOutcome = 'error'
      pushStatus(event.message, 'error')
      if (!preparingTask && !rt.preparingTask) {
        running.value = false
        rt.running = false
        markSessionStoppedInStatus(targetSid || activeId.value)
        endSessionCanvasEffects(targetSid || activeId.value, 'error')
      }
      void refreshStatus()
      settleActiveMessages(sessionStart, 'error')
      expirePendingApprovals()
      rt.waitingInput = hasUnansweredPromptOrApproval(messages.value)
      const errMsg = (event.message ?? '').trim()
      if (errMsg) {
        const agentCard = findToolByKey('tool:pi-agent') ?? findToolByKey('tool:dsh-agent')
        if (agentCard) {
          agentCard.state = 'error'
          if (!agentCard.detail) {
            agentCard.detail = errMsg
          }
          commitMessages([...messages.value])
          scheduleHistoryPersist()
        }
      }
      // 失败前可能已经有产物落盘：同样扫一遍，别让「跑到一半报错」这一轮彻底没有卡
      if (!rt.rsi && !rt.agents) void captureRoundOutputs()
      break
    }
  }
}

/** 控制动作绑定到当前目标 ID，切换会话后不会把返回值写入另一条对话。 */
async function onControlGoal(
  action: 'pause' | 'resume' | 'complete' | 'end',
  budget?: RsiBudget
): Promise<void> {
  const sid = activeId.value
  const goal = sessionGoal.value
  if (!goal || !sid) return
  if (action === 'end') rsiPage.value = null
  const pause = pausedRsiBudget(goal)
  if (budget && (!pause || !validRsiExtension(pause.config, pause.progress, budget))) return
  if (goal.persistent && action === 'resume' && goal.id) {
    if (mode.value !== 'craft') {
      pushStatus(t('studio.chat.persistentCraftOnly'), 'warn')
      return
    }
    if (running.value) return
    if (pause && !budget) {
      rsiPage.value = 'budget'
      return
    }
    rsiPage.value = null
    const team = goal.resumeOptions?.agents
    const config =
      goal.resumeOptions?.rsi ??
      (goal.rsi ? (team ? activeSession.value?.agentRsi : activeSession.value?.rsi) : undefined)
    if (goal.rsi && !config) {
      pushStatus(t('studio.chat.persistentResumeFailed'), 'error')
      return
    }
    // A resumed RSI task has its own locked configuration. Never copy a raised cap to future tasks.
    if (!config && (!activeSession.value?.persistentMode || execution.value === 'rsi')) {
      updateSessionById(sid, (session) => {
        session.persistentMode = true
        delete session.rsi
      })
    }
    await runTask('', {
      sessionId: sid,
      resume: { id: goal.id, reason: 'manual', rsi: config, budget, agents: team }
    })
    return
  }
  try {
    const result = await window.studio.controlHarnessGoal({
      sessionId: sid,
      goalId: goal.id,
      action
    })
    if (!result.ok) throw new Error(result.error || t('studio.chat.persistentResumeFailed'))
    if (activeId.value !== sid || sessionGoal.value?.id !== goal.id) return
    sessionGoal.value = result.goal ?? null
    commitGoal(sessionGoal.value)
    persistHistory()
  } catch (error) {
    if (activeId.value === sid)
      pushStatus(error instanceof Error ? error.message : String(error), 'error')
  }
}

/** 只在打开原工程后核对显式启用了持续模式的会话。主进程保存的目标状态优先于 UI 的历史副本。 */
let subscribed = false
let restoreGeneration = 0
async function restorePersistentGoals(): Promise<void> {
  const generation = ++restoreGeneration
  if (!subscribed) return
  const scope = activeChatScope.value
  const candidates = sessions.value.filter(
    (session) => (session.persistentMode && ready.value) || session.goal?.resumeOptions?.agents
  )
  for (const { id } of candidates) {
    if (generation !== restoreGeneration || activeChatScope.value !== scope) return
    const rt = getSessionRuntime(id)
    if (rt.running || rt.preparingTask || isSessionRunningInMain(id)) continue
    try {
      const result = await window.studio.controlHarnessGoal({ sessionId: id, action: 'status' })
      if (generation !== restoreGeneration || activeChatScope.value !== scope) return
      if (!result.ok || rt.running || rt.preparingTask || !getSessionById(id)) continue
      const goal = result.goal
      if (!goal?.persistent || !goal.id) continue
      if (activeId.value === id) sessionGoal.value = goal
      commitGoal(goal, id)
      persistHistory()
      if (
        mode.value !== 'craft' ||
        goal.resumeOptions?.agents ||
        !canAutoResume(getSessionById(id), goal)
      )
        continue
      await runTask('', { sessionId: id, resume: { id: goal.id, reason: 'auto' } })
    } catch {
      if (activeId.value === id) pushStatus(t('studio.chat.persistentResumeFailed'), 'warn')
    }
  }
}
watch([activeChatScope, ready], () => void restorePersistentGoals(), { flush: 'post' })

/** 取消会话定时提醒 */
async function onCancelSchedule(scheduleId: string): Promise<void> {
  if (typeof window.studio?.deleteHarnessSchedule === 'function') {
    await window.studio
      .deleteHarnessSchedule({
        scheduleId,
        ...(activeId.value ? { sessionId: activeId.value } : {})
      })
      .catch(() => undefined)
  }
  sessionSchedules.value = sessionSchedules.value.map((item) =>
    item.id === scheduleId ? { ...item, status: 'deleted' } : item
  )
}

async function previewChatFile(
  path: string,
  root = workspace.value,
  range?: ChatPreviewFile['range']
): Promise<void> {
  if (!path.trim() || (agentWorkspace.value && !root)) return
  const opening = previewPane.value?.openFile({ path, workspace: root, range })
  previewOpen.value = true
  await opening
}

function previewChanges(msg: Extract<ChatMsg, { kind: 'changes' }>): void {
  if (!workspace.value) return
  previewPane.value?.openChanges({
    id: msg.key,
    workspace: workspace.value,
    files: msg.files,
    at: msg.at,
    branch: msg.branch
  })
  previewOpen.value = true
}

function previewAsset(path: string): void {
  void previewChatFile(path, project.rootPath || workspace.value)
}

async function openPreviewInWorkbench(file: ChatPreviewFile): Promise<void> {
  if (agentWorkspace.value && execution.value !== 'rsi') {
    const tree = await prepareInteractiveWorkspace()
    if (!tree) return
    if (tree.workspace !== tree.source) {
      const path = editorWorktreePath(file.path, tree.source, tree.workspace)
      if (!path) return pushStatus(treeLabels.value.outside, 'warn')
      return onOpenPresentFile(path, false, undefined, true, tree.workspace)
    }
  }
  return onOpenPresentFile(file.path, false, undefined, true)
}

/** The dedicated workbench action leaves fullscreen only after the file opens. */
async function onOpenPresentFile(
  filePath: string,
  revealInFolder = false,
  caption?: string,
  inWorkbench = false,
  worktreeRoot?: string
): Promise<void> {
  if (isRemoteFolder.value) return pushStatus(sshText.value.unavailable, 'warn')
  const cleanedPath = String(filePath ?? '').trim()
  if (!cleanedPath || typeof window.studio?.openHarnessFile !== 'function') return
  if (!revealInFolder && !inWorkbench) {
    return previewChatFile(cleanedPath)
  }
  const extraWorkspaces = chatProjectTree.value
    .map((g) => g.rootPath?.trim())
    .filter((p): p is string => Boolean(p))

  if (revealInFolder) {
    const res = await window.studio
      .openHarnessFile({
        path: cleanedPath,
        workspace: workspace.value,
        extraWorkspaces,
        revealInFolder: true,
        mode: 'reveal'
      })
      .catch((err): OpenHarnessFileResult => ({
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      }))
    if (!res?.ok && res?.error) {
      pushStatus(res.error, 'error')
    }
    return
  }

  // 在工作区打开：若匹配当前 Studio 工程内具备专用编辑器的资产（画布/剧本/世界观/节拍/导演台），直接打开对应资产编辑器
  const normInput = cleanedPath.replace(/\\/g, '/').toLowerCase()
  const projRootNorm = (project.rootPath ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase()
  const matchedAsset = project.assets.find((a) => {
    const rel = (a.relativePath ?? '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
    if (!rel) return false
    if (rel === normInput) return true
    if (projRootNorm && `${projRootNorm}/${rel}` === normInput) return true
    return false
  })
  if (
    !worktreeRoot &&
    matchedAsset &&
    ((inWorkbench && ['model', 'model3d'].includes(matchedAsset.type)) ||
      (workspaceStore.canOpenEditorForAssetId(matchedAsset.id) &&
        ['canvas', 'screenplay', 'world', 'beat', 'director'].includes(matchedAsset.type)))
  ) {
    workspaceStore.openEditorForAssetId(matchedAsset.id)
    if (inWorkbench && isChatExpanded.value) showWorkspace()
    return
  }

  const sessionId = activeId.value
  const res = await window.studio
    .openHarnessFile(
      worktreeRoot
        ? { path: cleanedPath, workspace: worktreeRoot, mode: 'preview' }
        : { path: cleanedPath, workspace: workspace.value, extraWorkspaces, mode: 'read' }
    )
    .catch((err): OpenHarnessFileResult => ({
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }))

  if (sessionId !== activeId.value) return
  if (!res?.ok || !res.absPath) {
    if (res?.error) {
      pushStatus(res.error, 'error')
    }
    return
  }

  workspaceStore.openWorkspaceFile({
    absPath: res.absPath,
    worktreeRoot,
    fileName: res.fileName || assetFileName(res.absPath),
    ext: res.ext || '',
    kind: res.kind || 'text',
    content: res.content,
    mediaUrl: res.mediaUrl,
    sizeBytes: res.sizeBytes,
    caption
  })
  if (inWorkbench && isChatExpanded.value) showWorkspace()
}

/** 导出指定会话或当前会话为 dsh .zip 归档包 */
async function onExportSessionById(sessionId?: string): Promise<void> {
  const sid = (sessionId ?? activeSession.value?.id ?? '').trim()
  if (!sid || exportBusy.value || typeof window.studio?.exportHarnessSession !== 'function') return
  exportBusy.value = true
  try {
    const res = await window.studio.exportHarnessSession({ sessionId: sid })
    if (res.canceled) return
    if (res.ok && res.path) {
      pushStatus(`${t('studio.chat.exportSuccess')}: ${res.path}`, 'waiting')
    } else {
      pushStatus(res.error ?? t('studio.chat.exportEmpty'), 'error')
    }
  } catch (err) {
    pushStatus(err instanceof Error ? err.message : String(err), 'error')
  } finally {
    exportBusy.value = false
  }
}

/** 左侧栏 Automations 入口：打开/收起 Codex 风格定时任务创建与管理视图 */
function onClickSidebarAutomations(): void {
  automationsViewOpen.value = !automationsViewOpen.value
  if (automationsViewOpen.value) {
    closePreviewOverlay()
    if (!automationDraft.modelId && currentModel.value) {
      automationDraft.modelId = currentModel.value.key
    }
    if (!automationDraft.title.trim()) {
      automationDraft.title = t('studio.chat.automationUntitled')
    }
    void nextTick(() => automationTitleInputRef.value?.focus())
  }
}

function onCancelAutomationEditor(): void {
  automationTimeDropdownOpen.value = false
  automationsViewOpen.value = false
}

function scrollAutomationTimeDropdownToActive(): void {
  void nextTick(() => {
    const listEl = automationTimeListRef.value
    if (!listEl) return
    const normalized = normalizeTimeOfDay(automationDraft.timeOfDay, '09:00')
    const [targetH] = normalized.split(':')
    const exactEl = listEl.querySelector<HTMLElement>(`[data-time-slot="${normalized}"]`)
    const fallbackEl =
      exactEl ?? listEl.querySelector<HTMLElement>(`[data-time-slot="${targetH}:00"]`)
    if (fallbackEl && typeof fallbackEl.scrollIntoView === 'function') {
      fallbackEl.scrollIntoView({ block: 'center' })
    }
  })
}

function openAutomationTimeDropdown(): void {
  automationTimeDropdownOpen.value = true
  scrollAutomationTimeDropdownToActive()
}

function toggleAutomationTimeDropdown(): void {
  automationTimeDropdownOpen.value = !automationTimeDropdownOpen.value
  if (automationTimeDropdownOpen.value) {
    scrollAutomationTimeDropdownToActive()
  }
}

function selectAutomationTimeSlot(slotValue: string): void {
  automationDraft.timeOfDay = normalizeTimeOfDay(slotValue, '09:00')
  automationTimeDropdownOpen.value = false
}

function onBlurAutomationTimeInput(): void {
  automationDraft.timeOfDay = normalizeTimeOfDay(automationDraft.timeOfDay, '09:00')
  automationTimeDropdownOpen.value = false
}

function onCommitAutomationTimeInput(): void {
  automationDraft.timeOfDay = normalizeTimeOfDay(automationDraft.timeOfDay, '09:00')
  automationTimeDropdownOpen.value = false
}

function formatAutomationFrequencySummary(item: ChatAutomationItem): string {
  const tz = localTimezoneLabel.value
  const timeText = formatTimeOfDay24h(item.timeOfDay)
  switch (item.frequency) {
    case 'every_day':
      return `${t('studio.chat.automationFreqEveryDay')} ${t('studio.chat.automationAtLabel')} ${timeText} ${tz}`
    case 'weekdays':
      return `${t('studio.chat.automationFreqWeekdays')} ${t('studio.chat.automationAtLabel')} ${timeText} ${tz}`
    case 'every_monday':
      return `${t('studio.chat.automationFreqEveryMonday')} ${t('studio.chat.automationAtLabel')} ${timeText} ${tz}`
    case 'every_hour':
      return t('studio.chat.automationFreqEveryHour')
    case 'every_30m':
      return t('studio.chat.automationFreqEvery30m')
  }
}

function onCreateAutomation(): void {
  const instructions = automationDraft.instructions.trim()
  if (!instructions) return
  const normalizedTime = normalizeTimeOfDay(automationDraft.timeOfDay, '09:00')
  automationDraft.timeOfDay = normalizedTime
  automationTimeDropdownOpen.value = false
  const created = createChatAutomation({
    title: automationDraft.title.trim() || t('studio.chat.automationUntitled'),
    modelId: automationDraft.modelId || currentModel.value?.key,
    frequency: automationDraft.frequency,
    timeOfDay: normalizedTime,
    instructions,
    projectScope: activeChatScope.value
  })
  if (!created) return
  automationDraft.title = t('studio.chat.automationUntitled')
  automationDraft.instructions = ''
  pushStatus(t('studio.chat.automationCreatedStatus', { title: created.title }), 'waiting')
}

function onRunAutomationItemNow(item: ChatAutomationItem): void {
  if (running.value || preparingTask) return
  markAutomationTriggered(item.id)
  automationsViewOpen.value = false
  const targetScope = item.projectScope?.trim() || currentProjectChatScope.value
  if (targetScope && targetScope !== activeChatScope.value) {
    saveCurrentActiveSessionState()
    persistHistory()
    loadHistory(targetScope)
    loadActiveMessages()
  }
  pushStatus(t('studio.chat.automationTriggeredStatus', { title: item.title }), 'waiting')
  void runTask(item.instructions, {
    automation: true,
    runModel: modelForRun(activeSession.value, item.modelId)
  })
}

function checkDueAutomations(): void {
  // 启动时 MCP 可能晚于聊天面板就绪。仅在待恢复的工程中重新检查。
  if (
    !ready.value &&
    sessions.value.some((s) => s.persistentMode && s.goal?.persistent && s.goal.phase === 'active')
  ) {
    void refreshStatus()
  }
  if (running.value) return
  const now = Date.now()
  const due = chatAutomations.value.find((item) => item.enabled && now >= item.nextRunAt)
  if (due) {
    onRunAutomationItemNow(due)
  }
}

/**
 * 会话回退或分叉（Rewind / Fork）：
 * 计算该条用户消息属于第几个 user 轮次（keepTurns），
 * 调用主进程对底层 dsh .jsonl.zstd 会话日志做截断或克隆分叉，并同步前端消息流。
 */
async function onRewindAtMessage(msgIndex: number, fork: boolean): Promise<void> {
  const sid = activeSession.value?.id
  if (!sid || running.value) return
  let userTurnOrdinal = 0
  for (let i = 0; i <= msgIndex; i++) {
    if (messages.value[i]?.kind === 'user') userTurnOrdinal++
  }
  const keepTurns = Math.max(0, userTurnOrdinal - 1)
  const targetMsg = messages.value[msgIndex]
  const draftToRestore = targetMsg?.kind === 'user' ? targetMsg.text : ''

  if (!fork) {
    const ok = await promptConfirm({
      title: t('studio.chat.rewindTitle'),
      message: t('studio.chat.rewindConfirm'),
      confirmLabel: t('studio.chat.rewindTitle')
    })
    if (!ok || activeId.value !== sid) return
  }

  const slicedMessages = messages.value.slice(0, msgIndex)
  const targetSessionId = fork
    ? `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    : sid
  if (fork) {
    forkSession(targetSessionId, slicedMessages, ' (Fork)')
    loadActiveMessages()
    await nextTick()
  }

  if (typeof window.studio?.rewindHarnessSession === 'function') {
    await window.studio
      .rewindHarnessSession({
        sessionId: sid,
        keepTurns,
        ...(fork ? { forkSessionId: targetSessionId } : {})
      })
      .catch(() => undefined)
  }

  if (activeId.value !== targetSessionId) return
  if (fork) {
    pushStatus(t('studio.chat.forkSuccess'), 'waiting')
  } else {
    messages.value = slicedMessages
    commitContextUsed(undefined)
    if (sessionGoal.value?.persistent) {
      sessionGoal.value = null
      commitGoal(null)
    }
    commitMessages([...messages.value])
    persistHistory()
    pushStatus(t('studio.chat.rewindSuccess'), 'waiting')
  }

  if (draftToRestore) {
    resetEditor()
    insertPlainText(draftToRestore)
  }
}

const currentProjectChatScope = computed(() =>
  resolveProjectChatScope(project.config?.id, project.rootPath)
)

// 切换 / 新建 / 关闭工程后：
// 1. 先将旧工程的当前会话状态落盘到旧工程作用域；
// 2. 切换会话作用域到新工程（新建工程因具有全新 config.id，自动初始化为空白新会话，绝不带入其它工程的 AI 会话）；
// 3. 重置引用资产与排队队列，并刷新工程级技能。
watch(currentProjectChatScope, (nextScope, prevScope) => {
  if (nextScope === prevScope) return
  commitMessages([...messages.value])
  commitTodos([...sessionTodos.value])
  commitGoal(sessionGoal.value)
  persistHistory()
  const previousId = activeId.value
  if (previousId && running.value) {
    const rt = getSessionRuntime(previousId)
    // Cancel pending preflight as well as the submitted task, without stopping other sessions.
    rt.clientAbortSeq++
    rt.preparingTask = false
    rt.running = false
    rt.liveShells.clear()
    settleSessionMcpTasks(previousId, 'GRAPH_CANCELLED')
    void window.studio?.abortHarnessTask?.(previousId)
  }
  clearSendQueue()
  composing.value = false
  sessionOpen.value = false
  todoBoardOpen.value = false
  scheduleMenuOpen.value = false
  setWorkspaceScope(nextScope, project.rootPath)
  loadHistory(nextScope)
  loadActiveMessages()
  void nextTick(() => retryUnresolvedChatImages())
  void refreshInstalledWorkflows()
  void refreshStatus()
})

watch([() => project.sessionEpoch, () => project.rootPath, () => project.assets.length], () => {
  void nextTick(() => retryUnresolvedChatImages())
})

/** Never attribute pre-existing changes to a run whose initial scan failed. */
async function readGitBaseline(root: string): Promise<Map<string, string> | undefined> {
  try {
    const status = await window.studio.getGitStatus(root)
    if (status.isRepo && !status.reason) return fingerprintMap(status.files)
  } catch {
    // The optional git scan should not prevent running a task.
  }
  return undefined
}

/** Capture the originating session before any awaits, including queued and background runs. */
async function captureGitChanges(sid: string, rt: SessionRuntime): Promise<void> {
  const round = rt.gitRound
  if (!round) return
  rt.gitRound = undefined
  const epoch = project.sessionEpoch
  try {
    const [baseline, status] = await Promise.all([
      round.baseline,
      window.studio.getGitStatus(round.workspace)
    ])
    if (project.sessionEpoch !== epoch) return
    if (!status.isRepo) {
      if (activeId.value === sid && !rt.gitUnavailableNotified && status.reason !== 'no-project') {
        rt.gitUnavailableNotified = true
        pushStatus(
          t(
            status.reason === 'no-git'
              ? 'studio.chat.gitChangesNoGit'
              : 'studio.chat.gitChangesNotRepo'
          ),
          'warn'
        )
      }
      return
    }
    if (!baseline || status.reason) return
    const changed = selectChangedFiles(baseline, status.files)
    if (!changed.length) return
    const append = (list: ChatMsg[]) => {
      const inserted = insertRoundChanges(list, round.startedAt, changed, status.branch)
      if (inserted && rt.roundStartAt !== round.startedAt) {
        rt.sessionStart++
        if (activeId.value === sid) sessionStart = rt.sessionStart
      }
      return inserted
    }
    if (activeId.value === sid) {
      if (!append(messages.value)) return
      if (!showScrollToBottom.value) scrollToBottom()
      commitMessages([...messages.value])
      persistHistory()
    } else {
      updateSessionById(sid, (session) => {
        append(session.messages)
      })
    }
  } catch {
    // 预览是旁路能力：读不到就跳过，不打断会话
  }
}

/** Refresh only files belonging to this card. Do not alter an in-flight run's baseline. */
async function refreshGitChanges(target: Extract<ChatMsg, { kind: 'changes' }>): Promise<void> {
  const sid = activeId.value
  try {
    if (isRemoteFolder.value) return
    const status = await window.studio.getGitStatus(workspace.value)
    if (!status.isRepo || status.reason || activeId.value !== sid) return
    const current = new Map(status.files.map((file) => [file.path, file]))
    target.files = target.files.map((file) => current.get(file.path) ?? file)
    target.at = Date.now()
    commitMessages([...messages.value])
    persistHistory()
  } catch {
    // 同上：失败静默，保留原有快照
  }
}

/** 已在对话里出过产物卡的路径：产物卡（含卡内折叠的同批次产物）与工具卡（旧数据的卡内预览）都算，同一文件不重复出卡 */
function shownOutputPaths(): Set<string> {
  const shown = new Set<string>()
  const add = (relativePath: string): void => {
    const key = normalizeOutputPathKey(relativePath)
    if (key) shown.add(key)
  }
  for (const msg of messages.value) {
    if (msg.kind === 'asset') {
      add(msg.relativePath)
      for (const related of msg.relatedPaths ?? []) add(related)
    } else if (msg.kind === 'game') {
      add(msg.htmlPath)
    } else if (msg.kind === 'tool' && msg.relativePath) {
      add(msg.relativePath)
    }
  }
  return shown
}

let roundOutputBusy = false
/**
 * 运行结束：扫描本轮直接落盘到 `Output/` 与 `Cache/` 的产物，按批次追加产物卡。
 * 补的是 **不经 MCP 活动** 的那部分产出（脚本写出的 SVG / 帧序列等）——它们此前
 * 只进工程目录、对话里一张卡都没有；已由活动卡展示过的路径跳过，超出上限只提示数量。
 *
 * 同一次跑动常在几十毫秒内连出多份文件（矢量源 / 烘焙位图 / 帧序列，再叠上节点参数
 * 预览的物化副本），逐文件出卡会在对话流里连排多张几乎相同的图——因此按批次聚合成
 * 一张卡（`groupRoundOutputs`），卡内以「含 N 个产物」角标展开成员。
 */
async function captureRoundOutputs(): Promise<void> {
  if (roundOutputBusy || !roundStartAt || !project.isOpen) return
  if (typeof window.studio?.scanProjectOutputs !== 'function') return
  roundOutputBusy = true
  try {
    const { files } = await window.studio.scanProjectOutputs({ sinceMs: roundStartAt })
    if (!files.length) return
    const { picked, hidden: overflow } = selectRoundOutputs(files, {
      sinceMs: roundStartAt,
      exclude: shownOutputPaths(),
      limit: MAX_ROUND_OUTPUT_FILES
    })
    const { cards, hidden: folded } = groupRoundOutputs(picked)
    if (!cards.length) return
    const stamp = Date.now()
    for (let index = 0; index < cards.length; index++) {
      const card = cards[index]!
      await pushAsset(
        `asset:scan:${stamp}:${index}`,
        card.primary.relativePath,
        card.related.map((file) => file.relativePath)
      )
    }
    const hidden = overflow + folded
    if (hidden > 0) pushStatus(t('studio.chat.roundOutputsMore', { count: hidden }), 'warn')
  } catch {
    // 扫盘是旁路能力：读不到就跳过，不打断会话
  } finally {
    roundOutputBusy = false
  }
}

/** 活动产出的媒体相对路径：多产物清单优先，单产物字段保持兼容；按顺序去重 */
function activityMediaPaths(activity: McpActivity): string[] {
  const paths = [activity.relativePath, ...(activity.relativePaths ?? [])]
  const seen = new Set<string>()
  const result: string[] = []
  for (const path of paths) {
    const value = path?.trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}

/** 工具调用卡：dsh 通过 MCP 触发的生成活动，会话期间实时呈现 */
function onMcpActivity(activity: McpActivity): void {
  const state =
    activity.status === 'done' ? 'done' : activity.status === 'error' ? 'error' : 'start'
  const key = `mcp:${activity.id}`
  const mediaPaths = state === 'done' || state === 'start' ? activityMediaPaths(activity) : []
  const targetSid = (activity.sessionId ?? '').trim()
  if (targetSid && targetSid !== activeId.value) {
    const rt = getSessionRuntime(targetSid)
    updateSessionById(targetSid, (session) => {
      const list = session.messages
      let prev: (ChatMsg & { kind: 'tool' }) | undefined
      for (let i = list.length - 1; i >= rt.sessionStart; i--) {
        const m = list[i]
        if (m?.kind === 'tool' && m.key === key) {
          prev = m
          break
        }
      }
      if (prev) {
        prev.state = state
        prev.detail = activity.error
        if (mediaPaths.length) prev.relativePath = mediaPaths[0]
      } else if (rt.running) {
        list.push({
          kind: 'tool',
          key,
          name: activity.title || activity.tool,
          state,
          ...(state === 'start' ? { startedAt: Date.now() } : {}),
          detail: activity.error,
          ...(mediaPaths.length ? { relativePath: mediaPaths[0] } : {})
        })
      }
      if (activity.tool === 'gameplay_build' && state === 'done' && mediaPaths.length) {
        const gKey = `game:${activity.assetId || activity.id}`
        const gTitle = activity.title || t('studio.chat.gamePlay.play')
        const existingGame = list.find(
          (m): m is ChatMsg & { kind: 'game' } => m.kind === 'game' && m.key === gKey
        )
        if (existingGame) {
          existingGame.title = gTitle
          existingGame.htmlPath = mediaPaths[0]!
        } else {
          list.push({ kind: 'game', key: gKey, title: gTitle, htmlPath: mediaPaths[0]! })
        }
      } else if (
        activity.tool === 'game_one_sentence_create' &&
        state === 'done' &&
        activity.oneSentenceGame
      ) {
        const info = activity.oneSentenceGame
        const osKey = `osgame:${info.assetId}`
        const existingOs = list.find(
          (m): m is ChatMsg & { kind: 'oneSentenceGame' } =>
            m.kind === 'oneSentenceGame' && m.key === osKey
        )
        if (existingOs) {
          existingOs.info = { ...info, scopeNotes: [...info.scopeNotes] }
        } else {
          list.push({
            kind: 'oneSentenceGame',
            key: osKey,
            info: { ...info, scopeNotes: [...info.scopeNotes] }
          })
        }
      } else if (
        mediaPaths.length &&
        (prev || rt.running) &&
        activity.tool !== 'skill_install' &&
        activity.tool !== 'skill_uninstall'
      ) {
        const attachments = (activity.relatedPaths ?? []).filter((p) => !!p?.trim())
        mediaPaths.forEach((relPath, index) => {
          const pathKey = normalizeOutputPathKey(relPath) || String(index)
          const aKey = index === 0 ? `asset:${activity.id}` : `asset:${activity.id}:${pathKey}`
          const existingAsset = list.find(
            (m): m is ChatMsg & { kind: 'asset' } => m.kind === 'asset' && m.key === aKey
          )
          if (existingAsset) {
            existingAsset.relativePath = relPath
            if (index === 0 && attachments.length) existingAsset.relatedPaths = attachments
          } else {
            list.push({
              kind: 'asset',
              key: aKey,
              relativePath: relPath,
              ...(index === 0 && attachments.length ? { relatedPaths: attachments } : {})
            })
          }
        })
      }
    })
    if (
      (activity.tool === 'skill_install' || activity.tool === 'skill_uninstall') &&
      state === 'done'
    ) {
      void refreshSessionSkills()
      void refreshInstalledWorkflows()
    }
    return
  }
  const prev = findToolByKey(key)
  if (prev) {
    // 已有卡时无条件更新状态，即使任务已结束也可能收到延迟的 done/error 回调
    prev.state = state
    prev.detail = activity.error
    // 完成或运行中阶段产出了资产：把落盘相对路径记到卡上（新数据由对话末尾的独立预览卡展示）
    if (mediaPaths.length) prev.relativePath = mediaPaths[0]
  } else if (running.value) {
    // 只有任务仍在运行时才新增 MCP 活动卡，避免结束时再产生孤立的工具卡
    messages.value.push({
      kind: 'tool',
      key,
      name: activity.title || activity.tool,
      state,
      ...(state === 'start' ? { startedAt: Date.now() } : {}),
      detail: activity.error,
      ...(mediaPaths.length ? { relativePath: mediaPaths[0] } : {})
    })
    scrollToBottom()
  }
  if (activity.tool === 'skill_install' || activity.tool === 'skill_uninstall') {
    if (state === 'done') {
      void refreshSessionSkills()
      void refreshInstalledWorkflows()
    }
    return
  }
  // 可玩 HTML：产物是单文件游戏，出的是一张「只有一个试玩按钮」的游戏卡，
  // 不走通用资产卡（那张卡带保存到资产库与同批次折叠，与约定冲突）
  if (activity.tool === 'gameplay_build') {
    if (state === 'done' && mediaPaths.length) {
      upsertGameCard(activity, mediaPaths[0]!)
      previewPane.value?.gameBuilt(mediaPaths[0]!)
    }
    return
  }
  // 一句话生成游戏：节点图已建好（未必已运行），出一张带「打开画布 / 运行 / 试玩 / 自动运行」的游戏卡
  if (activity.tool === 'game_one_sentence_create') {
    if (state === 'done' && activity.oneSentenceGame) {
      upsertOneSentenceGameCard(activity.oneSentenceGame)
    }
    return
  }
  // 生成完成且产出了资产：在对话末尾追加独立预览卡（图片/视频/音频/3D），
  // 仅在任务卡存在或任务仍运行时插入，避免产生孤立的预览卡；
  // 一次运行产出多件（如绘本逐页生图 + 最终合成视频）时按稳定路径 key 逐条出卡
  if (mediaPaths.length && (prev || running.value)) {
    // 与主产物同批的**附件**（世界随包返回的泼溅 / 全景）折叠进第一张卡，
    // 它们不是独立作品，逐条出卡会把「一次生成」拆成三张几乎相同的卡
    const attachments = (activity.relatedPaths ?? []).filter((path) => !!path?.trim())
    mediaPaths.forEach((path, index) => {
      const pathKey = normalizeOutputPathKey(path) || String(index)
      void pushAsset(
        index === 0 ? `asset:${activity.id}` : `asset:${activity.id}:${pathKey}`,
        path,
        index === 0 ? attachments : []
      )
    })
  }
}

/**
 * 游戏卡按 `assetId`（cook 成功时自动登记的 gamePlay 资产）原地更新：
 * 对话里「再暗一点」会反复 build，每个活动 id 都新出一张卡会把对话刷成一列重复卡。
 */
function upsertGameCard(activity: McpActivity, htmlPath: string): void {
  const key = `game:${activity.assetId || activity.id}`
  const title = activity.title || t('studio.chat.gamePlay.play')
  const prev = messages.value.find(
    (m): m is ChatMsg & { kind: 'game' } => m.kind === 'game' && m.key === key
  )
  if (prev) {
    prev.title = title
    prev.htmlPath = htmlPath
    return
  }
  messages.value.push({ kind: 'game', key, title, htmlPath })
  scrollToBottom()
}

/** 一句话游戏卡按资产 id 原地更新（同一张图重复创建只保留一张卡） */
function upsertOneSentenceGameCard(info: OneSentenceGameCardInfo): void {
  const key = `osgame:${info.assetId}`
  const prev = messages.value.find(
    (m): m is ChatMsg & { kind: 'oneSentenceGame' } => m.kind === 'oneSentenceGame' && m.key === key
  )
  if (prev) {
    prev.info = { ...info, scopeNotes: [...info.scopeNotes] }
    return
  }
  messages.value.push({
    kind: 'oneSentenceGame',
    key,
    info: { ...info, scopeNotes: [...info.scopeNotes] }
  })
  scrollToBottom()
}

// Keep the old standalone sandbox for assets outside the active chat project.
function openHtmlSandbox(htmlPath: string, title?: string): void {
  if (openStudioGame(htmlPath)) return
  openGamePlaySandboxDialog({ htmlPath, title: title || assetFileName(htmlPath) })
}

async function openHtmlInBrowser(htmlPath: string, title?: string): Promise<void> {
  await playGame({ htmlPath, title: title || assetFileName(htmlPath) }, true)
}

async function playGame(
  msg: Pick<ChatMsg & { kind: 'game' }, 'htmlPath' | 'title'>,
  external = false
): Promise<void> {
  if (!external && openStudioGame(msg.htmlPath)) return
  const fallback = (reasonKey?: string): void => {
    openGamePlaySandboxDialog({ htmlPath: msg.htmlPath, title: msg.title })
    if (reasonKey) pushStatus(t(reasonKey), 'warn')
  }
  let html = ''
  try {
    html = await readGraphRunText(msg.htmlPath)
  } catch {
    html = ''
  }
  const issue = gameHtmlBrowserIssue(html)
  if (issue) {
    fallback(
      issue === 'module-script'
        ? 'studio.chat.gamePlay.fallbackModule'
        : 'studio.chat.gamePlay.fallbackRelative'
    )
    return
  }
  try {
    await window.studio.openAssetWithDefaultApp(msg.htmlPath)
  } catch {
    fallback('studio.chat.gamePlay.openFailed')
  }
}

let pushAssetQueue: Promise<void> = Promise.resolve()

/** 生成完成的独立资产预览卡：同 key 去重，追加到对话末尾（原地更新路径以幂等处理延迟回调）。
 *  同时按文件内容指纹兜底——MCP `generate_*` 已一律落 Cache、不入资产库，但 agent 仍
 *  能通过 `asset_import` / 手工拷到 Assets/ 等方式把同一份媒体再次带进聊天流；
 *  指纹命中已有卡时新卡不再出，避免同一张图在对话里出现两次。
 *  通过队列串行化执行，防止多张卡并发 await 指纹计算时双方都尚未写入 messages 而漏掉去重。 */
function pushAsset(key: string, relativePath: string, relatedPaths: string[] = []): Promise<void> {
  const run = async (): Promise<void> => {
    const prev = messages.value.find(
      (m): m is ChatMsg & { kind: 'asset' } => m.kind === 'asset' && m.key === key
    )
    if (prev) {
      prev.relativePath = relativePath
      if (relatedPaths.length) prev.relatedPaths = relatedPaths
      else delete prev.relatedPaths
      scheduleHistoryPersist()
      return
    }
    let isDuplicate = false
    try {
      isDuplicate = await isDuplicateChatAsset(relativePath, key)
    } catch (err) {
      // 去重 IO 失败一律放行，避免吞掉合法资产卡
      console.warn('[ChatPanel] pushAsset dedup check failed', err)
    }
    if (isDuplicate) return
    messages.value.push({
      kind: 'asset',
      key,
      relativePath,
      ...(relatedPaths.length ? { relatedPaths } : {})
    })
    scrollToBottom()
    scheduleHistoryPersist()
  }
  const next = pushAssetQueue.then(run, run)
  pushAssetQueue = next
  return next
}

/** 内容指纹去重：同份文件若已在聊天流里被别的资产卡展示过则返回 true。
 *  只回看近 20 张卡（老历史一般不是重复源），指纹走 `getChatAssetFingerprint`
 *  内部缓存，重复路径不重复 IO。 */
async function isDuplicateChatAsset(relativePath: string, excludeKey: string): Promise<boolean> {
  const targetKey = normalizeOutputPathKey(relativePath)
  if (!targetKey) return false
  const recent = messages.value
    .filter((m): m is ChatMsg & { kind: 'asset' } => m.kind === 'asset' && m.key !== excludeKey)
    .slice(-20)
  for (const m of recent) {
    if (normalizeOutputPathKey(m.relativePath) === targetKey) return true
    if ((m.relatedPaths ?? []).some((p) => normalizeOutputPathKey(p) === targetKey)) return true
  }
  const targetFp = await getChatAssetFingerprint(relativePath)
  if (!targetFp) return false
  for (const m of recent) {
    const existFp = await getChatAssetFingerprint(m.relativePath)
    if (existFp && existFp === targetFp) return true
  }
  return false
}

/** 已展开成员清单的产物卡 key：同批次产物默认折叠，避免又变成一列几乎相同的图 */
const expandedAssetGroups = ref<Set<string>>(new Set())

function isAssetGroupOpen(key: string): boolean {
  return expandedAssetGroups.value.has(key)
}

/** 卡内产物总数：代表产物自己 + 折叠的同批次产物 */
function assetGroupCount(msg: ChatMsg & { kind: 'asset' }): number {
  return (msg.relatedPaths?.length ?? 0) + 1
}

function toggleAssetGroup(key: string): void {
  const next = new Set(expandedAssetGroups.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expandedAssetGroups.value = next
}

/** 卡内成员按文件名展示（含扩展名）：区分同一批次里的矢量源 / 位图 / 帧序列 */
function assetFileName(relativePath: string): string {
  return normalizeOutputPathKey(relativePath).split('/').pop() || relativePath
}

/** 是否已存在与任务卡 key（`mcp:<id>`）对应的独立资产卡（`asset:<id>`）：旧会话数据无独立卡时任务清单内回退展示预览 */
function hasAssetCard(toolKey: string): boolean {
  const assetKey = toolKey.startsWith('mcp:') ? `asset:${toolKey.slice('mcp:'.length)}` : ''
  if (!assetKey) return false
  return messages.value.some(
    (m) => m.kind === 'asset' && (m.key === assetKey || m.key.startsWith(`${assetKey}:`))
  )
}

/** 生成产物默认落 Cache/ 不进资产库：资产卡提供「保存到资产库」入口（弹窗选目录/文件名） */
const saveDialogOpen = ref(false)
const saveDialogDefaultName = ref('')
const saveDialogDefaultFolderId = ref<string | null>(null)
const saveDialogRef = ref<{
  setSaving: (v: boolean) => void
  setError: (m: string) => void
  setSourceMissing: (relativePath: string | null) => void
} | null>(null)
const savingAssetPath = ref('')
/** 本次会话已成功保存到资产库的产物路径：一张卡里折叠的每份产物各自判定「已保存」并禁用 */
const savedAssetPaths = ref<Set<string>>(new Set())
/**
 * 已保存源路径 → 资产 id：用户在资产库面板 / MCP 把对应资产删除时，主进程会
 * 广播 `ASSET_REMOVED { id, path }`，订阅回调由此反查把源路径从 savedAssetPaths
 * 里摘掉，让「已保存」标记正确回退为可再次点击保存。
 */
const savedAssetIdsByPath = new Map<string, string>()
let pendingSavePath = ''

function isAssetSaved(relativePath: string): boolean {
  return savedAssetPaths.value.has(normalizeOutputPathKey(relativePath))
}

/** 资产卡默认名称：取文件名 stem（去扩展名） */
function assetDefaultName(relativePath: string): string {
  return (
    relativePath
      .split('/')
      .pop()
      ?.replace(/\.[^.]+$/, '') || 'asset'
  )
}

/**
 * 路径是否已落在资产库目录（Assets/）内：`asset_import` 等活动回报的是已入库资产，
 * 卡上不该再出现「保存到资产库」按钮（点了会把已入库文件再复制一份重复资产）。
 */
function isLibraryRelativePath(relativePath: string): boolean {
  const normalized = relativePath?.replace(/\\/g, '/').replace(/^\.\//, '').trim() ?? ''
  return /^assets\//i.test(normalized)
}

function openSaveAsset(relativePath: string): void {
  const path = normalizeOutputPathKey(relativePath)
  if (!path || isAssetSaved(path)) return
  pendingSavePath = path
  saveDialogDefaultName.value = assetDefaultName(path)
  saveDialogDefaultFolderId.value = null
  saveDialogOpen.value = true
  // 打开对话框的瞬间异步 stat：Cache 被清理 / 路径越界时直接禁用确认按钮，
  // 避免用户填好名字再点保存才发现 fs.fileNotFound。后续每次点保存会再 stat 一次（onSaveAssetConfirm）。
  void window.studio
    .projectFileExists(path)
    .then((exists) => {
      if (pendingSavePath !== path) return
      saveDialogRef.value?.setSourceMissing(exists ? null : path)
    })
    .catch(() => {
      if (pendingSavePath !== path) return
      saveDialogRef.value?.setSourceMissing(null)
    })
}

function closeSaveAssetDialog(): void {
  if (savingAssetPath.value) return
  saveDialogOpen.value = false
}

/** 弹窗确认：把 Cache 产物复制到资产库目标文件夹并登记，成功后刷新资产浏览器 */
async function onSaveAssetConfirm(payload: {
  name: string
  folderId: string | null
}): Promise<void> {
  const path = pendingSavePath
  if (!path || savingAssetPath.value) return
  savingAssetPath.value = path
  saveDialogRef.value?.setSaving(true)
  try {
    // 二次 stat：对话框从打开到用户点确认可能跨分钟；期间 Cache 被清理会让主进程抛 fs.fileNotFound。
    const exists = await window.studio.projectFileExists(path)
    if (!exists) {
      saveDialogRef.value?.setError(
        t('dialog.saveAsset.sourceMissing', { name: path.split('/').pop() || path })
      )
      saveDialogRef.value?.setSourceMissing(path)
      return
    }
    const savedAsset = await window.studio.saveProjectAsset({
      relativePath: path,
      name: payload.name,
      folderId: payload.folderId
    })
    savedAssetPaths.value.add(path)
    // 记录 id↔源路径映射：主进程 ASSET_REMOVED 事件来时按 id 反查回退「已保存」标记
    if (savedAsset?.id) savedAssetIdsByPath.set(path, savedAsset.id)
    saveDialogOpen.value = false
    // 资产库同步刷新：新资产在资产浏览器中立即可见
    await project.scheduleRefreshLibrary()
  } catch (err) {
    saveDialogRef.value?.setError(err instanceof Error ? err.message : String(err))
  } finally {
    savingAssetPath.value = ''
  }
}

let stopAskUser: (() => void) | null = null
let stopApproval: (() => void) | null = null

/**
 * 主进程 ASSET_REMOVED 载荷 `{ id, path }` 到达时，把对应的「已保存」标记回退。
 * 反查按 id 优先（id 稳定，不会因路径归一化口径变化而漏命中）；
 * 按 path 命中是兜底（极端情况：刚保存完还没拉到 id 就被删除）。
 */
function onAssetRemoved(payload: { id: string; path: string }): void {
  let matchedSourcePath: string | undefined
  for (const [sourcePath, assetId] of savedAssetIdsByPath) {
    if (assetId === payload.id) {
      matchedSourcePath = sourcePath
      break
    }
  }
  // 兜底：用资产的目标路径命中（多张卡映射到同一个资产时也一并摘掉）
  if (!matchedSourcePath && payload.path) {
    const normalizedTarget = payload.path.replace(/\\/g, '/').replace(/^\.\//, '').trim()
    for (const sourcePath of [...savedAssetIdsByPath.keys()]) {
      const sourceBase = sourcePath.split('/').pop()
      const targetBase = normalizedTarget.split('/').pop()
      if (sourceBase && sourceBase === targetBase) {
        matchedSourcePath = sourcePath
        // 不 break：删一个资产可能同时清掉多张缓存卡的 id 映射
      }
    }
  }
  if (!matchedSourcePath) return
  savedAssetPaths.value.delete(matchedSourcePath)
  savedAssetIdsByPath.delete(matchedSourcePath)
}

/** agent 通过 ask_user 工具发起提问：在消息流中插入一条「问题 + 选项按钮」卡 */
function handleAskUser(question: AskUserQuestion): void {
  const targetSid = (question.sessionId ?? '').trim()
  if (targetSid && targetSid !== activeId.value) {
    const bgRt = getSessionRuntime(targetSid)
    updateSessionById(targetSid, (session) => {
      if (session.messages.some((m) => m.kind === 'prompt' && m.requestId === question.requestId)) {
        return
      }
      session.messages.push({
        kind: 'prompt',
        requestId: question.requestId,
        question: question.question,
        canvasApproval: question.canvasApproval,
        sshApproval: question.sshApproval,
        ...(question.options && question.options.length ? { options: question.options } : {}),
        ...(question.hint ? { hint: question.hint } : {}),
        answered: null
      })
      bgRt.waitingInput = true
    })
    return
  }
  if (messages.value.some((m) => m.kind === 'prompt' && m.requestId === question.requestId)) return
  messages.value.push({
    kind: 'prompt',
    requestId: question.requestId,
    question: question.question,
    canvasApproval: question.canvasApproval,
    sshApproval: question.sshApproval,
    ...(question.options && question.options.length ? { options: question.options } : {}),
    ...(question.hint ? { hint: question.hint } : {}),
    answered: null
  })
  getSessionRuntime(activeId.value).waitingInput = true
  closePreviewOverlay()
  scrollToBottom()
}

/** prompt 卡的候选选项：缺省时提供默认按钮（继续 / 取消） */
function promptOptions(msg: ChatMsg & { kind: 'prompt' }): string[] {
  // RSI write-back accepts only a single, explicit decision from the host's choices.
  if (msg.canvasApproval || msg.sshApproval || isRsiApproval(msg)) return msg.options ?? []
  const base = msg.options?.length
    ? [...msg.options]
    : [t('studio.chat.promptContinue'), t('studio.chat.promptCancel')]
  const alwaysLabel = t('studio.chat.approvalAllowAlways')
  if (
    (sandboxRestricted.value || msg.answered === alwaysLabel) &&
    shouldAppendAlwaysAllowOption(msg.question, base)
  ) {
    const insertAt = Math.min(1, base.length)
    base.splice(insertAt, 0, alwaysLabel)
  }
  return base
}

/** 用户点击选项：回传选择给主进程（MCP ask_user 工具继续），并锁定按钮 */
async function answerPrompt(
  msg: ChatMsg & { kind: 'prompt' },
  option: string,
  fromCustom = false
): Promise<void> {
  if (msg.expired || (msg.answered !== null && msg.answered !== undefined)) return
  msg.answered = option
  getSessionRuntime(activeId.value).waitingInput = hasUnansweredPromptOrApproval(messages.value)
  const sandboxIntent =
    msg.canvasApproval || msg.sshApproval || isRsiApproval(msg)
      ? null
      : resolvePromptSandboxModeIntent(msg.question, option)
  if (sandboxIntent) {
    setSandboxRestrictedMode(sandboxIntent !== 'danger-full-access', {
      steerLiveTurn: false,
      flashSelector: true
    })
  }
  try {
    await window.studio.answerAskUser({
      requestId: msg.requestId,
      answer: option,
      ...(fromCustom ? { fromCustom: true } : {})
    })
  } catch {
    // 主进程侧已超时 / 会话已结束：按钮已锁定，无副作用
  }
}

/**
 * 自定义回答：模型给的选项不一定覆盖用户的意图（它只有 2–6 条），所以输入框始终可用。
 *
 * 与点选项**走同一个回传函数**，因此「未答才回传」的守卫、锁定与已答展示都一致 ——
 * 另写一条路径就会分叉出「输入框能重复提交而按钮不能」这类差别。
 * `fromCustom` 只影响主进程判断「是否取消」的口径（见 `AskUserAnswer.fromCustom`）。
 */
async function submitPromptDraft(msg: ChatMsg & { kind: 'prompt' }): Promise<void> {
  const text = (msg.draft ?? '').trim()
  if (!text) return
  await answerPrompt(msg, text, true)
}

/**
 * dsh 请求越过沙箱边界（沙箱升级）：
 * - 若当前工程已设为「总是允许 / 完全访问」（!sandboxRestricted），直接自动放行，不再弹窗打断用户；
 * - 否则在消息流中插入审批卡，提供「允许一次 / 总是允许 / 拒绝」。
 */
function handleApprovalRequest(request: ApprovalRequestView): void {
  const targetSid = (request.sessionId ?? '').trim()
  if (targetSid && targetSid !== activeId.value) {
    const bgRt = getSessionRuntime(targetSid)
    if (!sessionSandboxRestricted(targetSid) && bgRt.mode !== 'ask') {
      void window.studio
        ?.answerApproval?.({ requestId: request.requestId, decision: 'allow-once' })
        .catch(() => undefined)
      return
    }
    updateSessionById(targetSid, (session) => {
      if (
        session.messages.some((m) => m.kind === 'approval' && m.requestId === request.requestId)
      ) {
        return
      }
      session.messages.push({
        kind: 'approval',
        requestId: request.requestId,
        toolName: request.toolName,
        ...(request.displayReason || request.reason
          ? { reason: request.displayReason || request.reason }
          : {}),
        decision: null
      })
      bgRt.waitingInput = true
    })
    return
  }
  if (!sandboxRestricted.value && mode.value !== 'ask') {
    void window.studio
      ?.answerApproval?.({ requestId: request.requestId, decision: 'allow-once' })
      .catch(() => undefined)
    return
  }
  if (messages.value.some((m) => m.kind === 'approval' && m.requestId === request.requestId)) return
  messages.value.push({
    kind: 'approval',
    requestId: request.requestId,
    toolName: request.toolName,
    // 原因优先用 displayReason（上游若给出更贴近用户的表述），否则用 reason
    ...(request.displayReason || request.reason
      ? { reason: request.displayReason || request.reason }
      : {}),
    decision: null
  })
  getSessionRuntime(activeId.value).waitingInput = true
  closePreviewOverlay()
  scrollToBottom()
}

/**
 * 用户点击「允许一次 / 拒绝」：回传决定给主进程（写进回答文件，dsh 侧据此放行或拒绝）。
 *
 * 先锁按钮再回传，且**回传失败也保持已决定**：主进程会按拒绝兜底（`answerApproval`
 * 返回 false 表示这条请求已作废），卡片不该因为一次失败就重新变成可点的「允许」。
 */
async function answerApprovalRequest(
  msg: ChatMsg & { kind: 'approval' },
  decision: 'allow-once' | 'reject'
): Promise<void> {
  if (msg.decision !== null && msg.decision !== undefined) return
  msg.decision = decision
  getSessionRuntime(activeId.value).waitingInput = hasUnansweredPromptOrApproval(messages.value)
  try {
    await window.studio.answerApproval({ requestId: msg.requestId, decision })
  } catch {
    // 主进程不可达：请求随本轮一起失效，未放行
  }
}

/**
 * 用户在审批卡上点击「总是允许」：
 * 1. 放行当前待决审批（allow-once）；
 * 2. 将当前工程持久化设为「完全访问」（总是允许），此后本工程中的所有授权均自动允许；
 * 3. 同步将底部工具栏沙箱按钮切换为「完全访问」，并实时切换当前会话及子代理的沙箱模式。
 */
async function enableFullAccessForApproval(msg: ChatMsg & { kind: 'approval' }): Promise<void> {
  if (msg.decision !== null && msg.decision !== undefined) return
  msg.decision = 'allow-always'
  getSessionRuntime(activeId.value).waitingInput = hasUnansweredPromptOrApproval(messages.value)
  setSandboxRestrictedMode(false, { steerLiveTurn: false, flashSelector: true })
  try {
    await window.studio.answerApproval({ requestId: msg.requestId, decision: 'allow-once' })
  } catch {
    // 主进程不可达：请求随本轮一起失效
  }
}

/**
 * 当受限模式下工具执行受阻且未弹出标准审批卡时，向对话流插入一张「是否开启完全访问」交互卡（每轮最多一张）。
 */
function pushSandboxBlockedPrompt(toolName?: string, reason?: string): void {
  if (!sandboxRestricted.value || mode.value === 'ask') return
  for (let i = messages.value.length - 1; i >= sessionStart; i--) {
    const m = messages.value[i]
    if (m?.kind === 'user') break
    if (m?.kind === 'sandbox-blocked') return
    if (m?.kind === 'approval' && !m.expired && (m.decision === null || m.decision === undefined)) {
      return
    }
  }
  const cleanTool = toolName?.trim()
  const cleanReason = reason?.trim()
  messages.value.push({
    kind: 'sandbox-blocked',
    id: `sbx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ...(cleanTool && cleanTool !== 'tool' ? { toolName: cleanTool } : {}),
    ...(cleanReason ? { reason: cleanReason } : {}),
    decision: null
  })
  getSessionRuntime(activeId.value).waitingInput = true
  closePreviewOverlay()
  scrollToBottom()
  scheduleHistoryPersist()
}

function checkRecentAssistantSandboxBlock(): void {
  if (!sandboxRestricted.value || mode.value === 'ask') return
  for (let i = messages.value.length - 1; i >= sessionStart; i--) {
    const m = messages.value[i]
    if (m?.kind === 'user') break
    if (m?.kind === 'assistant') {
      if (isAssistantReportingSandboxBlock(m.text)) {
        pushSandboxBlockedPrompt()
      }
      break
    }
  }
}

function decideSandboxBlockedPrompt(
  msg: ChatMsg & { kind: 'sandbox-blocked' },
  enableFullAccess: boolean,
  retryNow = false
): void {
  if (msg.decision !== null && msg.decision !== undefined) return
  if (!enableFullAccess) {
    msg.decision = 'keep-restricted'
    getSessionRuntime(activeId.value).waitingInput = hasUnansweredPromptOrApproval(messages.value)
    scheduleHistoryPersist()
    return
  }
  msg.decision = 'enabled-full-access'
  getSessionRuntime(activeId.value).waitingInput = hasUnansweredPromptOrApproval(messages.value)
  setSandboxRestrictedMode(false, {
    steerLiveTurn: running.value && !retryNow,
    flashSelector: true
  })
  if (retryNow && !running.value) {
    void runTask(t('studio.chat.sandboxBlockedRetryPrompt'))
  }
}

/** 本轮结束时把未决定的审批卡标记为失效（主进程已丢弃对应请求，点也没用） */
function expirePendingApprovals(): void {
  for (const msg of messages.value) {
    // 保持 decision 为 null：用户**没有**决定过，界面不该显示「已拒绝」
    if (msg.kind === 'approval' && (msg.decision === null || msg.decision === undefined)) {
      msg.expired = true
    }
    if (msg.kind === 'prompt' && (msg.canvasApproval || msg.sshApproval) && msg.answered == null)
      msg.expired = true
  }
}

/**
 * 采集当前左侧窗口打开的画布、Dive 面包屑栈、3D 导演台、分镜台、时间线、节点工具及工程内画布资产的完整上下文摘要，
 * 并附带当前 AI 会话所属工程作用域与「工程数据优先检索规范」。
 * 仅随 HarnessRunInput.canvasContext 下发给主进程 Agent，不污染用户的聊天输入气泡。
 */
function buildActiveCanvasContext(sessionId: string, sessionRoot: string): string | undefined {
  const wsCtx = buildActiveWorkspaceContext()
  const targetScope = getSessionScope(sessionId)
  const activeProj = targetScope
    ? (chatProjectTree.value.find((g) => g.scope === targetScope) ?? null)
    : null
  const wsRoot = (sessionRoot || project.rootPath || '').replace(/[\\/]+$/, '').trim()
  const cacheDir = wsRoot ? `${wsRoot}${wsRoot.includes('\\') ? '\\' : '/'}Cache` : 'Cache'
  const mountedList = chatProjectTree.value
    .filter((g) => g.rootPath?.trim())
    .map((g) => `  - ${g.name}: ${g.scope === targetScope ? wsRoot : g.rootPath.trim()}`)
  const scopeLines: string[] = [
    '[Chat Session Scope & Project Directory Context]',
    'Standing Rule: 在工程中对话时所有上下文需要的数据都优先在本工程中去找。', // cjk-ok
    activeProj?.rootPath
      ? `sessionScope: Project Session (当前对话工程: ${activeProj.name}, activeProjectRoot: ${wsRoot})` // cjk-ok
      : `sessionScope: Global Workspace Session (全局工作空间中的会话, workspaceRoot: ${wsRoot || '.'}, defaultCacheDir: ${cacheDir})`, // cjk-ok
    activeProj?.rootPath
      ? `UI Atlas Lookup Rule: 当前在「${activeProj.name}」工程会话中，要求拼装 UI 时默认从 ${activeProj.name} (${wsRoot}) 中查找对应图片进行拼装；若用户还指定了其它项目，则除了当前项目外也去其它项目目录中查找。` // cjk-ok
      : `UI Atlas Lookup Rule: 当前在全局工作空间会话中，要求拼装 UI 时默认去 Cache 目录 (${cacheDir}) 中查找对应图片进行拼装（若用户指定了具体项目则同时去该项目目录中查找）。` // cjk-ok
  ]
  if (mountedList.length > 0) {
    scopeLines.push('mountedProjects:', ...mountedList)
  }
  const scopeBlock = scopeLines.join('\n')
  return wsCtx ? `${wsCtx}\n\n${scopeBlock}` : scopeBlock
}

/**
 * 对话发送前的在线技能预处理器：
 * 1. 当用户在对话中给出 GitHub 技能 URL 时，直接通过 `window.studio.inspectGitHubSkills` + `installGitHubSkills`
 *    完成宿主侧安装（不受沙箱限制），立即刷新已安装技能列表并在消息流插入 `skill_install` 完成卡，
 *    同时把发送给 harness 的任务改写为 `/<skill-name> ...`，由主进程 `preprocessSkillInvocation` 直接展开 `SKILL.md`。
 * 2. 当用户要求联网搜索并安装某类技能时，自动检索匹配的官方/市场技能并完成预安装与激活。
 */
async function preprocessChatOnlineSkillIntent(
  rawTask: string,
  targetSessionId?: string
): Promise<string> {
  const sid = (targetSessionId ?? activeId.value).trim()
  const targetMode = sid && sid !== activeId.value ? getSessionRuntime(sid).mode : mode.value
  if (targetMode === 'ask') return rawTask
  if (rawTask.trim().startsWith('/')) return rawTask

  const intent = detectChatSkillInstallOrSearchIntent(rawTask)
  const sessionTag = sid ? { sessionId: sid } : {}

  if (intent.githubUrls.length > 0 && intent.mentionsSkillOrInstall && targetMode === 'craft') {
    let primarySkillName = ''
    let primarySourceTag = ''
    for (const url of intent.githubUrls) {
      const callId = `chat-skill-install:${Date.now()}`
      onHarnessEvent({
        type: 'tool',
        id: callId,
        name: 'skill_install',
        state: 'start',
        detail: `Installing GitHub skill from ${url}`,
        ...sessionTag
      })
      try {
        const inspected = await window.studio.inspectGitHubSkills({ url })
        const candidates = inspected.skills ?? []
        if (!inspected.ok || !candidates.length) {
          onHarnessEvent({
            type: 'tool',
            id: callId,
            name: 'skill_install',
            state: 'error',
            detail: inspected.error ?? `No SKILL.md found at ${url}`,
            ...sessionTag
          })
          continue
        }
        const skillNames = candidates.map((c) => c.name)
        const installedRes = await window.studio.installGitHubSkills({
          url,
          skillNames,
          skillScriptsConsent: false
        })
        if (!installedRes.ok || !installedRes.installed.length) {
          onHarnessEvent({
            type: 'tool',
            id: callId,
            name: 'skill_install',
            state: 'error',
            detail: installedRes.error ?? `Failed to install skill from ${url}`,
            ...sessionTag
          })
          continue
        }
        await refreshSessionSkills()
        for (const sName of installedRes.installed) {
          markSkillLoaded(sName)
        }
        const srcTag = inspected.source
          ? `${inspected.source.owner}/${inspected.source.repo}@${inspected.source.resolvedRef}`
          : url
        if (!primarySkillName && installedRes.installed[0]) {
          primarySkillName = installedRes.installed[0]
          primarySourceTag = srcTag
        }
        onHarnessEvent({
          type: 'tool',
          id: callId,
          name: 'skill_install',
          state: 'done',
          detail: `${installedRes.installed.map((s) => `/${s}`).join(', ')} (${srcTag})`,
          ...sessionTag
        })
      } catch (err) {
        onHarnessEvent({
          type: 'tool',
          id: callId,
          name: 'skill_install',
          state: 'error',
          detail: err instanceof Error ? err.message : String(err),
          ...sessionTag
        })
      }
    }
    if (!sid || sid === activeId.value) {
      commitMessages([...messages.value])
      persistHistory()
    }
    if (primarySkillName) {
      return `/${primarySkillName} [System Note: The requested GitHub skill /${primarySkillName} (${primarySourceTag}) has ALREADY been downloaded and installed to $DSH_HOME/skills/${primarySkillName}/SKILL.md by the host application, and its full SKILL.md instructions are active above. NEVER use web_fetch, pwsh, write, or edit to re-download or write SKILL.md into $DSH_HOME/skills. Confirm to the user that /${primarySkillName} is installed and ready, then fulfill the user's request below:] ${rawTask}`
    }
  }

  if (intent.isOnlineSearchIntent && intent.matchedCurated.length > 0) {
    const searchCallId = `chat-skill-search:${Date.now()}`
    onHarnessEvent({
      type: 'tool',
      id: searchCallId,
      name: 'skill_search',
      state: 'done',
      detail: intent.matchedCurated.map((c) => `${c.name} (${c.url})`).join(', '),
      ...sessionTag
    })
    if (intent.wantsInstall && targetMode === 'craft') {
      const top = intent.matchedCurated[0]
      const installCallId = `chat-skill-install:${Date.now()}`
      onHarnessEvent({
        type: 'tool',
        id: installCallId,
        name: 'skill_install',
        state: 'start',
        detail: `Installing /${top.name} from ${top.url}`,
        ...sessionTag
      })
      try {
        const inspected = await window.studio.inspectGitHubSkills({ url: top.url })
        const candidates = inspected.skills ?? []
        const res = await window.studio.installGitHubSkills({
          url: top.url,
          skillNames: candidates.length ? candidates.map((c) => c.name) : [top.name],
          skillScriptsConsent: false
        })
        if (res.ok && res.installed.length > 0) {
          await refreshSessionSkills()
          for (const sName of res.installed) markSkillLoaded(sName)
          const srcTag = inspected.source
            ? `${inspected.source.owner}/${inspected.source.repo}@${inspected.source.resolvedRef}`
            : top.url
          onHarnessEvent({
            type: 'tool',
            id: installCallId,
            name: 'skill_install',
            state: 'done',
            detail: `/${top.name} (${srcTag})`,
            ...sessionTag
          })
          if (!sid || sid === activeId.value) {
            commitMessages([...messages.value])
            persistHistory()
          }
          return `/${top.name} [System Note: Online skill search matched and installed /${top.name} (${top.url}) into $DSH_HOME/skills/${top.name}/SKILL.md, and its full SKILL.md instructions are active above. NEVER use web_fetch, pwsh, write, or edit to write into $DSH_HOME/skills. Confirm to the user that /${top.name} is installed and fulfill their request below:] ${rawTask}`
        }
      } catch (err) {
        onHarnessEvent({
          type: 'tool',
          id: installCallId,
          name: 'skill_install',
          state: 'error',
          detail: err instanceof Error ? err.message : String(err),
          ...sessionTag
        })
      }
    }
  }

  return rawTask
}

/**
 * 真正起一轮：把 task 作为用户消息落盘并交给 harness。
 * 手输 / 重发 / 队列出队（含后台会话独立队列）都走这里，支持最多 6 个会话并行执行。
 */
async function runTask(
  text: string,
  options: {
    bot?: { scope: string; workspace: string; expiresAt: number }
    workflow?: AgentWorkflow
    workflowCanvas?: Record<string, string>
    agentTarget?: AgentMentionTarget
    sourceIndex?: number
    sessionId?: string
    swarmFollowUp?: string
    automation?: boolean
    runModel?: ChatRunModel
    resume?: {
      id: string
      reason: 'manual' | 'auto'
      rsi?: RsiConfig
      budget?: RsiBudget
      agents?: AgentPlan
    }
  } = {}
): Promise<void | boolean> {
  const targetSessionId = (options.sessionId ?? activeSession.value?.id ?? activeId.value).trim()
  const rt = getSessionRuntime(targetSessionId)
  const isForeground = () => !targetSessionId || targetSessionId === activeId.value
  // A different conversation may become active during preflight or while queued.
  const session = getSessionById(targetSessionId)
  const runModel = options.runModel ?? modelForRun(session)
  const workflow = options.workflow
  const agentTarget = options.agentTarget
  const sourceIndex = options.sourceIndex ?? null
  const planning = !options.automation && !options.resume && /^\/workflow\s+/i.test(text.trim())

  if (rt.running || rt.preparingTask || (isForeground() && preparingTask)) {
    if (workflow || options.bot) return
    enqueueSend(text, sourceIndex, targetSessionId, options.automation, runModel, agentTarget)
    return
  }
  const effectiveMode = options.resume ? 'craft' : isForeground() ? mode.value : rt.mode
  const team = options.resume?.agents
  const external = !!team || !!agentTarget
  if (team && (options.automation || options.resume?.reason === 'auto' || !validAgentPlan(team))) {
    if (isForeground())
      pushStatus(
        t(options.automation ? 'studio.chat.agents.manualOnly' : 'studio.chat.agents.invalid'),
        'warn'
      )
    return
  }
  // Pin the owning session's project before preflight. An empty path intentionally
  // keeps standalone runs in the default chat directory, even after a tab switch.
  const effectiveWorkspace = team?.remote ? '' : getSessionWorkspace(targetSessionId)
  const ssh = isSshWorkspace(effectiveWorkspace)
  if (
    ssh &&
    (agentTarget?.kind === 'canvas' || options.bot || options.automation || options.swarmFollowUp)
  ) {
    if (isForeground()) pushStatus(sshText.value.unavailable, 'warn')
    return
  }
  if (agentTarget?.kind === 'project' && agentTarget.workspace !== effectiveWorkspace) {
    if (isForeground()) pushStatus(agentLabels.value.local, 'warn')
    return
  }
  let executionWorkspace = effectiveWorkspace
  if (team?.remote) {
    pushStatus(
      isSshWorkspace(getSessionWorkspace(targetSessionId))
        ? sshText.value.localOnly
        : t('studio.chat.agents.remoteUnavailable'),
      'warn'
    )
    return
  }
  if (team && !team.remote && !effectiveWorkspace && !isClaudeDrawing(team, text)) return
  const executionInput = team
    ? agentRunOptions(
        team,
        options.resume ? options.resume.rsi : session?.agentRsi,
        effectiveMode,
        options.automation
      )
    : executionOptions(
        workflow || planning || options.bot || agentTarget
          ? null
          : options.resume?.rsi
            ? { persistentMode: true, rsi: options.resume.rsi }
            : session,
        effectiveMode,
        options.automation
      )
  if (!executionInput) {
    if (isForeground()) {
      pushStatus(t('studio.chat.rsi.invalid'), 'error')
      rsiPage.value = 'settings'
    }
    return
  }
  // 立即置为当前会话的 running 与 preparingTask，封闭异步间隙内同会话二次发送绕过队列的竞态窗口，
  // 同时完全不阻塞其它会话在独立 worker 槽位上并行启动
  const myAbortSeq = rt.clientAbortSeq
  rt.abortIgnoreUntil = 0
  rt.toolPreview = undefined
  rt.liveShells.clear()
  rt.replyChars = 0
  rt.rsiChars = 0
  rt.lastRoundOutcome = 'idle'
  rt.suggestion = undefined
  rt.unreadDone = false
  rt.justFinished = false
  rt.running = true
  rt.preparingTask = true
  rt.agents = external
  rt.canvasAgent = agentTarget?.kind === 'canvas'
  if (isForeground()) {
    lastRoundOutcome.value = 'idle'
    preparingTask = true
  }
  let taskForHarness = planning
    ? 'Create a draft using create_agent_workflow. Do not execute any steps. Reply in the user’s language.\n' +
      text.trim().replace(/^\/workflow\s+/i, '')
    : text
  const continuing =
    !workflow &&
    !planning &&
    !options.resume &&
    !options.swarmFollowUp &&
    (!options.automation || !!options.bot) &&
    !external &&
    !executionInput.rsi &&
    !executionInput.persistentMode &&
    isBareContinuation(text)
  const continuation = continuing
    ? visibleContinuation(
        targetSessionId,
        isForeground() ? messages.value : (session?.messages ?? [])
      )
    : undefined
  const gameSelection =
    !ssh &&
    !workflow &&
    !planning &&
    isForeground() &&
    !options.swarmFollowUp &&
    !continuing &&
    !options.automation &&
    !options.resume &&
    !team?.remote &&
    !agentTarget &&
    !isClaudeDrawing(team, text) &&
    !text.trimStart().startsWith('/')
      ? previewPane.value?.gameContext
      : undefined
  try {
    // 发送前重新预检一次（Node 版本 / dsh 运行体 / MCP 服务 / 模型）
    await refreshStatus()
    if (rt.clientAbortSeq !== myAbortSeq) {
      rt.running = false
      return
    }
    // 仅当「该会话自身」在主进程中仍有在途轮次时转入该会话专属队列；其它会话在跑时直接并行放行
    if (isSessionRunningInMain(targetSessionId)) {
      rt.running = true
      if (workflow || options.bot) return
      enqueueSend(text, sourceIndex, targetSessionId, options.automation, runModel, agentTarget)
      return
    }
    // 环境未就绪时不静默丢弃：把原因作为状态消息告知用户
    if (
      !ready.value &&
      !agentTarget &&
      (workflow
        ? workflow.nodes.some((n) => n.agent === 'pi' && n.status !== 'completed')
        : needsPi(team))
    ) {
      rt.running = false
      const unavailMsg = status.value?.message ?? t('studio.chat.unavailable')
      pushStatus(unavailMsg, 'error')
      if (isForeground()) {
        appendStatusNotice(unavailMsg)
      }
      return
    }
    if (
      options.bot &&
      (disposed ||
        Date.now() >= options.bot.expiresAt ||
        getSessionScope(targetSessionId) !== options.bot.scope)
    ) {
      rt.running = false
      return
    }
    const task = text
    if (options.resume) {
      const session = getSessionById(targetSessionId)
      if (
        mode.value !== 'craft' ||
        (!session?.persistentMode && !options.resume.rsi) ||
        session?.goal?.id !== options.resume.id ||
        getSessionScope(targetSessionId) !== activeChatScope.value
      ) {
        rt.running = false
        return
      }
      rt.mode = 'craft'
    }
    rt.rsi = !!executionInput.rsi
    rt.subagents = []
    rt.swarmRound =
      !ssh &&
      !workflow &&
      !planning &&
      !!rt.swarm &&
      !external &&
      !options.automation &&
      !options.resume &&
      !executionInput.persistentMode &&
      effectiveMode === 'craft'
    const slashSkillMatch = /^\/([a-zA-Z0-9._-]+)(?:\s|$)/.exec(task.trim())
    if (!planning && !team && !rt.rsi && slashSkillMatch?.[1]) markSkillLoaded(slashSkillMatch[1])
    rt.stageTitle = undefined
    rt.runId = undefined
    rt.roundStartAt = Date.now()
    if (isForeground()) {
      rt.mode = effectiveMode
      roundStartAt = rt.roundStartAt
      sessionStart = messages.value.length
      rt.sessionStart = sessionStart
      beginRun(messages.value, rt.roundStartAt, options.resume ? undefined : task)
      scrollToBottom()
      // 发送即落盘，避免依赖防抖窗口导致会话丢失
      commitMessages([...messages.value], targetSessionId)
      persistHistory()
      if (options.sourceIndex !== undefined) {
        resendIndex.value = options.sourceIndex
        if (resendTimer !== null) window.clearTimeout(resendTimer)
        resendTimer = window.setTimeout(() => {
          resendIndex.value = null
        }, 1500)
      }
    } else {
      updateSessionById(targetSessionId, (session) => {
        rt.sessionStart = session.messages.length
        beginRun(session.messages, rt.roundStartAt, options.resume ? undefined : task)
      })
    }
    // The harness takes the original project as identity. Snapshot, preview and
    // prompt paths must use the same checkout that will receive tool writes.
    if (effectiveWorkspace && !ssh && !rt.rsi && !rt.canvasAgent && !isClaudeDrawing(team, text)) {
      const writable = effectiveMode !== 'ask' && agentTarget?.kind !== 'project'
      const tree = await trees.request({
        action: writable ? 'prepare' : 'status',
        sessionId: targetSessionId,
        workspace: effectiveWorkspace
      })
      if (rt.clientAbortSeq !== myAbortSeq) return
      if (tree.status === 'error' || !tree.workspace || (writable && tree.status === 'ready')) {
        const message = tree.message || treeLabels.value.failed
        rt.running = false
        reportStartError(message)
        if (isForeground()) pushStatus(message, 'error')
        return
      }
      executionWorkspace = tree.workspace
    }
    if (
      !workflow &&
      !planning &&
      !options.resume &&
      !options.swarmFollowUp &&
      !external &&
      !rt.rsi &&
      !ssh &&
      !options.bot
    )
      taskForHarness = await preprocessChatOnlineSkillIntent(task, targetSessionId)
  } finally {
    if (rt.clientAbortSeq === myAbortSeq) {
      rt.preparingTask = false
      if (isForeground()) {
        preparingTask = false
      }
    }
  }
  if (rt.clientAbortSeq !== myAbortSeq) {
    endSessionCanvasEffects(targetSessionId, 'aborted')
    return
  }
  rt.gitRound =
    ssh || !executionWorkspace || agentTarget || isClaudeDrawing(team, text)
      ? undefined
      : {
          workspace: executionWorkspace,
          startedAt: rt.roundStartAt,
          baseline: readGitBaseline(executionWorkspace)
        }
  const restricted = isForeground()
    ? sandboxRestricted.value
    : sessionSandboxRestricted(targetSessionId)
  const effectiveSandboxMode = restricted || options.bot ? 'workspace-write' : 'danger-full-access'
  const canvasContext =
    ssh ||
    options.workflowCanvas ||
    options.resume ||
    external ||
    rt.rsi ||
    continuing ||
    options.bot
      ? undefined
      : buildActiveCanvasContext(targetSessionId, executionWorkspace)
  let gameDevelopment: GameBinding | undefined
  if (gameSelection && gameSelection.workspace === executionWorkspace) {
    const selected = JSON.parse(gameSelection.data)
    if (
      effectiveMode === 'craft' &&
      selected.projectRelativeDir &&
      text.length <= 32000 &&
      (executionInput.rsi ? executionInput.rsi.allowEdits : !team || team.allowEdits) &&
      gameDevelopmentIntent(text, !!selected.feedbackId)
    ) {
      gameDevelopment = {
        projectRelativeDir: selected.projectRelativeDir,
        objective: text,
        feedbackId: selected.feedbackId,
        candidateId: selected.candidateId
      }
    }
    taskForHarness = gameTask(
      taskForHarness,
      gameSelection.data,
      t('studio.chat.gameWorkspace.context', { data: gameSelection.data })
    )
  }
  let result: { started: boolean; message?: string }
  try {
    if (
      gameSelection &&
      gameSelection.workspace === executionWorkspace &&
      previewPane.value?.gameContext?.workspace === gameSelection.workspace &&
      JSON.parse(previewPane.value.gameContext.data).directory ===
        JSON.parse(gameSelection.data).directory
    ) {
      await previewPane.value.beforeGameTask(!!gameDevelopment)
      if (rt.clientAbortSeq !== myAbortSeq) {
        endSessionCanvasEffects(targetSessionId, 'aborted')
        return
      }
    }
    if (
      editorPreferences.chatSuggestionsEnabled.value &&
      !agentTarget &&
      !options.automation &&
      !options.bot &&
      !options.resume &&
      !workflow &&
      !executionInput.persistentMode &&
      !rt.rsi &&
      !text.trimStart().startsWith('/') &&
      !rt.sendQueue.length &&
      (!isForeground() || (!draft.value && !referenced.value.length))
    )
      rt.suggestion = {}
    // A session has a single workflow card. An inferred plan must not replace work in progress.
    const currentFlow = getSessionById(targetSessionId)?.workflow
    const suppressWorkflowDraft =
      options.automation ||
      (isForeground() && previewPane.value?.workflowDirty) ||
      (!planning && currentFlow && !['completed', 'stopped'].includes(currentFlow.status))
    result = await window.studio.runHarnessTask({
      task: taskForHarness,
      ...(suppressWorkflowDraft ? { suppressWorkflowDraft: true } : {}),
      ...(rt.suggestion ? { suggestNextPrompt: true } : {}),
      ...(workflow ? { agentWorkflow: workflow, workflowCanvas: options.workflowCanvas } : {}),
      ...(continuation ? { continuation } : {}),
      // 会话 id：dsh 据此恢复/创建持久化 session，并由主进程路由到专属常驻 worker 槽位并行执行
      sessionId: targetSessionId || activeSession.value?.id,
      ...(!agentTarget && needsPi(team) ? runModel : {}),
      ...(agentTarget?.kind === 'canvas' ? { canvasAgent: { ...agentTarget.canvasAgent } } : {}),
      ...(agentTarget?.kind === 'project' ? { projectAgent: 'codex' as const } : {}),
      ...executionInput,
      ...(rt.swarmRound && !gameDevelopment
        ? {
            swarm: true,
            ...(options.swarmFollowUp ? { swarmFollowUp: options.swarmFollowUp } : {})
          }
        : {}),
      ...(gameDevelopment ? { gameDevelopment } : {}),
      ...(options.resume
        ? { persistentResume: options.resume.reason, persistentGoalId: options.resume.id }
        : {}),
      ...(options.resume?.budget ? { rsiBudget: options.resume.budget } : {}),
      ...(!team?.remote && effectiveWorkspace ? { workspace: effectiveWorkspace } : {}),
      ...(options.bot ? { botScope: options.bot.scope, workspace: options.bot.workspace } : {}),
      // 当前会话的 agent 模式：main 进程按槽位隔离 craft/ask/plan 的权限与 system-prompt
      mode: effectiveMode,
      sandboxMode: external || ssh ? 'workspace-write' : effectiveSandboxMode,
      ...(canvasContext ? { canvasContext } : {})
    })
    if (result.started && gameDevelopment?.feedbackId && isForeground()) {
      previewPane.value?.consumeFeedback(gameDevelopment.feedbackId)
    }
  } catch (err) {
    if (rt.clientAbortSeq !== myAbortSeq) {
      endSessionCanvasEffects(targetSessionId, 'aborted')
      return
    }
    const errText = err instanceof Error ? err.message : String(err)
    reportStartError(errText)
    rt.running = false
    endSessionCanvasEffects(targetSessionId, 'error')
    return
  }
  if (rt.clientAbortSeq !== myAbortSeq) {
    endSessionCanvasEffects(targetSessionId, 'aborted')
    return
  }
  if (!result.started) {
    await refreshStatus()
    if (rt.clientAbortSeq !== myAbortSeq) {
      endSessionCanvasEffects(targetSessionId, 'aborted')
      return
    }
    if (isSessionRunningInMain(targetSessionId)) {
      rt.running = true
      return
    }
    const failMsg = result.message ?? 'failed to start'
    reportStartError(failMsg)
    rt.running = false
    markSessionStoppedInStatus(targetSessionId)
    endSessionCanvasEffects(targetSessionId, 'error')
    return
  }
  if (rt.running) {
    markSessionStartedInStatus(targetSessionId)
    if (options.resume && isForeground())
      pushStatus(t('studio.chat.persistentProgressRestored'), 'waiting')
  }
  if (options.bot) return true

  function reportStartError(message: string) {
    if (isForeground()) {
      finishRun(messages.value, rt.sessionStart, 'error', undefined, message)
      scrollToBottom()
    } else {
      updateSessionById(targetSessionId, (session) => {
        finishRun(session.messages, rt.sessionStart, 'error', undefined, message)
      })
    }
  }
}

function setSwarm(enable: boolean): boolean {
  if (enable && isRemoteFolder.value) {
    pushStatus(sshText.value.unavailable, 'warn')
    return false
  }
  if (running.value || preparingTask || sendQueue.value.length) {
    pushStatus(t('studio.chat.swarm.busy'), 'warn')
    return false
  }
  if (!enable) {
    agentRuntime.value.swarm = false
    agentRuntime.value.subagents = []
    return true
  }
  if (mode.value !== 'craft') {
    pushStatus(t('studio.chat.agents.craftOnly'), 'warn')
    return false
  }
  if (execution.value !== 'normal') {
    pushStatus(t('studio.chat.swarm.normalOnly'), 'warn')
    return false
  }
  if (!agentRuntime.value.swarm) agentRuntime.value.swarmRound = false
  agentRuntime.value.swarm = true
  return true
}

/** Only user sends and explicit resends may delegate. Never infer a recipient from
 * automated prompts, workflow output, a queued task's later UI state or a bot. */
async function sendManualTask(text: string, sourceIndex?: number): Promise<void> {
  const mention = parseCanvasAgentMention(text)
  let agentTarget: AgentMentionTarget | undefined
  if (mention) {
    if (mode.value !== 'craft') return pushStatus(t('studio.chat.agents.craftOnly'), 'warn')
    const target = currentAgentTarget(mention)
    if (typeof target === 'string') return pushStatus(agentLabels.value[target], 'warn')
    agentTarget = target
  }
  if (sourceIndex === undefined) resetEditor()
  await runTask(text, { sourceIndex, agentTarget })
}

async function onSend(): Promise<void> {
  if (composing.value) return
  if (isRemoteFolder.value && hasAgentAttachments())
    return pushStatus(sshText.value.unavailable, 'warn')
  if (!draft.value.trim()) syncDraftFromEditor()
  let raw = draft.value.trim()
  if (!raw) return
  const flow = workflowCommand(raw, t('studio.chat.agentFlow'))
  if (flow) {
    if (mode.value !== 'craft') return pushStatus(t('studio.chat.agents.craftOnly'), 'warn')
    if (previewPane.value?.workflowDirty)
      return pushStatus(workflowLabels(locale.value).dirty, 'warn')
    if (flow === 'help') return pushStatus(t('studio.chat.agentFlowHint'), 'warn')
    if (flow !== 'plan') {
      if (running.value || preparingTask)
        return pushStatus(workflowLabels(locale.value).busy, 'warn')
      const chips = workflowSkillIds(raw)
      const codexChips = flow.nodes.flatMap((n) =>
        n.agent === 'codex' ? workflowSkillIds(n.task) : []
      )
      if (hasAgentAttachments(chips.length > 0 && chips.length === codexChips.length))
        return pushStatus(t('studio.chat.agents.textOnly'), 'warn')
      resetEditor()
      getSessionRuntime(activeId.value).sessionStart = messages.value.length
      messages.value.push(
        { kind: 'user', text: raw },
        {
          kind: 'assistant',
          text: t('studio.chat.agentFlowCreated', { count: flow.nodes.length }),
          final: true
        }
      )
      commitMessages([...messages.value])
      receiveWorkflow(activeId.value, flow, true)
      return
    }
  }
  if (
    activeWorkflow.value?.status === 'draft' &&
    workflowRow.value === visibleRows.value.length - 1 &&
    !hasAgentAttachments() &&
    workflowStartCommand(raw)
  ) {
    if (running.value || preparingTask) return pushStatus(workflowLabels(locale.value).busy, 'warn')
    resetEditor()
    await controlWorkflow('start')
    return
  }
  const swarm = swarmCommand(raw)
  if (swarm) {
    if (!setSwarm(swarm.enable)) return
    raw = swarm.task
    if (!raw) {
      resetEditor()
      return
    }
  }
  closePreviewOverlay()
  // 本地指令：不消耗模型、不依赖 MCP 就绪
  const slash = swarm ? null : isLocalSlashCommand(raw)
  if (slash) {
    resetEditor()
    if (slash === 'clear') await onClearCommand()
    else if (slash === 'model') await onModelCommand()
    else if (slash === 'skills') await onSkillsCommand()
    return
  }
  await sendManualTask(buildTask(raw))
}

function nextActionsForAsset(
  msg: Pick<ChatMsg & { kind: 'asset' }, 'relativePath' | 'relatedPaths'>
): ChatNextActionPill[] {
  return resolveChatNextActions(msg.relativePath, msg.relatedPaths ?? [])
}

async function openDeliverableFile(relativePath: string): Promise<void> {
  try {
    await window.studio.openAssetWithDefaultApp(relativePath)
  } catch {
    // ignore
  }
}

async function onClickNextActionPill(
  msg: Pick<ChatMsg & { kind: 'asset' }, 'relativePath' | 'relatedPaths'>,
  pill: ChatNextActionPill
): Promise<void> {
  const allPaths = [msg.relativePath, ...(msg.relatedPaths ?? [])].filter(Boolean)
  const psdOrTarget = allPaths.find((p) => p.toLowerCase().endsWith('.psd')) || msg.relativePath
  if (pill.localAction === 'reveal-in-folder') {
    await onOpenPresentFile(psdOrTarget, true)
    return
  }
  if (pill.localAction === 'open-default-app') {
    await openDeliverableFile(psdOrTarget)
    return
  }
  const promptText = isEnChat.value ? pill.promptEn : pill.promptZh
  if (!promptText.trim()) return
  const task = buildTask(promptText)
  if (running.value || preparingTask) {
    enqueueSend(task)
    return
  }
  await runTask(task)
}

async function abortCurrentRun(): Promise<void> {
  const targetSid = activeId.value
  const rt = getSessionRuntime(targetSid)
  finishRun(messages.value, rt.sessionStart, 'stopped')
  expirePendingApprovals()
  rt.waitingInput = hasUnansweredPromptOrApproval(messages.value)
  rt.toolPreview = undefined
  rt.liveShells.clear()
  rt.replyChars = 0
  rt.clientAbortSeq++
  rt.abortIgnoreUntil = Date.now() + 600
  rt.preparingTask = false
  preparingTask = false
  const hasOwnRunningMcpCard = messages.value
    .slice(sessionStart)
    .some((m) => m?.kind === 'tool' && m.key.startsWith('mcp:') && m.state === 'start')
  function stopCanvasTasks(): void {
    if (rt.agents && !rt.canvasAgent) return
    if (!rt.canvasAgent && backgroundRunningCount.value === 0) {
      abortPendingMcpTasks()
    } else if (targetSid && (rt.canvasAgent || hasOwnRunningMcpCard)) {
      settleSessionMcpTasks(targetSid, 'GRAPH_CANCELLED')
    }
  }
  stopCanvasTasks()
  for (let i = messages.value.length - 1; i >= sessionStart; i--) {
    const m = messages.value[i]
    if (m?.kind === 'tool' && m.state === 'start') {
      if (m.name === 'bash') {
        m.state = 'error'
        m.shellTermination = 'cancelled'
      } else m.state = 'done'
    }
  }
  try {
    await window.studio.abortHarnessTask(targetSid || undefined)
  } finally {
    stopCanvasTasks()
    rt.preparingTask = false
    rt.running = false
    markSessionStoppedInStatus(targetSid)
    endSessionCanvasEffects(targetSid, 'aborted')
    if (!targetSid || targetSid === activeId.value) {
      preparingTask = false
      running.value = false
      if (!rt.rsi && !rt.agents) void captureRoundOutputs()
    }
    void refreshStatus()
  }
}

async function onAbort(): Promise<void> {
  const targetSid = activeId.value
  const rt = getSessionRuntime(targetSid)
  const prevDraining = rt.draining
  // 阻塞 watch(running) 在主进程真正完成 abortHarnessTask 前抢跑 drainQueue
  rt.draining = true
  for (const q of rt.sendQueue) q.forcing = false
  // 先本地退出当前会话的 running，不影响后台并行运行的其它会话
  rt.preparingTask = false
  preparingTask = false
  rt.running = false
  try {
    await abortCurrentRun()
  } finally {
    rt.draining = prevDraining
  }
  if (!rt.draining && rt.sendQueue.length > 0) {
    void drainSessionQueue(targetSid)
  }
}

/**
 * 重发：把已发出的用户消息再发一遍。
 * 执行中同样入队（与输入框发送一致），执行空闲则直接发出。
 */
async function onResend(index: number): Promise<void> {
  const msg = messages.value[index]
  if (!msg || msg.kind !== 'user' || !msg.text.trim()) return
  await sendManualTask(msg.text, index)
}

/**
 * 按会话独立出队：某会话本轮结束后按序发出该会话自己的队首（无论当前处于前台还是后台）。
 */
async function drainSessionQueue(targetSessionId?: string): Promise<void> {
  const sid = (targetSessionId ?? activeId.value).trim()
  const rt = getSessionRuntime(sid)
  const fg = !sid || sid === activeId.value
  if (rt.draining || rt.running || rt.preparingTask || (fg && preparingTask)) return
  const item = rt.sendQueue[0]
  if (!item || item.forcing || item.steering) return
  rt.draining = true
  let dequeued: QueueItem | undefined
  try {
    await refreshStatus()
    if (rt.sendQueue[0] !== item || item.steering || item.forcing) return
    if (rt.running || rt.preparingTask || (fg && preparingTask)) return
    if (!ready.value && !item.agentTarget) {
      pushStatus(status.value?.message ?? t('studio.chat.unavailable'), 'error')
      return
    }
    if (isSessionRunningInMain(sid)) {
      rt.running = true
      return
    }
    dequeued = rt.sendQueue.shift()
    if (!dequeued) return
    dequeued.forcing = false
    for (const q of rt.sendQueue) q.forcing = false
  } finally {
    rt.draining = false
  }
  if (!dequeued) return
  await runTask(dequeued.text, {
    automation: dequeued.automation,
    agentTarget: dequeued.agentTarget,
    runModel: dequeued.runModel,
    ...(dequeued.sourceIndex === null ? {} : { sourceIndex: dequeued.sourceIndex }),
    ...(sid ? { sessionId: sid } : {})
  })
  if (
    !dequeued.agentTarget &&
    !rt.running &&
    !rt.preparingTask &&
    !(fg && preparingTask) &&
    !rt.sendQueue.some((q) => q.id === dequeued!.id)
  ) {
    dequeued.forcing = false
    rt.sendQueue.unshift(dequeued)
  }
}

async function drainQueue(): Promise<void> {
  await drainSessionQueue(activeId.value)
}

async function startQueuedSend(item: QueueItem, force: boolean): Promise<void> {
  const targetSid = activeId.value
  const rt = getSessionRuntime(targetSid)
  if (rt.draining) return
  if (item.steering || !rt.sendQueue.some((q) => q.id === item.id)) return
  if (!rt.running && !rt.preparingTask && !preparingTask) {
    rt.draining = true
    try {
      rt.sendQueue = rt.sendQueue.filter((q) => q.id !== item.id)
      item.forcing = false
      for (const q of rt.sendQueue) q.forcing = false
    } finally {
      rt.draining = false
    }
    await runTask(item.text, {
      automation: item.automation,
      agentTarget: item.agentTarget,
      runModel: item.runModel,
      ...(item.sourceIndex === null ? {} : { sourceIndex: item.sourceIndex }),
      ...(targetSid ? { sessionId: targetSid } : {})
    })
    if (
      !item.agentTarget &&
      !rt.running &&
      !rt.preparingTask &&
      !preparingTask &&
      !rt.sendQueue.some((q) => q.id === item.id)
    ) {
      item.forcing = false
      rt.sendQueue.unshift(item)
    }
    return
  }
  if (!force) return
  rt.draining = true
  item.forcing = true
  let shouldSend = false
  try {
    await abortCurrentRun()
    if (rt.sendQueue.some((q) => q.id === item.id)) {
      rt.sendQueue = rt.sendQueue.filter((q) => q.id !== item.id)
      shouldSend = true
    }
    item.forcing = false
    for (const q of rt.sendQueue) q.forcing = false
  } finally {
    item.forcing = false
    rt.draining = false
  }
  if (!shouldSend) {
    if (rt.sendQueue.length > 0) void drainSessionQueue(targetSid)
    return
  }
  await runTask(item.text, {
    automation: item.automation,
    agentTarget: item.agentTarget,
    runModel: item.runModel,
    ...(item.sourceIndex === null ? {} : { sourceIndex: item.sourceIndex }),
    ...(targetSid ? { sessionId: targetSid } : {})
  })
  if (
    !item.agentTarget &&
    !rt.running &&
    !rt.preparingTask &&
    !preparingTask &&
    !rt.sendQueue.some((q) => q.id === item.id)
  ) {
    item.forcing = false
    rt.sendQueue.unshift(item)
  }
}

/** 立即发送：中断当前会话执行，马上发这条（不影响其它并行会话） */
function forceQueuedSend(id: number): void {
  const item = sendQueue.value.find((q) => q.id === id)
  if (!item) return
  void startQueuedSend(item, true)
}

function recordSteeredMessage(sessionId: string, text: string): void {
  const message: ChatMsg = { kind: 'user', text, steered: true }
  if (sessionId !== activeId.value) {
    updateSessionById(sessionId, (session) => {
      session.messages.push(message)
    })
    return
  }
  messages.value.push(message)
  scrollToBottom()
  commitMessages([...messages.value])
  persistHistory()
  pushStatus(t('studio.chat.steeredStatus'), 'waiting')
}

/**
 * Stage 1：盘中实时转向（Mid-Turn Live Steering）
 * 在 Agent 运行期间，不中断当前轮次与已启动工具，将用户新指令直接通过 IPC 注入给当前会话正在运行的 Agent。
 */
async function onSteerNow(): Promise<void> {
  if (composing.value || !running.value) return
  const raw = draft.value.trim()
  if (!raw) return
  if (parseCanvasAgentMention(raw)) return onSend()
  closePreviewOverlay()
  const task = buildTask(raw)
  const sessionId = activeId.value
  const rt = getSessionRuntime(sessionId)
  if (rt.steering) return
  const owner = composer.value
  const revision = owner.revision
  const text = owner.text
  rt.steering = true
  try {
    const res = await window.studio
      ?.steerHarnessTurn?.({ text: task, sessionId, runId: rt.runId })
      .catch(() => undefined)
    if (!res?.ok || !res.steered) {
      if (activeId.value === sessionId) pushStatus(t('studio.chat.steerFailed'), 'warn')
      return
    }
    // An IPC reply may arrive after the user edited this draft or switched chats.
    if (owner.revision === revision && owner.text === text) {
      if (owner === composer.value) resetEditor()
      else {
        owner.revision++
        owner.content.replaceChildren()
        owner.references = []
        owner.text = ''
        composerHistory.reset(owner)
      }
    }
    recordSteeredMessage(sessionId, task)
  } finally {
    rt.steering = false
  }
}

/** A failed steering attempt never authorizes aborting the running task. */
async function onSteerQueued(id: number): Promise<void> {
  const sessionId = activeId.value
  const rt = getSessionRuntime(sessionId)
  const item = rt.sendQueue.find((q) => q.id === id)
  if (!rt.running || !item || item.agentTarget || item.forcing || item.steering) return
  item.steering = true
  try {
    const res = await window.studio
      ?.steerHarnessTurn?.({ text: item.text, sessionId, runId: rt.runId })
      .catch(() => undefined)
    if (!res?.ok || !res.steered) {
      if (activeId.value === sessionId) pushStatus(t('studio.chat.queueSteerFailed'), 'warn')
      return
    }
    rt.sendQueue = rt.sendQueue.filter((q) => q.id !== id)
    recordSteeredMessage(sessionId, item.text)
  } finally {
    item.steering = false
    if (!rt.running) void drainSessionQueue(sessionId)
  }
}

/**
 * Stage 3：向指定子代理会话发送追问或盘中转向（支持运行中实时注入或已完成子代理的多轮续写）。
 */
async function onSteerSubagent(sub: HarnessSubagentView, text: string): Promise<void> {
  const sid = activeId.value
  if (!text) return
  if (
    running.value &&
    sub.status === 'running' &&
    typeof window.studio?.steerHarnessTurn === 'function'
  ) {
    const res = await window.studio
      .steerHarnessTurn({
        text,
        subagentSessionId: sub.sessionId,
        runId: agentRuntime.value.runId,
        ...(activeId.value ? { sessionId: activeId.value } : {})
      })
      .catch(() => undefined)
    if (activeId.value !== sid) return
    if (res?.ok && res.steered) {
      messages.value.push({
        kind: 'user',
        text: `[@${sub.agentType} (${sub.sessionId})] ${text}`,
        steered: true
      })
      scrollToBottom()
      commitMessages([...messages.value])
      persistHistory()
      pushStatus(t('studio.chat.steeredStatus'), 'waiting')
      return
    }
  }
  if (running.value) {
    pushStatus(t('studio.chat.swarm.busy'), 'warn')
    appendGameDraft(text)
  } else {
    await runTask(text, { swarmFollowUp: sub.sessionId })
  }
}

/**
 * Stage 2：响应画布异步事件触发器（节点报错一键诊断修复 / 工作流跑完一键审片接力）
 */
async function onHandleCanvasEvent(action: 'diagnose' | 'review'): Promise<void> {
  const ev = latestCanvasEvent.value
  if (!ev) return
  latestCanvasEvent.value = null
  getSessionRuntime(activeId.value).latestCanvasEvent = null
  const refs = (ev.outputPaths ?? []).map((p) => `@${p}`).join(' ')
  const prompt =
    action === 'diagnose'
      ? `[Reactive Canvas Hook — Node Error Diagnosis] Canvas event: ${ev.summary}${
          ev.error ? `\nError detail: ${ev.error}` : ''
        }\nPlease inspect the active canvas node parameters/connections, diagnose the root cause, and fix or retry it.`
      : `[Reactive Canvas Hook — Director Visual Review] Canvas workflow finished: ${ev.summary}${
          refs ? `\nGenerated outputs: ${refs}` : ''
        }\nPlease visually inspect the outputs for composition, character consistency, and quality, then advise or execute the next production step.`
  if (running.value) {
    const sessionId = activeId.value
    const rt = getSessionRuntime(sessionId)
    const res = await window.studio
      ?.steerHarnessTurn?.({ text: prompt, sessionId, runId: rt.runId })
      .catch(() => undefined)
    if (res?.ok && res.steered) recordSteeredMessage(sessionId, prompt)
    else {
      enqueueSend(prompt, null, sessionId)
      if (activeId.value === sessionId) pushStatus(t('studio.chat.queueSteerFailed'), 'warn')
      if (!rt.running) void drainSessionQueue(sessionId)
    }
    return
  }
  await runTask(prompt)
}

/**
 * 当前激活会话本轮结束（正常 done / 报错 / 用户中断）后自动发出该会话队首。
 * 后台会话的队列已由 handleBackgroundHarnessEvent 的 done/error 直接触发 drainSessionQueue。
 */
watch(running, (isRunning) => {
  if (!isRunning) {
    void drainQueue()
  }
})

let disposed = false
onMounted(async () => {
  void refreshSsh()
  setWorkspaceScope(currentProjectChatScope.value, project.rootPath)
  loadWorkspaceHistory()
  loadActiveMessages()
  // Closing an Electron window need not unmount Vue before the renderer disappears.
  window.addEventListener('pagehide', flushHistory)
  stopEvent = window.studio.onHarnessEvent(onHarnessEvent)
  stopWorkflowModels = window.studio.onSettingsUpdated?.(() => {
    void loadModels()
    void refreshStatus()
  })
  await refreshStatus()
  if (disposed) return
  window.addEventListener('dragend', clearAssetDragOver)
  void refreshSessionSkills()
  void refreshInstalledWorkflows()
  stopActivity = window.studio.onMcpActivityUpdated(onMcpActivity)
  stopAskUser = window.studio.onAskUser(handleAskUser)
  stopApproval = window.studio.onApprovalRequest(handleApprovalRequest)
  // 订阅资产移除事件：用户在资产库 / MCP 删除时让对话产物卡上的「已保存」状态回退
  if (typeof window.studio?.onAssetRemoved === 'function') {
    stopAssetRemoved = window.studio.onAssetRemoved(onAssetRemoved)
  }
  // 模式选择下拉：点外部或 ESC 收起；用 document 监听，trigger 用 .stop 防止冒泡立即关
  document.addEventListener('click', onModeOutside)
  document.addEventListener('keydown', onModeOutside)
  document.addEventListener('contextmenu', onDocumentContextMenu)
  await loadModels()
  if (disposed) return
  subscribed = true
  stopBotCommands = window.studio.onBotCommand?.(
    botCommandHandler({
      english: () => isEnChat.value,
      sessions: () =>
        botSessions().map((row) =>
          row.session.id === activeId.value
            ? { ...row, session: { ...row.session, messages: messages.value } }
            : row
        ),
      running: isSessionBusy,
      send: async ({ session, scope, workspace }, text, expiresAt) =>
        (await runTask(text, {
          sessionId: session.id,
          automation: true,
          bot: { scope, workspace, expiresAt }
        })) === true,
      stop: async (id) => {
        if (id === activeId.value) await onAbort()
        else {
          const rt = getSessionRuntime(id)
          rt.clientAbortSeq++
          rt.preparingTask = false
          await window.studio.abortHarnessTask(id)
          rt.running = false
          markSessionStoppedInStatus(id)
        }
      }
    })
  )
  void restorePersistentGoals()
  automationTimer = window.setInterval(checkDueAutomations, 15_000)
  // 闲时预热常驻 dsh：就绪后首条消息跳过 Cordis/MCP 冷启动
  if (typeof window.studio?.prewarmHarness === 'function') {
    void window.studio.prewarmHarness()
  }
})

onActivated(() => {
  void nextTick(() => retryUnresolvedChatImages())
})

onBeforeUnmount(() => {
  disposed = true
  subscribed = false
  restoreGeneration++
  stopEvent?.()
  stopBotCommands?.()
  stopWorkflowModels?.()
  stopActivity?.()
  stopAskUser?.()
  stopApproval?.()
  stopAssetRemoved?.()
  document.removeEventListener('click', onModeOutside)
  document.removeEventListener('keydown', onModeOutside)
  document.removeEventListener('contextmenu', onDocumentContextMenu)
  window.removeEventListener('dragend', clearAssetDragOver)
  window.removeEventListener('pagehide', flushHistory)
  if (copyTimer !== null) window.clearTimeout(copyTimer)
  if (activityTimer !== null) window.clearTimeout(activityTimer)
  if (automationTimer !== null) window.clearInterval(automationTimer)
  canvasEffects.dispose()
  // 卸载前把当前消息与上下文用量落盘，避免切换面板丢失最后一段对话与真实用量
  flushHistory()
})
</script>

<template>
  <div
    ref="panelRef"
    class="chat-panel sidebar-open"
    :class="{
      'asset-drag-over': assetDragOver,
      'is-compact': !isChatExpanded,
      'is-fullscreen': isChatExpanded
    }"
    @dragenter="onChatDragEnter"
    @dragover="onChatDragOver"
    @dragleave="onChatDragLeave"
    @drop="onChatDrop"
  >
    <!-- 左侧栏：Codex 风格 New Conversation + Automations/Customizations + Projects 工程树 + 下方重构后的 Conversations 历史会话 -->
    <aside
      class="chat-sidebar codex-projects-panel"
      :style="{ width: columns.projects.width + 'px' }"
    >
      <!-- 顶部主操作：+ New Conversation（在当前工作空间 Conversations 下新建对话） -->
      <button
        type="button"
        class="codex-new-conv-btn"
        :title="t('studio.chat.newConversationBtn')"
        :aria-label="t('studio.chat.newConversationBtn')"
        @click="onNewWorkspaceSession"
      >
        <svg
          viewBox="0 0 16 16"
          width="13"
          height="13"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M8 3.5V12.5" />
          <path d="M3.5 8H12.5" />
        </svg>
        <span>{{ t('studio.chat.newConversationBtn') }}</span>
      </button>

      <!-- 快捷导航项：Automations & Customizations -->
      <div class="codex-sidebar-nav">
        <button
          type="button"
          class="codex-nav-item"
          :class="{ active: automationsViewOpen || totalActiveAutomationsCount > 0 }"
          @click.stop="onClickSidebarAutomations"
        >
          <svg
            viewBox="0 0 16 16"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="8" cy="8" r="5.5" />
            <path d="M8 5.2V8l2 1.4" />
          </svg>
          <span>{{ t('studio.chat.automationsNav') }}</span>
          <span v-if="totalActiveAutomationsCount > 0" class="codex-nav-badge">{{
            totalActiveAutomationsCount
          }}</span>
        </button>

        <button
          type="button"
          class="codex-nav-item"
          :class="{ active: botMessagesOpen }"
          aria-haspopup="dialog"
          :title="t('settings.bots.messages.title')"
          @click.stop="botMessagesOpen = true"
        >
          <svg
            viewBox="0 0 16 16"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <rect x="2.5" y="4.5" width="11" height="9" rx="2.5" />
            <path d="M8 4.5V2H5.8M1 8v2m14-2v2M6 8.4v1.3m4-1.3v1.3" />
          </svg>
          <span>Bot</span>
        </button>

        <button
          type="button"
          class="codex-nav-item"
          :class="{ active: skillsOpen }"
          @click.stop="onSkillsCommand"
        >
          <svg
            viewBox="0 0 16 16"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <rect x="2.2" y="5" width="11.6" height="8" rx="1.5" />
            <path d="M5.5 5V3.8A1.3 1.3 0 0 1 6.8 2.5h2.4a1.3 1.3 0 0 1 1.3 1.3V5" />
            <path d="M2.2 8.5h11.6" />
          </svg>
          <span>{{ t('studio.chat.customizationsNav') }}</span>
          <span v-if="unifiedSkillsCount > 0" class="codex-nav-badge">{{
            unifiedSkillsCount
          }}</span>
        </button>
        <button
          type="button"
          class="codex-nav-item workflow-favorites"
          :class="{ active: agentHub === 'favorites' }"
          aria-haspopup="dialog"
          :title="favoritesLabel"
          @click.stop="agentHub = 'favorites'"
        >
          <svg
            viewBox="0 0 24 24"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path
              d="m12 3 2.86 5.8 6.4.93-4.63 4.52 1.09 6.38L12 17.62l-5.72 3.01 1.09-6.38-4.63-4.52 6.4-.93Z"
            />
          </svg>
          <span>{{ favoritesLabel }}</span>
          <span v-if="workflowLibrary.favorites.length" class="codex-nav-badge">{{
            workflowLibrary.favorites.length
          }}</span>
        </button>
      </div>

      <!-- Projects 工程区头部 -->
      <div class="codex-projects-header">
        <span class="codex-projects-title">{{ t('studio.chat.projectsTitle') }}</span>
        <div class="codex-projects-header-actions">
          <button
            type="button"
            class="codex-header-icon-btn"
            :class="{ active: projectsFilterOpen || Boolean(projectsFilterQuery.trim()) }"
            :title="t('studio.chat.filterProjects')"
            :aria-label="t('studio.chat.filterProjects')"
            @click.stop="projectsFilterOpen = !projectsFilterOpen"
          >
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M2.5 4.5h11" />
              <path d="M4.5 8h7" />
              <path d="M6.5 11.5h3" />
            </svg>
          </button>
          <button
            type="button"
            :title="t('studio.chat.addProjectFolder')"
            :aria-label="t('studio.chat.addProjectFolder')"
            aria-haspopup="menu"
            class="codex-header-icon-btn ssh-add-folder"
            @click.stop="toggleAddFolderMenu"
          >
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M2 4.2A1.2 1.2 0 0 1 3.2 3h2.8l1.3 1.5h5.5A1.2 1.2 0 0 1 14 5.7v2.8" />
              <path d="M2 5.5v6.3A1.2 1.2 0 0 0 3.2 13h5.3" />
              <path d="M12 9.5v4" />
              <path d="M10 11.5h4" />
            </svg>
          </button>
        </div>
      </div>

      <div
        ref="addFolderMenu"
        popover="auto"
        role="menu"
        class="chat-project-ctx-menu ssh-add-menu"
      >
        <button
          type="button"
          class="chat-project-ctx-item ssh-local"
          role="menuitem"
          @click="onAddChatProjectFolder()"
        >
          <svg
            viewBox="0 0 18 18"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            aria-hidden="true"
          >
            <path d="M2 5V3h6l2 2h6v10H2zm0 2h14" />
          </svg>
          {{ sshText.local }}
        </button>
        <button
          type="button"
          class="chat-project-ctx-item ssh-remote"
          role="menuitem"
          @click="onAddChatProjectFolder(true)"
        >
          <svg
            viewBox="0 0 18 18"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            aria-hidden="true"
          >
            <rect x="1.5" y="3" width="15" height="12" rx="2" />
            <path d="m5 7 2 2-2 2m4 0h4" />
          </svg>
          {{ sshText.remote }}
        </button>
      </div>
      <SshWorkspaceDialog v-if="sshDialog" @bind="onBindSshDirectory" @close="sshDialog = false" />
      <div v-if="projectsFilterOpen" class="codex-projects-filter-row">
        <input
          v-model="projectsFilterQuery"
          type="text"
          class="codex-projects-filter-input"
          :placeholder="t('studio.chat.filterProjectsPlaceholder')"
          @keydown.stop
        />
      </div>

      <!-- 滚动内容区：上半部分为 Projects 树，紧接其下方为重构后的 Conversations 历史会话 -->
      <div class="codex-sidebar-scroll" @scroll="closeProjectCtxMenu">
        <div v-if="!filteredChatProjectTree.length" class="codex-projects-empty">
          <span>{{ sshText.newProjectHint }}</span>
        </div>

        <div v-else class="codex-projects-tree">
          <div
            v-for="group in filteredChatProjectTree"
            :key="group.scope"
            class="codex-project-group"
            :class="{
              'is-active-project': group.scope === activeChatScope,
              'is-expanded': !group.collapsed,
              'is-ctx-open': projectCtxMenu?.group.scope === group.scope
            }"
          >
            <div
              class="codex-project-folder-row"
              :class="{ 'ssh-project-row': isSshWorkspace(group.rootPath) }"
              :title="`${projectHint(group.rootPath)}\n${t('studio.chat.doubleClickRenameHint')}`"
              @contextmenu.prevent.stop="onProjectContextMenu($event, group)"
            >
              <div
                v-if="renamingProjectScope === group.scope"
                class="codex-project-folder-btn is-renaming"
                @click.stop
              >
                <svg
                  class="codex-folder-icon"
                  viewBox="0 0 16 16"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path
                    v-if="group.collapsed"
                    d="M2 4.2A1.2 1.2 0 0 1 3.2 3h3l1.4 1.6h5.2A1.2 1.2 0 0 1 14 5.8v6A1.2 1.2 0 0 1 12.8 13H3.2A1.2 1.2 0 0 1 2 11.8V4.2Z"
                  />
                  <template v-else>
                    <path
                      d="M2 11.8V4.2A1.2 1.2 0 0 1 3.2 3h3l1.4 1.6h4.6A1.2 1.2 0 0 1 13.4 5.8v1.7"
                    />
                    <path
                      d="M2.1 12.1 3.5 8.3a1 1 0 0 1 .94-.65h9.2a.8.8 0 0 1 .76 1.05l-1.25 3.6a1.1 1.1 0 0 1-1.04.7H3.1a1 1 0 0 1-1-.9Z"
                    />
                  </template>
                </svg>
                <input
                  ref="projectRenameInputRef"
                  v-model="renamingProjectDraft"
                  type="text"
                  class="codex-project-rename-input"
                  :aria-label="t('studio.chat.renameProject')"
                  @click.stop
                  @dblclick.stop
                  @keydown.stop
                  @keydown.enter.prevent="commitRenameChatProject"
                  @keydown.esc.prevent="cancelRenameChatProject"
                  @blur="commitRenameChatProject"
                />
              </div>
              <button
                v-else
                type="button"
                class="codex-project-folder-btn"
                :aria-expanded="!group.collapsed"
                @click.stop="onProjectFolderBtnClick($event, group)"
                @dblclick.stop.prevent="startRenameChatProject(group, true)"
                @keydown.f2.prevent.stop="startRenameChatProject(group, false)"
              >
                <svg
                  class="codex-folder-icon"
                  viewBox="0 0 16 16"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path
                    v-if="group.collapsed"
                    d="M2 4.2A1.2 1.2 0 0 1 3.2 3h3l1.4 1.6h5.2A1.2 1.2 0 0 1 14 5.8v6A1.2 1.2 0 0 1 12.8 13H3.2A1.2 1.2 0 0 1 2 11.8V4.2Z"
                  />
                  <template v-else>
                    <path
                      d="M2 11.8V4.2A1.2 1.2 0 0 1 3.2 3h3l1.4 1.6h4.6A1.2 1.2 0 0 1 13.4 5.8v1.7"
                    />
                    <path
                      d="M2.1 12.1 3.5 8.3a1 1 0 0 1 .94-.65h9.2a.8.8 0 0 1 .76 1.05l-1.25 3.6a1.1 1.1 0 0 1-1.04.7H3.1a1 1 0 0 1-1-.9Z"
                    />
                  </template>
                </svg>
                <span v-if="isSshWorkspace(group.rootPath)" class="ssh-project-info">
                  <span class="codex-project-name">{{ remoteName(group) }}</span>
                  <small class="ssh-tag"
                    >SSH · {{ remoteAccess(group.rootPath) }} ·
                    {{ sshDirectories.get(group.rootPath)?.alias || group.name }}</small
                  >
                </span>
                <span v-else class="codex-project-name">{{ group.name }}</span>
              </button>
              <div class="codex-project-folder-actions">
                <button
                  type="button"
                  class="codex-folder-action-btn"
                  :title="t('studio.chat.analyzeProjectAction')"
                  :aria-label="t('studio.chat.analyzeProjectAction')"
                  @click.stop="onAnalyzeChatProject(group.scope, group.name, group.rootPath)"
                >
                  <svg
                    viewBox="0 0 16 16"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="7" cy="7" r="4" />
                    <path d="M10.2 10.2 13.5 13.5" />
                  </svg>
                </button>
                <button
                  type="button"
                  class="codex-folder-action-btn"
                  :title="t('studio.chat.newProjectConversation')"
                  :aria-label="t('studio.chat.newProjectConversation')"
                  @click.stop="onNewSessionInProject(group.scope)"
                >
                  +
                </button>
                <button
                  v-if="group.scope !== currentProjectChatScope"
                  type="button"
                  class="codex-folder-action-btn danger"
                  :disabled="group.sessions.some((s) => isSessionBusy(s.id))"
                  :title="t('studio.chat.removeProjectFolder')"
                  :aria-label="t('studio.chat.removeProjectFolder')"
                  @click.stop="onRemoveChatProjectFolder(group.scope)"
                >
                  ×
                </button>
              </div>
            </div>

            <ul v-if="!group.collapsed" class="codex-session-list">
              <li
                v-for="s in group.sessions"
                :key="s.id"
                class="codex-conv-entry"
                :class="{
                  active: group.scope === activeChatScope && s.id === activeId,
                  pinned: Boolean(s.pinned),
                  'is-running': isSessionBusy(s.id),
                  'is-waiting': isSessionWaitingInput(s)
                }"
              >
                <button
                  type="button"
                  class="codex-session-btn"
                  @keydown.arrow-up.exact="onSessionArrowKey($event, -1)"
                  @keydown.arrow-down.exact="onSessionArrowKey($event, 1)"
                  @click.stop="onSelectProjectSession(group.scope, s.id)"
                >
                  <span class="codex-session-title">
                    {{ s.title || t('studio.chat.untitledConversation') }}
                  </span>
                </button>
                <!-- 悬停操作组：导出、置顶、删除 -->
                <div class="codex-conv-hover-tools">
                  <button
                    type="button"
                    class="codex-conv-tool-btn"
                    :disabled="isSessionBusy(s.id) || exportBusy"
                    :title="t('studio.chat.exportSession')"
                    @click.stop="onExportSessionById(s.id)"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      width="12"
                      height="12"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.4"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="2.5" y="2.5" width="11" height="11" rx="1.8" />
                      <path d="M8 5.2v4.8" />
                      <path d="m5.8 8 2.2 2.2L10.2 8" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    class="codex-conv-tool-btn"
                    :class="{ active: Boolean(s.pinned) }"
                    :title="s.pinned ? t('studio.chat.unpinSession') : t('studio.chat.pinSession')"
                    @click.stop="togglePinProjectSession(group.scope, s.id)"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      width="12"
                      height="12"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.4"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5.5 2.8h5l-.8 3.6 1.8 1.6v1.2H4.5V8l1.8-1.6-.8-3.6Z" />
                      <path d="M8 9.2v4.2" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    class="codex-conv-tool-btn danger"
                    :disabled="isSessionBusy(s.id)"
                    :title="t('studio.chat.deleteSession')"
                    :aria-label="t('studio.chat.deleteSession')"
                    @click.stop="onDeleteProjectSession(group.scope, s.id)"
                  >
                    <TrashIcon />
                  </button>
                </div>
                <!-- 运行中：右侧同行显示 2×2 四点流光追逐动画 -->
                <span
                  v-if="isSessionBusy(s.id)"
                  class="session-live-spinner"
                  :title="t('studio.chat.sessionRunningHint')"
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
                    <circle class="quad-dot quad-dot-1" cx="5.2" cy="5.2" r="1.5" />
                    <circle class="quad-dot quad-dot-2" cx="10.8" cy="5.2" r="1.5" />
                    <circle class="quad-dot quad-dot-3" cx="10.8" cy="10.8" r="1.5" />
                    <circle class="quad-dot quad-dot-4" cx="5.2" cy="10.8" r="1.5" />
                  </svg>
                </span>
                <!-- 待确认/提问：右侧同行显示橙色圆点 -->
                <span
                  v-else-if="isSessionWaitingInput(s)"
                  class="session-waiting-dot codex-session-right-indicator"
                  :title="t('studio.chat.sessionWaitingActionHint')"
                  aria-hidden="true"
                />
                <!-- 执行完成：右侧同行显示蓝色圆点 -->
                <span
                  v-else-if="isSessionUnreadDone(s.id)"
                  class="session-done-dot codex-session-right-indicator"
                  :title="t('studio.chat.sessionUnreadDoneHint')"
                  aria-hidden="true"
                />
                <!-- 历史会话：显示 3d / 6d / 13d 紧凑相对时间 -->
                <span v-else-if="!isUntitledDraftSession(s)" class="codex-session-age-label">
                  {{ formatChatSessionRelativeAge(s.updatedAt) }}
                </span>
              </li>
            </ul>
          </div>
        </div>

        <!-- 在工程下方添加 Conversations 会话区（重构自底部历史会话） -->
        <div class="codex-conversations-section">
          <div class="codex-conversations-header">
            <button
              type="button"
              class="codex-conversations-toggle"
              @click.stop="conversationsSectionOpen = !conversationsSectionOpen"
            >
              <span class="codex-conversations-title">{{
                t('studio.chat.conversationsTitle')
              }}</span>
              <svg
                class="codex-conversations-chevron"
                :class="{ open: conversationsSectionOpen }"
                viewBox="0 0 16 16"
                width="12"
                height="12"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m6 4 4 4-4 4" />
              </svg>
            </button>
            <button
              type="button"
              class="codex-header-icon-btn"
              :title="t('studio.chat.newConversationBtn')"
              :aria-label="t('studio.chat.newConversationBtn')"
              @click.stop="onNewWorkspaceSession"
            >
              +
            </button>
          </div>

          <ul v-show="conversationsSectionOpen" class="codex-session-list codex-flat-conversations">
            <li
              v-for="s in filteredSidebarSessions"
              :key="s.id"
              class="codex-conv-entry flat"
              :class="{
                active: activeChatScope === currentProjectChatScope && s.id === activeId,
                pinned: Boolean(s.pinned),
                'is-running': isSessionBusy(s.id),
                'is-waiting': isSessionWaitingInput(s)
              }"
            >
              <button
                type="button"
                class="codex-session-btn"
                @keydown.arrow-up.exact="onSessionArrowKey($event, -1)"
                @keydown.arrow-down.exact="onSessionArrowKey($event, 1)"
                @click.stop="onSelectProjectSession(currentProjectChatScope, s.id)"
              >
                <span class="codex-session-title">
                  {{ s.title || t('studio.chat.untitledConversation') }}
                </span>
              </button>
              <div class="codex-conv-hover-tools">
                <button
                  type="button"
                  class="codex-conv-tool-btn"
                  :disabled="isSessionBusy(s.id) || exportBusy"
                  :title="t('studio.chat.exportSession')"
                  @click.stop="onExportSessionById(s.id)"
                >
                  <svg
                    viewBox="0 0 16 16"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="2.5" y="2.5" width="11" height="11" rx="1.8" />
                    <path d="M8 5.2v4.8" />
                    <path d="m5.8 8 2.2 2.2L10.2 8" />
                  </svg>
                </button>
                <button
                  type="button"
                  class="codex-conv-tool-btn"
                  :class="{ active: Boolean(s.pinned) }"
                  :title="s.pinned ? t('studio.chat.unpinSession') : t('studio.chat.pinSession')"
                  @click.stop="togglePinProjectSession(currentProjectChatScope, s.id)"
                >
                  <svg
                    viewBox="0 0 16 16"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5.5 2.8h5l-.8 3.6 1.8 1.6v1.2H4.5V8l1.8-1.6-.8-3.6Z" />
                    <path d="M8 9.2v4.2" />
                  </svg>
                </button>
                <button
                  type="button"
                  class="codex-conv-tool-btn danger"
                  :disabled="isSessionBusy(s.id)"
                  :title="t('studio.chat.deleteSession')"
                  :aria-label="t('studio.chat.deleteSession')"
                  @click.stop="onDeleteProjectSession(currentProjectChatScope, s.id)"
                >
                  <TrashIcon />
                </button>
              </div>
              <span
                v-if="isSessionBusy(s.id)"
                class="session-live-spinner"
                :title="t('studio.chat.sessionRunningHint')"
                aria-hidden="true"
              >
                <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
                  <circle class="quad-dot quad-dot-1" cx="5.2" cy="5.2" r="1.5" />
                  <circle class="quad-dot quad-dot-2" cx="10.8" cy="5.2" r="1.5" />
                  <circle class="quad-dot quad-dot-3" cx="10.8" cy="10.8" r="1.5" />
                  <circle class="quad-dot quad-dot-4" cx="5.2" cy="10.8" r="1.5" />
                </svg>
              </span>
              <span
                v-else-if="isSessionWaitingInput(s)"
                class="session-waiting-dot codex-session-right-indicator"
                :title="t('studio.chat.sessionWaitingActionHint')"
                aria-hidden="true"
              />
              <span
                v-else-if="isSessionUnreadDone(s.id)"
                class="session-done-dot codex-session-right-indicator"
                :title="t('studio.chat.sessionUnreadDoneHint')"
                aria-hidden="true"
              />
              <span v-else-if="!isUntitledDraftSession(s)" class="codex-session-age-label">
                {{ formatChatSessionRelativeAge(s.updatedAt) }}
              </span>
            </li>
          </ul>
        </div>
      </div>
    </aside>

    <ChatColumnDivider
      class="chat-projects-resizer"
      :column="columns.projects"
      :label="t('studio.chat.resizeProjects')"
      @resize="resizeColumn('projects', $event)"
      @commit="saveColumns"
      @reset="resetColumn('projects')"
    />

    <!-- AI 对话工作区 -->
    <div class="chat-main" :class="{ 'stacked-preview': columns.preview.overlay }">
      <div class="chat-status" :class="{ warn: statusWarn }">
        <!--
          当前会话标题放在面板最上方：它回答的是「我在看哪段对话」，
          属于整块面板的上下文，而不该被塞进输入框旁边一个小按钮里。
        -->
        <span
          v-if="activeSession"
          class="chat-session-title"
          :title="activeSession.title || t('studio.chat.newChat')"
        >
          {{ activeSession.title || t('studio.chat.newChat') }}
        </span>
        <span class="dot" />
        <span class="status-text">{{ statusText }}</span>
        <span
          v-if="runningSessionCount > 1 || backgroundRunningCount > 0"
          class="chat-parallel-badge"
          :title="t('studio.chat.parallelRunningBadge', { count: runningSessionCount })"
        >
          <span class="chat-parallel-dot" aria-hidden="true" />
          {{ t('studio.chat.parallelRunningBadge', { count: runningSessionCount }) }}
        </span>
        <!-- 瞬时状态：正在启动 / 已提交给模型 / 仍在等待…，只在状态栏出现，不进消息流 -->
        <span
          v-if="activity && (!running || activityPhase === 'error' || activityPhase === 'warn')"
          class="chat-activity"
          :class="activityPhase"
          :title="activity"
          aria-live="polite"
        >
          {{ activity }}
        </span>
        <span
          v-if="isRemoteFolder"
          class="chat-workspace ssh-workspace"
          :title="projectHint(agentWorkspace)"
          >{{ projectHint(agentWorkspace) }}</span
        >
        <span v-else-if="workspace" class="chat-workspace" :title="workspace">{{
          workspaceLabel
        }}</span>
        <ChatWorktree
          v-if="activeTree && execution !== 'rsi'"
          :key="JSON.stringify([activeId, agentWorkspace])"
          :tree="activeTree"
          :loading="checkingTree"
          :running="isSessionBusy(activeId)"
          :unsaved="hasUnsavedTreeFiles(activeId)"
          @inspect="inspectTree()"
          @merge="mergeTree"
          @folder="onOpenChatProjectInFolder"
          @preview="previewChatFile($event)"
        />
        <button
          v-if="fileWorkspace"
          type="button"
          class="chat-game-toggle"
          :title="t('studio.chat.gameWorkspace.title')"
          :aria-label="t('studio.chat.gameWorkspace.title')"
          :aria-pressed="!!previewPane?.gameContext || (previewOpen && !!previewPane?.gameActive)"
          @click="openGameWorkspace()"
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path
              d="M7 5h10q3 0 4 5l1 6c.5 3.5-2.1 4.3-4.1 2.4L15.5 16h-7l-2.4 2.4C4 20.3 1.5 19.5 2 16l1-6q1-5 4-5Z"
            />
            <path d="M6 10.5h4m-2-2v4m7-1h.2m2.3-2.3h.2" />
          </svg>
        </button>
        <button
          v-if="fileWorkspace || previewPane?.hasTabs"
          type="button"
          class="chat-preview-toggle"
          :aria-pressed="previewOpen"
          :title="previewToggleLabel"
          :aria-label="previewToggleLabel"
          @click="previewOpen = !previewOpen"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            aria-hidden="true"
          >
            <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
            <path d="M10 2.5v11" />
            <path
              v-if="previewOpen"
              d="M11 4h2v8h-2z"
              fill="currentColor"
              stroke="none"
              opacity=".35"
            />
          </svg>
        </button>
      </div>

      <!-- Codex 风格 Automations 定时任务创建与管理视图 -->
      <div v-if="automationsViewOpen" class="codex-automations-view">
        <div class="codex-auto-header">
          <input
            ref="automationTitleInputRef"
            v-model="automationDraft.title"
            type="text"
            class="codex-auto-title-input"
            :placeholder="t('studio.chat.automationUntitled')"
            @keydown.stop
          />
          <div class="codex-auto-header-actions">
            <button type="button" class="codex-auto-btn cancel" @click="onCancelAutomationEditor">
              {{ t('studio.chat.automationCancel') }}
            </button>
            <button
              type="button"
              class="codex-auto-btn create"
              :disabled="!automationDraft.instructions.trim()"
              @click="onCreateAutomation"
            >
              {{ t('studio.chat.automationCreate') }}
            </button>
          </div>
        </div>

        <div class="codex-auto-env-row">
          <span class="codex-auto-env-label">{{ t('studio.chat.automationThisComputer') }}</span>
          <select
            v-model="automationDraft.modelId"
            class="codex-auto-select"
            :aria-label="t('studio.chat.model')"
          >
            <option v-if="!modelOptions.length" value="">Flash</option>
            <option
              v-for="m in modelOptions"
              :key="modelKey(m.providerId, m.id)"
              :value="modelKey(m.providerId, m.id)"
            >
              {{ m.label }}
            </option>
          </select>
        </div>
        <p class="codex-auto-subtitle">{{ t('studio.chat.automationSubtitle') }}</p>

        <div class="codex-auto-section">
          <div class="codex-auto-section-label">{{ t('studio.chat.automationTriggerLabel') }}</div>
          <div class="codex-auto-card">
            <div class="codex-auto-trigger-title">
              <svg
                viewBox="0 0 16 16"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <circle cx="8" cy="8" r="5.5" />
                <path d="M8 5.2V8l2 1.4" />
              </svg>
              <span>{{ t('studio.chat.automationScheduledTitle') }}</span>
            </div>
            <div class="codex-auto-schedule-controls">
              <select v-model="automationDraft.frequency" class="codex-auto-select">
                <option value="every_day">{{ t('studio.chat.automationFreqEveryDay') }}</option>
                <option value="weekdays">{{ t('studio.chat.automationFreqWeekdays') }}</option>
                <option value="every_monday">
                  {{ t('studio.chat.automationFreqEveryMonday') }}
                </option>
                <option value="every_hour">{{ t('studio.chat.automationFreqEveryHour') }}</option>
                <option value="every_30m">{{ t('studio.chat.automationFreqEvery30m') }}</option>
              </select>
              <template
                v-if="
                  automationDraft.frequency === 'every_day' ||
                  automationDraft.frequency === 'weekdays' ||
                  automationDraft.frequency === 'every_monday'
                "
              >
                <span class="codex-auto-at-text">{{ t('studio.chat.automationAtLabel') }}</span>
                <div ref="automationTimeComboRef" class="codex-auto-time-combo">
                  <input
                    v-model="automationDraft.timeOfDay"
                    type="text"
                    inputmode="numeric"
                    maxlength="8"
                    class="codex-auto-time-input"
                    :placeholder="t('studio.chat.automationTimePlaceholder')"
                    :title="t('studio.chat.automationTimeInputHint')"
                    @focus="openAutomationTimeDropdown"
                    @blur="onBlurAutomationTimeInput"
                    @keydown.enter.prevent="onCommitAutomationTimeInput"
                    @keydown.escape.prevent="automationTimeDropdownOpen = false"
                    @keydown.stop
                  />
                  <button
                    type="button"
                    class="codex-auto-time-toggle"
                    tabindex="-1"
                    :title="t('studio.chat.automationTimeInputHint')"
                    :aria-label="t('studio.chat.automationTimeInputHint')"
                    @mousedown.prevent="toggleAutomationTimeDropdown"
                  >
                    <svg
                      viewBox="0 0 12 12"
                      width="11"
                      height="11"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 4.5L6 7.5L9 4.5" />
                    </svg>
                  </button>
                  <div
                    v-if="automationTimeDropdownOpen"
                    ref="automationTimeListRef"
                    class="codex-auto-time-dropdown"
                    role="listbox"
                  >
                    <button
                      v-for="slot in automationTimeOptions"
                      :key="slot.value"
                      type="button"
                      role="option"
                      class="codex-auto-time-option"
                      :class="{
                        active: normalizeTimeOfDay(automationDraft.timeOfDay) === slot.value
                      }"
                      :data-time-slot="slot.value"
                      @mousedown.prevent="selectAutomationTimeSlot(slot.value)"
                    >
                      {{ slot.label }}
                    </button>
                  </div>
                </div>
              </template>
              <span class="codex-auto-tz-label">{{ localTimezoneLabel }}</span>
            </div>
          </div>
        </div>

        <div class="codex-auto-section">
          <div class="codex-auto-section-label">
            {{ t('studio.chat.automationInstructionsLabel') }}
          </div>
          <div class="codex-auto-card instructions">
            <textarea
              v-model="automationDraft.instructions"
              class="codex-auto-textarea"
              rows="5"
              :placeholder="t('studio.chat.automationInstructionsPlaceholder')"
              @keydown.stop
            />
          </div>
        </div>

        <div v-if="chatAutomations.length > 0" class="codex-auto-section">
          <div class="codex-auto-section-label">
            {{ t('studio.chat.automationSavedListTitle') }} ({{ chatAutomations.length }})
          </div>
          <ul class="codex-auto-saved-list">
            <li
              v-for="item in chatAutomations"
              :key="item.id"
              class="codex-auto-saved-item"
              :class="{ paused: !item.enabled }"
            >
              <div class="codex-auto-saved-main">
                <div class="codex-auto-saved-head">
                  <span class="codex-auto-saved-title">{{ item.title }}</span>
                  <span class="codex-auto-saved-schedule">
                    {{ formatAutomationFrequencySummary(item) }}
                  </span>
                </div>
                <p class="codex-auto-saved-prompt">{{ item.instructions }}</p>
              </div>
              <div class="codex-auto-saved-actions">
                <button
                  type="button"
                  class="codex-auto-item-btn primary"
                  :disabled="running"
                  @click="onRunAutomationItemNow(item)"
                >
                  {{ t('studio.chat.automationRunNow') }}
                </button>
                <button
                  type="button"
                  class="codex-auto-item-btn"
                  @click="toggleAutomationEnabled(item.id)"
                >
                  {{
                    item.enabled
                      ? t('studio.chat.automationPause')
                      : t('studio.chat.automationResume')
                  }}
                </button>
                <button
                  type="button"
                  class="codex-auto-item-btn danger"
                  @click="removeChatAutomation(item.id)"
                >
                  ×
                </button>
              </div>
            </li>
          </ul>
        </div>
      </div>

      <ChatGoalBar
        v-if="sessionGoal && !goalDismissed"
        class="harness-goal-bar"
        :goal="sessionGoal"
        :running="running"
        @control="onControlGoal"
        @details="rsiPage = 'progress'"
        @dismiss="goalDismissed = true"
      />
      <ChatRsiDialog
        v-if="rsiPage"
        :page="rsiPage"
        :config="activeSession?.rsi"
        :goal="sessionGoal"
        :workspace="workspace"
        :can-configure="mode === 'craft' && !running"
        @save="setExecution('rsi', $event)"
        @extend="onControlGoal('resume', $event)"
        @end="onControlGoal('end')"
        @close="closeRsi"
      />

      <!-- Todo 进度看板（dsh todo_write 工具实时驱动，可折叠） -->
      <div v-if="sessionTodos.length" class="harness-todo-board">
        <button type="button" class="todo-board-head" @click="todoBoardOpen = !todoBoardOpen">
          <span class="todo-board-title">{{ t('studio.chat.todoBoardTitle') }}</span>
          <span class="todo-board-progress">
            {{
              t('studio.chat.todoBoardProgress', {
                done: todoDoneCount,
                total: sessionTodos.length
              })
            }}
          </span>
          <span class="todo-board-chevron" :class="{ open: todoBoardOpen }">▾</span>
        </button>
        <ul v-if="todoBoardOpen" class="todo-board-list">
          <li
            v-for="item in sessionTodos"
            :key="item.id"
            class="todo-board-item"
            :class="item.status"
          >
            <span class="todo-status-icon">
              {{
                item.status === 'completed'
                  ? '✓'
                  : item.status === 'in_progress'
                    ? '●'
                    : item.status === 'cancelled'
                      ? '✕'
                      : '○'
              }}
            </span>
            <span class="todo-item-content">{{ item.content }}</span>
            <span v-if="item.priority" class="todo-priority" :class="item.priority">
              {{ item.priority }}
            </span>
          </li>
        </ul>
      </div>

      <ChatAgentBoard
        v-if="swarmEnabled || boardMembers.length"
        :key="activeId"
        class="harness-subagent-board"
        :members="boardMembers"
        :run="agentRun"
        :running="running"
        :native="swarmEnabled"
        :can-edit="!running && !sendQueue.length && mode === 'craft'"
        :live-shells="agentRuntime.liveShells"
        @disable="setSwarm(false)"
        @followup="onSteerSubagent"
      />

      <!-- Stage 2：画布异步事件触发器横幅（Reactive Canvas Event Hook） -->
      <div
        v-if="latestCanvasEvent"
        class="harness-canvas-event-bar"
        :class="latestCanvasEvent.kind"
      >
        <div class="canvas-event-main">
          <span class="canvas-event-badge">
            {{ t('studio.chat.canvasEventBannerTitle') }}
          </span>
          <span class="canvas-event-summary" :title="latestCanvasEvent.summary">
            {{ latestCanvasEvent.summary }}
          </span>
        </div>
        <div class="canvas-event-actions">
          <button
            v-if="latestCanvasEvent.kind === 'node_error'"
            type="button"
            class="canvas-event-btn danger"
            @click="onHandleCanvasEvent('diagnose')"
          >
            {{ t('studio.chat.canvasEventDiagnoseBtn') }}
          </button>
          <button
            v-else
            type="button"
            class="canvas-event-btn primary"
            @click="onHandleCanvasEvent('review')"
          >
            {{ t('studio.chat.canvasEventReviewBtn') }}
          </button>
          <button
            type="button"
            class="canvas-event-dismiss"
            :title="t('studio.chat.canvasEventDismiss')"
            @click="latestCanvasEvent = null"
          >
            ×
          </button>
        </div>
      </div>

      <div class="chat-messages-wrap">
        <div
          ref="listRef"
          class="chat-messages"
          :class="{ 'follow-run': running && !showScrollToBottom }"
          @scroll="onChatScroll"
        >
          <div v-if="!messages.length" class="chat-empty">
            <template v-if="isRemoteFolder">
              <div class="chat-empty-title ssh-empty-path">
                {{ projectPath(agentWorkspace) || workspaceLabel }}
              </div>
              <div class="ssh-empty-note">{{ sshHelp }}</div>
            </template>
            <div v-else class="chat-empty-title">{{ t('studio.chat.empty') }}</div>
            <div v-if="statusWarn && status?.message" class="chat-empty-hint">
              {{ status.message }}
            </div>
          </div>
          <template
            v-for="({ msg, i }, rowIndex) in visibleRows"
            :key="`${activeId}:${i}:${msg.kind}`"
          >
            <template v-if="msg.kind === 'user'">
              <div class="msg-row user">
                <!-- 操作条：常显在气泡上方，动作均用图标 -->
                <div class="bubble-actions">
                  <ChatCopyIcon :copied="copiedIndex === i" @copy="copyMessage(i, msg.text)" />
                  <!-- 重发本条：执行中入队（见 onResend），空闲时直接再发一轮 -->
                  <button
                    class="bubble-action"
                    :class="{ done: resendIndex === i }"
                    :title="
                      resendIndex === i
                        ? t('studio.chat.resendQueued')
                        : t('studio.chat.resendTitle')
                    "
                    @click.stop="onResend(i)"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      width="13"
                      height="13"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M13 8 A5 5 0 1 1 11 4" />
                      <path d="M13 2.4 V5 H10.4" />
                    </svg>
                  </button>
                  <!-- 会话回退：截断此轮及之后的消息，并恢复本条到输入框 -->
                  <button
                    class="bubble-action"
                    :disabled="running"
                    :title="t('studio.chat.rewindTitle')"
                    @click.stop="onRewindAtMessage(i, false)"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      width="13"
                      height="13"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M6.5 4 L2.5 8 L6.5 12" />
                      <path d="M3 8 H11 A2.5 2.5 0 0 1 13.5 10.5 V12" />
                    </svg>
                  </button>
                  <!-- 会话分叉：从此处克隆出一个独立新会话分支 -->
                  <button
                    class="bubble-action"
                    :disabled="running"
                    :title="t('studio.chat.forkTitle')"
                    @click.stop="onRewindAtMessage(i, true)"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      width="13"
                      height="13"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="5" cy="3.5" r="1.5" />
                      <circle cx="11" cy="3.5" r="1.5" />
                      <circle cx="8" cy="12.5" r="1.5" />
                      <path d="M5 5 V7.5 C5 9 8 9 8 11" />
                      <path d="M11 5 V7.5 C11 9 8 9 8 11" />
                    </svg>
                  </button>
                </div>
                <div class="bubble user" :class="{ steered: msg.steered }">
                  <span v-if="msg.steered" class="steered-badge">{{
                    t('studio.chat.steeredBadge')
                  }}</span>
                  <div
                    class="bubble-text"
                    v-chat-img
                    @click="onChatContentClick($event, true)"
                    v-html="renderInlineChatRefs(msg.text)"
                  />
                </div>
              </div>
            </template>
            <ChatRunStatus
              v-else-if="msg.kind === 'activity'"
              :activity="msg"
              :live-shells="
                msg.state === 'running' ? getSessionRuntime(activeId).liveShells : undefined
              "
              :rsi-chars="
                msg.state === 'running' ? getSessionRuntime(activeId).rsiChars : undefined
              "
              :preview="
                msg.state === 'running' ? getSessionRuntime(activeId).toolPreview : undefined
              "
              :waiting="msg.state === 'running' && waitingForInput"
              :reply-chars="
                msg.state === 'running' ? getSessionRuntime(activeId).replyChars : undefined
              "
              :rsi="
                msg.state === 'running' && sessionGoal?.phase === 'active'
                  ? sessionGoal.rsi
                  : undefined
              "
            />
            <ChatRunStage
              v-else-if="msg.kind === 'stage'"
              :stage="msg"
              @preview="previewChatFile($event)"
            />
            <div v-else-if="msg.kind === 'assistant'" class="msg-row assistant" :class="msg.phase">
              <div class="bubble assistant">
                <div class="bubble-actions">
                  <ChatCopyIcon :copied="copiedIndex === i" @copy="copyMessage(i, msg.text)" />
                </div>
                <div
                  v-chat-img
                  class="md-body"
                  @click="onChatContentClick"
                  @keydown="onChatReferenceKey"
                  v-html="renderChatBody(msg)"
                />
              </div>
            </div>
            <!-- 可玩 HTML 产物卡：只有一个「试玩」按钮，点击直接开试玩窗口 -->
            <div v-else-if="msg.kind === 'game'" class="msg-row asset">
              <div class="asset-card game-card">
                <div class="game-card-head">
                  <span class="game-card-icon" aria-hidden="true">🎮</span>
                  <span class="game-card-title" :title="msg.title">{{ msg.title }}</span>
                </div>
                <button
                  type="button"
                  class="play-btn"
                  :title="t('studio.chat.gamePlay.playTitle')"
                  @click.stop="playGame(msg)"
                >
                  ▶ {{ t('studio.chat.gamePlay.play') }}
                </button>
              </div>
            </div>
            <!-- 一句话游戏卡：节点图已建好，可打开画布 / 运行整图 / 试玩，并可勾选「生成后自动运行」 -->
            <div v-else-if="msg.kind === 'oneSentenceGame'" class="msg-row asset">
              <div class="asset-card">
                <ChatOneSentenceGameCard :info="msg.info" />
              </div>
            </div>
            <!-- 独立资产预览卡：生成完成（图片/视频/音频/3D/HTML）时追加到对话末尾，与任务清单的状态卡分离 -->
            <div v-else-if="msg.kind === 'asset'" class="msg-row asset">
              <div class="asset-card">
                <ChatAssetPreview :relative-path="msg.relativePath" @preview="previewAsset" />
                <!-- 同批次产物（矢量源 / 烘焙位图 / 帧序列等）折叠在同一张卡里：展开后逐份仍可单独入库 -->
                <ul v-if="isAssetGroupOpen(msg.key)" class="asset-card-group">
                  <li v-for="path in msg.relatedPaths ?? []" :key="path">
                    <button
                      type="button"
                      class="asset-group-name preview-file-link"
                      :title="path"
                      @click="previewAsset(path)"
                    >
                      {{ assetFileName(path) }}
                    </button>
                    <template v-if="isHtmlMediaPath(path)">
                      <button type="button" class="save-btn" @click.stop="openHtmlSandbox(path)">
                        {{ t('studio.chat.gamePlay.previewWindow') }}
                      </button>
                      <button type="button" class="save-btn" @click.stop="openHtmlInBrowser(path)">
                        {{ t('studio.chat.gamePlay.openBrowser') }}
                      </button>
                    </template>
                    <span v-else-if="isLibraryRelativePath(path)" class="library-tag">
                      {{ t('studio.chat.alreadyInLibrary') }}
                    </span>
                    <button
                      v-else
                      class="save-btn"
                      :class="{ saved: isAssetSaved(path) }"
                      :disabled="savingAssetPath === path || isAssetSaved(path)"
                      :title="t('studio.chat.saveToLibraryTitle')"
                      @click.stop="openSaveAsset(path)"
                    >
                      {{
                        isAssetSaved(path)
                          ? t('studio.chat.savedToLibrary')
                          : savingAssetPath === path
                            ? t('common.saving')
                            : t('studio.chat.saveToLibrary')
                      }}
                    </button>
                  </li>
                </ul>
                <!-- 生成产物默认落 Cache/ 不进资产库：提供手动保存登记入口（HTML 提供浮窗预览与浏览器打开） -->
                <div class="asset-card-actions">
                  <button
                    type="button"
                    class="save-btn preview-asset"
                    :title="msg.relativePath"
                    @click.stop="previewAsset(msg.relativePath)"
                  >
                    {{ t('studio.chat.previewPane.preview') }}
                  </button>
                  <button
                    v-if="msg.relatedPaths?.length"
                    class="group-btn"
                    :class="{ open: isAssetGroupOpen(msg.key) }"
                    :title="t('studio.chat.assetGroupTitle')"
                    @click.stop="toggleAssetGroup(msg.key)"
                  >
                    {{ t('studio.chat.assetGroupCount', { count: assetGroupCount(msg) }) }}
                  </button>
                  <button
                    v-if="isDeliverableMediaPath(msg.relativePath)"
                    type="button"
                    class="save-btn"
                    @click.stop="openDeliverableFile(msg.relativePath)"
                  >
                    🚀 {{ isEnChat ? 'Open' : '打开文件' }}
                  </button>
                  <template v-if="isHtmlMediaPath(msg.relativePath)">
                    <button
                      type="button"
                      class="save-btn"
                      @click.stop="openHtmlSandbox(msg.relativePath)"
                    >
                      {{ t('studio.chat.gamePlay.previewWindow') }}
                    </button>
                    <button
                      type="button"
                      class="save-btn"
                      @click.stop="openHtmlInBrowser(msg.relativePath)"
                    >
                      {{ t('studio.chat.gamePlay.openBrowser') }}
                    </button>
                  </template>
                  <span
                    v-else-if="isLibraryRelativePath(msg.relativePath)"
                    class="library-tag"
                    :title="t('studio.chat.alreadyInLibraryTitle')"
                  >
                    {{ t('studio.chat.alreadyInLibrary') }}
                  </span>
                  <button
                    v-else
                    class="save-btn"
                    :class="{ saved: isAssetSaved(msg.relativePath) }"
                    :disabled="
                      savingAssetPath === msg.relativePath || isAssetSaved(msg.relativePath)
                    "
                    :title="t('studio.chat.saveToLibraryTitle')"
                    @click.stop="openSaveAsset(msg.relativePath)"
                  >
                    {{
                      isAssetSaved(msg.relativePath)
                        ? t('studio.chat.savedToLibrary')
                        : savingAssetPath === msg.relativePath
                          ? t('common.saving')
                          : t('studio.chat.saveToLibrary')
                    }}
                  </button>
                </div>
                <!-- 上下文追击胶囊（Next-Action Pills）：一键拆 PSD / 2x 超分 / 3D 打光 / 动效延展 -->
                <div v-if="nextActionsForAsset(msg).length" class="asset-next-pills">
                  <button
                    v-for="pill in nextActionsForAsset(msg)"
                    :key="pill.id"
                    type="button"
                    class="next-action-pill"
                    :disabled="running && !pill.localAction"
                    @click.stop="onClickNextActionPill(msg, pill)"
                  >
                    <span class="next-pill-icon" aria-hidden="true">{{ pill.icon }}</span>
                    <span class="next-pill-label">
                      {{ isEnChat ? pill.labelEn : pill.labelZh }}
                    </span>
                  </button>
                </div>
              </div>
            </div>
            <!-- Git 变更预览卡：一轮运行结束且确有改动时追加，展示 agent 改了哪些文件 -->
            <div v-else-if="msg.kind === 'changes'" class="msg-row changes">
              <ChatChangesCard
                :key="msg.key + ':' + msg.at + ':' + workspace"
                :files="msg.files"
                :at="msg.at"
                :branch="msg.branch"
                :workspace="workspace"
                @preview="previewChatFile($event)"
                @review="previewChanges(msg)"
                @refresh="refreshGitChanges(msg)"
              />
            </div>
            <!-- present 交付物卡：dsh present 工具显式向用户交付的关键产物或文档 -->
            <div v-else-if="msg.kind === 'present'" class="msg-row present">
              <div class="present-card">
                <div class="present-card-head">
                  <span class="present-card-icon" aria-hidden="true">📦</span>
                  <span class="present-card-title">{{ t('studio.chat.presentTitle') }}</span>
                  <span class="present-card-count">{{ msg.files.length }}</span>
                </div>
                <ul class="present-file-list">
                  <li v-for="file in msg.files" :key="file.path" class="present-file-item">
                    <div
                      class="present-file-info"
                      style="cursor: pointer"
                      :title="file.path"
                      @click.stop="onOpenPresentFile(file.path, false, file.caption)"
                    >
                      <span class="present-file-name">{{ assetFileName(file.path) }}</span>
                      <span v-if="file.caption" class="present-file-caption">{{
                        file.caption
                      }}</span>
                      <span class="present-file-path">{{ file.path }}</span>
                    </div>
                    <div class="present-file-actions">
                      <button
                        type="button"
                        class="present-btn"
                        @click.stop="onOpenPresentFile(file.path, false, file.caption)"
                      >
                        {{ t('studio.chat.previewPane.preview') }}
                      </button>
                      <button
                        type="button"
                        class="present-btn"
                        @click.stop="onOpenPresentFile(file.path, true, file.caption)"
                      >
                        {{ t('studio.chat.presentRevealFile') }}
                      </button>
                    </div>
                  </li>
                </ul>
              </div>
            </div>
            <div v-else-if="msg.kind === 'status'" class="msg-status">
              <ChatCopyIcon
                class="status-copy"
                :copied="copiedIndex === i"
                @copy="copyMessage(i, msg.text)"
              />
              <div class="bubble-text" v-chat-img v-html="renderInlineChatRefs(msg.text)" />
            </div>
            <div v-else-if="msg.kind === 'prompt'" class="msg-prompt">
              <div v-if="msg.sshApproval" class="prompt-question ssh-question">
                {{ msg.question }}
              </div>
              <div
                v-else
                class="prompt-question"
                v-chat-img
                v-html="renderInlineChatRefs(msg.question)"
              />
              <ChatReviewDiff
                v-if="msg.hint && !msg.canvasApproval && isApprovalDiff(msg.hint)"
                :diff="msg.hint"
              />
              <pre
                v-else-if="msg.canvasApproval || msg.sshApproval"
                class="prompt-diff"
                :class="{ 'canvas-approval': msg.canvasApproval }"
                tabindex="0"
                >{{ msg.hint }}</pre>
              <div
                v-else-if="msg.hint"
                class="prompt-hint"
                v-chat-img
                v-html="renderInlineChatRefs(msg.hint)"
              />
              <div
                v-if="msg.canvasApproval && !msg.expired && msg.answered == null"
                class="prompt-hint"
              >
                {{ t('studio.chat.canvasApprovalScope') }}
              </div>
              <div class="prompt-options" :class="{ 'canvas-options': msg.canvasApproval }">
                <button
                  v-for="opt in promptOptions(msg)"
                  :key="opt"
                  class="prompt-option"
                  :class="{
                    chosen: msg.answered === opt,
                    'full-access-opt':
                      !msg.canvasApproval && opt === t('studio.chat.approvalAllowAlways')
                  }"
                  :disabled="msg.expired || (msg.answered !== null && msg.answered !== undefined)"
                  @click="answerPrompt(msg, opt)"
                >
                  {{ opt }}
                </button>
              </div>
              <!--
              自定义回答：模型给的选项就那几条，覆盖不到用户意图时不该被迫二选一。
              只在未答时出现；Enter 与按钮走**同一条**回传路径（含「未答才回传」的守卫）。
              `@keydown.stop` 是必须的：面板上还有全局键盘处理（斜杠菜单、快捷键），
              回车与方向键在输入框里不该被它们截走。
            -->
              <div
                v-if="
                  !msg.canvasApproval &&
                  !msg.sshApproval &&
                  !isRsiApproval(msg) &&
                  (msg.answered === null || msg.answered === undefined)
                "
                class="prompt-custom"
              >
                <input
                  v-model="msg.draft"
                  class="prompt-custom-input"
                  type="text"
                  :placeholder="t('studio.chat.promptCustomPlaceholder')"
                  :aria-label="t('studio.chat.promptCustomPlaceholder')"
                  @keydown.stop
                  @keydown.enter.prevent="submitPromptDraft(msg)"
                />
                <button
                  type="button"
                  class="prompt-custom-send"
                  :disabled="!(msg.draft ?? '').trim()"
                  @click="submitPromptDraft(msg)"
                >
                  {{ t('studio.chat.promptCustomSend') }}
                </button>
              </div>
              <div
                v-if="msg.answered !== null && msg.answered !== undefined"
                class="prompt-answered"
              >
                {{ t('studio.chat.promptAnswered', { answer: msg.answered }) }}
              </div>
              <div v-else-if="msg.expired" class="prompt-answered">
                {{ t('studio.chat.approvalExpired') }}
              </div>
            </div>
            <!-- 审批卡：dsh 请求越过沙箱边界时出现，支持「允许一次 / 总是允许（此工程）/ 拒绝」，选择「总是允许」后同步切换下方模式为完全访问 -->
            <div v-else-if="msg.kind === 'approval'" class="msg-prompt approval">
              <div class="prompt-question">{{ t('studio.chat.approvalTitle') }}</div>
              <div class="prompt-hint">
                {{ t('studio.chat.approvalTool', { tool: msg.toolName }) }}
              </div>
              <div v-if="msg.reason" class="prompt-hint approval-reason">{{ msg.reason }}</div>
              <div class="prompt-options">
                <button
                  type="button"
                  class="prompt-option"
                  :class="{ chosen: msg.decision === 'allow-once' }"
                  :disabled="msg.expired || (msg.decision !== null && msg.decision !== undefined)"
                  @click="answerApprovalRequest(msg, 'allow-once')"
                >
                  {{ t('studio.chat.approvalAllowOnce') }}
                </button>
                <button
                  type="button"
                  class="prompt-option full-access-opt"
                  :class="{
                    chosen: msg.decision === 'allow-always' || msg.decision === 'allow-full-access'
                  }"
                  :disabled="msg.expired || (msg.decision !== null && msg.decision !== undefined)"
                  @click="enableFullAccessForApproval(msg)"
                >
                  {{ t('studio.chat.approvalAllowAlways') }}
                </button>
                <button
                  type="button"
                  class="prompt-option"
                  :class="{ chosen: msg.decision === 'reject' }"
                  :disabled="msg.expired || (msg.decision !== null && msg.decision !== undefined)"
                  @click="answerApprovalRequest(msg, 'reject')"
                >
                  {{ t('studio.chat.approvalReject') }}
                </button>
              </div>
              <div v-if="msg.decision === 'allow-once'" class="prompt-answered">
                {{ t('studio.chat.approvalAllowedOnce') }}
              </div>
              <div
                v-else-if="msg.decision === 'allow-always' || msg.decision === 'allow-full-access'"
                class="prompt-answered"
              >
                {{ t('studio.chat.approvalAllowedAlways') }}
              </div>
              <div v-else-if="msg.decision === 'reject'" class="prompt-answered">
                {{ t('studio.chat.approvalRejected') }}
              </div>
              <div v-else-if="msg.expired" class="prompt-answered">
                {{ t('studio.chat.approvalExpired') }}
              </div>
              <div class="prompt-hint">{{ t('studio.chat.approvalOnceHint') }}</div>
            </div>
            <!-- 受限模式受阻提示卡：当沙箱直接拦截或提权通道不可用时询问用户是否开启完全访问，并联动下方沙箱按钮 -->
            <div
              v-else-if="msg.kind === 'sandbox-blocked'"
              class="msg-prompt approval sandbox-blocked-card"
            >
              <div class="prompt-question">{{ t('studio.chat.sandboxBlockedTitle') }}</div>
              <div v-if="msg.toolName" class="prompt-hint">
                {{ t('studio.chat.approvalTool', { tool: msg.toolName }) }}
              </div>
              <div v-if="msg.reason" class="prompt-hint approval-reason">{{ msg.reason }}</div>
              <div class="prompt-hint">{{ t('studio.chat.sandboxBlockedHint') }}</div>
              <div class="prompt-options">
                <button
                  type="button"
                  class="prompt-option full-access-opt"
                  :class="{ chosen: msg.decision === 'enabled-full-access' }"
                  :disabled="msg.decision !== null && msg.decision !== undefined"
                  @click="decideSandboxBlockedPrompt(msg, true, false)"
                >
                  {{ t('studio.chat.sandboxBlockedEnable') }}
                </button>
                <button
                  v-if="!running && (msg.decision === null || msg.decision === undefined)"
                  type="button"
                  class="prompt-option full-access-opt"
                  @click="decideSandboxBlockedPrompt(msg, true, true)"
                >
                  {{ t('studio.chat.sandboxBlockedEnableAndRetry') }}
                </button>
                <button
                  type="button"
                  class="prompt-option"
                  :class="{ chosen: msg.decision === 'keep-restricted' }"
                  :disabled="msg.decision !== null && msg.decision !== undefined"
                  @click="decideSandboxBlockedPrompt(msg, false, false)"
                >
                  {{ t('studio.chat.sandboxBlockedKeep') }}
                </button>
              </div>
              <div v-if="msg.decision === 'enabled-full-access'" class="prompt-answered">
                {{ t('studio.chat.sandboxBlockedEnabledDone') }}
              </div>
              <div v-else-if="msg.decision === 'keep-restricted'" class="prompt-answered">
                {{ t('studio.chat.sandboxBlockedKeptDone') }}
              </div>
            </div>
            <ChatAssetPreview
              v-else-if="msg.kind === 'tool' && msg.relativePath && !hasAssetCard(msg.key)"
              :relative-path="msg.relativePath"
              @preview="previewAsset"
            />
            <ChatWorkflowCard
              v-if="activeWorkflow && rowIndex === workflowRow"
              :workflow="activeWorkflow"
              :busy="running || preparingWorkflows.has(activeId) || !!previewPane?.workflowDirty"
              @open="showWorkflow"
              @favorites="agentHub = 'favorites'"
              @control="controlWorkflow"
            />
          </template>
        </div>

        <button
          v-show="showScrollToBottom"
          type="button"
          class="chat-scroll-bottom"
          :title="t('studio.chat.scrollToBottom')"
          @click="scrollToBottomSmooth"
        >
          <svg
            class="chat-scroll-bottom-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </div>

      <div class="chat-input">
        <div
          class="chat-input-resize"
          role="separator"
          :aria-orientation="'horizontal'"
          :aria-valuemin="COMPOSER_HEIGHT_MIN"
          :aria-valuemax="COMPOSER_HEIGHT_MAX"
          :aria-valuenow="composerHeight"
          :aria-label="t('studio.chat.resizeComposer')"
          :title="t('studio.chat.resizeComposer')"
          @pointerdown="onComposerResizePointerDown"
          @pointermove="onComposerResizePointerMove"
          @pointerup="onComposerResizePointerUp"
          @pointercancel="onComposerResizePointerUp"
        />
        <!-- 发送队列：置于工具栏之上，执行中排队的消息在此列出，可立即发送（中断当前轮）或移除 -->
        <div v-if="sendQueue.length" class="send-queue">
          <div class="send-queue-head">
            <span class="send-queue-title">{{ t('studio.chat.queueTitle') }}</span>
            <span class="send-queue-count">{{ sendQueue.length }}</span>
            <span class="send-queue-hint">{{ t('studio.chat.queueHint') }}</span>
          </div>
          <ul class="send-queue-list">
            <li
              v-for="item in sendQueue"
              :key="item.id"
              class="send-queue-item"
              :class="{ forcing: item.forcing }"
            >
              <span class="send-queue-text" :title="item.text">{{ queuePreview(item.text) }}</span>
              <span v-if="item.steering" class="send-queue-forcing">
                {{ t('studio.chat.queueSteering') }}
              </span>
              <span v-else-if="item.forcing" class="send-queue-forcing">
                {{ t('studio.chat.queueForcing') }}
              </span>
              <span class="send-queue-actions">
                <!-- Stage 1：盘中实时转向（不中断当前轮次，直接注入） -->
                <button
                  v-if="running && !item.agentTarget"
                  type="button"
                  class="queue-btn steer"
                  :disabled="item.forcing || item.steering"
                  :title="t('studio.chat.queueSteerNowTitle')"
                  @click.stop="onSteerQueued(item.id)"
                >
                  ⚡
                </button>
                <!-- 立即发送：中断当前轮，马上发这条。向上箭头与输入框的发送按钮同一隐喻 -->
                <button
                  type="button"
                  class="queue-btn"
                  :disabled="item.forcing || item.steering"
                  :title="t('studio.chat.queueSendNowTitle')"
                  @click.stop="forceQueuedSend(item.id)"
                >
                  <svg
                    viewBox="0 0 16 16"
                    width="13"
                    height="13"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M8 13 V3.5" />
                    <path d="M4 7.5 L8 3.5 L12 7.5" />
                  </svg>
                </button>
                <button
                  type="button"
                  class="queue-btn danger"
                  :disabled="item.steering"
                  :title="t('studio.chat.queueRemoveTitle')"
                  @click.stop="removeQueued(item.id)"
                >
                  <svg
                    viewBox="0 0 16 16"
                    width="13"
                    height="13"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    aria-hidden="true"
                  >
                    <path d="M4.5 4.5 L11.5 11.5" />
                    <path d="M11.5 4.5 L4.5 11.5" />
                  </svg>
                </button>
              </span>
            </li>
          </ul>
        </div>
        <div class="chat-toolbar">
          <div
            v-if="skillsOpen"
            ref="skillsDropdownRef"
            class="skills-menu workflows-menu"
            role="region"
            :aria-label="t('studio.chat.skills')"
            tabindex="-1"
          >
            <div class="skills-menu-head">
              <span>{{ t('studio.chat.skillsTitle') }}</span>
              <span v-if="unifiedSkillsCount > 0" class="skills-menu-meta">
                {{
                  t('studio.chat.skillsMeta', {
                    loaded: loadedSkillCount,
                    total: unifiedSkillsCount
                  })
                }}
              </span>
            </div>
            <p v-if="workflowsLoading && unifiedSkillsCount === 0" class="skills-empty">
              {{ t('studio.chat.workflowsLoading') }}
            </p>
            <p v-else-if="unifiedSkillsCount === 0" class="skills-empty">
              {{ t('studio.chat.skillsEmpty') }}
            </p>
            <template v-else>
              <ul v-if="installedWorkflows.length" class="workflow-cards">
                <li
                  v-for="workflow in installedWorkflows"
                  :key="workflow.id"
                  class="workflow-card"
                  :class="{ broken: workflow.broken, loaded: workflowLoadedHits(workflow) > 0 }"
                  :title="workflow.broken ? t('studio.chat.workflowBroken') : workflow.summary"
                  @click="insertWorkflowReference(workflow)"
                >
                  <span class="workflow-card-main">
                    <span class="workflow-card-title">
                      {{ workflow.title }}
                      <code>{{ workflow.id }}</code>
                      <span v-if="workflowLoadedHits(workflow) > 0" class="skill-hit-count">
                        ×{{ workflowLoadedHits(workflow) }}
                      </span>
                    </span>
                    <span class="workflow-card-summary">
                      {{
                        workflow.broken
                          ? t('studio.chat.workflowBroken')
                          : workflow.summary || t('studio.chat.workflowNoSummary')
                      }}
                    </span>
                    <span class="workflow-card-meta">
                      {{
                        t('studio.chat.workflowNodes', {
                          nodes: workflow.nodeCount,
                          edges: workflow.edgeCount
                        })
                      }}
                      · v{{ workflow.version }}
                    </span>
                  </span>
                  <span class="workflow-card-insert">{{
                    t('studio.chat.workflowInsertAction')
                  }}</span>
                </li>
              </ul>
              <ul v-if="standaloneSessionSkills.length" class="skills-list">
                <li
                  v-for="skill in standaloneSessionSkills"
                  :key="skill.name"
                  class="skill-item"
                  :class="{
                    loaded: (loadedSkills[skill.name] ?? 0) > 0,
                    invocable: skill.userInvocable !== false
                  }"
                  @click="insertSkillSlashCommand(skill)"
                >
                  <span class="skill-check">
                    {{ (loadedSkills[skill.name] ?? 0) > 0 ? '✓' : '' }}
                  </span>
                  <span class="skill-item-main">
                    <span class="skill-item-name">
                      {{ skill.titleZh || skill.name }}
                      <code v-if="skill.userInvocable !== false"
                        >/{{ skill.name
                        }}{{ skill.argumentHint ? ` ${skill.argumentHint}` : '' }}</code
                      >
                      <code v-else>{{ skill.name }}</code>
                      <code v-if="skill.context === 'fork'">fork</code>
                      <code v-if="skill.model">{{ skill.model }}</code>
                    </span>
                    <span class="skill-item-desc">{{ skill.description }}</span>
                  </span>
                  <span v-if="(loadedSkills[skill.name] ?? 0) > 0" class="skill-hit-count">
                    ×{{ loadedSkills[skill.name] }}
                  </span>
                </li>
              </ul>
            </template>
          </div>
          <!-- 三模式选择：下拉式（Craft/Ask/Plan），触发按钮显示当前模式图标+名称+箭头 -->
          <div
            ref="modeDropdownRef"
            class="mode-dropdown"
            :class="{ open: modeOpen }"
            :title="t('studio.chat.modeTitle')"
          >
            <button
              type="button"
              class="mode-trigger"
              :disabled="running"
              @click.stop="modeOpen = !modeOpen"
            >
              <span class="mode-icon-box" :class="`mode-icon-${mode}`">
                <svg
                  v-if="mode === 'craft'"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
                  <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
                  <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
                  <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
                  <path
                    d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"
                  />
                </svg>
                <svg
                  v-else-if="mode === 'ask'"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z" />
                </svg>
                <svg
                  v-else
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <rect width="8" height="4" x="8" y="2" rx="1" ry="1" />
                  <path
                    d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"
                  />
                  <path d="m9 14 2 2 4-4" />
                </svg>
              </span>
              <span class="mode-trigger-label">{{ currentModeLabel }}</span>
              <svg
                class="mode-chevron"
                :class="{ rotated: modeOpen }"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            <ul v-show="modeOpen" class="mode-menu">
              <li v-for="m in modeOptions" :key="m.value">
                <button
                  type="button"
                  class="mode-item"
                  :class="{ active: mode === m.value }"
                  @click.stop="selectMode(m.value)"
                >
                  <span class="mode-icon-box" :class="`mode-icon-${m.value}`">
                    <svg
                      v-if="m.value === 'craft'"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
                      <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
                      <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
                      <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
                      <path
                        d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"
                      />
                    </svg>
                    <svg
                      v-else-if="m.value === 'ask'"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z" />
                    </svg>
                    <svg
                      v-else
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <rect width="8" height="4" x="8" y="2" rx="1" ry="1" />
                      <path
                        d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"
                      />
                      <path d="m9 14 2 2 4-4" />
                    </svg>
                  </span>
                  <span class="mode-item-label">{{ m.label }}</span>
                  <svg
                    v-if="mode === m.value"
                    class="mode-check"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </button>
              </li>
            </ul>
          </div>
          <span v-if="isRemoteFolder" class="ssh-access" :title="sshHelp"
            >SSH · {{ remoteAccess(agentWorkspace) }}</span
          >
          <button
            v-else-if="mode !== 'ask'"
            type="button"
            class="sandbox-mode-btn"
            :class="{ unrestricted: !sandboxRestricted, 'just-switched': sandboxJustSwitched }"
            :title="
              sandboxRestricted
                ? t('studio.chat.sandboxRestrictedHint')
                : t('studio.chat.sandboxUnrestrictedHint')
            "
            @click="toggleSandboxRestricted"
          >
            <span class="sandbox-mode-icon" aria-hidden="true">
              <svg
                v-if="sandboxRestricted"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
                <path d="m9 12 2 2 4-4" />
              </svg>
              <svg
                v-else
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 9.9-1" />
              </svg>
            </span>
            <span class="sandbox-mode-label">
              {{
                sandboxRestricted
                  ? t('studio.chat.sandboxRestrictedLabel')
                  : t('studio.chat.sandboxUnrestrictedLabel')
              }}
            </span>
          </button>
          <span class="toolbar-spacer" />
          <div class="toolbar-end">
            <!-- 会话定时提醒：当 dsh schedule 插件创建了会话内提醒时展示，支持查看与取消 -->
            <div
              v-if="sessionSchedules.length > 0"
              ref="scheduleDropdownRef"
              class="schedule-dropdown"
            >
              <button
                type="button"
                class="tool-btn schedule-trigger"
                :class="{ active: activeSchedules.length > 0 }"
                :title="t('studio.chat.scheduleTitle')"
                @click.stop="scheduleMenuOpen = !scheduleMenuOpen"
              >
                <span aria-hidden="true">⏰</span>
                <span class="schedule-badge">{{ activeSchedules.length }}</span>
              </button>
              <div v-show="scheduleMenuOpen" class="schedule-menu">
                <div class="schedule-menu-head">{{ t('studio.chat.scheduleTitle') }}</div>
                <p v-if="!sessionSchedules.length" class="schedule-empty">
                  {{ t('studio.chat.scheduleEmpty') }}
                </p>
                <ul v-else class="schedule-list">
                  <li
                    v-for="sch in sessionSchedules"
                    :key="sch.id"
                    class="schedule-item"
                    :class="sch.status"
                  >
                    <div class="schedule-item-main">
                      <span class="schedule-item-summary">{{ sch.summary }}</span>
                      <span class="schedule-item-meta">
                        {{ sch.timing }}
                        <template v-if="sch.nextRunAt">
                          · {{ new Date(sch.nextRunAt).toLocaleTimeString() }}
                        </template>
                      </span>
                    </div>
                    <button
                      v-if="sch.status === 'active'"
                      type="button"
                      class="schedule-cancel-btn"
                      @click.stop="onCancelSchedule(sch.id)"
                    >
                      {{ t('studio.chat.scheduleCancel') }}
                    </button>
                  </li>
                </ul>
              </div>
            </div>
            <button
              class="tool-btn local-agents"
              type="button"
              :title="agentLabels.open"
              :aria-label="agentLabels.open"
              @click.stop="openAgentHub()"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                aria-hidden="true"
              >
                <path
                  d="M3 15a8 8 0 1 1 14 0M10 12l4-5M4 10h2M14 10h2M10 4v2"
                  stroke-linecap="round"
                />
                <circle cx="10" cy="12" r="1.5" />
              </svg>
              <span>{{ agentLabels.title }}</span>
            </button>
            <div
              v-if="contextUsageText"
              class="context-usage"
              :class="{ warn: usageRatio >= 0.85, unknown: !currentContext?.total }"
              :title="contextUsageText"
              role="img"
              :aria-label="contextUsageText"
            >
              <div class="ctx-ring" :style="{ '--ctx-pct': ringPct }" aria-hidden="true" />
            </div>
          </div>
        </div>
        <div v-if="agentNotice" class="canvas-recipient" role="status" :title="agentNotice">
          {{ agentNotice }}
        </div>
        <div v-if="referenced.length" class="mention-chips">
          <span v-for="item in referenced" :key="item.path" class="mention-chip" :title="item.path">
            <img v-if="item.thumbUrl" class="chip-thumb" :src="item.thumbUrl" alt="" />
            <span v-else-if="item.type === 'video'" class="chip-icon">🎬</span>
            <span v-else-if="item.type === 'voice'" class="chip-icon">🎵</span>
            <span v-else-if="item.type === 'model' || item.type === 'model3d'" class="chip-icon"
              >🧊</span
            >
            <span v-else class="chip-icon">📄</span>
            <span class="chip-name">{{ item.name }}</span>
            <button
              class="chip-remove"
              :title="t('studio.chat.removeMention')"
              @click="removeMention(item.path)"
            >
              ×
            </button>
          </span>
        </div>
        <div class="composer">
          <div
            v-show="slashOpen"
            class="slash-menu"
            role="listbox"
            :aria-label="t('studio.chat.slashMenu')"
          >
            <div class="slash-menu-title">{{ t('studio.chat.slashMenu') }}</div>
            <button
              v-for="(cmd, i) in slashItems"
              :key="cmd.id"
              type="button"
              class="slash-item"
              role="option"
              :class="{ active: i === slashIndex }"
              :aria-selected="i === slashIndex"
              @mousedown.prevent="applySlashCommand(cmd)"
              @mouseenter="slashIndex = i"
            >
              <span class="slash-name">
                {{ cmd.name }}
                <code v-if="'argumentHint' in cmd && cmd.argumentHint" class="slash-hint">{{
                  cmd.argumentHint
                }}</code>
                <code v-if="'skillContext' in cmd && cmd.skillContext === 'fork'" class="slash-hint"
                  >fork</code
                >
              </span>
              <span class="slash-desc">{{
                'descKey' in cmd ? t(`studio.chat.${cmd.descKey}`) : cmd.descText
              }}</span>
            </button>
            <div v-if="!slashItems.length" class="slash-empty">
              {{ t('studio.chat.slashEmpty') }}
            </div>
          </div>
          <div v-if="assetDragOver" class="composer-drop-hint" aria-hidden="true">
            {{ t('studio.chat.dropMediaHint') }}
          </div>
          <div
            :key="composer.key"
            ref="inputRef"
            v-composer-draft="composer"
            class="composer-editor"
            :class="{ composing }"
            :style="{ height: `${composerHeight}px` }"
            contenteditable="true"
            role="textbox"
            :aria-label="t('studio.chat.placeholder')"
            :aria-description="suggestionHint"
            :title="suggestionHint"
            :data-placeholder="
              composerSuggestion
                ? undefined
                : isRemoteFolder
                  ? sshText.remotePlaceholder
                  : t(
                      mode === 'craft'
                        ? 'studio.chat.craftPlaceholder'
                        : 'studio.chat.composerPlaceholder'
                    )
            "
            @input="onComposerInput"
            @paste="onComposerPaste"
            @compositionstart="composing = true"
            @compositionend="onCompositionEnd"
            @keydown.enter.exact.prevent="onComposerEnter"
            @keydown.escape.prevent="onComposerEscape"
            @keydown.arrow-down.exact="onComposerArrowKey($event, 1)"
            @keydown.arrow-up.exact="onComposerArrowKey($event, -1)"
            @keydown.tab.exact="onComposerTabKey"
          />
          <div v-if="composerSuggestion" class="composer-suggestion" aria-hidden="true">
            <span>{{ composerSuggestion }}</span>
            <kbd>Tab</kbd>
          </div>
        </div>
        <!--
        会话管理与「模型」同一行。触发器是「历史」按钮而不是当前会话标题 ——
        标题已移到面板最上方的状态栏（那里才是「我在看哪段对话」该出现的位置），
        按钮因此可以做得紧凑，把宽度让给模型名。
      -->
        <div class="chat-actions">
          <div
            ref="sessionDropdownRef"
            class="session-dropdown"
            :class="{ open: sessionOpen }"
            :title="t('studio.chat.sessionSelect')"
          >
            <button
              type="button"
              class="tool-btn"
              :title="t('studio.chat.sessionSelect')"
              :aria-label="t('studio.chat.sessionSelect')"
              :disabled="!sessions.length"
              @click.stop="sessionOpen = !sessionOpen"
            >
              <span class="session-trigger-label">
                {{ t('studio.chat.sessionSelect') }}
              </span>
              <span
                v-if="backgroundRunningCount > 0"
                class="session-trigger-running-badge"
                :title="t('studio.chat.parallelRunningBadge', { count: runningSessionCount })"
              >
                {{ backgroundRunningCount }}
              </span>
              <svg
                class="session-chevron"
                :class="{ rotated: sessionOpen }"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            <ul v-show="sessionOpen" class="session-menu">
              <li v-for="s in sessions" :key="s.id" class="session-list-item">
                <button
                  type="button"
                  class="session-item"
                  :class="{ active: s.id === activeId }"
                  @click.stop="selectSession(s.id)"
                >
                  <span class="session-item-label">{{ s.title || t('studio.chat.newChat') }}</span>
                  <span
                    v-if="isSessionBusy(s.id)"
                    class="session-live-spinner"
                    :title="t('studio.chat.sessionRunningHint')"
                    aria-hidden="true"
                  >
                    <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
                      <circle class="quad-dot quad-dot-1" cx="5.2" cy="5.2" r="1.5" />
                      <circle class="quad-dot quad-dot-2" cx="10.8" cy="5.2" r="1.5" />
                      <circle class="quad-dot quad-dot-3" cx="10.8" cy="10.8" r="1.5" />
                      <circle class="quad-dot quad-dot-4" cx="5.2" cy="10.8" r="1.5" />
                    </svg>
                  </span>
                  <span
                    v-else-if="isSessionWaitingInput(s)"
                    class="session-waiting-dot"
                    :title="t('studio.chat.sessionWaitingActionHint')"
                    aria-hidden="true"
                  />
                  <span
                    v-else-if="isSessionUnreadDone(s.id)"
                    class="session-done-dot"
                    :title="t('studio.chat.sessionUnreadDoneHint')"
                    aria-hidden="true"
                  />
                  <svg
                    v-else-if="s.id === activeId"
                    class="session-check"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </button>
                <!--
                删除做成每项后面的 ×，而不是工具栏上一个「删当前会话」按钮 ——
                后者只能删当前那条，要先切过去才能删，且分不清删的是哪一个。
                注意：按钮不能嵌套，所以这一项是 li 里的两个并排按钮。
              -->
                <button
                  type="button"
                  class="session-item-remove"
                  :title="t('studio.chat.deleteSession')"
                  :aria-label="t('studio.chat.deleteSession')"
                  :disabled="isSessionBusy(s.id)"
                  @click.stop="onDeleteSessionById(s.id)"
                >
                  ×
                </button>
              </li>
            </ul>
          </div>
          <button
            type="button"
            class="agent-trigger"
            :class="{ selected: !!activeWorkflow }"
            :title="
              t(activeWorkflow ? 'studio.chat.agentFlowView' : 'studio.chat.slashAgentWorkflowDesc')
            "
            :aria-label="t('studio.chat.agentFlow')"
            @click.stop="openOrCreateWorkflow"
          >
            <svg
              viewBox="0 0 20 20"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              aria-hidden="true"
            >
              <circle cx="5" cy="4" r="2.4" />
              <circle cx="15" cy="6" r="2.4" />
              <circle cx="5" cy="16" r="2.4" />
              <path d="M5 6.4v7.2M5 13c0-4 10 0 10-4.6" />
            </svg>
            <span>{{ t('studio.chat.agentFlow') }}</span>
          </button>
          <div ref="modelDropdownRef" class="model-select-wrap">
            <ChatModelPicker
              v-model:open="modelOpen"
              :options="modelOptions"
              :current="currentModel"
              :level="thinkingLevel"
              :execution="execution"
              :can-persist="mode === 'craft'"
              :disabled="running"
              @execution="setExecution"
              @library="rsiPage = 'library'"
              @refresh="loadModels"
              @select="selectModel"
              @effort="selectLevel"
            />
          </div>
          <button
            v-if="running"
            class="btn icon-btn abort"
            :title="t('studio.chat.stop')"
            @click="onAbort"
          >
            <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
              <rect x="4" y="4" width="8" height="8" rx="1.5" />
            </svg>
          </button>
          <button
            v-if="running && draft.trim() && !agentMention"
            type="button"
            class="btn steer-btn"
            :disabled="agentRuntime.steering"
            :title="t('studio.chat.steerNowTitle')"
            @click="onSteerNow"
          >
            {{ t('studio.chat.steerNow') }}
          </button>
          <button
            v-if="!running || draft.trim()"
            class="btn icon-btn send"
            :disabled="!draft.trim() || agentRuntime.steering"
            :title="t('studio.chat.send')"
            @click="onSend"
          >
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M8 12 V4" />
              <path d="M4.5 7.5 L8 4 L11.5 7.5" />
            </svg>
          </button>
        </div>
      </div>
    </div>

    <ChatColumnDivider
      v-if="previewOpen && !columns.preview.overlay"
      class="chat-preview-resizer"
      :column="columns.preview"
      :label="t('studio.chat.resizePreview')"
      right
      @resize="resizeColumn('preview', $event)"
      @commit="saveColumns"
      @reset="resetColumn('preview')"
    />
    <BotMessageCenter v-if="botMessagesOpen" @close="botMessagesOpen = false" />
    <LocalAgentHub
      v-if="agentHub === 'clients'"
      :messages="messages"
      :draft="draft"
      :workflow="handoffFlow"
      :workspace="getSessionWorkspace(activeId)"
      :models="modelOptions"
      :busy="running || !!previewPane?.workflowDirty"
      @detected="onAgentDetected"
      @close="agentHub = undefined"
      @apply="applyAgentDraft"
    />
    <WorkflowTemplates
      v-if="agentHub === 'templates' || agentHub === 'favorites'"
      :favorites-only="agentHub === 'favorites'"
      :workflow="activeWorkflow"
      :busy="running || !!previewPane?.workflowDirty"
      @close="agentHub = undefined"
      @apply="applyAgentDraft"
    />
    <ChatPreviewPane
      :key="previewScope"
      ref="previewPane"
      :visible="previewOpen"
      :width="columns.preview.width"
      :workspace="fileWorkspace"
      :workspace-name="workspaceLabel"
      :session-id="activeId"
      :workflow="activeWorkflow"
      :workflow-models="modelOptions"
      :workflow-skills="workflowSkills"
      :agent-models="agentModels"
      :workflow-busy="workflowBusy"
      @workflow-control="controlWorkflow"
      @workflow-handoff="openAgentHub"
      @workflow-templates="agentHub = 'templates'"
      @workflow-output="previewChatFile($event)"
      @workflow-edit="editWorkflow"
      :class="{ 'column-overlay': columns.preview.overlay }"
      @prompt="appendGameDraft"
      @game="openGameWorkspace"
      @develop="sendGameGoal"
      @open="openPreviewInWorkbench"
      @reveal="onOpenPresentFile($event.path, true)"
      @close="previewOpen = false"
    />

    <ChatAssetPicker
      :open="mentionOpen"
      :allow-canvas-agent="mode === 'craft' && !agentMention"
      :excluded-paths="referenced.map((r) => r.path)"
      @agent="onCanvasAgentMention"
      @confirm="onMentionConfirm"
      @cancel="mentionOpen = false"
    />

    <!-- 保存生成产物到资产库：选择目标文件夹与文件名（复用全局保存资产弹窗） -->
    <SaveAssetDialog
      ref="saveDialogRef"
      :open="saveDialogOpen"
      :default-name="saveDialogDefaultName"
      :default-folder-id="saveDialogDefaultFolderId"
      :title="t('studio.chat.saveToLibraryTitle')"
      :subtitle="t('studio.chat.saveToLibrarySubtitle')"
      @confirm="onSaveAssetConfirm"
      @cancel="closeSaveAssetDialog"
    />

    <!-- Projects 工程文件夹右键上下文菜单 -->
    <Teleport to="body">
      <div
        v-if="projectCtxMenu"
        ref="projectCtxMenuRef"
        class="chat-project-ctx-menu"
        role="menu"
        :style="{ left: `${projectCtxMenu.x}px`, top: `${projectCtxMenu.y}px` }"
        @click.stop
        @contextmenu.prevent.stop
      >
        <div class="chat-project-ctx-head" :title="projectHint(projectCtxMenu.group.rootPath)">
          <span class="chat-project-ctx-title">{{ projectCtxMenu.group.name }}</span>
        </div>
        <div class="chat-project-ctx-divider" />

        <button
          type="button"
          class="chat-project-ctx-item"
          role="menuitem"
          @click="onNewSessionInProject(projectCtxMenu.group.scope)"
        >
          <span class="chat-project-ctx-icon" aria-hidden="true">+</span>
          <span class="chat-project-ctx-label">{{ t('studio.chat.newProjectConversation') }}</span>
        </button>

        <button
          type="button"
          class="chat-project-ctx-item"
          role="menuitem"
          @click="
            onAnalyzeChatProject(
              projectCtxMenu.group.scope,
              projectCtxMenu.group.name,
              projectCtxMenu.group.rootPath
            )
          "
        >
          <span class="chat-project-ctx-icon" aria-hidden="true">
            <svg
              viewBox="0 0 16 16"
              width="13"
              height="13"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <circle cx="7" cy="7" r="4" />
              <path d="M10.2 10.2 13.5 13.5" />
            </svg>
          </span>
          <span class="chat-project-ctx-label">{{ t('studio.chat.analyzeProjectAction') }}</span>
        </button>

        <div class="chat-project-ctx-divider" />

        <button
          v-if="!isSshWorkspace(projectCtxMenu.group.rootPath)"
          type="button"
          class="chat-project-ctx-item"
          role="menuitem"
          @click="onOpenChatProjectInFolder(projectCtxMenu.group.rootPath)"
        >
          <span class="chat-project-ctx-icon" aria-hidden="true">
            <svg
              viewBox="0 0 16 16"
              width="13"
              height="13"
              fill="none"
              stroke="currentColor"
              stroke-width="1.45"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M2 11.8V4.2A1.2 1.2 0 0 1 3.2 3h3l1.4 1.6h4.6A1.2 1.2 0 0 1 13.4 5.8v1.7" />
              <path
                d="M2.1 12.1 3.5 8.3a1 1 0 0 1 .94-.65h9.2a.8.8 0 0 1 .76 1.05l-1.25 3.6a1.1 1.1 0 0 1-1.04.7H3.1a1 1 0 0 1-1-.9Z"
              />
            </svg>
          </span>
          <span class="chat-project-ctx-label">{{ t('studio.chat.openProjectInFolder') }}</span>
        </button>

        <button
          type="button"
          class="chat-project-ctx-item"
          role="menuitem"
          @click="startRenameChatProject(projectCtxMenu.group, false)"
        >
          <span class="chat-project-ctx-icon" aria-hidden="true">
            <svg
              viewBox="0 0 16 16"
              width="13"
              height="13"
              fill="none"
              stroke="currentColor"
              stroke-width="1.45"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M11.2 2.5a1.5 1.5 0 0 1 2.1 2.1L5.6 12.3l-3 .7.7-3 7.9-7.5Z" />
            </svg>
          </span>
          <span class="chat-project-ctx-label">{{ t('studio.chat.renameProject') }}</span>
          <span class="chat-project-ctx-shortcut">F2</span>
        </button>

        <div class="chat-project-ctx-divider" />

        <button
          type="button"
          class="chat-project-ctx-item"
          role="menuitem"
          @click="onCopyProjectName(projectCtxMenu.group.name)"
        >
          <span class="chat-project-ctx-icon" aria-hidden="true">
            <svg
              viewBox="0 0 16 16"
              width="13"
              height="13"
              fill="none"
              stroke="currentColor"
              stroke-width="1.45"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
              <path
                d="M3.5 10.5h-.5a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"
              />
            </svg>
          </span>
          <span class="chat-project-ctx-label">{{ t('studio.chat.copyProjectName') }}</span>
        </button>

        <button
          type="button"
          class="chat-project-ctx-item"
          role="menuitem"
          @click="onCopyProjectPath(projectCtxMenu.group.rootPath)"
        >
          <span class="chat-project-ctx-icon" aria-hidden="true">
            <svg
              viewBox="0 0 16 16"
              width="13"
              height="13"
              fill="none"
              stroke="currentColor"
              stroke-width="1.45"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M6.5 9.5 9.5 6.5" />
              <path d="M8.8 11.2 7.3 12.7a2.4 2.4 0 0 1-3.4-3.4l1.5-1.5" />
              <path d="M7.2 4.8 8.7 3.3a2.4 2.4 0 0 1 3.4 3.4l-1.5 1.5" />
            </svg>
          </span>
          <span class="chat-project-ctx-label">{{ t('studio.chat.copyProjectPath') }}</span>
        </button>

        <div class="chat-project-ctx-divider" />

        <button
          type="button"
          class="chat-project-ctx-item"
          role="menuitem"
          @click="onFilterByChatProject(projectCtxMenu.group.name)"
        >
          <span class="chat-project-ctx-icon" aria-hidden="true">
            <svg
              viewBox="0 0 16 16"
              width="13"
              height="13"
              fill="none"
              stroke="currentColor"
              stroke-width="1.45"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M2 3.5h12L9.4 8.6v3.9l-2.8 1V8.6L2 3.5Z" />
            </svg>
          </span>
          <span class="chat-project-ctx-label">{{ t('studio.chat.filterThisProject') }}</span>
        </button>

        <button
          type="button"
          class="chat-project-ctx-item"
          role="menuitem"
          @click="onToggleProjectCollapsedFromMenu(projectCtxMenu.group.scope)"
        >
          <span class="chat-project-ctx-icon" aria-hidden="true">
            {{ projectCtxMenu.group.collapsed ? '▸' : '▾' }}
          </span>
          <span class="chat-project-ctx-label">
            {{
              projectCtxMenu.group.collapsed
                ? t('studio.chat.expandProjectSessions')
                : t('studio.chat.collapseProjectSessions')
            }}
          </span>
        </button>

        <template v-if="projectCtxMenu.group.scope !== currentProjectChatScope">
          <div class="chat-project-ctx-divider" />
          <button
            type="button"
            class="chat-project-ctx-item danger"
            role="menuitem"
            :disabled="running"
            @click="onRemoveChatProjectFolder(projectCtxMenu.group.scope)"
          >
            <span class="chat-project-ctx-icon" aria-hidden="true">×</span>
            <span class="chat-project-ctx-label">{{ t('studio.chat.removeProjectFolder') }}</span>
          </button>
        </template>
      </div>
    </Teleport>
  </div>
</template>

<style scoped src="../features/chat/chatLayout.css"></style>
<style scoped>
.chat-panel {
  position: relative;
  display: flex;
  flex-direction: row;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-panel);
  color: var(--text);
}

.chat-main {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

/* 当左侧栏展开时，历史会话已整合至左侧栏（Projects 下方的 Conversations），底部工具栏隐藏旧下拉 */
.chat-panel.sidebar-open .session-dropdown {
  display: none;
}

.chat-panel.asset-drag-over {
  box-shadow: inset 0 0 0 2px var(--accent);
}

.chat-panel.asset-drag-over .composer-editor {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 8%, var(--bg-input));
}

.chat-status {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-muted);
}

.chat-status .dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
  background: var(--success);
}

/*
  顶部会话标题：可收缩 + ellipsis，右侧一条细分隔线把它和「就绪度 / 活动」区分开。
  `max-width` 防止长标题把状态信息挤没。
*/
.chat-status .chat-session-title {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 45%;
  padding-right: 6px;
  border-right: 1px solid var(--border);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
  font-weight: 600;
}

.chat-status.warn .dot {
  background: var(--warning);
}

.chat-status .status-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 瞬时状态段：夹在「就绪度」与工作区之间，长文案截断而不是换行撑高状态栏 */
.chat-status .chat-activity {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-muted);
}

/* 等待类：与就绪度同色，靠左侧分隔点划开 */
.chat-status .chat-activity.waiting::before {
  content: '·';
  margin-right: 6px;
}

.chat-status .chat-activity.warn {
  flex-shrink: 0;
  max-width: 55%;
  color: var(--warning);
}

.chat-status .chat-activity.error {
  flex-shrink: 0;
  max-width: 55%;
  color: var(--danger);
}

.chat-status .chat-workspace {
  flex: none;
  margin-left: auto;
  max-width: 35%;
  padding: 0 6px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg-elevated);
  font-size: 11px;
  color: var(--text-muted);
}

/* Codex 风格左侧栏（New Conversation + Automations/Customizations + Projects + 下方 Conversations） */
.codex-projects-panel {
  width: 226px;
  min-width: 196px;
  max-width: calc(100% - 220px);
  height: 100%;
  min-height: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 8px;
  border-right: 1px solid var(--border);
  background: color-mix(in srgb, var(--bg-panel) 92%, var(--bg));
  user-select: none;
  flex: none;
}

.codex-new-conv-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 11px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-elevated);
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  transition:
    background 0.14s ease,
    border-color 0.14s ease;
}

.codex-new-conv-btn:hover:not(:disabled) {
  background: var(--bg-hover);
  border-color: color-mix(in srgb, var(--text) 22%, var(--border));
}

.codex-new-conv-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.codex-sidebar-nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-bottom: 6px;
}

.codex-nav-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition:
    color 0.12s ease,
    background 0.12s ease;
}

.codex-nav-item:hover,
.codex-nav-item.active {
  color: var(--text);
  background: var(--bg-hover);
}

.codex-nav-badge {
  margin-left: auto;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--bg-elevated);
  color: var(--text-muted);
  font-size: 10px;
  line-height: 16px;
}

.codex-sidebar-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-right: 2px;
}

.codex-projects-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 6px 2px;
}

.codex-projects-title {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-muted);
  letter-spacing: 0.01em;
}

.codex-projects-header-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.codex-header-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--text-muted);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  transition:
    color 0.12s ease,
    background 0.12s ease;
}

.codex-header-icon-btn:hover:not(:disabled),
.codex-header-icon-btn.active {
  color: var(--text);
  background: var(--bg-hover);
}

.codex-header-icon-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.codex-projects-filter-row {
  padding: 0 4px 2px;
}

.codex-projects-filter-input {
  width: 100%;
  box-sizing: border-box;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-input);
  color: var(--text);
  font: inherit;
  font-size: 12px;
  outline: none;
}

.codex-projects-filter-input:focus {
  border-color: var(--accent);
}

.codex-projects-empty {
  padding: 8px 6px;
  font-size: 12px;
  color: var(--text-muted);
}

.codex-projects-tree {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.codex-project-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.codex-project-folder-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 6px;
}

.codex-project-folder-row:hover,
.codex-project-group.is-ctx-open .codex-project-folder-row {
  background: var(--bg-hover);
}

.codex-project-folder-btn {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 2px 0;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}

.codex-project-folder-btn.is-renaming {
  cursor: text;
  color: var(--text);
}

.codex-project-rename-input {
  flex: 1;
  min-width: 0;
  width: 100%;
  box-sizing: border-box;
  padding: 1px 5px;
  border: 1px solid var(--accent);
  border-radius: 4px;
  background: var(--bg-input);
  color: var(--text);
  font: inherit;
  font-size: 12px;
  line-height: 1.3;
  outline: none;
}

.codex-project-group.is-active-project .codex-project-folder-btn,
.codex-project-group.is-expanded .codex-project-folder-btn,
.codex-project-folder-btn:hover {
  color: var(--text);
}

.codex-folder-icon {
  flex: none;
  color: currentColor;
}

.codex-project-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.codex-project-folder-actions {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  opacity: 0;
  transition: opacity 0.12s ease;
}

.codex-project-folder-row:hover .codex-project-folder-actions,
.codex-project-group.is-active-project .codex-project-folder-actions,
.codex-project-group.is-ctx-open .codex-project-folder-actions {
  opacity: 1;
}

.codex-folder-action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--text-muted);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.codex-folder-action-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.codex-folder-action-btn:hover:not(:disabled) {
  color: var(--text);
  background: var(--bg-hover);
}

.codex-folder-action-btn.danger:hover:not(:disabled) {
  color: var(--danger);
}

.ssh-add-menu {
  inset: auto;
  margin: 0;
}
.ssh-project-info {
  display: grid;
  min-width: 0;
  gap: 2px;
}
.ssh-tag,
.ssh-access {
  color: var(--text-muted);
  font-size: 11px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.ssh-project-row:not(:hover):not(:focus-within) .codex-project-folder-actions {
  width: 0;
  overflow: hidden;
}
.ssh-access {
  flex: none;
  color: var(--accent, #529eff);
}
.ssh-empty-path {
  color: var(--text);
  font-weight: 500;
  overflow-wrap: anywhere;
}
.ssh-question {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.ssh-empty-note {
  max-width: 440px;
  margin: 6px auto 0;
  line-height: 1.7;
}
.chat-status .chat-workspace.ssh-workspace {
  max-width: 45%;
  color: var(--accent, #529eff);
}
.chat-project-ctx-menu {
  position: fixed;
  z-index: 9600;
  min-width: 210px;
  max-width: 260px;
  padding: 5px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--bg-elevated);
  color: var(--text);
  box-shadow:
    0 12px 28px rgba(0, 0, 0, 0.36),
    0 2px 6px rgba(0, 0, 0, 0.2);
  user-select: none;
}

.chat-project-ctx-head {
  padding: 4px 8px 3px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-project-ctx-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
}

.chat-project-ctx-divider {
  height: 1px;
  margin: 4px 4px;
  background: var(--border);
}

.chat-project-ctx-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 12px;
  line-height: 1.3;
  text-align: left;
  cursor: pointer;
  transition:
    background 0.1s ease,
    color 0.1s ease;
}

.chat-project-ctx-item:hover:not(:disabled) {
  background: var(--bg-hover);
}

.chat-project-ctx-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.chat-project-ctx-item.danger {
  color: var(--danger);
}

.chat-project-ctx-item.danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--danger) 12%, var(--bg-hover));
}

.chat-project-ctx-icon {
  flex: none;
  width: 15px;
  height: 15px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 13px;
}

.chat-project-ctx-item:hover:not(:disabled) .chat-project-ctx-icon {
  color: currentColor;
}

.chat-project-ctx-item.danger .chat-project-ctx-icon {
  color: var(--danger);
}

.chat-project-ctx-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-project-ctx-shortcut {
  flex: none;
  font-size: 10.5px;
  color: var(--text-muted);
  font-family: var(--mono);
}

.codex-session-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.codex-conv-entry {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 5px 8px 5px 22px;
  border: 1px solid transparent;
  border-radius: 7px;
  transition:
    background 0.12s ease,
    border-color 0.12s ease;
}

.codex-conv-entry.flat {
  padding-left: 10px;
}

.codex-conv-entry:hover {
  background: var(--bg-hover);
}

.codex-conv-entry.active {
  background: var(--bg-elevated);
  border-color: var(--border);
}

.codex-session-btn {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  overflow: hidden;
  padding: 1px 0;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 12.5px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
}

.codex-session-btn:focus-visible {
  outline: 2px solid var(--accent-45);
  outline-offset: -2px;
}

.codex-conv-entry.active .codex-session-btn,
.codex-conv-entry:hover .codex-session-btn {
  color: var(--text);
}

.codex-session-title {
  flex: 1;
  min-width: 0;
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.codex-session-project-badge {
  display: inline-block;
  max-width: 100%;
  margin-top: 1px;
  font-size: 10.5px;
  line-height: 1.2;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 悬停时显示导出、置顶和删除操作 */
.codex-conv-hover-tools {
  display: none;
  align-items: center;
  gap: 2px;
  flex: none;
}

.codex-conv-entry:hover .codex-conv-hover-tools {
  display: inline-flex;
}

.codex-conv-entry:hover .codex-session-dots-btn,
.codex-conv-entry:hover .codex-session-unread-dot,
.codex-conv-entry:hover .codex-session-right-indicator,
.codex-conv-entry:hover .codex-session-age-label {
  display: none;
}

.codex-conv-tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.codex-conv-tool-btn:hover:not(:disabled),
.codex-conv-tool-btn.active {
  color: var(--text);
  background: var(--bg-hover);
}

.codex-conv-tool-btn.danger:hover:not(:disabled) {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}

.codex-session-dots-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.codex-session-unread-dot {
  flex: none;
  width: 7px;
  height: 7px;
  margin-right: 4px;
  border-radius: 50%;
  background: #3b82f6;
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.18);
}

.codex-session-age-label {
  flex: none;
  font-size: 11px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

/* 工程下方的 Conversations 会话列表区（重构自底部历史会话） */
.codex-conversations-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}

.codex-conversations-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 6px;
}

.codex-conversations-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.codex-conversations-toggle:hover {
  color: var(--text);
}

.codex-conversations-chevron {
  transition: transform 0.16s ease;
}

.codex-conversations-chevron.open {
  transform: rotate(90deg);
}

/* Codex 风格 Automations 定时任务面板（参考用户截图还原） */
.codex-automations-view {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px 24px 28px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  background: var(--bg-panel);
}

.codex-automations-view ~ * {
  display: none !important;
}

.codex-auto-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.codex-auto-title-input {
  flex: 1;
  min-width: 0;
  padding: 2px 0;
  border: none;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 22px;
  font-weight: 500;
  outline: none;
}

.codex-auto-title-input::placeholder {
  color: var(--text-muted);
}

.codex-auto-header-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.codex-auto-btn {
  height: 32px;
  padding: 0 14px;
  border-radius: 999px;
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background 0.14s ease,
    border-color 0.14s ease,
    opacity 0.14s ease;
}

.codex-auto-btn.cancel {
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--text);
}

.codex-auto-btn.cancel:hover {
  background: var(--bg-hover);
}

.codex-auto-btn.create {
  border: 1px solid rgba(59, 130, 246, 0.45);
  background: #2563eb;
  color: #fff;
}

.codex-auto-btn.create:hover:not(:disabled) {
  background: #3b82f6;
}

.codex-auto-btn.create:disabled {
  opacity: 0.45;
  cursor: default;
}

.codex-auto-env-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.codex-auto-env-label {
  font-size: 13px;
  color: var(--text-muted);
}

.codex-auto-subtitle {
  margin: -6px 0 4px;
  font-size: 12px;
  color: var(--text-muted);
}

.codex-auto-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 6px;
}

.codex-auto-section-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-muted);
}

.codex-auto-card {
  padding: 14px 16px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg-elevated);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.codex-auto-card.instructions {
  padding: 12px 14px;
}

.codex-auto-trigger-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text);
}

.codex-auto-schedule-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.codex-auto-select {
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--bg-input);
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  outline: none;
  cursor: pointer;
}

.codex-auto-select:hover,
.codex-auto-select:focus {
  border-color: color-mix(in srgb, var(--text) 24%, var(--border));
}

.codex-auto-time-combo {
  position: relative;
  display: inline-flex;
  align-items: center;
  height: 30px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--bg-input);
  transition: border-color 0.14s ease;
}

.codex-auto-time-combo:hover,
.codex-auto-time-combo:focus-within {
  border-color: color-mix(in srgb, var(--text) 24%, var(--border));
}

.codex-auto-time-input {
  width: 78px;
  height: 100%;
  padding: 0 4px 0 10px;
  border: none;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  outline: none;
}

.codex-auto-time-input::placeholder {
  color: var(--text-muted);
  font-weight: 400;
}

.codex-auto-time-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 100%;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.codex-auto-time-toggle:hover {
  color: var(--text);
}

.codex-auto-time-dropdown {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 60;
  min-width: 100%;
  max-height: 224px;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-elevated);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.36);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.codex-auto-time-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 5px 10px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
  text-align: left;
  cursor: pointer;
}

.codex-auto-time-option:hover {
  background: color-mix(in srgb, var(--text) 8%, transparent);
}

.codex-auto-time-option.active {
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  color: var(--accent);
  font-weight: 600;
}

.codex-auto-at-text,
.codex-auto-tz-label {
  font-size: 12.5px;
  color: var(--text-muted);
}

.codex-auto-textarea {
  width: 100%;
  min-height: 96px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  line-height: 1.5;
  resize: vertical;
  outline: none;
}

.codex-auto-textarea::placeholder {
  color: var(--text-muted);
}

.codex-auto-saved-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.codex-auto-saved-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-elevated);
}

.codex-auto-saved-item.paused {
  opacity: 0.6;
}

.codex-auto-saved-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.codex-auto-saved-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.codex-auto-saved-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}

.codex-auto-saved-schedule {
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(59, 130, 246, 0.15);
  color: #93c5fd;
  font-size: 11px;
}

.codex-auto-saved-prompt {
  margin: 0;
  font-size: 12px;
  color: var(--text-muted);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.codex-auto-saved-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.codex-auto-item-btn {
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-input);
  color: var(--text);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}

.codex-auto-item-btn.primary {
  border-color: rgba(59, 130, 246, 0.4);
  background: rgba(59, 130, 246, 0.16);
}

.codex-auto-item-btn.danger:hover {
  color: var(--danger);
  border-color: rgba(255, 92, 92, 0.4);
}

.chat-messages-wrap {
  flex: 1;
  min-height: 0;
  position: relative;
}

.chat-messages.follow-run {
  /* Reflow must not anchor the first visible message while following the running task. */
  overflow-anchor: none;
}

.chat-messages {
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.chat-scroll-bottom {
  position: absolute;
  right: 14px;
  bottom: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 50%;
  background: var(--bg-elevated);
  color: var(--text-muted);
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
  transition:
    color 0.15s,
    border-color 0.15s,
    background 0.15s;
}

.chat-scroll-bottom:hover {
  color: var(--text);
  border-color: var(--accent);
}

.chat-scroll-bottom-icon {
  width: 14px;
  height: 14px;
}

.chat-empty {
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  margin: auto 0;
  text-align: center;
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-muted);
}

.chat-empty-title {
  font-size: 13px;
}

/* 环境未就绪时的具体原因（Node / dsh 运行体 / MCP / 模型），避免只看到顶部一行被截断的提示 */
.chat-empty-hint {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
  text-align: left;
  color: var(--warning);
  word-break: break-word;
}

.msg-row {
  display: flex;
}

.msg-row.user {
  /* 纵向排列：操作条在上，气泡在下；两者都靠右对齐 */
  flex-direction: column;
  align-items: flex-end;
  justify-content: flex-end;
}

.bubble {
  position: relative;
  max-width: 88%;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  border: 1px solid var(--border);
  /* 覆盖全局 body { user-select: none }，支持拖选复制消息文字 */
  user-select: text;
  -webkit-user-select: text;
  cursor: text;
}

.bubble.user {
  background: var(--accent-18);
}

.bubble-text {
  word-break: break-word;
}

/* 助手的 Markdown 正文与任务卡片等宽，窄栏也给嵌套列表留足空间。 */
.bubble.assistant {
  background: var(--bg-elevated);
  width: 100%;
  max-width: 100%;
  min-width: 0;
}

.msg-row.progress .bubble,
.msg-row.stream .bubble {
  background: transparent;
  border: 0;
  padding: 3px 2px;
  line-height: 1.7;
}

/* 独立资产预览卡：生成完成（图片/视频/音频/3D）追加到对话末尾 */
.msg-row.asset {
  justify-content: flex-start;
}

.asset-card {
  width: 100%;
  min-width: 0;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-panel);
  overflow: hidden;
}

/* 可玩 HTML 产物卡：标题一行 + 唯一的「试玩」按钮 */
.game-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.game-card-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.game-card-icon {
  flex-shrink: 0;
  font-size: 13px;
  line-height: 1;
}

.game-card-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  color: var(--text);
}

.play-btn {
  align-self: flex-start;
  padding: 4px 12px;
  border: 1px solid var(--accent, #4c8bf5);
  border-radius: 6px;
  background: transparent;
  color: var(--accent, #4c8bf5);
  font-size: 12px;
  cursor: pointer;
}

.play-btn:hover {
  background: color-mix(in srgb, var(--accent, #4c8bf5) 16%, transparent);
}

.asset-card-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 6px;
}

/* 已入库资产（Assets/ 下路径）的标记：替代无意义的「保存到资产库」按钮 */
.library-tag {
  font-size: 11px;
  color: var(--text-muted);
}

/* 同批次产物清单：默认收起，靠「含 N 个产物」角标展开，避免对话流里连排几乎相同的图 */
.asset-card-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
}

.asset-card-group li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 6px;
  border: 1px dashed var(--border);
  border-radius: 4px;
  background: var(--bg-elevated);
}

.asset-group-name {
  margin-right: auto;
  min-width: 0;
  overflow: hidden;
  font-size: 11px;
  color: var(--text-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-btn {
  margin-right: auto;
  padding: 2px 10px;
  font-size: 11px;
  line-height: 1.6;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg-elevated);
  color: var(--text-muted);
  cursor: pointer;
}

.group-btn::before {
  content: '▸';
  margin-right: 4px;
  font-size: 9px;
}

.group-btn.open::before {
  content: '▾';
}

.group-btn:hover {
  background: var(--bg-hover);
  color: var(--text);
}

.save-btn {
  padding: 2px 10px;
  font-size: 11px;
  line-height: 1.6;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg-elevated);
  color: var(--text-muted);
  cursor: pointer;
}

.save-btn:hover:not(:disabled) {
  background: var(--bg-hover);
  color: var(--text);
}

.save-btn.saved {
  color: var(--success);
  border-color: var(--success);
  cursor: default;
}

.save-btn:disabled {
  opacity: 0.7;
  cursor: default;
}

.bubble pre {
  margin: 0;
  font: inherit;
  white-space: pre-wrap;
  word-break: break-word;
}

/* 气泡上方的操作条：复制 / 重发等图标按钮，默认隐藏，鼠标移到该条消息上才浮现 */
.bubble-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 3px;
}

/* 图标按钮：正方形，尺寸与气泡内文字协调 */
.bubble-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg-elevated);
  color: var(--text-muted);
  cursor: pointer;
  /* 默认隐身；隐藏时不接收点击，避免看不见的地方误触 */
  opacity: 0;
  pointer-events: none;
  transition:
    opacity 0.12s ease,
    color 0.12s ease,
    border-color 0.12s ease,
    background 0.12s ease;
}

.bubble-action:hover {
  background: var(--bg-hover);
  color: var(--text);
}

/* hover 该条消息：浮现其操作按钮。三种消息类型各自的悬停容器不同 */
.msg-row.user:hover .bubble-action,
.bubble.assistant:hover .bubble-action,
.msg-status:hover .bubble-action {
  opacity: 1;
  pointer-events: auto;
}

/* 动作已生效（复制成功 / 已加入发送队列）：常显高亮，让用户看到反馈。
   放在 hover 规则之后，避免鼠标移开时反馈态被盖掉 */
.bubble-action.done {
  opacity: 1;
  pointer-events: auto;
  color: var(--success);
  border-color: var(--success);
}

/* 助手气泡的操作条：绝对定位到气泡右上角，不占正文流。
   正文留出右侧空间，避免长段落顶到按钮底下。 */
.bubble.assistant > .bubble-actions {
  position: absolute;
  top: 4px;
  right: 4px;
  margin: 0;
}

/* 仅首个内容块需要给右上角复制按钮留位。 */
.bubble.assistant > .bubble-actions + .md-body > :deep(:first-child) {
  max-width: calc(100% - 26px);
}

.msg-status {
  position: relative;
  font-size: 11px;
  color: var(--text-muted);
  text-align: center;
  line-height: 1.6;
  /* 给右上角常显的复制图标留位，长文本不会顶到它下面 */
  padding-right: 28px;
  user-select: text;
  -webkit-user-select: text;
  cursor: text;
}

/* 状态行右上角的复制图标：表格行内绝对定位，不参与居中排版 */
.msg-status > .status-copy {
  position: absolute;
  top: 0;
  right: 0;
}

/* ask_user 提问卡：问题 + 选项按钮列表 + 已选状态 */
.msg-prompt {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 6px 10px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-input);
}

.prompt-question {
  font-size: 13px;
  color: var(--text);
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
  -webkit-user-select: text;
}

.prompt-hint {
  font-size: 12px;
  color: var(--text-muted);
  white-space: pre-wrap;
  word-break: break-word;
}

.prompt-diff {
  margin: 0;
  padding: 10px;
  max-height: min(34vh, 360px);
  overflow: auto;
  border-radius: 6px;
  background: var(--bg);
  color: var(--text);
  font: 12px/1.55 var(--mono);
  white-space: pre;
  user-select: text;
  -webkit-user-select: text;
}

.prompt-diff.canvas-approval {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.prompt-options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.prompt-option {
  border: 1px solid var(--border);
  background: var(--bg-panel);
  color: var(--text);
  font-size: 12px;
  line-height: 1;
  padding: 6px 14px;
  border-radius: 999px;
  cursor: pointer;
  transition:
    border-color 0.15s,
    background 0.15s;
}

.prompt-option:hover:not(:disabled) {
  border-color: var(--accent, var(--text-muted));
}

.canvas-options .prompt-option {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.35;
}

.prompt-option:disabled {
  cursor: default;
  opacity: 0.65;
}

.prompt-option.chosen {
  border-color: var(--accent, var(--text-muted));
  background: var(--accent, var(--bg-panel));
  font-weight: 600;
}

.prompt-answered {
  font-size: 12px;
  color: var(--text-muted);
  user-select: none;
  -webkit-user-select: none;
}

/* 自定义回答：与选项按钮同一套视觉语言，但刻意更低调 —— 选项仍是主路径，输入框是补充 */
.prompt-custom {
  display: flex;
  align-items: center;
  gap: 6px;
}

.prompt-custom-input {
  flex: 1;
  min-width: 0;
  box-sizing: border-box;
  border: 1px solid var(--border);
  background: var(--bg-input);
  color: var(--text);
  font-size: 12px;
  font-family: inherit;
  padding: 6px 10px;
  border-radius: 6px;
  outline: none;
}

.prompt-custom-input:focus {
  border-color: var(--accent, var(--text-muted));
}

.prompt-custom-input::placeholder {
  color: var(--text-muted);
}

.prompt-custom-send {
  flex: none;
  border: 1px solid var(--border);
  background: var(--bg-panel);
  color: var(--text);
  font-size: 12px;
  line-height: 1;
  padding: 7px 12px;
  border-radius: 6px;
  cursor: pointer;
}

.prompt-custom-send:hover:not(:disabled) {
  border-color: var(--accent, var(--text-muted));
}

.prompt-custom-send:disabled {
  cursor: default;
  opacity: 0.5;
}

.prompt-option.full-access-opt {
  border-color: color-mix(in srgb, var(--warning, #f59e0b) 55%, var(--border));
  background: color-mix(in srgb, var(--warning, #f59e0b) 12%, var(--bg-panel));
  color: var(--warning, #f59e0b);
}

.prompt-option.full-access-opt:hover:not(:disabled) {
  border-color: var(--warning, #f59e0b);
  background: color-mix(in srgb, var(--warning, #f59e0b) 20%, var(--bg-panel));
}

.prompt-option.full-access-opt.chosen {
  border-color: var(--warning, #f59e0b);
  background: color-mix(in srgb, var(--warning, #f59e0b) 24%, var(--bg-panel));
  color: var(--warning, #f59e0b);
}

/* 审批卡：与提问卡同一套骨架，但用警告色边框 —— 它拦下的是一次权限扩张 */
.msg-prompt.approval {
  border-color: var(--warn, var(--accent, var(--border)));
}

.approval-reason {
  color: var(--text);
  font-family: var(--font-mono, monospace);
  user-select: text;
  -webkit-user-select: text;
}

.chat-input {
  position: relative;
  border-top: 1px solid var(--border);
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* 顶边拖条：向上拖可加高输入框 */
.chat-input-resize {
  position: absolute;
  top: -3px;
  left: 0;
  right: 0;
  height: 7px;
  z-index: 5;
  cursor: ns-resize;
  touch-action: none;
}

.chat-input-resize::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 50%;
  width: 36px;
  height: 3px;
  transform: translateX(-50%);
  border-radius: 999px;
  background: color-mix(in srgb, var(--text-muted) 45%, transparent);
  opacity: 0;
  transition: opacity 0.12s ease;
}

.chat-input-resize:hover::after,
.chat-input-resize.dragging::after {
  opacity: 1;
}

.chat-input-resize.dragging::after {
  background: var(--accent);
}

.chat-toolbar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  /* 窄面板下换行，而不是把按钮压扁 */
  flex-wrap: wrap;
}

.skills-menu {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 0;
  z-index: 30;
  width: 320px;
  max-height: 320px;
  overflow-y: auto;
  padding: 6px;
  margin: 0;
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.32);
}

.skills-menu-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 4px 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}

.skills-menu-meta {
  font-size: 11px;
  font-weight: 400;
  color: var(--text-muted);
}

.skills-empty {
  padding: 12px 8px;
  margin: 0;
  font-size: 12px;
  color: var(--text-muted);
}

.skills-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.skill-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 6px;
  border-radius: 7px;
}

.skill-item:hover {
  background: var(--bg-elevated);
}

.skill-item.loaded {
  background: var(--bg-elevated);
}

.skill-check {
  flex: none;
  width: 15px;
  height: 15px;
  margin-top: 1px;
  border-radius: 50%;
  border: 1px solid var(--border);
  color: #fff;
  background: var(--accent, #4f7cff);
  font-size: 10px;
  line-height: 13px;
  text-align: center;
}

.skill-item:not(.loaded) .skill-check {
  background: transparent;
  border-color: var(--border);
}

.skill-item-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.skill-item-name {
  font-size: 12px;
  color: var(--text);
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}

.skill-item-name code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10px;
  color: var(--text-muted);
}

.skill-item-desc {
  font-size: 11px;
  color: var(--text-muted);
  overflow-wrap: anywhere;
}

.skill-hit-count {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  color: var(--accent, #4f7cff);
  margin-top: 1px;
}

/*
  已安装工作流：沿用市场卡片的观感（标题 + id + 简介 + 规模），但更紧凑 ——
  这里是输入框上方的浮层，不是主界面。
*/
.workflows-menu {
  width: 360px;
  max-height: 340px;
}

.workflow-cards {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.workflow-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  background: var(--bg-elevated, var(--bg-panel));
  border: 1px solid var(--border);
  border-radius: 8px;
  cursor: pointer;
}

.workflow-card:hover {
  border-color: var(--accent, #4f7cff);
}

/* 包损坏：仍然列出来（用户会奇怪「我明明装过」），但不可点、并说明原因 */
.workflow-card.broken {
  opacity: 0.6;
  cursor: not-allowed;
}

.workflow-card.broken:hover {
  border-color: var(--border);
}

.workflow-card-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1;
}

.workflow-card-title {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  min-width: 0;
}

.workflow-card-title code {
  font-size: 10px;
  font-weight: 400;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.workflow-card-summary {
  font-size: 11px;
  color: var(--text-muted);
  overflow-wrap: anywhere;
}

.workflow-card-meta {
  font-size: 10px;
  color: var(--text-muted);
}

.workflow-card-insert {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  color: var(--accent, #4f7cff);
}

/* 三模式选择下拉（Craft / Ask / Plan，参考截图：图标方块 + 文字 + 箭头） */
.mode-dropdown {
  position: relative;
  flex: none;
  flex-shrink: 0;
}

.mode-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px 4px 4px;
  background: var(--bg-elevated, var(--bg-panel));
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 8px;
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  transition:
    background 0.15s,
    border-color 0.15s;
}

.mode-trigger:hover:not(:disabled) {
  border-color: var(--text-muted);
}

.mode-trigger:disabled {
  cursor: default;
  opacity: 0.65;
}

.mode-icon-box {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  flex: none;
  overflow: hidden;
}

.mode-icon-box svg {
  width: 14px;
  height: 14px;
  display: block;
}

/* 三个模式图标方块同色（深色底 + 灰色图标），选中态由对勾与文字加粗体现 */
.mode-icon-craft,
.mode-icon-ask,
.mode-icon-plan {
  background: var(--bg-input);
  color: var(--text-muted);
  border: 1px solid var(--border);
}

.mode-trigger-label {
  font-weight: 600;
  letter-spacing: 0.01em;
}

.mode-chevron {
  width: 12px;
  height: 12px;
  color: var(--text-muted);
  flex: none;
  transition: transform 0.18s ease;
}

.mode-chevron.rotated {
  transform: rotate(180deg);
}

.sandbox-mode-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  padding: 4px 8px 4px 4px;
  background: var(--bg-elevated, var(--bg-panel));
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 8px;
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  transition:
    background 0.15s,
    border-color 0.15s,
    color 0.15s;
}

.sandbox-mode-btn:hover:not(:disabled) {
  border-color: var(--text-muted);
}

.sandbox-mode-btn:disabled {
  cursor: default;
  opacity: 0.65;
}

.sandbox-mode-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  flex: none;
  background: var(--bg-input);
  color: var(--success, #22c55e);
  border: 1px solid var(--border);
}

.sandbox-mode-icon svg {
  width: 14px;
  height: 14px;
  display: block;
}

.sandbox-mode-label {
  font-weight: 500;
  white-space: nowrap;
}

.sandbox-mode-btn.unrestricted {
  border-color: color-mix(in srgb, var(--warning, #f59e0b) 52%, var(--border));
  background: color-mix(in srgb, var(--warning, #f59e0b) 10%, var(--bg-elevated, var(--bg-panel)));
  color: var(--warning, #f59e0b);
}

.sandbox-mode-btn.unrestricted:hover:not(:disabled) {
  border-color: var(--warning, #f59e0b);
}

.sandbox-mode-btn.unrestricted .sandbox-mode-icon {
  background: color-mix(in srgb, var(--warning, #f59e0b) 18%, var(--bg-input));
  border-color: color-mix(in srgb, var(--warning, #f59e0b) 45%, var(--border));
  color: var(--warning, #f59e0b);
}

@keyframes sandbox-switch-pulse {
  0% {
    box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.55);
    transform: scale(1.03);
  }
  70% {
    box-shadow: 0 0 0 6px rgba(245, 158, 11, 0);
    transform: scale(1);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(245, 158, 11, 0);
    transform: scale(1);
  }
}

.sandbox-mode-btn.just-switched {
  animation: sandbox-switch-pulse 0.9s ease-out;
}

.mode-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 30;
  min-width: 168px;
  padding: 4px;
  margin: 0;
  list-style: none;
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
}

.mode-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 9px;
  background: transparent;
  color: var(--text-muted);
  border: none;
  border-radius: 7px;
  font: inherit;
  font-size: 12px;
  line-height: 1;
  text-align: left;
  cursor: pointer;
  transition:
    background 0.12s,
    color 0.12s;
}

.mode-item:hover {
  background: var(--bg-elevated);
  color: var(--text);
}

.mode-item.active {
  color: var(--text);
  background: var(--bg-elevated);
  font-weight: 600;
}

.mode-item-label {
  flex: 1;
}

.mode-check {
  width: 13px;
  height: 13px;
  color: var(--accent, #8b5cf6);
  flex: none;
}

.session-dropdown {
  position: relative;
  flex: 1;
  min-width: 0;
}

/*
  触发器现在是 `.tool-btn`（固定四字「历史会话」+ 箭头），
  原先那套 `width: 100%` / `flex: 1` / ellipsis 的规则是给「显示长标题」用的，已无用。
*/
.session-trigger-label {
  white-space: nowrap;
}

.session-chevron {
  flex: none;
  width: 12px;
  height: 12px;
  color: var(--text-muted);
  transition: transform 0.18s ease;
}

.session-chevron.rotated {
  transform: rotate(180deg);
}

.session-menu {
  position: absolute;
  bottom: calc(100% + 6px);
  /*
    宽度必须**脱离触发器**独立指定：触发器现在是紧凑的「历史」按钮（约 60px），
    若继续用 `left: 0; right: 0` 跟随它，列表会被压成 60px 宽、标题全被截掉。
    `left: 0` + 固定宽度 = 从按钮左缘向右展开（它在行首，右侧有空间）。
  */
  left: 0;
  width: 140px;
  z-index: 30;
  max-height: 280px;
  overflow-y: auto;
  margin: 0;
  /* 内边距压到最小，把省下的宽度留给标题（列表项里还有 × 要占位） */
  padding: 3px;
  list-style: none;
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
}

/*
  列表项 = 「选择」按钮 + 「删除 ×」并排（按钮不能嵌套，所以是两个兄弟按钮）。
  选择按钮吃掉宽度，× 固定大小。
*/
.session-list-item {
  display: flex;
  align-items: center;
  gap: 2px;
}

.session-list-item .session-item {
  flex: 1;
  min-width: 0;
  width: auto;
}

.session-item-remove {
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: var(--text-muted);
  border: none;
  border-radius: 6px;
  font: inherit;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}

.session-item-remove:hover:not(:disabled) {
  color: var(--danger, #ff5c5c);
  background: var(--bg-hover);
}

.session-item-remove:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.session-item {
  display: flex;
  align-items: center;
  /* 间距收紧：列表整体变窄后，内边距是唯一还能让给标题的空间（× 固定要占 22px） */
  gap: 6px;
  width: 100%;
  padding: 6px 7px;
  background: transparent;
  color: var(--text-muted);
  border: none;
  border-radius: 7px;
  font: inherit;
  font-size: 12px;
  line-height: 1.3;
  text-align: left;
  cursor: pointer;
  transition:
    background 0.12s ease,
    color 0.12s ease;
}

.session-item:hover {
  background: var(--bg-elevated);
  color: var(--text);
}

.session-item.active {
  background: var(--bg-elevated);
  color: var(--text);
  font-weight: 600;
}

.session-item-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-check {
  flex: none;
  width: 13px;
  height: 13px;
  color: var(--accent);
}

.tool-btn {
  /* flex 布局：按钮里普遍是「图标 + 文字」或「纯图标」，用行内块会出现基线错位 */
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  flex: none;
  padding: 3px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-elevated);
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.5;
  cursor: pointer;
}

.tool-btn:hover:not(:disabled) {
  background: var(--bg-hover);
  color: var(--text);
}

.tool-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

/*
  会话下拉现在是「历史」按钮，宽度由内容决定，不再吸收剩余空间
  （剩余宽度归模型选择器）。
*/
.chat-actions .session-dropdown {
  flex: none;
}

.chat-toolbar .toolbar-spacer {
  /*
    必须是真的可伸缩：它吸收工具行的剩余空间，把右侧那一组推到行尾。
  */
  flex: 1;
  width: auto;
}

.chat-toolbar .toolbar-end {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

/* 已引用资产 chips（输入框上方） */
.canvas-recipient {
  color: var(--accent-fg);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.mention-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.mention-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 240px;
  padding: 2px 6px 2px 4px;
  border: 1px solid var(--accent-45);
  border-radius: 999px;
  background: var(--accent-18);
  color: var(--accent-fg);
  font-size: 11px;
  line-height: 1.6;
  white-space: nowrap;
  overflow: hidden;
}

/* 缩略图：图片/视频资产在 chip 内的小尺寸预览 */
.mention-chip .chip-thumb {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  object-fit: cover;
  background: var(--bg-input);
}

.mention-chip .chip-icon {
  flex: none;
  font-size: 13px;
  line-height: 1;
  opacity: 0.85;
}

.mention-chip .chip-name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.mention-chip .chip-remove {
  flex: none;
  width: 14px;
  height: 14px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: inherit;
  font-size: 13px;
  line-height: 14px;
  cursor: pointer;
}

.mention-chip .chip-remove:hover {
  background: color-mix(in srgb, var(--accent) 25%, transparent);
}

/* 发送队列：执行中排队的消息，位于输入框上方 */
.send-queue {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-elevated);
}

.send-queue-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--text-muted);
}

.send-queue-title {
  font-weight: 600;
  color: var(--text);
}

.send-queue-count {
  min-width: 16px;
  padding: 0 5px;
  border-radius: 8px;
  background: var(--accent-18);
  color: var(--text);
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.send-queue-hint {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.send-queue-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.send-queue-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 6px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--text);
}

.send-queue-item:hover {
  background: var(--bg-hover);
}

/* 强制插队中：这一条正在等当前轮中断，给出进行态提示 */
.send-queue-item.forcing {
  border: 1px solid var(--accent);
  background: var(--accent-18);
}

.send-queue-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.send-queue-forcing {
  flex: none;
  font-size: 11px;
  color: var(--text-muted);
}

.send-queue-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
}

/* 队列行内的操作按钮：纯图标正方形，提示走 title */
.queue-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg-elevated);
  color: var(--text-muted);
  cursor: pointer;
  transition:
    color 0.12s ease,
    border-color 0.12s ease,
    background 0.12s ease;
}

.queue-btn:hover:not(:disabled) {
  background: var(--bg-hover);
  color: var(--text);
}

.queue-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.queue-btn.danger:hover:not(:disabled) {
  border-color: var(--danger);
  color: var(--danger);
}

/* 输入区：contenteditable 富文本，支持文本与图片内联引用混排 */
.composer {
  position: relative;
}

.composer-drop-hint {
  position: absolute;
  inset: 0;
  z-index: 15;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px 10px;
  border: 1px dashed var(--accent);
  border-radius: 6px;
  background: color-mix(in srgb, var(--bg-panel) 84%, transparent);
  color: var(--accent-fg);
  font-size: 12px;
  font-weight: 500;
  pointer-events: none;
}

.slash-menu {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 4px);
  z-index: 20;
  max-height: 220px;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-elevated, var(--bg-panel, var(--bg)));
  box-shadow: 0 8px 24px color-mix(in srgb, #000 28%, transparent);
  padding: 6px;
}

.slash-menu-title {
  padding: 4px 8px 6px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-muted);
  text-transform: uppercase;
}

.slash-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  margin: 0;
  padding: 8px 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  text-align: left;
  cursor: pointer;
  font: inherit;
}

.slash-item:hover,
.slash-item.active {
  background: color-mix(in srgb, var(--accent) 16%, transparent);
}

.slash-name {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.slash-hint {
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: var(--bg-panel);
  font-size: 10px;
  font-weight: 400;
  color: var(--text-muted);
}

.skill-item.invocable {
  cursor: pointer;
}

.slash-desc {
  font-size: 12px;
  color: var(--text-muted);
}

.slash-empty {
  padding: 10px;
  font-size: 12px;
  color: var(--text-muted);
}

.composer-editor {
  width: 100%;
  min-height: 64px;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 8px;
  background: var(--bg-input);
  color: var(--text);
  font: inherit;
  font-size: 13px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  box-sizing: border-box;
  outline: none;
  resize: none;
}

.composer-editor:focus {
  border-color: var(--accent-45);
}

/* 空输入时的占位提示 */
.composer-editor:empty::before {
  content: attr(data-placeholder);
  color: color-mix(in srgb, var(--text) 38%, transparent);
  pointer-events: none;
}

/* 输入法组合期间：保持实色显示，避免组合文本闪烁 */
.composer-editor.composing {
  color: var(--text);
}

.chat-actions {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
}

.local-agents {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  white-space: nowrap;
}
@container chat-main (max-width:540px) {
  .local-agents span {
    display: none;
  }
}
.agent-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 7px;
  border: 1px solid var(--border);
  color: var(--text-muted);
  background: transparent;
  border-radius: 6px;
  white-space: nowrap;
  cursor: pointer;
}
.agent-trigger:hover,
.agent-trigger.selected {
  color: var(--accent);
  background: var(--bg-hover);
}
@container chat-main (max-width:420px) {
  .agent-trigger span {
    display: none;
  }
}

.model-select-wrap {
  flex: 1 1 128px;
  min-width: 114px;
  font-size: 12px;
  color: var(--text-muted);
}

.btn {
  padding: 5px 14px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-elevated);
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}

.btn:hover:not(:disabled) {
  background: var(--bg-hover);
}

.btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.btn.send {
  background: var(--accent-18);
  border-color: var(--accent-45);
  color: var(--accent-fg);
}

.btn.send:hover:not(:disabled) {
  background: var(--accent-25);
}

.btn.abort {
  border-color: var(--danger);
  color: var(--danger-muted);
}

/* 圆形图标按钮（发送 / 停止），覆盖 .btn 默认 padding/border-radius */
.btn.icon-btn {
  width: 28px;
  height: 28px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  flex: 0 0 auto;
}

/* 上下文用量指示（Cursor 风格：环形进度条 + 百分比 · 已用 / 总额） */
.context-usage {
  display: inline-flex;
  align-items: center;
  padding: 0;
  border: none;
  background: transparent;
}

/* 环形进度条：conic-gradient + mask 镂空成圆环，空用量时也显示完整淡环 */
.ctx-ring {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: conic-gradient(var(--accent) var(--ctx-pct), var(--accent-12) 0);
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 5px));
  mask: radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 5px));
}

/*
  工具栏里的用量环按工具栏的按钮尺度收一档。
  28px 是照着发送按钮定的；工具栏按钮只有 ~24px，照搬会让它成为整行最高的元素、
  把工具栏顶高，看起来也不像「引用资产」的同伴。
*/
.chat-toolbar .ctx-ring {
  width: 24px;
  height: 24px;
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 4px), #000 calc(100% - 4px));
  mask: radial-gradient(farthest-side, transparent calc(100% - 4px), #000 calc(100% - 4px));
}

.context-usage.warn {
  color: var(--danger);
  border-color: var(--danger);
}

.context-usage.warn .ctx-ring {
  background: conic-gradient(
    var(--danger) var(--ctx-pct),
    color-mix(in srgb, var(--danger) 12%, transparent) 0
  );
}

.context-usage.unknown .ctx-ring {
  background: none;
  border: 2px dashed var(--text-muted);
}

/* Todo 进度看板 */
.harness-todo-board {
  border-bottom: 1px solid var(--border);
  background: var(--bg-elevated, var(--bg-panel));
  font-size: 12px;
}

.todo-board-head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 5px 10px;
  border: none;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  text-align: left;
}

.todo-board-title {
  font-weight: 600;
}

.todo-board-progress {
  color: var(--text-muted);
  font-size: 11px;
}

.todo-board-chevron {
  margin-left: auto;
  color: var(--text-muted);
  transition: transform 0.15s ease;
}

.todo-board-chevron.open {
  transform: rotate(180deg);
}

.todo-board-list {
  margin: 0;
  padding: 2px 10px 8px;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 160px;
  overflow-y: auto;
}

.todo-board-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text);
}

.todo-board-item.completed {
  color: var(--text-muted);
  text-decoration: line-through;
}

.todo-board-item.in_progress {
  color: var(--accent-fg);
  font-weight: 500;
}

.todo-status-icon {
  flex: none;
  width: 14px;
  text-align: center;
}

.todo-item-content {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.todo-priority {
  flex: none;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--bg-input);
  color: var(--text-muted);
  font-size: 10px;
}

/* Present 交付物卡 */
.present-card {
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-input);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.present-card-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
}

.present-card-count {
  padding: 0 6px;
  border-radius: 999px;
  background: var(--accent-20);
  color: var(--accent-fg);
  font-size: 11px;
}

.present-file-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.present-file-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-panel);
}

.present-file-info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.present-file-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.present-file-caption {
  font-size: 11px;
  color: var(--text);
}

.present-file-path {
  font-size: 10px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.present-file-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.present-btn {
  padding: 3px 7px;
  border: 1px solid var(--border);
  border-radius: 5px;
  background: var(--bg-input);
  color: var(--text);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.present-btn:hover {
  border-color: var(--accent);
}

/* 会话定时提醒（Schedule Dropdown） */
.schedule-dropdown {
  position: relative;
  display: inline-flex;
}

.schedule-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.schedule-badge {
  font-size: 11px;
  font-weight: 600;
}

.schedule-menu {
  position: absolute;
  bottom: calc(100% + 6px);
  right: 0;
  z-index: 35;
  width: 280px;
  max-height: 260px;
  overflow-y: auto;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-panel);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
}

.schedule-menu-head {
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 6px;
}

.schedule-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.schedule-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 6px;
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 11px;
}

.schedule-item.deleted {
  opacity: 0.5;
  text-decoration: line-through;
}

.schedule-item-main {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}

.schedule-item-summary {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.schedule-item-meta {
  font-size: 10px;
  color: var(--text-muted);
}

.schedule-cancel-btn {
  padding: 2px 6px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg-input);
  color: var(--text);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.schedule-empty {
  margin: 4px 0;
  font-size: 11px;
  color: var(--text-muted);
}

/* Stage 1：盘中实时转向徽标与按钮 */
.steered-badge {
  display: inline-block;
  margin-bottom: 4px;
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 22%, transparent);
  color: var(--accent-fg);
  font-size: 10px;
  font-weight: 600;
}

.steer-btn {
  padding: 4px 8px;
  border: 1px solid var(--accent);
  border-radius: 6px;
  background: color-mix(in srgb, var(--accent) 18%, var(--bg-input));
  color: var(--accent-fg);
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.steer-btn:hover {
  background: color-mix(in srgb, var(--accent) 28%, var(--bg-input));
}

.queue-btn.steer {
  color: var(--accent-fg);
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
}

/* Stage 2：画布异步事件触发器横幅 */
.harness-canvas-event-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 10px 6px;
  padding: 6px 10px;
  border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--border));
  border-radius: 8px;
  background: color-mix(in srgb, var(--accent) 10%, var(--bg-panel));
  font-size: 12px;
}

.harness-canvas-event-bar.node_error {
  border-color: color-mix(in srgb, var(--danger, #e5534b) 55%, var(--border));
  background: color-mix(in srgb, var(--danger, #e5534b) 12%, var(--bg-panel));
}

.canvas-event-main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
}

.canvas-event-badge {
  flex: none;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--bg-input);
  font-size: 11px;
  font-weight: 600;
}

.canvas-event-summary {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
}

.canvas-event-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.canvas-event-btn {
  padding: 3px 8px;
  border: 1px solid var(--border);
  border-radius: 5px;
  background: var(--bg-input);
  color: var(--text);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.canvas-event-btn.primary {
  border-color: var(--accent);
  color: var(--accent-fg);
}

.canvas-event-btn.danger {
  border-color: color-mix(in srgb, var(--danger, #e5534b) 65%, var(--border));
  color: var(--danger, #e5534b);
}

.canvas-event-dismiss {
  padding: 2px 6px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  font-size: 14px;
}
</style>

<style>
/* 输入区内联引用节点由 createMentionNode 动态创建，不带 scoped 的 data-v 属性，
   因此 scoped 样式对其不生效——这里用全局样式保证小缩略图正确渲染。
   类名 .editor-mention* 足够独特，不影响其它组件。 */
.editor-mention {
  display: inline-flex;
  align-items: center;
  vertical-align: text-bottom;
  max-width: 180px;
  margin: 0 1px;
  border-radius: 4px;
  overflow: hidden;
  cursor: default;
}

.editor-mention-img {
  display: block;
  width: auto;
  height: 24px;
  max-width: 120px;
  object-fit: cover;
  border-radius: 4px;
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent);
  background: var(--bg-input);
}

.editor-mention-label {
  display: inline-block;
  padding: 0 6px;
  border: 1px solid var(--accent-45);
  border-radius: 4px;
  background: var(--accent-18);
  color: var(--accent-fg);
  font-size: 12px;
  line-height: 1.6;
  white-space: nowrap;
}

.editor-mention-label.editor-mention-media {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  overflow: hidden;
}

.editor-mention-media-thumb {
  width: 16px;
  height: 16px;
  border-radius: 3px;
  object-fit: cover;
  flex: none;
  background: var(--bg-input);
}

.editor-mention-media-icon {
  flex: none;
  font-size: 12px;
  line-height: 1;
}

.editor-mention-media-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 输入区里的工作流引用块：同样由 DOM 动态创建，需要全局样式。
   形状按需求做成**胶囊**（图标 + 标题），不再把标题/id/简介摊成一行文本。 */
.editor-workflow-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  vertical-align: text-bottom;
  max-width: 240px;
  margin: 0 2px;
  padding: 1px 9px 1px 7px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--bg-elevated);
  color: var(--text);
  font-size: 12px;
  line-height: 1.7;
  white-space: nowrap;
  cursor: default;
}

/* 悬停/聚焦时给出强调色边框：与截图里选中态一致，也提示"这是一整块、会一起删" */
.editor-workflow-chip:hover,
.editor-workflow-chip:focus-within {
  border-color: var(--accent);
  background: var(--bg-hover);
}

.editor-workflow-icon {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  color: var(--text-muted);
}

.editor-workflow-chip:hover .editor-workflow-icon {
  color: var(--accent);
}

.editor-workflow-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 对话消息气泡内图片卡片：v-html 注入的节点同样不带 scoped 的 data-v 属性，
   因此放在全局样式。用户要求发送出的图片以大卡片预览，不再用缩略图。 */
.chat-msg-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-width: 240px;
  margin: 6px 0;
  padding: 6px;
  border-radius: 8px;
  background: var(--bg-input);
  box-shadow: 0 0 0 1px var(--border);
}

.chat-msg-card img {
  display: block;
  width: 100%;
  height: auto;
  max-height: 280px;
  object-fit: contain;
  border-radius: 6px;
}

.chat-msg-card img:not([src]),
.chat-msg-card img[src=''] {
  display: none;
}

.chat-msg-card-name {
  font-size: 11px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 消息气泡内 `@路径` 文本 chip（v-html 注入，非 scoped；status/prompt 等消息同样适用） */
.inline-ref {
  color: var(--accent-fg);
  background: var(--accent-25);
  border-radius: 3px;
  padding: 0 3px;
  word-break: break-all;
  cursor: pointer;
}

/* 图片卡片本体是 span（避免块级元素出现在 <p> 里被浏览器拆包），卡片名要显式占一行 */
.chat-msg-card-name {
  display: block;
}

/* 助手气泡的 Markdown 正文（v-html 注入，非 scoped）。
   气泡本身是 pre-wrap（保留用户输入的换行），Markdown 的块级元素要改回普通空白处理。 */
.md-body {
  font-size: 13px;
  line-height: 1.6;
  color: var(--text);
  white-space: normal;
  word-break: break-word;
}

.md-body > :first-child {
  margin-top: 0;
}

.md-body > :last-child {
  margin-bottom: 0;
}

.md-body p {
  margin: 0 0 8px;
}

.md-body h1,
.md-body h2,
.md-body h3,
.md-body h4,
.md-body h5,
.md-body h6 {
  margin: 12px 0 6px;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}

.md-body h1 {
  font-size: 16px;
}

.md-body h2 {
  font-size: 15px;
}

.md-body h3 {
  font-size: 14px;
}

.md-body ul,
.md-body ol {
  margin: 0 0 8px;
  padding-left: 20px;
}

.md-body li {
  margin: 2px 0;
}

.md-body blockquote {
  margin: 0 0 8px;
  padding-left: 10px;
  border-left: 2px solid var(--border);
  color: var(--text-muted);
}

.md-body hr {
  height: 1px;
  margin: 10px 0;
  border: none;
  background: var(--border);
}

.md-body a.md-link {
  color: var(--accent-fg);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.md-body table {
  display: block;
  width: max-content;
  max-width: 100%;
  overflow-x: auto;
  margin: 0 0 8px;
  border-collapse: collapse;
  font-size: 12px;
}

.md-body th,
.md-body td {
  padding: 3px 8px;
  border: 1px solid var(--border);
  text-align: left;
}

.md-body th {
  background: var(--bg-panel);
  font-weight: 600;
}

.md-code-inline {
  overflow-wrap: anywhere;
  padding: 1px 4px;
  border-radius: 3px;
  background: var(--bg-input);
  font-family: var(--mono);
  font-size: 12px;
}

.md-code {
  margin: 0 0 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
  background: var(--bg-panel);
}

.md-code-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 6px 2px 8px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-input);
}

.md-code-lang {
  font-size: 11px;
  color: var(--text-muted);
}

.md-code-lang:empty {
  display: none;
}

.md-code-copy {
  display: inline-flex;
  align-items: center;
  padding: 2px 5px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
}

.md-code-copy:hover {
  border-color: var(--border);
  color: var(--text);
}

.md-code-copy .md-icon-done {
  display: none;
}

.md-code-copy.copied {
  color: var(--success);
}

.md-code-copy.copied .md-icon-copy {
  display: none;
}

.md-code-copy.copied .md-icon-done {
  display: block;
}

/* 代码块正文：按行展示（长行横向滚动），不受气泡普通换行处理影响 */
.md-body .md-pre {
  margin: 0;
  padding: 8px;
  overflow-x: auto;
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre;
  word-break: normal;
  color: var(--text);
  background: none;
}

.md-body .md-pre code {
  font-family: inherit;
}

.asset-next-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding-top: 6px;
  border-top: 1px dashed color-mix(in srgb, var(--border) 70%, transparent);
}

.next-action-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--accent) 35%, var(--border));
  background: color-mix(in srgb, var(--accent) 10%, var(--bg-elevated));
  color: var(--text);
  font-size: 11px;
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background 0.15s ease;
}

.next-action-pill:hover:not(:disabled) {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 22%, var(--bg-elevated));
}

.next-action-pill:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.next-pill-icon {
  font-size: 11px;
}

.chat-parallel-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 14%, var(--bg-elevated));
  border: 1px solid color-mix(in srgb, var(--accent) 36%, var(--border));
  white-space: nowrap;
  flex-shrink: 0;
}

.chat-parallel-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 6px var(--accent);
}

.session-trigger-running-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 14px;
  height: 14px;
  padding: 0 4px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  color: #fff;
  background: var(--accent);
}

.session-live-spinner {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  color: var(--text);
  flex-shrink: 0;
}

.session-live-spinner svg {
  display: block;
}

.session-live-spinner .quad-dot {
  opacity: 0.22;
  animation: chat-quad-dot-chase 0.96s ease-in-out infinite;
}

.session-live-spinner .quad-dot-1 {
  animation-delay: 0s;
}

.session-live-spinner .quad-dot-2 {
  animation-delay: 0.24s;
}

.session-live-spinner .quad-dot-3 {
  animation-delay: 0.48s;
}

.session-live-spinner .quad-dot-4 {
  animation-delay: 0.72s;
}

.codex-session-right-indicator {
  flex: none;
  margin: 0 5.5px;
}

.session-waiting-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #f59e0b;
  box-shadow: 0 0 0 3.5px rgba(245, 158, 11, 0.18);
  flex-shrink: 0;
}

.session-done-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #3b82f6;
  box-shadow: 0 0 0 3.5px rgba(59, 130, 246, 0.16);
  flex-shrink: 0;
}

@keyframes chat-quad-dot-chase {
  0%,
  100% {
    opacity: 0.2;
  }
  18% {
    opacity: 0.96;
  }
  44% {
    opacity: 0.52;
  }
  72% {
    opacity: 0.24;
  }
}
</style>
