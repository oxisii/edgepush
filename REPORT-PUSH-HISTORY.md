# REPORT-PUSH-HISTORY

## 功能

推送历史（审计）：每次推送在共用发送层 `lib/push.ts`（`sendToChannels`）记一条，覆盖全部来源——推送接口（HTTP POST /api/push/:id、Opush GET /api/opush/:key、Opush 短地址 GET /:key/:title/:body）、MCP send_push、追踪、监控告警（含心跳超时）、定时推送、Webhook 集成、通道测试。

字段：时间、来源类型与来源标识（接口名 / MCP 密钥名（权限类）/ 追踪名 / 监控名 / 定时推送名 / 集成名 / 通道测试）、标题完整存、正文前 100 字摘要、逐通道结果（通道名、成败、错误信息）；外部推送（接口、MCP、集成、通道测试）另记 CF-Connecting-IP 与 User-Agent。写入 best-effort（try/catch 只打日志），不阻塞、不改变推送返回。

## 改动

- `drizzle/0020_slippery_anita_blake.sql`：新建 `push_history` 表（user_id/source_type/source_label/title/summary/ok/channels JSON/ip/user_agent/created_at + 索引）与 `app_settings` 表（key/value，存保留天数，key=`push_history_retention_days`，默认 30）。
- `lib/db/schema/push-history.ts`、`lib/push-history.ts`：schema、摘要截断、`recordPushHistory`、保留天数读写、`cleanupExpiredPushHistory`（只删过期）、`listPushHistory`（来源/通道/成败筛选 + 限条数）、`clearPushHistory`。
- `lib/push.ts`：`sendToChannels/sendToEndpoint/pushToEndpointId/pushToTarget` 增加可选 `source` 参数，统一在 `sendToChannels` 记录；接口来源自动带上接口名与 endpoint userId。
- 各来源调用点传来源：三个推送接口路由（带 IP/UA）、`lib/mcp/tools.ts` send_push（密钥名+权限类，MCP 上下文新增 keyName/ip/userAgent，由 `app/mcp/route.ts` 注入请求头）、run_schedule、`lib/monitors/run.ts`（监控/心跳/定时）、`lib/following/run.ts`、`lib/integrations/dispatch.ts`（集成名+IP/UA）、通道测试路由（直接调 `recordPushHistory`）。
- `workers/index.ts`：现有 `*/5 * * * *` cron 内加 `cleanupExpiredPushHistory`，不新增触发器，只删过期历史。
- API：`GET/DELETE /api/push-history`（筛选 sourceType/channel/ok/limit；清空走 DELETE）、`GET/POST /api/settings`（保留天数）。
- UI：侧栏「推送」组加「推送历史」页（/push-history，时间倒序、三筛选、点行看详情含逐通道/IP/UA，右上角「清空历史」带确认）；用户菜单加「系统设置」入口（/settings，保留天数表单，主按钮右上角）；middleware 放行新前缀。移动端表格进横向滚动容器、次要信息截断，深色沿用现有 data-mode 样式。
- MCP：full 档新增 `list_push_history`（sourceType/ok/limit 筛选，返回不含任何 secret）；push 档不注册。
- `tests/push-history.test.ts`：摘要截断、best-effort、保留天数、清理 cutoff、筛选共 12 例。

## 验收结果

- `tsc --noEmit` 0 错误；`pnpm build` 通过；`vitest run` 12 文件 176 例全过；全新本地 D1 全量迁移（0000–0020）通过，`push_history`/`app_settings` 表存在。
- 本地 dev + 本地 D1 + 本地 echo(webhook) 实测：HTTP 接口推送、Opush GET、Opush 短地址、MCP send_push、通道测试、失败通道推送各产生一条历史；来源标识正确（如 `full密钥（full）`、接口名、`echo` 通道测试）；摘要 100 字截断正确；逐通道结果与错误信息（`fetch failed`）正确；`cf-connecting-ip` + UA 记录正确（本地无 CF 头时手动注入验证为 203.0.113.7）。
- 历史 API 筛选（sourceType/ok/channel）实测正确；DELETE 清空实测生效；未登录访问 /push-history 307 跳登录。
- 保留天数：默认 30，POST 改为 1 后持久化；在真实本地 D1 中插入 10 天前记录，执行 `cleanupExpiredPushHistory` 实测只删过期行（10→9），其余保留；之后恢复 30。
- MCP：full 密钥 tools/list 含 `list_push_history`（42 个工具），可查历史且支持 ok 筛选；push 密钥（4 个工具）不含该工具。
- 页面实测：/push-history、/settings 渲染 200，侧栏含「推送历史」入口；390px 与深色模式走现有响应式 shell 与 data-mode 样式（本环境无浏览器，未做像素级截图，属人工复核项）。

## 备注

- 通道测试不走 `sendToChannels`（避免二次归一化），由测试路由直接调用共用层的 `recordPushHistory` 记录。
- 未合 main、未部署，合并部署由协调员处理。

DONE

## 第二轮：系统任务频率可配（2026-12-11）

### 盘查结论

- 现行节奏（`workers/index.ts` 旧 scheduled handler）：生产触发器 `*/5 * * * *` 一跳，跑监控巡检、个人微信轮询、追踪巡检、推送历史清理，并兜底跑分钟任务（pending 复查 + 心跳到期 + 定时推送）；另有 `* * * * *` 触发器时分钟任务每分钟跑。以生产 `*/5` 为准，各任务默认间隔均为 5 分钟。
- 监控已有单条检查间隔配置：`monitors.interval_minutes`（默认 5 分钟，`runMonitorSweep` 内按单条到期判断）。全局设置只控制监控巡检任务的触发间隔，不覆盖已有单条 `interval_minutes`。
- pending 复查并入「监控检查」任务（同属监控逻辑，随监控间隔走）；个人微信轮询不在设置面开放，固定 5 分钟 cadence（`weixin_poll` last-run 记录）。

### 各任务默认间隔

| 任务 | key | 默认间隔 |
|------|-----|----------|
| 追踪检查 | `following` | 5 分钟 |
| 监控检查 | `monitor` | 5 分钟 |
| 心跳到期扫描 | `heartbeat` | 5 分钟 |
| 定时推送巡检 | `scheduled_push` | 5 分钟 |
| 推送历史清理 | `history_cleanup` | 5 分钟 |

### 改动

- `lib/task-schedule.ts`（新）：cron tick 解析（`CRON_INTERVAL_MINUTES`，合法值为整除 60 的分钟数 1/2/3/4/5/6/10/12/15/20/30/60，非法或未设置回落 5）、触发器表达式（60 分钟为 `0 * * * *`，其余 `*/n * * * *`）、五类任务定义、间隔与上次运行时间读写（复用 `app_settings`，key `task_interval_min.*` / `task_last_run.*`）、到期判断、设置界面档位（下限=实际 tick）。无新迁移。
- `workers/index.ts`：scheduled handler 不再按 cron 表达式分支，每跳读取设置，按各任务上次运行时间判断到期才执行（未到期空轮询跳过），执行后写 `task_last_run`，保存设置后下一跳即生效。
- `app/api/settings/route.ts`：GET/POST 增加 `taskIntervals` 与 `tickIntervalMinutes`，间隔校验不小于实际 tick。
- `app/(console)/settings/`：系统设置页新增「系统任务频率」区块，每类任务下拉档位（下限档标注「（下限）」），并明示「修改触发频率需调整仓库机密 CRON_INTERVAL_MINUTES 并重新部署」。
- `scripts/cron-trigger.ts`（新）+ `scripts/deploy.ts`：部署时按 `CRON_INTERVAL_MINUTES` 生成 wrangler 单触发器写入 `wrangler.jsonc`，非法值回落 5 分钟且日志明示，解析后的 tick 写入 `.env`（`wrangler secret bulk` 注入，Worker 运行时与 Next 侧 `process.env` 均可读）。`main()` 加导入保护便于本地核验。
- `.github/workflows/deploy.yml`：env 传入 `CRON_INTERVAL_MINUTES`（同 RSSHUB 模式）。`env.d.ts` 补类型。README 增变量说明、合法值、重新部署生效与 /settings 任务频率说明。
- 文案：新建定时推送弹窗「每分钟巡检一次，到点即发送。」改为「由系统巡检触发，到点即发送」。

### 验收结果

- `tsc --noEmit` 0 错误；`pnpm build` 通过；`vitest run` 13 文件 190 例全过（新增 `tests/task-schedule.test.ts` 14 例）。
- 全新本地 D1（删空 `.wrangler/state/v3/d1` 后 `wrangler d1 migrations apply --local`）0000–0020 全量通过，21 条迁移记录。
- 部署脚本本地生成配置核对（未真部署）：未设置 → `*/5 * * * *` 且日志明示默认；`=1` → `*/1 * * * *`；`=60` → `0 * * * *`；`=15` → `*/15 * * * *`；`=7` / `=abc` → 回落 `*/5 * * * *` 且日志明示非法；`.env` 注入解析后的 `CRON_INTERVAL_MINUTES`。
- 本地 D1 实测到期逻辑：默认五任务均 5 分钟；`monitor` 间隔改 30 分钟后上次运行 1 分钟前判未到期跳过、31 分钟前判到期执行；无上次运行记录判到期；保存后读取即生效（30 持久化）；tick=60 时间隔被下限截断到 60。
- 设置界面下限随 env 变化：`CRON_INTERVAL_MINUTES=1` 档位 1,5,10…；`=15` 为 15,30,60…；未设置为 5,10,15…。
- 页面桌面与 390px、深色模式沿用现有响应式 shell 与组件（本环境无浏览器，未做像素级核对，属人工复核项）。
- 推送说明：主体提交 929a4fa 已推送到远端 feat/push-history；`.github/workflows/deploy.yml` 改动（本地提交 ea2c725）因当前 gh 凭据缺少 `workflow` scope 被 GitHub 拒收，需用带 workflow scope 的凭据推送或由协调员代推。

DONE
