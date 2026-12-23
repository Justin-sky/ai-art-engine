# 连接外部 Agent

在实际执行任务的电脑或 Linux 工作节点上安装客户端，使用运行 AI Art Engine 的同一系统账户完成登录。应用只查找下表中的程序，不会自动下载软件包、代为登录或从项目中读取登录凭据。

| 客户端      | 优先使用           | 安装与登录                                                                                                                                                               | 没有适配器时                                                                                                     |
| ----------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Codex       | `codex-acp`        | [安装 ACP 适配器](https://github.com/agentclientprotocol/codex-acp)可运行 `npm install -g @agentclientprotocol/codex-acp`。先用 Codex 完成登录。                         | [Codex CLI](https://developers.openai.com/codex/noninteractive/) 的 `codex exec --json`                          |
| Claude Code | `claude-agent-acp` | [安装 ACP 适配器](https://github.com/agentclientprotocol/claude-agent-acp)可运行 `npm install -g @agentclientprotocol/claude-agent-acp`。先用 `claude auth login` 登录。 | [Claude Code CLI](https://code.claude.com/docs/en/cli-reference) 的 `claude --print --output-format stream-json` |
| Antigravity | `agy acp`          | 按 [Google 的安装与登录指南](https://antigravity.google/docs/cli/acp/) 安装 CLI，首次运行 `agy` 登录。                                                                   | 需要支持 ACP 的版本                                                                                              |
| OpenCode    | `opencode acp`     | 按 [OpenCode 的 ACP 指南](https://opencode.ai/docs/acp/) 配置服务商和登录凭据。                                                                                          | 需要支持 ACP 的版本                                                                                              |

安装后重启应用或工作节点，再刷新可用 Agent 列表。确保程序所在目录在该进程的 `PATH` 中。Windows 下支持直接安装的 `.exe` 和已知 npm 包的标准入口。仅提供自定义批处理、PowerShell 脚本或终端别名的安装方式无法启动。

## 首次使用

1. 可用状态表示已发现本机程序。检查只探测版本，无法证明账号有余额、模型可用或指定版本支持所需选项。
2. 模型留空时由客户端选择默认模型。手动指定时使用客户端提供的完整模型 ID。ACP 使用[会话选项](https://agentclientprotocol.com/protocol/v1/session-config-options)或兼容的模型切换接口。若切换失败，本次任务停止。
3. 只在信任客户端、安装来源和服务商时委派任务。客户端会收到任务内容及完成任务所需的文件片段，服务商可能按账户计费。远端任务使用工作节点的安装与登录状态。

## 用 Claude Code 绘图

在 AI 对话中选择「本机 → 单 Agent → Claude Code」，输入「帮我画一只趴在窗台上的橘猫」或「生成一张图，雨夜的街道」。输入框出现 SVG 绘图提示后发送。无需打开工程，完成后可点击图片卡片在右侧预览。

Claude Code 使用所选模型根据本次文字描述绘制静态 SVG，应用在本机导出 PNG，保存在应用数据目录的 `dsh-harness/claude-drawings/` 下。绘图不会读取工程内容、修改项目文件或调用 Pi。模型留空时仍使用客户端默认模型，费用按客户端账户计算。

这种方式适合图标、矢量插画和海报，无法提供照片级文生图。绘图请求仅支持文字，不调用外部生图插件。请在每次请求中写清画面要求。

## 工作目录、权限与取消

每次委派在独立的空临时目录中运行。宿主负责读取工程、验证候选变更及请求写入批准。外部程序通过标准输入接收任务。应用不会把提示词拼接为 shell 命令，也不会把第三方客户端的推理片段、标准错误或原始工具参数作为回答显示。

使用 [ACP v1](https://agentclientprotocol.com/protocol/v1/initialization) 时，每次请求创建新会话，不开放宿主文件或终端接口。若客户端提供只读或计划模式，优先使用这些模式。委派任务拒绝客户端发出的[工具授权请求](https://agentclientprotocol.com/protocol/tool-calls)。[取消任务](https://agentclientprotocol.com/protocol/v1/prompt-turn)会通知当前会话、撤销等待中的授权并关闭子进程。已经产生的服务商费用仍可能计入账单。

独立工作目录不能替代操作系统沙箱。某些客户端会沿用本机配置或执行已获授权的操作，这些操作可能不会触发 ACP 询问。敏感项目应使用单独的低权限系统账户或隔离的工作节点，并检查客户端已有的自动批准规则、插件和服务连接。详见 [Antigravity 权限说明](https://antigravity.google/docs/ide/extensions/acp/)和 [OpenCode 权限说明](https://opencode.ai/docs/permissions/)。

仅当没有找到对应适配器时才使用原生 CLI。Codex 以只读沙箱运行，跳过用户配置，关闭 shell 工具。Claude 使用安全模式，禁用内置工具，并限制 MCP 配置。两者都要求支持这些选项的较新版本。若原先依赖自定义配置选择服务商，请在发送私有内容前核对实际账户与服务端点。适配器失败后不会自动改用另一客户端重发任务。

## 工程目录与客户端启动目录

本机外部 Agent 和协作任务使用发起会话绑定的工程。切到其他会话，也不会改变已发出任务的目标目录。单 Agent 和普通多 Agent 模式下，单独发送 `pwd` 或「当前工作目录是哪个」，应用会直接显示校验后的工程绝对路径。也可以把鼠标移到对话顶栏的工程名上查看完整路径。

外部客户端每次在独立的空目录（如 `Temp\aiart-agent-*`）启动。文件搜索、读取和批准后的写入都由应用在工程内执行。模型收到工程文件夹名与根目录引用，应用在显示答案时将引用替换为真实路径。远程任务在服务器所选工程的容器目录 `/workspace` 内操作。

## 排查问题

- 找不到程序时，在同一账户的终端运行对应的 `--help`。Antigravity 和 OpenCode 可分别检查 `agy acp --help` 和 `opencode acp --help`。
- 握手失败时检查客户端的 ACP v1 支持、登录和模型 ID。直接启动 ACP 服务后等待标准输入属于正常现象。
- 只有部分客户端会返回精确的输入和输出 Token 数或美元费用。上下文占用量不能当作本次 Token 消耗。客户端也可能不支持单次生成上限，最终用量以服务商账单为准。
