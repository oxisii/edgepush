# OnPush 零回归减法清理报告

基线 origin/main 1a0e5e8 → chore/code-cleanup，两个提交：`92cd8a9`（死代码与未用导出、依赖）、`79c7a4e`（去重、拆分、状态机）及收尾修正。

## 总账

| 指标 | 基线 | 清理后 | 变化 |
|---|---|---|---|
| 源码行数（app+components+lib+workers） | 24101 | 24227 | +126 |
| 测试数（vitest） | 226 | 241 | +15（新增，0 删除） |
| package.json 依赖 | 29 | 28 | −1（next-themes） |
| 代码提交 diff | — | — | +4033 / −3644 |

说明：本轮共删除约 2700 行重复实现与死代码；拆分过长文件与状态机显式化按其性质回加约 2830 行模块结构（import 头、函数签名、编排器、props 管道），净 +126 行。减法体现在：42 个工具的 1465 行上帝文件不复存在、三个 350–620 行组件各归其位、重复实现全部收敛到单点共享层、死代码与死依赖清零。

## 一、死代码与未用导出（27 文件，+14/−291）

| 项 | 位置 | 增减 |
|---|---|---|
| 删 31 个零引用导出（19 个 schema 推断类型、selectChannelSchema/selectEndpointSchema 及 drizzle-zod import 收窄、MonitorStatus、AuthSchema、toggleEndpointStatus、getResolvedCronIntervalMinutes、auth 的 signIn/signOut 解构、QQ_SANDBOX_API_BASE、QQ_INTENT_GROUP_AND_C2C、CLOUDMAIL_WEBHOOK_BODY_FIELDS、OP_HEARTBEAT/OP_RESUME 等） | lib/db/schema/*、lib/services、lib/auth、lib/validation、lib/qq、workers/do/qq/protocol | 约 −70 |
| 删 3 个零引用组件文件 | components/ui/card.tsx（75）、components/site-header.tsx（55）、components/shell/spinner.tsx（13） | −143 |
| 删 lib/utils.ts 死函数 fetchWithTimeout、generateExampleBody（与 lib/generator.ts 重复实现，均零引用） | lib/utils.ts | −41 |
| 删 FeishuChannel 与基类逐字重复的 getLabel/getTemplates | lib/channels/feishu.ts | −9 |
| scripts/cron-trigger.ts 重复实现改为复用 lib/task-schedule | scripts/cron-trigger.ts | −12 |
| 删死依赖 next-themes（全仓零 import，主题由 theme-mode.tsx 自实现），package.json 与 pnpm-lock 同步 | package.json、pnpm-lock.yaml | −15 |
| 删 mcp-keys page 未用 import、tests 未用 import 与 prefer-const | app、tests | −4 |

## 二、重复实现收敛（等价重构）

### workers 双 DO 网关（17 文件，+274/−268，新增共享层 159 行）
| 项 | 内容 |
|---|---|
| workers/do/shared.ts（116 行，新建） | trimText/isRecord 收敛；createRecipientResolver 工厂（错误文案逐字保留）；inboxResponse；routeNotFound/routeError；pushOutcomeResponse（status 参数化 sent/ws_written）；appendInbox |
| workers/do/ws-utils.ts（43 行，新建） | WS upgrade URL 转换、事件三连挂载、closeWs |
| 各连接层 | singleFlightConnect；QQ withTokenRetry（401/40100/40101 强刷重试收敛） |
| service-gateway.ts | gatewayRuntime/gatewayHostBindings helper，双网关构造收敛 |
| 「已加入待发队列…」文案 | 硬编码 4 处 → send-queue.ts 单常量 |
| cmcc /api/recipient | 手写 fallback 链改复用 resolveRecipient（行为漂移修正，逐分支等价） |

### 渠道实现（12 文件，+158/−189，新增共享 70 行）
| 项 | 内容 |
|---|---|
| lib/channels/sign.ts（21 行，新建） | 钉钉/飞书签名同算法收敛，固定输入输出逐字节比对一致 |
| lib/channels/shared.ts（49 行，新建） | requireWebhook（文案逐字参数化）、MAX_TEXT=4000、extractTrimmedText/mergeTitleText、pushSuccessResponse、模板字段 builder |
| qq/cmcc 网关错误转译 | createGatewayErrorThrower 工厂，敏感词转译文案逐字保留 |

### app/api 路由样板（33 文件，+196/−308）
| 项 | 内容 |
|---|---|
| lib/api-auth.ts | requireUser（401 JSON 逐字 `{error:"未授权访问"}`）、requireChannelUser（`{ok:false,error:"unauthorized"}`）、zodErrorResponse；41 处两行样板收敛 |
| lib/db/queries.ts | loadOwnedChannel：8 处「auth→channelId 校验→findFirst(id+userId)→404 channel_not_found」五连样板收敛 |
| lib/opush.ts | handleOpushPush：两个 opush 兼容入口的 30 行同构 handle 收敛 |
| lib/utils.ts | errorText：8 处 catch 兜底 `instanceof Error` 三元收敛，fallback 文案逐字保留 |
| qq/cmcc status、connect 四路由 | 共享加载段，configured 判断与默认 payload 参数化 |

### MCP 层（13 文件，+1588/−1460，见拆分）
ok/fail/zodFail、脱敏（maskUrl/sanitizeChannel/sanitizeIntegration/sanitizeFollowing*）、McpContext/buildMcpContext 从上帝文件抽出为共享模块，脱敏逻辑零变化。

## 三、过长文件拆分

| 文件 | 前 | 后 |
|---|---|---|
| lib/mcp/tools.ts | 1465 行单文件、registerTools 单函数 1165 行 | tools.ts 29 行编排器 + tool-result 19 + context 27 + sanitize 88 + tools/ 10 个域文件（push/channels/monitors/endpoints/heartbeats/schedules/integrations/followings/misc，最大 339） |
| app/(console)/following/following-manager.tsx | 622 行 | manager 159 编排器 + following-form-dialog 357 + following-table 123 + following-form-values 69 |
| app/(console)/mcp-keys/mcp-keys-manager.tsx | 452 行 | manager 246 + mcp-keys-dialogs 249 + mcp-keys-table 142 |
| lib/monitors/run.ts | 357 行 | run 196 + expiry 117（证书/域名到期检查归位）+ heartbeats 76 + notify 23 + lib/schedules/run 46（runScheduledPushes 域错位修正） |
| lib/monitors/checks.ts | 312 行 | 258 行（到期函数移入 expiry.ts） |

MCP 工具注册顺序与 tier 门逐位保持（实测 full 档 42 个工具名称顺序与拆分前完全一致，push 档 4 个只读工具门不变）。

## 四、状态机显式化

| 项 | 内容 |
|---|---|
| lib/monitors recordCheck | 嵌套 if/else 改 MonitorTransition 显式转移表（8 条转移覆盖 pending/down/up/unknown × ok/fail），先补 15 个特征测试再重构，tests/monitors-recordcheck.test.ts（+288 行），通知文案与 incident 开闭逐字等价 |
| following-manager 对话框 | open:boolean + editing|null → `FollowingDialogState = closed / create / edit{following}` |
| mcp-keys-manager 对话框 | 5 组布尔标志 → `McpKeyDialogState = closed / create / rename{item} / tier{item} / reset{item} / reveal{rawKey}` |

## 五、验证

- `npx tsc --noEmit`：0 错误
- `pnpm build`：通过
- `npx vitest run`：17 文件 241 测试全过（基线 226 全保留，新增 15，删 0）
- eslint 源码目录：0 error（遗留 warning 均为基线已有：@ts-ignore 为构建期生成文件功能性保留、_id/_type 故意解构丢弃、useCallback deps 基线既有）
- 本地 dev 冒烟（next dev + 本地 miniflare D1，未触碰生产 D1，未发真实渠道推送）：
  - /login 200 登录表单正常；/status 200 状态页正常
  - 登录后 /endpoints、/following、/push-history 及其余 6 个 console 页全部 200 且内容渲染正常（空态文案、RSSHub 徽章、测试连接按钮等在位）
  - 未登录访问 console 页 307 → /login?callbackUrl=... 不变
  - /bark/ping 200 `{"code":200,"message":"pong"}`；/bark/healthz 200 `{"code":200,"message":"ok"}`
  - MCP 无效 key 401 `{"error":"unauthorized"}`、无 key 401，行为不变
  - opush 两个兼容入口对无效 key 均返回 404 `{"code":404,"message":"推送接口不存在"}`

## 六、明确不做（含原因）

| 项 | 原因 |
|---|---|
| 9 处纯文本 `new NextResponse("Unauthorized", 401)` 改 JSON | 响应体变化疑似 API 契约变化，保持原样 |
| 渠道 postJson 样板全量收敛 | 各渠道错误解析不同构，强统一有回归风险，仅收敛完全同构部分 |
| 渠道 console.log 调试日志 | 日志内容属可观察行为，不动 |
| weixin poll 写库时机统一 | 无条件写 vs changed 才写非等价，保留差异 |
| qq parseGatewayFrame 与 cmcc parseFrame 合并 | Blob 分支行为不同，伪重复 |
| workers/index.ts @ts-ignore 改 @ts-expect-error | OpenNext 构建期生成文件场景下 ts-expect-error 反而会炸，功能性保留 |

## 安全声明

鉴权（requireUser/requireChannelUser/MCP key 401）、密钥校验、脱敏（maskUrl/sanitize*、secret 掩码、MCP 输出不含凭据）、SSRF/出站纪律相关代码全部为逐字等价重构，无任何弱化；401/404 响应体逐字节保持。无数据库迁移，无 API 契约变化，无用户可见文案变化。

DONE
