import { useStudioI18n } from '../../composables/useStudioI18n'
const strings: Record<string, [string, string]> = {
  agentHeldOut: ['保留测试', 'Held-out'],
  agentPublic: ['固定回放', 'Fixed replay'],
  agentPlay: ['试玩', 'Play'],
  agentChanges: ['变更', 'Changes'],
  agentHistory: ['历史', 'History'],
  projectDiff: ['当前游戏的 Git 变更', 'Git changes for this game'],
  externalHistory: ['试玩和本机检查记录', 'Play and engine check history'],
  gitUnavailable: ['当前游戏没有可用的 Git 记录。', 'Git history is unavailable for this game.'],
  buildGoal: ['创建并交给 Agent', 'Create & send to agent'],
  fromGoal: [
    '制作一款可玩的原创游戏，支持操作回放和自动复测。',
    'Build an original playable game with input replay and automated checks.'
  ],
  blankGoal: [
    '在对话里描述玩法，Agent 会制作可试玩的候选版。',
    'Describe gameplay in chat to create a playable candidate.'
  ],
  introGoal: ['描述想要的游戏…', 'Describe your game…'],
  mission: ['交给 Agent', 'Send to agent'],
  agentIdle: ['等待开发目标', 'Ready for a goal'],
  agentRunning: ['Agent 正在开发', 'Agent working'],
  agentDraft: ['隔离草稿', 'Isolated draft'],
  agentChecking: ['正在构建和复测', 'Building and replaying'],
  agentDeclined: ['已放弃候选版', 'Candidate discarded'],
  agentPass: ['等待试玩', 'Ready to play'],
  agentAccept: ['采纳这版', 'Accept version'],
  agentDrop: ['放弃', 'Discard'],
  agentMore: ['继续改', 'Refine'],
  agentAccepted: ['已采纳', 'Accepted'],
  agentFail: ['复测未通过', 'Replay failed'],
  agentReview: ['等待评审', 'Awaiting review'],
  agentPreview: ['候选版', 'Candidate'],
  agentOriginal: ['原版', 'Original'],
  agentChangeHint: [
    '试玩后直接告诉 Agent 要改哪里，也可以标记画面并附上操作记录。',
    'Describe what to change, or mark the screen and attach your input recording.'
  ],
  agentConfirmDrop: [
    '确定放弃候选版？工程中的原版会保留。',
    'Discard this candidate? The original will stay intact.'
  ],
  agentMorePrompt: [
    '继续修改当前候选版，保留已完成的改动。',
    'Refine the current candidate. Preserve completed changes.'
  ],
  agentFeedback: ['请根据这次试玩现场修改游戏。', 'Update the game based on this play session.'],
  agentAttached: ['已附试玩现场', 'Play context attached'],
  agentSkipped: ['已截断的操作记录只能作参考', 'Truncated input is for reference only'],
  agentTrace: ['本轮记录', 'Activity'],
  agentNoDiff: ['暂无候选改动', 'No candidate changes yet'],
  agentBusy: ['正在处理另一个游戏任务。', 'This game already has an active task.'],
  agentSave: ['保存项目约定', 'Save decisions'],
  agentSaved: ['约定已保存', 'Decisions saved'],
  agentMemory: ['项目记忆', 'Game memory'],
  agentMemoryHint: [
    '给每次开发沿用的规则，例如美术风格、架构约束和后续计划…',
    'Style, architecture, constraints and next steps…'
  ],
  agentEventGoal: ['目标', 'Goal'],
  agentEventTest: ['已暂存', 'Staged'],
  agentEventObserved: ['原版现场', 'Observation'],
  agentEventLesson: ['实施计划', 'Plan'],
  agentEventFailed: ['失败', 'Failure'],
  agentEventReview: ['完成复测', 'Tested'],
  agentEventAccepted: ['采纳', 'Accepted'],
  agentEventDiscarded: ['放弃', 'Discarded'],
  agentEventBlocked: ['已暂停', 'Blocked'],
  agentLocked: [
    '基准已变化。请保留需要的内容并重新发起任务。',
    'The baseline changed. Save needed work and start a new task.'
  ],
  agentRounds: ['次验证', 'checks'],
  agentChangesTitle: ['改动文件', 'Changed files'],
  agentFrames: ['帧', 'frames'],
  agentNoEdit: [
    '仅记录此次反馈，未修改工作版。',
    'Feedback recorded. The working version is unchanged.'
  ],
  agentFeedbackRemove: ['移除本次反馈', 'Remove feedback'],
  agentTry: ['试玩候选版', 'Play candidate'],
  agentAssetError: [
    '已采纳，但资产库登记失败。可在「变更」中重新构建。',
    'Accepted, but the asset library update failed. Rebuild from Changes to try again.'
  ],
  agentFinish: [
    '已通过的候选版需要你采纳后才会写回。',
    'A verified candidate is written back only after you accept it.'
  ],
  agentAvoid: [
    '请先结束试玩录制，再开始自动开发。',
    'Stop the play recording before starting an agent iteration.'
  ],
  beforeAgent: ['AI 修改前', 'Before AI changes'],
  frameCompare: ['同帧对比', 'Compare replay frames'],
  compareDraft: ['对比基准与草稿', 'Compare original and draft'],
  emptyReplay: ['未获得可复现的帧，无法比较。', 'No reproducible frame for comparison.'],
  draftTitle: ['当前草稿', 'Current draft'],
  backToGame: ['回到场景', 'Back to scene'],
  currentGoal: ['本轮目标', 'Current goal'],
  versions: ['版本', 'Versions'],
  native: ['引擎', 'Engine'],
  overview: ['游戏概览', 'Overview'],
  brief: ['核心玩法', 'Core loop'],
  pitch: ['立项', 'Concept'],
  prototype: ['原型', 'Prototype'],
  art: ['美术与音效', 'Art & audio'],
  systems: ['系统', 'Systems'],
  balance: ['数值平衡', 'Balance'],
  qa: ['回归测试', 'Regression'],
  ship: ['交付', 'Delivery'],
  producer: ['制作人', 'Producer'],
  designer: ['游戏策划', 'Designer'],
  programmer: ['程序员', 'Programmer'],
  artist: ['美术设计师', 'Artist'],
  economist: ['数值策划', 'Economy designer'],
  tester: ['测试工程师', 'QA engineer'],
  pitchGoal: ['确定目标玩家、平台和核心玩法', 'Identify players, platform and core loop'],
  pitchCheck: ['明确输入、胜负条件和一局时长', 'Controls, outcomes and session length specified'],
  prototypeGoal: ['用占位资源打通第一局', 'Make one playable round using placeholders'],
  prototypeCheck: ['从开始到结算，再重新开始', 'Start, reach an outcome and restart'],
  artGoal: ['为场景绑定角色、背景和音效', 'Link characters, backgrounds and audio'],
  artCheck: ['资源无缺失，确认比例、风格与使用权', 'Verify assets, scale, style and usage rights'],
  systemsGoal: ['接入关卡、成长与存档', 'Implement levels, progression and saves'],
  systemsCheck: [
    '读档恢复进度，换关和重开无残留',
    'Load restores state. Progression and restart clear temporary state'
  ],
  balanceGoal: ['测量难度、资源与关卡节奏', 'Measure difficulty, resources and pacing'],
  balanceCheck: [
    '相同输入复测，核对目标值与回归结果',
    'Repeat matching inputs and check targets and regressions'
  ],
  qaGoal: ['复测输入、胜负、重开和异常路径', 'Retest controls, outcomes, restart and errors'],
  qaCheck: [
    '通过自动检查，完成手感与完整关卡手测',
    'Pass automated checks, verify full levels and feel manually'
  ],
  shipGoal: ['确认版本，导出源码和可玩包', 'Review and export source and playable build'],
  shipCheck: [
    '在干净环境打开交付包并核对资源',
    'Open the build in a clean environment and verify assets'
  ],
  design: ['导出策划书', 'Export GDD'],
  platform: ['目标平台', 'Target platform'],
  genre: ['游戏类型', 'Genre'],
  controls: ['操作方式', 'Controls'],
  goal: ['胜负条件', 'Win / loss'],
  scope: ['任务', 'Task'],
  acceptance: ['验收标准', 'Acceptance criteria'],
  assign: ['交给 AI', 'Brief agent'],
  role: ['负责人', 'Owner'],
  confirmStage: ['已人工验收', 'Reviewed manually'],
  milestones: ['里程碑', 'Milestones'],
  draft: ['编辑后发送', 'Edit before sending'],
  current: ['当前', 'Current'],
  progress: ['已验收', 'Reviewed'],
  attach: ['关联', 'Link'],
  linked: ['已关联资源', 'Linked assets'],
  attachMore: ['选择工作区资源', 'Choose workspace assets'],
  emptyAssets: ['还没有关联资源', 'No linked assets'],
  replace: ['用作选中对象的贴图', 'Use as selected texture'],
  unlink: ['取消关联', 'Unlink'],
  createArt: ['生成美术或音效', 'Create art or audio'],
  assetBrief: ['资源需求', 'Asset brief'],
  generated: [
    '为选中游戏制作以下资源，优先复用工程素材。生成前列出数量和费用，等待确认。生成后返回实际路径和适用对象。',
    'Prepare these game assets. Reuse existing work first. Confirm costs and quantity before generation. Report paths and target objects.'
  ],
  local: ['当前设备保存', 'Stored on this device'],
  save: ['保存', 'Save'],
  saved: ['已保存', 'Saved'],
  saving: ['保存中…', 'Saving…'],
  unsaved: ['未保存', 'Unsaved'],
  reload: ['重新载入', 'Reload'],
  conflict: [
    '文件已更新。请保留未保存的内容再重新载入。',
    'The file changed. Copy unsaved work before reloading.'
  ],
  bad: ['游戏配置无效，未覆盖原文件。', 'Invalid configuration. The original file is intact.'],
  sceneFile: ['场景配置', 'Scene data'],
  scenePending: ['预览草稿 · 保存后重新构建', 'Draft · save and rebuild'],
  noScene: [
    '运行带场景接口的游戏后可选择对象。普通 HTML 可试玩、查看源码或交给 AI 接入。',
    'Run a game with the scene bridge to select objects. Standard HTML supports play and source review.'
  ],
  bridge: ['接入可视化编辑', 'Connect scene editor'],
  bridgePrompt: [
    '检查当前游戏，参考应用内置游戏模板，加入可编辑的 src/scene.json、场景选择与更新接口、只读状态和固定帧复测。保留原有玩法并重新构建。',
    'Adapt the current game to the bundled scene editing and replay contract. Keep gameplay intact and rebuild.'
  ],
  base: ['基准版', 'Baseline'],
  work: ['工作版', 'Working build'],
  previewVersion: ['历史试玩中', 'Playing history'],
  compare: ['对比改动', 'Compare'],
  checkpoint: ['保存快照', 'Checkpoint'],
  restore: ['恢复', 'Restore'],
  restoreQuestion: [
    '恢复选中版本？当前源码会先备份。仅恢复源码的快照需要重新构建。',
    'Restore this version? Current source will be backed up first. Source-only snapshots need rebuilding.'
  ],
  confirm: ['确定恢复', 'Confirm restore'],
  cancel: ['取消', 'Cancel'],
  sourceOnly: ['仅源码', 'Source only'],
  passed: ['构建通过', 'Built'],
  failed: ['失败', 'Failed'],
  package: ['导出交付包', 'Export ZIP'],
  noVersions: [
    '构建或保存快照后可对比和恢复版本。',
    'Build or save a checkpoint to compare and restore versions.'
  ],
  noDiff: ['源码和资源没有变化', 'No source or asset changes'],
  changes: ['与工作目录对比', 'Working tree comparison'],
  added: ['新增', 'Added'],
  modified: ['修改', 'Modified'],
  deleted: ['删除', 'Deleted'],
  snapshotName: ['快照说明', 'Checkpoint label'],
  history: ['验收记录', 'Check history'],
  actual: ['实测', 'Measured'],
  before: ['开始', 'Start'],
  after: ['结束', 'End'],
  pass: ['通过', 'Passed'],
  fail: ['未通过', 'Failed'],
  manual: ['待手测', 'Manual check'],
  check: ['复测', 'Replay'],
  repeat: ['批量复测', 'Run batch'],
  scenario: ['固定输入与断言', 'Fixed inputs and assertions'],
  badScenario: [
    '检查种子、按键、帧数和断言，至少定义一条验收条件。',
    'Check seed, inputs, frames and at least one assertion.'
  ],
  checks: ['玩法验收', 'Gameplay checks'],
  smoke: ['启动检测', 'Startup check'],
  tuning: ['自动调优 · RSI', 'Auto-tune · RSI'],
  optimize: ['寻找最小可用范围', 'Optimize range'],
  tuneTip: [
    '锁定当前断言。独立实例先测试基准，最多尝试 5 个范围，再用保留种子复核。只应用通过的预览草稿。',
    'Lock assertions and compare up to five radii in an isolated instance. Verify on a held-out seed before applying to preview.'
  ],
  noGain: ['未找到通过复核的改进，保留原值。', 'No verified improvement. Original retained.'],
  apply: ['应用到预览', 'Apply to preview'],
  cancelRun: ['停止实验', 'Stop trial'],
  running: ['正在复测…', 'Replaying…'],
  unverified: [
    '缺少可验证的固定帧结果，请启动游戏或接入场景接口。',
    'No verifiable fixed-step result. Start the game or connect its replay bridge.'
  ],
  heldOut: ['独立复核', 'Held-out'],
  train: ['试验', 'Trial'],
  notRun: ['未运行', 'Not tested'],
  runFirst: ['请先启动当前可玩版', 'Start the current build first'],
  auto: ['每次新构建后自动复测', 'Replay after each new build'],
  review: ['发布前检查', 'Release checks'],
  notReady: ['仍有未验收项', 'Review pending'],
  ready: ['验收完成', 'Reviewed'],
  sourceChanged: ['源码已改动，需重新构建', 'Rebuild changed source'],
  playtestManual: [
    '自动检查只覆盖所列断言，完整关卡与手感需手测。',
    'Only listed assertions are checked. Verify level completion and feel manually.'
  ],
  assetError: [
    '请选择 256 KB 以内的 PNG、JPEG 或 WebP 图片。',
    'Choose a PNG, JPEG or WebP up to 256 KB.'
  ],
  sourcePath: ['工程路径', 'Project directory'],
  latest: ['上次通过', 'Last passed'],
  savedTo: ['已导出', 'Exported'],
  load: ['载入试玩', 'Play version'],
  versionReport: ['构建记录', 'Build report'],
  notes: ['当前里程碑', 'Active milestone'],
  attachCount: ['已关联', 'Linked'],
  currentStep: ['安排下一步', 'Plan next step'],
  reviewTask: [
    '检查实际结果，区分通过项、失败项和待手测项。只在有证据时报告成功。',
    'Report passing, failing and manual checks with evidence.'
  ],
  newBrief: ['用一句话描述游戏（可选）', 'Describe your game (optional)'],
  single: ['单 Agent', 'Single agent'],
  multi: ['多 Agent', 'Multi-agent'],
  rsi: ['多 Agent + RSI', 'Multi-agent + RSI'],
  file: ['文件', 'File'],
  buildFirst: [
    '保存并构建后再导出最新版本。',
    'Save and rebuild before exporting the latest version.'
  ],
  revert: ['放弃草稿', 'Discard edits'],
  readOnly: ['历史版本只读', 'Read-only history'],
  refresh: ['刷新', 'Refresh'],
  report: ['导出报告', 'Export report'],
  buildNow: ['构建并验收', 'Build and check'],
  fields: ['游戏参数', 'Game parameters'],
  initial: ['项目默认值', 'Project defaults'],
  sandbox: ['数值沙盘', 'Economy simulator'],
  none: ['暂无记录', 'No records yet'],
  planIntro: ['补充项目目标，逐项确认里程碑。', 'Define the target and review each milestone.'],
  reportFail: ['让 AI 排查', 'Ask AI to diagnose'],
  view: ['查看', 'View'],
  restoreDraft: [
    '未保存的场景草稿已保留，请先保存或放弃。',
    'Save or discard the scene draft first.'
  ],
  quick: ['试玩检测', 'Quick check'],
  runningProject: [
    '会话已绑定游戏，关闭游戏标签可解除。',
    'Game context stays attached until you close this tab.'
  ],
  optRole: ['岗位分工', 'Role assignments'],
  range: ['范围', 'Range'],
  pending: ['未验收', 'Pending'],
  reviewVersion: ['对比历史版本', 'Compare historical builds'],
  replayHint: [
    '请保持游戏窗口可见，或停止实验后切换。',
    'Keep the preview visible or stop the trial.'
  ]
}
export function useGameStudioText() {
  const { locale } = useStudioI18n()
  return (key: string) => strings[key]?.[/^en/i.test(locale.value) ? 1 : 0] ?? key
}
