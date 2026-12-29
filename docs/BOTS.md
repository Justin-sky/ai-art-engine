# Bot 接入

在桌面端打开 **设置 → Bot 接入**，或从 **Craft 对话侧栏 → 定时任务旁的 Bot → 配置 Bot** 进入。每个平台可配置一个 Bot，配置对本机所有工程生效。**远程会话**和**任务通知**有独立开关，新建时都关闭。

| 使用场景                 | 远程会话 | 任务通知 | 操作                                      |
| ------------------------ | -------- | -------- | ----------------------------------------- |
| 只在手机上接收提醒       | 关       | 开       | 选择事件并保存，在 Bot 列表点「发送测试」 |
| 只在私聊里操作桌面       | 开       | 关       | 完成消息接收配置，用绑定账号发送 `/list`  |
| 手机发任务并接收进度提醒 | 开       | 开       | 共用同一个 Bot，分别测试私聊指令和通知    |
| 暂时停用，保留设置       | 关       | 关       | 关闭两个开关后保存                        |

## 添加第一个 Bot

1. 在「添加 Bot」下选择平台。飞书、企业微信、QQ 和 Discord 默认使用长连接，Telegram 默认使用长轮询。这五个平台都能复用一套凭据给绑定账号发通知，无需额外配置 Webhook。保持桌面应用运行并联网即可。
2. 按[平台说明](#各平台的默认接入方式)填写机器人凭据。上面五个平台均支持[私聊绑定](#私聊绑定)，用户 ID 可以留空。只想收提醒时，打开「任务通知」即可。**接收通知不会授予远程操作权限。**
3. 在「通知事件」里至少选一项，可选「等待审批」「已暂停」「已完成」「失败」「已取消」。默认只发状态和标识。勾选「完成时附上结果摘要」后，完成通知会附带最多 240 字的文本，可能包含工程私密内容。
4. 私聊绑定成功会自动保存。手动填写 ID 时请点击「保存」。启用了任务通知的 Bot 会在列表显示「发送测试」。点击后会按**已保存的配置**发一条真实测试消息。可在对话侧栏的「Bot」查看投递记录。企业微信请等「已连接」后再测。

**只开任务通知时**，飞书、QQ、Telegram 和 Discord 直接调用平台发送接口，桌面端不会订阅入站消息、启动轮询或监听本机端口。这时列表没有长连接状态也属正常。企业微信智能机器人通过同一条长连接收发消息，因此只开通知也会连接，但不会执行收到的指令。平台仍可能因账号权限、消息额度或收件人设置拒绝投递。

需要群聊、频道或额外接收人时，展开[其他通知目标](#其他通知目标)。旧版通知渠道仍按原设置独立工作。自托管服务的通知由管理员[单独配置](#自托管-agent-server)。

## 私聊绑定

1. 在「设置 → Bot 接入」选择平台，使用默认的长连接或长轮询。填写下表的凭据，按需打开「远程会话」和「任务通知」。如果只想接收通知，可以保持「远程会话」关闭。
2. 点击「私聊绑定」，保持绑定页打开。等连接成功后点击「复制消息」，用本人账号将**整条消息**单独发给对应的机器人。不要引用、转发、发到群里或把绑定码交给别人。
3. 桌面显示绑定成功后，用户 ID 和两个开关会一起保存。开启远程会话后，等列表显示「已连接」再私聊发送 `/list`。

| 平台                            | 在桌面填写           | 从私聊自动获取 |
| ------------------------------- | -------------------- | -------------- |
| [飞书](#飞书)                   | App ID、App Secret   | `open_id`      |
| [企业微信智能机器人](#企业微信) | Bot ID、Secret       | UserID         |
| [QQ](#qq)                       | AppID、Client Secret | OpenID         |
| [Telegram](#telegram)           | Bot Token            | 数字 User ID   |
| [Discord](#discord)             | Bot Token            | 数字 User ID   |

绑定码仅用于当前机器人，5 分钟内有效。取消、离开绑定页或超时后可重新生成。换绑成功前保留原账号的设置。只收通知时，私聊绑定仍需临时接收消息。若无法接收私聊，也可直接填写 ID 后保存。HTTP 回调不提供私聊自动绑定，通用 Webhook 使用 Bearer Token 鉴权。

## 各平台的默认接入方式

**开启远程会话前，请确认绑定的是自己的账号。** 绑定人可查看本机全部聊天会话和结果，也能发起消耗模型额度的任务。写入审批仍需回到桌面处理。开启后，先按平台要求配置消息接收权限，待列表显示「已连接」再私聊发送 `/list`。用 `/use ID` 选定会话，再发 `/status` 确认。若列表为空，先在桌面创建一个会话。更多操作见[指令](#指令)。

### 飞书

使用飞书企业自建应用，启用机器人，开通读取单聊消息和[以应用身份发消息](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/reference/im-v1/message/create?lang=en-US)的权限。首次接入时保持绑定页面打开，在飞书开放平台「事件与回调」中选择[长连接接收事件](https://open.feishu.cn/document/server-docs/event-subscription-guide/event-subscription-configure-/encrypt-key-encryption-configuration-case)，订阅[接收消息](https://open.feishu.cn/document/server-docs/im-v1/message/events/receive)事件 `im.message.receive_v1`，发布应用并确保自己在可用范围内。若只需要发通知且不准备订阅消息事件，也可以[手动查询该应用下的 Open ID](https://open.feishu.cn/document/faq/trouble-shooting/how-to-obtain-openid?lang=zh-CN)。

### 企业微信

创建**智能机器人**，选择长连接方式。填写 Bot ID 和 Secret，私聊绑定后，桌面端通过[智能机器人的 WebSocket 连接](https://github.com/WecomTeam/aibot-node-sdk)向绑定的 UserID 发送单聊通知。开启远程会话后，仅处理绑定成员的单聊文本。企业自建应用的 CorpID 用于下方的 HTTP 回调，群机器人地址可填到「其他通知目标」。

### QQ

填写 QQ 官方机器人的 AppID 和 Client Secret。私聊绑定会从[单聊事件](https://github.com/tencent-connect/qqbot-nodejs/blob/main/src/protocol/types.ts)的 `author.user_openid` 获取本人在该机器人下的 OpenID。任务通知通过官方单聊接口发给该 OpenID。[腾讯 SDK 的主动发送说明](https://github.com/tencent-connect/qqbot-nodejs/blob/main/USAGE.md)注明主动消息有频率和额度限制，[QQ 平台也可能拦截主动消息](https://github.com/tencent-connect/openclaw-qqbot#-scheduled-reminder-proactive-message)。即使私聊回复正常，也请单独测试通知。重要提醒可同时添加其他平台的接收目标。

私聊绑定和远程会话均需要 [WebSocket 网关](https://github.com/tencent-connect/qqbot-nodejs/blob/main/USAGE.md)和单聊消息权限。桌面端接收 `C2C_MESSAGE_CREATE` 事件。若该机器人无法使用网关，可改用 HTTP 回调接收单聊消息。

### Telegram

在 [BotFather](https://core.telegram.org/bots/tutorial#obtain-your-bot-token) 创建机器人，填写 Bot Token。私聊绑定时，桌面端通过 [getUpdates](https://core.telegram.org/bots/api#getupdates) 长轮询自动获取 `message.from.id`。如果手动填写 ID，请先私聊机器人，让它能够[向你发消息](https://core.telegram.org/bots#how-are-bots-different-from-users)。手动填写 ID 且只收通知时，桌面端直接调用 [sendMessage](https://core.telegram.org/bots/api#sendmessage)，可以保留其他服务正在使用的 Webhook。

开启远程会话后，桌面通过 [getUpdates](https://core.telegram.org/bots/api#getupdates) 接收消息。每轮最多等待 25 秒，有新消息即可返回。请在「已连接」后发送新的私聊文本，连接前的旧指令和转发消息会被忽略。

同一机器人只能选择一种接收更新的方式。桌面端不会自动删除已有 Webhook。若该 Bot 已在其他服务使用，请先确认能停用原服务，或另建一个机器人。需要切换时可通过 [getWebhookInfo](https://core.telegram.org/bots/api#getwebhookinfo) 检查原配置，再手动调用 [deleteWebhook](https://core.telegram.org/bots/api#deletewebhook)。

### Discord

在开发者后台取得 Bot Token，填入后私聊绑定。桌面端会确认消息来自[一对一私信](https://docs.discord.com/developers/resources/channel)。也可在客户端开启开发者模式并[复制自己的用户 ID](https://support.discord.com/hc/en-us/articles/206346498-Where-can-I-find-my-User-Server-Message-ID) 手动填写。通知会[创建或复用与你的私聊](https://docs.discord.com/developers/resources/user#create-dm)，核对接收人后调用[发送消息接口](https://docs.discord.com/developers/resources/message#create-message)。请确保账号允许接收该机器人的私信。

开启远程会话后，机器人通过 [Discord Gateway](https://docs.discord.com/developers/events/gateway) 的 `DIRECT_MESSAGES` 接收私聊。直接给机器人发送普通文本 `/list`，无需注册 `/studio` 命令。请新发一条消息，引用回复、转发和群聊消息会被忽略。

## 改用 HTTP 回调

已有回调服务或平台不提供长连接时，可选择「接入方式 → HTTP 回调」。旧版配置沿用原来的回调方式。切换后重新填写所需凭据，并同步调整平台侧的接收方式。通用 Webhook 仅支持 HTTP 回调。

| 平台                            | 同一 Bot 内如何配置任务通知                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 飞书、QQ、Telegram              | 复用应用凭据和绑定用户 ID。只开任务通知时，无需填写接收回调专用的验证令牌和加密密钥。QQ 仍受主动消息限制。                                                                           |
| 企业微信、Discord、通用 Webhook | 打开「任务通知」后，在同一表单补填通知地址和相应的 Key 或令牌。企业微信使用群机器人地址，Discord 使用频道 Webhook，通用 Webhook 使用接收 JSON 的地址。请核对哪些成员能阅读这些消息。 |

只接收通知时，保存后从 Bot 列表发送测试即可。**开启远程会话时**，还需配置入站回调。

1. 按下方说明填写平台配置，打开「远程会话」并保存，确认显示「正在监听」。该状态只表示本机 HTTP 服务已启动，还需完成平台验证。
2. 启用的 HTTP 回调共用一个本机端口，默认 `127.0.0.1:8789`。用 HTTPS 反向代理把需要的公网路径转发到设置页显示的本机回调地址，保留原始请求体、查询参数和签名请求头。无需对外开放桌面端口、MCP 或 Agent Server。
3. 在平台的应用后台完成回调验证并订阅事件。私聊发送 `/help`，再发送 `/list`。Discord 的 HTTP 回调使用下方的 `/studio` 命令传入指令。

例如，若同机 Nginx 已为 `bot.example.com` 配好 HTTPS，可在对应的 `server` 块中加入下列规则，再把 `https://bot.example.com/bots/feishu` 填入飞书后台。其他平台按需替换路径。示例使用[保留请求路径的 proxy_pass](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass)。

```nginx
location = /bots/feishu {
    client_max_body_size 128k;
    proxy_pass http://127.0.0.1:8789;
}
```

### 各平台的 HTTP 回调配置

- **飞书** · `/bots/feishu`。使用企业自建应用，启用机器人，填写 App ID、App Secret、Verification Token、Encrypt Key 和绑定用户在该应用中的 `open_id`。开启加密事件推送，订阅 [接收消息事件](https://open.feishu.cn/document/server-docs/im-v1/message/events/receive) `im.message.receive_v1`，开通单聊消息读取和[以应用身份发消息](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/reference/im-v1/message/create?lang=en-US)的权限并发布。代理须保留 [X-Lark 签名头](https://open.feishu.cn/document/server-docs/event-subscription-guide/event-subscription-configure-/encrypt-key-encryption-configuration-case)。
- **企业微信** · `/bots/wecom`。使用企业自建应用的「接收消息」配置，填写 CorpID、Token、43 位 EncodingAESKey 和绑定成员的 UserID。代理需支持 GET 验证和 POST 加密消息。引擎用加密被动响应回复私聊，不需要应用 Secret。可对照[企业微信团队的回调示例](https://github.com/sbzhu/weworkapi_php/tree/master/callback)排查。
- **QQ** · `/bots/qq`。使用官方机器人 AppID、Client Secret 和绑定人的用户 OpenID，选择 [Webhook 订阅方式](https://bot.q.qq.com/wiki/develop/api-v2/dev-prepare/interface-framework/event-emit.html)，订阅 [C2C_MESSAGE_CREATE](https://bot.q.qq.com/wiki/develop/api-v2/autogen/event/c2c_message_create.html)。用户 ID 来自该机器人收到的 `author.user_openid`。转发时保留 `X-Bot-Appid`、`X-Signature-Ed25519`、`X-Signature-Timestamp`，以便[验证签名](https://bot.q.qq.com/wiki/develop/api-v2/dev-prepare/interface-framework/sign.html)。
- **Telegram** · `/bots/telegram`。填 Bot Token、本人数字 User ID 和独立的 Webhook `secret_token`。本应用要求后者为 32–256 位字母、数字、下划线或短横线。通过 [setWebhook](https://core.telegram.org/bots/api#setwebhook) 注册公网 URL 和相同的 `secret_token`，允许 `message` 更新。保留 `X-Telegram-Bot-Api-Secret-Token` 头。只接受本人直接发给机器人的私聊文本，转发消息会被忽略。
  更换机器人时，请删除旧机器人的 Webhook，同时更换 `secret_token`。
- **Discord** · `/bots/discord`。填 Application ID、64 位十六进制 Ed25519 Public Key 和本人数字 User ID。在应用后台将 [Interactions Endpoint URL](https://docs.discord.com/developers/interactions/overview) 设为公网回调地址，保留两个 `X-Signature-*` 头。注册可在 Bot DM 使用的[全局应用命令](https://docs.discord.com/developers/interactions/application-commands#create-global-application-command)。在机器人私聊中使用 `/studio text:/list` 等命令。

Discord 命令注册请求体示例，提交到 `POST /api/v10/applications/{application_id}/commands`。如果该应用已有同名全局命令，注册会更新原命令。

```json
{
  "name": "studio",
  "description": "Control AI Art Engine",
  "type": 1,
  "contexts": [1],
  "options": [{ "name": "text", "type": 3, "description": "Studio command", "required": true }]
}
```

### 通用 Webhook 私有调用

在「添加 Bot → 通用 Webhook」中打开「远程会话」，填写由 32–256 个可见 ASCII 字符组成的随机 Bearer 令牌，不能包含空格。**持有令牌的人可以查看和操作本机全部会话。** 请与通知接收端使用不同的令牌。把入站令牌保存在调用进程的环境变量 `STUDIO_BOT_TOKEN` 中，可在本机 PowerShell 先用只读的 `/help` 测试。

```powershell
$headers = @{ Authorization = "Bearer $env:STUDIO_BOT_TOKEN" }
$request = @{ id = [guid]::NewGuid().ToString(); text = '/help' } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8789/bots/webhook' `
    -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $request
```

请求只接受 `id` 和 `text`。每条新指令生成不同的 ID，重试同一条指令沿用原 ID。ID 可用字母、数字、下划线、点、冒号和短横线，最长 128 个字符。响应 JSON 的 `text` 是指令回复。

## 指令

| 指令             | 用途                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `/help`          | 查看可用指令                                                                                 |
| `/list [页码]`   | 从第 1 页开始，每页列出 6 个本机聊天会话，找到目标 ID                                        |
| `/use ID`        | 选择本平台要操作的会话，使用列表中的实际 ID                                                  |
| `/status`        | 检查所选会话的运行状态                                                                       |
| `/send 内容`     | 在空闲会话中发起一次受限运行，例如 `/send 检查当前工程并列出缺失的素材`。内容不能以 `/` 开头 |
| `/result [页码]` | 读取最近一条已完成的回复，每页 400 字。任务仍在执行时，可能读到上一轮答复                    |
| `/stop`          | 停止所选会话的任务。已经产生的费用和写入不会自动撤销                                         |

各平台独立选择会话。更换绑定账号、增删远程会话连接或重启桌面应用后，请重新使用 `/use`。只调整通知开关或事件筛选时，无需重新选择会话。需要审批时回桌面处理。远程调用只返回指令的处理结果，长任务运行期间可用 `/status` 查看状态，结束后发 `/result` 取回文本。

## 其他通知目标

在 **设置 → Bot 接入** 底部展开「其他通知目标」，可给群聊、频道或自建服务添加独立通知，合计最多 16 个目标。旧版通知渠道仍在这里，可以编辑、停用或删除。关闭主 Bot 的「任务通知」后，这些目标仍按各自的开关工作。请避免重复配置同一接收人和事件。

1. 选平台并填写渠道名称。Webhook 地址和 Key 分开填写，发送时自动拼接。粘贴支持的完整链接可以自动拆分。手填 Key 时省去开头的 `/` 或 `?key=`。
2. 选择通知事件，按需开启「完成时附上结果摘要」。群里所有能阅读通知的人都能看到摘要。
3. **此处的「发送测试」会立即按表单当前内容发消息，即使还没保存或已停用。** 确认目标后测试，勾选「启用通知」并保存。

| 平台          | 目标配置                                                                                                                                                                                                                                                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 飞书          | [飞书群自定义机器人](https://open.feishu.cn/document/client-docs/bot-v3/add-custom-bot?lang=zh-CN)地址填 `https://open.feishu.cn/open-apis/bot/v2/hook`（Lark 使用 `open.larksuite.com`），Key 填 `/hook/` 后的一段。启用签名校验时另填签名密钥。                                                                                 |
| 企业微信      | [群机器人消息推送](https://developer.work.weixin.qq.com/document/path/91770)地址填 `https://qyapi.weixin.qq.com/cgi-bin/webhook/send`，Key 填 `?key=` 后的值。                                                                                                                                                                    |
| QQ 官方机器人 | 填 [AppID 和 Client Secret](https://bot.q.qq.com/wiki/develop/api-v2/dev-prepare/interface-framework/api-use.html)。目标用 `group:群OpenID`、`user:用户OpenID` 或纯数字子频道 ID。子频道需要机器人另行维持 WebSocket 在线。请留意[主动消息的权限与额度限制](https://github.com/tencent-connect/qqbot-nodejs/blob/main/USAGE.md)。 |
| QQ OneBot v11 | 运行自己的 [OneBot HTTP 服务](https://github.com/botuniverse/onebot-11/blob/master/communication/http.md)，填接口地址（如 `http://127.0.0.1:3000/send_group_msg`）和数字群号。按需另填 Bearer 令牌。自建网关还要求 `key` 查询参数时才填写 Key。此模式仅用于群通知。                                                               |
| Telegram      | 填 Bot Token 和接收方 Chat ID，也支持公开频道的 `@username`。先让机器人获得向该会话[发送消息](https://core.telegram.org/bots/api#sendmessage)的权限                                                                                                                                                                               |
| Discord       | [频道 Webhook](https://docs.discord.com/developers/resources/webhook#execute-webhook) 地址填 `https://discord.com/api/webhooks/频道Webhook的数字ID`，Key 填末尾的令牌。若投递到帖子，可在地址中保留 `?thread_id=帖子ID`。                                                                                                         |
| 通用 Webhook  | 填接收 JSON 的 HTTPS 地址。本机回环地址支持 HTTP。Key 按需作为查询参数 `key` 加入，Bearer 令牌单独填写。使用 POST，请返回 2xx，不跟随重定向。                                                                                                                                                                                     |

通用 Webhook 的正常通知带 `event`、`jobId`、`project` 和格式化后的 `text`。若有任务链接或已开启完成摘要，还可能带 `url` 和 `preview`。测试只发送 `event: "test"` 和 `text`。

## 自托管 Agent Server

服务器通知与桌面端分开配置。管理员在私有 `server.json` 的目标用户对象中添加 `bots` 数组，再重启服务。下面的片段需合并到已有用户对象，保留原有账号、令牌哈希和工程列表。

```json
{
  "bots": [
    {
      "id": "team-alerts",
      "name": "团队通知",
      "platform": "wecom",
      "enabled": false,
      "events": ["approval", "paused", "completed", "failed", "cancelled"],
      "includePreview": false,
      "endpoint": "https://qyapi.weixin.qq.com/cgi-bin/webhook/send",
      "key": "replace-with-your-key"
    }
  ]
}
```

平台代码与上述回调路径末段一致。参照[其他通知目标](#其他通知目标)分别填写 `endpoint`（基础地址）和 `key`（Webhook Key 或 Discord 令牌）。示例使用企业微信，需将 `replace-with-your-key` 替换为实际 Key。旧版已包含 Key 的完整地址仍可使用，此时省略 `key` 字段。确定目标后将 `enabled` 改为 `true` 并重启。

其他凭据按需填写。飞书签名密钥、Telegram Bot Token、QQ Client Secret、OneBot 或通用 Webhook 的 Bearer 令牌使用 `secret`。QQ 官方机器人的 AppID 使用 `appId`。QQ 目标和 Telegram Chat ID 使用 `target`。使用官方 QQ 或 Telegram 接口时无需填写 `endpoint` 和 `key`。

用户登录服务器网页后可展开「Bot 接入」选择本人渠道并发送测试。若服务配置了 `origin`，任务通知会带控制台链接，仍需本人登录审批。服务器只推送该账号的服务器任务，私聊指令由桌面应用接收。部署、账号授权和凭据文件权限见[自托管 Agent 服务器](./AGENT_SERVER.md)。

## 消息记录与排查

- 对话侧栏的「Bot」显示接入后的本机收发记录，每页 60 条，支持按平台、方向、发送失败和关键词筛选。清空历史只删除本机 Bot 消息记录。平台上的消息和原聊天会话仍保留。
- 桌面应用使用系统安全存储加密保存配置和消息记录。若保存失败，请确认系统钥匙串可用。修改地址或绑定账号后按提示重新输入凭据。不要把密钥、完整 Webhook 地址或含敏感信息的截图发到公开渠道。
- **没有收到任务通知**。先在 Bot 列表确认「任务通知」已启用，点「发送测试」，再核对事件筛选和接收人。只开启通知时，企业微信智能机器人需要显示「已连接」。Telegram 需要本人先私聊，Discord 需要允许私信，QQ 可能受主动消息限制。若收到重复提醒，检查「其他通知目标」里是否仍启用了相同目标。
- **长连接显示「正在重连」或「连接失败」**。临时断网后桌面会自动重连。若显示「连接失败」，检查凭据、平台权限和网络，再点击「重试」。企业微信若有其他客户端接管了同一智能机器人，请先确认由哪台设备保持连接。QQ 网关不可用时可改用 HTTP 回调。
- **Telegram 出现 409 冲突**。确认原 Webhook 已停用，并检查是否还有其他程序或另一台电脑同时对该 Bot 调用 `getUpdates`。只保留一个长轮询客户端，再点击「重试」。
- **显示「已连接」却没有回复**。检查绑定的用户 ID、私聊范围和消息订阅。确认本机时钟准确，重新发送一条普通私聊文本。飞书须检查应用版本、单聊权限及 `im.message.receive_v1` 订阅。Discord 长连接使用 `/list`，HTTP 回调使用 `/studio text:/list`。
- **HTTP 回调不通**。检查「正在监听」、域名和回调路径、原始请求体及签名头。使用平台时间戳验证时，请将时钟偏差控制在 5 分钟内。通用 Webhook 使用 Bearer 验证。停用所有 HTTP 回调后，桌面会关闭监听端口，长连接、长轮询和通知仍可独立运行。
- 同一机器人同时处理一条指令。回复超时或投递失败时，先用 `/status` 确认任务状态，避免重发 `/send` 产生重复任务。
