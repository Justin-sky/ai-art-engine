import type { Lang } from '@shared/gameAssets/analysis/contract'

const labels = {
  stage: ['整关模拟', 'Stage simulation'],
  editor: ['编辑整关规则', 'Edit stage rules'],
  create: ['配置整关模拟', 'Set up stage simulation'],
  inspect: ['查看整关模拟', 'Open stage simulation'],
  run: ['开始对照', 'Compare'],
  rerun: ['重新对照', 'Compare again'],
  stop: ['取消', 'Cancel'],
  evidence: ['按配置模拟，非实测数据', 'Simulated from configured rules'],
  assumed: ['假设规则', 'Assumptions'],
  synthetic: ['合成示例', 'Synthetic example'],
  configured: ['配置规则', 'Configured rules'],
  partial: ['部分效果未建模', 'Some effects are partial'],
  noModel: [
    '暂未绑定整关规则。选择数值过程并确认过关条件后可模拟。',
    'Select a numerical process and confirm the goal to enable stage simulation.'
  ],
  noProcess: [
    '请先在数值模型中建立带有停止和成功条件的过程。',
    'Add a numerical process with stop and success conditions first.'
  ],
  steps: ['步骤', 'Steps'],
  step: ['步骤', 'Step'],
  process: ['数值过程', 'Numerical process'],
  add: ['添加步骤', 'Add step'],
  goal: ['达成条件', 'Success'],
  condition: ['停止条件', 'Stop when'],
  addDraw: ['选卡', 'Draw'],
  before: ['开始前', 'Before'],
  after: ['成功后', 'After success'],
  source: ['来源', 'Source'],
  when: ['触发条件（可选）', 'Trigger condition (optional)'],
  missed: ['未触发', 'Not triggered'],
  group: ['候选组', 'Group'],
  next: ['下一普通轮', 'Next pool round'],
  planHelp: [
    '按顺序执行，全部过程成功才算通过。省略 group 消耗下一普通轮。指定候选组的奖励与普通轮共享持有量和刷新预算。',
    'All processes must pass in order. Omit group to consume the next round. Named groups share inventory and refresh funds with regular rounds.'
  ],
  mapHelp: [
    'effects 将卡牌效果映射到数值输入，同名可省略。carry 将本步成功后的局部值写入后续输入。',
    'Map effect keys to input IDs in effects. Identical names work directly. Map inputs to successful process locals in carry.'
  ],
  fields: ['可用输入', 'Input IDs'],
  locals: ['局部值', 'Locals'],
  raw: ['规则 JSON', 'Rules JSON'],
  restore: ['还原', 'Reset form'],
  apply: ['校验并保存', 'Validate & save'],
  close: ['关闭', 'Close'],
  check: [
    '请确认所选过程代表真实关卡目标。手动修改的规则会标为假设。',
    'Check that the process represents the actual goal. Edited rules are marked as assumptions.'
  ],
  samples: ['每种策略局数', 'Runs per policy'],
  off: ['不选卡', 'No picks'],
  baseline: ['固定规则', 'Fixed rules'],
  manual: ['手动选卡', 'Manual'],
  clear: ['通关', 'Cleared'],
  pass: ['通过', 'Passed'],
  failed: ['未达标', 'Failed'],
  limit: ['超时', 'Timed out'],
  pending: ['等待选择', 'Awaiting choice'],
  name: ['策略', 'Policy'],
  rate: ['通关率', 'Clear rate'],
  interval: ['95% 区间', '95% interval'],
  delta: ['转胜 / 转败', 'Gained / lost'],
  explain: [
    '同一种子逐局比较。转胜和转败均相对不选卡。达到迭代上限且未触发停止条件算超时。',
    'Paired by seed against no picks. A process that reaches its iteration cap without stopping times out.'
  ],
  static: [
    '达到迭代上限且未触发停止条件算超时。',
    'A process that reaches the iteration cap without stopping times out.'
  ],
  reached: ['到达', 'Reached'],
  breakdown: ['逐步结果', 'Step outcomes'],
  decisions: ['奖励与选卡', 'Rewards and choices'],
  draws: ['抽取次数', 'Draws'],
  empty: ['空池', 'Empty'],
  skipped: ['未选', 'Skipped'],
  picks: ['获得', 'Picks'],
  offers: ['候选总数', 'Offers'],
  rerolls: ['刷新', 'Rerolls'],
  sample: ['回放样本', 'Sample'],
  replay: ['单局回放', 'Replay'],
  follow: ['按过程顺序手选', 'Choose during this run'],
  saved: ['使用已选路线', 'Use saved picks'],
  confirm: ['确认选择', 'Confirm picks'],
  undo: ['退回上一步', 'Undo decision'],
  filtered: ['已过滤', 'Filtered'],
  inputs: ['输入', 'Inputs'],
  outputs: ['结果', 'Outputs'],
  carry: ['结转', 'Carried'],
  iterations: ['迭代', 'Iterations'],
  export: ['导出对照和回放', 'Export comparison & replay'],
  frame: ['过程详情', 'Step detail'],
  refreshHistory: ['已换掉的候选', 'Discarded offers'],
  ruleCount: ['选卡事件', 'Choice events'],
  details: ['查看各步数值与抽取过程', 'Inspect step values and draws'],
  caution: [
    '选择数量受当前可用候选数限制。确认前可刷新或跳过。',
    'Required picks are capped by the available cards. Refresh or skip before confirming.'
  ],
  incompatible: [
    '当前路线包含额外奖励。请在整关回放中按事件手选。',
    'This route includes additional offers. Make choices in the stage replay.'
  ],
  cost: ['刷新消耗', 'Refresh cost'],
  meanCost: ['平均刷新消耗', 'Mean refresh cost'],
  saveHint: [
    '导出包含数值模型、关卡、选卡和种子。',
    'Export includes model, stage rules, choices and seeds.'
  ]
} as const
export type StageText = keyof typeof labels
export const stageText = (key: StageText, lang: Lang) => labels[key][lang === 'zh' ? 0 : 1]
