# 移动端渠道列表行内标签 + 指令识别修复

分支 `fix/mobile-channel-row`，工作树 `/data/workspace/onpush-mobile-row`，基底 `origin/main` `cf6de37`。未合 main、未部署，生产 D1 与真实密钥未触碰。

## 一 移动端列表：名称与状态标签同行

共用层新增 `components/shell/row-title.tsx`：`flex min-w-0 items-center gap-1.5`，名称 `min-w-0 truncate`，标签放 `badge` 槽、`shrink-0` 不换行不挤压；与既有 `row-meta.tsx` 配套（次要行 `lg:hidden`、`min-h-[2.125rem]` 固定预留，行高不随条目长短跳动）。九页逐页对齐：

| 页面 | 名称行 | 次要行 |
| --- | --- | --- |
| 通知渠道 `components/channel-table.tsx` | 名称 + 状态徽章（`sm` 以下），徽章区 `max-w-[60%]` | 类型（`sm` 以下）+ 上次推送 |
| 推送接口 `components/endpoint-table.tsx` | 名称 + 状态徽章 | 通知渠道徽章 |
| 追踪 `app/(console)/following/following-table.tsx` | 名称 + 追踪状态 | 类型 / 上次检查 |
| 健康检查 `monitors/monitors-manager.tsx` | 名称 + 状态 | 类型 / 间隔 / 上次检查等 |
| 心跳监控 `heartbeats-manager.tsx` | 名称 | cron / 到期 / 打卡 |
| 定时推送 `schedules-manager.tsx` | 名称 + 状态 | 触发时间 / 重复 |
| Webhook 集成 `integrations-manager.tsx` | 名称 + 启用停用 | 平台 / 密钥前缀 |
| MCP 密钥 `mcp-keys-table.tsx` | 名称 + 启停开关（`justify-between`） | 档位 / 创建时间 |
| 通道绑定 `mcp-keys/channel-bindings.tsx` | 名称 | 接收人 / 密钥名 |
| 服务状态 `app/status/page.tsx` | 名称 + 状态（+ 故障中）| 类型 / 可用率 / 延迟 |

真浏览器实测发现两处真问题并修掉（`components/channel-status-chips.tsx`）：

- 徽章测量层原来是绝对定位、可见徽章在流内，容器宽度由"当前可见徽章"决定，缩到 `…` 后再也长不回来（`已停用` 被压成 `…`）；改为测量层在流内、可见徽章绝对定位，容器宽度由全部徽章自然宽度决定，测量与渲染不再互相牵制。
- 容器宽度取整后略小于自然宽度（48 vs 48.015），`fitChannelBadges` 判成放不下而整枚隐藏；改用 `getBoundingClientRect().width` 亚像素值。

## 二 指令识别：根因与修复

| 根因 | 现象 | 修复 |
| --- | --- | --- |
| `bind` 从未进解析器，且绑定流程只在"非绑定接收人且无密钥绑定"时进入 | 绑定接收人（所有者私聊）发 `/bind 密钥`、`绑定`、`/bind` 一律落到未知 → AI 或"没有识别到指令"（03:13、03:14、03:15 截图） | `lib/commands/engine.ts`：绑定流程前置到身份判断之前，所有身份先过 `processBindFlow`，未命中再按身份继续 |
| 解析器只做 `normalize` 后整串全等 | `状态如何`、`测试一下`、`静默30分钟`、`最近咋样` 等带尾巴写法全不认 | `lib/commands/parser.ts`：新增别名表 + 词首容错匹配（中文允许直接跟尾巴，英文要求词边界，`test` 不会命中 `testing`），`静默` 等仍按参数解析 |
| `parseBindRequest` 硬性要求空格与整串格式 | `绑定密钥`、`/bind=密钥` 等不给引导 | 统一归一化后取指令头，密钥须匹配 `[A-Za-z0-9_.-]{4,}`，不像密钥就走"引导补密钥" |
| 缺参引导绕过了档位校验 | 推送档密钥发 `/mute` 得到"请带上时长"，而非"无权限执行" | 档位校验前置到缺参/AI 之前 |
| 绑定回复的 `access` 固定写成 `unbound` | 所有者绑定成功后菜单被降级成未绑定菜单 | `processBindFlow` 接收当前访问级别 |

口令一致性：`/bind` 无密钥与 `绑定` 都回"已开始绑定，请在 5 分钟内发送 MCP 密钥完成绑定"；`/mute` 与 `静默` 缺时长回补时长引导；已识别但无权限回权限提示；只有真正认不出的自然语言才回"没有识别到指令"。

## 三 菜单与帮助语言（TG language_code）

- 指令名一律英文斜杠（`/status`、`/monitors`、`/following`、`/recent`、`/ack`、`/test`、`/mute`、`/resume`、`/bind`、`/help`）；描述与帮助说明按 `from.language_code`：`zh*` 中文，其他（含空）英文。
- `lib/telegram/menu.ts`：菜单描述改为 `{ zh, en }` 双语表，`telegramMenuFor(access, languageCode)`；每会话缓存 `(access, lang)`，两者都不变才跳过注册，语言变化即重注册。
- 未绑定会话由"删除 chat scope 菜单"改为注册本地化 `bind/help` 菜单，否则中文用户看到的是英文默认菜单。
- `lib/telegram/inbound.ts`：从 `message.from.language_code` 取语言，透传指令引擎与菜单同步；`helpText(lang)` 与 `/help` 回复同语言。

## 四 矩阵回归测试

`tests/tg-command-matrix.test.ts`（17 用例）：

- 形式：9 个指令 × 中文 / 英文斜杠 / `@机器人名` / 带参 / 缺参写法逐项解析到同一指令；无法识别的自然语言仍不误判。
- 身份 × 执行：绑定接收人、密钥绑定（全部档）、密钥绑定（推送档）、未绑定，各跑 22 条真实入站，逐项断言回复；推送档 6 个全部档指令断言"无权限执行"且不含"没有识别到指令"。
- 绑定专项：所有者 `/bind 密钥` 一次绑定、`绑定` 引导补密钥、`/bind` 后发密钥两步绑定、Telegram 端到端绑定成功。
- 菜单语言：中文/英文双语描述、指令名英文、其他语言回落英文、描述长度与无句号，语言不变不重注册、变化重注册。

## 五 未识别回复：完整菜单按发送者冷却

`lib/commands/store.ts`：新增 `command_unknown_menu` 一项 `appSettings`，存 `渠道:发送者 -> 上次附菜单时间`，条数上限 100（按时间淘汰最旧）。`claimUnknownHelpMenu(db, { channelId, senderId, now })` 判定并记录：该发送者距上次附菜单已满 10 分钟（`UNKNOWN_MENU_COOLDOWN_MS`）才返回 `true`，冷却内返回 `false` 且不写时间，即冷却期不续期，满 10 分钟后的首次未识别拿到菜单；读失败或写失败按"附菜单"处理，不吞回复。

`lib/commands/engine.ts`：拆出 `replyUnrecognized`，未识别（`unknownCommandText`）与 AI 不可用（`aiUnavailableText`）都走它，冷却命中才追加第二条完整菜单；冷却内只发一条"没有识别到指令，回复 /help 查看全部指令"，菜单语言仍随 `from.language_code`。缺参引导（`/mute` 无时长、`/静默` 无语义）属引导而非未识别，仍按原样带菜单，不进冷却。命中一次后回复历史照记一条（`无法识别`）。

`tests/command-unknown-cooldown.test.ts`（8 用例）：

- 冷却内：同一发送者首次两条（提示 + 菜单），5 分钟、9 分 59 秒各只回一条提示，提示含 `/help`、末尾无句号。
- 冷却后：整 10 分钟（含边界值）重新附菜单，之后 1 分钟内再次未识别又只回提示。
- 不同发送者互不影响：A 冷却中，B、C 照常拿菜单；同一发送者换渠道也重新附菜单（键含渠道）。
- 语言：中文用户拿到中文菜单，冷却内提示仍无句号。
- AI 不可用提示同样冷却；已识别指令（`状态`）不占用冷却，之后未识别照常附菜单。
- Telegram 端到端：同一人第二条未识别只发一条 `sendMessage`。

## 六 验收

- `npx tsc --noEmit`：0 错误。
- `pnpm build`：Next 15.5.27 生产构建完成，退出码 0。
- `npx vitest run`：65 个文件、751 个用例全通过（基底 63 文件 726 用例，净增 2 文件 25 用例）。
- 真浏览器（Playwright + 系统 Chromium，本地 dev `:3102`，本地 D1，演示数据 4 通道 / 3 接口 / 4 追踪 / 3 监控 / 2 心跳 / 2 定时 / 2 集成 / 2 密钥 / 3 条推送历史 / 2 条故障记录）：390×844 浅色 + 深色逐页截图 10 页，另 1280×900 桌面 10 页。九页（含服务状态）`document.scrollWidth == innerWidth`、`overflow-x` 容器 0 个、徽章全部单行、有标签的行名称与标签同高同行、行高分别 79 / 83 / 65 起一致；桌面列数与改前一致（渠道 6、接口 4、追踪 7、健康检查 7、心跳 6、定时 6、集成 6、推送历史 5、MCP 密钥 5、状态 13），无横向滚动。
- 桌面不回归：名称行内标签全部 `lg:hidden` / `sm:hidden`，1280 下与改前一致；服务状态页"故障中"徽章原本就不隐藏，保持原样。

## 说明

- 未绑定陌生会话的非绑定指令仍静默不回（沿用既有防陌生人触发口径，`tests/tg-group-identity.test.ts` 与安全用例覆盖），矩阵中按此断言；要改成回引导属于产品决策，留给协调员定。
- 非 Telegram 渠道（微信、QQ、Claw）没有 `language_code`，按"其他英文"回落英文说明，指令识别与中文别名不受影响；冷却状态走同一个 `appSettings` 项，这些渠道同样生效。
- 冷却键含渠道，同一 TG 用户在不同渠道各自计时；冷却状态存 `appSettings`（`command_unknown_menu`），未新增迁移，失败时按附菜单处理，宁可多发菜单也不吞回复。
- 截图与脚本未入库（`/tmp/row-shots`、`/tmp/verify-row.js`）；`.wrangler/`、`.dev.vars`、`.next/` 未提交；未新增迁移，只往本地 D1 灌了演示数据。
- 提交作者与提交者均为 `92413270+chuyiyue@users.noreply.github.com`。

DONE
