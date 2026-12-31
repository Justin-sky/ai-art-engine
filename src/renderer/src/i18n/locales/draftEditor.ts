import type { Lang } from '@shared/gameAssets/analysis/contract'

const labels = {
  title: ['选卡配置', 'Choice configuration'],
  import: ['导入 JSON', 'Import JSON'],
  export: ['导出 JSON', 'Export JSON'],
  fresh: ['新建配置', 'New configuration'],
  example: ['加载四选二示例', 'Load 4-pick-2 sample'],
  apply: ['应用到关卡集', 'Apply to levels'],
  changed: [
    '编辑后的规则按模型假设保存。来源说明描述的是原始配置，具体数值以当前规则为准。',
    'Edited rules are saved as assumptions. Source notes describe the original configuration. Current rule values take precedence.'
  ],
  cancel: ['取消', 'Cancel'],
  help: [
    '应用后会更新共用此配置的关卡。新建、加载示例或导入会替换当前编辑副本。',
    'Apply updates every level sharing this configuration. New, sample and import replace the local copy.'
  ],
  custom: ['自定义选卡', 'Custom choices'],
  manual: ['手动配置', 'Manual configuration'],
  name: ['名称', 'Name'],
  mapping: ['选卡与数值流程联动', 'Connect picks to a process'],
  process: ['关联流程', 'Linked process'],
  disabled: ['不关联', 'No process'],
  effect: ['累计效果', 'Total effect'],
  field: ['关卡字段', 'Level field'],
  input: ['数值输入', 'Numerical input'],
  add: ['添加映射', 'Add mapping'],
  choose: ['请选择', 'Choose'],
  unmapped: ['未找到匹配的流程或输入', 'Process or input unavailable'],
  mappingHelp: [
    '选择实际引用这些输入的流程。至少绑定一种累计效果，选卡增量加到构筑或模型输入上。关卡字段可替换其余未绑定输入。同一输入只能绑定一次。',
    'Map at least one effect to an input used by the process. Effects add to the build or model input. Level fields replace free inputs only. Each input can be mapped once.'
  ],
  missingEffects: ['请先为卡牌添加累计效果。', 'Add card effects before linking a process.'],
  source: ['来源', 'Source'],
  offer: ['展示 N 张', 'Offer N'],
  take: ['选择 M 张', 'Pick M'],
  refreshes: ['每轮刷新上限', 'Refreshes per round'],
  cost: ['每次消耗', 'Cost per refresh'],
  budget: ['全局刷新预算', 'Run budget'],
  pool: ['卡池', 'Pool'],
  rounds: ['轮数', 'Rounds'],
  round: ['当前轮', 'Round'],
  group: ['抽取组', 'Offer group'],
  refreshGroup: ['刷新组', 'Refresh group'],
  same: ['沿用抽取组', 'Same as offer group'],
  addPool: ['新增卡池', 'Add pool'],
  poolNote: [
    '新增轮次沿用末轮的抽取组。删减从末轮开始。',
    'New rounds reuse the last offer group. Reducing the count removes rounds from the end.'
  ],
  weights: ['编辑组内权重', 'Edit group weights'],
  card: ['卡牌', 'Card'],
  weight: ['权重', 'Weight'],
  absent: ['未入组', 'Not in group'],
  include: ['加入该组', 'Add to group'],
  exclude: ['从组中移除', 'Remove from group'],
  addCard: ['新增卡牌', 'Add card'],
  id: ['卡牌 ID', 'Card ID'],
  kind: ['类型', 'Kind'],
  rank: ['优先级', 'Priority'],
  limit: ['获得上限', 'Pick limit'],
  tags: ['标签', 'Tags'],
  requires: ['前置卡牌 ID', 'Required card IDs'],
  excludes: ['互斥卡牌 ID', 'Excluded card IDs'],
  effects: ['累计效果', 'Additive effects'],
  addStat: ['添加属性', 'Add stat'],
  stat: ['属性名', 'Stat key'],
  remove: ['删除', 'Remove'],
  info: [
    '多个标签或 ID 用逗号分隔。权重只影响所选组，卡牌属性在所有组间共用。',
    'Separate tags and IDs with commas. Weights apply to one group. Card attributes are shared across groups.'
  ],
  json: ['编辑完整 JSON', 'Edit full JSON'],
  form: ['返回表单', 'Back to form'],
  reset: ['还原 JSON', 'Revert JSON edits'],
  error: ['配置无效', 'Invalid configuration'],
  loading: ['正在载入…', 'Loading…'],
  large: ['文件超过 16 MiB', 'File exceeds 16 MiB'],
  schema: [
    '完整配置支持卡槽、装备条件、关卡与卡池映射等字段。',
    'Use the full configuration for slots, equipment conditions and stage-to-pool mappings.'
  ]
} as const
export type DraftEditorText = keyof typeof labels
export const draftEditorText = (key: DraftEditorText, lang: Lang) =>
  labels[key][lang === 'zh' ? 0 : 1]
