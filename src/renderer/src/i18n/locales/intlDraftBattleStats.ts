import type { Lang } from '@shared/gameAssets/analysis/contract'

const labels = {
  rate: ['模拟通关率', 'Simulated clear rate'],
  trials: ['每策略局数', 'Runs per policy'],
  ci: ['95% Wilson 区间', '95% Wilson interval'],
  survive: ['逐波通过率', 'Cleared through wave'],
  dead: ['阵亡', 'Deaths'],
  limit: ['超时', 'Timeouts'],
  gain: ['新增通关', 'Gained clears'],
  loss: ['损失通关', 'Lost clears'],
  paired: [
    '同一种子对照不选卡，＋ 表示新增通关，− 表示损失通关。',
    'Compared with no picks at the same seed. + gained clears · − lost clears.'
  ],
  averages: ['每局平均', 'Per run'],
  passed: ['通过波数', 'Waves cleared'],
  picks: ['获得卡牌', 'Cards acquired'],
  surprisePicks: ['其中惊喜奖励', 'From surprises'],
  weapon: ['武器生效张数', 'Cards activating weapons'],
  unresolved: ['未应用或未完整建模的技能 ID', 'Unapplied or partially modeled skill IDs'],
  fraction: [
    '通过该波的局数占全部样本的比例。',
    'Runs that cleared the wave, divided by all runs.'
  ],
  reach: ['到达', 'Reached'],
  clear: ['通过', 'Cleared'],
  waveMean: ['到达该波的局均值', 'Mean per run reaching this wave'],
  fired: ['我方发射', 'Friendly shots'],
  hits: ['受击次数', 'Hits taken'],
  share: ['伤害占比', 'Damage share'],
  total: ['合计', 'Total'],
  samples: ['单局记录', 'Individual runs'],
  replay: ['回放', 'Replay'],
  seed: ['种子', 'Seed'],
  omitted: ['没有该类型的记录', 'No matching runs']
} as const
export type DraftBattleStatText = keyof typeof labels
export const battleStatText = (key: DraftBattleStatText, lang: Lang) =>
  labels[key][lang === 'zh' ? 0 : 1]
