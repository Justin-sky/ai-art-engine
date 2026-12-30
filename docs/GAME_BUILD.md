# 构筑系统与公式图形编辑

从「游戏」分组添加「构筑系统」。初始模型为空。可以从属性、槽位和组件开始，随后按需添加羁绊、计算公式和实验条件。模型没有流派、职业、货币或战斗类型的预设。游戏机制、数值系统、经济模型继续使用各自的文档。

## 四个节点怎样配合

| 节点                         | 配置字段                 | 负责的内容                                   | 输出                                           |
| ---------------------------- | ------------------------ | -------------------------------------------- | ---------------------------------------------- |
| 游戏机制 `game.economy`      | `gameEconomyDiagramJson` | 原有 Machinations 图和机制步进               | `out-text` 接经济模型 `in`                     |
| 数值系统 `game.numerical`    | `gameNumericalJson`      | 输入量、数值表、计算公式和多步流程           | `out-text` 分别接构筑和经济模型 `in-numerical` |
| 构筑系统 `game.build`        | `gameBuildJson`          | 组件搭配、羁绊、属性效果、组合搜索与对战矩阵 | `out-text` 接经济模型 `in-build`               |
| 经济模型 `game.economyModel` | `gameEconomyModelJson`   | 玩家行为、机制映射、消耗、发奖与账本         | 可查事件、交易和资源差额                       |

只看属性和组合时，可以单独运行构筑节点。做对战时，在「数值联动」中选择数值流程，将双方属性分别映射到不同输入量。「经济模型」需启用 `simulation@1` 联动。可以跟随当前构筑，也可以在联动设置里按玩家指定方案和对手。每个输入量只有一个来源，重复映射会提示冲突。有实时连接时优先读取当前文档，断开后可使用保存的快照。结算追踪显示本次使用的方案和非零输入。

## 可运行的最小配置

将下面的 JSON 保存在文件中，在构筑节点的「模型与文件」中导入。模块 A 提供 2 点信号，模块 B 提供 3 点。一起装入后触发双件效果，把 5 放大到 10。扣除 3 点成本，评分为 7。搜索会列出 3 个符合约束的组合。

```json
{
  "schema": "build@1",
  "id": "network",
  "title": "信号组合",
  "revision": "1",
  "attributes": [{ "id": "signal", "name": "信号", "value": 0 }],
  "slots": [{ "id": "tray", "name": "插槽", "capacity": 2, "min": 1 }],
  "components": [
    {
      "id": "a",
      "name": "模块 A",
      "tags": ["pair"],
      "slots": ["tray"],
      "cost": 1,
      "limit": 1,
      "effects": [{ "op": "add", "target": "signal", "amount": 2 }]
    },
    {
      "id": "b",
      "name": "模块 B",
      "tags": ["pair"],
      "slots": ["tray"],
      "cost": 2,
      "limit": 1,
      "effects": [{ "op": "add", "target": "signal", "amount": 3 }]
    }
  ],
  "synergies": [
    {
      "id": "both",
      "name": "双件",
      "members": [],
      "tags": ["pair"],
      "match": "any",
      "scope": "selected",
      "stack": "highest",
      "tiers": [{ "count": 2, "effects": [{ "op": "multiply", "target": "signal", "amount": 2 }] }]
    }
  ],
  "loadouts": [
    { "id": "single", "name": "单件", "picks": { "tray": ["a"] } },
    { "id": "pair", "name": "双件", "picks": { "tray": ["a", "b"] } }
  ],
  "active": "pair",
  "budget": 3,
  "score": "signal-spent",
  "settings": {
    "seed": 2026,
    "runs": 32,
    "limit": 1000,
    "top": 5,
    "alertRate": 0.7,
    "alertFactor": 8
  },
  "bindings": {
    "self": { "left": "signal" },
    "other": { "right": "signal" },
    "process": "compare",
    "draw": "difference==0"
  }
}
```

下面的 `numerical@1` 可导入数值系统。连接后，以信号差作为比较条件。双件胜过单件，得分率为 100%。将两个模块的信号都改成零可以测试平局。

```json
{
  "schema": "numerical@1",
  "id": "testSignal",
  "title": "信号测试",
  "revision": "1",
  "seed": 2026,
  "runs": 1,
  "inputs": [
    { "id": "left", "name": "本方", "value": 0 },
    { "id": "right", "name": "对方", "value": 0 }
  ],
  "tables": [],
  "formulas": [],
  "processes": [
    {
      "id": "compare",
      "name": "比较",
      "maxIterations": 1,
      "locals": [{ "id": "difference", "name": "差值", "initial": 0 }],
      "steps": [{ "name": "计算差值", "set": { "difference": "left-right" } }],
      "until": 1,
      "success": "difference>0"
    }
  ]
}
```

## 公式与执行顺序

- 在「数值系统 → 计算公式」或「数值系统 → 结算流程」点击「图形编辑」。结算流程可按步骤名、局部变量和表达式搜索。也可在构筑的属性效果、条件、组合评分、平局条件中打开同一编辑器。
- 选中图上的一个分支，可以换成常量、拖入变量、更换运算符，或在外层增加运算。表达式文本随图同步。失效的变量或语法会阻止应用。图中灰色分支在当前条件下未执行。
- 右侧的试算值只影响当前表达式预览。上游公式的数值沿用打开时的样本。查表公式预览显示查表前的键，完整结果请用数值系统试算。常规流程预览取第一轮，随机流包含前置步骤、条件和同一步中更早的随机调用。在单局回放里可按轮次核对实际结算。
- 同一步中多个赋值同时生效，后一个赋值读取的仍是该步开始时的变量。需要读取刚写入的数据时请拆成两个步骤。无效公式修复后再写回画布。

## 如何解释结果

1. 槽位按最少数量、容量和可装入范围检查。组件可配置份数上限、成本、前置、排斥和互斥组。「仅收集」成员可以补齐图鉴，不参与装配和搜索。
2. 组件可通过明确成员名单或标签条件加入羁绊。标签可要求任一匹配或全部匹配。`selected` 统计装入成员，`collection` 对装入与额外拥有的成员取并集。`highest` 只计算已达到的最高档，`all` 累计所有已达到的档次。
3. 在基础值上依次执行属性效果。优先级数值小的先执行，同一优先级按组件目录、羁绊目录与档次顺序执行，最后应用属性上下限。`percent` 的 10 表示当前值增加 10%。`pieces` 为已装入数量，`spent` 为总成本，`copies` 为当前组件的第几份，`matched` 为已匹配成员数，`tier` 为触发档次的门槛。
4. 组合搜索保持锁定槽位和额外收藏不变，对其余槽位枚举不区分排列的多重组合。评分由项目定义。达到检查上限时报告标记为部分结果，不能由此断言全局最优。对战矩阵只对已保存的有效方案运行数值流程。
5. 每组对手使用同一批种子交换双方，单对总场次为每侧次数的两倍。第 `i` 个种子为 `(seed + 7919 × i) mod 2³²`，从 0 开始。单格展示胜率，末列展示对所有对手的平均得分率，平局各计半分。没有显式平局条件时按流程成功条件判定，达到迭代上限另有诊断。
6. 在分析页点「设为调参基准」，改变组件、羁绊或联动数值，重新分析后看对战差值。基准保留在当前窗口内，最多缓存 5 个模型，关闭应用前可导出报告。比较时保持种子、每侧次数和对手集合一致。

## MCP 用法

使用 `graph_edit` 中的 `node_upsert` 创建 `typeId: "game.build"` 节点，传入 `params.gameBuildJson`。连接时使用上表中的端口。`task_run` 可把结果写到画布。下列 `machinations_studio` 操作用于只读检查，在实际调用时换成当前画布和节点 ID。

```jsonl
{"op":"build_validate","assetId":"canvas","nodeId":"config"}
{"op":"build_run","assetId":"canvas","nodeId":"config","enumerate":true,"matrix":true}
{"op":"build_trace","assetId":"canvas","nodeId":"config","row":"pair","column":"single","seed":2026}
```

也可传入 `buildDocument` 和 `numericalDocument` 独立试算。`build_validate` 校验结构和关联字段，方案约束问题在 `build_run` 的 `result.loadouts[].issues` 中查看。构筑节点输出 `build_bundle`，包含配置、属性来源、组合搜索、矩阵和诊断。为控制耗时，搜索和矩阵均有工作量限制。超限时请缩小槽位范围、减少方案或分批处理。
