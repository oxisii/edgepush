# REPORT-MCP-SEND-CHANNEL：MCP send_push 改为直接推通道

## 改动

只改 `lib/mcp/tools.ts`：

- `send_push` 改为直接推通道：参数 `channelIds`（非空数组，可多通道）、`title`（可选）、`text`、可选富格式字段 `msgtype` / `content` / `url` / `mediaType` / `mediaUrl` / `thumbnailUrl` / `mediaFileName` / `mediaSize` / `mediaMimeType`；内部走现有 `sendToChannels` + `lib/message-normalize.ts` 按通道能力降级归一化，逐通道汇总成功/失败（details 含 channelId/channelName/ok/message，不含任何凭据）
- 旧参数 `endpointId` 作废：只传 `endpointId` 或缺 `channelIds` 时在入参校验阶段被拒（Required at channelIds）
- 校验 `channelIds` 全部存在且属于当前账号，不存在的通道显式报错（列出缺失 id），不静默跳过
- push 档工具集改为 4 个：`send_push` / `list_channels` / `list_monitors` / `get_monitor_status`（`list_endpoints` 移到 full 档）
- full 档 `send_push` 同步为推通道版，接口管理工具（create/update/delete/toggle_endpoint 等）不动；引擎验收时 full 档 46 个，rebase 到最新 main 后因并行线已全局清理老接口组（删 5 个接口组工具），full 档为 41 个，push 档仍 4 个
- `list_channels` 沿用现有实现（sanitizeChannel，webhook 只留 origin，无 secret），只是挪到 push 档
- 工具描述更新为直接推通道语义，不再提接口模板
- HTTP 推送入口（`POST /api/push/:id`、Opush 兼容 GET、接口模板逻辑）全部未动

无 D1 迁移，未写生产 D1，未发真实渠道推送。

## 验收结果（本地 dev + 本地 D1 + 本地 echo webhook 通道）

- `tsc --noEmit` 0 错误；`pnpm build` 通过；`vitest run` 全量 164/164 通过（11 文件）
- 本地环境：工作树自有 `.wrangler` 本地 D1（迁移 0000–0018 全部应用）、gitignored 的本地 `wrangler.jsonc` / `.dev.vars`（不入库），`next dev --turbopack` 跑在 3000；本地 python echo 接收器在 `127.0.0.1:4100`，两个 webhook 渠道 `ch_echo1` / `ch_echo2` 指向它；本地种子用户 + push 档 key + full 档 key
- initialize 两档握手成功（serverInfo onpush 0.3.0）
- push key `tools/list` = 4 个：send_push / list_channels / list_monitors / get_monitor_status；full key = 46 个且含 list_endpoints 与 list_channels（rebase 后接口组工具已由 main 清理，协调员复验以 41 个为准）
- push key `list_channels` 返回无 secret/token，webhook 只保留 origin（`http://127.0.0.1:4100/…`）
- `send_push` 单通道与多通道均实际送达：echo 日志收到 `/echo/one`、`/echo/two` 的 POST，正文为归一化后的「标题\n\n正文」，返回逐通道 successCount/failedCount 汇总
- 只传旧 `endpointId` 被校验拒绝（-32602 Required at channelIds）；传不存在的 channelId 报错「推送通道不存在或不属于当前账号：ch_nope」
- full key 的 `send_push` 同样推通道成功送达 echo

## 备注

- 本地 `wrangler.jsonc` 去掉了 `global_fetch_strictly_public` 才能让 workerd 访问 127.0.0.1 echo；该文件 gitignored，不影响仓库与生产配置
- 未合 main、未部署，合并部署由协调员执行

DONE
