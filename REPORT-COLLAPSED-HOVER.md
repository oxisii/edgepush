# 折叠轨展开按钮改成品牌悬浮互换

分支 `fix/collapsed-expand-hover`，工作树 `/data/workspace/onpush-collapsed-hover`。基底为派活时 `origin/main` `dd51713`（PR #22），开工时已是最新，无需 rebase。PR #23 已合 main（merge commit `267817f`），部署 run `48567716351` success。

## 目标与参考

PR #22 在折叠轨 30px 标记下方另加了一个常显 40×24 展开按钮，品牌头因此高出 28px。改为 SMSinBox 的做法（`/data/workspace/SMSinBox-webhook/public/css/shell.css` 约 120–145 行、`public/sidebar-boot.js` 约 190–205 行）：折叠态藏起独立折叠按钮，Logo 自身即展开控件，悬浮或键盘聚焦时标记在原地换成展开图标。

## 改动

| 文件 | 变更 |
| --- | --- |
| `components/brand/logo.tsx` | 新增可选 `expandIcon`；给了就在标记之后渲染 `<span class="brand-expand">`，与 SMSinBox 的注入点一致 |
| `components/shell/app-shell.tsx` | 品牌链接传 `expandIcon={<PanelLeft className="h-4 w-4" aria-hidden />}`；`onBrandClick`（折叠时点品牌即展开）未动 |
| `app/globals.css` | `.brand-expand` 基础态 30×30、`display: none`、8px 圆角、静音色；折叠态 `.shell-collapse{display:none}`（原 40×24），品牌行去掉列向堆叠与 `gap`，单行 40px；`:hover` / `:focus-visible` 时 `.logo-square` 隐藏、`.brand-expand` 原地 `display: grid` 并带 `kumo-fill-hover` 底色（移除原先品牌整体的悬浮底色，底色跟着图标走）；平板 640–1023 与移动抽屉内不出现展开图标；`.shell-brand span` 三处选择器收窄为 `.shell-brand .logo-wordmark`，避免把注入的展开元素一起视觉隐藏 |

展开态（36px 品牌行、18px Space Grotesk 字标、32px 折叠按钮与对齐）与 PR #22 一致，未改。未新增依赖、未加解释性注释。

## 验收

- `tsc --noEmit`：0 错误。
- `pnpm build`：Next 15.5.27 生产构建通过。
- `pnpm test`：`tests/endpoint-merge.test.ts` 9/9 通过。
- 本地 dev（`next dev` :3132 + 本地 D1）+ Playwright/Chromium：51 项断言全通过，脚本 `/tmp/onpush-collapsed-verify/verify.cjs`，结果 `/tmp/onpush-collapsed-shots/results.json`，截图同目录。
  - 折叠 1440px：侧栏 64px、品牌行 **40px 单行**（PR #22 为 40+4+24=68px）、`.shell-collapse` 计算 `display: none` 且包围盒 0×0、默认只见 30×30 方形标记（x=16.5,y=21）。
  - 悬浮互换：`page.hover('.shell-brand')` 后 `.logo-square` → `display: none`、`.brand-expand` → `display: grid`，包围盒与标记**完全一致**（30×30，位置差 0），底色 `oklch(0.965 0 0)`（浅）/ `oklch(0.28 0.01 286)`（深）。
  - 键盘聚焦：Tab 到品牌后 `:focus-visible` 同样互换（`square=none expand=grid`）。
  - 点品牌即展开：248px、`data-sidebar=expanded`、URL 未跳转；展开态宽标记+字标可见、字标 18px、品牌行 36px、折叠按钮 32×32 可见、无展开图标；折叠按钮可再收回 64px。
  - 平板 768px：图标轨 64px 显示标记，悬浮不换成展开图标。
  - 移动 390px 抽屉：品牌行 36px，宽标记+64.6px 字标可见，无展开图标，悬浮也不出现；深色主题生效。
  - 浅色/深色各自整轮通过，`scrollWidth - innerWidth = 0` 无横向溢出，页面无 JS 报错。
- 线上 `push.outtw.com`：Deploy run `48567716351`（main @ PR #23）success；`/login` 200、`/status` 200、`/endpoints` 307 → `/login?callbackUrl=%2Fendpoints`（鉴权行为未变）。部署 CSS `/_next/static/css/8751a0b4c4423259.css` 含 `.brand-expand,.logo-square{display:none;width:30px;height:30px}`、`html[data-sidebar=collapsed] .shell-brand:hover .brand-expand{display:grid;color:…;background:oklch(var(--kumo-fill-hover))}`、`html[data-sidebar=collapsed] .shell-collapse{display:none}`；`width:40px;height:24px` 的旧展开按钮规则与 `.shell-brand span` 规则均已不存在。

## 已知限制与说明

- 线上登录态像素对照未做：本机没有生产账号，注册会写生产 D1（红线，需先问）。线上确认走「Deploy success + 构建产物含新规则、旧规则已消失 + 鉴权行为不变」，像素对照以本地 dev 为准。
- 「推一次 CMCC」未做：仓库内 CMCC 渠道需要生产凭据与真实收件人，发出去会到达真机（红线）。本地验证只覆盖 UI。
- 悬浮时标记本身隐藏，因此鼠标移入后点的是同一位置的展开图标；真机上「点 Logo 展开」的落点不变，行为沿用 `onBrandClick`。
- 本地验证用的 `.dev.vars`、`wrangler.jsonc`、`.wrangler/`、`.env.local`、`.next/` 均在 `.gitignore` 内，未入库；生产数据未触碰。
- 折叠轨更名后的品牌底色从 40×40 热区收到 30×30 图标内（与 SMSinBox 一致），是本次唯一的外观取舍。

DONE
