# OnPush MCP 服务器 v1 实施报告

- 分支：`feat/onpush-mcp-v1`（已推送远端，commit `a3df994`），基底 `origin/main@ba68269`
- 工作树：`/data/workspace/onpush-mcp-v1`

## 实现内容

- **传输**：`POST /mcp`（`app/mcp/route.ts`），官方 SDK `@modelcontextprotocol/sdk@1.32.2` 的 `WebStandardStreamableHTTPServerTransport`，无状态模式（`sessionIdGenerator: undefined`，`enableJsonResponse: true`，无 SSE 会话），Web 标准 API 实现，可直接跑 Cloudflare Workers / OpenNext。GET/DELETE 返回 405。
- **鉴权**：`Authorization: Bearer <key>`，D1 新表 `mcp_keys`（迁移 `drizzle/0013_sleepy_storm.sql`，经 `drizzle-kit generate` 生成，列为 id/name/key_hash/tier/enabled/created_at），只存 SHA-256，原始 key 形如 `opm_…` 只在创建时返回一次。未知或停用 key 返回 401。
- **权限隔离**：按 key tier 过滤注册的工具。push 只注册 4 个第一类工具，full 注册全部 34 个；push 会话调用第二类工具返回 "Tool not found"，工具名与描述均不泄露。
- **第一类工具**：`send_push`（走 `lib/push.ts` 的 `sendToEndpoint`，与 `POST /api/push/:id` 同一路径；接口标识支持 id 或名称）、`list_endpoints`、`list_monitors`、`get_monitor_status`（含可用率、最近检查、最近记录、进行中故障）。
- **第二类工具**：接口 CRUD + toggle、接口分组 CRUD + toggle、渠道 list/create/update/delete/test、监控 create/update/delete/run、心跳 list/create、定时 list/create/update(cancel)/delete/run、集成 list/create/update/delete。输入校验复用 `insertEndpointSchema` / `insertChannelSchema` 及各 API 路由同款 zod schema；发送/检查复用 `lib/push.ts`、`lib/monitors/checks.ts`、`lib/channels`。
- **脱敏**：渠道返回去掉 secret/botToken/config，webhook 只保留 origin；集成 secret 只显示前 6 位（与面板一致）。
- **管理界面**：`/mcp-keys`（侧栏「系统 → MCP 密钥」），创建/列表（掩码）/停启/删除，创建时弹窗展示一次原始 key；API 为 `/api/mcp-keys` 与 `/api/mcp-keys/[id]`（均走 `requireUserId`）。
- **依赖变更**：新增 `@modelcontextprotocol/sdk`；`zod` 3.24.1 → ^3.25.76（SDK peer 要求 `^3.25 || ^4`，v3 API 不变，现有校验器零改动）。
- 现有行为未动：无新增 cron 触发器，推送/渠道/监控/定时逻辑未改。

## 验收结果（本地 dev + 本地 D1，生产数据未动）

- `tsc --noEmit`：0 错误；`pnpm build`：通过，路由表含 `/mcp`、`/mcp-keys`。
- 本地 D1 应用全部迁移（0001–0013）；本地注册测试用户、建 webhook 渠道指向本地 echo（`http://127.0.0.1:3999/hook`，未走 CMCC）。
- curl 与 SDK 官方 Client 两种方式 initialize 握手成功（serverInfo `onpush 0.3.0`）。
- push key `tools/list` = 4 个第一类工具；full key = 34 个全部工具。
- `send_push`（经 SDK 客户端，按接口名 `mcp-test-echo`）成功送达，echo 收到 `{"title":"SDK客户端","text":"via official sdk client"}`。
- full key 经 MCP 完成 create_endpoint → toggle_endpoint → delete_endpoint 闭环；`list_channels` 未泄露任何凭据。
- 无 key / 错误 key / 停用 key 均 401；GET /mcp 为 405；`/login`、`/status` 正常（200/既有重定向行为不变），`/mcp-keys` 页面 200。

## 备注

- `mcp_keys` 按简报列清单未设 user_id，实例为单账号部署，工具数据以库内首个用户为属主；如后续多账号需给 key 加 user_id 列。
- 端点选用 `/mcp` 未遇到 OpenNext 静态处理干扰，无需改 `/api/mcp`。
- 本地 dev 用 webpack 模式（`next dev` 不带 turbopack）绕开 turbopack 对 node_modules 软链的限制，不影响构建与部署。
- 线上复验（`POST /mcp` 握手、两档工具列表、`/login`、`/status`、旧路由）与 PR 合 main、部署 `push.outtw.com` 按触发式流程在引擎结束后由发布侧执行。

DONE
