# OnPush 侧栏重分类报告

## 概要

按 Roye 2026-12-11 01:07 定版分组重排控制台侧栏，只改导航配置与相关文案，未改任何页面功能、路由与行为。改动落在 `components/shell/nav.ts` 一个文件（+18 / −30），另含本报告。

- 仓库 `oxisii/onpush`，基底 `origin/main` @ `276f848`（已含追踪线 #34）。
- 分支 `fix/sidebar-regroup`，工作树 `/data/workspace/onpush-sidebar-regroup`。
- 本地提交身份：chuyiyue / 92413270+chuyiyue@users.noreply.github.com（author 与 committer 同邮箱）。

## 定版分组（已实现）

- **监控**：健康检查 `/monitors`、心跳监控 `/monitors/heartbeats`、追踪 `/following`、状态页 `/status`
- **推送**：接口 `/endpoints`、通知渠道 `/channels`、定时推送 `/schedules`
- **集成**：Webhook 集成 `/integrations`、MCP 密钥 `/mcp-keys`

## 变更点

1. 分组从「推送 / 监控 / 集成 / 系统」四组收敛为「监控 / 推送 / 集成」三组，顺序按定版（监控在最上）。`通知渠道` 从 `系统` 组移入 `推送` 组，`MCP 密钥` 从 `系统` 组移入 `集成` 组，`系统` 组随之消失。
2. `监控` 组新增「状态页」入口，链到 `/status`。图标复用 `keyline-icons` 里已有但此前未被引用的 `LayerBoxes`，`keyline-icons.tsx` 未改。
3. `集成` 组入口文案保持「Webhook 集成」，不与组名重成两个「集成」。
4. **追踪未重复添加**：`追踪` 沿用追踪线已合入的 `following` 入口，本线只调整它的组内位置（仍在 `监控` 组）。
5. 清掉了配置里已无页面的占位槽位（`推送历史`、`GitHub`、`Vercel`、`Stripe`、`Sentry`）。它们本来就被 `visibleAdminNav()` 过滤、从不渲染，但留在 `ADMIN_NAV` 里会让配置与定版的 9 个入口不符；连同随之不再使用的 `History/GitBranch/Rocket/Wallet/ShieldAlert` 图标导入一起移除。
6. `AdminNavItem.href?` 的保留位机制、`visibleAdminNav()` 及其类型未动，`app-shell.tsx` 也未改——折叠/展开、移动端抽屉、头像区、偏好设置、退出按钮全部沿用原实现。
7. 监控页里原有的 `/status` 按钮（`monitors-manager.tsx:191`）保持不动，侧栏只是新增了入口。

## 验收结果

### 静态检查

- `npx tsc --noEmit` → 退出码 0，0 错误。
- `pnpm build`（next build）→ 退出码 0，路由表含 `/monitors`、`/monitors/heartbeats`、`/following`、`/status`、`/endpoints`、`/channels`、`/schedules`、`/integrations`、`/mcp-keys`。

### 本地 dev 登录态核对（全部通过）

环境：工作树内 `next dev --port 3100`，本地 D1 用 `wrangler d1 migrations apply edgepush --local` 新建，注册本地测试账号 `sidebarverify` 后走 credentials 登录。只用本地库，未触碰任何线上数据。

三类检查共 54 条断言全部 PASS：

1. **HTTP 层**：注册 201；未登录 `/endpoints` 307 → `/login?callbackUrl=%2Fendpoints`；登录 POST 302 → `/endpoints` 并拿到 `authjs.session-token`；9 个路由登录态均 200。
2. **服务端渲染的侧栏结构**：解析 `/endpoints` 的 `nav.shell-nav`，得到 `[监控] 健康检查→/monitors | 心跳监控→/monitors/heartbeats | 追踪→/following | 状态页→/status`、`[推送] 接口→/endpoints | 通知渠道→/channels | 定时推送→/schedules`、`[集成] Webhook 集成→/integrations | MCP 密钥→/mcp-keys`；分组顺序、9 个入口、每条 label 与 href 与定版逐项一致，key 无重复，`追踪` 恰好一次。
3. **真实浏览器（Playwright + chromium，桌面 1440×900 / 移动 390×844）**：
   - 登录后侧栏三组九项，顺序与定版一致；`/endpoints` 上「接口」为 `aria-current=page`。
   - 逐个点击每个入口：`健康检查→/monitors`、`心跳监控→/monitors/heartbeats`、`追踪→/following`、`接口→/endpoints`、`通知渠道→/channels`、`定时推送→/schedules`、`Webhook 集成→/integrations`、`MCP 密钥→/mcp-keys` 均落到正确路由且保留控制台外壳；`状态页` 打开 `/status`，页面正常渲染（`/status` 本身是公开页，不带控制台侧栏，符合简报「公开页，点开即看」）。
   - 折叠/展开：展开 248px、折叠 64px，`html[data-sidebar]` 与 `localStorage["onpush-sidebar"]` 同步为 expanded/collapsed，分组标签与文字在窄轨里隐藏、9 个入口保留、头像区与退出按钮仍可见；折叠态下切换按钮隐藏、点品牌按钮回展开（原行为，未改）；折叠状态刷新后保持。
   - 头像区/偏好设置/退出：菜单显示登录用户 `sidebarverify`，外观偏好仍有「浅色 / 深色 / 跟随系统」，退出按钮 `aria-label="退出登录"` 未变。
   - 移动端抽屉：`shell-menu` 可见、初始 `data-nav=closed` 且侧栏在画布外；点开 `data-nav=open`、抽屉入画、遮罩出现，抽屉内同样是三组九项；点「通知渠道」跳 `/channels` 且抽屉自动关闭；点遮罩关闭；点「状态页」打开 `/status`。

## 未做（本次范围外，需另行授权）

- PR 合 main、部署 `push.outtw.com`、线上登录态复验未执行：本次只按派活要求实现 + 本地核对 + 推分支。线上侧栏一致性需在合并部署后按简报复验。
- 未改动数据库、账号或任何生产数据；未改工作树之外的仓库（`/data/workspace/edgepush` 只做了 fetch 与 node_modules 复用）。

## 复现方式

```
cd /data/workspace/onpush-sidebar-regroup
npx tsc --noEmit
pnpm build
# 本地 dev 核对脚本（会话临时目录，未入库）
# /tmp/sidebar-verify/verify-http.sh, parse-sidebar.py, browser-verify.js
```

DONE
