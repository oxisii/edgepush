# 侧栏用户卡悬浮黑框 + 渠道面板状态徽标

分支 `fix/sidebar-user-hover`，工作树 `/data/workspace/onpush-sidebar-hover`，两轮同一分支同一份报告。派活时基底 `origin/main` `7e57c72`；第一轮提交后已 rebase 到指令线与时区线落地后的 `c3ef271`，第二轮在其上继续。

## 第一轮：侧栏用户卡悬浮黑框改成柔和焦点态

### 现象与来源

侧栏底部用户卡（头像 + 用户名）在浅色主题下悬浮/聚焦时出现一圈纯黑 2px 方框。

定位结果：黑框不是 hover 边框。悬浮态本来就是全站统一的 `hover:bg-kumo-fill-hover` 浅色底（`components/ui/button.tsx` 的 ghost 变体），实测浅色 `oklch(0.965 0 0)`、深色 `oklch(0.28 0.01 286)`，没有边框。真正画黑框的是键盘焦点态：`Button` 基础类带 `focus-visible:ring-2 focus-visible:ring-ring`，浅色 `--ring: 14.5% 0 0`（近黑）、深色 `82% 0 0`（近白）。用户卡是 `DropdownMenuTrigger`，Tab 到这里、或点开菜单后焦点回到触发器，就会画上这圈近黑实心 ring。同一套近黑 2px `outline`（`oklch(var(--foreground))`）原本也画在侧栏导航行、品牌、折叠与移动菜单按钮上。

顺带发现的相关小毛病：菜单打开期间 Radix 给 body 加 `pointer-events: none`，触发器的 `:hover` 底会掉，卡片在「选中」时反而没有任何状态。

### 改动

| 文件 | 变更 |
| --- | --- |
| `app/globals.css` | 原来四条 `.shell-nav-link/.shell-collapse/.shell-menu/.shell-brand:focus-visible { outline: 2px solid oklch(var(--foreground)) }` 合成一条 `.shell :is(...):focus-visible`，颜色改 `oklch(var(--ring) / 0.45)`，并把 `.shell-account-btn`、`.shell-logout` 一并纳入；另加 `.shell .shell-account-btn:focus-visible, .shell .shell-logout:focus-visible { box-shadow: none }`，关掉 Button 自带的近黑 ring，避免轮廓和 ring 两圈叠在一起 |
| `components/user-nav.tsx` | 侧栏用户卡按钮加 `data-[state=open]:bg-kumo-fill-hover`，菜单打开时保留选中浅色底 |

`box-shadow: none` 与焦点规则都加了 `.shell` 前缀，原因是构建产物里 Tailwind utilities 排在 `globals.css` 之后：`focus-visible:ring-2`、`focus-visible:outline-none`（Tailwind 3.4 展开成 `2px solid transparent`）与单类选择器同权重且更靠后，会重新盖回黑 ring；`.shell :is(...)` 是 0,3,0，稳定压过。折叠轨（`html[data-sidebar="collapsed"]`）、平板 640–1023、移动抽屉的既有规则未改。

未动：`Button` 基础 ring（全站所有按钮的焦点态，改动面远大于本次任务，需要单独定）；`UserNav` 的 header 变体在仓库内没有引用，保持原样。表格行、导航行、接口/渠道列表的悬浮都是 `hover:bg-kumo-fill-hover` 浅色底，没有同款悬浮黑框；它们的焦点轮廓随上面那条共用规则一起柔和了。

## 第二轮：共用状态徽标组件 + 渠道面板连接状态

### 组件与样式落点

新增 `components/ui/status-badge.tsx`：`StatusBadge`，属性 `tone`（`success` / `pending` / `idle`，缺省 `idle`）、`className`、子节点文案；内部渲染一个 `1.5` 尺寸圆点加文案，圆点取 `currentColor`，所以「点色 = 状态色」只有一处来源，不会出现点与文字不同色。纯展示组件，无 `"use client"`、无 hook、无副作用注释。

`app/globals.css` 在 `@layer components` 里加基础类 `.kumo-status`、`.kumo-status-dot` 与三个语气类，字体、圆角、内边距、边框走一套值；深色覆盖沿用本文件既有写法（`html[data-mode="dark"] .kumo-status-*`，排在层外，权重稳定压过 utilities）：

| 语气 | 底色 | 边框 | 文字与点色 |
| --- | --- | --- | --- |
| `success` 已连接/在线 | `oklch(var(--kumo-success-tint) / 0.6)` | `oklch(var(--kumo-success) / 0.3)` | `oklch(var(--kumo-text-success))` |
| `pending` 等待/连接中 | `oklch(var(--kumo-warning-tint) / 0.7)` | `oklch(var(--kumo-text-warning) / 0.35)` | 浅 `oklch(50% 0.12 62)`、深 `oklch(84% 0.13 78)` |
| `idle` 未连接/未配置 | `oklch(var(--kumo-tint))` | `oklch(var(--kumo-fill))` | 浅 `oklch(51% 0 0)`、深 `oklch(78% 0.006 286)` |

颜色全部复用既有 kumo 状态语义变量（成功绿、警示黄、中性灰），并补了唯一缺的一支 `--kumo-warning-tint`（浅 `96.5% 0.045 85`、深 `32% 0.06 74`），与既有 `--kumo-success-tint` / `--kumo-danger-tint` / `--kumo-info-tint` 并列。中性文字没有直接用 `--muted-foreground`（实测 4.35:1，差一点点过线），浅色落到 `51% 0 0` 后 5.27:1。

### 各渠道面板接线

| 文件 | 变更 |
| --- | --- |
| `components/channel-form/weixin-fields.tsx` | 「连接状态：<文字>」改成「连接状态」标签 + 徽标：未连接 `idle`、`已连接，会话就绪` `success`、`已连接，等待收件人发消息` `pending`（简报里指的就是这条） |
| `components/channel-form/cmcc-fields.tsx` | `connectedText` 字符串换成 `{ tone, label, detail }`：在线 `success`、连接中 `pending`、查询中 `pending`、未连接 `idle`；括号里的补充说明（按需连接、空闲 25 秒后断开、上次连接时刻）从徽标里搬出来，作为徽标右侧的次要文字，信息一条没丢 |
| `components/channel-form/qq-fields.tsx` | 同上：在线 `success`、绑定窗口内 `pending`、连接中 `pending`、查询中 `pending`、未连接 `idle`；`剩余 X 分 Y 秒，发一条消息即绑定并断开` 放在徽标右侧 |
| `app/(console)/following/following-manager.tsx` | RSSHub「已配置/未配置」原本是无点徽标（`kumo-badge` / `kumo-badge-success`），换成 `StatusBadge` 的 `success` / `idle`，与渠道面板同色同形 |

其余渠道面板（`bark`、`dingtalk`、`discord`、`feishu`、`telegram`、`webhook`、`wecom`、`wecom-app`）没有连接状态这类纯文字状态可换，未动。表格里的渠道/接口启用状态仍是既有 `kumo-badge` 胶囊（正常绿、禁用灰），这次没改，颜色口径与新徽标一致。

用户可见文案：`连接状态：` 的冒号去掉，改为标签加徽标的分隔；文案本身没有增删，末尾都不带句号。

## 验收

- `tsc --noEmit`：0 错误（最终代码重跑）。
- `pnpm build`：Next 15.5.27 生产构建通过。
- `vitest run`：28 个文件 / 360 用例全通过（最终代码重跑）。
- 真浏览器实测：本地 dev（`next dev --turbopack` :3140 + 本地 D1），Chromium 1440×900 @2x，44/44 断言通过，无 JS 报错。脚本 `/tmp/status-badge-verify/verify.cjs`，结果 `/tmp/status-badge-shots/results.json`。
  - 微信三态：`未连接`（idle）、`已连接，会话就绪`（success）、`已连接，等待收件人发消息`（pending）。
  - CMCC 三态由 `/api/cmcc/status` 桩控：在线 / 连接中 / 未连接。
  - QQ 四态由 `/api/qq/status` 桩控：在线 / 绑定窗口内 / 连接中 / 未连接。
  - 每态都验了文案、点色与文字同色、文字对底对比度：浅色 5.27–7.18:1、深色 8.22–8.9:1，全部 ≥ 4.5:1。
  - RSSHub 徽标在 `/following` 实测「未配置」灰点。
- 截图（`/tmp/status-badge-shots/`，深浅各一套，每态三张：`-badge` 徽标特写、`-line` 整行、`-dialog` 整个弹窗）：
  - `light-weixin-pending-line.png`、`dark-weixin-pending-line.png`（简报指的那条）
  - `light-weixin-success-line.png`、`dark-weixin-success-line.png`、`light-weixin-idle-line.png`、`dark-weixin-idle-line.png`
  - `light-cmcc-online-line.png`、`light-cmcc-connecting-line.png`、`light-cmcc-offline-line.png` 及 `dark-*` 同名三张
  - `light-qq-online-line.png`、`light-qq-binding-line.png`、`light-qq-connecting-line.png`、`light-qq-offline-line.png` 及 `dark-*` 同名四张
  - `light-rsshub-badge-line.png`、`dark-rsshub-badge-line.png`
  - 第一轮悬浮修复的截图仍在 `/tmp/onpush-hover-shots/before/`、`final/`、`zoom-after/`（含 `light-desktop-focus.png`、`dark-desktop-focus.png`、`light-card-focus.png` 等）

## 说明与限制

- 本地验证账号 `hoverprobe` 只写本地 D1：渠道用 `ch-badge-*` 前缀插在 `.wrangler/state` 本地库里（`.wrangler`、`.dev.vars`、`.next` 都在 `.gitignore` 内，未入库）。生产库与生产部署均未触碰。
- dev 脚本要在 shell 里先 source `.dev.vars` 再起 `next dev`：`lib/auth.ts` 读的是 `process.env.AUTH_SECRET`，光靠 `initOpenNextCloudflareForDev()` 注入的绑定拿不到，否则登录报 `MissingSecret`。
- CMCC 与 QQ 的连接状态在实测里是用 `page.route` 桩住 `/api/cmcc/status`、`/api/qq/status` 驱动的：真实网关需要真 API Key 与真机器人，桩只喂状态字段，走的是组件里同一条渲染路径。
- 徽标纵向高 22px，`flex-wrap` 行内与右侧说明文字自动换行；390 移动宽度未单独截图，弹窗宽度与文字量都小于桌面，换行由 `flex-wrap` 承担。
- 未合 main、未部署，合并与部署留给协调员。

DONE
