# REPORT-CMCC-PER-CHANNEL-KEY

分支：`feat/cmcc-per-channel-key`（基底 origin/main 752a6e2，含改名线 PR #9 与结构拆分 PR #10）

## 改动概要

CMCC_API_KEY 从全局 Worker Secret 改为一个通道一个 key，存于 `channels.secret` 列（与企业微信应用同口径，未新增明文列）。每个通道对应一个独立的 Durable Object 实例（`idFromName("cmcc-" + channelId)`），各自用自己的 key 建 WebSocket、各自存接收人与入站消息；两个通道填同一个 key 也各自独立连接，不共用连接。

## 涉及文件

- `lib/db/schema/channels.ts`：CMCC 类型新增 zod 校验，必须填写 `secret`（提示"请填写本通道的 CMCC_API_KEY"）。
- `lib/cmcc/gateway.ts`：`getCmccGatewayStub(channelId)` 按 `cmcc-<channelId>` 取 DO；所有内部请求带 `X-CMCC-API-Key` 内部头；`pushCmccText` / `pushCmccMedia` / `getCmccGatewayStatus` / `connectCmccGateway` 均带 channelId + apiKey 参数；`isCmccKeyConfigured` 改为检查传入的 key 而非全局 env。
- `lib/channels/cmcc.ts`：`sendMessage` 从 `options.secret` 取 key、`options.channelId` 定位通道 DO，缺 key 或缺 channelId 时报错；label、类型、模板、推送链路未动。
- `lib/channels/base.ts`：`SendMessageOptions` 增加 `channelId`。
- `workers/do/cmcc/connection.ts`：不再读 `env.CMCC_API_KEY`，改为内存缓存的 `cmccApiKey`；`setApiKey` 持久化到 DO storage（`cmccApiKey` 键），`loadApiKey` 在 DO 启动时水合。
- `workers/do/cmcc-gateway.ts`：构造时 `blockConcurrencyWhile` 加载已存 key。
- `workers/do/cmcc/router.ts`：每次内部请求若带 `X-CMCC-API-Key` 头则更新并存入该 DO 实例；`/health` 的 `configured` 按该实例已存 key 判断。
- `workers/do/cmcc/outbound.ts`：缺 key 报错文案改为按通道口径。
- `app/api/cmcc/status/route.ts`：GET 带 `channelId` 查询参数，按登录用户查 D1 取该通道 `secret`，再查该通道专属 DO 的 `/health`；未填 key 返回 `configured: false`。
- `app/api/cmcc/connect/route.ts`：POST body `{ channelId }`，同上取 key 后调该通道 DO 的 `/connect`；未填 key 返回 409"请填写本通道的 CMCC_API_KEY"。
- `components/channel-form/cmcc-fields.tsx`：新增 `secret` 密码输入框（掩码显示，必填）；状态/连接接口按当前 channelId 调用；未填 key 时提示"请填写本通道的 CMCC_API_KEY"，并禁用建立连接与测试按钮。
- `lib/push.ts`、`app/api/push/[id]/route.ts`、`app/api/channels/[channelId]/test/route.ts`：发送时传入 `channelId`。

## 验收

- `npx tsc --noEmit`：0 错误。
- `pnpm build`：通过（exit 0）。
- 媒体推送：链路与改动前一致（`pushCmccMedia` → DO `/api/media/send`），本次仅变更 key 的来源与 DO 的定位方式，未改媒体协议；未做真实外网媒体发送验证。
- 两通道独立连接：实现上由 `idFromName("cmcc-" + channelId)` 保证每个通道独立 DO 实例（独立 WebSocket、独立 storage），代码层已确认两通道的 stub 互不相同；未部署实测两条并发 WebSocket。
- 未合入 main，未部署。

DONE
