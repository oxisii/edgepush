# 侧栏用户卡悬浮黑框改成柔和焦点态

分支 `fix/sidebar-user-hover`，工作树 `/data/workspace/onpush-sidebar-hover`。派活时基底 `origin/main` `7e57c72`，提交后已 rebase 到指令线与时区线落地后的 `c3ef271`（两者未碰 `app/globals.css`、`components/user-nav.tsx`，无冲突）。

## 现象与来源

侧栏底部用户卡（头像 + 用户名）在浅色主题下悬浮/聚焦时出现一圈纯黑 2px 方框。

定位结果：黑框不是 hover 边框。悬浮态本来就是全站统一的 `hover:bg-kumo-fill-hover` 浅色底（`components/ui/button.tsx` 的 ghost 变体），实测浅色 `oklch(0.965 0 0)`、深色 `oklch(0.28 0.01 286)`，没有边框。真正画黑框的是键盘焦点态：`Button` 基础类带 `focus-visible:ring-2 focus-visible:ring-ring`，浅色 `--ring: 14.5% 0 0`（近黑）、深色 `82% 0 0`（近白）。用户卡是 `DropdownMenuTrigger`，Tab 到这里、或点开菜单后焦点回到触发器，就会画上这圈近黑实心 ring。同一套近黑 2px `outline`（`oklch(var(--foreground))`）原本也画在侧栏导航行、品牌、折叠与移动菜单按钮上。

顺带发现的相关小毛病：菜单打开期间 Radix 给 body 加 `pointer-events: none`，触发器的 `:hover` 底会掉，卡片在「选中」时反而没有任何状态。

## 改动

| 文件 | 变更 |
| --- | --- |
| `app/globals.css` | 原来四条 `.shell-nav-link/.shell-collapse/.shell-menu/.shell-brand:focus-visible { outline: 2px solid oklch(var(--foreground)) }` 合成一条 `.shell :is(...):focus-visible`，颜色改 `oklch(var(--ring) / 0.45)`，并把 `.shell-account-btn`、`.shell-logout` 一并纳入；另加 `.shell .shell-account-btn:focus-visible, .shell .shell-logout:focus-visible { box-shadow: none }`，关掉 Button 自带的近黑 ring，避免轮廓和 ring 两圈叠在一起 |
| `components/user-nav.tsx` | 侧栏用户卡按钮加 `data-[state=open]:bg-kumo-fill-hover`，菜单打开时保留选中浅色底 |

`box-shadow: none` 与焦点规则都加了 `.shell` 前缀，原因是构建产物里 Tailwind utilities 排在 `globals.css` 之后：`focus-visible:ring-2`、`focus-visible:outline-none`（Tailwind 3.4 展开成 `2px solid transparent`）与单类选择器同权重且更靠后，会重新盖回黑 ring；`.shell :is(...)` 是 0,3,0，稳定压过。折叠轨（`html[data-sidebar="collapsed"]`）、平板 640–1023、移动抽屉的既有规则未改。

未动：`Button` 基础 ring（全站所有按钮的焦点态，改动面远大于本次任务，需要单独定）；`UserNav` 的 header 变体在仓库内没有引用，保持原样。表格行、导航行、接口/渠道列表的悬浮都是 `hover:bg-kumo-fill-hover` 浅色底，没有同款悬浮黑框；它们的焦点轮廓随上面那条共用规则一起柔和了。

## 验收

- `tsc --noEmit`：0 错误（rebase 后重跑）。
- `pnpm build`：Next 15.5.27 生产构建通过，`✓ Compiled successfully in 12.6s`。
- `vitest run`：28 个文件 / 360 用例全通过（rebase 到 `c3ef271` 后重跑，含新增的时区与指令线用例）。
- 本地 dev（`next dev --turbopack` :3140 + 本地 D1）Chromium 实测：30/30 断言通过，脚本 `/tmp/onpush-hover-verify/verify.cjs`，结果 `/tmp/onpush-hover-shots/final/results.json`。
  - 浅色悬浮：卡底 `oklch(0.965 0 0)`，无描边、无阴影；深色悬浮 `oklch(0.28 0.01 286)`。
  - 菜单打开：卡底保持悬浮色（浅 `oklch(0.965 0 0)` / 深 `oklch(0.28 0.01 286)`），不再掉回透明。
  - 键盘焦点：`2px solid oklch(0.145 0 0 / 0.45)`（深色 `oklch(0.82 0 0 / 0.45)`、`box-shadow: none`）。轮廓带像素采样最暗 `143,143,143`（浅）/ `93,93,95`（深），对底 3.2:1 / 3.0:1 —— 仍然清晰可见，但不再是纯黑粗框。
  - 侧栏导航行焦点同一柔和轮廓；折叠轨 64px、移动 390 抽屉都验过；无横向溢出，页面无 JS 报错。
- 截图（深浅各一组，`/tmp` 下）：
  - 修复前：`/tmp/onpush-hover-shots/before/light-focus.png`（近黑方框）、`light-hover.png`、`light-open.png`、`light-idle.png`、`dark-focus.png`、`dark-hover.png`、`dark-open.png`，计算样式记录 `/tmp/onpush-hover-shots/before/probe.json`
  - 修复后：`/tmp/onpush-hover-shots/final/light-desktop-focus.png`、`light-card-focus.png`、`light-desktop-hover.png`、`light-desktop-menu-open.png`、`dark-desktop-focus.png`、`dark-card-focus.png`、`dark-desktop-hover.png`、`light-nav-focus.png`、`dark-nav-focus.png`、`rail-hover.png`、`rail-focus.png`、`mobile-hover.png`、`mobile-card-hover.png`
  - 2 倍放大对照：`/tmp/onpush-hover-shots/zoom-after/light-focus.png`、`dark-focus.png`、`light-hover.png`、`dark-hover.png`

## 说明与限制

- 本地验证账号 `hoverprobe` 只写本地 D1：`.wrangler/state` 从主 checkout 复制后跑 `wrangler d1 migrations apply --local` 建表，`.dev.vars`/`wrangler.jsonc`/`.wrangler`/`.next` 都在 `.gitignore` 内，未入库，生产库与生产部署均未触碰。
- 焦点轮廓取 `--ring`（主题前景色）45% 透明度：浅色落到 `#8f8f8f`、深色 `#5d5d5f`。还想更弱可以降到 0.35，但会跌到 3:1 焦点对比度以下，所以停在 0.45。
- 深色主题本来就不是黑框（`--ring` 近白），这次同样收到 45% 半透明灰，两套主题观感一致。
- 未合 main、未部署。

DONE
