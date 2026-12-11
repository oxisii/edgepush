# 追踪页顶部横条布局：测试连接与新建追踪合成一根条

分支 `fix/following-topbar-layout`，基底 `origin/main`（5be4ef3）。按简报只动顶部布局，功能逻辑与按钮样式未改。

## 改动

`app/(console)/following/following-manager.tsx`：

- 横向一根 `kumo-panel`：左侧 `RSSHub` + 「已配置/未配置」徽章 + 测试结果文字（无结果时是常驻说明）；右侧一组 `[测试连接] [新建追踪]`，`gap-2` 相邻、`ml-auto` 靠右、`shrink-0` 成组。
- 删掉横条下方原来单独占一行、右对齐的「新建追踪」按钮行。
- 常驻说明抽成 `rsshubHint`，同一份文字用于横条内文字与 `title`（截断时悬浮可看全文）。
- 已配置态：说明/结果文字单行 `truncate`，出现或消失只换文字、不改高度，横条不被撑动。
- 未配置态：说明文字允许自然换行（该态下按钮 `disabled`，文字不会在会话内变化，换行同样不产生跳动），移动端说明落在 `RSSHub 未配置` 下面独占整宽，避免挤成窄列。
- 测试连接点击、`/api/followings/rsshub-test` 调用、`disabled={rsshubBusy || !rsshub.configured}`、新建追踪 `openCreate` 全部沿用原样；测试连接仍 `variant="outline"`，新建追踪仍是主按钮（default）。

## 验收

### 静态

- `npx tsc --noEmit`：0 错误。
- `npm test`（`vitest run`，`tests/**/*.test.ts`）：11 个文件 164 个测试全通过。
- `pnpm build`：通过，`/following` 路由正常生成。

### 本地 dev 真浏览器（Chromium 1255 + playwright-core，本地 D1，next dev --turbopack）

环境：`.wrangler` 本地 D1 应用 0000–0018 迁移；本地账号经 `/api/register` + 登录页创建；`RSSHUB_BASE_URL` 指向真实公开实例 `https://rsshub.rssforever.com` 以走通成功分支。登录与页面全程 0 条 console 错误。

桌面 1440×900，已配置态：

| 量测 | 点「测试连接」前 | 点后（文字变成「连接成功」） |
| --- | --- | --- |
| 横条 rect | x304 y88 w1080 **h50** | x304 y88 w1080 **h50** |
| 测试连接 rect | x1225 y99 w70 h28 | x1225 y99 w70 h28 |
| 新建追踪 rect | x1303 y99 w68 h28 | x1303 y99 w68 h28 |
| 两按钮间距 | 8px | 8px |
| 两按钮同一行 | 是（y 差 0） | 是（y 差 0） |
| 新建追踪在横条内、距右内边距 | 是，13px | 是，13px |
| 全页「新建追踪」按钮数 | 1（无横条下方独立行） | 1 |
| 页面横向溢出 | 无（scrollW=clientW=1440） | 无 |

移动端 390×844，已配置态：

| 量测 | 前 | 点「测试连接」后 |
| --- | --- | --- |
| 横条 rect | x16 y88 w358 **h78** | x16 y88 w358 **h78** |
| 测试连接 rect | x215 y127 w70 h28 | x215 y127 w70 h28 |
| 新建追踪 rect | x293 y127 w68 h28 | x293 y127 w68 h28 |
| 两按钮间距 / 同一行 | 8px / 是 | 8px / 是 |
| 说明文字 | 单行截断（`实例由部署注入（仓库机密 RSSHUB_…`） | 单行「连接成功」 |
| 页面横向溢出 | 无（scrollW=clientW=390） | 无 |

- 失败分支同样量过（实例指向连不通的地址）：文字为「无法连接到该实例（http://127.0.0.1:1200/healthz）」，横条仍是桌面 50px / 390px 78px，两按钮位置不变。
- 点「新建追踪」正常开弹窗：`role=dialog`，标题「新建追踪」，高 450px，表单项齐全。
- 未配置态（去掉 `RSSHUB_BASE_URL`）：徽章「未配置」、测试连接 `disabled=true`（禁用逻辑保持），说明全文可读（桌面 2 行横条 54px；390px 下 4 行横条 146px），两按钮仍相邻成组、无横向溢出。
- 深色模式（`data-mode=dark`）：桌面横条 50px、390px 78px，按钮同为 8px 相邻同一行，无溢出。计算样式：测试连接 `bg oklch(0.18 0.006 286) / border oklch(0.46 0.008 286)`（次级样式），新建追踪 `bg oklch(0.42 0 0) / text oklch(0.98 0 0)`（主按钮），与改动前一致。

截图（本地临时目录，未入库）：`/tmp/topbar-desktop-before.png`、`/tmp/topbar-desktop-after.png`、`/tmp/topbar-desktop-dialog.png`、`/tmp/topbar-mobile-390.png`、`/tmp/topbar-mobile-390-after.png`、`/tmp/topbar-dark-desktop.png`、`/tmp/topbar-dark-mobile.png`、`/tmp/topbar-unconfig-desktop.png`、`/tmp/topbar-unconfig-mobile.png`。

## 取舍与说明

- 已配置态常驻说明在窄屏单行截断，全文靠 `title` 悬浮查看；这是为「测试结果出现/消失横条不跳动」付出的代价，换成多行会让「连接成功」与长说明之间来回改变横条高度。
- 未配置态的说明保持可换行，因为该态下测试按钮禁用、文字不变，无跳动风险，且这段是配置指引，截断会丢信息。
- 工作树 `node_modules` 原符号链接会打断 Turbopack，已换成 `cp -al` 硬链接克隆（gitignore，未入库）；`.env`、`.dev.vars`、`wrangler.jsonc`、`.wrangler` 均为本地 gitignore 文件。数据库未改：无新增 D1 迁移，未对生产 D1 读写任何数据。
- 空状态文案「还没有追踪，点击右上角新建一个」未改，新建入口仍在顶部横条右侧。

DONE
