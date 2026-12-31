import type { Lang } from '@shared/gameAssets/analysis/contract'

const messages = {
  title: ['多参数智能调优', 'Multi-parameter tuning'],
  open: ['展开', 'Expand'],
  close: ['收起', 'Collapse'],
  guide: [
    '各方案与基线用相同种子比较。按目标偏差排序，同分时优先改动较小的方案。取最多三组用另一批种子复验，均值须两次通过约束并更接近目标。',
    'Each candidate shares seeds with the baseline. Target distance ranks first and smaller changes break ties. Up to three candidates use fresh seeds for validation. Means must pass all bounds and improve twice.'
  ],
  budget: ['候选组合上限', 'Candidate limit'],
  validation: ['复验采样', 'Validation samples'],
  trials: ['模拟次数上限', 'Trial limit'],
  parameter: ['添加参数', 'Add parameter'],
  guard: ['添加指标约束', 'Add constraint'],
  bounds: ['约束指标（均值）', 'Constraint on mean'],
  optional: ['不限', 'No limit'],
  remove: ['移除', 'Remove'],
  search: ['搜索并复验', 'Search and validate'],
  training: ['搜索均值', 'Search mean'],
  holdout: ['复验均值', 'Validation mean'],
  shortlist: ['通过复验', 'Validated'],
  none: [
    '未找到两轮均改善且满足约束的方案。请检查参数和目标的关联，或调整范围与采样。',
    'No candidate improved twice within bounds. Check parameter dependencies, ranges or sample counts.'
  ],
  evaluated: ['已评估组合', 'Evaluated'],
  movement: ['平均改动（占各自范围）', 'Mean change as share of range'],
  chart: [
    '横轴为平均改动，纵轴为搜索目标偏差。左下角更优。',
    'Horizontal axis shows mean change, vertical axis shows search error. Lower left is better.'
  ],
  failed: ['违反约束', 'Outside bounds'],
  unverified: ['未通过或未复验', 'Failed or unverified'],
  failedValidation: ['复验未改善', 'No validation gain'],
  skipped: ['未入选复验', 'Not shortlisted'],
  choose: ['预览方案', 'Preview'],
  chosen: ['已选', 'Selected'],
  preview: ['副本变更预览', 'Preview of the new copy'],
  previewGuide: [
    '按项目原有种子和运行次数重算下列变化。单次场景结果可能与上方多次采样的均值不同。',
    'The preview uses the original project seed and run count. Individual scenarios can differ from sampled means.'
  ],
  impact: ['联动指标变化', 'Linked changes'],
  build: ['流派与羁绊', 'Archetype and synergies'],
  linked: [
    '修改后，副本将解除这些参数的仓库映射',
    'The new copy will detach these repository mappings'
  ],
  details: ['全部组合与未通过原因', 'All candidates and reasons'],
  working: ['正在复核并计算联动变化…', 'Rechecking and calculating linked changes…'],
  estimate: [
    '有限采样只反映当前模型，不保证全局最优或真实玩家表现。',
    'Finite samples describe this model only. They do not guarantee a global optimum or live player outcomes.'
  ],
  empty: ['无可调参数', 'No adjustable parameters'],
  worker: ['调优计算已中断，请重试。', 'Tuning was interrupted. Please retry.']
} as const
export type BalanceText = keyof typeof messages
export function balanceText(id: BalanceText, lang: Lang) {
  return messages[id][lang === 'zh' ? 0 : 1]
}
