import type { AppSettings, AssetFolder, AssetInfo, AssetType, ProjectConfig } from './domain'
import type {
  BotChannelInput,
  BotChannelView,
  BotCommand,
  BotPlatform,
  BotBindingView,
  RemoteBotInput,
  RemoteBotSettingsInput,
  RemoteBotSettingsView
} from './bots'
import type { ApprovalAnswer, ApprovalRequestView } from './dshApproval'
import type { ExternalMcpServer } from './externalMcp'
import type { GitFileDiffInput, GitFileDiffResult, GitStatusResult } from './git'
import type {
  GameNativeRequest,
  GameNativeJobRequest,
  GameNativeStatus,
  GameNativeRun
} from './gameNative'
import type { GamePlayJobSnapshot } from './gamePlayJob'
import type {
  CreateGameWorkspaceInput,
  GameWorkspaceFile,
  GameWorkspaceHtml,
  GameWorkspaceInfo,
  GameWorkspaceJobInput
} from './gameWorkspace'
import type { PiThinkingLevel } from './piThinking'
import type { RsiBudget, RsiConfig, RsiProgress, RsiLibraryInput, RsiLibrary } from './rsi'
import type { GameStudioInput, GameStudioResponse } from './gameStudio'
import type { GameBinding, GameDeskInput, GameDeskResult } from './gameAgent'
import type { GameVersionInput, GameVersionResult } from './gameVersions'
import type { ProjectOutputFile } from './outputScan'
import type { SkillMarketManifest } from './skillMarket'
import type { ScriptNodeSummary } from './graph/scriptNode'
import type { WorkspaceToolbarItem } from './workspaceToolbar'
import type {
  TimelineExportInput,
  TimelineExportResult,
  TimelineTransitionPreviewInput,
  TimelineTransitionPreviewResult,
  GraphRunLogApiCall
} from './graph'
import type { McpToolCallOutcome } from './mcpProtocol'
import type {
  CatalogModel,
  GenerateDecisionsInput,
  GenerateDecisionsResult,
  GenerateImageInput,
  GenerateImageResult,
  GenerateMusicAssetResult,
  GenerateMusicInput,
  GenerateSpeechInput,
  GenerateSpeechResult,
  GenerateTextInput,
  GenerateTextResult,
  GenerateVideoInput,
  GenerateVideoResult,
  GenerateModel3dInput,
  GenerateModel3dResult,
  ListModelsInput,
  SpeechVoiceLabelsInput,
  ModelProviderKindMeta,
  TranscribeAudioInput,
  TranscribeAudioResult
} from './modelProvider'
import type { ObjectStorageKindMeta } from './objectStorage'
import type {
  YoloCatalogModel,
  YoloDetectResult,
  YoloFaceResult,
  YoloInferenceInput,
  YoloModelDownloadProgress,
  YoloModelOperationResult,
  YoloPoseResult,
  YoloSegmentResult,
  YoloStatus
} from './yolo'

export const IpcChannels = {
  // Project
  PROJECT_CREATE: 'project:create',
  PROJECT_OPEN: 'project:open',
  PROJECT_RESTORE_LAST: 'project:restore-last',
  CHAT_PROJECT_IS_DIRECTORY: 'chat-project:is-directory',
  SSH_WORKSPACE: 'chat-project:ssh',
  PROJECT_SAVE: 'project:save',
  PROJECT_GET_RECENT: 'project:get-recent',
  PROJECT_REMOVE_RECENT: 'project:remove-recent',
  PROJECT_CLOSE: 'project:close',
  DIALOG_SELECT_DIRECTORY: 'dialog:select-directory',
  DIALOG_SELECT_PROJECT: 'dialog:select-project',
  DIALOG_SELECT_FILES: 'dialog:select-files',

  GAME_NATIVE: 'game-native:request',
  GAME_NATIVE_JOB: 'game-native:job',

  // Assets
  ASSET_LIST: 'asset:list',
  ASSET_IMPORT: 'asset:import',
  /** 主进程推送：资产导入进度（按 `jobId` 区分作业） */
  ASSET_IMPORT_PROGRESS: 'asset:import-progress',
  ASSET_REIMPORT: 'asset:reimport',
  ASSET_CREATE: 'asset:create',
  ASSET_DELETE: 'asset:delete',
  ASSET_RENAME: 'asset:rename',
  ASSET_UPDATE: 'asset:update',
  ASSET_ATTACH_FILE: 'asset:attach-file',
  ASSET_GET_FILE_URL: 'asset:get-file-url',
  ASSET_GET_PREVIEW_URL: 'asset:get-preview-url',
  /** 渲染层把 3D 离屏预览 PNG 落到 .aiartengine/thumbs */
  ASSET_SAVE_MODEL_THUMBNAIL: 'asset:save-model-thumbnail',
  /** 将文本写回资产旁挂文件（剧本 txt 等） */
  ASSET_WRITE_TEXT: 'asset:write-text',
  ASSET_SHOW_IN_FOLDER: 'asset:show-in-folder',
  /** 用系统默认程序打开资产文件（PSD 等分层源文件交 Photoshop 等） */
  ASSET_OPEN_WITH_DEFAULT_APP: 'asset:open-with-default-app',
  ASSET_SHOW_FOLDER: 'asset:show-folder',
  VIDEO_DETECT_KEYFRAMES: 'video:detect-keyframes',
  /** 视频按时间均匀抽帧（质检等多帧视觉理解） */
  VIDEO_EXTRACT_FRAMES: 'video:extract-frames',
  /** 视频指定时间点抽帧（姿态进导演台等需要精确取帧，返回带 timeSec 的帧） */
  VIDEO_GRAB_TIMESTAMPS: 'video:grab-timestamps',
  /** 视频人/物打点：抽帧逐帧检测并写回 meta.videoBeats（右键菜单 / 智能剪辑按需触发） */
  VIDEO_BEAT_ANALYZE: 'video:beat-analyze',
  /** 主进程推送：视频打点进行中状态（导入自动打点，busy=true 入队/执行 / false 结束，UI 驱动素材卡角标） */
  VIDEO_BEAT_BUSY: 'video:beat-busy',
  /** ffmpeg 一键安装：缺失时主进程自动下载便携版到应用私有目录（win 自动，mac/linux 引导） */
  FFMPEG_INSTALL: 'ffmpeg:install',
  /** 主进程推送：ffmpeg 一键安装进度（下载 / 解压阶段） */
  FFMPEG_INSTALL_PROGRESS: 'ffmpeg:install-progress',
  /** 查询 ffmpeg/ffprobe 运行时状态（安装包不再内置，设置页按需下载引导用） */
  FFMPEG_STATUS: 'ffmpeg:status',
  /** 人声 / 伴奏分离（内置 ffmpeg 中置声道或配置的第三方服务） */
  AUDIO_SEPARATE: 'audio:separate',
  /** 将选中资产的原始媒体文件复制到系统剪贴板 */
  ASSET_COPY_ORIGINAL_FILES: 'asset:copy-original-files',
  /** 主进程写系统剪贴板文本（脱离主窗口的弹窗无文档焦点时 navigator.clipboard 不可用） */
  CLIPBOARD_WRITE_TEXT: 'clipboard:write-text',
  /** 可玩 HTML 沙盒：登记文档并返回 studio-gameplay:// URL（绕过主窗口 CSP） */
  GAMEPLAY_OPEN_DOCUMENT: 'gameplay:open-document',
  GAMEPLAY_RELEASE_DOCUMENT: 'gameplay:release-document',
  GAME_WORKSPACE_INSPECT: 'game-workspace:inspect',
  GAME_WORKSPACE_READ: 'game-workspace:read',
  GAME_WORKSPACE_EXPORT: 'game-workspace:export',
  GAME_WORKSPACE_CREATE: 'game-workspace:create',
  GAME_WORKSPACE_BUILD: 'game-workspace:build',
  GAME_WORKSPACE_JOB: 'game-workspace:job',
  GAME_STUDIO: 'game-workspace:studio',
  GAME_AGENT_DESK: 'game-workspace:agent-desk',
  GAME_VERSIONS: 'game-workspace:versions',
  /** 游戏资产包：直接同步写入外部 Godot 4 / Unity 工程本地目录（保留已有 Unity .meta GUID） */
  GAME_ENGINE_SYNC_BUNDLE: 'game-engine:sync-bundle',
  ASSET_FIND_REFERENCES: 'asset:find-references',

  ASSET_PACKAGE_EXPORT: 'asset-package:export',
  ASSET_PACKAGE_IMPORT: 'asset-package:import',
  ASSET_PACKAGE_PREVIEW: 'asset-package:preview',

  // Asset folders
  FOLDER_LIST: 'folder:list',
  FOLDER_CREATE: 'folder:create',
  FOLDER_RENAME: 'folder:rename',
  FOLDER_DELETE: 'folder:delete',
  FOLDER_MOVE: 'folder:move',

  // Generation
  GEN_TEXT: 'gen:text',
  /** OpenRouter Decisions API：noul / choice / score 结构化判定 */
  GEN_DECISIONS: 'gen:decisions',
  GEN_IMAGE: 'gen:image',
  GEN_VIDEO: 'gen:video',
  GEN_SPEECH: 'gen:speech',
  /**
   * 音效生成（ElevenLabs /v1/sound-generation）。
   * 与 GEN_MUSIC 分开：音效端点只吃一段描述 + 循环开关，没有歌词 / 段落结构。
   */
  GEN_SOUND_EFFECT: 'gen:sfx',
  /**
   * 音色 id → 展示名（设置页拉目录时一并取回）。
   * 有些供应商的音色是不透明 id（ElevenLabs），不取名字选择器只能显示乱码般的 id。
   */
  LIST_SPEECH_VOICE_LABELS: 'models:voice-labels',
  /**
   * 音频模态的全量模型（TTS + 转写 + 音乐）。
   * ElevenLabs 的 /v1/models 混着三类，声音节点只要 TTS，而 BGM / 转写需要另外两类，
   * 所以设置页勾选时用这个入口把全部能力写进目录快照。
   */
  LIST_ALL_AUDIO_MODELS: 'models:audio-all',
  GEN_MUSIC: 'gen:music',
  GEN_MODEL3D: 'gen:model3d',
  /** 空间世界生成（World Labs Marble）：异步 operation 轮询，产物为世界网格 GLB */
  GEN_SPATIAL_WORLD: 'gen:world',
  /** 空间世界导出（World Labs `worlds/{id}:export`）：HQ 网格 / PLY 泼溅 */
  GEN_SPATIAL_WORLD_EXPORT: 'gen:world-export',
  /**
   * 找回某个节点产出的世界 id：记录里没存住时，拿 operation id 重新轮询一次上游。
   * 世界生成的积分已经花过，不该因为一个字段没落盘就逼用户重新生成。
   */
  GEN_SPATIAL_WORLD_RECOVER_ID: 'gen:world-recover-id',
  RIG_MODEL3D: 'gen:model3d-rig',
  SEGMENT_MODEL3D: 'gen:model3d-segment',
  /** Tripo 网格后处理 / 骨骼动画：部件补全 / 重拓扑 / 绑骨检查 / 动画重定向 */
  POST_PROCESS_MODEL3D: 'gen:model3d-post',
  /** 3D 重定向的可选动画列表（Meshy 动作库） */
  LIST_MODEL3D_ANIMATIONS: 'gen:model3d-animations',
  /** AI 自由构图：仅规划预览，不落盘 */
  GEN_AI_WORKFLOW_PLAN: 'gen:ai-workflow-plan',
  /** AI 自由构图：确认 GraphPlan 后落盘 */
  GEN_AI_WORKFLOW_COMMIT: 'gen:ai-workflow-commit',
  /** 持久化视频任务列表 */
  VIDEO_JOB_LIST: 'video-job:list',
  VIDEO_JOB_GET: 'video-job:get',
  VIDEO_JOB_CANCEL: 'video-job:cancel',
  /** 主进程推送：视频任务状态变更 */
  VIDEO_JOB_UPDATED: 'video-job:updated',

  // Model catalog
  MODELS_LIST: 'models:list',
  /** 主进程 Cordis 已装载的提供商 kind 目录 */
  PROVIDERS_LIST_KINDS: 'providers:list-kinds',
  /** 主进程 Cordis 已装载的对象存储 kind 目录 */
  OBJECT_STORAGE_LIST_KINDS: 'object-storage:list-kinds',

  // Settings
  SETTINGS_GET: 'settings:get',
  BOT_CHANNELS_GET: 'bots:channels:get',
  BOT_CHANNELS_SAVE: 'bots:channels:save',
  BOT_CHANNEL_TEST: 'bots:channel:test',
  BOT_REMOTE_GET: 'bots:remote:get',
  BOT_REMOTE_SAVE: 'bots:remote:save',
  BOT_NOTIFICATION_TEST: 'bots:notification:test',
  BOT_BIND_START: 'bots:bind-start',
  BOT_BIND_GET: 'bots:bind-get',
  BOT_BIND_CANCEL: 'bots:bind-cancel',
  BOT_COMMAND: 'bots:command',
  BOT_REPLY: 'bots:reply',
  BOT_MESSAGES_GET: 'bots:messages:get',
  BOT_MESSAGES_CLEAR: 'bots:messages:clear',
  BOT_MESSAGES_CHANGED: 'bots:messages:changed',
  SETTINGS_SET: 'settings:set',
  /**
   * 主进程推送：设置已保存（**广播给所有窗口**）。
   *
   * 插件市场是**独立窗口**，它改设置时主窗口并不知道 —— 而编辑器偏好与生成模型下拉
   * 都是按窗口缓存的（`applyEditorPreferences` / `invalidateGenerateModelSettingsCache`）。
   * 缺这条广播时，主窗口会一直用旧值。
   */
  SETTINGS_UPDATED: 'settings:updated',
  /** 测试指定 search provider 的连通性（凭鉴权探测；返回断言结果） */
  SEARCH_TEST_CONNECTION: 'search:test-connection',
  /** 打开插件市场窗口（单例：已开着则聚焦，不叠加） */
  MARKETPLACE_OPEN_WINDOW: 'marketplace:open-window',
  /**
   * 探测一个**外部** MCP 服务：连一次、取回工具清单。
   *
   * 用于「添加服务」的预检与卡片上的「测试连接」—— 不预检就保存，用户只会在
   * 下次对话里看到「工具没出现」，而原因（地址错 / 401 / 命令不存在）在这一层才知道。
   * 有意**不落盘**：探测只读入参，设置由渲染层经 `setSettings` 保存。
   */
  MCP_EXTERNAL_PROBE: 'mcp:external-probe',
  /**
   * 技能市场：拉取远端目录。
   *
   * 失败返回 `ok:false` + reasonKey，**不抛异常** —— 断网是常态，界面需要把原因渲染在
   * 卡片区，并在有磁盘缓存时提示「离线，数据可能过期」。
   */
  SKILL_MARKET_FETCH: 'skill-market:fetch',
  /** 拉某条技能/工作流包的封面（主进程转 data URL：渲染层 CSP 不允许 https 图片直连） */
  SKILL_MARKET_COVER: 'skill-market:cover',
  /** 安装（或更新）一条技能与工作流包 */
  SKILL_MARKET_INSTALL: 'skill-market:install',
  /** 卸载 */
  SKILL_MARKET_UNINSTALL: 'skill-market:uninstall',
  /** 已安装清单（含版本，界面据此显示「已安装 / 可更新」） */
  SKILL_MARKET_INSTALLED: 'skill-market:installed',
  /** 读取已安装工作流的 plan（「使用」时物化） */
  SKILL_MARKET_BUNDLE: 'skill-market:bundle',

  // Local vision (YOLO): onnxruntime 本地推理，数据不出机
  YOLO_STATUS: 'yolo:status',
  YOLO_DETECT: 'yolo:detect',
  YOLO_SEGMENT: 'yolo:segment',
  YOLO_POSE: 'yolo:pose',
  /** 人脸关键点（两段式：BlazeFace 检测器 + FaceMesh 468 点），返回 canonical-68 映射 */
  YOLO_FACE: 'yolo:face',
  YOLO_OPEN_MODEL_DIR: 'yolo:open-model-dir',
  /** 官方模型下载目录（detect/segment/pose × s/m/l/x） */
  YOLO_MODEL_CATALOG: 'yolo:model-catalog',
  /** 下载目录模型到模型目录（单任务；成功后 yolo:status 即时可见） */
  YOLO_MODEL_DOWNLOAD: 'yolo:model-download',
  /** 取消进行中的模型下载 */
  YOLO_MODEL_DOWNLOAD_CANCEL: 'yolo:model-download-cancel',
  /** 主进程推送：模型下载实时进度 */
  YOLO_MODEL_DOWNLOAD_PROGRESS: 'yolo:model-download-progress',
  /** 删除模型目录中的某 .onnx（内置随包模型删除后不会被自动复活） */
  YOLO_MODEL_DELETE: 'yolo:model-delete',
  /** 弹系统目录选择器挑选模型目录（不落设置，返回空表示取消） */
  YOLO_MODEL_DIR_CHOOSE: 'yolo:model-dir-choose',
  /** 立即把模型目录写入持久化设置（空字符串 = 恢复默认；随后 yolo:status 即按新目录扫描） */
  YOLO_MODEL_DIR_SET: 'yolo:model-dir-set',

  // Local speech-to-text (Whisper / whisper.cpp)
  WHISPER_STATUS: 'whisper:status',
  WHISPER_INSTALL: 'whisper:install',
  WHISPER_INSTALL_PROGRESS: 'whisper:install-progress',
  WHISPER_MODEL_CATALOG: 'whisper:model-catalog',
  WHISPER_MODEL_DOWNLOAD: 'whisper:model-download',
  WHISPER_MODEL_DOWNLOAD_CANCEL: 'whisper:model-download-cancel',
  WHISPER_MODEL_DOWNLOAD_PROGRESS: 'whisper:model-download-progress',
  WHISPER_MODEL_DELETE: 'whisper:model-delete',
  WHISPER_OPEN_MODEL_DIR: 'whisper:open-model-dir',

  // App version & updates
  APP_GET_VERSION: 'app:get-version',
  UPDATE_CHECK: 'update:check',
  UPDATE_INSTALL: 'update:install',
  /** 主进程推送：更新状态 */
  UPDATE_EVENT: 'update:event',

  // Editor autosave shadow documents
  AUTOSAVE_WRITE: 'autosave:write',
  AUTOSAVE_LIST: 'autosave:list',
  AUTOSAVE_READ: 'autosave:read',
  AUTOSAVE_DISCARD: 'autosave:discard',

  // Declarative external extensions
  PLUGIN_LIST: 'plugin:list',

  /** 将图执行产物 dataUrl 写入图片输出目录（默认 Output/images） */
  GRAPH_SAVE_RUN_MEDIA: 'graph:save-run-media',
  /** 将图执行产物文本写入剧本输出目录（默认 Assets/{资产名}/Texts） */
  GRAPH_SAVE_RUN_TEXT: 'graph:save-run-text',
  /** 读取工程内相对路径文本文件（agent-state.json 等） */
  PROJECT_READ_FILE: 'project:read-file',
  /** 写入工程内相对路径文本文件（agent-state.json 等） */
  PROJECT_WRITE_FILE: 'project:write-file',
  /**
   * 检查工程内相对路径文件是否存在：保存资产前的 pre-check，避免源文件已被外部删除时
   * 走到 saveProjectAsset 才抛 fs.fileNotFound；越界路径同样视为不存在。
   */
  PROJECT_FILE_EXISTS: 'project:file-exists',
  /** 删除图执行产物及对应缩略图（允许的图片输出目录内） */
  GRAPH_DELETE_RUN_MEDIA: 'graph:delete-run-media',
  /** 用工程内相对路径媒体挂到资产上 */
  ASSET_ATTACH_RELATIVE: 'asset:attach-relative',
  /** 将工程内文件（如 Cache 生成产物）复制到资产库并登记为资产 */
  ASSET_SAVE_PROJECT_FILE: 'asset:save-project-file',
  /** 将工程内媒体读成 data URL（视频/音频参考等） */
  ASSET_MEDIA_DATA_URL: 'asset:media-data-url',
  /** 将工程内参考视频上传到对象存储并返回可访问 URL */
  OBJECT_STORAGE_UPLOAD_MEDIA: 'object-storage:upload-media',

  // Save arbitrary text to a user-chosen path
  DIALOG_SAVE_TEXT_FILE: 'dialog:save-text-file',
  // Save binary (e.g. video) to a user-chosen path
  DIALOG_SAVE_BINARY_FILE: 'dialog:save-binary-file',
  /** 选择目录后批量写入多个二进制文件 */
  DIALOG_SAVE_BINARY_FILES_TO_DIRECTORY: 'dialog:save-binary-files-to-directory',

  /** 成片时间线导出 */
  TIMELINE_EXPORT: 'timeline:export',
  /** 主进程推送：成片导出进度 0~1 */
  TIMELINE_EXPORT_PROGRESS: 'timeline:export-progress',
  /** 转场窗口 ffmpeg 微渲染（编辑器预览：预览=导出的同一条 xfade 流水线） */
  TIMELINE_TRANSITION_PREVIEW: 'timeline:transition-preview',
  /** 音频转写（语音识别）：配音/音频文件 → 带时间戳文本 */
  TRANSCRIBE_AUDIO: 'transcribe:audio',
  SEMANTIC_ANALYZE: 'semantic:analyze',
  SEMANTIC_LOAD_EVIDENCE: 'semantic:loadEvidence',
  SEMANTIC_LOAD_TIMELINE: 'semantic:loadTimeline',
  SEMANTIC_SAVE_TIMELINE: 'semantic:saveTimeline',
  /** 语义重建：把生成的镜头片段接成成片（拼接 + 混原音轨 + 烧转写字幕） */
  SEMANTIC_REBUILD: 'semantic:rebuild',

  // 应用界面录制：把「界面上的操作过程」录成视频，供教学视频合成使用。
  // 应用此前没有任何屏幕/窗口录制能力（desktopCapturer 零出现），这一段是教学视频唯一缺的素材来源。
  /** 开始录制应用窗口 */
  SCREEN_RECORD_START: 'screen-record:start',
  /** 推进到下一步（HUD 标题/高亮/合成光标，并记下权威时间戳） */
  SCREEN_RECORD_STEP: 'screen-record:step',
  /** 结束录制：编码为 MP4，落盘 Cache/Videos（不自动进资产库） */
  SCREEN_RECORD_STOP: 'screen-record:stop',
  /** 当前录制状态（是否在录、已录帧数、步骤时间戳） */
  SCREEN_RECORD_STATUS: 'screen-record:status',
  /** 主进程推送：HUD 状态（录制中角标 / 步骤标题 / 高亮框 / 合成光标） */
  SCREEN_RECORD_HUD: 'screen-record:hud',

  /** 广告变体：导出入选单元格的生成图到用户选择目录 */
  AD_VARIANT_EXPORT: 'ad-variant:export',

  /** 主进程推送：资产已写入（多窗口同步） */
  ASSET_UPDATED: 'asset:updated',

  /** 主进程推送：资产已从资产库移除（多窗口同步，载荷为 `{ id, path }`）。
   *  id 方便订阅方按引用收尾（关编辑器面板 / 内存 cache），path 方便按目标文件路径
   *  反查哪些对话产物卡源自此资产（让「已保存」状态可以及时回退）。 */
  ASSET_REMOVED: 'asset:removed',

  /** 主进程推送：资产库文件夹已变化（多窗口同步，载荷为空） */
  FOLDERS_UPDATED: 'folders:updated',

  /** MCP：主进程派发工作流运行请求（main → 渲染层） */
  MCP_TASK_RUN: 'mcp:task-run',
  /** MCP：workflow_commit 落盘后请求渲染层打开宿主资产编辑器 */
  MCP_WORKFLOW_FOCUS: 'mcp:workflow-focus',
  /** MCP：渲染层回报任务受理 / 终态（渲染层 → 主进程） */
  MCP_TASK_REPORT: 'mcp:task-report',
  /** 对话一句话游戏卡「运行」按钮：按资产 id 派发整图运行（与 task_run 同一条执行 / 回报通道） */
  GAME_ONE_SENTENCE_RUN: 'game:one-sentence-run',
  /** MCP：主进程派发图编辑操作批（main → 渲染层） */
  MCP_GRAPH_EDIT: 'mcp:graph-edit',
  /** MCP：渲染层回报图编辑结果（渲染层 → 主进程） */
  MCP_GRAPH_EDIT_RESULT: 'mcp:graph-edit-result',
  /** MCP：主进程派发单枚图标精修回炉（main → 渲染层） */
  MCP_GRAPH_ICON_REFINE: 'mcp:graph-icon-refine',
  /** MCP：渲染层回报精修回炉结果（渲染层 → 主进程） */
  MCP_GRAPH_ICON_REFINE_RESULT: 'mcp:graph-icon-refine-result',
  /** MCP：主进程派发渲染层能力作业（Spine 导出 / UI 部件提取等需 canvas 与界面上下文的工具，main → 渲染层） */
  MCP_RENDER_JOB: 'mcp:render-job',
  /** MCP：渲染层回报能力作业结果（渲染层 → 主进程） */
  MCP_RENDER_JOB_RESULT: 'mcp:render-job-result',
  /** MCP：渲染层查询工具服务状态（端口 / token / 接入命令，设置界面展示） */
  MCP_GET_INFO: 'mcp:get-info',
  /** MCP：设置界面应用端口 / 重置 token 修改并重启工具服务 */
  MCP_RESTART: 'mcp:restart',
  /** MCP：查询 stdio→HTTP 桥（blender-mcp 等第三方 stdio MCP server）当前状态 */
  MCP_BLENDER_GET_INFO: 'mcp:blender-get-info',
  /** MCP：应用 blender addon 连接配置并重连 */
  MCP_BLENDER_RESTART: 'mcp:blender-restart',
  /** MCP：UI 直接调用一个 Blender 工具（限于 BLENDER_TOOLS 内已登记工具） */
  MCP_BLENDER_RUN_TOOL: 'mcp:blender-run-tool',
  /** Blender：3D 白模预演渲染（建白模场景 → 逐镜渲染 MP4/PNG） */
  BLENDER_PREVIZ_RENDER: 'blender-previz:render',
  /** MCP：主进程推送旁路生成活动（生成中 / 完成 / 失败，任务列表与执行日志可见） */
  MCP_ACTIVITY_UPDATED: 'mcp:activity-updated',
  /** MCP：主进程清空旁路生成活动（工程关闭时） */
  MCP_ACTIVITY_CLEARED: 'mcp:activity-cleared',
  /** MCP：主进程派发 agent 的 ask_user 提问（main → 渲染层，展示选项列表供用户选择） */
  MCP_ASK_USER: 'mcp:ask-user',
  /** MCP：渲染层回报用户对 ask_user 提问的选择（渲染层 → 主进程） */
  MCP_ASK_USER_RESPONSE: 'mcp:ask-user-response',
  /**
   * 审批：主进程派发 dsh 的沙箱升级审批请求（main → 渲染层，弹同意卡）。
   *
   * 与 ask_user 分成两条通道而不是复用一条：审批只有「放行一次 / 拒绝」两种决定、
   * 且必须是**一次性**授权，混进 ask_user 的自由文本选项里迟早会被当成可持久化的偏好。
   */
  MCP_APPROVAL_REQUEST: 'mcp:approval-request',
  /** 审批：渲染层回报用户的决定（渲染层 → 主进程，写入回答文件） */
  MCP_APPROVAL_RESPONSE: 'mcp:approval-response',
  /** MCP：渲染层查询当前旁路生成活动列表 */
  MCP_ACTIVITY_LIST: 'mcp:activity-list',
  /** Harness：查询 DeepSeek Harness (dsh) 接入状态（Node / dsh / MCP / 密钥） */
  HARNESS_STATUS: 'harness:status',
  AGENT_CATALOG: 'harness:agent-catalog',
  AGENT_MODELS: 'harness:agent-models',
  AGENT_ACCOUNT_STATUS: 'harness:agent-account-status',
  AGENT_LOGIN: 'harness:agent-login',
  WORKFLOW_CONTROL: 'harness:workflow-control',
  /** Harness：运行一次对话任务（main 进程 spawn dsh） */
  HARNESS_RUN: 'harness:run',
  /** Harness：排队并等到本轮 dsh 结束（图节点 Cook） */
  HARNESS_RUN_WAIT: 'harness:run-wait',
  /** Harness：中止当前任务 */
  HARNESS_ABORT: 'harness:abort',
  /** Harness：闲时预热常驻 dsh（Chat 面板打开时） */
  HARNESS_PREWARM: 'harness:prewarm',
  /** 图节点：准备 Blender dsh 作业目录 */
  BLENDER_DSH_PREPARE: 'blender-dsh:prepare',
  /** 图节点：对人形蒙皮跑硬 QA（不导出） */
  BLENDER_DSH_EVALUATE: 'blender-dsh:evaluate',
  /** 图节点：验收导出并落入 Cache/Models */
  BLENDER_DSH_FINALIZE: 'blender-dsh:finalize',
  /** 图节点：清理作业目录 */
  BLENDER_DSH_CLEANUP: 'blender-dsh:cleanup',
  /**
   * 可玩 HTML：npm + node build.mjs 构建并内联单文件。
   * 游戏生成已改由 AI 对话面板驱动（MCP gameplay_*）；这条通道只剩兼容层的
   * `asset.gamePlay` 节点 cook 既有工程在用。
   */
  GAMEPLAY_BUILD: 'gameplay:build',
  /** Harness：删除会话在磁盘上的持久化记录（对应前端 ChatSession.id） */
  HARNESS_DELETE_SESSION: 'harness:delete-session',
  /** Harness：将会话日志（含子代理日志与附件）打包导出为 ZIP */
  HARNESS_EXPORT_SESSION: 'harness:export-session',
  /** Harness：将会话历史回滚或分叉到前 N 轮检查点 */
  HARNESS_REWIND_SESSION: 'harness:rewind-session',
  /** Harness：跨持久化会话全文搜索消息与工具输出 */
  HARNESS_SEARCH_SESSIONS: 'harness:search-sessions',
  /** Harness：控制当前会话长程目标（暂停 / 恢复 / 清除） */
  HARNESS_CONTROL_GOAL: 'harness:control-goal',
  HARNESS_RSI_LIBRARY: 'harness:rsi-library',
  /** Harness：取消当前会话的一条定时提醒 */
  HARNESS_DELETE_SCHEDULE: 'harness:delete-schedule',
  /** Harness：打开或定位 present 交付产物文件 */
  HARNESS_OPEN_FILE: 'harness:open-file',
  HARNESS_LIST_FILES: 'harness:list-files',
  /** Harness：盘中实时转向（向当前正在运行的 Turn / 子代理立即注入纠偏指令，无需打断重跑） */
  HARNESS_STEER: 'harness:steer',
  /** Harness：实时切换当前常驻会话的沙箱受限模式（workspace-write ↔ danger-full-access） */
  HARNESS_SET_SANDBOX_MODE: 'harness:set-sandbox-mode',
  /** Harness：画布 / 异步作业响应式事件触发器（节点报错诊断、渲染完成接力） */
  HARNESS_CANVAS_EVENT: 'harness:canvas-event',
  /** Git：采集工程当前变更（对话「变更预览」用；只读，不写仓库） */
  GIT_STATUS: 'git:status',
  SESSION_WORKTREE: 'git:session-worktree',
  /** Git：读取单文件统一 diff（未跟踪文件返回主进程合成的新增全文） */
  GIT_FILE_DIFF: 'git:file-diff',
  /** 工程：扫描本轮直接落盘的产物（`Output/` / `Cache/` 下的媒体，对话产物卡用；只读） */
  PROJECT_SCAN_OUTPUTS: 'project:scan-outputs',
  /** Harness：查询 dsh 自定义技能目录信息（路径 / 文件清单） */
  SKILLS_GET_INFO: 'skills:get-info',
  /** Harness：在系统文件管理器中打开 dsh 自定义技能目录 */
  SKILLS_OPEN_DIR: 'skills:open-dir',
  /** Harness：写入一个示例 SKILL.md 模板（同名已存在则跳过） */
  SKILLS_WRITE_TEMPLATE: 'skills:write-template',
  /** Skills：查询本次会话可用的技能清单（含完整 Claude Code 元数据） */
  SKILLS_GET_SESSION: 'skills:get-session',
  /** Skills：探测 GitHub 仓库或子目录中的 Claude Code 技能清单 */
  SKILLS_INSPECT_GITHUB: 'skills:inspect-github',
  /** Skills：从 GitHub 仓库直接下载并安装 Claude Code 技能 */
  SKILLS_INSTALL_GITHUB: 'skills:install-github',
  /** Skills：卸载已安装的技能（目录型或单文件） */
  SKILLS_UNINSTALL: 'skills:uninstall',
  /** Harness：任务事件流（main → 渲染层，assistant / status / tool / done / error） */
  HARNESS_EVENT: 'harness:event'
} as const

export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels]

export interface CreateProjectInput {
  name: string
  parentDir: string
}

export interface OpenProjectResult {
  rootPath: string
  config: ProjectConfig
  assets: AssetInfo[]
  folders: AssetFolder[]
}

export interface ImportAssetsInput {
  filePaths: string[]
  folderId?: string | null
  /**
   * 导入作业 id（渲染层生成）。给了就为该作业推送
   * `ASSET_IMPORT_PROGRESS` 进度事件，多窗口/多作业互不串台。
   */
  jobId?: string
}

/** 主进程推送：资产导入进度（拖入文件夹时按文件推进） */
export interface AssetImportProgress {
  /** 与 `ImportAssetsInput.jobId` 对应 */
  jobId: string
  /** scan = 还在统计待导入文件（`total` 未知），import = 逐文件导入中 */
  phase: 'scan' | 'import'
  /** 已处理文件数（含导入失败的） */
  processed: number
  /** 待导入文件总数；0 表示总数未知 */
  total: number
  /** 当前处理的文件名（import 阶段） */
  currentFile?: string
}

/**
 * 拖入目录的导入汇总：目录本身先按源目录结构镜像成资产目录，
 * 再把支持的媒体文件逐个登记为资产。
 */
export interface ImportedFolderSummary {
  /** 被拖入的源目录绝对路径 */
  sourcePath: string
  /** 资产库中镜像出的顶层目录名（与已有同名目录合并复用） */
  folderName: string
  /** 顶层目录 id；目录内没有任何可导入文件时为 null */
  folderId: string | null
  /** 成功导入的文件数 */
  importedCount: number
  /** 因扩展名不支持而跳过的文件数（隐藏项不计） */
  unsupportedCount: number
  /** 目录内的 `.aipackage` 资产包数（不在目录导入里处理，需单独拖入） */
  packageCount: number
  /** 因权限等原因读取失败的条目数 */
  unreadableCount: number
  /** 命中单次导入的文件数上限，未导入目录内全部文件 */
  truncated: boolean
}

export interface ImportAssetsResult {
  imported: AssetInfo[]
  skipped: { path: string; reason: string }[]
  /** 仅当入参含目录路径时出现 */
  folders?: ImportedFolderSummary[]
}

export interface ReimportAssetsInput {
  assetIds: string[]
  /** 若提供，优先修复该目录子树下的 `.folder.json` / 孤儿媒体元数据（可无资产） */
  folderId?: string | null
}

export interface ReimportAssetsResult {
  reimported: AssetInfo[]
  skipped: { id: string; name: string; reason: string }[]
  /** 修复后的完整目录列表 */
  folders: AssetFolder[]
}

export interface CreateAssetInput {
  type: AssetType
  name?: string
  folderId?: string | null
  prompt?: string
  notes?: string
  genParams?: Record<string, unknown>
  /** 脚本资产：为 true 时不自动创建首个分镜（由草稿保存流程写入） */
}

/** AI 自由构图：规划输入（可含图/视频默认模型与预设骨架） */
export interface PlanAiWorkflowInput {
  prompt: string
  model?: string
  providerInstanceId?: string
  textModel?: string
  textProviderInstanceId?: string
  imageModel?: string
  imageProviderInstanceId?: string
  videoModel?: string
  videoProviderInstanceId?: string
  /** 统一宽高比：写入所有图片/视频生成节点 */
  generateAspectRatio?: string
  presetId?: string
  /** true：只用预设固化拓扑，不调用文本模型 */
  useSeedOnly?: boolean
  seedPlan?: {
    title?: string
    nodes: Array<{
      key: string
      typeId: string
      title?: string
      params?: Record<string, unknown>
    }>
    edges: Array<{
      from: string
      to: string
      fromPort?: string
      toPort?: string
    }>
  }
}

export interface GraphPlanPreviewDto {
  title: string
  nodes: Array<{ key: string; typeId: string; title: string }>
  edges: Array<{ from: string; to: string; fromPort?: string; toPort?: string }>
}

/** AI 规划时的模型调用明细（写入执行日志） */
export interface PlanAiWorkflowApiCall {
  model: string
  request: {
    prompt?: string
    system?: string
    model?: string
    providerInstanceId?: string
  }
  response?: {
    text?: string
    model?: string
  }
  error?: string
  startedAt: number
  durationMs: number
}

export interface PlanAiWorkflowResult {
  ok: boolean
  plan?: PlanAiWorkflowInput['seedPlan'] & { title?: string }
  title?: string
  preview?: GraphPlanPreviewDto
  warnings: string[]
  error?: string
  /** 本次规划发起的模型调用（含重试）；模板直出时为空 */
  apiCalls?: PlanAiWorkflowApiCall[]
}

export interface CommitAiWorkflowInput {
  plan: NonNullable<PlanAiWorkflowResult['plan']>
  folderId?: string | null
  /** 资产显示名；缺省用计划 title */
  name?: string
  textModel?: string
  textProviderInstanceId?: string
  imageModel?: string
  imageProviderInstanceId?: string
  videoModel?: string
  videoProviderInstanceId?: string
  /** 统一宽高比：写入所有图片/视频生成节点 */
  generateAspectRatio?: string
}

export interface CommitAiWorkflowResult {
  ok: boolean
  assetId?: string
  title?: string
  warnings: string[]
  error?: string
}

export interface CreateFolderInput {
  name?: string
  parentId?: string | null
}

/** 删除目录：默认上移内容；deleteContents 则连同资产一并删除 */
export interface DeleteFolderInput {
  folderId: string
  mode?: 'hoist' | 'deleteContents'
}

/** 移动目录到另一父目录；省略/传 null newParentId 表示移回资产库根目录 */
export interface MoveFolderInput {
  folderId: string
  newParentId?: string | null
}

export interface AttachAssetFileInput {
  assetId: string
  filePath: string
}

/** 写回剧本等文本旁挂文件 */
export interface WriteAssetTextInput {
  assetId: string
  content: string
}

/** 把渲染层拍好的 3D 预览图落到工程 thumbs */
export interface SaveModelThumbnailInput {
  sourceRelativePath: string
  dataUrl: string
}

/** MCP：主进程 → 渲染层，请求运行宿主资产工作流或画布指定节点 */
export interface McpTaskRunPayload {
  mcpTaskId: string
  assetId: string
  /** Only @agent requests require a matching project and a live, active canvas. */
  canvasAgentRoot?: string
  /** 可选：指定要运行的画布节点 id 列表（缺省自动运行最近编辑节点或全图汇点） */
  nodeIds?: string[]
  /** 可选：发起本次画布运行的 AI 对话会话 ID（会话结束或中止时定向收敛孤儿运行态） */
  sessionId?: string
  /** 可选：允许在发起会话正常结束后继续后台运行（如一句话生成游戏卡自动运行） */
  keepAliveAfterSessionEnd?: boolean
}

/** MCP：主进程 → 渲染层，workflow_commit 后打开工作流资产 */
export interface McpWorkflowFocusPayload {
  assetId: string
}

export type McpTaskReportPhase = 'accepted' | 'finished' | 'failed'

/** MCP：渲染层 → 主进程，回报受理与终态（含图任务 id 供界面查看） */
export interface McpTaskReportPayload {
  mcpTaskId: string
  phase: McpTaskReportPhase
  taskId?: string
  status?: 'done' | 'error' | 'stopped'
  error?: string
  /**
   * 终态时本轮图产出的媒体相对路径（作品级优先，如 GIF / 拼版 / 成片）。
   * 主进程据此把活动收尾成可预览产物，对话流与任务列表随即出资产卡。
   */
  relativePaths?: string[]
  /** 发起该画布运行任务的对话会话 ID（主进程结算时补齐） */
  sessionId?: string
}

/**
 * MCP：旁路活动类型（generate_* 直接生成、graph_icon_refine 单枚回炉、task_run 工作流运行、
 * asset_import 批量导入等）。活动是会话流产物卡的唯一来源：只有这些工具回报的相对路径
 * 能让对话流出现可预览的资产卡，Agent 经原生工具直接落盘的文件不在其中。
 */
export type McpActivityTool =
  | 'generate_image'
  | 'generate_video'
  | 'generate_speech'
  /** 多说话人对话（ElevenLabs Text to Dialogue）：一次合成整段对白 */
  | 'generate_dialogue'
  /** 音效生成（ElevenLabs `POST /v1/sound-generation`）：描述声音本身，不是台词 */
  | 'generate_sound_effect'
  | 'generate_music'
  | 'generate_model3d'
  /** 3D 骨骼蒙皮（云端 Rigging API：Meshy / Tripo） */
  | 'rig_model3d'
  /** 3D 模型拆分（网格分割 / 智能分割） */
  | 'segment_model3d'
  /** 3D 加工（补全 / 重拓扑 / 绑骨检查 / 重定向 / 格式转换 / 贴图） */
  | 'post_process_model3d'
  /** 空间世界生成（World Labs Marble）：文/图生世界，产物同 3D 走 GLB */
  | 'generate_world'
  /** 空间世界导出：把世界导成可编排网格（GLB）或 PLY 泼溅 */
  | 'export_spatial_world'
  /** OpenRouter 决策模型：noul / choice / score 结构化判定 */
  | 'decide'
  | 'graph_icon_refine'
  | 'task_run'
  | 'asset_import'
  | 'blender_export'
  /** 可玩 HTML：宿主 cook 一个纯 Node/esbuild 游戏工程（对话路径的产物卡来源） */
  | 'gameplay_build'
  /** 应用界面录制结束：MP4 落 Cache/Videos，对话流出预览卡 */
  | 'screen_record_stop'
  /** 教学视频一键合成：旁白 + 字幕 + 导出 Cache/Videos */
  | 'tutorial_compose'
  /** 在线技能检索与 GitHub / 技能市场安装管理 */
  | 'skill_search'
  | 'skill_install'
  | 'skill_uninstall'
  /** 一句话生成游戏：建好「生图 → 抠图 → 关卡 / 音频 → 可玩沙盒」子图（对话一句话游戏卡来源） */
  | 'game_one_sentence_create'

export type McpActivityStatus = 'running' | 'done' | 'error'

/** 对话「一句话游戏卡」展示所需的规格摘要（随 game_one_sentence_create 活动下发） */
export interface OneSentenceGameCardInfo {
  assetId: string
  title: string
  genre: string
  camera: string
  difficulty: string
  artStyle: string
  audioSfx: 'ai' | 'procedural'
  audioBgm: 'ai' | 'procedural'
  scopeNotes: string[]
  /** 本次是否已按用户设置自动派发整图运行 */
  autoRun: boolean
  mcpTaskId?: string
}

/** MCP：一次旁路生成活动的界面可见记录（主进程维护，事件推送给渲染层） */
export interface McpActivity {
  id: string
  tool: McpActivityTool
  title: string
  model?: string
  /** 运行中补充说明（各工具自定义，如精修的修正点）；界面优先于 model 展示 */
  detail?: string
  status: McpActivityStatus
  startedAt: number
  finishedAt?: number
  assetId?: string
  relativePath?: string
  /** 一次运行产出多件媒体时的完整清单（relativePath 为其中首条，兼容单产物消费方） */
  relativePaths?: string[]
  /**
   * 与**主产物同批**、应折叠进同一张对话卡的产物。
   *
   * 与 `relativePaths` 的区别是「是不是独立作品」：GIF 与成片是两件作品（各出一张卡），
   * 而世界生成随包返回的高斯泼溅 / 360 全景是**主产物的附件**（同一件作品的一部分），
   * 该收在同一张卡里。卡上的预览仍取 `relativePath`。
   */
  relatedPaths?: string[]
  error?: string
  /** 本次生成调用传入供应商的详细参数与结果摘要（终态时写入，桥接到执行日志 API 详情；id/ts 由日志会话生成） */
  apiCall?: Omit<GraphRunLogApiCall, 'id' | 'ts'>
  /** 仅 game_one_sentence_create：对话一句话游戏卡的规格摘要 */
  oneSentenceGame?: OneSentenceGameCardInfo
  /** 发起该活动的对话会话 ID（多会话并行时用于精确路由进度与产物卡片） */
  sessionId?: string
}

/** MCP：单条图编辑操作（见 shared/graph/mcpGraphEdit） */
export type McpGraphEditOp =
  | {
      op: 'node_upsert'
      nodeId?: string
      typeId: string
      title?: string
      params?: Record<string, unknown>
      x?: number
      y?: number
    }
  | {
      op: 'node_update'
      nodeId: string
      title?: string
      params?: Record<string, unknown>
    }
  | { op: 'node_delete'; nodeId: string }
  | {
      op: 'edge_connect'
      fromNodeId: string
      toNodeId: string
      fromPort?: string
      toPort?: string
    }
  | { op: 'edge_delete'; fromNodeId: string; toNodeId: string }
  | { op: 'node_select'; nodeId: string }

/** MCP：主进程 → 渲染层，请求对宿主资产图应用一批编辑操作 */
export interface McpGraphEditPayload {
  requestId: string
  assetId: string
  canvasAgentRoot?: string
  /** Snapshot the live graph without applying edits or opening an editor. */
  readGraph?: { includeParams: boolean; nodeIds: string[] }
  /** 可选：精确指定打开中的图宿主 hostId（如世界要素子图 `asset:<id>:element:characters`） */
  hostId?: string
  ops: McpGraphEditOp[]
  /** true：先打开该资产编辑器再改图，保证录屏/教学时画面可见 */
  openEditor?: boolean
  /** true：ops 应用后按连线拓扑自动布局（创建/串联节点后避免叠在一起） */
  autoLayout?: boolean
}

/** MCP：渲染层 → 主进程，图编辑结果 */
export interface McpGraphEditResultPayload {
  requestId: string
  ok: boolean
  assetId?: string
  graph?: Record<string, unknown>
  nodeIds?: string[]
  applied?: string[]
  warnings?: string[]
  error?: string
}

/** MCP：主进程 → 渲染层，请求对「整版切分 → 图标包」链路里的某一枚做精修回炉 */
export interface McpGraphIconRefinePayload {
  requestId: string
  assetId: string
  /** image.gridSplit 节点 id（要回炉的格位所在切分节点） */
  splitNodeId: string
  /** 格位 key，如 1-1 / 2-3 */
  cellKey: string
  /** 针对不满意点的修正说明（缺省按整版同规范重画） */
  hint?: string
  /** 完整生图指令（覆盖默认指令与 hint） */
  prompt?: string
  /** 默认生图指令语言（缺省 zh） */
  locale?: 'zh' | 'en'
  /** 完成后是否重跑同源打包节点（缺省 true） */
  repack?: boolean
}

/** MCP：渲染层 → 主进程，精修回炉结果 */
export interface McpGraphIconRefineResultPayload {
  requestId: string
  ok: boolean
  cellKey?: string
  name?: string
  packNodeId?: string
  /** 实际使用的生图指令 */
  prompt?: string
  /** 精修结果是否已由重跑打包节点顶替成图（repack 关闭或没跑成时为 false） */
  repacked?: boolean
  warning?: string
  error?: string
}

/** 渲染层能力作业清单（新增能力在此登记，主进程与渲染层共用同一份） */
export const MCP_RENDER_JOB_KINDS = [
  'stage2d-spine-export',
  'asset-qc',
  'svg-raster',
  'timeline-document-apply',
  'director-stage-read',
  'director-stage-edit',
  'game-tile-pbr-process'
] as const

/** 渲染层能力作业类型 */
export type McpRenderJobKind = (typeof MCP_RENDER_JOB_KINDS)[number]

/**
 * MCP：主进程 → 渲染层，派发一项「渲染层能力作业」。
 *
 * 有些工具只能跑在渲染层（要 canvas / 图片解码 / 界面上下文）：Spine 骨架包导出、
 * UI 部件提取等。这类能力不各开一条通道，统一走本作业通道——`kind` 决定执行哪项能力，
 * `args` 是该能力的入参，渲染层执行完经 `reportMcpRenderJob` 回包。
 */
export interface McpRenderJobPayload {
  jobId: string
  kind: McpRenderJobKind
  /** 能力入参（各 kind 自定结构，渲染层侧负责校验与兜底） */
  args: Record<string, unknown>
}

/** MCP：渲染层 → 主进程，能力作业结果 */
export interface McpRenderJobResultPayload {
  jobId: string
  ok: boolean
  /** ok=true 时的能力返回值（各 kind 自定结构） */
  result?: unknown
  error?: string
}

/** MCP：主进程 → 渲染层，agent 通过 ask_user 工具向用户提问（渲染层展示选项列表） */
export interface AskUserQuestion {
  requestId: string
  question: string
  /** Host-generated canvas change. Show literal arguments and only the supplied choices. */
  canvasApproval?: boolean
  /** Literal SSH command or diff. Require a per-operation decision. */
  sshApproval?: boolean
  /** 可选选项（建议 2–6 项）；缺省时渲染层提供默认按钮（继续 / 取消） */
  options?: string[]
  /** 附加说明（可选） */
  hint?: string
  /** 发起提问的对话会话 ID（多会话并行时用于精确插入对应会话） */
  sessionId?: string
}

/** MCP：渲染层 → 主进程，用户对 ask_user 提问的选择 */
export interface AskUserAnswer {
  requestId: string
  /** 用户选中的选项文本；用户取消 / 超时 / 会话已结束为 null */
  answer: string | null
  /**
   * 这条回答是用户在输入框里**自己写的**（而不是点了模型给的选项）。
   *
   * 用途只有一个但很关键：Plan 模式判断「是否取消」时换个口径 —— 选项文案是模型给的、
   * 词表可控，而自定义回答是任意句子，用宽松匹配会把「不要正面，要侧脸」这类正常回答
   * 误判成取消，于是写权限悄悄不放行，用户只看到「我明明答了，它却不动」。
   */
  fromCustom?: boolean
}

/**
 * 审批：渲染层 → 主进程，用户对一条 dsh 审批请求的决定。
 * 类型定义在 `./dshApproval`（与 dsh 侧插件共用的词表在那里，主进程与测试同一份实现）。
 */
export type { ApprovalAnswer, ApprovalDecision, ApprovalRequestView } from './dshApproval'

/** MCP：工具服务当前状态（设置界面展示接入信息用） */
export interface McpServerInfo {
  running: boolean
  /** 实际监听端口（应用在 43110–43119 中扫描） */
  port: number
  /** Bearer token；跨重启持久复用 */
  token: string
  /** 应用侧连接信息文件绝对路径（mcp.json，勿手改） */
  configPath: string
  /** 工具服务 HTTP 端点，如 http://127.0.0.1:43110/mcp */
  endpoint: string
  /** Blender 工具面当前状态；已禁用时为 null */
  blenderBridge: McpBlenderBridgeInfo | null
}

/**
 * MCP：Blender 工具面当前状态（设置面板展示）。
 *
 * 重写后不再有「桥进程 / 子进程 / 独立端口 / 独立 token」这些概念：Blender 工具面是主 MCP
 * 服务上的一个路径（`/mcp/blender`），执行侧直接以 TCP 连 Blender addon。因此这里描述的是
 * 「主服务挂载状态」+「addon 是否可达」两件事，而不是三层套娃各自的健康状况。
 */
export interface McpBlenderBridgeInfo {
  /** 设置面板是否启用 Blender 工具面 */
  enabled: boolean
  /** 是否已挂在运行中的主 MCP 服务上（enabled 且主服务在跑） */
  mounted: boolean
  /** Blender 工具面端点（如 http://127.0.0.1:43110/mcp/blender）；主服务未起为空串 */
  endpoint: string
  /** addon socket 主机 */
  serverHost: string
  /** addon socket 端口 */
  serverPort: number
  /** 历史字段：词法护栏已解除，归一化后恒为 false */
  safeMode: boolean
  /** 最近一次探活是否成功（缓存值：UI 可立即读，真值由后台探活按 TTL 刷新） */
  connected: boolean
  /** Blender 版本；未连上为 null */
  blenderVersion: string | null
  /** Blender 端 addon 版本；未连上为 null */
  addonVersion: string | null
  /** addon 报告的协议版本；未连上为 null */
  protocolVersion: string | null
  /** 最近一次失败原因（连不上 / addon 报错）；null 表示无错误 */
  lastError: string | null
  /** 最近一次探活时刻（ISO 字符串）；从未探活为 null */
  lastCheckedAt: string | null
}

/** MCP：Blender 工具面设置入参（设置界面提交的配置修改） */
export interface McpBlenderRestartInput {
  /** 是否启用 Blender 工具面（关闭后 dsh 不再挂载第二段 mcp-client） */
  enabled?: boolean
  /** addon socket 主机（不传则保留 settings 现有值，默认 localhost） */
  serverHost?: string
  /** addon socket 端口（不传则保留 settings 现有值，默认 9876） */
  serverPort?: number
  /** 历史字段：词法护栏已解除，归一化后恒为 false */
  safeMode?: boolean
  /**
   * Blender 端 addon 方言：`community`（ahujasid/blender-mcp 的 addon.py，裸 JSON 帧）
   * 或 `official`（Blender Lab「MCP Server」官方扩展，execute 帧 + `\0` 边界）。
   * 不传则保留 settings 现有值，默认 community。
   */
  addonType?: 'community' | 'official'
}

/** MCP：Blender 工具面调用入参（UI 侧直接调用 Blender addon 工具的窄门）。 */
export interface RunBlenderMcpToolInput {
  /** 工具名（必须在 BLENDER_TOOLS 表内；其他一律拒绝） */
  name: string
  /** 工具入参（按工具的 toParams 白名单过滤后再下发给 addon） */
  args: Record<string, unknown>
  /**
   * 调用超时（ms）；0/未传 = 使用默认。Blender 主线程长脚本执行可能需要更长时间，
   * UI 侧生成姿势场景默认 30s，`get_object_info` 等快路径可显式传短值。
   */
  timeoutMs?: number
}

/** Blender：3D 白模预演渲染入参 */
export interface BlenderPrevizRenderInput {
  /** 3D 舞台状态（与 Three.js 那条路径同一份数据） */
  stage: import('./domain').DirectorStageState
  /** 分镜表（决定镜头顺序与构图标签；缺省按机位生成） */
  shots?: unknown[]
  /** 只渲指定镜头（单镜重跑用） */
  onlyShotIds?: string[]
}

/** Blender：3D 白模预演渲染结果（工程相对路径） */
export interface BlenderPrevizRenderResult {
  shots: Array<{
    shotId: string
    cameraId: string
    cameraName: string
    label: string
    videoPath?: string
    keyframePath?: string
  }>
  engine: 'blender'
  /** Blender 版本（addon 回报，缺省不填） */
  blenderVersion?: string
  /** 作业目录（工程相对路径，便于用户回看） */
  jobDir?: string
}

/** Harness：DeepSeek Harness (dsh) 接入状态（Chat 面板顶部状态条展示） */
export interface HarnessStatus {
  workflows?: Array<{ sessionId: string; workflow: import('./agentWorkflow').AgentWorkflow }>
  /** 执行 dsh 所用 Node 版本（应用内置 Node 优先，显示为「内置」） */
  nodeVersion: string
  /** Node 版本是否满足 dsh 建议 */
  nodeOk: boolean
  /** dsh 是否已可用（内置运行体/本地安装，或 npx 已缓存） */
  dshReady: boolean
  /** 应用 MCP 工具服务是否在运行 */
  mcpRunning: boolean
  /** 应用 MCP 工具服务端点（仅展示） */
  mcpEndpoint?: string
  /** 是否已配置 DeepSeek 文本模型密钥 */
  /** 是否已配置可用文本模型 provider（DeepSeek 或任意 OpenAI 兼容文本 provider） */
  hasDeepseekKey: boolean
  /** 人话提示（缺 Node / 缺密钥 / MCP 未启动等） */
  message?: string
  /** dsh 工作区目录：当前打开的工程根目录；未打开工程时为 undefined（回退应用数据目录） */
  workspace?: string
  /** 当前是否有 dsh 对话轮次正在执行 */
  running?: boolean
  /** 当前正在并行执行的对话会话 ID 列表 */
  runningSessionIds?: string[]
  /** 当前并行活跃的 worker 槽位数 */
  runningCount?: number
}

/** Chat 面板的 agent 交互模式（类似 Cursor 的 Craft / Ask / Plan） */
export type ChatMode = 'craft' | 'ask' | 'plan'

/**
 * Chat 面板的终端与文件沙箱受限模式：
 * - `workspace-write`：受限模式（默认开启，写入限制在当前工程目录与临时目录内，越界或敏感命令需单次确认）
 * - `danger-full-access`：关闭受限模式（完全访问，可直接运行 IDA / 外部引擎 CLI 等工具并跨目录读写）
 */
export type HarnessSandboxMode = 'workspace-write' | 'danger-full-access'

export interface SetHarnessSandboxModeInput {
  sandboxMode: HarnessSandboxMode
  /** 若为 true 且当前轮次正在运行，向正在执行的 Agent 注入实时切换提示，无需打断重跑 */
  steerLiveTurn?: boolean
  /** 可选：仅切换指定对话会话的常驻沙箱模式 */
  sessionId?: string
}

/** Harness：一次对话任务输入（渲染层 → 主进程） */
export interface HarnessRunInput {
  /** Request an optional inline follow-up with this interactive chat reply. */
  suggestNextPrompt?: boolean
  /** Keep automated turns and chats with unfinished work from replacing the workflow card. */
  suppressWorkflowDraft?: boolean
  /** Locally resolved scope of a private bot turn. Never supplied by the message sender. */
  botScope?: string
  agentWorkflow?: import('./agentWorkflow').AgentWorkflow
  /** Approved per-step snapshots for this run only. Never save them on a workflow or template. */
  workflowCanvas?: Record<string, string>
  /** Only assigned by the main process during execution. */
  workflowNode?: {
    workflowId: string
    nodeId: string
    attempt: number
    maxSubagents?: number
    permission?: import('./agentWorkflow').WorkflowPermission
    previousWorkers?: import('./agentWorkflow').WorkflowWorker[]
    canvasData?: string
  }
  gameDevelopment?: GameBinding
  agents?: import('./agents').AgentPlan
  /** Manual @Codex only. Read the chat's project and explicitly referenced skills. */
  projectAgent?: 'codex'
  /** Manual @mention only. Pin the current Studio canvas before the turn can be queued. */
  canvasAgent?: { assetId: string; projectRoot: string }
  /** Explicit opt-in for native Pi delegation on this interactive Craft turn only. */
  swarm?: boolean
  /** Continue a completed member from this conversation's last swarm turn. */
  swarmFollowUp?: string
  /** 用户发给 agent 的任务文本 */
  task: string
  /** 短续发指令对应的同会话可见任务，供主进程在异常退出后核对。 */
  continuation?: import('./chatContinuation').ChatContinuation
  /**
   * 可选：agent 交互模式。
   * - craft：完整 agent，可调用工具并生成资产（默认）
   * - ask：仅回答问题，不调用工具 / 不修改任何文件
   * - plan：先输出执行计划并用 ask_user 请求用户确认，确认后才动手
   */
  mode?: ChatMode
  /**
   * 可选：沙箱受限模式。
   * - `workspace-write`：开启受限模式（默认）
   * - `danger-full-access`：关闭受限模式（完全访问）
   */
  sandboxMode?: HarnessSandboxMode
  /**
   * 可选：会话 id（对应前端 ChatSession.id）。
   * dsh 据此「有则恢复、无则创建」持久化会话——多轮对话是真实消息序列
   * （含工具调用历史），模型通过会话恢复天然记住之前的聊天内容。
   */
  sessionId?: string
  /** 可选：dsh 使用的模型 id（默认取 provider 的默认文本模型） */
  model?: string
  /** 当前对话轮次的推理强度，省略时沿用原来的模型默认设置。 */
  thinkingLevel?: PiThinkingLevel
  /** 仅在 Craft 对话中按本会话的显式选择创建或继续持续目标。 */
  persistentMode?: boolean
  rsi?: RsiConfig
  rsiBudget?: RsiBudget
  /** 恢复已保存的目标，不将原始任务作为新请求重复执行。 */
  persistentResume?: 'auto' | 'manual'
  /** 仅恢复用户当前看到的目标，避免过期的面板唤醒新目标。 */
  persistentGoalId?: string
  /** 可选：所选模型所属的 provider 实例 id（默认 DeepSeek 或首个可用文本 provider） */
  providerId?: string
  /**
   * 可选：指定本次 AI 对话绑定的本地项目工作区目录（Codex 风格多项目切换）。
   * 传入时 dsh 的文件读写 / glob / grep / 终端命令在该目录下执行；缺省则使用当前打开的 Studio 工程根目录。
   */
  workspace?: string
  /** 可选：当前工作区打开的画布与选中节点上下文摘要（不对用户气泡展示，仅注入给 Agent） */
  canvasContext?: string
}

/** Harness：任务启动结果 */
export interface HarnessRunResult {
  started: boolean
  message?: string
}

/** Harness：图节点等待一轮 dsh 结束 */
export interface HarnessJobWaitInput extends HarnessRunInput {
  timeoutMs?: number
}

export interface HarnessJobWaitResult {
  ok: boolean
  error?: string
  finalText?: string
}

export interface PrepareBlenderDshJobInput {
  kind: 'rig' | 'pose' | 'anim'
  sourceRelativePath: string
  instruction: string
  locale?: string
  nodeTypeId?: string
}

export interface PrepareBlenderDshJobResult {
  jobId: string
  inputAbs: string
  outputAbs: string
  resultAbs: string
  briefAbs: string
}

export interface EvaluateBlenderDshJobInput {
  jobId: string
  attempt: number
  /** 是否额外拍标准视角截图并落盘到 job/qa */
  captureScreenshots?: boolean
}

export interface EvaluateBlenderDshJobResult {
  result: import('./blenderDshJob').BlenderJobResult
  screenshotRelativePaths: string[]
}

export interface FinalizeBlenderDshJobInput {
  jobId: string
  kind: 'rig' | 'pose' | 'anim'
  key: string
  /** 仅当硬 QA PASS 后调用；pose/anim 忽略 */
  requireRigQaPass?: boolean
}

export interface BuildGamePlayProjectInput {
  projectRelativeDir: string
}

export interface BuildGamePlayProjectResult {
  html: string
  buildHtmlRelativePath: string
  bytes: number
  logs: string[]
}

/** Skills：dsh / Claude Code 技能目录中的一个条目 */
export interface DshSkillsFile {
  fileName: string
  /**
   * custom=用户自定义技能(.md)；template=示例模板；
   * bundle=目录型技能包（`<name>/SKILL.md`，来自技能市场或 GitHub 安装）；
   * github=从 GitHub 直接安装的技能包；project=工程级 `.claude/skills` 技能
   */
  kind: 'builtin' | 'custom' | 'template' | 'bundle' | 'github' | 'project'
  /** 展示标题 */
  title: string
  /** 展示描述；取不到时省略 */
  description?: string
  /** 技能包内是否含 `scripts/` */
  hasScripts?: boolean
  /** 技能包内是否附带 `workflow.json` 画布工作流 */
  hasWorkflow?: boolean
  /** 技能包内的文件数（不含 SKILL.md 自身） */
  extraFileCount?: number
  /** 技能来源作用域：personal ($DSH_HOME/skills) 或 project (.claude/skills) */
  scope?: 'personal' | 'project'
  /** Claude Code 参数提示（如 "[issue-number]"） */
  argumentHint?: string
  /** 是否允许用户通过 /name 调用 */
  userInvocable?: boolean
  /** 是否禁止模型自动调用 */
  disableModelInvocation?: boolean
  /** 技能激活期间免确认工具列表 */
  allowedTools?: string[]
  /** 技能指定模型覆盖 */
  model?: string
  /** 技能执行上下文（inline | fork） */
  context?: 'inline' | 'fork'
  /** fork 模式下的子代理类型 */
  agent?: string
  /** Claude Code 适用场景提示 */
  whenToUse?: string
  /** GitHub 仓库来源（如 owner/repo） */
  githubRepo?: string
  /** GitHub 引用分支或 SHA */
  githubRef?: string
  version?: string
  author?: string
  license?: string
}

/**
 * 外部 MCP 服务探测结果。
 *
 * 失败刻意**不抛异常**：地址填错 / 命令不存在 / 401 都是配置阶段的家常事，
 * 调用方需要把原因稳稳地显示在卡片上，而不是套一层 try/catch 再猜错误类型。
 */
export interface ExternalMcpProbeResult {
  ok: boolean
  /** ok=true 时：服务端声明的工具清单（名字已含命名空间前缀，可直接展示） */
  tools?: Array<{ name: string; description?: string }>
  /** ok=false 时：原始原因（可能来自外部服务，保留原文便于排查） */
  error?: string
  /**
   * ok=false 时：**可翻译的原因键**。
   *
   * 主进程不该产出给人看的成品文案（那会变成第二份文案来源，与 locale 各说各话）。
   * 能归类的原因走这个键由渲染层 `t()` 解析；归不了类的（外部服务自己吐的错）
   * 才落到 `error` 原文。
   */
  reasonKey?: string
}

/** Skills：dsh 技能目录信息（渲染层设置页展示用） */
export interface DshSkillsInfo {
  /** skills 目录绝对路径 */
  dirPath: string
  /** 内置技能数量（由应用自动管理） */
  builtinCount: number
  /** 目录下文件清单（不含 manifest） */
  files: DshSkillsFile[]
}

// ─────────────────────────────────────────────────────────────
// 技能市场（远端 `ai-art-engine-skills`）
// ─────────────────────────────────────────────────────────────

/**
 * 目录里一条工作流的界面视图。
 *
 * 除仓库给的元数据外，还带上**本应用算出来的**兼容性结论：
 * 缺哪些节点类型、是否因此不可用、已装版本与是否可更新。这些结论必须在主进程算，
 * 因为只有它知道本版本注册了哪些节点类型。
 */
export interface SkillMarketEntryView {
  id: string
  title: string
  titleEn?: string
  summary: string
  category: string
  tags: string[]
  version: string
  author: { name: string; url?: string }
  license: string
  cover?: string
  nodeCount: number
  edgeCount: number
  sizeBytes?: number
  /** 工作流依赖的节点类型列表与最低应用版本（来自索引 requires） */
  requires?: {
    nodeTypes: string[]
    appMinVersion?: string
  }
  /** 本应用缺哪些节点类型（空 = 可用） */
  missingNodeTypes: string[]
  /** 不可用原因键（null = 可用）：missingNodeTypes / appTooOld */
  blockReason: string | null
  installed: boolean
  installedVersion: string | null
  updatable: boolean
  /** 随包附带的 dsh 技能包清单；有它时界面显示「含技能 / 含脚本」 */
  skill?: SkillMarketManifest
  /** 含可执行代码（存在 script.run 节点）；界面标「含可执行代码」并驱动逐次同意流 */
  hasExecutableCode?: boolean
  /** 脚本节点摘要（key / 标题 / 所需能力 / 代码规模与短 hash），同意流逐条展示 */
  scripts?: ScriptNodeSummary[]
  /** 随包 Semantic Pack 文件清单；安装时一并下载到工作流目录 */
  semanticPacks?: {
    files: Array<{ path: string; sizeBytes?: number }>
    sizeBytes?: number
  }
}

export type WorkflowMarketEntryView = SkillMarketEntryView

export interface SkillMarketFetchResult {
  ok: boolean
  entries?: SkillMarketEntryView[]
  /** 被丢弃的非法条目数（界面提示「N 条被忽略」） */
  dropped?: number
  /** 目录来自磁盘缓存且本次刷新失败 → 界面提示「离线，数据可能过期」 */
  stale?: boolean
  cachedAt?: string
  reasonKey?: string
  error?: string
  /** 实际取到数据的源地址（可能是镜像） */
  source?: string
  /**
   * 是否用了非首选源（主源不通、降级到镜像）。
   * 界面据此说明「当前用的是镜像」—— 用户有权知道数据从哪来。
   */
  usedFallback?: boolean
  /** 尝试过的全部源（失败时用于说明「哪些源都不通」） */
  attempted?: Array<{ source: string; reasonKey: string; error?: string }>
}

export type WorkflowMarketFetchResult = SkillMarketFetchResult

export interface SkillCoverResult {
  ok: boolean
  /** `data:image/png;base64,…` */
  dataUrl?: string
  reasonKey?: string
  error?: string
}

export type WorkflowCoverResult = SkillCoverResult

export interface SkillMarketActionResult {
  ok: boolean
  reasonKey?: string
  error?: string
}

export type WorkflowMarketActionResult = SkillMarketActionResult

export interface InstalledWorkflowRecordView {
  id: string
  version: string
  installedAt: string
  /** 显示名（读自包内 workflow.json） */
  title: string
  summary: string
  nodeCount: number
  edgeCount: number
  /** 包损坏（文件被删/被改坏）：界面应禁用「使用」并说明，而不是假装可用 */
  broken: boolean
}

export interface WorkflowBundleResult {
  ok: boolean
  /** 工作流本体（含 plan） */
  bundle?: {
    id: string
    title: string
    summary: string
    version: string
    plan: unknown
  }
  reasonKey?: string
  error?: string
}

/** Skills：写入示例模板结果 */
export interface DshSkillsTemplateResult {
  /** 写入（或已存在）的文件路径 */
  filePath: string
  /** true = 同名文件已存在、本次跳过未覆盖；false = 新写入 */
  skipped: boolean
}

/** Skills：会话中一个可用技能（供对话 `/` 斜杠自动补全菜单与技能调试视图展示） */
export interface SessionSkill {
  /** 技能唯一名（kebab-case） */
  name: string
  kind: 'builtin' | 'custom'
  titleZh?: string
  titleEn?: string
  description: string
  argumentHint?: string
  userInvocable?: boolean
  disableModelInvocation?: boolean
  allowedTools?: string[]
  model?: string
  context?: 'inline' | 'fork'
  agent?: string
  hasScripts?: boolean
  hasWorkflow?: boolean
  scope?: 'personal' | 'project'
}

/** GitHub 技能探测条目 */
export interface GitHubDiscoveredSkillView {
  name: string
  description: string
  repoSubpath: string
  version?: string
  author?: string
  license?: string
  argumentHint?: string
  userInvocable: boolean
  disableModelInvocation: boolean
  allowedTools: string[]
  model?: string
  context: 'inline' | 'fork'
  agent?: string
  hasScripts: boolean
  hasWorkflow: boolean
  files: Array<{ path: string; sizeBytes?: number }>
  scriptFiles: Array<{ path: string; sizeBytes?: number }>
  installed: boolean
}

export interface GitHubSkillInspectResult {
  ok: boolean
  source?: {
    owner: string
    repo: string
    ref?: string
    subpath: string
    canonicalUrl: string
    resolvedRef: string
  }
  skills?: GitHubDiscoveredSkillView[]
  reasonKey?: string
  error?: string
}

export interface InstallGitHubSkillsInput {
  url: string
  skillNames?: string[]
  skillScriptsConsent?: boolean
}

export interface InstallGitHubSkillsResult {
  ok: boolean
  installed: string[]
  reasonKey?: string
  error?: string
}

export interface HarnessTodoItem {
  id?: string
  content: string
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled'
  priority?: 'high' | 'medium' | 'low'
}

export interface HarnessGoalView {
  persistent?: boolean
  rsi?: RsiProgress
  resumeOptions?: Pick<
    HarnessRunInput,
    | 'model'
    | 'providerId'
    | 'thinkingLevel'
    | 'workspace'
    | 'sandboxMode'
    | 'rsi'
    | 'agents'
    | 'gameDevelopment'
  >
  id?: string
  goalId?: string
  revision?: number
  title?: string
  objective: string
  phase: 'active' | 'paused' | 'blocked' | 'complete' | 'completed' | 'ended'
  activation: 'armed' | 'disarmed' | 'idle' | 'paused'
  round?: number
  roundsSinceUser?: number
  roundsStarted?: number
  maxRounds?: number
  maxGoalRounds?: number
  summary?: string
  endedReason?: string
  blockedReason?: {
    code: string
    message: string
  }
}

export interface HarnessPresentFile {
  path: string
  title?: string
  caption?: string
  description?: string
}

export interface HarnessScheduleView {
  id: string
  prompt: string
  scheduledAt: string
  state: 'scheduled' | 'overdue'
  kind: 'after' | 'at' | 'every'
  afterSeconds?: number
  everySeconds?: number
  summary?: string
  timing?: string
  nextRunAt?: string
  status?: 'active' | 'deleted' | 'pending'
}

export interface ExportHarnessSessionInput {
  sessionId: string
  /** 可选：指定导出绝对路径；省略时弹出另存为对话框 */
  outputPath?: string
}

export interface ExportHarnessSessionResult {
  ok: boolean
  canceled?: boolean
  path?: string
  archivePath?: string
  filePath?: string
  sessionIds?: string[]
  fileCount?: number
  bytes?: number
  error?: string
}

export interface RewindHarnessSessionInput {
  sessionId: string
  /** 保留前 N 个已完成轮次（0 = 清空所有轮次） */
  keepTurns?: number
  userTurnIndex?: number
  fork?: boolean
  /** 可选：若传入不同的新 sessionId，则保留原会话不动、分叉出一条新持久化会话 */
  forkSessionId?: string
  targetSessionId?: string
}

export interface RewindHarnessSessionResult {
  ok: boolean
  sessionId?: string
  keptEvents?: number
  error?: string
}

export interface HarnessSessionSearchHit {
  sessionId: string
  title?: string
  snippet: string
  seq?: number
  timestamp?: string
  updatedAt?: string
  role?: 'user' | 'assistant'
  cwd?: string
  matchCount?: number
}

export interface SearchHarnessSessionsInput {
  query: string
  limit?: number
}

export interface SearchHarnessSessionsResult {
  ok: boolean
  hits: HarnessSessionSearchHit[]
  error?: string
}

export interface ControlHarnessGoalInput {
  sessionId?: string
  action: 'status' | 'pause' | 'resume' | 'complete' | 'end' | 'clear'
  goalId?: string
  objective?: string
  summary?: string
}

export interface DeleteHarnessScheduleInput {
  sessionId?: string
  scheduleId: string
}

export type HarnessFileViewerKind =
  'markdown' | 'text' | 'image' | 'video' | 'audio' | 'html' | 'binary'

export interface ListHarnessFilesInput {
  workspace: string
  /** Workspace-relative directory. Omit to list the root. */
  directory?: string
  /** A nonempty filter searches descendant file paths instead of listing children. */
  query?: string
}

export interface HarnessFileEntry {
  name: string
  /** Workspace-relative path with forward slashes, suitable for openHarnessFile. */
  path: string
  isDirectory: boolean
}

export interface ListHarnessFilesResult {
  ok: boolean
  entries: HarnessFileEntry[]
  truncated?: boolean
  error?: string
}

export interface OpenHarnessFileInput {
  path?: string
  filePath?: string
  revealInFolder?: boolean
  reveal?: boolean
  /** showInFolder takes a file-tree path ('' for the root). It never launches a file. */
  mode?: 'open' | 'reveal' | 'read' | 'preview' | 'write' | 'showInFolder'
  workspace?: string
  extraWorkspaces?: string[]
  writeContent?: string
}

export interface OpenHarnessFileResult {
  ok: boolean
  error?: string
  /** Workspace-relative choices for an ambiguous chat preview reference. */
  matches?: string[]
  absPath?: string
  fileName?: string
  ext?: string
  kind?: HarnessFileViewerKind
  content?: string
  mediaUrl?: string
  sizeBytes?: number
}

/** 盘中实时转向（Mid-Turn Live Steering）请求 */
export interface SteerHarnessTurnInput {
  /** Reject stale clicks from an earlier task in the same session. */
  runId?: string
  /** 要立即注入当前运行轮次或目标子代理的纠偏指令文本 */
  text?: string
  /** 可选：指定向某个可续跑子代理（continuable subagent）注入指令 */
  subagentSessionId?: string
  /** 可选：当前主会话 ID */
  sessionId?: string
  /** 可选：面板模式 */
  mode?: ChatMode
}

export interface SteerHarnessTurnResult {
  ok: boolean
  /** Accepted by the live task. Rejection does not enqueue or abort anything. */
  steered?: boolean
  started?: boolean
  error?: string
}

/** 子代理并发实时树中的单个子代理状态视图 */
export interface HarnessSubagentView {
  result?: string
  error?: string
  sessionId: string
  parentSessionId?: string
  anchorCallId?: string
  label: string
  role?: string
  agentType?: string
  description?: string
  status: 'running' | 'idle' | 'completed' | 'error' | 'stopped'
  startedAt?: number
  activeTool?: string
  activeToolDetail?: string
  toolCount: number
  updatedAt: number
}

/** 画布 / 异步作业响应式事件输入 */
export interface HarnessCanvasEventInput {
  kind: 'node_error' | 'workflow_finished' | 'video_job_done' | 'render_completed'
  title?: string
  summary?: string
  detail?: string
  workflowId?: string
  assetId?: string
  assetName?: string
  nodeId?: string
  nodeTitle?: string
  nodeType?: string
  nodeTypeId?: string
  error?: string
  errorMessage?: string
  outputPaths?: string[]
  relativePaths?: string[]
  /** true = 立即唤醒当前会话 Agent 自动诊断或接力；false = 推送响应式横幅供用户一键触发 */
  autoTrigger?: boolean
  sessionId?: string
  mode?: ChatMode
}

export interface HarnessCanvasEventView extends HarnessCanvasEventInput {
  id: string
  title: string
  summary: string
  timestamp: number
  createdAt?: string
  autoTriggered?: boolean
}

export interface HarnessCanvasEventResult {
  ok: boolean
  triggered?: boolean
  steered?: boolean
  event?: HarnessCanvasEventView
  error?: string
}

/** Live counters only. Command output stays in the main process until sanitized. */
export interface ShellProgress {
  startedAt: number
  timeoutMs: number
  outputChars: number
  lastOutputAt?: number
}

export type ShellTermination = 'timeout' | 'cancelled'

/** Harness：任务事件流核心载荷 */
export type HarnessEventCore =
  | { type: 'workflow-plan'; workflow: import('./agentWorkflow').AgentWorkflow }
  | { type: 'workflow-state'; workflow: import('./agentWorkflow').AgentWorkflow }
  | { type: 'assistant'; text: string }
  /** 已确认的公开阶段正文，替换当前未定稿增量。空字符串仅撤回未确认的临时增量。 */
  | { type: 'progress_note'; text: string }
  /** Ephemeral JSON output length. Intermediate drafts and judge responses stay in main. */
  | { type: 'rsi_output'; chars: number }
  /** 模型正在生成文件工具参数。仅作瞬时预览，不表示已执行，空名称清除预览。 */
  | { type: 'tool_preview'; name: string; args?: string }
  /** Statement labels and process counters update independently within a shell call. */
  | {
      type: 'shell_progress'
      id: string
      parentId?: string
      command?: string
      progress?: ShellProgress
    }
  | {
      type: 'status'
      text: string
      /**
       * 状态语气，决定顶部状态栏的配色。由主进程按语义给出，
       * 渲染层不去猜文案（文案随语言与上游措辞变化，猜法必然漂移）。
       * 缺省视为 'waiting'，兼容旧数据。
       */
      tone?: 'waiting' | 'warn' | 'error'
    }
  | {
      type: 'tool'
      /** 工具调用实例 ID（dsh 的 callId）：同一工具多次调用可区分；旧数据可能缺失 */
      id?: string
      /** 子代理发起的工具调用：所属顶层 subagent 调用的 callId，面板据此嵌套在该卡片下 */
      parentId?: string
      /** Identifies the worker even when a provider reuses the parent call ID. */
      subagentSessionId?: string
      name: string
      state: 'start' | 'done' | 'error'
      shellTermination?: ShellTermination
      detail?: string
      /** 工具调用拆解出的可读操作步骤列表（如「新建节点 n1『1. 剧本』」「连线 n1 → n2」「删除节点 n3」） */
      steps?: string[]
      /** 供任务清单展示的工具参数（脱敏后的 JSON 字符串，仅 start 事件携带） */
      args?: string
      /** 工具结束时回传的可见文本，已脱敏、限长，不含图片数据 */
      output?: string
    }
  | { type: 'reasoning'; text: string }
  | { type: 'final'; text: string }
  | { type: 'done'; runId: string; aborted?: boolean; nextPrompt?: string }
  | { type: 'error'; message: string }
  | {
      /** 受限模式下工具或子代理因沙箱权限受阻（未走审批或提权不可用），供界面提示开启完全访问 */
      type: 'sandbox_blocked'
      toolName: string
      detail?: string
    }
  | {
      /**
       * 最近一轮的上下文占用（输入、缓存和本轮输出），不累加历史请求的计费量。
       * 压缩后或上游未返回用量时，按当前消息重新估算。
       */
      type: 'context'
      /** 当前上下文已用 token 数 */
      used: number
      /** 设置中的服务商实例 ID，区别于 Pi 的协议标识 */
      providerId?: string
      /** 请求时用户选择的原始模型 ID */
      requestedModelId?: string
      /** 本轮工具和推理设置决定的初始请求型号 */
      resolvedModelId?: string
      /** 最终响应的模型 ID，可能因别名、工具兼容或自动回退而变化 */
      modelId?: string
      /** 仅提供目录或已知模型规格中的上下文窗口 */
      contextWindow?: number
      estimated?: boolean
    }
  | {
      /** dsh todo_write 工具写入的待办任务列表进度 */
      type: 'todo'
      todos: HarnessTodoItem[]
    }
  | {
      /** dsh goal / /goal 输出的多轮长程目标状态（null 表示已清除） */
      type: 'goal'
      goal: HarnessGoalView | null
    }
  | {
      /** dsh present 工具向用户交付的可直接打开/定位产物卡片 */
      type: 'present'
      callId: string
      turn: number
      files: HarnessPresentFile[]
    }
  | {
      /** dsh schedule_create / schedule_delete 更新的当前会话定时提醒清单 */
      type: 'schedule'
      schedules: HarnessScheduleView[]
    }
  | { type: 'prompt_expired'; requestId: string }
  | {
      /** Acknowledged by the running task. The current request may still be in flight. */
      type: 'steered'
      text?: string
      targetSessionId?: string
    }
  | {
      /** 子代理并发树实时状态快照 */
      type: 'subagent'
      subagents: HarnessSubagentView[]
    }
  /** A canvas write or execution dispatched by this chat session. */
  | { type: 'canvas-operation'; sessionId: string }
  | {
      /** 画布 / 异步作业响应式事件通知 */
      type: 'canvas-event'
      event: HarnessCanvasEventView
    }

/** Harness：任务事件流（main → 渲染层，附带可选的会话归属与运行标识以支持多会话并行路由） */
export type HarnessEvent = HarnessEventCore & {
  /** 事件归属的对话会话 ID（对应前端 ChatSession.id） */
  sessionId?: string
  /** 事件归属的运行标识 */
  runId?: string
}

/** MCP：设置界面提交的配置修改（重启时应用） */
export interface McpRestartInput {
  /** 期望端口；写入 mcp.json 作为下次启动偏好，重启后生效（被占用时自动顺延） */
  port?: number
  /** true 时生成新 token 并写回 mcp.json，旧 token 立即作废 */
  resetToken?: boolean
  /** 自定义 token（8–128 位、不含空白）；提供时优先于 resetToken */
  token?: string
}

/** 对话产物扫盘：只收该时刻（本轮开始时刻，毫秒）之后写入 / 更新的产物 */
export interface ProjectScanOutputsInput {
  sinceMs: number
}

export interface ProjectScanOutputsResult {
  /** 命中的产物候选（未截断；出卡上限与「已展示过」去重在渲染层按会话状态再筛） */
  files: ProjectOutputFile[]
}

export interface AttachAssetRelativeInput {
  assetId: string
  /** 工程内相对路径（如 Output/images/xxx.png） */
  relativePath: string
}

/** 将工程内文件（如 Cache 生成产物）复制到资产库并登记为资产 */
export interface SaveProjectAssetInput {
  /** 源文件工程内相对路径（如 Cache/Images/xxx.png） */
  relativePath: string
  /** 资产名称（不含扩展名）；缺省用源文件名 */
  name?: string
  /** 目标资产库文件夹 id；null / 缺省为 Assets 根目录 */
  folderId?: string | null
}

export interface SaveGraphRunMediaInput {
  /** data: URL，或 http(s) 远程媒体地址（由主进程下载落盘） */
  dataUrl: string
  /** 文件名主干（如「节点名_时间」）；扩展名由 MIME 决定 */
  key: string
  /** 相对工程根的输出目录；缺省 Assets/Generated/Images */
  outputDir?: string
}

export interface SaveGraphRunTextInput {
  /** 剧本文本正文 */
  content: string
  /** 文件名主干（如「节点名_时间」）；扩展名固定 .txt */
  key: string
  /** 相对工程根的输出目录；缺省 Assets/Generated/Texts */
  outputDir?: string
}

export type {
  ExportAssetPackageInput,
  ExportAssetPackageResult,
  ImportAssetPackageInput,
  ImportAssetPackageResult,
  PreviewAssetPackageResult
} from './assetPackage/types'

export type AutosaveKind = 'asset'

export interface AutosaveEntry {
  kind: AutosaveKind
  id: string
  relativePath: string
  savedAt: string
  canonicalUpdatedAt?: string
}

export interface AutosaveManifest {
  version: 1
  updatedAt: string
  entries: AutosaveEntry[]
}

export interface AutosaveWriteInput {
  kind: AutosaveKind
  id: string
  payload: AssetInfo
  canonicalUpdatedAt?: string
}

export interface AutosaveFilter {
  kind?: AutosaveKind
  id?: string
}

export interface ExternalPluginManifest {
  id: string
  version: string
  apiVersion: 1
  displayName: string
  permissions?: Array<'workspace.read' | 'workspace.write' | 'filesystem.read' | 'generation.run'>
  contributions?: {
    toolbarItems?: WorkspaceToolbarItem[]
  }
}

export interface SaveTextFileInput {
  content: string
  /** 另存为对话框的默认文件名 / 路径 */
  defaultPath?: string
  filters?: { name: string; extensions: string[] }[]
}

export interface SaveBinaryFileInput {
  /** 文件二进制（IPC 传 Uint8Array / Buffer） */
  data: Uint8Array
  defaultPath?: string
  filters?: { name: string; extensions: string[] }[]
}

export interface SaveBinaryFilesToDirectoryInput {
  files: Array<{
    /** 文件名；可用 `/` 表示相对子目录（如 `分组/01-层.png`） */
    fileName: string
    data: Uint8Array
  }>
}

export interface SaveBinaryFilesToDirectoryResult {
  directory: string
  written: number
}

/** 广告变体导出：单个待复制文件（工程内相对路径 → 目标文件名） */
export interface ExportAdVariantFileInput {
  relativePath: string
  fileName: string
}

export interface ExportAdVariantsInput {
  items: ExportAdVariantFileInput[]
}

// ─────────────────────────────────────────────────────────────
// 应用界面录制（教学视频的素材来源）
// ─────────────────────────────────────────────────────────────

/** 开始录制：参数非法或已被夹紧时由主进程如实回报，不静默改小 */
export interface ScreenRecordStartInput {
  fps?: number
  /** 最长录制时长（秒），超过上限会被夹紧并回报 */
  maxSeconds?: number
}

export interface ScreenRecordStartResult {
  ok: boolean
  reasonKey?: string
  params?: Record<string, string | number>
  /** 实际生效的参数（被夹紧后） */
  fps?: number
  maxSeconds?: number
  /** 被夹紧的项名，例如 `['fps']` */
  adjusted?: string[]
}

export interface ScreenRecordStepResult {
  ok: boolean
  reasonKey?: string
  /** 这一步的序号（从 0 开始） */
  index?: number
}

export interface ScreenRecordStatusResult {
  recording: boolean
  /** 正在启动（探测 ffmpeg 等）：此时既没在录，也不该被当成「什么都没录」 */
  starting: boolean
  startedAtMs?: number
  /** 已捕获（含被判定为空闲而丢弃）的帧数 */
  frames: number
  steps: import('./screenRecord').ScreenRecordStepMark[]
  /** 最近一次录制（含自动收尾那种）的结果是否还留在手上可取 */
  hasPendingResult: boolean
}

export interface ExportAdVariantsResult {
  ok: boolean
  directory?: string
  copied?: number
  skipped?: number
  canceled?: boolean
  error?: string
}

/** 人声 / 伴奏分离结果（产物落 `Cache/Separated/<stem>/`，可上时间线再混音） */
export interface SeparateAudioResult {
  vocalRelativePath: string
  instrumentalRelativePath: string
  /** 使用的分离方式：内置 ffmpeg 中置声道 / 配置的第三方服务 */
  provider: 'ffmpeg-center' | 'third-party'
}

export interface StudioApi {
  createProject: (input: CreateProjectInput) => Promise<OpenProjectResult>
  openProject: (projectJsonPath: string) => Promise<OpenProjectResult>
  restoreLastProject: () => Promise<OpenProjectResult | null>
  isChatProjectDirectory: (path: string) => Promise<boolean>
  sshWorkspace: (
    input: import('./sshWorkspace').SshRequest
  ) => Promise<import('./sshWorkspace').SshResult>
  saveProject: (config: ProjectConfig) => Promise<void>
  getRecentProjects: () => Promise<string[]>
  /** 仅从最近列表移除，不删除工程文件 */
  removeRecentProject: (projectJsonPath: string) => Promise<string[]>
  closeProject: () => Promise<void>
  selectDirectory: () => Promise<string | null>
  selectProject: () => Promise<string | null>
  selectFiles: (filters?: { name: string; extensions: string[] }[]) => Promise<string[]>
  gameNative: (input: GameNativeRequest) => Promise<GameNativeStatus>
  gameNativeJob: (input: GameNativeJobRequest) => Promise<GameNativeRun>
  /** 主进程写系统剪贴板文本（弹窗/脱离窗口等无文档焦点场景的可靠路径） */
  writeClipboardText: (text: string) => Promise<void>
  /** 登记可玩 HTML，返回 iframe 可用的 studio-gameplay:// URL */
  openGameplayDocument: (html: string) => Promise<string>
  /** 释放已登记的可玩 HTML 文档 */
  releaseGameplayDocument: (urlOrId: string) => Promise<void>
  inspectGameWorkspace: (workspace: string) => Promise<GameWorkspaceInfo>
  readGameWorkspaceHtml: (
    input: GameWorkspaceFile & { fingerprint?: string }
  ) => Promise<GameWorkspaceHtml>
  exportGameWorkspaceHtml: (input: GameWorkspaceFile) => Promise<boolean>
  createGameWorkspace: (input: CreateGameWorkspaceInput) => Promise<{ projectRelativeDir: string }>
  buildGameWorkspace: (input: GameWorkspaceJobInput) => Promise<GamePlayJobSnapshot>
  gameWorkspaceJob: (input: GameWorkspaceJobInput) => Promise<GamePlayJobSnapshot | null>
  gameStudio: (input: GameStudioInput) => Promise<GameStudioResponse>
  gameAgentDesk: (input: GameDeskInput) => Promise<GameDeskResult>
  manageGameVersions: (input: GameVersionInput) => Promise<GameVersionResult>

  listAssets: () => Promise<AssetInfo[]>
  importAssets: (input: ImportAssetsInput) => Promise<ImportAssetsResult>
  /** 订阅资产导入进度（拖入文件夹时按文件推进；`jobId` 对齐 `importAssets` 入参） */
  onAssetImportProgress: (callback: (payload: AssetImportProgress) => void) => () => void
  /** 重新导入：从工程磁盘上的媒体文件刷新资产元数据与缓存（类似 Unity Reimport） */
  reimportAssets: (input: ReimportAssetsInput) => Promise<ReimportAssetsResult>
  createAsset: (input: CreateAssetInput) => Promise<AssetInfo>
  /** 创建剧集并预置剧本/世界/场/分镜宿主节点与连线 */
  deleteAsset: (assetId: string) => Promise<void>
  renameAsset: (assetId: string, name: string) => Promise<AssetInfo>
  updateAsset: (asset: AssetInfo) => Promise<AssetInfo>
  attachAssetFile: (input: AttachAssetFileInput) => Promise<AssetInfo>
  attachAssetRelative: (input: AttachAssetRelativeInput) => Promise<AssetInfo>
  /** 将工程内文件（如 Cache 生成产物）复制到资产库并登记为资产 */
  saveProjectAsset: (input: SaveProjectAssetInput) => Promise<AssetInfo>
  /**
   * 资产文件的可用 URL；**文件在磁盘上已不存在时返回 null，不抛错**。
   * null 是「没有文件」的显式标记（不是空串、也不是伪造路径），调用方据此走占位/破图分支。
   */
  getAssetFileUrl: (relativePath: string) => Promise<string | null>
  /** 预览级 URL（图片缩略图 / 视频首帧 / 3D 离屏预览）；列表/节点卡应优先使用 */
  getAssetPreviewUrl: (relativePath: string) => Promise<string>
  /** 把 3D 离屏预览 PNG 写入 thumbs，并回写资产 thumbnailPath */
  saveModelThumbnail: (
    input: SaveModelThumbnailInput
  ) => Promise<{ thumbnailPath: string; asset: AssetInfo | null }>
  /** 将文本写回资产旁挂文件（剧本 txt），并刷新 updatedAt */
  writeAssetText: (input: WriteAssetTextInput) => Promise<AssetInfo>
  /** 将工程内媒体读成 data URL，供生成 API 参考素材使用 */
  getAssetMediaDataUrl: (relativePath: string) => Promise<string>
  /**
   * 将工程内参考视频上传到已配置的对象存储（TOS），返回公网/预签名 URL。
   * 上传过程日志在主进程与返回的 logs 中。
   */
  uploadMediaToObjectStorage: (relativePath: string) => Promise<{
    url: string
    objectKey: string
    bytes: number
    sourceLabel: string
    logs: Array<{ level: 'info' | 'warn' | 'error'; message: string; ts: number }>
  }>
  /** 在系统文件管理器中显示资产对应文件（媒体或 meta） */
  showAssetInFolder: (assetId: string) => Promise<void>
  /** 用系统默认程序打开资产文件（PSD 等分层源文件交 Photoshop 等） */
  openAssetWithDefaultApp: (relativePath: string) => Promise<void>
  /** 在系统文件管理器中打开目录对应的真实磁盘文件夹 */
  showFolderInFolder: (folderId: string) => Promise<void>
  /** 用主进程 ffprobe 探测视频关键帧时间（秒）；无 ffprobe 或失败时返回 null */
  detectVideoKeyframes: (relativePath: string) => Promise<number[] | null>
  /** 视频按时间均匀抽帧（质检多帧理解）；无 ffmpeg 或失败时返回空数组 */
  extractVideoFrames: (relativePath: string, count: number) => Promise<string[]>
  /** 视频指定时间点抽帧（姿态进导演台取帧）；无 ffmpeg / 文件缺失时返回空数组 */
  grabVideoFramesAtTimestamps: (
    relativePath: string,
    timestamps: number[],
    options?: { width?: number }
  ) => Promise<Array<{ timeSec: number; dataUrl: string }>>
  /**
   * 视频人 / 物打点（assetId → 抽帧逐帧 YOLO → 空镜 / 单人 / 群像时间线段）。
   * 结果写回该资产旁挂 meta 的 `videoBeats` 字段并广播 asset:updated；
   * 资产非视频 / 工程切换导致放弃时返回 null；skipped 为环境性失败占位。
   */
  analyzeVideoBeats: (assetId: string) => Promise<import('./videoBeats').VideoBeatTags | null>
  /** 查询 ffmpeg/ffprobe 运行时状态（来源 / 版本 / 是否可一键安装；设置页展示） */
  getFfmpegStatus: () => Promise<import('./videoBeats').FfmpegRuntimeStatus>
  /** 一键下载安装 ffmpeg（缺 ffmpeg 时由设置页 / 调用点引导触发；耗时可达数分钟） */
  installFfmpeg: () => Promise<import('./videoBeats').VideoBeatInstallResult>
  /** 订阅 ffmpeg 一键安装的实时进度（下载 / 解压阶段；返回取消订阅函数） */
  onFfmpegInstallProgress: (
    callback: (payload: import('./videoBeats').FfmpegInstallProgress) => void
  ) => () => void
  /** 人声 / 伴奏分离：对白上 voice 轨、去 BGM 再混音 */
  separateAudio: (relativePath: string) => Promise<SeparateAudioResult>
  /** 复制选中资产的原始媒体文件到系统剪贴板（非缩略图） */
  copyAssetOriginalFiles: (
    assetIds: string[]
  ) => Promise<{ copied: number; mode: 'files' | 'text' }>
  findAssetReferences: (
    assetIds: string[]
  ) => Promise<import('./assetReferences').FindAssetReferencesResult>

  exportAssetPackage: (
    input: import('./assetPackage/types').ExportAssetPackageInput
  ) => Promise<import('./assetPackage/types').ExportAssetPackageResult>
  previewAssetPackage: (
    packPath?: string
  ) => Promise<import('./assetPackage/types').PreviewAssetPackageResult | null>
  importAssetPackage: (
    input?: import('./assetPackage/types').ImportAssetPackageInput
  ) => Promise<import('./assetPackage/types').ImportAssetPackageResult>

  listFolders: () => Promise<AssetFolder[]>
  createFolder: (input: CreateFolderInput) => Promise<AssetFolder>
  renameFolder: (folderId: string, name: string) => Promise<AssetFolder>
  deleteFolder: (input: DeleteFolderInput | string) => Promise<void>
  moveFolder: (input: MoveFolderInput) => Promise<AssetFolder>

  generateText: (input: GenerateTextInput) => Promise<GenerateTextResult>
  /** 决策判定：OpenRouter Decisions API（noul / choice / score），返回答案与可直接分支的结论 */
  generateDecisions: (input: GenerateDecisionsInput) => Promise<GenerateDecisionsResult>
  generateImage: (input: GenerateImageInput) => Promise<GenerateImageResult & { assetId?: string }>
  generateVideo: (input: GenerateVideoInput & { name?: string }) => Promise<GenerateVideoResult>
  generateSpeech: (input: GenerateSpeechInput) => Promise<GenerateSpeechResult>
  generateMusic: (input: GenerateMusicInput) => Promise<GenerateMusicAssetResult>
  /** 音效生成（声音资产；落盘 Cache/Sfx） */
  generateSoundEffect: (
    input: import('./modelProvider').GenerateSoundEffectInput
  ) => Promise<GenerateMusicAssetResult>
  generateModel3d: (input: GenerateModel3dInput) => Promise<GenerateModel3dResult>
  /** 空间世界生成（World Labs Marble）：文本 / 单图 / 多图生成可交互 3D 世界（GLB 网格） */
  generateSpatialWorld: (
    input: import('./modelProvider').GenerateSpatialWorldInput
  ) => Promise<import('./modelProvider').GenerateSpatialWorldResult>
  /** 空间世界导出：HQ 贴图 / 顶点色网格（GLB，登记为模型资产）或 PLY 泼溅（落文件） */
  exportWorld: (
    input: import('./modelProvider').ExportWorldInput
  ) => Promise<import('./modelProvider').ExportWorldResult>
  /**
   * 找回某个节点产出的世界 id（记录里的 `resourceId` 缺失时，按 operation id 重新问一次上游）。
   * 找不到返回 undefined —— 调用方据此照常报「没有 world_id」，不猜。
   */
  recoverSpatialWorldId: (input: {
    nodeId?: string
    assetId?: string
  }) => Promise<string | undefined>
  /** 对已有模型调用 Meshy/Tripo 独立 Rigging API */
  rigModel3d: (
    input: import('./modelProvider').RigModel3dInput
  ) => Promise<import('./modelProvider').RigModel3dResult>
  /** 对已有模型调用 Tripo 拆分 API（网格分割 / 智能分割） */
  segmentModel3d: (
    input: import('./modelProvider').SegmentModel3dInput
  ) => Promise<import('./modelProvider').SegmentModel3dResult>
  /**
   * 对已有模型调用 Tripo 网格后处理 / 骨骼动画：
   * 部件补全 / 重拓扑 / 绑骨检查 / 动画重定向。
   */
  postProcessModel3d: (
    input: import('./modelProvider').Model3dPostProcessInput
  ) => Promise<import('./modelProvider').Model3dPostProcessResult>
  /** 3D 重定向可选动画（Meshy 动作库；不支持的供应商返回空数组） */
  listModel3dAnimations: (
    input: import('./modelProvider').ListModel3dAnimationsInput
  ) => Promise<import('./modelProvider').Model3dAnimationAction[]>
  /** 音频转写：本地音频文件 → 带时间戳文本（语音识别） */
  transcribeAudio: (input: TranscribeAudioInput) => Promise<TranscribeAudioResult>
  /** 语义分析视频：切镜 / 关键帧 / 转写 / 人声 / 实体，写入 Semantic/<id>/ */
  semanticAnalyze: (
    input: import('./semanticTimeline').SemanticAnalyzeRequest
  ) => Promise<import('./semanticTimeline').SemanticAnalyzeResponse>
  /** 读取语义时间线证据（镜头 / 话语 / 关键帧） */
  semanticLoadEvidence: (
    timelineId: string
  ) => Promise<import('./semanticTimeline').SemanticEvidenceResponse>
  /**
   * 按 id 读取整份语义时间线文档（给"上游只给了空骨架"时兜底用）。
   * 读不到返回 null（不抛）。
   */
  semanticLoadTimeline: (
    timelineId: string
  ) => Promise<import('./semanticTimeline').SemanticTimeline | null>
  /** 保存（LLM 补全后的）语义时间线文档 */
  semanticSaveTimeline: (
    doc: import('./semanticTimeline').SemanticTimeline
  ) => Promise<{ ok: true }>
  /**
   * 语义重建：生成片段的拼接落盘（主进程 ffmpeg）。
   * 片段由节点执行器逐镜生成后传入；这里只负责拼接/混音/字幕与清单。
   */
  semanticRebuild: (
    input: import('./semanticTimeline').SemanticRebuildRequest
  ) => Promise<import('./semanticTimeline').SemanticRebuildResponse>
  /** AI 自由构图：仅规划预览 */
  planAiWorkflow: (input: PlanAiWorkflowInput) => Promise<PlanAiWorkflowResult>
  /** AI 自由构图：确认计划后落盘 */
  commitAiWorkflow: (input: CommitAiWorkflowInput) => Promise<CommitAiWorkflowResult>
  listVideoJobs: () => Promise<import('./videoJob').VideoJobRecord[]>
  getVideoJob: (localJobId: string) => Promise<import('./videoJob').VideoJobRecord | null>
  cancelVideoJob: (localJobId: string) => Promise<import('./videoJob').VideoJobRecord | null>
  listModels: (input: ListModelsInput) => Promise<CatalogModel[]>
  /** 音色 id → 展示名（仅音色为不透明 id 的供应商有内容；其余返回空对象） */
  listSpeechVoiceLabels: (input: SpeechVoiceLabelsInput) => Promise<Record<string, string>>
  /** 音频模态全量模型（设置页勾选时把 TTS / 转写 / 音乐的能力一并写进快照） */
  listAllAudioModels: (input: SpeechVoiceLabelsInput) => Promise<CatalogModel[]>
  listProviderKinds: () => Promise<ModelProviderKindMeta[]>
  listObjectStorageKinds: () => Promise<ObjectStorageKindMeta[]>

  getSettings: () => Promise<AppSettings>
  getBotChannels: () => Promise<BotChannelView[]>
  saveBotChannels: (input: BotChannelInput[]) => Promise<BotChannelView[]>
  testBotChannel: (input: BotChannelInput) => Promise<void>
  getRemoteBots: () => Promise<RemoteBotSettingsView>
  saveRemoteBots: (input: RemoteBotSettingsInput) => Promise<RemoteBotSettingsView>
  testBotNotification: (platform: BotPlatform) => Promise<void>
  startBotBinding: (bot: RemoteBotInput) => Promise<BotBindingView>
  getBotBinding: (id: string) => Promise<BotBindingView>
  cancelBotBinding: (id: string) => Promise<BotBindingView>
  onBotCommand: (handler: (input: BotCommand) => Promise<string>) => () => void
  getBotMessages: () => Promise<import('./bots').BotMessage[]>
  clearBotMessages: () => Promise<void>
  onBotMessagesChanged: (callback: () => void) => () => void
  setSettings: (settings: AppSettings) => Promise<AppSettings>
  /**
   * 订阅「设置已保存」广播（任何窗口保存都会触发）。
   *
   * 返回取消订阅函数；调用方必须在卸载时调用它 —— 窗口级监听不清会随重挂载累积。
   */
  onSettingsUpdated: (callback: (settings: AppSettings) => void) => () => void
  /**
   * 打开插件市场窗口（应用级功能，不需要打开工程）。
   * 单例语义：窗口已存在时聚焦它而不是再开一个。
   */
  openMarketplaceWindow: () => Promise<void>
  /**
   * 探测外部 MCP 服务并取回工具清单。失败时返回 `ok: false` 与原因，
   * **不抛异常** —— 连不上是配置阶段的家常事，调用方需要把原因显示在卡片上。
   */
  probeExternalMcp: (server: ExternalMcpServer) => Promise<ExternalMcpProbeResult>

  /** 拉取技能市场目录（`force` 跳过 1 小时 TTL，用于用户手动刷新） */
  fetchSkillMarket: (input?: { force?: boolean }) => Promise<SkillMarketFetchResult>
  /** 拉某条技能/工作流包的封面并转成 data URL（渲染层 CSP 不允许 https 图片直连） */
  fetchSkillCover: (id: string) => Promise<SkillCoverResult>
  /** 安装（或更新）一条技能与工作流包；`acceptMissingTypes` 是「缺依赖也要装」的逃生门 */
  installSkillMarket: (input: {
    id: string
    acceptMissingTypes?: boolean
    /**
     * 随包附带的技能包清单（来自索引条目）。主进程会重新校验路径与 SKILL.md，
     * 因此这里传的是「用户点的那一条条目」而不是一份需要被信任的数据。
     */
    skill?: SkillMarketManifest
    /**
     * 用户**明示同意**把技能包里的 `scripts/` 落到本机。
     *
     * 缺省 / false = 按老行为只装说明书与 references（脚本是会被 agent 执行的代码，
     * 界面必须先展示脚本清单再让用户点确认）；true 也要逐条过路径白名单与体积上限。
     */
    skillScriptsConsent?: boolean
    /**
     * 用户**明示同意**安装含可执行代码（`script.run` 节点）的工作流。
     *
     * 缺省 / false = 拒绝安装（含代码的工作流必须每次安装都先展示脚本清单再确认，不记忆）；
     * 代码在受限沙箱里跑（无 fs / 网络 / require），能力仅限节点声明且走应用治理。
     * 主进程以字面 `=== true` 为准，和 `skillScriptsConsent` 同一安全口径。
     */
    scriptConsent?: boolean
    /** 索引条目里的 Semantic Pack 清单（随工作流一并下载） */
    semanticPacks?: {
      files: Array<{ path: string; sizeBytes?: number }>
      sizeBytes?: number
    }
  }) => Promise<SkillMarketActionResult>
  uninstallSkillMarket: (id: string) => Promise<SkillMarketActionResult>
  /** 已安装清单 */
  listInstalledWorkflows: () => Promise<InstalledWorkflowRecordView[]>
  /** 读取已安装工作流的本体（「使用」时物化用） */
  readWorkflowBundle: (id: string) => Promise<WorkflowBundleResult>
  /**
   * 测试设置中指定 id 的 search provider 连通性；
   * 走该 provider 内置 adapter 的 assertAuth（一次轻量探测）。
   * 抛错表示鉴权 / 网络 / 协议层失败；返回 void 表示通过。
   */
  testSearchProvider: (input: { id: string }) => Promise<void>

  /** 查询本地视觉（YOLO）状态：推理进程 / 运行时 / 模型清单 */
  getYoloStatus: () => Promise<YoloStatus>
  /** 目标检测：本地 ONNX CPU 推理，输入图片路径 / dataUrl / RGBA */
  yoloDetect: (input: YoloInferenceInput) => Promise<YoloDetectResult>
  /** 实例分割：本地 ONNX CPU 推理，输出 mask 二值图 */
  yoloSegment: (input: YoloInferenceInput) => Promise<YoloSegmentResult>
  /** 人体姿态估计：本地 ONNX CPU 推理，输出 COCO 17 关键点 */
  yoloPose: (input: YoloInferenceInput) => Promise<YoloPoseResult>
  /**
   * 人脸关键点：本地两段式推理（BlazeFace 检测器 + FaceMesh 468 点），
   * 输出 468 点与 canonical-68 映射；两个模型缺一即抛错（调用方按能力可选处理）。
   */
  yoloFace: (input: YoloInferenceInput) => Promise<YoloFaceResult>
  /** 在系统文件管理器中打开 YOLO 模型目录（不存在则创建）；返回目录路径 */
  openYoloModelDir: () => Promise<string | null>
  /**
   * 官方可下载模型目录（detect/segment/pose × s/m/l/x + 人脸两段式，数据见 @shared/yoloCatalog）
   */
  getYoloModelCatalog: () => Promise<YoloCatalogModel[]>
  /**
   * 下载目录模型到模型目录（支持多任务并发下载；进度经 onYoloModelDownloadProgress 按 modelId 推送）。
   * `sourceUrl` 可选：覆盖目录里的地址（人脸两段式托管在本仓 Release），主进程按白名单校验。
   */
  downloadYoloModel: (modelId: string, sourceUrl?: string) => Promise<YoloModelOperationResult>
  /** 取消进行中的模型下载（传入 modelId 仅取消该模型；缺省取消全部进行中的下载） */
  cancelYoloModelDownload: (modelId?: string) => Promise<void>
  /** 删除模型目录中的某模型文件（内置随包模型删除后不会自动复活） */
  deleteYoloModel: (modelId: string) => Promise<YoloModelOperationResult>
  /** 弹系统目录选择器挑选 YOLO 模型目录；不写设置（由调用方结合 setSettings 落盘）；取消返回 null */
  chooseYoloModelDir: () => Promise<string | null>
  /** 立即把模型目录写入持久化设置（空字符串 = 恢复默认）；随后 getYoloStatus 即按新目录扫描 */
  setYoloModelDir: (dir: string) => Promise<void>
  /** 订阅模型下载实时进度（返回取消订阅函数） */
  onYoloModelDownloadProgress: (
    callback: (payload: YoloModelDownloadProgress) => void
  ) => () => void

  /** 查询本地 Whisper（whisper.cpp 引擎 + GGML 语音模型）状态 */
  getWhisperStatus: () => Promise<import('./whisperCatalog').WhisperRuntimeStatus>
  /** 一键下载并安装 whisper.cpp 便携版引擎到应用私有目录（Windows） */
  installWhisper: () => Promise<import('./videoBeats').VideoBeatInstallResult>
  /** 订阅 whisper.cpp 引擎安装进度 */
  onWhisperInstallProgress: (
    callback: (payload: import('./whisperCatalog').WhisperInstallProgress) => void
  ) => () => void
  /** 获取官方可下载的 Whisper GGML 模型目录 */
  getWhisperModelCatalog: () => Promise<import('./whisperCatalog').WhisperCatalogModel[]>
  /** 下载指定 Whisper GGML 模型到 local-models/whisper 目录 */
  downloadWhisperModel: (
    modelId: string
  ) => Promise<import('./whisperCatalog').WhisperOperationResult>
  /** 取消进行中的 Whisper 模型下载 */
  cancelWhisperModelDownload: (modelId?: string) => Promise<void>
  /** 删除已安装的 Whisper 模型文件 */
  deleteWhisperModel: (
    modelId: string
  ) => Promise<import('./whisperCatalog').WhisperOperationResult>
  /** 在系统文件管理器中打开 Whisper 模型目录 */
  openWhisperModelDir: () => Promise<string | null>
  /** 订阅 Whisper 模型下载进度 */
  onWhisperModelDownloadProgress: (
    callback: (payload: import('./whisperCatalog').WhisperModelDownloadProgress) => void
  ) => () => void

  getAppVersion: () => Promise<string>
  checkForUpdates: () => Promise<import('./update').AppUpdateCheckResult>
  installUpdate: () => Promise<{ ok: boolean; message?: string }>
  onUpdateEvent: (callback: (event: import('./update').AppUpdateEvent) => void) => () => void

  writeAutosave: (input: AutosaveWriteInput) => Promise<AutosaveEntry>
  listAutosaves: () => Promise<AutosaveManifest>
  readAutosave: (filter: Required<AutosaveFilter>) => Promise<AssetInfo | null>
  discardAutosave: (filter?: AutosaveFilter) => Promise<void>
  listPlugins: () => Promise<ExternalPluginManifest[]>

  saveGraphRunMedia: (input: SaveGraphRunMediaInput) => Promise<string>
  /** 将图执行剧本文本写入输出目录 */
  saveGraphRunText: (input: SaveGraphRunTextInput) => Promise<string>
  /** 读取工程内相对路径文本文件；不存在返回 null */
  readProjectFile: (relativePath: string) => Promise<string | null>
  /** 写入工程内相对路径文本文件；路径越界返回 false */
  writeProjectFile: (input: { relativePath: string; content: string }) => Promise<boolean>
  /** 检查工程内相对路径文件是否存在；路径越界或未打开工程返回 false */
  projectFileExists: (relativePath: string) => Promise<boolean>
  /** 删除图执行产物原图及缩略图 */
  deleteGraphRunMedia: (relativePath: string) => Promise<void>

  /** 弹出另存为对话框，将文本保存为文件；取消时返回 null */
  saveTextFile: (input: SaveTextFileInput) => Promise<string | null>

  /** 弹出另存为对话框，将二进制保存为文件；取消时返回 null */
  saveBinaryFile: (input: SaveBinaryFileInput) => Promise<string | null>

  /** 选择目录后批量写入文件；取消时返回 null */
  saveBinaryFilesToDirectory: (
    input: SaveBinaryFilesToDirectoryInput
  ) => Promise<SaveBinaryFilesToDirectoryResult | null>

  /** 导出成片时间线为 MP4（需本机 ffmpeg） */
  exportScriptTimeline: (input: TimelineExportInput) => Promise<TimelineExportResult>

  // ── 应用界面录制（教学视频的素材来源）──────────────────────────
  /** 开始录制应用窗口（HUD 会显示录制指示；参数超限时如实回报） */
  screenRecordStart: (input?: ScreenRecordStartInput) => Promise<ScreenRecordStartResult>
  /** 推进到下一步：更新 HUD（标题 / 高亮框 / 合成光标）并记下权威时间戳 */
  screenRecordStep: (
    input: import('./screenRecord').ScreenRecordStepInput
  ) => Promise<ScreenRecordStepResult>
  /** 结束录制：编码 MP4 落 Cache/Videos（不自动进资产库） */
  screenRecordStop: () => Promise<import('./screenRecord').ScreenRecordStopResult>
  /** 当前录制状态（未在录制时 recording=false） */
  screenRecordStatus: () => Promise<ScreenRecordStatusResult>
  /** 订阅 HUD 状态推送（录制期间持续更新） */
  onScreenRecordHud: (
    callback: (state: import('./screenRecord').ScreenRecordHudState) => void
  ) => () => void

  /** 渲染单个转场重叠窗口为可播放预览片段（与导出同一条 xfade 流水线；需本机 ffmpeg） */
  renderTimelineTransitionPreview: (
    input: TimelineTransitionPreviewInput
  ) => Promise<TimelineTransitionPreviewResult>

  /** 导出入选广告变体的生成图到用户选择目录 */
  exportAdVariants: (input: ExportAdVariantsInput) => Promise<ExportAdVariantsResult>

  /** 订阅成片导出进度（0~1） */
  onTimelineExportProgress: (callback: (payload: { progress: number }) => void) => () => void

  /** 订阅资产落盘更新（多窗口同步内存中的 assets） */
  onAssetUpdated: (callback: (asset: AssetInfo) => void) => () => void

  /** 订阅资产移除（多窗口同步内存中的 assets）。载荷为 `{ id, path }`：
   *  id 用来按引用收尾（编辑器 / 内存 cache），path 用来按目标路径
   *  反查对话产物卡上「已保存到资产库」的来源，让其正确回退为「未保存」。 */
  onAssetRemoved: (callback: (payload: { id: string; path: string }) => void) => () => void

  /** 订阅资产库文件夹变化（多窗口同步目录树） */
  onFoldersUpdated: (callback: () => void) => () => void

  /** 订阅视频打点进行中状态（自动打点：入队 / 执行开始 busy=true，结束 busy=false） */
  onVideoBeatBusyChanged: (
    callback: (payload: { assetId: string; busy: boolean }) => void
  ) => () => void

  /** 订阅持久化视频任务状态 */
  onVideoJobUpdated: (callback: (job: import('./videoJob').VideoJobRecord) => void) => () => void

  /** MCP：订阅主进程派发的工作流运行请求（渲染层受理后经 reportMcpTask 回报） */
  onMcpTaskRun: (callback: (payload: McpTaskRunPayload) => void) => () => void

  /** MCP：订阅 workflow_commit 落盘后的「打开工作流资产」请求 */
  onMcpWorkflowFocus: (callback: (payload: McpWorkflowFocusPayload) => void) => () => void

  /** MCP：渲染层回报任务受理 / 终态 */
  reportMcpTask: (payload: McpTaskReportPayload) => Promise<boolean>

  /** 对话一句话游戏卡「运行」：按资产 id 派发整图运行，返回 mcpTaskId */
  runOneSentenceGame: (assetId: string) => Promise<string>

  /** MCP：订阅主进程派发的图编辑操作批 */
  onMcpGraphEdit: (callback: (payload: McpGraphEditPayload) => void) => () => void

  /** MCP：渲染层回报图编辑结果 */
  reportMcpGraphEdit: (payload: McpGraphEditResultPayload) => Promise<boolean>

  /** MCP：订阅主进程派发的单枚图标精修回炉请求 */
  onMcpGraphIconRefine: (callback: (payload: McpGraphIconRefinePayload) => void) => () => void

  /** MCP：渲染层回报精修回炉结果 */
  reportMcpGraphIconRefine: (payload: McpGraphIconRefineResultPayload) => Promise<boolean>

  /** MCP：订阅主进程派发的渲染层能力作业（Spine 导出 / UI 部件提取） */
  onMcpRenderJob: (callback: (payload: McpRenderJobPayload) => void) => () => void

  /** MCP：渲染层回报能力作业结果 */
  reportMcpRenderJob: (payload: McpRenderJobResultPayload) => Promise<boolean>

  /** MCP：订阅 agent 通过 ask_user 工具发起的提问（渲染层展示选项列表，经 answerAskUser 回传） */
  onAskUser: (callback: (question: AskUserQuestion) => void) => () => void

  /** MCP：回传用户对 ask_user 提问的选择 */
  answerAskUser: (payload: AskUserAnswer) => Promise<boolean>

  /**
   * 审批：订阅 dsh 的沙箱升级审批请求（界面展示工具名与原因，让用户明确同意一次）。
   * 没有这个订阅者时 dsh 侧的请求会失败即关闭 —— 这正是缺省行为。
   */
  onApprovalRequest: (callback: (request: ApprovalRequestView) => void) => () => void

  /** 审批：回传用户的决定（`allow-once` / `reject`），由主进程写入回答文件 */
  answerApproval: (payload: ApprovalAnswer) => Promise<boolean>

  /** MCP：查询工具服务状态（端口 / token / 接入命令；未启动时返回 null） */
  getMcpInfo: () => Promise<McpServerInfo | null>

  /** MCP：应用端口 / 重置 token 修改并重启工具服务，返回重启后的状态 */
  restartMcpServer: (input: McpRestartInput) => Promise<McpServerInfo | null>

  /** MCP：查询 Blender 工具面当前状态。`probe: true` 时等探活完成（Cook 用，避免首次空缓存） */
  getBlenderMcpInfo: (input?: { probe?: boolean }) => Promise<McpBlenderBridgeInfo | null>

  /** MCP：应用 Blender 配置（落盘 + 断开重连 + 立即探活），返回探活后的状态 */
  restartBlenderMcp: (input: McpBlenderRestartInput) => Promise<McpBlenderBridgeInfo>

  /**
   * MCP：直接调用一个 Blender 工具（限于 BLENDER_TOOLS 中已登记的工具）。
   * UI 侧典型用途：3D 导演台 AI 姿势生成把渲染层拼好的 Python 脚本送进 Blender 跑，再读 stdout 拿回 bone 旋转。
   */
  runBlenderMcpTool: (input: RunBlenderMcpToolInput) => Promise<McpToolCallOutcome>

  /** Blender：3D 白模预演渲染（建白模场景 → 逐镜渲染 MP4/PNG，落 Cache/BlenderPreviz） */
  renderBlenderPreviz: (input: BlenderPrevizRenderInput) => Promise<BlenderPrevizRenderResult>

  /** MCP：订阅旁路生成活动更新（生成中 / 完成 / 失败） */
  onMcpActivityUpdated: (callback: (activity: McpActivity) => void) => () => void

  /** MCP：订阅旁路生成活动清空（工程关闭时） */
  onMcpActivityCleared: (callback: () => void) => () => void

  /** MCP：查询当前旁路生成活动列表 */
  listMcpActivities: () => Promise<McpActivity[]>

  /** Harness：查询 DeepSeek Harness 接入状态 */
  getHarnessStatus: () => Promise<HarnessStatus>
  listAgentModels: (id: import('./agents').ExternalAgentId) => Promise<string[]>
  getAgentAccountStatus: (
    id: import('./agentAccountStatus').AccountAgentId,
    refresh?: boolean
  ) => Promise<import('./agentAccountStatus').AgentAccountStatus>
  loginAgent: (
    id: import('./agentAccountStatus').AccountAgentId
  ) => Promise<import('./agentAccountStatus').AgentLoginResult>
  controlAgentWorkflow: (input: import('./agentWorkflow').WorkflowControl) => Promise<boolean>
  agentCatalog: (
    connection?: import('./agents').AgentConnection | null
  ) => Promise<import('./agents').AgentCatalog>

  /** Harness：运行一次对话任务（事件通过 onHarnessEvent 推送） */
  runHarnessTask: (input: HarnessRunInput) => Promise<HarnessRunResult>
  rsiLibrary: (input: RsiLibraryInput) => Promise<RsiLibrary>

  /** Harness：排队并等待本轮结束（图节点 Cook） */
  runHarnessJobWait: (input: HarnessJobWaitInput) => Promise<HarnessJobWaitResult>

  /** 准备 Blender dsh 作业目录（拷输入 GLB、写 brief） */
  prepareBlenderDshJob: (input: PrepareBlenderDshJobInput) => Promise<PrepareBlenderDshJobResult>

  /** 人形蒙皮：对当前 Blender 场景跑硬 QA，可选截图落盘 */
  evaluateBlenderDshJob: (input: EvaluateBlenderDshJobInput) => Promise<EvaluateBlenderDshJobResult>

  /** 验收导出 GLB 并落入 Cache/Models */
  finalizeBlenderDshJob: (input: FinalizeBlenderDshJobInput) => Promise<{
    relativePath: string
    result: import('./blenderDshJob').BlenderJobResult
  }>

  /** 清理 Blender dsh 作业目录 */
  cleanupBlenderDshJob: (jobId: string) => Promise<void>

  /**
   * 主进程 npm + node build.mjs 构建并内联为单 HTML。
   * 仅剩兼容层的 `asset.gamePlay` 节点 cook 既有工程在用（游戏生成走 MCP gameplay_*）。
   */
  buildGamePlayProject: (input: BuildGamePlayProjectInput) => Promise<BuildGamePlayProjectResult>

  /** Harness：中止当前任务（传入 sessionId 时仅中止该会话，缺省中止全部活跃会话） */
  abortHarnessTask: (sessionId?: string) => Promise<void>

  /** Harness：闲时预热常驻 dsh worker */
  prewarmHarness: () => Promise<{ ok: boolean; message?: string }>

  /** Skills：查询 dsh / Claude Code 技能目录信息 */
  getDshSkillsInfo: () => Promise<DshSkillsInfo>

  /** Skills：在系统文件管理器中打开 dsh 技能目录（不存在则先创建） */
  openDshSkillsDir: () => Promise<void>

  /** Skills：写入一个示例 SKILL.md 模板（同名已存在则跳过） */
  writeDshSkillsTemplate: () => Promise<DshSkillsTemplateResult>

  /** Skills：查询本次会话可用技能清单（含完整 Claude Code 元数据，供 `/` 斜杠菜单与技能调试视图使用） */
  getSessionSkills: (workspace?: string) => Promise<SessionSkill[]>

  /** Skills：探测 GitHub 仓库或子目录中的 Claude Code 技能清单 */
  inspectGitHubSkills: (input: { url: string }) => Promise<GitHubSkillInspectResult>

  /** Skills：从 GitHub 仓库直接下载并安装 Claude Code 技能 */
  installGitHubSkills: (input: InstallGitHubSkillsInput) => Promise<InstallGitHubSkillsResult>

  /** Skills：卸载已安装技能 */
  uninstallSkill: (name: string) => Promise<{ ok: boolean; error?: string }>

  /** Harness：删除会话在磁盘上的持久化记录（对应前端 ChatSession.id，删完不可恢复） */
  deleteHarnessSession: (sessionId: string) => Promise<void>

  /** Harness：导出会话日志为 .zip 压缩包 */
  exportHarnessSession: (input: ExportHarnessSessionInput) => Promise<ExportHarnessSessionResult>

  /** Harness：在指定用户轮次处回退或分叉会话 */
  rewindHarnessSession: (input: RewindHarnessSessionInput) => Promise<RewindHarnessSessionResult>

  /** Harness：跨会话全文检索历史记录 */
  searchHarnessSessions: (input: SearchHarnessSessionsInput) => Promise<SearchHarnessSessionsResult>

  /** Harness：控制多轮目标执行器（/goal pause|resume|end） */
  controlHarnessGoal: (
    input: ControlHarnessGoalInput
  ) => Promise<{ ok: boolean; goal?: HarnessGoalView | null; error?: string }>

  /** Harness：取消会话内待触发的定时提醒 */
  deleteHarnessSchedule: (
    input: DeleteHarnessScheduleInput
  ) => Promise<{ ok: boolean; schedules?: HarnessScheduleView[]; error?: string }>

  /** Harness：打开、定位、读取或保存交付物文件 */
  openHarnessFile: (input: OpenHarnessFileInput) => Promise<OpenHarnessFileResult>
  listHarnessFiles: (input: ListHarnessFilesInput) => Promise<ListHarnessFilesResult>

  /** Harness：盘中实时转向（向正在运行的 Turn / 子代理立即注入纠偏指令） */
  steerHarnessTurn: (input: SteerHarnessTurnInput) => Promise<SteerHarnessTurnResult>

  /** Harness：实时切换当前会话沙箱受限模式（workspace-write / danger-full-access） */
  setHarnessSandboxMode: (input: SetHarnessSandboxModeInput) => Promise<{ ok: boolean }>

  /** Harness：画布 / 异步作业响应式事件触发器 */
  notifyHarnessCanvasEvent: (input: HarnessCanvasEventInput) => Promise<HarnessCanvasEventResult>

  /** Harness：订阅任务事件流 */
  onHarnessEvent: (callback: (event: HarnessEvent) => void) => () => void

  /** Git：采集工程当前变更（AI 对话的变更预览用；只读，不写仓库） */
  getGitStatus: (workspace?: string) => Promise<GitStatusResult>

  sessionWorktree: (
    input: import('./sessionWorktree').SessionWorktreeInput
  ) => Promise<import('./sessionWorktree').SessionWorktreeState>

  /** Git：读取单个文件的统一 diff（未跟踪文件返回合成的新增全文） */
  getGitFileDiff: (input: GitFileDiffInput) => Promise<GitFileDiffResult>

  /** 工程：扫描本轮直接落盘的产物（`Output/` 与 `Cache/` 下的可预览媒体；只读，不写盘） */
  scanProjectOutputs: (input: ProjectScanOutputsInput) => Promise<ProjectScanOutputsResult>

  /** 从拖放/选择的 File 对象解析本地绝对路径（Electron webUtils） */
  getPathForFile: (file: File) => string

  /** 游戏生产管线：将游戏资产包直接增量同步到本地 Godot 4 / Unity 工程目录（保留已有 Unity .meta GUID） */
  syncGameEngineBundle: (
    input: import('./gameAssets').SyncGameEngineBundleInput
  ) => Promise<import('./gameAssets').SyncGameEngineBundleResult>
}
