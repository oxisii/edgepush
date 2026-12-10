# REPORT-OPUSH-PHASE1

## 结果
Phase 1 五项全部实现并通过本地实测；`pnpm build`、`pnpm lint`（无新增 error）、`pnpm run db:migrate-local` 全部通过。

## 改了什么

### a. Opush 兼容推送地址
- `GET/POST/PUT /api/opush/:key`（`app/api/opush/[key]/route.ts`）与顶层 `GET/POST /:key/:title/:body`（`app/[key]/[title]/[body]/route.ts`）。
- KEY 直接复用 endpointId：现有 id 为 16 位 62 进制 nanoid（约 95bit 熵，唯一、够长、不可猜），满足“合适则直接用”的条件，因此**没有新增 push_key 列**，也就不需要动 endpoints 表和 endpoint 详情页（避免与 UI 线撞车）。
- 参数归一化见 `lib/opush.ts`：`title`、`body`（兼容 `content/desp/text/msg`）、`level`、`sound`、`group`、`url`，其余查询参数/表单/JSON 字段全部并入 `body`，供模板 `${body.xxx}` 引用；POST 支持 form 与 JSON。
- 发送复用与 `POST /api/push/:id` 相同的逻辑（抽到 `lib/push.ts`），现有两个推送路由文件未做任何修改。

### b. 监控（`lib/monitors/` + `app/api/monitors/*` + `app/admin/monitors*`）
- 类型：http（状态码+关键字+耗时）、tcp（cloudflare:sockets）、dns（DoH 查值比对）、api（最多 5 步、步间 `${var}` 传值）、心跳（`heartbeats` 表 + cron 表达式，`lib/monitors/cron.ts` 自实现 5 段 cron 解析）。
- 新表：`monitors`、`monitor_checks`、`incidents`、`heartbeats`（迁移 `drizzle/0012_whole_jack_power.sql`，只新增表）。
- 防误报：首次失败进入 `pending`，`pending_recheck_at = now+1min`，每分钟 cron 复查；确认失败转 `down` 并只推一次；恢复推一次并带故障时长；down 期间不重复推。
- 证书/域名到期：https 网站监控每天查一次（crt.sh 证书、RDAP 域名），<30 天各推一次（`cert_warned_at`/`domain_warned_at` 去重）。
- 心跳打卡：`GET /hb/:id`、`GET/POST /api/heartbeat/:id`；到点未打卡推一次，之后每个周期最多一次。
- Cron：`* * * * *` 每分钟跑复查/心跳/定时推送，`*/5 * * * *` 跑完整巡检（`workers/index.ts`，个人微信轮询保持原样挂在 5 分钟 cron 上）。

### c. 公开状态页
- `/status`（`app/status/page.tsx`）免登录：当前状态、24h/30d 可用率（按 `monitor_checks` 统计）、最近检查、30 天内故障记录，沿用现有 shell 的 kumo 朴素样式。

### d. Webhook 集成（`lib/integrations/` + `app/api/integrations/*` + `app/admin/integrations*`）
- 接收端点 `/api/integrations/hook/:provider/:id`（provider = github/vercel/stripe/sentry）。
- 验签：GitHub `X-Hub-Signature-256` HMAC-SHA256、Stripe `Stripe-Signature`（raw body HMAC）、Sentry URL `?token=`、Vercel `Authorization: Bearer`；密钥存在 `integrations.secret`，管理台可轮换。
- 事件映射：GitHub workflow_run 失败/deployment_status/release；Vercel 部署成功/失败；Stripe 新订阅/付款成功/扣款失败/退款；Sentry 新 issue/告警。归一化为统一 body（含 `title/body/event`），可配置集成级消息模板（占位符 `${body.xxx}`），为空时按目标 endpoint 自身 rule 渲染（cloudmail 同款机制）。

### e. 定时推送
- 新表 `scheduled_pushes`；每分钟 cron 到点发送，支持 none/daily；管理台 `/admin/schedules` 新建/查看/取消。

## 实测状态（本地 dev + 本地 D1 + mock webhook 接收器）
1. `pnpm install` 后 `pnpm build` 通过（含 tsc）；`pnpm lint` 无新增 error（仅 2 条未用参数 warning 已清理，另有 1 条存量 warning）。
2. `pnpm run db:migrate-local` 通过，0012 迁移已应用到本地 D1。
3. curl 实测：
   - 回归：`POST /api/push/testendpoint01ab`、`POST /api/push-group/testgroup0001aa` 均成功推到 mock 渠道，行为不变。
   - `GET /api/opush/:key?title=&body=&level=&sound=&group=&url=` → mock 收到 `Opush标题 | 查询参数内容`；`GET /:key/:title/:body`、POST form、POST JSON 均成功；未知 key 返回 404。
   - `/status` 返回 200，页面包含监控名、可用率列、故障记录。
   - GitHub sample payload + 正确 HMAC 签名 → 推送 `workflow_failed`，错误签名 → 401；Stripe `invoice.payment_failed` 带正确签名 → 推送 `payment_failed`；Sentry 带 token → 推送 `issue_created`，错误 token → 401。
   - 定时推送 fireAt 过去 → `POST /api/schedules/run` 后 mock 收到推送，状态变为 `sent`。
   - 监控：`/ok` 巡检 up 无推送；改 `/fail` 后首次巡检进入 pending 不推送，复查确认后 down 且只推一次 `【故障】`；再次巡检不重复；恢复后 up 且只推一次 `【恢复】…故障持续 16 秒`。
   - 心跳：到点未打卡推一次 `【心跳超时】`，重复巡检不重复推，`GET /hb/:id` 打卡后不再推送。
   - 管理台 `/admin/monitors`、`/admin/monitors/heartbeats`、`/admin/schedules`、`/admin/integrations` 均 200；未登录访问 307 跳转登录页。
4. 防撞车：未修改 `components/shell/*`、`components/ui/*`、`app/admin/layout.tsx`、`app/admin/page.tsx`、`app/admin/channels/*`、`app/admin/endpoints/*`、`app/globals.css`、现有 schema 表与现有推送路由；wrangler 只加了 `* * * * *` cron。

## 备注
- 证书到期走 crt.sh、域名到期走 RDAP（Workers 无 peer-cert API），均为尽力而为 + 每天缓存一次；查询失败时静默跳过。
- 本地 dev 下 AUTH_SECRET 需同时注入进程环境变量（.dev.vars 只进 workerd），否则登录会 MissingSecret——属本地环境配置事项，非代码问题。

DONE
