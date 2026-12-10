# 搜索框外统一

分支 `fix/search-box-style`，工作树 `/data/workspace/onpush-search-box`。基底为派活时 `origin/main` `ba68269`；开工后 main 先动了（PR #15 接口合并、PR #16 lockfile 补 vitest），已 rebase 到 `4a27fd3` 再验证与合并。PR #18 已合入 main。

## 目标外形

参考图 `/tmp/search-box-ref.png`：圆角矩形（约 12px，非胶囊）、1px 边框、输入框表层底色、框内左侧放大镜、灰色占位文字，右侧「Ctrl K」提示。本次只做外形，**不实现 Ctrl+K 快捷键、不显示快捷键提示、不改过滤行为**。

## 改动

| 文件 | 变更 |
| --- | --- |
| `components/search-input.tsx` | 新增。容器 `rounded-xl border border-kumo-hairline bg-card h-10 px-3 flex items-center gap-2`，`focus-within` 换边框色并加 2px ring；图标 lucide `Search` 16px、`text-muted-foreground`；内部 `input` 无边框、无阴影、透明底；默认 `w-full sm:max-w-sm` |
| `components/endpoint-table.tsx` | `Input` → `SearchInput`，占位「搜索接口...」保留 |
| `components/channel-table.tsx` | `Input` → `SearchInput`，占位「搜索通知渠道...」保留 |

`value` / `onChange` 过滤逻辑、宽度、`kumo-toolbar` 布局位置均未动。`components/endpoint-group-table.tsx` 未触碰——该文件已被并行的 `feat/endpoint-merge`（PR #15）删除，当前 main 上全站只剩上述两个搜索框，均已替换。

未新增依赖、未改主题 token、未加解释性注释。

## 验收

- `tsc --noEmit`：0 错误（rebase 到 `4a27fd3` 后重跑）。中间轮次曾命中 `4a27fd3` 之前的基线问题（`lib/mcp/tools.ts` 隐式 any、缺 `vitest`），已由 main 上的 PR #16 修复，与本改动无关。
- `pnpm build`：Next 15.5.27 生产构建通过，`EXIT=0`。
- 本地 dev（`next dev --turbopack` :3131 + 本地 D1）+ Playwright/Chromium，98 项断言全通过：
  - `/endpoints`、`/channels` × 桌面 1440px、移动 390px × 浅色/深色，共 8 组。实测圆角 `12px`、边框 `1px`、容器高 `40px`、输入框边框 `0px` 且 `box-shadow: none`、图标 16×16 且在文本左侧、无快捷键提示文字、页面无横向溢出。
  - 宽度：桌面 384px（= `sm:max-w-sm`），移动 358px（= 390 减去页面留白），与改动前一致。
  - 深色：容器 `oklch(0.21 0.006 286)`、边框 `oklch(0.32 0.008 286)`、图标 `oklch(0.74 0.006 286)`，对比正常。
  - 过滤：两页各输入 `zzz-no-match` 后行数 3 → 1（空态行）并出现「未找到匹配」，清空后恢复 3。
  - 截图留存：`/tmp/onpush-search-box-shots/`（8 张整页 + 8 张搜索框局部）。
- 线上 `push.outtw.com`：Deploy run `48553440868`（main @ PR #18）success；`/login` 200、`/status` 200、`/endpoints` 307 → `/login?callbackUrl=%2Fendpoints`（鉴权行为未变）。部署 CSS `/_next/static/css/594de93a73b62809.css` 含 `focus-within:border-foreground`、`focus-within:ring-2`、`focus-within:ring-ring/20`——这三个工具类全仓只有新组件使用（`ba68269` 上 `git grep focus-within` 零命中），即新构建已上线。

## 已知限制与说明

- 线上登录态截图未做：本机没有生产账号，也没有生产 MCP key/接口标识，注册账号会写生产 D1（红线，需先问）。线上确认走的是「构建产物已更新 + 鉴权行为不变」，登录态下的像素对照以本地 dev 为准。
- 「推一次 CMCC」未做：同样缺生产 key 与 CMCC 接口标识，且发出去会真实到达收件人设备。
- dev 悬浮层的 "1 Issue" 与本改动无关：未改动的 `/monitors`、`/schedules` 与未登录的 `/login` 也出现/消失，正常流程 `console` 无 error、无 4xx 请求。
- 本地验证用的 `.dev.vars`、`wrangler.jsonc`、`.wrangler/`（从 `/data/workspace/edgepush` 复制，补跑 0013/0014 迁移并插入 `sbverify` 演示数据）、`.next/` 均在 `.gitignore` 内，未入库；生产数据未触碰。

DONE
