# 侧栏 icon、logo、状态页入口、偏好与头像

分支 `feat/sidebar-icons-logo`，基底 `origin/main` @ `643ba49`（含 `cbd0b10` 的 0.3.0，以及已合入的 `fix/test-label`）。未改通知渠道菜单里的「测试」文案，未改登录/登出调用，未改路由，未改 `/status` 页面，未加注释。

SMSinBox 只读核对：在 `/data/workspace/SMSinBox-plugin-cards` 执行 `git fetch origin` 后，`origin/main` 为 `919df0e`（`package.json` version `0.2.28`）。简报里的 `f2daaf2`（0.2.25）是它的祖先。用 `git show origin/main:...` 和已检出的 `public/css/shell.css`、`public/sidebar-boot.js`、`public/ui.js`、`public/theme-boot.js`、`public/users.js` 阅读，没有改 SMSinBox 工作区文件。

## 1. 侧栏 icon

图标库仍是 `lucide-react`，引入方式和尺寸不变（`.shell-nav-icon` 16×16，默认描边）。只换 `components/shell/nav.ts` 里的图标，分组、顺序、文案、路由不动。侧栏实际渲染的是带 `href` 的项。

| key | 文案 | 原图标 | 新图标 | 侧栏渲染 |
| --- | --- | --- | --- | --- |
| endpoints | 接口 | KeyRound | Braces | 是 |
| endpoint-groups | 接口组 | Layers | Boxes | 否（无 href） |
| push-history | 推送历史 | History | ScrollText | 否 |
| schedules | 定时推送 | Clock | CalendarClock | 是 |
| monitors | 监控 | Activity | MonitorCheck | 是 |
| heartbeat | 心跳 | HeartPulse | Activity | 是 |
| integrations | Webhook 集成 | Plug | Webhook | 是 |
| github | GitHub | Github | GitBranch | 否 |
| vercel | Vercel | Webhook | Rocket | 否 |
| stripe | Stripe | CreditCard | Wallet | 否 |
| sentry | Sentry | Bug | ShieldAlert | 否 |
| channels | 通知渠道 | LayoutGrid | BellRing | 是 |

状态页一项已从 `ADMIN_NAV` 删除，不再占图标。

## 2. Logo

Logo 是 SVG，不是位图。横版 `viewBox="0 0 48 29"`，折叠轨里如果继续用这张宽图，会被 64px 栏挤压。

- 展开（248px）：横版 mark 宽 40px、`aspect-ratio: 48 / 29`、`preserveAspectRatio="xMidYMid meet"`，旁边是「OnPush」字标。实测 40×24.2。
- 折叠（`data-sidebar=collapsed`，以及 640–1023 的 64px 图标轨）：改画正方形 mark（`viewBox="0 0 48 48"`，与 `app/icon.svg` 同一图形），固定 28×28，在 40×40 的品牌按钮里居中。实测 28×28，横版 mark 为 `display: none`。
- 移动端抽屉（<640px）：即使本地记着折叠，也恢复横版 mark + 字标。实测 40×24.2，字标宽 54.8。
- 登录页、404、公开状态页、站点头沿用默认横版，不套侧栏的折叠规则。
- 顶栏仍只有页面标题，没有把 logo 或头像放回去。桌面和移动端的账号都在侧栏（移动端即抽屉底部），不再在顶栏重复一个头像。

## 3. 公开状态页

- `nav.ts` 去掉「状态页」。三种宽度下 `[data-nav-key="status"]` 都不存在。
- `/status` 路由、页面和监控逻辑未改。
- 监控页工具条右侧、「新建监控」左边，增加描边按钮「公开状态页」。`href="/status"`，`target="_blank"`，`rel="noopener noreferrer"`。Playwright 读到的属性与此一致，点击后新页面正文有内容（`noopener` 下打开者读到的 popup URL 为空，这是浏览器对 noopener 窗口的限制）。

## 4. 偏好与侧栏头像

SMSinBox 底部是一行：账号按钮（头像 + 用户名，链到系统管理）和独立的 30×30 退出按钮。它的桌面折叠 CSS 会把退出按钮裁成 1px，但 640–1023 的图标轨仍显示退出按钮。OnPush 按「折叠态也要看得见、点得到」做：退出不进头像菜单，两种宽度都是一次点击。

- 展开：头像 + 用户名（点开菜单）+ 右侧 30×30 退出。实测名字宽 137px，退出 30×30，位于侧栏内 x=205。
- 折叠和 64px 图标轨：用户名裁成 1×1（仍在无障碍树里），头像按钮 40×40 与退出 30×30 竖排居中。实测退出在 64px 栏内（x=16.5，宽 30），没有横向溢出。
- 移动端抽屉：头像 + 用户名 + 退出同一行。实测名字宽 209px，退出 x=277、宽 30，抽屉内，`scrollWidth` 不超出视口。
- 退出仍是原来的三步：`signOut({ redirect: false })`、`router.push("/")`、`router.refresh()`。实测点击后落到 `/login?callbackUrl=%2Fendpoints`。

偏好在头像菜单里，不新开顶栏入口。项目里原来没有可切换的主题或语言实现（`data-mode` 写死 `light`，`next-themes` 未接入，没有文案表）。按 SMSinBox 的外观项做了真能生效的三项，存在已有的 `localStorage` 机制（与 `onpush-sidebar` 相同），键名 `onpush-mode`：

| 项 | 存储 | 生效 |
| --- | --- | --- |
| 浅色 | `onpush-mode=light` | `html[data-mode=light]`，默认。未存过时保持浅色 |
| 深色 | `onpush-mode=dark` | 覆盖 kumo 色板。实测背景变为 `oklch(0.13 0.005 286)`，刷新后仍是深色 |
| 跟随系统 | `onpush-mode=system` | 读 `prefers-color-scheme`。模拟深色系统得到 `data-mode=dark`，模拟浅色系统得到 `data-mode=light`，刷新后选择仍是 `system` |

首屏脚本和侧栏折叠脚本写在同一段，避免刷新闪一下。`data-theme` 仍是 `kumo`，没有拿它当明暗开关。

没有加语言开关。SMSinBox 的语言走 `/api/v1/me/preferences` 和整站 i18n。OnPush 没有译文表，也没有语言字段。做一个不能改变界面文案的开关，会是摆设。

## 实测

Chromium + Playwright（无头），本地 `next dev -p 3100`（不用 turbopack：软链的 `node_modules` 会让 turbopack 报 symlink 越界）。注册临时用户后走已登录会话。

- 桌面 1440×900 展开：侧栏 248px，六个导航图标如上表，无状态页，logo 40×24.2，头像名和退出都可见，横向溢出 0。
- 桌面折叠：侧栏 64px，方标 28×28，退出 30×30 在栏内，横向溢出 0。
- 刷新后深色仍在；改回浅色并刷新，背景回到 `oklch(0.9875 0 0)`。
- 800×800 图标轨：侧栏 64px，方标 28×28，退出可见，名字隐藏，横向溢出 0。
- 390×844 抽屉：横版 logo + 字标，头像名和退出可见，无状态页，横向溢出 0。
- `tsc --noEmit`：0 错误。
- `next build`：通过（Next 自带的 lint 只报了既有的 `lib/db/schema/endpoint-groups.ts` unused eslint-disable，不是这次改动）。

`node_modules` 仍是指向 `/data/workspace/edgepush/node_modules` 的符号链接，没有复制。

DONE
