import type { Lang } from '@shared/gameAssets/analysis/contract'

const text = {
  title: ['实测校准', 'Calibrate from observations'],
  help: [
    '用一列输入 x 和一列观测值 y 拟合新公式。原公式保持不变。',
    'Fit a new formula to one input x and one measured output y. Existing formulas stay unchanged.'
  ],
  import: ['打开数据文件', 'Open samples'],
  example: ['载入合成示例', 'Load synthetic example'],
  exampleSource: ['合成校准示例', 'Synthetic calibration example'],
  sample: ['观测数据', 'Observations'],
  format: [
    'CSV / TSV 两列，可带 x,y 表头。JSON 使用 [x,y] 数组或 {x,y} 对象的列表。最多 10,000 行、1 MiB。',
    'Two CSV / TSV columns with optional x,y header or a JSON array of [x,y] pairs or {x,y} objects. Up to 10,000 rows and 1 MiB.'
  ],
  source: ['样本来源', 'Sample source'],
  sourceHint: ['填写实验批次、版本或文件名', 'Trial, revision or filename'],
  method: ['拟合方法', 'Curve'],
  linear: ['一次线性', 'Linear'],
  quadratic: ['二次曲线', 'Quadratic'],
  input: ['绑定输入量', 'Input'],
  createInput: ['一并新建输入量', 'Also create input'],
  id: ['新公式 ID', 'New formula ID'],
  name: ['显示名称', 'Display name'],
  defaultName: ['校准结果', 'Fitted estimate'],
  fit: ['拟合曲线', 'Fitted curve'],
  train: ['训练样本', 'Training'],
  holdout: ['留出样本', 'Held out'],
  error: ['预测误差', 'Residuals'],
  sampleRule: [
    '按 x 大小分组，约每五组留出一组验证。相同 x 的样本始终一起分组，两端保留在训练集。',
    'About one in five distinct x values is held out in sorted order. Repeated x values stay together and both endpoints train the curve.'
  ],
  mae: ['平均绝对误差', 'Mean absolute error'],
  rmse: ['均方根误差', 'Root mean square error'],
  maximum: ['最大绝对误差', 'Max absolute error'],
  limit: [
    '超出采样范围的输入按最近边界计算。',
    'Inputs outside the sampled range use the nearest endpoint.'
  ],
  range: ['采样范围', 'Sampled range'],
  check: ['试算 x', 'Preview x'],
  prediction: ['预测 y', 'Predicted y'],
  clamped: ['当前试算已取边界值', 'Preview clamped to endpoint'],
  sampled: [
    '图中仅显示抽样点，误差统计覆盖全部留出样本。',
    'Plot points are sampled. Error metrics use every held-out observation.'
  ],
  largest: ['误差最大的留出样本', 'Largest holdout errors'],
  obs: ['观测 y', 'Observed y'],
  residual: ['预测 − 观测', 'Predicted − observed'],
  formula: ['生成公式', 'Generated formula'],
  save: ['新增到数值系统', 'Add to numerical model'],
  saved: ['已添加公式，证据类型为假设。', 'Added a formula with assumed evidence.'],
  required: ['请先填写样本来源和公式名称。', 'Enter a source and a formula name.'],
  invalid: ['请检查数据或表达式', 'Check data or formula'],
  empty: [
    '导入或粘贴数据后显示曲线与留出误差。',
    'Open or paste observations to see the curve and holdout errors.'
  ],
  tooLarge: ['文件超过 1 MiB。', 'The file exceeds 1 MiB.'],
  badFile: ['无法读取文件。', 'Could not read the file.']
} as const

export function calibrationText(key: keyof typeof text, lang: Lang) {
  return text[key][lang === 'zh' ? 0 : 1]
}
