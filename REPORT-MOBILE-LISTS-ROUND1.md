# 控制台列表移动端收敛 + 接口菜单复制链接

分支 `fix/mobile-lists-copy-link`，工作树 `/data/workspace/onpush-mobile-lists`。基底 `origin/main` `f0fba5d`，开工时已是最新，未 rebase。

## 改动

统一断点：次要列 `<sm` 收起、ID `<md`、创建时间 `<lg`；被收起的次要信息进名称单元格的次要行（名称下方），状态徽章跟名称同一行。表格最小宽度改为 `lg:min-w-[…]`，所以 640–1023 段也不再出现面板内横向滚动。

| 文件 | 变更 |
| --- | --- |
| `components/endpoint-table.tsx` | 通知渠道、状态两列 `<sm` 收起；名称行跟状态徽章，次要行显示渠道数；行菜单首项新增「复制接口链接」（`Link2` 图标），复制 `${origin}/api/push/${id}`，成功 toast「接口链接已复制」，失败「复制失败，请手动复制」；行菜单触发器移动端 36px |
| `components/channel-table.tsx` | 类型、状态 `<sm` 收起，创建时间保持 `<lg`；名称行跟状态徽章，次要行显示类型 + 创建时间 |
| `app/(console)/monitors/monitors-manager.tsx` | 类型、间隔、状态、上次检查、推送目标 `<sm` 收起；名称行跟状态徽章，次要行收这五项；操作按钮移动端收窄内边距，一行三个 |
| `app/(console)/monitors/heartbeats/heartbeats-manager.tsx` | cron、下次到期、上次打卡、打卡地址 `<sm` 收起；次要行收这四项；操作一行两个 |
| `app/(console)/schedules/schedules-manager.tsx` | 内容、触发时间、重复、状态 `<sm` 收起；名称行跟状态徽章，次要行收触发时间、重复、内容 |
| `app/(console)/integrations/integrations-manager.tsx` | 平台、Webhook 地址、密钥、状态 `<sm` 收起；名称行跟启停徽章，次要行显示平台 + 密钥前缀；Webhook 地址列改 `break-all`（长 URL 原本撑破 768px 布局）；移动端按钮文案压成「复制」「轮换」 |
| `app/(console)/mcp-keys/mcp-keys-manager.tsx` | 密钥、权限、状态 `<sm` 收起，创建时间 `<lg`；名称行右侧跟启停开关（移动端可直接切换），次要行显示密钥掩码、权限、创建时间；`TablePanel` 原来用默认 `min-w-[640px]`，改为 `lg:min-w-[640px]` |
| `app/status/page.tsx` | 公开状态页两张表同样处理：监控表与故障记录表的次要点 `<sm` 收起，状态徽章并入名称，故障「进行中/已恢复」在移动端也进名称行 |

只改呈现：数据、排序、筛选、请求、API、D1 未动；未改查看示例对话框，未改推送地址。

## 验收

- `tsc --noEmit`：0 错误。
- `pnpm build`：Next 15.5.27 生产构建通过（`EXIT:0`）。
- 本地 dev（`next dev --turbopack` :3102 + 本地 D1，8 条演示数据）+ Playwright/Chromium，脚本 `/data/workspace/subpanel-notification-matrix-fix/verify-mobile.mjs`、`mid.mjs`，日志 `shots/verify.log`，截图 `shots/`：
  - 390px 浅色与深色逐页（接口、通知渠道、监控、心跳、定时推送、集成、MCP 密钥、状态页）：`document.scrollWidth = 390`，无任何 `overflow-x` 容器的 `scrollWidth > clientWidth`，即无横向溢出、无横向滚动。
  - 640–1023 段 768px 复测同一组页面：全部无横向溢出；被收起的列与桌面可见列符合预期。
  - 1280px 浅色对照：接口 名称/通知渠道/状态/操作，通知渠道 名称/类型/状态/操作（ID 与创建时间回到桌面列），监控 6 列、心跳 5 列、定时推送 5 列、集成 5 列、MCP 密钥 5 列、状态页 7 列 —— 桌面列未丢。
  - 复制链接：移动端首行「线上部署通知」点菜单「复制接口链接」后，`navigator.clipboard.readText()` = `http://127.0.0.1:3102/api/push/zyG0UdtHFlc4L4tv`，与 `/api/endpoints` 里该接口 id 一致；toast 文案「接口链接已复制」。菜单项顺序：复制接口链接 / 测试推送 / 设置 / 删除。
- 线上 `push.outtw.com`：PR #25 合 main（merge `1f906f1`），Deploy run `48583789766` success。
  - `/` 302 → `/login` 200、`/status` 200、`/endpoints` 307 → `/login?callbackUrl=%2Fendpoints`（鉴权行为未变）。
  - 部署 CSS `/_next/static/css/8ba3541a113073fc.css` 里 `lg\:min-w-[640/680/760/820/860/32rem/36rem]` 全部落在 `@media (min-width:1024px)`，`sm\:table-cell` 在 640px、`lg\:table-cell` 在 1024px —— 新断点已上线。
  - 线上 `/status` 当前无启用监控（两处空态），表格未渲染，像素对照仍以本地 dev 为准。

## 说明

- 截图与验收脚本未入库（`shots/` 未跟踪），仅作证据留在工作树。
- 移动端集成表不再显示完整 Webhook 地址，改用行内「复制」按钮取地址；地址列在 ≥sm 仍在。
- MCP 密钥的启停开关在移动端渲染在名称行（桌面仍在状态列），同一行只显示一个实例。
- 本地运行用的 `.dev.vars`、`wrangler.jsonc`、`.wrangler/`、`.env.local`、`.next/` 都在 `.gitignore` 内，未入库；生产数据未触碰。
- 「推一次 CMCC」未做：本机没有 Roye 的生产推送地址与 `CMCC_API_KEY`（`env` 无相关变量，仓库与工作树也没有存过），发出去会到真机，属红线，未编造凭据试发。

DONE
