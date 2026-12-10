# QQ 通知渠道简报（feat/qq-channel）

## 结论

QQ 官方机器人通知渠道已按定版实现：一个通道一套 AppID + AppSecret，网关长连接住 Durable Object（`idFromName("qq-" + channelId)`），绑定 = 用户加好友后发一句话登记默认接收人，推送走官方 REST API 发私聊纯文本。本地全链路已实测，线上真机送达待 Roye 提供真实凭据后再验（不阻塞本线 DONE）。

## 官方 API 核查记录（bot.q.qq.com/wiki，2026-12 核对）

- 官方 2026-08-10 变更：**接口域名统一为 `https://api.bot.qq.com`**（旧 `api.sgroup.qq.com` 仍可用；沙箱 `sandbox.api.sgroup.qq.com`）。实现默认走 `api.bot.qq.com`，可用 `QQ_API_BASE` / `QQ_TOKEN_URL` 环境变量覆盖。
- 换 token：`POST /app/getAppAccessToken` body `{appId, clientSecret}` → `{access_token, expires_in}`（约 7200 秒）；调用头 `Authorization: QQBot <access_token>`。
- 网关：`GET /gateway` → wss 地址；WS 协议 op 10 Hello（带 heartbeat_interval）→ op 2 Identify（token + intents + shard）→ op 0 READY → 按间隔 op 1 心跳（d 带最新 s）→ op 11 ACK；op 7/9 触发重连。订阅私聊用 `GROUP_AND_C2C_EVENT = 1<<25`（覆盖 C2C_MESSAGE_CREATE 与 GROUP_AT_MESSAGE_CREATE）。
- 发私聊：`POST /v2/users/{user_openid}/messages`，`msg_type: 0` 纯文本走 `content`；`msg_id`+`msg_seq` 被动回复（官方文档窗口 60 分钟，实现按 55 分钟余量用）；主动消息频控：每个好友 1 天 1000 条、bot 10 QPS，且**发消息要求机器人保持网关在线**——DO 的 alarm 每 5 分钟 ensureConnected 保活。
- 错误码：`40034105` 主动消息失败无权限（陌生人/未绑定）、`40034005` 回复 msg_id 已过期（实现里 40034005 自动去掉 msg_id 以主动方式重发一次）。
- 机器人信息：`GET /users/@me` → `{id, username, avatar}`（无 QQ 号字段）；**机器人 QQ 号从官方分享链接取**：`POST /v2/generate_url_link` → `{data:{url}}`，url 形如 `https://qun.qq.com/qunpro/robot/qunshare?robot_appid=..&robot_uin=..`，解析出 `robot_uin`。
- 扫码加好友：面板二维码内容 = 官方分享链接（只含 robot_appid/robot_uin，绝不含 AppSecret），手机 QQ 扫码即开机器人名片；另提供 `mqqapi://card/show_pslcard?src_type=internal&version=1&uin=<robot_uin>` 名片 scheme 复制按钮和机器人 QQ 号复制按钮作为兜底（公开 scheme 核对可用于个人号名片，机器人号走官方分享链接更稳）。建机器人时「开发设置 → IP 白名单」留空的提示已写进渠道表单。

## 改动清单

- `lib/qq/api.ts` — 官方 API 客户端纯函数：换 token / gateway / `users/@me` / `generate_url_link` / 发私聊 / share-url 解析 robot_uin / `mqqapi` 加好友链接 / 4000 字拆条。
- `workers/do/qq/{protocol,connection,inbound,recipients,router}.ts` + `workers/do/qq-gateway.ts` — 按通道分实例的 QQ 网关 DO：token 缓存（存 DO storage、60s 余量内复用）、网关 WS 长连接（hello/identify/ready/心跳/断线 alarm 重连，固定延迟不做无退避循环）、`C2C_MESSAGE_CREATE` 登记默认接收人与最近入站（供被动回复带 msg_id）、`/push` 走官方 REST（窗口内优先被动回复，40034105/40034005 友好报错）、`/bot-info`、`/health`。出站纪律：网关是到腾讯官方 API 的预期内长连接；token 与推送均为按需触发。
- `lib/qq/gateway.ts` — Next 侧到 DO 的客户端（`QQ_GATEWAY` 绑定，`qq-<channelId>`，凭据经请求头传给 DO 落盘，不在日志落地）。
- `lib/channels/qq.ts` + `lib/channels/index.ts` + `test-payload.ts` + `lib/db/schema/channels.ts` — 渠道类型 `qq`（标签「QQ 机器人」），纯文本模板；校验要求 AppID（`botToken` 列，表单掩码输入）与 AppSecret（`secret` 列，掩码输入）必填，webhook 不再必填。**未新增表/列**，复用 channels 现有列，故无新迁移。
- `app/api/qq/{status,connect,bot-info}/route.ts` — 状态/建连/机器人名片（名片接口内生成扫码二维码 SVG，内容仅官方分享链接）。
- `components/channel-form/qq-fields.tsx` + `components/channel-form/index.tsx` — 表单面板：AppID/AppSecret 掩码必填、刷新状态/建立连接/显示加好友二维码/测试按钮、绑定状态与默认接收人展示、扫码加好友引导与复制按钮、接收人 openid 可选覆盖、IP 白名单提示。
- `workers/index.ts`、`env.d.ts`、`wrangler.example.jsonc` — 导出并绑定 `QqGateway` DO（`QQ_GATEWAY`）。
- `tests/qq-channel.test.ts` — 16 个测试：schema 校验、渠道注册/测试消息、API 客户端对本地 HTTP 替身（token 体、发私聊路径/头/msg_type/msg_id、40034105 映射、me/share-link 解析）、网关帧解析、模拟 `C2C_MESSAGE_CREATE` 入站后默认接收人登记、DO `/push` 路由（被动回复 msg_seq 递增、无接收人报错、超长拒绝）。

## 验收核对

- `tsc --noEmit`：0 错误。
- `pnpm test`：25/25 通过（含新增 16 个）。
- `pnpm build`：通过；`opennextjs-cloudflare build`（worker.js）通过。
- 全新本地 D1 全量迁移：15 个迁移在全新 persist 目录全部 ✅（未新增迁移）。
- 本地 dev + 本地 D1 实测：注册/登录后 `POST /api/channels` 缺 AppSecret → 400，齐全 → 200 落库 type=qq；`GET /api/qq/status` 未授权 → 401。
- workerd 本地（`wrangler dev`，真实 DO 绑定）实测：建 qq 通道后 `/api/qq/status` → `{"ok":true,"service":"qq-bot-gateway","configured":true,...}`；`/api/qq/connect` 用假 AppID 实际请求了腾讯 token 接口并正确回显业务错误 `机器人不存在 (code=10004)`，lastError 落入 DO 状态——DO 绑定、凭据存储、token 链路、错误透传全部工作。
- 绑定流程与推送参数：vitest 内用本地替身实测（模拟入站事件 → 接收人登记；`/push` → `POST /v2/users/{openid}/messages` 参数正确、被动/主动模式切换正确）。

## 缺口（不阻塞 DONE）

- 线上真机送达未验证：需要 Roye 在 q.qq.com 建机器人后提供真实 AppID + AppSecret（或授权代建），然后扫码加好友发一句话完成绑定，再点「测试」实发。在此之前没有宣称任何真机送达结果。
- 第一版只有 C2C 私聊纯文本；群聊（`GROUP_AT_MESSAGE_CREATE` + `/v2/groups/{group_openid}/messages`）按定版留待后续。
- 被动回复窗口官方文档已改为 60 分钟（简报写的是约 5 分钟），实现按 55 分钟余量处理。

DONE
