# REPORT-CMCC-CHANNEL-DO

分支：`feat/cmcc-channel-do`，基底 `origin/main` @ `643ba49`。把中国移动"新消息 ClawBot"以 Durable Object 形式融入 OnPush，新增 CMCC 推送通道。

## DO 结构（可扩展）

- `workers/do/service-gateway.ts`：`ServiceGatewayDO` 基类（继承 `cloudflare:workers` 的 `DurableObject`），负责构造时初始化 storage alarm（30 秒后首次自检）、统一 `alarm()` 每 5 分钟续期并调用子类 `ensureAlive()`、统一 JSON 响应。以后接第二个外部服务网关（如 QQ 个人机器人）时，新建一个继承 `ServiceGatewayDO` 的 DO 类 + 在 `wrangler.jsonc` 声明独立 binding/class_name + 从 `workers/index.ts` 导出即可，无需动现有结构。
- `workers/do/cmcc-gateway.ts`：`CmccGateway`（绑定名 `CMCC_GATEWAY`，SQLite 存储），按 `x-dr/cmcc-message-gateway` 协议自行实现：
  - 长连 `wss://5gvas01.cmicmaap.com/gtw-ai/openclaw/ws/msg`（`CMCC_SERVER_URL` 可覆盖），握手带 `X-API-Key: CMCC_API_KEY`，发 `{"type":"auth", apiKey, version}`，等 `auth_ok`（10 秒超时，失败 `auth_failed` 关闭），15 秒心跳 ping，45 秒未 pong 断线，断线 3 秒后 alarm 重连。
  - DO 内 HTTP：`/health`、`/connect`、`/api/recipient`、`/api/inbox?limit=`（最近 100 条）、`POST /push`、`GET /push`（query）、`POST /api/messages/send`、`POST /api/media/send`（媒体 URL）、`POST /api/media/upload-send`（multipart 上传到 `CMCC_UPLOAD_URL` 再发送）。
  - 接收人：显式 `to` > 最近一次入站发送方（存于 DO storage `currentRecipient`）> 全局 `CMCC_DEFAULT_RECIPIENT`（可选 Secret 兜底）。
  - 发送返回 `status: "ws_written"` 表示已写入 WebSocket，不代表手机端已送达。
- `workers/index.ts` 导出 `CmccGateway`；`wrangler.example.jsonc` 增加 `durable_objects.bindings`（`CMCC_GATEWAY`/`CmccGateway`）和 `exports` 中 `durable-object`（sqlite）条目，以及 `CMCC_SERVER_URL`/`CMCC_UPLOAD_URL`/`CMCC_VERSION` 默认 vars。实测 `wrangler deploy --dry-run` 能识别绑定且无告警。

## 通道配置项（CMCC_API_KEY 为全局 Worker Secret）

- `CMCC_API_KEY` 是全局的，一个 OnPush 实例只有一个，走 Worker Secret / 系统级配置（`wrangler secret put CMCC_API_KEY`），一次配好。控制台建/编辑 CMCC 通道时没有任何 key 输入框，`components/channel-form/cmcc-fields.tsx` 里只有：名称（通用）、接收人（可选，存 `chatId` 列，留空则发给最近一次入站发送方）、连接状态展示 + 刷新状态/建立连接/测试按钮。
- 未配全局 key 时：通道表单显示「尚未检测到全局 CMCC_API_KEY，请先在 Worker Secret 中设置…」提示；`/api/cmcc/status` 返回 `configured:false`；发送和 `/api/cmcc/connect` 返回明确错误，指引去 Worker Secret 配置，不会让用户在建通道时现填 key。
- 注意：Roye 调 `cmcc.1791147.xyz/push` 用的 Bearer token 不是 `CMCC_API_KEY`，代码中未使用。

## 推送链路

- 走现有链路，未另开入口：`POST /api/push/:endpointId`、`POST /api/push-group/:groupId`（以及 opush 兼容地址、监控/集成/定时的复用路径）都经 `sendChannelMessage` 到 `CmccChannel.sendMessage`，由它通过 `getCloudflareContext().env.CMCC_GATEWAY` 拿到全局唯一 DO（`idFromName("default")`）发 `/push` 或 `/api/media/send`。`lib/cmcc/gateway.ts` 封装了 stub 获取与调用。
- 新增 `GET /api/cmcc/status`、`POST /api/cmcc/connect`（均需登录），供管理台表单查状态和主动建连。
- 测试按钮复用现有 `POST /api/channels/:id/test`，`test-payload.ts` 增加 cmcc 分支（文本 + 标题 "OnPush 测试"）。
- 文本：已做（模板「文本消息」，title 可选、text 必填、4000 字上限）。媒体：已做「媒体消息」模板（IMAGE/VIDEO/AUDIO/FILE/TEXT + mediaUrl + 可选说明/文件名/MIME），走 DO `/api/media/send`；DO 侧 `/api/media/upload-send`（multipart 上传）也已实现，但 OnPush 的 JSON 推送链路不走该入口。未做：端到端实发到手机（需要 Roye 本人的 `CMCC_API_KEY`，引擎手里没有，未编造 key 测试）。

## 验证结果

- `npx tsc --noEmit`：通过（0 错误）。
- `pnpm build`（next build）：通过，路由表正常生成。
- `wrangler deploy --dry-run`（临时 stub 入口 + 同款 DO 配置）：绑定 `env.CMCC_GATEWAY (CmccGateway)` Durable Object 正常识别，加 `exports` 条目后无告警。
- `wrangler dev` 本地冒烟（stub 转发到 DO）：`/health` 返回 `configured:false` 等完整状态；`/connect` 与带 `to` 的 `/push` 均正确返回「CMCC_API_KEY 未配置」提示；`/api/recipient`、`/api/inbox` 正常。
- 未改现有通道行为，未改 cron（5 分钟兜底不动），DO 自己靠 alarm 维持重连。

DONE
