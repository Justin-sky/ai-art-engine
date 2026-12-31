import { useI18n } from 'vue-i18n'

const labels = {
  title: ['流派生态', 'Archetype balance'],
  single: ['流派', 'Archetype'],
  create: ['新建流派', 'New archetype'],
  createTag: ['按组件标签创建', 'Create from component tag'],
  empty: [
    '选择一个组件标签创建首个流派，也可以新建空白规则，手动指定方案。',
    'Start with a component tag, or create a blank rule to assign loadouts manually.'
  ],
  remove: [
    '删除此流派后，手动指定给它的方案将恢复自动归类。可以撤销。',
    'Delete this archetype and return its manual assignments to automatic classification? You can undo this.'
  ],
  counts: ['方案分布与强度', 'Loadout distribution and strength'],
  sample: ['样本占比', 'Sample share'],
  samples: [
    '占比来自全部已保存方案。玩家使用率需另行采集。平均评分只统计有效方案。',
    'Shares describe saved loadouts. Player usage requires separate data. Only valid loadouts contribute to mean scores.'
  ],
  scoring: [
    '跨流派得分率按实际场次加权，胜计 1 分、平计半分。排除同流派及未归类对局。',
    'Points are weighted by games. Wins earn 1 and draws ½. Games within an archetype and unassigned matchups are excluded.'
  ],
  rules: ['归类规则', 'Classification rule'],
  minimum: ['最少匹配组件种数', 'Min. distinct components'],
  priority: ['优先级', 'Priority'],
  earlier: ['提高优先级', 'Move earlier'],
  later: ['降低优先级', 'Move later'],
  rulesHint: [
    '每个装入组件按标签单独匹配，重复件只计一次。按优先级采用首个达标流派。留空标签只允许手动指定。',
    'Each distinct equipped component is matched separately. The first qualifying rule wins. Empty tags allow manual assignment only.'
  ],
  assignments: ['方案归类', 'Loadout classification'],
  unassigned: ['未归类', 'Unassigned'],
  why: ['达标规则 · 匹配数 / 门槛', 'Qualifying rules · matches / minimum'],
  auto: ['自动', 'Automatic'],
  override: ['手动指定', 'Manual override'],
  average: ['平均评分', 'Mean score'],
  strength: ['跨流派得分率', 'Cross-archetype points'],
  incompatible: [
    '请保持相同的种子、每侧次数、有效方案及流派归属，再比较得分率。',
    'Comparing points requires identical seeds, run counts and valid loadout memberships.'
  ],
  previous: ['基准得分率', 'Baseline points'],
  network: ['流派克制网络', 'Archetype counters'],
  networkHint: [
    '箭头从优势方指向劣势方，数字为中心流派对该对手的得分率。选择对手查看各方案战绩。',
    'Arrows point from the stronger side to the weaker side. Each rate shows the center’s points against that opponent. Select a rival to inspect the games.'
  ],
  equal: ['势均力敌', 'Even'],
  needGroups: [
    '至少将两套有效方案分到不同流派，再模拟对战。',
    'Assign valid loadouts to at least two archetypes and run the matrix.'
  ],
  run: ['运行对战矩阵以查看流派胜负。', 'Run the matrix to see matchups.'],
  noSample: ['当前流派没有有效对局。', 'No eligible games for this archetype.'],
  focus: ['设为中心', 'Focus'],
  drill: ['联动试算', 'Inspect matchup']
} as const

export function useArchetypeText() {
  const { locale } = useI18n()
  return (id: keyof typeof labels) => labels[id][locale.value.startsWith('zh') ? 0 : 1]
}
