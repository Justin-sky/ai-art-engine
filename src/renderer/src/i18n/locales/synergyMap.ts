import { useI18n } from 'vue-i18n'

const labels = {
  query: ['搜索羁绊、组件、标签或属性', 'Find a synergy, member, tag or stat'],
  near: ['差一件', 'One away'],
  filter: [
    '点击两侧节点筛选关联羁绊，点击中间节点查看明细。',
    'Select a member or stat to filter. Select a synergy to inspect it.'
  ],
  lit: ['计入 / 已执行', 'Counted / Applied'],
  idle: ['未计入 / 未达档', 'Missing / Inactive'],
  skipped: ['条件未满足', 'Condition failed'],
  related: ['关联羁绊', 'Related synergies'],
  common: ['共享成员', 'Shared member'],
  stat: ['同一属性', 'Shared stat'],
  conflict: ['装配互斥', 'Equipment conflict'],
  dependency: ['装配依赖', 'Requires'],
  linkHint: [
    '每组展示一例。成员互斥不代表两组羁绊一定互斥。',
    'One example per link type. Conflicting members may have alternatives.'
  ],
  status: ['状态', 'Status'],
  previous: ['上一页', 'Previous page'],
  next: ['下一页', 'Next page'],
  forecast: ['激活路径', 'Activation paths'],
  option: ['路径', 'Path'],
  choose: ['试算可行路径', 'Find paths'],
  replace: [
    '补齐成员和前置，必要时替换未锁定槽中的非成员。按改动少、评分高排序，最多列出五条。',
    'Add members and prerequisites, replacing non-members in unlocked slots if needed. Up to five results, fewest edits then highest score first.'
  ],
  collect: [
    '仅增加额外收集，保留装配。按评分列出最多五条路径。',
    'Keep equipment and add to the collection. Up to five results ranked by score.'
  ],
  covered: ['已达到最高档', 'Highest tier reached'],
  none: [
    '本次局部试算未找到有效路径，可调整槽位、预算或改用组合搜索。',
    'No valid local path found. Review slots or budget, or run a combination search.'
  ],
  result: ['整套方案变化', 'Loadout changes'],
  current: ['当前', 'Current'],
  after: ['试算后', 'Preview'],
  invalid: [
    '当前方案有约束冲突，试算对比使用当前未修正的数值。',
    'Current loadout violates constraints. The preview uses its original values as a baseline.'
  ],
  max: ['方案数已达上限', 'Loadout limit reached'],
  missing: ['候选成员', 'Candidate members'],
  require: ['指定新增成员', 'Include this member'],
  details: ['查看规则', 'Edit rule'],
  title: ['羁绊网络', 'Synergy network'],
  total: ['当前页关联节点', 'Nodes linked on this page'],
  failed: ['无法完成试算', 'Preview failed']
} as const

export function useNetworkText() {
  const { locale } = useI18n()
  return (id: keyof typeof labels) => labels[id][locale.value.startsWith('zh') ? 0 : 1]
}
