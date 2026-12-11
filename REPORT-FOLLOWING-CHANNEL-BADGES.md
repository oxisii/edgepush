# REPORT-FOLLOWING-CHANNEL-BADGES 追踪列表通道徽章最多两个

## 任务与基线

- 简报：`/tmp/brief-onpush-following-legacy-type.md`（老关注类型识别已上线，本条为同文件追加小修）。
- 分支 `fix/following-legacy-platform-type`，工作树 `/data/workspace/onpush-following-legacy-type`，基底 `origin/main` = `b543dff`（含 ⓘ 浮窗防抖）。
- 范围：只改追踪列表（`app/(console)/following/following-manager.tsx`）。接口表 `components/endpoint-table.tsx` 一行没动（`git diff HEAD -- components/endpoint-table.tsx` 为空）。

## 现状与问题

原来 `ChannelBadges` 是 `flex max-w-[200px] flex-wrap gap-1`，通道全部铺开、塞满一行就换行：一条关注挂 3 个通道时行高从 49px 涨到 65px，4 个通道的条目把「通道」列顶到最大宽度还折两行；移动端次要行更是把全部通道名用「、」拼起来，长名字直接把名称行挤成两三行。

## 改动

1. 新增 `lib/following/channel-preview.ts`（纯函数，便于单测）：
   - `CHANNEL_PREVIEW_LIMIT = 2`。
   - `splitChannelPreview(items)`：不超过 2 个时 `{ shown: 全部, hidden: [] }`；超过时前 2 个进 `shown`、其余进 `hidden`，顺序不变，入参数组不被改写。
   - `channelNamesPreview(names)`：前两个名字用「、」连接，有多余的在末尾接一个 `…`；空列表返回空串（由调用方显示「未挂通道」）。
2. `app/(console)/following/following-manager.tsx`：
   - 桌面徽章区 `flex max-w-[200px] flex-wrap gap-1` → `flex w-[220px] flex-nowrap items-center gap-1 overflow-hidden`：宽度固定、不换行，通道再多也不撑列；单个徽章 `min-w-0` + 内层 `truncate`，极端长名字自己省略，不横向顶出去。
   - 多余通道收成一个 `…` 徽章，`title` 列出其余通道名（`hidden.map(c => c.name).join("、")`），不做悬浮浮窗——完整列表本来就在设置面板的通道多选里。
   - 移动端次要行由 `channels.map(name).join("、")` 改为 `channelNamesPreview(...)`，2 个及以下照常全显，3 个及以上是「A、B…」。

宽度取 220px 是实测定的：180px 时两个中等长度的通道名都会被切成「Via Clou…」「Edge Mai…」，等于把信息切掉了；220px 刚好容下两个常见通道名 + 省略号徽章，再长才省略。列宽 279px，比改动前的 262px 只多 17px，但不再随通道数量变化。

不动的部分：接口表徽章、设置面板通道多选、通道数据、`following_channels` 关联、类型识别（`followingTypeLabel`）、数据库与迁移。

## 验证

环境：Node 22.23.3 / pnpm 12.15.0，`node_modules` 用 `cp -al` 硬链接克隆自主工作树；本地 `next dev`（Turbopack）+ 本地 D1（miniflare，`wrangler d1 execute --local`，只写本地库，生产 D1 全程只读、未写入）+ mock 数据；登录本地库账号 `local` 走 Credentials 拿真会话，Playwright 真渲染。

mock 数据（本地 D1）：4 个通知通道（`本地 Telegram 群`、`Edge Mail 飞书`、`Via CloudMail`、`备用邮箱通知`），7 条追踪分别挂 1 / 0 / 1 / 1 / 4 / 3 / 2 个通道，另造一个挂 4 个通道的接口做接口表回归。两条老关注（`蓝点网订阅频道`、`ResetNOW`，`type=rss` + `/telegram/channel/...`）保留原样，类型列仍要显示 Telegram。

静态与单测（最终代码上重跑）：

- `pnpm exec tsc --noEmit`：0 错误（`TSC_EXIT=0`）。
- `pnpm exec vitest run`：11 个文件 / 153 项全通过（含新增 `tests/following-channel-preview.test.ts` 7 项：上限为 2、0/1/2 个全显、3 个与 4 个的切分与顺序、入参不被改写、移动端 0/1/2/3+ 名字拼接）。
- `pnpm build`：通过（`✓ Compiled successfully`，`BUILD_EXIT=0`）。

真渲染（1280×900 桌面 / 390×844 移动；「改后」与「改前」同一份 mock 数据、同一个登录态，改前是 `git checkout --` 回原组件后再跑一遍）：

| 追踪 | 通道数 | 改前（桌面徽章） | 改后（桌面徽章） | 改后移动次要行 |
| --- | --- | --- | --- | --- |
| vercel/next.js | 1 | 本地 Telegram 群 | 本地 Telegram 群 | 本地 Telegram 群 |
| 示例博客 | 0 | 未挂通道 | 未挂通道 | 未挂通道 |
| MKBHD | 1 | 本地 Telegram 群 | 本地 Telegram 群 | 本地 Telegram 群 |
| Elon Musk | 1 | Via CloudMail | Via CloudMail | Via CloudMail |
| 某个 Telegram 频道 | 4 | 4 个徽章，折 2 行 | Via CloudMail / Edge Mail 飞书 / …（其余 2 个） | Via CloudMail、Edge Mail 飞书… |
| ResetNOW | 3 | 3 个徽章，折 2 行 | Via CloudMail / Edge Mail 飞书 / …（其余 1 个） | Via CloudMail、Edge Mail 飞书… |
| 蓝点网订阅频道 | 2 | 2 个徽章，折 2 行 | Edge Mail 飞书 / 本地 Telegram 群（无省略号） | Edge Mail 飞书、本地 Telegram 群 |

几何量与截图（同一表格、同一视口）：

- 「通道」列：改前 262px、含 3 个及以上通道的行高 65px（两行徽章）；改后列宽 279px、7 行行高全部 49px（单行）。改动后列宽不随通道数量变化。
- 徽章区容器：`badgeWrapWidth = 220`、`flex-wrap = nowrap`，与通道数无关。
- 省略号 `…` 徽章的 `title`：`某个 Telegram 频道` → `备用邮箱通知、本地 Telegram 群`；`ResetNOW` → `本地 Telegram 群`（只列被省略的那些）。前两个徽章的 `title` 仍是通道类型（`通用 Webhook` / `飞书群机器人` / `Telegram 机器人`），与原来一致。
- 设置面板（点 `某个 Telegram 频道` 的「设置」）：通道多选 4 个选项、4 个勾选全在，列表省略不影响编辑；面板里读到的通道名是完整的。
- 接口表回归：`/endpoints` 的 `本地验证接口` 挂 4 个通道，仍全部显示、无省略号；该页截图改动前后 **MD5 完全一致**（`be5b2fccc01079e3c96767d4d8d2b449`），说明接口表渲染没被波及。
- 类型识别回归：桌面类型列与移动次要行，两条老关注仍是 Telegram，新建 RSSHub 目标仍是 Telegram / X / YouTube，纯 RSS 仍是 RSS，GitHub 仍是 GitHub。

截图：`/tmp/badges-after-{desktop,mobile,panel,endpoints}.png`，对照 `/tmp/badges-before-{desktop,mobile,panel,endpoints}.png`。

## 已知边界

- 单个通道名超过约 90px 时会被省略号截断（`truncate`），完整名字在徽章的 `title`（类型）之外的设置面板里；这是把列宽钉死的代价，取舍是「列不撑变形」优先。
- 省略号的 `title` 用浏览器原生 tooltip，不是本站 ⓘ 那种浮窗；触屏上点不出来，但完整列表在设置面板本来就能看。
- 列表省略只作用于展示，`following_channels` 关联与推送链路一行没改，`/api/followings` 返回的仍是完整通道数组（`refresh()` 后列表同样按前 2 个显示）。
- 接口表按简报明确要求保持全部展示，通道特别多时它仍会折行，这是既有行为，不是本次遗漏。

## 提交与推送

本分支提交（`fix: 追踪列表通道徽章最多两个，多余的收省略号`），推到 `origin fix/following-legacy-platform-type`（分支已合过一次 main、远端是上一次的 squash 提交，故用 `--force-with-lease`）。未合 main、未部署，按要求交给协调员。

DONE
