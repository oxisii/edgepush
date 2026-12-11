# 移动端悬浮层圆角丢失

分支 `fix/mobile-menu-radius`，工作树 `/data/workspace/onpush-mobile-radius`。基底 `origin/main` `c8f1277`，开工时已是最新，未 rebase。

## 复现（真浏览器，390×844，DSF 2）

本地 dev（`next dev --turbopack` :3210 + 本地 D1，演示数据 3 接口 / 3 通知渠道 / 2 监控 / 2 MCP 密钥），Playwright + Chromium 逐层打开悬浮层，读 `getComputedStyle().borderRadius`：

| 悬浮层 | `<640px` 前 | `<640px` 后 | 位置 |
| --- | --- | --- | --- |
| 行内 ⋯ 下拉菜单（接口 / 通知渠道 / MCP 密钥 / 账户菜单） | 6px | 6px | `dropdown-menu.tsx` |
| Select 下拉（通知渠道类型） | 6px | 6px | `select.tsx` |
| Toast | 8px | 8px | `toast.tsx` |
| 接口「设置」对话框 | **0px** | **8px** | `.kumo-dialog-content` |
| 通知渠道「新建」对话框 | **0px** | **8px** | `.kumo-dialog-content` |
| 删除确认（alert-dialog） | **0px** | **8px** | `.kumo-dialog-content` |

所以「圆角丢的」不是 ⋯ 菜单本身（它的 `rounded-md` 一直在，计算值 6px），而是**所有弹窗 / 确认框**：`dialog.tsx`、`alert-dialog.tsx` 共用同一个 class，移动端全变直角，页面上一共十几处（接口、通知渠道、监控、心跳、定时推送、集成、MCP 密钥、追踪、删除确认、示例），与「很多」对得上。

## 根因

`app/globals.css` 里共用类 `.kumo-dialog-content` 的圆角写成了 `@apply sm:rounded-lg`，即只在 `≥640px` 生效。线上 CSS 可对上：`push.outtw.com` 的 `/_next/static/css/cc0583c93fa0e4df.css` 中 `.kumo-dialog-content{border-radius:var(--radius)}` 落在 `@media (min-width:640px)` 内，640px 以下没有任何 `border-radius` 声明。该写法自 `b2dfbba`（2026-10-02，"improve responsive layout"）起就在，不是近期回归，属一直存在的移动端缺口。

## 改动

```diff
--- a/app/globals.css
+++ b/app/globals.css
@@
     @apply data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%];
-    @apply sm:rounded-lg;
+    @apply rounded-lg;
   }
```

只改共用类一行。`rounded-lg` = `var(--radius)` = 8px，与桌面端原本 `sm:rounded-lg` 的结果完全一致，所以桌面端逐像素不变；移动端从 0 变成 8px，与桌面同值。未动任何菜单内容、位置、交互，未动 `dropdown-menu.tsx` / `select.tsx` / `popover.tsx` / `toast.tsx`（它们本来就有圆角）。

## 验收

- `tsc --noEmit`：0 错误。
- `pnpm build`：Next 15.5.27 生产构建通过（`EXIT:0`）；产物 CSS `.next/static/css/3d560a88ccfdd49f.css` 里 `.kumo-dialog-content{border-radius:var(--radius)}` 已落到 `@media` 之外，`(min-width:640px)` 段只剩 `width` / `padding`。
- 390px 复测：上表「后」一列，弹窗 8px、⋯ 菜单 6px、Select 6px、Toast 8px；截图见下。
- 768px 与 1280px 复测：改动前后截图 **逐字节相同**（`md5sum` 全部一致：⋯ 菜单 / 设置对话框 / 删除确认 / 新建通知渠道 / Select 五处），桌面端无变化。
- 采样脚本 `/tmp/onpush-pw/verify.cjs`（`W=` 宽、`TAG=` before/after），截图留在工作树 `shots/`（未入库），入库的对比图在 `docs/report-mobile-radius/`。
- 真机像素确认留给 Roye。

### 改动前后（390px）

删除确认（alert-dialog）：

| 改动前 | 改动后 |
| --- | --- |
| ![before](docs/report-mobile-radius/before-390-alertdialog.png) | ![after](docs/report-mobile-radius/after-390-alertdialog.png) |

通知渠道「新建」对话框：

| 改动前 | 改动后 |
| --- | --- |
| ![before](docs/report-mobile-radius/before-390-dialog-channel.png) | ![after](docs/report-mobile-radius/after-390-dialog-channel.png) |

⋯ 行内菜单（本轮未改，圆角一直在）：

![dropdown](docs/report-mobile-radius/390-dropdown-menu-unchanged.png)

## 说明

- 移动端侧边抽屉 `.shell-sidebar`（汉堡打开）是左贴边的整高抽屉，本地实测转角 0px，但它在桌面端就是无圆角的贴边栏，移动端只是加了投影，属设计如此，不算「圆角丢失」，本轮未动；若 Roye 想让它也带圆角，另开一条。
- 本地运行用的 `.dev.vars`、`wrangler.jsonc`、`.wrangler/`、`.devtest/`、`.next/`、`shots/` 都在 `.gitignore` 内或未跟踪，未入库；生产数据未触碰。

DONE
