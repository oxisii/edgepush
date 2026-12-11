# OnPush MCP 功能补全（full 档 12 个新工具）实施报告

- 分支：`feat/mcp-complete`，基底 `origin/main@78fa166`
- 工作树：`/data/workspace/onpush-mcp-complete`

## 实现内容

只改 `lib/mcp/tools.ts`（+488 行），全部新工具注册在 `if (ctx.tier !== "full") return` 之后，push 档不受影响；无 D1 迁移，无其他文件改动。

### 追踪 Following（8 个）

- `list_followings`：走 `listFollowingsForUser`（`lib/db/queries`），返回 id、名称、类型、来源标识、状态、推送开关、上次检查、所挂通道摘要
- `get_following`：走 `attachFollowingChannels`，详情含最新条目（标题/链接/时间）、通道摘要、是否含预发布、失败计数与最近错误
- `create_following`：复用 `computeFollowingSource` + `fetchInitialItems`（`lib/following/source`）与 POST `/api/followings` 同一套校验与处理：先拉一次记现状（`recordInitialItems`，只记不推），拉取失败不建库；通道校验须为本账号通道；名字不填时按订阅标题派生（`stripPlatformSuffix` 去平台标记）；遗留列 `target_id` 写空串
- `update_following`：与 PATCH `/api/followings/[id]` 同逻辑：改源时先拉新源成功才删已见记录、重记现状、清 etag/lastModified、状态恢复 active、失败计数清零；按存储字段比较源是否变化，源没变（改写法不改源）绝不碰已见记录；`channelIds` 整体替换、`resume` 恢复暂停/失效关注
- `delete_following`：删关注（following_items / following_channels 按外键级联）
- `toggle_following`：翻转 `notify` 推送开关，与 `toggle_endpoint` 同风格
- `run_following`：走 `checkFollowing`（`lib/following/run`），与 `POST /api/followings/[id]/run` 对齐：忽略 30 分钟节流，成功后自动从暂停/失效恢复
- `test_rsshub`：走 `readRsshubConfig` + `testRsshubInstance`，GET `<base>/healthz`，不接受也不返回密钥

### 心跳监控改删（3 个）

- `get_heartbeat` / `update_heartbeat` / `delete_heartbeat`：照 `GET/PATCH/DELETE /api/monitors/heartbeats/[id]` 同款 zod schema 与处理，改 cron 时 `isValidCron` 校验并 `cronNextAfter` 重算下次触发时间

### 状态页（只读 1 个）

- `get_status_page`：直接复用 `getStatusPageData`（`lib/monitors/status.ts`），与 `/status` 完全同口径：活跃监控、总体状态、24h/30d 可用率、进行中故障、30 天故障记录

### 脱敏（铁律落实）

- following 的 `source_url` 含 `?key=` 时去掉 key 查询参数；`source_label` 为用户原样输入（rss 类型的订阅地址可能自带 key），MCP 返回一律套同一脱敏（github 的 `owner/repo`、rsshub 的标识不受影响，原样返回）
- rsshub 关注存的是路由路径，返回即来源标识，完整拉取地址（含 RSSHUB_ACCESS_KEY）不出现在任何返回里
- `test_rsshub` 只返回 ok/status/message，不含密钥与带密钥地址
- 渠道 secret、集成 secret、MCP key 的既有脱敏不动

## 验收结果（本地 dev + 本地 D1，生产数据未动）

- `tsc --noEmit` 0 错误；`pnpm build` 通过（路由表含 `/mcp`）；`vitest run` 11 文件 168 用例全过
- 本地 D1（工作树自有 `.wrangler`，全新应用迁移 0000–0018）；`next dev`（webpack 模式）+ `.dev.vars` 注入 `AUTH_SECRET`，本地 `wrangler.jsonc` 注入 `RSSHUB_BASE_URL` / `RSSHUB_ACCESS_KEY` 指向本地桩实例（gitignore 本地文件，不入库）
- 桩实例为 `/tmp/mcp-stub-server.py`：`GET /healthz` 200、任意路径返回可控条目数的 RSS feed、`POST /hook` 记录 webhook 收到的推送
- initialize 握手成功（serverInfo `onpush 0.3.0`，两档均通）
- push key `tools/list` 仍为 4 个（send_push / list_endpoints / list_monitors / get_monitor_status）；push key 调 `get_following` 返回 Tool not found
- full key `tools/list` = 46 = 34 + 12，12 个新工具全部在列
- 12 个新工具逐个实测调通：
  - `test_rsshub` → `{ok:true,status:200,"连接成功"}`，返回无密钥
  - `create_following`（rsshub/telegram，桩 v=2）→ 建库成功、`initialItemCount: 2`、名字从「Stub Channel - Telegram Channel」派生为「Stub Channel」、`source_url` 为路由路径、webhook 无推送（记现状不推）
  - `get_following` / `list_followings` → 字段齐全，`latestItem` 取自已见记录
  - `update_following` 仅改名 → 本地 D1 核实已见记录仍为 2 条（源没变不碰已见）
  - 桩 v=2→3 后 `run_following` → `{newItems:1, pushed:1}`，webhook 实收推送（含改名后的关注名）
  - `toggle_following` 静音 → 桩 v=3→4 再 `run_following` → `{newItems:1, pushed:0}`（照常记已见、不推送）；再切回恢复
  - `update_following` 改源（stubchan→stubchan2）→ 已见记录删后重记为 4 条（重置现状），hook 日志无新增（只记不推）
  - `update_following` 的 `channelIds` 整体替换 → 详情显示新通道；传不存在通道报「推送通道不存在」
  - rss 类型源 `http://…/feed?key=hunter2` → create/get/list 返回的 `source_url` 与 `source_label` 均为去掉 key 的地址
  - `get_heartbeat` / `update_heartbeat`（改名 + cron `0 */2 * * *` 重算 nextDueAt）/ `delete_heartbeat` 全通；非法 cron 报「cron 表达式非法（需 5 段：分 时 日 月 周）」；删后再 get 报「心跳不存在」
  - `get_status_page` → overall/monitors（含 24h/30d 可用率）/incidents 与 `/status` 同口径
- 错误风格与既有工具一致（isError + 中文短句）

## 备注

- 未做 D1 迁移、未动现有 API 路由与 cron；合 main 与部署由协调员执行
- 真实实例 rss.outtw.com 的拉取待她在控制台确认（本地验证全部走桩）
- 本地测试配套（不入库）：`/tmp/mcp-stub-server.py`（可控 feed + webhook 接收器）；`.env` / `.dev.vars` / `wrangler.jsonc` 均为 gitignore 的本地文件

DONE
