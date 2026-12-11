# REPORT-ENDPOINT-BADGES 渠道徽章一行动态显示、追踪页顶部、MCP 密钥菜单、全页面按钮位置与尺寸统一

## 任务与基线

- 简报：`/tmp/brief-onpush-endpoint-badges.md`（含「追加」「追加二」「追加三」「追加四」四节，简报为准）。
- 工作树 `/data/workspace/onpush-endpoint-badges`，分支 `fix/endpoint-channel-badges`，基底 `origin/main` = `9eda9dc`（侧栏去掉状态页入口、接口文案统一改「推送接口」）。
- 第一轮（3fb7f61）交付「追加」「追加二」两项：渠道徽章一行动态显示、追踪页顶部搜索与紧凑 RSSHub 横条、MCP 密钥菜单文案与警示色，本轮未重做、未回退。第二轮在同一分支追加「追加三」（页面功能按钮位置统一）与「追加四」（按钮尺寸统一）。
- 主 checkout `/data/workspace/edgepush` 的分支没动；数据库零改动：无 D1 迁移、无 schema 变更；本地 D1（miniflare，`.wrangler/state`，gitignore）只灌 mock 数据，生产 D1 全程未连。

## 一、推送接口列表通知渠道徽标

旧实现是 `min-h-[2.875rem]` + `flex-wrap`：徽章全部铺开、换行、预留两行高度，名字长短和列宽互相撑。现在改由共用组件 `components/channel-badges.tsx` 渲染：

- **一行不换行**：容器 `flex h-5 flex-nowrap items-center gap-1.5 overflow-hidden`，行高固定 20px（徽章本体高度），删掉了两行预留高度。
- **固定总宽 220px**（`w-[220px] max-w-full`），与追踪列表同宽；「通知渠道」列在 `lg` 起固定为 `244px`（220 + 单元格左右 padding 24），列不再随徽章数量变化。
- **动态适配**：先按自然宽度量出每个徽章，再用纯函数 `lib/channel-badge-fit.ts` 的 `fitChannelBadges(widths, available)` 决定显示几个：
  - 全放得下 → 全部显示，不截断、不收省略号；
  - 单个名字过长 → 徽章内 `truncate` 省略，宽度撑满可用宽度，`title` 给全名；
  - 放不下的徽章 → 收成一个 `…` 徽章，`title` 用「、」列出被隐藏的渠道名；
  - 省略徽章宽度（28px）、徽章间距（6px）、最小可截断宽度（44px）都是显式常量，先预留省略位再排版，避免「最后发现放不下」的抖动。
- **缩放重适配**：`ResizeObserver` 同时观察容器与测量层，窗口/列宽变化时重新量、重新分配；数据本身变化（渠道改名、数量变）也会因为 `names` 依赖重新测量。
- **移动端次要行**：同一个组件、`className="mt-1 w-full max-w-[220px] sm:hidden"`，窄到 220px 以下时按 `max-w-full` 收缩并继续截断/收省略，和桌面同一口径；空渠道显示「未配置渠道」。
- 服务端首帧渲染全部徽章（`flex-nowrap overflow-hidden` 不会换行、不会撑破），`useLayoutEffect` 在首绘前完成测量和收敛，不出现空行闪烁。

真渲染（1280×900，mock：5 个通道名长短不一 + 一个 6 短名的接口）：

| 接口 | 行高 | 徽章区 | 实际渲染 |
| --- | --- | --- | --- |
| 短名多徽章（4 个中等名） | 53px | 220px | 备用邮箱通知 / Via CloudMail / …（title `Edge Mail 飞书、本地 Telegram 群`） |
| 单个长名（40 字） | 53px | 220px | 单个徽章占满 220px、内部省略号，title 为全名 |
| 多个长名混合 | 53px | 220px | Via CloudMail / Edge Mail 飞书（截断、title 全名）/ …（title 长名） |
| 六个短名渠道 | 53px | 220px | 群A / 飞书 / 邮件 / Bark / …（title `QQ、短信`） |
| 没有渠道 | 53px | — | 未配置渠道 |

列宽（1280）：名称 356 / 通知渠道 362 / 状态 130 / 操作 119，六行完全一致，行高全部 53px、徽章区全部 220×20。

缩放扫（同一页面连续改视口）：

| 视口 | 通知渠道列 | 徽章区宽 | 六个短名渠道渲染 |
| --- | --- | --- | --- |
| 1440 / 1280 / 1024 / 900 / 768 | 403 / 362 / 266 / 434 / 302 | 220 | 4 个 + … |
| 640 | 174 | 150 | 2 个 + …（群A / 飞书 / …） |

从 220 掉到 150 时徽章数同步变少、回到 1280 又恢复，说明 `ResizeObserver` 生效而不是一次性测量。

## 二、追踪列表通道徽章

- 删掉 PR #47 的「最多 2 个」`splitChannelPreview` 展示分支，改为同一个 `ChannelBadges` 组件：固定 220px、一行、长名省略、放不下收 `…`。`lib/following/channel-preview.ts` 只保留移动端次要行仍在用的 `channelNamesPreview`（其单测不受影响）。
- 徽章的 `title`：未截断时是通道类型（沿用 PR #47 口径），被截断时拼成「类型｜全名」；`…` 徽章的 title 只列被隐藏的名字。
- 空通道沿用「未挂通道」。

真渲染（1280，6 条追踪挂 1 / 2 / 3 / 4 个通道）：

| 追踪 | 行高 | 徽章区 | 实际渲染 |
| --- | --- | --- | --- |
| 两个短名追踪 | 49px | 220px | Edge Mail 飞书 / 本地 Telegram 群 |
| 混合长通道名追踪 | 49px | 220px | Via CloudMail / Edge Mail 飞书（截断）/ …（长名） |
| 示例博客 | 49px | — | 未挂通道 |
| MKBHD | 49px | 220px | 备用邮箱通知 / Via CloudMail / …（Edge Mail 飞书） |
| 某个 Telegram 频道 | 49px | 220px | 备用邮箱通知 / Via CloudMail / …（Edge Mail 飞书、本地 Telegram 群） |
| vercel/next.js | 49px | 220px | 本地 Telegram 群 |

全部单行 49px，列宽不随通道数变化。

## 三、追踪页顶部

- 左边搜索框，直接复用 `components/search-input.tsx`（与推送接口/通知渠道页同一个组件、同一尺寸：宽 384px、高 40px），按名称过滤：`lib/following/search.ts` 的 `filterFollowingsByName`，大小写不敏感、空格分词全命中，名字原始值与去平台后缀后的值都参与匹配；没有命中渲染「未找到匹配的追踪」，列表本身为空仍走原来的空面板文案。
- RSSHub 横条缩到右侧、与搜索框同行同高（都是 40px，1280 下搜索框 x=280…664、横条 x=957…1248，两者 y 都是 88）；`sm:shrink-0` 保证窄视口时收缩的是搜索框而不是横条内容。
- 横条文案不再出现 `RSSHUB_BASE_URL` / `RSSHUB_ACCESS_KEY`：
  - 已配置且没测过 → 只剩「RSSHub + 已配置」徽标（1280 下整条 291px）；
  - 已配置且有测试结果 → 追加测试结果文字；
  - 未配置 → 「未配置实例，需先在仓库机密里配置并部署」（仍是指引，但不写变量名），测试连接按钮置灰。
- 「测试连接」「新建追踪」在横条内相邻靠右：1280 下按钮 x=1089、1167，都在横条内、成组。

顶部横条扫（搜索框与横条几何）：

| 视口 | 搜索框 | 横条 | 同行同高 | 文档溢出 |
| --- | --- | --- | --- | --- |
| 1440 | 384×40 @304 | 291×40 @1093 | 是 | 无（1440=1440） |
| 1280 | 384×40 @280 | 291×40 @957 | 是 | 无 |
| 1024 | 384×40 @280 | 291×40 @701 | 是 | 无 |
| 768 | 361×40 @84 | 291×40 @457 | 是 | 无 |
| 640 | 233×40 @84 | 291×40 @329 | 是 | 无（640=640），按钮 461/539 仍在横条内 |

- 移动端 390×844：搜索框独占一行（343×40），横条在下一行（343×46），按钮在横条内靠右成组（x=200 / 278，末位到 346，横条右边 359），页面无横向溢出（`scrollWidth` 375 = `clientWidth` 375）。未配置态横条在 390 下增高到 94px（指引文字换行 + 按钮另起一行靠右），同样不溢出。
- 未配置态是另起一个 `next dev`（`.dev.vars` 去掉 `RSSHUB_BASE_URL`）实测的：横条文字「RSSHub 未配置 未配置实例，需先在仓库机密里配置并部署」，`hasVarNames=false`，测试连接 `disabled=true`。

## 四、MCP 密钥菜单文案与颜色

- 菜单：「修改名字」→「更改备注」，「重新生成」→「重置密钥」；「复制密钥」「修改权限」不动，「删除」保持 `text-kumo-text-danger`。
- 新增 `--kumo-text-warning`（浅色 `oklch(58% 0.15 62)`、深色 `oklch(80% 0.14 74)`），在 `tailwind.config.ts` 挂成 `text-kumo-text-warning`。「重置密钥」用橙色系，与普通项和删除的三档实测颜色：普通项 `oklch(0.21 0.006 285.885)`（深色 `oklch(0.96 0.004 286)`）、重置 `oklch(0.58 0.15 62)`（深色 `oklch(0.8 0.14 74)`）、删除 `oklch(0.505 0.213 27.518)`（深色 `oklch(0.78 0.14 25)`），三者肉眼可区分。
- 「更改备注」弹窗：标题「更改备注」、说明「备注只用于区分密钥，不影响密钥本身」、字段标签「备注」、成功后 toast「备注已更新」；数据字段仍是 `name`，接口不动。
- 「重置密钥」弹窗：由 `window.confirm` 换成 AlertDialog，标题「重置密钥」，正文「重置「{备注}」的密钥后旧密钥立即失效，需要把新密钥更新到客户端里」（保留旧密钥立即失效的提示），确认按钮用橙色描边（浅色 `border/color oklch(0.58 0.15 62)`、深色 `oklch(0.8 0.14 74)`，背景透明），成功后 toast「密钥已重置」并照旧弹出「密钥已生成」显示新密钥。
- 真浏览器走通两条链路：改备注 → 行内名字变、toast「备注已更新」；重置密钥 → 确认弹窗 → 新密钥 `opm_…` 弹出、toast「密钥已重置」。

## 五、全页面功能按钮位置统一（追加三）

基准是追踪页顶部：一行，搜索框在左，功能按钮在右上，次要按钮贴主按钮左侧。盘查发现旧实现有四套写法，位置尺寸各不相同：

- `kumo-toolbar` + `kumo-toolbar-actions`（推送接口、通知渠道）：搜索在左、主按钮在右上，但移动端按钮被 `w-full` 拉成整行宽。
- `mb-3 flex justify-end`（心跳监控、定时推送、Webhook 集成）：只有按钮一行 28px 高，行高与有搜索框的页不同。
- `mb-3 flex flex-wrap justify-between`（健康检查）：左侧文字链接、右侧两个按钮。
- 无工具栏（MCP 密钥）：创建按钮在表格下方左下角。

统一做法是新增共用 `components/shell/page-toolbar.tsx`，导出 `PageToolbar`（一行，`mb-4`、`sm:min-h-10 sm:flex-row sm:items-center`；`start` 在左，`actions` 在右并 `sm:ml-auto`），以及 `ToolbarButton`（主按钮）、`ToolbarSecondaryButton`（次要按钮）。八个页面全部改用它，删掉 `globals.css` 里已无引用的 `.kumo-toolbar` / `.kumo-toolbar-actions` 三条规则，不再逐页写布局类。

1280×900 实测（同一登录会话逐页切路由，Playwright 量 `getBoundingClientRect`）：

| 页面 | 改前主按钮 | 改前次要按钮 | 改后主按钮 | 改后次要按钮 |
| --- | --- | --- | --- | --- |
| 推送接口 | 新建 68×28 @x1180 y94（右上） | — | 新建 68×28 @x1180 y94（不变） | — |
| 通知渠道 | 新建 68×28 @x1180 y94（右上） | — | 新建 68×28 @x1180 y94（不变） | — |
| 健康检查 | 新建监控 68×28 @x1180 y88 | 公开状态页 82×28 @x1090 y88 | 新建监控 68×28 @x1180 y94 | 公开状态页 82×28 @x1090 y94 |
| 心跳监控 | 新建心跳 68×28 @x1180 y88 | — | 新建心跳 68×28 @x1180 y94 | — |
| 定时推送 | 新建定时推送 92×28 @x1156 y88 | — | 新建定时推送 92×28 @x1156 y94 | — |
| Webhook 集成 | 新建集成 68×28 @x1180 y88 | — | 新建集成 68×28 @x1180 y94 | — |
| MCP 密钥 | 创建密钥 76×36 @x280 y248（表格下方左侧） | — | 创建密钥 68×28 @x1180 y94（右上） | — |
| 追踪 | 新建追踪 68×28 @x1167 y94（右上） | 测试连接 70×28 @x1089 y94 | 新建追踪 68×28 @x1167 y94（基准不动） | 测试连接 70×28 @x1089 y94 |

- 八页主按钮右缘统一落在 x=1248（内容右边界），同一行的 `y=94`；有搜索框的三页搜索框同为 384×40 @x280 y88。
- 次要按钮与主按钮间距 8px（`gap-2`）：健康检查 1090…1172 对 1180，追踪 1089…1159 对 1167。
- 工具栏行统一 40px 高（`sm:min-h-10`），因此列表/面板起点从各页原来的 128/88 收敛到 1280 下一致的 y=144。
- 搜索框所在行、搜索框宽度、图标按钮位置都不动；健康检查左侧「心跳监控 →」文字链接保留在左（`self-start`，只是不再拉伸成整行）。
- 移动端 390×844：有搜索框的页搜索占一行、按钮右对齐在其下一行（推送接口 `新建` 68×28 @x306 y136，通知渠道 @x291 y136）；无搜索框的页按钮直接在第一行右对齐（心跳监控/定时推送/集成/MCP 均 y88，右缘 374）；健康检查链接一行、按钮一行（y116，右缘 374）。改前推送接口/通知渠道的按钮在移动端是整行宽（358×28 / 343×28），现在与追踪页同口径为右对齐自适应宽。
- 全页 `scrollWidth == clientWidth`（390 下 390=390、375=375），无横向溢出。
- 只动布局容器与按钮组件挂载，八个新建/创建弹窗、行内操作、搜索过滤、RSSHub 测试连接逻辑全部未改；真浏览器点开八页的「新建/创建」入口，弹窗均正常弹出（`[role=dialog]` 计数 1）。

## 六、按钮尺寸统一（追加四）

盘查结论：页面级主按钮此前三种尺寸——`size="sm"`（h-7 / 28px、px-2.5、text-xs、rounded-md，推送接口、通知渠道、健康检查、心跳监控、定时推送、Webhook 集成、追踪）与 MCP 的 `size` 默认（h-9 / 36px、px-3、text-sm）。

统一到既有 `size="sm"` 一档（所有页面的功能按钮本来就在这一档，只有 MCP 例外），并由共用组件固定，页面不再自己写尺寸：

- 主按钮：`ToolbarButton` = `Button size="sm"`（默认 variant）→ 高 28px、左右内边距 10px、字号 12px、圆角 6px。
- 次要按钮：`ToolbarSecondaryButton` = `Button size="sm" variant="outline"` → 与主按钮完全同高同内边距同字号，仅描边样式不同。
- 实测八页主按钮高度全部 28px、`font-size` 全部 12px、`padding-left/right` 全部 10px；次要按钮同样 28px / 12px / 10px（健康检查 82×28、追踪 70×28）。MCP 创建按钮由 76×36 / 13px / 12px 内边距收敛为 68×28 / 12px / 10px。
- 移动端同一口径：390 下同为 28px 高、12px 字号、10px 内边距，无整行拉伸。
- 表格行操作按钮本来就是 `size="sm"`，本轮把 Webhook 集成行按钮补上与其它页相同的 `px-1.5 sm:px-2.5` 紧凑内边距；实测五个有文本行按钮的页（健康检查、心跳监控、定时推送、Webhook 集成、追踪）行按钮统一 28px / 12px / 桌面 10px（移动 6px）。
- 深色模式实测几何与浅色完全一致（八页按钮 28px、y94、右缘 1248、无溢出）。

## 改动文件

- 新增 `components/channel-badges.tsx`（共用徽章：测量层 + `ResizeObserver` + 渲染）。
- 新增 `lib/channel-badge-fit.ts`（纯函数适配算法与常量）。
- 新增 `lib/following/search.ts`（名称过滤）。
- 新增 `tests/channel-badge-fit.test.ts`（10 项）、`tests/following-search.test.ts`（7 项）。
- 新增 `components/shell/page-toolbar.tsx`（`PageToolbar` / `ToolbarButton` / `ToolbarSecondaryButton`）。
- 改 `components/endpoint-table.tsx`：删本地 `ChannelBadges`，接入共用组件；通知渠道列 `lg:w-[244px]`；`lg:min-w-[42rem]`；移动端次要行用共用组件；工具栏换 `PageToolbar`。
- 改 `components/channel-table.tsx`：工具栏换 `PageToolbar`。
- 改 `components/endpoint-dialog.tsx`、`components/channel-dialog.tsx`：新建入口按钮去掉移动端整行宽，与共用按钮同尺寸。
- 改 `app/(console)/following/following-manager.tsx`：删本地 `ChannelBadges` 与 `splitChannelPreview` 引用；顶部换 `PageToolbar`（搜索框 + 紧凑 RSSHub 横条 + 两个共用按钮）；表格接入 `filteredList` 与共用组件。
- 改 `app/(console)/monitors/monitors-manager.tsx`、`app/(console)/monitors/heartbeats/heartbeats-manager.tsx`、`app/(console)/schedules/schedules-manager.tsx`、`app/(console)/integrations/integrations-manager.tsx`：顶部工具栏换 `PageToolbar` 与共用按钮；集成行按钮补紧凑内边距。
- 改 `app/(console)/mcp-keys/mcp-keys-manager.tsx`：菜单文案与警示色、备注弹窗、重置密钥 AlertDialog 与两条 toast；创建按钮从表格下方挪到右上工具栏。
- 改 `app/globals.css`：新增 `--kumo-text-warning` 变量（第一轮），删除 `.kumo-toolbar` / `.kumo-toolbar-actions` / `.kumo-toolbar-actions :where(button)` 三条已无引用的规则。
- 改 `tailwind.config.ts`：挂 `text-kumo-text-warning`。

## 验证

环境：Node 22.23.3 / pnpm 12.15.0；`node_modules` 由 `cp -al` 硬链接克隆自主 checkout（gitignore，未提交）；本地 `next dev --turbopack`（3210）+ 本地 D1（miniflare，`.wrangler/state`，只写本地）；登录本地库账号 `local` 走 Credentials 拿真会话；Playwright 真 Chromium（`chromium-1255`）渲染，脚本 `/tmp/btn-audit/audit.js`、`detail.js`、`rows.js`、`dark-smoke.js`，截图在 `/tmp/btn-audit/before|after|final|dark/`。

- `pnpm exec tsc --noEmit`：0 错误。
- `pnpm exec vitest run`：13 个文件 / 180 项全通过。
- `pnpm build`：`✓ Compiled successfully`，`BUILD_EXIT=0`。
- 真浏览器（第一轮）覆盖：推送接口桌面/移动/深色徽章三种情况、缩放重适配、追踪列表徽章、搜索过滤与空状态、顶部横条（1440/1280/1024/768/640/390）与未配置态、MCP 菜单颜色与两条弹窗/toast、深色模式徽章与 MCP 颜色。
- 真浏览器（第二轮）覆盖：八页在 1280×900、1024×800、390×844 三档逐页量工具栏按钮与面板几何；深色模式下八页同量；八页新建/创建入口逐个点开确认弹窗。
- 深色模式徽章实测底色 `lab(18.7 …)`、字色 `lab(74.4 …)`，与浅色（近白底、深灰字）一致反转；MCP 三种颜色在深色下同样可分。
- 已知与本次改动无关：深色偏好下切页会有一条 React hydration 提示（`data-mode` 服务端 light / 客户端 dark），来源是 `app/layout.tsx` 里的既有主题脚本；本次未改的 `/channels` 页面同样出现，说明不是本线引入。

## 边界与未做

- 徽章区宽度取 220px（与追踪列表一致），接口表「通知渠道」列在 1280 实际被表格均分到 362px，右侧留白属于该表既有的列宽分配方式（状态、操作列同样被均分），换徽章数量不改变列宽。
- RSSHub 未配置指引只在横条里去掉变量名；新建/设置面板里的配置说明保持原样（简报只约束横条）。
- 追踪列表移动端次要行仍是「名字、名字…」的文本（`channelNamesPreview`），本次只把桌面通道列换成共用徽章。
- 按钮尺寸统一的范围是页面级工具栏按钮与表格行操作按钮；弹窗内的「取消/保存/创建」仍是 `Button` 默认档（h-9），属弹窗层级，不在本轮「每个页面的功能按钮」口径内，未改动。
- 侧栏在 `/monitors/heartbeats` 下「健康检查」与「心跳监控」同时高亮，是 `components/shell/nav.ts` 既有的前缀匹配行为，本轮未触碰，未修复。
- 未合 main、未部署。

DONE
