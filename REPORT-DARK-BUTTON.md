# 深色模式主按钮与边框对比度

分支 `fix/dark-button-contrast`，工作树 `/data/workspace/onpush-dark-button`。开工基底为 `origin/main` `276f848`（PR #34 合并后）；完工前 `git fetch origin` 发现 main 已前进到 `045e031`（QQ 面板 #35、侧栏分组），已 rebase 到 `045e031`，`tsc`/`pnpm build`/dev 复验均在 rebase 后的基线上重跑（无冲突，本单 5 个文件与新增提交无重叠）。

## 根因（实查，与简报的假设不同）

简报推测「深色下主按钮仍是近黑，可能是主题属性名 / `--primary` 深色覆盖没对上」。实测这条不成立：

- 主题属性是 `data-mode`（写在 `<html>` 上，`app/layout.tsx` 内联脚本 + `components/shell/theme-mode.tsx` 的 `paintTheme` 都写 `document.documentElement.setAttribute("data-mode", …)`），CSS 选择器是 `html[data-mode="dark"]`，两者对得上。
- `--primary` 的深色覆盖确实生效。线上 `https://push.outtw.com/_next/static/css/88e56d87cb5c1d11.css` 里顺序是 `:root,[data-theme=kumo]{--primary:14.5% 0 0}` 在前、`html[data-mode=dark]{--primary:96% 0 0}` 在后；`html[data-mode=dark]` 特异度 0,1,1 高于 `[data-theme=kumo]` 的 0,1,0。本地 dev 读 `getComputedStyle(documentElement).getPropertyValue('--primary')` 在 `data-mode=dark` 下得到 `96% 0 0`，与线上一致。

真正让截图里「按钮和边界看不清」的是四件事，全部在共用层：

| # | 问题 | 改前实测（深色） |
| --- | --- | --- |
| ① | 主按钮底色是**近白**而非深灰：`--primary: 96%`（#f2f2f2），字是深色 `--primary-foreground: 16%`。夜间手机上一块发光白板，缩略图里就是一团灰块 | bg `oklch(96% 0 0)` / 字 `oklch(16% 0 0)`，与弹窗底（18%）对比 16.84:1，属于「过曝」不是「过暗」 |
| ② | 禁用态再叠 `disabled:opacity-50`：白底深字整体压成半透明，合成后底 ≈ #818183、字 ≈ #545457，**字/底仅 ≈1.9:1**，按钮既不像禁用也不像可用 | 追踪弹窗「创建」`opacity: 0.5` |
| ③ | 边框 token 太弱：`--border`/`--input` = 32%（#323236），与弹窗底 18%、卡片 21%、页面 13% 的对比只有 1.48 / 1.39 / 1.58，输入框、下拉框、弹窗边线全部糊进背景 | 弹窗边框、输入框、Select 触发框均为 `oklch(0.32 0.008 286)` |
| ④ | 弹窗遮罩沿用了**浅色** token：`bg-kumo-focus/40`，而深色下 `--kumo-focus` 是 86% 亮灰 → 深色弹窗背后被盖一层浅灰纱，整屏发灰，弹窗内部对比被进一步压低 | 遮罩后页面像素 #585859（比弹窗 #111114 亮得多，明暗关系反了） |

所以修法不是「让深色覆盖生效」（它已经生效），而是把深色配色改成按功能优先级的深灰，并把禁用态与遮罩从半透明/浅色 token 里解耦。

## 改动

| 文件 | 变更 |
| --- | --- |
| `tailwind.config.ts` | 新增 `darkMode: ["class", 'html[data-mode="dark"]']`：项目主题走属性而非 `media`，此前无任何 `dark:` 用法，改后 `dark:` 变体精确匹配 `html[data-mode="dark"]` 后代（生产 CSS 实测生成 `:disabled:is(html[data-mode=dark] *)`）。新增 `kumo.scrim` → `var(--kumo-scrim)` |
| `app/globals.css` | 深色块按功能优先级分档：`--primary` 96%→**42%**、`--primary-foreground` 16%→**98%**、`--secondary` 26%→**32%**、`--border`/`--input` 32%→**46%**、`--kumo-brand` 96%→**42%**、`--kumo-brand-hover` 100%(纯白)→**48%**。新增 `--kumo-scrim`：浅色 `oklch(15% 0 0 / 0.4)`（与旧 `--kumo-focus/40` 等价，浅色零变化）、深色 `oklch(10% 0.005 286 / 0.75)`。浅色 `:root` 一行未改 |
| `components/ui/button.tsx` | `default`/`destructive`/`outline`/`secondary` 各加深色禁用态：`dark:disabled:opacity-100` + 实底（`bg-secondary` / `bg-kumo-recessed`）+ `dark:disabled:text-muted-foreground`（主按钮另加 `dark:disabled:ring-1 dark:disabled:ring-kumo-hairline`，用环不加边框宽度，避免禁用前后按钮尺寸跳动）。`ghost`/`link` 不动，浅色 `disabled:opacity-50` 保留 |
| `components/ui/dialog.tsx`、`components/ui/alert-dialog.tsx` | 遮罩 `bg-kumo-focus/40` → `bg-kumo-scrim`（浅色等价，深色改深灰纱） |

深色最终色阶（均为深灰，无纯黑；最暗的新色是禁用底 32%）：

| 层 | oklch | hex | 与弹窗底(18%)对比 |
| --- | --- | --- | --- |
| 主按钮（创建/保存/确认） | 42% 0 0 | #4d4d4d | 2.23:1 |
| 主按钮字 | 98% 0 0 | #f8f8f8 | 字/底 **7.96:1** |
| 主按钮 hover | 48% 0 0 | #5d5d5d | 2.86:1 |
| 次按钮（取消/outline）：透明底 + 46% 描边 | 46% 0.008 286 | #57575c | 2.62:1 |
| 禁用主按钮底 / 字 / 环 | 32% / 74% / 46% | #323236 / #aaaaae / #57575c | 字/底 5.51:1，环/弹窗 2.62:1，`opacity: 1` |
| 输入框、下拉框、弹窗、卡片边线 | 46% 0.008 286 | #57575c | 弹窗 2.62 / 卡片 2.47 / 页面 2.80 |

## 验收

- `tsc --noEmit`：0 错误（exit 0）。
- `pnpm build`（Next 15.5.27 生产构建）：通过，exit 0。产物 CSS 已确认含 `html[data-mode=dark]` 变量块、`--primary:42% 0 0`、`.bg-kumo-scrim{background-color:var(--kumo-scrim)}`、`.dark\:disabled\:bg-secondary:disabled:is(html[data-mode=dark] *)` 等 6 条深色禁用规则。
- 本地 dev 实测（`next dev` :3200 + 本地 D1 `drizzle` 全量迁移 + 本地注册账号；Playwright/Chromium 读计算样式与逐像素取色），深色/浅色 × 桌面 1280 / 移动 390 共 4 组：
  - 追踪「新建追踪」弹窗：创建（禁用）`bg oklch(0.32)` / `color oklch(0.74)` / `opacity 1` / 1px `oklch(0.46)` 环，像素 #323236；取消 `bg oklch(0.18)` + 1px `oklch(0.46)` 描边；源地址输入框、两个下拉、弹窗边线均 `oklch(0.46)`，像素 #57575c，与弹窗 #111114 分明。
  - 启用态主按钮（页面「创建密钥」与 MCP 弹窗「创建」）：`bg oklch(0.42)` / 字 `oklch(0.98)`，hover 变 `oklch(0.48)`，像素 #5d5d5d。
  - 遮罩：改前遮罩后页面像素 #585859（浅灰纱），改后 #030305，弹窗 #111114 浮起。
  - 抽查另两个弹窗：定时推送「新建定时推送」（含 textarea、下拉、禁用创建）、MCP 密钥「创建 MCP 密钥」（禁用 → 填名启用 → hover），深色下边框、按钮、文字均清晰，无色串。浅色同页复测正常。
  - 浅色模式零变化：移动 390 截图与改前**逐字节相同**；桌面 1280 的差异像素全部落在侧栏区域（x 12–234、y 68–542），来自 rebase 进来的侧栏分组（PR #35），弹窗内全部计算样式（bg/color/border/opacity/变量）逐字段与改前一致。
  - 说明：`/channels`、`/endpoints` 两个页面本身没有弹窗（卡片/表格页），故抽查改为定时推送与 MCP 密钥两个弹窗。

## 遗留与边界

- 真机（Roye 的深色手机）像素确认仍须她本人看一眼，这里只有 Chromium 无头渲染结论。
- dev 用 `next dev`（webpack）而非 `pnpm dev`（turbopack）：本工作树 `node_modules` 按派活要求软链到 `/data/workspace/edgepush/node_modules`，Turbopack 拒绝指向文件系统根之外的符号链接（`Symlink node_modules is invalid`）。生产构建不受影响。
- 遮罩改动是全站深色弹窗共用层（dialog + alert-dialog），属于「修在共用层」的预期范围；浅色因 `--kumo-scrim` 取值与旧 token 等价而零变化。
- 禁用态改为不透明实底是本次唯一的外观取舍：目标是「看得清是个按钮」，比半透明更符合口径，但禁用与启用的区别主要靠底色/字色档位（32%/74% vs 42%/98%）。
- 本地验证用的 `.dev.vars`、`wrangler.jsonc`、`.wrangler/`、`.env.local`、`.next/` 均在 `.gitignore` 内，未入库；未触碰任何生产数据或账号。

DONE
