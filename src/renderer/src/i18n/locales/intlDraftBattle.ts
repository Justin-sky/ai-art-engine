export const draftBattleText = {
  noModel: [
    '完整战斗需要带有逐波战役、技能和武器数据的 INTL 项目。当前项目仍可在策略分析中比较选卡和属性。',
    'Full simulation requires INTL waves, skills and weapons. Compare still supports draft and stat analysis.'
  ],
  noStage: [
    '这关没有对应的逐波战役数据，无法计算整关通关率。',
    'No campaign waves are available for this stage.'
  ],
  single: ['单局回放', 'Replay'],
  batch: ['通关率对比', 'Clear rates'],
  simulate: ['模拟整关', 'Run stage'],
  compare: ['对比整关通关率', 'Compare clear rates'],
  skip: ['不选卡', 'No cards'],
  manual: ['当前选卡记录', 'Current picks'],
  choiceCounts: ['升级轮次 · 惊喜轮次 · 获卡', 'Upgrades · Surprises · Cards'],
  explain: [
    '从第 1 波开始，按实际升级选卡，最多使用上方设定的轮数。惊喜奖励单独二选一，共享已选卡和槽位，不占升级轮次或刷新预算。',
    'Start at wave 1 and draft on level gains up to the round cap. Surprise rewards offer two for one pick, sharing cards and slots without spending upgrade rounds or refresh budget.'
  ],
  manualHint: [
    '只重放已确认的升级选择。惊喜自动按推荐领取，后续候选可能变化。手选内容与实战候选冲突时会提示。',
    'Replay confirmed upgrades only. Surprises use priority and can change later offers. A conflict is reported if a confirmed card is no longer available.'
  ],
  sampleHint: [
    '每个策略使用相同的一组种子和构筑。通关率按完整打完全部波次的局数除以样本数计算，阵亡与超时分开统计。',
    'Policies share seeds and a loadout. Clear rate counts runs that completed all waves divided by all samples. Deaths and timeouts are tracked separately.'
  ],
  caveats: [
    '已接入武器发射、变形、无人机和必杀，取决于当前装备。部分技能行为未还原。刷新费用和次数按试算规则处理。',
    'Firing, transformations, drones and ultimates depend on the loadout. Some skill behaviors are unresolved. Refresh costs and limits are assumptions.'
  ],
  saved: ['导出整关结果', 'Export stage results'],
  more: ['模拟参数与范围', 'Settings and scope'],
  cleared: ['已通过波次', 'Waves cleared'],
  weapons: ['生效的武器技能', 'Weapon upgrades'],
  unresolved: ['未生效或效果不全的技能', 'Unresolved or partial skills'],
  retry: ['返回对比', 'Back to comparison'],
  fallback: [
    '含缺省敌方属性，通关率仅供排查。涉及波次 ID',
    'Default enemy stats affect these waves. Treat rates as diagnostic only. Wave IDs'
  ],
  cancelled: [
    '已停止本次模拟，未将中断的样本计入结果。',
    'Stopped. Interrupted samples are excluded.'
  ],
  samples: ['每种策略局数', 'Trials per strategy'],
  refreshed: ['刷新消耗', 'Refresh cost'],
  replaying: ['正在模拟', 'Simulating'],
  unavailable: [
    '当前规则不满足整关模拟条件。',
    'The current rules cannot be used for this simulation.'
  ],
  original: ['使用上方种子', 'Use base seed']
} as const
