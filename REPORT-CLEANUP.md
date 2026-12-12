# OnPush 零回归减法清理报告（第二轮）

基线 origin/main 60c2524（含全部安全修复）→ fix/security-audit，单提交。上一轮清理（chore/code-cleanup，见 git 历史）已覆盖 requireUser/requireChannelUser/zodErrorResponse、loadOwnedChannel、handleOpushPush、errorText、channels/sign、channels/shared、workers/do/shared 等收敛，本轮全部未重复触碰。

## 总账

| 指标 | 基线 | 清理后 | 变化 |
|---|---|---|---|
| 源码行数（app+components+lib+workers） | 32761 | 32451 | −310 |
| 代码 diff（不含 drizzle 生成快照） | — | — | +636 / −940 |
| 测试（vitest） | 61 文件 / 712 用例 | 61 文件 / 712 用例 | 零改动、零删除、全过 |
| tsc --noEmit | 0 错误 | 0 错误 | — |
| pnpm build（next build） | 通过 | 通过 | — |

## 一、死代码与零引用导出

| 项 | 位置 | 说明 |
|---|---|---|
| 删 12 个零引用符号 | task-schedule（3 个 *_POLL_TASK_KEY）、schema/channel-key-bindings（ChannelKeyBinding 类型）、commands/binding（deleteChannelKeyBinding/deleteBindingsByMcpKey）、profile-service（findBoundGithubAccount）、timezone（getActiveTimezone）、keyline-icons（GitBranch/Rocket/Wallet/Shield 4 个图标组件）、workers/do/qq/protocol（QqInboundMessage）、schema/followings（followingsRelations） | 全仓 grep 验证零引用；endpoints/endpointChannels/followingChannels 三组 Relations 因 `with: { channel: true }` 实际在用而保留 |
| 139 个仅本文件使用的导出去掉 export | lib、workers、components、app 全域 | 逐符号经全仓单文件引用验证；框架约定出口（middleware、viewport、GET/POST/PUT 路由导出、Durable Object 类 CmccGateway/QqGateway）不受影响 |
| 删 5 处遗留死 import 与死参数 | owner.ts（users）、commands/execute.ts（isOwnerUser）、api/mcp-keys/bindings/route.ts（channelKeyBindings/mcpKeys）、channel-table（chipToneClass）、endpoint-dialog（DialogDescription）、schedules/run（backoffDelayMs 的 now 形参）、auth.ts（signIn 未用的 user） | eslint 基线既有 warning 一并清零（@ts-ignore 与 _id/_type 故意丢弃项按上一轮结论保留） |

## 二、遗留路由与遗留表

| 项 | 处置 |
|---|---|
| `app/api/monitors/[id]/checks/route.ts`（25 行） | 删除。UI 取检查记录走 status 面板与 db 直查，全仓零调用 |
| `app/api/weixin/channels/[channelId]/test/route.ts`（55 行） | 删除。已被通用 `/api/channels/:id/test`（含 weixin 专属 409/会话清理分支）取代，全仓零调用 |
| `rsshub_settings` 遗留表 | 删 lib/db/schema/rsshub-settings.ts 与 index 导出；新增迁移 drizzle/0026_drop_rsshub_settings.sql（DROP TABLE）。仅生成迁移文件，未对任何 D1（含本地与生产）执行 |
| 保留项 | `endpoints/[endpointId]/toggle` 路由（tests/security-sessions.test.ts 撤销会话回归用例在用，安全测试面不动）；`monitors/run`、`schedules/run`（owner 调试端点，属 REPORT-SECURITY-FIX 审计面）；`followings.targetId` 遗留列（queries.ts/push.ts 仍作迁移前数据兜底在用） |

## 三、重复实现收敛（等价重构，新增共享层 4 文件）

| 共享层 | 收敛点 | 收益 |
|---|---|---|
| lib/gateway-client.ts（createGatewayClient：bindingOf/applyAuth/fetchGateway/pushJson） | qq/cmcc 双网关客户端 stub 定位、绑定缺失报错、鉴权头注入、POST JSON 收敛；导出签名与错误文案（“QQ_GATEWAY/CMCC_GATEWAY Durable Object 绑定不存在…”）逐字保留 | −42 行 |
| lib/gateway-poll.ts（pollShortConnectChannels） | qq/cmcc 短连轮询循环：列表查询、未配置跳过、short-connect、/api/recipient 兜底、processInboundText、flushMutedStash、逐通道 catch 全部同构；`[qq_poll]`/`[cmcc_poll]` 日志逐字参数化 | −55 行 |
| lib/db/queries.ts 新增 loadRequestChannel | 8 个渠道域路由（qq/status、qq/bot-info、qq/connect、cmcc/status、cmcc/connect、telegram webhook status/setup/delete）的 channelId 提取 + `channel_id_missing` 400 + loadOwnedChannel 样板收敛；searchParams/body/类型过滤参数化，404/400 响应体逐字不变 | −48 行 |
| lib/services/crud.ts（createResource/updateResource/deleteResource） | channels/endpoints 两组 create/update/delete 三连样板；「创建失败/更新失败/删除失败」文案逐字保留 | −24 行 |
| components/confirm-delete-dialog.tsx + lib/utils matchesKeywords | channel-table/endpoint-table 的删除确认 AlertDialog（逐字节同构）与关键词过滤逻辑；描述文案按渠道/接口名参数化 | −60 行 |
| components/shell/empty-screen.tsx 新增 EmptyPanel | 6 个 manager 空态 + status 页 2 处空态 div | −14 行 |
| lib/channels/shared.ts 新增 postChannelJson | telegram/wecom/discord/feishu/bark 五处 outboundFetch POST-JSON + 非 2xx 抛错收敛；各平台错误提取（description/errmsg/text/msg）与「X 消息推送失败: …」文案逐字保留；dingtalk/wecom-app 为 errcode 语义非同构，不动 | −30 行 |
| monitors/checks 导出 withResponseTimeout 供 expiry.ts 复用 | crt.sh/RDAP 两处 10s AbortController 内联副本 | −6 行 |

## 四、冗余文案删除（无任何测试断言依赖，tests/ 不 import 组件）

- 11 处用户可见文案句尾句号删净（页面副标题、表单提示、微信会话提示、cloudmail 示例正文、layout metadata 描述等）；lib/commands/context.ts 的 AI prompt 非用户可见，不动
- 9 处冗余文案精简：integrations/heartbeats 页面副标题重复句、QQ 绑定窗口提示重复「断开」、加好友 InfoHint 与可见行重复句、channel/endpoint 空态描述、endpoint-dialog 无信息量 DialogDescription（整块删除）、telegram 测试推送提示、weixin 保存 toast
- 6 个工具栏按钮统一为最短名词「新建」（新建定时推送/新建监控/新建心跳/新建集成/新建追踪/创建密钥）；对话框标题保留上下文不动
- TIER_LABELS 双重定义收敛为 mcp-keys-table 单点导出

## 五、明确不做

| 项 | 原因 |
|---|---|
| tests/ 中 11 份 collectParams 合并 | 各副本语义有差（数组递归、原始值收集、Param 数组值跳过），合并会改变部分安全测试的参数收集结果，风险大于收益 |
| manager CRUD hook 化、qq/cmcc status/connect 路由全量收敛、owned() 行加载器泛型化、dialog onSubmit 收敛、api-auth 测试 mock 共享化 | 收敛后状态更新顺序/响应体/泛型签名存在行为漂移风险，本轮不做 |
| 渠道调试 console.log | 日志内容属可观察行为 |
| followings.targetId 列与读写兜底 | 迁移前老数据仍在用，删列需数据迁移，超出本轮零回归口径 |

## 六、验证

- `npx tsc --noEmit`：0 错误
- `npx vitest run`：61 文件 712 用例全过（含 security-owner / sessions / bind-hardening / endpoint-tenant / target-ownership / webhook-replay / sentry-token / rate-limit / rss-credentials / muted-stash / no-store / following-edit / schedules / status-page 全部安全回归测试，测试文件零改动）
- `npx next build`：通过，路由表与基线一致（仅少两个已删调试路由的注册项）
- eslint：0 error（仅剩基线既有的 @ts-ignore 功能性保留与 _id/_type 故意丢弃 warning）

## 安全声明

所有者权限、会话撤销、PBKDF2、出站策略（validateOutboundPlatformUrl 调用点一个不少）、限流、脱敏、租户隔离、重定向剥离凭据等安全逻辑与全部安全回归测试原样保留并全过；401/404/400 响应体逐字节保持；无 API 契约变化；唯一数据库变更是删除已无代码读写的遗留表 rsshub_settings 的迁移文件（未执行）。用户可见文案仅做句号与冗余删减，功能入口零删除。

CLEANUP DONE
