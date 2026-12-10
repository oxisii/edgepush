# OnPush 追踪推送目标改直推通道线报告

分支 `feat/following-push-channels`，基底 34ecd57（含 RSSHub 线），工作树 `/data/workspace/onpush-following-channels`。按简报实现：追踪的推送目标从「接口」改为直接多选「通知通道」，其余追踪逻辑（关注类型、源地址、推送开关、拉取与去重、RSSHub 目标选择）未动。

## 实现

### 数据模型（迁移 `drizzle/0018_mature_drax.sql`）

- 新表 `following_channels`（`following_id`、`channel_id` 复合主键，双外键 cascade，following_id 索引），与接口合并线的 `endpoint_channels` 同形态。
- 迁移内回填两条 `INSERT OR IGNORE`：先按 `followings.target_id` 抄 `endpoint_channels` 的通道；接口没有 `endpoint_channels` 行的再抄 `endpoints.channel_id`（与原 `resolveEndpointChannels` 的取通道优先级一致）。每条老关注至少保留原行为所用的通道，接口挂几条就抄几条。
- `followings.target_id` 列保留不动（回滚用）；新关注写空串，推送一律走 `following_channels`。

### 推送（`lib/push.ts`、`lib/following/run.ts`）

- `push.ts` 新增导出 `sendToChannels(db, channels, message)`：逐通道 `Promise.allSettled`，单通道失败不影响其他；`sendToEndpoint` 改为复用它（接口合并线行为不变）。
- 通道发送沿用原 `sendToChannel`：先过 `message-normalize` 降级（企业微信等拿到 `text.content` = 标题 + 正文，通用 Webhook 回落到 `body` 字段），微信通道的发送前轮询/会话失效清理逻辑原样保留。
- `run.ts`：关注出新条目时，按现有 `buildPushPayload` 的 body（标题、摘要、原文链接）直接发给 `following_channels` 里的每个通道；任一通道成功即记 `pushedAt`（不重复推），单通道失败只落 warn 日志，不计入关注失败计数。通道在条目循环前解析一次。

### 老数据兜底（`lib/db/queries.ts`）

- `resolveFollowingChannels`：`following_channels` 为空且 `target_id` 非空时回退走原接口的通道（迁移未跑/部分失败时的窗口期，行为与旧代码一致）。
- `listFollowingsForUser` / `attachFollowingChannels`：列表接口与页面统一返回每条关注的通道摘要（含老关注兜底）。

### API

- `POST /api/followings`：入参 `channelIds`（数组，至少 1 个，去重后须全部为本用户通道），不再收 `targetId`；创建时写 `following_channels`。
- `PATCH /api/followings/[id]`：`channelIds` 整体替换关联；通道不存在 400。`targetId` 分支移除（MCP 无关注工具，无其他调用方）。
- `GET /api/followings`、`GET/PATCH /api/followings/[id]`：返回体带 `channels` 摘要，供列表徽章与刷新使用。

### 页面（`/following`）

- 新建弹窗：「推送目标接口」下拉删除，改为「推送通道」多选（复选框网格，同接口弹窗样式，通道名 + 类型标签，至少选一个否则创建按钮禁用）；无通道时提示先去「通道」页创建。
- 顶部说明缩到一行：「创建时只记录现状不推送，之后有新内容才推送。」（22 字，520px 弹窗内单行，未折 ⓘ）。
- 列表：新增「通道」列显示通道徽章（kumo-badge，悬停看类型），移动端次要行也显示通道名；类型、源地址、状态、推送开关、操作列不变。
- RSSHub 设置区与三目标（Telegram/X/YouTube）选择未动。

## 验收结果

- `tsc --noEmit`：0 错误。`pnpm vitest run`：98 个测试全过（新增 `tests/following-channels.test.ts` 4 个：追踪 payload 经 message-normalize 到企微/Webhook 的降级形态、双通道均送达、单通道失败隔离）。`pnpm build`：通过。
- 迁移：`wrangler d1 migrations apply edgepush --local --persist-to /tmp/fresh-d1-following-channels` 全新库 0000–0018 全量应用通过；另建库先只应用到 0017、插入老数据（接口 e1 挂 2 通道、接口 e2 仅遗留 channelId、关注 f1→e1 / f2→e2）再应用 0018，回填结果 f1→ch1+ch2、f2→ch2，与原接口推送通道一致。
- 本地 dev（next dev --turbopack，port 3300）+ 本地 D1 + 本地 mock feed（127.0.0.1:4892，RSS + webhook 接收器）实测：
  1. 旧 `targetId` 入参创建返回 400；`channelIds` 空数组返回 400「至少选择一个推送通道」。
  2. 选 2 个通道（好 webhook + 坏 webhook）创建成功：现状 1 条记为已见不推送；feed 出新条目后触发检查，`newItems:1, pushed:1`，好通道收到「【更新】第二条新内容 + 摘要 + 链接」全文，坏通道失败只落 warn，关注状态 active、无 lastError、不进失败计数。
  3. 再建选 2 个好通道的关注：新条目两个通道各收到一份相同内容。
  4. 重复检查：`newItems:0, pushed:0`，去重不变。
  5. 老关注（SQL 插入 target_id 挂接口 + 跑迁移同款回填）：检查推送走到接口原挂通道，两条新条目都送达，内容与改版前形态一致。
  6. `PATCH channelIds` 编辑生效；传不存在的通道 400「推送通道不存在」。
  7. UI：`/following` SSR HTML 中两条关注均渲染通道徽章（kumo-badge）与通道名，「推送目标接口 / 选择接口」字符串 0 次出现；客户端 bundle 中新一行说明存在、旧接口下拉文案不存在。弹窗说明为单行短句（源码保证；未截图目检）。
- 密钥：改动文件与报告中无任何密钥/token/key 原文；通道 secret 列在 API 返回中原样保持掩码处理（未改动该线）。

## 已知限制与缺口

- 弹窗说明「不超过一行」按文案长度（22 字）与弹窗宽度（520px）判定，未做浏览器截图目检；其余 UI 项均有 HTML/bundle 级验证。
- 通用 Webhook 通道收到的是降级后的 `body` 纯文本（原样 POST），不是 JSON——这是 message-normalize 对 webhook 模板的既有降级形态，接口模板线同样如此。
- 线上实发验证需 Roye 合并部署 `push.outtw.com` 后自己建关注确认；本线未做线上实发（本地 mock 已覆盖多通道送达、失败隔离与老关注行为不变）。
- node_modules 符号链接导致 Turbopack 启动失败，已按预案 `cp -al` 硬链接克隆（gitignore 内，不影响提交）。

DONE
