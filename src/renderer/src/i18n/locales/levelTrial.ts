import type { Lang } from '@shared/gameAssets/analysis/contract'

const messages = {
  process: ['数值流程', 'Numerical process'],
  processScope: [
    '临时映射仅对本次试算生效。结果是所选模型的流程成功率，不能推算整关通关率。',
    'Overrides apply to this run only. Process success cannot predict the level clear rate.'
  ],
  choose: ['选择流程', 'Choose a process'],
  field: ['关卡字段', 'Level field'],
  input: ['未绑定输入', 'Unbound input'],
  add: ['添加映射', 'Add mapping'],
  remove: ['删除映射', 'Remove mapping'],
  noFields: [
    '关卡缺少可用数值字段，或模型中没有数值流程。',
    'No usable level fields or numerical processes.'
  ],
  noInputs: ['没有可供临时映射的未绑定输入。', 'No unbound inputs available for overrides.'],
  bounds: [
    '数值超出输入范围，或同一输入重复映射。',
    'Value outside the input range or duplicate input mapping.'
  ],
  processRate: ['模型流程成功率', 'Model process success rate'],
  unused: ['该流程未引用此输入', 'Input not referenced by this process'],
  steps: ['平均步数', 'Mean steps'],
  trial: ['构筑对练', 'Loadout matchups'],
  unavailable: [
    '当前关卡没有关联的战斗目标，仅展示配置分析。',
    'No linked battle target. Only configuration analysis is available for this level.'
  ],
  missingBuild: [
    '对练需要关联双方构筑的战斗模型。',
    'A duel needs a combat model with bindings for both loadouts.'
  ],
  missingModel: [
    '缺少匹配的数值模型或目标属性，无法试算。',
    'The required model or target attributes are missing.'
  ],
  scope: [
    '用当前战斗公式对练，结果仅供方案比较。',
    'Uses the current combat formulas for a simulated comparison.'
  ],
  own: ['我方构筑', 'Your loadout'],
  opponent: ['对手', 'Opponent'],
  run: ['试算', 'Run trial'],
  compare: ['比较全部', 'Compare all'],
  cancel: ['停止', 'Stop'],
  clear: ['清空结果', 'Clear results'],
  rate: ['胜率', 'Win rate'],
  games: ['样本', 'Games'],
  record: ['胜 / 平 / 负', 'W / D / L'],
  rounds: ['平均回合', 'Mean rounds'],
  timeouts: ['超时', 'Timeouts'],
  seed: ['种子', 'Seed'],
  limit: ['回合上限', 'Round cap'],
  victory: ['胜利条件', 'Win condition'],
  draw: ['平局条件', 'Draw condition'],
  difference: ['较首个方案', 'vs. first result'],
  pp: ['个百分点', 'pp'],
  economy: ['单次经济循环', 'One economy run'],
  ticks: ['步', 'ticks'],
  successes: ['成功 / 尝试', 'Successes / Attempts'],
  resource: ['资源', 'Resource'],
  opening: ['期初', 'Opening'],
  issued: ['发放', 'Issued'],
  consumed: ['消耗', 'Consumed'],
  closing: ['期末', 'Closing'],
  noEconomy: [
    '没有与该目标匹配的单人经济规则，仅显示战斗结果。',
    'No compatible single-player economy rule for this target. Only combat results are shown.'
  ],
  excluded: [
    '当前经济模型未涵盖该目标的奖励规则。',
    'The economy model does not cover rewards for this target.'
  ],
  error: ['试算失败', 'Trial failed']
} as const

export type LevelTrialText = keyof typeof messages
export const levelTrialText = (key: LevelTrialText, lang: Lang) =>
  messages[key][lang === 'zh' ? 0 : 1]
