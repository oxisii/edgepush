# 侧栏品牌头优化（Logo + 字标）报告

分支 `fix/logo-header`，工作树 `/data/workspace/onpush-logo-header`，基底 `origin/main`（开工时最新 `613e8af`，即 PR #21 合入后的 main；简报写的 `0b2168f5` 是 PR #20 时的 main，之间只多出 MCP 图标那一次改动，与本任务文件无冲突）。

## 1. 参考图对照

`/tmp/logo-header-ref.png`（207×104，用户截图，`#fbfbfb` 底、橙色 `#F48120` 标记、`#18181b` 标题、`#737373` 的分区标签「推送」）逐像素量过：

| 元素 | 参考图（设备像素） | 本次实现（CSS 像素 = 设备像素/2） | 说明 |
| --- | --- | --- | --- |
| 标记高度 | 39 | 30 | 参考图整体约 1.3–1.4 倍缩放，故换算回比例比较 |
| 标题字高（cap，`OnPush` 无降部） | 17 | 13（18px 字号） | 参考图标题在标记里的占比与实现一致 |
| 标记 : 标题字高 | 2.29 | 2.31 | 图文比例与参考图对齐（不把标题撑到压过标记） |
| 标记到标题的间距 | 约 14（≈0.36×标记） | 11.5（gap 10 + 字形边距） | 与参考图节奏一致 |

参考图裁切到约 103 CSS 像素宽就结束了，右侧折叠按钮没有入镜；折叠按钮的对齐以简报文字要求（与标题同一垂直中心）为准。

## 2. 改动

### 字标字体（`app/layout.tsx`、`components/brand/logo.tsx`）

- `next/font/google` 新增 `Space_Grotesk`，变量 `--font-wordmark`，`subsets: ["latin"]`、`display: "swap"`，与既有 Inter、Geist Mono 一起挂在 `<body>` 上。字体由 next/font 在构建期下载并自托管，运行时不外链。
- 字标 `<span>` 由 `text-[15px] font-semibold leading-none tracking-tight` 改为 `logo-wordmark` 类，字体与字重集中到 `app/globals.css` 的 `.logo-wordmark`（`font-family: var(--font-wordmark)`、600、`line-height: 1`、`letter-spacing: -0.01em`、15px 兜底）。
- 界面其余文字仍走 Inter（`.logo-wordmark` 只作用于字标这一处）。

### 展开态品牌头（`.shell-brand-row`、`.shell-brand`、`.logo-wide`、`.shell-collapse`）

- 行高固定 36px、`align-items: center`，内边距 `0 4px 0 12px`：标记左沿落在 24px，与 `.shell-nav-link` 图标左沿对齐。
- 标题 15px → **18px**，标记 28px → **30px**，图文间距 8px → 10px（`gap`）。
- 折叠按钮 30px → **32px**，与 36px 行同中心；图标仍是 16px 的 `PanelLeft`。
- 去掉了 `padding: 2px 4px 0 8px` 的上内边距偏差——这是原来标题与按钮「看着不齐」的来源。

### 折叠态（64px 图标轨）

- 品牌行改成纵向：40×40 圆形热区里居中 30px 标记，下方 4px 处一个 40×24 的折叠按钮（`PanelLeft` 图标），始终可见——原来这个按钮在折叠态是 `display: none`，折叠后没有任何可见的展开入口。
- 标记热区带 `--kumo-fill-hover` 悬停底色 + `title="展开侧栏"`，点击同样展开（原有 `onBrandClick` 行为保留）。
- 行高不再被 36px 最小高度约束（`min-height: 0`），列内两项间距 4px。

### 移动端抽屉 / 平板图标轨

- 抽屉里品牌行强制回到横向（`flex-direction: row`）、36px 行高、18px 标题，折叠按钮继续隐藏；`< 640px` 时即便 `data-sidebar="collapsed"` 也隐藏折叠按钮，避免窄屏出现无意义的展开控件。
- 640–1023px 的图标轨保持原来的 40×40 标记热区（只把标记放大到 30px、圆角统一为 10px）；这一段没有 `data-sidebar` 切换，所以不放折叠按钮。

## 3. 实测几何（Chrome，DPR 2，`/endpoints`）

| 场景 | 侧栏 | 行盒 | 标记 | 字标 | 折叠按钮 | 同一中轴 |
| --- | --- | --- | --- | --- | --- | --- |
| 展开（1440，浅/深） | 248 | x12 y16 223×36 | 30×30 @x24 | Space Grotesk 600 / 18px，字高 13 | 32×32 @x199，图标 16×16 | 标记、标题、图标的墨迹中轴都是行内 y=18.00（绝对 y=34） |
| 折叠（1440，浅/深） | 64 | x2 y16 59×68（纵向） | 30×30 @x21.5，行内居中 | 隐藏（1×1 裁剪） | 40×24，标记正下方 | 标记中心 x=31.5 = 行中心 31.5 |
| 平板图标轨（768） | 64 | x2 y16 59×40 | 30×30 居中 | 隐藏 | 无（该断点无切换） | 标记中心 x=31.5 |
| 移动抽屉（390） | 320 | x12 y16 295×36 | 30×30 @x24 | 18px | 隐藏 | 标记、标题中轴同为 y=18.00 |

对齐是用像素反查的，不是目测：把 `element.screenshot()` 裁出的品牌行按墨迹取包围盒，展开态 `mark` / `word` / `icon` 三块的 `centerY` 全部是 18.00，`word` 墨迹高 13、`mark` 墨迹高 30、`icon` 墨迹高 13。

交互回归（Playwright 实测）：点折叠按钮 248→64 且 `localStorage.onpush-sidebar=collapsed`；点图标轨里的按钮 64→248；折叠态点标记同样 64→248；`aria-label`/`title` 随状态在「收起侧栏 / 展开侧栏」间切换。

## 4. 截图

截图在 `/tmp/logo-shots/`（PNG，DPR 2）：

- 展开 1440：`expanded-light.png`、`expanded-dark.png`，品牌头特写 `expanded-light-row.png`、`expanded-dark-row.png`
- 折叠 64：`collapsed-light.png`、`collapsed-dark.png`，特写 `collapsed-light-row.png`、`collapsed-dark-row.png`
- 折叠悬停/热区：`cycle-collapsed-hover-row.png`、`cycle-collapsed.png`
- 移动抽屉 390：`mobile-light.png`、`mobile-dark.png`，特写 `mobile-light-row.png`、`mobile-dark-row.png`
- 平板图标轨 768：`tablet-light.png`
- 受影响的其它 Logo 位置：`page-status.png`、`anon-login.png`、`anon-register.png`

## 5. 构建与类型

- `npx tsc --noEmit`：0 错误。
- `pnpm build`：通过（`.next` 先清过——只在与 `next dev` 共用目录时才会出现 `no direct app page entry found for /apple-icon.png` 这种缓存串味，清掉后一次通过；ESLint 只有 `lib/push.ts`、`lib/mcp/tools.ts` 等既有 warning，改动文件无告警）。
- 字体自托管核实：产物里 `@font-face` 直接引用 `/_next/static/media/*.woff2`，在 `.next/static` 中搜 `fonts.googleapis`、`fonts.gstatic` 为 0 命中。

## 6. 影响面

`Logo` 组件还被 `/status` 头、`/login`、`/register`、404、`site-header` 使用。这些位置只吃到字标字体（Space Grotesk 600）与 `-0.01em` 字距，字号仍是 15px，实测无溢出（`/status` 字标 53.8px，容器 85.8px）。侧栏专属的 18px 字号、30px 标记、行高与折叠按钮布局都收在 `.shell-brand` 作用域内，其它页面版式未变。

## 7. 已知取舍

- 折叠态没有把标记换成「展开图标」的悬停切换：保持标记常驻，另给一个常显的展开按钮，静态看也不含糊；代价是图标轨头部高了 28px（40 + 4 + 24）。
- 平板 640–1023px 断点由 CSS 强制成图标轨、没有 `data-sidebar` 切换，所以那一段依旧没有展开按钮（改动前也没有），本次没顺手加，避免动到这一段断点语义。

DONE
