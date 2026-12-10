# CMCC 渠道测试改 media — 报告

分支 `fix/channel-test-cmcc-media`，基底 `origin/main` `4a0c729`（PR #28、#29 之后）。本跟进只改 CMCC 一个用例，其他通道与已合入内容未动。

## 改动

两处，其余不变：

- `lib/channels/test-payload.ts`：新增常量 `TEST_MEDIA_IMAGE_URL = "https://push.outtw.com/onpush-logo.png"`；`CHANNEL_TYPES.CMCC` 分支由 `{ msgtype: "text", title, text }` 改为 media 形态。
- `tests/channel-test-payload.test.ts`：CMCC 从「只有文本能力的通道保持纯文本」里移出，新增独立断言「CMCC 发媒体消息」。

## 字段按 cmcc.ts 的 media 模板对齐

`lib/channels/cmcc.ts` 的 `templates` 里 `media` 模板声明 `mediaType / mediaUrl / content / mediaFileName / mediaMimeType / msgtype`，测试消息逐项落在这六个字段上，没有多余字段（原有单测「测试消息字段全部落在该通道声明的模板字段里」也会因此把关）：

| 字段 | 值 |
| --- | --- |
| `msgtype` | `media` |
| `mediaType` | `IMAGE` |
| `mediaUrl` | `https://push.outtw.com/onpush-logo.png` |
| `content` | `OnPush 测试：通知渠道连通性\n通道：<通道名>\n时间：<SGT 时间>` |
| `mediaFileName` | `onpush-logo.png` |
| `mediaMimeType` | `image/png` |

链路核对：`CmccChannel.sendMessage` 在 `msgtype === "media"` 时走 `pushCmccMedia`（非文本分支），投递到 DO 的 `/api/media/send`；DO 的 `handleMediaSend` 再经 `sendMedia` 把 media 载荷写入 WebSocket。字段未凭印象编写，全部按上面两处代码与 DO 的 `handleMediaSend` 实际读取的键来。

图片地址在开工与验证时各核一次：HTTP 200、`image/png`、5962 字节、256×256。因此走 media，未启用 text + title 退路。

## 验证

- `tsc --noEmit`：0 错误。
- `next build`（`pnpm build`）：通过，路由表正常生成，`BUILD_EXIT=0`。
- `vitest run`：2 个文件 37 条全过，其中 `tests/channel-test-payload.test.ts` 28 条。
- 本地 dev + 本地 D1 实测：`next dev`（`initOpenNextCloudflareForDev` 提供真实本地绑定）配全新本地 D1（`drizzle/` 0000–0015 全量迁移），注册本地账号并登录，经 `POST /api/channels` 建 CMCC 通道（`chatId` 与本地占位 key），再 `POST /api/channels/:id/test`。路由侧返回：

```json
{"ok":false,"error":"send_failed","message":"CMCC_GATEWAY Durable Object 绑定不存在，请检查 wrangler.jsonc 中的 durable_objects 配置"}
```

即请求已从路由走到 `CmccChannel` 并进入网关调用（本地 `wrangler.jsonc` 未声明 `CMCC_GATEWAY` DO 绑定，`wrangler.jsonc` 是 gitignore 的本地/部署配置，`wrangler.example.jsonc` 里才有该绑定）。

- 为把「构造为 media 形态」逐项钉死，另用临时脚本（跑完即删，未入库）驱动真实模块：`buildChannelTestMessage` + `sendChannelMessage` + DO 的 `handleFetch`。抓到的三段：

通道构造的测试消息：

```json
{
  "msgtype": "media",
  "mediaType": "IMAGE",
  "mediaUrl": "https://push.outtw.com/onpush-logo.png",
  "content": "OnPush 测试：通知渠道连通性\n通道：本地测试-cmcc\n时间：2026/12/11 00:22:41",
  "mediaFileName": "onpush-logo.png",
  "mediaMimeType": "image/png"
}
```

投递到 DO 的请求：

```json
{
  "url": "https://cmcc-gateway.internal/api/media/send",
  "method": "POST",
  "body": {
    "to": "local-test-recipient",
    "mediaType": "IMAGE",
    "content": "OnPush 测试：通知渠道连通性\n通道：本地测试-cmcc\n时间：2026/12/11 00:22:41",
    "mediaUrl": "https://push.outtw.com/onpush-logo.png",
    "mediaFileName": "onpush-logo.png",
    "mediaMimeType": "image/png"
  }
}
```

DO 经 WebSocket 发出的帧：

```json
{
  "type": "send",
  "apiKey": "local-test-cmcc-key",
  "to": "local-test-recipient",
  "mediaType": "IMAGE",
  "content": "OnPush 测试：通知渠道连通性\n通道：本地测试-cmcc\n时间：2026/12/11 00:22:41",
  "mediaUrl": "https://push.outtw.com/onpush-logo.png",
  "messageId": "msg_1796919761438_5debf84ce88b",
  "mediaFileName": "onpush-logo.png",
  "mediaMimeType": "image/png"
}
```

帧里没有 `text` 字段，`mediaType` / `mediaUrl` / `content` 与模板一致，符合「DO 的 sendMedia 经 WebSocket 发 media 载荷」。

- 未发真实推送：本机没有生产 CMCC key，也没有编造凭据去打真实 CMCC 网关。上面的本地占位 key 只用于让 `isCmccKeyConfigured` 通过、跑通到 DO 的字段映射，`wrangler.jsonc` 与 `.dev.vars` 事后核对 sha256 未变。

## 口径与边界

- 每通道只发一条测试消息的口径不变；本次只动 CMCC 一个用例，钉钉 / 企业微信 / Telegram / 飞书 / Discord / Bark / Webhook / 个人微信均未改。
- 文案仍以 `OnPush 测试：通知渠道连通性` 开头，带通道名与 SGT 时间，可识别为测试；未写「原 EdgePush」，未新增注释。

## 合入、部署与线上复验

- PR #30 已合入 main，合并提交 `81ee558`。
- Deploy run `48592183366` success（head `81ee558`，Typecheck and build、Deploy via scripts/deploy.ts 均通过）。
- 线上（`push.outtw.com`）复验：`/` 302 跳登录、`/channels` 307、`POST /api/channels/:id/test` 未登录 401；测试消息用的资产 `https://push.outtw.com/onpush-logo.png` 线上 HTTP 200、`image/png`、5962 字节，与本地核到的同一份。

## 缺口

- 线上真实渲染未验：需要在真实 CMCC 通道上点一次「测试」，看手机上收到的是图片 + 说明文字。这一步要 Roye 来做，引擎侧没有生产 CMCC key。
- 若日后 CMCC 侧对 `mediaUrl` 的可访问性有额外要求（例如需要带签名或特定域名白名单），`push.outtw.com` 的自有资产可能要先过一遍；当前该地址公网 200，暂按可用处理。

DONE
