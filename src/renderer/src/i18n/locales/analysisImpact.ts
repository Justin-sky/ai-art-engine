const labels = {
  heading: ['一次改动会影响哪些结果？', 'What changes downstream?'],
  hint: [
    '两组使用相同随机种子。差值反映当前模型与样本，不能证明因果关系。',
    'Paired runs share a seed. Differences describe this model and sample, not causality.'
  ],
  parameter: ['调整参数', 'Parameter'],
  loadout: ['对照构筑', 'Compare loadout'],
  value: ['试算值', 'Test value'],
  base: ['基线', 'Baseline'],
  variant: ['试算', 'Preview'],
  assumed: ['未绑定仓库来源', 'No linked repository value'],
  copy: ['另存试算副本', 'Save as copy'],
  reset: ['还原', 'Reset'],
  busy: ['正在重新计算…', 'Recalculating…'],
  attributes: ['结算属性', 'Attributes'],
  inputs: ['数值输入', 'Inputs'],
  formula: ['公式', 'Formulas'],
  self: ['己方场景输入', 'Scene inputs'],
  opponent: ['对手场景输入', 'Opponent inputs'],
  world: ['场景结果', 'Scene results'],
  rate: ['流程成功率', 'Process success'],
  balance: ['资源结余', 'Closing balances'],
  all: ['全部指标', 'All metrics'],
  changed: ['有变化', 'Changed'],
  same: [
    '当前样本未观察到数值变化，可查看全部指标或尝试更大的改动。',
    'No change detected in this sample. Show all metrics or try a larger edit.'
  ],
  none: ['未激活羁绊', 'No active synergy'],
  effects: ['属性修正', 'Modifiers'],
  delta: ['差值', 'Difference'],
  seed: ['种子', 'Seed'],
  runs: ['流程样本', 'Process runs'],
  range: ['允许范围', 'Valid range'],
  more: ['显示更多', 'Show more'],
  empty: ['当前项目没有可试算的参数或构筑。', 'No editable parameters or loadouts.'],
  optimize: ['设为调优目标', 'Tune to this value'],
  configuration: ['流派', 'Archetype'],
  forkFirst: ['如需按新构筑调优，请先另存试算副本。', 'Save a copy to tune the new loadout.'],
  detail: ['显示每项的计算式与绑定', 'Show formulas and bindings'],
  change: ['仅看变化', 'Changes only'],
  bad: ['请输入范围内的有效数值。', 'Enter a value within bounds.'],
  shared: [
    '基础属性可能同时作用于双方，双方的场景输入会分别列出。',
    'Base attributes can affect both sides. Scene inputs are shown separately.'
  ],
  scope: [
    '此处对比通用数值模型。独立关卡和专属战役另行模拟。',
    'Compares the shared numerical model. Levels and specialized campaigns run separately.'
  ]
} as const
export const impactText = (id: keyof typeof labels, lang: 'zh' | 'en') =>
  labels[id][lang === 'zh' ? 0 : 1]
