# REPORT：QQ ClawBot 入站改 cron 短连轮询

## 结论

QQ 渠道入站从「webhook 回调」改为与 CMCC 同规格的 cron 短连轮询：默认每 5 分钟短连 QQ 网关一次，取走积压入站消息、执行指令后断开；失败按次数退避、连续失败停损；任务间隔在「系统设置 → 系统任务频率 → QQ 短连」可配；状态与退避在通道面板可见。webhook 端点、DO 内对应入站路由、验签与解析模块、面板回调地址说明全部删除，无残留。绑定窗口流程保持原样。

## 机制

- **调度**：`qq_poll` 进入系统任务体系（`lib/task-schedule.ts` 的 `SCHEDULED_TASKS`、`emptyTaskIntervals`、`setTaskInterval`），默认 5 分钟，受系统触发间隔下限约束；由 `workers/index.ts` 的 scheduled 处理器在本轮 cron 里按 `isTaskDue` 判定后 `waitUntil` 执行。
- **短连**：`lib/qq/poll.ts` 遍历 active 的 QQ 通道，带 AppID/AppSecret 调 DO 的 `POST /short-connect`；DO 侧 `handleShortConnect` 先查退避状态（暂停中直接返回 `paused`，不连网关），再 `ensureConnected()` → 等 `SHORT_CONNECT_DRAIN_WAIT_MS` 收件窗口 → 取走并清空 inbox → 断开。绑定窗口进行中不主动断开连接，交给窗口自己的结束条件。
- **退避停损**：成功清零；失败按 `5 分钟 × 2^(n-1)` 封顶 1 小时，写入 DO 存储；暂停期内不重试，因此不产生无退避的重试。
- **指令**：入站消息按原逻辑走 `processInboundText`（精确指令、AI 识别、只认绑定接收人、限频、历史记录口径不变），回复仍走 `replyViaChannel` 的现有发送路径（QQ 走 REST `/push`，被动回复窗口与 msg_seq 逻辑未动）。
- **绑定**：`POST /api/qq/connect` 仍打开 10 分钟绑定窗口，窗口内首条入站记接收人并断开。
- **状态可见**：DO `/health` 新增 `shortConnect`（failures / pausedUntil / lastSuccessAt / lastError）；`/api/qq/status` 追加 `pollIntervalMinutes` 与短连状态；面板显示「短连轮询 · 每 N 分钟收一次入站（推送走 REST API）」「每 N 分钟一次 · 上次成功 …」，失败时追加「连续失败 N 次，退避至 …」。

## 文件

新增

- `lib/qq/poll.ts`：QQ 短连 cron 任务，取积压入站、执行指令、走现有回复路径。

删除

- `app/api/qq/webhook/route.ts`：无效的 webhook 接收端点。
- `lib/qq/webhook.ts`：Ed25519 验签、C2C 事件解析、被动回复封装。
- `workers/do/qq/inbound.ts` 中的 `handleWebhookC2c`、`workers/do/qq/router.ts` 中的 `/api/inbound/webhook`。

移动

- `workers/do/cmcc/short-connect.ts` → `workers/do/short-connect.ts`：短连状态机由两个渠道共用（纯常量与纯函数，CMCC 只改引用路径）。

改动

- `workers/do/qq/router.ts`：新增 `/short-connect`，`/health` 暴露短连状态。
- `lib/task-schedule.ts` / `workers/index.ts`：`qq_poll` 任务与调度接线。
- `lib/qq/gateway.ts` / `app/api/qq/status/route.ts`：状态类型与状态接口补短连字段、轮询间隔。
- `components/channel-form/qq-fields.tsx`：说明文案改为短连机制（删掉回调地址填法），连接状态与短连状态改成实际机制。
- `workers/do/qq/connection.ts`、`workers/do/qq/protocol.ts`：把「平时完全不连网关」的旧注释改成短连事实。
- 测试：`tests/qq-poll.test.ts`（新增）、`tests/claw-commands.test.ts`、`tests/claw-commands-sim.test.ts`、`tests/task-schedule.test.ts`。

## 验收

- `npx tsc --noEmit`：0 错误。
- `pnpm build`（`next build`）：通过。
- `npx vitest run`：29 个文件、362 个用例全绿；新增用例覆盖短连取指令、退避停损、绑定窗口不断连、绑定接收人校验、`/health` 短连状态、`qq_poll` 任务键。
- 本地模拟入站（临时用例跑完即删，未提交）：DO 短连取走 2 条积压 → 绑定接收人的「帮助」执行为 `help` 并回复 1 条（走 `replyViaChannel` 的 QQ REST 路径），陌生发送方被忽略；连接失败首次 502、failures=1、pausedUntil 在未来，第二次直接 `paused` 且连接尝试次数仍为 1。

```
短连结果: {"ok":true,"count":2}
积压消息: SIM_OPENID_BOUND:帮助, SIM_OPENID_STRANGER:帮助
取走后 inbox: undefined
绑定接收人: SIM_OPENID_BOUND
处理: SIM_OPENID_BOUND => 已执行 help
处理: SIM_OPENID_STRANGER => 未绑定，忽略
回复条数: 1
回复首行: 可用指令：
失败退避: {"status1":502,"failures":1,"pausedUntil":true,"second":true,"connectAttempts":1}
```

- 真浏览器（Chromium 154 headless + CDP，`next dev --turbopack` :3202，登录态为本地 D1 账号，`/api/qq/status` 用本地替身报文喂面板，未触生产数据）：
  - `/tmp/qq-panel-poll.png`：连接状态「短连轮询 · 每 5 分钟收一次入站（推送走 REST API）」，短连轮询行显示「每 5 分钟一次 · 上次成功 …」。
  - `/tmp/qq-panel-poll-backoff.png`：退避态显示「连续失败 2 次，退避至 …」。
  - `/tmp/qq-panel-hint.png`：说明浮窗文案只剩短连机制，`回调`/`webhook` 字样为 0（对浮窗文本做了断言）。
  - 全站搜索 `/api/qq/webhook`、`verifyQqWebhookSignature`、`parseC2cEvent`、`sendQqWebhookReply`、`handleWebhookC2c`：无命中。

## 说明与风险

- 本地 `next dev` 下 DO 绑定不可用（`wrangler` 未导出 `.open-next/worker.js`），面板走本地替身报文；短连与退避的行为由 DO 路由单测与本地模拟覆盖。
- 短连只能收到连接窗口内网关推来的消息。QQ 私聊在两次短连之间是否有网关侧补发取决于腾讯网关行为，本线按「短连接收 + 积压取走」实现，未改变 RPC 语义。
- 工作树基底是 `c3ef271`（简报指定）；`origin/main` 已前进 2 个提交（`37689eb` 系统设置分节布局、`e1ce182` 合 PR #72）。新提交只改 `settings-manager.tsx` 的排版，`SCHEDULED_TASKS` 仍是通用映射，`qq_poll` 合入后会自动出现在「系统任务频率」，本次未 rebase，交协调员合并前处理。
- 本地 `wrangler.jsonc` 与 `.env`（dev 密钥）均被 `.gitignore` 覆盖，未提交；`git status` 干净。
- 未跑真实渠道推送，未写生产 D1。

DONE
