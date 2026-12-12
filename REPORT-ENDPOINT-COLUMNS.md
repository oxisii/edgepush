# REPORT-ENDPOINT-COLUMNS 推送接口列表名称列固定、通知渠道列占剩余宽度

## 任务与基线

- 简报：`/tmp/brief-onpush-endpoint-columns.md`（Roye 2026-12-12 18:22 截图定：名称列固定够用、通知渠道列左移占剩余空间、多展示几个徽章）。
- 工作树 `/data/workspace/onpush-endpoint-columns`，分支 `fix/endpoint-column-widths`，基底 `origin/main` = `017e648`。主 checkout `/data/workspace/edgepush` 的分支没动。
- 只动展示布局：无迁移、无 schema 变更，生产 D1 全程未连；本地 D1（miniflare，`.wrangler/state`，gitignore）只灌 mock 数据。

## 一、列宽：名称固定、渠道吃剩余

表格是 `table-fixed`。改前列宽全部有指定值（名称 `lg:w-[15rem]`、渠道 `lg:w-[244px]`、状态 `w-[88px]`、操作 `sm:w-[80px]`），`table-fixed` 在没有 auto 列时把富余宽度按比例摊给所有列，所以 1280 下名称被摊到 356px、渠道 362px，而徽章区自己钉死 220px —— 右侧一片空白正是这么来的。

改法是把「渠道」列变成唯一的 auto 列：删掉它的 `lg:w-[244px]`，名称列保持 `w-auto sm:w-[12rem] lg:w-[15rem]`（在 `lg` 起因为不再被摊宽，`15rem` 才真正生效）。于是名称固定在 240px（`sm`～`lg` 之间 192px），渠道列拿走剩下的全部宽度，状态 88px / 操作 80px 不再被摊大。

| 视口 | 名称 | 通知渠道 | 状态 | 操作 | 徽章区 |
| --- | --- | --- | --- | --- | --- |
| 1440 | 397 → **240** | 403 → **670** | 146 → **88** | 132 → **80** | 220 → **646** |
| 1280 | 356 → **240** | 362 → **558** | 130 → **88** | 119 → **80** | 220 → **534** |
| 1024 | 261 → **240** | 266 → **302** | 96 → **88** | 87 → **80** | 220 → **278** |
| 768 | 192 → **192** | 302 → **302** | 88 → **88** | 80 → **80** | 220 → **278** |

（768 起渠道列本来就是 auto，本次不变；`lg:min-w-[42rem]` 未改。）

## 二、徽章宽度随列宽走

`components/channel-badges.tsx` 的容器由 `w-[220px] max-w-full` 改为 `w-full min-w-0 max-w-full`：宽度跟着单元格走，`fitChannelBadges` 与三个常量（间距 6、省略徽章 28、最小可截断 44）一行没改，所以「够就全显、单个长名在徽章内截断、放不下才收 `…`、`…` 的 title 列被隐藏的名字」口径原样保留。

1280×900 实测（mock：6 个接口，分别挂 6 / 4 / 2 / 1（长名）/ 0 / 1 个通道）：

| 接口 | 徽章区 | 实际渲染 |
| --- | --- | --- |
| CloudMail 接口（6 个） | 534 | 备用邮箱通知 / Via CloudMail / Edge Mail 飞书 / 本地 Telegram 群 / 飞书 / Bark —— 6 个全显、无 `…`（改前 2 个 + `…`） |
| 本地验证接口（4 个） | 534 | 备用邮箱通知 / Via CloudMail / 本地 Telegram 群 / 群A —— 全显（改前 2 个 + `…`） |
| 接收 GitHub 与 RSSHub 更新后统一分发到家庭群的推送接口（2 个） | 534 | Edge Mail 飞书 / 本地 Telegram 群 —— 全显；名称列截断为「接收 GitHub 与 RSSHub 更新后统…」 |
| 只挂一个长名渠道的接口（1 个长名） | 534 | 单个徽章 276px 全名不截断 |
| 没有配置渠道的接口（0 个） | — | 未配置渠道 |

1024×800（徽章区 278）同一批数据：

| 接口 | 实际渲染 |
| --- | --- |
| CloudMail 接口 | 备用邮箱通知 / Via CloudMail / Edge Mail 飞书（截断到 57px，title「飞书群机器人｜Edge Mail 飞书」）/ `…`（title「本地 Telegram 群、飞书、Bark」） |
| 本地验证接口 | 备用邮箱通知 / Via CloudMail / 本地 Telegram 群（截断到 57px，title 全名）/ `…`（title「群A」） |
| 只挂一个长名渠道的接口 | 单个徽章 276px 全名（278 刚好放得下） |

缩放重适配（同一个页面会话里只改视口、不刷新）：1280 → 1024 徽章区 534 → 278、CloudMail 接口 6 个 → 3 个 + `…`；再 → 1440 徽章区 646、6 个全显；回到 1280 恢复 534 / 6 个。`ResizeObserver` 那条链路没有因为宽度不再固定而失效。

行高：全部 53px（深色 52.5px），与改前一致，没有被徽章数量或列宽撑变形。

## 三、追踪列表

`app/(console)/following/following-table.tsx` 一行没改，共用同一个 `ChannelBadges`，徽章区因此跟着「通道」列（`lg:w-[200px]`，内容宽 176px）走。

1440 / 1280 / 1024 / 768 四个视口的表头列宽与每行徽章渲染与改前逐字节一致（改前/改后几何 JSON 比对结果 `rows identical`），1280 实测：

| 追踪 | 徽章区 | 实际渲染 |
| --- | --- | --- |
| ResetNOW（3 个） | 176 | 备用邮箱通知[通用 Webhook] / Via CloudMail[通用 Webhook｜Via CloudMail] / `…`[群A] |
| 蓝点网订阅频道（2 个） | 176 | Via CloudMail / Edge Mail 飞书（截断，title「飞书群机器人｜Edge Mail 飞书」） |
| MKBHD（1 个） | 176 | Via CloudMail[通用 Webhook] |
| 某个 Telegram 频道（4 个） | 176 | 备用邮箱通知 / Via CloudMail / `…`[Edge Mail 飞书、本地 Telegram 群] |
| 示例博客（0 个） | — | 未挂通道 |
| vercel/next.js（1 个） | 176 | 本地 Telegram 群[Telegram 机器人] |

行高全部 49px（蓝点网那条因 last_error 副行 62px，与改前一致）。

## 四、移动端不回归

390×844 与 360×740 下，接口列表与追踪列表的表头、单元格宽度、行高、次要行徽章内容与改前完全一致（几何 JSON 比对 `IDENTICAL`）：

- 接口列表只剩「名称 / 操作」两列（名称 390 下 300、360 下 270；操作 56），次要行徽章仍是 `max-w-[220px]`，390/360 下实测徽章区 220、行高 65 / 61 / 65 / 65 / 65 / 64.5。
- `…` 菜单（`RowActions`）桌面与移动都实测点开：复制链接 / 测试推送 / 设置 / 删除，四项齐全。
- 搜索框输入「CloudMail」仍正常过滤出两条（本地验证接口、CloudMail 接口）。
- 四个视口 + 两档移动端，`document.scrollWidth == scrollWidth` 无横向溢出（1440/1280/1024/768/390/360 的 `docOverflow` 全是 0）。

## 五、深色

深色偏好（`localStorage.onpush-mode=dark`）下同一批视口重跑：列宽、徽章区宽度、徽章数量、行高与浅色逐项相同（1440 240/670/88/80/646、1280 240/558/88/80/534、1024 240/302/88/80/278、768 192/302/88/80/278，移动 220），截图 `endpoints-1280-dark.png` 里 6 个徽章底色一致、无溢出。

深色偏好下切页会有一条 React hydration 提示（`data-mode` 服务端 light / 客户端 dark），来源是 `app/layout.tsx` 里既有的主题脚本；本次未改的 `/channels`、`/settings` 同样出现（每页各一条），说明不是本线引入。

## 改动文件

- 改 `components/channel-badges.tsx`：容器 `w-[220px]` → `w-full min-w-0`（保留 `max-w-full`），宽度随所在列，其余测量、适配、`title` 逻辑不动。
- 改 `components/endpoint-table.tsx`：「通知渠道」表头去掉 `lg:w-[244px]`，成为唯一 auto 列；名称/状态/操作列不变。
- 改 `tests/channel-badge-fit.test.ts`：新增一项「宽度随列宽走」（同一组 6 个徽章 176px 下收 `…`、534px 下全显、自然宽度即全显边界），其余 9 项不动。

## 验证

环境：Node 22.23.3 / pnpm 12.15.0；`node_modules` 由 `cp -al` 硬链接克隆自主 checkout（gitignore，未提交）；`next dev --turbopack`（3210）+ 本地 D1（`.wrangler/state`，只写本地）；本地账号 `local` 走 Credentials 拿真会话；Playwright 1.56 + 系统 Chromium（`/usr/bin/chromium`），脚本 `/tmp/pw/audit.js`（四视口 × 两列表 × 深浅色 + 两档移动端几何与截图）、`/tmp/pw/interact.js`（缩放重适配、`…` 菜单、搜索）、`/tmp/pw/hydration.js`（深色控制台核对），截图在 `/tmp/endpoint-cols/{before,after,after-dark,interact}/`。

- `pnpm exec tsc --noEmit`：0 错误（`TSC_EXIT=0`）。
- `pnpm exec vitest run`：17 个文件 / 242 项全通过（`VITEST_EXIT=0`）。
- `pnpm build`：`✓ Compiled successfully in 5.3s`，`BUILD_EXIT=0`。

## 边界与未做

- 名称列固定在 240px（`sm`～`lg` 之间 192px）；超过这个宽度的接口名按既有 `truncate` 省略，名称本身没有加 `title`，完整名字仍在编辑弹窗里。
- 追踪列表的「通道」列仍是 200px（徽章区 176），与改前一致；简报只要求同一组件、同规格跟随，没有要求把追踪的通道列也放宽，所以没动它的列宽。
- 接口列表移动端次要行的徽章区仍以 220px 封顶（`max-w-[220px]`），360/390 实测与改前像素级一致。
- 状态列 88px、操作列 80px 现在不再被表格摊宽，仍是 768 下就在用的那两档，状态徽章与 `…` 按钮实测未挤。
- 未合 main、未部署。

DONE
