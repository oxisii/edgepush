# REPORT-TG-BUTTON：TG 面板按钮改「设置菜单」+ 测试指令进菜单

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

DONE
