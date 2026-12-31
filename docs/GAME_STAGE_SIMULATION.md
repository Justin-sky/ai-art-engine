# 通用整关模拟

关卡、数值过程和选卡共用原有数值节点。游戏名、题材、表名和展示文案都不参与通关判定。每个关卡可以单独决定模拟哪些过程、何时选择、如何结转以及达成什么目标。没有过程时保留静态分析和已有的单项试算。

## 打开与复算

导入以下任一 `analysis@1` 项目，打开「关卡分析」，在详情点「查看整关模拟」。有选卡的关卡也能从「局内成长与选卡 → 整关模拟」进入。固定规则关卡从「联动试算」进入。用「编辑整关规则」修改当前关卡，选择已有过程后点「添加步骤」。编辑器可指定选择时点、来源、分组、触发条件和数量，也支持直接编辑规则 JSON。手动保存的规则标为假设。

| 可编辑项目                                                     | 关卡 ID    | 达成条件                   | 需要核对的机制                                       |
| -------------------------------------------------------------- | ---------- | -------------------------- | ---------------------------------------------------- |
| [雪线哨站](../examples/game-build/stages/watch.analysis.json)  | `north-01` | 三波结束后城墙仍有耐久     | 三选一升级、二选一修理箱、前置卡、共享限领和耐久结转 |
| [拼色工坊](../examples/game-build/stages/tiles.analysis.json)  | `色盘/α`   | 两个限步目标都达成         | 四选二、互斥、奖励步骤和一选一                       |
| [河岸早市](../examples/game-build/stages/market.analysis.json) | `周市-007` | 每日周转成功且周结现金达标 | 二选一进货、三选二集市和独立的周结过程               |
| [河岸早市](../examples/game-build/stages/market.analysis.json) | `walk-in`  | 固定订单达到周结目标       | 无选卡，仅运行基线                                   |
| [河岸早市](../examples/game-build/stages/market.analysis.json) | `rain-day` | 两日周转成功且现金达到 24  | 低现金补贴、普通进货、独立随机游商                   |

这些都是原创合成配置。数值过程和目标可按项目替换。世界预览、单过程成功率和整关达成率分别计算。装备碰撞、武器行为、连续空间、动态 AI 等需要对应的模型或[工作台适配器](GAME_ADAPTERS.md)提供结算规则。

```powershell
node scripts/standalone-analysis.mjs examples/game-build/stages/market.analysis.json rain.html --stage-simulation --stage rain-day
```

使用游戏分析技能 1.1.0 及含有本功能的工作台源码时，可在技能目录下批量复算。指定可信的工作台目录 `$engine` 和新的输出目录 `$out`。

```powershell
node scripts/run.mjs --engine $engine --project assets/market.analysis.json --mode stage --stage rain-day --samples 512 --tag 现金 --seed 2026 --out $out
```

输出包括工作台快照、`report.json` 和离线页面。传入 `--no-html` 可仅生成数据。带有 `game.adapter.json` 的工程也能使用 `--repo` 读取关卡和数值模型。关卡 ID 按原字符串匹配，只有一个已配模拟的关卡时可以省略 `--stage`。旧的 `--mode battle` 会优先使用显式整关规则，再查找专用战役。

## 从现有关卡接入

在 `levels@1` 的关卡对象上提供 `simulation`。下面的示例使用早市项目的数值过程与选择池。订单成功后现金先结转，低于 10 时发补贴，最后由验收过程判断是否达标。

```json
{
  "id": "order-01",
  "threshold": 12,
  "simulation": {
    "evidence": "assumed",
    "initial": { "cash": 8 },
    "fromLevel": { "goal": "threshold" },
    "steps": [
      {
        "id": "shop",
        "process": "trade",
        "inputs": { "rent": 13 },
        "before": [{ "source": "进货" }],
        "carry": { "cash": "balance" },
        "after": [{ "source": "补贴", "group": "fair", "offer": 3, "take": 1, "when": "cash < 10" }]
      },
      { "id": "check", "process": "audit" }
    ]
  }
}
```

| 字段                | 含义                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `initial`           | 数值输入 ID 到起始值。未提供的输入使用数值模型默认值或选中构筑的绑定值                                             |
| `fromLevel`         | 数值输入 ID 到关卡字段，如 `{"goal":"threshold"}`。与选择池中单次试算的 `simulation.level` 映射方向相反            |
| `opponent`          | 可选的对方构筑 ID。当前构筑提供己方绑定                                                                            |
| `effects`           | 卡牌效果名到数值输入 ID 的别名。依次使用关卡映射、选择池的 `simulation.inputs`、同名输入。只累加本次选中新卡的增量 |
| `steps`             | 有序步骤。每步 `id` 唯一，可选 `name` 和 `event`。后者须关联本关唯一的展示事件                                     |
| `process`           | `numerical@1.processes` 中的 ID。只发奖励的步骤可以省略，整关至少有一个过程                                        |
| `inputs`            | 本次过程临时输入，不能覆盖持久状态。检查是否被该过程或其依赖公式引用                                               |
| `carry`             | 后续数值输入 ID 到本步局部变量 ID。只在成功时写回                                                                  |
| `before` 和 `after` | 过程开始前及成功结转后的选择列表，按声明顺序处理                                                                   |

1. 各选卡事件要求非空 `source`。省略 `group` 会按顺序对应普通轮次，指定组则独立抽取。两种来源共用本局持有量、前置、互斥、栏位、上限和刷新预算。来源文字只供统计。相同标签可多次出现。
2. `offer` 和 `take` 默认继承选择池的 N 和 M，支持 1 ≤ M ≤ N ≤ 12。可分别调整 `refreshGroup`、`refreshes`。候选不足时最多选实际候选数，无合法整组时可刷新或跳过。默认每个卡牌 ID 只获得一次，显式 `limit` 可允许多次。
3. `when` 使用已有数值公式语法，读取事件执行时的数值输入和衍生公式。例如 `cash < 10` 或 `randint(1,100) <= 50`。需要过程局部值时先用 `carry` 结转。条件不成立保留原轮次位置，不抽取、不扣费，后续普通轮次仍使用预定的组。随机触发和每次数值过程有各自的种子，不会因刷新多消耗一次过程随机数。
4. 过程触发 `until` 后按 `success` 判断结果。超过迭代上限仍未停止计为超时。任一失败或超时即中断，不发该步的后置奖励。全部必需过程通过才计整关通关。
5. 导入时检查结构，运行前检查跨表引用、事件、数值范围和池容量。未知过程、缺失的卡牌效果输入、无效结转等会给出错误。部分建模的卡会列在 `partial` 中。最多 512 个步骤、400 次预定选择、每个时点 64 次选择、每策略 4096 局，复杂配置还受计算预算限制。

## 读报告

- 逐策略核对 `clear + failed + limit = samples`。每一步的到达数等于上一步通过数。通关率以开局数为分母，附 95% Wilson 区间。转胜和转败按相同种子配对，差值等于相对不选卡的净增通关局数。
- `sources` 按来源区分未触发、实际抽取、空池、已有候选但未选、含刷新在内的候选数和最终获得数。费用、刷新和领取均按每局开始计算均值。目标获得按整局至少一次计数。
- `simulation.samples` 是每个策略的开局数，`simulation.rows[].samples` 是单局明细。切换样本可查看实际输入、结果、结转、过滤原因、累计效果与剩余预算。可从中途退回重选。带额外奖励或条件时，使用整关手选，以免把独立路线上的第几次选卡错配给其他来源。
- `simulation.replays` 保留各策略出现过的每类结果的首个样本。调优时固定输入、构筑、目标、种子和样本数，检查关卡配置版本及未覆盖的机制。通关率只描述当前模型。

## 工作台回归

在工作台源码目录运行内核测试。若已用技能生成带有离线页面的通用关卡报告，可把一个或多个可信的本地结果目录交给界面测试。测试核对所有策略的计数、各步结果、奖励来源和最后一个样本的状态，并复核手选及短预览对整关的影响。

```powershell
node node_modules/vitest/vitest.mjs run tests/levelStage.test.ts
node node_modules/electron/cli.js scripts/test-stage-simulation.cjs $out
```
