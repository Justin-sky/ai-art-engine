# 自托管 Agent 服务器

要为各账号配置任务通知和手机控制台链接，请参阅 [Bot 接入指南](./BOTS.md#自托管-agent-server)。私聊控制的目标是本机桌面应用。

适合有独立服务器的小团队。每人用个人令牌登录，通过桌面浏览器或手机浏览器提交任务、查看事件和结果、审阅差异、批准写回或取消。关闭页面不会取消任务。任务在服务器的工程副本内执行，不会自动上传本机工程，也不会自动把改动同步回桌面。

## 1. 构建服务和执行镜像

使用 Linux 专用主机、Node.js 22 或更高版本、npm 和本机 Docker Engine。以下命令在仓库根目录执行。请用同一个专用非 root 服务账号运行开通脚本和服务器。这个账号需要访问 Docker，属于受信任的管理员权限范围。不要给普通用户开放 Docker 套接字。

```sh
npm ci
node scripts/build-agent-worker.mjs
docker build -t ai-art-agent:local packages/agent-server
docker network create --opt com.docker.network.bridge.enable_icc=false agent-egress
```

控制服务仅依赖 Node 内置模块。构建脚本生成 `packages/agent-server/dist/worker.cjs`，执行镜像默认安装 Codex、Claude Code 和相应 ACP 适配器。生产使用前请审核并固定基础镜像与 CLI 版本。需要 OpenCode 或 Antigravity 时，在受信任的派生镜像里安装 `opencode` 或 `agy`，验证 `opencode acp` 或 `agy acp`，再更新下文的 `image` 和 `agents`。目录反映管理员声明的能力，实际可用性还取决于镜像内的程序和各用户的登录状态。

部署前配置宿主防火墙或出口代理，仅允许必要的供应商流量，阻止容器访问宿主管理接口、云元数据、内部服务和其他容器。建桥和关闭桥内互通本身不能实现完整出口白名单。给 Docker CLI 使用不含共享代理口令的专用配置。对互不信任的外部租户，建议分开主机或虚拟机。

## 2. 分配账号、工程和凭据

配置位置必须在仓库、Web 目录和工作目录以外。示例里两个用户可以有同名的工程，磁盘路径和内容完全独立。

```sh
umask 077
DATA="$HOME/ai-art-agent-private"
CFG="$DATA/server.json"
node packages/agent-server/provision.mjs "$CFG" create alice Game.Core
node packages/agent-server/provision.mjs "$CFG" create bob Game.Core
node packages/agent-server/provision.mjs "$CFG" grant alice Tools
```

`create` 输出一次 256 位随机个人令牌。将它单独交给对应用户，勿写入仓库、URL、聊天内容、截图或公共日志。服务器只保存令牌摘要。运行 `node packages/agent-server/provision.mjs "$CFG" rotate alice` 轮换令牌。修改配置或授权后重启服务生效。要撤销权限，先停止该账号的任务，再移除相应授权或账号并重启。用户 ID 与磁盘历史绑定，不能回收后分配给其他人。

开通后由管理员把可信工程检出或复制到对应空目录，移除不需要的密钥和带口令的 Git 远程地址。不要用软链接代替目录。

```text
ai-art-agent-private/
  server.json                   仅控制服务读取，权限 0600
  history/alice.json            本人的任务、事件和用量
  data/alice/home/              个人 CLI 凭据与按项目隔离的 RSI 记录
  data/alice/projects/Game.Core/
  data/alice/projects/Tools/
  data/bob/home/
  data/bob/projects/Game.Core/
```

在可信的本地终端协助每个用户单独完成供应商登录。登录容器只挂载这个人的 HOME。本人令牌、供应商登录和工程 Git 身份是三套独立凭据。下列命令以 Alice 为例，实际按组织批准的供应商认证方式配置。

```sh
PERSONAL="$DATA/data/alice/home"
docker run --rm -it --network agent-egress --user "$(id -u):$(id -g)" \
  -e HOME=/home/agent --mount "type=bind,src=$PERSONAL,dst=/home/agent" \
  ai-art-agent:local codex login --device-auth
docker run --rm -it --network agent-egress --user "$(id -u):$(id -g)" \
  -e HOME=/home/agent --mount "type=bind,src=$PERSONAL,dst=/home/agent" \
  ai-art-agent:local claude auth login
```

按 [Codex 认证说明](https://developers.openai.com/codex/auth/) 和 [Claude Code 认证说明](https://code.claude.com/docs/en/authentication) 确认设备登录、组织策略及自动化使用资格。部分登录方式需要在供应商控制台启用。使用 API 计费时按供应商指导把个人凭据配置到本人 HOME。禁止将任何用户的凭据烘入镜像或写进服务器公共环境变量。账号内的项目共享该账号的 CLI 登录，RSI 经验和检查点另按工程 ID 的摘要分目录保存。

## 3. 配置和连接

保留开通脚本生成的 `users` 和令牌摘要，按需修改 `server.json`。下面是**部分字段示例**，价格仅用于演示。未设置 `prices` 时不会凭空推算美元。默认只允许查看和分析。允许某个账号提出变更时，将该用户条目的 `allowEdits` 设为 `true`。可用 `agents` 字符串数组进一步限制这个人的 CLI，也可用 `limits` 覆盖全局限额。

```json
{
  "port": 8787,
  "origin": "https://agents.example.org",
  "image": "ai-art-agent:local",
  "network": "agent-egress",
  "concurrency": 2,
  "agents": [
    { "id": "codex", "available": true, "transport": "acp" },
    { "id": "claude", "available": true, "transport": "acp" }
  ],
  "prices": {
    "codex": { "inputUsdPerMillion": 2, "outputUsdPerMillion": 8 },
    "claude": { "inputUsdPerMillion": 3, "outputUsdPerMillion": 15 }
  },
  "limits": {
    "maxQueued": 3,
    "seconds": 1800,
    "maxTokens": 500000,
    "maxUsd": 10,
    "dailyJobs": 40,
    "dailyTokens": 2000000,
    "dailyUsd": 30
  }
}
```

```sh
node packages/agent-server/server.mjs "$CFG"
```

服务只监听 `127.0.0.1`，本机打开 `http://127.0.0.1:8787`。同一数据目录只运行一个服务实例。部署为常驻服务时设定独立工作目录和用户，并妥善备份私有目录。服务会在运行时读取账号历史，配置文件仅在启动时读入。

移动访问请使用受控网络和同机 HTTPS 反向代理。配置 `origin` 为完整 HTTPS 来源，不带末尾斜杠。代理应保留原始 Host 和 Authorization，关闭请求体及认证头日志，启用限流。下面是自有域名的 Caddy 示例。

```caddy
agents.example.org {
    reverse_proxy 127.0.0.1:8787
}
```

手机用浏览器打开该域名，在登录框输入个人令牌。令牌只保存在页面内存，刷新后需重新登录。桌面浏览器使用同一个服务根地址和个人令牌。本机聊天工作流使用本机工程。选择已授权的工程与成员，首个成员负责提案。允许编辑时，请仔细核对完整差异。只有当前任务所有者能批准本次请求，过期、重复、跨用户的答复会被拒绝。

## 4. 额度、隔离与生命周期

- 全局同时运行两个容器，每个账号同时最多一个，默认每人可排队三个。`concurrency` 和 `maxQueued` 必须为正数。任务秒数、Token、金额和每日额度均默认 `-1`，表示不限。管理员可按上例设置有限值。每日计数以 UTC 日期切换，继续一次暂停任务也消耗一次任务名额。
- 手机选择多 Agent RSI 后可展开高级设置。轮数、停滞轮数、分钟、Token 和美元的初始值均为 `-1`。美元上限为正时需填每百万输入与输出 Token 的单价。用户设置只作用于本任务。预算暂停后可以增加累计总额或改为 `-1`，继续沿用原项目、成员和审批规则。
- 管理员配置的费用根据对应 CLI 的输入和输出单价独立估算。供应商未返回用量时，执行器按文本估算 Token。费用限额要求所有获准 CLI 均配置单价。用量上报有延迟，模型可能已完成超出限额的一次调用。管理员硬性限额触发时服务会停止任务，实际账单以供应商为准。要严格控制支出，请同时配置供应商侧限额。
- 每次执行使用独立、非 root 的临时容器，只挂载该用户的 HOME 和选中的一个工程。默认只读挂载工程，只有管理员和用户同时允许编辑才以读写方式挂载。写回审批由镜像内可信执行器实施。镜像、适配器及宿主机管理员均在信任范围内。根文件系统只读，默认 2 CPU、2 GiB 内存、256 个进程，去除 Linux capabilities，无 Docker 套接字。详见 [Docker 运行参数](https://docs.docker.com/reference/cli/docker/container/run/) 和 [绑定挂载](https://docs.docker.com/engine/storage/bind-mounts/)。
- 关闭网页或桌面客户端不会终止已提交的任务。等待审批期间可从手机继续操作，等待时间计入限时。取消会通知执行器并强制回收未退出的容器。已确认并完成的修改不会自动撤销。
- 任务状态与最近事件写入账号历史。重新启动服务时会继续排队任务，保留预算暂停任务，对上次意外中断的运行中任务只清理残留容器并标记失败。重新提交前请检查实际工程。历史按账号保留近期任务，每任务最多保留最近 256 条事件，较大事件按字节提前截断历史。历史和 HOME 可能含项目私有内容，建议启用文件系统加密与受控的备份保留策略。

## 5. HTTP 接口

所有 `/api/*` 请求均需 `Authorization: Bearer <个人令牌>`。POST 使用 `Content-Type: application/json`，请求体最多 128 KiB。服务拒绝额外字段、宿主路径、任意可执行程序和命令参数。项目 ID 必须来自个人目录。初次查询用 `after=0`，后续用已处理的最大 `seq`，页面断线可从列表找回任务。

| 请求                          | 用途                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| GET `/api/catalog`            | 本人可访问的工程、Agent 和写入权限                                                   |
| POST `/api/jobs`              | 提交任务，返回 `{ "id": "…" }`                                                       |
| GET `/api/jobs`               | 个人任务历史、当日用量及限额                                                         |
| GET `/api/jobs/:id?after=0`   | 状态、增量事件、审批请求、结果和用量                                                 |
| POST `/api/jobs/:id/approval` | `{ "id": "审批请求 ID", "allow": false }`，仅明确批准时设为 true                     |
| POST `/api/jobs/:id/cancel`   | `{}`                                                                                 |
| POST `/api/jobs/:id/resume`   | `{ "resume": true, "budget": { "minutes": 60, "maxTokens": 200000, "maxUsd": -1 } }` |

```json
{
  "project": "Game.Core",
  "task": "检查版本说明是否列出了首次运行步骤",
  "agents": {
    "mode": "multi",
    "members": [{ "id": "codex" }, { "id": "claude" }],
    "allowEdits": false
  }
}
```

`single` 需要一个成员，`multi` 和 `multi-rsi` 需要两到四个不同成员。可选成员为 `codex`、`claude`、`opencode`、`antigravity`，受已安装程序和账号授权限制。`multi-rsi` 需要顶层 `rsi` 配置，写入权限取 `rsi.allowEdits`。字段定义见 [RsiConfig](../src/shared/rsi.ts)。

## 6. 不消耗模型额度的验证

```sh
node node_modules/vitest/vitest.mjs run tests/agentServer.test.ts
```

测试会启动本机临时 HTTP 监听，使用两个独立账号与模拟容器执行器验证授权、挂载、队列、审批、预算、取消和恢复。实际部署还需要验证 Docker 版本支持 `bind-recursive=disabled`、宿主目录权限、网络策略、供应商登录和镜像内 CLI。
