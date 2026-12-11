# REPORT-GATEWAY-ON-DEMAND

分支 `feat/gateway-on-demand`，基底 `c8f1277`（origin/main，追踪直推通道 PR #40 合入后）。

## 改动概要

两个网关 Durable Object（CMCC 中国移动新消息、QQ 官方机器人）从"唤醒后一直在线"改为"按需连接"：

1. **有推送才连接**：CMCC 在 `/push`、`/api/messages/send`、`/api/media/*` 时才 `ensureConnected`；同一时刻的多条推送共用一次连接，经 `createSendSerializer` 在 DO 内串行化按序写入。QQ 推送始终走官方 HTTP REST（`bots.qq.com`），不经过网关 WebSocket，平时完全不连。
2. **25 秒空闲自动断开**：CMCC 每次连接建立或发出消息后刷新空闲计时（`IDLE_DISCONNECT_MS = 25_000`），超时以 `1000 / idle timeout` 主动关闭；不再续连、不发心跳（心跳逻辑已移除）。
3. **持久化重试队列** (`workers/do/send-queue.ts`)：发送失败先当场重试一次，仍失败写入 DO storage 的 `pendingSends` 队列，由 alarm 驱动分别隔 30 秒、2 分钟、10 分钟各重试一次（`RETRY_DELAYS_MS`），三次都失败标记 `retained` 保留，`/health` 返回 `pendingSends` / `retainedSends`，状态页可见，重启不丢。
4. **QQ 绑定窗口**：`/connect` 改为打开 10 分钟绑定窗口（`BINDING_WINDOW_MS`），窗口内连上网关收一条 `C2C_MESSAGE_CREATE` 即记接收人并立即断开，窗口到时也自动断开；窗口状态与剩余时间在 `/health` 和面板可见。
5. **alarm 不再抛异常**：基类 `ServiceGatewayDO.alarm` 用 `runAlarmSafely` 兜底——自检（处理到期待发队列）出错只记 `lastError`，绝不抛出，之后照常续期 5 分钟 alarm。
6. **面板**：CMCC/QQ 状态文案改为按需连接语义（"按需连接 · 在线（空闲 25 秒后自动断开）" / "未连接（按需）· 上次连接时间"），断开态不再显示为故障；QQ 按钮改为"建立连接（绑定窗口 10 分钟）"并显示窗口剩余时间；两个面板都展示待发/保留队列条数。

## 04:00 连续报错 7 次的额度与根因

- 耗尽的是**网关服务端对同一 API Key 的长连接并发/重连频率额度**：断线后服务端拒绝同一 key 的重复握手，`connectInternal` 抛 "CMCC WebSocket 握手失败"。
- 根因是旧设计：DO 一旦被唤醒就由 alarm 每 5 分钟重连一次维持长连接，断线失败后下一轮 alarm 又被拉起重试，同一错误在几分钟内被反复抛出放大（04:00 那次连续 7 次）。新设计去掉了 alarm 重连路径，断开后只有真实推送才会重新建立连接，失败进入持久化队列按 30s/2min/10min 节奏重试，alarm 自检本身也保证不出异常，同类错误不会再被周期性放大。

## 验收结果

- `tsc --noEmit`：0 错误。
- `pnpm build`：通过。
- `vitest run`：7 文件 117 个测试全部通过，其中新增 `tests/gateway-on-demand.test.ts`（19 个）覆盖：推送触发连接、25 秒空闲断开、新推送刷新空闲计时、并发推送共用一次连接按序发出、失败当场重试 + 30s/2min/10min 持久化队列（fake timers 验证时间表，三次失败后 retained）、队列落 DO 存储重启不丢、alarm 出错不抛异常、QQ 平时不连 / 绑定窗口开-入站记接收人-断开 / 窗口到时断开 / 状态页可见。

## 上线前核对与回退

- 上线前确认生产两个通道的接收人都已固定填好（断开期间入站消息收不到，默认接收人不会被被动更新）。
- QQ 不连网关时推送本身走 REST，不受影响；若实测不行，回退方案为"发之前先连上、发完再断"。
- 回滚：直接退回 `c8f1277` 对应的部署即可，不涉及数据库迁移（未动 D1）。

## 效果预期

两个网关的 DO 用量从每小时约 700 GB-s 降到个位数到十几（降幅 >98%）；CMCC 每次推送大概多等 1–3 秒建立连接，对通知发送无影响。

DONE
