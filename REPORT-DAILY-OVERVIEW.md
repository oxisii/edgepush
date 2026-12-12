# REPORT-DAILY-OVERVIEW：每日摘要改系统日报

分支 `feat/daily-system-overview`，基底 `origin/main` 770c4c7，未合 main、未部署、未动生产 D1。

## 一、实现内容

### 1. 系统日报（替代原每日摘要）
- 系统设置「报告」区：系统日报开关（默认关）、推送时间（默认 09:00）、目标通道多选，与每周报告同规格；`app_settings` 键 `daily_report_enabled/time/channels/last_date`
- 内容为前一个自然日（用户时区 00:00–24:00，窗口 `[start, end)` 两个 UTC 瞬时）概览：推送总数与成败按来源分、监控故障与恢复次数及故障名单（名单上限 10 个，超出注「等 N 个」）、心跳超时次数、追踪新条目数、静默暂存待补发条数（投递时刻仍滞留补发队列的）
- 全空也发一条平安概览（「昨日无推送、无故障、无追踪新条目，一切正常」，末尾无句号）
- 到点按用户时区判定（`isDailyTimeDue`：本地时刻过点且当日未发），`last_date` 记当日 `zoneDateKey`，同一日不重复；标题 `【系统日报】MM/DD`（被报告日）
- 模块 `lib/daily-report.ts`（`getDailyReportConfig` / `dailyWindowUtc` / `collectDailyStats` / `buildDailyReportMessage` / `runDailyReportTask`）

### 2. 追踪攒批摘要移除
- `followings.digest_enabled`、`following_items.digest_queued_at` 列删除；追踪设置「每日摘要」开关下线
- 新条目一律即时推（`followingDeliveryMode` 只剩 `mute`/`immediate`），`CheckResult.queued` 字段移除
- **已攒批未发条目口径**：这些条目在攒批时已记为已见（`following_items` 去重集合），删列后不再推送——即不重复推送已见条目，它们直接静默出队

### 3. 任务体系与标签
- `digest_delivery` 任务保留键名、改标签「系统日报与暂存投递」，行为改为：每轮先 `flushChannelHolds` 补发暂存（原逻辑原样保留），再判日报到点投递；已存的 `task_interval_min.digest_delivery` / `task_last_run.digest_delivery` 设置零回归继续生效
- 历史来源 `digest` 保留：日报推送的 `push_history` 记 `sourceType=digest`、label「系统日报」、`event_type=daily_digest`
- 渠道事件键 `daily_digest` 保留、标签改「系统日报」：已订阅该事件的通道继续收到日报（零回归），渠道表单事件多选、历史页来源标签、每周报告来源标签同步改名
- `lib/digest.ts` 删除，`workers/index.ts` cron 改调 `runDailyReportDelivery`

### 4. MCP 与 API 同步
- `create_following`/`update_following` 的 `digestEnabled` 参数移除，`list_followings`/`get_following` 输出字段与描述同步；追踪 API（新建/编辑）、追踪表单、`sanitizeFollowingRow` 同步
- 设置 API：`digestTime` 移除，新增 `dailyReport`（enabled/time/channelIds，通道归属校验），GET/POST 同步；设置页 `initialDailyReport`

### 5. D1 迁移
`drizzle/0023_opposite_bullseye.sql`：DROP `followings.digest_enabled`、`following_items.digest_queued_at`（含 `following_items_digest_queue_idx` 索引），DELETE 过时的 `app_settings` 行 `digest_time` / `digest_last_date`。迁移随部署管线应用，未碰生产 D1。

## 二、设计取舍与偏离说明
1. **任务键不改名**：`digest_delivery` 键保留只改标签，避免 `app_settings` 里已存的间隔与 last_run 设置变孤儿；「改日报投递」落在行为与标签上
2. **渠道事件键不改名**：`daily_digest` 键保留只改标签，订阅该事件的存量通道不丢订阅；日报消息体 `event: "digest"` 沿用原事件推导链路
3. **日报投递失败也记当日已发**（与每周报告同口径）：sendToChannels 返回 0 成功仅告警，不重试当日，避免轰炸；真实发送失败无既有重试机制，下一日报照常
4. **统计窗口与到点解耦**：窗口永远取「现在的前一个自然日」，即使系统停机错过上午时点，晚触发/次日触发报告的仍是前一自然日；同日内多次触发由 `last_date` 挡住
5. **故障名单**取窗口内 `incidents.started_at` 对应监控名去重，故障未恢复的也进名单（名单按发生记，不按结束记）
6. **推送历史 limit 500 沿用每周报告口径**：窗口内统计从该用户最近 500 条历史里筛，冷启动口径一致

## 三、验证

### 验收自查
- `tsc --noEmit`：0 错误
- `pnpm build`：通过（39/39 页）
- `vitest run`：35 文件 467 用例全过，含新 `tests/daily-report.test.ts`（15 用例：自然日窗口 SGT/NY/本地零点边界、窗口左闭右开统计与故障名单、平安概览无句号、名单截断、配置默认、开关关不读通道、投递模式即时推恢复、暂存补发合成）；`tests/digest.test.ts` 删除；其余套件断言未动全过

### 本地实测（本地 D1 + echo 通道，未发任何真实渠道）
环境：`next dev`（本地 D1，drizzle/ 0000–0023 全量应用）做 API/UI 实测；OpenNext preview（`wrangler dev --test-scheduled`）的 `/__scheduled` 触发 cron。echo = Bark 通道指向本机 `127.0.0.1:18080` 捕获服务（`/tmp/dailytest`，不入库）。
- 日报投递：到点（SGT 22:30 过点）触发，echo 收到 `【系统日报】12/11`：`昨日推送 5 条（成功 4、失败 1）` + 接口推送/监控通知两行 + `监控故障 1 次、恢复 1 次` + `故障名单：站点 A` + `心跳超时 1 次` + `追踪新条目 1 条`；窗口外种子行未计入
- 平安概览：清空昨日数据再触发，收到 `昨日无推送、无故障、无追踪新条目，一切正常`（无句号）
- 到点不重复：同日再触发不重发（任务 5 分钟间隔 + `last_date` 双保险）；`push_history` 记 `digest`/「系统日报」/`daily_digest`
- 追踪即时推恢复：feed 加新条目后触发，echo 即时收到 `【更新】日报条目 C`，`pushed_at` 落库；再触发不重推（已见去重）
- 暂存补发保留：`channel_hold_queue` 种子行触发后合并 `【补发】静默期间 1 条暂存消息` 送出、队列清空
- 设置 API：`POST /api/settings` `dailyReport` 保存/回读正确，通道归属校验生效
- UI 核查（真浏览器，headless Chromium 154 带登录会话，桌面 1280 与 390px）：设置页「报告」区渲染系统日报开关/推送时间/目标通道，「每日摘要」消失，390px 无横向溢出；截图存 `/tmp/dailytest/settings-1280.png`、`settings-390.png`（本地临时产物，不入库）；追踪面板已无每日摘要开关（表单代码与 API 同步移除）

### 环境备注
- 本地临时文件 `.env`/`.dev.vars`/`wrangler.jsonc` 均为 gitignore 内文件，验证后已删除；本地 D1 状态仅在本工作树 `.wrangler/`，未碰生产
- 环境无交互式浏览器，UI 核查用 headless Chromium（CDP 驱动）完成，等价真浏览器渲染引擎，非截图工具伪造

## 四、未覆盖
- 生产 cron 首跑（部署后由协调员观察）
- CMCC/QQ 等网关通道对日报事件的投递未逐通道实测（发送层入口统一过滤，Bark/echo 路径已实测）

DONE
