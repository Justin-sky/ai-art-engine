# Changelog

本项目遵循 [Semantic Versioning](https://semver.org/)。版本号以 [`package.json`](./package.json) 为准；发版时打 `vX.Y.Z` tag，由 GitHub Actions 构建并上传安装包。预发布（如 `4.0.0-alpha.0`）会标为 GitHub prerelease，**不会**作为 `latest` 推给 3.x 稳定版自动更新。

## [10.0.2] — 2026-12-29

10.0 系列包含多 Agent 工作流收藏、独立 Git 工作树和 Bot 远程会话。下方列出了完整功能和使用示例。

- 修复 macOS 发布测试误报。测试现在检查隐藏内容和标签，避免将系统临时目录 `/private/var` 识别为隐藏内容。

## [10.0.1] — 2026-12-29

- 修复文件刚检出就被同长度内容覆盖时，Git 工作树预览和合并可能漏掉这次修改的问题。临时索引现在沿用原索引的时间基准。回归测试同时检查预览列表和合并后的文件内容。

## [10.0.0] — 2026-12-29

在一个项目里安排好「Pi 检查工程 → Codex 补测试 → Pi 运行测试并验收」，就能把这套多 Agent 工作流收藏起来，带到下一个项目。也可以为同一 Git 工程开两个会话，一个修复问题，另一个开发新功能，分别验收后再合并。

- **跨项目复用工作流**。点击聊天卡片或流程图上的星标，在新项目的 Craft 对话里打开「工作流收藏 → 应用模板」。新草稿保留任务、Agent、模型、权限、蜂群并发和验收设置，运行记录与审批决定留在原会话。核对任务中的路径后再点「开始执行」。取消收藏后仍可在「全部模板」中找到原流程。详见[工作流收藏指南](./docs/AGENT_CLIENTS.md#跨项目收藏工作流)。
- **并行开发与合并**。本机 Git 工程首次执行可写任务时，会为当前会话自动创建[独立工作树](./docs/PI_AGENT.md#会话工作树)。同一流程的节点共享该目录。完成后在聊天顶部检查变更，点击「合并到原项目」写回文件。遇到冲突会暂停整批合并。非 Git 目录仍直接使用原文件。
- **用 Bot 跟进任务**。在「设置 → Bot 接入」绑定飞书、企业微信、QQ、Telegram 或 Discord。可单独开启任务提醒，也可通过私聊选择桌面会话、发送任务、查结果或停止运行。写入审批仍在桌面处理。[自托管服务](./docs/BOTS.md#自托管-agent-server)可按账号配置通知和手机控制台链接。
- **对话与布局**。回复完成后，空输入框可显示下一步建议。按 Tab 填入，按 Esc 忽略，也可在设置中关闭。重启后会记住你选择的纯聊天或工作区分栏布局。
- **新增 MartLLM**。在「设置 → 模型」中可接入文本、图片和视频模型。感谢 [@al-global-tech](https://github.com/al-global-tech) 提交 [#15](https://github.com/Justin-sky/ai-art-engine/pull/15)。

## [9.3.0] — 2026-12-28

现在可以在对话中创建多 Agent 工作流，右侧面板会实时显示每一步的进度和交付结果。

- 为每个节点选择 Agent、模型、任务、权限和蜂群并发数。多个节点可以使用同一个 Agent。把常用流程保存为本机模板，或把当前任务和选中的上下文交给另一位 Agent。
- 在「本机 Agent」查看客户端、模型和登录状态，拉起官方登录流程。服务商提供额度时，面板会显示可用额度和重置倒计时。详见[客户端指南](./docs/AGENT_CLIENTS.md)。
- 节点可在完成后等待验收。查看子任务、操作记录和文件差异后，选择通过或退回重做。所有节点共用项目目录，重做会保留已写入磁盘的文件。
- 重新打开应用时恢复上次的工程、会话和画布。普通对话不再触发画布操作特效。
- 更新游戏系统文档和数值编辑器。修复结果页签与模拟模式的中英文翻译，并统一网页版和桌面版的「卡片试玩」标签。
- 新增 Atlas Cloud 文本、图片和视频模型，以及 HaryAI 图片和视频模型。感谢 [@binyangzhu000-sudo](https://github.com/binyangzhu000-sudo) 提交 [#13](https://github.com/Justin-sky/ai-art-engine/pull/13)，感谢 [@sunsiyuan](https://github.com/sunsiyuan) 提交 [#14](https://github.com/Justin-sky/ai-art-engine/pull/14)。

## [9.2.0] — 2026-12-26

现在可以在 AI 对话里创建和试玩游戏，把操作录制或画面标注发给 Agent，再对比原版和候选版，决定是否采纳改动。

- 在本地 Studio 工程中切换到 Craft 模式，点击手柄图标，可创建 2D Canvas 或 3D Three.js 游戏。Agent 在独立的候选版中修改和复测，点击「采纳这版」后才写回工程。详见[游戏开发指南](./docs/GAME_WORKSPACE.md)。
- 打开已有的 Unity、Godot 4、Cocos Creator 3.x 或 Unreal 工程，可调用[本机安装的对应编辑器](./docs/GAME_NATIVE.md)执行该引擎支持的检查、测试或构建，并把错误日志交给 Agent 排查。
- 在 Pi 的 Craft 普通模式输入 `/swarm`，可让 Pi 按需分派任务。在协作面板查看各个 Agent 的进度和工具记录，也可以向子 Agent 追问。
- 无需打开工程即可开始对话。切换会话时分别保留草稿和引用。打开工程后，可在对话旁浏览、筛选和预览文件。选择本机 Claude Code 单 Agent 时，还可用文字描述绘制 SVG 并导出 PNG。
- 新增 loopling 视频服务。在「设置 → 模型」填入自己的 API Key 后，可按模型能力使用文生视频、首尾帧和参考素材。已生成的视频若下载失败，重新打开工程会尝试补取。感谢 [@samuelxiong630](https://github.com/samuelxiong630) 提交 [#12](https://github.com/Justin-sky/ai-art-engine/pull/12)。
- 修复通义万相 Wan 2.1 至 2.6 文生视频未按所选比例和分辨率提交尺寸的问题。感谢 [@samuelxiong630](https://github.com/samuelxiong630) 提交 [#11](https://github.com/Justin-sky/ai-art-engine/pull/11)。

## [9.1.1] — 2026-12-22

AI 对话现在会分阶段展示长任务进展，结束后显示用时、最终答复和文件变更。本版也修复了聊天文件预览和 Meshy 3D 生成。

- 连续的读取、搜索和命令操作默认折叠为一行，展开可查看详情。向上滚动查看之前的步骤时，新进展会保留当前阅读位置。
- 本地 Git 工程有文件改动时，摘要卡会列出文件和增删行数。点击「查看变更」可在右侧核对差异。统计以当前工作区和 Git HEAD 的差异为准，可能包含任务开始前的改动。
- 点击聊天中省略了中间目录的文件路径时，预览会在当前工程内补全路径并保留行号。匹配到多个文件或目录名不符时，可从同名文件中选择。
- 修复 Meshy 文生 3D、单图及多图生成的请求参数和任务状态查询。生成成功后可获取 GLB 下载地址，任务失败或取消后会停止轮询。感谢 [@ericli-meshy](https://github.com/ericli-meshy) 提交 [#10](https://github.com/Justin-sky/ai-art-engine/pull/10)。

## [9.1.0] — 2026-12-21

AI 对话新增多 Agent 协作和可恢复的 RSI 任务。新会话仍默认使用 Pi 单 Agent。

- 在 Craft 模式下点击输入框下方的 Agent 按钮，可为当前会话选择 Codex、Claude Code、Antigravity 或 OpenCode，也可指定主 Agent 并开启多 Agent 协作。外部客户端需自行安装和登录。
- 多 Agent + RSI 支持独立评审、最终复核和写入前确认。五项任务限制默认不限，设定预算后，达到上限的任务可追加预算并从检查点继续。
- 聊天三栏支持拖动调宽。点击回复中的文件和行号，可在右侧预览带语法高亮的代码并定位到对应行。
- 修复外部 Agent 将临时启动目录误报为工程目录的问题。发送任务时即绑定会话所属工程，切换会话不会改变目标目录。
- 新增可选的[自托管多用户服务](./docs/AGENT_SERVER.md)。部署后可通过桌面端或手机浏览器提交任务、查看进度和用量、审批文件修改。

## [9.0.9] — 2026-12-18

修复 Agent 聊天的模型上下文统计，并精简工具运行状态。

- 上下文用量按实际使用的模型计算。切换模型或使用备用模型时，不再沿用其他模型的上下文上限和统计。
- 聊天底部用一行显示正在运行的工具；展开运行日志可查看操作详情和耗时。
- 重新打开历史对话时，可查看已保存的运行记录和耗时。

## [9.0.8] — 2026-12-18

修复 Agent 聊天与工作区 Markdown 预览中的列表排版问题。

- 紧凑列表、嵌套列表和任务列表中的粗体、行内代码、链接及换行现在会正确显示。行内代码里的 `@路径` 保留原文。
- 助手回复使用聊天栏的可用宽度，长文件路径在窄栏中自动换行。
- 工作区 `.md` 文件的预览和分栏视图保留多级列表缩进，便于区分父项和子项。

## [9.0.7] — 2026-12-18

本版为 Pi Agent 增加工具输出预览、推理强度选择和 Craft 持续模式，更新 Gemini 生图模型目录，并修复 Gemini 多轮工具调用和 Windows 终端执行问题。

- **查看 Agent 操作细节**。在主 Agent 和子 Agent 的工具卡片中查看文件路径、命令、输出和编辑差异，展开即可检查更多细节。
- **选择推理强度**。在模型选择器中调整当前模型支持的推理强度。应用会按提供商和模型分别记住选择。
- **开启 Craft 持续模式**。多轮任务可保存进度，支持暂停、继续和结束。返回原工程时，未暂停且可继续的任务会自动恢复。恢复时会校验工作区和权限。持续执行可能消耗更多额度。
- **拉取 Gemini 生图模型**。Google 和自定义 Gemini 端点现在会分页读取模型目录，区分图片输出和文本对话。新增 Nano Banana 3（支持 8K）和 Nano Banana 2.1 的参数配置。若端点不提供图片目录，Google 提供商会使用内置列表，自定义端点可手动添加模型。刷新时保留已选模型，鉴权和限流错误会直接显示。
- **接入自定义 HTTP 生图服务**（[#5](https://github.com/Justin-sky/ai-art-engine/pull/5)）。可在设置中配置提交请求、结果查询、字段映射和模型目录。兼容只接受流式请求的对话端点。
- **修复音视频工具兼容性**（[#6](https://github.com/Justin-sky/ai-art-engine/pull/6)）。按 FFmpeg 版本选择滤镜脚本参数。Windows 安装 Whisper 时自动查找可用的官方压缩包，在解压前校验 SHA-256。
- **用 ComfyUI 生成音乐**（[#7](https://github.com/Justin-sky/ai-art-engine/pull/7)）。在音乐页签选择工作流，填写风格描述和歌词，也可生成纯音乐。
- **预演分镜**（[#8](https://github.com/Justin-sky/ai-art-engine/pull/8)）。支持按 MiniMax H3 格式整理视频提示词，可选用 Blender 渲染白模预演，Blender 不可用时回退到 Three.js。
- **连接 Tela 算力节点**（[#9](https://github.com/Justin-sky/ai-art-engine/pull/9)）。可通过 MCP 提交 MiniMax H3 图片和视频任务，查看进度并下载结果。

- **修复 · Gemini OpenAI 兼容协议工具调用 `thought_signature` 保留与回放（`piGeminiThoughtSignature` + `piModelResolver` + `piSessionStore`）**：在单次响应内捕获 SSE 流中随 `tool_calls` 下发的 `extra_content.google.thought_signature` 并持久化到对应 `ToolCall`；后续轮次发出请求时按同模型工具步骤精准回放原始签名，并在历史会话跨轮缺失原签名且允许占位符的场景下按 Google 官方规范为首并行调用注入 `skip_thought_signature_validator`，彻底消除多轮工具调用签名校验失败。
- **修复 · Windows PowerShell 顶层 `&&` / `||` 命令链与有界输出缓冲（`piWindowsShell` + `piShellOutput` + `piWorkspaceTools` + `piHarnessService`）**：优先从 `PATH` 解析 `pwsh.exe` 并回退系统 `powershell.exe`；在 PowerShell 5.1 下通过官方 AST 解析安全改写顶层 `&&` / `||` 管道连接符（保留引号、注释、普通管道与中文报错可读性），并通过 stdin 传入脚本与显式设置 UTF-8 输入/输出编码；默认超时放宽至 10 分钟（匹配 Git 提交钩子与全量单测），同时引入有界首尾输出缓冲与 ANSI 清洗避免长日志内存膨胀与错误摘要乱码。

## [9.0.6] — 2026-11-26

9.0.6 OpenAI GPT-5/6 工具调用全链路兼容与 HTML 预览沙箱修复版：彻底解决 **Pi Agent 选择 OpenAI 最新模型（`gpt-6.1-terra`、`gpt-6.1-sol`、`gpt-6-astra`、`gpt-5.x` 等）时因 `/v1/chat/completions` 下 `reasoning_effort` 与 Function `tools` 互斥触发 `400` 报错** 的问题，接入 **`/v1/responses`（`openai-responses`）流式协议与四层故障自愈自动升级/回退机制**，并修复 **工作区 `.html` 资产预览因 `about:srcdoc` 触发渲染器严格 CSP 拦截内联脚本** 的问题。

- **修复 · OpenAI GPT-5.1+ / GPT-6 系列工具调用 `reasoning_effort` 守卫与 `/v1/responses` 自动自愈（`piModelResolver` + `piSelfHealing` + `piHarnessService` + `openai/modelCapabilities`）**：新增 `doesOpenAiModelSupportReasoningNone` 与 `inferOpenAiThinkingLevelMap`，在官方 OpenAI 及各类自定义中转网关下按当前对话模式（`hasTools: mode !== 'ask'`）自动归一化工具兼容模型（如 `gpt-6.1-sol → gpt-6.1-terra`、`gpt-6-astra → gpt-6-sol`，`Ask` 模式仍保留完整默认思维链推理）；在底层 `onPayload`（`enforceOpenAiToolsLimitPayload`）为携带 `tools` 的 `/v1/chat/completions` 请求强制注入 `reasoning_effort: 'none'`（自动排除 OpenRouter、`o3`、`gpt-4o` 与 `/v1/responses`）；若上游仍返回协议冲突，自愈循环自动切换至 `/v1/responses`（`openai-responses`）无缝续跑，遇旧版中转 `404/405` 时再自动回退至兼容模型。
- **修复 · 工作区 HTML 资产预览内联脚本 CSP 拦截（`WorkspaceFileEditor` + `studioGameplayProtocol`）**：移除 `WorkspaceFileEditor.vue` 中的 `:srcdoc` 内联挂载，统一通过 `window.studio.openGameplayDocument` 路由至独立 `studio-gameplay://` 沙箱协议（支持内联脚本、`wasm-unsafe-eval`、`studio-media:` 本地资产及 Three.js 本地依赖自动注入），保持主渲染进程严格零 `unsafe-inline` CSP 安全基线。

## [9.0.5] — 2026-11-24

9.0.5 智能体实时联网搜索增强版：为 **进程内 Pi Agent 运行时（`piWebSearchTools` + `piHarnessService` + `piGovernance` + `piPersona`）** 与 **本地 MCP 服务（`mcpServerService`）** 新增常驻原生 **`web_search`（实时联网搜索）** 与 **`web_fetch`（公网网页正文读取）** 工具，支持 **专业搜索 API（Tavily / Brave / SerpAPI）优先 + 免配置零密钥实时公网搜索兜底 + 动态 SPA 页面无头浏览器回退提取**。

- **新增 · 三级智能联网检索与 SSRF 安全网页深读引擎（`src/main/services/webSearchService`）**：优先调用用户在「设置 → 联网搜索」中启用的真实搜索服务商（Tavily / Brave / SerpAPI）；未配置任何搜索密钥时自动启用免 Key 实时公网检索通道（Bing RSS → DuckDuckGo HTML，无缝复用主进程系统代理隧道）开箱即用；`web_fetch` 内置严格的回环/内网私网段 SSRF 安全拦截，自动将网页清洗为结构化 Markdown，并在遇到动态客户端渲染页面（如公众号 / SPA 文档站）时自动回退本地无头浏览器提取。
- **新增 · 全模式（Craft / Plan / Ask）、领域子代理与外部 MCP 全面接入（`piWebSearchTools` + `piHarnessService` + `piGovernance` + `mcpServerService`）**：`web_search` 与 `web_fetch` 在 `Craft` 模式、全部领域子代理以及 `Plan` 模式（计划确认前只读阶段）下作为常驻工具默认激活；`Ask` 模式在严格保持零工具门禁的同时，对实时/联网资讯提问支持宿主自动预检索并注入网页来源；对话流卡片实时展示 `联网搜索「关键词」` / `读取网页 URL` 状态，且同步暴露至本地 MCP 服务供外部 Claude Code / Cursor 调用。

## [9.0.4] — 2026-11-18

9.0.4 游戏 UI 图层分离架构精简与 Seedream Pro 5.5 多渠道增强版：**UI 图层分离（`image.layerSplit`）** 全面收敛至 **Seedream Pro（5.0 / 5.5+）原生 `layer_decomposition` 引擎**，打通 **OpenRouter `provider.options.seed` 原生拆层透传与 `row.layer` / `b64_json` 尺寸嗅探**，新增 **「拆图模型 + 单图层修复重绘模型」双下拉分离**、**「最大层数（`maxLayers`）」下拉档位与跨渠道透传**、**工作台底部直连执行按钮**，并按 **火山方舟 / ByteDance Seed 官方规范重构默认逐件拆层提示词与 6 套场景预设**。

- **重构 · UI 图层分离全面统一为 Seedream Pro 原生 `layer_decomposition` 与双模型分工（`src/shared/graph/imageLayerSplit` + `LayerSplitInspector` + `LayerSplitEditorDialog`）**：下线效果不稳定的多模态 LLM + 本地抠图旧拆层分支及冗余 `ui.componentLib` / `ui.atlasCompose` 节点；支持 Seedream 5.0 Pro、Seedream 5.5+ 与火山方舟 `ep-*` 接入点（自动排除不支持拆层的 `lite` / `flash` 变体），保留「拆图模型（Seedream Pro）」与「重绘模型（单图层修复）」双独立下拉框，并在双击工作台底部工具栏直接集成节点执行/停止按钮。
- **修复 · OpenRouter `bytedance-seed/seedream-5-5` 原生图层分离参数透传与响应解析（`src/main/services/modelProviders/openrouter/adapter` + `volcengineArk/layerDecomposition` + `imageMimeSniff`）**：修复 OpenRouter `/api/v1/images` 将顶层 `layer_decomposition` 静默丢弃并退化为单张重绘的问题，改为按网关规范注入 `provider.options.seed.layer_decomposition` 与 `layer_decomposition_options.max_images`，兼容解析 `data[i].layer` 嵌套元数据并从 Base64 PNG/JPEG/WebP 头部直接嗅探画布宽高。
- **新增 · 「最大层数（`maxLayers`）」下拉框与 Seedream 官方风格逐件拆层提示词及预设（`volcengineArk/adapter` + `openrouter/adapter` + `imageLayerSplit`）**：新增 `自动 / 4 / 8 / 12 / 16 / 30 / 50 / 100` 最大层数选择并端到端透传 `layer_decomposition_options.max_images`（火山方舟 5.5 支持 `2~100`、5.0 Pro 与 OpenRouter 自动钳制 `2~16`）；重构默认拆层指令与 6 套快捷预设（`通用全元素 / 游戏 UI 精拆 / 战斗 HUD / 弹窗对话框 / 背包养成 / 抽卡商店`），严格遵循官方简短逐件指令规范（强调「每个元素作为独立可编辑图层输出，保持边缘干净无残留」），避免多个按钮/图标合并同层或漏拆角色立绘；同时为 `dev-launcher.mjs` 补充 6 GB 堆内存上限与 `clearScreen: false` 防止热重载报错被刷屏清掉。

## [9.0.3] — 2026-11-18

9.0.3 画布排版、小地图体验与多语言补丁版：优化 **画布小地图（`minimapGeometry`）双向自动居中与四周安全内边距**、升级 **大批量无连线孤立节点（如音效/图标矩阵）自动折行排成多列横屏网格（`layout`）**，并补齐 **模型设置页与任务弹窗全部动态多语言词条及回退链保护（`zh-CN` / `en-US` / `ModelsPanel`）**。

- **优化 · 画布小地图双向居中与安全内边距（`src/renderer/src/graph/minimapGeometry`）**：`computeMinimapTransform` 改为水平与垂直双向居中映射并默认保留 `8px` 四周安全内边距（`DEFAULT_MINIMAP_INSET = 8`），`resolveMinimapWorldBounds` 单节点兜底扩充保持中心对称，彻底解决窄高节点列在小地图中贴死最左边缘的问题。
- **优化 · 批量无连线独立节点多列网格折行与超长拓扑列拆分（`src/shared/graph/layout`）**：当画布存在 `>= 4` 个无连线孤立节点时，`autoLayoutNodes` 自动按约 `1.5:1` 横屏比例计算列数并按阅读顺序折行排成整齐多列矩阵（二次自动布局幂等不变形，混合工作流中自动排布于连通 DAG 下方）；单层连通节点超过 `8` 个时自动在层内拆分为并排子列。
- **修复 · 模型设置页与任务列表动态多语言键补齐（`src/renderer/src/i18n/*` + `ModelsPanel` + `GraphTaskListDialog`）**：补齐 `openrouterModalityHint` 全模态、`credentialsHint.elevenlabs`、`minimax`/`dashscope` 音乐页签说明、`spatialWorld` 说明与全部 24 项 `McpActivityTool` 任务标签，增加 `te(...)` 防御校验与精确 `fallbackLocale` 映射，消除 `[intlify]` 控制台告警。

## [9.0.2] — 2026-11-13

9.0.2 智能体持续自愈与网络/生图容灾升级版：针对 **内置 Pi Agent 运行时（`piPayloadGuard` + `piSelfHealing` + `piHarnessService`）** 新增 **8 MB 请求字节水位硬防线与历史大载荷落盘卸载**、**未收尾承诺意图检测与瞬态断连/载荷超限自动自愈续跑**；针对 **外部 MCP（`externalMcpClient` + `mcpServerService`）** 新增 **外部高版本系统 Node.js 运行时自动探测（修复 `rea` 等 Node 版本限制）**；并打通 **主进程系统代理隧道（`127.0.0.1:7890` / PAC / WinINET）、TLS 握手闪断重试与生图跨渠道自动容灾回退（`systemProxyTransport` + `modelProviders`）**。

- **新增 · Pi Agent 8 MB 字节硬防线、大载荷落盘与会话自愈续跑（`src/main/agent/piPayloadGuard` + `piSelfHealing` + `piHarnessService` + `ChatPanel`）**：工具结果与 `transformContext` / `onPayload` 三层字节预算守卫（安全红线 `5.5 MB`，彻底拦截上游网关 `400: The total text input size exceeds 8 MB`），超长工具输出自动无损落盘至 `<userData>/dsh-harness/pi-tool-offload/` 并保留头尾摘要与 `read_file` 按行回读指针；`finishTurn` 智能识别模型“承诺下一步检查/重试却未挂工具调用”的半途停顿、瞬态流断连与字节超限错误，自动裁剪瘦身并指数退避续跑，前端对话流同步展示 `🔄 正在自动恢复` 状态胶囊。
- **修复 · 外部 MCP 服务独立 Node.js 运行时自动解析与降级保护（`src/main/services/mcpServerService` + `externalMcpClient` + `mcpLazyToolsets`）**：当内置 Electron 的 `ELECTRON_RUN_AS_NODE` 版本不满足外部 MCP 服务（如 `rea` 要求 Node `22.23.4+` / `24.22.1+` / `26.12.1+`）时，自动扫描并切换至本机兼容的独立 `node`（nvm / fnm / Volta / 系统 PATH）拉起，并在不可用时平滑降级而不阻塞对话启动。
- **新增 · 主进程系统代理自动隧道、死代理直连回退与生图跨渠道容灾（`src/main/services/systemProxyTransport` + `modelProviders/http` + `modelProviders/facade`）**：主进程 `axios` 与 `globalThis.fetch` 自动感知环境变量、Chromium/Electron PAC（`session.resolveProxy`）与 Windows WinINET 注册表代理，支持 HTTP `CONNECT` / SOCKS5 隧道、本地死代理毫秒级直连回退及 TLS 握手前 `ECONNRESET` 换连接自动重试（修复直连 `api.openai.com` 等海外端点握手重置）；`generateImage` 在主渠道发生网络断连、超时、429 限流或 5xx 故障时自动按优先级容灾切换至其他可用图像服务商（或内置零 Key 兜底）。
- **说明（发版提示）**：9.0.2 涉及主进程网络传输层、MCP 客户端与内置 Pi Agent 运行时升级，升级后请**重启应用**。

## [9.0.1] — 2026-11-13

9.0.1 长上下文与多轮推理稳定性热修复版：修复内置 **Pi Agent 运行时（`piModelResolver` + `piSessionStore` + `piHarnessService`）** 在大上下文模型（如 OpenRouter 1M 窗口 `deepseek/deepseek-v4.1-flash`）连续多轮工具调用超过 128K Tokens 后，因窗口低估导致输出预算被钳制为 `1` Token 并静默退出的问题。

- **修复 · 模型真实上下文窗口读取与底层输出 Token 保底（`src/main/agent/piModelResolver`）**：新增 `resolveChatModelContextWindow` 与 `resolveChatModelMaxTokens`，优先读取模型目录缓存中的 `capabilities.context_length` / `max_completion_tokens`，并内置 1M / 400K / 256K / 200K / 128K 主流模型家族兜底映射（与前端用量圆环完全一致）；同时在 `onPayload` 请求拦截器中增加 `MIN_SAFE_OUTPUT_TOKENS = 4096` 保护，防止 `pi-ai` 估算偏高时将 `max_completion_tokens` 压至 `1`。
- **新增 · 结构化无损自动上下文压缩与 `stopReason="length"` 自动续写（`src/main/agent/piSessionStore` + `piHarnessService`）**：当会话历史超过模型窗口 `78%` 水位时，保留近期消息与全部 `toolCall <-> toolResult` 配对关系，自动将早期超大工具输出（如 `bash` / `graph_read` 数万字符返回值）原位折叠为摘要并同步刷新前缀时间戳；当回复在思维链或长报告阶段触发 `stopReason="length"` 且尚未发出工具调用时自动无缝续写（最多 3 轮），彻底杜绝无结果静默退出。

## [9.0.0] — 2026-11-13

9.0.0 里程碑大版本（Agent 架构换代）：**内置智能体运行时（`src/main/agent/*`）** 全面重构为基于 `@earendil-works/pi-agent-core` 与 `@earendil-works/pi-ai` 的 **主进程原生进程内 Pi Agent 运行时**，彻底移除旧版 `@deepseek-ai/dsh` 外部子进程、stdout marker 文本协议与跨进程 `.jsonl.zstd` 文件锁；全新落地 **`load_toolset` 按需懒加载 MCP 工具包引擎（永久根治 `<= 128` 工具路数上限）**、**原生双层 `Craft / Plan / Ask` 门禁与盘中实时沙箱切换**、**无锁原子 JSON 会话存储与跨厂商无感热切模型**，以及 **会话结束画布运行态自动收束与工程上次打开画布自动恢复**。

- **重构 · 进程内 Pi Agent 运行时全面取代 `dsh` 子进程架构（`src/main/agent/piHarnessService` + `piModelResolver` + `piWorkspaceTools` + `mcpServerService`）**：Agent 循环直接运行于 Electron 主进程，内置 102 项 Studio / Blender MCP 工具改为进程内零 HTTP 回环直调（`callInProcessMcpTool`），同时完整保留 `127.0.0.1:43110`（`/mcp` + `/mcp/blender`）与 `ai-art-engine-mcp` 供外部 Claude Code / Cursor / Codex 接入；支持 `openai-completions`、`anthropic-messages`、`google-generative-ai` 原生流式协议、6 路跨工程并发会话槽位与 `spawn_subagent` 领域子智能体（`storyboard-director`、`visual-asset-artist`、`blender-3d-director`、`timeline-audio-editor`、`general`），内置状态机级工具大参数未转义引号/裸换行自愈（`repairMalformedToolJsonString`）与 `<｜DSML｜function_calls>` 文本流回退解析。
- **新增 · `load_toolset` 按需懒加载 MCP 引擎，彻底根治 `<= 128` 工具路数上限（`src/main/agent/mcpLazyToolsets` + `piWorkspaceTools`）**：每轮会话默认仅挂载 24 项核心底座工具（12 项原生工具 + 12 项 `studio_core` 高频工具），将其余内部工具按业务域拆分为 6 大语义工具包（`project_assets`、`video_timeline_audio`、`director_3d_blender`、`game_production`、`tutorial_recording`、`skills_web_vision`）；多路外部 MCP 服务（`ext:<serverId>`）仅注入轻量目录摘要，调用 `load_toolset` 时经关键词相关性打分单次最多激活 32 项高分工具，配合首轮意图零轮次预热（`prewarmForPrompt`）、LRU 自动淘汰（`MAX_ACTIVE_TOOLS = 96 < 128`）与 `supportsMidConvoToolAdditions: false` 前缀缓存保护，彻底消除多路 MCP 下的 `400: Invalid 'tools': array too long`。
- **重构 · 原生双层 `Craft / Plan / Ask` 门禁、`ask_user` 确认卡与盘中实时沙箱治理（`src/main/agent/piGovernance` + `ChatPanel`）**：采用「暴露工具集裁剪（`agent.state.tools`）+ `beforeToolCall` 运行时拦截 + `mcpModeAccess`」双层硬门禁；进程内 `ask_user` 原生保留用户自定义输入（`fromCustom`）并在确认后自动解锁同会话 `Plan -> Craft` 执行；`🛡️ 受限模式`（`workspace-write`）与 `🔓 完全访问`（`danger-full-access`）支持空闲或运行盘中随时切换并经 `agent.steer(...)` 即时通知在跑 Agent，受限越界写与命令执行弹出单次有效失败闭合（Fail-Closed）审批卡（`允许一次 / 工程级总是允许 / 拒绝`），并硬性拦截直写 `.canvas.asset.json`、篡改 `$DSH_HOME/skills` 与有头浏览器拉起。
- **升级 · 无锁原子 JSON 会话存储、画布运行态收束与上次画布自动恢复（`piSessionStore` + `NodeGraphEditor` + `useProject`）**：会话持久化升级为 `<userData>/dsh-harness/pi-sessions/` 下的原子临时文件重命名 JSON，彻底根绝跨服务商热切模型时的写句柄锁冲突，原生支持轮次回滚分叉、全文检索与 `.zip` 会话包导出；修复对话轮次结束或中断后画布节点仍残留运行态以及重新打开工程时自动恢复上次活跃画布的体验细节。
- **说明（发版提示）**：9.0.0 为内置 Agent 运行时架构升级大版本，升级后请**重启应用**；原有工程资产、`SKILL.md` 技能目录与工作区记忆完全兼容。

## [8.9.5] — 2026-11-12

8.9.5 在线试玩与 Agent 稳定性升级版：**官网（`website/playground` + `src/playground`）** 全新上线免安装 **Machinations v2 游戏机制与经济在线试玩沙盘**；**AI 对话与执行内核（`aiartHeadlessRunner` + `deepseekHarnessService`）** 彻底修复 **同会话跨服务商切换模型写锁冲突** 与 **多路 MCP 超 128 项工具上限报错**；并打通 **浏览 `.md` 文档或无工程状态下自动新建画布聚焦渲染** 与 **超长工具 JSON 语法自愈**。

- **新增 · 官网免安装游戏机制与经济试玩沙盘（`website/playground.html` + `src/playground` + `vite.playground.config.ts`）**：提取完整纯前端 Machinations v2 仿真引擎上线网页端即点即玩，内置经典数值模板、59 款验证机制积木、极简创造/专业蓝图无损互转、120fps 折线拖拽逆向反推公式（Goal-Seek）、蒙特卡洛置信带、零代码可玩卡牌 HUD 与 Unity C# / Godot GDScript / JSON 导出；在触发 AI 自然语言建图、跨工作台多模态连线与 102 工具 MCP 接入时，支持一键导出当前 JSON 无缝衔接到桌面全量版。
- **修复 · AI 对话同会话切换模型写锁冲突与超 128 项工具上限报错（`aiartHeadlessRunner` + `deepseekHarnessService`）**：单轮对话收束后自动释放会话跨进程内核写锁，同会话跨服务商切换模型强制亲和原并发槽位并支持原地热切模型与写锁退避重试，彻底消除 `is already owned by an active write handle`；新增 `/chat/completions` 128 项工具上限智能优先级压缩与 `aiart_call_overflow_tool` 流式透明解包网关（兼容 64 上限自定义网关自适应重试），挂载多路外部 MCP 后切换 OpenAI / DeepSeek 等模型不再报 `400: Invalid 'tools': array too long`。
- **修复 · 浏览 `.md` 文档或无工程状态下创建画布节点无响应及超长工具 JSON 自愈（`mcpServerService` + `surfaceRegistry` + `mcpTaskRunner` + `buildActiveWorkspaceContext` + `aiartHeadlessRunner`）**：左侧打开工程 Markdown 文档预览或处于临时草稿工作区时，Agent 调用 `graph_edit`（如创建 `asset.gameSystem` 系统策划案节点）会自动新建/激活自由画布、自动切换左侧工作区标签聚焦到画布并支持 `task_run` 实时驱动渲染；同时新增超长工具参数未转义引号/裸换行确定性修复（`repairMalformedToolJson`）与 `max_tokens` 输出截断自动续跑恢复。
- **说明（发版提示）**：8.9.5 涉及主进程常驻 runner、本地 MCP 服务与渲染进程工作区联动升级，升级后请**重启应用**。

## [8.9.4] — 2026-11-11

8.9.4 功能与生态升级版：**AI 对话（`ChatPanel` + `deepseekHarnessService` + `mcpServerService`）** 全面支持 **多会话跨工程并行执行（最高 6 路并发槽位独立隔离）** 与 **会话列表实时行内状态指示灯**；**画布祈福仙子与动态天气（`ChatWishShrine` + `wishShrineBridge`）** 升级 **多仙子伴飞护法与错峰谢幕庆典编排**；并新增零依赖标准桥接包 **`ai-art-engine-mcp`** 及官方 MCP Registry / Glama 认证清单。

- **新增 · AI 对话多会话跨工程并行执行与实时状态指示灯（`deepseekHarnessService` + `mcpServerService` + `harnessActiveRunAccess` + `ChatPanel` + `useChatHistory`）**：支持最多 6 路会话同时在不同或同一工程内并行执行，基于 `x-aiart-worker-slot` 实现各并发槽位的 `Agent / Plan / Ask` 模式、Plan 确认放行状态、工程根目录与 MCP 活动流完全隔离、互不串扰；左侧工程会话树与历史列表新增运行中脉冲灯、等待审批琥珀灯与未读完成绿点实时指示。
- **升级 · 多会话祈福仙子伴飞护法与错峰完工庆典编排（`ChatWishShrine` + `wishShrineBridge` + `NodeGraphEditor`）**：多会话并行时主仙子领衔当前聚焦会话、伴飞仙子同步展示后台并发任务；切往空白新会话时自动由后台活跃会话无缝接棒领衔，单个会话率先完成时触发阶段庆典接力而不中断其余在跑会话与动态天气，直至全部任务圆满收工谢幕。
- **新增 · 零依赖 `ai-art-engine-mcp` 桥接包与官方 MCP 目录清单（`packages/ai-art-engine-mcp` + `server.json` + `glama.json`）**：提供免手抄 Token、自动发现本机 `mcp.json` 的零依赖 `stdio` 桥接 CLI（支持 `npx -y ai-art-engine-mcp` 一行命令接入 93 项主工作台工具及 `--blender` 9 项实时 3D 建模工具），配套 Official MCP Registry 与 Glama 规范清单及 REA APK 静态分析还原策划案实战教程。
- **说明（发版提示）**：8.9.4 涉及主进程多槽位 runner 调度、MCP 鉴权隔离与渲染进程对话面板升级，升级后请**重启应用**。

## [8.9.3] — 2026-11-11

8.9.3 体验与安全控制升级版：**AI 对话（`ChatPanel` + `deepseekHarnessService`）** 新增 **「受限模式 / 完全访问」用户自主沙箱模式切换器**、**受限模式受阻自动检测提示卡** 与 **工程级「总是允许」一键放行机制**，支持外部桌面工具（如 IDA Pro、外部引擎 CLI）与跨目录操作按工程粒度灵活授权并实时双向联动切换。

- **新增 · AI 对话「受限模式 / 完全访问」实时切换器（`ChatPanel` + `aiartHeadlessRunner` + `deepseekHarnessService`）**：输入框下方工具栏新增 `🛡️ 受限模式` / `🔓 完全访问`（`workspace-write` / `danger-full-access`）一键切换按钮，支持对话空闲或运行盘中随时切换，实时同步主代理与活跃子代理会话的 `permissionPresets` 沙箱策略，并在盘中切换时自动向运行中的 Agent 注入即时系统通知。
- **新增 · 工程级「总是允许」授权与底部模式按钮双向联动（`ChatPanel` + `dshApproval`）**：沙箱审批卡、受限受阻提示卡与授权类提问卡统一支持 **「允许一次 / 总是允许 / 拒绝」**；选择「总是允许」后按当前工程独立持久化记忆，此后该工程内所有授权请求均自动放行，同时底部工具栏 `🛡️ 受限模式` 按钮立即同步切换为 `🔓 完全访问`（各工程互不影响，也可随时切回受限模式）。
- **新增 · 受限模式受阻智能检测与审批通道稳定性修复（`aiartHeadlessRunner` + `aiartApprovalAnswerer` + `dshApproval`）**：自动识别沙箱拒绝（`[sandbox: file access denied ...]`、子代理自动拒批、`EPERM` / `UnauthorizedAccessException`）以及受限令牌下外部桌面程序异常退出（如 IDA 退出码 `255` / 提权通道不可用诊断）并弹出交互切换卡；修复思考流（`inReasoning`）未闭合期间到达的 `===BEGIN_APPROVAL===` 标记被吞入思考文本的问题，并支持 `dsh-sandbox` 多语言对象 `displayReason` 提取与 IPC 直通双通道上报。
- **说明（发版提示）**：8.9.3 涉及主进程常驻 runner 与渲染进程对话面板升级，升级后请**重启应用**。

## [8.9.2] — 2026-11-11

8.9.2 功能与体验升级版：**本地 MCP 服务（`mcpServerService`）** 全面开放 **102 项全栈生产工具**（涵盖 Machinations 官方积木库装配、沙盘曲线反推求解器、本地离线视觉/OCR、会话定时调度与 Git 工具链）；**AI 对话与多工程工作区** 升级 **工程树右键菜单、双击行内重命名、Tab 栏最右侧专属全屏按钮与 24 小时制全时段定时自动化**；**游戏机制沙盘（`game.economy`）** 新增 **满容量池余量门控与死区门锁自动检测及自愈引擎**；并全面重构升级 **中英双语 README、官方站点与 `llms.txt` 结构化文档体系**。

- **新增 · 本地 MCP 服务全能力开放至 102 项工具（`mcpServerService` + `mcpModeAccess` + `mcpToolOperationSummary`）**：完整暴露 Machinations 59 款官方标准积木检索与装配、沙盘曲线拖拽反推（Goal-Seek）与蒙特卡洛/灵敏度求解器、本地 ONNX 视觉与离线 OCR 推理、AI 会话 24h 定时任务调度及工程 Git 状态/提交工具，并补齐 `Agent / Plan / Ask` 三档权限分流与操作摘要。
- **新增 · AI 对话工程树上下文菜单、行内重命名、专属全屏与 24h 定时调度（`ChatPanel` + `EditorDockRightActions` + `useWorkspaceFullscreen` + `useChatHistory`）**：`Projects` 树修复放大镜一键分析点击响应，新增右键菜单（在系统文件夹打开、复制工程名与完整路径、重命名、筛选会话、展开/折叠、移除记录）与双击工程名行内改名持久化；全屏按钮移至 `AI 对话` Dockview 标签栏最右侧，点击仅对 AI 对话面板独立全屏；定时自动化支持 24 小时制手动输入与 `00:00–23:59` 全时段下拉选择。
- **优化 · Machinations 满容量池余量门控与死区门锁自愈（`machinationsV2` + `gameNodes` + `mcpGraphEdit` + `GameNodeInspector`）**：自动识别并自愈受限容量池余量门控死锁（capped pool headroom gates）与区间死区门锁（deadzone gate locks），确保复杂经济循环稳定流转；精简移除 `game.economy` 节点检查器中的冗余预设下拉选择器。
- **升级 · 官方网站、中英双语 README 与 GEO/SEO 文档重构（`README` + `website/*` + `docs/*`）**：全新设计中英双语 README 与官方站点首页，新增 `llms.txt` / `llms-full.txt` 大模型索引、JSON-LD 软件元数据、祈愿巫女与零 Key 极速体验横幅及全量手册对齐。
- **说明（发版提示）**：8.9.2 涉及主进程 MCP 服务、共享仿真层与渲染进程多项能力升级，升级后请**重启应用**。

## [8.9.1] — 2026-11-10

8.9.1 优化版：**游戏机制沙盘（`game.economy` Machinations Studio）** 深度升级 **「贝塞尔斜率控制点（`◆`）+ 120fps 零卡顿折线拖拽反推配平引擎」**，支持像调整贝塞尔曲线一样直接弯曲折线斜率并自动合成 `k * pow(STEP, p)` 动态速率公式，同时修复 **门控关断资源连线与状态连线视觉混淆问题**。

- **新增 · 贝塞尔式斜率控制点（`◆`）与动态步进公式反推合成（`MxResultsPanel` + `autoSolveMxCurveTarget` + `mxStudioStore`）**：折线反推模式常驻显示「`🎯 终点靶心`」与「`◆ 斜率控制点`（含虚线切线导引）」及三档一键曲率预设（`📈 先慢后快` 指数加速 / `📏 线性匀速` / `📉 先快后慢` 对数收敛）；拖拽 `◆ 斜率控制点` 松手后自动根据幂律曲率指数合成并校准 `k * pow(STEP, p)` 动态步进公式。
- **优化 · 120fps 零卡顿折线拖拽与复杂公式/多跳转换器无损反推（`MxResultsPanel` + `machinationsV2`）**：移除拖拽 `pointermove` 期间的同步高频仿真，改为 `<0.01ms` 幂律/三点拉格朗日代数平滑曲线实时预览 + 锁定 Y 轴量程 + 预展开仿真文档与浅克隆优化，彻底消除拖拽卡顿与坐标脱节；支持任意折线直接按住上下拖动、`⚡ 松手即应用`、保留复杂表达式结构（`round(k * pow(...))` / `every N`）、多跳上游转换器消耗成本反推及满容量池自动扩容。
- **修复 · 门控关断资源连线与状态连线视觉区分（`MxCanvas` + `machinationsDiagramSvg` + `machinationsV2`）**：未满足条件暂未触发的资源连线改为实心点状线（`2 4`）+ `⏸` 待命徽章，与长虚线状态连接线（`7 5`）清晰区分；修复转换器（Converter）入向状态边仅含修饰符/触发器而无布尔激活器时被误判为关断的问题。

## [8.9.0] — 2026-11-10

8.9.0 功能版：**影视短剧全链路（`asset.screenplay` + `film.workbench`）** 深度重构升级 **「AI 漫剧 21 题材 Skill 引擎（P01~P21）+ 五阶段工业级制作与成片合成闭环」**；新增 **「图集拼装 UI（`ui.atlasCompose`）」确定性分层组装与 PSD 导出节点**；升级 **多工程工作区（Workspace）、AI 会话多工程侧栏（向左自适应扩展）与 `@deepseek-ai/dsh` 0.2.2-rc.1 运行时**。

- **重构 · AI 漫剧 21 题材 Skill 引擎与五阶段影视工作台全闭环（`manjuGenres` + `EditorDiveScreenplayView` + `EditorDiveFilmView` + `execute/film`）**：内置 P01~P21 共 21 类爆款漫剧/短剧题材基因库（黄金前 3 秒冷开场、高潮爽点、断章悬念钩子、推进公式、穿帮红线与专属视觉定调）；剧本生成节点选定题材后下游影视工作台自动继承并锁定；影视工作台升级为五阶段闭环（① 分镜拆解 A 段首帧静帧 + B 段 7 行分时段动态拍点 → ② 11 项工业连续性与出声对白占比 ≥67% 审计 → ③ 角色/场景/道具/STYLE01 设定图 + 角色专属 TTS 音色绑定 + 跨集全剧共享设定库免连线继承 → ④ 批量关键帧、视频与角色台词 TTS 自动配音 → ⑤ 分集发布包双规格封面提示词、爆款标题与单集完整 `.mp4` 成片一键合成）。
- **新增 · 图集拼装 UI 节点与确定性分层排版引擎（`ui.atlasCompose` + `uiAtlasCompose` + `EditorDiveLayerSplitView`）**：支持直接连入工程内的 UI 图集/切图或「UI 共享组件库」及界面需求说明，智能识别全屏背景、标题 Logo、弹窗底板、关闭按钮、交互按钮、协议复选栏与底部加载进度条，零幻觉 100% 保留原始像素分层组装为完整游戏 UI 界面，支持双击进入类 PS 分层工作台微调层级、九宫格与原生可编辑文字层并直接导出 PSD。
- **升级 · 多工程工作区（Workspace）、AI 会话侧栏向左扩展与 `dsh` 0.2.2-rc.1（`ChatPanel` + `sidePanelCollapse` + `WorkspaceFileEditor` + `deepseekHarnessService`）**：工程管理全面升级为工作区模式，AI 会话支持跨工程历史会话检索、定时自动化任务与工程源码文件直接内嵌编辑；展开 AI 会话左侧工程/历史栏时自动向左扩展 Dockview 面板宽度（由中心画布让出空间，不挤压右侧主对话区）；升级 `@deepseek-ai/dsh` 至 `0.2.2-rc.1` 并修复模型路由与 MCP `task_run` 并发去重。
- **说明（发版提示）**：8.9.0 涉及主进程、共享层与渲染进程多项能力升级，升级后请**重启应用**。

## [8.8.0] — 2026-11-08

8.8.0 功能版：**游戏机制沙盘（`game.economy` Machinations Studio）** 全面升级 **「极简创造 / 专业蓝图」双模无损折叠与展开引擎（4 积木极简宏属性 ↔ 9 节点完整拓扑）**、**零代码「一键卡片试玩台（Playable Card & HUD Prototype + AI 自动观战 + 操作序列录制重放）」**、**「折线图直接拖拽曲线反推配平（单锚点 & 双锚点塑形 Goal-Seek）」** 与 **「经济健康度体检一键自动修复（Quick-Fix）」**，并升级 **闭环破环自动排版引擎与折线图游标交点数值胶囊**。

- **新增 · 极简创造 / 专业蓝图双模式无损切换（`collapseMxProToSimple` + `expandMxSimpleMacrosToPro` + `MxInspector` + `MxCanvas`）**：新增「🧩 极简创造」与「📐 专业蓝图」一键互转；极简模式将全库 58 款标准积木与预设模板的外围源点（`Source`）、漏点（`Drain`）、延迟（`Delay`）及胜负判据（`End`）自动折叠为资源池与转化器的内聚宏属性（自然产出 `autoInflow`、每步消耗 `autoDrain`、冷却回合 `cooldownSteps`、胜负阈值 `winAtOrAbove` / `loseAtOrBelow`），专业蓝图模式一键无损展开还原完整拓扑。
- **新增 · 零代码一键卡片试玩台与 AI 观战/操作录制重放（`extractMxPlayableHudSnapshot` + `replayMxPlayableActionMacro` + `MxResultsPanel`）**：将画布机制实时转化为可交互的 RPG 状态槽（HUD）与可点击技能/合成卡牌台，支持回合内即时出牌结算（`playCardInstant`）、冷却回合锁、AI 最优手推荐、AI 自动观战打牌以及操作序列录制与调参后同种子一键回归重放对比。
- **新增 · 折线图直接拖拽曲线反推（Direct Curve Drag Goal-Seek）与诊断一键修复（`autoSolveMxCurveTarget` + `applyMxDiagnosticQuickFixInPlace`）**：支持在折线图上直接上下拖拽期望靶心（含双锚点前期斜率 + 后期上限联合反推），实时逆向求解上游参数、连线速率与极简宏属性并提供 TOP 候选配平方案一键应用；健康度体检支持对饥饿阻塞、爆仓/枯竭与孤立节点执行单条或全量一键自动修复。
- **优化 · 闭环反馈破环自动排版、当步净变化悬浮提示与折线图交点数值胶囊（`autoLayoutMxDocument` + `MxCanvas` + `MxResultsPanel`）**：自动排版引擎支持闭环强连通分量起点智能推选、祖先集反馈回边破环、独立公式寄存器底栏分行、单列高度折行与自动避障弧度 `bend`；画布节点右上角当步净变化徽章与左上角瓶颈徽章新增即时悬浮详情提示；折线图竖向游标线与各序列交点新增防重叠双侧交错数值胶囊，重置按钮同步清空已选运行与预测带回到第 0 步初始态。
- **说明（发版提示）**：8.8.0 涉及共享层与渲染进程多项能力升级，升级后请**重启应用**。

## [8.7.0] — 2026-11-07

8.7.0 功能版：**「视频拆解与重制」** 全面重构为 **双节点 `rea-video` 逆向取证与智能复刻引擎（`semantic.analyze` → `semantic.rebuild`）**，支持 **四轴视听取证、三联帧时序感知、多模态大模型（如 DeepSeek V4.1 Flash）角色实体抽取、DP 最优多镜合批、零 API 成本本地推拉运镜、首帧包装去字净化、口播对口型（Lip-Sync）与 ASS 动态花字烧录**；同时 **Machinations 数值沙盘** 升级 **`fx` 紧凑实时胶囊、起点染色流量标签、瞬态几何高帧率拖拽与明暗主题原生同步**。

- **重构 · 双节点 `rea-video` 视频拆解与复刻闭环（`semantic.analyze` + `semantic.rebuild` + `SemanticTimelineInspector`）**：移除旧版冗余的中间规划节点与词表/规则包配置，收敛为「视频拆解」→「视频重制」两步直连管线；支持高还原复刻（`fidelity`）、换品改编（`adapt`）、局部精修（`edit`）与零 API 成本本地渲染四种策略，检查器内嵌逆向拆解与复刻报告 Markdown 渲染视图及并排对比视频（`compare.mp4`）直出。
- **新增 · 四轴视听取证、三联帧 VLM 感知与多模态大模型角色/实体提取（`visualForensics` + `audioForensics` + `reaVlm` + `entityDetectVlm` + `modelProvider`）**：内置 GB 45438-2025 隐式 AIGC 容器溯源、镜头级推拉摇移/噪点/重复帧取证、冻结包装图层框（`frozenOverlayBoxes`）检测、三联帧时序拼接条（`strip`）以及基于 44.1kHz 分离干声降采样的基频 $F_0$ 与 BPM 精化；视觉理解全面打通 `DeepSeek V4.1 Flash`、Gemini、Qwen-VL、Doubao Seed 等多模态大语言模型路由与故障回退，自动聚合全片 `cast` 与镜头主体回填角色/场景/道具实体轨。
- **新增 · DP 最优多镜合批、首帧包装净化、构图锁定换品、对口型与 ASS 动态花字还原（`reaPlan` + `segmentRebuild` + `localRemakeRenderer` + `assSubtitles`）**：基于动态规划自动编排多镜连续生成单元（`G1..Gk`）与零成本本地 Ken Burns 运镜（`K1..Kk`），支持按模型最大时长切分、尾帧接力（`chainFromUnitKey`）、切点吸附对齐与单元指纹缓存；I2V 前自动擦除首帧烧录花字生成干净底板（`clean-plate`），`adapt` 模式双参考图锁定原镜机位构图，`avatar_tts` 单元支持 `image_url + audio_url` 口播对口型及 `reference_video` 动作参考，导出阶段通过 ASS 字幕脚本还原顶部标题、底部对白与中部微弹花字。
- **优化 · Machinations 数值沙盘 `fx` 实时公式胶囊、高帧率拖拽与明暗主题同步（`MxCanvas` + `MxFormulaModal` + `MachinationsStudio`）**：长公式连线自动折叠为紧凑 `fx` 实时胶囊并支持悬停预览与一键展开，新增源节点染色流量胶囊、沙漏间隔胶囊与加权轮询条件门分发；引入瞬态几何层（Transient Geometry Layer）与增量连线重算大幅提升节点/分组/折点拖拽帧率，并同步 Electron 原生明暗主题与弹窗/浮窗对比度。
- **说明（发版提示）**：8.7.0 涉及主进程、共享层与渲染进程多项能力升级，升级后请**重启应用**。

## [8.6.0] — 2026-11-06

8.6.0 功能版：**游戏经济数值沙盘（`game.economy` Machinations Studio）** 全面升级 **Machinations.io 100% 机制对齐引擎**、内置 **59 款官方标准积木模块库** 与 **可拖拽弹窗式公式编辑面板（变量来源透视 + 彩虹括号配对 + 实时调参）**，新增 **连线双端自由重连、选中节点下游条件变量联动高亮与公式引用虚线引导**；同时 **主画布与全部 Dive 子工作台** 新增 **一键沉浸全屏模式**。

- **新增 · Machinations.io 100% 机制对齐与矢量导出（`machinationsV2` + `machinationsDiagramSvg` + `machinationsV2Export`）**：完整支持 8 类状态连接修饰符（节点修正、标签修正、区间守卫、倍率、状态触发 `*` / `!`、反向激活、端态中止）、条件门与逐单位独立检定分发技能门、多色资源过滤器与池存取策略（FIFO / LIFO / 混洗 Shuffle）、自定义变量注册表（常量 / 动态公式 / 曲线 / 数组 / 对象）、多图层显隐锁定及高精度矢量 SVG 导出。
- **新增 · 内置 59 款官方标准积木库（`machinationsBuildingBlocks` + `MxDrawer`）**：按 7 大业务领域、6 大货架与 21 个细分类目收录 59 款经全量仿真验证的经典数值积木（抽卡软硬保底、护甲减伤战斗、自动挂机产线、RPG 职业经验成长、实时库存商店、赌徒破产概率课、公地悲剧系统课等），支持同画布多次拖入自动重映射 ID 与公式变量、零冲突自由拼装。
- **新增 · 弹窗式公式编辑面板与变量来源透视（`MxFormulaModal` + `MxFormulaEditor` + `MxInspector`）**：双击公式输入框或点击放大按钮即可弹出对标 Machinations 官方的可拖拽公式编辑面板，支持多行自动格式化缩进、彩虹括号配对高亮、运算符快捷栏与双栏「引用变量 / 内置函数」检索插入；行内编辑器实时拆解每个引用变量的来源类型与当前值，支持直接滑块调参或将未定义标识符一键创建为系统参数。
- **优化 · 连线双端重连、下游条件联动高亮与画布视觉引导（`MxCanvas` + `MachinationsStudio` + `mxStudioStore`）**：选中连线后可拖拽起点/终点圆柄自由重连至其他节点；选中任意节点时自动琥珀色高亮所有引用该节点的下游条件变量、状态边、公式胶囊与动态参数；新增节点名称标签一键显隐、公式跨节点引用虚线引导及触发态原地波纹闪烁反馈；AI 对话新建游戏机制时默认只创建单个聚焦核心闭环的 `game.economy` 节点（仅在明确要求时才创建全套多图层机制或游戏策划案节点），聚焦 `game.economy` 节点时默认直接修改当前节点。
- **新增 · 主工作区与 Dive 子工作台一键沉浸全屏（`WorkspaceFullscreenBtn` + `useWorkspaceFullscreen` + `StudioView`）**：主画布及全部 Dive 子工作台顶栏新增全屏切换按钮（支持 `Esc` 逐级退出），一键收起外围侧栏释放最大创作视口，并优化高频数值模拟循环性能。
- **说明（发版提示）**：8.6.0 涉及主进程、共享层与渲染进程多项能力升级，升级后请**重启应用**。

## [8.5.6] — 2026-11-05

8.5.6 补丁版：新增 **GPT Image 2.6 SVG 矢量图与 GIF 动图原生直出支持**、**2D 动画 GIF 动图一键拆解为关键帧时间轴**，大幅强化 **画布粒子流动与连线光效循环的异常自愈机制**，并升级 **UI 图层高精度多图层分割管线**。

- **新增 · GPT Image 2.6 SVG 矢量图生成与全链路适配（`openaiCompat` + `openrouter/adapter` + `imageGenerateParams` + `ImageGenerateParamsSelect`）**：在图片生成节点与参数下拉面板中恢复 `gpt-image-2.6` 系列模型的 `SVG` 矢量图格式选项；请求自动挂载 `svg: { model: 'gpt-6.1-sol' }` 官方向量生成载荷；并对带参考图的编辑端点（`/images/edits`）增加拦截与引导提示，防止非法请求被云端拒绝。
- **新增 · AI 对话快速直出 GIF 动图与 2D 动画 GIF 解包（`deepseekHarnessService` + `smartPatch` + `unpackAnim2dGif` + `gifDecode` + `EditorDiveAnim2dView`）**：支持在 AI 对话 Copilot 中通过语义直接生成 GIF 动图（自动映射 `outputFormat: 'gif'` 与对应分辨率尺寸），直出 `asset.image` 单节点；2D 动画节点下潜编辑视口新增 GIF 解包功能，可一键将已生成的动图拆解为独立关键帧并导入胶片序列时间轴。
- **优化 · 节点画布能量连线与粒子动画抗假死自愈（`edgeCanvas` + `NodeGraphEditor`）**：针对长时间执行或复杂工程下的动画帧循环，将 `edgeFlowTick` 重构为高韧性 `try...catch...finally` 保护结构，防止偶发异常中断 rAF 递归调度；补充 `setLineDash` 与几何半径的有限数值守卫以抵御 `NaN`；增加视口手势状态超时自愈与窗口聚焦/可见性恢复监听，避免动画意外休眠。
- **优化 · UI 多图层精准切片与图层净化管线（`uiPreciseSplit` + `LayerSplitEditorDialog`）**：完善组件库语义识别、透明度抠图精细化边缘、图层重叠互补与净化修复管线。

## [8.5.5] — 2026-10-25

8.5.5 补丁版：新增 **鬼畜调音与人声歌唱合成管线（TD-PSOLA 时域共振峰保持移调 + 旋律音符序列编排 + 空间电音特效 + `web_fetch_video` 名场面素材一键抓取）**，升级 **「视频拆解与重制」节点命名体系与实时视觉追踪 HUD 叠加层**，并完善 **时间线成片导出在 AI 对话流中的实时视频预览卡展示**。

- **新增 · 鬼畜调音、TD-PSOLA 人声歌唱合成与名场面抓取（`vocalSingingService` + `timelineExportService` + `webVideoFetchService` + `ScriptTimelineEditor`）**：支持片段级半音移调（`pitchSemitones`）、鬼畜变声特效（`voiceEffect`）、TD-PSOLA 共振峰保持歌唱合成（`singingNotes` / 滑音 / 颤音）与鬼畜空间电音滤镜；新增 MCP 工具 `web_fetch_video` 一键检索并截取原片素材落入 `Cache/imports/`；`workflow_use_installed` 新增 `seed` / `merge` / `blueprint` 三种装载模式。
- **升级 · 视频拆解与重制节点命名及实时视觉追踪 HUD（`nodeCapabilities` + `ScriptTimelineEditor` + `SemanticTimelineInspector`）**：原语义时间线节点升级为影视剪辑行业标准命名（分组「视频拆解与重制」，三节点依次为「视频拆解」→「重制规划」→「视频重制」）；时间线预览视口新增实时视觉追踪（`visual-tracking-hud`）动态锚点与 HUD 叠加绘制，支持追踪框一键显隐与底部浮动栏自适应避让。
- **修复 · 时间线导出成片在 AI 对话流中的实时预览与中间缓存过滤（`mcpServerService` + `outputScan` + `ChatPanel` + `timelineExportService`）**：`timeline_export` 接入 `runGenActivity` 实时活动流并回传工程内相对路径，导出完成即在 AI 对话流生成视频预览卡；产物扫盘排除 `Cache/stickers`、`Cache/vocals`、`Cache/subtitles`、`Cache/widgets` 等内部合成临时缓存，避免中间贴纸/切片掩盖最终成片；修复 Windows 下超长 FFmpeg 滤镜图命令行溢出与 WebAudio `data:audio/wav` 波形解码受 CSP `connect-src` 拦截的问题。

## [8.5.4] — 2026-10-24

8.5.4 补丁版：新增 **中外传世名画一镜入画与角色开口说话全自动管线 v1.4.0（`ancient-scroll-revive`）**，支持 **央视《国家宝藏》国风卷轴与卢浮宫西洋古典双美学包装**、**首帧 1:1 写实还原 → 镜头拉近画中人物特写 + 口型同步原声对白生成**、**错峰旁白与多轨智能闪避（Audio Ducking）** 及 **FFmpeg 导出实时进度条**。

- **新增 · 中外传世名画一镜入画与角色说话全流程管线（`ancient-scroll-revive` v1.4.0 + `composeTimelineVideo` + `timelineExportService`）**：支持任意 $N$ 幕（默认 3 幕，可按用户指定扩展至 4~6+ 幕）古画与西洋名画复活编排——每幕依次执行 **原画水平移镜寻景与焦点锁定（`scrollPanZoomIn`）** → **快门闪光原地冲印 1:1 写实还原照片（`actN-real`）** → **以写实照片为首帧（`in-first-frame`）生成全景复苏并平滑拉近至画中人物近景特写（`actN-video`）** → **幕尾回落全景写实图并 1:1 融回原画滑向下一焦点（`smoothleft` / `smoothright`）**；配套国风宋锦朱印（`scroll-seal-frame`）与西洋巴洛克鎏金画框（`museum-gilded-frame`）双模动态取景贴纸。
- **优化 · 画内人物开口说话原声保护、错峰旁白智能闪避与转场无黑边对齐（`generateMedia` + `mcpGraphEdit` + `ScriptTimelineEditor`）**：视频生成节点在提示词或上游文本含人物说话/市井人声意图时自动开启 `generateAudio: true` 并剥离静音负面指令，由视频模型直出口型同步的人物交谈原声；时间线自动将解说旁白排布在每幕前段并开启多轨智能闪避，中后段 100% 释放画中人物对白原声；修复 `smoothleft` / `smoothright` 移镜转场与 `3:2` 写实图叠加层黑边问题，以及上游节点重跑刷新时视频轨末尾重复追加片段的问题。
- **新增 · 时间线导出 FFmpeg 实时进度条与许愿配方 3（`ScriptTimelineEditor` + `timelineExportService` + `README`）**：基于 FFmpeg `-progress pipe:1` 实时解析编码进度并在时间线工具栏展示百分比进度条；文档新增 **配方 3 · 清明上河图一镜入画（24 节点）** Workflow-in-PNG 配方卡与有声成片预览。

## [8.5.3] — 2026-10-23

8.5.3 补丁版：**2D 舞台（`stage.2d`）** 新增 **AI 识骨对齐（Alpha 轮廓形态学分析 + 本地 YOLOv8-Pose 融合 + 二次元/Q 版异常点过滤）与一键自动拆件挂点**，支持 MCP 直接传入动作预设名（如 `idle` / `walk` / `run`）自动装配骨骼、拆件并烘焙序列帧与精灵图集；**画布动态天气系统** 修复长时间运行后 `requestAnimationFrame` 循环因异常帧死锁导致的界面卡死问题。

- **新增 · 2D 舞台 AI 识骨对齐与二次元 Alpha 轮廓形态学融合（`stage2dHumanoid` + `composeStage2dAutoCut` + `Stage2dNodeToolDialog`）**：在「骨骼」页新增 **「🤖 AI 识骨对齐」** 与 **「⚡ AI 识骨并拆件」**；先对透明立绘执行 Alpha 轮廓形态学扫描（自动定位 2~8 头身颈部收窄点、头部质心、肩宽、外侧独立手臂连通段与下半身双腿/双脚分叉），再调用本地 `YOLOv8-Pose` 识别 COCO17 关键点，自动过滤飞出透明区或违背人体解剖学拓扑的二次元误检点，按置信度与轮廓先验融合并吸附回角色非透明像素内部，同时自动翻转正面立绘的解剖学左右与屏幕左右（`*L` / `*R`）配对。
- **新增 · `stage.2d` 节点支持动作预设名直传与无骨骼自动识骨拆件烘焙（`stage2dActionPresets` + `stageLocal` + `smartPatch`）**：`normalizeStage2dAction` 支持直接传入预设 ID、中英文名或自然语言别名（如 `"idle"`、`"walk"`、`"attack"`、`"待机呼吸"`）自动展开为完整关键帧时间轴；当 `stage.2d` 节点配置了动作与导出帧率（`stage2dAnimFps > 0`）但未手动装配骨骼时，运行节点自动触发 AI 识骨对齐与部件拆切挂点，烘焙逐帧透明 PNG 与精灵图集（Sprite Sheet）。
- **修复 · 画布动态天气渲染循环防卡死保护（`CanvasWeatherOverlay` + `canvasWeatherEngine` + `NodeGraphEditor`）**：为 `CanvasWeatherOverlay` 的 `requestAnimationFrame` 循环增加 `try / finally` 异常隔离、Canvas 2D `arc()` 半径正数钳制与光晕数量上限，并在任务完成后平滑淡出停止后台空转，彻底解决多轮 AI/MCP 任务执行后主线程卡死的问题。

## [8.5.2] — 2026-10-23

8.5.2 补丁版：**图片生成节点（`asset.image` / `ui.gen` / `frame.animGen`）** 升级为 **原生模型透明背景直出**（默认开启透明背景：支持透明通道的模型直接生成原生 RGBA 透明图，不支持的模型按常规生成不透明图，生图后不再做二次去背景/YOLO 抠图处理）；**独立抠图工具** 升级 **引导滤波边缘细化、发丝间隙剥离与去半透明背景光晕**；**AI 会话面板** 在左侧未打开画布时执行任务改为 **自动新建并打开全新自由画布**。

- **优化 · 图片生成节点原生透明通道直出与去后处理（`generateMedia` + `facade` + `openaiCompat` + `openrouter`）**：透明背景（`generateTransparentBg`）保持默认开启；当所选模型支持原生透明通道（如 `gpt-image-1` / `gpt-image-2` / `chatgpt-image` / `recraft` 等）时，自动注入原生透明通道提示词并向 API 传递 `background: "transparent"` 直接生成干净透明 PNG；当所选模型不支持透明通道时，不做特殊背景提示词注入、直接生成常规不透明图像；全面移除生图节点出图后的自动纯色泛洪键控与 YOLO 二次抠图后处理，彻底避免原生透明图或人物边缘出现半透明白雾光晕。
- **优化 · 独立去背景与 YOLO 实例抠图边缘净色精修（`iconPackKeying` + `yoloCutout`）**：针对独立抠图工具（`image.process` / `image.align`），升级自适应外围阴影泛洪、局部引导滤波（Guided Filter）边缘对齐、发丝间隙背景剥离、内部封闭背景孔洞穿透以及前景色解混（Unpremultiply + 邻域前景净色替换），消除人物发丝与轮廓边缘的半透明残底。
- **优化 · 左侧未打开画布时 AI 任务自动新建自由画布（`surfaceRegistry` + `buildActiveWorkspaceContext` + `mcpTaskRunner`）**：当左侧工作区未打开任何画布时，在 AI 会话中输入生成或节点编排任务不再回退打开历史旧画布，而是自动创建并打开一个全新的自由画布执行任务。

## [8.5.1] — 2026-10-23

8.5.1 补丁版：**AI 会话面板（`ChatPanel`）** 新增 **MCP 全操作实时对话流内嵌展示**（新建节点、删除节点、连线、更新节点、3D 导演台操作、时间线编辑、资产操作与节点执行均按实际时序在对话流中直接呈现）；**3D 分镜白模预演（`director.stage`）** 全面升级 **纵深场面调度、带时间戳的多阶段角色走位轨迹与过肩（OTS）/ 主观（POV）/ 侧面镜头视口精准构图**。

- **新增 · AI 对话流实时内嵌展示全部 MCP 操作（`mcpToolOperationSummary` + `ChatPanel`）**：当 AI 调用 `graph_edit`、`director_stage_edit`、`timeline_edit`、`task_run`、`asset_create`、`asset_delete`、`asset_rename`、`asset_move`、`folder_create` 等 MCP 工具时，自动提取带节点/资产标题的可读操作明细（如 `+ 新建节点 n1「1. 剧本」（text.plain）`、`→ 连线 n1「1. 剧本」 → n2「2. 分镜拆解」`、`− 删除节点 n3「旧草稿」（含连线）`、`✎ 更新节点`、`▶ 运行节点`），按调用时序直接在对话流中内嵌渲染操作卡片并默认展开任务清单。
- **优化 · 3D 分镜白模预演纵深走位与过肩（OTS）/ 主观（POV）/ 侧面镜头构图**：升级 `directorWhiteModelBuilder` 与 `directorStoryboardPreviz`，支持从分镜描述解析带起止秒数的多段角色位移关键帧轨迹、基于房间纵深（$Z \in [-2.2, 2.2]$）进行立体场面调度，并精准识别过肩镜头（OTS，前景虚化肩背框景 + 后景主体对焦）、主观视角（POV）与正侧面（Profile）机位构图。

## [8.5.0] — 2026-10-23

8.5.0 功能版：**3D 导演台（`director.stage`）** 内置角色全面升级 **24 款程序化骨骼动画片段** 与 **38 款生活化全身/手势/视线姿态预设**，支持 **3D 分镜白模预演按镜渲染运镜视频并作为 `@2` 参考视频传入短剧视频生成**、**后台无头（Offscreen）3D 白模预演自动渲染**、**分镜拆解 Dive 窗口实时流式同步** 及 **MCP 实时切换/多段序列编排**；**自由画布** 新增 **清新二次元元素动态天气系统（10 种自然天象随机流转 + Web Audio 自然音效与空灵 BGM + 节点实时物理摆动与元素辉光反馈）** 及 **7 款《原神》场景色温渐变背景**。

- **新增 · 3D 分镜白模预演运镜视频渲染（UI + Offscreen）与短剧视频生成 `@2` 多模态参考锁定**：3D 导演台「拍图回写」与画布后台无头 Three.js 渲染器（`renderOffscreenDirectorPreviz`）均支持按分镜时间轴实时插值相机关键帧、角色位移与骨骼动画，自动录制每镜 `.webm` 白模运镜视频（`previzVideo`）及首帧构图快照（`previzKeyframe`）；短剧工作台（`process.filmRender`）在生成分镜视频时自动将写实关键帧作为 `@1`（`image_url`）、3D 白模运镜视频作为 `@2`（`video_url`）双模态传入，并注入 3D 空间运镜轨迹参数描述与不支持视频参考模型时的自动降级保护。
- **修复 · 分镜拆解 Dive 窗口实时更新与 MCP `task_run` 后台画布无缝执行**：`graphTasks` 运行时节点状态变更实时同步至已挂载的画布编辑器与打开的 Dive 详情窗口（无需等待任务结束即可实时看到已拆解的分镜与已渲染的镜头）；修复未在 UI 中打开目标画布时 MCP `task_run` 因未注册画布宿主报错的问题，并支持上游缓存复用时的自动回退重跑。
- **新增 · 3D 导演台 24 款生活化骨骼动画片段与 38 款全身姿态库**：内置角色（人形 / Q 版 / 四足）由 5 款基础动作扩充至 **24 款程序化骨骼动画**（`Idle` 待机、`Walk` 行走、`Run` 奔跑、`Sprint` 冲刺、`Jump` 跳跃、`Sit` 端坐、`SitFloor` 盘腿坐、`Crouch` 蹲下、`Kneel` 单膝跪、`LieDown` 平躺、`Wave` 挥手、`Bow` 鞠躬、`Clap` 鼓掌、`Cheer` 欢呼、`Dance` 跳舞、`Talk` 交谈、`Think` 思考、`PhoneLook` 看手机、`Stretch` 伸懒腰、`LookAround` 张望、`Drink` 举杯喝水、`PushUp` 俯卧撑、`Fall` 跌倒、`Action` 格斗）与 **38 款姿态预设**（含 `Hips.position` 骨盆高度自适应偏移）；支持上半身动作片段在坐姿腿部之上自然叠加而不发生二次下沉。
- **新增 · 3D 分镜白模预演与 MCP 自动动作切换及时间轴序列编排**：点击「3D 导演台白模预演」时自动解析每镜分镜文案并挂载对应骨骼动作片段（`crossFadeSec: 0.25s` 平滑过渡）；MCP `director_stage_edit` 支持通过中英文自然语言别名直接设置 `posePreset`、`clip` / `animationClip` 或 `skeletonClips` 多段动作序列。
- **新增 · 画布动态元素天气系统、节点物理反馈与 7 款原神场景色调**：AI 对话或工作流执行期间随机演绎微风花语、清露细雨、鸣雷樱落、苍风涡流、冰华飞雪、凝冰棱晶、流金沙暴、祈愿星雨、地脉极光、仙谷云雾 10 种天象并配备 Web Audio 实时合成自然音效、五声竖琴/钢片琴氛围 BGM 与节点风摆/雷击后坐/水润霜晶物理反馈，任务完成后雨过天晴；同时提供经典暗色（默认）与 7 款原神日夜场景柔和色温渐变（枫丹·苍蓝水瀑、空灵·星穹暮粉、蒙德·晴空碧野、纳塔·暖岩晴岚、璃月·流金晚照、星夜·璀璨银河、暮夜·绯霞星幕）。

## [8.4.3] — 2026-10-23

8.4.3 补丁版：**成片时间线（`output.timeline`）** 全面升级剪映（CapCut）级 **6 栏创意剪辑引擎（素材 / 特效 / 转场 / 滤镜 / 调节 / 模板）**，配备 **60fps GPU/SVG 实时预览与 FFmpeg 成片双端同源渲染管线**，修复单片段特效与转场预览联动、时间轴刻度尺播放头指针及 MCP 全量控制。

- **新增 · 剪映级 6 栏创意剪辑引擎与双端同源特效/滤镜/转场/调节/模板库**：左侧面板升级为 **素材 / 特效（31 款，6 大分类） / 转场（39 款，5 大分类） / 滤镜（26 款电影级 LUT，5 大分类） / 调节（12 维专业色彩与质感精调） / 模板（12 款一键成片剪辑配方）** 六栏架构；全部 120+ 项创意资产均配备自定义高辨识度矢量 SVG 图标，预览端采用 60fps CSS + SVG GPU 滤镜链（`feColorMatrix` / `feConvolveMatrix` / RGB 通道分离 / 离散色调分离 / 像素马赛克）与舞台合成层实时渲染，导出端同步编译为 FFmpeg 滤镜链。
- **修复 · 单片段特效/滤镜作用域严格隔离与转场时长/效果实时预览**：修复单击轨道片段时未同步推进安全播放头导致前一片段特效误作用于当前片段画面的问题，并为片段拖拽增加 `5px` 防抖死区与 `reorderClipsOnTrack` 转场负向重叠保护，防止单击片段抹除已有转场；转场预览升级为按真实转场时长 60fps 扫掠演示，支持连续时长滑块（`0.1s ~ 2.5s`）实时联动与工具栏播放自动助跑；修复时间轴刻度尺上方播放头五边形指针帽与贯穿竖线被遮挡的问题。
- **新增 · MCP 时间线全量创意参数控制**：`timeline_edit` 新增 `batchUpdate`（按轨道或片段 ID 批量设置特效/滤镜/转场/12 维调节并自动重排涟漪重叠）与 `applyTemplate`（一键套用 12 款成片剪辑模板），`timeline_get` 完整返回全部创意参数目录。

## [8.4.2] — 2026-10-22

8.4.2 补丁版：将 **UI 精准拆层技能（`ui-layer-split` / `wf-ui-layer-split`）** 由主工程迁移重构至独立技能市场仓库（`ai-art-engine-skills`），补齐 `image.layerSplit` 节点的 `visionModel` / `visionProviderInstanceId` 默认参数声明，并通过渲染层 Vendor 分包与 V8 堆上限扩容修复 macOS Release 打包阶段的 `JavaScript heap out of memory`（`exit code 134`）。

- **重构 · UI 精准拆层技能（`ui-layer-split`）迁移至技能市场仓库（`ai-art-engine-skills`）**：移除误置在主工程 `.agents/skills/ui-layer-split/` 的技能文件，统一按技能市场规范在 `ai-art-engine-skills/workflows/ui-layer-split/` 发布工作流与 `wf-ui-layer-split` 技能包（含 `workflow.json`、`SKILL.md`、`references/pipeline.md` 与卡片封面）。
- **修复 · `image.layerSplit` 节点补齐 `visionModel` / `visionProviderInstanceId` 默认参数声明**：在 `builtins.ts` 的 `defaultParams` 中显式声明视觉定位模型覆盖参数，避免在工作流计划物化（`materializeGraphPlan`）或导出时被判定为未声明参数而丢弃。
- **构建 · 修复 macOS CI 打包 `electron-vite build` V8 堆内存溢出（`exit code 134`）**：在 `electron.vite.config.ts` 中将 `three`、`gpt-tokenizer`、`dockview`、`ag-psd`、`fabric` 拆分为独立 vendor chunk（主入口包体积由 13.1MB 降至 7.6MB），并在 `package.json` 构建脚本及 GitHub Actions 工作流中显式配置 `--max-old-space-size=6144`。

## [8.4.1] — 2026-10-22

8.4.1 补丁版：**游戏 UI 图层拆解（`image.layerSplit`）** 在 Dive 弹窗与右侧属性面板新增 **多模态视觉模型选择器** 及 429 配额耗尽自动跨模型/跨提供商无缝回退；修复 **SLG 战术画布特效（Canvas VFX）** 在新建节点后立即拖拽时 `✚ 部署 · xx` 飘字与四角冲击波未随节点实时移动的问题。

- **新增 · UI 精准拆层多模态视觉模型选择与 429 配额自动回退**：`LayerSplitEditorDialog`（Dive 工作台）与 `LayerSplitInspector`（属性面板）新增视觉分析模型下拉选择器，自动过滤并标记支持看图的文本模型；当所选或默认视觉模型触发 `429 RESOURCE_EXHAUSTED` / `503` 限流时，自动切换至同提供商或跨提供商的其他可用多模态模型继续完成版面树解析。
- **修复 · 新建节点后立即拖拽时部署飘字与战术冲击波实时跟随**：`.vfx-tactical-toast`（`✚ 部署 · xx`）与 `CanvasVfxBurst`（四角战术准星及落地冲击波）由静态出生坐标改为实时绑定目标节点最新位置与尺寸，拖拽过程中全程丝滑同步。

## [8.4.0] — 2026-10-22

8.4.0 功能版：**游戏 UI 图层拆解（`image.layerSplit`）** 新增 **「精准拆层（Precise Split）」多模态逐层剥离与底板补全引擎**（本地 OCR + 多模态大模型版面树解析 + 按遮挡层级逐级剥离补全可编辑 PSD）；**人像处理（`image.portrait`）** 新增 **7 大主流单反与经典胶片相机直出色彩科学（Camera Color Science）**；**节点画布** 新增 **SLG 战术级顶层粒子特效引擎（Canvas VFX）**；**Google (Gemini / Nano Banana / Veo 3.1)** 全面打通 AI 会话面板、原生 `:generateContent` 生图与 Veo 3.1 视频生成协议；**AI 会话面板** 新增 **许愿式编程（Vibe Coding）流星祈愿浮窗**。

- **新增 · 游戏 UI 精准拆层引擎（`image.layerSplit` Precise Split）与复杂弹窗多部件拆解**：结合本地离线 OCR 文字定位与多模态大模型版面树解析（大容器自动裁切放大二次复检），按前后遮挡层级由浅入深逐层剥离 UI 控件、调用生图模型补全被遮挡底板，并输出含完整底板、独立透明控件与原生可编辑文字层（`TySh`）的嵌套分组 PSD；同时增强本地切件对角色立绘、轮播箭头、关闭按钮、奖励槽与底部导航栏的精细分离。
- **新增 · 人像处理（`image.portrait`）7 大相机色彩科学（Camera Color Science）**：支持 **佳能（Canon EOS 红润透亮）**、**富士（Fujifilm Classic Neg. 胶片）**、**索尼（Sony Alpha 中性清透）**、**尼康（Nikon Z 自然风光与肤色）**、**徕卡（Leica M 德味微反差）**、**哈苏（Hasselblad HNCS 自然色彩解决方案）** 与 **柯达（Kodak Portra 400 暖金胶片）** 七款主流单反及胶片直出色彩矩阵，采用 2D Hash 各向同性胶片颗粒算法消除拉丝条纹伪影，并与实时预览及 AI 精修提示词双端联动。
- **新增 · Google (Gemini / Nano Banana / Veo 3.1) 全模态原生协议兼容**：AI 会话面板自动补齐 OpenAI 兼容层缺失的 `/v1beta/openai` 路径、剥离 `thinking` / `dsh_plugin_packages` 等非标扩展字段、补齐 `tool_calls` 索引与 `thought_signature` 签名并在 503 高峰期自动跨模型回退；Gemini / Nano Banana 生图模型自动走原生 `POST /v1beta/models/{model}:generateContent` 接口（支持 `aspectRatio`、`1K`/`2K`/`4K` 清晰度与参考图输入）；Veo 3.1 视频生成对齐官方 `duration_seconds`（4/6/8s）、小写 `resolution` 与 `aspect_ratio` 规范。
- **新增 · SLG 战术级画布粒子特效引擎（Canvas VFX）与许愿式编程祈愿浮窗（`ChatWishShrine`）**：自由画布新增顶层 Additive 混合粒子特效画布（连接爆发火花、运行态能量流光束、完成态脉冲光环与主题自适应配色），并在设置中提供开关；AI 会话面板新增二次元流星祈愿浮窗，随任务执行阶段动态呈现祈福反馈。
- **说明（发版提示）**：8.4.0 涉及主进程、共享层与渲染进程多项能力升级，升级后请**重启应用**。

## [8.3.0] — 2026-10-21

8.3.0 功能版：**成片时间线（`output.timeline`）** 新增 **DOTween 双层补间与多关键帧序列（Sequence）动画引擎**、**8 款内置动态矢量贴纸** 与 **音乐相册自动成片管线（Ken Burns 推拉摇移运镜 + 平滑转场）**；**人像处理（`image.portrait`）** 升级 SOTA 四频段 à-trous 小波磨皮、程序化微毛孔合成、参数化天鹅绒美妆与 Procrustes 姿态对齐身份锁；**本地高精度抠图（`image.process` cutout）** 升级 ONNX Runtime **DirectML / CUDA / CoreML 硬件 GPU 加速**、**发丝级前景颜色解混（Color Unmixing）** 与 **结果区零延迟脏矩形实时橡皮擦 / 恢复画笔**；新增内置 **无头浏览器网页图文提取工具（`web_extract_article`）** 与设置界面多模型并发下载。

- **新增 · 成片时间线 DOTween 补间与多关键帧序列引擎（`output.timeline`）及音乐相册自动成片**：主视频轨与画中画叠加轨支持 **双层正交动画系统**——第一层零门槛预设（10 种入场 `tweenIn`、7 种待机循环 `tweenLoop`、7 种出场 `tweenOut`、6 种主镜头 Ken Burns 推拉摇移 `cameraMotion` 与 12 种经典缓动曲线），第二层多关键帧序列（`keyframes[]`，支持任意时间点记录坐标/尺寸/旋转/透明度/分段缓动）；前后端 100% 数学同源（预览 60fps CSS 实时驱动，导出自动编译为 FFmpeg 逐帧数学表达式）。内置 8 款零外部依赖动态矢量贴纸（箭头、圆圈高亮、勾选、星标、角标框等）并补齐 10 类内置音效 SVG 图标；AI 对话输入多张照片制作「音乐相册 / 电子相册」时自动连入 `output.timeline` 并赋予 Ken Burns 运镜、平滑转场与配乐合成。
- **新增 · 本地抠图 GPU 硬件加速、发丝颜色解混与结果区零延迟橡皮擦**：ONNX Runtime（YOLO / RMBG-1.4 / BiRefNet / ViTMatte / SAM2）全面支持 Windows **DirectML**、Linux **CUDA** 与 macOS **CoreML** GPU 硬件加速（不兼容算子自动无缝回退 CPU），设置界面支持多模型同时并发下载；本地抠图升级全图 $1024\times1024$ 推理、外围孤立噪点岛抑制、高对比度边缘发丝空隙剥离与前景锚点颜色解混（Color Unmixing）；结果预览区新增零延迟 **「橡皮擦 / + 恢复」画笔工具栏**，采用 `<canvas>` 局部脏矩形（Dirty-Rect）就地合成，单步擦除耗时 $<0.1\text{ms}$。
- **新增 · SOTA 四频段小波人像精修引擎（`image.portrait`）**：升级 4 频段 à-trous 小波分解（独立保护微毛孔频段、仅平滑中频斑点瑕疵并保留低频光影骨相）、程序化高频皮肤微纹理合成、参数化天鹅绒美妆（腮红、修容、高光、眼影、眼线、柔焦唇妆）与 Procrustes 68 点姿态对齐五官身份锁。
- **新增 · 无头浏览器网页图文提取工具（`web_extract_article`）与 `@` 资产预览持久化**：内置 `web_extract_article` MCP 工具，自动滚动触发懒加载图片、提取结构化正文并将文章配图下载至 `Cache/imports/` 直连科普视频时间线；修复 AI 对话中 `@` 引用图片在重新打开工程后因绝对路径失效无法显示的问题。
- **说明（发版提示）**：8.3.0 涉及主进程、共享层与渲染进程多项能力升级，升级后请**重启应用**。

## [8.2.0] — 2026-10-20

8.2.0 功能版：新增 **剧本创作工作台（`asset.screenplay` Dive）**，支持多集分集管理、智能按集/场次拆分、场次大纲跳转、三栏剧本工作台与一键下游分镜扇出；**全部输出（`out-all`）到选择文本（`text.select`）** 支持多集剧本自动展开与按集点选；全软件节点卡片、属性面板、Dive 编辑器与工具弹窗统一升级 **Photoshop 级透明棋盘格背景（`.checkerboard-bg`）**。

- **新增 · 剧本创作工作台（`asset.screenplay` Dive）与多集分集编排**：双击剧本生成节点或点击属性面板「进入剧本工作台（分集 · 精修 · 拆解）」即可进入三栏沉浸式编剧视图（左侧剧集列表与场次大纲、中间剧本编辑器与智能拆分栏、右侧 AI 创作参数与单集定向重生成）。支持一键「智能拆分剧集」（优先识别 `第X集` / `EPISODE X` / Markdown 标题，无集标题时支持按每 N 场自动切分）、新建/复制/重命名/排序/删除分集，以及将单集或全部剧集一键推送至下游「故事拆解（`narrative.storyBreakdown`）」或每集独立「分镜（`shot.board`）」节点。右侧属性面板同步精简为高频核心参数 + 分集概览摘要。
- **改进 · 多集剧本 `out-all` 自动展开与「选择文本（`text.select`）」按集选取**：AI 单次生成含多集标记的剧本时自动拆分为多条剧集项并落盘，同时对历史未拆分的单条多集文本在 `out-all` 端口与 `text.select` 弹窗中动态按集展开；修复相同模板文本下的分集误去重，并在 `text.select` 右侧属性面板提供多集卡片网格直接点选切换。
- **改进 · 全站图片预览统一升级 Photoshop 级透明棋盘格背景（`.checkerboard-bg`）**：将画布节点卡片、右侧属性面板、Dive 子工作台、资产库预览及抠图/拆层/合成/修图/2D 舞台等 30+ 处图片预览容器统一替换为自适应亮暗主题的专业 PS 透明棋盘格，清晰区分透明通道（Alpha）与深色前景像素；生图节点启用「透明背景」时自动对生成结果执行边缘连通背景抠除，确保输出真实透明 PNG。
- **改进 · AI 对话空状态卡片自适应布局**：使用 CSS Container Queries（`container-type: inline-size`）使对话面板空状态工作流卡片与演示横幅随面板宽度自适应切换列数与内边距。
- **说明（发版提示）**：8.2.0 涉及共享层与渲染进程多项能力升级，升级后请**重启应用**。

## [8.1.0] — 2026-10-20

8.1.0 商用级功能版：**人像处理工作台（`image.portrait`）** 全面升级实时计算摄影引擎（高低频分离磨皮、4D 逆向网格液化、3D 法线球虚拟补光、光学散景、肤色传递与 12 款胶片 LUT）并支持 PNG / JPEG / WebP 直出与视口缩放保持；**2D 角色与骨骼动画管线（`stage.2d.*` / `anim.2d`）** 补齐 Spine 3.8.99 工业级双模式导出（骨骼平移/缩放/切变、自由网格变形 FFD、双约束 IK/Transform 与槽位染色）、双线性 LBS 蒙皮权重渲染、连通域自适应智能拆件及动作缓动曲线；**游戏 UI 拆解（`image.layerSplit`）** 升级跨平台离线 OCR、PSD 原生 `TySh` 可编辑文本层与 16 类引擎控件导出。

- **新增 · 商用级人像处理工作台（`image.portrait`）与实时计算摄影引擎**：内置基于 68 点人脸关键点的毫秒级像素渲染管线（高低频分离质感磨皮、局部逆向位移场瘦脸/大眼/小头/长腿液化、3D 法线球方向性虚拟补光、椭圆光圈散景、源-目标肤色均值标准差传递、分频清晰度与 12 款经典胶片 LUT），支持一键人脸/五官局部遮罩保护、多维前后对比与批量修图预设；新增 **PNG / JPEG / WebP（质量 `50%–100%`）** 三种输出格式，修复修图参数变更时滚轮缩放视口自动重置问题及 Dive 窄容器下图片工作区网格塌陷问题。
- **新增 · 2D 角色与 Spine 骨骼动画商用管线（`stage.2d.*` / `anim.2d`）**：`stage.2d.spineExport` 支持 `region` 与 `mesh`（自由网格变形 FFD + 骨骼权重）双模式导出，完整写入骨骼 `translate` / `scale` / `shear` 时间轴、槽位颜色/混合模式关键帧、IK 极向量与 Transform 约束及 Spine `curves` 贝塞尔缓动；`stage.2d.rig` 升级双骨解析解 IK 极向量翻转与双线性 LBS 蒙皮网格变形；`stage.2d.autoPart` 升级 Flood-Fill 连通域分类与接缝自适应色彩填充；`stage.2d.action` 新增 `hit` / `death` / `victory` 预设与三次贝塞尔缓动采样；`anim.2d` 支持一键导出 `manifest.json` 引擎图集清单与 Trim 透明裁切。
- **新增 · 游戏 UI 16 类拆层、跨平台离线 OCR 与原生可编辑 PSD（`TySh`）**：`image.layerSplit` 支持 Windows / macOS / Linux 离线文字识别并写入 PSD 原生 `TySh` 可编辑文本图层，升级 16 类游戏 UI 控件语义映射（按钮、血条、摇杆、技能槽、九宫格面板等）与 Unity UGUI / Godot `.tscn` / HTML5 代码直出。
- **新增 · 18 项工业生产支柱与工作区交互升级**：涵盖剧本一键格式化与场次统计、分镜连贯性锁定、多模型并发矩阵、工作流 Token 成本预估、画布智能对齐磁吸、沙箱执行超时保护等能力；左侧工具栏底部统一收口齿轮设置入口，修复 3D 导演台退出 Dive 时的检查器空引用异常。
- **说明（发版提示）**：8.1.0 涉及主进程、共享层与渲染进程多项能力升级，升级后请**重启应用**。

## [8.0.0] — 2026-10-19

8.0.0 里程碑大版本：**一键工作流全面解耦至独立技能市场仓库（`ai-art-engine-skills`）并统一收口为 `skillMarket`**（20 条工业级多模态创作管线 + 离线种子自动兜底）；AI 对话全面确立 **画布优先（Canvas-First）实时生成协议** 与 **知识/科普文档一键转成片管线**；MCP 新增 **全工作区 / Dive 子编辑器 / 3D 导演台实时操控能力**；同时升级成片时间线图片/GIF 轨道渲染与全站文档体系。

- **架构重构 · 一键工作流解耦至独立技能市场仓库（`ai-art-engine-skills`）与 `skillMarket` 统一收口**：彻底移除客户端硬编码 `aiWorkflowPresets.ts`，一键工作流统一由独立技能市场仓库驱动（内置轻量离线种子兜底），主进程、共享层、IPC 通道与配置项全面由 `workflowMarket` 重构收口为 `skillMarket`（向后兼容旧版配置）。技能市场全量升级 17 条多模态生产管线（角色设定、电商广告、游戏买量、短剧分镜、漫剧出版、3D 资产、3D 导演预演、空间世界等），并新增 **「科普动画解说视频」（`science-explainer`）**、**「音乐 MV 全流程」（`music-mv`）** 与 **「儿童有声绘本视频」（`storybook-narrate`）** 三大工业级工作流技能包。
- **新增 · 画布优先（Canvas-First）AI 创作路由与知识/科普文档一键转成片管线**：AI 对话生成图片、视频、配音、多人对话、音效、配乐、3D 模型与空间世界统一路由至实时画布节点（`graph_edit` + `task_run`）；支持自然语言输入文章/主题一键搭建「多段口播（`voice.tts`）+ 原理动图/画面（`svg.gen -> svg.anim` / `asset.image`）+ 自动闪避配乐（`audio.music`）+ 成片时间线（`output.timeline`）」完整管线并自动合成带逐句对齐字幕的 MP4 成片。
- **新增 · 全工作区 / Dive 子编辑器 / 3D 导演台 AI 实时操控与 DSML 流式转译**：每次对话自动注入 `[Workspace Canvas & Node Context]`（当前画布、Dive 导航栈、3D 导演台及右侧属性面板完整状态），支持通过 `graph_edit` / `director_stage_edit` 一键操控 3D 演员、摄影机、灯光、比例假人姿态与任意节点属性；新增 DSML 工具调用流式转译器与图片魔数（Magic-Byte）MIME 自动嗅探。
- **改进 · 成片时间线（`output.timeline`）预览渲染、3D 导演台假人取景与说明书原理图**：修复成片时间线 Dive 编辑器对静态图片与 GIF 轨道的采集、分镜配对、画面预览及字幕样式渲染；修复 3D 导演台内置假人动作裁切与近景/特写镜头面部取景；为全部节点说明书预设补齐 SVG 架构原理图，并重构中英双语手册与开发者文档站点。
- **说明（发版提示）**：8.0.0 涉及主进程、共享层与渲染进程核心架构升级，升级后请**重启应用**。

## [7.8.0] — 2026-10-18

7.8.0 功能版：DeepSeek Harness（`@deepseek-ai/dsh`）迎来 **全能力深度接入**（盘中实时转向、视觉多模态自检闭环、画布异步事件触发器、影视/美术四领域专属子代理矩阵、Todo/Goal/Schedule/Present 与会话导出/回退/全文检索）；**3D 导演台（`stage.3d`）** 全面升级虚拟摄影机轨道与抖动、内置比例假人、多通道控制图导出（Canny/Depth/Normal/Seg）与 AI 一键布景；同时升级 **统一技能市场（Claude Code Skills + GitHub 直装）**、**时间线 NLE 非编工作台**、**抽帧补拍拼接（`video.framePull`）** 与 **游戏界面/多引擎图层拆解（`ui.gen` / `image.layerSplit`）**。

- **新增 · DeepSeek Harness 全能力接入与多代理协同矩阵**：完整接入 `@deepseek-ai/dsh` 原生斜杠指令（`/compact`、`/goal`、`/feedback`、`/export`）、Todo 实时进度看板（`todo_write`）、自主多轮目标执行器（`goal`）、会话内定时提醒（`schedule`）、交付物卡片（`present`）及会话 `.zip` 导出、任意节点回退/分叉（Rewind/Fork）与 SQLite 跨会话全文检索。升级 Node.js 原生 IPC 双通道流式通信，支持盘中实时转向（Mid-Turn Live Steering）、视觉多模态自检闭环、画布异步事件触发器，以及分镜导演 / 视觉资产美术 / Blender 3D 导演 / 时间线音频剪辑四类专属子代理并发看板与续聊。同时自动感知当前打开画布上下文并路由内置节点能力，修复常驻进程冷启动与连续回车发送入队竞态。
- **新增 · 3D 导演台（`stage.3d`）虚拟摄影机、多通道控制图与 AI 一键布景**：支持 Cinemachine 风格虚拟摄影机轨道（环绕 / 推轨 / 摇臂 / 飞越）、手持呼吸与冲击震屏、构图辅助线（三分法 / 黄金螺旋 / 安全框 / 十字准星）、内置标准比例假人（站姿 / T-Pose / 坐姿 / 打斗 / 奔跑）、骨骼动作与程序化行走循环，支持一键导出 RGB + Depth + Normal + Canny + Actor ID 语义分割五通道控制图及高确定性镜头语义提示词（`out-prompt`），并内置自然语言 AI 导演一键布景。场景层级与新建菜单全面补齐中英国际化、分类 SVG 图标与滚动条。
- **新增 · 统一技能市场（Claude Code 技能生态 + GitHub URL 直装）與对话内直接装技能**：重构内置技能为节点能力直连，插件市场与聊天工具栏统一收口为「技能（Skills）」面板（指令统一为 `/skills`），支持一键检索与安装 Anthropic 官方 Claude Code 技能库、市场技能及任意 GitHub 仓库/子目录 `SKILL.md`；支持在 AI 对话中直接粘贴 GitHub 链接或自然语言指令联网搜装技能。
- **新增 · 时间线非编工作台（`video.compose`）、视频抽帧分段补拍（`video.framePull`）与游戏 UI 图层拆解升级**：时间线编辑器升级 J/K/L 穿梭、波纹删除、转场时长调节、变速/调色/定格、自动闪避（Audio Ducking）与响度标准化（`-16 LUFS`），支持导出 FCPXML 与剪映草稿；`video.framePull` 支持标记入出点、AI 重生补拍片段并经 FFmpeg 无损拼回原视频；`ui.gen` 与 `image.layerSplit` 升级多引擎 PSD 分层拆解与背景修补；`asset.image` 支持透明通道 PNG 直出。
- **说明（发版提示）**：本版涉及主进程、共享层与渲染进程多项能力升级，升级后请**重启应用**。

## [7.7.0] — 2026-10-16

7.7.0 功能版：面向百集长篇短剧生产，影视工作台（`film.workbench`）补齐 **跨集「全剧角色表（Series Bible）」共享端口（`in-cast` / `out-cast`）**、**`角色名#造型` 换装/战损变体视觉继承** 与 **按场次并发渲染（`filmRenderConcurrency`）** 三大长剧能力；内置 Agent 技能全面对齐最新收口节点，开放工作流市场上架 **「21种手绘插画画风」（`hand-drawn-styles`）**。

- **新增 · 跨集「全剧角色表（Series Bible）」共享端口（`in-cast` / `out-cast`）**：`film.workbench` 新增「全剧角色表 (`in-cast`)」输入端口与「角色场景设定表 (`out-cast`)」输出端口，支持把第 1 集或独立 `world.elements`（「角色场景库」）节点的 `out-cast` 扇出连到后续第 2〜100 集的 `in-cast`。分镜拆解阶段自动将「全剧固定角色与场景名录」注入系统提示词，强制分镜与对白沿用标准命名；角色场景设定阶段自动复用已有设定图的跨集角色与场景（零重复生图），仅对本集新登场角色/场景补图；Dive 工作台顶部显示「🔗 已连入上游全剧角色表（N 项）」徽标，合并条目自动标「🔗 全剧」。
- **新增 · 角色多造型 `#变体` 视觉继承（换装 / 年龄 / 战损不换脸）**：支持在分镜 `characters` 或角色表中使用 `角色名#造型` 语法（如 `沈念#晚礼服`、`林澈#战损`）。设定生成阶段自动查找基础角色 `沈念` 的定妆图并通过 `in-image-1` 作为首张输入参考图传入，自动追加同人换装约束，保证同一演员跨造型五官骨相与气质一致；Dive 工作台卡片自动显示「👗 继承自 沈念」徽标。
- **新增 · 批量拍摄「按场次并发渲染」（`filmRenderConcurrency`）**：`film.workbench` 新增场次并发度设置（1〜8 路，默认 3 路）。在严格保持同一场次（`scene`）内镜头串行传递上一镜末帧/首帧以保证空间连续性的同时，不同场次（如「场1-总裁办」「场2-地下车库」「场3-天台」）并行执行关键帧生成、QC 质检与图生视频，单集拍摄耗时降低 60%〜75%。
- **改进 · 内置 Agent 技能全量升级与开放市场新增 21 种手绘画风包**：全面更新 `film.pipeline`、`image.process`（10 合 1 工具枚举与用法）、`image.adVariants`、`stage2d.director`、`voice.audio`、`world.spatial` 等内置技能说明；开放工作流市场（`ai-art-engine-workflow`）新增 **「21种手绘插画画风」（`hand-drawn-styles` / `wf-hand-drawn-styles`）** 工作流与多文件技能包。
- **说明（发版提示）**：本版涉及共享层与渲染进程影视工作台升级，升级后请**重启应用**。

## [7.6.0] — 2026-10-16

7.6.0 功能版：短剧与影视生产迎来 **四合一「影视工作台」（`film.workbench`）** 与 **「镜头」（`film.shot`）** 节点，完整替代旧版 `beat` / `world` 家族；图片处理 10 个分散节点整合为单一 **10 合 1「图像处理工作台」（`image.process`）**；漫画排版与 2D 帧动画升级全屏 Dive 工作台，画布顶栏新增一键 **导出为市场工作流**。

- **新增 · 影视工作台（`film.workbench`）与镜头（`film.shot`）节点，下线 `beat` / `world` 节点家族**：将「① 分镜拆解 (`breakdown`) → ② 导演审核 (`review`) → ③ 角色场景设定 (`cast`) → ④ 批量拍摄 (`render`)」四阶段收进单一 `film.workbench` 节点与全屏 Dive 工作台，支持「⚡ 一键全流程」串联执行或按阶段独立运行（运行按钮状态按当前阶段产出独立计算），提供镜头数按剧情自动决定、单镜锁定（防重拆与审核覆盖）、导演多轮自动重写复审、设定图单卡重跑与指纹缓存、出场角色/地点 `@1`/`@2` 参考图自动绑定、同场次连续性、关键帧视觉质检（QC）自动重拍，以及 **视频时长「自动」档位（自动读取分镜拆解中每镜 `duration` 秒数并映射模型支持档位）**。配合 `film.shot` 节点可按镜头序号或 ID 抽出单镜提示词与参考图接入独立生图/图像处理/视频节点精修；内置 `short-drama`（「影视全流程」）与 `short-drama9`（「影视精修·单镜头」）模板同步升级。
- **新增 · 10 合 1 图像处理工作台（`image.process`）**：将裁剪（`crop`）、图片变换（`transform`）、智能构图（`compose`）、宫格切分（`gridSplit`）、本地抠图（`cutout`）、AI 抠图（`matte`）、擦除（`erase`）、局部重绘（`redraw`）、扩图（`expand`）与高清放大（`upscale`）10 个工具整合进单一 `image.process` 节点。双击进入 Dive 工作台（或在 Inspector 下拉）即可无缝切换全部 10 项工具，节点卡片副标题实时显示当前激活的工具；历史工程中的旧单功能节点仍保留自动兼容映射。
- **新增 · 漫画页全屏 Dive 工作台（`comic.page`）与多页条漫导出**：支持多页漫画管理（新建 / 复制 / 删除 / 排序）、经典分格模板（四格 / 六格 / 斜切动态分格）与自由拖拽调整跨度、多样式对白气泡（椭圆 / 云朵思考 / 炸裂喊叫 / 旁白方框，可拖拽尾巴尖端指向角色）、拟声词特效字（SFX）与网点 / 速度线贴纸，支持单格 AI 生成、按阅读顺序回填上游图片，以及导出当前页 PNG、全部页 PNG 或条漫长图 PNG。
- **新增 · 2D 帧动画 Dive 工作台（`anim.2d` / `frame.animGen`）与生成节点输入端口收口**：`frame.animGen` 支持视频直出序列图、视频姿势引导 AI 重绘、多帧散图拼合与 AI 动作预设生成四通道；`anim.2d` 双击进入 Dive 工作台，支持自动色度键去底、基线/质心稳像、洋葱皮对比、坏帧剔除及一键导出透明 GIF / 清理后 Sprite Sheet PNG。同时收口图片、视频、声音等生成节点冗余输入口，旧工程连线加载时自动平滑迁移。
- **新增 · 画布一键导出为市场工作流**：画布顶栏与右键菜单新增「导出为市场工作流」，一键生成包含 `manifest.json`、`workflow.json`、`README.md` 与封面占位的标准工作流插件包目录，可直接放入 `ai-art-engine-workflow` 仓库校验发布。
- **说明（发版提示）**：本版涉及主进程、共享层与渲染进程多项节点升级，升级后请**重启应用**。

## [7.5.2] — 2026-10-14

7.5.2 补丁版：修好「语义重建」最后一步起不来的两处问题 —— 拼接口收到响应式代理直接报 `An object could not be cloned.`（生成成功的镜头全部白费）；以及「模型 默认」时时长档位解析不到（1s / 2s 的镜头被上游整批打回）。

- **修复 · 语义重建在拼接前报 `An object could not be cloned.`（已生成的镜头全部白费）**：只跑重建节点时上游计划来自运行态（`reactive`），计划里的**字幕数组**带着 Vue 代理进了拼接请求；代理过 contextBridge / IPC 要结构化克隆，Chromium 直接拒绝。实测跑了 4 分半、视频也成功生成了 2 镜，最后一步全丢，一段成片都拿不到。现在字幕逐字段拍平成纯数据，落桥前再整体拍一次兜底。
- **修复 · 模型「默认」时解析不到时长档位，短镜头被上游整批拒绝**：节点没钉视频模型时能力解析直接返回空，重建节点只能拿镜头时长当生成时长（1s / 2s），而默认模型（如 Seedance 2）的合法档位是 4..15s —— 实测 9 镜里 6 镜被 `Duration 2s is not supported for this model` 打回。现在「默认」会在运行期解析成具体模型、按它的档位取时长；另外上游在拒绝里声明了档位时，会按它**重试一次**（提交前校验，不产生费用），自建网关 / 能力表未覆盖的新模型也能自救。
- **说明（行为预期）**：首帧被供应商判定「含真人」（如火山方舟的 `InputImageSensitiveContentDetected`）时，该镜仍按既有策略**退回原片段**并在日志里说明 —— 成片不会缺镜，但那一段是原素材而非重生成结果。需要重生成这类镜头时，换成不含真人的首帧（或换模型）再跑。

## [7.5.1] — 2026-10-14

7.5.1 补丁版：修好语义链路上三处「点了没反应」——时间线修改存不下去、单独 Cook「语义重建」不出片、存档后语义产物从运行态消失；另外把上游模型返回的非数值 `importance` 收进 `0..1`。

- **修复 · 语义时间线「修改」保存失败（`An object could not be cloned.`）**：修改面板的文档在界面里是 Vue 响应式代理，落盘时直接过 IPC 会走结构化克隆，Chromium 报 `An object could not be cloned.`——改多少次都存不下去，界面上只有一句「保存失败」。现在落盘前统一拍成纯数据（`semanticTimelineSavePayload`），编辑面板与画布 / 任务队列两处落盘都走它。
- **修复 · 单独 Cook「语义重建」不出片（既不报错也没有产物）**：只跑重建节点时上游不执行，引擎走软快照向上游取值，而 `graphValueHasPayload` 漏了 `videoPrompts` 分支——编译节点刚产出的提示词计划被判成「无载荷」，引擎于是用**空输入**兜底重跑了一次编译节点，重建节点拿到的是空计划：日志只说「没有可拼接的镜头，未出片」。现在 `videoPrompts` 按「有镜头提示词 / 有整片提示词」算有载荷，计划能正常送达。
- **修复 · 存档 / 重开工程后语义产物从运行态消失**：落盘白名单漏了 `semanticTimeline` / `videoPrompts` 等 kind（`voice` / `project` / `world` / `beat` 同样受影响），节点状态还是 `done` 但 outputs 已空。白名单已补齐；此外编译节点会把计划缓存进节点参数 `planJson`，引擎在缺计划时按分析节点参数里的 `semanticTimelineId` 从磁盘读回时间线**就地重编译**一次（开了 `semanticLlm` 时不自动重编，避免意外走模型计费）——旧工程不必重跑分析，在重建节点上执行一次即可。
- **修复 · 上游模型返回非数值 `importance` 会污染节拍打分与镜头指纹**：`importance` 可能是「高 / 中 / 低」或百分数字符串，先前直接透传；现在统一规范化到 `0..1`（`normalizeImportance`），语义指纹的数值入口遇到非数值 / `NaN` 回落到 0。
- **说明（发版提示）**：本次改动全在共享层与渲染进程，**不需要重跑语义分析**；升级后建议重启应用。空计划的日志已补上原因与下一步（先运行上游「语义编译」），不再是容易被误读的「没有可拼接的镜头」。

## [7.5.0] — 2026-10-14

7.5.0 功能版：工作流**终于能自带可执行代码**——新增 `script.run` 脚本节点，代码在受限沙箱（QuickJS WASM）里跑，能调用应用治理过的生成能力，但没有文件 / 网络 / require。同时语义时间线获得了**右侧属性面板直接编辑**（选中轨道条目即可改台词 / 事件 / 节拍 / 意图），以及**实体局部替换**（给参考图、写提示词、选目标镜头、一键重绘）两项操作能力；工作流市场对应补上含代码工作流的**逐次同意流**。

- **新增 · `script.run` 脚本节点：工作流可以自带受控 JavaScript**：以往工作流的 `plan` 只能引用已注册的节点类型并填参数，不含任何可执行代码——逻辑组合全靠节点图的有向边。现在新增 `script.run` 节点：代码（JavaScript）是它的参数，在 **QuickJS WASM 沙箱**里跑，与宿主 JS 堆完全隔离——**无文件系统 / 无网络 / 无 `require` / 无任何宿主全局**。沙箱对外只暴露 `await om.<能力>(...)` 接口，每个 `om.*` 在节点的 `capabilities` 白名单里声明过才有，且全部转发到应用治理过的能力（提供商 / 密钥 / 配额 / 日志）——不是绕过治理的后门。再叠加超时（deadline 中断，默认 15s、硬顶 120s）与内存上限（默认 128MB、硬顶 512MB）。目前开放的能力：`generateText` / `generateImage` / `generateVideo` / `generateSpeech` / `resolveAssetImageUrl` / `readProjectImageDataUrl` / `saveMedia` / `log`，默认全部关闭，由节点逐项声明开启。底层沙箱使用 **single-file variant**（`@jitl/quickjs-singlefile-browser-release-asyncify`），WASM 以 base64 内联进 JS，渲染进程不再运行时 fetch `.wasm`，彻底避免了打包 / Electron 环境下 WASM URL 解析失败的问题（`expected magic word 00 61 73 6d, found 3c 21 64 6f`）。
- **新增 · 脚本节点 Inspector：Monaco 代码编辑器 + 可展开大编辑窗**：Inspector 右侧面板集成 Monaco（`monaco-editor@0.52.2`，懒加载、不进首屏 bundle），带 TypeScript 类型提示——`inputs` 的端口结构、`om.*` 的实际签名、返回值形状都能点出来；能力选中后 `om.` 上立即出现对应方法。Inspector 同时显示端口声明（可增删改、两栏对齐）、能力勾选（胶囊样式，选中高亮）、代码字符数 / 上限计数（接近上限时变黄）、资源上限（折叠区块）。「展开编辑」按钮开一个可拖拽缩放的 `StudioFloatingWindow` 大编辑器，带本地草稿与显式保存（关窗自动落盘）。底部**逐端口**显示输出预览——脚本端口名完全自定义、可以有多个，`GraphNodeOutputPreview` 新增可选 `portId` prop（默认 `out`，不影响既有节点），Inspector 按声明的输出端口循环逐个预览并标注端口名与数据类型。
- **新增 · 语义时间线右侧属性编辑：选中轨道条目即改**：此前语义时间线（`semantic.analyze` 节点产出的 Dive）只能查看结果，要改台词 / 事件 / 节拍 / 意图要么重跑分析、要么手动查 JSON。现在 Dive 右侧的检查器（`SemanticSelectionInspector`）在轨道上选中什么就显示什么、改什么——镜头选出「描述 / 台词 / 摄像机指令」、语义事件选出「事件描述」、节拍选出「描述」、意图选出「意图文字」，原地保存并同步更新时间线的 fingerprint。对应的写操作（`event.update` / `event.remove` / `beat.update` / `intent.update` / `intent.remove`）均加入时间线 op 系统，保证撤销 / 重做一致性。
- **新增 · 实体局部替换（`entity.replace`）**：针对已有产出帧里的某个实体（角色 / 道具 / 场景元素）做局部重绘——在 Dive 的实体列表里选中，填写替换提示词（`@` 引用可引入端口传入的参考图），圈定目标镜头，提交即在第一帧上运行遮罩 + 重绘 + 重建整张时间线。参考图**只取输入端口传入的图片**（不从资产库拉），与节点的数据流模型一致——外界负责传进来，节点负责用。遮罩逻辑复用现有 `image.matte` 能力，重绘走 `image.redraw`，端到端在执行引擎的节点编排里完成。
- **新增 · 工作流市场：含可执行代码的工作流逐次同意**：工作流里一旦含 `script.run` 节点，`build-index.mjs` 从 `plan` 派生 `hasExecutableCode: true` 与逐条脚本摘要（节点 key / 标题 / 声明能力 / 代码字符数 / 短 hash）写进索引；卡片标 **「含可执行代码」** 徽标。安装前弹确认框，逐条列出每个脚本节点声明用到的能力与代码规模；取消**即不安装整条工作流**（不像技能脚本那样可以只跳过脚本照装其余——代码是工作流的一部分），每次安装都重新问、不记忆、无「总是允许」；主进程严格 `scriptConsent === true` 字面量判定。同时 `parseWorkflowBundle` 在 bundle 层就校验脚本参数合法性（代码为空 / 超长则整体拒绝，能力越白名单 / 资源超硬顶就地规整）。仓库侧 `scripts/validate.mjs` / `known-node-types.json` 同步对齐；`ai-art-engine-workflow` 的 CONTRIBUTING.md 与 README 补入相关说明。
- **修复 · 3D 模型节点双击误触发错误编辑器**：拖入 3D 模型（`assetType === 'model'` 或 `motion2d`）的节点，双击会尝试打开在应用内没有对应编辑器的资产，弹出或跳转到无关界面。现在 `GraphNodeCard.vue` 在 `onPreviewDblClick` 里增加 `assetHasInAppEditor` 判断，3D 模型节点双击静默不作响应。
- **说明（发版提示）**：本版新增 `quickjs-emscripten-core` + `@jitl/quickjs-singlefile-browser-release-asyncify` 依赖（QuickJS WASM 沙箱，~1.4MB 内联进渲染包），以及 `monaco-editor@0.52.2`（懒加载，首次打开脚本节点 Inspector 时才加载）。改动涉及渲染进程（脚本节点执行、语义时间线 Inspector、市场同意流）与共享层，升级后请**重启应用**；只刷新页面不足以生效。

7.4.0 功能版：教学录屏补上了「**界面操作**」那段画面 —— 此前 Agent 能写脚本、出旁白、铺轨导片，唯独没法把应用界面本身录下来，所以在对话里说「录制一条生成音效的教学视频」始终缺一环。同时把**音效**这条线整个走通（不再串成 TTS、不再套配音的系统提示词、独立成模态），对象存储支持**任意兼容 Amazon S3 的服务**，官网与使用手册按章节重写。

- **新增 · 应用界面录制：教学视频终于有了「界面操作」的画面**：全仓库 `desktopCapturer` 零出现，`capturePage()` 此前只给隐藏窗口截过几张不落盘的静帧。现在用 `webContents.capturePage()` 拍**本窗口渲染出来的页面**——与是否被遮挡无关，也**不需要**申请「录整个桌面」那种权限面与隐私面大得多的能力。`capturePage` 不含系统鼠标指针，所以指针、点击高亮与步骤标题由随页面一起被拍进去的录制 HUD 自绘，后期不需要任何合成。镜头不靠新造的 UI 自动化：Agent 的既有工具调用本来就改界面（`graph_edit` 实时同步画布、按资产打开编辑器、`task_run` 自动开编辑器）。帧只写「画面真的变了」的那些。
- **新增 · 教学录屏口播=画面：真实选中 / 点击 / 双击改参并等到结果**：接通 `node_select`、`doClick` / `doDblClick` / `doContextMenu` / `fillText` 与 `screen_record_wait`，为指令面板、dive、记事本补齐教学 id；静止段压缩对齐，字卡背景改为半透明。
- **修复 · 末步口播被 `atrim` 砍掉（最影响成片质量的那一步）**：`alignment` 给的是「这一步在画面上的窗口」，旧实现直接拿它当声轨时长，而导出侧对声轨有 `atrim=0:dur` —— 末步窗口只有 1.0 秒时，4 秒的口播静默砍成 1 秒，恰好砍在教学最关键的那一步。现在声轨时长取 `max(窗口, 音频真实长度)`（ffprobe 探测真实长度），画面延长到「最后一个旁白说完」，视频时长改用**录制文件的真实时长**；返回里给出 `narration[]` 与 `recordingDurationSec` 便于自查，末步窗口下限也从 1000ms 提到 1200ms 并写清「窗口 ≠ 旁白长度」。
- **修复 · 多条口播同时出声（声轨没有顺序排布）**：上一条修复把声轨时长改成「音频真实长度」却没做顺序排布，而教学步骤间隔只有 1.2 秒、每步口播 4–13 秒，于是每条都盖到下一条头上 —— 一条 10 步的教学里有 10 条声轨互相压着，开头三条同时出声。现在声轨加了游标（起点不早于上一条结束），绝不重叠；口播比间隔长时**顺延**（在录音不可重录的前提下，「听得清但画面滞后」远好过「三条一起说」），字幕跟着声轨走，并把最大顺延秒数如实回报。
- **修复 · 录制上限自动停时丢掉结果，Agent 接不上**：到时长上限时在采样回调里自动停止，返回值没人接；随后 Agent 调 `screen_record_stop` 只会得到「当前没有在录制」，拿不到落盘路径与对齐信息。连同「失败不静默」等共 6 类录制 / 教学缺陷一并修掉，每条都配真实用例而非源码字符串守卫。
- **修复 · 窗口尺寸是奇数时整段录制作废**：录制尺寸直接取窗口内容尺寸，用户拖一下窗口就可能拿到 1101×701 这种奇数宽高，而 libx264 + yuv420p **直接拒绝奇数尺寸**（`width not divisible by 2` / `Nothing was written into output file`）—— 用户录完一整段，在最后编码那一步才失败、什么都拿不到。编码前统一取偶（偶数尺寸是恒等变换，实测产物字节数不变；奇数只裁掉 1 px），顺带归一化「录制中拖窗口导致帧尺寸不一致」的序列。
- **修复 · 音效节点不再串成 TTS，教学成片也带上被演示的音效**：音效节点选型原先按能力筛了提供商、却从 `audio`（语音）桶取默认模型，于是节点上挂着 `eleven_v4` 这种 TTS 模型，看起来就像「音效生成怎么又变成 TTS 了」；现在直接返回固定模型 `eleven_text_to_sound_v2`，并在工程规范化时把残留纠正过来（**打开即自愈**，不必手改 JSON，且只碰音效节点）。教学成片此前只铺画面与口播，讲音效生成的教程**讲了却听不到**被演示的音效，现在会把它铺到音效轨、起点与这步口播对齐、时长取音频真实长度。
- **修复 · 音效生成的系统提示词不再套用「配音」口径**：音效节点的产物类型就是「声音」，于是指令预览落到了配音模板（「专业声音导演…匹配语气、节奏与角色气质」），而音效端点只吃**非人声**描述，这段提示词会诱导模型写台词腔。更彻底的一步是：TTS / 对话 / 音效 / 音乐这几个端点都把文本当朗读或描述内容，**系统提示词根本不该拼**（拼了会被念进去），现已从执行链路与指令预览里去掉，并清掉旧工程里的残留。
- **重构 · ElevenLabs 去掉官方 SDK，改回直连 HTTP**：SDK 的代价是安装体积 +25.3 MB / 23230 个文件，更麻烦的是它内部那句静态 `require('node-fetch')`（只在 Node ≤ 17 分支执行、Electron 永远走不到，却会被打包自检算进依赖闭包）—— 顶层 `node-fetch` 是纯 ESM 且被排除在包外，检查报冲突、打包版还有 require 不到的风险。现在回到 axios 直连（鉴权头 `xi-api-key`、按次计费的生成接口不加重试），并**保留** SDK 那版才补上的取值约束（时长 0.5–30、`prompt_influence` 0–1、音效模型单值）。
- **新增 · 音效独立成模态、声音类节点的指令预设补齐、非拉丁描述先译成英文**：设置页给音效单开一个页签（与「声音（TTS）」「音乐」分开），新建或旧设置的 ElevenLabs 实例都预勾音效模型；声音 / 对话 / 音效 / 音乐四类节点的指令预设此前是**空数组**（点开什么都没有），现已补齐中英两套。另外实测发现 ElevenLabs 的音效端点对中文会**念出原文**（「雷声」被读成语音），同语义的英文才产出雷声音效，因此节点路径在发上游前会先把非拉丁描述译成英文，并把实际发出的描述随结果返回，便于排查。
- **新增 · 对象存储支持任意兼容 Amazon S3 的服务**：设置页第四种对象存储，走自实现的 Signature V4（不引入 SDK），Amazon S3、Cloudflare R2、Backblaze B2、Wasabi、MinIO、DigitalOcean Spaces、Yandex Object Storage 通用；字段为 Endpoint / Region / Access Key / Bucket / 路径样式 / 公网域名。**未填公网域名时应用会给出约 24 小时有效的签名链接**，私有桶因此不必为了跑参考视频而开公共读；路径样式默认开启（MinIO 与多数自建网关需要）。顺带修掉 MCP 工具状态里那份只认三家的取域名函数，S3 会取到错误字段。
- **修复 · 目录没有音色列表的模型不再静默失败（改为手填音色 ID）**：Fish Audio 一类模型不公布音色列表但仍要求请求带 `voice`，旧实现会省略该字段碰运气，上游回 `Required field is not filled in (body.voice)`，用户只看到失败。现在主进程给出可读报错，界面上的音色选择器改成**手填输入框**，并在切换模型时不再把手填的音色 ID 冲掉。
- **文档 · 使用手册按章节拆分，README 与官网重写，新增贡献指南**：手册从单页长滚动（中英各 2500 / 3000 行）拆成「设置 / 工作区 / 工作流 / 制作 / 参考」五对子页，入口页内置跳转脚本 —— 站外既有的 `manual.html#锚点` 链接不会 404；官网样式与站内搜索同步重写，sitemap 补上 10 条新 URL。README 重写为「简介 → 快速开始 → 接入外部 Agent → 从源码构建 → 文档」，测试 / 打包 / 发版与两类常见环境问题（Electron 下载失败、低完整性标签导致窗口不出现）移入新增的 `CONTRIBUTING.md`。
- **说明（发版提示）**：本版改动涉及主进程（录制服务、模型适配器、对象存储、市场与 MCP）与共享层，升级后请**重启应用**；只刷新页面不足以生效。

## [7.3.0] — 2026-10-07

7.3.0 功能版：AI 对话里模型提问时**不再只能从它给的选项里挑** —— 问答卡下方常驻一个输入框，想自己写就自己写。

- **新增 · 问答卡的「自定义回答」**：模型提问时给的选项只有 2–6 条（`ask_user_question`），它问「角色是谁」而预设人名都不合适时，用户此前**被迫二选一** —— 要么挑一个不准确的，要么放弃这次规划。现在问答卡下方常驻输入框，回车与「回答」按钮都能提交，未答时可写、答过即锁。输入框与选项走**同一条**回传路径（`answerPrompt`），因此「未答才回传」的守卫、答后锁定与「已选择」展示完全一致 —— 另写一条路径就会分叉出「输入框能重复提交而按钮不能」这类差别。输入框上另有 `@keydown.stop`：面板里还有斜杠菜单、快捷键等全局键盘处理，不拦住它们，回车与方向键在输入框里会被截走。草稿随消息保存，切走会话再回来不会丢。
- **修复 · 自定义回答里的「不要 / 不用」会被当成取消，Plan 模式的写权限悄悄不放行**：判断「回答是否等于取消」用的是一条宽松正则（命中 `取消` / `放弃` / `不要` / `不用` / `否` / `^no\b` 任一段即算取消），那是给**选项按钮**设计的 —— 那些文案由模型给出、词表可控。而自定义回答是任意句子，直接沿用就会把「**不要**正面，要侧脸」「**不用**改了，就这样」判成取消：用户明明答了，Plan 模式下写 / 生成类工具却始终不放行，而界面上看不出任何异常。现在**打字的回答走整句匹配**（`取消` / `no` / `放弃` 这类单独成句才算取消，「否极泰来，继续做」不算），按钮那条路径的行为一个字没改。`fromCustom` 标志从渲染层一路穿到主进程，而不是只在类型里定义。
- **说明（发版提示）**：本版改动涉及共享层（对话模式的取消判定）与主进程，升级后请**重启应用**。

## [7.2.1] — 2026-10-07

7.2.1 补丁版：修掉「**市场里的封面永远不刷新**」—— 官方 15 条封面从 68 字节的 1×1 占位图换成真图之后，用户那边**重装了还是没有封面**，只有重启应用才恢复。

- **修复 · 封面刷新不出来（两份缓存都不因「安装」失效 + 占位图被当成封面用）**：三个原因叠在一起。①**主进程的封面内存表**（id → dataURL，≤64 条、**没有 TTL**）只在**卸载**时按 id 失效，而 `fetchWorkflowCover` **先查它再读本地** —— 于是刚下载进 `<installed>/<id>/cover.png` 的新封面也显示不出来；现在安装成功即丢掉该 id 的缓存。②**渲染层每个窗口另有一份封面表，且只拉「还没有封面」的条目** —— 装、卸、手动刷新目录都不会重取，只清主进程那份仍然没用；现在装 / 卸只丢受影响的那一条，手动「刷新目录」丢全部（用户按这个按钮就是要重新去远端拿一遍）。③**「已安装优先用本地」会把占位图一直用下去** —— 这个分支是为了断网也能看封面，但在**封面更新之前装过**的每一条，本地留着的都是那张 68 字节占位图，**即使联网、即使重启也永远显示不出来**；现在本地小于 2KB 就当作占位图、回远端取（远端失败再回落本地，断网路径不变）。
- **修复 · 设置里换了市场源却不生效**：`resetWorkflowMarketCache()` 的注释一直写着「设置里改了源地址后清缓存」，但**全仓库没有任何调用点**（死导出）—— 于是换源之后内存里还是旧源的目录与封面，看起来像「地址改了却没起作用」。现在改源即清（比对保存前后的值，只在该清时清）。
- **说明（发版提示）**：本版改动在主进程（市场服务与 IPC），升级后请**重启应用**；只刷新页面不足以生效。已经在 7.2.0 上、又急着看封面的，先手动重启一次应用即可 —— 封面本身早在 7.2.0 时就已随市场更新（15 条官方封面已从 1×1 占位图换成 800×450 的真图）。

## [7.2.0] — 2026-10-07

7.2.0 功能版：**插件市场搬出了设置页，有了自己的窗口**，并在这个窗口里长出真正的**远端工作流市场** —— 市场的「扩展」页签换成「工作流」，内容从 `ai-art-engine-workflow` 仓库拉取（主源不通自动降级 Gitee 镜像），15 条官方工作流由内置创作预设导出，第三方也能从画布右键直接导出发布。同时工作流市场长出了**工作流携带 dsh 技能包**这条链路（含安装前校验与卸载连带删技能），以及配套的**脚本同意流与运行时审批应答器** —— 此前 dsh 的审批策略是 `ask`，而应用没有实现应答器，于是所有需要审批的操作**失败即关闭**，Agent 只能反复撞墙。AI 对话这一侧补齐了工作流的入口与引用块、会话管理，画布右键多了「导出为市场工作流」，另外解掉了图编辑器的一个自锁死循环。

- **新增 · 插件市场独立窗口，MCP / 技能 / 扩展从设置页迁出**：设置页原先把这三块塞在同一个浮层里，与模型、对象存储等**应用配置**混在一起；而它们本质上是「已装了什么能力」的清单，还需要一边看主界面一边调（对齐 MCP 端点、翻技能目录）。现在它们是**独立系统窗口**：能与主界面并排摆放、单例（已开着只聚焦），分类页签带数量角标，卡片式清单。设置页**不放**跳转入口 —— 同一功能两处 UI 正是这个仓库反复踩过的「两处口径不一致」的坑；随之内联死掉的 MCP / Blender 逻辑（约 260 行模板 + 115 行脚本）与孤儿组件 `SkillsPanel.vue` 一并删除。市场是独立窗口，它保存设置后主窗口必须知道（编辑器偏好与生成模型下拉都是**按窗口缓存**的），因此补了 `settings:updated` 广播；`setSettings` 是整对象替换，市场只把 `blenderMcp` 合并进「先 `getSettings()` 读回的最新设置」再写回，直接提交本地表单会覆盖另一个窗口刚改的模型 / 主题。
- **新增 · MCP 页签可添加第三方 MCP 服务，一律经应用中转而不是让 dsh 直连**：本应用**自己就是 MCP 服务端**（`/mcp` 暴露 72 个工具给 Claude Code / Codex），所以这是反过来的那一半 —— 让应用内的 AI 对话去消费外部服务。添加时**先预检，连不上就不保存**：存一条连不上的配置，用户只会在下次对话里发现「工具没出现」，而真正的原因（地址错 / 401 / 命令不存在）只有这一层才知道。落盘后成为一张与内建两条并列的卡片，可展开编辑、测试连接、删除；HTTP 与 stdio 两种接入（HTTP 应答同时接受 JSON 与 `text/event-stream` 单帧，stdio 用 readline 按行切 —— 手写缓冲是这类实现最经典的丢消息点）。**不直连是为了护栏留在应用侧**：dsh 每轮的 `X-AIArt-Mode` 只有本应用端点看得见，直连时模式收窄形同虚设；外部工具名可能与本应用 72 个工具**重名**，中转时统一加 `<serverId>__` 前缀；第三方工具的副作用等级无从得知，未知名字一律归 **write**（Ask 全禁、Plan 未确认前不放行）。
- **新增 · 添加 MCP 服务改为参数对话框，不再占用列表空间**：内联表单有 5–6 项还会随接入方式切换字段，展开时把整个列表推下去；它夹在分类页签与卡片网格之间，**观感上像筛选区**，关掉后布局回弹、用户在滚动位置来回跳。现在与任务列表 / 执行日志用同一套窗口外壳（`StudioFloatingWindow`），关掉就干净了。校验与预检收进对话框并抽成**纯函数**（对话框不碰设置写入 —— `setSettings` 是整对象替换，只有持有完整设置的父级能写）。
- **改进 · 市场窗口的样式、标题栏与外链行为向弹窗家族对齐**：原先市场是自带一套「大标题 + 胶囊页签 + 圆角卡片」的独立设计，与任务列表、执行日志不一致；标题栏原是**原生 + 自绘两层**（叠加标题栏要求窗口在创建时就 `titleBarStyle: 'hidden'`，创建后再设对已带原生标题栏的窗口**不报错、只是不生效**）。现在标题区 / 下划线式页签 / 卡片与按钮统一到弹窗配方，标题栏兼作拖动条并给系统按钮留位（不留位时右上角按钮会被系统按钮压住点不到）；「开发者文档」改由**系统浏览器**打开 —— 外链策略原先只装在主窗口上，市场是独立窗口，`window.open` 落到了 Electron 默认行为，在应用内又开了一个窗口；策略已收到 `windowOpenPolicy.ts` 一处供两个窗口共用，避免「新开窗口时漏了主窗口的某项配置」这类问题再次发生。顺带**去掉「网页市场」按钮**：它指向官网首页，却挂在一个叫「市场」的窗口上，**暗示存在一个可浏览 / 可下载插件的远端市场** —— 留一个点进去看不到插件的入口比没有更误导。
- **改进 · 技能卡显示可读标题与各自用途，搜索占位跟着页签走**：技能文件其实各不相同（每个 `.md` 都有 frontmatter `description` 与正文），而界面原先只拿到文件名与来源，于是标题是 `system-image` 这种 **id 风格**的名字主干、展开详情对所有技能都是同一句「该条目为只读展示…」—— **展开哪张都一样，等于没有详情**。现在标题走可读名、副标题显示用途，详情改成真正的键值对。搜索框原先一律写「搜索插件」，而它搜的是**当前页签**的内容（技能页签下看到「搜索插件」会让人以为要搜别处的东西），现在按页签给出具体搜索对象，并补上 `searchAria`（搜索框视觉上只有占位，**读屏器读不到 placeholder**）。
- **修复 · 市场里三处「与当前页签 / 与你的操作无关」的显示**：技能目录与模板库原先放在**页签判断之外**，切到 MCP / 扩展页签时底部照样出现两块技能专属内容 —— 这比「多显示了一点」更糟，无关段落会让人以为它属于当前分类；「空地址」与「地址非法」现在也各自有文案（原先前者缺文案，界面直接显示**键名本身** `marketplace.ext.missingUrl`：vue-i18n 只打一条 warn 然后回退，页面照常渲染、不报错、不白屏，肉眼极易漏过）；市场里两处确认改用应用自己的对话框（原先用 `window.confirm`，弹的是 Chromium 系统对话框，样式不跟主题走，在市场窗口里尤其突兀）。
- **新增 · 工作流市场：从 `ai-art-engine-workflow` 远端拉取目录**：市场的「扩展」页签换成「工作流」，`plugins` 分类整体移除。工作流在本应用里已是**可移植的受约束格式** `GraphPlan`，远端载荷直接复用该格式，元数据（id / 标题 / 简介 / 封面 / 作者 / 许可）包在外层 —— 往里塞元数据会污染它的参数白名单判断。首批 **15 条**由内置 15 个创作预设导出。**兼容性前置拦截**：旧版应用拿到引用新节点类型的工作流会**物化出残图**，因此缺依赖默认**拒绝安装**（`acceptMissingTypes` 是显式逃生门），而不是靠物化器的 warnings 事后兜底。安装落盘是**原子**的：先写暂存目录、校验通过再 rename；更新时旧版本先挪到 `.old` 再换入，换入失败会挪回 —— 任何失败都不留半成品，「装一半」比不装更难查。
- **新增 · 主源不通自动降级 Gitee 镜像，每次打开市场强制刷新**：`raw.githubusercontent.com` 在部分网络下不可达，而「市场打不开」对用户来说和「市场是空的」没有区别。留空数据源时按**官方主源 → Gitee 镜像**依次尝试（配置里可以填一个或多个地址，显式配置时**只**用配置的地址，不偷偷混入官方源）；**bundle 与封面必须与索引同源**，否则会出现「索引从镜像读到、点安装却回头去打已经不通的主源」这种难查的失败。降级到镜像时界面明确说明「主源不可达，已切换到镜像」—— 用户有权知道数据从哪来。每次开窗强制刷新（`force` 绕过 1h TTL），持续往仓库推新内容的人不必等缓存过期；首屏不再显示「共 0 个工作流」（这个数字会被当成「市场是空的」，真实发生过），刷新失败也不再拿错误顶掉手上有旧内容的列表。
- **修复 · 备用源的缓存没有按源隔离（恰好在唯一该生效的场景下失效）**：所有源共用一个 `catalog.json`，而内存 memo 是按 URL 分的 —— 于是「镜像成功写入共享缓存 → 之后主源失败读到的是镜像的内容 → 应用显示离线并**再也不会去试镜像**」。备用源失效的症状是「看起来在工作」（有内容、只是标了离线），极难察觉；现在缓存按源指纹分文件，并与「新鲜 > 过期 > 失败」的取值顺序一起钉住。另外主进程现在会为这条横跨「远端 → 解析 → 依赖判定 → IPC → 卡片」的链路打一行摘要（URL / entries / dropped / stale / 已注册节点类型数）—— 界面上的「0 个工作流」从界面看不出断在哪一层。
- **修复 · 目录响应形状与契约不符，界面永远显示「0 个工作流」**：服务返回的是**嵌套**形状 `{ ok, catalog: { entries … } }`，而 IPC 契约声明的是顶层 `entries`，渲染层按契约读 → `undefined` → `?? []` → 0 条；主进程日志打在 `return` 之前，照实报了 15 条，**反而把注意力引向了错误的方向**。类型检查也拦不住：`handle()` 是泛型 `<T>`、`invoke` 返回 `any`，服务端与契约之间没有任何约束。现在服务端与契约**共用同一个类型**（删掉那份会漂移的第二定义），**形状漂移变成编译错误**，不再依赖人去比对两个文件。
- **改进 · 工作流卡片上的安装 / 卸载 / 详情，去掉「使用」**：这三个是工作流卡最常见的动作，藏在详情里等于每次操作都要多点一下；但**只留一处** —— 两个位置各有一套会让「界面显示的状态」与「实际能点的」出现分叉（更新完一个、另一个还停在旧文案）。「使用」按钮则整体去掉：市场只负责**装到本机**，用工作流发生在 AI 对话里（那里才有「要做哪条、还要补什么要求」的上下文），卡片下补一句指引，否则用户会停在「装了之后呢」。
- **新增 · 工作流可携带 dsh 技能包（workflow + skill）**：`plan` 是静态图，表达不了循环、条件分支、以及「先看结果再决定下一步」这类判断，应用的 AI 对话 Agent 才是这些的出口 —— `skill/` 就是**绑定到这条工作流给 Agent 的操作手册**。仓库侧格式为目录形态 `skill/SKILL.md`；因为 raw 没有目录列表 API，**文件清单只能由仓库脚本从磁盘派生**（手写必然漂移）。技能与工作流**同生共死**：技能装失败就把工作流本体一并卸掉并报错 —— 卡片写着「含技能」而技能没落地，等于界面在骗人。卸载按记账里记着的技能名删，且**必须是目录才删**，绝不按前缀批量删（用户可能自建同名技能）。
- **修复 · 工作流携带的技能包在安装与卸载两头的三个静默失败**：①`SKILL.md` **安装前必须校验** —— 读 dsh 源码确认它对不合法技能是**静默忽略**（只 `logger.warn` 就返回），不校验的话用户看到「安装成功」而 agent 那里什么都没有，这类静默能力缺失最难排查；现在 frontmatter 不合规即整次安装失败，并把**具体原因**带回界面。②`wf-` 前缀（与内置技能同目录、同 rank，不加前缀就会与内置重名）。③**卸载删不掉技能包**：`listInstalledWorkflows()` 是**读**函数却在对账后写盘，而卸载的顺序恰好踩中它（先删工作流目录 → 再取记录 → 对账发现目录没了、当场把空记录写回 → 紧接着拿到的技能名已是 `undefined`），于是返回 `ok`、界面显示「已卸载」，`$DSH_HOME/skills/wf-<id>/` 却还留在磁盘上 —— 同一个 bug 还会连带丢掉「脚本是怎么进来的」那段审计线索（`skillScripts` / `skillScriptsConsentAt`）。现在读函数只过滤不落盘，卸载改为先取记录再删目录，两道防线各自独立成立。
- **新增 · 技能包脚本的同意流：逐次明示同意才落盘**：技能包里的 `scripts/` 是「agent 可以在本机运行的代码」，因此安装前**逐条列出脚本路径**请用户确认，OK 才进下载列表（严格字面量 `=== true`，不做真值 coercion）、仍逐个过路径安全与体积校验；不同意也**照常安装**其余文件并明确告知「已安装（按你的选择未装脚本）」。同意记录进记账（含时间）以便审计。**每次安装都问、不记同意** —— 没有「总是允许」。
- **新增 · 运行时审批应答器：越出沙箱的操作由真人点一次同意**：此前 dsh 的策略是 `ask`，而应用没有实现应答器，于是所有需要审批的操作**失败即关闭**，Agent 只能撞墙。现在生成一个 dsh 插件挂到 `--patch`（`id: aiart-approval`），通道复用 `ask_user_question` 那套（stdout 一行标记 JSON + 回答文件轮询），对话面板里出现授权卡：工具名 + dsh 给的原因，只有「**允许一次 / 拒绝**」，并写明授权是**一次性**的。**没有碰策略**：`DSH_PERMISSION_MODE` 在 `src/` 里零出现，dsh 继续按 `policy: ask` 组装。核心是**失败即关闭** —— 只有应用亲笔写下的 `allow-once` 才放行，标记送不出去 / 回答文件 5 分钟不来 / 读得动但不认识 / 任何异常逃逸全部收敛到「工具调用失败」；发给渲染层的视图**剥掉回答文件路径**（界面拿不到路径就伪造不了放行）。
- **新增 · AI 对话的工作流入口，插入的是引用块（胶囊）**：工具按钮点开**已安装工作流**面板（每次打开都重拉，刚在市场装完就能看到），选中即把引用插入输入框；入口同一条路径也在 `/workflow` 斜杠指令里（复用同一个面板与同一个插入函数，不另造数据源，因此不会出现「从斜杠进和从按钮进行为不一样」）。插入的是**引用而不是执行**（用户还要补自己的要求再发送），外观是图标 + 标题的胶囊、悬停可见 id 与简介，但**送给模型的文本一个字都没变**（完整引用含 id 存在引用块的 `dataset` 上，序列化时原样取出）—— Agent 靠 id 精确复现那条工作流，id 一旦丢了它会改去「重新规划一个差不多的」，而**界面上看不出任何异常**。配套补了两个 Agent 工具：`workflow_list_installed`（列出已装的，与内置模板 presets 明确区分）与 `workflow_use_installed`（按 id 读回**已装的那一份**走既有落盘链路，**不调用文本模型**）。包损坏的条目原本仍可点、点下去会插入一句 Agent 根本用不了的引用，用户发了消息才发现不对；现在提前返回不插入，卡片本身已把原因写在简介位置。
- **改进 · 会话管理与工具栏收在一处**：会话下拉 / 新建 / 删除一度挤在工具行里（工具按钮越多、会话标题被压得只剩几个字，因为那个下拉是 `flex: 1`，等于「越加按钮越难看」的放大器），一度又单独占一整行白费高度；现在并入「模型」那一行，宽度优先让给模型名（会话标题截断后还能猜出是哪个，**模型名截断会直接选错**）。「删除」改为会话列表**每一项后面的 ×**（原先只能删当前会话：要先切过去才能删，按下时也分不清删的是哪一个），触发器改为紧凑的「历史会话」按钮，当前标题移到面板顶部状态栏；新建会话改用 `+` 图标（顺带修掉它**从来没有拿到任何样式**、一直是浏览器默认按钮外观的问题）。技能 / 工作流触发器只显示图标（无可见文字，因此 `title` 与 `aria-label` 两条都补了 —— 只留 title 的话读屏只会念「按钮」）。上下文用量环移到 `@`（引用资产）左边 —— 两者都在回答「这条消息会带什么上下文」；并与 `@` 包成**同一个 `flex: none` 单元**，否则面板被拖窄时两者会各自换行分家。
- **改进 · 两处入口归位**：「一键工作流」从顶栏移到工作区「新建」列表的**第一位**（它是最省事的起步路径，也与手册把它当首要入口的说法一致）；插件市场按钮从工作室工具栏移到**顶栏、设置左边** —— 它原先挂在工具栏里，于是**只有开了工程才够得着**，但市场与设置一样是**应用级**入口。
- **修复 · 安装工作流时抛 `An object could not be cloned`，每次安装都走不通**：Electron IPC 的结构化克隆不接受 **Vue 的响应式代理** —— 索引条目经 IPC 到渲染层后被 Vue 变成深层响应式代理，安装时又把 `card.skill` 原样塞回 `invoke`，于是抛 `DataCloneError`。而技能字段是随工作流市场一起加的、15 条工作流**全都带技能**，所以**每一次安装 / 重新安装都在抛**，请求根本没到主进程 —— 这很可能就是「点击安装没反应」的真正原因。现在改为**逐字段白名单**重建纯数据（比 `JSON.parse(JSON.stringify(…))` 好在字段改名时编译器会报错、不会静默丢键；索引是远端内容，多带的字段在过界时就被丢掉），另外两处只做了**浅**拷贝、`headers` / `env` 仍是代理的地方也一并改掉（添加或删除外部 MCP 服务时会踩同一个坑）。
- **修复 · 安装按钮静默失效（点击没反应、也没有提示）**：渲染层有三处会把点击吞掉 —— 任意一张卡在装时**其它所有卡**的安装按钮都静默失效（而「在装」最坏要持续到安装后重新拉目录跑完，依次试每个市场源、各自超时）；两个确认框在 `try` **之外**（弹窗一旦被宿主拒绝而抛错，异常直接从 async 事件处理器逃出去：按钮不变、没有任何提示、连「安装中」都没设上）；刷新慢时把按钮长时间锁在「安装中…」。现在只挡同一张卡、确认框移进 `try`、刷新失败单独处理（主进程确实装好了，失败的只是列表刷新）。
- **修复 · 安装 / 卸载会点亮「刷新目录」按钮；确认弹窗不再用系统原生对话框**：安装完要重新拉一次目录（让卡片变成「已安装」），而那一步**无条件**点亮了刷新按钮的状态 —— 于是后台刷新借用了「用户按了刷新」的状态表达，看起来像「点安装触发了刷新」，还把进度显示错到了另一个按钮上。现在后台刷新走静默路径（用户手动点「刷新目录」仍然该转就转），并且这张卡会一直显示「安装中…」直到列表真的更新完 —— **安装的进度由安装按钮表达**。市场里的确认弹窗（卸载工作流、删除外部 MCP 服务、安装时缺依赖、含脚本的技能同意）统一改用应用自己的 `promptConfirm`，与其它对话框完全一致。
- **修复 · 图编辑器打开时 Agent 也能远程编辑（解掉一个自锁死循环）**：`task_run` 会**自动打开**该资产的图编辑器（把运行状态实时画在画布上），而 `graph_edit` 原先在「编辑器已打开」时一律拒绝并让用户先关掉编辑器 —— 于是 Agent 跑一次工作流 → 应用自己弹出编辑器 → Agent 随后的编辑全部失败，用户什么都没做却被应用自己弹出的窗口挡住。拒绝的本意是防「互相覆盖」（store 里那份图可能落后于编辑器），现在改为在**编辑器实时文档**上叠加改动并整图写回（保留用户视口）、等落盘完成再回报，那个理由不再成立。`graph_icon_refine` 与骨骼导出**没有**一起放开 —— 它们依赖的是 `graphJson` 里没有的编辑器状态，情况不同。
- **文档 · 补上插件市场文档与官网开发者文档**：市场此前在官方文档里**一次都没出现过**（README / 手册 / 快速上手对「市场」零命中），而它已经是主入口之一。新增 `docs/MARKETPLACE.md`（面向往市场发布内容的人，只讲客户端契约：内容托管在哪、技能清单为何只能派生、`wf-` 前缀、原子性与回滚、安装前校验、脚本同意流与运行时审批、常见退回原因），官网新增《插件市场开发者文档》中英两页，导航栏「**下载**」左边加入口（20 个页面 × 桌面 / 移动两个导航块），并补上站内搜索与 `sitemap.xml` 登记（不补的话**跨页搜索搜不到**新文档）。随文档一并更正了「设置 → 自定义技能」这条**早就过时**的路径（那三块已迁进市场），但**没动历史记录** —— CHANGELOG 与 ROADMAP 里的同类表述是当时的事实，改掉等于篡改历史。顺带修掉英文版 MCP 指南的导航**整条指向中文页**（英文读者点导航会被送去中文页，是实打实的坏链）。
- **构建 · 官方工作流的 `plan` 改为从内置预设导出 + CI 平价校验**：官方那 15 条市场的 `plan` 与应用 `getAiWorkflowPresetPlan()` 是**同一张图的两份拷贝**，实测逐字段完全相同 —— 说明是人手同步过来的，而**两侧都没有任何守卫**（应用测试读不到市场仓库，市场校验器不认识应用预设）。失败形态很难查：内置「一键工作流」与市场装出来的会**同名同版本、却是两张不同的图**，两边都不报错，用户只会以为模型不稳定。现在 `plan` 与派生字段 `requires.nodeTypes` 由 `npm run export:market` 从预设生成、CI 用 `check:market-plans` 拉市场仓库核对平价（只改一边就红），定点替换只写这两个字段，手写字段与排版一个字节都不碰。
- **新增 · 画布右键「导出为市场工作流」，第三方不用再手写 `plan`**：`plan` 一直是市场里唯一需要「手写一张图」的东西，而**导出方向**在代码里根本不存在（只有反过来的 plan → 文档）。现在画布右键 → 元数据表单 → 主进程把**当前图**写成 `<自选市场仓库>/workflows/<id>/{workflow.json, cover.png}`。口径与图编辑 / 物化器**完全同源**：节点类型走同一份白名单，参数只留节点类型声明过的，因此运行时写回字段（`generatedImages` / `animGifRelativePath` / `episodeReviewStatus` …）与工程内资产的 GUID 引用被自然滤掉 —— 不靠一份必然会漏的黑名单。内置预设占用的市场 id **拒绝导出**并说清原因（两条来源会让同一个 id 出现「同名同版本却是两张不同的图」）。只写所选仓库的 `workflows/<id>/`，两级路径校验，目录里没有 `workflows/` 直接拒绝并说明该选哪一层。
- **说明（重要）**：技能包脚本的同意流与运行时审批只覆盖**打过 patch 的常驻 worker**路径；npx / one-shot 回退路径没有应答器，维持原来的**失败即关闭**。审批卡是**对话内联卡**（与提问卡同槽），不是独立模态窗；当前 dsh 版本的审批事件没有 `displayReason` 字段，卡片显示的是 `reason`。「点允许一次 → 真的跑起一条升级后的命令」这条端到端路径**没有验证过**（需要可用的模型 API key），验到「插件能挂载、`policy: ask` 组装正确」为止 —— 建议升级后自己装一条带脚本的技能、触发一次升级请求各点一次。「导出为市场工作流」写的是本地目录：目标已存在需显式确认覆盖，封面必填。
- **说明（发版提示）**：本版改动多处涉及主进程（新窗口与 IPC、市场服务与缓存、dsh 插件与审批通道、系统提示），升级后请**重启应用**；只刷新页面不足以生效。

## [7.1.3] — 2026-10-06

7.1.3 补丁版：把**空间世界的身份与附件**落进资产记录。此前 `world_id` 与两份附件（`.spz` 高斯泼溅 / 360 全景）**只存在于图的节点参数**（运行态），资产记录里什么都没有 —— 于是重启应用后「空间世界导出」拿不到 `world_id`，**再也导不出网格**；泼溅与全景留在 `Cache/`，既不是资产库资产、也没有任何记录说明它们属于哪个世界。

- **修复 · 世界的 `world_id` 只活在运行态，重启后再也导不出网格**：`videoJobService` 回写图节点时只写 `previewRelativePath`，`spatialWorldId` 与 `spatialWorldExtras` 从未落进资产记录（实测某世界资产的 `genParams` 只有 `transform` 与 `color`）。而「空间世界导出」端点**只认 `world_id`** —— 这是实打实的功能丢失。现在两份字段在**附件下载完成时**写回主产物资产的 `genParams`，写前**重读最新资产**（任务期间它可能被改名 / 移动 / 保存进资产库）。
- **修复 · 保存到资产库时泼溅与全景不跟着走**：泼溅才是那个世界的漫游形态，却留在 `Cache/Models/` —— 缓存被清理或换一台机器打开工程后，这个「可漫游世界」就只剩网格了。现在世界产物入库时，附件会**一并复制进同一个库文件夹、各自登记为资产**（`.spz` → 模型资产 / 全景 → 图片资产），并把**关联关系**写回主产物。源文件不在时保留原路径记录（用户至少知道它本该在哪），且**不回滚主产物入库**（与"附加产物失败不丢主产物"同一口径）。
- **改进 · 世界身份与附件收成单一来源**：新增 `@shared/spatialWorldMeta`，节点参数与资产 `genParams` 共用同一组键名与形状（`mergeSpatialWorldMeta` 只写有值字段 —— 附件下载失败不会抹掉上一次已记录的路径；读取助手丢掉脏条目）。世界 id 与附件的找回支持**按资产 id 或相对路径**从任务记录里回查。
- **构建 · 打断 `projectService` ↔ `videoJobService` 的循环依赖**：前者需要读后者的任务记录，而后者本就依赖前者（读工程、登记资产）。改为**注册式注入**（前者暴露 `setWorldMetaJobResolver`，后者在自身定义完成后注册），并把「不得反向 import」写进测试防回归。
- **说明（重要）**：本次改动**无法追溯补救已经生成的世界** —— 它们的 `world_id` 与附件从未落盘，需**重新生成**才会享受新逻辑。手动把 `Cache/Models/` 里的 `.spz` / `.png` 存进资产库可以保住文件，但**关系与 `world_id` 找不回来**，那些旧世界依旧无法再导出网格。
- **说明（发版提示）**：本版改动在**主进程**，升级后请**重启应用**。

## [7.1.2] — 2026-10-06

7.1.2：**把「图里能做到的事」补到 AI 对话的工具层**，并修一批**能力早就有、但某个入口的判据没跟上**导致的"功能像是不存在"。MCP 工具从 61 个补到 72 个 —— 此前 Agent 能生成 3D 却完全不能加工它、能生成世界却拿不到网格、能生成音效却只能去调语音合成。

- **新增 · 音效与多说话人对话接入 MCP**：`generate_sound_effect`（ElevenLabs `POST /v1/sound-generation`，落 `Cache/Sfx`，含「可无缝循环」/ 期望时长 0.5–30 / 提示词影响力 0–1）与 `generate_dialogue`（`POST /v1/text-to-dialogue`，一段「说话人: 台词」**一次合成**，缺音色会点名第几段、哪个说话人）。此前这两个节点只有图节点可走，Agent 想生成音效只能"建节点再跑图"。数值**不在工具层重复夹紧**：适配器 `buildElevenSoundRequest` 是唯一夹紧点，两处各夹一次只会让规则有机会漂移。
- **新增 · 空间世界导出接入 MCP（`export_spatial_world`）**：这是**世界的唯一出口** —— 世界端口严格同类型、不隐式兼容 `model`，不导出就拿不到可编排网格。`mesh`（默认，HQ 网格并登记模型资产，可选带贴图 / 顶点色）或 `splats`（PLY，落在世界同目录同名文件、不登记资产）。世界 id 可取 `generate_world` 的返回值，也可用世界资产 id 反查历史记录（生成本身已花过积分，不该逼用户重生成）。描述里写明**单独计费**与 mesh **最长约 1 小时、限速 4 次/小时**，并点明"只想浏览不必导出"（世界自带的 `.spz` 已能直接看）。
- **新增 · 3D 加工接入 MCP（`rig_model3d` / `segment_model3d` / `post_process_model3d` / `list_model3d_animations`）**：与 IPC 通道同构，而不是把 10 个节点摊成 10 个工具。绑骨（**只有 Meshy / Tripo 提供**，回传 `taskId` 供下游重定向）、拆件（返回**部件名清单**供补全点名；`mesh` / `smart` 两种模式，**两套粒度枚举不通用**：网格 `simple/balanced/detailed`、智能 `coarse/medium/fine`）、加工（按 `op` 分流 6 类：`rigCheck` 免费且**无产物**、`retopology`、`meshComplete`、`retarget`、`convert`、`texture`；能力按供应商矩阵过滤，Tripo 8 项 / Meshy 5 项）、动作库（只读）。源模型给 `assetId`（工程内文件**需要先配对象存储**才能换成公网 URL）或 `modelUrl`（不需要）——这条差别是实打实的配置成本，工具描述里写明了。
- **新增 · 视频帧操作接入 MCP（抽帧 / 取帧看画面 / 关键帧 / 打点）**：`grab_video_frames` 按时间点取画面并**随响应回给客户端**（走既有的 `mcpImages` 约定，与 `timeline_preview` / `render_svg` 一致），这是 Agent 做视觉判断的正路 —— 甄别时间段发生了什么、找可用镜头、印证字幕与画面对不对得上；`extract_video_frames` 均匀抽帧并**落盘**（要可复用的图片文件）；`detect_video_keyframes` 列关键帧时间点（ffprobe 级，不逐帧解码）；`analyze_video_beats` 逐帧检测人 / 物出现的时间段并写回资产。画面**一次最多回 6 张**，超出会丢弃并**说明**"剩余时间点请分批再取"——静默截断会让 Agent 以为看到的就是全部。
- **修复 · 对话产物卡看不见世界生成的高斯泼溅（两层原因）**：**第一层**，3D 产物在运行态里是 `kind: 'asset'`，而收集"这轮该出卡的产物"的 `mediaPathOf` **没有 `asset` 分支** → 落到 `default` 返回 undefined，3D 产物**连一条路径都不回报**（既不显示预览、也不显示路径文本），导演台 / 世界模型 / 3D 加工全受影响。**第二层**，产物卡的预览类型只按 `['glb','gltf']` 判断，而 `.ply` / `.spz` 落成纯文本 —— 尽管 `ModelPreview` 明明能把泼溅交给 Spark 渲染。修完两层后，**世界卡的代表取泼溅而不是网格**（网格 GLB 先落盘、泼溅后补，按"首个当代表"永远看到白模，看不出生成结果）；对话里直接生成世界时，泼溅与 360 全景经新增的 `relatedPaths` **折叠进同一张卡**而不是各出一张。
- **修复 · 「生成一段雨声」被调成了文本转语音**：`generate_speech` 把描述**念**了出来（产出语音而不是音效，而且照样计费）。工具当时是存在的 —— 问题在**区分度**：两个工具的说明各说各话、谁都没点名对方，而系统提示里的生成工具枚举 `(generate_image / generate_video / generate_speech / generate_music / …)` **恰好漏掉音效**，等于固化"要音频 → 语音合成"。现在两处互相点名并写明**用错的代价**，系统提示新增一条按"音频是什么"分流的规则（台词 → 语音合成；环境音 / 拟音 / 非人声 → 音效；对白 → 对话；音乐 → BGM）。
- **修复 · 3D 导演台接了 GLB 却什么都不显示**：候选解析的兜底分支写的是 `assetType === 'model'`，但 **3D 生成节点的 `assetType` 是 `'model3d'`**（只有加工节点才是 `model`），而同一个函数在取值判断里是接受 `'model3d'` 的 —— 两处口径不一致。后果是上游节点的**运行态没留住**（重开工程、运行态被清）时三条取值路径全落空，舞台上一个物体都没有。这段解析已抽成**纯函数**（原先内联在依赖 three.js 的组件里，测试跑不起来，所以这个口径不一致一直没被发现）。
- **改进 · 模型口接不上时给出可见原因**：此前 `createModelObject` 有**两条静默 `return null`**（资产不在库且没有文件路径 / 动画·姿势资产不能当网格放），加上"上游没产出候选"共三种失败都无提示，用户只看到一个空的导演台，无从判断该去资产库确认还是上游压根没生成。现在三种原因分开报（提示压在视口内下方 —— 画面本来就是空的，用户不会去看底栏），判定复用 `@shared/domain` 的既有函数而不是再解析一遍。
- **改进 · 产物卡左上角显示资产类型徽标**：只看画面不容易分清拿到的是网格、高斯泼溅还是图片。判据从扩展名派生而不是读资产记录 —— `ChatMsg` 的资产分支本就没有类型字段、旧会话历史也没存，走扩展名才能让**刷新后的历史卡也显示徽标**。3D **区分网格与泼溅**：两者登记的都是 `model` 资产，但一个是可进 DCC 的网格、一个只能在 Spark 里看，用同一个「模型」标签会让人以为拿到的是能直接用的网格。
- **改进 · 媒体扩展名清单收成单一来源**：同一个文件格式在不同入口被当成不同东西**已经出过四次**（对话预览、模型导入器、资产编辑器、对话扫盘白名单 —— 最后那处的注释还写着"与预览白名单一致"，实际早已漂移）。现在图片 / 视频 / 声音 / 模型的扩展名都收在 `@shared/mediaFileExtensions`，并有测试盯着"能预览就必须扫得出"，任何一边漏了都会红。
- **修复 · 两处入口漏掉模型格式**：编辑器的模型导入器扩展名不含泼溅（`.spz` / `.ply` 不出现在文件选择里）；**资产编辑器对模型资产会落到 `default` 分支**，文件选择器里一个模型格式都没有（`['png','jpg','mp4','mp3','txt','md']`）。
- **修复 · 对话产物卡的扩展名判据漂移**：`ChatAssetPreview` 自写一份扩展名清单，与 `ModelPreview` 实际支持的格式不一致；改为派生自共享清单（组件依赖 three.js、测不了，判据已抽成纯函数）。
- **文档**：`docs/MCP.md` 的工具索引与内容生成表补齐 11 个新工具（含落盘目录、前置条件与计费/耗时提醒）；官网手册中英修正 ElevenLabs 段（原文还写着"仅声音页签"，音乐已独立成页签）、补上音效与音乐页签、修掉两处与实现不符的旧描述；README 中英补齐提供商一览与导演台操控说明的现状。
- **测试**：新增 `mcpVoiceTools`、`mcpWorldExport`、`mcpModel3dTools`、`mcpVideoFrameTools`、`directorIncomingModel`、`directorIncomingModelNotice`、`chatSplatPreview`、`mediaFileExtensions`、`harnessPersonaYaml` 等测试文件；全量从 3427 例增至 **3619 例**（429 个文件）。
- **说明（发版提示）**：本版改动同时涉及**主进程与系统提示**（MCP 工具层、Agent 的人格提示按内容哈希在启动时重建），**升级后请重启应用**；只刷新页面不足以生效。

## [7.1.1] — 2026-10-06

7.1.1 补丁版：修掉一个**配好了 ElevenLabs 却被告知"没配"**的故障 —— 音效节点的提供商解析按「音频模态」挑人，而不是按「谁会做音效」。

- **修复 · 音效节点报「当前模型提供商不支持音效生成」（即使已配 ElevenLabs）**：解析用的是通用 `resolveActiveProvider('audio', …)`，它的候选条件是「这家在 audio 桶里勾了模型」—— **完全没检查这家会不会做音效**。于是只要你在「声音」页签勾过任何 TTS 模型（OpenAI / MiniMax / 方舟都算），它就会选中一家**不会做音效**的，然后才在适配器那层报「不支持」；而那句错误文案还让人以为要去配 ElevenLabs，排查方向整个被带偏。现在改为**按能力解析**：`@shared/modelProvider` 新增 `supportsSoundEffect`（与 `supportsAudioModality` / `supportsMusicModality` 同规格 —— 有 TTS 不等于有音效端点），主进程按它筛候选；节点上若残留了不会做音效的实例 id，会退回能做的那家而不是报错。同时**不再要求「勾选模型」**：音效只用到提供商实例，你完全可能在「声音」页签一个都没勾。渲染层那份重复的能力判断也改为转发共享层，避免两边再次走偏。

## [7.1.0] — 2026-10-05

7.1.0：**声音与音乐彻底分家**，并补齐一整条音频创作链。音乐以前借用「音频」模态（而音频是语音合成），于是声音节点的模型下拉里会冒出 `music_v2_5` 这种不能合成的模型；现在音乐是独立模态，节点、模型、落盘目录各归各位。同时接入 **ElevenLabs**（语音合成 / 多说话人对话 / 音效生成 / 音乐生成 / 语音转文字）与 **OpenAI、OpenRouter 的语音合成**，新增**世界模型**（空间世界生成 → 导出 → 接导演台）与**「图片变换」**节点，导演台 3D 视口的操控灵敏度也终于可调。

- **新增 · ElevenLabs 提供商（语音合成 / 多说话人对话 / 音效生成 / 音乐生成）**：走官方 SDK `@elevenlabs/elevenlabs-js`，不再自写 HTTP 层（查询串、错误体、二进制响应都交给 SDK，少一层自维护的解析）。四个能力各有独立端点：语音合成 `/v1/text-to-speech/{voice_id}`、多说话人对话 `/v1/text-to-dialogue`、音效生成 `/v1/sound-generation`、音乐 `/v1/music`；设置里的「声音」页签列出它的全部 TTS 模型。**重试次数强制归零**（生成类端点按次计费，SDK 默认重试 2 次会把一次点击变成三次扣费）。
- **新增 · 多说话人对话节点（`asset.dialogue`）**：一次合成整段对白，语气比逐句拼接连贯。指令框按行写 `说话人: 台词`（中英文冒号都认），没有冒号的行沿用上一段的说话人（旁白 / 连续独白）；Inspector 里为每位说话人绑定音色，未绑定的回退节点默认音色。缺音色会**点名是第几段、哪个说话人**，不会静默用错音色。
- **新增 · 音效节点（`asset.sfx`）**：走**专用音效端点**，描述的是声音本身（「雨落在铁皮屋顶上」）而不是台词。Inspector 给「可无缝循环」（环境音常用）、「期望时长」（规范范围 0.5–30 秒）、「提示词影响力」（0–1，默认 0.3），落盘 `Cache/Sfx`。该端点的模型是唯一取值（`eleven_text_to_sound_v2`），所以卡片上的下拉实际在选**用哪个提供商实例**。
- **新增 · 「音乐」成为独立模态**：设置页「音乐」页签与「声音」页签分开，节点下拉各读各的 —— 音乐下拉不会出现 TTS 模型，反之亦然。支持 **OpenRouter（Google Lyria 3）**、**ElevenLabs（`music_v2_5` 等）**、**MiniMax（`music-3.0` / `music-2.6`）**、**通义千问 · 百炼（`fun-music-v1` / preview）**。升级前把音乐模型勾在「声音」页签的旧设置会**自动迁移**（保留原样不清除，免得万一那是你特意勾的而变成不可选）。
- **新增 · 音乐生成节点（`asset.music`）**：只吃文本（编曲描述 + 可选歌词），**不吃音色** —— 所以这个节点的 Inspector 里没有「角色音色」（那是个选了不生效的下拉）。「纯音乐（无人声）」开关与歌词输入支持 `[Intro]` / `[Verse]` 等结构标签，落盘 `Cache/Music`。**端口不复用声音节点的**：声音节点带 `in-image`（方舟声音设计要参考图），音乐端点不吃图，留着会让人以为能接图。
- **新增 · 世界模型的三个节点**：**空间世界生成**（`asset.spatialWorld`，World Labs Marble 四档：`marble-1.1` / `1.1-plus` 与上一代 `1.0` / `1.0-draft`；文本 / 1–4 张参考图 / 1 段参考视频，**同时给视频与图片时以视频为准**；全景判定、按原文、随机种子；本地参考**默认上传 World Labs 托管存储，不需要配置对象存储**；产物含 GLB 网格 + `*.spz` 高斯泼溅 + 360 全景图）、**空间世界导出**（`spatialWorld.export`，**必须经过它**才能把世界接给导演台 / 3D 加工 —— `spatialWorld` 端口严格同类型、不隐式兼容 `model`；默认出 HQ 网格 GLB 并按模型资产登记，可选带贴图 / 顶点色；另一模式出 PLY 泼溅落在世界同目录同名文件、不登记资产）、**世界元素提取 / 世界元素表格 / 世界元素生成**（`world.extract` / `world.table` / `world.gen`）。一键工作流新增**「世界模型」预设**（空间世界生成 → 导出 → 3D 导演台）。
- **新增 · 图片变换节点（`image.transform`）**：纯本地像素变换，**不调用任何模型**。双击进 dive 编辑器：拖拽平移、滚轮缩放、旋转滑杆与「±90°」、水平 / 垂直镜像，可选输出画幅与尺寸、空白填充（透明 / 白 / 黑），右侧实时预览。
- **新增 · OpenAI / OpenRouter 接入语音合成**：两者走 OpenAI 兼容的 `POST /audio/speech`，设置里新增「声音」页签。**不把 OpenAI 的音色名当通用默认值**发给第三方模型 —— 那会让第三方语音回 `speaker alloy not found in speaker_map`；模型不认识时宁可不发 voice 字段，让上游用自己的默认。
- **新增 · 导演台 3D 视口操控灵敏度可调**：飞行转向 / 飞行移动 / 环绕旋转 / 平移（含中键拖拽）/ 滚轮缩放五项。入口在**视口底部工具栏的浮层**里（点滑杆图标），拖动即时生效、停手 400ms 落盘，**默认值等于旧版写死的手感**（升级后不变）。滑块范围与读盘钳制共用同一份定义，避免"拖了没反应"。
- **新增 · ElevenLabs 语音转文字（`scribe_v2`）**：接到成片时间线的「配音转字幕」，把已有配音转成字幕。
- **新增 · 高斯泼溅渲染**：空间世界生成回来的 `*.spz` 泼溅在导演台、模型预览与缩略图里都能直接看（此前只有网格能预览），世界产物同时落 SPZ 与 360 全景图。
- **新增 · `generate_world` MCP 工具**：外部 Agent（Claude Code / Codex 等）可直接生成可漫游世界，异步轮询约 5 分钟。
- **改进 · 时间线的「生成音效」改走专用音效端点**：此前借用音乐端点（`generateMusic` + instrumental），描述会被当成编曲需求，出来的是配乐而不是音效。现在与音效节点同一条路（落盘 `Cache/Sfx`），模型选择器也改成"选提供商实例"。
- **改进 · 音乐节点的模型下拉改读 music 模态**：音乐节点沿用声音节点的 `instructionKind`，被映射成**音频**模态，于是下拉里列的是 `eleven_v3` 这类 TTS 模型。这类"变体节点被当成基础节点"的判定已收成单一事实来源（`generateNodeModality` / `usesVoiceProfile`）——对话 / 音效 / 音乐都是 `assetType === 'voice'` 的变体，只按 `assetType` 判必然认错。音效节点不适用这条修法：它的模型是唯一取值，选择器改成"选提供商实例"（见上一条）。
- **改进 · 声音节点的音色交互**：音色选择移到节点的指令面板；音色**必填且默认取列表第一个**（不再"可选"导致上游报错）；候选多时（实测某模型 97 个音色）**按应用语言优先排序**；**换模型后不再把上一个模型的音色发出去**（实测会回 `speaker ... not found in speaker_map`）；原生 select 与自绘箭头重复成两个三角的问题修掉。
- **改进 · 声音节点不再显示系统提示词**：TTS 的 input 就是"要被朗读的文本"，给模型的指令会被一并念出来；现在字段撤掉，且不再把系统提示词拼进朗读内容。
- **修复 · 音效节点会静默退回文本转语音**：缺音效能力时原本调 `executeVoiceGenerateNode`，于是把音效描述当台词念出来 —— 产出错误结果比直接失败更糟。现在明确报错。**根因还在第二层**：`engine.ts` 的 context 是**逐字段白名单**，`generateSoundEffect` 从没被转发进节点，所以节点始终认为自己没有该能力；两处一起修，并补了端到端会话测试（含"没注入时必须明确报错"的对照用例）。
- **修复 · 导演台参数会串回旧值**：`patchGenParamsWithNodeStage` 清孤儿舞台的判据把"图里没有导演台节点"当成了"拿不到图信息"，于是删掉 / 重建节点后旧舞台仍留在 `genParams` 里、被重建的同名节点**串回上一次的参数**。现在只要 `graphJson.nodes` 是数组就以它为准。
- **修复 · 设置页里 ElevenLabs / MiniMax / 百炼的音乐页签缺失**：那份"按 providerKind 的页签列表"是硬编码的，且对 ElevenLabs 提前 return，走不到按能力来源补 music 的兜底。现在页签 = 基准列表 + 按 `supportsAudioModality` / `supportsMusicModality` 合并，逻辑从组件提到共享模块并补了单测。
- **修复 · ElevenLabs 音乐目录拉取为空**：`GET /v1/models` 返回的是账号可用模型，**并不列举音乐模型**（音乐按 `model_id` 直接调 `/v1/music`）；而兜底只在"整条响应为空"时生效，于是只要账号里有 TTS，音乐那一类就被过滤成空且不再兜底。现在按**类别**兜底。
- **修复 · `gen:speech` IPC 回归**：图节点改调 `generateSpeechAsset`，不再报「语音合成未返回资产」。
- **修复 · 图编辑器的输入与焦点**：中文输入法组词期间不再回写宿主（第一个字母不再失效），点在编辑区内边距时第一下按键也能进焦点。
- **修复 · 二进制响应体的上游错误原因丢失**：语音合成返回 400 时看不到上游给的原因，现在原样带出。
- **构建 · 修 `check-pack-externals` 的误报**：外置依赖闭包遍历恒取顶层 `node_modules/<name>`，不看 Node 的嵌套解析，于是把 ElevenLabs SDK 内嵌的 `node-fetch@2.7.0` 当成顶层那份（dsh 的 v3.3.2，纯 ESM 且被 asar 排除），再顺着 v3 的链拖出 8.8 MB 的 `web-streams-polyfill`，报了一串不存在的冲突。改为按解析顺序遍历，顺带修掉一个**漏报**（旧写法只看一层依赖）—— 闭包从 10 个包变成 343 个包。
- **文档**：README 中英与官网手册中英补齐「声音」「音乐」「世界模型」三节节点说明与四条典型工作流；`docs/MCP.md` 补上一直没写的 `generate_world`；操控提示同步。

## [7.0.3] — 2026-10-04

7.0.3 补丁版：修好「背景换纯色换不干净」，并把「这次出图到底拿哪张当底图」变成可以自己选的开关；同时修掉一个自 7.0.0 起就存在的静默故障 —— **「AI 增强」与「预设」两个面板点不开**。

- **修复 · 恢复两个「点不开」的面板**：v2 重写时把 `aiErase`（AI 增强）与 `preset`（预设）从导轨数据源 `PORTRAIT_TOOL_GROUPS` 里删掉了，面板却仍按旧 id 渲染 —— 这两个面板自 7.0.0 起整组不可达：编辑器内的智能消除 / 换背景 / 妆容增强 / 超分、**版本栈底图选择**、**12 套内置预设与预设导入导出**全都点不到（v1 提交 `480517c` 里这两个条目在列表内，属重写时丢失）。现在导轨恢复 16 组，并加了回归锁：每个 `activeGroup === '<id>'` 都必须有导轨条目，导轨文案也必须齐全。
- **新增 · 本地强制清底（背景组「本地清底」，默认开）**：背景没换干净的真实原因是机制层面的 —— 换底属全局项，局部回贴会主动让位，出图完全由模型决定，而模型对**柔焦、低对比、边界模糊**的原背景容易判定成「内容」而保留（实测：其余部分已换成白底，左侧留了一大团粉色残留）；提示词只能提高概率。现在**纯色 / 渐变 / 证件照底色**出图后，用本机实例分割把人物蒙版**反相当作背景**：先铺满目标背景，再把人物按蒙版 alpha 叠回去 —— 蒙版之外一律是目标背景，必须干净；模型做好的发丝边缘因羽化带而保留。缺分割模型时跳过并记日志（`flat background skipped: …`），不想用时可在背景组关掉（`flat background off (switch)`）。
- **改进 · 背景换底把话写满 + 面板按做法显示字段**：纯色 / 渐变 / 按描述现在都明确「**人物轮廓以外的画面必须完全替换**，不得保留原背景的景物、纹理、渐变或投影」，负面提示词新增「背景残留原景物或纹理」，系统提示词「## 背景」中英同口径。面板侧：`背景色 / 渐变终点 / 背景描述 / 背景虚化 / 本地清底` 只在对应做法下显示，选「保留原背景」却填过值时面板会明说「你填的值当前不参与出图」——「改了背景色却没换模式」是线上最常见的误判。
- **新增 · 出图底图来源（面板底部、「图片模型」上方）**：新开关「**以上次出图结果为底继续精修**」（默认关，不随工具组切换消失）。优先级固定为：**显式选中的 AI 版本 > 上次出图产物 > 上游原图**；默认每点一次「保存并出图」都从上游原图重来，所以连点不会叠加、不会越修越糊；打开后才在上一版产物上接着修（反复叠加会累积劣化，批量时只有第一张用它）。日志会写 `base image: AI version (…)` / `base image: last output (chained)`，**没有这行就是用的上游原图**；开了开关却没有可用产物会写 `chain from last output requested but no usable baked image: using upstream`，不静默。
- **文档**：`docs/PORTRAIT.md` 新增「背景换底：三个容易看错的地方」与「出图底图：上游原图 / AI 版本 / 上次产物」（含优先级表、日志口径，以及「编辑器左侧显示的是当前输出，**不等于**出图底图」这条澄清）；工具组计数 14 → 16；README / 官网手册中英 / 短视频脚本同步。

## [7.0.2] — 2026-10-04

7.0.2 修复版：**修好人像处理「生成的图和原图尺寸不一致」**——节点此前只把尺寸档位与质量发给图片模型，没发画幅，模型便按自己的默认画幅出图（多数 1:1），竖幅人像修完变方图、构图也跟着变。现在画幅跟随原图，「输出尺寸 = 自动」按原图出图并**精确回贴到原图像素尺寸**。另一件是把供应商的「通用失败」从一句无从下手的兜底文案，变成带排查清单、并写清这次打到哪个网关的报错。

- **修复 · 人像处理出图尺寸与画幅**：人像处理的请求里原先只有 `resolution`（档位）与 `quality`，**没有 `aspectRatio`** —— 系统提示词里那句「取景与原片一致」只是文字约束，拦不住模型。现在按源图尺寸换算成**最近的标准画幅**（`1:1 / 4:3 / 3:4 / 3:2 / 2:3 / 16:9 / 9:16`，取 OpenAI / 方舟 / Gemini 三家都认的交集；下发 `4032:3024` 这种原始比会被适配器忽略、等于又回到默认画幅）。「输出尺寸 = **自动**」的语义明确为**跟随原图**：按源图最大边选一个恰好装得下的档（≤1024→1K、≤2048→2K、否则 4K），出图后由本地高质量插值**精确缩放回原图像素尺寸**；顺序是局部回贴 → 回贴原尺寸 → 证件照裁切（证件照有自己确定的输出尺寸）。显式选 `1K / 2K / 4K` 时**不改尺寸**，但画幅仍跟随原图。每次运行在运行日志留一行 `framing: 4:3 (源图尺寸) · output size auto -> 4K tier, then fit back to source size`，尺寸问题不用再靠猜。
- **改进 · 供应商「通用失败」的排查体验**：上游常回一段中英并列的兜底文案 ——「We're unable to generate a result… may be due to a content policy violation, invalid parameters, or an unknown issue／本次请求可能因内容违规、参数错误或其他未知原因，暂时无法生成结果」，把三种完全不同的原因并列抛出，而这是链路上唯一可见的信息（应用拿不到更细的错误码）。现在识别这一族文案并附上可照做的清单：① 参考图或提示词触发内容策略（**同一张图换模型也失败时优先怀疑这条**）；② 参数不被该模型支持（档位降一档或换模型）；③ 网关或模型侧临时故障（原样重跑）；同时如实说明应用无法判断是哪一种。报错尾部还会缀上 **`provider: <网关主机名> · /images/edits`** —— 同一张图在两个模型上都失败时，「是不是同一个网关」是判断方向的关键（只保留主机名，协议、账号密钥、路径与查询串都不落日志）。鉴权失败、额度不足、超时、模型未返回图片这些自身已说清的报错不会被加提示。
- **文档**：新增开发文档「画幅与尺寸」与「出图失败怎么排查」两节（`docs/PORTRAIT.md`）；官网手册中英补充画幅与「自动」档的说明；顺带修正三处与代码不符的计数（妆面 7 套、滤镜 11 款、预设「复古」——旧数字来自已删除的 v1 本地流水线）。

## [7.0.1] — 2026-10-04

7.0.1 构建链路补丁：**随包内置的五份本地视觉模型（YOLO detect / segment / pose + 人脸 detect / landmark，约 36MB）改为随仓库提交**，本地与 CI 构建都不再联网抓取。对最终用户来说安装包内容与 7.0.0 一致（7.0.0 的包是构建期从 Release 拉取后打进去的），本次改的是「怎么拿到这些文件」——此前全新检出的构建**必须先成功下载**才能出包，而人脸那两个模型依赖一个需要手工维护的本仓 Release：7.0.0 发布时就因为该 Release 不存在，`fetch:yolo-models` 直接 404、`check:pack` 条件性硬失败，整条发布链路卡住（临时补建 Release 才通过）。顺带修掉模型分发里的两个坑，并给「模型必须在库里、且字节不能被改动」加了回归锁。

- **五份模型入库**：`resources/yolo-models/*.onnx` 与 `resources/face-models/*.onnx` 虽仍在 `.gitignore` 里（规则保留，只挡以后新加的 `.onnx`），但这五份是显式 `git add -f` 提交的；`npm run fetch:yolo-models` 降级为**恢复路径**（文件缺失 / 被截断时联网拉回，齐备时只打印 `= … already present`），CI 里那一步因此通常是空操作，保留着当兜底。换模型请按 `docs/ARCH_YOLO_LOCAL.md` §11 的五步流程一起改三处（Release 资产 / `yoloCatalog` 的 sha256 / 入库的 `.onnx`）。
- **`.gitattributes` 标 `*.onnx binary`**：仓库有 `* text=auto eol=lf`，protobuf 一旦被当文本做行尾转换，字节就变了 —— `@shared/yoloCatalog` 钉死的 sha256 会对不上、安装包里的模型直接损坏，而且**不会有任何报错**，只表现为推理结果变差。`binary` 宏写在 `text=auto` 之后（同属性后者优先），提交进库的 blob 已逐个校验与工作区文件字节一致。
- **`sync-face-models --upload` 补 `--prerelease`**：模型 Release 只是资产宿主，不标 prerelease 会变成仓库的 Latest release，把 electron-updater 的发布源（`latest.yml` / `latest-mac.yml` / `latest-linux.yml`）顶掉。
- **清掉 `resources/face-models/.gitkeep`**：目录里已有真模型；该文件是早前用错编码写入的（GBK 中文，git 与编辑器里都是乱码）。
- **回归锁（`tests/bundledModelFiles.test.ts`）**：五份模型必须在工作区且体积达标；`.gitattributes` 必须把 `*.onnx` 标成 binary 且排在 `* text=auto` 之后；人脸两个文件的 sha256 必须与 `yoloCatalog` 钉死的值一致（应用内兜底下载就按它校验）。

## [7.0.0] — 2026-10-04

7.0.0 主版本：新增「人像处理」节点（`image.portrait`）—— 像素蛋糕式精修，参数直接合成提示词交给图片模型出图，并首次把「只改请求的部位」做成默认开启的局部回贴；人脸关键点走本地两段式模型（BlazeFace 检测 + FaceMesh 468 点 → canonical-68）且**随安装包内置**，开箱即用。同时修好 40MP+ 相机原图视觉打标整条失败的问题。版本号跳到 7 是因为人像节点的执行语义整体换掉了（v1 的本地像素烘焙 → v2 调图片模型），旧工程的参数会自动折算成档位、不会打不开，但同一份参数在新版下出图结果与旧版不可比。

- **人像处理节点（新）**：图片精修分组新增 `image.portrait`，双击节点卡片进入全屏 dive 编辑器，顶部 14 组工具铺满整宽：修复（祛痘 / 眼周 / 皱纹 / 去油光 / 去红眼 / 去碎发）、磨皮（磨皮 / 毛孔纹理 / 肤色均匀 / 降噪）、肤色（美白 / 红润 / 去黄 / 肤色调）、五官（瘦脸 / 下颌线 / 下巴 / 眼睛大小 / 眼距 / 双眼皮 / 鼻型 / 唇形 / 眉毛）、眼睛（眼神光 / 眼白提亮 / 瞳孔）、妆容（7 套妆面 + 浓度 / 色调）、身形（肩颈 / 腰身 / 腿长）、光影（补光 / 轮廓光 / 面部立体 / 光比 / 光影色温 / 影调）、调色（饱和度 / 色温 / 色调 + 11 款滤镜）、质感（锐化 / 清晰度 / 颗粒 / 柔焦 / 暗角）、区域、背景（保留 / 纯色 / 渐变 / 按描述 / 仅虚化）、证件照（10 种规格 + 底色 + 5 寸相纸拼版）、导出。档位统一是「关闭 / 轻 / 标准 / 强 / 极强」五档分段按钮，妆面 / 滤镜 / 背景处理 / 证件照规格走具名选项，另有 12 套内置预设与 JSON 导入导出；编辑器里可实时看到**发给模型的提示词原话**（可复制、可折叠）。
- **执行只有一条路径：参数 → 提示词 → 图片模型**：节点把参数合成提示词后调用用户选定的图片模型出图，证件照再按规格精确裁切并可选铺 5 寸相纸拼版；上游接多张图时按同一套参数逐张批量出图（上限 24 张），人脸关键点按源图指纹缓存复用（换图自动失效）。缺能力缝时**直接报错、绝不透传上游原图** —— 交付一张没修过的图比报错难查。参数规格表是唯一真相来源（UI / 提示词合成 / 预设 / 计数角标全从它派生），写进来的越域值一律丢回默认而不让出图失败。
- **局部回贴：只处理对应部位（默认开启）**：图片模型接口没有蒙版通道，一次调用必定重绘整图，于是「磨皮」会连衣服背景一起糊、「瘦脸」会带着背景一起扭。现在整图出图后按「脸（含颈）/ 人物 / 手动区域框」的羽化蒙版把结果贴回原图，未请求部位保持原图像素不变；换背景、证件照与调色属于整图语义，会自动按整图处理（否则全局效果会被蒙版裁掉）；缺人脸关键点或分割模型时对应部分退回整图并在**运行日志**里说明，不静默降级。开关在「区域」组顶部，关掉即回到整图生效。
- **人脸两段式模型随包内置**：BlazeFace short-range 检测器 + MediaPipe FaceMesh 468 点，渲染层把 468 点映射成 canonical-68 后归一化；模型随安装包分发（首次启动自动放进模型目录，无需联网），打包前自检会**硬失败**在缺失的模型文件上，设置页也可按需重新下载。缺模型时依赖人脸的 7 个组（修复 / 磨皮 / 肤色 / 五官 / 眼睛 / 妆容 / 光影）置灰、整组不进提示词，悬停提示与参数面板会说明差什么。
- **编辑器交互**：原图对比（`⇆` 按住看上游原图；`◐` 分割对比，中缝可拖动且铺满整个舞台、线宽与圆点不随缩放变化）、滚轮缩放、Shift+滚轮或 `[` `]` 旋转视角、空格 / 中键拖拽平移（双击空白复位）、撤销重做；「区域」组里在画面上拖拽即可画框（瑕疵 / 磨皮 / 提亮 / 收窄 / 换背景 / 消除六类，坐标会翻译成「画面左上的小块」这类方位语进提示词）。**「保存并出图」不再关窗**：原地显示出图进度，失败原因留在窗口里，跑完左侧画面自动换成产物并与出图前那张对比；重进编辑器默认显示节点当前输出那张图，检查器的「输出预览」里换选中图时编辑器跟着换。
- **AI 增强与版本**：编辑器内的智能消除 / 换背景 / 妆容增强 / 超分直接调图片模型，结果落盘为工程资产并追加进节点的版本栈（最多 20 个）可回滚。
- **修复 · 大图视觉打标整条失败**：30MP 出头的相机原图会抛 `maxMemoryUsageInMB limit exceeded`（jpeg-js 默认 512MB，按约 21 字节/像素记账），视觉打标整条链路失败并写进「打标失败」、重试也不变。放宽为 4096MB / 160MP 一组上限，覆盖 GFX100 102MP、Phase One 150MP 这类最大画幅，真正的兜底交给分辨率上限（伪造巨幅尺寸的解压炸弹仍会被拒）。解码跑在独立 worker，真 OOM 只死 worker 并在下次检测重试。
- **文档**：新增开发文档 `docs/PORTRAIT.md`（参数契约、提示词派生、局部回贴、编辑器与依赖）与 `docs/PLAN_PORTRAIT_VISION.md` 历史决策记录；README 中英、官网手册中英、`docs/ARCH_YOLO_LOCAL.md` 的能力表与依赖说明同步到当前口径。测试同步补强并在多处加了回归锁：视口逆变换的数值断言（往返一致 + 分母口径）、局部范围计划与脸部蒙版几何、执行器局部回贴四态（应用 / 开关 / 全局项 / 降级）、dive 接线完整性、检查器挂载、具名选项 i18n、人脸模型纯数学与目录挑选。

## [6.11.0] — 2026-10-03

6.11.0 功能版：素材库支持整目录拖入，按源目录结构镜像导入并带进度条（上千个文件不再冻住主进程）；下线价值不足的「提取 UI 部件」（三个入口与共享层一并拆除）。出图链路修好两个实际会卡流程的问题——参考图超限被上游以含糊报错拒掉（现在发送前自动压缩），以及指令框 `@` 引用回车后光标落在正文中间。

- **整目录导入素材**：拖目录进素材库不再报「不是常规文件」—— 递归收集支持的媒体文件，按源目录结构镜像出资产目录（顶层用被拖入目录的名字，子目录逐层对应）；同父目录下同名目录复用（重复拖入是合并，不再长出「名称 2」），子目录按需创建（目录里没有可导入文件就不会落成空目录）。隐藏项（`.` 开头，含 `.asset.json` / `.folder.json`）与符号链接一律忽略；单次上限 2000 个文件 / 32 层深度，命中上限只导入前 2000 个并在结果里提示。目录内的 `.aipackage` 不在本链路处理（导入包要逐个勾选条目），只在结果里计数提示、需单独拖入。
- **导入进度与批量性能**：主进程按作业 id 推 `asset:import-progress`（phase / processed / total / currentFile），素材库内浮层显示「已处理 N / 总数 · 当前文件」，扫描阶段先显示不确定条（不谎报百分比），浮层延迟 250ms 出现（只拖一两个文件不闪一下），并发导入被挡下并提示。导入改为两趟（先扫出分母再落文件）、异步化并在每个文件之间让出事件循环，去掉每个文件 3 次全树扫描（目录绝对路径一路下传、新增 `assetRepository.writeNewMedia`、视频自动打点不再回读资产），上千个文件不再把主进程冻住；目录级汇总与文件级跳过原因一起本地化显示。
- **下线「提取 UI 部件」**：该功能（整屏 UI 效果图框选切成部件 PNG 并写九宫格清单）实际使用中价值不足，三个入口一起移除 —— 资产检查器的「提取 UI 部件」区块、素材库右键菜单项、MCP 工具 `ui_kit_extract`；功能专属的 `UiKitExtractDialog.vue`、`features/uiKit/`、`InsetEditor.vue`、`shared/gameAssets/uiKit.ts`、`tests/uiKit.test.ts` 与中英两侧 i18n 文案块随之删除，`docs/MCP.md` 与官网 MCP 指南的工具表行同步去掉。该功能只产出资产、不参与图执行，旧工程零影响。
- **修复 · 参考图超限被拒**：20MB 相机 JPEG 走图生图，被上游按「文件、参数或调用方式不符合要求」拒掉，而那句报错里完全看不出是「单图超限」。现在参考图发送前压缩：超过 6MB 触发，目标 ≤ 4MB 且长边 ≤ 4096；先保原格式（PNG / WebP 保透明）再逐级降边长与质量，最后退 JPEG；压不小（源图本就高压缩比）或解不出画面（SVG / PSD / 损坏文件）一律原样发送，不在本地武断拦截素材。策略是纯函数（`shared/media/referenceImage.ts`，可单测），Electron 编码在 `main/services/referenceImageService.ts`；远端 http(s) 图不下载不压缩。
- **修复 · OpenAI 兼容链路多参考图**：`gpt-image` 系列原先只发 `inputReferences[0]`，提示词里的 `@2` 从来没有发出去；现按官方多图 multipart 约定用 `image[]` 一次提交全部参考图（单图仍走 `image` 字段不变），`prompt` 统一把 `@n` 改写为 `图n`（模型不认识应用内的编号约定），与火山方舟 / Gemini / OpenRouter 三条链路同口径，否则多参考图无法与 `image[]` 顺序对齐。其余老模型（`dall-e-2` 一类）仍只发 1 张，但把「另外 N 张未发送、`@2` 之后不会被参考」写进 `referenceNotes` 进运行日志，不再静默丢图；`referenceNotes` 打通节点运行 / 会话运行 / 图层拆分 / MCP 四条链路的 API 调用日志，facade 里压缩说明与适配器说明合并而不是互相覆盖。
- **修复 · 指令框 `@` 引用光标**：回车选中引用后光标跳到正文中间，而不是落在刚插入的 `@N` 之后 —— `pickOption` 先 `closeMenu()`（把 `mentionStart` 重置成 -1），`nextTick` 回调里才读它算光标，于是 `cursor = -1 + token.length + 1`。改为插入那一刻由纯函数 `insertMentionToken` 返回 `text` + `cursor`（并对下标做夹取），`nextTick` 只负责落光标、不再延后从会被重置的组件状态里取值；回车与鼠标点选走同一条路径一并修好，`insertText` 比 token 长的情形（图片束插入「名称 严格参考@N」）也按实际插入文本算落点。
- **排查体验与文档**：运行日志的 data URL 摘要改成带单位的可读形式（`~19.5MB (b64 27.2M chars)`），原先只打整串字符数再加 `B` 后缀，排查时会被误读成「27MB 的二进制」甚至坏掉的 base64；官网 MCP 指南（`website/guide-mcp.html` / `.en.html`）去掉已下线的 `ui_kit_extract` 工具行。新增回归测试 `tests/referenceImageLimit.test.ts`、`tests/runLogMediaSummary.test.ts`、`tests/mentionInsert.test.ts`、`tests/assetImport.test.ts`（真实临时磁盘 + 真实 folderRepository）。

## [6.10.0] — 2026-10-02

6.10.0 功能版：新增内置 NewAPI 提供商（自建 OpenAI 兼容中转网关，按网关端点元数据自动把模型分到文本 / 图片页签）；顺带修正自定义提供商把图片模型混进文本页签的问题。开发侧修好一个会让 `npm run dev` 静默退出的环境问题。

- **NewAPI 内置提供商**：NewAPI 是自建的 OpenAI 兼容中转网关，此前只能走「自定义提供商 + 自选端点类型」，缺的是**模型端点元数据** —— 网关公开的 `GET /api/pricing` 带一张端点字典（`image-generation` → `/v1/images/generations`、`image-edit` → `/v1/images/edits`、`openai` → `/v1/chat/completions`），模型条目带 `supported_endpoint_types`，据此可准确判断「某个模型能不能出图、该打哪个端点」，不必只靠 id 命名猜（`grok-imagine-image` 这类名字里没有 image 语义的模型也能认出来）。设置 → 模型 → 添加模型提供商里新增 **NewAPI**：填自己的网关地址与令牌，不再需要选端点类型；目录以**令牌可见**的 `GET /v1/models` 为准（尊重令牌的模型权限），端点元数据只用于判定模态与端点，按站点根缓存 10 分钟、取不到时静默降级为命名启发式；文本走 `/chat/completions`、图片走 `/images/generations`，视频 / 声音 / 3D 明确提示不支持。NewAPI 是自托管软件，没有官方公共域名，默认 Base URL 是占位地址，必须改成用户自己的站。
- **自定义提供商文本页签剔除图片模型**：自定义提供商的目录来自网关自己的 `/models`，而中转网关会把图片渠道一并列进去；这些模型出现在「文本」页签是误导（勾了拿去对话只会 503 或返回一段 markdown 图片链接）。现在文本目录按同一套命名判定剔除图片模型；目录非空但全是图片模型时给专门提示（「端点返回的 N 个模型都是图片生成模型…」），而不是复用「请确认 Base URL 与 API Key」—— 那种情况重试也不会变。自定义提供商拿不到端点元数据，图片目录仍恒为空、由用户手填。
- **修复 · `npm run dev` 静默退出**：打印完 `start electron app...` 就回到命令行、窗口永不出现，且没有任何报错。两个独立原因都在新增的 dev 启动器里处理：① 继承来的 `ELECTRON_RUN_AS_NODE=1`（本应用自带终端 / dsh 运行时会设）让 Electron 以「纯 Node」模式执行主进程，报 `Cannot read properties of undefined (reading 'isPackaged')`，又因 electron-vite 的 `ps.on('close', process.exit)` 带着整个 dev 一起退；② 工作区被打了**低完整性级别标签**（`Mandatory Label\Low`，常见于强沙箱的 agent 宿主）—— 该标签 ACE 带 `(OI)(CI)` 可继承标志，工作区内新建文件全部继承「低完整性」，而低完整性的 Chromium 主进程无法建立自身沙箱，启动阶段直接 `0x80000003`(STATUS_BREAKPOINT) 中止，不执行任何 JS、无任何输出（`electron.exe --version` 也一样）。启动器启动前清掉那两个环境变量、并把工作区根目录与 electron 解包目录的完整性标签重置为中等（只改根目录一处，整棵子树靠继承刷新、不必 `/T` 递归；`/setintegritylevel` 在无标签时是空操作，普通机器不受影响），重置失败只告警并给出可复制的命令。`npm run dev` 指向 `scripts/dev-launcher.mjs`，原始行为保留为 `npm run dev:raw`；新增 `npm run fix:integrity`（支持 `--check` / `--only=dist`）与共享实现 `scripts/lib/`。
- **文档与站点**：NewAPI 教程（`website/guide-newapi.html` / `.en.html`）改写为「用内置 NewAPI 提供商接入」—— 补端点元数据机制、示例 Base URL 统一为占位地址 `https://your-newapi.example.com/v1`（与提供商默认值一致，读者替换成自己的网关）、令牌分组说明（面板价目表列的是**全站所有分组**，而 `/v1/models` 只列令牌分组内可用的模型，这正是「价目表十几个、应用只拉到几个」与 503 `No available channel` 的原因）、图片目录改为自动列出、FAQ 补四条并去掉第三方客户端链接；`website/README.md` 与 `docs/README.md` 同步。

## [6.9.0] — 2026-10-02

6.9.0 功能版：画布上互不重叠的节点链可以同时跑了；接入决策模型，节点图新增「决策判定」（OpenRouter 与 TypeSafe 直连两条路）；下线媒体质检 / 媒体返工节点（保留兼容层，旧工程零影响）。并修好右键菜单四个条目图标一模一样、判定编辑器下拉框截断与选项行溢出、设置页提示指向不存在的按钮等问题。

- **画布并行执行**：同一画布上互不重叠的节点链可同时运行 —— 一趟运行为「目标 + 它的全部上游」组成一条泳道，泳道节点集合不相交即并行，有重叠（共用上游）则后到的一趟直接拒绝并提示、不排队，整图运行会对外发布 skipped 因而与任何运行互斥。每趟独立持有 AbortController 与执行日志桥，「停一趟」与「停全部」分离；节点卡与 Inspector 的执行按钮改为按「本节点是否会被重叠」禁用并给出原因。顺带修掉三处并行后才会暴露的串扰：外部文档同步整表重建 runStates 会把在跑的链刷成 Interrupted；视频作业回写因画布上有别的链在跑而整片丢弃；Blender / DSH harness 日志被后启动的趟抢走全局 runId。
- **决策模型与「决策判定」节点**：设置新增「决策」页签（目录走 `/models?output_modalities=decisions`，判定 `POST /api/alpha/decisions` —— 注意不在 `/v1` 下）；新增 `decisions.judge` 节点，上游文本进、结论摘要以文本口下传保留下游文本链路，完整结论（各档概率 / 置信度 / 阈值）落 `node.params.decisionVerdicts` 供 Inspector 概率条与卡片读取，刻意不额外开 JSON 口（图引擎没有条件执行，且文本节点未写 `@` 时会自动追加全部上游正文）；问题清单与阈值（noul 判是阈值 / choice 最低置信度 / score 最低分位）在 Inspector 编辑，判定问题编辑器以表单为主、文本为高级视图，两种模式共用工具栏与「预览最终提示词」，解析失败的行与会被静默丢弃的问题都在界面上点名；新增 MCP `decide` 工具（一次性判定、不落盘），与节点在各自说明里互相指路。
- **TypeSafe 直连提供商**：与 OpenRouter 同一套决策协议，但直连厂商、不经中转 —— 目录 `GET /v1/models`、判定 `POST /v1/systemone`（Bearer 鉴权，模型名 `jev-latest` 而非 `typesafe/jev-1.13`）；请求组装、答案归一化与阈值判定全部复用同一层，新适配器只负责端点 / 鉴权 / 目录；该提供商只做决策判定，文本 / 图片 / 视频入口按动作精确拒绝；Base URL 容忍误填 `/v1`（不会拼成 `/v1/v1/systemone`）。
- **下线媒体质检 / 媒体返工节点**：两节点不再出现在右键「添加节点」菜单、MCP `graph_node_types` 与 AI 规划里（`addable: true → false` 一处同时关掉三个入口），类型注册、两个执行器、两个 Inspector 与「质检返工总览」窗口全部保留当兼容层，旧工程照旧能跑能看；同时清掉「电商带货」工作流模板与 AI 创建预设里会主动种下这两个节点的入口，手册与 README 的能力列表相应该写。
- **修复 · 右键菜单图标重复**：影视 / 视频 / 视频生成 / 逐帧拉片四个条目图标一模一样，根因是渲染层把胶片 emoji `🎞️` 收成了视频图标的别名；改后 🎦 / 📹 / 视频 SVG / 🎞️ 两两不同（同一个 bug 的另一处受害者「3D 动画」一并修好），并把图标映射抽成可测纯逻辑，新增断言「token 与渲染形态都两两不同」的测试。
- **修复 · 判定问题编辑器**：三种类型（noul / choice / score）的下拉框定宽 88px，而标签自带括号后缀（最长「有序打分（score）」，英文更长），三个类型全被截断，改为按内容取宽并按 `min-width` 保持各行对齐；多选一 / 有序打分的选项行因选择器权重问题撑出卡片边框、说明输入框被压成 0 宽（看着就是一段空白），一并修正。
- **修复 · 添加提供商后的提示**：反馈行让用户填完 Base URL / API Key 后点「获取模型」，而模型页从来没有这个按钮（实际是「拉取可用模型」），照提示找不到入口 —— 尤其自定义提供商必须自己拉一次才能验证密钥。
- **文档与站点**：新增 NewAPI 接入教程页（`website/guide-newapi.html` / `.en.html`，含「手动添加模型」完整步骤与常见问题），导航改 bilibili / 短剧教程并收口教程页的旧名，首页社群改列两个 QQ 群。

## [6.8.0] — 2026-10-01

6.8.0 功能版：AI 对话新增消息重发与发送队列，瞬时状态收进顶部状态栏不再混入对话流；策划案生成补齐自己的提示词规范与 8 条游戏系统预设；UI 界面生成内图的底图节点默认以同屏带字图为基准去字。并修好三个会直接卡住流程的问题——构建偶发 `Access is denied`、开两个实例刷缓存错误 0x5、策划案节点双击开成记事本。

- **对话消息重发与发送队列**：已发出的用户消息可重发（执行中自动进入发送队列）；执行中在输入框发送不再被静默丢弃，改为入队，队列条置于工具栏上方，每条可「立即发送」（中断当前轮）或移除，本轮结束（正常 / 报错 / 中断）后按序自动发出；复制与重发统一为图标按钮（抽成 ChatCopyIcon 共享组件，默认隐藏、悬停该条消息浮现）；任务清单默认折叠并显示「已完成 N/M」；上游 `status` 事件改由主进程按语义下发 `tone`（waiting / warn / error），瞬时状态只在顶部状态栏显示、不进消息流也不落盘，渲染层不再用中文关键字猜语义（同时消掉 CI 硬编码中文守卫的违例）。
- **策划案生成（gameSystem）**：此前在提示词预览、指令预设、双击行为三处都被当成剧本处理——预览显示剧本写作规范、预设菜单列短剧模板、双击打开正文记事本；现补齐独立的预览种类与 `buildGameSystemPrompt`（与执行器同口径），新增 8 条面向下游出图的预设（系统策划案框架 / 背包与道具 / 主界面与 HUD / 升级与成长 / 商城与内购 / 充值流程 / 自定义系统 / 与现有策划案对齐），每条生成型预设硬性要求产出「界面清单」（逐屏写清类型、布局分区、控件清单与状态、跳转、空态满态，且禁止指定配色）——下游 UI 拆分只认清单上写过的东西。
- **UI 界面生成内图**：每屏新增默认参考线，把带字精修图接到同屏底图节点的图片输入，底图以本屏带字图为基准去字（内图版本 v5 → v6，已有工程的内图资产会在下次双击时按新结构重建）。
- **修复 · 构建偶发失败**：主进程 bundle 超过 1MB 后，esbuild 会把大输入落盘成临时文件再由子进程删除，偶发删除失败会以 `remove …: Access is denied` 硬崩整个构建。改为跳过主进程 / 预加载的 esbuild 大输入中转（构建目标本就是 node，这层降级没有收益），从源头不再产生临时文件。
- **修复 · 开两个实例报错**：应用此前没有单实例锁，两个实例共用同一份 userData 争抢缓存目录，刷 `Unable to move the cache: 0x5` 与 `Gpu Cache Creation failed: -2`。补上单实例锁，第二个实例把已有窗口顶到前面后自行退出。
- **修复 · GPU 着色器缓存**：Windows 上 GPU 进程带沙箱运行，其容器身份不在 `GPUCache` / `Dawn*Cache` 的权限里，每次启动都建不了缓存。关掉 GPU 着色器磁盘缓存（着色器仍在进程内缓存），需要找回可用 `AIART_GPU_SHADER_CACHE=1` 打开。
- **修复 · 节点图接线**：边界接线在「同一源被重复喂给多个槽位」时会跨屏错接（A 屏底图接到 B 屏图片口），新增收尾去重规则修正，并补上同屏配对回归测试。

## [6.7.0] — 2026-09-29

6.7.0 功能版：节点图补齐 3D 网格加工节点族（拆分 / 补全 / 重拓扑 / 绑骨检查 / 动画重定向 / 格式转换 / 贴图），Meshy 与 Tripo 双供应商按能力矩阵统一门禁；一句话 3D 游戏改由 AI 对话面板驱动并加入构建后试玩门禁；媒体质检总览正名「质检返工」；并修好新建 2D 动作与 OpenRouter 视频下载鉴权等问题。

- **3D 模型加工**：新增模型拆分（网格 / 智能分割）、部件补全、重拓扑、绑骨检查、动画重定向、格式转换与贴图七个加工节点；补齐骨骼蒙皮的骨架命名（mixamo / tripo）与输出格式（glb / fbx）；产物按下载直链后缀落盘，任务 id 随输出值透传，Inspector 支持上游部件点选与指令预设。
- **3D 网格加工分层重构**：能力矩阵（shared/meshOps）+ 供应商方言（tripo / meshy）+ 与供应商无关的编排层；卡片下拉、门禁与参数显隐全由能力位派生，Meshy 覆盖绑骨 / 动画重定向（动作库选择器）/ 重拓扑 / 贴图 / 格式转换；轮询 token 去品牌化并兼容历史前缀，在途任务可续跑。
- **一句话 3D 游戏对话化**：生成改由 AI 对话面板驱动（资产层脚手架 + gameplay-proc-assets 技能 + gameplay_prepare_project / gameplay_build / gameplay_job_status 三个 MCP 工具）；cook 成功后自动登记 gamePlay 资产、对话只留「试玩」按钮并交系统默认浏览器打开；下线图内两个可玩 HTML 节点（game.htmlGen 迁移为备注，asset.gamePlay 保留为不可新建的兼容层）；新增构建后隐藏窗口试玩门禁，smoke 报告随作业状态回给 agent。
- **质检与菜单**：媒体质检总览正名「质检返工」（QC & rework）并与剧集 Agent 流水线解耦；图片反推提示词 / 提示词优化 / 备注并入「文本」分组，删掉独立「提示词」分组。
- **修复**：新建 2D 动作三个入口统一（修好点了没反应）；OpenRouter 视频下载带鉴权避免误报轮询失败；修掉 3D 加工节点指令预设按钮消失的死锁与 Inspector 内容贴边。

## [6.6.0] — 2026-09-24

6.6.0 功能版：可玩 HTML 改为 dsh 多轮纯 Node（esbuild）工程再 cook 成单文件；新增 Anthropic（Claude）提供商与导演台多光源；节点执行日志实时进度；并修好沙盒读盘 CSP、cook 误校验与卡片拖拽卡顿。

- **可玩 HTML（gamePlay）**：`game.htmlGen` 经 dsh 多轮写 `package.json` / `build.mjs` / `src/*.js` 工程，`asset.gamePlay` cook（`npm` + `node build.mjs`→单 HTML）；工程口串联与续跑复用同目录；Inspector 可选 2d / 3d / auto；沙盒经 IPC / `studio-media` 读盘，去掉易误杀的结构硬校验；cook 后不再把整页 HTML 塞进卡片预览以免拖拽卡顿；3D 沙盒 Three 相对导入与打包体跳过重复注入。
- **模型提供商**：新增 Anthropic（Claude）一等提供商。
- **导演台**：3D 导演台可添加平行光 / 点光 / 聚光。
- **节点图**：节点执行日志实时输出生成进度。

## [6.5.1] — 2026-09-23

6.5.1 补丁：修好常驻 Harness 会话 resume 报 `already owned by an active write handle`；顺带收敛 TS6 弃用告警，并补上 SVG 存 GIF、Blender 代码拦截放宽与 README 外链表。

- **Harness**：`create`/`resume` 保留 `AgentHandle.dispose`，换模型 / 换会话 / shutdown 时释放会话写锁；若仍撞上 AlreadyOwned 且 registry 仍有存活 agent 则复用，避免多轮对话中断。
- **TypeScript 6**：`moduleResolution` 改为 `bundler`，去掉已弃用的 `baseUrl`（`paths` 写成相对 tsconfig 路径）。
- **SVG / Blender / 文档**：`svg.gen` 支持保存 GIF；放宽 Blender MCP `execute_blender_code` 的 Python 拦截；README 增加 X 链接与展示样式调整。

## [6.5.0] — 2026-09-23

6.5.0 功能版：节点图新增「可玩 HTML」生成与沙盒试玩；DeepSeek Harness 改为常驻 worker，显著缩短多轮对话冷启动，并修好停止按钮与等待超时误杀。

- **可玩 HTML（gamePlay）**：一句话 / 参考图生成单文件 2D Canvas 或 3D Three.js 小游戏；`asset.gamePlay` 资产 + iframe 沙盒试玩；工作流预设「一句话小游戏」；无模型时回退内置样例。
- **Harness 常驻 worker**：stdin NDJSON 多轮复用 Cordis/MCP 进程；Chat 打开预热、空闲回收；并发预热串行化避免双进程；`active-run` 让 Ask/Plan 授权粘性更稳。
- **对话体验**：`/clear` `/model` 斜杠菜单；输入区可拖拽改高；等待心跳合并不刷屏；去掉「无输出自动中止」；停止按钮立即退出运行态并用 Windows `taskkill /T /F` 杀进程树。
- **其它**：OpenRouter 多模态不再被误判为纯文本；生成媒体禁止落到工程根、Agent 走 MCP 落盘；MCP 操作同步工作区；README 置顶交流 QQ 群与 Star；补齐 gamePlay 相关 CJK 豁免以通过发版前检查。

## [6.4.2] — 2026-09-18

修复 Release CI 在 `typecheck:web` 阶段失败：`GraphRunLogApiCall.kind` 补齐 `rigModel3d`，与 `graphTasks` 绑骨 API 日志记录一致。

## [6.4.1] — 2026-09-18

6.4.1 版本：把「3D 骨骼蒙皮」从 Blender MCP / dsh 本地绑骨改为 **Meshy / Tripo 云端 Rigging API**。生成侧（`asset.model3d` / MCP `generate_model3d` / Meshy·Tripo·Rodin 适配器）去掉内联蒙皮选项与 gen→rig 二段式管道，只出几何 GLB；`model.rigSkin` Cook 上传上游模型到对象存储后调用 `POST /openapi/v1/rigging`（Meshy）或 `POST /v3/animations/rig`（Tripo），经 `videoJobService` 轮询下载带骨 GLB。补齐 IPC `gen:model3d-rig`、`facade.rigModel3d`、图编辑器 / 后台任务双路径注入 `ctx.rigModel3d`（修复漏接导致的 `GRAPH_MODEL_RIG_DSH`）。节点卡片仅保留 Meshy/Tripo 供应商与骨架类型下拉；Inspector 去掉 Blender QA / dsh 实时状态，打开时清掉旧 `rigQa` / `skillId`，预览槽固定高度防 flex 挤没，骨骼叠层按三轴对齐缩放并调小关节球。单测覆盖独立 Rigging API、生成侧不再透传 rig、MCP schema 去蒙皮入参、execute 走 `rigModel3d`。

## [6.4.0] — 2026-09-18

6.4.0 版本：在节点图里新增「3D 骨骼蒙皮」与「3D 动画」两类加工节点，参照 `model.pose` 的两条派发路径设计——**预设派发**本地查表确定性地走完（不烧 token）、**LLM 生成 Python** 多轮 agent 把 Blender 当成骨骼拓扑 / 关键帧重算的真相来源（避开 LLM 直吐欧拉 / 度数 JSON 的口径不稳）。`model.rigSkin` 节点接 3D 模型出 `rigMeta`（armature 名 + 骨头表 + 自动权重 vertex groups），内嵌 4 个预设拓扑（humanoid-simple 21 骨 / humanoid-mixamo 含手指+toe 直接挂 Mixamo 动作库 / quadruped 四足 / prop-rigid 单骨道具）；`model.animation` 节点接「rig 过的」模型出 `clip`（action 名 + fps + 帧范围 + 「骨名 → 帧号 → 局部欧拉弧度」关键帧表），内嵌 16 个游戏常用循环 / 静帧预设（idle / walk / run / jumpAir / jumpLand / wave / handsOnHips / think / crouch / kneel / bow / fightGuard / sit / hitReact / death / celebrate——前 13 个是通用循环 / 静帧，后 3 个为游戏特化的受击反馈 / 倒地 / 胜利庆祝），与 `model.pose` 共用弧度 XYZ 欧拉偏移约定。新建 `src/shared/blenderRigSkinGeneration.ts` / `blenderAnimationGeneration.ts` 提供策略选择、预设脚本构造（`buildBlenderPresetRigScript` / `buildBlenderPresetAnimScript`——按对应骨架 / 关键帧表生成完整 bpy 脚本，末两行 print `RIG_RESULT:` / `RIG_DRIVE_META:` 或 `ANIM_RESULT:` / `ANIM_DRIVE_META:`，stdout 解析器复用 AI 姿势同款 marker + 配对花括号 JSON + 类型守卫 + 平衡 JSON 扫描）、LLM prompt（强制「5 行 import 限制 + 末两行 print」）、stdout 解析、Node 端纯执行镜像（不连 Blender 也能算 readback 供单测与节点图 Cook 用）、多轮 `runBlenderRigAgent` / `runBlenderAnimAgent`（`try_blender_*` 工具 + `finalize_*` 工具，max 5 轮，agent 决策可多次返工脚本、靠 Blender 回传的 bones_matched / vertexGroupsMatched / keyframe_count 决定继续改还是收尾）。两套共享层都加完整单测（35 个新增 case：preset 派发 / 拓扑一致性 / Mixamo 命名 + parent 链闭合 / 脚本含 marker / stdout 解析成功-缺 marker-JSON 畸形-空数据 / 解析器 balance JSON / agent 单轮 OK 与首轮失败后次轮成功两条 happy path）。`GraphNodeTypeId` 联合加 `model.rigSkin` / `model.animation`；`GraphNodeParams` 加 `rigMeta` / `rigPresetId` / `clip`（复用既有 `animPresetId`）；`GraphAssetValue` 加 `rigMeta` 与 `clip` 字段（导演台 / 套用姿势侧按帧驱动时读这两个扩展）；执行器（`executeModelRigSkinNode` / `executeModelAnimationNode`）严格走 `model.pose` 同款 preset→readback→LLM agent 路径，`useGraphRunSession` 错误码 + i18n（中英）都按 `GRAPH_MODEL_RIG_*` / `GRAPH_MODEL_ANIM_*` 配齐，`graphPolicy` / `graphGenerateNodes` / `graphNodeTypeI18n` 三处白名单同步更新；右键菜单 `CONTEXT_MENU_RESOURCE_GROUPS.model3d` 一并把 `model.rigSkin` / `model.animation` 收入「3D」分组（与 `asset.model3d` / `asset.motion` / `model.pose` 同组，🧊 图标），不再混入根菜单的「未归入资源类型的节点」；`instructionPresets` 加 `modelRigSkin` / `modelAnimation` 两个 group（modelAnimation 同步灌入 16 个游戏常用动画预设，modelRigSkin 留待下版本补）；双击 `model.animation` 卡片打开指令面板，inspector（`ModelAnimationInspector.vue`）只保留运行 / 输出预览，动画指令输入框与 16 个常用动画预设都搬到卡片下方的「生成指令」面板，placeholder 文案与 hint 都按「游戏常用动画」定位改写。`model.rigSkin` 节点的 LLM agent 改用「**多轮 Blender MCP 调用直到成功**」的策略：`BLENDER_RIG_AGENT_DEFAULT_MAX_TURNS` 由早期硬编码 5 轮放宽到 50 轮（兜底防意外死循环），LLM 每一轮根据 Blender 回传的 `RIG_DRIVE_META`（bones_matched / vertexGroupsMatched）逐次调整 Python——参数、命名、parent 链、ARMATURE_AUTO 触发方式、mode 切换都是常见返工点，5 轮硬截会把大量合法拓扑拦在外面；同时加「**连续 3 次 Blender 回传相同 readback 指纹**（同 armature + 同 bones + 同 vertex groups）」的卡死检测，超阈值立刻终止并报 `stuck` reason，避免 agent 在原地微调同一份脚本反复烧 token；agent 系统 prompt 重写，明确「目标是 Blender 端真创建完整拓扑」「readback 不完整就不要 finalize」「连续无进展请重新审视拓扑而非微调」。新 result enum `stuck`（与既有 `finalized` / `no_finalize` / `max_turns` / `error` 并列），`BlenderRigAgentEvent` 加 `{ kind: 'stuck', identicalStreak }`。`tests/blenderRigSkinGeneration.test.ts` 加 3 条新 case——`BLENDER_RIG_AGENT_DEFAULT_MAX_TURNS >= 20` / `BLENDER_RIG_AGENT_STUCK_THRESHOLD === 3` / 模拟 LLM 第 7 轮才给到正确 Python 仍 finalize / 连续相同 readback 命中阈值后 stuck 退出 / 失败重试不污染 streak 计数。

`ModelRigSkinInspector.vue` 加**输入端 3D 模型预览**区块：rig 本身不重写模型文件，inspector 展示的就是上游资产节点生成的同一份 glTF/GLB/FBX/OBJ，让用户在跑 agent 之前/之后都能看到模型长什么样、对比 rig 后的拓扑差异。新增 `GraphNodeParams.rigModelRelativePath` 字段，`executeModelRigSkinNode` 在 Cook 完后用 `ctx.patchNode` 把 `model.relativePath` 写进节点 params（与 `rigMeta` 同一写入时机），inspector 直接读这个字段喂给 `ModelPreview` 组件；不要从入边回溯——多级 pipeline（rigSkin → rigSkin → ...）里回溯到第一个资产节点反而会拿到未 rig 的原始文件。新区块标题/空状态复用现有 i18n `graph.inspector.generate.modelPreview` / `modelPreviewEmpty`（ShotNodeInspector 同款键）。

`ModelRigSkinInspector.vue` 改造成**「模型 | 骨骼」双 Tab 布局**：上一轮新加的「模型预览」与「rigMeta 信息（armature + bones + vertex groups + presetId）」现在拆成两个互斥页签——Tab 标签走专属命名空间 `graph.inspector.modelRigSkin.tabs.{preview, skeleton}`，不复用 `asset.inspector.tabs.*`（后者是资产 inspector 用作「预览 / 动画 / 骨骼」三 Tab，文案含义不同）。默认 Tab = `'model'`，与上一轮加「模型预览」之前的打开效果一致，避免老用户突变感。「骨骼」Tab 数据源是 `params.rigMeta`——没有 rigMeta 时显示提示语 `skeletonEmpty`（运行节点后出现），避免空 Tab 看起来像 bug。i18n 新增 9 个键（zh-CN / en-US 各 9 个一一对应）：`tabsAria` / `tabs.preview` / `tabs.skeleton` / `armature` / `preset` / `bones` / `vertexGroups` / `skeletonEmpty`。复用 i18n 守卫（`tests/i18nLocales.test.ts`）强制两套文案 key 集合完全一致——直接在 modelRigSkin 命名空间下新建，不踩共享 `tabs.*` 防止日后再有 inspector 复用时串文案。

骨骼 Tab 加 3D 空间预览：仿 AssetInspector 三 Tab inspector 的共享 ModelPreview 模式——把 `ModelPreview` 提到 tabs 下、所有 panel 之上单一实例，根据 `activeTab` 切 props（`showSkeleton` 与 `selectedBone`），避免双实例双 WebGLRenderer 的性能与上下文开销。模型 Tab `showSkeleton=false` 看 mesh；骨骼 Tab `showSkeleton=true` mesh 隐藏、显示 Maya/Blender 风格的双锥骨架 joint + 父子连线（橙色），与 Perspective 一致：`selectedBone` 同时被 3D 视图（点击 joint / 连线触发 `select-bone` 事件）与列表（点击骨头名 toggle）双向更新；空选时全部显示，选中时 joint 变青色 + 配套 AxesHelper 显示局部坐标。骨骼列表数据源以 ModelPreview 从模型实际扫出来的 `THREE.Bone` 名为准（fallback 到 `rigMeta.bones`），避免 agent 上报的字符串与实际节点命名不一致导致错位点击。vertex groups 是蒙皮权重映射（顶点×骨骼矩阵），3D 空间无法直接可视化——保留为文字 compact 列表，让用户在跑 agent 之前/之后对比蒙皮拓扑。i18n 新增 2 个键：`skeletonHint`（骨骼 Tab 操作提示）、`bonesEmpty`（模型无 THREE.Bone 时的降级文案）。

修「骨骼预览为啥是空白」bug：上一轮说的"共享 ModelPreview"在实现上没做到——原本用了双 `<section v-show>` 各挂一个 ModelPreview，而 `v-show` 只切 `display:none` 不卸载组件，第二个 ModelPreview 实例的 viewport 在 `display:none` 下 `clientWidth/clientHeight=0`，WebGLRenderer 创建的 canvas 被 `Math.max(..., 1)` 兜底成 1×1 + ResizeObserver 永远不会触发，看上去就是空白。现在 ModelPreview 是 tabs 下、所有 section 之外**真正单例**：始终位于 layout flow，切 tab 只切 props（`showSkeleton` / `selectedBone`），不重建 WebGLRenderer / canvas / scene；panel 改用 `v-if` 控制（content 切到不挂载的 Tab 不会有性能成本，只是 hidden text），与 AssetInspector 三 Tab inspector 的复用模式完全对齐。

再修「骨骼 Tab 只剩网格、连模型都不见」——真正根因是**设计层缺口**：`executeModelRigSkinNode` 的 preset 路径只调 `computePresetRigReadback` 从拓扑表读骨头名生成 rigMeta 元数据，那份 Blender Python 脚本（`dispatch.code`）根本没被执行，输出模型就是原输入文件、里面一根 `THREE.Bone` 都没烘焙。骨骼 Tab `showSkeleton=true` 把全部 mesh 隐藏后场景里啥都不剩，只剩 GridHelper。修法是让预设骨架**可见**：ModelPreview 新增 `presetBones` prop（`BlenderBoneSpec[]`，armature 空间 head/tail 坐标），模型扫不出 `THREE.Bone` 时按预设拓扑**合成骨架预览**——骨架包围盒等比缩放对齐到模型包围盒，joint 球 + 双锥骨段与自带骨骼同一套材质/拾取/列表联动，点击选中、AxesHelper 全部可用；同时新增 `skeleton-source` 事件（`baked` / `preset` / `none`），inspector 据此切换提示文案（i18n 新增 `skeletonPresetHint`：「模型文件还没有烘焙骨骼，这里按预设拓扑合成显示骨架」）。注意预设骨架是拓扑预览而非蒙皮结果——骨骼真正写进模型仍需走 Blender MCP（AI 路径）。

「3D 骨骼蒙皮」节点（`model.rigSkin`）派发**统一收口到 Blender MCP**——之前 preset 路径走本地 `computePresetRigReadback` 短路，根本没把 `dispatch.code` 这份 Python 脚本发到 Blender 跑，导致预设路径下输出模型文件其实没被真加上 armature / 蒙皮权重、`rigMeta.vertexGroups` 也始终为空数组。修法：抽出 `runBlenderRigScript(ctx, presetId, code)` 助手直接调 `ctx.runBlenderMcpTool({ name: 'execute_blender_code', args: { code }, timeoutMs: 90000 })`，预设分支把 `dispatch.code` 经同一条 MCP 链路发出去，让 Blender `parent_set(type='ARMATURE_AUTO')` 真把 armature + 自动蒙皮权重烤进原文件，stdout `BLENDER_RIG_RESULT_MARKER` 解析回 readback（含真 vertex groups）；AI 分支保持原样走 `runBlenderRigAgent`（agent loop 内部同样经 MCP）。统一派发后两条分支契约一致：**先决条件 = `ctx.runBlenderMcpTool` 已注入**，缺则统一抛 `GRAPH_MODEL_RIG_MCP`（i18n `graph.run.modelRigMcp` 给出明确「请先启用 Blender MCP」文案）。`tests/modelRigSkinExecute.test.ts` 新增 4 个 case：预设路径必经 `runBlenderMcpTool`（断言 `name === 'execute_blender_code'` + code 长度 ≥ 200 + output 含 `vertexGroups` + `presetId === 'humanoid-simple'`）/ 未注入 MCP 抛 `GRAPH_MODEL_RIG_MCP` / `outcome.error` 透传失败原因 / 上游无模型 + 空指令两种前置错误。`computePresetRigReadback` / `executeBlenderPresetRigPure` 在共享层保留供单测与离线预览路径使用。

3D 姿势节点（`model.pose`）inspector 加「姿势预览」+「保存到资产库」按钮。**预览**：ModelPreview 新增 `bonePose` prop（骨名 → 局部欧拉**弧度**，与 `GraphNodeParams.bonePose` 同口径），加载完模型时抓每根 `THREE.Bone` 的 bind 局部 quaternion，套姿势时用 `bind.quaternion × eulerOffset.quaternion`（与导演台 `applyBonePoseForObject` 同口径——rad 单位，FK 子骨自然跟随父骨变形），watch prop 切换姿势时也走同条链路；ModelPoseInspector 把 `node.params.bonePose` 与 `node.params.poseModelRelativePath`（execute/modelPose.ts 新缓存的字段，与 rigSkin 的 `rigModelRelativePath` 对称）喂进去，没 Cook 结果降级为「请先连接模型」/「运行节点后查看」提示。**保存**：inspector 头部右上角「保存到资产库」按钮走 `SaveAssetDialog` 选文件夹，调 `window.studio.createAsset({ type: 'model', genParams: buildPoseAssetGenParams(bonePose, sourceAssetId) })`，与导演台 `saveObjectPoseAsAsset` 共用同一条姿势资产链路（`genParams = { modelKind: 'pose', pose: { schemaVersion: 1, bones, sourceModelAssetId } }`，导演台 `applyPoseAssetToObject` → `mapNormalizedPoseToTargetBones` 据此做骨骼名映射）。i18n 新增 10 个键（`posePreview` / `poseHint` / `noModel` / `poseEmpty` / `saveToAsset` / `saveDialogTitle` / `saveDialogSubtitle` / `saveDialogDefaultName` / `saveDone` / `saveFailed`）。按钮在 `bonePose` 为空时禁用，Cook 未运行前不会误触发。

3D 动画节点（`model.animation`）inspector 加「动画预览（时间轴 + 播放/暂停）」+「保存到资产库」按钮。**预览**：ModelPreview 的 `previewClip` 只能放 GLB 内嵌 `AnimationClip`，运行时生成的关键帧字典（`clip.keyframes` 是「骨名 → 帧号 → [x,y,z] 局部欧拉弧度」）走不通——所以复用上一次加的 `bonePose` 通路：当前帧 = 在关键帧之间按帧号线性插值得到的局部欧拉姿态，喂给 ModelPreview → bind × Euler 子骨 FK 跟随 / SkinnedMesh 按 vertex 权重自动 blend，与姿势预览同口径（rad 单位）。新增帧级 scrubber（拖动单帧定位）+ play/pause 按钮，rAF 按 clip fps 节拍推进 currentFrame、循环到起帧；clip 元信息（动作名 / fps / 总帧数 / preset）以 dl 表格展示。i18n 新增 16 个键（`animPreview` / `animHint` / `noModel` / `animEmpty` / `play` / `pause` / `frameLabel` / `clipName` / `fps` / `frameCount` / `preset` + 5 个保存键）。**保存**：domain.ts 新增 `AnimationAssetData` + `createAnimationAssetData` + `readAnimationAssetData` + `buildAnimationAssetGenParams`（与姿势资产对称），`genParams = { modelKind: 'animation', animation: { schemaVersion: 1, clipName, fps, frameRange, keyframes, presetId, sourceModelAssetId } }`；`isAnimationModelAsset` 早已识别 'animation' modelKind 这次把数据形状落稳。源模型路径与 assetId 来自新加的 `node.params.animationModelRelativePath` / `animationSourceAssetId`（execute/modelAnimation.ts 新缓存，对称于 pose / rigSkin）。stage `loadAnimationAsset` 仍按 GLB 文件加载，「缺文件则按 genParams 构造 AnimationClip」的集成留作跟进——这次先打通 inspector 预览 + 资产库入口。

人形绑骨不再让 LLM 猜 head/tail：`blender.rigSkin` brief 灌入确定性 `AIAE_HUMANOID_RIG` 脚本（`src/shared/blenderHumanoidLandmarks.ts` + `blenderHumanoidRig.ts`），按网格顶点 + 边连通 BFS 走到手脚与躯干摆 21 骨，再 `parent_set ARMATURE_AUTO`；端点走不通才回退固定比例。3D 节点 Inspector 补历史结果画廊（`generatedModels` / `selectedModelId`），与图/视频画廊同口径——选择、删除、保存到资产库；`asset.model3d` / `model.rigSkin` / `model.pose` / `model.animation` 共用 `persistModelGeneration`。侧栏 dock 卸载时清掉 layout 定时器，避免 headless `npm test` 里 `window is not defined`。

## [6.3.3] — 2026-09-17

6.3.3 版本：3D 导演台「AI 姿势生成」重接为 **Blender MCP 派发**，不再让 LLM 直接吐 Euler 度数 JSON。原 LLM 写数字角度本就拿手不稳（°/弧度混、关节链条不自洽、四元数 vs 欧拉混），新管道让 Blender 当姿势计算的真相来源——骨骼拓扑、链式约束、IK 解算、姿势库都是一手资产。两条路径共用同一套 `runBlenderMcpTool({name:'execute_blender_code'})` + stdout `POSE_RESULT:` 读回解析层：（1）**预设派发**——14 个 AI 姿势预设（idle / walk / run / jumpAir / jumpLand / wave / handsOnHips / point / think / crouch / kneel / bow / sit / fightGuard）各自对应一份手写 Python 脚本（按 `inferBoneRole` 算出的 `boneRoles` 查表输出 `pose_bones`），中英文 instruction 命中预设即跳过 LLM 调用——确定性、无 token 成本，弧度直接写回 `applyObjectBonePoseMap`；（2）**LLM 生成 Python**——自由文本描述走 `generateText`，prompt 强制 LLM 输出「import json + 构造 `POSE_BONES` dict + 末行 `print("POSE_RESULT:" + json.dumps(...))`」，再发到 Blender 跑。两端输出弧度（与 `StageVec3` 同口径，全程一处单位无来回转换），新建 `src/shared/blenderPoseGeneration.ts` 提供策略派发、预设脚本构造、LLM prompt、stdout 解析与 Node 端纯执行镜像（供单测在不上 Blender 时也能断言预设表与脚本一致性）。为打通 UI 调 Blender，**新开 IPC `MCP_BLENDER_RUN_TOOL`**（主进程白名单 `BLENDER_TOOLS` 内工具 + safe mode 硬约束），preload 暴露 `window.studio.runBlenderMcpTool`，渲染层不再走 MCP HTTP。Blender MCP 未连接时给具体开法指引（设置 → 工具面 → Blender / 启用 Blender MCP 插件），与 `runLogs` 增加 `kind: 'blenderMcp'` 日志条目（含 `toolName` / `codeBytes` / `strategy` / `presetId`）方便事后排查。

## [6.3.2] — 2026-09-17

6.3.2 版本：MCP `generate_model3d` 工具补上 rig 骨骼蒙皮参数——Tripo / Meshy / Rodin 三个供应商透传 `rig` / `rigType` / `rigAnimation`，Agent 对话里也能直接生成带骨骼的 3D 模型，与 6.3.0 节点图侧已有的蒙皮控件同口径。3D 模型生成轮询的瞬时失败容忍度按任务类型放宽：3D 生成（Tripo / Meshy / Rodin 常见 10~30 分钟）单独放宽到 120 次连续瞬时失败（≈58 分钟），视频保持 20 次（≈8 分钟）不变，慢任务不再因网络抖动被误判失败。修掉 Windows 上移动资产文件夹残留空目录的一串缺陷：回退路径 `cpSync`+`rmSync` 的删除失败不再静默吞掉（改用带 maxRetries 的 `removeDirWithRetry`，`rmSync` 重试 + 空目录 `rmdir` 兜底）；资产监听器 reconcile 前先判目录是否仍存在，避免把已搬走的旧路径重建为空目录 + 新 `.folder.json`；MCP `folder_move` 补 `FOLDERS_UPDATED` 广播，AI 侧移动目录后界面目录树即时刷新、不再残留旧节点；目录被 rm / rename 双双 EPERM（杀软、索引器、本进程自有句柄）时，搬移前先关闭 `studio-media://` 读流与 chokidar 监听句柄并等待真正释放，仍失败则写入 `.orphan` 标记让扫描据此跳过残留目录（不再被重新认领成同名空文件夹），路径写入项目根 `.asset-engine-pending-cleanup.json` 由 45s 后台重试（上限 4 轮）持续回收，回收后同路径可被 `reclaimAssetDirPath` 重新占用；另修 `videoJobService.pollOnce` 里 `jobKind(job)` 的 null 类型错误（上版引入）。工程侧新增 commit-msg 中文防乱码钩子；CI 两处修复——`check-hardcoded-cjk` 白名单同步 Tripo v3 描述文案（整行严格相等匹配，描述加版本号导致旧条目失效而阻断 CI）、prettier 修复 assetTreeStore 与 folderMove 测试的格式。

## [6.3.1] — 2026-09-17

6.3.1 版本：把 Tripo 模型供应商整体迁到官方 v3 API——Base URL 从 `api.tripo3d.ai/v2/openapi` 换为 `openapi.tripo3d.ai/v3`，任务端点按 v2→v3 迁移指南改用专用路由（text-to-model / image-to-model / multiview-to-model 等）替代 v2 的 `type` 字段，响应字段对齐 v3（`create_time` → `created_at`、`consumed_credit` → `credits_consumed`、输出键名改 `*_url`），用户从 v2 控制台原样粘贴的旧 Base URL 会自动剥掉 `/v2/openapi` / `/v3` 后缀并把旧域名归一到新域名；`assertAuth` 鉴权连接测试从不存在的 `GET /v2/openapi/user`（恒返 404「Cannot GET …」）改为官方 SDK 同款 `GET /v2/openapi/user/balance`，无效 Key 现在返回 401 而不是误导性的 404。生成节点的「3D 蒙皮」控件排版优化——启用蒙皮后整组控件独占底部工具栏一整行，骨架类型下拉框与动画输入框宽度同步放宽，「动画名（可选）」占位文案不再被截断；底部工具栏开启 `flex-wrap` 并加大横向间距，与其他模型（Lux3D 风格 / 图片 / 视频参数）共用时不再拥挤。`electron.vite.config.ts` 给主进程 build 的 Rollup 加 `onwarn` 过滤——`chokidar`（按既有约定打进主进程 bundle）`import { Stats } from "node:fs"` 未使用导致的 `UNUSED_EXTERNAL_IMPORT` 警告不再刷屏。CI `prettier --check` 修复两处 printWidth=100 换行（electron.vite.config / tripo adapter）。

## [6.3.0] — 2026-09-16

6.3.0 版本：把 dsh Agent 与 Blender / 第三方 stdio MCP server 接通——新增 stdio→HTTP 反向桥（`scripts/mcp-stdio-bridge.ts` 起 streamable-http 端点、行缓冲把 stdio 包成 HTTP，请求 / 通知流 / 健康检查都按 MCP 协议跑），并把 `mcpServerService.startMcpServer` / `closeMcpServer` 各自起 / 杀桥；`writeDshConfig` 在桥就绪时追加第二条 `mcp-client` 注册（`serverName: blender`、token 经 `STUDIO_BLENDER_MCP_TOKEN` 注入），dsh spawn env 多注入端口与 token；dsh 即能像直连一样消费 stdio MCP server。在此之上完整接入 Blender 工具集——直连社区 addon.py 的 TCP socket（`shared/blenderMcp.ts` 帧编解码 + `blenderMcpService.ts` 队列 / 超时 / 探活 / 错误归一）做一整套契约，并适配官方 Blender Lab「MCP Server」扩展（`shared/blenderOfficialTools.ts`：9 个工具各编成自包含 Python 段、执行帧 + `\0` 分隔），两种后端对模型侧完全同构；MCP 工具集 UI 改成「场景 / 对象 / 代码 / 导出 / 查询 / 资源」六 tab。Blender stdio 桥的启动命令 / 参数 / addon 主机端口 / safe mode / 桥 HTTP 端口一律从设置面板写（`BlenderMcpSettings` + `normalizeBlenderMcpSettings` 兜底），UI 可点「重启 Blender 桥」并实时看连接状态 / 版本 / 协议版本 / 实际可执行文件（`resolveExecutable` 跨平台 `where` / `which` 解析、找不到时红字提示「Windows spawn 不走 PATHEXT、建议填绝对路径」）；spawn 时透传 `BLENDER_HOST` / `BLENDER_PORT` / `BLENDER_MCP_SAFE_MODE`（默认 1、白名单阻断文件 I/O / subprocess / 网络 / 持久 hook），env 只保留 `PATH` + `ELECTRON_RUN_AS_NODE` + 7 个 AIAE_BLENDER_MCP_*，不再继承主进程杂项 env；进程死 / 未起 → 请求回 -32603「blender-mcp 未运行」。MCP asset_import 改为先落 `Cache/imports/` 中转（不再写 `Assets/`、不再广播 `ASSET_UPDATED`、不排队视觉打标 / 视频打点），对话产物卡自动命中「保存到资产库」由用户决定是否真正入库；UI 资产库的「导入素材」按钮仍走原 `importAssets` 路径，两条链路语义分离。3D 节点接入上游骨骼蒙皮（rig）——`GenerateModel3dInput` / `GraphNodeParams` 加 `rig` / `rigType` / `rigAnimation` 三字段，tripo 发 `body.rig`、meshy 发 `rigging` + `rig_type` + `pose`、hyper3d multipart 发 `rig` + `rig_type` + `rig_animation`，luma / lux3d 入口守卫拒绝传 rig；新增 `Model3dRigControls.vue`，节点卡片仅在 `providerKind ∈ {tripo, meshy, hyper3d}` 时挂控件。设置面板新增「联网搜索」顶层 tab 与 `SearchProvidersPanel`——内置 tavily / brave / serpapi / deepseekSearch + mock 5 个 adapter（共用 `http.ts` / `catalog.ts` / `types.ts`，通过 `main/plugins/searchProviders.ts` 注册），`AppSettings.search.providers` 数组持久化，「测试连接」handler 即时回写测试结果；cloneSettings 走 `normalizeSearchSettings`，与 models / objectStorage 同口径。videoJob 轮询的瞬时网络错误不再判死整条生成任务——`pollOnce` 区分鉴权类（Key 失效 / 无权限，仍立即判死）与其余（超时 / DNS / 5xx / 限流，前 2 次 5s、3-5 次 15s、之后 30s，连续失败满 20 次 ≈ 8 分钟窗口才以「轮询供应商状态连续失败」判死；成功一次即清零计数），下载产物阶段加重试 3 次间隔 5s，DeepSeek agent 收到瞬时错误不再重发 vendor 重复生成。Asset removal 的 `ASSET_REMOVED` 载荷由 `string` 改为 `{ id, path }`，主进程 `ASSET_DELETE` IPC handler 也补广播，渲染端 `ChatPanel` 用源路径 → 资产 id 映射 + 按 id 优先反查（id 缺失按文件名兜底）让对话产物卡的「已保存」状态随删除自动回退；MCP `asset_delete` 路径同步广播新载荷。撤销 `package.json` 的 `"type": "module"`——Node 24 看到这个字段会把项目按 ESM 加载，所有 named import 第三方 CJS 包（electron-updater / @electron-toolkit/utils / electron 等 196+ 处）立刻抛 `SyntaxError: Named export … not found`；保留每次 spawn 一次的 .ts reparse 性能开销换应用可启动。CI 把 `deepseekHarnessFailure.ts:10` 的余额不足正则与 `generateText.ts:136` 的 LLM lead 提示词补进 `check-hardcoded-cjk` 的 `EXEMPT_FILES`，与既有 dsh / LLM 提示词豁免粒度一致。

## [6.2.2] — 2026-09-15

6.2.2 版本：把对话产物的「自动入库」从根上彻底封掉——`asset_import` 收口为「拒收工程内任意素材」（不再仅拦 `Cache/` / `Output/`，连 `Assets/` 已入库资产也拒）；五个生成工具的 `inputSchema` 一律去掉 `outputDir` / `folderId` 并改走 Cache-only，handler 不再传 settle 钩子，`cacheOnlyGenExtraParams` 加抹顶层字段兜底 harness 缓存旧 schema 的字段泄漏；对话流按内容指纹（文件总字节数 + 前 8KB 的 djb2）对近 20 张卡去重兜底继续保留。资产库补多选文件 / 多选目录拖拽（`folder_move` IPC + MCP：磁盘搬移 + descendant asset.relativePath 写回 + 成环检测 + 同名追加 " 2" / " 3"），右侧 `.card.folder` 与左侧目录树加 draggable 对齐；dsh 异常退出时识别 DeepSeek 余额不足并给充值指路；Graph 右键菜单新增「影视」父级分组（剧本 / 剧集 / 世界元素 / 场 收进二级菜单），`executeGameSystemGenerateNode` 支持把 `params.text` 底稿并入 prompt。HTTP 层把 axios 网络错诊断（`err.code` + `err.cause.code` / `err.cause.message`）从 Kling 抽到通用 `readHttpError`，覆盖全部 33 个 provider 适配器——DNS / TCP / TLS 握手前 socket 被断之类的网络错，UI 端现在能直接看到 `ECONNRESET` / `UND_ERR_SOCKET` 这种稳定标签，便于一眼判断是防火墙断握手还是连接被拒。CI 工作流最后一批 `node20` action 升到 Node 24，`release.yml` 跑通。

## [6.2.1] — 2026-09-13

6.2.1 版本：修掉两处「界面上看着没做成」的缺陷——SVG 资产在 `@` 引用选择器与对话引用 chip 里始终没有预览（预览取的是「规划中的位图缩略图」路径，而矢量图根本不生成位图缩略图、那个路径永不落盘），以及把 AI 对话（或任意编辑器页签）拖到资产 / 参数上松手后落点半屏灰框残留在面板上（dockview 对同一个 dock 内的面板拖动只触发 `onDidMovePanel`，落点被拒时两个事件都不触发，锚点覆盖层无人清理）；另把 `@` 引用选择器的 SVG 矢量图单列一类（页签变为「全部 / 图片 / GIF / SVG / 视频 / 音频」）。

## [6.2.0] — 2026-09-13

6.2.0 版本：对话流产物展示补齐两条缺口——`asset_import` 导入的素材登记为「素材导入」活动并逐条出卡、Agent 用脚本直接落盘到 `Output/` / `Cache/` 的媒体也在每轮结束扫盘出卡，同一批次连排的副本（矢量源 / 烘焙位图 / 参数预览）折成一张卡、不再一版刷出十几张；另修掉参考图参数被当「未声明参数」整键丢弃、对话上下文占用重开应用即回退成估算两处缺陷，并给 Agent 补上 `render_svg`（不必起浏览器就能看矢量画面）与「禁在沙箱里起浏览器」的进程创建处硬拦截。

## [6.1.1] — 2026-09-13

6.1.1 版本：SVG 矢量链路进资产库（`svg.gen` 生成 / `svg.anim` 烘焙），PSD 源文件进库并能看到合成画面，对话里的 Markdown 真正渲染、2D 帧动画在对话流里出 GIF；dsh 升到 0.1.5 并把 Ask / Plan / Craft 落成工具面硬约束；另补资产库目录 watchdog（外部落盘文件自动入库）与 MCP `workflow_commit` 手写 plan 两项能力，修掉 PSD 畸形图层解不出画面、dsh 会话恢复、SVG 产物卡与全仓格式化拆坏模板等缺陷。

## [6.1.0] — 2026-09-11

6.1.0 功能版：继续收敛「能力已经在界面里、对话够不到」的缺口——MCP 补齐资产库写入（建文件夹 / 新建 / 导入 / 改名 / 移动 / 删除）、交付出口（转写 / 人声分离 / 对象存储上传 / 资产包导入导出）与时间线读写 + 智能粗剪出片三组工具，Agent 从「能生成」做到「能建、能剪、能出片」，并补上资产规范质检与安全返工；2D 侧新增动作帧序列 / sheet 节点产物与 Spine 骨架包导出，GIF 产物接进工作流与对话流（对话流里的动图真正会动、`@` 引用选择器单列 GIF 一类）；另修掉资产库元数据旁挂、dockview 升级导致的 Studio 布局塌陷、Windows 沙箱命令弹窗三处缺陷。

### Added

- **MCP 资产库写入工具族（资产库从「只能读」补齐为「可建 / 可归档 / 可整理」）**：此前 MCP 工具面在资产侧只有 `asset_list` / `asset_read_file`（只读）与 `asset_write_text`（只改文本内容）——Agent 能生成内容、能编排节点图，却**建不了资产、导不进来素材、改不了名字、归不了档、删不掉废件**，想整理一次素材库只能让用户回界面手点。本轮补齐 6 个工具，全部复用既有主进程服务（`projectService` 的 `createFolder` / `createAsset` / `importAssets` / `renameAsset` / `updateAsset` / `deleteAsset` / `findAssetReferences`），零新增旁路实现：`folder_create`（建资产库文件夹并返回 `folderId`）、`asset_create`（按白名单新建数据 / 占位型资产：剧本 / 策划案 / 世界观 / 分镜 / 子图 / 自由画布 / 图片 / 视频 / 声音 / 2D 动作，白名单刻意排除需要专用编辑器写入的 `motion` / `model` / `model3d`，避免造出界面上无从编辑的空资产）、`asset_import`（把本机绝对路径的图片 / 视频 / 音频 / 文本导入资产库，单次上限 50 条并返回逐条 `skipped` 原因）、`asset_rename`、`asset_move`（媒体文件随目录搬移，返回搬移后的相对路径）、`asset_delete`（删除前先跑 `findAssetReferences`，被引用时默认拒绝并回传引用来源，确认后传 `force: true`；与界面删除同口径，只移除资产元数据、源媒体文件保留在工程目录）。类型白名单与导入路径归一化抽到共享纯函数层 `src/shared/mcpAssetWrite.ts`（7 项单测覆盖白名单边界、去重保序、非数组入参）
- **资产移除 / 目录变化的跨窗口同步通道（对话侧改动即时反映到界面）**：此前主进程只有 `asset:updated`（新增或更新）一条资产广播，删除与文件夹变化没有通道，旁路工具（MCP / 外部 Agent）删完资产后界面卡片会残留。新增 `ASSET_REMOVED`（载荷为资产 id → 渲染层 `removeAssetLocal`）与 `FOLDERS_UPDATED`（载荷为空 → 渲染层 `refreshFolders`）两条主进程 → 渲染层广播，preload 暴露 `onAssetRemoved` / `onFoldersUpdated`，`App.vue` 统一订阅并在卸载时解绑；`asset_create` / `asset_import` / `asset_rename` / `asset_move` 与 `folder_create` / `asset_delete` 落库后即时广播，界面素材库与目录树随对话操作同步
- **MCP 交付出口工具族（转写 / 人声分离 / 对象存储上传 / 资产包导入导出）**：继续收敛「应用内已实现、对话够不到」的缺口。`transcribe_audio`（工程内音频 / 视频转写成带时间戳分段，可作台词表与字幕底稿）、`audio_separate`（人声 / 伴奏分离，产物落 `Cache/Separated/`，不登记资产库）、`storage_upload`（工程内媒体上传对象存储，返回可分享 URL，用于交付与外部评审）、`asset_package_export`（打包 `.aipackage` 交付包，可选依赖资产与生成缓存）、`asset_package_import`（导入交付包，可按 guid 选子集、回传逐条 导入 / 复用 / 重映射 报告）。安全边界：媒体类工具只接受 `assetId` 或**工程内相对路径**，绝对路径与 `..` 越界一律拒绝（`normalizeProjectRelativePath` 共享纯函数，单测覆盖绝对路径 / 越界 / 反斜杠归一化）
- **资产包导出支持无界面写入（`ExportAssetPackageInput.targetPath`）**：`exportPackage` 此前必经系统「另存为」对话框——主进程侧 MCP 调用会挂起等待用户点确认，Agent 实际用不了这条能力。新增可选 `targetPath`：传了就跳过对话框直接写入该绝对路径（自动补 `.aipackage` 扩展名并创建父目录），不传仍走原对话框流程，界面与 Agent 两条链路互不影响

- **MCP「渲染层能力作业」通道 + Spine 骨架包导出 / UI 部件提取**：第三刀继续收敛「能力在渲染层、对话够不到」。新增通用作业通道 `mcp:render-job`——主进程按 `kind` 派发、渲染层执行后回报（5 分钟预算 / 800ms 轮询；界面未响应时直接报错，不返回空壳成功）。首批接入两项能力：`stage2d_spine_export`（把 2D 舞台节点的落盘装配导出成 Spine 骨架包：挂点部件按放置计划裁成独立透明 PNG 页，加 `skeleton.json` 与 `.atlas`，落 `Assets/2D/Spine/<包名>/`）、`ui_kit_extract`（整屏 UI 图按框选矩形逐部件裁 PNG 落 `Assets/UIKits/<源图名>/`，并写 `ui-kit.json` 九宫格清单，含每部件 border / safe 边距）。渲染层用 `Record<McpRenderJobKind, …>` 让「主进程声明的 kind」与「渲染层实现」在类型层强绑定——漏写实现直接编译失败；两项能力与编辑器弹窗共用同一套共享层归一化（`normalizeUiKitDocument` / `readStage2dRigFromNode`），并沿用「图编辑器打开时拒绝导出」的口径，避免导出编辑器里未落盘的旧装配

- **MCP 资产规范质检 + 安全返工（`asset_qc` / `asset_qc_fix`）**：第四刀补上「引擎就绪」的本地判定能力，与 `media.review`（视觉模型判画面语义质量）互补——这边全是本地算法、不耗模型。共享层新增 `gameAssets/assetQc.ts`：四边泛洪求主体内部透明孔洞（抠图漏底，画布四周的正常留白不误判）、半透明过渡带的近白 / 近黑残留与**边缘亮度偏移**（`lumaDelta`：羽化边缘天然是前景与背景的混合色，比「纯白像素计数」灵敏得多）、孤立半透明碎屑、主体贴边可能已被裁切、空图、尺寸超 8192、命名规范（可选，默认不查，存量中文名不该被刷屏）。冒烟时抓到一个真实缺陷：「有内容」的 alpha 阈值（8）被误用成「实心」阈值，导致 alpha≈128 的羽化边缘被算作实心、半透明统计恒为 0——现已拆成 `alphaSolid` / `alphaOpaque` 两个语义，单测 16 项锁住。返工只做安全项：复用 `yoloCutout.defringeRgba` 剔掉边缘残留的背景色，产出**新资产**落 `Assets/QC/<原名>/` 而不覆盖原件，并在返回值里给出修复前后的指标对比（可验证闭环）；孔洞 / 贴边 / 命名只报告——镂空可能是刻意设计，改画布与改名都会动到下游引用。渲染层经 `asset-qc` 作业通道执行（单次上限 40 个资产），工具面 46 → 48。

- **MCP 时间线读写与智能粗剪（`timeline_read` / `timeline_rough_cut` / `timeline_export`）**：第五刀把成片时间线接进对话——此前时间线只在界面里手工拖拽，Agent 既看不到轨道内容、也不能按转写收紧节奏、更不能出片。三个工具：`timeline_read`（读片段 / 设置 / 总时长，可按轨过滤）、`timeline_rough_cut`（**智能粗剪**：按配音转写把静默挤掉，默认 dry-run 只回计划，`apply: true` 才落盘）、`timeline_export`（ffmpeg 合成成片，无界面链路走 `targetPath`）。粗剪算法落在共享纯函数层 `shared/graph/timelineCut.ts`（18 项单测）：转写分段是**源文件时间戳**，先经片段 `sourceOffsetSec` 平移到轨道时间，再按呼吸边距扩张、合并重叠，最后与「配音轨覆盖区」求差集得到待剪静默（短于阈值的停顿不剪，避免把节奏切碎）；`planRippleCut` 做**全线 ripple 前移**——与删除区间相交的片段被切分且保留子段各自重算 `sourceOffsetSec`（画面 / 声音取到的仍是源文件里对应的那段），字幕 / 音乐 / 特效轨同步跟随，转场与淡入淡出只保留在片段真正的首尾（切分产生的中间子段清空，免得剪辑点冒出莫名转场）。边界刻意保守：**只动配音轨覆盖的时间段**，配音轨之外（空镜、纯音乐）一律不碰；某条配音片段一句语音都没匹配上时**整段保留**、只回 warning——纯音乐 / 环境音 / 转写时间戳对不上，都不该被误剪，宁漏剪不误剪。落盘沿用既有「编辑器打开时拒绝」口径：新增 `openTimelineEditors` 占用登记（时间线编辑器挂载即登记、换剧本资产随迁、卸载注销），远端写入撞上编辑器一律拒绝并说明理由，避免与编辑器的自动保存互相覆盖。`TimelineExportInput` 顺带补 `targetPath`（不给仍走「另存为」对话框，界面链路不受影响）。工具面 48 → 51。

- **MCP 时间线编辑工具 `timeline_edit`（铺轨 / 改片段 / 重建字幕，把时间线从「能读能剪」补到「能写」）**：上一刀打通了读、粗剪、出片，但 Agent 仍然**铺不了轨**——拿到一个空时间线就什么也做不了（粗剪要配音轨已存在，导出要片段已存在）。本刀补上写入侧，四类指令按 `operations` 顺序执行：`add`（铺素材上轨，每枚给 `track` 与 `durationSec`，`assetId` 自动补媒体路径与标题；缺 `startSec` 时排到该轨轨尾、同批多枚依次紧接，`gapSec` 留空隙）、`update`（按片段 id 改 text / startSec / durationSec / volume / fadeInSec / overlayX 等，**传 `null` 清除字段**——JSON 表达不了 undefined，取消转场需要一条正经通道）、`remove`（按 id 批量删）、`subtitles`（把 `transcribe_audio` 的分段按配音片段的取段起点对齐铺成字幕，默认替换该配音区间上的旧字幕，避免重复生成时字幕堆积）。新增共享纯函数层 `shared/graph/timelineEdit.ts`（29 项单测）：`id` / `track` 刻意不在可改字段里（换轨等于换片段，避免把图片搬到 voice 轨），数值一律夹取到合法区间、只有「时长 ≤ 0」算无效指令，草稿 id 冲突自动加 `~n` 后缀而不是覆盖既有片段，结构不完整的脏片段原样留着不参与排布（绝不顺手丢数据）。字幕生成同时从渲染层 `features/script/timelineSubtitleFromTranscription.ts` **下沉到共享层** `shared/graph/timelineSubtitle.ts`（编辑器与 MCP 共用一份，零口径分叉），并顺手修掉一个既有缺陷：转写时间戳是**源文件时间**，此前未减去片段 `sourceOffsetSec`，配音片段只取源文件中段时字幕会整体前移（缺省 0 时行为不变，故存量不受影响）。**错误分级**：`op` 不认识、缺 `durationSec` 这类「API 用错」直接抛错让调用方重发；id 找不到（粗剪会切分并改名 `clip-1` → `clip-1~2`）、时长非法这类「数据问题」只记入 `failures` 继续跑其余指令——批量编辑里一条 typo 不该让整批白干，但失败项必须逐条回报、绝不静默跳过。工具面 51 → 52。

- **MCP 图片通路 + 时间线抽帧预览 `timeline_preview`（让 Agent 真能看到成片画面）**：前几刀把时间线打通到「能铺轨、能剪、能出片」，但 Agent 全程只能看到数字——它没法确认自己铺的画面对不对。本刀先补一条**图片通路**：MCP 协议层 `McpToolCallOutcome` 新增可选 `images`，响应里拼成 `content: [{type:'text'},{type:'image',data,mimeType}]`——多模态客户端能直接看到画面，纯文本客户端只会读到文本，不会因此失败（工具把图放在结果对象的 `mcpImages` 键上，在交给协议层之前摘出来：base64 不混进文本结果，也不会被审计日志记下）。在此之上新增 `timeline_preview`：用**导出同一条 ffmpeg 滤镜图**抽帧，转场 / 画中画 / 烧录字幕 / 水印都会出现在画面里——预览看到的就是成片，不是另画一套近似的预览。为此把 `encodeTimeline` 的输入准备与滤镜图构建抽成 `prepareTimelinePipeline` 供出片与抽帧共用（零口径分叉）；抽帧是**一次解码、多路输出**（`scale` 一次 → `split` → 每帧 `trim` + `-frames:v 1`），不是逐帧 `-ss` 重跑，且不落中间视频、不编码整片。时间点规划 `shared/graph/timelinePreview.ts` 与命令组装（同为纯函数，23 项单测）：默认按成片时长均匀抽 3 帧并**取每格中心**——开头常是淡入黑场、结尾常是淡出，取边界只会拿到黑帧；也可用 `atSec` 定点检查某一刻，越界夹取、重复合并、超上限截断，每次都如实回报。输出 JPEG 而非 PNG（单帧体积小一个量级），帧宽 160~1280 可调。工具面 52 → 53。

- **2D 帧动画 GIF 导出改为「先选资源库目录」（动图不再只能落进固定目录）**：检查器的「导出 GIF」此前只有一条落点（节点输出目录，缺省 `Assets/2D`），想放进别的资源库文件夹只能先导出、再自己去素材库里挪。现在点「导出 GIF」先弹既有的资源库保存对话框（`SaveAssetDialog`：资产库文件夹树 + 文件名），确认后按「合成 → 缓存暂存（`<cacheRoot>/Gifs`，不进资产库）→ `saveProjectAsset` 复制进所选文件夹并登记为图片资产 → 刷新素材库」落盘，结果提示资产库内相对路径。与 CutoutDialog / ComposerDialog 的「保存到资产库」共用同一条链路与同一套对话框，零新增旁路实现；取消对话框不产生任何落盘。接线契约测试锁住「按钮只开对话框、点击时不动磁盘」「确认回调四步顺序与 `folderId` 来源」「取消不落盘」，中英文案同步

- **AI 对话 `@` 引用选择器把 GIF 单列一类（动图不再淹没在一堆静态图里）**：GIF 在资产模型里仍是 `image`——缩略图、图谱节点、执行链路、批量导入判定一律不动（新增全局 `AssetType` 会牵动这些链路，收益却只是换个筛选标签）。改的是选择器自己的**筛选维度**：`@` 弹窗此前只有「全部 / 图片 / 视频 / 音频」四档，工程里 GIF 一多就只能在整库静态图里翻，现在新增「GIF」一档并与「图片」并列，卡片右上角徽标从笼统的「图片」改为「GIF」、无缩略图时占位图标用 🎞️，各档计数与空态 / 副标题文案（图片 / GIF / 视频 / 音频）同步。分类判定复用共享纯函数 `isAnimatedImageFilePath`（与对话流「动图预览必须走原文件」同一口径，将来动图格式扩到 `.webp` / `.apng` 时两处同时生效），非图片类型原样归类，视频 / 音频筛选行为逐字不变；中英文案同步

### Fixed

- **修复写进资产库的文件拿不到旁挂元数据（部件页「磁盘上有 PNG、素材库里没影」）**：`saveGraphRunMedia` / `saveGraphRunText` / `attachExternalGeneratedFile` 的「是否登记为资产」判定基于**入参字符串**，而落盘目标由 `join(root, dir)` 解析——两者对 `outputDir` 写法的容忍度并不一致：`normalizeProjectRelativeDir` 不去前导斜杠，于是 `/Assets/UIKits/x`（Agent 直传的 `ui_kit_extract.outputDir`、节点参数里手填的输出目录都可能是这种写法）被解析成 `<工程>/Assets/UIKits/x` **真的写进资产库**，而 `isUnderAssetLibraryDir('/Assets/UIKits/x')` 判否 → 不写 `.asset.json`、不建目录链、素材库扫不到，作业却照旧返回成功（MCP 部件导出因此表现为「跑完了但没有部件」）。修法三层：① `normalizeProjectRelativeDir` 一并去掉前导 `/`（绝对式写法按工程相对目录处理，写盘与判定同源）；② 主进程三处落盘改用**实际写入目录**（由落盘绝对路径反推）调用新共享纯函数 `shouldRegisterOutputInAssetLibrary`，判定不可能再与写盘分叉，库外目录统一「只落盘 + 返回内存 AssetInfo」（原先在库外目录也会登记，重启后资产凭空消失）；③ MCP 渲染作业侧把 `ui_kit_extract` 的 `outputDir` 归一后强制限定在资产库内（否则直接报错并给出默认目录），并在落盘后复查部件确实进了素材库（`assertPartsImported`）——「半成功」变成可读错误，不再静默。单测补前导斜杠 / 反斜杠 / 缓存根三组门禁用例
- **修复 dockview-vue 7.0.4 升级引发的 Studio 主窗口布局塌陷（竖栏贴左边、中间面板消失、点击无响应）**：`aae92b0` 把 `dockview-vue` 由 7.0.2 升到 7.0.4（为修掉「侧栏拖拽叠放后出现灰洞」），但 7.0.4 起 `DockviewVue` 的根节点从单个 `div` 变成 Fragment（dock 容器 `div` + 面板 Teleport 宿主），而 Vue 只会把父组件的 scoped 属性写到「单根」子组件的根元素上——内层 `div` 因此只拿得到 `class="studio-dock"`、拿不到 `data-v-*`。`StudioView.vue` 里 23 条 `.studio-dock …` 的 scoped 规则（含 `flex: 1; min-width: 0; min-height: 0`）编译成 `.studio-dock[data-v-*]` 后全部失配：dock 被压成 0 宽，竖栏成为唯一占据宽度的元素而贴到最左，中间整片空白且点不动（`readDockWidth` 取到的宽度、拖放后的 overlay 清理、`.studio-side-collapsed` 压制规则同时失效）。修法是让规则从本组件自己的元素穿下去——全部改写为 `.studio-main :deep(.studio-dock …)`，编译结果 `.studio-main[data-v-*] .studio-dock …` 稳定命中（特异性还提高一档）；dock 的 `flex: 1` 回归后竖栏自然回到最右，无需改动 DOM 顺序。新增守卫测试 `tests/studioDockScopedStyle.test.ts` 锁住这条约定与「dock 在竖栏之前」的顺序
- **Windows 沙箱命令不再弹出控制台窗口（补齐 6.0.0 那处修复漏掉的沙箱链路）**：6.0.0 修掉了「执行命令时反复弹出的命令行窗口」，但那只覆盖非沙箱命令——预载 hook（`dshHideChildWindowsHook`）只能改 Node `child_process` 的 `windowsHide`，而 Windows 沙箱（`@deepseek-ai/dsh-sandbox-windows-acl`）的子进程由原生 `CreateProcessAsUserW` 以受限令牌创建，并且**刻意不用** `CREATE_NO_WINDOW` / `CREATE_NEW_CONSOLE`（上游 spawn 模块注释与实测一致：受限令牌下带控制台隔离的子进程会在 DLL 初始化阶段以 `STATUS_DLL_INIT_FAILED`（`0xC0000142`）死掉）。于是宿主（GUI 主进程 → dsh）没有控制台可共享时，受限子进程只能新建一个控制台，表现就是每执行一条沙箱命令弹一次黑窗。本轮新增 `src/main/services/dshSandboxConsolePatch.ts`：把沙箱 spawn 的 `STARTUPINFO` 由 `STARTF_USESTDHANDLES`（256）改为 `STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW`（257）并置 `wShowWindow = SW_HIDE`（0）——只影响「新建控制台窗口如何显示」，受限令牌、沙箱模式、stdio 管道与 fail-closed 语义全都不动；若子进程最终共享了某个已有控制台，该标志不产生任何作用。落地两条：运行时在下拉 dsh 前对解析到的 dsh 依赖树打补丁（幂等，同一棵树只尝试一次；写盘失败只记一行日志，绝不影响对话），`scripts/bundle-dsh.mjs` 同步在 `out/dsh` 产物里预置同一处改动（安装目录只读时也能生效）。上游修好或换实现后本补丁自动失效：匹配不到调用点即静默跳过，绝不抛错。8 项单测锁住改写口径：两处 spawn 变体（管道 stdio / 继承 std handle）都改、缩进与其余字节逐字不变、幂等、结构体声明与无 `dwFlags` 的编码点不动、真实产物改写后仍是合法 ESM（`node --check`）、临时依赖树落盘与「已补丁」二次判断、构建脚本与运行时补丁的字面量防漂移。

- **AI 对话流里的 GIF 现在会动（消息卡不再只显示静态首帧）**：资产卡与消息气泡内 `@路径` 图片卡统一走 `getAssetPreviewUrl`（图片缩略图优先），而缩略图是 `nativeImage` 解码后写的 PNG——动图只剩第一帧，GIF 产物在对话里永远定住不动；点击大图预览因为取的是原文件，一直是动的，两者表现不一致。本轮把渲染层既有的「动图必须走原文件」口径（`resolveAssetPlaybackUrl`，资产媒体预览与资产编辑器在用）延伸到对话流两条渲染路径：新增 `features/media/animatedImagePlayback.ts` 收敛策略，`pickChatImageSrc` 只做 src 决策（动图且已进入播放态 → 原文件，其余一律「缩略图优先、缺失回退原文件」，非动图行为逐字不变），`observeInView` 与 `attachAnimatedImagePlayback` 负责「进入视口才换原文件、离开视口还原缩略图」，避免一屏多张 GIF 常驻解码（rootMargin 200px 提前预载）；`ChatAssetPreview` 用响应式观察（元素挂载后才开始观察、卸载即解绑），v-html 注入的气泡图片卡用命令式版本（节点被移除时自动停表）。动态图未进入视口前仍是静态缩略图占位，不改变首屏 IO 开销。10 项单测锁定决策边界（非动图即使用播放态也不换源、动图未进入视口仍是缩略图、缺原文件回退缩略图、缩略图缺失回退原文件、无 IntersectionObserver 时降级为始终可见、节点已脱离文档时绝不加载原文件）

## [6.0.0] — 2026-09-11

6.0.0 正式版（首个 6.0 稳定版）：内容为 6.0.0-alpha1 预发布验证过的同一批能力的完整快照，把 5.2「智能创作版」～5.5「2D 导演台」几条主线的落地成果一并交付——Agent 侧补齐项目级记忆、角色音色 / 声音克隆、智能粗剪与视频级媒体理解；本地视觉侧把内置 YOLO 从「能力底座」做成素材打标 / 一键抠图 / 精灵统一对齐等日常工具；2D 侧从舞台场景、骨骼装配摆姿一路做到动作资产容器、独立试播、帧序列 / sheet / GIF 产物与 Spine 骨架包导出；MCP 与工作流侧补齐节点类型自发现（`graph_node_types`）、单枚图标精修回炉、运行产物回注对话流与 Git 变更预览。相对 alpha1 另含两处 Windows 对话链路修复（执行命令时反复弹出的命令行窗口，以及 `NODE_OPTIONS` 预载路径被反斜杠转义吃掉导致的子进程 `MODULE_NOT_FOUND`）。本版为正式版（非 prerelease），会进入客户端自动更新的 `latest` 通道。

### Added

- **MCP 运行的工作流产物自动进入 AI 对话流（GIF / 拼版 / 成片直接出预览卡）**：此前只有 `generate_*` 这类同步生成工具会把落盘产物以预览卡追加到对话里；`task_run` 跑工作流的产物（`anim.2d` 的 `out-gif` 动图、`stage.2d` 的 `out-sheet` 拼版、输出节点成片）虽然写进了 `runStates` 与节点参数，但对话流没有任何读取通道，结果只能自己回图编辑器 / 素材库找。现在打通这条回路：`task_run` 受理即在主进程登记为旁路活动（`McpActivityTool` 新增 `task_run`，任务列表「MCP 生成」与执行日志同步可见），渲染层在任务终态后从任务图与 `runStates` 收集本轮「作品级」产物相对路径（新共享纯函数 `collectRunMediaPaths`：优先 `out-gif` / `out-sheet` / 输出节点成片末条，逐帧序列端口跳过、仅在完全没有作品级产物时才以单件末条兜底，按顺序去重并限 6 条防批量产物刷屏），随 `reportMcpTask` 终态回报新增的 `relativePaths` 回传；主进程把路径写进活动（`McpActivity.relativePath` 保留首条兼容单产物消费方，新增 `relativePaths` 承载完整清单），对话流据此逐条出预览卡（GIF 本就在图片白名单内，`<img>` 自动播放；多产物按 `asset:<id>:<i>` 各自去重，重复的延迟回调原地更新不重复插卡）。收集前先等任务写回完成（`waitForTaskIds`，30s 超时兜底），保证拿到的是物化后的相对路径而不是 dataUrl；受理失败 / 停止等异常路径同样收尾活动，避免活动一直挂在「运行中」。7 项单测锁定收集口径（GIF 优先且跳过逐帧 / 拼版 / 成片末条 / 无作品级时兜底 / 已有作品级不兜底 / 去重截断 / 未物化不收）
- **2D 舞台「动作帧序列 / sheet」成为节点产物（Agent / 工作流可直接取用）**：2D 骨骼编辑器的「导出序列帧」此前只能在弹窗里手动导出，是渲染层局部能力。现在同一套逐帧合成与拼版接进节点执行器：`stage.2d` 节点设 `stage2dAnimFps`（6 / 8 / 10 / 12 / 15 / 24，0 = 关闭，默认关闭）并带自定义动作（`stage2dAction`）时，运行节点即按该帧率采样动作逐帧合成透明 PNG，并从两个新端口输出——`out-frames`（逐帧帧序列图库，与单帧舞台图分开，避免下游「收集上游图片」把整套动作帧当素材序列吃掉）与 `out-sheet`（一张自适应拼版 PNG），同时全部落盘为工程图片资产、帧数 / sheet 路径 / 逐帧路径写回节点参数（`stage2dAnimFrameCount` / `stage2dAnimSheetRelativePath` / `stage2dAnimFramePaths`）；帧率为 0、无自定义动作或无骨骼装配时保持「只出单帧舞台图」的原行为，单帧合成或落盘失败只跳过该帧、绝不牵连整轮 cook（与动图 GIF 产物同一容错口径）。帧时刻表与编辑器导出同口径（帧数 = round(时长 × 帧率)，**不含终点**，循环动作首尾天然无缝），收敛为纯函数 `buildStage2dFrameTimes` 单一来源，超长动作夹到 240 帧上限防爆。弹窗导出区新增「帧率会写入节点、运行即产出帧序列 + sheet」说明与「最近一次运行产出 N 帧 + sheet（路径）」回显，且手动导出的帧率会写回节点，手动导出与节点产物保持同一档；`graph_node_types` 能力说明同步点出 `stage2dAnimFps` 语义，Agent 可自行发现；新增 7 项单测（帧率归一化 / 帧时刻表边界 / 执行器端到端产出端口值 + 节点参数 + 落盘次数）
- **AI 对话里的 Git 变更预览（文件清单 + 行级 diff，全程只读）**：agent 在工程里改完文件后，此前只能自己去 git 客户端翻看改了什么。现在每轮运行结束会自动在对话中追加一张「变更预览」卡：列出这一轮真正被改动的文件（新增 / 修改 / 删除 / 重命名 / 复制 / 未跟踪 / 冲突徽标 + 逐文件 +N/-M 行数），点开文件才按需拉取该文件的统一 diff 并逐行染色（新增绿 / 删除红 / hunk 蓝），支持刷新重采与折叠，随会话持久化（diff 不落 localStorage，展开时现取）。去重基于内容指纹：发送前静默记录基线指纹，运行结束时只筛指纹变化的文件，因此一轮最多一张卡、上一轮展示过且未再改动的文件不会重复刷屏；未跟踪文件由主进程读全文合成「新文件全新增」diff，二进制与超大 diff 分别给出提示。实现：主进程新增只读 `gitService`（`rev-parse` / `status --porcelain=v1 -z` / `diff --numstat` / `diff -U3`，`execFile` 直调不经 shell、路径二次 resolve 不可越出工程、`core.quotepath=false` 保证中文路径可读、`GIT_TERMINAL_PROMPT=0` + `GIT_OPTIONAL_LOCKS=0` 不弹凭据不抢锁），找不到 git / 不在仓库内 / 命令失败一律降级为 `reason` 返回而不抛异常（预览失败绝不打断对话）；新增 `git:status` / `git:file-diff` 两个 IPC 与 `StudioApi.getGitStatus` / `getGitFileDiff`；格式解析全部收敛到 `src/shared/git.ts` 纯函数（porcelain -z 的 rename 双字段、numstat 的 `{old => new}` 折叠路径、`+++` 头不被误判为新增行、未跟踪 diff 合成、相对路径越界校验），11 项单测覆盖
- **2D 帧动画运行即产出 GIF（MCP / 工作流也能拿到动图产物）**：GIF 合成此前只存在于检查器的「导出 GIF」按钮里（UI 动作），`graph_edit` / `task_run` 等 MCP 链路无法触及——外部 Agent 拿不到动图。现在 `anim.2d` 新增 `animGifFps` 参数（0 = 关闭，默认关闭以保持原有「只切帧」行为与耗时；上限 24fps）与 `out-gif` 输出端口：运行切帧后把逐帧 PNG（含「特效透明化」键控结果）交给新上下文能力 `composeGifFrames`（渲染层复用既有 `composeAnim2dGif`，零改动）合成动图，经 `saveRunMedia` 以 `image/gif` 落盘为工程图片资产（默认随节点输出目录配置，素材库自动可搜），并把 `animGifRelativePath` / 帧数 / 尺寸写回节点参数（检查器展示「已输出 GIF：{路径}（{N} 帧 @ {fps} fps）」）；帧率为 0、帧数不足 2 帧或渲染层未注入能力时不产出，既有链路行为不变。接线：`NodeExecuteContext` / `GraphRunOptions` 新增 `composeGifFrames`，任务商店 `graphTasks`（后台 cook / MCP）与前台运行会话 `useGraphRunSession` 两处注入，`task_run` 因此同源生效；检查器新增「运行输出 GIF」帧率下拉；`NodeTypeDefinition` 新增可选 `description` 并随 `graph_node_types` 返回，外部 Agent 可自发现 `animGifFps` 语义而无需猜参数名；3 项执行器单测锁定「开启 → 产出 out-gif 且落盘」「关闭 → 纯切帧」「未注入能力 → 不产出」
- **2D 序列动画 GIF 导出（`anim.2d` 从「只能逐帧看」到「可直接交付动图」）**：检查器的动画预览此前只有播放 / 帧率 / 循环 / 帧格，产物只能以 PNG 序列交付——新增「导出 GIF」按钮：用预览同一份切帧结果（含「特效透明化」的键控透明）按当前帧率合成动图，循环开关决定无限循环还是播放一次，透明背景原样保留（GIF 为单透明索引），落盘为工程图片资产（默认 `Assets/2D`，随节点输出目录配置）并自动刷新素材库；实现为零依赖纯 TS 编码器 `shared/media/gifEncode`——自研 GIF89a 写入（全局颜色表 / NETSCAPE 循环扩展 / 图形控制扩展 / LZW 码流与数据子块打包）配合跨帧中位切分量化（索引 0 固定留给透明色、5 位/通道最近色缓存查表），主进程落盘侧已有 `image/gif` → `.gif` 资产类型与媒体解码支持，故不新增任何运行时依赖（与 jpeg-js / pngjs 的既有取舍一致）；渲染层 `composeAnim2dGif` 负责逐帧解码、等比缩放（上限 512 控制体积与耗时）与 RGBA 采样；13 项单测内置 GIF 解析器与 LZW 解码器做逐码往返验证（覆盖 256 色随机大图的码长增长与字典写满重置、高重复图案的长字典链、多帧共用全局调色板互不串码、透明索引与入参校验）

- **MCP 单枚图标精修回炉工具 `graph_icon_refine`（图标包链路「某一枚画糊了」远程回炉）**：此前「整版图标表 → `image.gridSplit` 切格 → `image.iconPack` 打包」链路的逐枚精修（`iconRefine`）只有 dive 弹窗里的「重画这一枚」按钮，外部 Agent / MCP 无法触及——只能在图里手工删格重跑或整版重生成。新增工具：`assetId` + `splitNodeId` + `cellKey`（如 `1-1`）定位某一枚，`hint` 说明不满意点（或 `prompt` 直接给指令）→ 按整版画风重画这一枚方形图标卡片 → 写回同源打包节点的逐枚覆盖 `iconPackCellRefines` → 默认重跑打包节点、用精修图顶替该格 PNG（`repack: false` 可只写回）；返回 `cellKey` / 该枚名字 / `packNodeId` / 实际使用的指令 / `repacked`。实现上把弹窗的精修链路抽成共享执行器 `runIconRefine`（渲染层），弹窗与 MCP **共用同一实现**，不再有两套口径：上下文与指令来自既有纯逻辑（`resolveIconRefineContext` / `buildIconRefineInstruction`），整版源图解析复用 `resolveNodeUpstreamImageUrl`（与编辑弹窗源图逻辑对齐），单格裁切复用 `composeImageGridCell`（`edgeInset: 'auto'`，与打包同一 canvas 口），生成模型 / 服务实例克隆上游整版节点保证画风一致；写回新增共享纯函数 `withIconPackCellRefine`（不可变、只动本格、经 `normalizeIconPackCellRefines` 归一化，3 项单测覆盖）；MCP 侧经新增 IPC 信道 `MCP_GRAPH_ICON_REFINE`（渲染层执行生图 + 打包，10 分钟轮询预算）回报，`graph_edit` 同款「编辑器打开时拒绝写入」保护同样适用；打包重跑用任务商店 `invalidatedNodeIds` 禁用该节点旧 done 结果，避免复用缓存导致精修图不生效；外部 Agent 调用期间应用内可见活动——主进程登记 `McpActivity`（新工具类型 `graph_icon_refine`），任务按钮角标与任务列表「MCP 生成」区出现运行中条目（终态后归档到近期列表并给出资产路径），执行日志同步生成 `MCP graph_icon_refine` 会话、素材库资产卡片显示旋转角标（`begin` 新增可选 `assetId`：运行中即可定位资产——精修要求该图编辑器关闭，卡片角标是应用里唯一能直接看到「这一枚正在被重画」的地方；同一位置角标 MCP 活动优先于视频打点态，列表视图在资产名左侧显示旋转圆点）；`McpActivity` 新增 `detail` 字段（界面副行优先于 `model` 展示，这里用于显示「修正：…」或「按整版画风重画这一枚」）
- **MCP 节点类型清单工具 `graph_node_types`（外部 Agent 自发现可建节点）**：此前 MCP 只有 `graph_edit`（`node_upsert` 传 typeId）与 `graph_read`（读已落盘图），Agent 想知道「这张图能加哪些节点 / 新节点叫什么类型」只能靠猜或试探——猜错的 typeId 会被 graph_edit 跳过并记入 warnings。新增只读工具 `graph_node_types`：列出**与 graph_edit 的 `node_upsert` 校验同一白名单**的节点类型（清单取自共享常量 `MCP_GRAPH_EDIT_SCOPE` = 宿主资产子图 + `listAddableNodeTypes`，两者永不脱钩），每项含 `typeId` / 名称 / 分类 / 资产类型 / 端口（连线 `fromPort` / `toPort` 用的 id、方向、数据类型、是否多连）；`includeParams: true` 附带默认参数作为 `node_upsert` 的 `params` 起点，`typeId` 精确查单类型且对「不存在」与「存在但不可添加（输出 / 边界节点）」分别给出可区分的提示；新增节点类型（如 `stage.2d` / `image.gridSplit` / `image.iconPack`）随注册自动进入清单，无需改工具代码；契约单测锁定「清单内类型 graph_edit 全部能建、清单外被跳过」（对应 `tests/mcpGraphEdit.test.ts`）
- **Spine 骨架包导出（5.4「Spine 骨骼拆件与装配数据」导出侧 / 5.5「骨骼装配与摆姿」Spine 导出待办句落地）**：stage.2d 编辑器「骨骼」页新增「Spine 骨架包」导出——把挂到关节的可见部件层按放置计划从源图裁出实际绘制主体、缩放到部件页尺寸成独立透明 PNG 页；共享纯函数层 `shared/gameAssets/stage2dSpineExport` 做全部几何换算（root 骨承载舞台根锚点、y-down→y-up 翻转即局部 y 取反 / 旋转取反并入 setup pose、位图不翻转、每挂点生成 attach 子骨承载偏移与部件旋转、ground 锚点=图像底边中点故 region 中心上移半高、部件名安全化与槽名去重），输出 Spine 3.8 `skeleton.json`（bones / slots / skins region）+ `.atlas`（每部件一页）；渲染层 `composeStage2dSpineExport` 像素拼装与纯函数共用同一放置计划口径（12 项几何单测）；部件页落 `Assets/2D/Spine/<包名>/` 工程媒体自动入库，skeleton.json 与 .atlas 同目录写工程文件，供 Spine 编辑器 / 引擎直接导入。立绘自动拆件（剥层切分半自动工具）仍待办
- **2D 动作资产独立试播宿主（5.5「动作资产独立预览宿主」落地为素材库浮窗）**：素材库双击 2D 动作资产或右键「🏃 试播 2D 动作」即开全局浮窗（复用 StudioFloatingWindow）——直接用动作资产自带的装配快照 + 动作帧实时 FK 骨架试播：播放 / 暂停 / 停止、进度拖拽即时采样、循环 / 单次随动作数据、静态自适视口（绑定位 ∪ 全部关键帧取景，播放不跳框）；空帧 / 单帧定格 / 无装配分别给出「先回 2D 骨骼编辑器补帧再存」「不可循环」「无装配」引导文案，正常资产提示可在其他 2D 骨骼节点编辑器「📥 载入素材库」选中即载回精修（骨架用与 2D 骨骼编辑器同源的 `computeStage2dRigTransforms` / `sampleStage2dAction` 纯函数，观感与编辑/导出一致）
- **2D 动作资产容器（5.5「导出与资产出口」动作资产落地）**：素材库新增数据型资产类型 `motion2d`（双语命名「2D 动作」/ 图标 / 工具栏「新建 2D 动作」，主进程 createAsset 自动播种标准人形装配 + 空动作包）；动作资产包 `shared/gameAssets/stage2dActionAsset` 纯函数层把「动作 + 创作装配快照」归一化为可入库纯 JSON（含 pack / unpack / 容错单测）；stage.2d 编辑器动作区新增「💾 存为动作资产」（当前动作 + rig + 摆姿写入素材库，默认名取动作名，成功刷新并提示跨节点可复用）与「📥 载入素材库」（下拉列出全部 2D 动作资产，载回即试播——按关键帧关节 id 命中检测，0 命中拒载提示装配不匹配、无动作帧提示先回编辑器）；动作因此从「节点 params」升级为可复用的工程内资产，跨 rig 以关节命名映射生效、未命中关节自然忽略；motion2d 暂无独立编辑窗（双击已接入素材库试播浮窗，见上），Inspector 仍可看元数据 / 改名，主入口是 2D 骨骼节点编辑器
- **从表演视频生成骨骼关键帧动作（5.5「骨骼装配与摆姿」参考视频待办落地）**：stage.2d 编辑器「骨骼」页动作区新增「🎬 从视频生成动作」浮窗——选工程视频资产后预载元数据取时长，按帧率（4~24fps、单条上限 60 帧）均匀抽帧（复用主进程 ffmpeg 帧采样桥），逐帧 YOLO pose（跟随上一帧跟踪 / 平均置信最高选主角色，支持镜像参考），`solveStage2dPoseFromSkeleton` 逐帧反解为 pose 关键帧（空帧剔除、补动作起始帧、可选闭环收尾帧）；生成结果以「custom」动作进入既有「动作试播」（播放 / 定格 / 导出动作帧链路全部复用），点「保存」即随节点 params 的 `stage2dAction` 持久化（graph schema / 保存链路 / 参数桥接层单测），重开节点自动恢复该动作
- **帧动画 sheet 循环试播（5.5「2D 导演台」动作与循环预览收尾）**：素材库右键任意图片资产 →「帧动画试播」浮窗（复用 StudioFloatingWindow）——`frame.animGen` / `anim.2d` 产出的网格序列 sheet PNG 由渲染层 `resolveAssetFrameSheetGrid` 从生成内图软解析 rows×cols 自动预填，普通多帧 PNG 手填行列即可切；播放器 `SheetFramePreview` 用 rAF 按帧率（2 / 4 / 6 / 8 / 10 / 12 / 15 / 24 / 30fps）行优先逐格切帧循环试播（循环开关、单帧步进、帧计数、整张网格总览点击跳帧），透明棋盘底直查接缝与抖动；通用播放组件可再挂到任意宿主
- **导出与资产出口：动作帧序列导出（5.5「2D 导演台」续）**：stage.2d 编辑器「骨骼」页新增「导出动作帧」——选中试播动作按帧率（6 / 8 / 10 / 12 / 15 / 24fps）把动作 cook 成透明 PNG 序列帧（复用合成管线 `composeStage2dCanvas`，逐帧采样首尾衔接可无缝循环），并自动拼一张水平序列 sheet（`composeStage2dFrameSheet` 渲染线程本地拼版，自动等比缩放控制尺寸）；帧与 sheet 经宿主 `saveGraphRunMediaForNode` 落盘为工程图片资产（默认 `Assets/2D`，可随节点输出目录配置），素材库自动刷新即可拖回预览 / 交给引擎循环播放；导出不入节点 params / generatedImages（动画帧是复用资产而非节点产物），编辑器显示导出进度与结果
- **动作与循环预览：pose 关键帧循环试播（5.5「2D 导演台」续）**：`shared` 层新增动作纯函数层 `stage2dAction`——秒制 pose 关键帧插值循环（逐关节最短路径角度插值、`{}` 帧=回绑定姿势可平滑回绕、循环对时长取模 / 非循环夹取，19 项新单测）与内置动作预设 `stage2dActionPresets`（待机呼吸 / 挥手 / 欢呼 / 节奏摇摆，按人形模板关节命名，播放到任意 rig 时命中的关节照常驱动）；stage.2d 编辑器「骨骼」页新增「动作试播」区块——选内置动作即循环播放、暂停 / 停止回到试播前摆姿、可一键把当前采样帧「定格」为你的摆姿；拖关节 / 滑杆摆姿、人形模板、图片反解应用与切离骨骼页、关闭浮窗都会自动停止试播；动作数据结构同时是 P1「Spine 关键帧动画编辑器」时间轴的本地契约
- **素材视觉打标**：资产入库 / 打开工程时对图片与视频首帧跑内置 YOLO 本地检测（全程离线）——COCO 80 类对象标签按类聚合 + 逐框主体位置（原图像素坐标）写入资产旁挂 meta（`asset.visionTags`，`shared/visionTags.ts`）；已有结果自动跳过、替换媒体 / 重新导入自动重打，模型未就绪时打标自动跳过、模型可用后打开工程即补齐。素材卡直接展示对象标签 chip（中文名 × 数量，最多 3 个 + 更多），资产库搜索同时匹配名称与视觉标签，为「资产语义检索（P1）」铺好本地标签数据源
- **素材视觉打标：弱置信度标签弱化**：置信度 <60% 的对象标签按「疑似」处理——素材卡与素材检查器以「疑似」前缀 + 弱化样式展示并附低置信度提示；COCO 80 类不含蝴蝶、蜻蜓等细分类，模型会把蝴蝶强行归为鸟（实测 41%~64%），弱化展示避免用户误当可靠结论
- **音效库**：内置 22 个常用音效预设（转场 8 / UI 7 / 环境 7，中英双语，`features/timeline/sfxPresets.ts`），一键「生成并上轨」复用 AI 音效生成管线；分类浏览 + 资产库声音一键「导入上轨」
- **项目级 Agent 记忆**：工程 `.aiartengine/memory.md` 跨会话沉淀项目偏好（风格 / 机位 / 角色一致性 / 其它），工程创建 / 打开时由配置自动生成基线，每轮对话注入 persona（截断 4000 字符）；MCP 工具 `project_memory_read / append / write`
- **角色音色 / 声音克隆**：工程 `.aiartengine/voiceProfiles.json` 角色音色档案（角色 → 音色 id / 克隆参考音频），配音节点按角色（`generateSpeechCharacter`）自动取档实现跨镜头一致配音；`referenceAudio` 透传火山方舟声音复刻（few-shot voice clone）；声音节点检查器「角色音色」下拉 + 档案管理对话框；MCP 工具 `voice_profile_list / upsert / delete`
- **智能剪辑（AI 粗剪）**：`shared/graph/smartCut.ts` 依据视频素材标题 / 分镜描述编排视频轨顺序、每段时长与转场；时间线「智能粗剪」调用剧本节点文本模型生成方案，预览对话框可调时长与转场后一键应用（仅重排视频轨，其他轨保留）
- **视频级媒体理解**：媒体质检从视频首帧升级为多帧序列审核——`shared/graph/videoReview.ts` 按时间均匀抽帧（含首末帧），主进程 ffmpeg 按时间戳取帧（`video:extract-frames`），质检执行器图片优先、帧补位（上限 6 张），帧数 >1 时提示词追加「同一视频时间切片」说明，无 ffmpeg 自动回退首帧
- **人声 / 伴奏分离**：时间线「人声伴奏分离」把选中片段音源拆为对白与伴奏（内置 ffmpeg 中置 / 侧置声道提取，`shared/graph/audioSeparation.ts` 纯函数），产物落 `Cache/Separated/<stem>/`，对齐原位置分别上配音轨与音乐轨，混音器调比例后再混音导出；第三方 AI 分离接入位已预留（配置 `AUDIO_SEPARATION_API_URL` 即启用）
- **BGM 音乐生成接入百炼 Fun-Music**：MiniMax `music_generation` 自 2026-08-20 对新用户 / 免费用户停服，新增通义千问（DashScope）提供商 Fun-Music 音乐生成平替——注册 `fun-music-v1` / `fun-music-preview`（audio 模态，`/api/v1/services/audio/music/generation`，仅华北2北京，邀测需在百炼模型广场开通），设置页支持勾选 audio 模态、门面 / MCP / 时间线 BGM 生成链路自动选型；MiniMax 旧接口保留供历史付费用户继续使用
- **本地一键抠图（离线）**：内置 YOLO 实例分割升级为软掩码通道——掩码以整张 letterbox 画布的网格随 letterbox 几何回传，渲染层 `shared/yoloCutout.ts` 纯函数管线完成网格 → 原图坐标双线性采样、多实例取 max 合并、置信度阈值二值化与可分离盒式羽化（均有单测）；资产检查器图片条目新增「本地抠图」一键入口：自动识别画面主体、多主体勾选保留、掩码阈值 / 边缘羽化 / 裁剪到主体可调，透明棋盘格实时预览后保存为透明 PNG 落 `Assets/Cutouts` 自动入库，供图流程与时间线 overlay 直接使用；png/jpeg 直接走主进程解码保持原分辨率，webp 等由渲染层 canvas 解码兜底
- **精灵统一对齐（2D 游戏资产 5.4 起步）**：`shared/gameAssets` 统一对齐纯函数层——由透明通道求主体外接框，按统一画布等比缩放并以中心 / 脚底锚点就位（`spriteGeometry.ts`），多帧平移去抖估计（掩码 + 灰度代价搜索），`spriteManifest.ts` 构建带锚点的 sprite-batch 清单（全带单测）；节点图新增「精灵对齐」`image.align` 节点（承接本地抠图产物）——参数态 `imageAlign`（画布 / 锚点 / 主体高度占比 / 地面留白 / 超宽收缩），执行器经渲染层 `composeImageAlignCanvas` 本地像素合成、下钻检查器可调参数并预览，为角色差分 / 特效序列 / 骨骼拆件 / UI 部件提供统一几何前置
- **2D 舞台场景落地（5.5「2D 导演台」起步）**：`shared/gameAssets/stage2dScene` 舞台共享层——统一画布 + 按 z 序精灵层叠放的场景状态 / 归一化夹取 / 逐层锚点落位放置计划（复用精灵统一对齐几何、ground 层共踩同一地面基线，带单测）；节点图新增「2D 舞台」`stage.2d` 节点——参数态 `stage2dScene` 入 GraphNodeParams 随 free canvas 图持久化，新建节点播种默认舞台场景，右键「2D」分组可添加，为多精灵按锚点就位 / 换装拼接 / 骨骼摆姿预览的独立平面舞台铺好共享地基
- **stage.2d 执行器接线与像素叠绘（5.5 地基续）**：上游精灵（如级联 `image.align` 输出）自动成层 `stageSceneWithUpstreamSources`（复用同序层 id / 对齐参数，重跑不抖动，带单测），渲染层新增 `composeStage2dCanvas`——多精灵层按 z 序依锚点放置计划叠绘单帧透明 PNG；`executeStage2dNode` 端到端接线（像素源逐层解析 → 合成 → 物化落盘 → 图库双输出，层随 params 持久化），前/后台两条运行路径均注入合成器
- **YOLO pose 反解赋起始姿势（5.5「2D 导演台」续）**：`shared` 层新增纯平面 FK 姿势反解 `stage2dPoseSolve`（无 THREE：自根向下逐骨把 rig 子链方向贴到关键点方向、只动旋转保留自身比例、低置信不驱动、flip 镜像换边 + 水平反射、torso 中髋→中肩）与一键人形模板 `stage2dHumanoid`（中性站姿，命名已按可驱动约定）；stage.2d 编辑器「骨骼」页新增两个入口：按画布重建人形骨架、「从图片反解姿势」浮窗（图片素材 → 自动 YOLO 检测 → 逐段命中状态 chips → 应用覆盖 pose，视口立即按 FK 显示）；角色命名含 chest/shoulder/elbow/wrist/hip/knee/ankle + L/R 即自动参与驱动（11 项新单测）
- **2D 骨骼装配与摆姿编辑器（5.5「2D 导演台」续）**：stage.2d 编辑器左栏分「层/骨骼」两页——骨骼页可加/删关节、改名、换父级、调绑定偏移，把部件层挂到关节并微调挂点 X/Y；摆姿用旋转滑杆或直接在视口拖关节（骨骼线 + 关节叠层随画布缩放平移，FK 实时驱动子链与挂件），pose 只覆盖旋转、可一键回绑定姿势；挂到骨骼的层在合成时以自身锚点对准挂点并随关节旋转，`composeStage2dCanvas` 与 stage.2d 执行器同步消费 rig/pose（导出帧与编辑器预览一致）；rig/pose 随节点 params 持久化，参数 schema / 编辑器 api / 保存链路与会话状态全接线（桥接层单测）
- **2D 骨骼装配共享层（5.5「2D 导演台」骨骼摆姿地基）**：`shared/gameAssets/stage2dRig`——关节层级（相对父关节的绑定偏移与旋转）+ attach 槽（舞台层挂到关节）+ 平面正向运动学：父关节旋转带动子关节与挂点、pose 只覆盖旋转不改写绑定值（可随时回绑定姿势）、父关节缺失或成环自动断链挂根、角度收敛到 (-180,180]（均有单测）；该结构同时作为 5.4 导出 Spine `skeleton.json` 的目标契约，供后续编辑器装配面板与拖动摆姿接入
- **2D 舞台正交视口与层微调（5.5「2D 导演台」续）**：舞台编辑器视口升级为正交视口——滚轮以光标为锚缩放、拖拽平移、复位自动适配画幅，栅格与 ground 基线 / 中心十字参考线可开关；新增层手动微调 `offset`（「微调层」模式下拖拽选中层，或数值输入 / 一键归零），微调叠加在锚点自动落位之上，共享层负责补默认值、越界夹取与放置计划叠加（均有单测），旧场景缺省偏移自动回落 0
- **2D 舞台编辑器（5.5「2D 导演台」）**：双击 `stage.2d` 节点下钻独立 2D 舞台编辑器——层列表按 z 序叠放（上移/下移、显隐、移除，从资产库添加精灵即按锚点就位）、舞台参数（统一画布尺寸、ground 地面语义与留白）、选中层参数（中心/脚底锚点、内容占高、地面留白、限制宽度），透明棋盘视口经 `composeStage2dCanvas` 实时合成预览；「应用到节点」把舞台参数与合成帧一并写回，卡片立即显示结果。同时修复 `stage.2d`（note 分类）双击被误判成可记事本节点、弹出记事本的问题

### Fixed

- **Windows 上 AI 对话过程中不再频繁弹出命令行窗口**：dsh 运行体的子进程服务（`@deepseek-ai/dsh-subprocess-local`）spawn 时只传 `cwd` / `env` / `stdio` / `detached`，没设 `windowsHide`；而宿主是 GUI 进程（没有控制台窗口），于是 agent 每执行一条命令（`bash -c`、`git`、`node`…）Windows 都会新建一个可见控制台窗口，表现为对话期间反复闪黑窗。上游修好前由启动参数兜底：每次拉起 dsh 前在 dsh home 写一份预载 hook（`aiart-hide-child-windows.cjs`），把 `child_process` 各启动 API（`spawn` / `spawnSync` / `fork` / `exec` / `execFile` / `execSync` / `execFileSync`）的 `windowsHide` 默认置为 `true`——只改这一个默认值，参数形态、返回值、事件语义与调用方传入的 options 对象都不变（hook 在对象副本上补，不 mutate 入参）；hook 幂等（IIFE + 全局哨兵，被 `--require` 与 `NODE_OPTIONS` 各预载一次也只生效一次）且任何失败静默忽略，绝不拖累对话。注入覆盖两条路径：node 直启用命令行 `--require`（已实测 dsh 的 ESM `import { spawn }` 同样被 live 接管），npx 现场拉包与 dsh 内部再拉起的 Node 子进程走 `NODE_OPTIONS`（路径含空格用双引号包裹，Node 只认双引号；且路径一律换成正斜杠——Node 分词该变量时把 `\` 当转义符吃掉，原生路径 `C:\Users\…\hook.cjs` 会变成 `C:Users…` 让子进程启动即抛 `MODULE_NOT_FOUND`（requireStack: `internal/preload`），命令行 `--require` 参数没有这层解析故仍用系统原生路径）；顺带补上我们自己两处 `spawnSync`（`node --version` / `npm config get cache`）遗漏的 `windowsHide`；新增 14 项单测（vm 沙箱逐一锁定各 API 的参数形态 / 选项保留 / 幂等 / 显式 `false` 也覆盖，外加真实 Node `--require` 与 `NODE_OPTIONS` 两条预载链路的端到端用例）
- **GIF 动图预览不再退化成静态首帧**：`anim.2d` 导出的 GIF 在检查器里预览时常只有第一帧、不播放动画——图片预览走 `getAssetPreviewUrl`，而它对图片返回的是 `.aiartengine/thumbs/` 下的缩略图 PNG（`nativeImage` 解原图所得，GIF 只剩首帧），且仅在缩略图尚未生成时才临时回退原图，故表现为「第一次打开会动、之后不动」。新增共享 `isAnimatedImageFilePath`（GIF 集合，可扩展）与渲染层 `resolveAssetPlaybackUrl`：动图预览改走 `getAssetFileUrl` 原文件（`studio-media://` 已按扩展名给出 `image/gif`，`<img>` 自动播放动画），静态图仍用缩略图省内存与 IO；资产检查器 `AssetMediaPreview` 与资产编辑器 `AssetEditor` 两处大图预览统一走该入口，列表 / 节点卡缩略图保持静态首帧不变（缩略图逐张播放既费内存也失去缩略图意义）
- **GIF 动图不再显示「一键抠图 / 智能构图 / 提取 UI 部件」入口**：这三项本地处理都只对单帧像素生效（`<img>` 载入 GIF 后 canvas 取到的是播放中的某一帧，产物也注定是静态 PNG），对动图既不可预期也无意义——`AssetInspector` 的 `cutoutSourcePath` 现复用 `isAnimatedImageFilePath` 识别 GIF 并直接置空，三个入口区块随之隐藏；静态图（png / jpg / webp）入口保持不变

## [6.0.0-alpha1] — 2026-09-09

6.0.0-alpha1 内部预发布（首个 6.0 alpha 构建）：内容为当前 `main` 上 [6.0.0]（5.2 智能创作版）的完整快照。本版主要用于验证 GitHub Actions 三平台自动构建 → 静默安装 + 启动冒烟 → GitHub Release 自动发布全链路；预发布版本会标为 GitHub prerelease，不会被作为 `latest` 推给 5.x 稳定版用户。

## [5.0.7] — 2026-08-31

5.0.7 体验优化版：缩小安装包、加快安装解压——内置 dsh 运行体（`resources/dsh`，约 200MB）只保留运行必需文件，剔除 sourcemap、类型声明、测试与文档目录、Markdown 与点文件后，文件数 -55%（29899 → 13517）、体积 -36%（204.5MB → 130.6MB）。NSIS 安装逐文件解压与杀软扫描开销随之大幅下降，全新安装明显更快，安装包下载也更小。

### Changed

- **dsh 以目录形态直接进包，放弃 zip 解压方案**：早期 5.0.7 曾把 dsh 压成单文件 zip、首启解压到用户目录——升级会破坏运行体文件权限、解压需等待数秒且旧版解压结果在新版变更后成为 200MB 孤儿垃圾，故回退为 `resources/dsh` 目录直接进包：安装即用、随应用升级、权限继承安装目录；删除解压进度 UI 与相关 IPC；首次启动自动后台清理旧版遗留的 `userData/dsh-runtime`
- **dsh 运行体裁剪（含误删防护）**：`scripts/bundle-dsh.mjs` 复制依赖闭包时过滤非运行文件（`*.map`、`*.d.ts`、`test`/`docs`/`examples` 目录、`*.md`、仓库/工具配置类点文件），保留 `LICENSE`、`CHANGELOG` 等合规文本；`dist/` 目录与数据类点文件（如 `.manifest.json`）受保护不过滤；新增**引用可达性校验**——扫描产物内全部 JS 的相对 `require`/`import`，对照源包区分「裁剪误删」与「可选引用」，误删即中止构建；裁剪后 dsh 131.4MB / 13586 文件，安装包 153.8MB（较早期全量版 -38%）

### Fixed

- **测试文件 lint 清零（`npm run lint` 恢复 0 error）**：`GraphRunResult.error` 本就是可选字段，4 处 `(result as any).error` 是多余 cast（`no-explicit-any`），改为直接读 `result.error`；`uiKit.test.ts` 九宫格解构去掉 3 个未使用变量（`no-unused-vars`），改用位置留空并对齐 3×3 row-major 顺序注释

## [5.0.6] — 2026-08-31

5.0.6 修复版：恢复安装包内置 dsh 运行体——electron-builder 26 的 copyDir 过滤会丢弃「复制源根目录下的 node_modules」，导致 5.0.4 / 5.0.5 安装包 `resources/dsh` 只残留 package.json，用户首启被迫走 npx 联网下载（1–2 分钟）。本版修复后安装包重新自带约 200MB dsh 运行体，开箱即用。

### Fixed

- **dsh 内置运行体重新进包**：`extraResources` 复制源由 `out/dsh-bundle` 改为其下的 `node_modules`（复制源根即目录本身，绕过 electron-builder 26 的过滤缺陷），安装包恢复完整 dsh 运行体
- **dsh 启动不再因 HMR 插件崩溃**：dsh 0.1.1-rc.2 的 headless 启动会无条件创建 `cordis-plugin-hmr`，其要求 loader 能访问 Node 内部模块（`loader.internal`）。内置 Node（Electron 44 / Node 24）下此前未注入 `--expose-internals`，启动即抛 `failed to apply loader entry … (cordis-plugin-hmr): --expose-internals is required for HMR service`。现在以 Node 直启 dsh 时注入该 flag（内置/系统 Node ≥22 均支持），对话恢复正常
- 5.0.4 / 5.0.5 已安装用户可通过自动更新升级到 5.0.6 修复；已装 5.0.5 的升级请求会被 `latest.yml` 正常接收

## [5.0.5] — 2026-08-31

5.0.5 新版本：**dsh 运行时离线打包**——DeepSeek Harness 运行体与 Node 运行时随安装包内置，执行复用 Electron 内置 Node（`ELECTRON_RUN_AS_NODE`），用户无需安装系统 Node 22.19+，也不依赖 npx 联网拉包，开箱即用。

### Added

- **dsh 运行时离线打包**：dsh 运行体随应用分发，`resolveNodeCommand()` 优先使用内置 Node（Electron `process.execPath` + `ELECTRON_RUN_AS_NODE=1`），未命中才回退系统 `node`
- harness 状态检测与提示同步更新：识别内置 Node（Electron 44 内置 Node 24.x），不再出现「请先安装 Node.js」引导
- 文档同步：README（中/英）、dsh 使用文档、官网使用手册（中/英）均已更新

### Docs

- 路线图重构为按优先级划分的 P0 / P1 / P2 方向；P0「dsh 运行时离线打包」本次完成

## [5.0.4] — 2026-08-31

5.0.4 新版本：引入 Skill 技能系统——对话 Agent 自动注入内置创作技能（分镜 / 导演审核 / 系统创作），并可在设置中添加自定义技能；AI 对话面板新增真实上下文用量环形进度、模型与会话下拉选中态对勾、任务列表内嵌消息流与提问弹窗。

### Added

- **Skill 技能系统**：内置 GraphSkill 快照注入 AI 对话 Agent，对话时按需加载为指令；快照带指纹去重，未变化时跳过重写，节省 IO
- 设置 → **自定义技能** 面板：展示技能目录与内置 / 自定义数量，支持「打开目录」「生成示例模板」，放入 dsh SKILL.md 格式文件后下次对话自动生效
- AI 对话面板**真实上下文用量环形进度**：按 dsh 上报的 inputTokens + 缓存命中实时显示已用 / 上限，进度随对话动态变化
- AI 对话**提问弹窗**（ask_user_question）：Agent 需要确认时弹出选项供用户选择，并按对话模式约束可用工具
- **界面输出 Skill 工具调用卡**：harness 运行日志中以卡片形式展示 skill 工具调用

### Changed

- AI 对话模型下拉、会话下拉改为自定义菜单，当前选中项以对勾 + 高亮标记
- 任务列表内嵌到消息流中展示，运行状态随消息滚动可见
- 允许把资产 / 参数窗口拖入 AI 对话页签
- README 与官网新增技能系统文档（使用手册 §5.6、主页特性卡）

## [5.0.3] — 2026-08-30

5.0.3 修复版：一键工作流创建的节点标题不再有英文直显死角（任务列表、运行日志、note/演示卡片统一走 i18n 解析）；世界元素生成节点 dive 后正确播种出对应子图。

### Fixed

- 一键工作流创建的节点在任务列表、运行日志、note/演示卡片等入口直显英文复合标题（如 `Director Review · Beat Breakdown Table`）：新增 `graphNodeDisplayTitle` 统一解析层，画布卡片、属性面板、任务列表、运行日志全部改走 i18n 标签解析，兜底逻辑不再回退英文原文
- 世界元素生成节点 dive 后没有创建出对应子节点：dive 时若子图为空，回退到资产级世界目录播种（`applyWorldCatalogOnOpen`），并在播种完成后才挂载子编辑器，避免空画布

### Docs

- 新增 MCP + AI 对话教程视频脚本（`docs/tutorial-script/mcp-ai-chat-tutorial-script.md`）

## [5.0.2] — 2026-08-30

5.0.2 修复版：AI 对话面板多轮记忆升级为 dsh 原生持久化 session，模型读到的是真实消息序列（含工具调用历史），而非文本拼接的上下文。

### Changed

- AI 对话面板多轮上下文改为 dsh 原生持久化 session：将 `ChatSession.id` 传入 dsh，runner 对已有 JSONL 会话执行 resume（不存在则自动创建），多轮对话成为真实消息序列，含工具调用与崩溃恢复，删除文本拼接上下文路径
- 删除 AI 对话会话时同步清理磁盘上的 dsh JSONL 记录，避免同 id 会话被"幽灵恢复"

### Fixed

- AI 对话面板多轮记忆失效：对话历史作为上下文传入模型，模型可引用前面轮次的对话内容与工具执行结果

## [5.0.1] — 2026-08-30

5.0.1 修复版：长耗时生成（3D / 视频）不再被 MCP 超时误判为失败而重复提交，对象存储上传增加会话级幂等缓存。

### Added

- 对象存储上传会话级幂等缓存：同一本地文件 / data URL 作为参考媒体时只上传一次（重试、图节点、AI 对话、Agent 重发等多入口不再产生重复对象）；缓存按文件路径 + size + mtime / 内容哈希做 key，预签名 URL 有效期内直接复用，删除对象后自动失效

### Fixed

- MCP 工具调用超时延长至 120 分钟，与 HTTP 层长超时对齐：`generate_model3d` / `generate_video` 等"提交后阻塞轮询到完成"的长任务不再被默认 60s 超时误判为失败
- Lux3D 单账号并发冲突改为自动重试：识别并发冲突错误后指数退避（10s 起步、5 分钟封顶、12 次），非冲突错误立即抛出，避免 Agent 并行生成时撞车
- AI 对话面板选择资产引用后自动补空格，避免继续输入时再次误触资产选择窗

## [5.0.0] — 2026-08-30

5.0 正式版：外部 Agent（MCP）集成与 AI 对话面板，支持第三方工具调用本应用工作流。

### Added

- 内置 MCP 工具服务：外部 Agent（Claude Desktop / Cursor / 其他支持 MCP 的客户端）可通过 stdio 桥或 `/mcp` 端点（streamable HTTP 直连）调用本应用能力——规划/落盘工作流、管理工程资产、运行宿主资产工作流与状态回报
- MCP 工具面：`models_list` 与 `generate_image` / `generate_video` / `generate_model3d` / `generate_speech` 语义生成工具；`graph_read` / `graph_edit` 读写宿主资产图（节点增删改/连线，端口校验+编辑器冲突保护）；`task_run` / `task_status` 运行工作流；`folder_list` 资产分类与 `folderId` / `outputDir` 落盘
- MCP 稳定性：token 跨重启持久复用（退出保留 `mcp.json`）、设置界面可直接编辑/保存 Token；操作审计落盘（JSONL 截断/滚动）；生成并发闸门（默认 3 可调）；`generate_*` 支持 `extraParams` 低频参数透传；旁路生成活动在任务列表可见可查；Host/Origin 校验防 DNS rebinding
- 新增 DeepSeek Harness AI 对话面板（MCP 工具调用）：应用内 AI 助手可边对话边调用 MCP 工具；dsh 运行体打包进安装包，无需额外安装 Node 环境
- 任务容错模式：节点失败降级（continued）不整链中断，运行日志 / 流水线总览 / 节点状态同步
- 媒体质检增强：专用质检模型 + 参考图/审核对象角色判定 + 五维评分，返工接入备选模型链与图片尺寸校验
- 工作流规划支持取消（AbortSignal）：调用轮次间检查取消，取消不再发起新一轮模型调用
- 一键工作流新增行业模板：电商带货 / 游戏 3D 资产 / 漫画出版 / 知识口播 / 3D 白模预演
- 导演台新增着色模式与线框模式菜单
- 官网重构：英文版页面与中英语言切换、全站深色主题、按 Diátaxis 四层重构文档体系、SEO 与社交分享优化（og 卡片图 / hreflang / robots / sitemap）、MCP 接入教程页

### Fixed

- AI 对话面板模型选择不生效：dsh 对话通道改为每次运行前将面板选中的模型写入 dsh `settings.yaml`（`agent-default-model` + `llm-deepseek.baseURL`），不再回落到内置默认 `deepseek-v4-flash`（多数 OpenAI 兼容端点不存在该模型，导致 `HTTP_404`）

### Changed

- 语音生成统一落盘为工程资产（`generateSpeechAsset`），与图片生成同一资产模型
- MCP stdio 桥改纯隧道：协议收归应用 `/mcp` 统一处理，协议层支持 `notifications/cancelled` 与外部信号中止

## [4.1.1] — 2026-08-28

### Added

- 3D 模型生成新增 Lux3D（AHOLO）提供商：文生 3D 支持 7 种风格选择
- 导演台物体支持材质贴图覆盖（基础贴图 / 法线贴图）：替换、隐藏、还原模型自带贴图
- Cache 产物模型文件 `modelRelativePath` 回退加载，新增 Cache/Models 输出子目录

### Fixed

- 导演台基础几何体重开后全部变成占位方块：落盘白名单补齐全部 primitive
- 导演台创建物体后视图跳动；多选删除只删掉一个

### Changed

- 错误消息全面中文化：新增统一错误目录（`src/shared/errors`）与主进程 `messages.ts`，主进程异常改为结构化 AppError 返回，renderer 按错误码提取用户可读中文
- i18n 优化：硬编码中文迁移到语言包，新增 CI 检查（`check-hardcoded-cjk`），zh/en 语言包自动校验条目对等
- 用户手册与官网文档全面修订（设置路径、快捷键、节点清单、教程页导航一致性）

## [4.1.0] — 2026-08-27

### Added

- 3D 模型生成：新增 Meshy、Tripo、Rodin（Hyper3D）、Luma AI 四家提供商（文生 3D / 图生 3D，异步提交 → 轮询 → 下载）
- 节点图新增「3D 模型生成」节点：文本 / 上游参考图 → 3D 模型资产（`model` 资产），结果可按引用接入下游
- 导演台节点新增 3D 模型输入端口：连入模型生成结果后，dive 自动实例化到舞台场景
- 3D 模型生成支持图节点回写绑定（宿主资产 id + 节点 id）：重启后可持久化、续拉与取消
- ComfyUI 视频生成：r2v 多模态参考输入、视频 / 音频参考注入、首尾帧（`first_frame` / `last_frame`）注入、视频时长上限 15s、模型列表纯动态拉取（移除写死的模板目录）
- 节点图新增「漫画页」节点：网格分镜格 + 台词气泡编辑器；从资产库拖图入格 / 本地导入 / 上游图片一键填入，逐格清除图片路径；分格大小用右缘 / 下缘 / 右下角手柄按单格跨数调整（连续跟手预览、松手吸附网格）；气泡可拖动移动、角部手柄等比缩放（0.5~4 倍）；页面级与分镜格背景颜色选择（点击空白处显示全局属性）；导出 PNG 默认透明底，Cook 执行按阅读顺序回填上游图片并合成 PNG 进图库
- 节点图新增「广告变体矩阵」：产品描述与画幅比例设置，双击进入变体维度配置与对比预览
- Agent 流水线新增质检 / 返工节点
- 导演台：AI 白模几何体与透视落地、场景块遮罩与全景图视图、新增全景图输入并 dive 时自动设为背景
- 图层分离窗口支持滚轮缩放与空格平移

### Changed

- 视频生成按模型上限隐藏限额为 0 的媒体入端口；首帧 / 首尾帧模式下参考图口与帧口互斥
- 异步视频 / 3D 模型生成任务去超时，改为依赖轮询完成与取消

## [4.0.3] — 2026-08-21

### Added

- 图层分离导出 PSD 时保留嵌套分组（名称、折叠、可见性）

### Fixed

- 图层分离等 dive 编辑器打开时，工具栏撤销/重做代理到草稿历史，不再误回退整张图
- 面包屑回退时提交裁剪 / 网格拆分 / 图层分离的实时预览，撤销命令不再丢失
- 图层分离导出 PSD 的图层顺序由顶→底改为底→顶，符合 PSD 规范

## [4.0.2] — 2026-08-21

### Added

- 图层分离导出：支持导出为 PSD（保留层级、位置、尺寸、透明通道与名称）；分组 PNG 导出支持按分组建子目录

### Changed

- 图层拆分对话框导出工具栏调整按钮顺序与样式

## [4.0.1] — 2026-08-21

### Added

- MagicRouter 提供商（OpenAI 兼容聚合网关）：文本 / 图片 / 视频，图片按 DashScope 风格尺寸映射，视频异步提交 / 轮询
- 图层分离：Seedream 5.0 Pro `layer_decomposition` 拆成底图 + 最多 16 张透明 PNG，可在 dive 编辑器调层级后本地重组

### Changed

- ComfyUI 教程补充 MiniMax H3 视频说明，并新增 ComfyUI 接入教程脚本

## [4.0.0] — 2026-08-20

4.0 正式版：内部扩展改为 Cordis 插件运行时，并补齐 ComfyUI 视频 / 声音生成与 MiniMax H3 支持。

### Added

- ComfyUI API 2 视频 / 声音生成：从 userdata 拉取并读取 API 格式 workflow，画布 UI 图（含子图）自动转 API，首帧 / 参考图 multipart 上传
- MiniMax H3 视频：宽高自动对齐到 32 并压到原生画布（768 短边 / 768×1344 面积上限），时长按 24fps + 17k+5 网格注入

### Changed

- 编辑器、模型提供商与对象存储改为 Cordis 插件注册；节点连线端口类型严格匹配；内部上传接口统一为对象存储服务（详见 4.0.0-alpha.0）

## [4.0.0-alpha.1] — 2026-08-18

### Fixed

- 场选取节点输出单条文本，测试改为接到文本消费口，不再误连「选取文本」

## [4.0.0-alpha.0] — 2026-08-18

4.0 首个 Alpha 预发布：内部扩展改为 Cordis 插件运行时。

### Changed

- 节点连线要求两端端口类型完全相同：图 / 视频 / 声音 / 文本的单数口不能接入复数口；选取节点只收 `out-all` 等列表口
- 编辑器、模型提供商与对象存储改为 Cordis 插件注册；图执行器按域拆分，Skill / 执行器支持覆盖栈回滚
- 内部上传接口统一为对象存储服务（不再用 TOS 作为内部通称）
- 官网手册、README 与仓库文档同步连线规则与扩展说明

## [3.0.9] — 2026-08-17

### Added

- 成片时间线支持画中画叠加编辑（位置 / 尺寸 / 不透明度 / 音量）与预览框比例
- 视频轨转场效果与重叠时长手柄；导出成片跟进转场与画中画

### Changed

- 时间线播放、入点出点与播放头拖拽命中区域更易操作

### Fixed

- 成片时间线预览叠层与拖拽幽灵改用主题变量，浅色主题不再出现白叠色无对比

## [3.0.7] — 2026-08-14

### Fixed

- 修复 Windows 自动更新 404：NSIS 安装包改为 `AIArtEngine-Setup-x.y.z.exe`（无空格），与 GitHub Release / electron-updater 文件名一致

### Added

- GraphSkill：短剧流水线提示词以 `params.skillId` 快照绑定，运行轨迹记录 skill 与阶段
- 9 宫格直出视频模式与动态提示词；末端关键帧之后的节拍覆盖到剧本结束
- 分镜窗动态提示词可双击打开词本编辑

## [3.0.6] — 2026-08-11

### Added

- 新增 2D 帧动画（`anim.2d`）与生成帧动画序列图（`frame.animGen`）节点：右键「动效」分组与专属图标（序列图网格 / 播放按钮）
- 生成帧动画序列图节点：双击打开指令面板（角色 / 特效 / 武功预设，默认指令与系统提示词），行列参数拼入提示词，模型列表使用图片模型，输出预览支持删除与选择输出图
- 2D 帧动画节点改为普通播放节点（移除 dive 内图，in 端口输入序列图），Inspector 提供行列参数，节点卡片自动播放帧预览，cook 时清除上一次输出不累积
- 多图卡片折叠预览改为扑克手牌扇形叠加，右下角展开按钮与缩放把手悬停 / 选中时显示，节点边框提亮
- 新增帧动画序列图与特效预设的剪映推广脚本（`website/tutorial-script/frame-anim-fx-promo-script.md`）

### Fixed

- 修复序列图切格黑边；帧动画输出预览删除 / 选中与 2D 帧动画双击播放

## [3.0.5] — 2026-08-10

### Added

- 图片/视频生成支持随机种子（seed）：图片生成适配火山方舟 Seedream / OpenRouter 透传 seed，视频生成链路（视频生成、对口型、片段重拍）接通节点参数；执行日志记录实际使用的 seed，未设置时显式输出 `null`，便于同参数复现
- 全局参数面板新增「全局随机种子」：生成节点默认跟随全局，节点可关闭跟随并单独设置，与全局风格参考图同一套交互
- 右键菜单新增「提示词」分组（提示词优化 / 图片反推提示词），并区分「图片精修 / 图片编辑」等分组图标

### Changed

- CI：`actions/upload-artifact` 升级 v6（Node 24），消除 GitHub Actions 的 Node 20 弃用警告

### Fixed

- 修复记事本等浮动窗口脱离主窗口后复制功能不可用：剪贴板写入改走主进程（Electron clipboard），不再依赖渲染窗口焦点，并保留 `navigator.clipboard` / `execCommand` 回退

## [3.0.4] — 2026-08-10

### Added

- 游戏 UI 工作流：一键工作流新增「游戏UI界面」预设（策划案生成 → UI界面拆分 → UI界面生成），UI界面生成支持双击 dive 进内图逐屏出图，外层 Cook 汇集全部输出边界；拆分为 UI界面拆分 / UI界面生成两个节点，UI界面拆分输出各界面提示词数组
- 风格库新增「UI 风格」分类：内置 25 张游戏界面风格图，可设为全局风格参考统一控件、配色与质感；风格图预览改为完整显示（竖版 UI 图不再被裁切）
- 图片生成参考图 `@n` 指代改写共享化（Google / OpenRouter / 火山方舟统一转换）；风格引用新增 UI 语义（迁移界面视觉语言，不照抄参考图具体内容）
- 执行日志记录图片生成参考图清单：来源（风格库 / 端口参考图）与相对路径
- 游戏 UI 工作流剪映教程脚本（`website/tutorial-script/gameui-tutorial-script.md`）
- 节点图支持多选批量连线（输入/输出口多条预览线，合并为一次撤销）
- 导演台（3D 工作台）：名称标签改为可见网格顶部中心锚点（排除隐藏/辅助几何）；最小推近距离 0.05 → 0.005，无全景背景时拉远上限放宽至全景半径 ×6；删除导演台节点 / 模型 / 相机时清理孤儿舞台与动画数据（stagesByNodeId 自动剪枝、轨道与机位组同步清理）；机位组支持整组删除（连同预设相机，可撤销）；层级列表支持多选拖拽改父级（整组移动并保留世界变换）
- 新增 3D 工作台剪映教程脚本（`website/tutorial-script/director-stage-tutorial-script.md`，约 2 分钟）
- 新增 OpenAI 官方模型提供商：文本（GPT 系列，`/chat/completions`）+ 图片（gpt-image-1 / gpt-image-2，`/images/generations` 与 `/images/edits`）
- 新增 DeepSeek 模型提供商：文本（deepseek-chat / deepseek-reasoner，OpenAI 兼容）
- 新增智谱（Zhipu）模型提供商：GLM 文本（`/chat/completions`）+ CogView 文生图（`/images/generations`）
- 新增本地 OpenAI 兼容提供商 vLLM / Ollama / LM Studio：默认 Base URL 分别为 localhost:8000/v1、localhost:11434/v1、localhost:1234/v1；无需 API Key，模型目录由 `/models` 全量拉取
- vLLM-Omni 视频生成接入：异步任务走 `/v1/videos`（multipart/form-data），完成后自动下载登记；支持 Wan T2V / I2V 等扩散模型，首帧图生视频（input_reference / image_reference）与参考视频 / 音频（video_reference / audio_reference）；Ollama / LM Studio 保持仅文本
- 新增 Kimi（月之暗面 / Moonshot AI）模型提供商：文本（kimi-k2 系列 / moonshot-v1 系列，OpenAI 兼容），默认 Base URL 为 api.moonshot.cn/v1
- 新增 xAI（Grok）模型提供商：文本（grok-* 对话，OpenAI 兼容）+ Grok Imagine 文生图（`/images/generations`，aspect_ratio / response_format）+ Grok Imagine Video 异步视频（`/videos/generations` 提交、轮询 `GET /videos/{request_id}`，支持 480p / 720p、5–15 秒与首帧图生视频）
- 新增 Google（Gemini）模型提供商：文本（gemini-* 对话）+ Nano Banana 系列文生图 / 图生图（`/images/generations`，JSON body，支持 aspect_ratio / resolution / n / response_format 与 image 参考图字段）+ Veo 3.1 异步视频（`/videos` 提交、轮询 `GET /videos/{id}`，支持 720p–4K、4–8 秒与首帧图生视频），均走官方 OpenAI 兼容层（默认 Base URL 为 generativelanguage.googleapis.com/v1beta/openai）

### Changed

- UI 界面拆分提示词体系：禁止输出视觉风格 / 材质 / 光影 / 配色描述（策划案中的风格词一律剔除）；游戏 UI 生成专用系统提示词要求严格对齐风格参考图的 UI 元素、界面风格、控件、配色等细节
- 风格库条目提示词按最新库内容强制刷新，避免项目残留旧通用提示词

### Fixed

- 修复 ui.gen 内图边界节点重复、提示词输入未连接图片生成节点的问题；dive 后直接按输入端口数组展开，无需先 Cook
- 修复 UI 风格库中文乱码（`library.json` 条目）
- 修复 ui.split dive 面包屑显示英文（改为本地化标题）

## [3.0.2] — 2026-08-07

### Added

- 成片时间线节点新增方形视频输入口（`in-videos`），执行时合并单条与视频组输入
- 宿主输出汇集：执行当前直接按内图边界出口收集产物（无需进内图 Cook），并物化到宿主节点参数，视频组 / 文本组外层预览统一走图库
- 画布缩放范围调整为 1%–1000%

### Changed

- 节点输入输出端口外移到边框外与边框外切，连线锚点保持边框位置，避免显示断开

## [3.0.1] — 2026-08-07

### Added

- 新增「UI 界面拆分」节点：读取策划案，把每个独立界面拆成详细生图提示词，主出口输出 texts 数组

### Fixed

- 修复同一毫秒内连续生成导致文本图库出现重复 id、「最新选中」误指旧条目的问题（图片 / 视频 / 声音图库同类冲突一并处理）
- 宿主节点「执行当前」直接按内图边界出口收集产物：内层生成视频 / 文本后无需再 Cook 一次边界输出，也不会复用过期的抬升缓存

## [3.0.0] — 2026-08-07

3.0 首个正式版本：短剧分镜 Agent 流水线一键成片。

### Added

- 一键工作流新增「短剧分镜（Agent 流水线）」短视频模板：自动生成 剧本 → 节拍拆解表 → 9宫格分镜表 → 9宫格拼图 → 宫格提取 / 高清放大 → 4宫格动态分镜表 → 4宫格拼图 → 动态提示词表 → 36 条动态视频 的完整链路，以及 review1~4 导演审核
- 剧集流水线（Agent 流程窗口）：独立窗口集中完成 节拍拆解、9宫格、4宫格、拼图、导演审核与视频生成
- 9宫格一键生成全部 9 格；视频产物在流程窗口内直接播放预览；三栏布局可拖动调整宽度；拼图按钮改为图标并置于导演审核之后
- 阶段重新生成后级联失效下游产物：旧图 / 旧视频不再被复用，再次生成会从最新文本一致补跑，避免“新文本配旧图”
- 导演审核：阶段重新生成成功写回后才开放审核；质检提示词默认偏 PASS，仅阻断性问题才 FAIL，FAIL 原因自动回写并附加到对应阶段重跑
- 宫格选择 / 动态格选择节点新增 Inspector（宫格 1~9、组×格 参数编辑）
- 指令编辑器：引入节点缩略图悬停预览（图片限尺寸；文本显示正文前段并支持读取旁挂 txt / md 文件）
- 官网新增《短视频制作教程》页，使用手册补充剧集流水线章节

### Fixed

- 分镜流水线窗口 9宫格格子角标误显示「未生成」（改为按本格图片是否生成显示）
- 指令窗口文本节点预览读不到旁挂文件正文
- 生成9宫格拼图只出当前格（改为一次生成全部 9 格）

## [2.0.2] — 2026-08-04

### Added

- 顶栏「AI Art Engine」品牌按钮改为工程打开菜单：新建 / 打开 / 最近工程 / 关闭工程，首页与顶栏共用同一套工程生命周期逻辑
- 节点按预览媒体比例自动适配尺寸（横图锚默认宽、竖图锚默认高），手动拖拽缩放后保持用户尺寸
- macOS 安装包同时产出 x64（Intel）与 arm64（Apple Silicon），官网与 README 更新按架构下载指引

### Changed

- 叙事单元更名为「场（beat）」，并修复宿主输出回传与选择场预览
- 节点卡片顶栏 / 类型图标 / 播放控件默认隐藏，悬停或画布有选中节点时显示，并弱化边框阴影
- 官网与 README 定位改为专业 AI 创作工具

### Fixed

- 宿主输出回传与选择场预览问题

## [2.0.1] — 2026-08-03

### Added

- 一键工作流：预设 / AI 规划预览后创建可复用宿主资产；多汇点各建边界输出；创建时选目录并按内图推断宿主 I/O
- 宿主多汇点边界输出；任务队列跨并行任务复用已完成共同上游
- 节点图画布：连线样式、小地图、更大缩放范围；侧栏 Rider 式收起与叠放；拖线改接
- 宿主节点圆形菜单「Cook 子图」；单独执行默认复用缓存；世界元素 / 分镜图 / 分镜视频生成同样支持 Cook 批跑
- 节点复制粘贴（Ctrl/Cmd+C/V 与右键）；普通引用资产可多次拖入同一资产

### Changed

- 官网使用手册补全一键工作流、宿主 Dive、任务复用与侧栏交互；首页工作流步骤增加「一键工作流」
- 节点 / Inspector 预览改为完整显示（object-fit: contain）
- 打光效果 / 多角度编辑器左侧预览改为顶部对齐
- MiniMax 提供商更名；Windows 风格视频图标；节点媒体控件优化

### Fixed

- Cook 子图强制重跑内图，避免空 done / 占位符导致出口为空
- 画布改节点名不再改资产原名
- TOS endpoint 去掉协议，避免预签名主机名异常
- 侧栏布局保存恢复与删除确认弹窗样式

## [2.0.0-alpha.0] — 2026-07-29

2.0 首个 Alpha 预发布。

### Added

- 成片时间线：素材分组、拖入导入、视频首帧 / 声音图标；预览播选中片段、时间线播整轨；轨道片段可自由拖动
- 导演台：站位与动作双分类（截图 / 录制视频）；动画录制红色圆点图标，自动写入 `Cache/Videos`
- 导演台编辑节点：方形输出口 `out-shots`（站位 images）与 `out-actions`（动作 videos）；Inspector 可预览
- 导演台左侧场景列表可拖拽调整宽度
- 目录端口专用类型 `world` / `narrative` / `shots`（显示为世界元素 / 叙事单元 / 分镜）：结构化 JSON 不再占用 `text`，避免误连
- 生成类节点锁定：开启后跳过模型调用，直接复用图库/上次输出（节点卡锁图标与 Inspector）
- 模型提供商：可灵（Kling）、MiniMax、通义千问（DashScope）、魔塔（ModelScope）
- 对象存储：阿里云 OSS、腾讯云 COS（与火山 TOS 并列；同时仅可启用一个；设置页支持折叠）
- 设置页与手册展示各模型 / 对象存储密钥申请链接；方舟声音页签补充豆包语音控制台说明
- 图片精修对齐编辑管线，Inspector 提示词实时同步

### Changed

- 可灵鉴权改为官方文档的 API Key（`Authorization: Bearer`），移除 Access Key / Secret Key JWT 签发
- 通义千问静态模型目录按百炼文档对齐（可灵 V3 / HappyHorse t2v·i2v·r2v·edit + 万相图 ≤2.5 / 视频 2.2–2.7）
- README / 官网 / 手册补全 MiniMax 等模型提供商说明
- 图库类生成节点双输出口：`out` 为当前选中单条（默认连线；每次成功执行强制选中最新），`out-all` 为全部历史；Inspector 可单击切换当前输出
- 预览走弹窗，图片编辑工具仅 Dive

### Fixed

- 魔塔文生图改为异步提交（`X-ModelScope-Async-Mode`）并轮询 `/tasks/{id}`
- 宿主删端口同步清内图 boundary；剧集宿主边界输入默认接线等稳定性问题

## [1.0.1] — 2026-07-24

### Added

- 官网全组件使用手册与首页入口；GitHub Pages + 阿里云 OSS 双渠道
- 镜头调度预设与电影化分镜能力；分镜表格编辑体验优化
- Gitee 源码镜像链接

### Fixed

- 亮色主题：剧本预览、分镜列表缩略图、分镜表格拉伸柄样式
- 多角度 / 打光编辑窗口打开时左侧预览不显示
- 打光透视球随鼠标旋转，网格正实背虚
- 人像质感选项选中反馈不明显
- 官网移动端菜单显示不全

## [1.0.0] — 2026-07-24

首个正式版本。

### Added

- 本地优先工作台：资产库、分镜、节点图、导演台
- 模型对接：OpenRouter、火山方舟（文本 / 图片 / 视频 / 声音）
- 资产包 `.aipackage` 导入导出与 GUID 引用
- 叙事单元 / 分镜拆解 / 世界元素等图节点流水线
- 应用内自动更新（`electron-updater` + GitHub Releases）
- 多平台安装包（Windows / macOS / Linux）

### Changed

- 产品名统一为 **AIArtEngine**
- 正式发版默认关闭内置图插件 Demo；Seedance 默认不再启用 Mock

## [0.1.0] — 预发布

- 本地 AI 短视频创作工作台雏形（资产 / 分镜 / 节点图）
- OpenRouter、火山方舟模型对接
- 多平台安装包试构建## [6.1.0] — 2026-09-11

6.1.0 功能版：继续收敛「能力已经在界面里、对话够不到」的缺口——MCP 补齐资产库写入（建文件夹 / 新建 / 导入 / 改名 / 移动 / 删除）、交付出口（转写 / 人声分离 / 对象存储上传 / 资产包导入导出）与时间线读写 + 智能粗剪出片三组工具，Agent 从「能生成」做到「能建、能剪、能出片」，并补上资产规范质检与安全返工；2D 侧新增动作帧序列 / sheet 节点产物与 Spine 骨架包导出，GIF 产物接进工作流与对话流（对话流里的动图真正会动、`@` 引用选择器单列 GIF 一类）；另修掉资产库元数据旁挂、dockview 升级导致的 Studio 布局塌陷、Windows 沙箱命令弹窗三处缺陷。

### Added

- **MCP 资产库写入工具族（资产库从「只能读」补齐为「可建 / 可归档 / 可整理」）**：此前 MCP 工具面在资产侧只有 `asset_list` / `asset_read_file`（只读）与 `asset_write_text`（只改文本内容）——Agent 能生成内容、能编排节点图，却**建不了资产、导不进来素材、改不了名字、归不了档、删不掉废件**，想整理一次素材库只能让用户回界面手点。本轮补齐 6 个工具，全部复用既有主进程服务（`projectService` 的 `createFolder` / `createAsset` / `importAssets` / `renameAsset` / `updateAsset` / `deleteAsset` / `findAssetReferences`），零新增旁路实现：`folder_create`（建资产库文件夹并返回 `folderId`）、`asset_create`（按白名单新建数据 / 占位型资产：剧本 / 策划案 / 世界观 / 分镜 / 子图 / 自由画布 / 图片 / 视频 / 声音 / 2D 动作，白名单刻意排除需要专用编辑器写入的 `motion` / `model` / `model3d`，避免造出界面上无从编辑的空资产）、`asset_import`（把本机绝对路径的图片 / 视频 / 音频 / 文本导入资产库，单次上限 50 条并返回逐条 `skipped` 原因）、`asset_rename`、`asset_move`（媒体文件随目录搬移，返回搬移后的相对路径）、`asset_delete`（删除前先跑 `findAssetReferences`，被引用时默认拒绝并回传引用来源，确认后传 `force: true`；与界面删除同口径，只移除资产元数据、源媒体文件保留在工程目录）。类型白名单与导入路径归一化抽到共享纯函数层 `src/shared/mcpAssetWrite.ts`（7 项单测覆盖白名单边界、去重保序、非数组入参）
- **资产移除 / 目录变化的跨窗口同步通道（对话侧改动即时反映到界面）**：此前主进程只有 `asset:updated`（新增或更新）一条资产广播，删除与文件夹变化没有通道，旁路工具（MCP / 外部 Agent）删完资产后界面卡片会残留。新增 `ASSET_REMOVED`（载荷为资产 id → 渲染层 `removeAssetLocal`）与 `FOLDERS_UPDATED`（载荷为空 → 渲染层 `refreshFolders`）两条主进程 → 渲染层广播，preload 暴露 `onAssetRemoved` / `onFoldersUpdated`，`App.vue` 统一订阅并在卸载时解绑；`asset_create` / `asset_import` / `asset_rename` / `asset_move` 与 `folder_create` / `asset_delete` 落库后即时广播，界面素材库与目录树随对话操作同步
- **MCP 交付出口工具族（转写 / 人声分离 / 对象存储上传 / 资产包导入导出）**：继续收敛「应用内已实现、对话够不到」的缺口。`transcribe_audio`（工程内音频 / 视频转写成带时间戳分段，可作台词表与字幕底稿）、`audio_separate`（人声 / 伴奏分离，产物落 `Cache/Separated/`，不登记资产库）、`storage_upload`（工程内媒体上传对象存储，返回可分享 URL，用于交付与外部评审）、`asset_package_export`（打包 `.aipackage` 交付包，可选依赖资产与生成缓存）、`asset_package_import`（导入交付包，可按 guid 选子集、回传逐条 导入 / 复用 / 重映射 报告）。安全边界：媒体类工具只接受 `assetId` 或**工程内相对路径**，绝对路径与 `..` 越界一律拒绝（`normalizeProjectRelativePath` 共享纯函数，单测覆盖绝对路径 / 越界 / 反斜杠归一化）
- **资产包导出支持无界面写入（`ExportAssetPackageInput.targetPath`）**：`exportPackage` 此前必经系统「另存为」对话框——主进程侧 MCP 调用会挂起等待用户点确认，Agent 实际用不了这条能力。新增可选 `targetPath`：传了就跳过对话框直接写入该绝对路径（自动补 `.aipackage` 扩展名并创建父目录），不传仍走原对话框流程，界面与 Agent 两条链路互不影响

- **MCP「渲染层能力作业」通道 + Spine 骨架包导出 / UI 部件提取**：第三刀继续收敛「能力在渲染层、对话够不到」。新增通用作业通道 `mcp:render-job`——主进程按 `kind` 派发、渲染层执行后回报（5 分钟预算 / 800ms 轮询；界面未响应时直接报错，不返回空壳成功）。首批接入两项能力：`stage2d_spine_export`（把 2D 舞台节点的落盘装配导出成 Spine 骨架包：挂点部件按放置计划裁成独立透明 PNG 页，加 `skeleton.json` 与 `.atlas`，落 `Assets/2D/Spine/<包名>/`）、`ui_kit_extract`（整屏 UI 图按框选矩形逐部件裁 PNG 落 `Assets/UIKits/<源图名>/`，并写 `ui-kit.json` 九宫格清单，含每部件 border / safe 边距）。渲染层用 `Record<McpRenderJobKind, …>` 让「主进程声明的 kind」与「渲染层实现」在类型层强绑定——漏写实现直接编译失败；两项能力与编辑器弹窗共用同一套共享层归一化（`normalizeUiKitDocument` / `readStage2dRigFromNode`），并沿用「图编辑器打开时拒绝导出」的口径，避免导出编辑器里未落盘的旧装配

- **MCP 资产规范质检 + 安全返工（`asset_qc` / `asset_qc_fix`）**：第四刀补上「引擎就绪」的本地判定能力，与 `media.review`（视觉模型判画面语义质量）互补——这边全是本地算法、不耗模型。共享层新增 `gameAssets/assetQc.ts`：四边泛洪求主体内部透明孔洞（抠图漏底，画布四周的正常留白不误判）、半透明过渡带的近白 / 近黑残留与**边缘亮度偏移**（`lumaDelta`：羽化边缘天然是前景与背景的混合色，比「纯白像素计数」灵敏得多）、孤立半透明碎屑、主体贴边可能已被裁切、空图、尺寸超 8192、命名规范（可选，默认不查，存量中文名不该被刷屏）。冒烟时抓到一个真实缺陷：「有内容」的 alpha 阈值（8）被误用成「实心」阈值，导致 alpha≈128 的羽化边缘被算作实心、半透明统计恒为 0——现已拆成 `alphaSolid` / `alphaOpaque` 两个语义，单测 16 项锁住。返工只做安全项：复用 `yoloCutout.defringeRgba` 剔掉边缘残留的背景色，产出**新资产**落 `Assets/QC/<原名>/` 而不覆盖原件，并在返回值里给出修复前后的指标对比（可验证闭环）；孔洞 / 贴边 / 命名只报告——镂空可能是刻意设计，改画布与改名都会动到下游引用。渲染层经 `asset-qc` 作业通道执行（单次上限 40 个资产），工具面 46 → 48。

- **MCP 时间线读写与智能粗剪（`timeline_read` / `timeline_rough_cut` / `timeline_export`）**：第五刀把成片时间线接进对话——此前时间线只在界面里手工拖拽，Agent 既看不到轨道内容、也不能按转写收紧节奏、更不能出片。三个工具：`timeline_read`（读片段 / 设置 / 总时长，可按轨过滤）、`timeline_rough_cut`（**智能粗剪**：按配音转写把静默挤掉，默认 dry-run 只回计划，`apply: true` 才落盘）、`timeline_export`（ffmpeg 合成成片，无界面链路走 `targetPath`）。粗剪算法落在共享纯函数层 `shared/graph/timelineCut.ts`（18 项单测）：转写分段是**源文件时间戳**，先经片段 `sourceOffsetSec` 平移到轨道时间，再按呼吸边距扩张、合并重叠，最后与「配音轨覆盖区」求差集得到待剪静默（短于阈值的停顿不剪，避免把节奏切碎）；`planRippleCut` 做**全线 ripple 前移**——与删除区间相交的片段被切分且保留子段各自重算 `sourceOffsetSec`（画面 / 声音取到的仍是源文件里对应的那段），字幕 / 音乐 / 特效轨同步跟随，转场与淡入淡出只保留在片段真正的首尾（切分产生的中间子段清空，免得剪辑点冒出莫名转场）。边界刻意保守：**只动配音轨覆盖的时间段**，配音轨之外（空镜、纯音乐）一律不碰；某条配音片段一句语音都没匹配上时**整段保留**、只回 warning——纯音乐 / 环境音 / 转写时间戳对不上，都不该被误剪，宁漏剪不误剪。落盘沿用既有「编辑器打开时拒绝」口径：新增 `openTimelineEditors` 占用登记（时间线编辑器挂载即登记、换剧本资产随迁、卸载注销），远端写入撞上编辑器一律拒绝并说明理由，避免与编辑器的自动保存互相覆盖。`TimelineExportInput` 顺带补 `targetPath`（不给仍走「另存为」对话框，界面链路不受影响）。工具面 48 → 51。

- **MCP 时间线编辑工具 `timeline_edit`（铺轨 / 改片段 / 重建字幕，把时间线从「能读能剪」补到「能写」）**：上一刀打通了读、粗剪、出片，但 Agent 仍然**铺不了轨**——拿到一个空时间线就什么也做不了（粗剪要配音轨已存在，导出要片段已存在）。本刀补上写入侧，四类指令按 `operations` 顺序执行：`add`（铺素材上轨，每枚给 `track` 与 `durationSec`，`assetId` 自动补媒体路径与标题；缺 `startSec` 时排到该轨轨尾、同批多枚依次紧接，`gapSec` 留空隙）、`update`（按片段 id 改 text / startSec / durationSec / volume / fadeInSec / overlayX 等，**传 `null` 清除字段**——JSON 表达不了 undefined，取消转场需要一条正经通道）、`remove`（按 id 批量删）、`subtitles`（把 `transcribe_audio` 的分段按配音片段的取段起点对齐铺成字幕，默认替换该配音区间上的旧字幕，避免重复生成时字幕堆积）。新增共享纯函数层 `shared/graph/timelineEdit.ts`（29 项单测）：`id` / `track` 刻意不在可改字段里（换轨等于换片段，避免把图片搬到 voice 轨），数值一律夹取到合法区间、只有「时长 ≤ 0」算无效指令，草稿 id 冲突自动加 `~n` 后缀而不是覆盖既有片段，结构不完整的脏片段原样留着不参与排布（绝不顺手丢数据）。字幕生成同时从渲染层 `features/script/timelineSubtitleFromTranscription.ts` **下沉到共享层** `shared/graph/timelineSubtitle.ts`（编辑器与 MCP 共用一份，零口径分叉），并顺手修掉一个既有缺陷：转写时间戳是**源文件时间**，此前未减去片段 `sourceOffsetSec`，配音片段只取源文件中段时字幕会整体前移（缺省 0 时行为不变，故存量不受影响）。**错误分级**：`op` 不认识、缺 `durationSec` 这类「API 用错」直接抛错让调用方重发；id 找不到（粗剪会切分并改名 `clip-1` → `clip-1~2`）、时长非法这类「数据问题」只记入 `failures` 继续跑其余指令——批量编辑里一条 typo 不该让整批白干，但失败项必须逐条回报、绝不静默跳过。工具面 51 → 52。

- **MCP 图片通路 + 时间线抽帧预览 `timeline_preview`（让 Agent 真能看到成片画面）**：前几刀把时间线打通到「能铺轨、能剪、能出片」，但 Agent 全程只能看到数字——它没法确认自己铺的画面对不对。本刀先补一条**图片通路**：MCP 协议层 `McpToolCallOutcome` 新增可选 `images`，响应里拼成 `content: [{type:'text'},{type:'image',data,mimeType}]`——多模态客户端能直接看到画面，纯文本客户端只会读到文本，不会因此失败（工具把图放在结果对象的 `mcpImages` 键上，在交给协议层之前摘出来：base64 不混进文本结果，也不会被审计日志记下）。在此之上新增 `timeline_preview`：用**导出同一条 ffmpeg 滤镜图**抽帧，转场 / 画中画 / 烧录字幕 / 水印都会出现在画面里——预览看到的就是成片，不是另画一套近似的预览。为此把 `encodeTimeline` 的输入准备与滤镜图构建抽成 `prepareTimelinePipeline` 供出片与抽帧共用（零口径分叉）；抽帧是**一次解码、多路输出**（`scale` 一次 → `split` → 每帧 `trim` + `-frames:v 1`），不是逐帧 `-ss` 重跑，且不落中间视频、不编码整片。时间点规划 `shared/graph/timelinePreview.ts` 与命令组装（同为纯函数，23 项单测）：默认按成片时长均匀抽 3 帧并**取每格中心**——开头常是淡入黑场、结尾常是淡出，取边界只会拿到黑帧；也可用 `atSec` 定点检查某一刻，越界夹取、重复合并、超上限截断，每次都如实回报。输出 JPEG 而非 PNG（单帧体积小一个量级），帧宽 160~1280 可调。工具面 52 → 53。

- **2D 帧动画 GIF 导出改为「先选资源库目录」（动图不再只能落进固定目录）**：检查器的「导出 GIF」此前只有一条落点（节点输出目录，缺省 `Assets/2D`），想放进别的资源库文件夹只能先导出、再自己去素材库里挪。现在点「导出 GIF」先弹既有的资源库保存对话框（`SaveAssetDialog`：资产库文件夹树 + 文件名），确认后按「合成 → 缓存暂存（`<cacheRoot>/Gifs`，不进资产库）→ `saveProjectAsset` 复制进所选文件夹并登记为图片资产 → 刷新素材库」落盘，结果提示资产库内相对路径。与 CutoutDialog / ComposerDialog 的「保存到资产库」共用同一条链路与同一套对话框，零新增旁路实现；取消对话框不产生任何落盘。接线契约测试锁住「按钮只开对话框、点击时不动磁盘」「确认回调四步顺序与 `folderId` 来源」「取消不落盘」，中英文案同步

- **AI 对话 `@` 引用选择器把 GIF 单列一类（动图不再淹没在一堆静态图里）**：GIF 在资产模型里仍是 `image`——缩略图、图谱节点、执行链路、批量导入判定一律不动（新增全局 `AssetType` 会牵动这些链路，收益却只是换个筛选标签）。改的是选择器自己的**筛选维度**：`@` 弹窗此前只有「全部 / 图片 / 视频 / 音频」四档，工程里 GIF 一多就只能在整库静态图里翻，现在新增「GIF」一档并与「图片」并列，卡片右上角徽标从笼统的「图片」改为「GIF」、无缩略图时占位图标用 🎞️，各档计数与空态 / 副标题文案（图片 / GIF / 视频 / 音频）同步。分类判定复用共享纯函数 `isAnimatedImageFilePath`（与对话流「动图预览必须走原文件」同一口径，将来动图格式扩到 `.webp` / `.apng` 时两处同时生效），非图片类型原样归类，视频 / 音频筛选行为逐字不变；中英文案同步

### Fixed

- **修复写进资产库的文件拿不到旁挂元数据（部件页「磁盘上有 PNG、素材库里没影」）**：`saveGraphRunMedia` / `saveGraphRunText` / `attachExternalGeneratedFile` 的「是否登记为资产」判定基于**入参字符串**，而落盘目标由 `join(root, dir)` 解析——两者对 `outputDir` 写法的容忍度并不一致：`normalizeProjectRelativeDir` 不去前导斜杠，于是 `/Assets/UIKits/x`（Agent 直传的 `ui_kit_extract.outputDir`、节点参数里手填的输出目录都可能是这种写法）被解析成 `<工程>/Assets/UIKits/x` **真的写进资产库**，而 `isUnderAssetLibraryDir('/Assets/UIKits/x')` 判否 → 不写 `.asset.json`、不建目录链、素材库扫不到，作业却照旧返回成功（MCP 部件导出因此表现为「跑完了但没有部件」）。修法三层：① `normalizeProjectRelativeDir` 一并去掉前导 `/`（绝对式写法按工程相对目录处理，写盘与判定同源）；② 主进程三处落盘改用**实际写入目录**（由落盘绝对路径反推）调用新共享纯函数 `shouldRegisterOutputInAssetLibrary`，判定不可能再与写盘分叉，库外目录统一「只落盘 + 返回内存 AssetInfo」（原先在库外目录也会登记，重启后资产凭空消失）；③ MCP 渲染作业侧把 `ui_kit_extract` 的 `outputDir` 归一后强制限定在资产库内（否则直接报错并给出默认目录），并在落盘后复查部件确实进了素材库（`assertPartsImported`）——「半成功」变成可读错误，不再静默。单测补前导斜杠 / 反斜杠 / 缓存根三组门禁用例
- **修复 dockview-vue 7.0.4 升级引发的 Studio 主窗口布局塌陷（竖栏贴左边、中间面板消失、点击无响应）**：`aae92b0` 把 `dockview-vue` 由 7.0.2 升到 7.0.4（为修掉「侧栏拖拽叠放后出现灰洞」），但 7.0.4 起 `DockviewVue` 的根节点从单个 `div` 变成 Fragment（dock 容器 `div` + 面板 Teleport 宿主），而 Vue 只会把父组件的 scoped 属性写到「单根」子组件的根元素上——内层 `div` 因此只拿得到 `class="studio-dock"`、拿不到 `data-v-*`。`StudioView.vue` 里 23 条 `.studio-dock …` 的 scoped 规则（含 `flex: 1; min-width: 0; min-height: 0`）编译成 `.studio-dock[data-v-*]` 后全部失配：dock 被压成 0 宽，竖栏成为唯一占据宽度的元素而贴到最左，中间整片空白且点不动（`readDockWidth` 取到的宽度、拖放后的 overlay 清理、`.studio-side-collapsed` 压制规则同时失效）。修法是让规则从本组件自己的元素穿下去——全部改写为 `.studio-main :deep(.studio-dock …)`，编译结果 `.studio-main[data-v-*] .studio-dock …` 稳定命中（特异性还提高一档）；dock 的 `flex: 1` 回归后竖栏自然回到最右，无需改动 DOM 顺序。新增守卫测试 `tests/studioDockScopedStyle.test.ts` 锁住这条约定与「dock 在竖栏之前」的顺序
- **Windows 沙箱命令不再弹出控制台窗口（补齐 6.0.0 那处修复漏掉的沙箱链路）**：6.0.0 修掉了「执行命令时反复弹出的命令行窗口」，但那只覆盖非沙箱命令——预载 hook（`dshHideChildWindowsHook`）只能改 Node `child_process` 的 `windowsHide`，而 Windows 沙箱（`@deepseek-ai/dsh-sandbox-windows-acl`）的子进程由原生 `CreateProcessAsUserW` 以受限令牌创建，并且**刻意不用** `CREATE_NO_WINDOW` / `CREATE_NEW_CONSOLE`（上游 spawn 模块注释与实测一致：受限令牌下带控制台隔离的子进程会在 DLL 初始化阶段以 `STATUS_DLL_INIT_FAILED`（`0xC0000142`）死掉）。于是宿主（GUI 主进程 → dsh）没有控制台可共享时，受限子进程只能新建一个控制台，表现就是每执行一条沙箱命令弹一次黑窗。本轮新增 `src/main/services/dshSandboxConsolePatch.ts`：把沙箱 spawn 的 `STARTUPINFO` 由 `STARTF_USESTDHANDLES`（256）改为 `STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW`（257）并置 `wShowWindow = SW_HIDE`（0）——只影响「新建控制台窗口如何显示」，受限令牌、沙箱模式、stdio 管道与 fail-closed 语义全都不动；若子进程最终共享了某个已有控制台，该标志不产生任何作用。落地两条：运行时在下拉 dsh 前对解析到的 dsh 依赖树打补丁（幂等，同一棵树只尝试一次；写盘失败只记一行日志，绝不影响对话），`scripts/bundle-dsh.mjs` 同步在 `out/dsh` 产物里预置同一处改动（安装目录只读时也能生效）。上游修好或换实现后本补丁自动失效：匹配不到调用点即静默跳过，绝不抛错。8 项单测锁住改写口径：两处 spawn 变体（管道 stdio / 继承 std handle）都改、缩进与其余字节逐字不变、幂等、结构体声明与无 `dwFlags` 的编码点不动、真实产物改写后仍是合法 ESM（`node --check`）、临时依赖树落盘与「已补丁」二次判断、构建脚本与运行时补丁的字面量防漂移。

- **AI 对话流里的 GIF 现在会动（消息卡不再只显示静态首帧）**：资产卡与消息气泡内 `@路径` 图片卡统一走 `getAssetPreviewUrl`（图片缩略图优先），而缩略图是 `nativeImage` 解码后写的 PNG——动图只剩第一帧，GIF 产物在对话里永远定住不动；点击大图预览因为取的是原文件，一直是动的，两者表现不一致。本轮把渲染层既有的「动图必须走原文件」口径（`resolveAssetPlaybackUrl`，资产媒体预览与资产编辑器在用）延伸到对话流两条渲染路径：新增 `features/media/animatedImagePlayback.ts` 收敛策略，`pickChatImageSrc` 只做 src 决策（动图且已进入播放态 → 原文件，其余一律「缩略图优先、缺失回退原文件」，非动图行为逐字不变），`observeInView` 与 `attachAnimatedImagePlayback` 负责「进入视口才换原文件、离开视口还原缩略图」，避免一屏多张 GIF 常驻解码（rootMargin 200px 提前预载）；`ChatAssetPreview` 用响应式观察（元素挂载后才开始观察、卸载即解绑），v-html 注入的气泡图片卡用命令式版本（节点被移除时自动停表）。动态图未进入视口前仍是静态缩略图占位，不改变首屏 IO 开销。10 项单测锁定决策边界（非动图即使用播放态也不换源、动图未进入视口仍是缩略图、缺原文件回退缩略图、缩略图缺失回退原文件、无 IntersectionObserver 时降级为始终可见、节点已脱离文档时绝不加载原文件）

## [6.0.0] — 2026-09-11

6.0.0 正式版（首个 6.0 稳定版）：内容为 6.0.0-alpha1 预发布验证过的同一批能力的完整快照，把 5.2「智能创作版」～5.5「2D 导演台」几条主线的落地成果一并交付——Agent 侧补齐项目级记忆、角色音色 / 声音克隆、智能粗剪与视频级媒体理解；本地视觉侧把内置 YOLO 从「能力底座」做成素材打标 / 一键抠图 / 精灵统一对齐等日常工具；2D 侧从舞台场景、骨骼装配摆姿一路做到动作资产容器、独立试播、帧序列 / sheet / GIF 产物与 Spine 骨架包导出；MCP 与工作流侧补齐节点类型自发现（`graph_node_types`）、单枚图标精修回炉、运行产物回注对话流与 Git 变更预览。相对 alpha1 另含两处 Windows 对话链路修复（执行命令时反复弹出的命令行窗口，以及 `NODE_OPTIONS` 预载路径被反斜杠转义吃掉导致的子进程 `MODULE_NOT_FOUND`）。本版为正式版（非 prerelease），会进入客户端自动更新的 `latest` 通道。

### Added

- **MCP 运行的工作流产物自动进入 AI 对话流（GIF / 拼版 / 成片直接出预览卡）**：此前只有 `generate_*` 这类同步生成工具会把落盘产物以预览卡追加到对话里；`task_run` 跑工作流的产物（`anim.2d` 的 `out-gif` 动图、`stage.2d` 的 `out-sheet` 拼版、输出节点成片）虽然写进了 `runStates` 与节点参数，但对话流没有任何读取通道，结果只能自己回图编辑器 / 素材库找。现在打通这条回路：`task_run` 受理即在主进程登记为旁路活动（`McpActivityTool` 新增 `task_run`，任务列表「MCP 生成」与执行日志同步可见），渲染层在任务终态后从任务图与 `runStates` 收集本轮「作品级」产物相对路径（新共享纯函数 `collectRunMediaPaths`：优先 `out-gif` / `out-sheet` / 输出节点成片末条，逐帧序列端口跳过、仅在完全没有作品级产物时才以单件末条兜底，按顺序去重并限 6 条防批量产物刷屏），随 `reportMcpTask` 终态回报新增的 `relativePaths` 回传；主进程把路径写进活动（`McpActivity.relativePath` 保留首条兼容单产物消费方，新增 `relativePaths` 承载完整清单），对话流据此逐条出预览卡（GIF 本就在图片白名单内，`<img>` 自动播放；多产物按 `asset:<id>:<i>` 各自去重，重复的延迟回调原地更新不重复插卡）。收集前先等任务写回完成（`waitForTaskIds`，30s 超时兜底），保证拿到的是物化后的相对路径而不是 dataUrl；受理失败 / 停止等异常路径同样收尾活动，避免活动一直挂在「运行中」。7 项单测锁定收集口径（GIF 优先且跳过逐帧 / 拼版 / 成片末条 / 无作品级时兜底 / 已有作品级不兜底 / 去重截断 / 未物化不收）
- **2D 舞台「动作帧序列 / sheet」成为节点产物（Agent / 工作流可直接取用）**：2D 骨骼编辑器的「导出序列帧」此前只能在弹窗里手动导出，是渲染层局部能力。现在同一套逐帧合成与拼版接进节点执行器：`stage.2d` 节点设 `stage2dAnimFps`（6 / 8 / 10 / 12 / 15 / 24，0 = 关闭，默认关闭）并带自定义动作（`stage2dAction`）时，运行节点即按该帧率采样动作逐帧合成透明 PNG，并从两个新端口输出——`out-frames`（逐帧帧序列图库，与单帧舞台图分开，避免下游「收集上游图片」把整套动作帧当素材序列吃掉）与 `out-sheet`（一张自适应拼版 PNG），同时全部落盘为工程图片资产、帧数 / sheet 路径 / 逐帧路径写回节点参数（`stage2dAnimFrameCount` / `stage2dAnimSheetRelativePath` / `stage2dAnimFramePaths`）；帧率为 0、无自定义动作或无骨骼装配时保持「只出单帧舞台图」的原行为，单帧合成或落盘失败只跳过该帧、绝不牵连整轮 cook（与动图 GIF 产物同一容错口径）。帧时刻表与编辑器导出同口径（帧数 = round(时长 × 帧率)，**不含终点**，循环动作首尾天然无缝），收敛为纯函数 `buildStage2dFrameTimes` 单一来源，超长动作夹到 240 帧上限防爆。弹窗导出区新增「帧率会写入节点、运行即产出帧序列 + sheet」说明与「最近一次运行产出 N 帧 + sheet（路径）」回显，且手动导出的帧率会写回节点，手动导出与节点产物保持同一档；`graph_node_types` 能力说明同步点出 `stage2dAnimFps` 语义，Agent 可自行发现；新增 7 项单测（帧率归一化 / 帧时刻表边界 / 执行器端到端产出端口值 + 节点参数 + 落盘次数）
- **AI 对话里的 Git 变更预览（文件清单 + 行级 diff，全程只读）**：agent 在工程里改完文件后，此前只能自己去 git 客户端翻看改了什么。现在每轮运行结束会自动在对话中追加一张「变更预览」卡：列出这一轮真正被改动的文件（新增 / 修改 / 删除 / 重命名 / 复制 / 未跟踪 / 冲突徽标 + 逐文件 +N/-M 行数），点开文件才按需拉取该文件的统一 diff 并逐行染色（新增绿 / 删除红 / hunk 蓝），支持刷新重采与折叠，随会话持久化（diff 不落 localStorage，展开时现取）。去重基于内容指纹：发送前静默记录基线指纹，运行结束时只筛指纹变化的文件，因此一轮最多一张卡、上一轮展示过且未再改动的文件不会重复刷屏；未跟踪文件由主进程读全文合成「新文件全新增」diff，二进制与超大 diff 分别给出提示。实现：主进程新增只读 `gitService`（`rev-parse` / `status --porcelain=v1 -z` / `diff --numstat` / `diff -U3`，`execFile` 直调不经 shell、路径二次 resolve 不可越出工程、`core.quotepath=false` 保证中文路径可读、`GIT_TERMINAL_PROMPT=0` + `GIT_OPTIONAL_LOCKS=0` 不弹凭据不抢锁），找不到 git / 不在仓库内 / 命令失败一律降级为 `reason` 返回而不抛异常（预览失败绝不打断对话）；新增 `git:status` / `git:file-diff` 两个 IPC 与 `StudioApi.getGitStatus` / `getGitFileDiff`；格式解析全部收敛到 `src/shared/git.ts` 纯函数（porcelain -z 的 rename 双字段、numstat 的 `{old => new}` 折叠路径、`+++` 头不被误判为新增行、未跟踪 diff 合成、相对路径越界校验），11 项单测覆盖
- **2D 帧动画运行即产出 GIF（MCP / 工作流也能拿到动图产物）**：GIF 合成此前只存在于检查器的「导出 GIF」按钮里（UI 动作），`graph_edit` / `task_run` 等 MCP 链路无法触及——外部 Agent 拿不到动图。现在 `anim.2d` 新增 `animGifFps` 参数（0 = 关闭，默认关闭以保持原有「只切帧」行为与耗时；上限 24fps）与 `out-gif` 输出端口：运行切帧后把逐帧 PNG（含「特效透明化」键控结果）交给新上下文能力 `composeGifFrames`（渲染层复用既有 `composeAnim2dGif`，零改动）合成动图，经 `saveRunMedia` 以 `image/gif` 落盘为工程图片资产（默认随节点输出目录配置，素材库自动可搜），并把 `animGifRelativePath` / 帧数 / 尺寸写回节点参数（检查器展示「已输出 GIF：{路径}（{N} 帧 @ {fps} fps）」）；帧率为 0、帧数不足 2 帧或渲染层未注入能力时不产出，既有链路行为不变。接线：`NodeExecuteContext` / `GraphRunOptions` 新增 `composeGifFrames`，任务商店 `graphTasks`（后台 cook / MCP）与前台运行会话 `useGraphRunSession` 两处注入，`task_run` 因此同源生效；检查器新增「运行输出 GIF」帧率下拉；`NodeTypeDefinition` 新增可选 `description` 并随 `graph_node_types` 返回，外部 Agent 可自发现 `animGifFps` 语义而无需猜参数名；3 项执行器单测锁定「开启 → 产出 out-gif 且落盘」「关闭 → 纯切帧」「未注入能力 → 不产出」
- **2D 序列动画 GIF 导出（`anim.2d` 从「只能逐帧看」到「可直接交付动图」）**：检查器的动画预览此前只有播放 / 帧率 / 循环 / 帧格，产物只能以 PNG 序列交付——新增「导出 GIF」按钮：用预览同一份切帧结果（含「特效透明化」的键控透明）按当前帧率合成动图，循环开关决定无限循环还是播放一次，透明背景原样保留（GIF 为单透明索引），落盘为工程图片资产（默认 `Assets/2D`，随节点输出目录配置）并自动刷新素材库；实现为零依赖纯 TS 编码器 `shared/media/gifEncode`——自研 GIF89a 写入（全局颜色表 / NETSCAPE 循环扩展 / 图形控制扩展 / LZW 码流与数据子块打包）配合跨帧中位切分量化（索引 0 固定留给透明色、5 位/通道最近色缓存查表），主进程落盘侧已有 `image/gif` → `.gif` 资产类型与媒体解码支持，故不新增任何运行时依赖（与 jpeg-js / pngjs 的既有取舍一致）；渲染层 `composeAnim2dGif` 负责逐帧解码、等比缩放（上限 512 控制体积与耗时）与 RGBA 采样；13 项单测内置 GIF 解析器与 LZW 解码器做逐码往返验证（覆盖 256 色随机大图的码长增长与字典写满重置、高重复图案的长字典链、多帧共用全局调色板互不串码、透明索引与入参校验）

- **MCP 单枚图标精修回炉工具 `graph_icon_refine`（图标包链路「某一枚画糊了」远程回炉）**：此前「整版图标表 → `image.gridSplit` 切格 → `image.iconPack` 打包」链路的逐枚精修（`iconRefine`）只有 dive 弹窗里的「重画这一枚」按钮，外部 Agent / MCP 无法触及——只能在图里手工删格重跑或整版重生成。新增工具：`assetId` + `splitNodeId` + `cellKey`（如 `1-1`）定位某一枚，`hint` 说明不满意点（或 `prompt` 直接给指令）→ 按整版画风重画这一枚方形图标卡片 → 写回同源打包节点的逐枚覆盖 `iconPackCellRefines` → 默认重跑打包节点、用精修图顶替该格 PNG（`repack: false` 可只写回）；返回 `cellKey` / 该枚名字 / `packNodeId` / 实际使用的指令 / `repacked`。实现上把弹窗的精修链路抽成共享执行器 `runIconRefine`（渲染层），弹窗与 MCP **共用同一实现**，不再有两套口径：上下文与指令来自既有纯逻辑（`resolveIconRefineContext` / `buildIconRefineInstruction`），整版源图解析复用 `resolveNodeUpstreamImageUrl`（与编辑弹窗源图逻辑对齐），单格裁切复用 `composeImageGridCell`（`edgeInset: 'auto'`，与打包同一 canvas 口），生成模型 / 服务实例克隆上游整版节点保证画风一致；写回新增共享纯函数 `withIconPackCellRefine`（不可变、只动本格、经 `normalizeIconPackCellRefines` 归一化，3 项单测覆盖）；MCP 侧经新增 IPC 信道 `MCP_GRAPH_ICON_REFINE`（渲染层执行生图 + 打包，10 分钟轮询预算）回报，`graph_edit` 同款「编辑器打开时拒绝写入」保护同样适用；打包重跑用任务商店 `invalidatedNodeIds` 禁用该节点旧 done 结果，避免复用缓存导致精修图不生效；外部 Agent 调用期间应用内可见活动——主进程登记 `McpActivity`（新工具类型 `graph_icon_refine`），任务按钮角标与任务列表「MCP 生成」区出现运行中条目（终态后归档到近期列表并给出资产路径），执行日志同步生成 `MCP graph_icon_refine` 会话、素材库资产卡片显示旋转角标（`begin` 新增可选 `assetId`：运行中即可定位资产——精修要求该图编辑器关闭，卡片角标是应用里唯一能直接看到「这一枚正在被重画」的地方；同一位置角标 MCP 活动优先于视频打点态，列表视图在资产名左侧显示旋转圆点）；`McpActivity` 新增 `detail` 字段（界面副行优先于 `model` 展示，这里用于显示「修正：…」或「按整版画风重画这一枚」）
- **MCP 节点类型清单工具 `graph_node_types`（外部 Agent 自发现可建节点）**：此前 MCP 只有 `graph_edit`（`node_upsert` 传 typeId）与 `graph_read`（读已落盘图），Agent 想知道「这张图能加哪些节点 / 新节点叫什么类型」只能靠猜或试探——猜错的 typeId 会被 graph_edit 跳过并记入 warnings。新增只读工具 `graph_node_types`：列出**与 graph_edit 的 `node_upsert` 校验同一白名单**的节点类型（清单取自共享常量 `MCP_GRAPH_EDIT_SCOPE` = 宿主资产子图 + `listAddableNodeTypes`，两者永不脱钩），每项含 `typeId` / 名称 / 分类 / 资产类型 / 端口（连线 `fromPort` / `toPort` 用的 id、方向、数据类型、是否多连）；`includeParams: true` 附带默认参数作为 `node_upsert` 的 `params` 起点，`typeId` 精确查单类型且对「不存在」与「存在但不可添加（输出 / 边界节点）」分别给出可区分的提示；新增节点类型（如 `stage.2d` / `image.gridSplit` / `image.iconPack`）随注册自动进入清单，无需改工具代码；契约单测锁定「清单内类型 graph_edit 全部能建、清单外被跳过」（对应 `tests/mcpGraphEdit.test.ts`）
- **Spine 骨架包导出（5.4「Spine 骨骼拆件与装配数据」导出侧 / 5.5「骨骼装配与摆姿」Spine 导出待办句落地）**：stage.2d 编辑器「骨骼」页新增「Spine 骨架包」导出——把挂到关节的可见部件层按放置计划从源图裁出实际绘制主体、缩放到部件页尺寸成独立透明 PNG 页；共享纯函数层 `shared/gameAssets/stage2dSpineExport` 做全部几何换算（root 骨承载舞台根锚点、y-down→y-up 翻转即局部 y 取反 / 旋转取反并入 setup pose、位图不翻转、每挂点生成 attach 子骨承载偏移与部件旋转、ground 锚点=图像底边中点故 region 中心上移半高、部件名安全化与槽名去重），输出 Spine 3.8 `skeleton.json`（bones / slots / skins region）+ `.atlas`（每部件一页）；渲染层 `composeStage2dSpineExport` 像素拼装与纯函数共用同一放置计划口径（12 项几何单测）；部件页落 `Assets/2D/Spine/<包名>/` 工程媒体自动入库，skeleton.json 与 .atlas 同目录写工程文件，供 Spine 编辑器 / 引擎直接导入。立绘自动拆件（剥层切分半自动工具）仍待办
- **2D 动作资产独立试播宿主（5.5「动作资产独立预览宿主」落地为素材库浮窗）**：素材库双击 2D 动作资产或右键「🏃 试播 2D 动作」即开全局浮窗（复用 StudioFloatingWindow）——直接用动作资产自带的装配快照 + 动作帧实时 FK 骨架试播：播放 / 暂停 / 停止、进度拖拽即时采样、循环 / 单次随动作数据、静态自适视口（绑定位 ∪ 全部关键帧取景，播放不跳框）；空帧 / 单帧定格 / 无装配分别给出「先回 2D 骨骼编辑器补帧再存」「不可循环」「无装配」引导文案，正常资产提示可在其他 2D 骨骼节点编辑器「📥 载入素材库」选中即载回精修（骨架用与 2D 骨骼编辑器同源的 `computeStage2dRigTransforms` / `sampleStage2dAction` 纯函数，观感与编辑/导出一致）
- **2D 动作资产容器（5.5「导出与资产出口」动作资产落地）**：素材库新增数据型资产类型 `motion2d`（双语命名「2D 动作」/ 图标 / 工具栏「新建 2D 动作」，主进程 createAsset 自动播种标准人形装配 + 空动作包）；动作资产包 `shared/gameAssets/stage2dActionAsset` 纯函数层把「动作 + 创作装配快照」归一化为可入库纯 JSON（含 pack / unpack / 容错单测）；stage.2d 编辑器动作区新增「💾 存为动作资产」（当前动作 + rig + 摆姿写入素材库，默认名取动作名，成功刷新并提示跨节点可复用）与「📥 载入素材库」（下拉列出全部 2D 动作资产，载回即试播——按关键帧关节 id 命中检测，0 命中拒载提示装配不匹配、无动作帧提示先回编辑器）；动作因此从「节点 params」升级为可复用的工程内资产，跨 rig 以关节命名映射生效、未命中关节自然忽略；motion2d 暂无独立编辑窗（双击已接入素材库试播浮窗，见上），Inspector 仍可看元数据 / 改名，主入口是 2D 骨骼节点编辑器
- **从表演视频生成骨骼关键帧动作（5.5「骨骼装配与摆姿」参考视频待办落地）**：stage.2d 编辑器「骨骼」页动作区新增「🎬 从视频生成动作」浮窗——选工程视频资产后预载元数据取时长，按帧率（4~24fps、单条上限 60 帧）均匀抽帧（复用主进程 ffmpeg 帧采样桥），逐帧 YOLO pose（跟随上一帧跟踪 / 平均置信最高选主角色，支持镜像参考），`solveStage2dPoseFromSkeleton` 逐帧反解为 pose 关键帧（空帧剔除、补动作起始帧、可选闭环收尾帧）；生成结果以「custom」动作进入既有「动作试播」（播放 / 定格 / 导出动作帧链路全部复用），点「保存」即随节点 params 的 `stage2dAction` 持久化（graph schema / 保存链路 / 参数桥接层单测），重开节点自动恢复该动作
- **帧动画 sheet 循环试播（5.5「2D 导演台」动作与循环预览收尾）**：素材库右键任意图片资产 →「帧动画试播」浮窗（复用 StudioFloatingWindow）——`frame.animGen` / `anim.2d` 产出的网格序列 sheet PNG 由渲染层 `resolveAssetFrameSheetGrid` 从生成内图软解析 rows×cols 自动预填，普通多帧 PNG 手填行列即可切；播放器 `SheetFramePreview` 用 rAF 按帧率（2 / 4 / 6 / 8 / 10 / 12 / 15 / 24 / 30fps）行优先逐格切帧循环试播（循环开关、单帧步进、帧计数、整张网格总览点击跳帧），透明棋盘底直查接缝与抖动；通用播放组件可再挂到任意宿主
- **导出与资产出口：动作帧序列导出（5.5「2D 导演台」续）**：stage.2d 编辑器「骨骼」页新增「导出动作帧」——选中试播动作按帧率（6 / 8 / 10 / 12 / 15 / 24fps）把动作 cook 成透明 PNG 序列帧（复用合成管线 `composeStage2dCanvas`，逐帧采样首尾衔接可无缝循环），并自动拼一张水平序列 sheet（`composeStage2dFrameSheet` 渲染线程本地拼版，自动等比缩放控制尺寸）；帧与 sheet 经宿主 `saveGraphRunMediaForNode` 落盘为工程图片资产（默认 `Assets/2D`，可随节点输出目录配置），素材库自动刷新即可拖回预览 / 交给引擎循环播放；导出不入节点 params / generatedImages（动画帧是复用资产而非节点产物），编辑器显示导出进度与结果
- **动作与循环预览：pose 关键帧循环试播（5.5「2D 导演台」续）**：`shared` 层新增动作纯函数层 `stage2dAction`——秒制 pose 关键帧插值循环（逐关节最短路径角度插值、`{}` 帧=回绑定姿势可平滑回绕、循环对时长取模 / 非循环夹取，19 项新单测）与内置动作预设 `stage2dActionPresets`（待机呼吸 / 挥手 / 欢呼 / 节奏摇摆，按人形模板关节命名，播放到任意 rig 时命中的关节照常驱动）；stage.2d 编辑器「骨骼」页新增「动作试播」区块——选内置动作即循环播放、暂停 / 停止回到试播前摆姿、可一键把当前采样帧「定格」为你的摆姿；拖关节 / 滑杆摆姿、人形模板、图片反解应用与切离骨骼页、关闭浮窗都会自动停止试播；动作数据结构同时是 P1「Spine 关键帧动画编辑器」时间轴的本地契约
- **素材视觉打标**：资产入库 / 打开工程时对图片与视频首帧跑内置 YOLO 本地检测（全程离线）——COCO 80 类对象标签按类聚合 + 逐框主体位置（原图像素坐标）写入资产旁挂 meta（`asset.visionTags`，`shared/visionTags.ts`）；已有结果自动跳过、替换媒体 / 重新导入自动重打，模型未就绪时打标自动跳过、模型可用后打开工程即补齐。素材卡直接展示对象标签 chip（中文名 × 数量，最多 3 个 + 更多），资产库搜索同时匹配名称与视觉标签，为「资产语义检索（P1）」铺好本地标签数据源
- **素材视觉打标：弱置信度标签弱化**：置信度 <60% 的对象标签按「疑似」处理——素材卡与素材检查器以「疑似」前缀 + 弱化样式展示并附低置信度提示；COCO 80 类不含蝴蝶、蜻蜓等细分类，模型会把蝴蝶强行归为鸟（实测 41%~64%），弱化展示避免用户误当可靠结论
- **音效库**：内置 22 个常用音效预设（转场 8 / UI 7 / 环境 7，中英双语，`features/timeline/sfxPresets.ts`），一键「生成并上轨」复用 AI 音效生成管线；分类浏览 + 资产库声音一键「导入上轨」
- **项目级 Agent 记忆**：工程 `.aiartengine/memory.md` 跨会话沉淀项目偏好（风格 / 机位 / 角色一致性 / 其它），工程创建 / 打开时由配置自动生成基线，每轮对话注入 persona（截断 4000 字符）；MCP 工具 `project_memory_read / append / write`
- **角色音色 / 声音克隆**：工程 `.aiartengine/voiceProfiles.json` 角色音色档案（角色 → 音色 id / 克隆参考音频），配音节点按角色（`generateSpeechCharacter`）自动取档实现跨镜头一致配音；`referenceAudio` 透传火山方舟声音复刻（few-shot voice clone）；声音节点检查器「角色音色」下拉 + 档案管理对话框；MCP 工具 `voice_profile_list / upsert / delete`
- **智能剪辑（AI 粗剪）**：`shared/graph/smartCut.ts` 依据视频素材标题 / 分镜描述编排视频轨顺序、每段时长与转场；时间线「智能粗剪」调用剧本节点文本模型生成方案，预览对话框可调时长与转场后一键应用（仅重排视频轨，其他轨保留）
- **视频级媒体理解**：媒体质检从视频首帧升级为多帧序列审核——`shared/graph/videoReview.ts` 按时间均匀抽帧（含首末帧），主进程 ffmpeg 按时间戳取帧（`video:extract-frames`），质检执行器图片优先、帧补位（上限 6 张），帧数 >1 时提示词追加「同一视频时间切片」说明，无 ffmpeg 自动回退首帧
- **人声 / 伴奏分离**：时间线「人声伴奏分离」把选中片段音源拆为对白与伴奏（内置 ffmpeg 中置 / 侧置声道提取，`shared/graph/audioSeparation.ts` 纯函数），产物落 `Cache/Separated/<stem>/`，对齐原位置分别上配音轨与音乐轨，混音器调比例后再混音导出；第三方 AI 分离接入位已预留（配置 `AUDIO_SEPARATION_API_URL` 即启用）
- **BGM 音乐生成接入百炼 Fun-Music**：MiniMax `music_generation` 自 2026-08-20 对新用户 / 免费用户停服，新增通义千问（DashScope）提供商 Fun-Music 音乐生成平替——注册 `fun-music-v1` / `fun-music-preview`（audio 模态，`/api/v1/services/audio/music/generation`，仅华北2北京，邀测需在百炼模型广场开通），设置页支持勾选 audio 模态、门面 / MCP / 时间线 BGM 生成链路自动选型；MiniMax 旧接口保留供历史付费用户继续使用
- **本地一键抠图（离线）**：内置 YOLO 实例分割升级为软掩码通道——掩码以整张 letterbox 画布的网格随 letterbox 几何回传，渲染层 `shared/yoloCutout.ts` 纯函数管线完成网格 → 原图坐标双线性采样、多实例取 max 合并、置信度阈值二值化与可分离盒式羽化（均有单测）；资产检查器图片条目新增「本地抠图」一键入口：自动识别画面主体、多主体勾选保留、掩码阈值 / 边缘羽化 / 裁剪到主体可调，透明棋盘格实时预览后保存为透明 PNG 落 `Assets/Cutouts` 自动入库，供图流程与时间线 overlay 直接使用；png/jpeg 直接走主进程解码保持原分辨率，webp 等由渲染层 canvas 解码兜底
- **精灵统一对齐（2D 游戏资产 5.4 起步）**：`shared/gameAssets` 统一对齐纯函数层——由透明通道求主体外接框，按统一画布等比缩放并以中心 / 脚底锚点就位（`spriteGeometry.ts`），多帧平移去抖估计（掩码 + 灰度代价搜索），`spriteManifest.ts` 构建带锚点的 sprite-batch 清单（全带单测）；节点图新增「精灵对齐」`image.align` 节点（承接本地抠图产物）——参数态 `imageAlign`（画布 / 锚点 / 主体高度占比 / 地面留白 / 超宽收缩），执行器经渲染层 `composeImageAlignCanvas` 本地像素合成、下钻检查器可调参数并预览，为角色差分 / 特效序列 / 骨骼拆件 / UI 部件提供统一几何前置
- **2D 舞台场景落地（5.5「2D 导演台」起步）**：`shared/gameAssets/stage2dScene` 舞台共享层——统一画布 + 按 z 序精灵层叠放的场景状态 / 归一化夹取 / 逐层锚点落位放置计划（复用精灵统一对齐几何、ground 层共踩同一地面基线，带单测）；节点图新增「2D 舞台」`stage.2d` 节点——参数态 `stage2dScene` 入 GraphNodeParams 随 free canvas 图持久化，新建节点播种默认舞台场景，右键「2D」分组可添加，为多精灵按锚点就位 / 换装拼接 / 骨骼摆姿预览的独立平面舞台铺好共享地基
- **stage.2d 执行器接线与像素叠绘（5.5 地基续）**：上游精灵（如级联 `image.align` 输出）自动成层 `stageSceneWithUpstreamSources`（复用同序层 id / 对齐参数，重跑不抖动，带单测），渲染层新增 `composeStage2dCanvas`——多精灵层按 z 序依锚点放置计划叠绘单帧透明 PNG；`executeStage2dNode` 端到端接线（像素源逐层解析 → 合成 → 物化落盘 → 图库双输出，层随 params 持久化），前/后台两条运行路径均注入合成器
- **YOLO pose 反解赋起始姿势（5.5「2D 导演台」续）**：`shared` 层新增纯平面 FK 姿势反解 `stage2dPoseSolve`（无 THREE：自根向下逐骨把 rig 子链方向贴到关键点方向、只动旋转保留自身比例、低置信不驱动、flip 镜像换边 + 水平反射、torso 中髋→中肩）与一键人形模板 `stage2dHumanoid`（中性站姿，命名已按可驱动约定）；stage.2d 编辑器「骨骼」页新增两个入口：按画布重建人形骨架、「从图片反解姿势」浮窗（图片素材 → 自动 YOLO 检测 → 逐段命中状态 chips → 应用覆盖 pose，视口立即按 FK 显示）；角色命名含 chest/shoulder/elbow/wrist/hip/knee/ankle + L/R 即自动参与驱动（11 项新单测）
- **2D 骨骼装配与摆姿编辑器（5.5「2D 导演台」续）**：stage.2d 编辑器左栏分「层/骨骼」两页——骨骼页可加/删关节、改名、换父级、调绑定偏移，把部件层挂到关节并微调挂点 X/Y；摆姿用旋转滑杆或直接在视口拖关节（骨骼线 + 关节叠层随画布缩放平移，FK 实时驱动子链与挂件），pose 只覆盖旋转、可一键回绑定姿势；挂到骨骼的层在合成时以自身锚点对准挂点并随关节旋转，`composeStage2dCanvas` 与 stage.2d 执行器同步消费 rig/pose（导出帧与编辑器预览一致）；rig/pose 随节点 params 持久化，参数 schema / 编辑器 api / 保存链路与会话状态全接线（桥接层单测）
- **2D 骨骼装配共享层（5.5「2D 导演台」骨骼摆姿地基）**：`shared/gameAssets/stage2dRig`——关节层级（相对父关节的绑定偏移与旋转）+ attach 槽（舞台层挂到关节）+ 平面正向运动学：父关节旋转带动子关节与挂点、pose 只覆盖旋转不改写绑定值（可随时回绑定姿势）、父关节缺失或成环自动断链挂根、角度收敛到 (-180,180]（均有单测）；该结构同时作为 5.4 导出 Spine `skeleton.json` 的目标契约，供后续编辑器装配面板与拖动摆姿接入
- **2D 舞台正交视口与层微调（5.5「2D 导演台」续）**：舞台编辑器视口升级为正交视口——滚轮以光标为锚缩放、拖拽平移、复位自动适配画幅，栅格与 ground 基线 / 中心十字参考线可开关；新增层手动微调 `offset`（「微调层」模式下拖拽选中层，或数值输入 / 一键归零），微调叠加在锚点自动落位之上，共享层负责补默认值、越界夹取与放置计划叠加（均有单测），旧场景缺省偏移自动回落 0
- **2D 舞台编辑器（5.5「2D 导演台」）**：双击 `stage.2d` 节点下钻独立 2D 舞台编辑器——层列表按 z 序叠放（上移/下移、显隐、移除，从资产库添加精灵即按锚点就位）、舞台参数（统一画布尺寸、ground 地面语义与留白）、选中层参数（中心/脚底锚点、内容占高、地面留白、限制宽度），透明棋盘视口经 `composeStage2dCanvas` 实时合成预览；「应用到节点」把舞台参数与合成帧一并写回，卡片立即显示结果。同时修复 `stage.2d`（note 分类）双击被误判成可记事本节点、弹出记事本的问题

### Fixed

- **Windows 上 AI 对话过程中不再频繁弹出命令行窗口**：dsh 运行体的子进程服务（`@deepseek-ai/dsh-subprocess-local`）spawn 时只传 `cwd` / `env` / `stdio` / `detached`，没设 `windowsHide`；而宿主是 GUI 进程（没有控制台窗口），于是 agent 每执行一条命令（`bash -c`、`git`、`node`…）Windows 都会新建一个可见控制台窗口，表现为对话期间反复闪黑窗。上游修好前由启动参数兜底：每次拉起 dsh 前在 dsh home 写一份预载 hook（`aiart-hide-child-windows.cjs`），把 `child_process` 各启动 API（`spawn` / `spawnSync` / `fork` / `exec` / `execFile` / `execSync` / `execFileSync`）的 `windowsHide` 默认置为 `true`——只改这一个默认值，参数形态、返回值、事件语义与调用方传入的 options 对象都不变（hook 在对象副本上补，不 mutate 入参）；hook 幂等（IIFE + 全局哨兵，被 `--require` 与 `NODE_OPTIONS` 各预载一次也只生效一次）且任何失败静默忽略，绝不拖累对话。注入覆盖两条路径：node 直启用命令行 `--require`（已实测 dsh 的 ESM `import { spawn }` 同样被 live 接管），npx 现场拉包与 dsh 内部再拉起的 Node 子进程走 `NODE_OPTIONS`（路径含空格用双引号包裹，Node 只认双引号；且路径一律换成正斜杠——Node 分词该变量时把 `\` 当转义符吃掉，原生路径 `C:\Users\…\hook.cjs` 会变成 `C:Users…` 让子进程启动即抛 `MODULE_NOT_FOUND`（requireStack: `internal/preload`），命令行 `--require` 参数没有这层解析故仍用系统原生路径）；顺带补上我们自己两处 `spawnSync`（`node --version` / `npm config get cache`）遗漏的 `windowsHide`；新增 14 项单测（vm 沙箱逐一锁定各 API 的参数形态 / 选项保留 / 幂等 / 显式 `false` 也覆盖，外加真实 Node `--require` 与 `NODE_OPTIONS` 两条预载链路的端到端用例）
- **GIF 动图预览不再退化成静态首帧**：`anim.2d` 导出的 GIF 在检查器里预览时常只有第一帧、不播放动画——图片预览走 `getAssetPreviewUrl`，而它对图片返回的是 `.aiartengine/thumbs/` 下的缩略图 PNG（`nativeImage` 解原图所得，GIF 只剩首帧），且仅在缩略图尚未生成时才临时回退原图，故表现为「第一次打开会动、之后不动」。新增共享 `isAnimatedImageFilePath`（GIF 集合，可扩展）与渲染层 `resolveAssetPlaybackUrl`：动图预览改走 `getAssetFileUrl` 原文件（`studio-media://` 已按扩展名给出 `image/gif`，`<img>` 自动播放动画），静态图仍用缩略图省内存与 IO；资产检查器 `AssetMediaPreview` 与资产编辑器 `AssetEditor` 两处大图预览统一走该入口，列表 / 节点卡缩略图保持静态首帧不变（缩略图逐张播放既费内存也失去缩略图意义）
- **GIF 动图不再显示「一键抠图 / 智能构图 / 提取 UI 部件」入口**：这三项本地处理都只对单帧像素生效（`<img>` 载入 GIF 后 canvas 取到的是播放中的某一帧，产物也注定是静态 PNG），对动图既不可预期也无意义——`AssetInspector` 的 `cutoutSourcePath` 现复用 `isAnimatedImageFilePath` 识别 GIF 并直接置空，三个入口区块随之隐藏；静态图（png / jpg / webp）入口保持不变

## [6.0.0-alpha1] — 2026-09-09

6.0.0-alpha1 内部预发布（首个 6.0 alpha 构建）：内容为当前 `main` 上 [6.0.0]（5.2 智能创作版）的完整快照。本版主要用于验证 GitHub Actions 三平台自动构建 → 静默安装 + 启动冒烟 → GitHub Release 自动发布全链路；预发布版本会标为 GitHub prerelease，不会被作为 `latest` 推给 5.x 稳定版用户。

## [5.0.7] — 2026-08-31

5.0.7 体验优化版：缩小安装包、加快安装解压——内置 dsh 运行体（`resources/dsh`，约 200MB）只保留运行必需文件，剔除 sourcemap、类型声明、测试与文档目录、Markdown 与点文件后，文件数 -55%（29899 → 13517）、体积 -36%（204.5MB → 130.6MB）。NSIS 安装逐文件解压与杀软扫描开销随之大幅下降，全新安装明显更快，安装包下载也更小。

### Changed

- **dsh 以目录形态直接进包，放弃 zip 解压方案**：早期 5.0.7 曾把 dsh 压成单文件 zip、首启解压到用户目录——升级会破坏运行体文件权限、解压需等待数秒且旧版解压结果在新版变更后成为 200MB 孤儿垃圾，故回退为 `resources/dsh` 目录直接进包：安装即用、随应用升级、权限继承安装目录；删除解压进度 UI 与相关 IPC；首次启动自动后台清理旧版遗留的 `userData/dsh-runtime`
- **dsh 运行体裁剪（含误删防护）**：`scripts/bundle-dsh.mjs` 复制依赖闭包时过滤非运行文件（`*.map`、`*.d.ts`、`test`/`docs`/`examples` 目录、`*.md`、仓库/工具配置类点文件），保留 `LICENSE`、`CHANGELOG` 等合规文本；`dist/` 目录与数据类点文件（如 `.manifest.json`）受保护不过滤；新增**引用可达性校验**——扫描产物内全部 JS 的相对 `require`/`import`，对照源包区分「裁剪误删」与「可选引用」，误删即中止构建；裁剪后 dsh 131.4MB / 13586 文件，安装包 153.8MB（较早期全量版 -38%）

### Fixed

- **测试文件 lint 清零（`npm run lint` 恢复 0 error）**：`GraphRunResult.error` 本就是可选字段，4 处 `(result as any).error` 是多余 cast（`no-explicit-any`），改为直接读 `result.error`；`uiKit.test.ts` 九宫格解构去掉 3 个未使用变量（`no-unused-vars`），改用位置留空并对齐 3×3 row-major 顺序注释

## [5.0.6] — 2026-08-31

5.0.6 修复版：恢复安装包内置 dsh 运行体——electron-builder 26 的 copyDir 过滤会丢弃「复制源根目录下的 node_modules」，导致 5.0.4 / 5.0.5 安装包 `resources/dsh` 只残留 package.json，用户首启被迫走 npx 联网下载（1–2 分钟）。本版修复后安装包重新自带约 200MB dsh 运行体，开箱即用。

### Fixed

- **dsh 内置运行体重新进包**：`extraResources` 复制源由 `out/dsh-bundle` 改为其下的 `node_modules`（复制源根即目录本身，绕过 electron-builder 26 的过滤缺陷），安装包恢复完整 dsh 运行体
- **dsh 启动不再因 HMR 插件崩溃**：dsh 0.1.1-rc.2 的 headless 启动会无条件创建 `cordis-plugin-hmr`，其要求 loader 能访问 Node 内部模块（`loader.internal`）。内置 Node（Electron 44 / Node 24）下此前未注入 `--expose-internals`，启动即抛 `failed to apply loader entry … (cordis-plugin-hmr): --expose-internals is required for HMR service`。现在以 Node 直启 dsh 时注入该 flag（内置/系统 Node ≥22 均支持），对话恢复正常
- 5.0.4 / 5.0.5 已安装用户可通过自动更新升级到 5.0.6 修复；已装 5.0.5 的升级请求会被 `latest.yml` 正常接收

## [5.0.5] — 2026-08-31

5.0.5 新版本：**dsh 运行时离线打包**——DeepSeek Harness 运行体与 Node 运行时随安装包内置，执行复用 Electron 内置 Node（`ELECTRON_RUN_AS_NODE`），用户无需安装系统 Node 22.19+，也不依赖 npx 联网拉包，开箱即用。

### Added

- **dsh 运行时离线打包**：dsh 运行体随应用分发，`resolveNodeCommand()` 优先使用内置 Node（Electron `process.execPath` + `ELECTRON_RUN_AS_NODE=1`），未命中才回退系统 `node`
- harness 状态检测与提示同步更新：识别内置 Node（Electron 44 内置 Node 24.x），不再出现「请先安装 Node.js」引导
- 文档同步：README（中/英）、dsh 使用文档、官网使用手册（中/英）均已更新

### Docs

- 路线图重构为按优先级划分的 P0 / P1 / P2 方向；P0「dsh 运行时离线打包」本次完成

## [5.0.4] — 2026-08-31

5.0.4 新版本：引入 Skill 技能系统——对话 Agent 自动注入内置创作技能（分镜 / 导演审核 / 系统创作），并可在设置中添加自定义技能；AI 对话面板新增真实上下文用量环形进度、模型与会话下拉选中态对勾、任务列表内嵌消息流与提问弹窗。

### Added

- **Skill 技能系统**：内置 GraphSkill 快照注入 AI 对话 Agent，对话时按需加载为指令；快照带指纹去重，未变化时跳过重写，节省 IO
- 设置 → **自定义技能** 面板：展示技能目录与内置 / 自定义数量，支持「打开目录」「生成示例模板」，放入 dsh SKILL.md 格式文件后下次对话自动生效
- AI 对话面板**真实上下文用量环形进度**：按 dsh 上报的 inputTokens + 缓存命中实时显示已用 / 上限，进度随对话动态变化
- AI 对话**提问弹窗**（ask_user_question）：Agent 需要确认时弹出选项供用户选择，并按对话模式约束可用工具
- **界面输出 Skill 工具调用卡**：harness 运行日志中以卡片形式展示 skill 工具调用

### Changed

- AI 对话模型下拉、会话下拉改为自定义菜单，当前选中项以对勾 + 高亮标记
- 任务列表内嵌到消息流中展示，运行状态随消息滚动可见
- 允许把资产 / 参数窗口拖入 AI 对话页签
- README 与官网新增技能系统文档（使用手册 §5.6、主页特性卡）

## [5.0.3] — 2026-08-30

5.0.3 修复版：一键工作流创建的节点标题不再有英文直显死角（任务列表、运行日志、note/演示卡片统一走 i18n 解析）；世界元素生成节点 dive 后正确播种出对应子图。

### Fixed

- 一键工作流创建的节点在任务列表、运行日志、note/演示卡片等入口直显英文复合标题（如 `Director Review · Beat Breakdown Table`）：新增 `graphNodeDisplayTitle` 统一解析层，画布卡片、属性面板、任务列表、运行日志全部改走 i18n 标签解析，兜底逻辑不再回退英文原文
- 世界元素生成节点 dive 后没有创建出对应子节点：dive 时若子图为空，回退到资产级世界目录播种（`applyWorldCatalogOnOpen`），并在播种完成后才挂载子编辑器，避免空画布

### Docs

- 新增 MCP + AI 对话教程视频脚本（`docs/tutorial-script/mcp-ai-chat-tutorial-script.md`）

## [5.0.2] — 2026-08-30

5.0.2 修复版：AI 对话面板多轮记忆升级为 dsh 原生持久化 session，模型读到的是真实消息序列（含工具调用历史），而非文本拼接的上下文。

### Changed

- AI 对话面板多轮上下文改为 dsh 原生持久化 session：将 `ChatSession.id` 传入 dsh，runner 对已有 JSONL 会话执行 resume（不存在则自动创建），多轮对话成为真实消息序列，含工具调用与崩溃恢复，删除文本拼接上下文路径
- 删除 AI 对话会话时同步清理磁盘上的 dsh JSONL 记录，避免同 id 会话被"幽灵恢复"

### Fixed

- AI 对话面板多轮记忆失效：对话历史作为上下文传入模型，模型可引用前面轮次的对话内容与工具执行结果

## [5.0.1] — 2026-08-30

5.0.1 修复版：长耗时生成（3D / 视频）不再被 MCP 超时误判为失败而重复提交，对象存储上传增加会话级幂等缓存。

### Added

- 对象存储上传会话级幂等缓存：同一本地文件 / data URL 作为参考媒体时只上传一次（重试、图节点、AI 对话、Agent 重发等多入口不再产生重复对象）；缓存按文件路径 + size + mtime / 内容哈希做 key，预签名 URL 有效期内直接复用，删除对象后自动失效

### Fixed

- MCP 工具调用超时延长至 120 分钟，与 HTTP 层长超时对齐：`generate_model3d` / `generate_video` 等"提交后阻塞轮询到完成"的长任务不再被默认 60s 超时误判为失败
- Lux3D 单账号并发冲突改为自动重试：识别并发冲突错误后指数退避（10s 起步、5 分钟封顶、12 次），非冲突错误立即抛出，避免 Agent 并行生成时撞车
- AI 对话面板选择资产引用后自动补空格，避免继续输入时再次误触资产选择窗

## [5.0.0] — 2026-08-30

5.0 正式版：外部 Agent（MCP）集成与 AI 对话面板，支持第三方工具调用本应用工作流。

### Added

- 内置 MCP 工具服务：外部 Agent（Claude Desktop / Cursor / 其他支持 MCP 的客户端）可通过 stdio 桥或 `/mcp` 端点（streamable HTTP 直连）调用本应用能力——规划/落盘工作流、管理工程资产、运行宿主资产工作流与状态回报
- MCP 工具面：`models_list` 与 `generate_image` / `generate_video` / `generate_model3d` / `generate_speech` 语义生成工具；`graph_read` / `graph_edit` 读写宿主资产图（节点增删改/连线，端口校验+编辑器冲突保护）；`task_run` / `task_status` 运行工作流；`folder_list` 资产分类与 `folderId` / `outputDir` 落盘
- MCP 稳定性：token 跨重启持久复用（退出保留 `mcp.json`）、设置界面可直接编辑/保存 Token；操作审计落盘（JSONL 截断/滚动）；生成并发闸门（默认 3 可调）；`generate_*` 支持 `extraParams` 低频参数透传；旁路生成活动在任务列表可见可查；Host/Origin 校验防 DNS rebinding
- 新增 DeepSeek Harness AI 对话面板（MCP 工具调用）：应用内 AI 助手可边对话边调用 MCP 工具；dsh 运行体打包进安装包，无需额外安装 Node 环境
- 任务容错模式：节点失败降级（continued）不整链中断，运行日志 / 流水线总览 / 节点状态同步
- 媒体质检增强：专用质检模型 + 参考图/审核对象角色判定 + 五维评分，返工接入备选模型链与图片尺寸校验
- 工作流规划支持取消（AbortSignal）：调用轮次间检查取消，取消不再发起新一轮模型调用
- 一键工作流新增行业模板：电商带货 / 游戏 3D 资产 / 漫画出版 / 知识口播 / 3D 白模预演
- 导演台新增着色模式与线框模式菜单
- 官网重构：英文版页面与中英语言切换、全站深色主题、按 Diátaxis 四层重构文档体系、SEO 与社交分享优化（og 卡片图 / hreflang / robots / sitemap）、MCP 接入教程页

### Fixed

- AI 对话面板模型选择不生效：dsh 对话通道改为每次运行前将面板选中的模型写入 dsh `settings.yaml`（`agent-default-model` + `llm-deepseek.baseURL`），不再回落到内置默认 `deepseek-v4-flash`（多数 OpenAI 兼容端点不存在该模型，导致 `HTTP_404`）

### Changed

- 语音生成统一落盘为工程资产（`generateSpeechAsset`），与图片生成同一资产模型
- MCP stdio 桥改纯隧道：协议收归应用 `/mcp` 统一处理，协议层支持 `notifications/cancelled` 与外部信号中止

## [4.1.1] — 2026-08-28

### Added

- 3D 模型生成新增 Lux3D（AHOLO）提供商：文生 3D 支持 7 种风格选择
- 导演台物体支持材质贴图覆盖（基础贴图 / 法线贴图）：替换、隐藏、还原模型自带贴图
- Cache 产物模型文件 `modelRelativePath` 回退加载，新增 Cache/Models 输出子目录

### Fixed

- 导演台基础几何体重开后全部变成占位方块：落盘白名单补齐全部 primitive
- 导演台创建物体后视图跳动；多选删除只删掉一个

### Changed

- 错误消息全面中文化：新增统一错误目录（`src/shared/errors`）与主进程 `messages.ts`，主进程异常改为结构化 AppError 返回，renderer 按错误码提取用户可读中文
- i18n 优化：硬编码中文迁移到语言包，新增 CI 检查（`check-hardcoded-cjk`），zh/en 语言包自动校验条目对等
- 用户手册与官网文档全面修订（设置路径、快捷键、节点清单、教程页导航一致性）

## [4.1.0] — 2026-08-27

### Added

- 3D 模型生成：新增 Meshy、Tripo、Rodin（Hyper3D）、Luma AI 四家提供商（文生 3D / 图生 3D，异步提交 → 轮询 → 下载）
- 节点图新增「3D 模型生成」节点：文本 / 上游参考图 → 3D 模型资产（`model` 资产），结果可按引用接入下游
- 导演台节点新增 3D 模型输入端口：连入模型生成结果后，dive 自动实例化到舞台场景
- 3D 模型生成支持图节点回写绑定（宿主资产 id + 节点 id）：重启后可持久化、续拉与取消
- ComfyUI 视频生成：r2v 多模态参考输入、视频 / 音频参考注入、首尾帧（`first_frame` / `last_frame`）注入、视频时长上限 15s、模型列表纯动态拉取（移除写死的模板目录）
- 节点图新增「漫画页」节点：网格分镜格 + 台词气泡编辑器；从资产库拖图入格 / 本地导入 / 上游图片一键填入，逐格清除图片路径；分格大小用右缘 / 下缘 / 右下角手柄按单格跨数调整（连续跟手预览、松手吸附网格）；气泡可拖动移动、角部手柄等比缩放（0.5~4 倍）；页面级与分镜格背景颜色选择（点击空白处显示全局属性）；导出 PNG 默认透明底，Cook 执行按阅读顺序回填上游图片并合成 PNG 进图库
- 节点图新增「广告变体矩阵」：产品描述与画幅比例设置，双击进入变体维度配置与对比预览
- Agent 流水线新增质检 / 返工节点
- 导演台：AI 白模几何体与透视落地、场景块遮罩与全景图视图、新增全景图输入并 dive 时自动设为背景
- 图层分离窗口支持滚轮缩放与空格平移

### Changed

- 视频生成按模型上限隐藏限额为 0 的媒体入端口；首帧 / 首尾帧模式下参考图口与帧口互斥
- 异步视频 / 3D 模型生成任务去超时，改为依赖轮询完成与取消

## [4.0.3] — 2026-08-21

### Added

- 图层分离导出 PSD 时保留嵌套分组（名称、折叠、可见性）

### Fixed

- 图层分离等 dive 编辑器打开时，工具栏撤销/重做代理到草稿历史，不再误回退整张图
- 面包屑回退时提交裁剪 / 网格拆分 / 图层分离的实时预览，撤销命令不再丢失
- 图层分离导出 PSD 的图层顺序由顶→底改为底→顶，符合 PSD 规范

## [4.0.2] — 2026-08-21

### Added

- 图层分离导出：支持导出为 PSD（保留层级、位置、尺寸、透明通道与名称）；分组 PNG 导出支持按分组建子目录

### Changed

- 图层拆分对话框导出工具栏调整按钮顺序与样式

## [4.0.1] — 2026-08-21

### Added

- MagicRouter 提供商（OpenAI 兼容聚合网关）：文本 / 图片 / 视频，图片按 DashScope 风格尺寸映射，视频异步提交 / 轮询
- 图层分离：Seedream 5.0 Pro `layer_decomposition` 拆成底图 + 最多 16 张透明 PNG，可在 dive 编辑器调层级后本地重组

### Changed

- ComfyUI 教程补充 MiniMax H3 视频说明，并新增 ComfyUI 接入教程脚本

## [4.0.0] — 2026-08-20

4.0 正式版：内部扩展改为 Cordis 插件运行时，并补齐 ComfyUI 视频 / 声音生成与 MiniMax H3 支持。

### Added

- ComfyUI API 2 视频 / 声音生成：从 userdata 拉取并读取 API 格式 workflow，画布 UI 图（含子图）自动转 API，首帧 / 参考图 multipart 上传
- MiniMax H3 视频：宽高自动对齐到 32 并压到原生画布（768 短边 / 768×1344 面积上限），时长按 24fps + 17k+5 网格注入

### Changed

- 编辑器、模型提供商与对象存储改为 Cordis 插件注册；节点连线端口类型严格匹配；内部上传接口统一为对象存储服务（详见 4.0.0-alpha.0）

## [4.0.0-alpha.1] — 2026-08-18

### Fixed

- 场选取节点输出单条文本，测试改为接到文本消费口，不再误连「选取文本」

## [4.0.0-alpha.0] — 2026-08-18

4.0 首个 Alpha 预发布：内部扩展改为 Cordis 插件运行时。

### Changed

- 节点连线要求两端端口类型完全相同：图 / 视频 / 声音 / 文本的单数口不能接入复数口；选取节点只收 `out-all` 等列表口
- 编辑器、模型提供商与对象存储改为 Cordis 插件注册；图执行器按域拆分，Skill / 执行器支持覆盖栈回滚
- 内部上传接口统一为对象存储服务（不再用 TOS 作为内部通称）
- 官网手册、README 与仓库文档同步连线规则与扩展说明

## [3.0.9] — 2026-08-17

### Added

- 成片时间线支持画中画叠加编辑（位置 / 尺寸 / 不透明度 / 音量）与预览框比例
- 视频轨转场效果与重叠时长手柄；导出成片跟进转场与画中画

### Changed

- 时间线播放、入点出点与播放头拖拽命中区域更易操作

### Fixed

- 成片时间线预览叠层与拖拽幽灵改用主题变量，浅色主题不再出现白叠色无对比

## [3.0.7] — 2026-08-14

### Fixed

- 修复 Windows 自动更新 404：NSIS 安装包改为 `AIArtEngine-Setup-x.y.z.exe`（无空格），与 GitHub Release / electron-updater 文件名一致

### Added

- GraphSkill：短剧流水线提示词以 `params.skillId` 快照绑定，运行轨迹记录 skill 与阶段
- 9 宫格直出视频模式与动态提示词；末端关键帧之后的节拍覆盖到剧本结束
- 分镜窗动态提示词可双击打开词本编辑

## [3.0.6] — 2026-08-11

### Added

- 新增 2D 帧动画（`anim.2d`）与生成帧动画序列图（`frame.animGen`）节点：右键「动效」分组与专属图标（序列图网格 / 播放按钮）
- 生成帧动画序列图节点：双击打开指令面板（角色 / 特效 / 武功预设，默认指令与系统提示词），行列参数拼入提示词，模型列表使用图片模型，输出预览支持删除与选择输出图
- 2D 帧动画节点改为普通播放节点（移除 dive 内图，in 端口输入序列图），Inspector 提供行列参数，节点卡片自动播放帧预览，cook 时清除上一次输出不累积
- 多图卡片折叠预览改为扑克手牌扇形叠加，右下角展开按钮与缩放把手悬停 / 选中时显示，节点边框提亮
- 新增帧动画序列图与特效预设的剪映推广脚本（`website/tutorial-script/frame-anim-fx-promo-script.md`）

### Fixed

- 修复序列图切格黑边；帧动画输出预览删除 / 选中与 2D 帧动画双击播放

## [3.0.5] — 2026-08-10

### Added

- 图片/视频生成支持随机种子（seed）：图片生成适配火山方舟 Seedream / OpenRouter 透传 seed，视频生成链路（视频生成、对口型、片段重拍）接通节点参数；执行日志记录实际使用的 seed，未设置时显式输出 `null`，便于同参数复现
- 全局参数面板新增「全局随机种子」：生成节点默认跟随全局，节点可关闭跟随并单独设置，与全局风格参考图同一套交互
- 右键菜单新增「提示词」分组（提示词优化 / 图片反推提示词），并区分「图片精修 / 图片编辑」等分组图标

### Changed

- CI：`actions/upload-artifact` 升级 v6（Node 24），消除 GitHub Actions 的 Node 20 弃用警告

### Fixed

- 修复记事本等浮动窗口脱离主窗口后复制功能不可用：剪贴板写入改走主进程（Electron clipboard），不再依赖渲染窗口焦点，并保留 `navigator.clipboard` / `execCommand` 回退

## [3.0.4] — 2026-08-10

### Added

- 游戏 UI 工作流：一键工作流新增「游戏UI界面」预设（策划案生成 → UI界面拆分 → UI界面生成），UI界面生成支持双击 dive 进内图逐屏出图，外层 Cook 汇集全部输出边界；拆分为 UI界面拆分 / UI界面生成两个节点，UI界面拆分输出各界面提示词数组
- 风格库新增「UI 风格」分类：内置 25 张游戏界面风格图，可设为全局风格参考统一控件、配色与质感；风格图预览改为完整显示（竖版 UI 图不再被裁切）
- 图片生成参考图 `@n` 指代改写共享化（Google / OpenRouter / 火山方舟统一转换）；风格引用新增 UI 语义（迁移界面视觉语言，不照抄参考图具体内容）
- 执行日志记录图片生成参考图清单：来源（风格库 / 端口参考图）与相对路径
- 游戏 UI 工作流剪映教程脚本（`website/tutorial-script/gameui-tutorial-script.md`）
- 节点图支持多选批量连线（输入/输出口多条预览线，合并为一次撤销）
- 导演台（3D 工作台）：名称标签改为可见网格顶部中心锚点（排除隐藏/辅助几何）；最小推近距离 0.05 → 0.005，无全景背景时拉远上限放宽至全景半径 ×6；删除导演台节点 / 模型 / 相机时清理孤儿舞台与动画数据（stagesByNodeId 自动剪枝、轨道与机位组同步清理）；机位组支持整组删除（连同预设相机，可撤销）；层级列表支持多选拖拽改父级（整组移动并保留世界变换）
- 新增 3D 工作台剪映教程脚本（`website/tutorial-script/director-stage-tutorial-script.md`，约 2 分钟）
- 新增 OpenAI 官方模型提供商：文本（GPT 系列，`/chat/completions`）+ 图片（gpt-image-1 / gpt-image-2，`/images/generations` 与 `/images/edits`）
- 新增 DeepSeek 模型提供商：文本（deepseek-chat / deepseek-reasoner，OpenAI 兼容）
- 新增智谱（Zhipu）模型提供商：GLM 文本（`/chat/completions`）+ CogView 文生图（`/images/generations`）
- 新增本地 OpenAI 兼容提供商 vLLM / Ollama / LM Studio：默认 Base URL 分别为 localhost:8000/v1、localhost:11434/v1、localhost:1234/v1；无需 API Key，模型目录由 `/models` 全量拉取
- vLLM-Omni 视频生成接入：异步任务走 `/v1/videos`（multipart/form-data），完成后自动下载登记；支持 Wan T2V / I2V 等扩散模型，首帧图生视频（input_reference / image_reference）与参考视频 / 音频（video_reference / audio_reference）；Ollama / LM Studio 保持仅文本
- 新增 Kimi（月之暗面 / Moonshot AI）模型提供商：文本（kimi-k2 系列 / moonshot-v1 系列，OpenAI 兼容），默认 Base URL 为 api.moonshot.cn/v1
- 新增 xAI（Grok）模型提供商：文本（grok-* 对话，OpenAI 兼容）+ Grok Imagine 文生图（`/images/generations`，aspect_ratio / response_format）+ Grok Imagine Video 异步视频（`/videos/generations` 提交、轮询 `GET /videos/{request_id}`，支持 480p / 720p、5–15 秒与首帧图生视频）
- 新增 Google（Gemini）模型提供商：文本（gemini-* 对话）+ Nano Banana 系列文生图 / 图生图（`/images/generations`，JSON body，支持 aspect_ratio / resolution / n / response_format 与 image 参考图字段）+ Veo 3.1 异步视频（`/videos` 提交、轮询 `GET /videos/{id}`，支持 720p–4K、4–8 秒与首帧图生视频），均走官方 OpenAI 兼容层（默认 Base URL 为 generativelanguage.googleapis.com/v1beta/openai）

### Changed

- UI 界面拆分提示词体系：禁止输出视觉风格 / 材质 / 光影 / 配色描述（策划案中的风格词一律剔除）；游戏 UI 生成专用系统提示词要求严格对齐风格参考图的 UI 元素、界面风格、控件、配色等细节
- 风格库条目提示词按最新库内容强制刷新，避免项目残留旧通用提示词

### Fixed

- 修复 ui.gen 内图边界节点重复、提示词输入未连接图片生成节点的问题；dive 后直接按输入端口数组展开，无需先 Cook
- 修复 UI 风格库中文乱码（`library.json` 条目）
- 修复 ui.split dive 面包屑显示英文（改为本地化标题）

## [3.0.2] — 2026-08-07

### Added

- 成片时间线节点新增方形视频输入口（`in-videos`），执行时合并单条与视频组输入
- 宿主输出汇集：执行当前直接按内图边界出口收集产物（无需进内图 Cook），并物化到宿主节点参数，视频组 / 文本组外层预览统一走图库
- 画布缩放范围调整为 1%–1000%

### Changed

- 节点输入输出端口外移到边框外与边框外切，连线锚点保持边框位置，避免显示断开

## [3.0.1] — 2026-08-07

### Added

- 新增「UI 界面拆分」节点：读取策划案，把每个独立界面拆成详细生图提示词，主出口输出 texts 数组

### Fixed

- 修复同一毫秒内连续生成导致文本图库出现重复 id、「最新选中」误指旧条目的问题（图片 / 视频 / 声音图库同类冲突一并处理）
- 宿主节点「执行当前」直接按内图边界出口收集产物：内层生成视频 / 文本后无需再 Cook 一次边界输出，也不会复用过期的抬升缓存

## [3.0.0] — 2026-08-07

3.0 首个正式版本：短剧分镜 Agent 流水线一键成片。

### Added

- 一键工作流新增「短剧分镜（Agent 流水线）」短视频模板：自动生成 剧本 → 节拍拆解表 → 9宫格分镜表 → 9宫格拼图 → 宫格提取 / 高清放大 → 4宫格动态分镜表 → 4宫格拼图 → 动态提示词表 → 36 条动态视频 的完整链路，以及 review1~4 导演审核
- 剧集流水线（Agent 流程窗口）：独立窗口集中完成 节拍拆解、9宫格、4宫格、拼图、导演审核与视频生成
- 9宫格一键生成全部 9 格；视频产物在流程窗口内直接播放预览；三栏布局可拖动调整宽度；拼图按钮改为图标并置于导演审核之后
- 阶段重新生成后级联失效下游产物：旧图 / 旧视频不再被复用，再次生成会从最新文本一致补跑，避免“新文本配旧图”
- 导演审核：阶段重新生成成功写回后才开放审核；质检提示词默认偏 PASS，仅阻断性问题才 FAIL，FAIL 原因自动回写并附加到对应阶段重跑
- 宫格选择 / 动态格选择节点新增 Inspector（宫格 1~9、组×格 参数编辑）
- 指令编辑器：引入节点缩略图悬停预览（图片限尺寸；文本显示正文前段并支持读取旁挂 txt / md 文件）
- 官网新增《短视频制作教程》页，使用手册补充剧集流水线章节

### Fixed

- 分镜流水线窗口 9宫格格子角标误显示「未生成」（改为按本格图片是否生成显示）
- 指令窗口文本节点预览读不到旁挂文件正文
- 生成9宫格拼图只出当前格（改为一次生成全部 9 格）

## [2.0.2] — 2026-08-04

### Added

- 顶栏「AI Art Engine」品牌按钮改为工程打开菜单：新建 / 打开 / 最近工程 / 关闭工程，首页与顶栏共用同一套工程生命周期逻辑
- 节点按预览媒体比例自动适配尺寸（横图锚默认宽、竖图锚默认高），手动拖拽缩放后保持用户尺寸
- macOS 安装包同时产出 x64（Intel）与 arm64（Apple Silicon），官网与 README 更新按架构下载指引

### Changed

- 叙事单元更名为「场（beat）」，并修复宿主输出回传与选择场预览
- 节点卡片顶栏 / 类型图标 / 播放控件默认隐藏，悬停或画布有选中节点时显示，并弱化边框阴影
- 官网与 README 定位改为专业 AI 创作工具

### Fixed

- 宿主输出回传与选择场预览问题

## [2.0.1] — 2026-08-03

### Added

- 一键工作流：预设 / AI 规划预览后创建可复用宿主资产；多汇点各建边界输出；创建时选目录并按内图推断宿主 I/O
- 宿主多汇点边界输出；任务队列跨并行任务复用已完成共同上游
- 节点图画布：连线样式、小地图、更大缩放范围；侧栏 Rider 式收起与叠放；拖线改接
- 宿主节点圆形菜单「Cook 子图」；单独执行默认复用缓存；世界元素 / 分镜图 / 分镜视频生成同样支持 Cook 批跑
- 节点复制粘贴（Ctrl/Cmd+C/V 与右键）；普通引用资产可多次拖入同一资产

### Changed

- 官网使用手册补全一键工作流、宿主 Dive、任务复用与侧栏交互；首页工作流步骤增加「一键工作流」
- 节点 / Inspector 预览改为完整显示（object-fit: contain）
- 打光效果 / 多角度编辑器左侧预览改为顶部对齐
- MiniMax 提供商更名；Windows 风格视频图标；节点媒体控件优化

### Fixed

- Cook 子图强制重跑内图，避免空 done / 占位符导致出口为空
- 画布改节点名不再改资产原名
- TOS endpoint 去掉协议，避免预签名主机名异常
- 侧栏布局保存恢复与删除确认弹窗样式

## [2.0.0-alpha.0] — 2026-07-29

2.0 首个 Alpha 预发布。

### Added

- 成片时间线：素材分组、拖入导入、视频首帧 / 声音图标；预览播选中片段、时间线播整轨；轨道片段可自由拖动
- 导演台：站位与动作双分类（截图 / 录制视频）；动画录制红色圆点图标，自动写入 `Cache/Videos`
- 导演台编辑节点：方形输出口 `out-shots`（站位 images）与 `out-actions`（动作 videos）；Inspector 可预览
- 导演台左侧场景列表可拖拽调整宽度
- 目录端口专用类型 `world` / `narrative` / `shots`（显示为世界元素 / 叙事单元 / 分镜）：结构化 JSON 不再占用 `text`，避免误连
- 生成类节点锁定：开启后跳过模型调用，直接复用图库/上次输出（节点卡锁图标与 Inspector）
- 模型提供商：可灵（Kling）、MiniMax、通义千问（DashScope）、魔塔（ModelScope）
- 对象存储：阿里云 OSS、腾讯云 COS（与火山 TOS 并列；同时仅可启用一个；设置页支持折叠）
- 设置页与手册展示各模型 / 对象存储密钥申请链接；方舟声音页签补充豆包语音控制台说明
- 图片精修对齐编辑管线，Inspector 提示词实时同步

### Changed

- 可灵鉴权改为官方文档的 API Key（`Authorization: Bearer`），移除 Access Key / Secret Key JWT 签发
- 通义千问静态模型目录按百炼文档对齐（可灵 V3 / HappyHorse t2v·i2v·r2v·edit + 万相图 ≤2.5 / 视频 2.2–2.7）
- README / 官网 / 手册补全 MiniMax 等模型提供商说明
- 图库类生成节点双输出口：`out` 为当前选中单条（默认连线；每次成功执行强制选中最新），`out-all` 为全部历史；Inspector 可单击切换当前输出
- 预览走弹窗，图片编辑工具仅 Dive

### Fixed

- 魔塔文生图改为异步提交（`X-ModelScope-Async-Mode`）并轮询 `/tasks/{id}`
- 宿主删端口同步清内图 boundary；剧集宿主边界输入默认接线等稳定性问题

## [1.0.1] — 2026-07-24

### Added

- 官网全组件使用手册与首页入口；GitHub Pages + 阿里云 OSS 双渠道
- 镜头调度预设与电影化分镜能力；分镜表格编辑体验优化
- Gitee 源码镜像链接

### Fixed

- 亮色主题：剧本预览、分镜列表缩略图、分镜表格拉伸柄样式
- 多角度 / 打光编辑窗口打开时左侧预览不显示
- 打光透视球随鼠标旋转，网格正实背虚
- 人像质感选项选中反馈不明显
- 官网移动端菜单显示不全

## [1.0.0] — 2026-07-24

首个正式版本。

### Added

- 本地优先工作台：资产库、分镜、节点图、导演台
- 模型对接：OpenRouter、火山方舟（文本 / 图片 / 视频 / 声音）
- 资产包 `.aipackage` 导入导出与 GUID 引用
- 叙事单元 / 分镜拆解 / 世界元素等图节点流水线
- 应用内自动更新（`electron-updater` + GitHub Releases）
- 多平台安装包（Windows / macOS / Linux）

### Changed

- 产品名统一为 **AIArtEngine**
- 正式发版默认关闭内置图插件 Demo；Seedance 默认不再启用 Mock

## [0.1.0] — 预发布

- 本地 AI 短视频创作工作台雏形（资产 / 分镜 / 节点图）
- OpenRouter、火山方舟模型对接
- 多平台安装包试构建
