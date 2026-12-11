# OnPush 隐藏式滚动条

分支 `fix/hidden-scrollbars`，工作树 `/data/workspace/onpush-hidden-scrollbars`。开工时基底 `origin/main` `4a30513`（与派活一致）；期间 main 又前进三次（`9a68d43` 追踪设置面板、`86c261b`、`e6ff83e` 追踪名字去后缀），都未触碰 `app/globals.css`，已 `git merge --ff-only` 同步到 `e6ff83e` 后重跑全部验收。

## 复现与根因

截图症状：接口设置弹窗右侧上下圆角被一条经典滚动条裁掉。

`.kumo-dialog-content`（`app/globals.css`）带 `overflow-y-auto`，内容溢出时由系统渲染经典滚动条：

- 占位 15px（`offsetWidth - clientWidth - border` = 15，Linux Chromium 默认滚动条宽度）；
- 轨道与箭头绘制在元素右边缘内侧，压住 `border-radius` 的弧线，圆角只剩左半边可见。

`dialog.tsx` 与 `alert-dialog.tsx` 共用同一个 `.kumo-dialog-content`，所以「好多面板」同时中招。面板侧的表格滚动容器同理：`.kumo-table-scroll`（`TablePanel` 唯一入口）横向溢出时底部会多出 15px 滚动条，同样贴边。

## 改动

只改共用层一处，`app/globals.css` 新增 15 行：

```css
/* 隐藏式滚动条：容器照常滚动（滚轮 / 触摸 / 键盘），但不渲染滚动轨道，
   不占位，避免经典滚动条贴边把面板与弹窗的圆角切掉。 */
.kumo-dialog-content,
.kumo-table-scroll {
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.kumo-dialog-content::-webkit-scrollbar,
.kumo-table-scroll::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
```

- `scrollbar-width: none` 覆盖 Chrome 121+/Firefox/Safari 18+，`::-webkit-scrollbar` 兜老版 Chromium/Safari，`-ms-overflow-style` 兜旧 Edge；三者都只影响**滚动条渲染**，不改 `overflow` 本身，滚轮、触摸、键盘、`scrollTop` 全部照旧。
- 没有逐个弹窗打补丁：`dialog.tsx`、`alert-dialog.tsx`、各业务弹窗一行未改，它们自动继承 `.kumo-dialog-content` 的新行为。
- 弹窗尺寸、内边距、圆角值、层级、动画、业务逻辑、接口、D1 均未动。

## 验收

### 静态检查

- `pnpm exec tsc --noEmit`：0 错误（`TSC_EXIT:0`）。
- `pnpm test`（vitest run）：9 个文件 / 135 个用例全部通过。
- `pnpm build`：Next 15.5.27 生产构建 `✓ Compiled successfully`，27/27 静态页，退出码 0。
- 产物 CSS `.next/static/css/956ffe25b134863e.css` 里可对上：
  - `.kumo-dialog-content,.kumo-table-scroll{scrollbar-width:none;-ms-overflow-style:none}`
  - `.kumo-dialog-content::-webkit-scrollbar,.kumo-table-scroll::-webkit-scrollbar{display:none;width:0;height:0}`
  - `.kumo-dialog-content{border-radius:var(--radius)}` 仍在 `@media` 之外（上一轮移动端圆角修复未被回退），`@media (min-width:640px)` 段只剩 `width` / `padding`。

### 真浏览器（Playwright + Chromium，DSF 2）

本地 `next dev --turbopack` :3212 + 本地 D1 演示数据（11 通知渠道 / 3 接口 / 2 监控 / 2 心跳 / 2 定时 / 2 集成 / 2 MCP 密钥 / 3 追踪）。改前数据用 `git stash` 掉 CSS 改动采集，改后 pop 回来采集，同一套脚本同一条数据路径。

`gutter` = `offsetWidth - clientWidth - 左右边框`，>0 即原生滚动条占位。

**桌面 1440×800，浅色 / 深色**（两套数字一致）

| 悬浮层 | gutter 改前 | gutter 改后 | 圆角 | 内容溢出 | 改后滚动实测 |
| --- | --- | --- | --- | --- | --- |
| 接口设置（Agents，10 渠道） | **15px** | **0** | 8px 不变 | 是（861 / 782） | 滚轮 0→79、PageDown→79、End→79（79 = 最大可滚） |
| 追踪设置（编辑模式） | 0 | 0 | 8px | 是（821 / 774） | 滚轮 0→47（47 = 最大可滚） |
| 删除确认（alert-dialog） | 0 | 0 | 8px | 否 | — |
| 通知渠道设置（编辑） | 0 | 0 | 8px | 否 | — |
| 通知渠道新建（含长 Select） | 0 | 0 | 8px | 否 | Select 下拉 360/360 未溢出，圆角 6px |
| MCP 修改权限 / 修改名字 / 重新生成 | 0 | 0 | 8px | 否 | — |
| 追踪新建 | 0 | 0 | 8px | 否（734 / 732） | — |

**移动 390×844，浅色 / 深色**（触摸环境，系统给覆盖式滚动条，改前 gutter 已是 0，故圆角在移动端原本不缺；本次改动不改变这一点）

| 悬浮层 | gutter | 圆角 | 内容溢出 | 滚动实测 |
| --- | --- | --- | --- | --- |
| 接口设置 | 0 | 8px | 是（1207 / 818） | 触摸滑动 `CDP Input.dispatchTouchEvent` 0→389、滚轮 0→389 |
| 追踪设置 | 0 | 8px | 是（1095 / 818） | 滚轮 0→277 |
| 追踪新建 | 0 | 8px | 是（1006 / 818） | — |
| 删除确认 / 通知渠道设置 / 新建 / MCP 三处 | 0 | 8px | 否 | — |

**面板（表格滚动容器）** 1024×800：`/monitors` 表格 820 宽落在 710 宽的滚动容器里，改前 `gutterH` **15px**、面板高度 149px，改后 `gutterH` **0**、高度回到 134px；横向仍可滚（`scrollLeft` 0→110）。`/following` 同样 15→0。1440 / 1000 / 800 宽度下表格不横向溢出（`min-w` 只在 ≥1024 生效），这条属兜底，日常看不到滚动条。

### 截图

接口设置右上圆角（改前 → 改后，1440 浅色）：

| 改前 | 改后 |
| --- | --- |
| ![before-tr](docs/report-hidden-scrollbars/before-1440-light-endpoint-corner-tr.png) | ![after-tr](docs/report-hidden-scrollbars/after-1440-light-endpoint-corner-tr.png) |

接口设置右下圆角：

| 改前 | 改后 |
| --- | --- |
| ![before-br](docs/report-hidden-scrollbars/before-1440-light-endpoint-corner-br.png) | ![after-br](docs/report-hidden-scrollbars/after-1440-light-endpoint-corner-br.png) |

深色右上圆角：

| 改前 | 改后 |
| --- | --- |
| ![before-dark](docs/report-hidden-scrollbars/before-1440-dark-endpoint-corner-tr.png) | ![after-dark](docs/report-hidden-scrollbars/after-1440-dark-endpoint-corner-tr.png) |

面板底部圆角（1024，`/monitors`）：

| 改前 | 改后 |
| --- | --- |
| ![before-panel](docs/report-hidden-scrollbars/before-1024-panel-corner-br.png) | ![after-panel](docs/report-hidden-scrollbars/after-1024-panel-corner-br.png) |

改后整窗（1440 浅色，长内容可滚、无滚动条、四角完整）：

![after light](docs/report-hidden-scrollbars/after-1440-light-endpoint-dialog.png)

改后整窗（390 深色）：

![after mobile dark](docs/report-hidden-scrollbars/after-390-dark-endpoint-dialog.png)

全量截图（改前/改后 × 1440/390 × 浅色/深色 × 各弹窗，以及圆角局部）在工作树 `shots/`，未入库。

## 说明

- 采集脚本 `/tmp/onpush-pw/hidden-scroll.cjs`（弹窗巡检）、`hidden-scroll-touch.cjs`（触摸滚动）、`hidden-scroll-panel.cjs`（面板滚动容器）；用法 `TAG=before|after W=1440 H=800 MODE=light|dark node hidden-scroll.cjs`。
- `node_modules` 用 `cp -al` 从同基底工作树硬链接克隆（符号链接会打断 Turbopack），`.dev.vars`、`wrangler.jsonc`、`.wrangler/`、`.env.local`、`shots/` 都未入库，本地 D1 演示数据，生产数据未触碰。
- `dev` 下关掉弹窗后 `<body>` 会残留 `pointer-events: none`（Radix modal 副作用），改前改后都复现，属既有行为，本次为采集稳定改成逐案重载页面，未改应用代码。
- `next dev` 控制台有既有的 hydration 警告（深浅色切换时 `<html data-mode>`），与本改动无关。
- 侧栏导航 `.shell-nav`（`overflow: auto`）未动：它是整高贴边导航、无圆角，不属于「面板/弹窗滚动容器」。
- 简报里 Roye 2026-12-11 02:04 的「做完直接合 main 上线」这一步本次**未执行**：本次任务口径是推到远端分支。合并 main 与部署属生产变更，等明确指令再做。

DONE
