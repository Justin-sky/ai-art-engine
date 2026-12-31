import type { Lang } from '@shared/gameAssets/analysis/contract'
const strings = {
  kinds: ['类型', 'Kind'],
  best: ['推荐值最高', 'Top priority'],
  slots: ['栏位占用', 'Slots in use'],
  original: [
    '以下来源说明描述原始规则，试算以当前配置为准。',
    'The notes below describe the original data. Current settings apply to this run.'
  ],
  together: ['与目标共同获得', 'With target'],
  jointNote: [
    '共同获得率为同一局获得该卡和目标卡的局数占比，不代表因果关系。',
    'Joint acquisition counts runs with both cards. It does not imply causation.'
  ],
  conflict: [
    '当前候选无法组成合法选择，请刷新或跳过本轮。',
    'No valid combination. Refresh or skip this round.'
  ],
  replace: ['自动选取会替换当前记录。', 'Auto-play replaces the current history.'],
  pre: ['上一页', 'Previous'],
  next: ['下一页', 'Next'],
  rankBy: ['排序', 'Sort by'],
  trialRules: ['试算规则', 'Simulation rules'],
  missing: ['当前组合尚无可用卡牌。', 'No cards available with these settings.'],
  stage: ['关卡', 'Level'],
  title: ['局内成长与选卡', 'Growth & drafting'],
  empty: [
    '当前关卡集还没有选卡配置。导入 draft@1 或载入示例，设置卡池和每轮可选数量。',
    'Import draft@1 or load an example to configure pools and picks.'
  ],
  edit: ['编辑与导入', 'Edit & import'],
  save: ['保存到关卡集', 'Save to levels'],
  more: ['规则与数据来源', 'Rules & sources'],
  manual: ['手动选卡', 'Pick cards'],
  pool: ['候选池', 'Pool'],
  route: ['成长记录', 'History'],
  compare: ['策略分析', 'Compare'],
  battle: ['整关战斗', 'Full stage'],
  loadout: ['构筑', 'Loadout'],
  seed: ['随机种子', 'Seed'],
  poolId: ['技能池', 'Pool'],
  level: ['等级', 'Lv.'],
  rounds: ['轮数', 'Rounds'],
  round: ['轮次', 'Round'],
  choices: ['候选数 N', 'Offer N'],
  picks: ['选择数 M', 'Pick M'],
  of: ['选', 'pick'],
  xp: ['所需经验', 'XP required'],
  group: ['组', 'Group'],
  weight: ['权重', 'Weight'],
  rank: ['推荐值', 'Priority'],
  left: ['剩余预算', 'Budget left'],
  spent: ['刷新消耗', 'Spent'],
  price: ['每次费用', 'Cost'],
  limitRefresh: ['每轮刷新上限', 'Refreshes per round'],
  budget: ['总预算', 'Budget'],
  active: ['可抽', 'Eligible'],
  chosen: ['已选', 'Picked'],
  pick: ['确认选择', 'Confirm picks'],
  reroll: ['刷新', 'Refresh'],
  skip: ['跳过本轮', 'Skip round'],
  back: ['撤销一轮', 'Undo round'],
  reset: ['重新开始', 'Restart'],
  finish: ['已完成所有轮次', 'All rounds complete'],
  short: ['可用候选不足，实际可选', 'Limited offer. Pick'],
  emptyOffer: ['无可选卡，可跳过本轮。', 'No eligible cards. Skip this round.'],
  selected: ['累计获得', 'Acquired'],
  effects: ['累计效果', 'Cumulative effects'],
  preview: ['本次增量', 'Pick preview'],
  partial: ['存在未建模效果', 'Partial effects'],
  none: ['暂无数值效果', 'No numeric effect'],
  noRoute: ['完成一轮后可查看选择和累计变化。', 'Complete a round to see the history.'],
  earlier: ['已刷新掉的候选', 'Discarded offers'],
  offered: ['本轮候选', 'Offer'],
  replay: ['从此轮重选', 'Retry here'],
  omitted: ['已跳过', 'Skipped'],
  export: ['导出记录', 'Export history'],
  rules: ['调整选卡规则', 'Draft rules'],
  configHint: [
    '调整构筑、抽取规则或种子将重置本次选卡。保存后写入关卡集，共用该配置的关卡都会受影响。',
    'Changing the loadout, draw rules or seed restarts the draft. Saved rules apply to all levels sharing the configuration.'
  ],
  noPool: [
    '此关没有指定卡池，请手动选择用于试算的池。',
    'No pool assigned. Choose a pool to simulate.'
  ],
  pickPool: ['选择卡池', 'Choose pool'],
  simulation: ['模拟参数', 'Simulation settings'],
  config: ['来自关卡配置', 'From level data'],
  model: ['自定义或示例', 'Custom or example'],
  policy: ['策略', 'Strategy'],
  priority: ['推荐优先', 'Priority'],
  random: ['随机选取', 'Random'],
  tag: ['标签优先', 'Preferred tag'],
  auto: ['从首轮自动选完', 'Auto-play from start'],
  prefer: ['偏好标签', 'Preferred tag'],
  focus: ['目标卡', 'Target card'],
  autoRefresh: ['自动刷新', 'Auto-refresh'],
  never: ['不自动刷新', 'Never'],
  missTag: ['未遇到偏好标签', 'Until preferred tag'],
  missTarget: ['未遇到目标卡', 'Until target card'],
  noTarget: ['不设目标', 'No target'],
  noTag: ['无偏好', 'No preference'],
  id: ['卡牌', 'Card'],
  status: ['状态', 'Status'],
  first: ['首抽概率', 'First draw'],
  find: ['搜索卡牌、标签或编号', 'Search cards, tags or ID'],
  all: ['全部', 'All'],
  filter: ['筛选', 'Status'],
  why: ['限制与前置', 'Conditions'],
  fighter: ['角色限制', 'Character'],
  equipment: ['装备限制', 'Gear'],
  limit: ['已达持有上限', 'Owned limit'],
  kind: ['同类已入池', 'Same kind queued'],
  slot: ['栏位已满', 'Slots full'],
  requires: ['缺少前置', 'Prerequisite'],
  excludes: ['互斥', 'Exclusion'],
  locked: ['未解锁', 'Locked'],
  unlock: ['解锁', 'Unlocks'],
  zero: ['无有效权重', 'Zero weight'],
  probNote: [
    '首抽概率按本轮筛选后的权重计算。出现率包含后续抽取与刷新，可在策略分析中查看。',
    'First draw uses eligible weights. See Compare for appearance rates across draws and refreshes.'
  ],
  samples: ['每种策略的样本数', 'Runs per policy'],
  start: ['比较策略', 'Compare policies'],
  stop: ['停止', 'Stop'],
  targetRate: ['目标获得率', 'Target acquired'],
  mean: ['平均选取', 'Mean picks'],
  refreshes: ['平均刷新', 'Mean refreshes'],
  cardStats: ['卡牌频率', 'Card frequency'],
  seen: ['出现率', 'Seen'],
  taken: ['获得率', 'Acquired'],
  conversion: ['选取 / 出现', 'Picks / offers'],
  rateNote: [
    '出现率和获得率按至少一次出现或获得的局数计算。出现次数包含刷新前的候选。各策略使用相同的起始种子。',
    'Rates count runs with at least one appearance or pick. Offers include discarded draws. Each strategy uses the same starting seeds.'
  ],
  statNote: [
    '按每局累计值取均值。未获得的效果记为零。',
    'Mean final values across runs, including zeroes.'
  ],
  meanEffects: ['平均效果', 'Mean effects'],
  baseline: ['未选卡', 'No picks'],
  process: ['流程成功率', 'Process success rate'],
  processNote: [
    '每局把已绑定的累计效果加到构筑或模型基础输入。相同种子下每种策略各执行一次数值流程，未绑定的效果不参与试算。',
    'Mapped totals add to the loadout or model inputs. Each policy runs the process once per seed. Unmapped effects are excluded.'
  ],
  noBattle: [
    '当前关卡没有匹配的战斗模型，仅统计选择与效果。',
    'No compatible battle model. Only picks and effects are summarized.'
  ],
  exportStats: ['导出统计', 'Export results'],
  selectedPolicy: ['查看策略', 'Inspect strategy'],
  tip: [
    '推荐策略按推荐值排序。标签策略先匹配偏好，同等条件按推荐值排序。',
    'Priority follows rank. Preferred tag uses rank to break ties.'
  ]
} as const
export type DraftText = keyof typeof strings
export const draftText = (key: DraftText, lang: Lang) => strings[key][lang === 'zh' ? 0 : 1]
export const pct = (n: number) => Number((100 * n).toFixed(2)) + '%'
export interface DraftEffectStyle {
  label: (key: string, lang: Lang) => string
  percentages?: readonly string[]
}

export function effectText(
  values: Record<string, number> | undefined,
  lang: Lang,
  style: DraftEffectStyle
) {
  return Object.entries(values ?? {})
    .map(
      ([k, v]) =>
        style.label(k, lang) +
        ' ' +
        (v > 0 ? '+' : '') +
        (style.percentages?.includes(k) ? pct(v) : String(Number(v.toFixed(4))))
    )
    .join(' · ')
}
