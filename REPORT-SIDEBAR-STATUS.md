# OnPush 侧栏去状态页入口 + 接口改名推送接口 报告

## 概要

两项合并做在一条线上，同一工作树、同一分支、同一份报告：

1. 侧栏去掉状态页入口，监控组只剩健康检查、心跳监控、追踪；`/status` 页面与 URL 保留，直接打开照常可用。
2. 用户可见文案里指 endpoints 的「接口」一律改「推送接口」，含接口组相关表述「接口组」→「推送接口组」。

只改导航配置与文案，未动路由、API 字段、D1 表名、代码标识符与注释。改动 22 个文件（+75 / −96）。

- 仓库 `oxisii/onpush`，基底 `origin/main` @ `5be4ef3`。
- 分支 `fix/sidebar-remove-status`，工作树 `/data/workspace/onpush-sidebar-status`。
- 本地提交身份：author 与 committer 均为 `92413270+chuyiyue@users.noreply.github.com`。

## 任务一：侧栏去掉状态页入口

- `components/shell/nav.ts`：删掉 `{ key: "status", label: "状态页", href: "/status", icon: LayerBoxes }`，监控组只剩健康检查 `/monitors`、心跳监控 `/monitors/heartbeats`、追踪 `/following`。推送组与集成组及其顺序未动，`AdminNavItem`/`visibleAdminNav()` 未动。
- 图标清理：`LayerBoxes` 全仓只被这条导航项引用（`grep -rn LayerBoxes` 仅 `nav.ts` 与 `keyline-icons.tsx` 自身），按简报一并从 `components/keyline-icons.tsx` 删除该导出并去掉 `nav.ts` 的导入，不留死代码。其余 15 个图标未动。
- 同步更新了 `nav.ts` 里描述入口数量的注释（nine entries / status page → eight entries），避免配置注释与实现不符。
- `/status` 未改：`app/status/page.tsx` 与路由原样保留。

## 任务二：「接口」改名「推送接口」

### 侧栏与页面

- `components/shell/nav.ts`：`接口` → `推送接口`（href 仍 `/endpoints`）。
- `app/(console)/endpoints/page.tsx`：页面标题 `接口` → `推送接口`。

### 弹窗、按钮、空状态、提示与表单

- `components/endpoint-dialog.tsx`：`接口设置` → `推送接口设置`，`请输入接口名称` → `请输入推送接口名称`，toast `接口已更新`/`接口已创建` → `推送接口已更新`/`推送接口已创建`。
- `components/endpoint-table.tsx`：搜索占位符、空状态（`还没有接口` → `还没有推送接口`）、`未找到匹配的接口`、删除确认 `确定要删除接口 X 吗` → `确定要删除推送接口 X 吗`、`接口已删除` → `推送接口已删除`、加载失败提示。
- `components/endpoint-example.tsx`：`接口示例` → `推送接口示例`，描述改 `查看推送接口调用示例和依赖的变量`；示例里的 `POST /api/push/:id` 未动。
- `components/channel-table.tsx`：渠道空状态 `之后就可以为它创建接口` → `创建推送接口`。
- `components/channel-form/weixin-fields.tsx`：个人微信说明 `之后创建接口` → `之后创建推送接口`。

### 追踪、监控、心跳、定时推送、集成

- `app/(console)/monitors/monitors-manager.tsx`：目标类型选项 `接口`/`接口组` → `推送接口`/`推送接口组`，列表 `targetType === "endpoint"` 的显示文案同步。
- `app/(console)/monitors/heartbeats/heartbeats-manager.tsx`：同上两处选项。
- `app/(console)/schedules/schedules-manager.tsx`：同上两处选项。
- `app/(console)/schedules/page.tsx`：页头说明 `向指定接口/接口组发送消息` → `向指定推送接口/推送接口组发送消息`。
- `app/(console)/integrations/integrations-manager.tsx`：推送目标类型选项 `推送接口`/`推送接口组`，弹窗说明与消息模板占位符里 `按目标接口自身规则渲染` → `按目标推送接口自身规则渲染`（这里指的是被推送的 endpoints，不是 Webhook 集成自身的 URL 说法）。

### 接口返回文案与 MCP

- `lib/push.ts`、`app/api/push/[id]/route.ts`、`app/api/push-group/[id]/route.ts`、`app/api/endpoint-groups/route.ts`、`app/api/endpoint-groups/[id]/route.ts`、`app/api/endpoint-groups/[id]/toggle/route.ts`、`lib/services/endpoints.ts`：错误/结果文案 `推送接口不存在`、`推送接口已禁用`、`推送接口组已禁用`、`推送接口组不包含任何推送接口`、`推送接口组 X 处理完成`、`获取/创建/删除推送接口组失败`、`部分推送接口不存在或无权访问` 等。这些字符串会经 toast 或推送结果面板显示给用户。
- `lib/mcp/tools.ts`：23 处 MCP 工具描述与参数说明、失败文案改为推送接口表述（`向指定推送接口发送推送消息`、`推送接口 id 或推送接口名称`、`列出推送接口分组及组内推送接口` 等）；原本已是 `推送接口` 的（list/create/update/delete/toggle endpoint 五条描述）未动，没有出现「推送推送接口」。

### 文档

- `README.md`：功能概览 `接口组：POST /api/push-group/:groupId` → `推送接口组：…`（上一行原本已是 `推送接口`）。

## 保留未改的「接口」

按简报不动，均在报告内逐条列明来源：

| 位置 | 原因 |
| --- | --- |
| `lib/channels/index.ts:81`、`lib/channels/cloudmail-webhook.ts:213`、`lib/db/schema/followings.ts:54`、`lib/db/queries.ts:55,74`、`lib/qq/api.ts:3`、`lib/following/rsshub.ts:299`、`lib/following/rsshub-config.ts:6`、`app/api/endpoint-groups/[id]/toggle/route.ts:45` | 注释，按要求不动 |
| `console.error('加载接口失败:'…)`、`console.error('接口组处理错误:'…)`、`console.error('获取/创建/删除/切换接口组…')` 共 5 处 | 开发日志，不是用户可见文案 |
| `README.md:3` 「通过 HTTP 接口把通知发到…」 | 指 HTTP/API 接口，不是 endpoints |
| `tests/endpoint-merge.test.ts:164` 里 fixture 名 `双渠道接口` | 测试数据名，不进入用户界面 |

除以上条目，全仓已无单字「接口」指 endpoints 的文案。

## 改动文件（22）

```
README.md
app/(console)/endpoints/page.tsx
app/(console)/integrations/integrations-manager.tsx
app/(console)/monitors/heartbeats/heartbeats-manager.tsx
app/(console)/monitors/monitors-manager.tsx
app/(console)/schedules/page.tsx
app/(console)/schedules/schedules-manager.tsx
app/api/endpoint-groups/[id]/route.ts
app/api/endpoint-groups/[id]/toggle/route.ts
app/api/endpoint-groups/route.ts
app/api/push-group/[id]/route.ts
app/api/push/[id]/route.ts
components/channel-form/weixin-fields.tsx
components/channel-table.tsx
components/endpoint-dialog.tsx
components/endpoint-example.tsx
components/endpoint-table.tsx
components/keyline-icons.tsx
components/shell/nav.ts
lib/mcp/tools.ts
lib/push.ts
lib/services/endpoints.ts
```

## 验收结果

### 静态检查

- `tsc --noEmit` → 退出码 0，0 错误。
- `vitest run` → 11 个文件 / 164 个用例全部通过。
- `next build` → 成功，路由表仍含 `/status`、`/endpoints`、`/monitors`、`/monitors/heartbeats`、`/following`、`/channels`、`/schedules`、`/integrations`、`/mcp-keys`。
- `grep -rn 接口`（排除 `node_modules`/`.git`/`.next`/历史 `REPORT-*`）→ 仅剩上表条目。

### 本地 dev 实测（Playwright + chromium，51 条断言全部 PASS）

环境：工作树内 `next dev --turbopack --port 3100`；本地 D1 用 `wrangler d1 migrations apply edgepush --local` 补齐表结构，注册本地账号 `sidebarverify2` 走 credentials 登录。只用本地库，未触碰任何线上数据。

- 侧栏结构（桌面 1440×900）：`[监控] 健康检查→/monitors | 心跳监控→/monitors/heartbeats | 追踪→/following`、`[推送] 推送接口→/endpoints | 通知渠道→/channels | 定时推送→/schedules`、`[集成] Webhook 集成→/integrations | MCP 密钥→/mcp-keys`，三组八项，无「状态页」；`/endpoints` 上「推送接口」为 `aria-current=page`。九个控制台路由逐条 200 且侧栏一致。
- 接口页：标题「推送接口」；空状态「还没有推送接口」；搜索占位符「搜索推送接口...」；新建弹窗标题「新建推送接口」、占位符「请输入推送接口名称」；行菜单「设置」弹窗标题「推送接口设置」；「查看示例」弹窗标题「推送接口示例」；删除确认「确定要删除推送接口 本地验证目标 吗？此操作无法撤销」；「复制链接」仍提示「链接已复制」。
- 目标类型下拉：健康检查、心跳监控为 `[不推送, 推送接口, 推送接口组]`；定时推送、Webhook 集成为 `[推送接口, 推送接口组]`。
- 移动端 390×844 抽屉：初始 `data-nav=closed`，点汉堡 `open`，抽屉内同样三组八项无状态页，页标题「推送接口」；抽屉内点「通知渠道」跳 `/channels` 并自动关闭，点「推送接口」回 `/endpoints`。
- `/status` 直接打开 200 且正常渲染（该页本身不带控制台侧栏，为原有行为，URL 未变）。

## 未做（本次范围外）

- 未合 main、未部署，合并与部署由协调员执行；线上侧栏与文案需在部署后按简报复验。
- 未动数据库、账号与生产数据；无 D1 迁移。工作树里为跑 dev 临时放了 `wrangler.jsonc`、`.env.local`、`.dev.vars`、`.wrangler/`（均 gitignore），`node_modules` 由符号链接改为 `cp -al` 硬链接克隆以适配 Turbopack，提交时只按文件 `git add`，未暂存任何符号链接或配置。

## 复现方式

```
cd /data/workspace/onpush-sidebar-status
npx tsc --noEmit
npx vitest run
npx next build
# dev 实测脚本（会话临时目录，未入库）
# /tmp/sidebar-verify/browser.js  dialogs.js  selects.js  parse.py
```

DONE
