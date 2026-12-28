# 连接外部 Agent

在实际执行任务的电脑或 Linux 工作节点上安装客户端，使用运行 AI Art Engine 的同一系统账户完成登录。桌面端可以从「本机 Agent」拉起官方登录流程。应用不会自动下载软件包、代为确认授权或从项目中读取登录凭据。

| 客户端      | 优先使用           | 安装与登录                                                                                                                                                               | 没有适配器时                                                                                                     |
| ----------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Codex       | `codex-acp`        | [安装 ACP 适配器](https://github.com/agentclientprotocol/codex-acp)可运行 `npm install -g @agentclientprotocol/codex-acp`。先用 Codex 完成登录。                         | [Codex CLI](https://developers.openai.com/codex/noninteractive/) 的 `codex exec --json`                          |
| Claude Code | `claude-agent-acp` | [安装 ACP 适配器](https://github.com/agentclientprotocol/claude-agent-acp)可运行 `npm install -g @agentclientprotocol/claude-agent-acp`。先用 `claude auth login` 登录。 | [Claude Code CLI](https://code.claude.com/docs/en/cli-reference) 的 `claude --print --output-format stream-json` |
| Antigravity | `agy acp`          | 按 [Google 的安装与登录指南](https://antigravity.google/docs/cli/acp/) 安装 CLI，首次运行 `agy` 登录。                                                                   | 需要支持 ACP 的版本                                                                                              |
| OpenCode    | `opencode acp`     | 按 [OpenCode 的 ACP 指南](https://opencode.ai/docs/acp/) 配置服务商和登录凭据。                                                                                          | 需要支持 ACP 的版本                                                                                              |

安装后重启应用或工作节点，再打开工作流的节点详情。确保程序所在目录在该进程的 `PATH` 中。Windows 下支持直接安装的 `.exe` 和已知 npm 包的标准入口。仅提供自定义批处理、PowerShell 脚本或终端别名的安装方式无法启动。

## 本机 Agent

在聊天输入框旁打开「本机 Agent」。窗口窄时，点击仪表盘图标。打开面板会查询本机客户端，列表不代表当前账户已获准调用所有模型。点某一项可展开并选择模型，也可以单独重新检测。

- Codex、Claude Code、Antigravity 通过本机客户端查询账户额度。按实际返回的窗口显示剩余百分比或次数及重置倒计时。不同模型可能共享同一组额度。到期后重新查询，缺失数据不会显示为用尽。
- Gemini CLI 与 OpenCode 可查看本机安装及可用模型信息。Gemini CLI 的检测项只用于查看状态。通过 Pi 或 Antigravity 使用 Gemini 时，以所选服务商和账号的实际额度为准。
- 如果看到账号资格提示，请在官方客户端核对账号。模型列表、登录状态、账号资格和实际任务结果分别判断。检测不发送推理任务。

### 登录授权

1. 打开「本机 Agent → 客户端与额度」，在已安装的客户端旁点击「登录授权」。已登录时可用同一入口再次授权。若只安装了 ACP 适配器，请先安装对应的原生 CLI。
2. 在官方终端或它打开的浏览器中确认账号和授权范围。Codex、Claude Code、Antigravity 和 [OpenCode](https://opencode.ai/docs/cli/commands/) 分别运行 `codex login`、`claude auth login`、`agy login` 和 `opencode auth login`。[Gemini CLI](https://geminicli.com/docs/reference/commands/#auth) 打开后可输入 `/auth` 选择登录方式。请勿把密码、验证码或令牌发到聊天里。
3. 回到应用后，面板会重新检测对应客户端。终端仍在运行时也可以点「已完成，刷新」。以检测结果为准，部分 CLI 无法确认登录状态。若系统无法打开交互终端，可展开客户端查看手动登录命令。

授权由本机 CLI 管理，同一系统用户下的其他应用可能共用该登录状态。应用不会自动退出原账号，也不会将登录终端的输入输出写入聊天。远程工作节点仍需在各自的机器上授权。

### 把对话交给另一个 Agent

打开「交接任务」，也可以从已完成或失败的节点发起。选择接手方和模型，填写当前任务，核对并编辑交接资料。应用只预填近期公开对话、节点结论和交付路径。删除不希望提供给接手方的内容。生成草稿后，仍需在工作流面板启动。执行使用当前聊天的项目目录。

### 验收、退回与模板

节点支持只读检查或操作确认。Pi 默认继承会话设置，显式指定的权限也约束它的子任务。外部子任务只读，外部主 Agent 提出的文件修改需要用户确认。

勾选「完成后等待验收」后，节点完成时暂停。展开该节点查看子任务、操作结果和文件变化。验收通过后继续，末步验收不会重复执行。退回重做会把该节点及后续节点改回待执行，保留已经写入磁盘的文件。外部蜂群重试优先复用同一工程中已完成的子任务结果，变更任务、模型或执行 Agent 后重新分工。

Git 文件变化按节点执行前后对比，可能包含同时发生的人工编辑。大文件、二进制或敏感文件可能只有路径。非 Git 工程仍可查看已确认的外部写入记录。所有节点共用目录，不会自动创建分支或工作树。

在「工作流模板」中按名称保存、复用或删除本地模板。模板保留任务、模型、权限、并发和验收设置，不保存会话交接正文、历史执行结果或审批决定。

## 首次使用

1. 在 Craft 对话中[创建工作流](./PI_AGENT.md#44-在对话中创建-agent-工作流)，选择一个节点，在图下方选择执行 Agent。应用从客户端的 ACP 会话、Codex 本机模型缓存或 Claude Code 初始化响应读取可用模型。列表仅供选择，实际可用性和额度以客户端账户为准。
2. 模型留空时由客户端选择默认模型。手动指定时使用客户端提供的完整模型 ID。ACP 使用[会话选项](https://agentclientprotocol.com/protocol/v1/session-config-options)或兼容的模型切换接口。若切换失败，本次任务停止。
3. 只在信任客户端、安装来源和服务商时委派任务。客户端会收到任务内容及完成任务所需的文件片段，服务商可能按账户计费。远端任务使用工作节点的安装与登录状态。

## 画布与图片

需要操作画布、调用生图工具时，请在工作流中将该节点交给 Pi。外部 Agent 可负责整理提示词、编写工程代码或评审工程文本。

## 工作目录、权限与取消

每次委派在独立的空临时目录中运行。宿主负责读取工程、验证候选变更及请求写入批准。外部程序通过标准输入接收任务。应用不会把提示词拼接为 shell 命令，也不会把第三方客户端的推理片段、标准错误或原始工具参数作为回答显示。

使用 [ACP v1](https://agentclientprotocol.com/protocol/v1/initialization) 时，每次请求创建新会话，不开放宿主文件或终端接口。若客户端提供只读或计划模式，优先使用这些模式。委派任务拒绝客户端发出的[工具授权请求](https://agentclientprotocol.com/protocol/tool-calls)。[取消任务](https://agentclientprotocol.com/protocol/v1/prompt-turn)会通知当前会话、撤销等待中的授权并关闭子进程。已经产生的服务商费用仍可能计入账单。

独立工作目录不能替代操作系统沙箱。某些客户端会沿用本机配置或执行已获授权的操作，这些操作可能不会触发 ACP 询问。敏感项目应使用单独的低权限系统账户或隔离的工作节点，并检查客户端已有的自动批准规则、插件和服务连接。详见 [Antigravity 权限说明](https://antigravity.google/docs/ide/extensions/acp/)和 [OpenCode 权限说明](https://opencode.ai/docs/permissions/)。

仅当没有找到对应适配器时才使用原生 CLI。Codex 以只读沙箱运行，跳过用户配置，关闭 shell 工具。Claude 使用安全模式，禁用内置工具，并限制 MCP 配置。两者都要求支持这些选项的较新版本。若原先依赖自定义配置选择服务商，请在发送私有内容前核对实际账户与服务端点。适配器失败后不会自动改用另一客户端重发任务。

## 工程目录与客户端启动目录

本机外部 Agent 使用发起会话绑定的工程。切到其他会话不会改变已启动步骤的目标目录。把鼠标移到对话顶栏的工程名上可查看完整路径。

外部客户端每次在独立的空目录（如 `Temp\aiart-agent-*`）启动。文件搜索、读取和批准后的写入都由应用在工程内执行。模型收到工程文件夹名与根目录引用，应用在显示答案时将引用替换为真实路径。远程任务在服务器所选工程的容器目录 `/workspace` 内操作。

## 排查问题

- 找不到程序时，在同一账户的终端运行对应的 `--help`。Antigravity 和 OpenCode 可分别检查 `agy acp --help` 和 `opencode acp --help`。
- 握手失败时检查客户端的 ACP v1 支持、登录和模型 ID。直接启动 ACP 服务后等待标准输入属于正常现象。
- 只有部分客户端会返回精确的输入和输出 Token 数或美元费用。上下文占用量不能当作本次 Token 消耗。客户端也可能不支持单次生成上限，最终用量以服务商账单为准。
