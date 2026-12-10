# 通道结构整理报告 — CMCC DO 拆分 + 个人微信 Claw 收口

分支 `feat/cmcc-structure-cleanup`，工作树 `/data/workspace/onpush-channel-structure`，基底 `origin/main` 最新版 `45595b8`（已含 CMCC 合并 `1d2374c` / `fdc67e1`）。

只做结构拆分与整理：不改行为、不改接口、不改 D1 表、不动生产数据、不加注释、`service-gateway.ts` 未动。

## 一、CMCC DO：595 行单文件拆成 `workers/do/cmcc/`

| 文件 | 行数 | 内容 |
| --- | --- | --- |
| `workers/do/cmcc/message-format.ts` | 95 | 默认地址/版本、存储 key、心跳常量、`InboundMessage`/`Recipient` 类型、`randomId`、`trimText`、`parseFrame`、`isFrame`、`normalizeInbound`、`inferMediaType` |
| `workers/do/cmcc/connection.ts` | 223 | `CmccConnection`：socket 生命周期、鉴权帧与超时、心跳/pong 超时、重连与 alarm、`CmccRuntime`/`CmccHost` 上下文类型、env 派生配置 getter |
| `workers/do/cmcc/inbound.ts` | 63 | 入站帧分发：`auth_ok`、`auth_failed`、`pong`、`ping`、文本/媒体消息 → 写入接收人与 inbox |
| `workers/do/cmcc/outbound.ts` | 63 | `sendText`、`sendMedia`、`uploadMedia` |
| `workers/do/cmcc/recipients.ts` | 28 | `resolveRecipient`、`requireRecipient`、env 兜底接收人 |
| `workers/do/cmcc/router.ts` | 177 | `handleFetch` 路由表与 `/health`、`/api/recipient`、`/api/inbox`、`/push`、`/api/messages/send`、`/api/media/send`、`/api/media/upload-send` 处理函数 |
| `workers/do/cmcc-gateway.ts` | 42（原 595） | 薄壳：`CmccGateway` 类定义、构造上下文装配、`serviceName`、`onAlarmError`、`ensureAlive`、`fetch` 转 router |

模块依赖为单向：`message-format` ← `connection` ← `inbound`/`outbound`/`recipients`/`router`；`inbound` 只对 `connection` 做类型导入，无运行时循环。原类成员改成 `CmccConnection` 的字段与方法、HTTP 处理改成以 `CmccHost` 为参数的自由函数，未改任何响应字段、状态码、错误文案、存储 key 与 alarm 语义。

## 二、个人微信 Claw：`lib/weixin/` 五个文件各司其职

| 文件 | 行数 | 内容 |
| --- | --- | --- |
| `lib/weixin/transport.ts` | 93 | iLink HTTP 层：运行时 env、`requestHeaders`/`commonHeaders`、`fetchWithTimeout`、`readJson`、`baseInfo`、`normalizeBaseUrl` |
| `lib/weixin/ilink.ts` | 102（原 302） | 通道侧收发：`WeixinAccount`、`WeixinSendError`、`pollUpdates`、`sendText` |
| `lib/weixin/login.ts` | 193 | 扫码登录一条线：`startQrLogin`、`pollQrLogin`、`normalizeRedirectHost`，并入原 `tickets.ts` 的 `sealWeixinTicket`/`openWeixinTicket` |
| `lib/weixin/config.ts` | 52 | 通道 config 解析与账号映射（未改） |
| `lib/weixin/poll.ts` | 91 | 通道轮询胶水：刷新/同步/清会话、cron 批量轮询（未改，仅调整 import） |

`lib/weixin/tickets.ts` 已合并进 `login.ts` 并删除。发送文件仍是 `lib/channels/weixin.ts`（85 行，未改行为），表单元件仍是 `components/channel-form/weixin-fields.tsx`（一个通道一个表单文件）；表单元件内含扫码轮询状态机，拆分会牵扯组件状态与副作用时序，按“只做结构优化”留下不拆。

因模块边界变化，只改动了 import 行：`lib/channels/weixin.ts`、`lib/weixin/poll.ts`、`app/api/weixin/channels/[channelId]/test/route.ts`、`app/api/weixin/login/start/route.ts`、`app/api/weixin/login/poll/route.ts`。路由路径、请求/响应字段、状态码全部未变。

## 三、CMCC 通道部分只核查、未改动

`lib/channels/cmcc.ts`（170 行）+ `components/channel-form/cmcc-fields.tsx`（194 行）+ `lib/cmcc/gateway.ts`（112 行）+ `app/api/cmcc/connect|status`，注册在 `lib/channels/index.ts` 与 `components/channel-form/index.tsx`，已是一个通道一个发送文件加一个表单文件，与其它通道一致，本次未动。建通道表单仍无 key 输入框，`CMCC_API_KEY` 仍走 Worker Secret。

## 四、验证

- `npx tsc --noEmit`：通过，无输出。
- `pnpm build`（next build）：通过，路由表完整，含 `/api/cmcc/*`、`/api/weixin/*`。
- `next lint --dir workers --dir lib/weixin`：新增文件无告警；两条告警均为改动前既有（`service-gateway.ts` 未用参数、`workers/index.ts` 的 ts-ignore）。
- 行为等价对拍（临时脚手架，未入库）：把旧文件与新模块分别转译成 ESM，用同一套 DO 运行时桩（storage/waitUntil/blockConcurrencyWhile/FakeWebSocket/单一 fetch）跑同一批场景，逐项比对输出。
  - CMCC DO：30 个场景，覆盖未配置 key 的 `/health`、`/connect` 500、`/api/recipient` 有/无接收人、`/api/inbox` 三种 limit、`/push` GET/POST 空体 400、无接收人 500、`/api/media/send` 400/500、`/api/media/upload-send` 缺 file 与成功、404 兜底；带 key 时握手帧、`auth_ok` 后 `/health`、入站消息落库与 `/api/inbox`/`/api/recipient` 反映、`ping`→`pong` 回帧、文本与媒体发送帧、上传后发送、`close` 后状态与 alarm。除时间戳与 `msg_*` 随机 id 掩码外**逐字节一致**，storage key 集合一致。
  - 个人微信：28 个场景，覆盖 `sendText` 成功/上游 `ret=-2`/缺 context/缺 token/非法 baseUrl/超时，`pollUpdates` 成功/空 msgs/`ret≠0`/msgs 非数组/buf 非法/HTTP 失败，`startQrLogin` 成功/HTTP 失败/体非法/超时，`pollQrLogin` 各状态、验证码、redirect 与非法 redirect host、confirmed 缺字段、非法 qrcode，ticket 签发与验签往返、过期、错用户、篡改、缺 AUTH_SECRET，`normalizeBaseUrl` 7 种输入。输出**完全一致**（含实际请求 URL、method、headers、body）。
- 未做的验证：未部署、未连线上、未跑 wrangler dev、未配真 key。线上复验（`/`、`/login`、`/status`、`/channels`、`/endpoints` 跳转、CMCC 未配置提示、微信 poll/test 响应、cron 5 分钟兜底）留给合 main 与部署后的完成检查。

## 五、范围声明

- 本次只推进到分支推送，未合 PR、未部署。
- D1 表结构与迁移文件未改，生产数据未接触，密钥未读取。
- 工作树 `node_modules` 为指向 `/data/workspace/edgepush/node_modules` 的软链，未重装依赖。

DONE
