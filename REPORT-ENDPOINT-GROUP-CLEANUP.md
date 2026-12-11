# 报告：老接口组全局清理

基底 origin/main 5ea1033，分支 refactor/remove-endpoint-groups。

## 盘查清单（origin/main grep，排除 drizzle 历史、REPORT-*.md）

| 位置 | 处置 |
| --- | --- |
| `app/api/endpoint-groups/route.ts` | 删除文件 |
| `app/api/endpoint-groups/[id]/route.ts` | 删除文件 |
| `app/api/endpoint-groups/[id]/toggle/route.ts` | 删除文件 |
| `app/api/push-group/[id]/route.ts` | 删除文件 |
| `lib/db/schema/endpoint-groups.ts` | 删除文件（endpoint_groups、endpoint_to_group 两表定义与 relations） |
| `lib/db/schema/index.ts` | 删 `export * from "./endpoint-groups"` |
| `lib/mcp/tools.ts` | 删 5 个接口组工具（list/create/update/delete/toggle_endpoint_group，均在 full 档）与 endpointGroups/endpointToGroup 导入 |
| `lib/push.ts` | 删 `pushToGroupId`、`GroupPushResult`、`pushToTarget` 的 group 分支与相关导入（`inArray`、schema 导入）；`pushToTarget` 签名收窄为 `"endpoint" \| null \| undefined`，返回 `PushResult` |
| `middleware.ts` | 删 `/api/endpoint-groups` 保护项与 matcher 项 |
| `app/(console)/monitors/page.tsx`、`heartbeats/page.tsx`、`schedules/page.tsx`、`integrations/page.tsx` | 删 endpointGroups 导入、组查询、`groups` prop |
| `monitors-manager.tsx`、`heartbeats-manager.tsx`、`schedules-manager.tsx`、`integrations-manager.tsx` | 删「接口组」SelectItem 与 `groups` prop；目标类型只剩接口一种，类型+目标两个选择器合并为单个「推送目标」选择器（monitor/heartbeat 带「不推送」，schedule/integration 直接列接口）；submit 派生 `targetType`；列表「组」标签分支删除 |
| `lib/db/schema/monitors.ts`（2 处）、`schedules.ts`、`integrations.ts` | `target_type` 列枚举删 `group`，收窄为 `["endpoint"]`（sqlite text 无 DDL 差异） |
| `app/api/monitors/route.ts`、`[id]/route.ts`、`heartbeats/route.ts`、`heartbeats/[id]/route.ts`、`schedules/route.ts`、`integrations/route.ts`、`integrations/[id]/route.ts` | target_type zod 枚举删 `group`，收窄为 `z.enum(["endpoint"])` |
| `lib/mcp/tools.ts` 内 7 个 schema + 7 个 inputSchema | 同上收窄 |
| `README.md` | 删「接口组：`POST /api/push-group/:groupId`」一行 |
| drizzle 历史迁移与快照、REPORT-*.md | 未动（按要求） |
| `endpoints.channelId` 保留列、`/api/push/:id` 入口 | 未动（不在范围） |

Bark/Opush/CloudMail 渠道的 `group` 消息字段与接口组无关，保留原样。

## 迁移

- 新增 `drizzle/0019_drop_endpoint_groups.sql`：仅 `DROP TABLE endpoint_groups`、`DROP TABLE endpoint_to_group` 两条语句，不动其他数据
- `drizzle/meta/_journal.json` 与 `drizzle/meta/0019_snapshot.json` 由 drizzle-kit generate 产出（迁移文件按仓库惯例改为描述性 tag）
- schema 枚举收窄不产生 DDL（sqlite text 列，快照不存枚举），已核实迁移 SQL 只含两条 DROP

## 验证

- 全仓 grep（排除 drizzle 历史、REPORT-*.md、node_modules）无 endpoint-group / endpointGroup / push-group / 接口组 残留
- `tsc --noEmit`：0 错误
- `pnpm build`：通过，构建路由表已无 /api/endpoint-groups 与 /api/push-group
- `pnpm test`（vitest 全量）：11 个文件 / 164 项全通过
- 全新本地 D1（wrangler --local，删旧 state 后）全量 0000–0019 迁移应用通过；`sqlite_master` 无 `endpoint_groups`、`endpoint_to_group`
- 本地 dev 实测（OpenNext preview + next dev 带 Cloudflare bindings，本地 D1 插测试用户/凭据登录）：
  - `/api/endpoint-groups`、`/api/endpoint-groups/:id`、`/api/endpoint-groups/:id/toggle`、`/api/push-group/:id` 全部 404
  - 监控/心跳/定时/集成四页登录后 200，页面与 client 编译产物均无「接口组」与 `value="group"` 选项，RSC payload 无 `groups` prop
  - MCP full 档 `tools/list`：41 个工具（= 合并时 main 的 46 − 5），无任何 `*_endpoint_group` 工具
- preview 下 middleware 解不了会话（console 页 307）为已知环境怪癖（见 REPORT-FOLLOWING-EDIT.md、REPORT-RENAME-ONPUSH.md），与本次改动无关，已登录分支在 next dev 下实测

## 环境说明

- node_modules 符号链接使 OpenNext/esbuild 构建失败（sharp .node 解析），已按预案改用 `cp -al` 硬链接克隆（gitignored，不影响提交），克隆后磁盘占用几乎不变
- 验证用未跟踪文件（均 gitignored，不提交）：`wrangler.jsonc`、`.dev.vars`（从主 checkout 复制）、`.env.local`（空）
- 未向生产 D1 写任何数据，未发真实渠道推送；本地 D1 的测试用户/测试 MCP key 仅在本地 .wrangler state

DONE
