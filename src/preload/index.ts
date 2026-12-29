import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { IpcChannels, type StudioApi } from '@shared/ipc'
import type { ScreenRecordHudState } from '@shared/screenRecord'
import type { AppSettings, AssetInfo, ProjectConfig } from '@shared/domain'
import type {
  ApprovalAnswer,
  ApprovalRequestView,
  AskUserAnswer,
  AskUserQuestion,
  McpGraphEditResultPayload,
  McpGraphEditPayload,
  McpGraphIconRefinePayload,
  McpGraphIconRefineResultPayload,
  McpRenderJobPayload,
  McpRenderJobResultPayload,
  McpTaskReportPayload,
  McpTaskRunPayload,
  McpWorkflowFocusPayload
} from '@shared/ipc'
import type {
  AttachAssetFileInput,
  AttachAssetRelativeInput,
  AssetImportProgress,
  CreateAssetInput,
  CreateFolderInput,
  CreateProjectInput,
  ImportAssetsInput,
  ReimportAssetsInput,
  AutosaveFilter,
  AutosaveWriteInput,
  SaveTextFileInput,
  SaveBinaryFileInput,
  SaveGraphRunMediaInput,
  SaveGraphRunTextInput,
  DeleteFolderInput,
  MoveFolderInput
} from '@shared/ipc'

const api: StudioApi = {
  createProject: (input: CreateProjectInput) =>
    ipcRenderer.invoke(IpcChannels.PROJECT_CREATE, input),
  openProject: (projectJsonPath: string) =>
    ipcRenderer.invoke(IpcChannels.PROJECT_OPEN, projectJsonPath),
  restoreLastProject: () => ipcRenderer.invoke(IpcChannels.PROJECT_RESTORE_LAST),
  isChatProjectDirectory: (path: string) =>
    ipcRenderer.invoke(IpcChannels.CHAT_PROJECT_IS_DIRECTORY, path),
  saveProject: (config: ProjectConfig) => ipcRenderer.invoke(IpcChannels.PROJECT_SAVE, config),
  getRecentProjects: () => ipcRenderer.invoke(IpcChannels.PROJECT_GET_RECENT),
  removeRecentProject: (projectJsonPath: string) =>
    ipcRenderer.invoke(IpcChannels.PROJECT_REMOVE_RECENT, projectJsonPath),
  closeProject: () => ipcRenderer.invoke(IpcChannels.PROJECT_CLOSE),
  selectDirectory: () => ipcRenderer.invoke(IpcChannels.DIALOG_SELECT_DIRECTORY),
  selectProject: () => ipcRenderer.invoke(IpcChannels.DIALOG_SELECT_PROJECT),
  selectFiles: (filters?) => ipcRenderer.invoke(IpcChannels.DIALOG_SELECT_FILES, filters),
  gameNative: (input) => ipcRenderer.invoke(IpcChannels.GAME_NATIVE, input),
  gameNativeJob: (input) => ipcRenderer.invoke(IpcChannels.GAME_NATIVE_JOB, input),
  writeClipboardText: (text: string) => ipcRenderer.invoke(IpcChannels.CLIPBOARD_WRITE_TEXT, text),
  openGameplayDocument: (html: string) =>
    ipcRenderer.invoke(IpcChannels.GAMEPLAY_OPEN_DOCUMENT, html),
  releaseGameplayDocument: (urlOrId: string) =>
    ipcRenderer.invoke(IpcChannels.GAMEPLAY_RELEASE_DOCUMENT, urlOrId),
  inspectGameWorkspace: (workspace) =>
    ipcRenderer.invoke(IpcChannels.GAME_WORKSPACE_INSPECT, workspace),
  readGameWorkspaceHtml: (input) => ipcRenderer.invoke(IpcChannels.GAME_WORKSPACE_READ, input),
  exportGameWorkspaceHtml: (input) => ipcRenderer.invoke(IpcChannels.GAME_WORKSPACE_EXPORT, input),
  createGameWorkspace: (input) => ipcRenderer.invoke(IpcChannels.GAME_WORKSPACE_CREATE, input),
  buildGameWorkspace: (input) => ipcRenderer.invoke(IpcChannels.GAME_WORKSPACE_BUILD, input),
  gameWorkspaceJob: (input) => ipcRenderer.invoke(IpcChannels.GAME_WORKSPACE_JOB, input),
  gameStudio: (input) => ipcRenderer.invoke(IpcChannels.GAME_STUDIO, input),
  gameAgentDesk: (input) => ipcRenderer.invoke(IpcChannels.GAME_AGENT_DESK, input),
  manageGameVersions: (input) => ipcRenderer.invoke(IpcChannels.GAME_VERSIONS, input),

  listAssets: () => ipcRenderer.invoke(IpcChannels.ASSET_LIST),
  importAssets: (input: ImportAssetsInput) => ipcRenderer.invoke(IpcChannels.ASSET_IMPORT, input),
  onAssetImportProgress: (callback) => {
    const listener = (_event: unknown, payload: AssetImportProgress): void => {
      callback(payload)
    }
    ipcRenderer.on(IpcChannels.ASSET_IMPORT_PROGRESS, listener)
    return () => ipcRenderer.removeListener(IpcChannels.ASSET_IMPORT_PROGRESS, listener)
  },
  reimportAssets: (input: ReimportAssetsInput) =>
    ipcRenderer.invoke(IpcChannels.ASSET_REIMPORT, input),
  createAsset: (input: CreateAssetInput) => ipcRenderer.invoke(IpcChannels.ASSET_CREATE, input),
  deleteAsset: (assetId: string) => ipcRenderer.invoke(IpcChannels.ASSET_DELETE, assetId),
  findAssetReferences: (assetIds: string[]) =>
    ipcRenderer.invoke(IpcChannels.ASSET_FIND_REFERENCES, assetIds),
  renameAsset: (assetId: string, name: string) =>
    ipcRenderer.invoke(IpcChannels.ASSET_RENAME, assetId, name),
  updateAsset: (asset: AssetInfo) => ipcRenderer.invoke(IpcChannels.ASSET_UPDATE, asset),
  attachAssetFile: (input: AttachAssetFileInput) =>
    ipcRenderer.invoke(IpcChannels.ASSET_ATTACH_FILE, input),
  attachAssetRelative: (input: AttachAssetRelativeInput) =>
    ipcRenderer.invoke(IpcChannels.ASSET_ATTACH_RELATIVE, input),
  saveProjectAsset: (input) => ipcRenderer.invoke(IpcChannels.ASSET_SAVE_PROJECT_FILE, input),
  getAssetFileUrl: (relativePath: string) =>
    ipcRenderer.invoke(IpcChannels.ASSET_GET_FILE_URL, relativePath),
  getAssetPreviewUrl: (relativePath: string) =>
    ipcRenderer.invoke(IpcChannels.ASSET_GET_PREVIEW_URL, relativePath),
  saveModelThumbnail: (input) => ipcRenderer.invoke(IpcChannels.ASSET_SAVE_MODEL_THUMBNAIL, input),
  writeAssetText: (input) => ipcRenderer.invoke(IpcChannels.ASSET_WRITE_TEXT, input),
  getAssetMediaDataUrl: (relativePath: string) =>
    ipcRenderer.invoke(IpcChannels.ASSET_MEDIA_DATA_URL, relativePath),
  uploadMediaToObjectStorage: (relativePath: string) =>
    ipcRenderer.invoke(IpcChannels.OBJECT_STORAGE_UPLOAD_MEDIA, relativePath),
  showAssetInFolder: (assetId: string) =>
    ipcRenderer.invoke(IpcChannels.ASSET_SHOW_IN_FOLDER, assetId),
  openAssetWithDefaultApp: (relativePath: string) =>
    ipcRenderer.invoke(IpcChannels.ASSET_OPEN_WITH_DEFAULT_APP, relativePath),
  showFolderInFolder: (folderId: string) =>
    ipcRenderer.invoke(IpcChannels.ASSET_SHOW_FOLDER, folderId),
  detectVideoKeyframes: (relativePath: string) =>
    ipcRenderer.invoke(IpcChannels.VIDEO_DETECT_KEYFRAMES, relativePath),
  extractVideoFrames: (relativePath: string, count: number) =>
    ipcRenderer.invoke(IpcChannels.VIDEO_EXTRACT_FRAMES, { relativePath, count }),
  grabVideoFramesAtTimestamps: (
    relativePath: string,
    timestamps: number[],
    options?: { width?: number }
  ) =>
    ipcRenderer.invoke(IpcChannels.VIDEO_GRAB_TIMESTAMPS, {
      relativePath,
      timestamps,
      options
    }),
  analyzeVideoBeats: (assetId: string) =>
    ipcRenderer.invoke(IpcChannels.VIDEO_BEAT_ANALYZE, assetId),
  getFfmpegStatus: () => ipcRenderer.invoke(IpcChannels.FFMPEG_STATUS),
  installFfmpeg: () => ipcRenderer.invoke(IpcChannels.FFMPEG_INSTALL),
  onFfmpegInstallProgress: (callback) => {
    const listener = (
      _event: unknown,
      payload: import('@shared/videoBeats').FfmpegInstallProgress
    ): void => {
      callback(payload)
    }
    ipcRenderer.on(IpcChannels.FFMPEG_INSTALL_PROGRESS, listener)
    return () => ipcRenderer.removeListener(IpcChannels.FFMPEG_INSTALL_PROGRESS, listener)
  },
  separateAudio: (relativePath: string) =>
    ipcRenderer.invoke(IpcChannels.AUDIO_SEPARATE, relativePath),
  copyAssetOriginalFiles: (assetIds: string[]) =>
    ipcRenderer.invoke(IpcChannels.ASSET_COPY_ORIGINAL_FILES, assetIds),

  exportAssetPackage: (input) => ipcRenderer.invoke(IpcChannels.ASSET_PACKAGE_EXPORT, input),
  previewAssetPackage: (packPath?) =>
    ipcRenderer.invoke(IpcChannels.ASSET_PACKAGE_PREVIEW, packPath),
  importAssetPackage: (input) => ipcRenderer.invoke(IpcChannels.ASSET_PACKAGE_IMPORT, input ?? {}),

  listFolders: () => ipcRenderer.invoke(IpcChannels.FOLDER_LIST),
  createFolder: (input: CreateFolderInput) => ipcRenderer.invoke(IpcChannels.FOLDER_CREATE, input),
  renameFolder: (folderId: string, name: string) =>
    ipcRenderer.invoke(IpcChannels.FOLDER_RENAME, folderId, name),
  deleteFolder: (input: DeleteFolderInput | string) =>
    ipcRenderer.invoke(
      IpcChannels.FOLDER_DELETE,
      typeof input === 'string' ? { folderId: input, mode: 'hoist' as const } : input
    ),
  moveFolder: (input: MoveFolderInput) => ipcRenderer.invoke(IpcChannels.FOLDER_MOVE, input),

  generateText: (input) => ipcRenderer.invoke(IpcChannels.GEN_TEXT, input),
  generateImage: (input) => ipcRenderer.invoke(IpcChannels.GEN_IMAGE, input),
  generateVideo: (input) => ipcRenderer.invoke(IpcChannels.GEN_VIDEO, input),
  generateSpeech: (input) => ipcRenderer.invoke(IpcChannels.GEN_SPEECH, input),
  listSpeechVoiceLabels: (input) => ipcRenderer.invoke(IpcChannels.LIST_SPEECH_VOICE_LABELS, input),
  listAllAudioModels: (input) => ipcRenderer.invoke(IpcChannels.LIST_ALL_AUDIO_MODELS, input),
  generateMusic: (input) => ipcRenderer.invoke(IpcChannels.GEN_MUSIC, input),
  generateSoundEffect: (input) => ipcRenderer.invoke(IpcChannels.GEN_SOUND_EFFECT, input),
  generateDecisions: (input) => ipcRenderer.invoke(IpcChannels.GEN_DECISIONS, input),
  generateModel3d: (input) => ipcRenderer.invoke(IpcChannels.GEN_MODEL3D, input),
  generateSpatialWorld: (input) => ipcRenderer.invoke(IpcChannels.GEN_SPATIAL_WORLD, input),
  exportWorld: (input) => ipcRenderer.invoke(IpcChannels.GEN_SPATIAL_WORLD_EXPORT, input),
  recoverSpatialWorldId: (input) =>
    ipcRenderer.invoke(IpcChannels.GEN_SPATIAL_WORLD_RECOVER_ID, input),
  rigModel3d: (input) => ipcRenderer.invoke(IpcChannels.RIG_MODEL3D, input),
  segmentModel3d: (input) => ipcRenderer.invoke(IpcChannels.SEGMENT_MODEL3D, input),
  postProcessModel3d: (input) => ipcRenderer.invoke(IpcChannels.POST_PROCESS_MODEL3D, input),
  listModel3dAnimations: (input) => ipcRenderer.invoke(IpcChannels.LIST_MODEL3D_ANIMATIONS, input),
  transcribeAudio: (input) => ipcRenderer.invoke(IpcChannels.TRANSCRIBE_AUDIO, input),
  semanticAnalyze: (input) => ipcRenderer.invoke(IpcChannels.SEMANTIC_ANALYZE, input),
  semanticLoadEvidence: (timelineId) =>
    ipcRenderer.invoke(IpcChannels.SEMANTIC_LOAD_EVIDENCE, timelineId),
  semanticLoadTimeline: (timelineId) =>
    ipcRenderer.invoke(IpcChannels.SEMANTIC_LOAD_TIMELINE, timelineId),
  semanticSaveTimeline: (doc) => ipcRenderer.invoke(IpcChannels.SEMANTIC_SAVE_TIMELINE, doc),
  semanticRebuild: (input) => ipcRenderer.invoke(IpcChannels.SEMANTIC_REBUILD, input),
  planAiWorkflow: (input) => ipcRenderer.invoke(IpcChannels.GEN_AI_WORKFLOW_PLAN, input),
  commitAiWorkflow: (input) => ipcRenderer.invoke(IpcChannels.GEN_AI_WORKFLOW_COMMIT, input),
  listVideoJobs: () => ipcRenderer.invoke(IpcChannels.VIDEO_JOB_LIST),
  getVideoJob: (localJobId) => ipcRenderer.invoke(IpcChannels.VIDEO_JOB_GET, localJobId),
  cancelVideoJob: (localJobId) => ipcRenderer.invoke(IpcChannels.VIDEO_JOB_CANCEL, localJobId),
  listModels: (input) => ipcRenderer.invoke(IpcChannels.MODELS_LIST, input),
  listProviderKinds: () => ipcRenderer.invoke(IpcChannels.PROVIDERS_LIST_KINDS),
  listObjectStorageKinds: () => ipcRenderer.invoke(IpcChannels.OBJECT_STORAGE_LIST_KINDS),

  getSettings: () => ipcRenderer.invoke(IpcChannels.SETTINGS_GET),
  getBotChannels: () => ipcRenderer.invoke(IpcChannels.BOT_CHANNELS_GET),
  saveBotChannels: (channels) => ipcRenderer.invoke(IpcChannels.BOT_CHANNELS_SAVE, channels),
  testBotChannel: (channel) => ipcRenderer.invoke(IpcChannels.BOT_CHANNEL_TEST, channel),
  getRemoteBots: () => ipcRenderer.invoke(IpcChannels.BOT_REMOTE_GET),
  getBotMessages: () => ipcRenderer.invoke(IpcChannels.BOT_MESSAGES_GET),
  clearBotMessages: () => ipcRenderer.invoke(IpcChannels.BOT_MESSAGES_CLEAR),
  onBotMessagesChanged: (callback) => {
    const listener = () => callback()
    ipcRenderer.on(IpcChannels.BOT_MESSAGES_CHANGED, listener)
    return () => ipcRenderer.removeListener(IpcChannels.BOT_MESSAGES_CHANGED, listener)
  },
  saveRemoteBots: (input) => ipcRenderer.invoke(IpcChannels.BOT_REMOTE_SAVE, input),
  testBotNotification: (platform) =>
    ipcRenderer.invoke(IpcChannels.BOT_NOTIFICATION_TEST, platform),
  startBotBinding: (bot) => ipcRenderer.invoke(IpcChannels.BOT_BIND_START, bot),
  getBotBinding: (id) => ipcRenderer.invoke(IpcChannels.BOT_BIND_GET, id),
  cancelBotBinding: (id) => ipcRenderer.invoke(IpcChannels.BOT_BIND_CANCEL, id),
  onBotCommand: (handler) => {
    const listener = async (
      _event: unknown,
      id: string,
      command: import('@shared/bots').BotCommand
    ) => {
      const result = await handler(command).catch(() => 'Unable to process command. Check /status.')
      ipcRenderer.send(IpcChannels.BOT_REPLY, id, result)
    }
    ipcRenderer.on(IpcChannels.BOT_COMMAND, listener)
    return () => ipcRenderer.removeListener(IpcChannels.BOT_COMMAND, listener)
  },
  setSettings: (settings: AppSettings) => ipcRenderer.invoke(IpcChannels.SETTINGS_SET, settings),
  onSettingsUpdated: (callback: (settings: AppSettings) => void) => {
    const listener = (_event: unknown, settings: AppSettings): void => callback(settings)
    ipcRenderer.on(IpcChannels.SETTINGS_UPDATED, listener)
    return () => ipcRenderer.removeListener(IpcChannels.SETTINGS_UPDATED, listener)
  },
  openMarketplaceWindow: () => ipcRenderer.invoke(IpcChannels.MARKETPLACE_OPEN_WINDOW),
  probeExternalMcp: (server) =>
    ipcRenderer.invoke(
      IpcChannels.MCP_EXTERNAL_PROBE,
      server ? JSON.parse(JSON.stringify(server)) : server
    ),

  fetchSkillMarket: (input) => ipcRenderer.invoke(IpcChannels.SKILL_MARKET_FETCH, input),
  fetchSkillCover: (id) => ipcRenderer.invoke(IpcChannels.SKILL_MARKET_COVER, id),
  installSkillMarket: (input) => ipcRenderer.invoke(IpcChannels.SKILL_MARKET_INSTALL, input),
  uninstallSkillMarket: (id) => ipcRenderer.invoke(IpcChannels.SKILL_MARKET_UNINSTALL, id),
  listInstalledWorkflows: () => ipcRenderer.invoke(IpcChannels.SKILL_MARKET_INSTALLED),
  readWorkflowBundle: (id) => ipcRenderer.invoke(IpcChannels.SKILL_MARKET_BUNDLE, id),
  testSearchProvider: (input: { id: string }) =>
    ipcRenderer.invoke(IpcChannels.SEARCH_TEST_CONNECTION, input),

  getYoloStatus: () => ipcRenderer.invoke(IpcChannels.YOLO_STATUS),
  yoloDetect: (input) => ipcRenderer.invoke(IpcChannels.YOLO_DETECT, input),
  yoloSegment: (input) => ipcRenderer.invoke(IpcChannels.YOLO_SEGMENT, input),
  yoloPose: (input) => ipcRenderer.invoke(IpcChannels.YOLO_POSE, input),
  yoloFace: (input) => ipcRenderer.invoke(IpcChannels.YOLO_FACE, input),
  yoloSam2: (input) => ipcRenderer.invoke(IpcChannels.YOLO_SAM2, input),
  openYoloModelDir: () => ipcRenderer.invoke(IpcChannels.YOLO_OPEN_MODEL_DIR),
  getYoloModelCatalog: () => ipcRenderer.invoke(IpcChannels.YOLO_MODEL_CATALOG),
  downloadYoloModel: (modelId: string, sourceUrl?: string) =>
    ipcRenderer.invoke(IpcChannels.YOLO_MODEL_DOWNLOAD, modelId, sourceUrl),
  cancelYoloModelDownload: (modelId?: string) =>
    ipcRenderer.invoke(IpcChannels.YOLO_MODEL_DOWNLOAD_CANCEL, modelId),
  deleteYoloModel: (modelId: string) => ipcRenderer.invoke(IpcChannels.YOLO_MODEL_DELETE, modelId),
  chooseYoloModelDir: () => ipcRenderer.invoke(IpcChannels.YOLO_MODEL_DIR_CHOOSE),
  setYoloModelDir: (dir: string) => ipcRenderer.invoke(IpcChannels.YOLO_MODEL_DIR_SET, dir),
  onYoloModelDownloadProgress: (callback) => {
    const listener = (
      _event: unknown,
      payload: import('@shared/yolo').YoloModelDownloadProgress
    ): void => {
      callback(payload)
    }
    ipcRenderer.on(IpcChannels.YOLO_MODEL_DOWNLOAD_PROGRESS, listener)
    return () => ipcRenderer.removeListener(IpcChannels.YOLO_MODEL_DOWNLOAD_PROGRESS, listener)
  },
  recognizeImageText: (input: { dataUrl: string }) =>
    ipcRenderer.invoke(IpcChannels.VISION_OCR_RECOGNIZE, input),

  getWhisperStatus: () => ipcRenderer.invoke(IpcChannels.WHISPER_STATUS),
  installWhisper: () => ipcRenderer.invoke(IpcChannels.WHISPER_INSTALL),
  onWhisperInstallProgress: (callback) => {
    const listener = (
      _event: unknown,
      payload: import('@shared/whisperCatalog').WhisperInstallProgress
    ): void => {
      callback(payload)
    }
    ipcRenderer.on(IpcChannels.WHISPER_INSTALL_PROGRESS, listener)
    return () => ipcRenderer.removeListener(IpcChannels.WHISPER_INSTALL_PROGRESS, listener)
  },
  getWhisperModelCatalog: () => ipcRenderer.invoke(IpcChannels.WHISPER_MODEL_CATALOG),
  downloadWhisperModel: (modelId: string) =>
    ipcRenderer.invoke(IpcChannels.WHISPER_MODEL_DOWNLOAD, modelId),
  cancelWhisperModelDownload: (modelId?: string) =>
    ipcRenderer.invoke(IpcChannels.WHISPER_MODEL_DOWNLOAD_CANCEL, modelId),
  deleteWhisperModel: (modelId: string) =>
    ipcRenderer.invoke(IpcChannels.WHISPER_MODEL_DELETE, modelId),
  openWhisperModelDir: () => ipcRenderer.invoke(IpcChannels.WHISPER_OPEN_MODEL_DIR),
  onWhisperModelDownloadProgress: (callback) => {
    const listener = (
      _event: unknown,
      payload: import('@shared/whisperCatalog').WhisperModelDownloadProgress
    ): void => {
      callback(payload)
    }
    ipcRenderer.on(IpcChannels.WHISPER_MODEL_DOWNLOAD_PROGRESS, listener)
    return () => ipcRenderer.removeListener(IpcChannels.WHISPER_MODEL_DOWNLOAD_PROGRESS, listener)
  },

  getAppVersion: () => ipcRenderer.invoke(IpcChannels.APP_GET_VERSION),
  checkForUpdates: () => ipcRenderer.invoke(IpcChannels.UPDATE_CHECK),
  installUpdate: () => ipcRenderer.invoke(IpcChannels.UPDATE_INSTALL),
  onUpdateEvent: (callback) => {
    const listener = (_event: unknown, payload: import('@shared/update').AppUpdateEvent): void => {
      callback(payload)
    }
    ipcRenderer.on(IpcChannels.UPDATE_EVENT, listener)
    return () => ipcRenderer.removeListener(IpcChannels.UPDATE_EVENT, listener)
  },

  writeAutosave: (input: AutosaveWriteInput) =>
    ipcRenderer.invoke(IpcChannels.AUTOSAVE_WRITE, input),
  listAutosaves: () => ipcRenderer.invoke(IpcChannels.AUTOSAVE_LIST),
  readAutosave: (filter: Required<AutosaveFilter>) =>
    ipcRenderer.invoke(IpcChannels.AUTOSAVE_READ, filter),
  discardAutosave: (filter?: AutosaveFilter) =>
    ipcRenderer.invoke(IpcChannels.AUTOSAVE_DISCARD, filter),
  listPlugins: () => ipcRenderer.invoke(IpcChannels.PLUGIN_LIST),

  saveGraphRunMedia: (input: SaveGraphRunMediaInput) =>
    ipcRenderer.invoke(IpcChannels.GRAPH_SAVE_RUN_MEDIA, input),
  saveGraphRunText: (input: SaveGraphRunTextInput) =>
    ipcRenderer.invoke(IpcChannels.GRAPH_SAVE_RUN_TEXT, input),
  readProjectFile: (relativePath: string) =>
    ipcRenderer.invoke(IpcChannels.PROJECT_READ_FILE, relativePath),
  writeProjectFile: (input: { relativePath: string; content: string }) =>
    ipcRenderer.invoke(IpcChannels.PROJECT_WRITE_FILE, input),
  projectFileExists: (relativePath: string) =>
    ipcRenderer.invoke(IpcChannels.PROJECT_FILE_EXISTS, relativePath),
  deleteGraphRunMedia: (relativePath: string) =>
    ipcRenderer.invoke(IpcChannels.GRAPH_DELETE_RUN_MEDIA, relativePath),

  saveTextFile: (input: SaveTextFileInput) =>
    ipcRenderer.invoke(IpcChannels.DIALOG_SAVE_TEXT_FILE, input),
  saveBinaryFile: (input: SaveBinaryFileInput) =>
    ipcRenderer.invoke(IpcChannels.DIALOG_SAVE_BINARY_FILE, input),
  saveBinaryFilesToDirectory: (input) =>
    ipcRenderer.invoke(IpcChannels.DIALOG_SAVE_BINARY_FILES_TO_DIRECTORY, input),

  exportScriptTimeline: (input) => ipcRenderer.invoke(IpcChannels.TIMELINE_EXPORT, input),
  renderTimelineTransitionPreview: (input) =>
    ipcRenderer.invoke(IpcChannels.TIMELINE_TRANSITION_PREVIEW, input),
  exportAdVariants: (input) => ipcRenderer.invoke(IpcChannels.AD_VARIANT_EXPORT, input),
  screenRecordStart: (input) => ipcRenderer.invoke(IpcChannels.SCREEN_RECORD_START, input),
  screenRecordStep: (input) => ipcRenderer.invoke(IpcChannels.SCREEN_RECORD_STEP, input),
  screenRecordStop: () => ipcRenderer.invoke(IpcChannels.SCREEN_RECORD_STOP),
  screenRecordStatus: () => ipcRenderer.invoke(IpcChannels.SCREEN_RECORD_STATUS),
  onScreenRecordHud: (callback) => {
    const listener = (_event: unknown, payload: ScreenRecordHudState): void => {
      callback(payload)
    }
    ipcRenderer.on(IpcChannels.SCREEN_RECORD_HUD, listener)
    return () => ipcRenderer.removeListener(IpcChannels.SCREEN_RECORD_HUD, listener)
  },
  onTimelineExportProgress: (callback) => {
    const listener = (_event: unknown, payload: { progress: number }): void => {
      callback(payload)
    }
    ipcRenderer.on(IpcChannels.TIMELINE_EXPORT_PROGRESS, listener)
    return () => ipcRenderer.removeListener(IpcChannels.TIMELINE_EXPORT_PROGRESS, listener)
  },
  onAssetUpdated: (callback) => {
    const listener = (_event: unknown, asset: AssetInfo): void => {
      callback(asset)
    }
    ipcRenderer.on(IpcChannels.ASSET_UPDATED, listener)
    return () => ipcRenderer.removeListener(IpcChannels.ASSET_UPDATED, listener)
  },
  onAssetRemoved: (callback) => {
    const listener = (_event: unknown, payload: { id: string; path: string }): void => {
      callback(payload)
    }
    ipcRenderer.on(IpcChannels.ASSET_REMOVED, listener)
    return () => ipcRenderer.removeListener(IpcChannels.ASSET_REMOVED, listener)
  },
  onFoldersUpdated: (callback) => {
    const listener = (): void => {
      callback()
    }
    ipcRenderer.on(IpcChannels.FOLDERS_UPDATED, listener)
    return () => ipcRenderer.removeListener(IpcChannels.FOLDERS_UPDATED, listener)
  },
  onVideoBeatBusyChanged: (callback) => {
    const listener = (_event: unknown, payload: { assetId: string; busy: boolean }): void => {
      callback(payload)
    }
    ipcRenderer.on(IpcChannels.VIDEO_BEAT_BUSY, listener)
    return () => ipcRenderer.removeListener(IpcChannels.VIDEO_BEAT_BUSY, listener)
  },
  onVideoJobUpdated: (callback) => {
    const listener = (_event: unknown, job: import('@shared/videoJob').VideoJobRecord): void => {
      callback(job)
    }
    ipcRenderer.on(IpcChannels.VIDEO_JOB_UPDATED, listener)
    return () => ipcRenderer.removeListener(IpcChannels.VIDEO_JOB_UPDATED, listener)
  },
  onMcpTaskRun: (callback) => {
    const listener = (_event: unknown, payload: McpTaskRunPayload): void => {
      callback(payload)
    }
    ipcRenderer.removeAllListeners(IpcChannels.MCP_TASK_RUN)
    ipcRenderer.on(IpcChannels.MCP_TASK_RUN, listener)
    return () => ipcRenderer.removeListener(IpcChannels.MCP_TASK_RUN, listener)
  },
  onMcpWorkflowFocus: (callback) => {
    const listener = (_event: unknown, payload: McpWorkflowFocusPayload): void => {
      callback(payload)
    }
    ipcRenderer.removeAllListeners(IpcChannels.MCP_WORKFLOW_FOCUS)
    ipcRenderer.on(IpcChannels.MCP_WORKFLOW_FOCUS, listener)
    return () => ipcRenderer.removeListener(IpcChannels.MCP_WORKFLOW_FOCUS, listener)
  },
  reportMcpTask: (payload: McpTaskReportPayload) =>
    ipcRenderer.invoke(IpcChannels.MCP_TASK_REPORT, payload),
  runOneSentenceGame: (assetId: string) =>
    ipcRenderer.invoke(IpcChannels.GAME_ONE_SENTENCE_RUN, assetId),
  onMcpGraphEdit: (callback) => {
    const listener = (_event: unknown, payload: McpGraphEditPayload): void => {
      callback(payload)
    }
    ipcRenderer.removeAllListeners(IpcChannels.MCP_GRAPH_EDIT)
    ipcRenderer.on(IpcChannels.MCP_GRAPH_EDIT, listener)
    return () => ipcRenderer.removeListener(IpcChannels.MCP_GRAPH_EDIT, listener)
  },
  reportMcpGraphEdit: (payload: McpGraphEditResultPayload) =>
    ipcRenderer.invoke(IpcChannels.MCP_GRAPH_EDIT_RESULT, payload),
  onMcpGraphIconRefine: (callback) => {
    const listener = (_event: unknown, payload: McpGraphIconRefinePayload): void => {
      callback(payload)
    }
    ipcRenderer.removeAllListeners(IpcChannels.MCP_GRAPH_ICON_REFINE)
    ipcRenderer.on(IpcChannels.MCP_GRAPH_ICON_REFINE, listener)
    return () => ipcRenderer.removeListener(IpcChannels.MCP_GRAPH_ICON_REFINE, listener)
  },
  reportMcpGraphIconRefine: (payload: McpGraphIconRefineResultPayload) =>
    ipcRenderer.invoke(IpcChannels.MCP_GRAPH_ICON_REFINE_RESULT, payload),
  onMcpRenderJob: (callback) => {
    const listener = (_event: unknown, payload: McpRenderJobPayload): void => {
      callback(payload)
    }
    ipcRenderer.removeAllListeners(IpcChannels.MCP_RENDER_JOB)
    ipcRenderer.on(IpcChannels.MCP_RENDER_JOB, listener)
    return () => ipcRenderer.removeListener(IpcChannels.MCP_RENDER_JOB, listener)
  },
  reportMcpRenderJob: (payload: McpRenderJobResultPayload) =>
    ipcRenderer.invoke(IpcChannels.MCP_RENDER_JOB_RESULT, payload),
  onAskUser: (callback) => {
    const listener = (_event: unknown, question: AskUserQuestion): void => {
      callback(question)
    }
    ipcRenderer.on(IpcChannels.MCP_ASK_USER, listener)
    return () => ipcRenderer.removeListener(IpcChannels.MCP_ASK_USER, listener)
  },
  answerAskUser: (payload: AskUserAnswer) =>
    ipcRenderer.invoke(IpcChannels.MCP_ASK_USER_RESPONSE, payload),
  onApprovalRequest: (callback) => {
    const listener = (_event: unknown, request: ApprovalRequestView): void => {
      callback(request)
    }
    ipcRenderer.on(IpcChannels.MCP_APPROVAL_REQUEST, listener)
    return () => ipcRenderer.removeListener(IpcChannels.MCP_APPROVAL_REQUEST, listener)
  },
  answerApproval: (payload: ApprovalAnswer) =>
    ipcRenderer.invoke(IpcChannels.MCP_APPROVAL_RESPONSE, payload),
  getMcpInfo: () => ipcRenderer.invoke(IpcChannels.MCP_GET_INFO),
  restartMcpServer: (input) => ipcRenderer.invoke(IpcChannels.MCP_RESTART, input),
  getBlenderMcpInfo: (input) => ipcRenderer.invoke(IpcChannels.MCP_BLENDER_GET_INFO, input),
  restartBlenderMcp: (input) => ipcRenderer.invoke(IpcChannels.MCP_BLENDER_RESTART, input),
  runBlenderMcpTool: (input) => ipcRenderer.invoke(IpcChannels.MCP_BLENDER_RUN_TOOL, input),
  renderBlenderPreviz: (input) => ipcRenderer.invoke(IpcChannels.BLENDER_PREVIZ_RENDER, input),
  onMcpActivityUpdated: (callback) => {
    const listener = (_event: unknown, activity: import('@shared/ipc').McpActivity): void => {
      callback(activity)
    }
    ipcRenderer.on(IpcChannels.MCP_ACTIVITY_UPDATED, listener)
    return () => ipcRenderer.removeListener(IpcChannels.MCP_ACTIVITY_UPDATED, listener)
  },
  onMcpActivityCleared: (callback) => {
    const listener = (): void => {
      callback()
    }
    ipcRenderer.on(IpcChannels.MCP_ACTIVITY_CLEARED, listener)
    return () => ipcRenderer.removeListener(IpcChannels.MCP_ACTIVITY_CLEARED, listener)
  },
  listMcpActivities: () => ipcRenderer.invoke(IpcChannels.MCP_ACTIVITY_LIST),

  getHarnessStatus: () => ipcRenderer.invoke(IpcChannels.HARNESS_STATUS),
  listAgentModels: (id) => ipcRenderer.invoke(IpcChannels.AGENT_MODELS, id),
  getAgentAccountStatus: (id, refresh) =>
    ipcRenderer.invoke(IpcChannels.AGENT_ACCOUNT_STATUS, id, refresh),
  loginAgent: (id) => ipcRenderer.invoke(IpcChannels.AGENT_LOGIN, id),
  controlAgentWorkflow: (input) => ipcRenderer.invoke(IpcChannels.WORKFLOW_CONTROL, input),
  agentCatalog: (connection) => ipcRenderer.invoke(IpcChannels.AGENT_CATALOG, connection),
  runHarnessTask: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_RUN, input),
  runHarnessJobWait: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_RUN_WAIT, input),
  prepareBlenderDshJob: (input) => ipcRenderer.invoke(IpcChannels.BLENDER_DSH_PREPARE, input),
  evaluateBlenderDshJob: (input) => ipcRenderer.invoke(IpcChannels.BLENDER_DSH_EVALUATE, input),
  finalizeBlenderDshJob: (input) => ipcRenderer.invoke(IpcChannels.BLENDER_DSH_FINALIZE, input),
  cleanupBlenderDshJob: (jobId) => ipcRenderer.invoke(IpcChannels.BLENDER_DSH_CLEANUP, jobId),
  buildGamePlayProject: (input) => ipcRenderer.invoke(IpcChannels.GAMEPLAY_BUILD, input),
  syncGameEngineBundle: (input) => ipcRenderer.invoke(IpcChannels.GAME_ENGINE_SYNC_BUNDLE, input),
  getGitStatus: (workspace) => ipcRenderer.invoke(IpcChannels.GIT_STATUS, workspace),
  sessionWorktree: (input) => ipcRenderer.invoke(IpcChannels.SESSION_WORKTREE, input),
  getGitFileDiff: (input) => ipcRenderer.invoke(IpcChannels.GIT_FILE_DIFF, input),
  scanProjectOutputs: (input) => ipcRenderer.invoke(IpcChannels.PROJECT_SCAN_OUTPUTS, input),
  deleteHarnessSession: (sessionId) =>
    ipcRenderer.invoke(IpcChannels.HARNESS_DELETE_SESSION, sessionId),
  exportHarnessSession: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_EXPORT_SESSION, input),
  rewindHarnessSession: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_REWIND_SESSION, input),
  searchHarnessSessions: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_SEARCH_SESSIONS, input),
  controlHarnessGoal: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_CONTROL_GOAL, input),
  rsiLibrary: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_RSI_LIBRARY, input),
  deleteHarnessSchedule: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_DELETE_SCHEDULE, input),
  openHarnessFile: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_OPEN_FILE, input),
  listHarnessFiles: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_LIST_FILES, input),
  steerHarnessTurn: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_STEER, input),
  setHarnessSandboxMode: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_SET_SANDBOX_MODE, input),
  notifyHarnessCanvasEvent: (input) => ipcRenderer.invoke(IpcChannels.HARNESS_CANVAS_EVENT, input),
  abortHarnessTask: (sessionId?: string) =>
    ipcRenderer.invoke(IpcChannels.HARNESS_ABORT, sessionId),
  prewarmHarness: () => ipcRenderer.invoke(IpcChannels.HARNESS_PREWARM),
  getDshSkillsInfo: () => ipcRenderer.invoke(IpcChannels.SKILLS_GET_INFO),
  openDshSkillsDir: () => ipcRenderer.invoke(IpcChannels.SKILLS_OPEN_DIR),
  writeDshSkillsTemplate: () => ipcRenderer.invoke(IpcChannels.SKILLS_WRITE_TEMPLATE),
  getSessionSkills: () => ipcRenderer.invoke(IpcChannels.SKILLS_GET_SESSION),
  inspectGitHubSkills: (input) => ipcRenderer.invoke(IpcChannels.SKILLS_INSPECT_GITHUB, input),
  installGitHubSkills: (input) => ipcRenderer.invoke(IpcChannels.SKILLS_INSTALL_GITHUB, input),
  uninstallSkill: (name) => ipcRenderer.invoke(IpcChannels.SKILLS_UNINSTALL, name),
  onHarnessEvent: (callback) => {
    const listener = (_event: unknown, payload: import('@shared/ipc').HarnessEvent): void => {
      callback(payload)
    }
    ipcRenderer.on(IpcChannels.HARNESS_EVENT, listener)
    return () => ipcRenderer.removeListener(IpcChannels.HARNESS_EVENT, listener)
  },
  /** Electron 35+ 拖放文件需通过 webUtils 获取本地路径 */
  getPathForFile: (file: File) => webUtils.getPathForFile(file)
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
  } catch (error) {
    console.error('[preload] expose electron failed', error)
  }
  try {
    contextBridge.exposeInMainWorld('studio', api)
  } catch (error) {
    console.error('[preload] expose studio failed', error)
  }
} else {
  // @ts-expect-error fallback
  window.electron = electronAPI
  // @ts-expect-error fallback
  window.studio = api
}
