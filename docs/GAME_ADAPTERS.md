# 游戏数值分析引擎的扩展与验收

## 选择接入方式

| 项目已有资料                       | 工作台或命令行的接入方式                                          | 结果边界                                                       |
| ---------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------- |
| 只有游戏名称、玩法描述             | 创建项目，核对识别理由和主玩法                                    | 生成可编辑假设，缺少项目取值与运行证据                         |
| 本地目录或 ZIP                     | 只读扫描，复核自动匹配、候选常量、漏读与歧义                      | 仅匹配可解析的显式数字，脚本只做静态提取                       |
| 配置命名、单位或模型路径不同       | 在项目根目录声明 [game.adapter.json](game-repository-manifest.md) | 支持路径定位、别名、缩放和双方场景输入                         |
| 有专属公式、循环、构筑或整关机制   | 将数值、构筑、经济、关卡和选卡写成版本化数据文档并在清单选用      | 规则须在对应模型表达能力内                                     |
| 新的战斗运行时、文件格式或编辑界面 | 在受信任的适配器层开发并进行代码审查与重新构建                    | 自定义算法需要开发和独立验收。用户仓库没有加载可执行扩展的权限 |

### 两个可以直接复现的流程

在引擎根目录运行。输出文件应为新文件，且位于源仓库之外。

```powershell
node scripts/analyze-game.mjs --repo examples/game-adapters/cards --impact attr.power=15 --loadout wallSet --out cards.analysis.json
node scripts/standalone-analysis.mjs cards.analysis.json cards.html
node scripts/analyze-game.mjs --repo examples/game-adapters/foundry --out foundry.analysis.json
node scripts/standalone-analysis.mjs foundry.analysis.json foundry.html --draft-battle
```

在「星港牌阵」中，仓库字段 `impulse` 的值 1200 乘以 0.01 得到模型基础强度 12。联动分析可以试算 15，再切换防守构筑。对照两侧的羁绊与修正，查看我方和对手的伤害公式。共同基础属性可能同时影响双方。联动页会列出有差异的观测量，关闭「仅看变化」可核对没有变化的列。只调整数值时，点击指标旁的「设为调优目标」可带入目标值、参数和范围。更换构筑后先保存副本，以新构筑为基线调优。

在「回炉工坊」中，工坊公式、订单流程、合约关卡与选卡池各自独立。打开关卡分析，选择选卡页面中的整关模拟，按同一批种子比较策略，查看每单的到达、通过和超时数，再选择一条样本查看单局回放。通用联动页对比数值模型，不会把整关或专属战役混入普通流程成功率。关卡结果需要在关卡页另验。

## 架构审计

下表中的共享路径以 `src/shared/gameAssets` 为根。工作台路径以 `src/renderer/src/components/dive/machinations/analysis` 为根。

| 位置             | 重构前的风险                                           | 当前边界                                                                                   |
| ---------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| 项目解析和预览   | 特定游戏的字段、恢复方法和大型载荷进入公共逻辑         | `adapters/projects.ts` 统一注册、校验和剔除预览无关载荷，旧版存档字段保持原样              |
| 名称与玩法       | 游戏名、模板和执行语义容易混在一起                     | 名称别名在 `adapters/titles.json`，模板在 `adapters/presets/`，模拟读取模型                |
| 关卡、选卡、战役 | 关卡表名、关卡标识、随机种子修正和槽位规则影响普通项目 | `adapters/play.ts` 组合可信规则，`adapters/campaign.ts` 保留兼容入口，专属逻辑放在 `intl/` |
| 工作台           | 专属渲染、战役入口和工作线程散布在通用视图             | `adapters/` 中选择专属视图，游戏组件和工作线程在 `adapters/intl/`                          |
| 仓库             | 容易将多个同名字段、程序常量或错误单位当作确定值       | `analysis/manifest.ts`、`ingest.ts`、`native.ts` 分别负责契约、映射审计、模型选择          |
| 联动和调优       | 顺序试改会产生无效中间状态，编辑后可能残留旧映射       | 多变量一次提交并校验最终状态，仅移除变动参数的当前来源。首次映射记录保留供追溯             |

注册表是构建期的组合入口。新增受信任的项目字段时在 `adapters/projects.ts` 注册唯一键和校验器，新增选卡或关卡算法时在 `adapters/play.ts` 注册策略。独立界面放在工作台的适配器目录中。请勿在通用工作台、公式、经济、选卡和关卡代码中加入游戏名称、字段名或关卡编号分支。边界测试可检测已知项目标识和绕开公共入口的导入，还需代码审查识别新语义。

## 调优结果怎么解释

命令行支持多次 `--impact KEY=NUMBER`、可选 `--loadout` 和 `--balance` JSON。两种任务独立使用原始项目为基线，`--out` 保存原始分析项目。工作台需要明确选择方案并通过预览才能保存副本。

```powershell
$spec = '{"variables":[{"key":"input.price","min":13,"max":17,"integer":true},{"key":"input.production","min":5,"max":8,"integer":true}],"metric":"formula.gain","goal":63,"guards":[{"metric":"formula.margin","min":8,"max":9}],"budget":20,"samples":4,"validationSamples":8}'
node scripts/analyze-game.mjs --repo examples/game-adapters/shop --balance $spec
```

- 主目标最小化指标均值与目标的绝对差。约束检查样本均值，不能保证每一局都满足。成功率使用 0 到 100 的百分数。
- 最多 4 个可调参数、4 个约束、160 组候选。每组单个样本块最多 256 次，总预算上限 5,000 次。整数空间足够小时枚举，其余情况结合边界、低差异采样和局部搜索。
- 相同参数组使用同一组种子进行配对比较。先固定最多 3 组候选，再用后续不重叠的种子段复验。只有两个样本段都满足约束并优于基线的方案才能入选。没有合格项会明确返回空结果。
- 复验仅表示给定模型和预算下的改进。没有全局最优保证，少量样本也不足以推断玩家群体、长尾风险或线上经济稳定性。实际发布前应按难度、玩家分层、关卡和版本分开核对。

## 可重复验证

```powershell
npm run typecheck
npm test -- --maxWorkers=8
npm run check:cjk
node scripts/verify-game-adapters.mjs adapter-results.json
```

通用交叉验收对 22 个模板做保存与重放，使用 8 个独立的合成目录及对应带一层包装目录的 ZIP，覆盖战斗、卡牌、经营、竞速、节奏、叙事 6 类场景。每个样例核对来源、预览、两参数调优、独立样本复验及原始项目不变性。确定性公式目标用于核对搜索管线。随机指标、过期推荐、约束不可行、非法数据与大规模歧义另有专项用例。

可在本机用 Electron 执行 `scripts/test-game-adapters.cjs cards.html shop.html foundry.html`。三个 HTML 需用各自样例生成，测试会在首个 HTML 同级的 checks 目录写入截图和临时运行配置。

INTL 只使用原有 V4 项目做回归。私有快照与结果保留在本机，通用 CI 无需这些文件。基准目录须有该项目原始的 INTL.results.json 和 INTL.stress.json。下列检查对照项目摘要、整场汇总、通用指标和全部非耗时字段。

```powershell
node scripts/stress-intl.mjs $model new-stress.json
node scripts/check-intl-regression.mjs $model new-stress.json
```

回归一致性不能替代 Unity 整场逐帧实测、服务器结算或新游戏的生产项目验收。
