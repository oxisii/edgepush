# REPORT-TG-BUTTON：TG 面板按钮改「设置菜单」+ 测试指令进菜单 + 第二轮三项

分支 `fix/tg-button-label`，工作树 `/data/workspace/onpush-tg-button`。第一轮提交 `882d495`（基底 `origin/main` `770c4c7`），本轮在其之上继续，未回退、未 rebase。未动主 checkout `/data/workspace/edgepush` 的分支，未合 main、未部署。

---

# 第二轮（22:29 / 22:30 / 22:32 三项追加）

## 1. 双向通道在渠道列表状态里展示更多状态

渠道列表的「状态」列从单个正常/禁用徽标扩成两行：第一行是状态徽标 + 连接状态（有静默时静默徽标也在这行），第二行是接收人、授权用户数、最近入站。按渠道类型只显示适用项。

| 徽标 | Telegram | 个人微信 | QQ | CMCC | 其他类型 |
| --- | --- | --- | --- | --- | --- |
| 连接 | 已连接 / 待设置菜单 / 未连接 | 已连接 / 待会话 / 未连接 | 已配置 / 未配置 | 已配置 / 未配置 | 仅推送 |
| 接收人 | 已绑接收人 / 未绑接收人 | 同 | 同 | 同 | 不显示 |
| 授权用户 | 授权 1 人 / 授权 0 人 | 同 | 同 | 同 | 不显示 |
| 静默 | 静默至 HH:mm（仅当前生效时出现） | 同 | 同 | 同 | 同 |
| 最近入站 | 入站 HH:mm / 入站 MM-DD / 无入站 | 同 | 同 | 同 | 不显示 |

- 判断口径：连接状态按本通道已保存的凭据与会话算——Telegram 看 Bot Token 与 webhook 密钥（`secret` 提示 webhook 是否指到本通道），个人微信看扫码凭据与 `config.contextToken`，QQ 看 AppID/AppSecret，CMCC 看 API Key。列表页不发外部请求，实时 webhook / 网关状态仍在编辑页看，徽标 title 里写清了依据
- 授权用户数按引擎的授权模型算：只有绑定的接收人能发指令，所以是 0 或 1，title 写明「指令只认绑定的接收人，别人发消息不执行」
- 最近入站是新记录的：`lib/commands/engine.ts` 入口（`processInboundText` 第一行）把 `channelId + 发送方 + 时间` 写进 `app_settings` 的 `command_last_inbound`，节流 60 秒、最多留 50 个通道。未绑定的发送方也记，所以能看到有人在给机器人发消息但没通过授权
- 静默只在当前生效时出现：指令级静默（`command_channel_mute`）优先，其次渠道静默时段（复用 `isInSilentPeriod`，按设置时区、支持跨午夜）
- 布局：`table-fixed` + 列宽固定（类型 9rem、状态 16rem），状态单元格 `min-h-[2.75rem]` 两行，实测 6 行行高全部 65px；徽标高度全部 20px 不撑变形；一行放不下时自动把尾部徽标收成「…」，title 里给出被收起项的完整说明。390px 下状态列隐藏，徽标移到名称下方换行排布，实测无横向溢出

新增文件：`lib/channel-status.ts`（纯函数 `buildChannelStatus`）、`components/channel-status-chips.tsx`（单行自适应徽标 + 移动端可换行徽标）。改：`app/(console)/channels/page.tsx`、`components/channel-table.tsx`、`lib/commands/store.ts`（`getLastInboundMap` / `lastInboundAtOf` / `recordInbound`）、`lib/commands/engine.ts`。`app/globals.css` 补 `.kumo-badge-pending`（含暗色）。

## 2. 个人设置与系统设置布局

- 两个页面都去掉 `mx-auto max-w-3xl`（原来左右各空 150px+），改成铺满内容区的 `SettingsGrid`：桌面两列卡片（`lg:grid-cols-2`），390px 单列
- 系统设置：通用 | 数据保留 | AI 识别 | 摘要与报告 四张卡两列排，任务频率跨两列、内部三列（`columns={3}`），组标题「系统任务 / 通道保活」占满整行。每周报告的星期与时间合成一行两个控件，目标通道勾选改成通栏、桌面两列勾选
- 个人设置：个人资料 | 密码 两列，登录方式（跨两列、内部两列并排）与活跃会话（跨两列）在下
- 控件宽度与内容适配：长内容控件（时区、模型、提示词）`w-full sm:w-56/48`、移动端占满，短内容控件（天数、时刻、星期、任务间隔）固定 7–10rem；标签列 5.5–8.5rem。390px 下标签与控件竖排、控件占满可用宽度（实测 324px）
- 删掉 `app/(console)/settings/settings-layout.tsx`（与 `components/shell/settings-section.tsx` 内容完全重复），统一用 shell 那份；`SettingsSection` 加 `className` / `columns`，新增 `SettingsGrid` 与 `SettingsField`（标签在上，用于多列卡片）

## 3. 页面标题层级

`app/globals.css` 定义一套全站共用规格，各处不再各写 `text-sm font-semibold`：

| 层级 | 类 | 规格 | 用在哪 |
| --- | --- | --- | --- |
| 页面标题 | `.kumo-title-page` | 20px / 600 / -0.01em | `PageHeader` h1、`/status` 与 404 的 h1、登录注册标题 |
| 节标题 | `.kumo-title-section` | 16px / 600 / -0.01em | 设置卡片 h2、对话框与确认框标题、空状态标题、`/status` 板块标题 |
| 组标题 | `.kumo-title-group` | 14px / 600 | 设置里的「系统任务 / 通道保活」、渠道面板分组标题、变量选择器小标题 |
| 标签 | `.kumo-label` | 13px / 500 | 全部 `Label`（表单与设置行）、目标通道标签 |
| 正文 | `.kumo-body` | 14px / 400 | 正文基准（body 已是 14px） |
| 辅助文字 | `.kumo-meta` | 12px / 400 / muted | 保存结果提示等次要说明 |

改前的问题：节标题 13px 比正文 14px 还小，页面标题 16/20 混用。改后页面 20 > 节 16 > 组 14/600 > 正文 14/400 > 标签 13/500 > 辅助 12，实测桌面与 390px 都按这套走。

## 4. 验证（第二轮）

| 检查 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 错误 |
| `npx vitest run` | 36 文件 / 477 例全通过（第一轮基线 464，新增 `tests/channel-status.test.ts` 13 例） |
| 真浏览器（Playwright + Chromium，`next dev` + 本地 D1，脚本 `/tmp/onpush-ui-check/r2-check.mjs`、`r2-sweep.mjs`，截图 `/tmp/tg-button-shots-r2/`） | 专项 25/25、全站巡检 32/32 通过 |

专项实测数据（1280 与 390 视口）：6 个渠道行高 65/65/65/65/65/65；徽标高度全部 20px；Telegram 已连接行显示「正常 已连接 / 已绑接收人 授权 1 人 入站 22:13」，未设置 webhook 的那行是「待设置菜单」而不是「已连接」；Bark 行「正常 仅推送 / 静默至 23:59」；页面标题 20px/600、节标题 16px/600、标签 13px/500、对话框标题 16px/600；设置页卡片网格 968/968 铺满（改前 768 居中）；任务频率桌面三列、390 单列；所有页面桌面与 390 均无横向溢出；暗色下徽标配色正常；控制台无报错。

本地未对真实 Bot / 网关发请求：入站记录用 `/api/telegram/webhook/<id>` 实测（错误密钥 401 被拒），真实入站时间在部署后由各渠道消息自然写入。

## 5. 偏离与说明

- 「连接状态」按本通道已保存的凭据与会话判断，不在列表页探活（避免列表每行打外部接口）；webhook / 网关的实时状态仍在编辑页的面板里
- 「授权用户数」是 0/1：现有授权模型就是只有绑定的接收人能发指令，没有多用户白名单
- 最近入站从本轮开始记录，已有通道在下次收到消息前显示「无入站」；同一天只显示时刻、跨天显示 MM-DD，完整时间在 title
- 渠道表改成 `table-fixed` 并固定列宽，类型列从自适应收到 9rem（类型名完整显示），状态列 16rem；<640px 状态列依然隐藏，徽标挪到名称下方
- 设置页把「发送星期 / 发送时间」两行并成「发送星期与时间」一行，只是排版合并，字段与提交逻辑未变

## 6. 需要 Roye 做的

1. 部署后打开「通知渠道」确认状态列显示符合预期；个人微信 / QQ / CMCC 的「已配置 / 待会话」取决于各自凭据是否已保存
2. 每个双向通道收到第一条入站消息后，列表里的「最近入站」才会有时间

---

# 第一轮（`882d495`）

分支 `fix/tg-button-label`，工作树 `/data/workspace/onpush-tg-button`，基底 `origin/main` `770c4c7`（开工时已是最新，未 rebase）。未动主 checkout `/data/workspace/edgepush` 的分支，未合 main、未部署。

## 1. 按钮文案

| 文件 | 变更 |
| --- | --- |
| `components/channel-form/telegram-fields.tsx` | 双向指令区块按钮 `设置 webhook 与指令菜单` → `设置菜单` |
| 同上 | ⓘ 说明首句改为「点「设置菜单」会把 webhook 指到本通道专属地址并带上密钥，同时注册原生指令菜单，两件事一并完成」，菜单清单补「测试」，新增一句「测试会往本通道发一条测试推送，用来确认这个通道能收到消息」 |

按钮只改文案：`onClick={setupWebhook}`、loading 图标、`disabled`、`variant/size` 全部未动，接口 `/api/telegram/webhook/setup` 未动。原按钮承载的两件事（设 webhook、注册指令菜单）现在只在 ⓘ 里说明，功能不变。

## 2. 全站按钮文案核查

用脚本扫了 `components/` 与 `app/` 下所有 `Button` / `button` / `DropdownMenuItem` / `AlertDialogAction` / `AlertDialogCancel` 的文字节点（含条件表达式里的字符串），逐个看：

| 位置 | 原样 | 处理 |
| --- | --- | --- |
| `channel-form/telegram-fields.tsx` | 设置 webhook 与指令菜单 | 改「设置菜单」（Roye 定） |
| `channel-form/weixin-fields.tsx` | 发送测试消息 | 改「测试」，与 QQ / CMCC / TG 面板、通知渠道列表同一个词 |
| `endpoint-table.tsx` 行菜单 | 测试推送 | 改「测试」（上一轮只收窄到通知渠道列表，这轮按要求全站统一） |
| `endpoint-dialog.tsx` 页脚 | 测试推送 | 改「测试」 |
| `channel-form/telegram-fields.tsx` | 删除 webhook | 不动 |
| `channel-form/telegram-fields.tsx` | 获取会话 ID、刷新状态 | 不动 |
| `profile/profile-manager.tsx` | 撤销其他会话、上传图片、恢复默认 | 不动 |
| `function-selector.tsx` | 插入变量/函数 | 不动 |
| `push-history-manager.tsx` | 清空历史 | 不动 |
| `channel-form/qq-fields.tsx` | 加好友链接、名片链接、QQ 号、建立连接、二维码、刷新、复制、测试 | 不动 |
| `endpoint-dialog.tsx` | 查看示例、新建、取消、提交 | 不动 |
| 其余（取消/提交/保存/创建/删除/编辑/设置/关闭/注册/继续/解绑/撤销/清空/确认/回到首页/复制链接/复制密钥/修改权限/更改备注/重置密钥/个人设置/系统设置/退出登录/高级设置…） | 2–4 字 | 不动 |

判断口径：**动词 + 唯一的对象**（删除 webhook、获取会话 ID）或**与同级动作靠对象区分的**（撤销 / 撤销其他会话）保留对象名——再短会和旁边按钮撞车，「删除」紧挨「设置菜单」还会读成「删除菜单」，是破坏性操作，不冒这个险。只有本来全站就有更短同义词的（测试推送、发送测试消息 → 测试），以及一次做两件事的（设置 webhook 与指令菜单），才收成最短名词。全站没有带括号限定词的按钮文案，所以「括号限定词不显示在按钮上」这条没有命中项。

## 3. 测试指令

- `lib/commands/parser.ts`：`COMMAND_NAMES` 加 `test`；词表 `测试 / 测试推送 / test`（`/test`、`/test@机器人` 归一化后同样命中）；`commandDisplayName` 给「测试」；`helpText()` 末尾加「测试：向本通道发一条测试推送」
- `lib/commands/execute.ts`：`case "test"` 按 `channelId + userId` 取本通道行，用面板测试同一条路径 `buildChannelTestMessage` → `sendChannelMessage` 发一条测试推送，回「测试推送已发出」；拿不到通道回「没找到本通道，测试推送未发送」/「本通道测试需要在渠道里使用」，发送异常回「测试推送发送失败：<原因>」（原因自带句号时去掉，末句不带句号）
- `lib/telegram/api.ts`：`TELEGRAM_COMMAND_MENU` 末尾加 `{ command: "test", description: "发一条测试推送" }`，下次点「设置菜单」时随 `setMyCommands` 注册
- `lib/commands/context.ts`：AI 提示词加 `- test 测试：向当前渠道发一条测试推送`、口语示例「发个测试看看」「测试下推送」、JSON 枚举补 `test`
- `app/(console)/settings/settings-manager.tsx`：AI 识别的 ⓘ 里精确指令清单补「测试」

其他指令渠道（个人微信 / QQ / CMCC / Claw 共用 `processInboundText`）没有平台侧菜单注册入口，菜单就是 `helpText()`，AI 提示词同一份，所以 `/test`、`测试`、自然语言「发个测试看看」在四个渠道一起生效，不需要各写一套。引擎里 `channelId` 一直传的是 `req.channel.id`，测试只发往消息来的那个通道。

## 4. 验证

| 检查 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 错误 |
| `npx vitest run` | 35 文件 / 464 例全通过（基线 460 例，新增 `tests/tg-commands.test.ts` 4 例，`tests/claw-commands.test.ts` 在同一条用例里补断言） |
| 真浏览器（Playwright 驱动 Chromium，`next dev` + 本地 D1，脚本 `/tmp/onpush-ui-check/tg-btn-check.mjs`、`tg-labels-rest.mjs`、`tg-dark-check.mjs`，截图 `/tmp/tg-button-shots/`） | 12/12 项通过 |
| 本地真实 route 实测 | `POST /api/telegram/webhook/<渠道 id>` 带正确 secret 发 `/test` 与 `测试`，都回 `{"ok":true,"handled":true,"command":"test"}` |

新增单测覆盖：`测试`/`测试推送`/`/test`/`/test@机器人` 都解析成 `test`、展示名「测试」、帮助文案含测试行且不带句号收尾；`processInboundText` 走完「测试」后向本通道发一条 `parse_mode=HTML` 的测试推送（正文含 `OnPush 测试：通知渠道连通性` 与通道名），回复「测试推送已发出」；发送失败（403 bot was blocked）回失败原因且末句不带句号；没有 `channelId` 与查不到通道两种情形都不发、不误发到别的通道。`setMyCommands` 的期望命令列表加了 `test`。

浏览器实测要点：渠道编辑对话框里双向指令区块是「设置菜单 / 刷新状态 / 删除 webhook」，旧长文案已消失，按钮 70×28 px 正常渲染；ⓘ 展开后五段说明齐全（含「点「设置菜单」」「…静默、恢复与测试」），末句「重新点一次，通道先保存再设置」无句号；390px 视口同样文案、无横向溢出（`scrollWidth - innerWidth = 0`）；暗色（`data-mode=dark` 已生效）下文案不变；个人微信面板按钮为「扫码连接微信 / 刷新会话 / 测试」；接口行菜单为「复制链接 / 测试 / 设置 / 删除」。

本地 dev 用假 Bot Token 调 `api.telegram.org` 只会拿到 401，所以真实推送内容靠单测断言 + 上面那次 route 调用核对（`/test` 确实进到 `test` 分支并尝试发送）。未对生产 bot 调 `setWebhook` / `setMyCommands`。

## 5. 需要 Roye 做的

1. 已经设置过 webhook 的 bot，要在面板上**重新点一次「设置菜单」**：Telegram 原生指令菜单只在 `setMyCommands` 那一刻注册，不重设的话旧菜单里没有 `/test`
2. 部署后在自己的 bot 里发一次「测试」或点菜单里的 `/test`，确认本通道能收到那条测试推送；个人微信 / QQ / CMCC 同样发「测试」即可

## 6. 偏离与说明

- 测试推送直接走 `sendChannelMessage`（与面板「测试」按钮同一条路径），因此不吃全局静默与渠道静默的过滤，和面板测试的口径一致
- 推送历史里这条只记一条「指令：测试」（引擎统一记录），没有像面板按钮那样额外记 `channel_test` 事件，避免同一次操作出现两条记录
- `删除 webhook`、`获取会话 ID` 等保留对象名，理由见第 2 节；若是想要更短，说一声再收
- 渠道列表与错误 fallback 里的「测试推送失败」「请启用通知渠道后再测试推送」是提示文案不是按钮，未动
- 本地验证用的 `wrangler.jsonc`、`.dev.vars`、`.env.local`、`.wrangler/`、`.next/` 都是临时产物（均在 `.gitignore` 内），验收后已删除；`node_modules` 未重装、未改动

---

# 本轮产物

新增三个文件：`lib/channel-status.ts`、`components/channel-status-chips.tsx`、`tests/channel-status.test.ts`；删除 `app/(console)/settings/settings-layout.tsx`（与 `components/shell/settings-section.tsx` 内容重复）。本地验收用的临时凭据与本地 D1 状态同样已清理，未提交。

DONE
