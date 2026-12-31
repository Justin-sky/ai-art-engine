# 用游戏仓库创建数值分析项目

在游戏仓库根目录放置 `game.adapter.json`，即可在分析工作台或命令行加载数值、构筑与经济模型。已有玩法可以只写配置，新游戏使用自定义公式时可再附上原生模型。清单只声明数据来源和映射关系，不需要改动引擎代码，也不会执行游戏脚本。

## 先验证两个可运行的示例

在本工程根目录运行下列命令。每次选择一个示例目录，避免把多个独立游戏当成一个仓库扫描。

```sh
npm run analyze:game -- --repo examples/game-adapters/cards
npm run analyze:game -- --repo examples/game-adapters/foundry --impact input.coal=6
```

在工作台中也可以直接选择上述目录或对应 ZIP 文件。打开仓库页的“导入映射记录”，依次检查来源、换算系数、映射结果和当前值。点选候选来源可预览变更，只有点击“应用映射”才会修改分析项目。导入记录保留首次扫描结果。

如需保存项目，给命令添加 `--out cards.analysis.json`。输出路径必须是新文件，且位于输入目录之外。命令行的 `--impact` 只预览影响，保存的仍是基线项目。不要把含私有数值、模型和文件路径的导出文件提交到公开仓库。

### 示例一 从两份同名字段中选出牌组生命值

[星港牌阵清单](../examples/game-adapters/cards/game.adapter.json) 使用已有的卡牌玩法模型。[原始数值](../examples/game-adapters/cards/config/cards.json) 同时包含牌组与遭遇的 `vital`，只按字段名检索会有两条候选。指定 `$/deck/vital` 后，牌组生命值为 104，遭遇生命值 130 仍可在仓库页查询。

```json
{
  "schema": "game-adapter@1",
  "title": "星港牌阵",
  "genres": ["card", "rogue"],
  "bindings": [
    { "target": "attr.power", "file": "config/cards.json", "field": "impulse", "scale": 0.01 },
    { "target": "attr.health", "file": "config/cards.json", "path": "$/deck/vital" },
    { "target": "attr.energy", "file": "config/cards.json", "field": "flux" },
    { "target": "attr.draw", "file": "config/cards.json", "field": "draw" }
  ]
}
```

| 绑定目标      | 读取值 | 映射后的基础值 |
| ------------- | -----: | -------------: |
| `attr.power`  |   1200 |             12 |
| `attr.health` |    104 |            104 |
| `attr.energy` |      4 |              4 |
| `attr.draw`   |      3 |              3 |

这些值是基础参数。构筑效果、公式和模拟阶段的修正会继续影响最终结果。

### 示例二 用自定义公式驱动经营模拟

[回炉工坊清单](../examples/game-adapters/foundry/game.adapter.json) 读取 [燃料与产量](../examples/game-adapters/foundry/rates.json)，并指定 [炉温与燃料模型](../examples/game-adapters/foundry/kiln.numerical.json)。模型自带摊销公式和限时订单过程，无需给引擎添加“工坊”分支。

```json
{
  "schema": "game-adapter@1",
  "title": "回炉工坊",
  "genres": ["management"],
  "bindings": [
    { "target": "input.coal", "file": "rates.json", "field": "fuel" },
    { "target": "input.batch", "file": "rates.json", "field": "yieldRate" },
    { "target": "input.market", "file": "rates.json", "field": "ask" }
  ],
  "models": {
    "numerical": "kiln.numerical.json",
    "levels": "route.levels.json",
    "draft": "orders.draft.json"
  },
  "worldBindings": { "cost": "netCost", "production": "batch", "price": "market" }
}
```

1. `fuel = 5`、`yieldRate = 8`、`ask = 13` 分别写入模型输入 `coal`、`batch` 和 `market`。
2. 模型计算 `netCost = coal + ceil(batch / 4) = 7`，每炉结余 `net = (market - netCost) * batch = 48`。
3. 模拟读取成本 7、产量 8、售价 13。用 `--impact input.coal=6` 预览时，成本变为 8，每炉结余变为 40。订单过程还包含随机损耗，模拟成功率需看多次运行结果。

## 清单字段

使用标准 JSON，推荐 UTF-8。文件上限为 256 KiB。目录只识别根目录清单。ZIP 也支持所有有效文件都位于同一层包装目录的形式，如 `release/game.adapter.json` 与 `release/data/player.json`。清单中的路径相对清单所在目录，统一使用 `/`。其他嵌套清单会被跳过，清单本身的比例值不会作为游戏数值提取。

| 字段               | 作用                                                                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema`           | 必填，固定为 `game-adapter@1`                                                                                                                         |
| `title`            | 可选项目名称，最多 128 个字符。手动输入的名称优先，其次为清单名称，最后为文件夹或 ZIP 名称                                                            |
| `genres`           | 有序、非空、无重复的品类 ID 数组，第一项为主品类。手动指定的品类优先                                                                                  |
| `bindings`         | 最多 512 条绑定，同一个目标只能声明一次                                                                                                               |
| `autoBind`         | 有清单时默认关闭。设为 `true` 才会对未声明且未绑定的目标补充字段推测。明确绑定失败后不会改用别的猜测值                                                |
| `models`           | 指定原生文档时必须给出 `numerical`，可选 `build`、`economy`、`levels` 和 `draft`。只加载点名的模型，文件采用 JSON、JSON5 或 JSONC，单个模型最多 4 MiB |
| `worldBindings`    | 从模拟输入名映射到模型中的数值输入 ID 或公式 ID，覆盖同名自动映射                                                                                     |
| `opponentBindings` | 与 `worldBindings` 同形，仅战斗与卡牌模拟支持。覆盖指定对手输入，保留其余可推断项                                                                     |

`bindings` 中的每一项使用以下约定。

| 字段                 | 匹配规则                                                                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `target`             | 必填。`attr.` 对应构筑基础属性，`input.` 对应可编辑数值输入，`param.` 对应经济参数。可从工作台的映射目标列表复制 ID。已由构筑驱动的数值输入应通过对应基础属性调整 |
| `file`               | 可选。精确匹配配置文件相对路径，区分大小写。省略时跨文件查找，容易产生歧义                                                                                        |
| `path`               | 精确匹配仓库清单内的定位符，建议直接复制。JSON 示例为 `$/units[0]/atk`，CSV 示例为 `[2,1]/atk`，XLSX 示例为 `sheet1.xml!A2/atk`                                   |
| `field` 和 `aliases` | 字段名与最多 32 个别名合并，命中任意一个即可。先做 Unicode NFKC 规范化，忽略大小写、空白、点、下划线和连字符。例如 `hero_force` 能匹配 `heroForce`                |
| `scale`              | 正数，范围 `1e-12` 到 `1e12`，默认 1。在百分单位换算后相乘。原文 `80%` 存为 0.8，写入百分比目标时先还原为 80，若比例为 0.5 则最终写入 40                          |

每项至少要有 `path`、`field`、`aliases` 三者之一。同时指定路径和字段时两者都必须满足。多个别名同时命中不同数值时保留冲突，不按列表顺序取第一条。手动改绑到规则以外的来源时，不会沿用该规则的换算系数。

### 模拟输入与原生模型

下表列出各类模拟可接受的输入名。右侧的绑定值为模型内裸 ID，例如 `netCost`，不加 `input.` 或 `formula.` 前缀。未知键、缺失变量、超出世界范围的数值都会中止导入。

| 模拟      | 可用输入名                                                |
| --------- | --------------------------------------------------------- |
| `battle`  | `damage`、`health`、`speed`、`range`、`armor`、`accuracy` |
| `cards`   | `damage`、`health`、`energy`、`draw`                      |
| `race`    | `speed`、`acceleration`、`handling`                       |
| `rhythm`  | `accuracy`、`reaction`、`window`                          |
| `economy` | `capital`、`price`、`production`、`cost`                  |
| `story`   | `trust`、`energy`、`skill`                                |

品类负责选择玩法起点，多个品类可以共用一种模拟。需要自定义计算时，优先把规则放进 `numerical@1` 的公式、表格和过程，构筑与羁绊使用 `build@1`，资源收支使用 `economy@1`。

关卡数据通过 `models.levels` 引用 `levels@1` 文档。需要独立的抽选配置时，`models.draft` 可引用 `draft@1` 文档，此时必须同时指定 `models.numerical` 和 `models.levels`。如果关卡文件已经内置 `draft`，请省略 `models.draft`，重复指定会被拒绝。以下为多个文件分开存放时的清单片段。

```json
{
  "models": {
    "numerical": "models/combat.numerical.json",
    "levels": "stages/campaign.levels.json",
    "draft": "loot/choices.draft.json"
  }
}
```

现有模型无法表达的物理、实时网络或专有结算规则仍需专门实现。清单无法把客户端未提供的数据补成实测结果。

## 无清单时如何推断

1. 手动指定 `--genre` 可直接选择玩法。未指定时先尝试[本地游戏别名](../src/shared/gameAssets/adapters/titles.json)、名称与玩法关键字，以及仓库中有数值的文件名和字段样本。
2. 仍无法识别时检查[字段组合](../src/shared/gameAssets/analysis/fieldSignals.json)。每个具体品类至少需要两组信号各命中一个，代码候选不计入字段组合。按表中顺序选择首个命中的品类，通用攻击和生命字段在最后。无法命中时保留 `general`，建议补充清单或手动指定。
3. 存在原生模型时优先选择唯一或能按标题唯一匹配的数值模型，并尝试按同路径同文件名前缀匹配构筑和经济文档。多套模型共存时，建议在清单中显式选择。
4. 使用生成模型时仅自动写入可唯一判定且通过校验的配置值。重复字段、取值越界或读取上限造成的不确定性均留待人工核对。

目前支持的具体品类 ID 为 `idle`、`turn`、`card`、`autochess`、`rogue`、`mmo`、`action`、`tower`、`strategy`、`management`、`moba`、`shooter`、`rts`、`survival`、`fighter`、`racing`、`rhythm`、`story`、`puzzle`、`sports`、`sandbox`。不在本地别名库中的游戏也可以通过项目清单接入。

## 证据与排错

映射来源分为 `native`（原生模型中的输入）、`manifest`（清单指定的来源）和 `inferred`（字段推测）。绑定成功的来源可追溯到文件与原始位置。代码中的静态字面量仅作为候选供人工检查。未绑定参数可能保留原生文档值或模板假设。仓库配置、模型假设、模拟预测和实战记录应分开验收。

| 结果        | 核对办法                                                                                                  |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| `bound`     | 核对来源、单位与当前值。手动修改参数后原始扫描结果仍会保留，当前链接可能已解除                            |
| `ambiguous` | 检查同名字段、别名和目标冲突，增加 `file` 或 `path` 限定范围。每行最多展示 8 个来源样本，匹配总数独立记录 |
| `missing`   | 检查相对路径、文件名大小写、工作表和字段名，确认字段实际包含可读取数值                                    |
| `candidate` | 仅发现代码候选。确认代码上下文后可手动映射，或改用可审计的数据配置文件                                    |
| `invalid`   | 检查超限、读取失败、比例和模型允许范围。多项更新先按最终组合校验，组合失败时逐项复核，保留独立有效的更新  |
| `unknown`   | 当前模型没有该目标。检查主品类、原生模型与可编辑参数 ID                                                   |

清单语法错误、未知属性、重复目标、脚本路径、绝对路径、目录穿越、敏感文件或无效原生文档会中止相应清单导入。扫描器不执行项目代码，也不会求值表格公式。无法读取的值应查看 `unresolved` 和文件状态。单个普通文件最多 16 MiB，扫描总计最多 256 MiB、50,000 个文件、200,000 个数值和 16,000,000 个位置及字段字符。大型仓库可优先选择数值配置子目录，并将清单放在该目录根部。

命令行报告中先查 `inventory.partial`、`mapping.issueCount` 和 `mapping.total`。摘要最多列出 100 条问题和 200 条映射。完整项目中的 `inventory.mapping` 保留扫描记录，`links` 指向当前来源。验收时还应核对 `modelFiles`、关键输入与公式基准、模拟结果及真实对照数据。没有战报或服务端记录时，只能确认本地配置和模型行为。
