# 经济模型与游戏机制

桌面画布中可以分别创建「游戏机制」与「经济模型」。Playground 顶栏也可在这两个工作台间切换。两个工作台各自保存文档与模拟设置，编辑时使用独立的撤销记录。打开旧项目时，原节点仍进入 Machinations 工作台。

| 画布节点 | 类型 ID             | 文档与参数                                             | 运行结果                                                        |
| -------- | ------------------- | ------------------------------------------------------ | --------------------------------------------------------------- |
| 游戏机制 | `game.economy`      | `mx@2`，`gameEconomyDiagramJson`，兼容早期 `mxDocJson` | `machinations_economy_bundle`，含步进结果、预测和数值工作台报告 |
| 经济模型 | `game.economyModel` | `economy@1`，`gameEconomyModelJson`                    | `economy_model_bundle`，含模型、分项账本、分位数、估值和统计    |

策划局内循环、设计闸门或检查公式时，打开「游戏机制」。要从全局供给追到某个玩法的一笔消费、查看多日结余或比较玩家方案，打开「经济模型」。两个节点可以独立运行。

## 从总图找到一次消费

1. 在「经济模型」选择工厂示例。查看采集、工厂、销售三者之间的循环，双击工厂进入冶炼和零件加工。点击左侧树或顶部路径返回上一层。
2. 运行「方案对照」，比较基线和矿石不足两组。初始货款均为零，基线期末为 275，缺矿方案为 175。进入「结果分析」切换方案，点资源行查看流水。
3. 回到「分层总览」，筛选铁矿。卡片显示本轮发放与消耗。展开模块详情检查子树，点资源收支查看原始交易。编辑配方后重新运行。
4. 用「编辑本层核心连线」为策划总图选择关键依赖。切到「全部依赖」或按资源筛选可见推导出的关系。实线表达资源依赖，虚线表达属性、事件等信号。筛选后浅色线表示首轮源端没有发放或转入，或目标端没有消耗或转出。线条只表达可能的路径，逐笔交易以账本为准。
5. 在「资源与状态」和「结算规则」按名称、内部 ID 或物品编号检索。用「实验配置」指定模拟时钟、参数、方案、参与者与目标。可随时停止后台工作线程。用「模型源码」检查完整 JSON，右上角可导出。

## 两个节点如何协作

1. 已有 `.mx.json` 导入「游戏机制」，独立的 `.economy.json` 导入「经济模型」。新建经济模型时可选择空白模板、现成示例或导入文件。工作台内「运行」查看局部结果，桌面版「运行并输出到画布」生成预览和结果文件。
2. 如需跟随机制图的存量变化，从游戏机制的「下游」创建经济模型，或手动连接 `game.economy.out-text` 到 `game.economyModel.in`。再在模型选择页点击「映射游戏机制资源池」。单纯连线不会替换现有模型。Playground 可在同一页面映射当前机制图。
3. 映射模型为每个池单独建账，按原分组或图层归属。`mx` 驱动只读原图，记录流入、流出及快照差额。改名不会改变 ID。增删资源池后需检查绑定。重新选择模板会变更当前经济模型，可先导出副本。
4. 在模型输出包中，`plan` 为定义，`economy` 为结果，`forecast.sampleSteps` 为曲线对应的逻辑步号，`valuation` 与 `telemetryCsv` 提供估值和统计。下游策划案和叙事节点可通过 `out-text` 到 `in-economy` 读取带单位的摘要。显式连到数值系统时，数值输出的 `economyModelBrief` 会保留这份摘要，战力成长倍率沿用原数值配置。完整结果在模型输出 JSON 中。
5. 游戏机制保留原产消比、健康度、单变量扫描和双变量矩阵的计算口径。经济模型逐个账户核算，多种单位不求总产消比，`forecast.sourceSinkRatio` 返回 `null`。可用 `price.basis` 和 `price.value` 定义同一计价基准，以便汇总可比价值。缺失单价的账户另列。

早期混合文档中的 `mx@2.economy` 仅随文件保留，执行游戏机制时不会触发这段模型。需要导入时，在独立的经济模型节点中选取带有该字段的文件，原图继续保留。两个节点绝不复用同一个 ID。

## 一个可导入的独立模型

下面的 JSON 可直接在「模型源码」中应用。基线两天各发 10 枚金币并消费 6 枚，期末结余 8 枚，建筑升两级。高价组的单次成本为 12 枚，首日资金不足，次日仅升一级，期末同样剩 8 枚。比较方案时请同时检查资源与成长状态。

```json
{
  "schema": "economy@1",
  "id": "daily",
  "title": "每日金币循环",
  "revision": "1",
  "settings": {
    "ticks": 4,
    "ticksPerDay": 2,
    "daysPerPeriod": 2,
    "players": 1,
    "seed": 2026,
    "runs": 4,
    "track": "gold"
  },
  "modules": [
    { "id": "root", "name": "全局", "ports": [] },
    { "id": "quests", "name": "任务", "parent": "root", "ports": [] },
    { "id": "build", "name": "建设", "parent": "root", "ports": [] }
  ],
  "resources": [
    {
      "id": "gold",
      "name": "金币",
      "kind": "currency",
      "scope": "player",
      "initial": 0,
      "unit": "枚",
      "precision": 0,
      "evidence": "assumed"
    }
  ],
  "states": [
    { "id": "level", "name": "建筑等级", "kind": "counter", "scope": "player", "initial": 0 }
  ],
  "params": [
    { "key": "price", "name": "升级成本", "value": 6, "min": 1, "max": 20, "evidence": "assumed" }
  ],
  "rules": [
    {
      "id": "grant",
      "module": "quests",
      "name": "每日奖励",
      "at": 0,
      "every": 2,
      "oneOff": "day",
      "postings": [{ "resource": "gold", "amount": 10 }]
    },
    {
      "id": "buy",
      "module": "build",
      "name": "建设一次",
      "at": 1,
      "every": 2,
      "when": "gold >= price",
      "postings": [{ "resource": "gold", "amount": "-price" }],
      "effects": [{ "state": "level", "op": "add", "value": 1 }]
    }
  ],
  "scenarios": [{ "id": "costly", "name": "高价", "params": { "price": 12 } }],
  "drivers": [],
  "milestones": []
}
```

## 数据约定

| 对象                      | 用途                                                | 校验和统计口径                                                                                                                     |
| ------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `modules`                 | 一棵有且仅有一个根的树，可挂接外部入口 `references` | 关闭父模块会停用其子树。折叠与布局只影响视图。每笔分录只记到一个模块，父层汇总子树                                                 |
| `ports` 与 `overview`     | 手工注明接口，或整理本层核心依赖                    | 自动读取配方、条件与效果。资源、事件、属性、指标、策略、配置按类型与键同时匹配。读取余额的门槛不产生扣费                           |
| `resources`               | 货币、物品、体力、次数、材料                        | 保留内部 ID、外部编号、单位、精度、初值、容量、溢出规则和来源。精度 0 到 6 位，以最小单位整数记账                                  |
| `states`                  | 标记、属性、记录、计数                              | 通过 `set`、`add`、`max` 写入。用于战力、最高波次和解锁状态，单独展示                                                              |
| `rules`                   | 消耗、发放、转移、条件、时点和状态变化              | 当次输入按交易前状态取值。消耗为负，发放为正。余额不足或超出拒收上限时整笔拒绝。`clip` 只将实际入账数量计入发放                    |
| `params` 与 `scenarios`   | 实验假设、覆盖值、预算、固定复盘或玩家分组          | `baseline` 使用默认参数。`cohorts` 指定各策略人数，合计等于玩家数。各对照方案隔离库存和进度                                        |
| `drivers` 与 `milestones` | 需要跨局生命周期或竞争顺序的玩法                    | `defense` 处理战斗、重开、跨局领取和排名。`market` 处理玩家交易与税。`draft` 处理有限共享卡池和回收。`mx` 映射原机制图             |
| `evidence` 和 `source`    | 记录每条结论依据                                    | `configured` 为已知配置，`observed` 为观测样本，`assumed` 为试算。入口覆盖分 `rule` 独立规则、`group` 同类机制、`reference` 仅索引 |

ID 以英文字母开头，后续用字母、数字、下划线，最长 80 字符。名称可本地化。资源、状态、参数与保留变量需避免重名。完整字段参见 [model.ts](../src/shared/gameAssets/economy/model.ts)，约束参见 [plan.ts](../src/shared/gameAssets/economy/plan.ts)。

## 时间、交易和追溯

- 逻辑时钟 `tick` 从 0 开始，`day`、`period` 和玩家 `owner` 从 1 开始。`ticksPerDay` 与 `daysPerPeriod` 决定切日换期。在同一步按入队顺序处理任务。普通定时规则按模型数组顺序入队，再按玩家顺序处理。
- `world` 表示本次世界共享库存，`player` 表示玩家跨期保留的库存。`period`、`day` 随时钟重置，`run`、`battle` 随驱动开启新局或战斗重置。局内账户在真正开局时初始化。旧余额登记为过期，新额度单独入账。换期不清玩家的长期物品。规则默认按玩家执行，全服仅发一次的规则使用 `oneOff: "world"`。
- `at` 是首次可触发步，`every` 表示间隔，`until` 含边界。`on` 监听其他规则的 `emit`，与 `every` 互斥。`when` 为表达式，`chance` 是 0 到 1 的概率。`oneOff` 限定成功一次的作用域，余额不足不会占用领取资格。
- `delay` 的成本在请求时扣除，正向产物、效果和信号在交付成功后执行。目标账户或效果作用域已变则丢弃交付。超出实验期、过期和被容量拒绝的交付分别计入 `pending`、`expiredDeliveries` 和 `failedDeliveries`，不会自动退回已支付的成本。
- `recipient` 为 `next` 或 `previous` 时，数量填非负值，系统按玩家顺序配对借贷。至少两人，不能用于世界账户或延迟交付。玩家间的转入和转出分别记录。手续费另列消耗。
- 一次结算可以写入多条分录。仅修改状态的动作、无前置成本的延迟请求也会计入成功结算次数，只有实际记账时才生成收支分录。核对两类数量时可配合事件记录。
- 每一资源分别核对 **期末 = 期初 + 发放 − 消耗 + 转入 − 转出 − 过期 + 校正**。溢出损失没有入账，无需再扣。全局转入与转出应相等。模块行的期末表示该子树净变化，实际库存看全局账户。
- 首轮保留明细，批次使用 `seed + 7919 × i` 的独立种子。P10、P50、P90 用有序样本线性插值。不能将独立分位值当作同一名玩家的可回放交易。曲线最多取 251 个点，首点为期初。
- 小妖卫道的成就、普通战令和高级战令按每档**增量**发放，以玩家、期次、轨道和档位去重。重开不会重复发放。排名只在完整周期结束时结算，按第一个符合的名次档领取。固定复盘是验证跨局补差的实验。内置活动示例中的概率、付费、养成和奖表均应按实际版本校准。

## MCP

`machinations_studio` 的原有算子继续操作游戏机制。下表的 `economy_*` 操作使用单独的经济模型。可提供 `economyTemplate` 或 `economyPlan` 直接试算，也可用 `assetId` 和 `nodeId` 指向画布中的 `game.economyModel`。同一画布有多个经济模型时请指定 ID。传入游戏机制节点 ID 会拒绝操作，模型和模板互斥。

通过 `graph_edit` 创建独立节点时，使用 `node_add`，指定 `typeId` 为 `game.economyModel`，在 `params.gameEconomyModelJson` 传入完整模型对象或 JSON 字符串。要保留已有模型，请为新节点使用新 ID 或让引擎生成 ID。使用 `node_upsert` 时显式指定目标 ID。`economy_attach` 的 `apply` 缺省为 `false`，只有设为 `true` 才会写入。可在 `mxDocJson` 中提供机制图做离线映射试算，写入带有 `mx` 驱动的模型时必须已有上游机制连线。

| `op`                | 用途和关键参数                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `economy_templates` | 列出 `empty`、`factory`、`defense`、`market`、`draft` 模板。`native` 需要可映射的原图                                                                 |
| `economy_validate`  | 静态校验模型，查看 `ok` 和 `issues`                                                                                                                   |
| `economy_inspect`   | 通过 `moduleId` 查询完整模型、边界接口与该层连线                                                                                                      |
| `economy_attach`    | 预览模型。仅显式传 `apply: true` 才会更新或创建独立经济模型节点                                                                                       |
| `economy_run`       | 传 `scenarioId`、`seed`、`moduleId` 获取分布、子树收支、估值与追踪曲线                                                                                |
| `economy_compare`   | `scenarioIds` 指定对照组，默认包含基线及所有方案                                                                                                      |
| `economy_trace`     | 查询首轮。支持 `moduleId`、`resourceId`、`owner`、`period`、`runId`、`related`、`offset`、`limit`。`related` 包括同一交易的其他分录，每页最多 1000 行 |
| `economy_export`    | `economyFormat` 可为 `plan_json`、`summary_csv`、`journal_csv`。模型导出不触发模拟，流水沿用筛选参数                                                  |
| `economy_sweep`     | 在 2 到 30 个不同测试值中评估资源期末或指标。`closest` 表示均值最接近目标的已测试点                                                                   |

下例在工厂模板中寻找使期末货款接近 220 的单价。可直接将 JSON 作为工具参数提交。

```json
{
  "op": "economy_sweep",
  "economyTemplate": "factory",
  "scan": {
    "key": "unitPrice",
    "values": [10, 20, 30],
    "target": { "kind": "balance", "key": "cash", "goal": 220 }
  }
}
```

下例仅查询内置防守玩法的固定复盘。自定义模型若使用不同 ID，先通过 `economy_inspect` 查键名。

```json
{
  "op": "economy_trace",
  "economyTemplate": "defense",
  "scenarioId": "replay",
  "resourceId": "flowers",
  "limit": 20
}
```

## 边界与验证

- 模型最多 500 个模块、2,000 种动态资源、5,000 条普通规则。单次实验最多 5,000 名玩家、100,000 步、10,000 轮，三者乘积不超过 2,000,000。多组对照至多 32 组，总乘积不超过 4,000,000。MCP 交互另限制总计算规模为 500,000，玩家数乘账户数乘组数不超过 200,000。
- Studio 单次及批量最多保留首轮 20,000 条明细，方案对照每组最多 5,000 条，仅汇总模式不保留逐笔明细。图节点输出首轮上限 5,000 条。MCP 流水最多保留 100,000 条，分页只覆盖已保留内容。超限时检查 `truncated`。收支总数在截断后仍按全量统计。复算完整库存需使用未截断的流水。
- 任意新玩法可先验证时钟、触发、账户所有权和状态表达是否足够。需要自定义队列、空间关系、多人撮合或特殊胜负条件时，可按 [experiment.ts](../src/shared/gameAssets/economy/experiment.ts) 增加专用驱动，通过同一 [ledger.ts](../src/shared/gameAssets/economy/ledger.ts) 结算。策划总图、账本对平和测试通过均无法证明未知服务器配置的准确性。
- 运行 `npm test -- tests/economySystem.test.ts tests/economyIntegration.test.ts tests/machinationsV2.test.ts`、`npm run typecheck` 和 `npm run check:cjk`。界面复查应包括导入、同层连线编辑与撤销、跨层导航、入口与物品检索、方案对照、同笔交易和重开后的持久化。
