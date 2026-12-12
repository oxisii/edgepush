# REPORT-DIGEST：每日摘要、每周报告、渠道事件订阅与静默时段

分支 `feat/daily-digest-weekly-report`，基底 `origin/main` 995a01a，未合 main、未部署、未动生产 D1。

## 一、实现内容

### 1. 追踪每日摘要
- `followings` 新增 `digest_enabled` 开关（默认关）；追踪设置面板（新建/编辑共用 `FollowingFormDialog`）加「每日摘要」开关，说明折进 ⓘ（不补推历史条目等口径）
- 摘要时间在系统设置全局一份，`app_settings` 键 `digest_time`（默认 09:00，新加坡时间）；到点把每条追踪攒的条目合成一条推到该追踪的通道
- 合成：一条追踪一条消息，标题 `【每日摘要】{追踪名} {n} 条新内容`，正文逐条列标题（有链接带链接），逐条上限 20 条，超出注明「另有 N 条未列出」；无新条目不推
- 静音（推送开关关）期间条目照常记已见、不进摘要队列；摘要开关切换不补推历史条目
- `following_items` 新增 `digest_queued_at` 标记列 + 索引；`checkFollowing` 按「静音 / 摘要攒批 / 即时推」三态处理（`followingDeliveryMode`）

### 2. 每周报告
- 系统设置：开关（默认关）、星期（默认周一）与时间（默认 09:00）、目标通道多选，`app_settings` 键 `weekly_report_enabled/weekday/time/channels/last_date`
- 内容：本周推送总数与成败数（按来源分）、追踪新条目数、监控故障与恢复次数（取 `incidents`）、心跳超时次数；无数据项不显示空行，全部为空不推
- 到点合成一条推到所选通道，标题 `【每周报告】MM/DD ~ MM/DD`

### 3. 渠道事件订阅与静默时段
- 事件分类（`lib/channels/events.ts`）：监控故障、监控恢复、心跳超时、证书到期、追踪更新、每日摘要、每周报告、集成事件、定时推送、接口推送、MCP 推送
- `channels` 新增 `subscribed_events`（JSON 数组，空值=全订阅，老渠道行为不变）、`silent_enabled/silent_start/silent_end`；渠道表单加事件订阅多选与静默时段（起止时间，新加坡时间，可跨午夜），说明折进 ⓘ（含静默会延迟告警的提醒）
- 发送层统一过滤（`sendToChannels`）：未订阅事件不发该渠道（逐通道结果与历史标「未订阅该事件，已跳过」）；静默时段内暂存进新表 `channel_hold_queue`（标「静默时段，已暂存待补发」）；时段结束同渠道合并一条补发（`【补发】静默期间 N 条暂存消息`，逐条列事件与标题）；通道测试永远放行
- 事件类型由消息体 `event` 字段 + 来源类型推导，记录进 `push_history.event_type`

### 4. 共用（cron 任务体系）
- `SCHEDULED_TASKS` 新增 `digest_delivery`（每日摘要与暂存投递）、`weekly_report`（每周报告投递），间隔在系统设置任务频率可配（与原五类同规格），到期才跑、没到期空轮询
- 静默暂存补发并入 `digest_delivery` 任务（简报允许「同类任务或并入」），每轮先补发再判摘要到点
- 推送历史来源类型新增 `digest`、`weekly_report`；历史页标签与 MCP `list_push_history` 枚举同步
- MCP 同步：`create_following`/`update_following`/`list_followings`/`get_following` 加 `digestEnabled`；`create_channel`/`update_channel`/`list_channels` 加事件订阅与静默时段字段

### 5. D1 迁移
`drizzle/0021_cheerful_elektra.sql`：`followings.digest_enabled`、`following_items.digest_queued_at`（+索引）、`channels.subscribed_events/silent_enabled/silent_start/silent_end`、`push_history.event_type`、新表 `channel_hold_queue`。迁移随部署管线应用，未碰生产 D1。

## 二、设计取舍与偏离说明

1. **待发队列选型**：复用 `following_items` 加 `digest_queued_at` 待发标记（简报允许二选一），避免另建表与已见去重状态分裂；新表只用于渠道静默暂存
2. **`push_history.event_type` 新列**：简报只要求来源类型新增两种；心跳超时次数在 `push_history` 里无法与监控通知区分，故补一列记录渠道事件类型，每周报告据此统计（迁移前历史行为空，对应统计偏少，属可接受冷启动）
3. **摘要投递失败口径**：逐通道真实发送失败才保留到下一摘要时点；「未订阅跳过」与「静默暂存」视为已处理并出队（暂存消息由补发任务送出，避免同一条目在补发与下次摘要重复）
4. **补发失败**：暂存行保留、下一轮任务重试；失败不产生任何外发，不构成轰炸；补发在通道静默结束后的下个任务轮送出，节奏受 `digest_delivery` 任务间隔（默认 5 分钟）约束
5. **每周报告统计口径**：按目标通道所属用户的 `userId` 圈定推送历史/追踪/监控数据（本系统按用户隔离数据）；补发、摘要本身也计入推送统计
6. **每周报告数据全空不推**：是「无数据项不显示空行」的自然延伸，空报告没有推送价值
7. **通道测试放行**：测试路由与 MCP `test_channel` 本就直调 `sendChannelMessage` 不经发送层过滤（结构性放行），另在 `resolveChannelSendDecision` 内固化 `test` 旁路，`sendToChannels` 对 `channel_test` 来源强制放行
8. **摘要开关关掉后**：已入队未送出的条目仍会在下一个摘要时点投出（它们是开启期间攒下的承诺投递），开关切换不补推的是历史未入队条目
9. **渠道 PATCH 接口**：沿用既有行为需带全量字段（表单即如此），未改该路由的校验语义

## 三、验证

### 验收自查
- `tsc --noEmit`：0 错误
- `pnpm build`：通过（31/31 页生成）
- `vitest run`：25 个文件 301 用例全过，含新增 `tests/channel-events.test.ts`（事件推导/订阅过滤/静默跨午夜/到点时区/测试放行）、`tests/digest.test.ts`（合成截断/无条目不推/静音不入队/暂存合并）、`tests/weekly-report.test.ts`（统计口径/空行省略）、`tests/push-filter.test.ts`（发送层 skip/hold/attempt 逐通道结果）；`tests/task-schedule.test.ts` 断言同步为七类任务

### 本地实测（本地 D1 + echo 通道，未发任何真实渠道推送）
环境：`next dev`（本地 D1，`drizzle/` 0000–0021 全量应用）做 API/UI 实测；`wrangler dev --test-scheduled` 的 `/__scheduled` 触发 cron 投递。echo 通道 = Bark 类型通道指向本机 `127.0.0.1:18080` 捕获服务（配套 `/tmp/browsertest`、`/tmp/echo-server.log` 均不入库）。
- 摘要开：新条目入队（`digest_queued_at` 落库）不即时推，echo 无请求，`run` 返回 `queued:1, pushed:0`
- 到点（SGT 20:48）`/__scheduled` 触发：合成 `【每日摘要】测试订阅 1 条新内容` 一条；无条目时空轮询无推送无历史
- 摘要关：即时推，echo 收到 `【更新】新条目 D`，`pushed_at` 落库
- 静音：条目记已见、不入队不推（`digest_queued_at` 为空）
- 每周报告：实测收到 `【每周报告】12/05 ~ 12/12`，正文「本周推送 9 条（成功 9、失败 0）」+ 按来源 4 行 +「追踪新条目 9 条」，监控/心跳零值行未显示
- 历史来源标识：`push_history` 出现 `digest`/`weekly_report` 类型与 `event_type`，历史页显示「每日摘要/每周报告」标签与「静默补发·测试订阅」记录
- 未订阅事件：`subscribed_events=["mcp_push"]` 时追踪推送被跳过（echo 无请求，历史标「未订阅该事件，已跳过」）
- 静默时段：新条目暂存（echo 无请求，`channel_hold_queue` 落行，历史标「静默时段，已暂存待补发」）；结束静默后任务合并补发一条：`【补发】静默期间 3 条暂存消息`（追踪更新+每日摘要+每周报告三行），队列清空
- 通道测试：静默时段内、仅订阅其它事件时照常送达 echo
- 到期才跑：任务 5 分钟间隔内重复触发不重跑（实测确认）

### UI 核查（真浏览器，桌面 1280 与 390px）
- 设置页：每日摘要时间、每周报告开关/星期/时间/目标通道、任务频率两项新任务均显示；390px 无横向溢出
- 追踪面板：新建追踪弹窗「每日摘要」开关存在且可切换
- 渠道表单：事件订阅 11 项全选可改、静默时段开关联动起止时间输入；390px 无横向溢出
- 推送历史页：来源标签与筛选项含每日摘要/每周报告；390px 无横向溢出
- 截图存 `/tmp/ui-shots`（本地临时产物，不入库）

### 环境备注
- `wrangler dev`（OpenNext preview 模式）下 middleware 的 `auth()` 无法解出会话（本地构建期 env 内联差异，非本次改动引入）；UI 实测因此在 `next dev` 完成，cron 实测在 `wrangler dev` 完成，两者共用同一本地 D1 状态
- 本地临时文件 `.env`/`.dev.vars`/`wrangler.jsonc` 均为 gitignore 内文件，验证后已删除

## 四、未覆盖
- 生产 cron 首跑（部署后由协调员观察）
- CMCC/QQ 等网关通道的静默/订阅过滤未逐通道实测（过滤在发送层入口统一生效，echo/Bark 路径已实测）

DONE
